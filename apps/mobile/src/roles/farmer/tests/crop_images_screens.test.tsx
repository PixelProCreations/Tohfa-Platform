/**
 * BR-263: the crop type's picture on the farmer crop screens.
 *
 *  - All Active Crops: each card's thumbnail is the picture; a crop type without
 *    one keeps today's leaf icon tile;
 *  - Crop Detail: the hero's thumbnail slot shows the picture (labelled with the
 *    crop name); without one it is today's thumbnail;
 *  - New Crop picker: each crop row shows a small thumbnail beside its name; a
 *    crop type without one is today's plain row (no empty box).
 *
 * Plain Node + react-test-renderer, API modules mocked (same approach as
 * crop_stage_freshness.test.tsx and new_crop_picker_scroll.test.tsx).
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
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  useWindowDimensions: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }),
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
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const cropsApi = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  listAllHarvestedFarmCrops: vi.fn(),
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...cropsApi,
}));

const cropDetailHook = vi.hoisted(() => ({ useCropDetail: vi.fn() }));
vi.mock('../screens/farm/crops/cropDetail/useCropDetail', () => cropDetailHook);

import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import { PickerModals } from '../screens/farm/crops/newCrop/PickerModals';
import type { NewCropFormApi } from '../screens/farm/crops/newCrop/useNewCropForm';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';

const SIGNED = 'http://api.test/storage/crop_image/carrot.png?expires=x&sig=abc123';
const ZONE_A: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function dayFromToday(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-carrot',
    plotId: 'plot-1',
    cropMasterId: 'cm-carrot',
    cropName: 'Carrot',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: SIGNED,
    status: 'GROWING',
    plantedOn: dayFromToday(-30),
    expectedHarvestOn: dayFromToday(60),
    actualHarvestOn: null,
    expectedYieldKg: 100,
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
    ...overrides,
  };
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

const imagesIn = (node: ReactTestInstance) => node.findAll((n) => (n.type as unknown) === 'Image');
const pictureOf = (node: ReactTestInstance, uri: string) =>
  imagesIn(node).filter((n) => (n.props.source as { uri?: string } | undefined)?.uri === uri);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('BR-263 All Active Crops cards', () => {
  it('BR-263: an imaged crop card shows its picture; a crop type without one keeps the leaf icon tile', async () => {
    const carrot = farmCrop();
    const leek = farmCrop({ id: 'crop-leek', cropMasterId: 'cm-leek', cropName: 'Leek', cropImageUrl: null });
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({
      plots: [ZONE_A],
      items: [{ crop: carrot, plot: ZONE_A }, { crop: leek, plot: ZONE_A }],
      complete: true,
    });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [ZONE_A], items: [], complete: true });

    const tree = await render(<ActiveCropsScreen onNavigateBack={() => undefined} />);
    const cards = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && imagesIn(n).length + n.findAll((c) => (c.type as unknown) === 'Svg').length > 0 &&
        n.findAll((c) => (c.type as unknown) === 'Text' && (c.children[0] === 'Carrot' || c.children[0] === 'Leek')).length > 0,
    );
    const cardOf = (name: string) =>
      cards.find((c) => c.findAll((t) => (t.type as unknown) === 'Text' && t.children[0] === name).length > 0)!;

    const carrotPics = pictureOf(cardOf('Carrot'), SIGNED);
    expect(carrotPics).toHaveLength(1);
    expect(carrotPics[0]!.props.resizeMode).toBe('contain');
    expect(carrotPics[0]!.props.accessibilityLabel).toBe('Carrot');

    // Leek: no image at all, the old leaf icon (an Svg) inside the tile.
    expect(imagesIn(cardOf('Leek'))).toHaveLength(0);
    expect(cardOf('Leek').findAll((n) => (n.type as unknown) === 'Svg').length).toBeGreaterThan(0);
  });

  it('BR-263: a picture that fails to load (expired URL) falls back to the leaf icon', async () => {
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({ plots: [ZONE_A], items: [{ crop: farmCrop(), plot: ZONE_A }], complete: true });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [ZONE_A], items: [], complete: true });

    const tree = await render(<ActiveCropsScreen onNavigateBack={() => undefined} />);
    const [pic] = pictureOf(tree.root, SIGNED);
    expect(pic).toBeDefined();
    act(() => {
      pic!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(pictureOf(tree.root, SIGNED)).toHaveLength(0);
  });
});

describe('BR-263 Crop Detail hero', () => {
  function cropItem(overrides: Partial<CropItem> = {}): CropItem {
    return {
      id: 'crop-carrot',
      name: 'Carrot',
      variety: 'Carrot',
      cropType: 'carrot',
      zone: 'Zone A',
      zoneShort: 'Zone A',
      area: '',
      daysOld: 30,
      statusType: 'growing',
      statusDays: 60,
      statusText: '',
      accentColor: 'green',
      ...overrides,
    };
  }

  function detailHook(crop: FarmCropResponse) {
    cropDetailHook.useCropDetail.mockReturnValue({
      farmCrop: crop,
      cropPlot: ZONE_A,
      diaryEntries: [],
      linked: {
        milestones: { status: 'loading' },
        inputs: { status: 'loading' },
        workforce: { status: 'loading' },
        npk: { status: 'loading' },
      },
      loadingCrop: false,
      cropError: null,
      loadCropDetail: vi.fn(),
    });
  }

  it('BR-263: the hero thumbnail slot shows the crop picture, labelled with the crop name', async () => {
    detailHook(farmCrop());
    const tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    const pics = pictureOf(tree.root, SIGNED);
    expect(pics).toHaveLength(1);
    expect(pics[0]!.props.resizeMode).toBe('contain');
    expect(pics[0]!.props.accessibilityLabel).toBe('Carrot');
  });

  it('BR-263: a crop type without a picture keeps today\'s hero (no crop picture)', async () => {
    detailHook(farmCrop({ cropImageUrl: null }));
    const tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    expect(pictureOf(tree.root, SIGNED)).toHaveLength(0);
  });
});

describe('BR-263 New Crop picker rows', () => {
  function form(): NewCropFormApi {
    return {
      state: {
        showCropPicker: true,
        showZonePicker: false,
        showUnitPicker: false,
        selectedCropMasterId: null,
        selectedPlotId: null,
        quantityUnit: 'kg',
        cropMasterList: [
          { id: 'cm-carrot', name: 'Carrot', imageUrl: SIGNED },
          { id: 'cm-leek', name: 'Leek', imageUrl: null },
        ],
        plots: [],
      },
      set: vi.fn(),
      selectCrop: vi.fn(),
      selectZone: vi.fn(),
    } as unknown as NewCropFormApi;
  }

  it('BR-263: each crop row shows a thumbnail beside its name; a crop without a picture is today\'s plain row', async () => {
    const tree = await render(<PickerModals form={form()} />);
    const rows = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((t) => (t.type as unknown) === 'Text').length === 1,
    );
    const rowOf = (name: string) =>
      rows.find((r) => r.findAll((t) => (t.type as unknown) === 'Text' && t.children[0] === name).length > 0)!;

    const pics = pictureOf(rowOf('Carrot'), SIGNED);
    expect(pics).toHaveLength(1);
    expect(pics[0]!.props.resizeMode).toBe('contain');
    expect(pics[0]!.props.accessibilityLabel).toBe('Carrot');
    expect(imagesIn(rowOf('Leek'))).toHaveLength(0);
  });
});
