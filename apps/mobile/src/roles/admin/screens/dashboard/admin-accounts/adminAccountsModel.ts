/**
 * Staff & Admin Accounts module: the pure decisions behind every action the
 * directory, detail, matrix and requests screens offer.
 *
 * Everything here is decided from docs/rbac.json DATA as the server reports it:
 *   - `can(code)`: the codes GET /auth/me returns (grant scope dropped);
 *   - GET /roles: each role's level and grants WITH scope and predicate
 *     (BR-109), which is the only way the client can know that, say, a TOHFA
 *     Admin's `admin.account.disable` is `conditional` on LOWER_ROLES_ONLY.
 * No role name is compared to grant or refuse anything; the role codes are only
 * used to look a role up in the server's own definitions.
 *
 * This only decides what is worth RENDERING, so no admin sees a button that
 * would 403. The server enforces every one of these again (root CLAUDE.md 2.1).
 *
 * No React and no react-native import: tests/admin_accounts_model.test.ts runs
 * it in plain Node.
 */
import type { Can } from '../../../permissions/can';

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
 * BR-110: there is no route that re-enables an admin account. Kept as a named
 * fact so the screens draw an honest note instead of a Reactivate button.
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

export function canOpenAdminDirectory(can: Can): boolean {
  return can(ADMIN_ACCOUNT_CODES.list) || can(ADMIN_ACCOUNT_CODES.roleView);
}

export function canCreateAnyAdmin(can: Can): boolean {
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

export type DisableDecision =
  | { allowed: true }
  | { allowed: false; reason: 'noGrant' | 'self' | 'alreadyDisabled' | 'notLower' | 'unknown' };

export interface DisableDecisionInput {
  can: Can;
  actorUserId: string | undefined;
  actorRoles: readonly string[];
  roles: readonly RoleDefinitionLike[];
  target: AccountTarget;
}

/**
 * BR-110: whether to offer Disable on `target`. Mirrors the server's checks in
 * its order: grant, never self, already disabled (a server no-op, so nothing to
 * offer), then the grant's scope: `all` may disable anyone; `conditional` under
 * LOWER_ROLES_ONLY only a target whose highest role level is numerically
 * greater. Anything the client cannot evaluate (no definitions yet, an unknown
 * predicate) fails closed. The last-Super-Admin 409 is left to the server.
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
export function editZonesAllowed(can: Can, target: Pick<AccountTarget, 'roles'>): boolean {
  return can(ADMIN_ACCOUNT_CODES.assignZones) && target.roles.includes('FARMER_ADMIN');
}

/** BR-114 / BR-117: list, approve and reject are three separate codes. */
export function promotionActions(can: Can): { view: boolean; approve: boolean; reject: boolean } {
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
  /** In the server's order (level, then code). */
  roleCodes: string[];
  roleNames: Record<string, string>;
  /** Sorted by module, then code. */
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
  const rows = [...byCode.values()].sort((a, b) =>
    a.module === b.module ? a.code.localeCompare(b.code) : a.module.localeCompare(b.module),
  );
  return { roleCodes, roleNames, rows };
}
