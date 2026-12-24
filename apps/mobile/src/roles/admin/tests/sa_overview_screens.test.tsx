/**
 * The five Super Admin overview screens ported from the design
 * (origin/Superadmin-main screens/dashboard): Approvals Inbox, Approval Detail
 * (payout), Finance & Business, System Health & Administration, Warehouse &
 * Operations. Rendered with react-test-renderer and a real QueryClient against
 * mocked api modules. Pins:
 *   - every design tile, card, section and button renders, with or without data
 *     (owner rule: a missing number is the dash, a missing card is a bug);
 *   - none of the design's fixture strings render;
 *   - reads are gated by their route's code and fail closed without `can`;
 *   - real figures come from the API (money through integer paise);
 *   - money-moving buttons act only through host callbacks and are disabled
 *     without them;
 *   - source guards (no hex, no numeric fontSize, no role names, keys exist).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as TransfersModule from '../api/transfers';
import type * as WarehouseListModule from '../api/warehouseList';
import type * as FinanceModule from '../api/finance';
import type * as PayoutsModule from '../api/payouts';
import { ApiError } from '../../../shell/api/client';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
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
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

const api = vi.hoisted(() => ({
  listWarehouseTransfers: vi.fn(),
  listPromotionRequests: vi.fn(),
  listStockAdjustments: vi.fn(),
  listFarmerApplications: vi.fn(),
  listAdminListings: vi.fn(),
  listAllWarehouses: vi.fn(),
  listPayoutDues: vi.fn(),
  checkHealth: vi.fn(),
  getTaskSummary: vi.fn(),
  listTasks: vi.fn(),
  getInventoryOverview: vi.fn(),
  getWarehouseCapacity: vi.fn(),
  getFinanceRevenueReport: vi.fn(),
  getFinanceExpenseReport: vi.fn(),
  listPayouts: vi.fn(),
  getPayoutDetail: vi.fn(),
  approvePayout: vi.fn(),
  rejectPayout: vi.fn(),
}));
vi.mock('../api/payouts', async (importOriginal) => ({
  ...(await importOriginal<typeof PayoutsModule>()),
  listPayouts: api.listPayouts,
  getPayoutDetail: api.getPayoutDetail,
  approvePayout: api.approvePayout,
  rejectPayout: api.rejectPayout,
}));
vi.mock('../api/transfers', async (importOriginal) => ({
  ...(await importOriginal<typeof TransfersModule>()),
  listWarehouseTransfers: api.listWarehouseTransfers,
}));
vi.mock('../api/promotions', () => ({ listPromotionRequests: api.listPromotionRequests }));
vi.mock('../api/stockAdjustments', () => ({ listStockAdjustments: api.listStockAdjustments }));
vi.mock('../api/farmerApplications', () => ({ listFarmerApplications: api.listFarmerApplications }));
vi.mock('../api/listings', () => ({ listAdminListings: api.listAdminListings }));
vi.mock('../api/warehouseList', async (importOriginal) => ({
  ...(await importOriginal<typeof WarehouseListModule>()),
  listAllWarehouses: api.listAllWarehouses,
}));
vi.mock('../api/payoutDues', () => ({ listPayoutDues: api.listPayoutDues }));
vi.mock('../api/health', () => ({ checkHealth: api.checkHealth }));
vi.mock('../api/tasks', () => ({ getTaskSummary: api.getTaskSummary, listTasks: api.listTasks }));
vi.mock('../api/inventoryOverview', () => ({ getInventoryOverview: api.getInventoryOverview }));
vi.mock('../api/warehouses', () => ({ getWarehouseCapacity: api.getWarehouseCapacity }));
vi.mock('../api/finance', async (importOriginal) => ({
  ...(await importOriginal<typeof FinanceModule>()),
  getFinanceRevenueReport: api.getFinanceRevenueReport,
  getFinanceExpenseReport: api.getFinanceExpenseReport,
}));

import { Alert } from 'react-native';
import { ApprovalsInboxScreen, applyFilters, countByType, type ApprovalItem } from '../screens/dashboard/ApprovalsInboxScreen';
import { ApprovalDetailPayoutScreen } from '../screens/dashboard/ApprovalDetailPayoutScreen';
import { FinanceBusinessOverviewScreen } from '../screens/dashboard/FinanceBusinessOverviewScreen';
import { makeCan } from '../permissions/can';
import { en, t } from '../i18n';

const DASH = '—';
const HOUR = 3_600_000;
const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString();

function textOf(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(textOf);
  return (node.children ?? []).flatMap(textOf);
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.toJSON()).join('\n');
const byId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const hostButtons = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
const labelOf = (n: ReactTestInstance) => String(n.props.accessibilityLabel ?? '');
/** The stat card's spoken label "Title: value[, subtitle]" for a given (sentence-case) title. */
function tile(tree: renderer.ReactTestRenderer, title: string): string {
  const hit = hostButtons(tree).find((n) => labelOf(n).startsWith(`${title}: `));
  expect(hit, `tile "${title}" is drawn`).toBeDefined();
  return labelOf(hit!);
}
const actionTile = (tree: renderer.ReactTestRenderer, title: string) =>
  hostButtons(tree).find((n) => labelOf(n) === title);

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function mount(el: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<QueryClientProvider client={client}>{el}</QueryClientProvider>);
  });
  await flush();
  return tree;
}

const noop = () => undefined;
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const PAYOUT_ID = '3c4d5e6f-7081-4923-8a45-6b7c8d9e0f12';
const emptyPage = { items: [], page: { nextCursor: null, hasMore: false } };
const offsetPage = (items: unknown[]) => ({ items, page: 1, pageSize: 100, total: items.length });

const ALL_APPROVAL_CODES = [
  'transfer.inter_warehouse.view',
  'transfer.high_value.approve',
  'admin.promotion.view',
  'admin.promotion.approve',
  'inventory.stock_adjustment.create',
  'inventory.stock_adjustment.approve',
  'farmer.application.list_pending',
  'farmer.application.approve',
  'listing.queue.view_pending',
  'listing.approve',
  'warehouse.all.view',
];

beforeEach(() => {
  api.listWarehouseTransfers.mockResolvedValue(offsetPage([]));
  api.listPromotionRequests.mockResolvedValue(emptyPage);
  api.listStockAdjustments.mockResolvedValue(offsetPage([]));
  api.listFarmerApplications.mockResolvedValue(emptyPage);
  api.listAdminListings.mockResolvedValue(emptyPage);
  api.listAllWarehouses.mockResolvedValue([]);
  api.listPayoutDues.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false }, totals: { totalDue: '0.00', farmerCount: 0 } });
  api.checkHealth.mockResolvedValue({ ok: true, latencyMs: 41 });
  api.getTaskSummary.mockResolvedValue({ open: 0, byType: {} });
  api.getInventoryOverview.mockResolvedValue({
    warehouses: [],
    nearExpiryBatchCount: null,
    lowStockCount: null,
    pendingAdjustmentCount: 0,
    unreconciledVerificationCount: 0,
    varianceUnreconciledVerificationCount: 0,
    thresholds: { nearExpiryDays: null, lowStockThresholdKg: null },
  });
  api.getWarehouseCapacity.mockRejectedValue(new Error('no capacity'));
  api.getFinanceRevenueReport.mockRejectedValue(new Error('off'));
  api.getFinanceExpenseReport.mockRejectedValue(new Error('off'));
  api.listPayouts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
  api.getPayoutDetail.mockRejectedValue(new Error('not stubbed'));
});
afterEach(() => vi.clearAllMocks());

// ─── Approvals Inbox ─────────────────────────────────────────────────────────

describe('Approvals Inbox', () => {
  const props = (over: Record<string, unknown> = {}) => ({
    can: makeCan(ALL_APPROVAL_CODES),
    onBack: noop,
    onSelectApproval: noop,
    ...over,
  });

  it('design parity: chrome (back, title, search, filter, count line, list) renders with no access and no data', async () => {
    const tree = await mount(<ApprovalsInboxScreen onBack={noop} onSelectApproval={noop} />);
    for (const id of ['saApprovals.back', 'saApprovals.search', 'saApprovals.filter', 'saApprovals.count', 'saApprovals.list', 'saApprovals.empty']) {
      expect(byId(tree, id).length, id).toBeGreaterThan(0);
    }
    const text = allText(tree);
    expect(text).toContain(t('saApprovals.title'));
    expect(text).toContain(t('saApprovals.allCount', { count: 0 }));
    for (const fn of [api.listWarehouseTransfers, api.listPromotionRequests, api.listStockAdjustments, api.listFarmerApplications, api.listAdminListings]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('gates each source by its route code AND its decision code', async () => {
    await mount(<ApprovalsInboxScreen {...props({ can: makeCan(['transfer.inter_warehouse.view', 'admin.promotion.view']) })} />);
    expect(api.listWarehouseTransfers).not.toHaveBeenCalled();
    expect(api.listPromotionRequests).not.toHaveBeenCalled();
    await mount(<ApprovalsInboxScreen {...props({ can: makeCan(['listing.queue.view_pending', 'listing.approve']) })} />);
    expect(api.listAdminListings).toHaveBeenCalledTimes(1);
    expect(api.listFarmerApplications).not.toHaveBeenCalled();
  });

  it('renders a card for every real row, with money through paise and no fixtures', async () => {
    api.listAllWarehouses.mockResolvedValue([
      { id: A, name: 'Ooty', code: 'WH-MAIN', type: 'MAIN', isActive: true, createdAt: iso(1) },
      { id: B, name: 'Coonoor', code: 'WH-SUB1', type: 'SUB', isActive: true, createdAt: iso(1) },
    ]);
    api.listWarehouseTransfers.mockResolvedValue(
      offsetPage([{ id: 't1', transferNumber: 'TRF-9', fromWarehouseId: A, toWarehouseId: B, status: 'PENDING_APPROVAL', totalValue: '42000.00', createdAt: iso(24) }]),
    );
    api.listPromotionRequests.mockResolvedValue({
      items: [{ id: 'p1', targetUserId: A, fromRole: 'SUB_WH_ADMIN', toRole: 'MAIN_WH_ADMIN', requestedBy: B, reason: 'x', status: 'PENDING', decidedBy: null, decidedAt: null, decisionNote: null, createdAt: iso(48) }],
      page: { nextCursor: null, hasMore: false },
    });
    api.listStockAdjustments.mockResolvedValue(
      offsetPage([{ id: 's1', batchCode: 'BT-77', warehouseId: A, qtyDeltaKg: '-42.000', status: 'PENDING', createdAt: iso(6) }]),
    );
    api.listFarmerApplications.mockResolvedValue({
      items: [{ id: 'a1', fullName: 'Asha', status: 'SUBMITTED', submittedAt: iso(72), createdAt: iso(72), completedSteps: [], mobile: '+910000000000' }],
      page: { nextCursor: null, hasMore: false },
    });
    api.listAdminListings.mockResolvedValue({
      items: [
        { id: 'l1', cropId: 'c', cropName: 'Tomato', grade: 'GRADE_1', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(2), farmerName: 'Selvi' },
        { id: 'l2', cropId: 'c', cropName: 'Carrot', grade: 'GRADE_2', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(1), farmerName: 'Own', routedAway: true },
      ],
      page: { nextCursor: null, hasMore: false },
    });
    const selected: ApprovalItem[] = [];
    const tree = await mount(<ApprovalsInboxScreen {...props({ onSelectApproval: (i: ApprovalItem) => selected.push(i) })} />);
    const text = allText(tree);
    expect(text).toContain(t('saApprovals.allCount', { count: 6 }));
    expect(text).toContain('TRF-9 · Ooty → Coonoor · ₹42,000');
    expect(text).toContain('BT-77 · -42 kg (Ooty)');
    expect(text).toContain('Tomato Grade 1 · Selvi');
    expect(text).toContain('Main Wh Admin');
    expect(text).toContain(t('saApprovals.status.routedOwn'));
    expect(text).toContain('Waiting 3 days');
    expect(text).toContain('Waiting 6 hours');
    for (const fixture of ['PAY-0002', 'Kumar', 'TR-0015', 'PROMO-001', 'ADJ-0031', 'APP-2026', 'LST-2026', 'Priya', 'Sathish', '18,000']) {
      expect(text).not.toContain(fixture);
    }
    const card = hostButtons(tree).find((n) => typeof n.props.onPress === 'function' && allTextOfInstance(n).includes('TRF-9'));
    await act(async () => card!.props.onPress());
    expect(selected[0]).toMatchObject({ id: 't1', type: 'transfer' });
  });

  it('search narrows the rows and the pill steps through the kinds present', async () => {
    api.listFarmerApplications.mockResolvedValue({
      items: [{ id: 'a1', fullName: 'Asha', status: 'SUBMITTED', submittedAt: iso(5), createdAt: iso(5), completedSteps: [], mobile: 'x' }],
      page: { nextCursor: null, hasMore: false },
    });
    api.listAdminListings.mockResolvedValue({
      items: [{ id: 'l1', cropId: 'c', cropName: 'Tomato', grade: 'GRADE_1', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(2), farmerName: 'Selvi' }],
      page: { nextCursor: null, hasMore: false },
    });
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    expect(allText(tree)).toContain(t('saApprovals.allCount', { count: 2 }));
    await act(async () => byId(tree, 'saApprovals.search')[0]!.props.onChangeText('tomato'));
    expect(allText(tree)).toContain(t('saApprovals.allCount', { count: 1 }));
    await act(async () => byId(tree, 'saApprovals.search')[0]!.props.onChangeText(''));
    await act(async () => byId(tree, 'saApprovals.count')[0]!.props.onPress());
    expect(allText(tree)).toContain(t('saApprovals.typeCount', { type: t('saApprovals.cat.application'), count: 1 }));
  });

  it('a failed source shows the error state with Retry and keeps the chrome', async () => {
    api.listAdminListings.mockRejectedValue(new Error('offline'));
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    expect(allText(tree)).toContain(t('saApprovals.error'));
    const calls = api.listAdminListings.mock.calls.length;
    await act(async () => byId(tree, 'saApprovals.retry')[0]!.props.onPress());
    await flush();
    expect(api.listAdminListings.mock.calls.length).toBeGreaterThan(calls);
    expect(byId(tree, 'saApprovals.search').length).toBeGreaterThan(0);
  });

  it('BR-31: payouts awaiting the second approval are listed (payout.view + payout.approve_above_10k only) and open as {type: payout, id}', async () => {
    await mount(<ApprovalsInboxScreen {...props({ can: makeCan(['payout.view']) })} />);
    expect(api.listPayouts).not.toHaveBeenCalled();

    api.listPayouts.mockResolvedValue({
      items: [
        { id: PAYOUT_ID, payoutNumber: 'PO-2026-000871', farmerId: 'f', farmerName: 'Meena', amount: '18400.00', status: 'PENDING_APPROVAL', requestedAt: iso(5), requestedBy: 'Ravi' },
      ],
      nextCursor: null,
      hasMore: false,
    });
    const selected: ApprovalItem[] = [];
    const tree = await mount(
      <ApprovalsInboxScreen
        {...props({ can: makeCan(['payout.view', 'payout.approve_above_10k']), onSelectApproval: (i: ApprovalItem) => selected.push(i) })}
      />,
    );
    expect(api.listPayouts).toHaveBeenCalledWith({ status: 'PENDING_APPROVAL', limit: 100 }, expect.anything());
    const text = allText(tree);
    expect(text).toContain('PO-2026-000871 · Meena · ₹18,400');
    expect(text).toContain('Requested by Ravi');
    const card = hostButtons(tree).find((n) => typeof n.props.onPress === 'function' && allTextOfInstance(n).includes('PO-2026-000871'));
    await act(async () => card!.props.onPress());
    expect(selected[0]).toMatchObject({ id: PAYOUT_ID, type: 'payout' });
  });

  it('every row type hands the host its entity id and type (the detail is opened from those)', async () => {
    api.listAdminListings.mockResolvedValue({
      items: [{ id: 'l1', cropId: 'c', cropName: 'Tomato', grade: 'GRADE_1', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(2), farmerName: 'Selvi' }],
      page: { nextCursor: null, hasMore: false },
    });
    api.listFarmerApplications.mockResolvedValue({
      items: [{ id: 'a1', fullName: 'Asha', status: 'SUBMITTED', submittedAt: iso(5), createdAt: iso(5), completedSteps: [], mobile: 'x' }],
      page: { nextCursor: null, hasMore: false },
    });
    const selected: ApprovalItem[] = [];
    const tree = await mount(<ApprovalsInboxScreen {...props({ onSelectApproval: (i: ApprovalItem) => selected.push(i) })} />);
    const cards = hostButtons(tree).filter((n) => typeof n.props.onPress === 'function' && /Tomato|Asha/.test(allTextOfInstance(n)));
    for (const c of cards) await act(async () => c.props.onPress());
    expect(selected.map((s) => `${s.type}:${s.id}`).sort()).toEqual(['farmer_application:a1', 'listing:l1']);
  });
});

describe('Approvals Inbox: filters, refresh and states', () => {
  const props = (over: Record<string, unknown> = {}) => ({
    can: makeCan(ALL_APPROVAL_CODES),
    onBack: noop,
    onSelectApproval: noop,
    ...over,
  });
  const twoKinds = () => {
    api.listFarmerApplications.mockResolvedValue({
      items: [{ id: 'a1', fullName: 'Asha', status: 'SUBMITTED', submittedAt: iso(5), createdAt: iso(5), completedSteps: [], mobile: 'x' }],
      page: { nextCursor: null, hasMore: false },
    });
    api.listAdminListings.mockResolvedValue({
      items: [
        { id: 'l1', cropId: 'c', cropName: 'Tomato', grade: 'GRADE_1', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(2), farmerName: 'Selvi' },
        { id: 'l2', cropId: 'c', cropName: 'Beans', grade: 'GRADE_2', quantityKg: '1', askingPricePerKg: '1.00', status: 'PENDING_APPROVAL', createdAt: iso(3), farmerName: 'Ravi' },
      ],
      page: { nextCursor: null, hasMore: false },
    });
  };
  const item = (type: ApprovalItem['type'], title: string): ApprovalItem => ({ id: title, type, category: type, statusText: 's', title, meta: 'm' });

  it('countByType lists only kinds with rows, in inbox order; applyFilters combines kind and search', () => {
    const items = [item('listing', 'Tomato'), item('payout', 'PO-1'), item('listing', 'Beans')];
    expect(countByType(items)).toEqual([
      { type: 'payout', count: 1 },
      { type: 'listing', count: 2 },
    ]);
    expect(countByType([])).toEqual([]);
    expect(applyFilters(items, 'listing', '').map((i) => i.title)).toEqual(['Tomato', 'Beans']);
    expect(applyFilters(items, 'listing', 'bean').map((i) => i.title)).toEqual(['Beans']);
    expect(applyFilters(items, 'All', 'po-').map((i) => i.title)).toEqual(['PO-1']);
  });

  it('a chip per kind with rows, carrying its count; pressing one narrows the list', async () => {
    twoKinds();
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    const chipCount = (id: string) => allTextOfInstance(byId(tree, `saApprovals.chip.${id}`)[0]!);
    expect(chipCount('All')).toContain('3');
    expect(chipCount('farmer_application')).toContain('1');
    expect(chipCount('listing')).toContain('2');
    expect(byId(tree, 'saApprovals.chip.payout')).toHaveLength(0);
    await act(async () => byId(tree, 'saApprovals.chip.listing')[0]!.props.onPress());
    const text = allText(tree);
    expect(text).toContain('Tomato Grade 1 · Selvi');
    expect(text).not.toContain('Asha');
    expect(text).toContain(t('saApprovals.typeCount', { type: t('saApprovals.cat.listing'), count: 2 }));
  });

  it('chip counts follow the search', async () => {
    twoKinds();
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    await act(async () => byId(tree, 'saApprovals.search')[0]!.props.onChangeText('tomato'));
    expect(allTextOfInstance(byId(tree, 'saApprovals.chip.All')[0]!)).toContain('1');
    expect(byId(tree, 'saApprovals.chip.farmer_application')).toHaveLength(0);
  });

  it('a search with no match shows the no-match state, and Clear filters brings the rows back', async () => {
    twoKinds();
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    await act(async () => byId(tree, 'saApprovals.search')[0]!.props.onChangeText('zzz'));
    expect(byId(tree, 'saApprovals.empty').length).toBeGreaterThan(0);
    expect(allText(tree)).toContain(t('saApprovals.noMatchTitle'));
    await act(async () => byId(tree, 'saApprovals.empty.clear')[0]!.props.onPress());
    expect(allText(tree)).toContain(t('saApprovals.allCount', { count: 3 }));
    expect(byId(tree, 'saApprovals.empty')).toHaveLength(0);
  });

  it('with nothing waiting, the empty state says all caught up (no clear button)', async () => {
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    expect(allText(tree)).toContain(t('saApprovals.emptyTitle'));
    expect(byId(tree, 'saApprovals.empty.clear')).toHaveLength(0);
  });

  it('pull-to-refresh refetches every enabled source', async () => {
    twoKinds();
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    const before = api.listAdminListings.mock.calls.length;
    const appsBefore = api.listFarmerApplications.mock.calls.length;
    const control = byId(tree, 'saApprovals.scroll')[0]!.props.refreshControl as React.ReactElement<{ onRefresh: () => void }>;
    await act(async () => control.props.onRefresh());
    await flush();
    expect(api.listAdminListings.mock.calls.length).toBeGreaterThan(before);
    expect(api.listFarmerApplications.mock.calls.length).toBeGreaterThan(appsBefore);
    expect(api.listPayouts).not.toHaveBeenCalled();
  });

  it('every row is a labelled button that names its kind, title and status', async () => {
    twoKinds();
    const tree = await mount(<ApprovalsInboxScreen {...props()} />);
    const card = byId(tree, 'saApprovals.card.listing.l1')[0]!;
    expect(card.props.accessibilityRole).toBe('button');
    expect(String(card.props.accessibilityLabel)).toContain('Tomato Grade 1 · Selvi');
    expect(String(card.props.accessibilityLabel)).toContain(t('saApprovals.cat.listing'));
    expect(String(card.props.accessibilityLabel)).toContain(t('saApprovals.status.pendingReview'));
  });
});

function allTextOfInstance(n: ReactTestInstance): string {
  return n
    .findAll((c) => (c.type as unknown) === 'Text')
    .map((c) => [c.props.children].flat().join(''))
    .join('|');
}

// ─── Approval Detail (payout) ────────────────────────────────────────────────

describe('Approval Detail (payout)', () => {
  const SECTION_ROWS: Record<string, number> = { farmer: 4, purchase: 8, calc: 5, history: 5, payment: 6 };

  const ALL_PAYOUT = makeCan(['payout.view', 'payout.approve_above_10k', 'payout.reject']);
  const detail = (over: Record<string, unknown> = {}) => ({
    id: PAYOUT_ID,
    payoutNumber: 'PO-2026-000871',
    farmerId: '00000000-0000-4000-8000-0000000000f1',
    farmerName: 'Meena',
    farmerCode: 'TOHFA-F-2026-0002',
    farmerContact: '******3210',
    verifiedPayoutAccount: '•••• 0042',
    amount: '18400.00',
    status: 'PENDING_APPROVAL',
    requestedAt: iso(30),
    requestedBy: 'Ravi',
    requiresDualApproval: true,
    initiatedBy: '00000000-0000-4000-8000-0000000000e1',
    approvals: [],
    mode: 'NEFT',
    gatewayPayoutId: null,
    paidAt: null,
    bankReference: null,
    purchaseOrderNumber: 'PO-77',
    goodsReceiptNumber: 'GRN-55',
    produce: 'Beans',
    acceptedQuantity: '300.000',
    acceptedGrade: 'GRADE_1',
    unitPrice: '61.33',
    purchaseValue: '18400.00',
    items: [{ id: 'i1', amount: '18400.00' }],
    netPayableAmount: '18400.00',
    approvedAdjustments: '0.00',
    calculationReference: 'CALC-PO-2026-000871',
    approver: null,
    rejectionReason: null,
    ...over,
  });
  const answer = (status: string) => ({ id: PAYOUT_ID, payoutNumber: 'PO-2026-000871', farmerId: 'f', amount: '18400.00', status, requiresDualApproval: true });
  const alertButtons = (call: number) => vi.mocked(Alert.alert).mock.calls[call]![2]!;

  it('design parity: all five sections and every row render; without access nothing is read and the state says so', async () => {
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} onBack={noop} />);
    for (const [id, rows] of Object.entries(SECTION_ROWS)) {
      const section = byId(tree, `saPayout.section.${id}`)[0];
      expect(section, id).toBeDefined();
      expect(section!.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('saPayout.row.')).length).toBe(rows);
    }
    for (const id of ['saPayout.audit', 'saPayout.note', 'saPayout.approve', 'saPayout.reject', 'saPayout.back', 'saPayout.noAccess']) {
      expect(byId(tree, id).length, id).toBeGreaterThan(0);
    }
    expect(api.getPayoutDetail).not.toHaveBeenCalled();
    expect(byId(tree, 'saPayout.approve')[0]!.props.disabled).toBe(true);
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(true);
    const text = allText(tree);
    expect(text).toContain(t('saApprovals.payout.headerTitle', { id: DASH }));
    for (const fixture of ['FMR-00098', 'Kumar', 'PO-0002', '12,600', '18,000', '0123', 'CALC-PAY', 'Demo TOHFA']) {
      expect(text).not.toContain(fixture);
    }
  });

  it('BR-31: loads GET /admin/payouts/{id} and shows the real payout; the dual-approval banner and line come from the server flag', async () => {
    api.getPayoutDetail.mockResolvedValue(detail());
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    expect(api.getPayoutDetail).toHaveBeenCalledWith(PAYOUT_ID, expect.anything());
    const text = allText(tree);
    expect(text).toContain(t('saApprovals.payout.headerTitle', { id: 'PO-2026-000871' }));
    for (const shown of ['Meena', 'TOHFA-F-2026-0002', '******3210', 'PO-77', 'GRN-55', 'Beans', '300 kg', '₹18,400', 'CALC-PO-2026-000871', 'NEFT', 'Ravi']) {
      expect(text, shown).toContain(shown);
    }
    // The farmer uuid is never displayed.
    expect(text).not.toContain('00000000-0000-4000-8000-0000000000f1');
    expect(text).toContain(t('approvalDetail.payout.dual.awaiting'));
    expect(byId(tree, 'saPayout.warning').length).toBeGreaterThan(0);
    expect(byId(tree, 'saPayout.approve')[0]!.props.disabled).toBe(false);
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(false);

    api.getPayoutDetail.mockResolvedValue(detail({ amount: '500.00', netPayableAmount: '500.00', requiresDualApproval: false }));
    const small = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    expect(allText(small)).toContain(t('approvalDetail.payout.dual.notRequired'));
    expect(byId(small, 'saPayout.warning')).toHaveLength(0);
  });

  it('a payout that is no longer awaiting approval cannot be approved or rejected', async () => {
    api.getPayoutDetail.mockResolvedValue(
      detail({ status: 'APPROVED', approvals: [{ approverId: 'u2', approverName: 'Second SA', approverRoleCode: 'SUPER_ADMIN', approvedAt: iso(1) }] }),
    );
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    expect(allText(tree)).toContain('Second SA');
    expect(allText(tree)).toContain(t('approvalDetail.payout.dual.recorded', { count: 1 }));
    expect(byId(tree, 'saPayout.approve')[0]!.props.disabled).toBe(true);
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(true);
  });

  it('BR-31/BR-72: Approve confirms, POSTs with an Idempotency-Key and the note, and reports what the server answered', async () => {
    api.getPayoutDetail.mockResolvedValue(detail());
    api.approvePayout.mockResolvedValue(answer('PENDING_APPROVAL'));
    const onDecided = vi.fn();
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} onDecided={onDecided} />);
    await act(async () => byId(tree, 'saPayout.note')[0]!.props.onChangeText('  checked GRN  '));
    await act(async () => byId(tree, 'saPayout.approve')[0]!.props.onPress());
    expect(api.approvePayout).not.toHaveBeenCalled();
    await act(async () => alertButtons(0)[1]!.onPress!());
    await flush();
    expect(api.approvePayout).toHaveBeenCalledTimes(1);
    const [id, body, key] = api.approvePayout.mock.calls[0]!;
    expect(id).toBe(PAYOUT_ID);
    expect(body).toEqual({ note: 'checked GRN' });
    expect(typeof key).toBe('string');
    expect(String(key).length).toBeGreaterThan(0);
    // Still PENDING_APPROVAL after this approval: "recorded", never "approved".
    expect(vi.mocked(Alert.alert).mock.calls[1]![0]).toBe(t('approvalDetail.payout.recorded.title'));
    expect(onDecided).not.toHaveBeenCalled();
    await act(async () => alertButtons(1)[0]!.onPress!());
    expect(onDecided).toHaveBeenCalledWith(expect.objectContaining({ status: 'PENDING_APPROVAL' }));
  });

  it('BR-31: a refused approval (initiator approving) is shown and no success is claimed; a retry replays the same key', async () => {
    api.getPayoutDetail.mockResolvedValue(detail());
    api.approvePayout.mockRejectedValueOnce(
      new ApiError({ type: 'about:blank', title: 'SAME_ACTOR_APPROVAL', status: 403, code: 'SAME_ACTOR_APPROVAL' as never }),
    );
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    await act(async () => byId(tree, 'saPayout.approve')[0]!.props.onPress());
    await act(async () => alertButtons(0)[1]!.onPress!());
    await flush();
    expect(byId(tree, 'saPayout.actionError').length).toBeGreaterThan(0);
    expect(vi.mocked(Alert.alert)).toHaveBeenCalledTimes(1);

    api.approvePayout.mockResolvedValueOnce(answer('APPROVED'));
    await act(async () => byId(tree, 'saPayout.approve')[0]!.props.onPress());
    await act(async () => alertButtons(1)[1]!.onPress!());
    await flush();
    expect(api.approvePayout.mock.calls[1]![2]).toBe(api.approvePayout.mock.calls[0]![2]);
    expect(vi.mocked(Alert.alert).mock.calls[2]![0]).toBe(t('approvalDetail.payout.approved.title'));
  });

  it('BR-228: Reject first asks for a reason of at least 5 characters, then POSTs it with an Idempotency-Key', async () => {
    api.getPayoutDetail.mockResolvedValue(detail());
    api.rejectPayout.mockResolvedValue(answer('REJECTED'));
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    await act(async () => byId(tree, 'saPayout.reject')[0]!.props.onPress());
    expect(api.rejectPayout).not.toHaveBeenCalled();
    expect(byId(tree, 'saPayout.reasonHint').length).toBeGreaterThan(0);
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(true);
    await act(async () => byId(tree, 'saPayout.note')[0]!.props.onChangeText('Wrong'));
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(false);
    await act(async () => byId(tree, 'saPayout.reject')[0]!.props.onPress());
    await act(async () => alertButtons(0)[1]!.onPress!());
    await flush();
    expect(api.rejectPayout).toHaveBeenCalledTimes(1);
    const [id, body, key] = api.rejectPayout.mock.calls[0]!;
    expect(id).toBe(PAYOUT_ID);
    expect(body).toEqual({ reason: 'Wrong' });
    expect(String(key).length).toBeGreaterThan(0);
    expect(vi.mocked(Alert.alert).mock.calls[1]![0]).toBe(t('approvalDetail.payout.rejected.title'));
  });

  it('without the decision codes the payout is shown but both buttons stay disabled', async () => {
    api.getPayoutDetail.mockResolvedValue(detail());
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={makeCan(['payout.view'])} onBack={noop} />);
    expect(allText(tree)).toContain('Meena');
    expect(byId(tree, 'saPayout.approve')[0]!.props.disabled).toBe(true);
    expect(byId(tree, 'saPayout.reject')[0]!.props.disabled).toBe(true);
  });

  it('a failed read shows the error with Retry', async () => {
    api.getPayoutDetail.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(detail());
    const tree = await mount(<ApprovalDetailPayoutScreen payoutId={PAYOUT_ID} can={ALL_PAYOUT} onBack={noop} />);
    expect(byId(tree, 'saPayout.loadError').length).toBeGreaterThan(0);
    await act(async () => byId(tree, 'saPayout.retry')[0]!.props.onPress());
    await flush();
    expect(allText(tree)).toContain('Meena');
  });
});

// ─── Finance & Business ──────────────────────────────────────────────────────

describe('Finance & Business Overview', () => {
  const kpis = ['Purchase value', 'Sales revenue', 'Pending payouts', 'Awaiting sa approval', 'Outstanding dues', 'Expenses'];
  const quick = ['quick.payouts', 'quick.purchases', 'quick.sales', 'quick.finance', 'quick.wallet', 'quick.reports'] as const;

  it('design parity: six KPI tiles, six quick tiles and the payout card render, all dashes without access', async () => {
    const tree = await mount(<FinanceBusinessOverviewScreen onBack={noop} />);
    for (const title of kpis) expect(tile(tree, title), title).toContain(`: ${DASH}`);
    for (const key of quick) expect(actionTile(tree, t(`saFinance.${key}`)), key).toBeDefined();
    for (const id of ['saFinance.payoutCard', 'saFinance.approve', 'saFinance.reject']) expect(byId(tree, id).length, id).toBeGreaterThan(0);
    expect(api.getFinanceRevenueReport).not.toHaveBeenCalled();
    expect(api.listPayoutDues).not.toHaveBeenCalled();
    const text = allText(tree);
    expect(text).toContain(t('saFinance.payout.title', { number: DASH, farmer: DASH }));
    for (const fixture of ['PY-0002', 'Kumar', '18,000', '1,38,900', '2,14,600', '32,450', '18,200']) expect(text).not.toContain(fixture);
  });

  it('real figures: sales, expenses and outstanding dues, exact through paise', async () => {
    api.getFinanceRevenueReport.mockResolvedValue({ from: 'a', to: 'b', summary: { count: 2, total: '1250.50' }, byDay: [], byChannel: [], byPaymentMethod: [] });
    api.getFinanceExpenseReport.mockResolvedValue({ from: 'a', to: 'b', summary: { count: 1, total: '300.25' }, byDay: [], byCategory: [], byPaymentMethod: [] });
    api.listPayoutDues.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false }, totals: { totalDue: '32450.10', farmerCount: 3 } });
    const tree = await mount(
      <FinanceBusinessOverviewScreen onBack={noop} can={makeCan(['finance.sales_income.view', 'finance.expense.log', 'payout.dues.view'])} />,
    );
    expect(tile(tree, 'Sales revenue')).toContain('₹1,250.50');
    expect(tile(tree, 'Expenses')).toContain('₹300.25');
    expect(tile(tree, 'Outstanding dues')).toContain('₹32,450.10');
    expect(tile(tree, 'Purchase value')).toContain(`: ${DASH}`);
    expect(api.listPayoutDues).toHaveBeenCalledWith({ limit: 1 }, expect.anything());
  });

  it('Quick Access tiles open through the host callback', async () => {
    const nav = vi.fn();
    const tree = await mount(<FinanceBusinessOverviewScreen onBack={noop} onNavigateSubScreen={nav} />);
    await act(async () => actionTile(tree, t('saFinance.quick.wallet'))!.props.onPress());
    expect(nav).toHaveBeenCalledWith('wallet_flow');
  });

  // Approve itself is a real POST /admin/payouts/{id}/approve; its calls, key and failure
  // handling are pinned in finance_live_writes.test.tsx. Here: the confirm prompt and the host-owned Reject.
  it('payout buttons: disabled without a payout; with one Approve asks to confirm and Reject calls the host', async () => {
    const none = await mount(<FinanceBusinessOverviewScreen onBack={noop} can={makeCan(['payout.approve_above_10k'])} />);
    expect(byId(none, 'saFinance.approve')[0]!.props.disabled).toBe(true);

    const onRejectPayout = vi.fn();
    const tree = await mount(
      <FinanceBusinessOverviewScreen
        onBack={noop}
        can={makeCan(['payout.approve_above_10k'])}
        awaitingPayout={{ id: 'p-1', number: 'PO-2026-000871', farmerName: 'Meena', amount: '18400.00' }}
        onRejectPayout={onRejectPayout}
      />,
    );
    expect(allText(tree)).toContain('PO-2026-000871 · Meena');
    expect(allText(tree)).toContain('₹18,400');
    await act(async () => byId(tree, 'saFinance.approve')[0]!.props.onPress());
    expect(vi.mocked(Alert.alert).mock.calls[0]![0]).toBe(t('saFinance.approve.title'));
    await act(async () => byId(tree, 'saFinance.reject')[0]!.props.onPress());
    await act(async () => vi.mocked(Alert.alert).mock.calls[1]![2]![1]!.onPress!());
    expect(onRejectPayout).toHaveBeenCalledWith('p-1');
  });

  it('without payout.approve_above_10k the buttons stay disabled even with a payout and a reject callback', async () => {
    const tree = await mount(
      <FinanceBusinessOverviewScreen
        onBack={noop}
        can={makeCan([])}
        awaitingPayout={{ id: 'p-1', number: null, farmerName: null, amount: null }}
        onRejectPayout={vi.fn()}
      />,
    );
    expect(byId(tree, 'saFinance.approve')[0]!.props.disabled).toBe(true);
    expect(byId(tree, 'saFinance.reject')[0]!.props.disabled).toBe(true);
  });
});

// ─── Source guards ───────────────────────────────────────────────────────────

describe('source guards', () => {
  const DIR = path.join(__dirname, '../screens/dashboard');
  const FILES = [
    'ApprovalsInboxScreen.tsx',
    'ApprovalDetailPayoutScreen.tsx',
    'approvalPayoutModel.ts',
    'ApprovalDetailHost.tsx',
    'FinanceBusinessOverviewScreen.tsx',
    'saOverviewFormat.ts',
  ];
  const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');

  it.each(FILES)('%s: no hex or rgba, numeric fontSize, fontFamily, role names, any-casts or fixtures', (f) => {
    const c = read(f);
    expect(c).not.toMatch(/['"`]#[0-9A-Fa-f]{3,8}['"`]/);
    expect(c).not.toMatch(/\brgba?\s*\(/);
    expect(c).not.toMatch(/fontSize\s*:\s*\d/);
    expect(c).not.toMatch(/fontFamily/);
    expect(c).not.toMatch(/TOHFA_ADMIN|SUPER_ADMIN|FARMER_ADMIN|MAIN_WH_ADMIN|SUB_WH_ADMIN|\.role\s*===/);
    expect(c).not.toMatch(/\bas any\b|Parameters<typeof/);
    expect(c).not.toMatch(/INITIAL_APPROVALS|PAY-0002|Kumar|WAREHOUSE_LIST/);
    expect(c.split('\n').length).toBeLessThanOrEqual(800);
  });

  it('every t() key the screens use has an English string', () => {
    const missing: string[] = [];
    for (const f of FILES) {
      for (const m of read(f).matchAll(/'(sa(?:Approvals|Finance|Health|WhOps)\.[A-Za-z0-9_.]+)'/g)) {
        if (!(m[1]! in en)) missing.push(`${f}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
