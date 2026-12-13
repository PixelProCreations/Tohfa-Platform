/**
 * Brief 20 F7: the Bulk Price Update wizard must look and behave like git HEAD (the owner's
 * design, origin/Superadmin-main screen 41, already wired at HEAD). Only the allowed differences
 * of F7 may remain: readable font tokens, category chips (the Percentage | Manual switch was
 * removed again by the owner on 12/11), the per-row price box wired to the server preview, the note box, one status text / muted line per
 * row, and the result panel.
 *
 * HEAD testIDs, and where each one is asserted below:
 * - pricingUpdate.bulk.back, .cropFilter, .resetCustom, .missingCeilingNote, .toReview, .toConfirm,
 *   .apply, .applied, .cropOption.<cropId>
 *   -> kept verbatim.
 * - pricingUpdate.bulk.decrease, .percentInput, .increase (and the preset.<n> chips)
 *   -> removed by the owner on 12/11 with the percent box: prices are typed per row only.
 * - pricingUpdate.bulk.row.<fairPriceId> / .rowInput.<fairPriceId>
 *   -> now pricingUpdate.bulk.row.<cropId>.<grade> / .rowInput.<cropId>.<grade>. The rows come
 *      from POST /fair-prices/bulk/preview, one per crop x supported grade; a crop that has never
 *      been priced has no fair price id (basisFairPriceId is null), so the old id cannot name
 *      every row.
 * - pricingUpdate.bulk.cropMissing.<cropId> / .unpricedInput.<cropId>
 *   -> gone: HEAD drew one "unpriced crop" row per crop with a grade-cycle button. The preview now
 *      returns one NO_BASIS row per missing grade (brief 18 D9/D10, grade cycling removed), so a
 *      per-crop id would repeat. Those rows use the same row./rowInput.<cropId>.<grade> ids.
 * - pricingUpdate.bulk.unpricedGrade.<cropId> -> removed with the grade-cycle button (brief 18 D10).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 0.5 },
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
  buildThemeForRole: () => ({}),
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  EmptyState: ({ title, message }: { title?: string; message?: string }) =>
    React.createElement('View', null, title ?? '', message ?? ''),
  SkeletonScreen: ({ label }: { label?: string }) => React.createElement('View', null, label ?? 'Loading'),
}));

const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

const pricingHooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useBulkFairPricePreview: vi.fn(),
  useBulkFairPriceUpdate: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => pricingHooks);

import { BulkPriceUpdateScreen } from '../screens/dashboard/BulkPriceUpdateScreen';
import { bulkPriceUpdateStyles } from '../screens/dashboard/bulkPriceUpdateStyles';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { makeCan } from '../permissions/can';
import { adminColors, adminSpacing } from '../theme';
import { tokens } from '@tohfa/design-tokens';
import { t } from '../i18n';

const superAdmin = makeCan(['pricing.fair_price.view', 'pricing.fair_price.bulk_update', 'admin.crop_taxonomy.manage']);

function makePreviewData() {
  return {
    effectiveFrom: '2026-12-10',
    mode: 'PERCENT',
    percentHundredths: 500,
    config: { roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 },
    rows: [
      {
        cropId: 'crop-1',
        cropName: 'Carrot',
        cropNameTa: 'கேரட்',
        iconKey: 'carrot',
        imageUrl: 'https://cdn.example/carrot.png',
        categoryId: 'cat-root',
        categorySlug: 'root-greens',
        categoryName: 'Root Greens',
        grade: 'GRADE_1',
        basisFairPriceId: 'fp-basis-1',
        currentCeiling: '100.00',
        currentEffectiveFrom: '2026-12-01',
        proposedCeiling: '105.00',
        changeHundredths: 500,
        source: 'PERCENT',
        status: 'READY',
        scheduledFrom: null,
        warnings: {
          retailAbove: [{ retailPriceId: 'rp-1', price: '110.00' }],
          listingsAbove: 2,
          customerPriceFollows: true,
        },
      },
      {
        cropId: 'crop-2',
        cropName: 'Mango',
        cropNameTa: null,
        iconKey: null,
        imageUrl: null,
        categoryId: 'cat-fruit',
        categorySlug: 'fruit-basket',
        categoryName: 'Fruit Basket',
        grade: 'GRADE_1',
        basisFairPriceId: null,
        currentCeiling: null,
        currentEffectiveFrom: null,
        proposedCeiling: null,
        changeHundredths: null,
        source: null,
        status: 'NO_BASIS',
        scheduledFrom: null,
        warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
      },
    ],
    summary: { ready: 1, unchanged: 0, blocked: 0, noBasis: 1 },
  };
}

function previewState(overrides: Record<string, unknown> = {}) {
  return {
    data: makePreviewData(),
    isLoading: false,
    isFetching: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  };
}

function allText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  if (!Array.isArray(node.children)) return '';
  return node.children.map((c) => allText(c as ReactTestInstance | string)).join(' ');
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  return tree.root.find((n) => n.props?.['testID'] === id);
}

function hasTestId(tree: renderer.ReactTestRenderer, id: string): boolean {
  return tree.root.findAll((n) => n.props?.['testID'] === id).length > 0;
}

/** The Text node that draws exactly `label`. */
function textNode(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance {
  return tree.root.find((n) => (n.type as unknown) === 'Text' && n.children.length === 1 && n.children[0] === label);
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}

async function press(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  await act(async () => {
    byTestId(tree, id).props.onPress();
  });
}

async function goToStep2(tree: renderer.ReactTestRenderer): Promise<void> {
  await press(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1');
  await press(tree, 'pricingUpdate.bulk.toReview');
}

beforeEach(() => {
  vi.useFakeTimers();
  produceHooks.useCatalogCategories.mockReset().mockReturnValue({
    data: { items: [{ id: 'cat-root', name: 'Root Greens', slug: 'root-greens', sortOrder: 1, isActive: true, cropCount: 1 }] },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  produceHooks.useCropMasterList.mockReset().mockReturnValue({
    data: { items: [{ id: 'crop-1', name: 'Carrot', categoryId: 'cat-root', isActive: true, supportedGrades: ['GRADE_1'] }] },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  pricingHooks.useFairPriceList.mockReset().mockReturnValue({
    items: [],
    isLoading: false,
    isError: false,
    error: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
    hasMore: false,
    isFetchingNext: false,
  });
  pricingHooks.useBulkFairPricePreview.mockReset().mockReturnValue(previewState());
  pricingHooks.useBulkFairPriceUpdate.mockReset().mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 1, items: [], affectedRetailPrices: [] }),
    isPending: false,
    error: null,
    reset: vi.fn(),
    finish: vi.fn(),
  });
});

describe('F7: Bulk Price Update wizard matches the HEAD design', () => {
  it('F7 styles: HEAD geometry is back (pills, row separator, columns, spacing)', () => {
    const s = bulkPriceUpdateStyles as Record<string, Record<string, unknown>>;
    expect(s['readyPill']?.['paddingHorizontal']).toBe(adminSpacing.xs);
    expect(s['readyPill']?.['paddingVertical']).toBe(2);
    expect(s['missingPill']?.['paddingHorizontal']).toBe(adminSpacing.xs);
    expect(s['missingPill']?.['paddingVertical']).toBe(2);
    expect(s['tableRow']?.['flexDirection']).toBe('row');
    expect(s['tableRow']?.['alignItems']).toBe('center');
    // Every table row (step 1 and step 2) has its HEAD separator again.
    expect(s['tableRow']?.['borderBottomWidth']).toBe(0.5);
    expect(s['tableRow']?.['borderBottomColor']).toBe(adminColors.border);
    expect(s['cropCheckCell']?.['flex']).toBe(1.5);
    expect(s['cropCheckCell']?.['gap']).toBe(adminSpacing.xs);
    expect(s['colPrice']?.['flex']).toBe(1);
    expect(s['colPrice']?.['textAlign']).toBe('center');
    expect(s['proposedBadge']?.['paddingVertical']).toBe(3);
    expect(s['proposedInput']?.['minWidth']).toBe(62);
    // HEAD inline values: missing note marginBottom 12, step-3 button row marginTop 12, spinner 6.
    expect(s['missingNoteSpaced']?.['marginBottom']).toBe(12);
    expect(s['btnRowSpaced']?.['marginTop']).toBe(12);
    expect(s['spinnerRight']?.['marginRight']).toBe(6);
    // The one line under a row is muted, not the warning colour.
    expect(s['warningLine']?.['color']).toBe(adminColors.muted);
  });

  it('F7 not permitted: shows the HEAD title key pricingCeiling.notAvailable.title', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={makeCan([])} />);
    expect(allText(tree.root)).toContain(t('pricingCeiling.notAvailable.title'));
  });

  it('F7 header: the title and the date have no added numberOfLines (the percent input is gone, owner 12/11)', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    expect(textNode(tree, t('pricingUpdate.bulk.title')).props.numberOfLines).toBeUndefined();
    const dateText = tree.root.find(
      (n) => (n.type as unknown) === 'Text' && n.props.style === bulkPriceUpdateStyles.datePickerText,
    );
    expect(dateText.props.numberOfLines).toBeUndefined();
  });

  it('F7 back: header back steps 2 -> 1 without leaving; on step 1 it calls onBack once', async () => {
    const onBack = vi.fn();
    const tree = await mount(<BulkPriceUpdateScreen onBack={onBack} can={superAdmin} />);
    await goToStep2(tree);
    expect(allText(tree.root)).toContain(t('pricingUpdate.bulk.reviewSummary'));
    await press(tree, 'pricingUpdate.bulk.back');
    expect(onBack).not.toHaveBeenCalled();
    expect(hasTestId(tree, 'pricingUpdate.bulk.toReview')).toBe(true);
    await press(tree, 'pricingUpdate.bulk.back');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('F7 stepper: no step is tappable, tapping step 3 does nothing, only the current label is bold', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    for (const key of ['stepEdit', 'stepReview', 'stepConfirm'] as const) {
      // Walk from the label up to the root: nothing on the way may react to a tap.
      let node: ReactTestInstance | null = textNode(tree, t(`pricingUpdate.bulk.${key}`));
      while (node) {
        expect(node.props.onPress, `${key} ancestor ${String(node.type)}`).toBeUndefined();
        expect((node.type as unknown) === 'TouchableOpacity' || (node.type as unknown) === 'Pressable').toBe(false);
        node = node.parent;
      }
    }
    // Still on step 1 after "tapping" step 3: the step 1 table and its Continue button are there.
    expect(hasTestId(tree, 'pricingUpdate.bulk.toReview')).toBe(true);
    expect(hasTestId(tree, 'pricingUpdate.bulk.apply')).toBe(false);
    const style = (label: string) => [textNode(tree, label).props.style].flat(3).filter(Boolean);
    expect(style(t('pricingUpdate.bulk.stepEdit'))).toContain(bulkPriceUpdateStyles.stepLabelActive);
    expect(style(t('pricingUpdate.bulk.stepReview'))).not.toContain(bulkPriceUpdateStyles.stepLabelActive);
    expect(style(t('pricingUpdate.bulk.stepConfirm'))).not.toContain(bulkPriceUpdateStyles.stepLabelActive);
  });

  it('F7 step 1: 4 HEAD headers, no picture or category line, Custom label + Reset custom, missing-ceiling note, one muted line per row', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    const text = allText(tree.root);
    for (const key of ['colCropGrade', 'colCurrent', 'colProposed', 'colChange'] as const) {
      expect(text).toContain(t(`pricingUpdate.bulk.${key}`));
    }
    expect(t('pricingUpdate.bulk.colProposed')).toBe('Proposed');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Image')).toHaveLength(0);
    expect(text).not.toContain('Root Greens ·');
    expect(hasTestId(tree, 'pricingUpdate.bulk.missingCeilingNote')).toBe(true);

    // crop-1 has a retail warning, listings above and customer-follows: still one line only.
    const lines = tree.root.findAll(
      (n) => typeof n.props?.testID === 'string' && n.props.testID === 'pricingUpdate.bulk.rowNote.crop-1.GRADE_1',
    );
    expect(lines).toHaveLength(1);
    expect(tree.root.findAll((n) => n.props?.style === bulkPriceUpdateStyles.warningLine)).toHaveLength(1);

    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1').props.onChangeText('112');
    });
    expect(allText(tree.root)).toContain(t('pricingUpdate.bulk.customLabel'));
    const resetBtn = byTestId(tree, 'pricingUpdate.bulk.resetCustom');
    expect(allText(resetBtn)).toContain(t('pricingUpdate.bulk.resetCustom', { count: 1 }));
    await press(tree, 'pricingUpdate.bulk.resetCustom');
    expect(hasTestId(tree, 'pricingUpdate.bulk.resetCustom')).toBe(false);
    expect(allText(tree.root)).not.toContain(t('pricingUpdate.bulk.customLabel'));
  });

  it('F7 step 2: the table comes first with the 4 HEAD headers, then the summary with its Adjustment row', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    await goToStep2(tree);
    const text = allText(tree.root);
    const positions = (['colCropGrade', 'colCurrent', 'colProposed', 'colStatus'] as const).map((key) =>
      text.indexOf(t(`pricingUpdate.bulk.${key}`)),
    );
    for (const p of positions) expect(p).toBeGreaterThan(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    const summaryPos = text.indexOf(t('pricingUpdate.bulk.reviewSummary'));
    expect(summaryPos).toBeGreaterThan(positions[3]!);
    expect(text.indexOf(t('pricingUpdate.bulk.adjustment'))).toBeGreaterThan(summaryPos);
    expect(text).toContain(t('pricingUpdate.bulk.statusReady'));
    // Step 2 rows keep the HEAD row style (with its separator).
    const reviewRows = tree.root.findAll((n) => n.props?.style === bulkPriceUpdateStyles.tableRow);
    expect(reviewRows.length).toBe(1);
  });

  it('F7 steps 2 and 3: loading and error states show as in HEAD', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    await goToStep2(tree);
    pricingHooks.useBulkFairPricePreview.mockReturnValue(previewState({ data: undefined, isLoading: true, isFetching: true }));
    await act(async () => {
      tree.update(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    expect(allText(tree.root)).toContain(t('async.loading'));

    pricingHooks.useBulkFairPricePreview.mockReturnValue(previewState());
    await act(async () => {
      tree.update(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    // Still on step 2 with the row selected: go on to step 3.
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    pricingHooks.useBulkFairPricePreview.mockReturnValue(previewState({ error: new Error('boom'), isError: true }));
    await act(async () => {
      tree.update(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    expect(allText(tree.root)).toContain(t('async.error.title'));
  });

  it('F7 step 3: Adjustment row, every remaining HEAD testID, and the result after Apply', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    for (const id of [
      'pricingUpdate.bulk.back',
      'pricingUpdate.bulk.cropFilter',
      'pricingUpdate.bulk.row.crop-1.GRADE_1',
      'pricingUpdate.bulk.rowInput.crop-1.GRADE_1',
      'pricingUpdate.bulk.row.crop-2.GRADE_1',
      'pricingUpdate.bulk.rowInput.crop-2.GRADE_1',
      'pricingUpdate.bulk.missingCeilingNote',
      'pricingUpdate.bulk.toReview',
    ]) {
      expect(hasTestId(tree, id), id).toBe(true);
    }
    await press(tree, 'pricingUpdate.bulk.cropFilter');
    expect(hasTestId(tree, 'pricingUpdate.bulk.cropOption.crop-1')).toBe(true);
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1').props.onChangeText('112');
    });
    expect(hasTestId(tree, 'pricingUpdate.bulk.resetCustom')).toBe(true);
    await press(tree, 'pricingUpdate.bulk.resetCustom');

    await goToStep2(tree);
    expect(hasTestId(tree, 'pricingUpdate.bulk.toConfirm')).toBe(true);
    await press(tree, 'pricingUpdate.bulk.toConfirm');
    const step3 = allText(tree.root);
    expect(step3).toContain(t('pricingUpdate.bulk.finalConfirmation'));
    expect(step3).toContain(t('pricingUpdate.bulk.adjustment'));
    expect(hasTestId(tree, 'pricingUpdate.bulk.apply')).toBe(true);

    await press(tree, 'pricingUpdate.bulk.confirmCheck');
    await press(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });
    expect(hasTestId(tree, 'pricingUpdate.bulk.applied')).toBe(true);
    expect(hasTestId(tree, 'pricingUpdate.bulk.done')).toBe(true);
  });

  it('F7 new controls use pricingUpdate.bulk.* testIDs (no bulkPrice.* left)', async () => {
    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    for (const id of [
      'pricingUpdate.bulk.categoryChip.ALL',
      'pricingUpdate.bulk.categoryChip.cat-root',
      'pricingUpdate.bulk.gradeBox',
      'pricingUpdate.bulk.noteInput',
      'pricingUpdate.bulk.selectAll',
    ]) {
      expect(hasTestId(tree, id), id).toBe(true);
    }
    expect(
      tree.root.findAll((n) => typeof n.props?.testID === 'string' && n.props.testID.startsWith('bulkPrice.')),
    ).toHaveLength(0);
  });
});

/** Merge an RN style prop (object, array, falsy entries) into one plain object. */
function flatStyle(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(3).filter(Boolean)) as Record<string, unknown>;
}

/** Host child nodes (no strings) of a test instance. */
function hostChildren(node: ReactTestInstance): ReactTestInstance[] {
  return node.children.filter((c): c is ReactTestInstance => typeof c !== 'string');
}

describe('Owner 12/11: bulk update inputs visible, filters spaced, columns centred', () => {
  it('the Proposed price box has a visible border, readable placeholder and is touch-target tall', async () => {
    const s = bulkPriceUpdateStyles as Record<string, Record<string, unknown>>;
    const input = s['proposedInput']!;
    // The row sits on the table card: the box border must differ from it and from the pale `border`.
    expect(input['borderColor']).not.toBe(s['tableCard']?.['backgroundColor']);
    expect(input['borderColor']).not.toBe(adminColors.border);
    expect(input['borderWidth']).toBeGreaterThan(0);
    expect(input['backgroundColor']).toBe(adminColors.card);
    expect(input['minHeight'] as number).toBeGreaterThanOrEqual(tokens.size.minTouchTarget);
    expect(input['textAlign']).toBe('center');

    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    const box = byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-2.GRADE_1');
    expect(box.props.placeholderTextColor).toBe(adminColors.muted);
    expect(box.props.placeholderTextColor).not.toBe(adminColors.placeholder);
  });

  it('the crop / grade dropdowns are touch-target tall, spaced and wrap instead of squeezing', () => {
    const s = bulkPriceUpdateStyles as Record<string, Record<string, unknown>>;
    expect(s['rowGap']?.['flexWrap']).toBe('wrap');
    expect(s['rowGap']?.['gap']).toBe(adminSpacing.md);
    expect(s['dropdownBox']?.['minHeight'] as number).toBeGreaterThanOrEqual(tokens.size.minTouchTarget);
    expect(s['dropdownBox']?.['paddingHorizontal']).toBe(adminSpacing.md);
    expect(s['filterCard']?.['marginBottom']).toBe(adminSpacing.lg);
  });

  it('header and body rows share horizontal padding, and Current / Proposed / Change cells share flex and centring', async () => {
    const s = bulkPriceUpdateStyles as Record<string, Record<string, unknown>>;
    expect(s['tableRow']?.['paddingHorizontal']).toBe(s['tableHeaderRow']?.['paddingHorizontal']);

    const tree = await mount(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    const header = tree.root.find((n) => n.props?.style === bulkPriceUpdateStyles.tableHeaderRow);
    const row = tree.root.find(
      (n) => (n.type as unknown) === 'View' &&
        [n.props?.style].flat(3).includes(bulkPriceUpdateStyles.tableRow) &&
        hostChildren(n).some((c) => c.props?.testID === 'pricingUpdate.bulk.row.crop-1.GRADE_1'),
    );
    const headerCells = hostChildren(header);
    const bodyCells = hostChildren(row);
    expect(headerCells).toHaveLength(4);
    expect(bodyCells).toHaveLength(4);

    // The crop column has the same flex in header and body.
    expect(flatStyle(bodyCells[0]!.props.style)['flex']).toBe(flatStyle(headerCells[0]!.props.style)['flex']);

    const centred = (st: Record<string, unknown>) => st['textAlign'] === 'center' || st['alignItems'] === 'center';
    for (let i = 1; i <= 3; i += 1) {
      const h = flatStyle(headerCells[i]!.props.style);
      const b = flatStyle(bodyCells[i]!.props.style);
      expect(b['flex'], `column ${i} flex`).toBe(h['flex']);
      expect(b['width'], `column ${i} width`).toBe(h['width']);
      expect(centred(h), `header column ${i} centred`).toBe(true);
      expect(centred(b), `body column ${i} centred`).toBe(true);
    }
  });
});
