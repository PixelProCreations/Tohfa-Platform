/**
 * BR-263s (BR-263 item 10): crop category support on the farmer crop screens.
 *
 *  - New Crop picker: a category chip row over the crop list filters it; each row shows its
 *    category as a muted line; the chosen crop's category shows in the Crop field;
 *  - All Active Crops: the same chip row, combined with the existing status tabs; cards show the
 *    category line;
 *  - Create Listing step 1: the same chip row over the growable crops; rows show the category;
 *  - Crop Detail: the hero shows the category under the crop name (Tamil label, server-name fallback).
 *
 * Plain Node + react-test-renderer, API modules mocked (same approach as
 * crop_images_screens.test.tsx).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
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
  TextInput: 'TextInput',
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
  G: 'G',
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

const listingsApi = vi.hoisted(() => ({ listGrowableCrops: vi.fn() }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...listingsApi,
}));
vi.mock('../screens/listings/cropImages', () => ({ cropPhotoFor: () => null }));

const cropDetailHook = vi.hoisted(() => ({ useCropDetail: vi.fn() }));
vi.mock('../screens/farm/crops/cropDetail/useCropDetail', () => cropDetailHook);

import { setLocale, t } from '../../../i18n/farmer';
import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import { CreateListingScreen } from '../screens/listings/CreateListingScreen';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import { CropCategoryChips } from '../screens/farm/crops/CropCategoryChips';
import { BasicStep } from '../screens/farm/crops/newCrop/BasicStep';
import { PickerModals } from '../screens/farm/crops/newCrop/PickerModals';
import type { NewCropFormApi } from '../screens/farm/crops/newCrop/useNewCropForm';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';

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
    cropImageUrl: null,
    categorySlug: 'vegetables',
    categoryName: 'Vegetables',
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

const textOf = (n: ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('');

const texts = (node: ReactTestInstance): string[] =>
  node.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));

/** The category chips (TouchableOpacity with a `cropCategory.` testID), in order, by label. */
const chipsIn = (node: ReactTestInstance) =>
  node.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && String(n.props.testID ?? '').includes('.cropCategory.'));

async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}

const chipLabeled = (node: ReactTestInstance, label: string) => chipsIn(node).find((c) => textOf(c) === label)!;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  setLocale('en');
});

describe('BR-263s CropCategoryChips', () => {
  it('BR-263s: renders All plus one chip per category, marks the selected one and reports a press', async () => {
    const onChange = vi.fn();
    const tree = await render(
      <CropCategoryChips
        categories={[{ key: 'vegetables', label: 'Vegetables' }, { key: 'fruits', label: 'Fruits' }]}
        selected="fruits"
        onChange={onChange}
        testID="test"
      />,
    );
    const chips = chipsIn(tree.root);
    expect(chips.map((c) => textOf(c))).toEqual([t('farmer.cropCategory.all'), 'Vegetables', 'Fruits']);
    expect(chips.map((c) => c.props.accessibilityState?.selected)).toEqual([false, false, true]);
    await press(chips[1]!);
    expect(onChange).toHaveBeenLastCalledWith('vegetables');
    await press(chips[0]!);
    expect(onChange).toHaveBeenLastCalledWith(null);
    // A horizontal scroller, so a long row never wraps the screen.
    expect(tree.root.findAll((n) => (n.type as unknown) === 'ScrollView')[0]!.props.horizontal).toBe(true);
  });

  it('BR-263s: renders nothing with fewer than two categories (nothing to filter)', async () => {
    const one = await render(<CropCategoryChips categories={[{ key: 'fruits', label: 'Fruits' }]} selected={null} onChange={vi.fn()} />);
    expect(one.toJSON()).toBeNull();
    const none = await render(<CropCategoryChips categories={[]} selected={null} onChange={vi.fn()} />);
    expect(none.toJSON()).toBeNull();
  });

  it('BR-263s: CropCategoryChips.tsx and cropCategories.ts have no hex colour, no numeric layout literal and no inline English', () => {
    for (const file of ['../screens/farm/crops/CropCategoryChips.tsx', '../screens/farm/crops/cropCategories.ts']) {
      const src = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
      expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src).not.toMatch(
        /\b(width|height|padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|borderRadius|fontSize)\s*:\s*-?\d+/,
      );
      expect(src).not.toMatch(/accessibilityLabel="/);
    }
  });
});

describe('BR-263s New Crop picker', () => {
  function form(selectedCropMasterId: string | null = null): NewCropFormApi {
    return {
      state: {
        showCropPicker: true,
        showZonePicker: false,
        showUnitPicker: false,
        selectedCropMasterId,
        selectedPlotId: null,
        quantityUnit: 'kg',
        cropName: selectedCropMasterId === 'cm-mango' ? 'Mango' : '',
        selectedZone: 'Zone A',
        areaAcres: '',
        seedVariety: '',
        seedCompany: '',
        quantityUsed: '',
        costRs: '',
        fieldErrors: {},
        cropMasterList: [
          { id: 'cm-carrot', name: 'Carrot', imageUrl: null, categorySlug: 'vegetables', categoryName: 'Vegetables' },
          { id: 'cm-mango', name: 'Mango', imageUrl: null, categorySlug: 'fruits', categoryName: 'Fruits' },
          { id: 'cm-cumin', name: 'Cumin', imageUrl: null, categorySlug: 'spices', categoryName: 'Spices' },
          { id: 'cm-beans', name: 'Beans', imageUrl: null, categorySlug: 'vegetables', categoryName: 'Vegetables' },
        ],
        plots: [],
      },
      set: vi.fn(),
      selectCrop: vi.fn(),
      selectZone: vi.fn(),
    } as unknown as NewCropFormApi;
  }

  const cropModal = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'Modal')[0]!;
  /** The crop rows: the TouchableOpacitys inside the vertical (non-horizontal) list ScrollView. */
  const rowsOf = (tree: renderer.ReactTestRenderer) =>
    cropModal(tree)
      .findAll((n) => (n.type as unknown) === 'ScrollView' && n.props.horizontal !== true)[0]!
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity');

  it('BR-263s: a category chip row sits above the crop list (All, Vegetables, Fruits, Spices) and filters it', async () => {
    const f = form();
    const tree = await render(<PickerModals form={f} />);
    const chips = chipsIn(cropModal(tree));
    expect(chips.map((c) => textOf(c))).toEqual([t('farmer.cropCategory.all'), 'Vegetables', 'Fruits', 'Spices']);
    expect(rowsOf(tree)).toHaveLength(4);

    await press(chipLabeled(cropModal(tree), 'Vegetables'));
    expect(rowsOf(tree).map((r) => texts(r)[0])).toEqual(['Carrot', 'Beans']);

    await press(chipLabeled(cropModal(tree), 'Spices'));
    const [cumin] = rowsOf(tree);
    expect(rowsOf(tree)).toHaveLength(1);
    await press(cumin!);
    expect(f.selectCrop).toHaveBeenCalledWith(expect.objectContaining({ id: 'cm-cumin' }));

    await press(chipLabeled(cropModal(tree), t('farmer.cropCategory.all')));
    expect(rowsOf(tree)).toHaveLength(4);
  });

  it('BR-263s: each crop row shows its category as a second, muted line', async () => {
    const tree = await render(<PickerModals form={form()} />);
    const mango = rowsOf(tree).find((r) => texts(r)[0] === 'Mango')!;
    expect(texts(mango)).toEqual(['Mango', 'Fruits']);
  });

  it('BR-263s: in Tamil the chips and rows use the Tamil category labels', async () => {
    setLocale('ta');
    const tree = await render(<PickerModals form={form()} />);
    expect(chipsIn(cropModal(tree)).map((c) => textOf(c)).slice(1)).toEqual(['காய்கறிகள்', 'பழங்கள்', 'மசாலாப் பொருட்கள்']);
    const mango = rowsOf(tree).find((r) => texts(r)[0] === 'Mango')!;
    expect(texts(mango)[1]).toBe('பழங்கள்');
  });

  it('BR-263s: the Crop field shows the chosen crop with its category', async () => {
    const validation = { onBlur: vi.fn(), messageFor: () => undefined };
    const tree = await render(<BasicStep form={form('cm-mango')} validation={validation as never} />);
    const field = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).startsWith('Mango'),
    )[0]!;
    expect(field).toBeDefined();
    expect(textOf(field)).toContain('Fruits');
  });
});

describe('BR-263s All Active Crops', () => {
  function mockCrops(): void {
    const carrot = farmCrop();
    const mango = farmCrop({ id: 'crop-mango', cropMasterId: 'cm-mango', cropName: 'Mango', categorySlug: 'fruits', categoryName: 'Fruits', expectedHarvestOn: dayFromToday(5) });
    const banana = farmCrop({ id: 'crop-banana', cropMasterId: 'cm-banana', cropName: 'Banana', categorySlug: 'fruits', categoryName: 'Fruits', expectedHarvestOn: dayFromToday(90) });
    cropsApi.listAllActiveFarmCrops.mockResolvedValue({
      plots: [ZONE_A],
      items: [carrot, mango, banana].map((crop) => ({ crop, plot: ZONE_A })),
      complete: true,
    });
    cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ plots: [ZONE_A], items: [], complete: true });
  }

  /** Card names, in order (each card is a TouchableOpacity holding the crop name Text first). */
  const cardNames = (tree: renderer.ReactTestRenderer) =>
    tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .filter((n) => ['Carrot', 'Mango', 'Banana'].includes(texts(n)[0] ?? ''))
      .map((n) => texts(n)[0]);

  it('BR-263s: the category chips filter the cards, together with the existing status tabs', async () => {
    mockCrops();
    const tree = await render(<ActiveCropsScreen onNavigateBack={() => undefined} />);
    expect(chipsIn(tree.root).map((c) => textOf(c))).toEqual([t('farmer.cropCategory.all'), 'Vegetables', 'Fruits']);
    expect(cardNames(tree)).toEqual(['Carrot', 'Mango', 'Banana']);

    await press(chipLabeled(tree.root, 'Fruits'));
    expect(cardNames(tree)).toEqual(['Mango', 'Banana']);

    // Status tab "Harvest Ready" (<= 15 days) AND category Fruits: only Mango.
    const harvestTab = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).startsWith('Harvest Ready'))[0]!;
    await press(harvestTab);
    expect(cardNames(tree)).toEqual(['Mango']);

    await press(chipLabeled(tree.root, 'Vegetables'));
    expect(cardNames(tree)).toEqual([]);
    // The empty state's "show all" resets the category filter too.
    const empty = tree.root.findAll((n) => (n.type as unknown) === 'EmptyState')[0]!;
    await act(async () => {
      (empty.props.action.onPress as () => void)();
    });
    expect(cardNames(tree)).toEqual(['Carrot', 'Mango', 'Banana']);
  });

  it('BR-263s: each card shows its category as a muted line', async () => {
    mockCrops();
    const tree = await render(<ActiveCropsScreen onNavigateBack={() => undefined} />);
    const mango = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && texts(n)[0] === 'Mango')[0]!;
    expect(texts(mango)).toContain('Fruits');
  });
});

describe('BR-263s Create Listing step 1', () => {
  const radios = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityRole === 'radio');

  it('BR-263s: the category chips filter the growable crops and each row shows its category', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'cm-carrot', slug: 'carrot', name: 'Carrot', nameTa: null, imageUrl: null, categorySlug: 'vegetables', categoryName: 'Vegetables' },
      { id: 'cm-mango', slug: 'mango', name: 'Mango', nameTa: null, imageUrl: null, categorySlug: 'fruits', categoryName: 'Fruits' },
      { id: 'cm-shroom', slug: 'oyster', name: 'Oyster Mushroom', nameTa: null, imageUrl: null, categorySlug: 'mushrooms', categoryName: 'Mushrooms' },
    ]);
    const tree = await render(<CreateListingScreen />);

    // Unknown category: the server name, after the known ones.
    expect(chipsIn(tree.root).map((c) => textOf(c))).toEqual([t('farmer.cropCategory.all'), 'Vegetables', 'Fruits', 'Mushrooms']);
    expect(radios(tree).map((r) => texts(r))).toEqual([
      ['Carrot', 'Vegetables'],
      ['Mango', 'Fruits'],
      ['Oyster Mushroom', 'Mushrooms'],
    ]);

    await press(chipLabeled(tree.root, 'Fruits'));
    expect(radios(tree).map((r) => texts(r)[0])).toEqual(['Mango']);
  });

  it('BR-263s: a crop chosen under one category is dropped when the filter hides it (Next is disabled again)', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'cm-carrot', slug: 'carrot', name: 'Carrot', nameTa: null, imageUrl: null, categorySlug: 'vegetables', categoryName: 'Vegetables' },
      { id: 'cm-mango', slug: 'mango', name: 'Mango', nameTa: null, imageUrl: null, categorySlug: 'fruits', categoryName: 'Fruits' },
    ]);
    const onNext = vi.fn();
    const tree = await render(<CreateListingScreen onNext={onNext} />);
    await press(radios(tree)[0]!); // Carrot
    await press(chipLabeled(tree.root, 'Fruits'));
    const next = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.listings.create.step1.next'),
    )[0]!;
    expect(next.props.disabled).toBe(true);
  });
});

describe('BR-263s Crop Detail hero', () => {
  function cropItem(): CropItem {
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
    };
  }

  function detailHook(crop: FarmCropResponse | null) {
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

  const categoryPill = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.testID === 'cropDetail.category');

  it('BR-263s: the hero shows the crop category under the crop name', async () => {
    detailHook(farmCrop({ categorySlug: 'fruits', categoryName: 'Fruits' }));
    const tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    const pill = categoryPill(tree);
    expect(pill).toHaveLength(1);
    expect(textOf(pill[0]!)).toBe('Fruits');
  });

  it('BR-263s: Tamil label for a known slug; the server name for an unknown one; nothing when there is no category', async () => {
    setLocale('ta');
    detailHook(farmCrop({ categorySlug: 'herbs-greens', categoryName: 'Herbs & Greens' }));
    let tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    expect(textOf(categoryPill(tree)[0]!)).toBe('மூலிகைகள் & கீரைகள்');
    setLocale('en');

    detailHook(farmCrop({ categorySlug: 'mushrooms', categoryName: 'Mushrooms' }));
    tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    expect(textOf(categoryPill(tree)[0]!)).toBe('Mushrooms');

    detailHook(farmCrop({ categorySlug: null, categoryName: null }));
    tree = await render(<CropDetailScreen crop={cropItem()} onBack={() => undefined} />);
    expect(categoryPill(tree)).toHaveLength(0);
  });

  it('BR-263s: before the crop loads, the category comes from the crop item it was opened with', async () => {
    detailHook(null);
    const tree = await render(
      <CropDetailScreen crop={{ ...cropItem(), categorySlug: 'grains', categoryName: 'Grains' }} onBack={() => undefined} />,
    );
    expect(textOf(categoryPill(tree)[0]!)).toBe('Grains');
  });
});
