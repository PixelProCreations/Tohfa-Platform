/**
 * Pure logic of the Roles and Assign & Access views, ported rule for rule from the Super Admin
 * mobile StaffFlow (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/
 * accessMappers.ts, the roles / access part, and accessGrantEditor.ts, BR-300). No Angular, so
 * `node --test` covers it (test/workforce-roles.logic.test.ts).
 *
 * Codes (docs/rbac.json; display only, the server enforces both again, CLAUDE.md 2.1):
 *   role.definition.view  Roles and Assign Access read GET /roles and the admin directory
 *   role.permission.edit  BR-300 grant edits (PUT / DELETE), SUPER_ADMIN only
 *
 * Role codes below are display lookups for definitions the server returned; they never decide
 * what the viewer may do. The privilege ceiling mirrors apps/api/src/rbac/grantPolicy.ts
 * `checkGrant` so the screen never OFFERS a scope the server would refuse; it is a convenience,
 * the server checks again and its 422 ROLE_GRANT_NOT_ALLOWED `meta.violations` are shown as they
 * come (violationLines).
 *
 * Web-only: a failed write arrives as the auth interceptor's ApiError (`{ problem }`), and the
 * module table's rows are computed here (readModuleDisplayRows / editModuleDisplayRows) so the
 * component template only draws them.
 */
import { errorMessage } from '../customers/customers.logic';
import type {
  AdminAccountListItemDto,
  GrantScope,
  GrantViolationReason,
  RoleDefinitionDto,
  RoleListDto,
  RolePermissionGrantDto,
  UpdateRolePermissionsBody,
} from './workforce-roles.api';
import { STAFF_CODES, type PermissionCheck } from './workforce.logic';
import { WORKFORCE_STRINGS } from './workforce.strings';
import { hasRolesKey, rt, type RolesStringKey } from './workforce-roles.strings';

const DASH = WORKFORCE_STRINGS['staff.common.none'];

export function canViewRoles(can: PermissionCheck): boolean {
  return can(STAFF_CODES.roleView);
}

// ─── Roles ────────────────────────────────────────────────────────────────

export type RoleIconKind = 'crown' | 'bank' | 'shield' | 'mainWarehouse' | 'subWarehouse' | 'farmer' | 'customer' | 'generic';

const ROLE_ICON: Readonly<Record<string, RoleIconKind>> = {
  SUPER_ADMIN: 'crown',
  TOHFA_ADMIN: 'bank',
  FARMER_ADMIN: 'shield',
  MAIN_WH_ADMIN: 'mainWarehouse',
  SUB_WH_ADMIN: 'subWarehouse',
  FARMER: 'farmer',
  CUSTOMER: 'customer',
};

/** Which design icon a role definition from the server gets (unknown codes get a plain one). */
export function roleIconKind(code: string): RoleIconKind {
  return ROLE_ICON[code] ?? 'generic';
}

/** Web: the Material Symbol drawn for each mobile role icon. */
export const ROLE_ICON_SYMBOL: Readonly<Record<RoleIconKind, string>> = {
  crown: 'workspace_premium',
  bank: 'account_balance',
  shield: 'shield_person',
  mainWarehouse: 'warehouse',
  subWarehouse: 'store',
  farmer: 'agriculture',
  customer: 'shopping_cart',
  generic: 'person',
};

/** Search over name and summary, as the design's search bar. */
export function filterRoles(roles: readonly RoleDefinitionDto[], query: string): RoleDefinitionDto[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...roles];
  return roles.filter((r) => r.name.toLowerCase().includes(q) || (r.summary ?? '').toLowerCase().includes(q));
}

// ─── Module permissions (read-only table) ──────────────────────────────────

export interface ModuleRow {
  /** 1-based, the table's # column. */
  index: number;
  module: string;
  grants: RolePermissionGrantDto[];
}

/**
 * The Assign Access table: one row per module any role is granted something in (first-seen
 * order over the role list), each with the selected role's grants in it. A module the role holds
 * nothing in has no grants (access off).
 */
export function accessModuleRows(roles: readonly RoleDefinitionDto[], roleCode: string | undefined): ModuleRow[] {
  const selected = roles.find((r) => r.code === roleCode);
  const byModule = new Map<string, RolePermissionGrantDto[]>();
  for (const role of roles) {
    for (const grant of role.permissions) {
      if (!byModule.has(grant.module)) byModule.set(grant.module, []);
    }
  }
  for (const grant of selected?.permissions ?? []) byModule.get(grant.module)?.push(grant);
  return [...byModule.entries()].map(([module, grants], i) => ({ index: i + 1, module, grants }));
}

export type ModuleIconKind =
  | 'grid'
  | 'users'
  | 'produce'
  | 'audit'
  | 'leaf'
  | 'rupee'
  | 'cart'
  | 'sales'
  | 'warehouse'
  | 'finance'
  | 'bell'
  | 'idCard'
  | 'gear'
  | 'generic';

const MODULE_ICON: Readonly<Record<string, ModuleIconKind>> = {
  'Farmers Management': 'users',
  'Produce Control': 'produce',
  'Audit Management': 'audit',
  'Inputs & Pest Management': 'leaf',
  'Pest Management': 'leaf',
  'Market & Pricing': 'rupee',
  'Purchase Management': 'cart',
  'Sales Management': 'sales',
  'Customers Management': 'users',
  'Inventory & Warehouse': 'warehouse',
  'Reserve & Allocation': 'warehouse',
  'Accounts & Finance': 'finance',
  'Notifications & Reports': 'bell',
  'Workforce & Staff': 'idCard',
  'Settings & Profile': 'gear',
  'Authentication & Onboarding': 'grid',
};

export function moduleIconKind(module: string): ModuleIconKind {
  return MODULE_ICON[module] ?? 'generic';
}

/** Web: the Material Symbol drawn for each mobile module icon. */
export const MODULE_ICON_SYMBOL: Readonly<Record<ModuleIconKind, string>> = {
  grid: 'grid_view',
  users: 'group',
  produce: 'local_shipping',
  audit: 'event_available',
  leaf: 'eco',
  rupee: 'currency_rupee',
  cart: 'shopping_cart',
  sales: 'shopping_bag',
  warehouse: 'warehouse',
  finance: 'account_balance_wallet',
  bell: 'notifications',
  idCard: 'badge',
  gear: 'settings',
  generic: 'description',
};

// ─── Assign Access selectors ──────────────────────────────────────────────

/**
 * The role an admin user is shown with: their highest role (`roleCode`) when the server has its
 * definition, else the highest-authority (lowest level) of their other roles that has one, else none.
 */
export function roleCodeForAdminUser(
  user: Pick<AdminAccountListItemDto, 'roleCode' | 'roles'>,
  roles: readonly RoleDefinitionDto[],
): string | undefined {
  if (roles.some((r) => r.code === user.roleCode)) return user.roleCode;
  const held = roles.filter((r) => user.roles.includes(r.code)).sort((a, b) => a.level - b.level);
  return held[0]?.code;
}

export interface OptionRow {
  value: string;
  label: string;
  selected: boolean;
  disabled: boolean;
}

/** The Assign Role select: every role definition, in the server's order. */
export function assignRoleOptions(roles: readonly RoleDefinitionDto[], selectedCode: string | undefined): OptionRow[] {
  return roles.map((r) => ({ value: r.code, label: r.name, selected: r.code === selectedCode, disabled: false }));
}

export interface AssignUserOption {
  value: string;
  name: string;
  /** The role definition's name, or the raw code when the server has no definition for it. */
  roleName: string;
  selected: boolean;
}

/** The Select Admin User select: the admin directory (GET /admin/accounts). */
export function assignUserOptions(
  admins: readonly AdminAccountListItemDto[],
  roles: readonly RoleDefinitionDto[],
  selectedId: string | undefined,
): AssignUserOption[] {
  return admins.map((a) => {
    const code = roleCodeForAdminUser(a, roles);
    const roleName = roles.find((r) => r.code === code)?.name ?? a.roleCode;
    return { value: a.id, name: a.fullName, roleName, selected: a.id === selectedId };
  });
}

export type AssignPickerState = 'loading' | 'failed' | 'empty' | 'ready';

/**
 * Whether a select can open. Options already loaded stay pickable even while a later page loads
 * or a refresh fails; otherwise the select says why it is closed instead of ignoring the click.
 */
export function assignPickerState(input: { loading: boolean; failed: boolean; count: number }): AssignPickerState {
  if (input.count > 0) return 'ready';
  if (input.loading) return 'loading';
  if (input.failed) return 'failed';
  return 'empty';
}

// ─── BR-300 grant editor (accessGrantEditor.ts) ────────────────────────────

/** docs/rbac.json: the permission that guards grant editing (SUPER_ADMIN only). */
export const ROLE_PERMISSION_EDIT = STAFF_CODES.roleEdit;

/** Why a role's grants are read-only on this screen, or that they can be edited. */
export type EditorMode = 'none' | 'noPermission' | 'locked' | 'edit';

/**
 * Edit only when the viewer holds role.permission.edit AND the server says the role is
 * `editable` (SUPER_ADMIN, FARMER and CUSTOMER are locked, BR-300 item 3).
 */
export function editorMode(can: PermissionCheck, role: RoleDefinitionDto | undefined): EditorMode {
  if (role === undefined) return 'none';
  if (!can(ROLE_PERMISSION_EDIT)) return 'noPermission';
  return role.editable ? 'edit' : 'locked';
}

/** Mobile readOnlyNote: why the table is read-only, or null when the viewer can edit. */
export function readOnlyNoteKey(mode: EditorMode): RolesStringKey | null {
  switch (mode) {
    case 'none':
      return 'staffAccounts.assign.readOnly.none';
    case 'noPermission':
      return 'staffAccounts.assign.readOnly.noPermission';
    case 'locked':
      return 'staffAccounts.assign.readOnly.locked';
    default:
      return null;
  }
}

export const SCOPE_LABEL: Readonly<Record<GrantScope, RolesStringKey>> = {
  all: 'staffAccess.scope.all',
  own: 'staffAccess.scope.own',
  view: 'staffAccess.scope.view',
  conditional: 'staffAccess.scope.conditional',
  none: 'staffAccounts.assign.scope.none',
};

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
 * Null when `roleCode` may hold `permissionCode` at `scope`; otherwise the first BR-300 rule it
 * breaks, in the server's order. The default and `none` are always allowed for an editable role.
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
 * The order scopes are offered in: read-only first, then own rows, then everything;
 * `conditional` is only ever legal where it is the default. Switching a row on picks its
 * default, else the first legal one here.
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
 * The editor table: one module per module any role holds something in (in the order first seen
 * over the role list, as accessModuleRows), each with EVERY permission of that module (sorted by
 * code), so a grant the role does not hold yet can be switched on.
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
 * The module Access switch. Off removes every grant in the module; on restores the role's
 * defaults there. On with no default in the module is null: the screen then opens the module's
 * list so the admin picks what to grant, instead of granting a whole module at once.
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
 * The PUT body (patch-style, BR-300 item 6): only rows that differ from the server, ordered by
 * code. Null when there is nothing to save.
 */
export function grantDraftBody(roles: readonly RoleDefinitionDto[], roleCode: string, draft: GrantDraft): UpdateRolePermissionsBody | null {
  const grants = Object.entries(draft)
    .filter(([code, scope]) => scope !== serverScopeOf(roles, roleCode, code))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([permissionCode, scope]) => ({ permissionCode, scope }));
  return grants.length === 0 ? null : { grants };
}

const BLOCK_GENERIC: RolesStringKey = 'staffAccounts.assign.blocked.generic';

/** The short reason a permission cannot be granted, or a refused one was. */
export function grantBlockKey(reason: string): RolesStringKey {
  const key = `staffAccounts.assign.blocked.${reason}`;
  return hasRolesKey(key) ? key : BLOCK_GENERIC;
}

/**
 * The cached GET /roles list with `role` (a PUT / DELETE answer) swapped in by code, so the
 * screen shows what the server stored straight away, even when the refetch that follows fails.
 * A role the list does not hold, or no list yet, is left as it is for the refetch.
 */
export function withRole(list: RoleListDto | undefined, role: RoleDefinitionDto): RoleListDto | undefined {
  if (list === undefined || !list.items.some((r) => r.code === role.code)) return list;
  return { ...list, items: list.items.map((r) => (r.code === role.code ? role : r)) };
}

interface ProblemLike {
  code?: unknown;
  meta?: unknown;
}

function problemOf(err: unknown): ProblemLike | null {
  if (err === null || typeof err !== 'object') return null;
  const p = (err as { problem?: unknown }).problem;
  return p !== null && typeof p === 'object' ? (p as ProblemLike) : null;
}

/**
 * Codes a grant write answers with, worded for this screen: 403 (only a Super Admin holds
 * role.permission.edit), 404 (the role is gone), 422 VALIDATION_FAILED (an unknown permission),
 * and the admin error catalogue's ROLE_LOCKED, ROLE_GRANT_NOT_ALLOWED, AUTHORIZATION_UNAVAILABLE.
 */
const GRANT_WRITE_ERROR_KEYS: Readonly<Record<string, RolesStringKey>> = {
  FORBIDDEN: 'staffAccounts.assign.error.FORBIDDEN',
  NOT_FOUND: 'staffAccounts.assign.error.NOT_FOUND',
  VALIDATION_FAILED: 'staffAccounts.assign.error.VALIDATION_FAILED',
  ROLE_LOCKED: 'admin.error.ROLE_LOCKED',
  ROLE_GRANT_NOT_ALLOWED: 'admin.error.ROLE_GRANT_NOT_ALLOWED',
  AUTHORIZATION_UNAVAILABLE: 'admin.error.AUTHORIZATION_UNAVAILABLE',
};

/** The screen's own key for a failed save or reset; null means the shared admin mapping words it. */
export function grantWriteErrorKey(err: unknown): RolesStringKey | null {
  const code = problemOf(err)?.code;
  return typeof code === 'string' ? (GRANT_WRITE_ERROR_KEYS[code] ?? null) : null;
}

/** The message for a failed save or reset (violationLines adds ROLE_GRANT_NOT_ALLOWED's details). */
export function grantWriteErrorMessage(err: unknown): string {
  const key = grantWriteErrorKey(err);
  return key === null ? errorMessage(err) : rt(key);
}

export interface ViolationLine {
  /** The permission's description, or its code when the app does not know it. */
  permission: string;
  reasonKey: RolesStringKey;
}

/** ROLE_GRANT_NOT_ALLOWED `meta.violations` in plain language; [] for anything else. */
export function violationLines(err: unknown, roles: readonly RoleDefinitionDto[]): ViolationLine[] {
  const problem = problemOf(err);
  if (problem?.code !== 'ROLE_GRANT_NOT_ALLOWED') return [];
  const meta = problem.meta;
  const violations = meta !== null && typeof meta === 'object' ? (meta as Record<string, unknown>)['violations'] : undefined;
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

// ─── Web: the module table's display rows ──────────────────────────────────

export interface ModuleDisplayRow {
  index: number;
  module: string;
  icon: ModuleIconKind;
  /** "N codes", or the dash when nothing is granted. */
  permLabel: string;
  /** Whether the Permissions list opens. */
  permEnabled: boolean;
  /** The Access switch. */
  accessOn: boolean;
  /** The "Custom" badge: an in-app override in this module. */
  override: boolean;
}

export interface EditModuleDisplayRow extends ModuleDisplayRow {
  /** The "Unsaved" badge. */
  changed: boolean;
  switchDisabled: boolean;
}

function codesLabel(count: number): string {
  return count > 0 ? rt('staffAccess.assign.codes', { count: String(count) }) : DASH;
}

/** Read-only (locked role or no role.permission.edit): the switch only shows the role's grants. */
export function readModuleDisplayRows(rows: readonly ModuleRow[]): ModuleDisplayRow[] {
  return rows.map((row) => {
    const granted = row.grants.length > 0;
    return {
      index: row.index,
      module: row.module,
      icon: moduleIconKind(row.module),
      permLabel: codesLabel(row.grants.length),
      permEnabled: granted,
      accessOn: granted,
      override: row.grants.some((g) => g.isOverride),
    };
  });
}

/** Edit mode: the list always opens; the switch is closed while busy or when nothing can be turned on. */
export function editModuleDisplayRows(modules: readonly GrantModule[], busy: boolean): EditModuleDisplayRow[] {
  return modules.map((mod) => ({
    index: mod.index,
    module: mod.module,
    icon: moduleIconKind(mod.module),
    permLabel: codesLabel(mod.rows.filter((r) => r.scope !== 'none').length),
    permEnabled: true,
    accessOn: mod.on,
    override: mod.hasOverride,
    changed: mod.changed,
    switchDisabled: busy || (!mod.on && !mod.canTurnOn),
  }));
}
