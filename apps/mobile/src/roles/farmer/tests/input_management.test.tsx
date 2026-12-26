/**
 * Input Management (FR-F05) used to render a hard-coded RECENT_APPLICATIONS
 * list ("Vermicompost · Carrot — ₹720", ...) and two literal reminder cards
 * ("Fertigation due — Carrot · overdue 1 day", "Pest check due — Tomato").
 * These tests pin it to the real backend:
 *   GET /farmers/me/diary/plots + GET /farmers/me/plots/:plotId/crops   (active crops, to name pest logs)
 *   GET /farmers/me/crop-inputs?limit=                                  (BR-56h farm-wide crop inputs, ONE call)
 *   GET /farms, GET /farms/:farmId/plots                                 (zones for pest data)
 *   GET /farms/:farmId/plots/:plotId/pest-treatment-logs                 (Pest Mgmt "Log now" writes here)
 *   GET /farms/:farmId/plots/:plotId/pest-treatment-reminders            (farmer-typed reminders, BR-38)
 *
 * There is no fertigation schedule/reminder source anywhere in the API, so the
 * old "Fertigation due" card must not be fabricated (BR-38: nothing invents
 * reminders on the farmer's behalf).
 *
 * Owner decision 2026-12-15 (each module is ONE topic): the "Pest Mgmt" card, the
 * "Pest check due" reminders and the pest-treatment rows moved from Input
 * Management to the Pest Management hub. The assertions that pinned them on Input
 * Management are MOVED (not deleted) into the "PestManagementScreen hub" blocks
 * below, which render the real PestManagementScreen against the same fixtures;
 * Input Management now asserts they are absent and that it makes no pest requests.
 *
 * The react-native / @tohfa/mobile-ui mocks provide only what the screen and
 * its data module actually import (no StatusBar: the screen uses ScreenStatusBar).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

vi.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  // PestManagementScreen (hub tests below) also needs StatusBar and StyleSheet.absoluteFill.
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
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
  appAlert: () => undefined,
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

// The Pest Management hub's own detection/report machinery is not under test here (only the
// pest content moved from Input Management is), so those modules are stubbed. The moved
// sections themselves read real data through `useInputApplications`, against `route()` below.
const reportForm = vi.hoisted(() => ({ setIsReportModalVisible: vi.fn() }));
vi.mock('../screens/farm/pest/pestManagement/usePestDetections', () => ({
  usePestDetections: () => ({
    // One farm: the hub shows no farm card (pest_farm_choice.test.tsx covers 2+ farms).
    farms: [{ id: 'f0000000-0000-4000-8000-000000000001', name: 'Green Acres', isPrimary: true, village: null, district: null }],
    currentFarm: { id: 'f0000000-0000-4000-8000-000000000001', name: 'Green Acres', isPrimary: true, village: null, district: null },
    resolvedFarmId: 'f0000000-0000-4000-8000-000000000001',
    selectFarm: () => false,
    farmPlotIds: [],
    plotNames: {},
    contextLoading: false,
    contextError: null,
    nextTreatmentLabel: null,
    selectedDetection: null,
    setSelectedDetection: () => undefined,
    detections: [],
    setDetections: () => undefined,
    detectionsLoading: false,
    detectionsError: null,
    filterTab: 'All',
    setFilterTab: () => undefined,
    referenceTreatments: [],
    detailTreatmentHistory: [],
    detailLoading: false,
    applyDetectionUpdate: () => Promise.resolve(),
    activeCount: 2,
    resolvedCount: 1,
    filteredDetections: [],
  }),
}));
vi.mock('../screens/farm/pest/pestManagement/useReportForm', () => ({ useReportForm: () => reportForm }));
vi.mock('../screens/farm/pest/pestManagement/ReportDetectionModal', () => ({ ReportDetectionModal: 'ReportDetectionModal' }));
vi.mock('../screens/farm/pest/pestManagement/DetectionLogView', () => ({ DetectionLogView: 'DetectionLogView' }));
vi.mock('../screens/farm/pest/pestManagement/DetectionDetailView', () => ({ DetectionDetailView: 'DetectionDetailView' }));
vi.mock('../screens/farm/pest/PestLibraryScreen', () => ({ PestLibraryScreen: 'PestLibraryScreen' }));
vi.mock('../screens/farm/pest/TreatmentScheduleScreen', () => ({ TreatmentScheduleScreen: 'TreatmentScheduleScreen' }));
vi.mock('../screens/farm/pest/WeatherRiskAnalyticsScreen', () => ({ WeatherRiskAnalyticsScreen: 'WeatherRiskAnalyticsScreen' }));

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet } };
});

import { InputManagementScreen } from '../screens/farm/crops/InputManagementScreen';
import { PestManagementScreen } from '../screens/farm/pest/PestManagementScreen';
import { formatAppliedDate } from '../screens/farm/crops/inputApplications';
import { addDaysIso, todayInKolkata } from '../screens/certifications/certificationForm';
import { t } from '../../../i18n/farmer';
import { authPalette as P, spacing } from '../theme';
import errorsEn from '../../../i18n/errors.en.json';
import errorsTa from '../../../i18n/errors.ta.json';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const FARM = 'f0000000-0000-4000-8000-000000000001';
const PLOT1 = 'p0000000-0000-4000-8000-000000000001';
const PLOT2 = 'p0000000-0000-4000-8000-000000000002';
const CARROT = 'c0000000-0000-4000-8000-000000000001';
const CABBAGE = 'c0000000-0000-4000-8000-000000000002';
/** A crop that is already HARVESTED: not in the active-crop list, but its inputs are still history. */
const BEETROOT = 'c0000000-0000-4000-8000-000000000003';

/** What the farm-wide endpoint joins on (crop_master.name, plots.name). */
const CROP_PLOT: Record<string, { cropName: string; plotName: string }> = {
  [CARROT]: { cropName: 'Carrot', plotName: 'Zone 1 — Upper Field' },
  [CABBAGE]: { cropName: 'Cabbage', plotName: 'Zone 2 — Lower Slope' },
  [BEETROOT]: { cropName: 'Beetroot', plotName: 'Zone 1 — Upper Field' },
};

function farmCrop(id: string, plotId: string, cropName: string): unknown {
  return {
    id,
    plotId,
    cropMasterId: 'm0000000-0000-4000-8000-000000000001',
    cropName,
    cropNameTa: null,
    cropIconKey: null,
    status: 'GROWING',
    plantedOn: '2026-05-01',
    expectedHarvestOn: null,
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
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: null,
  };
}

function cropInput(
  id: string,
  farmCropId: string,
  inputType: string,
  inputName: string,
  appliedOn: string,
  costInr: string | null,
): unknown {
  return {
    id,
    farmerId: 'farmer-1',
    farmCropId,
    inputType,
    inputName,
    appliedOn,
    quantity: 4,
    unit: 'KG',
    nitrogenPct: null,
    phosphorusPct: null,
    potassiumPct: null,
    applicationMethod: null,
    costInr,
    notes: null,
    createdAt: `${appliedOn}T06:00:00.000Z`,
    updatedAt: null,
  };
}

function pestLog(id: string, plotId: string, farmCropId: string | null, treatment: string, appliedOn: string): unknown {
  return {
    id,
    plotId,
    farmCropId,
    detectionId: null,
    pestLibraryId: null,
    pestName: 'Powdery Mildew',
    category: 'Disease',
    severity: 'Low',
    treatment,
    intervalDays: 12,
    phiDays: 5,
    appliedOn,
    nextApplicationDate: null,
    photoUploadId: null,
    createdAt: `${appliedOn}T07:00:00.000Z`,
    updatedAt: null,
  };
}

function reminder(id: string, plotId: string, title: string, dueDate: string, status = 'Upcoming'): unknown {
  return {
    id,
    plotId,
    detectionId: null,
    title,
    targetPest: 'Aphids',
    dueDate,
    repeatInterval: 'ONE_TIME',
    status,
    completedAt: null,
    notes: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: null,
  };
}

interface Fixture {
  carrotInputs: unknown[];
  cabbageInputs: unknown[];
  beetrootInputs: unknown[];
  plot1Logs: unknown[];
  plot2Logs: unknown[];
  plot1Reminders: unknown[];
  plot2Reminders: unknown[];
  /** GET /farmers/me/crop-inputs?nextDue=pending rows (crop inputs carrying nextApplicationDate). */
  pendingRows: unknown[];
  failPendingReminders: boolean;
  fail: boolean;
  pending: boolean;
  /** A plot whose pest-treatment logs and reminders requests fail (one zone down). */
  failPestPlot: string | null;
}

let fx: Fixture;

function defaultFixture(): Fixture {
  return {
    carrotInputs: [
      cropInput('i-verm', CARROT, 'MANURE', 'Vermicompost', '2026-07-12', '720.00'),
      cropInput('i-panch', CARROT, 'BIO_INPUT', 'Panchagavya', '2026-06-28', '1234567.89'),
    ],
    cabbageInputs: [cropInput('i-neem', CABBAGE, 'PESTICIDE', 'Neem oil spray', '2026-07-08', '0.30')],
    beetrootInputs: [],
    plot1Logs: [],
    plot2Logs: [pestLog('l-sulphur', PLOT2, CABBAGE, 'Wettable Sulphur', '2026-07-10')],
    plot1Reminders: [],
    plot2Reminders: [],
    pendingRows: [],
    failPendingReminders: false,
    fail: false,
    pending: false,
    failPestPlot: null,
  };
}

type InputRow = { id: string; farmCropId: string; appliedOn: string; createdAt: string };

/**
 * Plays GET /farmers/me/crop-inputs as the server does (BR-56h): every own crop,
 * newest appliedOn first, ties by createdAt then id, `limit` per page, an opaque
 * cursor (here: the next index), each row carrying cropName and plotName.
 */
function farmWideInputs(p: string): Promise<unknown> {
  const url = new URL(`http://x${p}`);
  const limit = Number(url.searchParams.get('limit') ?? '20');
  const start = Number(url.searchParams.get('cursor') ?? '0');
  const all = ([...fx.carrotInputs, ...fx.cabbageInputs, ...fx.beetrootInputs] as InputRow[])
    .slice()
    .sort((a, b) =>
      a.appliedOn !== b.appliedOn
        ? b.appliedOn.localeCompare(a.appliedOn)
        : a.createdAt !== b.createdAt
          ? b.createdAt.localeCompare(a.createdAt)
          : b.id.localeCompare(a.id),
    )
    .map((row) => ({ ...row, ...CROP_PLOT[row.farmCropId] }));
  const items = all.slice(start, start + limit);
  const next = start + limit < all.length ? String(start + limit) : null;
  return Promise.resolve({ items, page: { nextCursor: next, hasMore: next !== null } });
}

function route(p: string): Promise<unknown> {
  if (fx.pending) return new Promise(() => undefined);
  if (fx.fail) return Promise.reject(new Error('boom'));
  if (fx.failPestPlot !== null && p.includes(`/plots/${fx.failPestPlot}/pest-treatment-`)) {
    return Promise.reject(new Error('zone down'));
  }
  const items = (list: unknown[]) => Promise.resolve({ items: list, page: { nextCursor: null, hasMore: false } });
  if (p === '/farmers/me/diary/plots') {
    return Promise.resolve({
      items: [
        { id: PLOT1, name: 'Zone 1 — Upper Field', areaAcres: 1 },
        { id: PLOT2, name: 'Zone 2 — Lower Slope', areaAcres: 1 },
      ],
    });
  }
  if (p.startsWith(`/farmers/me/plots/${PLOT1}/crops`)) {
    return items(p.includes('status=GROWING') ? [farmCrop(CARROT, PLOT1, 'Carrot')] : []);
  }
  if (p.startsWith(`/farmers/me/plots/${PLOT2}/crops`)) {
    return items(p.includes('status=GROWING') ? [farmCrop(CABBAGE, PLOT2, 'Cabbage')] : []);
  }
  // The server's "pending next application" list (nextApplicationDate ascending, overdue included).
  if (p.includes('nextDue=pending')) {
    if (fx.failPendingReminders) return Promise.reject(new Error('reminders down'));
    return items(fx.pendingRows);
  }
  // No per-crop /farmers/me/crops/:id/inputs route here: a per-crop fan-out is a test failure.
  if (p === '/farmers/me/crop-inputs' || p.startsWith('/farmers/me/crop-inputs?')) return farmWideInputs(p);
  if (p === '/farms') return Promise.resolve({ items: [{ id: FARM, name: 'Green Acres' }] });
  if (p === `/farms/${FARM}/plots`) {
    return Promise.resolve({
      items: [
        { id: PLOT1, farmId: FARM, name: 'Zone 1 — Upper Field' },
        { id: PLOT2, farmId: FARM, name: 'Zone 2 — Lower Slope' },
      ],
    });
  }
  if (p === `/farms/${FARM}/plots/${PLOT1}/pest-treatment-logs`) return Promise.resolve({ items: fx.plot1Logs });
  if (p === `/farms/${FARM}/plots/${PLOT2}/pest-treatment-logs`) return Promise.resolve({ items: fx.plot2Logs });
  if (p === `/farms/${FARM}/plots/${PLOT1}/pest-treatment-reminders`) return Promise.resolve({ items: fx.plot1Reminders });
  if (p === `/farms/${FARM}/plots/${PLOT2}/pest-treatment-reminders`) return Promise.resolve({ items: fx.plot2Reminders });
  return Promise.reject(new Error(`unexpected path ${p}`));
}

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}

function textOf(tree: renderer.ReactTestRenderer): string {
  return renderedText(tree.toJSON()).join('');
}

/** Joined text of the <Text> carrying `testID`, nested <Text> children included. */
function textById(tree: renderer.ReactTestRenderer, testID: string): string {
  const node = tree.root.findByProps({ testID });
  const flat = (v: unknown): string => {
    if (Array.isArray(v)) return v.map(flat).join('');
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (React.isValidElement(v)) return flat((v.props as { children?: unknown }).children);
    return '';
  };
  return flat(node.props.children);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

interface MountProps {
  onNavigateToLogFertigation?: (crop?: unknown) => void;
  onNavigateToLogFertigationFor?: (target: { farmCropId: string; cropName: string; inputName: string }) => void;
  onNavigateToFullHistory?: () => void;
  onNavigateToPestManagement?: () => void;
}

async function mount(props: MountProps = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<InputManagementScreen onBack={() => undefined} {...props} />);
  });
  await settle();
  return tree;
}

async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.findByProps({ testID });
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

interface PestMountProps {
  onNavigateToLogPestTreatment?: (context?: unknown) => void;
}

/** The real Pest Management screen (hub view), where the pest content now lives. */
async function mountPest(props: PestMountProps = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PestManagementScreen onBack={() => undefined} {...props} />);
  });
  await settle();
  return tree;
}

function pestRowIds(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => typeof n.props.testID === 'string' && /^pestHub\.app\.[^.]+:[^.]+$/.test(n.props.testID))
    .map((n) => n.props.testID as string);
}

function pestCalls(): string[] {
  return apiGet.mock.calls
    .map((c) => c[0] as string)
    .filter((p) => p === '/farms' || p.includes('/plots') || p.includes('pest-treatment'));
}

function inputCalls(): string[] {
  // The reminders' own request (nextDue=pending) is counted by pendingCalls(), not here.
  return apiGet.mock.calls
    .map((c) => c[0] as string)
    .filter((p) => (p.includes('/inputs') || p.includes('/crop-inputs')) && !p.includes('nextDue=pending'));
}

function pendingCalls(): string[] {
  return apiGet.mock.calls.map((c) => c[0] as string).filter((p) => p.includes('nextDue=pending'));
}

/** A pending row as GET /farmers/me/crop-inputs?nextDue=pending returns it. */
function pendingRow(id: string, farmCropId: string, inputName: string, nextApplicationDate: string): unknown {
  return {
    ...(cropInput(id, farmCropId, 'FERTIGATION', inputName, '2026-07-01', null) as Record<string, unknown>),
    nextApplicationDate,
    ...CROP_PLOT[farmCropId],
  };
}

function appRowIds(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => typeof n.props.testID === 'string' && /^inputMgmt\.app\.[^.]+:[^.]+$/.test(n.props.testID))
    .map((n) => n.props.testID as string);
}

beforeEach(() => {
  apiGet.mockReset();
  fx = defaultFixture();
  apiGet.mockImplementation((p: string) => route(p));
});

describe('InputManagementScreen — Dev copy and layout are unchanged', () => {
  it('renders the Dev header, the Fertigation card and section copy exactly (line break included)', async () => {
    const tree = await mount();
    const text = textOf(tree);
    // The spec code label (FR-F05) is no longer shown (owner request).
    expect(text).not.toContain('FR-F05');
    for (const s of [
      'Input Management',
      'Fertigation & crop inputs',
      'Fertigation',
      'Log a nutrient\napplication',
      'Log now',
      'UPCOMING REMINDERS',
      'RECENT APPLICATIONS',
      'Full history',
      'View full history',
    ]) {
      expect(text, s).toContain(s);
    }
    expect(tree.root.findByProps({ testID: 'inputMgmt.logFertigation' }).props.accessibilityLabel).toBe(
      'Fertigation, Log a nutrient application',
    );
    expect(tree.root.findByProps({ testID: 'inputMgmt.back' }).props.accessibilityLabel).toBe('Go back');
  });

  it('the Pest Mgmt card is no longer on Input Management (moved to the Pest Management hub)', async () => {
    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.logPest' }).length).toBe(0);
    const text = textOf(tree);
    expect(text).not.toContain('Pest Mgmt');
    expect(text).not.toContain('Fertigation & pest treatments');
  });

  it('a link under the cards opens Pest Management, where pest treatments now live', async () => {
    const onNavigateToPestManagement = vi.fn();
    const tree = await mount({ onNavigateToPestManagement });
    expect(textById(tree, 'inputMgmt.pestMovedLink')).toBe(t('farmer.inputManagement.pestMovedLink'));
    const link = tree.root.findByProps({ testID: 'inputMgmt.pestMovedLink' });
    expect(link.props.accessibilityLabel).toBe(t('farmer.inputManagement.pestMovedLink.a11y'));
    expect(textOf(tree)).toContain(t('farmer.inputManagement.pestMovedLink'));
    await press(tree, 'inputMgmt.pestMovedLink');
    expect(onNavigateToPestManagement).toHaveBeenCalledTimes(1);
  });

  it('renders the Fertigation card as a compact single row with no large fixed minHeight', async () => {
    const tree = await mount();
    const card = tree.root.findByProps({ testID: 'inputMgmt.logFertigation' });
    // StyleSheet is mocked without flatten in this file, so merge the style array by hand.
    const flat = Object.assign(
      {},
      ...([] as Array<Record<string, unknown>>).concat(card.props.style as Array<Record<string, unknown>>),
    ) as { flexDirection?: string; minHeight?: number };
    expect(flat.flexDirection).toBe('row');
    expect(flat.minHeight ?? 0).toBeLessThanOrEqual(88);
  });

  it('pins the scroll bottom padding to spacing tokens (no oversized blank area under the last item)', () => {
    const read = (rel: string): string =>
      fs.readFileSync(path.resolve(__dirname, rel), 'utf8').replace(/\r\n/g, '\n');
    // Input Management: was 40, now spacing.xl (24).
    expect(read('../screens/farm/crops/InputManagementScreen.tsx')).toMatch(
      /scrollContent: \{\n\s+paddingBottom: spacing\.xl,/,
    );
    // Pest hub / detection log: was 90, now spacing.pageMargin (80), still clears the 62dp floating CTA.
    const pestStyles = read('../screens/farm/pest/pestManagement/styles.ts');
    expect(pestStyles).toMatch(/hubScrollContent: \{[^}]*paddingBottom: spacing\.pageMargin,/);
    expect(pestStyles).toMatch(/logScrollContent: \{[^}]*paddingBottom: spacing\.pageMargin,/);
    expect(spacing.xl).toBe(24);
    expect(spacing.pageMargin).toBeGreaterThanOrEqual(16 + 46);
  });

  it('keeps every Dev style value (back button 42, card radius 18, icon circle 38, lineHeight 16)', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../screens/farm/crops/InputManagementScreen.tsx'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    expect(source).toMatch(/backButton: \{\n\s+width: 42,\n\s+height: 42,\n\s+borderRadius: 21,/);
    expect(source).toMatch(/topCard: \{\n\s+flexDirection: 'row',\n\s+alignItems: 'center',\n\s+borderRadius: 18,/);
    expect(source).toMatch(/cardIconCircle: \{\n\s+width: 38,\n\s+height: 38,/);
    expect(source).toMatch(/cardSubtitle: \{\n\s+fontSize: typography.bodySmall,\n\s+lineHeight: 16,/);
    expect(source).toMatch(/recentListCard: \{\n\s+backgroundColor: P.white,\n\s+borderRadius: 18,/);
    expect(source).not.toContain('absoluteFillObject');
    expect(source).not.toMatch(/<StatusBar\b/);
  });
});

describe('InputManagementScreen — recent applications (BR-56)', () => {
  it('shows a loading state and none of the old hard-coded rows while loading', async () => {
    fx.pending = true;
    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.loading' }).length).toBe(1);
    const text = textOf(tree);
    expect(text).not.toContain('Trichoderma');
    expect(text).not.toContain('Bone meal');
    expect(text).not.toContain('₹720');
  });

  it('BR-56: maps crop inputs into one newest-first list (name, crop, date, type, icon); pest rows are not here', async () => {
    const tree = await mount();
    const text = textOf(tree);
    expect(text).not.toContain('Trichoderma');
    expect(text).not.toContain('Bone meal');

    // ONE farm-wide request (BR-56h) for the first page, never a per-crop fan-out.
    expect(inputCalls()).toEqual(['/farmers/me/crop-inputs?limit=5']);

    // The PESTICIDE crop input (i-neem) and the pest treatment log (l-sulphur) moved to the
    // Pest Management hub's RECENT TREATMENTS (asserted there, below).
    expect(appRowIds(tree)).toEqual([
      'inputMgmt.app.cropInput:i-verm',
      'inputMgmt.app.cropInput:i-panch',
    ]);
    expect(text).not.toContain('Neem oil spray');
    expect(text).not.toContain('Wettable Sulphur');

    expect(textById(tree, 'inputMgmt.app.cropInput:i-verm.title')).toBe('Vermicompost · Carrot');
    expect(textById(tree, 'inputMgmt.app.cropInput:i-verm.subtitle')).toBe(
      `12 ${t('farmer.audits.monthShort.jul')} · ${t('farmer.inputManagement.type.fertigation')}`,
    );

    // Icon picked from the API's inputType.
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-verm.icon.organic' }).length).toBe(1);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-panch.icon.leaf' }).length).toBe(1);
  });

  it('makes no pest requests at all (no zones, pest logs, reminders or active-crop lookups)', async () => {
    await mount();
    expect(pestCalls()).toEqual([]);
  });

  it('BR-56f: renders costInr exactly via Money (integer paise) — no float drift, Indian grouping', async () => {
    const tree = await mount();
    expect(textById(tree, 'inputMgmt.app.cropInput:i-verm.cost')).toBe('₹720.00');
    expect(textById(tree, 'inputMgmt.app.cropInput:i-panch.cost')).toBe('₹12,34,567.89');
    // i-neem (₹0.30) and the pest log's no-cost placeholder are asserted on the Pest hub below.
  });

  it('BR-56f: a missing or malformed costInr renders the no-cost placeholder, never NaN', async () => {
    fx.carrotInputs = [
      cropInput('i-null', CARROT, 'FERTILIZER', 'Bone meal', '2026-07-01', null),
      cropInput('i-bad', CARROT, 'OTHER', 'Mystery', '2026-06-30', '12.345'),
    ];
    const tree = await mount();
    expect(textById(tree, 'inputMgmt.app.cropInput:i-null.cost')).toBe(t('farmer.inputManagement.noCost'));
    expect(textById(tree, 'inputMgmt.app.cropInput:i-bad.cost')).toBe(t('farmer.inputManagement.noCost'));
    expect(textOf(tree)).not.toContain('NaN');
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-null.icon.flask' }).length).toBe(1);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-bad.icon.seedling' }).length).toBe(1);
  });

  it('shows only the 5 newest applications', async () => {
    fx.carrotInputs = ['01', '02', '03', '04', '05', '06'].map((d) =>
      cropInput(`i-${d}`, CARROT, 'MANURE', `Input ${d}`, `2026-07-${d}`, '10.00'),
    );
    fx.cabbageInputs = [];
    fx.plot2Logs = [];
    const tree = await mount();
    // The server is asked for exactly the 5 rows the section shows.
    expect(inputCalls()).toEqual(['/farmers/me/crop-inputs?limit=5']);
    expect(appRowIds(tree).length).toBe(5);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-06' }).length).toBe(1);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-02' }).length).toBe(1);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.app.cropInput:i-01' }).length).toBe(0);
  });

  it('BR-56h: an input on a HARVESTED crop (no longer in the active list) still shows, named from the endpoint', async () => {
    fx.beetrootInputs = [cropInput('i-beet', BEETROOT, 'MANURE', 'Farmyard manure', '2026-07-15', '80.00')];
    const tree = await mount();
    expect(textById(tree, 'inputMgmt.app.cropInput:i-beet.title')).toBe('Farmyard manure · Beetroot');
    expect(textById(tree, 'inputMgmt.app.cropInput:i-beet.cost')).toBe('₹80.00');
    expect(appRowIds(tree)[0]).toBe('inputMgmt.app.cropInput:i-beet');
    expect(inputCalls().some((p) => p.includes(`/crops/${BEETROOT}/`))).toBe(false);
  });

  it('shows an empty state when nothing has been applied yet', async () => {
    fx.carrotInputs = [];
    fx.cabbageInputs = [];
    fx.plot2Logs = [];
    const tree = await mount();
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.empty' }).length).toBe(1);
    const empty = tree.root.findByType('EmptyState' as unknown as React.ElementType);
    expect(empty.props.title).toBe(t('farmer.inputManagement.recent.emptyInputs'));
    expect(appRowIds(tree)).toEqual([]);
  });

  it('shows an error with Retry, and Retry refetches', async () => {
    fx.fail = true;
    const tree = await mount();
    // Two sections read the API (recent applications, upcoming reminders), so two errors show;
    // this test is about the recent-applications one.
    const error = tree.root
      .findAllByType('ErrorState' as unknown as React.ElementType)
      .find((n) => n.props.message === t('farmer.inputManagement.loadError'))!;
    expect(error).toBeDefined();
    expect(textOf(tree)).not.toContain('Vermicompost');

    fx.fail = false;
    const before = inputCalls().length;
    await act(async () => {
      (error.props as { onRetry: () => void }).onRetry();
    });
    await settle();
    expect(inputCalls().length).toBeGreaterThan(before);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.error' }).length).toBe(0);
    expect(textOf(tree)).toContain('Vermicompost');
  });

  it("a zone's pest data failing cannot affect Input Management: it shows its rows and no partial-data note", async () => {
    // The partial-data note moved to the Pest Management hub with the pest data (asserted there).
    fx.failPestPlot = PLOT1;
    const tree = await mount();
    expect(tree.root.findAllByType('ErrorState' as unknown as React.ElementType).length).toBe(0);
    expect(appRowIds(tree)).toEqual(['inputMgmt.app.cropInput:i-verm', 'inputMgmt.app.cropInput:i-panch']);
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.partial' }).length).toBe(0);
  });

  it('pull-to-refresh refetches and keeps the list on screen', async () => {
    const tree = await mount();
    type RefreshProps = { refreshing: boolean; onRefresh: () => void };
    const refreshProps = (): RefreshProps => {
      const scroll = tree.root.find((n) => n.props.refreshControl !== undefined);
      return (scroll.props.refreshControl as React.ReactElement<RefreshProps>).props;
    };
    expect(refreshProps().refreshing).toBe(false);
    const before = inputCalls().length;

    fx.carrotInputs = [
      cropInput('i-new', CARROT, 'FERTILIZER', 'Bone meal', '2026-07-20', '525.00'),
      ...fx.carrotInputs,
    ];
    await act(async () => {
      refreshProps().onRefresh();
    });
    await settle();

    expect(inputCalls().length).toBe(before * 2);
    expect(refreshProps().refreshing).toBe(false);
    expect(textOf(tree)).toContain('Bone meal');
    expect(textOf(tree)).toContain('Vermicompost');
  });

  it('BR-56: after a fertigation is logged and the farmer returns, the list shows the new application', async () => {
    // App.tsx's LogFertigation onSave is goBack('InputManagement'), which
    // mounts this screen again — the fresh mount must refetch, not reuse data.
    const onNavigateToLogFertigation = vi.fn();
    const first = await mount({ onNavigateToLogFertigation });
    await press(first, 'inputMgmt.logFertigation');
    expect(onNavigateToLogFertigation).toHaveBeenCalledWith(null);
    act(() => first.unmount());

    // The POST from LogFertigationScreen landed server-side.
    fx.carrotInputs = [
      cropInput('i-logged', CARROT, 'MANURE', 'Jeevamrutha', '2026-07-21', '150.50'),
      ...fx.carrotInputs,
    ];
    const second = await mount();
    expect(textById(second, 'inputMgmt.app.cropInput:i-logged.title')).toBe('Jeevamrutha · Carrot');
    expect(textById(second, 'inputMgmt.app.cropInput:i-logged.cost')).toBe('₹150.50');
  });

  it('Full history and View full history both open the history screen', async () => {
    const onNavigateToFullHistory = vi.fn();
    const tree = await mount({ onNavigateToFullHistory });
    await press(tree, 'inputMgmt.fullHistoryLink');
    await press(tree, 'inputMgmt.viewFullHistory');
    expect(onNavigateToFullHistory).toHaveBeenCalledTimes(2);
  });
});

describe('InputManagementScreen — upcoming reminders (BR-38)', () => {
  const reminderIds = (tree: renderer.ReactTestRenderer): string[] =>
    tree.root
      .findAll((n) => typeof n.props.testID === 'string' && /^inputMgmt\.reminder\.[^.]+$/.test(n.props.testID))
      .map((n) => n.props.testID as string);

  it('BR-38: with nothing pending there is no reminder card, only the honest empty line, and the old "not available" note is gone', async () => {
    const tree = await mount();
    expect(pendingCalls()).toEqual(['/farmers/me/crop-inputs?limit=100&nextDue=pending']);
    expect(reminderIds(tree)).toEqual([]);
    expect(textById(tree, 'inputMgmt.reminders.empty')).toBe(t('farmer.inputManagement.fertReminders.empty'));
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.reminders.fertigationUnavailable' }).length).toBe(0);
    expect(textOf(tree)).not.toContain(t('farmer.inputManagement.reminders.fertigationUnavailable'));
  });

  it('BR-38: upcoming and overdue reminders come only from the server rows the farmer set a next date on (India-day math)', async () => {
    const today = todayInKolkata();
    fx.pendingRows = [
      pendingRow('n-late', CARROT, 'Vermicompost', addDaysIso(today, -3)),
      pendingRow('n-soon', CABBAGE, 'Panchagavya', addDaysIso(today, 5)),
    ];
    const tree = await mount();
    expect(reminderIds(tree)).toEqual(['inputMgmt.reminder.n-late', 'inputMgmt.reminder.n-soon']);

    expect(textById(tree, 'inputMgmt.reminder.n-late.title')).toBe('Vermicompost');
    expect(textById(tree, 'inputMgmt.reminder.n-late.line')).toBe(
      `Carrot · ${t('farmer.inputManagement.fertReminder.overdueDays', { count: 3 })}`,
    );
    expect(textById(tree, 'inputMgmt.reminder.n-late.line')).toContain('Overdue by 3 days');
    const lateLine = tree.root.findByProps({ testID: 'inputMgmt.reminder.n-late.line' });
    expect(JSON.stringify(lateLine.props.style)).toContain(P.twOrange700);

    expect(textById(tree, 'inputMgmt.reminder.n-soon.title')).toBe('Panchagavya');
    const soonDate = addDaysIso(today, 5);
    expect(textById(tree, 'inputMgmt.reminder.n-soon.line')).toBe(
      `Cabbage · ${t('farmer.inputManagement.fertReminder.dueOn', { date: formatAppliedDate(soonDate) })}`,
    );
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.reminders.empty' }).length).toBe(0);
  });

  it('a next date today reads "Due today"; one day late reads "Overdue by 1 day"', async () => {
    const today = todayInKolkata();
    fx.pendingRows = [
      pendingRow('n-one', CARROT, 'Jeevamrutha', addDaysIso(today, -1)),
      pendingRow('n-today', CABBAGE, 'Panchagavya', today),
    ];
    const tree = await mount();
    expect(textById(tree, 'inputMgmt.reminder.n-one.line')).toContain('Overdue by 1 day');
    expect(textById(tree, 'inputMgmt.reminder.n-today.line')).toContain('Due today');
  });

  it("'Log now' on a reminder opens Log Fertigation for that reminder's crop and input", async () => {
    const today = todayInKolkata();
    fx.pendingRows = [pendingRow('n-soon', CABBAGE, 'Panchagavya', addDaysIso(today, 5))];
    const onNavigateToLogFertigationFor = vi.fn();
    const tree = await mount({ onNavigateToLogFertigationFor });
    await press(tree, 'inputMgmt.reminder.n-soon.logNow');
    expect(onNavigateToLogFertigationFor).toHaveBeenCalledWith({
      farmCropId: CABBAGE,
      cropName: 'Cabbage',
      inputName: 'Panchagavya',
    });
  });

  it('a failed reminders request shows an error with Retry (not an empty list), and Retry refetches only it', async () => {
    fx.failPendingReminders = true;
    const tree = await mount();
    const error = tree.root
      .findAllByType('ErrorState' as unknown as React.ElementType)
      .find((n) => n.props.message === t('farmer.inputManagement.fertReminders.loadError'))!;
    expect(error).toBeDefined();
    expect(tree.root.findAllByProps({ testID: 'inputMgmt.reminders.empty' }).length).toBe(0);
    // The recent applications are unaffected.
    expect(textOf(tree)).toContain('Vermicompost');

    fx.failPendingReminders = false;
    fx.pendingRows = [pendingRow('n-soon', CABBAGE, 'Panchagavya', addDaysIso(todayInKolkata(), 2))];
    const before = pendingCalls().length;
    await act(async () => {
      (error.props as { onRetry: () => void }).onRetry();
    });
    await settle();
    expect(pendingCalls().length).toBe(before + 1);
    expect(reminderIds(tree)).toEqual(['inputMgmt.reminder.n-soon']);
  });

  it('pest reminders ("Pest check due") are no longer on Input Management (moved to the Pest hub)', async () => {
    const today = todayInKolkata();
    fx.plot2Reminders = [reminder('r-late', PLOT2, 'Re-check for aphids', addDaysIso(today, -1))];
    const tree = await mount();
    expect(reminderIds(tree)).toEqual([]);
    expect(textOf(tree)).not.toContain('Re-check for aphids');
    expect(textOf(tree)).not.toContain('Pest check due');
  });

  it('the reminders code holds no invented schedule or interval', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/farm/crops/inputApplications.ts'), 'utf8');
    expect(src).not.toMatch(/intervalDays|repeatEvery|addDaysIso/);
  });
});

describe('PestManagementScreen hub — pest content moved from Input Management', () => {
  it("renders the 'Report a pest' and 'Log a treatment' buttons above the summary tiles and FEATURES", async () => {
    const tree = await mountPest();
    const text = textOf(tree);
    expect(textById(tree, 'pestHub.reportPest')).toBe(t('farmer.pestManagement.hub.reportPest'));
    expect(textById(tree, 'pestHub.logTreatment')).toBe(t('farmer.pestManagement.hub.logTreatment'));
    expect(text).toContain(t('farmer.pestManagement.hub.reportPest'));
    expect(text).toContain(t('farmer.pestManagement.hub.logTreatment'));
    // Moved from inputMgmt.logPest: the old card's "Log a pest treatment" is the button's label.
    expect(tree.root.findByProps({ testID: 'pestHub.logTreatment' }).props.accessibilityLabel).toBe(
      'Log a pest treatment',
    );
    // Order: buttons, then the three tiles, then FEATURES (and the floating Report Detection CTA stays).
    const iReport = text.indexOf(t('farmer.pestManagement.hub.reportPest'));
    const iTiles = text.indexOf(t('farmer.pestManagement.hub.activeDetections'));
    const iFeatures = text.indexOf(t('farmer.pestManagement.hub.features'));
    expect(iReport).toBeGreaterThan(-1);
    expect(iReport).toBeLessThan(iTiles);
    expect(iTiles).toBeLessThan(iFeatures);
    for (const key of [
      'farmer.pestManagement.hub.nextTreatment',
      'farmer.pestManagement.hub.resolved',
      'farmer.pestManagement.hub.detectionLogTitle',
      'farmer.pestManagement.hub.libraryTitle',
      'farmer.pestManagement.hub.scheduleTitle',
      'farmer.pestManagement.hub.weatherTitle',
      'farmer.pestManagement.reportDetection',
    ] as const) {
      expect(text, key).toContain(t(key));
    }
  });

  it("'Log a treatment' opens Log Pest Treatment with no zone (as the old Pest Mgmt card did)", async () => {
    const onNavigateToLogPestTreatment = vi.fn();
    const tree = await mountPest({ onNavigateToLogPestTreatment });
    await press(tree, 'pestHub.logTreatment');
    expect(onNavigateToLogPestTreatment).toHaveBeenCalledTimes(1);
    expect(onNavigateToLogPestTreatment).toHaveBeenCalledWith();
  });

  it("'Report a pest' opens the existing Report Detection modal", async () => {
    reportForm.setIsReportModalVisible.mockClear();
    const tree = await mountPest();
    await press(tree, 'pestHub.reportPest');
    expect(reportForm.setIsReportModalVisible).toHaveBeenCalledWith(true);
  });

  it('BR-56: RECENT TREATMENTS lists the pest-kind rows newest first (name, crop, date, type, icon)', async () => {
    const tree = await mountPest();
    // Moved from Input Management's RECENT APPLICATIONS.
    expect(pestRowIds(tree)).toEqual(['pestHub.app.pestLog:l-sulphur', 'pestHub.app.cropInput:i-neem']);
    // PESTICIDE crop inputs and pest treatment logs are both "Pest treatment" (Dev's category copy).
    expect(textById(tree, 'pestHub.app.cropInput:i-neem.subtitle')).toBe('8 Jul · Pest treatment');
    expect(textById(tree, 'pestHub.app.cropInput:i-neem.title')).toBe('Neem oil spray · Cabbage');
    expect(textById(tree, 'pestHub.app.pestLog:l-sulphur.title')).toBe('Wettable Sulphur · Cabbage');
    expect(textById(tree, 'pestHub.app.pestLog:l-sulphur.subtitle')).toBe('10 Jul · Pest treatment');
    expect(tree.root.findAllByProps({ testID: 'pestHub.app.cropInput:i-neem.icon.pest' }).length).toBe(1);
    expect(tree.root.findAllByProps({ testID: 'pestHub.app.pestLog:l-sulphur.icon.pest' }).length).toBe(1);
    // Fertigation-kind rows are not on the Pest hub.
    expect(textOf(tree)).not.toContain('Vermicompost');
    // Crop inputs: ONE farm-wide request, using the endpoint's own inputType filter.
    expect(inputCalls()).toEqual(['/farmers/me/crop-inputs?limit=5&inputType=PESTICIDE']);
  });

  it('BR-56f: renders costInr exactly via Money; a pest treatment log shows the no-cost placeholder', async () => {
    const tree = await mountPest();
    expect(textById(tree, 'pestHub.app.cropInput:i-neem.cost')).toBe('₹0.30');
    // A pest treatment log has no cost field in the API; it is not invented.
    expect(textById(tree, 'pestHub.app.pestLog:l-sulphur.cost')).toBe(t('farmer.inputManagement.noCost'));
  });

  it('shows a loading state while loading, an empty state when no pest treatment exists', async () => {
    fx.pending = true;
    const loading = await mountPest();
    expect(loading.root.findAllByProps({ testID: 'pestHub.recent.loading' }).length).toBe(1);
    act(() => loading.unmount());

    fx.pending = false;
    fx.cabbageInputs = [];
    fx.plot2Logs = [];
    const tree = await mountPest();
    expect(tree.root.findAllByProps({ testID: 'pestHub.recent.empty' }).length).toBe(1);
    const empty = tree.root.findByType('EmptyState' as unknown as React.ElementType);
    expect(empty.props.title).toBe(t('farmer.pestManagement.hub.recentEmpty'));
    expect(pestRowIds(tree)).toEqual([]);
  });

  it('shows an error with Retry, and Retry refetches', async () => {
    fx.fail = true;
    const tree = await mountPest();
    const error = tree.root.findByType('ErrorState' as unknown as React.ElementType);
    expect(error.props.message).toBe(t('farmer.pestManagement.hub.recentLoadError'));
    fx.fail = false;
    await act(async () => {
      (error.props as { onRetry: () => void }).onRetry();
    });
    await settle();
    expect(tree.root.findAllByType('ErrorState' as unknown as React.ElementType).length).toBe(0);
    expect(textOf(tree)).toContain('Wettable Sulphur');
  });

  it("one zone's pest data failing does not fail the hub: the rest shows, with a partial-data note", async () => {
    fx.failPestPlot = PLOT1;
    fx.plot2Reminders = [reminder('r-p2', PLOT2, 'Spray neem', addDaysIso(todayInKolkata(), 2))];
    const tree = await mountPest();

    expect(tree.root.findAllByType('ErrorState' as unknown as React.ElementType).length).toBe(0);
    // The healthy zone's pest log and reminder, and the PESTICIDE crop input, are all still shown.
    expect(pestRowIds(tree)).toEqual(['pestHub.app.pestLog:l-sulphur', 'pestHub.app.cropInput:i-neem']);
    expect(tree.root.findAllByProps({ testID: 'pestHub.reminder.r-p2' }).length).toBe(1);
    // ...and the farmer is told some of it is missing.
    expect(textById(tree, 'pestHub.partial')).toBe(t('farmer.inputManagement.partial'));
  });

  it('shows no partial-data note when every zone loaded', async () => {
    const tree = await mountPest();
    expect(tree.root.findAllByProps({ testID: 'pestHub.partial' }).length).toBe(0);
  });

  it('passes the abort signal to GET /farms and GET /farms/:farmId/plots', async () => {
    await mountPest();
    const signalFor = (p: string) => apiGet.mock.calls.find((c) => c[0] === p)?.[1];
    expect(signalFor('/farms')).toBeInstanceOf(AbortSignal);
    expect(signalFor(`/farms/${FARM}/plots`)).toBeInstanceOf(AbortSignal);
  });

  it('pull-to-refresh on the hub refetches the moved sections and keeps them on screen', async () => {
    const tree = await mountPest();
    type RefreshProps = { refreshing: boolean; onRefresh: () => void };
    const refreshProps = (): RefreshProps => {
      const scroll = tree.root.find((n) => n.props.refreshControl !== undefined);
      return (scroll.props.refreshControl as React.ReactElement<RefreshProps>).props;
    };
    const before = inputCalls().length;
    fx.plot1Logs = [pestLog('l-new', PLOT1, CARROT, 'Bordeaux mixture', '2026-07-20')];
    await act(async () => {
      refreshProps().onRefresh();
    });
    await settle();
    expect(inputCalls().length).toBe(before * 2);
    expect(refreshProps().refreshing).toBe(false);
    expect(textOf(tree)).toContain('Bordeaux mixture');
    expect(textOf(tree)).toContain('Wettable Sulphur');
  });
});

describe('PestManagementScreen hub — upcoming pest checks (BR-38, moved from Input Management)', () => {
  it('BR-38: renders only farmer-created pest treatment reminders, soonest first, with zone and due label', async () => {
    const today = todayInKolkata();
    fx.plot2Reminders = [
      reminder('r-today', PLOT2, 'Spray neem', today),
      reminder('r-late', PLOT2, 'Re-check for aphids', addDaysIso(today, -1)),
      reminder('r-done', PLOT2, 'Old check', addDaysIso(today, -10), 'Completed'),
    ];
    fx.plot1Reminders = [reminder('r-later', PLOT1, 'Inspect leaves', addDaysIso(today, 3))];
    const tree = await mountPest();

    const cards = tree.root
      .findAll((n) => typeof n.props.testID === 'string' && /^pestHub\.reminder\.r-[a-z]+$/.test(n.props.testID))
      .map((n) => n.props.testID as string);
    expect(cards).toEqual(['pestHub.reminder.r-late', 'pestHub.reminder.r-today', 'pestHub.reminder.r-later']);

    expect(textById(tree, 'pestHub.reminder.r-late.title')).toBe(
      t('farmer.inputManagement.reminder.pestTitle', { title: 'Re-check for aphids' }),
    );
    // Overdue: Dev's orange line with the bold overdue span; otherwise Dev's grey line.
    expect(textById(tree, 'pestHub.reminder.r-late.zone')).toBe('Zone 2 — Lower Slope · overdue 1 day');
    expect(tree.root.findByProps({ testID: 'pestHub.reminder.r-late.zone' }).props.style.color).toBe(P.twOrange700);
    expect(textById(tree, 'pestHub.reminder.r-today.zone')).toBe('Zone 2 — Lower Slope · due today');
    expect(tree.root.findByProps({ testID: 'pestHub.reminder.r-today.zone' }).props.style.color).toBe(P.twGray500);
    expect(textById(tree, 'pestHub.reminder.r-later.zone')).toBe(
      `Zone 1 — Upper Field · ${t('farmer.inputManagement.reminder.dueInDays', { count: 3 })}`,
    );

    // The old literal cards are gone.
    const text = textOf(tree);
    expect(text).not.toContain('Fertigation due — Carrot');
    expect(text).not.toContain('Pest check due — Tomato');
  });

  it('BR-38: with no open pest reminder, the hub says so', async () => {
    const tree = await mountPest();
    expect(tree.root.findAllByProps({ testID: 'pestHub.reminders.empty' }).length).toBe(1);
    expect(textOf(tree)).toContain(t('farmer.inputManagement.reminders.empty'));
  });

  it("'Log now' on a pest reminder opens Log Pest Treatment with the reminder's farm and zone", async () => {
    fx.plot2Reminders = [reminder('r-late', PLOT2, 'Re-check for aphids', addDaysIso(todayInKolkata(), -2))];
    const onNavigateToLogPestTreatment = vi.fn();
    const tree = await mountPest({ onNavigateToLogPestTreatment });
    expect(textById(tree, 'pestHub.reminder.r-late.zone')).toBe(
      `Zone 2 — Lower Slope · ${t('farmer.inputManagement.reminder.overdueDays', { count: 2 })}`,
    );
    expect(tree.root.findByProps({ testID: 'pestHub.reminder.r-late.logNow' }).props.accessibilityLabel).toBe(
      t('farmer.inputManagement.reminder.logNowFor', { title: 'Re-check for aphids' }),
    );
    await press(tree, 'pestHub.reminder.r-late.logNow');
    expect(onNavigateToLogPestTreatment).toHaveBeenCalledWith({ farmId: FARM, plotId: PLOT2 });
  });
});

describe('InputManagementScreen i18n', () => {
  it('every literal t() key on the screen and its data module exists in both en and ta', () => {
    const en: Record<string, string> = { ...errorsEn, ...farmerEn };
    const ta: Record<string, string> = { ...errorsTa, ...farmerTa };
    const files = [
      '../screens/farm/crops/InputManagementScreen.tsx',
      '../screens/farm/crops/inputApplications.ts',
      '../screens/farm/pest/pestManagement/PestHubView.tsx',
      '../screens/farm/pest/pestManagement/PestActivitySections.tsx',
    ];
    const keys = new Set<string>();
    for (const f of files) {
      const source = fs.readFileSync(path.resolve(__dirname, f), 'utf8');
      for (const m of source.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_.-]+)\1/g)) keys.add(m[2]!);
    }
    expect(keys.size).toBeGreaterThan(10);
    for (const key of keys) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
    }
  });

  it('the screen has no hard-coded user-facing English left', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../screens/farm/crops/InputManagementScreen.tsx'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    for (const literal of ['RECENT APPLICATIONS', 'Full history', 'View full history', 'Log now', 'UPCOMING REMINDERS', 'Fertigation & pest treatments']) {
      expect(source, literal).not.toContain(`>${literal}<`);
      expect(source, literal).not.toContain(`"${literal}"`);
    }
    expect(source).not.toContain('RECENT_APPLICATIONS');
  });
});
