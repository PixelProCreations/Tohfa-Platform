/**
 * Admin Accounts module: the decisions behind the host (mobile AdminAccountsFlow), the directory
 * (ManageAdminsScreen) and the account detail (AdminDetailProfileScreen). Ported verbatim from
 * origin/Dev apps/mobile/src/roles/admin/screens/dashboard/admin-accounts/adminAccountsFlowModel.ts;
 * the web-only part (the URL stands in for mobile's stack) is at the end. No Angular:
 * test/admin-accounts-flow.test.ts runs it in plain Node.
 *
 * Deliberately absent, as on mobile: a password reset action (BR-112: the owner sets it through
 * Forgot password; there is no admin-initiated reset route) and a re-enable action (BR-110: no
 * route exists).
 */
import { formatAdminDay } from '../approvals/approvals.logic';
import {
  ADMIN_ID_PROOF_LAST4_PATTERN,
  type AdminAccountDetailDto,
  type AdminAccountListItemDto,
  type AdminAccountStatus,
  type ListAuditLogParams,
} from './admin-accounts.api';
import {
  ADMIN_ACCOUNT_CODES,
  canCreateAnyAdmin,
  canOpenAdminDirectory,
  disableDecision,
  editZonesAllowed,
  promotionActions,
  type CreateRoleKey,
  type PermissionCheck,
  type RoleDefinitionLike,
} from './admin-accounts.logic';
import { AA_STRINGS, type AaKey } from './admin-accounts.strings';

/** What a value shows when the server has none (mobile ADMIN_NO_VALUE). */
export const NO_VALUE = '—';

/** Every view of the module, in the order the flow reaches them. */
export const ADMIN_ACCOUNTS_ROUTES = ['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests'] as const;
export type AdminAccountsRoute = (typeof ADMIN_ACCOUNTS_ROUTES)[number];

/**
 * Whether `route` may be opened at all, from the code its API route needs:
 *   directory, detail  GET /admin/accounts[/{id}]     admin.staff.list_view | role.definition.view
 *   create             POST /admin/accounts           any admin.<role>.create (BR-28)
 *   edit               PUT /admin/accounts/{id}/zones admin.farmer_admin.assign_zones (BR-113)
 *   matrix             GET /roles                     role.definition.view (BR-109)
 *   activity           GET /admin/audit-log           auditlog.view (BR-35)
 *   requests           GET /admin/promotions          admin.promotion.view (BR-114)
 */
export function canOpenAdminAccountsRoute(route: AdminAccountsRoute, can: PermissionCheck): boolean {
  switch (route) {
    case 'directory':
    case 'detail':
      return canOpenAdminDirectory(can);
    case 'create':
      return canCreateAnyAdmin(can);
    case 'edit':
      return can(ADMIN_ACCOUNT_CODES.assignZones);
    case 'matrix':
      return can(ADMIN_ACCOUNT_CODES.roleView);
    case 'activity':
      return can(ADMIN_ACCOUNT_CODES.auditView);
    case 'requests':
      return promotionActions(can).view;
  }
}

/** Mobile CreateAdminAccountScreen `AdminAccountData`. */
export interface AdminAccountData {
  id?: string | undefined;
  fullName: string;
  mobile: string;
  role: CreateRoleKey;
  warehouse?: string | undefined;
  status?: AdminAccountStatus | undefined;
  roleCodes?: string[] | undefined;
  zoneIds?: string[] | undefined;
}

/** docs/openapi.yaml admin role code -> the badge key the create/edit view uses. */
const ROLE_TYPE_BY_CODE: Readonly<Record<string, CreateRoleKey>> = {
  SUPER_ADMIN: 'SA',
  TOHFA_ADMIN: 'TA',
  FARMER_ADMIN: 'FA',
  MAIN_WH_ADMIN: 'MW',
  SUB_WH_ADMIN: 'SW',
};

function toData(dto: Pick<AdminAccountListItemDto, 'id' | 'fullName' | 'roleCode' | 'roles' | 'status' | 'zones'>): AdminAccountData | null {
  const role = ROLE_TYPE_BY_CODE[dto.roleCode];
  if (role === undefined) return null;
  const zoneNames = dto.zones.map((zone) => zone.name).join(', ');
  return {
    id: dto.id,
    fullName: dto.fullName,
    // The API never sends an admin's mobile; nothing is invented in its place.
    mobile: NO_VALUE,
    role,
    warehouse: zoneNames === '' ? undefined : zoneNames,
    status: dto.status,
    roleCodes: [...dto.roles],
    zoneIds: dto.zones.map((zone) => zone.id),
  };
}

/** One directory row. A role code the module has no badge for is skipped rather than mislabelled. */
export function toAdminAccountData(dto: AdminAccountListItemDto): AdminAccountData | null {
  return toData(dto);
}

/** The detail DTO, mapped the same way (for the edit view). */
export function detailToAdminAccountData(dto: AdminAccountDetailDto): AdminAccountData | null {
  return toData(dto);
}

export interface AccountDetailRow {
  labelKey: AaKey;
  value: string;
}

/** BR-297: the mask in front of the stored last-4 tail, e.g. XXXXXXXX1234. */
export const ID_NUMBER_MASK = 'XXXXXXXX';

export function maskedIdNumber(last4: string | null | undefined): string | null {
  if (last4 === null || last4 === undefined || !ADMIN_ID_PROOF_LAST4_PATTERN.test(last4)) return null;
  return `${ID_NUMBER_MASK}${last4}`;
}

/** Mobile optionLabel('idProofType', value): the label, or an unknown value as is. */
function idProofTypeLabel(value: string): string {
  const key = `staffAccountCreate.idProofType.${value}`;
  return key in AA_STRINGS ? AA_STRINGS[key as AaKey] : value;
}

/**
 * BR-297: the login details of GET /admin/accounts/{id} as read-only rows, each skipped when the
 * server has none. Only the ID number's last 4 characters are ever returned.
 */
export function accountLoginDetailRows(dto: AdminAccountDetailDto): AccountDetailRow[] {
  const rows: AccountDetailRow[] = [];
  const add = (labelKey: AaKey, value: string | null | undefined) => {
    if (value !== null && value !== undefined && value.trim() !== '') rows.push({ labelKey, value });
  };
  add('adminAccounts.detail.altMobile', dto.altMobile);
  const idType = dto.idProofType;
  add('adminAccounts.detail.idProofType', idType === null || idType === undefined ? null : idProofTypeLabel(idType));
  add('adminAccounts.detail.idProofNumber', maskedIdNumber(dto.idProofNumberLast4));
  add('adminAccounts.detail.emergencyPhone', dto.emergencyContactPhone);
  return rows;
}

export interface ActorLike {
  id: string;
  roles: readonly string[];
}

export interface AccountActions {
  view: boolean;
  /** BR-113: the only edit route is a Farmer Admin's zones. */
  edit: boolean;
  /** BR-110, via disableDecision. */
  disable: boolean;
}

/** The actions a row or the detail offers on `target`. `me` / `roles` still loading fails closed. */
export function accountActions(input: {
  can: PermissionCheck;
  me: ActorLike | undefined;
  roles: readonly RoleDefinitionLike[];
  target: AdminAccountData;
}): AccountActions {
  const { can, me, roles, target } = input;
  const roleCodes = target.roleCodes ?? [];
  if (target.id === undefined) return { view: true, edit: false, disable: false };
  const decision = disableDecision({
    can,
    actorUserId: me?.id,
    actorRoles: me?.roles ?? [],
    roles,
    target: { id: target.id, roles: roleCodes, status: target.status ?? 'ACTIVE' },
  });
  return { view: true, edit: editZonesAllowed(can, { roles: roleCodes }), disable: decision.allowed };
}

export interface RoleFilterOption {
  code: string;
  /** The server's role name (GET /roles), never a client literal. */
  label: string;
}

/** Role filter chips: the admin roles GET /roles defines, in its level order. */
export function roleFilterOptions(roles: readonly RoleDefinitionLike[]): RoleFilterOption[] {
  return [...roles]
    .filter((r) => ROLE_TYPE_BY_CODE[r.code] !== undefined)
    .sort((a, b) => a.level - b.level)
    .map((r) => ({ code: r.code, label: r.name }));
}

/** BR-114: the list has no total, so the loaded count is shown only when it is the whole list. */
export function pendingRequestsBadge(loadedCount: number, hasMore: boolean): string | null {
  return hasMore ? null : String(loadedCount);
}

const STATUS_LABEL_KEY: Record<AdminAccountStatus, AaKey> = {
  ACTIVE: 'adminAccounts.status.ACTIVE',
  PENDING: 'adminAccounts.status.PENDING',
  DISABLED: 'adminAccounts.status.DISABLED',
};

export function statusLabelKey(status: AdminAccountStatus): AaKey {
  return STATUS_LABEL_KEY[status];
}

/** The settings-shared badge class for a status (web only; colours come from the tokens). */
export function statusBadgeClass(status: AdminAccountStatus): string {
  return status === 'ACTIVE' ? 'badge-ok' : status === 'PENDING' ? 'badge-warn' : 'badge-err';
}

/** docs/openapi.yaml DisableAdminAccountRequest.reason: optional, 1-500 chars (an API limit). */
export const DISABLE_REASON_MAX = 500;

export function normalizeDisableReason(raw: string): { ok: true; reason: string | undefined } | { ok: false } {
  const reason = raw.trim();
  if (reason === '') return { ok: true, reason: undefined };
  if (reason.length > DISABLE_REASON_MAX) return { ok: false };
  return { ok: true, reason };
}

/** How many modules the detail names before linking to the full matrix. */
const SUMMARY_MODULES = 3;

/** BR-109: the target's grants exactly as GET /roles reports them for its role codes. */
export function permissionSummary(roleCodes: readonly string[], roles: readonly RoleDefinitionLike[]): { count: number; modules: string[] } {
  const codes = new Map<string, string>();
  for (const code of roleCodes) {
    const def = roles.find((r) => r.code === code);
    for (const g of def?.permissions ?? []) codes.set(g.code, g.module);
  }
  const perModule = new Map<string, number>();
  for (const module of codes.values()) perModule.set(module, (perModule.get(module) ?? 0) + 1);
  const modules = [...perModule.entries()]
    .sort((a, b) => (b[1] === a[1] ? a[0].localeCompare(b[0]) : b[1] - a[1]))
    .slice(0, SUMMARY_MODULES)
    .map(([module]) => module);
  return { count: codes.size, modules };
}

/** Security Logs: GET /admin/audit-log needs auditlog.view; without it nothing is requested. */
export function activityGate(can: PermissionCheck): { available: boolean } {
  return { available: can(ADMIN_ACCOUNT_CODES.auditView) };
}

/** Transport page size (the server maximum), not a business threshold. */
const AUDIT_PAGE_SIZE = 100;

/** The audit-log query, filtered to one actor when the detail opened it for that admin. */
export function auditLogParams(adminId: string | undefined): ListAuditLogParams {
  return adminId === undefined ? { limit: AUDIT_PAGE_SIZE } : { limit: AUDIT_PAGE_SIZE, actorId: adminId };
}

/** The server's names for `roleCodes` (GET /roles), the code itself where a definition is not loaded. */
export function roleNamesOf(roleCodes: readonly string[], roles: readonly RoleDefinitionLike[]): string {
  return roleCodes.map((code) => roles.find((r) => r.code === code)?.name ?? code).join(', ');
}

/** A detail date as the IST day; missing or not a date is the dash, never the raw server string. */
export function accountDateText(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return NO_VALUE;
  const day = formatAdminDay(iso);
  return day === '' ? NO_VALUE : day;
}

// ─── Web host: the URL stands in for mobile's stack ─────────────────────────

/** `/admin-accounts?view=…`; a missing or unknown view is the directory (mobile initialScreen). */
export function parseAdminAccountsView(raw: string | null | undefined): AdminAccountsRoute {
  return (ADMIN_ACCOUNTS_ROUTES as readonly string[]).includes(raw ?? '') ? (raw as AdminAccountsRoute) : 'directory';
}

/** Mobile pushes the account object; the web carries its id and re-reads GET /admin/accounts/{id}. */
export function viewNeedsId(view: AdminAccountsRoute): boolean {
  return view === 'detail' || view === 'edit';
}

export interface AdminAccountsParams {
  /** detail / edit: the account id. */
  id?: string | undefined;
  /** activity: filter to one admin (actorId). */
  adminId?: string | undefined;
}

/** The query params of a navigation. Every key is written so a stale one is cleared. */
export function adminAccountsQueryParams(view: AdminAccountsRoute, params: AdminAccountsParams = {}): Record<string, string | null> {
  const clean = (v: string | undefined) => (v !== undefined && v.trim() !== '' ? v : null);
  return { view: view === 'directory' ? null : view, id: clean(params.id), adminId: clean(params.adminId) };
}

/** Mobile toDirectory: after a create or a zone edit, the directory; null leaves the module. */
export function afterWriteView(can: PermissionCheck): AdminAccountsRoute | null {
  return canOpenAdminAccountsRoute('directory', can) ? 'directory' : null;
}
