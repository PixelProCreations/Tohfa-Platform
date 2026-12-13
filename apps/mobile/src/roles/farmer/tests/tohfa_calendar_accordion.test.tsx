/**
 * BR-293 (owner request 2026-12-10, "accordion type button"): the three month
 * lists of the TOHFA Calendar ("Your harvests", "Good to sow", "Harvest
 * season") each sit under a tappable header (title, count, chevron) that opens
 * and closes its list. "Your harvests" starts open, the other two closed; the
 * choice survives a category chip and resets when the month changes. The day
 * list of BR-292 has no accordion.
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
import { TOHFA_CALENDAR_DEFAULT_OPEN } from '../screens/dashboard/useTohfaCalendarCrops';
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import { MIN_TOUCH_TARGET } from '../theme';
import { t } from '../../../i18n/farmer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';
import { DEV_CROP_MASTER } from './tohfaCalendarFixtures';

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

// The same plantings as tohfa_calendar_crops.test.tsx: four harvests due in December 2026.
const GROWING = [
  farmCrop('fc-tea', 'Tea', 'GROWING', { plantedOn: '2026-10-15', expectedHarvestOn: '2026-12-14' }),
  farmCrop('fc-beans', 'Beans', 'GROWING', { plantedOn: '2026-10-25', expectedHarvestOn: '2026-12-29' }),
];
const PLANNED = [farmCrop('fc-radish', 'Radish', 'PLANNED', { plantedOn: '2026-11-01' })];
const HARVESTED = [farmCrop('fc-carrot', 'Carrot', 'HARVESTED', { plantedOn: '2026-08-20', actualHarvestOn: '2026-12-03' })];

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
      const items = p.includes('status=GROWING') ? GROWING : p.includes('status=PLANNED') ? PLANNED : p.includes('status=HARVESTED') ? HARVESTED : [];
      return Promise.resolve({ items, page: { nextCursor: null, hasMore: false } });
    }
    if (p.startsWith(CALENDAR_PATH)) return Promise.resolve({ from: '', to: '', items: [] });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
}

/** All text under one test instance. */
function textIn(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <TohfaCalendarScreen
        onNavigateBack={() => undefined}
        onNavigateToCropInsight={() => undefined}
        onNavigateToCalendarCrop={() => undefined}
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

function withPrefix(tree: renderer.ReactTestRenderer, prefix: string): string[] {
  return tree.root
    .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith(prefix) && typeof n.type === 'string')
    .map((n) => (n.props.testID as string).slice(prefix.length));
}

type Key = 'own' | 'sow' | 'harvest';
const KEYS: Key[] = ['own', 'sow', 'harvest'];
const header = (tree: renderer.ReactTestRenderer, key: Key): ReactTestInstance => byId(tree, `tohfaCalendar.crops.section.${key}.header`)[0]!;
const isOpen = (tree: renderer.ReactTestRenderer, key: Key): boolean => byId(tree, `tohfaCalendar.crops.section.${key}.body`).length === 1;
const count = (tree: renderer.ReactTestRenderer, key: Key): string => textIn(byId(tree, `tohfaCalendar.crops.section.${key}.count`)[0]!);
const openState = (tree: renderer.ReactTestRenderer): Record<Key, boolean> => ({
  own: isOpen(tree, 'own'),
  sow: isOpen(tree, 'sow'),
  harvest: isOpen(tree, 'harvest'),
});
const DEFAULTS = { own: true, sow: false, harvest: false };
const CELL = 'tohfaCalendar.crops.grid.cell.';

beforeEach(() => {
  apiGet.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  // 2026-12-10 06:00 UTC = 11:30 in Asia/Kolkata.
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BR-293: the TOHFA Calendar month lists are accordions', () => {
  it('BR-293a: each header shows the section title and its count (December 2026: 4 own harvests, 17 to sow, 13 in season)', async () => {
    routeApi();
    const tree = await mount();
    for (const key of KEYS) expect(byId(tree, `tohfaCalendar.crops.section.${key}.header`), key).toHaveLength(1);
    expect(textIn(header(tree, 'own'))).toContain(t('farmer.tohfaCalendar.crops.section.yourHarvests', { month: 'December' }));
    expect(textIn(header(tree, 'sow'))).toContain(t('farmer.tohfaCalendar.crops.section.sow', { month: 'December' }));
    expect(textIn(header(tree, 'harvest'))).toContain(t('farmer.tohfaCalendar.crops.section.harvest', { month: 'December' }));
    expect(count(tree, 'own')).toBe('4');
    expect(count(tree, 'sow')).toBe('17');
    expect(count(tree, 'harvest')).toBe('13');
  });

  it('BR-293a: "Your harvests" shows no count while the plantings are still loading', async () => {
    routeApi({ plots: () => new Promise(() => undefined) });
    const tree = await mount();
    expect(byId(tree, 'tohfaCalendar.crops.section.own.header')).toHaveLength(1);
    expect(byId(tree, 'tohfaCalendar.crops.section.own.count')).toHaveLength(0);
    expect(count(tree, 'sow')).toBe('17');
  });

  it('BR-293b: "Your harvests" starts open, "Good to sow" and "Harvest season" start closed', async () => {
    expect(TOHFA_CALENDAR_DEFAULT_OPEN).toEqual(DEFAULTS);
    routeApi();
    const tree = await mount();
    expect(openState(tree)).toEqual(DEFAULTS);
    expect(withPrefix(tree, 'tohfaCalendar.crops.own.')).toEqual(['fc-carrot', 'fc-tea', 'fc-radish', 'fc-beans']);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.sow.')).toEqual([]);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.harvest.')).toEqual([]);
  });

  it('BR-293c: tapping a header mounts and unmounts its list', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    expect(isOpen(tree, 'sow')).toBe(true);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.sow.')).toHaveLength(17);
    // The rows sit inside the body.
    expect(byId(tree, 'tohfaCalendar.crops.section.sow.body')[0]!.findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crops.row.sow.') && typeof n.type === 'string')).toHaveLength(17);
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    expect(isOpen(tree, 'sow')).toBe(false);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.sow.')).toEqual([]);

    await press(tree, 'tohfaCalendar.crops.section.harvest.header');
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.harvest.')).toHaveLength(13);

    await press(tree, 'tohfaCalendar.crops.section.own.header');
    expect(isOpen(tree, 'own')).toBe(false);
    expect(withPrefix(tree, 'tohfaCalendar.crops.own.')).toEqual([]);
    // A closed section keeps its header and count.
    expect(count(tree, 'own')).toBe('4');
  });

  it('BR-293d: the open / closed choice survives a category chip', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    await press(tree, 'tohfaCalendar.crops.section.own.header');
    const chosen = { own: false, sow: true, harvest: false };
    expect(openState(tree)).toEqual(chosen);

    await press(tree, 'tohfaCalendar.crops.cropCategory.fruits');
    expect(openState(tree)).toEqual(chosen);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.sow.')).toHaveLength(2);
    expect(count(tree, 'sow')).toBe('2');
    expect(count(tree, 'harvest')).toBe('2');

    await press(tree, 'tohfaCalendar.crops.cropCategory.all');
    expect(openState(tree)).toEqual(chosen);
    expect(withPrefix(tree, 'tohfaCalendar.crops.row.sow.')).toHaveLength(17);
  });

  it('BR-293e: changing the month resets every section to its default', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    await press(tree, 'tohfaCalendar.crops.section.harvest.header');
    await press(tree, 'tohfaCalendar.crops.section.own.header');
    expect(openState(tree)).toEqual({ own: false, sow: true, harvest: true });

    await press(tree, 'tohfaCalendar.crops.month.next');
    expect(openState(tree)).toEqual(DEFAULTS);

    // Coming back to December does not bring the old choice back.
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    await press(tree, 'tohfaCalendar.crops.month.prev');
    expect(openState(tree)).toEqual(DEFAULTS);

    await press(tree, 'tohfaCalendar.crops.month.next');
    await press(tree, 'tohfaCalendar.crops.section.harvest.header');
    await press(tree, 'tohfaCalendar.crops.month.today');
    expect(openState(tree)).toEqual(DEFAULTS);
  });

  it('BR-293f: each header is a button of at least the minimum touch size, with its expanded state and a full label', async () => {
    routeApi();
    const tree = await mount();
    const sow = header(tree, 'sow');
    expect(sow.props.accessibilityRole).toBe('button');
    expect(sow.props.accessibilityState).toEqual({ expanded: false });
    const sowTitle = t('farmer.tohfaCalendar.crops.section.sow', { month: 'December' });
    expect(sow.props.accessibilityLabel).toContain(sowTitle);
    expect(sow.props.accessibilityLabel).toContain(t('farmer.tohfaCalendar.crops.accordion.count.many', { count: 17 }));
    expect(sow.props.accessibilityLabel).toContain(t('farmer.tohfaCalendar.crops.accordion.collapsed'));
    const style = Object.assign({}, ...[sow.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    expect(style['minHeight']).toBe(MIN_TOUCH_TARGET);

    const own = header(tree, 'own');
    expect(own.props.accessibilityState).toEqual({ expanded: true });
    expect(own.props.accessibilityLabel).toContain(t('farmer.tohfaCalendar.crops.accordion.expanded'));

    // The chevron changes with the state.
    const chevron = (key: Key): string =>
      header(tree, key).findAll((n) => (n.type as unknown) === 'Path').map((n) => n.props.d as string).join('|');
    const closedChevron = chevron('sow');
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    expect(header(tree, 'sow').props.accessibilityState).toEqual({ expanded: true });
    expect(header(tree, 'sow').props.accessibilityLabel).toContain(t('farmer.tohfaCalendar.crops.accordion.expanded'));
    expect(chevron('sow')).not.toBe(closedChevron);
    expect(chevron('sow')).toBe(chevron('own'));
  });

  it('BR-293g: an empty section keeps its header with 0 and its empty message inside the body', async () => {
    routeApi({ cropMaster: () => Promise.resolve({ items: [] }) });
    const tree = await mount();
    expect(count(tree, 'sow')).toBe('0');
    expect(count(tree, 'harvest')).toBe('0');
    expect(header(tree, 'sow').props.accessibilityLabel).toContain(t('farmer.tohfaCalendar.crops.accordion.count.many', { count: 0 }));
    expect(byId(tree, 'tohfaCalendar.crops.empty.sow')).toHaveLength(0);
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    const body = byId(tree, 'tohfaCalendar.crops.section.sow.body')[0]!;
    expect(body.findAll((n) => n.props.testID === 'tohfaCalendar.crops.empty.sow' && typeof n.type === 'string')).toHaveLength(1);
  });

  it('BR-293g: "Your harvests" with nothing in the chosen category shows 0 and its empty message', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.cropCategory.fruits');
    expect(count(tree, 'own')).toBe('0');
    expect(byId(tree, 'tohfaCalendar.crops.section.own.body')[0]!.findAll((n) => n.props.testID === 'tohfaCalendar.crops.empty.own' && typeof n.type === 'string')).toHaveLength(1);
  });

  it('BR-293h: the day list has no accordion, and the month lists keep their state after it', async () => {
    routeApi();
    const tree = await mount();
    await press(tree, 'tohfaCalendar.crops.section.sow.header');
    await press(tree, `${CELL}2026-12-29`);
    expect(byId(tree, 'tohfaCalendar.crops.day')).toHaveLength(1);
    expect(withPrefix(tree, 'tohfaCalendar.crops.section.').filter((id) => id.endsWith('.header'))).toEqual([]);
    expect(withPrefix(tree, 'tohfaCalendar.crops.day.own.')).toEqual(['fc-beans']);

    await press(tree, 'tohfaCalendar.crops.day.showMonth');
    expect(openState(tree)).toEqual({ own: true, sow: true, harvest: false });
  });

  it('BR-293i: the accordion strings exist in English and Tamil', () => {
    const en = farmerEn as Record<string, string>;
    const ta = farmerTa as Record<string, string>;
    for (const key of [
      'farmer.tohfaCalendar.crops.accordion.count.one',
      'farmer.tohfaCalendar.crops.accordion.count.many',
      'farmer.tohfaCalendar.crops.accordion.expanded',
      'farmer.tohfaCalendar.crops.accordion.collapsed',
    ]) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
    }
    expect(en['farmer.tohfaCalendar.crops.accordion.count.many']).toContain('{{count}}');
    expect(ta['farmer.tohfaCalendar.crops.accordion.count.many']).toContain('{{count}}');
  });
});
