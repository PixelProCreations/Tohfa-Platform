/**
 * Crop Detail (and the per-crop Inputs history it links to) is a read-only
 * history view for a HARVESTED crop.
 *
 * A harvested crop is a closed season: BR-42b already refuses a new diary entry
 * on a plot with no GROWING crop, and logging, editing or deleting inputs on a
 * closed crop is not something the farmer should be offered. So for HARVESTED:
 *  - Crop Detail hides its hero "Edit" button (it opens the new-crop form);
 *  - the crop's Inputs history hides its "+" button and each row's Edit/Delete.
 * Every READ view stays reachable (milestones, diary, inputs, workforce, NPK),
 * and nothing changes for PLANNED / GROWING crops.
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Alert: { alert: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  ImageBackground: 'ImageBackground',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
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
  Button: 'Button',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const cropDetailHook = vi.hoisted(() => ({ useCropDetail: vi.fn() }));
vi.mock('../screens/farm/crops/cropDetail/useCropDetail', () => cropDetailHook);

const inputHook = vi.hoisted(() => ({ useInputApplications: vi.fn() }));
vi.mock('../screens/farm/crops/inputApplications', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useInputApplications: inputHook.useInputApplications };
});

import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import { CropInputsAppliedScreen } from '../screens/farm/crops/CropInputsAppliedScreen';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import { t } from '../../../i18n/farmer';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label);

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

function farmCrop(status: FarmCropStatus): FarmCropResponse {
  return {
    id: 'crop-beans',
    plotId: 'plot-1',
    cropMasterId: 'cm-beans',
    cropName: 'Beans',
    cropNameTa: null,
    cropIconKey: null,
    status,
    plantedOn: '2026-06-01',
    expectedHarvestOn: '2026-08-20',
    actualHarvestOn: status === 'HARVESTED' ? '2026-08-25' : null,
    expectedYieldKg: 400,
    actualYieldKg: status === 'HARVESTED' ? 380 : null,
    seedVariety: 'French Bush',
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: null,
  };
}

function cropItem(cropStatus?: FarmCropStatus): CropItem {
  return {
    id: 'crop-beans',
    name: 'Beans',
    variety: 'French Bush',
    cropType: 'custom',
    zone: 'Zone A',
    zoneShort: 'Zone A',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
    ...(cropStatus !== undefined ? { cropStatus } : {}),
  };
}

function hookResult(status: FarmCropStatus | null) {
  return {
    farmCrop: status === null ? null : farmCrop(status),
    cropPlot: { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 },
    diaryEntries: [],
    // useCropDetail now also returns the Linked Records sources; still loading here.
    linked: {
      milestones: { status: 'loading' },
      inputs: { status: 'loading' },
      workforce: { status: 'loading' },
      npk: { status: 'loading' },
    },
    loadingCrop: false,
    cropError: null,
    loadCropDetail: vi.fn(),
  };
}

const READ_VIEWS = [
  'farmer.cropDetail.a11y.viewMilestones',
  'farmer.cropDetail.a11y.viewDiary',
  'farmer.cropDetail.a11y.viewInputs',
  'farmer.cropDetail.a11y.viewWorkforce',
  'farmer.cropDetail.a11y.viewNpk',
] as const;

function navProps() {
  return {
    onBack: vi.fn(),
    onEdit: vi.fn(),
    onNavigateToMilestones: vi.fn(),
    onNavigateToDiary: vi.fn(),
    onNavigateToInputs: vi.fn(),
    onNavigateToWorkforce: vi.fn(),
    onNavigateToNPK: vi.fn(),
  };
}

beforeEach(() => {
  cropDetailHook.useCropDetail.mockReset();
  inputHook.useInputApplications.mockReset();
});

describe('Crop Detail for a HARVESTED crop is a read-only history view', () => {
  it('hides the Edit button when the server says the crop is HARVESTED', async () => {
    cropDetailHook.useCropDetail.mockReturnValue(hookResult('HARVESTED'));
    const tree = await render(<CropDetailScreen crop={cropItem()} {...navProps()} />);
    expect(byLabel(tree, t('farmer.cropDetail.a11y.edit'))).toHaveLength(0);
  });

  it('hides the Edit button for a crop opened from Harvested Crops before the server row is back', async () => {
    cropDetailHook.useCropDetail.mockReturnValue(hookResult(null));
    const tree = await render(<CropDetailScreen crop={cropItem('HARVESTED')} {...navProps()} />);
    expect(byLabel(tree, t('farmer.cropDetail.a11y.edit'))).toHaveLength(0);
  });

  it('keeps every READ view reachable: milestones, diary, inputs, workforce and NPK', async () => {
    cropDetailHook.useCropDetail.mockReturnValue(hookResult('HARVESTED'));
    const props = navProps();
    const tree = await render(<CropDetailScreen crop={cropItem('HARVESTED')} {...props} />);

    for (const key of READ_VIEWS) {
      const card = byLabel(tree, t(key));
      expect(card.length).toBeGreaterThan(0);
    }
    act(() => byLabel(tree, t('farmer.cropDetail.a11y.viewMilestones'))[0]!.props.onPress());
    act(() => byLabel(tree, t('farmer.cropDetail.a11y.viewDiary'))[0]!.props.onPress());
    act(() => byLabel(tree, t('farmer.cropDetail.a11y.viewInputs'))[0]!.props.onPress());
    act(() => byLabel(tree, t('farmer.cropDetail.a11y.viewWorkforce'))[0]!.props.onPress());
    act(() => byLabel(tree, t('farmer.cropDetail.a11y.viewNpk'))[0]!.props.onPress());
    expect(props.onNavigateToMilestones).toHaveBeenCalledTimes(1);
    expect(props.onNavigateToDiary).toHaveBeenCalledTimes(1);
    expect(props.onNavigateToInputs).toHaveBeenCalledTimes(1);
    expect(props.onNavigateToWorkforce).toHaveBeenCalledTimes(1);
    expect(props.onNavigateToNPK).toHaveBeenCalledTimes(1);
  });

  it.each(['GROWING', 'PLANNED'] as const)('a %s crop still shows Edit, and it still works', async (status) => {
    cropDetailHook.useCropDetail.mockReturnValue(hookResult(status));
    const props = navProps();
    const tree = await render(<CropDetailScreen crop={cropItem()} {...props} />);

    const edit = byLabel(tree, t('farmer.cropDetail.a11y.edit'));
    expect(edit).toHaveLength(1);
    expect(textOf(edit[0]!)).toBe(t('farmer.cropDetail.hero.edit'));
    act(() => edit[0]!.props.onPress());
    expect(props.onEdit).toHaveBeenCalledTimes(1);
    for (const key of READ_VIEWS) expect(byLabel(tree, t(key)).length).toBeGreaterThan(0);
  });
});

describe("a HARVESTED crop's Inputs history is read-only", () => {
  const ROW = {
    key: 'ci-1',
    kind: 'fertigation',
    name: 'Vermicompost',
    appliedOn: '2026-07-10',
    quantity: null,
    cost: null,
    cropName: 'Beans',
    zoneName: 'Zone A',
    purpose: null,
    targetPest: null,
    appliedBy: null,
    cropInput: { farmCropId: 'crop-beans', id: 'ci-1' },
  };

  function readyHook() {
    return {
      state: 'ready',
      data: { applications: [ROW], complete: true, partial: false },
      retry: vi.fn(),
      refreshing: false,
      refresh: vi.fn(),
    };
  }

  it('readOnly hides the "+" button and every row Edit / Delete, but still lists the inputs', async () => {
    inputHook.useInputApplications.mockReturnValue(readyHook());
    const tree = await render(
      <CropInputsAppliedScreen crop={cropItem('HARVESTED')} readOnly onNewInput={vi.fn()} onEditInput={vi.fn()} />,
    );

    expect(byTestId(tree, 'inputHistory.row.ci-1')).toHaveLength(1);
    expect(textOf(byTestId(tree, 'inputHistory.row.ci-1.title')[0]!)).toBe('Vermicompost');
    expect(byTestId(tree, 'inputHistory.fab')).toHaveLength(0);
    expect(byTestId(tree, 'inputHistory.row.ci-1.edit')).toHaveLength(0);
    expect(byTestId(tree, 'inputHistory.row.ci-1.delete')).toHaveLength(0);
  });

  it('without readOnly (a GROWING crop) the "+" button, Edit and Delete are all still there', async () => {
    inputHook.useInputApplications.mockReturnValue(readyHook());
    const onNewInput = vi.fn();
    const tree = await render(
      <CropInputsAppliedScreen crop={cropItem()} onNewInput={onNewInput} onEditInput={vi.fn()} />,
    );

    expect(byTestId(tree, 'inputHistory.fab')).toHaveLength(1);
    expect(byTestId(tree, 'inputHistory.row.ci-1.edit')).toHaveLength(1);
    expect(byTestId(tree, 'inputHistory.row.ci-1.delete')).toHaveLength(1);
    act(() => byTestId(tree, 'inputHistory.fab')[0]!.props.onPress());
    expect(onNewInput).toHaveBeenCalledTimes(1);
  });
});
