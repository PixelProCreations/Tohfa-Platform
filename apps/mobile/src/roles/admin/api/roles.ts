/**
 * Role definitions and in-app grant editing (docs/openapi.yaml `/roles`, BR-109, BR-265):
 *   GET    /roles                              role.definition.view  (SA/TOHFA all; FARMER_ADMIN, MAIN, SUB view; FARMER, CUSTOMER 403)
 *   GET    /roles/{code}                       role.definition.view  (404 for an unknown code)
 *   PUT    /roles/{code}/permissions           role.permission.edit  (SUPER_ADMIN only)
 *   DELETE /roles/{code}/permissions/overrides role.permission.edit  (SUPER_ADMIN only)
 *
 * The rows come from the roles / role_permissions tables. Since BR-265 a Super
 * Admin may override a role's docs/rbac.json grants in-app: the PUT is
 * patch-style (listed permissions are set, `none` removes one, the rest are
 * unchanged; a grant set back to its default stops being an override), and the
 * DELETE restores every override of the role to its default. Both answer with
 * the role as GET /roles/{code}. Neither moves money, so neither takes an
 * Idempotency-Key; replaying the same PUT writes nothing (BR-265 rule 7).
 *
 * No UI imports, so any admin area can reuse it.
 */
import type { ErrorCode, GenericProblemCode } from '@tohfa/shared-types';
import { adminDelete, adminGet, adminPut } from './http';

/** docs/openapi.yaml `RoleGrantOverride.scope`: every ScopeLevel, `none` included. */
export type GrantScope = 'all' | 'own' | 'view' | 'conditional' | 'none';

/** docs/openapi.yaml `RolePermissionGrant`. A `none` grant is omitted by the server. */
export interface RolePermissionGrantDto {
  code: string;
  module: string;
  description: string;
  scope: Exclude<GrantScope, 'none'>;
  /** The predicate of a `conditional` grant; null otherwise. */
  predicate: string | null;
  /** BR-265: true when this scope was set in-app and differs from docs/rbac.json. */
  isOverride: boolean;
  /** BR-265: the docs/rbac.json grant (what a reset restores). */
  defaultScope: GrantScope;
}

/** docs/openapi.yaml `RoleGrantOverride`: one in-app override, removals (`none`) included. */
export interface RoleGrantOverrideDto {
  permissionCode: string;
  scope: GrantScope;
  defaultScope: GrantScope;
  updatedBy: string | null;
  updatedAt: string | null;
}

/** docs/openapi.yaml `RoleDefinition`. */
export interface RoleDefinitionDto {
  code: string;
  name: string;
  /** 1 is the highest authority. */
  level: number;
  scopeDimension: 'warehouse_id' | 'zone_id' | 'farmer_id' | 'customer_id' | null;
  summary: string | null;
  /** Granted permissions only, ordered by code. */
  permissions: RolePermissionGrantDto[];
  /** BR-265: false for the locked roles (SUPER_ADMIN, FARMER, CUSTOMER). */
  editable: boolean;
  /** BR-265: every in-app override of this role, ordered by permission code. */
  overrides: RoleGrantOverrideDto[];
}

export interface RoleListDto {
  items: RoleDefinitionDto[];
}

/** docs/openapi.yaml `UpdateRolePermissionsRequest`. */
export interface UpdateRolePermissionsBody {
  grants: { permissionCode: string; scope: GrantScope }[];
}

/** docs/openapi.yaml `Problem.meta.violations` of ROLE_GRANT_NOT_ALLOWED (BR-265 item 4). */
export type GrantViolationReason =
  | 'SUPER_ADMIN_ONLY'
  | 'CONDITIONAL_NOT_DEFAULT'
  | 'PREDICATE_MUST_STAY'
  | 'SCOPE_NOT_IN_USE'
  | 'DIMENSION_ESCAPE';

/** GET: 401, 403, 404 (unknown code), 422, 500. */
export const ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'INTERNAL',
];

/** PUT / DELETE add 409 ROLE_LOCKED, 422 ROLE_GRANT_NOT_ALLOWED and 503 AUTHORIZATION_UNAVAILABLE. */
export const WRITE_ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  ...ERROR_CODES,
  'ROLE_LOCKED',
  'ROLE_GRANT_NOT_ALLOWED',
  'AUTHORIZATION_UNAVAILABLE',
];

const BASE = '/roles';

/** Every role, ordered by level then code, each with its granted permissions. */
export function listRoles(signal?: AbortSignal): Promise<RoleListDto> {
  return adminGet<RoleListDto>(BASE, undefined, signal);
}

export function getRole(code: string, signal?: AbortSignal): Promise<RoleDefinitionDto> {
  return adminGet<RoleDefinitionDto>(rolePath(code), undefined, signal);
}

function rolePath(code: string): string {
  return `${BASE}/${encodeURIComponent(code)}`;
}

/** BR-265: set the listed grants of an editable role (patch-style); answers with the role after the change. */
export function updateRolePermissions(code: string, body: UpdateRolePermissionsBody): Promise<RoleDefinitionDto> {
  return adminPut<RoleDefinitionDto>(`${rolePath(code)}/permissions`, body);
}

/** BR-265: restore every override of the role to its docs/rbac.json default; answers with the role. */
export function resetRoleOverrides(code: string): Promise<RoleDefinitionDto> {
  return adminDelete<RoleDefinitionDto>(`${rolePath(code)}/permissions/overrides`);
}
