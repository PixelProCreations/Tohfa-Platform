/**
 * Item 6 (made-up weather), screen side. Once getFarmWeather stops inventing a forecast (see
 * weather_no_fake_data.test.ts), every screen that shows farm weather must say plainly that weather is not
 * available and offer Retry — never a made-up place ("Ooty, Nilgiris"), never "updated 5 min ago" for data
 * that never arrived, and never untranslated English.
 *
 * Covers the Weather screen and the farmer home weather card. The dashboard wiring (card told that the
 * load failed, Retry reloads) is in weather_unavailable_dashboard.test.tsx.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Animated: {
    Value: class MockValue {
      constructor(public val: number) {}
      interpolate() {
        return 0;
      }
    },
    View: 'AnimatedView',
    loop: () => ({ start: () => undefined, stop: () => undefined }),
    sequence: () => ({}),
    timing: () => ({}),
  },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  UIManager: { hasViewManagerConfig: () => false },
  View: 'View',
}));

vi.mock('lottie-react-native', () => ({ default: 'LottieView' }));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  Line: 'Line',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
}));

vi.mock('../screens/dashboard/WeatherLottieHero', () => ({ WeatherLottieHero: 'WeatherLottieHero' }));

const weatherApi = vi.hoisted(() => ({ getFarmWeather: vi.fn() }));
vi.mock('../api/weather', () => weatherApi);

import type { FarmWeather } from '../api/weather';
import { WeatherScreen } from '../screens/dashboard/WeatherScreen';
import { FarmerHomeWeatherCard } from '../screens/dashboard/FarmerHomeWeatherCard';
import { en, setLocale, t } from '../../../i18n/farmer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REAL: FarmWeather = {
  provider: 'openweathermap',
  observedAt: new Date().toISOString(),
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
  alerts: [],
};

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => ([] as unknown[]).concat(n.props.children).join(''))
    .join('|');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

beforeEach(() => {
  weatherApi.getFarmWeather.mockReset();
  setLocale('en');
});

describe('Weather screen: weather not available', () => {
  it('a failed load shows the translated "weather not available" state with Retry, and no made-up place or update time', async () => {
    weatherApi.getFarmWeather.mockRejectedValue(new Error('502'));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<WeatherScreen onNavigateBack={() => undefined} />);
    });
    await flush();

    const error = tree.root.findByType('ErrorState' as never);
    expect(error.props.title).toBe(en['farmer.weather.unavailableTitle']);
    expect(error.props.message).toBe(en['farmer.weather.unavailableMessage']);
    expect(error.props.retryTitle).toBe(en['farmer.common.retry']);
    expect(typeof error.props.onRetry).toBe('function');

    const text = allText(tree);
    expect(text).not.toContain('Ooty');
    expect(text).not.toContain('Nilgiris');
    expect(text).not.toMatch(/updated \d+ min ago/);
  });

  it('Retry loads the weather again and shows the real farm when it arrives', async () => {
    weatherApi.getFarmWeather.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(REAL);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<WeatherScreen onNavigateBack={() => undefined} />);
    });
    await flush();
    expect(weatherApi.getFarmWeather).toHaveBeenCalledTimes(1);

    await act(async () => {
      tree.root.findByType('ErrorState' as never).props.onRetry();
    });
    await flush();

    expect(weatherApi.getFarmWeather).toHaveBeenCalledTimes(2);
    expect(tree.root.findAllByType('ErrorState' as never)).toHaveLength(0);
    expect(allText(tree)).toContain('Green Valley');
  });

  it('the loading text comes from the i18n catalogue (Tamil shown in Tamil)', async () => {
    weatherApi.getFarmWeather.mockReturnValue(new Promise(() => undefined));
    setLocale('ta');
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<WeatherScreen onNavigateBack={() => undefined} />);
    });
    const text = allText(tree);
    expect(text).toContain(t('farmer.weather.loading'));
    expect(t('farmer.weather.loading')).not.toBe(en['farmer.weather.loading']);
    expect(text).not.toContain('Fetching real-time Nilgiris weather');
    expect(text).not.toContain('Ooty');
    act(() => tree.unmount());
  });
});

describe('Farmer home weather card: weather not available', () => {
  it('when the load failed, the card says weather is not available and Retry calls back', () => {
    const onRetry = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<FarmerHomeWeatherCard weather={null} unavailable onRetry={onRetry} />);
    });

    const text = allText(tree);
    expect(text).toContain(en['farmer.dashboard.weather.unavailable']);
    expect(text).not.toContain('Ooty');
    // No placeholder readings that look like data.
    expect(tree.root.findAllByProps({ testID: 'farmerWeather.temperature' })).toHaveLength(0);
    expect(text).not.toContain(en['farmer.dashboard.weather.humidity']);

    const retry = tree.root.findByProps({ testID: 'farmerWeather.retry' });
    expect(allText(tree)).toContain(en['farmer.common.retry']);
    act(() => retry.props.onPress());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('while still loading, the card names no place it does not know', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<FarmerHomeWeatherCard weather={null} />);
    });
    expect(allText(tree)).not.toContain('Ooty');
    expect(tree.root.findAllByProps({ testID: 'farmerWeather.retry' })).toHaveLength(0);
  });

  it('real weather still renders as before (no unavailable message)', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<FarmerHomeWeatherCard weather={REAL} onRetry={() => undefined} />);
    });
    expect(tree.root.findByProps({ testID: 'farmerWeather.temperature' }).props.children).toBe('17°');
    expect(allText(tree)).toContain('Kotagiri');
    expect(allText(tree)).not.toContain(en['farmer.dashboard.weather.unavailable']);
  });
});
