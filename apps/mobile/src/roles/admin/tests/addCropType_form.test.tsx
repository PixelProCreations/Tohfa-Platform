/**
 * Add / Edit Crop Type: the form is the Crops tab design of the Farm Records
 * "Add record" screen (4 sections, growth pattern + editable stages (BR-264), Save Crop / Cancel), wired to
 * POST / PATCH /admin/crop-master. react-test-renderer against mocked produce
 * hooks, in plain Node. The pure parts are in cropFormLogic.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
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
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useCropGrowthPatterns: vi.fn(),
  useCropAttributeOptions: vi.fn(),
  // BR-307: Edit mounts the Reference values card; it stays in its loading state here (own tests: cropReference_section).
  useCropReferenceValues: vi.fn(() => ({ data: undefined, isError: false, refetch: vi.fn() })),
  usePutCropReferenceValues: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock('../api/produceHooks', () => hooks);

import { AddCropTypeScreen } from '../screens/produce/AddCropTypeScreen';
import type { CropTypeItem } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';

/** GET /admin/crop-growth-patterns (BR-264): the stage names come from the server. */
const STANDARD_STAGES = ['Seeding', 'Germination', 'Vegetative', 'Flowering', 'Fruit setting', 'Ripening', 'Harvest'];
const PATTERNS = [
  {
    key: 'standard',
    name: 'Standard (7 stages)',
    nameTa: null,
    sortOrder: 8,
    stages: STANDARD_STAGES.map((name, i) => ({ name, nameTa: null, sortOrder: i + 1 })),
  },
];

/** GET /admin/crop-attribute-options: the Botanical & classification dropdown values come from the server. */
const ATTRIBUTE_OPTIONS = {
  botanicalNames: ['Brassica oleracea', 'Daucus carota', 'Phaseolus vulgaris', 'Solanum lycopersicum'],
  families: ['Apiaceae', 'Brassicaceae', 'Fabaceae', 'Solanaceae'],
  classifications: ['Fruiting Vegetable', 'Leafy Vegetable', 'Legume', 'Root Crop'],
  varieties: ['Nantes', 'Ooty Carrot', 'Pusa Kesar', 'Roma'],
};

/**
 * GET /catalog/categories as the database has it: SIX active categories (sort_order 1..6), no "others". Listed out of
 * order on purpose: the form orders by sortOrder.
 */
const CATALOG = [
  { id: 'cat-spice', slug: 'spices', name: 'Spices', sortOrder: 4 },
  { id: 'cat-veg', slug: 'vegetables', name: 'Vegetables', sortOrder: 1 },
  { id: 'cat-dry', slug: 'dry-goods', name: 'Dry Goods', sortOrder: 6 },
  { id: 'cat-fruit', slug: 'fruits', name: 'Fruits', sortOrder: 2 },
  { id: 'cat-herb', slug: 'herbs-greens', name: 'Herbs & Greens', sortOrder: 5 },
  { id: 'cat-grain', slug: 'grains', name: 'Grains', sortOrder: 3 },
];
/** The six in sortOrder, with the label key the form shows for each. */
const CATEGORY_ORDER = [
  ['cat-veg', 'produce.category.Vegetable'],
  ['cat-fruit', 'produce.category.Fruit'],
  ['cat-grain', 'produce.category.Grains'],
  ['cat-spice', 'produce.category.Spice'],
  ['cat-herb', 'produce.category.HerbsGreens'],
  ['cat-dry', 'produce.category.DryGoods'],
] as const;

const createMutate = vi.fn();
const updateMutate = vi.fn();
const onBack = vi.fn();
const onSuccess = vi.fn();
const MANAGE = makeCan(['admin.crop_taxonomy.manage']);

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
function allText(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
function textOf(node: ReactTestInstance): string {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))
    .join('');
}
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}
async function type(tree: renderer.ReactTestRenderer, id: string, value: string): Promise<void> {
  const input = one(tree, id);
  await act(async () => {
    (input.props.onChangeText as (v: string) => void)(value);
  });
}
/** Open a select-or-add field's picker and choose an option row. */
async function pick(tree: renderer.ReactTestRenderer, key: string, option: string): Promise<void> {
  await press(one(tree, `addCrop.select.${key}`));
  await press(one(tree, `addCrop.option.${option}`));
}
/** "+ Add": type a new option and confirm. */
async function addOption(tree: renderer.ReactTestRenderer, key: string, value: string): Promise<void> {
  await press(one(tree, `addCrop.add.${key}`));
  await type(tree, 'addCrop.addInput', value);
  await press(one(tree, 'addCrop.addConfirm'));
}

async function mount(props: { crop?: CropTypeItem; can?: ReturnType<typeof makeCan> } = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AddCropTypeScreen can={props.can ?? MANAGE} crop={props.crop} onBack={onBack} onSuccess={onSuccess} />,
    );
  });
  return tree;
}

/** Fills every field of the form; `category: null` leaves the category unpicked (e.g. while the list is loading). */
async function fillAll(tree: renderer.ReactTestRenderer, { category = 'cat-veg' }: { category?: string | null } = {}): Promise<void> {
  await type(tree, 'addCrop.input.name', '  Carrot ');
  if (category !== null) await pick(tree, 'category', category);
  await type(tree, 'addCrop.input.localName', 'கேரட்');
  await type(tree, 'addCrop.input.description', 'Root crop');
  await pick(tree, 'scientificName', 'Daucus carota');
  await pick(tree, 'family', 'Apiaceae');
  await pick(tree, 'classification', 'Root Crop');
  await pick(tree, 'variety', 'Ooty Carrot');
  await pick(tree, 'season', 'Rabi');
  await addOption(tree, 'zone', 'Ooty');
  await pick(tree, 'soil', 'Loam');
  await pick(tree, 'soil', 'Forest Loam');
  await type(tree, 'addCrop.input.harvestDays', '90');
  await pick(tree, 'grade', 'GRADE_1');
  await pick(tree, 'grade', 'GRADE_2');
  // BR-264: the stages come from the picked growth pattern, days typed per row.
  await pick(tree, 'growthPattern', 'standard');
  await type(tree, 'addCrop.stage.0.days', '5');
  await type(tree, 'addCrop.stage.1.days', '10');
  await type(tree, 'addCrop.stage.6.days', '15');
}

const MASTER = {
  id: 'c1',
  slug: 'tomato',
  name: 'Tomato',
  nameTa: 'தக்காளி',
  categoryId: 'cat-veg',
  botanicalName: 'Solanum lycopersicum',
  defaultUnit: 'kg',
  seasonMonths: [11, 12, 1, 2, 3],
  shelfLifeDays: null,
  iconKey: null,
  isActive: true,
  // The deprecated free text an older row may still carry; the form reads supportedGrades only.
  gradeSystem: 'Grade (G1), Grade (G2)',
  supportedGrades: ['GRADE_1', 'GRADE_2'],
  durationDays: '90 days',
  storageTemp: null,
  description: 'Red fruit',
  family: 'Solanaceae',
  classification: 'Fruiting Vegetable',
  variety: 'Roma',
  suitableZones: ['Ooty'],
  suitableSoils: ['Loam'],
  notes: 'Stake the plants',
  growthStages: [
    { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 5 },
    { stageCode: 'vegetative', name: 'Vegetative', nameTa: null, days: 20 },
  ],
  growthPatternKey: null,
};
const EDIT_CROP: CropTypeItem = {
  id: 'c1',
  code: 'tomato',
  name: 'Tomato',
  tamilName: 'தக்காளி',
  categoryId: 'cat-veg',
  categoryName: 'Vegetables',
  category: 'Vegetable',
  status: 'ACTIVE',
  master: MASTER,
} as CropTypeItem;

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCatalogCategories.mockReturnValue({ data: { items: CATALOG }, isLoading: false, isError: false });
  hooks.useCreateCropMaster.mockReturnValue({ mutate: createMutate, isPending: false });
  hooks.useUpdateCropMaster.mockReturnValue({ mutate: updateMutate, isPending: false });
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: PATTERNS }, isLoading: false, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({ data: ATTRIBUTE_OPTIONS, isLoading: false, isError: false });
});

describe('Add Crop Type: the Crops tab design', () => {
  it('draws the four sections, their fields in design order, Save Crop and Cancel', async () => {
    const tree = await mount();
    const texts = allText(tree);
    const order = [
      'produce.addCrop.formHeading',
      'produce.addCrop.section1',
      'produce.addCrop.name',
      'produce.addCrop.cropCategory',
      'produce.addCrop.localName',
      'produce.addCrop.description',
      'produce.addCrop.uploadImage',
      'produce.addCrop.section2',
      'produce.addCrop.scientificName',
      'produce.addCrop.family',
      'produce.addCrop.classification',
      'produce.addCrop.variety',
      'produce.addCrop.section3',
      'produce.addCrop.season',
      'produce.addCrop.zone',
      'produce.addCrop.soil',
      'produce.addCrop.harvestDays',
      'produce.addCrop.grades',
      'produce.addCrop.section4',
      'produce.addCrop.growthPattern',
      'produce.addCrop.save',
      'produce.cancel',
    ] as const;
    let last = -1;
    for (const key of order) {
      const label = t(key);
      const at = texts.findIndex((x, i) => i > last && x.startsWith(label));
      expect(at, `${key} (${label}) in order`).toBeGreaterThan(last);
      last = at;
    }
    expect(en['produce.addCrop.save']).toBe('Save Crop');
    expect(en['produce.addCrop.formHeading']).toBe('Crops Records');
  });

  // BR-264: no fixed seven inputs any more; a new crop starts with no stages until a pattern is picked or one is added.
  it('draws the growth pattern picker, no stage rows yet and the Total banner at 0', async () => {
    const tree = await mount();
    expect(one(tree, 'addCrop.select.growthPattern')).toBeDefined();
    expect(byTestId(tree, 'addCrop.stage.0.days')).toHaveLength(0);
    expect(textOf(one(tree, 'addCrop.total'))).toBe(t('produce.addCrop.total', { days: 0 }));
  });

  it('the old Add Crop Type form fields are gone', async () => {
    const tree = await mount();
    const joined = allText(tree).join('|');
    for (const gone of [
      'Default Grade System',
      'Recommended Planting Season',
      'Maturity / Growth Duration',
      'Storage & Temperature Requirements',
      'Description & Handling Notes',
      'Tamil / Local Name *',
      'Common Name (English) *',
    ]) {
      expect(joined).not.toContain(gone);
    }
    expect(byTestId(tree, 'addCrop.input.storage')).toHaveLength(0);
    // The old fixed bottom bar button label.
    expect(joined).not.toContain('Save Crop Type');
  });

  it('the Notes box is gone (owner 12/9): no notes input, label or placeholder, and no notes i18n keys', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'addCrop.input.notes')).toHaveLength(0);
    const joined = allText(tree).join('|');
    expect(joined).not.toContain('Notes');
    expect(joined).not.toContain('Up to 300 characters');
    expect(en).not.toHaveProperty('produce.addCrop.notes');
    expect(en).not.toHaveProperty('produce.addCrop.notesPlaceholder');
  });

  it('the notes-row image and document upload buttons are gone; the Section 1 crop image is the only upload', async () => {
    const tree = await mount();
    for (const id of ['addCrop.upload.image', 'addCrop.upload.document']) {
      expect(byTestId(tree, id)).toHaveLength(0);
    }
    // The Section 1 crop image is wired (BR-263); its behaviour is in addCropType_image.test.tsx.
    expect(one(tree, 'addCrop.upload.box').props.disabled).toBe(false);
  });

  it('the live Total banner sums the stage rows, blanks as 0', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'standard');
    await type(tree, 'addCrop.stage.0.days', '5');
    await type(tree, 'addCrop.stage.3.days', '10');
    await type(tree, 'addCrop.stage.6.days', '');
    await type(tree, 'addCrop.stage.5.days', '7x');
    expect(textOf(one(tree, 'addCrop.total'))).toBe(t('produce.addCrop.total', { days: 22 }));
    expect(one(tree, 'addCrop.stage.5.days').props.value).toBe('7');
  });

  it('BR-257k: there is no Crop Code field, Generate button or code helper line (the server makes the CRP-nnn code)', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'addCrop.input.code')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.generate')).toHaveLength(0);
    const texts = allText(tree).join('\n');
    expect(texts).not.toMatch(/Crop Code|Generate|permanent identifier/i);
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/AddCropTypeScreen.tsx'), 'utf8');
    expect(src).not.toMatch(/addCrop\.code|addCrop\.generate|codeHint|generateCropCode|cropCode/);
  });

  it('BR-265: "+ Add" is not offered for category, season or grades (they must map to a catalog id / months / the fixed grade set)', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'addCrop.add.category')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.add.season')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.add.grade')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.add.family')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.add.zone')).toHaveLength(1);
  });
});

describe('Crop category: the real catalog list, not a fixed set (owner 12/10)', () => {
  const optionRows = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('addCrop.option.'));

  it('offers all six active categories, in sortOrder, with their labels', async () => {
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    const rows = optionRows(tree);
    expect(rows.map((r) => r.props.testID)).toEqual(CATEGORY_ORDER.map(([id]) => `addCrop.option.${id}`));
    expect(rows.map(textOf)).toEqual(CATEGORY_ORDER.map(([, key]) => t(key)));
    // The old wording is kept for the three it covered.
    expect(rows.map(textOf).slice(0, 2)).toEqual(['Vegetable', 'Fruit']);
    expect(rows.map(textOf)).toEqual(['Vegetable', 'Fruit', 'Grains', 'Spice', 'Herbs & Greens', 'Dry Goods']);
  });

  it('offers no "Others" (the catalog has none), and the old Others key is gone', async () => {
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    expect(byTestId(tree, 'addCrop.option.Others')).toHaveLength(0);
    expect(optionRows(tree).map(textOf)).not.toContain('Others');
    expect(en).not.toHaveProperty('produce.category.Others');
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/cropFormLogic.ts'), 'utf8');
    expect(src).not.toMatch(/FORM_CATEGORIES|'Others'/);
  });

  it('a category the server has but the app has no label for is offered by its server name (e.g. a real "Others")', async () => {
    hooks.useCatalogCategories.mockReturnValue({
      data: { items: [...CATALOG, { id: 'cat-other', slug: 'others', name: 'Others', sortOrder: 7 }] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    expect(textOf(one(tree, 'addCrop.option.cat-other'))).toBe('Others');
    expect(optionRows(tree)).toHaveLength(7);
  });

  it('selecting Grains sends its categoryId in the create body', async () => {
    const tree = await mount();
    await fillAll(tree, { category: 'cat-grain' });
    expect(textOf(one(tree, 'addCrop.select.category'))).toBe(t('produce.category.Grains'));
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0].categoryId).toBe('cat-grain');
  });

  it('Herbs & Greens and Dry Goods can be chosen too', async () => {
    for (const id of ['cat-herb', 'cat-dry']) {
      createMutate.mockClear();
      const tree = await mount();
      await fillAll(tree, { category: id });
      await press(one(tree, 'addCrop.save'));
      expect(createMutate.mock.calls[0]![0].categoryId, id).toBe(id);
    }
  });

  it('edit of a Dry Goods crop preselects Dry Goods; PATCH sends categoryId only when it changed', async () => {
    const dryCrop = {
      ...EDIT_CROP,
      categoryId: 'cat-dry',
      categoryName: 'Dry Goods',
      category: undefined,
      master: { ...MASTER, categoryId: 'cat-dry' },
    } as CropTypeItem;
    const tree = await mount({ crop: dryCrop });
    expect(textOf(one(tree, 'addCrop.select.category'))).toBe(t('produce.category.DryGoods'));
    await press(one(tree, 'addCrop.select.category'));
    // The picker marks it as the chosen row (the active row style), and no other.
    expect(textOf(one(tree, 'addCrop.option.cat-dry'))).toBe(t('produce.category.DryGoods'));
    expect(one(tree, 'addCrop.option.cat-dry').props.style[1]).toBeTruthy();
    expect(one(tree, 'addCrop.option.cat-grain').props.style[1]).toBeFalsy();
    await press(one(tree, 'addCrop.option.cat-dry'));
    await type(tree, 'addCrop.input.name', 'Dried figs');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { name: 'Dried figs' } });

    const moved = await mount({ crop: dryCrop });
    await pick(moved, 'category', 'cat-grain');
    await press(one(moved, 'addCrop.save'));
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { categoryId: 'cat-grain' } });
  });

  it('a crop whose category is inactive / missing from the list keeps its current id selectable and saves without changing it', async () => {
    const retired = {
      ...EDIT_CROP,
      categoryId: 'cat-retired',
      categoryName: undefined,
      category: undefined,
      master: { ...MASTER, categoryId: 'cat-retired' },
    } as CropTypeItem;
    const tree = await mount({ crop: retired });
    expect(textOf(one(tree, 'addCrop.select.category'))).toBe(t('produce.addCrop.categoryInactive'));
    await press(one(tree, 'addCrop.select.category'));
    expect(optionRows(tree).map((r) => r.props.testID)).toEqual([
      ...CATEGORY_ORDER.map(([id]) => `addCrop.option.${id}`),
      'addCrop.option.cat-retired',
    ]);
    await press(one(tree, 'addCrop.option.cat-retired'));
    await type(tree, 'addCrop.input.name', 'Tomato B');
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { name: 'Tomato B' } });
  });

  it('while the list loads the field shows the loading text, does not open, and a create Save is refused for the category only', async () => {
    const refetch = vi.fn();
    hooks.useCatalogCategories.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch });
    const tree = await mount();
    const select = one(tree, 'addCrop.select.category');
    expect(textOf(select)).toBe(t('produce.addCrop.categoryLoading'));
    expect(select.props.disabled).toBe(true);
    expect(select.props.accessibilityState).toEqual({ disabled: true });
    expect(byTestId(tree, 'addCrop.category.error')).toHaveLength(0);
    await fillAll(tree, { category: null });
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.error.categoryUnavailable'));
  });

  it('on error it shows the error line and Retry (refetches); create is blocked, an edit of other fields still saves', async () => {
    const refetch = vi.fn();
    hooks.useCatalogCategories.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const tree = await mount();
    expect(textOf(one(tree, 'addCrop.category.error'))).toBe(t('produce.addCrop.categoryLoadFailed'));
    expect(one(tree, 'addCrop.select.category').props.disabled).toBe(true);
    await press(one(tree, 'addCrop.category.retry'));
    expect(refetch).toHaveBeenCalledTimes(1);
    await fillAll(tree, { category: null });
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.error.categoryUnavailable'));

    alertMock.mockClear();
    const edit = await mount({ crop: EDIT_CROP });
    expect(textOf(one(edit, 'addCrop.select.category'))).toBe('Vegetables');
    await type(edit, 'addCrop.input.name', 'Tomato B');
    await press(one(edit, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { name: 'Tomato B' } });
  });

  it('the category labels and the field texts exist in English and Tamil', async () => {
    const keys = [
      ...CATEGORY_ORDER.map(([, key]) => key),
      'produce.addCrop.categoryLoading',
      'produce.addCrop.categoryLoadFailed',
      'produce.addCrop.categoryRetry',
      'produce.addCrop.categoryInactive',
    ] as const;
    const ta = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../i18n/ta.json'), 'utf8')) as Record<string, string>;
    for (const key of keys) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key} is translated`).not.toBe(en[key]);
    }
    expect(ta).not.toHaveProperty('produce.category.Others');
    setLocale('ta');
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    expect(optionRows(tree).map(textOf)).toEqual(CATEGORY_ORDER.map(([, key]) => ta[key]));
  });
});

describe('Add Crop Type: create', () => {
  it('sends the full contract body', async () => {
    const tree = await mount();
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate).not.toHaveBeenCalled();
    expect(createMutate.mock.calls[0]![0]).toEqual({
      name: 'Carrot',
      nameTa: 'கேரட்',
      categoryId: 'cat-veg',
      botanicalName: 'Daucus carota',
      seasonMonths: [11, 12, 1, 2, 3],
      durationDays: '90 days',
      supportedGrades: ['GRADE_1', 'GRADE_2'],
      description: 'Root crop',
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Ooty Carrot',
      suitableZones: ['Ooty'],
      suitableSoils: ['Loam', 'Forest Loam'],
      growthStages: [
        { name: 'Seeding', days: 5 },
        { name: 'Germination', days: 10 },
        { name: 'Harvest', days: 15 },
      ],
      growthPatternKey: 'standard',
    });
  });

  it('BR-257k: the create body carries no slug and no code', async () => {
    const tree = await mount();
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    const body = createMutate.mock.calls[0]![0];
    expect(body).not.toHaveProperty('slug');
    expect(body).not.toHaveProperty('code');
  });

  it('maps every Suitable Season label to its months', async () => {
    const expected: Record<string, number[]> = {
      'All Seasons': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      Kharif: [6, 7, 8, 9, 10],
      Rabi: [11, 12, 1, 2, 3],
      Zaid: [3, 4, 5, 6],
    };
    for (const [label, months] of Object.entries(expected)) {
      createMutate.mockClear();
      const tree = await mount();
      await fillAll(tree);
      await pick(tree, 'season', label);
      await press(one(tree, 'addCrop.save'));
      expect(createMutate.mock.calls[0]![0].seasonMonths, label).toEqual(months);
    }
  });

  it('leaves Local Name, description, zones, grades, stages out when not filled (does not block save)', async () => {
    const tree = await mount();
    await type(tree, 'addCrop.input.name', 'Carrot');
    await pick(tree, 'category', 'cat-fruit');
    await pick(tree, 'scientificName', 'Daucus carota');
    await pick(tree, 'family', 'Apiaceae');
    await pick(tree, 'classification', 'Root Crop');
    await pick(tree, 'variety', 'Nantes');
    await pick(tree, 'season', 'Zaid');
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(createMutate.mock.calls[0]![0]).toEqual({
      name: 'Carrot',
      categoryId: 'cat-fruit',
      botanicalName: 'Daucus carota',
      seasonMonths: [3, 4, 5, 6],
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Nantes',
    });
  });

  it('a "+ Add" option is selectable and sent, and a chip is removed by pressing it', async () => {
    const tree = await mount();
    await addOption(tree, 'family', 'Cucurbitaceae');
    await addOption(tree, 'zone', 'Kotagiri');
    await addOption(tree, 'zone', 'Coonoor');
    await press(one(tree, 'addCrop.tag.zone.Kotagiri'));
    await type(tree, 'addCrop.input.name', 'Squash');
    await pick(tree, 'category', 'cat-veg');
    await pick(tree, 'scientificName', 'Daucus carota');
    await pick(tree, 'classification', 'Root Crop');
    await pick(tree, 'variety', 'Nantes');
    await pick(tree, 'season', 'Kharif');
    await press(one(tree, 'addCrop.save'));
    const body = createMutate.mock.calls[0]![0];
    expect(body.family).toBe('Cucurbitaceae');
    expect(body.suitableZones).toEqual(['Coonoor']);
  });

  it('BR-265: the create body never carries the deprecated gradeSystem text or notes', async () => {
    const tree = await mount();
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    const body = createMutate.mock.calls[0]![0];
    expect(body).not.toHaveProperty('gradeSystem');
    expect(body).not.toHaveProperty('notes');
  });

  it('shows the saved alert and goes back on success', async () => {
    const tree = await mount();
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    await act(async () => {
      createMutate.mock.calls[0]![1].onSuccess();
    });
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock.mock.calls[0]![0]).toBe(t('produce.addCrop.registered'));
    const buttons = alertMock.mock.calls[0]![2] as { onPress: () => void }[];
    buttons[0]!.onPress();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('Cancel goes back without a request', async () => {
    const tree = await mount();
    await press(one(tree, 'addCrop.cancel'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(createMutate).not.toHaveBeenCalled();
  });

  it('without the permission it refuses', async () => {
    const tree = await mount({ can: makeCan([]) });
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![0]).toBe(t('produce.permissionDenied.title'));
  });
});

describe('Add Crop Type: required (*) fields', () => {
  it('alerts for each missing required field, top to bottom, and sends nothing', async () => {
    const tree = await mount();
    const expectAlert = async (message: string) => {
      alertMock.mockClear();
      await press(one(tree, 'addCrop.save'));
      expect(createMutate).not.toHaveBeenCalled();
      expect(alertMock).toHaveBeenCalledTimes(1);
      expect(alertMock.mock.calls[0]![0]).toBe(t('produce.required.title'));
      expect(alertMock.mock.calls[0]![1]).toBe(message);
    };
    await expectAlert(t('produce.required.cropName'));
    await type(tree, 'addCrop.input.name', 'Carrot');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.cropCategory').replace(/\s*\*$/, '') }));
    await pick(tree, 'category', 'cat-veg');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.scientificName').replace(/\s*\*$/, '') }));
    await pick(tree, 'scientificName', 'Daucus carota');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.family').replace(/\s*\*$/, '') }));
    await pick(tree, 'family', 'Apiaceae');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.classification').replace(/\s*\*$/, '') }));
    await pick(tree, 'classification', 'Root Crop');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.variety').replace(/\s*\*$/, '') }));
    await pick(tree, 'variety', 'Nantes');
    await expectAlert(t('produce.required.field', { field: t('produce.addCrop.season').replace(/\s*\*$/, '') }));
    await pick(tree, 'season', 'Rabi');
    alertMock.mockClear();
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(createMutate).toHaveBeenCalledTimes(1);
  });

  it('a Local / Alternative Name is not required', async () => {
    const tree = await mount();
    await fillAll(tree);
    await type(tree, 'addCrop.input.localName', '');
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0]).not.toHaveProperty('nameTa');
  });

  it('refuses when the category is not in the catalog yet', async () => {
    hooks.useCatalogCategories.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const tree = await mount();
    // Nothing to pick while the list loads (the field does not open; covered in the Crop category block).
    await fillAll(tree, { category: null });
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.error.categoryUnavailable'));
  });

  it('refuses more than 20 zones', async () => {
    const tree = await mount();
    for (let i = 0; i < 20; i += 1) await addOption(tree, 'zone', `Zone ${i}`);
    alertMock.mockClear();
    await addOption(tree, 'zone', 'One too many');
    expect(byTestId(tree, 'addCrop.tag.zone.One too many')).toHaveLength(0);
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.addCrop.tooMany'));
  });
});

describe('Add Crop Type: Grades supported (the fixed GRADE_1..GRADE_3 set)', () => {
  it('BR-265: the dropdown offers exactly the three grades, by their i18n labels; no "Not Mentions", no old text options', async () => {
    const tree = await mount();
    await press(one(tree, 'addCrop.select.grade'));
    const rows = tree.root.findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('addCrop.option.'));
    expect(rows.map((r) => r.props.testID)).toEqual(['addCrop.option.GRADE_1', 'addCrop.option.GRADE_2', 'addCrop.option.GRADE_3']);
    expect(rows.map(textOf)).toEqual([
      t('produce.addCrop.grade.GRADE_1'),
      t('produce.addCrop.grade.GRADE_2'),
      t('produce.addCrop.grade.GRADE_3'),
    ]);
    expect(en['produce.addCrop.grade.GRADE_1']).toBe('Grade 1 (G1)');
    expect(en['produce.addCrop.grade.GRADE_2']).toBe('Grade 2 (G2)');
    expect(en['produce.addCrop.grade.GRADE_3']).toBe('Grade 3 (G3)');
    const joined = allText(tree).join('|');
    expect(joined).not.toContain('Not Mentions');
    expect(joined).not.toContain('Grade (G1)');
  });

  it('BR-265: picking all three gives a labelled chip for each; removing one removes only it', async () => {
    const tree = await mount();
    await pick(tree, 'grade', 'GRADE_1');
    await pick(tree, 'grade', 'GRADE_2');
    await pick(tree, 'grade', 'GRADE_3');
    for (const g of ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const) {
      expect(textOf(one(tree, `addCrop.tag.grade.${g}`))).toContain(t(`produce.addCrop.grade.${g}`));
    }
    // The dropdown shows the last grade picked, as its label.
    expect(textOf(one(tree, 'addCrop.select.grade'))).toBe(t('produce.addCrop.grade.GRADE_3'));
    await press(one(tree, 'addCrop.tag.grade.GRADE_2'));
    expect(byTestId(tree, 'addCrop.tag.grade.GRADE_2')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.tag.grade.GRADE_1')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.tag.grade.GRADE_3')).toHaveLength(1);
  });

  it('BR-265: picking the same grade twice keeps one chip', async () => {
    const tree = await mount();
    await pick(tree, 'grade', 'GRADE_2');
    await pick(tree, 'grade', 'GRADE_2');
    expect(byTestId(tree, 'addCrop.tag.grade.GRADE_2')).toHaveLength(1);
  });

  it('BR-265: the body carries supportedGrades in canonical order whatever the pick order, and no gradeSystem', async () => {
    const tree = await mount();
    await fillAll(tree);
    await press(one(tree, 'addCrop.tag.grade.GRADE_1'));
    await press(one(tree, 'addCrop.tag.grade.GRADE_2'));
    await pick(tree, 'grade', 'GRADE_3');
    await pick(tree, 'grade', 'GRADE_1');
    await pick(tree, 'grade', 'GRADE_2');
    await press(one(tree, 'addCrop.save'));
    const body = createMutate.mock.calls[0]![0];
    expect(body.supportedGrades).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_3']);
    expect(body).not.toHaveProperty('gradeSystem');
  });

  it('BR-265: shows the grade labels in Tamil when the admin app is in Tamil', async () => {
    setLocale('ta');
    const tree = await mount();
    await pick(tree, 'grade', 'GRADE_1');
    expect(textOf(one(tree, 'addCrop.tag.grade.GRADE_1'))).toContain(t('produce.addCrop.grade.GRADE_1'));
    expect(t('produce.addCrop.grade.GRADE_1')).not.toBe(en['produce.addCrop.grade.GRADE_1']);
  });
});

describe('Add Crop Type: scientific name / family / classification / variety options come from the server', () => {
  const optionIds = (tree: renderer.ReactTestRenderer): string[] =>
    tree.root
      .findAll((n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('addCrop.option.'))
      .map((n) => String(n.props.testID).slice('addCrop.option.'.length));

  it('BR-266: asks GET /admin/crop-attribute-options only with the manage permission', async () => {
    await mount();
    expect(hooks.useCropAttributeOptions).toHaveBeenCalledWith({ enabled: true });
    hooks.useCropAttributeOptions.mockClear();
    await mount({ can: makeCan([]) });
    expect(hooks.useCropAttributeOptions).toHaveBeenCalledWith({ enabled: false });
  });

  it('BR-266: each dropdown lists its own server list, in the server order', async () => {
    const lists: [string, string[]][] = [
      ['scientificName', ATTRIBUTE_OPTIONS.botanicalNames],
      ['family', ATTRIBUTE_OPTIONS.families],
      ['classification', ATTRIBUTE_OPTIONS.classifications],
      ['variety', ATTRIBUTE_OPTIONS.varieties],
    ];
    for (const [key, expected] of lists) {
      const tree = await mount();
      await press(one(tree, `addCrop.select.${key}`));
      expect(optionIds(tree), key).toEqual(expected);
    }
  });

  it('BR-266: a value the server adds is offered (no hard-coded list)', async () => {
    hooks.useCropAttributeOptions.mockReturnValue({
      data: { ...ATTRIBUTE_OPTIONS, families: ['Cucurbitaceae'] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    await press(one(tree, 'addCrop.select.family'));
    expect(optionIds(tree)).toEqual(['Cucurbitaceae']);
  });

  it('BR-266: while loading the dropdowns offer nothing but "+ Add" still works and the form saves', async () => {
    hooks.useCropAttributeOptions.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const tree = await mount();
    await press(one(tree, 'addCrop.select.family'));
    expect(optionIds(tree)).toEqual([]);
    await type(tree, 'addCrop.input.name', 'Carrot');
    await pick(tree, 'category', 'cat-veg');
    await addOption(tree, 'scientificName', 'Daucus carota');
    await addOption(tree, 'family', 'Apiaceae');
    await addOption(tree, 'classification', 'Root Crop');
    await addOption(tree, 'variety', 'Nantes');
    await pick(tree, 'season', 'Rabi');
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(createMutate.mock.calls[0]![0]).toMatchObject({
      botanicalName: 'Daucus carota',
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Nantes',
    });
  });

  it('BR-266: on error, editing keeps the crop\'s current values selectable and the "+ Add" entry', async () => {
    hooks.useCropAttributeOptions.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    const tree = await mount({ crop: EDIT_CROP });
    for (const [key, value] of [
      ['scientificName', 'Solanum lycopersicum'],
      ['family', 'Solanaceae'],
      ['classification', 'Fruiting Vegetable'],
      ['variety', 'Roma'],
    ] as const) {
      expect(one(tree, `addCrop.add.${key}`)).toBeDefined();
      await press(one(tree, `addCrop.select.${key}`));
      expect(optionIds(tree), key).toEqual([value]);
      await press(one(tree, `addCrop.option.${value}`));
    }
    await type(tree, 'addCrop.input.name', 'Tomato Hybrid');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { name: 'Tomato Hybrid' } });
  });

  it('BR-266: an edited crop whose value the server list lacks still offers it, once, next to the server values', async () => {
    hooks.useCropAttributeOptions.mockReturnValue({
      data: { ...ATTRIBUTE_OPTIONS, varieties: ['Nantes', 'Roma'] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount({ crop: { ...EDIT_CROP, master: { ...MASTER, variety: 'San Marzano' } } as CropTypeItem });
    await press(one(tree, 'addCrop.select.variety'));
    expect(optionIds(tree)).toEqual(['Nantes', 'Roma', 'San Marzano']);
  });

  it('BR-266: a "+ Add" value is offered from then on and saved on the crop', async () => {
    const tree = await mount();
    await addOption(tree, 'classification', 'Tuber');
    expect(textOf(one(tree, 'addCrop.select.classification'))).toBe('Tuber');
    await press(one(tree, 'addCrop.select.classification'));
    expect(optionIds(tree)).toEqual([...ATTRIBUTE_OPTIONS.classifications, 'Tuber']);
  });
});

describe('Edit Crop Type', () => {
  it('prefills every field from the crop (and shows no code field)', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    const v = (id: string) => one(tree, id).props.value;
    expect(v('addCrop.input.name')).toBe('Tomato');
    expect(v('addCrop.input.localName')).toBe('தக்காளி');
    expect(v('addCrop.input.description')).toBe('Red fruit');
    expect(v('addCrop.input.harvestDays')).toBe('90');
    expect(byTestId(tree, 'addCrop.input.notes')).toHaveLength(0);
    expect(v('addCrop.stage.0.name')).toBe('Seeding');
    expect(v('addCrop.stage.0.days')).toBe('5');
    expect(v('addCrop.stage.1.name')).toBe('Vegetative');
    expect(v('addCrop.stage.1.days')).toBe('20');
    expect(byTestId(tree, 'addCrop.stage.2.days')).toHaveLength(0);
    expect(textOf(one(tree, 'addCrop.total'))).toBe(t('produce.addCrop.total', { days: 25 }));
    const shown = (key: string) => textOf(one(tree, `addCrop.select.${key}`));
    expect(shown('category')).toBe(t('produce.category.Vegetable'));
    expect(shown('scientificName')).toBe('Solanum lycopersicum');
    expect(shown('family')).toBe('Solanaceae');
    expect(shown('classification')).toBe('Fruiting Vegetable');
    expect(shown('variety')).toBe('Roma');
    expect(shown('season')).toBe('Rabi');
    expect(byTestId(tree, 'addCrop.tag.zone.Ooty')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.tag.soil.Loam')).toHaveLength(1);
    // supportedGrades, as labelled chips; the legacy gradeSystem text is not shown.
    expect(textOf(one(tree, 'addCrop.tag.grade.GRADE_1'))).toContain(t('produce.addCrop.grade.GRADE_1'));
    expect(textOf(one(tree, 'addCrop.tag.grade.GRADE_2'))).toContain(t('produce.addCrop.grade.GRADE_2'));
    expect(byTestId(tree, 'addCrop.tag.grade.GRADE_3')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.tag.grade.Grade (G1)')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.input.code')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.generate')).toHaveLength(0);
  });

  it('BR-257k: an edit never sends a slug (the crop keeps the one it has)', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.name', 'Tomato Hybrid');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate.mock.calls[0]![0].body).not.toHaveProperty('slug');
    expect(updateMutate.mock.calls[0]![0].body).not.toHaveProperty('code');
  });

  it('with nothing changed it goes back and sends no request', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(createMutate).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('sends only the fields that changed', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.name', 'Tomato Hybrid');
    await type(tree, 'addCrop.input.harvestDays', '100');
    await press(one(tree, 'addCrop.addStage'));
    await type(tree, 'addCrop.stage.2.name', 'Flowering');
    await type(tree, 'addCrop.stage.2.days', '12');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate.mock.calls[0]![0]).toEqual({
      id: 'c1',
      body: {
        name: 'Tomato Hybrid',
        durationDays: '100 days',
        growthStages: [
          { name: 'Seeding', days: 5 },
          { name: 'Vegetative', days: 20 },
          { name: 'Flowering', days: 12 },
        ],
      },
    });
  });

  it('a cleared optional field is sent as null; clearing every stage sends []', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.localName', '');
    await type(tree, 'addCrop.input.description', '');
    await type(tree, 'addCrop.stage.0.days', '0');
    await type(tree, 'addCrop.stage.1.days', '');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0].body).toEqual({ nameTa: null, description: null, growthStages: [] });
  });

  it('the stored notes are left untouched: an edit never sends notes', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.name', 'Tomato Hybrid');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0].body).toEqual({ name: 'Tomato Hybrid' });
    expect(updateMutate.mock.calls[0]![0].body).not.toHaveProperty('notes');
  });

  it('BR-265: PATCH sends supportedGrades (canonical order) only when the grade set changed', async () => {
    const removed = await mount({ crop: EDIT_CROP });
    await press(one(removed, 'addCrop.tag.grade.GRADE_1'));
    await press(one(removed, 'addCrop.save'));
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { supportedGrades: ['GRADE_2'] } });

    const added = await mount({ crop: EDIT_CROP });
    await pick(added, 'grade', 'GRADE_3');
    await press(one(added, 'addCrop.save'));
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'] } });

    const cleared = await mount({ crop: EDIT_CROP });
    await press(one(cleared, 'addCrop.tag.grade.GRADE_1'));
    await press(one(cleared, 'addCrop.tag.grade.GRADE_2'));
    await press(one(cleared, 'addCrop.save'));
    expect(updateMutate.mock.calls.at(-1)![0]).toEqual({ id: 'c1', body: { supportedGrades: [] } });

    // Removed and picked back: the same set, so nothing is sent.
    updateMutate.mockClear();
    const same = await mount({ crop: EDIT_CROP });
    await press(one(same, 'addCrop.tag.grade.GRADE_1'));
    await pick(same, 'grade', 'GRADE_1');
    await press(one(same, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it('a changed category, season and zone list are sent', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await pick(tree, 'category', 'cat-spice');
    await pick(tree, 'season', 'Kharif');
    await press(one(tree, 'addCrop.tag.zone.Ooty'));
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0].body).toEqual({
      categoryId: 'cat-spice',
      seasonMonths: [6, 7, 8, 9, 10],
      suitableZones: null,
    });
  });

  it('shows the saved alert on success and goes back', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.name', 'Tomato 2');
    await press(one(tree, 'addCrop.save'));
    await act(async () => {
      updateMutate.mock.calls[0]![1].onSuccess();
    });
    expect(alertMock.mock.calls[0]![0]).toBe(t('produce.addCrop.updated'));
  });

  it('does not crash on a crop with none of the new fields (older server) and does not demand them', async () => {
    const bare: CropTypeItem = { ...EDIT_CROP, master: undefined } as CropTypeItem;
    const tree = await mount({ crop: bare });
    expect(one(tree, 'addCrop.input.name').props.value).toBe('Tomato');
    expect(one(tree, 'addCrop.input.description').props.value).toBe('');
    expect(byTestId(tree, 'addCrop.stage.0.days')).toHaveLength(0);
    await type(tree, 'addCrop.input.name', 'Tomato B');
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { name: 'Tomato B' } });
  });

  it('does not crash on a master row with null / wrong-typed new fields', async () => {
    const odd = {
      ...EDIT_CROP,
      master: { ...MASTER, suitableZones: null, suitableSoils: null, growthStages: null, seasonMonths: null, gradeSystem: null, supportedGrades: null, durationDays: '90 - 120 days' },
    } as unknown as CropTypeItem;
    const tree = await mount({ crop: odd });
    expect(one(tree, 'addCrop.input.harvestDays').props.value).toBe('');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it('a stored field that had a value cannot be blanked', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await type(tree, 'addCrop.input.name', '  ');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.required.cropName'));
  });
});
