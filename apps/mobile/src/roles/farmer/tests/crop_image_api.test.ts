/**
 * BR-263: the crop type's picture reaches the farmer crop screens' view-models.
 *
 *  - farm crop responses (list / detail) carry `cropImageUrl` (signed URL or null);
 *  - the crop picker's crop master rows carry `imageUrl`;
 *  - the shared crop item model (`toCropItem`, Active Crops' `toActiveCropData`)
 *    carries it as `imageUrl`, null when the crop type has no picture.
 *
 * Plain Node, fetch stubbed (same approach as harvested_crops.test.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// ActiveCropsScreen (for its exported mapper) pulls in react-native, svg and mobile-ui.
vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path' }));
vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

import { getFarmCrop, listCropMaster, listFarmCrops, type FarmCropResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import { toCropItem } from '../screens/farm/crops/cropItems';
import { toActiveCropData } from '../screens/dashboard/ActiveCropsScreen';

const SIGNED = 'http://api.test/storage/crop_image/carrot.png?expires=2026-12-10T10%3A15%3A00.000Z&sig=abc123';
const ZONE: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1.5 };

function crop(overrides: Partial<FarmCropResponse> = {}): FarmCropResponse {
  return {
    id: 'crop-carrot',
    plotId: 'plot-1',
    cropMasterId: 'cm-carrot',
    cropName: 'Carrot',
    cropNameTa: null,
    cropIconKey: null,
    cropImageUrl: SIGNED,
    status: 'GROWING',
    plantedOn: '2026-10-01',
    expectedHarvestOn: '2026-12-30',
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

function stubFetch(body: unknown): void {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BR-263 crop picture in the farmer API types and crop item model', () => {
  it('BR-263: the farm crop list and detail carry cropImageUrl as the server sent it', async () => {
    stubFetch({ items: [crop(), crop({ id: 'crop-leek', cropName: 'Leek', cropImageUrl: null })], page: { nextCursor: null, hasMore: false } });
    const list = await listFarmCrops('plot-1');
    expect(list.items.map((c) => c.cropImageUrl)).toEqual([SIGNED, null]);

    stubFetch(crop());
    expect((await getFarmCrop('crop-carrot')).cropImageUrl).toBe(SIGNED);
  });

  it('BR-263: the crop picker rows carry imageUrl', async () => {
    stubFetch({ items: [{ id: 'cm-carrot', name: 'Carrot', imageUrl: SIGNED }, { id: 'cm-leek', name: 'Leek', imageUrl: null }] });
    const rows = await listCropMaster();
    expect(rows.map((r) => r.imageUrl)).toEqual([SIGNED, null]);
  });

  it('BR-263: toCropItem and toActiveCropData carry the picture as imageUrl, null without one', () => {
    expect(toCropItem(crop(), ZONE).imageUrl).toBe(SIGNED);
    expect(toCropItem(crop({ cropImageUrl: null }), ZONE).imageUrl).toBeNull();
    expect(toActiveCropData(crop(), ZONE).imageUrl).toBe(SIGNED);
    expect(toActiveCropData(crop({ cropImageUrl: null }), ZONE).imageUrl).toBeNull();
    // An older server that does not send the field yet reads as "no picture".
    const { cropImageUrl: _omit, ...legacy } = crop();
    expect(toActiveCropData(legacy as FarmCropResponse, ZONE).imageUrl).toBeNull();
  });
});
