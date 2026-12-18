/**
 * BR-310 (unit): a farmer delivery received short of what the purchase order still expects.
 *
 *   - the SERVER computes the shortfall, in integer grams, from the purchase order's outstanding
 *     quantity (ordered minus the gross of the order's earlier receipts) and the stored gross;
 *   - a short receipt needs a reason (and a note when the reason is OTHER), else 422 and nothing
 *     is written; a receipt that is not short ignores a reason it was sent (stored NULL);
 *   - the purchase order moves to PARTIALLY_RECEIVED (short) or RECEIVED (cumulative gross covers
 *     the order), and a RECEIVED or CANCELLED order takes no new receipt (409);
 *   - the farmer is told after commit, best-effort, with the reason CODE only (never the note).
 *
 * Service-level against an in-memory repo and event bus (no database). The SQL is covered by the
 * DATABASE_URL-gated tests of goods-receipts.shortfall.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { AuditEntry } from '../../audit/auditLog.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { aScope, aSubWarehouseAdmin, IDS, newId } from '../../test/factories.js';
import type { GoodsReceiptRow, GoodsReceiptsRepo } from './goods-receipts.repo.js';
import { createGoodsReceiptBody } from './goods-receipts.schema.js';
import { createGoodsReceiptsService, type ReceiptEventPublisher } from './goods-receipts.service.js';

const WH = IDS.warehouseOoty;
const PO_ID = '7c0d2b63-0000-4000-8000-000000000310';
const FARMER_USER = IDS.userFarmer;
const admin = aSubWarehouseAdmin(WH);

const scope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'inventory.goods_receipt.record',
  roleCode: RoleCode.SUB_WH_ADMIN,
  warehouseIds: [WH],
  userId: admin.userId,
});

interface WorldOptions {
  orderedKg?: string;
  poStatus?: string;
  shortClosed?: boolean;
  publish?: ReceiptEventPublisher['publish'];
  farmerUserId?: () => Promise<string | null>;
}

function world(options: WorldOptions = {}) {
  const po = { status: options.poStatus ?? 'ISSUED', quantityKg: options.orderedKg ?? '100.000' };
  const receipts: GoodsReceiptRow[] = [];
  const audits: AuditEntry[] = [];
  const published: Array<{ name: string; payload: unknown; committed: boolean }> = [];
  let committed = false;

  const repo = {
    findPurchaseOrderForReceipt: async (_tx: Executor, id: string, s: ResolvedScope) =>
      id === PO_ID && (s.warehouseIds.length === 0 || s.warehouseIds.includes(WH))
        ? {
            id: PO_ID,
            poNumber: 'PO-2026-000310',
            farmerId: IDS.farmer,
            warehouseId: WH,
            cropId: newId(),
            cropName: 'Carrot',
            grade: 'GRADE_1',
            quantityKg: po.quantityKg,
            pricePerKg: '40.00',
            status: po.status,
          }
        : null,
    // Sum of the earlier receipts' gross, as the SQL does (every receipt of the order).
    findReceiptIntake: async (_tx: Executor, id: string) => {
      if (id !== PO_ID) return null;
      const grams = receipts.reduce((sum, r) => sum + Math.round(Number(r.gross_qty_kg) * 1000), 0);
      return {
        status: po.status,
        quantityKg: po.quantityKg,
        priorGrossQtyKg: (grams / 1000).toFixed(3),
        shortClosed: options.shortClosed ?? false,
      };
    },
    setPurchaseOrderStatus: async (_tx: Executor, _id: string, status: string) => {
      po.status = status;
    },
    insertGoodsReceipt: async (_tx: Executor, data: Record<string, unknown>) => {
      const row: GoodsReceiptRow = {
        id: newId(),
        grn_number: `GRN-2026-00031${receipts.length}`,
        purchase_order_id: data['purchaseOrderId'] as string,
        warehouse_id: data['warehouseId'] as string,
        farmer_id: data['farmerId'] as string,
        status: 'AWAITING_QC',
        gross_qty_kg: data['grossQtyKg'] as string,
        accepted_qty_kg: '0.000',
        rejected_qty_kg: '0.000',
        rejection_reason: null,
        vehicle_number: null,
        photo_keys: [],
        received_by: data['receivedBy'] as string,
        received_at: new Date('2026-12-15T05:00:00.000Z'),
        created_at: new Date('2026-12-15T05:00:00.000Z'),
        updated_at: null,
        shortfall_qty_kg: data['shortfallQtyKg'] as string | null,
        shortfall_reason: data['shortfallReason'] as NonNullable<GoodsReceiptRow['shortfall_reason']> | null,
        shortfall_note: data['shortfallNote'] as string | null,
      };
      receipts.push(row);
      return row;
    },
    recordAudit: async (_tx: Executor, entry: AuditEntry) => {
      audits.push(entry);
      return 'audit-1';
    },
    findFarmerUserId: options.farmerUserId ?? (async () => FARMER_USER),
  } as unknown as GoodsReceiptsRepo;

  const tx = { query: async () => ({ rows: [] }) } as unknown as Executor;
  const events: ReceiptEventPublisher = {
    publish:
      options.publish ??
      (async (name, payload) => {
        published.push({ name, payload, committed });
      }),
  };
  const service = createGoodsReceiptsService(
    repo,
    async (fn) => {
      const result = await fn(tx);
      committed = true;
      return result;
    },
    tx,
    async () => {},
    createInMemoryIdempotencyStore(),
    undefined,
    events,
  );

  const receive = (body: Record<string, unknown>) => {
    committed = false;
    return service.createGoodsReceipt(
      admin,
      scope,
      createGoodsReceiptBody.parse({ purchaseOrderId: PO_ID, warehouseId: WH, ...body }),
      newId(),
    );
  };

  return { po, receipts, audits, published, receive };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const outcome = await promise.then(
    () => new Error('expected a rejection'),
    (e: unknown) => e,
  );
  if (!(outcome instanceof AppError)) throw outcome;
  return outcome;
}

describe('BR-310: the shortfall is computed by the server from the outstanding quantity', () => {
  it('BR-310: a first receipt below the ordered quantity stores the shortfall and its reason', async () => {
    const w = world({ orderedKg: '100.000' });
    const res = await w.receive({ grossQtyKg: '80.000', shortfallReason: 'TRANSIT_LOSS' });
    expect(res.shortfallQtyKg).toBe('20.000');
    expect(res.shortfallReason).toBe('TRANSIT_LOSS');
    expect(res.shortfallNote).toBeNull();
    expect(w.receipts[0]?.shortfall_qty_kg).toBe('20.000');
    expect(w.po.status).toBe('PARTIALLY_RECEIVED');
  });

  it('BR-310: a second receipt is measured against what is still outstanding, not the ordered quantity', async () => {
    const w = world({ orderedKg: '100.000' });
    await w.receive({ grossQtyKg: '80.000', shortfallReason: 'PARTIAL_HARVEST' });
    const second = await w.receive({ grossQtyKg: '15.000', shortfallReason: 'FARMER_NOT_DELIVERED_BALANCE' });
    expect(second.shortfallQtyKg).toBe('5.000');
    expect(second.shortfallReason).toBe('FARMER_NOT_DELIVERED_BALANCE');
    expect(w.po.status).toBe('PARTIALLY_RECEIVED');
  });

  it('BR-310: a second receipt that delivers the balance has no shortfall and moves the order to RECEIVED', async () => {
    const w = world({ orderedKg: '100.000' });
    await w.receive({ grossQtyKg: '80.000', shortfallReason: 'PARTIAL_HARVEST' });
    const second = await w.receive({ grossQtyKg: '20.000' });
    expect(second.shortfallQtyKg).toBeNull();
    expect(second.shortfallReason).toBeNull();
    expect(w.po.status).toBe('RECEIVED');
  });

  it('BR-310: the shortfall is exact to the gram (integer grams, no float drift)', async () => {
    const w = world({ orderedKg: '0.300' });
    const res = await w.receive({ grossQtyKg: '0.100', shortfallReason: 'WEIGHING_DIFFERENCE' });
    expect(res.shortfallQtyKg).toBe('0.200');
    const w2 = world({ orderedKg: '10.001' });
    const res2 = await w2.receive({ grossQtyKg: '10.000', shortfallReason: 'WEIGHING_DIFFERENCE' });
    expect(res2.shortfallQtyKg).toBe('0.001');
  });

  it('BR-310: a full or over delivery has no shortfall and moves an ISSUED order to RECEIVED', async () => {
    const w = world({ orderedKg: '100.000' });
    const res = await w.receive({ grossQtyKg: '104.500' });
    expect(res.shortfallQtyKg).toBeNull();
    expect(w.po.status).toBe('RECEIVED');
  });
});

describe('BR-310: a short receipt needs a reason', () => {
  it('BR-310: a short receipt without a reason is 422 on body.shortfallReason and writes nothing', async () => {
    const w = world();
    const err = await rejection(w.receive({ grossQtyKg: '60.000' }));
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty(['body.shortfallReason']);
    expect(w.receipts).toHaveLength(0);
    expect(w.audits).toHaveLength(0);
    expect(w.po.status).toBe('ISSUED');
    expect(w.published).toHaveLength(0);
  });

  it('BR-310: OTHER without a note is 422 on body.shortfallNote; with a note it is stored', async () => {
    const w = world();
    const err = await rejection(w.receive({ grossQtyKg: '60.000', shortfallReason: 'OTHER' }));
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.errors).toHaveProperty(['body.shortfallNote']);
    expect(w.receipts).toHaveLength(0);

    const ok = await w.receive({ grossQtyKg: '60.000', shortfallReason: 'OTHER', shortfallNote: '  Two crates fell off the truck  ' });
    expect(ok.shortfallReason).toBe('OTHER');
    expect(ok.shortfallNote).toBe('Two crates fell off the truck');
  });

  it('BR-310: a note with another reason is optional and kept when given', async () => {
    const w = world();
    const res = await w.receive({ grossQtyKg: '90.000', shortfallReason: 'TRANSIT_LOSS', shortfallNote: 'Wet sacks' });
    expect(res.shortfallNote).toBe('Wet sacks');
  });

  it('BR-310: a receipt that is not short ignores a reason and note it was sent (stored NULL)', async () => {
    const w = world({ orderedKg: '100.000' });
    const res = await w.receive({ grossQtyKg: '100.000', shortfallReason: 'OTHER', shortfallNote: 'nothing' });
    expect(res.shortfallQtyKg).toBeNull();
    expect(res.shortfallReason).toBeNull();
    expect(res.shortfallNote).toBeNull();
    expect(w.receipts[0]?.shortfall_reason).toBeNull();
    expect(w.receipts[0]?.shortfall_note).toBeNull();
  });

  it('BR-310: the body refuses an unknown reason, a blank note and a note over 500 characters', () => {
    const base = { purchaseOrderId: PO_ID, warehouseId: WH, grossQtyKg: '10.000' };
    expect(createGoodsReceiptBody.safeParse({ ...base, shortfallReason: 'LOST' }).success).toBe(false);
    expect(createGoodsReceiptBody.safeParse({ ...base, shortfallReason: 'OTHER', shortfallNote: '   ' }).success).toBe(false);
    expect(createGoodsReceiptBody.safeParse({ ...base, shortfallReason: 'OTHER', shortfallNote: 'x'.repeat(501) }).success).toBe(false);
    expect(createGoodsReceiptBody.safeParse({ ...base, shortfallReason: 'OTHER', shortfallNote: 'x'.repeat(500) }).success).toBe(true);
  });
});

describe('BR-310: purchase order state', () => {
  it('BR-310: a receipt against an order closed short is 409 INVALID_STATE_TRANSITION and writes nothing', async () => {
    const w = world({ poStatus: 'RECEIVED', shortClosed: true });
    const err = await rejection(w.receive({ grossQtyKg: '10.000', shortfallReason: 'TRANSIT_LOSS' }));
    expect(err.code).toBe('INVALID_STATE_TRANSITION');
    expect(err.status).toBe(409);
    expect(w.receipts).toHaveLength(0);
    expect(w.audits).toHaveLength(0);
    expect(w.po.status).toBe('RECEIVED');
  });

  it('BR-310: an extra delivery on a RECEIVED (not closed-short) order is recorded, not short, and the order stays RECEIVED', async () => {
    const w = world({ orderedKg: '100.000' });
    await w.receive({ grossQtyKg: '100.000' });
    expect(w.po.status).toBe('RECEIVED');
    const extra = await w.receive({ grossQtyKg: '5.000' });
    expect(extra.shortfallQtyKg).toBeNull();
    expect(w.po.status).toBe('RECEIVED');
  });

  it('BR-310: a receipt never moves a CANCELLED order', async () => {
    const w = world({ poStatus: 'CANCELLED' });
    await w.receive({ grossQtyKg: '10.000', shortfallReason: 'TRANSIT_LOSS' });
    expect(w.po.status).toBe('CANCELLED');
  });

  it('BR-310: the receipt audit row carries the shortfall and the purchase order move, in the same transaction', async () => {
    const w = world();
    await w.receive({ grossQtyKg: '70.000', shortfallReason: 'TRANSIT_LOSS', shortfallNote: 'private admin note' });
    expect(w.audits).toHaveLength(1);
    const after = w.audits[0]?.after as Record<string, unknown>;
    expect(after['shortfall_qty_kg']).toBe('30.000');
    expect(after['shortfall_reason']).toBe('TRANSIT_LOSS');
    expect(after['purchaseOrderStatus']).toEqual({ before: 'ISSUED', after: 'PARTIALLY_RECEIVED' });
  });
});

describe('BR-310: the farmer is told after commit, best-effort', () => {
  it('BR-310: a short receipt publishes goods.receipt.short after commit, with the reason code and never the note', async () => {
    const w = world();
    const res = await w.receive({ grossQtyKg: '70.000', shortfallReason: 'OTHER', shortfallNote: 'private admin note' });
    const short = w.published.filter((p) => p.name === 'goods.receipt.short');
    expect(short).toHaveLength(1);
    expect(short[0]?.committed).toBe(true);
    expect(short[0]?.payload).toEqual({
      userId: FARMER_USER,
      grnNumber: res.grnNumber,
      produceName: 'Carrot',
      shortfallKg: '30.000',
      reasonCode: 'OTHER',
    });
    expect(JSON.stringify(w.published)).not.toContain('private admin note');
  });

  it('BR-310: a receipt that is not short publishes no shortfall event', async () => {
    const w = world();
    await w.receive({ grossQtyKg: '100.000' });
    expect(w.published.filter((p) => p.name === 'goods.receipt.short')).toHaveLength(0);
    expect(w.published.filter((p) => p.name === 'goods.received')).toHaveLength(1);
  });

  it('BR-310: a failing notification never fails the receipt', async () => {
    const w = world({
      publish: async () => {
        throw new Error('notification service down');
      },
    });
    const res = await w.receive({ grossQtyKg: '70.000', shortfallReason: 'TRANSIT_LOSS' });
    expect(res.shortfallQtyKg).toBe('30.000');
    expect(w.receipts).toHaveLength(1);

    const w2 = world({
      farmerUserId: async () => {
        throw new Error('lookup failed');
      },
    });
    const res2 = await w2.receive({ grossQtyKg: '70.000', shortfallReason: 'TRANSIT_LOSS' });
    expect(res2.shortfallQtyKg).toBe('30.000');
  });
});
