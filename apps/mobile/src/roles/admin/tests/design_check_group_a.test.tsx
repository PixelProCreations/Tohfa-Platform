/**
 * Design check Group A tests (No. 8, No. 66, No. 114).
 * TDD: written before the fixes so each test fails on the original bug first.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  FlatList: ({
    data = [],
    renderItem,
    ListHeaderComponent,
    ListFooterComponent,
    ListEmptyComponent,
  }: {
    data?: unknown[];
    renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
    ListHeaderComponent?: React.ReactNode;
    ListFooterComponent?: React.ReactNode;
    ListEmptyComponent?: React.ReactNode;
  }) =>
    React.createElement(
      'FlatList',
      null,
      ListHeaderComponent ?? null,
      data.length === 0 ? ListEmptyComponent ?? null : data.map((item, index) => renderItem?.({ item, index })),
      ListFooterComponent ?? null,
    ),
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

const mocks = vi.hoisted(() => ({
  listFarmerApplications: vi.fn(),
  listWarehouseTransfers: vi.fn(),
  listPromotionRequests: vi.fn(),
  listStockAdjustments: vi.fn(),
  listAdminListings: vi.fn(),
  listAllWarehouses: vi.fn(),
  listPayouts: vi.fn(),
  useStaffWarehouses: vi.fn(),
  useStaffList: vi.fn(),
  useAdminAccountsDirectory: vi.fn(),
  useRollCall: vi.fn(),
  useBulkAttendanceMutation: vi.fn(),
  useAttendanceList: vi.fn(),
  useAttendanceSummary: vi.fn(),
}));

vi.mock('../api/farmerApplications', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listFarmerApplications: mocks.listFarmerApplications };
});
vi.mock('../api/transfers', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listWarehouseTransfers: mocks.listWarehouseTransfers };
});
vi.mock('../api/promotions', () => ({ listPromotionRequests: mocks.listPromotionRequests }));
vi.mock('../api/stockAdjustments', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listStockAdjustments: mocks.listStockAdjustments };
});
vi.mock('../api/listings', () => ({ listAdminListings: mocks.listAdminListings }));
vi.mock('../api/warehouseList', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listAllWarehouses: mocks.listAllWarehouses };
});
vi.mock('../api/payouts', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listPayouts: mocks.listPayouts };
});
vi.mock('../screens/warehouse/staff-attendance/useStaffData', () => ({
  useStaffWarehouses: mocks.useStaffWarehouses,
  useStaffList: mocks.useStaffList,
  useAdminAccountsDirectory: mocks.useAdminAccountsDirectory,
  useRollCall: mocks.useRollCall,
  useBulkAttendanceMutation: mocks.useBulkAttendanceMutation,
  useAttendanceList: mocks.useAttendanceList,
  useAttendanceSummary: mocks.useAttendanceSummary,
}));

import { StaffScreen } from '../screens/warehouse/staff-attendance/StaffScreen';
import { AttendanceScreen } from '../screens/warehouse/staff-attendance/AttendanceScreen';
import { AttendanceHistoryScreen } from '../screens/warehouse/staff-attendance/AttendanceHistoryScreen';
import { OrdersListScreen } from '../screens/warehouse/orders/OrdersListScreen';
import { ReadyForPickupScreen } from '../screens/warehouse/orders/ReadyForPickupScreen';
import { ApprovalsInboxScreen } from '../screens/dashboard/ApprovalsInboxScreen';
import type { OrderListRow } from '../screens/warehouse/orders/types';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

function collectText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return (node.children ?? []).map((c) => collectText(c as ReactTestRendererJSON | string)).join(' ');
}

function findByType(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null, type: string): ReactTestRendererJSON[] {
  if (node == null || typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap((n) => findByType(n, type));
  const out: ReactTestRendererJSON[] = node.type === type ? [node] : [];
  for (const child of node.children ?? []) {
    out.push(...findByType(child as ReactTestRendererJSON | string, type));
  }
  return out;
}

async function mount(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(React.createElement(QueryClientProvider, { client }, element));
  });
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return tree;
}

const noop = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useStaffWarehouses.mockReturnValue({ options: [], nameOf: (id: string) => id });
  mocks.useStaffList.mockReturnValue({ items: [], isLoading: false, error: null, hasMore: false, refresh: noop, loadMore: noop });
  mocks.useAdminAccountsDirectory.mockReturnValue({ items: [], firstPage: undefined, isLoading: false, error: null, hasMore: false, refresh: noop, loadMore: noop });
  mocks.useRollCall.mockReturnValue({ rows: [], summary: undefined, isLoading: false, error: null, refresh: noop });
  mocks.useBulkAttendanceMutation.mockReturnValue({ mutate: noop, isPending: false, error: null });
  mocks.useAttendanceList.mockReturnValue({ items: [], isLoading: false, error: null, hasMore: false, refresh: noop, loadMore: noop });
  mocks.useAttendanceSummary.mockReturnValue({ totals: undefined, rows: [], isLoading: false, error: null, refresh: noop });

  const emptyPage = { items: [], page: { nextCursor: null, hasMore: false } };
  mocks.listWarehouseTransfers.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false, limit: 100 } });
  mocks.listPromotionRequests.mockResolvedValue(emptyPage);
  mocks.listStockAdjustments.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false, limit: 100 } });
  mocks.listFarmerApplications.mockResolvedValue(emptyPage);
  mocks.listAdminListings.mockResolvedValue(emptyPage);
  mocks.listAllWarehouses.mockResolvedValue([]);
  mocks.listPayouts.mockResolvedValue(emptyPage);
});

describe('Design check No. 8: Staff and Attendance keep each login bottom menu', () => {
  const allScope = { warehouseId: undefined };
  const canAll = makeCan(['admin.staff.list_view', 'admin.staff.manage', 'admin.staff.attendance.view']);

  it('Design check No. 8: StaffScreen does not render WarehouseTabBar when onTabChange is omitted (Super/TOHFA)', async () => {
    const treeDefault = await mount(<StaffScreen scope={allScope} can={canAll} onBack={noop} />);
    const tabsDefault = findByType(treeDefault.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab');
    expect(tabsDefault).toHaveLength(0);

    const treeManage = await mount(<StaffScreen scope={allScope} can={canAll} onBack={noop} onAddStaff={noop} />);
    const tabsManage = findByType(treeManage.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab');
    expect(tabsManage).toHaveLength(0);
  });

  it('Design check No. 8: StaffScreen keeps WarehouseTabBar when onTabChange is passed (Warehouse logins)', async () => {
    const tree = await mount(<StaffScreen scope={{ warehouseId: 'wh-1', warehouseName: 'Coonoor' }} can={canAll} onBack={noop} onTabChange={noop} onAddStaff={noop} />);
    const tabs = findByType(tree.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab');
    expect(tabs).toHaveLength(4);
  });

  it('Design check No. 8: AttendanceScreen and AttendanceHistoryScreen hide WarehouseTabBar without onTabChange and keep it with onTabChange', async () => {
    const attNoTabs = await mount(<AttendanceScreen scope={allScope} can={canAll} onBack={noop} />);
    expect(findByType(attNoTabs.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab')).toHaveLength(0);

    const attWithTabs = await mount(<AttendanceScreen scope={{ warehouseId: 'wh-1', warehouseName: 'Coonoor' }} can={canAll} onBack={noop} onTabChange={noop} />);
    expect(findByType(attWithTabs.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab')).toHaveLength(4);

    const histNoTabs = await mount(<AttendanceHistoryScreen scope={allScope} can={canAll} onBack={noop} />);
    expect(findByType(histNoTabs.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab')).toHaveLength(0);

    const histWithTabs = await mount(<AttendanceHistoryScreen scope={{ warehouseId: 'wh-1', warehouseName: 'Coonoor' }} can={canAll} onBack={noop} onTabChange={noop} />);
    expect(findByType(histWithTabs.toJSON(), 'TouchableOpacity').filter((n) => n.props['accessibilityRole'] === 'tab')).toHaveLength(4);
  });
});

describe('Design check No. 66: Orders list and Ready for Pickup show customer name', () => {
  const canOrders = makeCan(['order.list.view_all', 'order.pickup_otp.verify']);
  const baseRow = (id: string, buyerName: string | null): OrderListRow => ({
    id,
    orderNumber: `TOH-2026-${id}`,
    status: 'readyForPickup',
    statusLabel: 'Ready for Pickup',
    tone: 'success',
    fulfilment: 'pickup',
    fulfilmentLabel: 'Pickup',
    itemCount: 2,
    itemsLabel: '2 items',
    totalPaise: 50000 as OrderListRow['totalPaise'],
    amountLabel: '₹500.00',
    placedLabel: '30 Dec 2026',
    placedAgo: '1h ago',
    warehouseId: 'wh-1',
    buyerName,
  });

  it('Design check No. 66: OrdersListScreen renders buyerName when non-null and dash when null', async () => {
    const orders = [baseRow('101', 'Meena S.'), baseRow('102', null)];
    const tree = await mount(
      <OrdersListScreen
        scope={{ warehouseId: 'wh-1', warehouseName: 'Coonoor' }}
        can={canOrders}
        onBack={noop}
        orders={orders}
      />,
    );
    const text = collectText(tree.toJSON());
    expect(text).toContain('Meena S.');
    expect(text).toContain(t('orders.noValue'));
  });

  it('Design check No. 66: ReadyForPickupScreen renders buyerName when non-null and dash when null', async () => {
    const orders = [baseRow('201', 'Karthik R.'), baseRow('202', null)];
    const tree = await mount(
      <ReadyForPickupScreen
        scope={{ warehouseId: 'wh-1', warehouseName: 'Coonoor' }}
        can={canOrders}
        onBack={noop}
        orders={orders}
      />,
    );
    const text = collectText(tree.toJSON());
    expect(text).toContain('Karthik R.');
    expect(text).toContain(t('orders.noValue'));
  });
});

describe('Design check No. 114: ApprovalsInbox lists applications beyond SUBMITTED', () => {
  it('Design check No. 114: requests pendingOnly applications instead of status=SUBMITTED and renders DOCS_REVIEW, FARM_VERIFICATION and AUDIT rows', async () => {
    const apps = [
      { id: 'a1', fullName: 'Subha Devi', status: 'SUBMITTED', submittedAt: '2026-12-28T10:00:00Z', createdAt: '2026-12-28T10:00:00Z', completedSteps: [], mobile: '+919000000001' },
      { id: 'a2', fullName: 'Kaviya R', status: 'DOCS_REVIEW', submittedAt: '2026-12-27T10:00:00Z', createdAt: '2026-12-27T10:00:00Z', completedSteps: [], mobile: '+919000000002' },
      { id: 'a3', fullName: 'Murugan P', status: 'FARM_VERIFICATION', submittedAt: '2026-12-26T10:00:00Z', createdAt: '2026-12-26T10:00:00Z', completedSteps: [], mobile: '+919000000003' },
      { id: 'a4', fullName: 'Valli K', status: 'AUDIT', submittedAt: '2026-12-25T10:00:00Z', createdAt: '2026-12-25T10:00:00Z', completedSteps: [], mobile: '+919000000004' },
    ];
    mocks.listFarmerApplications.mockResolvedValue({ items: apps, page: { nextCursor: null, hasMore: false } });
    const can = makeCan(['farmer.application.list_pending', 'farmer.application.approve']);
    const tree = await mount(<ApprovalsInboxScreen can={can} onBack={noop} onSelectApproval={noop} />);

    expect(mocks.listFarmerApplications).toHaveBeenCalledTimes(1);
    const params = mocks.listFarmerApplications.mock.calls[0]![0];
    expect(params.status).toBeUndefined();
    expect(params.pendingOnly).toBe(true);

    const text = collectText(tree.toJSON());
    expect(text).toContain('Subha Devi');
    expect(text).toContain('Kaviya R');
    expect(text).toContain('Murugan P');
    expect(text).toContain('Valli K');
  });
});
