/**
 * Review 23 Dec 2026, B1-B4: screens a TOHFA Admin is allowed to use but could
 * not reach. The real shell is mounted, the admin taps the row, and the test
 * reads what is on the screen; Android back then goes one step back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn(), fetchMe: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));
vi.mock('../../farmer/api/auth', () => ({ fetchMe: http.fetchMe, getPrimaryAdminRole: () => null }));

import { t } from '../i18n';
import { TohfaAdminDashboardScreen } from '../screens/dashboard/TohfaAdminDashboardScreen';
import { ApprovalsFlow } from '../screens/dashboard/ApprovalsFlow';
import { makeCan } from '../permissions/can';
import { backListeners, hardwareBack } from './r14_mocks';
import { allText, byId, flush, mount } from './w1_harness';

const APP_ID = '11111111-1111-4111-8111-111111111111';
const LISTING_ID = '22222222-2222-4222-8222-222222222222';
const ADJ_ID = '33333333-3333-4333-8333-333333333333';
const TRANSFER_ID = '44444444-4444-4444-8444-444444444444';
const PROMO_ID = '55555555-5555-4555-8555-555555555555';
const at = '2026-12-22T06:00:00.000Z';

const row = (path: string): object[] => {
  if (path.startsWith('/admin/farmer-applications')) return [{ id: APP_ID, fullName: 'Selvi R', status: 'SUBMITTED', submittedAt: at, createdAt: at }];
  if (path.startsWith('/admin/listings')) return [{ id: LISTING_ID, cropName: 'Carrot', grade: 'GRADE_1', farmerName: 'Murugan', createdAt: at, status: 'PENDING_APPROVAL' }];
  if (path.startsWith('/admin/stock-adjustments')) return [{ id: ADJ_ID, batchCode: 'B-77', qtyDeltaKg: '-2.000', warehouseId: 'w1', createdAt: at, status: 'PENDING' }];
  if (path.startsWith('/warehouse-transfers')) return [{ id: TRANSFER_ID, transferNumber: 'TR-9', fromWarehouseId: 'w1', toWarehouseId: 'w2', totalValue: '1000.00', createdAt: at }];
  if (path.startsWith('/admin/promotions')) return [{ id: PROMO_ID, targetUserId: PROMO_ID, reason: null, decidedBy: null, requestedBy: PROMO_ID, fromRole: 'SUB_WH_ADMIN', toRole: 'MAIN_WH_ADMIN', status: 'PENDING', createdAt: at }];
  return [];
};
const asked = () => http.request.mock.calls.map((c) => String(c[0]));

async function press(tree: ReactTestRenderer, id: string, index = 0) {
  const node = byId(tree, id)[index];
  expect(node, id).toBeDefined();
  await act(async () => (node!.props.onPress as () => void)());
  await flush();
}
/** Taps the innermost touchable holding this text. */
async function pressText(tree: ReactTestRenderer, text: string) {
  const hits = tree.root.findAll(
    (n) => typeof n.type === 'string' && typeof n.props.onPress === 'function' && n.findAll((c) => c.children.includes(text)).length > 0,
  );
  expect(hits.length, text).toBeGreaterThan(0);
  await act(async () => (hits[hits.length - 1]!.props.onPress as () => void)());
  await flush();
}
async function openMore(permissions: string[]) {
  http.fetchMe.mockResolvedValue({ id: 'u1', fullName: 'Test Admin', roles: [{ code: 'ROLE_A' }], permissions });
  const tree = await mount(<TohfaAdminDashboardScreen />);
  await press(tree, 'tohfaShell.tab.More');
  return tree;
}

beforeEach(() => {
  backListeners.length = 0;
  http.request.mockReset();
  http.request.mockImplementation(async (path: string) => {
    const items = row(path);
    if (path.split('?')[0] === '/admin/zones') return [];
    // A detail read answers with the row itself; everything else is a list.
    if (/[0-9a-f]{8}-[0-9a-f]{4}-/.test(path)) throw new Error(`no detail in this test: ${path}`);
    return { items, zones: [], nextCursor: null, total: items.length, page: 1, pageSize: 100 };
  });
});

describe('B1-B3: More rows open their screens', () => {
  it.each([
    ['community', 'farmer.learning.view', 'Community & Knowledge'],
    ['zones', 'zone.view', 'Zone'],
    ['market', 'market.schedule.manage', t('moduleWiring.market.title')],
    ['approvals', 'admin.approvals.view', t('saApprovals.title')],
  ])('%s: tap opens it, Android back returns to More', async (id, code, title) => {
    const tree = await openMore([code]);
    await press(tree, `moreMenu.row.${id}`);
    expect(byId(tree, 'moreMenu.row.settings')).toHaveLength(0);
    expect(allText(tree)).toContain(title);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'moreMenu.row.settings')).toHaveLength(1);
  });

  it('a row whose code is not held is not drawn', async () => {
    const tree = await openMore(['notification.own.view']);
    for (const id of ['community', 'zones', 'market', 'approvals']) expect(byId(tree, `moreMenu.row.${id}`), id).toHaveLength(0);
  });

  it('zones: Android back inside goes one view back, not out', async () => {
    const tree = await openMore(['zone.view']);
    await press(tree, 'moreMenu.row.zones');
    await press(tree, 'zoneDashboard.reports');
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'zoneDashboard.reports')).toHaveLength(1);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'moreMenu.row.settings')).toHaveLength(1);
  });

  it('market: the schedule form opens from the card and Android back returns to the card', async () => {
    const tree = await openMore(['market.schedule.manage']);
    await press(tree, 'moreMenu.row.market');
    await press(tree, 'marketControl.schedule');
    expect(byId(tree, 'marketControl.schedule')).toHaveLength(0);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'marketControl.schedule')).toHaveLength(1);
  });
});

describe('B4: an inbox row opens its item', () => {
  const CASES: [string, string[], string, string][] = [
    ['farmer application', ['farmer.application.list_pending', 'farmer.application.approve', 'farmer.application.view'], 'Selvi R', APP_ID],
    ['listing', ['listing.queue.view_pending', 'listing.approve'], 'Carrot', LISTING_ID],
    ['stock adjustment', ['inventory.stock_adjustment.create', 'inventory.stock_adjustment.approve', 'inventory.stock.view'], 'B-77', ADJ_ID],
    ['transfer', ['transfer.inter_warehouse.view', 'transfer.high_value.approve'], 'TR-9', TRANSFER_ID],
  ];
  it.each(CASES)('%s: loads that item by its id; Android back returns to the inbox', async (_n, codes, label, id) => {
    const tree = await openMore(['admin.approvals.view', ...codes]);
    await press(tree, 'moreMenu.row.approvals');
    const title = allText(tree).split('\n').find((line) => line.includes(label));
    expect(title).toBeDefined();
    await pressText(tree, title!);
    expect(byId(tree, 'saApprovals.list')).toHaveLength(0);
    expect(asked().some((p) => p.includes(id))).toBe(true);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'saApprovals.list')).toHaveLength(1);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'moreMenu.row.settings')).toHaveLength(1);
  });

  it('promotion: opens the promotion requests screen', async () => {
    const tree = await mount(<ApprovalsFlow can={makeCan(['admin.promotion.view', 'admin.promotion.approve'])} onBack={() => undefined} />);
    const title = allText(tree).split('\n').find((line) => line.includes('Main Wh Admin'));
    await pressText(tree, title!);
    expect(byId(tree, 'saApprovals.list')).toHaveLength(0);
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, 'saApprovals.list')).toHaveLength(1);
  });

  it('the filter button steps through the kinds that have rows', async () => {
    const tree = await mount(
      <ApprovalsFlow
        can={makeCan(['farmer.application.list_pending', 'farmer.application.approve', 'listing.queue.view_pending', 'listing.approve'])}
        onBack={() => undefined}
      />,
    );
    await press(tree, 'saApprovals.filter');
    expect(allText(tree)).toContain('Selvi R');
    expect(allText(tree)).not.toContain('Carrot');
  });
});
