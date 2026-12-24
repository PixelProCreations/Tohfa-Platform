/**
 * Pure figure mapping for the admin HOME dashboards: the Super Admin Overview
 * tab (SuperAdminDashboardScreen) and the Farmer Admin Home tab
 * (FarmerAdminDashboardScreen). No react-native import, so plain-Node vitest
 * can run it.
 *
 * Every figure is either a server value or the dash. Design elements are never
 * removed for a missing number (utils/noValue.ts): a card whose figure has no
 * endpoint, has not loaded, failed, or is not permitted carries
 * ADMIN_NO_VALUE. An unknown figure must never read as a real number, and
 * never as "0"; a real 0 is "0".
 *
 * Super Admin KPI cards (design: origin/Superadmin-main) and their source:
 *   Total Farmers         GET /admin/farmers/summary totalFarmers        farmer.profile.view_all
 *   Pending Applications  GET /admin/farmers/summary pendingApplications farmer.profile.view_all
 *   Active Farmers        GET /admin/farmers/summary activeFarmers       farmer.profile.view_all
 *   Deactivated Farmers   GET /admin/farmers/summary deactivatedFarmers  farmer.profile.view_all
 *                         (the server counts users.status = 'DISABLED')
 *   Pending Listings      GET /admin/listings?status=PENDING_APPROVAL     listing.queue.view_pending
 *                         The list has no total, so the count is shown only
 *                         when the whole queue fits in the loaded page(s)
 *                         (page.hasMore false); otherwise the dash.
 *   Active Audits         NO SOURCE CHOSEN. Which audits count as "active"
 *                         (IN_PROGRESS only? SCHEDULED + IN_PROGRESS?) is an
 *                         owner decision; dash until it is made.
 *   Total Customers       GET /admin/customers?limit=1 summary.total      customer.list.view
 *                         (a count over the whole visible set, not the page)
 *   Staff & Admins        GET /admin/accounts?status=ACTIVE summary.total (active admin accounts)
 *                         + the ACTIVE warehouse staff roster counted page by page
 *                         (GET /admin/warehouse-staff). admin.staff.list_view. Both must be
 *                         known, else the dash.
 */
import type { ApprovalInboxItemDto, ApprovalType } from '../../api/approvals';
import type { AuditLogEntryDto } from '../../api/auditLog';
import type { TaskItemDto } from '../../api/tasks';
import type {
  AdminWeatherAlertKind,
  AdminWeatherCondition,
  AdminWeatherHourlySlot,
  AdminWeatherSnapshot,
} from '../../api/weather';
import { t, type TranslationKey } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { formatAdminDay, formatAdminTime, istHour } from '../../utils/datetime';
import { countText, moneyText } from './saOverviewFormat';
import { toWorkQueueCard, type WorkQueueCardStatus } from '../work-queue/workQueueLogic';
import { toAuditLogRow } from './system-settings/systemSettingsLogic';

/** Whether /auth/me has answered yet. */
export type MeStatus = 'loading' | 'ready' | 'error';

/**
 * The name shown in the greeting: whatever /auth/me returned, always.
 * 'Super Administrator' IS a name when the server says so; it is never
 * swapped for a person. Before it arrives the greeting shows the loading
 * state, and a failed /auth/me shows the dash — never a placeholder name.
 */
export function greetingNameText(fullName: unknown, status: MeStatus): string {
  if (status === 'loading') return t('async.loading');
  if (status === 'error') return ADMIN_NO_VALUE;
  return typeof fullName === 'string' && fullName.trim() !== '' ? fullName.trim() : ADMIN_NO_VALUE;
}

export type AdminDayPhase = 'morning' | 'afternoon' | 'evening';

/** Morning (< 12:00 IST), Afternoon (12:00–16:59 IST), Evening (>= 17:00 IST). */
export function adminDayPhase(now: Date = new Date()): AdminDayPhase {
  const hour = istHour(now);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const GREETING_PHASE_KEYS: Record<AdminDayPhase, TranslationKey> = {
  morning: 'homeDashboards.greeting.morning',
  afternoon: 'homeDashboards.greeting.afternoon',
  evening: 'homeDashboards.greeting.evening',
};

const PHASE_SUBTITLE_KEYS: Record<AdminDayPhase, TranslationKey> = {
  morning: 'homeDashboards.phase.morning',
  afternoon: 'homeDashboards.phase.afternoon',
  evening: 'homeDashboards.phase.evening',
};

const PHASE_BADGE_KEYS: Record<AdminDayPhase, TranslationKey> = {
  morning: 'homeDashboards.phaseBadge.morning',
  afternoon: 'homeDashboards.phaseBadge.afternoon',
  evening: 'homeDashboards.phaseBadge.evening',
};

export function adminGreetingKey(now: Date = new Date()): TranslationKey {
  return GREETING_PHASE_KEYS[adminDayPhase(now)];
}

export function adminPhaseSubtitle(now: Date = new Date()): string {
  return t(PHASE_SUBTITLE_KEYS[adminDayPhase(now)]);
}

export function adminPhaseBadge(now: Date = new Date()): string {
  return t(PHASE_BADGE_KEYS[adminDayPhase(now)]);
}

const WEATHER_CONDITION_KEYS: Record<AdminWeatherCondition, TranslationKey> = {
  CLEAR: 'homeDashboards.weather.condition.CLEAR',
  CLEAR_NIGHT: 'homeDashboards.weather.condition.CLEAR_NIGHT',
  PARTLY_CLOUDY: 'homeDashboards.weather.condition.PARTLY_CLOUDY',
  CLOUDY: 'homeDashboards.weather.condition.CLOUDY',
  FOG: 'homeDashboards.weather.condition.FOG',
  LIGHT_RAIN: 'homeDashboards.weather.condition.LIGHT_RAIN',
  RAIN: 'homeDashboards.weather.condition.RAIN',
  THUNDERSTORM: 'homeDashboards.weather.condition.THUNDERSTORM',
};

const WEATHER_ALERT_KEYS: Record<AdminWeatherAlertKind, TranslationKey> = {
  FROST: 'homeDashboards.weather.alert.FROST',
  HEAVY_RAIN: 'homeDashboards.weather.alert.HEAVY_RAIN',
  HIGH_HUMIDITY: 'homeDashboards.weather.alert.HIGH_HUMIDITY',
};

export interface AdminWeatherDisplay {
  condition?: AdminWeatherCondition | undefined;
  summaryText: string;
  temperatureText?: string | undefined;
  conditionText?: string | undefined;
  hubText: string;
  feelsLikeText?: string | undefined;
  humidityText?: string | undefined;
  windText?: string | undefined;
  rangeText?: string | undefined;
  forecastTitle: string;
  detailsLabel: string;
  hideDetailsLabel: string;
  refreshLabel: string;
  hourly: readonly AdminWeatherHourlySlot[];
  alertText: string | null;
}

export function adminWeatherDisplay(
  weather: AdminWeatherSnapshot | null | undefined,
  hubLabel?: string,
): AdminWeatherDisplay {
  const hub = hubLabel !== undefined && hubLabel.trim() !== '' ? hubLabel.trim() : t('homeDashboards.weather.hub');
  const shared = {
    hubText: hub,
    forecastTitle: t('homeDashboards.weather.forecastTitle'),
    detailsLabel: t('homeDashboards.weather.details'),
    hideDetailsLabel: t('homeDashboards.weather.hideDetails'),
    refreshLabel: t('homeDashboards.weather.refreshLabel'),
  };
  if (weather === null || weather === undefined) {
    return {
      ...shared,
      condition: undefined,
      summaryText: t('homeDashboards.weather.unavailable', { hub, dash: ADMIN_NO_VALUE }),
      hourly: [],
      alertText: null,
    };
  }
  const conditionText = t(WEATHER_CONDITION_KEYS[weather.condition]);
  return {
    ...shared,
    condition: weather.condition,
    temperatureText: `${weather.temperatureC}°C`,
    conditionText,
    feelsLikeText: t('homeDashboards.weather.feelsLike', { temp: String(weather.feelsLikeC) }),
    humidityText: t('homeDashboards.weather.humidity', { pct: String(weather.humidityPct) }),
    windText: t('homeDashboards.weather.wind', { kph: String(weather.windKph) }),
    rangeText: t('homeDashboards.weather.range', { min: String(weather.minTempC), max: String(weather.maxTempC) }),
    hourly: weather.hourly,
    summaryText: t('homeDashboards.weather.summary', {
      temp: String(weather.temperatureC),
      condition: conditionText,
      hub,
    }),
    alertText: weather.alert !== null ? t(WEATHER_ALERT_KEYS[weather.alert]) : null,
  };
}

/** The farmer-summary fields the home cards read (GET /admin/farmers/summary). */
export interface HomeFarmerCounts {
  totalFarmers: number;
  pendingApplications: number;
  activeFarmers: number;
  deactivatedFarmers: number;
}

/** What the Super Admin home has loaded. `undefined` / `null`: not loaded, failed or not permitted. */
export interface SaHomeSources {
  farmerSummary: HomeFarmerCounts | undefined;
  customerTotal: number | undefined;
  /** Active admin accounts (GET /admin/accounts summary.total). */
  adminTotal?: number | undefined;
  /** Active warehouse staff (counted over the whole roster); undefined until counted. */
  staffTotal?: number | undefined;
  /** An exact count (exactCount), or null when the queue is not fully known. */
  pendingListings: number | null;
}

/** The value of each of the 8 KPI cards, in the design's order. */
export interface SaHomeKpiValues {
  totalFarmers: string;
  pendingApplications: string;
  activeFarmers: string;
  deactivatedFarmers: string;
  pendingListings: string;
  activeAudits: string;
  totalCustomers: string;
  staffAndAdmins: string;
}

export function saHomeKpiValues(src: SaHomeSources): SaHomeKpiValues {
  const s = src.farmerSummary;
  return {
    totalFarmers: countText(s?.totalFarmers),
    pendingApplications: countText(s?.pendingApplications),
    activeFarmers: countText(s?.activeFarmers),
    deactivatedFarmers: countText(s?.deactivatedFarmers),
    pendingListings: countText(src.pendingListings),
    // Owner decision pending (see the header): never a number until then.
    activeAudits: ADMIN_NO_VALUE,
    totalCustomers: countText(src.customerTotal),
    // Admin accounts + floor staff; shown only when BOTH are known, never half of the sum.
    staffAndAdmins: src.adminTotal === undefined || src.staffTotal === undefined ? ADMIN_NO_VALUE : countText(src.adminTotal + src.staffTotal),
  };
}

/**
 * "Last updated 10:45 · All details", where the time is when the newest home
 * read last succeeded (TanStack Query's dataUpdatedAt, 0 = never). Nothing
 * loaded yet: the dash, never a made-up time.
 */
export function lastUpdatedText(updatedAt: readonly number[]): string {
  const latest = updatedAt.reduce((max, at) => (at > max ? at : max), 0);
  const time = latest > 0 ? formatAdminTime(new Date(latest)) : '';
  return t('homeDashboards.sa.lastUpdated', { time: time === '' ? ADMIN_NO_VALUE : time });
}

/** The bell badge: the server's unread total when above zero, otherwise no badge (null). */
export function unreadBadgeText(unread: unknown): string | null {
  return typeof unread === 'number' && Number.isInteger(unread) && unread > 0 ? String(unread) : null;
}

// ─── Farmer Admin home: pending-listing groups ───────────────────────────────

/** The listing-queue row fields the Farmer Admin home reads. */
export interface HomeListingRow {
  id: string;
  farmerName: string | null;
}

export interface HomeListingGroup<R extends HomeListingRow> {
  /** The farmer's name, or the dash when the row carries none (never invented). */
  farmer: string;
  rows: R[];
}

/** Loaded queue rows grouped by farmer, in first-seen order. */
export function groupListingsByFarmer<R extends HomeListingRow>(rows: readonly R[]): HomeListingGroup<R>[] {
  const groups = new Map<string, R[]>();
  for (const row of rows) {
    const farmer = row.farmerName ?? ADMIN_NO_VALUE;
    const list = groups.get(farmer);
    if (list) list.push(row);
    else groups.set(farmer, [row]);
  }
  return Array.from(groups, ([farmer, groupRows]) => ({ farmer, rows: groupRows }));
}

/**
 * "24 pending · 8 farmers". Both figures are exact only when the whole queue
 * is loaded (`exact` = exactCount's result); otherwise both are the dash, so a
 * page is never shown as a total.
 */
export function listingSummaryText(rows: readonly HomeListingRow[], exact: number | null): string {
  if (exact === null) return t('homeDashboards.fa.listings.summary', { pending: ADMIN_NO_VALUE, farmers: ADMIN_NO_VALUE });
  return t('homeDashboards.fa.listings.summary', {
    pending: String(exact),
    farmers: String(groupListingsByFarmer(rows).length),
  });
}

/** One farmer's "3 pending listings": exact only when the whole queue is loaded. */
export function farmerPendingText(count: number, queueComplete: boolean): string {
  return t('homeDashboards.fa.listings.farmerPending', { count: queueComplete ? String(count) : ADMIN_NO_VALUE });
}

/** The avatar initial for a farmer group; the dash for a row with no name. */
export function farmerInitial(farmer: string): string {
  return farmer === ADMIN_NO_VALUE ? ADMIN_NO_VALUE : farmer.charAt(0).toUpperCase();
}

/** A count figure for a card, or the dash. Re-exported so the screens have one import for figures. */
export { countText };

// ─── Super Admin home: live preview lists (up to 3 recent rows) ──────────────

export const SA_HOME_PREVIEW_LIMIT = 3;

export interface SaHomeWorkItem {
  itemKey: string;
  title: string;
  badgeLabel: string;
  badgeStatus: 'PENDING' | 'FLAGGED' | 'APPROVED';
  accentTone: 'danger' | 'default';
  meta: string;
}

const WORK_STATUS_KEY: Record<WorkQueueCardStatus, TranslationKey> = {
  pending: 'workQueue.status.pending',
  overdue: 'workQueue.status.overdue',
  done: 'workQueue.status.done',
};

/** Maps live GET /admin/tasks rows for the Super Admin Home Work Queue preview. */
export function saHomeWorkItems(items: readonly TaskItemDto[] | undefined, now: Date = new Date()): SaHomeWorkItem[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, SA_HOME_PREVIEW_LIMIT).map((dto) => {
    const card = toWorkQueueCard(dto, now);
    const badgeStatus = card.status === 'overdue' ? 'FLAGGED' : card.status === 'done' ? 'APPROVED' : 'PENDING';
    const parts = [card.code, card.person, card.detail, card.createdLine].filter(
      (part): part is string => typeof part === 'string' && part.trim() !== '',
    );
    return {
      itemKey: card.itemKey,
      title: card.title,
      badgeLabel: t(WORK_STATUS_KEY[card.status]),
      badgeStatus,
      accentTone: card.status === 'overdue' ? 'danger' : 'default',
      meta: parts.length > 0 ? parts.join(' · ') : ADMIN_NO_VALUE,
    };
  });
}

export interface SaHomeApprovalItem {
  id: string;
  type: ApprovalType;
  category: string;
  title: string;
  meta: string;
  badgeLabel: string;
  statusTone: 'default' | 'success' | 'warning' | 'info' | 'danger';
}

const APPROVAL_TYPE_KEY: Record<ApprovalType, TranslationKey> = {
  payout: 'homeDashboards.sa.approvals.type.payout',
  listing: 'homeDashboards.sa.approvals.type.listing',
  application: 'homeDashboards.sa.approvals.type.application',
  return: 'homeDashboards.sa.approvals.type.return',
  expense: 'homeDashboards.sa.approvals.type.expense',
  document: 'homeDashboards.sa.approvals.type.document',
};

function approvalStatusLabel(raw: string): string {
  const words = raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
  return words.length > 0 ? words.join(' ') : ADMIN_NO_VALUE;
}

function approvalStatusTone(raw: string): SaHomeApprovalItem['statusTone'] {
  if (/reject|fail|block|overdue|flag/i.test(raw)) return 'danger';
  if (/approv|complet|paid|settled/i.test(raw)) return 'success';
  if (/escalat|high/i.test(raw)) return 'info';
  return 'warning';
}

/** Maps live GET /admin/approvals rows for the Super Admin Home Approval Inbox preview. */
export function saHomeApprovalItems(items: readonly ApprovalInboxItemDto[] | undefined): SaHomeApprovalItem[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, SA_HOME_PREVIEW_LIMIT).map((dto) => {
    const baseTitle = dto.title.trim() !== '' ? dto.title.trim() : ADMIN_NO_VALUE;
    const formattedAmount = dto.amount !== undefined && dto.amount !== null ? moneyText(String(dto.amount)) : ADMIN_NO_VALUE;
    const title = formattedAmount !== ADMIN_NO_VALUE ? `${baseTitle} · ${formattedAmount}` : baseTitle;
    const day = formatAdminDay(dto.submittedAt);
    const dateLabel = day !== '' ? day : ADMIN_NO_VALUE;
    const meta =
      typeof dto.submittedBy === 'string' && dto.submittedBy.trim() !== ''
        ? t('homeDashboards.sa.approvals.metaBy', { who: dto.submittedBy.trim(), date: dateLabel })
        : t('homeDashboards.sa.approvals.metaDate', { date: dateLabel });
    return {
      id: dto.id,
      type: dto.type,
      category: t(APPROVAL_TYPE_KEY[dto.type]),
      title,
      meta,
      badgeLabel: approvalStatusLabel(dto.status),
      statusTone: approvalStatusTone(dto.status),
    };
  });
}

export interface SaHomeActivityItem {
  id: string;
  title: string;
  meta: string;
  /** The row itself: a tap opens its detail in the Audit Log without another read. */
  entry: AuditLogEntryDto;
}

function humanizeAuditAction(action: string, outcome: AuditLogEntryDto['outcome']): string {
  const words = action.replace(/[._-]+/g, ' ').trim();
  const base = words.length > 0 ? words.charAt(0).toUpperCase() + words.slice(1) : ADMIN_NO_VALUE;
  return outcome !== 'ALLOWED' && base !== ADMIN_NO_VALUE ? `${base} (${outcome})` : base;
}

/** Maps live GET /admin/audit-log rows for the Super Admin Home Recent Activity preview. */
export function saHomeActivityItems(items: readonly AuditLogEntryDto[] | undefined): SaHomeActivityItem[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, SA_HOME_PREVIEW_LIMIT).map((dto) => {
    const row = toAuditLogRow(dto);
    return {
      id: row.id,
      title: humanizeAuditAction(dto.action, dto.outcome),
      meta: t('homeDashboards.sa.activity.meta', { subtitle: row.subtitle, time: row.timestamp }),
      entry: dto,
    };
  });
}
