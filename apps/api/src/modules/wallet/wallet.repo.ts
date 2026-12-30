import type { Executor } from '../../db/pool.js';
import { negate, parseMoney, type Money } from '@tohfa/shared-types';
import type {
  ListMyTransactionsQuery,
  WalletResponse,
  WalletTransactionResponse,
  WalletTxnType,
} from './wallet.schema.js';

/** Raw row shapes directly from Postgres. */
export interface WalletRow {
  id: string;
  owner_type: 'CUSTOMER' | 'FARMER';
  customer_id: string | null;
  farmer_id: string | null;
  balance: string; // NUMERIC returned as string
  currency: string;
  status: string;
  version: number;
  created_at: Date;
  updated_at: Date | null;
  /**
   * BR-327: public wallet ID (migration 0266). Optional because the wallet is read with SELECT *:
   * on a database without 0266 the key is absent and GET /wallets/me reports null.
   */
  wallet_code?: string | null;
}

export interface WalletTransactionRow {
  id: string;
  wallet_id: string;
  idempotency_key: string;
  direction: 'CREDIT' | 'DEBIT';
  type: string;
  amount: string;
  balance_after: string;
  ref_type: string | null;
  ref_id: string | null;
  remarks: string | null;
  created_by: string | null;
  created_at: Date;
  fiscal_cash_tag: string | null;
  warehouse_id: string | null;
}

/** BR-197: short display code derived from the ledger id (no stored column): `TXN-` + 10 hex. */
export function walletTxnCode(id: string): string {
  return `TXN-${id.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}

export function toWalletResponse(row: WalletRow): WalletResponse {
  return {
    id: row.id,
    ownerType: row.owner_type,
    balance: parseMoney(row.balance),
    currency: 'INR',
    status: row.status as 'ACTIVE' | 'FROZEN',
    updatedAt: row.updated_at ? row.updated_at.toISOString() : undefined,
  };
}

export function toWalletTransactionResponse(row: WalletTransactionRow): WalletTransactionResponse {
  const amt = parseMoney(row.amount);
  const signedAmt = row.direction === 'DEBIT' ? negate(amt) : amt;

  return {
    id: row.id,
    walletId: row.wallet_id,
    txnType: row.type as WalletTxnType,
    amount: signedAmt,
    balanceAfter: parseMoney(row.balance_after),
    refType: row.ref_type,
    refId: row.ref_id,
    fiscalCashTag: row.fiscal_cash_tag,
    warehouseId: row.warehouse_id,
    performedBy: row.created_by,
    performedAt: row.created_at.toISOString(),
    remarks: row.remarks,
    // BR-129: constant, not read from the row. The ledger only ever holds settled movements.
    status: 'COMPLETED',
  };
}

/**
 * BR-197: the order number an own-ledger row refers to, or null. A row joined straight to its order
 * keeps that order's number. An online-checkout ORDER_DEBIT (ref_id = cart id) takes the number only
 * when its cart produced exactly one order: zero or several is ambiguous, and a wrong order number
 * on a payment line is worse than none.
 */
export function ledgerOrderNumber(row: {
  type: string;
  order_number: string | null;
  cart_order_numbers: string[] | null;
}): string | null {
  if (row.order_number) return row.order_number;
  if (row.type === 'ORDER_DEBIT' && row.cart_order_numbers?.length === 1) return row.cart_order_numbers[0] ?? null;
  return null;
}

/**
 * BR-326: the other party of a wallet transfer, as the wallet owner sees it. The query returns both
 * parties' names and wallet ids for a WALLET_TRANSFER row; the side is chosen here by comparing the
 * row's wallet with the transfer's wallets (not by reading the txn type), so a row that is neither
 * side, or a blank name, gives null rather than a guessed party. Only the trimmed name leaves this
 * function: never an id, email or mobile.
 */
export function transferCounterparty(row: {
  wallet_id: string;
  ref_type: string | null;
  xfer_sender_wallet_id: string | null;
  xfer_recipient_wallet_id: string | null;
  xfer_sender_name: string | null;
  xfer_recipient_name: string | null;
}): { displayName: string } | null {
  if (row.ref_type !== 'WALLET_TRANSFER') return null;
  let name: string | null = null;
  if (row.xfer_recipient_wallet_id !== null && row.wallet_id === row.xfer_recipient_wallet_id) name = row.xfer_sender_name;
  else if (row.xfer_sender_wallet_id !== null && row.wallet_id === row.xfer_sender_wallet_id) name = row.xfer_recipient_name;
  const trimmed = name?.trim() ?? '';
  return trimmed === '' ? null : { displayName: trimmed };
}

export interface InsertTransactionData {
  walletId: string;
  idempotencyKey: string;
  direction: 'CREDIT' | 'DEBIT';
  type: WalletTxnType;
  amount: Money;
  refType?: string | null;
  refId?: string | null;
  remarks?: string | null;
  createdBy?: string | null;
}

/**
 * Keyset position for `listTransactions`. The list is ordered by `(created_at DESC, id DESC)`, so
 * the cursor must carry BOTH columns: uuids are not ordered by time, and a cursor on `id` alone
 * skipped or repeated rows. `ts` is the microsecond UTC text of `created_at` (a millisecond `Date`
 * would round and skip rows that share a millisecond).
 */
export interface WalletTxnCursorKey {
  ts: string;
  id: string;
}

/** The repo's filters: the validated query with its opaque cursor already decoded by the service. */
export type WalletTxnListFilters = Omit<ListMyTransactionsQuery, 'cursor'> & { after?: WalletTxnCursorKey };

const CURSOR_TAG = 'wt';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MICRO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** Opaque base64url cursor (openapi `PageMeta`: clients never parse or build one). */
export function encodeTxnCursor(key: WalletTxnCursorKey): string {
  return Buffer.from(JSON.stringify([CURSOR_TAG, key.ts, key.id]), 'utf8').toString('base64url');
}

/** null for anything `encodeTxnCursor` did not produce; the service turns that into a 422. */
export function decodeTxnCursor(raw: string): WalletTxnCursorKey | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[0] === CURSOR_TAG &&
      typeof parsed[1] === 'string' &&
      typeof parsed[2] === 'string' &&
      MICRO_TS_RE.test(parsed[1]) &&
      UUID_RE.test(parsed[2])
    ) {
      return { ts: parsed[1], id: parsed[2] };
    }
  } catch {
    // not base64url JSON: fall through
  }
  return null;
}

export interface ListTransactionsResult {
  items: WalletTransactionResponse[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface WalletRepo {
  findWalletByOwner(
    db: Executor,
    ownerType: 'CUSTOMER' | 'FARMER',
    ownerId: string,
  ): Promise<WalletRow | null>;

  /**
   * The owner's wallet, opened if there is none. BR-339: when the same person already has one on
   * their other side (farmer / customer), that wallet is shared instead of opening a second.
   */
  createWallet(
    db: Executor,
    ownerType: 'CUSTOMER' | 'FARMER',
    ownerId: string,
  ): Promise<WalletRow>;

  /** Current balance of one wallet (used to build the WALLET_INSUFFICIENT shortfall, BR-192). */
  findWalletBalance(db: Executor, walletId: string): Promise<string | null>;
  insertTransaction(
    db: Executor,
    data: InsertTransactionData,
  ): Promise<WalletTransactionRow>;

  findTransactionByIdempotencyKey(
    db: Executor,
    key: string,
  ): Promise<WalletTransactionRow | null>;

  listTransactions(
    db: Executor,
    walletId: string,
    filters: WalletTxnListFilters,
  ): Promise<ListTransactionsResult>;
}

export const walletRepo: WalletRepo = {
  async findWalletByOwner(db, ownerType, ownerId) {
    const query =
      ownerType === 'CUSTOMER'
        ? 'SELECT * FROM wallets WHERE customer_id = $1'
        : 'SELECT * FROM wallets WHERE farmer_id = $1 AND merged_into_wallet_id IS NULL';
    const result = await db.query<WalletRow>(query, [ownerId]);
    return result.rows[0] ?? null;
  },

  async createWallet(db, ownerType, ownerId) {
    const customerId = ownerType === 'CUSTOMER' ? ownerId : null;
    const farmerId = ownerType === 'FARMER' ? ownerId : null;

    // BR-339: serialise on the person, so their two sides cannot open a wallet each at once.
    // NO KEY UPDATE: rows that merely reference the user are not blocked.
    await db.query(
      `SELECT id FROM users
        WHERE id = COALESCE((SELECT user_id FROM customers WHERE id = $1), (SELECT user_id FROM farmers WHERE id = $2))
          FOR NO KEY UPDATE`,
      [customerId, farmerId],
    );
    const own = await this.findWalletByOwner(db, ownerType, ownerId);
    if (own !== null) return own;

    // The person's other side may already have the wallet: share it. Its status is left alone, so a
    // frozen wallet stays frozen for both sides.
    const shared = await db.query<WalletRow>(
      ownerType === 'CUSTOMER'
        ? `UPDATE wallets w SET customer_id = c.id, owner_type = 'CUSTOMER'
             FROM customers c JOIN farmers f ON f.user_id = c.user_id AND f.deleted_at IS NULL
            WHERE c.id = $1 AND c.deleted_at IS NULL AND w.farmer_id = f.id
              AND w.customer_id IS NULL AND w.merged_into_wallet_id IS NULL
        RETURNING w.*`
        : `UPDATE wallets w SET farmer_id = f.id
             FROM farmers f JOIN customers c ON c.user_id = f.user_id AND c.deleted_at IS NULL
            WHERE f.id = $1 AND f.deleted_at IS NULL AND w.customer_id = c.id AND w.farmer_id IS NULL
        RETURNING w.*`,
      [ownerId],
    );
    if (shared.rows[0] !== undefined) return shared.rows[0];

    const result = await db.query<WalletRow>(
      `INSERT INTO wallets (owner_type, customer_id, farmer_id, balance, currency, status)
       VALUES ($1, $2, $3, '0.00', 'INR', 'ACTIVE')
       RETURNING *`,
      [ownerType, customerId, farmerId],
    );
    return result.rows[0]!;
  },

  async findWalletBalance(db, walletId) {
    const res = await db.query<{ balance: string }>(`SELECT balance::text AS balance FROM wallets WHERE id = $1`, [walletId]);
    return res.rows[0]?.balance ?? null;
  },

  async insertTransaction(db, data) {
    const result = await db.query<WalletTransactionRow>(
      `INSERT INTO wallet_transactions (
        wallet_id,
        idempotency_key,
        direction,
        type,
        amount,
        balance_after,
        ref_type,
        ref_id,
        remarks,
        created_by
      ) VALUES ($1, $2, $3, $4, $5, '0.00', $6, $7, $8, $9)
      RETURNING *`,
      [
        data.walletId,
        data.idempotencyKey,
        data.direction,
        data.type,
        data.amount, // money string matches pg numeric
        data.refType ?? null,
        data.refId ?? null,
        data.remarks ?? null,
        data.createdBy ?? null,
      ],
    );
    return result.rows[0]!;
  },

  async findTransactionByIdempotencyKey(db, key) {
    const result = await db.query<WalletTransactionRow>(
      `SELECT t.*, tu.fiscal_cash_tag, tu.warehouse_id
         FROM wallet_transactions t
         LEFT JOIN topups tu ON tu.wallet_txn_id = t.id
        WHERE t.idempotency_key = $1`,
      [key],
    );
    return result.rows[0] ?? null;
  },

  async listTransactions(db, walletId, filters) {
    const params: unknown[] = [walletId];
    const conditions: string[] = ['t.wallet_id = $1'];

    if (filters.type !== undefined) {
      params.push(filters.type);
      conditions.push(`t.type = $${params.length}`);
    }

    if (filters.from !== undefined) {
      params.push(filters.from);
      conditions.push(`t.created_at >= $${params.length}::timestamptz`);
    }

    if (filters.to !== undefined) {
      params.push(filters.to);
      conditions.push(`t.created_at <= $${params.length}::timestamptz`);
    }

    if (filters.tab === 'credits') {
      conditions.push(`t.direction = 'CREDIT'`);
    } else if (filters.tab === 'debits') {
      conditions.push(`t.direction = 'DEBIT'`);
    } else if (filters.tab === 'refunds') {
      conditions.push(`t.type = 'ORDER_REFUND'`);
    }

    if (filters.after !== undefined) {
      // Row-value comparison matches the ORDER BY exactly, so no row is skipped or repeated.
      params.push(filters.after.ts, filters.after.id);
      conditions.push(`(t.created_at, t.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }

    const where = conditions.join(' AND ');
    const limit = filters.limit;
    params.push(limit + 1);

    // BR-197: `o` matches rows whose ref_id IS the order (counter-sale debits). The online checkout's
    // ORDER_DEBIT stores the CART id in ref_id instead, and the ledger is append-only, so the order
    // is found at read time through orders.cart_id (`cart_orders`), limited to the wallet owner's
    // own orders. Only the order number is read: nothing about farms reaches this row (BR-16).
    // BR-326: a WALLET_TRANSFER row joins its transfer (ref_id) and both parties' users rows, in this
    // same statement, reading only the two names and the two wallet ids (never mobile or email).
    // `transferCounterparty` then picks the side that is not the owner's wallet.
    const querySql = `
      SELECT t.*, tu.fiscal_cash_tag, tu.warehouse_id, o.order_number AS order_number,
             cart_orders.numbers AS cart_order_numbers,
             xf.sender_wallet_id AS xfer_sender_wallet_id, xf.recipient_wallet_id AS xfer_recipient_wallet_id,
             xsu.full_name AS xfer_sender_name, xru.full_name AS xfer_recipient_name,
             to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
        FROM wallet_transactions t
        JOIN wallets w ON w.id = t.wallet_id
        LEFT JOIN topups tu ON tu.wallet_txn_id = t.id
        LEFT JOIN wallet_transfers xf ON t.ref_type = 'WALLET_TRANSFER' AND xf.id = t.ref_id
        LEFT JOIN customers xsc ON xsc.id = xf.sender_customer_id
        LEFT JOIN users xsu ON xsu.id = xsc.user_id
        LEFT JOIN customers xrc ON xrc.id = xf.recipient_customer_id
        LEFT JOIN users xru ON xru.id = xrc.user_id
        LEFT JOIN orders o ON upper(t.ref_type) = 'ORDER' AND o.id = t.ref_id
        LEFT JOIN LATERAL (
          SELECT array_agg(oc.order_number ORDER BY oc.order_number) AS numbers
            FROM orders oc
           WHERE o.id IS NULL
             AND t.type = 'ORDER_DEBIT'
             AND upper(t.ref_type) = 'ORDER'
             AND oc.cart_id = t.ref_id
             AND oc.customer_id = w.customer_id
        ) cart_orders ON true
       WHERE ${where}
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT $${params.length}
    `;

    const result = await db.query<
      WalletTransactionRow & {
        cursor_ts: string;
        order_number: string | null;
        cart_order_numbers: string[] | null;
        xfer_sender_wallet_id: string | null;
        xfer_recipient_wallet_id: string | null;
        xfer_sender_name: string | null;
        xfer_recipient_name: string | null;
      }
    >(querySql, params);
    const rows = result.rows;
    const hasMore = rows.length > limit;
    const itemsToReturn = hasMore ? rows.slice(0, limit) : rows;
    const last = itemsToReturn[itemsToReturn.length - 1];
    const nextCursor = hasMore && last !== undefined ? encodeTxnCursor({ ts: last.cursor_ts, id: last.id }) : null;

    return {
      // BR-197: the own ledger adds display fields (never on the shared admin serializer).
      items: itemsToReturn.map((r) => ({
        ...toWalletTransactionResponse(r),
        txnCode: walletTxnCode(r.id),
        orderNumber: ledgerOrderNumber(r),
        counterparty: transferCounterparty(r),
      })),
      nextCursor,
      hasMore,
    };
  },
};
