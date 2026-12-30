/**
 * Design check Group D tests (No. 9, No. 80, No. 96, No. 105, No. 108, No. 118).
 * TDD: written before fixes so each assertion fails on the unpatched code first.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, SafeAreaView: 'SafeAreaView', ScreenStatusBar: 'ScreenStatusBar', ModalSafeArea: 'ModalSafeArea' };
});

const mocks = vi.hoisted(() => ({
  useStaffWarehouses: vi.fn(),
  useRoleDefinitions: vi.fn(),
  useCreateAccountMutation: vi.fn(),
  useReportsData: vi.fn(),
  useWarehouseOptions: vi.fn(),
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
  listAlerts: vi.fn(),
  dismissAlert: vi.fn(),
}));

vi.mock('../screens/warehouse/staff-attendance/useStaffData', async (orig) => {
  const actual = await orig<object>();
  return {
    ...actual,
    useStaffWarehouses: mocks.useStaffWarehouses,
    useRoleDefinitions: mocks.useRoleDefinitions,
    useCreateAccountMutation: mocks.useCreateAccountMutation,
  };
});
vi.mock('../screens/warehouse/reports/useReportsData', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, useReportsData: mocks.useReportsData };
});
vi.mock('../screens/warehouse/shared/useWarehouseOptions', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, useWarehouseOptions: mocks.useWarehouseOptions };
});
vi.mock('../api/produceHooks', () => ({
  useCatalogCategories: mocks.useCatalogCategories,
  useCropMasterList: mocks.useCropMasterList,
}));
vi.mock('../api/alerts', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listAlerts: mocks.listAlerts, dismissAlert: mocks.dismissAlert };
});
vi.mock('../screens/warehouse/profile-settings', async (orig) => {
  const actual = await orig<object>();
  return {
    ...actual,
    ProfileFlow: ({ initialScreen }: { initialScreen?: string }) =>
      React.createElement('ProfileFlow', { initialScreen }, React.createElement('Text', null, `ProfileFlow:${initialScreen}`)),
  };
});
vi.mock('../screens/pricing/retail/PricingFrame', () => ({
  PricingFrame: ({ children }: { children?: React.ReactNode }) => React.createElement('PricingFrame', null, children),
}));
vi.mock('../screens/pricing/ceiling/PricingIcons', () => ({
  BackArrowIcon: 'BackArrowIcon',
  BanknotesIcon: 'BanknotesIcon',
  BellIcon: 'BellIcon',
  BulkUploadIcon: 'BulkUploadIcon',
  CategoryShapesIcon: 'CategoryShapesIcon',
  FairPriceIcon: 'FairPriceIcon',
  FilterSlidersIcon: 'FilterSlidersIcon',
  HorizontalSlidersIcon: 'HorizontalSlidersIcon',
  ListingsQueueIcon: 'ListingsQueueIcon',
  PriceHistoryCounterOfferIcon: 'PriceHistoryCounterOfferIcon',
  PriceHistoryIcon: 'PriceHistoryIcon',
  PriceTagHeaderIcon: 'PriceTagHeaderIcon',
  SearchIcon: 'SearchIcon',
  StorefrontIcon: 'StorefrontIcon',
}));

import { CreateStaffAccountScreen } from '../screens/warehouse/staff-attendance/CreateStaffAccountScreen';
import { ReportsScreen } from '../screens/warehouse/reports/ReportsScreen';
import { MoreScreen } from '../screens/warehouse/dashboard-home-more/MoreScreen';
import { HOME_KPI_CARDS, HOME_QUICK_ACTIONS } from '../screens/pricing/home/pricingHomeLogic';
import { CategoriesGradesScreen } from '../screens/pricing/categories/CategoriesGradesScreen';
import { SystemAlertsScreen } from '../screens/reports/SystemAlertsScreen';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

function collectText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return (node.children ?? []).map((c) => collectText(c as ReactTestRendererJSON | string)).join(' ');
}

function findAll(
  node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null,
  pred: (n: ReactTestRendererJSON) => boolean,
): ReactTestRendererJSON[] {
  if (node == null || typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap((n) => findAll(n, pred));
  const out = pred(node) ? [node] : [];
  for (const c of node.children ?? []) out.push(...findAll(c as ReactTestRendererJSON | string, pred));
  return out;
}

async function mount(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(React.createElement(QueryClientProvider, { client }, element));
  });
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return tree;
}

const noop = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useStaffWarehouses.mockReturnValue({ options: [], nameOf: (id: string) => id, isLoading: false, error: null, refresh: noop });
  mocks.useRoleDefinitions.mockReturnValue({ roles: [], isLoading: false, error: null, refresh: noop });
  mocks.useCreateAccountMutation.mockReturnValue({ mutateAsync: vi.fn(), isPending: false, error: null, reset: noop });

  const emptySlice = { data: null, isLoading: false, error: null, refresh: noop };
  mocks.useReportsData.mockReturnValue({
    sales: emptySlice,
    inventory: { data: { totalQtyKg: '45008.000', totalBatchCount: 3, items: [] }, isLoading: false, error: null, refresh: noop },
    receiving: emptySlice,
    customers: emptySlice,
    revenue: emptySlice,
    expense: emptySlice,
    cashTopups: emptySlice,
    returns: emptySlice,
  });
  mocks.useWarehouseOptions.mockReturnValue({ options: [], isLoading: false, error: null, refresh: noop });
  mocks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, error: null });
  mocks.useCropMasterList.mockImplementation((opts?: { enabled?: boolean }) => ({
    data: opts?.enabled ? { items: [] } : undefined,
    isLoading: false,
    error: null,
  }));
  mocks.listAlerts.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  mocks.dismissAlert.mockResolvedValue({});
});

describe('Design check No. 9: CreateStaffAccountScreen section numbers have no gaps', () => {
  const canCreate = makeCan(['admin.staff.manage', 'admin.sub_wh_admin.create']);

  it('Design check No. 9: Admin login mode numbers visible sections 1..6 sequentially without gaps', async () => {
    const tree = await mount(<CreateStaffAccountScreen scope={{ warehouseId: undefined }} can={canCreate} onBack={noop} onSave={noop} />);
    const scroll = findAll(tree.toJSON(), (n) => n.type === 'ScrollView')[0];
    expect(scroll).toBeDefined();
    const badges = findAll(scroll!, (n) => {
      if (n.type !== 'Text' || n.children?.length !== 1) return false;
      const val = String(n.children[0]);
      return /^[1-9]$/.test(val);
    }).map((n) => String(n.children![0]));
    expect(badges).toEqual(['1', '2', '3', '4', '5', '6']);
  });
});

describe('Design check No. 80: ReportsScreen formats quantities with formatKg and keeps kg visible', () => {
  it('Design check No. 80: ReportsScreen formats 45008.000 as 45,008 kg without clipping', async () => {
    const canReports = makeCan(['inventory.batch.view']);
    const tree = await mount(<ReportsScreen scope={{ warehouseId: undefined }} can={canReports} onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('45,008 kg');
    expect(text).not.toContain('45008.000');
  });
});

describe('Design check No. 96: Main WH MoreScreen Warehouse Profile opens WarehouseProfile, not personal profile', () => {
  it('Design check No. 96: tapping Warehouse Profile on Main WH does not invoke personal onNavigateToProfile', async () => {
    const onPersonalProfile = vi.fn();
    const canMain = makeCan(['warehouse.all.view']);
    const tree = await mount(
      <MoreScreen
        scope={{ warehouseId: undefined }}
        can={canMain}
        onBack={noop}
        onNavigateToProfile={onPersonalProfile}
      />,
    );
    const warehouseProfileRow = findAll(
      tree.toJSON(),
      (n) => n.type === 'TouchableOpacity' && collectText(n).includes(t('more.item.profile.title')),
    )[0];
    expect(warehouseProfileRow).toBeDefined();
    await act(async () => {
      warehouseProfileRow!.props['onPress']();
    });
    expect(onPersonalProfile).not.toHaveBeenCalled();
    expect(collectText(tree.toJSON())).toContain('ProfileFlow:WarehouseProfile');
  });
});

describe('Design check No. 105: Fair Prices opens fairPrice ceiling list, not Price History', () => {
  it('Design check No. 105: activeFairPrices KPI and fairPrices quick action both target fairPrice', () => {
    const kpi = HOME_KPI_CARDS.find((c) => c.id === 'activeFairPrices');
    const quick = HOME_QUICK_ACTIONS.find((a) => a.id === 'fairPrices');
    expect(kpi?.target).toBe('fairPrice');
    expect(quick?.target).toBe('fairPrice');
  });
});

describe('Design check No. 108: Category cards omit code slug (herbs-greens)', () => {
  it('Design check No. 108: renders category name and Active crops — without slug', async () => {
    mocks.useCatalogCategories.mockReturnValue({
      data: { items: [{ id: 'c1', name: 'Herbs & Greens', slug: 'herbs-greens', isActive: true, sortOrder: 1 }] },
      isLoading: false,
      error: null,
    });
    const canFA = makeCan(['pricing.fair_price.view']);
    const tree = await mount(<CategoriesGradesScreen can={canFA} onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Herbs & Greens');
    expect(text).not.toContain('herbs-greens');
    expect(text).toContain('Active crops —');
  });
});

describe('Design check No. 118: SystemAlertsScreen resolves warehouse and crop names from APIs', () => {
  it('Design check No. 118: shows warehouse name and low-stock crop name instead of raw warehouse UUID', async () => {
    mocks.useWarehouseOptions.mockReturnValue({
      options: [{ warehouseId: '11111111-1111-1111-1111-111111111111', warehouseName: 'Coonoor Warehouse' }],
      isLoading: false,
      error: null,
      refresh: noop,
    });
    mocks.useCropMasterList.mockReturnValue({
      data: { items: [{ id: '22222222-2222-2222-2222-222222222222', name: 'Organic Carrot', categoryId: 'c1', isActive: true }] },
      isLoading: false,
      error: null,
    });
    mocks.listAlerts.mockResolvedValue({
      items: [
        {
          itemKey: 'LOW_STOCK:11111111-1111-1111-1111-111111111111:22222222-2222-2222-2222-222222222222:GRADE_1',
          type: 'LOW_STOCK',
          messageKey: 'alert.low_stock.message',
          refType: 'WAREHOUSE',
          refId: '11111111-1111-1111-1111-111111111111',
          warehouseId: '11111111-1111-1111-1111-111111111111',
          since: null,
          params: {
            cropId: '22222222-2222-2222-2222-222222222222',
            grade: 'GRADE_1',
            totalQtyKg: '5.000',
            thresholdKg: '20.000',
          },
          state: 'ACTIVE',
          snoozedUntil: null,
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });

    const tree = await mount(<SystemAlertsScreen onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Coonoor Warehouse');
    expect(text).toContain('Organic Carrot');
    expect(text).not.toContain('11111111-1111-1111-1111-111111111111');
  });
});
