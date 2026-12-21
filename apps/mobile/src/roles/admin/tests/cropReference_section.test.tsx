/**
 * BR-307: the "Reference values" card on Edit Crop Type, rendered with mocked produce hooks (plain-Node vitest).
 * Pins: shown only for an existing crop with admin.crop_taxonomy.manage (no request otherwise), loading and error
 * (Retry), prefill from the GET, its own Save that PUTs all six keys (and never the crop PATCH), client validation
 * via the form's Alert, server errors via Alert, and the last-saved date only when present.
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
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useCropGrowthPatterns: vi.fn(),
  useCropAttributeOptions: vi.fn(),
  useCropReferenceValues: vi.fn(),
  usePutCropReferenceValues: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);

import { AddCropTypeScreen } from '../screens/produce/AddCropTypeScreen';
import type { CropTypeItem } from '../screens/produce/CropDataScreen';
import type { CropReferenceValuesDto } from '../api/produce';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';

const MANAGE = makeCan(['admin.crop_taxonomy.manage']);
const CROP: CropTypeItem = {
  id: 'c1',
  code: 'tomato',
  name: 'Tomato',
  tamilName: null,
  categoryId: 'cat-veg',
  categoryName: 'Vegetables',
  category: 'Vegetable',
  status: 'ACTIVE',
};
const SAVED: CropReferenceValuesDto = {
  cropId: 'c1',
  soilPhMin: 6,
  soilPhMax: 7.5,
  nKgPerHa: 120,
  pKgPerHa: null,
  kKgPerHa: 80.25,
  note: 'Split the nitrogen',
  updatedBy: '7f1c0000-0000-0000-0000-000000000001',
  updatedAt: '2026-12-15T09:30:00Z',
};

const putMutate = vi.fn();
const updateMutate = vi.fn();
const refetch = vi.fn();

const byTestId = (tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
const textOf = (node: ReactTestInstance): string =>
  node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))
    .join('\n');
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
async function mount(props: { crop?: CropTypeItem; can?: ReturnType<typeof makeCan> } = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AddCropTypeScreen can={props.can ?? MANAGE} crop={props.crop} onBack={vi.fn()} />);
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isError: false, refetch: vi.fn() });
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: [] }, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({ data: undefined, isError: false });
  hooks.useCreateCropMaster.mockReturnValue({ mutate: vi.fn(), isPending: false });
  hooks.useUpdateCropMaster.mockReturnValue({ mutate: updateMutate, isPending: false });
  hooks.useCropReferenceValues.mockReturnValue({ data: SAVED, isError: false, refetch });
  hooks.usePutCropReferenceValues.mockReturnValue({ mutate: putMutate, isPending: false });
});

describe('BR-307: where the Reference values card shows', () => {
  it('not on Add Crop Type (no crop yet): no card, no request', async () => {
    const tree = await mount();
    expect(byTestId(tree, 'cropReference.section')).toHaveLength(0);
    expect(hooks.useCropReferenceValues).not.toHaveBeenCalled();
  });

  it('not without admin.crop_taxonomy.manage: no card, no request', async () => {
    const tree = await mount({ crop: CROP, can: makeCan([]) });
    expect(byTestId(tree, 'cropReference.section')).toHaveLength(0);
    expect(hooks.useCropReferenceValues).not.toHaveBeenCalled();
  });

  it('on Edit with the permission: the card, loaded for this crop', async () => {
    const tree = await mount({ crop: CROP });
    expect(byTestId(tree, 'cropReference.section')).toHaveLength(1);
    expect(hooks.useCropReferenceValues).toHaveBeenCalledWith('c1', { enabled: true });
  });
});

describe('BR-307: load states', () => {
  it('loading shows the loading line and no inputs', async () => {
    hooks.useCropReferenceValues.mockReturnValue({ data: undefined, isError: false, refetch });
    const tree = await mount({ crop: CROP });
    expect(byTestId(tree, 'cropReference.loading')).toHaveLength(1);
    expect(byTestId(tree, 'cropReference.input.soilPhMin')).toHaveLength(0);
    expect(byTestId(tree, 'cropReference.save')).toHaveLength(0);
  });

  it('an error shows the error line and Retry refetches', async () => {
    hooks.useCropReferenceValues.mockReturnValue({ data: undefined, isError: true, refetch });
    const tree = await mount({ crop: CROP });
    expect(textOf(one(tree, 'cropReference.error'))).toBe(t('produce.addCrop.reference.loadFailed'));
    await press(one(tree, 'cropReference.retry'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('prefills the saved values; labels say kg per hectare; the last-saved date shows', async () => {
    const tree = await mount({ crop: CROP });
    expect(one(tree, 'cropReference.input.soilPhMin').props.value).toBe('6');
    expect(one(tree, 'cropReference.input.soilPhMax').props.value).toBe('7.5');
    expect(one(tree, 'cropReference.input.nKgPerHa').props.value).toBe('120');
    expect(one(tree, 'cropReference.input.pKgPerHa').props.value).toBe('');
    expect(one(tree, 'cropReference.input.kKgPerHa').props.value).toBe('80.25');
    expect(one(tree, 'cropReference.input.note').props.value).toBe('Split the nitrogen');
    const text = textOf(one(tree, 'cropReference.section'));
    expect(text).toContain('Nitrogen (N), kg per hectare');
    expect(text).toContain('Phosphorus (P), kg per hectare');
    expect(text).toContain('Potassium (K), kg per hectare');
    expect(textOf(one(tree, 'cropReference.lastSaved'))).toBe(t('produce.addCrop.reference.lastSaved', { date: '15 Dec 2026' }));
    // updatedBy is a user id, never shown raw.
    expect(text).not.toContain(SAVED.updatedBy!);
  });

  it('no last-saved line when nothing was ever saved', async () => {
    hooks.useCropReferenceValues.mockReturnValue({
      data: { cropId: 'c1', soilPhMin: null, soilPhMax: null, nKgPerHa: null, pKgPerHa: null, kKgPerHa: null, note: null, updatedBy: null, updatedAt: null },
      isError: false,
      refetch,
    });
    const tree = await mount({ crop: CROP });
    expect(byTestId(tree, 'cropReference.lastSaved')).toHaveLength(0);
    expect(one(tree, 'cropReference.input.nKgPerHa').props.value).toBe('');
  });
});

describe('BR-307: its own Save', () => {
  it('PUTs all six keys (cleared fields as null) and never PATCHes the crop', async () => {
    putMutate.mockImplementation((_v: unknown, o: { onSuccess: () => void }) => o.onSuccess());
    const tree = await mount({ crop: CROP });
    await type(tree, 'cropReference.input.kKgPerHa', '');
    await type(tree, 'cropReference.input.note', '');
    await press(one(tree, 'cropReference.save'));
    expect(putMutate).toHaveBeenCalledTimes(1);
    expect(putMutate.mock.calls[0]![0]).toEqual({
      cropId: 'c1',
      body: { soilPhMin: 6, soilPhMax: 7.5, nKgPerHa: 120, pKgPerHa: null, kKgPerHa: null, note: null },
    });
    expect(updateMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('produce.addCrop.reference.savedTitle'), t('produce.addCrop.reference.savedBody', { name: 'Tomato' }));
  });

  it('one pH without the other is refused with the form Alert; nothing is sent', async () => {
    const tree = await mount({ crop: CROP });
    await type(tree, 'cropReference.input.soilPhMax', '');
    await press(one(tree, 'cropReference.save'));
    expect(putMutate).not.toHaveBeenCalled();
    expect(alertMock).toHaveBeenCalledWith(t('produce.required.title'), t('produce.addCrop.reference.error.phPair'));
  });

  it('pH min above max, and three decimals on N, are refused', async () => {
    const tree = await mount({ crop: CROP });
    await type(tree, 'cropReference.input.soilPhMin', '8');
    await press(one(tree, 'cropReference.save'));
    expect(alertMock).toHaveBeenLastCalledWith(t('produce.required.title'), t('produce.addCrop.reference.error.phOrder'));
    await type(tree, 'cropReference.input.soilPhMin', '6');
    await type(tree, 'cropReference.input.nKgPerHa', '1.234');
    await press(one(tree, 'cropReference.save'));
    expect(alertMock).toHaveBeenLastCalledWith(
      t('produce.required.title'),
      t('produce.addCrop.reference.error.npkDecimals', { field: t('produce.addCrop.reference.nitrogen') }),
    );
    expect(putMutate).not.toHaveBeenCalled();
  });

  it('a minus sign cannot be typed (values stay >= 0)', async () => {
    const tree = await mount({ crop: CROP });
    await type(tree, 'cropReference.input.pKgPerHa', '-5');
    expect(one(tree, 'cropReference.input.pKgPerHa').props.value).toBe('5');
  });

  it('a server error is shown with the form Alert', async () => {
    putMutate.mockImplementation((_v: unknown, o: { onError: (e: unknown) => void }) => o.onError(new Error('network')));
    const tree = await mount({ crop: CROP });
    await press(one(tree, 'cropReference.save'));
    expect(alertMock).toHaveBeenCalledWith(t('produce.error.title'), expect.any(String));
  });

  it('Save is disabled while the PUT is pending', async () => {
    hooks.usePutCropReferenceValues.mockReturnValue({ mutate: putMutate, isPending: true });
    const tree = await mount({ crop: CROP });
    expect(one(tree, 'cropReference.save').props.disabled).toBe(true);
  });
});
