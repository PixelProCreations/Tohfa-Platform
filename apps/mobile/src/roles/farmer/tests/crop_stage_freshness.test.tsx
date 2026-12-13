/**
 * BR-254 freshness: after a milestone moves a crop's stage, the screens the
 * farmer navigates back to must show the server's status, not a stale one.
 *
 * The farmer app renders one screen at a time (App.tsx's switcher), so going
 * back REMOUNTS the previous screen. These tests pin that each of those screens
 * reads the server on every mount rather than reusing a snapshot:
 *  - Crop Detail re-reads the farm_crops row, and that row's status wins over
 *    the (possibly stale) selected-crop snapshot it was opened with;
 *  - All Active Crops, Harvested Crops and the Produce Calendar re-query their
 *    lists, so a crop that just became HARVESTED leaves the active lists and
 *    shows up under Harvested (and the reverse after a revert).
 *
 * Plain Node + react-test-renderer, API modules mocked (same approach as
 * harvested_crops_screen.test.tsx / produce_calendar_harvested_filter.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Alert: { alert: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  ImageBackground: 'ImageBackground',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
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
  appAlert: () => undefined,
  Button: 'Button',
  EmptyState: ({ title }: { title: string }) => React.createElement('EmptyState', { title }, title),
  ErrorState: ({ onRetry }: { onRetry: () => void }) => React.createElement('ErrorState', { onRetry }),
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const cropsApi = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  listAllHarvestedFarmCrops: vi.fn(),
  listFarmCrops: vi.fn(),
  getFarmCrop: vi.fn(),
  getNpkContribution: vi.fn(),
  listCropMilestones: vi.fn(),
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...cropsApi,
}));

const diaryApi = vi.hoisted(() => ({ listDiaryPlots: vi.fn(), listDiaryEntries: vi.fn() }));
vi.mock('../api/farmDiary', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...diaryApi,
}));

const farmsApi = vi.hoisted(() => ({ getFarms: vi.fn() }));
vi.mock('../api/farms', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...farmsApi,
}));

const inputs = vi.hoisted(() => ({ loadInputApplications: vi.fn() }));
vi.mock('../screens/farm/crops/inputApplications', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...inputs,
}));

import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import { HarvestedCropsScreen } from '../screens/dashboard/HarvestedCropsScreen';
import { ProduceCalendarScreen } from '../screens/farm/crops/ProduceCalendarScreen';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import { t } from '../../../i18n/farmer';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

/** "Navigate away and back": the switcher unmounts the screen, then mounts it again. */
async function remount(tree: renderer.ReactTestRenderer, el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  act(() => tree.unmount());
  return render(el);
}

const allText = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => textOf(n))
    .join('\n');

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label);

const ZONE_A: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function dayFromToday(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function crop(status: FarmCropStatus, overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-beans',
    plotId: 'plot-1',
    cropMasterId: 'cm-beans',
    cropName: 'Beans',
    cropNameTa: null,
    cropIconKey: null,
    status,
    plantedOn: dayFromToday(-80),
    expectedHarvestOn: dayFromToday(40),
    actualHarvestOn: status === 'HARVESTED' ? dayFromToday(0) : null,
    expectedYieldKg: 400,
    actualYieldKg: null,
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

/** What the server holds for the farmer's one crop; tests flip it between mounts. */
let serverCrop: FarmCropResponse = crop('GROWING');

beforeEach(() => {
  vi.clearAllMocks();
  serverCrop = crop('GROWING');
  diaryApi.listDiaryPlots.mockResolvedValue([ZONE_A]);
  diaryApi.listDiaryEntries.mockResolvedValue({ items: [] });
  cropsApi.listAllActiveFarmCrops.mockImplementation(async () => ({
    plots: [ZONE_A],
    items: ['PLANNED', 'GROWING'].includes(serverCrop.status) ? [{ crop: serverCrop, plot: ZONE_A }] : [],
    complete: true,
  }));
  cropsApi.listAllHarvestedFarmCrops.mockImplementation(async () => ({
    plots: [ZONE_A],
    items: serverCrop.status === 'HARVESTED' ? [{ crop: serverCrop, plot: ZONE_A }] : [],
    complete: true,
  }));
  cropsApi.listFarmCrops.mockImplementation(async () => ({
    items: [serverCrop],
    page: { hasMore: false, nextCursor: null },
  }));
  cropsApi.getFarmCrop.mockImplementation(async () => serverCrop);
  cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 0, completedCount: 0, progressPct: 0 });
  cropsApi.getNpkContribution.mockResolvedValue({ n: 0, p: 0, k: 0 });
  farmsApi.getFarms.mockResolvedValue([]);
  inputs.loadInputApplications.mockResolvedValue([]);
});

describe('BR-254: lists re-read the server when the farmer comes back', () => {
  it('BR-254: All Active Crops drops a crop that became HARVESTED, and shows it again after a revert', async () => {
    const el = <ActiveCropsScreen onNavigateBack={vi.fn()} onNavigateToHarvestedCrops={vi.fn()} />;
    let tree = await render(el);
    expect(allText(tree)).toContain('Beans');

    serverCrop = crop('HARVESTED');
    tree = await remount(tree, el);
    expect(allText(tree)).not.toContain('Beans');

    serverCrop = crop('GROWING');
    tree = await remount(tree, el);
    expect(allText(tree)).toContain('Beans');
    expect(cropsApi.listAllActiveFarmCrops).toHaveBeenCalledTimes(3);
  });

  it('BR-254: Harvested Crops lists a crop as soon as its last milestone harvested it', async () => {
    const el = <HarvestedCropsScreen onNavigateBack={vi.fn()} />;
    let tree = await render(el);
    expect(byTestId(tree, 'harvestedCrops.card.crop-beans')).toHaveLength(0);

    serverCrop = crop('HARVESTED');
    tree = await remount(tree, el);
    expect(byTestId(tree, 'harvestedCrops.card.crop-beans')).toHaveLength(1);
  });

  it('BR-254: the Produce Calendar shows a PLANNED crop as growing once it started, and drops it once harvested', async () => {
    serverCrop = crop('PLANNED', { expectedHarvestOn: null });
    const el = <ProduceCalendarScreen />;
    let tree = await render(el);
    expect(byTestId(tree, 'produceCalendar.card.crop-beans')).toHaveLength(1);
    expect(allText(tree)).toContain(t('farmer.crops.activeCrops.statusPlanned'));

    serverCrop = crop('GROWING', { expectedHarvestOn: null });
    tree = await remount(tree, el);
    expect(allText(tree)).toContain(t('farmer.crops.activeCrops.statusGrowingNoDate'));
    expect(allText(tree)).not.toContain(t('farmer.crops.activeCrops.statusPlanned'));

    serverCrop = crop('HARVESTED');
    tree = await remount(tree, el);
    expect(byTestId(tree, 'produceCalendar.card.crop-beans')).toHaveLength(0);
  });
});

describe('BR-254: Crop Detail shows the server status, not the stale snapshot it was opened with', () => {
  const snapshot = (cropStatus?: FarmCropStatus): CropItem => ({
    id: 'crop-beans',
    name: 'Beans',
    variety: 'French Bush',
    cropType: 'custom',
    zone: 'Zone A',
    zoneShort: 'Zone A',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
    ...(cropStatus !== undefined ? { cropStatus } : {}),
  });

  it('BR-254: a crop opened as GROWING that the last milestone harvested comes back read-only, status Harvested', async () => {
    serverCrop = crop('HARVESTED');
    const tree = await render(<CropDetailScreen crop={snapshot()} onEdit={vi.fn()} />);
    expect(cropsApi.getFarmCrop).toHaveBeenCalledWith('crop-beans');
    expect(allText(tree)).toContain(t('farmer.crops.status.harvested'));
    expect(byLabel(tree, t('farmer.cropDetail.a11y.edit'))).toHaveLength(0);
  });

  it('BR-254: a crop opened from Harvested Crops whose last milestone was reverted shows Growing, editable again', async () => {
    serverCrop = crop('GROWING');
    const tree = await render(<CropDetailScreen crop={snapshot('HARVESTED')} onEdit={vi.fn()} />);
    expect(allText(tree)).toContain(t('farmer.crops.status.growing'));
    expect(byLabel(tree, t('farmer.cropDetail.a11y.edit'))).toHaveLength(1);
  });

  it('BR-254: a PLANNED crop whose first milestone was ticked shows Growing on return', async () => {
    serverCrop = crop('PLANNED');
    const el = <CropDetailScreen crop={snapshot('PLANNED')} onEdit={vi.fn()} />;
    let tree = await render(el);
    expect(allText(tree)).toContain(t('farmer.crops.status.planned'));

    serverCrop = crop('GROWING');
    tree = await remount(tree, el);
    expect(allText(tree)).toContain(t('farmer.crops.status.growing'));
    expect(allText(tree)).not.toContain(t('farmer.crops.status.planned'));
  });
});
