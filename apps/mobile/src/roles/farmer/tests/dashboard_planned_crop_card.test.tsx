/**
 * Owner 2026-12-14 (BR-254: completing the FIRST milestone is what moves a crop to Growing): a PLANNED
 * crop has not started growing, so its farmer home "Active Crops" card no longer shows the age in days
 * ("Zone B · 6 days") or a harvest countdown ("Harvest in 69d", which came from a default guess). It
 * carries the crop-status "Planned" pill beside the name, its planting date on the plot line (or the plot
 * alone without one), and the same "not started" line as the Crop Milestones picker. GROWING cards are
 * unchanged.
 *
 * Plain Node + react-test-renderer, mocked the same way dashboard_crop_card_picture.test.tsx is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    deriveFarmRatingView: () => ({ hasRating: false, ratingText: '—', reviewCount: 0 }),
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
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyListings: vi.fn().mockResolvedValue({ items: [] }),
  getFairPriceCeilings: vi.fn().mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } }),
}));
vi.mock('../api/wallet', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyWallet: vi.fn().mockRejectedValue(new Error('not under test')),
}));
vi.mock('../api/notifications', () => ({ listNotifications: vi.fn().mockResolvedValue({ unreadCount: 0 }) }));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listMyAudits: vi.fn().mockResolvedValue({ items: [] }),
}));

const cropsApi = vi.hoisted(() => ({ listAllActiveFarmCrops: vi.fn() }));
vi.mock('../api/crops', () => cropsApi);

vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({ toActiveCropData: (x: unknown) => x }));

import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import type { FarmCropResponse, PlotFarmCrop } from '../api/crops';
import { en } from '../../../i18n/farmer';
import { authPalette as P } from '../theme';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 2026-12-14 11:30 IST
const NOW = new Date('2026-12-14T06:00:00.000Z');
const PLOT_A = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };
const PLOT_B = { id: 'plot-2', name: 'Zone B', areaAcres: 0.5 };
const NOT_STARTED = 'Not started · complete the first stage to begin';
const AGE_DAYS = /\d+ days/;

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-1',
    plotId: 'plot-1',
    cropMasterId: 'cm-1',
    cropName: 'Cabbage',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    status: 'GROWING',
    plantedOn: '2026-09-25',
    expectedHarvestOn: '2026-12-24',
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
    createdAt: '2026-09-25T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

/** The owner's screenshot case: a growing Cabbage, the planned Avocado (dated), a planned Leek (no dates). */
const MIXED: PlotFarmCrop[] = [
  { crop: farmCrop({ id: 'cabbage' }), plot: PLOT_A },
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

async function renderHome(crops: PlotFarmCrop[]): Promise<renderer.ReactTestRenderer> {
  cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [PLOT_A, PLOT_B], items: crops, complete: true });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DashboardScreen />);
  });
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return tree;
}

/** The crop card is the only TouchableOpacity labelled with the crop name. */
function cardOf(tree: renderer.ReactTestRenderer, name: string) {
  const cards = tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === name,
  );
  expect(cards).toHaveLength(1);
  return cards[0]!;
}

function textsOf(node: renderer.ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => ([] as unknown[]).concat(n.props.children).join(''));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('owner 2026-12-14: a planned crop on the farmer home Active Crops card is not growing yet', () => {
  it('owner 2026-12-14: a planned card shows the Planned pill and the not-started line, no harvest countdown and no age days', async () => {
    const tree = await renderHome(MIXED);
    const avocado = textsOf(cardOf(tree, 'Avocado'));
    expect(avocado).toContain('Avocado');
    expect(avocado).toContain(en['farmer.crops.status.planned']);
    expect(avocado).toContain('Planned');
    expect(avocado).toContain(NOT_STARTED);
    expect(avocado.some((s) => s.startsWith('Harvest in'))).toBe(false);
    expect(avocado).not.toContain('Harvest in 69d');
    expect(avocado.some((s) => AGE_DAYS.test(s))).toBe(false);
    // The planting date takes the age's place on the plot line, as in the Crop Milestones picker.
    expect(avocado).toContain('Zone B · Planting 8 Dec');
  });

  it('owner 2026-12-14: the Planned pill uses the same blue as the picker pill', async () => {
    const tree = await renderHome(MIXED);
    const pillText = cardOf(tree, 'Avocado').find(
      (n) => (n.type as unknown) === 'Text' && ([] as unknown[]).concat(n.props.children).join('') === 'Planned',
    );
    expect(pillText.props.style).toMatchObject({ color: P.blue700 });
    expect(pillText.parent!.props.style).toMatchObject({ backgroundColor: P.blue50 });
  });

  it('owner 2026-12-14: a planned card without a planting date shows the plot alone, still marked Planned', async () => {
    const tree = await renderHome(MIXED);
    const leek = textsOf(cardOf(tree, 'Leek'));
    expect(leek).toContain('Planned');
    expect(leek).toContain('Zone B');
    expect(leek.some((s) => AGE_DAYS.test(s) || s.includes('Planting'))).toBe(false);
    expect(leek).toContain(NOT_STARTED);
    expect(leek.some((s) => s.startsWith('Harvest in'))).toBe(false);
  });

  it('owner 2026-12-14: a growing card is unchanged (plot · age days, harvest countdown, no Planned pill)', async () => {
    const tree = await renderHome(MIXED);
    const cabbage = textsOf(cardOf(tree, 'Cabbage'));
    expect(cabbage).toEqual(['Cabbage', 'Zone A · 80 days', 'Harvest in 10d']);
    expect(cabbage).not.toContain('Planned');
    expect(cabbage).not.toContain(NOT_STARTED);
  });

  it('owner 2026-12-14: order and tap behaviour are unchanged (growing first; a planned card still opens its crop)', async () => {
    const onNavigateToCropDetail = vi.fn();
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [PLOT_A, PLOT_B], items: MIXED, complete: true });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<DashboardScreen onNavigateToCropDetail={onNavigateToCropDetail} />);
    });
    for (let i = 0; i < 6; i += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    const names = ['Cabbage', 'Avocado', 'Leek'];
    const cards = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && names.includes(n.props.accessibilityLabel as string),
    );
    expect(cards.map((c) => c.props.accessibilityLabel)).toEqual(names);
    act(() => cardOf(tree, 'Avocado').props.onPress());
    expect(onNavigateToCropDetail).toHaveBeenCalledTimes(1);
    // toActiveCropData is mocked to identity: the crop handed on is the planned Avocado itself.
    expect(onNavigateToCropDetail.mock.calls[0]![0]).toMatchObject({ id: 'avocado', status: 'PLANNED' });
  });
});
