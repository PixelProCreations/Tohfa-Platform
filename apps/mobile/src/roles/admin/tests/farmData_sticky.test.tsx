/**
 * Sticky tab pills + kind switch + search row:
 * ScrollView passes stickyHeaderIndices={[1]} and keyboardShouldPersistTaps="handled".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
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
import { FarmDataStatStrip } from '../screens/produce/FarmDataStatStrip';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const mutation = { mutate: vi.fn(), isPending: false };

beforeEach(() => {
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
});
afterEach(() => setLocale('en'));

describe('Farm Data sticky controls header', () => {
  it('ScrollView uses stickyHeaderIndices={[1]} and keyboardShouldPersistTaps="handled", with strip above and pills+kind+search inside child[1]', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen can={can} initialSegment="assets" onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />,
      );
    });
    const mainScroll = tree.root.find((n) => (n.type as unknown) === 'ScrollView' && Array.isArray(n.props.stickyHeaderIndices));
    expect(mainScroll.props.stickyHeaderIndices).toEqual([1]);
    expect(mainScroll.props.keyboardShouldPersistTaps).toBe('handled');

    const children = React.Children.toArray(mainScroll.props.children).filter(Boolean);
    expect(children.length).toBeGreaterThanOrEqual(3);

    const sticky = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'cropData.stickyHeader');
    expect(sticky.findAllByType(FarmDataStatStrip)).toHaveLength(0);
    expect(sticky.findAll((n) => n.props.testID === 'cropData.tab.crop_types')).toHaveLength(1);
    expect(sticky.findAll((n) => n.props.testID === 'catalog.kindSwitch')).toHaveLength(1);
    expect(sticky.findAll((n) => (n.type as unknown) === 'TextInput')).toHaveLength(1);
  });
});
