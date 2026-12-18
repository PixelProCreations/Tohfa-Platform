/**
 * BR-309: the order stock check and the dashboard's shortage count (owner decision 2026-12-15).
 *
 * Unit tests: the pure rule (`evaluateOrderStock`) on hand-built figures, and the service wired to a
 * fake repo / fake executor. The SQL that produces the figures is exercised against a real database
 * in `fulfilment.stockcheck.db.test.ts` (gated on DATABASE_URL).
 */
import { describe, expect, it } from 'vitest';
import { ScopeLevel, RoleCode } from '@tohfa/shared-types';
import { createFulfilmentService } from './fulfilment.service.js';
import type { FulfilmentRepo } from './fulfilment.repo.js';
import { stockCheckResponseSchema } from './fulfilment.schema.js';
import { evaluateOrderStock, countShortOrders, type StockFigureRow } from './stockCheck.rule.js';
import { stockCheckFiguresSql, type StockCheckRepo } from './stockCheck.repo.js';
import { aScope, newId } from '../../test/factories.js';
import type { Executor } from '../../db/pool.js';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const CROP_A = '22222222-2222-4222-8222-222222222222';
const CROP_B = '33333333-3333-4333-8333-333333333333';

function row(overrides: Partial<StockFigureRow> = {}): StockFigureRow {
  return {
    orderId: ORDER_ID,
    orderStatus: 'CONFIRMED',
    orderItemId: newId(),
    cropId: CROP_A,
    cropName: 'Carrot',
    grade: 'A',
    orderedKg: '5.000',
    setAsideKg: '0.000',
    freeShelfKg: '0.000',
    ...overrides,
  };
}

describe('BR-309: evaluateOrderStock (the rule, integer grams)', () => {
  it('BR-309: a line whose stock was already set aside at checkout is IN_STOCK (no double count of its own SALE rows)', () => {
    // The old BR-156 maths compared 5 kg with (shelf - reservations) AFTER checkout had already taken
    // the 5 kg off the shelf, and reported a 5 kg shortage that did not exist.
    const result = evaluateOrderStock([row({ orderedKg: '5.000', setAsideKg: '5.000', freeShelfKg: '0.000' })]);
    expect(result.status).toBe('AVAILABLE');
    expect(result.lines[0]).toMatchObject({
      orderedKg: '5.000',
      reservedKg: '5.000',
      availableStockKg: '0.000',
      availableKg: '5.000',
      shortageKg: '0.000',
      status: 'IN_STOCK',
    });
  });

  it('BR-309: free shelf stock fills the gap the set-aside leaves', () => {
    const result = evaluateOrderStock([row({ orderedKg: '5.000', setAsideKg: '3.000', freeShelfKg: '4.000' })]);
    expect(result.status).toBe('AVAILABLE');
    expect(result.lines[0]).toMatchObject({
      reservedKg: '3.000',
      availableStockKg: '4.000',
      availableKg: '5.000',
      shortageKg: '0.000',
      status: 'IN_STOCK',
    });
  });

  it('BR-309: a real shortage when set-aside + free shelf is less than ordered; the order is INSUFFICIENT', () => {
    const result = evaluateOrderStock([
      row({ orderedKg: '5.000', setAsideKg: '1.000', freeShelfKg: '2.500' }),
      row({ cropId: CROP_B, cropName: 'Beans', orderedKg: '2.000', setAsideKg: '2.000' }),
    ]);
    expect(result.status).toBe('INSUFFICIENT');
    expect(result.lines[0]).toMatchObject({ availableKg: '3.500', shortageKg: '1.500', status: 'SHORTAGE' });
    expect(result.lines[1]).toMatchObject({ availableKg: '2.000', shortageKg: '0.000', status: 'IN_STOCK' });
  });

  it('BR-309: nothing set aside and nothing free is a full shortage', () => {
    const result = evaluateOrderStock([row({ orderedKg: '0.750' })]);
    expect(result.lines[0]).toMatchObject({ availableKg: '0.000', shortageKg: '0.750', status: 'SHORTAGE' });
  });

  it('BR-309: quantities are exact (grams, not floats): 0.1 set aside + 0.2 free covers 0.3 ordered', () => {
    const result = evaluateOrderStock([row({ orderedKg: '0.300', setAsideKg: '0.100', freeShelfKg: '0.200' })]);
    expect(result.lines[0]).toMatchObject({ availableKg: '0.300', shortageKg: '0.000', status: 'IN_STOCK' });
  });

  it('BR-309: a restocked (cancelled) order nets to nothing set aside, so only the free shelf can cover it', () => {
    // The SQL nets the RETURN_IN (ORDER_CANCEL) rows off the SALE rows; a fully restocked order arrives
    // with setAsideKg 0 and the restored kilograms back in the free shelf figure.
    const result = evaluateOrderStock([
      row({ orderStatus: 'CANCELLED', orderedKg: '5.000', setAsideKg: '0.000', freeShelfKg: '5.000' }),
    ]);
    expect(result.lines[0]).toMatchObject({ reservedKg: '0.000', availableKg: '5.000', status: 'IN_STOCK' });
  });

  it('BR-309: two lines of the same crop and grade share one set-aside and one free shelf, in line order', () => {
    const result = evaluateOrderStock([
      row({ orderedKg: '3.000', setAsideKg: '4.000', freeShelfKg: '1.500' }),
      row({ orderedKg: '3.000', setAsideKg: '4.000', freeShelfKg: '1.500' }),
    ]);
    // Group: ordered 6, covered min(6, 4 + 1.5) = 5.5. Line 1 takes 3 set aside; line 2 takes the last
    // 1 set aside and 1.5 free, and is 0.5 short.
    expect(result.lines[0]).toMatchObject({ reservedKg: '3.000', availableKg: '3.000', shortageKg: '0.000' });
    expect(result.lines[1]).toMatchObject({ reservedKg: '1.000', availableKg: '2.500', shortageKg: '0.500', status: 'SHORTAGE' });
    expect(result.status).toBe('INSUFFICIENT');
  });

  it('BR-309: an order with no lines is AVAILABLE with no lines', () => {
    expect(evaluateOrderStock([])).toEqual({ status: 'AVAILABLE', lines: [] });
  });
});

describe('BR-309: countShortOrders (the dashboard figure, same rule)', () => {
  it('BR-309: counts only CONFIRMED orders with at least one SHORTAGE line, each order once', () => {
    const confirmedShort = newId();
    const confirmedCovered = newId();
    const packedShort = newId();
    const pendingShort = newId();
    const rows: StockFigureRow[] = [
      row({ orderId: confirmedShort, orderedKg: '5.000', setAsideKg: '1.000' }),
      row({ orderId: confirmedShort, cropId: CROP_B, orderedKg: '1.000' }),
      row({ orderId: confirmedCovered, orderedKg: '5.000', setAsideKg: '5.000' }),
      row({ orderId: packedShort, orderStatus: 'PACKED', orderedKg: '5.000' }),
      row({ orderId: pendingShort, orderStatus: 'PENDING_PAYMENT', orderedKg: '5.000' }),
    ];
    expect(countShortOrders(rows)).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Service wiring (fake repo, fake executor)
// ---------------------------------------------------------------------------------------------

const WH_OWN = '44444444-4444-4444-8444-444444444444';
const WH_OTHER = '55555555-5555-4555-8555-555555555555';

function fakeOrder(warehouseId: string) {
  return { id: ORDER_ID, orderNumber: 'TOH-2026-000099', status: 'CONFIRMED', warehouseId };
}

function subScope() {
  return aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [WH_OWN] });
}

function service(opts: {
  order: ReturnType<typeof fakeOrder> | null;
  figures?: StockFigureRow[];
  calls?: { filter: unknown }[];
  db?: Executor;
}) {
  const repo = { findOrderForFulfilment: async () => opts.order } as unknown as FulfilmentRepo;
  const stockRepo: StockCheckRepo = {
    async stockFigures(_db, filter) {
      opts.calls?.push({ filter });
      return opts.figures ?? [];
    },
  };
  return createFulfilmentService({
    repo,
    stockRepo,
    db: opts.db ?? ({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor),
  });
}

describe('BR-309: GET /admin/orders/{id}/stock-check (service)', () => {
  it('BR-309: answers the rule for an order in scope, in the documented response shape', async () => {
    const calls: { filter: unknown }[] = [];
    const s = service({
      order: fakeOrder(WH_OWN),
      calls,
      figures: [row({ orderedKg: '5.000', setAsideKg: '5.000' }), row({ cropId: CROP_B, orderedKg: '2.000', freeShelfKg: '1.000' })],
    });
    const result = await s.checkStock(subScope(), ORDER_ID);
    expect(stockCheckResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ orderId: ORDER_ID, orderNumber: 'TOH-2026-000099', status: 'INSUFFICIENT' });
    expect(result.lines.map((l) => l.status)).toEqual(['IN_STOCK', 'SHORTAGE']);
    expect(calls).toEqual([{ filter: { orderId: ORDER_ID } }]);
  });

  it("BR-309 / BR-30: a Sub admin asking for another warehouse's order gets 404 and no stock is read", async () => {
    const calls: { filter: unknown }[] = [];
    const s = service({ order: fakeOrder(WH_OTHER), calls });
    await expect(s.checkStock(subScope(), ORDER_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(calls).toEqual([]);
  });

  it('BR-309: an unknown order is 404', async () => {
    const s = service({ order: null });
    await expect(s.checkStock(aScope(), ORDER_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('BR-309: a PACKED order still answers (not 404)', async () => {
    const s = service({ order: { ...fakeOrder(WH_OWN), status: 'PACKED' }, figures: [row({ orderStatus: 'PACKED' })] });
    const result = await s.checkStock(aScope(), ORDER_ID);
    expect(result.lines).toHaveLength(1);
  });
});

describe('BR-309: GET /admin/orders/summary stockShortageOrders (service)', () => {
  function summaryDb(): Executor {
    return {
      query: async (sql: string) => {
        if (sql.includes('GROUP BY o.status')) return { rows: [{ status: 'CONFIRMED', count: '3' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Executor;
  }

  it('BR-309: counts CONFIRMED orders with a shortage, reading the figures with the summary filters', async () => {
    const calls: { filter: unknown }[] = [];
    const short = newId();
    const s = service({
      order: null,
      calls,
      db: summaryDb(),
      figures: [
        row({ orderId: short, orderedKg: '5.000' }),
        row({ orderId: newId(), orderedKg: '5.000', setAsideKg: '5.000' }),
        row({ orderId: newId(), orderStatus: 'PACKED', orderedKg: '5.000' }),
      ],
    });
    const result = await s.getOrdersSummary(subScope(), { from: '2026-12-01T00:00:00Z' });
    expect(result.stockShortageOrders).toBe(1);
    expect(calls).toEqual([
      { filter: { status: 'CONFIRMED', warehouseIds: [WH_OWN], from: '2026-12-01T00:00:00Z' } },
    ]);
  });

  it("BR-309 / BR-30: naming a warehouse outside the caller's scope is 0, not 403, and reads no stock", async () => {
    const calls: { filter: unknown }[] = [];
    const s = service({ order: null, calls, db: summaryDb() });
    const result = await s.getOrdersSummary(subScope(), { warehouseId: WH_OTHER });
    expect(result.stockShortageOrders).toBe(0);
    expect(calls).toEqual([]);
  });

  it('BR-309: an all-scope caller filtering one warehouse passes that warehouse', async () => {
    const calls: { filter: unknown }[] = [];
    const s = service({ order: null, calls, db: summaryDb() });
    await s.getOrdersSummary(aScope(), { warehouseId: WH_OTHER });
    expect(calls).toEqual([{ filter: { status: 'CONFIRMED', warehouseId: WH_OTHER } }]);
  });
});

describe('BR-309: the shared SQL', () => {
  const sql = stockCheckFiguresSql('o.id = $1');

  it('BR-309: set-aside reads only the ledger rows of this order: SALE (ORDER) less RETURN_IN (ORDER_CANCEL, return_request)', () => {
    expect(sql).toMatch(/ref_type = 'ORDER'\s+AND l\.ref_id = so\.order_id\s+AND l\.movement_type = 'SALE'/);
    expect(sql).toMatch(/ref_type = 'ORDER_CANCEL'\s+AND l\.ref_id = so\.order_id\s+AND l\.movement_type = 'RETURN_IN'/);
    expect(sql).toMatch(/ref_type = 'return_request'\s+AND l\.ref_id = rr\.id\s+AND l\.movement_type = 'RETURN_IN'/);
  });

  it("BR-309 / BR-100: free shelf is the shared shelfFreeSql over ACTIVE batches at the order's warehouse", () => {
    expect(sql).toContain('shelf_a.reserved_qty');
    expect(sql).toMatch(/b\.status = 'ACTIVE'/);
  });

  it('BR-309 / BR-16: selects no farmer column', () => {
    expect(sql).not.toMatch(/farmer/i);
  });
});
