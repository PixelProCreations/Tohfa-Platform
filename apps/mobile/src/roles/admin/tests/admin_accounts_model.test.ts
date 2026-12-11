/**
 * Staff & Admin Accounts module: which actions a directory row offers, decided
 * from docs/rbac.json data (the /auth/me codes and the GET /roles grants), never
 * from a role name compared in the client. Pure: no React, runs in plain Node.
 */
import { describe, expect, it } from 'vitest';
import { makeCan } from '../permissions/can';
import {
  ADMIN_ACCOUNT_CODES,
  actorRoleOf,
  canOpenAdminDirectory,
  canCreateAnyAdmin,
  disableDecision,
  editZonesAllowed,
  permissionMatrix,
  promotionActions,
  roleLevelOf,
  type RoleDefinitionLike,
} from '../screens/dashboard/admin-accounts/adminAccountsModel';

const grant = (code: string, scope: 'all' | 'own' | 'view' | 'conditional', predicate: string | null = null) => ({
  code,
  module: code.split('.')[0]!,
  description: `${code} description`,
  scope,
  predicate,
});

// Shaped like GET /roles; the values follow docs/rbac.json for the codes used here.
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
    expect(canOpenAdminDirectory(makeCan(['admin.staff.list_view']))).toBe(true);
    expect(canOpenAdminDirectory(makeCan(['role.definition.view']))).toBe(true);
    expect(canOpenAdminDirectory(makeCan([]))).toBe(false);
  });

  it('BR-28: offers Create only with some admin.<role>.create code', () => {
    expect(canCreateAnyAdmin(makeCan(['admin.sub_wh_admin.create']))).toBe(true);
    expect(canCreateAnyAdmin(makeCan(['admin.staff.list_view', 'role.definition.view']))).toBe(false);
  });

  it('picks the highest-authority role the account holds from the server definitions', () => {
    expect(actorRoleOf(['FARMER', 'FARMER_ADMIN'], ROLES)?.code).toBe('FARMER_ADMIN');
    expect(actorRoleOf(['UNKNOWN'], ROLES)).toBeUndefined();
    expect(roleLevelOf(['SUB_WH_ADMIN', 'TOHFA_ADMIN'], ROLES)).toBe(2);
    expect(roleLevelOf([], ROLES)).toBeUndefined();
  });

  it('BR-110: no disable without admin.account.disable', () => {
    const d = disableDecision({ can: makeCan([]), actorUserId: ME, actorRoles: ['MAIN_WH_ADMIN'], roles: ROLES, target: target(['SUB_WH_ADMIN']) });
    expect(d).toEqual({ allowed: false, reason: 'noGrant' });
  });

  it('BR-110: never offers disabling your own account', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['SUPER_ADMIN'], 'ACTIVE', ME),
    });
    expect(d).toEqual({ allowed: false, reason: 'self' });
  });

  it('BR-110: a DISABLED account offers no disable and there is no re-enable', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['TOHFA_ADMIN'], 'DISABLED'),
    });
    expect(d).toEqual({ allowed: false, reason: 'alreadyDisabled' });
  });

  it('BR-110: an `all` grant may disable any other admin, including another Super Admin', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['SUPER_ADMIN'],
      roles: ROLES,
      target: target(['SUPER_ADMIN']),
    });
    expect(d).toEqual({ allowed: true });
  });

  it('BR-110: LOWER_ROLES_ONLY allows only a strictly lower target', () => {
    const can = makeCan([ADMIN_ACCOUNT_CODES.disable]);
    const as = (actorRoles: string[], roles: string[]) =>
      disableDecision({ can, actorUserId: ME, actorRoles, roles: ROLES, target: target(roles) });
    expect(as(['TOHFA_ADMIN'], ['FARMER_ADMIN'])).toEqual({ allowed: true });
    expect(as(['TOHFA_ADMIN'], ['SUB_WH_ADMIN'])).toEqual({ allowed: true });
    expect(as(['TOHFA_ADMIN'], ['TOHFA_ADMIN'])).toEqual({ allowed: false, reason: 'notLower' });
    expect(as(['TOHFA_ADMIN'], ['SUPER_ADMIN'])).toEqual({ allowed: false, reason: 'notLower' });
    expect(as(['FARMER_ADMIN'], ['SUB_WH_ADMIN'])).toEqual({ allowed: true });
    expect(as(['FARMER_ADMIN'], ['MAIN_WH_ADMIN'])).toEqual({ allowed: false, reason: 'notLower' });
  });

  it('BR-110: fails closed while the role definitions are unknown', () => {
    const d = disableDecision({
      can: makeCan([ADMIN_ACCOUNT_CODES.disable]),
      actorUserId: ME,
      actorRoles: ['TOHFA_ADMIN'],
      roles: [],
      target: target(['SUB_WH_ADMIN']),
    });
    expect(d).toEqual({ allowed: false, reason: 'unknown' });
  });

  it('BR-113: zones are editable only on a Farmer Admin, only with assign_zones', () => {
    const can = makeCan([ADMIN_ACCOUNT_CODES.assignZones]);
    expect(editZonesAllowed(can, target(['FARMER_ADMIN']))).toBe(true);
    expect(editZonesAllowed(can, target(['TOHFA_ADMIN']))).toBe(false);
    expect(editZonesAllowed(makeCan([]), target(['FARMER_ADMIN']))).toBe(false);
  });

  it('BR-114: promotion decisions need their own codes', () => {
    expect(promotionActions(makeCan(['admin.promotion.view']))).toEqual({ view: true, approve: false, reject: false });
    expect(
      promotionActions(makeCan(['admin.promotion.view', 'admin.promotion.approve', 'admin.promotion.reject'])),
    ).toEqual({ view: true, approve: true, reject: true });
  });

  it('BR-109: the permission matrix is built from the server grants, grouped by module, none omitted as a dash', () => {
    const m = permissionMatrix(ROLES);
    expect(m.roleCodes).toEqual(['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN', 'FARMER']);
    const disable = m.rows.find((r) => r.code === 'admin.account.disable')!;
    expect(disable.module).toBe('admin');
    expect(disable.cells['SUPER_ADMIN']).toEqual({ scope: 'all', predicate: null });
    expect(disable.cells['TOHFA_ADMIN']).toEqual({ scope: 'conditional', predicate: 'LOWER_ROLES_ONLY' });
    expect(disable.cells['MAIN_WH_ADMIN']).toBeNull();
    // Rows sorted by module then code.
    expect(m.rows.map((r) => r.code)).toEqual(['admin.account.disable', 'role.definition.view']);
  });
});
