/**
 * Dashboard Home links: where each KPI tile and Quick Access shortcut goes, and who may follow it.
 * Run with `pnpm test:unit`. The destinations mirror the Super Admin mobile Home (Dev:
 * SuperAdminDashboardScreen.tsx); the access codes must stay the ones app.routes.ts guards with.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { initialHomeFigures, type DashboardHomeFigures } from '../src/app/features/dashboard/dashboard-home.logic';
import { HOME_LINKS, canFollow, homeKpiTiles, hasKpiError, quickActions, type HomeAccess } from '../src/app/features/dashboard/dashboard-home-links.logic';

const holding = (...codes: string[]): HomeAccess => ({ can: (c) => codes.includes(c), canMutate: (c) => codes.includes(c) });
const ALL: HomeAccess = { can: () => true, canMutate: () => true };
const NONE = holding();

const ready: DashboardHomeFigures = {
  ...initialHomeFigures(() => true),
  farmers: { state: 'ready', value: { totalFarmers: 12, pendingApplications: 0, activeFarmers: 9, deactivatedFarmers: 3 } },
  pendingListings: { state: 'ready', value: null },
  totalCustomers: { state: 'error', value: null },
  staffAndAdmins: { state: 'ready', value: 7 },
};

describe('route guards', () => {
  const routes = readFileSync(new URL('../src/app/app.routes.ts', import.meta.url), 'utf8');
  for (const [name, link] of Object.entries(HOME_LINKS)) {
    it(`${name}: uses the code that guards ${link.path}`, () => {
      const at = routes.indexOf(`path: '${link.path.slice(1)}',`, routes.indexOf('export const routes'));
      assert.notEqual(at, -1, `${link.path} is not a route`);
      const guard = /canActivate: \[(\w+)Guard\('([^']+)'\)\]/.exec(routes.slice(at));
      assert.deepEqual([guard?.[1], guard?.[2]], [link.guard, link.code]);
    });
  }
});

describe('KPI tiles', () => {
  it('are the 8 mobile cards, in mobile order, each with its destination', () => {
    assert.deepEqual(
      homeKpiTiles(ready, ALL).map((t) => [t.label, t.value, t.link?.path]),
      [
        ['Total Farmers', '12', '/farmers'],
        ['Pending Applications', '0', '/farmer-applications'],
        ['Active Farmers', '9', '/farmers'],
        ['Deactivated Farmers', '3', '/farmers'],
        ['Pending Listings', '—', '/approvals'],
        ['Active Audits', '—', '/audits'],
        ['Total Customers', '—', '/customers'],
        ['Staff & Admins', '7', '/admin-accounts'],
      ],
    );
  });

  it('mark the dash as unknown but a real 0 as known', () => {
    const known = Object.fromEntries(homeKpiTiles(ready, ALL).map((t) => [t.id, t.known]));
    assert.equal(known['pendingApplications'], true);
    assert.equal(known['pendingListings'], false);
    assert.equal(known['activeAudits'], false);
  });

  it('are not links without the read gate or without the target route', () => {
    assert.ok(homeKpiTiles(initialHomeFigures(NONE.can), NONE).every((t) => t.state === 'ungated' && t.link === null));
    // Reads the accounts, but /admin-accounts needs role.definition.view.
    const reader = holding('admin.staff.list_view');
    const tile = homeKpiTiles(initialHomeFigures(reader.can), reader).find((t) => t.id === 'staffAndAdmins');
    assert.deepEqual([tile?.state, tile?.link], ['loading', null]);
    // May open /approvals, but the listings count itself is not permitted.
    const lister = holding('farmer.application.list_pending');
    assert.equal(homeKpiTiles(initialHomeFigures(lister.can), lister).find((t) => t.id === 'pendingListings')?.link, null);
  });

  it('report a failed count', () => {
    assert.equal(hasKpiError(ready), true);
    assert.equal(hasKpiError(initialHomeFigures(() => true)), false);
  });
});

describe('Quick Access', () => {
  it('is the 8 mobile shortcuts, in mobile order', () => {
    assert.deepEqual(
      quickActions(ALL).map((a) => [a.label, a.link.path, a.link.query ?? {}]),
      [
        ['Configure Allocation', '/allocations/split', { from: 'dashboard' }],
        ['Approval Inbox', '/approvals', { from: 'dashboard' }],
        ['Manage Transfers', '/transfers', { from: 'dashboard' }],
        ['Work Queue', '/notifications/tasks', {}],
        ['Create Admin', '/admin-accounts', { view: 'create' }],
        ['Alert Thresholds', '/reports', { view: 'alert-thresholds' }],
        ['Fair Prices', '/pricing', { tab: 'fair-prices', from: 'dashboard' }],
        ['Manage Retail Prices', '/pricing', { tab: 'retail-prices', from: 'dashboard' }],
      ],
    );
    assert.deepEqual(quickActions(NONE), []);
  });

  it('BR-12: view scope does not offer the allocation form (mutation guard)', () => {
    const viewer: HomeAccess = { can: () => true, canMutate: () => false };
    assert.ok(!quickActions(viewer).some((a) => a.id === 'allocation'));
  });

  it('needs the code of the inner view as well as the route', () => {
    assert.equal(canFollow(HOME_LINKS.createAdmin, holding('role.definition.view')), false);
    assert.equal(canFollow(HOME_LINKS.createAdmin, holding('role.definition.view', 'admin.farmer_admin.create')), true);
    assert.equal(canFollow(HOME_LINKS.activity, holding('role.definition.view')), false);
    assert.equal(canFollow(HOME_LINKS.activity, holding('role.definition.view', 'auditlog.view')), true);
    assert.equal(canFollow(HOME_LINKS.retailPrices, holding('pricing.fair_price.view')), false);
  });

  it('every gate code exists in docs/rbac.json', () => {
    const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const codes = new Set(rbac.permissions.map((p) => p.code));
    for (const link of Object.values(HOME_LINKS)) assert.ok(codes.has(link.code), link.code);
  });
});
