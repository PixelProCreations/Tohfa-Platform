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

const CATALOG = [
  { id: 'cat-veg', slug: 'vegetables', name: 'Vegetables' },
  { id: 'cat-fruit', slug: 'fruits', name: 'Fruits' },
  { id: 'cat-spice', slug: 'spices', name: 'Spices' },
  { id: 'cat-grain', slug: 'grains', name: 'Grains' },
];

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

/** Fills every field of the form. */
async function fillAll(tree: renderer.ReactTestRenderer): Promise<void> {
  await type(tree, 'addCrop.input.name', '  Carrot ');
  await pick(tree, 'category', 'Vegetable');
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
  await pick(tree, 'grade', 'Grade (G1)');
  await pick(tree, 'grade', 'Grade (G2)');
  // BR-264: the stages come from the picked growth pattern, days typed per row.
  await pick(tree, 'growthPattern', 'standard');
  await type(tree, 'addCrop.stage.0.days', '5');
  await type(tree, 'addCrop.stage.1.days', '10');
  await type(tree, 'addCrop.stage.6.days', '15');
  await type(tree, 'addCrop.input.notes', ' sandy beds ');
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
  gradeSystem: 'Grade (G1), Grade (G2)',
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
      'produce.addCrop.notes',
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

  it('"Others" is not offered when the catalog has no matching category', async () => {
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    expect(byTestId(tree, 'addCrop.option.Vegetable')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.option.Others')).toHaveLength(0);
  });

  it('"Others" is offered when the catalog has an others category', async () => {
    hooks.useCatalogCategories.mockReturnValue({
      data: { items: [...CATALOG, { id: 'cat-other', slug: 'others', name: 'Others' }] },
      isLoading: false,
      isError: false,
    });
    const tree = await mount();
    await press(one(tree, 'addCrop.select.category'));
    expect(byTestId(tree, 'addCrop.option.Others')).toHaveLength(1);
  });

  it('"+ Add" is not offered for category or season (they must map to a catalog id / months)', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'addCrop.add.category')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.add.season')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.add.family')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.add.zone')).toHaveLength(1);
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
      gradeSystem: 'Grade (G1), Grade (G2)',
      description: 'Root crop',
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Ooty Carrot',
      suitableZones: ['Ooty'],
      suitableSoils: ['Loam', 'Forest Loam'],
      notes: 'sandy beds',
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
    await pick(tree, 'category', 'Fruit');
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
    await pick(tree, 'category', 'Vegetable');
    await pick(tree, 'scientificName', 'Daucus carota');
    await pick(tree, 'classification', 'Root Crop');
    await pick(tree, 'variety', 'Nantes');
    await pick(tree, 'season', 'Kharif');
    await press(one(tree, 'addCrop.save'));
    const body = createMutate.mock.calls[0]![0];
    expect(body.family).toBe('Cucurbitaceae');
    expect(body.suitableZones).toEqual(['Coonoor']);
  });

  it('a comma in a "+ Add" grade is dropped (grades are joined with ", ")', async () => {
    const tree = await mount();
    await addOption(tree, 'grade', 'Premium, Export');
    expect(byTestId(tree, 'addCrop.tag.grade.Premium Export')).toHaveLength(1);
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
    await pick(tree, 'category', 'Vegetable');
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
    await fillAll(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.error.categoryUnavailable'));
  });

  it('refuses more than 20 zones, and grades longer than 120 characters', async () => {
    const tree = await mount();
    for (let i = 0; i < 20; i += 1) await addOption(tree, 'zone', `Zone ${i}`);
    alertMock.mockClear();
    await addOption(tree, 'zone', 'One too many');
    expect(byTestId(tree, 'addCrop.tag.zone.One too many')).toHaveLength(0);
    expect(alertMock.mock.calls[0]![1]).toBe(t('produce.addCrop.tooMany'));

    await fillAll(tree);
    await addOption(tree, 'grade', 'G'.repeat(80));
    await addOption(tree, 'grade', 'H'.repeat(80));
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock.mock.calls.at(-1)![1]).toBe(t('produce.addCrop.gradesTooLong'));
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
    expect(v('addCrop.input.notes')).toBe('Stake the plants');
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
    expect(byTestId(tree, 'addCrop.tag.grade.Grade (G1)')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.tag.grade.Grade (G2)')).toHaveLength(1);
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
    await type(tree, 'addCrop.input.notes', '');
    await type(tree, 'addCrop.stage.0.days', '0');
    await type(tree, 'addCrop.stage.1.days', '');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0].body).toEqual({ nameTa: null, notes: null, growthStages: [] });
  });

  it('a changed category, season and zone list are sent', async () => {
    const tree = await mount({ crop: EDIT_CROP });
    await pick(tree, 'category', 'Spice');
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
      master: { ...MASTER, suitableZones: null, suitableSoils: null, growthStages: null, seasonMonths: null, gradeSystem: null, durationDays: '90 - 120 days' },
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
