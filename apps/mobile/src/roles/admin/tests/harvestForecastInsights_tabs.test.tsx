/**
 * Harvest Forecast & Crop Insights (Produce Control quick action): the
 * Forecast and Insights tabs must render DIFFERENT views from DIFFERENT data
 * sources. Before this fix both tabs drew the same "Harvest Projection" card
 * from the same record list; switching tabs changed only the pill colour.
 *
 * Forecast: GET /admin/produce/records filtered to PLANNED,GROWING (crops still
 *           to be harvested), listed by expected harvest date. Expected
 *           harvests are forecasts (BR-142), never shown as harvests.
 * Insights: exact per-status record counts (GET /admin/produce/records
 *           ?status=X&includeTotal=true&limit=1, one per status). There is no
 *           admin crop-insight endpoint; /farmers/me/crop-planning-insight is
 *           farmer-scoped (farmer.crops.view_own) and is not called.
 *
 * Both gated on produce.calendar.view_consolidated; each has loading, error
 * (Retry) and empty states. Rendered with react-test-renderer in plain Node.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? children : null),
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: {
    create: (s: Record<string, unknown>) => s,
    flatten: (s: unknown) => s,
    absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
  Polyline: 'Polyline',
  G: 'G',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children,
  buildThemeForRole: () => ({}),
}));

const hooks = vi.hoisted(() => ({
  useProduceRecordCount: vi.fn(),
  useProduceRecordList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

const insightHooks = vi.hoisted(() => ({ useProduceStatusCounts: vi.fn() }));
vi.mock('../api/produceInsights', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useProduceStatusCounts: insightHooks.useProduceStatusCounts };
});

import { HarvestForecastInsightsScreen } from '../screens/produce/HarvestForecastInsightsScreen';
import {
  buildHarvestForecast,
  buildStatusInsights,
  csvCell,
  fetchAllProduceRecords,
  forecastWindowCutoff,
  produceRecordsToCsv,
} from '../screens/produce/harvestForecastLogic';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';
import { todayInIndia } from '../api/pricingMappers';

const can = makeCan(['produce.calendar.view_consolidated']);
const TODAY = todayInIndia();

function plusDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function record(id: string, cropName: string, expectedHarvestOn: string | null, extra: Record<string, unknown> = {}) {
  return {
    id,
    crop: { id: `crop-${cropName}`, name: cropName, botanicalName: null },
    variety: null,
    farmer: { id: 'f-1', tohfaFarmerId: 'TF-1', name: 'Ravi' },
    farm: { id: 'farm-1', name: 'Farm' },
    zone: { id: 'z-1', code: 'OOT', name: 'Ooty' },
    plot: { id: 'p-1', name: 'Plot A', areaAcres: 1 },
    status: 'GROWING',
    plantedOn: null,
    expectedHarvestOn,
    actualHarvestOn: null,
    expectedYieldKg: 120,
    actualYieldKg: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: null,
    ...extra,
  };
}

const listRefresh = vi.fn();
const countsRefetch = vi.fn();

function setForecast(over: Record<string, unknown> = {}) {
  hooks.useProduceRecordList.mockReturnValue({
    items: [record('r-1', 'Carrot', plusDays(TODAY, 10)), record('r-2', 'Beans', plusDays(TODAY, 45))],
    firstPage: undefined,
    loadMore: () => undefined,
    hasMore: false,
    isLoading: false,
    error: null,
    refresh: listRefresh,
    isRefreshing: false,
    ...over,
  });
}

function setCounts(over: Record<string, unknown> = {}) {
  insightHooks.useProduceStatusCounts.mockReturnValue({
    data: { PLANNED: 4, GROWING: 11, HARVESTED: 23, FAILED: 2 },
    isLoading: false,
    error: null,
    refetch: countsRefetch,
    ...over,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  hooks.useProduceRecordCount.mockReturnValue({ data: { items: [], page: { nextCursor: null, hasMore: false, total: 40 } } });
  setForecast();
  setCounts();
});

afterEach(() => {
  setLocale('en');
});

async function mount(canFn = can): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<HarvestForecastInsightsScreen can={canFn} onBack={() => undefined} />);
  });
  return tree;
}

function allText(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props.testID === id && typeof n.type === 'string');
}

async function pressTab(tree: renderer.ReactTestRenderer, id: 'forecast' | 'insights') {
  const [tab] = byTestId(tree, `harvest-tab-${id}`);
  expect(tab, `tab ${id}`).toBeDefined();
  await act(async () => {
    tab!.props.onPress();
  });
}

describe('Harvest Forecast & Crop Insights: the two tabs are different screens', () => {
  it('Forecast lists upcoming expected harvests from the PLANNED/GROWING record list', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'harvest-forecast-panel')).toHaveLength(1);
    expect(byTestId(tree, 'crop-insights-panel')).toHaveLength(0);
    const texts = allText(tree);
    expect(texts).toContain('Carrot');
    expect(texts).toContain('Beans');
    const filters = hooks.useProduceRecordList.mock.calls.at(-1)![0];
    expect(filters.statuses).toEqual(['PLANNED', 'GROWING']);
    expect(hooks.useProduceRecordList.mock.calls.at(-1)![1]).toEqual({ enabled: true });
  });

  it('Insights shows the per-status counts and none of the forecast rows', async () => {
    const tree = await mount();
    await pressTab(tree, 'insights');
    expect(byTestId(tree, 'crop-insights-panel')).toHaveLength(1);
    expect(byTestId(tree, 'harvest-forecast-panel')).toHaveLength(0);
    const texts = allText(tree);
    expect(texts).not.toContain('Carrot');
    expect(texts).toContain('23');
    expect(texts).toContain('11');
    expect(texts).toContain('Harvested');
    expect(texts).toContain('Failed');
    // The insights request was live (enabled) while the tab was showing.
    expect(insightHooks.useProduceStatusCounts.mock.calls.at(-1)![1]).toEqual({ enabled: true });
  });

  it('switching tabs changes what is rendered, not just the pill colour', async () => {
    const tree = await mount();
    const forecastTexts = allText(tree);
    await pressTab(tree, 'insights');
    const insightTexts = allText(tree);
    expect(insightTexts).not.toEqual(forecastTexts);
    await pressTab(tree, 'forecast');
    expect(byTestId(tree, 'harvest-forecast-panel')).toHaveLength(1);
  });

  it('passes the screen filters to both data sources', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <HarvestForecastInsightsScreen can={can} onBack={() => undefined} farmerId="f-9" zoneId="z-9" cropId="c-9" />,
      );
    });
    await pressTab(tree, 'insights');
    expect(hooks.useProduceRecordList.mock.calls.at(-1)![0]).toMatchObject({ farmerId: 'f-9', zoneId: 'z-9', cropId: 'c-9' });
    expect(insightHooks.useProduceStatusCounts.mock.calls.at(-1)![0]).toEqual({ farmerId: 'f-9', zoneId: 'z-9', cropId: 'c-9' });
  });
});

describe('Harvest Forecast & Crop Insights: async states', () => {
  it('Forecast loading shows the loading state', async () => {
    setForecast({ items: [], isLoading: true });
    const tree = await mount();
    expect(tree.root.findAll((n) => (n.type as unknown) === 'SkeletonScreen')).toHaveLength(1);
  });

  it('Forecast error shows Retry, which refreshes the record list', async () => {
    setForecast({ items: [], error: new Error('boom') });
    const tree = await mount();
    const retry = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => c.children[0] === 'Retry').length > 0,
    );
    await act(async () => {
      retry.props.onPress();
    });
    expect(listRefresh).toHaveBeenCalledTimes(1);
  });

  it('Forecast with no upcoming harvest shows the empty state, not invented rows', async () => {
    setForecast({ items: [record('r-old', 'Leek', plusDays(TODAY, -3))] });
    const tree = await mount();
    const empty = tree.root.findAll((n) => (n.type as unknown) === 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(allText(tree)).not.toContain('Leek');
  });

  it('Insights loading, error with Retry, and empty', async () => {
    setCounts({ data: undefined, isLoading: true });
    let tree = await mount();
    await pressTab(tree, 'insights');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'SkeletonScreen')).toHaveLength(1);

    setCounts({ data: undefined, error: new Error('boom') });
    tree = await mount();
    await pressTab(tree, 'insights');
    const retry = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => c.children[0] === 'Retry').length > 0,
    );
    await act(async () => {
      retry.props.onPress();
    });
    expect(countsRefetch).toHaveBeenCalledTimes(1);

    setCounts({ data: { PLANNED: 0, GROWING: 0, HARVESTED: 0, FAILED: 0 } });
    tree = await mount();
    await pressTab(tree, 'insights');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')).toHaveLength(1);
  });

  it('without produce.calendar.view_consolidated nothing is fetched and a not-available state shows', async () => {
    const tree = await mount(makeCan([]));
    expect(hooks.useProduceRecordList.mock.calls.at(-1)![1]).toEqual({ enabled: false });
    expect(insightHooks.useProduceStatusCounts.mock.calls.at(-1)![1]).toEqual({ enabled: false });
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')).toHaveLength(1);
    expect(byTestId(tree, 'harvest-forecast-panel')).toHaveLength(0);
  });
});

describe('Harvest Forecast: totals cover every page, not just the loaded one', () => {
  it('keeps pulling pages while the server says there are more', async () => {
    const loadMore = vi.fn();
    setForecast({ hasMore: true, loadMore });
    await mount();
    expect(loadMore).toHaveBeenCalled();
  });

  it('does not loop on a failed page: no automatic load while the list is in error', async () => {
    const loadMore = vi.fn();
    setForecast({ hasMore: true, loadMore, error: new Error('boom') });
    await mount();
    expect(loadMore).not.toHaveBeenCalled();
  });

  it('keeps the Load more control in the empty state when more pages remain', async () => {
    setForecast({ items: [record('r-old', 'Leek', plusDays(TODAY, -3))], hasMore: true, loadMore: () => undefined });
    const tree = await mount();
    expect(tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')).toHaveLength(1);
    expect(allText(tree)).toContain('Load more');
  });
});

describe('Harvest Forecast: Download CSV', () => {
  it('fetchAllProduceRecords walks every cursor page', async () => {
    const pages: Record<string, unknown> = {
      start: { items: [record('a', 'Beans', null)], page: { nextCursor: 'c2', hasMore: true } },
      c2: { items: [record('b', 'Carrot', null)], page: { nextCursor: null, hasMore: false } },
    };
    const fetchPage = vi.fn(async (cursor: string | undefined) => pages[cursor ?? 'start'] as never);
    const all = await fetchAllProduceRecords(fetchPage);
    expect(all.map((r) => r.id)).toEqual(['a', 'b']);
    expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([undefined, 'c2']);
  });

  it('builds a CSV with a header, quoting, and spreadsheet-formula protection', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(null)).toBe('');
    expect(csvCell(-3)).toBe('-3');
    const csv = produceRecordsToCsv([record('r-1', 'Carrot, baby', '2026-03-01')] as never[]);
    const [header, row] = csv.split('\r\n');
    expect(header).toBe(
      'record_id,farmer_id,zone,plot,crop,variety,status,planted_on,expected_harvest_on,expected_yield_kg,actual_harvest_on,actual_yield_kg',
    );
    expect(row).toBe('r-1,TF-1,Ooty,Plot A,"Carrot, baby",,GROWING,,2026-03-01,120,,');
  });
});

describe('harvestForecastLogic', () => {
  it('keeps only future expected harvests inside the window, sorted by date', () => {
    const items = [
      record('a', 'Beans', plusDays(TODAY, 45)),
      record('b', 'Carrot', plusDays(TODAY, 10)),
      record('c', 'Leek', plusDays(TODAY, -1)),
      record('d', 'Kale', null),
    ] as never[];
    const in30 = buildHarvestForecast(items, TODAY, 'next30');
    expect(in30.rows.map((r) => r.cropName)).toEqual(['Carrot']);
    const all = buildHarvestForecast(items, TODAY, 'all');
    expect(all.rows.map((r) => r.cropName)).toEqual(['Carrot', 'Beans']);
    expect(all.totalExpectedYieldKg).toBe(240);
    expect(all.cropTypeCount).toBe(2);
    expect(forecastWindowCutoff(TODAY, 'all')).toBeNull();
    expect(forecastWindowCutoff(TODAY, 'next60')).toBe(plusDays(TODAY, 60));
  });

  it('reports no expected yield when no row carries one, instead of 0 kg', () => {
    const items = [record('a', 'Beans', plusDays(TODAY, 5), { expectedYieldKg: null })] as never[];
    expect(buildHarvestForecast(items, TODAY, 'all').totalExpectedYieldKg).toBeNull();
  });

  it('status insights total the counts and give each a share', () => {
    const s = buildStatusInsights({ PLANNED: 1, GROWING: 1, HARVESTED: 2, FAILED: 0 });
    expect(s.total).toBe(4);
    expect(s.rows.map((r) => [r.status, r.count, r.sharePct])).toEqual([
      ['PLANNED', 1, 25],
      ['GROWING', 1, 25],
      ['HARVESTED', 2, 50],
      ['FAILED', 0, 0],
    ]);
    expect(buildStatusInsights({ PLANNED: 0, GROWING: 0, HARVESTED: 0, FAILED: 0 }).total).toBe(0);
  });
});
