/**
 * Phase 4, Farmer Admin Home and More -> the disputes flow, rendered with the
 * real DisputesFlow and only the HTTP functions mocked: the Open disputes KPI
 * (real or the dash), the dispute card (real data; opens that exact dispute),
 * Review Disputes, the More row, the permission gate, and back (header arrow
 * and Android back) returning to where the flow was opened, one screen at a
 * time. BackHandler is a fake with React Native's order (last added first,
 * stop at the first `true`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as DisputesModule from '../api/disputes';
import type * as ListingsModule from '../api/listings';
import type * as AuditsModule from '../api/audits';

const h = vi.hoisted(() => {
  const stub = (name: string) => {
    const C = (_props: Record<string, unknown>) => null;
    C.displayName = name;
    return C;
  };
  const listeners: (() => boolean)[] = [];
  return {
    stub, listeners, fetchMe: vi.fn(), alert: vi.fn(),
    listAdminDisputes: vi.fn(), getAdminDispute: vi.fn(), listAdminListings: vi.fn(), listAudits: vi.fn(),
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
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  TouchableWithoutFeedback: 'TouchableWithoutFeedback',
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
vi.mock('../api/disputes', async (importOriginal) => ({
  ...(await importOriginal<typeof DisputesModule>()),
  listAdminDisputes: h.listAdminDisputes,
  getAdminDispute: h.getAdminDispute,
}));
vi.mock('../api/listings', async (importOriginal) => ({ ...(await importOriginal<typeof ListingsModule>()), listAdminListings: h.listAdminListings }));
vi.mock('../api/audits', async (importOriginal) => ({ ...(await importOriginal<typeof AuditsModule>()), listAudits: h.listAudits }));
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
import { AdminMoreMenuScreen } from '../screens/more/AdminMoreMenuScreen';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import { t } from '../i18n';

type Tree = renderer.ReactTestRenderer;
const FA = ['dispute.farmer.mediate'];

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
const byId = (tree: Tree, id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const has = (tree: Tree, id: string) => byId(tree, id).length > 0;
const kpi = (tree: Tree, title: string) => tree.root.findAllByType(OverviewDashboardCard).find((c) => c.props.title === title);
const atHome = (tree: Tree) => allText(tree).includes('Quick Actions');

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
  await flush();
}
async function pressId(tree: Tree, id: string) {
  const [node] = byId(tree, id);
  expect(node, id).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}
async function call(fn: () => void) {
  await act(async () => fn());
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

const dto = (id: string, status: string, createdAt: string, farmerName = 'Meena') => ({
  id, disputeNumber: `DSP-${id}`, farmerId: 'f1', farmerName, purchaseOrderId: null, orderId: null,
  subject: `Subject ${id}`, description: 'Paid less', status, claimAmount: '500.00', resolutionAmount: null,
  resolutionSummary: null, payoutAdjustmentTxnId: null, evidenceUrls: [], mediatedBy: null, mediatedAt: null,
  createdAt, updatedAt: null, notes: [],
});
const page = (items: unknown[], hasMore = false) => ({ items, page: { nextCursor: hasMore ? 'n' : null, hasMore } });
let byStatus: Record<string, { items: unknown[]; hasMore?: boolean }>;
const statusesAsked = () => h.listAdminDisputes.mock.calls.map(([p]) => (p as { status?: string }).status);

beforeEach(() => {
  h.listeners.length = 0;
  signedIn(FA);
  byStatus = {
    OPEN: { items: [dto('d1', 'OPEN', '2026-12-10T04:00:00.000Z')] },
    UNDER_MEDIATION: { items: [dto('d2', 'UNDER_MEDIATION', '2026-12-18T04:00:00.000Z', 'Ravi')] },
    ESCALATED: { items: [] },
  };
  h.listAdminDisputes.mockImplementation((p: { status?: string }) => {
    if (p.status === undefined) return Promise.resolve(page([...byStatus['OPEN']!.items, ...byStatus['UNDER_MEDIATION']!.items]));
    const entry = byStatus[p.status] ?? { items: [] };
    return Promise.resolve(page(entry.items, entry.hasMore ?? false));
  });
  h.getAdminDispute.mockImplementation((id: string) =>
    Promise.resolve([...byStatus['OPEN']!.items, ...byStatus['UNDER_MEDIATION']!.items].find((d) => (d as { id: string }).id === id)),
  );
  h.listAdminListings.mockResolvedValue(page([]));
  h.listAudits.mockResolvedValue(page([]));
});
afterEach(() => vi.clearAllMocks());

describe('Farmer Admin Home: dispute figures are real or the dash', () => {
  it('Open disputes counts OPEN, UNDER_MEDIATION and ESCALATED exactly', async () => {
    const tree = await mount();
    expect(new Set(statusesAsked())).toEqual(new Set(['OPEN', 'UNDER_MEDIATION', 'ESCALATED']));
    expect(kpi(tree, 'Open disputes')?.props.value).toBe('2');
  });

  it('any list with more pages, or a failure, makes the count the dash', async () => {
    byStatus['ESCALATED'] = { items: [], hasMore: true };
    let tree = await mount();
    expect(kpi(tree, 'Open disputes')?.props.value).toBe(ADMIN_NO_VALUE);

    h.listAdminDisputes.mockRejectedValue(new Error('down'));
    tree = await mount();
    expect(kpi(tree, 'Open disputes')?.props.value).toBe(ADMIN_NO_VALUE);
    expect(nodeText(buttons(tree, 'Farmer Dispute')[0]!)).toContain(t('homeDashboards.fa.attention.disputeError'));
  });

  it('the dispute card shows the newest open dispute from real data, never "Farmer vs Farmer"', async () => {
    const tree = await mount();
    const card = nodeText(buttons(tree, 'Farmer Dispute')[0]!);
    expect(card).toContain('DSP-d2');
    expect(card).toContain('Ravi');
    expect(card).toContain('Subject d2');
    expect(card).toContain(t('disputesAdmin.status.UNDER_MEDIATION'));
    expect(card).not.toContain('Farmer vs Farmer');
  });

  it('with no open dispute the card says so, and the count is 0', async () => {
    byStatus['OPEN'] = { items: [] };
    byStatus['UNDER_MEDIATION'] = { items: [] };
    const tree = await mount();
    expect(kpi(tree, 'Open disputes')?.props.value).toBe('0');
    expect(nodeText(buttons(tree, 'Farmer Dispute')[0]!)).toContain(t('homeDashboards.fa.attention.disputeEmpty'));
  });
});

describe('Farmer Admin Home: dispute items open the disputes flow', () => {
  it.each(['Open disputes', 'Review Disputes'])('%s opens the disputes list, not the alert', async (label) => {
    const tree = await mount();
    await press(tree, label);
    expect(h.alert).not.toHaveBeenCalled();
    expect(has(tree, 'disputes.back')).toBe(true);
    expect(has(tree, 'disputes.card.d1')).toBe(true);
  });

  it('the dispute card opens that exact dispute', async () => {
    const tree = await mount();
    await press(tree, 'Farmer Dispute');
    expect(h.getAdminDispute).toHaveBeenCalledWith('d2', expect.anything());
    expect(has(tree, 'disputeDetail.back')).toBe(true);
    expect(has(tree, 'disputes.back')).toBe(false);
    expect(allText(tree)).toContain('DSP-d2');
  });

  it('the More menu Disputes row opens the list; back returns to More', async () => {
    const tree = await mount();
    const more = tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'More');
    await call(() => more.props.onPress());
    const handlers = tree.root.findByType(AdminMoreMenuScreen).props.handlers as Record<string, () => void>;
    expect(typeof handlers['disputes']).toBe('function');
    await call(handlers['disputes']!);
    expect(has(tree, 'disputes.back')).toBe(true);
    await pressId(tree, 'disputes.back');
    expect(tree.root.findAllByType(AdminMoreMenuScreen)).toHaveLength(1);
    await call((tree.root.findByType(AdminMoreMenuScreen).props.handlers as Record<string, () => void>)['disputes']!);
    expect(await hardwareBack()).toBe(true);
    expect(tree.root.findAllByType(AdminMoreMenuScreen)).toHaveLength(1);
  });

  it('without dispute.farmer.mediate nothing about disputes shows or is read', async () => {
    signedIn([]);
    const tree = await mount();
    for (const label of ['Open disputes', 'Farmer Dispute', 'Review Disputes']) expect(allText(tree), label).not.toContain(label);
    expect(h.listAdminDisputes).not.toHaveBeenCalled();
  });
});

describe('Farmer Admin Home: back from the disputes flow', () => {
  it.each(['Review Disputes', 'Open disputes', 'Farmer Dispute'])(
    '%s: header back and Android back both return Home; Home then falls through',
    async (label) => {
      const tree = await mount();
      await press(tree, label);
      await pressId(tree, label === 'Farmer Dispute' ? 'disputeDetail.back' : 'disputes.back');
      expect(atHome(tree)).toBe(true);
      await press(tree, label);
      expect(atHome(tree)).toBe(false);
      expect(await hardwareBack()).toBe(true);
      expect(atHome(tree)).toBe(true);
      expect(await hardwareBack()).toBe(false);
    },
  );

  it('deeper screens step back one at a time before Home', async () => {
    const tree = await mount();
    await press(tree, 'Review Disputes');
    await pressId(tree, 'disputes.card.d1');
    await pressId(tree, 'disputeDetail.timeline');
    expect(await hardwareBack()).toBe(true);
    expect(has(tree, 'disputeDetail.back')).toBe(true);
    expect(await hardwareBack()).toBe(true);
    expect(has(tree, 'disputes.back')).toBe(true);
    expect(await hardwareBack()).toBe(true);
    expect(atHome(tree)).toBe(true);
  });
});
