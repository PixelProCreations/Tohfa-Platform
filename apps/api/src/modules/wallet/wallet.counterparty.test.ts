/**
 * BR-326: a wallet transfer's row in the customer's own ledger (GET /wallets/me/transactions) names
 * the other party of the transfer by display name only (users.full_name, trimmed). Never the id,
 * the email or the mobile of that person. Every other row has `counterparty: null`.
 *
 * Unit tests over a fake Executor that returns what the SQL would return (the same approach as
 * wallet.order-number.test.ts). Which party is "the other one" is decided in TypeScript from the
 * wallet ids the query returns, so these tests exercise that decision directly.
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { RoleCode } from '@tohfa/shared-types';
import { newId } from '../../test/factories.js';
import { walletRepo, type WalletRepo, type WalletRow, type WalletTransactionRow } from './wallet.repo.js';
import { createWalletService } from './wallet.service.js';
import { walletTransactionResponse } from './wallet.schema.js';

type ListRow = WalletTransactionRow & {
  cursor_ts: string;
  order_number: string | null;
  cart_order_numbers: string[] | null;
  xfer_sender_wallet_id: string | null;
  xfer_recipient_wallet_id: string | null;
  xfer_sender_name: string | null;
  xfer_recipient_name: string | null;
  // Columns a careless query could add: they must never reach the response.
  xfer_sender_mobile?: string | null;
  xfer_recipient_mobile?: string | null;
  xfer_sender_email?: string | null;
  xfer_sender_customer_id?: string | null;
  xfer_sender_user_id?: string | null;
};

const GANESH_WALLET = newId();
const KUMAR_WALLET = newId();
const TRANSFER_ID = newId();

function row(over: Partial<ListRow>): ListRow {
  return {
    id: newId(),
    wallet_id: KUMAR_WALLET,
    idempotency_key: `k-${newId()}`,
    direction: 'CREDIT',
    type: 'TOPUP_DIGITAL',
    amount: '200.00',
    balance_after: '200.00',
    ref_type: 'TOPUP',
    ref_id: newId(),
    remarks: null,
    created_by: null,
    created_at: new Date('2026-12-17T05:30:00.000Z'),
    fiscal_cash_tag: null,
    warehouse_id: null,
    cursor_ts: '2026-12-17T05:30:00.000000Z',
    order_number: null,
    cart_order_numbers: null,
    xfer_sender_wallet_id: null,
    xfer_recipient_wallet_id: null,
    xfer_sender_name: null,
    xfer_recipient_name: null,
    ...over,
  };
}

/** Both legs of one transfer Ganesh -> Kumar, as the joined query returns them, with leak bait. */
function transferLeg(walletId: string): ListRow {
  const credit = walletId === KUMAR_WALLET;
  return row({
    wallet_id: walletId,
    direction: credit ? 'CREDIT' : 'DEBIT',
    type: credit ? 'TRANSFER_IN' : 'TRANSFER_OUT',
    ref_type: 'WALLET_TRANSFER',
    ref_id: TRANSFER_ID,
    xfer_sender_wallet_id: GANESH_WALLET,
    xfer_recipient_wallet_id: KUMAR_WALLET,
    xfer_sender_name: '  Ganesh  ',
    xfer_recipient_name: 'Kumar',
    xfer_sender_mobile: '+919876548740',
    xfer_recipient_mobile: '+919688427011',
    xfer_sender_email: 'ganesh@example.com',
    xfer_sender_customer_id: newId(),
    xfer_sender_user_id: newId(),
  });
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

/** Every string and key at any depth. */
function walk(value: unknown, out: { keys: string[]; strings: string[] } = { keys: [], strings: [] }) {
  if (typeof value === 'string') out.strings.push(value);
  else if (Array.isArray(value)) value.forEach((v) => walk(v, out));
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.keys.push(k);
      walk(v, out);
    }
  }
  return out;
}

describe('BR-326: a wallet transfer row names the other party (display name only)', () => {
  it('BR-326a: a received transfer (TRANSFER_IN) names the sender', async () => {
    const { db } = fakeDb([transferLeg(KUMAR_WALLET)]);
    const page = await walletRepo.listTransactions(db, KUMAR_WALLET, { limit: 20, tab: 'all' });
    expect(page.items[0]!.counterparty).toEqual({ displayName: 'Ganesh' });
  });

  it('BR-326b: a sent transfer (TRANSFER_OUT) names the recipient', async () => {
    const { db } = fakeDb([transferLeg(GANESH_WALLET)]);
    const page = await walletRepo.listTransactions(db, GANESH_WALLET, { limit: 20, tab: 'all' });
    expect(page.items[0]!.counterparty).toEqual({ displayName: 'Kumar' });
  });

  it('BR-326c: every non-transfer row has counterparty null', async () => {
    const { db } = fakeDb([
      row({}),
      row({ type: 'ORDER_DEBIT', direction: 'DEBIT', ref_type: 'ORDER', amount: '50.00' }),
      row({ type: 'ORDER_REFUND', ref_type: 'ORDER' }),
      // Not a transfer ref even if a join produced names: still null.
      row({ type: 'ADJUSTMENT', ref_type: 'ADJUSTMENT', xfer_sender_wallet_id: GANESH_WALLET, xfer_recipient_wallet_id: KUMAR_WALLET, xfer_sender_name: 'Ganesh', xfer_recipient_name: 'Kumar' }),
    ]);
    const page = await walletRepo.listTransactions(db, KUMAR_WALLET, { limit: 20, tab: 'all' });
    expect(page.items.map((i) => i.counterparty)).toEqual([null, null, null, null]);
  });

  it('BR-326d: a transfer row whose wallet is neither side, or whose name is blank, gets null (no guessed party)', async () => {
    const stray = { ...transferLeg(KUMAR_WALLET), wallet_id: newId() };
    const blank = { ...transferLeg(KUMAR_WALLET), xfer_sender_name: '   ' };
    const { db } = fakeDb([stray, blank]);
    const page = await walletRepo.listTransactions(db, KUMAR_WALLET, { limit: 20, tab: 'all' });
    expect(page.items.map((i) => i.counterparty)).toEqual([null, null]);
  });

  it('BR-326e: no mobile, email, id or digit run reaches the response at any depth, and it parses strictly', async () => {
    const { db } = fakeDb([transferLeg(KUMAR_WALLET), transferLeg(GANESH_WALLET)]);
    const page = await walletRepo.listTransactions(db, KUMAR_WALLET, { limit: 20, tab: 'all' });
    for (const item of page.items) {
      expect(() => walletTransactionResponse.parse(item)).not.toThrow();
      expect(Object.keys(item.counterparty ?? {})).toEqual(['displayName']);
    }
    const { keys, strings } = walk(page.items.map((i) => i.counterparty));
    expect(keys.filter((k) => /mobile|email|id$|Id$/i.test(k))).toEqual([]);
    for (const s of strings) {
      expect(s).not.toMatch(/\d{4,}/);
      expect(s).not.toMatch(/@/);
    }
    const all = JSON.stringify(page.items);
    expect(all).not.toMatch(/9876548740|9688427011|ganesh@example\.com/);
  });

  it('BR-326f: one statement; the transfer is joined by ref_id, the party names come from users.full_name, no mobile/email column is read', async () => {
    const { db, sql } = fakeDb([]);
    await walletRepo.listTransactions(db, KUMAR_WALLET, { limit: 20, tab: 'all' });
    expect(sql).toHaveLength(1);
    const text = sql[0]!;
    expect(text).toMatch(/LEFT JOIN wallet_transfers/);
    expect(text).toMatch(/\.id\s*=\s*t\.ref_id/);
    expect(text).toMatch(/'WALLET_TRANSFER'/);
    expect(text).toMatch(/full_name/);
    expect(text).not.toMatch(/\.mobile\b|\.email\b/);
    expect(text).toMatch(/t\.wallet_id = \$1/);
  });

  it("BR-326g / BR-36: the service lists only the actor's own wallet; another customer's rows are never asked for", async () => {
    const mine: WalletRow = {
      id: KUMAR_WALLET,
      owner_type: 'CUSTOMER',
      customer_id: 'customer-kumar',
      farmer_id: null,
      balance: '200.00',
      currency: 'INR',
      status: 'ACTIVE',
      version: 1,
      created_at: new Date(),
      updated_at: null,
    };
    const asked: string[] = [];
    const repo = {
      findWalletByOwner: async (_db: Executor, _t: string, ownerId: string) => (ownerId === 'customer-kumar' ? mine : null),
      createWallet: async () => {
        throw new Error('not expected');
      },
      findWalletBalance: async () => null,
      insertTransaction: async () => {
        throw new Error('not expected');
      },
      findTransactionByIdempotencyKey: async () => null,
      listTransactions: async (db: Executor, walletId: string, filters: Parameters<WalletRepo['listTransactions']>[2]) => {
        asked.push(walletId);
        // Simulate the WHERE t.wallet_id = $1: only rows of the asked wallet come back.
        const { db: fake } = fakeDb([transferLeg(KUMAR_WALLET), transferLeg(GANESH_WALLET)].filter((r) => r.wallet_id === walletId));
        void db;
        return walletRepo.listTransactions(fake, walletId, filters);
      },
    } as unknown as WalletRepo;
    const noopDb = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor;
    const service = createWalletService({ repo, db: noopDb });
    const res = await service.listTransactionsForActor(
      { userId: newId(), roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId: 'customer-kumar' },
      { limit: 20, tab: 'all' },
    );
    expect(asked).toEqual([KUMAR_WALLET]);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]!.walletId).toBe(KUMAR_WALLET);
    expect(res.items[0]!.counterparty).toEqual({ displayName: 'Ganesh' });
  });
});
