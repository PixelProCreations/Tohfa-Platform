/**
 * The diary lists show FARM entries (livestock, farm maintenance) honestly.
 *
 * A diary entry is either CROP work (one field + one growing crop, as before)
 * or FARM work: no crop at all, and a field only when the farmer picked one
 * ("whole farm" otherwise). The server's day list and calendar now include
 * FARM entries with `farmCropId: null` and possibly `plotId: null`, plus
 * server-resolved `cropName` / `plotName` display names.
 *
 * Every place the farmer app lists diary entries must therefore:
 *  - show "Farm" where the crop name would be, for an entry with no crop;
 *  - show the attached field's name, or "Whole farm" when there is none;
 *  - prefer the server's `cropName` / `plotName`, falling back to the
 *    client-side lookups (older servers send neither);
 *  - never print "null", "undefined" or a blank, and never call the
 *    per-plot crop lookup with a null plot;
 *  - keep CROP entries exactly as before.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  ImageBackground: 'ImageBackground',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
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
  appAlert: () => undefined,
  Button: 'Button',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  Skeleton: 'Skeleton',
  SkeletonScreen: 'SkeletonScreen',
}));

const cropsApi = vi.hoisted(() => ({
  getFarmCrop: vi.fn(),
  listCropMilestones: vi.fn(),
  getNpkContribution: vi.fn(),
}));
vi.mock('../api/crops', () => cropsApi);

const diaryApi = vi.hoisted(() => ({
  listDiaryPlots: vi.fn(),
  listActiveCrops: vi.fn(),
  getDiaryTaxonomy: vi.fn(),
  listDiaryEntries: vi.fn(),
  getDiaryCalendar: vi.fn(),
}));
vi.mock('../api/farmDiary', () => diaryApi);

const farmsApi = vi.hoisted(() => ({ getFarms: vi.fn() }));
vi.mock('../api/farms', () => farmsApi);

const workforceApi = vi.hoisted(() => ({ getMyWorkforceCropHoursSummary: vi.fn() }));
vi.mock('../api/workforce', () => workforceApi);

const inputsLoader = vi.hoisted(() => ({ loadInputApplications: vi.fn() }));
vi.mock('../screens/farm/crops/inputApplications', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, loadInputApplications: inputsLoader.loadInputApplications };
});

import { FarmDiaryScreen } from '../screens/farm/diary/FarmDiaryScreen';
import { DiaryCalendarScreen } from '../screens/farm/diary/DiaryCalendarScreen';
import { resolveDiaryEntry } from '../screens/farm/diary/diaryLookups';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse } from '../api/crops';
import type {
  DiaryCategory,
  DiaryEntrySummary,
  DiarySubActivity,
  DiaryTaxonomy,
} from '../api/farmDiary';
import { setLocale, t } from '../../../i18n/farmer';

const PLOT_NORTH = 'plot-north';
const PLOT_SOUTH = 'plot-south';
const FC_BEANS = 'fc-beans';
const FC_CARROT = 'fc-carrot';
const TODAY = '2026-12-07';
const LOGGED_AT = '2026-12-07T03:30:00.000Z';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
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

/** Every rendered <Text>, flattened to its string. */
function allTexts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

/** The entry rows' "<category> · <crop>" titles and "<field> · <time>" subtitles. */
function entryTitles(tree: renderer.ReactTestRenderer): string[] {
  const categoryNames = TAXONOMY.categories.map((c) => c.name);
  return allTexts(tree).filter((s) => categoryNames.some((name) => s.startsWith(`${name} · `)));
}

function hasSubtitle(tree: renderer.ReactTestRenderer, field: string): boolean {
  return allTexts(tree).some((s) => s === field || s.startsWith(`${field} · `));
}

function expectNoNullish(tree: renderer.ReactTestRenderer): void {
  for (const s of allTexts(tree)) {
    expect(s).not.toMatch(/\bnull\b/);
    expect(s).not.toMatch(/\bundefined\b/);
  }
  for (const title of entryTitles(tree)) {
    // "<category> · " with nothing after it would be a blank crop name.
    expect(title.trim().endsWith('·')).toBe(false);
  }
}

function sub(key: string, name: string): DiarySubActivity {
  return { key, categoryKey: key.split('.')[0] ?? key, name, nameTa: null, sortOrder: 1, isActive: true };
}

function category(
  key: string,
  name: string,
  sortOrder: number,
  appliesTo: 'CROP' | 'FARM',
  subActivities: DiarySubActivity[],
): DiaryCategory {
  return { key, name, nameTa: null, iconKey: null, sortOrder, isActive: true, appliesTo, subActivities };
}

const TAXONOMY: DiaryTaxonomy = {
  categories: [
    category('water_mgmt', 'Water Management', 1, 'CROP', [sub('water_mgmt.irrigation', 'Irrigation')]),
    category('livestock', 'Livestock Care', 2, 'FARM', [sub('livestock.feeding', 'Feeding')]),
    category('maintenance', 'Farm Maintenance', 3, 'FARM', [sub('maintenance.fencing', 'Fencing')]),
  ],
};

let seq = 0;
function entry(overrides: Partial<DiaryEntrySummary>): DiaryEntrySummary {
  seq += 1;
  return {
    id: `e-${seq}`,
    plotId: PLOT_NORTH,
    farmCropId: FC_BEANS,
    categoryKey: 'water_mgmt',
    subActivityKey: 'water_mgmt.irrigation',
    minutes: 30,
    notes: null,
    activityOn: TODAY,
    loggedAt: LOGGED_AT,
    totalLabourCostPaise: 0,
    createdAt: LOGGED_AT,
    updatedAt: null,
    workerCount: 0,
    photoCount: 0,
    ...overrides,
  };
}

/**
 * One day of the diary:
 *  - a CROP entry from an older server (no display names, no appliesTo);
 *  - a whole-farm FARM entry (no plot, no crop);
 *  - a FARM entry on a field, with the server's plotName;
 *  - a FARM entry on a field from a server that did not send plotName.
 */
function dayEntries(): DiaryEntrySummary[] {
  return [
    entry({ id: 'crop-old', plotId: PLOT_NORTH, farmCropId: FC_BEANS }),
    entry({
      id: 'farm-whole',
      plotId: null,
      farmCropId: null,
      plotName: null,
      cropName: null,
      appliesTo: 'FARM',
      categoryKey: 'livestock',
      subActivityKey: 'livestock.feeding',
    }),
    entry({
      id: 'farm-south',
      plotId: PLOT_SOUTH,
      farmCropId: null,
      plotName: 'South Field',
      cropName: null,
      appliesTo: 'FARM',
      categoryKey: 'maintenance',
      subActivityKey: 'maintenance.fencing',
    }),
  ];
}

function mockDay(items: DiaryEntrySummary[]): void {
  diaryApi.listDiaryEntries.mockResolvedValue({ items, page: { nextCursor: null, hasMore: false } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T08:30:00.000Z'));
  setLocale('en');
  seq = 0;
  for (const fn of [
    ...Object.values(cropsApi),
    ...Object.values(diaryApi),
    ...Object.values(farmsApi),
    ...Object.values(workforceApi),
    ...Object.values(inputsLoader),
  ]) {
    fn.mockReset();
  }
  diaryApi.listDiaryPlots.mockResolvedValue([
    { id: PLOT_NORTH, name: 'North Terrace', areaAcres: 1 },
    { id: PLOT_SOUTH, name: 'South Field', areaAcres: 2 },
  ]);
  diaryApi.getDiaryTaxonomy.mockResolvedValue(TAXONOMY);
  diaryApi.getDiaryCalendar.mockResolvedValue({ month: '2026-12', days: [{ date: TODAY, entryCount: 3 }] });
  diaryApi.listActiveCrops.mockImplementation(async (plotId: string) => {
    if (plotId === PLOT_NORTH) return [{ id: FC_BEANS, cropName: 'Beans', plantedOn: null }];
    if (plotId === PLOT_SOUTH) return [{ id: FC_CARROT, cropName: 'Carrot', plantedOn: null }];
    throw new Error(`unexpected plot ${String(plotId)}`);
  });
  mockDay(dayEntries());
});

afterEach(() => {
  setLocale('en');
  vi.useRealTimers();
});

// ─────────────────────────────────────────────
// Unit: resolveDiaryEntry
// ─────────────────────────────────────────────

describe('resolveDiaryEntry — FARM entries and null ids', () => {
  const ref = {
    plotNameById: new Map([
      [PLOT_NORTH, 'North Terrace'],
      [PLOT_SOUTH, 'South Field'],
    ]),
    categoryByKey: new Map(TAXONOMY.categories.map((c) => [c.key, c])),
    subActivityByKey: new Map(TAXONOMY.categories.flatMap((c) => c.subActivities.map((s) => [s.key, s] as const))),
  };
  const cropNames = new Map([[FC_BEANS, 'Beans']]);

  it('a whole-farm entry (no plot, no crop) reads "Farm" / "Whole farm"', () => {
    const r = resolveDiaryEntry(
      entry({ plotId: null, farmCropId: null, appliesTo: 'FARM', categoryKey: 'livestock' }),
      ref,
      cropNames,
    );
    expect(r.cropName).toBe(t('farmer.farmDiary.farmEntry'));
    expect(r.plotName).toBe(t('farmer.farmDiary.wholeFarm'));
    expect(r.categoryName).toBe('Livestock Care');
  });

  it('a FARM entry on a field shows that field, from the server or the plot lookup', () => {
    const fromServer = resolveDiaryEntry(
      entry({ plotId: PLOT_SOUTH, farmCropId: null, plotName: 'South Field (server)', cropName: null }),
      ref,
      cropNames,
    );
    expect(fromServer.cropName).toBe(t('farmer.farmDiary.farmEntry'));
    expect(fromServer.plotName).toBe('South Field (server)');

    const fromLookup = resolveDiaryEntry(entry({ plotId: PLOT_SOUTH, farmCropId: null }), ref, cropNames);
    expect(fromLookup.cropName).toBe(t('farmer.farmDiary.farmEntry'));
    expect(fromLookup.plotName).toBe('South Field');
  });

  it('a FARM entry is "Farm" even when appliesTo is missing (null crop id alone decides)', () => {
    const r = resolveDiaryEntry(entry({ plotId: null, farmCropId: null }), ref, cropNames);
    expect(r.cropName).toBe(t('farmer.farmDiary.farmEntry'));
    expect(r.plotName).toBe(t('farmer.farmDiary.wholeFarm'));
  });

  it('a CROP entry prefers the server display names over the lookups', () => {
    const r = resolveDiaryEntry(
      entry({ plotId: PLOT_NORTH, farmCropId: FC_BEANS, cropName: 'Beans (server)', plotName: 'North (server)' }),
      ref,
      cropNames,
    );
    expect(r.cropName).toBe('Beans (server)');
    expect(r.plotName).toBe('North (server)');
  });

  it('a CROP entry from an older server resolves through the lookups, exactly as before', () => {
    const r = resolveDiaryEntry(entry({ plotId: PLOT_NORTH, farmCropId: FC_BEANS }), ref, cropNames);
    expect(r.cropName).toBe('Beans');
    expect(r.plotName).toBe('North Terrace');
    expect(r.categoryName).toBe('Water Management');
    expect(r.subActivityName).toBe('Irrigation');
  });

  it('blank or unknown names fall back to a label, never "null"/"undefined"/blank', () => {
    const r = resolveDiaryEntry(
      entry({ plotId: 'plot-gone', farmCropId: 'fc-gone', cropName: '', plotName: '   ', categoryKey: 'gone' }),
      ref,
      cropNames,
    );
    for (const value of [r.cropName, r.plotName, r.categoryName]) {
      expect(value.trim()).not.toBe('');
      expect(value).not.toMatch(/null|undefined/);
    }
    // The unknown crop is still a crop, not a FARM entry.
    expect(r.cropName).not.toBe(t('farmer.farmDiary.farmEntry'));
    expect(r.plotName).not.toBe(t('farmer.farmDiary.wholeFarm'));
  });

  it('the Farm / Whole farm labels follow the app language', () => {
    setLocale('ta');
    const r = resolveDiaryEntry(entry({ plotId: null, farmCropId: null }), ref, cropNames);
    expect(r.cropName).toBe(t('farmer.farmDiary.farmEntry'));
    expect(r.plotName).toBe(t('farmer.farmDiary.wholeFarm'));
    expect(r.cropName).not.toBe('Farm');
  });
});

// ─────────────────────────────────────────────
// Farm Diary (day list)
// ─────────────────────────────────────────────

/** The option rows of the modal whose title is `modalTitle`. */
function modalOptions(tree: renderer.ReactTestRenderer, modalTitle: string): ReactTestInstance[] {
  const modal = tree.root
    .findAll((n) => (n.type as unknown) === 'Modal')
    .find((m) => m.findAll((n) => (n.type as unknown) === 'Text').some((n) => textOf(n) === modalTitle));
  expect(modal).toBeDefined();
  return modal!.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && typeof n.props.onPress === 'function' && textOf(n) !== '',
  );
}

async function pick(tree: renderer.ReactTestRenderer, modalTitle: string, label: string): Promise<void> {
  const option = modalOptions(tree, modalTitle).find((o) => textOf(o) === label);
  expect(option, `option "${label}" in "${modalTitle}"`).toBeDefined();
  await act(async () => {
    option!.props.onPress();
  });
  await flush();
}

describe('FarmDiaryScreen — FARM entries in the day list', () => {
  it('renders "Farm" for a farm entry, "Whole farm" without a field, and the field name with one', async () => {
    const tree = await render(<FarmDiaryScreen />);
    const titles = entryTitles(tree);
    expect(titles).toContain('Water Management · Beans');
    expect(titles).toContain(`Livestock Care · ${t('farmer.farmDiary.farmEntry')}`);
    expect(titles).toContain(`Farm Maintenance · ${t('farmer.farmDiary.farmEntry')}`);
    expect(hasSubtitle(tree, t('farmer.farmDiary.wholeFarm'))).toBe(true);
    expect(hasSubtitle(tree, 'South Field')).toBe(true);
    expect(hasSubtitle(tree, 'North Terrace')).toBe(true);
    expectNoNullish(tree);
  });

  it('a CROP entry still renders exactly as before', async () => {
    mockDay([entry({ id: 'crop-only', plotId: PLOT_NORTH, farmCropId: FC_BEANS })]);
    const tree = await render(<FarmDiaryScreen />);
    expect(entryTitles(tree)).toEqual(['Water Management · Beans']);
    expect(hasSubtitle(tree, 'North Terrace')).toBe(true);
    // "Whole farm" is now also an option of the field filter, so it appears once as that option and never as an entry subtitle.
    expect(allTexts(tree).filter((x) => x === t('farmer.farmDiary.wholeFarm'))).toHaveLength(1);
  });

  it('never asks for the active crops of a null plot, nor of a plot with only farm entries', async () => {
    await render(<FarmDiaryScreen />);
    const plotsAsked = diaryApi.listActiveCrops.mock.calls.map((c) => c[0]);
    expect(plotsAsked).not.toContain(null);
    expect(plotsAsked).not.toContain(undefined);
    expect(plotsAsked).toEqual([PLOT_NORTH]);
  });

  it('"fields covered" counts real fields only, not the whole-farm entry', async () => {
    const tree = await render(<FarmDiaryScreen />);
    const label = tree.root.find(
      (n) => (n.type as unknown) === 'Text' && textOf(n) === t('farmer.farmDiary.list.statFieldsCovered'),
    );
    const card = label.parent!;
    const values = card.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
    expect(values[0]).toBe('2');
  });

  it('the crop filter always offers "Farm activities" and narrows the list to farm entries', async () => {
    const tree = await render(<FarmDiaryScreen />);
    const cropModal = t('farmer.farmDiary.list.selectCropModalTitle');
    const labels = modalOptions(tree, cropModal).map((o) => textOf(o));
    expect(labels).toContain(t('farmer.farmDiary.list.farmActivities'));
    expect(labels).toContain('Beans');
    // Farm entries are not a "crop": no plain "Farm" crop name is listed beside the real crops.
    expect(labels).not.toContain(t('farmer.farmDiary.farmEntry'));
    // "Farm activities" sits right under "All crops".
    expect(labels.indexOf(t('farmer.farmDiary.list.farmActivities'))).toBe(labels.indexOf(t('farmer.farmDiary.list.allCrops')) + 1);
    for (const l of labels) expect(l).not.toMatch(/null|undefined/);

    await pick(tree, cropModal, t('farmer.farmDiary.list.farmActivities'));
    expect(entryTitles(tree).sort()).toEqual(
      [`Farm Maintenance · ${t('farmer.farmDiary.farmEntry')}`, `Livestock Care · ${t('farmer.farmDiary.farmEntry')}`].sort(),
    );

    await pick(tree, cropModal, 'Beans');
    expect(entryTitles(tree)).toEqual(['Water Management · Beans']);
  });

  it('the field filter copes with null plots: a field shows only its entries, the whole-farm entry only under "All fields"', async () => {
    const tree = await render(<FarmDiaryScreen />);
    const fieldModal = t('farmer.farmDiary.common.selectFieldModalTitle');

    await pick(tree, fieldModal, 'South Field');
    expect(entryTitles(tree)).toEqual([`Farm Maintenance · ${t('farmer.farmDiary.farmEntry')}`]);

    await pick(tree, fieldModal, t('farmer.farmDiary.common.allFields'));
    expect(entryTitles(tree)).toHaveLength(3);
    expectNoNullish(tree);
  });

  it('the field filter has "Whole farm" right under "All fields" and shows only entries with no field', async () => {
    const tree = await render(<FarmDiaryScreen />);
    const fieldModal = t('farmer.farmDiary.common.selectFieldModalTitle');
    const labels = modalOptions(tree, fieldModal).map((o) => textOf(o));
    expect(labels.indexOf(t('farmer.farmDiary.wholeFarm'))).toBe(labels.indexOf(t('farmer.farmDiary.common.allFields')) + 1);

    await pick(tree, fieldModal, t('farmer.farmDiary.wholeFarm'));
    expect(entryTitles(tree)).toEqual([`Livestock Care · ${t('farmer.farmDiary.farmEntry')}`]);
    expectNoNullish(tree);

    await pick(tree, fieldModal, t('farmer.farmDiary.common.allFields'));
    expect(entryTitles(tree)).toHaveLength(3);
  });
});

// ─────────────────────────────────────────────
// Diary Calendar (selected day's entries)
// ─────────────────────────────────────────────

describe('DiaryCalendarScreen — FARM entries for the selected day', () => {
  it('renders "Farm" / "Whole farm" / the field name, and CROP rows as before', async () => {
    const tree = await render(<DiaryCalendarScreen />);
    const titles = entryTitles(tree);
    expect(titles).toContain('Water Management · Beans');
    expect(titles).toContain(`Livestock Care · ${t('farmer.farmDiary.farmEntry')}`);
    expect(titles).toContain(`Farm Maintenance · ${t('farmer.farmDiary.farmEntry')}`);
    expect(hasSubtitle(tree, t('farmer.farmDiary.wholeFarm'))).toBe(true);
    expect(hasSubtitle(tree, 'South Field')).toBe(true);
    expect(hasSubtitle(tree, 'North Terrace')).toBe(true);
    expectNoNullish(tree);
    expect(diaryApi.listActiveCrops.mock.calls.map((c) => c[0])).not.toContain(null);
  });

  it('a CROP-only day renders exactly as before', async () => {
    mockDay([entry({ id: 'crop-only', plotId: PLOT_NORTH, farmCropId: FC_BEANS })]);
    const tree = await render(<DiaryCalendarScreen />);
    expect(entryTitles(tree)).toEqual(['Water Management · Beans']);
    expect(hasSubtitle(tree, 'North Terrace')).toBe(true);
  });
});

// ─────────────────────────────────────────────
// Crop Detail "Recent diary entries"
// ─────────────────────────────────────────────

function farmCrop(): FarmCropResponse {
  return {
    id: FC_BEANS,
    plotId: PLOT_NORTH,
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
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: null,
  } as FarmCropResponse;
}

function cropItem(): CropItem {
  return {
    id: FC_BEANS,
    name: 'Beans',
    variety: 'French Bush',
    cropType: 'custom',
    zone: 'North Terrace',
    zoneShort: 'North Terrace',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
    cropStatus: 'GROWING',
  } as CropItem;
}

describe('CropDetailScreen — Recent diary never lists a FARM entry on the crop\'s field', () => {
  it('a farm entry on the same plot is not counted or shown as this crop\'s diary', async () => {
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop());
    cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 0, completedCount: 0, progressPct: 0 });
    cropsApi.getNpkContribution.mockResolvedValue({
      farmCropId: FC_BEANS,
      totalInputsCount: 0,
      totalQuantityKg: 0,
      totalNitrogenKg: 0,
      totalPhosphorusKg: 0,
      totalPotassiumKg: 0,
      totalCostInr: '0.00',
    });
    inputsLoader.loadInputApplications.mockResolvedValue({ applications: [], reminders: [], complete: true, partial: false });
    workforceApi.getMyWorkforceCropHoursSummary.mockResolvedValue({
      totalCostPaise: 0,
      hoursLogged: 0,
      workersInvolved: 0,
      avgRatePaise: 0,
    });
    farmsApi.getFarms.mockResolvedValue([{ id: 'farm-1' }]);
    mockDay([
      entry({ id: 'crop-beans', plotId: PLOT_NORTH, farmCropId: FC_BEANS }),
      entry({
        id: 'farm-north',
        plotId: PLOT_NORTH,
        farmCropId: null,
        appliesTo: 'FARM',
        plotName: 'North Terrace',
        categoryKey: 'maintenance',
        subActivityKey: 'maintenance.fencing',
      }),
    ]);

    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const texts = allTexts(tree);
    expect(texts).toContain('Irrigation');
    expect(texts).not.toContain('Fencing');
    expectNoNullish(tree);
  });
});
