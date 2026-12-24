/**
 * Customers Management hub: the period dashboard (GET /admin/customers/dashboard), its six cards,
 * the registrations trend bars and the directory page size, ported from the Super Admin mobile
 * screen (Dev: apps/mobile/src/roles/admin/screens/customers-management/customersManagementLogic.ts,
 * CustomersManagementScreen.tsx). Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PERIOD,
  DIRECTORY_PAGE_LIMIT,
  dashboardMetricValue,
  directoryListParams,
  parseCustomerDashboard,
  registrationsHeading,
  toRegistrationTrendBars,
  type AdminCustomerDashboardDto,
  type CustomerListSummaryDto,
} from '../src/app/features/customers/customers.logic';

const DASHBOARD: AdminCustomerDashboardDto = {
  period: 'thisWeek',
  total: 14,
  individual: 13,
  business: 1,
  detailsPending: 1,
  newRegistrations: 4,
  recentOrders: 2,
  registrationsTrend: [
    { label: 'Mon', startDate: '2026-12-21', endDate: '2026-12-21', count: 1 },
    { label: 'Tue', startDate: '2026-12-22', endDate: '2026-12-22', count: 3 },
    { label: 'Wed', startDate: '2026-12-23', endDate: '2026-12-23', count: 0 },
  ],
};

const SUMMARY: CustomerListSummaryDto = {
  total: 14,
  active: 3,
  new: 2,
  individual: 13,
  business: 1,
  businessIncomplete: 1,
  byType: { retail: 13, b2b: 1, horeca: 0, individual: 13, business: 1 },
};

describe('hub dashboard cards', () => {
  it('all six cards come from the dashboard once it has loaded', () => {
    assert.equal(DEFAULT_PERIOD, 'thisWeek');
    assert.deepEqual(
      (['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending'] as const).map((k) =>
        dashboardMetricValue(k, DASHBOARD, SUMMARY),
      ),
      ['14', '4', '13', '1', '2', '1'],
    );
  });
  it('BR-91j: without the dashboard (loading or failed) Total, Individual and Business fall back to the list summary; the period cards dash', () => {
    assert.deepEqual(
      (['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending'] as const).map((k) =>
        dashboardMetricValue(k, undefined, SUMMARY),
      ),
      ['14', '—', '13', '1', '—', '—'],
    );
    assert.equal(dashboardMetricValue('business', undefined, undefined), '—');
  });
  it('a 200 whose body is not the dashboard shape is rejected (error + Retry, never zeros)', () => {
    assert.deepEqual(parseCustomerDashboard(DASHBOARD), DASHBOARD);
    for (const bad of [null, {}, { ...DASHBOARD, total: '14' }, { ...DASHBOARD, registrationsTrend: null }, { ...DASHBOARD, registrationsTrend: [{ label: 'x', count: '1' }] }]) {
      assert.equal(parseCustomerDashboard(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('hub registrations trend', () => {
  it('bars are proportional to the busiest bucket', () => {
    const t = toRegistrationTrendBars(DASHBOARD.registrationsTrend);
    assert.equal(t.hasRegistrations, true);
    assert.deepEqual(
      t.rows.map((r) => [r.label, r.count, r.widthPercent]),
      [
        ['Mon', 1, 33],
        ['Tue', 3, 100],
        ['Wed', 0, 0],
      ],
    );
  });
  it('no buckets, or only zero buckets, is the empty state', () => {
    assert.deepEqual(toRegistrationTrendBars([]), { rows: [], hasRegistrations: false });
    assert.deepEqual(toRegistrationTrendBars(undefined), { rows: [], hasRegistrations: false });
    assert.equal(toRegistrationTrendBars([{ label: 'Mon', startDate: '2026-12-21', endDate: '2026-12-21', count: 0 }]).hasRegistrations, false);
  });
  it('the section heading names the period', () => {
    assert.equal(registrationsHeading('thisWeek'), 'New registrations this period · This week');
    assert.equal(registrationsHeading('last30Days'), 'New registrations this period · Last 30 days');
  });
});

describe('Customer Directory request', () => {
  it('asks for 100 customers a page', () => {
    assert.equal(DIRECTORY_PAGE_LIMIT, 100);
    assert.deepEqual(directoryListParams(undefined, undefined), { q: undefined, cursor: undefined, limit: 100 });
    assert.deepEqual(directoryListParams('srini', 'c1'), { q: 'srini', cursor: 'c1', limit: 100 });
  });
});
