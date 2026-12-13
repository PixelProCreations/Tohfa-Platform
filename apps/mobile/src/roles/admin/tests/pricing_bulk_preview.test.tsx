/**
 * M6 / BR-281: Failing-first tests for BulkPriceUpdateScreen rebuilt on POST /fair-prices/bulk/preview
 * and hardened POST /fair-prices/bulk. Written before M3 implementation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../../shell/api/client';
import type * as HttpModule from '../api/http';
import type * as PricingHooksModule from '../api/pricingHooks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hardwareBack = vi.hoisted(() => ({ handlers: [] as Array<() => boolean> }));

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_event: string, handler: () => boolean) => {
      hardwareBack.handlers.push(handler);
      return {
        remove: () => {
          hardwareBack.handlers = hardwareBack.handlers.filter((h) => h !== handler);
        },
      };
    },
  },
  Image: 'Image',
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
  buildThemeForRole: () => ({ colors: { primary: '#EA580C' } }),
}));

const produceHooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCropMasterList: vi.fn(),
}));
vi.mock('../api/produceHooks', () => produceHooks);

const httpMock = vi.hoisted(() => ({
  adminGet: vi.fn(),
  adminPost: vi.fn(),
}));
vi.mock('../api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof HttpModule>();
  return { ...actual, adminGet: httpMock.adminGet, adminPost: httpMock.adminPost };
});

const pricingHooks = vi.hoisted(() => ({
  useFairPriceList: vi.fn(),
  useBulkFairPricePreview: vi.fn(),
  useBulkFairPriceUpdate: vi.fn(),
}));
vi.mock('../api/pricingHooks', () => pricingHooks);

import { BulkPriceUpdateScreen } from '../screens/dashboard/BulkPriceUpdateScreen';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { makeCan } from '../permissions/can';
import * as pricingDecisions from '../screens/pricing/pricingDecisions';
import { t } from '../i18n';

const superAdmin = makeCan(['pricing.fair_price.view', 'pricing.fair_price.bulk_update']);

const CATEGORIES = [
  { id: 'cat-fruit', name: 'Fruit Basket', slug: 'fruit-basket', sortOrder: 20, isActive: true, cropCount: 1 },
  { id: 'cat-root', name: 'Root Greens', slug: 'root-greens', sortOrder: 10, isActive: true, cropCount: 2 },
];

const CROPS = [
  {
    id: 'crop-1',
    name: 'Carrot',
    nameTa: 'கேரட்',
    slug: 'carrot',
    categoryId: 'cat-root',
    isActive: true,
    supportedGrades: ['GRADE_1', 'GRADE_2'],
    imageUrl: 'https://cdn.example/carrot.png',
  },
  {
    id: 'crop-2',
    name: 'Mango',
    nameTa: null,
    slug: 'mango',
    categoryId: 'cat-fruit',
    isActive: true,
    supportedGrades: ['GRADE_1'],
    imageUrl: null,
  },
];

function previewResponse(overrides: Partial<Record<string, unknown>> = {}) {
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
        warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: true },
      },
      {
        cropId: 'crop-1',
        cropName: 'Carrot',
        cropNameTa: 'கேரட்',
        iconKey: 'carrot',
        imageUrl: 'https://cdn.example/carrot.png',
        categoryId: 'cat-root',
        categorySlug: 'root-greens',
        categoryName: 'Root Greens',
        grade: 'GRADE_2',
        basisFairPriceId: 'fp-basis-2',
        currentCeiling: '80.00',
        currentEffectiveFrom: '2026-12-01',
        proposedCeiling: '80.00',
        changeHundredths: 0,
        source: 'PERCENT',
        status: 'UNCHANGED',
        scheduledFrom: null,
        warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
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
        status: 'SAME_DATE_EXISTS',
        scheduledFrom: null,
        warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false },
      },
    ],
    summary: { ready: 1, unchanged: 1, blocked: 1, noBasis: 0 },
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

/** The table row (crop cell, Current, Proposed, Change) that holds a row's checkbox cell. */
function tableRowOf(tree: renderer.ReactTestRenderer, cropId: string, grade: string): ReactTestInstance {
  return byTestId(tree, `pricingUpdate.bulk.row.${cropId}.${grade}`).parent!;
}

/** The last preview request body the screen handed to useBulkFairPricePreview. */
function lastPreviewRequest(): unknown {
  const calls = pricingHooks.useBulkFairPricePreview.mock.calls;
  return calls[calls.length - 1]![1];
}

async function typeText(tree: renderer.ReactTestRenderer, id: string, value: string): Promise<void> {
  await act(async () => {
    byTestId(tree, id).props.onChangeText(value);
  });
}

async function tap(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  await act(async () => {
    byTestId(tree, id).props.onPress();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  hardwareBack.handlers = [];
  produceHooks.useCatalogCategories.mockReset().mockReturnValue({
    data: { items: CATEGORIES },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  produceHooks.useCropMasterList.mockReset().mockReturnValue({
    data: { items: CROPS },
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
  pricingHooks.useBulkFairPricePreview.mockReset().mockReturnValue({
    data: previewResponse(),
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  pricingHooks.useBulkFairPriceUpdate.mockReset().mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue({
      batchId: 'batch-1',
      applied: 1,
      items: [],
      affectedRetailPrices: [{ id: 'rp-1', cropId: 'crop-1', cropName: 'Carrot', grade: 'GRADE_1', price: '108.00' }],
    }),
    isPending: false,
    error: null,
    reset: vi.fn(),
  });
});

describe('M6 / BR-281: BulkPriceUpdateScreen preview & safety contract', () => {
  it('PRICING_UI_DEFAULTS starts the confirm checkbox unticked (D16) & exports decisions; the percent-only flags are gone (owner 12/11)', () => {
    const defaults = (pricingDecisions as Record<string, unknown>)['PRICING_UI_DEFAULTS'] as Record<string, unknown>;
    expect(defaults).toBeDefined();
    expect(defaults['initialPercent']).toBeUndefined();
    expect(defaults['confirmPreticked']).toBe(false);
    expect(defaults['showCropPicture']).toBe(true);
    expect(defaults['percentRowOverride']).toBeUndefined();
  });

  it('guards against hardcoded category names inside Market & Pricing screens', () => {
    const pricingDir = path.resolve(__dirname, '../screens/pricing');
    const files = fs.readdirSync(pricingDir, { recursive: true }) as string[];
    const tsFiles = files
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => path.join(pricingDir, f));
    tsFiles.push(path.resolve(__dirname, '../screens/dashboard/BulkPriceUpdateScreen.tsx'));
    tsFiles.push(path.resolve(__dirname, '../screens/dashboard/UpdateFairPriceScreen.tsx'));

    for (const file of tsFiles) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `Hardcoded category string in ${path.basename(file)}`).not.toMatch(/['"]Vegetables['"]|['"]Fruits['"]/);
    }
  });

  it('renders category chips from useCatalogCategories in sortOrder, omits REJECT grade, and narrows crop list', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });

    const text = allText(tree.root);
    // sortOrder 10 ("Root Greens") comes before sortOrder 20 ("Fruit Basket")
    expect(text.indexOf('Root Greens')).toBeGreaterThan(-1);
    expect(text.indexOf('Root Greens')).toBeLessThan(text.indexOf('Fruit Basket'));

    // Open grade dropdown and assert REJECT never appears
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.gradeBox').props.onPress();
    });
    const gradeText = allText(tree.root);
    expect(gradeText).not.toMatch(/REJECT|Reject/i);

    // Selecting "Root Greens" category narrows crops dropdown to Carrot only
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.categoryChip.cat-root').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.cropFilter').props.onPress();
    });
    const cropOptionTexts = tree.root
      .findAll((n) => typeof n.props?.testID === 'string' && n.props.testID.startsWith('pricingUpdate.bulk.cropOption.'))
      .map((n) => allText(n));
    expect(cropOptionTexts).toEqual(['Carrot']);
  });

  it('renders server preview rows, blocks UNCHANGED & SAME_DATE_EXISTS selection, opens AdminConfirmDialog, sends basisFairPriceId + source once, shows affectedRetailPrices until Done (F8.2), and handles 409/422 multi-row errors (F8.3)', async () => {
    const onApplied = vi.fn();
    const mutateAsync = vi.fn().mockResolvedValue({
      batchId: 'batch-1',
      applied: 1,
      items: [],
      affectedRetailPrices: [{ id: 'rp-1', cropId: 'crop-1', cropName: 'Carrot', grade: 'GRADE_1', price: '108.00' }],
    });
    const refetchPreview = vi.fn();
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: refetchPreview,
    });
    pricingHooks.useBulkFairPriceUpdate.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      reset: vi.fn(),
      finish: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} onApplied={onApplied} can={superAdmin} />);
    });
    // F8.6: the UNCHANGED row shows its status text in the Change cell.
    expect(allText(tableRowOf(tree, 'crop-1', 'GRADE_2'))).toContain(t('pricingUpdate.bulk.statusUnchanged'));
    // Blocked / UNCHANGED rows cannot be selected (F8.6)
    const unchangedCheck = byTestId(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_2');
    expect(unchangedCheck.props.disabled).toBe(true);
    await act(async () => {
      unchangedCheck.props.onPress();
    });
    expect(byTestId(tree, 'pricingUpdate.bulk.toReview').props.disabled).toBe(true);
    const blockedCheck = byTestId(tree, 'pricingUpdate.bulk.row.crop-2.GRADE_1');
    expect(blockedCheck.props.disabled).toBe(true);

    // Typing the READY row's price (the 105.00 the mocked server answers) ticks it (owner 12/11).
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '105');

    // Advance to Review -> Confirm
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.toReview').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.toConfirm').props.onPress();
    });

    // Checkbox starts unticked (Apply disabled until ticked)
    expect(byTestId(tree, 'pricingUpdate.bulk.apply').props.disabled).toBe(true);
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.confirmCheck').props.onPress();
    });
    expect(byTestId(tree, 'pricingUpdate.bulk.apply').props.disabled).toBe(false);

    // Tapping Apply opens AdminConfirmDialog
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.apply').props.onPress();
    });
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    expect(dialog).toBeDefined();

    // Confirm inside dialog -> triggers mutateAsync once (even on double tap)
    await act(async () => {
      dialog!.props.onConfirm();
      dialog!.props.onConfirm();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const sentPayload = mutateAsync.mock.calls[0]![0];
    expect(sentPayload.items[0]).toMatchObject({
      cropId: 'crop-1',
      grade: 'GRADE_1',
      ceilingPrice: '105.00',
      basisFairPriceId: 'fp-basis-1',
      source: 'MANUAL',
    });

    // F8.2: Result panel stays visible with applied count + affectedRetailPrices BEFORE onApplied fires
    expect(allText(tree.root)).toContain('1 ceilings updated.');
    expect(allText(tree.root)).toContain('Carrot');
    expect(allText(tree.root)).toContain('108.00');
    // F8.6: the affected-retail row names the crop, the grade and the price.
    expect(allText(tree.root)).toContain(
      t('pricingUpdate.bulk.affectedRetailItem', {
        crop: 'Carrot',
        grade: t('pricingCeiling.grade.GRADE_1' as never),
        price: '108.00',
      }),
    );
    expect(onApplied).not.toHaveBeenCalled();

    // Tapping Done calls onApplied once
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.done').props.onPress();
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onApplied).toHaveBeenCalledWith(1);
  });

  it('F8.3: shows all multi-row messages from 409/422 errors + meta.errors and triggers preview refetch once', async () => {
    const refetchPreview = vi.fn();
    const conflictErr = new ApiError({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'CONFLICT',
      detail: 'Overlapping price window',
      errors: { 'crop-1:GRADE_1': ['Row 1 overlaps existing window'] },
      meta: {
        reason: 'OVERLAPPING_WINDOW',
        errors: [
          { cropId: 'crop-1', grade: 'GRADE_1', message: 'Row 1 overlaps existing window' },
          { cropId: 'crop-2', grade: 'GRADE_1', message: 'Row 2 already changed on date' },
        ],
      },
    });
    const mutateAsync = vi.fn().mockRejectedValueOnce(conflictErr);
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: refetchPreview,
    });
    pricingHooks.useBulkFairPriceUpdate.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      reset: vi.fn(),
      finish: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '105');
    await tap(tree, 'pricingUpdate.bulk.toReview');
    await tap(tree, 'pricingUpdate.bulk.toConfirm');
    await tap(tree, 'pricingUpdate.bulk.confirmCheck');
    await tap(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });

    // F8.3: each refused row shows its own message on its own row (step 1 draws the rows).
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.rowNote.crop-1.GRADE_1'))).toContain('Row 1 overlaps existing window');
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.rowNote.crop-2.GRADE_1'))).toContain('Row 2 already changed on date');
    expect(refetchPreview).toHaveBeenCalledTimes(1);
    expect(mutateAsync).toHaveBeenCalledTimes(1); // never auto-retried

    // 422 VALIDATION_FAILED also surfaces meta.errors and triggers refetch once
    const validationErr = new ApiError({
      type: 'about:blank',
      title: 'Validation Failed',
      status: 422,
      code: 'VALIDATION_FAILED',
      detail: 'Invalid rows',
      errors: {},
      meta: {
        errors: [
          { cropId: 'crop-1', grade: 'GRADE_1', message: '422 row A error' },
          { cropId: 'crop-2', grade: 'GRADE_1', message: '422 row B error' },
        ],
      },
    });
    mutateAsync.mockRejectedValueOnce(validationErr);
    refetchPreview.mockClear();
    await tap(tree, 'pricingUpdate.bulk.toReview');
    await tap(tree, 'pricingUpdate.bulk.toConfirm');
    await tap(tree, 'pricingUpdate.bulk.apply');
    const dialog422 = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog422!.props.onConfirm();
    });
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.rowNote.crop-1.GRADE_1'))).toContain('422 row A error');
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.rowNote.crop-2.GRADE_1'))).toContain('422 row B error');
    expect(refetchPreview).toHaveBeenCalledTimes(1);
  });

  it('F8.1: keeps TextInput mounted during refetch and preserves cleared empty value without snapping back', async () => {
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });

    const inputBefore = byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1');
    await act(async () => {
      inputBefore.props.onChangeText('112');
    });

    // Simulate query entering fetching state with placeholderData kept (F8.1)
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: true,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    await act(async () => {
      tree.update(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });

    const inputDuringFetch = byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1');
    expect(inputDuringFetch).toBe(inputBefore);
    expect(inputDuringFetch.props.value).toBe('112');
    // The table stays; a small inline spinner says it is updating (no full-screen loading state).
    expect(hasTestId(tree, 'pricingUpdate.bulk.refetching')).toBe(true);
    expect(allText(tree.root)).not.toContain(t('async.loading'));

    // Clearing the input keeps value empty ('') rather than snapping back to server '105.00'
    await act(async () => {
      inputDuringFetch.props.onChangeText('');
    });
    expect(byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1').props.value).toBe('');
    // ...and shows the server's price as the placeholder.
    expect(byTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1').props.placeholder).toBe('105.00');
  });

  it('F8.1 + F8.6: real useBulkFairPricePreview keeps previous data on refetch and real useBulkFairPriceUpdate sends one Idempotency-Key on double tap', async () => {
    const actualHooks = await vi.importActual<typeof PricingHooksModule>('../api/pricingHooks');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

    let resolveSecondPreview!: (val: unknown) => void;
    httpMock.adminPost.mockReset();
    httpMock.adminPost
      .mockResolvedValueOnce(previewResponse())
      .mockImplementationOnce(
        () =>
          new Promise((res) => {
            resolveSecondPreview = res;
          }),
      );

    function PreviewProbe({ pct }: { pct: number }) {
      const q = actualHooks.useBulkFairPricePreview('wh-1', {
        effectiveFrom: '2026-12-10',
        mode: 'PERCENT',
        percentHundredths: pct,
      });
      return <>{q.data?.rows[0]?.proposedCeiling ?? 'none'}</>;
    }

    let probeTree!: renderer.ReactTestRenderer;
    await act(async () => {
      probeTree = renderer.create(
        <QueryClientProvider client={qc}>
          <PreviewProbe pct={500} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(allText(probeTree.root)).toContain('105.00');

    // Switch query key -> while second request is pending, previous data stays mounted!
    await act(async () => {
      probeTree.update(
        <QueryClientProvider client={qc}>
          <PreviewProbe pct={1000} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(10);
      await Promise.resolve();
    });
    expect(allText(probeTree.root)).toContain('105.00');
    resolveSecondPreview(previewResponse({ percentHundredths: 1000 }));
    await act(async () => {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Now test real useBulkFairPriceUpdate double-tap via BulkPriceUpdateScreen
    let resolveBulk!: (v: unknown) => void;
    httpMock.adminPost.mockReset().mockImplementation(
      () =>
        new Promise((res) => {
          resolveBulk = res;
        }),
    );

    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    pricingHooks.useBulkFairPriceUpdate.mockImplementation((opts: { enabled?: boolean }) =>
      actualHooks.useBulkFairPriceUpdate(opts),
    );

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={qc}>
          <BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.toReview').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.toConfirm').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.confirmCheck').props.onPress();
    });
    await act(async () => {
      byTestId(tree, 'pricingUpdate.bulk.apply').props.onPress();
    });
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      dialog!.props.onConfirm();
      dialog!.props.onConfirm();
    });
    expect(httpMock.adminPost).toHaveBeenCalledTimes(1);
    expect(httpMock.adminPost.mock.calls[0]![0]).toBe('/fair-prices/bulk');
    expect(typeof (httpMock.adminPost.mock.calls[0]![2] as { idempotencyKey?: string })?.idempotencyKey).toBe('string');
    resolveBulk({ batchId: 'b-real', applied: 1, items: [], affectedRetailPrices: [] });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      tree.unmount();
      probeTree.unmount();
    });
    qc.clear();
  });

  it('F8.4 + F8.6: opens the preview at once in MANUAL with no percent field (the F8.5 percent stepper was removed, owner 12/11)', async () => {
    // Initially config is unknown (data: undefined)
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });

    await act(async () => {
      renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });

    // F8.4: the preview is requested as soon as the screen opens, in Manual, so rows and the
    // server's config arrive with nothing typed.
    expect(pricingHooks.useBulkFairPricePreview).toHaveBeenCalledWith(
      undefined,
      { effectiveFrom: expect.any(String), mode: 'MANUAL' },
      { enabled: true },
    );

    // F8.4: after the debounce the request is still Manual with no percent field.
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(pricingHooks.useBulkFairPricePreview).toHaveBeenLastCalledWith(
      undefined,
      { effectiveFrom: expect.any(String), mode: 'MANUAL' },
      { enabled: true },
    );
  });

  it('F8.6: filter and overrides reach the preview body after the 400 ms debounce, and the note reaches the apply body', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-1', applied: 1, items: [], affectedRetailPrices: [] });
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: previewResponse(),
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    pricingHooks.useBulkFairPriceUpdate.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      reset: vi.fn(),
      finish: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    await tap(tree, 'pricingUpdate.bulk.categoryChip.cat-root');
    await tap(tree, 'pricingUpdate.bulk.cropFilter');
    await tap(tree, 'pricingUpdate.bulk.cropOption.crop-1');
    await tap(tree, 'pricingUpdate.bulk.gradeBox');
    const gradeOption = tree.root.find(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        allText(n).trim() === t('pricingCeiling.grade.GRADE_1' as never),
    );
    await act(async () => {
      gradeOption.props.onPress();
    });
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '112');

    const expected = {
      effectiveFrom: expect.any(String),
      mode: 'MANUAL',
      filter: { categoryIds: ['cat-root'], cropIds: ['crop-1'], grades: ['GRADE_1'] },
      overrides: [{ cropId: 'crop-1', grade: 'GRADE_1', ceilingPrice: '112.00' }],
    };
    // Debounce: nothing new is sent at 399 ms; the full body goes out at 400 ms.
    await act(async () => {
      vi.advanceTimersByTime(399);
    });
    expect(lastPreviewRequest()).not.toEqual(expected);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(lastPreviewRequest()).toEqual(expected);

    await typeText(tree, 'pricingUpdate.bulk.noteInput', '  Monsoon supply drop  ');
    // The typed 112 already ticked the row (owner 12/11), so no tap on its checkbox.
    await tap(tree, 'pricingUpdate.bulk.toReview');
    await tap(tree, 'pricingUpdate.bulk.toConfirm');
    await tap(tree, 'pricingUpdate.bulk.confirmCheck');
    await tap(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(mutateAsync.mock.calls[0]![0]).toMatchObject({
      mode: 'MANUAL',
      note: 'Monsoon supply drop',
    });
    expect(mutateAsync.mock.calls[0]![0]).not.toHaveProperty('percentHundredths');
  });

  it('BR-281: no Percentage | Manual switch (owner 12/11); a typed row price alone previews and applies as MANUAL', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-m', applied: 1, items: [], affectedRetailPrices: [] });
    const base = previewResponse();
    // What the server answers in Manual for a typed 112.00 on Carrot Grade 1.
    const manualRow = {
      ...base.rows[0]!,
      proposedCeiling: '112.00',
      changeHundredths: 1200,
      source: 'MANUAL',
      status: 'READY',
    };
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: { ...base, mode: 'MANUAL', percentHundredths: null, rows: [manualRow] },
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    pricingHooks.useBulkFairPriceUpdate.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      reset: vi.fn(),
      finish: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });

    // The switch is gone: no mode buttons, and its labels are out of the catalogue.
    expect(
      tree.root.findAll((n) => typeof n.props?.testID === 'string' && n.props.testID.startsWith('pricingUpdate.bulk.mode.')),
    ).toHaveLength(0);
    const en = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../i18n/pricingUpdate.en.json'), 'utf8')) as Record<
      string,
      string
    >;
    expect(en['pricingUpdate.bulk.modePercent']).toBeUndefined();
    expect(en['pricingUpdate.bulk.modeManual']).toBeUndefined();
    // Owner 12/11 (second decision): the percent box, -/+ and preset chips are gone too.
    expect(hasTestId(tree, 'pricingUpdate.bulk.percentInput')).toBe(false);
    expect(hasTestId(tree, 'pricingUpdate.bulk.preset.5')).toBe(false);
    // The table is there at once, with every row's price box.
    expect(hasTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1')).toBe(true);

    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '112');
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    // Always Manual: the typed price as an override, no percent field.
    expect(lastPreviewRequest()).toEqual({
      effectiveFrom: expect.any(String),
      mode: 'MANUAL',
      overrides: [{ cropId: 'crop-1', grade: 'GRADE_1', ceilingPrice: '112.00' }],
    });

    // The typed price ticked the row, so Continue is enabled without a tap.
    expect(byTestId(tree, 'pricingUpdate.bulk.toReview').props.disabled).toBe(false);
    await tap(tree, 'pricingUpdate.bulk.toReview');
    await tap(tree, 'pricingUpdate.bulk.toConfirm');
    await tap(tree, 'pricingUpdate.bulk.confirmCheck');
    await tap(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const body = mutateAsync.mock.calls[0]![0] as Record<string, unknown>;
    expect(body['mode']).toBe('MANUAL');
    expect(body).not.toHaveProperty('percentHundredths');
    expect(body['items']).toEqual([
      expect.objectContaining({ cropId: 'crop-1', grade: 'GRADE_1', ceilingPrice: '112.00', source: 'MANUAL' }),
    ]);
  });

  it('F8.2: after a successful apply, the header back and the hardware back leave like Done', async () => {
    for (const via of ['header', 'hardware'] as const) {
      const onApplied = vi.fn();
      const onBack = vi.fn();
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(<BulkPriceUpdateScreen onBack={onBack} onApplied={onApplied} can={superAdmin} />);
      });
      await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '105');
      await tap(tree, 'pricingUpdate.bulk.toReview');

      // Before any apply, hardware back steps back like the header back.
      if (via === 'hardware') {
        await act(async () => {
          hardwareBack.handlers[hardwareBack.handlers.length - 1]!();
        });
        expect(hasTestId(tree, 'pricingUpdate.bulk.toReview')).toBe(true);
        expect(onBack).not.toHaveBeenCalled();
        await tap(tree, 'pricingUpdate.bulk.toReview');
      }

      await tap(tree, 'pricingUpdate.bulk.toConfirm');
      await tap(tree, 'pricingUpdate.bulk.confirmCheck');
      await tap(tree, 'pricingUpdate.bulk.apply');
      const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
      await act(async () => {
        await dialog!.props.onConfirm();
      });
      expect(hasTestId(tree, 'pricingUpdate.bulk.applied')).toBe(true);
      expect(onApplied).not.toHaveBeenCalled();

      if (via === 'header') {
        await tap(tree, 'pricingUpdate.bulk.back');
      } else {
        let handled = false;
        await act(async () => {
          handled = hardwareBack.handlers[hardwareBack.handlers.length - 1]!();
        });
        expect(handled).toBe(true);
      }
      expect(onApplied, via).toHaveBeenCalledTimes(1);
      expect(onApplied).toHaveBeenCalledWith(1);
      expect(onBack).not.toHaveBeenCalled();
      await act(async () => {
        tree.unmount();
      });
    }
  });

  it('BR-281: no percent box, no −/+ buttons and no preset chips render (owner 12/11); their labels are out of both catalogues', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    for (const id of ['pricingUpdate.bulk.percentInput', 'pricingUpdate.bulk.increase', 'pricingUpdate.bulk.decrease']) {
      expect(hasTestId(tree, id), id).toBe(false);
    }
    expect(
      tree.root.findAll((n) => typeof n.props?.testID === 'string' && n.props.testID.startsWith('pricingUpdate.bulk.preset.')),
    ).toHaveLength(0);
    // The screen opens straight into the table with every row's price box.
    expect(hasTestId(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1')).toBe(true);
    for (const lang of ['en', 'ta']) {
      const cat = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, `../i18n/pricingUpdate.${lang}.json`), 'utf8'),
      ) as Record<string, string>;
      for (const key of ['percentageLabel', 'percentPlaceholder', 'percentOutOfBounds', 'increase', 'decrease']) {
        expect(cat[`pricingUpdate.bulk.${key}`], `${lang} ${key}`).toBeUndefined();
      }
    }
  });

  it('BR-281: typing a row price auto-ticks the row and previews/applies a MANUAL item with no percent field', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ batchId: 'b-auto', applied: 1, items: [], affectedRetailPrices: [] });
    const base = previewResponse();
    const manualRow = { ...base.rows[0]!, proposedCeiling: '112.00', changeHundredths: 1200, source: 'MANUAL', status: 'READY' };
    pricingHooks.useBulkFairPricePreview.mockReturnValue({
      data: { ...base, mode: 'MANUAL', percentHundredths: null, rows: [manualRow] },
      isLoading: false,
      isFetching: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    pricingHooks.useBulkFairPriceUpdate.mockReturnValue({
      mutateAsync,
      isPending: false,
      error: null,
      reset: vi.fn(),
      finish: vi.fn(),
    });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1'))).not.toContain('✓');

    // Typing the price ticks the row: no tap on its checkbox is needed to continue.
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '112');
    expect(allText(byTestId(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1'))).toContain('✓');
    expect(byTestId(tree, 'pricingUpdate.bulk.toReview').props.disabled).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    const req = lastPreviewRequest() as Record<string, unknown>;
    expect(req['mode']).toBe('MANUAL');
    expect(req).not.toHaveProperty('percentHundredths');
    expect(req['overrides']).toEqual([{ cropId: 'crop-1', grade: 'GRADE_1', ceilingPrice: '112.00' }]);

    await tap(tree, 'pricingUpdate.bulk.toReview');
    // Step 2's Adjustment row now says what is true: each row has its own typed price.
    expect(allText(tree.root)).toContain(t('pricingUpdate.bulk.adjustmentCustom'));
    await tap(tree, 'pricingUpdate.bulk.toConfirm');
    await tap(tree, 'pricingUpdate.bulk.confirmCheck');
    await tap(tree, 'pricingUpdate.bulk.apply');
    const dialog = tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
    await act(async () => {
      await dialog!.props.onConfirm();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    const body = mutateAsync.mock.calls[0]![0] as Record<string, unknown>;
    expect(body['mode']).toBe('MANUAL');
    expect(body).not.toHaveProperty('percentHundredths');
    expect(body['items']).toEqual([
      expect.objectContaining({ cropId: 'crop-1', grade: 'GRADE_1', ceilingPrice: '112.00', source: 'MANUAL' }),
    ]);
  });

  it('BR-281: clearing an auto-ticked price unticks the row; a row ticked by hand stays ticked; the current price does not tick', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<BulkPriceUpdateScreen onBack={vi.fn()} can={superAdmin} />);
    });
    const ticked = () => allText(byTestId(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1')).includes('✓');

    // Crop-1 Grade 1's current ceiling is 100.00: typing the same price is no change, no tick.
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '100');
    expect(ticked()).toBe(false);
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '112');
    expect(ticked()).toBe(true);
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '');
    expect(ticked()).toBe(false);

    // Ticked by hand, then a price typed and cleared: the user's tick stays.
    await tap(tree, 'pricingUpdate.bulk.row.crop-1.GRADE_1');
    expect(ticked()).toBe(true);
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '112');
    await typeText(tree, 'pricingUpdate.bulk.rowInput.crop-1.GRADE_1', '');
    expect(ticked()).toBe(true);
  });
});
