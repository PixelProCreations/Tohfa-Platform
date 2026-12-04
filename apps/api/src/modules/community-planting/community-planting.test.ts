/**
 * BR-136 — community planting summary (TOHFA Calendar "What the community is growing").
 *
 * Unit tests drive the service against a fake repo; the route tests run the real middleware
 * chain (requireAuth -> requirePermission -> validate) with a stub service; the PostgreSQL tests
 * run the real SQL inside a rolled-back transaction, isolated by a private crop and a random
 * taluk so seeded or demo data can never change the expected numbers.
 */
import { randomInt } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import type pg from 'pg';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { errorHandler, notFoundHandler } from '../../http/errorHandler.js';
import { AppError } from '../../http/problem.js';
import { loadRbac } from '../../rbac/loadRbac.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { insertCrop, insertFarmerWithPlot, requireDatabaseTables } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import type {
  CommunityPlantingFilters,
  CommunityPlantingRepo,
  CropFarmerPlantingRow,
  FilterCropRow,
  RegionFarmerCountRow,
} from './community-planting.repo.js';
import { createCommunityPlantingRouter } from './community-planting.routes.js';
import {
  plantingFiltersQuery,
  plantingSummaryQuery,
  type PlantingFiltersResponse,
  type PlantingSummaryResponse,
} from './community-planting.schema.js';
import {
  createCommunityPlantingService,
  type CommunityPlantingService,
} from './community-planting.service.js';

const CARROT = '40000000-0000-4000-8000-000000000001';
const POTATO = '40000000-0000-4000-8000-000000000002';
const BEANS = '40000000-0000-4000-8000-000000000003';
const LEEK = '40000000-0000-4000-8000-000000000004';
const NAMES: Record<string, string> = { [CARROT]: 'Carrot', [POTATO]: 'Potato', [BEANS]: 'French Beans', [LEEK]: 'Leek' };

const SUMMARY_KEYS = ['byCrop', 'filters', 'generatedAt', 'minGroupSize', 'other', 'totals'];
const TOTALS_KEYS = ['crops', 'farmers', 'totalPlantedKg'];
const CROP_ROW_KEYS = ['cropMasterId', 'cropName', 'farmers', 'quantityKg'];
const OTHER_KEYS = ['farmers', 'quantityKg'];
const FILTERS_ECHO_KEYS = ['crop', 'month', 'region'];
const FILTERS_RESPONSE_KEYS = ['crops', 'minGroupSize', 'months', 'regions'];

type Outside = Partial<Pick<CropFarmerPlantingRow, 'inSlice' | 'outsideMonth' | 'outsideRegion' | 'outsideSlice'>>;

/**
 * One (crop, farmer) row; `kg` is converted to integer grams the way the SQL does. By default
 * the farmer's plantings of the crop all fall inside the requested slice (nothing outside it).
 */
function row(cropMasterId: string, farmerKey: number, kg: number, outside: Outside = {}): CropFarmerPlantingRow {
  return {
    cropMasterId,
    cropName: NAMES[cropMasterId] ?? 'Unknown',
    farmerKey,
    quantityGrams: Math.round(kg * 1000),
    inSlice: outside.inSlice ?? true,
    outsideMonth: outside.outsideMonth ?? false,
    outsideRegion: outside.outsideRegion ?? false,
    outsideSlice: outside.outsideSlice ?? false,
  };
}

interface FakeRepoInput {
  minGroupSize?: unknown;
  rows?: CropFarmerPlantingRow[];
  regions?: RegionFarmerCountRow[];
  crops?: FilterCropRow[];
  /** Distinct active farmers in the requested region (the region gate); defaults to 99. */
  regionFarmers?: number;
}

function fakeRepo(input: FakeRepoInput = {}) {
  const calls: CommunityPlantingFilters[] = [];
  const repo: CommunityPlantingRepo = {
    getMinGroupSize: vi.fn(async () => ('minGroupSize' in input ? input.minGroupSize : 3)),
    listCropFarmerPlantings: vi.fn(async (_db: Executor, filters: CommunityPlantingFilters) => {
      calls.push(filters);
      return input.rows ?? [];
    }),
    listRegionFarmerCounts: vi.fn(async () => input.regions ?? []),
    countRegionFarmers: vi.fn(async () => input.regionFarmers ?? 99),
    listActiveCrops: vi.fn(async () => input.crops ?? []),
  };
  return { repo, calls };
}

function farmerScope(): ResolvedScope {
  return aScope({
    level: ScopeLevel.ALL,
    roleCode: RoleCode.FARMER,
    farmerId: IDS.farmer,
    userId: IDS.userFarmer,
    permission: 'farmer.community.view_planting_summary',
  });
}

const db = {} as Executor;

function serviceWith(input: FakeRepoInput = {}) {
  const { repo, calls } = fakeRepo(input);
  return { service: createCommunityPlantingService({ repo, db }), repo, calls };
}

describe('community planting summary service (BR-136)', () => {
  it('BR-136a: suppresses a crop with fewer than the minimum distinct farmers', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [row(CARROT, 1, 100), row(CARROT, 2, 200), row(CARROT, 3, 300), row(BEANS, 4, 50), row(BEANS, 5, 70)],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop).toEqual([{ cropMasterId: CARROT, cropName: 'Carrot', farmers: 3, quantityKg: 600 }]);
    // Two small-crop farmers do not reach 3 together either, so there is no Other bucket.
    expect(res.other).toBeNull();
    expect(res.minGroupSize).toBe(3);
  });

  it('BR-136a: a crop at exactly the minimum is released', async () => {
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [row(BEANS, 4, 50), row(BEANS, 5, 70)],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop).toEqual([{ cropMasterId: BEANS, cropName: 'French Beans', farmers: 2, quantityKg: 120 }]);
  });

  it('BR-136a: folds small crops into Other only when together they reach the minimum', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 100), row(CARROT, 2, 100), row(CARROT, 3, 100),
        row(BEANS, 4, 10), row(BEANS, 5, 20),
        row(LEEK, 6, 30),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop.map((c) => c.cropMasterId)).toEqual([CARROT]);
    // Other names no crop, carries no crop id and no count of the crops folded into it
    // (BR-136i): only farmers and kg.
    expect(res.other).toEqual({ farmers: 3, quantityKg: 60 });
    // totals.crops counts the named rows only; the folded crops are not counted (BR-136i).
    expect(res.totals).toEqual({ farmers: 6, totalPlantedKg: 360, crops: 1 });
  });

  it('BR-136b: totals are computed over released groups only, so a suppressed crop cannot be recovered by subtraction', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [row(CARROT, 1, 100), row(CARROT, 2, 200), row(CARROT, 3, 300), row(LEEK, 9, 4321)],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.totals).toEqual({ farmers: 3, totalPlantedKg: 600, crops: 1 });
    expect(JSON.stringify(res)).not.toContain('4321');
  });

  it('BR-136b: a farmer growing several released crops is counted once in the farmer total', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 10), row(CARROT, 2, 10), row(CARROT, 3, 10),
        row(POTATO, 1, 20), row(POTATO, 2, 20), row(POTATO, 3, 20), row(POTATO, 4, 20),
        // Other = {1, 7, 8, 9}: farmer 1 is also in the released crops. (Farmer 9 keeps every
        // "total minus one group" at >= k, so the farmer total is released: see BR-136i.)
        row(BEANS, 1, 5), row(BEANS, 7, 5), row(LEEK, 8, 5), row(LEEK, 9, 5),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop.map((c) => [c.cropMasterId, c.farmers])).toEqual([[POTATO, 4], [CARROT, 3]]);
    expect(res.other).toEqual({ farmers: 4, quantityKg: 20 });
    expect(res.totals).toEqual({ farmers: 7, totalPlantedKg: 130, crops: 2 });
  });

  it('BR-136: quantities are summed in integer grams, so 0.1 kg + 0.2 kg is exactly 0.3 kg', async () => {
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [row(CARROT, 1, 0.1), row(CARROT, 2, 0.2)],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop[0]?.quantityKg).toBe(0.3);
    expect(res.totals.totalPlantedKg).toBe(0.3);
  });

  it('BR-136: crops are ordered by farmers, then quantity (both descending), then name', async () => {
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [
        row(LEEK, 1, 10), row(LEEK, 2, 10),
        row(BEANS, 1, 10), row(BEANS, 2, 10),
        row(POTATO, 1, 50), row(POTATO, 2, 50),
        row(CARROT, 1, 1), row(CARROT, 2, 1), row(CARROT, 3, 1),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop.map((c) => c.cropName)).toEqual(['Carrot', 'Potato', 'French Beans', 'Leek']);
  });

  it('BR-136c: the minimum group size comes from system_config; changing it changes what is released', async () => {
    const rows = [row(CARROT, 1, 1), row(CARROT, 2, 1), row(CARROT, 3, 1), row(CARROT, 4, 1)];
    expect((await serviceWith({ minGroupSize: 4, rows }).service.getPlantingSummary(farmerScope(), {})).byCrop).toHaveLength(1);
    expect((await serviceWith({ minGroupSize: 5, rows }).service.getPlantingSummary(farmerScope(), {})).byCrop).toHaveLength(0);
  });

  it('BR-136c: a missing or unusable threshold is 503 COMMUNITY_PLANTING_NOT_CONFIGURED and no planting data is read (no hidden fallback)', async () => {
    for (const bad of [undefined, null, 0, 1, 2.5, -3, '5', true, { k: 5 }]) {
      const { service, repo } = serviceWith({ minGroupSize: bad });
      const error = await service.getPlantingSummary(farmerScope(), {}).catch((e: unknown) => e);
      expect(error, `value ${JSON.stringify(bad)}`).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(503);
      expect((error as AppError).code).toBe('COMMUNITY_PLANTING_NOT_CONFIGURED');
      expect(repo.listCropFarmerPlantings).not.toHaveBeenCalled();

      const filtersError = await service.getPlantingFilters(farmerScope()).catch((e: unknown) => e);
      expect(filtersError).toBeInstanceOf(AppError);
      expect((filtersError as AppError).status).toBe(503);
      expect((filtersError as AppError).code).toBe('COMMUNITY_PLANTING_NOT_CONFIGURED');
      expect(repo.listRegionFarmerCounts).not.toHaveBeenCalled();
      expect(repo.listActiveCrops).not.toHaveBeenCalled();
    }
  });

  it('BR-136d: never returns farmer or farm identifiers, even when the repo row carries them (allow-list serializer)', async () => {
    const leaky = (r: CropFarmerPlantingRow) =>
      ({
        ...r,
        farmerId: '30000000-0000-4000-8000-0000000000ff',
        farmName: 'Secret Estate',
        village: 'Hidden Village',
        plotId: '50000000-0000-4000-8000-0000000000ff',
        centroidLat: 11.4064,
      }) as CropFarmerPlantingRow;
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [row(CARROT, 1, 10), row(CARROT, 2, 10), row(BEANS, 3, 1), row(LEEK, 4, 1)].map(leaky),
      regions: [{ region: 'Kotagiri', farmers: 9, farmerId: 'x', village: 'Hidden Village' } as RegionFarmerCountRow],
      crops: [{ cropMasterId: CARROT, cropName: 'Carrot', farmName: 'Secret Estate' } as FilterCropRow],
    });

    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(Object.keys(res).sort()).toEqual(SUMMARY_KEYS);
    expect(Object.keys(res.totals).sort()).toEqual(TOTALS_KEYS);
    expect(Object.keys(res.filters).sort()).toEqual(FILTERS_ECHO_KEYS);
    for (const crop of res.byCrop) expect(Object.keys(crop).sort()).toEqual(CROP_ROW_KEYS);
    expect(res.other).not.toBeNull();
    expect(Object.keys(res.other!).sort()).toEqual(OTHER_KEYS);

    const filters = await service.getPlantingFilters(farmerScope());
    expect(Object.keys(filters).sort()).toEqual(FILTERS_RESPONSE_KEYS);
    expect(filters.regions).toEqual(['Kotagiri']);
    expect(filters.crops).toEqual([{ cropMasterId: CARROT, cropName: 'Carrot' }]);

    const wire = JSON.stringify([res, filters]);
    for (const secret of ['farmerId', 'farmName', 'Secret Estate', 'Hidden Village', 'plotId', 'centroidLat', '11.4064', '0000000000ff', 'farmerKey']) {
      expect(wire, secret).not.toContain(secret);
    }
  });

  it('BR-136e: crop, month and region filters reach the repo and are echoed back', async () => {
    const { service, calls } = serviceWith({ minGroupSize: 3 });
    const res = await service.getPlantingSummary(farmerScope(), { crop: CARROT, month: 4, region: 'Kotagiri' });
    expect(calls).toEqual([{ cropId: CARROT, month: 4, region: 'Kotagiri' }]);
    expect(res.filters).toEqual({ crop: CARROT, month: 4, region: 'Kotagiri' });

    const { service: all, calls: allCalls } = serviceWith({ minGroupSize: 3 });
    const unfiltered = await all.getPlantingSummary(farmerScope(), {});
    expect(allCalls).toEqual([{}]);
    expect(unfiltered.filters).toEqual({ crop: null, month: null, region: null });
  });

  it('BR-136: no matching plantings is an empty summary, not an error', async () => {
    const { service } = serviceWith({ minGroupSize: 3, rows: [] });
    const res = await service.getPlantingSummary(farmerScope(), { month: 7 });
    expect(res.totals).toEqual({ farmers: 0, totalPlantedKg: 0, crops: 0 });
    expect(res.byCrop).toEqual([]);
    expect(res.other).toBeNull();
  });

  it('BR-136f: filter options list every month, the active crops, and only regions that reach the minimum', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      regions: [
        { region: 'Coonoor', farmers: 3 },
        { region: 'Gudalur', farmers: 2 },
        { region: 'Kotagiri', farmers: 12 },
      ],
      crops: [{ cropMasterId: CARROT, cropName: 'Carrot' }, { cropMasterId: POTATO, cropName: 'Potato' }],
    });
    const res = await service.getPlantingFilters(farmerScope());
    expect(res.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(res.regions).toEqual(['Coonoor', 'Kotagiri']);
    expect(res.crops).toEqual([{ cropMasterId: CARROT, cropName: 'Carrot' }, { cropMasterId: POTATO, cropName: 'Potato' }]);
    expect(res.minGroupSize).toBe(3);
  });

  // --- BR-136h: the region filter only matches a region that itself reaches k -----------------

  it('BR-136h: a region below k answers exactly like a region that does not exist, and no planting is read', async () => {
    const rows = [row(CARROT, 1, 10), row(CARROT, 2, 10), row(CARROT, 3, 10)];
    const underK = serviceWith({ minGroupSize: 3, regionFarmers: 2, rows });
    const unknown = serviceWith({ minGroupSize: 3, regionFarmers: 0, rows });

    const a = await underK.service.getPlantingSummary(farmerScope(), { region: 'Tinyvillage' });
    const b = await unknown.service.getPlantingSummary(farmerScope(), { region: 'Tinyvillage' });

    const { generatedAt: _a, ...restA } = a;
    const { generatedAt: _b, ...restB } = b;
    expect(restA).toEqual(restB);
    expect(restA).toEqual({
      filters: { crop: null, month: null, region: 'Tinyvillage' },
      minGroupSize: 3,
      totals: { farmers: 0, totalPlantedKg: 0, crops: 0 },
      byCrop: [],
      other: null,
    });
    expect(underK.repo.listCropFarmerPlantings).not.toHaveBeenCalled();
    expect(unknown.repo.listCropFarmerPlantings).not.toHaveBeenCalled();
    expect(underK.repo.countRegionFarmers).toHaveBeenCalledWith(db, 'Tinyvillage');
  });

  it('BR-136h: a region at exactly k is queried; no region filter skips the gate', async () => {
    const atK = serviceWith({ minGroupSize: 3, regionFarmers: 3, rows: [row(CARROT, 1, 1), row(CARROT, 2, 1), row(CARROT, 3, 1)] });
    const res = await atK.service.getPlantingSummary(farmerScope(), { region: 'Kotagiri' });
    expect(res.byCrop.map((c) => c.cropMasterId)).toEqual([CARROT]);

    const noRegion = serviceWith({ minGroupSize: 3, regionFarmers: 0 });
    await noRegion.service.getPlantingSummary(farmerScope(), { month: 4 });
    expect(noRegion.repo.countRegionFarmers).not.toHaveBeenCalled();
    expect(noRegion.repo.listCropFarmerPlantings).toHaveBeenCalled();
  });

  // --- BR-136i: no returned number lets a caller subtract its way to a group below k -----------

  it('BR-136i: other carries no count of the crops folded into it, and totals.crops counts named rows only', async () => {
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [
        row(CARROT, 1, 1), row(CARROT, 2, 1),
        row(BEANS, 3, 1), row(LEEK, 4, 1), row(POTATO, 5, 1),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.other).toEqual({ farmers: 3, quantityKg: 3 });
    expect(res.other).not.toHaveProperty('crops');
    expect(res.totals.crops).toBe(1);
    expect(res.totals.crops).toBe(res.byCrop.length);
  });

  it('BR-136i: a crop in a filtered slice is withheld when the same crop outside the slice is a group below k (slice differencing)', async () => {
    // Carrot in the slice: farmers 1, 2, 3. Farmer 4 grows carrot only outside the slice, so
    // "carrot everywhere (4) minus carrot here (3)" would isolate farmer 4.
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 100), row(CARROT, 2, 100), row(CARROT, 3, 100),
        row(CARROT, 4, 0, { inSlice: false, outsideRegion: true, outsideSlice: true }),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), { region: 'Kotagiri' });
    expect(res.byCrop).toEqual([]);
    // Withheld means withheld everywhere: not folded into other, not in the totals.
    expect(res.other).toBeNull();
    expect(res.totals).toEqual({ farmers: 0, totalPlantedKg: 0, crops: 0 });
  });

  it('BR-136i: a farmer with a slice planting AND an outside planting of the crop still counts toward the outside group', async () => {
    // Farmer 3's April carrot is in the slice, but their June carrot is outside it: "carrot all
    // months minus carrot in April" isolates the June kg of farmer 3 alone.
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 100), row(CARROT, 2, 100),
        row(CARROT, 3, 100, { outsideMonth: true, outsideSlice: true }),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), { month: 4 });
    expect(res.byCrop).toEqual([]);
  });

  it('BR-136i: a crop is released in a slice when the outside group is empty or itself reaches k, for every coarser slice', async () => {
    const outside = { outsideMonth: true, outsideRegion: true, outsideSlice: true };
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        // Carrot: nothing outside the slice -> released.
        row(CARROT, 1, 10), row(CARROT, 2, 10), row(CARROT, 3, 10),
        // Potato: three farmers outside the slice -> released.
        row(POTATO, 1, 20), row(POTATO, 2, 20), row(POTATO, 3, 20),
        row(POTATO, 4, 0, { inSlice: false, ...outside }),
        row(POTATO, 5, 0, { inSlice: false, ...outside }),
        row(POTATO, 6, 0, { inSlice: false, ...outside }),
        // Leek: outside the region but inside the month for one farmer only -> withheld, even
        // though the month-only and all-plantings complements look different.
        row(LEEK, 1, 5), row(LEEK, 2, 5), row(LEEK, 3, 5),
        row(LEEK, 7, 0, { inSlice: false, outsideRegion: true, outsideSlice: true }),
        row(LEEK, 8, 0, { inSlice: false, outsideMonth: true, outsideSlice: true }),
        row(LEEK, 9, 0, { inSlice: false, outsideMonth: true, outsideSlice: true }),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), { month: 4, region: 'Kotagiri' });
    expect(res.byCrop.map((c) => c.cropMasterId).sort()).toEqual([CARROT, POTATO].sort());
    expect(res.totals.totalPlantedKg).toBe(90);
  });

  it('BR-136i: the folded other group is withheld when its own outside-the-slice group is below k', async () => {
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 1), row(CARROT, 2, 1), row(CARROT, 3, 1),
        // Beans + leek fold to {4, 5, 6} in the slice, but farmer 7 grows leek outside it.
        row(BEANS, 4, 1), row(BEANS, 5, 1), row(LEEK, 6, 1),
        row(LEEK, 7, 0, { inSlice: false, outsideMonth: true, outsideSlice: true }),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), { month: 4 });
    expect(res.byCrop.map((c) => c.cropMasterId)).toEqual([CARROT]);
    expect(res.other).toBeNull();
    expect(res.totals).toEqual({ farmers: 3, totalPlantedKg: 3, crops: 1 });
  });

  it('BR-136i: totals.farmers is withheld (null) when "total minus one released group" would be a group below k', async () => {
    // Carrot {1,2,3}, potato {1,2,3,4}: the union is 4, and 4 - 3 = 1 isolates farmer 4 as "the
    // one released farmer who grows potato but not carrot".
    const { service } = serviceWith({
      minGroupSize: 3,
      rows: [
        row(CARROT, 1, 1), row(CARROT, 2, 1), row(CARROT, 3, 1),
        row(POTATO, 1, 1), row(POTATO, 2, 1), row(POTATO, 3, 1), row(POTATO, 4, 1),
      ],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.byCrop.map((c) => c.farmers)).toEqual([4, 3]);
    expect(res.totals.farmers).toBeNull();
    // Kilograms are sums of released groups only, so they stay.
    expect(res.totals.totalPlantedKg).toBe(7);
  });

  it('BR-136i: totals.farmers is released when every "total minus one group" is empty or at least k', async () => {
    const { service } = serviceWith({
      minGroupSize: 2,
      rows: [row(CARROT, 1, 1), row(CARROT, 2, 1), row(POTATO, 1, 1), row(POTATO, 2, 1)],
    });
    const res = await service.getPlantingSummary(farmerScope(), {});
    expect(res.totals.farmers).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------
// Routes: the real middleware chain with a stub service.
// ---------------------------------------------------------------------------------------------

describe('community planting routes (BR-136g)', () => {
  const summary: PlantingSummaryResponse = {
    generatedAt: '2026-11-02T00:00:00.000Z',
    filters: { crop: null, month: null, region: null },
    minGroupSize: 3,
    totals: { farmers: 0, totalPlantedKg: 0, crops: 0 },
    byCrop: [],
    other: null,
  };
  const filters: PlantingFiltersResponse = { minGroupSize: 3, crops: [], months: [1], regions: [] };
  const seen: unknown[] = [];
  const stub: CommunityPlantingService = {
    getPlantingSummary: async (_scope, query) => {
      seen.push(query);
      return summary;
    },
    getPlantingFilters: async () => filters,
  };
  const app = express();
  app.use('/v1/farmers/community', createCommunityPlantingRouter(stub));
  app.use(notFoundHandler);
  app.use(errorHandler);

  const token = (roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>, farmerId: string | null = null) =>
    `Bearer ${signAccessToken({ sub: newId(), roles, farmerId, customerId: null })}`;
  const SUMMARY = '/v1/farmers/community/planting-summary';
  const FILTERS = '/v1/farmers/community/planting-filters';

  it('BR-136g: both routes are 401 without a token', async () => {
    for (const path of [SUMMARY, FILTERS]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
    }
  });

  it('BR-136g: FARMER gets past the permission gate; other roles are 403', async () => {
    // Decided 2026-12-02: FARMER is granted farmer.community.view_planting_summary (all scope).
    // The endpoint still returns 503 without a system_config threshold (BR-136c), but it passes
    // the permission check. Other roles remain 403.
    const forbiddenRoles = [
      token([{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }]),
      token([{ code: RoleCode.TOHFA_ADMIN }]),
      token([{ code: RoleCode.SUPER_ADMIN }]),
      token([{ code: RoleCode.CUSTOMER }]),
      token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      token([{ code: RoleCode.MAIN_WH_ADMIN }]),
    ];
    seen.length = 0;
    for (const auth of forbiddenRoles) {
      for (const path of [SUMMARY, FILTERS]) {
        const res = await request(app).get(path).set('Authorization', auth);
        expect(res.status, path).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
    }
    expect(seen).toEqual([]);

    // FARMER passes the permission gate — the service is reached (503 without config, or 200 with).
    const farmerAuth = token([{ code: RoleCode.FARMER }], IDS.farmer);
    for (const path of [SUMMARY, FILTERS]) {
      const res = await request(app).get(path).set('Authorization', farmerAuth);
      expect([200, 503]).toContain(res.status);
    }
  });

  it('BR-136g: the permission exists in docs/rbac.json; FARMER is granted all, others none', () => {
    const rbac = loadRbac();
    expect(rbac.document.permissions.some((p) => p.code === 'farmer.community.view_planting_summary')).toBe(true);
    expect(rbac.grantFor('farmer.community.view_planting_summary', RoleCode.FARMER)).toBe(ScopeLevel.ALL);
    for (const role of Object.values(RoleCode)) {
      if (role === RoleCode.FARMER) continue;
      expect(rbac.grantFor('farmer.community.view_planting_summary', role), role).toBe(ScopeLevel.NONE);
    }
  });

  it('BR-136g: query parameters are validated by the route schemas (strict, coerced)', () => {
    // The 403 above comes before validation for every role today, so the schemas the router
    // passes to validate() are exercised directly.
    for (const bad of ['month=13', 'month=0', 'month=abc', 'month=4.5', 'crop=not-a-uuid', 'region=', 'farmerId=x']) {
      const query = Object.fromEntries(new URLSearchParams(bad));
      expect(plantingSummaryQuery.safeParse(query).success, bad).toBe(false);
    }
    expect(plantingFiltersQuery.safeParse({ region: 'x' }).success).toBe(false);
    expect(plantingFiltersQuery.safeParse({}).success).toBe(true);

    const ok = plantingSummaryQuery.safeParse({ crop: CARROT, month: '4', region: ' Kotagiri ' });
    expect(ok.success).toBe(true);
    expect(ok.data).toEqual({ crop: CARROT, month: 4, region: 'Kotagiri' });
  });
});

// ---------------------------------------------------------------------------------------------
// PostgreSQL: the real SQL, rolled back.
// ---------------------------------------------------------------------------------------------

describeIfDatabase('community planting summary (PostgreSQL, rolled back) — BR-136', () => {
  let ready = false;
  let pool: pg.Pool;

  beforeAll(async () => {
    ready = await requireDatabaseTables('farm_crops', 'system_config', 'farmers');
    if (!ready) return;
    ({ pool } = await import('../../db/pool.js'));
  });

  async function inRollback(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await fn(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(97 + randomInt(0, 26))).join('');

  interface Planting {
    cropId: string;
    status?: 'PLANNED' | 'GROWING' | 'HARVESTED' | 'FAILED';
    plantedOn?: string | null;
    yieldKg?: number | null;
    deleted?: boolean;
  }

  interface FarmerOptions {
    status?: 'APPROVED' | 'SUBMITTED';
    /** farmers.taluk (the profile taluk the application-approval path fills); NULL by default. */
    farmerTaluk?: string | null;
  }

  /**
   * An approved (unless told otherwise) farmer with one farm whose farms.taluk is `taluk`, one
   * plot per planting.
   */
  async function farmer(
    tx: Executor,
    taluk: string | null,
    plantings: Planting[],
    options: FarmerOptions = {},
  ): Promise<{ farmerId: string; farmId: string }> {
    const fx = await insertFarmerWithPlot(tx);
    await tx.query(`UPDATE farmers SET application_status = $2, taluk = $3 WHERE id = $1`, [
      fx.farmerId,
      options.status ?? 'APPROVED',
      options.farmerTaluk ?? null,
    ]);
    await tx.query(`UPDATE farms SET taluk = $2, name = 'BR-136 Secret Farm' WHERE id = $1`, [fx.farmId, taluk]);
    for (const [i, p] of plantings.entries()) {
      const plotId = i === 0 ? fx.plotId : newId();
      if (i > 0) await tx.query(`INSERT INTO plots (id, farm_id, name) VALUES ($1, $2, $3)`, [plotId, fx.farmId, `Plot ${i}`]);
      await tx.query(
        `INSERT INTO farm_crops (plot_id, crop_id, planted_on, expected_yield_kg, status, deleted_at)
         VALUES ($1, $2, $3::date, $4, $5, CASE WHEN $6 THEN now() END)`,
        [plotId, p.cropId, p.plantedOn ?? null, p.yieldKg ?? null, p.status ?? 'GROWING', p.deleted === true],
      );
    }
    return fx;
  }

  const setK = (tx: Executor, k: number) =>
    tx.query(
      `INSERT INTO system_config (key, value, data_type) VALUES ('community_planting_min_farmers', $1::jsonb, 'number')
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(k)],
    );

  it('BR-136 (PostgreSQL): counts approved farmers active plantings only, applies k, month and a normalised region, and leaks no identity', async (ctx) => {
    if (!ready) return ctx.skip();
    await inRollback(async (tx) => {
      await setK(tx, 3);
      const cropA = await insertCrop(tx);
      const cropB = await insertCrop(tx);
      const taluk = `Fxt${letters(10)}`; // initcap(lower()) keeps this exact spelling
      const lonely = `Fxt${letters(10)}`;

      const f1 = await farmer(tx, taluk, [
        { cropId: cropA, plantedOn: '2026-04-10', yieldKg: 100.5 },
        { cropId: cropB, status: 'PLANNED', plantedOn: '2026-05-02', yieldKg: 40 },
      ]);
      await farmer(tx, taluk.toLowerCase(), [
        { cropId: cropA, plantedOn: '2026-04-20', yieldKg: 200 },
        { cropId: cropB, status: 'PLANNED', plantedOn: '2026-05-03', yieldKg: 60 },
      ]);
      // Stored with stray spaces and upper case: still the same region.
      await farmer(tx, `  ${taluk.toUpperCase()} `, [{ cropId: cropA, plantedOn: '2025-04-01', yieldKg: 300 }]);
      // Excluded: harvested, failed, soft-deleted planting, and a farmer not yet approved.
      await farmer(tx, taluk, [{ cropId: cropA, status: 'HARVESTED', plantedOn: '2026-04-11', yieldKg: 999 }]);
      await farmer(tx, taluk, [{ cropId: cropA, status: 'FAILED', plantedOn: '2026-04-11', yieldKg: 999 }]);
      await farmer(tx, taluk, [{ cropId: cropA, plantedOn: '2026-04-11', yieldKg: 999, deleted: true }]);
      await farmer(tx, taluk, [{ cropId: cropA, plantedOn: '2026-04-11', yieldKg: 999 }], { status: 'SUBMITTED' });
      // A region with a single farmer, growing a crop nobody in `taluk` grows.
      const cropC = await insertCrop(tx);
      await farmer(tx, lonely, [{ cropId: cropC, plantedOn: '2026-04-12', yieldKg: 7 }]);

      const service = createCommunityPlantingService({ db: tx });
      const scope = farmerScope();

      // Region filter (asked for in lower case): crop A has 3 farmers, crop B only 2 -> suppressed.
      const region = await service.getPlantingSummary(scope, { region: taluk.toLowerCase() });
      expect(region.byCrop).toEqual([{ cropMasterId: cropA, cropName: 'Fixture Crop', farmers: 3, quantityKg: 600.5 }]);
      expect(region.other).toBeNull();
      expect(region.totals).toEqual({ farmers: 3, totalPlantedKg: 600.5, crops: 1 });
      expect(region.minGroupSize).toBe(3);

      // Month is the month of planted_on, any year: April has crop A (3 farmers, incl. 2025-04-01).
      const april = await service.getPlantingSummary(scope, { region: taluk, month: 4 });
      expect(april.byCrop.map((c) => [c.cropMasterId, c.farmers])).toEqual([[cropA, 3]]);
      const may = await service.getPlantingSummary(scope, { region: taluk, month: 5 });
      expect(may.byCrop).toEqual([]);
      expect(may.totals).toEqual({ farmers: 0, totalPlantedKg: 0, crops: 0 });

      // Crop filter across every region.
      const byCropA = await service.getPlantingSummary(scope, { crop: cropA });
      expect(byCropA.byCrop).toEqual([{ cropMasterId: cropA, cropName: 'Fixture Crop', farmers: 3, quantityKg: 600.5 }]);

      // Lowering k to 2 releases crop B in the region. The farmer total is then withheld:
      // union {f1,f2,f3} minus crop B's {f1,f2} would isolate f3 (BR-136i).
      await setK(tx, 2);
      const k2 = await service.getPlantingSummary(scope, { region: taluk });
      expect(k2.byCrop.map((c) => [c.cropMasterId, c.farmers, c.quantityKg])).toEqual([[cropA, 3, 600.5], [cropB, 2, 100]]);
      expect(k2.totals).toEqual({ farmers: null, totalPlantedKg: 700.5, crops: 2 });
      await setK(tx, 3);

      // Filter options: the region with 3 farmers is listed, the lonely one is not.
      const options = await service.getPlantingFilters(scope);
      expect(options.regions).toContain(taluk);
      expect(options.regions).not.toContain(lonely);
      expect(options.crops.map((c) => c.cropMasterId)).toEqual(expect.arrayContaining([cropA, cropB]));

      // BR-136h: the lonely (under-k) region answers exactly like a region that does not exist
      // (the same region name, after its only farm is moved away).
      const underK = await service.getPlantingSummary(scope, { region: lonely });
      await tx.query(`UPDATE farms SET taluk = $2 WHERE taluk = $1`, [lonely, `Fxt${letters(10)}`]);
      const nowhere = await service.getPlantingSummary(scope, { region: lonely });
      const strip = ({ generatedAt: _g, ...rest }: PlantingSummaryResponse) => rest;
      expect(strip(underK)).toEqual(strip(nowhere));
      expect(underK.byCrop).toEqual([]);
      expect(underK.totals).toEqual({ farmers: 0, totalPlantedKg: 0, crops: 0 });

      const wire = JSON.stringify([region, april, byCropA, k2, options, underK]);
      expect(wire).not.toContain(f1.farmerId);
      expect(wire).not.toContain(f1.farmId);
      expect(wire).not.toContain('Secret Farm');

      // A missing key is 503, never a silent default.
      await tx.query(`DELETE FROM system_config WHERE key = 'community_planting_min_farmers'`);
      const error = await service.getPlantingSummary(scope, {}).catch((e: unknown) => e);
      expect((error as AppError).status).toBe(503);
      expect((error as AppError).code).toBe('COMMUNITY_PLANTING_NOT_CONFIGURED');
    });
  });

  it('BR-136j (PostgreSQL): a farm with no taluk falls back to the farmer profile taluk, in both the summary and the filter options', async (ctx) => {
    if (!ready) return ctx.skip();
    await inRollback(async (tx) => {
      await setK(tx, 3);
      const crop = await insertCrop(tx);
      const taluk = `Fxt${letters(10)}`;
      const plant = [{ cropId: crop, plantedOn: '2026-04-10', yieldKg: 10 }];
      // The application-approval path writes farms without a taluk, but fills farmers.taluk.
      await farmer(tx, null, plant, { farmerTaluk: taluk });
      await farmer(tx, '   ', plant, { farmerTaluk: taluk.toLowerCase() }); // blank farm taluk = none
      await farmer(tx, taluk, plant); // farm taluk set, profile taluk NULL
      // A farm taluk, when present, wins over the profile: these are not in `taluk`. There are
      // THREE of them, not one, because BR-136i withholds a crop whose all-regions count minus
      // this region's count would expose fewer than k farmers. With a single outside farmer,
      // 4 (all regions) - 3 (this region) = 1 would isolate that farmer's 10 kg, so the guard
      // correctly suppresses the crop. Three outside farmers keep both slices at >= k. If the
      // fallback wrongly preferred the profile taluk, the region would read 6 farmers / 60 kg.
      const elsewhere = `Fxt${letters(10)}`;
      for (let i = 0; i < 3; i += 1) {
        await farmer(tx, elsewhere, plant, { farmerTaluk: taluk });
      }

      const service = createCommunityPlantingService({ db: tx });
      const summary = await service.getPlantingSummary(farmerScope(), { region: taluk });
      expect(summary.byCrop).toEqual([{ cropMasterId: crop, cropName: 'Fixture Crop', farmers: 3, quantityKg: 30 }]);

      const options = await service.getPlantingFilters(farmerScope());
      expect(options.regions).toContain(taluk);
    });
  });

  it('BR-136k (PostgreSQL): a PLANNED planting with no planted_on counts in the unfiltered summary but matches no month (no planned sowing date exists)', async (ctx) => {
    if (!ready) return ctx.skip();
    await inRollback(async (tx) => {
      await setK(tx, 3);
      const crop = await insertCrop(tx);
      const taluk = `Fxt${letters(10)}`;
      for (let i = 0; i < 3; i += 1) {
        await farmer(tx, taluk, [{ cropId: crop, status: 'PLANNED', plantedOn: null, yieldKg: 5 }]);
      }
      const service = createCommunityPlantingService({ db: tx });
      const all = await service.getPlantingSummary(farmerScope(), { region: taluk });
      expect(all.byCrop).toEqual([{ cropMasterId: crop, cropName: 'Fixture Crop', farmers: 3, quantityKg: 15 }]);
      for (let month = 1; month <= 12; month += 1) {
        const slice = await service.getPlantingSummary(farmerScope(), { region: taluk, month });
        expect(slice.byCrop, `month ${month}`).toEqual([]);
      }
    });
  });

  it('BR-136i (PostgreSQL): a crop is withheld from a slice when the same crop outside the slice is a group below k', async (ctx) => {
    if (!ready) return ctx.skip();
    await inRollback(async (tx) => {
      await setK(tx, 3);
      const crop = await insertCrop(tx);
      const taluk = `Fxt${letters(10)}`;
      const elsewhere = `Fxt${letters(10)}`;
      const april = { cropId: crop, plantedOn: '2026-04-10', yieldKg: 10 };
      await farmer(tx, taluk, [april]);
      await farmer(tx, taluk, [april]);
      // In the slice AND (in June) outside it.
      await farmer(tx, taluk, [april, { cropId: crop, plantedOn: '2026-06-10', yieldKg: 3 }]);
      // The same crop in another taluk, one farmer.
      const lone = await farmer(tx, elsewhere, [{ cropId: crop, plantedOn: '2026-04-10', yieldKg: 4 }]);

      const service = createCommunityPlantingService({ db: tx });
      // Region slice: crop everywhere minus crop here would isolate the lone farmer elsewhere.
      expect((await service.getPlantingSummary(farmerScope(), { region: taluk })).byCrop).toEqual([]);
      // Month slice: crop all months minus crop in April would isolate one farmer's June planting.
      expect((await service.getPlantingSummary(farmerScope(), { month: 4, crop })).byCrop).toEqual([]);

      // Move the lone farmer into the taluk: no outside-region group remains, but the June
      // planting still blocks the month slice.
      await tx.query(`UPDATE farms SET taluk = $2 WHERE id = $1`, [lone.farmId, taluk]);
      const region = await service.getPlantingSummary(farmerScope(), { region: taluk });
      expect(region.byCrop.map((c) => [c.cropMasterId, c.farmers, c.quantityKg])).toEqual([[crop, 4, 37]]);
      expect((await service.getPlantingSummary(farmerScope(), { region: taluk, month: 4 })).byCrop).toEqual([]);
    });
  });

  it('BR-136c (PostgreSQL): no migration or seed ships a guessed threshold, so both endpoints fail closed until the owner sets it', async (ctx) => {
    if (!ready) return ctx.skip();
    // The value is an owner decision (rules.md open contradiction 34). When the owner provides
    // it, a new migration inserts it and this test changes with it.
    const res = await pool.query(`SELECT 1 FROM system_config WHERE key = 'community_planting_min_farmers'`);
    expect(res.rows).toHaveLength(0);

    const service = createCommunityPlantingService();
    for (const call of [() => service.getPlantingSummary(farmerScope(), {}), () => service.getPlantingFilters(farmerScope())]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(503);
      expect((error as AppError).code).toBe('COMMUNITY_PLANTING_NOT_CONFIGURED');
    }
  });
});
