/**
 * Pure logic behind the dashboard Home (no Angular, so test/dashboard-home.logic.test.ts runs it
 * in plain Node). Mirrors the Super Admin mobile Home, the source of truth (origin/Dev:
 * apps/mobile/src/roles/admin/screens/dashboard/SuperAdminDashboardScreen.tsx and
 * superAdminHomeFigures.ts; wording from i18n/homeDashboards.en.json and workQueue.*).
 *
 * WHY a block is a state plus a value: an unknown figure must never read as a real number. A block
 * that is not permitted, failed or still loading carries null, which every formatter here turns
 * into the dash. A real 0 is "0".
 *
 * Block              Source                                                    Gate (docs/rbac.json)
 *   farmers          GET /admin/farmers/summary                                farmer.profile.view_all
 *   pendingListings  GET /admin/listings?status=PENDING_APPROVAL               listing.queue.view_pending
 *   totalCustomers   GET /admin/customers?limit=1 (summary.total)              customer.list.view
 *   staffAndAdmins   GET /admin/accounts?status=ACTIVE&limit=1 (summary.total)
 *                    + GET /admin/warehouse-staff?status=ACTIVE, counted       admin.staff.list_view
 *   workQueue        GET /admin/tasks?state=open&limit=3                       task.own.view
 *   recentActivity   GET /admin/audit-log?limit=3                              auditlog.view
 *   approvals        the Approvals Inbox reads (see loadHomeApprovals)         inboxPlan
 */
import {
  EMPTY,
  catchError,
  defer,
  forkJoin,
  map,
  merge,
  of,
  scan,
  startWith,
  switchMap,
  tap,
  type Observable,
} from 'rxjs';
import {
  NO_VALUE,
  formatAdminDay,
  formatKg,
  inboxPlan,
  loadInbox,
  parseKgToGrams,
  type ApprovalTone,
  type ApprovalType,
  type CursorPage,
  type InboxSources,
  type OffsetPage,
} from '../approvals/approvals.logic';
import { formatAdminTime, relativeTime } from '../notifications/notifications.logic';
import type { TaskItemDto, TaskType } from '../notifications/tasks.logic';
import { toAuditLogRow, type AuditLogEntryDto } from '../settings/system/system-settings.logic';

export { NO_VALUE };

export const DASHBOARD_HOME_STRINGS = {
  title: 'Super Admin Dashboard',
  dateStamp: '{{weekday}}, {{day}} · IST',
  'weekday.0': 'Sun',
  'weekday.1': 'Mon',
  'weekday.2': 'Tue',
  'weekday.3': 'Wed',
  'weekday.4': 'Thu',
  'weekday.5': 'Fri',
  'weekday.6': 'Sat',
  refresh: 'Refresh',
  'refresh.label': 'Refresh operational summary',
  refreshing: 'Refreshing…',
  viewAll: 'View all',
  retry: 'Try again',
  loading: 'Loading…',
  'kpi.section': 'Platform KPIs',
  'kpi.totalFarmers': 'Total Farmers',
  'kpi.pendingApplications': 'Pending Applications',
  'kpi.activeFarmers': 'Active Farmers',
  'kpi.deactivatedFarmers': 'Deactivated Farmers',
  'kpi.pendingListings': 'Pending Listings',
  'kpi.activeAudits': 'Active Audits',
  'kpi.totalCustomers': 'Total Customers',
  'kpi.staffAndAdmins': 'Staff & Admins',
  'kpi.error': 'Some figures could not be loaded.',
  'quick.section': 'Quick Access',
  'quick.allocation': 'Configure Allocation',
  'quick.approvals': 'Approval Inbox',
  'quick.transfers': 'Manage Transfers',
  'quick.workQueue': 'Work Queue',
  'quick.createAdmin': 'Create Admin',
  'quick.alertThresholds': 'Alert Thresholds',
  'quick.fairPrices': 'Fair Prices',
  'quick.retailPrices': 'Manage Retail Prices',
  'workQueue.section': 'Work Queue',
  'workQueue.empty': 'No open work items.',
  'workQueue.error': 'The work queue could not be loaded.',
  'approvals.section': 'Approval Inbox',
  'approvals.pending': '{{count}} pending',
  'approvals.partial': 'Some approvals could not be loaded, so this list may be incomplete.',
  'approvals.empty': 'Nothing is waiting for approval.',
  'approvals.error': 'Approvals could not be loaded.',
  'activity.section': 'Recent Activity',
  'activity.empty': 'No recent activity.',
  'activity.error': 'Recent activity could not be loaded.',
  'greeting.morning': 'Good morning, {{name}}',
  'greeting.afternoon': 'Good afternoon, {{name}}',
  'greeting.evening': 'Good evening, {{name}}',
  lastUpdated: 'Last updated {{time}}',
  'approvals.submitted': 'Submitted {{date}}',
  'task.type.RETURN_INSPECTION': 'Return inspection',
  'task.type.RETURN_APPROVAL': 'Return approval',
  'task.type.GOODS_RECEIPT_QC': 'Goods receipt QC',
  'task.type.ORDER_PACK': 'Pack order',
  'task.type.ORDER_DISPATCH': 'Dispatch order',
  'task.type.ORDER_PICKUP_OTP': 'Pickup OTP',
  'task.type.unknown': 'Task',
  'task.status.pending': 'Pending',
  'task.status.overdue': 'Overdue',
  'task.status.done': 'Done',
  'task.created': 'Created {{day}}',
  'task.createdDue': 'Created {{created}} · Due {{due}}',
} as const;

export type DashboardHomeStringKey = keyof typeof DASHBOARD_HOME_STRINGS;

export function dht(key: DashboardHomeStringKey, params: Readonly<Record<string, string>> = {}): string {
  return DASHBOARD_HOME_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (whole, name: string) => params[name] ?? whole);
}

/** Each gate is its route's own x-permission. Approvals has no single code: see `approvalsAllowed`. */
export const HOME_CODES = {
  farmers: 'farmer.profile.view_all',
  pendingListings: 'listing.queue.view_pending',
  totalCustomers: 'customer.list.view',
  staffAndAdmins: 'admin.staff.list_view',
  workQueue: 'task.own.view',
  recentActivity: 'auditlog.view',
} as const;

export type Can = (code: string) => boolean;

/** Rows per preview list (mobile SA_HOME_PREVIEW_LIMIT). */
export const HOME_PREVIEW_LIMIT = 3;
/** API page size (openapi `limit` maximum), as mobile countActiveStaff sends. */
export const STAFF_COUNT_PAGE_SIZE = 100;
/** Most pages a head count reads (mobile STAFF_COUNT_MAX_PAGES); past it the count is unknown. */
const STAFF_COUNT_MAX_PAGES = 20;

// ─── Shapes ──────────────────────────────────────────────────────────────────

export type HomeBlock<T> =
  | { state: 'loading' | 'error' | 'ungated'; value: null }
  | { state: 'ready'; value: T };

export interface HomeFarmerCounts {
  totalFarmers: number;
  pendingApplications: number;
  activeFarmers: number;
  deactivatedFarmers: number;
}

export interface HomeRow {
  id: string;
  title: string;
  subtitle: string;
  /** "3 hours ago"; the dash for an unreadable instant. */
  time: string;
  /** The ISO instant behind `time`. */
  at: string;
}

export interface HomeWorkItem extends HomeRow {
  badgeLabel: string;
  tone: ApprovalTone;
}

export interface HomeApprovalItem extends HomeRow {
  type: ApprovalType;
  category: string;
  badgeLabel: string;
  tone: ApprovalTone;
}

export type HomeActivityItem = HomeRow;

export interface HomeApprovals {
  items: HomeApprovalItem[];
  /** Null when it is not exactly known (a kind failed, or has more pages). */
  pendingTotal: number | null;
  /** A permitted kind failed, so newer rows may be missing. */
  partial: boolean;
}

export interface DashboardHomeFigures {
  farmers: HomeBlock<HomeFarmerCounts>;
  /** Ready with null: the queue has more pages, so its count is unknown. */
  pendingListings: HomeBlock<number | null>;
  totalCustomers: HomeBlock<number>;
  /** Ready with null: the roster is too long to count exactly. */
  staffAndAdmins: HomeBlock<number | null>;
  workQueue: HomeBlock<HomeWorkItem[]>;
  approvals: HomeBlock<HomeApprovals>;
  recentActivity: HomeBlock<HomeActivityItem[]>;
  /** When the newest read last succeeded; null when none has. */
  lastUpdatedAt: Date | null;
}

export type HomeBlockKey = Exclude<keyof DashboardHomeFigures, 'lastUpdatedAt'>;
const BLOCK_KEYS: readonly HomeBlockKey[] = [
  'farmers',
  'pendingListings',
  'totalCustomers',
  'staffAndAdmins',
  'workQueue',
  'approvals',
  'recentActivity',
];

/** The reads, bound to the feature services by DashboardHomeService. */
export interface HomeSources {
  farmerSummary(): Observable<HomeFarmerCounts>;
  pendingListings(): Observable<CursorPage<unknown>>;
  customerTotal(): Observable<number>;
  adminTotal(): Observable<number>;
  staffPage(cursor: string | undefined): Observable<CursorPage<unknown>>;
  tasks(): Observable<readonly TaskItemDto[]>;
  approvals: InboxSources;
  activity(): Observable<readonly AuditLogEntryDto[]>;
}

// ─── Counts ──────────────────────────────────────────────────────────────────

function toCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

/** A whole count as text; the dash for anything else, never "0" for an unknown. */
export function countText(value: unknown): string {
  return String(toCount(value) ?? NO_VALUE);
}

/** The list carries no total mobile reads, so its count is exact only when every row is on the page. */
export function countIfComplete(page: CursorPage<unknown>): number | null {
  return page.page.hasMore ? null : page.items.length;
}

/** Admin accounts + floor staff, only when BOTH are known: never half of the sum. */
export function staffAndAdminsTotal(adminTotal: number | null, staffTotal: number | null): number | null {
  const admins = toCount(adminTotal);
  const staff = toCount(staffTotal);
  return admins === null || staff === null ? null : admins + staff;
}

/** The roster has no total, so it is read page by page; null when it cannot be read to its end. */
export function countActiveStaff(
  fetchPage: (cursor: string | undefined) => Observable<CursorPage<unknown>>,
  cursor?: string,
  counted = 0,
  pagesRead = 0,
): Observable<number | null> {
  return fetchPage(cursor).pipe(
    switchMap((res) => {
      const total = counted + res.items.length;
      if (!res.page.hasMore) return of(total);
      const next = res.page.nextCursor;
      if (next === null || pagesRead + 1 >= STAFF_COUNT_MAX_PAGES) return of(null);
      return countActiveStaff(fetchPage, next, total, pagesRead + 1);
    }),
  );
}

export interface HomeKpiValues {
  totalFarmers: string;
  pendingApplications: string;
  activeFarmers: string;
  deactivatedFarmers: string;
  pendingListings: string;
  activeAudits: string;
  totalCustomers: string;
  staffAndAdmins: string;
}

/** The 8 KPI cards, each a server value or the dash. */
export function homeKpiValues(figures: DashboardHomeFigures): HomeKpiValues {
  const farmers = figures.farmers.value;
  return {
    totalFarmers: countText(farmers?.totalFarmers),
    pendingApplications: countText(farmers?.pendingApplications),
    activeFarmers: countText(farmers?.activeFarmers),
    deactivatedFarmers: countText(farmers?.deactivatedFarmers),
    pendingListings: countText(figures.pendingListings.value),
    // NO SOURCE, as on mobile: which audits count as "active" (IN_PROGRESS only, or SCHEDULED too)
    // is an owner decision still pending. Always the dash until it is made.
    activeAudits: NO_VALUE,
    totalCustomers: countText(figures.totalCustomers.value),
    staffAndAdmins: countText(figures.staffAndAdmins.value),
  };
}

// ─── Hero ────────────────────────────────────────────────────────────────────

/** India has one offset and no daylight saving, so a fixed shift is exact (mobile utils/datetime.ts). */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function toIst(now: Date): Date {
  return new Date(now.getTime() + IST_OFFSET_MS);
}

export type DayPhase = 'morning' | 'afternoon' | 'evening';

/** Morning before 12:00 IST, afternoon before 17:00 IST, then evening (mobile adminDayPhase). */
export function dayPhase(now: Date): DayPhase {
  const hour = toIst(now).getUTCHours();
  if (hour < 12) return 'morning';
  return hour < 17 ? 'afternoon' : 'evening';
}

/** "Good morning, Asha"; the dash stands in for a missing name, never a placeholder person. */
export function greetingText(now: Date, fullName: string | null | undefined): string {
  const name = fullName?.trim() ?? '';
  return dht(`greeting.${dayPhase(now)}`, { name: name === '' ? NO_VALUE : name });
}

/** "Tue, 22 Dec 2026 · IST" (mobile tohfaDateStamp). */
export function dateStamp(now: Date): string {
  const weekday = dht(`weekday.${toIst(now).getUTCDay()}` as DashboardHomeStringKey);
  return dht('dateStamp', { weekday, day: formatAdminDay(now.toISOString()) });
}

export function lastUpdatedText(at: Date | null): string {
  return dht('lastUpdated', { time: at === null ? NO_VALUE : formatAdminTime(at.toISOString()) });
}

// ─── Preview rows ────────────────────────────────────────────────────────────

function timeText(at: string, now: Date): string {
  return relativeTime(at, now) || NO_VALUE;
}

const TASK_TYPE_KEY: Record<TaskType, DashboardHomeStringKey> = {
  RETURN_INSPECTION: 'task.type.RETURN_INSPECTION',
  RETURN_APPROVAL: 'task.type.RETURN_APPROVAL',
  GOODS_RECEIPT_QC: 'task.type.GOODS_RECEIPT_QC',
  ORDER_PACK: 'task.type.ORDER_PACK',
  ORDER_DISPATCH: 'task.type.ORDER_DISPATCH',
  ORDER_PICKUP_OTP: 'task.type.ORDER_PICKUP_OTP',
};

function firstParam(params: TaskItemDto['params'], keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = params[key];
    if ((typeof value === 'string' && value !== '') || typeof value === 'number') return String(value);
  }
  return null;
}

function kgText(raw: string | null): string | null {
  const grams = raw === null ? null : parseKgToGrams(raw);
  return grams === null ? raw : formatKg(grams);
}

/** GET /admin/tasks rows as mobile's Work Queue preview (saHomeWorkItems over toWorkQueueCard). */
export function homeWorkItems(items: readonly TaskItemDto[], now: Date): HomeWorkItem[] {
  const today = toIst(now).toISOString().slice(0, 10);
  return items.slice(0, HOME_PREVIEW_LIMIT).map((dto) => {
    const params = dto.params ?? {};
    // dueOn is a calendar date, so it is compared and shown as one (its UTC midnight is the same IST day).
    const due = dto.dueOn === null ? null : dto.dueOn.slice(0, 10);
    const status = dto.state === 'DONE' ? 'done' : due !== null && due < today ? 'overdue' : 'pending';
    const created = formatAdminDay(dto.createdAt) || NO_VALUE;
    const parts = [
      firstParam(params, ['orderNumber', 'grnNumber', 'rmaNumber', 'refCode']),
      firstParam(params, ['customerName', 'customer', 'farmerName', 'supplierName']),
      firstParam(params, ['produce', 'cropName', 'productName']),
      kgText(firstParam(params, ['grossQtyKg', 'qtyKg'])),
      due === null
        ? dht('task.created', { day: created })
        : dht('task.createdDue', { created, due: formatAdminDay(due) || due }),
    ];
    return {
      id: dto.itemKey,
      title: dht(TASK_TYPE_KEY[dto.type] ?? 'task.type.unknown'),
      subtitle: parts.filter((part) => part !== null).join(' · '),
      time: timeText(dto.createdAt, now),
      at: dto.createdAt,
      badgeLabel: dht(`task.status.${status}`),
      tone: status === 'overdue' ? 'danger' : status === 'done' ? 'success' : 'warning',
    };
  });
}

/** "farmer.profile_updated" -> "Farmer profile updated"; a refused or failed action says so. */
function activityTitle(dto: AuditLogEntryDto): string {
  const words = dto.action.replace(/[._-]+/g, ' ').trim();
  if (words === '') return NO_VALUE;
  const title = words.charAt(0).toUpperCase() + words.slice(1);
  return dto.outcome === 'ALLOWED' ? title : `${title} (${dto.outcome})`;
}

/** GET /admin/audit-log rows as mobile's Recent Activity preview. */
export function homeActivityItems(items: readonly AuditLogEntryDto[], now: Date): HomeActivityItem[] {
  return items.slice(0, HOME_PREVIEW_LIMIT).map((dto) => ({
    id: dto.id,
    title: activityTitle(dto),
    subtitle: toAuditLogRow(dto).subtitle,
    time: timeText(dto.at, now),
    at: dto.at,
  }));
}

// ─── Approvals ───────────────────────────────────────────────────────────────

/** Any inbox kind the caller may both read and decide (warehouse names alone open nothing). */
export function approvalsAllowed(can: Can): boolean {
  const plan = inboxPlan(can);
  return plan.transfersOn || plan.promotionsOn || plan.stockOn || plan.applicationsOn || plan.listingsOn;
}

/** Newest first; an unreadable instant sorts last. */
function byNewest(a: { at: string }, b: { at: string }): number {
  return (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0);
}

/**
 * STAND-IN: mobile reads GET /admin/approvals?status=pending&limit=3 (admin.approvals.view). Neither
 * the route nor the code exists on this branch, so this merges the web Approvals Inbox reads
 * instead. Replace it when Dev's endpoint lands. The categories differ: mobile lists payouts,
 * listings, applications, returns, expenses and documents; this lists inter-warehouse transfers,
 * admin promotions, stock adjustments, farmer applications and listings.
 *
 * WHY the sources are tapped: loadInbox owns the gating, failure isolation and wording, but its rows
 * drop the instant and the page totals, which the newest-first order and the count need. Every list
 * is served newest first, so the first page of each is enough for the preview.
 */
export function loadHomeApprovals(can: Can, sources: InboxSources, now: () => Date): Observable<HomeApprovals> {
  return defer(() => {
    const submitted = new Map<string, string>();
    const totals: (number | null)[] = [];

    function track<P extends OffsetPage<{ id: string }> | CursorPage<{ id: string }>>(
      type: ApprovalType,
      read: () => Observable<P>,
      atOf: (row: P['items'][number]) => string | null | undefined,
    ): () => Observable<P> {
      return () =>
        read().pipe(
          tap((page) => {
            for (const row of page.items) submitted.set(`${type}:${row.id}`, atOf(row) ?? '');
            totals.push('total' in page ? toCount(page.total) : countIfComplete(page));
          }),
        );
    }

    const tracked: InboxSources = {
      transfers: track('transfer', () => sources.transfers(), (r) => r.createdAt),
      promotions: track('promotion', () => sources.promotions(), (r) => r.createdAt),
      adjustments: track('stock', () => sources.adjustments(), (r) => r.createdAt),
      applications: track('farmer_application', () => sources.applications(), (r) => r.submittedAt ?? r.createdAt),
      listings: track('listing', () => sources.listings(), (r) => r.createdAt),
      warehouses: () => sources.warehouses(),
    };

    return loadInbox(can, tracked, now).pipe(
      map(({ items, hasError }) => {
        // An empty preview would read as "nothing is waiting", which a failed read cannot say.
        if (hasError && items.length === 0) throw new Error('Approvals could not be loaded');
        const at = now();
        const rows = items
          .map((item) => ({ item, at: submitted.get(`${item.type}:${item.id}`) ?? '' }))
          .sort(byNewest)
          .slice(0, HOME_PREVIEW_LIMIT)
          .map(({ item, at: iso }): HomeApprovalItem => ({
            id: item.id,
            type: item.type,
            category: item.category,
            title: item.title,
            subtitle: dht('approvals.submitted', { date: formatAdminDay(iso) || NO_VALUE }),
            time: timeText(iso, at),
            at: iso,
            badgeLabel: item.statusText,
            tone: item.statusTone ?? 'warning',
          }));
        const pendingTotal = hasError
          ? null
          : totals.reduce<number | null>((sum, n) => (sum === null || n === null ? null : sum + n), 0);
        return { items: rows, pendingTotal, partial: hasError };
      }),
    );
  });
}

/** The sidebar's Approvals badge: only a known, non-zero total; otherwise null and no badge. */
export function approvalsBadge(figures: DashboardHomeFigures): string | null {
  const total = figures.approvals.value?.pendingTotal ?? null;
  return total === null || total === 0 ? null : String(total);
}

// ─── The fan-out ─────────────────────────────────────────────────────────────

function blockAllowed(key: HomeBlockKey, can: Can): boolean {
  return key === 'approvals' ? approvalsAllowed(can) : can(HOME_CODES[key]);
}

/** Before any answer: `loading` where the caller holds the gate, `ungated` where it does not. */
export function initialHomeFigures(can: Can): DashboardHomeFigures {
  const start = (key: HomeBlockKey): { state: 'loading' | 'ungated'; value: null } => ({
    state: blockAllowed(key, can) ? 'loading' : 'ungated',
    value: null,
  });
  return {
    farmers: start('farmers'),
    pendingListings: start('pendingListings'),
    totalCustomers: start('totalCustomers'),
    staffAndAdmins: start('staffAndAdmins'),
    workQueue: start('workQueue'),
    approvals: start('approvals'),
    recentActivity: start('recentActivity'),
    lastUpdatedAt: null,
  };
}

export function isHomeLoading(figures: DashboardHomeFigures): boolean {
  return BLOCK_KEYS.some((key) => figures[key].state === 'loading');
}

/**
 * Fires every permitted read at once and emits the whole figures object after each answer, starting
 * with the loading one. A failed read turns only its own block into `error`; the stream never errors.
 */
export function loadHomeFigures(can: Can, sources: HomeSources, now: () => Date): Observable<DashboardHomeFigures> {
  function block<K extends HomeBlockKey, T>(
    key: K,
    read: () => Observable<T>,
    toPatch: (ready: { state: 'ready'; value: T }) => Partial<DashboardHomeFigures>,
  ): Observable<Partial<DashboardHomeFigures>> {
    if (!blockAllowed(key, can)) return EMPTY;
    return defer(read).pipe(
      map((value) => ({ ...toPatch({ state: 'ready', value }), lastUpdatedAt: now() })),
      catchError(() => of<Partial<DashboardHomeFigures>>({ [key]: { state: 'error', value: null } })),
    );
  }

  const initial = initialHomeFigures(can);
  return merge(
    block('farmers', () => sources.farmerSummary(), (farmers) => ({ farmers })),
    block('pendingListings', () => sources.pendingListings().pipe(map(countIfComplete)), (pendingListings) => ({ pendingListings })),
    block('totalCustomers', () => sources.customerTotal(), (totalCustomers) => ({ totalCustomers })),
    block(
      'staffAndAdmins',
      () =>
        forkJoin([sources.adminTotal(), countActiveStaff((cursor) => sources.staffPage(cursor))]).pipe(
          map(([admins, staff]) => staffAndAdminsTotal(admins, staff)),
        ),
      (staffAndAdmins) => ({ staffAndAdmins }),
    ),
    block('workQueue', () => sources.tasks().pipe(map((rows) => homeWorkItems(rows, now()))), (workQueue) => ({ workQueue })),
    block('approvals', () => loadHomeApprovals(can, sources.approvals, now), (approvals) => ({ approvals })),
    block('recentActivity', () => sources.activity().pipe(map((rows) => homeActivityItems(rows, now()))), (recentActivity) => ({ recentActivity })),
  ).pipe(
    scan((figures, patch) => ({ ...figures, ...patch }), initial),
    startWith(initial),
  );
}
