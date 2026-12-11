/**
 * BR-265: which in-app grant overrides are allowed. Pure functions over docs/rbac.json.
 *
 * Used twice, on purpose:
 *  - by the roles service, to refuse an edit (409 / 422) before anything is written;
 *  - by the runtime overlay (grantOverrides.ts), to IGNORE a stored override that breaks the policy
 *    (a hand-edited row, or one that became illegal when rbac.json changed). An ignored override
 *    falls back to the rbac.json default, i.e. to what the repo ships.
 *
 * No role is named here. Every fact is derived from rbac.json, so the policy follows the file:
 *  - LOCKED roles: (a) every role that holds `role.permission.edit` by default (today SUPER_ADMIN):
 *    editing them could lock every editor out or let one editor change their own power;
 *    (b) the end-user roles, i.e. roles whose scope dimension is `farmer_id` or `customer_id`
 *    (today FARMER and CUSTOMER): BR-16 farm-anonymity and the own-data rules (BR-36) must not be
 *    loosened from an admin UI.
 *  - PRIVILEGE CEILING for the editable roles (see docs/rules.md BR-265 for the reasoning):
 *    1. SUPER_ADMIN_ONLY   a permission every non-editor role holds at `none` by default is
 *                          Super-Admin-only by design (the "SA only" rows of the matrix: fair price
 *                          ceiling, payouts above Rs 10,000, role editing, admin creation ...).
 *                          It can never be granted to an editable role, at any scope.
 *    2. CONDITIONAL_NOT_DEFAULT  `conditional` may not be introduced where the role's default is
 *                          not `conditional`: the predicate is a property of the permission in
 *                          rbac.json, and a service only evaluates it where it was designed to.
 *    3. PREDICATE_MUST_STAY  where the default IS `conditional`, the only legal values are
 *                          `conditional` (with its predicate) and `none`. Raising it to `all`
 *                          would drop e.g. NOT_OWN_LISTING (BR-29: approving your own listing).
 *    4. SCOPE_NOT_IN_USE   `own` / `view` only where rbac.json already grants that permission at
 *                          that level to some role: a handler written for `all`-only callers may
 *                          not narrow its query for `own`/`view`, so the grant would read wider
 *                          than it says.
 *    5. DIMENSION_ESCAPE   a warehouse- or zone-confined role (scope dimension `warehouse_id` /
 *                          `zone_id`) may not be raised to `all` where its default is not `all`:
 *                          `all` skips the warehouse filter (BR-30).
 *  - `none` (removing a grant) is always allowed for an editable role, and so is the default itself.
 */
import { ScopeLevel, type RoleCode } from '@tohfa/shared-types';
import type { Rbac } from './loadRbac.js';

/** The permission that guards grant editing. Its holders are locked (no lockout, no self-raise). */
export const GRANT_EDIT_PERMISSION = 'role.permission.edit';

export type GrantViolation =
  | 'UNKNOWN_ROLE'
  | 'ROLE_LOCKED'
  | 'UNKNOWN_PERMISSION'
  | 'INVALID_SCOPE'
  | 'SUPER_ADMIN_ONLY'
  | 'CONDITIONAL_NOT_DEFAULT'
  | 'PREDICATE_MUST_STAY'
  | 'SCOPE_NOT_IN_USE'
  | 'DIMENSION_ESCAPE';

const SCOPES: ReadonlySet<string> = new Set(Object.values(ScopeLevel));
const END_USER_DIMENSIONS: ReadonlySet<string> = new Set(['farmer_id', 'customer_id']);
const CONFINED_DIMENSIONS: ReadonlySet<string> = new Set(['warehouse_id', 'zone_id']);

/** Roles that hold the grant-editing permission by default (the editors). */
function editorRoles(rbac: Rbac): Set<string> {
  const editPermission = rbac.byCode.get(GRANT_EDIT_PERMISSION);
  const editors = new Set<string>();
  if (editPermission === undefined) return editors;
  for (const [role, level] of Object.entries(editPermission.grants)) {
    if (level !== ScopeLevel.NONE) editors.add(role);
  }
  return editors;
}

/** Roles whose grants may be edited in-app. Everything else is locked. */
export function editableRoles(rbac: Rbac): ReadonlySet<RoleCode> {
  const editors = editorRoles(rbac);
  // Fail closed: with no editor defined, nothing is editable (and nobody could edit anyway).
  if (editors.size === 0) return new Set();
  const editable = new Set<RoleCode>();
  for (const role of rbac.document.roles) {
    if (editors.has(role.code)) continue;
    if (role.scopeDimension !== null && END_USER_DIMENSIONS.has(role.scopeDimension)) continue;
    editable.add(role.code);
  }
  return editable;
}

export function isRoleEditable(rbac: Rbac, roleCode: string): boolean {
  return editableRoles(rbac).has(roleCode as RoleCode);
}

/** True when every role other than the editors holds `none` for the permission by default. */
export function isSuperAdminOnlyByDesign(rbac: Rbac, permissionCode: string): boolean {
  const permission = rbac.byCode.get(permissionCode);
  if (permission === undefined) return false;
  const editors = editorRoles(rbac);
  return rbac.document.roles
    .filter((role) => !editors.has(role.code))
    .every((role) => (permission.grants[role.code] ?? ScopeLevel.NONE) === ScopeLevel.NONE);
}

/**
 * Null when `roleCode` may hold `permissionCode` at `scope` as an in-app override; otherwise the
 * first rule it breaks. Setting the rbac.json default is always legal for an editable role.
 */
export function checkGrantOverride(
  rbac: Rbac,
  roleCode: string,
  permissionCode: string,
  scope: string,
): GrantViolation | null {
  const role = rbac.rolesByCode.get(roleCode as RoleCode);
  if (role === undefined) return 'UNKNOWN_ROLE';
  if (!isRoleEditable(rbac, roleCode)) return 'ROLE_LOCKED';
  const permission = rbac.byCode.get(permissionCode);
  if (permission === undefined) return 'UNKNOWN_PERMISSION';
  if (!SCOPES.has(scope)) return 'INVALID_SCOPE';

  const defaultScope = permission.grants[role.code] ?? ScopeLevel.NONE;
  if (scope === defaultScope || scope === ScopeLevel.NONE) return null;

  if (isSuperAdminOnlyByDesign(rbac, permissionCode)) return 'SUPER_ADMIN_ONLY';
  if (defaultScope === ScopeLevel.CONDITIONAL) return 'PREDICATE_MUST_STAY';
  if (scope === ScopeLevel.CONDITIONAL) return 'CONDITIONAL_NOT_DEFAULT';
  if (scope !== ScopeLevel.ALL && !Object.values(permission.grants).includes(scope as ScopeLevel)) {
    return 'SCOPE_NOT_IN_USE';
  }
  if (
    scope === ScopeLevel.ALL &&
    role.scopeDimension !== null &&
    CONFINED_DIMENSIONS.has(role.scopeDimension)
  ) {
    return 'DIMENSION_ESCAPE';
  }
  return null;
}
