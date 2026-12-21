/**
 * Farm Data "+ Add Diary Entry" form, Diary tab: it no longer records a diary entry, it DEFINES diary activities
 * (owner, 2026-12-08). The admin types a category and one or more activity names, optionally links crop types,
 * and Save sends POST /admin/diary/activities; each name becomes an option in the farmer's diary dropdown.
 *
 * Pins: the tab shows exactly Activity Category (text input), Activity (text input + "+ Add"), Linked crops
 * (optional) and Save, and none of the old diary-entry fields; "+ Add" appends inputs up to 20, remove keeps at
 * least one; crop chips come from the crop master list; validation; the exact request body; success notice dialog then
 * onBack; server errors keep the form; the diary Save is governed by canManageDiary, not by saveEnabled; the
 * other four tabs still follow saveEnabled; ProduceControlFlow passes canManageDiary from can().
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type { Problem } from '@tohfa/shared-types';

const rn = vi.hoisted(() => ({ alert: vi.fn() }));

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: rn.alert },
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

const hooks = vi.hoisted(() => ({
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useCreateDiaryActivities: vi.fn(),
  useCropMasterList: vi.fn(),
  useDeletePlatformEvent: vi.fn(),
  useDiaryCategoryList: vi.fn(),
  usePlatformEventList: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useProduceFilterOptions: vi.fn(),
  useFarmerList: vi.fn(),
  useCreateAdminAnimal: vi.fn(),
  useCreateAdminDiaryEntry: vi.fn(),
  useCreateAdminFarmAsset: vi.fn(),
  useUpdateAdminFarmAsset: vi.fn(),
}));
vi.mock('../api/produceHooks', () => hooks);
vi.mock('../api/catalogOptionsHooks', () => ({
  useCatalogOptionList: () => ({ data: { items: [] }, isLoading: false, isError: false, refetch: () => undefined }),
  useCreateCatalogOption: () => ({ mutateAsync: () => Promise.resolve({}), isPending: false }),
  useUpdateCatalogOption: () => ({ mutateAsync: () => Promise.resolve({}), isPending: false }),
}));
vi.mock('../api/farmerHooks', () => ({ useFarmerList: hooks.useFarmerList }));
vi.mock('../api/adminFarmRecordsHooks', () => ({
  useCreateAdminAnimal: hooks.useCreateAdminAnimal,
  useCreateAdminDiaryEntry: hooks.useCreateAdminDiaryEntry,
  useCreateAdminFarmAsset: hooks.useCreateAdminFarmAsset,
  useUpdateAdminFarmAsset: hooks.useUpdateAdminFarmAsset,
}));
vi.mock('../screens/produce/AddCropTypeScreen', () => ({ AddCropTypeScreen: () => null }));
vi.mock('../screens/produce/CreateEventScreen', () => ({ CreateEventScreen: () => null }));
vi.mock('../screens/produce/ProduceCalendarView', () => ({ ProduceCalendarView: () => null }));
vi.mock('../screens/produce/ZoneCropBreakdownScreen', () => ({ ZoneCropBreakdownScreen: () => null }));
vi.mock('../screens/produce/CropRecordDetailScreen', () => ({ CropRecordDetailScreen: () => null }));
vi.mock('../screens/produce/HarvestForecastInsightsScreen', () => ({ HarvestForecastInsightsScreen: () => null }));
vi.mock('../screens/produce/CropHistoryRecordsScreen', () => ({ CropHistoryRecordsScreen: () => null }));
vi.mock('../screens/produce/ProduceControlFiltersModal', () => ({ ProduceControlFiltersModal: () => null }));

import { AdminAddFarmRecordScreen, type AddRecordTab } from '../screens/farmers/AdminAddFarmRecordScreen';
import { ProduceControlFlow } from '../screens/produce/ProduceControlFlow';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { hasKey, setLocale, t } from '../i18n';

const CROPS = [
  { id: 'crop-carrot', code: 'CRP-001', slug: 'carrot', name: 'Carrot', nameTa: null, categoryId: 'c1', isActive: true },
  { id: 'crop-beans', code: 'CRP-002', slug: 'beans', name: 'Beans', nameTa: null, categoryId: 'c1', isActive: true },
  { id: 'crop-potato', code: 'CRP-003', slug: 'potato', name: 'Potato', nameTa: null, categoryId: 'c1', isActive: true },
];

const diaryMutation = { mutate: vi.fn(), isPending: false };
const otherMutation = { mutate: vi.fn(), isPending: false };

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function byPrefix(tree: renderer.ReactTestRenderer, prefix: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith(prefix));
}
async function press(node: ReactTestInstance | undefined): Promise<void> {
  expect(node, 'control not found').toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}
async function type(node: ReactTestInstance | undefined, value: string): Promise<void> {
  expect(node, 'input not found').toBeDefined();
  await act(async () => {
    (node!.props.onChangeText as (v: string) => void)(value);
  });
}
/** The shared dialog the Diary tab uses for every notice (never Alert.alert): the visible AdminConfirmDialog, if any. */
const openDialog = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
function expectNotice(tree: renderer.ReactTestRenderer, title: string, message: string): void {
  const d = openDialog(tree);
  expect(d, 'a dialog should be open').toBeDefined();
  expect([d!.props.title, d!.props.message]).toEqual([title, message]);
  expect(rn.alert).not.toHaveBeenCalled();
}
const activityInputs = (tree: renderer.ReactTestRenderer) => byPrefix(tree, 'farmrec.add.diary.activity.').filter((n) => (n.type as unknown) === 'TextInput');
const cropChips = (tree: renderer.ReactTestRenderer) => byPrefix(tree, 'farmrec.add.diary.cropChip.');

async function mountForm(
  props: Partial<React.ComponentProps<typeof AdminAddFarmRecordScreen>> = {},
  initialTab: AddRecordTab = 'Diary',
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AdminAddFarmRecordScreen initialTab={initialTab} saveEnabled={false} canManageDiary mode="add" onBack={() => undefined} {...props} />,
    );
  });
  return tree;
}

async function pickCrop(tree: renderer.ReactTestRenderer, name: string): Promise<void> {
  await press(byTestId(tree, 'farmrec.add.diary.crops')[0]);
  const option = tree.root
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .find((n) => n.findAll((c) => (c.type as unknown) === 'Text' && c.children.join('') === name).length > 0);
  await press(option);
}

async function fill(tree: renderer.ReactTestRenderer, category: string, activities: string[]): Promise<void> {
  await type(byTestId(tree, 'farmrec.add.diary.category')[0], category);
  for (let i = 1; i < activities.length; i++) await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
  const inputs = activityInputs(tree);
  for (let i = 0; i < activities.length; i++) await type(inputs[i], activities[i]!);
}

beforeEach(() => {
  setLocale('en');
  rn.alert.mockReset();
  diaryMutation.mutate.mockReset();
  diaryMutation.isPending = false;
  otherMutation.mutate.mockReset();
  hooks.useCropMasterList.mockReturnValue({ data: { items: CROPS }, isLoading: false, isError: false });
  hooks.useCreateDiaryActivities.mockReturnValue(diaryMutation);
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
  hooks.useProduceFilterOptions.mockReturnValue({ data: { zones: [], crops: [] } });
  hooks.useFarmerList.mockReturnValue({ items: [] });
  for (const h of [
    hooks.useCreateCropMaster,
    hooks.useUpdateCropMaster,
    hooks.useDeletePlatformEvent,
    hooks.useCreateAdminAnimal,
    hooks.useCreateAdminDiaryEntry,
    hooks.useCreateAdminFarmAsset,
    hooks.useUpdateAdminFarmAsset,
  ]) {
    h.mockReturnValue(otherMutation);
  }
});

describe('Diary tab fields', () => {
  it('renders exactly Activity Category, Activity + "+ Add", Linked crops and Save Activities', async () => {
    const tree = await mountForm();
    const text = allText(tree);
    expect(text).toContain(t('produce.diaryForm.categoryLabel'));
    expect(text).toContain(t('produce.diaryForm.activityLabel'));
    expect(text).toContain(t('produce.diaryForm.addActivity'));
    expect(text).toContain(t('produce.diaryForm.cropsLabel'));
    expect(text).toContain(t('produce.diaryForm.cropsHelper'));
    expect(text).toContain(t('produce.diaryForm.save'));
    // Category and activity are typed, not picked.
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.type).toBe('TextInput');
    expect(activityInputs(tree)).toHaveLength(1);
    expect(byTestId(tree, 'farmrec.add.diary.save')).toHaveLength(1);
  });

  it('has none of the old diary-entry fields and no dropdown for category or activity', async () => {
    const tree = await mountForm();
    const text = allText(tree);
    for (const gone of ['Date *', 'Plot', 'Time spent', 'Workforce', 'Photos', 'Notes', 'Select Category', 'Select Activity', 'Select Plot', 'Linked crop (optional)']) {
      expect(text, gone).not.toContain(gone);
    }
    expect(byTestId(tree, 'farmrec.add.diary.photo')).toHaveLength(0);
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Pick date')).toHaveLength(0);
    // The only "dropdown" left is the crop multi-select.
    const dropdowns = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === 'Activity Category');
    expect(dropdowns).toHaveLength(0);
  });

  it('"+ Add" appends another activity input, up to 20; remove works and at least one input stays', async () => {
    const tree = await mountForm();
    const add = () => byTestId(tree, 'farmrec.add.diary.addActivity')[0];
    // The first input has no remove control.
    expect(byPrefix(tree, 'farmrec.add.diary.removeActivity.')).toHaveLength(0);
    await press(add());
    expect(activityInputs(tree)).toHaveLength(2);
    expect(byPrefix(tree, 'farmrec.add.diary.removeActivity.')).toHaveLength(1);
    for (let i = 0; i < 25; i++) await press(add());
    expect(activityInputs(tree)).toHaveLength(20);
    expect(add()!.props.accessibilityState).toEqual({ disabled: true });

    // Removing the second input drops exactly that one.
    await type(activityInputs(tree)[0], 'Ploughing');
    await type(activityInputs(tree)[1], 'Bed marking');
    await type(activityInputs(tree)[2], 'Mulching');
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.1')[0]);
    expect(activityInputs(tree)).toHaveLength(19);
    expect(activityInputs(tree).slice(0, 2).map((n) => n.props.value)).toEqual(['Ploughing', 'Mulching']);
    while (byPrefix(tree, 'farmrec.add.diary.removeActivity.').length > 0) {
      await press(byPrefix(tree, 'farmrec.add.diary.removeActivity.')[0]);
    }
    expect(activityInputs(tree)).toHaveLength(1);
    expect(activityInputs(tree)[0]!.props.value).toBe('Ploughing');
  });

  it('linked crops: the picker lists the crop master names, a pick adds a chip, tapping a chip removes it', async () => {
    const tree = await mountForm();
    expect(hooks.useCropMasterList).toHaveBeenCalledWith({ enabled: true });
    await press(byTestId(tree, 'farmrec.add.diary.crops')[0]);
    const modalText = allText(tree);
    for (const c of CROPS) expect(modalText).toContain(c.name);
    const carrot = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
      .find((n) => n.findAll((c) => (c.type as unknown) === 'Text' && c.children.join('') === 'Carrot').length > 0);
    await press(carrot);
    await pickCrop(tree, 'Potato');
    expect(cropChips(tree).map((n) => n.props.testID)).toEqual(['farmrec.add.diary.cropChip.crop-carrot', 'farmrec.add.diary.cropChip.crop-potato']);
    await press(byTestId(tree, 'farmrec.add.diary.cropChip.crop-carrot')[0]);
    expect(cropChips(tree).map((n) => n.props.testID)).toEqual(['farmrec.add.diary.cropChip.crop-potato']);
  });

  it('the crop list is not requested without the diary permission', async () => {
    await mountForm({ canManageDiary: false });
    expect(hooks.useCropMasterList).toHaveBeenCalledWith({ enabled: false });
  });
});

describe('Diary tab validation', () => {
  it('an empty category stops Save with the required alert', async () => {
    const tree = await mountForm();
    await type(activityInputs(tree)[0], 'Ploughing');
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.categoryRequired'));
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
  });

  it('no non-empty activity stops Save', async () => {
    const tree = await mountForm();
    await fill(tree, 'Land prep', ['   ', '']);
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.activityRequired'));
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
  });

  it('a name entered twice (any case) stops Save', async () => {
    const tree = await mountForm();
    await fill(tree, 'Land prep', ['Ploughing', ' ploughing ']);
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.duplicateActivity', { name: 'ploughing' }));
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
  });
});

describe('Diary tab Save', () => {
  it('sends the contract body: trimmed names, empty inputs dropped, no cropIds when none chosen', async () => {
    const tree = await mountForm();
    await fill(tree, '  Land prep ', [' Ploughing ', '', 'Bed marking  ']);
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    expect(diaryMutation.mutate).toHaveBeenCalledTimes(1);
    expect(diaryMutation.mutate.mock.calls[0]![0]).toEqual({
      category: { name: 'Land prep' },
      activities: [{ name: 'Ploughing' }, { name: 'Bed marking' }],
    });
    expect(Object.keys(diaryMutation.mutate.mock.calls[0]![0] as object)).not.toContain('cropIds');
  });

  it('sends cropIds when crops are chosen', async () => {
    const tree = await mountForm();
    await fill(tree, 'Nutrient', ['Compost application']);
    await pickCrop(tree, 'Beans');
    await pickCrop(tree, 'Carrot');
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    expect(diaryMutation.mutate.mock.calls[0]![0]).toEqual({
      category: { name: 'Nutrient' },
      activities: [{ name: 'Compost application' }],
      cropIds: ['crop-beans', 'crop-carrot'],
    });
  });

  it('on success shows the saved notice dialog and OK goes back to Farm Data', async () => {
    const onBack = vi.fn();
    const tree = await mountForm({ onBack });
    await fill(tree, 'Land prep', ['Ploughing', 'Bed marking']);
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    const options = diaryMutation.mutate.mock.calls[0]![1] as { onSuccess: (r: unknown) => void };
    await act(async () => options.onSuccess({}));
    expectNotice(tree, t('produce.diaryForm.savedTitle'), t('produce.diaryForm.savedBody', { count: 2, category: 'Land prep' }));
    const dialog = openDialog(tree)!;
    expect(dialog.props.confirmLabel).toBe(t('produce.ok'));
    expect(dialog.props.onCancel).toBeUndefined();
    expect(onBack).not.toHaveBeenCalled();
    await act(async () => dialog.props.onConfirm());
    expect(openDialog(tree)).toBeUndefined();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  // The 409 CONFLICT row moved to the dedicated duplicate-activity tests below: on this call a 409 means a
  // duplicate name, and admin.error.CONFLICT ("changed by someone else") is misleading there.
  it.each([[422, 'VALIDATION_FAILED']] as const)('a %s (%s) shows the mapped error and keeps the form filled', async (status, code) => {
    const onBack = vi.fn();
    const tree = await mountForm({ onBack });
    await fill(tree, 'Land prep', ['Ploughing']);
    await pickCrop(tree, 'Carrot');
    await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
    const options = diaryMutation.mutate.mock.calls[0]![1] as { onError: (e: unknown) => void };
    await act(async () => options.onError(new ApiError({ type: 'about:blank', title: 'x', status, code } as Problem)));
    expectNotice(tree, t('produce.error.title'), t(`admin.error.${code}`));
    expect(onBack).not.toHaveBeenCalled();
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('Land prep');
    expect(activityInputs(tree)[0]!.props.value).toBe('Ploughing');
    expect(cropChips(tree)).toHaveLength(1);
  });

  describe('duplicate activity (server 409 on POST /admin/diary/activities)', () => {
    const DUP_KEY = 'produce.diaryForm.duplicateActivityServer';

    async function saveAndFail(err: unknown): Promise<renderer.ReactTestRenderer> {
      const tree = await mountForm();
      await fill(tree, 'Land prep', ['Ploughing']);
      await pickCrop(tree, 'Carrot');
      await press(byTestId(tree, 'farmrec.add.diary.save')[0]);
      const options = diaryMutation.mutate.mock.calls[0]![1] as { onError: (e: unknown) => void };
      await act(async () => options.onError(err));
      return tree;
    }
    function expectFormKept(tree: renderer.ReactTestRenderer) {
      expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('Land prep');
      expect(activityInputs(tree)[0]!.props.value).toBe('Ploughing');
      expect(cropChips(tree)).toHaveLength(1);
    }

    it('a 409 CONFLICT shows the duplicate-activity message, not admin.error.CONFLICT, and keeps the form', async () => {
      const tree = await saveAndFail(
        new ApiError({
          type: 'about:blank',
          title: 'x',
          status: 409,
          code: 'CONFLICT',
          errors: { 'body.activities[0].name': ['already exists'] },
        } as unknown as Problem),
      );
      expectNotice(tree, t('produce.error.title'), t(DUP_KEY));
      expect(t(DUP_KEY)).not.toBe(t('admin.error.CONFLICT'));
      expectFormKept(tree);
    });

    it('a bare 409 CONFLICT (no errors object) is enough', async () => {
      const tree = await saveAndFail(new ApiError({ type: 'about:blank', title: 'x', status: 409, code: 'CONFLICT' } as Problem));
      expectNotice(tree, t('produce.error.title'), t(DUP_KEY));
      expectFormKept(tree);
    });

    it('a 422 and a generic error keep their old mapped messages', async () => {
      const t422 = await saveAndFail(new ApiError({ type: 'about:blank', title: 'x', status: 422, code: 'VALIDATION_FAILED' } as Problem));
      expectNotice(t422, t('produce.error.title'), t('admin.error.VALIDATION_FAILED'));
      diaryMutation.mutate.mockReset(); // saveAndFail reads the first recorded call
      const tBoom = await saveAndFail(new Error('boom'));
      expectNotice(tBoom, t('produce.error.title'), t('admin.error.generic'));
    });

    it('the duplicate-activity key exists in en and ta', () => {
      setLocale('en');
      expect(hasKey(DUP_KEY)).toBe(true);
      expect(t(DUP_KEY)).toBe('An activity with this name already exists in this category. Remove or rename it and save again.');
      setLocale('ta');
      expect(t(DUP_KEY)).toBe('இந்த வகையில் இந்தப் பெயரில் ஒரு செயல்பாடு ஏற்கனவே உள்ளது. அதை நீக்கவும் அல்லது பெயரை மாற்றி மீண்டும் சேமிக்கவும்.');
      setLocale('en');
    });
  });

  it('saveEnabled={false} does not turn off the diary Save', async () => {
    const tree = await mountForm({ saveEnabled: false, canManageDiary: true });
    const [save] = byTestId(tree, 'farmrec.add.diary.save');
    expect(save!.props.disabled).toBe(false);
    expect(allText(tree)).not.toContain(t('wiringFarmers.records.saveUnavailable'));
  });

  it('without canManageDiary the Save shows as disabled and pressing it shows the permission alert and sends nothing', async () => {
    const tree = await mountForm({ canManageDiary: false });
    await fill(tree, 'Land prep', ['Ploughing']);
    const [save] = byTestId(tree, 'farmrec.add.diary.save');
    expect(save!.props.accessibilityState).toEqual({ disabled: true });
    await press(save);
    expectNotice(tree, t('produce.permissionDenied.title'), t('produce.permissionDenied.diaryActivities'));
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
  });

  it('canManageDiary defaults to false', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminAddFarmRecordScreen initialTab="Diary" onBack={() => undefined} />);
    });
    expect(byTestId(tree, 'farmrec.add.diary.save')[0]!.props.accessibilityState).toEqual({ disabled: true });
  });
});

describe('the other tabs keep their saveEnabled behaviour', () => {
  const SAVE_ID = { Plant: 'farmrec.add.plant.save', Crops: 'farmrec.add.crops.save', Assets: 'farmrec.add.assets.save' } as const;
  it.each(Object.keys(SAVE_ID) as Array<keyof typeof SAVE_ID>)('%s renders with Save disabled and the note, even with canManageDiary', async (tab) => {
    const tree = await mountForm({ farmerId: 'farmer-1', canManageDiary: true }, tab);
    expect(byTestId(tree, SAVE_ID[tab])[0]!.props.disabled).toBe(true);
    expect(allText(tree)).toContain(t('wiringFarmers.records.saveUnavailable'));
  });

  it('Livestock renders step 1', async () => {
    const tree = await mountForm({ farmerId: 'farmer-1', canManageDiary: true }, 'Livestock');
    expect(allText(tree)).toContain('Step 1: Basic Information');
  });
});

describe('ProduceControlFlow passes canManageDiary from can()', () => {
  async function openForm(perms: string[]): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProduceControlFlow can={makeCan(perms)} initialScreen="cropData" onBack={() => undefined} />);
    });
    await press(byTestId(tree, 'cropData.tab.diary_activity')[0]);
    await press(byTestId(tree, 'cropData.cta.addDiaryEntry')[0]);
    return tree;
  }

  it('with admin.diary_taxonomy.manage the form gets canManageDiary and saveEnabled={false}', async () => {
    const tree = await openForm(['admin.diary_taxonomy.manage', 'produce.calendar.view_consolidated']);
    const form = tree.root.findByType(AdminAddFarmRecordScreen);
    expect(form.props.canManageDiary).toBe(true);
    expect(form.props.saveEnabled).toBe(false);
  });

  it('the form gets canManageDiary=false when can() denies it', async () => {
    // The Diary CTA itself needs the permission, so open the form from the Plants tab of a crop-only admin.
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProduceControlFlow can={makeCan(['admin.crop_taxonomy.manage'])} initialScreen="cropData" onBack={() => undefined} />);
    });
    await press(byTestId(tree, 'cropData.tab.plants')[0]);
    await press(byTestId(tree, 'cropData.cta.plantCrop')[0]);
    expect(tree.root.findByType(AdminAddFarmRecordScreen).props.canManageDiary).toBe(false);
  });

  it('the same holds for an admin who also manages the master lists: + Plant a Crop still opens the form, canManageDiary from can()', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ProduceControlFlow can={makeCan(['admin.crop_taxonomy.manage', 'admin.catalog_options.manage'])} initialScreen="cropData" onBack={() => undefined} />,
      );
    });
    await press(byTestId(tree, 'cropData.tab.plants')[0]);
    expect(byTestId(tree, 'cropData.cta.addCatalogOption')).toHaveLength(1);
    await press(byTestId(tree, 'cropData.cta.plantCrop')[0]);
    expect(tree.root.findByType(AdminAddFarmRecordScreen).props.canManageDiary).toBe(false);
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/produce/ProduceControlFlow.tsx'), 'utf8');
    expect(src).toContain("canManageDiary={can('admin.diary_taxonomy.manage')}");
  });
});
