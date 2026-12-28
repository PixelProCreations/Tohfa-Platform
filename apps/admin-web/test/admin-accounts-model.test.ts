/**
 * Admin Accounts pure decisions (features/admin-accounts/admin-accounts.logic.ts). Run with
 * `npm run test:unit`.
 *
 * Ported from the Super Admin mobile tests (origin/Dev: apps/mobile/src/roles/admin/tests/
 * admin_accounts_model.test.ts and create_admin_model.test.ts): which actions a row offers and
 * which roles the create form offers, decided from docs/rbac.json data (the /auth/me codes and the
 * GET /roles grants), never from a role name compared in the client.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_ACCOUNT_CODES,
  ADMIN_REACTIVATION_ROUTE_EXISTS,
  actorRoleOf,
  buildCreateRequest,
  canCreateAnyAdmin,
  canOpenAdminDirectory,
  defaultRoleKey,
  disableDecision,
  disableOffer,
  editZonesAllowed,
  permissionMatrix,
  promotionActions,
  roleLevelOf,
  roleOptions,
  zoneEditPlan,
  zonePickerRows,
  type CreateRoleKey,
  type PermissionCheck,
  type RoleDefinitionLike,
} from '../src/app/features/admin-accounts/admin-accounts.logic';

const makeCan = (codes: readonly string[]): PermissionCheck => (code) => codes.includes(code);

const grant = (code: string, scope: 'all' | 'own' | 'view' | 'conditional', predicate: string | null = null) => ({
  code,
  module: code.split('.')[0]!,
  description: `${code} description`,
  scope,
  predicate,
});

const ROLES: RoleDefinitionLike[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', level: 1, permissions: [grant('admin.account.disable', 'all'), grant('role.definition.view', 'all')] },
  {
    code: 'TOHFA_ADMIN',
    name: 'TOHFA Admin',
    level: 2,
    permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'all')],
  },
  {
    code: 'FARMER_ADMIN',
    name: 'Farmer Admin',
    level: 3,
    permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'view')],
  },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 3, permissions: [grant('role.definition.view', 'view')] },
  { code: 'SUB_WH_ADMIN', name: 'Sub Warehouse Admin', level: 4, permissions: [grant('role.definition.view', 'view')] },
  { code: 'FARMER', name: 'Farmer', level: 5, permissions: [] },
];

const ME = 'me-0000';
const target = (roles: string[], status: 'ACTIVE' | 'PENDING' | 'DISABLED' = 'ACTIVE', id = 'other-1') => ({ id, roles, status });

describe('admin accounts model', () => {
  it('opens the directory on either code of GET /admin/accounts (x-permission-any-of)', () => {
    assert.equal(canOpenAdminDirectory(makeCan(['admin.staff.list_view'])), true);
    assert.equal(canOpenAdminDirectory(makeCan(['role.definition.view'])), true);
    assert.equal(canOpenAdminDirectory(makeCan([])), false);
  });

  it('BR-28: offers Create only with some admin.<role>.create code', () => {
    assert.equal(canCreateAnyAdmin(makeCan(['admin.sub_wh_admin.create'])), true);
    assert.equal(canCreateAnyAdmin(makeCan(['admin.staff.list_view', 'role.definition.view'])), false);
  });

  it('picks the highest-authority role the account holds from the server definitions', () => {
    assert.equal(actorRoleOf(['FARMER', 'FARMER_ADMIN'], ROLES)?.code, 'FARMER_ADMIN');
    assert.equal(actorRoleOf(['UNKNOWN'], ROLES), undefined);
    assert.equal(roleLevelOf(['SUB_WH_ADMIN', 'TOHFA_ADMIN'], ROLES), 2);
    assert.equal(roleLevelOf([], ROLES), undefined);
  });

  it('BR-110: no disable without admin.account.disable', () => {
    const d = disableDecision({ can: makeCan([]), actorUserId: ME, actorRoles: ['MAIN_WH_ADMIN'], roles: ROLES, target: target(['SUB_WH_ADMIN']) });
    assert.deepEqual(d, { allowed: false, reason: 'noGrant' });
  });

  it('BR-110: never offers disabling your own account', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['SUPER_ADMIN'], 'ACTIVE', ME),
    });
    assert.deepEqual(d, { allowed: false, reason: 'self' });
  });

  it('BR-110: a DISABLED account offers no disable and there is no re-enable', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['TOHFA_ADMIN'], 'DISABLED'),
    });
    assert.deepEqual(d, { allowed: false, reason: 'alreadyDisabled' });
    assert.equal(ADMIN_REACTIVATION_ROUTE_EXISTS, false);
  });

  it('BR-110: an `all` grant may disable any other admin, including another Super Admin', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['SUPER_ADMIN']),
    });
    assert.deepEqual(d, { allowed: true });
  });

  it('BR-110: LOWER_ROLES_ONLY allows only a strictly lower target', () => {
    const can = makeCan([ADMIN_ACCOUNT_CODES.disable]);
    const as = (actorRoles: string[], roles: string[]) => disableDecision({ can, actorUserId: ME, actorRoles, roles: ROLES, target: target(roles) });
    assert.deepEqual(as(['TOHFA_ADMIN'], ['FARMER_ADMIN']), { allowed: true });
    assert.deepEqual(as(['TOHFA_ADMIN'], ['SUB_WH_ADMIN']), { allowed: true });
    assert.deepEqual(as(['TOHFA_ADMIN'], ['TOHFA_ADMIN']), { allowed: false, reason: 'notLower' });
    assert.deepEqual(as(['TOHFA_ADMIN'], ['SUPER_ADMIN']), { allowed: false, reason: 'notLower' });
    assert.deepEqual(as(['FARMER_ADMIN'], ['SUB_WH_ADMIN']), { allowed: true });
    assert.deepEqual(as(['FARMER_ADMIN'], ['MAIN_WH_ADMIN']), { allowed: false, reason: 'notLower' });
  });

  it('BR-110: fails closed while the role definitions are unknown', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['TOHFA_ADMIN'],
      roles: [],
      target: target(['SUB_WH_ADMIN']),
    });
    assert.deepEqual(d, { allowed: false, reason: 'unknown' });
  });

  it('BR-113: zones are editable only on a Farmer Admin, only with assign_zones', () => {
    const can = makeCan([ADMIN_ACCOUNT_CODES.assignZones]);
    assert.equal(editZonesAllowed(can, target(['FARMER_ADMIN'])), true);
    assert.equal(editZonesAllowed(can, target(['TOHFA_ADMIN'])), false);
    assert.equal(editZonesAllowed(makeCan([]), target(['FARMER_ADMIN'])), false);
  });

  it('BR-114: promotion decisions need their own codes', () => {
    assert.deepEqual(promotionActions(makeCan(['admin.promotion.view'])), { view: true, approve: false, reject: false });
    assert.deepEqual(promotionActions(makeCan(['admin.promotion.view', 'admin.promotion.approve', 'admin.promotion.reject'])), {
      view: true,
      approve: true,
      reject: true,
    });
  });

  it('BR-109: the permission matrix is built from the server grants, grouped by module, none omitted as a dash', () => {
    const m = permissionMatrix(ROLES);
    assert.deepEqual(m.roleCodes, ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN', 'FARMER']);
    const disable = m.rows.find((r) => r.code === 'admin.account.disable')!;
    assert.equal(disable.module, 'admin');
    assert.deepEqual(disable.cells['SUPER_ADMIN'], { scope: 'all', predicate: null });
    assert.deepEqual(disable.cells['TOHFA_ADMIN'], { scope: 'conditional', predicate: 'LOWER_ROLES_ONLY' });
    assert.equal(disable.cells['MAIN_WH_ADMIN'], null);
    assert.deepEqual(
      m.rows.map((r) => r.code),
      ['admin.account.disable', 'role.definition.view'],
    );
  });
});

// ─── create_admin_model.test.ts ──────────────────────────────────────────────

const ZONE_A = '11111111-1111-4111-8111-111111111111';
const ZONE_B = '22222222-2222-4222-8222-222222222222';
const ZONE_C = '33333333-3333-4333-8333-333333333333';
const WH = '44444444-4444-4444-8444-444444444444';

const SUPER = makeCan([
  'admin.super_admin.create',
  'admin.tohfa_admin.create',
  'admin.farmer_admin.create',
  'admin.main_wh_admin.create',
  'admin.sub_wh_admin.create',
  'zone.view',
]);
const TOHFA = makeCan(['admin.farmer_admin.create', 'admin.sub_wh_admin.create', 'zone.view']);
const MAIN = makeCan(['admin.sub_wh_admin.create', 'zone.view']);
const NONE = makeCan([]);

function allowedKeys(can: PermissionCheck): CreateRoleKey[] {
  return roleOptions(can)
    .filter((o) => o.allowed)
    .map((o) => o.key);
}

describe('roleOptions: one option per creatable role, gated on its own create code', () => {
  it('BR-28: Super Admin may create SA, TA, FA, MW and SW', () => {
    assert.deepEqual(allowedKeys(SUPER), ['SA', 'TA', 'FA', 'MW', 'SW']);
  });

  it('BR-28: TOHFA Admin may create FA and SW only', () => {
    assert.deepEqual(allowedKeys(TOHFA), ['FA', 'SW']);
  });

  it('BR-28: Main Warehouse Admin may create SW only', () => {
    assert.deepEqual(allowedKeys(MAIN), ['SW']);
  });

  it('BR-28: with no permissions every role is unavailable (fail closed)', () => {
    assert.deepEqual(allowedKeys(NONE), []);
  });

  it('BR-28: MAIN_WH_ADMIN is offered, created through /admin/accounts with admin.main_wh_admin.create and no binding', () => {
    const mw = roleOptions(SUPER).find((o) => o.key === 'MW')!;
    assert.equal(mw.apiRole, 'MAIN_WH_ADMIN');
    assert.equal(mw.createCode, 'admin.main_wh_admin.create');
    assert.equal(mw.needsZone, false);
    assert.equal(mw.needsWarehouse, false);
    assert.equal(mw.endpoint, 'account');
  });

  it('BR-81: SW goes through /admin/sub-warehouse-admins and needs a warehouse', () => {
    const sw = roleOptions(SUPER).find((o) => o.key === 'SW')!;
    assert.equal(sw.apiRole, 'SUB_WH_ADMIN');
    assert.equal(sw.endpoint, 'subAdmin');
    assert.equal(sw.needsWarehouse, true);
    assert.equal(sw.needsZone, false);
  });

  it('BR-112: FA needs a zone; without zone.view it is blocked (the picker cannot be filled), not hidden', () => {
    const withView = roleOptions(SUPER).find((o) => o.key === 'FA')!;
    assert.equal(withView.needsZone, true);
    assert.equal(withView.allowed, true);
    assert.equal(withView.blocked, null);
    const noView = roleOptions(makeCan(['admin.farmer_admin.create'])).find((o) => o.key === 'FA')!;
    assert.equal(noView.allowed, true);
    assert.equal(noView.blocked, 'noZoneView');
  });

  it('every option carries a strings key for its label, never an English name', () => {
    for (const o of roleOptions(SUPER)) assert.equal(o.labelKey, `adminAccountCreate.role.${o.key}`);
  });
});

describe('defaultRoleKey: the lowest-authority role the caller may create and send', () => {
  it('BR-28: SW for Super, TOHFA and Main', () => {
    assert.equal(defaultRoleKey(roleOptions(SUPER)), 'SW');
    assert.equal(defaultRoleKey(roleOptions(TOHFA)), 'SW');
    assert.equal(defaultRoleKey(roleOptions(MAIN)), 'SW');
  });

  it('BR-28: FA when it is the only grant; null when nothing is allowed', () => {
    assert.equal(defaultRoleKey(roleOptions(makeCan(['admin.farmer_admin.create', 'zone.view']))), 'FA');
    assert.equal(defaultRoleKey(roleOptions(NONE)), null);
  });
});

describe('buildCreateRequest: the exact body each endpoint accepts, or why not', () => {
  const base = { fullName: '  Meena V ', mobile: '98765 43210', zoneId: undefined, warehouseId: undefined };

  it('BR-112: SA / TA / MW send role, trimmed name and E.164 mobile, and never a zone', () => {
    for (const [role, apiRole] of [
      ['SA', 'SUPER_ADMIN'],
      ['TA', 'TOHFA_ADMIN'],
      ['MW', 'MAIN_WH_ADMIN'],
    ] as const) {
      assert.deepEqual(buildCreateRequest({ ...base, role, zoneId: ZONE_A, warehouseId: WH }), {
        kind: 'account',
        body: { role: apiRole, fullName: 'Meena V', mobile: '+919876543210' },
      });
    }
  });

  it('BR-112: FA sends exactly one zoneId', () => {
    assert.deepEqual(buildCreateRequest({ ...base, role: 'FA', zoneId: ZONE_A }), {
      kind: 'account',
      body: { role: 'FARMER_ADMIN', fullName: 'Meena V', mobile: '+919876543210', zoneId: ZONE_A },
    });
  });

  it('BR-112: FA without a zone is refused locally', () => {
    assert.deepEqual(buildCreateRequest({ ...base, role: 'FA' }), { kind: 'invalid', reason: 'zone' });
    assert.deepEqual(buildCreateRequest({ ...base, role: 'FA', zoneId: '' }), { kind: 'invalid', reason: 'zone' });
  });

  it('BR-81: SW sends name, mobile and warehouse to the sub-admin endpoint; without a warehouse it is refused', () => {
    assert.deepEqual(buildCreateRequest({ ...base, role: 'SW', warehouseId: WH, zoneId: ZONE_A }), {
      kind: 'subAdmin',
      body: { fullName: 'Meena V', mobile: '+919876543210', warehouseId: WH },
    });
    assert.deepEqual(buildCreateRequest({ ...base, role: 'SW' }), { kind: 'invalid', reason: 'warehouse' });
  });

  it('a blank name or a short mobile is refused; a pasted +91 number is accepted', () => {
    assert.deepEqual(buildCreateRequest({ ...base, role: 'TA', fullName: '   ' }), { kind: 'invalid', reason: 'name' });
    assert.deepEqual(buildCreateRequest({ ...base, role: 'TA', mobile: '12345' }), { kind: 'invalid', reason: 'mobile' });
    const pasted = buildCreateRequest({ ...base, role: 'TA', mobile: '+91 98765 43210' });
    assert.equal(pasted.kind, 'account');
    assert.equal(pasted.kind === 'account' ? pasted.body.mobile : '', '+919876543210');
  });
});

describe('zoneEditPlan: PUT /admin/accounts/{id}/zones replaces the set', () => {
  it('BR-113: an empty selection is refused (a Farmer Admin keeps at least one zone)', () => {
    assert.equal(zoneEditPlan([ZONE_A], []), 'empty');
  });

  it('BR-113: the same set, in any order, is "unchanged" and nothing is sent', () => {
    assert.equal(zoneEditPlan([ZONE_A, ZONE_B], [ZONE_B, ZONE_A]), 'unchanged');
  });

  it('BR-113: a changed set is sent as a distinct list', () => {
    assert.deepEqual(zoneEditPlan([ZONE_A], [ZONE_A, ZONE_B, ZONE_B]), { zoneIds: [ZONE_A, ZONE_B] });
    assert.deepEqual(zoneEditPlan([ZONE_A, ZONE_B], [ZONE_C]), { zoneIds: [ZONE_C] });
  });
});

describe('zonePickerRows: active zones, plus any already-bound zone that is no longer active', () => {
  const zones = [
    { id: ZONE_A, code: 'ZONE-OOTY', name: 'Ooty', isActive: true },
    { id: ZONE_B, code: 'ZONE-KOTA', name: 'Kotagiri', isActive: false },
    { id: ZONE_C, code: 'ZONE-COON', name: 'Coonoor', isActive: true },
  ];

  it('BR-112: create offers active zones only', () => {
    assert.deepEqual(
      zonePickerRows(zones, []).map((r) => r.id),
      [ZONE_A, ZONE_C],
    );
  });

  it('BR-113: a bound inactive zone stays visible (so it can be removed) and is marked inactive', () => {
    const rows = zonePickerRows(zones, [ZONE_B]);
    assert.deepEqual(
      rows.map((r) => r.id),
      [ZONE_A, ZONE_B, ZONE_C],
    );
    assert.equal(rows.find((r) => r.id === ZONE_B)!.isActive, false);
  });
});

describe('disableOffer: the screen never decides the hierarchy itself', () => {
  const DISABLE = makeCan(['admin.account.disable']);

  it('BR-110: offered only when the caller computed canDisableTarget = true and the grant is held', () => {
    assert.equal(disableOffer({ can: DISABLE, canDisableTarget: true, status: 'ACTIVE' }), 'offer');
    assert.equal(disableOffer({ can: NONE, canDisableTarget: true, status: 'ACTIVE' }), 'notAllowed');
  });

  it('BR-110: undefined fails closed (hidden), false says it is not allowed', () => {
    assert.equal(disableOffer({ can: DISABLE, canDisableTarget: undefined, status: 'ACTIVE' }), 'hidden');
    assert.equal(disableOffer({ can: DISABLE, canDisableTarget: false, status: 'ACTIVE' }), 'notAllowed');
  });

  it('BR-110: a DISABLED account has no re-enable route: never an action, only the note', () => {
    assert.equal(disableOffer({ can: DISABLE, canDisableTarget: true, status: 'DISABLED' }), 'alreadyDisabled');
    assert.equal(disableOffer({ can: DISABLE, canDisableTarget: undefined, status: 'DISABLED' }), 'alreadyDisabled');
  });
});
