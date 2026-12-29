/**
 * Editing a crop from Crop Detail must update THAT crop (PATCH
 * /farmers/me/crops/:id), never create a second one.
 *
 * Before: Crop Detail's Edit opened a blank New Crop form whose Save called
 * createFarmCrop, so "editing" a crop added a duplicate planting. Now:
 *  - the route opens the form with the selected crop's id;
 *  - the form loads that crop and fills every field from it;
 *  - Save sends only the fields UpdateFarmCropBody allows (never plotId,
 *    cropMasterId or status) through updateFarmCrop, and never createFarmCrop;
 *  - zone and crop type are shown read-only (the server does not let them change);
 *  - a failed save shows the error and does not report success;
 *  - creating a crop still uses createFarmCrop.
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  useWindowDimensions: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }),
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: vi.fn(),
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
}));

const api = vi.hoisted(() => ({
  listDiaryPlots: vi.fn(),
  listCropMaster: vi.fn(),
  getFarmCrop: vi.fn(),
  createFarmCrop: vi.fn(),
  updateFarmCrop: vi.fn(),
}));
vi.mock('../api/farmDiary', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listDiaryPlots: api.listDiaryPlots,
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listCropMaster: api.listCropMaster,
  getFarmCrop: api.getFarmCrop,
  createFarmCrop: api.createFarmCrop,
  updateFarmCrop: api.updateFarmCrop,
}));

import { NewCropScreen } from '../screens/farm/crops/NewCropScreen';
import { nt } from '../screens/farm/crops/newCrop/i18n';
import type { CropMasterResponse, FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import type { CropItem } from '../screens/farm/crops/cropItems';
import { formatErrorMessage } from '../../../shell/api/client';
import { t } from '../../../i18n/farmer';

const PLOTS: DiaryPlot[] = [
  { id: 'plot-1', name: 'Zone A', areaAcres: 1 },
  { id: 'plot-2', name: 'Zone B', areaAcres: 2 },
];

function master(id: string, name: string): CropMasterResponse {
  return {
    id,
    slug: id,
    name,
    nameTa: null,
    categoryId: 'cat',
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: null,
    shelfLifeDays: null,
    iconKey: null,
    isActive: true,
    durationDays: '70 days',
    isPerennial: false,
  };
}
const MASTERS = [master('cm-carrot', 'Carrot'), master('cm-beans', 'Beans')];

/** The crop being edited: Beans on Zone B (neither is the form's create default). */
const ROW: FarmCropResponse = {
  id: 'fc-beans',
  plotId: 'plot-2',
  cropMasterId: 'cm-beans',
  cropName: 'Beans',
  cropNameTa: null,
  cropIconKey: null,
  status: 'GROWING',
  plantedOn: '2026-11-01',
  expectedHarvestOn: '2027-01-20',
  actualHarvestOn: null,
  expectedYieldKg: 400,
  actualYieldKg: null,
  seedVariety: 'French Bush',
  seedCompany: 'Namdhari',
  seedQuantity: 2,
  seedQuantityUnit: 'kg',
  seedCostPaise: 125050,
  expectedGrade: 'GRADE_B',
  notes: 'keep me',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: null,
};

const ALLOWED_UPDATE_KEYS = new Set([
  'status', 'plantedOn', 'expectedHarvestOn', 'actualHarvestOn', 'expectedYieldKg', 'actualYieldKg',
  'seedVariety', 'seedCompany', 'seedQuantity', 'seedQuantityUnit', 'seedCostPaise', 'expectedGrade', 'notes',
]);

const textOf = (n: ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('');

async function mount(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}

const inputs = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TextInput');

const inputWithPlaceholder = (tree: renderer.ReactTestRenderer, placeholder: string) =>
  inputs(tree).find((n) => n.props.placeholder === placeholder)!;

const touchableWithText = (tree: renderer.ReactTestRenderer, text: string) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(text));

async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    node.props.onPress();
  });
}

async function goToStepTwoAndSave(tree: renderer.ReactTestRenderer): Promise<void> {
  await press(touchableWithText(tree, nt('footer.next'))[0]!);
  await press(touchableWithText(tree, nt('footer.save'))[0]!);
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.listDiaryPlots.mockResolvedValue(PLOTS);
  api.listCropMaster.mockResolvedValue(MASTERS);
  api.getFarmCrop.mockResolvedValue(ROW);
});

describe('Edit crop (PATCH /farmers/me/crops/:id), not a second crop', () => {
  it('opens the form filled with the selected crop', async () => {
    const tree = await mount(<NewCropScreen farmCropId={ROW.id} />);
    expect(api.getFarmCrop).toHaveBeenCalledWith(ROW.id);

    const all = textOf(tree.root);
    expect(all).toContain(nt('header.editTitle'));
    expect(all).toContain('Zone B');
    expect(all).toContain('Beans');
    expect(inputWithPlaceholder(tree, nt('basic.seedVarietyPlaceholder')).props.value).toBe('French Bush');
    expect(inputWithPlaceholder(tree, nt('basic.seedCompanyPlaceholder')).props.value).toBe('Namdhari');
    expect(inputWithPlaceholder(tree, nt('basic.quantityPlaceholder')).props.value).toBe('2');
    expect(inputWithPlaceholder(tree, nt('basic.costPlaceholder')).props.value).toBe('1250.50');

    await press(touchableWithText(tree, nt('footer.next'))[0]!);
    const step2 = textOf(tree.root);
    expect(step2).toContain('1 Nov 2026');
    expect(step2).toContain('20 Jan 2027');
    expect(inputWithPlaceholder(tree, nt('dates.expectedQtyPlaceholder')).props.value).toBe('400');
  });

  it('shows zone and crop type as read-only: the pickers cannot be opened', async () => {
    const tree = await mount(<NewCropScreen farmCropId={ROW.id} />);
    expect(textOf(tree.root)).toContain(nt('basic.lockedInEdit'));
    const zone = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === nt('basic.selectFarmZoneA11y'),
    );
    expect(zone).toHaveLength(1);
    expect(zone[0]!.props.disabled).toBe(true);
    const crop = touchableWithText(tree, 'Beans').filter((n) => n.props.disabled === true);
    expect(crop.length).toBeGreaterThan(0);
  });

  it('Save sends the edited values through updateFarmCrop with only allowed fields, never createFarmCrop', async () => {
    const updated: FarmCropResponse = { ...ROW, seedVariety: 'Contender', updatedAt: '2026-12-23T00:00:00.000Z' };
    api.updateFarmCrop.mockResolvedValue(updated);
    const onSaveCrop = vi.fn();
    const tree = await mount(<NewCropScreen farmCropId={ROW.id} onSaveCrop={onSaveCrop} />);

    await act(async () => {
      inputWithPlaceholder(tree, nt('basic.seedVarietyPlaceholder')).props.onChangeText('Contender');
    });
    await act(async () => {
      inputWithPlaceholder(tree, nt('basic.seedCompanyPlaceholder')).props.onChangeText('');
    });
    await goToStepTwoAndSave(tree);

    expect(api.createFarmCrop).not.toHaveBeenCalled();
    expect(api.updateFarmCrop).toHaveBeenCalledTimes(1);
    const [id, body] = api.updateFarmCrop.mock.calls[0]! as [string, Record<string, unknown>];
    expect(id).toBe(ROW.id);
    for (const key of Object.keys(body)) expect(ALLOWED_UPDATE_KEYS.has(key)).toBe(true);
    expect(body).not.toHaveProperty('plotId');
    expect(body).not.toHaveProperty('cropMasterId');
    expect(body).not.toHaveProperty('status');
    expect(body).not.toHaveProperty('notes');
    expect(body).toEqual({
      plantedOn: '2026-11-01',
      expectedHarvestOn: '2027-01-20',
      expectedYieldKg: 400,
      seedVariety: 'Contender',
      // Cleared by the farmer: sent as null so the server clears it, not silently kept.
      seedCompany: null,
      seedQuantity: 2,
      seedQuantityUnit: 'kg',
      seedCostPaise: 125050,
      expectedGrade: 'GRADE_B',
    });

    expect(onSaveCrop).toHaveBeenCalledTimes(1);
    const saved = onSaveCrop.mock.calls[0]![0] as CropItem;
    expect(saved.id).toBe(ROW.id);
    expect(saved.variety).toBe('Contender');
    expect(saved.zone).toBe('Zone B');
    expect(saved.cropStatus).toBe('GROWING');
  });

  it('a failed save shows the error, keeps the form and does not report success', async () => {
    const err = new Error('server down');
    api.updateFarmCrop.mockRejectedValue(err);
    const onSaveCrop = vi.fn();
    const tree = await mount(<NewCropScreen farmCropId={ROW.id} onSaveCrop={onSaveCrop} />);
    await goToStepTwoAndSave(tree);

    expect(api.updateFarmCrop).toHaveBeenCalledTimes(1);
    expect(onSaveCrop).not.toHaveBeenCalled();
    expect(api.createFarmCrop).not.toHaveBeenCalled();
    expect(touchableWithText(tree, nt('footer.save')).length).toBeGreaterThan(0);
    expect(textOf(tree.root)).toContain(formatErrorMessage(err, t('farmer.crops.newCrop.saveError')));
  });

  it('a crop that cannot be loaded shows the error state, not an empty create form', async () => {
    api.getFarmCrop.mockRejectedValue(new Error('offline'));
    const tree = await mount(<NewCropScreen farmCropId={ROW.id} />);
    expect(tree.root.findAll((n) => (n.type as unknown) === 'ErrorState')).toHaveLength(1);
    expect(touchableWithText(tree, nt('footer.next'))).toHaveLength(0);
  });
});

describe('creating a crop is unchanged', () => {
  it('without a crop id the form is blank, editable, and Save calls createFarmCrop', async () => {
    api.createFarmCrop.mockResolvedValue({ ...ROW, id: 'fc-new', plotId: 'plot-1', cropMasterId: 'cm-carrot', cropName: 'Carrot' });
    const onSaveCrop = vi.fn();
    const tree = await mount(<NewCropScreen onSaveCrop={onSaveCrop} />);

    expect(api.getFarmCrop).not.toHaveBeenCalled();
    expect(textOf(tree.root)).toContain(nt('header.title'));
    expect(textOf(tree.root)).not.toContain(nt('basic.lockedInEdit'));
    expect(inputWithPlaceholder(tree, nt('basic.seedVarietyPlaceholder')).props.value).toBe('');
    await goToStepTwoAndSave(tree);

    expect(api.updateFarmCrop).not.toHaveBeenCalled();
    expect(api.createFarmCrop).toHaveBeenCalledTimes(1);
    expect(api.createFarmCrop.mock.calls[0]![0]).toBe('plot-1');
    expect(api.createFarmCrop.mock.calls[0]![1]).toMatchObject({ cropMasterId: 'cm-carrot', expectedGrade: 'GRADE_A' });
    expect(onSaveCrop).toHaveBeenCalledTimes(1);
  });
});
