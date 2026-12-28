/**
 * Farmer payout batches, READ ONLY (BR-63, `payout.view`): the list and one batch with its payouts.
 *
 * The admin app only reads batches. Creating one (and moving its payouts) is deliberately absent.
 */
import { Router } from 'express';
import { parseMoney, type Money } from '@tohfa/shared-types';
import { z } from 'zod';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission } from '../../rbac/requirePermission.js';
import { isCalendarDate } from '../certifications/certifications.schema.js';

export const payoutBatchStatuses = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type PayoutBatchStatus = (typeof payoutBatchStatuses)[number];

const isoDate = z.string().refine(isCalendarDate, { message: 'Must be YYYY-MM-DD' });
const dateRangeOk = (v: { from?: string | undefined; to?: string | undefined }) =>
  v.from === undefined || v.to === undefined || v.from <= v.to;
const DATE_RANGE_ERR = { message: '"from" must be earlier than or equal to "to"', path: ['to'] };

export const payoutBatchIdParams = z
  .object({ id: z.string().uuid('id must be a UUID') })
  .strict();

export const listPayoutBatchesQuery = z
  .object({
    status: z.enum(payoutBatchStatuses).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(dateRangeOk, DATE_RANGE_ERR);
export type ListPayoutBatchesQuery = z.infer<typeof listPayoutBatchesQuery>;

export interface PayoutBatchSummary {
  id: string;
  batchNumber: string;
  date: string;
  farmerCount: number;
  totalAmount: Money;
  status: PayoutBatchStatus;
  createdBy: string;
  createdAt: string;
}

export interface PayoutBatchMember {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string | null;
  amount: Money;
  mode: string;
  status: string;
  createdAt: string;
}

export interface PayoutBatchDetail extends PayoutBatchSummary {
  payouts: PayoutBatchMember[];
}

interface BatchRow {
  id: string;
  batch_number: string;
  batch_date: string;
  status: string;
  farmer_count: number;
  total_amount: string;
  created_by: string;
  created_at: Date;
  cursor_ts?: string;
}

function mapBatch(row: BatchRow): PayoutBatchSummary {
  return {
    id: row.id,
    batchNumber: row.batch_number,
    date: row.batch_date,
    farmerCount: row.farmer_count,
    totalAmount: parseMoney(row.total_amount),
    status: row.status as PayoutBatchStatus,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

function encodeBatchCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify(['pb', ts, id]), 'utf8').toString('base64url');
}

function decodeBatchCursor(raw: string): { ts: string; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[0] === 'pb' &&
      typeof parsed[1] === 'string' &&
      typeof parsed[2] === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed[2])
    ) {
      return { ts: parsed[1], id: parsed[2] };
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'Invalid pagination cursor.' });
}

export async function listPayoutBatches(
  db: Executor,
  query: ListPayoutBatchesQuery,
): Promise<{ items: PayoutBatchSummary[]; page: { nextCursor: string | null; hasMore: boolean } }> {
  const after = query.cursor ? decodeBatchCursor(query.cursor) : null;
  const params: unknown[] = [];
  const conds: string[] = [];

  if (query.status !== undefined) {
    params.push(query.status);
    conds.push(`pb.status = $${params.length}`);
  }
  if (query.from !== undefined) {
    params.push(query.from);
    conds.push(`pb.batch_date >= $${params.length}::date`);
  }
  if (query.to !== undefined) {
    params.push(query.to);
    conds.push(`pb.batch_date <= $${params.length}::date`);
  }
  if (after !== null) {
    params.push(after.ts, after.id);
    conds.push(`(pb.created_at, pb.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  params.push(query.limit + 1);

  const res = await db.query<BatchRow>(
    `SELECT pb.id, pb.batch_number, pb.batch_date::text AS batch_date, pb.status,
            pb.farmer_count, pb.total_amount::text AS total_amount, pb.created_by, pb.created_at,
            to_char(pb.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
       FROM payout_batches pb
      ${whereSql}
      ORDER BY pb.created_at DESC, pb.id DESC
      LIMIT $${params.length}`,
    params,
  );

  const hasMore = res.rows.length > query.limit;
  const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
  const last = rows[rows.length - 1];
  return {
    items: rows.map(mapBatch),
    page: {
      nextCursor: hasMore && last?.cursor_ts ? encodeBatchCursor(last.cursor_ts, last.id) : null,
      hasMore,
    },
  };
}

export async function getPayoutBatchById(db: Executor, id: string): Promise<PayoutBatchDetail> {
  const bRes = await db.query<BatchRow>(
    `SELECT pb.id, pb.batch_number, pb.batch_date::text AS batch_date, pb.status,
            pb.farmer_count, pb.total_amount::text AS total_amount, pb.created_by, pb.created_at
       FROM payout_batches pb
      WHERE pb.id = $1::uuid
      LIMIT 1`,
    [id],
  );
  const row = bRes.rows[0];
  if (!row) {
    throw new AppError('NOT_FOUND', { detail: `Payout batch ${id} not found.` });
  }

  const pRes = await db.query<{
    id: string;
    payout_number: string;
    farmer_id: string;
    farmer_name: string | null;
    amount: string;
    mode: string;
    status: string;
    created_at: Date;
  }>(
    `SELECT p.id, p.payout_number, p.farmer_id, u.full_name AS farmer_name,
            p.amount::text AS amount, p.mode, p.status::text AS status, p.created_at
       FROM payouts p
       LEFT JOIN farmers f ON f.id = p.farmer_id
       LEFT JOIN users u ON u.id = f.user_id
      WHERE p.batch_id = $1::uuid
   ORDER BY p.created_at ASC, p.id ASC`,
    [id],
  );

  return {
    ...mapBatch(row),
    payouts: pRes.rows.map((p) => ({
      id: p.id,
      payoutNumber: p.payout_number,
      farmerId: p.farmer_id,
      farmerName: p.farmer_name,
      amount: parseMoney(p.amount),
      mode: p.mode,
      status: p.status,
      createdAt: p.created_at.toISOString(),
    })),
  };
}

export const adminPayoutBatchesRouter: Router = Router();

adminPayoutBatchesRouter.get(
  '/',
  requireAuth,
  requirePermission('payout.view'),
  validate({ query: listPayoutBatchesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listPayoutBatchesQuery);
    res.json(await listPayoutBatches(pool, query));
  }),
);

adminPayoutBatchesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('payout.view'),
  validate({ params: payoutBatchIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', payoutBatchIdParams);
    res.json(await getPayoutBatchById(pool, id));
  }),
);
