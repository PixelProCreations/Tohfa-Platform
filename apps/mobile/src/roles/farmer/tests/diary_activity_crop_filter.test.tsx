/**
 * New Diary Entry offers only the activities that fit the chosen crop.
 *
 * Admins may link a diary sub-activity to specific crops (`cropIds`, crop_master
 * ids). Linked => only those crops offer it; no links (`[]`, or the field
 * missing on an older server) => every crop offers it.
 *
 * Step 1 always hands the picked farm crop's id forward (`activeFarmCropId`);
 * Step 2 resolves its crop_master id with getFarmCrop and filters the grid.
 * When the crop cannot be resolved only unrestricted activities are offered —
 * a restricted activity must never be reachable by accident. The server also
 * rejects a crop/activity mismatch with a 422, which Step 3 shows in its
 * normal save-error banner while keeping the form.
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
import { renderDiaryRoute } from '../routes/diaryRoutes';
import type { FarmerRouteContext } from '../routes/types';
import type { DiarySubActivity, DiaryTaxonomy } from '../api/farmDiary';
import { ApiError } from '../../../shell/api/client';
import { setLocale, t } from '../../../i18n/farmer';

const FC_BEANS = 'fc-beans';
const FC_CARROT = 'fc-carrot';
const CM_BEANS = 'cm-beans';
const CM_CARROT = 'cm-carrot';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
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

function sub(key: string, name: string, cropIds?: string[]): DiarySubActivity {
  const base = { key, categoryKey: key.split('.')[0] ?? key, name, nameTa: null, sortOrder: 1, isActive: true };
  return cropIds === undefined ? base : { ...base, cropIds };
}

function category(key: string, name: string, sortOrder: number, subActivities: DiarySubActivity[]) {
  return { key, name, nameTa: null, iconKey: null, sortOrder, isActive: true, subActivities };
}

/**
 *  - Water: Irrigation is for every crop (`[]`).
 *  - Pest: Scouting has no `cropIds` at all (older server); Bean-beetle spray
 *    is Beans-only.
 *  - Staking: only Beans activities -> no tile for Carrot.
 *  - Misc: no activities at all (admin has not added any yet) -> the existing
 *    "no sub-activities" empty state, as before this change.
 */
const TAXONOMY: DiaryTaxonomy = {
  categories: [
    category('water_mgmt', 'Water Management', 1, [sub('water_mgmt.irrigation', 'Irrigation', [])]),
    category('pest_mgmt', 'Pest Management', 2, [
      sub('pest_mgmt.scouting', 'Pest scouting'),
      sub('pest_mgmt.bean_beetle_spray', 'Bean beetle spray', [CM_BEANS]),
    ]),
    category('staking', 'Staking', 3, [sub('staking.pole_staking', 'Pole staking', [CM_BEANS])]),
    category('misc', 'Miscellaneous', 4, []),
  ],
};

const CATEGORY_NAMES = TAXONOMY.categories.map((c) => c.name);

function farmCropFor(id: string) {
  return { id, cropMasterId: id === FC_BEANS ? CM_BEANS : CM_CARROT, cropName: id === FC_BEANS ? 'Beans' : 'Carrot' };
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === label,
  );

/** Category tile names, in render order. */
function tiles(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        CATEGORY_NAMES.includes(n.props.accessibilityLabel as string),
    )
    .map((n) => n.props.accessibilityLabel as string);
}

function radios(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityRole === 'radio',
  );
}

/** Sub-activity names listed under the selected category. */
function activities(tree: renderer.ReactTestRenderer): string[] {
  return radios(tree).map((n) => textOf(n));
}

function checkedActivity(tree: renderer.ReactTestRenderer): string | null {
  const checked = radios(tree).filter((n) => (n.props.accessibilityState as { checked: boolean }).checked);
  return checked.length === 0 ? null : textOf(checked[0]!);
}

async function press(tree: renderer.ReactTestRenderer, label: string): Promise<void> {
  const [node] = byLabel(tree, label);
  expect(node, `no button labelled ${label}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}

async function pressActivity(tree: renderer.ReactTestRenderer, name: string): Promise<void> {
  const node = radios(tree).find((n) => textOf(n) === name);
  expect(node, `no activity ${name}`).toBeDefined();
  await act(async () => {
    (node!.props.onPress as () => void)();
  });
  await flush();
}

function nextButton(tree: renderer.ReactTestRenderer): ReactTestInstance {
  const [node] = byLabel(tree, t('farmer.farmDiary.newEntry.step2.proceedLabel'));
  expect(node).toBeDefined();
  return node!;
}

/** Every activity offered for a crop, across all its visible categories. */
async function allOfferedActivities(tree: renderer.ReactTestRenderer): Promise<string[]> {
  const offered: string[] = [];
  for (const name of tiles(tree)) {
    await press(tree, name);
    offered.push(...activities(tree));
  }
  return offered;
}

beforeEach(() => {
  setLocale('en');
  for (const fn of [...Object.values(cropsApi), ...Object.values(diaryApi)]) fn.mockReset();
  diaryApi.getDiaryTaxonomy.mockResolvedValue(TAXONOMY);
  cropsApi.getFarmCrop.mockImplementation(async (id: string) => farmCropFor(id));
});

describe('Step 2 offers only the activities that fit the chosen crop', () => {
  it('an unrestricted activity (cropIds []) is offered for every crop', async () => {
    for (const farmCropId of [FC_BEANS, FC_CARROT]) {
      const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={farmCropId} />);
      expect(await allOfferedActivities(tree)).toContain('Irrigation');
    }
  });

  it('a linked activity is offered only for its crop and hidden for others', async () => {
    const beans = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_BEANS} />);
    expect(cropsApi.getFarmCrop).toHaveBeenCalledWith(FC_BEANS, expect.anything());
    expect(await allOfferedActivities(beans)).toEqual([
      'Irrigation',
      'Pest scouting',
      'Bean beetle spray',
      'Pole staking',
    ]);

    const carrot = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} />);
    const offered = await allOfferedActivities(carrot);
    expect(offered).toEqual(['Irrigation', 'Pest scouting']);
    expect(offered).not.toContain('Bean beetle spray');
  });

  it('a sub-activity without the cropIds field (older server) counts as unrestricted', async () => {
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} />);
    await press(tree, 'Pest Management');
    expect(activities(tree)).toEqual(['Pest scouting']);
  });

  it('a category with no activity for the crop has no tile; an admin-empty category keeps its empty state', async () => {
    const carrot = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} />);
    expect(tiles(carrot)).toEqual(['Water Management', 'Pest Management', 'Miscellaneous']);

    const beans = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_BEANS} />);
    expect(tiles(beans)).toEqual(['Water Management', 'Pest Management', 'Staking', 'Miscellaneous']);

    await press(carrot, 'Miscellaneous');
    const empty = carrot.root.findAll((n) => (n.type as unknown) === 'EmptyState');
    expect(empty.map((n) => n.props.title)).toContain(t('farmer.farmDiary.newEntry.step2.noSubActivities'));
  });

  it('a pre-selected category the crop cannot use is not opened', async () => {
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} categoryKey="staking" />);
    expect(tiles(tree)).not.toContain('Staking');
    // Falls back to the first visible category, as for any unknown key.
    expect(activities(tree)).toEqual(['Irrigation']);
    expect(checkedActivity(tree)).toBe('Irrigation');
  });

  it('clears a picked activity the new crop does not allow (category still visible)', async () => {
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_BEANS} onNext={onNext} />);
    await press(tree, 'Pest Management');
    await pressActivity(tree, 'Bean beetle spray');
    expect(checkedActivity(tree)).toBe('Bean beetle spray');

    await act(async () => {
      tree.update(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} onNext={onNext} />);
    });
    await flush();

    expect(activities(tree)).toEqual(['Pest scouting']);
    expect(checkedActivity(tree)).toBeNull();
    expect(nextButton(tree).props.disabled).toBe(true);
    await act(async () => {
      (nextButton(tree).props.onPress as () => void)();
    });
    expect(onNext).not.toHaveBeenCalled();
  });

  it('clears the selection when the new crop hides the picked category', async () => {
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_BEANS} />);
    await press(tree, 'Staking');
    expect(checkedActivity(tree)).toBe('Pole staking');

    await act(async () => {
      tree.update(<NewFarmDiaryEntryStep2Screen farmCropId={FC_CARROT} />);
    });
    await flush();

    expect(tiles(tree)).not.toContain('Staking');
    expect(radios(tree)).toHaveLength(0);
    expect(nextButton(tree).props.disabled).toBe(true);
  });

  it('crop unknown (lookup fails) -> only unrestricted activities, and the screen still works', async () => {
    cropsApi.getFarmCrop.mockRejectedValue(new Error('offline'));
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryStep2Screen farmCropId={FC_BEANS} onNext={onNext} />);

    expect(tiles(tree)).toEqual(['Water Management', 'Pest Management', 'Miscellaneous']);
    expect(await allOfferedActivities(tree)).toEqual(['Irrigation', 'Pest scouting']);

    await press(tree, 'Water Management');
    expect(nextButton(tree).props.disabled).toBe(false);
    await act(async () => {
      (nextButton(tree).props.onPress as () => void)();
    });
    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ categoryKey: 'water_mgmt', subActivityKey: 'water_mgmt.irrigation' }),
    );
  });

  it('crop unknown (no farm crop id) -> only unrestricted activities, no lookup', async () => {
    const tree = await render(<NewFarmDiaryEntryStep2Screen />);
    expect(cropsApi.getFarmCrop).not.toHaveBeenCalled();
    expect(await allOfferedActivities(tree)).toEqual(['Irrigation', 'Pest scouting']);
  });
});

describe('the chosen crop reaches Step 2', () => {
  it('Step 1 hands the picked farm crop id forward even when it is the only crop', async () => {
    diaryApi.listDiaryPlots.mockResolvedValue([{ id: 'plot-1', name: 'Upper terrace', areaAcres: 1 }]);
    diaryApi.listActiveCrops.mockResolvedValue([{ id: FC_CARROT, cropName: 'Carrot', plantedOn: null }]);
    const onNext = vi.fn();
    const tree = await render(<NewFarmDiaryEntryScreen onNext={onNext} />);

    const [next] = byLabel(tree, t('farmer.farmDiary.newEntry.step1.proceedLabel'));
    expect(next).toBeDefined();
    expect(next!.props.disabled).toBe(false);
    await act(async () => {
      (next!.props.onPress as () => void)();
    });

    expect(onNext).toHaveBeenCalledTimes(1);
    const data = onNext.mock.calls[0]![0] as Record<string, unknown>;
    expect(data['activeFarmCropId']).toBe(FC_CARROT);
    // T5: Step 1 always sends farmCropId forward as well, even for a single crop.
    expect(data['farmCropId']).toBe(FC_CARROT);
    expect(diaryApi.listActiveCrops).toHaveBeenCalledWith('plot-1', expect.anything());
  });

  it('the route passes it from Step 1 to Step 2', () => {
    const navigate = vi.fn();
    const ctx = (screen: string, params: Record<string, unknown>) =>
      ({
        screen,
        params,
        navigate,
        goBack: vi.fn(),
        nav: {},
        selections: { selectedCrop: null },
      }) as unknown as FarmerRouteContext;

    const step1 = renderDiaryRoute(ctx('NewFarmDiaryEntry', {}));
    (step1!.props.onNext as (d: Record<string, unknown>) => void)({
      plotId: 'plot-1',
      plotName: 'Upper terrace',
      activeFarmCropId: FC_CARROT,
      cropName: 'Carrot',
      date: 'today',
    });
    const [screen, params] = navigate.mock.calls[0] as [string, Record<string, unknown>];
    expect(screen).toBe('NewFarmDiaryEntryStep2');
    expect(params['activeFarmCropId']).toBe(FC_CARROT);

    const step2 = renderDiaryRoute(ctx('NewFarmDiaryEntryStep2', params));
    expect(step2!.props.farmCropId).toBe(FC_CARROT);
  });
});

describe('Step 3: the server rejects an activity the crop does not allow', () => {
  it('a 422 shows the save-error banner and keeps the form', async () => {
    const detail = 'Bean beetle spray is not available for Carrot.';
    diaryApi.createDiaryEntry.mockRejectedValue(
      new ApiError({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'DIARY_ACTIVITY_NOT_ALLOWED_FOR_CROP',
        detail,
      } as never),
    );
    const onSave = vi.fn();
    const onDone = vi.fn();
    const tree = await render(
      <NewFarmDiaryEntryStep3Screen
        plotId="plot-1"
        farmCropId={FC_CARROT}
        categoryKey="pest_mgmt"
        subActivityKey="pest_mgmt.bean_beetle_spray"
        entryCategory="Pest Management"
        entrySubActivity="Bean beetle spray"
        fieldZone="Upper terrace"
        cropName="Carrot"
        onSave={onSave}
        onDone={onDone}
      />,
    );

    const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
    await act(async () => {
      (minutesInput.props.onChangeText as (v: string) => void)('30');
    });

    await press(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'));

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    const texts = tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
    expect(texts).toContain(detail);
    expect(onSave).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    // The form is still there and can be submitted again.
    const [save] = byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'));
    expect(save).toBeDefined();
    expect(save!.props.disabled).not.toBe(true);
  });
});
