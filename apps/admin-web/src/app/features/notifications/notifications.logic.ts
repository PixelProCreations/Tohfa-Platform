/**
 * Pure logic behind the Notifications module, mirrored from the Super Admin mobile
 * NotificationsFlow (origin/Dev apps/mobile/src/roles/admin/api/notifications.ts,
 * screens/warehouse/notifications/{mappers.ts, NotificationParts.tsx, useNotificationsData.ts},
 * screens/dashboard/superAdminHomeFigures.ts unreadBadgeText, utils/datetime.ts).
 *
 * Endpoints (docs/openapi.yaml), all "own" data: the server takes the owner from the access
 * token, so no user or warehouse id is ever sent. Marking read moves no money and a replay is a
 * no-op on the server, so no write carries an Idempotency-Key.
 *   GET  /notifications?cursor&limit&unreadOnly     notification.own.view
 *   POST /notifications/{id}/read                   notification.own.mark_read
 *   POST /notifications/read-all -> { updated }     notification.own.mark_read
 *   GET  /notifications/{id}                        notification.own.view (web: detail on reload)
 *   GET  /system-messages?cursor&limit&status       notification.own.view (interim code)
 *   POST /system-messages/{id}/read                 notification.own.mark_read (interim code)
 *
 * What the API does not carry is not invented: a notification has no category, so the category is
 * derived from `data` exactly as mobile does; the Super Admin host passes no action targets, so no
 * deep link is derived at all.
 */
import { nt, type NotificationsStringKey } from './notifications.strings';

export const NOTIFICATION_VIEW_PERMISSION = 'notification.own.view';
export const NOTIFICATION_MARK_READ_PERMISSION = 'notification.own.mark_read';

// ─── DTOs (docs/openapi.yaml Notification, SystemMessage, PageMeta) ──────────

export type ApiLocale = 'en' | 'ta';

export interface NotificationDto {
  id: string;
  channel?: 'PUSH' | 'SMS' | 'EMAIL' | 'IN_APP' | undefined;
  /** The server allows null when a template has no subject (as mobile notes). */
  title: string | null;
  body: string;
  locale?: ApiLocale | undefined;
  data?: Record<string, unknown> | undefined;
  readAt?: string | null | undefined;
  createdAt: string;
}

export interface PageMeta {
  nextCursor: string | null;
  hasMore: boolean;
}

export interface NotificationListDto {
  items: NotificationDto[];
  page: PageMeta;
  unreadCount: number;
}

export interface MarkAllReadResult {
  updated: number;
}

export interface SystemMessageDto {
  id: string;
  scope: 'SYSTEM_WIDE' | 'WAREHOUSE' | 'ROLE';
  title: string;
  body: string;
  locale: ApiLocale;
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
  isRead: boolean;
  readAt: string | null;
}

export interface SystemMessagePageDto {
  items: SystemMessageDto[];
  page: PageMeta;
}

export type SystemMessageStatus = 'unread' | 'read' | 'all';

// ─── Query params ────────────────────────────────────────────────────────────

export interface ListNotificationsParams {
  cursor?: string | undefined;
  limit?: number | undefined;
  unreadOnly?: boolean | undefined;
}

/** GET /notifications params; `unreadOnly` false is the server default, so it is not sent. */
export function listQueryParams(params: ListNotificationsParams): Record<string, string> {
  const out: Record<string, string> = {};
  if (params.cursor !== undefined) out['cursor'] = params.cursor;
  if (params.limit !== undefined) out['limit'] = String(params.limit);
  if (params.unreadOnly === true) out['unreadOnly'] = 'true';
  return out;
}

/** The bell: only `unreadCount` is read, so one row is enough (mobile useUnreadNotificationCount). */
export function unreadCountQueryParams(): Record<string, string> {
  return listQueryParams({ limit: 1, unreadOnly: true });
}

export function systemMessageQueryParams(params: {
  cursor?: string | undefined;
  limit?: number | undefined;
  status?: SystemMessageStatus | undefined;
}): Record<string, string> {
  const out: Record<string, string> = {};
  if (params.cursor !== undefined) out['cursor'] = params.cursor;
  if (params.limit !== undefined) out['limit'] = String(params.limit);
  if (params.status !== undefined) out['status'] = params.status;
  return out;
}

// ─── Tabs ────────────────────────────────────────────────────────────────────

/** The server tabs: GET /notifications filters only on unreadOnly. */
export type LiveNotificationFilter = 'All' | 'Unread';
export const NOTIFICATION_FILTERS: readonly LiveNotificationFilter[] = ['All', 'Unread'];
export const FILTER_LABEL_KEY: Record<LiveNotificationFilter, NotificationsStringKey> = {
  All: 'notifications.filter.all',
  Unread: 'notifications.filter.unread',
};

export function unreadOnlyOf(filter: LiveNotificationFilter): boolean {
  return filter === 'Unread';
}

export type NotificationCategory =
  | 'shipment'
  | 'received'
  | 'quality'
  | 'mismatch'
  | 'inventory'
  | 'order'
  | 'wallet'
  | 'returns'
  | 'system'
  | 'message';

/**
 * The design's category tabs (mobile NotificationParts). The server knows only All / Unread; a
 * row's category is derived on the client, so these narrow the rows already loaded. Farmers,
 * Disputes and Audits have no derivable category and match nothing, as on mobile.
 */
export type CategoryFilter =
  | 'Orders'
  | 'Inventory'
  | 'Receiving'
  | 'Finance'
  | 'Returns'
  | 'Quality'
  | 'System'
  | 'Messages'
  | 'Farmers'
  | 'Disputes'
  | 'Audits';

export const CATEGORY_FILTER_CATEGORIES: Record<CategoryFilter, readonly NotificationCategory[]> = {
  Orders: ['order'],
  Inventory: ['inventory'],
  Receiving: ['shipment', 'received'],
  Finance: ['wallet'],
  Returns: ['returns'],
  Quality: ['quality', 'mismatch'],
  System: ['system'],
  Messages: ['message'],
  Farmers: [],
  Disputes: [],
  Audits: [],
};

export const CATEGORY_FILTERS = Object.keys(CATEGORY_FILTER_CATEGORIES) as readonly CategoryFilter[];

export const CATEGORY_FILTER_LABEL_KEY: Record<CategoryFilter, NotificationsStringKey> = {
  Orders: 'notifications.filter.orders',
  Inventory: 'notifications.filter.inventory',
  Receiving: 'notifications.filter.receiving',
  Finance: 'notifications.filter.finance',
  Returns: 'notifications.filter.returns',
  Quality: 'notifications.filter.quality',
  System: 'notifications.filter.system',
  Messages: 'notifications.filter.messages',
  Farmers: 'notifications.filter.farmers',
  Disputes: 'notifications.filter.disputes',
  Audits: 'notifications.filter.audits',
};

export function filterByCategory<T extends { category: NotificationCategory }>(rows: readonly T[], category: CategoryFilter | null): T[] {
  if (category === null) return [...rows];
  const wanted = CATEGORY_FILTER_CATEGORIES[category];
  return rows.filter((r) => wanted.includes(r.category));
}

// ─── Paging and local updates ────────────────────────────────────────────────

/** A cursor page into the loaded rows: a reset replaces, a next page appends (ids kept unique). */
export function mergePage<T extends { id: string }>(existing: readonly T[], page: readonly T[], reset: boolean): T[] {
  if (reset) return [...page];
  const seen = new Set(existing.map((r) => r.id));
  return [...existing, ...page.filter((r) => !seen.has(r.id))];
}

/**
 * The list after one row was marked read. Mobile refetches every notifications query instead;
 * this is what that refetch shows: read in place on All, gone from Unread.
 */
export function applyReadLocally<T extends { id: string; isRead: boolean }>(rows: readonly T[], id: string, unreadOnly: boolean): T[] {
  if (unreadOnly) return rows.filter((r) => r.id !== id);
  return rows.map((r) => (r.id === id ? { ...r, isRead: true } : r));
}

/** superAdminHomeFigures.unreadBadgeText: the count as text, or no badge. Mobile does not cap it. */
export function unreadBadgeText(unread: unknown): string | null {
  return typeof unread === 'number' && Number.isInteger(unread) && unread > 0 ? String(unread) : null;
}

// ─── Category from data (mappers.ts) ─────────────────────────────────────────

export const NEUTRAL_CATEGORY: NotificationCategory = 'message';

const REF_TYPE_CATEGORY: Record<string, NotificationCategory | undefined> = {
  ORDER: 'order',
  GOODS_RECEIPT: 'received',
  RETURN_REQUEST: 'returns',
  INVENTORY_BATCH: 'inventory',
  WAREHOUSE: undefined,
};

/** Event payload keys that name a record, in priority order (`reference`/`amount` are ambiguous). */
const EVENT_KEY_CATEGORY: readonly (readonly [string, NotificationCategory])[] = [
  ['orderId', 'order'],
  ['orderNumber', 'order'],
  ['grnNumber', 'received'],
];

const REFERENCE_KEYS = ['orderNumber', 'grnNumber'] as const;

export function notificationCategoryOf(data: Record<string, unknown> | undefined): NotificationCategory {
  if (data === undefined || data === null) return NEUTRAL_CATEGORY;
  const refType = data['refType'];
  if (typeof refType === 'string' && Object.prototype.hasOwnProperty.call(REF_TYPE_CATEGORY, refType)) {
    return REF_TYPE_CATEGORY[refType] ?? NEUTRAL_CATEGORY;
  }
  if (refType !== undefined) return NEUTRAL_CATEGORY;
  for (const [key, category] of EVENT_KEY_CATEGORY) {
    if (data[key] !== undefined && data[key] !== null) return category;
  }
  return NEUTRAL_CATEGORY;
}

function referenceOf(data: Record<string, unknown> | undefined): string | undefined {
  if (data === undefined || data === null) return undefined;
  for (const key of REFERENCE_KEYS) {
    const value = data[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  return undefined;
}

/** Material Symbols glyph and badge tone per category (mobile CategoryBadge / CATEGORY_TONE). */
export const CATEGORY_LOOK: Record<NotificationCategory, { icon: string; tone: 'info' | 'ok' | 'warn' | 'err' | 'purple' | 'brand' }> = {
  shipment: { icon: 'local_shipping', tone: 'info' },
  received: { icon: 'check_circle', tone: 'ok' },
  quality: { icon: 'assignment', tone: 'warn' },
  mismatch: { icon: 'warning', tone: 'err' },
  inventory: { icon: 'inventory_2', tone: 'purple' },
  order: { icon: 'shopping_bag', tone: 'brand' },
  wallet: { icon: 'account_balance_wallet', tone: 'ok' },
  returns: { icon: 'assignment_return', tone: 'warn' },
  system: { icon: 'build', tone: 'info' },
  message: { icon: 'mail', tone: 'brand' },
};

// ─── View rows ───────────────────────────────────────────────────────────────

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  /** "10 minutes ago" etc. */
  timestamp: string;
  isRead: boolean;
  /** "Today · 11:50 AM" (detail). */
  date: string;
  /** orderNumber / grnNumber from data, never a uuid. */
  reference?: string | undefined;
}

export function toNotificationItem(dto: NotificationDto, now: Date): NotificationItem {
  const reference = referenceOf(dto.data);
  return {
    id: dto.id,
    category: notificationCategoryOf(dto.data),
    title: dto.title ?? '',
    message: dto.body,
    timestamp: relativeTime(dto.createdAt, now),
    isRead: dto.readAt !== null && dto.readAt !== undefined,
    date: formatAdminDate(dto.createdAt, now),
    ...(reference === undefined ? {} : { reference }),
  };
}

export interface SystemMessageRow {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  /** IST day it started showing. */
  date: string;
  window: string;
}

export function systemMessageWindow(startsAt: string, endsAt: string | null): string {
  const from = formatAdminTime(startsAt);
  if (endsAt === null) return nt('systemMessages.window.openEnded', { from });
  const endTime = formatAdminTime(endsAt);
  const endDay = formatAdminDay(endsAt);
  const to = endDay === formatAdminDay(startsAt) ? endTime : nt('datetime.dayAndTime', { day: endDay, time: endTime });
  return nt('systemMessages.window.range', { from, to });
}

export function toSystemMessageRow(dto: SystemMessageDto): SystemMessageRow {
  return {
    id: dto.id,
    title: dto.title,
    message: dto.body,
    isRead: dto.isRead,
    date: formatAdminDay(dto.startsAt),
    window: systemMessageWindow(dto.startsAt, dto.endsAt),
  };
}

/** The read state a successful POST /system-messages/{id}/read returns, applied to the loaded rows. */
export function applySystemMessageRead(rows: readonly SystemMessageRow[], updated: SystemMessageDto): SystemMessageRow[] {
  return rows.map((r) => (r.id === updated.id ? toSystemMessageRow(updated) : r));
}

/** mappers.systemMessageAccess: the entry on view, mark-read also on mark_read (display only). */
export function systemMessageAccess(can: (code: string) => boolean): { view: boolean; markRead: boolean } {
  const view = can(NOTIFICATION_VIEW_PERMISSION);
  return { view, markRead: view && can(NOTIFICATION_MARK_READ_PERMISSION) };
}

// ─── IST date words (mobile utils/datetime.ts; fixed +05:30, India has no DST) ──

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const RELATIVE_DAYS_LIMIT = 7;

interface IstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayNumber: number;
}

function parseInstant(value: string): number | null {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function istParts(epochMs: number): IstParts {
  const shifted = new Date(epochMs + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    dayNumber: Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS),
  };
}

function dayLabel(p: IstParts): string {
  return nt('datetime.day', { day: p.day, month: nt(`datetime.month.${p.month}` as NotificationsStringKey), year: p.year });
}

function timeLabel(p: IstParts): string {
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return nt('datetime.time', {
    hour: String(hour12).padStart(2, '0'),
    minute: String(p.minute).padStart(2, '0'),
    period: p.hour < 12 ? nt('datetime.am') : nt('datetime.pm'),
  });
}

export function formatAdminDay(iso: string): string {
  const ms = parseInstant(iso);
  return ms === null ? '' : dayLabel(istParts(ms));
}

export function formatAdminTime(iso: string): string {
  const ms = parseInstant(iso);
  return ms === null ? '' : timeLabel(istParts(ms));
}

export function formatAdminDate(iso: string, now: Date): string {
  const ms = parseInstant(iso);
  if (ms === null) return '';
  const p = istParts(ms);
  const daysBack = istParts(now.getTime()).dayNumber - p.dayNumber;
  const day = daysBack === 0 ? nt('datetime.today') : daysBack === 1 ? nt('datetime.yesterday') : dayLabel(p);
  return nt('datetime.dayAndTime', { day, time: timeLabel(p) });
}

export function relativeTime(iso: string, now: Date): string {
  const ms = parseInstant(iso);
  if (ms === null) return '';
  const elapsed = now.getTime() - ms;
  if (elapsed < MINUTE_MS) return nt('datetime.justNow');
  if (elapsed < HOUR_MS) {
    const count = Math.floor(elapsed / MINUTE_MS);
    return count === 1 ? nt('datetime.minuteAgo') : nt('datetime.minutesAgo', { count });
  }
  if (elapsed < DAY_MS) {
    const count = Math.floor(elapsed / HOUR_MS);
    return count === 1 ? nt('datetime.hourAgo') : nt('datetime.hoursAgo', { count });
  }
  const p = istParts(ms);
  const daysBack = istParts(now.getTime()).dayNumber - p.dayNumber;
  if (daysBack <= 1) return nt('datetime.yesterday');
  if (daysBack < RELATIVE_DAYS_LIMIT) return nt('datetime.daysAgo', { count: daysBack });
  return dayLabel(p);
}
