/**
 * Rich New Diary Entry flow tests — BR-267, BR-268, T5, T6, T7, D1-D11 & design guards.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { DIARY_ACTIVITY_FIELDS, diaryActivityFieldsFor } from '@tohfa/shared-types';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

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

const documentPicker = vi.hoisted(() => ({
  pickSingle: vi.fn(),
  isCancel: vi.fn(() => false),
  types: { images: 'public.image' },
}));
vi.mock('../native/documentPicker', () => ({ default: documentPicker }));

const imagePicker = vi.hoisted(() => ({
  launchCamera: vi.fn(),
}));
vi.mock('react-native-image-picker', () => imagePicker);

const uploadApi = vi.hoisted(() => ({
  signUpload: vi.fn(),
}));
vi.mock('../api/registration', () => uploadApi);

const uploaderApi = vi.hoisted(() => ({
  uploadWithResume: vi.fn(),
}));
vi.mock('../api/uploader', () => uploaderApi);

const cropsApi = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  getFarmCrop: vi.fn(),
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
import { NewFarmDiaryEntryStep3Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep3Screen';
import { NewFarmDiaryEntrySavedScreen } from '../screens/farm/diary/NewFarmDiaryEntrySavedScreen';
import { renderDiaryRoute } from '../routes/diaryRoutes';
import type { FarmerRouteContext } from '../routes/types';
import { setLocale, t } from '../../../i18n/farmer';
import { formatSafeDate } from '../polyfills';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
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

function byLabel(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props['accessibilityLabel'] === label);
}

function byTestId(tree: renderer.ReactTestRenderer, testID: string): ReactTestInstance {
  const found = tree.root.findAll((n) => n.props['testID'] === testID);
  if (found.length === 0) {
    throw new Error(`No node with testID="${testID}"`);
  }
  return found[0]!;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
});

describe('Step 3 per-activity details renderer — BR-267', () => {
  it('renders the exact table fields in order, control types, translated labels, options, units, required stars, defaults, D1 and D8 for all 36 keys + fallback', async () => {
    const enDict = farmerEn as Record<string, string>;

    for (const subKey of Object.keys(DIARY_ACTIVITY_FIELDS)) {
      const expectedFields = diaryActivityFieldsFor(subKey);
      const tree = await render(
        <NewFarmDiaryEntryStep3Screen
          plotId="plot-1"
          farmCropId="fc-1"
          categoryKey={subKey.split('.')[0]!}
          subActivityKey={subKey}
          categoryIconKey="water_droplet"
          entryCategory="Category"
          entrySubActivity="Activity (extra)"
          fieldZone="Upper Terrace"
          cropName="Tomato"
        />,
      );

      // Summary strips brackets from activity title
      const allText = tree.root
        .findAll((n) => (n.type as unknown) === 'Text')
        .map((n) => textOf(n));
      expect(allText).toContain('Activity · Tomato');
      // No "<activity> Details" / "Details" heading under the banner (owner: duplicate, remove it).
      expect(allText).not.toContain('Details');
      expect(allText).not.toContain('Activity Details');

      // Sow/transplant hides method (D8)
      if (subKey === 'sowing_planting.seed_sowing' || subKey === 'sowing_planting.transplanting') {
        expect(expectedFields.some((f) => f.key === 'method')).toBe(false);
        expect(tree.root.findAll((n) => n.props['testID'] === 'diary-field-group-method')).toHaveLength(0);
      }

      // Check every expected field is rendered in order
      const renderedGroups = tree.root.findAll(
        (n) => typeof n.props['testID'] === 'string' && (n.props['testID'] as string).startsWith('diary-field-group-'),
      );
      expect(renderedGroups.map((g) => g.props['testID'])).toEqual(
        expectedFields.map((f) => `diary-field-group-${f.key}`),
      );

      for (const f of expectedFields) {
        const group = renderedGroups.find((g) => g.props['testID'] === `diary-field-group-${f.key}`)!;
        const groupText = group.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
        const expectedLabel = enDict[`farmer.farmDiary.activityField.${f.key}.label`];
        expect(expectedLabel).toBeTruthy();
        expect(groupText.some((s) => s.includes(expectedLabel!))).toBe(true);

        if (f.required) {
          expect(groupText.some((s) => s.includes('*'))).toBe(true);
        }

        if (f.type === 'segmented' && f.options) {
          const radios = group.findAll((n) => n.props['accessibilityRole'] === 'radio');
          expect(radios).toHaveLength(f.options.length);
          for (const code of f.options) {
            const optText = enDict[`farmer.farmDiary.activityField.${f.key}.option.${code}`];
            expect(groupText).toContain(optText);
          }
        }

        if (f.type === 'stepper' && f.default !== undefined) {
          expect(groupText).toContain(String(f.default));
        }

        if (f.type === 'qty' && f.units) {
          const firstUnitLabel = enDict[`farmer.farmDiary.unit.${f.units[0]!}`];
          expect(groupText).toContain(firstUnitLabel);
        }
      }

      tree.unmount();
    }

    // Fallback (T8) renders only Time Spent inside activity fields form
    const fallbackTree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-1"
        categoryKey="land_prep"
        subActivityKey="land_prep.soil_testing"
        categoryIconKey="mountain"
        entryCategory="Land Preparation"
        entrySubActivity="Soil testing"
        fieldZone="Plot 1"
        cropName="Carrot"
      />,
    );
    const fallbackGroups = fallbackTree.root.findAll(
      (n) => typeof n.props['testID'] === 'string' && (n.props['testID'] as string).startsWith('diary-field-group-'),
    );
    expect(fallbackGroups.map((g) => g.props['testID'])).toEqual(['diary-field-group-minutes']);
  });

  it('BR-267: blocks Save with inline errors when required fields are empty, submits exact payload once filled', async () => {
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-1' });
    const onSave = vi.fn();

    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-harv"
        categoryKey="harvesting"
        subActivityKey="harvesting.harvesting"
        entryCategory="Harvesting"
        entrySubActivity="Harvesting"
        fieldZone="Plot 1"
        cropName="Tomato"
        activityOn="2026-09-16"
        activityTime="09:15"
        onSave={onSave}
      />,
    );

    const saveBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!;
    await act(async () => {
      saveBtn.props.onPress();
    });
    expect(diaryApi.createDiaryEntry).not.toHaveBeenCalled();

    const qtyInput = byTestId(tree, 'diary-field-quantityHarvested');
    const minutesInput = byTestId(tree, 'diary-field-minutes');
    await act(async () => {
      qtyInput.props.onChangeText('12.5');
      minutesInput.props.onChangeText('45');
    });

    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(diaryApi.createDiaryEntry).toHaveBeenCalledWith({
      plotId: 'plot-1',
      farmCropId: 'fc-harv',
      categoryKey: 'harvesting',
      subActivityKey: 'harvesting.harvesting',
      minutes: 45,
      activityFields: {
        quantityHarvested: { value: 12.5, unit: 'KG' },
        labourCount: 3,
      },
      activityOn: '2026-09-16',
      activityTime: '09:15',
    });
    expect(onSave).toHaveBeenCalledWith({ failedAttachCount: 0 });
  });

  it('BR-267: sends irrigationMethod: DRIP on irrigation and never sends irrigationMethod on non-irrigation', async () => {
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-2' });

    const pestTree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-1"
        categoryKey="pest_mgmt"
        subActivityKey="pest_mgmt.pest_scouting"
        entryCategory="Pest Management"
        entrySubActivity="Pest scouting"
        fieldZone="Plot 1"
        cropName="Carrot"
      />,
    );
    await act(async () => {
      byTestId(pestTree, 'diary-field-minutes').props.onChangeText('20');
    });
    await act(async () => {
      byLabel(pestTree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    const sentPest = diaryApi.createDiaryEntry.mock.calls[0]![0] as Record<string, unknown>;
    expect((sentPest['activityFields'] as Record<string, unknown>)['irrigationMethod']).toBeUndefined();
    expect(sentPest['activityFields']).toEqual({});

    diaryApi.createDiaryEntry.mockClear();
    const irrTree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-1"
        categoryKey="water_mgmt"
        subActivityKey="water_mgmt.irrigation"
        entryCategory="Water Management"
        entrySubActivity="Irrigation"
        fieldZone="Plot 1"
        cropName="Tomato"
      />,
    );
    await act(async () => {
      byTestId(irrTree, 'diary-field-minutes').props.onChangeText('60');
    });
    await act(async () => {
      byLabel(irrTree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    const sentIrr = diaryApi.createDiaryEntry.mock.calls[0]![0] as Record<string, unknown>;
    expect(sentIrr['activityFields']).toEqual({ irrigationMethod: 'DRIP', labourCount: 2 });
  });
});

describe('Step 1 Field & Crop (restored design) + editable date card — BR-268 & T5', () => {
  // Pin only the clock; promises and act() keep running on real timers.
  const OPENED_AT = new Date(2026, 11, 9, 14, 5, 30);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(OPENED_AT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function allTexts(tree: renderer.ReactTestRenderer): string[] {
    return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n).trim());
  }

  it('BR-268 & T5: Field first, then Crop, CROP DURATION card and a tappable DATE card that defaults to "Today · <date>"', async () => {
    diaryApi.listDiaryPlots.mockResolvedValue([
      { id: 'plot-1', name: 'Zone 2 — Lower Slope', areaAcres: 1.5 },
      { id: 'plot-2', name: 'Upper Terrace', areaAcres: 2 },
    ]);
    diaryApi.listActiveCrops.mockResolvedValue([
      { id: 'fc-tomato', cropName: 'Tomato', plantedOn: '2026-08-01' },
    ]);

    const tree = await render(<NewFarmDiaryEntryScreen />);
    const texts = allTexts(tree);

    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.subtitle'));
    expect(t('farmer.farmDiary.newEntry.step1.subtitle')).toBe('Step 1 of 3 · Field & Crop');

    // Field dropdown comes first (with the FMB helper), then the Crop dropdown.
    // (The "This entry is for: Crop | Farm" control above them also reads
    // "Crop", so the Crop dropdown's label is looked for after the field's.)
    const fieldIdx = texts.indexOf(t('farmer.farmDiary.newEntry.step1.fieldLabel'));
    const cropIdx = texts.indexOf(t('farmer.farmDiary.newEntry.step1.cropLabel'), fieldIdx + 1);
    expect(fieldIdx).toBeGreaterThanOrEqual(0);
    expect(cropIdx).toBeGreaterThan(fieldIdx);
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.fieldHelperNote'));
    expect(texts).toContain('Zone 2 — Lower Slope');
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.singleCropHelper'));

    // Crops are read per plot from the plot's GROWING crops (server-filtered).
    expect(diaryApi.listActiveCrops).toHaveBeenCalledWith('plot-1', expect.anything());

    // CROP DURATION card.
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.cropDurationLabel'));
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.plantedOn', { date: '2026-08-01' }));

    // DATE card: defaults to today's real date, no AUTO badge, and tapping it
    // opens the date picker capped at the end of today.
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.dateCardLabel'));
    expect(texts).toContain(
      t('farmer.farmDiary.newEntry.step1.dateValue', { date: formatSafeDate(OPENED_AT) }),
    );
    expect(texts).not.toContain('AUTO');
    const picker = tree.root.findByType('DatePicker' as never);
    expect(picker.props.visible).toBe(false);
    await act(async () => {
      byTestId(tree, 'diary-step1-date-select').props.onPress();
    });
    expect(tree.root.findByType('DatePicker' as never).props.visible).toBe(true);
    const maxDate = picker.props.maxDate as Date;
    expect(maxDate).toBeInstanceOf(Date);
    expect(maxDate.getTime()).toBe(new Date(2026, 11, 9, 23, 59, 59, 999).getTime());

    // Footer button.
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step1.activityTypeButton'));
  });

  it('BR-268 & T5: emits the full Step 1 contract — today as activityOn, the opening time as activityTime, and the picked farmCropId', async () => {
    diaryApi.listDiaryPlots.mockResolvedValue([
      { id: 'plot-1', name: 'Zone 2 — Lower Slope', areaAcres: 1.5 },
    ]);
    diaryApi.listActiveCrops.mockResolvedValue([
      { id: 'fc-tomato', cropName: 'Tomato', plantedOn: '2026-08-01' },
      { id: 'fc-beans', cropName: 'Beans', plantedOn: null },
    ]);

    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);

    // Two crops on the plot: the farmer must pick one before Next is enabled.
    const nextBefore = byLabel(tree, t('farmer.farmDiary.newEntry.step1.proceedLabel'))[0]!;
    expect(nextBefore.props.disabled).toBe(true);
    expect(allTexts(tree)).toContain(
      t('farmer.farmDiary.newEntry.step1.multipleCropsHelper', { count: 2 }),
    );

    // The clock moves on after Step 1 opened; the entry keeps the opening time.
    vi.setSystemTime(new Date(2026, 11, 9, 15, 40, 0));

    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step1.selectCropLabel'))[0]!.props.onPress();
    });
    const beansOption = tree.root
      .findAll((n) => (n.type as unknown) === 'TouchableOpacity' && typeof n.props['onPress'] === 'function')
      .find((n) => textOf(n).trim() === 'Beans')!;
    expect(beansOption).toBeDefined();
    await act(async () => {
      beansOption.props.onPress();
    });

    const nextBtn = byLabel(tree, t('farmer.farmDiary.newEntry.step1.proceedLabel'))[0]!;
    expect(nextBtn.props.disabled).toBe(false);
    await act(async () => {
      nextBtn.props.onPress();
    });

    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onNext.mock.calls[0]![0]).toEqual({
      appliesTo: 'CROP',
      plotId: 'plot-1',
      plotName: 'Zone 2 — Lower Slope',
      farmCropId: 'fc-beans',
      activeFarmCropId: 'fc-beans',
      cropName: 'Beans',
      activityOn: '2026-12-09',
      activityTime: '14:05',
      date: t('farmer.farmDiary.newEntry.step1.dateValue', { date: formatSafeDate(OPENED_AT) }),
    });
  });

  async function renderSingleCropStep1(onNext: ReturnType<typeof vi.fn>) {
    diaryApi.listDiaryPlots.mockResolvedValue([{ id: 'plot-1', name: 'Upper Terrace', areaAcres: 2 }]);
    diaryApi.listActiveCrops.mockResolvedValue([{ id: 'fc-carrot', cropName: 'Carrot', plantedOn: null }]);
    return render(<NewFarmDiaryEntryScreen onNext={onNext} />);
  }

  async function pickDate(tree: renderer.ReactTestRenderer, date: Date): Promise<void> {
    await act(async () => {
      byTestId(tree, 'diary-step1-date-select').props.onPress();
    });
    await act(async () => {
      tree.root.findByType('DatePicker' as never).props.onSelect(date, '');
    });
  }

  async function pressNext(tree: renderer.ReactTestRenderer): Promise<void> {
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step1.proceedLabel'))[0]!.props.onPress();
    });
  }

  it('BR-268: picking an earlier day shows that date (no "Today ·") and sends it as activityOn; the time stays the opening time', async () => {
    const onNext = vi.fn();
    const tree = await renderSingleCropStep1(onNext);
    const earlier = new Date(2026, 8, 10);

    vi.setSystemTime(new Date(2026, 11, 9, 16, 20, 0));
    await pickDate(tree, earlier);

    const texts = allTexts(tree);
    expect(texts).toContain(formatSafeDate(earlier));
    expect(texts).not.toContain(
      t('farmer.farmDiary.newEntry.step1.dateValue', { date: formatSafeDate(earlier) }),
    );
    expect(texts).not.toContain(
      t('farmer.farmDiary.newEntry.step1.dateValue', { date: formatSafeDate(OPENED_AT) }),
    );
    expect(tree.root.findByType('DatePicker' as never).props.visible).toBe(false);

    await pressNext(tree);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onNext.mock.calls[0]![0]).toEqual({
      appliesTo: 'CROP',
      plotId: 'plot-1',
      plotName: 'Upper Terrace',
      farmCropId: 'fc-carrot',
      activeFarmCropId: 'fc-carrot',
      cropName: 'Carrot',
      activityOn: '2026-09-10',
      activityTime: '14:05',
      date: formatSafeDate(earlier),
    });
  });

  it('BR-268: a future day is never accepted — it falls back to today', async () => {
    const onNext = vi.fn();
    const tree = await renderSingleCropStep1(onNext);

    await pickDate(tree, new Date(2026, 8, 10));
    await pickDate(tree, new Date(2026, 11, 10, 9, 0, 0));

    expect(allTexts(tree)).toContain(
      t('farmer.farmDiary.newEntry.step1.dateValue', { date: formatSafeDate(OPENED_AT) }),
    );
    await pressNext(tree);
    const data = onNext.mock.calls[0]![0] as Record<string, unknown>;
    expect(data['activityOn']).toBe('2026-12-09');
    expect(data['activityTime']).toBe('14:05');
  });
});

describe('T7 (no duplicate create), D11 (camera), T6 (Saved screen), and guards', () => {
  it('T7: photo-attach failure followed by Retry never calls createDiaryEntry a second time', async () => {
    uploadApi.signUpload.mockResolvedValue({
      uploadUrl: 'https://upload.example',
      fileUrl: 'https://file.example',
      storageKey: 'diary_photo/p1.jpg',
      headers: {},
      method: 'PUT',
    });
    uploaderApi.uploadWithResume.mockResolvedValue(undefined);
    (globalThis as Record<string, unknown>)['fetch'] = vi.fn().mockResolvedValue({
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    documentPicker.pickSingle.mockResolvedValue({
      uri: 'file:///p1.jpg',
      fileCopyUri: 'file:///p1.jpg',
      name: 'p1.jpg',
      type: 'image/jpeg',
      size: 3,
    });
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-once' });
    diaryApi.attachDiaryPhoto
      .mockRejectedValueOnce(new Error('network glitch'))
      .mockResolvedValueOnce({ id: 'photo-row-1' });

    const onSave = vi.fn();
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-1"
        categoryKey="land_prep"
        subActivityKey="land_prep.soil_testing"
        entryCategory="Land Preparation"
        entrySubActivity="Soil testing"
        fieldZone="Plot 1"
        cropName="Carrot"
        onSave={onSave}
      />,
    );

    // Add photo via gallery option
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.addPhotoLabel'))[0]!.props.onPress();
    });
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.photoSourceGallery'))[0]!.props.onPress();
    });
    await flush();

    // Fill minutes and Save -> create succeeds once, attach fails once
    await act(async () => {
      byTestId(tree, 'diary-field-minutes').props.onChangeText('30');
    });
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(diaryApi.attachDiaryPhoto).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    // Retry Save -> must NOT call createDiaryEntry again, only retry attachDiaryPhoto
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    expect(diaryApi.attachDiaryPhoto).toHaveBeenCalledTimes(2);
    expect(diaryApi.attachDiaryPhoto).toHaveBeenLastCalledWith('entry-once', expect.objectContaining({ storageKey: 'diary_photo/p1.jpg' }));
    expect(onSave).toHaveBeenCalledWith({ failedAttachCount: 0 });
  });

  it('D11: camera chooser launches launchCamera and attaches photo through the same upload path', async () => {
    uploadApi.signUpload.mockResolvedValue({
      uploadUrl: 'https://upload.example',
      fileUrl: 'https://file.example',
      storageKey: 'diary_photo/cam1.jpg',
      headers: {},
      method: 'PUT',
    });
    uploaderApi.uploadWithResume.mockResolvedValue(undefined);
    (globalThis as Record<string, unknown>)['fetch'] = vi.fn().mockResolvedValue({
      arrayBuffer: async () => new Uint8Array([4, 5, 6]).buffer,
    });
    imagePicker.launchCamera.mockResolvedValue({
      assets: [{ uri: 'file:///cam1.jpg', fileName: 'cam1.jpg', type: 'image/jpeg' }],
    });
    diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-cam' });
    diaryApi.attachDiaryPhoto.mockResolvedValue({ id: 'photo-cam-1' });

    const onSave = vi.fn();
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId="fc-1"
        categoryKey="land_prep"
        subActivityKey="land_prep.soil_testing"
        entryCategory="Land Preparation"
        entrySubActivity="Soil testing"
        fieldZone="Plot 1"
        cropName="Carrot"
        onSave={onSave}
      />,
    );

    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.addPhotoLabel'))[0]!.props.onPress();
    });
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.photoSourceCamera'))[0]!.props.onPress();
    });
    await flush();

    expect(imagePicker.launchCamera).toHaveBeenCalledTimes(1);
    expect(uploadApi.signUpload).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: 'DIARY_PHOTO', fileName: 'cam1.jpg', contentType: 'image/jpeg' }),
    );

    await act(async () => {
      byTestId(tree, 'diary-field-minutes').props.onChangeText('25');
    });
    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]!.props.onPress();
    });
    await flush();

    expect(diaryApi.attachDiaryPhoto).toHaveBeenCalledWith(
      'entry-cam',
      expect.objectContaining({ storageKey: 'diary_photo/cam1.jpg', mimeType: 'image/jpeg' }),
    );
    expect(onSave).toHaveBeenCalledWith({ failedAttachCount: 0 });
  });

  it('T6: NewFarmDiaryEntrySavedScreen renders Screen 4 texts and Back to Diary Entries routes to FarmDiary or CropDiaryEntries', async () => {
    const onBackToEntries = vi.fn();
    const tree = await render(<NewFarmDiaryEntrySavedScreen failedAttachCount={2} onBackToEntries={onBackToEntries} />);
    const texts = tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
    expect(texts).toContain('New Entry');
    expect(texts).toContain('Entry Saved');
    expect(texts).toContain('Your entry has been added to the diary for this crop and zone.');
    expect(texts).toContain('Entry saved, but 2 photo(s) failed to attach.');

    await act(async () => {
      byLabel(tree, t('farmer.farmDiary.newEntry.saved.backToEntriesButton'))[0]!.props.onPress();
    });
    expect(onBackToEntries).toHaveBeenCalledTimes(1);

    const navWithoutCrop = vi.fn();
    const elNoCrop = renderDiaryRoute({
      screen: 'NewFarmDiaryEntrySaved',
      params: {},
      navigate: navWithoutCrop,
      goBack: vi.fn(),
      exitFlow: vi.fn(),
      history: [],
      selections: { selectedCrop: null },
    } as unknown as FarmerRouteContext)!;
    elNoCrop.props.onBackToEntries();
    expect(navWithoutCrop).toHaveBeenCalledWith('FarmDiary');

    const navWithCrop = vi.fn();
    const elWithCrop = renderDiaryRoute({
      screen: 'NewFarmDiaryEntrySaved',
      params: {},
      navigate: navWithCrop,
      goBack: vi.fn(),
      exitFlow: vi.fn(),
      history: [],
      selections: { selectedCrop: { id: 'c1', name: 'Tomato' } },
    } as unknown as FarmerRouteContext)!;
    elWithCrop.props.onBackToEntries();
    expect(navWithCrop).toHaveBeenCalledWith('CropDiaryEntries');
  });

  it('Guards: new mobile files have no hex/numeric style literals and every t() key exists in both EN and TA', () => {
    const newStyleFiles = [
      path.resolve(__dirname, '../screens/farm/diary/ActivityFieldsForm.tsx'),
      path.resolve(__dirname, '../screens/farm/diary/NewFarmDiaryEntrySavedScreen.tsx'),
    ];
    for (const file of newStyleFiles) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `no hex colour literals in ${path.basename(file)}`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(
        src,
        `no numeric literals for padding/margin/gap/borderRadius/fontSize in ${path.basename(file)}`,
      ).not.toMatch(/\b(padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|rowGap|columnGap|borderRadius|fontSize)\s*:\s*\d+/);
    }

    const touchedMobileFiles = [
      ...newStyleFiles,
      path.resolve(__dirname, '../screens/farm/diary/activityFieldsLogic.ts'),
      path.resolve(__dirname, '../screens/farm/diary/NewFarmDiaryEntryScreen.tsx'),
      path.resolve(__dirname, '../screens/farm/diary/NewFarmDiaryEntryStep2Screen.tsx'),
      path.resolve(__dirname, '../screens/farm/diary/NewFarmDiaryEntryStep3Screen.tsx'),
    ];

    const enDict = farmerEn as Record<string, string>;
    const taDict = farmerTa as Record<string, string>;
    for (const file of touchedMobileFiles) {
      const src = fs.readFileSync(file, 'utf8');
      const staticCalls = src.matchAll(/\bt\(\s*'(farmer\.[^']+)'/g);
      for (const m of staticCalls) {
        const key = m[1]!;
        expect(enDict[key], `missing EN key ${key} in ${path.basename(file)}`).toBeTruthy();
        expect(taDict[key], `missing TA key ${key} in ${path.basename(file)}`).toBeTruthy();
      }
    }

    // Dynamic activityField.*, unit.*, placeholder keys for all 48+65+19+5 keys
    const fieldKeys = new Set<string>(['minutes']);
    for (const list of Object.values(DIARY_ACTIVITY_FIELDS)) {
      for (const f of list) {
        fieldKeys.add(f.key);
        expect(enDict[`farmer.farmDiary.activityField.${f.key}.label`]).toBeTruthy();
        expect(taDict[`farmer.farmDiary.activityField.${f.key}.label`]).toBeTruthy();
        if (f.type === 'text') {
          expect(enDict[`farmer.farmDiary.activityField.${f.key}.placeholder`]).toBeTruthy();
          expect(taDict[`farmer.farmDiary.activityField.${f.key}.placeholder`]).toBeTruthy();
        }
        if (f.options) {
          for (const opt of f.options) {
            expect(enDict[`farmer.farmDiary.activityField.${f.key}.option.${opt}`]).toBeTruthy();
            expect(taDict[`farmer.farmDiary.activityField.${f.key}.option.${opt}`]).toBeTruthy();
          }
        }
        if (f.units) {
          for (const u of f.units) {
            expect(enDict[`farmer.farmDiary.unit.${u}`]).toBeTruthy();
            expect(taDict[`farmer.farmDiary.unit.${u}`]).toBeTruthy();
          }
        }
      }
    }
    expect(enDict['farmer.farmDiary.activityField.minutes.label']).toBe('Time Spent (minutes)');
    expect(taDict['farmer.farmDiary.activityField.minutes.label']).toBeTruthy();
    expect(fieldKeys.size).toBe(48);
  });
});
