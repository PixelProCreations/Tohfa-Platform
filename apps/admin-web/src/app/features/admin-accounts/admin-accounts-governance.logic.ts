/**
 * Pure decisions behind the governance views: the Role Permissions Matrix (GET /roles, BR-109),
 * Admin Promotion Requests (/admin/promotions, BR-114 / BR-117) and Security Logs
 * (GET /admin/audit-log, BR-35). Ported verbatim from origin/Dev
 * apps/mobile/src/roles/admin/screens/dashboard/admin-accounts/governanceModel.ts and the row
 * mapping of AdminActivityLogsScreen.tsx. No Angular: test/admin-accounts-governance.test.ts.
 */
import { errorMessage } from '../customers/customers.logic';
import type { AuditLogEntryDto, PromotionRequestDto } from './admin-accounts.api';
import { NO_VALUE } from './admin-accounts-flow.logic';
import {
  ADMIN_ACCOUNT_CODES,
  canOpenAdminDirectory,
  promotionActions,
  type MatrixCell,
  type MatrixRow,
  type PermissionCheck,
  type RoleDefinitionLike,
} from './admin-accounts.logic';
import { AA_STRINGS, type AaKey } from './admin-accounts.strings';

// ─── Permissions matrix (BR-109) ─────────────────────────────────────────────

export type Gate = { available: boolean };

/** GET /roles needs role.definition.view; without it nothing is requested. */
export function matrixGate(can: PermissionCheck): Gate {
  return { available: can(ADMIN_ACCOUNT_CODES.roleView) };
}

const SCOPE_LABEL_KEYS = {
  all: 'adminGovernance.matrix.scope.all',
  own: 'adminGovernance.matrix.scope.own',
  view: 'adminGovernance.matrix.scope.view',
  conditional: 'adminGovernance.matrix.scope.conditional',
} as const satisfies Record<MatrixCell['scope'], AaKey>;

/** The label key of one cell; null is a role that does not hold the code. */
export function scopeLabelKey(cell: MatrixCell | null): AaKey {
  return cell === null ? 'adminGovernance.matrix.scope.none' : SCOPE_LABEL_KEYS[cell.scope];
}

/** Client-side search over what the view already loaded: code, description or module. */
export function filterMatrixRows(rows: readonly MatrixRow[], query: string): MatrixRow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter((r) => r.code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || r.module.toLowerCase().includes(q));
}

export interface MatrixGroup {
  module: string;
  rows: MatrixRow[];
}

/** Consecutive rows of one module become one group (permissionMatrix already sorts by module). */
export function groupRowsByModule(rows: readonly MatrixRow[]): MatrixGroup[] {
  const groups: MatrixGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.module === row.module) last.rows.push(row);
    else groups.push({ module: row.module, rows: [row] });
  }
  return groups;
}

/** The roles to draw a column for, in server order; null = every role; an emptied selection falls back to all. */
export function visibleRoleCodes(allCodes: readonly string[], selected: readonly string[] | null): string[] {
  if (selected === null) return [...allCodes];
  const kept = allCodes.filter((c) => selected.includes(c));
  return kept.length === 0 ? [...allCodes] : kept;
}

/** Toggle one role in or out of the comparison; the last remaining role cannot be removed. */
export function toggleRoleSelection(selected: readonly string[] | null, code: string, allCodes: readonly string[]): string[] {
  const current = visibleRoleCodes(allCodes, selected);
  if (current.includes(code)) {
    return current.length === 1 ? current : current.filter((c) => c !== code);
  }
  return allCodes.filter((c) => c === code || current.includes(c));
}

// ─── Promotion requests (BR-114 / BR-117) ────────────────────────────────────

/** GET /admin/promotions needs admin.promotion.view; without it nothing is requested. */
export function requestsGate(can: PermissionCheck): Gate {
  return { available: promotionActions(can).view };
}

/** Approve and Reject are separate codes and drawn separately. */
export function requestDecisionButtons(can: PermissionCheck): { approve: boolean; reject: boolean } {
  const actions = promotionActions(can);
  return { approve: actions.approve, reject: actions.reject };
}

/** The target's name is GET /admin/accounts/{id}; without either code a dash, never a 403. */
export function targetLookupEnabled(can: PermissionCheck): boolean {
  return canOpenAdminDirectory(can);
}

/** The server's role name, or the role code when the definitions are not loaded. */
export function roleLabel(code: string, roles: readonly RoleDefinitionLike[]): string {
  return roles.find((r) => r.code === code)?.name ?? code;
}

const SHORT_ID_LENGTH = 8;

/** The first block of a UUID, enough to tell two requesters apart on a card. */
export function shortId(id: string): string {
  return id.slice(0, SHORT_ID_LENGTH);
}

export interface PromotionCardModel {
  id: string;
  targetName: string;
  fromRoleLabel: string;
  toRoleLabel: string;
  reason: string | null;
  /** ISO instant; the view formats it in IST. */
  requestedAt: string;
  requestedByShort: string;
}

export function promotionCardModel(dto: PromotionRequestDto, roles: readonly RoleDefinitionLike[], targetName: string | undefined): PromotionCardModel {
  return {
    id: dto.id,
    targetName: targetName ?? NO_VALUE,
    fromRoleLabel: roleLabel(dto.fromRole, roles),
    toRoleLabel: roleLabel(dto.toRole, roles),
    reason: dto.reason,
    requestedAt: dto.createdAt,
    requestedByShort: shortId(dto.requestedBy),
  };
}

/** docs/openapi.yaml ApprovePromotionRequest / RejectPromotionRequest `note.maxLength`. */
export const DECISION_NOTE_MAX = 500;

/** A blank note is not sent; one past the contract's limit is refused before the request. */
export function normalizeDecisionNote(raw: string): { ok: true; note: string | undefined } | { ok: false } {
  const note = raw.trim();
  if (note === '') return { ok: true, note: undefined };
  if (note.length > DECISION_NOTE_MAX) return { ok: false };
  return { ok: true, note };
}

function problemCode(err: unknown): string | undefined {
  const code = (err as { problem?: { code?: unknown } } | null)?.problem?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * BR-114 rules 2-4 (mobile decisionErrorKey): a decided request is 409 INVALID_STATE_TRANSITION, a
 * stale one 409 CONFLICT, own account / missing grant 403. Anything else: the shared error text.
 */
export function decisionErrorMessage(err: unknown): string {
  switch (problemCode(err)) {
    case 'INVALID_STATE_TRANSITION':
      return AA_STRINGS['adminGovernance.requests.error.alreadyDecided'];
    case 'CONFLICT':
      return AA_STRINGS['adminGovernance.requests.error.stale'];
    case 'FORBIDDEN':
      return AA_STRINGS['adminGovernance.requests.error.forbidden'];
    case 'NOT_FOUND':
      return AA_STRINGS['adminGovernance.requests.error.notFound'];
    default:
      return errorMessage(err);
  }
}

/** A 409 on create is a taken mobile / full warehouse, on disable the last Super Admin: say which. */
export function conflictAwareMessage(err: unknown, conflictKey: AaKey): string {
  return problemCode(err) === 'CONFLICT' ? AA_STRINGS[conflictKey] : errorMessage(err);
}

// ─── Security Logs rows (AdminActivityLogsScreen) ───────────────────────────

export const ACTIVITY_CATEGORIES = ['ALL', 'SALES', 'LISTING', 'CUSTOMER', 'PRODUCE', 'PAYOUT', 'KYC', 'CONFIG', 'WAREHOUSE', 'AUTH'] as const;
export type ActivityFilter = (typeof ACTIVITY_CATEGORIES)[number];
export type ActivityCategory = Exclude<ActivityFilter, 'ALL'>;

export interface AdminActivityEntry {
  id: string;
  adminName: string;
  adminRole: string;
  actionTitle: string;
  /** ISO instant; the view formats it. */
  at: string;
  ipAddress: string;
  category: ActivityCategory;
  details: string;
}

/** The audit log has no category column; derived from the entity type and action, as on mobile. */
function categoryFor(entry: AuditLogEntryDto): ActivityCategory {
  const key = `${entry.entityType} ${entry.action}`.toLowerCase();
  if (/order|sale|cart|invoice|billing/.test(key)) return 'SALES';
  if (/listing|counter.?offer|pricing|fair.?price|retail.?price/.test(key)) return 'LISTING';
  if (/customer/.test(key)) return 'CUSTOMER';
  if (/crop|pest|treatment|diary|harvest/.test(key)) return 'PRODUCE';
  if (/payout|wallet|settlement|payment|finance/.test(key)) return 'PAYOUT';
  if (/farmer|certification|kyc|application/.test(key)) return 'KYC';
  if (/warehouse|stock|inventory|dispatch|grn|goods/.test(key)) return 'WAREHOUSE';
  if (/auth|login|user|oauth|role|session|otp/.test(key)) return 'AUTH';
  return 'CONFIG';
}

function humanize(code: string): string {
  const text = code.replace(/[._-]+/g, ' ').trim();
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : code;
}

/** AuditLogEntryDto -> the card's view model (mobile toActivityEntry). */
export function toActivityEntry(entry: AuditLogEntryDto): AdminActivityEntry {
  const target = entry.entityId ? `${entry.entityType} ${entry.entityId}` : entry.entityType;
  const changed = entry.changedFields && entry.changedFields.length > 0 ? ` Changed: ${entry.changedFields.join(', ')}.` : '';
  const outcome = entry.outcome === 'ALLOWED' ? '' : ` (${entry.outcome})`;
  // The API returns the actor id, not a display name: a short id for people, the kind otherwise.
  const adminName = entry.actorType === 'USER' && entry.actorId ? entry.actorId.slice(0, 8) : humanize(entry.actorType.toLowerCase());
  return {
    id: entry.id,
    adminName,
    adminRole: entry.actorRole ?? entry.actorType,
    actionTitle: `${humanize(entry.action)}${outcome}`,
    at: entry.at,
    ipAddress: entry.ip ?? NO_VALUE,
    category: categoryFor(entry),
    details: `${target}.${changed}`,
  };
}

export function filterActivity(rows: readonly AdminActivityEntry[], filter: ActivityFilter): AdminActivityEntry[] {
  return rows.filter((r) => filter === 'ALL' || r.category === filter);
}

/** The settings-shared badge class per category (mobile draws one tint per category). */
export function categoryBadgeClass(category: ActivityCategory): string {
  switch (category) {
    case 'SALES':
    case 'WAREHOUSE':
      return 'badge-info';
    case 'LISTING':
    case 'KYC':
    case 'PRODUCE':
      return 'badge-ok';
    case 'PAYOUT':
    case 'CONFIG':
      return 'badge-warn';
    case 'AUTH':
      return 'badge-err';
    default:
      return 'badge-muted';
  }
}
