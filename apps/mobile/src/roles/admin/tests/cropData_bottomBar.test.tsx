/**
 * Farm Data: the list's bottom clearance equals the real height of the fixed CTA bar.
 *
 * The bar's height is not a fixed number (font scale, safe-area padding), so the last card could hide behind it.
 * The screen measures the bar with onLayout and sizes the spacer to match. Before the first layout, and on a tab
 * with no CTA, the spacer keeps the previous default of 80. Crops, Diary and Platform Events show at most ONE CTA.
 * Plants, Livestock and Assets stack TWO, master-list add first (admin.catalog_options.manage) and the old Farm
 * Records shortcut below it (+ Plant a Crop / + Register Animal / + Register Asset, owner 2026-12-10: the shortcut
 * must stay next to the new list). The spacer follows the measured height of that taller bar too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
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
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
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
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';

const CATALOG = 'admin.catalog_options.manage';
const ALL_PERMISSIONS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', CATALOG];
const mutation = { mutate: vi.fn(), isPending: false };
const DEFAULT_CLEARANCE = 80;

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function heightOf(node: ReactTestInstance): unknown {
  const style = node.props.style as unknown;
  const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity)) : (style as Record<string, unknown>);
  return flat.height;
}
const spacerHeight = (tree: renderer.ReactTestRenderer) => {
  const [spacer] = byTestId(tree, 'cropData.bottomSpacer');
  expect(spacer, 'no bottom spacer').toBeDefined();
  return heightOf(spacer!);
};
async function layoutBar(tree: renderer.ReactTestRenderer, height: number): Promise<void> {
  const [bar] = byTestId(tree, 'cropData.bottomBar');
  expect(bar, 'no bottom bar').toBeDefined();
  await act(async () => {
    (bar!.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } });
  });
}

const onAddCropType = vi.fn();
const onFarmRecordForm = vi.fn();

async function mount(
  segment: CropDataSegment,
  withFormHandler = true,
  permissions: string[] = ALL_PERMISSIONS,
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(permissions)}
        initialSegment={segment}
        onBack={() => undefined}
        onNavigateToAddCropType={onAddCropType}
        onNavigateToCreateEvent={() => undefined}
        {...(withFormHandler ? { onNavigateToFarmRecordForm: onFarmRecordForm } : {})}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  setLocale('en');
  onAddCropType.mockReset();
  onFarmRecordForm.mockReset();
  hooks.useCropMasterList.mockReturnValue({
    data: { items: [{ id: 'c1', slug: 'tomato', name: 'Tomato', nameTa: null, categoryId: 'cat1', isActive: true }] },
    isLoading: false,
    isError: false,
  });
  hooks.useCatalogCategories.mockReturnValue({
    data: { items: [{ id: 'cat1', name: 'Vegetables', slug: 'vegetables' }] },
    isLoading: false,
    isError: false,
  });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
  catalogHooks.useCatalogOptionList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});

describe('Farm Data bottom clearance', () => {
  it.each(['crop_types', 'plants'] as const)('%s: sizes the spacer to the measured height of the bottom bar', async (segment) => {
    const tree = await mount(segment);
    await layoutBar(tree, 117);
    expect(spacerHeight(tree)).toBe(117);
    // A re-measure (font scale, rotation) to a smaller bar and the spacer follows.
    await layoutBar(tree, 65);
    expect(spacerHeight(tree)).toBe(65);
  });

  it('keeps the previous default of 80 before the first layout', async () => {
    const tree = await mount('crop_types');
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
  });

  it('keeps the default on a tab with no CTA, even if the empty bar reports a height', async () => {
    // Livestock without admin.catalog_options.manage has no + Add Species, and without the Farm Records handler
    // no + Register Animal.
    const tree = await mount('livestock', false, ALL_PERMISSIONS.filter((p) => p !== CATALOG));
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity')).toHaveLength(0);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
    await layoutBar(tree, 17);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
  });

  it('Crops renders exactly one button, + Add Crop Type, and no + Plant a Crop', async () => {
    const tree = await mount('crop_types');
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons).toHaveLength(1);
    expect(byTestId(tree, 'cropData.cta.plantCrop')).toHaveLength(0);
    await act(async () => {
      (buttons[0]!.props.onPress as () => void)();
    });
    expect(onAddCropType).toHaveBeenCalledTimes(1);
    expect(onFarmRecordForm).not.toHaveBeenCalled();
  });

  // Plants / Livestock / Assets: the master-list add first, the old Farm Records shortcut below it.
  const TWO_BUTTON_TABS = [
    { segment: 'plants', oldId: 'cropData.cta.plantCrop', formTab: 'Plant' },
    { segment: 'livestock', oldId: 'cropData.cta.registerAnimal', formTab: 'Livestock' },
    { segment: 'assets', oldId: 'cropData.cta.registerAsset', formTab: 'Assets' },
  ] as const;

  it.each(TWO_BUTTON_TABS)(
    '$segment stacks two buttons, + Add (master list) then $oldId, and the old one opens the form on $formTab',
    async ({ segment, oldId, formTab }) => {
      const tree = await mount(segment);
      const [bar] = byTestId(tree, 'cropData.bottomBar');
      const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
      expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption', oldId]);
      await act(async () => {
        (buttons[1]!.props.onPress as () => void)();
      });
      expect(onFarmRecordForm).toHaveBeenCalledTimes(1);
      expect(onFarmRecordForm).toHaveBeenCalledWith(formTab);
      expect(onAddCropType).not.toHaveBeenCalled();
    },
  );

  it.each(TWO_BUTTON_TABS)('$segment: the master-list + Add still opens its own add form, never the Farm Records form', async ({ segment }) => {
    const tree = await mount(segment);
    await act(async () => {
      (byTestId(tree, 'cropData.cta.addCatalogOption')[0]!.props.onPress as () => void)();
    });
    expect(byTestId(tree, 'catalogForm.name')).toHaveLength(1);
    expect(onFarmRecordForm).not.toHaveBeenCalled();
  });

  it.each(TWO_BUTTON_TABS)('$segment: the spacer follows the measured height of the two-button bar', async ({ segment }) => {
    const tree = await mount(segment);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
    // Two 48-high buttons, the gap and the bar padding: taller than the old one-button default.
    await layoutBar(tree, 129);
    expect(spacerHeight(tree)).toBe(129);
    await layoutBar(tree, 121);
    expect(spacerHeight(tree)).toBe(121);
  });

  it('the bar puts a token gap between the two buttons', async () => {
    const tree = await mount('plants');
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const style = bar!.props.style as Record<string, unknown>;
    expect(typeof style.gap).toBe('number');
    expect(style.gap as number).toBeGreaterThan(0);
  });

  it('Plants without admin.catalog_options.manage keeps only + Plant a Crop, and the spacer follows the bar', async () => {
    const tree = await mount('plants', true, ALL_PERMISSIONS.filter((p) => p !== CATALOG));
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.plantCrop']);
    expect(byTestId(tree, 'catalog.noAccess')).toHaveLength(1);
    await layoutBar(tree, 64);
    expect(spacerHeight(tree)).toBe(64);
  });

  it('Plants with neither the catalog nor the crop taxonomy permission shows no CTA and keeps the default spacer', async () => {
    const tree = await mount('plants', true, ['admin.diary_taxonomy.manage', 'platform.event.manage']);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity')).toHaveLength(0);
    await layoutBar(tree, 17);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
  });

  it('+ Plant a Crop keeps its admin.crop_taxonomy.manage gate: catalog-only shows just the master-list + Add', async () => {
    const tree = await mount('plants', true, [CATALOG]);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption']);
  });

  it.each(['livestock', 'assets'] as const)('%s without admin.catalog_options.manage keeps only the old register button (any admin, as before)', async (segment) => {
    const tree = await mount(segment, true, []);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons.map((b) => b.props.testID)).toEqual([segment === 'livestock' ? 'cropData.cta.registerAnimal' : 'cropData.cta.registerAsset']);
    expect(byTestId(tree, 'catalog.noAccess')).toHaveLength(1);
  });

  it('Plants without the Farm Records handler keeps only + Add Plant Type and the measured spacer', async () => {
    const tree = await mount('plants', false);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption']);
    await layoutBar(tree, 61);
    expect(spacerHeight(tree)).toBe(61);
  });

  it.each(['livestock', 'assets'] as const)('%s without the Farm Records handler keeps only the master-list + Add and sizes the spacer to it', async (segment) => {
    const tree = await mount(segment, false);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption']);
    await layoutBar(tree, 73);
    expect(spacerHeight(tree)).toBe(73);
  });

  it.each(['diary_activity', 'crop_types', 'platform_events'] as const)('%s: never stacks two CTAs in the bar', async (segment) => {
    const tree = await mount(segment);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity').length).toBeLessThanOrEqual(1);
  });

  it.each(['plants', 'livestock', 'assets'] as const)('%s: at most the two stacked CTAs', async (segment) => {
    const tree = await mount(segment);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity')).toHaveLength(2);
  });
});
