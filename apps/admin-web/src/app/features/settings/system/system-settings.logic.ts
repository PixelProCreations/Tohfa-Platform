/**
 * Pure logic for Settings > System Settings & Audit Log (no Angular), ported from the Super Admin
 * mobile flow (origin/Dev: apps/mobile/src/roles/admin/screens/dashboard/SystemSettingsFlow.tsx and
 * system-settings/systemSettingsLogic.ts) so the web screens make the same decisions.
 *
 * Live: the Audit Log list, its detail and its filters (GET /v1/admin/audit-log, auditlog.view,
 * BR-30 / BR-35). Everything else has no endpoint yet and is drawn in full with the dash and
 * disabled writes: System Configuration, Integration Keys (list / add / detail / edit) and the
 * Emergency Database Export. Downloads and clipboard are host callbacks on mobile; this host passes
 * none, so those controls are drawn disabled exactly as mobile draws them without the callback.
 *
 * How the design's fields map onto `AuditLogEntry`:
 *   title          -> `action` (the action code; there is no display label)
 *   subtitle       -> `entityType` + the first characters of `entityId`
 *   timestamp      -> `at`, as "10 Oct 2026, 11:24 AM" in IST
 *   Action Type    -> the verb at the end of `action`
 *   Module         -> `entityType`
 *   Performed By   -> `actorId` (short) + `actorRole`, or the actor type
 *   Affected User  -> `entityId` when the entity is a person, else the dash
 *   IP Address     -> `ip`
 *   Device/Browser -> not in the API: always the dash
 *   Change Details -> `changedFields` with their `before` / `after` values
 */
import { DASH, hasSettingsKey, sst, type SaSettingsStringKey } from './system-settings.strings';

// ─── Contract (docs/openapi.yaml `AuditLogEntry`, `getAuditLog`) ─────────────

export interface AuditLogEntryDto {
  id: string;
  actorId: string | null;
  actorType: 'USER' | 'SYSTEM' | 'JOB' | 'ANONYMOUS';
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  warehouseId: string | null;
  outcome: 'ALLOWED' | 'DENIED' | 'ERROR';
  before: unknown;
  after: unknown;
  changedFields: string[] | null;
  correlationId: string | null;
  ip: string | null;
  at: string;
}

export interface AuditLogPageDto {
  items: AuditLogEntryDto[];
  page: { nextCursor: string | null; hasMore: boolean };
}

// ─── Permissions, screens and the hub ────────────────────────────────────────

/** docs/rbac.json codes the flow checks (mobile SYSTEM_SETTINGS_CODES). */
export const SYSTEM_SETTINGS_CODES = {
  config: 'system.config.manage',
  auditView: 'auditlog.view',
  auditExport: 'auditlog.export',
  integrationKeys: 'system.integration_key.manage',
  dbExport: 'system.db_export.raw',
} as const;

export type SystemSettingsScreen =
  | 'hub'
  | 'config'
  | 'audit_logs'
  | 'log_details'
  | 'filter_logs'
  | 'integration_keys'
  | 'add_integration'
  | 'integration_detail'
  | 'edit_integration'
  | 'emergency_export';

/** Where Back goes from each screen, as mobile wires it; 'exit' leaves the flow. */
export function backTarget(screen: SystemSettingsScreen): SystemSettingsScreen | 'exit' {
  switch (screen) {
    case 'hub':
      return 'exit';
    case 'log_details':
    case 'filter_logs':
      return 'audit_logs';
    case 'add_integration':
    case 'integration_detail':
      return 'integration_keys';
    case 'edit_integration':
      return 'integration_detail';
    default:
      return 'hub';
  }
}

export type HubRowId = 'config' | 'auditLog' | 'exportAuditLog' | 'integrationKeys' | 'emergencyExport';

export interface HubRowSpec {
  id: HubRowId;
  code: string;
  title: SaSettingsStringKey;
  subtitle: SaSettingsStringKey;
  /** Material Symbols name standing in for the mobile SVG icon. */
  icon: string;
}

export const HUB_ROWS: readonly HubRowSpec[] = [
  {
    id: 'config',
    code: SYSTEM_SETTINGS_CODES.config,
    title: 'saSettings.hub.config.title',
    subtitle: 'saSettings.hub.config.subtitle',
    icon: 'settings',
  },
  {
    id: 'auditLog',
    code: SYSTEM_SETTINGS_CODES.auditView,
    title: 'saSettings.hub.auditLog.title',
    subtitle: 'saSettings.hub.auditLog.subtitle',
    icon: 'history',
  },
  {
    id: 'exportAuditLog',
    code: SYSTEM_SETTINGS_CODES.auditExport,
    title: 'saSettings.hub.exportAuditLog.title',
    subtitle: 'saSettings.hub.exportAuditLog.subtitle',
    icon: 'ios_share',
  },
  {
    id: 'integrationKeys',
    code: SYSTEM_SETTINGS_CODES.integrationKeys,
    title: 'saSettings.hub.integrationKeys.title',
    subtitle: 'saSettings.hub.integrationKeys.subtitle',
    icon: 'hub',
  },
  {
    id: 'emergencyExport',
    code: SYSTEM_SETTINGS_CODES.dbExport,
    title: 'saSettings.hub.emergencyExport.title',
    subtitle: 'saSettings.hub.emergencyExport.subtitle',
    icon: 'database',
  },
];

export interface HubRowView extends HubRowSpec {
  /** False = drawn but disabled (mobile: no host callback for the row). */
  enabled: boolean;
}

/**
 * The rows the caller may see (mobile: drawn only with the row's code; the server checks again).
 * Export Audit Log runs a host download callback on mobile; this host has none, so it is disabled.
 */
export function hubRows(can: (code: string) => boolean): HubRowView[] {
  return HUB_ROWS.filter((row) => can(row.code)).map((row) => ({ ...row, enabled: row.id !== 'exportAuditLog' }));
}

// ─── Dates (mobile utils/datetime.ts: fixed IST offset, no Intl) ─────────────

const DAY_MS = 24 * 60 * 60 * 1000;
/** Asia/Kolkata is UTC+05:30 with no DST: the admin app's calendar day. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function istShifted(iso: string): Date | null {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms + IST_OFFSET_MS) : null;
}

/** "25 Sep 2026" in IST, or '' when `iso` is not a date. */
export function formatAdminDay(iso: string): string {
  const d = istShifted(iso);
  if (d === null) return '';
  const monthKey = `datetime.month.${d.getUTCMonth() + 1}`;
  return sst('datetime.day', {
    day: d.getUTCDate(),
    month: hasSettingsKey(monthKey) ? sst(monthKey) : '',
    year: d.getUTCFullYear(),
  });
}

/** "08:00 PM" in IST, or '' when `iso` is not a date. */
export function formatAdminTime(iso: string): string {
  const d = istShifted(iso);
  if (d === null) return '';
  const hour = d.getUTCHours();
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return sst('datetime.time', {
    hour: String(hour12).padStart(2, '0'),
    minute: String(d.getUTCMinutes()).padStart(2, '0'),
    period: hour < 12 ? sst('datetime.am') : sst('datetime.pm'),
  });
}

/** "10 Oct 2026, 11:24 AM" (IST), or the dash when `at` is not a date. */
export function auditTimestamp(at: string): string {
  const day = formatAdminDay(at);
  if (day === '') return DASH;
  return sst('saSettings.log.timestamp', { day, time: formatAdminTime(at) });
}

// ─── Audit log rows ──────────────────────────────────────────────────────────

export type AuditActionKind = 'create' | 'update' | 'generate' | 'export' | 'delete';

const KIND_PATTERNS: readonly [AuditActionKind, RegExp][] = [
  ['export', /export|download/],
  ['generate', /generate|key|token/],
  ['create', /create|add|register|submit|invite|onboard/],
  ['delete', /delete|remove|revoke|archive|deactivate/],
];

/** Mobile AUDIT_KIND_TONE, as the shared badge tone classes. */
export const AUDIT_KIND_TONE: Record<AuditActionKind, 'ok' | 'err' | 'warn'> = {
  create: 'ok',
  update: 'err',
  delete: 'err',
  generate: 'warn',
  export: 'ok',
};

/** Material Symbols name for each kind (mobile AuditKindIcon). */
export const AUDIT_KIND_ICON: Record<AuditActionKind, string> = {
  create: 'add',
  update: 'edit',
  delete: 'edit',
  generate: 'key',
  export: 'download',
};

/** The verb at the end of an action code ("payout.approve" -> "approve"). */
export function actionVerb(action: string): string {
  const parts = action.split('.');
  return (parts[parts.length - 1] ?? action).toLowerCase();
}

export function actionKind(action: string): AuditActionKind {
  const verb = actionVerb(action);
  for (const [kind, pattern] of KIND_PATTERNS) if (pattern.test(verb)) return kind;
  return 'update';
}

const KIND_LABEL: Record<AuditActionKind, SaSettingsStringKey> = {
  create: 'saSettings.actionKind.create',
  update: 'saSettings.actionKind.update',
  generate: 'saSettings.actionKind.generate',
  export: 'saSettings.actionKind.export',
  delete: 'saSettings.actionKind.delete',
};

/** "Create" for create-like verbs; any other verb is shown as the server sent it. */
export function actionTypeLabel(action: string): string {
  const verb = actionVerb(action);
  const kind = actionKind(action);
  if (kind !== 'update' || /update|edit|change|configure|set/.test(verb)) return sst(KIND_LABEL[kind]);
  return verb.length > 0 ? verb : DASH;
}

const SHORT_ID = 8;

export function shortId(id: string | null): string {
  return id === null || id.length === 0 ? DASH : id.slice(0, SHORT_ID).toUpperCase();
}

export function roleLabel(role: string | null): string {
  if (role === null || role.length === 0) return DASH;
  const key = `saSettings.role.${role}`;
  return hasSettingsKey(key) ? sst(key) : role;
}

export function performedBy(dto: AuditLogEntryDto): string {
  if (dto.actorType !== 'USER') {
    const key = `saSettings.actorType.${dto.actorType}`;
    return hasSettingsKey(key) ? sst(key) : dto.actorType;
  }
  return sst('saSettings.log.performedBy', { id: shortId(dto.actorId), role: roleLabel(dto.actorRole) });
}

const PERSON_ENTITY = /user|farmer|customer|admin|staff|account/i;

export function affectedUser(dto: AuditLogEntryDto): string {
  return PERSON_ENTITY.test(dto.entityType) && dto.entityId !== null ? shortId(dto.entityId) : DASH;
}

export interface AuditLogRow {
  id: string;
  dto: AuditLogEntryDto;
  title: string;
  subtitle: string;
  timestamp: string;
  kind: AuditActionKind;
  actionType: string;
  module: string;
  performedBy: string;
  affectedUser: string;
  ip: string;
  /** Not in `AuditLogEntry`: always the dash. */
  device: string;
}

export function toAuditLogRow(dto: AuditLogEntryDto): AuditLogRow {
  const entity = dto.entityType.length > 0 ? dto.entityType : DASH;
  return {
    id: dto.id,
    dto,
    title: dto.action.length > 0 ? dto.action : DASH,
    subtitle: dto.entityId === null ? entity : sst('saSettings.log.subtitle', { entity, id: shortId(dto.entityId) }),
    timestamp: auditTimestamp(dto.at),
    kind: actionKind(dto.action),
    actionType: actionTypeLabel(dto.action),
    module: entity,
    performedBy: performedBy(dto),
    affectedUser: affectedUser(dto),
    ip: dto.ip !== null && dto.ip.length > 0 ? dto.ip : DASH,
    device: DASH,
  };
}

// ─── Change details ──────────────────────────────────────────────────────────

export interface ChangeBullet {
  key: string;
  value: string;
}

/** A display cap on how many fields the card lists, not a business threshold. */
export const MAX_CHANGE_BULLETS = 12;
const MAX_VALUE_CHARS = 80;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function formatChangeValue(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'string') return value.length > 0 ? value : DASH;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const json = JSON.stringify(value);
  return json.length > MAX_VALUE_CHARS ? `${json.slice(0, MAX_VALUE_CHARS)}…` : json;
}

/**
 * One bullet per changed field: "before → after" when both images carry it and they differ, else
 * the after value. With nothing recorded there is one Summary bullet carrying the dash.
 */
export function changeBullets(dto: AuditLogEntryDto | null): ChangeBullet[] {
  const summary = [{ key: sst('saSettings.logDetails.summary'), value: DASH }];
  if (dto === null) return summary;
  const after = isRecord(dto.after) ? dto.after : null;
  const before = isRecord(dto.before) ? dto.before : null;
  const fields =
    dto.changedFields !== null && dto.changedFields.length > 0
      ? dto.changedFields
      : after !== null
        ? Object.keys(after)
        : [];
  const bullets = fields.slice(0, MAX_CHANGE_BULLETS).map((field) => {
    const next = formatChangeValue(after?.[field]);
    const hadBefore = before !== null && Object.prototype.hasOwnProperty.call(before, field);
    const prev = hadBefore ? formatChangeValue(before[field]) : null;
    return {
      key: field,
      value: prev !== null && prev !== next ? sst('saSettings.logDetails.fromTo', { before: prev, after: next }) : next,
    };
  });
  return bullets.length > 0 ? bullets : summary;
}

// ─── Filters ─────────────────────────────────────────────────────────────────

export type AuditDateRange = 'all' | 'today' | 'last7' | 'last30';
export const AUDIT_DATE_RANGES: readonly AuditDateRange[] = ['all', 'today', 'last7', 'last30'];

export const DATE_RANGE_LABEL: Record<AuditDateRange, SaSettingsStringKey> = {
  all: 'saSettings.filter.range.all',
  today: 'saSettings.filter.range.today',
  last7: 'saSettings.filter.range.last7',
  last30: 'saSettings.filter.range.last30',
};

/** What the filter screen edits. null = "all". */
export interface AuditFilterDraft {
  dateRange: AuditDateRange;
  action: string | null;
  entityType: string | null;
}

/** What the list query is keyed on: the draft plus the resolved bounds. */
export interface AppliedAuditFilters extends AuditFilterDraft {
  from: string | undefined;
  to: string | undefined;
}

export const DEFAULT_AUDIT_FILTER_DRAFT: AuditFilterDraft = { dateRange: 'all', action: null, entityType: null };
export const DEFAULT_APPLIED_AUDIT_FILTERS: AppliedAuditFilters = {
  ...DEFAULT_AUDIT_FILTER_DRAFT,
  from: undefined,
  to: undefined,
};

function istMidnight(now: Date): number {
  const local = now.getTime() + IST_OFFSET_MS;
  return local - (local % DAY_MS) - IST_OFFSET_MS;
}

/** Inclusive `from` for a range, resolved against `now` (IST days); `to` is left open. */
export function rangeFrom(range: AuditDateRange, now: Date): string | undefined {
  if (range === 'all') return undefined;
  const daysBack = range === 'today' ? 0 : range === 'last7' ? 6 : 29;
  return new Date(istMidnight(now) - daysBack * DAY_MS).toISOString();
}

export function applyAuditFilters(draft: AuditFilterDraft, now: Date): AppliedAuditFilters {
  return { ...draft, from: rangeFrom(draft.dateRange, now), to: undefined };
}

export function hasActiveAuditFilters(applied: AuditFilterDraft): boolean {
  return applied.dateRange !== 'all' || applied.action !== null || applied.entityType !== null;
}

/**
 * The query string of one GET /admin/audit-log page, exactly as mobile's useAuditLogList builds it:
 * from / to / action / entityType / cursor, each only when set. No `limit` (the server's default
 * 20) and no role filter (the API has none).
 */
export function auditLogQueryParams(filters: AppliedAuditFilters, cursor: string | undefined): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.from !== undefined) params['from'] = filters.from;
  if (filters.to !== undefined) params['to'] = filters.to;
  if (filters.action !== null) params['action'] = filters.action;
  if (filters.entityType !== null) params['entityType'] = filters.entityType;
  if (cursor !== undefined) params['cursor'] = cursor;
  return params;
}

/** Distinct, sorted, non-empty values (filter options from the loaded entries). */
export function distinctValues(values: readonly string[]): string[] {
  return [...new Set(values.filter((v) => v.length > 0))].sort();
}

export function toggleIn<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

// ─── Integration keys (no endpoint: shape only) ──────────────────────────────

export type IntegrationStatus = 'connected' | 'not_connected';
export type IntegrationKind = 'sms' | 'email' | 'payment' | 'gst' | 'cloud' | 'api';
export type IntegrationUse = 'otp' | 'alerts' | 'marketing' | 'payments' | 'dataSync';

export const INTEGRATION_USES: readonly IntegrationUse[] = ['otp', 'alerts', 'marketing', 'payments', 'dataSync'];
export const INTEGRATION_USE_LABEL: Record<IntegrationUse, SaSettingsStringKey> = {
  otp: 'saSettings.integration.use.otp',
  alerts: 'saSettings.integration.use.alerts',
  marketing: 'saSettings.integration.use.marketing',
  payments: 'saSettings.integration.use.payments',
  dataSync: 'saSettings.integration.use.dataSync',
};
/** The three uses the design's detail card lists. */
export const DETAIL_USES: readonly IntegrationUse[] = ['otp', 'alerts', 'marketing'];

export const INTEGRATION_TYPES: readonly IntegrationKind[] = ['sms', 'email', 'payment', 'gst', 'cloud', 'api'];
export const INTEGRATION_TYPE_LABEL: Record<IntegrationKind, SaSettingsStringKey> = {
  sms: 'saSettings.integration.type.sms',
  email: 'saSettings.integration.type.email',
  payment: 'saSettings.integration.type.payment',
  gst: 'saSettings.integration.type.gst',
  cloud: 'saSettings.integration.type.cloud',
  api: 'saSettings.integration.type.api',
};
export const INTEGRATION_TYPE_ICON: Record<IntegrationKind, string> = {
  sms: 'sms',
  email: 'mail',
  payment: 'payments',
  gst: 'receipt_long',
  cloud: 'cloud',
  api: 'api',
};

/** The shape a future integration-keys endpoint has to fill; every field may be unknown. */
export interface IntegrationKeyView {
  id: string;
  name: string;
  subtitle: string | null;
  icon: IntegrationKind;
  status: IntegrationStatus | null;
  provider: string | null;
  /** Already masked by the server; the app never holds a secret. */
  apiKeyMasked: string | null;
  senderId: string | null;
  apiEndpoint: string | null;
  webhookUrl: string | null;
  createdOn: string | null;
  lastUsed: string | null;
  allowedUses: readonly IntegrationUse[];
  maintenanceMode: boolean | null;
}

/** No integration-keys endpoint: the list is always empty until one exists. */
export const NO_INTEGRATIONS: readonly IntegrationKeyView[] = [];

// ─── Emergency export (system.db_export.raw: no route) ──────────────────────

export type EmergencyExportReason = 'audit' | 'migration' | 'recovery' | 'securityReview';
export type EmergencyExportOption = 'full' | 'dataOnly' | 'includeLogs' | 'compress';

export const EXPORT_REASONS: readonly EmergencyExportReason[] = ['audit', 'migration', 'recovery', 'securityReview'];
export const EXPORT_REASON_LABEL: Record<EmergencyExportReason, SaSettingsStringKey> = {
  audit: 'saSettings.export.reason.audit',
  migration: 'saSettings.export.reason.migration',
  recovery: 'saSettings.export.reason.recovery',
  securityReview: 'saSettings.export.reason.securityReview',
};
export const EXPORT_OPTIONS: readonly EmergencyExportOption[] = ['full', 'dataOnly', 'includeLogs', 'compress'];
export const EXPORT_OPTION_LABEL: Record<EmergencyExportOption, SaSettingsStringKey> = {
  full: 'saSettings.export.option.full',
  dataOnly: 'saSettings.export.option.dataOnly',
  includeLogs: 'saSettings.export.option.includeLogs',
  compress: 'saSettings.export.option.compress',
};
/** Input length cap the design draws ("0 / 250"); a form limit, not a business threshold. */
export const EXPORT_DETAILS_MAX = 250;
