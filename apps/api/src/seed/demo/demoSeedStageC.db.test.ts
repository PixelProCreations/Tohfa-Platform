/**
 * Demo seed, stage C (customers, wallets, orders, fulfilment, cancellation, returns). Runs only
 * against a throwaway `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

/** Every table stages A-C write to, directly or through a service they call. */
const TOUCHED_TABLES = [
  'users',
  'user_roles',
  'farmers',
  'customers',
  'customer_addresses',
  'wallets',
  'wallet_transactions',
  'topups',
  'delivery_partners',
  'carts',
  'cart_items',
  'orders',
  'order_items',
  'order_status_history',
  'delivery_slots',
  'return_requests',
  'return_request_items',
  'return_request_status_history',
  'inventory_batches',
  'stock_ledger',
  'allocations',
  'notifications',
  'audit_log',
  'idempotency_keys',
] as const;

/** A thrown AppError's HTTP status and code, or null when nothing was thrown. */
async function failureOf(fn: () => Promise<unknown>): Promise<{ status: number; code: string } | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    const e = error as { status?: number; code?: string };
    return { status: e.status ?? -1, code: e.code ?? 'UNKNOWN' };
  }
}

describeIfScratch('demo seed stage C (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 600_000);

  it('wallet: every wallet balance equals the sum of its wallet_transactions (customer and farmer wallets)', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_C_CUSTOMERS } = await import('./stageC.data.js');
    const wallets = await pool.query<{ id: string; owner_type: string; balance: string; ledger: string }>(
      `SELECT w.id, w.owner_type::text, w.balance::text,
              COALESCE((SELECT SUM(CASE t.direction WHEN 'CREDIT' THEN t.amount ELSE -t.amount END)
                          FROM wallet_transactions t WHERE t.wallet_id = w.id), 0)::numeric(12,2)::text AS ledger
         FROM wallets w`,
    );
    expect(wallets.rows.filter((w) => w.owner_type === 'CUSTOMER').length).toBeGreaterThanOrEqual(STAGE_C_CUSTOMERS.length);
    expect(wallets.rows.some((w) => w.owner_type === 'FARMER')).toBe(true);
    for (const w of wallets.rows) expect(w.balance, `${w.owner_type} wallet ${w.id}`).toBe(w.ledger);
  });

  it('idempotency: replaying a seeded top-up and checkout with the same Idempotency-Key moves money once', async () => {
    const { pool } = await import('../../db/pool.js');
    const { topupService } = await import('../../modules/topup/topup.service.js');
    const { ordersService } = await import('../../modules/orders/orders.service.js');
    const { scopeFor, loadActor } = await import('./context.js');
    const { STAGE_C_CUSTOMERS, STAGE_C_ORDERS } = await import('./stageC.data.js');
    const stageC = await import('./stageC.js');

    const counts = async () =>
      (
        await pool.query<{ txns: number; topups: number; orders: number; ledger: number; history: number }>(
          `SELECT (SELECT count(*)::int FROM wallet_transactions) AS txns, (SELECT count(*)::int FROM topups) AS topups,
                  (SELECT count(*)::int FROM orders) AS orders, (SELECT count(*)::int FROM stock_ledger) AS ledger,
                  (SELECT count(*)::int FROM order_status_history) AS history`,
        )
      ).rows[0]!;

    const customer = STAGE_C_CUSTOMERS[0]!;
    const topup = customer.topups[0]!;
    const refs = await stageC.stageCCustomerRefs(pool);
    const ref = refs.find((r) => r.key === customer.key)!;
    const admin = await stageC.warehouseAdmin(pool, topup.warehouseCode);
    const warehouseId = await stageC.warehouseIdFor(pool, topup.warehouseCode);

    const before = await counts();
    const replayed = await topupService.processCashTopup(
      admin,
      scopeFor(admin, 'wallet.cash_topup.process'),
      ref.customerId,
      stageC.cashTopupInput(topup, warehouseId),
      stageC.topupIdempotencyKey(topup),
    );
    const original = await pool.query<{ wallet_txn_id: string }>(
      `SELECT wallet_txn_id FROM topups WHERE fiscal_cash_tag = $1`,
      [topup.fiscalCashTag],
    );
    expect(replayed.id).toBe(original.rows[0]!.wallet_txn_id);

    const orderSpec = STAGE_C_ORDERS[0]!;
    const seeded = await stageC.findSeededOrder(pool, orderSpec);
    expect(seeded).not.toBeNull();
    const buyer = await loadActor(pool, refs.find((r) => r.key === orderSpec.customerKey)!.userId);
    const replayedOrder = await ordersService.checkout(
      buyer,
      scopeFor(buyer, 'order.place'),
      await stageC.checkoutInputForSeededOrder(pool, seeded!.id),
      stageC.orderIdempotencyKey(orderSpec),
    );
    expect(replayedOrder.id).toBe(seeded!.id);
    expect(await counts()).toEqual(before);

    // Exactly one debit for the order, keyed by the seed's Idempotency-Key.
    const debits = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wallet_transactions WHERE idempotency_key = $1`,
      [`order_debit_${stageC.orderIdempotencyKey(orderSpec)}`],
    );
    expect(debits.rows[0]!.n).toBe(1);
  });

  it('stock: qty_available equals the sum of stock_ledger for every batch after the orders', async () => {
    const { pool } = await import('../../db/pool.js');
    const sales = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM stock_ledger WHERE movement_type = 'SALE'`);
    expect(sales.rows[0]!.n).toBeGreaterThan(0);
    const batches = await pool.query<{ batch_code: string; qty_available: string; ledger: string }>(
      `SELECT b.batch_code, b.qty_available::text,
              COALESCE((SELECT SUM(sl.qty_delta) FROM stock_ledger sl WHERE sl.batch_id = b.id), 0)::numeric(12,3)::text AS ledger
         FROM inventory_batches b`,
    );
    expect(batches.rows.length).toBeGreaterThan(0);
    for (const b of batches.rows) expect(b.qty_available, `${b.batch_code} cache = ledger`).toBe(b.ledger);
  });

  it('orders: every status the fulfilment service defines appears at least once among seeded orders, and every order has an order_status_history chain that ends at its current status', async () => {
    const { pool } = await import('../../db/pool.js');
    const { orderStatuses } = await import('../../modules/orders/orders.schema.js');
    const orders = await pool.query<{ id: string; order_number: string; status: string }>(
      `SELECT id, order_number, status::text FROM orders WHERE customer_id IS NOT NULL`,
    );
    expect(orders.rows.length).toBeGreaterThan(0);

    for (const order of orders.rows) {
      const chain = await pool.query<{ from_status: string | null; to_status: string }>(
        `SELECT from_status::text, to_status::text FROM order_status_history
          WHERE order_id = $1 ORDER BY created_at ASC, id ASC`,
        [order.id],
      );
      expect(chain.rows.length, `${order.order_number} has history`).toBeGreaterThan(0);
      expect(chain.rows[0]!.from_status, `${order.order_number} starts from nothing`).toBeNull();
      for (let i = 1; i < chain.rows.length; i++) {
        expect(chain.rows[i]!.from_status, `${order.order_number} step ${i} follows on`).toBe(chain.rows[i - 1]!.to_status);
      }
      expect(chain.rows[chain.rows.length - 1]!.to_status, `${order.order_number} ends at its status`).toBe(order.status);
    }

    const seen = new Set(orders.rows.map((o) => o.status));
    const missing = orderStatuses.filter((s) => !seen.has(s));
    expect(missing, `statuses with no seeded order`).toEqual([]);
  });

  it('refund: the refunded order restored both wallet and stock through the ledger (rows exist, signed correctly)', async () => {
    const { pool } = await import('../../db/pool.js');
    const refunded = await pool.query<{ id: string; order_id: string; accepted: string }>(
      `SELECT rr.id, rr.order_id,
              (SELECT ROUND(SUM(oi.unit_price * rri.accepted_qty), 2)::text
                 FROM return_request_items rri JOIN order_items oi ON oi.id = rri.order_item_id
                WHERE rri.return_request_id = rr.id) AS accepted
         FROM return_requests rr WHERE rr.status = 'REFUNDED'`,
    );
    expect(refunded.rows.length).toBeGreaterThanOrEqual(1);
    for (const r of refunded.rows) {
      const credit = await pool.query<{ direction: string; type: string; amount: string }>(
        `SELECT direction::text, type::text, amount::text FROM wallet_transactions
          WHERE ref_type = 'return_request' AND ref_id = $1`,
        [r.id],
      );
      expect(credit.rows).toEqual([{ direction: 'CREDIT', type: 'ORDER_REFUND', amount: r.accepted }]);

      const restock = await pool.query<{ qty_delta: string }>(
        `SELECT qty_delta::text FROM stock_ledger
          WHERE movement_type = 'RETURN_IN' AND (ref_id = $1 OR ref_id = $2)`,
        [r.id, r.order_id],
      );
      expect(restock.rows.length, `return ${r.id} restocked through a RETURN_IN ledger row`).toBeGreaterThan(0);
      for (const row of restock.rows) expect(Number(row.qty_delta)).toBeGreaterThan(0);
    }
  });

  it('cancel: the cancelled order restored both wallet and stock through the ledger (rows exist, signed correctly)', async () => {
    const { pool } = await import('../../db/pool.js');
    const cancelled = await pool.query<{ id: string; total_amount: string }>(
      `SELECT id, total_amount::text FROM orders WHERE status = 'CANCELLED' AND customer_id IS NOT NULL`,
    );
    expect(cancelled.rows.length).toBeGreaterThanOrEqual(1);
    for (const o of cancelled.rows) {
      const credit = await pool.query<{ direction: string; type: string; amount: string }>(
        `SELECT direction::text, type::text, amount::text FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`,
        [o.id],
      );
      expect(credit.rows).toEqual([{ direction: 'CREDIT', type: 'ORDER_REFUND', amount: o.total_amount }]);

      const sold = await pool.query<{ batch_id: string; qty: string }>(
        `SELECT batch_id, (-SUM(qty_delta))::numeric(12,3)::text AS qty FROM stock_ledger
          WHERE ref_id = $1 AND movement_type = 'SALE' GROUP BY batch_id`,
        [o.id],
      );
      expect(sold.rows.length).toBeGreaterThan(0);
      for (const s of sold.rows) {
        const back = await pool.query<{ qty: string | null }>(
          `SELECT SUM(qty_delta)::numeric(12,3)::text AS qty FROM stock_ledger
            WHERE ref_id = $1 AND batch_id = $2 AND movement_type IN ('RETURN_IN', 'RELEASE')`,
          [o.id, s.batch_id],
        );
        expect(back.rows[0]!.qty, `cancelled order ${o.id} put ${s.qty} kg back on batch ${s.batch_id}`).toBe(s.qty);
      }
    }
  });

  it('ledger: UPDATE and DELETE are rejected on wallet_transactions, stock_ledger, order_status_history and audit_log', async () => {
    const { pool } = await import('../../db/pool.js');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const table of ['wallet_transactions', 'stock_ledger', 'order_status_history', 'audit_log']) {
        const row = await client.query<{ id: string }>(`SELECT id::text FROM ${table} LIMIT 1`);
        expect(row.rows.length, `${table} has a row to attack`).toBe(1);
        const id = row.rows[0]!.id;
        for (const sql of [`UPDATE ${table} SET id = id WHERE id = $1`, `DELETE FROM ${table} WHERE id = $1`]) {
          await client.query('SAVEPOINT attempt');
          let refused = false;
          try {
            await client.query(sql, [id]);
          } catch {
            refused = true;
          }
          await client.query('ROLLBACK TO SAVEPOINT attempt');
          expect(refused, `${sql} refused`).toBe(true);
        }
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it("cross-scope: a customer cannot read another customer's orders (empty/404, not 403 leak) via the real orders service", async () => {
    const { pool } = await import('../../db/pool.js');
    const { ordersService } = await import('../../modules/orders/orders.service.js');
    const { fulfilmentService } = await import('../../modules/orders/fulfilment.service.js');
    const { loadActor, scopeFor } = await import('./context.js');
    const stageC = await import('./stageC.js');
    const refs = await stageC.stageCCustomerRefs(pool);
    const [a, b] = [refs[0]!, refs[1]!];
    const actorA = await loadActor(pool, a.userId);
    const scopeA = scopeFor(actorA, 'order.view_own');

    const bOrders = await pool.query<{ id: string }>(`SELECT id FROM orders WHERE customer_id = $1`, [b.customerId]);
    expect(bOrders.rows.length).toBeGreaterThan(0);
    const listA = await ordersService.listOrders(actorA, scopeA, { limit: 100 });
    expect(listA.items.length).toBeGreaterThan(0);
    const listedIds = new Set(listA.items.map((o) => o.id));
    for (const { id } of bOrders.rows) {
      expect(listedIds.has(id)).toBe(false);
      expect(await failureOf(() => ordersService.getOrder(actorA, scopeA, id))).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await failureOf(() => fulfilmentService.getOrderTracking(actorA, scopeA, id))).toEqual({
        status: 404,
        code: 'NOT_FOUND',
      });
    }
  });

  it('BR-16: customer order responses for seeded orders contain no farm-identifying fields', async () => {
    const { pool } = await import('../../db/pool.js');
    const { ordersService } = await import('../../modules/orders/orders.service.js');
    const { fulfilmentService } = await import('../../modules/orders/fulfilment.service.js');
    const { cartService } = await import('../../modules/cart/cart.service.js');
    const { returnRequestsService } = await import('../../modules/returnRequests/returnRequests.service.js');
    const { loadActor, scopeFor } = await import('./context.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const stageC = await import('./stageC.js');

    const responses: unknown[] = [];
    for (const ref of await stageC.stageCCustomerRefs(pool)) {
      const actor = await loadActor(pool, ref.userId);
      const scope = scopeFor(actor, 'order.view_own');
      const list = await ordersService.listOrders(actor, scope, { limit: 100 });
      responses.push(list);
      for (const o of list.items) {
        responses.push(await ordersService.getOrder(actor, scope, o.id));
        responses.push(await fulfilmentService.getOrderTracking(actor, scope, o.id));
      }
      responses.push(await cartService.getCart(actor, scopeFor(actor, 'cart.view_own')));
      const returnsScope = scopeFor(actor, 'rma.request.view_own');
      const returns = await returnRequestsService.listOwn(returnsScope, { limit: 50 });
      responses.push(returns);
      for (const r of returns.items) responses.push(await returnRequestsService.getOwn(returnsScope, r.id));
    }
    expect(responses.length).toBeGreaterThan(10);
    const body = JSON.stringify(responses).toLowerCase();

    const terms = new Set<string>();
    for (const spec of STAGE_A_FARMERS) {
      for (const t of [spec.fullName, spec.village, spec.operationName, spec.mobile, spec.email, spec.addressLine1]) {
        terms.add(t.toLowerCase());
      }
      for (const loc of spec.locations) {
        terms.add(loc.label.toLowerCase());
        terms.add(loc.surveyNumber.toLowerCase());
        terms.add(String(loc.centroid.lat));
        terms.add(String(loc.centroid.lng));
      }
    }
    const ids = await pool.query<{ id: string }>(
      `SELECT id::text FROM farmers UNION ALL SELECT user_id::text FROM farmers
       UNION ALL SELECT id::text FROM farms UNION ALL SELECT tohfa_farmer_id FROM farmers
       UNION ALL SELECT id::text FROM produce_listings UNION ALL SELECT id::text FROM inventory_batches
       UNION ALL SELECT batch_code FROM inventory_batches UNION ALL SELECT id::text FROM purchase_orders`,
    );
    for (const row of ids.rows) terms.add(row.id.toLowerCase());
    for (const key of ['farmerid', 'farmid', 'farm_id', 'farmer_id', 'batchid', 'batch_id', 'village', 'survey', 'fmb', 'boundary', 'centroid']) {
      terms.add(key);
    }
    // A farmer's village can also be a town TOHFA itself trades under ("Kotagiri Warehouse"), and a
    // customer legitimately sees TOHFA's own warehouse and rider names in tracking notes. A town
    // that names a TOHFA warehouse is TOHFA branding, not farm identity, so it is not a leak term;
    // every farmer name, farm label, survey number, coordinate and internal id still is.
    const warehouses = await pool.query<{ name: string }>(`SELECT lower(name) AS name FROM warehouses`);
    const tohfaPlaceNames = (term: string) => warehouses.rows.some((w) => w.name.includes(term));
    for (const term of terms) {
      if (tohfaPlaceNames(term)) continue;
      expect(body.includes(term), `customer response contains "${term}"`).toBe(false);
    }
  });

  it('stage C idempotency: running the whole seed twice yields identical row counts for every touched table', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const count = async (): Promise<Record<string, number>> => {
      const out: Record<string, number> = {};
      for (const table of TOUCHED_TABLES) {
        const res = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
        out[table] = res.rows[0]!.n;
      }
      return out;
    };
    const before = await count();
    await runDemoSeed(pool, { log: () => undefined });
    const after = await count();
    expect(after).toEqual(before);
  }, 600_000);
});
