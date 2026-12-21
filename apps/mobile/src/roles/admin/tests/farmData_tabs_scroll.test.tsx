/**
 * Bug 2: Active tab pill scrolls into view on mount (initialSegment) and on tab switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const scrollToMock = vi.hoisted(() => vi.fn());

vi.mock('react-native', async () => {
  const R = await import('react');
  const ScrollView = R.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
    R.useImperativeHandle(ref, () => ({ scrollTo: scrollToMock }));
    return R.createElement('ScrollView', props, props.children as React.ReactNode);
  });
  return {
    Alert: { alert: () => undefined },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView,
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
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
vi.mock('../api/catalogOptionsHooks', () => ({
  useCatalogOptionList: vi.fn(() => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
  useCreateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

import { CropDataScreen } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';
import { adminSpacing } from '../theme';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const mutation = { mutate: vi.fn(), isPending: false };

function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => typeof n.type === 'string' && n.props.testID === id);
}

beforeEach(() => {
  setLocale('en');
  scrollToMock.mockClear();
  hooks.useCropMasterList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
});
afterEach(() => setLocale('en'));

describe('Bug 2: Tab pills auto-scroll active pill into view', () => {
  it('scrolls to active tab position on initialSegment layout and when switching tabs', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen can={can} initialSegment="platform_events" onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />,
      );
    });

    const eventsTab = one(tree, 'cropData.tab.platform_events');
    await act(async () => {
      (eventsTab.props.onLayout as (e: { nativeEvent: { layout: { x: number; width: number } } }) => void)({
        nativeEvent: { layout: { x: 420, width: 110 } },
      });
    });
    expect(scrollToMock).toHaveBeenCalledWith(expect.objectContaining({ x: 420 - adminSpacing.md }));

    scrollToMock.mockClear();
    const assetsTab = one(tree, 'cropData.tab.assets');
    await act(async () => {
      (assetsTab.props.onLayout as (e: { nativeEvent: { layout: { x: number; width: number } } }) => void)({
        nativeEvent: { layout: { x: 260, width: 80 } },
      });
      (assetsTab.props.onPress as () => void)();
    });
    expect(scrollToMock).toHaveBeenCalledWith(expect.objectContaining({ x: 260 - adminSpacing.md }));
  });
});
