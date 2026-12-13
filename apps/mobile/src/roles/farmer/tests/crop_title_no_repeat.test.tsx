/**
 * Owner 2026-12-14: a crop with no seed variety of the farmer's own showed its
 * name twice ("Avocado — Avocado") on Crop Milestones, because the crop item's
 * `variety` fell back to the crop name and the screen built `name — variety`.
 *
 * Now:
 *  - `variety` on the crop view-models is the farmer's OWN seed variety, or ''
 *    when there is none or it only repeats the crop name (case-insensitive);
 *  - every title that joins name and variety shows the name once when there is
 *    no distinct variety ("Avocado"), and "Carrot — Nantes" when there is.
 *
 * The Crop Master's variety (e.g. "TKD.1") is never used: BR-257 hides it from
 * farmers, so it is not on any farmer type and is not consulted here.
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type * as CropsApi from '../api/crops';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  // Dashboard-side modules listen to AppState; the mock must provide it.
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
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
  listCropMilestoneTemplates: vi.fn(),
  updateCropMilestone: vi.fn(),
  getNpkContribution: vi.fn(),
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<typeof CropsApi>()),
  ...cropsApi,
}));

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

import {
  cropDisplayTitle,
  displayVariety,
  toCropItem,
  toHarvestedCropData,
  zoneAndVariety,
  type CropItem,
} from '../screens/farm/crops/cropItems';
import { toActiveCropData } from '../screens/dashboard/ActiveCropsScreen';
import { CropMilestonesScreen } from '../screens/farm/crops/CropMilestonesScreen';
import { CropDetailScreen } from '../screens/farm/crops/CropDetailScreen';
import { t } from '../../../i18n/farmer';

const ZONE: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-avocado',
    plotId: 'plot-1',
    cropMasterId: 'cm-avocado',
    cropName: 'Avocado',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    status: 'GROWING',
    plantedOn: '2026-10-01',
    expectedHarvestOn: '2026-12-30',
    actualHarvestOn: null,
    expectedYieldKg: null,
    actualYieldKg: null,
    seedVariety: null,
    seedCompany: null,
    seedQuantity: null,
    seedQuantityUnit: null,
    seedCostPaise: null,
    expectedGrade: null,
    notes: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function cropItem(overrides: Partial<CropItem> = {}): CropItem {
  return {
    id: 'crop-avocado',
    name: 'Avocado',
    variety: '',
    cropType: 'custom',
    zone: 'Zone A',
    zoneShort: 'Zone A',
    area: '',
    daysOld: 40,
    statusType: 'growing',
    statusDays: null,
    statusText: '',
    accentColor: '',
    ...overrides,
  };
}

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

/** Each <Text> element's joined text, one entry per element. */
function texts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return tree;
}

beforeEach(() => {
  for (const fn of [
    ...Object.values(cropsApi),
    ...Object.values(diaryApi),
    ...Object.values(farmsApi),
    ...Object.values(workforceApi),
    ...Object.values(inputsLoader),
  ]) {
    fn.mockReset();
  }
  cropsApi.listCropMilestones.mockResolvedValue({ items: [], totalCount: 0, completedCount: 0, progressPct: 0 });
  cropsApi.listCropMilestoneTemplates.mockResolvedValue([]);
  // Crop Detail's linked-record figures are not what these tests are about; leave them loading.
  const never = new Promise<never>(() => undefined);
  cropsApi.getNpkContribution.mockReturnValue(never);
  diaryApi.listDiaryPlots.mockResolvedValue([ZONE]);
  diaryApi.listDiaryEntries.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
  farmsApi.getFarms.mockResolvedValue([]);
  inputsLoader.loadInputApplications.mockResolvedValue({ applications: [], reminders: [], complete: true, partial: false });
  workforceApi.getMyWorkforceCropHoursSummary.mockReturnValue(never);
});

describe('owner 2026-12-14: crop titles never repeat the crop name', () => {
  it('owner 2026-12-14: a title with no seed variety shows the crop name once', () => {
    expect(cropDisplayTitle('Avocado', '')).toBe('Avocado');
    expect(cropDisplayTitle('Avocado', null)).toBe('Avocado');
    expect(cropDisplayTitle('Avocado', undefined)).toBe('Avocado');
    expect(cropDisplayTitle('Avocado', '   ')).toBe('Avocado');
  });

  it("owner 2026-12-14: a farmer's own different variety shows as 'Name — Variety'", () => {
    expect(cropDisplayTitle('Carrot', 'Nantes')).toBe(
      t('farmer.crops.calendar.cropTitle', { name: 'Carrot', variety: 'Nantes' }),
    );
    expect(cropDisplayTitle('Carrot', 'Nantes')).toBe('Carrot — Nantes');
  });

  it('owner 2026-12-14: a variety equal to the name (any case) shows the name once', () => {
    expect(cropDisplayTitle('Avocado', 'Avocado')).toBe('Avocado');
    expect(cropDisplayTitle('Avocado', 'avocado ')).toBe('Avocado');
    expect(displayVariety('Avocado', 'AVOCADO')).toBe('');
    expect(displayVariety('Carrot', ' Nantes ')).toBe('Nantes');
  });

  it('owner 2026-12-14: the zone · variety line drops the variety when there is none', () => {
    expect(zoneAndVariety('Zone A', 'Avocado', '')).toBe('Zone A');
    expect(zoneAndVariety('Zone A', 'Avocado', 'Avocado')).toBe('Zone A');
    expect(zoneAndVariety('Zone A', 'Carrot', 'Nantes')).toBe('Zone A · Nantes');
  });

  it("owner 2026-12-14: crop items carry the farmer's own seed variety, or '' — never the crop name", () => {
    expect(toCropItem(farmCrop(), ZONE).variety).toBe('');
    expect(toCropItem(farmCrop({ seedVariety: 'avocado' }), ZONE).variety).toBe('');
    expect(toCropItem(farmCrop({ cropName: 'Carrot', seedVariety: 'Nantes' }), ZONE).variety).toBe('Nantes');

    const harvested = farmCrop({ status: 'HARVESTED', actualHarvestOn: '2026-12-01' });
    expect(toHarvestedCropData(harvested, ZONE).variety).toBe('');
    expect(toHarvestedCropData({ ...harvested, seedVariety: 'Hass' }, ZONE).variety).toBe('Hass');

    expect(toActiveCropData(farmCrop(), ZONE).variety).toBe('');
    expect(toActiveCropData(farmCrop({ seedVariety: 'Hass' }), ZONE).variety).toBe('Hass');
  });

  it('owner 2026-12-14: the Crop Milestones header shows the crop name once and the zone subtitle', async () => {
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop());
    const tree = await render(<CropMilestonesScreen crop={toCropItem(farmCrop(), ZONE)} />);
    const all = texts(tree);

    expect(all.join('\n')).not.toContain('Avocado — Avocado');
    // App bar and banner both carry the title.
    expect(all.filter((s) => s === 'Avocado')).toHaveLength(2);
    expect(all).toContain(t('farmer.cropMilestones.subtitleExpected', { zone: 'Zone A', date: '30 Dec 2026' }));
  });

  it("owner 2026-12-14: the Crop Milestones header still shows a farmer's own variety", async () => {
    const carrot = farmCrop({ cropName: 'Carrot', seedVariety: 'Nantes' });
    cropsApi.getFarmCrop.mockResolvedValue(carrot);
    const tree = await render(<CropMilestonesScreen crop={toCropItem(carrot, ZONE)} />);
    expect(texts(tree).filter((s) => s === 'Carrot — Nantes')).toHaveLength(2);
  });

  it('owner 2026-12-14: the Crop Detail hero shows the name once and no empty variety in the subtitle', async () => {
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop());
    const tree = await render(<CropDetailScreen crop={cropItem()} />);
    const all = texts(tree);
    const joined = all.join('\n');

    expect(joined).not.toContain('Avocado — Avocado');
    expect(all).toContain('Avocado');
    expect(all).toContain('Zone A');
    expect(joined).not.toContain(t('farmer.cropDetail.subtitle', { zone: 'Zone A', variety: 'Avocado' }));
  });

  it("owner 2026-12-14: the Crop Detail hero keeps a farmer's own variety", async () => {
    cropsApi.getFarmCrop.mockResolvedValue(farmCrop({ cropName: 'Carrot', seedVariety: 'Nantes' }));
    const tree = await render(<CropDetailScreen crop={cropItem({ name: 'Carrot', variety: 'Nantes' })} />);
    const all = texts(tree);
    expect(all).toContain('Carrot — Nantes');
    expect(all).toContain(t('farmer.cropDetail.subtitle', { zone: 'Zone A', variety: 'Nantes' }));
  });
});
