/**
 * Pest Management for a farmer with land in more than one place.
 *
 * A farmer runs ONE operation whose land sits in several places; each place is
 * its own `farms` row with its own zones (plots). The pest screens used to take
 * a blind `farms[0]` and `plots[0]`, so a second farm (and every zone after the
 * first) was unreachable, and a report could be saved on a zone its crop is not on.
 *
 * - The hub opens on the route's farm, else the PRIMARY farm, else the first
 *   (the same rule as the soil hub: soilFarmChoice.ts), and with 2+ farms shows
 *   the current farm with the soil hub's "Change farm" control.
 * - Detections, the next-treatment stat and the treatment schedule cover EVERY
 *   zone of the chosen farm; a failed zone request is an error, not an empty list.
 * - A detection's own zone is used for its treatment history, its status update
 *   and the zone name shown with it.
 * - A report on a real crop is saved on that crop's zone, on the farm that owns
 *   the zone, with the crop's id.
 * - Schedule, Library and Weather Risk opened without a farm use the primary farm.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const appAlert = vi.hoisted(() => vi.fn());
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert,
  Button: 'Button',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  ModalSafeArea: 'ModalSafeArea',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: () => true, types: { images: 'image/*' } },
}));

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet, post: apiPost, patch: apiPatch, delete: vi.fn() } };
});

const cropItemsState = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useActiveCropItems: () => ({
    items: cropItemsState.items,
    loading: false,
    error: null,
    reload: async () => undefined,
  }),
}));

// The hub's pest reminders / recent treatments come from a farm-wide loader that is
// covered by input_management.test.tsx; here it is held in its loading state so
// every /farms request this file sees comes from the pest screens themselves.
vi.mock('../screens/farm/crops/inputApplications', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useInputApplications: () => ({
    state: 'loading',
    data: null,
    retry: () => undefined,
    refreshing: false,
    refresh: () => undefined,
  }),
}));

import { PestManagementScreen } from '../screens/farm/pest/PestManagementScreen';
import { TreatmentScheduleScreen } from '../screens/farm/pest/TreatmentScheduleScreen';
import { WeatherRiskAnalyticsScreen } from '../screens/farm/pest/WeatherRiskAnalyticsScreen';
import { useTreatmentSchedule } from '../screens/farm/pest/treatmentSchedule/useTreatmentSchedule';
import { usePestLibrary } from '../screens/farm/pest/pestLibrary/usePestLibrary';
import { formatIsoDisplayShort } from '../screens/farm/pest/pestManagement/dateUtils';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { setLocale, t } from '../../../i18n/farmer';

// ── Fake server ─────────────────────────────────────────────────────────────

function farm(id: string, name: string, isPrimary: boolean): Record<string, unknown> {
  return { id, name, isPrimary, village: null, district: null };
}
// farm-1 is listed FIRST but farm-2 is the PRIMARY farm.
const FARM_1 = farm('farm-1', 'Hill Farm', false);
const FARM_2 = farm('farm-2', 'River Farm', true);

const PLOTS: Record<string, Array<{ id: string; farmId: string; name: string }>> = {
  'farm-1': [{ id: 'plot-1', farmId: 'farm-1', name: 'Hill Zone' }],
  'farm-2': [
    { id: 'plot-2', farmId: 'farm-2', name: 'River Zone A' },
    { id: 'plot-3', farmId: 'farm-2', name: 'River Zone B' },
  ],
};

function detection(id: string, plotId: string, pestName: string, detectedOn: string, status = 'Ongoing'): Record<string, unknown> {
  return {
    id,
    plotId,
    farmCropId: null,
    pestLibraryId: null,
    pestName,
    scientificName: null,
    cropLabel: null,
    severity: 'Medium',
    status,
    detectedOn,
    notes: null,
    photoUploadId: null,
    resolvedAt: null,
    resolutionEffective: null,
    createdAt: `${detectedOn}T08:00:00.000Z`,
    updatedAt: null,
  };
}

function reminder(id: string, plotId: string, title: string, dueDate: string, status = 'Upcoming'): Record<string, unknown> {
  return {
    id,
    plotId,
    detectionId: null,
    title,
    targetPest: null,
    dueDate,
    repeatInterval: 'ONE_TIME',
    status,
    completedAt: null,
    notes: null,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: null,
  };
}

const server = {
  farms: [FARM_1, FARM_2] as Record<string, unknown>[],
  detections: {} as Record<string, Record<string, unknown>[]>,
  reminders: {} as Record<string, Record<string, unknown>[]>,
  logs: {} as Record<string, Record<string, unknown>[]>,
  failPath: null as string | null,
};
const requested: string[] = [];

const EMPTY_SUMMARY = { detectionsBySeason: [], mostAffectedCrops: [], treatmentEffectiveness: [] };

beforeEach(() => {
  setLocale('en');
  appAlert.mockReset();
  requested.length = 0;
  server.farms = [FARM_1, FARM_2];
  server.detections = {
    'plot-1': [detection('det-1', 'plot-1', 'Aphids', '2026-12-10')],
    'plot-2': [detection('det-2', 'plot-2', 'Thrips', '2026-12-12')],
    'plot-3': [detection('det-3', 'plot-3', 'Whitefly', '2026-12-15')],
  };
  server.reminders = {};
  server.logs = {};
  server.failPath = null;
  cropItemsState.items = [];

  apiGet.mockReset();
  apiGet.mockImplementation((p: string) => {
    requested.push(p);
    if (server.failPath === p) return Promise.reject(new Error('zone down'));
    if (p === '/farms') return Promise.resolve({ items: server.farms });
    let m = /^\/farms\/([^/]+)\/plots$/.exec(p);
    if (m) return Promise.resolve({ items: PLOTS[m[1] as string] ?? [] });
    m = /^\/farms\/([^/]+)\/plots\/([^/]+)\/pest-detections$/.exec(p);
    if (m) return Promise.resolve({ items: server.detections[m[2] as string] ?? [] });
    m = /^\/farms\/([^/]+)\/plots\/([^/]+)\/pest-treatment-reminders$/.exec(p);
    if (m) return Promise.resolve({ items: server.reminders[m[2] as string] ?? [] });
    m = /^\/farms\/([^/]+)\/plots\/([^/]+)\/pest-treatment-logs$/.exec(p);
    if (m) return Promise.resolve({ items: server.logs[m[2] as string] ?? [] });
    if (/^\/farms\/[^/]+\/pest-analytics\/summary$/.test(p)) return Promise.resolve(EMPTY_SUMMARY);
    if (p === '/weather-risk-notes') return Promise.resolve({ items: [] });
    if (p === '/pest-library' || p.startsWith('/pest-library?')) return Promise.resolve({ items: [] });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });

  apiPost.mockReset();
  apiPost.mockImplementation((p: string, body: Record<string, unknown>) => {
    const plotId = /\/plots\/([^/]+)\//.exec(p)?.[1] ?? '';
    if (p.endsWith('/pest-detections')) {
      return Promise.resolve({ ...detection('det-new', plotId, String(body['pestName']), '2026-12-20'), ...body });
    }
    if (p.endsWith('/pest-treatment-reminders')) {
      return Promise.resolve({ ...reminder('rem-new', plotId, String(body['title']), String(body['dueDate'])), ...body });
    }
    return Promise.reject(new Error(`unexpected POST ${p}`));
  });

  apiPatch.mockReset();
  apiPatch.mockImplementation((p: string, body: Record<string, unknown>) => {
    const m = /\/plots\/([^/]+)\/pest-detections\/([^/]+)$/.exec(p);
    if (m) return Promise.resolve({ ...detection(m[2] as string, m[1] as string, 'Whitefly', '2026-12-15'), ...body });
    const r = /\/plots\/([^/]+)\/pest-treatment-reminders\/([^/]+)$/.exec(p);
    if (r) return Promise.resolve({ ...reminder(r[2] as string, r[1] as string, 'Spray', '2027-01-05'), ...body });
    return Promise.reject(new Error(`unexpected PATCH ${p}`));
  });
});

// ── Helpers ─────────────────────────────────────────────────────────────────

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}
const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('\n');

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  await settle();
  return tree;
}

const touchables = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity');

async function pressNode(node: renderer.ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

async function pressTestId(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = touchables(tree).find((n) => n.props.testID === testID);
  expect(node, `no touchable with testID ${testID}`).toBeDefined();
  await pressNode(node!);
}

async function pressText(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const node = touchables(tree).find((n) => renderedText(n.children as never).includes(label));
  expect(node, `no touchable showing ${label}`).toBeDefined();
  await pressNode(node!);
}

const hasTestId = (tree: renderer.ReactTestRenderer, testID: string): boolean =>
  tree.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string').length > 0;

/** The number on a hub stat tile (the tile is a View holding [value, label]). */
function statValue(tree: renderer.ReactTestRenderer, labelKey: Parameters<typeof t>[0]): string | undefined {
  const tile = tree.root
    .findAll((n) => (n.type as unknown) === 'View')
    .find((n) => {
      const kids = renderedText(n.children as never);
      return kids.length === 2 && kids[1] === t(labelKey);
    });
  return tile ? renderedText(tile.children as never)[0] : undefined;
}

const detectionRequests = (): string[] => requested.filter((p) => p.endsWith('/pest-detections'));

function crop(id: string, name: string, zone: string, plotId: string | undefined): CropItem {
  return {
    id,
    name,
    variety: '',
    cropType: 'custom',
    zone,
    zoneShort: zone,
    plotId,
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
  };
}

async function report(tree: renderer.ReactTestRenderer, pest: string, cropId?: string): Promise<void> {
  await pressTestId(tree, 'pestHub.reportPest');
  if (cropId) {
    await pressTestId(tree, 'reportDetection.cropPicker');
    await pressTestId(tree, `reportDetection.cropOption.${cropId}`);
  }
  const input = tree.root.find(
    (n) => (n.type as unknown) === 'TextInput' && n.props.placeholder === t('farmer.pestManagement.report.pestTypePlaceholder'),
  );
  await act(async () => {
    (input.props.onChangeText as (v: string) => void)(pest);
  });
  await pressText(tree, t('farmer.pestManagement.report.save'));
}

const postedPaths = (): string[] => apiPost.mock.calls.map((c) => c[0] as string);
const postedBody = (i = 0): Record<string, unknown> => apiPost.mock.calls[i]?.[1] as Record<string, unknown>;

// ── Pest Management hub ─────────────────────────────────────────────────────

describe('Pest Management hub: which farm it opens on', () => {
  it('opened with no farm, it uses the primary farm, not the first one', async () => {
    await mount(<PestManagementScreen />);
    expect(requested).toContain('/farms/farm-2/plots');
    expect(detectionRequests()).toContain('/farms/farm-2/plots/plot-2/pest-detections');
    expect(detectionRequests().some((p) => p.startsWith('/farms/farm-1/'))).toBe(false);
  });

  it('honours a farm carried in the route params', async () => {
    await mount(<PestManagementScreen farmId="farm-1" />);
    expect(detectionRequests()).toEqual(['/farms/farm-1/plots/plot-1/pest-detections']);
  });

  it('falls back to the first farm when none is primary', async () => {
    server.farms = [FARM_1, { ...FARM_2, isPrimary: false }];
    await mount(<PestManagementScreen />);
    expect(detectionRequests()).toEqual(['/farms/farm-1/plots/plot-1/pest-detections']);
  });

  it('Library, Schedule and Weather Risk are opened with the chosen farm', async () => {
    const onNavigateToSchedule = vi.fn();
    const onNavigateToPestLibrary = vi.fn();
    const onNavigateToWeatherRisk = vi.fn();
    const tree = await mount(
      <PestManagementScreen
        onNavigateToSchedule={onNavigateToSchedule}
        onNavigateToPestLibrary={onNavigateToPestLibrary}
        onNavigateToWeatherRisk={onNavigateToWeatherRisk}
      />,
    );
    await pressText(tree, t('farmer.pestManagement.hub.libraryTitle'));
    await pressText(tree, t('farmer.pestManagement.hub.scheduleTitle'));
    await pressText(tree, t('farmer.pestManagement.hub.weatherTitle'));
    expect(onNavigateToPestLibrary).toHaveBeenCalledWith('farm-2');
    expect(onNavigateToSchedule).toHaveBeenCalledWith('farm-2');
    expect(onNavigateToWeatherRisk).toHaveBeenCalledWith('farm-2');
  });
});

describe('Pest Management hub: the current-farm card', () => {
  it('with 2+ farms shows the current farm and Change farm; the picker lists every farm', async () => {
    const tree = await mount(<PestManagementScreen />);
    expect(hasTestId(tree, 'pestHub.farmChange')).toBe(true);
    const text = textOf(tree);
    expect(text).toContain('River Farm');
    expect(text).toContain(t('farmer.soil.farm.label'));
    expect(text).toContain(t('farmer.soil.farm.change'));

    await pressTestId(tree, 'pestHub.farmChange');
    const picker = tree.root.find((n) => n.props.testID === 'soil-farm-picker' && typeof n.type === 'string');
    expect(picker.props.visible).toBe(true);
    expect(hasTestId(tree, 'soil-farm-option-farm-1')).toBe(true);
    expect(hasTestId(tree, 'soil-farm-option-farm-2')).toBe(true);
  });

  it('the card sits above the stats', async () => {
    const tree = await mount(<PestManagementScreen />);
    const text = textOf(tree);
    expect(text.indexOf('River Farm')).toBeGreaterThan(-1);
    expect(text.indexOf('River Farm')).toBeLessThan(text.indexOf(t('farmer.pestManagement.hub.activeDetections')));
  });

  it('with exactly one farm there is no card and no picker', async () => {
    server.farms = [FARM_1];
    const tree = await mount(<PestManagementScreen />);
    expect(hasTestId(tree, 'pestHub.farmChange')).toBe(false);
    expect(hasTestId(tree, 'soil-farm-picker')).toBe(false);
    expect(textOf(tree)).not.toContain(t('farmer.soil.farm.change'));
  });

  it('choosing another farm reloads its detections, updates the counts and tells the route', async () => {
    server.detections['plot-1'] = [
      detection('det-1', 'plot-1', 'Aphids', '2026-12-10', 'Resolved'),
      detection('det-4', 'plot-1', 'Mites', '2026-12-11', 'Resolved'),
      detection('det-5', 'plot-1', 'Borer', '2026-12-12', 'Resolved'),
    ];
    const onFarmChange = vi.fn();
    const onNavigateToSchedule = vi.fn();
    const tree = await mount(<PestManagementScreen onFarmChange={onFarmChange} onNavigateToSchedule={onNavigateToSchedule} />);

    await pressTestId(tree, 'pestHub.farmChange');
    requested.length = 0;
    await pressTestId(tree, 'soil-farm-option-farm-1');

    expect(onFarmChange).toHaveBeenCalledWith('farm-1');
    expect(detectionRequests()).toEqual(['/farms/farm-1/plots/plot-1/pest-detections']);
    expect(textOf(tree)).toContain('Hill Farm');
    // farm-2 had 2 active and none resolved; farm-1 has 3 resolved and none active.
    expect(statValue(tree, 'farmer.pestManagement.hub.resolved')).toBe('3');
    expect(statValue(tree, 'farmer.pestManagement.hub.activeDetections')).toBe('0');
    await pressText(tree, t('farmer.pestManagement.hub.scheduleTitle'));
    expect(onNavigateToSchedule).toHaveBeenCalledWith('farm-1');
  });

  it('choosing the farm that is already shown changes nothing', async () => {
    const onFarmChange = vi.fn();
    const tree = await mount(<PestManagementScreen onFarmChange={onFarmChange} />);
    await pressTestId(tree, 'pestHub.farmChange');
    await pressTestId(tree, 'soil-farm-option-farm-2');
    expect(onFarmChange).not.toHaveBeenCalled();
  });
});

describe('Pest Management: every zone of the chosen farm', () => {
  it('detections from every zone are listed, each with its own zone name', async () => {
    const tree = await mount(<PestManagementScreen />);
    expect(detectionRequests()).toEqual(
      expect.arrayContaining(['/farms/farm-2/plots/plot-2/pest-detections', '/farms/farm-2/plots/plot-3/pest-detections']),
    );
    await pressText(tree, t('farmer.pestManagement.hub.detectionLogTitle'));
    const text = textOf(tree);
    expect(text).toContain('Thrips');
    expect(text).toContain('Whitefly');
    // Each card names its own zone (never the first zone's name on every card).
    const cardFor = (pest: string): string => {
      const card = touchables(tree).find((n) => renderedText(n.children as never).includes(pest));
      return renderedText(card!.children as never).join(' ');
    };
    expect(cardFor('Whitefly')).toContain('River Zone B');
    expect(cardFor('Whitefly')).not.toContain('River Zone A');
    expect(cardFor('Thrips')).toContain('River Zone A');
    // Newest first across zones.
    expect(text.indexOf('Whitefly')).toBeLessThan(text.indexOf('Thrips'));
  });

  it('the active count on the hub covers every zone', async () => {
    const tree = await mount(<PestManagementScreen />);
    expect(statValue(tree, 'farmer.pestManagement.hub.activeDetections')).toBe('2');
  });

  it('a zone whose detections fail to load is an error, not an empty or partial list', async () => {
    server.failPath = '/farms/farm-2/plots/plot-3/pest-detections';
    const tree = await mount(<PestManagementScreen />);
    await pressText(tree, t('farmer.pestManagement.hub.detectionLogTitle'));
    const text = textOf(tree);
    expect(text).not.toContain(t('farmer.pestManagement.log.empty'));
    expect(text).not.toContain('Thrips');
    expect(text).toContain('zone down');
  });

  it("the hub's next treatment is the earliest upcoming reminder on any zone", async () => {
    server.reminders = {
      'plot-2': [reminder('r-2', 'plot-2', 'Neem', '2027-01-20')],
      'plot-3': [reminder('r-3', 'plot-3', 'Sulphur', '2027-01-05'), reminder('r-4', 'plot-3', 'Done', '2026-12-01', 'Completed')],
    };
    const tree = await mount(<PestManagementScreen />);
    expect(requested).toEqual(
      expect.arrayContaining([
        '/farms/farm-2/plots/plot-2/pest-treatment-reminders',
        '/farms/farm-2/plots/plot-3/pest-treatment-reminders',
      ]),
    );
    expect(textOf(tree)).toContain(formatIsoDisplayShort('2027-01-05'));
  });

  it("a detection's detail uses its own zone: treatment history, status update and zone name", async () => {
    server.logs = {
      'plot-3': [
        {
          id: 'log-1',
          plotId: 'plot-3',
          farmCropId: null,
          detectionId: 'det-3',
          pestLibraryId: null,
          pestName: 'Whitefly',
          category: 'Pest',
          severity: 'Medium',
          treatment: 'Yellow sticky traps',
          intervalDays: null,
          phiDays: null,
          appliedOn: '2026-12-16',
          nextApplicationDate: null,
          photoUploadId: null,
          createdAt: '2026-12-16T08:00:00.000Z',
          updatedAt: null,
        },
      ],
    };
    const tree = await mount(<PestManagementScreen />);
    await pressText(tree, t('farmer.pestManagement.hub.detectionLogTitle'));
    await pressText(tree, 'Whitefly');

    expect(requested).toContain('/farms/farm-2/plots/plot-3/pest-treatment-logs');
    expect(requested).not.toContain('/farms/farm-2/plots/plot-2/pest-treatment-logs');
    const text = textOf(tree);
    expect(text).toContain('Yellow sticky traps');
    expect(text).toContain('River Zone B');
    expect(text).not.toContain('River Zone A');

    // Mark resolved -> "effective": the PATCH goes to the detection's own zone.
    const toggle = touchables(tree).find((n) =>
      renderedText(n.children as never).includes(t('farmer.pestManagement.alert.markResolvedTitle')),
    );
    expect(toggle).toBeDefined();
    await pressNode(toggle!);
    const buttons = appAlert.mock.calls.at(-1)?.[2] as Array<{ text: string; onPress?: () => void }>;
    await act(async () => {
      buttons.find((b) => b.text === t('farmer.pestManagement.alert.effective'))!.onPress!();
    });
    await settle();
    expect(apiPatch).toHaveBeenCalledWith(
      '/farms/farm-2/plots/plot-3/pest-detections/det-3',
      { status: 'Resolved', resolutionEffective: true },
    );
  });
});

// ── Report New Detection ────────────────────────────────────────────────────

describe("Report New Detection: saved on the crop's own zone and farm", () => {
  it("a crop on another farm's zone is saved on that farm and zone, with the crop's id", async () => {
    cropItemsState.items = [crop('c-2', 'Carrot', 'River Zone A', 'plot-2'), crop('c-1', 'Leek', 'Hill Zone', 'plot-1')];
    const onFarmChange = vi.fn();
    const tree = await mount(<PestManagementScreen onFarmChange={onFarmChange} />);
    await report(tree, 'Aphids', 'c-1');

    expect(postedPaths()).toEqual(['/farms/farm-1/plots/plot-1/pest-detections']);
    expect(postedBody()).toMatchObject({ farmCropId: 'c-1', cropLabel: 'Leek', pestName: 'Aphids' });
    // The hub follows the report to the farm it was saved on, so the log it opens is that farm's.
    expect(onFarmChange).toHaveBeenCalledWith('farm-1');
  });

  it("a crop on the chosen farm's SECOND zone is saved on that zone, not the first", async () => {
    cropItemsState.items = [crop('c-3', 'Beans', 'River Zone B', 'plot-3')];
    const tree = await mount(<PestManagementScreen />);
    await report(tree, 'Thrips');

    expect(postedPaths()).toEqual(['/farms/farm-2/plots/plot-3/pest-detections']);
    expect(postedBody()['farmCropId']).toBe('c-3');
  });

  it('a crop whose zone is on none of the farmer\'s farms is not saved on a guessed zone', async () => {
    cropItemsState.items = [crop('c-9', 'Beet', 'Gone Zone', 'plot-gone')];
    const tree = await mount(<PestManagementScreen />);
    await report(tree, 'Aphids');

    expect(apiPost).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain(t('farmer.pestManagement.error.cropZoneNotFound'));
  });

  it('no crop to pick, farm with one zone: saved on that zone with no crop id', async () => {
    const tree = await mount(<PestManagementScreen farmId="farm-1" />);
    await report(tree, 'Aphids');

    expect(postedPaths()).toEqual(['/farms/farm-1/plots/plot-1/pest-detections']);
    expect(postedBody()).not.toHaveProperty('farmCropId');
  });

  it('no crop to pick, farm with several zones: nothing is saved on a guessed zone and the farmer is told why', async () => {
    const tree = await mount(<PestManagementScreen />);
    await report(tree, 'Aphids');

    expect(apiPost).not.toHaveBeenCalled();
    expect(appAlert).toHaveBeenCalledWith(
      t('farmer.pestManagement.alert.zoneUnknownTitle'),
      t('farmer.pestManagement.alert.zoneUnknownMessage'),
      undefined,
      { tone: 'error' },
    );
  });
});

// ── Treatment Schedule / Library / Weather Risk opened without a farm ───────

type ScheduleApi = ReturnType<typeof useTreatmentSchedule>;
async function mountSchedule(farmId?: string): Promise<() => ScheduleApi> {
  let latest!: ScheduleApi;
  function Harness(): null {
    latest = useTreatmentSchedule(farmId);
    return null;
  }
  await mount(<Harness />);
  return () => latest;
}

describe('Treatment Schedule', () => {
  it('opened with no farm, it lists the reminders of every zone of the primary farm', async () => {
    server.reminders = {
      'plot-1': [reminder('r-1', 'plot-1', 'Hill spray', '2027-01-02')],
      'plot-2': [reminder('r-2', 'plot-2', 'Neem', '2027-01-20')],
      'plot-3': [reminder('r-3', 'plot-3', 'Sulphur', '2027-01-05')],
    };
    const tree = await mount(<TreatmentScheduleScreen />);
    const reminderRequests = requested.filter((p) => p.endsWith('/pest-treatment-reminders'));
    expect(reminderRequests).toEqual(
      expect.arrayContaining([
        '/farms/farm-2/plots/plot-2/pest-treatment-reminders',
        '/farms/farm-2/plots/plot-3/pest-treatment-reminders',
      ]),
    );
    expect(reminderRequests.some((p) => p.startsWith('/farms/farm-1/'))).toBe(false);
    const text = textOf(tree);
    expect(text).toContain('Neem');
    expect(text).toContain('Sulphur');
    expect(text).not.toContain('Hill spray');
  });

  it('a zone whose reminders fail to load is an error, not a shorter list', async () => {
    server.reminders = { 'plot-2': [reminder('r-2', 'plot-2', 'Neem', '2027-01-20')] };
    server.failPath = '/farms/farm-2/plots/plot-3/pest-treatment-reminders';
    const api = await mountSchedule();
    expect(api().state.remindersError).not.toBeNull();
    expect(api().state.reminders).toEqual([]);
  });

  it('the Linked Detection picker offers detections from every zone', async () => {
    const api = await mountSchedule('farm-2');
    expect(api().state.detections.map((d) => d.id).sort()).toEqual(['det-2', 'det-3']);
  });

  it('a reminder linked to a detection is saved on that detection\'s zone', async () => {
    const api = await mountSchedule();
    await act(async () => {
      api().patch({ treatmentName: 'Sticky traps', linkedDetectionId: 'det-3' });
    });
    await act(async () => {
      await api().handleSaveReminder();
    });
    expect(postedPaths()).toEqual(['/farms/farm-2/plots/plot-3/pest-treatment-reminders']);
    expect(postedBody()).toMatchObject({ title: 'Sticky traps', detectionId: 'det-3' });
  });

  it('an unlinked reminder on a one-zone farm is saved on that zone', async () => {
    const api = await mountSchedule('farm-1');
    await act(async () => {
      api().patch({ treatmentName: 'Neem spray' });
    });
    await act(async () => {
      await api().handleSaveReminder();
    });
    expect(postedPaths()).toEqual(['/farms/farm-1/plots/plot-1/pest-treatment-reminders']);
  });

  it('an unlinked reminder on a farm with several zones is not saved on a guessed zone', async () => {
    const api = await mountSchedule('farm-2');
    await act(async () => {
      api().patch({ treatmentName: 'Neem spray' });
    });
    await act(async () => {
      await api().handleSaveReminder();
    });
    expect(apiPost).not.toHaveBeenCalled();
    expect(appAlert).toHaveBeenCalledWith(
      t('farmer.treatmentSchedule.alert.linkDetectionTitle'),
      t('farmer.treatmentSchedule.alert.linkDetectionMessage'),
      undefined,
      { tone: 'error' },
    );
  });

  it("marking a reminder complete updates it on the reminder's own zone", async () => {
    server.reminders = { 'plot-3': [reminder('r-3', 'plot-3', 'Sulphur', '2027-01-05')] };
    const api = await mountSchedule('farm-2');
    const target = api().state.reminders.find((r) => r.id === 'r-3')!;
    await act(async () => {
      await api().handleToggleReminderStatus(target);
    });
    expect(apiPatch).toHaveBeenCalledWith('/farms/farm-2/plots/plot-3/pest-treatment-reminders/r-3', {
      status: 'Completed',
    });
  });
});

describe('Pest Library and Weather Risk opened without a farm', () => {
  it('Pest Library uses the primary farm for its analytics', async () => {
    let latest!: ReturnType<typeof usePestLibrary>;
    function Harness(): null {
      latest = usePestLibrary(undefined);
      return null;
    }
    await mount(<Harness />);
    expect(latest.state.resolvedFarmId).toBe('farm-2');
    await act(async () => {
      latest.openAnalyticsModal();
    });
    await settle();
    expect(requested).toContain('/farms/farm-2/pest-analytics/summary');
    expect(requested).not.toContain('/farms/farm-1/pest-analytics/summary');
  });

  it('Weather Risk uses the primary farm for its analytics', async () => {
    await mount(<WeatherRiskAnalyticsScreen />);
    expect(requested).toContain('/farms/farm-2/pest-analytics/summary');
    expect(requested).not.toContain('/farms/farm-1/pest-analytics/summary');
  });

  it('a farm handed over by the hub is used as is', async () => {
    await mount(<WeatherRiskAnalyticsScreen farmId="farm-1" />);
    expect(requested).toContain('/farms/farm-1/pest-analytics/summary');
  });
});

// The route wiring (onFarmChange -> the hub's own route params) is in pest_farm_route.test.tsx,
// which has to stub every screen farmRoutes.tsx imports.

describe('Tamil has the new messages', () => {
  it('every new key exists in English and Tamil', () => {
    const keys = [
      'farmer.pestManagement.alert.zoneUnknownTitle',
      'farmer.pestManagement.alert.zoneUnknownMessage',
      'farmer.pestManagement.error.cropZoneNotFound',
      'farmer.treatmentSchedule.alert.linkDetectionTitle',
      'farmer.treatmentSchedule.alert.linkDetectionMessage',
    ];
    for (const locale of ['en', 'ta'] as const) {
      setLocale(locale);
      for (const key of keys) expect(t(key as never), `${locale} ${key}`).not.toBe(key);
    }
    setLocale('en');
  });
});
