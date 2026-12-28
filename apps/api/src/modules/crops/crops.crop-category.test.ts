/**
 * BR-263 item 10 (unit): the farmer's crop lists carry the crop TYPE's category (`categories.slug`
 * and `categories.name`) so the farmer app can group and filter crops by Vegetables / Fruits / ...
 * Three farmer shapes: the crop-master picker, the planted-crop (`FarmCrop`) responses and the
 * Create Listing growable crops. Category is crop-level reference data, so it identifies no farm
 * (BR-16); each shape adds it to its allow-list explicitly.
 *
 * Service-level, against repo fakes: no database. The PostgreSQL + HTTP half is
 * crops.crop-category.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import type { CropsRepo, FarmCropRecord, FarmerCropMasterRecord } from './crops.repo.js';
import {
  adminCropMasterResponse,
  farmCropResponse,
  farmerCropMasterResponse,
  listFarmerCropMasterResponse,
  listFarmCropsResponse,
} from './crops.schema.js';
import { createCropsService, type TransactionRunner } from './crops.service.js';

const FARMER = IDS.farmer;
const PLOT = '50000000-0000-4000-8000-0000000000f1';
const CARROT = '70000000-0000-4000-8000-0000000000f1'; // vegetables, has an image
const MANGO = '70000000-0000-4000-8000-0000000000f2'; // fruits, no image
const ORPHAN = '70000000-0000-4000-8000-0000000000f3'; // category row missing (null)
const CATEGORY_ID = '80000000-0000-4000-8000-0000000000f1';
const CARROT_KEY = 'crop_image/br263q-carrot.png';

const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.crops.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: FARMER,
  userId: IDS.userFarmer,
});

/** crop_master id -> what the repo joins in for it. */
const CROP_TYPES: Record<string, { name: string; imageKey: string | null; categorySlug: string | null; categoryName: string | null }> = {
  [CARROT]: { name: 'Carrot', imageKey: CARROT_KEY, categorySlug: 'vegetables', categoryName: 'Vegetables' },
  [MANGO]: { name: 'Mango', imageKey: null, categorySlug: 'fruits', categoryName: 'Fruits' },
  [ORPHAN]: { name: 'Orphan', imageKey: null, categorySlug: null, categoryName: null },
};

function cropMasterRecord(id: string): FarmerCropMasterRecord {
  const type = CROP_TYPES[id]!;
  return {
    id,
    code: `CRP-${id.slice(-3)}`,
    slug: type.name.toLowerCase(),
    name: type.name,
    nameTa: null,
    categoryId: CATEGORY_ID,
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: null,
    shelfLifeDays: null,
    iconKey: null,
    isActive: true,
    gradeSystem: null,
    durationDays: null,
    storageTemp: null,
    description: null,
    deactivationReason: null,
    createdBy: null,
    createdByName: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: null,
    imageKey: type.imageKey,
    categorySlug: type.categorySlug,
    categoryName: type.categoryName,
  };
}

function farmCropRecord(cropMasterId: string): FarmCropRecord {
  const type = CROP_TYPES[cropMasterId]!;
  return {
    id: newId(),
    plotId: PLOT,
    cropMasterId,
    cropName: type.name,
    cropNameTa: null,
    cropIconKey: null,
    cropImageKey: type.imageKey,
    categorySlug: type.categorySlug,
    categoryName: type.categoryName,
    status: 'GROWING',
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
  };
}

function fakeRepo(initial: FarmCropRecord[] = []) {
  const rows = new Map(initial.map((r) => [r.id, { ...r }]));
  const repo = {
    async listCropMaster() {
      return [CARROT, MANGO, ORPHAN].map(cropMasterRecord);
    },
    async isPlotOwnedByFarmer(_db: Executor, plotId: string, farmerId: string) {
      return plotId === PLOT && farmerId === FARMER;
    },
    async findCropMaster(_db: Executor, id: string) {
      return CROP_TYPES[id] === undefined ? null : { id };
    },
    async createFarmCrop(_db: Executor, data: { cropMasterId: string }) {
      const created = farmCropRecord(data.cropMasterId);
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

function setup(initial: FarmCropRecord[] = []) {
  const storage = new InMemoryBlobStorage('http://api.test');
  const repo = fakeRepo(initial);
  const tx: Executor = {
    query: (async () => ({ rows: [{ id: newId() }], rowCount: 1 })) as unknown as Executor['query'],
  };
  const runTx: TransactionRunner = async (fn) => fn(tx);
  return {
    farmer: createCropsService({ repo, db: tx, runTx, storage }),
  };
}

describe('BR-263q: farmer crop lists carry the crop category (unit)', () => {
  it('BR-263q: the farmer schemas carry categorySlug and categoryName (string or null); the admin crop-master shape does not', () => {
    for (const shape of [farmerCropMasterResponse.shape, farmCropResponse.shape]) {
      expect(shape).toHaveProperty('categorySlug');
      expect(shape).toHaveProperty('categoryName');
      expect(shape.categorySlug.safeParse(null).success).toBe(true);
      expect(shape.categoryName.safeParse('Vegetables').success).toBe(true);
    }
    expect(adminCropMasterResponse.shape).not.toHaveProperty('categorySlug');
    expect(adminCropMasterResponse.shape).not.toHaveProperty('categoryName');
  });

  it('BR-263q: the farmer crop-master picker answers each crop type with its category slug and name, null when the category is missing', async () => {
    const s = setup();

    const list = await s.farmer.listCropMaster(farmerScope);

    expect(listFarmerCropMasterResponse.safeParse(list).success).toBe(true);
    const byId = new Map(list.items.map((c) => [c.id, c]));
    expect(byId.get(CARROT)).toMatchObject({ categorySlug: 'vegetables', categoryName: 'Vegetables' });
    expect(byId.get(MANGO)).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
    expect(byId.get(ORPHAN)).toMatchObject({ categorySlug: null, categoryName: null });
    for (const item of list.items) {
      expect(Object.keys(item).sort()).toEqual(Object.keys(farmerCropMasterResponse.shape).filter((k) => k !== 'createdByName').sort());
    }
  });

  it('BR-263q: farmer list / detail / create / update farm crops carry the crop type category', async () => {
    const carrot = farmCropRecord(CARROT);
    const mango = farmCropRecord(MANGO);
    const s = setup([carrot, mango]);
    const FARM_CROP_KEYS = Object.keys(farmCropResponse.shape).sort();

    const list = await s.farmer.listFarmCrops(farmerScope, PLOT, { limit: 20 });
    expect(listFarmCropsResponse.safeParse(list).success).toBe(true);
    const byId = new Map(list.items.map((c) => [c.id, c]));
    expect(byId.get(carrot.id)).toMatchObject({ categorySlug: 'vegetables', categoryName: 'Vegetables' });
    expect(byId.get(mango.id)).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
    for (const crop of list.items) expect(Object.keys(crop).sort()).toEqual(FARM_CROP_KEYS);

    const detail = await s.farmer.getFarmCrop(farmerScope, mango.id);
    expect(detail).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });

    const created = await s.farmer.createFarmCrop(farmerScope, PLOT, { cropMasterId: CARROT });
    expect(created).toMatchObject({ categorySlug: 'vegetables', categoryName: 'Vegetables' });

    const updated = await s.farmer.updateFarmCrop(farmerScope, mango.id, { notes: 'mulched' });
    expect(updated).toMatchObject({ categorySlug: 'fruits', categoryName: 'Fruits' });
  });

  it('BR-263q: a farm crop record without category fields (an older fake or a missing category) answers null, never undefined', async () => {
    const { categorySlug: _s, categoryName: _n, ...bare } = farmCropRecord(CARROT);
    const s = setup([bare as FarmCropRecord]);

    const detail = await s.farmer.getFarmCrop(farmerScope, bare.id);

    expect(detail.categorySlug).toBeNull();
    expect(detail.categoryName).toBeNull();
    expect(farmCropResponse.safeParse(detail).success).toBe(true);
  });
});
