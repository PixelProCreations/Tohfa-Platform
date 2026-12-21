/**
 * Farmer home header tiles: "Next harvest", "Today's max price" (BR-07 fair-price
 * ceiling) and "Wallet". They replaced the Cert / Audit / Rating tiles, which
 * repeated the certificate banner, the Profile audits card and the Profile rating.
 *
 *  - Next harvest: the GROWING crop with the nearest expected harvest date
 *    (IST calendar days, same maths as the Active Crops cards); tap opens it.
 *  - Today's max price: the fair-price ceiling per kg for that same crop
 *    (GET /fair-prices?cropId=), highest sellable grade first; tap opens Create listing.
 *  - Wallet: GET /wallets/me balance; tap opens the Wallet tab.
 *
 * Money stays a string end to end (parseMoney -> integer paise -> Money,
 * formatMoneyAmount for display) -- CLAUDE.md §2.2. Plain Node +
 * react-test-renderer, mocked the same way dashboard_crop_card_picture.test.tsx does.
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
import { selectNextHarvest, selectTileCeiling, walletBalance } from '../screens/dashboard/dashboardWidgets';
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

function ceiling(grade: Grade, ceilingPrice: string, cropId = 'cm-cabbage'): FairPriceCeiling {
  return { id: `fp-${grade}`, cropId, grade, ceilingPrice, effectiveFrom: '2026-10-01' };
}

function wallet(balance: string): Wallet {
  return { id: 'w1', ownerType: 'FARMER', balance, currency: 'INR', status: 'ACTIVE', updatedAt: '2026-10-05T00:00:00Z' };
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

/** The tile's value line: its last Text. */
function valueOf(tree: renderer.ReactTestRenderer, label: string): string {
  const texts = tileOf(tree, label).findAll((n) => (n.type as unknown) === 'Text');
  const last = texts[texts.length - 1]!;
  return ([] as unknown[]).concat(last.props.children).join('');
}

const HARVEST = 'Next harvest';
const PRICE = "Today's max price";
const WALLET = 'Wallet';

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  listingsApi.getFairPriceCeilings.mockResolvedValue(page([]));
  walletApi.getMyWallet.mockResolvedValue(wallet('0.00'));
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

describe('Dashboard header: selectTileCeiling() / walletBalance()', () => {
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

describe('Dashboard header: the old Cert / Audit / Rating tiles are gone', () => {
  it('renders exactly the three new tiles and no longer fetches audits or the farm rating for the header', async () => {
    const tree = await renderHome([entry()]);
    tileOf(tree, HARVEST);
    tileOf(tree, PRICE);
    tileOf(tree, WALLET);
    const labels = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .map((n) => String(n.props.accessibilityLabel ?? ''));
    for (const old of ['Cert', 'Audit', 'Rating']) {
      expect(labels.some((l) => l === old || l.startsWith(`${old}: `))).toBe(false);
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
    expect(valueOf(tree, HARVEST)).toBe('Cabbage · 14 days');
    expect(tileOf(tree, HARVEST).props.accessibilityLabel).toBe('Next harvest: Cabbage · 14 days');
    expect(tileOf(tree, HARVEST).props.accessibilityRole).toBe('button');
  });

  it('shows "Today" when due today, "Tomorrow" when due tomorrow, "Overdue Nd" when past', async () => {
    expect(valueOf(await renderHome([entry({ expectedHarvestOn: '2026-10-05' })]), HARVEST)).toBe('Cabbage · Today');
    expect(valueOf(await renderHome([entry({ expectedHarvestOn: '2026-10-06' })]), HARVEST)).toBe('Cabbage · Tomorrow');
    expect(valueOf(await renderHome([entry({ expectedHarvestOn: '2026-10-03' })]), HARVEST)).toBe('Cabbage · Overdue 2d');
  });

  it('shows "—" when no GROWING crop has an expected harvest date', async () => {
    const tree = await renderHome([entry({ expectedHarvestOn: null }), entry({ id: 'p', status: 'PLANNED' })]);
    expect(valueOf(tree, HARVEST)).toBe('—');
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

describe("Dashboard header: Today's max price tile", () => {
  it('BR-07: shows the fair-price ceiling per kg for the next-harvest crop, fetched once by its crop master id', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([ceiling('GRADE_2', '38.00'), ceiling('GRADE_1', '42.50')]));
    const tree = await renderHome([entry({ cropMasterId: 'cm-cabbage' })]);
    expect(valueOf(tree, PRICE)).toBe('₹42.50/kg');
    expect(tileOf(tree, PRICE).props.accessibilityLabel).toBe("Today's max price: ₹42.50/kg");
    expect(listingsApi.getFairPriceCeilings).toHaveBeenCalledTimes(1);
    expect(listingsApi.getFairPriceCeilings.mock.calls[0]![0]).toBe('cm-cabbage');
  });

  it('BR-07: formats the ceiling string exactly, never through a float ("1250" -> "₹1,250.00/kg")', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([ceiling('GRADE_1', '1250')]));
    expect(valueOf(await renderHome([entry()]), PRICE)).toBe('₹1,250.00/kg');
  });

  it('BR-07: shows "—" when the crop has no ceiling in effect, or the lookup fails', async () => {
    listingsApi.getFairPriceCeilings.mockResolvedValue(page([]));
    expect(valueOf(await renderHome([entry()]), PRICE)).toBe('—');
    listingsApi.getFairPriceCeilings.mockRejectedValue(new Error('network'));
    expect(valueOf(await renderHome([entry()]), PRICE)).toBe('—');
  });

  it('BR-07: shows "—" and asks for nothing when there is no next-harvest crop', async () => {
    const tree = await renderHome([]);
    expect(valueOf(tree, PRICE)).toBe('—');
    expect(listingsApi.getFairPriceCeilings).not.toHaveBeenCalled();
  });

  it('tap opens Create listing', async () => {
    const onNavigateToCreateListing = vi.fn();
    const tree = await renderHome([entry()], { onNavigateToCreateListing });
    act(() => tileOf(tree, PRICE).props.onPress());
    expect(onNavigateToCreateListing).toHaveBeenCalledTimes(1);
  });
});

describe('Dashboard header: Wallet tile', () => {
  it('shows the balance formatted from the Money string, exact to the paisa', async () => {
    walletApi.getMyWallet.mockResolvedValue(wallet('1250.00'));
    const tree = await renderHome([]);
    expect(valueOf(tree, WALLET)).toBe('₹1,250.00');
    expect(tileOf(tree, WALLET).props.accessibilityLabel).toBe('Wallet: ₹1,250.00');

    walletApi.getMyWallet.mockResolvedValue(wallet('1234567.89'));
    expect(valueOf(await renderHome([]), WALLET)).toBe('₹12,34,567.89');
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
// i18n
// ---------------------------------------------------------------------------

describe('Dashboard header: i18n', () => {
  const NEW_KEYS = [
    'farmer.dashboard.header.nextHarvestLabel',
    'farmer.dashboard.header.nextHarvestInDays',
    'farmer.dashboard.header.nextHarvestTomorrow',
    'farmer.dashboard.header.nextHarvestToday',
    'farmer.dashboard.header.nextHarvestOverdue',
    'farmer.dashboard.header.maxPriceLabel',
    'farmer.dashboard.header.walletLabel',
    'farmer.dashboard.header.tileA11y',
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
    const placeholderOnly = new Set(['farmer.dashboard.header.tileA11y']);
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
