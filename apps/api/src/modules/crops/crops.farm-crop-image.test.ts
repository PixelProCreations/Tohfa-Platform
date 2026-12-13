/**
 * BR-263 (unit), farm crops: a farmer's planted-crop response carries its crop type's picture as
 * `cropImageUrl`, the same short-lived signed URL the crop master responses carry as `imageUrl`,
 * or null when the crop type has no image. The storage key itself never leaves the API.
 *
 * Service-level, against an in-memory repo fake and an in-memory blob storage: no database.
 * The PostgreSQL + HTTP half is crops.farm-crop-image.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import { CROP_IMAGE_READ_URL_TTL_MINUTES } from './cropImage.js';
import type { CropsRepo, FarmCropRecord } from './crops.repo.js';
import { farmCropResponse, listFarmCropsResponse, type FarmCropResponse } from './crops.schema.js';
import { createAdminFarmerCropsService, createCropsService, type TransactionRunner } from './crops.service.js';

const FARMER = IDS.farmer;
const PLOT = '50000000-0000-4000-8000-0000000000e1';
const CARROT = '70000000-0000-4000-8000-0000000000e1'; // has an image
const LEEK = '70000000-0000-4000-8000-0000000000e2'; // has none
const CARROT_KEY = 'crop_image/br263-farm-crop-carrot.png';

const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.crops.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: FARMER,
  userId: IDS.userFarmer,
});

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.farmers.crops.manage',
  roleCode: RoleCode.SUPER_ADMIN,
  userId: IDS.userSuperAdmin,
});

/** The keys of farmCropResponse: the allow-list every farm crop response is exactly. */
const FARM_CROP_KEYS = Object.keys(farmCropResponse.shape).sort();

/** crop_master id -> what the repo joins in for it (name, icon, image key). */
const CROP_TYPES: Record<string, { name: string; imageKey: string | null }> = {
  [CARROT]: { name: 'Carrot', imageKey: CARROT_KEY },
  [LEEK]: { name: 'Leek', imageKey: null },
};

function record(cropMasterId: string, overrides: Partial<FarmCropRecord> = {}): FarmCropRecord {
  const type = CROP_TYPES[cropMasterId]!;
  return {
    id: newId(),
    plotId: PLOT,
    cropMasterId,
    cropName: type.name,
    cropNameTa: null,
    cropIconKey: 'leaf',
    cropImageKey: type.imageKey,
    status: 'PLANNED',
    plantedOn: null,
    expectedHarvestOn: null,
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
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: null,
    createdByAdminId: null,
    createdByAdminName: null,
    addedOnBehalf: false,
    ...overrides,
  };
}

/** The farm crop methods of the repo, over an in-memory map (only this farmer's plot exists). */
function fakeRepo(initial: FarmCropRecord[] = []) {
  const rows = new Map(initial.map((r) => [r.id, { ...r }]));
  const repo = {
    async isPlotOwnedByFarmer(_db: Executor, plotId: string, farmerId: string) {
      return plotId === PLOT && farmerId === FARMER;
    },
    async findCropMaster(_db: Executor, id: string) {
      return CROP_TYPES[id] === undefined ? null : { id };
    },
    async createFarmCrop(_db: Executor, data: { cropMasterId: string; createdByAdminId?: string | null }) {
      const created = record(data.cropMasterId, {
        createdByAdminId: data.createdByAdminId ?? null,
        addedOnBehalf: (data.createdByAdminId ?? null) !== null,
      });
      rows.set(created.id, created);
      return created.id;
    },
    async findFarmCrop(_db: Executor, farmerId: string, id: string) {
      const r = rows.get(id);
      return r === undefined || farmerId !== FARMER ? null : { ...r };
    },
    async listFarmCrops(_db: Executor, args: { plotId: string }) {
      return { items: [...rows.values()].filter((r) => r.plotId === args.plotId).map((r) => ({ ...r })), next: null };
    },
    async updateFarmCrop(_db: Executor, farmerId: string, id: string, patch: Record<string, unknown>) {
      const r = rows.get(id);
      if (r === undefined || farmerId !== FARMER) return false;
      rows.set(id, { ...r, ...patch } as FarmCropRecord);
      return true;
    },
  };
  return repo as unknown as CropsRepo;
}

/** Every query answers one row (so the admin's farmer-visibility check passes); audit inserts are kept. */
function recordingTx() {
  const audits: unknown[][] = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[] = []) => {
      if (text.includes('INSERT INTO audit_log')) audits.push(params);
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  return { tx, audits };
}

function setup(initial: FarmCropRecord[] = []) {
  const storage = new InMemoryBlobStorage('http://api.test');
  const repo = fakeRepo(initial);
  const { tx, audits } = recordingTx();
  const runTx: TransactionRunner = async (fn) => fn(tx);
  const farmer = createCropsService({ repo, db: tx, runTx, storage });
  const admin = createAdminFarmerCropsService({ repo, db: tx, runTx, storage });
  return { farmer, admin, audits };
}

function expectSignedUrlFor(url: string | null | undefined, key: string): void {
  expect(url).toEqual(expect.any(String));
  const parsed = new URL(url!);
  expect(parsed.pathname).toBe(`/storage/${key}`);
  expect(parsed.searchParams.get('sig')).toMatch(/^[0-9a-f]{16,}$/);
  const ttlMs = Date.parse(parsed.searchParams.get('expires') ?? '') - Date.now();
  expect(ttlMs).toBeGreaterThan(0);
  expect(ttlMs).toBeLessThanOrEqual(CROP_IMAGE_READ_URL_TTL_MINUTES * 60_000 + 1000);
}

/** Exactly the allow-list, a valid response, and neither the key nor a key-shaped property. */
function expectFarmCropShape(crop: FarmCropResponse): void {
  expect(farmCropResponse.safeParse(crop).success).toBe(true);
  expect(Object.keys(crop).sort()).toEqual(FARM_CROP_KEYS);
  expect(crop).not.toHaveProperty('cropImageKey');
  expect(crop).not.toHaveProperty('imageKey');
  expect(JSON.stringify(crop)).not.toContain(`"${CARROT_KEY}"`);
}

describe('BR-263 farm crop picture (unit)', () => {
  it('BR-263o: the farm crop response schema carries cropImageUrl (string or null) and no image key', () => {
    expect(FARM_CROP_KEYS).toContain('cropImageUrl');
    expect(FARM_CROP_KEYS).not.toContain('cropImageKey');
    expect(farmCropResponse.shape.cropImageUrl.safeParse(null).success).toBe(true);
    expect(farmCropResponse.shape.cropImageUrl.safeParse('https://x.test/a.png').success).toBe(true);
  });

  it('BR-263o: the farmer crop list signs the crop type image key into cropImageUrl, null for a crop type without one', async () => {
    const carrot = record(CARROT);
    const leek = record(LEEK);
    const s = setup([carrot, leek]);

    const list = await s.farmer.listFarmCrops(farmerScope, PLOT, { limit: 20 });

    expect(listFarmCropsResponse.safeParse(list).success).toBe(true);
    const byId = new Map(list.items.map((c) => [c.id, c]));
    expectSignedUrlFor(byId.get(carrot.id)?.cropImageUrl, CARROT_KEY);
    expect(byId.get(leek.id)?.cropImageUrl).toBeNull();
    for (const crop of list.items) expectFarmCropShape(crop);
  });

  it('BR-263o: the farmer crop detail, create and update responses carry the same signed cropImageUrl', async () => {
    const carrot = record(CARROT);
    const s = setup([carrot]);

    const detail = await s.farmer.getFarmCrop(farmerScope, carrot.id);
    expectSignedUrlFor(detail.cropImageUrl, CARROT_KEY);
    expectFarmCropShape(detail);

    const created = await s.farmer.createFarmCrop(farmerScope, PLOT, { cropMasterId: CARROT });
    expectSignedUrlFor(created.cropImageUrl, CARROT_KEY);
    expectFarmCropShape(created);

    const createdLeek = await s.farmer.createFarmCrop(farmerScope, PLOT, { cropMasterId: LEEK });
    expect(createdLeek.cropImageUrl).toBeNull();
    expectFarmCropShape(createdLeek);

    const updated = await s.farmer.updateFarmCrop(farmerScope, carrot.id, { notes: 'mulched' });
    expectSignedUrlFor(updated.cropImageUrl, CARROT_KEY);
    expectFarmCropShape(updated);
  });

  it('BR-263o: the admin on-behalf list, create and update carry cropImageUrl; the audit rows carry neither the URL nor the key', async () => {
    const carrot = record(CARROT);
    const s = setup([carrot]);

    const list = await s.admin.listFarmCrops(adminScope, FARMER, PLOT, { limit: 20 });
    expectSignedUrlFor(list.items[0]?.cropImageUrl, CARROT_KEY);
    for (const crop of list.items) expectFarmCropShape(crop);

    const created = await s.admin.createFarmCrop(adminScope, FARMER, PLOT, { cropMasterId: CARROT });
    expectSignedUrlFor(created.cropImageUrl, CARROT_KEY);
    expectFarmCropShape(created);

    const updated = await s.admin.updateFarmCrop(adminScope, FARMER, carrot.id, { notes: 'checked' });
    expectSignedUrlFor(updated.cropImageUrl, CARROT_KEY);
    expectFarmCropShape(updated);

    // A signed URL is a short-lived credential and the key is internal: neither is audited, and
    // a re-signed URL never shows up as a changed field.
    expect(s.audits).toHaveLength(2);
    for (const params of s.audits) {
      const text = JSON.stringify(params);
      expect(text).not.toContain('cropImageUrl');
      expect(text).not.toContain('cropImageKey');
      expect(text).not.toContain(CARROT_KEY);
    }
  });
});
