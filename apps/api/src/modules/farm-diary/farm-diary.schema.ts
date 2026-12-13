/**
 * Farm Diary (BR-40..BR-45). Zod schemas and inferred types only — no SQL, no
 * HTTP, no business rules. See db/migrations/0021_farm_diary.sql and
 * 0022_farm_diary_workforce.sql for the tables behind these shapes.
 *
 * WHY several numeric fields are only type-checked here, not range-checked:
 * a zod failure always surfaces as the generic `VALIDATION_FAILED`
 * (errorHandler.ts's `zodToAppError` has no path to a domain code), but the
 * rule test contracts name specific codes — BR-42c `DIARY_MINUTES_REQUIRED`,
 * BR-44a `DIARY_WORKER_HOURS_INVALID`, BR-44b `DIARY_WAGE_RATE_INVALID`. Those
 * range checks therefore live in farm-diary.service.ts, exactly as
 * farm-ratings does for BR-06a's SCORE_OUT_OF_RANGE.
 */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a date in YYYY-MM-DD format');
const isoTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be a time in HH:MM 24-hour format');
const isoMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be a month in YYYY-MM format');

/** Taxonomy keys are admin-managed text PKs, e.g. `land_prep` / `land_prep.ploughing_tilling`. */
const taxonomyKey = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9_.]+$/, 'Keys use lowercase letters, digits, "_" and "."');

export const workerPaymentStatuses = ['PENDING', 'PAID'] as const;

/**
 * BR-271: what a diary category's activities are logged against. CROP = a plot and a GROWING crop
 * (BR-42b); FARM = farm-level work with no crop (fencing, repairs, livestock), plot optional.
 * An ENTRY's kind is read from the entry itself (no crop = FARM), never from its category.
 */
export const diaryAppliesToValues = ['CROP', 'FARM'] as const;
export const diaryAppliesTo = z.enum(diaryAppliesToValues);
export type DiaryAppliesTo = z.infer<typeof diaryAppliesTo>;
export type WorkerPaymentStatus = (typeof workerPaymentStatuses)[number];

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------

export const plotIdParams = z.object({ plotId: z.string().uuid('plotId must be a UUID') }).strict();
export type PlotIdParams = z.infer<typeof plotIdParams>;

export const adminFarmerDiaryParams = z.object({ farmerId: z.string().uuid('farmerId must be a UUID') }).strict();
export type AdminFarmerDiaryParams = z.infer<typeof adminFarmerDiaryParams>;

export const adminFarmerEntryParams = z
  .object({
    farmerId: z.string().uuid('farmerId must be a UUID'),
    entryId: z.string().uuid('entryId must be a UUID'),
  })
  .strict();
export type AdminFarmerEntryParams = z.infer<typeof adminFarmerEntryParams>;

export const entryIdParams = z.object({ entryId: z.string().uuid('entryId must be a UUID') }).strict();
export type EntryIdParams = z.infer<typeof entryIdParams>;

export const entryPhotoParams = z
  .object({
    entryId: z.string().uuid('entryId must be a UUID'),
    photoId: z.string().uuid('photoId must be a UUID'),
  })
  .strict();
export type EntryPhotoParams = z.infer<typeof entryPhotoParams>;

export const categoryKeyParams = z.object({ key: taxonomyKey }).strict();
export type CategoryKeyParams = z.infer<typeof categoryKeyParams>;

export const categoryKeyForSubParams = z.object({ categoryKey: taxonomyKey }).strict();
export type CategoryKeyForSubParams = z.infer<typeof categoryKeyForSubParams>;

export const subActivityKeyParams = z.object({ key: taxonomyKey }).strict();
export type SubActivityKeyParams = z.infer<typeof subActivityKeyParams>;

// ---------------------------------------------------------------------------
// Workforce (BR-44)
// ---------------------------------------------------------------------------

/**
 * `hoursWorked` / `wageRatePaise` are plain finite numbers here on purpose —
 * see the file header. `wageRatePaise` is integer paise (root CLAUDE.md §2.2);
 * a non-integer is rejected by the service with DIARY_WAGE_RATE_INVALID.
 */
export const diaryWorkerInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    role: z.string().trim().min(1).max(80).optional(),
    hoursWorked: z.number().finite(),
    wageRatePaise: z.number().finite(),
    paymentStatus: z.enum(workerPaymentStatuses).default('PENDING'),
    /**
     * BR-273: optional link to a registered workforce worker (`workers.id`) on the entry's
     * farmer's farm. Omitted or null = a typed worker, which never reaches payroll. The service
     * checks ownership (422 on `body.workers.<i>.workerId`); the shape check is here.
     */
    workerId: z.string().uuid().nullable().optional(),
  })
  .strict();
export type DiaryWorkerInput = z.infer<typeof diaryWorkerInput>;

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

/**
 * POST /v1/farmers/me/diary/entries
 *
 * There is deliberately no `farmerId` field: the owner is always
 * `scope.farmerId` (BR-40), and `.strict()` rejects a client that tries to
 * send one.
 *
 * `farmCropId` is optional: when omitted the service attaches the plot's most
 * recently planted GROWING crop (BR-42b). When supplied it must itself be a
 * GROWING crop on that plot.
 *
 * BR-271: `plotId` is optional HERE because the category decides the entry's kind, which zod
 * cannot see: the service requires it for a CROP category (422 naming `body.plotId`), and for a
 * FARM category accepts it as an optional location and refuses any `farmCropId`.
 */
export const createDiaryEntryBody = z
  .object({
    plotId: z.string().uuid('plotId must be a UUID').optional(),
    farmCropId: z.string().uuid('farmCropId must be a UUID').optional(),
    categoryKey: taxonomyKey,
    subActivityKey: taxonomyKey,
    /** Optional in zod so a missing value reaches the service's BR-42c check. */
    minutes: z.number().int('minutes must be a whole number').max(1440).optional(),
    /** Per-sub-activity structured details validated by the service (BR-267). */
    activityFields: z.record(z.unknown()).default({}),
    notes: z.string().max(2000).optional(),
    activityOn: isoDate.optional(),
    activityTime: isoTime.optional(),
    /** BR-272: ID returned by POST /uploads/sign (purpose DIARY_VOICE_NOTE). */
    voiceNoteUploadId: z.string().uuid('voiceNoteUploadId must be a UUID').optional(),
    workers: z.array(diaryWorkerInput).max(100).default([]),
  })
  .strict();
export type CreateDiaryEntryBody = z.infer<typeof createDiaryEntryBody>;

/**
 * PATCH /v1/farmers/me/diary/entries/:entryId
 *
 * `plotId` / `farmCropId` are NOT editable: moving an entry to a different
 * plot or crop cycle would re-attribute it to a different harvest, which is a
 * delete-and-recreate, not an edit. For the same reason its kind (BR-271: CROP
 * or FARM) is not editable: a `categoryKey` of the other kind is 422. `workers`, when present, REPLACES the
 * whole workforce set (BR-44c); when absent the set is left untouched.
 * Nullable fields accept `null` to clear them.
 */
export const updateDiaryEntryBody = z
  .object({
    categoryKey: taxonomyKey.optional(),
    subActivityKey: taxonomyKey.optional(),
    minutes: z.number().int('minutes must be a whole number').max(1440).optional(),
    /** Per-sub-activity structured details validated by the service (BR-267). */
    activityFields: z.record(z.unknown()).optional(),
    notes: z.string().max(2000).nullable().optional(),
    activityOn: isoDate.optional(),
    activityTime: isoTime.nullable().optional(),
    /** BR-272: UUID to attach/replace, or null to clear the entry's voice note. */
    voiceNoteUploadId: z.string().uuid('voiceNoteUploadId must be a UUID').nullable().optional(),
    workers: z.array(diaryWorkerInput).max(100).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' });
export type UpdateDiaryEntryBody = z.infer<typeof updateDiaryEntryBody>;

/** GET /v1/farmers/me/diary/entries — cursor pagination, same envelope as certifications. */
export const listDiaryEntriesQuery = z
  .object({
    date: isoDate.optional(),
    month: isoMonth.optional(),
    plotId: z.string().uuid('plotId must be a UUID').optional(),
    categoryKey: taxonomyKey.optional(),
    /** BR-271: one crop's entries only — never a FARM entry (they have no crop). */
    farmCropId: z.string().uuid('farmCropId must be a UUID').optional(),
    /** BR-271: CROP or FARM entries only; omitted = both. */
    appliesTo: diaryAppliesTo.optional(),
    addedOnBehalf: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListDiaryEntriesQuery = z.infer<typeof listDiaryEntriesQuery>;

/** GET /v1/farmers/me/diary/entries/calendar?month=YYYY-MM */
export const diaryCalendarQuery = z.object({ month: isoMonth }).strict();
export type DiaryCalendarQuery = z.infer<typeof diaryCalendarQuery>;

/**
 * POST /v1/farmers/me/diary/entries/:entryId/photos
 *
 * `storageKey` is the key the uploads module issued from `POST /uploads/sign`
 * (purpose DIARY_PHOTO). EXIF/GPS stripping (BR-16/BR-41) is the uploads
 * module's job, not this endpoint's — this only attaches the key, the same way
 * listings/goods-receipts accept already-uploaded photo keys.
 */
export const attachDiaryPhotoBody = z
  .object({
    storageKey: z
      .string()
      .min(1)
      .max(512)
      .regex(/^[a-z0-9_]+\/[A-Za-z0-9._-]+$/, 'storageKey must be a key issued by POST /uploads/sign'),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    sizeBytes: z.number().int().min(1).max(26_214_400),
  })
  .strict();
export type AttachDiaryPhotoBody = z.infer<typeof attachDiaryPhotoBody>;

// ---------------------------------------------------------------------------
// Admin taxonomy (BR-45)
// ---------------------------------------------------------------------------

export const createDiaryCategoryBody = z
  .object({
    key: taxonomyKey,
    name: z.string().trim().min(1).max(120),
    nameTa: z.string().trim().min(1).max(120).optional(),
    iconKey: z.string().trim().min(1).max(80).optional(),
    sortOrder: z.number().int().min(0).max(32767),
    /** BR-271: omitted = CROP (the column default). */
    appliesTo: diaryAppliesTo.optional(),
  })
  .strict();
export type CreateDiaryCategoryBody = z.infer<typeof createDiaryCategoryBody>;

export const updateDiaryCategoryBody = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    nameTa: z.string().trim().min(1).max(120).nullable().optional(),
    iconKey: z.string().trim().min(1).max(80).nullable().optional(),
    sortOrder: z.number().int().min(0).max(32767).optional(),
    isActive: z.boolean().optional(),
    /** BR-271: changed only when sent. Entries already filed keep their own kind. */
    appliesTo: diaryAppliesTo.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' });
export type UpdateDiaryCategoryBody = z.infer<typeof updateDiaryCategoryBody>;

/**
 * BR-258: the crop types an activity is limited to. On create, omitted = `[]` = available for
 * every crop. On update, omitted = leave the links alone; present = REPLACE them (`[]` clears).
 */
const diaryCropIds = z.array(z.string().uuid('cropIds must be UUIDs')).max(50);

export const createDiarySubActivityBody = z
  .object({
    key: taxonomyKey,
    name: z.string().trim().min(1).max(120),
    nameTa: z.string().trim().min(1).max(120).optional(),
    sortOrder: z.number().int().min(0).max(32767),
    cropIds: diaryCropIds.optional(),
  })
  .strict();
export type CreateDiarySubActivityBody = z.infer<typeof createDiarySubActivityBody>;

export const updateDiarySubActivityBody = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    nameTa: z.string().trim().min(1).max(120).nullable().optional(),
    sortOrder: z.number().int().min(0).max(32767).optional(),
    isActive: z.boolean().optional(),
    cropIds: diaryCropIds.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' });
export type UpdateDiarySubActivityBody = z.infer<typeof updateDiarySubActivityBody>;

/**
 * POST /v1/admin/diary/activities (BR-258): a category and its activities in one operation.
 *
 * No `key` or `sortOrder` on the activities and no `iconKey`/`sortOrder` on the category: the
 * service derives keys from the names and places new rows after the last existing one. The
 * category `key`, when given, names an EXISTING category to add to (it is never a new key).
 * `cropIds` is the same crop set for every activity in the request; `[]` = available for all crops.
 */
export const createDiaryActivitiesBody = z
  .object({
    category: z
      .object({
        name: z.string().trim().min(1).max(120),
        nameTa: z.string().trim().min(1).max(120).optional(),
        key: taxonomyKey.optional(),
        /**
         * BR-271: the kind of a NEW category (omitted = CROP). For an existing category it must
         * match that category's kind when sent (422 otherwise); change it with PATCH.
         */
        appliesTo: diaryAppliesTo.optional(),
      })
      .strict(),
    activities: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            nameTa: z.string().trim().min(1).max(120).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    cropIds: z.array(z.string().uuid('cropIds must be UUIDs')).max(50).default([]),
  })
  .strict();
export type CreateDiaryActivitiesBody = z.infer<typeof createDiaryActivitiesBody>;

// ---------------------------------------------------------------------------
// Responses — keep aligned with docs/openapi.yaml
// ---------------------------------------------------------------------------

export const diaryPlotResponse = z.object({
  id: z.string().uuid(),
  name: z.string(),
  areaAcres: z.number().nullable(),
});
export type DiaryPlotResponse = z.infer<typeof diaryPlotResponse>;

export const diaryActiveCropResponse = z.object({
  id: z.string().uuid(),
  cropName: z.string(),
  plantedOn: z.string().nullable(),
});
export type DiaryActiveCropResponse = z.infer<typeof diaryActiveCropResponse>;

export const diarySubActivityResponse = z.object({
  key: z.string(),
  categoryKey: z.string(),
  name: z.string(),
  nameTa: z.string().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
});
export type DiarySubActivityResponse = z.infer<typeof diarySubActivityResponse>;

/**
 * BR-258: a sub-activity as the taxonomy lists show it — the BR-45 shape plus the crop types it
 * is limited to. `cropIds: []` means available for every crop.
 */
export const diaryTaxonomySubActivityResponse = diarySubActivityResponse.extend({
  cropIds: z.array(z.string().uuid()),
});
export type DiaryTaxonomySubActivityResponse = z.infer<typeof diaryTaxonomySubActivityResponse>;

export const diaryCategoryResponse = z.object({
  key: z.string(),
  name: z.string(),
  nameTa: z.string().nullable(),
  iconKey: z.string().nullable(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
  /** BR-271: CROP or FARM. */
  appliesTo: diaryAppliesTo,
});
export type DiaryCategoryResponse = z.infer<typeof diaryCategoryResponse>;

export const adminDiaryCategoryResponse = diaryCategoryResponse.extend({
  subActivityCount: z.number().int(),
});
export type AdminDiaryCategoryResponse = z.infer<typeof adminDiaryCategoryResponse>;

export const adminDiaryCategoriesCounts = z.object({
  totalActivityTypes: z.number().int(),
  activeCategories: z.number().int(),
  totalSubActivities: z.number().int(),
  retiredActivities: z.number().int(),
});
export type AdminDiaryCategoriesCounts = z.infer<typeof adminDiaryCategoriesCounts>;

/**
 * BR-256: the whole taxonomy for the admin screen — every category (inactive
 * included) with its nested sub-activities. Strict all the way down so a field
 * added to an internal row cannot reach the wire unreviewed.
 */
export const adminDiaryTaxonomyListSchema = z
  .object({
    categories: z.array(
      diaryCategoryResponse.extend({ subActivities: z.array(diaryTaxonomySubActivityResponse.strict()) }).strict(),
    ),
  })
  .strict();
export type AdminDiaryTaxonomyList = z.infer<typeof adminDiaryTaxonomyListSchema>;

/** BR-146: the flat list with a sub-activity count per category, plus the summary counts. */
export const adminDiaryCategoriesSummaryResponse = z.object({
  items: z.array(adminDiaryCategoryResponse),
  totalActivityTypes: z.number().int(),
  activeCategories: z.number().int(),
  totalSubActivities: z.number().int(),
  retiredActivities: z.number().int(),
  counts: adminDiaryCategoriesCounts,
});
export type AdminDiaryCategoriesSummaryResponse = z.infer<typeof adminDiaryCategoriesSummaryResponse>;

/** GET /admin/diary/categories: the BR-146 summary, extended (never replaced) by the BR-256 nested taxonomy. */
export const adminDiaryCategoriesListResponse = adminDiaryCategoriesSummaryResponse
  .extend(adminDiaryTaxonomyListSchema.shape)
  .strict();
export type AdminDiaryCategoriesListResponse = z.infer<typeof adminDiaryCategoriesListResponse>;

export const diaryTaxonomyResponse = z.object({
  categories: z.array(
    diaryCategoryResponse.extend({ subActivities: z.array(diaryTaxonomySubActivityResponse) }),
  ),
});
export type DiaryTaxonomyResponse = z.infer<typeof diaryTaxonomyResponse>;

/** 201 of POST /v1/admin/diary/activities (BR-258). `created` says whether the category is new. */
export const createDiaryActivitiesResponse = z
  .object({
    category: diaryCategoryResponse.extend({ created: z.boolean() }).strict(),
    activities: z.array(diaryTaxonomySubActivityResponse.strict()),
  })
  .strict();
export type CreateDiaryActivitiesResponse = z.infer<typeof createDiaryActivitiesResponse>;

export const diaryWorkerResponse = z.object({
  id: z.string().uuid(),
  /** BR-273: the linked registered worker, or null for a typed worker. */
  workerId: z.string().uuid().nullable(),
  name: z.string(),
  role: z.string().nullable(),
  hoursWorked: z.number(),
  wageRatePaise: z.number().int(),
  paymentStatus: z.enum(workerPaymentStatuses),
});
export type DiaryWorkerResponse = z.infer<typeof diaryWorkerResponse>;

export const diaryPhotoResponse = z.object({
  id: z.string().uuid(),
  storageKey: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  createdAt: z.string(),
});
export type DiaryPhotoResponse = z.infer<typeof diaryPhotoResponse>;

/** Fields shared by the list summary and the full entry. */
const diaryEntryBase = z.object({
  id: z.string().uuid(),
  /** BR-271: null for a FARM entry logged without a location; always set for a CROP entry. */
  plotId: z.string().uuid().nullable(),
  plotName: z.string().nullable(),
  /** BR-271: null exactly when the entry is a FARM entry. */
  farmCropId: z.string().uuid().nullable(),
  /** The crop type's name (crop_master.name); null for a FARM entry. */
  cropName: z.string().nullable(),
  /** BR-271: CROP when the entry has a crop, FARM when it has none (read from the entry, not its category). */
  appliesTo: diaryAppliesTo,
  categoryKey: z.string(),
  subActivityKey: z.string(),
  minutes: z.number().int(),
  notes: z.string().nullable(),
  activityOn: z.string(),
  activityTime: z.string().nullable(),
  loggedAt: z.string(),
  /**
   * Integer paise, computed at read time as ROUND(SUM(hours_worked *
   * wage_rate_paise)) — never stored (BR-44).
   */
  totalLabourCostPaise: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  createdByAdminId: z.string().uuid().nullable(),
  createdByAdminName: z.string().nullable(),
  addedOnBehalf: z.boolean(),
});

export const diaryEntrySummaryResponse = diaryEntryBase.extend({
  voiceNoteDurationS: z.number().int().nullable(),
  workerCount: z.number().int(),
  photoCount: z.number().int(),
});
export type DiaryEntrySummaryResponse = z.infer<typeof diaryEntrySummaryResponse>;

export const diaryEntryResponse = diaryEntryBase.extend({
  activityFields: z.record(z.unknown()),
  voiceNoteUrl: z.string().url().nullable(),
  voiceNoteDurationS: z.number().int().nullable(),
  workers: z.array(diaryWorkerResponse),
  photos: z.array(diaryPhotoResponse),
});
export type DiaryEntryResponse = z.infer<typeof diaryEntryResponse>;

export const listDiaryEntriesResponse = z.object({
  items: z.array(diaryEntrySummaryResponse),
  page: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export type ListDiaryEntriesResponse = z.infer<typeof listDiaryEntriesResponse>;

export const diaryCalendarResponse = z.object({
  month: z.string(),
  days: z.array(z.object({ date: z.string(), entryCount: z.number().int() })),
});
export type DiaryCalendarResponse = z.infer<typeof diaryCalendarResponse>;
