/**
 * The "Admin accounts" entry point (screens/dashboard/admin-accounts/AdminAccountsFlow)
 * from the four non-Super admin logins:
 *   - TOHFA Admin and Farmer Admin: the shared More menu row `admin_accounts`
 *     (screens/more/moreMenuRows.ts), placed right after `staff`.
 *   - Main and Sub Warehouse Admin: the warehouse More menu item `admin_accounts`
 *     (screens/warehouse/dashboard-home-more/moreMenu.ts).
 *
 * Both are gated by `role.definition.view`, the code every admin role holds in
 * docs/rbac.json (GET /admin/accounts is any-of admin.staff.list_view |
 * role.definition.view). The gate is a can() code, never a role name; the
 * server authorises the list again (root CLAUDE.md 2.1).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeCan } from '../permissions/can';
import { MORE_ROWS, visibleMoreRows } from '../screens/more/moreMenuRows';
import { isMoreItemPermitted, MORE_OPTION_GROUPS } from '../screens/warehouse/dashboard-home-more/moreMenu';
import adminEn from '../i18n/en.json';
import adminTa from '../i18n/ta.json';
import moreMenuEn from '../i18n/moreMenu.en.json';
import moreMenuTa from '../i18n/moreMenu.ta.json';

const GATE = 'role.definition.view';
const ADMIN = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ADMIN, rel), 'utf8');

interface RbacPermission {
  code: string;
  grants: Record<string, string>;
}
const RBAC = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../../../../docs/rbac.json'), 'utf8'),
) as { permissions: RbacPermission[] };
const codesHeldBy = (role: string) =>
  RBAC.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code);

const noop = () => undefined;

describe('admin accounts entry: shared More menu (TOHFA Admin, Farmer Admin)', () => {
  it('has an admin_accounts row right after staff, gated by role.definition.view', () => {
    const ids = MORE_ROWS.map((r) => r.id);
    expect(ids).toContain('admin_accounts');
    expect(ids.indexOf('admin_accounts')).toBe(ids.indexOf('staff') + 1);
    const row = MORE_ROWS.find((r) => r.id === 'admin_accounts');
    expect(row?.gate).toEqual({ kind: 'code', code: GATE });
    expect(row?.labelKey).toBe('moreMenu.row.admin_accounts');
  });

  it('shows with only role.definition.view, hidden without it', () => {
    expect(visibleMoreRows({ can: makeCan([GATE]), handlers: {}, onLogout: noop })).toContain('admin_accounts');
    expect(visibleMoreRows({ can: makeCan(['admin.staff.list_view']), handlers: {}, onLogout: noop })).not.toContain(
      'admin_accounts',
    );
    expect(visibleMoreRows({ handlers: { admin_accounts: noop }, onLogout: noop })).not.toContain('admin_accounts');
  });

  it.each(['TOHFA_ADMIN', 'FARMER_ADMIN'])('%s holds the gate in docs/rbac.json, so the row shows', (role) => {
    expect(codesHeldBy(role)).toContain(GATE);
    expect(visibleMoreRows({ can: makeCan(codesHeldBy(role)), handlers: {}, onLogout: noop })).toContain('admin_accounts');
  });

  it('label key exists in en and ta, and the Tamil is a real translation', () => {
    const en = (moreMenuEn as Record<string, string>)['moreMenu.row.admin_accounts'];
    const ta = (moreMenuTa as Record<string, string>)['moreMenu.row.admin_accounts'];
    expect(en).toBeTruthy();
    expect(ta).toBeTruthy();
    expect(ta).not.toBe(en);
  });

  it('TOHFA Admin opens AdminAccountsFlow from the row via the adminAccounts sub-flow', () => {
    const routes = read('screens/tohfa-shell/tohfaShellRoutes.ts');
    expect(routes).toMatch(/kind: 'adminAccounts'/);
    const src = read('screens/dashboard/TohfaAdminDashboardScreen.tsx');
    expect(src).toMatch(/admin_accounts: \(\) => open\(\{ kind: 'adminAccounts' \}\)/);
    expect(src).toMatch(/case 'adminAccounts':[\s\S]{0,200}<AdminAccountsFlow[^>]*can=\{adminCan\}[^>]*onBack=\{closeFlow\}/);
  });

  it('Farmer Admin opens AdminAccountsFlow from the row as a sub-view', () => {
    const src = read('screens/dashboard/FarmerAdminDashboardScreen.tsx');
    expect(src).toMatch(/admin_accounts: \(\) => setSubView\('adminAccounts'\)/);
    expect(src).toMatch(/subView === 'adminAccounts'[\s\S]{0,300}<AdminAccountsFlow[\s\S]{0,120}can=\{adminCan\}/);
  });
});

describe('admin accounts entry: warehouse More menu (Main, Sub Warehouse Admin)', () => {
  const item = MORE_OPTION_GROUPS.flatMap((g) => g.items).find((i) => i.id === 'admin_accounts');

  it('has an admin_accounts item', () => {
    expect(item).toBeDefined();
  });

  it('is permitted with only role.definition.view (Main and Sub), not without it', () => {
    expect(isMoreItemPermitted('admin_accounts', true, makeCan([GATE]))).toBe(true);
    expect(isMoreItemPermitted('admin_accounts', false, makeCan([GATE]))).toBe(true);
    expect(isMoreItemPermitted('admin_accounts', true, makeCan([]))).toBe(false);
    expect(isMoreItemPermitted('admin_accounts', false, makeCan(['admin.staff.list_view']))).toBe(false);
  });

  it.each(['MAIN_WH_ADMIN', 'SUB_WH_ADMIN'])('%s holds the gate in docs/rbac.json', (role) => {
    expect(codesHeldBy(role)).toContain(GATE);
    expect(isMoreItemPermitted('admin_accounts', role === 'MAIN_WH_ADMIN', makeCan(codesHeldBy(role)))).toBe(true);
  });

  it('title and subtitle keys exist in en and ta, and the Tamil differs from the English', () => {
    const en = adminEn as Record<string, string>;
    const ta = adminTa as Record<string, string>;
    for (const key of [item?.titleKey, item?.subtitleKey]) {
      expect(key).toBeTruthy();
      expect(en[key!], key).toBeTruthy();
      expect(ta[key!], key).toBeTruthy();
      expect(ta[key!], key).not.toBe(en[key!]);
    }
  });

  it('MoreScreen only draws the item when the host wires onNavigateToAdminAccounts', () => {
    const src = read('screens/warehouse/dashboard-home-more/MoreScreen.tsx');
    expect(src).toMatch(/onNavigateToAdminAccounts\?: \(\(\) => void\) \| undefined;/);
    expect(src).toMatch(/admin_accounts: onNavigateToAdminAccounts,/);
    expect(src).toMatch(/case 'admin_accounts':\s*onNavigateToAdminAccounts\?\.\(\);/);
  });

  it.each(['MainWarehouseAdminDashboardScreen.tsx', 'SubWarehouseAdminDashboardScreen.tsx'])(
    '%s wires the item to AdminAccountsFlow behind can(role.definition.view)',
    (file) => {
      const src = read(`screens/dashboard/${file}`);
      expect(src).toMatch(/onNavigateToAdminAccounts=\{can\('role\.definition\.view'\) \?/);
      expect(src).toMatch(/<AdminAccountsFlow[\s\S]{0,80}can=\{can\}/);
    },
  );
});
