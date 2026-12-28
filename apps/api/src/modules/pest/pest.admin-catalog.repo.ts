/**
 * pest.admin-catalog.repo — SQL only, for the admin reference tools: the pest
 * master (BR-308), treatment guides (BR-309) and weather risk notes (BR-310).
 *
 * Every method takes an Executor so the service can run several of them, and
 * the audit row, in one transaction. Row mappers live here so snake_case never
 * leaves the repo. These shapes are ADMIN shapes (they carry isActive,
 * createdBy, updatedBy); the farmer reads go through pest.repo.ts, which has
 * its own allow-listed mappers.
 */
import type { Executor } from '../../db/pool.js';

function toIsoOrNull(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** Same LOCAL-getter rule as pest.repo.ts#toDateOnly: a `date` must not shift a day in IST. */
function toDateOnly(value: Date | null): string | null {
  if (value === null) return null;
  const year = String(value.getFullYear()).padStart(4, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Builds `col = $n` pairs from a patch whose keys are already-whitelisted column names. */
function buildSet(patch: Record<string, unknown>, params: unknown[], casts: Record<string, string> = {}): string[] {
  const sets: string[] = [];
  for (const [column, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    params.push(value);
    sets.push(`${column} = $${params.length}${casts[column] ?? ''}`);
  }
  return sets;
}

// ---------------------------------------------------------------------------
// pest master
// ---------------------------------------------------------------------------

export interface AdminPestItem {
  id: string;
  name: string;
  scientificName: string | null;
  category: string;
  riskLevel: string;
  crops: string[];
  cropIds: string[];
  season: string | null;
  symptoms: string[];
  organicTreatments: string[];
  prevention: string[];
  recommendedTreatment: string | null;
  intervalDays: number | null;
  phiDays: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
}

interface AdminPestRow {
  id: string;
  name: string;
  scientific_name: string | null;
  category: string;
  risk_level: string;
  crops: string[] | null;
  crop_ids: string[];
  season: string | null;
  symptoms: string[] | null;
  organic_treatments: string[] | null;
  prevention: string[] | null;
  recommended_treatment: string | null;
  interval_days: number | null;
  phi_days: number | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date | null;
}

function toAdminPest(r: AdminPestRow): AdminPestItem {
  return {
    id: r.id,
    name: r.name,
    scientificName: r.scientific_name,
    category: r.category,
    riskLevel: r.risk_level,
    crops: r.crops ?? [],
    cropIds: r.crop_ids,
    season: r.season,
    symptoms: r.symptoms ?? [],
    organicTreatments: r.organic_treatments ?? [],
    prevention: r.prevention ?? [],
    recommendedTreatment: r.recommended_treatment,
    intervalDays: r.interval_days === null ? null : Number(r.interval_days),
    phiDays: r.phi_days === null ? null : Number(r.phi_days),
    isActive: r.is_active,
    createdAt: r.created_at.toISOString(),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

/** Linked crop ids in crop-name order, the same order the service writes `crops` in. */
const ADMIN_PEST_SELECT = `
  SELECT pl.id, pl.name, pl.scientific_name, pl.category, pl.risk_level, pl.crops, pl.season,
         pl.symptoms, pl.organic_treatments, pl.prevention, pl.recommended_treatment,
         pl.interval_days, pl.phi_days, pl.is_active, pl.created_at, pl.updated_at,
         coalesce((SELECT array_agg(plc.crop_id ORDER BY cm.name, cm.id)
                     FROM pest_library_crops plc
                     JOIN crop_master cm ON cm.id = plc.crop_id
                    WHERE plc.pest_library_id = pl.id), '{}'::uuid[]) AS crop_ids
    FROM pest_library pl
`;

export interface AdminPestFilters {
  category?: string | undefined;
  search?: string | undefined;
  cropId?: string | undefined;
  includeInactive: boolean;
  cursor?: string | undefined;
  /** Rows to fetch (the service asks for limit + 1 to know hasMore). */
  take: number;
}

/** Columns a pest PATCH may write. Keys are column names; the service maps body fields onto them. */
export interface AdminPestColumns {
  name?: string;
  scientific_name?: string | null;
  category?: string;
  risk_level?: string;
  crops?: string[];
  season?: string | null;
  symptoms?: string[];
  organic_treatments?: string[];
  prevention?: string[];
  recommended_treatment?: string | null;
  interval_days?: number | null;
  phi_days?: number | null;
  is_active?: boolean;
}

export interface CropRef {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// treatment guides
// ---------------------------------------------------------------------------

export interface AdminTreatmentGuide {
  id: string;
  pestId: string | null;
  cropId: string | null;
  cropName: string | null;
  title: string;
  method: string;
  summary: string;
  dosage: string | null;
  applicationSteps: string[];
  phiDays: number | null;
  safetyNotes: string | null;
  inputId: string | null;
  growingStage: string | null;
  frequency: string | null;
  restrictions: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string | null;
}

interface GuideRow {
  id: string;
  pest_library_id: string | null;
  crop_id: string | null;
  crop_name: string | null;
  title: string;
  method: string;
  summary: string;
  dosage: string | null;
  application_steps: unknown;
  phi_days: number | null;
  safety_notes: string | null;
  input_id: string | null;
  growing_stage: string | null;
  frequency: string | null;
  restrictions: string | null;
  is_active: boolean;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date | null;
}

/** application_steps is jsonb: keep only the strings, so a malformed row cannot break the response shape. */
export function stepsFromJson(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : [];
}

function toAdminGuide(r: GuideRow): AdminTreatmentGuide {
  return {
    id: r.id,
    pestId: r.pest_library_id,
    cropId: r.crop_id,
    cropName: r.crop_name,
    title: r.title,
    method: r.method,
    summary: r.summary,
    dosage: r.dosage,
    applicationSteps: stepsFromJson(r.application_steps),
    phiDays: r.phi_days === null ? null : Number(r.phi_days),
    safetyNotes: r.safety_notes,
    inputId: r.input_id,
    growingStage: r.growing_stage,
    frequency: r.frequency,
    restrictions: r.restrictions,
    isActive: r.is_active,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

const GUIDE_COLUMNS = `
  id, pest_library_id, crop_id, crop_name, title, method, summary, dosage, application_steps,
  phi_days, safety_notes, input_id, growing_stage, frequency, restrictions, is_active,
  created_by, updated_by, created_at, updated_at
`;

export interface GuideFilters {
  pestId?: string | undefined;
  cropId?: string | undefined;
  method?: string | undefined;
  includeInactive: boolean;
  cursor?: string | undefined;
  take: number;
}

export interface GuideColumns {
  pest_library_id?: string | null;
  crop_id?: string | null;
  crop_name?: string | null;
  title?: string;
  method?: string;
  summary?: string;
  dosage?: string | null;
  /** JSON text of a string[]; cast to jsonb in SQL. */
  application_steps?: string;
  phi_days?: number | null;
  safety_notes?: string | null;
  input_id?: string | null;
  growing_stage?: string | null;
  frequency?: string | null;
  restrictions?: string | null;
  is_active?: boolean;
}

// ---------------------------------------------------------------------------
// weather risk notes
// ---------------------------------------------------------------------------

export interface AdminWeatherRiskNote {
  id: string;
  region: string;
  note: string;
  riskLevel: string | null;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string | null;
}

interface NoteRow {
  id: string;
  region: string;
  note: string;
  risk_level: string | null;
  valid_from: Date | null;
  valid_until: Date | null;
  is_active: boolean;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date | null;
}

function toAdminNote(r: NoteRow): AdminWeatherRiskNote {
  return {
    id: r.id,
    region: r.region,
    note: r.note,
    riskLevel: r.risk_level,
    validFrom: toDateOnly(r.valid_from),
    validUntil: toDateOnly(r.valid_until),
    isActive: r.is_active,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

const NOTE_COLUMNS = `
  id, region, note, risk_level, valid_from, valid_until, is_active, created_by, updated_by, created_at, updated_at
`;

export interface NoteColumns {
  region?: string;
  note?: string;
  risk_level?: string | null;
  valid_from?: string | null;
  valid_until?: string | null;
  is_active?: boolean;
}

// ---------------------------------------------------------------------------
// interface + implementation
// ---------------------------------------------------------------------------

/** BR-312: what the admin home shows. Mirrors `pestSummaryResponse`. */
export interface PestSummary {
  pests: number;
  guides: number;
  recentPests: Array<{
    id: string;
    name: string;
    category: string;
    riskLevel: string;
    cropCount: number;
    updatedAt: string;
  }>;
}

/** How many recent pests the admin home shows (BR-312). */
const SUMMARY_RECENT_LIMIT = 2;

export interface PestAdminCatalogRepo {
  /** BR-312: exact counts of active pests and active guides, plus the latest active pests. */
  summary(db: Executor): Promise<PestSummary>;
  listPests(db: Executor, filters: AdminPestFilters): Promise<AdminPestItem[]>;
  findPestById(db: Executor, id: string, forUpdate?: boolean): Promise<AdminPestItem | null>;
  /** Case-insensitive name clash with any OTHER entry. */
  findPestIdByName(db: Executor, name: string, excludeId?: string): Promise<string | null>;
  insertPest(db: Executor, columns: Required<Omit<AdminPestColumns, 'is_active'>>): Promise<string>;
  updatePest(db: Executor, id: string, columns: AdminPestColumns): Promise<void>;
  /** Live (not deleted) crop master rows among `ids`, in name order. */
  findLiveCropsByIds(db: Executor, ids: string[]): Promise<CropRef[]>;
  /** Live crop master ids whose name equals one of `names` (case-insensitive, trimmed). */
  findLiveCropIdsByNames(db: Executor, names: string[]): Promise<string[]>;
  replacePestCrops(db: Executor, pestId: string, cropIds: string[]): Promise<void>;

  listGuides(db: Executor, filters: GuideFilters): Promise<AdminTreatmentGuide[]>;
  findGuideById(db: Executor, id: string, forUpdate?: boolean): Promise<AdminTreatmentGuide | null>;
  insertGuide(db: Executor, columns: GuideColumns & { created_by: string }): Promise<AdminTreatmentGuide>;
  updateGuide(db: Executor, id: string, columns: GuideColumns, updatedBy: string): Promise<AdminTreatmentGuide | null>;
  /** True when `inputId` is a non-deleted approved_inputs row, whatever its status. */
  liveInputExists(db: Executor, inputId: string): Promise<boolean>;

  listWeatherNotes(db: Executor): Promise<AdminWeatherRiskNote[]>;
  findWeatherNoteById(db: Executor, id: string, forUpdate?: boolean): Promise<AdminWeatherRiskNote | null>;
  insertWeatherNote(db: Executor, columns: NoteColumns & { created_by: string }): Promise<AdminWeatherRiskNote>;
  updateWeatherNote(db: Executor, id: string, columns: NoteColumns, updatedBy: string): Promise<AdminWeatherRiskNote | null>;
}

export const pestAdminCatalogRepo: PestAdminCatalogRepo = {
  async summary(db) {
    const counts = await db.query<{ pests: string; guides: string }>(
      `SELECT (SELECT count(*) FROM pest_library WHERE is_active = true) AS pests,
              (SELECT count(*) FROM treatment_guides WHERE is_active = true) AS guides`,
    );
    const recent = await db.query<{
      id: string;
      name: string;
      category: string;
      risk_level: string;
      crop_count: string;
      changed_at: Date;
    }>(
      `SELECT pl.id, pl.name, pl.category, pl.risk_level,
              (SELECT count(*) FROM pest_library_crops plc WHERE plc.pest_library_id = pl.id) AS crop_count,
              coalesce(pl.updated_at, pl.created_at) AS changed_at
         FROM pest_library pl
        WHERE pl.is_active = true
        ORDER BY coalesce(pl.updated_at, pl.created_at) DESC, pl.id DESC
        LIMIT $1`,
      [SUMMARY_RECENT_LIMIT],
    );
    const c = counts.rows[0]!;
    return {
      pests: Number(c.pests),
      guides: Number(c.guides),
      recentPests: recent.rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        riskLevel: r.risk_level,
        cropCount: Number(r.crop_count),
        updatedAt: r.changed_at.toISOString(),
      })),
    };
  },

  async listPests(db, f) {
    const params: unknown[] = [];
    const conds: string[] = [];
    if (!f.includeInactive) conds.push('pl.is_active = true');
    if (f.category !== undefined) {
      params.push(f.category.toLowerCase());
      conds.push(`lower(pl.category) = $${params.length}`);
    }
    if (f.search !== undefined) {
      params.push(`%${escapeLike(f.search)}%`);
      conds.push(`(pl.name ILIKE $${params.length} OR pl.scientific_name ILIKE $${params.length})`);
    }
    if (f.cropId !== undefined) {
      params.push(f.cropId);
      conds.push(
        `EXISTS (SELECT 1 FROM pest_library_crops plc WHERE plc.pest_library_id = pl.id AND plc.crop_id = $${params.length}::uuid)`,
      );
    }
    if (f.cursor !== undefined) {
      params.push(f.cursor);
      conds.push(`pl.id > $${params.length}::uuid`);
    }
    params.push(f.take);
    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await db.query<AdminPestRow>(`${ADMIN_PEST_SELECT} ${where} ORDER BY pl.id ASC LIMIT $${params.length}`, params);
    return res.rows.map(toAdminPest);
  },

  async findPestById(db, id, forUpdate = false) {
    // FOR UPDATE OF pl: lock the entry row, not the aggregate subquery's rows.
    const res = await db.query<AdminPestRow>(
      `${ADMIN_PEST_SELECT} WHERE pl.id = $1 ${forUpdate ? 'FOR UPDATE OF pl' : ''}`,
      [id],
    );
    const row = res.rows[0];
    return row === undefined ? null : toAdminPest(row);
  },

  async findPestIdByName(db, name, excludeId) {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM pest_library WHERE lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1`,
      [name, excludeId ?? null],
    );
    return res.rows[0]?.id ?? null;
  },

  async insertPest(db, c) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO pest_library (
         name, scientific_name, category, risk_level, crops, season,
         symptoms, organic_treatments, prevention, recommended_treatment, interval_days, phi_days
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        c.name,
        c.scientific_name,
        c.category,
        c.risk_level,
        c.crops,
        c.season,
        c.symptoms,
        c.organic_treatments,
        c.prevention,
        c.recommended_treatment,
        c.interval_days,
        c.phi_days,
      ],
    );
    return res.rows[0]!.id;
  },

  async updatePest(db, id, columns) {
    const params: unknown[] = [];
    const sets = buildSet({ ...columns }, params);
    if (sets.length === 0) return;
    params.push(id);
    await db.query(`UPDATE pest_library SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  },

  async findLiveCropsByIds(db, ids) {
    if (ids.length === 0) return [];
    const res = await db.query<CropRef>(
      `SELECT id, name FROM crop_master WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY name, id`,
      [ids],
    );
    return res.rows;
  },

  async findLiveCropIdsByNames(db, names) {
    if (names.length === 0) return [];
    // Same matching as the 0259 backfill: lower(btrim) on both sides, live crops only.
    const res = await db.query<{ id: string }>(
      `SELECT DISTINCT cm.id
         FROM crop_master cm
         JOIN unnest($1::text[]) AS n(name) ON lower(btrim(cm.name)) = lower(btrim(n.name))
        WHERE cm.deleted_at IS NULL`,
      [names],
    );
    return res.rows.map((r) => r.id);
  },

  async replacePestCrops(db, pestId, cropIds) {
    await db.query(`DELETE FROM pest_library_crops WHERE pest_library_id = $1`, [pestId]);
    if (cropIds.length === 0) return;
    await db.query(
      `INSERT INTO pest_library_crops (pest_library_id, crop_id)
       SELECT $1, c FROM unnest($2::uuid[]) AS c ON CONFLICT DO NOTHING`,
      [pestId, cropIds],
    );
  },

  async listGuides(db, f) {
    const params: unknown[] = [];
    const conds: string[] = [];
    if (!f.includeInactive) conds.push('tg.is_active = true');
    if (f.pestId !== undefined) {
      params.push(f.pestId);
      conds.push(`tg.pest_library_id = $${params.length}::uuid`);
    }
    if (f.cropId !== undefined) {
      params.push(f.cropId);
      conds.push(`tg.crop_id = $${params.length}::uuid`);
    }
    if (f.method !== undefined) {
      params.push(f.method);
      conds.push(`tg.method = $${params.length}`);
    }
    if (f.cursor !== undefined) {
      params.push(f.cursor);
      conds.push(`tg.id > $${params.length}::uuid`);
    }
    params.push(f.take);
    const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await db.query<GuideRow>(
      `SELECT ${GUIDE_COLUMNS} FROM treatment_guides tg ${where} ORDER BY tg.id ASC LIMIT $${params.length}`,
      params,
    );
    return res.rows.map(toAdminGuide);
  },

  async findGuideById(db, id, forUpdate = false) {
    const res = await db.query<GuideRow>(
      `SELECT ${GUIDE_COLUMNS} FROM treatment_guides WHERE id = $1 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [id],
    );
    const row = res.rows[0];
    return row === undefined ? null : toAdminGuide(row);
  },

  async insertGuide(db, c) {
    const res = await db.query<GuideRow>(
      `INSERT INTO treatment_guides (
         pest_library_id, crop_id, crop_name, title, method, summary, dosage, application_steps,
         phi_days, safety_notes, input_id, growing_stage, frequency, restrictions, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15)
       RETURNING ${GUIDE_COLUMNS}`,
      [
        c.pest_library_id ?? null,
        c.crop_id ?? null,
        c.crop_name ?? null,
        c.title,
        c.method,
        c.summary,
        c.dosage ?? null,
        c.application_steps ?? '[]',
        c.phi_days ?? null,
        c.safety_notes ?? null,
        c.input_id ?? null,
        c.growing_stage ?? null,
        c.frequency ?? null,
        c.restrictions ?? null,
        c.created_by,
      ],
    );
    return toAdminGuide(res.rows[0]!);
  },

  async updateGuide(db, id, columns, updatedBy) {
    const params: unknown[] = [];
    const sets = buildSet({ ...columns }, params, { application_steps: '::jsonb' });
    params.push(updatedBy);
    sets.push(`updated_by = $${params.length}`, 'updated_at = now()');
    params.push(id);
    const res = await db.query<GuideRow>(
      `UPDATE treatment_guides SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${GUIDE_COLUMNS}`,
      params,
    );
    const row = res.rows[0];
    return row === undefined ? null : toAdminGuide(row);
  },

  async liveInputExists(db, inputId) {
    const res = await db.query(`SELECT 1 FROM approved_inputs WHERE id = $1 AND deleted_at IS NULL LIMIT 1`, [inputId]);
    return res.rows.length > 0;
  },

  async listWeatherNotes(db) {
    const res = await db.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS} FROM weather_risk_notes ORDER BY created_at DESC, id DESC`,
    );
    return res.rows.map(toAdminNote);
  },

  async findWeatherNoteById(db, id, forUpdate = false) {
    const res = await db.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS} FROM weather_risk_notes WHERE id = $1 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [id],
    );
    const row = res.rows[0];
    return row === undefined ? null : toAdminNote(row);
  },

  async insertWeatherNote(db, c) {
    const res = await db.query<NoteRow>(
      `INSERT INTO weather_risk_notes (region, note, risk_level, valid_from, valid_until, created_by)
       VALUES ($1, $2, $3, $4::date, $5::date, $6)
       RETURNING ${NOTE_COLUMNS}`,
      [c.region, c.note, c.risk_level ?? null, c.valid_from ?? null, c.valid_until ?? null, c.created_by],
    );
    return toAdminNote(res.rows[0]!);
  },

  async updateWeatherNote(db, id, columns, updatedBy) {
    const params: unknown[] = [];
    const sets = buildSet({ ...columns }, params, { valid_from: '::date', valid_until: '::date' });
    params.push(updatedBy);
    // The touch trigger also stamps updated_at; setting it here keeps the row right even without it.
    sets.push(`updated_by = $${params.length}`, 'updated_at = now()');
    params.push(id);
    const res = await db.query<NoteRow>(
      `UPDATE weather_risk_notes SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${NOTE_COLUMNS}`,
      params,
    );
    const row = res.rows[0];
    return row === undefined ? null : toAdminNote(row);
  },
};
