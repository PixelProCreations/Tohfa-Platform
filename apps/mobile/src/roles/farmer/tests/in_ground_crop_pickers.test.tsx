/**
 * Owner rule: a PLANNED crop (not planted yet) must not appear in a crop picker where the farmer logs
 * something done to a crop that is in the ground. Per BR-254 its first milestone moves it to GROWING, so it
 * is offered there only afterwards.
 *
 * In-ground pickers (GROWING only, IN_GROUND_CROP_STATUSES):
 *   Add Input Applied (farm-wide), Log Pest Treatment, Report Detection, Pest Library crop filter.
 * Pickers that keep planned crops (PLANNED + GROWING): the default of useActiveCropItems
 * (ACTIVE_CROP_STATUSES) and the dashboard milestones source (api/crops ACTIVE_FARM_CROP_STATUSES).
 *
 * The screens are driven with a useActiveCropItems that filters a fixture by the `statuses` it is given, so
 * a screen that stops asking for GROWING only shows the planned crop and fails here. The last block runs the
 * real hook against a fake server.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React, { useEffect } from 'react';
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
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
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
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: () => undefined,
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
vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, api: { get: apiGet, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } };
});

type Status = 'PLANNED' | 'GROWING';
const hoisted = vi.hoisted(() => {
  const item = (id: string, name: string, zone: string) => ({
    id,
    name,
    variety: '',
    cropType: 'custom',
    zone,
    zoneShort: zone,
    plotId: 'plot-1',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
  });
  return {
    // Not planted yet / in the ground.
    FIXTURE: [
      { status: 'PLANNED', item: item('c-avocado', 'Avocado', 'Upper terrace') },
      { status: 'GROWING', item: item('c-carrot', 'Carrot', 'Lower field') },
    ] as { status: Status; item: Record<string, unknown> }[],
    /** true: the REAL useActiveCropItems runs (last describe block). */
    mode: { real: false },
    /** The `statuses` argument of every call, in order (undefined = the hook's default). */
    calls: [] as (readonly string[] | undefined)[],
  };
});
vi.mock('../screens/farm/crops/cropItems', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown> & typeof CropItemsModule>();
  return {
    ...actual,
    useActiveCropItems: (options: { statuses?: readonly string[] } = {}) => {
      hoisted.calls.push(options.statuses);
      if (hoisted.mode.real) return actual.useActiveCropItems(options as never);
      const statuses = options.statuses ?? actual.ACTIVE_CROP_STATUSES;
      return {
        items: hoisted.FIXTURE.filter((f) => statuses.includes(f.status)).map((f) => f.item),
        loading: false,
        error: null,
        reload: async () => undefined,
      };
    },
  };
});

import type * as CropItemsModule from '../screens/farm/crops/cropItems';
import { AddInputAppliedScreen } from '../screens/farm/crops/AddInputAppliedScreen';
import { LogPestTreatmentScreen } from '../screens/farm/pest/LogPestTreatmentScreen';
import { PestLibraryScreen } from '../screens/farm/pest/PestLibraryScreen';
import { ReportDetectionModal } from '../screens/farm/pest/pestManagement/ReportDetectionModal';
import { useReportForm } from '../screens/farm/pest/pestManagement/useReportForm';
import {
  ACTIVE_CROP_STATUSES,
  IN_GROUND_CROP_STATUSES,
  useActiveCropItems,
  type CropItem,
} from '../screens/farm/crops/cropItems';
import { ACTIVE_FARM_CROP_STATUSES } from '../api/crops';
import { clearCatalogOptionsCache } from '../screens/farm/catalogOptions/useCatalogOptions';
import { setLocale } from '../../../i18n/farmer';

function renderedText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string[] {
  if (node === null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(renderedText);
  return (node.children ?? []).flatMap(renderedText);
}
const textOf = (tree: renderer.ReactTestRenderer): string => renderedText(tree.toJSON()).join('\n');
const idsWithPrefix = (tree: renderer.ReactTestRenderer, prefix: string): string[] =>
  tree.root
    .findAll((n) => typeof n.props.testID === 'string' && (n.props.testID as string).startsWith(prefix))
    .map((n) => n.props.testID as string);

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
async function pressTestId(tree: renderer.ReactTestRenderer, testID: string): Promise<void> {
  const node = tree.root.find((n) => n.props.testID === testID && typeof n.props.onPress === 'function');
  await act(async () => {
    (node.props as { onPress: () => void }).onPress();
  });
  await settle();
}

beforeEach(() => {
  setLocale('en');
  clearCatalogOptionsCache();
  hoisted.mode.real = false;
  hoisted.calls.length = 0;
  apiGet.mockReset();
  apiGet.mockImplementation((p: string) => {
    if (p === '/farms') return Promise.resolve({ items: [{ id: 'farm-1' }] });
    if (p === '/farms/farm-1/plots') return Promise.resolve({ items: [{ id: 'plot-1' }] });
    if (p === '/weather-risk-notes') return Promise.resolve({ items: [] });
    if (p === '/pest-library' || p.startsWith('/pest-library?')) return Promise.resolve({ items: [] });
    if (p === '/farmers/me/catalog-options?kind=INPUT_PURPOSE') return Promise.resolve({ items: [] });
    return Promise.reject(new Error(`unexpected path ${p}`));
  });
});

/** Every call the screen made asked for the in-ground statuses (and only those). */
function expectAskedForGrowingOnly(): void {
  expect(hoisted.calls.length).toBeGreaterThan(0);
  for (const statuses of hoisted.calls) expect([...(statuses ?? [])]).toEqual(['GROWING']);
}

describe('the status sets', () => {
  it('in-ground pickers are GROWING only', () => {
    expect([...IN_GROUND_CROP_STATUSES]).toEqual(['GROWING']);
  });

  it('owner: the default of useActiveCropItems (ACTIVE_CROP_STATUSES) still includes PLANNED crops', () => {
    expect([...ACTIVE_CROP_STATUSES].sort()).toEqual(['GROWING', 'PLANNED']);
  });

  it('owner: the dashboard milestones source (ACTIVE_FARM_CROP_STATUSES) keeps planned crops', () => {
    // A planned crop is where the farmer records the first milestone, so the milestones picker must list it.
    // dashboard_crop_milestones_tile.test.tsx also drives a PLANNED Leek / Avocado through that picker.
    expect(ACTIVE_FARM_CROP_STATUSES).toContain('PLANNED');
    expect(ACTIVE_FARM_CROP_STATUSES).toContain('GROWING');
  });
});

describe('owner: a planned crop is not offered where something is done to a crop in the ground', () => {
  it('Add Input Applied (farm-wide crop picker): Carrot yes, planned Avocado no', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AddInputAppliedScreen crop={null} initialInputType="Fertigation" onBack={() => undefined} />);
    });
    await settle();
    await pressTestId(tree, 'addInput.cropPicker');
    expect(idsWithPrefix(tree, 'addInput.cropOption.')).toEqual(['addInput.cropOption.c-carrot']);
    expect(textOf(tree)).toContain('Carrot');
    expect(textOf(tree)).not.toContain('Avocado');
    expectAskedForGrowingOnly();
  });

  it('Log Pest Treatment (crop modal): Carrot yes, planned Avocado no', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LogPestTreatmentScreen farmId="farm-1" plotId="plot-1" />);
    });
    await settle();
    const text = textOf(tree);
    expect(text).toContain('Lower field (Carrot)');
    expect(text).not.toContain('Avocado');
    expectAskedForGrowingOnly();
  });

  it('Report Detection (crop picker): Carrot yes, planned Avocado no', async () => {
    function Harness(): React.JSX.Element {
      const form = useReportForm({
        resolvedFarmId: 'farm-1',
        plotId: 'plot-1',
        setResolvedFarmId: () => undefined,
        setPlotId: () => undefined,
        onCreated: () => undefined,
      });
      const { setIsReportModalVisible } = form;
      useEffect(() => setIsReportModalVisible(true), [setIsReportModalVisible]);
      return <ReportDetectionModal form={form} />;
    }
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<Harness />);
    });
    await settle();
    await pressTestId(tree, 'reportDetection.cropPicker');
    expect(idsWithPrefix(tree, 'reportDetection.cropOption.')).toEqual(['reportDetection.cropOption.c-carrot']);
    expect(textOf(tree)).toContain('Carrot');
    expect(textOf(tree)).not.toContain('Avocado');
    expectAskedForGrowingOnly();
  });

  it('Pest Library (crop filter): All crops and Carrot, planned Avocado no', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<PestLibraryScreen farmId="farm-1" />);
    });
    await settle();
    expect(idsWithPrefix(tree, 'pestLibrary.cropOption.')).toEqual([
      'pestLibrary.cropOption.All crops',
      'pestLibrary.cropOption.Carrot',
    ]);
    expect(textOf(tree)).not.toContain('Avocado');
    expectAskedForGrowingOnly();
  });

  it('control: a picker on the default statuses does offer the planned Avocado (the fixture filter works)', async () => {
    function Probe(): React.JSX.Element {
      const { items } = useActiveCropItems();
      return <>{items.map((i) => <React.Fragment key={i.id}>{(i as CropItem).name}</React.Fragment>)}</>;
    }
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<Probe />);
    });
    expect(textOf(tree)).toContain('Avocado');
    expect(textOf(tree)).toContain('Carrot');
  });
});

// ── The real hook ───────────────────────────────────────────────────────────

describe('useActiveCropItems (real hook, fake server)', () => {
  const cropRow = (id: string, cropName: string, status: string): Record<string, unknown> => ({
    id,
    plotId: 'plot-1',
    cropName,
    cropIconKey: null,
    seedVariety: null,
    status,
    plantedOn: null,
    expectedHarvestOn: null,
    cropImageUrl: null,
    categorySlug: null,
    categoryName: null,
  });

  beforeEach(() => {
    hoisted.mode.real = true;
    apiGet.mockReset();
    apiGet.mockImplementation((p: string) => {
      if (p === '/farmers/me/diary/plots') {
        return Promise.resolve({ items: [{ id: 'plot-1', name: 'Lower field', areaAcres: null }] });
      }
      if (p.startsWith('/farmers/me/plots/plot-1/crops')) {
        return Promise.resolve({
          items: [
            cropRow('c-avocado', 'Avocado', 'PLANNED'),
            cropRow('c-carrot', 'Carrot', 'GROWING'),
            cropRow('c-old', 'Beetroot', 'HARVESTED'),
          ],
          page: { nextCursor: null, hasMore: false },
        });
      }
      return Promise.reject(new Error(`unexpected path ${p}`));
    });
  });

  async function names(options?: { statuses?: readonly ('PLANNED' | 'GROWING')[] }): Promise<string[]> {
    let latest: CropItem[] = [];
    function Probe(): null {
      latest = useActiveCropItems(options).items;
      return null;
    }
    await act(async () => {
      renderer.create(<Probe />);
    });
    await settle();
    return latest.map((i) => i.name);
  }

  it('statuses: [GROWING] returns only the GROWING crop', async () => {
    expect(await names({ statuses: IN_GROUND_CROP_STATUSES as ('GROWING')[] })).toEqual(['Carrot']);
  });

  it('the default returns the planned and the growing crop, never a harvested one', async () => {
    expect((await names()).sort()).toEqual(['Avocado', 'Carrot']);
  });
});
