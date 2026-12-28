/**
 * BR-290 item 1 (unit): the farmer crop master (GET /v1/farmers/me/crop-master) tells the TOHFA
 * Calendar whether a crop is perennial, as one derived boolean `isPerennial`. The fact lives in the
 * admin-only growth pattern (BR-257 / BR-264): a perennial crop's `season_months` are its harvest
 * season, not its sowing months, so without it the calendar would tell a farmer to sow coffee in
 * November. The boolean is exposed; the pattern key itself, and every other admin-only field, stay
 * off the farmer response.
 *
 * Service-level, against a repo fake: no database. The PostgreSQL half (migration 0245, the real
 * SELECT and the seeded crops) is crops.perennial.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS } from '../../test/factories.js';
import type { CropsRepo, FarmerCropMasterRecord } from './crops.repo.js';
import { adminCropMasterResponse, farmerCropMasterResponse, listFarmerCropMasterResponse } from './crops.schema.js';
import { createCropsService } from './crops.service.js';

const COFFEE = '70000000-0000-4000-8000-000000000291';
const BEANS = '70000000-0000-4000-8000-000000000292';
const LEGACY = '70000000-0000-4000-8000-000000000293'; // a fake that knows nothing of isPerennial
const CATEGORY_ID = '80000000-0000-4000-8000-000000000291';

const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.crops.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: IDS.farmer,
  userId: IDS.userFarmer,
});

/** The BR-257 admin-only fields (plus the creator's name) a farmer response must never carry. */
const ADMIN_ONLY = ['growthPatternKey', 'family', 'classification', 'variety', 'suitableZones', 'suitableSoils', 'notes', 'createdByName'];

function record(id: string, name: string, durationDays: string | null, isPerennial: boolean | undefined): FarmerCropMasterRecord {
  return {
    id,
    code: `CRP-${id.slice(-3)}`,
    slug: name.toLowerCase(),
    name,
    nameTa: null,
    categoryId: CATEGORY_ID,
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: [11, 12, 1, 2],
    shelfLifeDays: null,
    iconKey: null,
    isActive: true,
    gradeSystem: null,
    supportedGrades: ['GRADE_1'],
    durationDays,
    storageTemp: null,
    description: null,
    deactivationReason: null,
    createdBy: null,
    createdByName: 'Some Admin',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: null,
    imageKey: null,
    categorySlug: 'dry-goods',
    categoryName: 'Dry Goods',
    ...(isPerennial === undefined ? {} : { isPerennial }),
  };
}

function farmerService() {
  const repo = {
    async listCropMaster() {
      return [record(COFFEE, 'Coffee', '210 days', true), record(BEANS, 'Beans', '70 days', false), record(LEGACY, 'Legacy', null, undefined)];
    },
  } as unknown as CropsRepo;
  return createCropsService({ repo, db: { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor });
}

describe('BR-290a: the farmer crop master carries isPerennial and durationDays, and no admin-only field', () => {
  it('BR-290a: a perennial crop is isPerennial true, an annual false, and a row without the fact false (never absent)', async () => {
    const { items } = await farmerService().listCropMaster(farmerScope);
    const byId = new Map(items.map((i) => [i.id, i as Record<string, unknown>]));

    expect(byId.get(COFFEE)).toMatchObject({ isPerennial: true, durationDays: '210 days' });
    expect(byId.get(BEANS)).toMatchObject({ isPerennial: false, durationDays: '70 days' });
    expect(byId.get(LEGACY)).toMatchObject({ isPerennial: false, durationDays: null });
    for (const item of items) expect(typeof (item as Record<string, unknown>)['isPerennial']).toBe('boolean');
  });

  it('BR-290a: no growthPatternKey, family, variety, suitableZones, suitableSoils, notes or createdByName reaches the farmer', async () => {
    const { items } = await farmerService().listCropMaster(farmerScope);
    for (const item of items) {
      const keys = Object.keys(item);
      for (const leaked of ADMIN_ONLY) expect(keys).not.toContain(leaked);
    }
  });

  it('BR-290a: the response schema requires isPerennial on the farmer item and the admin shape does not gain it', async () => {
    const list = await farmerService().listCropMaster(farmerScope);
    expect(listFarmerCropMasterResponse.safeParse(list).success).toBe(true);
    expect(Object.keys(farmerCropMasterResponse.shape)).toContain('isPerennial');
    const { isPerennial: _drop, ...withoutFlag } = list.items[0] as Record<string, unknown>;
    expect(farmerCropMasterResponse.safeParse(withoutFlag).success).toBe(false);
    expect(Object.keys(adminCropMasterResponse.shape)).not.toContain('isPerennial');
  });
});
