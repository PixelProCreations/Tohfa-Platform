/**
 * BR-321 (unit): a warehouse admin closes a partially received purchase order short — the balance
 * will not be delivered. Only a PARTIALLY_RECEIVED order can be closed (409 otherwise); another
 * warehouse's order is the same 404 as an unknown one; the move to RECEIVED and its audit row are
 * written in one transaction, and a failing audit row rolls the close back.
 *
 * Service-level against an in-memory repo (no database). Payout maths is untouched: payouts pay
 * price x accepted quantity, which a close never changes.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { AuditEntry } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, aSubWarehouseAdmin, IDS } from '../../test/factories.js';
import type { PurchaseOrdersRepo } from './purchase-orders.repo.js';
import { closeShortBody, type PurchaseOrderDetailResponse } from './purchase-orders.schema.js';
import { createPurchaseOrdersService } from './purchase-orders.service.js';

const WH = IDS.warehouseOoty;
const PO_ID = '7c0d2b63-0000-4000-8000-000000000311';
const admin = aSubWarehouseAdmin(WH);

function scopeFor(warehouseIds: string[]): ResolvedScope {
  return aScope({
    level: ScopeLevel.OWN,
    permission: 'purchase.order.close_short',
    roleCode: RoleCode.SUB_WH_ADMIN,
    warehouseIds,
    userId: admin.userId,
  });
}

function world(status: string, options: { failAudit?: boolean } = {}) {
  const po: { status: string; shortClosedAt: string | null; shortCloseReason: string | null; shortCloseNote: string | null; closedBy: string | null } = {
    status,
    shortClosedAt: null,
    shortCloseReason: null,
    shortCloseNote: null,
    closedBy: null,
  };
  const audits: AuditEntry[] = [];
  let committed = 0;
  let rolledBack = 0;
  const visible = (s: ResolvedScope) => s.warehouseIds.length === 0 || s.warehouseIds.includes(WH);

  const detail = (): PurchaseOrderDetailResponse => ({
    id: PO_ID,
    poNumber: 'PO-2026-000311',
    farmerId: IDS.farmer,
    listingId: '7c0d2b63-0000-4000-8000-000000000312',
    warehouseId: WH,
    cropId: '7c0d2b63-0000-4000-8000-000000000313',
    grade: 'GRADE_1',
    quantityKg: '100.000',
    pricePerKg: '40.00',
    totalAmount: '4000.00',
    status: po.status as PurchaseOrderDetailResponse['status'],
    expectedDeliveryDate: null,
    issuedAt: '2026-12-10T05:00:00.000Z',
    shortClosedAt: po.shortClosedAt,
    shortCloseReason: po.shortCloseReason as PurchaseOrderDetailResponse['shortCloseReason'],
    shortCloseNote: po.shortCloseNote,
    goodsReceipts: [],
  });

  const repo = {
    lockPurchaseOrderForClose: async (_tx: Executor, id: string, s: ResolvedScope) =>
      id === PO_ID && visible(s)
        ? { id: PO_ID, status: po.status, warehouseId: WH, quantityKg: '100.000', receivedGrossQtyKg: '80.000' }
        : null,
    markClosedShort: async (_tx: Executor, _id: string, data: { closedBy: string; reason: string; note: string | null }) => {
      po.status = 'RECEIVED';
      po.shortClosedAt = '2026-12-15T06:00:00.000Z';
      po.shortCloseReason = data.reason;
      po.shortCloseNote = data.note;
      po.closedBy = data.closedBy;
    },
    recordAudit: async (_tx: Executor, entry: AuditEntry) => {
      if (options.failAudit === true) throw new Error('AUDIT_LOG_FAILED');
      audits.push(entry);
      return 'audit-1';
    },
    findPurchaseOrderById: async (_tx: Executor, id: string, s: ResolvedScope) => (id === PO_ID && visible(s) ? detail() : null),
  } as unknown as PurchaseOrdersRepo;

  const tx = { query: async () => ({ rows: [] }) } as unknown as Executor;
  const snapshot = { ...po };
  const service = createPurchaseOrdersService(repo, async (fn) => {
    try {
      const result = await fn(tx);
      committed += 1;
      return result;
    } catch (error) {
      rolledBack += 1;
      Object.assign(po, snapshot);
      throw error;
    }
  });
  return {
    po,
    audits,
    counts: () => ({ committed, rolledBack }),
    close: (body: Record<string, unknown>, warehouseIds: string[] = [WH], id: string = PO_ID) =>
      service.closeShort(admin, scopeFor(warehouseIds), id, closeShortBody.parse(body)),
  };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const outcome = await promise.then(
    () => new Error('expected a rejection'),
    (e: unknown) => e,
  );
  if (!(outcome instanceof AppError)) throw outcome;
  return outcome;
}

describe('BR-321: close a partially received purchase order short', () => {
  it('BR-321: a PARTIALLY_RECEIVED order closes to RECEIVED with its reason, and one audit row records it', async () => {
    const w = world('PARTIALLY_RECEIVED');
    const res = await w.close({ reason: 'FARMER_NOT_DELIVERED_BALANCE', note: 'Farmer confirmed no more harvest' });
    expect(res.status).toBe('RECEIVED');
    expect(res.shortCloseReason).toBe('FARMER_NOT_DELIVERED_BALANCE');
    expect(res.shortCloseNote).toBe('Farmer confirmed no more harvest');
    expect(res.shortClosedAt).not.toBeNull();
    expect(w.po.closedBy).toBe(admin.userId);
    expect(w.audits).toHaveLength(1);
    const audit = w.audits[0]!;
    expect(audit.actionCode).toBe('purchase.order.close_short');
    expect(audit.entityType).toBe('purchase_order');
    expect(audit.entityId).toBe(PO_ID);
    expect(audit.warehouseId).toBe(WH);
    expect(audit.before).toEqual({ status: 'PARTIALLY_RECEIVED' });
    expect(audit.after).toMatchObject({ status: 'RECEIVED', reason: 'FARMER_NOT_DELIVERED_BALANCE', outstandingQtyKg: '20.000' });
  });

  it('BR-321: an order in any other state is 409 INVALID_STATE_TRANSITION and nothing is written', async () => {
    for (const status of ['ISSUED', 'RECEIVED', 'CANCELLED']) {
      const w = world(status);
      const err = await rejection(w.close({ reason: 'TRANSIT_LOSS' }));
      expect(err.code).toBe('INVALID_STATE_TRANSITION');
      expect(err.status).toBe(409);
      expect(w.po.status).toBe(status);
      expect(w.audits).toHaveLength(0);
    }
  });

  it("BR-321: another warehouse's order is 404 NOT_FOUND, the same as an unknown id, and nothing is written", async () => {
    const w = world('PARTIALLY_RECEIVED');
    const other = await rejection(w.close({ reason: 'TRANSIT_LOSS' }, [IDS.warehouseCoonoor]));
    const unknown = await rejection(w.close({ reason: 'TRANSIT_LOSS' }, [WH], '7c0d2b63-0000-4000-8000-0000000003ff'));
    expect(other.code).toBe('NOT_FOUND');
    expect(other.status).toBe(404);
    expect(unknown.code).toBe('NOT_FOUND');
    expect(w.po.status).toBe('PARTIALLY_RECEIVED');
    expect(w.audits).toHaveLength(0);
  });

  it('BR-321: a failing audit row rolls the close back', async () => {
    const w = world('PARTIALLY_RECEIVED', { failAudit: true });
    await expect(w.close({ reason: 'TRANSIT_LOSS' })).rejects.toThrow('AUDIT_LOG_FAILED');
    expect(w.counts()).toEqual({ committed: 0, rolledBack: 1 });
    expect(w.po.status).toBe('PARTIALLY_RECEIVED');
  });

  it('BR-321: the body needs a reason, and a note when the reason is OTHER', () => {
    expect(closeShortBody.safeParse({}).success).toBe(false);
    expect(closeShortBody.safeParse({ reason: 'LOST' }).success).toBe(false);
    const other = closeShortBody.safeParse({ reason: 'OTHER' });
    expect(other.success).toBe(false);
    expect(other.success ? [] : other.error.issues.map((i) => i.path.join('.'))).toContain('note');
    expect(closeShortBody.safeParse({ reason: 'OTHER', note: '   ' }).success).toBe(false);
    expect(closeShortBody.safeParse({ reason: 'OTHER', note: 'x'.repeat(501) }).success).toBe(false);
    expect(closeShortBody.parse({ reason: 'OTHER', note: ' gone ' })).toEqual({ reason: 'OTHER', note: 'gone' });
    expect(closeShortBody.safeParse({ reason: 'TRANSIT_LOSS', extra: 1 }).success).toBe(false);
  });
});
