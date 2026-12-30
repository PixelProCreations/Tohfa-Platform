/**
 * Upload New Soil Test: editing the farm's water sources.
 *
 * "Water resource" on this form is the farm's `farms.water_sources` (GET/PATCH
 * /farms), edited on the Field Context screen. The farmer app's router renders
 * one screen at a time, so tapping Edit unmounted the form and Back remounted a
 * blank one: every reading, date, lime status, the lab report and the chosen
 * farm/zone were lost. And because Field Context was opened for the ROUTE farm
 * rather than the farm chosen in the form, the water sources the farmer saved
 * were not the ones the form showed on return.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

/** Hardware-back listeners registered by the screen under test (latest last, like RN). */
const backListeners = vi.hoisted(() => [] as Array<() => boolean>);
const alertMock = vi.hoisted(() => vi.fn());

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_event: string, fn: () => boolean) => {
      backListeners.push(fn);
      return {
        remove: () => {
          const i = backListeners.indexOf(fn);
          if (i >= 0) backListeners.splice(i, 1);
        },
      };
    },
  },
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
  ErrorState: 'ErrorState',
  Icon: 'Icon',
  ScreenStatusBar: 'ScreenStatusBar',
  appAlert: alertMock,
}));

const farmsApi = vi.hoisted(() => ({
  getFarms: vi.fn(),
  getPlots: vi.fn(),
  updateFarm: vi.fn(),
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

import { UploadNewSoilTestScreen } from '../screens/farm/soil/UploadNewSoilTestScreen';
import { useSoilTestForm } from '../screens/farm/soil/uploadSoilTest/useSoilTestForm';
import { clearSoilTestDraft } from '../storage/soilTestDraft';
import { PRESET_WATER_SOURCES_SEPARATOR } from '../screens/farm/soil/uploadSoilTest/constants';
import { WaterContextBox } from '../screens/farm/soil/uploadSoilTest/WaterContextBox';
import { FieldContextScreen } from '../screens/profile/FieldContextScreen';
import { t } from '../../../i18n/farmer';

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

function farm(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { id, name, isPrimary: false, village: null, district: '', waterSources: [] as string[], ...extra };
}

const FARM_A = farm('farm-a', 'Hillside Plot', { isPrimary: true, waterSources: ['Open well'] });
const FARM_B = farm('farm-b', 'Two Zone Farm');
const PLOTS: Record<string, Array<{ id: string; name: string }>> = {
  'farm-a': [{ id: 'plot-a1', name: 'Zone A1' }],
  'farm-b': [
    { id: 'plot-b1', name: 'North Terrace' },
    { id: 'plot-b2', name: 'South Slope' },
  ],
};

type FormApi = ReturnType<typeof useSoilTestForm>;

async function mountForm(
  farmId: string,
  onEditWaterSources?: (farmId: string) => void,
): Promise<{ api: () => FormApi; tree: renderer.ReactTestRenderer }> {
  let latest!: FormApi;
  function Harness(): null {
    latest = useSoilTestForm({ farmId, onEditWaterSources });
    return null;
  }
  const tree = await mount(<Harness />);
  return { api: () => latest, tree };
}

const ENTERED = {
  testDate: '01/09/26',
  nextDue: '01/09/27',
  organicCarbon: '0.8',
  ph: '6.5',
  ec: '0.3',
  tds: '120',
  nitrogen: '210',
  phosphorus: '18',
  potassium: '150',
  limeStatus: 'NOT_REQUIRED',
  attachedDoc: { name: 'report.pdf', size: '1.2 MB · PDF', uri: 'file:///cache/report.pdf' },
};

/** Farm B chosen, its second zone, every field filled, then Edit on the water source. */
async function fillAndOpenEditor(onEdit: (farmId: string) => void): Promise<renderer.ReactTestRenderer> {
  const { api, tree } = await mountForm('farm-a', onEdit);
  await act(async () => {
    api().selectFarm('farm-b');
  });
  await settle();
  await act(async () => {
    api().selectZone('plot-b2');
    api().patch(ENTERED);
  });
  await act(async () => {
    api().editWaterSources();
  });
  return tree;
}

beforeEach(() => {
  vi.clearAllMocks();
  backListeners.length = 0;
  clearSoilTestDraft();
  farmsApi.getFarms.mockResolvedValue([FARM_A, FARM_B]);
  farmsApi.getPlots.mockImplementation(async (farmId: string) => PLOTS[farmId] ?? []);
  soilApi.createSoilTest.mockResolvedValue({ id: 'new', ph: 6.5, organicCarbonPct: 0.8, ecDsPerM: 0.3, limeStatus: null });
});

describe('Upload New Soil Test: Edit water source keeps what the farmer entered', () => {
  it('opens the water-source editor for the farm chosen in the form', async () => {
    const onEdit = vi.fn();
    await fillAndOpenEditor(onEdit);
    expect(onEdit).toHaveBeenCalledWith('farm-b');
  });

  it('restores every entered field, the chosen farm and zone after returning from the editor', async () => {
    const tree = await fillAndOpenEditor(vi.fn());
    // The router unmounts the form while Field Context is open ...
    act(() => tree.unmount());
    // ... where the farmer saves a water source for farm B.
    farmsApi.getFarms.mockResolvedValue([FARM_A, { ...FARM_B, waterSources: ['Borewell', 'Farm pond'] }]);

    // Back remounts the form with the same route farm it was opened with.
    const { api } = await mountForm('farm-a');
    expect(api().state).toMatchObject({ ...ENTERED, selectedFarmId: 'farm-b', plotId: 'plot-b2', plotFarmId: 'farm-b' });
    // The water sources just saved show (re-read from the farm, never from the draft).
    expect(api().state.waterSourcesText).toBe(['Borewell', 'Farm pond'].join(PRESET_WATER_SOURCES_SEPARATOR));

    // And the restored form saves against the restored farm and zone (the lab
    // report is removed only because this test has no real file to upload).
    await act(async () => {
      api().patch({ attachedDoc: null });
    });
    await act(async () => {
      await api().handleSave();
    });
    expect(soilApi.createSoilTest).toHaveBeenCalledWith(
      'farm-b',
      'plot-b2',
      expect.objectContaining({ ph: 6.5, organicCarbonPct: 0.8, ecDsPerM: 0.3, tdsPpm: 120, limeStatus: 'NOT_REQUIRED' }),
    );
    expect(api().state.savedSuccess?.waterSources).toBe(['Borewell', 'Farm pond'].join(PRESET_WATER_SOURCES_SEPARATOR));
  });

  it('a restored farm that no longer exists falls back to the default farm and its first zone', async () => {
    const tree = await fillAndOpenEditor(vi.fn());
    act(() => tree.unmount());
    farmsApi.getFarms.mockResolvedValue([FARM_A]);
    const { api } = await mountForm('farm-a');
    expect(api().state.selectedFarmId).toBe('farm-a');
    expect(api().state.plotId).toBe('plot-a1');
    expect(api().state.ph).toBe(ENTERED.ph);
  });

  it('the draft is used once: the next new soil test opens blank', async () => {
    const tree = await fillAndOpenEditor(vi.fn());
    act(() => tree.unmount());
    const back = await mountForm('farm-a');
    expect(back.api().state.ph).toBe(ENTERED.ph);
    act(() => back.tree.unmount()); // Cancel / Save / Back out of the flow

    const next = await mountForm('farm-a');
    expect(next.api().state).toMatchObject({
      testDate: '',
      ph: '',
      organicCarbon: '',
      attachedDoc: null,
      selectedFarmId: 'farm-a',
      plotId: 'plot-a1',
    });
  });

  it('leaving the form without opening the editor leaves nothing behind', async () => {
    const first = await mountForm('farm-a');
    await act(async () => {
      first.api().patch(ENTERED);
    });
    act(() => first.tree.unmount());
    const next = await mountForm('farm-a');
    expect(next.api().state.ph).toBe('');
    expect(next.api().state.attachedDoc).toBeNull();
  });
});

describe('Upload New Soil Test screen: the water source Edit button', () => {
  it('hands the selected farm to onNavigateToFieldContext', async () => {
    const onNavigateToFieldContext = vi.fn();
    const tree = await mount(
      <UploadNewSoilTestScreen farmId="farm-a" onNavigateToFieldContext={onNavigateToFieldContext} />,
    );
    const edit = tree.root.findAll((n) => n.props['testID'] === 'soil-water-edit' && typeof n.type === 'string');
    expect(edit).toHaveLength(1);
    await act(async () => {
      (edit[0]!.props['onPress'] as () => void)();
    });
    expect(onNavigateToFieldContext).toHaveBeenCalledWith('farm-a');
  });
});

function textsOf(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => (n.props['children'] === undefined ? [] : [n.props['children']]))
    .flat()
    .filter((c): c is string => typeof c === 'string');
}

describe('Upload New Soil Test: the water source box', () => {
  it('shows a localised "Not set" (never a bare dash) when the farm has no water source', async () => {
    const tree = await mount(<WaterContextBox waterSourcesText="" onEdit={vi.fn()} />);
    const texts = textsOf(tree);
    expect(texts).toContain(t('farmer.uploadSoilTest.water.notSet'));
    expect(texts).not.toContain('—');
  });

  it('shows the farm water sources when there are some', async () => {
    const tree = await mount(<WaterContextBox waterSourcesText="Borewell" onEdit={vi.fn()} />);
    expect(textsOf(tree)).toContain('Borewell');
    expect(textsOf(tree)).not.toContain(t('farmer.uploadSoilTest.water.notSet'));
  });
});

/**
 * The phone's bug (2026-12-22): the farm row's `water_sources` stayed `{}` while
 * its land boundaries were saved, so the soil form correctly showed nothing. On
 * the emulator a water source picked on Field Context and then left with Back
 * (header arrow, Cancel or the Android back key) was thrown away without a word,
 * reproducing exactly that screen. Leaving with unsaved changes now asks first.
 */
describe('Field Context: a picked water source is not silently discarded on Back', () => {
  const EMPTY_FARM = farm('farm-a', 'Plot 1', { isPrimary: true, waterSources: [], landBoundaryContext: [], notes: null });

  async function mountFieldContext() {
    farmsApi.getFarms.mockResolvedValue([EMPTY_FARM]);
    farmsApi.updateFarm.mockResolvedValue({ ...EMPTY_FARM, waterSources: ['Borewell'] });
    const onNavigateBack = vi.fn();
    const onNavigateToZones = vi.fn();
    const tree = await mount(
      <FieldContextScreen farmId="farm-a" onNavigateBack={onNavigateBack} onNavigateToZones={onNavigateToZones} />,
    );
    return { tree, onNavigateBack, onNavigateToZones };
  }

  async function press(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
    const node = tree.root.find((n) => n.props['testID'] === testID && typeof n.type === 'string');
    await act(async () => {
      (node.props['onPress'] as () => void)();
    });
    await settle();
  }

  async function pickBorewell(tree: renderer.ReactTestRenderer): Promise<void> {
    await press(tree, 'field-context-water-add');
    await press(tree, 'field-context-water-option-Borewell');
  }

  type AlertButton = { text: string; style?: string; onPress?: () => void | Promise<void> };
  function alertButton(label: string): AlertButton {
    const buttons = alertMock.mock.calls[0]![2] as AlertButton[];
    return buttons.find((b) => b.text === label)!;
  }

  it('Back with no changes leaves straight away', async () => {
    const { tree, onNavigateBack } = await mountFieldContext();
    await press(tree, 'field-context-back');
    expect(alertMock).not.toHaveBeenCalled();
    expect(onNavigateBack).toHaveBeenCalledTimes(1);
  });

  it.each(['field-context-back', 'field-context-cancel'])(
    '%s after picking a water source asks before leaving, and Save there saves it',
    async (testID) => {
      const { tree, onNavigateBack, onNavigateToZones } = await mountFieldContext();
      await pickBorewell(tree);
      await press(tree, testID);
      expect(onNavigateBack).not.toHaveBeenCalled();
      expect(alertMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        await alertButton(t('farmer.common.save')).onPress!();
      });
      await settle();
      expect(farmsApi.updateFarm).toHaveBeenCalledWith('farm-a', expect.objectContaining({ waterSources: ['Borewell'] }));
      expect(onNavigateToZones).toHaveBeenCalledWith('farm-a');
      expect(onNavigateBack).not.toHaveBeenCalled();
    },
  );

  it('Discard leaves without saving', async () => {
    const { tree, onNavigateBack } = await mountFieldContext();
    await pickBorewell(tree);
    await press(tree, 'field-context-back');
    await act(async () => {
      await alertButton(t('farmer.fieldContext.unsaved.discard')).onPress!();
    });
    expect(farmsApi.updateFarm).not.toHaveBeenCalled();
    expect(onNavigateBack).toHaveBeenCalledTimes(1);
  });

  it('the Android back key is held (not passed to the router) while there are unsaved changes', async () => {
    const { tree, onNavigateBack } = await mountFieldContext();
    await pickBorewell(tree);
    const handler = backListeners[backListeners.length - 1]!;
    let handled = false;
    act(() => {
      handled = handler();
    });
    expect(handled).toBe(true);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(onNavigateBack).not.toHaveBeenCalled();
  });

  it('the Android back key with no changes is left to the router', async () => {
    await mountFieldContext();
    const handler = backListeners[backListeners.length - 1];
    expect(handler ? handler() : false).toBe(false);
    expect(alertMock).not.toHaveBeenCalled();
  });
});
