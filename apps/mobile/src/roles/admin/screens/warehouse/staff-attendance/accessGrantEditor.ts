/**
 * BR-265: the pure logic of the Assign Access grant editor. Kept out of the
 * screen so it is tested in plain Node (../../../tests/staff_access_grant_editor.test.ts).
 *
 * Everything is derived from GET /roles. Each role's grants carry their
 * docs/rbac.json `defaultScope`, and `overrides` lists removals (which are not
 * in `permissions`), so the default of every (role, permission) is known
 * without shipping docs/rbac.json in the app.
 *
 * The privilege ceiling below mirrors apps/api/src/rbac/grantPolicy.ts
 * `checkGrantOverride` so the screen never OFFERS a scope the server would
 * refuse. It is a convenience, not the enforcement: the server checks again
 * and its 422 ROLE_GRANT_NOT_ALLOWED `meta.violations` are shown as they come
 * (violationLines). Like the server, no role is named here.
 */
import { ApiError } from '../../../../../shell/api/client';
import { adminErrorKey } from '../../../api/errors';
import type { GrantScope, GrantViolationReason, RoleDefinitionDto, RoleListDto, UpdateRolePermissionsBody } from '../../../api/roles';
import { hasKey, type TranslationKey } from '../../../i18n';
import type { PermissionCheck } from './types';

/** docs/rbac.json: the permission that guards grant editing (SUPER_ADMIN only). */
export const ROLE_PERMISSION_EDIT = 'role.permission.edit';

/** Why a role's grants are read-only on this screen, or that they can be edited. */
export type EditorMode = 'none' | 'noPermission' | 'locked' | 'edit';

/**
 * Edit only when the viewer holds role.permission.edit AND the server says the
 * role is `editable` (SUPER_ADMIN, FARMER and CUSTOMER are locked, BR-265 item 3).
 */
export function editorMode(can: PermissionCheck, role: RoleDefinitionDto | undefined): EditorMode {
  if (role === undefined) return 'none';
  if (!can(ROLE_PERMISSION_EDIT)) return 'noPermission';
  return role.editable ? 'edit' : 'locked';
}

/** Local edits: permission code -> the scope it is set to. Only rows that differ from the server. */
export type GrantDraft = Readonly<Record<string, GrantScope>>;

/** What a role is held at on the server now (`none` when not granted). */
export function serverScopeOf(roles: readonly RoleDefinitionDto[], roleCode: string, permissionCode: string): GrantScope {
  const role = roles.find((r) => r.code === roleCode);
  return role?.permissions.find((p) => p.code === permissionCode)?.scope ?? 'none';
}

/** The docs/rbac.json default of a (role, permission): from its grant row, else its override row, else none. */
export function defaultScopeOf(roles: readonly RoleDefinitionDto[], roleCode: string, permissionCode: string): GrantScope {
  const role = roles.find((r) => r.code === roleCode);
  if (role === undefined) return 'none';
  const granted = role.permissions.find((p) => p.code === permissionCode);
  if (granted !== undefined) return granted.defaultScope;
  return role.overrides.find((o) => o.permissionCode === permissionCode)?.defaultScope ?? 'none';
}

/** Roles that hold role.permission.edit by default (the editors). */
function editorRoleCodes(roles: readonly RoleDefinitionDto[]): Set<string> {
  return new Set(roles.filter((r) => defaultScopeOf(roles, r.code, ROLE_PERMISSION_EDIT) !== 'none').map((r) => r.code));
}

const CONFINED_DIMENSIONS: ReadonlySet<string> = new Set(['warehouse_id', 'zone_id']);

export type GrantCheck = GrantViolationReason | 'ROLE_LOCKED' | 'UNKNOWN_ROLE';

/**
 * Null when `roleCode` may hold `permissionCode` at `scope`; otherwise the
 * first BR-265 rule it breaks, in the server's order. The default and `none`
 * are always allowed for an editable role.
 */
export function checkGrant(
  roles: readonly RoleDefinitionDto[],
  roleCode: string,
  permissionCode: string,
  scope: GrantScope,
): GrantCheck | null {
  const role = roles.find((r) => r.code === roleCode);
  if (role === undefined) return 'UNKNOWN_ROLE';
  if (!role.editable) return 'ROLE_LOCKED';
  const defaultScope = defaultScopeOf(roles, roleCode, permissionCode);
  if (scope === defaultScope || scope === 'none') return null;

  const editors = editorRoleCodes(roles);
  const nonEditors = roles.filter((r) => !editors.has(r.code));
  if (nonEditors.every((r) => defaultScopeOf(roles, r.code, permissionCode) === 'none')) return 'SUPER_ADMIN_ONLY';
  if (defaultScope === 'conditional') return 'PREDICATE_MUST_STAY';
  if (scope === 'conditional') return 'CONDITIONAL_NOT_DEFAULT';
  if (scope !== 'all' && !roles.some((r) => defaultScopeOf(roles, r.code, permissionCode) === scope)) return 'SCOPE_NOT_IN_USE';
  if (scope === 'all' && role.scopeDimension !== null && CONFINED_DIMENSIONS.has(role.scopeDimension)) return 'DIMENSION_ESCAPE';
  return null;
}

/**
 * The order scopes are offered in: read-only first, then own rows, then
 * everything; `conditional` is only ever legal where it is the default.
 * Switching a row on picks its default, else the first legal one here.
 */
const OFFER_ORDER: readonly Exclude<GrantScope, 'none'>[] = ['view', 'own', 'all', 'conditional'];

export interface GrantRow {
  code: string;
  module: string;
  description: string;
  /** What the server holds now. */
  serverScope: GrantScope;
  /** What the row shows: the draft value, else the server's. */
  scope: GrantScope;
  defaultScope: GrantScope;
  /** True when `scope` differs from docs/rbac.json (what the server stores as an override). */
  isOverride: boolean;
  /** True when the draft changes this row (unsaved). */
  changed: boolean;
  /** Every non-none scope the ceiling allows, in OFFER_ORDER. */
  legalScopes: Exclude<GrantScope, 'none'>[];
  /** What switching the row on sets; null when it can never be granted. */
  onScope: Exclude<GrantScope, 'none'> | null;
  /** Set when the row is off and cannot be turned on. Removing is always allowed. */
  blockedReason: GrantCheck | null;
}

export interface GrantModule {
  index: number;
  module: string;
  rows: GrantRow[];
  /** Any row granted (after the draft). */
  on: boolean;
  /** Any row an override (after the draft). */
  hasOverride: boolean;
  /** Any row changed by the draft. */
  changed: boolean;
  /** Whether at least one row could be switched on. */
  canTurnOn: boolean;
}

interface CatalogueEntry {
  module: string;
  description: string;
}

/** Every permission any role is granted, with its module and description (first seen wins). */
function permissionCatalogue(roles: readonly RoleDefinitionDto[]): Map<string, CatalogueEntry> {
  const catalogue = new Map<string, CatalogueEntry>();
  for (const role of roles) {
    for (const p of role.permissions) {
      if (!catalogue.has(p.code)) catalogue.set(p.code, { module: p.module, description: p.description });
    }
  }
  return catalogue;
}

function grantRow(roles: readonly RoleDefinitionDto[], roleCode: string, code: string, entry: CatalogueEntry, draft: GrantDraft): GrantRow {
  const serverScope = serverScopeOf(roles, roleCode, code);
  const scope = draft[code] ?? serverScope;
  const defaultScope = defaultScopeOf(roles, roleCode, code);
  const legalScopes = OFFER_ORDER.filter((s) => checkGrant(roles, roleCode, code, s) === null);
  const onScope = defaultScope !== 'none' ? defaultScope : (legalScopes[0] ?? null);
  const blockedReason = scope === 'none' && onScope === null ? (checkGrant(roles, roleCode, code, 'all') ?? 'SUPER_ADMIN_ONLY') : null;
  return {
    code,
    module: entry.module,
    description: entry.description,
    serverScope,
    scope,
    defaultScope,
    isOverride: scope !== defaultScope,
    changed: scope !== serverScope,
    legalScopes,
    onScope,
    blockedReason,
  };
}

/**
 * The editor table: one module per module any role holds something in (in the
 * order first seen over the role list, as accessModuleRows), each with EVERY
 * permission of that module (sorted by code), so a grant the role does not
 * hold yet can be switched on.
 */
export function grantEditorModules(roles: readonly RoleDefinitionDto[], roleCode: string, draft: GrantDraft): GrantModule[] {
  const byModule = new Map<string, GrantRow[]>();
  const catalogue = permissionCatalogue(roles);
  for (const [code, entry] of catalogue) {
    if (!byModule.has(entry.module)) byModule.set(entry.module, []);
    byModule.get(entry.module)!.push(grantRow(roles, roleCode, code, entry, draft));
  }
  return [...byModule.entries()].map(([module, rows], i) => {
    rows.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    return {
      index: i + 1,
      module,
      rows,
      on: rows.some((r) => r.scope !== 'none'),
      hasOverride: rows.some((r) => r.isOverride),
      changed: rows.some((r) => r.changed),
      canTurnOn: rows.some((r) => r.onScope !== null),
    };
  });
}

/** The draft with one row set; a row set back to the server value leaves the draft. */
export function setDraftScope(
  roles: readonly RoleDefinitionDto[],
  roleCode: string,
  draft: GrantDraft,
  permissionCode: string,
  scope: GrantScope,
): GrantDraft {
  const next: Record<string, GrantScope> = { ...draft };
  if (scope === serverScopeOf(roles, roleCode, permissionCode)) delete next[permissionCode];
  else next[permissionCode] = scope;
  return next;
}

/**
 * The module Access switch. Off removes every grant in the module; on restores
 * the role's defaults there. On with no default in the module is null: the
 * screen then opens the module's list so the admin picks what to grant,
 * instead of granting a whole module at once.
 */
export function moduleToggle(mod: GrantModule, on: boolean): Record<string, GrantScope> | null {
  const out: Record<string, GrantScope> = {};
  for (const row of mod.rows) {
    if (!on && row.scope !== 'none') out[row.code] = 'none';
    if (on && row.scope === 'none' && row.defaultScope !== 'none') out[row.code] = row.defaultScope;
  }
  return on && Object.keys(out).length === 0 ? null : out;
}

/**
 * The PUT body (patch-style, BR-265 item 6): only rows that differ from the
 * server, ordered by code. Null when there is nothing to save.
 */
export function grantDraftBody(roles: readonly RoleDefinitionDto[], roleCode: string, draft: GrantDraft): UpdateRolePermissionsBody | null {
  const grants = Object.entries(draft)
    .filter(([code, scope]) => scope !== serverScopeOf(roles, roleCode, code))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([permissionCode, scope]) => ({ permissionCode, scope }));
  return grants.length === 0 ? null : { grants };
}

const BLOCK_GENERIC: TranslationKey = 'staffAccounts.assign.blocked.generic';

/** The short reason a permission cannot be granted, or a refused one was. */
export function grantBlockKey(reason: string): TranslationKey {
  const key = `staffAccounts.assign.blocked.${reason}`;
  return hasKey(key) ? key : BLOCK_GENERIC;
}

/**
 * The cached GET /roles list with `role` (a PUT / DELETE answer) swapped in by
 * code. The screen then shows what the server stored straight away, even when
 * the refetch that follows fails. A role the list does not hold, or no list
 * yet, is left as it is for the refetch.
 */
export function withRole(list: RoleListDto | undefined, role: RoleDefinitionDto): RoleListDto | undefined {
  if (list === undefined || !list.items.some((r) => r.code === role.code)) return list;
  return { ...list, items: list.items.map((r) => (r.code === role.code ? role : r)) };
}

/**
 * Generic codes a grant write answers with, worded for this screen: 403 (only a
 * Super Admin holds role.permission.edit), 404 (the role is gone), 422
 * VALIDATION_FAILED (a permission the server does not know).
 */
const GRANT_WRITE_ERROR_KEYS: Readonly<Record<string, TranslationKey>> = {
  FORBIDDEN: 'staffAccounts.assign.error.FORBIDDEN',
  NOT_FOUND: 'staffAccounts.assign.error.NOT_FOUND',
  VALIDATION_FAILED: 'staffAccounts.assign.error.VALIDATION_FAILED',
};

/**
 * The message for a failed save or reset. ROLE_LOCKED, ROLE_GRANT_NOT_ALLOWED
 * and AUTHORIZATION_UNAVAILABLE (and anything else) come from the admin error
 * catalogue (adminErrorKey); ROLE_GRANT_NOT_ALLOWED adds violationLines.
 */
export function grantWriteErrorKey(err: unknown): TranslationKey {
  if (err instanceof ApiError) {
    const key = GRANT_WRITE_ERROR_KEYS[err.problem.code];
    if (key !== undefined) return key;
  }
  return adminErrorKey(err);
}

export interface ViolationLine {
  /** The permission's description, or its code when the app does not know it. */
  permission: string;
  reasonKey: TranslationKey;
}

/** ROLE_GRANT_NOT_ALLOWED `meta.violations` in plain language; [] for anything else. */
export function violationLines(err: unknown, roles: readonly RoleDefinitionDto[]): ViolationLine[] {
  if (!(err instanceof ApiError) || err.problem.code !== 'ROLE_GRANT_NOT_ALLOWED') return [];
  const violations = err.problem.meta?.['violations'];
  if (!Array.isArray(violations)) return [];
  const catalogue = permissionCatalogue(roles);
  const lines: ViolationLine[] = [];
  for (const v of violations as unknown[]) {
    if (v === null || typeof v !== 'object') continue;
    const { permissionCode, reason } = v as { permissionCode?: unknown; reason?: unknown };
    if (typeof permissionCode !== 'string') continue;
    lines.push({
      permission: catalogue.get(permissionCode)?.description ?? permissionCode,
      reasonKey: typeof reason === 'string' ? grantBlockKey(reason) : BLOCK_GENERIC,
    });
  }
  return lines;
}
