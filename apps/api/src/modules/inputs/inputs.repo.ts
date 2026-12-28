import type { Executor } from '../../db/pool.js';
import type {
  AdminInputResponse,
  InputsSummaryResponse,
  InputStatus,
  InputType,
  InputUnit,
  SupportingDoc,
} from './inputs.schema.js';

export interface InputCursor {
  createdAt: string;
  id: string;
}

export interface ListInputsFilter {
  status?: InputStatus | undefined;
  category?: string | undefined;
  search?: string | undefined;
  cursor?: InputCursor | undefined;
  limit: number;
}

interface InputRow {
  id: string;
  code: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  farming_type: string | null;
  manufacturer: string | null;
  registration_id: string | null;
  composition: string | null;
  applicable_crops: string[];
  dosage: string | null;
  application_method: string | null;
  input_type: InputType | null;
  default_unit: InputUnit | null;
  phi_days: number | null;
  /** numeric(5,2): pg returns a string. */
  nitrogen_pct: string | null;
  phosphorus_pct: string | null;
  potassium_pct: string | null;
  status: InputStatus;
  reference_note: string | null;
  status_reason: string | null;
  supporting_docs: unknown;
  approved_by: string | null;
  approved_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  created_at_cursor: string;
  updated_at: Date;
}

/** numeric -> JSON number. The values are percentages with two decimals, never money. */
function toNumberOrNull(value: string | null): number | null {
  return value === null ? null : Number(value);
}

function toInputRecord(row: InputRow): AdminInputResponse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    farmingType: row.farming_type,
    manufacturer: row.manufacturer,
    registrationId: row.registration_id,
    composition: row.composition,
    applicableCrops: row.applicable_crops ?? [],
    dosage: row.dosage,
    applicationMethod: row.application_method,
    inputType: row.input_type,
    defaultUnit: row.default_unit,
    phiDays: row.phi_days,
    nitrogenPct: toNumberOrNull(row.nitrogen_pct),
    phosphorusPct: toNumberOrNull(row.phosphorus_pct),
    potassiumPct: toNumberOrNull(row.potassium_pct),
    status: row.status,
    supportingDocs: Array.isArray(row.supporting_docs) ? (row.supporting_docs as SupportingDoc[]) : [],
    referenceNote: row.reference_note,
    statusReason: row.status_reason,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at === null ? null : row.approved_at.toISOString(),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const INPUT_SELECT = `
  SELECT i.id, i.code, i.name, i.category, i.subcategory, i.farming_type, i.manufacturer,
         i.registration_id, i.composition, i.applicable_crops, i.dosage, i.application_method,
         i.input_type, i.default_unit, i.phi_days, i.nitrogen_pct, i.phosphorus_pct, i.potassium_pct,
         i.status, i.reference_note, i.status_reason, i.supporting_docs,
         i.approved_by, i.approved_at, i.created_by, i.updated_by, i.created_at,
         to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_cursor,
         i.updated_at
    FROM approved_inputs i
`;

/** How many recently changed rows the admin home shows (BR-312). */
const SUMMARY_RECENT_LIMIT = 2;

export const inputsRepo = {
  /**
   * BR-312: exact counts of live rows by status plus the latest rows, in three small reads.
   * `count(*)` comes back from pg as a bigint string, so each is converted to a plain integer here.
   */
  async summary(db: Executor): Promise<InputsSummaryResponse> {
    const counts = await db.query<{ total: string; approved: string; pending: string; inactive: string }>(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE status = 'APPROVED') AS approved,
              count(*) FILTER (WHERE status = 'PENDING') AS pending,
              count(*) FILTER (WHERE status = 'INACTIVE') AS inactive
         FROM approved_inputs
        WHERE deleted_at IS NULL`,
    );
    const recent = await db.query<{ id: string; code: string; name: string; status: InputStatus; updated_at: Date }>(
      `SELECT id, code, name, status, updated_at
         FROM approved_inputs
        WHERE deleted_at IS NULL
        ORDER BY updated_at DESC, id DESC
        LIMIT $1`,
      [SUMMARY_RECENT_LIMIT],
    );
    const pending = await db.query<{ id: string; name: string; created_at: Date }>(
      `SELECT id, name, created_at
         FROM approved_inputs
        WHERE deleted_at IS NULL AND status = 'PENDING'
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
    );
    const c = counts.rows[0]!;
    const latest = pending.rows[0];
    return {
      total: Number(c.total),
      approved: Number(c.approved),
      pending: Number(c.pending),
      inactive: Number(c.inactive),
      recent: recent.rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        status: r.status,
        updatedAt: r.updated_at.toISOString(),
      })),
      latestPending:
        latest === undefined ? null : { id: latest.id, name: latest.name, createdAt: latest.created_at.toISOString() },
    };
  },

  async list(db: Executor, filter: ListInputsFilter): Promise<{ items: AdminInputResponse[]; next: InputCursor | null }> {
    const params: unknown[] = [];
    const conditions: string[] = ['i.deleted_at IS NULL'];

    if (filter.status !== undefined) {
      params.push(filter.status);
      conditions.push(`i.status = $${params.length}`);
    }
    if (filter.category !== undefined) {
      params.push(filter.category);
      conditions.push(`lower(i.category) = lower($${params.length})`);
    }
    if (filter.search !== undefined) {
      params.push(`%${filter.search}%`);
      const p = `$${params.length}`;
      conditions.push(`(i.name ILIKE ${p} OR i.code ILIKE ${p} OR i.manufacturer ILIKE ${p})`);
    }
    if (filter.cursor !== undefined) {
      params.push(filter.cursor.createdAt, filter.cursor.id);
      const n = params.length;
      conditions.push(`(i.created_at, i.id) < ($${n - 1}::timestamptz, $${n}::uuid)`);
    }

    params.push(filter.limit + 1);
    const res = await db.query<InputRow>(
      `${INPUT_SELECT}
        WHERE ${conditions.join(' AND ')}
        ORDER BY i.created_at DESC, i.id DESC
        LIMIT $${params.length}`,
      params,
    );

    const hasMore = res.rows.length > filter.limit;
    const rows = hasMore ? res.rows.slice(0, filter.limit) : res.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(toInputRecord),
      next: hasMore && last !== undefined ? { createdAt: last.created_at_cursor, id: last.id } : null,
    };
  },

  async findById(db: Executor, id: string, approvedOnly = false): Promise<AdminInputResponse | null> {
    const res = await db.query<InputRow>(
      `${INPUT_SELECT}
        WHERE i.id = $1 AND i.deleted_at IS NULL ${approvedOnly ? "AND i.status = 'APPROVED'" : ''}
        LIMIT 1`,
      [id],
    );
    const row = res.rows[0];
    return row === undefined ? null : toInputRecord(row);
  },

  async create(
    db: Executor,
    data: {
      code: string;
      name: string;
      category: string;
      subcategory: string | null;
      farmingType: string | null;
      manufacturer: string;
      registrationId: string | null;
      composition: string | null;
      applicableCrops: string[];
      dosage: string | null;
      applicationMethod: string | null;
      inputType: InputType | null;
      defaultUnit: InputUnit | null;
      phiDays: number | null;
      nitrogenPct: number | null;
      phosphorusPct: number | null;
      potassiumPct: number | null;
      status: InputStatus;
      referenceNote: string | null;
      statusReason: string | null;
      supportingDocs: SupportingDoc[];
      approvedBy: string | null;
      actorId: string;
    },
  ): Promise<string> {
    const res = await db.query<{ id: string }>(
      `INSERT INTO approved_inputs (
         code, name, category, subcategory, farming_type, manufacturer,
         registration_id, composition, applicable_crops, dosage, application_method,
         status, reference_note, status_reason, supporting_docs,
         approved_by, approved_at, created_by, updated_by,
         input_type, default_unit, phi_days, nitrogen_pct, phosphorus_pct, potassium_pct
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9::text[], $10, $11,
         $12, $13, $14, $15::jsonb,
         $16, ${data.status === 'APPROVED' ? 'now()' : 'NULL'}, $17, $17,
         $18, $19, $20, $21, $22, $23
       )
       RETURNING id`,
      [
        data.code,
        data.name,
        data.category,
        data.subcategory,
        data.farmingType,
        data.manufacturer,
        data.registrationId,
        data.composition,
        data.applicableCrops,
        data.dosage,
        data.applicationMethod,
        data.status,
        data.referenceNote,
        data.statusReason,
        JSON.stringify(data.supportingDocs),
        data.approvedBy,
        data.actorId,
        data.inputType,
        data.defaultUnit,
        data.phiDays,
        data.nitrogenPct,
        data.phosphorusPct,
        data.potassiumPct,
      ],
    );
    return res.rows[0]!.id;
  },

  async update(
    db: Executor,
    id: string,
    patch: Record<string, unknown>,
    actorId: string,
  ): Promise<boolean> {
    const map: Record<string, { col: string; cast?: string }> = {
      code: { col: 'code' },
      name: { col: 'name' },
      category: { col: 'category' },
      subcategory: { col: 'subcategory' },
      farmingType: { col: 'farming_type' },
      manufacturer: { col: 'manufacturer' },
      registrationId: { col: 'registration_id' },
      composition: { col: 'composition' },
      applicableCrops: { col: 'applicable_crops', cast: '::text[]' },
      dosage: { col: 'dosage' },
      applicationMethod: { col: 'application_method' },
      inputType: { col: 'input_type' },
      defaultUnit: { col: 'default_unit' },
      phiDays: { col: 'phi_days' },
      nitrogenPct: { col: 'nitrogen_pct' },
      phosphorusPct: { col: 'phosphorus_pct' },
      potassiumPct: { col: 'potassium_pct' },
      status: { col: 'status' },
      referenceNote: { col: 'reference_note' },
      statusReason: { col: 'status_reason' },
      supportingDocs: { col: 'supporting_docs', cast: '::jsonb' },
      approvedBy: { col: 'approved_by' },
    };

    const sets: string[] = [];
    const params: unknown[] = [id];

    for (const [k, spec] of Object.entries(map)) {
      if (!(k in patch) || patch[k] === undefined) continue;
      const val = k === 'supportingDocs' ? JSON.stringify(patch[k]) : patch[k];
      params.push(val);
      sets.push(`${spec.col} = $${params.length}${spec.cast ?? ''}`);
    }
    if (patch['status'] === 'APPROVED') {
      sets.push('approved_at = now()');
    }
    params.push(actorId);
    sets.push(`updated_by = $${params.length}`, 'updated_at = now()');

    const res = await db.query(
      `UPDATE approved_inputs SET ${sets.join(', ')} WHERE id = $1 AND deleted_at IS NULL`,
      params,
    );
    return (res.rowCount ?? 0) > 0;
  },

  /**
   * BR-305 rule 3: a live input (any status) whose name equals `name`, ignoring case and
   * surrounding spaces. The id only: the caller needs to know that one exists, nothing about it.
   */
  async findLiveIdByName(db: Executor, name: string): Promise<string | null> {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM approved_inputs WHERE deleted_at IS NULL AND lower(btrim(name)) = lower(btrim($1)) LIMIT 1`,
      [name],
    );
    return res.rows[0]?.id ?? null;
  },

  /**
   * BR-305 rule 1: a farmer's request. Status is fixed to PENDING here, not taken from the
   * caller; category stays NULL (approved_inputs_complete_unless_pending_chk allows it only while
   * PENDING) and approved_by/approved_at stay NULL.
   */
  async createSuggestion(
    db: Executor,
    data: {
      code: string;
      name: string;
      inputType: InputType | null;
      manufacturer: string | null;
      composition: string | null;
      referenceNote: string | null;
      actorId: string;
    },
  ): Promise<string> {
    const res = await db.query<{ id: string }>(
      `INSERT INTO approved_inputs (code, name, category, manufacturer, composition, input_type, status, reference_note, created_by, updated_by)
       VALUES ($1, $2, NULL, $3, $4, $5, 'PENDING', $6, $7, $7)
       RETURNING id`,
      [data.code, data.name, data.manufacturer, data.composition, data.inputType, data.referenceNote, data.actorId],
    );
    return res.rows[0]!.id;
  },

  /** BR-305 rule 6: the live requests created by one user, newest first. */
  async listByCreator(db: Executor, userId: string, limit: number): Promise<AdminInputResponse[]> {
    const res = await db.query<InputRow>(
      `${INPUT_SELECT}
        WHERE i.created_by = $1 AND i.deleted_at IS NULL
        ORDER BY i.created_at DESC, i.id DESC
        LIMIT $2`,
      [userId, limit],
    );
    return res.rows.map(toInputRecord);
  },

  async softDelete(db: Executor, id: string, actorId: string): Promise<boolean> {
    const res = await db.query(
      `UPDATE approved_inputs SET deleted_at = now(), updated_by = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`,
      [id, actorId],
    );
    return (res.rowCount ?? 0) > 0;
  },
};
