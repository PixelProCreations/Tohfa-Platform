/**
 * The pure half of the Tohfa Admin Home tab (./TohfaHomeScreen.tsx): what the
 * KPI cards and quick actions are, which docs/rbac.json code and which
 * callback prop each tap target needs, and the greeting/date text.
 *
 * Data (owner decision 2026-11-11): the backend has no Home summary endpoint
 * yet, so every figure is TOHFA_HOME_DASH and every list is an empty state.
 * The design's numbers, names and dates were fixtures and are not carried
 * over. When a summary endpoint lands, feed real values in through the card
 * definitions here; nothing else needs to change.
 *
 * Gating (owner decision 2026-11-11: copy the design exactly, wire later):
 *   - visibility is decided by rbac alone. A control with a docs/rbac.json
 *     code shows only when `can` grants it; a missing `can` grants nothing.
 *     A control with no fitting code (no `code` on its gate) always shows.
 *   - pressing calls the host callback when one is passed. With no callback
 *     yet, the control looks identical and pressing shows the i18n
 *     "Not available yet" note; it never fakes a success.
 * This only decides what is worth rendering; every destination is authorised
 * again by the server (root CLAUDE.md 2.1).
 *
 * No React and no react-native import, so it runs in plain-Node vitest.
 */
import type { ApprovalInboxItemDto, ApprovalType } from '../../api/approvals';
import type { AuditLogEntryDto } from '../../api/auditLog';
import type { FarmerSummaryDto } from '../../api/farmers';
import type { FinanceRevenueReportDto, RevenueChannel } from '../../api/finance';
import type { SalesDashboardSummaryDto } from '../../api/sales';
import type { WarehouseDto } from '../../api/warehouses';
import type { WarehouseTransferDto } from '../../api/warehouseTransfers';
import type { Can } from '../../permissions/can';
import type {
  AdminWeatherAlertKind,
  AdminWeatherCondition,
  AdminWeatherHourlySlot,
  AdminWeatherSnapshot,
} from '../../api/weather';
import { t, type TranslationKey } from '../../i18n';
import { formatAdminDay, formatAdminTime, istHour, istWeekday } from '../../utils/datetime';
import { countText, moneyText } from '../dashboard/saOverviewFormat';

/** Shown for every figure that has no backend source yet. */
export const TOHFA_HOME_DASH = '—';

/** Every callback prop the Home screen accepts, named after what it opens. */
export type TohfaHomeCallback =
  | 'onOpenNotifications'
  | 'onOpenProfile'
  | 'onOpenActivityLog'
  | 'onOpenPendingApplications'
  | 'onOpenFarmers'
  | 'onOpenAudits'
  | 'onOpenProduceCalendar'
  | 'onOpenPurchaseOrders'
  | 'onOpenFinance'
  | 'onOpenInventory'
  | 'onOpenSupport'
  | 'onOpenStaff'
  | 'onCreateStaff'
  | 'onOpenReceiving'
  | 'onOpenListingApproval'
  | 'onOpenProduceListings'
  | 'onOpenTransfers'
  | 'onOpenPricing'
  | 'onOpenCashTopUp'
  | 'onOpenPayouts'
  | 'onOpenInvoices'
  | 'onCreateChannelOrder'
  | 'onOpenSalesFinanceOverview'
  | 'onOpenWorkQueue'
  | 'onOpenOperationsOverview'
  | 'onOpenSearchFilter'
  | 'onRefresh';

export type TohfaHomeCallbacks = Partial<Record<TohfaHomeCallback, () => void>>;

export interface TohfaHomeGate {
  callback: TohfaHomeCallback;
  /** The docs/rbac.json code. Undefined when no code fits: the control is never hidden. */
  code?: string | undefined;
}

/** Whether a control is drawn: always without a code, else only when `can` grants it. */
export function tohfaControlVisible(gate: TohfaHomeGate, can: Can | undefined): boolean {
  if (gate.code === undefined) return true;
  if (!can) return false;
  return can(gate.code);
}

/**
 * The press handler for a gate: undefined when the control is hidden, the
 * host callback when passed, otherwise `onUnavailable` (the "Not available
 * yet" note) so an unwired control still looks and behaves like the design.
 */
export function gatedHandler(
  gate: TohfaHomeGate | undefined,
  can: Can | undefined,
  callbacks: TohfaHomeCallbacks,
  onUnavailable: () => void,
): (() => void) | undefined {
  if (!gate || !tohfaControlVisible(gate, can)) return undefined;
  const fn = callbacks[gate.callback];
  return typeof fn === 'function' ? fn : onUnavailable;
}

// ─── KPI cards ───────────────────────────────────────────────────────────────

export type TohfaKpiIcon = 'orders' | 'pickup' | 'clipboard' | 'box' | 'truck' | 'sales' | 'alert' | 'cash' | 'users';
export type TohfaKpiTone = 'default' | 'danger';

export interface TohfaKpiDef {
  id: string;
  titleKey: TranslationKey;
  /** Only the design subtitles that carry no figure survive; the rest were fixture counts. */
  subtitleKey?: TranslationKey;
  icon: TohfaKpiIcon;
  /** The design's tone, used only once the card has a real figure. */
  designTone: TohfaKpiTone;
  /** What the card opens. A card is always drawn; it is pressable only when its gate is visible. */
  gate: TohfaHomeGate;
}

const gate = (callback: TohfaHomeCallback, code?: string): TohfaHomeGate => ({ callback, code });

/** Design order: the first six show collapsed, all eleven expanded. */
export const TOHFA_KPI_CARDS: readonly TohfaKpiDef[] = [
  { id: 'farmerApplications', titleKey: 'tohfaHome.kpi.farmerApplications', icon: 'orders', designTone: 'default', gate: gate('onOpenPendingApplications', 'farmer.application.view') },
  { id: 'activeFarmers', titleKey: 'tohfaHome.kpi.activeFarmers', icon: 'pickup', designTone: 'default', gate: gate('onOpenFarmers', 'farmer.profile.view_all') },
  { id: 'audits', titleKey: 'tohfaHome.kpi.audits', subtitleKey: 'tohfaHome.kpi.audits.subtitle', icon: 'clipboard', designTone: 'default', gate: gate('onOpenAudits', 'audit.view') },
  { id: 'openExceptions', titleKey: 'tohfaHome.kpi.openExceptions', subtitleKey: 'tohfaHome.kpi.openExceptions.subtitle', icon: 'box', designTone: 'danger', gate: gate('onOpenWorkQueue') },
  { id: 'produceActivity', titleKey: 'tohfaHome.kpi.produceActivity', icon: 'truck', designTone: 'default', gate: gate('onOpenProduceCalendar', 'produce.calendar.view_consolidated') },
  { id: 'purchaseActivity', titleKey: 'tohfaHome.kpi.purchaseActivity', icon: 'box', designTone: 'default', gate: gate('onOpenPurchaseOrders', 'purchase.order.view') },
  { id: 'salesOrders', titleKey: 'tohfaHome.kpi.salesOrders', icon: 'sales', designTone: 'default', gate: gate('onOpenFinance', 'finance.sales_income.view') },
  { id: 'warehouseExceptions', titleKey: 'tohfaHome.kpi.warehouseExceptions', icon: 'alert', designTone: 'danger', gate: gate('onOpenInventory', 'warehouse.all.view') },
  { id: 'financeAttention', titleKey: 'tohfaHome.kpi.financeAttention', icon: 'cash', designTone: 'danger', gate: gate('onOpenFinance', 'finance.sales_income.view') },
  { id: 'customerSupport', titleKey: 'tohfaHome.kpi.customerSupport', icon: 'pickup', designTone: 'default', gate: gate('onOpenSupport', 'support.ticket.view_all') },
  { id: 'staffOperations', titleKey: 'tohfaHome.kpi.staffOperations', icon: 'users', designTone: 'default', gate: gate('onOpenStaff', 'admin.staff.list_view') },
];

/** The design shows this many cards (and actions) before "Show more". */
export const TOHFA_HOME_COLLAPSED_COUNT = 6;

export interface TohfaKpiView {
  id: string;
  title: string;
  value: string;
  subtitle: string | undefined;
  icon: TohfaKpiIcon;
  tone: TohfaKpiTone;
  onPress: (() => void) | undefined;
}

export interface TohfaHomeLiveData {
  unreadCount?: number | undefined;
  farmerSummary?: FarmerSummaryDto | undefined;
  openTaskCount?: number | undefined;
  pendingListingsCount?: number | undefined;
  activeAuditsCount?: number | undefined;
  transferDiscrepancyCount?: number | undefined;
  payoutsAwaitingApprovalCount?: number | undefined;
  salesSummary?: SalesDashboardSummaryDto | undefined;
  financeRevenue?: FinanceRevenueReportDto | undefined;
  approvals?: readonly ApprovalInboxItemDto[] | undefined;
  warehouses?: readonly WarehouseDto[] | undefined;
  warehousesTotal?: number | undefined;
  auditLogs?: readonly AuditLogEntryDto[] | undefined;
  lastUpdatedAt?: Date | undefined;
}

export const EMPTY_TOHFA_HOME_DATA: TohfaHomeLiveData = {};

function kpiValueFor(id: string, data: TohfaHomeLiveData): string {
  switch (id) {
    case 'farmerApplications':
      return data.farmerSummary ? countText(data.farmerSummary.pendingApplications) : TOHFA_HOME_DASH;
    case 'activeFarmers':
      return data.farmerSummary ? countText(data.farmerSummary.activeFarmers) : TOHFA_HOME_DASH;
    case 'audits':
      return countText(data.activeAuditsCount);
    case 'openExceptions':
      return countText(data.openTaskCount);
    case 'produceActivity':
      return countText(data.pendingListingsCount);
    case 'salesOrders':
      return data.salesSummary ? countText(data.salesSummary.count) : TOHFA_HOME_DASH;
    case 'warehouseExceptions':
      return countText(data.transferDiscrepancyCount);
    case 'financeAttention':
      return countText(data.payoutsAwaitingApprovalCount);
    default:
      return TOHFA_HOME_DASH;
  }
}

function kpiIsAlert(value: string): boolean {
  const num = Number(value);
  return Number.isFinite(num) && num > 0;
}

/**
 * The cards to draw. The design's red tone flagged a real non-zero exception
 * count; painting '—' or '0' red would claim an exception when none exists.
 */
export function tohfaKpiViews(
  can: Can | undefined,
  callbacks: TohfaHomeCallbacks,
  expanded: boolean,
  onUnavailable: () => void,
  data: TohfaHomeLiveData = EMPTY_TOHFA_HOME_DATA,
): TohfaKpiView[] {
  const defs = expanded ? TOHFA_KPI_CARDS : TOHFA_KPI_CARDS.slice(0, TOHFA_HOME_COLLAPSED_COUNT);
  return defs.map((def) => {
    const value = kpiValueFor(def.id, data);
    const tone: TohfaKpiTone =
      def.designTone === 'danger' && value !== TOHFA_HOME_DASH && kpiIsAlert(value) ? 'danger' : 'default';
    return {
      id: def.id,
      title: t(def.titleKey),
      value,
      subtitle: def.subtitleKey ? t(def.subtitleKey) : undefined,
      icon: def.icon,
      tone,
      onPress: gatedHandler(def.gate, can, callbacks, onUnavailable),
    };
  });
}

// ─── Quick actions ───────────────────────────────────────────────────────────

export type TohfaActionIcon =
  | 'userSearch'
  | 'calendar'
  | 'groupUsers'
  | 'receiveGoods'
  | 'produceList'
  | 'transfer'
  | 'tag'
  | 'cashTopUp'
  | 'receipt'
  | 'bag'
  | 'cutlery';

export interface TohfaActionDef {
  id: string;
  labelKey: TranslationKey;
  icon: TohfaActionIcon;
  gate: TohfaHomeGate;
}

/**
 * Design order. "Add Warehouse" is left out: the owner does not want it (BR-23b).
 * "Produce list" opens the produce listings (every status), not the approval
 * queue; approval items in "Needs your attention" still open the queue.
 * "Create HORECA & B2B Order" opens the HORECA channel screen: creating HORECA
 * or B2B orders is not implemented server-side (BR-13, 501), so the tile is
 * gated on the code that screen needs (sales.horeca.view).
 */
export const TOHFA_QUICK_ACTIONS: readonly TohfaActionDef[] = [
  { id: 'reviewApplications', labelKey: 'tohfaHome.action.reviewApplications', icon: 'userSearch', gate: gate('onOpenPendingApplications', 'farmer.application.view') },
  { id: 'auditCalendar', labelKey: 'tohfaHome.action.auditCalendar', icon: 'calendar', gate: gate('onOpenAudits', 'audit.view') },
  { id: 'createStaff', labelKey: 'tohfaHome.action.createStaff', icon: 'groupUsers', gate: gate('onCreateStaff', 'admin.staff.manage') },
  { id: 'receiveGoods', labelKey: 'tohfaHome.action.receiveGoods', icon: 'receiveGoods', gate: gate('onOpenReceiving', 'inventory.goods_receipt.record') },
  { id: 'produceList', labelKey: 'tohfaHome.action.produceList', icon: 'produceList', gate: gate('onOpenProduceListings', 'listing.queue.view_pending') },
  { id: 'transferStock', labelKey: 'tohfaHome.action.transferStock', icon: 'transfer', gate: gate('onOpenTransfers', 'transfer.inter_warehouse.view') },
  { id: 'retailPrices', labelKey: 'tohfaHome.action.retailPrices', icon: 'tag', gate: gate('onOpenPricing', 'pricing.retail_price.view') },
  { id: 'cashTopUp', labelKey: 'tohfaHome.action.cashTopUp', icon: 'cashTopUp', gate: gate('onOpenCashTopUp', 'wallet.cash_topup.process') },
  { id: 'purchasesPayouts', labelKey: 'tohfaHome.action.purchasesPayouts', icon: 'receipt', gate: gate('onOpenPayouts', 'payout.dues.view') },
  { id: 'salesInvoices', labelKey: 'tohfaHome.action.salesInvoices', icon: 'bag', gate: gate('onOpenInvoices', 'invoice.generate') },
  { id: 'channelOrder', labelKey: 'tohfaHome.action.channelOrder', icon: 'cutlery', gate: gate('onCreateChannelOrder', 'sales.horeca.view') },
];

export interface TohfaActionView {
  id: string;
  label: string;
  icon: TohfaActionIcon;
  onPress: () => void;
}

/** The actions this user's rbac codes allow, in design order; unwired ones press to the note. */
export function visibleTohfaActions(
  can: Can | undefined,
  callbacks: TohfaHomeCallbacks,
  onUnavailable: () => void,
): TohfaActionView[] {
  const out: TohfaActionView[] = [];
  for (const def of TOHFA_QUICK_ACTIONS) {
    const onPress = gatedHandler(def.gate, can, callbacks, onUnavailable);
    if (onPress) out.push({ id: def.id, label: t(def.labelKey), icon: def.icon, onPress });
  }
  return out;
}

// ─── Other tap targets ───────────────────────────────────────────────────────

export const TOHFA_HEADER_GATES = {
  notifications: gate('onOpenNotifications', 'notification.own.view'),
  profile: gate('onOpenProfile', 'auth.principal.view_own'),
} as const;
/** Recent activity: the rows are the audit log's newest entries, so they open the log. */
export const TOHFA_ACTIVITY_GATE = gate('onOpenActivityLog', 'auditlog.view');

export const TOHFA_SALES_GATE = gate('onOpenSalesFinanceOverview', 'sales.dashboard.view');
export const TOHFA_FINANCE_GATE = gate('onOpenFinance', 'finance.sales_income.view');
/** No rbac.json code covers an operations overview: the link and card always show. */
export const TOHFA_OPS_GATE = gate('onOpenOperationsOverview');
/** Refresh and the search filter open no gated data of their own: always shown. */
export const TOHFA_REFRESH_GATE = gate('onRefresh');
export const TOHFA_SEARCH_FILTER_GATE = gate('onOpenSearchFilter');

// ─── Date range chip ─────────────────────────────────────────────────────────

/** The design's "Select Time Period" options, in its order. */
export const TOHFA_DATE_RANGES = ['7d', '30d', '90d', 'month', 'quarter'] as const;
export type TohfaDateRange = (typeof TOHFA_DATE_RANGES)[number];
/** The design's initial chip label is "30 days". */
export const TOHFA_DEFAULT_DATE_RANGE: TohfaDateRange = '30d';

export function tohfaDateRangeLabel(range: TohfaDateRange): string {
  return t(`tohfaHome.dateRange.${range}` as TranslationKey);
}

/**
 * Every callback-driven tap target with the testID it renders under.
 * `kind: 'kpi'` targets are cards that always draw and only become
 * pressable; the rest render only when visible (see tohfaControlVisible).
 * The test drives the gating from this list.
 */
export interface TohfaHomeControl extends TohfaHomeGate {
  /** The tap target's testID, or for a KPI card (which takes no testID) the card's id. */
  testID: string;
  kind: 'button' | 'kpi';
}

export const TOHFA_HOME_CONTROLS: readonly TohfaHomeControl[] = [
  { testID: 'home.header.notifications', kind: 'button', ...TOHFA_HEADER_GATES.notifications },
  { testID: 'home.header.profile', kind: 'button', ...TOHFA_HEADER_GATES.profile },
  { testID: 'home.refresh', kind: 'button', ...TOHFA_REFRESH_GATE },
  { testID: 'home.search.filter', kind: 'button', ...TOHFA_SEARCH_FILTER_GATE },
  ...TOHFA_KPI_CARDS.map((d) => ({ testID: d.id, kind: 'kpi' as const, ...d.gate })),
  ...TOHFA_QUICK_ACTIONS.map((d) => ({ testID: `home.action.${d.id}`, kind: 'button' as const, ...d.gate })),
  { testID: 'home.ops.open', kind: 'button', ...TOHFA_OPS_GATE },
  { testID: 'home.ops.card', kind: 'button', ...TOHFA_OPS_GATE },
  { testID: 'home.sales.open', kind: 'button', ...TOHFA_SALES_GATE },
  { testID: 'home.sales.card', kind: 'button', ...TOHFA_SALES_GATE },
  { testID: 'home.finance.card', kind: 'button', ...TOHFA_FINANCE_GATE },
];

// ─── Greeting and dates ──────────────────────────────────────────────────────

export type TohfaDayPhase = 'morning' | 'afternoon' | 'evening';

/** Morning (< 12:00 IST), Afternoon (12:00–16:59 IST), Evening (>= 17:00 IST). */
export function tohfaDayPhase(now: Date): TohfaDayPhase {
  const hour = istHour(now);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const NAMED_GREETING_KEYS: Record<TohfaDayPhase, TranslationKey> = {
  morning: 'tohfaHome.greeting.namedMorning',
  afternoon: 'tohfaHome.greeting.namedAfternoon',
  evening: 'tohfaHome.greeting.namedEvening',
};

const ANON_GREETING_KEYS: Record<TohfaDayPhase, TranslationKey> = {
  morning: 'tohfaHome.greeting.anonymousMorning',
  afternoon: 'tohfaHome.greeting.anonymousAfternoon',
  evening: 'tohfaHome.greeting.anonymousEvening',
};

const SUBTITLE_KEYS: Record<TohfaDayPhase, TranslationKey> = {
  morning: 'tohfaHome.greeting.subtitleMorning',
  afternoon: 'tohfaHome.greeting.subtitleAfternoon',
  evening: 'tohfaHome.greeting.subtitleEvening',
};

const PHASE_BADGE_KEYS: Record<TohfaDayPhase, TranslationKey> = {
  morning: 'tohfaHome.greeting.phaseBadgeMorning',
  afternoon: 'tohfaHome.greeting.phaseBadgeAfternoon',
  evening: 'tohfaHome.greeting.phaseBadgeEvening',
};

const TOHFA_WEATHER_CONDITION_KEYS: Record<AdminWeatherCondition, TranslationKey> = {
  CLEAR: 'tohfaHome.weather.condition.CLEAR',
  CLEAR_NIGHT: 'tohfaHome.weather.condition.CLEAR_NIGHT',
  PARTLY_CLOUDY: 'tohfaHome.weather.condition.PARTLY_CLOUDY',
  CLOUDY: 'tohfaHome.weather.condition.CLOUDY',
  FOG: 'tohfaHome.weather.condition.FOG',
  LIGHT_RAIN: 'tohfaHome.weather.condition.LIGHT_RAIN',
  RAIN: 'tohfaHome.weather.condition.RAIN',
  THUNDERSTORM: 'tohfaHome.weather.condition.THUNDERSTORM',
};

const TOHFA_WEATHER_ALERT_KEYS: Record<AdminWeatherAlertKind, TranslationKey> = {
  FROST: 'tohfaHome.weather.alert.FROST',
  HEAVY_RAIN: 'tohfaHome.weather.alert.HEAVY_RAIN',
  HIGH_HUMIDITY: 'tohfaHome.weather.alert.HIGH_HUMIDITY',
};

export interface TohfaWeatherView {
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

/** The design greets by first name and IST time of day. No name means no fallback identity. */
export function tohfaGreeting(fullName: string | null | undefined, now: Date = new Date()): string {
  const phase = tohfaDayPhase(now);
  const first = (fullName ?? '').trim().split(/\s+/)[0] ?? '';
  return first ? t(NAMED_GREETING_KEYS[phase], { name: first }) : t(ANON_GREETING_KEYS[phase]);
}

export function tohfaGreetingSubtitle(now: Date = new Date()): string {
  return t(SUBTITLE_KEYS[tohfaDayPhase(now)]);
}

export function tohfaPhaseBadge(now: Date = new Date()): string {
  return t(PHASE_BADGE_KEYS[tohfaDayPhase(now)]);
}

export function tohfaWeatherDisplay(weather: AdminWeatherSnapshot | null | undefined): TohfaWeatherView {
  const hub = t('tohfaHome.weather.hub');
  const shared = {
    hubText: hub,
    forecastTitle: t('tohfaHome.weather.forecastTitle'),
    detailsLabel: t('tohfaHome.weather.details'),
    hideDetailsLabel: t('tohfaHome.weather.hideDetails'),
    refreshLabel: t('tohfaHome.weather.refreshLabel'),
  };
  if (weather === null || weather === undefined) {
    return {
      ...shared,
      condition: undefined,
      summaryText: t('tohfaHome.weather.unavailable', { hub, dash: TOHFA_HOME_DASH }),
      hourly: [],
      alertText: null,
    };
  }
  const conditionText = t(TOHFA_WEATHER_CONDITION_KEYS[weather.condition]);
  return {
    ...shared,
    condition: weather.condition,
    temperatureText: `${weather.temperatureC}°C`,
    conditionText,
    feelsLikeText: t('tohfaHome.weather.feelsLike', { temp: String(weather.feelsLikeC) }),
    humidityText: t('tohfaHome.weather.humidity', { pct: String(weather.humidityPct) }),
    windText: t('tohfaHome.weather.wind', { kph: String(weather.windKph) }),
    rangeText: t('tohfaHome.weather.range', { min: String(weather.minTempC), max: String(weather.maxTempC) }),
    hourly: weather.hourly,
    summaryText: t('tohfaHome.weather.summary', {
      temp: String(weather.temperatureC),
      condition: conditionText,
      hub,
    }),
    alertText: weather.alert !== null ? t(TOHFA_WEATHER_ALERT_KEYS[weather.alert]) : null,
  };
}

function weekdayKey(now: Date, short: boolean): TranslationKey {
  const day = istWeekday(now);
  return (short ? `tohfaHome.weekdayShort.${day}` : `tohfaHome.weekday.${day}`) as TranslationKey;
}

/** Header line, e.g. "Wednesday, 11 Nov 2026" (IST, from the device clock). */
export function tohfaHeaderDate(now: Date): string {
  return t('tohfaHome.header.date', { weekday: t(weekdayKey(now, false)), day: formatAdminDay(now) });
}

/** Greeting-card stamp, e.g. "Wed, 11 Nov 2026 · IST". */
export function tohfaDateStamp(now: Date): string {
  return t('tohfaHome.greeting.dateStamp', { weekday: t(weekdayKey(now, true)), day: formatAdminDay(now) });
}

// ─── Date window & live summary mappers ──────────────────────────────────────

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatUtcYmd(shifted: Date): string {
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** IST YYYY-MM-DD bounds matching the selected date-range chip. */
export function tohfaDateWindow(range: TohfaDateRange, now: Date = new Date()): { from: string; to: string } {
  const istNowMs = now.getTime() + IST_OFFSET_MS;
  const istToday = new Date(istNowMs);
  const to = formatUtcYmd(istToday);
  if (range === 'month') {
    const start = new Date(Date.UTC(istToday.getUTCFullYear(), istToday.getUTCMonth(), 1));
    return { from: formatUtcYmd(start), to };
  }
  if (range === 'quarter') {
    const qMonth = Math.floor(istToday.getUTCMonth() / 3) * 3;
    const start = new Date(Date.UTC(istToday.getUTCFullYear(), qMonth, 1));
    return { from: formatUtcYmd(start), to };
  }
  const backDays = range === '7d' ? 6 : range === '90d' ? 89 : 29;
  const start = new Date(istNowMs - backDays * DAY_MS);
  return { from: formatUtcYmd(start), to };
}

export interface TohfaSummaryRowView {
  label: string;
  value: string;
  big?: boolean;
}

export function tohfaOpsRows(data: TohfaHomeLiveData): TohfaSummaryRowView[] {
  const farmersValue = data.farmerSummary
    ? t('tohfaHome.ops.ratio', {
        active: countText(data.farmerSummary.activeFarmers),
        total: countText(data.farmerSummary.totalFarmers),
      })
    : TOHFA_HOME_DASH;
  return [
    { label: t('tohfaHome.ops.farmers'), value: farmersValue },
    { label: t('tohfaHome.ops.produce'), value: countText(data.pendingListingsCount) },
    { label: t('tohfaHome.ops.audits'), value: countText(data.activeAuditsCount) },
    { label: t('tohfaHome.ops.purchases'), value: TOHFA_HOME_DASH },
    { label: t('tohfaHome.ops.warehouse'), value: countText(data.transferDiscrepancyCount) },
  ];
}

function revenueChannelAmount(report: FinanceRevenueReportDto | undefined, channel: RevenueChannel): string {
  if (!report) return TOHFA_HOME_DASH;
  const match = report.byChannel.find((c) => c.channel === channel);
  return match ? moneyText(match.total) : moneyText('0.00');
}

export function tohfaSalesRows(data: TohfaHomeLiveData, dateRange: TohfaDateRange): TohfaSummaryRowView[] {
  const orderValueLabel =
    dateRange === TOHFA_DEFAULT_DATE_RANGE
      ? t('tohfaHome.sales.orderValue')
      : t('tohfaHome.sales.orderValueRange', { range: tohfaDateRangeLabel(dateRange) });

  const orderValue = data.financeRevenue
    ? moneyText(data.financeRevenue.summary.total)
    : data.salesSummary
      ? moneyText(data.salesSummary.revenue)
      : TOHFA_HOME_DASH;

  const marketFallback = data.salesSummary?.byChannel.find((c) => c.channel === 'MARKET');
  const liveMarketValue = data.financeRevenue
    ? revenueChannelAmount(data.financeRevenue, 'MARKET')
    : marketFallback
      ? moneyText(marketFallback.revenue)
      : data.salesSummary
        ? moneyText('0.00')
        : TOHFA_HOME_DASH;

  return [
    { label: orderValueLabel, value: orderValue, big: true },
    { label: t('tohfaHome.sales.online'), value: revenueChannelAmount(data.financeRevenue, 'ONLINE') },
    { label: t('tohfaHome.sales.liveMarket'), value: liveMarketValue },
    { label: t('tohfaHome.sales.horeca'), value: revenueChannelAmount(data.financeRevenue, 'HORECA') },
    { label: t('tohfaHome.sales.b2b'), value: revenueChannelAmount(data.financeRevenue, 'B2B') },
  ];
}

export function tohfaFinanceRows(data: TohfaHomeLiveData): TohfaSummaryRowView[] {
  return [
    { label: t('tohfaHome.finance.payoutsProcessing'), value: TOHFA_HOME_DASH },
    { label: t('tohfaHome.finance.payoutsApproval'), value: countText(data.payoutsAwaitingApprovalCount) },
    { label: t('tohfaHome.finance.failedHold'), value: TOHFA_HOME_DASH },
    { label: t('tohfaHome.finance.refunds'), value: TOHFA_HOME_DASH },
  ];
}

export interface TohfaAttentionView {
  id: string;
  type: ApprovalType;
  category: string;
  title: string;
  meta: string;
  badgeLabel: string;
  statusTone: 'default' | 'success' | 'warning' | 'info' | 'danger';
  callback: TohfaHomeCallback;
}

const APPROVAL_CATEGORY_KEY: Record<ApprovalType, TranslationKey> = {
  payout: 'tohfaHome.attention.type.payout',
  listing: 'tohfaHome.attention.type.listing',
  application: 'tohfaHome.attention.type.application',
  return: 'tohfaHome.attention.type.return',
  expense: 'tohfaHome.attention.type.expense',
  document: 'tohfaHome.attention.type.document',
};

const APPROVAL_CALLBACK: Record<ApprovalType, TohfaHomeCallback> = {
  payout: 'onOpenPayouts',
  listing: 'onOpenListingApproval',
  application: 'onOpenPendingApplications',
  document: 'onOpenFarmers',
  return: 'onOpenWorkQueue',
  expense: 'onOpenFinance',
};

function formatApprovalStatus(raw: string): string {
  const parts = raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return parts.length > 0 ? parts.join(' ') : TOHFA_HOME_DASH;
}

function approvalTone(raw: string): TohfaAttentionView['statusTone'] {
  if (/reject|fail|block|overdue|flag/i.test(raw)) return 'danger';
  if (/approv|complet|paid|settled/i.test(raw)) return 'success';
  if (/escalat|high/i.test(raw)) return 'info';
  return 'warning';
}

export function tohfaAttentionViews(items: readonly ApprovalInboxItemDto[] | undefined): TohfaAttentionView[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, 3).map((dto) => {
    const base = dto.title.trim() !== '' ? dto.title.trim() : TOHFA_HOME_DASH;
    const amount = dto.amount !== undefined && dto.amount !== null ? moneyText(String(dto.amount)) : TOHFA_HOME_DASH;
    const title = amount !== TOHFA_HOME_DASH ? `${base} · ${amount}` : base;
    const day = formatAdminDay(dto.submittedAt);
    const dateLabel = day !== '' ? day : TOHFA_HOME_DASH;
    const meta =
      typeof dto.submittedBy === 'string' && dto.submittedBy.trim() !== ''
        ? t('tohfaHome.attention.metaBy', { who: dto.submittedBy.trim(), date: dateLabel })
        : t('tohfaHome.attention.metaDate', { date: dateLabel });
    return {
      id: dto.id,
      type: dto.type,
      category: t(APPROVAL_CATEGORY_KEY[dto.type]),
      title,
      meta,
      badgeLabel: formatApprovalStatus(dto.status),
      statusTone: approvalTone(dto.status),
      callback: APPROVAL_CALLBACK[dto.type],
    };
  });
}

export interface TohfaWarehouseView {
  id: string;
  name: string;
  meta: string;
  kindLabel: string;
}

export function tohfaWarehouseViews(items: readonly WarehouseDto[] | undefined): TohfaWarehouseView[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, 4).map((w) => {
    const city = typeof w.city === 'string' && w.city.trim() !== '' ? w.city.trim() : TOHFA_HOME_DASH;
    return {
      id: w.id,
      name: w.name.trim() !== '' ? w.name.trim() : w.code,
      meta: t('tohfaHome.warehouse.meta', { code: w.code, city }),
      kindLabel: w.type === 'MAIN' ? t('tohfaHome.warehouse.kindMain') : t('tohfaHome.warehouse.kindSub'),
    };
  });
}

export function countTransferDiscrepancies(items: readonly WarehouseTransferDto[]): number {
  let count = 0;
  for (const item of items) if (item.hasDiscrepancy) count += 1;
  return count;
}

export function tohfaActivityRows(items: readonly AuditLogEntryDto[] | undefined): TohfaSummaryRowView[] {
  if (!items || items.length === 0) return [];
  return items.slice(0, 3).map((dto) => {
    const cleanAction = dto.action.replace(/[._-]+/g, ' ').trim();
    const actionLabel =
      cleanAction.length > 0 ? cleanAction.charAt(0).toUpperCase() + cleanAction.slice(1) : TOHFA_HOME_DASH;
    const day = formatAdminDay(dto.at);
    const time = formatAdminTime(dto.at);
    const timeText = day !== '' && time !== '' ? `${day} · ${time}` : TOHFA_HOME_DASH;
    const entity = dto.entityType.length > 0 ? dto.entityType : TOHFA_HOME_DASH;
    const entityLabel =
      dto.entityId !== null && dto.entityId.length > 0
        ? t('tohfaHome.activity.entityItem', { entity, id: dto.entityId.slice(0, 8).toUpperCase() })
        : entity;
    return {
      label: actionLabel,
      value: t('tohfaHome.activity.meta', { entity: entityLabel, time: timeText }),
    };
  });
}

export function tohfaLastUpdatedText(at: Date | undefined): string {
  const formatted = at ? formatAdminTime(at) : '';
  return t('tohfaHome.greeting.lastUpdated', { value: formatted !== '' ? formatted : TOHFA_HOME_DASH });
}
