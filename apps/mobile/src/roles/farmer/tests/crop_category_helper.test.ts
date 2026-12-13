/**
 * BR-263s (BR-263 item 10): the crop category helper the farmer crop lists share, its labels in
 * English and Tamil, and the farmer API types / crop item models carrying the category.
 *
 * Plain Node, fetch stubbed (same approach as crop_image_api.test.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// ActiveCropsScreen (for its exported mapper) pulls in react-native, svg and mobile-ui.
vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path' }));
vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

import { en, setLocale } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';
import { getFarmCrop, listCropMaster, listFarmCrops, type FarmCropResponse } from '../api/crops';
import { listGrowableCrops } from '../api/listings';
import type { DiaryPlot } from '../api/farmDiary';
import {
  cropCategoryLabel,
  deriveCropCategories,
  filterByCropCategory,
  keepCategorySelection,
  UNCATEGORISED_KEY,
} from '../screens/farm/crops/cropCategories';
import { toCropItem, toHarvestedCropData } from '../screens/farm/crops/cropItems';
import { toActiveCropData } from '../screens/dashboard/ActiveCropsScreen';

const ZONE: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

const SIX_SLUGS = ['vegetables', 'fruits', 'grains', 'herbs-greens', 'dry-goods', 'spices'] as const;

function crop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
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
    plantedOn: '2026-10-01',
    expectedHarvestOn: '2026-12-30',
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

function stubFetch(body: unknown): void {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  setLocale('en');
});

const c = (categorySlug: string | null, categoryName: string | null = null) => ({ categorySlug, categoryName });

describe('BR-263s crop category helper', () => {
  it('BR-263s: orders the known categories Vegetables, Fruits, Spices, Herbs & Greens, Grains, Dry Goods whatever the crop order', () => {
    const crops = [c('dry-goods'), c('grains'), c('spices'), c('fruits'), c('herbs-greens'), c('vegetables'), c('fruits')];
    expect(deriveCropCategories(crops)).toEqual([
      { key: 'vegetables', label: 'Vegetables' },
      { key: 'fruits', label: 'Fruits' },
      { key: 'spices', label: 'Spices' },
      { key: 'herbs-greens', label: 'Herbs & Greens' },
      { key: 'grains', label: 'Grains' },
      { key: 'dry-goods', label: 'Dry Goods' },
    ]);
  });

  it('BR-263s: only categories present get a chip; an unknown category follows alphabetically with the server name; "Other" last, only when a crop has none', () => {
    const crops = [c('pulses', 'Pulses'), c('fruits', 'Fruits'), c('mushrooms', 'Mushrooms'), c(null), c('vegetables', 'Vegetables')];
    expect(deriveCropCategories(crops)).toEqual([
      { key: 'vegetables', label: 'Vegetables' },
      { key: 'fruits', label: 'Fruits' },
      { key: 'mushrooms', label: 'Mushrooms' },
      { key: 'pulses', label: 'Pulses' },
      { key: UNCATEGORISED_KEY, label: en['farmer.cropCategory.other'] },
    ]);
    expect(deriveCropCategories([c('fruits'), c('vegetables')]).map((o) => o.key)).not.toContain(UNCATEGORISED_KEY);
  });

  it('BR-263s: no crops gives no categories; crops without any category give only "Other"', () => {
    expect(deriveCropCategories([])).toEqual([]);
    expect(deriveCropCategories([{}, c(null)]).map((o) => o.key)).toEqual([UNCATEGORISED_KEY]);
  });

  it('BR-263s: filters by category; null (All) keeps every crop; "Other" keeps the uncategorised ones', () => {
    const carrot = { id: 'carrot', ...c('vegetables') };
    const mango = { id: 'mango', ...c('fruits') };
    const odd = { id: 'odd', ...c(null) };
    const all = [carrot, mango, odd];
    expect(filterByCropCategory(all, null)).toEqual(all);
    expect(filterByCropCategory(all, 'fruits')).toEqual([mango]);
    expect(filterByCropCategory(all, UNCATEGORISED_KEY)).toEqual([odd]);
    expect(filterByCropCategory(all, 'grains')).toEqual([]);
  });

  it('BR-263s: a selection whose category disappeared after a reload falls back to All', () => {
    const options = deriveCropCategories([c('vegetables'), c('fruits')]);
    expect(keepCategorySelection(options, 'fruits')).toBe('fruits');
    expect(keepCategorySelection(options, 'grains')).toBeNull();
    expect(keepCategorySelection(options, null)).toBeNull();
  });

  it('BR-263s: labels the six known slugs from the catalogue in English and Tamil; falls back to categoryName, then the slug', () => {
    for (const slug of SIX_SLUGS) {
      const key = `farmer.cropCategory.${slug}` as keyof typeof en;
      expect(en[key]).toBeTruthy();
      const taValue = (ta as Record<string, string>)[key];
      expect(taValue).toBeTruthy();
      expect(taValue).not.toBe(en[key]);
    }
    expect(cropCategoryLabel(c('vegetables', 'Veg (server)'))).toBe('Vegetables');
    setLocale('ta');
    expect(cropCategoryLabel(c('vegetables', 'Vegetables'))).toBe('காய்கறிகள்');
    expect(cropCategoryLabel(c('fruits', 'Fruits'))).toBe('பழங்கள்');
    // No catalogue key: the server's English name, in any language.
    expect(cropCategoryLabel(c('mushrooms', 'Mushrooms'))).toBe('Mushrooms');
    setLocale('en');
    expect(cropCategoryLabel(c('mushrooms', null))).toBe('mushrooms');
    expect(cropCategoryLabel(c(null, null))).toBeNull();
    expect(cropCategoryLabel({})).toBeNull();
  });

  it('BR-263s: "All" and "Other" chips and the chip row label exist in English and Tamil', () => {
    for (const key of ['farmer.cropCategory.all', 'farmer.cropCategory.other', 'farmer.cropCategory.filterA11y'] as const) {
      expect(en[key]).toBeTruthy();
      expect((ta as Record<string, string>)[key]).toBeTruthy();
    }
  });
});

describe('BR-263s crop category in the farmer API types and crop item models', () => {
  it('BR-263s: the crop picker, farm crop list / detail and growable crops carry categorySlug and categoryName as sent', async () => {
    stubFetch({ items: [{ id: 'cm-carrot', name: 'Carrot', categorySlug: 'vegetables', categoryName: 'Vegetables' }] });
    const [master] = await listCropMaster();
    expect(master).toMatchObject({ categorySlug: 'vegetables', categoryName: 'Vegetables' });

    stubFetch({ items: [crop(), crop({ id: 'crop-mango', categorySlug: 'fruits', categoryName: 'Fruits' })], page: { nextCursor: null, hasMore: false } });
    const list = await listFarmCrops('plot-1');
    expect(list.items.map((x) => x.categorySlug)).toEqual(['vegetables', 'fruits']);

    stubFetch(crop({ categorySlug: 'spices', categoryName: 'Spices' }));
    expect((await getFarmCrop('crop-carrot')).categoryName).toBe('Spices');

    stubFetch({ items: [{ id: 'cm-mango', slug: 'mango', name: 'Mango', nameTa: null, imageUrl: null, categorySlug: 'fruits', categoryName: 'Fruits' }] });
    const [growable] = await listGrowableCrops();
    expect(growable).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
  });

  it('BR-263s: toCropItem, toActiveCropData and toHarvestedCropData carry the category; an older server reads as null', () => {
    const mango = crop({ categorySlug: 'fruits', categoryName: 'Fruits' });
    expect(toCropItem(mango, ZONE)).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
    expect(toActiveCropData(mango, ZONE)).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
    expect(toHarvestedCropData({ ...mango, status: 'HARVESTED' }, ZONE)).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });

    const { categorySlug: _s, categoryName: _n, ...legacy } = crop();
    expect(toCropItem(legacy as FarmCropResponse, ZONE)).toMatchObject({ categorySlug: null, categoryName: null });
    expect(toActiveCropData(legacy as FarmCropResponse, ZONE)).toMatchObject({ categorySlug: null, categoryName: null });
  });
});
