/**
 * Pure logic for the Farmer Details -> Subscription tab. No Angular, so plain-Node tests cover it
 * (test/farmer-subscription.logic.test.ts).
 *
 * Wired as the Super Admin mobile module does (Dev: roles/admin/api/farmerSubscription.ts and
 * farmerMappers.ts toFarmerSubscription): the read is docs/openapi.yaml `AdminFarmerSubscription`;
 * extend and waive are `{ days, reason }` and `{ reason }` POSTs. The server owns the plan price
 * and the free-tier numbers, so a value it does not send is shown as a dash, never invented
 * (BR-14).
 */

/** docs/openapi.yaml `AdminFarmerSubscription`. */
export interface AdminFarmerSubscriptionDto {
  farmerId: string;
  current: {
    tier: 'FREE' | 'PAID';
    status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'WAIVED';
    periodStart: string;
    periodEnd: string;
  } | null;
  freeTierLimits: { enforced: boolean; listingLimit: number | null };
}

/** Mobile api/farmerSubscription.ts: the extend / waive write bodies. */
export interface ExtendSubscriptionBody {
  days: number;
  reason: string;
}
export interface WaiveSubscriptionBody {
  reason: string;
}

/** Permission codes (docs/rbac.json). The API re-checks both. */
export const SUBSCRIPTION_VIEW_PERMISSION = 'farmer.subscription.view_tier_limits';
export const SUBSCRIPTION_WRITE_PERMISSION = 'farmer.subscription.extend_waive';

export interface FarmerSubscriptionView {
  hasSubscription: boolean;
  tier: 'FREE' | 'PAID' | null;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'WAIVED' | null;
  /** ISO calendar dates (yyyy-mm-dd). */
  periodStart: string | null;
  periodEnd: string | null;
  limitsEnforced: boolean;
  listingLimit: number | null;
}

/** The first 10 characters of an ISO timestamp are the calendar date. */
export function isoDay(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.length < 10) return null;
  return value.slice(0, 10);
}

export function toFarmerSubscriptionView(dto: AdminFarmerSubscriptionDto): FarmerSubscriptionView {
  const current = dto.current;
  return {
    hasSubscription: current !== null,
    tier: current?.tier ?? null,
    status: current?.status ?? null,
    periodStart: isoDay(current?.periodStart),
    periodEnd: isoDay(current?.periodEnd),
    limitsEnforced: dto.freeTierLimits.enforced,
    listingLimit: dto.freeTierLimits.listingLimit,
  };
}

/** yyyy-mm-dd + n days, computed in UTC so a timezone offset never moves the expiry. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both yyyy-mm-dd). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The extend body: the day gap between the current period end and the chosen expiry. */
export function buildExtendBody(periodEnd: string, newExpiry: string, reason: string): ExtendSubscriptionBody {
  return { days: daysBetween(periodEnd, newExpiry), reason: reason.trim() };
}

export function buildWaiveBody(reason: string): WaiveSubscriptionBody {
  return { reason: reason.trim() };
}
