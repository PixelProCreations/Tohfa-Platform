/**
 * Market & Pricing home: the figures that had a live source but were drawn as
 * the dash (owner report 2026-12-11, "this is not wired up yet").
 *
 * 1. Super Admin layout, "Pending Listing Reviews / Awaiting review": read
 *    `kpis.pendingPriceUpdates` (a different KPI, typed `null`, so always the
 *    dash). It now shows the server's count of listings in PENDING_APPROVAL —
 *    the set the Listing Approval Queue lists — from the queue endpoint's own
 *    `summary.pending` (GET /admin/listings, openapi AdminListingQueueSummary),
 *    counted over the whole filter, so one page is enough. Tapping it opens the
 *    queue (onNavigateToListingApproval). No permission, or a failed request,
 *    keeps the dash; never a zero.
 * 2. Farmer Admin layout, "Product Categories": the number of categories the
 *    card's own target (Categories & Grades) lists, from GET /catalog/categories.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type * as HooksModule from '../api/hooks';
import { PRICING_HOME_KPIS_UNAVAILABLE } from '../api/pricingTypes';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  buildThemeForRole: () => ({}),
}));

const hooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useFairPriceHistory: vi.fn(),
  useRetailPriceList: vi.fn(),
  useCreateRetailPrice: vi.fn(),
  usePricingHomeKpis: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => hooks);

const produceHooks = vi.hoisted(() => ({ useCatalogCategories: vi.fn(), useCropMasterList: vi.fn() }));
vi.mock('../api/produceHooks', () => produceHooks);

// The listing queue hook is the real one; only the TanStack wrapper under it
// is stubbed, so the test pins which request the card makes and with what.
const queryHooks = vi.hoisted(() => ({ useCursorList: vi.fn() }));
vi.mock('../api/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof HooksModule>()),
  useCursorList: queryHooks.useCursorList,
}));

import { MarketPricingHomeScreen } from '../screens/pricing/home/MarketPricingHomeScreen';
import { pendingListingCount, type AdminListingPage } from '../api/listings';
import { makeCan } from '../permissions/can';
import { en } from '../i18n';
import { cursorList, mount } from './pricingCeiling_renderHelpers';

const SA_PRICING = ['pricing.fair_price.view', 'pricing.retail_price.view', 'pricing.fair_price.set', 'pricing.fair_price.bulk_update'];
const QUEUE_VIEW = 'listing.queue.view_pending';

function queuePage(pending: number): AdminListingPage {
  return {
    items: [],
    page: { nextCursor: 'next', hasMore: true },
    summary: { total: pending, pending, counterOffered: 0, approved: 0, rejected: 0, expired: 0 },
  };
}

function queueResult(over: { firstPage?: AdminListingPage | undefined; error?: unknown; isLoading?: boolean } = {}) {
  return { ...cursorList(), firstPage: over.firstPage, error: over.error ?? null, isLoading: over.isLoading ?? false };
}

type Tree = Awaited<ReturnType<typeof mount>>;

/** The shared OverviewDashboardCard instance with this title. */
function card(tree: Tree, title: string) {
  const found = tree.root.findAll((n) => typeof n.type === 'function' && 'value' in n.props && n.props.title === title);
  expect(found, `no KPI card titled ${title}`).toHaveLength(1);
  return found[0]!;
}

function mountSuperAdmin(codes: string[], onListing: () => void = () => undefined) {
  return mount(
    <MarketPricingHomeScreen
      onBack={() => undefined}
      can={makeCan(codes)}
      onSetFairPriceCeiling={() => undefined}
      onBulkUpdateCeilings={() => undefined}
      onNavigateToListingApproval={onListing}
    />,
  );
}

/** What the card asked the queue for: [query key, enabled]. */
function queueCalls(): Array<{ key: unknown[]; enabled: boolean }> {
  return queryHooks.useCursorList.mock.calls.map((c) => ({
    key: c[0] as unknown[],
    enabled: (c[3] as { enabled?: boolean } | undefined)?.enabled === true,
  }));
}

beforeEach(() => {
  for (const h of Object.values(hooks)) h.mockReset();
  hooks.useFairPriceList.mockReturnValue(cursorList());
  hooks.useFairPriceHistory.mockReturnValue(cursorList());
  hooks.useRetailPriceList.mockReturnValue(cursorList());
  hooks.usePricingHomeKpis.mockReturnValue({ kpis: PRICING_HOME_KPIS_UNAVAILABLE, fairRows: [], isLoading: false, error: null });
  produceHooks.useCatalogCategories.mockReset();
  produceHooks.useCatalogCategories.mockReturnValue({ data: undefined, isLoading: true, error: null, refetch: vi.fn() });
  produceHooks.useCropMasterList.mockReset();
  produceHooks.useCropMasterList.mockReturnValue({ data: undefined, isLoading: false, error: null, refetch: vi.fn() });
  queryHooks.useCursorList.mockReset();
  queryHooks.useCursorList.mockReturnValue(queueResult());
});

describe('pendingListingCount (pure)', () => {
  it("reads the server's whole-filter count, not the rows on the page", () => {
    expect(pendingListingCount(queuePage(42), null)).toBe(42);
    expect(pendingListingCount(queuePage(0), null)).toBe(0);
  });

  it('is null (the dash) with no page, no summary, a failed request, or a malformed count', () => {
    expect(pendingListingCount(undefined, null)).toBeNull();
    expect(pendingListingCount({ items: [], page: { nextCursor: null, hasMore: false } }, null)).toBeNull();
    expect(pendingListingCount(queuePage(5), new Error('500'))).toBeNull();
    expect(pendingListingCount(queuePage(-1), null)).toBeNull();
    expect(pendingListingCount(queuePage(2.5), null)).toBeNull();
  });
});

describe('Super Admin layout: Pending Listing Reviews card', () => {
  const title = () => en['pricingCeiling.sa.kpiPendingReviews'];

  it('shows the count of listings awaiting approval from the approval queue endpoint', async () => {
    queryHooks.useCursorList.mockReturnValue(queueResult({ firstPage: queuePage(7) }));
    const tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW]);
    expect(card(tree, title()).props.value).toBe('7');
    expect(card(tree, title()).props.subtitle).toBe(en['pricingCeiling.sa.subPendingReviews']);
    const calls = queueCalls();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.enabled)).toBe(true);
    // The same query the Listing Approval Queue runs (PENDING_APPROVAL).
    expect(JSON.stringify(calls[0]!.key)).toContain('PENDING_APPROVAL');
  });

  it('a zero from the server is a real zero, not the dash', async () => {
    queryHooks.useCursorList.mockReturnValue(queueResult({ firstPage: queuePage(0) }));
    const tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW]);
    expect(card(tree, title()).props.value).toBe('0');
  });

  it('stays the dash while loading and when the request failed', async () => {
    queryHooks.useCursorList.mockReturnValue(queueResult({ isLoading: true }));
    let tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW]);
    expect(card(tree, title()).props.value).toBe('—');
    queryHooks.useCursorList.mockReturnValue(queueResult({ firstPage: queuePage(3), error: new Error('503') }));
    tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW]);
    expect(card(tree, title()).props.value).toBe('—');
  });

  it('without listing.queue.view_pending nothing is requested and the card is the dash', async () => {
    queryHooks.useCursorList.mockReturnValue(queueResult({ firstPage: queuePage(9) }));
    const tree = await mountSuperAdmin(SA_PRICING);
    expect(card(tree, title()).props.value).toBe('—');
    expect(queueCalls().every((c) => !c.enabled)).toBe(true);
  });

  it('tapping the card opens the Listing Approval Queue', async () => {
    queryHooks.useCursorList.mockReturnValue(queueResult({ firstPage: queuePage(4) }));
    const onListing = vi.fn();
    const tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW], onListing);
    (card(tree, title()).props.onPress as () => void)();
    expect(onListing).toHaveBeenCalledTimes(1);
  });

  it('the other three cards still read their own KPI', async () => {
    hooks.usePricingHomeKpis.mockReturnValue({
      kpis: { ...PRICING_HOME_KPIS_UNAVAILABLE, activeFairPrices: 11, retailPriceRecords: 6, recentChanges7d: 2 },
      fairRows: [],
      isLoading: false,
      error: null,
    });
    const tree = await mountSuperAdmin([...SA_PRICING, QUEUE_VIEW]);
    expect(card(tree, en['pricingCeiling.sa.kpiActiveCeilings']).props.value).toBe('11');
    expect(card(tree, en['pricingCeiling.sa.kpiRetailPrices']).props.value).toBe('6');
    expect(card(tree, en['pricingCeiling.sa.kpiRecentChanges']).props.value).toBe('2');
  });
});

describe('Farmer Admin layout: Product Categories card', () => {
  const FA = ['farmer.farm.view', 'pricing.fair_price.view', 'pricing.retail_price.view'];
  const title = () => en['pricingCeiling.fa.kpiProductCategories'];
  const categories = {
    items: [
      { id: 'c1', name: 'Vegetables', slug: 'vegetables' },
      { id: 'c2', name: 'Fruits', slug: 'fruits' },
      { id: 'c3', name: 'Spices', slug: 'spices' },
    ],
  };

  it('shows how many categories the Categories & Grades screen lists (GET /catalog/categories)', async () => {
    produceHooks.useCatalogCategories.mockReturnValue({ data: categories, isLoading: false, error: null, refetch: vi.fn() });
    const tree = await mount(<MarketPricingHomeScreen onBack={() => undefined} can={makeCan(FA)} />);
    expect(card(tree, title()).props.value).toBe('3');
    expect(produceHooks.useCatalogCategories.mock.calls.every((c) => (c[0] as { enabled?: boolean }).enabled === true)).toBe(true);
  });

  it('stays the dash while loading and when the request failed', async () => {
    let tree = await mount(<MarketPricingHomeScreen onBack={() => undefined} can={makeCan(FA)} />);
    expect(card(tree, title()).props.value).toBe('—');
    produceHooks.useCatalogCategories.mockReturnValue({ data: categories, isLoading: false, error: new Error('500'), refetch: vi.fn() });
    tree = await mount(<MarketPricingHomeScreen onBack={() => undefined} can={makeCan(FA)} />);
    expect(card(tree, title()).props.value).toBe('—');
  });

  it('without pricing.fair_price.view (the Categories screen code) nothing is requested and the card is the dash', async () => {
    produceHooks.useCatalogCategories.mockReturnValue({ data: categories, isLoading: false, error: null, refetch: vi.fn() });
    const tree = await mount(<MarketPricingHomeScreen onBack={() => undefined} can={makeCan(['farmer.farm.view'])} />);
    expect(card(tree, title()).props.value).toBe('—');
    expect(produceHooks.useCatalogCategories.mock.calls.every((c) => (c[0] as { enabled?: boolean }).enabled === false)).toBe(true);
  });
});
