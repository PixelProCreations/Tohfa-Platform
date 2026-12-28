/**
 * Admin wallet oversight, READ ONLY: the ledger across customers and the wallets needing attention.
 *
 * Both routes only SELECT: `wallet_transactions` is append-only and `wallets.balance` is the
 * trigger-maintained cache (CLAUDE.md 2.3).
 */
import { Router } from 'express';
import { parseMoney, toPaise, type Money } from '@tohfa/shared-types';
import { z } from 'zod';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission } from '../../rbac/requirePermission.js';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import {
  decodeTxnCursor,
  encodeTxnCursor,
  toWalletTransactionResponse,
  walletTxnCode,
  type WalletTransactionRow,
} from './wallet.repo.js';
import { walletTxnTypes, type WalletStatus, type WalletTxnType } from './wallet.schema.js';

const isoDateOrDatetime = z
  .union([
    z.string().datetime(),
    z.string().refine(isCalendarDate, { message: 'Must be a valid date (YYYY-MM-DD) or ISO datetime' }),
  ]);

const dateRangeOk = (v: { from?: string | undefined; to?: string | undefined }) =>
  v.from === undefined || v.to === undefined || v.from <= v.to;
const DATE_RANGE_ERR = { message: '"from" must be earlier than or equal to "to"', path: ['to'] };

export const adminTxnFilterTypes = [...walletTxnTypes, 'top-up', 'deduction', 'refund'] as const;
export type AdminTxnFilterType = (typeof adminTxnFilterTypes)[number];

export const adminWalletTransactionsQuery = z
  .object({
    customerId: z.string().uuid('customerId must be a UUID').optional(),
    type: z.enum(adminTxnFilterTypes).optional(),
    from: isoDateOrDatetime
      .transform((v) => (isCalendarDate(v) ? `${v}T00:00:00.000Z` : v))
      .optional(),
    to: isoDateOrDatetime
      .transform((v) => (isCalendarDate(v) ? `${v}T23:59:59.999Z` : v))
      .optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(dateRangeOk, DATE_RANGE_ERR);
export type AdminWalletTransactionsQuery = z.infer<typeof adminWalletTransactionsQuery>;

export const adminFlaggedWalletsQuery = z
  .object({
    cursor: z.string().uuid('cursor must be a UUID').optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type AdminFlaggedWalletsQuery = z.infer<typeof adminFlaggedWalletsQuery>;

export interface AdminWalletTransactionItem {
  id: string;
  walletId: string;
  customerId: string | null;
  customerName: string | null;
  txnType: WalletTxnType;
  txnCode: string;
  amount: Money;
  balanceAfter: Money;
  refType: string | null;
  refId: string | null;
  fiscalCashTag: string | null;
  warehouseId: string | null;
  performedBy: string | null;
  performedAt: string;
  remarks: string | null;
  status: 'COMPLETED';
}

export interface FlaggedWalletItem {
  walletId: string;
  ownerType: 'CUSTOMER' | 'FARMER';
  customerId: string | null;
  farmerId: string | null;
  ownerName: string | null;
  balance: Money;
  status: WalletStatus;
  flags: string[];
  recentTxnCount: number;
}

/**
 * Compared as text, not as `wallet_txn_type`: `TRANSFER_FEE` is added to the enum by migration 0267,
 * and an unknown enum literal would fail the whole query on a database without it. As text it simply
 * matches no row until then.
 */
const GROUP_TYPE_SQL: Record<'top-up' | 'deduction' | 'refund', string> = {
  'top-up': `t.type::text IN ('TOPUP_CASH', 'TOPUP_DIGITAL')`,
  deduction: `t.type::text IN ('ORDER_DEBIT', 'PAYOUT_DEBIT', 'SUBSCRIPTION_DEBIT', 'TRANSFER_OUT', 'TRANSFER_FEE')`,
  refund: `t.type::text = 'ORDER_REFUND'`,
};

export async function listAdminWalletTransactions(
  db: Executor,
  query: AdminWalletTransactionsQuery,
): Promise<{ items: AdminWalletTransactionItem[]; page: { nextCursor: string | null; hasMore: boolean } }> {
  const after = query.cursor ? decodeTxnCursor(query.cursor) : null;
  if (query.cursor && !after) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'Invalid pagination cursor.',
    });
  }

  const params: unknown[] = [];
  const conditions: string[] = [];

  if (query.customerId !== undefined) {
    params.push(query.customerId);
    conditions.push(`w.customer_id = $${params.length}::uuid`);
  }

  if (query.type !== undefined) {
    if (query.type === 'top-up' || query.type === 'deduction' || query.type === 'refund') {
      conditions.push(GROUP_TYPE_SQL[query.type]);
    } else {
      params.push(query.type);
      conditions.push(`t.type = $${params.length}`);
    }
  }

  if (query.from !== undefined) {
    params.push(query.from);
    conditions.push(`t.created_at >= $${params.length}::timestamptz`);
  }
  if (query.to !== undefined) {
    params.push(query.to);
    conditions.push(`t.created_at <= $${params.length}::timestamptz`);
  }
  if (after !== null) {
    params.push(after.ts, after.id);
    conditions.push(`(t.created_at, t.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(query.limit + 1);

  type AdminTxnRow = WalletTransactionRow & {
    customer_id: string | null;
    customer_name: string | null;
    cursor_ts: string;
  };

  const res = await db.query<AdminTxnRow>(
    `SELECT t.*,
            tu.fiscal_cash_tag,
            tu.warehouse_id,
            w.customer_id,
            u.full_name AS customer_name,
            to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
       FROM wallet_transactions t
       JOIN wallets w ON w.id = t.wallet_id
       LEFT JOIN customers c ON c.id = w.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN topups tu ON tu.wallet_txn_id = t.id
      ${whereSql}
      ORDER BY t.created_at DESC, t.id DESC
      LIMIT $${params.length}`,
    params,
  );

  const hasMore = res.rows.length > query.limit;
  const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
  const last = rows[rows.length - 1];
  return {
    items: rows.map((r) => {
      const base = toWalletTransactionResponse(r);
      return {
        ...base,
        amount: parseMoney(base.amount),
        balanceAfter: parseMoney(base.balanceAfter),
        txnCode: walletTxnCode(r.id),
        customerId: r.customer_id,
        customerName: r.customer_name,
      };
    }),
    page: {
      nextCursor: hasMore && last ? encodeTxnCursor({ ts: last.cursor_ts, id: last.id }) : null,
      hasMore,
    },
  };
}

/**
 * What makes a wallet "unusual". UNCONFIRMED implementer values carried over from the Dev branch
 * (docs/rules.md, Open contradictions): they belong in `system_config` once the owner sets them.
 */
const FLAG_TXNS_IN_24H = 5;
const FLAG_PENDING_TOPUP_AFTER = '1 hour';

export async function listFlaggedWallets(
  db: Executor,
  query: AdminFlaggedWalletsQuery,
): Promise<{ items: FlaggedWalletItem[]; page: { nextCursor: string | null; hasMore: boolean } }> {
  const params: unknown[] = [];
  const cursorClause =
    query.cursor !== undefined ? (params.push(query.cursor), `AND w.id > $${params.length}::uuid`) : '';
  params.push(query.limit + 1);

  const res = await db.query<{
    id: string;
    owner_type: 'CUSTOMER' | 'FARMER';
    customer_id: string | null;
    farmer_id: string | null;
    owner_name: string | null;
    balance: string;
    status: WalletStatus;
    recent_txn_count: number;
    pending_reconcile: boolean;
  }>(
    `SELECT w.id,
            w.owner_type,
            w.customer_id,
            w.farmer_id,
            COALESCE(cu.full_name, fu.full_name) AS owner_name,
            w.balance::text AS balance,
            w.status,
            COALESCE(act.cnt, 0)::int AS recent_txn_count,
            COALESCE(pend.has_pending, false) AS pending_reconcile
       FROM wallets w
       LEFT JOIN customers c ON c.id = w.customer_id
       LEFT JOIN users cu ON cu.id = c.user_id
       LEFT JOIN farmers f ON f.id = w.farmer_id
       LEFT JOIN users fu ON fu.id = f.user_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS cnt
           FROM wallet_transactions wt
          WHERE wt.wallet_id = w.id AND wt.created_at >= now() - interval '24 hours'
       ) act ON TRUE
       LEFT JOIN LATERAL (
         SELECT EXISTS (
           SELECT 1 FROM topups tp
            WHERE tp.wallet_id = w.id AND tp.status = 'PENDING' AND tp.created_at < now() - interval '${FLAG_PENDING_TOPUP_AFTER}'
         ) AS has_pending
       ) pend ON TRUE
      WHERE (
        w.balance < 0
        OR w.status = 'FROZEN'
        OR COALESCE(act.cnt, 0) >= ${FLAG_TXNS_IN_24H}
        OR COALESCE(pend.has_pending, false) = true
      )
      ${cursorClause}
      ORDER BY w.id ASC
      LIMIT $${params.length}`,
    params,
  );

  const hasMore = res.rows.length > query.limit;
  const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
  const last = rows[rows.length - 1];

  return {
    items: rows.map((r) => {
      const balance = parseMoney(r.balance);
      const flags: string[] = [];
      if (toPaise(balance) < 0) flags.push('NEGATIVE_BALANCE');
      if (r.status === 'FROZEN') flags.push('FROZEN');
      if (r.recent_txn_count >= FLAG_TXNS_IN_24H) flags.push('UNUSUAL_ACTIVITY');
      if (r.pending_reconcile) flags.push('PENDING_RECONCILIATION');
      return {
        walletId: r.id,
        ownerType: r.owner_type,
        customerId: r.customer_id,
        farmerId: r.farmer_id,
        ownerName: r.owner_name,
        balance,
        status: r.status,
        flags,
        recentTxnCount: r.recent_txn_count,
      };
    }),
    page: {
      nextCursor: hasMore && last ? last.id : null,
      hasMore,
    },
  };
}

export const adminWalletsRouter: Router = Router();

adminWalletsRouter.get(
  '/transactions',
  requireAuth,
  requirePermission('wallet.cash_topup.process'),
  validate({ query: adminWalletTransactionsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', adminWalletTransactionsQuery);
    res.json(await listAdminWalletTransactions(pool, query));
  }),
);

adminWalletsRouter.get(
  '/flagged',
  requireAuth,
  requirePermission('wallet.cash_topup.process'),
  validate({ query: adminFlaggedWalletsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', adminFlaggedWalletsQuery);
    res.json(await listFlaggedWallets(pool, query));
  }),
);
