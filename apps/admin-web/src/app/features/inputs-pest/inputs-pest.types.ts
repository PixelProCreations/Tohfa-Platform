/**
 * DTOs of the approved inputs, pest library, treatment guide and weather risk note endpoints, field for field as the
 * Super Admin mobile client declares them (origin/Dev: roles/admin/api/{inputs,pestLibrary,inputsPestSummary}.ts;
 * docs/openapi.yaml). In every PATCH `null` clears an optional field and arrays replace; bodies are strict (a stray
 * key is a 422). None of these writes moves money, so none carries an Idempotency-Key.
 */

export interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/** The part of a `/admin/crop-master` row the crop pickers use. */
export interface CropOption {
  id: string;
  name: string;
  isActive: boolean;
}

// ─── Approved inputs (BR-235, BR-304, BR-305) ────────────────────────────────

export const INPUT_STATUSES = ['APPROVED', 'PENDING', 'INACTIVE'] as const;
export type InputStatus = (typeof INPUT_STATUSES)[number];

/** BR-304: the crop_inputs.input_type set. */
export const INPUT_TYPES = ['FERTILIZER', 'MANURE', 'BIO_INPUT', 'PESTICIDE', 'OTHER'] as const;
export type InputType = (typeof INPUT_TYPES)[number];

/** BR-304: the crop_inputs.unit set. */
export const INPUT_UNITS = ['KG', 'LITRE', 'GRAM', 'ML', 'BAG', 'TONNE', 'OTHER'] as const;
export type InputUnit = (typeof INPUT_UNITS)[number];

export interface SupportingDocDto {
  uploadId?: string | undefined;
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** `InputCatalogAdmin`, field for field. */
export interface ApprovedInputDto {
  id: string;
  code: string;
  name: string;
  /** Null only on a PENDING farmer request. */
  category: string | null;
  subcategory: string | null;
  farmingType: string | null;
  /** Null only on a PENDING farmer request. */
  manufacturer: string | null;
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
  supportingDocs: SupportingDocDto[];
  /** Admin-only. On a farmer request, the farmer's note. */
  referenceNote: string | null;
  statusReason: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  /** On a farmer request, the farmer's user id. */
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `InputCatalogCreateRequest` (strict: a stray key is a 422). */
export interface CreateApprovedInputBody {
  code: string;
  name: string;
  category: string;
  manufacturer: string;
  subcategory?: string | undefined;
  farmingType?: string | undefined;
  registrationId?: string | undefined;
  composition?: string | undefined;
  applicableCrops?: string[] | undefined;
  dosage?: string | undefined;
  applicationMethod?: string | undefined;
  inputType?: InputType | undefined;
  defaultUnit?: InputUnit | undefined;
  phiDays?: number | undefined;
  nitrogenPct?: number | undefined;
  phosphorusPct?: number | undefined;
  potassiumPct?: number | undefined;
  status?: InputStatus | undefined;
  referenceNote?: string | undefined;
  statusReason?: string | undefined;
  supportingDocs?: SupportingDocDto[] | undefined;
}

/** `InputCatalogUpdateRequest`: at least one key; `null` clears a nullable field. */
export interface UpdateApprovedInputBody {
  code?: string | undefined;
  name?: string | undefined;
  /** Cannot be cleared. */
  category?: string | undefined;
  /** Cannot be cleared. */
  manufacturer?: string | undefined;
  subcategory?: string | null | undefined;
  farmingType?: string | null | undefined;
  registrationId?: string | null | undefined;
  composition?: string | null | undefined;
  applicableCrops?: string[] | undefined;
  dosage?: string | null | undefined;
  applicationMethod?: string | null | undefined;
  inputType?: InputType | null | undefined;
  defaultUnit?: InputUnit | null | undefined;
  phiDays?: number | null | undefined;
  nitrogenPct?: number | null | undefined;
  phosphorusPct?: number | null | undefined;
  potassiumPct?: number | null | undefined;
  status?: InputStatus | undefined;
  referenceNote?: string | null | undefined;
  statusReason?: string | null | undefined;
  supportingDocs?: SupportingDocDto[] | undefined;
}

export interface ListAdminInputsQuery {
  status?: InputStatus | undefined;
  category?: string | undefined;
  search?: string | undefined;
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
}

// ─── Pest library, treatment guides, weather risk notes (BR-308, BR-309, BR-310) ───

/** `treatmentMethods` in pest.admin-catalog.ts. */
export type TreatmentMethod =
  | 'organic'
  | 'chemical'
  | 'biological'
  | 'cultural'
  | 'preventive'
  | 'curative'
  | 'integrated_pest_management'
  | 'nutritional'
  | 'organic_treatment';

/** One `pest_library` row as the admin list returns it. */
export interface PestLibraryItem {
  id: string;
  name: string;
  scientificName: string | null;
  category: string;
  riskLevel: string;
  crops: string[];
  season: string | null;
  symptoms: string[];
  organicTreatments: string[];
  prevention: string[];
  recommendedTreatment: string | null;
  intervalDays: number | null;
  phiDays: number | null;
  /** Crop master ids linked to this pest (BR-308); `crops` carries their names. */
  cropIds: string[];
  /** False once retired; only listed with includeInactive=true. */
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * `createAdminPestBody` (strict: a stray field is a 422). The server defaults
 * riskLevel to 'Medium' and the arrays to [] when omitted.
 */
export interface CreatePestDto {
  name: string;
  scientificName?: string | undefined;
  category: string;
  riskLevel?: string | undefined;
  /** Legacy crop names. Send EITHER crops OR cropIds, never both (422). */
  crops?: string[] | undefined;
  /** Crop master ids (preferred). */
  cropIds?: string[] | undefined;
  season?: string | undefined;
  symptoms?: string[] | undefined;
  organicTreatments?: string[] | undefined;
  prevention?: string[] | undefined;
  recommendedTreatment?: string | undefined;
  intervalDays?: number | undefined;
  phiDays?: number | undefined;
}

/** `updateAdminPestBody`: at least one key; `null` clears an optional field; arrays replace. */
export interface UpdatePestDto {
  name?: string | undefined;
  scientificName?: string | null | undefined;
  category?: string | undefined;
  riskLevel?: string | undefined;
  crops?: string[] | undefined;
  cropIds?: string[] | undefined;
  season?: string | null | undefined;
  symptoms?: string[] | undefined;
  organicTreatments?: string[] | undefined;
  prevention?: string[] | undefined;
  recommendedTreatment?: string | null | undefined;
  intervalDays?: number | null | undefined;
  phiDays?: number | null | undefined;
  /** false retires, true reactivates. */
  isActive?: boolean | undefined;
}

/** `adminListPestLibraryQuery`; limit is 1-100, server default 20. */
export interface ListPestLibraryQuery {
  category?: string | undefined;
  cropId?: string | undefined;
  search?: string | undefined;
  /** Retired entries are listed only when true. */
  includeInactive?: boolean | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** `TreatmentGuideView`. */
export interface TreatmentGuideView {
  id: string;
  pestId: string | null;
  cropId: string | null;
  cropName: string | null;
  title: string;
  method: TreatmentMethod | string;
  summary: string;
  dosage: string | null;
  applicationSteps: string[];
  phiDays: number | null;
  safetyNotes: string | null;
  /** Linked approved input (BR-309). */
  inputId: string | null;
  growingStage: string | null;
  frequency: string | null;
  restrictions: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `createTreatmentGuideBody` (strict). applicationSteps defaults to [] server-side. */
export interface CreateTreatmentGuideDto {
  pestId?: string | undefined;
  cropId?: string | undefined;
  cropName?: string | undefined;
  title: string;
  method: TreatmentMethod;
  summary: string;
  dosage?: string | undefined;
  applicationSteps?: string[] | undefined;
  phiDays?: number | undefined;
  safetyNotes?: string | undefined;
  inputId?: string | undefined;
  growingStage?: string | undefined;
  frequency?: string | undefined;
  restrictions?: string | undefined;
}

/** `updateTreatmentGuideBody`: at least one key; `null` clears an optional field. */
export interface UpdateTreatmentGuideDto {
  pestId?: string | null | undefined;
  cropId?: string | null | undefined;
  cropName?: string | null | undefined;
  title?: string | undefined;
  method?: TreatmentMethod | undefined;
  summary?: string | undefined;
  dosage?: string | null | undefined;
  applicationSteps?: string[] | undefined;
  phiDays?: number | null | undefined;
  safetyNotes?: string | null | undefined;
  inputId?: string | null | undefined;
  growingStage?: string | null | undefined;
  frequency?: string | null | undefined;
  restrictions?: string | null | undefined;
  /** false retires, true reactivates. */
  isActive?: boolean | undefined;
}

/** `listTreatmentGuidesQuery`; limit is 1-100, server default 20. */
export interface ListTreatmentGuidesQuery {
  pestId?: string | undefined;
  cropId?: string | undefined;
  method?: TreatmentMethod | undefined;
  /** Retired guides are listed only when true. */
  includeInactive?: boolean | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** One `weather_risk_notes` row as the admin list returns it (BR-310). Dates are YYYY-MM-DD. */
export interface WeatherRiskNoteView {
  id: string;
  region: string;
  note: string;
  /** Free text (no enum). */
  riskLevel: string | null;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `createWeatherRiskNoteBody` (strict). validFrom <= validUntil is checked by the server. */
export interface CreateWeatherRiskNoteDto {
  region: string;
  note: string;
  riskLevel?: string | undefined;
  validFrom?: string | undefined;
  validUntil?: string | undefined;
}

/** `updateWeatherRiskNoteBody`: at least one key; `null` clears an optional field. */
export interface UpdateWeatherRiskNoteDto {
  region?: string | undefined;
  note?: string | undefined;
  riskLevel?: string | null | undefined;
  validFrom?: string | null | undefined;
  validUntil?: string | null | undefined;
  /** false retires, true reactivates. */
  isActive?: boolean | undefined;
}

// ─── Home summaries (BR-312) ─────────────────────────────────────────────────

export interface InputsSummaryRecentDto {
  id: string;
  code: string;
  name: string;
  status: InputStatus;
  updatedAt: string;
}

export interface InputsSummaryDto {
  total: number;
  approved: number;
  pending: number;
  /** INACTIVE only: an input has no expiry date, so nothing is inferred from time. */
  inactive: number;
  /** The two most recently changed rows, newest first. */
  recent: InputsSummaryRecentDto[];
  /** The newest PENDING row (a farmer request), or null when none waits. */
  latestPending: { id: string; name: string; createdAt: string } | null;
}

export interface PestSummaryRecentDto {
  id: string;
  name: string;
  category: string;
  riskLevel: string;
  cropCount: number;
  updatedAt: string;
}

export interface PestLibrarySummaryDto {
  /** Active pest library entries. */
  pests: number;
  /** Active treatment guides. */
  guides: number;
  recentPests: PestSummaryRecentDto[];
}
