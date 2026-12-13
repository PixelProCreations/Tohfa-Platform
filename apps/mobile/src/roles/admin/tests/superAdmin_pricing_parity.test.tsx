/**
 * Super Admin Market & Pricing parity tests: verifies the restored
 * origin/Superadmin-main designs while remaining wired to live pricing hooks,
 * integer-paise money arithmetic, and permission-code RBAC gating.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';
import type * as ListingsHooksModule from '../api/listingsHooks';
import type { FairPriceRowView, RetailPriceRowView } from '../api/pricingTypes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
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
  buildThemeForRole: () => ({ colors: { primary: '#E8562A' } }),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
}));

const hooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useFairPriceHistory: vi.fn(),
  useRetailPriceList: vi.fn(),
  usePricingHomeKpis: vi.fn(),
  useCreateFairPrice: vi.fn(),
  useBulkFairPricePreview: vi.fn(),
  useBulkFairPriceUpdate: vi.fn(),
  useCreateRetailPrice: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => hooks);
const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);
// The home's "Pending Listing Reviews" card reads the listing queue (covered by
// ./pricingHome_pendingListings.test.tsx); stubbed so no QueryClient is needed.
vi.mock('../api/listingsHooks', async (importOriginal) => ({
  ...(await importOriginal<typeof ListingsHooksModule>()),
  usePendingListingCount: () => null,
}));

import * as fs from 'node:fs';
import * as path from 'node:path';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

import { PriceHistoryScreen } from '../screens/pricing/history/PriceHistoryScreen';
import { UpdateFairPriceScreen } from '../screens/dashboard/UpdateFairPriceScreen';
import { PricingFlow } from '../screens/pricing/PricingFlow';
import { FairPriceCeilingScreen } from '../screens/pricing/ceiling/FairPriceCeilingScreen';
import { toFairPriceRow, toRetailPriceRow } from '../api/pricingMappers';
import { PRICING_HOME_KPIS_UNAVAILABLE } from '../api/pricingTypes';
import { makeCan } from '../permissions/can';

const SA_CAN = makeCan([
  'pricing.fair_price.view',
  'pricing.fair_price.set',
  'pricing.fair_price.bulk_update',
  'pricing.retail_price.view',
  'pricing.retail_price.set',
  'admin.crop_taxonomy.manage',
]);

const VIEWER_CAN = makeCan(['pricing.fair_price.view', 'pricing.retail_price.view']);

function cursor<T>(items: T[] = []) {
  return {
    items,
    firstPage: undefined,
    loadMore: vi.fn(),
    hasMore: false,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
    isRefreshing: false,
  };
}

function makeFairRows(): FairPriceRowView[] {
  return [
    toFairPriceRow(
      {
        id: 'fp-1',
        cropId: 'crop-tomato',
        cropName: 'Tomato Live',
        categoryId: 'cat-veg',
        categoryName: 'Vegetables',
        imageUrl: 'https://cdn.example/tomato.png',
        grade: 'GRADE_1',
        ceilingPrice: '140.00',
        frequency: 'WEEKLY',
        effectiveFrom: '2026-12-01',
      },
      '2026-12-01',
    ),
    toFairPriceRow(
      {
        id: 'fp-2',
        cropId: 'crop-tomato',
        cropName: 'Tomato Live',
        grade: 'GRADE_2',
        ceilingPrice: '130.00',
        frequency: 'WEEKLY',
        effectiveFrom: '2026-12-01',
      },
      '2026-12-01',
    ),
  ];
}

function makeRetailRows(): RetailPriceRowView[] {
  return [
    toRetailPriceRow({
      id: 'rp-1',
      cropId: 'crop-tomato',
      cropName: 'Tomato Live',
      grade: 'GRADE_1',
      price: '125.00',
      ceilingPrice: '140.00',
      effectiveFrom: '2026-12-01',
    }),
  ];
}

function textOf(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(textOf);
  return (node.children ?? []).flatMap(textOf);
}

const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.toJSON()).join('\n');

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}

async function press(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no pressable with testID ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}

async function typeInto(tree: renderer.ReactTestRenderer, id: string, value: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no input with testID ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onChangeText as (v: string) => void)(value);
  });
}

beforeEach(() => {
  for (const fn of Object.values(hooks)) fn.mockReset();
  produceHooks.useCatalogCategories.mockReset();
  produceHooks.useCatalogCategories.mockReturnValue({
    data: {
      items: [
        { id: 'cat-veg', name: 'Vegetables', slug: 'vegetables', sortOrder: 1, isActive: true, cropCount: 2 },
        { id: 'cat-1', name: 'Specialty', slug: 'specialty', sortOrder: 2, isActive: true, cropCount: 1 },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  produceHooks.useCropMasterList.mockReset();
  produceHooks.useCropMasterList.mockReturnValue({
    data: {
      items: [
        {
          id: 'crop-tomato',
          slug: 'tomato',
          name: 'Tomato Live',
          nameTa: null,
          categoryId: 'cat-veg',
          botanicalName: null,
          defaultUnit: 'KG',
          seasonMonths: null,
          shelfLifeDays: null,
          iconKey: null,
          isActive: true,
          supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  hooks.useFairPriceList.mockReturnValue(cursor(makeFairRows()));
  hooks.useRetailPriceList.mockReturnValue(cursor(makeRetailRows()));
  hooks.useFairPriceHistory.mockReturnValue(cursor([]));
  hooks.usePricingHomeKpis.mockReturnValue({
    kpis: { ...PRICING_HOME_KPIS_UNAVAILABLE, activeFairPrices: 2, retailPriceRecords: 1 },
    fairRows: makeFairRows(),
    isLoading: false,
    error: null,
  });
  const writeMock = () => ({ run: vi.fn(), isPending: false, error: null, finish: vi.fn() });
  hooks.useCreateFairPrice.mockImplementation(writeMock);
  hooks.useCreateRetailPrice.mockImplementation(writeMock);
  hooks.useBulkFairPricePreview.mockReturnValue({
    data: undefined,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  hooks.useBulkFairPriceUpdate.mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 0, items: [] }),
    isPending: false,
    error: null,
    reset: vi.fn(),
    finish: vi.fn(),
  });
});

describe('Super Admin Market & Pricing parity', () => {
  it('FairPriceCeilingScreen renders Super Admin 3-KPI grouped layout for SA and view-only LiveCeilingList for viewers', async () => {
    const saTree = await mount(
      <FairPriceCeilingScreen can={SA_CAN} onUpdatePrice={() => undefined} onBulkUpdate={() => undefined} />,
    );
    expect(byTestId(saTree, 'pricingCeiling.sa.kpi.total')).toHaveLength(1);
    expect(byTestId(saTree, 'pricingCeiling.sa.kpi.active')).toHaveLength(1);
    expect(byTestId(saTree, 'pricingCeiling.sa.kpi.upcoming')).toHaveLength(1);
    expect(byTestId(saTree, 'pricingCeiling.sa.cropCard.crop-tomato')).toHaveLength(1);
    expect(byTestId(saTree, 'pricingCeiling.sa.setCeilingBtn')).toHaveLength(1);

    const viewerTree = await mount(<FairPriceCeilingScreen can={VIEWER_CAN} />);
    expect(byTestId(viewerTree, 'pricingCeiling.sa.kpi.total')).toHaveLength(0);
    expect(byTestId(viewerTree, 'pricingCeiling.sa.setCeilingBtn')).toHaveLength(0);
    expect(byTestId(viewerTree, 'pricingCeiling.card.fp-1')).toHaveLength(1);
  });

  it('PricingFlow routes + Set Fair Price Ceiling to UpdateFairPriceScreen and saves the typed grades via useBulkFairPriceUpdate', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 1, items: [] });
    hooks.useBulkFairPriceUpdate.mockReturnValue({ mutateAsync, isPending: false, error: null, reset: vi.fn(), finish: vi.fn() });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.setCeiling');
    expect(byTestId(tree, 'pricingUpdate.fair.cropPicker')).toHaveLength(1);

    // Pick Tomato Live and fill amount
    await press(tree, 'pricingUpdate.fair.cropPicker');
    const cropOption = tree.root.findAll((n) => typeof n.type === 'string' && n.children?.includes('Tomato Live'))[0];
    const touchableCrop = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => c === cropOption).length > 0,
    ).pop();
    expect(touchableCrop).toBeDefined();
    await act(async () => {
      (touchableCrop!.props.onPress as () => void)();
    });

    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    // Retail is required for each grade given a new ceiling (owner 2026-12-11).
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');
    await press(tree, 'pricingUpdate.fair.save');
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0]![0].items).toEqual([
      expect.objectContaining({ cropId: 'crop-tomato', grade: 'GRADE_1', ceilingPrice: '150.00' }),
    ]);
  });

  it('PricingFlow routes Bulk Update Ceilings through the 3-step server preview wizard to useBulkFairPriceUpdate', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'batch-parity-1', applied: 1, items: [] });
    hooks.useBulkFairPriceUpdate.mockReturnValue({ mutateAsync, isPending: false, error: null, reset: vi.fn() });
    hooks.useBulkFairPricePreview.mockReturnValue({
      data: {
        config: { roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 },
        rows: [
          {
            cropId: 'crop-tomato',
            cropName: 'Tomato Live',
            cropNameTa: null,
            categoryId: 'cat-veg',
            categoryName: 'Vegetables',
            imageUrl: null,
            grade: 'GRADE_1',
            currentCeiling: '140.00',
            basisFairPriceId: 'fp-1',
            proposedCeiling: '147.00',
            changeHundredths: 500,
            status: 'READY',
            warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
          },
        ],
        summary: { total: 1, ready: 1, unchanged: 0, noBasis: 0, conflicts: 0, retailAbove: 0, listingsAbove: 0 },
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.bulkUpdate');
    // Owner 12/11: no preset chips; the typed row price ticks its row.
    await typeInto(tree, 'pricingUpdate.bulk.rowInput.crop-tomato.GRADE_1', '147');
    await press(tree, 'pricingUpdate.bulk.toReview');
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    await press(tree, 'pricingUpdate.bulk.confirmCheck');
    await press(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    expect(dialog).toBeDefined();
    await act(async () => {
      await dialog!.props.onConfirm();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0]![0].items).toEqual([
      expect.objectContaining({
        cropId: 'crop-tomato',
        grade: 'GRADE_1',
        ceilingPrice: '147.00',
        basisFairPriceId: 'fp-1',
        source: 'MANUAL',
      }),
    ]);
  });

  it('BR-08: the Super Admin ceiling card is unchanged by sharing it with the retail list (strip, frequency badge, links)', async () => {
    const onHistory = vi.fn();
    const onUpdatePrice = vi.fn();
    const tree = await mount(<FairPriceCeilingScreen can={SA_CAN} onUpdatePrice={onUpdatePrice} onNavigateToHistory={onHistory} />);
    const [card] = byTestId(tree, 'pricingCeiling.sa.cropCard.crop-tomato');
    expect(card).toBeDefined();
    const strings = (n: ReactTestInstance): string[] => n.children.flatMap((c) => (typeof c === 'string' ? [c] : strings(c)));
    const text = strings(card!).join('|');
    expect(text).toContain('Tomato Live|Vegetables|');
    expect(text).toContain('Grade 1|₹140/kg|Grade 2|₹130/kg|Grade 3|—|Weekly|History|Details');
    // The picture comes from the ceiling row itself.
    expect(card!.findAll((n) => String(n.type) === 'Image' && n.props.source?.uri === 'https://cdn.example/tomato.png')).toHaveLength(1);
    await press(tree, 'pricingCeiling.sa.cropCard.crop-tomato.history');
    expect(onHistory).toHaveBeenCalledWith({ cropId: 'crop-tomato', cropName: 'Tomato Live', grade: 'GRADE_1' });
    await press(tree, 'pricingCeiling.sa.cropCard.crop-tomato');
    expect(onUpdatePrice).toHaveBeenCalledWith(expect.objectContaining({ cropId: 'crop-tomato', grade: 'GRADE_1' }));
    // Without a history handler there is no link row, as before.
    const bare = await mount(<FairPriceCeilingScreen can={SA_CAN} onUpdatePrice={onUpdatePrice} />);
    expect(byTestId(bare, 'pricingCeiling.sa.cropCard.crop-tomato.history')).toHaveLength(0);
    expect(byTestId(bare, 'pricingCeiling.sa.cropCard.crop-tomato.details')).toHaveLength(0);
  });

  it('PricingFlow routes Retail Pricing Edit for Super Admin to full-screen EditRetailPriceScreen and saves via useCreateRetailPrice', async () => {
    const retailRun = vi.fn();
    hooks.useCreateRetailPrice.mockReturnValue({ run: retailRun, isPending: false, error: null, finish: vi.fn() });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.quick.retail');
    // The retail list draws one card per crop (owner 2026-12-11); its Edit opens the crop's form.
    await press(tree, 'pricingRetail.cropCard.crop-tomato.edit');
    // One form per crop (owner 2026-12-11): the row's crop opens with a price box per grade.
    expect(byTestId(tree, 'editRetail.input.GRADE_1')).toHaveLength(1);

    await typeInto(tree, 'editRetail.input.GRADE_1', '132.5');
    await press(tree, 'editRetail.save');
    expect(retailRun).toHaveBeenCalledTimes(1);
    expect(retailRun.mock.calls[0]![0]).toMatchObject({
      cropId: 'crop-tomato',
      grade: 'GRADE_1',
      price: '132.50',
    });
  });

  it('PricingFlow renders all 4 Super Admin Quick Action cards including Listings Queue', async () => {
    const onListings = vi.fn();
    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} onNavigateToListingApproval={onListings} />);
    expect(byTestId(tree, 'pricingHome.quick.fairPrices')).toHaveLength(1);
    expect(byTestId(tree, 'pricingHome.quick.retail')).toHaveLength(1);
    expect(byTestId(tree, 'pricingHome.quick.listings')).toHaveLength(1);
    expect(byTestId(tree, 'pricingHome.quick.history')).toHaveLength(1);
    await press(tree, 'pricingHome.quick.listings');
    expect(onListings).toHaveBeenCalledTimes(1);
  });

  it('PricingFlow routes Price History Quick Action to interactive crop picker', async () => {
    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.quick.history');
    expect(byTestId(tree, 'pricingHistory.pickCrop.crop-tomato').length).toBeGreaterThan(0);
    expect(allText(tree)).toContain('Tomato Live');
  });

  it('UpdateFairPriceScreen merges active crops from Crop Data even before any fair ceiling is set', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 1, items: [] });
    hooks.useBulkFairPriceUpdate.mockReturnValue({ mutateAsync, isPending: false, error: null, reset: vi.fn(), finish: vi.fn() });
    produceHooks.useCropMasterList.mockReturnValue({
      data: {
        items: [
          {
            id: 'crop-new-leek',
            slug: 'nilgiris-leek',
            name: 'Nilgiris Leek',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
          },
          {
            id: 'crop-inactive',
            slug: 'archived-turnip',
            name: 'Archived Turnip',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: false,
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.setCeiling');
    await press(tree, 'pricingUpdate.fair.cropPicker');

    const modalText = allText(tree);
    expect(modalText).toContain('Nilgiris Leek');
    expect(modalText).not.toContain('Archived Turnip');

    const leekOption = tree.root.findAll((n) => typeof n.type === 'string' && n.children?.includes('Nilgiris Leek'))[0];
    const touchable = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => c === leekOption).length > 0)
      .pop();
    expect(touchable).toBeDefined();
    await act(async () => {
      (touchable!.props.onPress as () => void)();
    });

    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '95');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '90');
    await press(tree, 'pricingUpdate.fair.save');
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [expect.objectContaining({ cropId: 'crop-new-leek', ceilingPrice: '95.00' })],
      }),
    );
  });

  it('BulkPriceUpdateScreen surfaces active crops from Crop Data in filter and server preview rows', async () => {
    produceHooks.useCropMasterList.mockReturnValue({
      data: {
        items: [
          {
            id: 'crop-new-leek',
            slug: 'nilgiris-leek',
            name: 'Nilgiris Leek',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
          },
          {
            id: 'crop-inactive',
            slug: 'archived-turnip',
            name: 'Archived Turnip',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: false,
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    hooks.useBulkFairPricePreview.mockReturnValue({
      data: {
        config: { roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 },
        rows: [
          {
            cropId: 'crop-tomato',
            cropName: 'Tomato Live',
            cropNameTa: null,
            categoryId: 'cat-veg',
            categoryName: 'Vegetables',
            imageUrl: null,
            grade: 'GRADE_1',
            currentCeiling: '140.00',
            basisFairPriceId: 'fp-1',
            proposedCeiling: '147.00',
            changeHundredths: 500,
            status: 'READY',
            warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
          },
          {
            cropId: 'crop-new-leek',
            cropName: 'Nilgiris Leek',
            cropNameTa: null,
            categoryId: 'cat-1',
            categoryName: 'Specialty',
            imageUrl: null,
            grade: 'GRADE_1',
            currentCeiling: null,
            basisFairPriceId: null,
            proposedCeiling: null,
            changeHundredths: null,
            status: 'NO_BASIS',
            warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
          },
        ],
        summary: { total: 2, ready: 1, unchanged: 0, noBasis: 1, conflicts: 0, retailAbove: 0, listingsAbove: 0 },
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.bulkUpdate');

    const screenText = allText(tree);
    expect(screenText).toContain('Nilgiris Leek');
    expect(screenText).not.toContain('Archived Turnip');

    await press(tree, 'pricingUpdate.bulk.cropFilter');
    expect(byTestId(tree, 'pricingUpdate.bulk.cropOption.crop-new-leek')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.bulk.cropOption.crop-inactive')).toHaveLength(0);
    await press(tree, 'pricingUpdate.bulk.cropOption.crop-new-leek');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    expect(hooks.useBulkFairPricePreview).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ filter: { cropIds: ['crop-new-leek'] } }),
      expect.objectContaining({ enabled: true }),
    );
  });

  it('UpdateFairPriceScreen saves both Fair Price Ceiling and Retail Price when retail input is entered and enforces BR-09', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 1, items: [] });
    hooks.useBulkFairPriceUpdate.mockReturnValue({ mutateAsync, isPending: false, error: null, reset: vi.fn(), finish: vi.fn() });
    const retailRun = vi.fn((_body, onSuccess?: () => void) => {
      if (onSuccess) onSuccess();
    });
    hooks.useCreateRetailPrice.mockReturnValue({ run: retailRun, isPending: false, error: null, finish: vi.fn() });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.setCeiling');
    await press(tree, 'pricingUpdate.fair.cropPicker');
    const cropOption = tree.root.findAll((n) => typeof n.type === 'string' && n.children?.includes('Tomato Live'))[0];
    const touchableCrop = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.findAll((c) => c === cropOption).length > 0)
      .pop();
    await act(async () => {
      (touchableCrop!.props.onPress as () => void)();
    });

    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '165');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.fair.save')[0]!.props.disabled).toBe(true);

    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '135');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);
    await press(tree, 'pricingUpdate.fair.save');

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0]![0].items).toEqual([
      expect.objectContaining({ cropId: 'crop-tomato', ceilingPrice: '150.00' }),
    ]);
    expect(retailRun).toHaveBeenCalledTimes(1);
    expect(retailRun.mock.calls[0]![0]).toMatchObject({ cropId: 'crop-tomato', grade: 'GRADE_1', price: '135.00' });
  });

  it('PricingFlow routes + Set Retail Price to EditRetailPriceScreen create mode and saves via useCreateRetailPrice', async () => {
    const retailRun = vi.fn();
    hooks.useCreateRetailPrice.mockReturnValue({ run: retailRun, isPending: false, error: null, finish: vi.fn() });
    produceHooks.useCropMasterList.mockReturnValue({
      data: {
        items: [
          {
            id: 'crop-tomato',
            slug: 'tomato',
            name: 'Tomato Live',
            nameTa: null,
            categoryId: 'cat-veg',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
            supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3'],
          },
          {
            id: 'crop-new-leek',
            slug: 'nilgiris-leek',
            name: 'Nilgiris Leek',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
            supportedGrades: ['GRADE_1', 'GRADE_2'],
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.quick.retail');
    await press(tree, 'pricingRetail.create');
    expect(byTestId(tree, 'editRetail.cropPicker')).toHaveLength(1);
    // No grade dropdown any more: every grade gets its own row once a crop is chosen.
    expect(byTestId(tree, 'editRetail.gradePicker')).toHaveLength(0);

    // Picking a crop without ceiling warns and disables submit
    await press(tree, 'editRetail.cropPicker');
    await press(tree, 'editRetail.cropOption.crop-new-leek');
    expect(byTestId(tree, 'editRetail.noCeilingWarning')).toHaveLength(1);
    expect(byTestId(tree, 'editRetail.save')[0]!.props.disabled).toBe(true);

    // Picking a crop+grade with an active ceiling succeeds
    await press(tree, 'editRetail.cropPicker');
    await press(tree, 'editRetail.cropOption.crop-tomato');
    expect(byTestId(tree, 'editRetail.noCeilingWarning')).toHaveLength(0);
    await typeInto(tree, 'editRetail.input.GRADE_1', '130');
    await press(tree, 'editRetail.save');
    expect(retailRun).toHaveBeenCalledWith(
      expect.objectContaining({
        cropId: 'crop-tomato',
        grade: 'GRADE_1',
        price: '130.00',
      }),
      expect.any(Function),
    );
  });

  it('BulkPriceUpdateScreen applies typed per-row prices (MANUAL) including unpriced Crop Data crops; an untyped row stays unselectable', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'batch-parity-2', applied: 2, items: [] });
    hooks.useBulkFairPriceUpdate.mockReturnValue({ mutateAsync, isPending: false, error: null, reset: vi.fn() });
    hooks.useBulkFairPricePreview.mockImplementation((_wh, req) => {
      const ovMap = new Map<string, string>(
        ((req?.overrides ?? []) as Array<{ cropId: string; grade: string; ceilingPrice: string }>).map((o) => [
          `${o.cropId}:${o.grade}`,
          o.ceilingPrice,
        ]),
      );
      const ov1 = ovMap.get('crop-tomato:GRADE_1');
      const ovNew = ovMap.get('crop-new-leek:GRADE_2');
      return {
        data: {
          config: { roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 },
          rows: [
            {
              cropId: 'crop-tomato',
              cropName: 'Tomato Live',
              cropNameTa: null,
              categoryId: 'cat-veg',
              categoryName: 'Vegetables',
              imageUrl: null,
              grade: 'GRADE_1',
              currentCeiling: '140.00',
              basisFairPriceId: 'fp-1',
              proposedCeiling: ov1 ?? null,
              changeHundredths: ov1 ? 1607 : null,
              source: ov1 ? 'MANUAL' : null,
              status: ov1 ? 'READY' : 'NOT_CHANGED_IN_MANUAL',
              warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
            },
            {
              cropId: 'crop-tomato',
              cropName: 'Tomato Live',
              cropNameTa: null,
              categoryId: 'cat-veg',
              categoryName: 'Vegetables',
              imageUrl: null,
              grade: 'GRADE_2',
              currentCeiling: '130.00',
              basisFairPriceId: 'fp-2',
              proposedCeiling: null,
              changeHundredths: null,
              source: null,
              status: 'NOT_CHANGED_IN_MANUAL',
              warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
            },
            {
              cropId: 'crop-new-leek',
              cropName: 'Nilgiris Leek',
              cropNameTa: null,
              categoryId: 'cat-1',
              categoryName: 'Specialty',
              imageUrl: null,
              grade: 'GRADE_2',
              currentCeiling: null,
              basisFairPriceId: null,
              proposedCeiling: ovNew ?? null,
              changeHundredths: null,
              source: ovNew ? 'MANUAL' : null,
              status: ovNew ? 'READY' : 'NO_BASIS',
              warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
            },
          ],
          summary: { total: 3, ready: ovMap.size, unchanged: 0, noBasis: 0, conflicts: 0, retailAbove: 0, listingsAbove: 0 },
        },
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      };
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.bulkUpdate');

    // Owner 12/11: no percent box. Typing a row price ticks that row; no checkbox taps needed.
    await typeInto(tree, 'pricingUpdate.bulk.rowInput.crop-tomato.GRADE_1', '162.5');
    await typeInto(tree, 'pricingUpdate.bulk.rowInput.crop-new-leek.GRADE_2', '95');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    // The untyped Tomato Grade 2 row has nothing proposed and cannot be ticked.
    const [untypedCheck] = byTestId(tree, 'pricingUpdate.bulk.row.crop-tomato.GRADE_2');
    expect(untypedCheck!.props.disabled).toBe(true);

    await press(tree, 'pricingUpdate.bulk.toReview');
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    await press(tree, 'pricingUpdate.bulk.confirmCheck');
    await press(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0]![0].items).toEqual([
      expect.objectContaining({ cropId: 'crop-tomato', grade: 'GRADE_1', ceilingPrice: '162.50', source: 'MANUAL' }),
      expect.objectContaining({ cropId: 'crop-new-leek', grade: 'GRADE_2', ceilingPrice: '95.00', source: 'MANUAL' }),
    ]);
  });

  it('M4 & M5: SA card shows category & thumb, UpdateFairPriceScreen filters by category/supportedGrades + targeted lookup, and PriceHistory shows notes & categories', async () => {
    produceHooks.useCropMasterList.mockReturnValue({
      data: {
        items: [
          {
            id: 'crop-tomato',
            slug: 'tomato',
            name: 'Tomato Live',
            nameTa: null,
            categoryId: 'cat-veg',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
            supportedGrades: ['GRADE_1', 'GRADE_2'],
          },
          {
            id: 'crop-leek',
            slug: 'leek',
            name: 'Mountain Leek',
            nameTa: null,
            categoryId: 'cat-1',
            botanicalName: null,
            defaultUnit: 'KG',
            seasonMonths: null,
            shelfLifeDays: null,
            iconKey: null,
            isActive: true,
            supportedGrades: ['GRADE_1'],
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    // SA ceiling card displays category + crop dropdown merges Mountain Leek from Crop Master
    const saTree = await mount(<FairPriceCeilingScreen can={SA_CAN} onUpdatePrice={() => undefined} />);
    const catTexts = byTestId(saTree, 'pricingCeiling.sa.cropCard.crop-tomato.category').map((n) => n.children.join(''));
    expect(catTexts.join('')).toContain('Vegetables');
    await press(saTree, 'pricingCeiling.sa.filter.crop');
    expect(allText(saTree)).toContain('Mountain Leek');

    // UpdateFairPriceScreen filters crops by category chip, omits REJECT + GRADE_3 for crop-leek, and queries the whole crop { cropId }
    const flow = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(flow, 'pricingHome.sa.setCeiling');
    await press(flow, 'pricingUpdate.fair.cropPicker');
    await press(flow, 'pricingUpdate.fair.categoryChip.cat-1');
    expect(byTestId(flow, 'pricingUpdate.fair.cropOption.crop-leek')).toHaveLength(1);
    expect(byTestId(flow, 'pricingUpdate.fair.cropOption.crop-tomato')).toHaveLength(0);
    await press(flow, 'pricingUpdate.fair.cropOption.crop-leek');
    expect(hooks.useFairPriceList).toHaveBeenCalledWith(
      undefined,
      { cropId: 'crop-leek' },
      expect.objectContaining({ enabled: true }),
    );
    expect(byTestId(flow, 'pricingUpdate.fair.gradeRow.GRADE_1')).toHaveLength(1);
    expect(byTestId(flow, 'pricingUpdate.fair.gradeRow.GRADE_3')).toHaveLength(0);
    expect(byTestId(flow, 'pricingUpdate.fair.gradeRow.REJECT')).toHaveLength(0);

    // PriceHistoryScreen renders category chips + notes on history cards
    hooks.useFairPriceHistory.mockReturnValue(
      cursor([
        {
          id: 'h-bulk',
          cropId: 'crop-tomato',
          cropName: 'Tomato Live',
          grade: 'GRADE_1',
          priceType: 'FAIR',
          previousCeiling: '140.00',
          newCeiling: '147.00',
          effectiveFrom: '2026-12-10',
          effectiveTo: null,
          windowStatus: 'current',
          notes: 'Seasonal adjustment batch',
        },
      ]),
    );
    const histTree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(histTree, 'pricingHome.quick.history');
    expect(byTestId(histTree, 'pricingHistory.categoryChip.cat-1')).toHaveLength(1);
    await press(histTree, 'pricingHistory.categoryChip.cat-1');
    expect(byTestId(histTree, 'pricingHistory.pickCrop.crop-leek')).toHaveLength(1);
    expect(byTestId(histTree, 'pricingHistory.pickCrop.crop-tomato')).toHaveLength(0);
    await press(histTree, 'pricingHistory.categoryChip.ALL');
    await press(histTree, 'pricingHistory.pickCrop.crop-tomato');
    expect(allText(histTree)).toContain('Seasonal adjustment batch');
  });

  it('F9: VIEWER_CAN (without admin.crop_taxonomy.manage) makes zero useCropMasterList fetches in PriceHistoryScreen & UpdateFairPriceScreen, and no hardcoded maxHeight: 40 remains', async () => {
    produceHooks.useCropMasterList.mockClear();
    await mount(<PriceHistoryScreen onBack={() => undefined} can={VIEWER_CAN} />);
    await mount(<UpdateFairPriceScreen onBack={() => undefined} can={VIEWER_CAN} />);

    for (const call of produceHooks.useCropMasterList.mock.calls) {
      expect(call[0]).toEqual({ enabled: false });
    }

    const updateFairSrc = fs.readFileSync(path.resolve(__dirname, '../screens/dashboard/UpdateFairPriceScreen.tsx'), 'utf8');
    const editRetailSrc = fs.readFileSync(path.resolve(__dirname, '../screens/pricing/overview/EditRetailPriceScreen.tsx'), 'utf8');
    expect(updateFairSrc).not.toMatch(/maxHeight:\s*40\b/);
    expect(editRetailSrc).not.toMatch(/maxHeight:\s*40\b/);
  });
});
