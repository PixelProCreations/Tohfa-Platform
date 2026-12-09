/**
 * Profile -> Soil Test card -> "History" opens the SoilTest screen.
 *
 * Reported bug: with no soil test on record the screen said "No soil test yet"
 * and still rendered a "Latest results" section underneath -- a heading, a
 * dash per reading and the reference ranges ("Ideal 0–500 ppm"), which read as
 * numbers about the farmer's soil. With no real test there is nothing to show
 * as a result, so only the honest empty state and the upload action render.
 *
 * Second half of the same report: the History link navigated without a farm
 * id, so the screen's "Upload New Report" opened UploadNewSoilTest with an
 * empty farm and its "no farm" error.
 *
 * SoilTestScreen's data loading uses hooks, which this Node-only vitest setup
 * cannot render (duplicate React -> "reading 'useState'" of null), so the
 * stateless SoilTestScreenView and the pure wiring helpers are tested instead.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type { SoilTestRecord } from '../api/soil';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Polyline: 'Polyline',
}));

// soilRoutes imports every soil screen; only SoilTestScreen is under test, and the
// others' import graphs reach real react-native builds this Node setup cannot parse.
vi.mock('../screens/farm/soil/SoilManagementScreen', () => ({ SoilManagementScreen: 'SoilManagementScreen' }));
vi.mock('../screens/farm/soil/SoilTestRecordsScreen', () => ({ SoilTestRecordsScreen: 'SoilTestRecordsScreen' }));
vi.mock('../screens/farm/soil/SoilHealthTrackerScreen', () => ({ SoilHealthTrackerScreen: 'SoilHealthTrackerScreen' }));
vi.mock('../screens/farm/soil/SoilTypeClassificationScreen', () => ({
  SoilTypeClassificationScreen: 'SoilTypeClassificationScreen',
}));
vi.mock('../screens/farm/soil/SoilAmendmentsLogScreen', () => ({ SoilAmendmentsLogScreen: 'SoilAmendmentsLogScreen' }));
vi.mock('../screens/farm/CreateSoilAmendmentScreen', () => ({ CreateSoilAmendmentScreen: 'CreateSoilAmendmentScreen' }));
vi.mock('../screens/farm/crops/CropRotationScreen', () => ({ CropRotationScreen: 'CropRotationScreen' }));
vi.mock('../screens/farm/soil/SoilMoistureTrackingScreen', () => ({
  SoilMoistureTrackingScreen: 'SoilMoistureTrackingScreen',
}));
vi.mock('../screens/farm/soil/ErosionConservationScreen', () => ({ ErosionConservationScreen: 'ErosionConservationScreen' }));
vi.mock('../screens/farm/CreateErosionNoteScreen', () => ({ CreateErosionNoteScreen: 'CreateErosionNoteScreen' }));
vi.mock('../screens/farm/soil/ExportSoilReportsScreen', () => ({ ExportSoilReportsScreen: 'ExportSoilReportsScreen' }));
vi.mock('../screens/farm/soil/UploadNewSoilTestScreen', () => ({ UploadNewSoilTestScreen: 'UploadNewSoilTestScreen' }));

vi.mock('@tohfa/mobile-ui', () => ({
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  EmptyState: ({ title }: { title: string }) => React.createElement('Text', null, title),
}));

vi.mock('../api/farms', () => ({ getFarms: vi.fn(), getPlots: vi.fn() }));
vi.mock('../api/soil', () => ({ listSoilTests: vi.fn(), getSoilHealthSummary: vi.fn() }));

import * as soilScreen from '../screens/profile/SoilTestScreen';
import * as profileHelpers from '../screens/profile/profileSections/profileHelpers';
import { renderSoilRoute } from '../routes/soilRoutes';
import { t } from '../../../i18n/farmer';

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

function makeTest(overrides: Partial<SoilTestRecord> = {}): SoilTestRecord {
  return {
    id: 'test-1',
    plotId: 'plot-1',
    testDate: '2026-09-01',
    nextDueDate: '2027-09-01',
    organicCarbonPct: 0.81,
    ph: 6.7,
    ecDsPerM: 0.3,
    tdsPpm: null,
    nitrogenKgPerHa: null,
    phosphorusKgPerHa: null,
    potassiumKgPerHa: null,
    limeStatus: null,
    labReportUploadId: null,
    organicCarbonLabel: 'High',
    phLabel: 'Neutral',
    ecLabel: 'Normal',
    tdsLabel: null,
    nitrogenLabel: null,
    phosphorusLabel: null,
    potassiumLabel: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: null,
    ...overrides,
  };
}

/** The stateless body of the SoilTest screen; undefined until the fix exports it. */
function View(): React.ElementType {
  const view = (soilScreen as Record<string, unknown>)['SoilTestScreenView'];
  expect(view, 'SoilTestScreen.tsx must export SoilTestScreenView').toBeTypeOf('function');
  return view as React.ElementType;
}

function mountView(props: Record<string, unknown>): renderer.ReactTestRenderer {
  const Body = View();
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <Body
        tests={[]}
        healthSummary={null}
        loading={false}
        loadError={false}
        farmId="farm-1"
        onNavigateBack={() => undefined}
        {...props}
      />,
    );
  });
  return tree;
}

/** Every string the "Latest results" block renders, heading and reference ranges included. */
const LATEST_RESULTS_STRINGS = [
  t('farmer.profile.soil.sectionLatestResults'),
  t('farmer.profile.soil.idealOrganicCarbon'),
  t('farmer.profile.soil.idealPh'),
  t('farmer.profile.soil.idealEc'),
  t('farmer.profile.soil.idealNitrogen'),
  t('farmer.profile.soil.idealPhosphorus'),
  t('farmer.profile.soil.idealPotassium'),
  t('farmer.profile.soil.idealTds'),
  t('farmer.profile.soil.calcareousness'),
];

describe('Soil history screen (Profile -> Soil Test -> History)', () => {
  it('soil history shows no Latest results when there are no soil tests', () => {
    const text = renderedText(mountView({ tests: [] }).toJSON());

    // The honest empty state and the upload action are there...
    expect(text).toContain(t('farmer.profile.soil.noTestYet'));
    expect(text).toContain(t('farmer.profile.soil.noTestYetHint'));
    expect(text).toContain(t('farmer.profile.soil.uploadNewReport'));
    // ...and nothing that looks like a result: no heading, no ranges, no dash readings,
    // no trend cards, no history heading.
    for (const s of LATEST_RESULTS_STRINGS) expect(text, `rendered "${s}"`).not.toContain(s);
    expect(text).not.toContain('—');
    expect(text).not.toContain(t('farmer.profile.soil.sectionTrend'));
    expect(text).not.toContain(t('farmer.profile.soil.trendNotEnoughData'));
    expect(text).not.toContain(t('farmer.profile.soil.sectionHistory'));
  });

  it('shows Latest results when a test exists', () => {
    const text = renderedText(mountView({ tests: [makeTest()] }).toJSON());

    expect(text).toContain(t('farmer.profile.soil.sectionLatestResults'));
    expect(text).toContain('6.7');
    expect(text).toContain('0.81');
    expect(text).toContain(t('farmer.profile.soil.sectionHistory'));
    expect(text).not.toContain(t('farmer.profile.soil.noTestYet'));
  });

  it('Upload New Report opens the upload form for the farm the screen is showing', () => {
    const onUpload = vi.fn();
    const tree = mountView({ tests: [], farmId: 'farm-7', onNavigateToNewSoilTest: onUpload });
    const label = t('farmer.profile.soil.uploadNewReport');
    const [button] = tree.root
      .findAllByType('TouchableOpacity' as unknown as React.ElementType)
      .filter((b) =>
        b.findAllByType('Text' as unknown as React.ElementType).some((n) => n.props.children === label),
      );
    act(() => {
      (button!.props.onPress as () => void)();
    });
    expect(onUpload).toHaveBeenCalledWith('farm-7');
  });
});

describe('SoilTest farm resolution', () => {
  function resolve(): (farmId: string | undefined, fetchFarms: () => Promise<{ id: string }[]>) => Promise<string | null> {
    const fn = (soilScreen as Record<string, unknown>)['resolveSoilTestFarmId'];
    expect(fn, 'SoilTestScreen.tsx must export resolveSoilTestFarmId').toBeTypeOf('function');
    return fn as never;
  }

  it('uses the farm it was opened for without refetching farms', async () => {
    const fetchFarms = vi.fn();
    expect(await resolve()('farm-1', fetchFarms)).toBe('farm-1');
    expect(fetchFarms).not.toHaveBeenCalled();
  });

  it("falls back to the farmer's first farm when opened without a farm id", async () => {
    const fetchFarms = vi.fn().mockResolvedValue([{ id: 'farm-a' }, { id: 'farm-b' }]);
    expect(await resolve()('', fetchFarms)).toBe('farm-a');
    expect(await resolve()(undefined, fetchFarms)).toBe('farm-a');
  });

  it('resolves to null for a farmer with no farm, instead of querying an empty id', async () => {
    expect(await resolve()('', vi.fn().mockResolvedValue([]))).toBeNull();
  });

  it("the SoilTest route sends Upload New Report to UploadNewSoilTest with the screen's farm", () => {
    const navigate = vi.fn();
    const element = renderSoilRoute({
      screen: 'SoilTest',
      params: {},
      navigate,
      goBack: () => undefined,
    } as unknown as Parameters<typeof renderSoilRoute>[0]) as React.ReactElement<{
      onNavigateToNewSoilTest: (farmId: string) => void;
    }>;
    element.props.onNavigateToNewSoilTest('farm-9');
    expect(navigate).toHaveBeenCalledWith('UploadNewSoilTest', { farmId: 'farm-9' });
  });
});

describe('Profile Soil Test card actions', () => {
  function actions(): (args: {
    farms: readonly { id: string }[];
    onNavigateToSoilTest?: ((farmId: string) => void) | undefined;
    onNavigateToUploadSoilTest?: ((farmId: string) => void) | undefined;
    showSoilModal: () => void;
  }) => { onHistory: () => void; onUploadSoilTest: (() => void) | undefined } {
    const fn = (profileHelpers as Record<string, unknown>)['soilCardActions'];
    expect(fn, 'profileHelpers.ts must export soilCardActions').toBeTypeOf('function');
    return fn as never;
  }

  it('History tap passes the farm id', () => {
    const onNavigateToSoilTest = vi.fn();
    const { onHistory } = actions()({
      farms: [{ id: 'farm-1' }, { id: 'farm-2' }],
      onNavigateToSoilTest,
      showSoilModal: vi.fn(),
    });
    onHistory();
    expect(onNavigateToSoilTest).toHaveBeenCalledWith('farm-1');
  });

  it('History and Upload open the same farm the card summarises', () => {
    const onNavigateToSoilTest = vi.fn();
    const onNavigateToUploadSoilTest = vi.fn();
    const { onHistory, onUploadSoilTest } = actions()({
      farms: [{ id: 'farm-1' }],
      onNavigateToSoilTest,
      onNavigateToUploadSoilTest,
      showSoilModal: vi.fn(),
    });
    onHistory();
    onUploadSoilTest!();
    expect(onNavigateToUploadSoilTest).toHaveBeenCalledWith(onNavigateToSoilTest.mock.calls[0]![0]);
  });

  it('falls back to the soil modal when no History route is wired', () => {
    const showSoilModal = vi.fn();
    const { onHistory, onUploadSoilTest } = actions()({ farms: [], showSoilModal });
    onHistory();
    expect(showSoilModal).toHaveBeenCalledTimes(1);
    expect(onUploadSoilTest).toBeUndefined();
  });
});
