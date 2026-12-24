/**
 * Super Admin shell, Overview (Home) tab (screens/dashboard/SuperAdminDashboardScreen.tsx):
 * the greeting and every figure on it, for the CURRENT design (origin/Superadmin-main:
 * the 8-card "Platform KPIs" grid, Market Control, Quick Access, Work Queue, Approval
 * Inbox, Recent Activity).
 *
 * Rewritten 2026-11-25 (W6). The 2026-11-19 version tested an older layout (Revenue
 * MTD, Warehouses Active "3 / 4", approvals and compliance cards, `saShell.home.*`)
 * that the design replaced. Every honesty guarantee it encoded is kept here:
 *
 *   - the greeting shows what /auth/me returned, ALWAYS, and never a person;
 *     loading shows the loading text, failure shows the dash;
 *   - a card with an endpoint shows the server's value (a real 0 is "0");
 *   - a card with no endpoint shows ADMIN_NO_VALUE, and the card still renders;
 *   - one page of a list is never shown as a total;
 *   - loading, failure and missing permission render every card with the dash,
 *     and a read the role may not make is never fired;
 *   - none of the old fabrications nor the design's 8 literal KPI values render;
 *   - the screen never compares a role string.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type * as CustomersModule from '../api/customers';
import type * as AdminAccountsModule from '../api/adminAccounts';
import type * as StaffModule from '../api/staff';
import type * as FarmersModule from '../api/farmers';
import type * as ListingsModule from '../api/listings';
import type * as NotificationsModule from '../api/notifications';
import type * as AuditsModule from '../api/audits';
import type * as TasksModule from '../api/tasks';
import type * as ApprovalsModule from '../api/approvals';
import type * as AuditLogModule from '../api/auditLog';
import type * as WarehouseListModule from '../api/warehouseList';
import type * as MarketControlModule from '../api/marketControl';

const h = vi.hoisted(() => {
  const stub = (name: string) => {
    const C = (_props: Record<string, unknown>) => null;
    C.displayName = name;
    return C;
  };
  return {
    stub,
    fetchMe: vi.fn(),
    alert: vi.fn(),
    getFarmerSummary: vi.fn(),
    listCustomers: vi.fn(),
    listAdminAccounts: vi.fn(),
    countActiveStaff: vi.fn(),
    listAdminListings: vi.fn(),
    listNotifications: vi.fn(),
    listAudits: vi.fn(),
    getAuditCompliance: vi.fn(),
    listTasks: vi.fn(),
    listApprovals: vi.fn(),
    listAuditLog: vi.fn(),
    listAllWarehouses: vi.fn(),
    getMarketStatus: vi.fn(),
    listMarketSchedules: vi.fn(),
    setMarketStatus: vi.fn(),
  };
});

vi.mock('react-native', () => ({
  Alert: { alert: h.alert },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  ActivityIndicator: 'ActivityIndicator',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));
vi.mock('../../farmer/api/auth', () => ({ fetchMe: h.fetchMe }));

// The reads the Home tab may make; everything else about these modules is real.
vi.mock('../api/farmers', async (importOriginal) => ({
  ...(await importOriginal<typeof FarmersModule>()),
  getFarmerSummary: h.getFarmerSummary,
}));
vi.mock('../api/customers', async (importOriginal) => ({
  ...(await importOriginal<typeof CustomersModule>()),
  listCustomers: h.listCustomers,
}));
vi.mock('../api/adminAccounts', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminAccountsModule>()),
  listAdminAccounts: h.listAdminAccounts,
}));
vi.mock('../api/staff', async (importOriginal) => ({
  ...(await importOriginal<typeof StaffModule>()),
  countActiveStaff: h.countActiveStaff,
}));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<typeof ListingsModule>()),
  listAdminListings: h.listAdminListings,
}));
vi.mock('../api/notifications', async (importOriginal) => ({
  ...(await importOriginal<typeof NotificationsModule>()),
  listNotifications: h.listNotifications,
}));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<typeof AuditsModule>()),
  listAudits: h.listAudits,
  getAuditCompliance: h.getAuditCompliance,
}));
vi.mock('../api/tasks', async (importOriginal) => ({
  ...(await importOriginal<typeof TasksModule>()),
  listTasks: h.listTasks,
}));
vi.mock('../api/approvals', async (importOriginal) => ({
  ...(await importOriginal<typeof ApprovalsModule>()),
  listApprovals: h.listApprovals,
}));
vi.mock('../api/auditLog', async (importOriginal) => ({
  ...(await importOriginal<typeof AuditLogModule>()),
  listAuditLog: h.listAuditLog,
}));

// Market Control card (BR-296): the warehouse list and per-warehouse market reads/writes.
vi.mock('../api/warehouseList', async (importOriginal) => ({
  ...(await importOriginal<typeof WarehouseListModule>()),
  listAllWarehouses: h.listAllWarehouses,
}));
vi.mock('../api/marketControl', async (importOriginal) => ({
  ...(await importOriginal<typeof MarketControlModule>()),
  getMarketStatus: h.getMarketStatus,
  listMarketSchedules: h.listMarketSchedules,
  setMarketStatus: h.setMarketStatus,
}));

// Every destination the shell can mount: stubbed. This tests the Home tab only.
vi.mock('../screens/dashboard/AdminProfileScreen', () => ({ AdminProfileScreen: h.stub('AdminProfileScreen') }));
vi.mock('../screens/warehouse/notifications/NotificationsFlow', () => ({ NotificationsFlow: h.stub('NotificationsFlow') }));
vi.mock('../screens/pricing/PricingFlow', () => ({ PricingFlow: h.stub('PricingFlow') }));
vi.mock('../screens/farmers/FarmerManagementFlow', () => ({ FarmerManagementFlow: h.stub('FarmerManagementFlow') }));
vi.mock('../screens/dashboard/CreateAdminAccountScreen', () => ({ CreateAdminAccountScreen: h.stub('CreateAdminAccountScreen') }));
vi.mock('../screens/dashboard/ManageAdminsScreen', () => ({ ManageAdminsScreen: h.stub('ManageAdminsScreen') }));
vi.mock('../screens/dashboard/AdminDetailProfileScreen', () => ({ AdminDetailProfileScreen: h.stub('AdminDetailProfileScreen') }));
vi.mock('../screens/dashboard/AdminPermissionsMatrixScreen', () => ({ AdminPermissionsMatrixScreen: h.stub('AdminPermissionsMatrixScreen') }));
vi.mock('../screens/dashboard/AdminActivityLogsScreen', () => ({ AdminActivityLogsScreen: h.stub('AdminActivityLogsScreen') }));
vi.mock('../screens/dashboard/SystemSettingsFlow', () => ({ SystemSettingsFlow: h.stub('SystemSettingsFlow') }));
vi.mock('../screens/dashboard/dashboard-switch/DashboardViewAsHost', () => ({ DashboardViewAsHost: h.stub('DashboardViewAsHost') }));
vi.mock('../screens/dashboard/dashboard-switch/DashboardSwitcherScreen', () => ({ DashboardSwitcherScreen: h.stub('DashboardSwitcherScreen') }));
vi.mock('../screens/dashboard/AdminRequestsApprovalScreen', () => ({ AdminRequestsApprovalScreen: h.stub('AdminRequestsApprovalScreen') }));
vi.mock('../screens/reports', () => ({
  AdminReportsMainScreen: h.stub('AdminReportsMainScreen'),
  AnalyticsDashboardScreen: h.stub('AnalyticsDashboardScreen'),
  FarmerPerformanceReportScreen: h.stub('FarmerPerformanceReportScreen'),
  WarehouseOpsReportScreen: h.stub('WarehouseOpsReportScreen'),
  ReportBuilderScreen: h.stub('ReportBuilderScreen'),
  SystemAlertsScreen: h.stub('SystemAlertsScreen'),
  AnnouncementsScreen: h.stub('AnnouncementsScreen'),
  AllRecentReportsScreen: h.stub('AllRecentReportsScreen'),
}));
vi.mock('../screens/finance', () => ({
  FinanceManagementFlow: h.stub('FinanceManagementFlow'),
  PLStatementScreen: h.stub('PLStatementScreen'),
  PayoutProcessingScreen: h.stub('PayoutProcessingScreen'),
  ProfitLossScreen: h.stub('ProfitLossScreen'),
  PaymentMethodsScreen: h.stub('PaymentMethodsScreen'),
}));
vi.mock('../screens/produce', () => ({ ProduceControlFlow: h.stub('ProduceControlFlow') }));
vi.mock('../screens/purchase-orders/PurchaseOrdersFlow', () => ({ PurchaseOrdersFlow: h.stub('PurchaseOrdersFlow') }));
vi.mock('../screens/customers-management', () => ({
  CustomersManagementFlow: h.stub('CustomersManagementFlow'),
  CustomersManagementScreen: h.stub('CustomersManagementScreen'),
}));
vi.mock('../screens/warehouse/customers/CustomersFlow', () => ({ CustomersFlow: h.stub('CustomersFlow') }));
vi.mock('../screens/warehouse/inventory/InventoryFlow', () => ({ InventoryFlow: h.stub('InventoryFlow') }));
vi.mock('../screens/warehouse/orders/OrdersFlow', () => ({ OrdersFlow: h.stub('OrdersFlow') }));
vi.mock('../screens/warehouse/staff-attendance/StaffFlow', () => ({ StaffFlow: h.stub('StaffFlow') }));
vi.mock('../screens/audits/AuditManagementFlow', () => ({ AuditManagementFlow: h.stub('AuditManagementFlow') }));

import { SuperAdminDashboardScreen } from '../screens/dashboard/SuperAdminDashboardScreen';
import { OverviewDashboardCard } from '../components/OverviewDashboardCard';
import { OverviewApprovalCard, OverviewQueueCard } from '../components/OverviewSuperAdminCards';
import {
  adminGreetingKey,
  adminPhaseSubtitle,
  adminWeatherDisplay,
  greetingNameText,
  lastUpdatedText,
  saHomeKpiValues,
  unreadBadgeText,
} from '../screens/dashboard/superAdminHomeFigures';
import { clearAdminWeatherCache } from '../api/weather';
import { tohfaDateStamp } from '../screens/tohfa-home/tohfaHomeLogic';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import { en, t } from '../i18n';

/** Codes the Home tab's wired reads are gated on (docs/rbac.json x-permission of each route). */
const HOME_GRANTS = ['farmer.profile.view_all', 'customer.list.view', 'listing.queue.view_pending', 'notification.own.view', 'admin.staff.list_view'];

/** The literals the old layout invented. None of them may ever render again. */
const FABRICATIONS = ['Rajesh Kumar', '1,284', '6,502', '18.4L', '3 payouts', '2 Sub Warehouse'];

/** The design's literal KPI values (origin/Superadmin-main). None may be shown as a KPI value. */
const DESIGN_LITERALS = ['214', '9', '196', '5', '6', '18', '27'];

/** The design's fixture rows and stamps on the Home tab. */
const HOME_FIXTURES = [
  'PAY-0002',
  'APP-2026-0101',
  'Sathish Kumar',
  'AUD-2026-0052',
  'TR-0015',
  'Demo TOHFA Admin',
  'Demo Main Warehouse Admin',
  'Fair Price ceiling updated',
  'Sub Warehouse Admin account created',
  'Channel Allocation updated',
  'Auto Closes at 11:00 AM',
  'Auto Open at 06:00 AM',
  '13 Oct 2026',
  '10:45 · All details',
];

/** The 8 KPI card titles of the current design, in order. */
const KPI_TITLES = [
  'superAdminDashboard.kpi.totalFarmers',
  'superAdminDashboard.kpi.pendingApplications',
  'superAdminDashboard.kpi.activeFarmers',
  'superAdminDashboard.kpi.deactivatedFarmers',
  'superAdminDashboard.kpi.pendingListings',
  'superAdminDashboard.kpi.activeAudits',
  'superAdminDashboard.kpi.totalCustomers',
  'superAdminDashboard.kpi.staffAndAdmins',
] as const;

/** Every section the design draws on the Home tab; all must render in every state. */
const SECTION_LABELS = [
  'superAdminDashboard.market.title',
  'superAdminDashboard.market.upcoming',
  'superAdminDashboard.section.quickAccess',
  'superAdminDashboard.section.workQueue',
  'superAdminDashboard.section.approvalInbox',
  'superAdminDashboard.section.recentActivity',
] as const;

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('\n');
  const json = node as { children?: unknown };
  return textOf(json.children);
}

const allText = (tree: renderer.ReactTestRenderer): string => textOf(tree.toJSON());

/** title -> value of every KPI card on screen. */
function kpis(tree: renderer.ReactTestRenderer): Record<string, string> {
  const out: Record<string, string> = {};
  for (const card of tree.root.findAllByType(OverviewDashboardCard)) {
    out[String(card.props.title)] = String(card.props.value);
  }
  return out;
}

const kpi = (tree: renderer.ReactTestRenderer, key: (typeof KPI_TITLES)[number]) => kpis(tree)[t(key)];

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const isMounted = (tree: renderer.ReactTestRenderer, name: string) =>
  tree.root.findAll((n) => (n.type as { displayName?: string }).displayName === name).length > 0;
const auditFlow = (tree: renderer.ReactTestRenderer) => {
  const nodes = tree.root.findAll((n) => (n.type as { displayName?: string }).displayName === 'SystemSettingsFlow');
  expect(nodes.length, 'SystemSettingsFlow mounted').toBeGreaterThan(0);
  return nodes[0]!;
};

async function mount(opts: { settle?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <SuperAdminDashboardScreen onSignOut={() => undefined} />
      </QueryClientProvider>,
    );
  });
  if (opts.settle !== false) await flush();
  return tree;
}

function signedIn(fullName: string, permissions: readonly string[] = HOME_GRANTS) {
  h.fetchMe.mockResolvedValue({ id: 'u1', fullName, roles: [{ code: 'SUPER_ADMIN' }], permissions });
}

function listingDto(id: string, farmerName: string) {
  return {
    id,
    cropId: 'c1',
    cropName: 'Carrot',
    grade: 'GRADE_1',
    quantityKg: '40',
    askingPricePerKg: '30.00',
    status: 'PENDING_APPROVAL',
    createdAt: '2026-11-20T04:00:00.000Z',
    farmerName,
  };
}

const READS = () => [
  h.getFarmerSummary,
  h.listCustomers,
  h.listAdminListings,
  h.listNotifications,
  h.listTasks,
  h.listApprovals,
  h.listAuditLog,
];

beforeEach(() => {
  signedIn('Super Administrator');
  h.getFarmerSummary.mockResolvedValue({
    totalFarmers: 3,
    pendingApplications: 1,
    activeFarmers: 2,
    deactivatedFarmers: 0,
    inactiveFarmers: 1,
    expiredCertifications: 0,
    activeSubscriptions: 0,
    approvalInbox: 0,
    zones: [],
  });
  // One row on the page, 42 in the visible set: the card must say 42.
  h.listCustomers.mockResolvedValue({
    items: [{ id: 'c1' }],
    page: { nextCursor: 'next', hasMore: true },
    summary: { total: 42, active: 40, new: 2 },
  });
  // 10 active admin accounts + 2 active staff: the Staff & Admins card must say 12.
  h.listAdminAccounts.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false }, summary: { total: 10 } });
  h.countActiveStaff.mockResolvedValue(2);
  h.listAdminListings.mockResolvedValue({
    items: [listingDto('l1', 'Anitha'), listingDto('l2', 'Babu')],
    page: { nextCursor: null, hasMore: false },
  });
  h.listNotifications.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false }, unreadCount: 7 });
  h.listTasks.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  h.listApprovals.mockResolvedValue({
    items: [],
    totals: { payout: 0, listing: 0, application: 0, return: 0, expense: 0, document: 0 },
  });
  h.listAuditLog.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  clearAdminWeatherCache();
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Super Admin home: the greeting shows the server name, never a person', () => {
  it("shows 'Super Administrator' when that is what /auth/me returned", async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(t(adminGreetingKey(new Date()), { name: 'Super Administrator' }));
    expect(text).not.toContain('Rajesh Kumar');
  });

  it("shows a real admin's own name", async () => {
    signedIn('Meena Krishnan');
    const tree = await mount();
    expect(allText(tree)).toContain(t(adminGreetingKey(new Date()), { name: 'Meena Krishnan' }));
  });

  it('shows the loading state, not a placeholder person, before /auth/me answers', async () => {
    h.fetchMe.mockReturnValue(new Promise(() => undefined));
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(t(adminGreetingKey(new Date()), { name: t('async.loading') }));
    expect(text).not.toContain(t(adminGreetingKey(new Date()), { name: 'Super Admin' }));
    for (const fake of FABRICATIONS) expect(text).not.toContain(fake);
  });

  it('shows the dash, not a name, when /auth/me fails', async () => {
    h.fetchMe.mockRejectedValue(new Error('offline'));
    // /auth/me is retried (1s, 2s, 4s) before it counts as failed: the dash and the Retry banner appear after that.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let tree!: renderer.ReactTestRenderer;
    try {
      tree = await mount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
    } finally {
      vi.useRealTimers();
    }
    const text = allText(tree);
    expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'adminSession.error')).toHaveLength(1);
    expect(text).not.toContain('Rajesh Kumar');
    expect(text).toContain(t(adminGreetingKey(new Date()), { name: ADMIN_NO_VALUE }));
  });

  it('dynamic IST greeting and phase subtitle switch by hour of day', () => {
    expect(adminGreetingKey(new Date('2026-12-01T03:00:00Z'))).toBe('homeDashboards.greeting.morning');
    expect(adminGreetingKey(new Date('2026-12-01T08:45:00Z'))).toBe('homeDashboards.greeting.afternoon');
    expect(adminGreetingKey(new Date('2026-12-01T13:30:00Z'))).toBe('homeDashboards.greeting.evening');
    expect(adminPhaseSubtitle(new Date('2026-12-01T08:45:00Z'))).toBe(t('homeDashboards.phase.afternoon'));
  });

  it('adminWeatherDisplay formats live conditions & alerts, or dashes when unavailable', () => {
    expect(adminWeatherDisplay(null).summaryText).toContain(ADMIN_NO_VALUE);
    const live = adminWeatherDisplay({
      provider: 'open-meteo-public',
      observedAt: '2026-12-01T08:45:00Z',
      temperatureC: 19,
      feelsLikeC: 18,
      minTempC: 12,
      maxTempC: 21,
      humidityPct: 86,
      windKph: 10,
      precipitationMm: 2.4,
      condition: 'LIGHT_RAIN',
      alert: 'HIGH_HUMIDITY',
      hourly: [{ at: '2026-12-01T09:00:00Z', timeLabel: '02:30 PM', temperatureC: 19, condition: 'LIGHT_RAIN' }],
    });
    expect(live.summaryText).toContain('19°C');
    expect(live.summaryText).toContain('Light rain');
    expect(live.alertText).toBe('High humidity');
    expect(live.hourly).toHaveLength(1);
  });

  it('weather drawer expands to show metrics, hourly slots, and interactive hub switching', async () => {
    const nowPlusHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        current: {
          temperature_2m: 19,
          apparent_temperature: 18,
          relative_humidity_2m: 72,
          wind_speed_10m: 9,
          precipitation: 0,
          weather_code: 2,
        },
        daily: {
          temperature_2m_min: [12],
          temperature_2m_max: [21],
          precipitation_sum: [0],
        },
        hourly: {
          time: [nowPlusHour],
          temperature_2m: [19],
          weather_code: [2],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.weatherStrip.drawer' })).toHaveLength(0);

    const toggle = tree.root.findByProps({ testID: 'superAdminDashboard.weatherStrip.toggle' });
    await act(async () => {
      toggle.props.onPress();
    });
    await flush();
    expect(tree.root.findByProps({ testID: 'superAdminDashboard.weatherStrip.drawer' })).toBeTruthy();
    expect(allText(tree)).toContain('19°C');
    expect(allText(tree)).toContain('Humidity 72%');

    const coonoorHub = tree.root.findByProps({ testID: 'superAdminDashboard.weatherStrip.hub.WH-COON' });
    await act(async () => {
      coonoorHub.props.onPress();
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('latitude=11.353&longitude=76.7959'), expect.anything());
    // Single hero reload button only (no duplicate drawer reload button when hero refresh is shown)
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.weatherStrip.refresh' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.weatherStrip.refreshDrawer' })).toHaveLength(0);
  });

  it('single hero reload button recovers weather after an initial failure without duplicate reloads', async () => {
    const nowPlusHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          current: {
            temperature_2m: 21,
            apparent_temperature: 20,
            relative_humidity_2m: 64,
            wind_speed_10m: 7,
            precipitation: 0,
            weather_code: 1,
          },
          daily: {
            temperature_2m_min: [13],
            temperature_2m_max: [22],
            precipitation_sum: [0],
          },
          hourly: {
            time: [nowPlusHour],
            temperature_2m: [21],
            weather_code: [1],
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const tree = await mount();
    expect(allText(tree)).toContain(ADMIN_NO_VALUE);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const reloadBtn = tree.root.findByProps({ testID: 'superAdminDashboard.refresh' });
    await act(async () => {
      reloadBtn.props.onPress();
    });
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(allText(tree)).toContain('21°C');
    expect(allText(tree)).toContain('Humidity 64%');
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.refresh' })).toHaveLength(1);
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.weatherStrip.refresh' })).toHaveLength(0);
  });

  it('StrictMode unmount abort of first weather request does not poison shared inflight fetch', async () => {
    const { getAdminRegionalWeather } = await import('../api/weather');
    clearAdminWeatherCache();

    let resolveFetch!: (res: unknown) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((res) => {
          resolveFetch = res;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const c1 = new AbortController();
    const p1 = getAdminRegionalWeather({ signal: c1.signal });
    const p2 = getAdminRegionalWeather({});
    c1.abort();

    resolveFetch({
      ok: true,
      json: async () => ({
        current: { temperature_2m: 18, apparent_temperature: 17, relative_humidity_2m: 70, wind_speed_10m: 6, precipitation: 0, weather_code: 1 },
        daily: { temperature_2m_min: [11], temperature_2m_max: [20], precipitation_sum: [0] },
        hourly: { time: [], temperature_2m: [], weather_code: [] },
      }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBeNull();
    expect(r2?.temperatureC).toBe(18);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('greetingNameText never substitutes a name', () => {
    expect(greetingNameText('Super Administrator', 'ready')).toBe('Super Administrator');
    expect(greetingNameText('Meena Krishnan', 'ready')).toBe('Meena Krishnan');
    expect(greetingNameText(undefined, 'loading')).toBe(t('async.loading'));
    expect(greetingNameText(undefined, 'error')).toBe(ADMIN_NO_VALUE);
    expect(greetingNameText('', 'ready')).toBe(ADMIN_NO_VALUE);
    expect(greetingNameText(null, 'ready')).toBe(ADMIN_NO_VALUE);
  });
});

describe('Super Admin home: a card with an endpoint shows the server value', () => {
  it('the four farmer cards come from GET /admin/farmers/summary, and a real 0 is 0', async () => {
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.totalFarmers')).toBe('3');
    expect(kpi(tree, 'superAdminDashboard.kpi.pendingApplications')).toBe('1');
    expect(kpi(tree, 'superAdminDashboard.kpi.activeFarmers')).toBe('2');
    expect(kpi(tree, 'superAdminDashboard.kpi.deactivatedFarmers')).toBe('0');
    expect(h.getFarmerSummary).toHaveBeenCalledTimes(1);
  });

  it('Total Customers comes from GET /admin/customers summary.total, not a page of rows', async () => {
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.totalCustomers')).toBe('42');
    expect(h.listCustomers).toHaveBeenCalledWith({ limit: 1 }, expect.anything());
  });

  it('Pending Listings counts the PENDING_APPROVAL queue when the whole queue is loaded', async () => {
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.pendingListings')).toBe('2');
    const [params] = h.listAdminListings.mock.calls[0] as [{ status: string }];
    expect(params.status).toBe('PENDING_APPROVAL');
  });

  it('Pending Listings is the dash when more pages exist: one page is not a total', async () => {
    h.listAdminListings.mockResolvedValue({
      items: [listingDto('l1', 'Anitha'), listingDto('l2', 'Babu')],
      page: { nextCursor: 'c2', hasMore: true },
    });
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.pendingListings')).toBe(ADMIN_NO_VALUE);
  });

  it('the bell shows the server unread total, not a fixed number', async () => {
    const tree = await mount();
    const bell = tree.root.find((n) => n.props.accessibilityLabel === 'Notifications' && typeof n.type === 'string');
    const badge = bell.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n.children)).join('');
    expect(badge).toBe('7');
  });

  it('the bell has no badge when nothing is unread', async () => {
    h.listNotifications.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false }, unreadCount: 0 });
    const tree = await mount();
    const bell = tree.root.find((n) => n.props.accessibilityLabel === 'Notifications' && typeof n.type === 'string');
    expect(bell.findAll((n) => (n.type as unknown) === 'Text')).toHaveLength(0);
  });

  it('unreadBadgeText is the count above zero, otherwise no badge', () => {
    expect(unreadBadgeText(7)).toBe('7');
    expect(unreadBadgeText(0)).toBeNull();
    expect(unreadBadgeText(undefined)).toBeNull();
  });

  it('the date stamps are today (IST), never the design date', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(tohfaDateStamp(new Date()));
    expect(text).not.toContain('Mon, 13 Oct 2026');
  });

  it('"Last updated" is the time the reads succeeded, and the dash before any did', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).not.toContain('10:45 · All details');
    expect(text).not.toContain(t('homeDashboards.sa.lastUpdated', { time: ADMIN_NO_VALUE }));
    expect(lastUpdatedText([])).toBe(t('homeDashboards.sa.lastUpdated', { time: ADMIN_NO_VALUE }));
    expect(lastUpdatedText([0, 0])).toBe(t('homeDashboards.sa.lastUpdated', { time: ADMIN_NO_VALUE }));
  });
});

describe('Super Admin home: a card with no endpoint is the dash, never a number', () => {
  it('Active Audits is the dash (meaning not decided), fires no audit read, and its card still renders', async () => {
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.activeAudits')).toBe(ADMIN_NO_VALUE);
    expect(h.listAudits).not.toHaveBeenCalled();
    expect(h.getAuditCompliance).not.toHaveBeenCalled();
  });

  it('Staff & Admins is the active admin accounts plus the active staff roster', async () => {
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.staffAndAdmins')).toBe('12');
  });

  it("no KPI shows one of the design's literal values", async () => {
    const tree = await mount();
    for (const value of Object.values(kpis(tree))) expect(DESIGN_LITERALS).not.toContain(value);
  });

  it('saHomeKpiValues dashes every unknown source', () => {
    const values = saHomeKpiValues({ farmerSummary: undefined, customerTotal: undefined, pendingListings: null });
    for (const value of Object.values(values)) expect(value).toBe(ADMIN_NO_VALUE);
  });

  it('BR-296: without market.schedule.manage the market card fetches nothing, shows the dash and Close Market is disabled', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(h.listAllWarehouses).not.toHaveBeenCalled();
    expect(h.getMarketStatus).not.toHaveBeenCalled();
    const texts = tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n.children));
    for (const key of ['marketControl.status.open', 'marketControl.status.closed', 'marketControl.status.partial'] as const) {
      expect(texts).not.toContain(t(key));
    }
    expect(texts).toContain(ADMIN_NO_VALUE);
    // The card's toggle is the first "Close Market" button; the close-reason modal's confirm is the second.
    const close = tree.root.findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        n.findAll((c) => (c.type as unknown) === 'Text').some((c) => textOf(c.children) === t('superAdminDashboard.market.close')),
    )[0]!;
    expect(close.props.disabled).toBe(true);
  });

  it('BR-296: with market.schedule.manage the badge summarizes every active warehouse and the upcoming list is real', async () => {
    signedIn('Super Administrator', [...HOME_GRANTS, 'market.schedule.manage']);
    h.listAllWarehouses.mockResolvedValue([
      { id: 'w1', isActive: true },
      { id: 'w2', isActive: true },
    ]);
    h.getMarketStatus.mockImplementation(async (id: string) => ({ warehouseId: id, isMarketOpen: id === 'w1' }));
    h.listMarketSchedules.mockImplementation(async (id: string) => ({
      items: [
        {
          id: `s-${id}`,
          warehouseId: id,
          mode: 'OPEN',
          scheduleDate: '2099-01-01',
          scheduleTime: '06:00',
          repeatRule: 'ONE_TIME',
          isActive: true,
          notes: null,
        },
      ],
    }));
    const tree = await mount();
    const text = allText(tree);
    expect(text).toContain(t('marketControl.status.partial'));
    // One grouped row for the two warehouses' identical schedule.
    expect(text.split(t('marketControl.schedule.opens')).length - 1).toBe(1);
    expect(text).not.toContain(t('marketControl.upcoming.empty'));
    // The card's toggle is the first "Close Market" button; the close-reason modal's confirm is the second.
    const close = tree.root.findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        n.findAll((c) => (c.type as unknown) === 'Text').some((c) => textOf(c.children) === t('superAdminDashboard.market.close')),
    )[0]!;
    expect(close.props.disabled).toBe(false);
  });

  it('BR-296: one warehouse failing its market read keeps the card: the others load and the failed one is named', async () => {
    signedIn('Super Administrator', [...HOME_GRANTS, 'market.schedule.manage']);
    h.listAllWarehouses.mockResolvedValue([
      { id: 'w1', name: 'Ooty Main', isActive: true },
      { id: 'w2', name: 'Coonoor Sub', isActive: true },
    ]);
    h.getMarketStatus.mockImplementation(async (id: string) => {
      if (id === 'w2') throw new Error('HTTP 500');
      return { warehouseId: id, isMarketOpen: true };
    });
    h.listMarketSchedules.mockResolvedValue({ items: [] });
    const tree = await mount();
    const text = allText(tree);
    expect(text).not.toContain(t('marketControl.status.loadError'));
    expect(text).toContain(t('marketControl.status.open'));
    expect(text).toContain(t('marketControl.status.partialLoadError', { names: 'Coonoor Sub' }));
    expect(text).toContain(t('marketControl.upcoming.empty'));
  });

  it('no fixture rows, names or stamps render on the Home tab', async () => {
    const tree = await mount();
    const text = allText(tree);
    for (const fake of HOME_FIXTURES) expect(text).not.toContain(fake);
    expect(text).toContain(t('homeDashboards.sa.workQueue.notLoaded'));
    expect(text).toContain(t('homeDashboards.sa.approvalInbox.notLoaded'));
    expect(text).toContain(t('homeDashboards.sa.activity.notLoaded'));
  });

  it('no delta/trend line is invented', async () => {
    const tree = await mount();
    const text = allText(tree);
    expect(text).not.toContain('+18 this month');
    expect(text).not.toContain('+142 this month');
    expect(text).not.toContain('+6.2%');
    expect(text).not.toContain('All operational');
  });
});

describe('Super Admin home: loading, failure and permission states keep every card', () => {
  it('renders every card and section while the reads are still in flight, all dashed', async () => {
    for (const fn of READS()) fn.mockReturnValue(new Promise(() => undefined));
    const tree = await mount({ settle: false });
    await flush();
    const text = allText(tree);
    for (const key of SECTION_LABELS) expect(text).toContain(t(key));
    const values = kpis(tree);
    for (const key of KPI_TITLES) expect(values[t(key)]).toBe(ADMIN_NO_VALUE);
    for (const fake of FABRICATIONS) expect(text).not.toContain(fake);
  });

  it('a failed read shows the dash, not a number, and keeps the card', async () => {
    for (const fn of READS()) fn.mockRejectedValue(new Error('upstream down'));
    const tree = await mount();
    const text = allText(tree);
    for (const key of SECTION_LABELS) expect(text).toContain(t(key));
    const values = kpis(tree);
    for (const key of KPI_TITLES) expect(values[t(key)]).toBe(ADMIN_NO_VALUE);
    expect(text).toContain(t('homeDashboards.sa.lastUpdated', { time: ADMIN_NO_VALUE }));
    for (const fake of FABRICATIONS) expect(text).not.toContain(fake);
  });

  it('an admin without the codes fires no request and sees the dash, not a number', async () => {
    signedIn('Super Administrator', []);
    const tree = await mount();
    for (const fn of READS()) expect(fn).not.toHaveBeenCalled();
    const values = kpis(tree);
    expect(Object.keys(values)).toHaveLength(8);
    for (const key of KPI_TITLES) expect(values[t(key)]).toBe(ADMIN_NO_VALUE);
    expect(allText(tree)).not.toContain('42');
  });

  it('one failed read does not dash the figures that loaded', async () => {
    h.getFarmerSummary.mockRejectedValue(new Error('farmers down'));
    const tree = await mount();
    expect(kpi(tree, 'superAdminDashboard.kpi.totalFarmers')).toBe(ADMIN_NO_VALUE);
    expect(kpi(tree, 'superAdminDashboard.kpi.totalCustomers')).toBe('42');
    expect(kpi(tree, 'superAdminDashboard.kpi.pendingListings')).toBe('2');
  });
});

describe('Super Admin home: source guard', () => {
  const SCREEN = path.resolve(__dirname, '../screens/dashboard/SuperAdminDashboardScreen.tsx');
  const FILES = [
    SCREEN,
    path.resolve(__dirname, '../screens/dashboard/superAdminHomeFigures.ts'),
    path.resolve(__dirname, '../i18n/homeDashboards.en.json'),
  ];

  it.each(FILES)('%s carries none of the invented figures', (file) => {
    const src = fs.readFileSync(file, 'utf8');
    for (const fake of FABRICATIONS) expect(src).not.toContain(fake);
    expect(src).not.toContain('₹18.4L');
    expect(src).not.toContain('↑ +');
  });

  it('the KPI grid carries no literal value, and the home no fixture row', () => {
    const src = fs.readFileSync(SCREEN, 'utf8');
    expect(src).not.toMatch(/value:\s*'\d+'/);
    for (const fake of HOME_FIXTURES) expect(src).not.toContain(fake);
    expect(src).not.toContain("useState('10:45");
    expect(src).not.toContain('useState(true)');
  });

  it('the screen never compares a role string', () => {
    const src = fs.readFileSync(SCREEN, 'utf8');
    expect(src).not.toMatch(/user\?\.\s*roles|roleCode\s*===|=== 'SUPER_ADMIN'/);
  });

  it('the figures file never invents a value', () => {
    const src = fs.readFileSync(FILES[1]!, 'utf8');
    expect(src).not.toMatch(/\?\?\s*0\b|\?\?\s*'[^']*'|\|\|\s*'[^']+'/);
    expect(src).not.toContain("'—'");
  });

  it('every homeDashboards key the home uses has an English string', () => {
    const missing: string[] = [];
    for (const file of FILES.slice(0, 2)) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/'(homeDashboards\.[A-Za-z0-9_.]+)'/g)) {
        if (!(m[1]! in en)) missing.push(m[1]!);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('Super Admin home: live preview lists show at least two recent items when available', () => {
  const FEED_GRANTS = [...HOME_GRANTS, 'task.own.view', 'admin.approvals.view', 'auditlog.view'];

  it('renders at least two recent items for Work Queue, Approval Inbox, and Recent Activity when permitted', async () => {
    signedIn('Super Administrator', FEED_GRANTS);
    h.listTasks.mockResolvedValue({
      items: [
        {
          itemKey: 'tk1',
          type: 'GOODS_RECEIPT_QC',
          titleKey: 'worklist.qc',
          refType: 'GOODS_RECEIPT',
          refId: 'gr-1',
          warehouseId: 'wh-1',
          createdAt: '2026-11-20T04:00:00.000Z',
          dueOn: null,
          params: { grnNumber: 'GRN-101', farmerName: 'Selvam', cropName: 'Tomato', grossQtyKg: '50' },
          state: 'OPEN',
        },
        {
          itemKey: 'tk2',
          type: 'ORDER_PACK',
          titleKey: 'worklist.pack',
          refType: 'ORDER',
          refId: 'ord-2',
          warehouseId: 'wh-1',
          createdAt: '2026-11-20T05:00:00.000Z',
          dueOn: null,
          params: { orderNumber: 'ORD-202', customerName: 'Karthik' },
          state: 'OPEN',
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });
    h.listApprovals.mockResolvedValue({
      items: [
        {
          type: 'payout',
          id: 'pay-1',
          title: 'Farmer settlement batch',
          status: 'PENDING_APPROVAL',
          submittedBy: 'Kavitha',
          submittedAt: '2026-11-20T06:00:00.000Z',
          amount: '15000.00',
        },
        {
          type: 'listing',
          id: 'lst-2',
          title: 'Organic Potato Grade 1',
          status: 'PENDING',
          submittedBy: null,
          submittedAt: '2026-11-20T07:00:00.000Z',
          amount: null,
        },
      ],
      totals: { payout: 1, listing: 1, application: 0, return: 0, expense: 0, document: 0 },
    });
    h.listAuditLog.mockResolvedValue({
      items: [
        {
          id: 'aud-1',
          actorId: 'u1',
          actorType: 'USER',
          actorRole: 'SUPER_ADMIN',
          action: 'pricing.fair_price.set',
          entityType: 'FairPrice',
          entityId: 'fp-1001',
          warehouseId: null,
          outcome: 'ALLOWED',
          before: null,
          after: null,
          changedFields: null,
          correlationId: null,
          ip: null,
          at: '2026-11-20T08:00:00.000Z',
        },
        {
          id: 'aud-2',
          actorId: 'u2',
          actorType: 'USER',
          actorRole: 'FARMER_ADMIN',
          action: 'farmer.application.approve',
          entityType: 'Application',
          entityId: 'app-2002',
          warehouseId: null,
          outcome: 'ALLOWED',
          before: null,
          after: null,
          changedFields: null,
          correlationId: null,
          ip: null,
          at: '2026-11-20T09:00:00.000Z',
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await mount();
    expect(tree.root.findAllByType(OverviewQueueCard)).toHaveLength(2);
    expect(tree.root.findAllByType(OverviewApprovalCard)).toHaveLength(2);
    expect(tree.root.findByProps({ testID: 'superAdminDashboard.activityRow.aud-1' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'superAdminDashboard.activityRow.aud-2' })).toBeTruthy();

    const text = allText(tree);
    expect(text).toContain('GRN-101');
    expect(text).toContain('ORD-202');
    expect(text).toContain('Farmer settlement batch');
    expect(text).toContain('Organic Potato Grade 1');
    expect(text).toContain('Pricing fair price set');
    expect(text).toContain('Farmer application approve');
    expect(text).not.toContain(t('homeDashboards.sa.workQueue.notLoaded'));
    expect(text).not.toContain(t('homeDashboards.sa.approvalInbox.notLoaded'));
    expect(text).not.toContain(t('homeDashboards.sa.activity.notLoaded'));
  });

  it('caps previews at SA_HOME_PREVIEW_LIMIT and opens the target screen when tapped', async () => {
    signedIn('Super Administrator', FEED_GRANTS);
    h.listTasks.mockResolvedValue({
      items: [1, 2, 3, 4].map((idx) => ({
        itemKey: `tk-${idx}`,
        type: 'ORDER_PACK' as const,
        titleKey: 'worklist.pack',
        refType: 'ORDER' as const,
        refId: `ord-${idx}`,
        warehouseId: 'wh-1',
        createdAt: '2026-11-20T05:00:00.000Z',
        dueOn: null,
        params: { orderNumber: `ORD-${idx}` },
        state: 'OPEN' as const,
      })),
      page: { nextCursor: null, hasMore: false },
    });
    h.listApprovals.mockResolvedValue({
      items: [1, 2, 3, 4].map((idx) => ({
        type: 'listing' as const,
        id: `lst-${idx}`,
        title: `Batch ${idx}`,
        status: 'PENDING',
        submittedBy: null,
        submittedAt: '2026-11-20T07:00:00.000Z',
        amount: null,
      })),
      totals: { payout: 0, listing: 4, application: 0, return: 0, expense: 0, document: 0 },
    });
    h.listAuditLog.mockResolvedValue({
      items: [1, 2, 3, 4].map((idx) => ({
        id: `aud-${idx}`,
        actorId: 'u1',
        actorType: 'USER' as const,
        actorRole: 'SUPER_ADMIN',
        action: `config.item_${idx}.update`,
        entityType: 'Config',
        entityId: `cfg-${idx}`,
        warehouseId: null,
        outcome: 'ALLOWED' as const,
        before: null,
        after: null,
        changedFields: null,
        correlationId: null,
        ip: null,
        at: '2026-11-20T08:00:00.000Z',
      })),
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await mount();
    expect(tree.root.findAllByType(OverviewQueueCard)).toHaveLength(3);
    expect(tree.root.findAllByType(OverviewApprovalCard)).toHaveLength(3);
    expect(tree.root.findByProps({ testID: 'superAdminDashboard.activityRow.aud-3' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'superAdminDashboard.activityRow.aud-4' })).toHaveLength(0);

    // A row opens that entry's detail in the system Audit Log (not the admin-accounts activity screen).
    const row = tree.root.findByProps({ testID: 'superAdminDashboard.activityRow.aud-3' });
    await act(async () => {
      row.props.onPress();
    });
    const flow = auditFlow(tree);
    expect(flow.props.initialScreen).toBe('audit_logs');
    expect((flow.props.initialLog as { id: string }).id).toBe('aud-3');
    expect(flow.props.can('auditlog.view')).toBe(true);
    expect(isMounted(tree, 'AdminActivityLogsScreen')).toBe(false);
    // Back leaves the Audit Log for Home.
    await act(async () => {
      (flow.props.onBack as () => void)();
    });
    expect(isMounted(tree, 'SystemSettingsFlow')).toBe(false);
    tree.root.findByProps({ testID: 'superAdminDashboard.activityRow.aud-3' });
  });

  it('Recent Activity "View All" opens the system Audit Log list', async () => {
    signedIn('Super Administrator', FEED_GRANTS);
    h.listAuditLog.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
    const tree = await mount();
    const header = tree.root.findAll(
      (n) => n.props.title === t('superAdminDashboard.section.recentActivity') && typeof n.props.onAction === 'function',
    )[0]!;
    await act(async () => {
      (header.props.onAction as () => void)();
    });
    const flow = auditFlow(tree);
    expect(flow.props.initialScreen).toBe('audit_logs');
    expect(flow.props.initialLog).toBeUndefined();
  });

  it('header search finds and opens modules from Super Admin header banner', async () => {
    // Security Logs is GET /admin/audit-log: the module opens it only with auditlog.view.
    signedIn('Super Administrator', [...HOME_GRANTS, 'auditlog.view']);
    const tree = await mount();
    const searchInput = tree.root.findByProps({ testID: 'superAdminDashboard.header.searchInput' });
    await act(async () => {
      searchInput.props.onChangeText('Recent Activity');
    });
    const resultRow = tree.root.findByProps({ testID: 'home.search.result.recent-activity' });
    await act(async () => {
      resultRow.props.onPress();
    });
    expect(auditFlow(tree).props.initialScreen).toBe('audit_logs');
  });
});
