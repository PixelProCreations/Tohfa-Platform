/**
 * BR-197: own-ledger rows that refer to an order carry that order's `orderNumber`.
 *
 * The online checkout's ORDER_DEBIT row is written with `ref_type = 'ORDER'` but `ref_id = the CART
 * id` (orders.service.ts checkout), so a join on `orders.id = ref_id` never matched and the customer
 * app could not show "Order TOH-...". `wallet_transactions` is append-only, so the fix is at READ
 * time: the query also looks the order(s) up through `orders.cart_id`, and the row gets that number
 * only when the cart produced EXACTLY ONE order (deterministic; a cart with zero or several orders
 * is ambiguous and shows no number rather than a guessed one).
 *
 * Unit test over a fake Executor that returns what the SQL would return. The SQL join itself is
 * covered by wallet.order-number.db.test.ts against a migrated database.
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { newId } from '../../test/factories.js';
import { walletRepo, type WalletTransactionRow } from './wallet.repo.js';

type ListRow = WalletTransactionRow & {
  cursor_ts: string;
  order_number: string | null;
  cart_order_numbers: string[] | null;
};

function row(over: Partial<ListRow>): ListRow {
  return {
    id: newId(),
    wallet_id: newId(),
    idempotency_key: `k-${newId()}`,
    direction: 'DEBIT',
    type: 'ORDER_DEBIT',
    amount: '240.00',
    balance_after: '760.00',
    ref_type: 'ORDER',
    ref_id: newId(),
    remarks: null,
    created_by: null,
    created_at: new Date('2026-12-04T05:30:00.000Z'),
    fiscal_cash_tag: null,
    warehouse_id: null,
    cursor_ts: '2026-12-04T05:30:00.000000Z',
    order_number: null,
    cart_order_numbers: null,
    ...over,
  };
}

function fakeDb(rows: ListRow[]): { db: Executor; sql: string[] } {
  const sql: string[] = [];
  const db = {
    query: async (text: string) => {
      sql.push(text);
      return { rows, rowCount: rows.length };
    },
  } as unknown as Executor;
  return { db, sql };
}

describe('BR-197: own-ledger orderNumber for online-checkout debits (cart-referenced)', () => {
  it('BR-197: an ORDER_DEBIT whose ref_id is a cart that produced exactly one order shows that order number', async () => {
    const { db } = fakeDb([row({ cart_order_numbers: ['TOH-2026-000123'] })]);
    const page = await walletRepo.listTransactions(db, newId(), { limit: 20, tab: 'all' });
    expect(page.items[0]!.orderNumber).toBe('TOH-2026-000123');
  });

  it('BR-197: a cart that produced several orders (or none) gives null, never a guessed number', async () => {
    const { db } = fakeDb([
      row({ cart_order_numbers: ['TOH-2026-000124', 'TOH-2026-000125'] }),
      row({ cart_order_numbers: [] }),
      row({ cart_order_numbers: null }),
    ]);
    const page = await walletRepo.listTransactions(db, newId(), { limit: 20, tab: 'all' });
    expect(page.items.map((i) => i.orderNumber)).toEqual([null, null, null]);
  });

  it('BR-197: a row joined directly to its order (counter-sale debit, ref_id = order id) keeps that number', async () => {
    const { db } = fakeDb([row({ order_number: 'TOH-2026-000200', cart_order_numbers: null })]);
    const page = await walletRepo.listTransactions(db, newId(), { limit: 20, tab: 'all' });
    expect(page.items[0]!.orderNumber).toBe('TOH-2026-000200');
  });

  it('BR-197: only ORDER_DEBIT rows resolve through the cart; a top-up stays null', async () => {
    const { db } = fakeDb([
      row({ type: 'TOPUP_DIGITAL', direction: 'CREDIT', ref_type: 'TOPUP', cart_order_numbers: ['TOH-2026-000999'] }),
    ]);
    const page = await walletRepo.listTransactions(db, newId(), { limit: 20, tab: 'all' });
    expect(page.items[0]!.orderNumber).toBeNull();
  });

  it('BR-197 / BR-16: the cart lookup reads only the order number, scoped to the wallet owner, from no farm table', async () => {
    const { db, sql } = fakeDb([]);
    await walletRepo.listTransactions(db, newId(), { limit: 20, tab: 'all' });
    const text = sql.join('\n');
    expect(text).toMatch(/cart_id\s*=\s*t\.ref_id/);
    expect(text).toMatch(/customer_id\s*=\s*w\.customer_id/);
    expect(text).not.toMatch(/\bfarm(er)?s?\b/i);
  });
});
