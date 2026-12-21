import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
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

vi.mock('lottie-react-native', () => ({
  default: 'LottieView',
}));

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
  Icon: 'Icon',
}));

import { authPalette as P } from '../theme';
import type { FarmWeather } from '../api/weather';
import {
  celestialArcPoint,
  FarmerHomeWeatherCard,
  resolveFarmerSkyScene,
} from '../screens/dashboard/FarmerHomeWeatherCard';

function makeNightWeather(): FarmWeather {
  return {
    provider: 'open-meteo-public',
    observedAt: '2026-12-01T16:30:00.000Z', // 22:00 IST
    location: {
      farmName: 'Kolapatti Farm',
      village: 'Ooty, Nilgiris',
      latitude: 11.4102,
      longitude: 76.695,
    },
    current: {
      temperatureC: 13,
      feelsLikeC: 12,
      condition: 'CLEAR_NIGHT',
      humidityPct: 82,
      windKph: 4,
      precipitationChancePct: 0,
    },
    hourly: [
      { at: '2026-12-01T18:30:00.000Z', temperatureC: 11, condition: 'CLEAR_NIGHT' }, // 12:00 AM IST
      { at: '2026-12-02T07:30:00.000Z', temperatureC: 21, condition: 'CLEAR' }, // 1:00 PM IST
    ],
    daily: [
      { date: '2026-12-01', minTempC: 10, maxTempC: 21, condition: 'CLEAR_NIGHT', precipitationMm: 0 },
    ],
  };
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
    .join('|');
}

describe('FarmerHomeWeatherCard & Google-style day/night celestial scene', () => {
  it('resolves accurate sky scenes for morning, afternoon, evening dusk, clear night, and rain', () => {
    // 08:00 IST = 02:30 UTC
    const morning = resolveFarmerSkyScene('CLEAR', '2026-12-01T02:30:00.000Z');
    expect(morning.phase).toBe('morning');
    expect(morning.isNight).toBe(false);
    expect(morning.isDarkSurface).toBe(false);
    expect(morning.topColor).toBe(P.lightGreen50);

    // 13:00 IST = 07:30 UTC
    const afternoon = resolveFarmerSkyScene('PARTLY_CLOUDY', '2026-12-01T07:30:00.000Z');
    expect(afternoon.phase).toBe('afternoon');
    expect(afternoon.isNight).toBe(false);
    expect(afternoon.isDarkSurface).toBe(false);
    expect(afternoon.topColor).toBe(P.mintTintBg);

    // 18:00 IST = 12:30 UTC
    const evening = resolveFarmerSkyScene('PARTLY_CLOUDY', '2026-12-01T12:30:00.000Z');
    expect(evening.phase).toBe('evening');
    expect(evening.isNight).toBe(false);
    expect(evening.isDarkSurface).toBe(false);
    expect(evening.topColor).toBe(P.paleCreamBg);

    // 22:00 IST = 16:30 UTC
    const night = resolveFarmerSkyScene('CLEAR_NIGHT', '2026-12-01T16:30:00.000Z');
    expect(night.phase).toBe('night');
    expect(night.isNight).toBe(true);
    expect(night.isDarkSurface).toBe(true);
    expect(night.topColor).toBe(P.otpInk);

    // Stormy override
    const storm = resolveFarmerSkyScene('THUNDERSTORM', '2026-12-01T07:30:00.000Z');
    expect(storm.isDarkSurface).toBe(true);
    expect(storm.topColor).toBe(P.deepGreen);

    const midArc = celestialArcPoint(0.5);
    expect(midArc).toEqual({ x: 70, y: 17 });
  });

  it('every night variant keeps the clear-night otpInk -> splashDark gradient (no flash when weather loads)', () => {
    const night = '2026-12-01T16:30:00.000Z'; // 22:00 IST
    for (const condition of ['CLEAR_NIGHT', 'CLOUDY', 'FOG', 'RAIN', 'LIGHT_RAIN', 'THUNDERSTORM'] as const) {
      const scene = resolveFarmerSkyScene(condition, night);
      expect(scene.isNight).toBe(true);
      expect(scene.isDarkSurface).toBe(true);
      expect(scene.topColor).toBe(P.otpInk);
      expect(scene.bottomColor).toBe(P.splashDark);
    }
  });

  it('daytime sky colours are unchanged', () => {
    const noon = '2026-12-01T07:30:00.000Z'; // 13:00 IST
    const cases: Array<[Parameters<typeof resolveFarmerSkyScene>[0], string, string, boolean]> = [
      ['CLOUDY', P.sageTintBg, P.green100, false],
      ['FOG', P.sageTintBg, P.green100, false],
      ['RAIN', P.sageTintBg, P.green100, false],
      ['LIGHT_RAIN', P.sageTintBg, P.green100, false],
      ['THUNDERSTORM', P.deepGreen, P.splashDark, true],
    ];
    for (const [condition, top, bottom, dark] of cases) {
      const scene = resolveFarmerSkyScene(condition, noon);
      expect(scene.isNight).toBe(false);
      expect(scene.topColor).toBe(top);
      expect(scene.bottomColor).toBe(bottom);
      expect(scene.isDarkSurface).toBe(dark);
    }
  });

  it('renders night sky for Clear night and interactively switches to day sky when scrubbing hourly forecast', () => {
    const onNavigateToWeather = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <FarmerHomeWeatherCard weather={makeNightWeather()} onNavigateToWeather={onNavigateToWeather} />,
      );
    });

    expect(allText(tree)).toContain('Clear night');
    expect(allText(tree)).toContain('Night Sky');
    expect(tree.root.findByProps({ testID: 'farmerWeather.temperature' }).props.children).toBe('13°');

    // Expand hourly scrubber
    act(() => {
      tree.root.findByProps({ testID: 'farmerWeather.toggleHourly' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'farmerWeather.hourlyStrip' })).toHaveLength(1);

    // Scrub to daytime 1 PM CLEAR slot
    act(() => {
      tree.root.findByProps({ testID: 'farmerWeather.hour.1' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'farmerWeather.temperature' }).props.children).toBe('21°');
    expect(allText(tree)).toContain('Daylight');

    // Snap back to Now
    act(() => {
      tree.root.findByProps({ testID: 'farmerWeather.hour.now' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'farmerWeather.temperature' }).props.children).toBe('13°');
    expect(allText(tree)).toContain('Night Sky');

    // Open 7-day forecast screen
    act(() => {
      tree.root.findByProps({ testID: 'farmerWeather.openForecast' }).props.onPress();
    });
    expect(onNavigateToWeather).toHaveBeenCalledTimes(1);
  });
});
