/**
 * Farm Data > Plants, Livestock and Assets: the admin-managed master lists (catalog options) that fill the
 * farmer app's dropdowns. One list section and one form, parameterised by kind:
 *   Plants    -> PLANT_TYPE
 *   Livestock -> LIVESTOCK_SPECIES; tapping a species drills into its LIVESTOCK_BREED list (parentId = species id)
 *   Assets    -> a kind switch over TOOL / EQUIPMENT / MACHINERY / FUEL_TYPE
 * Pins: the list (active / retired badge, usage hint, retired greyed and reactivatable), search, add (POST body per
 * kind incl. breed parentId), edit (PATCH of changed fields only), retire / activate through AdminConfirmDialog
 * with a success dialog, the inline 409 duplicate error, permission gating (admin.catalog_options.manage), the
 * bottom CTA that sits ABOVE the old "+ -> Farm Records form" shortcut on these three tabs (both stay).
 * The hooks are mocked: plain-Node vitest cannot run TanStack Query.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type { Problem } from '@tohfa/shared-types';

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
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { ApiError } from '../../../shell/api/client';
import type { CatalogOptionDto, CatalogOptionListParams } from '../api/catalogOptions';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { adminColors } from '../theme';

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
  PLANT_TYPE: [
    opt({ id: 'pt-tree', code: 'TREE', name: 'Tree', nameTa: 'மரம்', usageCount: 3, sortOrder: 10 }),
    opt({ id: 'pt-vine', code: 'VINE', name: 'Vine', isActive: false, usageCount: 1 }),
    opt({ id: 'pt-herb', code: 'HERB', name: 'Herb', usageCount: 0 }),
  ],
  LIVESTOCK_SPECIES: [opt({ id: 'sp-cow', kind: 'LIVESTOCK_SPECIES', code: 'COW', name: 'Cow', nameTa: 'பசு', usageCount: 7 })],
  // Only a species has a code (the server derives it); every other kind sends code null.
  'LIVESTOCK_BREED:sp-cow': [opt({ id: 'br-gir', kind: 'LIVESTOCK_BREED', parentId: 'sp-cow', code: null, name: 'Gir' })],
  TOOL: [opt({ id: 'tl-spade', kind: 'TOOL', code: 'SPADE', name: 'Spade' })],
  EQUIPMENT: [opt({ id: 'eq-pump', kind: 'EQUIPMENT', code: 'PUMP', name: 'Water pump' })],
  MACHINERY: [opt({ id: 'mc-tractor', kind: 'MACHINERY', code: 'TRACTOR', name: 'Tractor' })],
  FUEL_TYPE: [opt({ id: 'fu-diesel', kind: 'FUEL_TYPE', code: 'DIESEL', name: 'Diesel' })],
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
const openDialog = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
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
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style ?? {}) as Record<string, unknown>);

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

function apiError(status: number, code: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code } as unknown as Problem);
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

describe('BR-274: Plants: the plant type list', () => {
  it('lists every option from the hook with Active / Retired badges and the usage hint', async () => {
    const tree = await mount('plants');
    expect(lastListParams()).toEqual({ kind: 'PLANT_TYPE' });
    const text = allText(tree);
    for (const name of ['Tree', 'Vine', 'Herb']) expect(text).toContain(name);
    expect(textOf(one(tree, 'catalog.card.pt-tree'))).toContain(t('produce.status.active'));
    expect(textOf(one(tree, 'catalog.card.pt-vine'))).toContain(t('produce.catalog.status.retired'));
    expect(textOf(one(tree, 'catalog.card.pt-tree'))).toContain(t('produce.catalog.usage.many', { count: 3 }));
    expect(textOf(one(tree, 'catalog.card.pt-vine'))).toContain(t('produce.catalog.usage.one'));
    expect(textOf(one(tree, 'catalog.card.pt-herb'))).toContain(t('produce.catalog.usage.none'));
    expect(text).toContain(t('produce.catalog.count', { count: 3 }));
    // The old placeholder line is gone.
    expect(byTestId(tree, 'cropData.plantsPlaceholder')).toHaveLength(0);
  });

  it('a retired option is greyed, marked Retired, and offers Activate instead of Retire', async () => {
    const tree = await mount('plants');
    const title = one(tree, 'catalog.title.pt-vine');
    expect(flat(title.props.style).color).toBe(adminColors.muted);
    expect(flat(one(tree, 'catalog.title.pt-tree').props.style).color).toBe(adminColors.ink);
    expect(byTestId(tree, 'catalog.activate.pt-vine')).toHaveLength(1);
    expect(byTestId(tree, 'catalog.retire.pt-vine')).toHaveLength(0);
    expect(byTestId(tree, 'catalog.retire.pt-tree')).toHaveLength(1);
    expect(byTestId(tree, 'catalog.activate.pt-tree')).toHaveLength(0);
  });

  it('the search box filters by name and by Tamil name', async () => {
    const tree = await mount('plants');
    const search = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!;
    await type(search, 'vin');
    expect(byTestId(tree, 'catalog.card.pt-vine')).toHaveLength(1);
    expect(byTestId(tree, 'catalog.card.pt-tree')).toHaveLength(0);
    await type(search, 'மரம்');
    expect(byTestId(tree, 'catalog.card.pt-tree')).toHaveLength(1);
    expect(byTestId(tree, 'catalog.card.pt-vine')).toHaveLength(0);
    await type(search, 'nothing-like-this');
    expect(byTestId(tree, 'catalog.empty')).toHaveLength(1);
  });

  it('shows a retry on a load error and the loading line before data', async () => {
    catalogHooks.useCatalogOptionList.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const tree = await mount('plants');
    await press(one(tree, 'catalog.retry'));
    expect(refetch).toHaveBeenCalledTimes(1);
    catalogHooks.useCatalogOptionList.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch });
    const loading = await mount('plants');
    expect(byTestId(loading, 'catalog.loading')).toHaveLength(1);
  });
});

describe('BR-274: Add and edit', () => {
  it('the first bottom CTA reads + Add Plant Type, opens the form, and never routes to the Farm Records form', async () => {
    const tree = await mount('plants');
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    // + Add Plant Type, then the old + Plant a Crop shortcut below it.
    expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption', 'cropData.cta.plantCrop']);
    expect(textOf(buttons[0]!).join('')).toBe(t('produce.catalog.add.PLANT_TYPE'));
    await press(buttons[0]!);
    expect(onFarmRecordForm).not.toHaveBeenCalled();
    expect(allText(tree)).toContain(t('produce.catalog.form.titleAdd', { kind: t('produce.catalog.kind.PLANT_TYPE') }));
    expect(byTestId(tree, 'catalogForm.name')).toHaveLength(1);
  });

  it('Save with a blank name shows the inline error and sends nothing', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    await type(one(tree, 'catalogForm.name'), '   ');
    await press(one(tree, 'catalogForm.save'));
    expect(textOf(one(tree, 'catalogForm.error')).join('')).toBe(t('produce.catalog.form.error.nameRequired'));
    expect(create.mutateAsync).not.toHaveBeenCalled();
  });

  it('Save POSTs kind, trimmed name, Tamil name and sort order, then shows the success dialog', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    await type(one(tree, 'catalogForm.name'), '  Shrub ');
    await type(one(tree, 'catalogForm.nameTa'), 'புதர்');
    await type(one(tree, 'catalogForm.sortOrder'), '4');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenCalledWith({ kind: 'PLANT_TYPE', name: 'Shrub', nameTa: 'புதர்', sortOrder: 4 });
    const d = openDialog(tree)!;
    expect(d.props.variant).toBe('success');
    expect(d.props.title).toBe(t('produce.catalog.addedTitle'));
    expect(d.props.message).toBe(t('produce.catalog.addedBody', { name: 'Shrub' }));
    await act(async () => {
      (d.props.onConfirm as () => void)();
    });
    expect(byTestId(tree, 'catalogForm.name')).toHaveLength(0);
    expect(openDialog(tree)).toBeUndefined();
  });

  it('a 409 duplicate shows the standard inline error and keeps the form open and filled', async () => {
    create.mutateAsync.mockRejectedValue(apiError(409, 'CONFLICT'));
    const tree = await mount('plants');
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    await type(one(tree, 'catalogForm.name'), 'Tree');
    await press(one(tree, 'catalogForm.save'));
    expect(textOf(one(tree, 'catalogForm.error')).join('')).toBe(t('produce.catalog.form.error.duplicate'));
    expect(one(tree, 'catalogForm.name').props.value).toBe('Tree');
    expect(openDialog(tree)).toBeUndefined();
  });

  it('Edit prefills the form and PATCHes only the changed field', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.edit.pt-tree'));
    expect(allText(tree)).toContain(t('produce.catalog.form.titleEdit', { kind: t('produce.catalog.kind.PLANT_TYPE') }));
    expect(one(tree, 'catalogForm.name').props.value).toBe('Tree');
    expect(one(tree, 'catalogForm.nameTa').props.value).toBe('மரம்');
    expect(one(tree, 'catalogForm.sortOrder').props.value).toBe('10');
    await type(one(tree, 'catalogForm.name'), 'Fruit tree');
    await press(one(tree, 'catalogForm.save'));
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'pt-tree', body: { name: 'Fruit tree' } });
    expect(openDialog(tree)!.props.title).toBe(t('produce.catalog.savedTitle'));
  });

  it('Edit with nothing changed sends nothing and just closes', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.edit.pt-tree'));
    await press(one(tree, 'catalogForm.save'));
    expect(update.mutateAsync).not.toHaveBeenCalled();
    expect(byTestId(tree, 'catalogForm.name')).toHaveLength(0);
  });
});

describe('BR-274: Retire and Activate', () => {
  it('Retire asks with plain wording, PATCHes isActive=false on confirm, then shows the success dialog', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.retire.pt-tree'));
    const ask = openDialog(tree)!;
    expect(ask.props.destructive).toBe(true);
    expect(ask.props.title).toBe(t('produce.catalog.retireTitle'));
    expect(ask.props.message).toBe(t('produce.catalog.retireBody', { name: 'Tree' }));
    expect(ask.props.message).toMatch(/dropdown/i);
    expect(ask.props.message).toMatch(/not changed|stay/i);
    expect(update.mutateAsync).not.toHaveBeenCalled();
    await act(async () => {
      (ask.props.onConfirm as () => void)();
    });
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'pt-tree', body: { isActive: false } });
    const done = openDialog(tree)!;
    expect(done.props.variant).toBe('success');
    expect(done.props.title).toBe(t('produce.catalog.retiredDoneTitle'));
    await act(async () => {
      (done.props.onConfirm as () => void)();
    });
    expect(openDialog(tree)).toBeUndefined();
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('Cancel on the Retire question sends nothing', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.retire.pt-tree'));
    await act(async () => {
      (openDialog(tree)!.props.onCancel as () => void)();
    });
    expect(update.mutateAsync).not.toHaveBeenCalled();
    expect(openDialog(tree)).toBeUndefined();
  });

  it('Activate on a retired option asks (not destructive) and PATCHes isActive=true', async () => {
    const tree = await mount('plants');
    await press(one(tree, 'catalog.activate.pt-vine'));
    const ask = openDialog(tree)!;
    expect(ask.props.destructive).toBe(false);
    expect(ask.props.title).toBe(t('produce.catalog.activateTitle'));
    await act(async () => {
      (ask.props.onConfirm as () => void)();
    });
    expect(update.mutateAsync).toHaveBeenCalledWith({ id: 'pt-vine', body: { isActive: true } });
    expect(openDialog(tree)!.props.title).toBe(t('produce.catalog.activatedDoneTitle'));
  });

  it('a failed retire shows the error dialog worded by the admin catalogue', async () => {
    update.mutateAsync.mockRejectedValue(apiError(403, 'FORBIDDEN'));
    const tree = await mount('plants');
    await press(one(tree, 'catalog.retire.pt-tree'));
    await act(async () => {
      (openDialog(tree)!.props.onConfirm as () => void)();
    });
    const d = openDialog(tree)!;
    expect(d.props.variant).toBe('danger');
    expect(d.props.title).toBe(t('produce.error.title'));
  });
});

describe('BR-274: Assets: the kind switch', () => {
  it('starts on Tools and switches the list and the CTA among the four asset kinds', async () => {
    const tree = await mount('assets');
    expect(lastListParams()).toEqual({ kind: 'TOOL' });
    expect(one(tree, 'catalog.kind.TOOL').props.accessibilityState).toEqual({ selected: true });
    expect(allText(tree)).toContain('Spade');
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.TOOL'));
    const cases = [
      ['EQUIPMENT', 'Water pump'],
      ['MACHINERY', 'Tractor'],
      ['FUEL_TYPE', 'Diesel'],
    ] as const;
    for (const [kind, name] of cases) {
      await press(one(tree, `catalog.kind.${kind}`));
      expect(lastListParams()).toEqual({ kind });
      expect(one(tree, `catalog.kind.${kind}`).props.accessibilityState).toEqual({ selected: true });
      expect(allText(tree)).toContain(name);
      expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t(`produce.catalog.add.${kind}`));
    }
  });

  it('adding on the Machinery switch POSTs kind MACHINERY', async () => {
    const tree = await mount('assets');
    await press(one(tree, 'catalog.kind.MACHINERY'));
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    await type(one(tree, 'catalogForm.name'), 'Power tiller');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenCalledWith({ kind: 'MACHINERY', name: 'Power tiller' });
  });

  it('the kind switch is not on Plants or Livestock', async () => {
    for (const segment of ['plants', 'livestock'] as const) {
      const tree = await mount(segment);
      expect(byTestId(tree, 'catalog.kind.TOOL')).toHaveLength(0);
    }
  });
});

describe('BR-274: Livestock: species, then breeds', () => {
  it('a species card shows its server code; a breed (code null) shows the Tamil name only, never "null"', async () => {
    const tree = await mount('livestock');
    expect(textOf(one(tree, 'catalog.card.sp-cow'))).toContain('பசு · COW');
    await press(one(tree, 'catalog.breeds.sp-cow'));
    const breed = textOf(one(tree, 'catalog.card.br-gir')).join(' ');
    expect(breed).not.toMatch(/null/);
    expect(breed).not.toContain('·');
  });

  it('lists species; tapping one lists its breeds by parentId, with a back to the species', async () => {
    const tree = await mount('livestock');
    expect(lastListParams()).toEqual({ kind: 'LIVESTOCK_SPECIES' });
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.LIVESTOCK_SPECIES'));
    await press(one(tree, 'catalog.breeds.sp-cow'));
    expect(lastListParams()).toEqual({ kind: 'LIVESTOCK_BREED', parentId: 'sp-cow' });
    expect(textOf(one(tree, 'catalog.heading')).join('')).toBe(t('produce.catalog.heading.breeds', { species: 'Cow' }));
    expect(allText(tree)).toContain('Gir');
    expect(textOf(one(tree, 'cropData.cta.addCatalogOption')).join('')).toBe(t('produce.catalog.add.LIVESTOCK_BREED'));
    await press(one(tree, 'catalog.backToSpecies'));
    expect(lastListParams()).toEqual({ kind: 'LIVESTOCK_SPECIES' });
    expect(byTestId(tree, 'catalog.card.sp-cow')).toHaveLength(1);
  });

  it('the whole species card also opens its breeds', async () => {
    const tree = await mount('livestock');
    await press(one(tree, 'catalog.card.sp-cow'));
    expect(lastListParams()).toEqual({ kind: 'LIVESTOCK_BREED', parentId: 'sp-cow' });
  });

  it('adding a species sends no parentId and no code; adding a breed sends the species id', async () => {
    const tree = await mount('livestock');
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    expect(byTestId(tree, 'catalogForm.code')).toHaveLength(0);
    await type(one(tree, 'catalogForm.name'), 'Goat');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenLastCalledWith({ kind: 'LIVESTOCK_SPECIES', name: 'Goat' });
    await act(async () => {
      (openDialog(tree)!.props.onConfirm as () => void)();
    });

    await press(one(tree, 'catalog.breeds.sp-cow'));
    await press(one(tree, 'cropData.cta.addCatalogOption'));
    // The form says which species the breed goes under.
    expect(textOf(one(tree, 'catalogForm.parent')).join('')).toContain('Cow');
    await type(one(tree, 'catalogForm.name'), 'Sahiwal');
    await press(one(tree, 'catalogForm.save'));
    expect(create.mutateAsync).toHaveBeenLastCalledWith({ kind: 'LIVESTOCK_BREED', parentId: 'sp-cow', name: 'Sahiwal' });
  });

  it('a breed card has no Breeds link of its own', async () => {
    const tree = await mount('livestock');
    await press(one(tree, 'catalog.breeds.sp-cow'));
    expect(byTestId(tree, 'catalog.breeds.br-gir')).toHaveLength(0);
  });
});

describe('BR-274: Permission gating: admin.catalog_options.manage', () => {
  it.each([
    ['plants', 'cropData.cta.plantCrop'],
    ['livestock', 'cropData.cta.registerAnimal'],
    ['assets', 'cropData.cta.registerAsset'],
  ] as const)('%s without it shows the no-access line, no list, no + Add (only the old %s shortcut), and asks for nothing', async (segment, oldId) => {
    const tree = await mount(segment, OTHERS);
    expect(byTestId(tree, 'catalog.noAccess')).toHaveLength(1);
    expect(textOf(one(tree, 'catalog.noAccess')).join('')).toBe(t('produce.catalog.noAccess'));
    expect(catalogHooks.useCatalogOptionList).not.toHaveBeenCalled();
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity').map((b) => b.props.testID)).toEqual([oldId]);
    expect(byTestId(tree, 'catalog.kind.TOOL')).toHaveLength(0);
  });

  it.each(['plants', 'livestock', 'assets'] as const)('%s with only the catalog permission shows the list and its CTA', async (segment) => {
    const tree = await mount(segment, [CATALOG]);
    expect(byTestId(tree, 'catalog.noAccess')).toHaveLength(0);
    expect(byTestId(tree, 'cropData.cta.addCatalogOption')).toHaveLength(1);
  });
});
