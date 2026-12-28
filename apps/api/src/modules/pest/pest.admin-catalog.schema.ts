/**
 * pest.admin-catalog.schema — Zod request schemas for the admin reference
 * tools: the pest master (BR-308), treatment guides (BR-309) and weather risk
 * notes (BR-310). Shapes mirror docs/openapi.yaml (`/admin/pest-library`,
 * `/admin/treatment-guides`, `/admin/weather-risk-notes`).
 *
 * Bodies are `.strict()`: a server-owned column (`createdBy`, `updatedBy`,
 * `deletedAt`) sent by a client is rejected, never silently ignored. PATCH
 * bodies accept `null` only on optional fields, so a required field can never
 * be cleared; they must carry at least one field.
 */
import { z } from 'zod';

/** Same 'true' | 'false' query convention as catalog-options.schema.ts. */
const booleanQuery = z.enum(['true', 'false']).transform((v) => v === 'true');

/** A real calendar date, not just the YYYY-MM-DD shape: '2026-02-30' would otherwise reach Postgres and 500. */
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .refine((v) => {
    const parsed = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
  }, 'Date must be a real calendar date');

const atLeastOneField = (b: Record<string, unknown>) => Object.keys(b).length > 0;
const AT_LEAST_ONE = { message: 'At least one field must be supplied' };

export const pestIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

// ---------------------------------------------------------------------------
// pest master (BR-308)
// ---------------------------------------------------------------------------

export const adminListPestLibraryQuery = z
  .object({
    category: z.string().trim().min(1).max(80).optional(),
    cropId: z.string().uuid().optional(),
    search: z.string().trim().min(1).max(120).optional(),
    /** Retired entries are listed only when `true` (BR-308 rule 2). */
    includeInactive: booleanQuery.default('false'),
    cursor: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type AdminListPestLibraryQuery = z.infer<typeof adminListPestLibraryQuery>;

const pestFields = {
  name: z.string().trim().min(2).max(160),
  scientificName: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(80),
  riskLevel: z.string().trim().min(1).max(40),
  crops: z.array(z.string().trim().min(1).max(80)).max(50),
  cropIds: z.array(z.string().uuid()).max(50),
  season: z.string().trim().min(1).max(80),
  symptoms: z.array(z.string().trim().min(1).max(300)).max(50),
  organicTreatments: z.array(z.string().trim().min(1).max(300)).max(50),
  prevention: z.array(z.string().trim().min(1).max(300)).max(50),
  recommendedTreatment: z.string().trim().min(1).max(500),
  intervalDays: z.number().int().min(0).max(365),
  phiDays: z.number().int().min(0).max(365),
};

/**
 * `crops` (legacy names) and `cropIds` (crop master ids) are both optional and
 * have NO default: the service must be able to tell "sent both" (422) from
 * "sent one" — a default of [] would make every body look like it sent `crops`.
 */
export const createAdminPestBody = z
  .object({
    name: pestFields.name,
    scientificName: pestFields.scientificName.optional(),
    category: pestFields.category,
    riskLevel: pestFields.riskLevel.default('Medium'),
    crops: pestFields.crops.optional(),
    cropIds: pestFields.cropIds.optional(),
    season: pestFields.season.optional(),
    symptoms: pestFields.symptoms.default([]),
    organicTreatments: pestFields.organicTreatments.default([]),
    prevention: pestFields.prevention.default([]),
    recommendedTreatment: pestFields.recommendedTreatment.optional(),
    intervalDays: pestFields.intervalDays.optional(),
    phiDays: pestFields.phiDays.optional(),
  })
  .strict();
export type CreateAdminPestBody = z.infer<typeof createAdminPestBody>;

/** PATCH /admin/pest-library/{id}: any create field; `null` clears an optional one; arrays replace. */
export const updateAdminPestBody = z
  .object({
    name: pestFields.name.optional(),
    scientificName: pestFields.scientificName.nullable().optional(),
    category: pestFields.category.optional(),
    riskLevel: pestFields.riskLevel.optional(),
    crops: pestFields.crops.optional(),
    cropIds: pestFields.cropIds.optional(),
    season: pestFields.season.nullable().optional(),
    symptoms: pestFields.symptoms.optional(),
    organicTreatments: pestFields.organicTreatments.optional(),
    prevention: pestFields.prevention.optional(),
    recommendedTreatment: pestFields.recommendedTreatment.nullable().optional(),
    intervalDays: pestFields.intervalDays.nullable().optional(),
    phiDays: pestFields.phiDays.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(atLeastOneField, AT_LEAST_ONE);
export type UpdateAdminPestBody = z.infer<typeof updateAdminPestBody>;

// ---------------------------------------------------------------------------
// treatment guides (BR-309)
// ---------------------------------------------------------------------------

export const treatmentMethods = [
  'organic',
  'chemical',
  'biological',
  'cultural',
  'preventive',
  'curative',
  'integrated_pest_management',
  'nutritional',
  'organic_treatment',
] as const;

export const listTreatmentGuidesQuery = z
  .object({
    pestId: z.string().uuid().optional(),
    cropId: z.string().uuid().optional(),
    method: z.enum(treatmentMethods).optional(),
    /** Retired guides are listed only when `true` (BR-309 rule 2); the default stays active-only. */
    includeInactive: booleanQuery.default('false'),
    cursor: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListTreatmentGuidesQuery = z.infer<typeof listTreatmentGuidesQuery>;

const guideFields = {
  pestId: z.string().uuid(),
  cropId: z.string().uuid(),
  cropName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(2).max(200),
  method: z.enum(treatmentMethods),
  summary: z.string().trim().min(3).max(2000),
  dosage: z.string().trim().min(1).max(200),
  applicationSteps: z.array(z.string().trim().min(1).max(500)).max(25),
  phiDays: z.number().int().min(0).max(365),
  safetyNotes: z.string().trim().min(1).max(1000),
  inputId: z.string().uuid(),
  growingStage: z.string().trim().min(1).max(120),
  frequency: z.string().trim().min(1).max(200),
  restrictions: z.string().trim().min(1).max(1000),
};

export const createTreatmentGuideBody = z
  .object({
    pestId: guideFields.pestId.optional(),
    cropId: guideFields.cropId.optional(),
    cropName: guideFields.cropName.optional(),
    title: guideFields.title,
    method: guideFields.method,
    summary: guideFields.summary,
    dosage: guideFields.dosage.optional(),
    applicationSteps: guideFields.applicationSteps.default([]),
    phiDays: guideFields.phiDays.optional(),
    safetyNotes: guideFields.safetyNotes.optional(),
    inputId: guideFields.inputId.optional(),
    growingStage: guideFields.growingStage.optional(),
    frequency: guideFields.frequency.optional(),
    restrictions: guideFields.restrictions.optional(),
  })
  .strict();
export type CreateTreatmentGuideBody = z.infer<typeof createTreatmentGuideBody>;

export const treatmentGuideIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

export const updateTreatmentGuideBody = z
  .object({
    pestId: guideFields.pestId.nullable().optional(),
    cropId: guideFields.cropId.nullable().optional(),
    cropName: guideFields.cropName.nullable().optional(),
    title: guideFields.title.optional(),
    method: guideFields.method.optional(),
    summary: guideFields.summary.optional(),
    dosage: guideFields.dosage.nullable().optional(),
    applicationSteps: guideFields.applicationSteps.optional(),
    phiDays: guideFields.phiDays.nullable().optional(),
    safetyNotes: guideFields.safetyNotes.nullable().optional(),
    inputId: guideFields.inputId.nullable().optional(),
    growingStage: guideFields.growingStage.nullable().optional(),
    frequency: guideFields.frequency.nullable().optional(),
    restrictions: guideFields.restrictions.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(atLeastOneField, AT_LEAST_ONE);
export type UpdateTreatmentGuideBody = z.infer<typeof updateTreatmentGuideBody>;

// ---------------------------------------------------------------------------
// weather risk notes (BR-310)
// ---------------------------------------------------------------------------

export const weatherRiskNoteIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

const noteFields = {
  region: z.string().trim().min(1).max(120),
  note: z.string().trim().min(1).max(2000),
  riskLevel: z.string().trim().min(1).max(40),
  validFrom: calendarDate,
  validUntil: calendarDate,
};

/** The window order (validFrom <= validUntil) is checked in the service, so PATCH can check the merged row. */
export const createWeatherRiskNoteBody = z
  .object({
    region: noteFields.region,
    note: noteFields.note,
    riskLevel: noteFields.riskLevel.optional(),
    validFrom: noteFields.validFrom.optional(),
    validUntil: noteFields.validUntil.optional(),
  })
  .strict();
export type CreateWeatherRiskNoteBody = z.infer<typeof createWeatherRiskNoteBody>;

export const updateWeatherRiskNoteBody = z
  .object({
    region: noteFields.region.optional(),
    note: noteFields.note.optional(),
    riskLevel: noteFields.riskLevel.nullable().optional(),
    validFrom: noteFields.validFrom.nullable().optional(),
    validUntil: noteFields.validUntil.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(atLeastOneField, AT_LEAST_ONE);
export type UpdateWeatherRiskNoteBody = z.infer<typeof updateWeatherRiskNoteBody>;

// ---------------------------------------------------------------------------
// admin home summary (BR-312)
// ---------------------------------------------------------------------------

/**
 * GET /admin/pest-library/summary. Exact counts of ACTIVE pests and ACTIVE guides plus the latest
 * active pests. Strict and explicit: the summary is not a second copy of the list item, so no
 * symptom, treatment or audit column can ride along.
 */
export const pestSummaryResponse = z
  .object({
    pests: z.number().int().min(0),
    guides: z.number().int().min(0),
    recentPests: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string(),
            category: z.string(),
            riskLevel: z.string(),
            cropCount: z.number().int().min(0),
            updatedAt: z.string(),
          })
          .strict(),
      )
      .max(2),
  })
  .strict();
export type PestSummaryResponse = z.infer<typeof pestSummaryResponse>;
