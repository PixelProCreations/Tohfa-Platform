/**
 * BR-07 / BR-08 (owner request 2026-12-16): farmers' fair prices inside the TOHFA
 * Calendar. The "Fair prices" section lists every crop with its ceiling per
 * grade (GET /fair-prices, all pages), the farmer's own GROWING crops first,
 * "Price not set yet" for a crop with none (never a made-up figure), a picture
 * per crop (CropThumb with the crop master's own URL, the empty tile without
 * one), and loading / error-with-retry / empty states. The crop detail's
 * "Today's max price" card gains a price history (GET /fair-prices/history).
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

import type { FairPriceCeiling } from '../api/listings';
import { Thumb } from '../screens/dashboard/TohfaCalendarCropsSection';
import { formatDayMonthYear } from '../screens/dashboard/tohfaCalendarText';
import { TohfaCalendarFairPricesSection } from '../screens/dashboard/TohfaCalendarFairPricesSection';
import { TohfaCalendarCropDetailScreen } from '../screens/dashboard/TohfaCalendarCropDetailScreen';
import { buildFairPriceRows, priceHistoryGroups } from '../screens/dashboard/tohfaCalendarFairPrices';
import { toCalendarCrop, type CalendarCrop, type OwnPlanting, type TohfaCalendarCropParams } from '../screens/dashboard/tohfaCalendarLogic';
import { useTohfaCalendarFairPrices, type TohfaCalendarFairPrices } from '../screens/dashboard/useTohfaCalendarFairPrices';
import { setLocale, t } from '../../../i18n/farmer';
import { cropId, devCrop } from './tohfaCalendarFixtures';

const BEANS = cropId('Beans');
const COFFEE = cropId('Coffee');
const LEEK = cropId('Leek'); // no picture in the dev data
const RADISH = cropId('Radish');

function ceiling(crop: string, grade: FairPriceCeiling['grade'], price: string, from = '2026-12-01', extra: Partial<FairPriceCeiling> = {}): FairPriceCeiling {
  return { id: `${crop}-${grade}-${from}`, cropId: crop, grade, ceilingPrice: price, effectiveFrom: from, ...extra };
}

const crops: CalendarCrop[] = ['Beans', 'Coffee', 'Leek', 'Radish'].map((n) => toCalendarCrop(devCrop(n)));

function planting(cropMasterId: string, status: OwnPlanting['status']): OwnPlanting {
  return {
    farmCropId: `fc-${cropMasterId}-${status}`,
    cropMasterId,
    cropName: 'x',
    cropNameTa: null,
    categorySlug: null,
    categoryName: null,
    plotName: 'Zone A',
    status,
    plantedOn: null,
    expectedHarvestOn: null,
    actualHarvestOn: null,
    cropImageUrl: null,
  };
}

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
const byId = (tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance[] =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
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

describe('BR-07: fair price rows', () => {
  it('BR-07: growing crops come first, then the rest A-Z; each crop lists its sellable grades GRADE_1 first', () => {
    const rows = buildFairPriceRows({
      crops,
      plantings: [planting(RADISH, 'GROWING'), planting(BEANS, 'HARVESTED'), planting(COFFEE, 'PLANNED')],
      ceilings: [ceiling(BEANS, 'GRADE_2', '90.00'), ceiling(BEANS, 'GRADE_1', '110.00'), ceiling(COFFEE, 'GRADE_1', '650.00')],
      locale: 'en',
    });
    // Only Radish is GROWING (harvested and planned do not count); the rest are alphabetical.
    expect(rows.map((r) => r.name)).toEqual(['Radish', 'Beans', 'Coffee', 'Leek']);
    expect(rows.map((r) => r.growing)).toEqual([true, false, false, false]);
    expect(rows[1]!.grades.map((g) => [g.grade, g.price])).toEqual([['GRADE_1', '110.00'], ['GRADE_2', '90.00']]);
  });

  it('BR-07: a crop with no ceiling has no grades (no made-up price); a malformed price and REJECT are not shown', () => {
    const rows = buildFairPriceRows({
      crops,
      plantings: [],
      ceilings: [ceiling(BEANS, 'GRADE_1', 'abc'), ceiling(BEANS, 'REJECT', '5.00'), ceiling(COFFEE, 'GRADE_3', '500.00')],
      locale: 'en',
    });
    expect(rows.find((r) => r.cropId === BEANS)!.grades).toEqual([]);
    expect(rows.find((r) => r.cropId === LEEK)!.grades).toEqual([]);
    expect(rows.find((r) => r.cropId === COFFEE)!.grades.map((g) => g.grade)).toEqual(['GRADE_3']);
  });

  it('BR-07: "updated" is the newest effectiveFrom of the shown grades', () => {
    const rows = buildFairPriceRows({
      crops,
      plantings: [],
      ceilings: [ceiling(BEANS, 'GRADE_1', '110.00', '2026-12-01'), ceiling(BEANS, 'GRADE_2', '90.00', '2026-12-08')],
      locale: 'en',
    });
    expect(rows.find((r) => r.cropId === BEANS)!.updatedOn).toBe('2026-12-08');
    expect(rows.find((r) => r.cropId === COFFEE)!.updatedOn).toBeNull();
  });

  it('BR-07: a priced crop missing from the crop master is listed by its server name and picture, not tappable', () => {
    const rows = buildFairPriceRows({
      crops,
      plantings: [],
      ceilings: [ceiling('crop-gone', 'GRADE_1', '12.00', '2026-12-01', { cropName: 'Amaranth', imageUrl: 'https://img.test/a.png' })],
      locale: 'en',
    });
    const row = rows.find((r) => r.cropId === 'crop-gone')!;
    expect(row).toMatchObject({ name: 'Amaranth', crop: null, imageUrl: 'https://img.test/a.png' });
  });
});

describe('BR-07: fair prices by crop category', () => {
  // Beans, Leek and Radish are vegetables; Coffee is dry goods (tohfaCalendarFixtures).
  it('BR-07: a row carries its crop master category; a priced crop the master lacks has none', () => {
    const rows = buildFairPriceRows({
      crops,
      plantings: [],
      ceilings: [ceiling('crop-gone', 'GRADE_1', '12.00', '2026-12-01', { cropName: 'Amaranth' })],
      locale: 'en',
    });
    expect(rows.find((r) => r.cropId === BEANS)).toMatchObject({ categorySlug: 'vegetables', categoryName: 'Vegetables' });
    expect(rows.find((r) => r.cropId === COFFEE)).toMatchObject({ categorySlug: 'dry-goods' });
    expect(rows.find((r) => r.cropId === 'crop-gone')).toMatchObject({ categorySlug: null, categoryName: null });
  });

  const rowIds = (tree: renderer.ReactTestRenderer): string[] =>
    tree.root
      .findAll((n) => typeof n.props.testID === 'string' && /^tohfaCalendar\.fairPrices\.row\./.test(n.props.testID as string) && typeof n.type === 'string')
      .map((n) => (n.props.testID as string).slice('tohfaCalendar.fairPrices.row.'.length));
  const chip = (tree: renderer.ReactTestRenderer, key: string): ReactTestInstance[] =>
    byId(tree, `tohfaCalendar.fairPrices.cropCategory.${key}`);
  const press = async (node: ReactTestInstance): Promise<void> => {
    await act(async () => {
      (node.props as { onPress: () => void }).onPress();
    });
  };

  it('BR-07: chips are All plus only the categories that have crops here (no Fruits chip)', async () => {
    const tree = await mountSection(section({}));
    expect(chip(tree, 'all')).toHaveLength(1);
    expect(chip(tree, 'vegetables')).toHaveLength(1);
    expect(chip(tree, 'dry-goods')).toHaveLength(1);
    expect(chip(tree, 'fruits')).toHaveLength(0);
    expect(textIn(chip(tree, 'vegetables')[0]!)).toBe('Vegetables');
    expect(textIn(chip(tree, 'all')[0]!)).toBe(t('farmer.cropCategory.all'));
  });

  it('BR-07: choosing a category filters the rows; All shows every crop again', async () => {
    const tree = await mountSection(section({}));
    expect(rowIds(tree)).toHaveLength(4);
    await press(chip(tree, 'dry-goods')[0]!);
    expect(rowIds(tree)).toEqual([COFFEE]);
    await press(chip(tree, 'vegetables')[0]!);
    expect(rowIds(tree)).toEqual([BEANS, LEEK, RADISH]);
    await press(chip(tree, 'all')[0]!);
    expect(rowIds(tree)).toHaveLength(4);
  });

  it('BR-07: inside a category the farmer\'s GROWING crop is first, then A-Z', async () => {
    const tree = await mountSection(section({}, { plantings: [planting(RADISH, 'GROWING')] }));
    await press(chip(tree, 'vegetables')[0]!);
    expect(rowIds(tree)).toEqual([RADISH, BEANS, LEEK]);
  });

  it('BR-07: each row shows its category under the crop name', async () => {
    const tree = await mountSection(section({}));
    expect(byId(tree, `tohfaCalendar.fairPrices.category.${BEANS}`).map(textIn)).toEqual(['Vegetables']);
    expect(byId(tree, `tohfaCalendar.fairPrices.category.${COFFEE}`).map(textIn)).toEqual(['Dry Goods']);
  });

  it('BR-07: one category only means no chip row (nothing to filter)', async () => {
    const tree = await mountSection(
      <TohfaCalendarFairPricesSection
        crops={crops.filter((c) => c.id !== COFFEE)}
        plantings={[]}
        calendarState="ready"
        fairPrices={{ state: 'ready', ceilings: [], retry: () => undefined, refresh: () => undefined }}
        onOpenCrop={() => undefined}
      />,
    );
    expect(chip(tree, 'all')).toHaveLength(0);
    expect(rowIds(tree)).toHaveLength(3);
  });
});

describe('BR-08: price history groups', () => {
  it('BR-08: newest first per grade, open window has no end, malformed and other crops dropped', () => {
    const groups = priceHistoryGroups(
      [
        ceiling(BEANS, 'GRADE_1', '100.00', '2026-11-01', { effectiveTo: '2026-11-30' }),
        ceiling(BEANS, 'GRADE_1', '110.00', '2026-12-01', { effectiveTo: null }),
        ceiling(BEANS, 'GRADE_1', 'oops', '2026-12-05'),
        ceiling(COFFEE, 'GRADE_1', '650.00', '2026-12-01'),
        ceiling(BEANS, 'GRADE_2', '90.00', '2026-12-01'),
      ],
      BEANS,
    );
    expect(groups.map((g) => g.grade)).toEqual(['GRADE_1', 'GRADE_2']);
    expect(groups[0]!.windows.map((w) => [w.from, w.to, w.price])).toEqual([
      ['2026-12-01', null, '110.00'],
      ['2026-11-01', '2026-11-30', '100.00'],
    ]);
  });
});

function section(
  fairPrices: Partial<TohfaCalendarFairPrices>,
  extra: { calendarState?: 'loading' | 'ready' | 'error'; plantings?: OwnPlanting[]; onOpenCrop?: (c: CalendarCrop) => void } = {},
): React.JSX.Element {
  return (
    <TohfaCalendarFairPricesSection
      crops={crops}
      plantings={extra.plantings ?? []}
      calendarState={extra.calendarState ?? 'ready'}
      fairPrices={{ state: 'ready', ceilings: [], retry: () => undefined, refresh: () => undefined, ...fairPrices }}
      onOpenCrop={extra.onOpenCrop ?? (() => undefined)}
    />
  );
}

async function mountSection(el: React.JSX.Element): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}

describe('BR-07: Fair prices section', () => {
  it('BR-07: shows "Grade 1 ₹110.00/kg · Grade 2 ₹90.00/kg", the updated date, and "Price not set yet" for the rest', async () => {
    const tree = await mountSection(
      section({ ceilings: [ceiling(BEANS, 'GRADE_1', '110.00', '2026-12-01'), ceiling(BEANS, 'GRADE_2', '90.00', '2026-12-08')] }),
    );
    expect(textIn(byId(tree, `tohfaCalendar.fairPrices.prices.${BEANS}`)[0]!)).toBe('Grade 1 ₹110.00/kg · Grade 2 ₹90.00/kg');
    expect(textIn(byId(tree, `tohfaCalendar.fairPrices.updated.${BEANS}`)[0]!)).toContain('2026');
    expect(textIn(byId(tree, `tohfaCalendar.fairPrices.prices.${COFFEE}`)[0]!)).toBe('Price not set yet');
    expect(byId(tree, `tohfaCalendar.fairPrices.updated.${COFFEE}`)).toHaveLength(0);
  });

  it('BR-07: the farmer\'s GROWING crop is listed first and tagged; a crop with a picture opens its detail', async () => {
    const opened: string[] = [];
    const tree = await mountSection(
      section(
        { ceilings: [ceiling(RADISH, 'GRADE_1', '30.00')] },
        { plantings: [planting(RADISH, 'GROWING')], onOpenCrop: (c) => opened.push(c.id) },
      ),
    );
    const ids = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && /^tohfaCalendar\.fairPrices\.row\./.test(n.props.testID as string) && typeof n.type === 'string')
      .map((n) => (n.props.testID as string).slice('tohfaCalendar.fairPrices.row.'.length));
    expect(ids[0]).toBe(RADISH);
    expect(byId(tree, `tohfaCalendar.fairPrices.growing.${RADISH}`)).toHaveLength(1);
    expect(byId(tree, `tohfaCalendar.fairPrices.growing.${BEANS}`)).toHaveLength(0);
    await act(async () => {
      (byId(tree, `tohfaCalendar.fairPrices.row.${RADISH}`)[0]!.props as { onPress: () => void }).onPress();
    });
    expect(opened).toEqual([RADISH]);
  });

  it('BR-07: a crop with a picture renders its image with the crop\'s own URL; one without shows the empty tile (no stock photo)', async () => {
    const tree = await mountSection(section({ ceilings: [] }));
    const beansRow = byId(tree, `tohfaCalendar.fairPrices.row.${BEANS}`)[0]!;
    const images = beansRow.findAll((n) => String(n.type) === 'Image');
    expect(images).toHaveLength(1);
    expect((images[0]!.props as { source: { uri: string } }).source.uri).toBe(`https://img.test/${BEANS}.png`);
    const leekRow = byId(tree, `tohfaCalendar.fairPrices.row.${LEEK}`)[0]!;
    expect(leekRow.findAll((n) => String(n.type) === 'Image')).toHaveLength(0);
    // The same empty tile the other calendar rows use (Thumb's seedling fallback), with no URL.
    expect(leekRow.findAllByType(Thumb)[0]!.props.uri).toBeNull();
    expect(beansRow.findAllByType(Thumb)[0]!.props.uri).toBe(`https://img.test/${BEANS}.png`);
  });

  it('BR-07: loading shows a spinner, an error shows Retry that reloads, an empty list says so', async () => {
    const loading = await mountSection(section({ state: 'loading' }));
    expect(byId(loading, 'tohfaCalendar.fairPrices.loading')).toHaveLength(1);

    const retry = vi.fn();
    const failed = await mountSection(section({ state: 'error', retry }));
    expect(textOf(failed)).toContain(t('farmer.tohfaCalendar.fairPrices.error'));
    await act(async () => {
      (byId(failed, 'tohfaCalendar.fairPrices.retry')[0]!.props as { onPress: () => void }).onPress();
    });
    expect(retry).toHaveBeenCalledTimes(1);

    const emptyTree = await mountSection(
      <TohfaCalendarFairPricesSection
        crops={[]}
        plantings={[]}
        calendarState="ready"
        fairPrices={{ state: 'ready', ceilings: [], retry: () => undefined, refresh: () => undefined }}
        onOpenCrop={() => undefined}
      />,
    );
    expect(byId(emptyTree, 'tohfaCalendar.fairPrices.empty')).toHaveLength(1);
  });

  it('BR-07: the header can close and open the list', async () => {
    const tree = await mountSection(section({}));
    expect(byId(tree, 'tohfaCalendar.fairPrices.body')).toHaveLength(1);
    await act(async () => {
      (byId(tree, 'tohfaCalendar.fairPrices.header')[0]!.props as { onPress: () => void }).onPress();
    });
    expect(byId(tree, 'tohfaCalendar.fairPrices.body')).toHaveLength(0);
  });
});

describe('BR-07: useTohfaCalendarFairPrices', () => {
  function Probe({ onValue, enabled = true }: { onValue: (v: TohfaCalendarFairPrices) => void; enabled?: boolean }): null {
    onValue(useTohfaCalendarFairPrices(enabled));
    return null;
  }

  it('BR-07: walks every page of GET /fair-prices (cursor + limit 100) and keeps money as the server string', async () => {
    apiGet.mockImplementation((p: string) =>
      Promise.resolve(
        p.includes('cursor=c2')
          ? { items: [ceiling(COFFEE, 'GRADE_1', '650.00')], page: { nextCursor: null, hasMore: false } }
          : { items: [ceiling(BEANS, 'GRADE_1', '110.00')], page: { nextCursor: 'c2', hasMore: true } },
      ),
    );
    let latest!: TohfaCalendarFairPrices;
    await act(async () => {
      renderer.create(<Probe onValue={(v) => (latest = v)} />);
    });
    await settle();
    expect(apiGet.mock.calls.map((c) => c[0])).toEqual(['/fair-prices?limit=100', '/fair-prices?limit=100&cursor=c2']);
    expect(latest.state).toBe('ready');
    expect(latest.ceilings.map((c) => c.ceilingPrice)).toEqual(['110.00', '650.00']);
  });

  it('BR-07: a failure is "error" and Retry loads again', async () => {
    apiGet.mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ items: [ceiling(BEANS, 'GRADE_1', '110.00')], page: { nextCursor: null, hasMore: false } });
    let latest!: TohfaCalendarFairPrices;
    await act(async () => {
      renderer.create(<Probe onValue={(v) => (latest = v)} />);
    });
    await settle();
    expect(latest.state).toBe('error');
    await act(async () => latest.retry());
    await settle();
    expect(latest.state).toBe('ready');
    expect(latest.ceilings).toHaveLength(1);
  });

  it('BR-07: disabled loads nothing', async () => {
    await act(async () => {
      renderer.create(<Probe enabled={false} onValue={() => undefined} />);
    });
    await settle();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

describe('BR-08: price history on the crop detail', () => {
  const HISTORY = [
    ceiling(BEANS, 'GRADE_1', '110.00', '2026-12-01', { effectiveTo: null }),
    ceiling(BEANS, 'GRADE_1', '100.00', '2026-11-01', { effectiveTo: '2026-11-30' }),
    ceiling(BEANS, 'GRADE_2', '90.00', '2026-12-01', { effectiveTo: null }),
  ];

  function routeApi(history: () => Promise<unknown>): void {
    apiGet.mockImplementation((p: string) => {
      if (p.startsWith('/farmers/me/crop-milestone-templates')) return Promise.resolve([]);
      if (p.startsWith('/fair-prices/history')) return history();
      if (p.startsWith('/fair-prices')) return Promise.resolve({ items: [HISTORY[0], HISTORY[2]], page: { nextCursor: null, hasMore: false } });
      if (p.startsWith('/farmers/community/planting-summary')) return Promise.reject(new Error('n/a'));
      return Promise.reject(new Error(`unexpected path ${p}`));
    });
  }

  async function mountDetail(name: string): Promise<renderer.ReactTestRenderer> {
    const p: TohfaCalendarCropParams = {
      crop: toCalendarCrop(devCrop(name)),
      ym: { year: 2026, month: 12 },
      plantings: [],
      plantingsState: 'ready',
    };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<TohfaCalendarCropDetailScreen params={p} onNavigateBack={() => undefined} />);
    });
    await settle();
    return tree;
  }

  it('BR-08: asks GET /fair-prices/history with the crop id and lists date window -> price per grade, newest first', async () => {
    routeApi(() => Promise.resolve({ items: HISTORY, page: { nextCursor: null, hasMore: false } }));
    const tree = await mountDetail('Beans');
    const paths = apiGet.mock.calls.map((c) => c[0] as string).filter((p) => p.startsWith('/fair-prices/history'));
    expect(paths).toEqual([`/fair-prices/history?cropId=${BEANS}&limit=100`]);
    const rows = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith('tohfaCalendar.crop.history.row.') && typeof n.type === 'string')
      .map(textIn);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('₹110.00/kg');
    expect(rows[1]).toContain('₹100.00/kg');
    expect(rows[2]).toContain('₹90.00/kg');
    // The open window reads "onwards", the closed one has an end date.
    expect(rows[0]).toContain(t('farmer.tohfaCalendar.crop.priceHistory.windowOpen', { from: formatDayMonthYear('2026-12-01') }));
    expect(rows[1]).toContain(
      t('farmer.tohfaCalendar.crop.priceHistory.window', { from: formatDayMonthYear('2026-11-01'), to: formatDayMonthYear('2026-11-30') }),
    );
    // Today's max price card is still there.
    expect(byId(tree, 'tohfaCalendar.crop.price.GRADE_1')).toHaveLength(1);
  });

  it('BR-08: the crop\'s own picture heads the history; a crop without one shows the empty tile', async () => {
    routeApi(() => Promise.resolve({ items: HISTORY, page: { nextCursor: null, hasMore: false } }));
    const withPic = await mountDetail('Beans');
    const header = byId(withPic, 'tohfaCalendar.crop.history.header')[0]!;
    const img = header.findAll((n) => String(n.type) === 'Image');
    expect(img).toHaveLength(1);
    expect((img[0]!.props as { source: { uri: string } }).source.uri).toBe(`https://img.test/${BEANS}.png`);

    routeApi(() => Promise.resolve({ items: [], page: { nextCursor: null, hasMore: false } }));
    const noPic = await mountDetail('Leek');
    const header2 = byId(noPic, 'tohfaCalendar.crop.history.header')[0]!;
    expect(header2.findAll((n) => String(n.type) === 'Image')).toHaveLength(0);
    expect(byId(noPic, 'tohfaCalendar.crop.history.empty')).toHaveLength(1);
  });

  it('BR-08: a history error shows Retry and leaves today\'s price visible', async () => {
    let fail = true;
    routeApi(() => (fail ? Promise.reject(new Error('boom')) : Promise.resolve({ items: HISTORY, page: { nextCursor: null, hasMore: false } })));
    const tree = await mountDetail('Beans');
    expect(textOf(tree)).toContain(t('farmer.tohfaCalendar.crop.priceHistory.error'));
    expect(byId(tree, 'tohfaCalendar.crop.price.GRADE_1')).toHaveLength(1);
    fail = false;
    await act(async () => {
      (byId(tree, 'tohfaCalendar.crop.history.retry')[0]!.props as { onPress: () => void }).onPress();
    });
    await settle();
    expect(byId(tree, 'tohfaCalendar.crop.history.row.GRADE_1.0').length + byId(tree, 'tohfaCalendar.crop.history.row.GRADE_1.1').length).toBe(2);
  });
});
