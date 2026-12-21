/**
 * Bug 10: Search text resets whenever navigating between tabs, Plant/Asset kinds, or Livestock species <-> breeds.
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
vi.mock('../api/catalogOptionsHooks', () => ({
  useCatalogOptionList: vi.fn((p: { kind: string }) => {
    if (p.kind === 'LIVESTOCK_SPECIES') {
      return {
        data: { items: [{ id: 'sp-cow', kind: 'LIVESTOCK_SPECIES', parentId: null, code: 'COW', name: 'Cow', nameTa: null, sortOrder: 0, isActive: true, usageCount: 1 }] },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      };
    }
    return { data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() };
  }),
  useCreateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const mutation = { mutate: vi.fn(), isPending: false };

function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => typeof n.type === 'string' && n.props.testID === id);
}
function searchInput(tree: renderer.ReactTestRenderer): ReactTestInstance {
  return tree.root.find((n) => (n.type as unknown) === 'TextInput');
}

async function mount(seg: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<CropDataScreen can={can} initialSegment={seg} onBack={() => undefined} onNavigateToCreateEvent={() => undefined} />);
  });
  return tree;
}

async function typeSearch(tree: renderer.ReactTestRenderer, q: string) {
  await act(async () => {
    (searchInput(tree).props.onChangeText as (v: string) => void)(q);
  });
  expect(searchInput(tree).props.value).toBe(q);
}

async function press(tree: renderer.ReactTestRenderer, id: string) {
  await act(async () => {
    (one(tree, id).props.onPress as () => void)();
  });
}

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

describe('Bug 10: Search clears on tab, kind, and species<->breed navigation', () => {
  it('clears search when switching tabs', async () => {
    const tree = await mount('crop_types');
    await typeSearch(tree, 'carrot');
    await press(tree, 'cropData.tab.diary_activity');
    expect(searchInput(tree).props.value).toBe('');
  });

  it('clears search when switching plant kind or asset kind chips', async () => {
    const plants = await mount('plants');
    await typeSearch(plants, 'tree');
    await press(plants, 'catalog.kind.APPLICATION_METHOD');
    expect(searchInput(plants).props.value).toBe('');

    const assets = await mount('assets');
    await typeSearch(assets, 'spade');
    await press(assets, 'catalog.kind.MACHINERY');
    expect(searchInput(assets).props.value).toBe('');
  });

  it('clears search when drilling into Livestock breeds and returning to species', async () => {
    const tree = await mount('livestock');
    await typeSearch(tree, 'cow');
    await press(tree, 'catalog.breeds.sp-cow');
    expect(searchInput(tree).props.value).toBe('');

    await typeSearch(tree, 'gir');
    await press(tree, 'catalog.backToSpecies');
    expect(searchInput(tree).props.value).toBe('');
  });
});
