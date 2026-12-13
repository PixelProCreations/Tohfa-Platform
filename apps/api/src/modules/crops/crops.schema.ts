/**
 * Crops (farm_crops + crop_master taxonomy; BR-46). Zod schemas and inferred
 * types only — no SQL, no HTTP, no business rules. See
 * db/migrations/0004_produce_pricing_marketing.sql (farm_crops, crop_master)
 * and db/migrations/0023_crops_extra_fields.sql (seed/grade detail, BR-46's
 * partial unique index) for the tables behind these shapes.
 *
 * WHY several numeric/enum fields are only type-checked here, not fully
 * range-checked: a zod failure always surfaces as the generic
 * `VALIDATION_FAILED` (errorHandler.ts's `zodToAppError` has no path to a
 * domain code), but BR-46's test contract names a specific code
 * (`CROP_PLOT_ALREADY_GROWING`). That check therefore lives in
 * crops.service.ts, exactly as farm-diary.schema.ts does for BR-42c/BR-44a/b.
 */
import { z } from 'zod';
import { productGradeEnum, type ProductGrade } from '../catalog/catalog.schema.js';
import { deriveStageCode, normaliseStageName } from './growthStageKey.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a date in YYYY-MM-DD format');

export const farmCropStatuses = ['PLANNED', 'GROWING', 'HARVESTED', 'FAILED'] as const;
export type FarmCropStatus = (typeof farmCropStatuses)[number];

export const seedQuantityUnits = ['grams', 'kg', 'packets', 'units'] as const;
export type SeedQuantityUnit = (typeof seedQuantityUnits)[number];

export const expectedGrades = ['GRADE_A', 'GRADE_B', 'GRADE_C'] as const;
export type ExpectedGrade = (typeof expectedGrades)[number];

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------

export const plotIdParams = z.object({ plotId: z.string().uuid('plotId must be a UUID') }).strict();
export type PlotIdParams = z.infer<typeof plotIdParams>;

/** `farm_crops.id` — named distinctly from crop_master's id to avoid confusion. */
export const farmCropIdParams = z.object({ farmCropId: z.string().uuid('farmCropId must be a UUID') }).strict();
export type FarmCropIdParams = z.infer<typeof farmCropIdParams>;

export const adminFarmerPlotCropsParams = z
  .object({
    farmerId: z.string().uuid('farmerId must be a UUID'),
    plotId: z.string().uuid('plotId must be a UUID'),
  })
  .strict();

export const adminFarmerCropParams = z
  .object({
    farmerId: z.string().uuid('farmerId must be a UUID'),
    farmCropId: z.string().uuid('farmCropId must be a UUID'),
  })
  .strict();

export const cropMasterIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();
export type CropMasterIdParams = z.infer<typeof cropMasterIdParams>;

// ---------------------------------------------------------------------------
// farm_crops — create / update
// ---------------------------------------------------------------------------

/**
 * POST /v1/farmers/me/plots/{plotId}/crops
 *
 * There is deliberately no `farmerId` field: ownership is always derived
 * server-side from `plots -> farms.farmer_id`, the same as farm-diary
 * (root CLAUDE.md §2.1 / BR-40's doctrine), and `.strict()` rejects a client
 * that tries to send one. `plotId` itself travels in the URL, not the body,
 * matching the farms module's own nested-under-plot convention.
 */
export const createFarmCropBody = z
  .object({
    cropMasterId: z.string().uuid('cropMasterId must be a UUID'),
    plantedOn: isoDate.optional(),
    expectedHarvestOn: isoDate.optional(),
    expectedYieldKg: z.number().min(0).optional(),
    seedVariety: z.string().trim().min(1).max(160).optional(),
    seedCompany: z.string().trim().min(1).max(160).optional(),
    seedQuantity: z.number().min(0).optional(),
    seedQuantityUnit: z.enum(seedQuantityUnits).optional(),
    seedCostPaise: z.number().int('seedCostPaise must be a whole number').min(0).optional(),
    expectedGrade: z.enum(expectedGrades).optional(),
    notes: z.string().max(2000).optional(),
  })
  .strict();
export type CreateFarmCropBody = z.infer<typeof createFarmCropBody>;

/**
 * PATCH /v1/farmers/me/crops/{farmCropId}
 *
 * `plotId` / `cropMasterId` are NOT editable — re-pointing a planting record
 * at a different plot or crop type is a delete-and-recreate, not an edit,
 * the same reasoning farm-diary's updateDiaryEntryBody applies to `plotId` /
 * `farmCropId`. `status` drives BR-46 (moving into `GROWING` is re-checked
 * against the plot's other live crops); `actualHarvestOn`/`actualYieldKg`
 * record a real harvest.
 */
export const updateFarmCropBody = z
  .object({
    status: z.enum(farmCropStatuses).optional(),
    plantedOn: isoDate.nullable().optional(),
    expectedHarvestOn: isoDate.nullable().optional(),
    actualHarvestOn: isoDate.nullable().optional(),
    expectedYieldKg: z.number().min(0).nullable().optional(),
    actualYieldKg: z.number().min(0).nullable().optional(),
    seedVariety: z.string().trim().min(1).max(160).nullable().optional(),
    seedCompany: z.string().trim().min(1).max(160).nullable().optional(),
    seedQuantity: z.number().min(0).nullable().optional(),
    seedQuantityUnit: z.enum(seedQuantityUnits).nullable().optional(),
    seedCostPaise: z.number().int('seedCostPaise must be a whole number').min(0).nullable().optional(),
    expectedGrade: z.enum(expectedGrades).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' });
export type UpdateFarmCropBody = z.infer<typeof updateFarmCropBody>;

/** GET /v1/farmers/me/plots/{plotId}/crops — cursor pagination, same envelope as farm-diary. */
export const listFarmCropsQuery = z
  .object({
    status: z.enum(farmCropStatuses).optional(),
    addedOnBehalf: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListFarmCropsQuery = z.infer<typeof listFarmCropsQuery>;

// ---------------------------------------------------------------------------
// Admin crop taxonomy (crop_master)
// ---------------------------------------------------------------------------

/**
 * BR-257: the seven growth stages of the admin crop form, in their fixed order. The crop's own
 * milestone template is built from them (crops.service.ts), so this list IS the template order.
 */
export const growthStageCodes = [
  'seeding',
  'germination',
  'vegetative',
  'flowering',
  'fruit_setting',
  'ripening',
  'harvest',
] as const;
export type GrowthStageCode = (typeof growthStageCodes)[number];

/** Typical days spent IN one stage (not days since planting; the template stores the running total). */
const stageDays = z.number().int('days must be a whole number').min(0).max(3650);

/** BR-257's legacy item: one of the seven fixed stages. Still accepted (BR-264). */
export const growthStageInput = z
  .object({
    stageCode: z.enum(growthStageCodes),
    days: stageDays,
  })
  .strict();
export type LegacyGrowthStageInput = z.infer<typeof growthStageInput>;

/** BR-264: the most stages one crop's template may have (named shape). */
export const MAX_NAMED_GROWTH_STAGES = 20;

/**
 * BR-264's named item: any stage the admin typed (or kept from a growth pattern's prefill), in
 * the order sent. The name is trimmed with inner whitespace collapsed BEFORE the length check, so
 * what is checked is what is stored. Its stage code is derived from it (growthStageKey.ts).
 */
export const namedGrowthStageInput = z
  .object({
    name: z.string().transform(normaliseStageName).pipe(z.string().min(1).max(80)),
    nameTa: z.string().trim().min(1).max(80).nullable().optional(),
    days: stageDays,
  })
  .strict();
export type NamedGrowthStageInput = z.infer<typeof namedGrowthStageInput>;

export type GrowthStageInput = LegacyGrowthStageInput | NamedGrowthStageInput;

/** True when every item is BR-257's legacy `{stageCode, days}` (an empty list counts as legacy). */
export function isLegacyGrowthStages(stages: ReadonlyArray<GrowthStageInput>): stages is LegacyGrowthStageInput[] {
  return stages.every((s) => 'stageCode' in s);
}

/**
 * Either shape, never both in one list (a zod failure here is the standard 422 VALIDATION_FAILED,
 * keyed under `growthStages`). Legacy: at most seven, each code once (BR-257i, unchanged). Named:
 * at most 20, no two names equal ignoring case, and no two names deriving the same stage code
 * (e.g. 'Fruit setting' and 'Fruit-setting'), because the code keys the template row.
 */
const growthStagesInput = z
  .array(z.union([growthStageInput, namedGrowthStageInput]))
  .max(MAX_NAMED_GROWTH_STAGES)
  .superRefine((stages, ctx) => {
    const legacy = stages.filter((s): s is LegacyGrowthStageInput => 'stageCode' in s);
    if (legacy.length > 0 && legacy.length < stages.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Send either {stageCode, days} items or {name, days} items, not both' });
      return;
    }
    if (legacy.length > 0) {
      if (legacy.length > growthStageCodes.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `At most ${growthStageCodes.length} {stageCode, days} items` });
      }
      if (new Set(legacy.map((s) => s.stageCode)).size !== legacy.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each growth stage may appear only once' });
      }
      return;
    }
    const names = new Set<string>();
    const codes = new Set<string>();
    stages.forEach((s, i) => {
      if ('stageCode' in s) return;
      const lower = s.name.toLowerCase();
      const code = deriveStageCode(s.name);
      if (names.has(lower)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'name'], message: 'Each stage name may appear only once' });
      } else if (codes.has(code)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'name'], message: 'This name is too close to another stage name (same stage code)' });
      }
      names.add(lower);
      codes.add(code);
    });
  });

/** BR-264: a `crop_growth_patterns.key` (the same CHECK as the table). */
const growthPatternKey = z.string().regex(/^[a-z0-9_]{1,40}$/, 'growthPatternKey must be a growth pattern key');

/**
 * BR-265: the grades a crop type may DECLARE: the sellable `produce_grade` values (GRADE_1..3),
 * the same enum the catalog, wishlist and reviews already use. REJECT is goods receipt's rejection
 * bucket, not a grade anyone sells, so it is not in this enum and is 422 VALIDATION_FAILED.
 */
export const supportedGradeEnum = productGradeEnum;
export type SupportedGrade = ProductGrade;

/** BR-265: de-duplicated, in the canonical order GRADE_1, GRADE_2, GRADE_3 (the enum's order). */
export function normaliseSupportedGrades(grades: ReadonlyArray<SupportedGrade>): SupportedGrade[] {
  const present = new Set(grades);
  return supportedGradeEnum.options.filter((g) => present.has(g));
}

/**
 * BR-265 input: any order, repeats allowed (collapsed). Bounded only so a body cannot carry an
 * unbounded array; three distinct values is the real maximum. Not nullable: `[]` clears the set.
 */
const supportedGradesInput = z.array(supportedGradeEnum).max(10).transform(normaliseSupportedGrades);

// BR-257 botanical / growing fields (admin-only; never on the farmer crop list).
const cropFamily = z.string().trim().min(1).max(120);
const labelList = z.array(z.string().trim().min(1).max(80)).max(20);
const cropNotes = z.string().trim().min(1).max(2000);

export const createCropMasterBody = z
  .object({
    // BR-257k: optional. Absent, the server derives it from `name` (the admin form has no Crop Code
    // field; the visible CRP-nnn code is generated by the repo either way).
    slug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9-]+$/, 'slug must be lowercase letters, digits and "-"')
      .optional(),
    name: z.string().trim().min(1).max(120),
    nameTa: z.string().trim().min(1).max(120).optional(),
    categoryId: z.string().uuid('categoryId must be a UUID'),
    botanicalName: z.string().trim().min(1).max(160).optional(),
    defaultUnit: z.literal('kg').default('kg'),
    seasonMonths: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    shelfLifeDays: z.number().int().positive().optional(),
    iconKey: z.string().trim().min(1).max(80).optional(),
    /** DEPRECATED by BR-265 (use `supportedGrades`); still stored and returned for old clients. */
    gradeSystem: z.string().trim().min(1).max(120).optional(),
    // BR-265: the sellable grades this crop supports (absent = none).
    supportedGrades: supportedGradesInput.optional(),
    durationDays: z.string().trim().min(1).max(120).optional(),
    storageTemp: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    family: cropFamily.optional(),
    classification: cropFamily.optional(),
    variety: cropFamily.optional(),
    suitableZones: labelList.optional(),
    suitableSoils: labelList.optional(),
    notes: cropNotes.optional(),
    growthStages: growthStagesInput.optional(),
    // BR-264: the growth pattern the admin picked (display / prefill only; must be an active one).
    growthPatternKey: growthPatternKey.optional(),
    // BR-263: the crop type's one image -- the id of the caller's own completed CROP_IMAGE upload.
    imageUploadId: z.string().uuid('imageUploadId must be a UUID').optional(),
  })
  .strict();
export type CreateCropMasterBody = z.infer<typeof createCropMasterBody>;

export const updateCropMasterBody = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    nameTa: z.string().trim().min(1).max(120).nullable().optional(),
    categoryId: z.string().uuid('categoryId must be a UUID').optional(),
    botanicalName: z.string().trim().min(1).max(160).nullable().optional(),
    seasonMonths: z.array(z.number().int().min(1).max(12)).max(12).nullable().optional(),
    shelfLifeDays: z.number().int().positive().nullable().optional(),
    iconKey: z.string().trim().min(1).max(80).nullable().optional(),
    isActive: z.boolean().optional(),
    /** DEPRECATED by BR-265 (use `supportedGrades`); still stored and returned for old clients. */
    gradeSystem: z.string().trim().min(1).max(120).nullable().optional(),
    // BR-265: replaces the whole set; absent leaves it; [] clears it (null is refused).
    supportedGrades: supportedGradesInput.optional(),
    durationDays: z.string().trim().min(1).max(120).nullable().optional(),
    storageTemp: z.string().trim().min(1).max(120).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    deactivationReason: z.string().trim().max(1000).nullable().optional(),
    // BR-257: null clears a text field; for growthStages null = leave the template alone, [] = remove it.
    family: cropFamily.nullable().optional(),
    classification: cropFamily.nullable().optional(),
    variety: cropFamily.nullable().optional(),
    suitableZones: labelList.nullable().optional(),
    suitableSoils: labelList.nullable().optional(),
    notes: cropNotes.nullable().optional(),
    growthStages: growthStagesInput.nullable().optional(),
    // BR-264: null clears the remembered pattern; absent leaves it.
    growthPatternKey: growthPatternKey.nullable().optional(),
    // BR-263: an upload id sets/replaces the image, null removes it, absent leaves it alone.
    imageUploadId: z.string().uuid('imageUploadId must be a UUID').nullable().optional(),
    // BR-181: display-only catalog metadata, set by admin (never echoed on farmer endpoints).
    tasteNotes: z.string().trim().min(1).max(300).nullable().optional(),
    harvestSeason: z.string().trim().min(1).max(80).nullable().optional(),
    originRegion: z.string().trim().min(1).max(80).nullable().optional(),
    farmingType: z.enum(['ORGANIC', 'NATURAL', 'CONVENTIONAL']).nullable().optional(),
    packSize: z.number().positive().max(9999999).nullable().optional(),
    packUnit: z.enum(['KG', 'G', 'PIECE', 'BUNCH', 'DOZEN', 'PACK']).nullable().optional(),
    compareAtPrice: z.number().positive().max(9999999999).nullable().optional(),
    isComingSoon: z.boolean().optional(),
    comingTomorrow: z.boolean().optional(),
    isUnsalable: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' })
  .refine((b) => (b.packSize === undefined) === (b.packUnit === undefined) && (b.packSize === null) === (b.packUnit === null), {
    message: 'packSize and packUnit must be set (or cleared) together',
    path: ['packSize'],
  });
export type UpdateCropMasterBody = z.infer<typeof updateCropMasterBody>;

// ---------------------------------------------------------------------------
// Responses — keep aligned with docs/openapi.yaml
// ---------------------------------------------------------------------------

/**
 * Allow-list, not a raw table dump: `crop_master.hsn_code` and
 * `crop_master.category_id`'s internal joins are not needed by the mobile
 * crop screens (NewCropScreen / ActiveCropsScreen / CropDetailScreen only
 * read name/nameTa/iconKey/defaultUnit for display and picking), so they are
 * left out here the same way the diary taxonomy response only ever exposes
 * what the entry form needs.
 */
export const cropMasterResponse = z.object({
  id: z.string().uuid(),
  code: z.string(),
  slug: z.string(),
  name: z.string(),
  nameTa: z.string().nullable(),
  categoryId: z.string().uuid(),
  botanicalName: z.string().nullable(),
  defaultUnit: z.string(),
  seasonMonths: z.array(z.number().int()).nullable(),
  shelfLifeDays: z.number().int().nullable(),
  iconKey: z.string().nullable(),
  isActive: z.boolean(),
  /** DEPRECATED by BR-265: free-text label, kept for backward compatibility. Use `supportedGrades`. */
  gradeSystem: z.string().nullable(),
  /** BR-265: the sellable grades the crop supports, de-duplicated, in canonical order; [] when none. */
  supportedGrades: z.array(supportedGradeEnum),
  durationDays: z.string().nullable(),
  storageTemp: z.string().nullable(),
  description: z.string().nullable(),
  deactivationReason: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  /**
   * The creator's display name (`users.full_name`), beside `createdBy`. NULL when the crop has
   * no creator. Admin staff identity: present on the admin endpoints, omitted (not null) on the
   * farmer-facing list — see cropsService.listCropMaster.
   */
  createdByName: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  /**
   * BR-263: the crop type's image as a short-lived (15 min) signed read URL, or null when it has
   * none. Never the storage key. The same field on the admin, farmer and customer shapes.
   */
  imageUrl: z.string().url().nullable(),
});
export type CropMasterResponse = z.infer<typeof cropMasterResponse>;

export const listCropMasterResponse = z.object({ items: z.array(cropMasterResponse) });
export type ListCropMasterResponse = z.infer<typeof listCropMasterResponse>;

/**
 * BR-263 item 10: the crop category (`categories.slug` / `categories.name`) a farmer crop list
 * carries, so the farmer app can group and filter crops (Vegetables, Fruits, ...). Crop-level
 * reference data: it identifies no farm (BR-16). Null only when the category row is missing.
 */
const cropCategoryFields = {
  categorySlug: z.string().nullable(),
  categoryName: z.string().nullable(),
};

/**
 * What GET /farmers/me/crop-master returns: the crop-master shape plus its category (BR-263 item
 * 10). A separate schema, like `adminCropMasterResponse`, so the admin shapes do not change.
 */
export const farmerCropMasterResponse = cropMasterResponse.extend({
  ...cropCategoryFields,
  /**
   * BR-290 item 1: true when the crop's growth pattern is perennial (`perennial_tree` today), so
   * its `seasonMonths` are a harvest season, not sowing months. False when it has no pattern.
   * Derived; the admin-only `growthPatternKey` itself never reaches the farmer (BR-257).
   */
  isPerennial: z.boolean(),
});
export type FarmerCropMasterResponse = z.infer<typeof farmerCropMasterResponse>;

export const listFarmerCropMasterResponse = z.object({ items: z.array(farmerCropMasterResponse) });
export type ListFarmerCropMasterResponse = z.infer<typeof listFarmerCropMasterResponse>;

/**
 * BR-257: what the ADMIN crop-master endpoints return — the farmer shape plus the botanical /
 * growing fields and the crop's own growth stages. A separate schema (not extra optional keys on
 * `cropMasterResponse`) so GET /farmers/me/crop-master cannot pick the new fields up by accident.
 */
export const growthStageResponse = z.object({
  /**
   * BR-264: the legacy lowercase code when the stage is one of BR-257's seven (its template code
   * is `STAGE_<CODE>`), else null. Every own template row is reported, in sequence order.
   */
  stageCode: z.enum(growthStageCodes).nullable(),
  name: z.string(),
  nameTa: z.string().nullable(),
  days: z.number().int().min(0),
});
export type GrowthStageResponse = z.infer<typeof growthStageResponse>;

export const adminCropMasterResponse = cropMasterResponse.extend({
  family: z.string().nullable(),
  classification: z.string().nullable(),
  variety: z.string().nullable(),
  suitableZones: z.array(z.string()).nullable(),
  suitableSoils: z.array(z.string()).nullable(),
  notes: z.string().nullable(),
  growthStages: z.array(growthStageResponse),
  /** BR-264: the growth pattern the admin last picked, or null (display only). */
  growthPatternKey: z.string().nullable(),
});
export type AdminCropMasterResponse = z.infer<typeof adminCropMasterResponse>;

/**
 * BR-264: GET /admin/crop-growth-patterns. Reference data that pre-fills the admin crop form's
 * stages; active patterns only, in sort order, each with its stages in order. Strict: nothing else.
 */
export const cropGrowthPatternStageResponse = z
  .object({
    name: z.string(),
    nameTa: z.string().nullable(),
    sortOrder: z.number().int(),
  })
  .strict();

export const cropGrowthPatternResponse = z
  .object({
    key: z.string(),
    name: z.string(),
    nameTa: z.string().nullable(),
    sortOrder: z.number().int(),
    stages: z.array(cropGrowthPatternStageResponse),
  })
  .strict();
export type CropGrowthPatternResponse = z.infer<typeof cropGrowthPatternResponse>;

export const listCropGrowthPatternsResponse = z.object({ items: z.array(cropGrowthPatternResponse) }).strict();
export type ListCropGrowthPatternsResponse = z.infer<typeof listCropGrowthPatternsResponse>;

/** BR-266: the four attribute kinds of `crop_attribute_options.kind` (migration 0230's CHECK). */
export const cropAttributeKinds = ['BOTANICAL_NAME', 'FAMILY', 'CLASSIFICATION', 'VARIETY'] as const;
export type CropAttributeKind = (typeof cropAttributeKinds)[number];

/**
 * BR-266: GET /admin/crop-attribute-options. Per kind, the seeded starter values UNION the values
 * saved on non-deleted crops, de-duplicated ignoring case and sorted ignoring case. Strict.
 */
export const cropAttributeOptionsResponse = z
  .object({
    botanicalNames: z.array(z.string()),
    families: z.array(z.string()),
    classifications: z.array(z.string()),
    varieties: z.array(z.string()),
  })
  .strict();
export type CropAttributeOptionsResponse = z.infer<typeof cropAttributeOptionsResponse>;

export const listAdminCropMasterResponse = z.object({ items: z.array(adminCropMasterResponse) });
export type ListAdminCropMasterResponse = z.infer<typeof listAdminCropMasterResponse>;

/**
 * A farm_crops row plus the crop_master fields the mobile crop screens
 * render for display (cropName/cropNameTa/cropIconKey) — never crop_master's
 * hsnCode or its internal categoryId.
 *
 * BR-263: `cropImageUrl` is the crop TYPE's picture as a short-lived signed URL (the same signer
 * as crop master `imageUrl`), or null when the crop type has none. It is crop-level, not
 * farm-specific, so it identifies no farm (BR-16); the storage key itself is never a field.
 *
 * BR-263 item 10: `categorySlug` / `categoryName` are the crop TYPE's category, crop-level too.
 */
export const farmCropResponse = z.object({
  id: z.string().uuid(),
  plotId: z.string().uuid(),
  cropMasterId: z.string().uuid(),
  cropName: z.string(),
  cropNameTa: z.string().nullable(),
  cropIconKey: z.string().nullable(),
  cropImageUrl: z.string().url().nullable(),
  ...cropCategoryFields,
  status: z.enum(farmCropStatuses),
  plantedOn: z.string().nullable(),
  expectedHarvestOn: z.string().nullable(),
  actualHarvestOn: z.string().nullable(),
  expectedYieldKg: z.number().nullable(),
  actualYieldKg: z.number().nullable(),
  seedVariety: z.string().nullable(),
  seedCompany: z.string().nullable(),
  seedQuantity: z.number().nullable(),
  seedQuantityUnit: z.enum(seedQuantityUnits).nullable(),
  seedCostPaise: z.number().int().nullable(),
  expectedGrade: z.enum(expectedGrades).nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  createdByAdminId: z.string().uuid().nullable(),
  createdByAdminName: z.string().nullable(),
  addedOnBehalf: z.boolean(),
});
export type FarmCropResponse = z.infer<typeof farmCropResponse>;

export const listFarmCropsResponse = z.object({
  items: z.array(farmCropResponse),
  page: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export type ListFarmCropsResponse = z.infer<typeof listFarmCropsResponse>;

/**
 * GET /v1/farmers/me/plots/{plotId}/crop-rotation — most-recent-first, for
 * CropRotationScreen.tsx's zone rotation timeline ("Now" / "Next" / "Then").
 */
export const plotRotationHistoryResponse = z.object({
  plotId: z.string().uuid(),
  history: z.array(
    z.object({
      farmCropId: z.string().uuid(),
      cropName: z.string(),
      cropIconKey: z.string().nullable(),
      plantedOn: z.string().nullable(),
      actualHarvestOn: z.string().nullable(),
      status: z.enum(farmCropStatuses),
    }),
  ),
});
export type PlotRotationHistoryResponse = z.infer<typeof plotRotationHistoryResponse>;
