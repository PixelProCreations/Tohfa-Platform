/**
 * BR-306: Farm Data > Plants gains a kind switch over PLANT_TYPE / APPLICATION_METHOD / INPUT_PURPOSE (the crop-input
 * dropdowns of the farmer's crop log), on the same list section and form as the other master lists. Pins: labels in
 * both languages, the Assets switch untouched, list / heading / CTA per kind, create bodies without a code (a
 * purpose's code is server-derived, a method has none), the purpose code note and its immutability on edit, and
 * gating by admin.catalog_options.manage. Hooks are mocked (plain-Node vitest).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: alertMock },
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
import type { CatalogOptionDto, CatalogOptionListParams } from '../api/catalogOptions';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';

const CATALOG = 'admin.catalog_options.manage';
const OTHERS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage'];
const mutation = { mutate: vi.fn(), isPending: false };
const create = { mutateAsync: vi.fn(), isPending: false };
const update = { mutateAsync: vi.fn(), isPending: false };
const refetch = vi.fn();

function opt(over: Partial<CatalogOptionDto>): CatalogOptionDto {
  return { id: 'x', kind: 'PLANT_TYPE', parentId: null, code: 'X', name: 'X', nameTa: null, sortOrder: 0, isActive: true, usageCount: 0, ...over };
}

const DATA: Record<string, CatalogOptionDto[]> = {
  PLANT_TYPE: [opt({ id: 'pt-tree', code: 'TREE', name: 'Tree' })],
  // BR-306: a method has no code (the farmer's log stores its NAME); a purpose has a server-derived code.
  APPLICATION_METHOD: [opt({ id: 'am-foliar', kind: 'APPLICATION_METHOD', code: null, name: 'Foliar spray', nameTa: null })],
  INPUT_PURPOSE: [opt({ id: 'ip-pest', kind: 'INPUT_PURPOSE', code: 'PEST_CONTROL', name: 'Pest control', nameTa: 'பூச்சி கட்டுப்பாடு' })],
  TOOL: [opt({ id: 'tl-spade', kind: 'TOOL', code: null, name: 'Spade' })],
};
const dataKey = (p: CatalogOptionListParams) => (p.parentId === undefined ? p.kind : `${p.kind}:${p.parentId}`);

function textOf(node: ReactTestInstance): string[] {
  return node.findAll((n) => (n.type as unknown) === 'Text').flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const one = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance => {
  const found = byTestId(tree, id);
  expect(found, `testID ${id}`).toHaveLength(1);
  return found[0]!;
};
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}
async function type(node: ReactTestInstance, value: string): Promise<void> {
  await act(async () => {
    (node.props.onChangeText as (v: string) => void)(value);
  });
}
const lastListParams = () => catalogHooks.useCatalogOptionList.mock.calls.at(-1)![0] as CatalogOptionListParams;

const onFarmRecordForm = vi.fn();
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
        onNavigateToFarmRecordForm={onFarmRecordForm}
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
  catalogHooks.useCatalogOptionList.mockImplementation((p: CatalogOptionListParams) => ({
    data: { items: DATA[dataKey(p)] ?? [] },
    isLoading: false,
    isError: false,
    refetch,
  }));
  create.mutateAsync.mockReset().mockResolvedValue({});
  update.mutateAsync.mockReset().mockResolvedValue({});
  catalogHooks.useCreateCatalogOption.mockReturnValue(create);
  catalogHooks.useUpdateCatalogOption.mockReturnValue(update);
});
afterEach(() => setLocale('en'));


import enCatalogue from '../i18n/en.json';
import taCatalogue from '../i18n/ta.json';
import {
  ASSET_KINDS,
  CATALOG_ADD_LABEL,
  CATALOG_HEADING,
  CATALOG_KIND_LABEL,
  PLANT_KIND_LABEL,
  PLANT_TAB_KINDS,
  buildCatalogCreateBody,
  buildCatalogPatchBody,
  catalogCodeNote,
  catalogFormValues,
  catalogScopeFor,
} from '../screens/produce/catalogOptionLogic';

const NEW_KINDS = ['APPLICATION_METHOD', 'INPUT_PURPOSE'] as const;

describe('BR-306: application methods and input purposes, logic', () => {
  it('both kinds have a label, heading, add label and Plants switch label, in English and Tamil', () => {
    const en = enCatalogue as Record<string, string>;
    const ta = taCatalogue as Record<string, string>;
    for (const kind of NEW_KINDS) {
      for (const key of [CATALOG_KIND_LABEL[kind], CATALOG_HEADING[kind], CATALOG_ADD_LABEL[kind], PLANT_KIND_LABEL[kind]]) {
        expect(en[key], key).toBeTruthy();
        expect(ta[key], key).toBeTruthy();
      }
    }
    expect(t(CATALOG_ADD_LABEL.APPLICATION_METHOD)).toBe('+ Add Application Method');
    expect(t(CATALOG_HEADING.INPUT_PURPOSE)).toBe('Input Purposes');
  });

  it('they live in the Plants switch; the Assets switch keeps its four kinds', () => {
    expect(PLANT_TAB_KINDS).toEqual(['PLANT_TYPE', 'APPLICATION_METHOD', 'INPUT_PURPOSE']);
    expect(ASSET_KINDS).toEqual(['TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE']);
    expect(catalogScopeFor('plants', 'TOOL', null)).toEqual({ kind: 'PLANT_TYPE' });
    expect(catalogScopeFor('plants', 'TOOL', null, 'APPLICATION_METHOD')).toEqual({ kind: 'APPLICATION_METHOD' });
    expect(catalogScopeFor('plants', 'TOOL', null, 'INPUT_PURPOSE')).toEqual({ kind: 'INPUT_PURPOSE' });
    expect(catalogScopeFor('assets', 'MACHINERY', null, 'INPUT_PURPOSE')).toEqual({ kind: 'MACHINERY' });
  });

  it('create bodies never carry a code: the server derives a purpose code and a method has none', () => {
    const values = { name: ' Soil drench ', nameTa: '', sortOrder: '' };
    expect(buildCatalogCreateBody({ kind: 'APPLICATION_METHOD' }, values)).toEqual({ kind: 'APPLICATION_METHOD', name: 'Soil drench' });
    expect(buildCatalogCreateBody({ kind: 'INPUT_PURPOSE' }, { name: 'Nutrition', nameTa: 'ஊட்டம்', sortOrder: '5' })).toEqual({
      kind: 'INPUT_PURPOSE',
      name: 'Nutrition',
      nameTa: 'ஊட்டம்',
      sortOrder: 5,
    });
  });

  it('an input purpose code is immutable: a rename PATCHes the name only', () => {
    const purpose = DATA['INPUT_PURPOSE']![0]!;
    const body = buildCatalogPatchBody(purpose, { ...catalogFormValues(purpose), name: 'Pest management' });
    expect(body).toEqual({ name: 'Pest management' });
    expect(body).not.toHaveProperty('code');
  });

  it('the code note is for input purposes only, so the species form is unchanged', () => {
    const purpose = DATA['INPUT_PURPOSE']![0]!;
    expect(catalogCodeNote('INPUT_PURPOSE', undefined)).toEqual({ key: 'produce.catalog.form.codeNoteAdd' });
    expect(catalogCodeNote('INPUT_PURPOSE', purpose)).toEqual({ key: 'produce.catalog.form.codeNoteEdit', params: { code: 'PEST_CONTROL' } });
    expect(catalogCodeNote('APPLICATION_METHOD', undefined)).toBeNull();
    expect(catalogCodeNote('LIVESTOCK_SPECIES', undefined)).toBeNull();
    expect(catalogCodeNote('PLANT_TYPE', undefined)).toBeNull();
  });
});

describe('BR-306: application methods and input purposes on the Plants tab', () => {
  it('the Plants tab opens on plant types as before and shows its own switch', async () => {
    const tree = await mount('plants');
    expect(lastListParams()).toEqual({ kind: 'PLANT_TYPE' });
    expect(byTestId(tree, 'catalog.plantKindSwitch')).toHaveLength(1);
    expect(one(tree, 'catalog.kind.PLANT_TYPE').props.accessibilityState).toEqual({ selected: true });
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.PLANT_TYPE'));
  });

  it('switches the list, heading and CTA to methods, then purposes (purpose code on the card)', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.kind.APPLICATION_METHOD'));
    expect(lastListParams()).toEqual({ kind: 'APPLICATION_METHOD' });
    expect(textOf(one(tree, 'catalog.heading')).join('')).toBe(t('produce.catalog.heading.APPLICATION_METHOD'));
    expect(allText(tree)).toContain('Foliar spray');
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.APPLICATION_METHOD'));

    await press(one(tree, 'catalog.kind.INPUT_PURPOSE'));
    expect(lastListParams()).toEqual({ kind: 'INPUT_PURPOSE' });
    expect(textOf(one(tree, 'catalog.card.ip-pest')).join('\n')).toContain('PEST_CONTROL');
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.INPUT_PURPOSE'));
  });

  it('adding a method POSTs kind APPLICATION_METHOD with no code and no code note', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.kind.APPLICATION_METHOD'));
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    expect(byTestId(tree, 'catalogForm.codeNote')).toHaveLength(0);
    await type(one(tree, 'catalogForm.name'), 'Soil drench');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenCalledWith({ kind: 'APPLICATION_METHOD', name: 'Soil drench' });
  });

  it('adding a purpose says the code is generated, and POSTs no code', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.kind.INPUT_PURPOSE'));
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    expect(textOf(one(tree, 'catalogForm.codeNote')).join('')).toBe(t('produce.catalog.form.codeNoteAdd'));
    await type(one(tree, 'catalogForm.name'), 'Nutrition');
    await type(one(tree, 'catalogForm.nameTa'), 'ஊட்டம்');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenCalledWith({ kind: 'INPUT_PURPOSE', name: 'Nutrition', nameTa: 'ஊட்டம்' });
  });

  it('editing a purpose shows its fixed code and PATCHes the name only', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.kind.INPUT_PURPOSE'));
    await press(one(tree, 'catalog.edit.ip-pest'));
    expect(textOf(one(tree, 'catalogForm.codeNote')).join('')).toBe(t('produce.catalog.form.codeNoteEdit', { code: 'PEST_CONTROL' }));
    await type(one(tree, 'catalogForm.name'), 'Pest management');
    await press(one(tree, 'catalogForm.save'));
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'ip-pest', body: { name: 'Pest management' } });
  });

  it('existing kinds are unchanged: the plant type and asset forms show no code note', async () => {
    const plants = await mount('plants');
    await press(one(plants, 'cropData.cta.addCatalogOption'));
    expect(byTestId(plants, 'catalogForm.codeNote')).toHaveLength(0);
    const assets = await mount('assets');
    expect(byTestId(assets, 'catalog.plantKindSwitch')).toHaveLength(0);
    expect(byTestId(assets, 'catalog.kind.APPLICATION_METHOD')).toHaveLength(0);
  });

  it('without admin.catalog_options.manage there is no switch and no list request for the new kinds', async () => {
    const tree = await mount('plants', OTHERS);
    expect(byTestId(tree, 'catalog.plantKindSwitch')).toHaveLength(0);
    expect(catalogHooks.useCatalogOptionList).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'APPLICATION_METHOD' }), expect.anything());
  });
});
