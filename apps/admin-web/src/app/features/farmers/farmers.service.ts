/**
 * INTENTIONALLY STATIC (demo data, no API) per product request.
 *
 * FarmersService keeps its public methods and exported types, but every method now answers from
 * the sample data in ./farmers.static-data.ts via RxJS `of(...)`: no HTTP client, no network.
 * Mutations (create, update, updateStatus) change an in-memory copy for the session only.
 * Errors mirror the API's status codes as plain `{ status }` objects (404 unknown id, 409 mobile
 * already registered), which the components' `statusOf()` helpers already read.
 *
 * To restore the real API: revert this file and farmer-kyc-tab.service.ts from git and delete
 * farmers.static-data.ts. The doc comment on each method still names the real endpoint.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import { STATIC_STORE, STATIC_ZONES, zoneRef } from './farmers.static-data';

/** Mirrors docs/openapi.yaml `AdminFarmerAccountStatus` (`users.status`). */
export type AdminFarmerAccountStatus = 'PENDING' | 'ACTIVE' | 'DISABLED';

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

/** A plain error carrying the HTTP status the real API would have answered with. */
function staticError(status: number): Observable<never> {
  return throwError(() => ({ status }));
}

/** Deep copy so a component can never mutate the session store through a returned object. */
function clone<T>(value: T): T {
  return structuredClone(value);
}

function toListItem(f: AdminFarmerDetail): AdminFarmerListItem {
  return {
    id: f.id,
    tohfaFarmerId: f.tohfaFarmerId,
    fullName: f.fullName,
    mobile: f.mobile,
    accountStatus: f.accountStatus,
    applicationStatus: f.applicationStatus,
    kycStatus: f.kycStatus,
    farmingMethod: f.farmingMethod,
    certificationStatus: f.certificationStatus,
    zone: f.zone,
    overallRating: f.rating.overallRating,
    ratingTier: f.rating.ratingTier,
    landLocationCount: f.landLocations.length,
    isMarketBlocked: f.isMarketBlocked,
    createdAt: f.createdAt,
  };
}

const AUDIT_ACTION: Record<AdminFarmerStatusAction, string> = {
  DEACTIVATE: 'farmer.account.deactivate',
  DISABLE: 'farmer.account.disable',
  ACTIVATE: 'farmer.account.reactivate',
};

/** Maps AdminFarmerUpdateRequest keys onto the detail record (address keys are flattened there). */
function applyUpdate(f: AdminFarmerDetail, body: AdminFarmerUpdateRequest): string[] {
  const changed: string[] = [];
  const set = <K extends keyof AdminFarmerUpdateRequest>(key: K, current: unknown, apply: () => void): void => {
    if (body[key] === undefined || body[key] === current) return;
    apply();
    changed.push(key);
  };
  set('fullName', f.fullName, () => (f.fullName = body.fullName!));
  set('email', f.email, () => (f.email = body.email ?? null));
  set('dob', f.dob, () => (f.dob = body.dob ?? null));
  set('gender', f.gender, () => (f.gender = body.gender ?? null));
  set('farmingExperienceYears', f.farmingExperienceYears, () => (f.farmingExperienceYears = body.farmingExperienceYears ?? null));
  set('addressLine1', f.address.line1, () => (f.address.line1 = body.addressLine1 ?? null));
  set('addressLine2', f.address.line2, () => (f.address.line2 = body.addressLine2 ?? null));
  set('village', f.address.village, () => (f.address.village = body.village ?? null));
  set('taluk', f.address.taluk, () => (f.address.taluk = body.taluk ?? null));
  set('district', f.address.district, () => (f.address.district = body.district!));
  set('pincode', f.address.pincode, () => (f.address.pincode = body.pincode ?? null));
  set('farmingMethod', f.farmingMethod, () => (f.farmingMethod = body.farmingMethod));
  set('mobile', f.mobile, () => (f.mobile = body.mobile!));
  return changed;
}

@Injectable({ providedIn: 'root' })
export class FarmersService {
  private readonly store = STATIC_STORE;

  /** GET /v1/admin/farmers — static: filters, searches and offset-pages the sample farmers. */
  list(query: AdminFarmerListQuery): Observable<AdminFarmerListResponse> {
    const q = (query.q ?? '').trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const matches = this.store.farmers
      .filter((f) => (query.status ? f.accountStatus === query.status : true))
      .filter((f) => (query.zoneId ? f.zone?.id === query.zoneId : true))
      .filter((f) => (query.farmingMethod ? f.farmingMethod === query.farmingMethod : true))
      .filter((f) => (query.kycStatus ? f.kycStatus === query.kycStatus : true))
      .filter((f) => (query.certificationStatus ? f.certificationStatus === query.certificationStatus : true))
      .filter(
        (f) =>
          q === '' ||
          f.fullName.toLowerCase().includes(q) ||
          f.tohfaFarmerId.toLowerCase().includes(q) ||
          (qDigits !== '' && f.mobile.includes(qDigits)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // The cursor is an opaque string to callers; here it is simply the next offset.
    const offset = Math.max(0, Number(query.cursor ?? '0') || 0);
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const items = matches.slice(offset, offset + limit).map(toListItem);
    const hasMore = offset + limit < matches.length;
    return of({ items: clone(items), page: { nextCursor: hasMore ? String(offset + limit) : null, hasMore } });
  }

  /** GET /v1/admin/farmers/summary — static: counts derived from the session's sample farmers. */
  summary(): Observable<AdminFarmerSummary> {
    const farmers = this.store.farmers;
    const total = farmers.length;
    const count = (pred: (f: AdminFarmerDetail) => boolean): number => farmers.filter(pred).length;
    const zones = STATIC_ZONES.map((z) => {
      const n = count((f) => f.zone?.id === z.id);
      return { id: z.id, code: z.code, name: z.name, count: n, ratio: total === 0 ? 0 : Math.round((n / total) * 100) / 100 };
    });
    const activeCount = count((f) => f.accountStatus === 'ACTIVE');
    const pendingCount = count((f) => f.accountStatus === 'PENDING');
    const disabledCount = count((f) => f.accountStatus === 'DISABLED');
    const expiredCount = count((f) => f.certificationStatus === 'Expired');
    return of({
      totalFarmers: Math.max(0, 260 + (total - 12)),
      pendingApplications: Math.max(0, 12 + (pendingCount - 1)),
      activeFarmers: Math.max(0, 248 + (activeCount - 9)),
      deactivatedFarmers: Math.max(0, 12 + (disabledCount - 2)),
      inactiveFarmers: Math.max(0, 12 + (disabledCount - 2)),
      expiredCertifications: Math.max(0, 9 + (expiredCount - 2)),
      activeSubscriptions: count((f) => f.accountStatus === 'ACTIVE' && f.kycStatus === 'VERIFIED'),
      approvalInbox: Math.max(0, 12 + (pendingCount - 1)),
      zones,
    });
  }

  /** GET /v1/admin/farmers/{id} — static; matches internal id or TOHFA FMR code. */
  get(id: string): Observable<AdminFarmerDetail> {
    const normalized = id.trim().toUpperCase();
    const farmer = this.store.farmers.find(
      (f) => f.id === id || f.tohfaFarmerId.toUpperCase() === normalized,
    );
    return farmer ? of(clone(farmer)) : staticError(404);
  }

  /** PATCH /v1/admin/farmers/{id} — static: applies the patch to the session copy. */
  update(id: string, body: AdminFarmerUpdateRequest): Observable<AdminFarmerDetail> {
    const farmer = this.store.farmers.find((f) => f.id === id);
    if (!farmer) return staticError(404);
    if (body.mobile !== undefined && this.store.farmers.some((f) => f.id !== id && f.mobile === body.mobile)) {
      return staticError(409);
    }
    const changed = applyUpdate(farmer, body);
    if (changed.length > 0) this.log(id, 'farmer.profile.edit', changed);
    return of(clone(farmer));
  }

  /** POST /v1/admin/farmers — static: adds an ACTIVE, approved farmer to the session copy. */
  create(body: AdminFarmerCreateRequest): Observable<AdminFarmerDetail> {
    if (this.store.farmers.some((f) => f.mobile === body.mobile)) return staticError(409);
    const next = this.store.farmers.reduce((max, f) => Math.max(max, Number(f.id.replace(/\D/g, '')) || 0), 0) + 1;
    const now = new Date().toISOString();
    const farmer: AdminFarmerDetail = {
      id: `farmer-${String(next).padStart(3, '0')}`,
      tohfaFarmerId: `TF-NLG-${String(next).padStart(4, '0')}`,
      fullName: body.fullName,
      mobile: body.mobile,
      email: body.email ?? null,
      accountStatus: 'ACTIVE',
      applicationStatus: 'APPROVED',
      kycStatus: 'PENDING',
      zone: zoneRef(body.zoneId),
      aadhaarLast4: body.aadhaarLast4 ?? null,
      dob: null,
      gender: null,
      farmingExperienceYears: body.farmingExperienceYears ?? null,
      address: {
        line1: body.addressLine1 ?? null,
        line2: null,
        village: body.village,
        taluk: body.taluk ?? null,
        district: body.district ?? 'The Nilgiris',
        pincode: body.pincode ?? null,
      },
      isMarketBlocked: false,
      marketBlockReason: null,
      landLocations: [],
      certificationSummary: {
        total: 0,
        verified: 0,
        verifiedCurrent: 0,
        verifiedExpired: 0,
        unverified: 0,
        rejected: 0,
        expired: 0,
        qualifying: 0,
        nextQualifyingExpiry: null,
      },
      rating: { overallRating: null, ratingTier: null },
      approvedAt: now,
      createdAt: now,
    };
    this.store.farmers.push(farmer);
    this.store.documents[farmer.id] = [];
    this.log(farmer.id, 'farmer.profile.create', null);
    return of(clone(farmer));
  }

  /** GET /v1/admin/zones?status=ACTIVE — static zone list. */
  zones(): Observable<AdminZoneListItem[]> {
    return of(clone(STATIC_ZONES.filter((z) => z.isActive)));
  }

  /** POST /v1/admin/farmers/{id}/status — static: DEACTIVATE/DISABLE → DISABLED, ACTIVATE → ACTIVE. */
  updateStatus(id: string, body: AdminFarmerStatusRequest): Observable<AdminFarmerDetail> {
    const farmer = this.store.farmers.find((f) => f.id === id);
    if (!farmer) return staticError(404);
    farmer.accountStatus = body.action === 'ACTIVATE' ? 'ACTIVE' : 'DISABLED';
    this.log(id, AUDIT_ACTION[body.action], ['accountStatus']);
    return of(clone(farmer));
  }

  /** Session-only toggle for blocking / unblocking produce listings from directory actions. */
  toggleMarketBlock(id: string, blocked: boolean, reason?: string): Observable<AdminFarmerDetail> {
    const farmer = this.store.farmers.find((f) => f.id === id);
    if (!farmer) return staticError(404);
    farmer.isMarketBlocked = blocked;
    farmer.marketBlockReason = blocked ? (reason ?? 'Blocked from Farmers Directory') : null;
    this.log(id, blocked ? 'certification.block_listings' : 'certification.unblock_listings', ['isMarketBlocked']);
    return of(clone(farmer));
  }

  /** Session-only remove for Delete Farmer in the Farmers Directory row menu. */
  remove(id: string): Observable<void> {
    const idx = this.store.farmers.findIndex((f) => f.id === id);
    if (idx === -1) return staticError(404);
    this.store.farmers.splice(idx, 1);
    return of(undefined);
  }

  /** GET /v1/admin/farmers/{id}/documents — static; readUrl values are inline placeholders. */
  documents(id: string): Observable<{ items: AdminFarmerDocument[] }> {
    if (!this.store.farmers.some((f) => f.id === id)) return staticError(404);
    return of({ items: clone(this.store.documents[id] ?? []) });
  }

  /** GET /v1/admin/audit-log filtered to one farmer — static, newest first. */
  activity(id: string, limit: number): Observable<{ items: AuditLogEntry[]; page: PageMeta }> {
    const all = this.store.activity[id] ?? [];
    const items = all.slice(0, limit);
    const hasMore = all.length > limit;
    return of({ items: clone(items), page: { nextCursor: hasMore ? String(limit) : null, hasMore } });
  }

  /** Records a session-only activity entry so the detail screen's timeline reacts to mutations. */
  private log(entityId: string, action: string, changedFields: string[] | null): void {
    const entries = (this.store.activity[entityId] ??= []);
    entries.unshift({
      id: `audit-static-${Date.now()}-${entries.length}`,
      actorRole: 'SUPER_ADMIN',
      action,
      entityType: 'farmer',
      entityId,
      outcome: 'ALLOWED',
      changedFields,
      at: new Date().toISOString(),
    });
  }
}
