/**
 * BR-197 against PostgreSQL: the own-ledger read resolves the order number of an online-checkout
 * ORDER_DEBIT (ref_id = cart id) through orders.cart_id, at READ time. Nothing in the append-only
 * ledger is updated. Everything runs inside one transaction that is rolled back.
 *
 * The decision rule itself (exactly one order -> its number, else null) is unit-tested in
 * wallet.order-number.test.ts; this file proves the SQL finds the right rows.
 *
 * Skips visibly when no migrated database is configured.
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { newId } from '../../test/factories.js';
import { randomMobile, requireDatabaseTables } from '../../test/dbFixtures.js';
import { walletRepo } from './wallet.repo.js';

class RollbackFixture extends Error {}

const dbReady = (): Promise<boolean> =>
  requireDatabaseTables('customers', 'carts', 'orders', 'wallets', 'wallet_transactions', 'warehouses');

async function inRolledBackTx(fn: (tx: Executor) => Promise<void>): Promise<void> {
  const { withTransaction } = await import('../../db/pool.js');
  await withTransaction(async (tx) => {
    await fn(tx);
    throw new RollbackFixture();
  }).catch((e: unknown) => {
    if (!(e instanceof RollbackFixture)) throw e;
  });
}

async function addCustomer(tx: Executor): Promise<string> {
  const userId = newId();
  await tx.query(`INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-197 Customer', 'CUSTOMER', 'ACTIVE')`, [
    userId,
    randomMobile(),
  ]);
  const id = newId();
  await tx.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [id, userId, `CUST-197-${id.slice(0, 8)}`]);
  return id;
}

async function addWarehouse(tx: Executor): Promise<string> {
  const id = newId();
  await tx.query(`INSERT INTO warehouses (id, code, name) VALUES ($1, $2, 'BR-197 Warehouse')`, [id, `WH-197-${id.slice(0, 8)}`]);
  return id;
}

async function addCart(tx: Executor, customerId: string): Promise<string> {
  const id = newId();
  await tx.query(`INSERT INTO carts (id, customer_id, status) VALUES ($1, $2, 'CONVERTED')`, [id, customerId]);
  return id;
}

async function addOrder(tx: Executor, customerId: string, warehouseId: string, cartId: string | null): Promise<{ id: string; number: string }> {
  const id = newId();
  const number = `TOH-197-${id.slice(0, 8)}`;
  await tx.query(
    `INSERT INTO orders (id, order_number, customer_id, warehouse_id, cart_id, channel, total_amount, payment_method, payment_status, status)
     VALUES ($1, $2, $3, $4, $5, 'ONLINE', 100.00, 'WALLET', 'PAID', 'CONFIRMED')`,
    [id, number, customerId, warehouseId, cartId],
  );
  return { id, number };
}

async function addTxn(
  tx: Executor,
  walletId: string,
  t: { direction: 'CREDIT' | 'DEBIT'; type: string; amount: string; refType?: string; refId?: string; at: string },
): Promise<string> {
  const id = newId();
  await tx.query(
    `INSERT INTO wallet_transactions (id, wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9::timestamptz)`,
    [id, walletId, `br197-${id}`, t.direction, t.type, t.amount, t.refType ?? null, t.refId ?? null, t.at],
  );
  return id;
}

describe('BR-197: own-ledger orderNumber resolves cart-referenced checkout debits (PostgreSQL, rolled back)', () => {
  it('BR-197: a checkout debit (ref_id = cart) shows its order number; an ambiguous cart, a top-up and another customer\'s order with the same cart id do not', async (ctx) => {
    if (!(await dbReady())) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const wh = await addWarehouse(tx);
      const me = await addCustomer(tx);
      const other = await addCustomer(tx);
      const wallet = newId();
      await tx.query(`INSERT INTO wallets (id, owner_type, customer_id) VALUES ($1, 'CUSTOMER', $2)`, [wallet, me]);

      // One cart -> one order: the normal online checkout.
      const cartOne = await addCart(tx, me);
      const placed = await addOrder(tx, me, wh, cartOne);
      // A cart that (abnormally) produced two orders: ambiguous, so no number.
      const cartTwo = await addCart(tx, me);
      await addOrder(tx, me, wh, cartTwo);
      await addOrder(tx, me, wh, cartTwo);
      // A counter-sale debit whose ref_id IS the order id keeps working.
      const direct = await addOrder(tx, me, wh, null);
      // Another customer's order on a cart id my debit points at must never be shown to me.
      const foreignCart = await addCart(tx, other);
      await addOrder(tx, other, wh, foreignCart);

      const topup = await addTxn(tx, wallet, { direction: 'CREDIT', type: 'TOPUP_DIGITAL', amount: '1000.00', at: '2026-12-04T01:00:00Z' });
      const debitOne = await addTxn(tx, wallet, { direction: 'DEBIT', type: 'ORDER_DEBIT', amount: '100.00', refType: 'ORDER', refId: cartOne, at: '2026-12-04T02:00:00Z' });
      const debitTwo = await addTxn(tx, wallet, { direction: 'DEBIT', type: 'ORDER_DEBIT', amount: '100.00', refType: 'ORDER', refId: cartTwo, at: '2026-12-04T03:00:00Z' });
      const debitDirect = await addTxn(tx, wallet, { direction: 'DEBIT', type: 'ORDER_DEBIT', amount: '100.00', refType: 'ORDER', refId: direct.id, at: '2026-12-04T04:00:00Z' });
      const debitForeign = await addTxn(tx, wallet, { direction: 'DEBIT', type: 'ORDER_DEBIT', amount: '100.00', refType: 'ORDER', refId: foreignCart, at: '2026-12-04T05:00:00Z' });

      const ledgerBefore = await tx.query(`SELECT id, ref_id FROM wallet_transactions WHERE wallet_id = $1 ORDER BY id`, [wallet]);

      const page = await walletRepo.listTransactions(tx, wallet, { limit: 20, tab: 'all' });
      const byId = new Map(page.items.map((i) => [i.id, i]));
      expect(byId.get(debitOne)!.orderNumber).toBe(placed.number);
      expect(byId.get(debitOne)!.refId).toBe(cartOne); // the ledger row is untouched
      expect(byId.get(debitTwo)!.orderNumber).toBeNull();
      expect(byId.get(debitDirect)!.orderNumber).toBe(direct.number);
      expect(byId.get(debitForeign)!.orderNumber).toBeNull();
      expect(byId.get(topup)!.orderNumber).toBeNull();
      expect(page.items).toHaveLength(5); // the lateral join never multiplies rows

      // Read-only: no ledger row changed.
      const ledgerAfter = await tx.query(`SELECT id, ref_id FROM wallet_transactions WHERE wallet_id = $1 ORDER BY id`, [wallet]);
      expect(ledgerAfter.rows).toEqual(ledgerBefore.rows);
    });
  });
});
