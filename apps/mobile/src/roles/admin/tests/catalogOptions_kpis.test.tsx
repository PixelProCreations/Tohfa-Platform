/**
 * Farm Data > Plants / Livestock / Assets KPI cards: the same four-card row the Crops, Diary and Platform Events
 * tabs show above their lists, counted on the device from the master lists the tab already loads (no new API):
 *   Plants     TOTAL, ACTIVE, RETIRED, IN USE (usageCount > 0)
 *   Livestock  SPECIES, ACTIVE SPECIES, BREEDS (every breed of every species), RETIRED (retired species + retired breeds)
 *              inside a species' breeds: BREEDS, ACTIVE, RETIRED, IN USE for that species
 *   Assets     TOTAL, ACTIVE, RETIRED, IN USE for the kind the chip selects
 * A value the device has not got yet (loading, or a failed load) is the dash, never a false zero. Without
 * admin.catalog_options.manage there are no cards and no request, like the list.
 * The hooks are mocked: plain-Node vitest cannot run TanStack Query.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: vi.fn() },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useCropMasterList: vi.fn(),
  useDeletePlatformEvent: vi.fn(),
  useDiaryCategoryList: vi.fn(),
  usePlatformEventList: vi.fn(),
  useUpdateCropMaster: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

const catalogHooks = vi.hoisted(() => ({
  useCatalogOptionList: vi.fn(),
  useCreateCatalogOption: vi.fn(),
  useUpdateCatalogOption: vi.fn(),
}));
vi.mock('../api/catalogOptionsHooks', () => catalogHooks);

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { FarmDataStatStrip, type FarmDataStatItem } from '../screens/produce/FarmDataStatStrip';
import type { CatalogOptionDto, CatalogOptionListParams } from '../api/catalogOptions';
import { catalogKpis, livestockKpis } from '../screens/produce/catalogOptionLogic';
import { PRODUCE_DASH } from '../screens/produce/produceLogic';
import { makeCan } from '../permissions/can';
import { setLocale, t, type TranslationKey } from '../i18n';
import enJson from '../i18n/en.json';
import taJson from '../i18n/ta.json';

const CATALOG = 'admin.catalog_options.manage';
const OTHERS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage'];
const mutation = { mutate: vi.fn(), isPending: false };

function opt(over: Partial<CatalogOptionDto>): CatalogOptionDto {
  return { id: 'x', kind: 'PLANT_TYPE', parentId: null, code: null, name: 'X', nameTa: null, sortOrder: 0, isActive: true, usageCount: 0, ...over };
}
const breed = (id: string, parentId: string, over: Partial<CatalogOptionDto> = {}) =>
  opt({ id, kind: 'LIVESTOCK_BREED', parentId, name: id, ...over });

const COW_BREEDS = [breed('br-gir', 'sp-cow', { usageCount: 2 }), breed('br-sahiwal', 'sp-cow', { isActive: false })];
const DATA: Record<string, CatalogOptionDto[]> = {
  PLANT_TYPE: [
    opt({ id: 'pt-tree', name: 'Tree', usageCount: 3 }),
    opt({ id: 'pt-vine', name: 'Vine', isActive: false, usageCount: 1 }),
    opt({ id: 'pt-herb', name: 'Herb', usageCount: 0 }),
  ],
  LIVESTOCK_SPECIES: [
    opt({ id: 'sp-cow', kind: 'LIVESTOCK_SPECIES', code: 'COW', name: 'Cow', usageCount: 7 }),
    opt({ id: 'sp-goat', kind: 'LIVESTOCK_SPECIES', code: 'GOAT', name: 'Goat' }),
    opt({ id: 'sp-yak', kind: 'LIVESTOCK_SPECIES', code: 'YAK', name: 'Yak', isActive: false }),
  ],
  // GET without parentId: every breed of every species (docs/openapi.yaml, BR-274).
  LIVESTOCK_BREED: [...COW_BREEDS, breed('br-boer', 'sp-goat'), breed('br-yak-local', 'sp-yak')],
  'LIVESTOCK_BREED:sp-cow': COW_BREEDS,
  TOOL: [opt({ id: 'tl-spade', kind: 'TOOL', name: 'Spade', usageCount: 1 }), opt({ id: 'tl-hoe', kind: 'TOOL', name: 'Hoe', isActive: false })],
  EQUIPMENT: [],
  MACHINERY: [opt({ id: 'mc-tractor', kind: 'MACHINERY', name: 'Tractor' })],
  FUEL_TYPE: [],
};
const dataKey = (p: CatalogOptionListParams) => (p.parentId === undefined ? p.kind : `${p.kind}:${p.parentId}`);
const loaded = (items: CatalogOptionDto[] | undefined) => ({ data: items === undefined ? undefined : { items }, isLoading: items === undefined, isError: false, refetch: vi.fn() });

const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const strips = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(FarmDataStatStrip);
const cards = (tree: renderer.ReactTestRenderer) => (strips(tree)[0]?.props.stats ?? []) as readonly FarmDataStatItem[];
const cardPairs = (tree: renderer.ReactTestRenderer) => cards(tree).map((c) => [c.label, c.value] as [string, string]);
const k = (key: TranslationKey) => t(key);
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}

async function mount(segment: CropDataSegment, permissions: string[] = [...OTHERS, CATALOG]): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(permissions)}
        initialSegment={segment}
        onBack={() => undefined}
        onNavigateToAddCropType={() => undefined}
        onNavigateToCreateEvent={() => undefined}
        onNavigateToFarmRecordForm={() => undefined}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
  catalogHooks.useCatalogOptionList.mockImplementation((p: CatalogOptionListParams) => loaded(DATA[dataKey(p)] ?? []));
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});
afterEach(() => setLocale('en'));

describe('BR-274: catalog KPI counts (pure)', () => {
  it('catalogKpis counts total, active, retired and in use (usageCount > 0, retired ones included)', () => {
    expect(catalogKpis(DATA['PLANT_TYPE'])).toEqual({ total: 3, active: 2, retired: 1, inUse: 2 });
    expect(catalogKpis(DATA['TOOL'])).toEqual({ total: 2, active: 1, retired: 1, inUse: 1 });
  });

  it('catalogKpis of an empty list is all zeros; of a list not loaded yet is undefined (the dash, never a false zero)', () => {
    expect(catalogKpis([])).toEqual({ total: 0, active: 0, retired: 0, inUse: 0 });
    expect(catalogKpis(undefined)).toBeUndefined();
  });

  it('livestockKpis: species, active species, every breed, and retired species + retired breeds', () => {
    expect(livestockKpis(DATA['LIVESTOCK_SPECIES'], DATA['LIVESTOCK_BREED'])).toEqual({
      species: 3,
      activeSpecies: 2,
      breeds: 4,
      retired: 2,
    });
  });

  it('livestockKpis: a retired species counts once; its breeds count as breeds, and as retired only when retired themselves', () => {
    const species = [opt({ id: 'sp-yak', kind: 'LIVESTOCK_SPECIES', isActive: false })];
    const breeds = [breed('b1', 'sp-yak'), breed('b2', 'sp-yak'), breed('b3', 'sp-yak', { isActive: false })];
    expect(livestockKpis(species, breeds)).toEqual({ species: 1, activeSpecies: 0, breeds: 3, retired: 2 });
  });

  it('livestockKpis: what is not loaded yet stays undefined, field by field', () => {
    expect(livestockKpis(DATA['LIVESTOCK_SPECIES'], undefined)).toEqual({
      species: 3,
      activeSpecies: 2,
      breeds: undefined,
      retired: undefined,
    });
    expect(livestockKpis(undefined, DATA['LIVESTOCK_BREED'])).toEqual({
      species: undefined,
      activeSpecies: undefined,
      breeds: 4,
      retired: undefined,
    });
    expect(livestockKpis([], [])).toEqual({ species: 0, activeSpecies: 0, breeds: 0, retired: 0 });
  });
});

describe('BR-274: KPI cards on Plants, Livestock and Assets', () => {
  it('Plants: TOTAL, ACTIVE, RETIRED, IN USE from the plant type list', async () => {
    const tree = await mount('plants');
    expect(cardPairs(tree)).toEqual([
      [k('produce.kpi.catalog.total'), '3'],
      [k('produce.kpi.catalog.active'), '2'],
      [k('produce.kpi.catalog.retired'), '1'],
      [k('produce.kpi.catalog.inUse'), '2'],
    ]);
  });

  it('the strip matches the Crops tab strip: ACTIVE in the success tone, same strip style, above the tab pills and the search box', async () => {
    const crops = await mount('crop_types');
    const cropStrip = crops.root.findAllByType(FarmDataStatStrip)[0]!;
    const cropActive = cards(crops)[1]!;
    const tree = await mount('plants');
    const plantsStrips = strips(tree);
    expect(plantsStrips).toHaveLength(1);
    expect(plantsStrips[0]!.props.style).toEqual(cropStrip.props.style);
    expect(cards(tree)[1]!.tone).toBe(cropActive.tone);
    expect(cards(tree).filter((c) => c.tone !== undefined)).toHaveLength(1);
    // Document order: the strip comes before the tab pills and the search input, as on Crops.
    const order = tree.root.findAll(
      (n) => n.type === FarmDataStatStrip || (n.type as unknown) === 'TextInput' || (typeof n.type === 'string' && n.props.testID === 'cropData.tab.plants'),
    );
    expect(order[0]!.type).toBe(FarmDataStatStrip);
    expect((order.at(-1)!.type as unknown)).toBe('TextInput');
  });

  it('the counts cover the whole list, not the search result', async () => {
    const tree = await mount('plants');
    const search = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!;
    await act(async () => {
      (search.props.onChangeText as (v: string) => void)('tree');
    });
    expect(cardPairs(tree).map(([, v]) => v)).toEqual(['3', '2', '1', '2']);
  });

  it('Livestock: SPECIES, ACTIVE SPECIES, BREEDS (all breeds, fetched once without parentId), RETIRED', async () => {
    const tree = await mount('livestock');
    expect(cardPairs(tree)).toEqual([
      [k('produce.kpi.catalog.species'), '3'],
      [k('produce.kpi.catalog.activeSpecies'), '2'],
      [k('produce.kpi.catalog.breeds'), '4'],
      [k('produce.kpi.catalog.retired'), '2'],
    ]);
    const params = catalogHooks.useCatalogOptionList.mock.calls.map((c) => c[0] as CatalogOptionListParams);
    expect(params).toContainEqual({ kind: 'LIVESTOCK_BREED' });
  });

  it('Livestock: the breed count shows the dash while the all-breeds list is still loading', async () => {
    catalogHooks.useCatalogOptionList.mockImplementation((p: CatalogOptionListParams) =>
      p.kind === 'LIVESTOCK_BREED' && p.parentId === undefined ? loaded(undefined) : loaded(DATA[dataKey(p)] ?? []),
    );
    const tree = await mount('livestock');
    expect(cardPairs(tree).map(([, v]) => v)).toEqual(['3', '2', PRODUCE_DASH, PRODUCE_DASH]);
  });

  it("Livestock drill-in: a species' breeds show BREEDS, ACTIVE, RETIRED, IN USE for that species; back shows the species cards again", async () => {
    const tree = await mount('livestock');
    await press(byTestId(tree, 'catalog.card.sp-cow')[0]!);
    expect(cardPairs(tree)).toEqual([
      [k('produce.kpi.catalog.breeds'), '2'],
      [k('produce.kpi.catalog.active'), '1'],
      [k('produce.kpi.catalog.retired'), '1'],
      [k('produce.kpi.catalog.inUse'), '1'],
    ]);
    await press(byTestId(tree, 'catalog.backToSpecies')[0]!);
    expect(cardPairs(tree).map(([title]) => title)[0]).toBe(k('produce.kpi.catalog.species'));
  });

  it('Assets: the cards follow the kind chip', async () => {
    const tree = await mount('assets');
    expect(cardPairs(tree)).toEqual([
      [k('produce.kpi.catalog.total'), '2'],
      [k('produce.kpi.catalog.active'), '1'],
      [k('produce.kpi.catalog.retired'), '1'],
      [k('produce.kpi.catalog.inUse'), '1'],
    ]);
    await press(byTestId(tree, 'catalog.kind.MACHINERY')[0]!);
    expect(cardPairs(tree).map(([, v]) => v)).toEqual(['1', '1', '0', '0']);
    await press(byTestId(tree, 'catalog.kind.FUEL_TYPE')[0]!);
    expect(cardPairs(tree).map(([, v]) => v)).toEqual(['0', '0', '0', '0']);
  });

  it.each(['plants', 'livestock', 'assets'] as const)('%s: every card shows the dash while loading and after a failed load', async (segment) => {
    catalogHooks.useCatalogOptionList.mockReturnValue(loaded(undefined));
    let tree = await mount(segment);
    expect(cardPairs(tree).map(([, v]) => v)).toEqual([PRODUCE_DASH, PRODUCE_DASH, PRODUCE_DASH, PRODUCE_DASH]);
    catalogHooks.useCatalogOptionList.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    tree = await mount(segment);
    expect(cardPairs(tree).map(([, v]) => v)).toEqual([PRODUCE_DASH, PRODUCE_DASH, PRODUCE_DASH, PRODUCE_DASH]);
  });

  it.each(['plants', 'livestock', 'assets'] as const)('%s without admin.catalog_options.manage: no cards and no request', async (segment) => {
    const tree = await mount(segment, OTHERS);
    expect(cards(tree)).toHaveLength(0);
    expect(catalogHooks.useCatalogOptionList).not.toHaveBeenCalled();
  });
});

describe('BR-274: catalog KPI i18n and source', () => {
  const en = enJson as Record<string, string>;
  const ta = taJson as Record<string, string>;
  const KEYS = ['total', 'active', 'retired', 'inUse', 'species', 'activeSpecies', 'breeds'].map((s) => `produce.kpi.catalog.${s}`);

  it('every produce.kpi.catalog.* key is in en and ta, non-empty, and the English is an uppercase short title like produce.kpi.crop.*', () => {
    const enKeys = Object.keys(en).filter((key) => key.startsWith('produce.kpi.catalog.'));
    expect(enKeys.sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(en[key]?.trim(), key).toBeTruthy();
      expect(ta[key]?.trim(), key).toBeTruthy();
      expect(en[key], key).toBe(en[key]!.toUpperCase());
    }
    expect(Object.keys(ta).filter((key) => key.startsWith('produce.kpi.catalog.')).sort()).toEqual([...KEYS].sort());
  });

  it('CatalogKpiCards.tsx holds no colour, no spacing number and no 10px caption style', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/CatalogKpiCards.tsx'), 'utf8');
    expect(src).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]/);
    expect(src).not.toMatch(/adminType\.caption/);
    expect(src).not.toMatch(/\b(margin|padding|gap|width|height|fontSize|lineHeight)\w*: -?\d/);
  });
});
