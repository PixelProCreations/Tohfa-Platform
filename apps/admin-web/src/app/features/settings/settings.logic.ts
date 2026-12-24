/**
 * Settings decisions, kept free of Angular so `node --test` covers them
 * (test/settings.logic.test.ts). Mirrored rule for rule from the Super Admin mobile flow on
 * origin/Dev: screens/warehouse/profile-settings/{ProfileFlow,SettingsScreen,mappers}.ts,
 * dashboard/adminProfileModel.ts and api/profile.ts.
 *
 * Endpoints (docs/openapi.yaml) and their permission codes (docs/rbac.json):
 *   GET   /auth/me                                   auth.principal.view_own   (BR-67)
 *   PATCH /auth/me  {fullName, preferredLocale}      auth.profile.edit_own     (BR-82; BR-33 mobile/email locked)
 *   GET   /auth/me/sessions                          auth.principal.view_own   (BR-67)
 *   POST  /auth/me/change-password                   auth.password.change_own  (revokes EVERY session)
 *   POST  /auth/logout                               auth.session.revoke_own
 *   GET   /notification-preferences/admin            notification.own.admin_preferences (BR-82)
 *   PATCH /notification-preferences/admin/{category} notification.own.admin_preferences (BR-82)
 *   GET   /admin/help?locale                         help.article.view         (BR-82)
 *
 * Nothing here invents account data: a value the API does not send is the dash.
 */
import { SETTINGS_STRINGS, st, type SettingsStringKey } from './settings.strings';

// ─── DTOs (docs/openapi.yaml) ────────────────────────────────────────────────

export const LOCALES = ['en', 'ta'] as const;
export type Locale = (typeof LOCALES)[number];

export type AdminRoleCode = 'SUPER_ADMIN' | 'TOHFA_ADMIN' | 'FARMER_ADMIN' | 'MAIN_WH_ADMIN' | 'SUB_WH_ADMIN';

export interface RoleAssignmentDto {
  code: string;
  warehouseId?: string | null;
  warehouseName?: string | null;
  zoneId?: string | null;
  zoneName?: string | null;
}

export interface CurrentUserDto {
  id: string;
  fullName: string;
  mobile?: string;
  email?: string | null;
  preferredLocale?: Locale;
  status?: 'PENDING' | 'ACTIVE' | 'DISABLED';
  createdAt?: string;
  lastLoginAt?: string | null;
  roles?: RoleAssignmentDto[];
}

export interface UpdateMeBody {
  fullName: string;
  preferredLocale: Locale;
}

export interface ChangePasswordBody {
  currentPassword: string;
  newPassword: string;
}

export interface MySessionDto {
  id: string;
  platform: 'ios' | 'android' | 'web' | null;
  userAgent: string | null;
  issuedAt: string;
  lastSeenAt: string | null;
  lastSeenIp: string | null;
  expiresAt: string;
}

export const ADMIN_NOTIFICATION_CATEGORIES = [
  'IN_APP_MASTER',
  'GOODS_RECEIVING',
  'INVENTORY_ALERTS',
  'WAREHOUSE_OPERATIONS',
  'TASK_ALERTS',
  'EXCEPTION_ALERTS',
  'ORDER_CONFIRMED',
  'ORDER_DISPATCHED',
  'ORDER_DELIVERED',
  'WALLET_CREDITED',
  'PAYOUT_RELEASED',
  'SYSTEM_MESSAGES',
  'MAINTENANCE_MESSAGES',
  'SECURITY_ALERTS',
] as const;
export type AdminNotificationCategory = (typeof ADMIN_NOTIFICATION_CATEGORIES)[number];

export interface AdminNotificationPreferencesDto {
  items: { category: AdminNotificationCategory; enabled: boolean }[];
}

export interface HelpResponseDto {
  items: { id: string; category: string; locale: Locale; title: string; body: string; sortOrder: number }[];
  categories: string[];
  contact: { phone: string | null; email: string | null };
}

// ─── Small helpers ───────────────────────────────────────────────────────────

export const NO_VALUE = SETTINGS_STRINGS['profile.noValue'];

function nonBlank(value: string | null | undefined): string | null {
  return value === null || value === undefined || value.trim() === '' ? null : value;
}

const TIME_ZONE = 'Asia/Kolkata';

/** "1 Dec 2026" in IST, or '' for an unreadable date. */
export function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE }).format(d);
}

/** "1 Dec 2026, 10:00 am" in IST, or '' for an unreadable date. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  }).format(d);
}

/** "just now", "5 min ago", "3 h ago", "2 d ago"; older than a week falls back to the date. */
export function relativeTime(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days} d ago` : formatDay(iso);
}

// ─── Password (POST /auth/me/change-password) ───────────────────────────────

/**
 * docs/openapi.yaml changeOwnPassword `newPassword` minLength / maxLength. A contract bound of the
 * request schema (the server answers 422 outside it), not a business threshold.
 */
export const NEW_PASSWORD_MIN_LENGTH = 10;
export const NEW_PASSWORD_MAX_LENGTH = 128;

export interface PasswordForm {
  current: string;
  next: string;
  confirm: string;
}

export type PasswordErrorKey = Extract<SettingsStringKey, `profile.password.error.${string}`>;

/** The form check before any request; null when it may be sent (mobile passwordFormErrorKey). */
export function passwordFormErrorKey(form: PasswordForm): PasswordErrorKey | null {
  if (form.current === '' || form.next === '' || form.confirm === '') return 'profile.password.error.required';
  if (form.next.length < NEW_PASSWORD_MIN_LENGTH) return 'profile.password.error.tooShort';
  if (form.next.length > NEW_PASSWORD_MAX_LENGTH) return 'profile.password.error.tooLong';
  if (form.next !== form.confirm) return 'profile.password.error.mismatch';
  if (form.next === form.current) return 'profile.password.error.same';
  return null;
}

export function passwordErrorText(key: PasswordErrorKey): string {
  return st(key, { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_LENGTH });
}

/** The one rule the server applies to the new password: its length (the requirement tick). */
export function newPasswordLengthOk(next: string): boolean {
  return next.length >= NEW_PASSWORD_MIN_LENGTH && next.length <= NEW_PASSWORD_MAX_LENGTH;
}

/**
 * A wrong current password is 401 UNAUTHENTICATED on this route; the generic "session ended"
 * message would be wrong (the session is fine), so it gets its own text.
 */
export function isCurrentPasswordWrong(err: unknown): boolean {
  // auth.interceptor answers a 401 with one silent refresh and repeats the request; the repeat's
  // failure reaches the caller as the raw HttpErrorResponse (`error` holds the problem body).
  const e = err as { problem?: { code?: unknown }; error?: { code?: unknown } } | null | undefined;
  return e?.problem?.code === 'UNAUTHENTICATED' || e?.error?.code === 'UNAUTHENTICATED';
}

// ─── Profile (GET / PATCH /auth/me) ──────────────────────────────────────────

export function localeOf(value: unknown): Locale {
  return value === 'ta' ? 'ta' : 'en';
}

/** BR-33 / BR-82: only fullName and preferredLocale; a blank name keeps the current one. */
export function buildUpdateMeBody(draftName: string, currentName: string, locale: Locale): UpdateMeBody {
  return { fullName: draftName.trim() || currentName, preferredLocale: locale };
}

const ADMIN_ROLES: readonly AdminRoleCode[] = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN'];

export function isAdminRoleCode(code: unknown): code is AdminRoleCode {
  return typeof code === 'string' && (ADMIN_ROLES as readonly string[]).includes(code);
}

export function roleLabel(code: AdminRoleCode): string {
  return SETTINGS_STRINGS[`adminProfile.role.${code}`];
}

interface AccountLike {
  roles?: readonly RoleAssignmentDto[] | null | undefined;
}

/** The account's admin role from /auth/me (a staff admin holds one, BR-135), else null. */
export function resolveProfileRole(me: AccountLike | null | undefined): AdminRoleCode | null {
  const held = (me?.roles ?? []).find((r) => isAdminRoleCode(r.code));
  return held !== undefined && isAdminRoleCode(held.code) ? held.code : null;
}

/** The roles the account holds, labelled and de-duplicated; the resolved role until /auth/me lists any. */
export function assignedRolesText(me: AccountLike | null | undefined, fallback: AdminRoleCode | null): string {
  const codes = [...new Set((me?.roles ?? []).map((r) => r.code))];
  if (codes.length === 0) return fallback === null ? '' : roleLabel(fallback);
  return codes.map((code) => (isAdminRoleCode(code) ? roleLabel(code) : code)).join(', ');
}

/** The zone or warehouse the role is bound to; Main is every warehouse; otherwise the dash. */
export function assignedZoneOf(me: AccountLike | null | undefined, role: AdminRoleCode | null): string {
  const names = [
    ...new Set(
      (me?.roles ?? [])
        .filter((r) => r.code === role)
        .map((r) => (r.zoneName ?? r.warehouseName ?? '').trim())
        .filter((name) => name !== ''),
    ),
  ];
  if (names.length > 0) return names.join(', ');
  return role === 'MAIN_WH_ADMIN' ? SETTINGS_STRINGS['profile.scope.allWarehouses'] : NO_VALUE;
}

export type StatusTone = 'ok' | 'warn' | 'err' | 'muted';

export function accountStatusTone(status: CurrentUserDto['status']): StatusTone {
  if (status === 'ACTIVE') return 'ok';
  if (status === 'PENDING') return 'warn';
  if (status === 'DISABLED') return 'err';
  return 'muted';
}

export function accountStatusLabel(status: CurrentUserDto['status']): string {
  return status === undefined ? NO_VALUE : SETTINGS_STRINGS[`profile.account.status.${status}`];
}

export function languageLabel(locale: Locale): string {
  return SETTINGS_STRINGS[`adminProfile.language.${locale}`];
}

// ─── Notification preferences (BR-82) ────────────────────────────────────────

export type PreferenceState = Record<AdminNotificationCategory, boolean>;

type GroupItem = { category: Exclude<AdminNotificationCategory, 'IN_APP_MASTER'>; labelKey: SettingsStringKey };

/** The groups under the master switch, in screen order; every other category is in exactly one. */
export const NOTIFICATION_PREFERENCE_GROUPS: readonly { titleKey: SettingsStringKey; items: readonly GroupItem[] }[] = [
  {
    titleKey: 'profile.notifications.group.operational',
    items: [
      { category: 'GOODS_RECEIVING', labelKey: 'profile.notifications.GOODS_RECEIVING' },
      { category: 'INVENTORY_ALERTS', labelKey: 'profile.notifications.INVENTORY_ALERTS' },
      { category: 'WAREHOUSE_OPERATIONS', labelKey: 'profile.notifications.WAREHOUSE_OPERATIONS' },
      { category: 'TASK_ALERTS', labelKey: 'profile.notifications.TASK_ALERTS' },
      { category: 'EXCEPTION_ALERTS', labelKey: 'profile.notifications.EXCEPTION_ALERTS' },
    ],
  },
  {
    titleKey: 'profile.notifications.group.orders',
    items: [
      { category: 'ORDER_CONFIRMED', labelKey: 'profile.notifications.ORDER_CONFIRMED' },
      { category: 'ORDER_DISPATCHED', labelKey: 'profile.notifications.ORDER_DISPATCHED' },
      { category: 'ORDER_DELIVERED', labelKey: 'profile.notifications.ORDER_DELIVERED' },
    ],
  },
  {
    titleKey: 'profile.notifications.group.wallet',
    items: [
      { category: 'WALLET_CREDITED', labelKey: 'profile.notifications.WALLET_CREDITED' },
      { category: 'PAYOUT_RELEASED', labelKey: 'profile.notifications.PAYOUT_RELEASED' },
    ],
  },
  {
    titleKey: 'profile.notifications.group.system',
    items: [
      { category: 'SYSTEM_MESSAGES', labelKey: 'profile.notifications.SYSTEM_MESSAGES' },
      { category: 'MAINTENANCE_MESSAGES', labelKey: 'profile.notifications.MAINTENANCE_MESSAGES' },
      { category: 'SECURITY_ALERTS', labelKey: 'profile.notifications.SECURITY_ALERTS' },
    ],
  },
];

export function isAdminNotificationCategory(value: unknown): value is AdminNotificationCategory {
  return typeof value === 'string' && (ADMIN_NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

/** Every category on: "no stored row = enabled" (BR-82), and what Reset to Default sets. */
export function defaultPreferenceState(): PreferenceState {
  const state = {} as PreferenceState;
  for (const category of ADMIN_NOTIFICATION_CATEGORIES) state[category] = true;
  return state;
}

/** The stored rows over the all-enabled default; a row for an unknown category is ignored. */
export function toPreferenceState(dto: AdminNotificationPreferencesDto): PreferenceState {
  const state = defaultPreferenceState();
  for (const row of dto.items ?? []) {
    if (isAdminNotificationCategory(row.category) && typeof row.enabled === 'boolean') state[row.category] = row.enabled;
  }
  return state;
}

/** What Save must PATCH (one call per category; there is no bulk endpoint), in screen order. */
export function changedPreferences(saved: PreferenceState, draft: PreferenceState): { category: AdminNotificationCategory; enabled: boolean }[] {
  return ADMIN_NOTIFICATION_CATEGORIES.filter((c) => saved[c] !== draft[c]).map((category) => ({ category, enabled: draft[category] }));
}

// ─── Sessions (GET /auth/me/sessions, BR-67) ─────────────────────────────────

export interface SessionRowView {
  id: string;
  device: string;
  userAgent: string | null;
  started: string;
  lastActive: string | null;
  ip: string | null;
  expires: string;
}

function platformLabel(platform: unknown): string {
  if (platform === 'android' || platform === 'ios' || platform === 'web') return SETTINGS_STRINGS[`profile.session.platform.${platform}`];
  return SETTINGS_STRINGS['profile.session.platform.unknown'];
}

/** Only the allow-listed fields; no row is claimed to be this device (the token carries no session id). */
export function toSessionRow(session: MySessionDto, now: Date): SessionRowView {
  return {
    id: session.id,
    device: platformLabel(session.platform),
    userAgent: nonBlank(session.userAgent),
    started: formatDateTime(session.issuedAt),
    lastActive: session.lastSeenAt === null ? null : relativeTime(session.lastSeenAt, now) || null,
    ip: nonBlank(session.lastSeenIp),
    expires: formatDay(session.expiresAt),
  };
}

// ─── Help (GET /admin/help) ──────────────────────────────────────────────────

export interface HelpArticleView {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export interface HelpView {
  articles: HelpArticleView[];
  categories: string[];
  contact: { phone: string | null; email: string | null };
}

export function toHelpView(dto: HelpResponseDto): HelpView {
  return {
    articles: (dto.items ?? []).map((item) => ({ id: item.id, category: item.category, question: item.title, answer: item.body })),
    categories: [...(dto.categories ?? [])],
    contact: { phone: nonBlank(dto.contact?.phone), email: nonBlank(dto.contact?.email) },
  };
}

/** Category chip and search box (question, answer or category, case-insensitive). */
export function filterHelpArticles(articles: readonly HelpArticleView[], category: string | null, query: string): HelpArticleView[] {
  const q = query.trim().toLowerCase();
  return articles.filter(
    (a) =>
      (category === null || a.category === category) &&
      (q === '' || a.question.toLowerCase().includes(q) || a.answer.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)),
  );
}

// ─── Views and navigation (ProfileFlow) ──────────────────────────────────────

export const SETTINGS_VIEWS = [
  'hub',
  'profile',
  'profile_edit',
  'profile_updated',
  'profile_security',
  'profile_password',
  'notifications',
  'bank_accounts',
  'security',
  'change_password',
  'sessions',
  'help',
  'system',
  'about',
  'about_privacy',
  'about_terms',
  'about_licenses',
] as const;
export type SettingsView = (typeof SETTINGS_VIEWS)[number];

export function parseSettingsView(value: unknown): SettingsView {
  return typeof value === 'string' && (SETTINGS_VIEWS as readonly string[]).includes(value) ? (value as SettingsView) : 'hub';
}

/**
 * Where Back goes (mobile's stack). Profile's inner views walk up as adminProfileBackTarget does;
 * Change Password and Session & Security return to the screen that opened them (`from`).
 * null = leave the module.
 */
export function settingsBackTarget(view: SettingsView, from: SettingsView | null): SettingsView | null {
  switch (view) {
    case 'hub':
      return null;
    case 'profile_edit':
    case 'profile_updated':
    case 'profile_security':
      return 'profile';
    case 'profile_password':
      return 'profile_security';
    case 'about_privacy':
    case 'about_terms':
    case 'about_licenses':
      return 'about';
    case 'change_password':
    case 'sessions':
      return from === 'security' ? 'security' : 'hub';
    case 'notifications':
      // Opened from Security & Preferences: mobile pops back to the remounted My Profile.
      return from === 'profile_security' ? 'profile' : 'hub';
    default:
      return 'hub';
  }
}

/**
 * The permission each view needs to be offered (docs/rbac.json). Mobile shows the bank and
 * system rows for role SUPER_ADMIN; on web that fact lives in the matrix: system.config.manage is
 * Super Admin only and is what /admin/platform-accounts and System Configuration require.
 * null = no permission beyond being signed in (Security is navigation only; About is static).
 */
const VIEW_PERMISSION: Readonly<Record<SettingsView, string | null>> = {
  hub: null,
  profile: 'auth.principal.view_own',
  profile_edit: 'auth.profile.edit_own',
  profile_updated: 'auth.principal.view_own',
  profile_security: 'auth.principal.view_own',
  profile_password: 'auth.password.change_own',
  notifications: 'notification.own.admin_preferences',
  bank_accounts: 'system.config.manage',
  security: null,
  change_password: 'auth.password.change_own',
  sessions: 'auth.principal.view_own',
  help: 'help.article.view',
  system: 'system.config.manage',
  about: null,
  about_privacy: null,
  about_terms: null,
  about_licenses: null,
};

export function settingsViewPermission(view: SettingsView): string | null {
  return VIEW_PERMISSION[view];
}

export function canOpenSettingsView(view: SettingsView, can: (code: string) => boolean): boolean {
  const code = VIEW_PERMISSION[view];
  return code === null || can(code);
}

export interface HubRow {
  id: Exclude<SettingsView, 'hub'>;
  titleKey: SettingsStringKey;
  subKey: SettingsStringKey;
  icon: string;
}

export interface HubSection {
  titleKey: SettingsStringKey;
  rows: HubRow[];
}

const HUB: readonly HubSection[] = [
  {
    titleKey: 'settings.section.account',
    rows: [
      { id: 'profile', titleKey: 'settings.row.profile', subKey: 'settings.row.profile.sub', icon: 'person' },
      { id: 'notifications', titleKey: 'settings.row.notifications', subKey: 'settings.row.notifications.sub', icon: 'notifications' },
      { id: 'bank_accounts', titleKey: 'settings.row.bank', subKey: 'settings.row.bank.sub', icon: 'account_balance' },
    ],
  },
  {
    titleKey: 'settings.section.security',
    rows: [
      { id: 'security', titleKey: 'settings.row.security', subKey: 'settings.row.security.sub', icon: 'shield' },
      { id: 'change_password', titleKey: 'settings.row.changePassword', subKey: 'settings.row.changePassword.sub', icon: 'key' },
      { id: 'sessions', titleKey: 'settings.row.session', subKey: 'settings.row.session.sub', icon: 'devices' },
    ],
  },
  {
    titleKey: 'settings.section.support',
    rows: [
      { id: 'help', titleKey: 'settings.row.help', subKey: 'settings.row.help.sub', icon: 'help' },
      { id: 'system', titleKey: 'settings.row.system', subKey: 'settings.row.system.sub', icon: 'settings_applications' },
    ],
  },
  {
    titleKey: 'settings.section.about',
    rows: [{ id: 'about', titleKey: 'settings.row.about', subKey: 'settings.row.about.sub', icon: 'info' }],
  },
];

/** The hub's sections in mobile order, rows the caller may not open removed, empty sections dropped. */
export function settingsHubSections(can: (code: string) => boolean): HubSection[] {
  return HUB.map((section) => ({ ...section, rows: section.rows.filter((row) => canOpenSettingsView(row.id, can)) })).filter(
    (section) => section.rows.length > 0,
  );
}
