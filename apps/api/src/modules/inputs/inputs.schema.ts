import { z } from 'zod';

export const inputStatuses = ['APPROVED', 'PENDING', 'INACTIVE'] as const;
export type InputStatus = (typeof inputStatuses)[number];

/** BR-304: the crop_inputs.input_type set (approved_inputs_input_type_chk, migration 0255). */
export const inputTypes = ['FERTILIZER', 'MANURE', 'BIO_INPUT', 'PESTICIDE', 'OTHER'] as const;
export type InputType = (typeof inputTypes)[number];

/** BR-304: the crop_inputs.unit set (approved_inputs_default_unit_chk, migration 0255). */
export const inputUnits = ['KG', 'LITRE', 'GRAM', 'ML', 'BAG', 'TONNE', 'OTHER'] as const;
export type InputUnit = (typeof inputUnits)[number];

/**
 * BR-304 / BR-56: an N, P or K percentage, 0-100, at most two decimals (numeric(5,2): the column
 * would otherwise round silently). The N+P+K <= 100 total is checked by the service, on create and
 * on the merged row of a PATCH.
 */
const npkPct = z.number().min(0).max(100).multipleOf(0.01);
const phiDays = z.number().int().min(0).max(365);

export const inputIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

export const supportingDocSchema = z
  .object({
    uploadId: z.string().uuid().optional(),
    storageKey: z.string().trim().min(1).max(512),
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(120),
    sizeBytes: z.number().int().positive(),
  })
  .strict();
export type SupportingDoc = z.infer<typeof supportingDocSchema>;

export const listInputsQuery = z
  .object({
    status: z.enum(inputStatuses).optional(),
    category: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListInputsQuery = z.infer<typeof listInputsQuery>;

export const createInputBody = z
  .object({
    code: z.string().trim().min(2).max(60),
    name: z.string().trim().min(2).max(200),
    category: z.string().trim().min(2).max(120),
    subcategory: z.string().trim().min(1).max(120).optional(),
    farmingType: z.string().trim().min(1).max(80).optional(),
    manufacturer: z.string().trim().min(1).max(200),
    registrationId: z.string().trim().min(1).max(120).optional(),
    composition: z.string().trim().max(2000).optional(),
    applicableCrops: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
    dosage: z.string().trim().max(500).optional(),
    applicationMethod: z.string().trim().max(500).optional(),
    inputType: z.enum(inputTypes).optional(),
    defaultUnit: z.enum(inputUnits).optional(),
    phiDays: phiDays.optional(),
    nitrogenPct: npkPct.optional(),
    phosphorusPct: npkPct.optional(),
    potassiumPct: npkPct.optional(),
    status: z.enum(inputStatuses).default('PENDING'),
    referenceNote: z.string().trim().max(2000).optional(),
    statusReason: z.string().trim().max(500).optional(),
    supportingDocs: z.array(supportingDocSchema).max(20).default([]),
  })
  .strict();
export type CreateInputBody = z.infer<typeof createInputBody>;

export const updateInputBody = z
  .object({
    code: z.string().trim().min(2).max(60).optional(),
    name: z.string().trim().min(2).max(200).optional(),
    category: z.string().trim().min(2).max(120).optional(),
    subcategory: z.string().trim().min(1).max(120).nullable().optional(),
    farmingType: z.string().trim().min(1).max(80).nullable().optional(),
    manufacturer: z.string().trim().min(1).max(200).optional(),
    registrationId: z.string().trim().min(1).max(120).nullable().optional(),
    composition: z.string().trim().max(2000).nullable().optional(),
    applicableCrops: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
    dosage: z.string().trim().max(500).nullable().optional(),
    applicationMethod: z.string().trim().max(500).nullable().optional(),
    inputType: z.enum(inputTypes).nullable().optional(),
    defaultUnit: z.enum(inputUnits).nullable().optional(),
    phiDays: phiDays.nullable().optional(),
    nitrogenPct: npkPct.nullable().optional(),
    phosphorusPct: npkPct.nullable().optional(),
    potassiumPct: npkPct.nullable().optional(),
    status: z.enum(inputStatuses).optional(),
    referenceNote: z.string().trim().max(2000).nullable().optional(),
    statusReason: z.string().trim().max(500).nullable().optional(),
    supportingDocs: z.array(supportingDocSchema).max(20).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: 'At least one field must be supplied' });
export type UpdateInputBody = z.infer<typeof updateInputBody>;

/**
 * BR-304 rule 5: the farmer item is an explicit allow-list (`.strict()`), never the admin row
 * minus some fields, so a column added to approved_inputs cannot reach a farmer by accident. It
 * never carries referenceNote, statusReason, supportingDocs, approvedBy/At or createdBy/updatedBy.
 * category and manufacturer are non-null here: only APPROVED rows are served, and an APPROVED
 * row always has both (approved_inputs_complete_unless_pending_chk).
 */
export const publicInputResponse = z
  .object({
    id: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    category: z.string(),
    subcategory: z.string().nullable(),
    farmingType: z.string().nullable(),
    manufacturer: z.string(),
    registrationId: z.string().nullable(),
    composition: z.string().nullable(),
    applicableCrops: z.array(z.string()),
    dosage: z.string().nullable(),
    applicationMethod: z.string().nullable(),
    inputType: z.enum(inputTypes).nullable(),
    defaultUnit: z.enum(inputUnits).nullable(),
    phiDays: z.number().int().nullable(),
    nitrogenPct: z.number().nullable(),
    phosphorusPct: z.number().nullable(),
    potassiumPct: z.number().nullable(),
    status: z.enum(inputStatuses),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type PublicInputResponse = z.infer<typeof publicInputResponse>;

/**
 * The admin item. category and manufacturer are null on a farmer's PENDING request (BR-305 rule
 * 4) until an admin completes them.
 */
export const adminInputResponse = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  subcategory: z.string().nullable(),
  farmingType: z.string().nullable(),
  manufacturer: z.string().nullable(),
  registrationId: z.string().nullable(),
  composition: z.string().nullable(),
  applicableCrops: z.array(z.string()),
  dosage: z.string().nullable(),
  applicationMethod: z.string().nullable(),
  inputType: z.enum(inputTypes).nullable(),
  defaultUnit: z.enum(inputUnits).nullable(),
  phiDays: z.number().int().nullable(),
  nitrogenPct: z.number().nullable(),
  phosphorusPct: z.number().nullable(),
  potassiumPct: z.number().nullable(),
  status: z.enum(inputStatuses),
  supportingDocs: z.array(supportingDocSchema),
  referenceNote: z.string().nullable(),
  statusReason: z.string().nullable(),
  approvedBy: z.string().uuid().nullable(),
  approvedAt: z.string().nullable(),
  createdBy: z.string().uuid().nullable(),
  updatedBy: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminInputResponse = z.infer<typeof adminInputResponse>;

// ---------------------------------------------------------------------------
// BR-305: farmer requests for a missing input (/v1/inputs/suggestions)
// ---------------------------------------------------------------------------

/**
 * POST /v1/inputs/suggestions. Only what a farmer knows. `.strict()`: a body cannot carry
 * `status`, `code` or `category`, so a request can never ask to be APPROVED (rule 1).
 */
export const createInputSuggestionBody = z
  .object({
    name: z.string().trim().min(2).max(200),
    inputType: z.enum(inputTypes).optional(),
    manufacturer: z.string().trim().min(1).max(200).optional(),
    composition: z.string().trim().max(2000).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type CreateInputSuggestionBody = z.infer<typeof createInputSuggestionBody>;

/** One request as the farmer sees it (rule 6): no admin reason, note or documents. */
export const inputSuggestionResponse = z
  .object({
    id: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    inputType: z.enum(inputTypes).nullable(),
    status: z.enum(inputStatuses),
    createdAt: z.string(),
  })
  .strict();
export type InputSuggestionResponse = z.infer<typeof inputSuggestionResponse>;

export const inputSuggestionList = z.object({ items: z.array(inputSuggestionResponse) }).strict();
export type InputSuggestionList = z.infer<typeof inputSuggestionList>;

/**
 * BR-312: GET /v1/admin/inputs/summary. Exact counts over the live (not deleted) catalogue plus the
 * two most recently changed rows and the newest farmer request still waiting. `.strict()` and an
 * explicit field list: an admin-only column (referenceNote, createdBy, statusReason) cannot ride
 * along into a summary that a lower-scope viewer also reads.
 */
export const inputsSummaryRecent = z
  .object({
    id: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    status: z.enum(inputStatuses),
    updatedAt: z.string(),
  })
  .strict();

export const inputsSummaryResponse = z
  .object({
    total: z.number().int().min(0),
    approved: z.number().int().min(0),
    pending: z.number().int().min(0),
    inactive: z.number().int().min(0),
    recent: z.array(inputsSummaryRecent).max(2),
    latestPending: z
      .object({ id: z.string().uuid(), name: z.string(), createdAt: z.string() })
      .strict()
      .nullable(),
  })
  .strict();
export type InputsSummaryResponse = z.infer<typeof inputsSummaryResponse>;
