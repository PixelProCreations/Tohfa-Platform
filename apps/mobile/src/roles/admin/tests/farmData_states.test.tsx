/**
 * Bug 1 & Bug 6: Crop Types, Platform Events, Diary Activity, and Catalog Options show distinct
 * permission, loading, error+Retry, empty-list, and empty-search states.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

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

const catalogHooks = vi.hoisted(() => ({
  useCatalogOptionList: vi.fn(),
  useCreateCatalogOption: vi.fn(),
  useUpdateCatalogOption: vi.fn(),
}));
vi.mock('../api/catalogOptionsHooks', () => catalogHooks);

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';

const allPerms = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const noPerms = makeCan([]);
const mutation = { mutate: vi.fn(), isPending: false };

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function textOf(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))
    .join('\n');
}

async function mount(seg: CropDataSegment, can = allPerms): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<CropDataScreen can={can} initialSegment={seg} onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />);
  });
  return tree;
}

beforeEach(() => {
  setLocale('en');
  hooks.useCropMasterList.mockReturnValue({ data: { items: [{ id: 'c1', name: 'Tomato', slug: 'tomato', categoryId: 'cat1', isActive: true }], total: 1 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [{ id: 'cat1', name: 'Veg', slug: 'veg' }] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [{ id: 'd1', key: 'ir', name: 'Irrigation', isActive: true, subActivities: [] }] }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [{ id: 'e1', title: 'Soil Day', eventType: 'WORKSHOP', startDate: '2099-01-01', endDate: '2099-01-01', targetAudience: 'ALL', status: 'PUBLISHED' }], total: 1 }, isLoading: false, isError: false, refetch: vi.fn() });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  catalogHooks.useCatalogOptionList.mockReturnValue({ data: { items: [{ id: 'o1', kind: 'PLANT_TYPE', parentId: null, code: 'HERB', name: 'Herb', nameTa: null, sortOrder: 0, isActive: true, usageCount: 0 }] }, isLoading: false, isError: false, refetch: vi.fn() });
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});
afterEach(() => setLocale('en'));

describe('Bug 1: Crop Types & Platform Events loading, error+Retry, empty, and noAccess states', () => {
  it('Crop Types shows noAccess, loading, error+Retry, and empty states accurately', async () => {
    const deny = await mount('crop_types', noPerms);
    expect(byTestId(deny, 'cropData.crops.noAccess')).toHaveLength(1);

    hooks.useCropMasterList.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    const loading = await mount('crop_types');
    expect(byTestId(loading, 'cropData.crops.loading')).toHaveLength(1);

    const refetch = vi.fn();
    hooks.useCropMasterList.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const err = await mount('crop_types');
    expect(byTestId(err, 'cropData.crops.error')).toHaveLength(1);
    await act(async () => {
      (byTestId(err, 'cropData.crops.retry')[0]!.props.onPress as () => void)();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    hooks.useCropMasterList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
    const empty = await mount('crop_types');
    expect(byTestId(empty, 'cropData.crops.empty')).toHaveLength(1);
    expect(textOf(empty)).toContain(t('produce.cropData.crops.empty'));
  });

  it('Platform Events shows noAccess, loading, error+Retry, and empty states accurately', async () => {
    const deny = await mount('platform_events', noPerms);
    expect(byTestId(deny, 'cropData.events.noAccess')).toHaveLength(1);

    hooks.usePlatformEventList.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    const loading = await mount('platform_events');
    expect(byTestId(loading, 'cropData.events.loading')).toHaveLength(1);

    const refetch = vi.fn();
    hooks.usePlatformEventList.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    const err = await mount('platform_events');
    expect(byTestId(err, 'cropData.events.error')).toHaveLength(1);
    await act(async () => {
      (byTestId(err, 'cropData.events.retry')[0]!.props.onPress as () => void)();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    hooks.usePlatformEventList.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() });
    const empty = await mount('platform_events');
    expect(byTestId(empty, 'cropData.events.empty')).toHaveLength(1);
    expect(textOf(empty)).toContain(t('produce.cropData.events.empty'));
  });
});

describe('Bug 6: Search-miss empty state is distinct from list-empty state', () => {
  it.each(['crop_types', 'diary_activity', 'plants', 'platform_events'] as const)(
    '%s shows produce.cropData.searchEmpty when filtered to zero by search',
    async (seg) => {
      const tree = await mount(seg);
      const input = tree.root.find((n) => (n.type as unknown) === 'TextInput');
      await act(async () => {
        (input.props.onChangeText as (v: string) => void)('zzzzzz-nonexistent');
      });
      expect(textOf(tree)).toContain(t('produce.cropData.searchEmpty'));
    },
  );
});
