/**
 * Soil Management for a farmer with more than one farm.
 *
 * A farmer runs ONE operation whose land sits in several places, and each place
 * is its own `farms` row. The soil hub used to resolve the farm as a blind
 * `farms[0]` and the Upload New Soil Test form never asked which farm, so a
 * farmer with two farms could never see or record a soil test for the second.
 *
 * - The hub defaults to the PRIMARY farm (else the first), and with 2+ farms
 *   shows the current farm with a "Change farm" control; the chosen farm is what
 *   every sub-screen is opened with.
 * - With exactly one farm nothing extra is shown.
 * - The upload form has a Farm field; switching farms reloads that farm's zones
 *   and a zone from the previous farm can never be submitted.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';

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
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
  DatePicker: 'DatePicker',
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
  createSoilTest: vi.fn(),
}));
vi.mock('../api/farms', () => farmsApi);
vi.mock('../api/soil', () => soilApi);
vi.mock('../api/registration', () => ({ signUpload: vi.fn() }));
vi.mock('../api/uploader', () => ({ uploadWithResume: vi.fn() }));
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: () => false, types: { pdf: 'pdf', images: 'images' } },
}));

import { SoilManagementScreen } from '../screens/farm/soil/SoilManagementScreen';
import { UploadNewSoilTestScreen } from '../screens/farm/soil/UploadNewSoilTestScreen';
import { useSoilTestForm } from '../screens/farm/soil/uploadSoilTest/useSoilTestForm';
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

function byTestId(tree: renderer.ReactTestRenderer, id: string) {
  return tree.root.findAll((n) => n.props['testID'] === id && typeof n.type === 'string');
}

async function press(tree: renderer.ReactTestRenderer, id: string): Promise<void> {
  const [node] = byTestId(tree, id);
  expect(node, `no element with testID ${id}`).toBeDefined();
  await act(async () => {
    (node!.props['onPress'] as () => void)();
  });
  await settle();
}

function farm(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { id, name, isPrimary: false, village: null, district: '', waterSources: [], ...extra };
}

const FARM_A = farm('farm-a', 'Hillside Plot', { village: 'Kotagiri', district: 'Nilgiris' });
const FARM_B = farm('farm-b', 'River Field', { isPrimary: true, district: 'Nilgiris' });

const PLOTS: Record<string, Array<{ id: string; name: string }>> = {
  'farm-a': [{ id: 'plot-a1', name: 'Zone A1' }],
  'farm-b': [{ id: 'plot-b1', name: 'Zone B1' }],
  'farm-c': [],
  'farm-d': [
    { id: 'plot-d1', name: 'North Terrace', areaAcres: 1.5 },
    { id: 'plot-d2', name: 'South Slope', areaAcres: null },
  ] as Array<{ id: string; name: string; areaAcres?: number | null }>,
};
const FARM_D = farm('farm-d', 'Two Zone Farm');

beforeEach(() => {
  vi.clearAllMocks();
  farmsApi.getFarms.mockResolvedValue([FARM_A, FARM_B]);
  farmsApi.getPlots.mockImplementation(async (farmId: string) => PLOTS[farmId] ?? []);
  soilApi.listSoilTests.mockResolvedValue([]);
});

// ── Soil Management hub ──────────────────────────────────────────────────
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

function pressModuleCard(tree: renderer.ReactTestRenderer, title: string): void {
  const card = tree.root
    .findAllByType('TouchableOpacity' as unknown as React.ElementType)
    .find((b) => String(b.props['accessibilityLabel'] ?? '').startsWith(title));
  expect(card, `no module card ${title}`).toBeDefined();
  act(() => {
    (card!.props['onPress'] as () => void)();
  });
}

describe('Soil Management hub with more than one farm', () => {
  it('defaults to the primary farm, not blindly the first one', async () => {
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} />);
    pressModuleCard(tree, 'Soil Test Records');
    expect(props.onNavigateToSoilTestRecords).toHaveBeenCalledWith('farm-b');
    expect(farmsApi.getPlots).toHaveBeenCalledWith('farm-b');
    expect(farmsApi.getPlots).not.toHaveBeenCalledWith('farm-a');
  });

  it('falls back to the first farm when none is primary', async () => {
    farmsApi.getFarms.mockResolvedValue([FARM_A, { ...FARM_B, isPrimary: false }]);
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} />);
    pressModuleCard(tree, 'Soil Test Records');
    expect(props.onNavigateToSoilTestRecords).toHaveBeenCalledWith('farm-a');
  });

  it('honours a farmId already carried in the route params', async () => {
    // Neither the first nor the primary farm, so only the param can pick it.
    farmsApi.getFarms.mockResolvedValue([FARM_A, FARM_B, farm('farm-c', 'Bare Land')]);
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} farmId="farm-c" />);
    pressModuleCard(tree, 'Soil Test Records');
    expect(props.onNavigateToSoilTestRecords).toHaveBeenCalledWith('farm-c');
  });

  it('shows the current farm with a Change farm control, and switching hands the new farm to every sub-screen', async () => {
    const props = navProps();
    const onFarmChange = vi.fn();
    const tree = await mount(<SoilManagementScreen {...props} onFarmChange={onFarmChange} />);

    const text = renderedText(tree.toJSON());
    expect(text).toContain('River Field');
    expect(text).toContain(t('farmer.soil.farm.change'));
    expect(byTestId(tree, 'soil-farm-change')).toHaveLength(1);

    await press(tree, 'soil-farm-change');
    const picker = byTestId(tree, 'soil-farm-picker')[0];
    expect(picker?.props['visible']).toBe(true);
    const pickerText = renderedText(picker!.children as unknown as Json);
    expect(pickerText).toContain(t('farmer.soil.farm.pickerTitle'));
    expect(pickerText).toContain('Hillside Plot');
    expect(pickerText).toContain(t('farmer.soil.farm.location', { village: 'Kotagiri', district: 'Nilgiris' }));

    await press(tree, 'soil-farm-option-farm-a');
    expect(onFarmChange).toHaveBeenCalledWith('farm-a');
    expect(farmsApi.getPlots).toHaveBeenLastCalledWith('farm-a');
    expect(renderedText(tree.toJSON())).toContain('Hillside Plot');

    pressModuleCard(tree, 'Soil Test Records');
    pressModuleCard(tree, 'Soil Health Tracker');
    pressModuleCard(tree, 'Export Soil Reports');
    expect(props.onNavigateToSoilTestRecords).toHaveBeenCalledWith('farm-a');
    expect(props.onNavigateToSoilHealthTracker).toHaveBeenCalledWith('farm-a');
    expect(props.onNavigateToExportReports).toHaveBeenCalledWith('farm-a');

    const upload = tree.root
      .findAllByType('TouchableOpacity' as unknown as React.ElementType)
      .find((b) => b.props['accessibilityLabel'] === 'Upload New Soil Test');
    act(() => {
      (upload!.props['onPress'] as () => void)();
    });
    expect(props.onNavigateToNewSoilTest).toHaveBeenCalledWith('farm-a');
  });

  it('the latest-test stat follows the chosen farm', async () => {
    soilApi.listSoilTests.mockImplementation(async (farmId: string) =>
      farmId === 'farm-a' ? [{ id: 't1', testDate: '2026-09-01', ph: 5.4 }] : [],
    );
    const tree = await mount(<SoilManagementScreen {...navProps()} />);
    expect(renderedText(tree.toJSON())).not.toContain('5.4');
    await press(tree, 'soil-farm-change');
    await press(tree, 'soil-farm-option-farm-a');
    expect(renderedText(tree.toJSON())).toContain('5.4');
  });
});

describe('Soil Management hub with exactly one farm', () => {
  it('shows no farm line, no Change farm control and no picker', async () => {
    farmsApi.getFarms.mockResolvedValue([FARM_A]);
    const props = navProps();
    const tree = await mount(<SoilManagementScreen {...props} />);
    expect(byTestId(tree, 'soil-farm-change')).toHaveLength(0);
    expect(byTestId(tree, 'soil-farm-picker')).toHaveLength(0);
    expect(renderedText(tree.toJSON())).not.toContain(t('farmer.soil.farm.change'));
    pressModuleCard(tree, 'Soil Test Records');
    expect(props.onNavigateToSoilTestRecords).toHaveBeenCalledWith('farm-a');
  });
});

// ── Upload New Soil Test ─────────────────────────────────────────────────
type FormApi = ReturnType<typeof useSoilTestForm>;

async function mountForm(farmId: string): Promise<{ api: () => FormApi }> {
  let latest!: FormApi;
  function Harness(): null {
    latest = useSoilTestForm({ farmId });
    return null;
  }
  await mount(<Harness />);
  return { api: () => latest };
}

async function fillValidForm(api: () => FormApi): Promise<void> {
  await act(async () => {
    api().patch({ testDate: '01/09/26', nextDue: '01/09/27', organicCarbon: '0.8', ph: '6.5', ec: '0.3' });
  });
}

describe('Upload New Soil Test asks which farm', () => {
  beforeEach(() => {
    soilApi.createSoilTest.mockResolvedValue({
      id: 'new',
      ph: 6.5,
      organicCarbonPct: 0.8,
      ecDsPerM: 0.3,
      limeStatus: null,
    });
  });

  it('preselects the farm the hub handed over, and saves against that farm and its own zone', async () => {
    const { api } = await mountForm('farm-a');
    expect(api().state.selectedFarmId).toBe('farm-a');
    expect(api().state.plotId).toBe('plot-a1');
    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith('farm-a', 'plot-a1', expect.anything());
  });

  it('falls back to the primary farm when it is opened without a farm', async () => {
    const { api } = await mountForm('');
    expect(api().state.selectedFarmId).toBe('farm-b');
    expect(api().state.plotId).toBe('plot-b1');
  });

  it('switching the farm reloads that farm’s zones, resets the zone, and saves the chosen farm with its own zone', async () => {
    const { api } = await mountForm('farm-a');
    await act(async () => {
      api().selectFarm('farm-b');
    });
    await settle();
    expect(farmsApi.getPlots).toHaveBeenLastCalledWith('farm-b');
    expect(api().state.selectedFarmId).toBe('farm-b');
    expect(api().state.plotId).toBe('plot-b1');

    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledTimes(1);
    expect(soilApi.createSoilTest).toHaveBeenCalledWith('farm-b', 'plot-b1', expect.anything());
  });

  it('never submits the previous farm’s zone while the new farm’s zones are still loading', async () => {
    const { api } = await mountForm('farm-a');
    let resolveB!: (plots: Array<{ id: string; name: string }>) => void;
    farmsApi.getPlots.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveB = resolve;
      }),
    );
    await act(async () => {
      api().selectFarm('farm-b');
    });
    expect(api().state.plotId).not.toBe('plot-a1');

    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).not.toHaveBeenCalled();

    await act(async () => {
      resolveB([{ id: 'plot-b1', name: 'Zone B1' }]);
    });
    await settle();
    expect(api().state.plotId).toBe('plot-b1');
  });

  it('a late zone response for the previous farm cannot overwrite the new farm’s zone', async () => {
    let resolveA!: (plots: Array<{ id: string; name: string }>) => void;
    farmsApi.getPlots.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveA = resolve;
      }),
    );
    const { api } = await mountForm('farm-a');
    await act(async () => {
      api().selectFarm('farm-b');
    });
    await settle();
    await act(async () => {
      resolveA([{ id: 'plot-a1', name: 'Zone A1' }]);
    });
    await settle();
    expect(api().state.selectedFarmId).toBe('farm-b');
    expect(api().state.plotId).toBe('plot-b1');

    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith('farm-b', 'plot-b1', expect.anything());
  });

  it('a farm with no zones shows the existing no-zones state and cannot be saved', async () => {
    farmsApi.getFarms.mockResolvedValue([FARM_A, FARM_B, farm('farm-c', 'Bare Land')]);
    const { api } = await mountForm('farm-a');
    await act(async () => {
      api().selectFarm('farm-c');
    });
    await settle();
    expect(api().state.plotLoadError).toBe(st('error.noZones'));
    expect(api().state.plotId).toBe('');
    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).not.toHaveBeenCalled();
  });
});

describe('Upload New Soil Test screen: the Farm field', () => {
  it('with two farms shows a Farm dropdown that lists the farms and switches the farm', async () => {
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-a" />);
    const text = renderedText(tree.toJSON());
    expect(text).toContain(t('farmer.soil.farm.label') + ' ');
    expect(text).toContain('Hillside Plot');
    expect(byTestId(tree, 'soil-upload-farm-field')).toHaveLength(1);

    await press(tree, 'soil-upload-farm-field');
    const picker = byTestId(tree, 'soil-farm-picker')[0];
    expect(picker?.props['visible']).toBe(true);
    await press(tree, 'soil-farm-option-farm-b');
    expect(farmsApi.getPlots).toHaveBeenLastCalledWith('farm-b');
    expect(renderedText(tree.toJSON())).toContain('River Field');
    expect(byTestId(tree, 'soil-farm-picker')[0]?.props['visible']).toBe(false);
  });

  it('with two farms, a farm without zones still shows the Farm field so the farmer can switch back', async () => {
    farmsApi.getFarms.mockResolvedValue([FARM_A, farm('farm-c', 'Bare Land')]);
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-c" />);
    expect(renderedText(tree.toJSON())).toContain(st('error.noZones'));
    expect(byTestId(tree, 'soil-upload-farm-field')).toHaveLength(1);
  });

  it('with exactly one farm shows the farm name read-only, with no picker', async () => {
    farmsApi.getFarms.mockResolvedValue([FARM_A]);
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-a" />);
    expect(renderedText(tree.toJSON())).toContain('Hillside Plot');
    expect(byTestId(tree, 'soil-upload-farm-field')).toHaveLength(0);
    expect(byTestId(tree, 'soil-farm-picker')).toHaveLength(0);
  });

  it('a failed farm load shows the error state with Retry, and Retry recovers', async () => {
    farmsApi.getFarms.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-a" />);
    expect(byTestId(tree, 'error-state')).toHaveLength(1);
    await press(tree, 'error-retry');
    expect(byTestId(tree, 'error-state')).toHaveLength(0);
    expect(byTestId(tree, 'soil-upload-farm-field')).toHaveLength(1);
  });
});

// ── Upload New Soil Test: the Zone picker ────────────────────────────────
function saveButton(tree: renderer.ReactTestRenderer) {
  const save = tree.root
    .findAllByType('TouchableOpacity' as unknown as React.ElementType)
    .find((b) => b.props['accessibilityLabel'] === st('a11y.save'));
  expect(save).toBeDefined();
  return save!;
}

describe('Upload New Soil Test: the Zone picker', () => {
  beforeEach(() => {
    farmsApi.getFarms.mockResolvedValue([FARM_A, FARM_D, farm('farm-c', 'Bare Land')]);
    soilApi.createSoilTest.mockResolvedValue({
      id: 'new',
      ph: 6.5,
      organicCarbonPct: 0.8,
      ecDsPerM: 0.3,
      limeStatus: null,
    });
  });

  it('lists the chosen farm\u2019s zones (name + area) under the Farm field, first zone preselected', async () => {
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-d" />);
    const text = renderedText(tree.toJSON());
    expect(text).toContain(t('farmer.soil.zone.label') + ' ');
    expect(text).toContain('North Terrace');
    expect(byTestId(tree, 'soil-upload-zone-field')).toHaveLength(1);

    // Zone comes directly under Farm.
    const all = text.join('\n');
    expect(all.indexOf(t('farmer.soil.farm.label') + ' ')).toBeLessThan(all.indexOf(t('farmer.soil.zone.label') + ' '));

    await press(tree, 'soil-upload-zone-field');
    const picker = byTestId(tree, 'soil-zone-picker')[0];
    expect(picker?.props['visible']).toBe(true);
    const pickerText = renderedText(picker!.children as unknown as Json);
    expect(pickerText).toContain(t('farmer.soil.zone.pickerTitle'));
    expect(pickerText).toContain('North Terrace');
    expect(pickerText).toContain('South Slope');
    expect(pickerText).toContain(t('farmer.zones.acres', { value: '1.5' }));
    // Only this farm's zones.
    expect(pickerText).not.toContain('Zone A1');

    await press(tree, 'soil-zone-option-plot-d2');
    expect(byTestId(tree, 'soil-zone-picker')[0]?.props['visible']).toBe(false);
    expect(renderedText(tree.toJSON())).toContain('South Slope');
  });

  it('choosing a zone changes the plot id sent on save', async () => {
    const { api } = await mountForm('farm-d');
    expect(api().state.plotId).toBe('plot-d1');
    await act(async () => {
      api().selectZone('plot-d2');
    });
    expect(api().state.plotId).toBe('plot-d2');
    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith('farm-d', 'plot-d2', expect.anything());
  });

  it('a zone of another farm can never be chosen', async () => {
    const { api } = await mountForm('farm-d');
    await act(async () => {
      api().selectZone('plot-a1');
    });
    expect(api().state.plotId).toBe('plot-d1');
  });

  it('switching farm resets the zone to the new farm\u2019s first zone', async () => {
    const { api } = await mountForm('farm-d');
    await act(async () => {
      api().selectZone('plot-d2');
    });
    await act(async () => {
      api().selectFarm('farm-a');
    });
    await settle();
    expect(api().state.plotId).toBe('plot-a1');
    await act(async () => {
      api().selectFarm('farm-d');
    });
    await settle();
    expect(api().state.plotId).toBe('plot-d1');
    await fillValidForm(api);
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith('farm-d', 'plot-d1', expect.anything());
  });

  it('with exactly one zone shows its name read-only, with no picker', async () => {
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-a" />);
    expect(renderedText(tree.toJSON())).toContain('Zone A1');
    expect(byTestId(tree, 'soil-upload-zone-field')).toHaveLength(0);
    expect(byTestId(tree, 'soil-zone-picker')).toHaveLength(0);
  });

  it('a farm with no zones shows the no-zones message and Save is disabled', async () => {
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-c" />);
    expect(renderedText(tree.toJSON())).toContain(st('error.noZones'));
    expect(byTestId(tree, 'soil-upload-zone-field')).toHaveLength(0);
    expect(saveButton(tree).props['disabled']).toBe(true);
  });

  it('a failed zone load shows an error with Retry (Farm field still there), and Retry recovers', async () => {
    farmsApi.getPlots.mockRejectedValueOnce(new Error('network'));
    const tree = await mount(<UploadNewSoilTestScreen farmId="farm-d" />);
    expect(byTestId(tree, 'error-state')).toHaveLength(1);
    expect(renderedText(tree.toJSON())).toContain(t('farmer.soil.zone.loadErrorTitle'));
    expect(byTestId(tree, 'soil-upload-farm-field')).toHaveLength(1);
    expect(saveButton(tree).props['disabled']).toBe(true);

    await press(tree, 'error-retry');
    expect(byTestId(tree, 'error-state')).toHaveLength(0);
    expect(byTestId(tree, 'soil-upload-zone-field')).toHaveLength(1);
    expect(saveButton(tree).props['disabled']).toBe(false);
  });
});
