/**
 * Owner decision 2026-12-14: on the farmer home tile grid the 'Marketing' tile
 * (it opened the same Listings screen as the bottom-bar 'Market' tab) is
 * replaced, in the same place, by a 'Crop Milestones' tile.
 *
 *  - Subtitle: the active crops the dashboard already loaded (no new request).
 *  - Tap: no active crop -> the Crop Management popup (owner 2026-12-15: it
 *    replaced the Crop Management screen); one -> that crop's milestones.
 *  - Owner 2026-12-14 (follow-up, "how will someone select the crop before
 *    adding a milestone? it takes me to cabbage directly"): several -> a
 *    'Choose a crop' picker listing every active crop (same order as the home
 *    crop cards: in the ground first, nearest harvest first). Nothing opens
 *    until the farmer picks a row; closing the picker opens nothing. This
 *    replaces the earlier "several crops open the nearest harvest directly".
 *  - The counter-offer alert card on home is unchanged.
 *
 * Mocked the same way dashboard_header_tiles.test.tsx does (plain Node +
 * react-test-renderer, AppState in the react-native mock for useMarketStatus).
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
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
  Line: 'Line',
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
    getMyFarmRating: vi.fn().mockResolvedValue(null),
    getSystemConfig: vi.fn().mockResolvedValue({ certExpiryWarningDays: 30 }),
    listAllMyCertifications: vi.fn().mockResolvedValue([]),
  };
});
vi.mock('../api/weather', () => ({ getFarmWeather: vi.fn().mockResolvedValue(null) }));

const listingsApi = vi.hoisted(() => ({ getMyListings: vi.fn(), getFairPriceCeilings: vi.fn() }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyListings: listingsApi.getMyListings,
  getFairPriceCeilings: listingsApi.getFairPriceCeilings,
}));

vi.mock('../api/wallet', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyWallet: vi.fn().mockResolvedValue({
    id: 'w1',
    ownerType: 'FARMER',
    balance: '0.00',
    currency: 'INR',
    status: 'ACTIVE',
    updatedAt: '2026-12-14T00:00:00Z',
  }),
}));

vi.mock('../api/notifications', () => ({ listNotifications: vi.fn().mockResolvedValue({ unreadCount: 0 }) }));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listMyAudits: vi.fn().mockResolvedValue({ items: [] }),
}));

const cropsApi = vi.hoisted(() => ({ listAllActiveFarmCrops: vi.fn() }));
vi.mock('../api/crops', () => cropsApi);

vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({
  toActiveCropData: (crop: { id: string }, plot: { id: string }) => ({ cropId: crop.id, plotId: plot.id }),
}));

import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import type { FarmCropResponse, PlotFarmCrop } from '../api/crops';
import type { Listing } from '../api/listings';
import { en } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 2026-12-14 11:30 IST
const NOW = new Date('2026-12-14T06:00:00.000Z');
const PLOT = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };
const PLOT_B = { id: 'plot-2', name: 'Zone B', areaAcres: 0.5 };
const TILE_ID = 'dashboard.cropMilestonesCard';
const PICKER_ID = 'dashboard.cropMilestonesPicker';
const ROW_PREFIX = `${PICKER_ID}.row.`;
/** Owner 2026-12-14 follow-up: a planned crop's status line in the picker (no harvest countdown). */
const NOT_STARTED = 'Not started · complete the first stage to begin';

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
    plantedOn: '2026-10-01',
    expectedHarvestOn: '2027-01-20',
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
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function entry(overrides: Partial<FarmCropResponse> = {}): PlotFarmCrop {
  return { crop: farmCrop(overrides), plot: PLOT };
}

/** A listing with a respondable admin counter-offer (PENDING, not expired). */
function counterOfferedListing(): Listing {
  return {
    id: 'lst-1',
    listingNumber: 'L-1',
    farmerId: 'f1',
    farmId: null,
    cropId: 'cm-cabbage',
    cropName: 'Cabbage',
    grade: 'GRADE_1',
    quantityKg: '100',
    askingPricePerKg: '40.00',
    ceilingPricePerKg: '45.00',
    finalPricePerKg: null,
    finalQuantityKg: null,
    status: 'COUNTER_OFFERED',
    availableFrom: null,
    photos: [],
    activeCounterOffer: {
      id: 'co-1',
      listingId: 'lst-1',
      round: 1,
      offeredBy: 'ADMIN',
      pricePerKg: '38.00',
      quantityKg: '100',
      message: null,
      status: 'PENDING',
      expiresAt: '2026-12-15T06:00:00.000Z',
    },
    rejectionReason: null,
    version: 1,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: null,
  };
}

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

function textsOf(node: renderer.ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => ([] as unknown[]).concat(n.props.children).join(''));
}

function milestonesTile(tree: renderer.ReactTestRenderer) {
  const tiles = tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === TILE_ID,
  );
  expect(tiles).toHaveLength(1);
  return tiles[0]!;
}

/** The 'Choose a crop' sheet (react-native's Modal is a plain host string in this mock, so it is always in the tree). */
function picker(tree: renderer.ReactTestRenderer) {
  const sheets = tree.root.findAll((n) => (n.type as unknown) === 'Modal' && n.props.testID === PICKER_ID);
  expect(sheets).toHaveLength(1);
  return sheets[0]!;
}

function pickerRows(tree: renderer.ReactTestRenderer) {
  return picker(tree).findAll(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      typeof n.props.testID === 'string' &&
      (n.props.testID as string).startsWith(ROW_PREFIX),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  listingsApi.getMyListings.mockResolvedValue({ items: [] });
  listingsApi.getFairPriceCeilings.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('owner 2026-12-14: home shows a Crop Milestones tile instead of Marketing', () => {
  it('owner 2026-12-14: the Marketing tile is gone and Crop Milestones sits where it was (after Certifications)', async () => {
    const tree = await renderHome([entry()]);
    const all = textsOf(tree.root);
    expect(all).not.toContain(en['farmer.dashboard.menu.marketing']);
    expect(all).not.toContain('Marketing');

    const tile = milestonesTile(tree);
    expect(textsOf(tile)).toContain('Crop Milestones');
    expect(tile.props.accessibilityRole).toBe('button');
    expect(tile.props.accessibilityLabel).toBe('Crop Milestones');

    // Position: the grid's third card, between Certifications and Inventory (where Marketing was).
    const grid = tile.parent!;
    const cards = grid.children.filter(
      (c): c is renderer.ReactTestInstance => typeof c !== 'string' && (c.type as unknown) === 'TouchableOpacity',
    );
    const titles = cards.map((c) => textsOf(c));
    const index = cards.indexOf(tile);
    expect(index).toBe(2);
    expect(titles[1]).toContain(en['farmer.dashboard.menu.certifications']);
    expect(titles[3]).toContain(en['farmer.dashboard.menu.inventory']);
  });

  it('owner 2026-12-14: subtitle with no active crops is "No active crops yet"', async () => {
    const tree = await renderHome([]);
    expect(textsOf(milestonesTile(tree))).toContain('No active crops yet');
  });

  it('owner 2026-12-14: subtitle with one active crop is "1 active crop · update stages"', async () => {
    const tree = await renderHome([entry()]);
    expect(textsOf(milestonesTile(tree))).toContain('1 active crop · update stages');
  });

  it('owner 2026-12-14: subtitle with several active crops counts them all', async () => {
    const tree = await renderHome([
      entry({ id: 'a', cropName: 'Cabbage' }),
      entry({ id: 'b', cropName: 'Carrot' }),
      entry({ id: 'c', cropName: 'Beans' }),
      entry({ id: 'd', cropName: 'Leek' }),
    ]);
    expect(textsOf(milestonesTile(tree))).toContain('4 active crops · update stages');
  });

  it('owner 2026-12-14: uses the crops already loaded for the dashboard (no extra request)', async () => {
    await renderHome([entry()]);
    expect(cropsApi.listAllActiveFarmCrops).toHaveBeenCalledTimes(1);
  });

  it('owner 2026-12-15: tap with no active crops opens the Crop Management popup (no screen change)', async () => {
    const onNavigateToFarmManagement = vi.fn();
    const onNavigateToCropMilestones = vi.fn();
    const tree = await renderHome([], { onNavigateToFarmManagement, onNavigateToCropMilestones });
    const sheet = () =>
      tree.root.find((n) => (n.type as unknown) === 'Modal' && n.props.testID === 'farm.cropManagementSheet');
    expect(sheet().props.visible).toBe(false);
    act(() => milestonesTile(tree).props.onPress());
    expect(sheet().props.visible).toBe(true);
    expect(onNavigateToFarmManagement).not.toHaveBeenCalled();
    expect(onNavigateToCropMilestones).not.toHaveBeenCalled();
  });

  it("owner 2026-12-14: tap with one active crop opens that crop's milestones", async () => {
    const onNavigateToCropMilestones = vi.fn();
    const onNavigateToListings = vi.fn();
    const tree = await renderHome([entry({ id: 'only' })], { onNavigateToCropMilestones, onNavigateToListings });
    act(() => milestonesTile(tree).props.onPress());
    expect(onNavigateToCropMilestones).toHaveBeenCalledWith({ cropId: 'only', plotId: 'plot-1' });
    expect(onNavigateToListings).not.toHaveBeenCalled();
  });

  it('owner 2026-12-14: one active crop opens directly, the crop picker never shows', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const tree = await renderHome([entry({ id: 'only' })], { onNavigateToCropMilestones });
    act(() => milestonesTile(tree).props.onPress());
    expect(onNavigateToCropMilestones).toHaveBeenCalledTimes(1);
    expect(picker(tree).props.visible).toBe(false);
  });
});

describe('owner 2026-12-14: with several crops the farmer chooses the crop first', () => {
  const SEVERAL: PlotFarmCrop[] = [
    entry({ id: 'late', cropName: 'Beans', expectedHarvestOn: '2027-03-01' }),
    { crop: farmCrop({ id: 'planned', plotId: 'plot-2', cropName: 'Leek', status: 'PLANNED', expectedHarvestOn: '2026-12-16' }), plot: PLOT_B },
    entry({ id: 'soon', cropName: 'Carrot', expectedHarvestOn: '2026-12-30' }),
    { crop: farmCrop({ id: 'undated', plotId: 'plot-2', cropName: 'Radish', expectedHarvestOn: null }), plot: PLOT_B },
    entry({ id: 'cabbage', cropName: 'Cabbage', expectedHarvestOn: '2027-01-20' }),
  ];

  it('owner 2026-12-14: the picker is closed until the tile is tapped', async () => {
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones: vi.fn() });
    expect(picker(tree).props.visible).toBe(false);
  });

  it('owner 2026-12-14: tap with several crops opens the crop picker and opens no crop', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const onNavigateToFarmManagement = vi.fn();
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones, onNavigateToFarmManagement });
    act(() => milestonesTile(tree).props.onPress());
    const sheet = picker(tree);
    expect(sheet.props.visible).toBe(true);
    expect(textsOf(sheet)).toContain('Choose a crop');
    expect(textsOf(sheet)).toContain('Select the crop whose stages you want to update');
    expect(onNavigateToCropMilestones).not.toHaveBeenCalled();
    expect(onNavigateToFarmManagement).not.toHaveBeenCalled();
  });

  it('owner 2026-12-14: tap with several undated crops also opens the picker (no crop is chosen for the farmer)', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const tree = await renderHome(
      [
        entry({ id: 'carrot', cropName: 'Carrot', expectedHarvestOn: null }),
        entry({ id: 'beans', cropName: 'Beans', expectedHarvestOn: null }),
      ],
      { onNavigateToCropMilestones },
    );
    act(() => milestonesTile(tree).props.onPress());
    expect(picker(tree).props.visible).toBe(true);
    expect(onNavigateToCropMilestones).not.toHaveBeenCalled();
  });

  it('owner 2026-12-14: the picker lists every active crop (name + plot), in the ground first, nearest harvest first', async () => {
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones: vi.fn() });
    act(() => milestonesTile(tree).props.onPress());
    const rows = pickerRows(tree);
    // All five, not just the three home preview cards.
    expect(rows.map((r) => r.props.testID)).toEqual([
      `${ROW_PREFIX}soon`,
      `${ROW_PREFIX}cabbage`,
      `${ROW_PREFIX}late`,
      `${ROW_PREFIX}undated`,
      `${ROW_PREFIX}planned`,
    ]);
    const first = textsOf(rows[0]!);
    expect(first).toContain('Carrot');
    expect(first.some((s) => s.startsWith('Zone A'))).toBe(true);
    expect(first).toContain('Harvest in 16d');
    const leek = textsOf(rows[4]!);
    expect(leek).toContain('Leek');
    expect(leek.some((s) => s.startsWith('Zone B'))).toBe(true);
    // Owner 2026-12-14 follow-up: a planned crop has not started, so no harvest countdown even when dated.
    expect(leek).toContain(NOT_STARTED);
    expect(leek.some((s) => s.startsWith('Harvest in'))).toBe(false);
    const radish = textsOf(rows[3]!);
    expect(radish).toContain('Radish');
    expect(radish).toContain('Growing');
    for (const row of rows) {
      expect(row.props.accessibilityRole).toBe('button');
      expect(row.props.accessibilityLabel).toBeTruthy();
    }
  });

  it('owner 2026-12-14: picking a row opens that crop\'s milestones and closes the picker', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones });
    act(() => milestonesTile(tree).props.onPress());
    const leek = pickerRows(tree).find((r) => r.props.testID === `${ROW_PREFIX}planned`)!;
    act(() => leek.props.onPress());
    expect(onNavigateToCropMilestones).toHaveBeenCalledTimes(1);
    // Same snapshot the home crop cards store: toActiveCropData(entry.crop, entry.plot).
    expect(onNavigateToCropMilestones).toHaveBeenCalledWith({ cropId: 'planned', plotId: 'plot-2' });
    expect(picker(tree).props.visible).toBe(false);
  });

  it('owner 2026-12-14: the close button returns to Home with nothing opened', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const onNavigateToFarmManagement = vi.fn();
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones, onNavigateToFarmManagement });
    act(() => milestonesTile(tree).props.onPress());
    const close = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === `${PICKER_ID}.close`,
    );
    expect(close.props.accessibilityRole).toBe('button');
    expect(close.props.accessibilityLabel).toBe(en['farmer.common.close']);
    act(() => close.props.onPress());
    expect(picker(tree).props.visible).toBe(false);
    expect(onNavigateToCropMilestones).not.toHaveBeenCalled();
    expect(onNavigateToFarmManagement).not.toHaveBeenCalled();
  });

  it('owner 2026-12-14: Android back (onRequestClose) closes the picker with nothing opened', async () => {
    const onNavigateToCropMilestones = vi.fn();
    const tree = await renderHome(SEVERAL, { onNavigateToCropMilestones });
    act(() => milestonesTile(tree).props.onPress());
    act(() => picker(tree).props.onRequestClose());
    expect(picker(tree).props.visible).toBe(false);
    expect(onNavigateToCropMilestones).not.toHaveBeenCalled();
  });

  it('owner 2026-12-14: the picker strings exist in English and Tamil', () => {
    const enCatalogue = en as Record<string, string>;
    const taCatalogue = ta as Record<string, string>;
    for (const key of ['farmer.dashboard.milestonesPicker.title', 'farmer.dashboard.milestonesPicker.subtitle']) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).not.toBe(enCatalogue[key]);
    }
  });
});

/**
 * Owner 2026-12-14 (screenshot: Avocado 'Upper terrace · 6 days / Harvest in 69d'): a PLANNED crop in the
 * picker did not say it was planned, and showed days since planted_on although it has not started growing.
 * A planned row now carries the crop-status 'Planned' pill and, instead of the age, its planting date
 * ('Planting 20 Dec') when one is set. Growing rows and the order are unchanged.
 *
 * Owner follow-up 2026-12-14 ("it's just planned, not yet growing; milestone one is considered as
 * growing", BR-254): a planned crop has no running harvest clock, so its row shows a plain "not started"
 * line instead of "Harvest in 69d" (that 69d came from a default guess). Growing rows keep the countdown.
 */
describe('owner 2026-12-14: a planned crop in the picker says Planned, not an age', () => {
  const MIXED: PlotFarmCrop[] = [
    entry({ id: 'cabbage', cropName: 'Cabbage', plantedOn: '2026-09-25', expectedHarvestOn: '2026-12-24' }),
    {
      crop: farmCrop({
        id: 'avocado',
        plotId: 'plot-2',
        cropName: 'Avocado',
        status: 'PLANNED',
        plantedOn: '2026-12-08',
        expectedHarvestOn: '2027-02-21',
      }),
      plot: PLOT_B,
    },
    {
      crop: farmCrop({ id: 'leek', plotId: 'plot-2', cropName: 'Leek', status: 'PLANNED', plantedOn: null, expectedHarvestOn: null }),
      plot: PLOT_B,
    },
  ];

  async function openPicker(): Promise<renderer.ReactTestRenderer> {
    const tree = await renderHome(MIXED, { onNavigateToCropMilestones: vi.fn() });
    act(() => milestonesTile(tree).props.onPress());
    return tree;
  }

  function row(tree: renderer.ReactTestRenderer, id: string) {
    const found = pickerRows(tree).find((r) => r.props.testID === `${ROW_PREFIX}${id}`);
    expect(found, id).toBeDefined();
    return found!;
  }

  const AGE_DAYS = /\d+ days/;

  it('owner 2026-12-14: a planned row shows the Planned label and no age days', async () => {
    const tree = await openPicker();
    const avocado = textsOf(row(tree, 'avocado'));
    expect(avocado).toContain('Avocado');
    expect(avocado).toContain(en['farmer.crops.status.planned']);
    expect(avocado).toContain('Planned');
    expect(avocado.some((s) => AGE_DAYS.test(s))).toBe(false);
    // The planned planting date takes the age's place on the plot line.
    expect(avocado).toContain('Zone B · Planting 8 Dec');
    expect(row(tree, 'avocado').props.accessibilityLabel).toContain('Planned');
  });

  it('owner 2026-12-14: a planned row shows the not-started line and no harvest countdown', async () => {
    const tree = await openPicker();
    const avocado = textsOf(row(tree, 'avocado'));
    expect(avocado).toContain(NOT_STARTED);
    expect(avocado.some((s) => s.startsWith('Harvest in'))).toBe(false);
    expect(avocado).not.toContain('Harvest in 69d');
    expect(row(tree, 'avocado').props.accessibilityLabel).toContain(NOT_STARTED);
  });

  it('owner 2026-12-14: a planned row without a planting date shows the plot alone, still marked Planned', async () => {
    const tree = await openPicker();
    const leek = textsOf(row(tree, 'leek'));
    expect(leek).toContain('Planned');
    expect(leek).toContain('Zone B');
    expect(leek.some((s) => AGE_DAYS.test(s) || s.includes('Planting'))).toBe(false);
    expect(leek).toContain(NOT_STARTED);
    expect(leek.some((s) => s.startsWith('Harvest in'))).toBe(false);
  });

  it('owner 2026-12-14: a growing row is unchanged (plot · age days, harvest line, no Planned label)', async () => {
    const tree = await openPicker();
    const cabbage = textsOf(row(tree, 'cabbage'));
    expect(cabbage).toContain('Zone A · 80 days');
    expect(cabbage).toContain('Harvest in 10d');
    expect(cabbage).not.toContain('Planned');
  });

  it('owner 2026-12-14: the order is unchanged (growing first, then planned by harvest date)', async () => {
    const tree = await openPicker();
    expect(pickerRows(tree).map((r) => r.props.testID)).toEqual([
      `${ROW_PREFIX}cabbage`,
      `${ROW_PREFIX}avocado`,
      `${ROW_PREFIX}leek`,
    ]);
  });

  it('owner 2026-12-14: the Planned and planting-date strings exist in English and Tamil with the same placeholders', () => {
    const enCatalogue = en as Record<string, string>;
    const taCatalogue = ta as Record<string, string>;
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of [
      'farmer.crops.status.planned',
      'farmer.dashboard.crops.plotLinePlanting',
      'farmer.dashboard.crops.plannedNotStarted',
    ]) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).not.toBe(enCatalogue[key]);
      expect(placeholders(taCatalogue[key]!), key).toEqual(placeholders(enCatalogue[key]!));
    }
  });
});

describe('owner 2026-12-14: home tile, other cards unchanged', () => {

  it('owner 2026-12-14: the counter-offer alert card still renders on home', async () => {
    listingsApi.getMyListings.mockResolvedValue({ items: [counterOfferedListing()] });
    const onNavigateToCounterOffer = vi.fn();
    const tree = await renderHome([entry()], { onNavigateToCounterOffer });
    const alerts = tree.root.findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        textsOf(n).includes(en['farmer.dashboard.alerts.counterOfferTitle']!),
    );
    expect(alerts).toHaveLength(1);
    act(() => alerts[0]!.props.onPress());
    expect(onNavigateToCounterOffer).toHaveBeenCalledWith(expect.objectContaining({ id: 'lst-1' }));
  });

  it('owner 2026-12-14: the new tile strings exist in English and Tamil with the same placeholders', () => {
    const keys = [
      'farmer.dashboard.menu.milestones',
      'farmer.dashboard.menu.milestonesSubtitle',
      'farmer.dashboard.menu.milestonesSubtitleOne',
      'farmer.dashboard.menu.milestonesSubtitleNone',
    ];
    const enCatalogue = en as Record<string, string>;
    const taCatalogue = ta as Record<string, string>;
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of keys) {
      expect(enCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).toBeTruthy();
      expect(taCatalogue[key], key).not.toBe(enCatalogue[key]);
      expect(placeholders(taCatalogue[key]!), key).toEqual(placeholders(enCatalogue[key]!));
    }
  });
});

describe('owner 2026-12-15: home Crop Management opens a popup instead of a screen', () => {
  const SHEET_ID = 'farm.cropManagementSheet';
  const sheetOf = (tree: renderer.ReactTestRenderer) =>
    tree.root.find((n) => (n.type as unknown) === 'Modal' && n.props.testID === SHEET_ID);
  const gridTileOf = (tree: renderer.ReactTestRenderer) =>
    tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        n.props.accessibilityLabel === en['farmer.dashboard.menu.cropManagement'],
    );
  const searchItem = (tree: renderer.ReactTestRenderer, id: string) => {
    const list = tree.root.find(
      (n) => (n.type as unknown) === 'FlatList' && Array.isArray(n.props.data) && n.props.data.some((i: { id: string }) => i.id === id),
    );
    return (list.props.data as Array<{ id: string; action: () => void }>).find((i) => i.id === id)!;
  };
  const searchModalOf = (tree: renderer.ReactTestRenderer) =>
    tree.root.find((n) => (n.type as unknown) === 'Modal' && n.props.testID === undefined && n.props.animationType === 'slide');

  it('the grid tile opens the popup; picking Soil closes it and opens Soil Management', async () => {
    const onNavigateToFarmManagement = vi.fn();
    const onNavigateToInputManagement = vi.fn();
    const onNavigateToSoilManagement = vi.fn();
    const onNavigateToPestManagement = vi.fn();
    const tree = await renderHome([entry()], {
      onNavigateToFarmManagement,
      onNavigateToInputManagement,
      onNavigateToSoilManagement,
      onNavigateToPestManagement,
    });
    expect(sheetOf(tree).props.visible).toBe(false);
    act(() => gridTileOf(tree).props.onPress());
    expect(sheetOf(tree).props.visible).toBe(true);
    expect(onNavigateToFarmManagement).not.toHaveBeenCalled();

    const soilRow = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === `${SHEET_ID}.row.soil`,
    );
    act(() => soilRow.props.onPress());
    expect(sheetOf(tree).props.visible).toBe(false);
    expect(onNavigateToSoilManagement).toHaveBeenCalledTimes(1);
    expect(onNavigateToInputManagement).not.toHaveBeenCalled();
    expect(onNavigateToPestManagement).not.toHaveBeenCalled();
  });

  it('the Crop Management search result opens the popup (Android: straight away)', async () => {
    const onNavigateToFarmManagement = vi.fn();
    const tree = await renderHome([entry()], { onNavigateToFarmManagement });
    act(() => searchItem(tree, 'crops').action());
    expect(sheetOf(tree).props.visible).toBe(true);
    expect(onNavigateToFarmManagement).not.toHaveBeenCalled();
  });

  it('the Crop Management search result on iOS waits for the search Modal to finish closing', async () => {
    const { Platform } = await import('react-native');
    const platform = Platform as { OS: string };
    const previous = platform.OS;
    platform.OS = 'ios';
    try {
      const tree = await renderHome([entry()]);
      act(() => searchItem(tree, 'crops').action());
      expect(sheetOf(tree).props.visible).toBe(false);
      act(() => searchModalOf(tree).props.onDismiss());
      expect(sheetOf(tree).props.visible).toBe(true);
      // A later, unrelated dismissal of search does not reopen it.
      act(() => sheetOf(tree).props.onRequestClose());
      act(() => searchModalOf(tree).props.onDismiss());
      expect(sheetOf(tree).props.visible).toBe(false);
    } finally {
      platform.OS = previous;
    }
  });
});
