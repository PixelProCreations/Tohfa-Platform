import crypto from 'node:crypto';
import { parseMoney, type Money } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ScopedWhere } from '../../rbac/requirePermission.js';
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

/**
 * What an admin may see (BR-331): the farmer-scope filter (numbered from $1, so its params go
 * first), minus disputes raised by the actor's own farmer account.
 */
export interface AdminDisputeAccess {
  scope: ScopedWhere;
  actor: { userId: string; farmerId?: string | undefined };
}

/** The locked row the mediation decisions are made on. */
export interface LockedDispute {
  id: string;
  disputeNumber: string;
  farmerId: string;
  farmerUserId: string;
  status: DisputeStatus;
  claimAmount: Money | null;
  resolutionAmount: Money | null;
  payoutAdjustmentTxnId: string | null;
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
    LEFT JOIN zones z ON z.id = f.zone_id
`;

/** SQL that leaves out the actor's own disputes, matched on both the user and the farmer account. */
function notOwn(actor: AdminDisputeAccess['actor'], params: unknown[]): string {
  params.push(actor.userId);
  let sql = `f.user_id <> $${params.length}::uuid`;
  if (actor.farmerId !== undefined) {
    params.push(actor.farmerId);
    sql += ` AND f.id <> $${params.length}::uuid`;
  }
  return sql;
}

export const disputesRepo = {
  async list(
    db: Executor,
    filters: {
      access?: AdminDisputeAccess | undefined;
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

    if (filters.access !== undefined) {
      params.push(...filters.access.scope.params);
      conds.push(filters.access.scope.sql, notOwn(filters.access.actor, params));
    }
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

  /**
   * The admin detail: null when the dispute is unknown, outside the actor's scope, or the actor's
   * own. An own dispute is left out because this view carries the internal notes.
   */
  async findForAdmin(db: Executor, id: string, access: AdminDisputeAccess): Promise<DisputeDetailRecord | null> {
    const params: unknown[] = [...access.scope.params];
    const own = notOwn(access.actor, params);
    params.push(id);
    const res = await db.query(
      `SELECT 1
         FROM disputes d
         JOIN farmers f ON f.id = d.farmer_id
         LEFT JOIN zones z ON z.id = f.zone_id
        WHERE ${access.scope.sql} AND ${own} AND d.id = $${params.length}::uuid`,
      params,
    );
    if (res.rows[0] === undefined) return null;
    return disputesRepo.findById(db, id, { includeInternalNotes: true });
  },

  /**
   * Lock the dispute row for the caller's transaction, if it is inside `scope`. An own dispute IS
   * returned: the service has to refuse it with 403 and audit the attempt.
   */
  async lockInScope(tx: Executor, id: string, scope: ScopedWhere): Promise<LockedDispute | null> {
    const res = await tx.query<DisputeRow & { farmer_user_id: string }>(
      `SELECT d.*, f.user_id AS farmer_user_id
         FROM disputes d
         JOIN farmers f ON f.id = d.farmer_id
         LEFT JOIN zones z ON z.id = f.zone_id
        WHERE ${scope.sql} AND d.id = $${scope.params.length + 1}::uuid
          FOR UPDATE OF d`,
      [...scope.params, id],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      disputeNumber: row.dispute_number,
      farmerId: row.farmer_id,
      farmerUserId: row.farmer_user_id,
      status: row.status as DisputeStatus,
      claimAmount: row.claim_amount === null ? null : parseMoney(row.claim_amount),
      resolutionAmount: row.resolution_amount === null ? null : parseMoney(row.resolution_amount),
      payoutAdjustmentTxnId: row.payout_adjustment_txn_id,
    };
  },

  async purchaseOrderBelongsTo(db: Executor, purchaseOrderId: string, farmerId: string): Promise<boolean> {
    const res = await db.query(`SELECT 1 FROM purchase_orders WHERE id = $1::uuid AND farmer_id = $2::uuid`, [
      purchaseOrderId,
      farmerId,
    ]);
    return res.rows[0] !== undefined;
  },

  /**
   * A customer order has no farmer of its own (stock is pooled, BR-24). The one true link is the
   * stock ledger: the SALE movements an order made name the batches it drew on, and a batch names
   * the farmer who grew it (BR-24b). Checkout does not fill `order_items.batch_id`, so that column
   * cannot be used.
   */
  async orderSoldProduceOf(db: Executor, orderId: string, farmerId: string): Promise<boolean> {
    const res = await db.query(
      `SELECT 1
         FROM stock_ledger l
         JOIN inventory_batches b ON b.id = l.batch_id
        WHERE l.ref_type = 'ORDER' AND l.ref_id = $1::uuid AND l.movement_type = 'SALE'
          AND b.source_farmer_id = $2::uuid
        LIMIT 1`,
      [orderId, farmerId],
    );
    return res.rows[0] !== undefined;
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
      /** Null keeps what an earlier action recorded (BR-331i), as for the two fields below. */
      resolutionSummary: string | null;
      resolutionAmount: Money | null;
      payoutAdjustmentTxnId: string | null;
      mediatedBy: string;
    },
  ): Promise<DisputeDetailRecord | null> {
    const res = await db.query<{ id: string }>(
      `UPDATE disputes
          SET status = $2,
              resolution_summary = COALESCE($3, resolution_summary),
              resolution_amount = COALESCE($4, resolution_amount),
              payout_adjustment_txn_id = COALESCE($5, payout_adjustment_txn_id),
              mediated_by = $6,
              mediated_at = now(),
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
