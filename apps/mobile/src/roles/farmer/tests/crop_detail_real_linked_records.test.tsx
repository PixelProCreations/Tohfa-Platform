/**
 * Crop Detail's LINKED RECORDS card, hero photo and hero stat boxes come from
 * the API, never from the carrot fixture.
 *
 * Before this change the screen looked a fixture up by `crop.cropType`; every
 * crop built from the Active/Harvested crop cards has cropType 'custom', so
 * almost every crop fell back to the CARROT preset: "4 of 6 completed · 67% on
 * track", "6 fertigation · 2 pest treatments", "38 h logged · ₹ 6,400 labour",
 * "2 of 5 nutrients running low" and the carrot hero photo, whatever the crop.
 * A HARVESTED crop also showed a negative "Days to harvest" and a "Days old"
 * that kept counting after the harvest.
 *
 * Now each Linked Records figure is the same source its sub-screen reads:
 *  - milestones: GET .../milestones (server completedCount/totalCount/progressPct);
 *  - inputs: loadInputApplications('history', crop), the Inputs Applied loader;
 *  - workforce: GET .../workforce/crop-hours-summary for the farmer's farm;
 *  - NPK: GET .../npk-contribution totals.
 * Loading, failure or missing data is '—', never a sample number.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { format, fromPaise } from '@tohfa/shared-types';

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
import type { FarmCropResponse, FarmCropStatus } from '../api/crops';
import { en, t, type TranslationKey } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

const NO_VALUE = '—';
const FARM_ID = 'farm-1';
const CARROT_UNSPLASH = 'photo-1598170845058-32b9d6a5da37';

/** Phrases that only ever existed in the carrot fixture / preset. */
const CARROT_FIXTURE_TEXT = [
  '4 of 6 completed',
  '6 fertigation · 2 pest treatments',
  '38 h logged · ₹ 6,400 labour',
  '2 of 5 nutrients running low',
];

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  // Let the linked-record loads (started after the crop row) settle.
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  return tree;
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label);

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);

const allText = (tree: renderer.ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => textOf(n))
    .join('\n');

/** The subtitle line of one Linked Records card: its full text minus its title. */
function linkedSubtitle(tree: renderer.ReactTestRenderer, a11yKey: TranslationKey, titleKey: TranslationKey): string {
  const cards = byLabel(tree, t(a11yKey));
  expect(cards).toHaveLength(1);
  const full = textOf(cards[0]!);
  const title = t(titleKey);
  expect(full.startsWith(title)).toBe(true);
  return full.slice(title.length);
}

const milestonesLine = (tree: renderer.ReactTestRenderer) =>
  linkedSubtitle(tree, 'farmer.cropDetail.a11y.viewMilestones', 'farmer.cropDetail.linked.milestones');
const inputsLine = (tree: renderer.ReactTestRenderer) =>
  linkedSubtitle(tree, 'farmer.cropDetail.a11y.viewInputs', 'farmer.cropDetail.linked.inputs');
const workforceLine = (tree: renderer.ReactTestRenderer) =>
  linkedSubtitle(tree, 'farmer.cropDetail.a11y.viewWorkforce', 'farmer.cropDetail.linked.workforce');
const npkLine = (tree: renderer.ReactTestRenderer) =>
  linkedSubtitle(tree, 'farmer.cropDetail.a11y.viewNpk', 'farmer.cropDetail.linked.npk');

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-beans',
    plotId: 'plot-1',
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

function cropItem(overrides: Partial<CropItem> & { cropStatus?: FarmCropStatus } = {}): CropItem {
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
    ...overrides,
  };
}

function inputApp(id: string) {
  return { key: `cropInput:${id}`, kind: 'fertigation', name: id, appliedOn: '2026-07-01' };
}

/** The seeded harvested Beans crop: 6 of 6 milestones, 2 inputs. */
function mockBeans() {
  cropsApi.getFarmCrop.mockResolvedValue(farmCrop());
  cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 6, completedCount: 6, progressPct: 100 });
  cropsApi.getNpkContribution.mockResolvedValue({
    farmCropId: 'crop-beans',
    totalInputsCount: 2,
    totalQuantityKg: 50,
    totalNitrogenKg: 1.5,
    totalPhosphorusKg: 0.75,
    totalPotassiumKg: 2,
    totalCostInr: '900.00',
  });
  inputsLoader.loadInputApplications.mockResolvedValue({
    applications: [inputApp('a'), inputApp('b')],
    reminders: [],
    complete: true,
    partial: false,
  });
  workforceApi.getMyWorkforceCropHoursSummary.mockResolvedValue({
    totalCostPaise: 360_000,
    hoursLogged: 12,
    workersInvolved: 2,
    avgRatePaise: 60_000,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Well after the Beans crop's expected harvest: the old maths went negative here.
  vi.setSystemTime(new Date('2026-12-07T06:00:00.000Z'));
  for (const fn of [
    ...Object.values(cropsApi),
    ...Object.values(diaryApi),
    ...Object.values(farmsApi),
    ...Object.values(workforceApi),
    ...Object.values(inputsLoader),
  ]) {
    fn.mockReset();
  }
  diaryApi.listDiaryPlots.mockResolvedValue([{ id: 'plot-1', name: 'Zone A', areaAcres: 1.5 }]);
  diaryApi.listDiaryEntries.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  farmsApi.getFarms.mockResolvedValue([{ id: FARM_ID }]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Crop Detail Linked Records are the API figures', () => {
  it('a harvested Beans crop shows its own 6 of 6 (100%) milestones and 2 inputs, not the carrot fixture', async () => {
    mockBeans();
    const tree = await render(<CropDetailScreen crop={cropItem({ cropStatus: 'HARVESTED' })} />);

    expect(milestonesLine(tree)).toBe(
      t('farmer.cropDetail.linked.milestonesProgress', { done: 6, total: 6, percent: 100 }),
    );
    expect(inputsLine(tree)).toBe(t('farmer.cropDetail.linked.inputsSummary', { count: 2 }));
    expect(workforceLine(tree)).toBe(
      t('farmer.cropDetail.linked.workforceSummary', { hours: 12, cost: format(fromPaise(360_000)) }),
    );
    expect(npkLine(tree)).toBe(
      t('farmer.cropDetail.linked.npkSummary', {
        nitrogen: t('farmer.npkContribution.amountKg', { amount: '1.5' }),
        phosphorus: t('farmer.npkContribution.amountKg', { amount: '0.75' }),
        potassium: t('farmer.npkContribution.amountKg', { amount: '2' }),
      }),
    );

    const text = allText(tree);
    for (const fixture of CARROT_FIXTURE_TEXT) expect(text).not.toContain(fixture);

    // Each figure is read for THIS crop, from the same source its sub-screen uses.
    expect(cropsApi.listCropMilestones).toHaveBeenCalledWith('crop-beans', expect.anything());
    expect(cropsApi.getNpkContribution).toHaveBeenCalledWith('crop-beans', expect.anything());
    expect(workforceApi.getMyWorkforceCropHoursSummary).toHaveBeenCalledWith(FARM_ID, 'crop-beans');
    expect(inputsLoader.loadInputApplications).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'history', crop: expect.objectContaining({ id: 'crop-beans' }) }),
      expect.anything(),
    );
  });

  it('uses the server counts, not a count of the items it happens to return', async () => {
    mockBeans();
    cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 5, completedCount: 2, progressPct: 40.4 });
    const tree = await render(<CropDetailScreen crop={cropItem({ cropStatus: 'HARVESTED' })} />);
    expect(milestonesLine(tree)).toBe(
      t('farmer.cropDetail.linked.milestonesProgress', { done: 2, total: 5, percent: 40 }),
    );
  });

  it('a GROWING crop shows its own figures too, and a carrot-typed crop does not get carrot fixture numbers', async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(
      farmCrop({ id: 'crop-carrot', cropName: 'Carrot', status: 'GROWING', actualHarvestOn: null, actualYieldKg: null }),
    );
    cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 4, completedCount: 1, progressPct: 25 });
    inputsLoader.loadInputApplications.mockResolvedValue({
      applications: [inputApp('only')],
      reminders: [],
      complete: true,
      partial: false,
    });
    workforceApi.getMyWorkforceCropHoursSummary.mockResolvedValue({
      totalCostPaise: 0,
      hoursLogged: 0,
      workersInvolved: 0,
      avgRatePaise: 0,
    });
    const tree = await render(
      <CropDetailScreen crop={cropItem({ id: 'crop-carrot', name: 'Carrot', cropType: 'carrot' })} />,
    );

    expect(milestonesLine(tree)).toBe(
      t('farmer.cropDetail.linked.milestonesProgress', { done: 1, total: 4, percent: 25 }),
    );
    expect(inputsLine(tree)).toBe(t('farmer.cropDetail.linked.inputsSummaryOne'));
    expect(workforceLine(tree)).toBe(t('farmer.cropDetail.linked.workforceNone'));
    const text = allText(tree);
    for (const fixture of CARROT_FIXTURE_TEXT) expect(text).not.toContain(fixture);
  });

  it('no inputs at all reads as none, not as a sample count', async () => {
    mockBeans();
    inputsLoader.loadInputApplications.mockResolvedValue({ applications: [], reminders: [], complete: true, partial: false });
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(inputsLine(tree)).toBe(t('farmer.cropDetail.linked.inputsNone'));
  });

  it("every figure is '—' when its request fails, and the rest of the screen still renders", async () => {
    mockBeans();
    cropsApi.listCropMilestones.mockRejectedValue(new Error('boom'));
    cropsApi.getNpkContribution.mockRejectedValue(new Error('boom'));
    inputsLoader.loadInputApplications.mockRejectedValue(new Error('boom'));
    workforceApi.getMyWorkforceCropHoursSummary.mockRejectedValue(new Error('boom'));
    const tree = await render(<CropDetailScreen crop={cropItem({ cropStatus: 'HARVESTED' })} />);

    expect(milestonesLine(tree)).toBe(NO_VALUE);
    expect(inputsLine(tree)).toBe(NO_VALUE);
    expect(workforceLine(tree)).toBe(NO_VALUE);
    expect(npkLine(tree)).toBe(NO_VALUE);
    const text = allText(tree);
    for (const fixture of CARROT_FIXTURE_TEXT) expect(text).not.toContain(fixture);
    // The crop itself still renders (title, details, diary card).
    expect(text).toContain(t('farmer.cropDetail.title', { crop: 'Beans', variety: 'French Bush' }));
    expect(text).toContain(t('farmer.cropDetail.section.details'));
    expect(byLabel(tree, t('farmer.cropDetail.a11y.viewDiary'))).toHaveLength(1);
  });

  it("every figure is '—' while it is still loading", async () => {
    mockBeans();
    const never = new Promise<never>(() => undefined);
    cropsApi.listCropMilestones.mockReturnValue(never);
    cropsApi.getNpkContribution.mockReturnValue(never);
    inputsLoader.loadInputApplications.mockReturnValue(never);
    workforceApi.getMyWorkforceCropHoursSummary.mockReturnValue(never);
    const tree = await render(<CropDetailScreen crop={cropItem()} />);

    expect(milestonesLine(tree)).toBe(NO_VALUE);
    expect(inputsLine(tree)).toBe(NO_VALUE);
    expect(workforceLine(tree)).toBe(NO_VALUE);
    expect(npkLine(tree)).toBe(NO_VALUE);
  });

  it("an incomplete inputs history (some pest logs missing) is '—', not an undercount", async () => {
    mockBeans();
    inputsLoader.loadInputApplications.mockResolvedValue({
      applications: [inputApp('a')],
      reminders: [],
      complete: true,
      partial: true,
    });
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(inputsLine(tree)).toBe(NO_VALUE);
  });

  it("workforce is '—' when the farmer has no farm to read labour from", async () => {
    mockBeans();
    farmsApi.getFarms.mockResolvedValue([]);
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(workforceLine(tree)).toBe(NO_VALUE);
    expect(workforceApi.getMyWorkforceCropHoursSummary).not.toHaveBeenCalled();
  });
});

describe('Crop Detail hero photo', () => {
  const imageSources = (tree: renderer.ReactTestRenderer) =>
    tree.root
      .findAll((n) => (n.type as unknown) === 'ImageBackground' || (n.type as unknown) === 'Image')
      .map((n) => n.props.source as unknown);
  /** The crop type's picture (CropThumb draws it with accessibilityRole 'image'). */
  const pictures = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'Image' && n.props.accessibilityRole === 'image');
  const SIGNED = 'https://example.test/beans.png';

  it('BR-263: a crop whose data carries a cropImageUrl shows that picture in the hero thumbnail', async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop({ cropImageUrl: SIGNED }));
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const shown = pictures(tree);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.source).toEqual({ uri: SIGNED });
  });

  it('a Beans crop with no picture shows the empty tile: no bundled stock photo, not the carrot preset', async () => {
    mockBeans();
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    expect(pictures(tree)).toHaveLength(0);
    // Every remaining Image (the hero backdrop) has no source: nothing bundled, nothing remote.
    for (const s of imageSources(tree)) expect(s).toBeUndefined();
    expect(JSON.stringify(imageSources(tree))).not.toContain(CARROT_UNSPLASH);
  });

  it('BR-263: a hero picture that fails to load leaves the empty tile, not a stock photo', async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop({ cropImageUrl: SIGNED }));
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    act(() => {
      pictures(tree)[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(pictures(tree)).toHaveLength(0);
    for (const s of imageSources(tree)) expect(s).toBeUndefined();
  });

  it('a crop with no bundled photo gets the neutral empty placeholder, not another crop\'s picture', async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop({ cropName: 'Kale' }));
    const tree = await render(<CropDetailScreen crop={cropItem({ name: 'Kale' })} />);
    const sources = imageSources(tree);
    for (const s of sources) expect(s).toBeUndefined();
    expect(JSON.stringify(sources)).not.toContain('unsplash');
  });
});

describe('Crop Detail hero stat boxes', () => {
  const statValue = (tree: renderer.ReactTestRenderer, id: string) => {
    const nodes = byTestId(tree, id);
    expect(nodes).toHaveLength(1);
    return textOf(nodes[0]!);
  };

  it('a HARVESTED crop shows "Harvested on <date>" and "Season <n> days", never a negative or growing count', async () => {
    mockBeans();
    const tree = await render(<CropDetailScreen crop={cropItem({ cropStatus: 'HARVESTED' })} />);
    const text = allText(tree);

    expect(statValue(tree, 'cropDetail.stat.first')).toBe('25 Aug 2026');
    expect(statValue(tree, 'cropDetail.stat.second')).toBe('85'); // 1 Jun -> 25 Aug 2026
    expect(text).toContain(t('farmer.cropDetail.stat.harvestedOn'));
    expect(text).toContain(t('farmer.cropDetail.stat.seasonDays'));
    expect(text).not.toContain(t('farmer.cropDetail.stat.daysOld'));
    expect(text).not.toContain(t('farmer.cropDetail.stat.daysToHarvest'));
    expect(statValue(tree, 'cropDetail.stat.second')).not.toMatch(/^-/);
  });

  it("a HARVESTED crop with no recorded harvest date shows '—' rather than a guess", async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop({ actualHarvestOn: null }));
    const tree = await render(<CropDetailScreen crop={cropItem({ cropStatus: 'HARVESTED' })} />);
    expect(statValue(tree, 'cropDetail.stat.first')).toBe(NO_VALUE);
    expect(statValue(tree, 'cropDetail.stat.second')).toBe(NO_VALUE);
  });

  it('a GROWING crop keeps "Days old" and "Days to harvest" exactly as before', async () => {
    mockBeans();
    cropsApi.getFarmCrop.mockResolvedValue(
      farmCrop({
        status: 'GROWING',
        plantedOn: '2026-11-01',
        expectedHarvestOn: '2026-12-27',
        actualHarvestOn: null,
        actualYieldKg: null,
      }),
    );
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const text = allText(tree);

    expect(statValue(tree, 'cropDetail.stat.first')).toBe('36');
    expect(statValue(tree, 'cropDetail.stat.second')).toBe('20');
    expect(text).toContain(t('farmer.cropDetail.stat.daysOld'));
    expect(text).toContain(t('farmer.cropDetail.stat.daysToHarvest'));
    expect(text).not.toContain(t('farmer.cropDetail.stat.harvestedOn'));
  });
});

describe('new Crop Detail strings: en/ta parity', () => {
  const NEW_KEYS = [
    'farmer.cropDetail.linked.inputsNone',
    'farmer.cropDetail.linked.inputsSummaryOne',
    'farmer.cropDetail.linked.inputsSummary',
    'farmer.cropDetail.linked.workforceNone',
    'farmer.cropDetail.linked.workforceSummary',
    'farmer.cropDetail.linked.npkSummary',
    'farmer.cropDetail.stat.harvestedOn',
    'farmer.cropDetail.stat.seasonDays',
  ] as const;

  it.each(NEW_KEYS)('%s exists in en and ta with the same placeholders', (key) => {
    const enValue = (en as Record<string, string>)[key];
    const taValue = (ta as Record<string, string>)[key];
    expect(enValue, `${key} missing in en`).toBeTruthy();
    expect(taValue, `${key} missing in ta`).toBeTruthy();
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    expect(placeholders(taValue!)).toEqual(placeholders(enValue!));
  });

  it.each(NEW_KEYS.filter((k) => k !== 'farmer.cropDetail.linked.npkSummary'))(
    '%s is actually translated (ta differs from en)',
    (key) => {
      expect((ta as Record<string, string>)[key]).not.toBe((en as Record<string, string>)[key]);
    },
  );
});
