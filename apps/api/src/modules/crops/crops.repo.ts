/**
 * crops.repo.ts is the ONLY place that writes SQL for the crops module.
 *
 *  - Every function takes an `Executor` first so the service can compose
 *    calls inside one transaction.
 *  - `findFarmCrop`/`updateFarmCrop` are addressed by `farmCropId` alone (no
 *    `plotId` in the URL for those routes), so ownership is derived in the
 *    query itself via `farm_crops -> plots -> farms.farmer_id` — a row owned
 *    by a different farmer is indistinguishable from a row that does not
 *    exist, exactly as farm-diary.repo.ts does for diary entries.
 *  - `deleted_at IS NULL` is on every farm_crops read (the table already has
 *    the column; a crop is retired by moving it to status FAILED, not by
 *    soft-deleting it — see crops.service.ts).
 *  - Rows are mapped to the wire shape here; snake_case never leaves this file.
 *
 * Schema: db/migrations/0004_produce_pricing_marketing.sql (farm_crops,
 * crop_master) plus db/migrations/0023_crops_extra_fields.sql (seed/grade
 * columns, BR-46's partial unique index).
 */
import type { Executor } from '../../db/pool.js';
import {
  normaliseSupportedGrades,
  type CreateCropMasterBody,
  type CreateFarmCropBody,
  type CropAttributeKind,
  type CropMasterResponse,
  type FarmCropResponse,
  type FarmCropStatus,
  type PlotRotationHistoryResponse,
  type SupportedGrade,
} from './crops.schema.js';

// ---------------------------------------------------------------------------
// BR-257 — admin crop-master extras and the crop's own milestone template
// ---------------------------------------------------------------------------

/**
 * BR-263: a crop_master row as the repo returns it. The response's `imageUrl` is a signed URL the
 * SERVICE mints from `imageKey` (cropImage.ts); the repo never signs and never sees a URL. Optional
 * so a fake that knows nothing of images reads as "no image".
 *
 * BR-265: `supportedGrades` is optional here for the same reason (a fake that predates it reads as
 * "none"); the service always answers it (`[]` when absent).
 */
export type CropMasterRecord = Omit<CropMasterResponse, 'imageUrl' | 'supportedGrades'> & {
  imageKey?: string | null | undefined;
  supportedGrades?: SupportedGrade[] | undefined;
};

/**
 * BR-263: a farm_crops row as the repo returns it, with its crop type's `crop_master.image_key`
 * joined in the same query (no per-row lookup). The response's `cropImageUrl` is a signed URL the
 * SERVICE mints from `cropImageKey`; the repo never signs. Optional, like CropMasterRecord's
 * `imageKey`, so a fake that knows nothing of images reads as "no image".
 */
export type FarmCropRecord = Omit<FarmCropResponse, 'cropImageUrl' | 'categorySlug' | 'categoryName'> & {
  cropImageKey?: string | null | undefined;
  /** BR-263 item 10: the crop type's category, joined in the same query; optional like cropImageKey. */
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
};

/**
 * BR-263 item 10: a crop_master row as the FARMER picker reads it, with its category's slug and
 * name joined in the same query. Optional so a fake that knows nothing of categories reads as null.
 */
export type FarmerCropMasterRecord = CropMasterRecord & {
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
  /**
   * BR-290 item 1: derived from the crop's growth pattern (`crop_growth_patterns.is_perennial`),
   * false when it has none. Optional so a fake that knows nothing of it reads as false.
   */
  isPerennial?: boolean | undefined;
};

/** BR-266: one option value, from the seeded reference table or from a saved crop row. */
export interface CropAttributeOptionRow {
  kind: CropAttributeKind;
  value: string;
  /** True for a `crop_attribute_options` row: its casing wins over a crop row's (BR-266). */
  fromSeed: boolean;
}

/** A crop_master row as the admin endpoints see it, before the growth stages are attached. */
export type CropMasterAdminBase = CropMasterRecord & {
  family: string | null;
  classification: string | null;
  variety: string | null;
  suitableZones: string[] | null;
  suitableSoils: string[] | null;
  notes: string | null;
  /**
   * BR-264: the growth pattern the admin last picked (display only). Optional so a fake that
   * predates BR-264 reads as "none"; the service always answers it (null when absent).
   */
  growthPatternKey?: string | null | undefined;
};

/** One `crop_milestone_templates` row to write for a crop (the service computes every value). */
export interface TemplateStageRow {
  stageCode: string;
  stageName: string;
  /**
   * BR-264: the Tamil stage name. Absent on BR-257's legacy rows (written as NULL), so those rows
   * are exactly what they were before BR-264.
   */
  stageNameTa?: string | null | undefined;
  sequenceOrder: number;
  expectedDaysAfterPlanting: number;
}

/** BR-264: one growth pattern (reference data that pre-fills the admin crop form), with its stages in order. */
export interface CropGrowthPatternRecord {
  key: string;
  name: string;
  nameTa: string | null;
  sortOrder: number;
  stages: Array<{ name: string; nameTa: string | null; sortOrder: number }>;
}

/** A crop's own template row as read back (never a universal one: those have no crop). */
export interface OwnTemplateRow extends TemplateStageRow {
  cropMasterId: string;
}

// ---------------------------------------------------------------------------
// Domain inputs / results
// ---------------------------------------------------------------------------

export interface CreateFarmCropData extends CreateFarmCropBody {
  plotId: string;
  createdByAdminId?: string | null | undefined;
}

/** Only the keys present are written; `null` clears a nullable column. */
export interface UpdateFarmCropPatch {
  status?: FarmCropStatus | undefined;
  plantedOn?: string | null | undefined;
  expectedHarvestOn?: string | null | undefined;
  actualHarvestOn?: string | null | undefined;
  expectedYieldKg?: number | null | undefined;
  actualYieldKg?: number | null | undefined;
  seedVariety?: string | null | undefined;
  seedCompany?: string | null | undefined;
  seedQuantity?: number | null | undefined;
  seedQuantityUnit?: string | null | undefined;
  seedCostPaise?: number | null | undefined;
  expectedGrade?: string | null | undefined;
  notes?: string | null | undefined;
}

export interface ListFarmCropsArgs {
  plotId: string;
  status?: FarmCropStatus | undefined;
  addedOnBehalf?: boolean | undefined;
  cursor?: FarmCropCursor | undefined;
  limit: number;
}

/** Keyset position for the list: (created_at, id), both DESC. */
export interface FarmCropCursor {
  createdAt: string;
  id: string;
}

export interface ListFarmCropsResult {
  items: FarmCropRecord[];
  next: FarmCropCursor | null;
}

export interface CreateCropMasterData extends Omit<CreateCropMasterBody, 'growthStages' | 'imageUploadId' | 'slug'> {
  /** Always set by the time it reaches the repo: the client's, or the one the service derived (BR-257k). */
  slug: string;
  createdBy?: string | null | undefined;
  /** BR-263: the resolved storage key of the crop's image (never the upload id). */
  imageKey?: string | null | undefined;
}

export interface UpdateCropMasterPatch {
  name?: string | undefined;
  nameTa?: string | null | undefined;
  categoryId?: string | undefined;
  botanicalName?: string | null | undefined;
  seasonMonths?: number[] | null | undefined;
  shelfLifeDays?: number | null | undefined;
  iconKey?: string | null | undefined;
  isActive?: boolean | undefined;
  gradeSystem?: string | null | undefined;
  // BR-265: replaces the whole set (already de-duplicated and in canonical order).
  supportedGrades?: SupportedGrade[] | undefined;
  durationDays?: string | null | undefined;
  storageTemp?: string | null | undefined;
  description?: string | null | undefined;
  deactivationReason?: string | null | undefined;
  // BR-257 botanical / growing fields.
  family?: string | null | undefined;
  classification?: string | null | undefined;
  variety?: string | null | undefined;
  suitableZones?: string[] | null | undefined;
  suitableSoils?: string[] | null | undefined;
  notes?: string | null | undefined;
  // BR-263: the crop's image storage key; null removes it.
  imageKey?: string | null | undefined;
  // BR-264: the growth pattern last picked; null clears it.
  growthPatternKey?: string | null | undefined;
  // BR-181 display metadata.
  tasteNotes?: string | null | undefined;
  harvestSeason?: string | null | undefined;
  originRegion?: string | null | undefined;
  farmingType?: 'ORGANIC' | 'NATURAL' | 'CONVENTIONAL' | null | undefined;
  packSize?: number | null | undefined;
  packUnit?: 'KG' | 'G' | 'PIECE' | 'BUNCH' | 'DOZEN' | 'PACK' | null | undefined;
  compareAtPrice?: number | null | undefined;
  isComingSoon?: boolean | undefined;
  comingTomorrow?: boolean | undefined;
  isUnsalable?: boolean | undefined;
}

// ---------------------------------------------------------------------------
// Interface — the service depends on THIS, which is what lets the tests run
// against a plain in-memory fake.
// ---------------------------------------------------------------------------

export interface CropsRepo {
  /**
   * Ownership is derived server-side — plots -> farms.farmer_id — never from
   * a client-supplied farmer id (root CLAUDE.md §2.1).
   */
  isPlotOwnedByFarmer(db: Executor, plotId: string, farmerId: string): Promise<boolean>;

  createFarmCrop(db: Executor, data: CreateFarmCropData): Promise<string>;

  /** Full farm_crops row (with crop_master display fields), owned by farmerId and not soft-deleted; else null. */
  findFarmCrop(db: Executor, farmerId: string, farmCropId: string): Promise<FarmCropRecord | null>;

  listFarmCrops(db: Executor, args: ListFarmCropsArgs): Promise<ListFarmCropsResult>;

  /**
   * Returns false when no live row owned by farmerId matched. Throws the raw
   * pg error (23505) on a BR-46 violation — the service translates it into
   * `CROP_PLOT_ALREADY_GROWING`.
   *
   * `expectedStatus` (BR-254 only) adds `AND status = $expected`, so a status
   * another request changed since the caller read it is not overwritten: the
   * row does not match and false comes back. Omitted, the SQL is unchanged.
   */
  updateFarmCrop(
    db: Executor,
    farmerId: string,
    farmCropId: string,
    patch: UpdateFarmCropPatch,
    expectedStatus?: FarmCropStatus,
  ): Promise<boolean>;

  /** Most-recent-first planting history for a plot (BR-46's "one GROWING at a time" is what makes this a clean timeline). */
  getPlotRotationHistory(db: Executor, plotId: string): Promise<PlotRotationHistoryResponse['history']>;

  // --- Admin crop taxonomy ---
  /** The farmer crop picker's list; each row carries its category (BR-263 item 10). */
  listCropMaster(db: Executor, activeOnly: boolean): Promise<FarmerCropMasterRecord[]>;
  /** Any crop_master row (active or not) by id — used both for admin reads and the create-time existence check. */
  findCropMaster(db: Executor, id: string): Promise<CropMasterRecord | null>;
  findCropMasterBySlug(db: Executor, slug: string): Promise<CropMasterRecord | null>;
  /**
   * BR-257k: every slug equal to `base` or of the form `base-<something>`, soft-deleted crops
   * included (the unique constraint covers them), so the service can pick the next free suffix.
   */
  findTakenCropSlugs(db: Executor, base: string): Promise<string[]>;
  createCropMaster(db: Executor, data: CreateCropMasterData): Promise<CropMasterAdminBase>;
  updateCropMaster(db: Executor, id: string, patch: UpdateCropMasterPatch): Promise<CropMasterAdminBase | null>;

  // --- BR-257: admin-only shape and the crop's own growth stages ---
  /** Every crop, with the admin-only fields. The farmer list keeps using `listCropMaster`. */
  listCropMasterAdmin(db: Executor): Promise<CropMasterAdminBase[]>;
  findCropMasterAdmin(db: Executor, id: string): Promise<CropMasterAdminBase | null>;
  /** The own (crop-specific) template rows of these crops, in one query, ordered by stage order. */
  listOwnMilestoneTemplates(db: Executor, cropIds: string[]): Promise<OwnTemplateRow[]>;
  /**
   * Makes the crop's own template exactly `stages` (empty = none, so BR-57b falls back to the
   * universal one). Stages that stay keep their row (so farm milestones already pointing at them
   * are not touched); stages that go are deleted. Never writes farm_crop_milestones.
   */
  replaceOwnMilestoneTemplate(db: Executor, cropId: string, stages: TemplateStageRow[]): Promise<void>;
  /** Stamps `updated_at`: a template-only edit changes no crop_master column, but is still an edit. */
  touchCropMaster(db: Executor, id: string): Promise<void>;

  // --- BR-264: growth patterns (reference data) ---
  /** Every ACTIVE pattern in sort order, each with its stages in order: two queries, never one per pattern. */
  listGrowthPatterns(db: Executor): Promise<CropGrowthPatternRecord[]>;
  /** True when `key` is an existing, active pattern (the only kind a crop may be saved with). */
  isActiveGrowthPattern(db: Executor, key: string): Promise<boolean>;

  // --- BR-266: crop attribute options (reference data + values saved on crops) ---
  /**
   * Every option value of every kind, in ONE query: the seeded `crop_attribute_options` rows
   * first, then the non-blank botanical_name / family / classification / variety of every
   * non-deleted crop (oldest crop first), each trimmed. Not de-duplicated: the service merges.
   */
  listCropAttributeOptionRows(db: Executor): Promise<CropAttributeOptionRow[]>;
}

// ---------------------------------------------------------------------------
// Row types and mappers
// ---------------------------------------------------------------------------

interface CropMasterRow {
  id: string;
  code: string;
  slug: string;
  name: string;
  name_ta: string | null;
  category_id: string;
  botanical_name: string | null;
  default_unit: string;
  season_months: number[] | null;
  shelf_life_days: number | null;
  icon_key: string | null;
  is_active: boolean;
  grade_system: string | null;
  /** BR-265: selected as `supported_grades::text[]` (pg does not parse an enum array by itself). */
  supported_grades: string[];
  duration_days: string | null;
  storage_temp: string | null;
  description: string | null;
  deactivation_reason: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: Date;
  updated_at: Date | null;
  image_key: string | null;
}

/** BR-257: the same row plus the admin-only columns (selected only by CROP_MASTER_ADMIN_COLUMNS). */
/** BR-263 item 10: the farmer picker's row, with the category joined in (LEFT JOIN: null if missing). */
interface FarmerCropMasterRow extends CropMasterRow {
  category_slug: string | null;
  category_name: string | null;
  /** BR-290 item 1: COALESCE(pattern.is_perennial, false). */
  is_perennial: boolean;
}

interface CropMasterAdminRow extends CropMasterRow {
  family?: string | null;
  classification?: string | null;
  variety?: string | null;
  suitable_zones?: string[] | null;
  suitable_soils?: string[] | null;
  notes?: string | null;
  growth_pattern_key?: string | null;
}

interface FarmCropRow {
  id: string;
  plot_id: string;
  crop_master_id: string;
  crop_name: string;
  crop_name_ta: string | null;
  crop_icon_key: string | null;
  crop_image_key: string | null;
  category_slug: string | null;
  category_name: string | null;
  status: FarmCropStatus;
  planted_on: string | null;
  expected_harvest_on: string | null;
  actual_harvest_on: string | null;
  expected_yield_kg: string | null;
  actual_yield_kg: string | null;
  seed_variety: string | null;
  seed_company: string | null;
  seed_quantity: string | null;
  seed_quantity_unit: string | null;
  seed_cost_paise: number | null;
  expected_grade: string | null;
  notes: string | null;
  created_at: Date;
  created_at_cursor: string;
  updated_at: Date | null;
  created_by_admin_id: string | null;
  created_by_admin_name: string | null;
}

interface RotationRow {
  farm_crop_id: string;
  crop_name: string;
  crop_icon_key: string | null;
  planted_on: string | null;
  actual_harvest_on: string | null;
  status: FarmCropStatus;
}

function toCropMaster(row: CropMasterRow): CropMasterRecord {
  return {
    id: row.id,
    code: row.code,
    slug: row.slug,
    name: row.name,
    nameTa: row.name_ta,
    categoryId: row.category_id,
    botanicalName: row.botanical_name,
    defaultUnit: row.default_unit,
    seasonMonths: row.season_months,
    shelfLifeDays: row.shelf_life_days,
    iconKey: row.icon_key,
    isActive: row.is_active,
    gradeSystem: row.grade_system,
    // BR-265: canonical order and no repeats whatever was stored (e.g. written by hand).
    supportedGrades: normaliseSupportedGrades((row.supported_grades ?? []) as SupportedGrade[]),
    durationDays: row.duration_days,
    storageTemp: row.storage_temp,
    description: row.description,
    deactivationReason: row.deactivation_reason,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at === null ? null : row.updated_at.toISOString(),
    imageKey: row.image_key,
  };
}

function toCropMasterAdmin(row: CropMasterAdminRow): CropMasterAdminBase {
  return {
    ...toCropMaster(row),
    family: row.family ?? null,
    classification: row.classification ?? null,
    variety: row.variety ?? null,
    suitableZones: row.suitable_zones ?? null,
    suitableSoils: row.suitable_soils ?? null,
    notes: row.notes ?? null,
    growthPatternKey: row.growth_pattern_key ?? null,
  };
}

function toFarmCrop(row: FarmCropRow): FarmCropRecord {
  return {
    id: row.id,
    plotId: row.plot_id,
    cropMasterId: row.crop_master_id,
    cropName: row.crop_name,
    cropNameTa: row.crop_name_ta,
    cropIconKey: row.crop_icon_key,
    cropImageKey: row.crop_image_key,
    categorySlug: row.category_slug,
    categoryName: row.category_name,
    status: row.status,
    plantedOn: row.planted_on,
    expectedHarvestOn: row.expected_harvest_on,
    actualHarvestOn: row.actual_harvest_on,
    expectedYieldKg: row.expected_yield_kg === null ? null : Number(row.expected_yield_kg),
    actualYieldKg: row.actual_yield_kg === null ? null : Number(row.actual_yield_kg),
    seedVariety: row.seed_variety,
    seedCompany: row.seed_company,
    seedQuantity: row.seed_quantity === null ? null : Number(row.seed_quantity),
    seedQuantityUnit: row.seed_quantity_unit as FarmCropResponse['seedQuantityUnit'],
    seedCostPaise: row.seed_cost_paise,
    expectedGrade: row.expected_grade as FarmCropResponse['expectedGrade'],
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at === null ? null : row.updated_at.toISOString(),
    createdByAdminId: row.created_by_admin_id,
    createdByAdminName: row.created_by_admin_name,
    addedOnBehalf: row.created_by_admin_id !== null,
  };
}

/**
 * Allow-list of crop_master columns the API returns — `hsn_code` is deliberately absent.
 *
 * `created_by_name` is a correlated scalar subquery rather than a JOIN so the very same
 * column list serves SELECT and `INSERT/UPDATE ... RETURNING` (RETURNING cannot join). It
 * yields NULL when `created_by` is NULL or the user row is gone, so a seeded/legacy crop
 * never drops out of a list the way an INNER JOIN would drop it. Only `full_name` is read
 * from users — no mobile, email or status. `created_at` is NOT NULL; `updated_at` is NULL
 * until the first edit (stamped by the generic app_touch_updated_at trigger).
 */
const CROP_MASTER_COLUMNS =
  'id, code, slug, name, name_ta, category_id, botanical_name, default_unit, season_months, shelf_life_days, icon_key, is_active, grade_system, ' +
  'supported_grades::text[] AS supported_grades, duration_days, storage_temp, description, deactivation_reason, created_by, ' +
  '(SELECT u.full_name FROM users u WHERE u.id = crop_master.created_by) AS created_by_name, created_at, updated_at, image_key';

/**
 * BR-257: the admin endpoints' column list. Kept apart from CROP_MASTER_COLUMNS (which the farmer
 * list and every other module read) so the new fields cannot reach a farmer response.
 */
const CROP_MASTER_ADMIN_COLUMNS = `${CROP_MASTER_COLUMNS}, family, classification, variety, suitable_zones, suitable_soils, notes, growth_pattern_key`;

/**
 * Joined to crop_master for the display fields the mobile crop screens
 * render (cropName/cropNameTa/cropIconKey, and BR-263's image_key, which the
 * service signs into cropImageUrl) — never crop_master.hsn_code or a bare
 * category_id (crops.schema.ts's allow-list doctrine, same as BR-16's catalog
 * serializer). BR-263 item 10: the crop type's category slug and name come from a LEFT JOIN in
 * this same query (no per-row lookup; a missing category reads as null, the crop is kept).
 */
const FARM_CROP_SELECT = `
  SELECT fc.id, fc.plot_id, fc.crop_id AS crop_master_id,
         cm.name AS crop_name, cm.name_ta AS crop_name_ta, cm.icon_key AS crop_icon_key,
         cm.image_key AS crop_image_key,
         cat.slug AS category_slug, cat.name AS category_name,
         fc.status,
         fc.planted_on::text AS planted_on,
         fc.expected_harvest_on::text AS expected_harvest_on,
         fc.actual_harvest_on::text AS actual_harvest_on,
         fc.expected_yield_kg, fc.actual_yield_kg,
         fc.seed_variety, fc.seed_company, fc.seed_quantity, fc.seed_quantity_unit, fc.seed_cost_paise,
         fc.expected_grade, fc.notes, fc.created_at,
         to_char(fc.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_cursor,
         fc.updated_at,
         fc.created_by_admin_id,
         (SELECT u.full_name FROM users u WHERE u.id = fc.created_by_admin_id) AS created_by_admin_name
    FROM farm_crops fc
    JOIN crop_master cm ON cm.id = fc.crop_id
    LEFT JOIN categories cat ON cat.id = cm.category_id
`;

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

const FARM_CROP_PATCH_COLUMNS: Record<string, { column: string; cast?: string }> = {
  status: { column: 'status' },
  plantedOn: { column: 'planted_on', cast: '::date' },
  expectedHarvestOn: { column: 'expected_harvest_on', cast: '::date' },
  actualHarvestOn: { column: 'actual_harvest_on', cast: '::date' },
  expectedYieldKg: { column: 'expected_yield_kg' },
  actualYieldKg: { column: 'actual_yield_kg' },
  seedVariety: { column: 'seed_variety' },
  seedCompany: { column: 'seed_company' },
  seedQuantity: { column: 'seed_quantity' },
  seedQuantityUnit: { column: 'seed_quantity_unit' },
  seedCostPaise: { column: 'seed_cost_paise' },
  expectedGrade: { column: 'expected_grade' },
  notes: { column: 'notes' },
};

const CROP_MASTER_PATCH_COLUMNS: Record<string, { column: string; cast?: string }> = {
  name: { column: 'name' },
  nameTa: { column: 'name_ta' },
  categoryId: { column: 'category_id' },
  botanicalName: { column: 'botanical_name' },
  seasonMonths: { column: 'season_months', cast: '::smallint[]' },
  shelfLifeDays: { column: 'shelf_life_days' },
  iconKey: { column: 'icon_key' },
  isActive: { column: 'is_active' },
  gradeSystem: { column: 'grade_system' },
  supportedGrades: { column: 'supported_grades', cast: '::produce_grade[]' },
  durationDays: { column: 'duration_days' },
  storageTemp: { column: 'storage_temp' },
  description: { column: 'description' },
  deactivationReason: { column: 'deactivation_reason' },
  family: { column: 'family' },
  classification: { column: 'classification' },
  variety: { column: 'variety' },
  suitableZones: { column: 'suitable_zones', cast: '::text[]' },
  suitableSoils: { column: 'suitable_soils', cast: '::text[]' },
  notes: { column: 'notes' },
  imageKey: { column: 'image_key' },
  growthPatternKey: { column: 'growth_pattern_key' },
  tasteNotes: { column: 'taste_notes' },
  harvestSeason: { column: 'harvest_season' },
  originRegion: { column: 'origin_region' },
  farmingType: { column: 'farming_type' },
  packSize: { column: 'pack_size' },
  packUnit: { column: 'pack_unit' },
  compareAtPrice: { column: 'compare_at_price' },
  isComingSoon: { column: 'is_coming_soon' },
  comingTomorrow: { column: 'coming_tomorrow' },
  isUnsalable: { column: 'is_unsalable' },
};

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export const cropsRepo: CropsRepo = {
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

  async createFarmCrop(db, data) {
    const result = await db.query<{ id: string }>(
      `INSERT INTO farm_crops (
         plot_id, crop_id, planted_on, expected_harvest_on, expected_yield_kg,
         seed_variety, seed_company, seed_quantity, seed_quantity_unit, seed_cost_paise,
         expected_grade, notes, created_by_admin_id
       )
       VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [
        data.plotId,
        data.cropMasterId,
        data.plantedOn ?? null,
        data.expectedHarvestOn ?? null,
        data.expectedYieldKg ?? null,
        data.seedVariety ?? null,
        data.seedCompany ?? null,
        data.seedQuantity ?? null,
        data.seedQuantityUnit ?? null,
        data.seedCostPaise ?? null,
        data.expectedGrade ?? null,
        data.notes ?? null,
        data.createdByAdminId ?? null,
      ],
    );
    return result.rows[0]!.id;
  },

  async findFarmCrop(db, farmerId, farmCropId) {
    const result = await db.query<FarmCropRow>(
      `${FARM_CROP_SELECT}
         JOIN plots p ON p.id = fc.plot_id
         JOIN farms f ON f.id = p.farm_id
        WHERE fc.id = $1 AND f.farmer_id = $2
          AND fc.deleted_at IS NULL AND p.deleted_at IS NULL AND f.deleted_at IS NULL
        LIMIT 1`,
      [farmCropId, farmerId],
    );
    const row = result.rows[0];
    return row === undefined ? null : toFarmCrop(row);
  },

  async listFarmCrops(db, args) {
    const params: unknown[] = [args.plotId];
    const conditions: string[] = ['fc.plot_id = $1', 'fc.deleted_at IS NULL'];

    if (args.status !== undefined) {
      params.push(args.status);
      conditions.push(`fc.status = $${params.length}`);
    }
    if (args.addedOnBehalf !== undefined) {
      conditions.push(args.addedOnBehalf ? 'fc.created_by_admin_id IS NOT NULL' : 'fc.created_by_admin_id IS NULL');
    }
    if (args.cursor !== undefined) {
      params.push(args.cursor.createdAt, args.cursor.id);
      const n = params.length;
      conditions.push(`(fc.created_at, fc.id) < ($${n - 1}::timestamptz, $${n}::uuid)`);
    }

    params.push(args.limit + 1);
    const result = await db.query<FarmCropRow>(
      `${FARM_CROP_SELECT}
        WHERE ${conditions.join(' AND ')}
        ORDER BY fc.created_at DESC, fc.id DESC
        LIMIT $${params.length}`,
      params,
    );

    const hasMore = result.rows.length > args.limit;
    const rows = hasMore ? result.rows.slice(0, args.limit) : result.rows;
    const last = rows[rows.length - 1];
    return {
      items: rows.map(toFarmCrop),
      next: hasMore && last !== undefined ? { createdAt: last.created_at_cursor, id: last.id } : null,
    };
  },

  async updateFarmCrop(db, farmerId, farmCropId, patch, expectedStatus) {
    const set = buildSet({ ...patch }, FARM_CROP_PATCH_COLUMNS, 3);
    const setSql = set.sql.length > 0 ? `${set.sql}, updated_at = now()` : 'updated_at = now()';
    const params: unknown[] = [farmCropId, farmerId, ...set.params];
    let statusSql = '';
    if (expectedStatus !== undefined) {
      params.push(expectedStatus);
      statusSql = ` AND status = $${params.length}`;
    }
    // Ownership is re-derived through the same plots/farms join as the read
    // path — a farmCropId belonging to a different farmer matches nothing
    // here either (root CLAUDE.md §2.1).
    const result = await db.query(
      `UPDATE farm_crops
          SET ${setSql}
        WHERE id = $1 AND deleted_at IS NULL${statusSql}
          AND plot_id IN (
            SELECT p.id FROM plots p JOIN farms f ON f.id = p.farm_id
             WHERE f.farmer_id = $2 AND p.deleted_at IS NULL AND f.deleted_at IS NULL
          )`,
      params,
    );
    return (result.rowCount ?? 0) > 0;
  },

  async getPlotRotationHistory(db, plotId) {
    const result = await db.query<RotationRow>(
      `SELECT fc.id AS farm_crop_id, cm.name AS crop_name, cm.icon_key AS crop_icon_key,
              fc.planted_on::text AS planted_on, fc.actual_harvest_on::text AS actual_harvest_on,
              fc.status
         FROM farm_crops fc
         JOIN crop_master cm ON cm.id = fc.crop_id
        WHERE fc.plot_id = $1 AND fc.deleted_at IS NULL
        ORDER BY COALESCE(fc.planted_on, fc.created_at::date) DESC, fc.created_at DESC`,
      [plotId],
    );
    return result.rows.map((row) => ({
      farmCropId: row.farm_crop_id,
      cropName: row.crop_name,
      cropIconKey: row.crop_icon_key,
      plantedOn: row.planted_on,
      actualHarvestOn: row.actual_harvest_on,
      status: row.status,
    }));
  },

  async listCropMaster(db, activeOnly) {
    // BR-263 item 10: the category is joined in this same query. A LATERAL subquery rather than a
    // plain join so its columns cannot collide with CROP_MASTER_COLUMNS' unqualified names (id,
    // slug, name, image_key ... exist on both tables); LEFT so a missing category keeps the crop.
    //
    // BR-290 item 1: `is_perennial` is derived from the crop's growth pattern the same way (LATERAL,
    // so the pattern's name / is_active / created_at cannot collide either). Only the boolean is
    // selected: growth_pattern_key and the other BR-257 admin fields stay off the farmer list.
    const result = await db.query<FarmerCropMasterRow>(
      `SELECT ${CROP_MASTER_COLUMNS}, cat.category_slug, cat.category_name,
              COALESCE(gp.is_perennial, false) AS is_perennial
         FROM crop_master
         LEFT JOIN LATERAL (
           SELECT c.slug AS category_slug, c.name AS category_name
             FROM categories c
            WHERE c.id = crop_master.category_id
         ) cat ON true
         LEFT JOIN LATERAL (
           SELECT p.is_perennial
             FROM crop_growth_patterns p
            WHERE p.key = crop_master.growth_pattern_key
         ) gp ON true
        WHERE deleted_at IS NULL ${activeOnly ? 'AND is_active = true' : ''}
        ORDER BY name`,
    );
    return result.rows.map((row) => ({
      ...toCropMaster(row),
      categorySlug: row.category_slug,
      categoryName: row.category_name,
      isPerennial: row.is_perennial,
    }));
  },

  async findCropMaster(db, id) {
    const result = await db.query<CropMasterRow>(
      `SELECT ${CROP_MASTER_COLUMNS} FROM crop_master WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCropMaster(row);
  },

  async findCropMasterBySlug(db, slug) {
    const result = await db.query<CropMasterRow>(
      `SELECT ${CROP_MASTER_COLUMNS} FROM crop_master WHERE slug = $1 AND deleted_at IS NULL`,
      [slug],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCropMaster(row);
  },

  async findTakenCropSlugs(db, base) {
    // `base` is only [a-z0-9-] (deriveCropSlugBase), so it carries no LIKE wildcard.
    const result = await db.query<{ slug: string }>(
      `SELECT slug FROM crop_master WHERE slug = $1 OR slug LIKE $2`,
      [base, `${base}-%`],
    );
    return result.rows.map((r) => r.slug);
  },

  async createCropMaster(db, data) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('crop_master.code', 0))`);
    const maxRes = await db.query<{ max_seq: string }>(
      `SELECT COALESCE(MAX(substring(code FROM '^CRP-([0-9]+)$')::bigint), 0)::text AS max_seq FROM crop_master`,
    );
    const seqRes = await db.query<{ val: string }>(`SELECT nextval('crop_code_seq')::text AS val`);
    const nextNum = Math.max(Number(maxRes.rows[0]?.max_seq ?? 0) + 1, Number(seqRes.rows[0]?.val ?? 1));
    const code = `CRP-${String(nextNum).padStart(3, '0')}`;

    const result = await db.query<CropMasterAdminRow>(
      `INSERT INTO crop_master (
         code, slug, name, name_ta, category_id, botanical_name,
         default_unit, season_months, shelf_life_days, icon_key,
         grade_system, duration_days, storage_temp, description, created_by,
         family, classification, variety, suitable_zones, suitable_soils, notes,
         image_key, growth_pattern_key, supported_grades
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8::smallint[], $9, $10,
         $11, $12, $13, $14, $15,
         $16, $17, $18, $19::text[], $20::text[], $21,
         $22, $23, $24::produce_grade[]
       )
       RETURNING ${CROP_MASTER_ADMIN_COLUMNS}`,
      [
        code,
        data.slug,
        data.name,
        data.nameTa ?? null,
        data.categoryId,
        data.botanicalName ?? null,
        data.defaultUnit,
        data.seasonMonths ?? null,
        data.shelfLifeDays ?? null,
        data.iconKey ?? null,
        data.gradeSystem ?? null,
        data.durationDays ?? null,
        data.storageTemp ?? null,
        data.description ?? null,
        data.createdBy ?? null,
        data.family ?? null,
        data.classification ?? null,
        data.variety ?? null,
        data.suitableZones ?? null,
        data.suitableSoils ?? null,
        data.notes ?? null,
        data.imageKey ?? null,
        data.growthPatternKey ?? null,
        data.supportedGrades ?? [],
      ],
    );
    return toCropMasterAdmin(result.rows[0]!);
  },

  async updateCropMaster(db, id, patch) {
    const set = buildSet({ ...patch }, CROP_MASTER_PATCH_COLUMNS, 2);
    if (set.sql.length === 0) return cropsRepo.findCropMasterAdmin(db, id);
    const result = await db.query<CropMasterAdminRow>(
      `UPDATE crop_master SET ${set.sql} WHERE id = $1 AND deleted_at IS NULL RETURNING ${CROP_MASTER_ADMIN_COLUMNS}`,
      [id, ...set.params],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCropMasterAdmin(row);
  },

  async listCropMasterAdmin(db) {
    const result = await db.query<CropMasterAdminRow>(
      `SELECT ${CROP_MASTER_ADMIN_COLUMNS} FROM crop_master WHERE deleted_at IS NULL ORDER BY name`,
    );
    return result.rows.map(toCropMasterAdmin);
  },

  async findCropMasterAdmin(db, id) {
    const result = await db.query<CropMasterAdminRow>(
      `SELECT ${CROP_MASTER_ADMIN_COLUMNS} FROM crop_master WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : toCropMasterAdmin(row);
  },

  async listOwnMilestoneTemplates(db, cropIds) {
    if (cropIds.length === 0) return [];
    const result = await db.query<{
      crop_master_id: string;
      stage_code: string;
      stage_name: string;
      stage_name_ta: string | null;
      sequence_order: number;
      expected_days_after_planting: number | null;
    }>(
      `SELECT crop_master_id, stage_code, stage_name, stage_name_ta, sequence_order, expected_days_after_planting
         FROM crop_milestone_templates
        WHERE crop_master_id = ANY($1::uuid[])
        ORDER BY crop_master_id, sequence_order, created_at`,
      [cropIds],
    );
    return result.rows.map((r) => ({
      cropMasterId: r.crop_master_id,
      stageCode: r.stage_code,
      stageName: r.stage_name,
      stageNameTa: r.stage_name_ta,
      sequenceOrder: Number(r.sequence_order),
      expectedDaysAfterPlanting: Number(r.expected_days_after_planting ?? 0),
    }));
  },

  async replaceOwnMilestoneTemplate(db, cropId, stages) {
    // Upsert the stages that stay (same row id, so a farm milestone already pointing at the
    // template keeps its template_id), then delete only the stages that went. A plain
    // delete-all-and-insert would null template_id on every existing farm_crop_milestones row
    // (ON DELETE SET NULL), which this write must not do for a stage that is still there.
    for (const stage of stages) {
      // BR-264: stage_name_ta is written like stage_name (NULL for a legacy BR-257 row).
      await db.query(
        `INSERT INTO crop_milestone_templates
           (crop_master_id, stage_code, stage_name, stage_name_ta, sequence_order, expected_days_after_planting)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (crop_master_id, stage_code) DO UPDATE
            SET stage_name = EXCLUDED.stage_name,
                stage_name_ta = EXCLUDED.stage_name_ta,
                sequence_order = EXCLUDED.sequence_order,
                expected_days_after_planting = EXCLUDED.expected_days_after_planting`,
        [cropId, stage.stageCode, stage.stageName, stage.stageNameTa ?? null, stage.sequenceOrder, stage.expectedDaysAfterPlanting],
      );
    }
    await db.query(
      `DELETE FROM crop_milestone_templates
        WHERE crop_master_id = $1 AND NOT (stage_code = ANY($2::text[]))`,
      [cropId, stages.map((s) => s.stageCode)],
    );
  },

  async touchCropMaster(db, id) {
    await db.query(`UPDATE crop_master SET updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, [id]);
  },

  async listGrowthPatterns(db) {
    const patterns = await db.query<{ key: string; name: string; name_ta: string | null; sort_order: number }>(
      `SELECT key, name, name_ta, sort_order
         FROM crop_growth_patterns
        WHERE is_active = true
        ORDER BY sort_order, key`,
    );
    if (patterns.rows.length === 0) return [];
    // One read for every pattern's stages, folded in below: never one query per pattern.
    const stages = await db.query<{ pattern_key: string; name: string; name_ta: string | null; sort_order: number }>(
      `SELECT pattern_key, name, name_ta, sort_order
         FROM crop_growth_pattern_stages
        WHERE pattern_key = ANY($1::text[])
        ORDER BY pattern_key, sort_order`,
      [patterns.rows.map((p) => p.key)],
    );
    const byPattern = new Map<string, CropGrowthPatternRecord['stages']>();
    for (const st of stages.rows) {
      const list = byPattern.get(st.pattern_key) ?? [];
      list.push({ name: st.name, nameTa: st.name_ta, sortOrder: Number(st.sort_order) });
      byPattern.set(st.pattern_key, list);
    }
    return patterns.rows.map((p) => ({
      key: p.key,
      name: p.name,
      nameTa: p.name_ta,
      sortOrder: Number(p.sort_order),
      stages: byPattern.get(p.key) ?? [],
    }));
  },

  async isActiveGrowthPattern(db, key) {
    const result = await db.query(`SELECT 1 FROM crop_growth_patterns WHERE key = $1 AND is_active = true`, [key]);
    return (result.rowCount ?? 0) > 0;
  },

  async listCropAttributeOptionRows(db) {
    // Seed rows first (src 0) so their casing wins in the service's merge; crop rows after, oldest
    // first, so "first seen" is stable. Inactive crops count (their values are real); deleted do not.
    const result = await db.query<{ kind: CropAttributeKind; value: string; from_seed: boolean }>(
      `SELECT kind, value, from_seed
         FROM (
           SELECT kind, value, true AS from_seed, 0 AS src, created_at, NULL::uuid AS crop_id
             FROM crop_attribute_options
           UNION ALL
           SELECT a.kind, btrim(a.value), false, 1, cm.created_at, cm.id
             FROM crop_master cm
            CROSS JOIN LATERAL (VALUES
              ('BOTANICAL_NAME', cm.botanical_name),
              ('FAMILY', cm.family),
              ('CLASSIFICATION', cm.classification),
              ('VARIETY', cm.variety)
            ) AS a(kind, value)
            WHERE cm.deleted_at IS NULL AND a.value IS NOT NULL AND btrim(a.value) <> ''
         ) AS o
        ORDER BY src, created_at, crop_id, kind, value`,
    );
    return result.rows.map((r) => ({ kind: r.kind, value: r.value, fromSeed: r.from_seed }));
  },
};
