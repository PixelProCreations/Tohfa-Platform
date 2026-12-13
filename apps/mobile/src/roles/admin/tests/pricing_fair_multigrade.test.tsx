/**
 * Set Fair Price Ceilings, one crop at a time (owner complaint 2026-12-11:
 * "for each grade I should refill the form"). The crop, date, frequency and
 * note are chosen once; every grade the crop sells gets its own row with its
 * current ceiling and a price box; one Save applies every typed grade through
 * the atomic bulk apply (POST /fair-prices/bulk), so a crop is never left
 * half-saved. Untouched grades are not sent.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRendererJSON } from 'react-test-renderer';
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
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
// buildThemeForRole workaround, as pricingCategories_screen.test.tsx: the admin theme is read
// at import time, so the shared-UI mock must hand back an object.
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  Icon: 'Icon',
  buildThemeForRole: () => ({}),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
}));

const hooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useRetailPriceList: vi.fn(),
  useCreateFairPrice: vi.fn(),
  useCreateRetailPrice: vi.fn(),
  useBulkFairPriceUpdate: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => hooks);
const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

import { ApiError } from '../../../shell/api/client';
import { formatPrice, toFairPriceRow, toRetailPriceRow, todayInIndia } from '../api/pricingMappers';
import { parseMoney } from '@tohfa/shared-types';
import { en } from '../i18n';
import { makeCan } from '../permissions/can';
import { UpdateFairPriceScreen } from '../screens/dashboard/UpdateFairPriceScreen';

const SA_CAN = makeCan([
  'pricing.fair_price.view',
  'pricing.fair_price.set',
  'pricing.fair_price.bulk_update',
  'pricing.retail_price.view',
  'pricing.retail_price.set',
  'admin.crop_taxonomy.manage',
]);
const SA_NO_RETAIL_CAN = makeCan([
  'pricing.fair_price.view',
  'pricing.fair_price.set',
  'pricing.fair_price.bulk_update',
  'admin.crop_taxonomy.manage',
]);
const VIEW_ONLY_CAN = makeCan(['pricing.fair_price.view', 'admin.crop_taxonomy.manage']);

const CROP = 'crop-tomato';
const rupees = (m: string) => formatPrice(parseMoney(m))!;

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

function fairRows(): FairPriceRowView[] {
  return [
    toFairPriceRow(
      { id: 'fp-1', cropId: CROP, cropName: 'Tomato Live', grade: 'GRADE_1', ceilingPrice: '140.00', frequency: 'DAILY', effectiveFrom: '2026-12-01' },
      '2026-12-01',
    ),
    toFairPriceRow(
      { id: 'fp-2', cropId: CROP, cropName: 'Tomato Live', grade: 'GRADE_2', ceilingPrice: '130.00', frequency: 'DAILY', effectiveFrom: '2026-12-01' },
      '2026-12-01',
    ),
  ];
}

function retailRows(): RetailPriceRowView[] {
  return [
    toRetailPriceRow({ id: 'rp-1', cropId: CROP, cropName: 'Tomato Live', grade: 'GRADE_1', price: '125.00', ceilingPrice: '140.00', effectiveFrom: '2026-12-01' }),
  ];
}

function textOf(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(textOf);
  return (node.children ?? []).flatMap(textOf);
}

function nodeText(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : nodeText(c))).join('');
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}

const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.toJSON()).join('\n');

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}

async function press(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no pressable with testID ${id}`).toBeDefined();
  await act(async () => {
    await (node!.props.onPress as () => unknown)();
  });
}

async function typeInto(tree: renderer.ReactTestRenderer, id: string, value: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no input with testID ${id}`).toBeDefined();
  await act(async () => {
    (node!.props.onChangeText as (v: string) => void)(value);
  });
}

async function openWithTomato(can = SA_CAN, onSaved?: () => void): Promise<renderer.ReactTestRenderer> {
  const tree = await mount(
    <UpdateFairPriceScreen onBack={() => undefined} can={can} {...(onSaved ? { onSaved } : {})} />,
  );
  await press(tree, 'pricingUpdate.fair.cropPicker');
  await press(tree, `pricingUpdate.fair.cropOption.${CROP}`);
  return tree;
}

const saveDisabled = (tree: renderer.ReactTestRenderer) =>
  byTestId(tree, 'pricingUpdate.fair.save')[0]!.props.disabled as boolean;

let mutateAsync: ReturnType<typeof vi.fn>;
let createRun: ReturnType<typeof vi.fn>;
let retailRun: ReturnType<typeof vi.fn>;

beforeEach(() => {
  for (const fn of Object.values(hooks)) fn.mockReset();
  produceHooks.useCatalogCategories.mockReset();
  produceHooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, error: null, refetch: vi.fn() });
  produceHooks.useCropMasterList.mockReset();
  produceHooks.useCropMasterList.mockReturnValue({
    data: {
      items: [
        {
          id: CROP,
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
  hooks.useFairPriceList.mockReturnValue(cursor(fairRows()));
  hooks.useRetailPriceList.mockReturnValue(cursor(retailRows()));
  createRun = vi.fn();
  hooks.useCreateFairPrice.mockReturnValue({ run: createRun, isPending: false, error: null, finish: vi.fn() });
  retailRun = vi.fn((_body: unknown, onDone?: (r: unknown) => void) => {
    if (onDone) onDone({});
  });
  hooks.useCreateRetailPrice.mockReturnValue({ run: retailRun, isPending: false, error: null, finish: vi.fn() });
  mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 0, items: [], affectedRetailPrices: [] });
  hooks.useBulkFairPriceUpdate.mockReturnValue({
    run: vi.fn(),
    mutateAsync,
    isPending: false,
    error: null,
    finish: vi.fn(),
    reset: vi.fn(),
  });
});

describe('Set Fair Price Ceilings: every grade of one crop in one form', () => {
  it('BR-281: shows one row per grade the crop sells, each with its current ceiling or the dash, and no grade dropdown', async () => {
    const tree = await openWithTomato();

    for (const g of ['GRADE_1', 'GRADE_2', 'GRADE_3']) {
      expect(byTestId(tree, `pricingUpdate.fair.gradeRow.${g}`), g).toHaveLength(1);
      expect(byTestId(tree, `pricingUpdate.fair.amountInput.${g}`), g).toHaveLength(1);
    }
    expect(byTestId(tree, 'pricingUpdate.fair.gradeRow.REJECT')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.gradePicker')).toHaveLength(0);

    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.gradeCurrent.GRADE_1')[0]!)).toBe(rupees('140.00'));
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.gradeCurrent.GRADE_2')[0]!)).toBe(rupees('130.00'));
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.gradeCurrent.GRADE_3')[0]!)).toBe(en['pricingUpdate.noValue']);

    // The whole crop's ceilings in one read, not one read per grade.
    expect(hooks.useFairPriceList).toHaveBeenLastCalledWith(undefined, { cropId: CROP }, expect.objectContaining({ enabled: true }));

    // The price box keeps the bulk screen's Proposed look: muted outline, touch-target height, centred.
    const box = byTestId(tree, 'pricingUpdate.fair.amountInput.GRADE_1')[0]!;
    expect(box.props.textAlign ?? (box.props.style as { textAlign?: string }).textAlign).toBe('center');
  });

  it('BR-281: one submit with typed prices for two grades sends both in one bulk apply and nothing for the untouched grade', async () => {
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_2', '120.5');
    // Retail is required for each grade given a new ceiling (owner 2026-12-11).
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_2', '110');
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'pricingUpdate.fair.save');

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const payload = mutateAsync.mock.calls[0]![0] as { mode: string; items: Array<Record<string, unknown>> };
    expect(payload.mode).toBe('MANUAL');
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0]).toMatchObject({
      cropId: CROP,
      grade: 'GRADE_1',
      ceilingPrice: '150.00',
      effectiveFrom: todayInIndia(),
      frequency: 'DAILY',
      source: 'MANUAL',
    });
    expect(payload.items[1]).toMatchObject({ cropId: CROP, grade: 'GRADE_2', ceilingPrice: '120.50', source: 'MANUAL' });
    expect(payload.items.some((i) => i['grade'] === 'GRADE_3')).toBe(false);
    // The one-grade endpoint is no longer used, so a crop can never be half-saved.
    expect(createRun).not.toHaveBeenCalled();
  });

  it('BR-281j: a grade the server refuses shows the reason on its own row, keeps what was typed, and nothing is reported saved', async () => {
    mutateAsync.mockRejectedValueOnce(
      new ApiError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'CONFLICT',
        errors: { 'body.items.1.effectiveFrom': ['A fair price ceiling already starts on that day.'] },
        meta: {
          reason: 'SAME_DATE_EXISTS',
          errors: [
            { index: 1, field: 'effectiveFrom', reason: 'SAME_DATE_EXISTS', message: 'x', cropId: CROP, grade: 'GRADE_2' },
          ],
        },
      }),
    );
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_2', '120');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_2', '110');
    await press(tree, 'pricingUpdate.fair.save');

    const g2 = byTestId(tree, 'pricingUpdate.fair.rowError.GRADE_2');
    expect(g2).toHaveLength(1);
    expect(nodeText(g2[0]!)).toBe(en['pricingUpdate.bulk.statusSameDate']);
    expect(byTestId(tree, 'pricingUpdate.fair.rowError.GRADE_1')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.saved')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.amountInput.GRADE_1')[0]!.props.value).toBe('150');
    expect(byTestId(tree, 'pricingUpdate.fair.amountInput.GRADE_2')[0]!.props.value).toBe('120');

    // Editing the refused grade clears its row error.
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_2', '121');
    expect(byTestId(tree, 'pricingUpdate.fair.rowError.GRADE_2')).toHaveLength(0);
  });

  it('BR-08: Save stays disabled with nothing typed, with an invalid amount (flagged on its row), and without the write permission', async () => {
    const tree = await openWithTomato();
    expect(saveDisabled(tree)).toBe(true);

    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '52.555');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.rowError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.rowPriceInvalid']);
    expect(saveDisabled(tree)).toBe(true);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '0');
    expect(saveDisabled(tree)).toBe(true);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '52.5');
    expect(byTestId(tree, 'pricingUpdate.fair.rowError.GRADE_1')).toHaveLength(0);
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '50');
    expect(saveDisabled(tree)).toBe(false);

    const viewer = await openWithTomato(VIEW_ONLY_CAN);
    await typeInto(viewer, 'pricingUpdate.fair.amountInput.GRADE_1', '52.5');
    expect(saveDisabled(viewer)).toBe(true);
    expect(allText(viewer)).toContain(en['pricingUpdate.fair.notPermitted']);
    await press(viewer, 'pricingUpdate.fair.save');
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('BR-08: after a save the crop stays chosen with the saved prices on their rows; Set another crop starts fresh and Done leaves', async () => {
    mutateAsync.mockResolvedValueOnce({
      batchId: 'b-2',
      applied: 2,
      items: [
        { id: 'n-1', cropId: CROP, grade: 'GRADE_1', ceilingPrice: '150.00', effectiveFrom: todayInIndia() },
        { id: 'n-2', cropId: CROP, grade: 'GRADE_2', ceilingPrice: '120.00', effectiveFrom: todayInIndia() },
      ],
      affectedRetailPrices: [],
    });
    const onSaved = vi.fn();
    const tree = await openWithTomato(SA_NO_RETAIL_CAN, onSaved);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_2', '120');
    await press(tree, 'pricingUpdate.fair.save');

    expect(byTestId(tree, 'pricingUpdate.fair.saved')).toHaveLength(1);
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.saved')[0]!)).toBe(
      en['pricingUpdate.bulk.applied'].replace('{{count}}', '2'),
    );
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.cropPicker')[0]!)).toContain('Tomato Live');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.savedPrice.GRADE_1')[0]!)).toContain(rupees('150.00'));
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.savedPrice.GRADE_2')[0]!)).toContain(rupees('120.00'));
    expect(byTestId(tree, 'pricingUpdate.fair.savedPrice.GRADE_3')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.amountInput.GRADE_1')[0]!.props.value).toBe('');
    // The screen does not jump away on its own: the result stays until the admin chooses.
    expect(onSaved).not.toHaveBeenCalled();

    expect(byTestId(tree, 'pricingUpdate.fair.setAnother')).toHaveLength(1);
    await press(tree, 'pricingUpdate.fair.setAnother');
    expect(byTestId(tree, 'pricingUpdate.fair.saved')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.gradeRow.GRADE_1')).toHaveLength(0);
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.cropPicker')[0]!)).toContain(en['pricingUpdate.fair.selectCrop']);

    // Done (after a save) hands back to the host.
    await press(tree, `pricingUpdate.fair.cropOption.${CROP}`);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    mutateAsync.mockResolvedValueOnce({
      batchId: 'b-3',
      applied: 1,
      items: [{ id: 'n-3', cropId: CROP, grade: 'GRADE_1', ceilingPrice: '150.00', effectiveFrom: todayInIndia() }],
      affectedRetailPrices: [],
    });
    await press(tree, 'pricingUpdate.fair.save');
    await press(tree, 'pricingUpdate.fair.done');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('BR-09: a retail price above its grade\'s new ceiling blocks Save on that row; a valid one is posted after the ceilings, for that grade only', async () => {
    mutateAsync.mockResolvedValueOnce({
      batchId: 'b-4',
      applied: 1,
      items: [{ id: 'n-4', cropId: CROP, grade: 'GRADE_1', ceilingPrice: '150.00', effectiveFrom: todayInIndia() }],
      affectedRetailPrices: [],
    });
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '165');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.retailAboveCeiling']);
    expect(saveDisabled(tree)).toBe(true);

    // A retail price with no new ceiling on its row is not sent on its own.
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '135');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_3', '90');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_3')[0]!)).toBe(en['pricingUpdate.fair.retailNeedsCeiling']);
    expect(saveDisabled(tree)).toBe(true);
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_3', '');

    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'pricingUpdate.fair.save');

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(retailRun).toHaveBeenCalledTimes(1);
    expect(retailRun.mock.calls[0]![0]).toMatchObject({ cropId: CROP, grade: 'GRADE_1', price: '135.00', effectiveFrom: todayInIndia() });
    expect(mutateAsync.mock.invocationCallOrder[0]!).toBeLessThan(retailRun.mock.invocationCallOrder[0]!);
    expect(allText(tree)).toContain(en['pricingUpdate.fair.retailSavedCount'].replace('{{count}}', '1'));
  });

  it('BR-09b: retail prices left above a lowered ceiling are listed after the save', async () => {
    mutateAsync.mockResolvedValueOnce({
      batchId: 'b-5',
      applied: 1,
      items: [{ id: 'n-5', cropId: CROP, grade: 'GRADE_1', ceilingPrice: '100.00', effectiveFrom: todayInIndia() }],
      affectedRetailPrices: [
        { id: 'rp-1', cropId: CROP, cropName: 'Tomato Live', grade: 'GRADE_1', price: '125.00', effectiveFrom: '2026-12-01' },
      ],
    });
    const tree = await openWithTomato(SA_NO_RETAIL_CAN);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '100');
    await press(tree, 'pricingUpdate.fair.save');

    const card = byTestId(tree, 'pricingUpdate.fair.affectedRetail');
    expect(card).toHaveLength(1);
    expect(nodeText(card[0]!)).toContain(en['pricingUpdate.bulk.affectedRetailHeading'].replace('{{count}}', '1'));
    expect(nodeText(card[0]!)).toContain('125.00');
  });
});

/**
 * Owner request 2026-12-11: "make retail pricing a mandatory field". Every grade
 * the admin sets a new ceiling for now also needs its retail price, for an admin
 * who holds pricing.retail_price.set. Untouched grades stay untouched; an admin
 * without the retail permission (no retail column) still saves ceilings only.
 */
describe('Set Fair Price Ceilings: the retail price is required for every grade given a new ceiling', () => {
  it('BR-09: Save stays disabled while a typed ceiling has no retail price, with the reason on that row; a valid pair enables Save', async () => {
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');

    const missing = byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1');
    expect(missing).toHaveLength(1);
    expect(nodeText(missing[0]!)).toBe(en['pricingUpdate.fair.retailRequired']);
    expect(saveDisabled(tree)).toBe(true);
    await press(tree, 'pricingUpdate.fair.save');
    expect(mutateAsync).not.toHaveBeenCalled();

    // The column header no longer calls the retail price optional.
    expect(en['pricingUpdate.fair.colRetail']).not.toMatch(/optional/i);
    expect(allText(tree)).toContain(en['pricingUpdate.fair.colRetail']);

    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);

    // Clearing the retail price again blocks Save again.
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '  ');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.retailRequired']);
    expect(saveDisabled(tree)).toBe(true);
  });

  it('BR-09: a retail price above the new ceiling is still blocked; equal to the ceiling is allowed', async () => {
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '150.01');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.retailAboveCeiling']);
    expect(saveDisabled(tree)).toBe(true);

    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '12.345');
    expect(nodeText(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.retailInvalid']);
    expect(saveDisabled(tree)).toBe(true);

    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '150');
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);
  });

  it('BR-09: an untouched grade needs no retail price and is not sent', async () => {
    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');

    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_2')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_3')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'pricingUpdate.fair.save');

    const payload = mutateAsync.mock.calls[0]![0] as { items: Array<Record<string, unknown>> };
    expect(payload.items.map((i) => i['grade'])).toEqual(['GRADE_1']);
    expect(retailRun).toHaveBeenCalledTimes(1);
    expect(retailRun.mock.calls[0]![0]).toMatchObject({ grade: 'GRADE_1', price: '140.00' });
  });

  it('BR-09: an admin without pricing.retail_price.set sees no retail column and can still save ceilings only', async () => {
    const tree = await openWithTomato(SA_NO_RETAIL_CAN);
    expect(byTestId(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1')).toHaveLength(0);
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');

    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'pricingUpdate.fair.save');
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(retailRun).not.toHaveBeenCalled();
  });

  it('BR-09: when a retail save fails after the ceilings were stored, re-Save sends only the missing retail price and is not blocked as "retail required"', async () => {
    mutateAsync.mockResolvedValueOnce({
      batchId: 'b-6',
      applied: 2,
      items: [
        { id: 'n-6', cropId: CROP, grade: 'GRADE_1', ceilingPrice: '150.00', effectiveFrom: todayInIndia() },
        { id: 'n-7', cropId: CROP, grade: 'GRADE_2', ceilingPrice: '120.00', effectiveFrom: todayInIndia() },
      ],
      affectedRetailPrices: [],
    });
    // The retail write hook as the screen sees it: GRADE_2's first attempt is refused.
    const retailState: { error: unknown } = { error: null };
    let failGrade2 = true;
    const run = vi.fn((body: { grade: string }, onDone?: (r: unknown) => void) => {
      if (body.grade === 'GRADE_2' && failGrade2) {
        failGrade2 = false;
        retailState.error = new ApiError({ type: 'about:blank', title: 'Unprocessable', status: 422, code: 'VALIDATION_FAILED' });
        return;
      }
      retailState.error = null;
      if (onDone) onDone({});
    });
    hooks.useCreateRetailPrice.mockImplementation(() => ({
      run,
      isPending: false,
      error: retailState.error,
      finish: () => {
        retailState.error = null;
      },
    }));

    const tree = await openWithTomato();
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_1', '150');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_1', '140');
    await typeInto(tree, 'pricingUpdate.fair.amountInput.GRADE_2', '120');
    await typeInto(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_2', '110');
    await press(tree, 'pricingUpdate.fair.save');

    // Both ceilings are stored and stay stored; GRADE_1's retail price saved, GRADE_2's did not.
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'pricingUpdate.fair.savedPrice.GRADE_1')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.fair.savedPrice.GRADE_2')).toHaveLength(1);
    expect(byTestId(tree, 'pricingUpdate.fair.amountInput.GRADE_2')[0]!.props.value).toBe('');
    expect(byTestId(tree, 'pricingUpdate.fair.retailAmountInput.GRADE_2')[0]!.props.value).toBe('110');
    const failed = byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_2');
    expect(failed).toHaveLength(1);
    expect(nodeText(failed[0]!)).not.toBe(en['pricingUpdate.fair.retailRequired']);
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_1')).toHaveLength(0);

    // Re-Save: only the missing retail price goes out; the stored ceilings are not re-sent.
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'pricingUpdate.fair.save');
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(3);
    expect(run.mock.calls[2]![0]).toMatchObject({ grade: 'GRADE_2', price: '110.00' });
    expect(byTestId(tree, 'pricingUpdate.fair.retailError.GRADE_2')).toHaveLength(0);
    expect(byTestId(tree, 'pricingUpdate.fair.setAnother')).toHaveLength(1);
  });
});
