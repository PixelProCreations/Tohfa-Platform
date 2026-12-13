/**
 * BR-253: a farmer may list only a crop they grow (docs/rules.md).
 *
 * Unit tests: ListingsService against a mocked repo and a pass-through transaction runner. What
 * "grows" means in SQL (GROWING/HARVESTED, not deleted, the farmer's own plot) is proven against
 * PostgreSQL in listings-crop-grown.db.test.ts; here we pin the service's half of the contract:
 * the gate's position (before the fair-price ceiling), the error code, the BR-68 replay, and the
 * picker's allow-listed shape.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import type { ListingCertEligibility, ListingRow } from './listings.repo.js';
import { ListingsService } from './listings.service.js';

const FARMER_ID = '00000000-0000-0000-0000-000000000010';
const USER_ID = '00000000-0000-0000-0000-000000000001';
const CROP_ID = '22222222-2222-2222-2222-222222222222';

const actor: Actor = {
  userId: USER_ID,
  roles: [{ code: RoleCode.FARMER }],
  farmerId: FARMER_ID,
  customerId: null,
};

const scope: ResolvedScope = {
  level: ScopeLevel.OWN,
  permission: 'listing.create_own',
  roleCode: RoleCode.FARMER,
  warehouseIds: [],
  zoneIds: [],
  farmerId: FARMER_ID,
  userId: USER_ID,
};

const body = {
  cropId: CROP_ID,
  grade: 'GRADE_1' as const,
  quantityKg: '100.000',
  askingPricePerKg: '50.00',
};

const listing: ListingRow = {
  id: '11111111-1111-1111-1111-111111111111',
  listingNumber: 'LST-2026-0001',
  farmerId: FARMER_ID,
  farmId: null,
  farmCropId: null,
  cropId: CROP_ID,
  cropName: 'Carrot',
  grade: 'GRADE_1',
  quantityKg: '100.000',
  askingPricePerKg: '50.00',
  ceilingPricePerKg: '52.00',
  finalPricePerKg: null,
  finalQuantityKg: null,
  fairPriceId: '33333333-3333-3333-3333-333333333333',
  status: 'PENDING_APPROVAL',
  availableFrom: null,
  photos: [],
  certificationBadges: [],
  version: 1,
  approvedBy: null,
  approvedAt: null,
  rejectedBy: null,
  rejectedAt: null,
  rejectionReason: null,
  rejectionReasonCode: null,
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: null,
};

interface Harness {
  service: ListingsService;
  calls: { growsCrop: unknown[][]; fairPrice: number; listingNumber: number; insert: number; growable: unknown[][] };
  state: { grows: boolean; ceiling: boolean; growableRows: Record<string, unknown>[] };
}

function harness(): Harness {
  const calls: Harness['calls'] = { growsCrop: [], fairPrice: 0, listingNumber: 0, insert: 0, growable: [] };
  const state: Harness['state'] = { grows: true, ceiling: true, growableRows: [] };
  const repo = {
    findFarmerById: async () => ({ id: FARMER_ID, userId: USER_ID, isMarketBlocked: false }),
    findFarmerByUserId: async () => ({ id: FARMER_ID, userId: USER_ID, isMarketBlocked: false }),
    getListingCertEligibility: async (): Promise<ListingCertEligibility> => ({
      eligible: true,
      qualifyingBadges: [],
      pendingCert: null,
      expiredCert: null,
    }),
    getSystemConfig: async () => null,
    countActiveListings: async () => 0,
    farmerGrowsCrop: async (...args: unknown[]) => {
      calls.growsCrop.push(args);
      return state.grows;
    },
    listGrowableCrops: async (...args: unknown[]) => {
      calls.growable.push(args);
      return state.growableRows;
    },
    findEffectiveFairPrice: async () => {
      calls.fairPrice += 1;
      return state.ceiling
        ? { id: listing.fairPriceId, ceilingPrice: '52.00', effectiveFrom: '2026-12-01', effectiveTo: null }
        : null;
    },
    generateListingNumber: async () => {
      calls.listingNumber += 1;
      return 'LST-2026-0001';
    },
    insertListing: async () => {
      calls.insert += 1;
      return listing;
    },
  };
  const service = new ListingsService(
    repo as unknown as ListingsService['repo'],
    async (fn) => fn({} as Executor),
    {} as Executor,
    createInMemoryIdempotencyStore(),
  );
  return { service, calls, state };
}

async function caught(p: Promise<unknown>): Promise<AppError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

describe('BR-253: listing a crop the farmer does not grow (createListing)', () => {
  it('BR-253: a crop the farmer does not grow is 422 LISTING_CROP_NOT_GROWN; no ceiling lookup, no listing number, no insert', async () => {
    const h = harness();
    h.state.grows = false;

    const err = await caught(h.service.createListing(actor, scope, body, randomUUID()));

    expect(err.code).toBe('LISTING_CROP_NOT_GROWN');
    expect(err.status).toBe(422);
    expect(h.calls.fairPrice).toBe(0);
    expect(h.calls.listingNumber).toBe(0);
    expect(h.calls.insert).toBe(0);
  });

  it('BR-253: asks about the resolved farmer and the requested crop, counting only GROWING and HARVESTED plantings', async () => {
    const h = harness();
    await h.service.createListing(actor, scope, body, randomUUID());

    expect(h.calls.growsCrop).toHaveLength(1);
    const [, farmerId, cropId, statuses] = h.calls.growsCrop[0]!;
    expect(farmerId).toBe(FARMER_ID);
    expect(cropId).toBe(CROP_ID);
    expect([...(statuses as string[])].sort()).toEqual(['GROWING', 'HARVESTED']);
  });

  it('BR-253: the grown-crop gate answers before the ceiling lookup (no ceiling AND not grown → LISTING_CROP_NOT_GROWN, not VALIDATION_FAILED)', async () => {
    const h = harness();
    h.state.grows = false;
    h.state.ceiling = false;

    const err = await caught(h.service.createListing(actor, scope, body, randomUUID()));

    expect(err.code).toBe('LISTING_CROP_NOT_GROWN');
  });

  it('BR-253: a crop the farmer grows passes the gate and the listing is created as before', async () => {
    const h = harness();
    const created = await h.service.createListing(actor, scope, body, randomUUID());

    expect(created.id).toBe(listing.id);
    expect(h.calls.fairPrice).toBe(1);
    expect(h.calls.insert).toBe(1);
  });

  it('BR-253 / BR-68: replaying the key of a created listing returns the original listing without re-running the gate', async () => {
    const h = harness();
    const key = randomUUID();
    const first = await h.service.createListing(actor, scope, body, key);

    // The planting is no longer GROWING/HARVESTED (e.g. deleted) when the retry arrives.
    h.state.grows = false;
    const replay = await h.service.createListing(actor, scope, { ...body }, key);

    expect(replay.id).toBe(first.id);
    expect(h.calls.growsCrop).toHaveLength(1);
    expect(h.calls.insert).toBe(1);
  });
});

describe('BR-253: the Create Listing picker (listGrowableCrops)', () => {
  it('BR-253: returns only id, slug, name and nameTa per crop (allow-list), for the caller\'s farmer and the GROWING/HARVESTED statuses', async () => {
    const h = harness();
    h.state.growableRows = [
      { id: CROP_ID, slug: 'carrot', name: 'Carrot', nameTa: 'கேரட்', plotId: 'plot-1', farmName: 'Upper terrace', status: 'GROWING' },
      { id: '44444444-4444-4444-4444-444444444444', slug: 'tea', name: 'Tea', nameTa: null, farmId: 'farm-1' },
    ];

    const result = await h.service.listGrowableCrops(scope);

    expect(result).toEqual({
      items: [
        // BR-263: plus the crop image (null: these crops have none) and (item 10) the crop category
        // (null: these fake rows carry none); still nothing about the plot or farm.
        { id: CROP_ID, slug: 'carrot', name: 'Carrot', nameTa: 'கேரட்', imageUrl: null, categorySlug: null, categoryName: null },
        { id: '44444444-4444-4444-4444-444444444444', slug: 'tea', name: 'Tea', nameTa: null, imageUrl: null, categorySlug: null, categoryName: null },
      ],
    });
    expect(h.calls.growable).toHaveLength(1);
    const [, farmerId, statuses] = h.calls.growable[0]!;
    expect(farmerId).toBe(FARMER_ID);
    expect([...(statuses as string[])].sort()).toEqual(['GROWING', 'HARVESTED']);
  });

  it('BR-253: a caller with no farmer profile gets an empty list, not 403, and the repo is not asked', async () => {
    const h = harness();
    const { farmerId: _farmerId, ...noFarmer } = scope;

    const result = await h.service.listGrowableCrops(noFarmer);

    expect(result).toEqual({ items: [] });
    expect(h.calls.growable).toHaveLength(0);
  });
});
