/**
 * Roles and Assign & Access (features/workforce/workforce-roles.logic.ts), ported from the Super
 * Admin mobile tests (origin/Dev apps/mobile/src/roles/admin/tests/staff_access_grant_editor,
 * staff_assign_access_controls, staff_assign_access_writes and the roles/access parts of
 * staffAccess_mappers), plus the web-only decisions: the BR-300 gate read from docs/rbac.json,
 * the module table's display rows, and the error shape of the web auth interceptor
 * (`{ problem }`), worded through the strings file instead of a Tamil catalogue.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { AdminAccountListItemDto, RoleDefinitionDto, RoleListDto, RolePermissionGrantDto } from '../src/app/features/workforce/workforce-roles.api';
import {
  ROLE_PERMISSION_EDIT,
  accessModuleRows,
  assignPickerState,
  assignRoleOptions,
  assignUserOptions,
  canViewRoles,
  checkGrant,
  defaultScopeOf,
  editModuleDisplayRows,
  editorMode,
  filterRoles,
  grantBlockKey,
  grantDraftBody,
  grantEditorModules,
  grantWriteErrorKey,
  grantWriteErrorMessage,
  moduleIconKind,
  moduleToggle,
  readModuleDisplayRows,
  readOnlyNoteKey,
  roleCodeForAdminUser,
  roleIconKind,
  setDraftScope,
  violationLines,
  withRole,
} from '../src/app/features/workforce/workforce-roles.logic';
import { ROLES_STRINGS, rt } from '../src/app/features/workforce/workforce-roles.strings';

const rbac = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'rbac.json'), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const canOf = (role: string) => {
  const held = new Set(rbac.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));
  return (code: string) => held.has(code);
};

function grant(code: string, module: string, scope: RolePermissionGrantDto['scope'], over: Partial<RolePermissionGrantDto> = {}): RolePermissionGrantDto {
  return { code, module, description: `${code} description`, scope, predicate: null, isOverride: false, defaultScope: scope, ...over };
}

const STAFF = 'Workforce & Staff';
const PRICING = 'Market & Pricing';
const PRODUCE = 'Produce Control';
const INVENTORY = 'Inventory & Warehouse';
const REPORTS = 'Notifications & Reports';
const FARMERS = 'Farmers Management';

/** The mobile fixture, docs/rbac.json in miniature (see staff_access_grant_editor.test.ts). */
const ROLES: RoleDefinitionDto[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    level: 1,
    scopeDimension: null,
    summary: null,
    editable: false,
    overrides: [],
    permissions: [
      grant('farmer.profile.view_all', FARMERS, 'all'),
      grant('inventory.view', INVENTORY, 'all'),
      grant('listing.approve', PRODUCE, 'all'),
      grant('pricing.ceiling.set', PRICING, 'all'),
      grant('report.export', REPORTS, 'all'),
      grant('role.permission.edit', STAFF, 'all'),
    ],
  },
  {
    code: 'TOHFA_ADMIN',
    name: 'TOHFA Admin',
    level: 2,
    scopeDimension: null,
    summary: null,
    editable: true,
    overrides: [{ permissionCode: 'inventory.view', scope: 'none', defaultScope: 'all', updatedBy: null, updatedAt: null }],
    permissions: [
      grant('farmer.profile.view_all', FARMERS, 'all'),
      grant('listing.approve', PRODUCE, 'conditional', { predicate: 'NOT_OWN_LISTING' }),
    ],
  },
  {
    code: 'MAIN_WH_ADMIN',
    name: 'Main Warehouse Admin',
    level: 4,
    scopeDimension: 'warehouse_id',
    summary: null,
    editable: true,
    overrides: [],
    permissions: [grant('inventory.view', INVENTORY, 'own'), grant('report.export', REPORTS, 'view')],
  },
  {
    code: 'SUB_WH_ADMIN',
    name: 'Sub Warehouse Admin',
    level: 5,
    scopeDimension: 'warehouse_id',
    summary: null,
    editable: true,
    overrides: [],
    permissions: [grant('inventory.view', INVENTORY, 'own')],
  },
  { code: 'FARMER', name: 'Farmer', level: 6, scopeDimension: 'farmer_id', summary: null, editable: false, overrides: [], permissions: [] },
];

const allow = () => true;
const deny = () => false;

/** What the web auth interceptor throws: an Error carrying the problem+json body. */
function problem(code: string, status: number, meta?: Record<string, unknown>): Error & { problem: Record<string, unknown> } {
  return Object.assign(new Error(code), { problem: { type: 'about:blank', title: 'x', status, code, ...(meta ? { meta } : {}) } });
}

// ─── staff_access_grant_editor ─────────────────────────────────────────────

describe('BR-300 who may edit', () => {
  it('BR-300: edits only with role.permission.edit and an editable role', () => {
    assert.equal(editorMode((code) => code === ROLE_PERMISSION_EDIT, ROLES[1]), 'edit');
    assert.equal(ROLE_PERMISSION_EDIT, 'role.permission.edit');
  });

  it('BR-300: a locked role is read-only even for the editor', () => {
    assert.equal(editorMode(allow, ROLES[0]), 'locked');
    assert.equal(editorMode(allow, ROLES[4]), 'locked');
  });

  it('BR-300: a viewer without role.permission.edit is read-only, whatever the role', () => {
    assert.equal(editorMode(deny, ROLES[1]), 'noPermission');
    assert.equal(editorMode(deny, ROLES[0]), 'noPermission');
  });

  it('no role picked yet is its own state', () => {
    assert.equal(editorMode(allow, undefined), 'none');
  });

  it('BR-300 (web): with the docs/rbac.json matrix only the Super Admin edits; every other admin role reads', () => {
    assert.equal(editorMode(canOf('SUPER_ADMIN'), ROLES[1]), 'edit');
    for (const role of ['TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN']) {
      assert.equal(canViewRoles(canOf(role)), true, role);
      assert.equal(editorMode(canOf(role), ROLES[1]), 'noPermission', role);
    }
    assert.equal(canViewRoles(canOf('FARMER')), false);
    assert.equal(canViewRoles(canOf('CUSTOMER')), false);
  });

  it('BR-300 (web): the read-only note names why, as mobile readOnlyNote', () => {
    assert.equal(readOnlyNoteKey('none'), 'staffAccounts.assign.readOnly.none');
    assert.equal(readOnlyNoteKey('noPermission'), 'staffAccounts.assign.readOnly.noPermission');
    assert.equal(readOnlyNoteKey('locked'), 'staffAccounts.assign.readOnly.locked');
    assert.equal(readOnlyNoteKey('edit'), null);
    assert.equal(rt('staffAccounts.assign.readOnly.locked', { role: 'Super Admin' }), 'The permissions of Super Admin cannot be changed in the app.');
  });
});

describe('BR-300 defaults derived from GET /roles', () => {
  it('a granted row carries its default; a removal override carries it in overrides; anything else is none', () => {
    assert.equal(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'listing.approve'), 'conditional');
    assert.equal(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'inventory.view'), 'all');
    assert.equal(defaultScopeOf(ROLES, 'TOHFA_ADMIN', 'report.export'), 'none');
    assert.equal(defaultScopeOf(ROLES, 'NO_SUCH_ROLE', 'report.export'), 'none');
  });
});

describe('BR-300 privilege ceiling, mirrored from apps/api/src/rbac/grantPolicy.ts', () => {
  it('BR-300g: the default and none are always allowed', () => {
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'conditional'), null);
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'none'), null);
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'pricing.ceiling.set', 'none'), null);
  });

  it('BR-300c: SUPER_ADMIN_ONLY - a permission only the editors hold is never granted', () => {
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'pricing.ceiling.set', 'all'), 'SUPER_ADMIN_ONLY');
    assert.equal(checkGrant(ROLES, 'MAIN_WH_ADMIN', 'role.permission.edit', 'all'), 'SUPER_ADMIN_ONLY');
  });

  it('BR-300d: PREDICATE_MUST_STAY - a conditional default stays conditional or none', () => {
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'listing.approve', 'all'), 'PREDICATE_MUST_STAY');
  });

  it('BR-300e: CONDITIONAL_NOT_DEFAULT and SCOPE_NOT_IN_USE', () => {
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'inventory.view', 'conditional'), 'CONDITIONAL_NOT_DEFAULT');
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'own'), 'SCOPE_NOT_IN_USE');
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'view'), null);
  });

  it('BR-300f: DIMENSION_ESCAPE - a warehouse-confined role is not raised to all', () => {
    assert.equal(checkGrant(ROLES, 'SUB_WH_ADMIN', 'inventory.view', 'all'), 'DIMENSION_ESCAPE');
    assert.equal(checkGrant(ROLES, 'TOHFA_ADMIN', 'report.export', 'all'), null);
  });

  it('BR-300a: a locked role allows nothing', () => {
    assert.equal(checkGrant(ROLES, 'SUPER_ADMIN', 'report.export', 'none'), 'ROLE_LOCKED');
  });
});

describe('BR-300 editor rows', () => {
  const modules = grantEditorModules(ROLES, 'TOHFA_ADMIN', {});
  const row = (code: string) => modules.flatMap((m) => m.rows).find((r) => r.code === code)!;

  it('lists every permission of every module, not only the granted ones', () => {
    assert.deepEqual(modules.map((m) => m.module), [FARMERS, INVENTORY, PRODUCE, PRICING, REPORTS, STAFF]);
    assert.deepEqual(modules.find((m) => m.module === REPORTS)!.rows.map((r) => r.code), ['report.export']);
  });

  it('a removal override shows as off, overridden, with its default', () => {
    const r = row('inventory.view');
    assert.deepEqual(
      { scope: r.scope, serverScope: r.serverScope, defaultScope: r.defaultScope, isOverride: r.isOverride, changed: r.changed },
      { scope: 'none', serverScope: 'none', defaultScope: 'all', isOverride: true, changed: false },
    );
    assert.equal(r.onScope, 'all');
    assert.equal(modules.find((m) => m.module === INVENTORY)!.hasOverride, true);
  });

  it('switching on gives the default, or the narrowest scope the ceiling allows', () => {
    assert.deepEqual(row('listing.approve').legalScopes, ['conditional']);
    assert.equal(row('report.export').onScope, 'view');
    assert.deepEqual(row('report.export').legalScopes, ['view', 'all']);
  });

  it('a permission that can never be granted is blocked with its reason', () => {
    assert.equal(row('pricing.ceiling.set').onScope, null);
    assert.equal(row('pricing.ceiling.set').blockedReason, 'SUPER_ADMIN_ONLY');
    const sub = grantEditorModules(ROLES, 'SUB_WH_ADMIN', {}).flatMap((m) => m.rows);
    const farmers = sub.find((r) => r.code === 'farmer.profile.view_all')!;
    assert.equal(farmers.onScope, null);
    assert.equal(farmers.blockedReason, 'DIMENSION_ESCAPE');
    assert.equal(grantBlockKey('SUPER_ADMIN_ONLY'), 'staffAccounts.assign.blocked.SUPER_ADMIN_ONLY');
    assert.equal(grantBlockKey('SOMETHING_NEW'), 'staffAccounts.assign.blocked.generic');
  });

  it('a granted row is never blocked: removing is always allowed', () => {
    assert.equal(row('farmer.profile.view_all').blockedReason, null);
  });
});

describe('BR-300 draft and PUT body (patch-style)', () => {
  it('only rows that differ from the server are sent, ordered by code', () => {
    let draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'report.export', 'view');
    draft = setDraftScope(ROLES, 'TOHFA_ADMIN', draft, 'farmer.profile.view_all', 'none');
    assert.deepEqual(grantDraftBody(ROLES, 'TOHFA_ADMIN', draft), {
      grants: [
        { permissionCode: 'farmer.profile.view_all', scope: 'none' },
        { permissionCode: 'report.export', scope: 'view' },
      ],
    });
  });

  it('setting a row back to the server value drops it from the draft', () => {
    const draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'report.export', 'view');
    assert.deepEqual(setDraftScope(ROLES, 'TOHFA_ADMIN', draft, 'report.export', 'none'), {});
    assert.equal(grantDraftBody(ROLES, 'TOHFA_ADMIN', {}), null);
  });

  it('restoring a removed grant to its default sends the default (the server then clears the override)', () => {
    const draft = setDraftScope(ROLES, 'TOHFA_ADMIN', {}, 'inventory.view', 'all');
    assert.deepEqual(grantDraftBody(ROLES, 'TOHFA_ADMIN', draft), { grants: [{ permissionCode: 'inventory.view', scope: 'all' }] });
    const restored = grantEditorModules(ROLES, 'TOHFA_ADMIN', draft).flatMap((m) => m.rows).find((r) => r.code === 'inventory.view')!;
    assert.deepEqual({ scope: restored.scope, isOverride: restored.isOverride, changed: restored.changed }, { scope: 'all', isOverride: false, changed: true });
  });
});

describe('BR-300 module switch', () => {
  it('off removes every grant in the module', () => {
    const mod = grantEditorModules(ROLES, 'MAIN_WH_ADMIN', {}).find((m) => m.module === INVENTORY)!;
    assert.equal(mod.on, true);
    assert.deepEqual(moduleToggle(mod, false), { 'inventory.view': 'none' });
  });

  it('on restores the defaults of the module', () => {
    const mod = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === INVENTORY)!;
    assert.equal(mod.on, false);
    assert.deepEqual(moduleToggle(mod, true), { 'inventory.view': 'all' });
  });

  it('on with no default in the module grants nothing (the screen opens the list instead)', () => {
    const mod = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === REPORTS)!;
    assert.equal(moduleToggle(mod, true), null);
    const pricing = grantEditorModules(ROLES, 'TOHFA_ADMIN', {}).find((m) => m.module === PRICING)!;
    assert.equal(pricing.canTurnOn, false);
  });
});

describe('BR-300 ROLE_GRANT_NOT_ALLOWED violations', () => {
  it('names each refused permission by its description with a plain-language reason', () => {
    const err = problem('ROLE_GRANT_NOT_ALLOWED', 422, {
      roleCode: 'TOHFA_ADMIN',
      violations: [
        { permissionCode: 'pricing.ceiling.set', scope: 'all', reason: 'SUPER_ADMIN_ONLY' },
        { permissionCode: 'unknown.code', scope: 'all', reason: 'SOMETHING_NEW' },
      ],
    });
    assert.deepEqual(violationLines(err, ROLES), [
      { permission: 'pricing.ceiling.set description', reasonKey: 'staffAccounts.assign.blocked.SUPER_ADMIN_ONLY' },
      { permission: 'unknown.code', reasonKey: 'staffAccounts.assign.blocked.generic' },
    ]);
  });

  it('anything else gives no lines', () => {
    assert.deepEqual(violationLines(problem('ROLE_GRANT_NOT_ALLOWED', 422, {}), ROLES), []);
    assert.deepEqual(violationLines(problem('ROLE_GRANT_NOT_ALLOWED', 422, { violations: 'x' }), ROLES), []);
    assert.deepEqual(violationLines(new Error('x'), ROLES), []);
    assert.deepEqual(violationLines(problem('FORBIDDEN', 403), ROLES), []);
  });
});

// ─── staff_assign_access_writes ────────────────────────────────────────────

function role(code: string, over: Partial<RoleDefinitionDto> = {}): RoleDefinitionDto {
  return { code, name: code, level: 2, scopeDimension: null, summary: null, permissions: [], editable: true, overrides: [], ...over };
}

describe('BR-300 the saved role comes from the server answer', () => {
  const before: RoleListDto = { items: [role('SUPER_ADMIN', { editable: false }), role('TOHFA_ADMIN'), role('MAIN_WH_ADMIN')] };

  it('BR-300: replaces only the answered role, in place, keeping the order', () => {
    const saved = role('TOHFA_ADMIN', {
      overrides: [{ permissionCode: 'inventory.view', scope: 'none', defaultScope: 'all', updatedBy: null, updatedAt: null }],
    });
    const after = withRole(before, saved);
    assert.deepEqual(after?.items.map((r) => r.code), ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN']);
    assert.equal(after?.items[1], saved);
    assert.equal(after?.items[0], before.items[0]);
    assert.deepEqual(before.items[1]!.overrides, []);
  });

  it('BR-300: a role the list does not hold yet, or no list at all, is left to the refetch', () => {
    assert.equal(withRole(before, role('NEW_ROLE')), before);
    assert.equal(withRole(undefined, role('TOHFA_ADMIN')), undefined);
  });
});

describe('BR-300 grant write errors', () => {
  it('BR-300a: ROLE_LOCKED, BR-300c: ROLE_GRANT_NOT_ALLOWED and BR-300j: AUTHORIZATION_UNAVAILABLE use the admin error catalogue', () => {
    assert.equal(grantWriteErrorKey(problem('ROLE_LOCKED', 409)), 'admin.error.ROLE_LOCKED');
    assert.equal(grantWriteErrorKey(problem('ROLE_GRANT_NOT_ALLOWED', 422)), 'admin.error.ROLE_GRANT_NOT_ALLOWED');
    assert.equal(grantWriteErrorKey(problem('AUTHORIZATION_UNAVAILABLE', 503)), 'admin.error.AUTHORIZATION_UNAVAILABLE');
  });

  it('BR-300o / BR-300b: 403, 404 and 422 VALIDATION_FAILED say what they mean on this screen', () => {
    assert.equal(grantWriteErrorKey(problem('FORBIDDEN', 403)), 'staffAccounts.assign.error.FORBIDDEN');
    assert.equal(grantWriteErrorKey(problem('NOT_FOUND', 404)), 'staffAccounts.assign.error.NOT_FOUND');
    assert.equal(grantWriteErrorKey(problem('VALIDATION_FAILED', 422)), 'staffAccounts.assign.error.VALIDATION_FAILED');
  });

  it('anything else falls back to the shared admin mapping (customers.logic errorMessage)', () => {
    assert.equal(grantWriteErrorKey(problem('UNAUTHENTICATED', 401)), null);
    assert.equal(grantWriteErrorMessage(problem('UNAUTHENTICATED', 401)), 'Your session has ended. Please sign in again.');
    assert.equal(grantWriteErrorMessage(problem('BRAND_NEW_CODE', 500)), 'Something went wrong. Please try again.');
    assert.equal(grantWriteErrorMessage(Object.assign(new Error('offline'), { status: 0 })), 'No connection. Check your internet and try again.');
    assert.equal(grantWriteErrorMessage(new Error('boom')), 'Something went wrong. Please try again.');
  });

  it('every write error message exists, copied verbatim from the mobile catalogue', () => {
    assert.equal(grantWriteErrorMessage(problem('ROLE_LOCKED', 409)), "This role's permissions cannot be changed in the app.");
    assert.equal(grantWriteErrorMessage(problem('FORBIDDEN', 403)), 'Only a Super Admin can change role permissions. Nothing was changed.');
    for (const code of ['ROLE_LOCKED', 'ROLE_GRANT_NOT_ALLOWED', 'AUTHORIZATION_UNAVAILABLE', 'FORBIDDEN', 'NOT_FOUND', 'VALIDATION_FAILED']) {
      const key = grantWriteErrorKey(problem(code, 400));
      assert.ok(key !== null && typeof ROLES_STRINGS[key] === 'string', code);
    }
    for (const reason of ['SUPER_ADMIN_ONLY', 'PREDICATE_MUST_STAY', 'CONDITIONAL_NOT_DEFAULT', 'SCOPE_NOT_IN_USE', 'DIMENSION_ESCAPE', 'x']) {
      assert.equal(typeof ROLES_STRINGS[grantBlockKey(reason)], 'string', reason);
    }
  });
});

// ─── staff_assign_access_controls ──────────────────────────────────────────

const PICK_ROLES: RoleDefinitionDto[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', level: 1, scopeDimension: null, summary: null, permissions: [], editable: false, overrides: [] },
  { code: 'TOHFA_ADMIN', name: 'TOHFA Admin', level: 2, scopeDimension: null, summary: null, permissions: [], editable: false, overrides: [] },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 4, scopeDimension: 'warehouse_id', summary: null, permissions: [], editable: false, overrides: [] },
];

function admin(over: Partial<AdminAccountListItemDto> = {}): AdminAccountListItemDto {
  return { id: 'u1', fullName: 'Meena V', email: null, roleCode: 'TOHFA_ADMIN', roles: ['TOHFA_ADMIN'], status: 'ACTIVE', zones: [], ...over };
}

describe('BR-109 Assign & Access selectors', () => {
  it('a picked admin user opens on their own role', () => {
    assert.equal(roleCodeForAdminUser(admin(), PICK_ROLES), 'TOHFA_ADMIN');
  });

  it('falls back to the highest-authority known role when roleCode has no definition', () => {
    assert.equal(roleCodeForAdminUser(admin({ roleCode: 'GONE', roles: ['MAIN_WH_ADMIN', 'TOHFA_ADMIN'] }), PICK_ROLES), 'TOHFA_ADMIN');
    assert.equal(roleCodeForAdminUser(admin({ roleCode: 'GONE', roles: ['GONE'] }), PICK_ROLES), undefined);
  });

  it('role options carry the definitions in server order with the selection marked', () => {
    assert.deepEqual(assignRoleOptions(PICK_ROLES, 'MAIN_WH_ADMIN'), [
      { value: 'SUPER_ADMIN', label: 'Super Admin', selected: false, disabled: false },
      { value: 'TOHFA_ADMIN', label: 'TOHFA Admin', selected: false, disabled: false },
      { value: 'MAIN_WH_ADMIN', label: 'Main Warehouse Admin', selected: true, disabled: false },
    ]);
  });

  it('user options name each admin with the name of their role', () => {
    const rows = assignUserOptions([admin(), admin({ id: 'u2', fullName: 'Ravi', roleCode: 'X', roles: ['X'] })], PICK_ROLES, 'u2');
    assert.deepEqual(rows, [
      { value: 'u1', name: 'Meena V', roleName: 'TOHFA Admin', selected: false },
      { value: 'u2', name: 'Ravi', roleName: 'X', selected: true },
    ]);
    assert.equal(rt('staffAccounts.assign.userOption', { name: 'Ravi', role: 'X' }), 'Ravi · X');
  });

  it('a select opens only once its options are loaded; loading, failure and empty are told apart', () => {
    assert.equal(assignPickerState({ loading: true, failed: false, count: 0 }), 'loading');
    assert.equal(assignPickerState({ loading: false, failed: true, count: 0 }), 'failed');
    assert.equal(assignPickerState({ loading: false, failed: false, count: 0 }), 'empty');
    assert.equal(assignPickerState({ loading: false, failed: false, count: 3 }), 'ready');
    assert.equal(assignPickerState({ loading: true, failed: true, count: 3 }), 'ready');
  });
});

// ─── staffAccess_mappers (roles / access parts) ────────────────────────────

describe('BR-109 role definitions', () => {
  const roles: RoleDefinitionDto[] = [
    {
      code: 'MAIN_WH_ADMIN',
      name: 'Main Warehouse Admin',
      level: 4,
      scopeDimension: 'warehouse_id',
      summary: 'Runs the main warehouse',
      editable: true,
      overrides: [],
      permissions: [grant('admin.staff.list_view', STAFF, 'own')],
    },
    {
      code: 'SUPER_ADMIN',
      name: 'Super Admin',
      level: 1,
      scopeDimension: null,
      summary: null,
      editable: false,
      overrides: [],
      permissions: [grant('farmer.profile.view_all', FARMERS, 'all'), grant('admin.staff.list_view', STAFF, 'all')],
    },
  ];

  it('BR-109: Roles and Assign Access need role.definition.view', () => {
    assert.equal(canViewRoles((code) => code === 'role.definition.view'), true);
    assert.equal(canViewRoles(deny), false);
  });

  it('lists every module any role holds, with access only where the selected role has grants', () => {
    const rows = accessModuleRows(roles, 'MAIN_WH_ADMIN');
    assert.deepEqual(rows.map((r) => [r.index, r.module, r.grants.length]), [
      [1, STAFF, 1],
      [2, FARMERS, 0],
    ]);
    assert.ok(accessModuleRows(roles, undefined).every((r) => r.grants.length === 0));
  });

  it('searches name and summary', () => {
    assert.deepEqual(filterRoles(roles, 'main warehouse').map((r) => r.code), ['MAIN_WH_ADMIN']);
    assert.deepEqual(filterRoles(roles, 'runs THE').map((r) => r.code), ['MAIN_WH_ADMIN']);
    assert.equal(filterRoles(roles, '  ').length, 2);
  });

  it('each role and module gets its design icon; unknown ones a plain one', () => {
    assert.equal(roleIconKind('SUPER_ADMIN'), 'crown');
    assert.equal(roleIconKind('SUB_WH_ADMIN'), 'subWarehouse');
    assert.equal(roleIconKind('CUSTOMER'), 'customer');
    assert.equal(roleIconKind('NEW_ROLE'), 'generic');
    assert.equal(moduleIconKind('Workforce & Staff'), 'idCard');
    assert.equal(moduleIconKind('Pest Management'), 'leaf');
    assert.equal(moduleIconKind('Something new'), 'generic');
  });

  // ─── web-only: the module table's display rows ───────────────────────────

  it('read rows: the codes count, or the dash and a closed Permissions list where the role holds nothing', () => {
    const display = readModuleDisplayRows(accessModuleRows(roles, 'MAIN_WH_ADMIN'));
    assert.deepEqual(display, [
      { index: 1, module: STAFF, icon: 'idCard', permLabel: '1 codes', permEnabled: true, accessOn: true, override: false },
      { index: 2, module: FARMERS, icon: 'users', permLabel: '—', permEnabled: false, accessOn: false, override: false },
    ]);
  });

  it('read rows flag a module holding an in-app override (the mobile "Custom" badge)', () => {
    const withOverride: RoleDefinitionDto[] = [
      role('TOHFA_ADMIN', { permissions: [grant('report.export', REPORTS, 'all', { isOverride: true, defaultScope: 'view' })] }),
    ];
    assert.equal(readModuleDisplayRows(accessModuleRows(withOverride, 'TOHFA_ADMIN'))[0]!.override, true);
  });

  it('edit rows: count of granted rows after the draft; the switch is closed while busy or when nothing can be turned on', () => {
    const modules = grantEditorModules(ROLES, 'TOHFA_ADMIN', {});
    const rows = editModuleDisplayRows(modules, false);
    const pricing = rows.find((r) => r.module === PRICING)!;
    assert.deepEqual(pricing, {
      index: 4,
      module: PRICING,
      icon: 'rupee',
      permLabel: '—',
      permEnabled: true,
      accessOn: false,
      override: false,
      changed: false,
      switchDisabled: true,
    });
    const farmers = rows.find((r) => r.module === FARMERS)!;
    assert.equal(farmers.permLabel, '1 codes');
    assert.equal(farmers.switchDisabled, false);
    assert.equal(rows.find((r) => r.module === INVENTORY)!.override, true);
    assert.ok(editModuleDisplayRows(modules, true).every((r) => r.switchDisabled));
  });
});
