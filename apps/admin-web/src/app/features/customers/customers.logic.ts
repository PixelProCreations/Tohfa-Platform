/**
 * Pure logic for Customers Management (hub, Customer Directory, Add Customer, the customer detail
 * flow, the read-only wallet and the cash top-up wizard). No Angular, so plain-Node tests cover it:
 * test/customers.logic.test.ts and test/customers-detail.logic.test.ts.
 *
 * Copied decision for decision from the Super Admin mobile module, which is the source of truth
 * (Dev: apps/mobile/src/roles/admin/screens/customers-management/customersManagementLogic.ts,
 * CustomerDirectoryScreen.tsx, screens/dashboard/AddCustomerScreen.tsx, api/customers.ts).
 *
 * Masking (BR-92): every view shows the server's `mobileMasked` exactly as sent. The full `mobile`
 * a scope-`all` row may carry is never read here, so no screen can leak it by accident.
 * Farm-anonymous (BR-16): the list row is an allow-list with no farm field; nothing here adds one.
 */
import { format, fromPaise, parseMoney, toPaise, type Money, type Paise } from '@tohfa/shared-types';
import { formatAdminDay, formatKg, parseKgToGrams } from '../approvals/approvals.logic';
import {
  ADD_CUSTOMER_STRINGS as ADD,
  DASH,
  DATETIME_STRINGS as DT,
  DETAIL_STRINGS as DET,
  DIRECTORY_STRINGS as DIR,
  ERROR_STRINGS,
  HUB_STRINGS as HUB,
  ISSUES_STRINGS as ISS,
  ORDERS_STRINGS as ORD,
  PURCHASES_STRINGS as PUR,
  SUPPORT_ASSIGN_STRINGS as ASSIGN,
  SUPPORT_STRINGS as SUP,
  TOPUP_STRINGS as TOP,
  WALLET_STRINGS as WAL,
} from './customers.strings';

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

export const CUSTOMER_LIST_PERMISSION = 'customer.list.view';
export const CUSTOMER_CREATE_PERMISSION = 'customer.record.create';
/** The Add form's warehouse picker reads GET /warehouses, so it needs this (mobile does the same). */
export const WAREHOUSE_LIST_PERMISSION = 'warehouse.all.view';

// ─── Tunables (UI behaviour, not business thresholds) ────────────────────────

/** "Recent customers" shows the newest registrations; this is how many are asked for. */
export const RECENT_CUSTOMERS_LIMIT = 5;
/** Typing pause before the search box is sent to the API as `q`. */
export const SEARCH_DEBOUNCE_MS = 300;
/** docs/openapi.yaml listAdminCustomers `q`: 1-100 characters after trimming. */
const SEARCH_MAX_LENGTH = 100;

// ─── DTOs (docs/openapi.yaml tag Customers) ──────────────────────────────────

export type CustomerType = 'RETAIL' | 'B2B' | 'HORECA';
export type CustomerStatus = 'ACTIVE' | 'INACTIVE';

/** AdminCustomerListItem: an allow-list with no farm field (BR-16). */
export interface AdminCustomerListItemDto {
  id: string;
  customerCode: string;
  name: string;
  /** MaskedMobile, e.g. `******1234` (BR-92). Always present. */
  mobileMasked: string;
  /** Present only for scope `all`. Never displayed by this module. */
  mobile?: string;
  email?: string | null;
  customerType: CustomerType;
  businessName: string | null;
  status: CustomerStatus;
  isNew: boolean;
  preferredWarehouseId: string | null;
  totalOrders: number;
  lastActivityAt: string | null;
  piiMasked: boolean;
  createdAt: string;
  issueCount: number;
  ticketCount: number;
  /**
   * BR-323 GST & business record. Optional so an older API still parses; the GST screens treat a
   * missing status as Incomplete. `businessPhone`, `businessEmail` and `businessAddress` are ABSENT
   * (not null) for a masked actor (BR-92).
   */
  businessType?: string | null;
  gstin?: string | null;
  gstVerified?: boolean;
  contactPerson?: string | null;
  businessPhone?: string | null;
  businessEmail?: string | null;
  registeredBusinessName?: string | null;
  gstRegisteredAddress?: string | null;
  businessAddress?: AdminCustomerAddressDto | null;
  gstRecordStatus?: GstRecordStatus | null;
  missingRequired?: GstMissingItem[];
  updatedAt?: string;
}

/** BR-323: the server's decision on a business customer's GST & business record. */
export type GstRecordStatus = 'RECORDED' | 'INCOMPLETE';
/** BR-323: what an INCOMPLETE record lacks. */
export type GstMissingItem = 'BUSINESS_NAME' | 'BUSINESS_TYPE' | 'GSTIN' | 'BILLING_ADDRESS';

/** AdminCustomerAddress. */
export interface AdminCustomerAddressDto {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  pincode: string;
  isDefault: boolean;
}

/**
 * AdminCustomerListResponse.summary.byType (BR-91j): visible customers per type. `individual` is
 * RETAIL, `business` is B2B + HORECA, the same grouping as the directory's type chips.
 */
export interface CustomerTypeCountsDto {
  retail: number;
  b2b: number;
  horeca: number;
  individual: number;
  business: number;
}

/** AdminCustomerListResponse.summary: counts over the whole visible set (BR-91e). */
export interface CustomerListSummaryDto {
  total: number;
  active: number;
  new: number;
  /** BR-91j. Optional so an API from before 2026-12-23 still parses; the type cards then dash. */
  byType?: CustomerTypeCountsDto;
  /** BR-323: RETAIL customers (= byType.individual). */
  individual?: number;
  /** BR-323: B2B + HORECA customers (= byType.business). */
  business?: number;
  /** BR-323: business customers whose GST & business record is INCOMPLETE (whole visible set). */
  businessIncomplete?: number;
}

export interface CustomerListPage {
  items: AdminCustomerListItemDto[];
  page: { nextCursor: string | null; hasMore: boolean };
  summary: CustomerListSummaryDto;
}

/** docs/openapi.yaml listAdminCustomers `sort` allow-list (BR-115); the server default is `name`. */
export type CustomerSort =
  | 'name' | '-name'
  | 'createdAt' | '-createdAt'
  | 'lifetimeValue' | '-lifetimeValue'
  | 'totalOrders' | '-totalOrders';

export interface ListCustomersParams {
  q?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
  sort?: CustomerSort | undefined;
  /** BR-323: only RETAIL (`INDIVIDUAL`) or only B2B + HORECA (`BUSINESS`) customers. */
  segment?: 'INDIVIDUAL' | 'BUSINESS' | undefined;
  /** BR-323: only business customers whose record is RECORDED / INCOMPLETE. */
  gstRecord?: GstRecordStatus | undefined;
}

/** Customer Directory page size (docs/openapi.yaml listAdminCustomers `limit`, 1-100). */
export const DIRECTORY_PAGE_LIMIT = 100;

/** One Customer Directory page: the search and cursor with the directory's page size. */
export function directoryListParams(q: string | undefined, cursor: string | undefined): ListCustomersParams {
  return { q, cursor, limit: DIRECTORY_PAGE_LIMIT };
}

/**
 * The hub's "Recent customers" request: the newest registrations first (BR-115 `-createdAt`).
 * The server's default `name` order made a just-created customer fall off the list whenever five
 * names sorted before it, so Add Customer looked as if it had saved nothing.
 */
export function recentCustomersParams(q: string | undefined): ListCustomersParams {
  return { q, limit: RECENT_CUSTOMERS_LIMIT, sort: '-createdAt' };
}

/** CustomerAddressInput. */
export interface CustomerAddressInput {
  line1: string;
  line2?: string | null;
  city: string;
  state?: string;
  pincode: string;
}

/** CreateAdminCustomerRequest. */
export interface CreateAdminCustomerBody {
  name: string;
  mobile: string;
  email: string | null;
  customerType: CustomerType;
  businessName: string | null;
  businessType: string | null;
  gstin: string | null;
  preferredWarehouseId: string | null;
  address: CustomerAddressInput | null;
  businessAddress: CustomerAddressInput | null;
}

/** CreateAdminCustomerResponse (201). */
export interface CreateAdminCustomerResponseDto {
  id: string;
  customerCode: string;
  userId: string;
  name: string;
  mobileMasked: string;
  mobile?: string;
  email?: string | null;
  customerType: CustomerType;
  businessName: string | null;
  businessType: string | null;
  gstin: string | null;
  gstVerified: boolean;
  preferredWarehouseId: string | null;
  linkedToExistingUser: boolean;
  createdAt: string;
}

// ─── Hub ─────────────────────────────────────────────────────────────────────

/** The six metric cards, in mobile's order. */
export const METRIC_KEYS = ['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** Period chips, in mobile's order: the `period` of GET /admin/customers/dashboard. */
export const PERIOD_KEYS = ['thisWeek', 'lastWeek', 'thisMonth', 'last30Days', 'allTime'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
export const DEFAULT_PERIOD: PeriodKey = 'thisWeek';

/** The search box text as the API's `q`: trimmed, undefined when empty, capped at the API limit. */
export function searchParam(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, SEARCH_MAX_LENGTH);
}

/**
 * Each card's figure. Total and New come from the list summary (BR-91e); Individual and Business
 * from `summary.byType` (BR-91j), the dash when the API does not send it. Recent Orders and
 * Business Details Pending have no API field (no rule defines them yet), so they are the dash
 * rather than an invented number. Before the summary has loaded every card is the dash.
 */
export function metricValue(key: MetricKey, summary: CustomerListSummaryDto | undefined): string {
  if (summary === undefined) return DASH;
  if (key === 'total') return String(summary.total);
  if (key === 'newRegistrations') return String(summary.new);
  if (key === 'individual') return summary.byType === undefined ? DASH : String(summary.byType.individual);
  if (key === 'business') return summary.byType === undefined ? DASH : String(summary.byType.business);
  return DASH;
}

/** AdminCustomerDashboardResponse.registrationsTrend[]: one bucket of the period. */
export interface CustomerRegistrationTrendBucketDto {
  label: string;
  startDate: string;
  endDate: string;
  count: number;
}

/** AdminCustomerDashboardResponse (GET /admin/customers/dashboard?period=…, customer.list.view). */
export interface AdminCustomerDashboardDto {
  period: PeriodKey;
  total: number;
  individual: number;
  business: number;
  detailsPending: number;
  newRegistrations: number;
  recentOrders: number;
  registrationsTrend: CustomerRegistrationTrendBucketDto[];
}

function isTrendBucket(v: unknown): v is CustomerRegistrationTrendBucketDto {
  if (typeof v !== 'object' || v === null) return false;
  const b = v as Partial<CustomerRegistrationTrendBucketDto>;
  return typeof b.label === 'string' && typeof b.startDate === 'string' && typeof b.endDate === 'string' && isCount(b.count);
}

/**
 * The dashboard body only if it has the documented shape. Anything else becomes the error state
 * with Retry (and the type cards fall back to the list summary), never a card of invented zeros.
 */
export function parseCustomerDashboard(body: unknown): AdminCustomerDashboardDto | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const b = body as Partial<AdminCustomerDashboardDto>;
  const counts = [b.total, b.individual, b.business, b.detailsPending, b.newRegistrations, b.recentOrders];
  if (!counts.every(isCount)) return undefined;
  if (!Array.isArray(b.registrationsTrend) || !b.registrationsTrend.every(isTrendBucket)) return undefined;
  return body as AdminCustomerDashboardDto;
}

/**
 * Each card's figure (mobile dashboardMetricValue): all six from the dashboard once it has loaded.
 * Before that, or when it failed, Total, Individual and Business fall back to the list summary
 * (BR-91e, BR-91j); the period cards are the dash.
 */
export function dashboardMetricValue(
  key: MetricKey,
  dashboard: AdminCustomerDashboardDto | undefined,
  summary: CustomerListSummaryDto | undefined,
): string {
  if (dashboard !== undefined) return String(dashboard[key]);
  if (key === 'total' || key === 'individual' || key === 'business') return metricValue(key, summary);
  return DASH;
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

/** Trend buckets as bars proportional to the busiest bucket; empty when nobody registered. */
export function toRegistrationTrendBars(buckets: readonly CustomerRegistrationTrendBucketDto[] | undefined): RegistrationTrendView {
  if (buckets === undefined || buckets.length === 0) return { rows: [], hasRegistrations: false };
  const max = buckets.reduce((m, b) => (b.count > m ? b.count : m), 0);
  if (max === 0) return { rows: [], hasRegistrations: false };
  return {
    hasRegistrations: true,
    rows: buckets.map((b) => ({
      key: `${b.startDate}_${b.endDate}`,
      label: b.label,
      count: b.count,
      widthPercent: Math.round((b.count / max) * 100),
    })),
  };
}

/** "New registrations this period · This week". */
export function registrationsHeading(period: PeriodKey): string {
  return `${HUB.SECTION_REGISTRATIONS} · ${HUB.PERIOD[period]}`;
}

export type CustomerBadgeTone = 'active' | 'new' | 'inactive';

/** ACTIVE wins; a non-active customer registered inside the activity window is New; else Inactive. */
export function badgeTone(r: Pick<AdminCustomerListItemDto, 'status' | 'isNew'>): CustomerBadgeTone {
  if (r.status === 'ACTIVE') return 'active';
  return r.isNew === true ? 'new' : 'inactive';
}

function hubTypeLabel(type: CustomerType): string {
  return HUB.TYPE[type] ?? HUB.TYPE.unknown;
}

function hubOrdersLabel(totalOrders: number): string {
  if (totalOrders <= 0) return HUB.ORDERS_NONE;
  return totalOrders === 1 ? HUB.ORDERS_ONE : HUB.ORDERS_MANY(totalOrders);
}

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

export function toRecentCustomerView(r: AdminCustomerListItemDto): RecentCustomerView {
  const registered = formatAdminDay(r.createdAt);
  const parts = [
    hubTypeLabel(r.customerType),
    r.mobileMasked,
    registered === '' ? undefined : HUB.REGISTERED(registered),
    r.preferredWarehouseId === null ? HUB.WAREHOUSE_NONE : HUB.WAREHOUSE_SET,
    hubOrdersLabel(r.totalOrders),
  ].filter((part): part is string => part !== undefined);
  const tone = badgeTone(r);
  return {
    id: r.id,
    title: `${r.customerCode} · ${r.name}`,
    badgeLabel: HUB.BADGE[tone],
    badgeTone: tone,
    subtext: parts.join(' · '),
    a11yLabel: HUB.CUSTOMER_A11Y(r.customerCode, r.name),
  };
}

// ─── Directory ───────────────────────────────────────────────────────────────

export type DirFilterType = 'All' | 'Individual' | 'B2B';
export type DirFilterStatus = 'All' | 'Active' | 'New' | 'Inactive';
/** Mobile offers no HORECA chip: "B2B" covers both B2B and HORECA. */
export const DIR_TYPE_FILTERS: readonly DirFilterType[] = ['All', 'Individual', 'B2B'];
export const DIR_STATUS_FILTERS: readonly DirFilterStatus[] = ['All', 'Active', 'New', 'Inactive'];

function matchesType(r: AdminCustomerListItemDto, f: DirFilterType): boolean {
  if (f === 'All') return true;
  if (f === 'Individual') return r.customerType === 'RETAIL';
  return r.customerType === 'B2B' || r.customerType === 'HORECA';
}

function matchesStatus(r: AdminCustomerListItemDto, f: DirFilterStatus): boolean {
  if (f === 'All') return true;
  const tone = badgeTone(r);
  if (f === 'Active') return tone === 'active';
  if (f === 'New') return tone === 'new';
  return tone === 'inactive';
}

/**
 * Client-side, on the rows already loaded, exactly as mobile filters. The list endpoint does take
 * a `status` filter, but mobile does not send it, and the two must agree on what a count means.
 */
export function filterDirectory(
  rows: readonly AdminCustomerListItemDto[],
  type: DirFilterType,
  status: DirFilterStatus,
): AdminCustomerListItemDto[] {
  return rows.filter((r) => matchesType(r, type) && matchesStatus(r, status));
}

function dirTypeLabel(type: CustomerType): string {
  if (type === 'RETAIL') return DIR.TYPE.individual;
  if (type === 'B2B') return DIR.TYPE.b2b;
  if (type === 'HORECA') return DIR.TYPE.horeca;
  return type;
}

export interface DirectoryRowView {
  id: string;
  title: string;
  badgeLabel: string;
  badgeTone: CustomerBadgeTone;
  /** "B2B · ******1234" */
  line1: string;
  /** "3 orders · Last activity 1 Dec 2026" / "No orders" */
  line2: string;
}

export function toDirectoryRowView(r: AdminCustomerListItemDto): DirectoryRowView {
  const tone = badgeTone(r);
  const orders = r.totalOrders > 0 ? DIR.ORDERS(r.totalOrders) : DIR.NO_ORDERS;
  // Mobile prints the raw ISO instant here; the web shows it as the same IST day label the hub
  // uses so the line stays readable. Unreadable values fall back to the raw text, never dropped.
  const activity = r.lastActivityAt ? formatAdminDay(r.lastActivityAt) || r.lastActivityAt : '';
  return {
    id: r.id,
    title: `${r.customerCode} · ${r.name}`,
    badgeLabel: DIR.STATUS[tone],
    badgeTone: tone,
    line1: `${dirTypeLabel(r.customerType)} · ${r.mobileMasked}`,
    line2: activity === '' ? orders : `${orders} · ${DIR.LAST_ACTIVITY} ${activity}`,
  };
}

/** Next cursor page appended to what is loaded; a row already present is not repeated. */
export function appendPage(loaded: readonly AdminCustomerListItemDto[], page: CustomerListPage): AdminCustomerListItemDto[] {
  const seen = new Set(loaded.map((r) => r.id));
  return [...loaded, ...page.items.filter((r) => !seen.has(r.id))];
}

// ─── Add Customer ────────────────────────────────────────────────────────────

export const ADD_CUSTOMER_TYPES: readonly CustomerType[] = ['RETAIL', 'B2B', 'HORECA'];

/** Defaults mobile fills when an address is given without them. */
const DEFAULT_CITY = 'Ooty';
const DEFAULT_STATE = 'Tamil Nadu';
const MOBILE_PREFIX = '+91';

export interface AddCustomerDraft {
  name: string;
  mobile: string;
  email: string;
  customerType: CustomerType;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pinCode: string;
  businessName: string;
  businessType: string;
  gstin: string;
  bizAddressLine1: string;
  bizCity: string;
  bizState: string;
  bizPinCode: string;
  preferredWarehouseId: string | null;
}

export function emptyAddCustomerDraft(): AddCustomerDraft {
  return {
    name: '',
    mobile: '',
    email: '',
    customerType: 'RETAIL',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    pinCode: '',
    businessName: '',
    businessType: '',
    gstin: '',
    bizAddressLine1: '',
    bizCity: '',
    bizState: '',
    bizPinCode: '',
    preferredWarehouseId: null,
  };
}

/** Mobile's rule: at least 10 digits; "91" + 10 digits keeps its country code, else +91 is added. */
export function toE164Mobile(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (digits.length < 10) return null;
  return digits.startsWith('91') && digits.length === 12 ? `+${digits}` : `${MOBILE_PREFIX}${digits}`;
}

/** The first failing check's message, in mobile's order, or null when the draft can be sent. */
export function validateAddCustomer(d: AddCustomerDraft): string | null {
  if (d.name.trim() === '') return ADD.VALIDATION_NAME;
  if (toE164Mobile(d.mobile) === null) return ADD.VALIDATION_MOBILE;
  if (d.customerType !== 'RETAIL' && d.businessName.trim() === '') return ADD.VALIDATION_BUSINESS_NAME;
  return null;
}

function orNull(value: string): string | null {
  const t = value.trim();
  return t === '' ? null : t;
}

function orDefault(value: string, fallback: string): string {
  const t = value.trim();
  return t === '' ? fallback : t;
}

/**
 * The POST /admin/customers body, field for field as mobile's AddCustomerScreen builds it. Call
 * only after validateAddCustomer returned null. An address is sent only when its line 1 is filled.
 */
export function buildCreateCustomerBody(d: AddCustomerDraft): CreateAdminCustomerBody {
  return {
    name: d.name.trim(),
    mobile: toE164Mobile(d.mobile) ?? '',
    email: orNull(d.email),
    customerType: d.customerType,
    businessName: orNull(d.businessName),
    businessType: orNull(d.businessType),
    gstin: orNull(d.gstin),
    preferredWarehouseId: d.preferredWarehouseId,
    address:
      d.addressLine1.trim() !== ''
        ? {
            line1: d.addressLine1.trim(),
            line2: orNull(d.addressLine2),
            city: orDefault(d.city, DEFAULT_CITY),
            state: orDefault(d.state, DEFAULT_STATE),
            pincode: d.pinCode.trim(),
          }
        : null,
    businessAddress:
      d.bizAddressLine1.trim() !== ''
        ? {
            line1: d.bizAddressLine1.trim(),
            city: orDefault(d.bizCity, DEFAULT_CITY),
            state: orDefault(d.bizState, DEFAULT_STATE),
            pincode: d.bizPinCode.trim(),
          }
        : null,
  };
}

// ─── List response guard ─────────────────────────────────────────────────────

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * The list body only if it has the shape the hub and directory draw. A 200 whose body is not an
 * AdminCustomerListResponse must become the error state with Retry, never "0 customers" / "No
 * customers found", which would claim a fact the server never stated.
 */
export function parseCustomerListPage(body: unknown): CustomerListPage | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const b = body as Partial<CustomerListPage>;
  if (!Array.isArray(b.items)) return undefined;
  const s = b.summary as Partial<CustomerListSummaryDto> | undefined;
  if (typeof s !== 'object' || s === null || !isCount(s.total) || !isCount(s.active) || !isCount(s.new)) return undefined;
  // BR-91j: `byType` is optional (older API). A malformed one only costs the two type cards their
  // figure (they dash); the rest of the page is still a well-formed statement from the server.
  if (s.byType !== undefined && !isTypeCounts(s.byType)) {
    const { byType: _dropped, ...rest } = s as CustomerListSummaryDto;
    return { ...(body as CustomerListPage), summary: rest };
  }
  return body as CustomerListPage;
}

function isTypeCounts(v: unknown): v is CustomerTypeCountsDto {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Partial<CustomerTypeCountsDto>;
  return isCount(t.retail) && isCount(t.b2b) && isCount(t.horeca) && isCount(t.individual) && isCount(t.business);
}

// ─── Navigation (mobile back stack as query params, so every step survives a reload) ─────

/**
 * Where a customer screen was opened from: the hub, the directory, or the central support inbox
 * (`inbox`, BR-328: a Support Detail opened from an inbox row).
 */
export type CustomerOrigin = 'hub' | 'directory' | 'inbox';

export function parseOrigin(v: unknown): CustomerOrigin | undefined {
  return v === 'hub' || v === 'directory' || v === 'inbox' ? v : undefined;
}

/** The detail's back returns to where it was opened from (mobile detailOrigin). */
export function customerDetailBack(origin: CustomerOrigin | undefined): { view: 'dashboard' } | { view: 'customer_list' } {
  return origin === 'hub' ? { view: 'dashboard' } : { view: 'customer_list' };
}

/** Support Detail's back: the inbox it was opened from (BR-328), otherwise the customer's Support History. */
export function supportDetailBack(origin: CustomerOrigin | undefined): { view: 'support_inbox' } | { view: 'support_history' } {
  return origin === 'inbox' ? { view: 'support_inbox' } : { view: 'support_history' };
}

// ─── Browser history (in-page back must behave exactly like the browser's Back) ──
//
// Mobile's flow is a stack: Back pops. On the web every screen is a URL, so a forward step pushes a
// history entry. If the in-page back arrow ALSO pushed one, the browser's Back would then walk
// "forward" into the screen just left (hub -> browser Back -> Support History again). So each
// forward entry records, in history.state, the location it was pushed from; an in-page back whose
// target is exactly that location pops the history instead, and any other back replaces the
// current entry (no duplicate entry, no loop).

export const CUSTOMERS_BACK_STATE_KEY = 'tohfaCustomersFrom';

/** Canonical key of a /customers query: order-free, empty values dropped, no view = the hub. */
export function customersLocationKey(params: Readonly<Record<string, unknown>>): string {
  const entries: [string, string][] = [];
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string' && v !== '') entries.push([k, v]);
  }
  if (!entries.some(([k]) => k === 'view')) entries.push(['view', 'dashboard']);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

/** history.state for a forward step taken from `from`. */
export function forwardHistoryState(from: Readonly<Record<string, unknown>>): Record<string, string> {
  return { [CUSTOMERS_BACK_STATE_KEY]: customersLocationKey(from) };
}

/** history.state for an entry that replaces the current one: it keeps the current entry's origin. */
export function replaceHistoryState(current: unknown): Record<string, string> {
  const from = (current as Record<string, unknown> | null)?.[CUSTOMERS_BACK_STATE_KEY];
  return typeof from === 'string' ? { [CUSTOMERS_BACK_STATE_KEY]: from } : {};
}

/** True when the history entry before the current one is exactly `target`. */
export function isPreviousEntry(current: unknown, target: Readonly<Record<string, unknown>>): boolean {
  const from = (current as Record<string, unknown> | null)?.[CUSTOMERS_BACK_STATE_KEY];
  return typeof from === 'string' && from === customersLocationKey(target);
}

/**
 * The sidebar sub-item a /customers URL belongs to. Hub, directory and add have their own item; the
 * GST and support screens and every customer screen keep only the group highlighted.
 */
export function customersNavSection(params: Readonly<Record<string, unknown>>): 'dashboard' | 'customer_list' | 'add_customer' | null {
  const view = params['view'];
  if (view === undefined || view === '' || view === 'dashboard') return 'dashboard';
  if (view === 'customer_list') return 'customer_list';
  if (view === 'add_customer') return 'add_customer';
  return null;
}

// ─── Errors ──────────────────────────────────────────────────────────────────

/**
 * Worded message for whatever a call threw (mobile adminErrorKey): the interceptor's ApiError
 * carries `problem.code`; an HttpErrorResponse with status 0 is a network failure.
 *
 * A screen that passes `conflict` handles CONFLICT itself (Add Customer, BR-160g): a `detail` the
 * screen knows (`conflictByDetail`) is shown in the catalogue's wording, an unknown `detail` is
 * shown as the server wrote it (it names the clashing identifier, which beats a wrong guess), and
 * only a 409 with no detail falls back to `conflict`. Elsewhere `detail` is not shown. An INTERNAL
 * problem carrying a `traceId` gets it appended so support can find the request in the logs.
 */
export function errorMessage(
  err: unknown,
  overrides: { conflict?: string; conflictByDetail?: Readonly<Record<string, string>> } = {},
): string {
  const e = err as { problem?: { code?: unknown; detail?: unknown; traceId?: unknown }; status?: unknown } | null;
  const code = typeof e?.problem?.code === 'string' ? e.problem.code : undefined;
  if (code === 'CONFLICT' && overrides.conflict !== undefined) {
    const detail = typeof e?.problem?.detail === 'string' ? e.problem.detail.trim() : '';
    if (detail === '') return overrides.conflict;
    return overrides.conflictByDetail?.[detail.replace(/\.$/, '')] ?? detail;
  }
  if (code === 'INTERNAL' && typeof e?.problem?.traceId === 'string' && e.problem.traceId !== '') {
    return `${ERROR_STRINGS['INTERNAL']!} ${ERROR_STRINGS['INTERNAL_REFERENCE']!} ${e.problem.traceId}`;
  }
  if (code !== undefined && ERROR_STRINGS[code] !== undefined) return ERROR_STRINGS[code]!;
  if (code === undefined && e?.status === 0) return ERROR_STRINGS['network']!;
  return ERROR_STRINGS['generic']!;
}

// ═══ Customer detail flow (phase 2) ═════════════════════════════════════════
//
// Copied rule for rule from the Super Admin mobile flow (Dev: screens/warehouse/customers/
// mappers.ts and the screens named in each section, screens/warehouse/wallet-cashtopup/mappers.ts).
// Every mapper is an allow-list (BR-16): it copies named fields only, so a farm field a future
// server adds can never reach a screen. Money is read as text into integer paise (root CLAUDE.md
// §2.2) and weights into integer grams; a figure the server did not send is the dash, never 0.

export const CUSTOMER_DETAIL_PERMISSION = 'customer.detail.view';
/** Orders AND purchases (docs/openapi.yaml listAdminCustomerOrders / listAdminCustomerPurchases). */
export const CUSTOMER_PURCHASES_PERMISSION = 'customer.purchase_history.view';
export const CUSTOMER_WALLET_PERMISSION = 'customer.wallet.view';
export const CUSTOMER_ISSUES_PERMISSION = 'customer.issues.view';
export const CUSTOMER_SUPPORT_PERMISSION = 'customer.support_history.view';
export const CASH_TOPUP_PERMISSION = 'wallet.cash_topup.process';
/** BR-18e: the top-up also needs this; holding only one of the two is 403. */
export const CASH_TOPUP_FISCAL_TAG_PERMISSION = 'wallet.cash_topup.fiscal_tag';
/** Mobile draws "New Sale" only with this code. */
export const NEW_SALE_PERMISSION = 'invoice.generate';

export type Tone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

export interface InfoField {
  label: string;
  value: string;
}

function has<K extends string>(table: Readonly<Record<K, unknown>>, key: unknown): key is K {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid route value, or undefined (a CUS- code is not an id the API can look up). */
export function uuidParam(value: unknown): string | undefined {
  return typeof value === 'string' && UUID_RE.test(value) ? value : undefined;
}

// ─── Money and time ──────────────────────────────────────────────────────────

/** An API Money string as integer paise; null for anything that is not one (never a float). */
export function moneyToPaise(value: unknown): Paise | null {
  if (typeof value !== 'string') return null;
  try {
    const paise = toPaise(parseMoney(value));
    return Number.isSafeInteger(paise) ? paise : null;
  } catch {
    return null;
  }
}

/** "₹21,980.50"; whole rupees drop ".00" (mobile formatPaise). */
export function formatPaise(paise: Paise): string {
  return format(fromPaise(paise)).replace(/\.00$/, '');
}

function paiseLabel(paise: Paise | null): string {
  return paise === null ? DASH : formatPaise(paise);
}

/** The rupee text of an amount for an input box: 50000 -> "500", 100050 -> "1000.50". */
export function rupeesText(paise: Paise): string {
  return fromPaise(paise).replace(/\.00$/, '');
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function istDayNumber(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

/** "Today · 10:05 AM", "Yesterday · …", "13 Oct 2026 · …" in IST; '' when not a date (mobile formatAdminDate). */
export function formatAdminDate(iso: string, now: Date): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + IST_OFFSET_MS);
  const back = istDayNumber(now.getTime()) - istDayNumber(ms);
  const day = back === 0 ? DT.TODAY : back === 1 ? DT.YESTERDAY : formatAdminDay(iso);
  return `${day} · ${timeLabel(d)}`;
}

function timeLabel(istShifted: Date): string {
  const h = istShifted.getUTCHours();
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${String(istShifted.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? DT.AM : DT.PM}`;
}

/** "10:05 AM" in IST; '' when not a date (mobile formatAdminTime). */
export function formatAdminTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? timeLabel(new Date(ms + IST_OFFSET_MS)) : '';
}

function dateLabel(iso: string | null | undefined, now: Date): string {
  return typeof iso === 'string' ? formatAdminDate(iso, now) || DASH : DASH;
}

function countOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Next cursor page appended to what is loaded; a row already present is not repeated. */
export function appendUnique<T>(loaded: readonly T[], next: readonly T[], keyOf: (row: T) => string): T[] {
  const seen = new Set(loaded.map(keyOf));
  return [...loaded, ...next.filter((r) => !seen.has(keyOf(r)))];
}

function matchesQuery(query: string, ...fields: (string | null)[]): boolean {
  const q = query.trim().toLowerCase();
  return q === '' || fields.some((f) => f !== null && f.toLowerCase().includes(q));
}

// ─── DTOs (docs/openapi.yaml tag Customers) ──────────────────────────────────

export interface CustomerPageParams {
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** AdminCustomerDetail: an allow-list with no farm field (BR-16, BR-92). */
export interface AdminCustomerDetailDto {
  id: string;
  customerCode: string;
  name: string;
  mobileMasked: string;
  mobile?: string;
  email?: string | null;
  customerType: CustomerType;
  businessName: string | null;
  businessType?: string | null;
  gstin?: string | null;
  gstVerified?: boolean;
  status: CustomerStatus;
  isNew: boolean;
  preferredWarehouseId: string | null;
  totalOrders: number;
  lifetimeValue: string;
  walletBalance: string;
  lastOrderAt: string | null;
  lastActivityAt: string | null;
  piiMasked: boolean;
  createdAt: string;
  /** BR-323 GST & business record (see AdminCustomerListItemDto). */
  contactPerson?: string | null;
  businessPhone?: string | null;
  businessEmail?: string | null;
  registeredBusinessName?: string | null;
  gstRegisteredAddress?: string | null;
  businessAddress?: AdminCustomerAddressDto | null;
  gstRecordStatus?: GstRecordStatus | null;
  missingRequired?: GstMissingItem[];
  updatedAt?: string;
  /** BR-323: ISSUED / CREDIT_NOTED invoices, credit notes excluded. */
  invoicesIssued?: number;
}

/** UpdateAdminCustomerRequest (PATCH /admin/customers/{id}): only the keys being changed; null clears. */
export interface UpdateAdminCustomerBody {
  businessName?: string | null;
  businessType?: string | null;
  contactPerson?: string | null;
  businessPhone?: string | null;
  businessEmail?: string | null;
  /** These three also need customer.gst_details.manage (BR-323 rule 6). */
  gstin?: string | null;
  registeredBusinessName?: string | null;
  gstRegisteredAddress?: string | null;
  businessAddress?: CustomerAddressInput | null;
}

export interface AdminCustomerOrderDto {
  id: string;
  orderNumber: string;
  channel: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  warehouseId: string;
  itemCount: number;
  totalAmount: string;
  invoiceNumber: string | null;
  placedAt: string;
  completedAt: string | null;
}

/** One purchased order LINE (AdminCustomerPurchase), farm-anonymous (BR-16, BR-90). */
export interface AdminCustomerPurchaseDto {
  orderId: string;
  orderNumber: string;
  channel: string;
  warehouseId: string;
  productId: string;
  productName: string;
  grade: string;
  qtyKg: string;
  unitPrice: string;
  lineTotal: string;
  purchasedAt: string;
}

export interface AdminCustomerWalletSummaryDto {
  customerId: string;
  walletId: string;
  balance: string;
  totalCredited?: string;
  totalUsed?: string;
  currency: 'INR';
  status: string;
  transactionCount: number;
  lastTransactionAt: string | null;
}

/** WalletTransaction: one ledger row, amount signed (negative = debit). */
export interface WalletTransactionDto {
  id: string;
  walletId: string;
  txnType: string;
  amount: string;
  balanceAfter: string;
  refType: string | null;
  refId: string | null;
  fiscalCashTag: string | null;
  warehouseId: string | null;
  performedBy: string | null;
  performedAt: string;
  remarks: string | null;
}

/** AdminCustomerIssue: a return request; `reference` is a label, never a key (BR-91h). */
export interface AdminCustomerIssueDto {
  id: string;
  kind: 'RETURN';
  reference: string;
  orderId: string | null;
  orderNumber: string | null;
  status: string;
  reason: string | null;
  /** ABSENT until an inspection recorded an accepted quantity. */
  refundAmount?: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminCustomerSupportTicketDto {
  id: string;
  ticketNumber: string;
  categoryCode: string;
  subject: string;
  status: string;
  priority: string;
  /** BR-329: who the ticket is assigned to; null (or absent on an older server) = unassigned. */
  assignedTo?: { id: string; name: string } | null;
  messageCount: number;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCustomerSupportMessageDto {
  id: string;
  ticketId: string;
  senderUserId: string | null;
  senderRole: string;
  message: string;
  isInternal: boolean;
  redacted: boolean;
  attachmentUrl: string | null;
  createdAt: string;
}

export interface AdminCustomerSupportTicketDetailDto extends AdminCustomerSupportTicketDto {
  description: string;
  messages: AdminCustomerSupportMessageDto[];
}

// ─── Profile (CustomerDetailsScreen) ─────────────────────────────────────────

export const DETAIL_TABS = ['Overview', 'Orders', 'Purchases', 'Wallet', 'Issues', 'Support'] as const;
export type DetailTab = (typeof DETAIL_TABS)[number];

/** The `tab` query value as a tab; anything else opens Overview. */
export function parseDetailTab(value: unknown): DetailTab {
  if (typeof value !== 'string') return 'Overview';
  return DETAIL_TABS.find((t) => t.toLowerCase() === value.toLowerCase()) ?? 'Overview';
}

const CUSTOMER_STATUS: Readonly<Record<string, { label: string; tone: Tone }>> = {
  ACTIVE: { label: DET.STATUS.active, tone: 'success' },
  INACTIVE: { label: DET.STATUS.inactive, tone: 'danger' },
};

export interface CustomerProfileView {
  id: string;
  code: string;
  name: string;
  initials: string;
  /** As sent (BR-92); kept for the cash top-up, which only ever shows the masked mobile. */
  mobileMasked: string;
  /** The full mobile only when the server sent it unmasked, else the masked one. */
  mobileText: string;
  /** Only for an unmasked profile that carries one. */
  email: string | null;
  statusLabel: string;
  statusTone: Tone;
  typeLabel: string;
  businessName: string | null;
  ordersText: string;
  lifetimeValueLabel: string;
  walletBalancePaise: Paise | null;
  walletBalanceLabel: string;
  lastOrderLabel: string;
  lastActivityLabel: string;
  registeredLabel: string;
}

function initialsOf(name: string): string {
  return name
    .split(' ')
    .map((part) => part[0] ?? '')
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

export function toCustomerProfile(dto: AdminCustomerDetailDto, now: Date): CustomerProfileView {
  const status = CUSTOMER_STATUS[dto.status] ?? { label: DET.STATUS.unknown, tone: 'neutral' as Tone };
  // Masked means masked: full values are dropped even if a response carried them (BR-92).
  const masked = dto.piiMasked !== false;
  const fullMobile = masked ? null : textOrNull(dto.mobile);
  const walletBalancePaise = moneyToPaise(dto.walletBalance);
  const orders = countOf(dto.totalOrders);
  return {
    id: dto.id,
    code: dto.customerCode,
    name: dto.name,
    initials: initialsOf(dto.name),
    mobileMasked: dto.mobileMasked,
    mobileText: fullMobile ?? dto.mobileMasked,
    email: masked ? null : textOrNull(dto.email),
    statusLabel: status.label,
    statusTone: status.tone,
    typeLabel: has(DET.TYPE, dto.customerType) ? DET.TYPE[dto.customerType] : DASH,
    businessName: textOrNull(dto.businessName),
    ordersText: orders === null ? DASH : String(orders),
    lifetimeValueLabel: paiseLabel(moneyToPaise(dto.lifetimeValue)),
    walletBalancePaise,
    walletBalanceLabel: paiseLabel(walletBalancePaise),
    lastOrderLabel: dateLabel(dto.lastOrderAt, now),
    lastActivityLabel: dateLabel(dto.lastActivityAt, now),
    registeredLabel: (typeof dto.createdAt === 'string' && formatAdminDay(dto.createdAt)) || DASH,
  };
}

/** "Basic Information", two fields per row as mobile lays them out. */
export function basicInfoRows(p: CustomerProfileView): InfoField[][] {
  const F = DET.F;
  return [
    [
      { label: F.customerName, value: p.name },
      { label: F.customerId, value: p.code },
    ],
    p.email !== null
      ? [
          { label: F.mobile, value: p.mobileText },
          { label: F.email, value: p.email },
        ]
      : [{ label: F.mobile, value: p.mobileText }],
    [
      { label: F.accountStatus, value: p.statusLabel },
      { label: F.registrationDate, value: p.registeredLabel },
    ],
    p.businessName === null
      ? [{ label: F.customerType, value: p.typeLabel }]
      : [
          { label: F.customerType, value: p.typeLabel },
          { label: F.businessName, value: p.businessName },
        ],
  ];
}

/** "Activity Summary": Completed / Cancelled / Open Issues have no API figure, so the dash. */
export function activityRows(p: CustomerProfileView): InfoField[][] {
  const F = DET.F;
  return [
    [
      { label: F.totalOrders, value: p.ordersText },
      { label: F.totalPurchaseValue, value: p.lifetimeValueLabel },
    ],
    [
      { label: F.lastOrder, value: p.lastOrderLabel },
      { label: F.lastActivity, value: p.lastActivityLabel },
    ],
    [
      { label: F.completed, value: DASH },
      { label: F.cancelled, value: DASH },
    ],
    [{ label: F.openIssues, value: DASH }],
  ];
}

// ─── Orders (CustomerOrdersScreen) ───────────────────────────────────────────

type OrderUiStatus = keyof typeof ORD.STATUS;
export type OrderCategory = 'Active' | 'Completed' | 'Cancelled';
export const ORDER_TABS = ['All', 'Active', 'Completed', 'Cancelled'] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

/** docs/openapi.yaml AdminOrderDetail.status, every value: ui status, tone, tab. */
const ORDER_STATUS: Readonly<Record<string, { ui: OrderUiStatus; tone: Tone; category: OrderCategory }>> = {
  PENDING_PAYMENT: { ui: 'pendingPayment', tone: 'neutral', category: 'Active' },
  CONFIRMED: { ui: 'confirmed', tone: 'warning', category: 'Active' },
  PACKED: { ui: 'packed', tone: 'info', category: 'Active' },
  READY_FOR_PICKUP: { ui: 'readyForPickup', tone: 'success', category: 'Active' },
  DISPATCHED: { ui: 'dispatched', tone: 'info', category: 'Active' },
  OUT_FOR_DELIVERY: { ui: 'outForDelivery', tone: 'info', category: 'Active' },
  DELIVERED: { ui: 'delivered', tone: 'success', category: 'Completed' },
  PICKED_UP: { ui: 'pickedUp', tone: 'success', category: 'Completed' },
  CANCELLED: { ui: 'cancelled', tone: 'danger', category: 'Cancelled' },
  RETURNED: { ui: 'returned', tone: 'danger', category: 'Cancelled' },
};

function channelLabel(channel: string): string {
  return has(ORD.CHANNEL, channel) ? ORD.CHANNEL[channel] : DASH;
}

export interface CustomerOrderRow {
  id: string;
  orderNumber: string;
  statusLabel: string;
  tone: Tone;
  /** null for a status the app does not know: listed under All only. */
  category: OrderCategory | null;
  channelLabel: string;
  paymentStatusLabel: string;
  itemsLabel: string;
  amountLabel: string;
  placedLabel: string;
  invoiceNumber: string | null;
  invoiceLabel: string | null;
}

export function toCustomerOrderRow(dto: AdminCustomerOrderDto, now: Date): CustomerOrderRow {
  const st = ORDER_STATUS[dto.status];
  const items = countOf(dto.itemCount);
  const invoiceNumber = textOrNull(dto.invoiceNumber);
  return {
    id: dto.id,
    orderNumber: dto.orderNumber,
    statusLabel: ORD.STATUS[st?.ui ?? 'unknown'],
    tone: st?.tone ?? 'neutral',
    category: st?.category ?? null,
    channelLabel: channelLabel(dto.channel),
    paymentStatusLabel: has(ORD.PAYMENT, dto.paymentStatus) ? ORD.PAYMENT[dto.paymentStatus] : DASH,
    itemsLabel: items === null ? DASH : items === 1 ? ORD.ITEMS_ONE : ORD.ITEMS_MANY(items),
    amountLabel: paiseLabel(moneyToPaise(dto.totalAmount)),
    placedLabel: dateLabel(dto.placedAt, now),
    invoiceNumber,
    invoiceLabel: invoiceNumber === null ? null : ORD.INVOICE(invoiceNumber),
  };
}

/** Tab and search narrow what is loaded, as on mobile (the API filters by neither). */
export function filterOrders(rows: readonly CustomerOrderRow[], tab: OrderTab, query: string): CustomerOrderRow[] {
  return rows.filter((r) => (tab === 'All' || r.category === tab) && matchesQuery(query, r.orderNumber, r.invoiceNumber));
}

// ─── Purchases (PurchaseHistoryScreen) ───────────────────────────────────────

export interface PurchaseRow {
  key: string;
  orderId: string;
  orderNumber: string;
  channelLabel: string;
  productName: string;
  /** "Carrot · Grade 1" */
  lineLabel: string;
  /** "12.5 kg × ₹40" */
  qtyDetail: string;
  amountLabel: string;
  purchasedLabel: string;
}

export function toPurchaseRow(dto: AdminCustomerPurchaseDto, now: Date): PurchaseRow {
  const grams = typeof dto.qtyKg === 'string' ? parseKgToGrams(dto.qtyKg) : null;
  const grade = has(PUR.GRADE, dto.grade) ? PUR.GRADE[dto.grade] : PUR.GRADE.unknown;
  return {
    key: `${dto.orderId}:${dto.productId}:${dto.grade}:${dto.purchasedAt}`,
    orderId: dto.orderId,
    orderNumber: dto.orderNumber,
    channelLabel: channelLabel(dto.channel),
    productName: dto.productName,
    lineLabel: `${dto.productName} · ${grade}`,
    qtyDetail: `${grams === null ? DASH : formatKg(grams)} × ${paiseLabel(moneyToPaise(dto.unitPrice))}`,
    amountLabel: paiseLabel(moneyToPaise(dto.lineTotal)),
    purchasedLabel: dateLabel(dto.purchasedAt, now),
  };
}

export function filterPurchases(rows: readonly PurchaseRow[], query: string): PurchaseRow[] {
  return rows.filter((r) => matchesQuery(query, r.productName, r.orderNumber));
}

// ─── Issues (CustomerIssuesScreen, CustomerIssueDetailScreen) ────────────────

/** docs/openapi.yaml ReturnStatus, every value. */
const ISSUE_STATUS: Readonly<Record<string, { ui: keyof typeof ISS.STATUS; tone: Tone }>> = {
  PENDING: { ui: 'pending', tone: 'info' },
  INSPECTED: { ui: 'inspected', tone: 'warning' },
  APPROVED: { ui: 'approved', tone: 'warning' },
  REJECTED: { ui: 'rejected', tone: 'danger' },
  REFUND_PENDING_BANK: { ui: 'refundPendingBank', tone: 'warning' },
  REFUNDED: { ui: 'refunded', tone: 'success' },
};

export interface CustomerIssueRow {
  id: string;
  reference: string;
  orderNumber: string | null;
  /** "Order SO-1", or null when the issue has no order. */
  orderLabel: string | null;
  statusLabel: string;
  tone: Tone;
  reason: string | null;
  refundLabel: string | null;
  createdLabel: string;
  resolvedLabel: string | null;
}

export function toCustomerIssueRow(dto: AdminCustomerIssueDto, now: Date): CustomerIssueRow {
  const st = ISSUE_STATUS[dto.status];
  const orderNumber = textOrNull(dto.orderNumber);
  // ABSENT until an inspection (BR-91h): no refund figure, not a zero one.
  const refund = dto.refundAmount === undefined ? null : moneyToPaise(dto.refundAmount);
  return {
    id: dto.id,
    reference: dto.reference,
    orderNumber,
    orderLabel: orderNumber === null ? null : ISS.ORDER(orderNumber),
    statusLabel: ISS.STATUS[st?.ui ?? 'unknown'],
    tone: st?.tone ?? 'neutral',
    reason: textOrNull(dto.reason),
    refundLabel: refund === null ? null : formatPaise(refund),
    createdLabel: dateLabel(dto.createdAt, now),
    resolvedLabel: dto.resolvedAt === null ? null : dateLabel(dto.resolvedAt, now),
  };
}

export function issueDetailRows(issue: CustomerIssueRow, customerName: string): InfoField[][] {
  const F = ISS.F;
  const rows: InfoField[][] = [
    [
      { label: F.issueId, value: issue.reference },
      { label: F.order, value: issue.orderNumber ?? DASH },
    ],
    [
      { label: F.customer, value: customerName },
      { label: F.status, value: issue.statusLabel },
    ],
    [
      { label: F.created, value: issue.createdLabel },
      { label: F.resolved, value: issue.resolvedLabel ?? DASH },
    ],
  ];
  if (issue.refundLabel !== null) rows.push([{ label: F.acceptedValue, value: issue.refundLabel }]);
  return rows;
}

// ─── Support tickets (SupportHistoryScreen, CustomerSupportDetailScreen) ─────

/** Mobile TicketUiStatus. */
export type TicketUiStatus = keyof typeof SUP.STATUS;

const TICKET_STATUS: Readonly<Record<string, { ui: TicketUiStatus; tone: Tone }>> = {
  OPEN: { ui: 'open', tone: 'info' },
  IN_PROGRESS: { ui: 'inProgress', tone: 'warning' },
  RESOLVED: { ui: 'resolved', tone: 'success' },
  CLOSED: { ui: 'closed', tone: 'neutral' },
  CANCELLED: { ui: 'cancelled', tone: 'neutral' },
};

export interface SupportTicketRow {
  id: string;
  status: TicketUiStatus;
  /** BR-329: id and display name only. */
  assignee: { id: string; name: string } | null;
  ticketNumber: string;
  subject: string;
  categoryLabel: string;
  priorityLabel: string;
  /** "{subject} · {category}" */
  subjectLine: string;
  statusLabel: string;
  tone: Tone;
  createdLabel: string;
  resolvedLabel: string | null;
}

export function toSupportTicketRow(dto: AdminCustomerSupportTicketDto, now: Date): SupportTicketRow {
  const st = TICKET_STATUS[dto.status];
  const categoryLabel = has(SUP.CATEGORY, dto.categoryCode) ? SUP.CATEGORY[dto.categoryCode] : DASH;
  return {
    id: dto.id,
    status: st?.ui ?? 'unknown',
    assignee: dto.assignedTo === undefined || dto.assignedTo === null ? null : { id: dto.assignedTo.id, name: dto.assignedTo.name },
    ticketNumber: dto.ticketNumber,
    subject: dto.subject,
    categoryLabel,
    priorityLabel: has(SUP.PRIORITY, dto.priority) ? SUP.PRIORITY[dto.priority] : DASH,
    subjectLine: `${dto.subject} · ${categoryLabel}`,
    statusLabel: SUP.STATUS[st?.ui ?? 'unknown'],
    tone: st?.tone ?? 'neutral',
    createdLabel: dateLabel(dto.createdAt, now),
    resolvedLabel: dto.resolvedAt === null ? null : dateLabel(dto.resolvedAt, now),
  };
}

export interface SupportMessageView {
  id: string;
  senderLabel: string;
  fromCustomer: boolean;
  body: string;
  isInternal: boolean;
  redacted: boolean;
  hasAttachment: boolean;
  atLabel: string;
}

export interface SupportTicketDetailView extends SupportTicketRow {
  description: string;
  messages: SupportMessageView[];
  /** BR-97i: a CLOSED ticket takes no further replies. */
  canReply: boolean;
}

/** A ticket and its thread in the server's order (oldest first). */
export function toSupportTicketDetail(dto: AdminCustomerSupportTicketDetailDto, now: Date): SupportTicketDetailView {
  const row = toSupportTicketRow(dto, now);
  return {
    ...row,
    canReply: row.status !== 'closed',
    description: dto.description,
    messages: (dto.messages ?? []).map((m) => {
      // senderRole is derived free text; the screen only needs customer vs. staff.
      const fromCustomer = m.senderRole === 'CUSTOMER';
      return {
        id: m.id,
        senderLabel: fromCustomer ? SUP.SENDER.customer : SUP.SENDER.staff,
        fromCustomer,
        body: m.message,
        isInternal: m.isInternal === true,
        redacted: m.redacted === true,
        hasAttachment: textOrNull(m.attachmentUrl) !== null,
        atLabel: dateLabel(m.createdAt, now),
      };
    }),
  };
}

export function supportInfoRows(d: SupportTicketDetailView, customerName: string): InfoField[][] {
  const F = SUP.F;
  return [
    [
      { label: F.supportId, value: d.ticketNumber },
      { label: F.customer, value: customerName },
    ],
    [
      { label: F.category, value: d.categoryLabel },
      { label: F.subject, value: d.subject },
    ],
    [
      { label: F.created, value: d.createdLabel },
      { label: F.status, value: d.statusLabel },
    ],
    // A ticket carries no order: the design's Order field stays, with a dash.
    [
      { label: F.priority, value: d.priorityLabel },
      { label: F.order, value: DASH },
    ],
    // BR-329: every reader of the ticket sees who it is assigned to.
    [{ label: ASSIGN.ASSIGNED_TO, value: d.assignee?.name ?? ASSIGN.UNASSIGNED }],
  ];
}

export function supportResolutionRows(d: SupportTicketDetailView): InfoField[][] {
  const F = SUP.F;
  return [
    [
      { label: F.status, value: d.statusLabel },
      { label: F.resolvedDate, value: d.resolvedLabel ?? DASH },
    ],
    [{ label: F.resolvedBy, value: DASH }],
  ];
}

/** The four pending timeline steps mobile draws above the thread (no API behind them). */
export const SUPPORT_ACTIVITY_STEPS: readonly string[] = SUP.ACTIVITY_STEPS.map((title) => `${title} · ${DASH}`);

export function filterTickets(rows: readonly SupportTicketRow[], query: string): SupportTicketRow[] {
  return rows.filter((r) => matchesQuery(query, r.ticketNumber, r.subject));
}

// ─── Wallet (CustomerWalletScreen, TopUpDetailsScreen) ───────────────────────

const WALLET_STATUS: Readonly<Record<string, keyof typeof WAL.STATUS>> = {
  ACTIVE: 'active',
  FROZEN: 'frozen',
  CLOSED: 'closed',
};

export interface CustomerWalletView {
  balancePaise: Paise | null;
  balanceLabel: string;
  statusLabel: string;
  transactionCountText: string;
  lastTransactionLabel: string;
  /** BR-129: the dash when the summary carries no figure. */
  totalCreditedLabel: string;
  totalUsedLabel: string;
}

export function toCustomerWallet(dto: AdminCustomerWalletSummaryDto, now: Date): CustomerWalletView {
  const balancePaise = moneyToPaise(dto.balance);
  const count = countOf(dto.transactionCount);
  return {
    balancePaise,
    balanceLabel: paiseLabel(balancePaise),
    statusLabel: WAL.STATUS[WALLET_STATUS[dto.status] ?? 'unknown'],
    transactionCountText: count === null ? DASH : String(count),
    lastTransactionLabel: dateLabel(dto.lastTransactionAt, now),
    totalCreditedLabel: dto.totalCredited === undefined ? DASH : paiseLabel(moneyToPaise(dto.totalCredited)),
    totalUsedLabel: dto.totalUsed === undefined ? DASH : paiseLabel(moneyToPaise(dto.totalUsed)),
  };
}

export interface WalletTxnRow {
  id: string;
  typeLabel: string;
  debit: boolean;
  amountLabel: string;
  previousBalanceLabel: string;
  balanceAfterLabel: string;
  performedLabel: string;
  /** The fiscal cash tag, else the remarks; null when neither. */
  reference: string | null;
}

/**
 * One ledger row with the server's sign. The previous balance is balanceAfter - amount in integer
 * paise, exact for a ledger row (the stored balance is the sum of the rows, BR-93e).
 */
export function toWalletTxnRow(dto: WalletTransactionDto, now: Date): WalletTxnRow {
  const amount = moneyToPaise(dto.amount);
  const after = moneyToPaise(dto.balanceAfter);
  return {
    id: dto.id,
    typeLabel: has(WAL.TXN, dto.txnType) ? WAL.TXN[dto.txnType] : WAL.TXN.unknown,
    debit: amount !== null && amount < 0,
    amountLabel: paiseLabel(amount),
    previousBalanceLabel: paiseLabel(amount === null || after === null ? null : after - amount),
    balanceAfterLabel: paiseLabel(after),
    performedLabel: dateLabel(dto.performedAt, now),
    reference: textOrNull(dto.fiscalCashTag) ?? textOrNull(dto.remarks),
  };
}

/** The list's amount: a debit as signed, a credit with "+". */
export function walletTxnAmountText(row: WalletTxnRow): string {
  return row.debit ? row.amountLabel : `+${row.amountLabel}`;
}

function pairUp(fields: InfoField[]): InfoField[][] {
  const rows: InfoField[][] = [];
  for (let i = 0; i < fields.length; i += 2) rows.push(fields.slice(i, i + 2));
  return rows;
}

/**
 * Transaction Detail: present fields only, two per row. The ledger row carries a warehouse id but
 * no name, and an all-warehouse admin has no name for it either, so (as on mobile) no Warehouse row.
 */
export function walletTxnDetailRows(row: WalletTxnRow): InfoField[][] {
  const D = WAL.D;
  const fields: InfoField[] = [
    { label: D.id, value: row.id },
    { label: D.type, value: row.typeLabel },
    { label: D.amount, value: row.amountLabel },
    { label: D.previousBalance, value: row.previousBalanceLabel },
    { label: D.newBalance, value: row.balanceAfterLabel },
    { label: D.dateTime, value: row.performedLabel },
  ];
  if (row.reference !== null) fields.push({ label: D.reference, value: row.reference });
  return pairUp(fields);
}

// ─── Cash top-up (CashTopUpScreen → FiscalTagScreen → Confirm → Success) ─────

/**
 * BR-19: the per-transaction cash cap, in integer paise. SPEC GAP: the API exposes no
 * system_config value to clients, so (exactly as mobile config/businessThresholds.ts) this mirrors
 * `system_config.cash_topup_cap` ('10000.00', db/seed/001_reference.sql) in ONE named place. It is
 * UX only: the server compares against the real config and answers 422 CASH_LIMIT_EXCEEDED.
 */
export const CASH_TOPUP_CAP_PAISE: Paise = 1_000_000;
/** The design's quick-pick amounts (₹500, ₹1,000, ₹2,000, ₹5,000). A UI shortcut, not a threshold. */
export const TOP_UP_PRESETS_PAISE: readonly Paise[] = [50_000, 100_000, 200_000, 500_000];
/** docs/openapi.yaml CashTopupCreate.fiscalCashTag minLength / maxLength. */
export const FISCAL_TAG_MIN_LENGTH = 3;
export const FISCAL_TAG_MAX_LENGTH = 60;

const RUPEE_INPUT_RE = /^\d+(\.\d{1,2})?$/;

export type AmountCheck = { ok: true; paise: Paise } | { ok: false; error: string };

/** BR-19: typed rupees -> integer paise, positive and at most the cap (inclusive). */
export function parseTopUpAmount(text: string, capPaise: Paise = CASH_TOPUP_CAP_PAISE): AmountCheck {
  const cleaned = text.replace(/₹/g, '').replace(/,/g, '').trim();
  const paise = RUPEE_INPUT_RE.test(cleaned) ? toPaise(parseMoney(cleaned)) : null;
  if (paise === null || !Number.isSafeInteger(paise) || paise <= 0) return { ok: false, error: TOP.ERROR_AMOUNT_INVALID };
  if (paise > capPaise) return { ok: false, error: TOP.ERROR_ABOVE_CAP(formatPaise(capPaise)) };
  return { ok: true, paise };
}

export type FiscalTagCheck = { ok: true; tag: string } | { ok: false; error: string };

/** BR-18: required, 3..60 characters once trimmed; the trimmed tag is what is sent. */
export function validateFiscalTag(text: string): FiscalTagCheck {
  const tag = text.trim();
  if (tag === '') return { ok: false, error: TOP.ERROR_TAG_REQUIRED };
  if (tag.length < FISCAL_TAG_MIN_LENGTH) return { ok: false, error: TOP.ERROR_TAG_TOO_SHORT(FISCAL_TAG_MIN_LENGTH) };
  if (tag.length > FISCAL_TAG_MAX_LENGTH) return { ok: false, error: TOP.ERROR_TAG_TOO_LONG(FISCAL_TAG_MAX_LENGTH) };
  return { ok: true, tag };
}

/** docs/openapi.yaml CashTopupCreate. */
export interface CashTopupBody {
  amount: Money;
  warehouseId: string;
  fiscalCashTag: string;
}

/** The body, rebuilt field by field; the amount is the exact Money string of the paise. */
export function buildCashTopupBody(input: { amountPaise: Paise; warehouseId: string; fiscalCashTag: string }): CashTopupBody {
  return { amount: fromPaise(input.amountPaise), warehouseId: input.warehouseId, fiscalCashTag: input.fiscalCashTag };
}

export interface IdempotencyKeys {
  /** The same customer + body reuses its key (a retry moves money once); a changed one gets a new key. */
  keyFor(customerId: string, body: CashTopupBody): string;
  /** After a success: the next top-up is a new one. */
  reset(): void;
}

/** Root CLAUDE.md §2.4 / BR-18d (mobile useIdempotencyKey + cashTopupFingerprint). */
export function createIdempotencyKeys(generate: () => string): IdempotencyKeys {
  let current: { fingerprint: string; key: string } | null = null;
  return {
    keyFor(customerId, body) {
      const fingerprint = JSON.stringify([customerId, body.amount, body.warehouseId, body.fiscalCashTag]);
      if (current === null || current.fingerprint !== fingerprint) current = { fingerprint, key: generate() };
      return current.key;
    },
    reset() {
      current = null;
    },
  };
}

/**
 * The confirm step's message. CONFLICT (fiscal tag already used, which includes a replay of our own
 * top-up), a 5xx and no answer at all mean the money may already have moved, so the screen offers
 * "Check Wallet Balance" before a retry (mobile cashTopupErrorKey / isTopUpOutcomeUnknown).
 */
export function cashTopupError(err: unknown): { message: string; outcomeUnknown: boolean } {
  const e = err as { problem?: { code?: unknown; status?: unknown }; status?: unknown } | null;
  const code = typeof e?.problem?.code === 'string' ? e.problem.code : undefined;
  if (code === 'CONFLICT') return { message: TOP.ERROR_MAY_HAVE_GONE_THROUGH, outcomeUnknown: true };
  const status =
    typeof e?.problem?.status === 'number' ? e.problem.status : typeof e?.status === 'number' ? e.status : undefined;
  if (status === 0 || (status !== undefined && status >= 500)) return { message: TOP.ERROR_OUTCOME_UNKNOWN, outcomeUnknown: true };
  return { message: errorMessage(err), outcomeUnknown: false };
}

export interface TopUpCustomer {
  customerUuid: string;
  name: string;
  code: string;
  /** Only the masked mobile is ever held here (BR-92). */
  mobileMasked: string;
  balancePaise: Paise | null;
}

export function topUpCustomerFromProfile(p: CustomerProfileView): TopUpCustomer {
  return { customerUuid: p.id, name: p.name, code: p.code, mobileMasked: p.mobileMasked, balancePaise: p.walletBalancePaise };
}

/** Top-Up Successful: the server's ledger row, present fields only (BR-18: the client never asserts the credit). */
export function toTopUpReceiptRows(
  row: WalletTxnRow,
  dto: WalletTransactionDto,
  ctx: { name: string; warehouseName: string | undefined },
): InfoField[][] {
  const fields: InfoField[] = [];
  const add = (label: string, value: string | null | undefined): void => {
    if (value !== undefined && value !== null && value !== '') fields.push({ label, value });
  };
  add(TOP.SUCCESS_BALANCE, row.balanceAfterLabel);
  add(TOP.SUCCESS_TXN_ID, row.id);
  add(TOP.CUSTOMER, ctx.name);
  add(TOP.FISCAL_TITLE, dto.fiscalCashTag);
  add(TOP.WAREHOUSE, ctx.warehouseName);
  add(TOP.SUCCESS_DATE_TIME, row.performedLabel);
  return pairUp(fields);
}
