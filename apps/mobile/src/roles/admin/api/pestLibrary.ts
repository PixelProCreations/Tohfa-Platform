/**
 * Admin pest library and treatment guides API
 * (apps/api/src/modules/pest/pest.admin-catalog.ts):
 *   GET  /admin/pest-library       pest.library.view
 *   POST /admin/pest-library       pest.library.manage   (409 CONFLICT on a duplicate name)
 *   GET  /admin/treatment-guides   pest.library.view     (active guides only)
 *   POST /admin/treatment-guides   pest.library.manage
 *
 * DTOs mirror the module's zod schemas and row mappers field for field. Both
 * lists are cursor-paged by id (`{ items, page }`).
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPost, type AdminWriteOptions } from './http';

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
  createdAt: string;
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
  crops?: string[] | undefined;
  season?: string | undefined;
  symptoms?: string[] | undefined;
  organicTreatments?: string[] | undefined;
  prevention?: string[] | undefined;
  recommendedTreatment?: string | undefined;
  intervalDays?: number | undefined;
  phiDays?: number | undefined;
}

/** `adminListPestLibraryQuery`; limit is 1-100, server default 20. */
export interface ListPestLibraryQuery {
  category?: string | undefined;
  cropId?: string | undefined;
  search?: string | undefined;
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
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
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
}

/** `listTreatmentGuidesQuery`; limit is 1-100, server default 20. */
export interface ListTreatmentGuidesQuery {
  pestId?: string | undefined;
  cropId?: string | undefined;
  method?: TreatmentMethod | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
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
