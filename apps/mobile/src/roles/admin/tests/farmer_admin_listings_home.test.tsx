/**
 * Phase 3, Farmer Admin Home -> listing approvals, rendered with the real
 * ListingsFlow and only the HTTP functions mocked: which listing each Home
 * item opens, the Counter Offer Response card on real data, the permission
 * gates, and back (header arrow and Android back) returning Home.
 * BackHandler is a fake with React Native's order (last added first, stop at
 * the first `true`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as ListingsModule from '../api/listings';
import type * as AuditsModule from '../api/audits';
import type * as ZonesModule from '../api/zones';

const h = vi.hoisted(() => {
  const stub = (name: string) => {
    const C = (_props: Record<string, unknown>) => null;
    C.displayName = name;
    return C;
  };
  const listeners: (() => boolean)[] = [];
  return {
    stub, listeners, fetchMe: vi.fn(), alert: vi.fn(),
    listAdminListings: vi.fn(), getAdminListing: vi.fn(), approveListing: vi.fn(), listAudits: vi.fn(), listAdminZones: vi.fn(),
  };
});

vi.mock('react-native', () => ({
  Alert: { alert: h.alert },
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      h.listeners.push(fn);
      return { remove: () => void h.listeners.splice(h.listeners.indexOf(fn), 1) };
    },
  },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  Icon: 'Icon',
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: ({ title }: { title?: string }) => React.createElement('Text', null, title ?? null),
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));
vi.mock('../components/TohfaToast', () => ({ TohfaToast: () => null }));
vi.mock('../../farmer/api/auth', () => ({ fetchMe: h.fetchMe }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<typeof ListingsModule>()),
  listAdminListings: h.listAdminListings,
  getAdminListing: h.getAdminListing,
  approveListing: h.approveListing,
}));
vi.mock('../api/audits', async (importOriginal) => ({ ...(await importOriginal<typeof AuditsModule>()), listAudits: h.listAudits }));
vi.mock('../api/zones', async (importOriginal) => ({ ...(await importOriginal<typeof ZonesModule>()), listAdminZones: h.listAdminZones }));
vi.mock('../screens/farmers/FarmerManagementFlow', () => ({ FarmerManagementFlow: h.stub('FarmerManagementFlow') }));
vi.mock('../screens/warehouse/notifications/NotificationsFlow', () => ({ NotificationsFlow: h.stub('NotificationsFlow') }));
vi.mock('../screens/more/AdminMoreMenuScreen', () => ({ AdminMoreMenuScreen: h.stub('AdminMoreMenuScreen') }));
vi.mock('../screens/warehouse/profile-settings', () => ({ ProfileFlow: h.stub('ProfileFlow') }));
vi.mock('../screens/produce', () => ({ ProduceControlFlow: h.stub('ProduceControlFlow') }));
vi.mock('../screens/audits/AuditManagementFlow', () => ({ AuditManagementFlow: h.stub('AuditManagementFlow') }));
vi.mock('../screens/pricing/PricingFlow', () => ({ PricingFlow: h.stub('PricingFlow') }));
vi.mock('../screens/inputs', () => ({ InputsPestManagementFlow: h.stub('InputsPestManagementFlow') }));
vi.mock('../screens/community', () => ({ CommunityKnowledgeFlow: h.stub('CommunityKnowledgeFlow') }));
vi.mock('../screens/dashboard/admin-accounts/AdminAccountsFlow', () => ({ AdminAccountsFlow: h.stub('AdminAccountsFlow') }));

import { FarmerAdminDashboardScreen } from '../screens/dashboard/FarmerAdminDashboardScreen';
import { t } from '../i18n';

/** A Farmer Admin's listing codes (docs/rbac.json), plus zone.view; no warehouse.all.view. */
const FA = ['listing.queue.view_pending', 'listing.approve', 'listing.reject', 'listing.counter_offer.send', 'zone.view'];
type Tree = renderer.ReactTestRenderer;
const FAR = '2099-01-01T06:00:00.000Z';

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('\n');
  return textOf((node as { children?: unknown }).children);
}
const allText = (tree: Tree) => textOf(tree.toJSON());
const nodeText = (n: renderer.ReactTestInstance): string => n.children.map((c) => (typeof c === 'string' ? c : nodeText(c))).join('\n');
const buttons = (tree: Tree, label: string) =>
  tree.root.findAll((n) => ['TouchableOpacity', 'Pressable'].includes(String(n.type)) && typeof n.props.onPress === 'function' && nodeText(n).includes(label));
const byTestId = (tree: Tree, id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
async function press(tree: Tree, label: string, pick: 'first' | 'last' = 'last') {
  const hits = buttons(tree, label);
  expect(hits.length, `button "${label}"`).toBeGreaterThan(0);
  await act(async () => {
    (hits[pick === 'first' ? 0 : hits.length - 1]!.props.onPress as () => void)();
  });
  await flush();
}
async function pressId(tree: Tree, id: string) {
  const [node] = byTestId(tree, id);
  expect(node, id).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}
async function hardwareBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const fn of [...h.listeners].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  await flush();
  return handled;
}
async function mount(): Promise<Tree> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: Tree;
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <FarmerAdminDashboardScreen onSignOut={() => undefined} />
      </QueryClientProvider>,
    );
  });
  await flush();
  return tree;
}
function signedIn(permissions: readonly string[]) {
  h.fetchMe.mockResolvedValue({ id: 'u1', fullName: 'Lakshmi', roles: [{ code: 'FARMER_ADMIN' }], permissions });
}

const dto = (id: string, farmerName: string, cropName: string, over: Record<string, unknown> = {}) => ({
  id, cropId: 'c1', cropName, grade: 'GRADE_1', quantityKg: '40.000', askingPricePerKg: '30.00', status: 'PENDING_APPROVAL',
  createdAt: '2026-12-20T04:00:00.000Z', farmerName, zoneId: 'z1', ...over,
});
const offer = (offeredBy: 'FARMER' | 'ADMIN', expiresAt: string, pricePerKg = '28.00') => ({
  id: `o-${offeredBy}-${expiresAt}`, listingId: 'x', round: 1, offeredBy, pricePerKg, quantityKg: '35.000', message: null, status: 'PENDING', expiresAt,
});
let pending: unknown[];
let countered: unknown[];
const page = (items: unknown[]) => ({ items, page: { nextCursor: null, hasMore: false } });
const statusesAsked = () => h.listAdminListings.mock.calls.map(([p]) => (p as { status?: string }).status);

beforeEach(() => {
  h.listeners.length = 0;
  signedIn(FA);
  pending = [dto('l1', 'Anitha', 'Carrot'), dto('l2', 'Babu', 'Beans')];
  countered = [
    dto('c1', 'Chitra', 'Leek', { status: 'COUNTER_OFFERED', activeCounterOffer: offer('FARMER', '2099-01-01T01:00:00.000Z') }),
    dto('c2', 'Devi', 'Radish', { status: 'COUNTER_OFFERED', activeCounterOffer: offer('ADMIN', '2099-01-02T01:00:00.000Z') }),
    dto('c3', 'Elango', 'Garlic', { status: 'COUNTER_OFFERED', activeCounterOffer: offer('FARMER', FAR) }),
  ];
  h.listAdminListings.mockImplementation((p: { status?: string }) => Promise.resolve(page(p.status === 'COUNTER_OFFERED' ? countered : pending)));
  h.getAdminListing.mockImplementation((id: string) => Promise.resolve([...pending, ...countered].find((r) => (r as { id: string }).id === id)));
  h.listAudits.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  h.listAdminZones.mockResolvedValue([{ id: 'z1', code: 'Z', shortCode: 'Z', name: 'Zone', warehouseId: 'w1', warehouseName: 'Ooty Warehouse', description: null, taluks: [], isActive: true, createdAt: '' }]);
});
afterEach(() => vi.clearAllMocks());

describe('Farmer Admin Home: listing items open the approval queue', () => {
  it.each(['Pending listings', 'Review Listings', 'View All Listings'])('%s opens the pending queue, not the alert', async (label) => {
    const tree = await mount();
    await press(tree, label);
    expect(h.alert).not.toHaveBeenCalled();
    expect(byTestId(tree, 'listingsAdmin.back')).toHaveLength(1);
    expect(byTestId(tree, 'listingsAdmin.view.pending')[0]!.props.accessibilityState).toEqual({ selected: true });
    expect(byTestId(tree, 'listingsAdmin.card.l1')).toHaveLength(1);
    expect(byTestId(tree, 'listingsAdmin.card.l2')).toHaveLength(1);
  });

  it('the pending listing card opens that exact listing', async () => {
    const tree = await mount();
    await press(tree, 'Review Listing →');
    expect(h.getAdminListing).toHaveBeenCalledWith('l1', expect.anything());
    expect(byTestId(tree, 'listingsAdmin.card.l1')).toHaveLength(1);
    expect(byTestId(tree, 'listingsAdmin.card.l2')).toHaveLength(0);
  });

  it('a listing row opens that exact listing', async () => {
    const tree = await mount();
    await press(tree, 'Babu', 'first'); // expand the farmer
    await press(tree, t('homeDashboards.fa.listings.price', { price: '₹30' }));
    expect(h.getAdminListing).toHaveBeenCalledWith('l2', expect.anything());
    expect(byTestId(tree, 'listingsAdmin.card.l2')).toHaveLength(1);
  });

  it('BR-332: in the queue a Farmer Admin has no picker, the zone warehouse by name, and Approve is enabled', async () => {
    const tree = await mount();
    await press(tree, 'View All Listings');
    expect(byTestId(tree, 'listingsAdmin.deliverTo')).toHaveLength(0);
    expect(allText(tree)).toContain(t('listingsAdmin.destination.zoneWarehouse', { name: 'Ooty Warehouse' }));
    expect(byTestId(tree, 'listingsAdmin.approve.l1')[0]!.props.disabled).toBe(false);
  });
});

describe('Farmer Admin Home: Counter Offer Response', () => {
  it('shows the newest listing the farmer countered, from GET /admin/listings?status=COUNTER_OFFERED', async () => {
    const tree = await mount();
    expect(statusesAsked()).toContain('COUNTER_OFFERED');
    const card = nodeText(buttons(tree, 'Counter Offer Response')[0]!);
    expect(card).toContain(t('homeDashboards.fa.attention.counterMeta', { farmer: 'Elango', crop: 'Garlic' }));
    expect(card).toContain(t('homeDashboards.fa.attention.counterOffer', { price: '₹28', qty: '35' }));
    expect(card).not.toContain('Devi');
  });

  it('opens the countered view', async () => {
    const tree = await mount();
    await press(tree, 'Counter Offer Response');
    expect(h.alert).not.toHaveBeenCalled();
    expect(byTestId(tree, 'listingsAdmin.view.countered')[0]!.props.accessibilityState).toEqual({ selected: true });
    expect(byTestId(tree, 'listingsAdmin.card.c3')).toHaveLength(1);
    expect(allText(tree)).toContain(t('listingsAdmin.offer.adminTurn'));
    expect(allText(tree)).toContain(t('listingsAdmin.offer.waitingForFarmer'));
  });

  it('says so honestly when no farmer has countered, and when the read failed', async () => {
    countered = [countered[1]!];
    let tree = await mount();
    expect(nodeText(buttons(tree, 'Counter Offer Response')[0]!)).toContain(t('homeDashboards.fa.attention.counterEmpty'));

    h.listAdminListings.mockImplementation((p: { status?: string }) =>
      p.status === 'COUNTER_OFFERED' ? Promise.reject(new Error('down')) : Promise.resolve(page(pending)),
    );
    tree = await mount();
    const card = nodeText(buttons(tree, 'Counter Offer Response')[0]!);
    expect(card).toContain(t('homeDashboards.fa.attention.counterError'));
    expect(card).not.toContain(t('homeDashboards.fa.attention.counterEmpty'));
  });

  it('without listing.counter_offer.send the card is hidden and the countered list is never read', async () => {
    signedIn(FA.filter((c) => c !== 'listing.counter_offer.send'));
    const tree = await mount();
    expect(allText(tree)).not.toContain('Counter Offer Response');
    expect(statusesAsked()).not.toContain('COUNTER_OFFERED');
  });

  it('without listing.queue.view_pending nothing about listings shows or is read', async () => {
    signedIn(FA.filter((c) => c !== 'listing.queue.view_pending'));
    const tree = await mount();
    for (const label of ['Counter Offer Response', 'Pending listings', 'Review Listings', 'View All Listings']) {
      expect(allText(tree), label).not.toContain(label);
    }
    expect(h.listAdminListings).not.toHaveBeenCalled();
  });
});

describe('Farmer Admin Home: back from the listings', () => {
  it.each([
    ['View All Listings'],
    ['Review Listing →'],
    ['Counter Offer Response'],
  ])('%s: header back and Android back both return Home; Home then falls through', async (label) => {
    const tree = await mount();
    await press(tree, label);
    await pressId(tree, 'listingsAdmin.back');
    expect(allText(tree)).toContain('Quick Actions');
    await press(tree, label);
    expect(byTestId(tree, 'listingsAdmin.back')).toHaveLength(1);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Quick Actions');
    expect(await hardwareBack()).toBe(false);
  });

  it('a sheet inside the queue closes first; the next back returns Home', async () => {
    const tree = await mount();
    await press(tree, 'View All Listings');
    await pressId(tree, 'listingsAdmin.reject.l1');
    expect(byTestId(tree, 'listingsAdmin.rejectSheet.confirm')).toHaveLength(1);
    expect(await hardwareBack()).toBe(true);
    expect(byTestId(tree, 'listingsAdmin.rejectSheet.confirm')).toHaveLength(0);
    expect(byTestId(tree, 'listingsAdmin.back')).toHaveLength(1);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Quick Actions');
  });
});
