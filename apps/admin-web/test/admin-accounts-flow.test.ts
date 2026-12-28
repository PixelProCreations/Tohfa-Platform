/**
 * Admin Accounts host and directory/detail decisions (features/admin-accounts/
 * admin-accounts-flow.logic.ts). Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile test (origin/Dev: apps/mobile/src/roles/admin/tests/
 * admin_accounts_flow.test.ts):
 *   - which module views each of the five admin logins may open, from the docs/rbac.json codes;
 *   - which actions a row / the detail offers per actor x target (BR-110), with no Reset Password
 *     (BR-112) and no Reactivate (BR-110);
 *   - the list DTO -> AdminAccountData mapping, masking and the detail rows;
 *   - source guards on the web files.
 * Web-only (pinned below): the `?view=` parsing, the query params of a navigation, where a write
 * returns to (mobile toDirectory) and the strings catalogue copied verbatim from mobile.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { formatAdminDay } from '../src/app/features/approvals/approvals.logic';
import type { PermissionCheck, RoleDefinitionLike } from '../src/app/features/admin-accounts/admin-accounts.logic';
import {
  ADMIN_ACCOUNTS_ROUTES,
  ID_NUMBER_MASK,
  NO_VALUE,
  accountActions,
  accountDateText,
  accountLoginDetailRows,
  activityGate,
  adminAccountsQueryParams,
  afterWriteView,
  auditLogParams,
  canOpenAdminAccountsRoute,
  detailToAdminAccountData,
  maskedIdNumber,
  normalizeDisableReason,
  parseAdminAccountsView,
  pendingRequestsBadge,
  permissionSummary,
  roleFilterOptions,
  roleNamesOf,
  statusLabelKey,
  toAdminAccountData,
  viewNeedsId,
} from '../src/app/features/admin-accounts/admin-accounts-flow.logic';
import { AA_STRINGS, aat } from '../src/app/features/admin-accounts/admin-accounts.strings';

const makeCan = (codes: readonly string[]): PermissionCheck => (code) => codes.includes(code);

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

const ROLES: RoleDefinitionLike[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', level: 1, permissions: [grant('admin.account.disable', 'all'), grant('role.definition.view', 'all'), grant('auditlog.view', 'all')] },
  { code: 'TOHFA_ADMIN', name: 'TOHFA Admin', level: 2, permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'all')] },
  {
    code: 'FARMER_ADMIN',
    name: 'Farmer Admin',
    level: 3,
    permissions: [grant('admin.account.disable', 'conditional', 'LOWER_ROLES_ONLY'), grant('role.definition.view', 'view'), grant('zone.view', 'own', 'OWN_ZONE_ONLY')],
  },
  { code: 'MAIN_WH_ADMIN', name: 'Main Warehouse Admin', level: 3, permissions: [grant('role.definition.view', 'view'), grant('auditlog.view', 'own')] },
  { code: 'SUB_WH_ADMIN', name: 'Sub Warehouse Admin', level: 4, permissions: [grant('role.definition.view', 'view')] },
  { code: 'FARMER', name: 'Farmer', level: 5, permissions: [] },
  { code: 'CUSTOMER', name: 'Customer', level: 6, permissions: [] },
];

const ME = 'me-0001';
const meAs = (roleCode: string) => ({ id: ME, roles: [roleCode] });
const row = (roleCode: string, status: 'ACTIVE' | 'PENDING' | 'DISABLED' = 'ACTIVE', id: string | undefined = 'other-1') => ({
  id,
  fullName: 'Someone',
  mobile: '—',
  role: 'SW' as const,
  status,
  roleCodes: [roleCode],
  zoneIds: [],
});

describe('AdminAccountsFlow route guard (canOpenAdminAccountsRoute)', () => {
  const opens = (can: PermissionCheck) => ADMIN_ACCOUNTS_ROUTES.filter((r) => canOpenAdminAccountsRoute(r, can));

  it('BR-28 / BR-113 / BR-109: a Super Admin opens every route', () => {
    assert.deepEqual(opens(SA), ['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests']);
  });

  it('BR-28 / BR-113: a TOHFA Admin opens all of them too (create for FA + SW, zones, promotions view)', () => {
    assert.deepEqual(opens(TA), ['directory', 'detail', 'create', 'edit', 'matrix', 'activity', 'requests']);
  });

  it('BR-109: a Farmer Admin reads the directory and the matrix, but not Create, Edit, Security Logs or Requests', () => {
    assert.deepEqual(opens(FA), ['directory', 'detail', 'matrix']);
  });

  it('BR-28: a Main Warehouse Admin may create (a Sub Warehouse Admin) and read its own audit rows, no zones, no requests', () => {
    assert.deepEqual(opens(MW), ['directory', 'detail', 'create', 'matrix', 'activity']);
  });

  it('BR-109: a Sub Warehouse Admin reads the directory, the matrix and its own audit rows only', () => {
    assert.deepEqual(opens(SW), ['directory', 'detail', 'matrix', 'activity']);
  });

  it('fails closed with no codes at all', () => {
    assert.deepEqual(opens(NONE), []);
  });

  it('the directory opens on either code of GET /admin/accounts', () => {
    assert.equal(canOpenAdminAccountsRoute('directory', makeCan(['admin.staff.list_view'])), true);
    assert.equal(canOpenAdminAccountsRoute('directory', makeCan(['role.definition.view'])), true);
  });
});

describe('row / detail actions (accountActions)', () => {
  const actions = (can: PermissionCheck, actorRole: string | undefined, target: ReturnType<typeof row>, roles = ROLES) =>
    accountActions({ can, me: actorRole === undefined ? undefined : meAs(actorRole), roles, target });

  it('BR-110: a Super Admin may disable any other active admin, and edit zones only on a Farmer Admin (BR-113)', () => {
    assert.deepEqual(actions(SA, 'SUPER_ADMIN', row('TOHFA_ADMIN')), { view: true, edit: false, disable: true });
    assert.deepEqual(actions(SA, 'SUPER_ADMIN', row('SUPER_ADMIN')), { view: true, edit: false, disable: true });
    assert.deepEqual(actions(SA, 'SUPER_ADMIN', row('FARMER_ADMIN')), { view: true, edit: true, disable: true });
  });

  it('BR-110: never offers Disable on your own account', () => {
    assert.equal(actions(SA, 'SUPER_ADMIN', row('SUPER_ADMIN', 'ACTIVE', ME)).disable, false);
  });

  it('BR-110: a DISABLED account offers no Disable and no Reactivate (no re-enable route)', () => {
    const a = actions(SA, 'SUPER_ADMIN', row('SUB_WH_ADMIN', 'DISABLED'));
    assert.equal(a.disable, false);
    assert.deepEqual(Object.keys(a).sort(), ['disable', 'edit', 'view']);
  });

  it('BR-110 LOWER_ROLES_ONLY: a TOHFA Admin disables lower roles only', () => {
    assert.equal(actions(TA, 'TOHFA_ADMIN', row('FARMER_ADMIN')).disable, true);
    assert.equal(actions(TA, 'TOHFA_ADMIN', row('SUB_WH_ADMIN')).disable, true);
    assert.equal(actions(TA, 'TOHFA_ADMIN', row('TOHFA_ADMIN')).disable, false);
    assert.equal(actions(TA, 'TOHFA_ADMIN', row('SUPER_ADMIN')).disable, false);
  });

  it('BR-110 LOWER_ROLES_ONLY: a Farmer Admin may disable a Sub Warehouse Admin but not a Main Warehouse Admin (same level)', () => {
    assert.deepEqual(actions(FA, 'FARMER_ADMIN', row('SUB_WH_ADMIN')), { view: true, edit: false, disable: true });
    assert.equal(actions(FA, 'FARMER_ADMIN', row('MAIN_WH_ADMIN')).disable, false);
    assert.equal(actions(FA, 'FARMER_ADMIN', row('FARMER_ADMIN')).edit, false);
  });

  it('BR-110: Main and Sub Warehouse Admins hold no disable grant, and only view', () => {
    assert.deepEqual(actions(MW, 'MAIN_WH_ADMIN', row('SUB_WH_ADMIN')), { view: true, edit: false, disable: false });
    assert.deepEqual(actions(SW, 'SUB_WH_ADMIN', row('FARMER_ADMIN')), { view: true, edit: false, disable: false });
  });

  it('fails closed while /auth/me or GET /roles is still loading', () => {
    assert.equal(actions(SA, undefined, row('SUB_WH_ADMIN')).disable, false);
    assert.equal(actions(TA, 'TOHFA_ADMIN', row('SUB_WH_ADMIN'), []).disable, false);
  });

  it('a row without an id offers nothing but view', () => {
    const target = { ...row('SUB_WH_ADMIN'), id: undefined };
    assert.deepEqual(accountActions({ can: SA, me: meAs('SUPER_ADMIN'), roles: ROLES, target }), { view: true, edit: false, disable: false });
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
    assert.deepEqual(data, {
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
    assert.equal(toAdminAccountData({ id: 'u-2', fullName: 'X', email: null, roleCode: 'FARMER', roles: ['FARMER'], status: 'ACTIVE', zones: [] }), null);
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
    })!;
    assert.equal(data.id, 'u-3');
    assert.equal(data.role, 'SW');
    assert.equal(data.status, 'DISABLED');
    assert.deepEqual(data.roleCodes, ['SUB_WH_ADMIN']);
    assert.deepEqual(data.zoneIds, []);
    assert.equal(data.mobile, '—');
  });

  it('BR-297: the ID number is only ever the stored last 4 behind the mask', () => {
    assert.equal(ID_NUMBER_MASK, 'XXXXXXXX');
    assert.equal(maskedIdNumber('234F'), 'XXXXXXXX234F');
    assert.equal(maskedIdNumber('ABCDE1234F'), null);
    assert.equal(maskedIdNumber(null), null);
    assert.equal(maskedIdNumber(undefined), null);
  });

  it('BR-297: login detail rows skip what the server has none of, and label the ID type', () => {
    const base = {
      id: 'u-4',
      fullName: 'A',
      email: 'a@b.in',
      adminCode: null,
      roleCode: 'TOHFA_ADMIN',
      roles: ['TOHFA_ADMIN'],
      status: 'ACTIVE' as const,
      zones: [],
      createdAt: '2026-11-01T00:00:00Z',
      disabledAt: null,
      disabledBy: null,
      disabledReason: null,
    };
    assert.deepEqual(accountLoginDetailRows(base), []);
    assert.deepEqual(
      accountLoginDetailRows({ ...base, altMobile: '+919876500001', idProofType: 'PAN', idProofNumberLast4: '234F', emergencyContactPhone: ' ' }),
      [
        { labelKey: 'adminAccounts.detail.altMobile', value: '+919876500001' },
        { labelKey: 'adminAccounts.detail.idProofType', value: 'PAN card' },
        { labelKey: 'adminAccounts.detail.idProofNumber', value: 'XXXXXXXX234F' },
      ],
    );
  });
});

describe('directory helpers', () => {
  it('role filter chips come from GET /roles (server names, level order), admin roles only', () => {
    assert.deepEqual(roleFilterOptions(ROLES), [
      { code: 'SUPER_ADMIN', label: 'Super Admin' },
      { code: 'TOHFA_ADMIN', label: 'TOHFA Admin' },
      { code: 'FARMER_ADMIN', label: 'Farmer Admin' },
      { code: 'MAIN_WH_ADMIN', label: 'Main Warehouse Admin' },
      { code: 'SUB_WH_ADMIN', label: 'Sub Warehouse Admin' },
    ]);
    assert.deepEqual(roleFilterOptions([]), []);
  });

  it('role names come from GET /roles, the code where it is not loaded', () => {
    assert.equal(roleNamesOf(['TOHFA_ADMIN'], ROLES), 'TOHFA Admin');
    assert.equal(roleNamesOf(['TOHFA_ADMIN'], []), 'TOHFA_ADMIN');
  });

  it('BR-114: the pending-requests badge is the loaded count only when it is the whole list', () => {
    assert.equal(pendingRequestsBadge(3, false), '3');
    assert.equal(pendingRequestsBadge(0, false), '0');
    assert.equal(pendingRequestsBadge(20, true), null);
  });

  it('every status has a label copied from mobile', () => {
    assert.equal(AA_STRINGS[statusLabelKey('ACTIVE')], 'Active');
    assert.equal(AA_STRINGS[statusLabelKey('PENDING')], 'Pending setup');
    assert.equal(AA_STRINGS[statusLabelKey('DISABLED')], 'Disabled');
  });

  it('BR-110: a disable reason is optional, trimmed, and at most 500 chars', () => {
    assert.deepEqual(normalizeDisableReason('   '), { ok: true, reason: undefined });
    assert.deepEqual(normalizeDisableReason(' left the company '), { ok: true, reason: 'left the company' });
    assert.deepEqual(normalizeDisableReason('x'.repeat(501)), { ok: false });
  });
});

describe('detail helpers', () => {
  it("BR-109: the permission summary is the target's real grants from GET /roles, no invented rows", () => {
    assert.deepEqual(permissionSummary(['FARMER_ADMIN'], ROLES), { count: 3, modules: ['admin', 'role', 'zone'] });
    assert.deepEqual(permissionSummary(['UNKNOWN'], ROLES), { count: 0, modules: [] });
  });

  it('created / disabled dates use the admin IST date helper; missing or invalid is the dash, never the raw string', () => {
    assert.equal(accountDateText('2026-09-25T04:30:00Z'), formatAdminDay('2026-09-25T04:30:00Z'));
    assert.equal(accountDateText('2026-09-25T04:30:00Z'), '25 Sep 2026');
    assert.equal(accountDateText(null), NO_VALUE);
    assert.equal(accountDateText(undefined), NO_VALUE);
    assert.equal(accountDateText('not-a-date'), NO_VALUE);
  });
});

describe('Security Logs filter (AdminActivityLogsScreen)', () => {
  it('BR-35: without auditlog.view no request is made', () => {
    assert.equal(activityGate(NONE).available, false);
    assert.equal(activityGate(FA).available, false);
    assert.equal(activityGate(SW).available, true);
  });

  it('passes actorId when filtered to one admin, and nothing otherwise', () => {
    assert.deepEqual(auditLogParams('u-9'), { limit: 100, actorId: 'u-9' });
    assert.deepEqual(auditLogParams(undefined), { limit: 100 });
  });
});

describe('web host: the URL is the mobile stack', () => {
  it('parses ?view=, defaulting to the directory for a missing or unknown value', () => {
    assert.equal(parseAdminAccountsView(null), 'directory');
    assert.equal(parseAdminAccountsView(''), 'directory');
    assert.equal(parseAdminAccountsView('nope'), 'directory');
    for (const v of ADMIN_ACCOUNTS_ROUTES) assert.equal(parseAdminAccountsView(v), v);
  });

  it('detail and edit need a target id (mobile: no admin -> not available)', () => {
    assert.equal(viewNeedsId('detail'), true);
    assert.equal(viewNeedsId('edit'), true);
    assert.equal(viewNeedsId('directory'), false);
    assert.equal(viewNeedsId('activity'), false);
  });

  it('a navigation writes only the view and non-blank params; the directory clears view', () => {
    assert.deepEqual(adminAccountsQueryParams('directory'), { view: null, id: null, adminId: null });
    assert.deepEqual(adminAccountsQueryParams('detail', { id: 'u-1' }), { view: 'detail', id: 'u-1', adminId: null });
    assert.deepEqual(adminAccountsQueryParams('activity', { adminId: 'u-1' }), { view: 'activity', id: null, adminId: 'u-1' });
    assert.deepEqual(adminAccountsQueryParams('activity', { adminId: '  ' }), { view: 'activity', id: null, adminId: null });
  });

  it('after a create or a zone edit the module returns to the directory (mobile toDirectory), or leaves when it cannot open', () => {
    assert.equal(afterWriteView(SA), 'directory');
    assert.equal(afterWriteView(NONE), null);
  });
});

describe('strings catalogue (copied verbatim from mobile i18n)', () => {
  it('keeps the mobile wording', () => {
    assert.equal(AA_STRINGS['adminAccounts.flow.unavailable.title'], 'Not available');
    assert.equal(AA_STRINGS['adminAccounts.flow.unavailable.message'], 'Your account does not have permission to open this screen.');
    assert.equal(AA_STRINGS['adminAccount.reactivate.unavailable'], 'Reactivating a disabled account is not available yet: the server has no route for it.');
    assert.equal(aat('adminAccounts.disable.title', { name: 'Ravi' }), 'Disable Ravi?');
    assert.equal(aat('adminAccounts.directory.filter.allCount', { count: 4 }), 'All (4)');
  });

  it('BR-112: no string offers to reset or issue a password', () => {
    for (const [key, value] of Object.entries(AA_STRINGS)) {
      assert.ok(!/temporary password|reset password/i.test(value), key);
    }
  });
});

describe('source guards on the web module', () => {
  const dir = path.resolve(__dirname, '../src/app/features/admin-accounts');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') || f.endsWith('.css') || f.endsWith('.html'));
  it('the module has files to guard', () => {
    assert.ok(files.length > 0);
  });
  for (const file of files) {
    const read = () => fs.readFileSync(path.join(dir, file), 'utf8');
    it(`BR-112 / BR-110: ${file} fabricates no password and offers no Reactivate`, () => {
      const src = read();
      assert.ok(!src.includes('Math.random'));
      assert.ok(!src.includes('Tohfa@'));
      assert.ok(!/Reactivate/.test(src));
      assert.ok(!/resetPassword|reset-password/i.test(src));
    });
    it(`${file} has no hex colours, inline styles, role-name checks or mojibake`, () => {
      const src = read();
      assert.ok(!/#[0-9A-Fa-f]{6}\b/.test(src), 'hex colour');
      assert.ok(!src.includes('style="'), 'inline style');
      assert.ok(!/role\s*===\s*'/.test(src), 'role-name check');
      assert.ok(!src.includes('Ã') && !src.includes('â€'), 'mojibake');
    });
  }
});
