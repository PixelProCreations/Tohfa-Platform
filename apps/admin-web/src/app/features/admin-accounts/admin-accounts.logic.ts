/**
 * Admin Accounts: the pure decisions behind every action the directory, detail, create/edit,
 * matrix and requests views offer. Ported verbatim from the Super Admin mobile models (origin/Dev:
 * apps/mobile/src/roles/admin/screens/dashboard/admin-accounts/adminAccountsModel.ts and
 * createAdminModel.ts). No Angular: test/admin-accounts-model.test.ts runs it in plain Node.
 *
 * Everything is decided from docs/rbac.json DATA as the server reports it: `can(code)` (the web
 * RbacService) and GET /roles (each role's level and grants WITH scope and predicate, BR-109).
 * No role name is compared to grant or refuse anything. This only decides what is worth
 * RENDERING; the server enforces every one of these again (root CLAUDE.md 2.1).
 */
import {
  toE164,
  type AdminAccountRole,
  type CreateAdminAccountBody,
  type CreateSubAdminBody,
} from './admin-accounts.api';

export type PermissionCheck = (code: string) => boolean;

/** The docs/rbac.json codes of the routes this module calls. */
export const ADMIN_ACCOUNT_CODES = {
  /** GET /admin/accounts[/{id}] is any-of these two. */
  list: 'admin.staff.list_view',
  roleView: 'role.definition.view',
  /** POST /admin/accounts/{id}/disable (BR-110). */
  disable: 'admin.account.disable',
  /** PUT /admin/accounts/{id}/zones (BR-113). */
  assignZones: 'admin.farmer_admin.assign_zones',
  /** GET /admin/zones (the zone picker). */
  zoneView: 'zone.view',
  /** GET /admin/audit-log (Security Logs). */
  auditView: 'auditlog.view',
  /** /admin/promotions (BR-114, BR-117). */
  promotionView: 'admin.promotion.view',
  promotionApprove: 'admin.promotion.approve',
  promotionReject: 'admin.promotion.reject',
  /** GET /warehouses (the Sub Warehouse picker). */
  warehouseList: 'warehouse.all.view',
} as const;

/** POST /admin/accounts (BR-28, BR-112) and POST /admin/sub-warehouse-admins (BR-81). */
export const ADMIN_CREATE_CODES = [
  'admin.super_admin.create',
  'admin.tohfa_admin.create',
  'admin.farmer_admin.create',
  'admin.main_wh_admin.create',
  'admin.sub_wh_admin.create',
] as const;

/**
 * BR-110: there is no route that re-enables an admin account. Kept as a named fact so the views
 * draw an honest note instead of a button.
 */
export const ADMIN_REACTIVATION_ROUTE_EXISTS = false;

/** The subset of GET /roles' RoleDefinition this module reads. */
export interface RoleGrantLike {
  code: string;
  module: string;
  description: string;
  scope: 'all' | 'own' | 'view' | 'conditional';
  predicate: string | null;
}

export interface RoleDefinitionLike {
  code: string;
  name: string;
  /** 1 is the highest authority. */
  level: number;
  permissions: readonly RoleGrantLike[];
}

export interface AccountTarget {
  id: string;
  roles: readonly string[];
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
}

export function canOpenAdminDirectory(can: PermissionCheck): boolean {
  return can(ADMIN_ACCOUNT_CODES.list) || can(ADMIN_ACCOUNT_CODES.roleView);
}

export function canCreateAnyAdmin(can: PermissionCheck): boolean {
  return ADMIN_CREATE_CODES.some((code) => can(code));
}

/** The highest-authority (lowest level) role among `roleCodes` that the server defines. */
export function actorRoleOf(roleCodes: readonly string[], roles: readonly RoleDefinitionLike[]): RoleDefinitionLike | undefined {
  let best: RoleDefinitionLike | undefined;
  for (const code of roleCodes) {
    const def = roles.find((r) => r.code === code);
    if (def !== undefined && (best === undefined || def.level < best.level)) best = def;
  }
  return best;
}

/** The highest authority level an account holds, as the server compares it (BR-110 rule 3). */
export function roleLevelOf(roleCodes: readonly string[], roles: readonly RoleDefinitionLike[]): number | undefined {
  return actorRoleOf(roleCodes, roles)?.level;
}

export type DisableDecision = { allowed: true } | { allowed: false; reason: 'noGrant' | 'self' | 'alreadyDisabled' | 'notLower' | 'unknown' };

export interface DisableDecisionInput {
  can: PermissionCheck;
  actorUserId: string | undefined;
  actorRoles: readonly string[];
  roles: readonly RoleDefinitionLike[];
  target: AccountTarget;
}

/**
 * BR-110: whether to offer Disable on `target`. Mirrors the server's checks in its order: grant,
 * never self, already disabled, then the grant's scope: `all` may disable anyone; `conditional`
 * under LOWER_ROLES_ONLY only a target whose highest role level is numerically greater. Anything
 * the client cannot evaluate fails closed. The last-Super-Admin 409 is left to the server.
 */
export function disableDecision({ can, actorUserId, actorRoles, roles, target }: DisableDecisionInput): DisableDecision {
  if (!can(ADMIN_ACCOUNT_CODES.disable)) return { allowed: false, reason: 'noGrant' };
  if (actorUserId === undefined) return { allowed: false, reason: 'unknown' };
  if (target.id === actorUserId) return { allowed: false, reason: 'self' };
  if (target.status === 'DISABLED') return { allowed: false, reason: 'alreadyDisabled' };
  const actor = actorRoleOf(actorRoles, roles);
  const grantRow = actor?.permissions.find((p) => p.code === ADMIN_ACCOUNT_CODES.disable);
  if (actor === undefined || grantRow === undefined) return { allowed: false, reason: 'unknown' };
  if (grantRow.scope === 'all') return { allowed: true };
  if (grantRow.scope === 'conditional' && grantRow.predicate === 'LOWER_ROLES_ONLY') {
    const targetLevel = roleLevelOf(target.roles, roles);
    if (targetLevel === undefined) return { allowed: false, reason: 'unknown' };
    return targetLevel > actor.level ? { allowed: true } : { allowed: false, reason: 'notLower' };
  }
  return { allowed: false, reason: 'unknown' };
}

/** BR-113: a Farmer Admin's zones, by a holder of admin.farmer_admin.assign_zones. */
export function editZonesAllowed(can: PermissionCheck, target: Pick<AccountTarget, 'roles'>): boolean {
  return can(ADMIN_ACCOUNT_CODES.assignZones) && target.roles.includes('FARMER_ADMIN');
}

/** BR-114 / BR-117: list, approve and reject are three separate codes. */
export function promotionActions(can: PermissionCheck): { view: boolean; approve: boolean; reject: boolean } {
  return {
    view: can(ADMIN_ACCOUNT_CODES.promotionView),
    approve: can(ADMIN_ACCOUNT_CODES.promotionApprove),
    reject: can(ADMIN_ACCOUNT_CODES.promotionReject),
  };
}

export interface MatrixCell {
  scope: RoleGrantLike['scope'];
  predicate: string | null;
}

export interface MatrixRow {
  code: string;
  module: string;
  description: string;
  /** Keyed by role code; null = the role does not hold it (a `none` grant, omitted by the server). */
  cells: Record<string, MatrixCell | null>;
}

export interface PermissionMatrix {
  roleCodes: string[];
  roleNames: Record<string, string>;
  rows: MatrixRow[];
}

/** BR-109: the role x permission matrix exactly as GET /roles reports it. */
export function permissionMatrix(roles: readonly RoleDefinitionLike[]): PermissionMatrix {
  const roleCodes = roles.map((r) => r.code);
  const roleNames: Record<string, string> = {};
  const byCode = new Map<string, MatrixRow>();
  for (const role of roles) {
    roleNames[role.code] = role.name;
    for (const g of role.permissions) {
      let row = byCode.get(g.code);
      if (row === undefined) {
        row = { code: g.code, module: g.module, description: g.description, cells: {} };
        for (const code of roleCodes) row.cells[code] = null;
        byCode.set(g.code, row);
      }
      row.cells[role.code] = { scope: g.scope, predicate: g.predicate };
    }
  }
  const rows = [...byCode.values()].sort((a, b) => (a.module === b.module ? a.code.localeCompare(b.code) : a.module.localeCompare(b.module)));
  return { roleCodes, roleNames, rows };
}

// ─── createAdminModel.ts ─────────────────────────────────────────────────────

export type CreateRoleKey = 'SA' | 'TA' | 'FA' | 'MW' | 'SW';

export type RoleLabelKey = `adminAccountCreate.role.${CreateRoleKey}`;

export interface RoleOption {
  key: CreateRoleKey;
  apiRole: AdminAccountRole | 'SUB_WH_ADMIN';
  /** The code the server checks for this role (docs/rbac.json). */
  createCode: string;
  /** Which create route takes it: SW has its own (BR-112 rule 2). */
  endpoint: 'account' | 'subAdmin';
  allowed: boolean;
  /** Allowed but not sendable from here: FA needs one zone and without zone.view none can be read. */
  blocked: 'noZoneView' | null;
  needsZone: boolean;
  needsWarehouse: boolean;
  labelKey: RoleLabelKey;
}

interface RoleSpec {
  key: CreateRoleKey;
  apiRole: RoleOption['apiRole'];
  createCode: string;
  endpoint: RoleOption['endpoint'];
  needsZone: boolean;
  needsWarehouse: boolean;
}

/** Highest authority first; the default walks it from the end (least privilege). */
const ROLE_SPECS: readonly RoleSpec[] = [
  { key: 'SA', apiRole: 'SUPER_ADMIN', createCode: 'admin.super_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'TA', apiRole: 'TOHFA_ADMIN', createCode: 'admin.tohfa_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'FA', apiRole: 'FARMER_ADMIN', createCode: 'admin.farmer_admin.create', endpoint: 'account', needsZone: true, needsWarehouse: false },
  // AdminAccountCreate is strict (role, fullName, mobile, zoneId): no warehouse binding can be sent for MW.
  { key: 'MW', apiRole: 'MAIN_WH_ADMIN', createCode: 'admin.main_wh_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'SW', apiRole: 'SUB_WH_ADMIN', createCode: 'admin.sub_wh_admin.create', endpoint: 'subAdmin', needsZone: false, needsWarehouse: true },
];

export function roleLabelKey(key: CreateRoleKey): RoleLabelKey {
  return `adminAccountCreate.role.${key}`;
}

/** BR-28: one option per creatable role, each gated on its own create code. */
export function roleOptions(can: PermissionCheck): RoleOption[] {
  const zoneView = can(ADMIN_ACCOUNT_CODES.zoneView);
  return ROLE_SPECS.map((spec) => ({
    ...spec,
    allowed: can(spec.createCode),
    blocked: spec.needsZone && !zoneView ? 'noZoneView' : null,
    labelKey: roleLabelKey(spec.key),
  }));
}

/** The lowest-authority role the caller may create and actually send; null when none. */
export function defaultRoleKey(options: readonly RoleOption[]): CreateRoleKey | null {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    const o = options[i]!;
    if (o.allowed && o.blocked === null) return o.key;
  }
  return options.find((o) => o.allowed)?.key ?? null;
}

export interface CreateInput {
  role: CreateRoleKey;
  fullName: string;
  mobile: string;
  zoneId?: string | undefined;
  warehouseId?: string | undefined;
}

export type CreateRequest =
  | { kind: 'account'; body: CreateAdminAccountBody }
  | { kind: 'subAdmin'; body: CreateSubAdminBody }
  | { kind: 'invalid'; reason: 'name' | 'mobile' | 'zone' | 'warehouse' };

/**
 * The exact body for the role's create route, or why it cannot be sent.
 * BR-112 rule 3: FA names exactly one zone, every other role names none. BR-81: SW one warehouse.
 */
export function buildCreateRequest(input: CreateInput): CreateRequest {
  const fullName = input.fullName.trim();
  if (fullName === '') return { kind: 'invalid', reason: 'name' };
  const mobile = toE164(input.mobile);
  if (mobile === null) return { kind: 'invalid', reason: 'mobile' };
  const spec = ROLE_SPECS.find((s) => s.key === input.role)!;
  if (spec.endpoint === 'subAdmin') {
    if (input.warehouseId === undefined || input.warehouseId === '') return { kind: 'invalid', reason: 'warehouse' };
    return { kind: 'subAdmin', body: { fullName, mobile, warehouseId: input.warehouseId } };
  }
  const body: CreateAdminAccountBody = { role: spec.apiRole as AdminAccountRole, fullName, mobile };
  if (spec.needsZone) {
    if (input.zoneId === undefined || input.zoneId === '') return { kind: 'invalid', reason: 'zone' };
    body.zoneId = input.zoneId;
  }
  return { kind: 'account', body };
}

export type ZoneEditPlan = 'unchanged' | 'empty' | { zoneIds: string[] };

/** BR-113: the PUT replaces the set; empty is refused, an equal set is not sent. */
export function zoneEditPlan(current: readonly string[], selected: readonly string[]): ZoneEditPlan {
  const next = [...new Set(selected)];
  if (next.length === 0) return 'empty';
  const now = new Set(current);
  if (now.size === next.length && next.every((id) => now.has(id))) return 'unchanged';
  return { zoneIds: next };
}

export interface ZoneLike {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

/** Active zones (the only ones the server accepts), plus any already-selected inactive zone. */
export function zonePickerRows<Z extends ZoneLike>(zones: readonly Z[], selectedIds: readonly string[]): Z[] {
  const selected = new Set(selectedIds);
  return zones.filter((z) => z.isActive || selected.has(z.id));
}

export type DisableOffer = 'offer' | 'alreadyDisabled' | 'notAllowed' | 'hidden';

/**
 * BR-110: the hierarchy decision needs actor data, so the caller computes `canDisableTarget` with
 * disableDecision. Undefined fails closed. A DISABLED account has no re-enable route: never an action.
 */
export function disableOffer(input: { can: PermissionCheck; canDisableTarget: boolean | undefined; status: 'PENDING' | 'ACTIVE' | 'DISABLED' }): DisableOffer {
  if (input.status === 'DISABLED') return 'alreadyDisabled';
  if (input.canDisableTarget === undefined) return 'hidden';
  if (!input.canDisableTarget || !input.can(ADMIN_ACCOUNT_CODES.disable)) return 'notAllowed';
  return 'offer';
}

/** Mobile useWarehouseOptions(activeOnly) filtered to SUB: the Sub Warehouse picker rows, by name. */
export function subWarehouseOptions<W extends { id: string; name: string; type: 'MAIN' | 'SUB'; isActive: boolean }>(rows: readonly W[]): W[] {
  return rows.filter((w) => w.type === 'SUB' && w.isActive).sort((a, b) => a.name.localeCompare(b.name));
}
