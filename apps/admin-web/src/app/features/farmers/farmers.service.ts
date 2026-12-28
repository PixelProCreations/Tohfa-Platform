/**
 * Farmers Management API, wired exactly as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/farmers.ts, farmerStatus.ts, zones.ts, auditLog.ts):
 *
 *   GET   /v1/admin/farmers                  q, status, zoneId, ratingTier, cursor, limit   farmer.profile.view_all
 *   GET   /v1/admin/farmers/summary                                            farmer.profile.view_all
 *   GET   /v1/admin/farmers/{id}                                               farmer.profile.view_all
 *   PATCH /v1/admin/farmers/{id}                                               farmer.profile.edit (+ edit_locked_field)
 *   POST  /v1/admin/farmers                                                    createAdminFarmer
 *   POST  /v1/admin/farmers/{id}/status      {action, reason, note?}           farmer status change
 *   GET   /v1/admin/farmers/{id}/documents                                     farmer.document.view
 *   GET   /v1/admin/zones?status=ACTIVE                                        zone.view
 *   GET   /v1/admin/audit-log?entityType=farmer&entityId=                      auditlog.view
 *
 * None moves money, so none carries an Idempotency-Key. `toggleMarketBlock` and `remove` have no
 * mobile or openapi endpoint; they fail with status 501 instead of faking success. Auth headers
 * and problem+json errors come from core/auth.interceptor. Mapping lives in farmers.logic.ts.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, throwError, type Observable } from 'rxjs';
import {
  listQueryParams,
  matchesClientFilters,
  toDetail,
  toListItem,
  toSummary,
  type AdminFarmerDetailDto,
  type AdminFarmerListItemDto,
} from './farmers.logic';

/** Mirrors docs/openapi.yaml `AdminFarmerAccountStatus` (`users.status`). */
export type AdminFarmerAccountStatus = 'PENDING' | 'ACTIVE' | 'DISABLED';

/** Mirrors docs/openapi.yaml `AdminFarmerRatingTierCode` (BR-04). */
export type AdminFarmerRatingTierCode = 'POOR' | 'MODERATE' | 'GOOD' | 'EXCELLENT';

export type AdminFarmerKycStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export type AdminFarmerFarmingMethod = 'Natural' | 'Organic' | 'Biodynamic';

export type AdminFarmerCertificationBadgeStatus = 'Valid' | 'Expiring Soon' | 'Expired';

/** Mirrors docs/openapi.yaml `AdminFarmerZone`. */
export interface AdminFarmerZone {
  id: string;
  code: string;
  name: string;
}

/** Mirrors docs/openapi.yaml `AdminFarmerListItem`. Admin-only (BR-16). */
export interface AdminFarmerListItem {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  /** E.164. */
  mobile: string;
  accountStatus: AdminFarmerAccountStatus;
  applicationStatus: string;
  kycStatus: AdminFarmerKycStatus;
  farmingMethod?: AdminFarmerFarmingMethod | undefined;
  certificationStatus?: AdminFarmerCertificationBadgeStatus | undefined;
  zone: AdminFarmerZone | null;
  /** 0–100, null when never rated. */
  overallRating: number | null;
  ratingTier: { code: string; label: string } | null;
  landLocationCount: number;
  isMarketBlocked: boolean;
  createdAt: string;
}

/** Mirrors docs/openapi.yaml `PageMeta` (cursor paging; `total` is not sent by this endpoint). */
export interface PageMeta {
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
}

/** Mirrors docs/openapi.yaml `AdminFarmerListResponse`. */
export interface AdminFarmerListResponse {
  items: AdminFarmerListItem[];
  page: PageMeta;
}

/** Mirrors the 200 body of docs/openapi.yaml `getAdminFarmerSummary`. */
export interface AdminFarmerSummary {
  totalFarmers: number;
  pendingApplications: number;
  activeFarmers: number;
  deactivatedFarmers: number;
  inactiveFarmers: number;
  expiredCertifications: number;
  activeSubscriptions: number;
  approvalInbox: number;
  zones: Array<AdminFarmerZone & { count: number; ratio: number }>;
}

/** Query of docs/openapi.yaml `listAdminFarmers`. */
export interface AdminFarmerListQuery {
  q?: string;
  status?: AdminFarmerAccountStatus;
  zoneId?: string;
  /** Tier of the overall rating, resolved by the server (BR-04a). */
  ratingTier?: AdminFarmerRatingTierCode;
  farmingMethod?: AdminFarmerFarmingMethod | undefined;
  kycStatus?: AdminFarmerKycStatus | undefined;
  certificationStatus?: AdminFarmerCertificationBadgeStatus | undefined;
  cursor?: string;
  limit?: number;
}

/** Mirrors docs/openapi.yaml `AdminFarmerPlot` — a zone inside a land location. */
export interface AdminFarmerPlot {
  id: string;
  name: string;
  areaAcres: number | null;
  soilType: string | null;
  irrigationType: string | null;
  sunExposure: string | null;
}

/**
 * Mirrors docs/openapi.yaml `AdminFarmerLandLocation`: one labelled parcel of the farmer's single
 * operation (a `farms` row, created from a step-3 `location` of the application on approval).
 */
export interface AdminFarmerLandLocation {
  id: string;
  name: string;
  surveyNumber: string | null;
  areaAcres: number | null;
  address: string | null;
  village: string | null;
  taluk: string | null;
  district: string;
  centroid: { lat: number; lng: number } | null;
  /** True when an FMB boundary polygon is recorded; the polygon itself is not returned. */
  hasBoundary: boolean;
  isPrimary: boolean;
  createdAt: string;
  plots: AdminFarmerPlot[];
}

/** Mirrors docs/openapi.yaml `AdminFarmerCertificationSummary`. */
export interface AdminFarmerCertificationSummary {
  total: number;
  verified: number;
  verifiedCurrent: number;
  verifiedExpired: number;
  unverified: number;
  rejected: number;
  expired: number;
  qualifying: number;
  nextQualifyingExpiry: string | null;
}

/** Mirrors docs/openapi.yaml `AdminFarmerDetail`. Admin-only (BR-16). */
export interface AdminFarmerDetail {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  /** E.164. */
  mobile: string;
  email: string | null;
  accountStatus: AdminFarmerAccountStatus;
  applicationStatus: string;
  kycStatus: AdminFarmerKycStatus;
  farmingMethod?: AdminFarmerFarmingMethod | undefined;
  certificationStatus?: AdminFarmerCertificationBadgeStatus | undefined;
  zone: AdminFarmerZone | null;
  aadhaarLast4: string | null;
  dob: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED' | null;
  farmingExperienceYears: number | null;
  address: {
    line1: string | null;
    line2: string | null;
    village: string | null;
    taluk: string | null;
    district: string;
    pincode: string | null;
  };
  isMarketBlocked: boolean;
  marketBlockReason: string | null;
  landLocations: AdminFarmerLandLocation[];
  certificationSummary: AdminFarmerCertificationSummary;
  rating: { overallRating: number | null; ratingTier: { code: string; label: string } | null };
  approvedAt: string | null;
  createdAt: string;
}

/**
 * Mirrors docs/openapi.yaml `AdminFarmerUpdateRequest` (additionalProperties: false). `mobile` and
 * `aadhaarLast4` are locked (BR-33): sending either without `farmer.profile.edit_locked_field` is
 * 403 FIELD_LOCKED and nothing is applied. The full `aadhaar` key is never sent from the UI.
 */
export interface AdminFarmerUpdateRequest {
  fullName?: string;
  email?: string | null;
  dob?: string | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'UNDISCLOSED' | null;
  farmingExperienceYears?: number | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  village?: string | null;
  taluk?: string | null;
  district?: string;
  pincode?: string | null;
  farmingMethod?: AdminFarmerFarmingMethod;
  /** Locked (BR-33). E.164, e.g. `+919812345678`. */
  mobile?: string;
}

/**
 * Request body of docs/openapi.yaml `createAdminFarmer` (POST /v1/admin/farmers, strict). It
 * creates an ACTIVE, approved farmer directly; it carries no dob, gender, address line 2, farm,
 * land location, plot or document. The full Aadhaar number is never sent (BR-33b).
 */
export interface AdminFarmerCreateRequest {
  fullName: string;
  /** `^\+91[6-9]\d{9}$`. */
  mobile: string;
  email?: string | null;
  zoneId: string;
  village: string;
  taluk?: string | null;
  district?: string;
  pincode?: string | null;
  aadhaarLast4?: string | null;
  farmingExperienceYears?: number | null;
  addressLine1?: string | null;
}

/** Mirrors docs/openapi.yaml `AdminZoneListItem` (GET /v1/admin/zones). */
export interface AdminZoneListItem {
  id: string;
  code: string;
  shortCode: string | null;
  name: string;
  warehouseId: string | null;
  warehouseName: string | null;
  description: string | null;
  taluks: string[];
  isActive: boolean;
  createdAt: string;
}

/** The `action` enum of docs/openapi.yaml `updateAdminFarmerStatus`. */
export type AdminFarmerStatusAction = 'DEACTIVATE' | 'DISABLE' | 'ACTIVATE';

/** Request body of docs/openapi.yaml `updateAdminFarmerStatus`. */
export interface AdminFarmerStatusRequest {
  action: AdminFarmerStatusAction;
  /** 3–500 characters. */
  reason: string;
  note?: string;
}

/** Mirrors docs/openapi.yaml `AdminFarmerDocument`. */
export interface AdminFarmerDocument {
  id: string;
  docType: 'ID_PROOF' | 'ADDRESS_PROOF' | 'FARM_DOC' | 'CERTIFICATE' | 'BANK_PROOF' | 'PHOTO';
  mimeType: string;
  sizeBytes: number | null;
  isMandatory: boolean;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectReason: string | null;
  uploadedAt: string;
  /** Signed read URL, valid for 15 minutes (BR-54c). */
  readUrl: string | null;
}

/** Mirrors docs/openapi.yaml `AuditLogEntry` (only the fields this feature reads). */
export interface AuditLogEntry {
  id: string;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  outcome: 'ALLOWED' | 'DENIED' | 'ERROR';
  changedFields: string[] | null;
  at: string;
}

const BASE = '/v1/admin/farmers';

function farmerPath(id: string): string {
  return `${BASE}/${encodeURIComponent(id)}`;
}

/** No such endpoint exists (mobile or openapi); surfaces as the status the components read. */
function unsupported(): Observable<never> {
  return throwError(() => ({ status: 501 }));
}

@Injectable({ providedIn: 'root' })
export class FarmersService {
  private readonly http = inject(HttpClient);

  /** GET /v1/admin/farmers — kyc/method/certification filters apply to the returned page (see logic). */
  list(query: AdminFarmerListQuery): Observable<AdminFarmerListResponse> {
    const params = new HttpParams({ fromObject: listQueryParams(query) });
    return this.http.get<{ items: AdminFarmerListItemDto[]; page: PageMeta }>(BASE, { params }).pipe(
      map((res) => ({
        items: res.items.map(toListItem).filter((i) => matchesClientFilters(i, query)),
        page: res.page,
      })),
    );
  }

  /** GET /v1/admin/farmers/summary. */
  summary(): Observable<AdminFarmerSummary> {
    return this.http.get<Partial<AdminFarmerSummary>>(`${BASE}/summary`).pipe(map(toSummary));
  }

  /** GET /v1/admin/farmers/{id}; 404 outside the caller's scope. */
  get(id: string): Observable<AdminFarmerDetail> {
    return this.http.get<AdminFarmerDetailDto>(farmerPath(id)).pipe(map(toDetail));
  }

  /** PATCH /v1/admin/farmers/{id}; 403 FIELD_LOCKED for mobile/aadhaarLast4 without the locked-field permission. */
  update(id: string, body: AdminFarmerUpdateRequest): Observable<AdminFarmerDetail> {
    return this.http.patch<AdminFarmerDetailDto>(farmerPath(id), body).pipe(map(toDetail));
  }

  /** POST /v1/admin/farmers; 409 when the mobile is already registered. */
  create(body: AdminFarmerCreateRequest): Observable<AdminFarmerDetail> {
    return this.http.post<AdminFarmerDetailDto>(BASE, body).pipe(map(toDetail));
  }

  /** GET /v1/admin/zones?status=ACTIVE. */
  zones(): Observable<AdminZoneListItem[]> {
    return this.http.get<AdminZoneListItem[]>('/v1/admin/zones', { params: new HttpParams().set('status', 'ACTIVE') });
  }

  /** POST /v1/admin/farmers/{id}/status; answers the refreshed detail. */
  updateStatus(id: string, body: AdminFarmerStatusRequest): Observable<AdminFarmerDetail> {
    return this.http.post<AdminFarmerDetailDto>(`${farmerPath(id)}/status`, body).pipe(map(toDetail));
  }

  /** No endpoint in the mobile app or docs/openapi.yaml for block/unblock from the directory. */
  toggleMarketBlock(_id: string, _blocked: boolean, _reason?: string): Observable<AdminFarmerDetail> {
    return unsupported();
  }

  /** No farmer delete endpoint exists in the mobile app or docs/openapi.yaml. */
  remove(_id: string): Observable<void> {
    return unsupported();
  }

  /** GET /v1/admin/farmers/{id}/documents (signed readUrl, 15 minutes). */
  documents(id: string): Observable<{ items: AdminFarmerDocument[] }> {
    return this.http.get<{ items: AdminFarmerDocument[] }>(`${farmerPath(id)}/documents`);
  }

  /** POST /v1/admin/farmers/{id}/documents/{docId}/verify (no-op on replay, BR-108e). */
  verifyDocument(id: string, docId: string): Observable<AdminFarmerDocument> {
    return this.http.post<AdminFarmerDocument>(`${farmerPath(id)}/documents/${encodeURIComponent(docId)}/verify`, {});
  }

  /** GET /v1/admin/audit-log filtered to one farmer, newest first. */
  activity(id: string, limit: number): Observable<{ items: AuditLogEntry[]; page: PageMeta }> {
    const params = new HttpParams().set('entityType', 'farmer').set('entityId', id).set('limit', String(limit));
    return this.http.get<{ items: AuditLogEntry[]; page: PageMeta }>('/v1/admin/audit-log', { params });
  }
}
