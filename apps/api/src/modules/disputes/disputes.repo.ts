import crypto from 'node:crypto';
import { parseMoney, type Money } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { DisputeStatus } from './disputes.schema.js';

export interface DisputeNoteRecord {
  id: string;
  disputeId: string;
  authorId: string;
  authorName: string | null;
  authorRole: string;
  isInternal: boolean;
  note: string;
  createdAt: string;
}

export interface DisputeRecord {
  id: string;
  disputeNumber: string;
  farmerId: string;
  farmerName: string | null;
  purchaseOrderId: string | null;
  orderId: string | null;
  subject: string;
  description: string;
  status: DisputeStatus;
  claimAmount: Money | null;
  resolutionAmount: Money | null;
  resolutionSummary: string | null;
  payoutAdjustmentTxnId: string | null;
  evidenceUrls: string[];
  mediatedBy: string | null;
  mediatedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface DisputeDetailRecord extends DisputeRecord {
  notes: DisputeNoteRecord[];
}

interface DisputeRow {
  id: string;
  dispute_number: string;
  farmer_id: string;
  farmer_name: string | null;
  purchase_order_id: string | null;
  order_id: string | null;
  subject: string;
  description: string;
  status: string;
  claim_amount: string | null;
  resolution_amount: string | null;
  resolution_summary: string | null;
  payout_adjustment_txn_id: string | null;
  evidence_urls: unknown;
  mediated_by: string | null;
  mediated_at: Date | null;
  created_at: Date;
  updated_at: Date | null;
  cursor_ts?: string;
}

interface NoteRow {
  id: string;
  dispute_id: string;
  author_id: string;
  author_name: string | null;
  author_role: string;
  is_internal: boolean;
  note: string;
  created_at: Date;
}

function mapDispute(row: DisputeRow): DisputeRecord {
  return {
    id: row.id,
    disputeNumber: row.dispute_number,
    farmerId: row.farmer_id,
    farmerName: row.farmer_name,
    purchaseOrderId: row.purchase_order_id,
    orderId: row.order_id,
    subject: row.subject,
    description: row.description,
    status: row.status as DisputeStatus,
    claimAmount: row.claim_amount === null ? null : parseMoney(row.claim_amount),
    resolutionAmount: row.resolution_amount === null ? null : parseMoney(row.resolution_amount),
    resolutionSummary: row.resolution_summary,
    payoutAdjustmentTxnId: row.payout_adjustment_txn_id,
    evidenceUrls: Array.isArray(row.evidence_urls)
      ? row.evidence_urls.filter((v): v is string => typeof v === 'string')
      : [],
    mediatedBy: row.mediated_by,
    mediatedAt: row.mediated_at ? row.mediated_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at ? row.updated_at.toISOString() : null,
  };
}

function mapNote(row: NoteRow): DisputeNoteRecord {
  return {
    id: row.id,
    disputeId: row.dispute_id,
    authorId: row.author_id,
    authorName: row.author_name,
    authorRole: row.author_role,
    isInternal: row.is_internal,
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export function encodeDisputeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify(['dsp', ts, id]), 'utf8').toString('base64url');
}

export function decodeDisputeCursor(raw: string): { ts: string; id: string } | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[0] === 'dsp' &&
      typeof parsed[1] === 'string' &&
      typeof parsed[2] === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed[2])
    ) {
      return { ts: parsed[1], id: parsed[2] };
    }
  } catch {
    // invalid cursor
  }
  return null;
}

const BASE_SELECT = `
  SELECT d.*, u.full_name AS farmer_name,
         to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
    FROM disputes d
    LEFT JOIN farmers f ON f.id = d.farmer_id
    LEFT JOIN users u ON u.id = f.user_id
`;

export const disputesRepo = {
  async list(
    db: Executor,
    filters: {
      farmerId?: string | undefined;
      status?: DisputeStatus | undefined;
      from?: string | undefined;
      to?: string | undefined;
      after?: { ts: string; id: string } | undefined;
      limit: number;
    },
  ): Promise<{ items: DisputeRecord[]; page: { nextCursor: string | null; hasMore: boolean } }> {
    const params: unknown[] = [];
    const conds: string[] = [];

    if (filters.farmerId !== undefined) {
      params.push(filters.farmerId);
      conds.push(`d.farmer_id = $${params.length}::uuid`);
    }
    if (filters.status !== undefined) {
      params.push(filters.status);
      conds.push(`d.status = $${params.length}`);
    }
    if (filters.from !== undefined) {
      params.push(filters.from);
      conds.push(`d.created_at >= ($${params.length}::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`);
    }
    if (filters.to !== undefined) {
      params.push(filters.to);
      conds.push(`d.created_at < (($${params.length}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    }
    if (filters.after !== undefined) {
      params.push(filters.after.ts, filters.after.id);
      conds.push(`(d.created_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }

    const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    params.push(filters.limit + 1);

    const res = await db.query<DisputeRow>(
      `${BASE_SELECT} ${whereSql} ORDER BY d.created_at DESC, d.id DESC LIMIT $${params.length}`,
      params,
    );

    const hasMore = res.rows.length > filters.limit;
    const rows = hasMore ? res.rows.slice(0, filters.limit) : res.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(mapDispute),
      page: {
        nextCursor: hasMore && last?.cursor_ts ? encodeDisputeCursor(last.cursor_ts, last.id) : null,
        hasMore,
      },
    };
  },

  async findById(
    db: Executor,
    id: string,
    options: { farmerId?: string | undefined; includeInternalNotes: boolean },
  ): Promise<DisputeDetailRecord | null> {
    const params: unknown[] = [id];
    const farmerCond = options.farmerId ? (params.push(options.farmerId), `AND d.farmer_id = $${params.length}::uuid`) : '';
    const dRes = await db.query<DisputeRow>(`${BASE_SELECT} WHERE d.id = $1::uuid ${farmerCond} LIMIT 1`, params);
    const row = dRes.rows[0];
    if (!row) return null;

    const noteCond = options.includeInternalNotes ? '' : 'AND dn.is_internal = false';
    const nRes = await db.query<NoteRow>(
      `SELECT dn.*, u.full_name AS author_name
         FROM dispute_notes dn
         LEFT JOIN users u ON u.id = dn.author_id
        WHERE dn.dispute_id = $1::uuid ${noteCond}
     ORDER BY dn.created_at ASC, dn.id ASC`,
      [id],
    );

    return {
      ...mapDispute(row),
      notes: nRes.rows.map(mapNote),
    };
  },

  async findByMediationIdempotencyKey(db: Executor, key: string): Promise<DisputeDetailRecord | null> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM disputes WHERE mediation_idempotency_key = $1 LIMIT 1`,
      [key],
    );
    const id = res.rows[0]?.id;
    if (!id) return null;
    return disputesRepo.findById(db, id, { includeInternalNotes: true });
  },

  async insertDispute(
    db: Executor,
    input: {
      farmerId: string;
      purchaseOrderId: string | null;
      orderId: string | null;
      subject: string;
      description: string;
      claimAmount: Money | null;
      evidenceUrls: string[];
    },
  ): Promise<DisputeDetailRecord> {
    const num = `DSP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const res = await db.query<{ id: string }>(
      `INSERT INTO disputes (
         dispute_number, farmer_id, purchase_order_id, order_id,
         subject, description, status, claim_amount, evidence_urls
       ) VALUES ($1, $2, $3, $4, $5, $6, 'OPEN', $7, $8::jsonb)
       RETURNING id`,
      [
        num,
        input.farmerId,
        input.purchaseOrderId,
        input.orderId,
        input.subject,
        input.description,
        input.claimAmount,
        JSON.stringify(input.evidenceUrls),
      ],
    );
    return (await disputesRepo.findById(db, res.rows[0]!.id, { includeInternalNotes: false }))!;
  },

  async updateMediation(
    db: Executor,
    input: {
      id: string;
      status: DisputeStatus;
      resolutionSummary: string;
      resolutionAmount: Money | null;
      payoutAdjustmentTxnId: string | null;
      mediatedBy: string;
      idempotencyKey: string;
    },
  ): Promise<DisputeDetailRecord | null> {
    const res = await db.query<{ id: string }>(
      `UPDATE disputes
          SET status = $2,
              resolution_summary = $3,
              resolution_amount = $4,
              payout_adjustment_txn_id = COALESCE($5, payout_adjustment_txn_id),
              mediated_by = $6,
              mediated_at = now(),
              mediation_idempotency_key = $7,
              updated_at = now()
        WHERE id = $1::uuid
      RETURNING id`,
      [
        input.id,
        input.status,
        input.resolutionSummary,
        input.resolutionAmount,
        input.payoutAdjustmentTxnId,
        input.mediatedBy,
        input.idempotencyKey,
      ],
    );
    if (!res.rows[0]) return null;
    return disputesRepo.findById(db, input.id, { includeInternalNotes: true });
  },

  async insertNote(
    db: Executor,
    input: {
      disputeId: string;
      authorId: string;
      authorRole: string;
      isInternal: boolean;
      note: string;
    },
  ): Promise<DisputeNoteRecord> {
    const res = await db.query<NoteRow>(
      `INSERT INTO dispute_notes (dispute_id, author_id, author_role, is_internal, note)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *, NULL::text AS author_name`,
      [input.disputeId, input.authorId, input.authorRole, input.isInternal, input.note],
    );
    return mapNote(res.rows[0]!);
  },
};
