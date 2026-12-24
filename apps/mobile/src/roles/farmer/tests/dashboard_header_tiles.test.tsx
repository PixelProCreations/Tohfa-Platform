/**
 * Farmer home header cards (design 2026-12-23): "Upcoming Harvest", "Earned This Month" (BR-354)
 * and "Wallet Balance". They replaced "Next harvest" / "Today's max price" / "Wallet". The BR-07
 * "Today's max price" (fair-price ceiling of the next-harvest crop) moved out of the header into a
 * small row under the weather card, so the dashboard still shows it.
 *
 *  - Upcoming Harvest: the GROWING crop with the nearest expected harvest date
 *    (IST calendar days, same maths as the Active Crops cards), its countdown chip, and
 *    the crop's picture; tap opens it.
 *  - Earned This Month: GET /farmers/me/earnings (BR-354) -- this month's PAID payouts,
 *    the change against last month (hidden when the server sends null); tap opens the Wallet.
 *  - Wallet Balance: GET /wallets/me balance; tap opens the Wallet tab.
 *
 * Money stays a string end to end (parseMoney -> integer paise -> Money, the app's
 * formatMoneyAmount for display) -- CLAUDE.md §2.2. Plain Node + react-test-renderer,
 * mocked the same way dashboard_crop_card_picture.test.tsx does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { authPalette } from '../theme';
import renderer, { act } from 'react-test-renderer';
import type * as FarmerApi from '../api/farmer';

vi.mock('react-native', () => ({
  // Dev's farmer market card (useMarketStatus) listens to AppState; the mock must provide it.
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  FlatList: 'FlatList',
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Skeleton: 'Skeleton',
  Icon: 'Icon',
}));

vi.mock('../api/learning', () => ({
  listGroups: vi.fn().mockResolvedValue({ items: [] }),
  listArticles: vi.fn().mockResolvedValue({ items: [] }),
  listVideos: vi.fn().mockResolvedValue({ items: [] }),
  listTrainings: vi.fn().mockResolvedValue({ items: [] }),
}));

const farmerApi = vi.hoisted(() => ({ getMyFarmRating: vi.fn() }));
vi.mock('../api/farmer', async (importOriginal) => {
  const actual = await importOriginal<typeof FarmerApi>();
  return {
    ...actual,
    evalMarketBlock: () => ({ isBlocked: false, reason: null, titleKey: null, messageKey: null }),
    getMyFarmerProfile: vi.fn().mockResolvedValue({
      id: 'f1',
      tohfaFarmerId: 'F-1',
      fullName: 'Kumar',
      mobile: '9999999999',
      aadhaarLast4: '1234',
      kycStatus: 'VERIFIED',
      subscriptionTier: 'PAID',
      isMarketBlocked: false,
    }),
    getMyFarmRating: farmerApi.getMyFarmRating,
    getSystemConfig: vi.fn().mockResolvedValue({ certExpiryWarningDays: 30 }),
    listAllMyCertifications: vi.fn().mockResolvedValue([]),
  };
});
vi.mock('../api/weather', () => ({ getFarmWeather: vi.fn().mockResolvedValue(null) }));

const listingsApi = vi.hoisted(() => ({ getFairPriceCeilings: vi.fn() }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyListings: vi.fn().mockResolvedValue({ items: [] }),
  getFairPriceCeilings: listingsApi.getFairPriceCeilings,
}));

const walletApi = vi.hoisted(() => ({ getMyWallet: vi.fn() }));
vi.mock('../api/wallet', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyWallet: walletApi.getMyWallet,
}));

// The earnings hook calls the shared client directly, so the client's GET is what the test drives.
const client = vi.hoisted(() => ({ earnings: vi.fn() }));
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<{ api: Record<string, unknown> }>();
  return {
    ...actual,
    api: {
      ...actual.api,
      get: (path: string) =>
        path === '/farmers/me/earnings' ? client.earnings() : Promise.reject(new Error('not mocked: ' + path)),
    },
  };
});

vi.mock('../api/notifications', () => ({ listNotifications: vi.fn().mockResolvedValue({ unreadCount: 0 }) }));
const auditsApi = vi.hoisted(() => ({ listMyAudits: vi.fn() }));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listMyAudits: auditsApi.listMyAudits,
}));

const cropsApi = vi.hoisted(() => ({ listAllActiveFarmCrops: vi.fn() }));
vi.mock('../api/crops', () => cropsApi);

vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({
  toActiveCropData: (crop: { id: string }, plot: { id: string }) => ({ cropId: crop.id, plotId: plot.id }),
}));

import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import { earningsView, headerAmount, selectNextHarvest, selectTileCeiling, walletBalance } from '../screens/dashboard/dashboardWidgets';
import type { FarmerEarningsSummary } from '../api/earnings';
import type { Money } from '@tohfa/shared-types';
import type { FarmCropResponse, PlotFarmCrop } from '../api/crops';
import type { FairPriceCeiling, Grade } from '../api/listings';
import type { Wallet } from '../api/wallet';
import { en } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 2026-10-05 11:30 IST
const NOW = new Date('2026-10-05T06:00:00.000Z');
const PLOT = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-1',
    plotId: 'plot-1',
    cropMasterId: 'cm-cabbage',
    cropName: 'Cabbage',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    status: 'GROWING',
    plantedOn: '2026-08-01',
    expectedHarvestOn: '2026-10-19',
    actualHarvestOn: null,
    expectedYieldKg: null,
    actualYieldKg: null,
    seedVariety: null,
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function entry(overrides: Partial<FarmCropResponse> = {}): PlotFarmCrop {
  return { crop: farmCrop(overrides), plot: PLOT };
}

function wallet(balance: string): Wallet {
  return { id: 'w1', ownerType: 'FARMER', balance, currency: 'INR', status: 'ACTIVE', updatedAt: '2026-10-05T00:00:00Z' };
}

function ceiling(grade: Grade, ceilingPrice: string, cropId = 'cm-cabbage'): FairPriceCeiling {
  return { id: `fp-${grade}`, cropId, grade, ceilingPrice, effectiveFrom: '2026-10-01' };
}

function earnings(thisMonth: string, percentChange: number | null, lastMonth = '0.00'): FarmerEarningsSummary {
  return { month: '2026-10', thisMonth, lastMonth, percentChange, currency: 'INR' };
}

const page = (items: FairPriceCeiling[]) => ({ items, page: { nextCursor: null, hasMore: false } });

type Props = React.ComponentProps<typeof DashboardScreen>;

async function renderHome(crops: PlotFarmCrop[], props: Props = {}): Promise<renderer.ReactTestRenderer> {
  cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [PLOT], items: crops, complete: true });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DashboardScreen {...props} />);
  });
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return tree;
}

/** A header tile: the only TouchableOpacity whose accessibilityLabel starts with "<label>: ". */
function tileOf(tree: renderer.ReactTestRenderer, label: string) {
  const tiles = tree.root.findAll(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      typeof n.props.accessibilityLabel === 'string' &&
      (n.props.accessibilityLabel as string).startsWith(`${label}: `),
  );
  expect(tiles, label).toHaveLength(1);
  return tiles[0]!;
}

const HARVEST = 'Upcoming Harvest';
const EARNED = 'Earned This Month';
const WALLET = 'Wallet Balance';
const TILE_KEY: Record<string, string> = { [HARVEST]: 'harvest', [EARNED]: 'earned', [WALLET]: 'wallet' };

function textOf(node: renderer.ReactTestInstance): string {
  return ([] as unknown[]).concat(node.props.children).join('');
}

/** The tile's Text carrying testID farmer-dashboard-tile-<key>-<part>, or null when not rendered. */
function partOf(tree: renderer.ReactTestRenderer, label: string, part: 'label' | 'value' | 'meta' | 'caption') {
  const id = `farmer-dashboard-tile-${TILE_KEY[label]}-${part}`;
  const found = tileOf(tree, label).findAll((n) => (n.type as unknown) === 'Text' && n.props.testID === id);
  expect(found.length, id).toBeLessThanOrEqual(1);
  return found[0] ?? null;
}

/** The tile's big value line. */
function valueOf(tree: renderer.ReactTestRenderer, label: string): string {
  const node = partOf(tree, label, 'value');
  expect(node, `${label} value`).not.toBeNull();
  return textOf(node!);
}

/** The tile's chip text under the value (the harvest countdown, the earnings change); null when none. */
function metaOf(tree: renderer.ReactTestRenderer, label: string): string | null {
  const node = partOf(tree, label, 'meta');
  return node === null ? null : textOf(node);
}

/** The small caption under the chip ("vs last month"); null when none. */
function captionOf(tree: renderer.ReactTestRenderer, label: string): string | null {
  const node = partOf(tree, label, 'caption');
  return node === null ? null : textOf(node);
}

/** The icon names drawn inside a tile's chip (the calendar, the up/down arrow). */
function chipIconsOf(tree: renderer.ReactTestRenderer, label: string): string[] {
  const chips = tileOf(tree, label).findAll((n) => n.props.testID === `farmer-dashboard-tile-${TILE_KEY[label]}-chip`);
  if (chips.length === 0) return [];
  return chips[0]!.findAll((n) => (n.type as unknown) === 'Icon').map((n) => String(n.props.name));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  listingsApi.getFairPriceCeilings.mockResolvedValue(page([]));
  walletApi.getMyWallet.mockResolvedValue(wallet('0.00'));
  client.earnings.mockResolvedValue(earnings('0.00', null));
  auditsApi.listMyAudits.mockResolvedValue({ items: [] });
  farmerApi.getMyFarmRating.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('Dashboard header: selectNextHarvest()', () => {
  it('picks the GROWING crop with the nearest expected harvest, ignoring PLANNED and undated crops', () => {
    const result = {
      plots: [PLOT],
      complete: true,
      items: [
        entry({ id: 'late', cropName: 'Carrot', expectedHarvestOn: '2026-12-01' }),
        entry({ id: 'planned', cropName: 'Beans', status: 'PLANNED', expectedHarvestOn: '2026-10-06' }),
        entry({ id: 'undated', cropName: 'Leek', expectedHarvestOn: null }),
        entry({ id: 'soon', cropName: 'Cabbage', expectedHarvestOn: '2026-10-19' }),
      ],
    };
    const next = selectNextHarvest(result, NOW);
    expect(next?.entry.crop.id).toBe('soon');
    expect(next?.daysToHarvest).toBe(14);
  });

  it('an overdue crop is the nearest (negative days); none with a date -> null', () => {
    const overdue = selectNextHarvest(
      {
        plots: [PLOT],
        complete: true,
        items: [entry({ id: 'later', expectedHarvestOn: '2026-10-10' }), entry({ id: 'late', expectedHarvestOn: '2026-10-03' })],
      },
      NOW,
    );
    expect(overdue?.entry.crop.id).toBe('late');
    expect(overdue?.daysToHarvest).toBe(-2);
    expect(selectNextHarvest({ plots: [PLOT], complete: true, items: [] }, NOW)).toBeNull();
    expect(
      selectNextHarvest({ plots: [PLOT], complete: true, items: [entry({ expectedHarvestOn: null })] }, NOW),
    ).toBeNull();
  });
});

describe('Dashboard: selectTileCeiling()', () => {
  it('BR-07: shows the highest sellable grade ceiling for the crop, as canonical Money (no float maths)', () => {
    expect(
      selectTileCeiling([ceiling('GRADE_2', '38.00'), ceiling('GRADE_1', '42.5'), ceiling('REJECT', '99.00')], 'cm-cabbage'),
    ).toBe('42.50');
    // No GRADE_1 row: the next sellable grade; REJECT never counts.
    expect(selectTileCeiling([ceiling('REJECT', '99.00'), ceiling('GRADE_3', '30.10')], 'cm-cabbage')).toBe('30.10');
    // Another crop's row, a malformed price, or nothing -> no ceiling.
    expect(selectTileCeiling([ceiling('GRADE_1', '42.00', 'cm-other')], 'cm-cabbage')).toBeNull();
    expect(selectTileCeiling([ceiling('GRADE_1', '42.abc')], 'cm-cabbage')).toBeNull();
    expect(selectTileCeiling([], 'cm-cabbage')).toBeNull();
  });
});

describe('Dashboard header: earningsView() / headerAmount() / walletBalance()', () => {
  it('BR-354: earningsView keeps the amount as Money and the server change as a direction + one-decimal percent', () => {
    expect(earningsView(earnings('24560', 12.5))).toEqual({ amount: '24560.00', change: { direction: 'up', percent: '12.5' } });
    expect(earningsView(earnings('10.00', -3))).toEqual({ amount: '10.00', change: { direction: 'down', percent: '3.0' } });
    expect(earningsView(earnings('10.00', 0))).toEqual({ amount: '10.00', change: { direction: 'flat', percent: '0.0' } });
    // BR-354d: null from the server (no paid payouts last month) -> no change at all, never a made-up 0%.
    expect(earningsView(earnings('10.00', null))).toEqual({ amount: '10.00', change: null });
    // Malformed amount or nothing loaded -> null (the card shows the dash).
    expect(earningsView(earnings('12,50', 1))).toBeNull();
    expect(earningsView(null)).toBeNull();
  });

  it('headerAmount: whole rupees when there are no paise, the paise when there are, exact from the Money string', () => {
    expect(headerAmount('24560.00' as Money)).toBe('₹ 24,560');
    expect(headerAmount('8210.00' as Money)).toBe('₹ 8,210');
    expect(headerAmount('0.30' as Money)).toBe('₹ 0.30');
    expect(headerAmount('1234567.89' as Money)).toBe('₹ 12,34,567.89');
    expect(headerAmount('0.00' as Money)).toBe('₹ 0');
  });

  it('walletBalance() keeps the balance as Money, null when malformed or missing', () => {
    expect(walletBalance(wallet('1250'))).toBe('1250.00');
    expect(walletBalance(wallet('0.1'))).toBe('0.10');
    expect(walletBalance(wallet('12,50'))).toBeNull();
    expect(walletBalance(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Rendered tiles
// ---------------------------------------------------------------------------

describe('Dashboard header: the old tiles are gone', () => {
  it('renders exactly the three design cards; no Cert / Audit / Rating / max-price tile and none of their fetches', async () => {
    const tree = await renderHome([entry()]);
    tileOf(tree, HARVEST);
    tileOf(tree, EARNED);
    tileOf(tree, WALLET);
    const row = tree.root.find((n) => n.props.testID === 'farmer-dashboard-header-cards');
    expect(row.findAll((n) => (n.type as unknown) === 'TouchableOpacity').map((n) => n.props.testID)).toEqual([
      'farmer-dashboard-tile-harvest',
      'farmer-dashboard-tile-earned',
      'farmer-dashboard-tile-wallet',
    ]);
    const labels = row
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .map((n) => String(n.props.accessibilityLabel ?? ''));
    for (const old of ['Cert', 'Audit', 'Rating', "Today's max price", 'Next harvest', 'Wallet']) {
      expect(labels.some((l) => l === old || l.startsWith(`${old}: `)), old).toBe(false);
    }
    expect(auditsApi.listMyAudits).not.toHaveBeenCalled();
    expect(farmerApi.getMyFarmRating).not.toHaveBeenCalled();
  });
});

describe('Dashboard header: Next harvest tile', () => {
  it('shows the nearest GROWING crop and its days left', async () => {
    const tree = await renderHome([
      entry({ id: 'late', cropName: 'Carrot', expectedHarvestOn: '2026-12-01' }),
      entry({ id: 'soon', cropName: 'Cabbage', expectedHarvestOn: '2026-10-19' }),
    ]);
    // The crop is the big value; the countdown is the chip under it (design: "Tomato" + "in 12 Days").
    expect(valueOf(tree, HARVEST)).toBe('Cabbage');
    expect(metaOf(tree, HARVEST)).toBe('in 14 Days');
    expect(chipIconsOf(tree, HARVEST)).toEqual(['calendar_today']);
    expect(tileOf(tree, HARVEST).props.accessibilityLabel).toBe('Upcoming Harvest: Cabbage · 14 days');
    expect(tileOf(tree, HARVEST).props.accessibilityRole).toBe('button');
  });

  it('shows "Today" when due today, "Tomorrow" when due tomorrow, "Overdue Nd" when past', async () => {
    const today = await renderHome([entry({ expectedHarvestOn: '2026-10-05' })]);
    expect(valueOf(today, HARVEST)).toBe('Cabbage');
    expect(metaOf(today, HARVEST)).toBe('Today');
    expect(tileOf(today, HARVEST).props.accessibilityLabel).toBe('Upcoming Harvest: Cabbage · Today');
    const tomorrow = await renderHome([entry({ expectedHarvestOn: '2026-10-06' })]);
    expect(metaOf(tomorrow, HARVEST)).toBe('Tomorrow');
    expect(tileOf(tomorrow, HARVEST).props.accessibilityLabel).toBe('Upcoming Harvest: Cabbage · Tomorrow');
    const overdue = await renderHome([entry({ expectedHarvestOn: '2026-10-03' })]);
    expect(metaOf(overdue, HARVEST)).toBe('Overdue 2d');
    expect(tileOf(overdue, HARVEST).props.accessibilityLabel).toBe('Upcoming Harvest: Cabbage · Overdue 2d');
  });

  it('shows "—" when no GROWING crop has an expected harvest date', async () => {
    const tree = await renderHome([entry({ expectedHarvestOn: null }), entry({ id: 'p', status: 'PLANNED' })]);
    expect(valueOf(tree, HARVEST)).toBe('—');
    expect(metaOf(tree, HARVEST)).toBeNull();
  });

  it('the harvest card carries no crop picture, whether or not the crop has one (design 2026-12-23)', async () => {
    const withUrl = await renderHome([entry({ cropName: 'Tomato', cropImageUrl: 'https://example.test/tomato.png' })]);
    expect(tileOf(withUrl, HARVEST).findAll((n) => (n.type as unknown) === 'Image')).toHaveLength(0);
    expect(tileOf(withUrl, HARVEST).findAll((n) => n.props.testID === 'farmer-dashboard-tile-harvest-picture')).toHaveLength(0);
  });

  it('tap opens that crop (same payload as the Active Crops card); without a detail handler, the Active Crops list', async () => {
    const onNavigateToCropDetail = vi.fn();
    const onNavigateToActiveCrops = vi.fn();
    const tree = await renderHome([entry({ id: 'crop-9' })], { onNavigateToCropDetail, onNavigateToActiveCrops });
    act(() => tileOf(tree, HARVEST).props.onPress());
    expect(onNavigateToCropDetail).toHaveBeenCalledWith({ cropId: 'crop-9', plotId: 'plot-1' });
    expect(onNavigateToActiveCrops).not.toHaveBeenCalled();

    const listOnly = vi.fn();
    const tree2 = await renderHome([entry()], { onNavigateToActiveCrops: listOnly });
    act(() => tileOf(tree2, HARVEST).props.onPress());
    expect(listOnly).toHaveBeenCalledTimes(1);
  });
});

describe("Dashboard: Today's max price row (BR-07, moved out of the header)", () => {
  const maxRow = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === 'farmer-dashboard-max-price');
  const header = (tree: renderer.ReactTestRenderer) => tree.root.find((n) => n.props.testID === 'farmer-dashboard-header-cards');

  it('BR-07: shows the fair-price ceiling per kg for the next-harvest crop, fetched once by its crop master id, outside the header cards', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([ceiling('GRADE_2', '38.00'), ceiling('GRADE_1', '42.50')]));
    const tree = await renderHome([entry({ cropMasterId: 'cm-cabbage' })]);
    const rows = maxRow(tree);
    expect(rows).toHaveLength(1);
    const value = rows[0]!.find((n) => n.props.testID === 'farmer-dashboard-max-price-value');
    expect(textOf(value)).toBe('₹42.50/kg');
    expect(rows[0]!.props.accessibilityLabel).toBe("Today's max price: Cabbage ₹42.50/kg");
    expect(header(tree).findAll((n) => n.props.testID === 'farmer-dashboard-max-price')).toHaveLength(0);
    expect(listingsApi.getFairPriceCeilings).toHaveBeenCalledTimes(1);
    expect(listingsApi.getFairPriceCeilings.mock.calls[0]![0]).toBe('cm-cabbage');
  });

  it('BR-07: formats the ceiling string exactly, never through a float ("1250" -> "₹1,250.00/kg")', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([ceiling('GRADE_1', '1250')]));
    const tree = await renderHome([entry()]);
    expect(textOf(maxRow(tree)[0]!.find((n) => n.props.testID === 'farmer-dashboard-max-price-value'))).toBe('₹1,250.00/kg');
  });

  it('BR-07: no row when the crop has no ceiling in effect, the lookup fails, or there is no next-harvest crop', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([]));
    expect(maxRow(await renderHome([entry()]))).toHaveLength(0);
    listingsApi.getFairPriceCeilings.mockRejectedValue(new Error('network'));
    expect(maxRow(await renderHome([entry()]))).toHaveLength(0);
    listingsApi.getFairPriceCeilings.mockClear();
    expect(maxRow(await renderHome([]))).toHaveLength(0);
    expect(listingsApi.getFairPriceCeilings).not.toHaveBeenCalled();
  });

  it('tap opens Create listing', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([ceiling('GRADE_1', '42.50')]));
    const onNavigateToCreateListing = vi.fn();
    const tree = await renderHome([entry()], { onNavigateToCreateListing });
    act(() => maxRow(tree)[0]!.props.onPress());
    expect(onNavigateToCreateListing).toHaveBeenCalledTimes(1);
  });
});

describe('Dashboard header: Earned This Month card (BR-354)', () => {
  it('BR-354: shows this month\'s paid payouts as whole rupees, the change chip with an up arrow, and "vs last month"', async () => {
    client.earnings.mockResolvedValue(earnings('24560.00', 12.5, '21831.11'));
    const tree = await renderHome([]);
    expect(valueOf(tree, EARNED)).toBe('₹ 24,560');
    expect(metaOf(tree, EARNED)).toBe('+12.5%');
    expect(chipIconsOf(tree, EARNED)).toEqual(['arrow_upward']);
    expect(captionOf(tree, EARNED)).toBe('vs last month');
    expect(tileOf(tree, EARNED).props.accessibilityLabel).toBe('Earned This Month: ₹ 24,560, +12.5% vs last month');
  });

  it('BR-354: a drop shows a down arrow, "−3.0%", in the danger tone', async () => {
    client.earnings.mockResolvedValue(earnings('9700.00', -3, '10000.00'));
    const tree = await renderHome([]);
    expect(metaOf(tree, EARNED)).toBe('−3.0%');
    expect(chipIconsOf(tree, EARNED)).toEqual(['arrow_downward']);
    const chipText = partOf(tree, EARNED, 'meta')!;
    const color = (Object.assign({}, ...([] as unknown[]).concat(chipText.props.style).filter(Boolean)) as Record<string, unknown>).color;
    // Not the positive dark green of a rise.
    expect(color).toBeDefined();
    expect(color).not.toBe(authPalette.deepGreen);
  });

  it('BR-354d: no paid payouts last month (percentChange null) -> shows fallback 0.0% pill and "vs last month"', async () => {
    client.earnings.mockResolvedValue(earnings('500.00', null));
    const tree = await renderHome([]);
    expect(valueOf(tree, EARNED)).toBe('₹ 500');
    expect(metaOf(tree, EARNED)).toBe('0.0%');
    expect(captionOf(tree, EARNED)).toBe('vs last month');
    expect(tileOf(tree, EARNED).props.accessibilityLabel).toBe('Earned This Month: ₹ 500, 0.0% vs last month');
  });

  it('BR-354c: the amount is exact from the Money string, paise kept when there are any', async () => {
    client.earnings.mockResolvedValue(earnings('0.30', null));
    expect(valueOf(await renderHome([]), EARNED)).toBe('₹ 0.30');
    client.earnings.mockResolvedValue(earnings('1234567.89', 1));
    expect(valueOf(await renderHome([]), EARNED)).toBe('₹ 12,34,567.89');
  });

  it('BR-354: a failed or malformed load shows "—" and no chip -- never a guessed figure', async () => {
    client.earnings.mockRejectedValue(new Error('network'));
    const failed = await renderHome([]);
    expect(valueOf(failed, EARNED)).toBe('—');
    expect(metaOf(failed, EARNED)).toBeNull();
    expect(captionOf(failed, EARNED)).toBeNull();
    client.earnings.mockResolvedValue(earnings('12,50', 4));
    const bad = await renderHome([]);
    expect(valueOf(bad, EARNED)).toBe('—');
    expect(metaOf(bad, EARNED)).toBeNull();
  });

  it('tap opens the Wallet', async () => {
    const onNavigateToWallet = vi.fn();
    const tree = await renderHome([], { onNavigateToWallet });
    act(() => tileOf(tree, EARNED).props.onPress());
    expect(onNavigateToWallet).toHaveBeenCalledTimes(1);
  });
});

describe('Dashboard header: Wallet tile', () => {
  it('shows the balance formatted from the Money string and a status pill (Available / Frozen)', async () => {
    walletApi.getMyWallet.mockResolvedValue(wallet('1250.00'));
    const tree = await renderHome([]);
    expect(valueOf(tree, WALLET)).toBe('₹ 1,250');
    expect(metaOf(tree, WALLET)).toBe('Available');
    expect(chipIconsOf(tree, WALLET)).toEqual(['verified']);
    expect(tileOf(tree, WALLET).props.accessibilityLabel).toBe('Wallet Balance: ₹ 1,250');

    walletApi.getMyWallet.mockResolvedValue({ ...wallet('1234567.89'), status: 'FROZEN' });
    const frozen = await renderHome([]);
    expect(valueOf(frozen, WALLET)).toBe('₹ 12,34,567.89');
    expect(metaOf(frozen, WALLET)).toBe('Frozen');
    expect(chipIconsOf(frozen, WALLET)).toEqual(['block']);
  });

  it('shows "—" when the wallet fails to load', async () => {
    walletApi.getMyWallet.mockRejectedValue(new Error('network'));
    expect(valueOf(await renderHome([]), WALLET)).toBe('—');
  });

  it('tap opens the Wallet', async () => {
    const onNavigateToWallet = vi.fn();
    const tree = await renderHome([], { onNavigateToWallet });
    act(() => tileOf(tree, WALLET).props.onPress());
    expect(onNavigateToWallet).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Card row layout (user report 2026-12-23: the three header cards were uneven
// -- centred stacks of different heights, values at different heights, a
// value wrapping to two lines). These pin the structure that keeps them even.
// ---------------------------------------------------------------------------

describe('Dashboard header: card row layout', () => {
  const flat = (style: unknown): Record<string, unknown> =>
    Object.assign({}, ...([] as unknown[]).concat(style).flat(Infinity).filter(Boolean)) as Record<string, unknown>;

  it('the three cards share one structure: flex cards 5:4:4 (the harvest card is wider), a 44dp+ tap target, label then a one-line value', async () => {
    client.earnings.mockResolvedValue(earnings('24560.00', 12.5, '21831.11'));
    walletApi.getMyWallet.mockResolvedValue(wallet('8210.00'));
    const tree = await renderHome([entry()]);
    const row = tree.root.find((n) => n.props.testID === 'farmer-dashboard-header-cards');
    const rowStyle = flat(row.props.style);
    expect(rowStyle.flexDirection).toBe('row');
    expect(rowStyle.alignItems).toBe('stretch');
    expect(typeof rowStyle.gap).toBe('number');

    for (const label of [HARVEST, EARNED, WALLET]) {
      const tile = tileOf(tree, label);
      expect(tile.props.testID).toBe(`farmer-dashboard-tile-${TILE_KEY[label]}`);
      const style = flat(tile.props.style);
      // flexBasis 0: the split is exactly the flex ratio whatever the text inside (design: harvest wider).
      expect(style.flex, label).toBe(label === HARVEST ? 5 : 4);
      expect(style.flexBasis, label).toBe(0);
      expect(style.minHeight as number, label).toBeGreaterThanOrEqual(44);
      expect(textOf(partOf(tree, label, 'label')!)).toBe(label);
      const value = partOf(tree, label, 'value')!;
      expect(value.props.numberOfLines, label).toBe(1);
      expect(value.props.adjustsFontSizeToFit, label).toBe(true);
      // The two amounts share one style; the crop name is the same weight a step smaller (design).
      if (label !== HARVEST) expect(flat(value.props.style), label).toEqual(flat(partOf(tree, WALLET, 'value')!.props.style));
      expect(flat(value.props.style).fontWeight, label).toBe(flat(partOf(tree, WALLET, 'value')!.props.style).fontWeight);
    }
  });

  it('a long amount stays one line that shrinks to fit, instead of wrapping or clipping', async () => {
    walletApi.getMyWallet.mockResolvedValue(wallet('123456789.99'));
    const tree = await renderHome([]);
    const value = partOf(tree, WALLET, 'value')!;
    expect(textOf(value)).toBe('₹ 12,34,56,789.99');
    expect(value.props.numberOfLines).toBe(1);
    expect(value.props.adjustsFontSizeToFit).toBe(true);
    expect(value.props.minimumFontScale).toBeGreaterThan(0);
    expect(value.props.minimumFontScale).toBeLessThan(1);
  });

  it('nothing loaded: every card shows "—" and no chip or caption', async () => {
    walletApi.getMyWallet.mockRejectedValue(new Error('network'));
    client.earnings.mockRejectedValue(new Error('network'));
    const tree = await renderHome([]);
    for (const label of [HARVEST, EARNED, WALLET]) {
      expect(valueOf(tree, label), label).toBe('—');
      expect(metaOf(tree, label), label).toBeNull();
      expect(captionOf(tree, label), label).toBeNull();
    }
  });

  it('labels are one line as designed, and a longer (Tamil) label shrinks to fit instead of being cut, on every card alike', async () => {
    const tree = await renderHome([entry()]);
    for (const label of [HARVEST, EARNED, WALLET]) {
      const node = partOf(tree, label, 'label')!;
      expect(node.props.numberOfLines, label).toBe(1);
      expect(node.props.adjustsFontSizeToFit, label).toBe(true);
      expect(node.props.minimumFontScale, label).toBeGreaterThan(0);
      expect(node.props.minimumFontScale, label).toBeLessThan(1);
    }
  });
});

// ---------------------------------------------------------------------------
// i18n
// ---------------------------------------------------------------------------

describe('Dashboard header: i18n', () => {
  const NEW_KEYS = [
    'farmer.dashboard.header.nextHarvestLabel',
    'farmer.dashboard.header.nextHarvestInDays',
    'farmer.dashboard.header.nextHarvestTomorrow',
    'farmer.dashboard.header.nextHarvestToday',
    'farmer.dashboard.header.nextHarvestOverdue',
    'farmer.dashboard.header.walletLabel',
    'farmer.dashboard.header.walletChipAvailable',
    'farmer.dashboard.header.walletChipFrozen',
    'farmer.dashboard.header.earnedLabel',
    'farmer.dashboard.header.earnedChangeUp',
    'farmer.dashboard.header.earnedChangeDown',
    'farmer.dashboard.header.earnedChangeFlat',
    'farmer.dashboard.header.earnedVsLastMonth',
    'farmer.dashboard.header.earnedA11yValue',
    'farmer.dashboard.header.maxPriceLabel',
    'farmer.dashboard.header.tileA11y',
    'farmer.dashboard.header.harvestChipInDays',
    'farmer.dashboard.header.harvestChipTomorrow',
    'farmer.dashboard.header.harvestChipToday',
    'farmer.dashboard.header.harvestChipOverdue',
  ];
  const REMOVED_KEYS = [
    'farmer.dashboard.header.certLabel',
    'farmer.dashboard.header.certValid',
    'farmer.dashboard.header.certExpiring',
    'farmer.dashboard.header.certPending',
    'farmer.dashboard.header.certExpired',
    'farmer.dashboard.header.auditLabel',
    'farmer.dashboard.header.auditDue',
    'farmer.dashboard.header.ratingLabel',
    'farmer.dashboard.header.ratingValue',
    'farmer.dashboard.header.maxPriceUnit',
  ];
  const enCatalogue = en as Record<string, string>;
  const taCatalogue = ta as Record<string, string>;
  const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();

  it('every new key exists in English and Tamil with the same placeholders', () => {
    for (const key of NEW_KEYS) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
      expect(placeholders(taCatalogue[key]!), key).toEqual(placeholders(enCatalogue[key]!));
    }
  });

  it('Tamil strings are translated, not copies of the English', () => {
    const placeholderOnly = new Set([
      'farmer.dashboard.header.tileA11y',
      'farmer.dashboard.header.earnedChangeUp',
      'farmer.dashboard.header.earnedChangeDown',
      'farmer.dashboard.header.earnedChangeFlat',
    ]);
    for (const key of NEW_KEYS.filter((k) => !placeholderOnly.has(k))) {
      expect(taCatalogue[key], key).not.toBe(enCatalogue[key]);
    }
  });

  it('the old tiles-only keys are gone from English and Tamil', () => {
    for (const key of REMOVED_KEYS) {
      expect(enCatalogue[key], key).toBeUndefined();
      expect(taCatalogue[key], key).toBeUndefined();
    }
  });
});

describe('Dashboard header: one green from the status bar down', () => {
  it("the status bar strip uses the header's own green (deepGreen), so the top is not two colours", async () => {
    const tree = await renderHome([entry()]);
    const bars = tree.root.findAll((n) => (n.type as unknown) === 'ScreenStatusBar');
    expect(bars).toHaveLength(1);
    expect(bars[0]!.props.backgroundColor).toBe(authPalette.deepGreen);
    expect(bars[0]!.props.barStyle).toBe('light-content');
  });
});

describe('Dashboard action buttons row (owner 2026-12-16): Fair Prices replaces My Listings', () => {
  const texts = (tree: renderer.ReactTestRenderer): string[] =>
    tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => ([] as unknown[]).concat(n.props.children).join(''));

  it('shows Fair Prices and Attendance only; My Listings and Farm Diary are not quick buttons, and their keys stay in the catalogue', async () => {
    const enCatalogue = en as Record<string, string>;
    const taCatalogue = ta as Record<string, string>;
    const tree = await renderHome([entry()]);
    const shown = texts(tree);
    expect(shown).toContain(enCatalogue['farmer.dashboard.quickActions.fairPrices']);
    expect(shown).toContain(enCatalogue['farmer.dashboard.quickActions.attendance']);
    expect(shown).not.toContain(enCatalogue['farmer.dashboard.actionButtons.myListings']);
    expect(shown).not.toContain(enCatalogue['farmer.dashboard.quickActions.logDiary']);
    // Stale-save hazard: the old keys are left in both catalogues (never deleted).
    for (const key of ['farmer.dashboard.actionButtons.myListings', 'farmer.dashboard.quickActions.logDiary']) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
    }
    // The new label is real Tamil, not a copy of the English.
    expect(taCatalogue['farmer.dashboard.quickActions.fairPrices']).toBeTruthy();
    expect(taCatalogue['farmer.dashboard.quickActions.fairPrices']).not.toBe(enCatalogue['farmer.dashboard.quickActions.fairPrices']);
  });

  it('BR-07: pressing Fair Prices calls onNavigateToFairPrices (App opens the TOHFA Calendar on that section)', async () => {
    const onNavigateToFairPrices = vi.fn();
    const onNavigateToAttendance = vi.fn();
    const tree = await renderHome([entry()], { onNavigateToFairPrices, onNavigateToAttendance });
    const label = (en as Record<string, string>)['farmer.dashboard.quickActions.fairPrices'];
    const button = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => (c.type as unknown) === 'Text' && ([] as unknown[]).concat(c.props.children).join('') === label).length > 0,
    );
    await act(async () => {
      (button.props as { onPress: () => void }).onPress();
    });
    expect(onNavigateToFairPrices).toHaveBeenCalledTimes(1);
    expect(onNavigateToAttendance).not.toHaveBeenCalled();
  });
});
