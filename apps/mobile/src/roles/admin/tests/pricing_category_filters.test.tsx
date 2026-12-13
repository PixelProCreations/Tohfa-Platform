/**
 * M6 / BR-280: Failing-first tests for live category filters on PricingFilterSheet,
 * RetailFilterSheet, and categoryName display/search on MarketPricingOverviewScreen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  Icon: 'Icon',
  buildThemeForRole: () => ({ colors: { primary: '#EA580C' } }),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
}));

const pricingHooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useRetailPriceList: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => pricingHooks);

const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

import { PricingFilterSheet } from '../screens/pricing/ceiling/PricingFilterSheet';
import { RetailFilterSheet } from '../screens/pricing/retail/RetailFilterSheet';
import { MarketPricingOverviewScreen } from '../screens/pricing/overview/MarketPricingOverviewScreen';
import { INITIAL_CEILING_FILTERS } from '../screens/pricing/ceiling/pricingLogic';
import { INITIAL_RETAIL_FILTERS } from '../screens/pricing/retail/retailPricingLogic';
import { toPricingRecords } from '../screens/pricing/overview/overviewRecords';
import { parseMoney } from '@tohfa/shared-types';

const CATS = [
  { id: 'cat-2', name: 'Roots', slug: 'roots', sortOrder: 2, isActive: true, cropCount: 1 },
  { id: 'cat-1', name: 'Greens', slug: 'greens', sortOrder: 1, isActive: true, cropCount: 3 },
];

function allText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  if (!Array.isArray(node.children)) return '';
  return node.children.map((c) => allText(c as ReactTestInstance | string)).join(' ');
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => n.props?.['testID'] === id);
}

beforeEach(() => {
  produceHooks.useCatalogCategories.mockReset().mockReturnValue({
    data: { items: CATS },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
});

describe('M6 / BR-280: live Category filter and overview categoryName', () => {
  it('PricingFilterSheet enables Category dropdown with sorted categories and emits categoryId on Apply', async () => {
    const onApply = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <PricingFilterSheet
          visible
          applied={INITIAL_CEILING_FILTERS}
          showDate
          unavailableFields={[]}
          onApply={onApply}
          onReset={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });

    const catBox = byTestId(tree, 'pricingCeiling.filter.categoryBox');
    expect(catBox.props.disabled).not.toBe(true);

    await act(async () => {
      catBox.props.onPress();
    });
    const txt = allText(tree.root);
    expect(txt.indexOf('Greens')).toBeGreaterThan(-1);
    expect(txt.indexOf('Greens')).toBeLessThan(txt.indexOf('Roots'));

    await act(async () => {
      byTestId(tree, 'pricingCeiling.filter.category.cat-1').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingCeiling.filter.apply').props.onPress();
    });
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'cat-1' }));
  });

  it('RetailFilterSheet enables Category dropdown and emits categoryId on Apply', async () => {
    const onApply = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <RetailFilterSheet values={INITIAL_RETAIL_FILTERS} onApply={onApply} onClose={vi.fn()} />,
      );
    });

    const catBox = byTestId(tree, 'pricingRetail.filter.categoryBox');
    expect(catBox.props.disabled).not.toBe(true);

    await act(async () => {
      catBox.props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingRetail.filter.category.cat-2').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingRetail.filter.apply').props.onPress();
    });
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ categoryId: 'cat-2' }));
  });

  it('toPricingRecords populates categoryName and Overview search matches categoryName', () => {
    const records = toPricingRecords(
      [
        {
          id: 'fp-1',
          cropId: 'crop-1',
          cropName: 'Carrot',
          grade: 'GRADE_1',
          ceilingPrice: parseMoney('60.00'),
          frequency: 'WEEKLY',
          effectiveFrom: '2026-12-01',
          effectiveTo: null,
          windowStatus: 'current',
          setById: null,
          notes: null,
          category: { id: 'cat-2', slug: 'roots', name: 'Roots' },
          setByName: null,
          lastUpdatedAt: null,
          recentChanges: null,
          hasRetailPrice: null,
        } as Parameters<typeof toPricingRecords>[0][number],
      ],
      [],
    );
    expect(records[0]!.category).toBe('Roots');
  });

  it('MarketPricingOverviewScreen renders live records with categoryName and filters by search query', async () => {
    pricingHooks.useFairPriceList.mockReturnValue({
      items: [
        {
          id: 'fp-1',
          cropId: 'crop-1',
          cropName: 'Carrot',
          grade: 'GRADE_1',
          ceilingPrice: parseMoney('60.00'),
          frequency: 'WEEKLY',
          effectiveFrom: '2026-12-01',
          effectiveTo: null,
          windowStatus: 'current',
          setById: null,
          notes: null,
          category: { id: 'cat-2', slug: 'roots', name: 'Roots' },
          setByName: null,
          lastUpdatedAt: null,
          recentChanges: null,
          hasRetailPrice: null,
        },
        {
          id: 'fp-2',
          cropId: 'crop-2',
          cropName: 'Spinach',
          grade: 'GRADE_1',
          ceilingPrice: parseMoney('40.00'),
          frequency: 'DAILY',
          effectiveFrom: '2026-12-01',
          effectiveTo: null,
          windowStatus: 'current',
          setById: null,
          notes: null,
          category: { id: 'cat-1', slug: 'greens', name: 'Greens' },
          setByName: null,
          lastUpdatedAt: null,
          recentChanges: null,
          hasRetailPrice: null,
        },
      ],
      hasMore: false,
      isLoading: false,
      error: null,
      loadMore: vi.fn(),
      refresh: vi.fn(),
      isRefreshing: false,
    });
    pricingHooks.useRetailPriceList.mockReturnValue({
      items: [],
      hasMore: false,
      isLoading: false,
      error: null,
      loadMore: vi.fn(),
      refresh: vi.fn(),
      isRefreshing: false,
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <MarketPricingOverviewScreen
          onBack={vi.fn()}
          onEditRetailPrice={vi.fn()}
          onViewBreakdown={vi.fn()}
        />,
      );
    });
    expect(allText(tree.root)).toContain('Carrot');
    expect(allText(tree.root)).toContain('Roots');
    expect(allText(tree.root)).toContain('Spinach');

    const searchInput = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!;
    await act(async () => {
      searchInput.props.onChangeText('Roots');
    });
    expect(allText(tree.root)).toContain('Carrot');
    expect(allText(tree.root)).not.toContain('Spinach');
  });
});
