/**
 * BR-292d / BR-292e (owner request 2026-12-10, "we need calendar view"): the
 * month grid of the TOHFA Calendar crop section. 42 day cells for the month the
 * BR-290 picker holds, today highlighted, a harvest dot on the farmer's own
 * harvest days (Kamala Jogi's Tea 14 Dec and Beans 29 Dec), an event ring on
 * TOHFA event days (25 / 28 / 30 Oct 2026), and a day list when a day is tapped.
 *
 * Same plain-Node + react-test-renderer setup and mocks as
 * tohfa_calendar_crops.test.tsx (only the host components the screen's tests
 * already mock).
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
import type { TohfaCalendarCropParams } from '../screens/dashboard/tohfaCalendarLogic';
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import { t } from '../../../i18n/farmer';
import { DEV_CROP_MASTER, cropId } from './tohfaCalendarFixtures';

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
    cropImageUrl: master.imageUrl ?? null,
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

// Kamala Jogi's dev plantings (brief 19 owner test plan step 2).
const GROWING = [
  farmCrop('fc-tea', 'Tea', 'GROWING', { plantedOn: '2026-10-15', expectedHarvestOn: '2026-12-14' }),
  farmCrop('fc-beans', 'Beans', 'GROWING', { plantedOn: '2026-10-25', expectedHarvestOn: '2026-12-29' }),
];
// No expected date: planted 1 Nov + Radish's 45 days = 16 Dec, estimated.
const PLANNED = [farmCrop('fc-radish', 'Radish', 'PLANNED', { plantedOn: '2026-11-01' })];

const OCTOBER_EVENTS = {
  from: '2026-10-01',
  to: '2026-10-31',
  items: [
    { id: 'harvest-x', category: 'CROP_HARVEST', title: 'Harvest: Beans', description: null, date: '2026-10-20', metadata: {} },
    { id: 'platform-3', category: 'PLATFORM_EVENT', title: 'Organic training', description: null, date: '2026-10-30', metadata: { eventType: 'TRAINING', startTime: null, endTime: null, locationName: null } },
    { id: 'platform-1', category: 'PLATFORM_EVENT', title: 'Soil workshop', description: 'Bring a soil sample', date: '2026-10-25', metadata: { eventType: 'WORKSHOP', startTime: '10:00:00', endTime: '12:30:00', locationName: 'Ooty' } },
    { id: 'platform-2', category: 'PLATFORM_EVENT', title: 'Farmers market', description: null, date: '2026-10-28', metadata: { eventType: 'MARKET_DAY', startTime: '08:00:00', endTime: null, locationName: 'Coonoor' } },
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
      const items = p.includes('status=GROWING') ? GROWING : p.includes('status=PLANNED') ? PLANNED : [];
      return Promise.resolve({ items, page: { nextCursor: null, hasMore: false } });
    }
    if (p.startsWith(CALENDAR_PATH)) {
      return Promise.resolve(p.includes('from=2026-10-01') ? OCTOBER_EVENTS : { from: '', to: '', items: [] });
    }
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
}

function textIn(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let navigated: TohfaCalendarCropParams[] = [];

async function mount(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <TohfaCalendarScreen
        onNavigateBack={() => undefined}
        onNavigateToCropInsight={() => undefined}
        onNavigateToCalendarCrop={(params) => navigated.push(params)}
      />,
    );
  });
  await settle();
  await settle();
  return tree;
}

const byId = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');

const withPrefix = (tree: renderer.ReactTestRenderer, prefix: string): string[] =>
  tree.root
    .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith(prefix) && typeof n.type === 'string')
    .map((n) => (n.props.testID as string).slice(prefix.length));

async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => n.props.testID === testID && typeof n.props.onPress === 'function');
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

const CELL = 'tohfaCalendar.crops.grid.cell.';
const cell = (tree: renderer.ReactTestRenderer, iso: string): ReactTestInstance => byId(tree, `${CELL}${iso}`)[0]!;
const label = (tree: renderer.ReactTestRenderer, iso: string): string => cell(tree, iso).props.accessibilityLabel as string;

const items = (count: number): string =>
  count === 0
    ? t('farmer.tohfaCalendar.crops.grid.items.none')
    : count === 1
      ? t('farmer.tohfaCalendar.crops.grid.items.one')
      : t('farmer.tohfaCalendar.crops.grid.items.many', { count });

beforeEach(() => {
  apiGet.mockReset();
  navigated = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  // 2026-12-10 06:00 UTC = 11:30 in Asia/Kolkata.
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BR-292d: the month grid', () => {
  it('BR-292d: December 2026 draws 42 cells, Sunday first, with the weekday headings', async () => {
    routeApi();
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.grid')).toHaveLength(1);
    const cells = withPrefix(tree, CELL);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toBe('2026-11-29');
    expect(cells[2]).toBe('2026-12-01');
    expect(cells[41]).toBe('2027-01-09');
    const headings = withPrefix(tree, 'tohfaCalendar.crops.grid.weekday.');
    expect(headings).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.grid.weekday.0')[0]!)).toBe(t('farmer.weather.dayShort.sun'));
    expect(textIn(byId(tree, 'tohfaCalendar.crops.grid.weekday.6')[0]!)).toBe(t('farmer.weather.dayShort.sat'));
    expect(textIn(cell(tree, '2026-12-29'))).toContain('29');
    // Neighbouring months' days are shown but cannot be tapped.
    expect(cell(tree, '2026-11-29').props.onPress).toBeUndefined();
    expect(typeof cell(tree, '2026-12-01').props.onPress).toBe('function');
  });

  it('BR-292d: February 2028 (leap) draws 42 cells with 29 February', async () => {
    vi.setSystemTime(new Date('2028-02-10T06:00:00.000Z'));
    routeApi();
    const tree = await mount();
    const cells = withPrefix(tree, CELL);
    expect(cells).toHaveLength(42);
    expect(cells).toContain('2028-02-29');
    expect(cells[0]).toBe('2028-01-30');
    expect(cells[41]).toBe('2028-03-11');
    expect(typeof cell(tree, '2028-02-29').props.onPress).toBe('function');
  });

  it('BR-292d: today (10 Dec 2026, Asia/Kolkata) is highlighted and says so', async () => {
    routeApi();
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.grid.today')).toHaveLength(1);
    expect(label(tree, '2026-12-10')).toBe(
      t('farmer.tohfaCalendar.crops.grid.a11yToday', {
        date: t('farmer.tohfaCalendar.crops.day.title', { weekday: t('farmer.weather.dayFull.thu'), date: '10 Dec 2026' }),
        items: items(0),
      }),
    );
    // Any other day uses the plain label.
    expect(label(tree, '2026-12-11')).toBe(
      t('farmer.tohfaCalendar.crops.grid.a11yDay', {
        date: t('farmer.tohfaCalendar.crops.day.title', { weekday: t('farmer.weather.dayFull.fri'), date: '11 Dec 2026' }),
        items: items(0),
      }),
    );
    // The today box sits inside the 10 Dec cell.
    expect(cell(tree, '2026-12-10').findAll((n) => n.props.testID === 'tohfaCalendar.crops.grid.today')).toHaveLength(1);
  });

  it('BR-292d: harvest dots on 14 and 29 Dec 2026 (Tea, Beans) and the estimated Radish on 16 Dec, nothing else', async () => {
    routeApi();
    const tree = await mount();
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.harvest.').sort()).toEqual(['2026-12-14', '2026-12-16', '2026-12-29']);
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.event.')).toEqual([]);
    // Sowing is month-level: no sow marker on any day.
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.sow')).toEqual([]);
    expect(label(tree, '2026-12-29')).toBe(
      t('farmer.tohfaCalendar.crops.grid.a11yDay', {
        date: t('farmer.tohfaCalendar.crops.day.title', { weekday: t('farmer.weather.dayFull.tue'), date: '29 Dec 2026' }),
        items: items(1),
      }),
    );
    expect(label(tree, '2026-12-01')).toContain(items(0));
  });

  it('BR-292d: event rings on 25, 28 and 30 Oct 2026, told apart from harvest dots by shape', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.month.prev');
    await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.event.').sort()).toEqual(['2026-10-25', '2026-10-28', '2026-10-30']);
    // The CROP_HARVEST item of 20 Oct is not an event.
    expect(byId(tree, 'tohfaCalendar.crops.grid.mark.event.2026-10-20')).toHaveLength(0);
    const ring = byId(tree, 'tohfaCalendar.crops.grid.mark.event.2026-10-25')[0]!;
    // A ring: a border and no fill; the harvest dot (legend) is filled and has no border.
    const ringStyle = Object.assign({}, ...[ring.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    expect(ringStyle['borderWidth']).toBeGreaterThan(0);
    expect(ringStyle['backgroundColor']).toBe('transparent');
    const dot = byId(tree, 'tohfaCalendar.crops.grid.legend.harvest')[0]!;
    const dotStyle = Object.assign({}, ...[dot.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    expect(dotStyle['borderWidth']).toBeUndefined();
    expect(dotStyle['backgroundColor']).not.toBe('transparent');
    expect(label(tree, '2026-10-25')).toContain(items(1));
  });

  it('BR-292d: the grid ignores the category chip (Fruits still shows the Beans harvest day)', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.cropCategory.fruits');
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.harvest.')).toContain('2026-12-29');
  });

  it('BR-292d: changing the month through the picker redraws the grid', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.month.next');
    const cells = withPrefix(tree, CELL);
    expect(cells).toHaveLength(42);
    // 1 Jan 2027 is a Friday: 27-31 Dec lead, dimmed and not tappable.
    expect(cells.slice(0, 6)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
    expect(cell(tree, '2026-12-29').props.onPress).toBeUndefined();
    // The neighbouring month's day carries no marker, and today is not in January.
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.harvest.')).toEqual([]);
    expect(byId(tree, 'tohfaCalendar.crops.grid.today')).toHaveLength(0);
  });
});

describe('BR-292e: tapping a day', () => {
  it('BR-292e: shows that day\'s harvest in place of the month lists, and the row opens the crop detail', async () => {
    routeApi();
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.section.sow')).toHaveLength(1);
    await press(tree, `${CELL}2026-12-29`);

    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(1);
    expect(byId(tree, 'tohfaCalendar.crops.section.sow')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.section.harvest')).toHaveLength(0);
    const day = textIn(byId(tree, 'tohfaCalendar.crops.day')[0]!);
    expect(day).toContain(t('farmer.tohfaCalendar.crops.day.title', { weekday: t('farmer.weather.dayFull.tue'), date: '29 Dec 2026' }));
    expect(withPrefix(tree, 'tohfaCalendar.crops.day.own.')).toEqual(['fc-beans']);
    const beans = textIn(byId(tree, 'tohfaCalendar.crops.day.own.fc-beans')[0]!);
    expect(beans).toContain('Beans');
    expect(beans).toContain('Zone A');
    expect(beans).toContain(t('farmer.tohfaCalendar.crops.own.harvest', { date: '29 Dec' }));
    // The crop picture.
    expect(
      byId(tree, 'tohfaCalendar.crops.day.own.fc-beans')[0]!.findAllByType('Image' as unknown as React.ElementType).map((i) => i.props.source),
    ).toEqual([{ uri: `https://img.test/${cropId('Beans')}.png` }]);
    expect(cell(tree, '2026-12-29').props.accessibilityState).toEqual({ selected: true });

    await press(tree, 'tohfaCalendar.crops.day.own.fc-beans');
    expect(navigated).toHaveLength(1);
    expect(navigated[0]!.crop.id).toBe(cropId('Beans'));
    expect(navigated[0]!.ym).toEqual({ year: 2026, month: 12 });
  });

  it('BR-292e: an estimated harvest says so in the day list', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, `${CELL}2026-12-16`);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.day.own.fc-radish')[0]!)).toContain(
      t('farmer.tohfaCalendar.crops.own.harvestEstimated', { date: '16 Dec' }),
    );
  });

  it('BR-292e: tapping the same day again returns to the month lists', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, `${CELL}2026-12-14`);
    expect(withPrefix(tree, 'tohfaCalendar.crops.day.own.')).toEqual(['fc-tea']);
    await press(tree, `${CELL}2026-12-14`);
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.section.sow')).toHaveLength(1);
    expect(cell(tree, '2026-12-14').props.accessibilityState).toEqual({ selected: false });
  });

  it('BR-292e: an empty day shows the short message, and "Show whole month" returns', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, `${CELL}2026-12-10`);
    expect(byId(tree, 'tohfaCalendar.crops.day.empty')).toHaveLength(1);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.day.empty')[0]!)).toBe(t('farmer.tohfaCalendar.crops.day.empty'));
    await press(tree, 'tohfaCalendar.crops.day.showMonth');
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.section.harvest')).toHaveLength(1);
  });

  it('BR-292e: an event day lists the event with its time and place', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.month.prev');
    await press(tree, 'tohfaCalendar.crops.month.prev');
    await press(tree, `${CELL}2026-10-25`);
    expect(withPrefix(tree, 'tohfaCalendar.crops.day.event.')).toEqual(['platform-1']);
    const workshop = textIn(byId(tree, 'tohfaCalendar.crops.day.event.platform-1')[0]!);
    expect(workshop).toContain('Soil workshop');
    expect(workshop).toContain(t('farmer.tohfaCalendar.eventType.WORKSHOP'));
    expect(workshop).toContain(t('farmer.tohfaCalendar.crops.event.time', { start: '10:00', end: '12:30' }));
    expect(workshop).toContain('Ooty');

    await press(tree, `${CELL}2026-10-28`);
    expect(withPrefix(tree, 'tohfaCalendar.crops.day.event.')).toEqual(['platform-2']);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.day.event.platform-2')[0]!)).toContain('Coonoor');
  });

  it('BR-292e: changing the month clears the chosen day', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, `${CELL}2026-12-29`);
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(1);
    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.section.sow')).toHaveLength(1);
    await press(tree, 'tohfaCalendar.crops.month.today');
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(0);
  });

  it('BR-292e: loading and error states are unchanged, and show no grid', async () => {
    routeApi({ cropMaster: () => new Promise(() => undefined) });
    const loading = await mount();
    expect(byId(loading, 'tohfaCalendar.crops.loading')).toHaveLength(1);
    expect(byId(loading, 'tohfaCalendar.crops.grid')).toHaveLength(0);
    // The month picker stays, as before.
    expect(byId(loading, 'tohfaCalendar.crops.month.label')).toHaveLength(1);

    routeApi({ cropMaster: () => Promise.reject(new Error('boom')) });
    const failed = await mount();
    expect(byId(failed, 'tohfaCalendar.crops.error')).toHaveLength(1);
    expect(byId(failed, 'tohfaCalendar.crops.retry')).toHaveLength(1);
    expect(byId(failed, 'tohfaCalendar.crops.grid')).toHaveLength(0);
  });

  it('BR-292e: a plantings error keeps the grid and says so in the day list', async () => {
    routeApi({ plots: () => Promise.reject(new Error('down')) });
    const tree = await mount();
    expect(withPrefix(tree, CELL)).toHaveLength(42);
    expect(withPrefix(tree, 'tohfaCalendar.crops.grid.mark.harvest.')).toEqual([]);
    await press(tree, `${CELL}2026-12-29`);
    expect(textIn(byId(tree, 'tohfaCalendar.crops.day')[0]!)).toContain(t('farmer.tohfaCalendar.crops.ownLoadError'));
    expect(byId(tree, 'tohfaCalendar.crops.day.own.retry')).toHaveLength(1);
  });
});
