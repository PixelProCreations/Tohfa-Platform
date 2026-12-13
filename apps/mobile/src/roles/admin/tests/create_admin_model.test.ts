/**
 * Pure decisions behind CreateAdminAccountScreen (screens/dashboard/admin-accounts/createAdminModel.ts).
 * Plain Node: no React, no react-native.
 */
import { describe, expect, it } from 'vitest';
import {
  buildCreateRequest,
  defaultRoleKey,
  disableOffer,
  roleOptions,
  zoneEditPlan,
  zonePickerRows,
  type CreateRoleKey,
} from '../screens/dashboard/admin-accounts/createAdminModel';
import { makeCan } from '../permissions/can';

const ZONE_A = '11111111-1111-4111-8111-111111111111';
const ZONE_B = '22222222-2222-4222-8222-222222222222';
const ZONE_C = '33333333-3333-4333-8333-333333333333';
const WH = '44444444-4444-4444-8444-444444444444';

// The create grants each admin role holds in docs/rbac.json (plus zone.view, which all of these hold).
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

function allowedKeys(can: Parameters<typeof roleOptions>[0]): CreateRoleKey[] {
  return roleOptions(can)
    .filter((o) => o.allowed)
    .map((o) => o.key);
}

describe('roleOptions: one option per creatable role, gated on its own create code', () => {
  it('BR-28: Super Admin may create SA, TA, FA, MW and SW', () => {
    expect(allowedKeys(SUPER)).toEqual(['SA', 'TA', 'FA', 'MW', 'SW']);
  });

  it('BR-28: TOHFA Admin may create FA and SW only', () => {
    expect(allowedKeys(TOHFA)).toEqual(['FA', 'SW']);
  });

  it('BR-28: Main Warehouse Admin may create SW only', () => {
    expect(allowedKeys(MAIN)).toEqual(['SW']);
  });

  it('BR-28: with no permissions every role is unavailable (fail closed)', () => {
    expect(allowedKeys(NONE)).toEqual([]);
  });

  it('BR-28: MAIN_WH_ADMIN is offered, created through /admin/accounts with admin.main_wh_admin.create and no binding', () => {
    const mw = roleOptions(SUPER).find((o) => o.key === 'MW');
    expect(mw).toMatchObject({
      apiRole: 'MAIN_WH_ADMIN',
      createCode: 'admin.main_wh_admin.create',
      needsZone: false,
      needsWarehouse: false,
      endpoint: 'account',
    });
  });

  it('BR-81: SW goes through /admin/sub-warehouse-admins and needs a warehouse', () => {
    const sw = roleOptions(SUPER).find((o) => o.key === 'SW');
    expect(sw).toMatchObject({ apiRole: 'SUB_WH_ADMIN', endpoint: 'subAdmin', needsWarehouse: true, needsZone: false });
  });

  it('BR-112: FA needs a zone; without zone.view it is blocked (the picker cannot be filled), not hidden', () => {
    const withView = roleOptions(SUPER).find((o) => o.key === 'FA');
    expect(withView).toMatchObject({ needsZone: true, allowed: true, blocked: null });
    const noView = roleOptions(makeCan(['admin.farmer_admin.create'])).find((o) => o.key === 'FA');
    expect(noView).toMatchObject({ allowed: true, blocked: 'noZoneView' });
  });

  it('every option carries a translation key for its label, never an English name', () => {
    for (const o of roleOptions(SUPER)) expect(o.labelKey).toBe(`adminAccountCreate.role.${o.key}`);
  });
});

describe('defaultRoleKey: the lowest-authority role the caller may create and send', () => {
  it('BR-28: SW for Super, TOHFA and Main', () => {
    expect(defaultRoleKey(roleOptions(SUPER))).toBe('SW');
    expect(defaultRoleKey(roleOptions(TOHFA))).toBe('SW');
    expect(defaultRoleKey(roleOptions(MAIN))).toBe('SW');
  });

  it('BR-28: FA when it is the only grant; null when nothing is allowed', () => {
    expect(defaultRoleKey(roleOptions(makeCan(['admin.farmer_admin.create', 'zone.view'])))).toBe('FA');
    expect(defaultRoleKey(roleOptions(NONE))).toBeNull();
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
      expect(buildCreateRequest({ ...base, role, zoneId: ZONE_A, warehouseId: WH })).toEqual({
        kind: 'account',
        body: { role: apiRole, fullName: 'Meena V', mobile: '+919876543210' },
      });
    }
  });

  it('BR-112: FA sends exactly one zoneId', () => {
    expect(buildCreateRequest({ ...base, role: 'FA', zoneId: ZONE_A })).toEqual({
      kind: 'account',
      body: { role: 'FARMER_ADMIN', fullName: 'Meena V', mobile: '+919876543210', zoneId: ZONE_A },
    });
  });

  it('BR-112: FA without a zone is refused locally', () => {
    expect(buildCreateRequest({ ...base, role: 'FA' })).toEqual({ kind: 'invalid', reason: 'zone' });
    expect(buildCreateRequest({ ...base, role: 'FA', zoneId: '' })).toEqual({ kind: 'invalid', reason: 'zone' });
  });

  it('BR-81: SW sends name, mobile and warehouse to the sub-admin endpoint; without a warehouse it is refused', () => {
    expect(buildCreateRequest({ ...base, role: 'SW', warehouseId: WH, zoneId: ZONE_A })).toEqual({
      kind: 'subAdmin',
      body: { fullName: 'Meena V', mobile: '+919876543210', warehouseId: WH },
    });
    expect(buildCreateRequest({ ...base, role: 'SW' })).toEqual({ kind: 'invalid', reason: 'warehouse' });
  });

  it('a blank name or a short mobile is refused; a pasted +91 number is accepted', () => {
    expect(buildCreateRequest({ ...base, role: 'TA', fullName: '   ' })).toEqual({ kind: 'invalid', reason: 'name' });
    expect(buildCreateRequest({ ...base, role: 'TA', mobile: '12345' })).toEqual({ kind: 'invalid', reason: 'mobile' });
    expect(buildCreateRequest({ ...base, role: 'TA', mobile: '+91 98765 43210' })).toMatchObject({
      kind: 'account',
      body: { mobile: '+919876543210' },
    });
  });
});

describe('zoneEditPlan: PUT /admin/accounts/{id}/zones replaces the set', () => {
  it('BR-113: an empty selection is refused (a Farmer Admin keeps at least one zone)', () => {
    expect(zoneEditPlan([ZONE_A], [])).toBe('empty');
  });

  it('BR-113: the same set, in any order, is "unchanged" and nothing is sent', () => {
    expect(zoneEditPlan([ZONE_A, ZONE_B], [ZONE_B, ZONE_A])).toBe('unchanged');
  });

  it('BR-113: a changed set is sent as a distinct list', () => {
    expect(zoneEditPlan([ZONE_A], [ZONE_A, ZONE_B, ZONE_B])).toEqual({ zoneIds: [ZONE_A, ZONE_B] });
    expect(zoneEditPlan([ZONE_A, ZONE_B], [ZONE_C])).toEqual({ zoneIds: [ZONE_C] });
  });
});

describe('zonePickerRows: active zones, plus any already-bound zone that is no longer active', () => {
  const zones = [
    { id: ZONE_A, code: 'ZONE-OOTY', name: 'Ooty', isActive: true },
    { id: ZONE_B, code: 'ZONE-KOTA', name: 'Kotagiri', isActive: false },
    { id: ZONE_C, code: 'ZONE-COON', name: 'Coonoor', isActive: true },
  ];

  it('BR-112: create offers active zones only', () => {
    expect(zonePickerRows(zones, []).map((r) => r.id)).toEqual([ZONE_A, ZONE_C]);
  });

  it('BR-113: a bound inactive zone stays visible (so it can be removed) and is marked inactive', () => {
    const rows = zonePickerRows(zones, [ZONE_B]);
    expect(rows.map((r) => r.id)).toEqual([ZONE_A, ZONE_B, ZONE_C]);
    expect(rows.find((r) => r.id === ZONE_B)).toMatchObject({ isActive: false });
  });
});

describe('disableOffer: the screen never decides the hierarchy itself', () => {
  const DISABLE = makeCan(['admin.account.disable']);

  it('BR-110: offered only when the caller computed canDisableTarget = true and the grant is held', () => {
    expect(disableOffer({ can: DISABLE, canDisableTarget: true, status: 'ACTIVE' })).toBe('offer');
    expect(disableOffer({ can: NONE, canDisableTarget: true, status: 'ACTIVE' })).toBe('notAllowed');
  });

  it('BR-110: undefined fails closed (hidden), false says it is not allowed', () => {
    expect(disableOffer({ can: DISABLE, canDisableTarget: undefined, status: 'ACTIVE' })).toBe('hidden');
    expect(disableOffer({ can: DISABLE, canDisableTarget: false, status: 'ACTIVE' })).toBe('notAllowed');
  });

  it('BR-110: a DISABLED account has no re-enable route: never an action, only the note', () => {
    expect(disableOffer({ can: DISABLE, canDisableTarget: true, status: 'DISABLED' })).toBe('alreadyDisabled');
    expect(disableOffer({ can: DISABLE, canDisableTarget: undefined, status: 'DISABLED' })).toBe('alreadyDisabled');
  });
});
