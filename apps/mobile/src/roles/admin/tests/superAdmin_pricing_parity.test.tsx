/**
 * Super Admin Market & Pricing parity tests: verifies the restored
 * origin/Superadmin-main designs while remaining wired to live pricing hooks,
 * integer-paise money arithmetic, and permission-code RBAC gating.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';
import type { FairPriceRowView, RetailPriceRowView } from '../api/pricingTypes';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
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
  useBulkFairPriceUpdate: vi.fn(),
  useCreateRetailPrice: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => hooks);
const produceHooks = vi.hoisted(() => ({
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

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
  produceHooks.useCropMasterList.mockReset();
  produceHooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, error: null, refetch: vi.fn() });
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
  hooks.useBulkFairPriceUpdate.mockImplementation(writeMock);
  hooks.useCreateRetailPrice.mockImplementation(writeMock);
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

  it('PricingFlow routes + Set Fair Price Ceiling to UpdateFairPriceScreen and saves via useCreateFairPrice', async () => {
    const createRun = vi.fn();
    hooks.useCreateFairPrice.mockReturnValue({ run: createRun, isPending: false, error: null, finish: vi.fn() });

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

    await typeInto(tree, 'pricingUpdate.fair.amountInput', '150');
    await press(tree, 'pricingUpdate.fair.save');
    expect(createRun).toHaveBeenCalledTimes(1);
    expect(createRun.mock.calls[0]![0]).toMatchObject({
      cropId: 'crop-tomato',
      grade: 'GRADE_1',
      ceilingPrice: '150.00',
    });
  });

  it('PricingFlow routes Bulk Update Ceilings through the 3-step wizard to useBulkFairPriceUpdate', async () => {
    const bulkRun = vi.fn();
    hooks.useBulkFairPriceUpdate.mockReturnValue({ run: bulkRun, isPending: false, error: null, finish: vi.fn() });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.bulkUpdate');
    await press(tree, 'pricingUpdate.bulk.row.fp-1');
    await press(tree, 'pricingUpdate.bulk.toReview');
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    await press(tree, 'pricingUpdate.bulk.apply');
    expect(bulkRun).toHaveBeenCalledTimes(1);
    expect(bulkRun.mock.calls[0]![0]).toEqual([
      expect.objectContaining({
        cropId: 'crop-tomato',
        grade: 'GRADE_1',
        ceilingPrice: '147.00',
      }),
    ]);
  });

  it('PricingFlow routes Retail Pricing Edit for Super Admin to full-screen EditRetailPriceScreen and saves via useCreateRetailPrice', async () => {
    const retailRun = vi.fn();
    hooks.useCreateRetailPrice.mockReturnValue({ run: retailRun, isPending: false, error: null, finish: vi.fn() });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.quick.retail');
    await press(tree, 'pricingRetail.edit.rp-1');
    expect(byTestId(tree, 'editRetail.input')).toHaveLength(1);

    await typeInto(tree, 'editRetail.input', '132.5');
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
    const createRun = vi.fn();
    hooks.useCreateFairPrice.mockReturnValue({ run: createRun, isPending: false, error: null, finish: vi.fn() });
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

    await typeInto(tree, 'pricingUpdate.fair.amountInput', '95');
    await press(tree, 'pricingUpdate.fair.save');
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        cropId: 'crop-new-leek',
        ceilingPrice: '95.00',
      }),
      expect.any(Function),
    );
  });

  it('BulkPriceUpdateScreen surfaces active crops from Crop Data in filter and missing-ceiling rows', async () => {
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
    await press(tree, 'pricingHome.sa.bulkUpdate');

    expect(byTestId(tree, 'pricingUpdate.bulk.row.fp-1')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.bulk.cropMissing.crop-new-leek')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.bulk.cropMissing.crop-inactive')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.bulk.missingCeilingNote')).toHaveLength(1);
    const screenText = allText(tree);
    expect(screenText).toContain('Nilgiris Leek');
    expect(screenText).not.toContain('Archived Turnip');

    await press(tree, 'pricingUpdate.bulk.cropFilter');
    expect(byTestId(tree, 'pricingUpdate.bulk.cropOption.crop-new-leek')).toHaveLength(1);
    await press(tree, 'pricingUpdate.bulk.cropOption.crop-new-leek');
    expect(byTestId(tree, 'pricingUpdate.bulk.row.fp-1')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.bulk.cropMissing.crop-new-leek')).toHaveLength(1);
  });

  it('UpdateFairPriceScreen saves both Fair Price Ceiling and Retail Price when retail input is entered and enforces BR-09', async () => {
    const createRun = vi.fn((_body, onSuccess?: () => void) => {
      if (onSuccess) onSuccess();
    });
    const retailRun = vi.fn((_body, onSuccess?: () => void) => {
      if (onSuccess) onSuccess();
    });
    hooks.useCreateFairPrice.mockReturnValue({ run: createRun, isPending: false, error: null, finish: vi.fn() });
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

    await typeInto(tree, 'pricingUpdate.fair.amountInput', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput', '165');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.fair.save')[0]!.props.disabled).toBe(true);

    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput', '135');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError')).toHaveLength(0);
    await press(tree, 'pricingUpdate.fair.save');

    expect(createRun).toHaveBeenCalledTimes(1);
    expect(createRun.mock.calls[0]![0]).toMatchObject({ cropId: 'crop-tomato', ceilingPrice: '150.00' });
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
    expect(byTestId(tree, 'editRetail.gradePicker')).toHaveLength(1);

    // Picking a crop without ceiling warns and disables submit
    await press(tree, 'editRetail.cropPicker');
    await press(tree, 'editRetail.cropOption.crop-new-leek');
    expect(byTestId(tree, 'editRetail.noCeilingWarning')).toHaveLength(1);
    expect(byTestId(tree, 'editRetail.save')[0]!.props.disabled).toBe(true);

    // Picking a crop+grade with an active ceiling succeeds
    await press(tree, 'editRetail.cropPicker');
    await press(tree, 'editRetail.cropOption.crop-tomato');
    expect(byTestId(tree, 'editRetail.noCeilingWarning')).toHaveLength(0);
    await typeInto(tree, 'editRetail.input', '130');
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

  it('BulkPriceUpdateScreen allows direct percentage input and different per-row custom ceiling numbers including Crop Data crops', async () => {
    const bulkRun = vi.fn();
    hooks.useBulkFairPriceUpdate.mockReturnValue({ run: bulkRun, isPending: false, error: null, finish: vi.fn() });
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
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const tree = await mount(<PricingFlow can={SA_CAN} onBack={() => undefined} />);
    await press(tree, 'pricingHome.sa.bulkUpdate');

    // Percentage direct input updates non-overridden rows (+10% on fp-2 130.00 -> 143.00)
    await typeInto(tree, 'pricingUpdate.bulk.percentInput', '10');
    await press(tree, 'pricingUpdate.bulk.row.fp-2');

    // Individual custom overrides on fp-1 (different number) and unpriced Crop Data crop-new-leek
    await typeInto(tree, 'pricingUpdate.bulk.rowInput.fp-1', '162.5');
    await press(tree, 'pricingUpdate.bulk.unpricedGrade.crop-new-leek');
    await typeInto(tree, 'pricingUpdate.bulk.unpricedInput.crop-new-leek', '95');

    await press(tree, 'pricingUpdate.bulk.toReview');
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    await press(tree, 'pricingUpdate.bulk.apply');

    expect(bulkRun).toHaveBeenCalledTimes(1);
    expect(bulkRun.mock.calls[0]![0]).toEqual([
      expect.objectContaining({ cropId: 'crop-tomato', grade: 'GRADE_1', ceilingPrice: '162.50' }),
      expect.objectContaining({ cropId: 'crop-tomato', grade: 'GRADE_2', ceilingPrice: '143.00' }),
      expect.objectContaining({ cropId: 'crop-new-leek', grade: 'GRADE_2', ceilingPrice: '95.00' }),
    ]);
  });
});
