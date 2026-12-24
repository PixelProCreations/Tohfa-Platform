/**
 * Farmer soil feature: the screen must never tell a farmer something that is
 * not true.
 *
 * - A failed load is an error with a Retry, not "No test history yet" / "No
 *   farm selected" (a farmer who believes they have no tests re-tests or gives
 *   up; one who sees an error retries).
 * - A hub card cannot open a child screen with an empty farm id.
 * - Profile > Soil Test's "Upload New Report" hands on the farm it resolved.
 * - A tapped record shows that record, not whatever is latest.
 * - A lab report that failed to upload is not reported as attached.
 * - Sample water sources / zone counts are never shown as the farmer's own.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import type { SoilTestRecord } from '../api/soil';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Linking: { canOpenURL: async () => true, openURL: async () => undefined },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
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
  Polygon: 'Polygon',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('@tohfa/mobile-ui', () => ({
  DocumentPreviewButton: 'DocumentPreviewButton',
  useDocumentPreview: () => ({ open: vi.fn(), openingKey: null, viewer: null }),
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
  appAlert: vi.fn(),
  EmptyState: ({ title, message, testID }: { title: string; message?: string; testID?: string }) =>
    React.createElement('Text', { testID }, message ? `${title} ${message}` : title),
  ErrorState: ({
    title,
    message,
    onRetry,
    retryTitle,
  }: {
    title?: string;
    message?: string;
    onRetry?: () => void;
    retryTitle?: string;
  }) =>
    React.createElement(
      'View',
      { testID: 'error-state' },
      title ? React.createElement('Text', null, title) : null,
      message ? React.createElement('Text', null, message) : null,
      onRetry
        ? React.createElement('TouchableOpacity', { testID: 'error-retry', onPress: onRetry }, retryTitle ?? 'Retry')
        : null,
    ),
}));

const farmsApi = vi.hoisted(() => ({
  getFarms: vi.fn(),
  getPlots: vi.fn(),
}));
const soilApi = vi.hoisted(() => ({
  listSoilTests: vi.fn(),
  getSoilHealthSummary: vi.fn(),
  getSoilTest: vi.fn(),
  createSoilTest: vi.fn(),
  getSoilReportDownloadLink: vi.fn(),
}));
const registrationApi = vi.hoisted(() => ({ signUpload: vi.fn() }));
const uploaderApi = vi.hoisted(() => ({ uploadWithResume: vi.fn() }));
vi.mock('../api/farms', () => farmsApi);
vi.mock('../api/soil', () => soilApi);
vi.mock('../api/registration', () => registrationApi);
vi.mock('../api/uploader', () => uploaderApi);
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: () => false, types: { pdf: 'pdf', images: 'images' } },
}));

import { SoilTestScreen } from '../screens/profile/SoilTestScreen';
import { SoilManagementScreen } from '../screens/farm/soil/SoilManagementScreen';
import { SoilHealthTrackerScreen } from '../screens/farm/soil/SoilHealthTrackerScreen';
import { ExportSoilReportsScreen } from '../screens/farm/soil/ExportSoilReportsScreen';
import { useSoilTestForm } from '../screens/farm/soil/uploadSoilTest/useSoilTestForm';
import { WaterContextBox } from '../screens/farm/soil/uploadSoilTest/WaterContextBox';
import { SuccessModal } from '../screens/farm/soil/uploadSoilTest/SuccessModal';
import { st } from '../screens/farm/soil/uploadSoilTest/i18n';
import { t } from '../../../i18n/farmer';

type Json = ReactTestRendererJSON | ReactTestRendererJSON[] | string | null;
function renderedText(node: Json): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  return tree;
}

function hasErrorState(tree: renderer.ReactTestRenderer): boolean {
  return tree.root.findAll((n) => n.props['testID'] === 'error-state').length > 0;
}

async function pressRetry(tree: renderer.ReactTestRenderer): Promise<void> {
  const retry = tree.root.find((n) => n.props['testID'] === 'error-retry');
  await act(async () => {
    (retry.props['onPress'] as () => void)();
  });
  await settle();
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

beforeEach(() => {
  vi.clearAllMocks();
  farmsApi.getFarms.mockResolvedValue([{ id: 'farm-1' }]);
  farmsApi.getPlots.mockResolvedValue([{ id: 'plot-1', name: 'Zone A' }]);
  soilApi.listSoilTests.mockResolvedValue([]);
  soilApi.getSoilHealthSummary.mockRejectedValue(new Error('no summary'));
});

// ── Item 1 ────────────────────────────────────────────────────────────────
describe('SoilTestScreen "Upload New Report" carries the resolved farm', () => {
  it('opened from Profile with no farmId, it passes the farm it resolved itself', async () => {
    const onNew = vi.fn();
    const tree = await mount(<SoilTestScreen onNavigateBack={() => undefined} onNavigateToNewSoilTest={onNew} />);
    const button = tree.root
      .findAllByType('TouchableOpacity' as unknown as React.ElementType)
      .find((b) => renderedText(b.children as unknown as Json).includes(t('farmer.profile.soil.uploadNewReport')));
    expect(button).toBeDefined();
    act(() => {
      (button!.props['onPress'] as () => void)();
    });
    expect(onNew).toHaveBeenCalledWith('farm-1');
  });
});

// ── Item 3 ────────────────────────────────────────────────────────────────
describe('SoilTestScreen shows the tapped record', () => {
  const latest = makeTest({ id: 'test-new', testDate: '2026-09-01', ph: 6.7 });
  const older = makeTest({ id: 'test-old', testDate: '2025-03-10', ph: 5.4, organicCarbonPct: 0.44 });

  it('with a recordId it shows that record, not the latest', async () => {
    soilApi.listSoilTests.mockResolvedValue([latest, older]);
    const tree = await mount(
      <SoilTestScreen farmId="farm-1" recordId="test-old" onNavigateBack={() => undefined} />,
    );
    const text = renderedText(tree.toJSON());
    expect(text).toContain('5.4');
    expect(text).toContain('0.44');
    const fmt = (iso: string) =>
      new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    expect(text).toContain(t('farmer.profile.soil.testedOn', { date: fmt('2025-03-10') }));
    expect(text).not.toContain(t('farmer.profile.soil.testedOn', { date: fmt('2026-09-01') }));
  });

  it('without a recordId it still shows the latest test', async () => {
    soilApi.listSoilTests.mockResolvedValue([older, latest]);
    const tree = await mount(<SoilTestScreen farmId="farm-1" onNavigateBack={() => undefined} />);
    const text = renderedText(tree.toJSON());
    expect(text).toContain('6.7');
    expect(text).not.toContain('5.4');
  });

  it('a recordId that is not among the farm tests is not silently replaced by the latest', async () => {
    soilApi.listSoilTests.mockResolvedValue([latest]);
    const tree = await mount(
      <SoilTestScreen farmId="farm-1" recordId="missing" onNavigateBack={() => undefined} />,
    );
    const text = renderedText(tree.toJSON());
    expect(text).not.toContain('6.7');
    expect(text).toContain(t('farmer.profile.soil.recordNotFound'));
  });
});

// ── Item 8: SoilTestScreen ───────────────────────────────────────────────
describe('SoilTestScreen load failure is an error with Retry, not "no tests"', () => {
  it('a failed soil-test list shows the error state and recovers on Retry', async () => {
    soilApi.listSoilTests.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<SoilTestScreen farmId="farm-1" onNavigateBack={() => undefined} />);
    let text = renderedText(tree.toJSON());
    expect(hasErrorState(tree)).toBe(true);
    expect(text).not.toContain(t('farmer.profile.soil.noTestYet'));
    expect(text).not.toContain(t('farmer.profile.soil.noHistory'));

    soilApi.listSoilTests.mockResolvedValue([makeTest()]);
    await pressRetry(tree);
    text = renderedText(tree.toJSON());
    expect(hasErrorState(tree)).toBe(false);
    expect(text).toContain('6.7');
  });
});

// ── Item 8: SoilManagementScreen ─────────────────────────────────────────
describe('SoilManagementScreen never navigates with an empty farm id', () => {
  const navProps = () => ({
    onNavigateToSoilTestRecords: vi.fn(),
    onNavigateToSoilHealthTracker: vi.fn(),
    onNavigateToSoilTypeClassification: vi.fn(),
    onNavigateToAmendments: vi.fn(),
    onNavigateToCropRotation: vi.fn(),
    onNavigateToMoistureTracking: vi.fn(),
    onNavigateToErosionConservation: vi.fn(),
    onNavigateToExportReports: vi.fn(),
    onNavigateToNewSoilTest: vi.fn(),
  });

  function pressAllButtons(tree: renderer.ReactTestRenderer): void {
    const buttons = tree.root
      .findAllByType('TouchableOpacity' as unknown as React.ElementType)
      .filter((b) => b.props['accessibilityLabel'] !== 'Go back' && b.props['testID'] !== 'error-retry');
    expect(buttons.length).toBeGreaterThanOrEqual(9);
    act(() => {
      for (const b of buttons) {
        if (!b.props['disabled']) (b.props['onPress'] as () => void)();
      }
    });
  }

  it('a failed getFarms shows an error with Retry, and no card navigates with ""', async () => {
    farmsApi.getFarms.mockRejectedValueOnce(new Error('network'));
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} />);

    expect(hasErrorState(tree)).toBe(true);
    pressAllButtons(tree);
    for (const fn of Object.values(props)) expect(fn).not.toHaveBeenCalled();

    await pressRetry(tree);
    expect(hasErrorState(tree)).toBe(false);
    pressAllButtons(tree);
    for (const fn of Object.values(props)) expect(fn).toHaveBeenCalledWith('farm-1');
  });

  it('before getFarms resolves, tapping a card does not navigate', async () => {
    farmsApi.getFarms.mockReturnValue(new Promise(() => undefined));
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} />);
    pressAllButtons(tree);
    for (const fn of Object.values(props)) expect(fn).not.toHaveBeenCalled();
  });

  it('a failed soil-test fetch is an error, not a "—" that reads as "never tested"', async () => {
    soilApi.listSoilTests.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<SoilManagementScreen {...navProps()} />);
    expect(hasErrorState(tree)).toBe(true);
  });
});

// ── Item 8: SoilHealthTrackerScreen ──────────────────────────────────────
describe('SoilHealthTrackerScreen load failure is an error, not "No test history yet"', () => {
  it('a failed test-history fetch shows the error state with Retry', async () => {
    soilApi.listSoilTests.mockRejectedValueOnce(new Error('network'));
    soilApi.getSoilHealthSummary.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<SoilHealthTrackerScreen farmId="farm-1" />);
    const text = renderedText(tree.toJSON());
    expect(hasErrorState(tree)).toBe(true);
    expect(text).not.toContain('No test history yet');

    soilApi.getSoilHealthSummary.mockResolvedValue(null);
    soilApi.listSoilTests.mockResolvedValue([makeTest({ nitrogenKgPerHa: 300 })]);
    await pressRetry(tree);
    expect(hasErrorState(tree)).toBe(false);
    expect(renderedText(tree.toJSON())).toContain('300');
  });

  it('a genuinely empty history still shows the honest empty state, not an error', async () => {
    soilApi.getSoilHealthSummary.mockResolvedValue(null);
    const tree = await mount(<SoilHealthTrackerScreen farmId="farm-1" />);
    expect(hasErrorState(tree)).toBe(false);
    expect(renderedText(tree.toJSON())).toContain('No test history yet');
  });
});

// ── Item 7b: ExportSoilReportsScreen ─────────────────────────────────────
describe('ExportSoilReportsScreen zone count is real', () => {
  function previewLine(tree: renderer.ReactTestRenderer): string {
    return renderedText(tree.toJSON()).join('\n');
  }

  it('says nothing about "3 zones" when the farm has no zones', async () => {
    farmsApi.getPlots.mockResolvedValue([]);
    const tree = await mount(<ExportSoilReportsScreen farmId="farm-1" />);
    expect(previewLine(tree)).not.toMatch(/3 zones/);
    expect(previewLine(tree)).toContain(t('farmer.soil.export.previewNoZones'));
  });

  it('does not invent a zone count when zones fail to load', async () => {
    farmsApi.getPlots.mockRejectedValue(new Error('network'));
    const tree = await mount(<ExportSoilReportsScreen farmId="farm-1" />);
    expect(previewLine(tree)).not.toMatch(/\d+ zones?/);
    expect(previewLine(tree)).toContain(t('farmer.soil.export.previewZonesUnknown'));
  });

  it('shows the real count', async () => {
    farmsApi.getPlots.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
    const tree = await mount(<ExportSoilReportsScreen farmId="farm-1" />);
    expect(previewLine(tree)).toContain(t('farmer.soil.export.previewZones', { count: 2 }));
  });
});

// ── Items 5 + 7a: Upload Soil Test form ──────────────────────────────────
type FormApi = ReturnType<typeof useSoilTestForm>;

async function mountForm(): Promise<{ api: () => FormApi }> {
  let latest!: FormApi;
  function Harness(): null {
    latest = useSoilTestForm({ farmId: 'farm-1' });
    return null;
  }
  await mount(<Harness />);
  return { api: () => latest };
}

async function fillValidForm(api: () => FormApi): Promise<void> {
  await act(async () => {
    api().patch({
      testDate: '01/09/26',
      nextDue: '01/09/27',
      organicCarbon: '0.8',
      ph: '6.5',
      ec: '0.3',
      attachedDoc: { name: 'report.pdf', size: '1 MB', uri: 'file:///report.pdf' },
    });
  });
}

describe('Upload Soil Test: a failed lab-report upload is not reported as attached', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) })));
    soilApi.createSoilTest.mockResolvedValue(makeTest({ ph: 6.5, organicCarbonPct: 0.8 }));
  });

  it('blocks the save and shows an upload error the farmer can retry', async () => {
    registrationApi.signUpload.mockRejectedValue(new Error('upload down'));
    const { api } = await mountForm();
    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });

    expect(soilApi.createSoilTest).not.toHaveBeenCalled();
    expect(api().state.savedSuccess).toBeNull();
    expect(api().state.saveError).toBe(st('error.uploadReport'));
    // The document stays attached so Save can simply be pressed again.
    expect(api().state.attachedDoc?.name).toBe('report.pdf');

    registrationApi.signUpload.mockResolvedValue({
      id: 'upload-1',
      uploadUrl: 'https://u',
      fileUrl: 'https://f',
      headers: {},
      method: 'PUT',
    });
    uploaderApi.uploadWithResume.mockResolvedValue(undefined);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith(
      'farm-1',
      'plot-1',
      expect.objectContaining({ labReportUploadId: 'upload-1' }),
    );
    expect(api().state.savedSuccess?.documentName).toBe('report.pdf');
  });
});

describe('Upload Soil Test: water sources are never a sample placeholder', () => {
  it('a farm with no water sources does not show "Borewell · Rainwater harvesting"', async () => {
    farmsApi.getFarms.mockResolvedValue([{ id: 'farm-1', waterSources: [] }]);
    const { api } = await mountForm();
    expect(api().state.waterSourcesText).not.toMatch(/Borewell|Rainwater/);
  });

  it('the form box shows "Not set" (not a sample, not a bare dash) when there are no water sources', async () => {
    const tree = await mount(<WaterContextBox waterSourcesText="" />);
    const text = renderedText(tree.toJSON());
    expect(text).toContain(st('water.notSet'));
    expect(text).not.toContain('Borewell');
    expect(text).not.toContain('—');
  });

  it('the success modal shows a dash for water source when there are none', async () => {
    const tree = await mount(
      <SuccessModal
        data={{ testDate: '01/09/26', nextDue: '01/09/27', ph: 6.5, oc: 0.8, ec: 0.3, limeStatus: '', waterSources: '' }}
        onClose={() => undefined}
      />,
    );
    const text = renderedText(tree.toJSON());
    expect(text).toContain(st('success.waterSource'));
    expect(text).toContain('—');
    expect(text.join('\n')).not.toMatch(/Borewell|Rainwater/);
  });
});
