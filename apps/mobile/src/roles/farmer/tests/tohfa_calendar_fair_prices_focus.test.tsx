/**
 * BR-07 (owner request 2026-12-16): the farmer home "Fair Prices" quick button
 * opens the TOHFA Calendar on its Fair prices section. The calendar screen takes
 * `focusFairPrices`: when set it scrolls to the section once the section has a
 * position, and keeps following it while the sections above it finish loading,
 * until the farmer scrolls themselves. Without it the calendar opens at the top.
 *
 * Same plain-Node + react-test-renderer setup as tohfa_calendar_accordion.test.tsx.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    flatten: (s: unknown) => s,
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet } };
});

import { TohfaCalendarScreen } from '../screens/dashboard/TohfaCalendarScreen';
import { DEV_CROP_MASTER } from './tohfaCalendarFixtures';

const EMPTY_SUMMARY = {
  generatedAt: '2026-12-10T00:00:00.000Z',
  filters: { crop: null, month: null, region: null },
  minGroupSize: 5,
  totals: { farmers: 0, totalPlantedKg: 0, crops: 0 },
  byCrop: [],
  other: null,
};

function routeApi(): void {
  apiGet.mockImplementation((p: string) => {
    if (p.startsWith('/farmers/community/planting-filters')) return Promise.resolve({ minGroupSize: 5, crops: [], months: [], regions: [] });
    if (p.startsWith('/farmers/community/planting-summary')) return Promise.resolve(EMPTY_SUMMARY);
    if (p === '/farmers/me/crop-master') return Promise.resolve({ items: DEV_CROP_MASTER });
    if (p === '/farmers/me/diary/plots') return Promise.resolve({ items: [] });
    if (p.startsWith('/farmers/me/calendar')) return Promise.resolve({ from: '', to: '', items: [] });
    if (p.startsWith('/fair-prices')) return Promise.resolve({ items: [], page: { nextCursor: null, hasMore: false } });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const scrollTo = vi.fn();

async function mount(focusFairPrices: boolean | undefined): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <TohfaCalendarScreen
        onNavigateBack={() => undefined}
        onNavigateToCropInsight={() => undefined}
        onNavigateToCalendarCrop={() => undefined}
        {...(focusFairPrices === undefined ? {} : { focusFairPrices })}
      />,
      // The host ScrollView has no instance in plain Node; hand it a scrollTo to record.
      { createNodeMock: () => ({ scrollTo }) },
    );
  });
  await settle();
  await settle();
  return tree;
}

const marker = (tree: renderer.ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => n.props.testID === 'tohfaCalendar.fairPrices.anchor' && typeof n.type === 'string');
const layout = async (node: ReactTestInstance, y: number): Promise<void> => {
  await act(async () => {
    (node.props as { onLayout: (e: unknown) => void }).onLayout({ nativeEvent: { layout: { x: 0, y, width: 300, height: 400 } } });
  });
};

beforeEach(() => {
  apiGet.mockReset();
  scrollTo.mockReset();
  routeApi();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

describe('BR-07: the calendar opens on Fair prices when asked', () => {
  it('BR-07: with focusFairPrices it scrolls to the section, and follows it when the content above grows', async () => {
    const tree = await mount(true);
    // The Fair prices list is open (it starts open), so the farmer lands on the prices.
    expect(tree.root.findAll((n) => n.props.testID === 'tohfaCalendar.fairPrices.body' && typeof n.type === 'string')).toHaveLength(1);
    await layout(marker(tree), 900);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 900, animated: false });
    await layout(marker(tree), 1300);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1300, animated: false });
  });

  it('BR-07: once the farmer scrolls the screen themselves it stops following', async () => {
    const tree = await mount(true);
    await layout(marker(tree), 900);
    const scroller = tree.root.find((n) => String(n.type) === 'ScrollView' && typeof n.props.onScrollBeginDrag === 'function');
    await act(async () => {
      (scroller.props as { onScrollBeginDrag: () => void }).onScrollBeginDrag();
    });
    scrollTo.mockClear();
    await layout(marker(tree), 1300);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('BR-07: without focusFairPrices the calendar stays at the top', async () => {
    const tree = await mount(undefined);
    await layout(marker(tree), 900);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
