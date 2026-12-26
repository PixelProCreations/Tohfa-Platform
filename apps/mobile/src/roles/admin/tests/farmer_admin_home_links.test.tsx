/**
 * Farmer Admin Home, rendered: what each linked button opens, what a missing
 * permission hides, where back goes, and the audit figures. The flows are
 * stubs; BackHandler is a fake with React Native's real order (last added
 * listener first, stop at the first `true`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as ListingsModule from '../api/listings';
import type * as AuditsModule from '../api/audits';
import type * as DisputesModule from '../api/disputes';

const h = vi.hoisted(() => {
  const stub = (name: string) => {
    const C = (_props: Record<string, unknown>) => null;
    C.displayName = name;
    return C;
  };
  const listeners: (() => boolean)[] = [];
  return { stub, listeners, fetchMe: vi.fn(), alert: vi.fn(), listAdminListings: vi.fn(), listAudits: vi.fn(), listAdminDisputes: vi.fn() };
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
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: ({ title }: { title?: string }) => React.createElement('Text', null, title ?? null),
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));
vi.mock('../../farmer/api/auth', () => ({ fetchMe: h.fetchMe }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<typeof ListingsModule>()),
  listAdminListings: h.listAdminListings,
}));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<typeof AuditsModule>()),
  listAudits: h.listAudits,
}));
// Phase 4: Home reads the open disputes (figures tested in farmer_admin_disputes_home.test.tsx).
vi.mock('../api/disputes', async (importOriginal) => ({
  ...(await importOriginal<typeof DisputesModule>()),
  listAdminDisputes: h.listAdminDisputes,
}));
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
import { OverviewDashboardCard } from '../components/OverviewDashboardCard';
import { AuditManagementFlow } from '../screens/audits/AuditManagementFlow';
import { ProduceControlFlow } from '../screens/produce';
import { FarmerManagementFlow } from '../screens/farmers/FarmerManagementFlow';
import { CommunityKnowledgeFlow } from '../screens/community';
import { PricingFlow } from '../screens/pricing/PricingFlow';
import { InputsPestManagementFlow } from '../screens/inputs';
import { NotificationsFlow } from '../screens/warehouse/notifications/NotificationsFlow';
import { AdminAccountsFlow } from '../screens/dashboard/admin-accounts/AdminAccountsFlow';
import { AdminMoreMenuScreen } from '../screens/more/AdminMoreMenuScreen';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import { t } from '../i18n';

const ALL = [
  'audit.view', 'produce.calendar.view_consolidated', 'farmer.rating.view', 'farmer.profile.view_all',
  'listing.queue.view_pending', 'listing.counter_offer.send', 'dispute.farmer.mediate', 'farmer.learning.view',
];
type Tree = renderer.ReactTestRenderer;

function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('\n');
  return textOf((node as { children?: unknown }).children);
}
const allText = (tree: Tree) => textOf(tree.toJSON());
const nodeText = (n: renderer.ReactTestInstance): string =>
  n.children.map((c) => (typeof c === 'string' ? c : nodeText(c))).join('\n');
const buttons = (tree: Tree, label: string) =>
  tree.root.findAll(
    (n) => ['TouchableOpacity', 'Pressable'].includes(String(n.type)) && typeof n.props.onPress === 'function' && nodeText(n).includes(label),
  );
const shown = (tree: Tree, C: React.ElementType) => tree.root.findAllByType(C).length > 0;
const props = (tree: Tree, C: React.ElementType) => tree.root.findByType(C).props as Record<string, (...a: unknown[]) => void>;

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
async function press(tree: Tree, label: string) {
  const hits = buttons(tree, label);
  expect(hits.length, `button "${label}"`).toBeGreaterThan(0);
  await act(async () => {
    (hits[hits.length - 1]!.props.onPress as () => void)();
  });
}
async function call(fn: () => void) {
  await act(async () => fn());
}
/** Android back as React Native dispatches it; false = nobody handled it, the app would close. */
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
const without = (...codes: string[]) => ALL.filter((c) => !codes.includes(c));
const audit = (id: string, farmerName: string) => ({
  id, farmerName, zoneName: 'Zone Live', status: 'SCHEDULED', scheduledFor: '2027-01-05T04:30:00.000Z',
});
function audits(items: unknown[], hasMore = false) {
  h.listAudits.mockResolvedValue({ items, page: { nextCursor: hasMore ? 'n' : null, hasMore } });
}
const kpi = (tree: Tree, title: string) => tree.root.findAllByType(OverviewDashboardCard).find((c) => c.props.title === title);

beforeEach(() => {
  h.listeners.length = 0;
  signedIn(ALL);
  h.listAdminListings.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  h.listAdminDisputes.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  audits([audit('aud-1', 'Meena'), audit('aud-2', 'Ravi')]);
});
afterEach(() => vi.clearAllMocks());

describe('Farmer Admin home: linked buttons', () => {
  it('Audit Calendar and the audit KPI open the Audits hub', async () => {
    for (const label of ['Audit Calendar', 'Pending audit support']) {
      const tree = await mount();
      await press(tree, label);
      expect(props(tree, AuditManagementFlow)).toMatchObject({ initialAuditId: undefined, initialScreen: undefined });
      expect(h.alert).not.toHaveBeenCalled();
    }
  });

  it('the Upcoming Farm Audit card opens the loaded audit, or the hub when there is none', async () => {
    let tree = await mount();
    await press(tree, 'Upcoming Farm Audit');
    expect(props(tree, AuditManagementFlow)).toMatchObject({ initialScreen: 'detailsRecord', initialAuditId: 'aud-1' });

    audits([]);
    tree = await mount();
    await press(tree, 'Upcoming Farm Audit');
    expect(props(tree, AuditManagementFlow).initialAuditId).toBeUndefined();
  });

  it('the Audits tab opens the hub again after a card opened one audit', async () => {
    const tree = await mount();
    await press(tree, 'Upcoming Farm Audit');
    const tab = tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Audits');
    await call(() => tab.props.onPress());
    expect(props(tree, AuditManagementFlow).initialAuditId).toBeUndefined();
  });

  it('Crop Breakdown opens Produce at zoneBreakdown; the Produce tab opens the calendar', async () => {
    const tree = await mount();
    await press(tree, 'Crop Breakdown');
    expect(props(tree, ProduceControlFlow).initialScreen).toBe('zoneBreakdown');
    await press(tree, 'Produce Calendar');
    expect(props(tree, ProduceControlFlow).initialScreen).toBeUndefined();
  });

  it('Ratings opens Farmers', async () => {
    const tree = await mount();
    await press(tree, 'Ratings');
    expect(shown(tree, FarmerManagementFlow)).toBe(true);
  });

  it('later-phase items keep the "Not available" alert', async () => {
    const tree = await mount();
    // Phase 3 linked the listing items (farmer_admin_listings_home.test.tsx); Phase 4 the dispute
    // items (farmer_admin_disputes_home.test.tsx).
    const labels = ["Today's reviews", 'View Activity'];
    for (const label of labels) await press(tree, label);
    expect(h.alert).toHaveBeenCalledTimes(labels.length);
    expect(h.alert).toHaveBeenLastCalledWith(t('tohfaHome.notAvailable.title'), t('tohfaHome.notAvailable.body'));
  });
});

describe('Farmer Admin home: a missing permission hides its items', () => {
  it.each([
    ['audit.view', ['Audit Calendar', 'Upcoming Farm Audit', 'Pending audit support', 'Audits']],
    ['produce.calendar.view_consolidated', ['Crop Breakdown', 'Produce Calendar']],
    ['farmer.rating.view', ['Ratings']],
    ['farmer.profile.view_all', ['Ratings', 'View Farmers', t('farmersEntry.tab.farmers')]],
    ['listing.queue.view_pending', ['Pending listings', 'Review Listings', 'View All Listings', 'Farmer Product Listings']],
    ['listing.counter_offer.send', ['Counter Offer Response']],
    ['dispute.farmer.mediate', ['Open disputes', 'Farmer Dispute', 'Review Disputes']],
  ])('%s', async (code, labels) => {
    const full = allText(await mount());
    signedIn(without(code));
    const text = allText(await mount());
    for (const label of labels) {
      expect(full, label).toContain(label);
      expect(text, label).not.toContain(label);
    }
    if (code === 'audit.view') expect(h.listAudits).toHaveBeenCalledTimes(1); // the first mount only
  });

  it('while /auth/me loads nothing gated is drawn, no heading is orphaned and nothing is fetched', async () => {
    h.fetchMe.mockReturnValue(new Promise(() => undefined));
    const text = allText(await mount());
    for (const gated of ['Needs Your Attention', 'Quick Actions', 'Farmer Product Listings', 'Audit Calendar', 'Open disputes', 'Produce Calendar', 'Audits']) {
      expect(text, gated).not.toContain(gated);
    }
    expect(text).toContain('More');
    expect(h.listAudits).not.toHaveBeenCalled();
    expect(h.listAdminListings).not.toHaveBeenCalled();
    expect(h.listAdminDisputes).not.toHaveBeenCalled();
  });
});

describe('Farmer Admin home: audit figures', () => {
  it('asks for SCHEDULED audits from today on, soonest first, and shows the exact count and the next audit', async () => {
    const tree = await mount();
    const [query] = h.listAudits.mock.calls[0] as [{ status: string[]; sort: string; scheduledFrom: string }];
    expect(query).toMatchObject({ status: ['SCHEDULED'], sort: 'scheduledFor' });
    expect(Date.now() - Date.parse(query.scheduledFrom)).toBeLessThan(24 * 3600 * 1000);
    expect(Date.parse(query.scheduledFrom)).toBeLessThanOrEqual(Date.now());
    expect(kpi(tree, 'Pending audit support')?.props.value).toBe('2');
    expect(allText(tree)).toContain(t('homeDashboards.fa.attention.auditMeta', { farmer: 'Meena', zone: 'Zone Live', date: '5 Jan 2027' }));
  });

  it('more pages: the count is the dash, the next audit still shows', async () => {
    audits([audit('aud-1', 'Meena')], true);
    const tree = await mount();
    expect(kpi(tree, 'Pending audit support')?.props.value).toBe(ADMIN_NO_VALUE);
    expect(allText(tree)).toContain('Meena');
  });

  it('loading, error and empty are each said, with no invented figure', async () => {
    h.listAudits.mockReturnValue(new Promise(() => undefined));
    let tree = await mount();
    expect(kpi(tree, 'Pending audit support')?.props.value).toBe(ADMIN_NO_VALUE);
    expect(nodeText(buttons(tree, 'Upcoming Farm Audit')[0]!)).toContain(t('async.loading'));

    h.listAudits.mockRejectedValue(new Error('down'));
    tree = await mount();
    expect(kpi(tree, 'Pending audit support')?.props.value).toBe(ADMIN_NO_VALUE);
    expect(allText(tree)).toContain(t('homeDashboards.fa.attention.auditError'));
    expect(allText(tree)).not.toContain(t('homeDashboards.fa.attention.auditEmpty'));

    audits([]);
    tree = await mount();
    expect(kpi(tree, 'Pending audit support')?.props.value).toBe('0');
    expect(allText(tree)).toContain(t('homeDashboards.fa.attention.auditEmpty'));
  });
});

describe('Farmer Admin shell: back', () => {
  it.each([
    ['Audit Calendar', AuditManagementFlow],
    ['Upcoming Farm Audit', AuditManagementFlow],
    ['Crop Breakdown', ProduceControlFlow],
    ['Ratings', FarmerManagementFlow],
  ])('%s from Home: header back and hardware back both return Home', async (label, Flow) => {
    const tree = await mount();
    await press(tree, label);
    await call(() => props(tree, Flow).onBack!());
    expect(allText(tree)).toContain('Quick Actions');
    await press(tree, label);
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Quick Actions');
    expect(await hardwareBack()).toBe(false);
  });

  it.each([
    ['community', CommunityKnowledgeFlow],
    ['pricing', PricingFlow],
    ['inputs', InputsPestManagementFlow],
    ['notifications', NotificationsFlow],
    ['admin_accounts', AdminAccountsFlow],
  ])('%s from More: header back and hardware back both return to More', async (row, Flow) => {
    const tree = await mount();
    const openMore = () => tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'More').props.onPress();
    const openRow = () => (props(tree, AdminMoreMenuScreen).handlers as unknown as Record<string, () => void>)[row]!();
    await call(openMore);
    await call(openRow);
    expect(shown(tree, Flow)).toBe(true);
    await call(() => props(tree, Flow).onBack!());
    expect(shown(tree, AdminMoreMenuScreen)).toBe(true);
    await call(openRow);
    expect(await hardwareBack()).toBe(true);
    expect(shown(tree, AdminMoreMenuScreen)).toBe(true);
  });

  it('notifications opened from the Home header return Home', async () => {
    const tree = await mount();
    const bell = tree.root.findAll((n) => typeof n.props.onPressNotifications === 'function')[0]!;
    await call(() => bell.props.onPressNotifications());
    expect(await hardwareBack()).toBe(true);
    expect(allText(tree)).toContain('Quick Actions');
  });
});
