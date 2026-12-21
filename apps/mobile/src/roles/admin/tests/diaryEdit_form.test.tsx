/**
 * BR-45: Farm Data > Diary > Edit opens the Diary activity form in EDIT mode, prefilled from the category.
 *
 * Pins: prefill (category name, active activities, union of linked crops) and no tab strip; Save in edit mode
 * issues exactly the right PATCH / POST calls through the three edit hooks (category PATCH only when renamed,
 * activity PATCH only when its name or crops changed, POST for new rows, isActive=false for removed existing rows)
 * and never POST /admin/diary/activities; 409 and 422 show inline and keep the form; a retry skips the steps the
 * server already applied; permission and blank-row validation; the Edit button of the card opens this form via
 * ProduceControlFlow, and the old View popup is gone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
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
  useUpdateDiaryCategory: vi.fn(),
  useUpdateDiarySubActivity: vi.fn(),
  useCreateDiarySubActivity: vi.fn(),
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


import { AdminAddFarmRecordScreen } from '../screens/farmers/AdminAddFarmRecordScreen';
import { ProduceControlFlow } from '../screens/produce/ProduceControlFlow';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import type { DiaryCategoryWithSubsDto } from '../api/produce';
import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { en, hasKey, setLocale, t } from '../i18n';
import ta from '../i18n/ta.json';

const CROPS = [
  { id: 'crop-carrot', code: 'CRP-001', slug: 'carrot', name: 'Carrot', nameTa: null, categoryId: 'c1', isActive: true },
  { id: 'crop-beans', code: 'CRP-002', slug: 'beans', name: 'Beans', nameTa: null, categoryId: 'c1', isActive: true },
  { id: 'crop-potato', code: 'CRP-003', slug: 'potato', name: 'Potato', nameTa: null, categoryId: 'c1', isActive: true },
];

const LAND: DiaryCategoryWithSubsDto = {
  key: 'land_preparation',
  name: 'Land Preparation',
  nameTa: 'நில தயாரிப்பு',
  isActive: true,
  subActivities: [
    { key: 'land_preparation.ploughing', name: 'Ploughing', nameTa: 'உழவு', isActive: true, cropIds: ['crop-carrot'] },
    { key: 'land_preparation.bunding', name: 'Bunding', nameTa: null, isActive: true, cropIds: ['crop-carrot'] },
    { key: 'land_preparation.old', name: 'Old way', nameTa: null, isActive: false, cropIds: [] },
  ],
};

const editHooks = {
  category: { mutateAsync: vi.fn() },
  update: { mutateAsync: vi.fn() },
  create: { mutateAsync: vi.fn() },
};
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
const activityInputs = (tree: renderer.ReactTestRenderer) =>
  byPrefix(tree, 'farmrec.add.diary.activity.').filter((n) => (n.type as unknown) === 'TextInput');
const cropChips = (tree: renderer.ReactTestRenderer) => byPrefix(tree, 'farmrec.add.diary.cropChip.').map((n) => n.props.testID as string);
/** The shared dialog every Diary notice uses (never Alert.alert): the visible AdminConfirmDialog, if any. */
const openDialog = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(AdminConfirmDialog).find((d) => d.props.visible === true);
function expectNotice(tree: renderer.ReactTestRenderer, title: string, message: string): void {
  const d = openDialog(tree);
  expect(d, 'a dialog should be open').toBeDefined();
  expect([d!.props.title, d!.props.message]).toEqual([title, message]);
  expect(rn.alert).not.toHaveBeenCalled();
}
const save = (tree: renderer.ReactTestRenderer) => byTestId(tree, 'farmrec.add.diary.save')[0];
const inlineError = (tree: renderer.ReactTestRenderer) => byTestId(tree, 'farmrec.add.diary.editError')[0];

async function mountEdit(props: Partial<React.ComponentProps<typeof AdminAddFarmRecordScreen>> = {}): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <AdminAddFarmRecordScreen initialTab="Diary" saveEnabled={false} canManageDiary mode="edit" diaryEdit={LAND} onBack={() => undefined} {...props} />,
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

const apiError = (status: number, code: string) => new ApiError({ type: 'about:blank', title: 'x', status, code } as Problem);

beforeEach(() => {
  setLocale('en');
  rn.alert.mockReset();
  for (const h of [editHooks.category, editHooks.update, editHooks.create]) h.mutateAsync.mockReset().mockResolvedValue({});
  diaryMutation.mutate.mockReset();
  otherMutation.mutate.mockReset();
  hooks.useCropMasterList.mockReturnValue({ data: { items: CROPS }, isLoading: false, isError: false });
  hooks.useCreateDiaryActivities.mockReturnValue(diaryMutation);
  hooks.useUpdateDiaryCategory.mockReturnValue(editHooks.category);
  hooks.useUpdateDiarySubActivity.mockReturnValue(editHooks.update);
  hooks.useCreateDiarySubActivity.mockReturnValue(editHooks.create);
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [LAND] }, isLoading: false, isError: false, refetch: vi.fn() });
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

describe('BR-45: the Diary form in edit mode is prefilled from the category', () => {
  it('shows the English category name, one input per ACTIVE activity, and the union of their crops as chips', async () => {
    const tree = await mountEdit();
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('Land Preparation');
    expect(activityInputs(tree).map((n) => n.props.value)).toEqual(['Ploughing', 'Bunding']);
    expect(cropChips(tree)).toEqual(['farmrec.add.diary.cropChip.crop-carrot']);
  });

  it('is titled and labelled as an edit, hides the tab strip, and says crops apply to every activity', async () => {
    const tree = await mountEdit();
    const text = allText(tree);
    expect(text).toContain(t('produce.diaryForm.headingEdit'));
    expect(text).toContain(t('produce.diaryForm.saveEdit'));
    expect(text).toContain(t('produce.diaryForm.editCropsHelper'));
    expect(text).not.toContain(t('produce.diaryForm.save'));
    for (const tab of ['Plant', 'Crops', 'Livestock']) expect(text).not.toContain(tab);
    expect(text).not.toContain('Old way');
  });

  it('every activity row, including the first, can be removed; the last remaining row cannot', async () => {
    const tree = await mountEdit();
    expect(byPrefix(tree, 'farmrec.add.diary.removeActivity.')).toHaveLength(2);
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    expect(activityInputs(tree).map((n) => n.props.value)).toEqual(['Bunding']);
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    expect(activityInputs(tree).map((n) => n.props.value)).toEqual(['Bunding']);
  });

  it('the add form is unchanged: no diaryEdit means the add heading and button', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminAddFarmRecordScreen initialTab="Diary" canManageDiary mode="add" onBack={() => undefined} />);
    });
    expect(allText(tree)).toContain(t('produce.diaryForm.save'));
    expect(allText(tree)).not.toContain(t('produce.diaryForm.saveEdit'));
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('');
  });
});

describe('BR-45: Save in edit mode sends exactly the right calls', () => {
  it('an untouched form sends nothing, then shows the updated alert and OK goes back', async () => {
    const onBack = vi.fn();
    const tree = await mountEdit({ onBack });
    await press(save(tree));
    expect(editHooks.category.mutateAsync).not.toHaveBeenCalled();
    expect(editHooks.update.mutateAsync).not.toHaveBeenCalled();
    expect(editHooks.create.mutateAsync).not.toHaveBeenCalled();
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
    expectNotice(tree, t('produce.diaryForm.savedEditTitle'), t('produce.diaryForm.savedEditBody', { category: 'Land Preparation' }));
    expect(openDialog(tree)!.props.variant).toBe('success');
    await act(async () => openDialog(tree)!.props.onConfirm());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('rename + rename one activity + remove one + add one + change crops: one call each, in order, no add-form POST', async () => {
    const tree = await mountEdit();
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], ' Soil Preparation ');
    await type(activityInputs(tree)[0], 'Deep ploughing');
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.1')[0]); // retire Bunding
    await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
    await type(activityInputs(tree)[1], ' Mulching ');
    await pickCrop(tree, 'Beans');
    await press(save(tree));
    // Removing an existing activity retires it, so Save asks first; nothing is sent before the confirm.
    expectNotice(tree, t('produce.diaryForm.retireActivitiesTitle'), t('produce.diaryForm.retireActivitiesBody', { count: 1 }));
    expect(editHooks.update.mutateAsync).not.toHaveBeenCalled();
    await act(async () => openDialog(tree)!.props.onConfirm());

    expect(editHooks.category.mutateAsync.mock.calls).toEqual([[{ key: 'land_preparation', body: { name: 'Soil Preparation' } }]]);
    expect(editHooks.update.mutateAsync.mock.calls).toEqual([
      [{ key: 'land_preparation.ploughing', body: { name: 'Deep ploughing', cropIds: ['crop-carrot', 'crop-beans'] } }],
      [{ key: 'land_preparation.bunding', body: { isActive: false } }],
    ]);
    expect(editHooks.create.mutateAsync.mock.calls).toEqual([
      [{ categoryKey: 'land_preparation', body: { key: 'land_preparation.mulching', name: 'Mulching', sortOrder: 3, cropIds: ['crop-carrot', 'crop-beans'] } }],
    ]);
    expect(diaryMutation.mutate).not.toHaveBeenCalled();
    expect(openDialog(tree)?.props.title).toBe(t('produce.diaryForm.savedEditTitle'));
  });

  it('clearing every linked crop PATCHes cropIds [] (every crop) on the activities that had crops', async () => {
    const tree = await mountEdit();
    await press(byTestId(tree, 'farmrec.add.diary.cropChip.crop-carrot')[0]);
    await press(save(tree));
    expect(editHooks.update.mutateAsync.mock.calls).toEqual([
      [{ key: 'land_preparation.ploughing', body: { cropIds: [] } }],
      [{ key: 'land_preparation.bunding', body: { cropIds: [] } }],
    ]);
    expect(editHooks.category.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('BR-45: re-adding a retired activity from the Edit form', () => {
  it('typing the name of a retired activity and saving PATCHes isActive=true on it: no POST, saved notice shown', async () => {
    const tree = await mountEdit();
    await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
    await type(activityInputs(tree)[2], '  old WAY ');
    await press(save(tree));
    expect(editHooks.create.mutateAsync).not.toHaveBeenCalled();
    expect(editHooks.update.mutateAsync.mock.calls).toEqual([[{ key: 'land_preparation.old', body: { isActive: true } }]]);
    expect(openDialog(tree)?.props.title).toBe(t('produce.diaryForm.savedEditTitle'));
  });

  it('the same name as an ACTIVE activity is refused before any call, with the existing "entered more than once" notice', async () => {
    const tree = await mountEdit();
    await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
    await type(activityInputs(tree)[2], 'bunding');
    await press(save(tree));
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.duplicateActivity', { name: 'bunding' }));
    for (const h of [editHooks.category, editHooks.update, editHooks.create]) expect(h.mutateAsync).not.toHaveBeenCalled();
  });

  it('a different name that collides with an ACTIVE activity key still POSTs; the 409 shows the existing duplicate message inline and keeps the form', async () => {
    editHooks.create.mutateAsync.mockRejectedValueOnce(apiError(409, 'CONFLICT'));
    const tree = await mountEdit();
    await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
    await type(activityInputs(tree)[2], 'Bunding!');
    await press(save(tree));
    expect(editHooks.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(editHooks.update.mutateAsync).not.toHaveBeenCalled();
    expect(textOf(inlineError(tree)!)).toEqual([t('produce.diaryForm.duplicateActivityServer')]);
    expect(activityInputs(tree).map((n) => n.props.value)).toEqual(['Ploughing', 'Bunding', 'Bunding!']);
  });
});

describe('BR-45: the re-add hint under the activity inputs', () => {
  it('shows only when the category has a retired activity to bring back', async () => {
    const tree = await mountEdit();
    expect(allText(tree)).toContain(t('produce.diaryForm.reAddHint'));
    const noneRetired = { ...LAND, subActivities: LAND.subActivities!.filter((s) => s.isActive === true) };
    const tree2 = await mountEdit({ diaryEdit: noneRetired });
    expect(allText(tree2)).not.toContain(t('produce.diaryForm.reAddHint'));
  });
});

describe('BR-45: confirmations use the shared AdminConfirmDialog, never Alert.alert', () => {
  it('retiring on Save: Cancel sends nothing and keeps the form; the dialog is destructive and names the count', async () => {
    const tree = await mountEdit();
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    // The last row cannot be removed, so one activity is retired here.
    await press(save(tree));
    const d = openDialog(tree)!;
    expect(d.props.destructive).toBe(true);
    expect(d.props.confirmLabel).toBe(t('produce.action.retire'));
    expect(d.props.cancelLabel).toBe(t('produce.cancel'));
    await act(async () => d.props.onCancel());
    expect(openDialog(tree)).toBeUndefined();
    for (const h of [editHooks.category, editHooks.update, editHooks.create]) expect(h.mutateAsync).not.toHaveBeenCalled();
    expect(activityInputs(tree)).toHaveLength(1);
  });

  it('retiring two activities uses the plural wording', async () => {
    const many: DiaryCategoryWithSubsDto = {
      ...LAND,
      subActivities: [...LAND.subActivities!, { key: 'land_preparation.third', name: 'Third', isActive: true, cropIds: ['crop-carrot'] }],
    };
    const tree = await mountEdit({ diaryEdit: many });
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    await press(byTestId(tree, 'farmrec.add.diary.removeActivity.0')[0]);
    await press(save(tree));
    expectNotice(tree, t('produce.diaryForm.retireActivitiesTitle'), t('produce.diaryForm.retireActivitiesBodyMany', { count: 2 }));
  });

  it('Back with unsaved edits asks to discard; Keep editing stays, Discard goes back', async () => {
    const onBack = vi.fn();
    const tree = await mountEdit({ onBack });
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], 'Soil');
    await press(byTestId(tree, 'farmrec.back')[0]);
    expectNotice(tree, t('produce.diaryForm.discardTitle'), t('produce.diaryForm.discardBody'));
    const d = openDialog(tree)!;
    expect(d.props.confirmLabel).toBe(t('produce.diaryForm.discardConfirm'));
    expect(d.props.cancelLabel).toBe(t('produce.diaryForm.keepEditing'));
    await act(async () => d.props.onCancel());
    expect(onBack).not.toHaveBeenCalled();
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('Soil');
    await press(byTestId(tree, 'farmrec.back')[0]);
    await act(async () => openDialog(tree)!.props.onConfirm());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('Back with nothing changed goes straight back with no dialog', async () => {
    const onBack = vi.fn();
    const tree = await mountEdit({ onBack });
    await press(byTestId(tree, 'farmrec.back')[0]);
    expect(openDialog(tree)).toBeUndefined();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the new strings exist in English and Tamil', () => {
    const taAll = ta as Record<string, string>;
    for (const k of [
      'produce.diary.retireTitle',
      'produce.diary.retireBody',
      'produce.diaryForm.retireActivitiesTitle',
      'produce.diaryForm.retireActivitiesBody',
      'produce.diaryForm.retireActivitiesBodyMany',
      'produce.diaryForm.discardTitle',
      'produce.diaryForm.discardBody',
      'produce.diaryForm.discardConfirm',
      'produce.diaryForm.keepEditing',
    ]) {
      expect(hasKey(k), k).toBe(true);
      expect(taAll[k], k).toBeTruthy();
    }
  });
});

describe('BR-45: edit-mode errors show inline and keep the form open', () => {
  it('a 409 shows the duplicate-name message inline (no alert) and keeps every field', async () => {
    editHooks.update.mutateAsync.mockRejectedValueOnce(apiError(409, 'CONFLICT'));
    const onBack = vi.fn();
    const tree = await mountEdit({ onBack });
    await type(activityInputs(tree)[0], 'Deep ploughing');
    await type(activityInputs(tree)[1], 'Bunding 2');
    await press(save(tree));
    expect(textOf(inlineError(tree)!)).toEqual([t('produce.diaryForm.duplicateActivityServer')]);
    expect(rn.alert).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    expect(activityInputs(tree).map((n) => n.props.value)).toEqual(['Deep ploughing', 'Bunding 2']);
  });

  it('a 422 shows the generic validation message inline', async () => {
    editHooks.category.mutateAsync.mockRejectedValueOnce(apiError(422, 'VALIDATION_FAILED'));
    const tree = await mountEdit();
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], 'Soil');
    await press(save(tree));
    expect(textOf(inlineError(tree)!)).toEqual([t('admin.error.VALIDATION_FAILED')]);
    expect(rn.alert).not.toHaveBeenCalled();
    expect(byTestId(tree, 'farmrec.add.diary.category')[0]!.props.value).toBe('Soil');
  });

  it('any other failure uses the mapped admin message', async () => {
    editHooks.category.mutateAsync.mockRejectedValueOnce(new Error('boom'));
    const tree = await mountEdit();
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], 'Soil');
    await press(save(tree));
    expect(textOf(inlineError(tree)!)).toEqual([t('admin.error.generic')]);
  });

  it('stops at the first failure, and a retry skips the steps the server already applied', async () => {
    editHooks.update.mutateAsync.mockRejectedValueOnce(apiError(409, 'CONFLICT'));
    const tree = await mountEdit();
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], 'Soil');
    await type(activityInputs(tree)[0], 'Deep ploughing');
    await press(byTestId(tree, 'farmrec.add.diary.addActivity')[0]);
    await type(activityInputs(tree)[2], 'Mulching');
    await press(save(tree));
    // category went through, the activity PATCH failed, the POST never ran.
    expect(editHooks.category.mutateAsync).toHaveBeenCalledTimes(1);
    expect(editHooks.update.mutateAsync).toHaveBeenCalledTimes(1);
    expect(editHooks.create.mutateAsync).not.toHaveBeenCalled();

    await type(activityInputs(tree)[0], 'Deep ploughing 2');
    await press(save(tree));
    // The category step is not repeated; the changed activity step is; then the POST.
    expect(editHooks.category.mutateAsync).toHaveBeenCalledTimes(1);
    expect(editHooks.update.mutateAsync).toHaveBeenCalledTimes(2);
    expect(editHooks.create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(inlineError(tree)).toBeUndefined();
    expect(openDialog(tree)?.props.title).toBe(t('produce.diaryForm.savedEditTitle'));
  });
});

describe('BR-45: edit-mode validation and permission', () => {
  it('an empty category name stops Save', async () => {
    const tree = await mountEdit();
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], '  ');
    await press(save(tree));
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.categoryRequired'));
    expect(editHooks.category.mutateAsync).not.toHaveBeenCalled();
  });

  it('an existing activity cleared to blank stops Save (it would silently retire it)', async () => {
    const tree = await mountEdit();
    await type(activityInputs(tree)[0], '   ');
    await press(save(tree));
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.activityNameRequired'));
    expect(editHooks.update.mutateAsync).not.toHaveBeenCalled();
  });

  it('a name entered twice (any case) stops Save', async () => {
    const tree = await mountEdit();
    await type(activityInputs(tree)[1], ' ploughing ');
    await press(save(tree));
    expectNotice(tree, t('produce.required.title'), t('produce.diaryForm.duplicateActivity', { name: 'ploughing' }));
    expect(editHooks.update.mutateAsync).not.toHaveBeenCalled();
  });

  it('without canManageDiary Save shows the permission alert and sends nothing', async () => {
    const tree = await mountEdit({ canManageDiary: false });
    await type(byTestId(tree, 'farmrec.add.diary.category')[0], 'Soil');
    expect(save(tree)!.props.accessibilityState).toEqual({ disabled: true });
    await press(save(tree));
    expectNotice(tree, t('produce.permissionDenied.title'), t('produce.permissionDenied.diaryActivities'));
    expect(editHooks.category.mutateAsync).not.toHaveBeenCalled();
  });
});

describe('BR-45: strings', () => {
  const KEYS = [
    'produce.diaryForm.headingEdit',
    'produce.diaryForm.saveEdit',
    'produce.diaryForm.savedEditTitle',
    'produce.diaryForm.savedEditBody',
    'produce.diaryForm.activityNameRequired',
    'produce.diaryForm.editCropsHelper',
  ];
  it('every new key exists in English and Tamil with the same placeholders', () => {
    const taAll = ta as Record<string, string>;
    const enAll = en as unknown as Record<string, string>;
    const params = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const k of KEYS) {
      expect(hasKey(k), k).toBe(true);
      expect(taAll[k], k).toBeTruthy();
      expect(params(taAll[k]!), k).toEqual(params(enAll[k]!));
    }
  });

  it('the Activity Details popup strings are gone', () => {
    for (const k of ['produce.diary.detailTitle', 'produce.diary.name', 'produce.diary.code', 'produce.diary.subActivities']) {
      expect((en as unknown as Record<string, string>)[k], k).toBeUndefined();
      expect((ta as Record<string, string>)[k], k).toBeUndefined();
    }
  });
});

describe('BR-45: the card Edit button opens this form through ProduceControlFlow', () => {
  it('Edit on a card opens the Diary form in edit mode with that category; View is gone', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ProduceControlFlow can={makeCan(['admin.diary_taxonomy.manage', 'admin.crop_taxonomy.manage'])} initialScreen="cropData" onBack={() => undefined} />,
      );
    });
    await press(byTestId(tree, 'cropData.tab.diary_activity')[0]);
    expect(byTestId(tree, 'diaryActivity.view.land_preparation')).toHaveLength(0);
    await press(byTestId(tree, 'diaryActivity.edit.land_preparation')[0]);
    const form = tree.root.findByType(AdminAddFarmRecordScreen);
    expect(form.props.mode).toBe('edit');
    expect(form.props.diaryEdit).toBe(LAND);
    expect(form.props.canManageDiary).toBe(true);
    expect(rn.alert).not.toHaveBeenCalled();
  });

  it('+ Add Diary Entry afterwards still opens the add form (no stale category)', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProduceControlFlow can={makeCan(['admin.diary_taxonomy.manage'])} initialScreen="cropData" onBack={() => undefined} />);
    });
    await press(byTestId(tree, 'cropData.tab.diary_activity')[0]);
    await press(byTestId(tree, 'diaryActivity.edit.land_preparation')[0]);
    // Back to Farm Data (the screen registers its back handler with useFlowBack; call the form's own onBack).
    await act(async () => {
      (tree.root.findByType(AdminAddFarmRecordScreen).props.onBack as () => void)();
    });
    await press(byTestId(tree, 'cropData.tab.diary_activity')[0]);
    await press(byTestId(tree, 'cropData.cta.addDiaryEntry')[0]);
    const form = tree.root.findByType(AdminAddFarmRecordScreen);
    expect(form.props.mode).toBe('add');
    expect(form.props.diaryEdit).toBeUndefined();
  });
});
