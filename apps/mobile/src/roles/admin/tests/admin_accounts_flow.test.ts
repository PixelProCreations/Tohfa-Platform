/**
 * Staff & Admin Accounts module, the navigator and the directory/detail
 * decisions (screens/dashboard/admin-accounts/adminAccountsFlowModel.ts):
 *
 *   - which module routes each of the five admin logins may open, from the
 *     docs/rbac.json codes /auth/me returns for that role (never a role name);
 *   - which actions a directory row / detail screen offers per actor x target,
 *     including self and DISABLED targets (BR-110), with no Reset Password and
 *     no Reactivate (BR-112: no admin-initiated reset route; BR-110: no
 *     re-enable route);
 *   - the list DTO -> AdminAccountData mapping;
 *   - source guards: the rewritten screens carry none of the old fabrications.
 *
 * Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { makeCan, type Can } from '../permissions/can';
import type { RoleDefinitionLike } from '../screens/dashboard/admin-accounts/adminAccountsModel';
import {
  ADMIN_ACCOUNTS_ROUTES,
  accountActions,
  activityGate,
  accountDateText,
  auditLogParams,
  canOpenAdminAccountsRoute,
  detailToAdminAccountData,
  normalizeDisableReason,
  pendingRequestsBadge,
  permissionSummary,
  roleFilterOptions,
  roleNamesOf,
  statusLabelKey,
  toAdminAccountData,
} from '../screens/dashboard/admin-accounts/adminAccountsFlowModel';
import { formatAdminDay } from '../utils/datetime';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import en from '../i18n/adminAccounts.en.json';
import ta from '../i18n/adminAccounts.ta.json';

// docs/rbac.json grants of every code this module calls, per admin role ("none" omitted).
const SA_CODES = [
  'admin.staff.list_view',
  'role.definition.view',
  'admin.account.disable',
  'admin.farmer_admin.assign_zones',
  'auditlog.view',
  'admin.promotion.view',
  'admin.promotion.approve',
  'admin.promotion.reject',
  'admin.super_admin.create',
  'admin.tohfa_admin.create',
  'admin.farmer_admin.create',
  'admin.main_wh_admin.create',
  'admin.sub_wh_admin.create',
  'zone.view',
];
const TA_CODES = [
  'admin.staff.list_view',
  'role.definition.view',
  'admin.account.disable',
  'admin.farmer_admin.assign_zones',
  'auditlog.view',
  'admin.promotion.view',
  'admin.farmer_admin.create',
  'admin.sub_wh_admin.create',
  'zone.view',
];
const FA_CODES = ['role.definition.view', 'admin.account.disable', 'zone.view'];
const MW_CODES = ['admin.staff.list_view', 'role.definition.view', 'auditlog.view', 'admin.sub_wh_admin.create', 'zone.view'];
const SW_CODES = ['role.definition.view', 'auditlog.view', 'zone.view'];

const SA = makeCan(SA_CODES);
const TA = makeCan(TA_CODES);
const FA = makeCan(FA_CODES);
const MW = makeCan(MW_CODES);
const SW = makeCan(SW_CODES);
const NONE = makeCan([]);

const grant = (code: string, scope: 'all' | 'own' | 'view' | 'conditional', predicate: string | null = null) => ({
  code,
  module: code.split('.')[0]!,
  description: `${code} description`,
  scope,
  predicate,
});

// Shaped like GET /roles, following docs/rbac.json for admin.account.disable.
const ROLES: RoleDefinitionLike[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', level: 1, permissions: [grant('admin.account.disable', 'all'), grant('role.definition.view', 'all'), grant('auditlog.view', 'all')] },
  { code: 'TOHFA_ADMIN', name: 'TOHFA Admin', level: 2, permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'all')] },
  { code: 'FARMER_ADMIN', name: 'Farmer Admin', level: 3, permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'view'), grant('zone.view', 'own', 'OWN_ZONE_ONLY')] },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 3, permissions: [grant('role.definition.view', 'view'), grant('auditlog.view', 'own')] },
  { code: 'SUB_WH_ADMIN', name: 'Sub Warehouse Admin', level: 4, permissions: [grant('role.definition.view', 'view')] },
  { code: 'FARMER', name: 'Farmer', level: 5, permissions: [] },
  { code: 'CUSTOMER', name: 'Customer', level: 6, permissions: [] },
];

const ME = 'me-0001';
const meAs = (roleCode: string) => ({ id: ME, roles: [roleCode] });
const row = (roleCode: string, status: 'ACTIVE' | 'PENDING' | 'DISABLED' = 'ACTIVE', id = 'other-1') => ({
  id,
  fullName: 'Someone',
  mobile: '—',
  role: 'SW' as const,
  status,
  roleCodes: [roleCode],
  zoneIds: [],
});

describe('AdminAccountsFlow route guard (canOpenAdminAccountsRoute)', () => {
  const opens = (can: Can) => ADMIN_ACCOUNTS_ROUTES.filter((r) => canOpenAdminAccountsRoute(r, can));

  it('BR-28 / BR-113 / BR-109: a Super Admin opens every route', () => {
    expect(opens(SA)).toEqual(['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests']);
  });

  it('BR-28 / BR-113: a TOHFA Admin opens all of them too (create for FA + SW, zones, promotions view)', () => {
    expect(opens(TA)).toEqual(['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests']);
  });

  it('BR-109: a Farmer Admin reads the directory and the matrix, but not Create, Edit, Security Logs or Requests', () => {
    expect(opens(FA)).toEqual(['directory', 'detail', 'matrix']);
  });

  it('BR-28: a Main Warehouse Admin may create (a Sub Warehouse Admin) and read its own audit rows, no zones, no requests', () => {
    expect(opens(MW)).toEqual(['directory', 'detail', 'create', 'matrix', 'activity']);
  });

  it('BR-109: a Sub Warehouse Admin reads the directory, the matrix and its own audit rows only', () => {
    expect(opens(SW)).toEqual(['directory', 'detail', 'matrix', 'activity']);
  });

  it('fails closed with no codes at all', () => {
    expect(opens(NONE)).toEqual([]);
  });

  it('the directory opens on either code of GET /admin/accounts', () => {
    expect(canOpenAdminAccountsRoute('directory', makeCan(['admin.staff.list_view']))).toBe(true);
    expect(canOpenAdminAccountsRoute('directory', makeCan(['role.definition.view']))).toBe(true);
  });
});

describe('row / detail actions (accountActions)', () => {
  const actions = (can: Can, actorRole: string | undefined, target: ReturnType<typeof row>, roles = ROLES) =>
    accountActions({ can, me: actorRole === undefined ? undefined : meAs(actorRole), roles, target });

  it('BR-110: a Super Admin may disable any other active admin, and edit zones only on a Farmer Admin (BR-113)', () => {
    expect(actions(SA, 'SUPER_ADMIN', row('TOHFA_ADMIN'))).toEqual({ view: true, edit: false, disable: true });
    expect(actions(SA, 'SUPER_ADMIN', row('SUPER_ADMIN'))).toEqual({ view: true, edit: false, disable: true });
    expect(actions(SA, 'SUPER_ADMIN', row('FARMER_ADMIN'))).toEqual({ view: true, edit: true, disable: true });
  });

  it('BR-110: never offers Disable on your own account', () => {
    expect(actions(SA, 'SUPER_ADMIN', row('SUPER_ADMIN', 'ACTIVE', ME)).disable).toBe(false);
  });

  it('BR-110: a DISABLED account offers no Disable and no Reactivate (no re-enable route)', () => {
    const a = actions(SA, 'SUPER_ADMIN', row('SUB_WH_ADMIN', 'DISABLED'));
    expect(a.disable).toBe(false);
    expect(Object.keys(a).sort()).toEqual(['disable', 'edit', 'view']);
  });

  it('BR-110 LOWER_ROLES_ONLY: a TOHFA Admin disables lower roles only', () => {
    expect(actions(TA, 'TOHFA_ADMIN', row('FARMER_ADMIN')).disable).toBe(true);
    expect(actions(TA, 'TOHFA_ADMIN', row('SUB_WH_ADMIN')).disable).toBe(true);
    expect(actions(TA, 'TOHFA_ADMIN', row('TOHFA_ADMIN')).disable).toBe(false);
    expect(actions(TA, 'TOHFA_ADMIN', row('SUPER_ADMIN')).disable).toBe(false);
  });

  it('BR-110 LOWER_ROLES_ONLY: a Farmer Admin may disable a Sub Warehouse Admin but not a Main Warehouse Admin (same level)', () => {
    expect(actions(FA, 'FARMER_ADMIN', row('SUB_WH_ADMIN'))).toEqual({ view: true, edit: false, disable: true });
    expect(actions(FA, 'FARMER_ADMIN', row('MAIN_WH_ADMIN')).disable).toBe(false);
    expect(actions(FA, 'FARMER_ADMIN', row('FARMER_ADMIN')).edit).toBe(false);
  });

  it('BR-110: Main and Sub Warehouse Admins hold no disable grant, and only view', () => {
    expect(actions(MW, 'MAIN_WH_ADMIN', row('SUB_WH_ADMIN'))).toEqual({ view: true, edit: false, disable: false });
    expect(actions(SW, 'SUB_WH_ADMIN', row('FARMER_ADMIN'))).toEqual({ view: true, edit: false, disable: false });
  });

  it('fails closed while /auth/me or GET /roles is still loading', () => {
    expect(actions(SA, undefined, row('SUB_WH_ADMIN')).disable).toBe(false);
    expect(actions(TA, 'TOHFA_ADMIN', row('SUB_WH_ADMIN'), []).disable).toBe(false);
  });

  it('a row without an id offers nothing but view', () => {
    const target = { ...row('SUB_WH_ADMIN'), id: undefined };
    expect(accountActions({ can: SA, me: meAs('SUPER_ADMIN'), roles: ROLES, target })).toEqual({ view: true, edit: false, disable: false });
  });
});

describe('DTO mapping', () => {
  it('maps a list row to AdminAccountData with roleCodes and zoneIds, and never invents a mobile', () => {
    const data = toAdminAccountData({
      id: 'u-1',
      fullName: 'Kavitha',
      email: null,
      roleCode: 'FARMER_ADMIN',
      roles: ['FARMER_ADMIN'],
      status: 'ACTIVE',
      zones: [
        { id: 'z-1', code: 'OOTY', name: 'Ooty' },
        { id: 'z-2', code: 'KTG', name: 'Kotagiri' },
      ],
    });
    expect(data).toEqual({
      id: 'u-1',
      fullName: 'Kavitha',
      mobile: '—',
      role: 'FA',
      warehouse: 'Ooty, Kotagiri',
      status: 'ACTIVE',
      roleCodes: ['FARMER_ADMIN'],
      zoneIds: ['z-1', 'z-2'],
    });
  });

  it('skips a role code the module has no badge for rather than mislabelling it', () => {
    expect(
      toAdminAccountData({ id: 'u-2', fullName: 'X', email: null, roleCode: 'FARMER', roles: ['FARMER'], status: 'ACTIVE', zones: [] }),
    ).toBeNull();
  });

  it('maps the detail DTO the same way', () => {
    const data = detailToAdminAccountData({
      id: 'u-3',
      fullName: 'Ravi',
      email: null,
      adminCode: 'ADM-007',
      roleCode: 'SUB_WH_ADMIN',
      roles: ['SUB_WH_ADMIN'],
      status: 'DISABLED',
      zones: [],
      createdAt: '2026-11-01T00:00:00Z',
      disabledAt: '2026-11-02T00:00:00Z',
      disabledBy: 'me',
      disabledReason: 'left',
    });
    expect(data).toMatchObject({ id: 'u-3', role: 'SW', status: 'DISABLED', roleCodes: ['SUB_WH_ADMIN'], zoneIds: [], mobile: '—' });
  });
});

describe('directory helpers', () => {
  it('role filter chips come from GET /roles (server names, level order), admin roles only', () => {
    expect(roleFilterOptions(ROLES)).toEqual([
      { code: 'SUPER_ADMIN', label: 'Super Admin' },
      { code: 'TOHFA_ADMIN', label: 'TOHFA Admin' },
      { code: 'FARMER_ADMIN', label: 'Farmer Admin' },
      { code: 'MAIN_WH_ADMIN', label: 'Main Warehouse Admin' },
      { code: 'SUB_WH_ADMIN', label: 'Sub Warehouse Admin' },
    ]);
    expect(roleFilterOptions([])).toEqual([]);
  });

  it('role names come from GET /roles, the code where it is not loaded', () => {
    expect(roleNamesOf(['TOHFA_ADMIN'], ROLES)).toBe('TOHFA Admin');
    expect(roleNamesOf(['TOHFA_ADMIN'], [])).toBe('TOHFA_ADMIN');
  });

  it('BR-114: the pending-requests badge is the loaded count only when it is the whole list', () => {
    expect(pendingRequestsBadge(3, false)).toBe('3');
    expect(pendingRequestsBadge(0, false)).toBe('0');
    expect(pendingRequestsBadge(20, true)).toBeNull();
  });

  it('every status has a translated label', () => {
    for (const s of ['ACTIVE', 'PENDING', 'DISABLED'] as const) expect(en).toHaveProperty(statusLabelKey(s));
  });

  it('BR-110: a disable reason is optional, trimmed, and at most 500 chars', () => {
    expect(normalizeDisableReason('   ')).toEqual({ ok: true, reason: undefined });
    expect(normalizeDisableReason(' left the company ')).toEqual({ ok: true, reason: 'left the company' });
    expect(normalizeDisableReason('x'.repeat(501))).toEqual({ ok: false });
  });
});

describe('detail helpers', () => {
  it("BR-109: the permission summary is the target's real grants from GET /roles, no invented rows", () => {
    expect(permissionSummary(['FARMER_ADMIN'], ROLES)).toEqual({ count: 3, modules: ['admin', 'role', 'zone'] });
    expect(permissionSummary(['UNKNOWN'], ROLES)).toEqual({ count: 0, modules: [] });
  });

  it('created / disabled dates use the admin IST date helper; missing or invalid is the dash, never the raw string', () => {
    expect(accountDateText('2026-09-25T04:30:00Z')).toBe(formatAdminDay('2026-09-25T04:30:00Z'));
    expect(accountDateText('2026-09-25T04:30:00Z')).not.toBe('');
    expect(accountDateText(null)).toBe(ADMIN_NO_VALUE);
    expect(accountDateText(undefined)).toBe(ADMIN_NO_VALUE);
    expect(accountDateText('not-a-date')).toBe(ADMIN_NO_VALUE);
  });
});

describe('Security Logs filter (AdminActivityLogsScreen)', () => {
  it('BR-35: without auditlog.view no request is made', () => {
    expect(activityGate(NONE).available).toBe(false);
    expect(activityGate(FA).available).toBe(false);
    expect(activityGate(SW).available).toBe(true);
  });

  it('passes actorId when filtered to one admin, and nothing otherwise', () => {
    expect(auditLogParams('u-9')).toEqual({ limit: 100, actorId: 'u-9' });
    expect(auditLogParams(undefined)).toEqual({ limit: 100 });
  });
});

describe('i18n catalogue adminAccounts', () => {
  it('every en key has a Tamil string that is a translation, not a copy', () => {
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    expect(Object.keys(enMap).length).toBeGreaterThan(0);
    for (const key of Object.keys(enMap)) {
      expect(taMap[key], key).toBeTruthy();
      expect(taMap[key], key).not.toBe(enMap[key]);
    }
  });
});

describe('source guards', () => {
  const dir = path.resolve(__dirname, '../screens/dashboard');
  const files = ['ManageAdminsScreen.tsx', 'AdminDetailProfileScreen.tsx', 'admin-accounts/AdminAccountsFlow.tsx'];
  for (const file of files) {
    const read = () => fs.readFileSync(path.join(dir, file), 'utf8');
    it(`BR-112: ${file} fabricates no password reset`, () => {
      const src = read();
      expect(src).not.toContain('Math.random');
      expect(src).not.toContain('Tohfa@');
      expect(src).not.toMatch(/Temporary/);
      expect(src).not.toMatch(/\bSMS\b/);
    });
    it(`BR-110: ${file} offers no Reactivate`, () => {
      const src = read();
      expect(src).not.toMatch(/Reactivate/);
    });
    it(`${file} has no invented figures or role-name checks`, () => {
      const src = read();
      expect(src).not.toContain('₹10,000');
      expect(src).not.toMatch(/role === '/);
      expect(src).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
    });
  }
});
