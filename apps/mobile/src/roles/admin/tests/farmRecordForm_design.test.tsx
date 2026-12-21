/**
 * Farm Data opens the complete original Farm Records form (Diary, Plant, Crops, Livestock in
 * five steps, Assets) for design only. Owner, 2026-12-08: "I want all the input fields for all
 * the tabs ... we decide the server operation after this."
 *
 * Pins: the four restored files exist; Farm Data shows one extra CTA per tab that calls
 * onNavigateToFarmRecordForm with the right tab and leaves the existing CTAs alone. On Plants, Livestock and
 * Assets that CTA (+ Plant a Crop / + Register Animal / + Register Asset) sits below the tab's master-list + Add
 * (catalogOptions_tabs pins the list flow); owner 2026-12-10: both stay; the form
 * with saveEnabled={false} renders every field, shows each Save disabled with the "not
 * available" note and never calls a mutation; the flow opens the form and Back returns to Farm
 * Data on the SAME tab; the new keys exist in en and ta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const rn = vi.hoisted(() => ({ backListeners: [] as Array<() => boolean> }));

vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: () => undefined },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    BackHandler: {
      addEventListener: (_event: string, cb: () => boolean) => {
        rn.backListeners.push(cb);
        return { remove: () => undefined };
      },
    },
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
    Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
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
const catalogHooks = vi.hoisted(() => ({
  useCatalogOptionList: vi.fn(),
  useCreateCatalogOption: vi.fn(),
  useUpdateCatalogOption: vi.fn(),
}));
vi.mock('../api/catalogOptionsHooks', () => catalogHooks);
vi.mock('../api/farmerHooks', () => ({ useFarmerList: hooks.useFarmerList }));
vi.mock('../api/adminFarmRecordsHooks', () => ({
  useCreateAdminAnimal: hooks.useCreateAdminAnimal,
  useCreateAdminDiaryEntry: hooks.useCreateAdminDiaryEntry,
  useCreateAdminFarmAsset: hooks.useCreateAdminFarmAsset,
  useUpdateAdminFarmAsset: hooks.useUpdateAdminFarmAsset,
}));
// The flow's other sub-screens are not under test here.
vi.mock('../screens/produce/AddCropTypeScreen', () => ({ AddCropTypeScreen: () => null }));
vi.mock('../screens/produce/CreateEventScreen', () => ({ CreateEventScreen: () => null }));
vi.mock('../screens/produce/ProduceCalendarView', () => ({ ProduceCalendarView: () => null }));
vi.mock('../screens/produce/ZoneCropBreakdownScreen', () => ({ ZoneCropBreakdownScreen: () => null }));
vi.mock('../screens/produce/CropRecordDetailScreen', () => ({ CropRecordDetailScreen: () => null }));
vi.mock('../screens/produce/HarvestForecastInsightsScreen', () => ({ HarvestForecastInsightsScreen: () => null }));
vi.mock('../screens/produce/CropHistoryRecordsScreen', () => ({ CropHistoryRecordsScreen: () => null }));
vi.mock('../screens/produce/ProduceControlFiltersModal', () => ({ ProduceControlFiltersModal: () => null }));

import { CropDataScreen, type CropDataSegment } from '../screens/produce/CropDataScreen';
import { ProduceControlFlow } from '../screens/produce/ProduceControlFlow';
import { AdminAddFarmRecordScreen, type AddRecordTab } from '../screens/farmers/AdminAddFarmRecordScreen';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';
import ta from '../i18n/ta.json';

const ALL_PERMISSIONS = ['admin.crop_taxonomy.manage', 'admin.diary_taxonomy.manage', 'platform.event.manage', 'produce.calendar.view_consolidated'];
const mutation = { mutate: vi.fn(), isPending: false };

const NEW_KEYS = ['produce.cta.addDiaryEntry', 'produce.cta.plantCrop', 'produce.cta.registerAnimal', 'produce.cta.registerAsset'] as const;
const CATALOG = 'admin.catalog_options.manage';

function textOf(node: ReactTestInstance): string[] {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'));
}
const allText = (tree: renderer.ReactTestRenderer) => textOf(tree.root).join('\n');
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
async function press(node: ReactTestInstance | undefined): Promise<void> {
  expect(node, 'control not found').toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
}
function pressByLabel(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const found = tree.root
    .findAll((n) => (n.type as unknown) === 'TouchableOpacity')
    .filter((n) => n.findAll((c) => (c.type as unknown) === 'Text' && c.children.join('') === label).length > 0)
    .filter((n) => n.findAll((c) => c !== n && (c.type as unknown) === 'TouchableOpacity').length === 0);
  return press(found[0]);
}

async function mountScreen(
  onForm: ((tab: AddRecordTab) => void) | undefined,
  initialSegment: CropDataSegment,
  handlers: { addCrop?: () => void } = {},
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <CropDataScreen
        can={makeCan(ALL_PERMISSIONS)}
        initialSegment={initialSegment}
        onBack={() => undefined}
        onNavigateToAddCropType={handlers.addCrop ?? (() => undefined)}
        onNavigateToCreateEvent={() => undefined}
        {...(onForm ? { onNavigateToFarmRecordForm: onForm } : {})}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  setLocale('en');
  rn.backListeners.length = 0;
  mutation.mutate.mockReset();
  hooks.useCropMasterList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCatalogCategories.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.usePlatformEventList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useUpdateCropMaster.mockReturnValue(mutation);
  hooks.useCreateCropMaster.mockReturnValue(mutation);
  hooks.useCreateDiaryActivities.mockReturnValue(mutation);
  hooks.useDeletePlatformEvent.mockReturnValue(mutation);
  hooks.useDiaryCategoryList.mockReturnValue({ data: { categories: [] }, isLoading: false, isError: false });
  hooks.useProduceFilterOptions.mockReturnValue({ data: { zones: [], crops: [] } });
  hooks.useFarmerList.mockReturnValue({ items: [] });
  catalogHooks.useCatalogOptionList.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false, refetch: vi.fn() });
  catalogHooks.useCreateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  catalogHooks.useUpdateCatalogOption.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
  for (const h of [hooks.useCreateAdminAnimal, hooks.useCreateAdminDiaryEntry, hooks.useCreateAdminFarmAsset, hooks.useUpdateAdminFarmAsset]) {
    h.mockReturnValue(mutation);
  }
});
afterEach(() => setLocale('en'));

describe('restored Farm Records form files', () => {
  const root = path.resolve(__dirname, '..');
  it('the four restored files exist and the farmers barrel exports both screens', () => {
    for (const f of [
      'screens/farmers/AdminAddFarmRecordScreen.tsx',
      'screens/farmers/AdminEditFarmRecordScreen.tsx',
      'api/adminFarmRecordsHooks.ts',
      'api/adminFarmRecords.ts',
    ]) {
      expect(fs.existsSync(path.join(root, f)), f).toBe(true);
    }
    const barrel = fs.readFileSync(path.join(root, 'screens/farmers/index.ts'), 'utf8');
    expect(barrel).toContain("export * from './AdminAddFarmRecordScreen';");
    expect(barrel).toContain("export * from './AdminEditFarmRecordScreen';");
  });

  it('AdminAddFarmRecordScreen has the saveEnabled prop, defaulting to true', () => {
    const src = fs.readFileSync(path.join(root, 'screens/farmers/AdminAddFarmRecordScreen.tsx'), 'utf8');
    expect(src).toMatch(/saveEnabled\?: boolean;/);
    expect(src).toMatch(/saveEnabled = true,/);
  });

  it('FarmRecordsSection (the per-farmer lists) still has no add or edit plumbing', () => {
    const src = fs.readFileSync(path.join(root, 'screens/farmers/FarmRecordsSection.tsx'), 'utf8');
    expect(src).not.toMatch(/AdminAddFarmRecordScreen|AdminEditFarmRecordScreen/);
  });
});

describe('Farm Data: the extra CTA on each tab opens the form on that tab', () => {
  const CASES: Array<{ segment: CropDataSegment; testID: string; labelKey: (typeof NEW_KEYS)[number]; tab: AddRecordTab }> = [
    { segment: 'diary_activity', testID: 'cropData.cta.addDiaryEntry', labelKey: 'produce.cta.addDiaryEntry', tab: 'Diary' },
    { segment: 'plants', testID: 'cropData.cta.plantCrop', labelKey: 'produce.cta.plantCrop', tab: 'Plant' },
    { segment: 'livestock', testID: 'cropData.cta.registerAnimal', labelKey: 'produce.cta.registerAnimal', tab: 'Livestock' },
    { segment: 'assets', testID: 'cropData.cta.registerAsset', labelKey: 'produce.cta.registerAsset', tab: 'Assets' },
  ];

  it.each(CASES.slice(1))(
    '$segment with admin.catalog_options.manage: master-list + Add first (opens the list form), then $testID (opens the form on $tab)',
    async ({ segment, testID, tab }) => {
      const onForm = vi.fn();
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(
          <CropDataScreen
            can={makeCan([...ALL_PERMISSIONS, CATALOG])}
            initialSegment={segment}
            onBack={() => undefined}
            onNavigateToCreateEvent={() => undefined}
            onNavigateToFarmRecordForm={onForm}
          />,
        );
      });
      const [bar] = byTestId(tree, 'cropData.bottomBar');
      const buttons = bar!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
      expect(buttons.map((b) => b.props.testID)).toEqual(['cropData.cta.addCatalogOption', testID]);
      await press(buttons[0]);
      expect(byTestId(tree, 'catalogForm.name')).toHaveLength(1);
      expect(onForm).not.toHaveBeenCalled();
      await press(byTestId(tree, testID)[0]);
      expect(onForm).toHaveBeenCalledTimes(1);
      expect(onForm).toHaveBeenCalledWith(tab);
    },
  );

  it.each(CASES)('$segment shows its CTA and tapping it calls the handler with $tab', async ({ segment, testID, labelKey, tab }) => {
    const onForm = vi.fn();
    const tree = await mountScreen(onForm, segment);
    expect(allText(tree)).toContain(en[labelKey]);
    await press(byTestId(tree, testID)[0]);
    expect(onForm).toHaveBeenCalledTimes(1);
    expect(onForm).toHaveBeenCalledWith(tab);
  });

  it.each(CASES)('$segment shows no extra CTA when the handler is not supplied', async ({ segment, testID }) => {
    const tree = await mountScreen(undefined, segment);
    expect(byTestId(tree, testID)).toHaveLength(0);
  });

  it('Add Crop Type is unchanged and still calls its handler; the Add Activity Category CTA is gone from the Diary tab', async () => {
    const addCrop = vi.fn();
    const onForm = vi.fn();
    const tree = await mountScreen(onForm, 'crop_types', { addCrop });
    expect(allText(tree)).toContain(en['produce.cta.addCropType']);
    await pressByLabel(tree, en['produce.cta.addCropType']);
    expect(addCrop).toHaveBeenCalledTimes(1);
    expect(onForm).not.toHaveBeenCalled();
    // Crops (the split-off half of Plant & Crops) no longer carries + Plant a Crop; that lives on Plants.
    expect(byTestId(tree, 'cropData.cta.plantCrop')).toHaveLength(0);
    expect(allText(tree)).not.toContain(en['produce.cta.plantCrop']);

    const diary = await mountScreen(onForm, 'diary_activity', { addCrop });
    expect(allText(diary)).not.toContain('Add Activity Category');
    expect(allText(diary)).toContain(en['produce.cta.addDiaryEntry']);
    expect(onForm).not.toHaveBeenCalled();
  });

  it('Livestock and Assets show the no-access line (no list permission here) and keep their Farm Records CTA', async () => {
    const live = await mountScreen(vi.fn(), 'livestock');
    expect(byTestId(live, 'cropData.livestockPlaceholder')).toHaveLength(0);
    expect(byTestId(live, 'catalog.noAccess')).toHaveLength(1);
    expect(byTestId(live, 'cropData.cta.registerAnimal')).toHaveLength(1);
    const assets = await mountScreen(vi.fn(), 'assets');
    expect(byTestId(assets, 'cropData.assetsPlaceholder')).toHaveLength(0);
    expect(byTestId(assets, 'catalog.noAccess')).toHaveLength(1);
    expect(byTestId(assets, 'cropData.cta.registerAsset')).toHaveLength(1);
  });

  it('Platform Events is unchanged: only Create Event, none of the four new CTAs and no master-list + Add', async () => {
    const tree = await mountScreen(vi.fn(), 'platform_events');
    expect(allText(tree)).toContain(en['produce.cta.createEvent']);
    for (const c of CASES) expect(byTestId(tree, c.testID)).toHaveLength(0);
    expect(byTestId(tree, 'cropData.cta.addCatalogOption')).toHaveLength(0);
  });

  it('the Diary and Plants CTAs need the same permission they had before the split', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <CropDataScreen
          can={makeCan(['platform.event.manage'])}
          initialSegment="diary_activity"
          onBack={() => undefined}
          onNavigateToCreateEvent={() => undefined}
          onNavigateToFarmRecordForm={() => undefined}
        />,
      );
    });
    expect(byTestId(tree, 'cropData.cta.addDiaryEntry')).toHaveLength(0);

    // + Plant a Crop keeps its admin.crop_taxonomy.manage gate on the Plants tab.
    let plants!: renderer.ReactTestRenderer;
    await act(async () => {
      plants = renderer.create(
        <CropDataScreen
          can={makeCan(['platform.event.manage', 'admin.diary_taxonomy.manage'])}
          initialSegment="plants"
          onBack={() => undefined}
          onNavigateToCreateEvent={() => undefined}
          onNavigateToFarmRecordForm={() => undefined}
        />,
      );
    });
    expect(byTestId(plants, 'cropData.cta.plantCrop')).toHaveLength(0);
    // + Add Plant Type needs admin.catalog_options.manage; crop and diary rights do not grant it.
    expect(byTestId(plants, 'cropData.cta.addCatalogOption')).toHaveLength(0);
    expect(byTestId(plants, 'catalog.noAccess')).toHaveLength(1);
  });
});

describe('Add farm record with saveEnabled={false}: every field is there, nothing saves', () => {
  async function mountForm(initialTab: AddRecordTab, props: Partial<React.ComponentProps<typeof AdminAddFarmRecordScreen>> = {}) {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminAddFarmRecordScreen initialTab={initialTab} saveEnabled={false} onBack={() => undefined} {...props} />);
    });
    return tree;
  }

  const SAVE_ID: Record<AddRecordTab, string> = {
    Diary: 'farmrec.add.diary.save',
    Plant: 'farmrec.add.plant.save',
    Crops: 'farmrec.add.crops.save',
    Livestock: 'farmrec.add.livestock.save',
    Assets: 'farmrec.add.assets.save',
  };
  // Diary is not here: since 2026-12-08 it defines diary activities and its Save is real, governed by
  // canManageDiary instead of saveEnabled (pinned in diaryActivitiesForm.test.tsx and the Diary case below).
  const LABELS: Record<Exclude<AddRecordTab, 'Livestock' | 'Diary'>, string[]> = {
    Plant: ['Plant Type', 'Plant Variant', 'Area (Acres, one decimal)', 'Grade', 'Expected harvest days *'],
    Crops: ['Crop Name *', 'Crop Code *', 'Crop category', 'Scientific Name', 'Suitable Season', 'Grades supported'],
    Assets: ['Assets Type', 'Category', 'Sources'],
  };

  it.each(Object.keys(LABELS) as Array<keyof typeof LABELS>)('%s tab renders its fields, Save is disabled with the note, pressing it calls nothing', async (tab) => {
    // A farmerId is supplied so the ONLY thing keeping Save off is saveEnabled.
    const tree = await mountForm(tab, { farmerId: 'farmer-1' });
    const text = allText(tree);
    for (const label of LABELS[tab]) expect(text, label).toContain(label);
    const [save] = byTestId(tree, SAVE_ID[tab]);
    expect(save!.props.disabled).toBe(true);
    expect(text).toContain(t('wiringFarmers.records.saveUnavailable'));
    await act(async () => {
      (save!.props.onPress as (() => void) | undefined)?.();
    });
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it('Diary tab renders the activity-definition fields; without canManageDiary pressing Save sends nothing', async () => {
    const tree = await mountForm('Diary', { farmerId: 'farmer-1' });
    const text = allText(tree);
    for (const key of ['produce.diaryForm.categoryLabel', 'produce.diaryForm.activityLabel', 'produce.diaryForm.cropsLabel'] as const) {
      expect(text, key).toContain(t(key));
    }
    const [save] = byTestId(tree, SAVE_ID.Diary);
    expect(save!.props.accessibilityState).toEqual({ disabled: true });
    await act(async () => {
      (save!.props.onPress as (() => void) | undefined)?.();
    });
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it('Livestock walks all five steps with their fields and the last Save is disabled with the note', async () => {
    const tree = await mountForm('Livestock', { farmerId: 'farmer-1' });
    const STEPS: Array<[string, string[]]> = [
      ['Step 1: Basic Information', ['Livestock Type', 'Species', 'Gender', 'Organic status', 'Tag (required)']],
      ['Step 2: Feed Record', ['Feed Plan', 'Feed Type']],
      ['Step 3: Production Record', ['Production Type', 'Quality grade']],
      ['Step 4: Breeding Record', ['Breed Type', 'Pregnancy Result', 'Calving Outcome']],
      ['Step 5: Health Record', ['Checkup Type', 'Diagnosis', 'Administration route']],
    ];
    for (let i = 0; i < STEPS.length; i++) {
      const [title, labels] = STEPS[i]!;
      const text = allText(tree);
      expect(text).toContain(title);
      for (const l of labels) expect(text, `${title} / ${l}`).toContain(l);
      if (i < STEPS.length - 1) await pressByLabel(tree, 'Next');
    }
    const [save] = byTestId(tree, SAVE_ID.Livestock);
    expect(save!.props.disabled).toBe(true);
    expect(allText(tree)).toContain(t('wiringFarmers.records.saveUnavailable'));
    await act(async () => {
      (save!.props.onPress as (() => void) | undefined)?.();
    });
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it('pickers and "+ Add" still work: the form is fully usable, only Save is off', async () => {
    const tree = await mountForm('Plant');
    await pressByLabel(tree, '+ Add');
    expect(allText(tree)).toBeTruthy();
    await pressByLabel(tree, 'Crops');
    expect(allText(tree)).toContain('Crop Name *');
    expect(byTestId(tree, SAVE_ID.Crops)[0]!.props.disabled).toBe(true);
  });

  it('with saveEnabled left at its default no note shows on Diary, and its Save follows canManageDiary (default false)', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminAddFarmRecordScreen initialTab="Diary" farmerId="farmer-1" onBack={() => undefined} />);
    });
    expect(allText(tree)).not.toContain(t('wiringFarmers.records.saveUnavailable'));
    expect(byTestId(tree, SAVE_ID.Diary)[0]!.props.accessibilityState).toEqual({ disabled: true });
    expect(byTestId(tree, SAVE_ID.Diary)[0]!.props.style).not.toBeNull();
  });
});

describe('ProduceControlFlow: Farm Data -> Farm Records form -> back to the same tab', () => {
  async function mountFlow(): Promise<renderer.ReactTestRenderer> {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProduceControlFlow can={makeCan(ALL_PERMISSIONS)} initialScreen="cropData" onBack={() => undefined} />);
    });
    return tree;
  }
  const selectedPills = (tree: renderer.ReactTestRenderer) =>
    tree.root
      .findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('cropData.tab.') && n.props.accessibilityState?.selected === true)
      .map((n) => n.props.testID);

  it.each([
    ['diary_activity', 'cropData.cta.addDiaryEntry', 'Diary'],
    ['plants', 'cropData.cta.plantCrop', 'Plant'],
    ['livestock', 'cropData.cta.registerAnimal', 'Livestock'],
    ['assets', 'cropData.cta.registerAsset', 'Assets'],
  ] as const)('from %s: %s opens the form on %s (Save off except the permitted Diary Save), and the form Back returns to the same tab', async (segment, ctaId, formTab) => {
    const tree = await mountFlow();
    await press(byTestId(tree, `cropData.tab.${segment}`)[0]);
    await press(byTestId(tree, ctaId)[0]);
    // The form is on screen, on the right tab, with saving off.
    expect(byTestId(tree, 'cropData.tab.diary_activity')).toHaveLength(0);
    expect(tree.root.findByType(AdminAddFarmRecordScreen).props.initialTab).toBe(formTab);
    const expectedSave = { Diary: 'farmrec.add.diary.save', Plant: 'farmrec.add.plant.save', Livestock: 'x', Assets: 'farmrec.add.assets.save' }[formTab];
    if (formTab === 'Livestock') expect(allText(tree)).toContain('Step 1: Basic Information');
    // The Diary Save is real and this admin holds admin.diary_taxonomy.manage, so it is on and carries no note.
    else if (formTab === 'Diary') expect(byTestId(tree, expectedSave)[0]!.props.accessibilityState).toEqual({ disabled: false });
    else expect(byTestId(tree, expectedSave)[0]!.props.disabled).toBe(true);
    // The note sits under Save: for Livestock that is the last (fifth) step, so it is not on step 1.
    if (formTab === 'Diary') expect(allText(tree)).not.toContain(t('wiringFarmers.records.saveUnavailable'));
    else if (formTab !== 'Livestock') expect(allText(tree)).toContain(t('wiringFarmers.records.saveUnavailable'));
    // Form Back (header arrow).
    const back = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Back');
    await press(back[0]);
    expect(selectedPills(tree)).toEqual([`cropData.tab.${segment}`]);
  });

  it('with admin.catalog_options.manage too, each shortcut still opens the form beside the master-list + Add', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ProduceControlFlow can={makeCan([...ALL_PERMISSIONS, CATALOG])} initialScreen="cropData" onBack={() => undefined} />);
    });
    for (const [segment, ctaId, formTab] of [
      ['plants', 'cropData.cta.plantCrop', 'Plant'],
      ['livestock', 'cropData.cta.registerAnimal', 'Livestock'],
      ['assets', 'cropData.cta.registerAsset', 'Assets'],
    ] as const) {
      await press(byTestId(tree, `cropData.tab.${segment}`)[0]);
      expect(byTestId(tree, 'cropData.cta.addCatalogOption')).toHaveLength(1);
      await press(byTestId(tree, ctaId)[0]);
      expect(tree.root.findByType(AdminAddFarmRecordScreen).props.initialTab).toBe(formTab);
      const back = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Back');
      await press(back[0]);
      expect(selectedPills(tree)).toEqual([`cropData.tab.${segment}`]);
    }
  });

  it('the Android hardware back from the form also returns to Farm Data on the same tab', async () => {
    const tree = await mountFlow();
    await press(byTestId(tree, 'cropData.tab.livestock')[0]);
    await press(byTestId(tree, 'cropData.cta.registerAnimal')[0]);
    const latest = rn.backListeners[rn.backListeners.length - 1]!;
    let handled = false;
    await act(async () => {
      handled = latest();
    });
    expect(handled).toBe(true);
    expect(selectedPills(tree)).toEqual(['cropData.tab.livestock']);
  });
});

describe('new CTA keys', () => {
  it.each(NEW_KEYS)('%s exists in en.json and ta.json', (key) => {
    expect((en as Record<string, string>)[key]).toBeTruthy();
    expect((ta as Record<string, string>)[key]).toBeTruthy();
  });
});
