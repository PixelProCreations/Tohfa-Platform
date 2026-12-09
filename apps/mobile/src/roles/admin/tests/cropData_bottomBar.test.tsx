/**
 * Farm Data: the list's bottom clearance equals the real height of the fixed CTA bar.
 *
 * The bar's height is not a fixed number (font scale, safe-area padding), so the last card could hide behind it.
 * The screen measures the bar with onLayout and sizes the spacer to match. Before the first layout, and on a tab
 * with no CTA, the spacer keeps the previous default of 80. Since the Plant & Crops tab was split into Plants and
 * Crops, every tab shows at most ONE CTA: Crops has + Add Crop Type, Plants has + Plant a Crop.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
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

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';

const ALL_PERMISSIONS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage'];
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
    const tree = await mount('livestock', false);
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

  it('Plants renders exactly one button, + Plant a Crop, which opens the form on its Plant tab', async () => {
    const tree = await mount('plants');
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.props.testID).toBe('cropData.cta.plantCrop');
    await act(async () => {
      (buttons[0]!.props.onPress as () => void)();
    });
    expect(onFarmRecordForm).toHaveBeenCalledTimes(1);
    expect(onFarmRecordForm).toHaveBeenCalledWith('Plant');
    expect(onAddCropType).not.toHaveBeenCalled();
  });

  it('Plants without the crop taxonomy permission shows no CTA and keeps the default spacer', async () => {
    const tree = await mount('plants', true, ['admin.diary_taxonomy.manage', 'platform.event.manage']);
    const [bar] = byTestId(tree, 'cropData.bottomBar');
    expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity')).toHaveLength(0);
    await layoutBar(tree, 17);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
  });

  it('Plants without the Farm Records handler shows no CTA and keeps the default spacer', async () => {
    const tree = await mount('plants', false);
    expect(byTestId(tree, 'cropData.cta.plantCrop')).toHaveLength(0);
    await layoutBar(tree, 17);
    expect(spacerHeight(tree)).toBe(DEFAULT_CLEARANCE);
  });

  it.each(['diary_activity', 'plants', 'crop_types', 'livestock', 'assets', 'platform_events'] as const)(
    '%s: never stacks two CTAs in the bar',
    async (segment) => {
      const tree = await mount(segment);
      const [bar] = byTestId(tree, 'cropData.bottomBar');
      expect(bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity').length).toBeLessThanOrEqual(1);
    },
  );
});
