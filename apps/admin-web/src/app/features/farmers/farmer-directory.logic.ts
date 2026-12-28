/**
 * Pure view logic of the Farmer Directory, mirroring the Super Admin mobile Farmers screen
 * (Dev: roles/admin/screens/farmers/AdminAllFarmersScreen.tsx, allFarmersMappers.ts).
 * What the API sends is shown as sent; what it does not send is a dash, never a guess.
 * No Angular here so it is unit-tested with `pnpm test:unit`.
 */
import type {
  AdminFarmerAccountStatus,
  AdminFarmerKycStatus,
  AdminFarmerListQuery,
  AdminFarmerRatingTierCode,
  AdminFarmerSummary,
} from './farmers.service';
import { FARMERS_STRINGS as S } from './farmers.strings';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

export interface Badge {
  label: string;
  tone: Tone;
}

export interface DirectoryFilters {
  search: string;
  zoneId: string;
  status: AdminFarmerAccountStatus | '';
  ratingTier: AdminFarmerRatingTierCode | '';
}

/** Tier CODES only; the score bands live in rating_tier_config on the server (BR-04a). */
export const RATING_TIER_CODES: readonly AdminFarmerRatingTierCode[] = ['POOR', 'MODERATE', 'GOOD', 'EXCELLENT'];
export const ACCOUNT_STATUSES: readonly AdminFarmerAccountStatus[] = ['ACTIVE', 'PENDING', 'DISABLED'];

const TIERS: ReadonlyMap<string, Badge> = new Map<AdminFarmerRatingTierCode, Badge>([
  ['POOR', { label: S.TIER_POOR, tone: 'danger' }],
  ['MODERATE', { label: S.TIER_MODERATE, tone: 'warning' }],
  ['GOOD', { label: S.TIER_GOOD, tone: 'success' }],
  ['EXCELLENT', { label: S.TIER_EXCELLENT, tone: 'success' }],
]);

const STATUSES: ReadonlyMap<string, Badge> = new Map<AdminFarmerAccountStatus, Badge>([
  ['ACTIVE', { label: S.STATUS_ACTIVE, tone: 'success' }],
  ['PENDING', { label: S.STATUS_PENDING, tone: 'warning' }],
  ['DISABLED', { label: S.STATUS_DISABLED, tone: 'neutral' }],
]);

const KYC: ReadonlyMap<string, Badge> = new Map<AdminFarmerKycStatus, Badge>([
  ['VERIFIED', { label: S.KYC_VERIFIED, tone: 'success' }],
  ['PENDING', { label: S.KYC_PENDING, tone: 'warning' }],
  ['REJECTED', { label: S.KYC_REJECTED, tone: 'danger' }],
]);

export function tierDisplay(tier: { code: string; label: string }): Badge {
  return TIERS.get(tier.code) ?? { label: tier.label, tone: 'neutral' };
}

export function statusDisplay(status: string): Badge {
  return STATUSES.get(status) ?? { label: S.STATUS_UNKNOWN, tone: 'neutral' };
}

export function kycDisplay(status: string): Badge {
  return KYC.get(status) ?? { label: S.NO_VALUE, tone: 'neutral' };
}

/** BR-06: the 0-100 score as sent, plus the tier the server resolved; null when never rated. */
export function ratingDisplay(
  score: number | null,
  tier: { code: string; label: string } | null,
): { score: string; tier: string | null; tone: Tone } | null {
  if (score === null) return null;
  const badge = tier === null ? null : tierDisplay(tier);
  return { score: S.ratingValue(score), tier: badge?.label ?? null, tone: badge?.tone ?? 'neutral' };
}

/** Every filter is applied by the server, so paging and "Load more" stay correct under a filter. */
export function directoryQuery(filters: DirectoryFilters, limit: number, cursor?: string): AdminFarmerListQuery {
  const query: AdminFarmerListQuery = { limit };
  const q = filters.search.trim();
  if (q !== '') query.q = q;
  if (filters.zoneId !== '') query.zoneId = filters.zoneId;
  if (filters.status !== '') query.status = filters.status;
  if (filters.ratingTier !== '') query.ratingTier = filters.ratingTier;
  if (cursor !== undefined) query.cursor = cursor;
  return query;
}

export function hasActiveFilters(f: DirectoryFilters): boolean {
  return f.search.trim() !== '' || f.zoneId !== '' || f.status !== '' || f.ratingTier !== '';
}

export interface Kpi {
  label: string;
  icon: string;
  tone: 'amber' | Tone;
  value: (s: AdminFarmerSummary) => number;
}

const FULL_KPIS: readonly Kpi[] = [
  { label: S.KPI_FULL_TOTAL, icon: 'groups', tone: 'amber', value: (s) => s.totalFarmers },
  { label: S.KPI_FULL_PENDING, icon: 'pending_actions', tone: 'warning', value: (s) => s.pendingApplications },
  { label: S.KPI_FULL_ACTIVE, icon: 'verified', tone: 'success', value: (s) => s.activeFarmers },
  { label: S.KPI_FULL_DEACTIVATED, icon: 'block', tone: 'danger', value: (s) => s.deactivatedFarmers },
  { label: S.KPI_FULL_INACTIVE, icon: 'person_off', tone: 'neutral', value: (s) => s.inactiveFarmers },
  { label: S.KPI_FULL_EXPIRED, icon: 'error', tone: 'danger', value: (s) => s.expiredCertifications },
  { label: S.KPI_FULL_SUBSCRIPTIONS, icon: 'card_membership', tone: 'amber', value: (s) => s.activeSubscriptions },
  { label: S.KPI_FULL_APPROVALS, icon: 'inbox', tone: 'amber', value: (s) => s.approvalInbox },
];

const SCOPED_KPIS: readonly Kpi[] = [
  { label: S.KPI_ALL, icon: 'groups', tone: 'amber', value: (s) => s.totalFarmers },
  { label: S.KPI_ACTIVE, icon: 'verified', tone: 'success', value: (s) => s.activeFarmers },
  { label: S.KPI_PENDING, icon: 'pending_actions', tone: 'warning', value: (s) => s.pendingApplications },
  { label: S.KPI_INACTIVE, icon: 'person_off', tone: 'neutral', value: (s) => s.inactiveFarmers },
];

/** `fullView`: the admin sees every farmer (mobile `isFullAdmin`), rather than a scoped subset. */
export function directoryKpis(fullView: boolean): readonly Kpi[] {
  return fullView ? FULL_KPIS : SCOPED_KPIS;
}

export function directoryTitle(fullView: boolean): string {
  return fullView ? S.TITLE_FULL : S.TITLE_SCOPED;
}

export function zoneBarPercent(ratio: number): number {
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}
