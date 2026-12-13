/**
 * BR-263: the crop type's picture on the farmer home "Active Crops" cards.
 *
 *  - a crop with a picture URL shows it (contain, labelled with the crop name);
 *  - a crop without one keeps the stock photo it had before pictures existed;
 *  - a crop without one and without a stock photo keeps the empty tile (no <Image>);
 *  - a picture that fails to load (expired 15-minute signed URL) falls back the same way.
 *
 * Plain Node + react-test-renderer. The dashboard's sibling widgets are mocked
 * the same way group_detail_feed_media.test.tsx does; the stock-photo lookup
 * (listings/cropImages) is the REAL module so "a crop name present in
 * cropImages.ts" is genuinely tested.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  // Header "Today's max price" tile (BR-07): no ceiling, so no network call leaves the test.
  getFairPriceCeilings: vi.fn().mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } }),
}));
// Header "Wallet" tile.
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
import { cropPhotoFor } from '../screens/listings/cropImages';
import type { FarmCropResponse } from '../api/crops';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIGNED = 'https://example.test/carrot.png';
const PLOT = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-1',
    plotId: 'plot-1',
    cropMasterId: 'cm-1',
    cropName: 'Carrot',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    status: 'GROWING',
    plantedOn: '2026-11-01',
    expectedHarvestOn: '2027-02-01',
    actualHarvestOn: null,
    expectedYieldKg: 100,
    actualYieldKg: null,
    seedVariety: null,
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

async function renderHome(crop: FarmCropResponse): Promise<renderer.ReactTestRenderer> {
  cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [PLOT], items: [{ crop, plot: PLOT }], complete: true });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DashboardScreen />);
  });
  for (let i = 0; i < 4; i += 1) {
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
const imagesIn = (node: renderer.ReactTestInstance) => node.findAll((n) => (n.type as unknown) === 'Image');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BR-263 farmer home Active Crops card picture', () => {
  it('BR-263: a card whose crop has a cropImageUrl shows that picture, contain, labelled with the crop name', async () => {
    const tree = await renderHome(farmCrop({ cropImageUrl: SIGNED }));
    const images = imagesIn(cardOf(tree, 'Carrot'));
    expect(images).toHaveLength(1);
    expect(images[0]!.props.source).toEqual({ uri: SIGNED });
    expect(images[0]!.props.resizeMode).toBe('contain');
    expect(images[0]!.props.accessibilityLabel).toBe('Carrot');
  });

  it('BR-263: a card with no cropImageUrl keeps the bundled stock photo of the crop', async () => {
    const stock = cropPhotoFor('Carrot');
    expect(stock).not.toBeNull(); // guards the premise: Carrot has a stock photo in cropImages.ts
    const tree = await renderHome(farmCrop({ cropImageUrl: null }));
    const images = imagesIn(cardOf(tree, 'Carrot'));
    expect(images).toHaveLength(1);
    expect(images[0]!.props.source).toBe(stock);
    expect((images[0]!.props.source as { uri?: string } | null)?.uri).toBeUndefined();
    expect(images[0]!.props.resizeMode).toBe('cover');
  });

  it('BR-263: a card with no cropImageUrl and no stock photo renders no image at all (empty tile)', async () => {
    expect(cropPhotoFor('Leek')).toBeNull(); // guards the premise: Leek has no stock photo
    const tree = await renderHome(farmCrop({ cropName: 'Leek', cropImageUrl: null }));
    expect(imagesIn(cardOf(tree, 'Leek'))).toHaveLength(0);
  });

  it('BR-263: when the picture fails to load the card falls back to the stock photo', async () => {
    const stock = cropPhotoFor('Carrot');
    const tree = await renderHome(farmCrop({ cropImageUrl: SIGNED }));
    const before = imagesIn(cardOf(tree, 'Carrot'));
    expect(before[0]!.props.source).toEqual({ uri: SIGNED });

    act(() => {
      before[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });

    const after = imagesIn(cardOf(tree, 'Carrot'));
    expect(after).toHaveLength(1);
    expect(after[0]!.props.source).toBe(stock);
    expect(after[0]!.props.accessibilityLabel).toBeUndefined();
  });
});
