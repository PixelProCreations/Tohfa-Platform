/**
 * Produce Calendar: the "Harvested" status filter.
 *
 * The status dropdown used to offer only Any status / Ready / Harvest soon, all
 * over the ACTIVE (PLANNED + GROWING) crops, so a farmer could never see a
 * HARVESTED crop on this screen. A fourth option, Harvested, now swaps the list
 * for the farmer's harvested crops (listAllHarvestedFarmCrops, loaded lazily the
 * first time it is picked), newest harvest first, still filtered by zone. The
 * other three options, the header "N crops actively growing" and the active list
 * behave exactly as before.
 *
 * Plain Node + react-test-renderer, native modules mocked (same approach as
 * harvested_crops_screen.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: ({ title, message }: { title: string; message?: string }) =>
    React.createElement('EmptyState', { title, message }, title),
  ErrorState: ({ onRetry }: { onRetry: () => void }) => React.createElement('ErrorState', { onRetry }),
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const cropsApi = vi.hoisted(() => ({
  listFarmCrops: vi.fn(),
  listAllHarvestedFarmCrops: vi.fn(),
}));
vi.mock('../api/crops', () => cropsApi);

const diaryApi = vi.hoisted(() => ({ listDiaryPlots: vi.fn() }));
vi.mock('../api/farmDiary', () => diaryApi);

import { ProduceCalendarScreen } from '../screens/farm/crops/ProduceCalendarScreen';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import { authPalette as P } from '../theme';
import { en, t } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

const host = (tree: renderer.ReactTestRenderer, type: string) =>
  tree.root.findAll((n) => (n.type as unknown) === type);

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

const cards = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(
    (n) =>
      typeof n.type === 'string' &&
      typeof n.props.testID === 'string' &&
      /^produceCalendar\.card\.[^.]+$/.test(n.props.testID),
  );

const cardIds = (tree: renderer.ReactTestRenderer) =>
  cards(tree).map((c) => (c.props.testID as string).replace('produceCalendar.card.', ''));

function statusOptionIds(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll(
      (n) =>
        typeof n.type === 'string' &&
        typeof n.props.testID === 'string' &&
        n.props.testID.startsWith('produceCalendar.statusOption.'),
    )
    .map((n) => n.props.testID as string);
}

async function pickStatus(tree: renderer.ReactTestRenderer, status: string): Promise<void> {
  const option = byTestId(tree, `produceCalendar.statusOption.${status}`)[0]!;
  await act(async () => {
    option.props.onPress();
  });
  await flush();
}

async function pickZone(tree: renderer.ReactTestRenderer, zoneLabel: string): Promise<void> {
  const zoneModal = host(tree, 'Modal').find((m) => textOf(m).includes(t('farmer.crops.calendar.selectZone')))!;
  const option = zoneModal
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .find((n) => textOf(n) === zoneLabel)!;
  await act(async () => {
    option.props.onPress();
  });
  await flush();
}

const statusButton = (tree: renderer.ReactTestRenderer) =>
  host(tree, 'TouchableOpacity').find(
    (n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Filter by status'),
  )!;

const sectionTitle = (tree: renderer.ReactTestRenderer) => textOf(byTestId(tree, 'produceCalendar.sectionTitle')[0]!);

const headerTexts = (tree: renderer.ReactTestRenderer) => host(tree, 'Text').map((n) => textOf(n));

// ─────────────────────────────────────────────
// Fixtures
// ─────────────────────────────────────────────

const ZONE_A: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };
const ZONE_B: DiaryPlot = { id: 'plot-2', name: 'Zone B', areaAcres: 2 };
const ZONE_C: DiaryPlot = { id: 'plot-3', name: 'Zone C', areaAcres: null };
const PLOTS = [ZONE_A, ZONE_B, ZONE_C];

/** YYYY-MM-DD, `days` from today (negative = past). Active statuses are relative to today. */
function dayFromToday(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function crop(overrides: Partial<FarmCropResponse>): FarmCropResponse {
  return {
    id: 'crop-x',
    plotId: 'plot-1',
    cropMasterId: 'cm-x',
    cropName: 'Crop',
    cropNameTa: null,
    cropIconKey: null,
    status: 'GROWING',
    plantedOn: dayFromToday(-40),
    expectedHarvestOn: dayFromToday(60),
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
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

// Active: carrot is neither ready nor due soon; tomato is ready (overdue); cabbage is due within 30 days.
const CARROT = crop({ id: 'crop-carrot', cropName: 'Carrot', plotId: 'plot-1' });
const TOMATO = crop({ id: 'crop-tomato', cropName: 'Tomato', plotId: 'plot-2', expectedHarvestOn: dayFromToday(-10) });
const CABBAGE = crop({
  id: 'crop-cabbage',
  cropName: 'Cabbage',
  plotId: 'plot-1',
  status: 'PLANNED',
  expectedHarvestOn: dayFromToday(20),
});

// Harvested: beans in Zone A (25 Aug), beetroot in Zone B (10 Sep, newer).
const BEANS = crop({
  id: 'crop-beans',
  cropName: 'Beans',
  plotId: 'plot-1',
  status: 'HARVESTED',
  plantedOn: '2026-06-01',
  expectedHarvestOn: '2026-08-20',
  actualHarvestOn: '2026-08-25',
  actualYieldKg: 380,
  seedVariety: 'French Bush',
});
const BEETROOT = crop({
  id: 'crop-beetroot',
  cropName: 'Beetroot',
  plotId: 'plot-2',
  status: 'HARVESTED',
  plantedOn: '2026-07-01',
  expectedHarvestOn: '2026-09-05',
  actualHarvestOn: '2026-09-10',
});

const ALL_CROPS = [CARROT, TOMATO, CABBAGE, BEANS, BEETROOT];
const plotOf = (c: FarmCropResponse) => PLOTS.find((p) => p.id === c.plotId)!;

function harvestedResult(list: FarmCropResponse[]) {
  return { plots: PLOTS, items: list.map((c) => ({ plot: plotOf(c), crop: c })), complete: true };
}

beforeEach(() => {
  diaryApi.listDiaryPlots.mockReset();
  cropsApi.listFarmCrops.mockReset();
  cropsApi.listAllHarvestedFarmCrops.mockReset();

  diaryApi.listDiaryPlots.mockResolvedValue(PLOTS);
  // The real per-plot endpoint, unfiltered: it returns HARVESTED rows too, and the
  // active list must keep dropping them client-side.
  cropsApi.listFarmCrops.mockImplementation(async (plotId: string) => ({
    items: ALL_CROPS.filter((c) => c.plotId === plotId),
    page: { hasMore: false, nextCursor: null },
  }));
  cropsApi.listAllHarvestedFarmCrops.mockResolvedValue(harvestedResult([BEANS, BEETROOT]));
});

// ─────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────

describe('Produce Calendar status dropdown', () => {
  it('lists Any status, Ready, Harvest soon, Harvested — in that order', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    expect(statusOptionIds(tree)).toEqual([
      'produceCalendar.statusOption.any',
      'produceCalendar.statusOption.ready',
      'produceCalendar.statusOption.harvestSoon',
      'produceCalendar.statusOption.harvested',
    ]);
    expect(byTestId(tree, 'produceCalendar.statusOption.harvested').map((n) => textOf(n))).toEqual([
      t('farmer.crops.status.harvested'),
    ]);
    expect(t('farmer.crops.status.harvested')).toBe('Harvested');
  });

  it('the selected label and the accessibility label follow the Harvested option', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    const button = statusButton(tree);
    expect(textOf(button)).toBe('Harvested');
    expect(button.props.accessibilityLabel).toBe(
      t('farmer.crops.calendar.filterStatusA11y', { value: t('farmer.crops.status.harvested') }),
    );
    expect(button.props.accessibilityLabel).toBe('Filter by status, current: Harvested');
  });
});

describe('Any status / Ready / Harvest soon are unchanged (active crops only)', () => {
  it('Any status: every PLANNED/GROWING crop, never a harvested one, without loading harvested crops', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    expect(cardIds(tree)).toEqual(['crop-carrot', 'crop-cabbage', 'crop-tomato']);
    expect(sectionTitle(tree)).toBe(t('farmer.crops.calendar.sectionActive'));
    expect(headerTexts(tree)).toContain(t('farmer.crops.activeCrops.countSubtitle', { count: 3 }));
    expect(cropsApi.listAllHarvestedFarmCrops).not.toHaveBeenCalled();
  });

  it('Ready: only the crop that is due', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'ready');
    expect(cardIds(tree)).toEqual(['crop-tomato']);
    expect(sectionTitle(tree)).toBe(t('farmer.crops.calendar.sectionActive'));
    expect(headerTexts(tree)).toContain(t('farmer.crops.activeCrops.countSubtitle', { count: 1 }));
    // The ready card keeps its green badge (the probe the harvested test relies on).
    const green = cards(tree)[0]!.findAll(
      (n) =>
        (n.type as unknown) === 'View' &&
        (n.props.style as { backgroundColor?: string } | undefined)?.backgroundColor === P.twEmerald100,
    );
    expect(green).toHaveLength(1);
    expect(cropsApi.listAllHarvestedFarmCrops).not.toHaveBeenCalled();
  });

  it('Harvest soon: due within the window, never a harvested crop', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvestSoon');
    expect(cardIds(tree)).toEqual(['crop-cabbage', 'crop-tomato']);
    expect(sectionTitle(tree)).toBe(t('farmer.crops.calendar.sectionActive'));
    expect(cropsApi.listAllHarvestedFarmCrops).not.toHaveBeenCalled();
  });

  it('going back to Any status after Harvested shows the active crops again', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    await pickStatus(tree, 'any');
    expect(cardIds(tree)).toEqual(['crop-carrot', 'crop-cabbage', 'crop-tomato']);
    expect(sectionTitle(tree)).toBe(t('farmer.crops.calendar.sectionActive'));
  });
});

describe('Harvested selected', () => {
  it('loads HARVESTED crops lazily, once, and shows a skeleton under the filters while loading', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockReturnValue(new Promise(() => undefined));
    const tree = await render(<ProduceCalendarScreen />);
    expect(cropsApi.listAllHarvestedFarmCrops).not.toHaveBeenCalled();
    expect(host(tree, 'Skeleton')).toHaveLength(0);

    await pickStatus(tree, 'harvested');
    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(1);
    expect(host(tree, 'Skeleton').length).toBeGreaterThan(0);
    // Filters stay usable while the harvested list loads.
    expect(statusButton(tree)).toBeDefined();
    expect(cards(tree)).toHaveLength(0);
  });

  it('shows the harvested crops, newest harvest first, under "HARVESTED CROPS", with harvested wording', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');

    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(1);
    expect(cardIds(tree)).toEqual(['crop-beetroot', 'crop-beans']);
    expect(sectionTitle(tree)).toBe(t('farmer.crops.calendar.sectionHarvested'));
    expect(t('farmer.crops.calendar.sectionHarvested')).toBe('HARVESTED CROPS');

    const beans = textOf(cards(tree)[1]!);
    expect(beans).toContain('Beans — French Bush');
    expect(beans).toContain(t('farmer.crops.calendar.harvestedOn', { date: '25 Aug 2026' }));
    expect(t('farmer.crops.calendar.harvestedOn', { date: '25 Aug 2026' })).toBe('Harvested 25 Aug 2026');
    expect(beans).toContain(t('farmer.crops.harvestedCrops.seasonDays', { days: 85 }));
    // Nothing that implies the crop is still growing.
    expect(beans).not.toContain('days old');
    expect(beans).not.toContain('Harvest in');
    expect(beans).not.toContain(t('farmer.crops.calendar.statusDueToday'));
    expect(textOf(cards(tree)[0]!)).toContain('Harvested 10 Sep 2026');

    // No harvested card uses the green "ready" badge (its background is the emerald token).
    for (const card of cards(tree)) {
      const greenBadges = card.findAll(
        (n) =>
          (n.type as unknown) === 'View' &&
          (n.props.style as { backgroundColor?: string } | undefined)?.backgroundColor === P.twEmerald100,
      );
      expect(greenBadges).toHaveLength(0);
    }
  });

  it('never repeats the request when Harvested is picked again', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    await pickStatus(tree, 'ready');
    await pickStatus(tree, 'harvested');
    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(1);
    expect(cardIds(tree)).toEqual(['crop-beetroot', 'crop-beans']);
  });

  it('the header keeps counting active crops ("N crops actively growing"), never harvested ones', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    expect(headerTexts(tree)).toContain(t('farmer.crops.activeCrops.countSubtitle', { count: 3 }));
    expect(headerTexts(tree)).not.toContain(t('farmer.crops.activeCrops.countSubtitle', { count: 2 }));
  });

  it('the zone filter applies to the harvested list', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    await pickZone(tree, 'Zone B');
    expect(cardIds(tree)).toEqual(['crop-beetroot']);

    await pickZone(tree, 'Zone A');
    expect(cardIds(tree)).toEqual(['crop-beans']);
  });

  it('a zone with no harvested crop shows the existing filtered-empty message', async () => {
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    await pickZone(tree, 'Zone C');
    expect(cards(tree)).toHaveLength(0);
    const empty = host(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(empty[0]!.props.title).toBe(t('farmer.crops.calendar.emptyFilteredTitle'));
    expect(empty[0]!.props.message).toBe(t('farmer.crops.calendar.emptyFilteredSubtitle'));
  });

  it('no harvested crops at all: "No harvested crops yet"', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue(harvestedResult([]));
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');
    expect(cards(tree)).toHaveLength(0);
    const empty = host(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(empty[0]!.props.title).toBe(t('farmer.crops.harvestedCrops.emptyTitle'));
    expect(empty[0]!.props.title).toBe('No harvested crops yet');
  });

  it('a harvested load error does not break the active list, and Retry loads again', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockRejectedValueOnce(new Error('offline'));
    const tree = await render(<ProduceCalendarScreen />);
    await pickStatus(tree, 'harvested');

    const error = host(tree, 'ErrorState');
    expect(error).toHaveLength(1);
    // The rest of the screen is still there.
    expect(statusButton(tree)).toBeDefined();
    expect(headerTexts(tree)).toContain(t('farmer.crops.activeCrops.countSubtitle', { count: 3 }));

    // The active list is untouched.
    await pickStatus(tree, 'any');
    expect(host(tree, 'ErrorState')).toHaveLength(0);
    expect(cardIds(tree)).toEqual(['crop-carrot', 'crop-cabbage', 'crop-tomato']);

    await pickStatus(tree, 'harvested');
    const retry = host(tree, 'ErrorState')[0]!;
    await act(async () => {
      await retry.props.onRetry();
    });
    await flush();
    expect(host(tree, 'ErrorState')).toHaveLength(0);
    expect(cardIds(tree)).toEqual(['crop-beetroot', 'crop-beans']);
  });

  it('tapping a harvested card opens Crop Detail with that crop marked HARVESTED', async () => {
    const onNavigateToCropDetail = vi.fn();
    const tree = await render(<ProduceCalendarScreen onNavigateToCropDetail={onNavigateToCropDetail} />);
    await pickStatus(tree, 'harvested');

    act(() => byTestId(tree, 'produceCalendar.card.crop-beans')[0]!.props.onPress());
    expect(onNavigateToCropDetail).toHaveBeenCalledTimes(1);
    const passed = onNavigateToCropDetail.mock.calls[0]![0] as { id: string; name: string; cropStatus?: string };
    expect(passed.id).toBe('crop-beans');
    expect(passed.name).toBe('Beans');
    expect(passed.cropStatus).toBe('HARVESTED');
  });

  it('tapping an active card still opens Crop Detail without a HARVESTED mark', async () => {
    const onNavigateToCropDetail = vi.fn();
    const tree = await render(<ProduceCalendarScreen onNavigateToCropDetail={onNavigateToCropDetail} />);
    act(() => byTestId(tree, 'produceCalendar.card.crop-carrot')[0]!.props.onPress());
    const passed = onNavigateToCropDetail.mock.calls[0]![0] as { id: string; cropStatus?: string };
    expect(passed.id).toBe('crop-carrot');
    expect(passed.cropStatus).toBeUndefined();
  });
});

describe('i18n', () => {
  const NEW_KEYS = ['farmer.crops.calendar.sectionHarvested', 'farmer.crops.calendar.harvestedOn'] as const;
  const taCatalogue = ta as Record<string, string>;
  const enCatalogue = en as Record<string, string>;

  it.each(NEW_KEYS)('%s exists in en and ta, with the same placeholders', (key) => {
    expect(enCatalogue[key]).toBeTruthy();
    expect(taCatalogue[key]).toBeTruthy();
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    expect(placeholders(taCatalogue[key]!)).toEqual(placeholders(enCatalogue[key]!));
  });
});

describe('BR-263: Produce Calendar crop pictures are the crop type\'s own, never a stock photo or drawing', () => {
  const SIGNED = 'https://example.test/carrot.png';
  const pictures = (tree: renderer.ReactTestRenderer) =>
    host(tree, 'Image').filter((n) => n.props.accessibilityRole === 'image');

  async function renderWith(carrot: FarmCropResponse): Promise<renderer.ReactTestRenderer> {
    cropsApi.listFarmCrops.mockImplementation(async (plotId: string) => ({
      items: [carrot].filter((c) => c.plotId === plotId),
      page: { hasMore: false, nextCursor: null },
    }));
    return render(<ProduceCalendarScreen />);
  }

  it('BR-263: a crop with a cropImageUrl shows that picture on its card', async () => {
    const tree = await renderWith({ ...CARROT, cropImageUrl: SIGNED });
    const shown = pictures(tree);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.source).toEqual({ uri: SIGNED });
    expect(shown[0]!.props.accessibilityLabel).toBe('Carrot');
  });

  it('BR-263: a crop without a cropImageUrl shows the empty tile: no <Image> (even for Carrot)', async () => {
    const tree = await renderWith({ ...CARROT, cropImageUrl: null });
    expect(cardIds(tree)).toEqual(['crop-carrot']);
    expect(host(tree, 'Image')).toHaveLength(0);
  });

  it('BR-263: a picture that fails to load leaves the empty tile', async () => {
    const tree = await renderWith({ ...CARROT, cropImageUrl: SIGNED });
    act(() => {
      pictures(tree)[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(host(tree, 'Image')).toHaveLength(0);
  });
});
