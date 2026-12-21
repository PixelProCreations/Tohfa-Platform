/**
 * Admin approved inputs catalogue API (BR-235, BR-304, BR-305; docs/openapi.yaml
 * `InputCatalogAdmin`, `InputCatalogCreateRequest`, `InputCatalogUpdateRequest`):
 * - GET    /v1/admin/inputs?status=&category=&search=&cursor=&limit=   inputs.catalog.view
 * - GET    /v1/admin/inputs/:id                                         inputs.catalog.view
 * - POST   /v1/admin/inputs                                             inputs.catalog.manage
 * - PATCH  /v1/admin/inputs/:id                                         inputs.catalog.manage
 * - DELETE /v1/admin/inputs/:id                                         inputs.catalog.manage
 *
 * A farmer's request for a missing input (BR-305) is a PENDING row whose `createdBy` is the
 * farmer and whose `referenceNote` is the farmer's note; `category` and `manufacturer` may be
 * null until an admin completes them. Approving is PATCH {status: 'APPROVED'} and rejecting is
 * PATCH {status: 'INACTIVE', statusReason}; either one 422s unless the row ends up with both a
 * category and a manufacturer (BR-305 rule 4).
 *
 * In every PATCH `null` clears an optional field. None of these writes moves money, so none
 * sends an Idempotency-Key. No UI imports.
 */
import type { Page } from '../../../shell/api/pagination';
import { adminDelete, adminGet, adminPatch, adminPost } from './http';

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

export function listAdminInputs(query: ListAdminInputsQuery = {}, signal?: AbortSignal): Promise<Page<ApprovedInputDto>> {
  return adminGet<Page<ApprovedInputDto>>('/v1/admin/inputs', { ...query }, signal);
}

export function getAdminInput(inputId: string, signal?: AbortSignal): Promise<ApprovedInputDto> {
  return adminGet<ApprovedInputDto>(`/v1/admin/inputs/${encodeURIComponent(inputId)}`, undefined, signal);
}

export function createAdminInput(body: CreateApprovedInputBody): Promise<ApprovedInputDto> {
  return adminPost<ApprovedInputDto>('/v1/admin/inputs', body);
}

export function updateAdminInput(inputId: string, body: UpdateApprovedInputBody): Promise<ApprovedInputDto> {
  return adminPatch<ApprovedInputDto>(`/v1/admin/inputs/${encodeURIComponent(inputId)}`, body);
}

export function deleteAdminInput(inputId: string): Promise<void> {
  return adminDelete(`/v1/admin/inputs/${encodeURIComponent(inputId)}`);
}
