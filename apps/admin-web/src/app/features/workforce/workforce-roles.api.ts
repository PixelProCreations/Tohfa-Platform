/**
 * Role definitions and in-app grant editing, as the Super Admin mobile client wires them
 * (origin/Dev apps/mobile/src/roles/admin/api/roles.ts; docs/openapi.yaml `/roles`, BR-109, BR-300):
 *   GET    /roles                              role.definition.view  (SA/TOHFA all; FA, MAIN, SUB view)
 *   GET    /roles/{code}                       role.definition.view  (404 for an unknown code)
 *   PUT    /roles/{code}/permissions           role.permission.edit  (SUPER_ADMIN only)
 *   DELETE /roles/{code}/permissions/overrides role.permission.edit  (SUPER_ADMIN only)
 * plus the admin directory Assign Access picks a user from (api/adminAccounts.ts listAdminAccounts):
 *   GET    /admin/accounts                     admin.staff.list_view OR role.definition.view
 *
 * Pure: each call is a request descriptor (method, /v1 path, params, body) that the Injectable
 * workforce-roles.service.ts hands to HttpClient, so `node --test` can check the paths and bodies.
 * The PUT is patch-style and the DELETE restores defaults; neither moves money, so neither takes
 * an Idempotency-Key (replaying the same PUT writes nothing, BR-300 rule 7).
 */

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
  /** BR-300: true when this scope was set in-app and differs from docs/rbac.json. */
  isOverride: boolean;
  /** BR-300: the docs/rbac.json grant (what a reset restores). */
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
  /** BR-300: false for the locked roles (SUPER_ADMIN, FARMER, CUSTOMER). */
  editable: boolean;
  /** BR-300: every in-app override of this role, ordered by permission code. */
  overrides: RoleGrantOverrideDto[];
}

export interface RoleListDto {
  items: RoleDefinitionDto[];
}

/** docs/openapi.yaml `UpdateRolePermissionsRequest`. */
export interface UpdateRolePermissionsBody {
  grants: { permissionCode: string; scope: GrantScope }[];
}

/** docs/openapi.yaml `Problem.meta.violations` of ROLE_GRANT_NOT_ALLOWED (BR-300 item 4). */
export type GrantViolationReason =
  | 'SUPER_ADMIN_ONLY'
  | 'CONDITIONAL_NOT_DEFAULT'
  | 'PREDICATE_MUST_STAY'
  | 'SCOPE_NOT_IN_USE'
  | 'DIMENSION_ESCAPE';

/** docs/openapi.yaml listAdminAccounts row (mobile AdminAccountListItemDto). */
export interface AdminAccountListItemDto {
  id: string;
  fullName: string;
  email: string | null;
  /** The account's highest role, e.g. SUPER_ADMIN. */
  roleCode: string;
  roles: string[];
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  zones: { id: string; code: string; name: string }[];
}

/** docs/openapi.yaml listAdminAccounts: `{ items, summary, nextCursor, hasMore }`. */
export interface AdminAccountListPage {
  items: AdminAccountListItemDto[];
  nextCursor: string | null;
  hasMore: boolean;
  summary?: { total: number };
}

/** One HTTP call, ready for HttpClient.request. */
export interface ApiRequest {
  method: 'GET' | 'PUT' | 'DELETE';
  url: string;
  params?: Readonly<Record<string, string>>;
  body?: unknown;
  headers?: Readonly<Record<string, string>>;
}

const BASE = '/v1/roles';

function rolePath(code: string): string {
  return `${BASE}/${encodeURIComponent(code)}`;
}

/** Every role, ordered by level then code, each with its granted permissions. */
export function listRolesRequest(): ApiRequest {
  return { method: 'GET', url: BASE };
}

export function getRoleRequest(code: string): ApiRequest {
  return { method: 'GET', url: rolePath(code) };
}

/** BR-300: set the listed grants of an editable role (patch-style); answers with the role. */
export function updateRolePermissionsRequest(code: string, body: UpdateRolePermissionsBody): ApiRequest {
  return { method: 'PUT', url: `${rolePath(code)}/permissions`, body };
}

/** BR-300: restore every override of the role to its docs/rbac.json default; answers with the role. */
export function resetRoleOverridesRequest(code: string): ApiRequest {
  return { method: 'DELETE', url: `${rolePath(code)}/permissions/overrides` };
}

/** Mobile staffAccountsMerge.ts: the directory page size (the API maximum, a transport cap). */
export const ADMIN_DIRECTORY_PAGE_LIMIT = 100;
/** How many directory pages are fetched without a tap (a transport cap, not a business rule). */
export const ADMIN_DIRECTORY_MAX_PAGES = 5;

/** Mobile useAdminAccountsDirectory: keep paging while there is more, up to the cap. */
export function adminAutoFetchAllowed(input: { loaded: number; hasMore: boolean }): boolean {
  return input.hasMore && input.loaded < ADMIN_DIRECTORY_PAGE_LIMIT * ADMIN_DIRECTORY_MAX_PAGES;
}

/**
 * The params of one directory page, as mobile reads it for the user select: no role, status or
 * search filter, the page size, and the cursor after the first page. Sent through the Admin
 * Accounts module's service (features/admin-accounts AdminAccountsService.listAdminAccounts).
 */
export function directoryPageParams(cursor: string | null): { cursor?: string; limit: number } {
  return cursor === null || cursor === '' ? { limit: ADMIN_DIRECTORY_PAGE_LIMIT } : { cursor, limit: ADMIN_DIRECTORY_PAGE_LIMIT };
}

/**
 * The cursor of the next directory page, or null when there is none. docs/openapi.yaml
 * listAdminAccounts carries it both at the top level and in `page` (PageMeta); either is read.
 */
export function directoryNextCursor(page: {
  nextCursor?: string | null;
  hasMore?: boolean;
  page?: { nextCursor?: string | null; hasMore?: boolean } | null;
}): string | null {
  const hasMore = page.page?.hasMore ?? page.hasMore ?? false;
  const cursor = page.page?.nextCursor ?? page.nextCursor ?? null;
  return hasMore && cursor !== null && cursor !== '' ? cursor : null;
}
