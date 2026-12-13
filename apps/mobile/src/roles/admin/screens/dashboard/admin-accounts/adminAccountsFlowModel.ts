/**
 * Staff & Admin Accounts module: the decisions behind AdminAccountsFlow, the
 * directory (ManageAdminsScreen) and the account detail
 * (AdminDetailProfileScreen). Built on adminAccountsModel.ts, which owns the
 * BR-110 / BR-113 / BR-114 decisions themselves.
 *
 * Every gate is a docs/rbac.json code (the /auth/me list) or the GET /roles
 * data; no role name is compared to allow anything. Role CODES appear only in
 * ROLE_TYPE_BY_CODE, which maps the server's role code to the short badge key
 * the create/edit screen already uses.
 *
 * Deliberately absent (and pinned by tests/admin_accounts_flow.test.ts):
 *   - a password reset action: BR-112, admin accounts have no password set by
 *     an admin; the owner sets it through Forgot password on the sign-in
 *     screen, and there is no admin-initiated reset route;
 *   - a reactivate action: BR-110, there is no route to re-enable an account.
 *
 * No React and no react-native import, so it runs in plain Node.
 */
import type { Can } from '../../../permissions/can';
import type { TranslationKey } from '../../../i18n';
import { ADMIN_ID_PROOF_LAST4_PATTERN, type AdminAccountDetailDto, type AdminAccountListItemDto } from '../../../api/adminAccounts';
import type { ListAuditLogParams } from '../../../api/auditLog';
import { formatAdminDay } from '../../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { optionLabel } from '../../warehouse/staff-attendance/staffDetailsValidation';
import type { AdminAccountData, AdminRoleType } from '../CreateAdminAccountScreen';
import {
  ADMIN_ACCOUNT_CODES,
  canCreateAnyAdmin,
  canOpenAdminDirectory,
  disableDecision,
  editZonesAllowed,
  promotionActions,
  type RoleDefinitionLike,
} from './adminAccountsModel';

/** Every screen of the module, in the order the flow reaches them. */
export const ADMIN_ACCOUNTS_ROUTES = ['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests'] as const;
export type AdminAccountsRoute = (typeof ADMIN_ACCOUNTS_ROUTES)[number];
/** The routes a host may open the module at (edit needs a target, so it is reached from the detail). */
export type AdminAccountsEntry = Exclude<AdminAccountsRoute, 'edit'>;

/**
 * Whether `route` may be opened at all, from the code its API route needs:
 *   directory, detail  GET /admin/accounts[/{id}]   admin.staff.list_view | role.definition.view
 *   create             POST /admin/accounts         any admin.<role>.create (BR-28)
 *   edit               PUT /admin/accounts/{id}/zones admin.farmer_admin.assign_zones (BR-113)
 *   matrix             GET /roles                   role.definition.view (BR-109)
 *   activity           GET /admin/audit-log         auditlog.view (BR-35)
 *   requests           GET /admin/promotions        admin.promotion.view (BR-114)
 */
export function canOpenAdminAccountsRoute(route: AdminAccountsRoute, can: Can): boolean {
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

/** docs/openapi.yaml admin role code -> the badge key CreateAdminAccountScreen uses. */
const ROLE_TYPE_BY_CODE: Readonly<Record<string, AdminRoleType>> = {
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
    mobile: ADMIN_NO_VALUE,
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

/** The detail DTO, mapped the same way (for the edit screen). */
export function detailToAdminAccountData(dto: AdminAccountDetailDto): AdminAccountData | null {
  return toData(dto);
}

export interface AccountDetailRow {
  labelKey: TranslationKey;
  value: string;
}

/**
 * BR-297: the masked ID number shown for a stored last-4 tail, e.g.
 * XXXXXXXX1234. The server keeps only the last 4 characters, so the mask
 * stands for characters nobody holds. Null for a missing or malformed tail.
 */
export const ID_NUMBER_MASK = 'XXXXXXXX';

export function maskedIdNumber(last4: string | null | undefined): string | null {
  if (last4 === null || last4 === undefined || !ADMIN_ID_PROOF_LAST4_PATTERN.test(last4)) return null;
  return `${ID_NUMBER_MASK}${last4}`;
}

/**
 * BR-297: the login details of GET /admin/accounts/{id} as read-only rows
 * (alternate mobile, ID proof type, masked ID number, emergency number), each
 * skipped when the server has none. The login email keeps its own row on the
 * screen. Only the ID number's last 4 characters are ever returned.
 */
export function accountLoginDetailRows(dto: AdminAccountDetailDto): AccountDetailRow[] {
  const rows: AccountDetailRow[] = [];
  const add = (labelKey: TranslationKey, value: string | null | undefined) => {
    if (value !== null && value !== undefined && value.trim() !== '') rows.push({ labelKey, value });
  };
  add('adminAccounts.detail.altMobile', dto.altMobile);
  const idType = dto.idProofType;
  add('adminAccounts.detail.idProofType', idType === null || idType === undefined ? null : optionLabel('idProofType', idType));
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

/**
 * The actions a directory row or the detail screen offers on `target`. No
 * password reset (BR-112) and no reactivate (BR-110): neither route exists.
 * `me` / `roles` still loading fails closed for Disable.
 */
export function accountActions(input: {
  can: Can;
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
  return {
    view: true,
    edit: editZonesAllowed(can, { roles: roleCodes }),
    disable: decision.allowed,
  };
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

/**
 * The pending promotion count to draw (BR-114). The list has no total, so the
 * loaded count is shown only when it is the whole list; otherwise no number.
 */
export function pendingRequestsBadge(loadedCount: number, hasMore: boolean): string | null {
  return hasMore ? null : String(loadedCount);
}

const STATUS_LABEL_KEY: Record<NonNullable<AdminAccountData['status']>, TranslationKey> = {
  ACTIVE: 'adminAccounts.status.ACTIVE',
  PENDING: 'adminAccounts.status.PENDING',
  DISABLED: 'adminAccounts.status.DISABLED',
};

export function statusLabelKey(status: NonNullable<AdminAccountData['status']>): TranslationKey {
  return STATUS_LABEL_KEY[status];
}

/** docs/openapi.yaml DisableAdminAccountRequest.reason: optional, 1-500 chars (an API limit). */
export const DISABLE_REASON_MAX = 500;

export function normalizeDisableReason(raw: string): { ok: true; reason: string | undefined } | { ok: false } {
  const reason = raw.trim();
  if (reason === '') return { ok: true, reason: undefined };
  if (reason.length > DISABLE_REASON_MAX) return { ok: false };
  return { ok: true, reason };
}

/** How many modules the detail screen names before linking to the full matrix. */
const SUMMARY_MODULES = 3;

/**
 * BR-109: the target's grants exactly as GET /roles reports them for its role
 * codes: distinct permission count and the modules holding the most grants.
 */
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
export function activityGate(can: Can): { available: boolean } {
  return { available: can(ADMIN_ACCOUNT_CODES.auditView) };
}

/** Transport page size (the server maximum), not a business threshold. */
const AUDIT_PAGE_SIZE = 100;

/** The audit-log query, filtered to one actor when the detail screen opened it for that admin. */
export function auditLogParams(adminId: string | undefined): ListAuditLogParams {
  return adminId === undefined ? { limit: AUDIT_PAGE_SIZE } : { limit: AUDIT_PAGE_SIZE, actorId: adminId };
}

/** The server's names for `roleCodes` (GET /roles), the code itself where a definition is not loaded. */
export function roleNamesOf(roleCodes: readonly string[], roles: readonly RoleDefinitionLike[]): string {
  return roleCodes.map((code) => roles.find((r) => r.code === code)?.name ?? code).join(', ');
}

/**
 * A detail date (createdAt, disabledAt) as the admin screens show dates: the IST
 * day from utils/datetime with the catalogue's month names. Missing or not a
 * date is the dash, never the raw server string.
 */
export function accountDateText(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return ADMIN_NO_VALUE;
  const day = formatAdminDay(iso);
  return day === '' ? ADMIN_NO_VALUE : day;
}
