/**
 * Pure helpers for the Customers Management screen (no React, no react-native,
 * so plain-Node vitest covers them: tests/customers_management_logic.test.ts).
 *
 * The design (origin/tofhafarmfin-rbac TohfaAdminDashboardScreen, Customers
 * Management) was drawn with fixture numbers. The owner's rule for this port is
 * "don't remove any designs": a figure the API cannot supply is drawn as the
 * one shared dash below, never hidden.
 */
import type {
  AdminCustomerDashboardDto,
  AdminCustomerListItemDto,
  CustomerListSummaryDto,
  CustomerRegistrationTrendBucketDto,
  CustomerType,
} from '../../api/customers';
import { t } from '../../i18n';
import { formatAdminDay } from '../../utils/datetime';

/** The one placeholder for a figure the API has no field for. Reused across this module. */
export const CUSTOMERS_MGMT_DASH = '—';

/** Permission for this screen (docs/rbac.json). */
export const CUSTOMER_LIST_PERMISSION = 'customer.list.view';

/** "Recent customers" shows the first rows of the list; this is how many are asked for. */
export const RECENT_CUSTOMERS_LIMIT = 5;

/** Typing pause before the search box is sent to the API as `q`. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The API's `q` is 1-100 characters after trimming (api/customers.ts ListCustomersParams). */
const SEARCH_MAX_LENGTH = 100;

/** The design's six metric cards, in its order. */
export const METRIC_KEYS = ['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** The design's period chips, in its order. Local state only: no endpoint takes a period yet. */
export const PERIOD_KEYS = ['thisWeek', 'lastWeek', 'thisMonth', 'last30Days', 'allTime'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
export const DEFAULT_PERIOD: PeriodKey = 'thisWeek';

/** The search box text as the API's `q`: trimmed, undefined when empty, capped at the API's limit. */
export function searchParam(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, SEARCH_MAX_LENGTH);
}

/**
 * Each card's figure. Total, New, Individual and Business (B2B/HORECA) come
 * from the list summary (BR-91e); Recent Orders and Business Details Pending
 * have no API field, so they are the dash. Before the summary has loaded every
 * card is the dash.
 */
export function metricValue(key: MetricKey, summary: CustomerListSummaryDto | undefined): string {
  if (summary === undefined) return CUSTOMERS_MGMT_DASH;
  switch (key) {
    case 'total':
      return String(summary.total);
    case 'newRegistrations':
      return String(summary.new);
    case 'individual':
      return summary.individual === undefined ? CUSTOMERS_MGMT_DASH : String(summary.individual);
    case 'business':
      return summary.business === undefined ? CUSTOMERS_MGMT_DASH : String(summary.business);
    default:
      return CUSTOMERS_MGMT_DASH;
  }
}

/**
 * Resolves all six dashboard KPI cards from `GET /admin/customers/dashboard`,
 * falling back to `summary` for non-period totals before the dashboard query
 * finishes loading.
 */
export function dashboardMetricValue(
  key: MetricKey,
  dashboard: AdminCustomerDashboardDto | undefined,
  summary?: CustomerListSummaryDto,
): string {
  if (dashboard !== undefined) {
    switch (key) {
      case 'total':
        return String(dashboard.total);
      case 'newRegistrations':
        return String(dashboard.newRegistrations);
      case 'individual':
        return String(dashboard.individual);
      case 'business':
        return String(dashboard.business);
      case 'recentOrders':
        return String(dashboard.recentOrders);
      case 'detailsPending':
        return String(dashboard.detailsPending);
    }
  }
  if (key === 'total' || key === 'individual' || key === 'business') {
    return metricValue(key, summary);
  }
  return CUSTOMERS_MGMT_DASH;
}

export interface RegistrationTrendBarView {
  key: string;
  label: string;
  count: number;
  widthPercent: number;
}

export interface RegistrationTrendView {
  rows: RegistrationTrendBarView[];
  hasRegistrations: boolean;
}

/** Converts trend buckets into proportional horizontal bar rows for the chart card. */
export function toRegistrationTrendBars(
  buckets: readonly CustomerRegistrationTrendBucketDto[] | undefined,
): RegistrationTrendView {
  if (!buckets || buckets.length === 0) {
    return { rows: [], hasRegistrations: false };
  }
  const maxCount = buckets.reduce((max, b) => (b.count > max ? b.count : max), 0);
  if (maxCount === 0) {
    return { rows: [], hasRegistrations: false };
  }
  return {
    hasRegistrations: true,
    rows: buckets.map((b) => ({
      key: `${b.startDate}_${b.endDate}`,
      label: b.label,
      count: b.count,
      widthPercent: Math.round((b.count / maxCount) * 100),
    })),
  };
}

function typeLabel(type: CustomerType): string {
  switch (type) {
    case 'RETAIL':
      return t('customersMgmt.type.RETAIL');
    case 'B2B':
      return t('customersMgmt.type.B2B');
    case 'HORECA':
      return t('customersMgmt.type.HORECA');
    default:
      return t('customersMgmt.type.unknown');
  }
}

export type CustomerBadgeTone = 'active' | 'new' | 'inactive';

export interface RecentCustomerView {
  id: string;
  /** "CUS-1011 · Lakshmi Narayan" */
  title: string;
  badgeLabel: string;
  badgeTone: CustomerBadgeTone;
  /** "Individual · ******0164 · Reg. 13 Oct 2026 · No preferred warehouse · No orders yet" */
  subtext: string;
  a11yLabel: string;
}

function ordersLabel(totalOrders: number): string {
  if (totalOrders <= 0) return t('customersMgmt.orders.none');
  return totalOrders === 1 ? t('customersMgmt.orders.one') : t('customersMgmt.orders.many', { count: totalOrders });
}

/**
 * One "Recent customers" card from a list row. The mobile is the server's
 * `mobileMasked` exactly as sent (BR-92); the full number is never read, even
 * when the row happens to carry it. Badge: ACTIVE -> "Active"; non-active but
 * registered inside the activity window (`isNew`) -> "New"; otherwise "Inactive".
 */
export function toRecentCustomerView(row: AdminCustomerListItemDto): RecentCustomerView {
  const registered = formatAdminDay(row.createdAt);
  const parts = [
    typeLabel(row.customerType),
    row.mobileMasked,
    registered === '' ? undefined : t('customersMgmt.registered', { date: registered }),
    row.preferredWarehouseId === null ? t('customersMgmt.warehouse.none') : t('customersMgmt.warehouse.set'),
    ordersLabel(row.totalOrders),
  ].filter((part): part is string => part !== undefined);
  // Active wins; otherwise a recently registered customer who has not
  // transacted yet is "New", and everyone else is "Inactive".
  const badgeTone: CustomerBadgeTone =
    row.status === 'ACTIVE' ? 'active' : row.isNew === true ? 'new' : 'inactive';
  return {
    id: row.id,
    title: `${row.customerCode} · ${row.name}`,
    badgeLabel: t(`customersMgmt.badge.${badgeTone}`),
    badgeTone,
    subtext: parts.join(' · '),
    a11yLabel: t('customersMgmt.customerA11y', { code: row.customerCode, name: row.name }),
  };
}
