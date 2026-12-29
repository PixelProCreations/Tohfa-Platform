/**
 * Review 23 Dec 2026, C9 and D1-D3: the finance overview shows the figures the
 * finance API returns, Android back goes one step back inside Finance, Sales
 * and Settings, and the Home activity rows and the header bells open the
 * screens they name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn(), fetchMe: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));
vi.mock('../../farmer/api/auth', () => ({ fetchMe: http.fetchMe, getPrimaryAdminRole: () => null }));

import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import { TohfaAdminDashboardScreen } from '../screens/dashboard/TohfaAdminDashboardScreen';
import { FinanceManagementFlow } from '../screens/finance/FinanceManagementFlow';
import { TohfaAdminSettingsScreen } from '../screens/settings/TohfaAdminSettingsScreen';
import { istToday } from '../screens/warehouse/finance-expenses/mappers';
import { backListeners, hardwareBack, pressId, pressLabel, pressText } from './r14_mocks';
import { allText, byId, mount } from './w1_harness';

const noop = () => undefined;
const PAGE = { nextCursor: null, hasMore: false };
const today = istToday();
const FINANCE = ['finance.dashboard.view', 'finance.sales_income.view', 'finance.expense.log', 'warehouse.all.view', 'payout.dues.view'];
const answers: [string, unknown][] = [
  ['/auth/me/sessions', []],
  ['/admin/help', { articles: [], items: [], categories: [], contact: { phone: null, email: null } }],
  ['/help', { articles: [], items: [], categories: [], contact: { phone: null, email: null } }],
  ['/notification-preferences/admin', { items: [] }],
  ['/admin/finance/summary', { from: null, to: null, salesRevenue: '900.00', farmerPurchaseValue: '711.00', outstandingDues: '5.00', expenses: '6.00', walletLiability: '722.00', pendingPayouts: { count: 3, total: '733.00' }, refunds: '744.00', netSummary: '55555.00' }],
  ['/admin/finance/by-warehouse', { from: null, to: null, items: [{ warehouseId: 'w1', warehouseName: 'Coonoor Hub', revenue: '811.00', expenses: '822.00' }] }],
  ['/admin/finance/time-series', { metric: 'purchase', period: 'day', buckets: [{ date: today, value: '833.00' }] }],
  ['/admin/finance/reports/revenue', { from: '', to: '', summary: { count: 2, total: '900.00' }, byDay: [{ date: today, count: 1, total: '844.00' }], byChannel: [], byPaymentMethod: [] }],
  ['/admin/finance/reports/expenses', { from: '', to: '', summary: { count: 2, total: '90.00' }, byDay: [], byCategory: [], byPaymentMethod: [] }],
  ['/admin/finance/revenue', { items: [], summary: { count: 0, total: '0.00', byChannel: [] }, page: PAGE }],
  ['/admin/payout-dues', { items: [], page: PAGE, totals: { totalDue: '5.00', farmerCount: 1 } }],
  ['/warehouses', { items: [{ id: 'w1', code: 'A', name: 'Coonoor Hub' }], page: 1, pageSize: 100, total: 1 }],
  ['/admin/audit-log', { items: [{ id: 'a1', actorId: 'u1', actorType: 'USER', actorRole: 'ROLE_A', warehouseId: null, outcome: 'ALLOWED', changedFields: null, correlationId: null, ip: null, action: 'listing.approve', at: '2026-12-22T06:00:00Z', entityType: 'listing', entityId: 'x', before: null, after: null }], page: PAGE, nextCursor: null }],
];
const paths = () => http.request.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  backListeners.length = 0;
  http.request.mockReset();
  http.request.mockImplementation(async (path: string) => {
    const hit = answers.find(([k]) => path.startsWith(k));
    if (hit) return hit[1];
    if (path.split('?')[0] === '/admin/zones') return [];
    return { items: [], zones: [], page: PAGE, nextCursor: null, total: 0 };
  });
});
const after = (lines: string[], label: string) => lines[lines.indexOf(label) + 1];

describe('C9: finance overview', () => {
  it('fills the cards, the day and the warehouses from the finance API; Net stays a dash', async () => {
    const text = allText(await mount(<FinanceManagementFlow can={makeCan(FINANCE)} onBack={noop} />));
    for (const v of ['₹711', '₹722', '₹733', '₹744']) expect(text, v).toContain(v);
    expect(text).not.toContain('55,555');
    expect(text).toContain('₹811');
    expect(text).toContain('₹822');
    const lines = text.split('\n');
    expect(after(lines, 'Purchase')).toBe('₹833');
    expect(after(lines, 'Revenue')).toBe('₹844');
    expect(after(lines, 'Expense')).toBe('₹0');
    expect(after(lines, 'Pending')).toBe('—');
    expect(text).not.toContain(t('wiringFinance.flow.lastUpdated', { when: '—' }));
  });
  it('without the dashboard code it does not ask and shows dashes', async () => {
    const lines = allText(await mount(<FinanceManagementFlow can={makeCan([])} onBack={noop} />)).split('\n');
    expect(paths().filter((p) => /finance\/(summary|by-warehouse|time-series)/.test(p))).toEqual([]);
    expect(after(lines, 'Purchase')).toBe('—');
  });
});

describe('D1: Android back goes one step back', () => {
  it('Finance: record -> list -> overview -> out', async () => {
    const tree = await mount(<FinanceManagementFlow can={makeCan(FINANCE)} onBack={noop} />);
    const overview = allText(tree);
    await pressText(tree, 'Create or View Invoice');
    expect(allText(tree)).not.toBe(overview);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Create or View Invoice');
    await pressText(tree, 'Customer Wallet');
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Create or View Invoice');
    expect(await hardwareBack()).toBe(false);
  });
  it('Finance: an inner page of a sub-screen returns to that sub-screen', async () => {
    const tree = await mount(<FinanceManagementFlow can={makeCan([...FINANCE, 'report.export.file'])} onBack={noop} initialSubScreen="reportExport" />);
    const list = allText(tree);
    await pressLabel(tree, 'Create export report');
    expect(allText(tree)).not.toBe(list);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toBe(list);
  });
  it('Settings: security -> change password -> security -> hub -> out', async () => {
    const tree = await mount(<TohfaAdminSettingsScreen can={makeCan([])} onBack={noop} />);
    const hub = allText(tree);
    await pressText(tree, t('settings.row.security'));
    const security = allText(tree);
    expect(security).not.toBe(hub);
    await pressText(tree, 'Password');
    expect(allText(tree)).toContain(t('settings.changePassword.current'));
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toBe(security);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toBe(hub);
    expect(await hardwareBack()).toBe(false);
  });
});

async function shell(permissions: string[]) {
  http.fetchMe.mockResolvedValue({ id: 'u1', fullName: 'Test Admin', roles: [{ code: 'ROLE_A' }], permissions });
  return mount(<TohfaAdminDashboardScreen />);
}
describe('D2: Home recent activity', () => {
  it('opens the activity log, and back returns Home', async () => {
    const tree = await shell(['auditlog.view', 'auth.principal.view_own']);
    await pressId(tree, 'home.activity.card');
    expect(byId(tree, 'home.activity.card')).toHaveLength(0);
    expect(allText(tree)).toContain('Admin Activity Audit');
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'home.activity.card').length).toBeGreaterThan(0);
  });
});

describe('D3: header bells', () => {
  it.each([
    ['disputes', 'dispute.farmer.mediate', 'disputes.notifications', 'disputes.back'],
    ['pricing', 'pricing.fair_price.view', 'pricingHome.notifications', 'pricingHome.notifications'],
  ])('the %s bell opens Notifications and back returns to it', async (row, code, bell, still) => {
    const tree = await shell([code, 'notification.own.view']);
    await pressId(tree, 'tohfaShell.tab.More');
    await pressId(tree, `moreMenu.row.${row}`);
    await pressId(tree, bell);
    expect(byId(tree, still)).toHaveLength(0);
    expect(paths().some((p) => p.includes('notifications'))).toBe(true);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, still).length).toBeGreaterThan(0);
  });
});
