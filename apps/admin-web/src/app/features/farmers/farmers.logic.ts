/**
 * Pure mapping between the admin farmer API (Super Admin mobile Dev: roles/admin/api/farmers.ts,
 * docs/openapi.yaml /admin/farmers) and the web view models exported by farmers.service.ts.
 * No Angular here so it is unit-tested with `pnpm test:unit`.
 *
 * Mismatches papered over (the server has no such field, the web screens still show it):
 *  - `farmingMethod`: the API sends free-text `farmingType` (BR-313); it maps to the web enum only
 *    when it matches one of Natural / Organic / Biodynamic (case-insensitive), otherwise undefined.
 *  - `certificationStatus` (list badge): not sent by the list endpoint, so it stays undefined.
 *  - `kycStatus` / `farmingMethod` / `certificationStatus` list filters: the server only filters by
 *    q, status, zoneId, ratingTier, so these are applied to the loaded page (`matchesClientFilters`).
 */
import type {
  AdminFarmerCertificationBadgeStatus,
  AdminFarmerDetail,
  AdminFarmerFarmingMethod,
  AdminFarmerListItem,
  AdminFarmerListQuery,
  AdminFarmerSummary,
} from './farmers.service';

/** API validation bounds (admin-farmers.schema.ts), not business thresholds. */
export const FARMER_LIST_MAX_LIMIT = 100;
export const FARMER_SEARCH_MAX = 100;

const FARMING_METHODS: readonly AdminFarmerFarmingMethod[] = ['Natural', 'Organic', 'Biodynamic'];

/** Free-text `farming_type` → the web enum, or undefined when it is not one of the three. */
export function toFarmingMethod(farmingType: string | null | undefined): AdminFarmerFarmingMethod | undefined {
  const t = farmingType?.trim().toLowerCase();
  if (t === undefined || t === '') return undefined;
  return FARMING_METHODS.find((m) => m.toLowerCase() === t);
}

/** Query-string entries for GET /admin/farmers: blank values are not sent, limit is clamped. */
export function listQueryParams(query: AdminFarmerListQuery): Record<string, string> {
  const out: Record<string, string> = {};
  const q = query.q?.trim().slice(0, FARMER_SEARCH_MAX);
  if (q) out['q'] = q;
  if (query.status) out['status'] = query.status;
  if (query.zoneId) out['zoneId'] = query.zoneId;
  if (query.ratingTier) out['ratingTier'] = query.ratingTier;
  if (query.cursor) out['cursor'] = query.cursor;
  if (query.limit !== undefined && query.limit > 0) {
    out['limit'] = String(Math.min(Math.floor(query.limit), FARMER_LIST_MAX_LIMIT));
  }
  return out;
}

/** Wire shape of a list item: the web model plus the API-only fields the web does not model. */
export type AdminFarmerListItemDto = Omit<AdminFarmerListItem, 'farmingMethod' | 'certificationStatus'> & {
  farmingType?: string | null;
  village?: string | null;
  areaAcres?: string | null;
  farmingMethod?: AdminFarmerFarmingMethod;
  certificationStatus?: AdminFarmerCertificationBadgeStatus;
};

export function toListItem(dto: AdminFarmerListItemDto): AdminFarmerListItem {
  const { farmingType, village: _village, areaAcres: _area, ...rest } = dto;
  const method = dto.farmingMethod ?? toFarmingMethod(farmingType);
  return { ...rest, farmingMethod: method, certificationStatus: dto.certificationStatus };
}

export type AdminFarmerDetailDto = Omit<AdminFarmerDetail, 'farmingMethod' | 'certificationStatus'> & {
  farmingType?: string | null;
  farmingMethod?: AdminFarmerFarmingMethod;
  certificationStatus?: AdminFarmerCertificationBadgeStatus;
};

export function toDetail(dto: AdminFarmerDetailDto): AdminFarmerDetail {
  const { farmingType, ...rest } = dto;
  const method = dto.farmingMethod ?? toFarmingMethod(farmingType);
  return { ...rest, farmingMethod: method, certificationStatus: dto.certificationStatus };
}

/** Page-level filters the server does not support. */
export function matchesClientFilters(item: AdminFarmerListItem, query: AdminFarmerListQuery): boolean {
  if (query.kycStatus && item.kycStatus !== query.kycStatus) return false;
  if (query.farmingMethod && item.farmingMethod !== query.farmingMethod) return false;
  if (query.certificationStatus && item.certificationStatus !== query.certificationStatus) return false;
  return true;
}

/** Tolerates a missing `zones` / counter so an older API still renders (missing = 0, never a guess). */
export function toSummary(dto: Partial<AdminFarmerSummary> | null | undefined): AdminFarmerSummary {
  const n = (v: number | undefined): number => (typeof v === 'number' ? v : 0);
  return {
    totalFarmers: n(dto?.totalFarmers),
    pendingApplications: n(dto?.pendingApplications),
    activeFarmers: n(dto?.activeFarmers),
    deactivatedFarmers: n(dto?.deactivatedFarmers),
    inactiveFarmers: n(dto?.inactiveFarmers),
    expiredCertifications: n(dto?.expiredCertifications),
    activeSubscriptions: n(dto?.activeSubscriptions),
    approvalInbox: n(dto?.approvalInbox),
    zones: dto?.zones ?? [],
  };
}
