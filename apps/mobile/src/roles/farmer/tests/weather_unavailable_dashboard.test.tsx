/**
 * Item 6 (made-up weather), farmer home wiring. When the farm weather call fails, the home weather card is
 * told so (it shows "weather not available" — see weather_unavailable_ui.test.tsx) and its Retry really
 * calls the weather API again. A successful load clears the failure.
 *
 * Harness copied from dashboard_planned_crop_card.test.tsx; the card itself is a string host here so its
 * props can be read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type * as FarmerApi from '../api/farmer';

vi.mock('react-native', () => ({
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

const weatherApi = vi.hoisted(() => ({ getFarmWeather: vi.fn() }));
vi.mock('../api/weather', () => weatherApi);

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
vi.mock('../api/crops', () => ({
  listAllActiveFarmCrops: vi.fn().mockResolvedValue({ plots: [], items: [], complete: true }),
}));

vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({ toActiveCropData: (x: unknown) => x }));

import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import type { FarmWeather } from '../api/weather';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REAL: FarmWeather = {
  provider: 'openweathermap',
  observedAt: '2026-12-23T06:00:00.000Z',
  location: { farmName: 'Green Valley', village: 'Kotagiri', latitude: 11.42, longitude: 76.86 },
  current: {
    temperatureC: 17,
    feelsLikeC: 16,
    condition: 'CLOUDY',
    humidityPct: 70,
    windKph: 6,
    precipitationChancePct: 20,
  },
  hourly: [],
  daily: [],
};

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderHome(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<DashboardScreen />);
  });
  await flush();
  return tree;
}

function card(tree: renderer.ReactTestRenderer) {
  return tree.root.findByType('FarmerHomeWeatherCard' as never);
}

beforeEach(() => {
  weatherApi.getFarmWeather.mockReset();
});

describe('farmer home: weather not available', () => {
  it('a failed weather load marks the card unavailable (no data), and Retry calls the weather API again', async () => {
    weatherApi.getFarmWeather.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(REAL);
    const tree = await renderHome();

    expect(card(tree).props.weather).toBeNull();
    expect(card(tree).props.unavailable).toBe(true);
    expect(typeof card(tree).props.onRetry).toBe('function');
    const callsBefore = weatherApi.getFarmWeather.mock.calls.length;

    await act(async () => {
      card(tree).props.onRetry();
    });
    await flush();

    expect(weatherApi.getFarmWeather.mock.calls.length).toBe(callsBefore + 1);
    expect(card(tree).props.weather).toEqual(REAL);
    expect(card(tree).props.unavailable).toBe(false);
  });

  // Reviewer A6: the home search's Weather result said "Ooty, Nilgiris · 7-day rain, …" for every farmer.
  function weatherSearchItem(tree: renderer.ReactTestRenderer): { subtitle: string; keywords: string[] } {
    const list = tree.root.find(
      (n) =>
        (n.type as unknown) === 'FlatList' &&
        Array.isArray(n.props.data) &&
        n.props.data.some((i: { id: string }) => i.id === 'weather'),
    );
    return (list.props.data as Array<{ id: string; subtitle: string; keywords: string[] }>).find((i) => i.id === 'weather')!;
  }

  it("the search's Weather result names the farm's real village once the weather has loaded", async () => {
    weatherApi.getFarmWeather.mockResolvedValue(REAL);
    const tree = await renderHome();
    const item = weatherSearchItem(tree);
    expect(item.subtitle).toContain('Kotagiri');
    expect(item.subtitle).not.toMatch(/Ooty|Nilgiris/);
    expect(item.keywords).not.toContain('ooty');
    expect(item.keywords).not.toContain('nilgiris');
    expect(item.keywords).toContain('kotagiri');
  });

  it("without the farm's weather the Weather result names no place", async () => {
    weatherApi.getFarmWeather.mockRejectedValue(new Error('offline'));
    const tree = await renderHome();
    const item = weatherSearchItem(tree);
    expect(item.subtitle).not.toMatch(/Ooty|Nilgiris|ஊட்டி|நீலகிரி/);
    expect(item.subtitle).not.toMatch(/^\s*·/);
    expect(item.keywords).not.toContain('ooty');
  });

  it('a successful load is not marked unavailable', async () => {
    weatherApi.getFarmWeather.mockResolvedValue(REAL);
    const tree = await renderHome();
    expect(card(tree).props.weather).toEqual(REAL);
    expect(card(tree).props.unavailable).toBe(false);
  });
});
