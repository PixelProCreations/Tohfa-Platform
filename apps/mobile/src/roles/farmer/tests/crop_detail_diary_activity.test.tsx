/**
 * Crop Detail's "Recent diary entries" rows and the Diary line in LINKED
 * RECORDS describe THIS crop's diary, by the day the work was done.
 *
 * Seen on the emulator (harvested Beans, plot "Upper terrace" shared with a
 * Carrot crop): the rows read "7 Dec · 01:38 PM" (the moment the seed SAVED
 * the row, `loggedAt`) instead of the activity day (`activityOn`, a date-only
 * "YYYY-MM-DD"); the Diary line said "13 logged · last 0d ago" because it
 * counted the whole plot (Beans 5 + Carrot 8) and measured "last" from the
 * save time; and the titles were the raw taxonomy key run through a
 * snake_case formatter ("Weed mgmt.weeding").
 *
 * Now:
 *  - rows show the activity date (date only) and sort newest activity first;
 *  - "last N days ago" is measured from the newest activity date;
 *  - the count is only this crop's entries (every page of the plot's diary,
 *    narrowed by `farmCropId`), and another crop's entries never show;
 *  - titles are the diary taxonomy's sub-activity name (the same lookup the
 *    diary screens use), in Tamil when the taxonomy has `nameTa`, else a
 *    humanised label — never a raw dotted key.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const cropsApi = vi.hoisted(() => ({
  getFarmCrop: vi.fn(),
  listCropMilestones: vi.fn(),
  getNpkContribution: vi.fn(),
}));
vi.mock('../api/crops', () => cropsApi);

const diaryApi = vi.hoisted(() => ({
  listDiaryPlots: vi.fn(),
  listDiaryEntries: vi.fn(),
  getDiaryTaxonomy: vi.fn(),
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

import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import type { CropItem } from '../screens/farm/crops/cropItems';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryEntrySummary, DiaryTaxonomy } from '../api/farmDiary';
import { setLocale, t } from '../../../i18n/farmer';

const BEANS = 'crop-beans';
const CARROT = 'crop-carrot';
const PLOT = 'plot-upper-terrace';
/** What the demo seed does: every row saved "today", whatever day the work was. */
const SEEDED_LOGGED_AT = '2026-12-07T08:08:00.000Z';
/** 21 Aug 2026 -> 7 Dec 2026. */
const DAYS_SINCE_LAST_BEANS_ACTIVITY = 108;

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  return tree;
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label);

/** Every Recent-diary row, in render order, as { title, time }. */
function diaryRows(tree: renderer.ReactTestRenderer): { title: string; time: string; label: string }[] {
  const [prefix = '', suffix = ''] = t('farmer.cropDetail.a11y.diaryEntry', { name: '\u0000' }).split('\u0000');
  return tree.root
    .findAll(
      (n) =>
        (n.type as unknown) === 'TouchableOpacity' &&
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.startsWith(prefix) &&
        n.props.accessibilityLabel.endsWith(suffix) &&
        n.props.accessibilityLabel !== t('farmer.cropDetail.a11y.viewDiary'),
    )
    .map((row) => {
      const texts = row.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
      return { title: texts[0] ?? '', time: texts[1] ?? '', label: row.props.accessibilityLabel as string };
    });
}

/** The Diary card's subtitle in LINKED RECORDS. */
function diaryLine(tree: renderer.ReactTestRenderer): string {
  const cards = byLabel(tree, t('farmer.cropDetail.a11y.viewDiary'));
  expect(cards).toHaveLength(1);
  const full = textOf(cards[0]!);
  const title = t('farmer.cropDetail.linked.diary');
  expect(full.startsWith(title)).toBe(true);
  return full.slice(title.length);
}

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: BEANS,
    plotId: PLOT,
    cropMasterId: 'cm-beans',
    cropName: 'Beans',
    cropNameTa: null,
    cropIconKey: null,
    status: 'HARVESTED',
    plantedOn: '2026-06-01',
    expectedHarvestOn: '2026-08-20',
    actualHarvestOn: '2026-08-25',
    expectedYieldKg: 400,
    actualYieldKg: 380,
    seedVariety: 'French Bush',
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function cropItem(): CropItem {
  return {
    id: BEANS,
    name: 'Beans',
    variety: 'French Bush',
    cropType: 'custom',
    zone: 'Upper terrace',
    zoneShort: 'Upper terrace',
    area: '',
    daysOld: null,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
    cropStatus: 'HARVESTED',
  } as CropItem;
}

let seq = 0;
function entry(farmCropId: string, subActivityKey: string, activityOn: string, loggedAt = SEEDED_LOGGED_AT): DiaryEntrySummary {
  seq += 1;
  return {
    id: `e-${seq}`,
    plotId: PLOT,
    farmCropId,
    categoryKey: subActivityKey.split('.')[0] ?? subActivityKey,
    subActivityKey,
    minutes: 60,
    notes: null,
    activityOn,
    loggedAt,
    totalLabourCostPaise: 0,
    createdAt: loggedAt,
    updatedAt: null,
    workerCount: 0,
    photoCount: 0,
  };
}

/** The seeded Beans diary (5 entries), in the server's activity-desc order. */
function beansEntries(): DiaryEntrySummary[] {
  return [
    entry(BEANS, 'harvesting.harvesting', '2026-08-21'),
    entry(BEANS, 'weed_mgmt.weeding', '2026-07-27'),
    entry(BEANS, 'water_mgmt.irrigation', '2026-07-15'),
    entry(BEANS, 'pest_mgmt.pest_scouting', '2026-07-03'),
    entry(BEANS, 'sowing_planting.seed_sowing', '2026-06-17'),
  ];
}

/** The Carrot crop on the same plot (8 entries), all NEWER than any Beans entry. */
function carrotEntries(): DiaryEntrySummary[] {
  return Array.from({ length: 8 }, (_, i) =>
    entry(CARROT, 'nutrient_mgmt.manure_application', `2026-11-${String(20 - i).padStart(2, '0')}`),
  );
}

function sub(key: string, name: string, nameTa: string | null) {
  return { key, categoryKey: key.split('.')[0] ?? key, name, nameTa, sortOrder: 1, isActive: true };
}

const TAXONOMY: DiaryTaxonomy = {
  categories: [
    {
      key: 'harvesting',
      name: 'Harvesting',
      nameTa: null,
      iconKey: 'tractor_harvest',
      sortOrder: 9,
      isActive: true,
      subActivities: [sub('harvesting.harvesting', 'Harvesting (quantity, method)', 'அறுவடை')],
    },
    {
      key: 'weed_mgmt',
      name: 'Weed Management',
      nameTa: null,
      iconKey: 'shield',
      sortOrder: 5,
      isActive: true,
      subActivities: [sub('weed_mgmt.weeding', 'Weeding (manual/mechanical)', 'களை எடுத்தல்')],
    },
    {
      key: 'water_mgmt',
      name: 'Water Management',
      nameTa: null,
      iconKey: 'water_droplet',
      sortOrder: 4,
      isActive: true,
      // No Tamil name in the taxonomy: Tamil falls back to the English name.
      subActivities: [sub('water_mgmt.irrigation', 'Irrigation (drip/sprinkler/flood)', null)],
    },
  ],
};

function mockCrop() {
  cropsApi.getFarmCrop.mockResolvedValue(farmCrop());
  cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 0, completedCount: 0, progressPct: 0 });
  cropsApi.getNpkContribution.mockResolvedValue({
    farmCropId: BEANS,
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
}

/** The plot's diary as the server pages it: newest activity first, `pageSize` per page. */
function mockPlotDiary(items: DiaryEntrySummary[], pageSize = 4) {
  const sorted = [...items].sort((a, b) => b.activityOn.localeCompare(a.activityOn));
  diaryApi.listDiaryEntries.mockImplementation(async (query: { cursor?: string }) => {
    const start = query.cursor === undefined ? 0 : Number(query.cursor);
    const page = sorted.slice(start, start + pageSize);
    const next = start + pageSize;
    const hasMore = next < sorted.length;
    return { items: page, page: { nextCursor: hasMore ? String(next) : null, hasMore } };
  });
}

const RAW_KEY = /[a-z]+_?[a-z]*\.[a-z_]+/;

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
  diaryApi.listDiaryPlots.mockResolvedValue([{ id: PLOT, name: 'Upper terrace', areaAcres: 1 }]);
  diaryApi.getDiaryTaxonomy.mockResolvedValue(TAXONOMY);
  farmsApi.getFarms.mockResolvedValue([{ id: 'farm-1' }]);
  mockCrop();
});

afterEach(() => {
  setLocale('en');
  vi.useRealTimers();
});

describe('Crop Detail diary: activity date, this crop only, readable names', () => {
  it('rows show the activity date (date only, not the save time) and sort newest activity first', async () => {
    // Saved out of order on one day: the newest SAVE is the oldest activity.
    const items = [
      entry(BEANS, 'weed_mgmt.weeding', '2026-07-27', '2026-12-07T08:00:00.000Z'),
      entry(BEANS, 'harvesting.harvesting', '2026-08-21', '2026-12-07T07:00:00.000Z'),
      entry(BEANS, 'sowing_planting.seed_sowing', '2026-06-17', '2026-12-07T09:00:00.000Z'),
    ];
    diaryApi.listDiaryEntries.mockResolvedValue({ items, page: { nextCursor: null, hasMore: false } });

    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const rows = diaryRows(tree);

    expect(rows.map((r) => r.time)).toEqual(['21 Aug', '27 Jul']);
    for (const row of rows) {
      expect(row.time).not.toContain('7 Dec');
      expect(row.time).not.toMatch(/AM|PM|:/);
    }
  });

  it('"last N days ago" is measured from the newest ACTIVITY date, not the save time', async () => {
    mockPlotDiary(beansEntries());
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(diaryLine(tree)).toBe(
      t('farmer.crops.detail.diarySummary', { count: 5, days: DAYS_SINCE_LAST_BEANS_ACTIVITY }),
    );
  });

  it('counts only this crop when the plot also holds another crop, across every page of the plot diary', async () => {
    mockPlotDiary([...carrotEntries(), ...beansEntries()], 4);
    const tree = await render(<CropDetailScreen crop={cropItem()} />);

    // 13 entries on the plot, 5 of them Beans.
    expect(diaryLine(tree)).toBe(
      t('farmer.crops.detail.diarySummary', { count: 5, days: DAYS_SINCE_LAST_BEANS_ACTIVITY }),
    );
    // Read by the crop's own plot, following the cursor to the end.
    const queries = diaryApi.listDiaryEntries.mock.calls.map((c) => c[0] as { plotId?: string; cursor?: string });
    expect(queries.every((q) => q.plotId === PLOT)).toBe(true);
    expect(queries.map((q) => q.cursor)).toEqual([undefined, '4', '8', '12']);
  });

  it("another crop's entries never appear in this crop's recent list", async () => {
    mockPlotDiary([...carrotEntries(), ...beansEntries()], 4);
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const rows = diaryRows(tree);

    expect(rows.map((r) => r.time)).toEqual(['21 Aug', '27 Jul']);
    for (const row of rows) {
      expect(row.title.toLowerCase()).not.toContain('manure');
      expect(row.time).not.toMatch(/Nov/);
    }
  });

  it('titles are the taxonomy sub-activity name in English, never a raw dotted key', async () => {
    mockPlotDiary(beansEntries());
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const rows = diaryRows(tree);

    expect(rows.map((r) => r.title)).toEqual(['Harvesting (quantity, method)', 'Weeding (manual/mechanical)']);
    expect(rows[0]!.label).toBe(t('farmer.cropDetail.a11y.diaryEntry', { name: 'Harvesting (quantity, method)' }));
    for (const row of rows) {
      expect(row.title).not.toMatch(RAW_KEY);
      expect(row.label).not.toMatch(RAW_KEY);
    }
  });

  it('titles are the taxonomy Tamil name when the app is in Tamil', async () => {
    setLocale('ta');
    mockPlotDiary(beansEntries());
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const rows = diaryRows(tree);

    expect(rows.map((r) => r.title)).toEqual(['அறுவடை', 'களை எடுத்தல்']);
    for (const row of rows) expect(row.title).not.toMatch(RAW_KEY);
  });

  it('a sub-activity with no Tamil name in the taxonomy shows its English name in Tamil, not the key', async () => {
    setLocale('ta');
    diaryApi.listDiaryEntries.mockResolvedValue({
      items: [entry(BEANS, 'water_mgmt.irrigation', '2026-07-15')],
      page: { nextCursor: null, hasMore: false },
    });
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(diaryRows(tree).map((r) => r.title)).toEqual(['Irrigation (drip/sprinkler/flood)']);
  });

  it('falls back to a humanised label when the taxonomy cannot load or does not know the key', async () => {
    diaryApi.getDiaryTaxonomy.mockRejectedValue(new Error('offline'));
    diaryApi.listDiaryEntries.mockResolvedValue({
      items: [entry(BEANS, 'weed_mgmt.weeding', '2026-07-27'), entry(BEANS, 'pest_mgmt.pest_scouting', '2026-07-03')],
      page: { nextCursor: null, hasMore: false },
    });
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const rows = diaryRows(tree);

    expect(rows.map((r) => r.title)).toEqual(['Weeding', 'Pest scouting']);
    for (const row of rows) expect(row.title).not.toMatch(RAW_KEY);
    // The crop itself still loads: a missing taxonomy only degrades the labels.
    expect(diaryLine(tree)).toBe(t('farmer.crops.detail.diarySummary', { count: 2, days: 133 }));
  });

  it('falls back to the save date only when an entry has no activity date', async () => {
    diaryApi.listDiaryEntries.mockResolvedValue({
      items: [entry(BEANS, 'weed_mgmt.weeding', '', '2026-07-30T06:00:00.000Z')],
      page: { nextCursor: null, hasMore: false },
    });
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(diaryRows(tree).map((r) => r.time)).toEqual(['30 Jul']);
  });
});
