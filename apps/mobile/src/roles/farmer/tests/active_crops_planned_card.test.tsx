/**
 * Owner 2026-12-14 (BR-254: completing the FIRST milestone is what moves a crop to Growing): on the
 * All Active Crops list a PLANNED crop is not growing yet, so its card no longer shows a harvest
 * countdown in the header badge ("Harvest in 10d", amber when near) or its age ("Planted 6d ago"). The
 * badge says "Planned" in the planned blue, and the footnote is the same "not started" line as the home
 * card and the Crop Milestones picker. GROWING cards are unchanged.
 *
 * Plain Node + react-test-renderer, API modules mocked (same approach as crop_category_screens.test.tsx).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const cropsApi = vi.hoisted(() => ({
  listAllActiveFarmCrops: vi.fn(),
  listAllHarvestedFarmCrops: vi.fn(),
}));
vi.mock('../api/crops', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...cropsApi,
}));

import { en, t } from '../../../i18n/farmer';
import { ActiveCropsScreen } from '../screens/dashboard/ActiveCropsScreen';
import { authPalette as P } from '../theme';
import type { FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ZONE_A: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };
const ZONE_B: DiaryPlot = { id: 'plot-2', name: 'Zone B', areaAcres: 0.5 };
const NOT_STARTED = 'Not started · complete the first stage to begin';

function dayFromToday(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function farmCrop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-carrot',
    plotId: 'plot-1',
    cropMasterId: 'cm-carrot',
    cropName: 'Carrot',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: null,
    categorySlug: null,
    categoryName: null,
    status: 'GROWING',
    plantedOn: dayFromToday(-30),
    expectedHarvestOn: dayFromToday(60),
    actualHarvestOn: null,
    expectedYieldKg: 100,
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

async function renderList(): Promise<renderer.ReactTestRenderer> {
  cropsApi.listAllActiveFarmCrops.mockResolvedValue({
    plots: [ZONE_A, ZONE_B],
    items: [
      { crop: farmCrop(), plot: ZONE_A },
      // Planned, dated: a harvest 10 days out used to read "Harvest in 10d" in the amber "soon" badge.
      {
        crop: farmCrop({
          id: 'crop-avocado',
          plotId: 'plot-2',
          cropName: 'Avocado',
          status: 'PLANNED',
          plantedOn: dayFromToday(-6),
          expectedHarvestOn: dayFromToday(10),
        }),
        plot: ZONE_B,
      },
      {
        crop: farmCrop({ id: 'crop-leek', plotId: 'plot-2', cropName: 'Leek', status: 'PLANNED', plantedOn: null, expectedHarvestOn: null }),
        plot: ZONE_B,
      },
    ],
    complete: true,
  });
  cropsApi.listAllHarvestedFarmCrops.mockResolvedValue({ items: [] });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ActiveCropsScreen onNavigateBack={() => undefined} />);
  });
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return tree;
}

const textOf = (n: ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('');

const texts = (node: ReactTestInstance): string[] =>
  node.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));

/** A crop card: the TouchableOpacity whose first text is the crop name. */
function cardOf(tree: renderer.ReactTestRenderer, name: string): ReactTestInstance {
  const cards = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && texts(n)[0] === name);
  expect(cards).toHaveLength(1);
  return cards[0]!;
}

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...([] as unknown[]).concat(style).filter(Boolean)) as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('owner 2026-12-14: a planned crop on the All Active Crops list is not growing yet', () => {
  it('owner 2026-12-14: a planned card badge says Planned (in the planned blue), with no harvest countdown', async () => {
    const tree = await renderList();
    const avocado = cardOf(tree, 'Avocado');
    const all = texts(avocado);
    expect(all.some((s) => s.startsWith('Harvest in'))).toBe(false);
    // The progress row's stage label already said "Planned"; the header badge is the one with a background.
    const badgeTexts = avocado.findAll(
      (n) =>
        (n.type as unknown) === 'Text' &&
        textOf(n) === en['farmer.crops.status.planned'] &&
        flat(n.parent!.props.style)['backgroundColor'] !== undefined,
    );
    expect(badgeTexts).toHaveLength(1);
    expect(flat(badgeTexts[0]!.props.style)).toMatchObject({ color: P.blue700 });
    expect(flat(badgeTexts[0]!.parent!.props.style)).toMatchObject({ backgroundColor: P.blue50 });
  });

  it('owner 2026-12-14: a planned card footnote is the not-started line, not the age', async () => {
    const tree = await renderList();
    const all = texts(cardOf(tree, 'Avocado'));
    expect(all).toContain(NOT_STARTED);
    expect(all.some((s) => /Planted \d+d ago/.test(s))).toBe(false);
  });

  it('owner 2026-12-14: a planned card without any dates is marked the same way', async () => {
    const tree = await renderList();
    const all = texts(cardOf(tree, 'Leek'));
    expect(all).toContain('Planned');
    expect(all).toContain(NOT_STARTED);
    expect(all.some((s) => s.startsWith('Harvest in') || /Planted \d+d ago/.test(s))).toBe(false);
  });

  it('owner 2026-12-14: a growing card is unchanged (harvest countdown badge, planted age with area)', async () => {
    const tree = await renderList();
    const all = texts(cardOf(tree, 'Carrot'));
    // Day counts by regex: this screen counts from the device clock, so the exact number can be off by one
    // around midnight; what matters here is that the countdown and the age-with-area are still there.
    expect(all.some((s) => /^Harvest in \d+d$/.test(s))).toBe(true);
    const area = t('farmer.crops.activeCrops.areaAcres', { area: 1.5 });
    expect(all.some((s) => /^Planted \d+d ago · /.test(s) && s.endsWith(area))).toBe(true);
    expect(all).not.toContain(NOT_STARTED);
  });
});
