/**
 * BR-264: Section 4 of Add / Edit Crop Type is no longer seven fixed inputs. A "Growth pattern" picker (patterns from
 * GET /admin/crop-growth-patterns) fills the stage list, and the list is then fully editable: rename, days, move,
 * remove, add. The edited list is the crop's own milestone template. react-test-renderer in plain Node, mocked hooks;
 * the pure parts are in cropFormLogic.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));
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
import { setLocale, t } from '../i18n';

const PATTERNS = [
  {
    key: 'root_bulb',
    name: 'Root & bulb',
    nameTa: 'வேர் & கிழங்கு',
    sortOrder: 1,
    stages: [
      { name: 'Sowing', nameTa: null, sortOrder: 1 },
      { name: 'Establishment', nameTa: null, sortOrder: 2 },
      { name: 'Bulb filling', nameTa: null, sortOrder: 3 },
    ],
  },
  {
    key: 'pods',
    name: 'Pods',
    nameTa: null,
    sortOrder: 5,
    stages: [
      { name: 'Sowing', nameTa: null, sortOrder: 1 },
      { name: 'Pod picking', nameTa: null, sortOrder: 2 },
    ],
  },
];
const CATALOG = [{ id: 'cat-veg', slug: 'vegetables', name: 'Vegetables' }];

const createMutate = vi.fn();
const updateMutate = vi.fn();
const MANAGE = makeCan(['admin.crop_taxonomy.manage']);

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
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
async function pick(tree: renderer.ReactTestRenderer, key: string, option: string): Promise<void> {
  await press(one(tree, `addCrop.select.${key}`));
  await press(one(tree, `addCrop.option.${option}`));
}
/** A button of the confirm dialog, found by its accessibility label (AdminConfirmDialog has no testIDs). */
function dialogButton(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === label);
}
function stageNames(tree: renderer.ReactTestRenderer): string[] {
  const names: string[] = [];
  for (let i = 0; byTestId(tree, `addCrop.stage.${i}.name`).length === 1; i += 1) {
    names.push(one(tree, `addCrop.stage.${i}.name`).props.value as string);
  }
  return names;
}

async function mount(crop?: CropTypeItem): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AddCropTypeScreen can={MANAGE} crop={crop} onBack={vi.fn()} onSuccess={vi.fn()} />);
  });
  return tree;
}

/** The required (*) fields, so Save reaches the stage checks. */
async function fillRequired(tree: renderer.ReactTestRenderer): Promise<void> {
  await type(tree, 'addCrop.input.name', 'Onion');
  await pick(tree, 'category', 'cat-veg');
  await pick(tree, 'scientificName', 'Daucus carota');
  await pick(tree, 'family', 'Apiaceae');
  await pick(tree, 'classification', 'Root Crop');
  await pick(tree, 'variety', 'Nantes');
  await pick(tree, 'season', 'Rabi');
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCatalogCategories.mockReturnValue({ data: { items: CATALOG }, isLoading: false, isError: false });
  hooks.useCreateCropMaster.mockReturnValue({ mutate: createMutate, isPending: false });
  hooks.useUpdateCropMaster.mockReturnValue({ mutate: updateMutate, isPending: false });
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: PATTERNS }, isLoading: false, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({
    data: { botanicalNames: ['Daucus carota'], families: ['Apiaceae'], classifications: ['Root Crop'], varieties: ['Nantes'] },
    isLoading: false,
    isError: false,
  });
});

describe('BR-264: the Growth pattern picker', () => {
  it('BR-264a: lists the patterns from the server, by name, and asks only with the manage permission', async () => {
    const tree = await mount();
    expect(hooks.useCropGrowthPatterns).toHaveBeenCalledWith({ enabled: true });
    await press(one(tree, 'addCrop.select.growthPattern'));
    expect(textOf(one(tree, 'addCrop.option.root_bulb'))).toBe('Root & bulb');
    expect(textOf(one(tree, 'addCrop.option.pods'))).toBe('Pods');
    // No "+ Add" for a pattern: patterns are server reference data.
    expect(byTestId(tree, 'addCrop.add.growthPattern')).toHaveLength(0);
  });

  it('BR-264a: shows the Tamil pattern name when the admin app is in Tamil and one exists', async () => {
    setLocale('ta');
    const tree = await mount();
    await press(one(tree, 'addCrop.select.growthPattern'));
    expect(textOf(one(tree, 'addCrop.option.root_bulb'))).toBe('வேர் & கிழங்கு');
    expect(textOf(one(tree, 'addCrop.option.pods'))).toBe('Pods');
  });

  it('BR-264a: picking a pattern fills the stage rows in order with empty days, and shows the picked name', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'root_bulb');
    expect(stageNames(tree)).toEqual(['Sowing', 'Establishment', 'Bulb filling']);
    for (const i of [0, 1, 2]) expect(one(tree, `addCrop.stage.${i}.days`).props.value).toBe('');
    expect(textOf(one(tree, 'addCrop.select.growthPattern'))).toBe('Root & bulb');
  });

  it('BR-264a: while the patterns load (or fail) the picker offers nothing and the form still works', async () => {
    hooks.useCropGrowthPatterns.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const tree = await mount();
    await press(one(tree, 'addCrop.select.growthPattern'));
    expect(byTestId(tree, 'addCrop.option.root_bulb')).toHaveLength(0);
    await fillRequired(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).toHaveBeenCalledTimes(1);
  });

  it('BR-264a: with days already typed, a new pattern asks first; Cancel keeps the rows, Replace replaces them', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'root_bulb');
    await type(tree, 'addCrop.stage.0.days', '6');
    await pick(tree, 'growthPattern', 'pods');
    expect(dialogButton(tree, t('produce.addCrop.stages.replaceConfirm'))).toHaveLength(1);
    expect(stageNames(tree)).toEqual(['Sowing', 'Establishment', 'Bulb filling']);

    await press(dialogButton(tree, t('produce.cancel')).at(-1)!);
    expect(dialogButton(tree, t('produce.addCrop.stages.replaceConfirm'))).toHaveLength(0);
    expect(stageNames(tree)).toEqual(['Sowing', 'Establishment', 'Bulb filling']);
    expect(one(tree, 'addCrop.stage.0.days').props.value).toBe('6');

    await pick(tree, 'growthPattern', 'pods');
    await press(dialogButton(tree, t('produce.addCrop.stages.replaceConfirm'))[0]!);
    expect(stageNames(tree)).toEqual(['Sowing', 'Pod picking']);
    expect(one(tree, 'addCrop.stage.0.days').props.value).toBe('');
    expect(textOf(one(tree, 'addCrop.select.growthPattern'))).toBe('Pods');
  });

  it('BR-264a: with no days typed, a new pattern replaces the rows without asking', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'root_bulb');
    await pick(tree, 'growthPattern', 'pods');
    expect(dialogButton(tree, t('produce.addCrop.stages.replaceConfirm'))).toHaveLength(0);
    expect(stageNames(tree)).toEqual(['Sowing', 'Pod picking']);
  });
});

describe('BR-264: the stage rows are editable', () => {
  it('BR-264b: rename, move up / down, remove and add', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'root_bulb');
    await type(tree, 'addCrop.stage.1.name', 'Thinning');
    expect(stageNames(tree)).toEqual(['Sowing', 'Thinning', 'Bulb filling']);

    await press(one(tree, 'addCrop.stage.1.up'));
    expect(stageNames(tree)).toEqual(['Thinning', 'Sowing', 'Bulb filling']);
    await press(one(tree, 'addCrop.stage.1.down'));
    expect(stageNames(tree)).toEqual(['Thinning', 'Bulb filling', 'Sowing']);
    // The ends do nothing (and are shown disabled).
    expect(one(tree, 'addCrop.stage.0.up').props.disabled).toBe(true);
    expect(one(tree, 'addCrop.stage.2.down').props.disabled).toBe(true);
    await press(one(tree, 'addCrop.stage.0.up'));
    expect(stageNames(tree)).toEqual(['Thinning', 'Bulb filling', 'Sowing']);

    await press(one(tree, 'addCrop.stage.0.remove'));
    expect(stageNames(tree)).toEqual(['Bulb filling', 'Sowing']);

    await press(one(tree, 'addCrop.addStage'));
    expect(stageNames(tree)).toEqual(['Bulb filling', 'Sowing', '']);
    await type(tree, 'addCrop.stage.2.name', 'Curing');
    await type(tree, 'addCrop.stage.2.days', '1x5');
    expect(one(tree, 'addCrop.stage.2.days').props.value).toBe('15');
    expect(textOf(one(tree, 'addCrop.total'))).toBe(t('produce.addCrop.total', { days: 15 }));
  });

  it('BR-264b: every control has an i18n accessibility label naming its stage', async () => {
    const tree = await mount();
    await pick(tree, 'growthPattern', 'pods');
    expect(one(tree, 'addCrop.stage.1.up').props.accessibilityLabel).toBe(t('produce.addCrop.stages.moveUp', { n: 2 }));
    expect(one(tree, 'addCrop.stage.1.down').props.accessibilityLabel).toBe(t('produce.addCrop.stages.moveDown', { n: 2 }));
    expect(one(tree, 'addCrop.stage.1.remove').props.accessibilityLabel).toBe(t('produce.addCrop.stages.remove', { n: 2 }));
    expect(one(tree, 'addCrop.stage.1.name').props.accessibilityLabel).toBe(t('produce.addCrop.stages.nameA11y', { n: 2 }));
    expect(one(tree, 'addCrop.stage.1.days').props.accessibilityLabel).toBe(t('produce.addCrop.stages.daysA11y', { n: 2 }));
  });

  it('BR-264b: at 20 rows "+ Add stage" gives way to the too-many message', async () => {
    const tree = await mount();
    for (let i = 0; i < 20; i += 1) await press(one(tree, 'addCrop.addStage'));
    expect(byTestId(tree, 'addCrop.stage.19.name')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.addStage')).toHaveLength(0);
    expect(textOf(one(tree, 'addCrop.stagesFull'))).toBe(t('produce.addCrop.stages.tooMany', { max: 20 }));
  });

  it('the section hint no longer talks about 7 fixed stages', () => {
    expect(t('produce.addCrop.stagesHint')).not.toMatch(/\b7\b/);
    setLocale('ta');
    expect(t('produce.addCrop.stagesHint')).not.toMatch(/\b7\b/);
  });
});

describe('BR-264: save', () => {
  it('BR-264c: create sends the edited list (custom shape, 0-day rows dropped) and the picked pattern key', async () => {
    const tree = await mount();
    await fillRequired(tree);
    await pick(tree, 'growthPattern', 'root_bulb');
    await type(tree, 'addCrop.stage.0.days', '4');
    await type(tree, 'addCrop.stage.2.name', '  Bulbing ');
    await type(tree, 'addCrop.stage.2.days', '30');
    await press(one(tree, 'addCrop.save'));
    expect(alertMock).not.toHaveBeenCalled();
    const body = createMutate.mock.calls[0]![0];
    expect(body.growthPatternKey).toBe('root_bulb');
    expect(body.growthStages).toEqual([
      { name: 'Sowing', days: 4 },
      { name: 'Bulbing', days: 30 },
    ]);
  });

  it.each([
    ['stageNameMissing', async (tree: renderer.ReactTestRenderer) => {
      await press(one(tree, 'addCrop.addStage'));
      await type(tree, 'addCrop.stage.0.days', '3');
    }, {}],
    ['stageNameDuplicate', async (tree: renderer.ReactTestRenderer) => {
      await pick(tree, 'growthPattern', 'pods');
      await type(tree, 'addCrop.stage.0.days', '3');
      await type(tree, 'addCrop.stage.1.name', 'SOWING');
      await type(tree, 'addCrop.stage.1.days', '3');
    }, {}],
    ['stageDaysTooLarge', async (tree: renderer.ReactTestRenderer) => {
      await pick(tree, 'growthPattern', 'pods');
      await type(tree, 'addCrop.stage.0.days', '3651');
    }, { max: 3650 }],
  ] as const)('BR-264d: %s stops the save with its own message', async (code, setup, params) => {
    const tree = await mount();
    await fillRequired(tree);
    await setup(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock.mock.calls[0]![0]).toBe(t('produce.required.title'));
    expect(alertMock.mock.calls[0]![1]).toBe(t(`produce.addCrop.stages.error.${code}`, params));
  });

  it('BR-264e: edit prefills the stored stages and pattern, and an untouched edit sends nothing', async () => {
    const onBack = vi.fn();
    const crop = {
      id: 'c1',
      code: 'onion',
      name: 'Onion',
      tamilName: null,
      categoryId: 'cat-veg',
      categoryName: 'Vegetables',
      category: 'Vegetable',
      status: 'ACTIVE',
      master: {
        id: 'c1',
        slug: 'onion',
        name: 'Onion',
        nameTa: null,
        categoryId: 'cat-veg',
        botanicalName: null,
        defaultUnit: 'kg',
        seasonMonths: null,
        shelfLifeDays: null,
        iconKey: null,
        isActive: true,
        growthPatternKey: 'root_bulb',
        growthStages: [
          { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 10 },
          { stageCode: null, name: 'Bulb filling', nameTa: 'கிழங்கு நிரப்புதல்', days: 25 },
        ],
      },
    } as unknown as CropTypeItem;
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AddCropTypeScreen can={MANAGE} crop={crop} onBack={onBack} />);
    });
    expect(stageNames(tree)).toEqual(['Seeding', 'Bulb filling']);
    expect(one(tree, 'addCrop.stage.1.days').props.value).toBe('25');
    expect(textOf(one(tree, 'addCrop.select.growthPattern'))).toBe('Root & bulb');
    expect(textOf(one(tree, 'addCrop.total'))).toBe(t('produce.addCrop.total', { days: 35 }));
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);

    await press(one(tree, 'addCrop.stage.1.up'));
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({
      id: 'c1',
      body: {
        growthStages: [
          { name: 'Bulb filling', nameTa: 'கிழங்கு நிரப்புதல்', days: 25 },
          { name: 'Seeding', days: 10 },
        ],
      },
    });
  });
});
