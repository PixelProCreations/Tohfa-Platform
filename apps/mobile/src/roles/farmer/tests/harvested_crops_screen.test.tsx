/**
 * Harvested Crops screen + its entry row on All Active Crops.
 *
 * HARVESTED crops used to be reachable nowhere. HarvestedCropsScreen lists them
 * (server data only: listAllHarvestedFarmCrops), newest harvest first, and a tap
 * opens the existing Crop Detail exactly as All Active Crops does. All Active
 * Crops gets one "Harvested crops (N) ›" row between its filter chips and its
 * card list; nothing else on that screen changes.
 *
 * Plain Node + react-test-renderer, native modules mocked (same approach as
 * create_listing_crop_picker.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('EmptyState', { testID }, title),
  ErrorState: ({ onRetry }: { onRetry: () => void }) => React.createElement('ErrorState', { onRetry }),
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const cropsApi = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  listAllHarvestedFarmCrops: vi.fn(),
  listFarmCrops: vi.fn(),
}));
vi.mock('../api/crops', () => cropsApi);

import { HarvestedCropsScreen } from '../screens/dashboard/HarvestedCropsScreen';
import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import { t } from '../../../i18n/farmer';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return tree;
}

const host = (tree: renderer.ReactTestRenderer, type: string) =>
  tree.root.findAll((n) => (n.type as unknown) === type);

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

function plot(overrides: Partial<DiaryPlot> = {}): DiaryPlot {
  return { id: 'plot-1', name: 'Zone A', areaAcres: 1.5, ...overrides };
}

function crop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-beans',
    plotId: 'plot-1',
    cropMasterId: 'cm-beans',
    cropName: 'Beans',
    cropNameTa: null,
    cropIconKey: null,
    status: 'HARVESTED',
    plantedOn: '2026-06-01',
    expectedHarvestOn: '2026-08-20',
    actualHarvestOn: '2026-08-25',
    expectedYieldKg: 400,
    actualYieldKg: 380,
    seedVariety: 'French Bush',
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

const BEANS = crop();
const BEETROOT = crop({
  id: 'crop-beetroot',
  cropName: 'Beetroot',
  seedVariety: 'Detroit Dark Red',
  plantedOn: '2026-07-01',
  actualHarvestOn: '2026-09-10',
  actualYieldKg: null,
});

beforeEach(() => {
  cropsApi.listAllActiveFarmCrops.mockReset();
  cropsApi.listAllHarvestedFarmCrops.mockReset();
});

describe('HarvestedCropsScreen', () => {
  it('loads only harvested crops from the server and shows a skeleton while loading', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockReturnValue(new Promise(() => undefined));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<HarvestedCropsScreen onNavigateBack={vi.fn()} />);
    });
    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(1);
    expect(cropsApi.listAllActiveFarmCrops).not.toHaveBeenCalled();
    expect(host(tree, 'Skeleton').length).toBeGreaterThan(0);
    expect(byTestId(tree, 'harvestedCrops.card.crop-beans')).toHaveLength(0);
  });

  it('header: back button, title and count subtitle, and no Add Crop button', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }, { crop: BEETROOT, plot: plot() }],
      complete: true,
    });
    const onNavigateBack = vi.fn();
    const tree = await render(<HarvestedCropsScreen onNavigateBack={onNavigateBack} />);

    const texts = host(tree, 'Text').map((n) => textOf(n));
    expect(texts).toContain(t('farmer.crops.harvestedCrops.title'));
    expect(texts).toContain(t('farmer.crops.harvestedCrops.countSubtitle', { count: 2 }));
    expect(texts.join('|')).not.toContain('Add Crop');

    const back = host(tree, 'TouchableOpacity').find(
      (n) => n.props.accessibilityLabel === t('farmer.crops.harvestedCrops.backA11y'),
    );
    expect(back).toBeDefined();
    act(() => back!.props.onPress());
    expect(onNavigateBack).toHaveBeenCalledTimes(1);
  });

  it('summary bar: Harvested count | Total Yield | Last Harvest', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }, { crop: BEETROOT, plot: plot() }],
      complete: true,
    });
    const tree = await render(<HarvestedCropsScreen onNavigateBack={vi.fn()} />);

    const summary = byTestId(tree, 'harvestedCrops.summary')[0]!;
    const texts = summary.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
    expect(texts).toEqual([
      '2',
      t('farmer.crops.harvestedCrops.summaryHarvested'),
      t('farmer.crops.harvestedCrops.yieldKg', { qty: 380 }),
      t('farmer.crops.harvestedCrops.summaryTotalYield'),
      '10 Sep 2026',
      t('farmer.crops.harvestedCrops.summaryLastHarvest'),
    ]);
  });

  it('cards: newest harvest first, identity block, dates, season length and yield ("—" when not recorded)', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }, { crop: BEETROOT, plot: plot() }],
      complete: true,
    });
    const tree = await render(<HarvestedCropsScreen onNavigateBack={vi.fn()} />);

    const cards = tree.root.findAll(
      (n) => typeof n.type === 'string' && typeof n.props.testID === 'string' && /^harvestedCrops\.card\.[^.]+$/.test(n.props.testID),
    );
    expect(cards.map((c) => c.props.testID)).toEqual(['harvestedCrops.card.crop-beetroot', 'harvestedCrops.card.crop-beans']);

    const beans = textOf(cards[1]!);
    expect(beans).toContain('Beans');
    expect(beans).toContain('Zone A · French Bush');
    expect(beans).toContain(t('farmer.crops.activeCrops.areaAcres', { area: 1.5 }));
    expect(beans).toContain('Planted 1 Jun 2026 → Harvested 25 Aug 2026');
    expect(beans).toContain(t('farmer.crops.harvestedCrops.seasonDays', { days: 85 }));
    expect(beans).toContain(t('farmer.crops.harvestedCrops.yieldLine', { yield: t('farmer.crops.harvestedCrops.yieldKg', { qty: 380 }) }));
    expect(beans).toContain(t('farmer.crops.status.harvested'));
    // No growth progress bar on a harvested card.
    expect(beans).not.toContain('%');

    expect(textOf(cards[0]!)).toContain(t('farmer.crops.harvestedCrops.yieldLine', { yield: '—' }));
  });

  it('tapping a card opens Crop Detail with that crop, marked HARVESTED', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }],
      complete: true,
    });
    const onNavigateToCropDetail = vi.fn();
    const tree = await render(
      <HarvestedCropsScreen onNavigateBack={vi.fn()} onNavigateToCropDetail={onNavigateToCropDetail} />,
    );

    act(() => byTestId(tree, 'harvestedCrops.card.crop-beans')[0]!.props.onPress());
    expect(onNavigateToCropDetail).toHaveBeenCalledTimes(1);
    const passed = onNavigateToCropDetail.mock.calls[0]![0] as { id: string; name: string; cropStatus?: string };
    expect(passed.id).toBe('crop-beans');
    expect(passed.name).toBe('Beans');
    expect(passed.cropStatus).toBe('HARVESTED');
  });

  it('empty state: "No harvested crops yet" and no cards', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [plot()], items: [], complete: true });
    const tree = await render(<HarvestedCropsScreen onNavigateBack={vi.fn()} />);

    const empty = host(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(textOf(empty[0]!)).toBe(t('farmer.crops.harvestedCrops.emptyTitle'));
    expect(t('farmer.crops.harvestedCrops.emptyTitle')).toBe('No harvested crops yet');
    expect(tree.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('harvestedCrops.card.'))).toHaveLength(0);
  });

  it('error state with Retry, and Retry loads again', async () => {
    cropsApi.listAllHarvestedFarmCrops.mockRejectedValueOnce(new Error('offline'));
    const tree = await render(<HarvestedCropsScreen onNavigateBack={vi.fn()} />);

    const error = host(tree, 'ErrorState');
    expect(error).toHaveLength(1);

    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }],
      complete: true,
    });
    await act(async () => {
      await error[0]!.props.onRetry();
    });
    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(2);
    expect(host(tree, 'ErrorState')).toHaveLength(0);
    expect(byTestId(tree, 'harvestedCrops.card.crop-beans')).toHaveLength(1);
  });
});

describe('All Active Crops: the "Harvested crops (N) ›" entry row', () => {
  const ACTIVE = crop({ id: 'crop-carrot', cropName: 'Carrot', status: 'GROWING', actualHarvestOn: null, actualYieldKg: null });

  it('shows the harvested count, loaded with the same load(), and navigates on tap', async () => {
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [plot()], items: [{ crop: ACTIVE, plot: plot() }], complete: true });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({
      plots: [plot()],
      items: [{ crop: BEANS, plot: plot() }, { crop: BEETROOT, plot: plot() }],
      complete: true,
    });
    const onNavigateToHarvestedCrops = vi.fn();
    const tree = await render(
      <ActiveCropsScreen onNavigateBack={vi.fn()} onNavigateToHarvestedCrops={onNavigateToHarvestedCrops} />,
    );

    expect(cropsApi.listAllHarvestedFarmCrops).toHaveBeenCalledTimes(1);
    const row = byTestId(tree, 'activeCrops.harvestedLink');
    expect(row).toHaveLength(1);
    expect(textOf(row[0]!)).toBe(t('farmer.crops.activeCrops.harvestedLink', { count: 2 }));
    expect(t('farmer.crops.activeCrops.harvestedLink', { count: 2 })).toBe('Harvested crops (2)');
    expect(row[0]!.props.accessibilityLabel).toBe(t('farmer.crops.activeCrops.harvestedLinkA11y'));

    act(() => row[0]!.props.onPress());
    expect(onNavigateToHarvestedCrops).toHaveBeenCalledTimes(1);
  });

  it('sits between the filter chips and the crop card list', async () => {
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [plot()], items: [{ crop: ACTIVE, plot: plot() }], complete: true });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [plot()], items: [], complete: true });
    const tree = await render(<ActiveCropsScreen onNavigateBack={vi.fn()} onNavigateToHarvestedCrops={vi.fn()} />);

    const order = tree.root
      .findAll(
        (n) =>
          typeof n.type === 'string' &&
          ((n.type as unknown) === 'ScrollView' ||
            n.props.testID === 'activeCrops.harvestedLink' ||
            ((n.type as unknown) === 'TouchableOpacity' && textOf(n).startsWith('Growing ('))),
      )
      .map((n) => ((n.type as unknown) === 'ScrollView' ? 'list' : n.props.testID === 'activeCrops.harvestedLink' ? 'row' : 'chips'));
    expect(order).toEqual(['chips', 'row', 'list']);
    expect(textOf(byTestId(tree, 'activeCrops.harvestedLink')[0]!)).toBe(t('farmer.crops.activeCrops.harvestedLink', { count: 0 }));
  });

  it('is not shown when no navigation target is wired', async () => {
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [plot()], items: [{ crop: ACTIVE, plot: plot() }], complete: true });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [plot()], items: [], complete: true });
    const tree = await render(<ActiveCropsScreen onNavigateBack={vi.fn()} />);
    expect(byTestId(tree, 'activeCrops.harvestedLink')).toHaveLength(0);
  });

  it('a failed harvested count never breaks the active list: the row stays, without a number', async () => {
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [plot()], items: [{ crop: ACTIVE, plot: plot() }], complete: true });
    cropsApi.listAllHarvestedFarmCrops.mockRejectedValue(new Error('offline'));
    const tree = await render(<ActiveCropsScreen onNavigateBack={vi.fn()} onNavigateToHarvestedCrops={vi.fn()} />);

    expect(host(tree, 'ErrorState')).toHaveLength(0);
    expect(host(tree, 'Text').map((n) => textOf(n))).toContain('Carrot');
    const row = byTestId(tree, 'activeCrops.harvestedLink');
    expect(row).toHaveLength(1);
    expect(textOf(row[0]!)).toBe(t('farmer.crops.activeCrops.harvestedLinkNoCount'));
  });
});
