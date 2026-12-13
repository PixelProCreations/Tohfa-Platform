/**
 * New Diary Entry has two kinds of entry (owner decision, Dec 2026):
 *
 *  - CROP: exactly the flow as before — a field, a GROWING crop on it, the
 *    crop-duration card, the date card; Step 2 offers the crop categories,
 *    narrowed to the crop (BR-258); Step 3 posts plotId + farmCropId.
 *  - FARM: livestock and farm-maintenance work that has no crop. No crop
 *    picker, no crop-duration card; the field is optional ("whole farm");
 *    Step 2 offers only the FARM categories with no crop filtering; Step 3
 *    never posts farmCropId and posts plotId only when a field was picked.
 *    The server derives the entry's kind from its category.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  DatePicker: 'DatePicker',
  EmptyState: 'EmptyState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  SkeletonScreen: 'SkeletonScreen',
}));

vi.mock('../native/documentPicker', () => ({ default: { pickSingle: vi.fn(), isCancel: vi.fn(), types: {} } }));
vi.mock('react-native-image-picker', () => ({ launchCamera: vi.fn() }));
vi.mock('../api/registration', () => ({ signUpload: vi.fn() }));
vi.mock('../api/uploader', () => ({ uploadWithResume: vi.fn() }));

const cropsApi = vi.hoisted(() => ({
  getFarmCrop: vi.fn(),
  listAllActiveFarmCrops: vi.fn(),
}));
vi.mock('../api/crops', () => cropsApi);

const diaryApi = vi.hoisted(() => ({
  listDiaryPlots: vi.fn(),
  listActiveCrops: vi.fn(),
  getDiaryTaxonomy: vi.fn(),
  createDiaryEntry: vi.fn(),
  attachDiaryPhoto: vi.fn(),
  listDiaryEntries: vi.fn(),
  getDiaryCalendar: vi.fn(),
}));
vi.mock('../api/farmDiary', () => diaryApi);

import { NewFarmDiaryEntryScreen } from '../screens/farm/diary/NewFarmDiaryEntryScreen';
import { NewFarmDiaryEntryStep2Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep2Screen';
import { NewFarmDiaryEntryStep3Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep3Screen';
import { DIARY_ENTRY_FLOW } from '../utils/navigationSession';
import { renderDiaryRoute } from '../routes/diaryRoutes';
import type { FarmerRouteContext } from '../routes/types';
import type { DiaryCategory, DiarySubActivity, DiaryTaxonomy } from '../api/farmDiary';
import { setLocale, t } from '../../../i18n/farmer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const PLOTS = [
  { id: 'plot-north', name: 'North terrace', areaAcres: 1 },
  { id: 'plot-south', name: 'South slope', areaAcres: 2 },
];
const FC_CARROT = 'fc-carrot';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function allTexts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === label,
  );

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && n.props.testID === id);

async function tap(node: ReactTestInstance | undefined): Promise<void> {
  expect(node).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}

const kindOption = (tree: renderer.ReactTestRenderer, kind: 'CROP' | 'FARM') =>
  byTestId(tree, `diary-step1-kind-${kind}`)[0];

const nextStep1 = (tree: renderer.ReactTestRenderer) =>
  byLabel(tree, t('farmer.farmDiary.newEntry.step1.proceedLabel'))[0]!;

const fieldDropdown = (tree: renderer.ReactTestRenderer) =>
  byLabel(tree, t('farmer.farmDiary.common.selectFieldModalTitle'))[0];

const cropDropdown = (tree: renderer.ReactTestRenderer) =>
  byLabel(tree, t('farmer.farmDiary.newEntry.step1.selectCropLabel')).filter(
    (n) => n.props.disabled !== undefined,
  )[0];

/** Option rows inside the field-picker modal. */
function fieldModalOption(tree: renderer.ReactTestRenderer, text: string): ReactTestInstance | undefined {
  const modal = tree.root.findAll(
    (n) => (n.type as unknown) === 'Modal' && n.props.visible === true,
  )[0];
  if (!modal) return undefined;
  return modal
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .find((n) => textOf(n) === text);
}

async function pressNext(tree: renderer.ReactTestRenderer): Promise<void> {
  await tap(nextStep1(tree));
}

function sub(key: string, name: string, cropIds?: string[]): DiarySubActivity {
  const base = { key, categoryKey: key.split('.')[0] ?? key, name, nameTa: null, sortOrder: 1, isActive: true };
  return cropIds === undefined ? base : { ...base, cropIds };
}

function category(
  key: string,
  name: string,
  sortOrder: number,
  subActivities: DiarySubActivity[],
  appliesTo?: 'CROP' | 'FARM',
): DiaryCategory {
  const base = { key, name, nameTa: null, iconKey: null, sortOrder, isActive: true, subActivities };
  return appliesTo === undefined ? base : { ...base, appliesTo };
}

/**
 * Two CROP categories (one tagged, one from an older server with no tag, which
 * counts as CROP) and the two FARM ones. The livestock activity is linked to a
 * crop on purpose: farm entries must not be crop-filtered.
 */
const TAXONOMY: DiaryTaxonomy = {
  categories: [
    category('water_mgmt', 'Water Management', 1, [sub('water_mgmt.irrigation', 'Irrigation', [])], 'CROP'),
    category('pest_mgmt', 'Pest Management', 2, [sub('pest_mgmt.scouting', 'Pest scouting')]),
    category(
      'farm_maintenance',
      'Maintenance',
      11,
      [sub('farm_maintenance.fencing_boundary_work', 'Fencing/boundary work')],
      'FARM',
    ),
    category(
      'livestock',
      'Livestock',
      12,
      [sub('livestock.feeding', 'Feeding', ['cm-somecrop'])],
      'FARM',
    ),
  ],
};
const CATEGORY_NAMES = TAXONOMY.categories.map((c) => c.name);

function tiles(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        CATEGORY_NAMES.includes(n.props.accessibilityLabel as string),
    )
    .map((n) => n.props.accessibilityLabel as string);
}

beforeEach(() => {
  setLocale('en');
  for (const fn of [...Object.values(cropsApi), ...Object.values(diaryApi)]) fn.mockReset();
  diaryApi.listDiaryPlots.mockResolvedValue(PLOTS);
  diaryApi.listActiveCrops.mockResolvedValue([{ id: FC_CARROT, cropName: 'Carrot', plantedOn: '2026-10-01' }]);
  diaryApi.getDiaryTaxonomy.mockResolvedValue(TAXONOMY);
  cropsApi.getFarmCrop.mockImplementation(async (id: string) => ({ id, cropMasterId: 'cm-carrot', cropName: 'Carrot' }));
});

// ─────────────────────────────────────────────────────────────────────────
// Step 1
// ─────────────────────────────────────────────────────────────────────────

describe('Step 1: "This entry is for" Crop | Farm', () => {
  it('shows the two-option control at the top, Crop selected by default', async () => {
    const tree = await render(<NewFarmDiaryEntryScreen />);
    const crop = kindOption(tree, 'CROP');
    const farm = kindOption(tree, 'FARM');
    expect(crop).toBeDefined();
    expect(farm).toBeDefined();
    expect(crop!.props.accessibilityState).toEqual({ checked: true });
    expect(farm!.props.accessibilityState).toEqual({ checked: false });
    expect(textOf(crop!)).toBe(t('farmer.farmDiary.newEntry.step1.entryKindCrop'));
    expect(textOf(farm!)).toBe(t('farmer.farmDiary.newEntry.step1.entryKindFarm'));
    expect(allTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step1.entryKindLabel'));
  });

  it('Crop (default) is the screen as before: field, crop, CROP DURATION, DATE; emits a CROP entry', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    const texts = allTexts(tree);
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.introInstruction'));
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.cropDurationLabel'));
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.dateCardLabel'));
    expect(texts).toContain('North terrace');
    expect(texts).toContain(` ${t('farmer.farmDiary.newEntry.step1.cropLabel')} `);
    expect(cropDropdown(tree)).toBeDefined();
    expect(nextStep1(tree).props.disabled).toBe(false);

    await pressNext(tree);
    expect(onNext).toHaveBeenCalledTimes(1);
    const data = onNext.mock.calls[0]![0] as Record<string, unknown>;
    expect(data).toMatchObject({
      appliesTo: 'CROP',
      plotId: 'plot-north',
      plotName: 'North terrace',
      farmCropId: FC_CARROT,
      activeFarmCropId: FC_CARROT,
      cropName: 'Carrot',
    });
    expect(typeof data['activityOn']).toBe('string');
    expect(typeof data['activityTime']).toBe('string');
    expect(typeof data['date']).toBe('string');
  });

  it('Crop mode still blocks Next when the field has no active crop', async () => {
    diaryApi.listActiveCrops.mockResolvedValue([]);
    const tree = await render(<NewFarmDiaryEntryScreen />);
    expect(allTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step1.noActiveCropWarning'));
    expect(nextStep1(tree).props.disabled).toBe(true);
  });

  it('Farm hides the crop picker and the CROP DURATION card, keeps the DATE card', async () => {
    const tree = await render(<NewFarmDiaryEntryScreen />);
    await tap(kindOption(tree, 'FARM'));

    expect(kindOption(tree, 'FARM')!.props.accessibilityState).toEqual({ checked: true });
    expect(kindOption(tree, 'CROP')!.props.accessibilityState).toEqual({ checked: false });
    expect(cropDropdown(tree)).toBeUndefined();
    const texts = allTexts(tree);
    expect(texts).not.toContain(t('farmer.farmDiary.newEntry.step1.cropDurationLabel'));
    // The crop field's label row renders as " Crop " (the "Crop" option of the kind control stays).
    expect(texts).not.toContain(` ${t('farmer.farmDiary.newEntry.step1.cropLabel')} `);
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.dateCardLabel'));
    expect(byTestId(tree, 'diary-step1-date-select')).toHaveLength(1);
  });

  it('Farm: the field is optional and starts as whole farm; Next is enabled; emits FARM with nulls', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));

    expect(textOf(fieldDropdown(tree)!)).toContain(t('farmer.farmDiary.newEntry.step1.wholeFarmPlaceholder'));
    expect(nextStep1(tree).props.disabled).toBe(false);

    await pressNext(tree);
    const data = onNext.mock.calls[0]![0] as Record<string, unknown>;
    expect(data).toMatchObject({
      appliesTo: 'FARM',
      plotId: null,
      plotName: null,
      farmCropId: null,
      activeFarmCropId: null,
      cropName: null,
    });
    expect(typeof data['activityOn']).toBe('string');
    expect(typeof data['activityTime']).toBe('string');
    expect(typeof data['date']).toBe('string');
  });

  it('Farm: a picked field is sent, and can be cleared back to whole farm', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));

    await tap(fieldDropdown(tree));
    await tap(fieldModalOption(tree, 'South slope'));
    expect(textOf(fieldDropdown(tree)!)).toContain('South slope');
    await pressNext(tree);
    expect(onNext.mock.calls[0]![0]).toMatchObject({
      appliesTo: 'FARM',
      plotId: 'plot-south',
      plotName: 'South slope',
      farmCropId: null,
      cropName: null,
    });

    // Back to whole farm through the picker's own "Whole farm" row.
    await tap(fieldDropdown(tree));
    await tap(fieldModalOption(tree, t('farmer.farmDiary.wholeFarm')));
    expect(textOf(fieldDropdown(tree)!)).toContain(t('farmer.farmDiary.newEntry.step1.wholeFarmPlaceholder'));
    await pressNext(tree);
    expect(onNext.mock.calls[1]![0]).toMatchObject({ appliesTo: 'FARM', plotId: null, plotName: null });
  });

  it('Farm: no active crop does not block or warn', async () => {
    diaryApi.listActiveCrops.mockResolvedValue([]);
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));
    await tap(fieldDropdown(tree));
    await tap(fieldModalOption(tree, 'North terrace'));

    expect(allTexts(tree)).not.toContain(t('farmer.farmDiary.newEntry.step1.noActiveCropWarning'));
    expect(nextStep1(tree).props.disabled).toBe(false);
    await pressNext(tree);
    expect(onNext.mock.calls[0]![0]).toMatchObject({ appliesTo: 'FARM', plotId: 'plot-north' });
  });

  it('Farm: a farmer with no fields can still log a whole-farm entry', async () => {
    diaryApi.listDiaryPlots.mockResolvedValue([]);
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));

    const warnings = tree.root
      .findAll((n) => (n.type as unknown) === 'EmptyState')
      .map((n) => n.props.title as string);
    expect(warnings).not.toContain(t('farmer.farmDiary.newEntry.step1.noFieldsWarning'));
    expect(nextStep1(tree).props.disabled).toBe(false);
    await pressNext(tree);
    expect(onNext.mock.calls[0]![0]).toMatchObject({ appliesTo: 'FARM', plotId: null });
  });

  it('Farm: the date stays editable and never goes past today (BR-268)', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));

    const picker = tree.root.find((n) => (n.type as unknown) === 'DatePicker');
    const earlier = new Date();
    earlier.setDate(earlier.getDate() - 3);
    await act(async () => {
      (picker.props.onSelect as (d: Date) => void)(earlier);
    });
    await pressNext(tree);
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-${pad(earlier.getDate())}`;
    expect((onNext.mock.calls[0]![0] as Record<string, unknown>)['activityOn']).toBe(iso);

    const future = new Date();
    future.setDate(future.getDate() + 5);
    await act(async () => {
      (tree.root.find((n) => (n.type as unknown) === 'DatePicker').props.onSelect as (d: Date) => void)(future);
    });
    await pressNext(tree);
    const today = new Date();
    const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    expect((onNext.mock.calls[1]![0] as Record<string, unknown>)['activityOn']).toBe(todayIso);
  });

  it('switching Farm -> Crop gives back the crop entry exactly as before; Crop -> Farm resets the field to whole farm', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);
    await tap(kindOption(tree, 'FARM'));
    await tap(fieldDropdown(tree));
    await tap(fieldModalOption(tree, 'South slope'));

    await tap(kindOption(tree, 'CROP'));
    expect(cropDropdown(tree)).toBeDefined();
    expect(allTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step1.cropDurationLabel'));
    await pressNext(tree);
    expect(onNext.mock.calls[0]![0]).toMatchObject({
      appliesTo: 'CROP',
      plotId: 'plot-north',
      farmCropId: FC_CARROT,
      cropName: 'Carrot',
    });

    await tap(kindOption(tree, 'FARM'));
    expect(textOf(fieldDropdown(tree)!)).toContain(t('farmer.farmDiary.newEntry.step1.wholeFarmPlaceholder'));
    await pressNext(tree);
    expect(onNext.mock.calls[1]![0]).toMatchObject({ appliesTo: 'FARM', plotId: null, farmCropId: null });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Step 2
// ─────────────────────────────────────────────────────────────────────────

describe('Step 2 offers only the categories for the entry kind', () => {
  it('CROP entry (default): only crop categories (untagged = CROP), crop lookup as before', async () => {
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} />);
    expect(tiles(tree)).toEqual(['Water Management', 'Pest Management']);
    expect(cropsApi.getFarmCrop).toHaveBeenCalledWith(FC_CARROT, expect.anything());
  });

  it('FARM entry: only Maintenance and Livestock, no crop lookup, no crop filtering', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryStep2Screen appliesTo="FARM" onNext={onNext} />);
    expect(tiles(tree)).toEqual(['Maintenance', 'Livestock']);
    expect(cropsApi.getFarmCrop).not.toHaveBeenCalled();

    // The crop-linked livestock activity is still offered: farm work has no crop.
    await tap(byLabel(tree, 'Livestock')[0]);
    const radios = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityRole === 'radio',
    );
    expect(radios.map((n) => textOf(n))).toEqual(['Feeding']);

    await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step2.proceedLabel'))[0]);
    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ categoryKey: 'livestock', subActivityKey: 'livestock.feeding' }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Step 3
// ─────────────────────────────────────────────────────────────────────────

async function fillMinutesAndSave(tree: renderer.ReactTestRenderer): Promise<void> {
  const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
  await act(async () => {
    (minutesInput.props.onChangeText as (v: string) => void)('30');
  });
  await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]);
}

function bannerTexts(tree: renderer.ReactTestRenderer): string[] {
  return allTexts(tree).filter((s) => s.includes(' · ') || s === 'Fencing/boundary work');
}

describe('Step 3: the create body and banner for each entry kind', () => {
  beforeEach(() => {
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-1' });
  });

  it('FARM, whole farm: no farmCropId, no plotId; banner "<Activity> · Whole farm"', async () => {
    const onSave = vi.fn();
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
        entryCategory="Maintenance"
        entrySubActivity="Fencing/boundary work"
        activityOn="2026-12-08"
        activityTime="09:15"
        onSave={onSave}
      />,
    );

    expect(bannerTexts(tree)).toContain(`Fencing/boundary work · ${t('farmer.farmDiary.wholeFarm')}`);
    expect(allTexts(tree).join('|')).not.toMatch(/null|undefined/);
    expect(allTexts(tree)).not.toContain(
      t('farmer.farmDiary.newEntry.step3.missingIdsBanner', {
        missing: t('farmer.farmDiary.newEntry.step3.missingField'),
      }),
    );

    await fillMinutesAndSave(tree);
    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as Record<string, unknown>;
    expect(body).not.toHaveProperty('farmCropId');
    expect(body).not.toHaveProperty('plotId');
    expect(body).toMatchObject({
      categoryKey: 'farm_maintenance',
      subActivityKey: 'farm_maintenance.fencing_boundary_work',
      minutes: 30,
      activityOn: '2026-12-08',
      activityTime: '09:15',
    });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('FARM on a field: plotId sent, no farmCropId; banner "<Activity> · <field>"', async () => {
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        plotId="plot-south"
        fieldZone="South slope"
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
        entryCategory="Maintenance"
        entrySubActivity="Fencing/boundary work"
        onSave={vi.fn()}
      />,
    );
    expect(bannerTexts(tree)).toContain('Fencing/boundary work · South slope');

    await fillMinutesAndSave(tree);
    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as Record<string, unknown>;
    expect(body['plotId']).toBe('plot-south');
    expect(body).not.toHaveProperty('farmCropId');
  });

  it('FARM ignores a crop the flow was opened from (no crop name in the banner)', async () => {
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        appliesTo="FARM"
        crop={{ name: 'Carrot' } as never}
        categoryKey="farm_maintenance"
        subActivityKey="farm_maintenance.fencing_boundary_work"
        entryCategory="Maintenance"
        entrySubActivity="Fencing/boundary work"
      />,
    );
    expect(allTexts(tree).join('|')).not.toContain('Carrot');
  });

  it('CROP body unchanged: plotId + farmCropId; banner "<Activity> · <crop>"', async () => {
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-north"
        farmCropId={FC_CARROT}
        categoryKey="water_mgmt"
        subActivityKey="water_mgmt.irrigation"
        entryCategory="Water Management"
        entrySubActivity="Irrigation"
        fieldZone="North terrace"
        cropName="Carrot"
        onSave={vi.fn()}
      />,
    );
    const texts = allTexts(tree);
    expect(texts).toContain('Irrigation · Carrot');
    expect(texts).toContain('Water Management · North terrace');

    const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
    await act(async () => {
      (minutesInput.props.onChangeText as (v: string) => void)('30');
    });
    await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]);
    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as Record<string, unknown>;
    expect(body['plotId']).toBe('plot-north');
    expect(body['farmCropId']).toBe(FC_CARROT);
  });

  it('CROP still refuses to save without a field', async () => {
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        farmCropId={FC_CARROT}
        categoryKey="water_mgmt"
        subActivityKey="water_mgmt.irrigation"
      />,
    );
    const [save] = byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'));
    expect(save!.props.disabled).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────

describe('the entry kind is carried Step 1 -> 2 -> 3 -> Saved', () => {
  const ctx = (
    navigate: ReturnType<typeof vi.fn>,
    screen: string,
    params: Record<string, unknown>,
    selectedCrop: unknown = null,
    extra: { exitFlow?: ReturnType<typeof vi.fn>; history?: { screen: string }[] } = {},
  ) =>
    ({
      screen,
      params,
      navigate,
      goBack: vi.fn(),
      exitFlow: extra.exitFlow ?? vi.fn(),
      history: extra.history ?? [],
      nav: {},
      selections: { selectedCrop },
    }) as unknown as FarmerRouteContext;

  it('a whole-farm FARM entry reaches Step 2 and Step 3 with no plot and no crop', () => {
    const navigate = vi.fn();
    const step1 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntry', {}));
    (step1!.props.onNext as (d: Record<string, unknown>) => void)({
      appliesTo: 'FARM',
      plotId: null,
      plotName: null,
      farmCropId: null,
      activeFarmCropId: null,
      cropName: null,
      activityOn: '2026-12-08',
      activityTime: '09:15',
      date: 'today',
    });
    const [screen2, params2] = navigate.mock.calls[0] as [string, Record<string, unknown>];
    expect(screen2).toBe('NewFarmDiaryEntryStep2');
    expect(params2['appliesTo']).toBe('FARM');

    const step2 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntryStep2', params2));
    expect(step2!.props.appliesTo).toBe('FARM');
    expect(step2!.props.farmCropId).toBeUndefined();
    (step2!.props.onNext as (d: Record<string, unknown>) => void)({
      categoryKey: 'livestock',
      categoryName: 'Livestock',
      categoryIconKey: 'paw',
      subActivityKey: 'livestock.feeding',
      subActivityName: 'Feeding',
    });
    const [, params3] = navigate.mock.calls[1] as [string, Record<string, unknown>];
    const step3 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntryStep3', params3));
    expect(step3!.props.appliesTo).toBe('FARM');
    expect(step3!.props.plotId).toBeUndefined();
    expect(step3!.props.farmCropId).toBeUndefined();
    expect(step3!.props.cropName).toBeUndefined();
    expect(step3!.props.activityOn).toBe('2026-12-08');
  });

  it('a CROP entry carries appliesTo CROP and its ids as before', () => {
    const navigate = vi.fn();
    const step1 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntry', {}));
    (step1!.props.onNext as (d: Record<string, unknown>) => void)({
      appliesTo: 'CROP',
      plotId: 'plot-north',
      plotName: 'North terrace',
      farmCropId: FC_CARROT,
      activeFarmCropId: FC_CARROT,
      cropName: 'Carrot',
      activityOn: '2026-12-08',
      activityTime: '09:15',
      date: 'today',
    });
    const [, params2] = navigate.mock.calls[0] as [string, Record<string, unknown>];
    const step2 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntryStep2', params2));
    expect(step2!.props.appliesTo).toBe('CROP');
    expect(step2!.props.farmCropId).toBe(FC_CARROT);
    const step3 = renderDiaryRoute(ctx(navigate, 'NewFarmDiaryEntryStep3', params2));
    expect(step3!.props.appliesTo).toBe('CROP');
    expect(step3!.props.plotId).toBe('plot-north');
    expect(step3!.props.farmCropId).toBe(FC_CARROT);
    expect(step3!.props.cropName).toBe('Carrot');
  });

  it('after saving, "back to entries" LEAVES the flow back to the diary list it started from (Back from the list must not return to "Entry Saved")', () => {
    const navigate = vi.fn();
    const exitFlow = vi.fn();
    const history = [
      { screen: 'FarmManagement' },
      { screen: 'FarmDiary' },
      { screen: 'NewFarmDiaryEntry' },
      { screen: 'NewFarmDiaryEntryStep2' },
      { screen: 'NewFarmDiaryEntryStep3' },
    ];
    const saved = renderDiaryRoute(
      ctx(navigate, 'NewFarmDiaryEntrySaved', { appliesTo: 'CROP', failedAttachCount: 0 }, null, { exitFlow, history }),
    );
    (saved!.props.onBackToEntries as () => void)();
    expect(exitFlow).toHaveBeenCalledTimes(1);
    expect(exitFlow).toHaveBeenCalledWith(DIARY_ENTRY_FLOW);
    expect(navigate).not.toHaveBeenCalled();

    // A flow that started somewhere else (e.g. the home screen) still opens the diary list as before.
    const navigate2 = vi.fn();
    const exitFlow2 = vi.fn();
    const saved2 = renderDiaryRoute(
      ctx(navigate2, 'NewFarmDiaryEntrySaved', { appliesTo: 'CROP', failedAttachCount: 0 }, null, {
        exitFlow: exitFlow2,
        history: [{ screen: 'MainTabs' }, { screen: 'NewFarmDiaryEntry' }, { screen: 'NewFarmDiaryEntryStep3' }],
      }),
    );
    (saved2!.props.onBackToEntries as () => void)();
    expect(exitFlow2).not.toHaveBeenCalled();
    expect(navigate2).toHaveBeenCalledWith('FarmDiary');
  });

  it('after saving a FARM entry from a crop, "back to entries" goes to the farm diary (the crop list has no farm entries)', () => {
    const navigate = vi.fn();
    const saved = renderDiaryRoute(
      ctx(navigate, 'NewFarmDiaryEntrySaved', { appliesTo: 'FARM', failedAttachCount: 0 }, { name: 'Carrot' }),
    );
    (saved!.props.onBackToEntries as () => void)();
    expect(navigate).toHaveBeenCalledWith('FarmDiary');

    const navigate2 = vi.fn();
    const savedCrop = renderDiaryRoute(
      ctx(navigate2, 'NewFarmDiaryEntrySaved', { appliesTo: 'CROP', failedAttachCount: 0 }, { name: 'Carrot' }),
    );
    (savedCrop!.props.onBackToEntries as () => void)();
    expect(navigate2).toHaveBeenCalledWith('CropDiaryEntries');
  });
});

// ─────────────────────────────────────────────────────────────────────────
// i18n
// ─────────────────────────────────────────────────────────────────────────

describe('i18n: every new entry-kind string exists in English and Tamil', () => {
  const KEYS = [
    'farmer.farmDiary.farmEntry',
    'farmer.farmDiary.wholeFarm',
    'farmer.farmDiary.newEntry.step1.entryKindLabel',
    'farmer.farmDiary.newEntry.step1.entryKindCrop',
    'farmer.farmDiary.newEntry.step1.entryKindFarm',
    'farmer.farmDiary.newEntry.step1.farmIntroInstruction',
    'farmer.farmDiary.newEntry.step1.wholeFarmPlaceholder',
    'farmer.farmDiary.newEntry.step1.farmFieldHelperNote',
  ];
  it.each(KEYS)('%s', (key) => {
    const en = (farmerEn as Record<string, string>)[key];
    const ta = (farmerTa as Record<string, string>)[key];
    expect(en, `en ${key}`).toBeTruthy();
    expect(ta, `ta ${key}`).toBeTruthy();
    expect(ta).not.toBe(en);
  });
});
