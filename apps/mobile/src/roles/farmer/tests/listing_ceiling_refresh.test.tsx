/**
 * F1 / BR-07: Failing-first tests proving:
 * 1) DashboardScreen pull-to-refresh (widgetReloadKey bump) refetches getFairPriceCeilings for "Today's max price".
 * 2) CreateListingStep2Screen handles 422 PRICE_ABOVE_CEILING with meta.ceilingPrice by updating the hint and refetching once.
 * 3) Invalid meta values are safely ignored.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { ApiError } from '../../../shell/api/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  // Dev's farmer market card (useMarketStatus) listens to AppState; the mock must provide it.
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  FlatList: 'FlatList',
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
}));

const appAlertMock = vi.hoisted(() => vi.fn());
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Skeleton: 'Skeleton',
  Icon: 'Icon',
  appAlert: appAlertMock,
}));

vi.mock('../api/learning', () => ({
  listGroups: vi.fn().mockResolvedValue({ items: [] }),
  listArticles: vi.fn().mockResolvedValue({ items: [] }),
  listVideos: vi.fn().mockResolvedValue({ items: [] }),
  listTrainings: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock('../api/farmer', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  evalMarketBlock: () => ({ isBlocked: false, reason: null, titleKey: null, messageKey: null }),
  getMyFarmerProfile: vi.fn().mockResolvedValue({
    id: 'f1',
    tohfaFarmerId: 'F-1',
    fullName: 'Kumar',
    mobile: '9999999999',
    aadhaarLast4: '1234',
    kycStatus: 'VERIFIED',
    subscriptionTier: 'PAID',
    isMarketBlocked: false,
  }),
  getMyFarmRating: vi.fn().mockResolvedValue(null),
  getSystemConfig: vi.fn().mockResolvedValue({ certExpiryWarningDays: 30 }),
  listAllMyCertifications: vi.fn().mockResolvedValue([]),
}));

vi.mock('../api/weather', () => ({ getFarmWeather: vi.fn().mockResolvedValue(null) }));
vi.mock('../api/notifications', () => ({ listNotifications: vi.fn().mockResolvedValue({ unreadCount: 0 }) }));
vi.mock('../api/audits', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listMyAudits: vi.fn().mockResolvedValue({ items: [] }),
}));
vi.mock('../api/wallet', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMyWallet: vi.fn().mockResolvedValue({ balance: '100.00', currency: 'INR' }),
}));
vi.mock('../api/crops', () => ({
  listAllActiveFarmCrops: vi.fn().mockResolvedValue({
    items: [
      {
        crop: {
          id: 'crop-1',
          plotId: 'plot-1',
          cropMasterId: 'cm-cabbage',
          cropName: 'Cabbage',
          cropNameTa: null,
          cropIconKey: null,
          cropImageUrl: null,
          status: 'GROWING',
          plantedOn: '2026-08-01',
          expectedHarvestOn: '2026-12-20',
          actualHarvestOn: null,
          expectedYieldKg: null,
          actualYieldKg: null,
          seedVariety: null,
          seedCompany: null,
          seedQuantity: null,
          seedQuantityUnit: null,
          seedCostPaise: null,
          expectedGrade: null,
          notes: null,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: null,
        },
        plot: { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 },
      },
    ],
    plotCount: 1,
    truncated: false,
  }),
}));
vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({
  toActiveCropData: (crop: { id: string }, plot: { id: string }) => ({ cropId: crop.id, plotId: plot.id }),
}));

const listingsApi = vi.hoisted(() => ({
  getFairPriceCeilings: vi.fn(),
  createListing: vi.fn(),
  getMyListings: vi.fn(),
}));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getFairPriceCeilings: listingsApi.getFairPriceCeilings,
  createListing: listingsApi.createListing,
  getMyListings: listingsApi.getMyListings,
}));

import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import { CreateListingStep2Screen } from '../screens/listings/CreateListingStep2Screen';

function allText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  if (!Array.isArray(node.children)) return '';
  return node.children.map((c) => allText(c as ReactTestInstance | string)).join(' ');
}

beforeEach(() => {
  appAlertMock.mockReset();
  listingsApi.getMyListings.mockReset().mockResolvedValue({ items: [] });
  listingsApi.getFairPriceCeilings.mockReset();
  listingsApi.createListing.mockReset();
});

describe('F1 / BR-07: farmer ceilings refresh on dashboard pull-to-refresh & step 2 PRICE_ABOVE_CEILING', () => {
  it('BR-07: DashboardScreen refetches getFairPriceCeilings on pull-to-refresh and shows updated ceiling', async () => {
    listingsApi.getFairPriceCeilings
      .mockResolvedValueOnce({ items: [{ id: 'fp-1', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '100.00', effectiveFrom: '2026-12-01' }] })
      .mockResolvedValueOnce({ items: [{ id: 'fp-2', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '85.00', effectiveFrom: '2026-12-10' }] });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<DashboardScreen />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(listingsApi.getFairPriceCeilings).toHaveBeenCalledTimes(1);
    expect(allText(tree.root)).toContain('100');

    // Trigger ScrollView RefreshControl onRefresh
    const scrollView = tree.root.findAll((n) => n.props?.['refreshControl'] !== undefined)[0]!;
    await act(async () => {
      await scrollView.props.refreshControl.props.onRefresh();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(listingsApi.getFairPriceCeilings).toHaveBeenCalledTimes(2);
    expect(allText(tree.root)).toContain('85');
  });

  it('BR-07: CreateListingStep2Screen updates ceiling hint from meta.ceilingPrice ("95.00") on PRICE_ABOVE_CEILING, refetches once, and ignores invalid meta', async () => {
    listingsApi.getFairPriceCeilings
      .mockResolvedValueOnce({ items: [{ id: 'fp-1', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '110.00', effectiveFrom: '2026-12-01' }] })
      .mockResolvedValueOnce({ items: [{ id: 'fp-2', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '95.00', effectiveFrom: '2026-12-10' }] });

    const errWithValidMeta = new ApiError({
      type: 'about:blank',
      title: 'Price above ceiling',
      status: 422,
      code: 'PRICE_ABOVE_CEILING',
      detail: 'Exceeds ceiling',
      meta: { ceilingPrice: '95.00', attemptedPrice: '105.00' },
    });
    listingsApi.createListing.mockRejectedValueOnce(errWithValidMeta);

    const crop = { id: 'cm-cabbage', slug: 'cabbage', displayName: 'Cabbage' };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<CreateListingStep2Screen crop={crop} onBack={vi.fn()} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Pick Grade 1 via Alert callback, enter quantity 10 & price 105
    const touchables = tree.root.findAll(
      (n) => typeof n.props?.onPress === 'function' && (n.type as unknown) === 'TouchableOpacity',
    );
    const gradeBtn = touchables.find((b) => allText(b).includes('Grade') || b.props?.accessibilityLabel?.includes('Grade')) ?? touchables[1]!;
    await act(async () => {
      gradeBtn.props.onPress();
    });
    const gradeChoices = appAlertMock.mock.calls.at(-1)?.[2] as Array<{ onPress: () => void }> | undefined;
    if (gradeChoices?.[0]) {
      await act(async () => {
        gradeChoices[0]!.onPress();
      });
      await act(async () => {
        await Promise.resolve();
      });
    }

    const inputs = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    await act(async () => {
      inputs[0]?.props.onChangeText?.('10');
      inputs[1]?.props.onChangeText?.('105');
    });

    const submitBtn = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .find((b) => allText(b).toLowerCase().includes('submit') || b.props?.testID === 'createListing.submit')!;
    await act(async () => {
      await submitBtn.props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(allText(tree.root)).toContain('95.00');
    expect(listingsApi.getFairPriceCeilings).toHaveBeenCalledTimes(2);

    // Invalid meta must be ignored cleanly (no crash, hint unchanged)
    const errWithBadMeta = new ApiError({
      type: 'about:blank',
      title: 'Price above ceiling',
      status: 422,
      code: 'PRICE_ABOVE_CEILING',
      detail: 'Exceeds ceiling',
      meta: { ceilingPrice: '-10' },
    });
    listingsApi.createListing.mockRejectedValueOnce(errWithBadMeta);
    await act(async () => {
      await submitBtn.props.onPress();
    });
    expect(allText(tree.root)).toContain('95.00');
  });

  it('F9: switching grade after PRICE_ABOVE_CEILING resets stale GRADE_1 ceiling to loading and shows error when GRADE_2 fetch rejects', async () => {
    let resolveGrade2!: (val: { items: Array<{ id: string; cropId: string; grade: string; ceilingPrice: string; effectiveFrom: string }> }) => void;
    let rejectGrade2Retry!: (err: Error) => void;
    listingsApi.getFairPriceCeilings
      .mockResolvedValueOnce({ items: [{ id: 'fp-1', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '110.00', effectiveFrom: '2026-12-01' }] })
      .mockResolvedValueOnce({ items: [{ id: 'fp-1b', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '95.00', effectiveFrom: '2026-12-10' }] })
      .mockImplementationOnce(() => new Promise((res) => { resolveGrade2 = res; }))
      .mockImplementationOnce(() => new Promise((_res, rej) => { rejectGrade2Retry = rej; }));

    const errWithValidMeta = new ApiError({
      type: 'about:blank',
      title: 'Price above ceiling',
      status: 422,
      code: 'PRICE_ABOVE_CEILING',
      detail: 'Exceeds ceiling',
      meta: { ceilingPrice: '95.00', attemptedPrice: '105.00' },
    });
    listingsApi.createListing.mockRejectedValueOnce(errWithValidMeta);

    const crop = { id: 'cm-cabbage', slug: 'cabbage', displayName: 'Cabbage' };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<CreateListingStep2Screen crop={crop} onBack={vi.fn()} />);
    });

    const getGradeBtn = () =>
      tree.root
        .findAll((n) => typeof n.props?.onPress === 'function' && (n.type as unknown) === 'TouchableOpacity')
        .find((b) => allText(b).includes('Grade') || b.props?.accessibilityLabel?.includes('Grade')) ??
      tree.root.findAll((n) => typeof n.props?.onPress === 'function' && (n.type as unknown) === 'TouchableOpacity')[1]!;

    // Pick Grade 1
    await act(async () => {
      getGradeBtn().props.onPress();
    });
    const gradeChoices1 = appAlertMock.mock.calls.at(-1)?.[2] as Array<{ onPress: () => void }>;
    await act(async () => {
      gradeChoices1[0]!.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });

    const inputs = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    await act(async () => {
      inputs[0]?.props.onChangeText?.('10');
      inputs[1]?.props.onChangeText?.('105');
    });

    const submitBtn = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .find((b) => allText(b).toLowerCase().includes('submit') || b.props?.testID === 'createListing.submit')!;
    await act(async () => {
      await submitBtn.props.onPress();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(allText(tree.root)).toContain('95.00');

    // Switch to Grade 2 while Grade 2 fetch is pending -> stale Grade 1 '95.00' must NOT remain in ceiling card
    await act(async () => {
      getGradeBtn().props.onPress();
    });
    const gradeChoices2 = appAlertMock.mock.calls.at(-1)?.[2] as Array<{ onPress: () => void }>;
    await act(async () => {
      gradeChoices2[1]!.onPress();
    });
    expect(allText(tree.root)).not.toContain('95.00');

    // Resolve Grade 2 with '72.00'
    resolveGrade2({ items: [{ id: 'fp-2', cropId: 'cm-cabbage', grade: 'GRADE_2', ceilingPrice: '72.00', effectiveFrom: '2026-12-10' }] });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(allText(tree.root)).toContain('72.00');

    // Switch to Grade 3 whose fetch rejects -> error state shown (must NOT keep stale '72.00')
    await act(async () => {
      getGradeBtn().props.onPress();
    });
    const gradeChoices3 = appAlertMock.mock.calls.at(-1)?.[2] as Array<{ onPress: () => void }>;
    await act(async () => {
      gradeChoices3[2]!.onPress();
    });
    rejectGrade2Retry(new Error('network fail'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(allText(tree.root)).not.toContain('72.00');
  });
  // Drives the screen to: GRADE_1 got PRICE_ABOVE_CEILING (ceiling refreshed to 95.00), then the farmer
  // moved to GRADE_2 (ceiling 72.00), then back to GRADE_1. The 4th fetch (back on GRADE_1) is `backOnGrade1`.
  async function switchBackToGrade1(backOnGrade1: () => Promise<unknown>) {
    const ceilingRow = (grade: string, ceilingPrice: string) => ({
      items: [{ id: `fp-${grade}-${ceilingPrice}`, cropId: 'cm-cabbage', grade, ceilingPrice, effectiveFrom: '2026-12-10' }],
    });
    listingsApi.getFairPriceCeilings
      .mockResolvedValueOnce(ceilingRow('GRADE_1', '110.00'))
      .mockResolvedValueOnce(ceilingRow('GRADE_1', '95.00'))
      .mockResolvedValueOnce(ceilingRow('GRADE_2', '72.00'))
      .mockImplementationOnce(backOnGrade1);
    listingsApi.createListing.mockRejectedValueOnce(
      new ApiError({
        type: 'about:blank',
        title: 'Price above ceiling',
        status: 422,
        code: 'PRICE_ABOVE_CEILING',
        detail: 'Exceeds ceiling',
        meta: { ceilingPrice: '95.00', attemptedPrice: '105.00' },
      }),
    );

    const crop = { id: 'cm-cabbage', slug: 'cabbage', displayName: 'Cabbage' };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<CreateListingStep2Screen crop={crop} onBack={vi.fn()} />);
    });
    const flush = () =>
      act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    const pickGrade = async (index: number) => {
      const btns = tree.root.findAll(
        (n) => typeof n.props?.onPress === 'function' && (n.type as unknown) === 'TouchableOpacity',
      );
      const gradeBtn = btns.find((b) => allText(b).includes('Grade')) ?? btns[1]!;
      await act(async () => {
        gradeBtn.props.onPress();
      });
      const choices = appAlertMock.mock.calls.at(-1)?.[2] as Array<{ onPress: () => void }>;
      await act(async () => {
        choices[index]!.onPress();
      });
    };

    await pickGrade(0);
    await flush();
    const inputs = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    await act(async () => {
      inputs[0]?.props.onChangeText?.('10');
      inputs[1]?.props.onChangeText?.('105');
    });
    const submitBtn = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .find((b) => allText(b).toLowerCase().includes('submit') || b.props?.testID === 'createListing.submit')!;
    await act(async () => {
      await submitBtn.props.onPress();
    });
    await flush();
    expect(allText(tree.root)).toContain('95.00');

    await pickGrade(1);
    await flush();
    expect(allText(tree.root)).toContain('72.00');

    await pickGrade(0);
    return { tree, flush };
  }

  it('BR-07: switching back to the grade that got PRICE_ABOVE_CEILING shows loading, then that grade\'s own ceiling (not the other grade\'s)', async () => {
    let resolveBack!: (val: unknown) => void;
    const { tree, flush } = await switchBackToGrade1(() => new Promise((res) => { resolveBack = res; }));

    // Loading: GRADE_2's 72.00 must not be shown as GRADE_1's ceiling while the refetch is pending.
    expect(allText(tree.root)).not.toContain('72.00');
    expect(allText(tree.root)).not.toContain('set by admin');

    resolveBack({ items: [{ id: 'fp-g1-101', cropId: 'cm-cabbage', grade: 'GRADE_1', ceilingPrice: '101.00', effectiveFrom: '2026-12-11' }] });
    await flush();
    expect(allText(tree.root)).toContain('101.00');
    expect(allText(tree.root)).not.toContain('72.00');
  });

  it('BR-07: switching back to the grade that got PRICE_ABOVE_CEILING shows the error state, not the other grade\'s ceiling, when its refetch rejects', async () => {
    const { tree, flush } = await switchBackToGrade1(() => Promise.reject(new Error('network fail')));
    await flush();

    expect(allText(tree.root)).toContain('Could not load the ceiling');
    expect(allText(tree.root)).not.toContain('72.00');
  });
});
