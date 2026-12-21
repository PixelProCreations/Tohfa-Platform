/**
 * Compact layout & token cleanliness checks across all 6 Farm Data tabs (plus Livestock breeds) and modals.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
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
import { FarmDataStatStrip } from '../screens/produce/FarmDataStatStrip';
import { OverviewCardsGrid, OverviewDashboardCard } from '../components/OverviewDashboardCard';
import { CatalogOptionForm } from '../screens/produce/CatalogOptionForm';
import { makeCan } from '../permissions/can';
import { setLocale, t } from '../i18n';
import { tokens } from '@tohfa/design-tokens';

const can = makeCan(['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'admin.catalog_options.manage']);
const mutation = { mutate: vi.fn(), isPending: false };

type Style = Record<string, unknown>;
const flat = (style: unknown): Style =>
  Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style ?? {}) as Style);

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}

async function mount(initialSegment?: CropDataSegment): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={can}
        initialSegment={initialSegment}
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
  hooks.useCropMasterList.mockReturnValue({
    data: { items: [{ id: 'c1', name: 'Tomato', slug: 'tomato', categoryId: 'cat1', isActive: true }], total: 1 },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [{ id: 'cat1', name: 'Vegetables', slug: 'vegetables' }] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({
    data: { categories: [{ id: 'd1', key: 'irrigation', name: 'Irrigation', isActive: true, subActivities: [] }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  hooks.usePlatformEventList.mockReturnValue({
    data: { items: [{ id: 'e1', title: 'Meet', eventType: 'WORKSHOP', startDate: '2099-05-01', endDate: '2099-05-01', targetAudience: 'ALL', status: 'PUBLISHED' }], total: 14 },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  catalogHooks.useCatalogOptionList.mockReturnValue({
    data: { items: [{ id: 'o1', kind: 'PLANT_TYPE', parentId: null, code: 'TREE', name: 'Tree', nameTa: null, sortOrder: 0, isActive: true, usageCount: 1 }] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});
afterEach(() => setLocale('en'));

describe('Farm Data compact layout', () => {
  it.each(['crop_types', 'diary_activity', 'plants', 'livestock', 'assets', 'platform_events'] as const)(
    '%s replaces OverviewDashboardCard 2x2 grid with one FarmDataStatStrip',
    async (seg) => {
      const tree = await mount(seg);
      expect(tree.root.findAllByType(OverviewDashboardCard)).toHaveLength(0);
      expect(tree.root.findAllByType(OverviewCardsGrid)).toHaveLength(0);
      expect(tree.root.findAllByType(FarmDataStatStrip)).toHaveLength(1);
    },
  );

  it('Crops heading and count share one horizontal row', async () => {
    const tree = await mount('crop_types');
    const row = byTestId(tree, 'cropData.headingRow')[0];
    expect(row).toBeDefined();
    expect(flat(row!.props.style).flexDirection).toBe('row');
    expect(row!.findAll((n) => n.props.testID === 'cropData.heading')).toHaveLength(1);
    expect(row!.findAll((n) => n.props.testID === 'cropData.count')).toHaveLength(1);
  });

  it('Assets kind switch is a single-row horizontal ScrollView (not wrapping)', async () => {
    const tree = await mount('assets');
    const kindSwitch = tree.root.find((n) => n.props.testID === 'catalog.kindSwitch');
    expect(kindSwitch.type).toBe('ScrollView');
    expect(kindSwitch.props.horizontal).toBe(true);
    expect(flat(kindSwitch.props.contentContainerStyle).flexWrap).not.toBe('wrap');
  });

  it('Bug 7: Platform Events shows server events.data.total when unfiltered and items.length < total', async () => {
    const tree = await mount('platform_events');
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === 'Text')
      .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
    expect(texts).toContain(t('produce.cropData.count.events', { count: 14 }));
  });

  it('Bug 5: Crop row action controls meet 44pt minHeight and have distinct accessible labels', async () => {
    const tree = await mount('crop_types');
    const viewBtn = byTestId(tree, 'cropData.crop.c1.view')[0];
    const editBtn = byTestId(tree, 'cropData.crop.c1.edit')[0];
    const toggleBtn = byTestId(tree, 'cropData.crop.c1.toggle')[0];
    expect(viewBtn).toBeDefined();
    expect(editBtn).toBeDefined();
    expect(toggleBtn).toBeDefined();
    for (const btn of [viewBtn!, editBtn!, toggleBtn!]) {
      expect(flat(btn.props.style).minHeight).toBeGreaterThanOrEqual(tokens.size.minTouchTarget);
      expect(btn.props.accessibilityRole).toBe('button');
      expect(btn.props.accessibilityLabel).toContain('Tomato');
    }
  });

  it('Bug 11: Add-Crop modal and CatalogOptionForm wrap inputs in KeyboardAvoidingView', async () => {
    const tree = await mount('crop_types');
    const cta = byTestId(tree, 'cropData.cta.addCropType')[0]!;
    await act(async () => {
      (cta.props.onPress as () => void)();
    });
    expect(tree.root.findAll((n) => (n.type as unknown) === 'KeyboardAvoidingView').length).toBeGreaterThanOrEqual(1);

    let formTree!: renderer.ReactTestRenderer;
    await act(async () => {
      formTree = renderer.create(<CatalogOptionForm scope={{ kind: 'PLANT_TYPE' }} locale="en" onClose={() => undefined} />);
    });
    expect(formTree.root.findAll((n) => (n.type as unknown) === 'KeyboardAvoidingView').length).toBeGreaterThanOrEqual(1);
  });
});

describe('Bug 4 & Bug 13 source guard across Farm Data files', () => {
  const dir = path.resolve(__dirname, '../screens/produce');
  const files = ['CropDataScreen.tsx', 'CatalogOptionListSection.tsx', 'CatalogOptionForm.tsx', 'CatalogKpiCards.tsx', 'FarmDataStatStrip.tsx'];

  it.each(files)('%s: no half-step spacing tokens and no bare size/spacing numbers in StyleSheet.create', (file) => {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    expect(src).not.toMatch(/\b(xsSm|smMd|mdLg)\b/);
    const idx = src.indexOf('StyleSheet.create(');
    if (idx >= 0) {
      const block = src.slice(idx);
      const hits = [...block.matchAll(/\b(margin\w*|padding\w*|gap|rowGap|columnGap|width|minWidth|maxWidth|height|minHeight|maxHeight|fontSize|lineHeight): -?\d+(?:\.\d+)?\b/g)].map(
        (m) => m[0],
      );
      expect(hits).toEqual([]);
    }
  });
});
