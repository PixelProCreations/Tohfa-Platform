/**
 * farm-diary.repo.ts is the ONLY place that writes SQL for the farm diary.
 *
 *  - Every function takes an `Executor` first so the service can compose
 *    calls inside one transaction.
 *  - Every entry-level read/write takes `farmerId` and puts
 *    `farmer_id = $n` in the WHERE clause itself (BR-40/BR-43). A row owned by
 *    someone else is therefore indistinguishable from a row that does not
 *    exist — the query simply matches nothing — which is what lets the service
 *    answer NOT_FOUND / empty rather than 403.
 *  - `deleted_at IS NULL` is on every entry read (BR-43b).
 *  - Rows are mapped to the wire shape here; snake_case never leaves this file.
 *
 * Schema: db/migrations/0021_farm_diary.sql plus 0022_farm_diary_workforce.sql
 * (diary_entry_workers; diary_entries.labor_count dropped; is_active on both
 * taxonomy tables) and 0234_diary_farm_scope.sql (BR-271: categories carry
 * applies_to CROP|FARM; plot_id / farm_crop_id are nullable — a FARM entry has
 * no crop and maybe no plot, so every read of them must be null-safe).
 */
import type { Executor } from '../../db/pool.js';
import type { ScopedWhere } from '../../rbac/requirePermission.js';
import { DEFAULT_VOICE_NOTE_MAX_SECONDS } from '../../storage/audioProbe.js';
import type {
  AdminDiaryCategoriesSummaryResponse,
  CreateDiaryCategoryBody,
  CreateDiarySubActivityBody,
  DiaryAppliesTo,
  DiaryCalendarResponse,
  DiaryCategoryResponse,
  DiaryEntryResponse,
  DiaryEntrySummaryResponse,
  DiaryPhotoResponse,
  DiarySubActivityResponse,
  DiaryWorkerResponse,
  WorkerPaymentStatus,
} from './farm-diary.schema.js';

/** Internal diary entry record including storage key & upload FK (never serialized directly over HTTP). */
export interface DiaryEntryRecord extends Omit<DiaryEntryResponse, 'voiceNoteUrl'> {
  voiceNoteUploadId: string | null;
  voiceNoteKey: string | null;
}

// ---------------------------------------------------------------------------
// Domain inputs (already validated by the service)
// ---------------------------------------------------------------------------

export interface WorkerRowInput {
  /** BR-273: a registered worker the service has already checked, or null for a typed worker. */
  workerId: string | null;
  name: string;
  role: string | null;
  hoursWorked: number;
  wageRatePaise: number;
  paymentStatus: WorkerPaymentStatus;
}

export interface CreateEntryData {
  farmerId: string;
  /** BR-271: null only for a FARM entry logged without a location. */
  plotId: string | null;
  /** BR-271: null = a FARM entry. */
  farmCropId: string | null;
  categoryKey: string;
  subActivityKey: string;
  activityFields: Record<string, unknown>;
  minutes: number;
  notes: string | null;
  /** YYYY-MM-DD; null lets the column default (current_date) apply. */
  activityOn: string | null;
  /** HH:MM 24-hour local wall-clock time; null when omitted (BR-268). */
  activityTime?: string | null | undefined;
  voiceNoteUploadId: string | null;
  voiceNoteKey: string | null;
  voiceNoteDurationS: number | null;
  createdByAdminId?: string | null | undefined;
}

/** Only the keys present are written; `null` clears a nullable column. */
export interface UpdateEntryPatch {
  categoryKey?: string | undefined;
  subActivityKey?: string | undefined;
  activityFields?: Record<string, unknown> | undefined;
  minutes?: number | undefined;
  notes?: string | null | undefined;
  activityOn?: string | undefined;
  activityTime?: string | null | undefined;
  voiceNoteUploadId?: string | null | undefined;
  voiceNoteKey?: string | null | undefined;
  voiceNoteDurationS?: number | null | undefined;
}

export interface ListEntriesArgs {
  farmerId: string;
  date?: string | undefined;
  /** First day of the month, YYYY-MM-01. */
  monthStart?: string | undefined;
  plotId?: string | undefined;
  categoryKey?: string | undefined;
  /** BR-271: one crop's entries; a FARM entry (no crop) never matches. */
  farmCropId?: string | undefined;
  /** BR-271: CROP = entries with a crop, FARM = entries without one. */
  appliesTo?: DiaryAppliesTo | undefined;
  addedOnBehalf?: boolean | undefined;
  cursor?: EntryCursor | undefined;
  limit: number;
}

/**
 * Keyset position for the list. Ordering is (activity_on, logged_at, id) all
 * DESC; the cursor carries all three so a page boundary is exact even when two
 * entries share a day and a millisecond. `loggedAt` keeps microsecond
 * precision (a JS Date would truncate it and skip/duplicate rows).
 */
export interface EntryCursor {
  activityOn: string;
  loggedAt: string;
  id: string;
}

export interface ListEntriesResult {
  items: DiaryEntrySummaryResponse[];
  /** Position of the last returned row, when there is a further page. */
  next: EntryCursor | null;
}

export interface AttachPhotoData {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}

export interface UpdateCategoryPatch {
  name?: string | undefined;
  nameTa?: string | null | undefined;
  iconKey?: string | null | undefined;
  sortOrder?: number | undefined;
  isActive?: boolean | undefined;
  appliesTo?: DiaryAppliesTo | undefined;
}

export interface UpdateSubActivityPatch {
  name?: string | undefined;
  nameTa?: string | null | undefined;
  sortOrder?: number | undefined;
  isActive?: boolean | undefined;
}

export interface TaxonomyRows {
  categories: DiaryCategoryResponse[];
  subActivities: DiarySubActivityResponse[];
}

// ---------------------------------------------------------------------------
// Interface — the service depends on THIS, which is what lets the tests run
// against a plain in-memory fake.
// ---------------------------------------------------------------------------

export interface FarmDiaryRepo {
  /** Active categories and active sub-activities of active categories, sort_order ascending. */
  listActiveTaxonomy(db: Executor): Promise<TaxonomyRows>;

  /**
   * BR-256: EVERY category and sub-activity, inactive included, each ordered by
   * sort_order then key — the SAME rule as listActiveTaxonomy and the BR-146 summary, so the
   * admin list and the farmer's New Entry screen never disagree on a tie. Two queries, no
   * per-category round trip.
   */
  listAllTaxonomy(db: Executor): Promise<TaxonomyRows>;

  /**
   * BR-42a / BR-45b / BR-271: the category's `applies_to` (CROP | FARM) when the sub-activity
   * exists, belongs to the category, and BOTH rows are is_active; null otherwise. Reads the live
   * tables every time — the taxonomy is admin-managed, not a fixed seed.
   */
  findActiveSubActivityScope(db: Executor, categoryKey: string, subActivityKey: string): Promise<DiaryAppliesTo | null>;

  /**
   * Ownership is derived server-side — plots -> farms.farmer_id — never from a
   * client-supplied farmer id (BR-40).
   */
  isPlotOwnedByFarmer(db: Executor, plotId: string, farmerId: string): Promise<boolean>;
  /**
   * BR-273: the subset of `workerIds` that are live (not soft-deleted) registered workers on a
   * live farm of `farmerId`. Anything else (another farmer's worker, a removed one, an id that
   * does not exist) is simply absent from the result, so the caller cannot tell them apart.
   */
  findLinkableWorkerIds(db: Executor, farmerId: string, workerIds: readonly string[]): Promise<string[]>;

  /**
   * BR-42b: id of a farm_crops row in status GROWING on this plot. With
   * `farmCropId` it must be that exact row; without, the most recently planted
   * GROWING crop. Null when there is none.
   */
  findGrowingCropOnPlot(db: Executor, plotId: string, farmCropId?: string): Promise<string | null>;

  createEntry(db: Executor, data: CreateEntryData): Promise<string>;

  /**
   * BR-44c: delete-then-insert of the entry's whole workforce set. Callers
   * run it inside the same transaction as the entry write.
   */
  replaceWorkers(db: Executor, entryId: string, workers: WorkerRowInput[]): Promise<void>;

  /** Full entry record (including internal voice key/upload id) owned by farmerId and not soft-deleted; else null. */
  findEntry(db: Executor, farmerId: string, entryId: string): Promise<DiaryEntryRecord | null>;

  /** BR-272: configured max seconds from system_config (`diary.voice_note_max_seconds`, fallback 60). */
  getVoiceNoteMaxSeconds(db: Executor): Promise<number>;

  /** BR-272: true if `uploadId` is already attached to a diary entry (optionally excluding `excludeEntryId`). */
  isVoiceNoteUploadAttached(db: Executor, uploadId: string, excludeEntryId?: string): Promise<boolean>;

  listEntries(db: Executor, args: ListEntriesArgs): Promise<ListEntriesResult>;

  /** Distinct days in [monthStart, monthStart + 1 month) with at least one live entry. */
  calendarDays(db: Executor, farmerId: string, monthStart: string): Promise<DiaryCalendarResponse['days']>;

  /** Returns false when no live row owned by farmerId matched (BR-43a). */
  updateEntry(db: Executor, farmerId: string, entryId: string, patch: UpdateEntryPatch): Promise<boolean>;

  /** Sets deleted_at — never a SQL DELETE (BR-43b). False when nothing matched. */
  softDeleteEntry(db: Executor, farmerId: string, entryId: string): Promise<boolean>;

  addPhoto(db: Executor, entryId: string, photo: AttachPhotoData): Promise<DiaryPhotoResponse>;

  /** Removes the photo only if its entry is live and owned by farmerId. */
  deletePhoto(db: Executor, farmerId: string, entryId: string, photoId: string): Promise<boolean>;

  // --- Admin taxonomy (BR-45, BR-146) ---
  listCategoriesWithCounts(db: Executor): Promise<AdminDiaryCategoriesSummaryResponse>;
  findCategory(db: Executor, key: string): Promise<DiaryCategoryResponse | null>;
  createCategory(db: Executor, data: CreateDiaryCategoryBody): Promise<DiaryCategoryResponse>;
  updateCategory(db: Executor, key: string, patch: UpdateCategoryPatch): Promise<DiaryCategoryResponse | null>;
  findSubActivity(db: Executor, key: string): Promise<DiarySubActivityResponse | null>;
  createSubActivity(
    db: Executor,
    categoryKey: string,
    data: CreateDiarySubActivityBody,
  ): Promise<DiarySubActivityResponse>;
  updateSubActivity(
    db: Executor,
    key: string,
    patch: UpdateSubActivityPatch,
  ): Promise<DiarySubActivityResponse | null>;

  // --- Admin read of farmer diary (BR-228) ---
  findVisibleFarmerId(db: Executor, farmerScope: ScopedWhere, farmerId: string): Promise<string | null>;

  // --- Activity crop links (BR-258) ---
  /**
   * The linked crop_master ids of each given sub-activity, ascending, in ONE query. A key with
   * no links is absent from the map (= available for all crops).
   */
  cropIdsBySubActivity(db: Executor, subActivityKeys: string[]): Promise<Map<string, string[]>>;
  /** Adds one diary_sub_activity_crops row per crop id (ids already validated and de-duplicated). */
  insertSubActivityCrops(db: Executor, subActivityKey: string, cropIds: string[]): Promise<void>;
  /**
   * Makes the sub-activity's crop links exactly `cropIds` (already validated and de-duplicated):
   * deletes the rows no longer wanted and inserts the new ones. `[]` removes every link.
   */
  replaceSubActivityCrops(db: Executor, subActivityKey: string, cropIds: string[]): Promise<void>;
  /** The subset of `cropIds` that are live (not soft-deleted) crop_master rows. */
  findLiveCropIds(db: Executor, cropIds: string[]): Promise<string[]>;
  /**
   * True when the sub-activity has no crop links, or the farm crop's crop type is one of them.
   * One query; reads the live tables every time.
   */
  isSubActivityAllowedForFarmCrop(db: Executor, subActivityKey: string, farmCropId: string): Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Row types and mappers
// ---------------------------------------------------------------------------

interface CategoryRow {
  key: string;
  name: string;
  name_ta: string | null;
  icon_key: string | null;
  sort_order: number;
  is_active: boolean;
  applies_to: DiaryAppliesTo;
}

interface SubActivityRow {
  key: string;
  category_key: string;
  name: string;
  name_ta: string | null;
  sort_order: number;
  is_active: boolean;
}

interface EntryRow {
  id: string;
  plot_id: string | null;
  plot_name: string | null;
  farm_crop_id: string | null;
  crop_name: string | null;
  category_key: string;
  sub_activity_key: string;
  activity_fields: Record<string, unknown>;
  minutes: number;
  notes: string | null;
  activity_on: string;
  activity_time: string | null;
  logged_at: Date;
  logged_at_cursor: string;
  voice_note_upload_id: string | null;
  voice_note_key: string | null;
  voice_note_duration_s: number | null;
  created_at: Date;
  updated_at: Date | null;
  created_by_admin_id: string | null;
  created_by_admin_name: string | null;
  total_labour_cost_paise: string;
  worker_count: string;
  photo_count: string;
}

interface WorkerRow {
  id: string;
  worker_id: string | null;
  name: string;
  role: string | null;
  hours_worked: string;
  wage_rate_paise: number;
  payment_status: WorkerPaymentStatus;
}

interface PhotoRow {
  id: string;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  created_at: Date;
}

function toCategory(row: CategoryRow): DiaryCategoryResponse {
  return {
    key: row.key,
    name: row.name,
    nameTa: row.name_ta,
    iconKey: row.icon_key,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    appliesTo: row.applies_to,
  };
}

function toSubActivity(row: SubActivityRow): DiarySubActivityResponse {
  return {
    key: row.key,
    categoryKey: row.category_key,
    name: row.name,
    nameTa: row.name_ta,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

function toWorker(row: WorkerRow): DiaryWorkerResponse {
  return {
    id: row.id,
    workerId: row.worker_id,
    name: row.name,
    role: row.role,
    // NUMERIC arrives as a string; hours are a quantity, not money, so a JS
    // number is the right wire type.
    hoursWorked: Number(row.hours_worked),
    wageRatePaise: row.wage_rate_paise,
    paymentStatus: row.payment_status,
  };
}

function toPhoto(row: PhotoRow): DiaryPhotoResponse {
  return {
    id: row.id,
    storageKey: row.storage_key,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at.toISOString(),
  };
}

function toSummary(row: EntryRow): DiaryEntrySummaryResponse {
  return {
    id: row.id,
    plotId: row.plot_id,
    plotName: row.plot_name,
    farmCropId: row.farm_crop_id,
    cropName: row.crop_name,
    // BR-271: the entry's own kind (no crop = FARM), never its category's current applies_to —
    // an admin may re-scope a category, and entries filed before keep what they are.
    appliesTo: row.farm_crop_id === null ? 'FARM' : 'CROP',
    categoryKey: row.category_key,
    subActivityKey: row.sub_activity_key,
    minutes: row.minutes,
    notes: row.notes,
    activityOn: row.activity_on,
    activityTime: row.activity_time,
    loggedAt: row.logged_at.toISOString(),
    totalLabourCostPaise: Number(row.total_labour_cost_paise),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at === null ? null : row.updated_at.toISOString(),
    createdByAdminId: row.created_by_admin_id,
    createdByAdminName: row.created_by_admin_name,
    addedOnBehalf: row.created_by_admin_id !== null,
    voiceNoteDurationS: row.voice_note_upload_id !== null ? row.voice_note_duration_s : null,
    workerCount: Number(row.worker_count),
    photoCount: Number(row.photo_count),
  };
}

/**
 * Labour cost is computed here at read time, never stored (BR-44). hours are
 * NUMERIC and may be fractional (1.5 h x 333 paise = 499.5), so the sum is
 * ROUNDed to whole paise — Postgres ROUND on numeric is half-away-from-zero —
 * and cast to bigint so no float ever touches it.
 */
const ENTRY_SELECT = `
  SELECT e.id, e.plot_id, e.farm_crop_id, e.category_key, e.sub_activity_key,
         -- BR-271: names by scalar subquery so a NULL plot / crop (FARM entry) yields NULL, never
         -- drops the row. No deleted_at filter: a historic entry keeps naming its plot and crop.
         (SELECT pl.name FROM plots pl WHERE pl.id = e.plot_id) AS plot_name,
         (SELECT cm.name FROM farm_crops fc JOIN crop_master cm ON cm.id = fc.crop_id
           WHERE fc.id = e.farm_crop_id) AS crop_name,
         e.activity_fields, e.minutes, e.notes, e.activity_on::text AS activity_on,
         to_char(e.activity_time, 'HH24:MI') AS activity_time,
         e.logged_at,
         to_char(e.logged_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS logged_at_cursor,
         e.voice_note_upload_id, e.voice_note_key, e.voice_note_duration_s, e.created_at, e.updated_at,
         e.created_by_admin_id,
         (SELECT u.full_name FROM users u WHERE u.id = e.created_by_admin_id) AS created_by_admin_name,
         COALESCE((SELECT ROUND(SUM(w.hours_worked * w.wage_rate_paise))::bigint
                     FROM diary_entry_workers w
                    WHERE w.diary_entry_id = e.id), 0)::text AS total_labour_cost_paise,
         (SELECT count(*) FROM diary_entry_workers w WHERE w.diary_entry_id = e.id)::text AS worker_count,
         (SELECT count(*) FROM diary_entry_photos p WHERE p.diary_entry_id = e.id)::text AS photo_count
    FROM diary_entries e
`;

const CATEGORY_COLUMNS = 'key, name, name_ta, icon_key, sort_order, is_active, applies_to';
const SUB_ACTIVITY_COLUMNS = 'key, category_key, name, name_ta, sort_order, is_active';

/**
 * Builds `SET col = $n, ...` from a patch. Column names come from the fixed
 * map below, never from the client; values are always positional params.
 */
function buildSet(
  patch: Record<string, unknown>,
  columns: Record<string, { column: string; cast?: string }>,
  startIndex: number,
): { sql: string; params: unknown[] } {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [field, spec] of Object.entries(columns)) {
    if (!(field in patch) || patch[field] === undefined) continue;
    params.push(patch[field]);
    sets.push(`${spec.column} = $${startIndex + params.length - 1}${spec.cast ?? ''}`);
  }
  return { sql: sets.join(', '), params };
}

const ENTRY_PATCH_COLUMNS: Record<string, { column: string; cast?: string }> = {
  categoryKey: { column: 'category_key' },
  subActivityKey: { column: 'sub_activity_key' },
  activityFields: { column: 'activity_fields', cast: '::jsonb' },
  minutes: { column: 'minutes' },
  notes: { column: 'notes' },
  activityOn: { column: 'activity_on', cast: '::date' },
  activityTime: { column: 'activity_time', cast: '::time' },
  voiceNoteUploadId: { column: 'voice_note_upload_id' },
  voiceNoteKey: { column: 'voice_note_key' },
  voiceNoteDurationS: { column: 'voice_note_duration_s' },
};

const CATEGORY_PATCH_COLUMNS: Record<string, { column: string; cast?: string }> = {
  name: { column: 'name' },
  nameTa: { column: 'name_ta' },
  iconKey: { column: 'icon_key' },
  sortOrder: { column: 'sort_order' },
  isActive: { column: 'is_active' },
  appliesTo: { column: 'applies_to' },
};

const SUB_ACTIVITY_PATCH_COLUMNS: Record<string, { column: string; cast?: string }> = {
  name: { column: 'name' },
  nameTa: { column: 'name_ta' },
  sortOrder: { column: 'sort_order' },
  isActive: { column: 'is_active' },
};

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export const farmDiaryRepo: FarmDiaryRepo = {
  async listActiveTaxonomy(db) {
    const categories = await db.query<CategoryRow>(
      `SELECT ${CATEGORY_COLUMNS}
         FROM diary_activity_categories
        WHERE is_active = true
        ORDER BY sort_order, key`,
    );
    const subs = await db.query<SubActivityRow>(
      `SELECT s.key, s.category_key, s.name, s.name_ta, s.sort_order, s.is_active
         FROM diary_sub_activities s
         JOIN diary_activity_categories c ON c.key = s.category_key
        WHERE s.is_active = true AND c.is_active = true
        ORDER BY s.sort_order, s.key`,
    );
    return {
      categories: categories.rows.map(toCategory),
      subActivities: subs.rows.map(toSubActivity),
    };
  },

  async listAllTaxonomy(db) {
    const categories = await db.query<CategoryRow>(
      `SELECT ${CATEGORY_COLUMNS}
         FROM diary_activity_categories
        ORDER BY sort_order, key`,
    );
    const subs = await db.query<SubActivityRow>(
      `SELECT ${SUB_ACTIVITY_COLUMNS}
         FROM diary_sub_activities
        ORDER BY sort_order, key`,
    );
    return {
      categories: categories.rows.map(toCategory),
      subActivities: subs.rows.map(toSubActivity),
    };
  },

  async findActiveSubActivityScope(db, categoryKey, subActivityKey) {
    const result = await db.query<{ applies_to: DiaryAppliesTo }>(
      `SELECT c.applies_to
         FROM diary_sub_activities s
         JOIN diary_activity_categories c ON c.key = s.category_key
        WHERE s.key = $2 AND s.category_key = $1
          AND s.is_active = true AND c.is_active = true
        LIMIT 1`,
      [categoryKey, subActivityKey],
    );
    return result.rows[0]?.applies_to ?? null;
  },

  async findLinkableWorkerIds(db, farmerId, workerIds) {
    if (workerIds.length === 0) return [];
    // Same ownership path the workforce module uses (workers.farm_id -> farms.farmer_id,
    // workforce.repo#findOwnedFarmId + findWorker): any of the farmer's farms, since a farmer is
    // one operation that may hold several farms rows.
    const result = await db.query<{ id: string }>(
      `SELECT w.id
         FROM workers w
         JOIN farms f ON f.id = w.farm_id
        WHERE w.id = ANY($1::uuid[])
          AND f.farmer_id = $2
          AND w.deleted_at IS NULL
          AND f.deleted_at IS NULL`,
      [[...workerIds], farmerId],
    );
    return result.rows.map((r) => r.id);
  },

  async isPlotOwnedByFarmer(db, plotId, farmerId) {
    const result = await db.query<{ ok: boolean }>(
      `SELECT true AS ok
         FROM plots p
         JOIN farms f ON f.id = p.farm_id
        WHERE p.id = $1 AND f.farmer_id = $2
          AND p.deleted_at IS NULL AND f.deleted_at IS NULL
        LIMIT 1`,
      [plotId, farmerId],
    );
    return result.rows.length > 0;
  },

  async findGrowingCropOnPlot(db, plotId, farmCropId) {
    const params: unknown[] = [plotId];
    let cropFilter = '';
    if (farmCropId !== undefined) {
      params.push(farmCropId);
      cropFilter = 'AND fc.id = $2';
    }
    const result = await db.query<{ id: string }>(
      `SELECT fc.id
         FROM farm_crops fc
        WHERE fc.plot_id = $1 AND fc.status = 'GROWING' AND fc.deleted_at IS NULL
              ${cropFilter}
        ORDER BY fc.planted_on DESC NULLS LAST, fc.created_at DESC
        LIMIT 1`,
      params,
    );
    return result.rows[0]?.id ?? null;
  },

  async getVoiceNoteMaxSeconds(db) {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'diary.voice_note_max_seconds' LIMIT 1`,
    );
    const val = res.rows[0]?.value;
    const parsed =
      typeof val === 'number' ? val : typeof val === 'string' && val.trim() !== '' ? Number(val) : NaN;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_VOICE_NOTE_MAX_SECONDS;
  },

  async isVoiceNoteUploadAttached(db, uploadId, excludeEntryId) {
    const params: unknown[] = [uploadId];
    let excludeSql = '';
    if (excludeEntryId !== undefined) {
      params.push(excludeEntryId);
      excludeSql = `AND id <> $2`;
    }
    const res = await db.query(
      `SELECT 1 FROM diary_entries WHERE voice_note_upload_id = $1 ${excludeSql} LIMIT 1`,
      params,
    );
    return (res.rowCount ?? 0) > 0;
  },

  async createEntry(db, data) {
    const result = await db.query<{ id: string }>(
      `INSERT INTO diary_entries (
         farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key,
         activity_fields, minutes, notes, activity_on, activity_time,
         voice_note_upload_id, voice_note_key, voice_note_duration_s, created_by_admin_id
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, COALESCE($9::date, current_date), $10::time, $11, $12, $13, $14)
       RETURNING id`,
      [
        data.farmerId,
        data.plotId,
        data.farmCropId,
        data.categoryKey,
        data.subActivityKey,
        JSON.stringify(data.activityFields),
        data.minutes,
        data.notes,
        data.activityOn,
        data.activityTime ?? null,
        data.voiceNoteUploadId,
        data.voiceNoteKey,
        data.voiceNoteDurationS,
        data.createdByAdminId ?? null,
      ],
    );
    return result.rows[0]!.id;
  },

  async replaceWorkers(db, entryId, workers) {
    await db.query(`DELETE FROM diary_entry_workers WHERE diary_entry_id = $1`, [entryId]);
    for (const worker of workers) {
      await db.query(
        `INSERT INTO diary_entry_workers (diary_entry_id, worker_id, name, role, hours_worked, wage_rate_paise, payment_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [entryId, worker.workerId, worker.name, worker.role, worker.hoursWorked, worker.wageRatePaise, worker.paymentStatus],
      );
    }
  },

  async findEntry(db, farmerId, entryId) {
    const result = await db.query<EntryRow>(
      `${ENTRY_SELECT}
        WHERE e.id = $1 AND e.farmer_id = $2 AND e.deleted_at IS NULL
        LIMIT 1`,
      [entryId, farmerId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;

    const workers = await db.query<WorkerRow>(
      `SELECT id, worker_id, name, role, hours_worked::text AS hours_worked, wage_rate_paise, payment_status
         FROM diary_entry_workers
        WHERE diary_entry_id = $1
        ORDER BY created_at, id`,
      [entryId],
    );
    const photos = await db.query<PhotoRow>(
      `SELECT id, storage_key, mime_type, size_bytes, created_at
         FROM diary_entry_photos
        WHERE diary_entry_id = $1
        ORDER BY created_at, id`,
      [entryId],
    );

    const summary = toSummary(row);
    return {
      id: summary.id,
      plotId: summary.plotId,
      plotName: summary.plotName,
      farmCropId: summary.farmCropId,
      cropName: summary.cropName,
      appliesTo: summary.appliesTo,
      categoryKey: summary.categoryKey,
      subActivityKey: summary.subActivityKey,
      minutes: summary.minutes,
      notes: summary.notes,
      activityOn: summary.activityOn,
      activityTime: summary.activityTime,
      loggedAt: summary.loggedAt,
      totalLabourCostPaise: summary.totalLabourCostPaise,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      createdByAdminId: summary.createdByAdminId,
      createdByAdminName: summary.createdByAdminName,
      addedOnBehalf: summary.addedOnBehalf,
      activityFields: row.activity_fields,
      // V8: legacy rows that only have a raw key without voice_note_upload_id are treated as no note.
      voiceNoteUploadId: row.voice_note_upload_id,
      voiceNoteKey: row.voice_note_upload_id !== null ? row.voice_note_key : null,
      voiceNoteDurationS: row.voice_note_upload_id !== null ? row.voice_note_duration_s : null,
      workers: workers.rows.map(toWorker),
      photos: photos.rows.map(toPhoto),
    };
  },

  async listEntries(db, args) {
    // farmer_id is ALWAYS the first condition (BR-40); every other filter only
    // narrows within the caller's own rows.
    const params: unknown[] = [args.farmerId];
    const conditions: string[] = ['e.farmer_id = $1', 'e.deleted_at IS NULL'];

    if (args.date !== undefined) {
      params.push(args.date);
      conditions.push(`e.activity_on = $${params.length}::date`);
    }
    if (args.monthStart !== undefined) {
      params.push(args.monthStart);
      const i = params.length;
      conditions.push(`e.activity_on >= $${i}::date AND e.activity_on < ($${i}::date + interval '1 month')`);
    }
    if (args.plotId !== undefined) {
      params.push(args.plotId);
      conditions.push(`e.plot_id = $${params.length}`);
    }
    if (args.categoryKey !== undefined) {
      params.push(args.categoryKey);
      conditions.push(`e.category_key = $${params.length}`);
    }
    if (args.farmCropId !== undefined) {
      // BR-271: equality never matches a NULL crop, so a per-crop list never shows a FARM entry.
      params.push(args.farmCropId);
      conditions.push(`e.farm_crop_id = $${params.length}`);
    }
    if (args.appliesTo !== undefined) {
      conditions.push(args.appliesTo === 'FARM' ? 'e.farm_crop_id IS NULL' : 'e.farm_crop_id IS NOT NULL');
    }
    if (args.addedOnBehalf !== undefined) {
      conditions.push(args.addedOnBehalf ? 'e.created_by_admin_id IS NOT NULL' : 'e.created_by_admin_id IS NULL');
    }
    if (args.cursor !== undefined) {
      params.push(args.cursor.activityOn, args.cursor.loggedAt, args.cursor.id);
      const n = params.length;
      conditions.push(
        `(e.activity_on, e.logged_at, e.id) < ($${n - 2}::date, $${n - 1}::timestamptz, $${n}::uuid)`,
      );
    }

    params.push(args.limit + 1);
    const result = await db.query<EntryRow>(
      `${ENTRY_SELECT}
        WHERE ${conditions.join(' AND ')}
        ORDER BY e.activity_on DESC, e.logged_at DESC, e.id DESC
        LIMIT $${params.length}`,
      params,
    );

    const hasMore = result.rows.length > args.limit;
    const rows = hasMore ? result.rows.slice(0, args.limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(toSummary),
      next:
        hasMore && last !== undefined
          ? { activityOn: last.activity_on, loggedAt: last.logged_at_cursor, id: last.id }
          : null,
    };
  },

  async calendarDays(db, farmerId, monthStart) {
    const result = await db.query<{ day: string; entry_count: string }>(
      `SELECT e.activity_on::text AS day, count(*)::text AS entry_count
         FROM diary_entries e
        WHERE e.farmer_id = $1 AND e.deleted_at IS NULL
          AND e.activity_on >= $2::date AND e.activity_on < ($2::date + interval '1 month')
        GROUP BY e.activity_on
        ORDER BY e.activity_on`,
      [farmerId, monthStart],
    );
    return result.rows.map((row) => ({ date: row.day, entryCount: Number(row.entry_count) }));
  },

  async updateEntry(db, farmerId, entryId, patch) {
    const normalised: Record<string, unknown> = { ...patch };
    if (patch.activityFields !== undefined) normalised['activityFields'] = JSON.stringify(patch.activityFields);

    const set = buildSet(normalised, ENTRY_PATCH_COLUMNS, 3);
    // Even a workers-only PATCH touches the row, so updated_at moves and the
    // ownership check below is the same single statement either way.
    const setSql = set.sql.length > 0 ? `${set.sql}, updated_at = now()` : 'updated_at = now()';
    const result = await db.query(
      `UPDATE diary_entries
          SET ${setSql}
        WHERE id = $1 AND farmer_id = $2 AND deleted_at IS NULL`,
      [entryId, farmerId, ...set.params],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async softDeleteEntry(db, farmerId, entryId) {
    const result = await db.query(
      `UPDATE diary_entries
          SET deleted_at = now(), updated_at = now()
        WHERE id = $1 AND farmer_id = $2 AND deleted_at IS NULL`,
      [entryId, farmerId],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async addPhoto(db, entryId, photo) {
    const result = await db.query<PhotoRow>(
      `INSERT INTO diary_entry_photos (diary_entry_id, storage_key, mime_type, size_bytes)
       VALUES ($1, $2, $3, $4)
       RETURNING id, storage_key, mime_type, size_bytes, created_at`,
      [entryId, photo.storageKey, photo.mimeType, photo.sizeBytes],
    );
    return toPhoto(result.rows[0]!);
  },

  async deletePhoto(db, farmerId, entryId, photoId) {
    // diary_entry_photos has no deleted_at (it is an attachment list, not a
    // ledger), so removing a photo is a real DELETE — scoped through the
    // parent entry's owner so a foreign photo id matches nothing.
    const result = await db.query(
      `DELETE FROM diary_entry_photos p
        USING diary_entries e
        WHERE p.id = $1 AND p.diary_entry_id = $2
          AND e.id = p.diary_entry_id AND e.farmer_id = $3 AND e.deleted_at IS NULL`,
      [photoId, entryId, farmerId],
    );
    return (result.rowCount ?? 0) > 0;
  },

  async findCategory(db, key) {
    const result = await db.query<CategoryRow>(
      `SELECT ${CATEGORY_COLUMNS} FROM diary_activity_categories WHERE key = $1`,
      [key],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCategory(row);
  },

  async createCategory(db, data) {
    const result = await db.query<CategoryRow>(
      `INSERT INTO diary_activity_categories (key, name, name_ta, icon_key, sort_order, applies_to)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6::text, 'CROP'))
       RETURNING ${CATEGORY_COLUMNS}`,
      [data.key, data.name, data.nameTa ?? null, data.iconKey ?? null, data.sortOrder, data.appliesTo ?? null],
    );
    return toCategory(result.rows[0]!);
  },

  async updateCategory(db, key, patch) {
    const set = buildSet({ ...patch }, CATEGORY_PATCH_COLUMNS, 2);
    if (set.sql.length === 0) return farmDiaryRepo.findCategory(db, key);
    const result = await db.query<CategoryRow>(
      `UPDATE diary_activity_categories SET ${set.sql} WHERE key = $1 RETURNING ${CATEGORY_COLUMNS}`,
      [key, ...set.params],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCategory(row);
  },

  async findSubActivity(db, key) {
    const result = await db.query<SubActivityRow>(
      `SELECT ${SUB_ACTIVITY_COLUMNS} FROM diary_sub_activities WHERE key = $1`,
      [key],
    );
    const row = result.rows[0];
    return row === undefined ? null : toSubActivity(row);
  },

  async createSubActivity(db, categoryKey, data) {
    const result = await db.query<SubActivityRow>(
      `INSERT INTO diary_sub_activities (key, category_key, name, name_ta, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${SUB_ACTIVITY_COLUMNS}`,
      [data.key, categoryKey, data.name, data.nameTa ?? null, data.sortOrder],
    );
    return toSubActivity(result.rows[0]!);
  },

  async updateSubActivity(db, key, patch) {
    const set = buildSet({ ...patch }, SUB_ACTIVITY_PATCH_COLUMNS, 2);
    if (set.sql.length === 0) return farmDiaryRepo.findSubActivity(db, key);
    const result = await db.query<SubActivityRow>(
      `UPDATE diary_sub_activities SET ${set.sql} WHERE key = $1 RETURNING ${SUB_ACTIVITY_COLUMNS}`,
      [key, ...set.params],
    );
    const row = result.rows[0];
    return row === undefined ? null : toSubActivity(row);
  },

  async listCategoriesWithCounts(db) {
    const itemsResult = await db.query<CategoryRow & { subActivityCount: number }>(
      `SELECT c.key, c.name, c.name_ta, c.icon_key, c.sort_order, c.is_active, c.applies_to,
              COUNT(s.key)::int AS "subActivityCount"
         FROM diary_activity_categories c
         LEFT JOIN diary_sub_activities s ON s.category_key = c.key
        GROUP BY c.key, c.name, c.name_ta, c.icon_key, c.sort_order, c.is_active, c.applies_to
        ORDER BY c.sort_order ASC, c.key ASC`,
    );

    const countsResult = await db.query<{
      totalActivityTypes: number;
      activeCategories: number;
      retiredActivities: number;
      totalSubActivities: number;
    }>(
      `SELECT
         COUNT(*)::int AS "totalActivityTypes",
         COUNT(*) FILTER (WHERE is_active)::int AS "activeCategories",
         COUNT(*) FILTER (WHERE NOT is_active)::int AS "retiredActivities",
         (SELECT COUNT(*)::int FROM diary_sub_activities)::int AS "totalSubActivities"
       FROM diary_activity_categories`,
    );

    const counts = countsResult.rows[0] ?? {
      totalActivityTypes: 0,
      activeCategories: 0,
      retiredActivities: 0,
      totalSubActivities: 0,
    };

    const items = itemsResult.rows.map((r) => ({
      key: r.key,
      name: r.name,
      nameTa: r.name_ta,
      iconKey: r.icon_key,
      sortOrder: Number(r.sort_order),
      isActive: Boolean(r.is_active),
      appliesTo: r.applies_to,
      subActivityCount: Number(r.subActivityCount),
    }));

    return {
      items,
      totalActivityTypes: counts.totalActivityTypes,
      activeCategories: counts.activeCategories,
      totalSubActivities: counts.totalSubActivities,
      retiredActivities: counts.retiredActivities,
      counts,
    };
  },

  async findVisibleFarmerId(db, farmerScope, farmerId) {
    const res = await db.query<{ id: string }>(
      `SELECT f.id
         FROM farmers f
         JOIN users u ON u.id = f.user_id AND u.deleted_at IS NULL
         LEFT JOIN zones z ON z.id = f.zone_id
        WHERE (${farmerScope.sql}) AND f.id = $${farmerScope.nextIndex} AND f.deleted_at IS NULL`,
      [...farmerScope.params, farmerId],
    );
    return res.rows[0]?.id ?? null;
  },

  async cropIdsBySubActivity(db, subActivityKeys) {
    const out = new Map<string, string[]>();
    if (subActivityKeys.length === 0) return out;
    const result = await db.query<{ sub_activity_key: string; crop_master_id: string }>(
      `SELECT sub_activity_key, crop_master_id
         FROM diary_sub_activity_crops
        WHERE sub_activity_key = ANY($1::text[])
        ORDER BY sub_activity_key, crop_master_id`,
      [subActivityKeys],
    );
    for (const row of result.rows) {
      const bucket = out.get(row.sub_activity_key);
      if (bucket === undefined) out.set(row.sub_activity_key, [row.crop_master_id]);
      else bucket.push(row.crop_master_id);
    }
    return out;
  },

  async insertSubActivityCrops(db, subActivityKey, cropIds) {
    if (cropIds.length === 0) return;
    await db.query(
      `INSERT INTO diary_sub_activity_crops (sub_activity_key, crop_master_id)
       SELECT $1, unnest($2::uuid[])`,
      [subActivityKey, cropIds],
    );
  },

  async replaceSubActivityCrops(db, subActivityKey, cropIds) {
    await db.query(
      `DELETE FROM diary_sub_activity_crops
        WHERE sub_activity_key = $1 AND NOT (crop_master_id = ANY($2::uuid[]))`,
      [subActivityKey, cropIds],
    );
    await db.query(
      `INSERT INTO diary_sub_activity_crops (sub_activity_key, crop_master_id)
       SELECT $1, unnest($2::uuid[])
       ON CONFLICT DO NOTHING`,
      [subActivityKey, cropIds],
    );
  },

  async findLiveCropIds(db, cropIds) {
    if (cropIds.length === 0) return [];
    const result = await db.query<{ id: string }>(
      `SELECT id FROM crop_master WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [cropIds],
    );
    return result.rows.map((row) => row.id);
  },

  async isSubActivityAllowedForFarmCrop(db, subActivityKey, farmCropId) {
    const result = await db.query<{ ok: boolean }>(
      `SELECT NOT EXISTS (SELECT 1 FROM diary_sub_activity_crops l WHERE l.sub_activity_key = $1)
              OR EXISTS (SELECT 1
                           FROM diary_sub_activity_crops l
                           JOIN farm_crops fc ON fc.crop_id = l.crop_master_id
                          WHERE l.sub_activity_key = $1 AND fc.id = $2) AS ok`,
      [subActivityKey, farmCropId],
    );
    return result.rows[0]?.ok === true;
  },
};
