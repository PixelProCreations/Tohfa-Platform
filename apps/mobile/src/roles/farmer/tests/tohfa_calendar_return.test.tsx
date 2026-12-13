/**
 * BR-294: fixes from the independent review of the TOHFA Calendar (owner
 * approved 2026-12-10, "fix it, proceed"; "don't over engineer").
 *  a  Back from a crop restores the month, chip, open lists and tapped day.
 *  b  ...and reuses the lists it had loaded while they are fresh.
 *  c  Events are shown only for the month they were loaded for.
 *  d  Pull-to-refresh ends only when its own three loads have settled.
 *  e  The crop detail tells loading / failed / loaded plantings apart.
 *  f  Touch areas of at least MIN_TOUCH_TARGET.
 *  g  Screen-reader labels of rows, Retry roles, season strip marks.
 *  h  One row per planting; dateless plantings; today on refresh.
 *
 * Same plain-Node + react-test-renderer setup and mocks as
 * tohfa_calendar_crops.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
import { TohfaCalendarCropDetailScreen } from '../screens/dashboard/TohfaCalendarCropDetailScreen';
import {
  buildMonthView,
  mergeOwnPlantings,
  toCalendarCrop,
  type OwnPlanting,
  type TohfaCalendarCropParams,
  type TohfaCalendarReturnState,
} from '../screens/dashboard/tohfaCalendarLogic';
import { itemsByDay } from '../screens/dashboard/tohfaCalendarGrid';
import { TOHFA_CALENDAR_REUSE_MS } from '../screens/dashboard/useTohfaCalendarCrops';
import { withNewestEntryParams } from '../utils/navigationSession';
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import { MIN_TOUCH_TARGET, spacing, typography } from '../theme';
import { t } from '../../../i18n/farmer';
import { DEV_CROP_MASTER, cropId, devCrop } from './tohfaCalendarFixtures';

const SUMMARY_PATH = '/farmers/community/planting-summary';
const FILTERS_PATH = '/farmers/community/planting-filters';
const CROP_MASTER_PATH = '/farmers/me/crop-master';
const PLOTS_PATH = '/farmers/me/diary/plots';
const CALENDAR_PATH = '/farmers/me/calendar';

function farmCrop(id: string, crop: string, status: FarmCropStatus, dates: Partial<FarmCropResponse>): FarmCropResponse {
  const master = DEV_CROP_MASTER.find((c) => c.name === crop)!;
  return {
    id,
    plotId: 'plot-a',
    cropMasterId: master.id,
    cropName: crop,
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    categorySlug: master.categorySlug ?? null,
    categoryName: master.categoryName ?? null,
    status,
    plantedOn: null,
    expectedHarvestOn: null,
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
    ...dates,
  };
}

let GROWING: FarmCropResponse[] = [];
let PLANNED: FarmCropResponse[] = [];
let HARVESTED: FarmCropResponse[] = [];

const DECEMBER_EVENTS = {
  from: '2026-12-01',
  to: '2026-12-31',
  items: [
    { id: 'dec-1', category: 'PLATFORM_EVENT', title: 'December meet', description: null, date: '2026-12-20', metadata: { eventType: 'COMMUNITY_MEET' } },
  ],
};

const EMPTY_SUMMARY = {
  generatedAt: '2026-12-10T00:00:00.000Z',
  filters: { crop: null, month: null, region: null },
  minGroupSize: 5,
  totals: { farmers: 0, totalPlantedKg: 0, crops: 0 },
  byCrop: [],
  other: null,
};
const FILTERS = { minGroupSize: 5, crops: [], months: [], regions: [] };

interface Routes {
  cropMaster?: () => Promise<unknown>;
  plots?: () => Promise<unknown>;
  calendar?: (path: string) => Promise<unknown>;
  stages?: () => Promise<unknown>;
}

function routeApi(routes: Routes = {}): void {
  apiGet.mockImplementation((p: string) => {
    if (p.startsWith(FILTERS_PATH)) return Promise.resolve(FILTERS);
    if (p.startsWith(SUMMARY_PATH)) return Promise.resolve(EMPTY_SUMMARY);
    if (p === CROP_MASTER_PATH) return routes.cropMaster ? routes.cropMaster() : Promise.resolve({ items: DEV_CROP_MASTER });
    if (p === PLOTS_PATH) {
      return routes.plots ? routes.plots() : Promise.resolve({ items: [{ id: 'plot-a', name: 'Zone A', areaAcres: 1 }] });
    }
    if (p.startsWith('/farmers/me/plots/plot-a/crops')) {
      const items = p.includes('status=GROWING') ? GROWING : p.includes('status=PLANNED') ? PLANNED : p.includes('status=HARVESTED') ? HARVESTED : [];
      return Promise.resolve({ items, page: { nextCursor: null, hasMore: false } });
    }
    if (p.startsWith(CALENDAR_PATH)) {
      if (routes.calendar) return routes.calendar(p);
      return Promise.resolve(p.includes('from=2026-12-01') ? DECEMBER_EVENTS : { from: '', to: '', items: [] });
    }
    // Crop detail reads.
    if (p.startsWith('/farmers/me/crop-milestone-templates')) return routes.stages ? routes.stages() : Promise.resolve([]);
    if (p.startsWith('/fair-prices')) return Promise.resolve({ items: [], page: { nextCursor: null, hasMore: false } });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
}

const calls = (prefix: string): string[] =>
  apiGet.mock.calls.map((c) => c[0] as string).filter((p) => p.startsWith(prefix));

function textIn(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let navigated: Array<{ params: TohfaCalendarCropParams; back: TohfaCalendarReturnState }> = [];

async function mount(restore?: TohfaCalendarReturnState): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <TohfaCalendarScreen
        onNavigateBack={() => undefined}
        onNavigateToCropInsight={() => undefined}
        onNavigateToCalendarCrop={(params, back) => navigated.push({ params, back })}
        restore={restore}
      />,
    );
  });
  await settle();
  await settle();
  return tree;
}

async function mountDetail(params: TohfaCalendarCropParams): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TohfaCalendarCropDetailScreen params={params} onNavigateBack={() => undefined} />);
  });
  await settle();
  await settle();
  return tree;
}

const byId = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');

async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => n.props.testID === testID && typeof n.props.onPress === 'function');
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

const monthLabel = (tree: renderer.ReactTestRenderer): string => textIn(byId(tree, 'tohfaCalendar.crops.month.label')[0]!);

type RefreshProps = { refreshing: boolean; onRefresh: () => void };
const refreshProps = (tree: renderer.ReactTestRenderer): RefreshProps =>
  (tree.root.find((n) => n.props.refreshControl !== undefined).props.refreshControl as React.ReactElement<RefreshProps>).props;

/** A promise the test resolves itself. */
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  apiGet.mockReset();
  navigated = [];
  GROWING = [
    farmCrop('fc-tea', 'Tea', 'GROWING', { plantedOn: '2026-10-15', expectedHarvestOn: '2026-12-14' }),
    farmCrop('fc-beans', 'Beans', 'GROWING', { plantedOn: '2026-10-25', expectedHarvestOn: '2026-12-29' }),
  ];
  PLANNED = [farmCrop('fc-radish', 'Radish', 'PLANNED', { plantedOn: '2026-11-01' })];
  HARVESTED = [farmCrop('fc-carrot', 'Carrot', 'HARVESTED', { plantedOn: '2026-08-20', actualHarvestOn: '2026-12-03' })];
  vi.useFakeTimers({ toFake: ['Date'] });
  // 2026-12-10 06:00 UTC = 11:30 in Asia/Kolkata.
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BR-294a/b: Back from a crop puts the farmer where they were', () => {
  it('BR-294a: month, category chip and open lists come back, and BR-294b: nothing is fetched again', async () => {
    routeApi();
    const first = await mount();
    await press(first, 'tohfaCalendar.crops.month.next');
    await press(first, 'tohfaCalendar.crops.cropCategory.vegetables');
    await press(first, 'tohfaCalendar.crops.section.sow.header');
    const sowRow = first.root.findAll(
      (n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crops.row.sow.') && typeof n.type === 'string',
    )[0]!;
    const sowRowId = sowRow.props.testID as string;
    await press(first, sowRowId);
    expect(navigated).toHaveLength(1);
    const back = navigated[0]!.back;
    act(() => first.unmount());

    apiGet.mockClear();
    const restored = await mount(back);
    expect(monthLabel(restored)).toBe('January 2027');
    expect(byId(restored, 'tohfaCalendar.crops.cropCategory.vegetables')[0]!.props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(byId(restored, 'tohfaCalendar.crops.section.sow.body')).toHaveLength(1);
    expect(byId(restored, 'tohfaCalendar.crops.section.harvest.body')).toHaveLength(0);
    expect(byId(restored, sowRowId)).toHaveLength(1);
    // BR-294b: the crop master, the plots and January's events are reused.
    expect(calls(CROP_MASTER_PATH)).toHaveLength(0);
    expect(calls(PLOTS_PATH)).toHaveLength(0);
    expect(calls(CALENDAR_PATH)).toHaveLength(0);
  });

  it('BR-294a: a tapped day comes back with its day list', async () => {
    routeApi();
    const first = await mount();
    await press(first, 'tohfaCalendar.crops.grid.cell.2026-12-14');
    await press(first, 'tohfaCalendar.crops.day.own.fc-tea');
    const back = navigated[0]!.back;
    act(() => first.unmount());

    const restored = await mount(back);
    expect(byId(restored, 'tohfaCalendar.crops.day')).toHaveLength(1);
    expect(byId(restored, 'tohfaCalendar.crops.day.own.fc-tea')).toHaveLength(1);
  });

  it('BR-294b: after TOHFA_CALENDAR_REUSE_MS the place comes back but the lists are fetched again', async () => {
    routeApi();
    const first = await mount();
    await press(first, 'tohfaCalendar.crops.month.next');
    await press(first, 'tohfaCalendar.crops.section.sow.header');
    const sowRow = first.root.findAll(
      (n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crops.row.sow.') && typeof n.type === 'string',
    )[0]!;
    await press(first, sowRow.props.testID as string);
    const back = navigated[0]!.back;
    act(() => first.unmount());

    vi.setSystemTime(new Date(Date.now() + TOHFA_CALENDAR_REUSE_MS));
    apiGet.mockClear();
    const restored = await mount(back);
    expect(monthLabel(restored)).toBe('January 2027');
    expect(calls(CROP_MASTER_PATH)).toHaveLength(1);
    expect(calls(PLOTS_PATH).length).toBeGreaterThan(0);
    expect(calls(CALENDAR_PATH)).toEqual([`${CALENDAR_PATH}?from=2027-01-01&to=2027-01-31`]);
  });

  it('BR-294b: plantings that were still loading when the crop opened are fetched on Back', async () => {
    const plots = deferred<unknown>();
    routeApi({ plots: () => plots.promise });
    const first = await mount();
    await press(first, 'tohfaCalendar.crops.section.sow.header');
    await press(first, `tohfaCalendar.crops.row.sow.${cropId('Carrot')}`);
    const back = navigated[0]!.back;
    expect(back.plantings).toBeNull();
    expect(back.crops).not.toBeNull();
    act(() => first.unmount());

    routeApi();
    apiGet.mockClear();
    const restored = await mount(back);
    expect(calls(CROP_MASTER_PATH)).toHaveLength(0);
    expect(calls(PLOTS_PATH).length).toBeGreaterThan(0);
    expect(byId(restored, 'tohfaCalendar.crops.own.fc-tea')).toHaveLength(1);
  });

  it('BR-294a: the history entry of the calendar gets the return state; other entries are left alone', () => {
    const back = { ym: { year: 2027, month: 1 } } as unknown as TohfaCalendarReturnState;
    const history = [{ screen: 'MainTabs', params: {} }, { screen: 'TohfaCalendar', params: {} }];
    expect(withNewestEntryParams(history, 'TohfaCalendar', { restore: back })).toEqual([
      { screen: 'MainTabs', params: {} },
      { screen: 'TohfaCalendar', params: { restore: back } },
    ]);
    expect(withNewestEntryParams(history.slice(0, 1), 'TohfaCalendar', { restore: back })).toEqual([{ screen: 'MainTabs', params: {} }]);
  });
});

describe('BR-294c/d: events per month, and refresh that ends when its loads end', () => {
  it('BR-294c: during a refresh, a new month shows loading, never the previous month\'s events', async () => {
    const master = deferred<unknown>();
    let refreshing = false;
    routeApi({
      cropMaster: () => (refreshing ? master.promise : Promise.resolve({ items: DEV_CROP_MASTER })),
      calendar: (p) => (p.includes('from=2027-01-01') ? new Promise(() => undefined) : Promise.resolve(DECEMBER_EVENTS)),
    });
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.event.dec-1')).toHaveLength(1);

    refreshing = true;
    await act(async () => {
      refreshProps(tree).onRefresh();
    });
    await settle();
    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(monthLabel(tree)).toBe('January 2027');
    expect(byId(tree, 'tohfaCalendar.crops.event.dec-1')).toHaveLength(0);
    const events = byId(tree, 'tohfaCalendar.crops.section.events')[0]!;
    expect(events.findAllByType('ActivityIndicator' as unknown as React.ElementType)).toHaveLength(1);
  });

  it('BR-294d: a month change during a refresh does not stop the spinner before the crop master answers', async () => {
    const master = deferred<unknown>();
    let refreshing = false;
    routeApi({ cropMaster: () => (refreshing ? master.promise : Promise.resolve({ items: DEV_CROP_MASTER })) });
    const tree = await mount();

    refreshing = true;
    await act(async () => {
      refreshProps(tree).onRefresh();
    });
    await settle();
    await settle();
    // Plantings and December's events have answered; the crop master has not.
    expect(refreshProps(tree).refreshing).toBe(true);
    await press(tree, 'tohfaCalendar.crops.month.next');
    await settle();
    expect(refreshProps(tree).refreshing).toBe(true);

    await act(async () => {
      master.resolve({ items: DEV_CROP_MASTER });
    });
    await settle();
    expect(refreshProps(tree).refreshing).toBe(false);
  });
});

describe('BR-294e: the crop detail tells loading, failed and loaded plantings apart', () => {
  const beansParams = (overrides: Partial<TohfaCalendarCropParams>): TohfaCalendarCropParams => ({
    crop: toCalendarCrop(devCrop('Beans')),
    ym: { year: 2026, month: 12 },
    plantings: [],
    plantingsState: 'ready',
    ...overrides,
  });

  it('BR-294e: plantings still loading show a loading placeholder, not the error, then the rows when they arrive', async () => {
    const plots = deferred<unknown>();
    routeApi({ plots: () => plots.promise });
    const tree = await mountDetail(beansParams({ plantingsState: 'loading' }));
    const own = byId(tree, 'tohfaCalendar.crop.own')[0]!;
    expect(textIn(own)).not.toContain(t('farmer.tohfaCalendar.crops.ownLoadError'));
    expect(byId(tree, 'tohfaCalendar.crop.own.loading')).toHaveLength(1);

    await act(async () => {
      plots.resolve({ items: [{ id: 'plot-a', name: 'Zone A', areaAcres: 1 }] });
    });
    await settle();
    await settle();
    expect(byId(tree, 'tohfaCalendar.crop.own.loading')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crop.own.fc-beans')).toHaveLength(1);
  });

  it('BR-294e: failed plantings show the error with a Retry button that loads them', async () => {
    let fail = true;
    routeApi({
      plots: () => (fail ? Promise.reject(new Error('down')) : Promise.resolve({ items: [{ id: 'plot-a', name: 'Zone A', areaAcres: 1 }] })),
    });
    const tree = await mountDetail(beansParams({ plantingsState: 'error' }));
    expect(textIn(byId(tree, 'tohfaCalendar.crop.own')[0]!)).toContain(t('farmer.tohfaCalendar.crops.ownLoadError'));
    const retry = byId(tree, 'tohfaCalendar.crop.own.retry')[0]!;
    expect(retry.props.accessibilityRole).toBe('button');

    fail = false;
    await press(tree, 'tohfaCalendar.crop.own.retry');
    await settle();
    expect(byId(tree, 'tohfaCalendar.crop.own.fc-beans')).toHaveLength(1);
  });

  it('BR-294e: loaded plantings are used as handed over, with no request', async () => {
    routeApi();
    const planting = toOwnPlantingFixture('fc-beans', 'Beans');
    const tree = await mountDetail(beansParams({ plantings: [planting] }));
    expect(byId(tree, 'tohfaCalendar.crop.own.fc-beans')).toHaveLength(1);
    expect(calls(PLOTS_PATH)).toHaveLength(0);
  });
});

function toOwnPlantingFixture(id: string, crop: string, over: Partial<OwnPlanting> = {}): OwnPlanting {
  return {
    farmCropId: id,
    cropMasterId: cropId(crop),
    cropName: crop,
    cropNameTa: null,
    categorySlug: null,
    categoryName: null,
    plotName: 'Zone A',
    status: 'GROWING',
    plantedOn: '2026-10-25',
    expectedHarvestOn: '2026-12-29',
    actualHarvestOn: null,
    cropImageUrl: null,
    ...over,
  };
}

describe('BR-294f: touch areas reach MIN_TOUCH_TARGET', () => {
  const area = (node: ReactTestInstance, height: number): number => {
    const slop = (node.props.hitSlop ?? {}) as { top?: number; bottom?: number };
    return height + (slop.top ?? 0) + (slop.bottom ?? 0);
  };

  it('BR-294f: month buttons, "This month", "Show whole month", Retry and day cells', async () => {
    routeApi({ calendar: () => Promise.reject(new Error('down')) });
    const tree = await mount();
    for (const id of ['tohfaCalendar.crops.month.prev', 'tohfaCalendar.crops.month.next']) {
      const node = byId(tree, id)[0]!;
      const style = (node.props.style as Array<Record<string, number> | false>)[0] as Record<string, number>;
      expect(area(node, style['height']!), id).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
      const slop = node.props.hitSlop as { left: number; right: number };
      expect(style['width']! + slop.left + slop.right, id).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    }

    // Chips: at least font size + padding tall, plus the slop.
    await press(tree, 'tohfaCalendar.crops.month.next');
    const today = byId(tree, 'tohfaCalendar.crops.month.today')[0]!;
    const chipStyle = today.props.style as Record<string, number>;
    expect(area(today, typography.bodySmall + 2 * chipStyle['paddingVertical']!)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    await press(tree, 'tohfaCalendar.crops.month.today');

    const retry = byId(tree, 'tohfaCalendar.crops.events.retry')[0]!;
    expect((retry.props.style as Record<string, number>)['minHeight']).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);

    const cell = byId(tree, 'tohfaCalendar.crops.grid.cell.2026-12-14')[0]!;
    const cellStyle = (cell.props.style as Array<Record<string, number> | false>)[0] as Record<string, number>;
    expect(cellStyle['minHeight']).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    const cellSlop = cell.props.hitSlop as { left: number; right: number };
    // Half the column gap on each side: the whole gap, so no two cells overlap.
    expect(cellSlop.left + cellSlop.right).toBe(spacing.xs);

    await press(tree, 'tohfaCalendar.crops.grid.cell.2026-12-14');
    const showMonth = byId(tree, 'tohfaCalendar.crops.day.showMonth')[0]!;
    expect(area(showMonth, typography.bodySmall + 2 * (showMonth.props.style as Record<string, number>)['paddingVertical']!)).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET,
    );
  });

  it('BR-294f: the crop master Retry and the detail back button', async () => {
    routeApi({ cropMaster: () => Promise.reject(new Error('boom')) });
    const tree = await mount();
    const retry = byId(tree, 'tohfaCalendar.crops.retry')[0]!;
    expect((retry.props.style as Record<string, number>)['minHeight']).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);

    routeApi();
    const detail = await mountDetail({ crop: toCalendarCrop(devCrop('Beans')), ym: { year: 2026, month: 12 }, plantings: [], plantingsState: 'ready' });
    const backButton = detail.root.find(
      (n) => n.props.accessibilityLabel === t('farmer.common.back') && typeof n.props.onPress === 'function',
    );
    const style = backButton.props.style as Record<string, number>;
    expect(area(backButton, style['height']!)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
  });
});

describe('BR-294g: screen-reader labels, Retry roles and strip marks', () => {
  it('BR-294g: a crop row is read with name, category, sowing and harvest months and days to harvest', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    const label = byId(tree, `tohfaCalendar.crops.row.sow.${cropId('Carrot')}`)[0]!.props.accessibilityLabel as string;
    expect(label).toContain('Carrot');
    expect(label).toContain('Sow: Sep – Mar');
    expect(label).toContain('Harvest: Jan – Jul');
    expect(label).toContain(t('farmer.tohfaCalendar.crops.days.single', { days: 110 }));
  });

  it('BR-294g: an own row is read with plot, status and the harvest date, with "estimated"', async () => {
    routeApi();
    const tree = await mount();
    const label = byId(tree, 'tohfaCalendar.crops.own.fc-radish')[0]!.props.accessibilityLabel as string;
    expect(label).toContain('Radish');
    expect(label).toContain('Zone A');
    expect(label).toContain(t('farmer.crops.status.planned'));
    expect(label).toContain(t('farmer.tohfaCalendar.crops.own.harvestEstimated', { date: '16 Dec' }));
  });

  it('BR-294g: Retry buttons have the button role', async () => {
    routeApi({
      plots: () => Promise.reject(new Error('down')),
      calendar: () => Promise.reject(new Error('down')),
    });
    const tree = await mount();
    for (const id of ['tohfaCalendar.crops.own.retry', 'tohfaCalendar.crops.events.retry']) {
      expect(byId(tree, id)[0]!.props.accessibilityRole, id).toBe('button');
    }
    await press(tree, 'tohfaCalendar.crops.grid.cell.2026-12-14');
    for (const id of ['tohfaCalendar.crops.day.own.retry', 'tohfaCalendar.crops.day.events.retry']) {
      expect(byId(tree, id)[0]!.props.accessibilityRole, id).toBe('button');
    }

    routeApi({ cropMaster: () => Promise.reject(new Error('boom')) });
    const failed = await mount();
    expect(byId(failed, 'tohfaCalendar.crops.retry')[0]!.props.accessibilityRole).toBe('button');
  });

  it('BR-294g: the season strip marks sowing with a bar and harvest with a dot, not only by colour', async () => {
    routeApi();
    const tree = await mountDetail({ crop: toCalendarCrop(devCrop('Beans')), ym: { year: 2026, month: 12 }, plantings: [], plantingsState: 'ready' });
    const marks = (kind: 'sow' | 'harvest'): number[] =>
      [...Array(12).keys()].map((i) => i + 1).filter((m) => byId(tree, `tohfaCalendar.strip.mark.${kind}.${m}`).length === 1);
    expect(marks('sow')).toEqual([3, 4, 5, 6, 9, 10]);
    expect(marks('harvest')).toEqual([5, 6, 7, 8, 11, 12]);
    const sowStyle = byId(tree, 'tohfaCalendar.strip.mark.sow.3')[0]!.props.style as Record<string, number>;
    const harvestStyle = byId(tree, 'tohfaCalendar.strip.mark.harvest.5')[0]!.props.style as Record<string, number>;
    // Different shapes: a bar (wider than tall) and a round dot (as wide as tall).
    expect(sowStyle['width']).toBeGreaterThan(sowStyle['height']!);
    expect(harvestStyle['width']).toBe(harvestStyle['height']);
    expect(byId(tree, 'tohfaCalendar.strip.legend.sow')).toHaveLength(1);
    expect(byId(tree, 'tohfaCalendar.strip.legend.harvest')).toHaveLength(1);
  });
});

describe('BR-294h: one row per planting, dateless plantings, today on refresh', () => {
  it('BR-294h: a planting returned as both GROWING and HARVESTED is listed and counted once', async () => {
    GROWING = [...GROWING, farmCrop('fc-carrot', 'Carrot', 'GROWING', { plantedOn: '2026-08-20', expectedHarvestOn: '2026-12-03' })];
    routeApi();
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.own.fc-carrot')).toHaveLength(1);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.section.own.count')[0]!)).toBe('4');
  });

  it('BR-294h: mergeOwnPlantings keeps the HARVESTED copy of a planting returned twice', () => {
    const growing = toOwnPlantingFixture('fc-1', 'Beans');
    const harvested = toOwnPlantingFixture('fc-1', 'Beans', { status: 'HARVESTED', actualHarvestOn: '2026-12-01' });
    const other = toOwnPlantingFixture('fc-2', 'Tea');
    expect(mergeOwnPlantings([growing, other], [harvested])).toEqual([other, harvested]);
  });

  it('BR-294h: a live planting with no harvest date (crop no longer in the crop master) is listed in today\'s month as "No harvest date yet"', async () => {
    const retired = { ...toOwnPlantingFixture('fc-old', 'Beans'), cropMasterId: 'retired-crop', expectedHarvestOn: null };
    const crops = DEV_CROP_MASTER.map(toCalendarCrop);
    const december = buildMonthView({ crops, plantings: [retired], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(december.yourHarvests).toEqual([{ planting: retired, date: null, estimated: false }]);
    const january = buildMonthView({ crops, plantings: [retired], ym: { year: 2027, month: 1 }, today: '2026-12-10', category: null });
    expect(january.yourHarvests).toEqual([]);
    // No grid day carries it.
    expect(itemsByDay({ ym: { year: 2026, month: 12 }, harvests: december.yourHarvests, events: [] }).size).toBe(0);
    // FAILED stays hidden.
    const failed = buildMonthView({ crops, plantings: [{ ...retired, status: 'FAILED' }], ym: { year: 2026, month: 12 }, today: '2026-12-10', category: null });
    expect(failed.yourHarvests).toEqual([]);

    GROWING = [{ ...farmCrop('fc-old', 'Beans', 'GROWING', { plantedOn: '2026-10-25' }), cropMasterId: 'retired-crop' }];
    routeApi();
    const tree = await mount();
    const row = byId(tree, 'tohfaCalendar.crops.own.fc-old')[0]!;
    expect(textIn(row)).toContain(t('farmer.tohfaCalendar.crops.own.noDate'));
  });

  it('BR-294h: pull-to-refresh after midnight in India moves "today" to the new day', async () => {
    routeApi();
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.grid.cell.2026-12-10')[0]!.findAll((n) => n.props.testID === 'tohfaCalendar.crops.grid.today')).not.toHaveLength(0);

    // 2026-12-10 18:40 UTC = 00:10 on 11 Dec in Asia/Kolkata.
    vi.setSystemTime(new Date('2026-12-10T18:40:00.000Z'));
    await act(async () => {
      refreshProps(tree).onRefresh();
    });
    await settle();
    await settle();
    expect(byId(tree, 'tohfaCalendar.crops.grid.cell.2026-12-11')[0]!.findAll((n) => n.props.testID === 'tohfaCalendar.crops.grid.today')).not.toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.grid.cell.2026-12-10')[0]!.findAll((n) => n.props.testID === 'tohfaCalendar.crops.grid.today')).toHaveLength(0);
  });
});
