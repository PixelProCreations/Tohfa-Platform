/**
 * Set / Edit Retail Price, one crop at a time (owner 2026-12-11: "same goes
 * with retail pricing ... we need to set each grade's price separately").
 * The crop is chosen once; every grade the crop sells gets its own row with
 * its current retail price, the fair-price ceiling it must stay under (BR-09)
 * and a price box; one Save posts every typed grade. Untouched grades are not
 * sent.
 *
 * There is no bulk retail endpoint, so the typed grades go one after another
 * through POST /retail-prices, in grade order, and the chain stops at the
 * first refusal: grades already stored stay stored (each retail window is
 * independent), the refusal shows on its own row, and the next Save sends only
 * the rows still waiting. No finish() (which would mint a new Idempotency-Key)
 * happens between a refusal and its retry, so an unchanged retry replays the
 * same key.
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
// Same theme workaround as pricing_fair_multigrade.test.tsx: the admin theme is read at
// import time, so the shared-UI mock must hand back an object.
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
  useCreateRetailPrice: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => hooks);
const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseMoney } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';
import { formatPrice, toFairPriceRow, toRetailPriceRow, todayInIndia } from '../api/pricingMappers';
import { en } from '../i18n';
import pricingUpdateEn from '../i18n/pricingUpdate.en.json';
import pricingUpdateTa from '../i18n/pricingUpdate.ta.json';
import { makeCan } from '../permissions/can';
import { EditRetailPriceScreen } from '../screens/pricing/overview/EditRetailPriceScreen';

const SA_CAN = makeCan([
  'pricing.fair_price.view',
  'pricing.fair_price.set',
  'pricing.retail_price.view',
  'pricing.retail_price.set',
  'admin.crop_taxonomy.manage',
]);
const VIEW_ONLY_CAN = makeCan(['pricing.fair_price.view', 'pricing.retail_price.view', 'admin.crop_taxonomy.manage']);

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

/** Ceilings for Grade 1 and Grade 2 only: Grade 3 has none yet. */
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
    toRetailPriceRow({
      id: 'rp-1',
      cropId: CROP,
      cropName: 'Tomato Live',
      grade: 'GRADE_1',
      price: '125.00',
      ceilingPrice: '140.00',
      markupPct: 12.5,
      gstInclusive: true,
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

async function openWithTomato(
  can = SA_CAN,
  onSaveSuccess?: () => void,
): Promise<renderer.ReactTestRenderer> {
  const tree = await mount(
    <EditRetailPriceScreen onBack={() => undefined} can={can} {...(onSaveSuccess ? { onSaveSuccess } : {})} />,
  );
  await press(tree, 'editRetail.cropPicker');
  await press(tree, `editRetail.cropOption.${CROP}`);
  return tree;
}

const saveDisabled = (tree: renderer.ReactTestRenderer) =>
  byTestId(tree, 'editRetail.save')[0]!.props.disabled as boolean;

/**
 * A stand-in for useCreateRetailPrice that behaves like the real one: `run`
 * calls onDone only when the server stored the row; a refusal shows up as
 * `error` on the next render; `finish` clears it (and, in the real hook, the
 * Idempotency-Key).
 */
let outcomes: unknown[];
let sent: Array<Record<string, unknown>>;
let finishCalls: number;

function installRetailWrite() {
  outcomes = [];
  sent = [];
  finishCalls = 0;
  hooks.useCreateRetailPrice.mockImplementation(() => {
    const [error, setError] = React.useState<unknown>(null);
    return {
      run: (body: Record<string, unknown>, onDone?: (r: unknown) => void) => {
        sent.push(body);
        setError(null);
        const outcome = outcomes.shift();
        if (outcome instanceof Error) setError(outcome);
        else onDone?.({});
      },
      isPending: false,
      error,
      finish: () => {
        finishCalls += 1;
        setError(null);
      },
    };
  });
}

function aboveCeilingRefusal(): ApiError {
  return new ApiError({
    type: 'https://api.tohfa.in/problems/price-above-ceiling',
    title: 'Retail price exceeds the fair price ceiling',
    status: 422,
    code: 'PRICE_ABOVE_CEILING',
  });
}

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
          supportedGrades: ['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT'],
        },
      ],
    },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  hooks.useFairPriceList.mockReturnValue(cursor(fairRows()));
  hooks.useRetailPriceList.mockReturnValue(cursor(retailRows()));
  installRetailWrite();
});

describe('Set Retail Price: every grade of one crop in one form', () => {
  it('BR-09: shows one row per grade the crop sells (never Reject), each with its current retail price and its ceiling, and no grade dropdown', async () => {
    const tree = await openWithTomato();

    for (const g of ['GRADE_1', 'GRADE_2', 'GRADE_3']) {
      expect(byTestId(tree, `editRetail.gradeRow.${g}`), g).toHaveLength(1);
      expect(byTestId(tree, `editRetail.input.${g}`), g).toHaveLength(1);
    }
    expect(byTestId(tree, 'editRetail.gradeRow.REJECT')).toHaveLength(0);
    expect(byTestId(tree, 'editRetail.gradePicker')).toHaveLength(0);
    expect(byTestId(tree, 'editRetail.input')).toHaveLength(0);

    expect(nodeText(byTestId(tree, 'editRetail.current.GRADE_1')[0]!)).toBe(rupees('125.00'));
    expect(nodeText(byTestId(tree, 'editRetail.current.GRADE_2')[0]!)).toBe(en['pricingUpdate.noValue']);
    expect(nodeText(byTestId(tree, 'editRetail.ceiling.GRADE_1')[0]!)).toBe(rupees('140.00'));
    expect(nodeText(byTestId(tree, 'editRetail.ceiling.GRADE_2')[0]!)).toBe(rupees('130.00'));
    expect(nodeText(byTestId(tree, 'editRetail.ceiling.GRADE_3')[0]!)).toBe(en['pricingUpdate.noValue']);

    // One read per list for the whole crop, not one per grade.
    expect(hooks.useFairPriceList).toHaveBeenLastCalledWith(undefined, { cropId: CROP }, expect.objectContaining({ enabled: true }));
    expect(hooks.useRetailPriceList).toHaveBeenLastCalledWith(undefined, { cropId: CROP }, expect.objectContaining({ enabled: true }));

    // The same centred price box as the Set Fair Price form.
    const box = byTestId(tree, 'editRetail.input.GRADE_1')[0]!;
    expect(box.props.textAlign ?? (box.props.style as { textAlign?: string }).textAlign).toBe('center');
  });

  it('BR-09: one submit with typed prices for two grades posts both, in grade order, and nothing for the untouched grade', async () => {
    const tree = await openWithTomato();
    // Typed out of order on purpose: the sends still go Grade 1 then Grade 2.
    await typeInto(tree, 'editRetail.input.GRADE_2', '120.5');
    await typeInto(tree, 'editRetail.input.GRADE_1', '132');
    expect(saveDisabled(tree)).toBe(false);
    await press(tree, 'editRetail.save');

    expect(sent).toHaveLength(2);
    // Grade 1 keeps the markup and GST flag of its current retail price, as the one-grade form did.
    expect(sent[0]).toEqual({
      cropId: CROP,
      grade: 'GRADE_1',
      price: '132.00',
      effectiveFrom: todayInIndia(),
      markupPct: 12.5,
      gstInclusive: true,
    });
    expect(sent[1]).toEqual({ cropId: CROP, grade: 'GRADE_2', price: '120.50', effectiveFrom: todayInIndia() });
    expect(sent.some((b) => b['grade'] === 'GRADE_3')).toBe(false);
  });

  it('BR-09: a price above its grade\'s ceiling is blocked on that row and nothing is sent', async () => {
    const tree = await openWithTomato();
    expect(saveDisabled(tree)).toBe(true);

    await typeInto(tree, 'editRetail.input.GRADE_1', '132');
    await typeInto(tree, 'editRetail.input.GRADE_2', '130.01');
    expect(nodeText(byTestId(tree, 'editRetail.rowError.GRADE_2')[0]!)).toBe(en['pricingUpdate.fair.retailAboveCeiling']);
    expect(byTestId(tree, 'editRetail.rowError.GRADE_1')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(true);
    await press(tree, 'editRetail.save');
    expect(sent).toHaveLength(0);

    // At the ceiling is allowed (BR-09: may not exceed).
    await typeInto(tree, 'editRetail.input.GRADE_2', '130');
    expect(byTestId(tree, 'editRetail.rowError.GRADE_2')).toHaveLength(0);
    expect(saveDisabled(tree)).toBe(false);

    // A grade with no ceiling cannot take a retail price.
    await typeInto(tree, 'editRetail.input.GRADE_3', '90');
    expect(nodeText(byTestId(tree, 'editRetail.rowError.GRADE_3')[0]!)).toBe(en['pricingUpdate.retail.rowNoCeiling']);
    expect(saveDisabled(tree)).toBe(true);
    await typeInto(tree, 'editRetail.input.GRADE_3', '');

    // Not a positive amount with at most 2 decimals.
    await typeInto(tree, 'editRetail.input.GRADE_1', '52.555');
    expect(nodeText(byTestId(tree, 'editRetail.rowError.GRADE_1')[0]!)).toBe(en['pricingUpdate.fair.retailInvalid']);
    expect(saveDisabled(tree)).toBe(true);
    await typeInto(tree, 'editRetail.input.GRADE_1', '0');
    expect(saveDisabled(tree)).toBe(true);
    expect(sent).toHaveLength(0);
  });

  it('BR-09: a server refusal stays on its row, earlier rows show Saved, and a re-save sends only the rows still waiting', async () => {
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
    hooks.useFairPriceList.mockReturnValue(
      cursor([
        ...fairRows(),
        toFairPriceRow(
          { id: 'fp-3', cropId: CROP, cropName: 'Tomato Live', grade: 'GRADE_3', ceilingPrice: '100.00', frequency: 'DAILY', effectiveFrom: '2026-12-01' },
          '2026-12-01',
        ),
      ]),
    );
    // Grade 1 stored, Grade 2 refused (the ceiling moved on the server); Grade 3 is never reached.
    outcomes = [{}, aboveCeilingRefusal()];
    const tree = await openWithTomato();
    await typeInto(tree, 'editRetail.input.GRADE_1', '132');
    await typeInto(tree, 'editRetail.input.GRADE_2', '125');
    await typeInto(tree, 'editRetail.input.GRADE_3', '95');
    await press(tree, 'editRetail.save');

    expect(sent.map((b) => b['grade'])).toEqual(['GRADE_1', 'GRADE_2']);
    expect(nodeText(byTestId(tree, 'editRetail.savedPrice.GRADE_1')[0]!)).toContain(rupees('132.00'));
    expect(byTestId(tree, 'editRetail.input.GRADE_1')[0]!.props.value).toBe('');
    expect(nodeText(byTestId(tree, 'editRetail.rowError.GRADE_2')[0]!)).toBe(en['admin.error.PRICE_ABOVE_CEILING']);
    expect(byTestId(tree, 'editRetail.rowError.GRADE_1')).toHaveLength(0);
    expect(byTestId(tree, 'editRetail.savedPrice.GRADE_2')).toHaveLength(0);
    expect(byTestId(tree, 'editRetail.input.GRADE_2')[0]!.props.value).toBe('125');
    expect(byTestId(tree, 'editRetail.rowNotSent.GRADE_3')).toHaveLength(1);
    expect(byTestId(tree, 'editRetail.partial')).toHaveLength(1);
    // Not finished: Save is still offered, not Set another crop.
    expect(byTestId(tree, 'editRetail.setAnother')).toHaveLength(0);
    // Only the stored Grade 1 released its Idempotency-Key; the refused Grade 2 keeps its key for the retry.
    expect(finishCalls).toBe(1);

    // The admin presses Save again: Grade 1 is not re-sent; Grade 2 (unchanged) then Grade 3 go.
    outcomes = [{}, {}];
    await press(tree, 'editRetail.save');
    expect(sent.map((b) => b['grade'])).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_2', 'GRADE_3']);
    expect(sent[2]).toEqual(sent[1]);
    expect(byTestId(tree, 'editRetail.rowError.GRADE_2')).toHaveLength(0);
    expect(nodeText(byTestId(tree, 'editRetail.savedPrice.GRADE_2')[0]!)).toContain(rupees('125.00'));
    expect(nodeText(byTestId(tree, 'editRetail.savedPrice.GRADE_3')[0]!)).toContain(rupees('95.00'));
    expect(byTestId(tree, 'editRetail.setAnother')).toHaveLength(1);
  });

  it('BR-09: after a save the crop stays chosen with Saved prices on their rows; Set another crop starts fresh and Done leaves', async () => {
    const onSaveSuccess = vi.fn();
    const tree = await openWithTomato(SA_CAN, onSaveSuccess);
    await typeInto(tree, 'editRetail.input.GRADE_1', '132');
    await typeInto(tree, 'editRetail.input.GRADE_2', '120');
    await press(tree, 'editRetail.save');

    expect(nodeText(byTestId(tree, 'editRetail.cropPicker')[0]!)).toContain('Tomato Live');
    expect(nodeText(byTestId(tree, 'editRetail.savedPrice.GRADE_1')[0]!)).toBe(
      en['pricingUpdate.fair.savedPrice'].replace('{{price}}', rupees('132.00')),
    );
    expect(nodeText(byTestId(tree, 'editRetail.savedPrice.GRADE_2')[0]!)).toContain(rupees('120.00'));
    expect(byTestId(tree, 'editRetail.savedPrice.GRADE_3')).toHaveLength(0);
    expect(nodeText(byTestId(tree, 'editRetail.saved')[0]!)).toBe(
      en['pricingUpdate.fair.retailSavedCount'].replace('{{count}}', '2'),
    );
    // The screen does not jump away on its own.
    expect(onSaveSuccess).not.toHaveBeenCalled();

    await press(tree, 'editRetail.setAnother');
    expect(byTestId(tree, 'editRetail.saved')).toHaveLength(0);
    expect(byTestId(tree, 'editRetail.gradeRow.GRADE_1')).toHaveLength(0);
    expect(nodeText(byTestId(tree, 'editRetail.cropPicker')[0]!)).toContain(en['pricingOverview.edit.selectCropPlaceholder']);

    await press(tree, `editRetail.cropOption.${CROP}`);
    await typeInto(tree, 'editRetail.input.GRADE_2', '110');
    await press(tree, 'editRetail.save');
    await press(tree, 'editRetail.done');
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
  });

  it('BR-09: opened from a retail price row, the form shows that crop with all its grades and no crop picker', async () => {
    const [row] = retailRows();
    const tree = await mount(<EditRetailPriceScreen onBack={() => undefined} can={SA_CAN} row={row} />);
    expect(allText(tree)).toContain(en['pricingOverview.edit.title']);
    expect(byTestId(tree, 'editRetail.cropPicker')).toHaveLength(0);
    expect(allText(tree)).toContain('Tomato Live');
    for (const g of ['GRADE_1', 'GRADE_2', 'GRADE_3']) {
      expect(byTestId(tree, `editRetail.input.${g}`), g).toHaveLength(1);
    }
    await typeInto(tree, 'editRetail.input.GRADE_2', '118');
    await press(tree, 'editRetail.save');
    expect(sent).toEqual([{ cropId: CROP, grade: 'GRADE_2', price: '118.00', effectiveFrom: todayInIndia() }]);
  });

  it('BR-09: without pricing.retail_price.set, Save stays disabled and nothing is sent', async () => {
    const tree = await mount(
      <EditRetailPriceScreen onBack={() => undefined} can={VIEW_ONLY_CAN} row={retailRows()[0]} />,
    );
    await typeInto(tree, 'editRetail.input.GRADE_1', '130');
    expect(saveDisabled(tree)).toBe(true);
    expect(allText(tree)).toContain(en['pricingOverview.edit.notPermitted']);
    await press(tree, 'editRetail.save');
    expect(sent).toHaveLength(0);
  });

  it('every t("pricingUpdate.*") key used by EditRetailPriceScreen exists in both en and ta', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../screens/pricing/overview/EditRetailPriceScreen.tsx'),
      'utf8',
    );
    const enKeys = new Set(Object.keys(pricingUpdateEn));
    const taKeys = new Set(Object.keys(pricingUpdateTa));
    const used = [...code.matchAll(/t\(\s*['"](pricingUpdate\.[^'"]+)['"]/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const k of used) {
      expect(enKeys.has(k), `Missing ${k} in pricingUpdate.en.json`).toBe(true);
      expect(taKeys.has(k), `Missing ${k} in pricingUpdate.ta.json`).toBe(true);
    }
  });
});
