/**
 * Design check Group B tests (No. 35, No. 90, No. 115, No. 116, No. 117, No. 67).
 * No. 88 is stopped & reported (no endpoint sends home_delivery_enabled to Sub WH / admin app).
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
  Clipboard: { setString: vi.fn() },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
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
  Defs: 'Defs',
  Ellipse: 'Ellipse',
  Line: 'Line',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));
vi.mock('../components/OverviewDashboardCard', () => ({
  OverviewDashboardCard: ({ value, title, onPress }: { value?: string; title?: string; onPress?: () => void }) =>
    React.createElement(
      'OverviewDashboardCard',
      { onPress, title, value },
      React.createElement('Text', null, title ?? ''),
      React.createElement('Text', null, value ?? ''),
    ),
  OverviewCardsGrid: ({ children }: { children?: React.ReactNode }) => React.createElement('OverviewCardsGrid', null, children),
}));

const mocks = vi.hoisted(() => ({
  useFarmerSummary: vi.fn(),
  useFarmerList: vi.fn(),
  useApplicationList: vi.fn(),
  useAdminZones: vi.fn(),
  listFarmerApplications: vi.fn(),
  listWarehouseTransfers: vi.fn(),
  listPromotionRequests: vi.fn(),
  listStockAdjustments: vi.fn(),
  listAdminListings: vi.fn(),
  listAllWarehouses: vi.fn(),
  listPayouts: vi.fn(),
  listPayoutBatches: vi.fn(),
  getPayoutBatch: vi.fn(),
  listTasks: vi.fn(),
  getTaskSummary: vi.fn(),
}));

vi.mock('../api/farmerHooks', () => ({
  useFarmerSummary: mocks.useFarmerSummary,
  useFarmerList: mocks.useFarmerList,
  useApplicationList: mocks.useApplicationList,
}));
vi.mock('../api/zonesHooks', () => ({
  useAdminZones: mocks.useAdminZones,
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
vi.mock('../api/payoutBatches', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listPayoutBatches: mocks.listPayoutBatches, getPayoutBatch: mocks.getPayoutBatch };
});
vi.mock('../api/tasks', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, listTasks: mocks.listTasks, getTaskSummary: mocks.getTaskSummary };
});

import { AdminAllFarmersScreen } from '../screens/farmers/AdminAllFarmersScreen';
import { PayoutBatchListScreen } from '../screens/finance/PayoutBatchListScreen';
import { OrderDetailScreen } from '../screens/warehouse/orders/OrderDetailScreen';
import { WorkQueueScreen } from '../screens/work-queue/WorkQueueScreen';
import type { OrderDetailView } from '../screens/warehouse/orders/types';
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
  mocks.useFarmerSummary.mockReturnValue({ summary: undefined, isLoading: false, error: null, refresh: noop, isRefreshing: false });
  mocks.useFarmerList.mockReturnValue({ items: [], isLoading: false, error: null, hasMore: false, refresh: noop, loadMore: noop, isRefreshing: false });
  mocks.useApplicationList.mockReturnValue({ items: [], isLoading: false, error: null, hasMore: false, refresh: noop, loadMore: noop, isRefreshing: false });
  mocks.useAdminZones.mockReturnValue({ zones: [], isLoading: false, error: null, refresh: noop, isRefreshing: false });

  const emptyPage = { items: [], page: { nextCursor: null, hasMore: false } };
  mocks.listWarehouseTransfers.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false, limit: 100 } });
  mocks.listPromotionRequests.mockResolvedValue(emptyPage);
  mocks.listStockAdjustments.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false, limit: 100 } });
  mocks.listFarmerApplications.mockResolvedValue(emptyPage);
  mocks.listAdminListings.mockResolvedValue(emptyPage);
  mocks.listAllWarehouses.mockResolvedValue([]);
  mocks.listPayouts.mockResolvedValue(emptyPage);
  mocks.listPayoutBatches.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  mocks.getPayoutBatch.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  mocks.listTasks.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  mocks.getTaskSummary.mockResolvedValue({ open: 0, byType: {} });
});

describe('Design check No. 35, 90, 115, 116: AdminAllFarmersScreen & PayoutBatchListScreen', () => {
  const fullCan = makeCan([
    'farmer.profile.view_all',
    'farmer.application.list_pending',
    'farmer.application.approve',
    'zone.view',
  ]);

  it('Design check No. 35: Zone filter lists zones from useAdminZones including Gudalur', async () => {
    mocks.useAdminZones.mockReturnValue({
      zones: [
        { id: 'z1', name: 'Coonoor', code: 'Z1', shortCode: 'CNR', warehouseId: null, warehouseName: null, description: null, taluks: [], isActive: true, createdAt: '' },
        { id: 'z2', name: 'Ooty', code: 'Z2', shortCode: 'OTY', warehouseId: null, warehouseName: null, description: null, taluks: [], isActive: true, createdAt: '' },
        { id: 'z3', name: 'Kotagiri', code: 'Z3', shortCode: 'KTG', warehouseId: null, warehouseName: null, description: null, taluks: [], isActive: true, createdAt: '' },
        { id: 'z4', name: 'Gudalur', code: 'Z4', shortCode: 'GDL', warehouseId: null, warehouseName: null, description: null, taluks: [], isActive: true, createdAt: '' },
        { id: 'z5', name: 'Closed zone', code: 'Z5', shortCode: 'CLZ', warehouseId: null, warehouseName: null, description: null, taluks: [], isActive: false, createdAt: '' },
      ],
      isLoading: false,
      error: null,
      refresh: noop,
      isRefreshing: false,
    });

    const tree = await mount(<AdminAllFarmersScreen can={fullCan} role="SUPER_ADMIN" initialShowFilter />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Gudalur');
    expect(text).toContain('Coonoor');
    expect(text).not.toContain('Closed zone');
  });

  it('Design check No. 90: AdminAllFarmersScreen and PayoutBatchListScreen search placeholders are not produce crop search', async () => {
    const farmersTree = await mount(<AdminAllFarmersScreen can={fullCan} role="FARMER_ADMIN" />);
    const farmerInputs = findAll(farmersTree.toJSON(), (n) => n.type === 'TextInput');
    expect(farmerInputs.length).toBeGreaterThan(0);
    for (const input of farmerInputs) {
      expect(input.props['placeholder']).not.toBe('Search common or scientific name');
    }

    mocks.listPayoutBatches.mockResolvedValue({
      items: [{ id: 'b-1', batchNumber: 'BATCH-1', farmerCount: 1, totalAmount: '1000.00', date: '2026-12-20', createdAt: '2026-12-20T00:00:00Z', createdBy: 'Admin', status: 'PROCESSING' }],
      page: { nextCursor: null, hasMore: false },
    });
    const batchTree = await mount(<PayoutBatchListScreen onBack={noop} />);
    const batchCard = findAll(batchTree.toJSON(), (n) => n.type === 'TouchableOpacity' && collectText(n).includes('BATCH-1'))[0];
    expect(batchCard).toBeDefined();
    await act(async () => {
      batchCard!.props['onPress']();
    });
    const batchInputs = findAll(batchTree.toJSON(), (n) => n.type === 'TextInput');
    expect(batchInputs.length).toBeGreaterThan(0);
    for (const input of batchInputs) {
      expect(input.props['placeholder']).not.toBe('Search common or scientific name');
    }
  });

  it('Design check No. 115: Approval Inbox card uses the same source as ApprovalsInbox (8 items, not summary approvalInbox=4)', async () => {
    mocks.useFarmerSummary.mockReturnValue({
      summary: { totalFarmers: 20, pendingApplications: 8, activeFarmers: 12, deactivatedFarmers: 0, inactiveFarmers: 0, expiredCertifications: 0, activeSubscriptions: 10, approvalInbox: 4, unassignedFarmers: 0, zones: [] },
      isLoading: false,
      error: null,
      refresh: noop,
      isRefreshing: false,
    });
    const apps = Array.from({ length: 8 }, (_, i) => ({
      id: `a-${i + 1}`,
      fullName: `Applicant ${i + 1}`,
      status: i < 2 ? 'SUBMITTED' : i < 4 ? 'DOCS_REVIEW' : i < 6 ? 'FARM_VERIFICATION' : 'AUDIT',
      submittedAt: '2026-12-20T00:00:00Z',
      createdAt: '2026-12-20T00:00:00Z',
      completedSteps: [],
      mobile: `+91900000000${i}`,
    }));
    mocks.listFarmerApplications.mockResolvedValue({ items: apps, page: { nextCursor: null, hasMore: false } });

    const tree = await mount(<AdminAllFarmersScreen can={fullCan} role="TOHFA_ADMIN" />);
    const inboxCard = findAll(tree.toJSON(), (n) => n.type === 'OverviewDashboardCard' && n.props['title'] === 'Approval Inbox')[0];
    expect(inboxCard).toBeDefined();
    expect(inboxCard!.props['value']).toBe('8');
  });

  it('Design check No. 116: View Zones opens Zone Management only when login has zone.view', async () => {
    mocks.useFarmerSummary.mockReturnValue({
      summary: { totalFarmers: 10, pendingApplications: 0, activeFarmers: 10, deactivatedFarmers: 0, inactiveFarmers: 0, expiredCertifications: 0, activeSubscriptions: 10, approvalInbox: 0, unassignedFarmers: 0, zones: [{ id: 'z1', name: 'Coonoor', count: 10, ratio: 1 }] },
      isLoading: false,
      error: null,
      refresh: noop,
      isRefreshing: false,
    });
    const onOpenZoneManagement = vi.fn();
    const treeAllowed = await mount(
      <AdminAllFarmersScreen can={fullCan} role="TOHFA_ADMIN" onOpenZoneManagement={onOpenZoneManagement} />,
    );
    const viewZonesBtn = findAll(
      treeAllowed.toJSON(),
      (n) => n.type === 'TouchableOpacity' && collectText(n).includes('View Zones'),
    )[0];
    expect(viewZonesBtn).toBeDefined();
    await act(async () => {
      viewZonesBtn!.props['onPress']();
    });
    expect(onOpenZoneManagement).toHaveBeenCalledTimes(1);
    expect(findAll(treeAllowed.toJSON(), (n) => n.type === 'Modal')).toHaveLength(0);

    const noZoneCan = makeCan(['farmer.profile.view_all']);
    const treeDenied = await mount(
      <AdminAllFarmersScreen can={noZoneCan} role="TOHFA_ADMIN" onOpenZoneManagement={onOpenZoneManagement} />,
    );
    const hiddenBtn = findAll(
      treeDenied.toJSON(),
      (n) => n.type === 'TouchableOpacity' && collectText(n).includes('View Zones'),
    );
    expect(hiddenBtn).toHaveLength(0);
  });
});

describe('Design check No. 117: WorkQueue Open Order passes order refId', () => {
  it('Design check No. 117: WorkQueueScreen hands the order id to onOpenOrders(refId)', async () => {
    mocks.listTasks.mockResolvedValue({
      items: [
        {
          itemKey: 'order:ord-123',
          type: 'ORDER_PACK',
          state: 'OPEN',
          priority: 'NORMAL',
          refId: 'ord-123',
          params: { orderNumber: 'TOH-2026-0100' },
          dueOn: null,
          createdAt: '2026-12-28T00:00:00Z',
          warehouseId: 'wh-1',
        },
      ],
      page: { nextCursor: null, hasMore: false },
    });
    const onOpenOrders = vi.fn();
    const tree = await mount(
      <WorkQueueScreen
        can={makeCan(['task.own.view'])}
        onBack={noop}
        onOpenOrders={onOpenOrders}
      />,
    );
    const openBtn = findAll(tree.toJSON(), (n) => n.props['testID'] === 'workQueue.card.order:ord-123.open')[0];
    expect(openBtn).toBeDefined();
    await act(async () => {
      openBtn!.props['onPress']();
    });
    expect(onOpenOrders).toHaveBeenCalledWith('ord-123');
  });
});

describe('Design check No. 67: Cancelled order hides Check Stock, Cancel Order and Assign to warehouse', () => {
  const canAll = makeCan(['order.list.view_all', 'order.warehouse.assign', 'order.cancel', 'warehouse.all.view']);
  const baseOrder = (status: OrderDetailView['status']): OrderDetailView => ({
    id: 'ord-1',
    orderNumber: 'TOH-2026-999',
    status,
    statusLabel: status === 'cancelled' ? 'Cancelled' : 'Confirmed',
    tone: status === 'cancelled' ? 'danger' : 'warning',
    fulfilment: 'pickup',
    fulfilmentLabel: 'Pickup',
    placedLabel: '28 Dec 2026',
    deliveryDateLabel: null,
    warehouseId: 'wh-1',
    warehouseName: 'Coonoor Warehouse',
    buyerName: 'Arjun',
    buyerMobileMasked: '******1234',
    itemCount: 1,
    lines: [],
    totals: { subtotalLabel: '₹100.00', discountLabel: '₹0.00', gstLabel: '₹0.00', deliveryFeeLabel: '₹0.00', totalLabel: '₹100.00' },
    paymentStatusLabel: 'Paid',
    paymentMethodLabel: 'UPI',
    otpRequired: false,
    otpVerifiedLabel: null,
    timeline: [],
    invoiceId: null,
  } as unknown as OrderDetailView);

  it('Design check No. 67: cancelled order hides Assign to warehouse, Check Stock and Cancel Order; confirmed order keeps them', async () => {
    const cancelledTree = await mount(
      <OrderDetailScreen scope={{ warehouseId: undefined }} can={canAll} order={baseOrder('cancelled')} onBack={noop} />,
    );
    const cancelledText = collectText(cancelledTree.toJSON());
    expect(cancelledText).not.toContain(t('ordersLive.detail.assignButton'));
    expect(cancelledText).not.toContain(t('ordersLive.detail.checkStock'));
    expect(cancelledText).not.toContain(t('ordersLive.detail.cancelOrder'));

    const confirmedTree = await mount(
      <OrderDetailScreen scope={{ warehouseId: undefined }} can={canAll} order={baseOrder('confirmed')} onBack={noop} />,
    );
    const confirmedText = collectText(confirmedTree.toJSON());
    expect(confirmedText).toContain(t('ordersLive.detail.assignButton'));
    expect(confirmedText).toContain(t('ordersLive.detail.checkStock'));
    expect(confirmedText).toContain(t('ordersLive.detail.cancelOrder'));
  });
});
