/**
 * BR-290g (brief 19, M2): the crop calendar section of the TOHFA Calendar
 * screen. The month picker starts on today's Asia/Kolkata month, the three
 * lists come from the crop master (dev table, tohfaCalendarFixtures.ts) and the
 * farmer's own plantings, the category chips narrow every list, and the
 * community block below keeps its testIDs and its k-anonymity message.
 *
 * BR-291 (M4): the chosen month's TOHFA platform events, from the existing
 * farmer calendar endpoint.
 *
 * Same plain-Node + react-test-renderer setup and mocks as
 * tohfa_calendar_community.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';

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

// Kamala's dev plantings (owner test plan step 2) plus an estimated and a harvested one.
const GROWING = [
  farmCrop('fc-tea', 'Tea', 'GROWING', { plantedOn: '2026-10-15', expectedHarvestOn: '2026-12-14' }),
  farmCrop('fc-beans', 'Beans', 'GROWING', { plantedOn: '2026-10-25', expectedHarvestOn: '2026-12-29' }),
];
const PLANNED = [farmCrop('fc-radish', 'Radish', 'PLANNED', { plantedOn: '2026-11-01' })];
const HARVESTED = [farmCrop('fc-carrot', 'Carrot', 'HARVESTED', { plantedOn: '2026-08-20', actualHarvestOn: '2026-12-03' })];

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
  calendar?: (path: string) => Promise<unknown>;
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
      return Promise.resolve(p.includes('from=2026-10-01') ? OCTOBER_EVENTS : { from: '', to: '', items: [] });
    }
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
}

const calls = (prefix: string): string[] =>
  apiGet.mock.calls.map((c) => c[0] as string).filter((p) => p.startsWith(prefix));

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}
const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('');

/** All text under one test instance. */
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

async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => n.props.testID === testID && typeof n.props.onPress === 'function');
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

/** The crop ids listed in a section, in order. */
function rowIds(tree: renderer.ReactTestRenderer, section: 'sow' | 'harvest'): string[] {
  const prefix = `tohfaCalendar.crops.row.${section}.`;
  return tree.root
    .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith(prefix) && typeof n.type === 'string')
    .map((n) => (n.props.testID as string).slice(prefix.length));
}

/**
 * BR-293: "Good to sow" and "Harvest season" start closed (accordions). Tests
 * that read their rows open both first through the headers, as a farmer would.
 */
async function openLists(tree: renderer.ReactTestRenderer): Promise<void> {
  for (const section of ['sow', 'harvest'] as const) {
    if (byId(tree, `tohfaCalendar.crops.section.${section}.body`).length === 0) {
      await press(tree, `tohfaCalendar.crops.section.${section}.header`);
    }
  }
}

const monthLabel = (tree: renderer.ReactTestRenderer): string => textIn(byId(tree, 'tohfaCalendar.crops.month.label')[0]!);

beforeEach(() => {
  apiGet.mockReset();
  navigated = [];
  // Only Date is faked: the settle() helper still needs real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  // 2026-12-10 06:00 UTC = 11:30 in Asia/Kolkata.
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BR-290g: TOHFA Calendar crop section', () => {
  it('BR-290g: shows a loading state while the crop master is in flight, and the new subtitle', async () => {
    routeApi({ cropMaster: () => new Promise(() => undefined) });
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.loading')).toHaveLength(1);
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.subtitleCrops'));
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crops.title'));
  });

  it('BR-290g: starts on the current Asia/Kolkata month and moves across the year boundary', async () => {
    routeApi();
    const tree = await mount();
    expect(monthLabel(tree)).toBe('December 2026');
    expect(byId(tree, 'tohfaCalendar.crops.month.today')).toHaveLength(0);

    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(monthLabel(tree)).toBe('January 2027');
    expect(byId(tree, 'tohfaCalendar.crops.month.today')).toHaveLength(1);

    await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(monthLabel(tree)).toBe('December 2026');

    await press(tree, 'tohfaCalendar.crops.month.next');
    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(monthLabel(tree)).toBe('February 2027');
    await press(tree, 'tohfaCalendar.crops.month.today');
    expect(monthLabel(tree)).toBe('December 2026');
  });

  it('BR-290g: the Kolkata day decides the month (31 Dec 20:00 UTC is already January in India)', async () => {
    vi.setSystemTime(new Date('2026-12-31T20:00:00.000Z'));
    routeApi();
    const tree = await mount();
    expect(monthLabel(tree)).toBe('January 2027');
  });

  it('BR-290g: the ends of the 12-month range disable the buttons', async () => {
    routeApi();
    const tree = await mount();
    for (let i = 0; i < 12; i += 1) await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(monthLabel(tree)).toBe('December 2025');
    expect(byId(tree, 'tohfaCalendar.crops.month.prev')[0]!.props.disabled).toBe(true);
    expect(byId(tree, 'tohfaCalendar.crops.month.next')[0]!.props.disabled).toBe(false);

    await press(tree, 'tohfaCalendar.crops.month.today');
    for (let i = 0; i < 12; i += 1) await press(tree, 'tohfaCalendar.crops.month.next');
    expect(monthLabel(tree)).toBe('December 2027');
    expect(byId(tree, 'tohfaCalendar.crops.month.next')[0]!.props.disabled).toBe(true);
  });

  it('BR-290g: December 2026 lists the owner\'s 17 crops to sow and 13 in harvest season', async () => {
    routeApi();
    const tree = await mount();
    await openLists(tree);
    const sow = rowIds(tree, 'sow');
    const harvest = rowIds(tree, 'harvest');
    expect(sow).toHaveLength(17);
    expect(harvest).toHaveLength(13);
    for (const name of ['Carrot', 'Cabbage', 'Potato', 'Radish', 'Peas']) expect(sow).toContain(cropId(name));
    expect(sow).not.toContain(cropId('Beans'));
    for (const name of ['Beans', 'Potato', 'Radish', 'Coffee', 'Black Pepper', 'Orange']) expect(harvest).toContain(cropId(name));
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crops.section.sow', { month: 'December' }));

    // Row subtitle: runs with the year wrap, and the tree-crop note for a perennial.
    expect(textIn(byId(tree, `tohfaCalendar.crops.row.sow.${cropId('Carrot')}`)[0]!)).toContain('Sow: Sep – Mar · Harvest: Jan – Jul · 110 days');
    expect(textIn(byId(tree, `tohfaCalendar.crops.row.harvest.${cropId('Coffee')}`)[0]!)).toContain('Harvest: Nov – Feb · tree crop');
  });

  it('BR-290g: June 2026 (six months back) lists the owner\'s June crops', async () => {
    routeApi();
    const tree = await mount();
    for (let i = 0; i < 6; i += 1) await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(monthLabel(tree)).toBe('June 2026');
    await openLists(tree);
    expect([...rowIds(tree, 'sow')].sort()).toEqual(['Banana', 'Beans', 'Mint', 'Potato', 'Tea'].map(cropId).sort());
    const harvest = rowIds(tree, 'harvest');
    for (const name of ['Beans', 'Beetroot', 'Cabbage', 'Carrot', 'Cauliflower', 'Passion Fruit', 'Peach', 'Pear', 'Plum']) {
      expect(harvest).toContain(cropId(name));
    }
    // Months are recomputed, never refetched.
    expect(calls(CROP_MASTER_PATH)).toHaveLength(1);
  });

  it('BR-290g: a category chip narrows every list, and "All" restores them', async () => {
    routeApi();
    const tree = await mount();
    await openLists(tree);
    await press(tree, 'tohfaCalendar.crops.cropCategory.fruits');
    expect([...rowIds(tree, 'sow')].sort()).toEqual(['Banana', 'Strawberry'].map(cropId).sort());
    expect([...rowIds(tree, 'harvest')].sort()).toEqual(['Banana', 'Orange'].map(cropId).sort());
    // None of the farmer's plantings is a fruit.
    expect(byId(tree, 'tohfaCalendar.crops.empty.own')).toHaveLength(1);

    await press(tree, 'tohfaCalendar.crops.cropCategory.all');
    expect(rowIds(tree, 'sow')).toHaveLength(17);
    expect(rowIds(tree, 'harvest')).toHaveLength(13);
  });

  it('BR-290g: rows show the crop picture, and the plain icon when the crop has none', async () => {
    routeApi();
    const tree = await mount();
    await openLists(tree);
    const carrot = byId(tree, `tohfaCalendar.crops.row.sow.${cropId('Carrot')}`)[0]!;
    expect(carrot.findAllByType('Image' as unknown as React.ElementType).map((i) => i.props.source)).toEqual([
      { uri: `https://img.test/${cropId('Carrot')}.png` },
    ]);
    const leek = byId(tree, `tohfaCalendar.crops.row.sow.${cropId('Leek')}`)[0]!;
    expect(leek.findAllByType('Image' as unknown as React.ElementType)).toHaveLength(0);
    expect(textIn(leek)).toContain('Leek');
  });

  it('BR-290g: "Your harvests" uses expected, actual and estimated dates of the month', async () => {
    routeApi();
    const tree = await mount();
    const own = (id: string): string => textIn(byId(tree, `tohfaCalendar.crops.own.${id}`)[0]!);
    expect(own('fc-tea')).toContain(t('farmer.tohfaCalendar.crops.own.harvest', { date: '14 Dec' }));
    expect(own('fc-beans')).toContain(t('farmer.tohfaCalendar.crops.own.harvest', { date: '29 Dec' }));
    expect(own('fc-beans')).toContain('Zone A');
    // HARVESTED: the actual date.
    expect(own('fc-carrot')).toContain(t('farmer.tohfaCalendar.crops.own.harvest', { date: '3 Dec' }));
    // PLANNED with no expected date: planted 1 Nov + 45 days, estimated.
    expect(own('fc-radish')).toContain(t('farmer.tohfaCalendar.crops.own.harvestEstimated', { date: '16 Dec' }));

    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(byId(tree, 'tohfaCalendar.crops.own.fc-beans')).toHaveLength(0);
    expect(byId(tree, 'tohfaCalendar.crops.empty.own')).toHaveLength(1);
  });

  it('BR-290g: a crop-master error shows Retry, and Retry refetches', async () => {
    let fail = true;
    routeApi({ cropMaster: () => (fail ? Promise.reject(new Error('boom')) : Promise.resolve({ items: DEV_CROP_MASTER })) });
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.error')).toHaveLength(1);
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crops.loadError'));
    expect(rowIds(tree, 'sow')).toHaveLength(0);

    fail = false;
    await press(tree, 'tohfaCalendar.crops.retry');
    expect(calls(CROP_MASTER_PATH)).toHaveLength(2);
    await openLists(tree);
    expect(rowIds(tree, 'sow')).toHaveLength(17);
  });

  it('BR-290g: a plantings error keeps the crop lists and shows the own-crops message with Retry', async () => {
    let fail = true;
    routeApi({
      plots: () => (fail ? Promise.reject(new Error('down')) : Promise.resolve({ items: [{ id: 'plot-a', name: 'Zone A', areaAcres: 1 }] })),
    });
    const tree = await mount();
    await openLists(tree);
    expect(rowIds(tree, 'sow')).toHaveLength(17);
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crops.ownLoadError'));

    fail = false;
    await press(tree, 'tohfaCalendar.crops.own.retry');
    expect(byId(tree, 'tohfaCalendar.crops.own.fc-beans')).toHaveLength(1);
  });

  it('BR-290g: pull-to-refresh refetches the crop master, the plantings and the community summary', async () => {
    routeApi();
    const tree = await mount();
    await openLists(tree);
    const before = { master: calls(CROP_MASTER_PATH).length, plots: calls(PLOTS_PATH).length, summary: calls(SUMMARY_PATH).length };
    type RefreshProps = { refreshing: boolean; onRefresh: () => void };
    const refreshProps = (): RefreshProps =>
      (tree.root.find((n) => n.props.refreshControl !== undefined).props.refreshControl as React.ReactElement<RefreshProps>).props;

    await act(async () => {
      refreshProps().onRefresh();
    });
    await settle();
    await settle();

    expect(calls(CROP_MASTER_PATH).length).toBe(before.master + 1);
    expect(calls(PLOTS_PATH).length).toBeGreaterThan(before.plots);
    expect(calls(SUMMARY_PATH).length).toBe(before.summary + 1);
    expect(refreshProps().refreshing).toBe(false);
    expect(rowIds(tree, 'sow')).toHaveLength(17);
  });

  it('BR-290g: tapping a crop opens its detail with the crop, the chosen month and the plantings', async () => {
    routeApi();
    const tree = await mount();
    await openLists(tree);
    await press(tree, `tohfaCalendar.crops.row.harvest.${cropId('Beans')}`);
    expect(navigated).toHaveLength(1);
    expect(navigated[0]!.crop.id).toBe(cropId('Beans'));
    expect(navigated[0]!.crop.season.sowMonths).toEqual([3, 4, 5, 6, 9, 10]);
    expect(navigated[0]!.ym).toEqual({ year: 2026, month: 12 });
    expect(navigated[0]!.plantings.map((p) => p.farmCropId).sort()).toEqual(['fc-beans', 'fc-carrot', 'fc-radish', 'fc-tea']);
    expect(navigated[0]!.plantingsState).toBe('ready');

    // "Your harvests" rows open the same detail through their crop.
    await press(tree, 'tohfaCalendar.crops.own.fc-tea');
    expect(navigated[1]!.crop.id).toBe(cropId('Tea'));
  });

  it('BR-290g: the community block still renders below, unchanged, with its k-anonymity message', async () => {
    routeApi();
    const tree = await mount();
    for (const id of ['tohfaCalendar.filter.crop', 'tohfaCalendar.filter.month', 'tohfaCalendar.filter.region', 'tohfaCalendar.stat.farmers']) {
      expect(byId(tree, id), id).toHaveLength(1);
    }
    const text = textOf(tree);
    expect(text).toContain(t('farmer.tohfaCalendar.crops.communityTitle'));
    expect(text).toContain(t('farmer.tohfaCalendar.empty', { count: 5 }));
    // The crop section sits above the community block.
    expect(text.indexOf(t('farmer.tohfaCalendar.crops.title'))).toBeLessThan(text.indexOf(t('farmer.tohfaCalendar.crops.communityTitle')));
    // D6: the month picker does not drive the community query.
    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(calls(SUMMARY_PATH)).toEqual([SUMMARY_PATH]);
  });

  it('BR-290g: without a detail route the screen shows only the community view and loads no crop data', async () => {
    routeApi();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<TohfaCalendarScreen onNavigateBack={() => undefined} />);
    });
    await settle();
    expect(byId(tree, 'tohfaCalendar.crops')).toHaveLength(0);
    expect(calls(CROP_MASTER_PATH)).toHaveLength(0);
  });
});

describe('BR-291: TOHFA events on the chosen month', () => {
  it('BR-291a: October 2026 lists only the platform events, in date order', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.month.prev');
    await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(monthLabel(tree)).toBe('October 2026');

    const ids = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crops.event.') && typeof n.type === 'string')
      .map((n) => n.props.testID as string);
    expect(ids).toEqual(['tohfaCalendar.crops.event.platform-1', 'tohfaCalendar.crops.event.platform-2', 'tohfaCalendar.crops.event.platform-3']);
    const workshop = textIn(byId(tree, 'tohfaCalendar.crops.event.platform-1')[0]!);
    expect(workshop).toContain('Soil workshop');
    expect(workshop).toContain(t('farmer.tohfaCalendar.eventType.WORKSHOP'));
    expect(workshop).toContain('25 Oct');
    expect(workshop).toContain(t('farmer.tohfaCalendar.crops.event.time', { start: '10:00', end: '12:30' }));
    expect(workshop).toContain('Ooty');
    // The CROP_HARVEST item is not an event row.
    expect(textOf(tree)).not.toContain('Harvest: Beans');
  });

  it('BR-291b: each month is asked with its first and last day', async () => {
    routeApi();
    const tree = await mount();
    expect(calls(CALENDAR_PATH)).toEqual([`${CALENDAR_PATH}?from=2026-12-01&to=2026-12-31`]);
    expect(byId(tree, 'tohfaCalendar.crops.empty.events')).toHaveLength(1);
    await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(calls(CALENDAR_PATH).at(-1)).toBe(`${CALENDAR_PATH}?from=2026-11-01&to=2026-11-30`);
  });

  it('BR-291c: an events error does not hide the crop lists', async () => {
    routeApi({ calendar: () => Promise.reject(new Error('calendar down')) });
    const tree = await mount();
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crops.eventsError'));
    expect(byId(tree, 'tohfaCalendar.crops.events.retry')).toHaveLength(1);
    await openLists(tree);
    expect(rowIds(tree, 'sow')).toHaveLength(17);
    expect(rowIds(tree, 'harvest')).toHaveLength(13);
  });
});
