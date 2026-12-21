/**
 * Bottom CTA bar sits side-by-side on one compact row when 2 buttons render (Plants / Livestock / Assets),
 * using equal flex width, minHeight tokens.size.adminButtonHeight, and 2-line wrapping.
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
  useCatalogOptionList: vi.fn(() => ({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() })),
  useCreateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateCatalogOption: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { setLocale } from '../i18n';
import { tokens } from '@tohfa/design-tokens';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const mutation = { mutate: vi.fn(), isPending: false };

type Style = Record<string, unknown>;
const flat = (style: unknown): Style =>
  Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style ?? {}) as Style);

async function mount(seg: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={can}
        initialSegment={seg}
        onBack={() => undefined}
        onNavigateToCreateEvent={() => undefined}
        onNavigateToFarmRecordForm={() => undefined}
      />,
    );
  });
  return tree;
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

describe('Farm Data bottom CTA bar row layout', () => {
  it.each(['plants', 'livestock', 'assets'] as const)('%s renders both CTAs side by side in one row', async (seg) => {
    const tree = await mount(seg);
    const bar = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'cropData.bottomBar') as ReactTestInstance;
    expect(flat(bar.props.style).flexDirection).toBe('row');
    const buttons = bar.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons).toHaveLength(2);
    for (const btn of buttons) {
      const s = flat(btn.props.style);
      expect(s.flex).toBe(1);
      expect(s.height).toBeUndefined();
      expect(s.minHeight).toBe(tokens.size.adminButtonHeight);
      const label = btn.find((n) => (n.type as unknown) === 'Text');
      expect(label.props.numberOfLines).toBe(2);
    }
  });

  it.each(['crop_types', 'diary_activity', 'platform_events'] as const)('%s single CTA fills width cleanly', async (seg) => {
    const tree = await mount(seg);
    const bar = tree.root.find((n) => typeof n.type === 'string' && n.props.testID === 'cropData.bottomBar') as ReactTestInstance;
    const buttons = bar.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(buttons).toHaveLength(1);
    const s = flat(buttons[0]!.props.style);
    expect(s.flex).toBe(1);
    expect(s.minHeight).toBe(tokens.size.adminButtonHeight);
  });
});
