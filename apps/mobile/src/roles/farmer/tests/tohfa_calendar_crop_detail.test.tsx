/**
 * BR-290h (brief 19, M3): the TOHFA Calendar crop detail. The 12-month strip
 * (asserted through its accessibility labels, not colours), days to harvest,
 * growth stages, today's maximum price per grade (BR-07, asked with the crop
 * id), the community count only as the server released it (BR-136), and the
 * farmer's own plantings. Expected values are the owner test plan's (Beans,
 * Coffee, Radish on the dev data of 2026-12-10).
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

import { ApiError } from '../../../shell/api/client';
import { TohfaCalendarCropDetailScreen } from '../screens/dashboard/TohfaCalendarCropDetailScreen';
import { toCalendarCrop, type OwnPlanting, type TohfaCalendarCropParams } from '../screens/dashboard/tohfaCalendarLogic';
import { isFarmerFontScreen } from '../theme/farmerFontScreens';
import { setLocale, t } from '../../../i18n/farmer';
import { cropId, devCrop } from './tohfaCalendarFixtures';

const BEANS = cropId('Beans');

const BEANS_STAGES = [
  ['SOWING', 'Sowing', 2],
  ['GERMINATION', 'Germination', 10],
  ['PLANT_GROWTH', 'Plant growth', 30],
  ['FLOWERING', 'Flowering', 43],
  ['POD_SETTING', 'Pod setting', 58],
  ['PICKING', 'Picking', 65],
  ['FINAL_HARVEST', 'Final harvest', 70],
] as const;

function stages(crop: string | null): unknown[] {
  // Served out of order on purpose: the screen sorts by sequenceOrder.
  return [...BEANS_STAGES].reverse().map(([code, name, day], i) => ({
    id: `st-${code}`,
    cropMasterId: crop,
    stageCode: code,
    stageName: name,
    stageNameTa: code === 'SOWING' ? 'விதைப்பு' : null,
    description: null,
    sequenceOrder: BEANS_STAGES.length - i,
    expectedDaysAfterPlanting: day,
  }));
}

const PRICES: Record<string, unknown[]> = {
  [BEANS]: [
    { id: 'p2', cropId: BEANS, grade: 'GRADE_2', ceilingPrice: '90.00', effectiveFrom: '2026-12-01' },
    { id: 'p1', cropId: BEANS, grade: 'GRADE_1', ceilingPrice: '110.00', effectiveFrom: '2026-12-01' },
  ],
  [cropId('Coffee')]: [{ id: 'p3', cropId: cropId('Coffee'), grade: 'GRADE_1', ceilingPrice: '650.00', effectiveFrom: '2026-12-01' }],
  [cropId('Radish')]: [],
};

/** A summary whose totals and `other` must never reach this screen (BR-136). */
function summary(byCrop: unknown[]): unknown {
  return {
    generatedAt: '2026-12-10T00:00:00.000Z',
    filters: { crop: BEANS, month: null, region: null },
    minGroupSize: 5,
    totals: { farmers: 4321, totalPlantedKg: 98765, crops: byCrop.length },
    byCrop,
    other: { farmers: 1234, quantityKg: 5678 },
  };
}

interface Routes {
  stages?: (path: string) => Promise<unknown>;
  prices?: (path: string) => Promise<unknown>;
  community?: () => Promise<unknown>;
}

function routeApi(routes: Routes = {}): void {
  apiGet.mockImplementation((p: string) => {
    if (p.startsWith('/farmers/me/crop-milestone-templates')) {
      return routes.stages ? routes.stages(p) : Promise.resolve(stages(BEANS));
    }
    if (p.startsWith('/fair-prices')) {
      if (routes.prices) return routes.prices(p);
      const id = decodeURIComponent(/cropId=([^&]+)/.exec(p)?.[1] ?? '');
      return Promise.resolve({ items: PRICES[id] ?? [], page: { nextCursor: null, hasMore: false } });
    }
    if (p.startsWith('/farmers/community/planting-summary')) {
      return routes.community ? routes.community() : Promise.resolve(summary([]));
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
function textIn(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const BEANS_PLANTING: OwnPlanting = {
  farmCropId: 'fc-beans',
  cropMasterId: BEANS,
  cropName: 'Beans',
  cropNameTa: null,
  categorySlug: 'vegetables',
  categoryName: 'Vegetables',
  plotName: 'Zone A',
  status: 'GROWING',
  plantedOn: '2026-10-25',
  expectedHarvestOn: '2026-12-29',
  actualHarvestOn: null,
  cropImageUrl: null,
};

function params(name: string, overrides: Partial<TohfaCalendarCropParams> = {}): TohfaCalendarCropParams {
  return {
    crop: toCalendarCrop(devCrop(name)),
    ym: { year: 2026, month: 12 },
    plantings: [BEANS_PLANTING],
    plantingsState: 'ready',
    ...overrides,
  };
}

async function mount(p: TohfaCalendarCropParams): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TohfaCalendarCropDetailScreen params={p} onNavigateBack={() => undefined} />);
  });
  await settle();
  return tree;
}

const byId = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');
const stripLabel = (tree: renderer.ReactTestRenderer, month: number): string =>
  byId(tree, `tohfaCalendar.strip.${month}`)[0]!.props.accessibilityLabel as string;

async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => n.props.testID === testID && typeof n.props.onPress === 'function');
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

beforeEach(() => {
  apiGet.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T06:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  setLocale('en');
});

describe('BR-290h: TOHFA Calendar crop detail', () => {
  it('BR-290h: Beans strip is sow Mar-Jun & Sep-Oct, harvest May-Aug & Nov-Dec; 70 days to harvest', async () => {
    routeApi();
    const tree = await mount(params('Beans'));
    expect(textIn(byId(tree, 'tohfaCalendar.crop.title')[0]!)).toBe('Beans');
    expect(stripLabel(tree, 3)).toBe('March: sow');
    expect(stripLabel(tree, 5)).toBe('May: sow, harvest');
    expect(stripLabel(tree, 6)).toBe('June: sow, harvest');
    expect(stripLabel(tree, 7)).toBe('July: harvest');
    expect(stripLabel(tree, 9)).toBe('September: sow');
    expect(stripLabel(tree, 12)).toBe('December: harvest');
    expect(stripLabel(tree, 1)).toBe('January: no sowing or harvest');
    expect(textIn(byId(tree, 'tohfaCalendar.crop.duration')[0]!)).toBe('70 days to harvest');
    expect(byId(tree, 'tohfaCalendar.crop.treeNote')).toHaveLength(0);
  });

  it('BR-290h: Radish wraps the year: sow Jan-Mar & Oct-Dec, harvest Nov-Apr; no price set yet', async () => {
    routeApi();
    const tree = await mount(params('Radish'));
    expect(stripLabel(tree, 4)).toBe('April: harvest');
    expect(stripLabel(tree, 11)).toBe('November: sow, harvest');
    expect(stripLabel(tree, 1)).toBe('January: sow, harvest');
    expect(stripLabel(tree, 10)).toBe('October: sow');
    expect(stripLabel(tree, 5)).toBe('May: no sowing or harvest');
    expect(textIn(byId(tree, 'tohfaCalendar.crop.duration')[0]!)).toBe('45 days to harvest');
    expect(byId(tree, 'tohfaCalendar.crop.price.none')).toHaveLength(1);
    expect(textOf(tree)).toContain('No price set yet');
  });

  it('BR-290h: Coffee (perennial) has harvest cells only, the tree-crop note, 210 days per cycle and Rs 650', async () => {
    routeApi({ stages: () => Promise.resolve(stages(null)) });
    const tree = await mount(params('Coffee'));
    for (const m of [11, 12, 1, 2]) expect(stripLabel(tree, m)).toMatch(/: harvest$/);
    for (let m = 1; m <= 12; m += 1) expect(stripLabel(tree, m)).not.toContain('sow,');
    expect(stripLabel(tree, 6)).toBe('June: no sowing or harvest');
    expect(textIn(byId(tree, 'tohfaCalendar.crop.duration')[0]!)).toBe('210 days per crop cycle');
    expect(byId(tree, 'tohfaCalendar.crop.treeNote')).toHaveLength(1);
    expect(textIn(byId(tree, 'tohfaCalendar.crop.price.GRADE_1')[0]!)).toBe('Grade 1 · ₹650.00/kg');
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crop.stages.perennialNote'));
    // The strip legend offers no "Sow" for a crop with no sowing months.
    const legendSow = tree.root.findAll((n) => String(n.type) === 'Text' && n.props.children === t('farmer.tohfaCalendar.crop.legend.sow'));
    expect(legendSow).toHaveLength(0);
    const legendHarvest = tree.root.findAll((n) => String(n.type) === 'Text' && n.props.children === t('farmer.tohfaCalendar.crop.legend.harvest'));
    expect(legendHarvest).toHaveLength(1);
  });

  it('BR-290h: stages are listed in order as "Day N · stage", from the crop\'s own templates', async () => {
    routeApi();
    const tree = await mount(params('Beans'));
    expect(calls('/farmers/me/crop-milestone-templates')).toEqual([`/farmers/me/crop-milestone-templates?cropMasterId=${BEANS}`]);
    const rows = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crop.stage.') && typeof n.type === 'string')
      .map(textIn);
    expect(rows).toEqual([
      'Day 2 · Sowing',
      'Day 10 · Germination',
      'Day 30 · Plant growth',
      'Day 43 · Flowering',
      'Day 58 · Pod setting',
      'Day 65 · Picking',
      'Day 70 · Final harvest',
    ]);
    expect(byId(tree, 'tohfaCalendar.crop.stages.general')).toHaveLength(0);
  });

  it('BR-290h: universal templates get the general-stages heading; Tamil uses stageNameTa', async () => {
    routeApi({ stages: () => Promise.resolve(stages(null)) });
    setLocale('ta');
    const tree = await mount(params('Beans'));
    expect(byId(tree, 'tohfaCalendar.crop.stages.general')).toHaveLength(1);
    expect(textIn(byId(tree, 'tohfaCalendar.crop.stage.1')[0]!)).toBe(t('farmer.tohfaCalendar.crop.stages.row', { day: 2, stage: 'விதைப்பு' }));
    // No Tamil name: the English stage name stays.
    expect(textIn(byId(tree, 'tohfaCalendar.crop.stage.2')[0]!)).toContain('Germination');
    // Tamil crop name in the header (D11).
    expect(textIn(byId(tree, 'tohfaCalendar.crop.title')[0]!)).toBe('பீன்ஸ்');
    // Tamil month names in the strip labels.
    expect(stripLabel(tree, 12)).toContain(t('farmer.weather.month.dec'));
  });

  it('BR-290h: today\'s max price per grade, GRADE_1 first, asked with the crop id', async () => {
    routeApi();
    const tree = await mount(params('Beans'));
    // '/fair-prices?': the ceilings call only (the price history is /fair-prices/history, tested in tohfa_calendar_fair_prices).
    expect(calls('/fair-prices?')).toEqual([`/fair-prices?cropId=${BEANS}`]);
    const rows = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crop.price.GRADE') && typeof n.type === 'string')
      .map(textIn);
    expect(rows).toEqual(['Grade 1 · ₹110.00/kg', 'Grade 2 · ₹90.00/kg']);
  });

  it('BR-290h: a price error shows Retry and does not hide the stages', async () => {
    let fail = true;
    routeApi({
      prices: () => (fail ? Promise.reject(new Error('boom')) : Promise.resolve({ items: PRICES[BEANS], page: { nextCursor: null, hasMore: false } })),
    });
    const tree = await mount(params('Beans'));
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crop.price.error'));
    expect(byId(tree, 'tohfaCalendar.crop.stage.7')).toHaveLength(1);
    fail = false;
    await press(tree, 'tohfaCalendar.crop.price.retry');
    expect(textIn(byId(tree, 'tohfaCalendar.crop.price.GRADE_1')[0]!)).toBe('Grade 1 · ₹110.00/kg');
  });

  it('BR-290h: community withheld shows the not-enough message naming minGroupSize', async () => {
    routeApi();
    const tree = await mount(params('Beans'));
    expect(calls('/farmers/community/planting-summary')).toEqual([`/farmers/community/planting-summary?crop=${BEANS}`]);
    const text = textIn(byId(tree, 'tohfaCalendar.crop.community')[0]!);
    expect(text).toBe(t('farmer.tohfaCalendar.crop.community.withheld', { count: 5 }));
    expect(text).toContain('at least 5 farmers');
  });

  it('BR-290h: never derives a withheld community figure (no totals, no other)', async () => {
    routeApi();
    const withheld = await mount(params('Beans'));
    let text = textOf(withheld);
    for (const hidden of ['4321', '4,321', '98765', '98,765', '1234', '1,234', '5678', '5,678']) expect(text).not.toContain(hidden);

    routeApi({ community: () => Promise.resolve(summary([{ cropMasterId: BEANS, cropName: 'Beans', farmers: 7, quantityKg: 1250.5 }])) });
    const released = await mount(params('Beans'));
    text = textIn(released.root.findAll((n) => n.props.testID === 'tohfaCalendar.crop.community' && typeof n.type === 'string')[0]!);
    expect(text).toBe(t('farmer.tohfaCalendar.crop.community.released', { farmers: 7, qty: '1,250.5' }));
    const all = textOf(released);
    for (const hidden of ['4321', '4,321', '98,765', '1,234', '5,678']) expect(all).not.toContain(hidden);
  });

  it('BR-290h: a 403 says the community view is not available; another error offers Retry', async () => {
    routeApi({ community: () => Promise.reject(new ApiError({ type: 'about:blank', title: 'Not permitted', status: 403, code: 'FORBIDDEN' })) });
    const tree = await mount(params('Beans'));
    expect(textIn(byId(tree, 'tohfaCalendar.crop.community')[0]!)).toBe(t('farmer.tohfaCalendar.unavailable'));
    expect(byId(tree, 'tohfaCalendar.crop.community.retry')).toHaveLength(0);

    let fail = true;
    routeApi({ community: () => (fail ? Promise.reject(new Error('down')) : Promise.resolve(summary([]))) });
    const other = await mount(params('Beans'));
    expect(textOf(other)).toContain(t('farmer.tohfaCalendar.crop.community.error'));
    fail = false;
    await press(other, 'tohfaCalendar.crop.community.retry');
    expect(textIn(byId(other, 'tohfaCalendar.crop.community')[0]!)).toBe(t('farmer.tohfaCalendar.crop.community.withheld', { count: 5 }));
  });

  it('BR-290h: lists the farmer\'s own plantings of the crop with planted and harvest dates', async () => {
    routeApi();
    const tree = await mount(params('Beans'));
    const row = textIn(byId(tree, 'tohfaCalendar.crop.own.fc-beans')[0]!);
    expect(row).toContain('Zone A');
    expect(row).toContain(t('farmer.crops.status.growing'));
    expect(row).toContain(t('farmer.tohfaCalendar.crop.own.planted', { date: '25 Oct 2026' }));
    expect(row).toContain(t('farmer.tohfaCalendar.crops.own.harvest', { date: '29 Dec 2026' }));
  });

  it('BR-290h: no planting of the crop says so; unloaded plantings say they could not be loaded', async () => {
    routeApi();
    const none = await mount(params('Radish'));
    expect(textIn(byId(none, 'tohfaCalendar.crop.own.empty')[0]!)).toBe('You are not growing Radish now.');

    const failed = await mount(params('Beans', { plantings: [], plantingsState: 'error' }));
    expect(textOf(failed)).toContain(t('farmer.tohfaCalendar.crops.ownLoadError'));
    expect(byId(failed, 'tohfaCalendar.crop.own.empty')).toHaveLength(0);
  });

  it('BR-290h: the detail screen renders in the farmer font', () => {
    expect(isFarmerFontScreen('TohfaCalendarCrop')).toBe(true);
  });
});
