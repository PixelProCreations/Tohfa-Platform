/**
 * Admin pest library, treatment guides and weather risk notes API
 * (apps/api/src/modules/pest/pest.admin-catalog.ts; BR-308, BR-309, BR-310):
 *   GET   /admin/pest-library            pest.library.view     (?includeInactive=true lists retired ones)
 *   POST  /admin/pest-library            pest.library.manage   (409 CONFLICT on a duplicate name)
 *   PATCH /admin/pest-library/{id}       pest.library.manage   (any field, cropIds, isActive = retire/reactivate)
 *   GET   /admin/treatment-guides        pest.library.view     (?includeInactive=true lists retired ones)
 *   POST  /admin/treatment-guides        pest.library.manage
 *   PATCH /admin/treatment-guides/{id}   pest.library.manage   (any field plus isActive)
 *   GET   /admin/weather-risk-notes      pest.library.manage   ({ items }, retired included)
 *   POST  /admin/weather-risk-notes      pest.library.manage
 *   PATCH /admin/weather-risk-notes/{id} pest.library.manage   (any field plus isActive)
 *
 * There is no hard delete: retiring is PATCH {isActive: false}. In every PATCH `null` clears an
 * optional field and arrays replace. Bodies are strict on the server: a stray key is a 422.
 *
 * DTOs mirror the module's zod schemas and row mappers field for field. Both
 * lists are cursor-paged by id (`{ items, page }`).
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPatch, adminPost, type AdminWriteOptions } from './http';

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

export function listPestLibrary(
  query: ListPestLibraryQuery = {},
  signal?: AbortSignal,
): Promise<Page<PestLibraryItem>> {
  return adminGet<Page<PestLibraryItem>>('/admin/pest-library', { ...query }, signal);
}

export function createPest(body: CreatePestDto, options?: AdminWriteOptions): Promise<PestLibraryItem> {
  return adminPost<PestLibraryItem>('/admin/pest-library', body, options);
}

export function listTreatmentGuides(
  query: ListTreatmentGuidesQuery = {},
  signal?: AbortSignal,
): Promise<Page<TreatmentGuideView>> {
  return adminGet<Page<TreatmentGuideView>>('/admin/treatment-guides', { ...query }, signal);
}

export function createTreatmentGuide(
  body: CreateTreatmentGuideDto,
  options?: AdminWriteOptions,
): Promise<TreatmentGuideView> {
  return adminPost<TreatmentGuideView>('/admin/treatment-guides', body, options);
}

export function updatePest(id: string, body: UpdatePestDto, options?: AdminWriteOptions): Promise<PestLibraryItem> {
  return adminPatch<PestLibraryItem>(`/admin/pest-library/${encodeURIComponent(id)}`, body, options);
}

export function updateTreatmentGuide(
  id: string,
  body: UpdateTreatmentGuideDto,
  options?: AdminWriteOptions,
): Promise<TreatmentGuideView> {
  return adminPatch<TreatmentGuideView>(`/admin/treatment-guides/${encodeURIComponent(id)}`, body, options);
}

export function listWeatherRiskNotes(signal?: AbortSignal): Promise<{ items: WeatherRiskNoteView[] }> {
  return adminGet<{ items: WeatherRiskNoteView[] }>('/admin/weather-risk-notes', undefined, signal);
}

export function createWeatherRiskNote(
  body: CreateWeatherRiskNoteDto,
  options?: AdminWriteOptions,
): Promise<WeatherRiskNoteView> {
  return adminPost<WeatherRiskNoteView>('/admin/weather-risk-notes', body, options);
}

export function updateWeatherRiskNote(
  id: string,
  body: UpdateWeatherRiskNoteDto,
  options?: AdminWriteOptions,
): Promise<WeatherRiskNoteView> {
  return adminPatch<WeatherRiskNoteView>(`/admin/weather-risk-notes/${encodeURIComponent(id)}`, body, options);
}
