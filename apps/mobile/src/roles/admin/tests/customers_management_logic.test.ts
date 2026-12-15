/**
 * Customers Management (screens/customers-management): the pure mapping.
 * Real figures come from the list summary; every figure with no API field is
 * the one shared dash, so a card is never dropped (owner rule: don't remove any design).
 */
import { describe, expect, it } from 'vitest';
import type { AdminCustomerDashboardDto, AdminCustomerListItemDto } from '../api/customers';
import {
  filterGstBusinessCustomers,
  hasCompleteBusinessDetails,
  isBusinessCustomer,
  isValidGstin,
  normalizeGstinInput,
} from '../screens/customers-management/gstBusinessLogic';
import {
  CUSTOMERS_MGMT_DASH,
  METRIC_KEYS,
  PERIOD_KEYS,
  dashboardMetricValue,
  metricValue,
  searchParam,
  toRecentCustomerView,
  toRegistrationTrendBars,
} from '../screens/customers-management/customersManagementLogic';

const SUMMARY = { total: 18, active: 12, new: 2, individual: 13, business: 5 };

function row(overrides: Partial<AdminCustomerListItemDto> = {}): AdminCustomerListItemDto {
  return {
    id: 'c1',
    customerCode: 'CUS-1011',
    name: 'Lakshmi Narayan',
    mobileMasked: '******0164',
    customerType: 'RETAIL',
    status: 'ACTIVE',
    isNew: true,
    preferredWarehouseId: null,
    totalOrders: 0,
    lastActivityAt: null,
    piiMasked: true,
    createdAt: '2026-10-13T05:00:00.000Z',
    ...overrides,
  };
}

describe('Customers Management metrics', () => {
  it('has the design six cards in order', () => {
    expect(METRIC_KEYS).toEqual(['total', 'newRegistrations', 'individual', 'business', 'recentOrders', 'detailsPending']);
  });

  it('shows Total, New, Individual and Business from the summary', () => {
    expect(metricValue('total', SUMMARY)).toBe('18');
    expect(metricValue('newRegistrations', SUMMARY)).toBe('2');
    expect(metricValue('individual', SUMMARY)).toBe('13');
    expect(metricValue('business', SUMMARY)).toBe('5');
  });

  it('shows the dash, not a hidden card, for the two figures with no API field', () => {
    for (const key of ['recentOrders', 'detailsPending'] as const) {
      expect(metricValue(key, SUMMARY)).toBe(CUSTOMERS_MGMT_DASH);
    }
  });

  it('shows the dash for individual/business when summary omits type counts', () => {
    expect(metricValue('individual', { total: 18, active: 12, new: 2 })).toBe(CUSTOMERS_MGMT_DASH);
    expect(metricValue('business', { total: 18, active: 12, new: 2 })).toBe(CUSTOMERS_MGMT_DASH);
  });

  it('shows the dash everywhere before the summary has loaded', () => {
    for (const key of METRIC_KEYS) expect(metricValue(key, undefined)).toBe(CUSTOMERS_MGMT_DASH);
  });
});

describe('Customers Management search and period', () => {
  it('trims the search and sends nothing when empty', () => {
    expect(searchParam('  ')).toBeUndefined();
    expect(searchParam(' priya ')).toBe('priya');
    expect(searchParam('x'.repeat(150))).toHaveLength(100);
  });

  it('has the design five period chips in order', () => {
    expect(PERIOD_KEYS).toEqual(['thisWeek', 'lastWeek', 'thisMonth', 'last30Days', 'allTime']);
  });
});

describe('Customers Management recent customer card', () => {
  it('BR-92: shows the masked mobile exactly as the server sent it, never the full number', () => {
    const view = toRecentCustomerView(row({ mobile: '+919876500164' }));
    expect(view.subtext).toContain('******0164');
    expect(view.subtext).not.toContain('9876500164');
  });

  it('builds the design title and subtext line', () => {
    const view = toRecentCustomerView(row());
    expect(view.title).toBe('CUS-1011 · Lakshmi Narayan');
    expect(view.subtext).toBe('Individual · ******0164 · Reg. 13 Oct 2026 · No preferred warehouse · No orders yet');
  });

  it('maps ACTIVE and INACTIVE to the success and warning badges', () => {
    expect(toRecentCustomerView(row({ status: 'ACTIVE' })).badgeTone).toBe('active');
    const inactive = toRecentCustomerView(row({ status: 'INACTIVE' }));
    expect(inactive.badgeTone).toBe('inactive');
    expect(inactive.badgeLabel).toBe('Inactive');
  });

  it('counts orders and notes a preferred warehouse', () => {
    expect(toRecentCustomerView(row({ totalOrders: 1, preferredWarehouseId: 'w1' })).subtext).toContain('Preferred warehouse set · 1 order');
    expect(toRecentCustomerView(row({ totalOrders: 4 })).subtext).toContain('4 orders');
  });
});

describe('Customers Management dashboard KPIs and registration trend', () => {
  const DASHBOARD: AdminCustomerDashboardDto = {
    period: 'thisWeek',
    total: 18,
    individual: 13,
    business: 5,
    detailsPending: 3,
    newRegistrations: 4,
    recentOrders: 9,
    registrationsTrend: [
      { label: 'Mon 07', startDate: '2026-12-07', endDate: '2026-12-07', count: 1 },
      { label: 'Tue 08', startDate: '2026-12-08', endDate: '2026-12-08', count: 4 },
      { label: 'Wed 09', startDate: '2026-12-09', endDate: '2026-12-09', count: 0 },
    ],
  };

  it('populates all six metric cards from the dashboard response', () => {
    expect(dashboardMetricValue('total', DASHBOARD)).toBe('18');
    expect(dashboardMetricValue('newRegistrations', DASHBOARD)).toBe('4');
    expect(dashboardMetricValue('individual', DASHBOARD)).toBe('13');
    expect(dashboardMetricValue('business', DASHBOARD)).toBe('5');
    expect(dashboardMetricValue('recentOrders', DASHBOARD)).toBe('9');
    expect(dashboardMetricValue('detailsPending', DASHBOARD)).toBe('3');
  });

  it('falls back to summary for non-period totals before dashboard loads', () => {
    expect(dashboardMetricValue('total', undefined, SUMMARY)).toBe('18');
    expect(dashboardMetricValue('individual', undefined, SUMMARY)).toBe('13');
    expect(dashboardMetricValue('business', undefined, SUMMARY)).toBe('5');
    expect(dashboardMetricValue('recentOrders', undefined, SUMMARY)).toBe(CUSTOMERS_MGMT_DASH);
    expect(dashboardMetricValue('detailsPending', undefined, SUMMARY)).toBe(CUSTOMERS_MGMT_DASH);
  });

  it('scales trend bars against the max bucket and marks empty periods', () => {
    const trend = toRegistrationTrendBars(DASHBOARD.registrationsTrend);
    expect(trend.hasRegistrations).toBe(true);
    expect(trend.rows).toEqual([
      { key: '2026-12-07_2026-12-07', label: 'Mon 07', count: 1, widthPercent: 25 },
      { key: '2026-12-08_2026-12-08', label: 'Tue 08', count: 4, widthPercent: 100 },
      { key: '2026-12-09_2026-12-09', label: 'Wed 09', count: 0, widthPercent: 0 },
    ]);

    expect(
      toRegistrationTrendBars([
        { label: 'Mon 07', startDate: '2026-12-07', endDate: '2026-12-07', count: 0 },
      ]),
    ).toEqual({ rows: [], hasRegistrations: false });
    expect(toRegistrationTrendBars(undefined)).toEqual({ rows: [], hasRegistrations: false });
  });
});

describe('GST & Business logic', () => {
  it('filters business customers by All, Pending, and Verified', () => {
    const retail = row({ id: 'r1', customerType: 'RETAIL' });
    const pendingB2b = row({
      id: 'b1',
      customerType: 'B2B',
      businessName: 'Mari hotel',
      gstin: null,
      gstVerified: false,
    });
    const unverifiedHoreca = row({
      id: 'h1',
      customerType: 'HORECA',
      businessName: 'Nilgiri Cafe',
      gstin: '33AABCT1332L1ZZ',
      gstVerified: false,
    });
    const verifiedB2b = row({
      id: 'b2',
      customerType: 'B2B',
      businessName: 'Green Mart',
      gstin: '33AABCT1332L2ZY',
      gstVerified: true,
    });
    const items = [retail, pendingB2b, unverifiedHoreca, verifiedB2b];

    expect(isBusinessCustomer(retail)).toBe(false);
    expect(isBusinessCustomer(pendingB2b)).toBe(true);
    expect(hasCompleteBusinessDetails(verifiedB2b)).toBe(true);
    expect(hasCompleteBusinessDetails(unverifiedHoreca)).toBe(false);

    expect(filterGstBusinessCustomers(items, 'All').map((x) => x.id)).toEqual(['b1', 'h1', 'b2']);
    expect(filterGstBusinessCustomers(items, 'Pending').map((x) => x.id)).toEqual(['b1', 'h1']);
    expect(filterGstBusinessCustomers(items, 'Verified').map((x) => x.id)).toEqual(['b2']);
  });

  it('normalizes and validates Indian 15-character GSTINs', () => {
    expect(normalizeGstinInput('  ')).toBeNull();
    expect(normalizeGstinInput(' 33aabct1332l1zz ')).toBe('33AABCT1332L1ZZ');
    expect(isValidGstin('33AABCT1332L1ZZ')).toBe(true);
    expect(isValidGstin('INVALID')).toBe(false);
  });
});
