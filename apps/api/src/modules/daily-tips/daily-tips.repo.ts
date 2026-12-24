/**
 * daily-tips — SQL only (BR-332). Every function takes an Executor so the service can run it
 * inside its own transaction alongside the audit row.
 *
 * Every read joins the photo's `uploads` row for its storage key, so the service can sign it
 * per response; the key is never stored on `daily_tips` and never leaves the API.
 */
import type { Executor } from '../../db/pool.js';

export interface DailyTipRow {
  id: string;
  title: string;
  body: string;
  title_ta: string | null;
  body_ta: string | null;
  image_upload_id: string | null;
  /** The photo's storage key, read through `uploads`; null when the tip has no photo. */
  image_storage_key: string | null;
  is_active: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface InsertDailyTip {
  title: string;
  body: string;
  titleTa: string | null;
  bodyTa: string | null;
  imageUploadId: string | null;
  isActive: boolean;
  sortOrder: number;
  createdBy: string;
}

/** Only the keys present are written; `null` clears a nullable column. */
export interface UpdateDailyTipPatch {
  title?: string;
  body?: string;
  titleTa?: string | null;
  bodyTa?: string | null;
  imageUploadId?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

export interface DailyTipsRepo {
  /** Every tip, active and inactive, in display order. */
  listAll(db: Executor): Promise<DailyTipRow[]>;
  /** Active tips only, in display order, at most `limit`. */
  listActive(db: Executor, limit: number): Promise<DailyTipRow[]>;
  /** One tip, locked FOR UPDATE (call inside a transaction). */
  lockById(db: Executor, id: string): Promise<DailyTipRow | null>;
  insert(db: Executor, row: InsertDailyTip): Promise<DailyTipRow>;
  update(db: Executor, id: string, patch: UpdateDailyTipPatch): Promise<DailyTipRow>;
  delete(db: Executor, id: string): Promise<boolean>;
}

const SELECT = `
  SELECT t.id, t.title, t.body, t.title_ta, t.body_ta, t.image_upload_id,
         u.storage_key AS image_storage_key,
         t.is_active, t.sort_order, t.created_by, t.created_at, t.updated_at
    FROM daily_tips t
    LEFT JOIN uploads u ON u.id = t.image_upload_id`;

const ORDER = `ORDER BY t.sort_order ASC, t.created_at DESC, t.id ASC`;

/** Re-reads one row with its photo key (INSERT/UPDATE ... RETURNING cannot join). */
async function findById(db: Executor, id: string): Promise<DailyTipRow | null> {
  const { rows } = await db.query<DailyTipRow>(`${SELECT} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

const COLUMN_OF: Record<keyof UpdateDailyTipPatch, string> = {
  title: 'title',
  body: 'body',
  titleTa: 'title_ta',
  bodyTa: 'body_ta',
  imageUploadId: 'image_upload_id',
  isActive: 'is_active',
  sortOrder: 'sort_order',
};

export const dailyTipsRepo: DailyTipsRepo = {
  async listAll(db) {
    const { rows } = await db.query<DailyTipRow>(`${SELECT} ${ORDER}`);
    return rows;
  },

  async listActive(db, limit) {
    const { rows } = await db.query<DailyTipRow>(`${SELECT} WHERE t.is_active ${ORDER} LIMIT $1`, [limit]);
    return rows;
  },

  async lockById(db, id) {
    const { rows } = await db.query<{ id: string }>(`SELECT id FROM daily_tips WHERE id = $1 FOR UPDATE`, [id]);
    if (rows.length === 0) return null;
    return findById(db, id);
  },

  async insert(db, row) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO daily_tips (title, body, title_ta, body_ta, image_upload_id, is_active, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [row.title, row.body, row.titleTa, row.bodyTa, row.imageUploadId, row.isActive, row.sortOrder, row.createdBy],
    );
    const created = await findById(db, rows[0]!.id);
    if (created === null) throw new Error('daily_tips insert returned no row');
    return created;
  },

  async update(db, id, patch) {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const key of Object.keys(COLUMN_OF) as Array<keyof UpdateDailyTipPatch>) {
      if (patch[key] === undefined) continue;
      params.push(patch[key]);
      sets.push(`${COLUMN_OF[key]} = $${params.length}`);
    }
    if (sets.length > 0) {
      params.push(id);
      await db.query(`UPDATE daily_tips SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
    }
    const updated = await findById(db, id);
    if (updated === null) throw new Error(`daily_tips row ${id} vanished during update`);
    return updated;
  },

  async delete(db, id) {
    const result = await db.query(`DELETE FROM daily_tips WHERE id = $1`, [id]);
    return (result.rowCount ?? 0) > 0;
  },
};
