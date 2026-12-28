/**
 * BR-266 unit tests: the admin crop form's option lists (scientific / botanical name, family,
 * classification, variety) come from the server: the seeded `crop_attribute_options` reference
 * rows UNION the values already saved on non-deleted crops, de-duplicated case-insensitively
 * (seed casing wins, else first seen) and sorted case-insensitively.
 *
 * A mocked repo only; the table, its seed, its uniqueness and the HTTP endpoint are proved against
 * PostgreSQL in crops.attribute-options.db.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS } from '../../test/factories.js';
import type { CropAttributeOptionRow, CropsRepo } from './crops.repo.js';
import { cropAttributeOptionsResponse } from './crops.schema.js';
import { createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.crop_taxonomy.manage',
  roleCode: RoleCode.SUPER_ADMIN,
  userId: IDS.userTohfaAdmin,
});

function serviceWith(rows: CropAttributeOptionRow[]) {
  const calls: string[] = [];
  const repo = {
    async listCropAttributeOptionRows(_db: Executor) {
      calls.push('listCropAttributeOptionRows');
      return rows;
    },
  };
  const db: Executor = { query: (async () => ({ rows: [], rowCount: 0 })) as unknown as Executor['query'] };
  const runTx: TransactionRunner = async (fn) => fn(db);
  return { admin: createCropTaxonomyAdminService({ repo: repo as unknown as CropsRepo, db, runTx }), calls };
}

const seed = (kind: CropAttributeOptionRow['kind'], value: string): CropAttributeOptionRow => ({ kind, value, fromSeed: true });
const crop = (kind: CropAttributeOptionRow['kind'], value: string): CropAttributeOptionRow => ({ kind, value, fromSeed: false });

describe('BR-266: crop attribute options merge the seed list with values saved on crops', () => {
  it('BR-266: each kind lands in its own list, sorted case-insensitively, in one repo read', async () => {
    const { admin, calls } = serviceWith([
      seed('FAMILY', 'Solanaceae'),
      seed('FAMILY', 'apiaceae-lower-seed'),
      seed('FAMILY', 'Brassicaceae'),
      seed('BOTANICAL_NAME', 'Daucus carota'),
      seed('CLASSIFICATION', 'Root Crop'),
      seed('VARIETY', 'Nantes'),
      crop('VARIETY', 'kufri Jyoti'),
      crop('CLASSIFICATION', 'Bulb'),
      crop('BOTANICAL_NAME', 'Allium sativum'),
    ]);
    const out = await admin.listAttributeOptions(adminScope);
    expect(out).toEqual({
      botanicalNames: ['Allium sativum', 'Daucus carota'],
      families: ['apiaceae-lower-seed', 'Brassicaceae', 'Solanaceae'],
      classifications: ['Bulb', 'Root Crop'],
      varieties: ['kufri Jyoti', 'Nantes'],
    });
    expect(cropAttributeOptionsResponse.safeParse(out).success).toBe(true);
    expect(calls).toEqual(['listCropAttributeOptionRows']);
  });

  it('BR-266: a value equal ignoring case appears once, with the seed casing even when a crop row comes first', async () => {
    const { admin } = serviceWith([
      crop('FAMILY', 'APIACEAE'),
      seed('FAMILY', 'Apiaceae'),
      crop('FAMILY', 'apiaceae'),
      crop('CLASSIFICATION', 'leafy vegetable'),
      seed('CLASSIFICATION', 'Leafy Vegetable'),
    ]);
    const out = await admin.listAttributeOptions(adminScope);
    expect(out.families).toEqual(['Apiaceae']);
    expect(out.classifications).toEqual(['Leafy Vegetable']);
  });

  it('BR-266: a crop-only value keeps the casing it was first seen with', async () => {
    const { admin } = serviceWith([crop('VARIETY', 'Ooty Local'), crop('VARIETY', 'OOTY LOCAL'), crop('VARIETY', 'ooty local')]);
    expect((await admin.listAttributeOptions(adminScope)).varieties).toEqual(['Ooty Local']);
  });

  it('BR-266: the same text under two kinds is listed under both (kinds never mix)', async () => {
    const { admin } = serviceWith([seed('CLASSIFICATION', 'Spice'), crop('VARIETY', 'Spice')]);
    const out = await admin.listAttributeOptions(adminScope);
    expect(out.classifications).toEqual(['Spice']);
    expect(out.varieties).toEqual(['Spice']);
    expect(out.families).toEqual([]);
  });

  it('BR-266: surrounding whitespace is trimmed and blank values are dropped', async () => {
    const { admin } = serviceWith([crop('FAMILY', '  Rosaceae '), seed('FAMILY', 'Rosaceae'), crop('FAMILY', '   '), crop('FAMILY', '')]);
    expect((await admin.listAttributeOptions(adminScope)).families).toEqual(['Rosaceae']);
  });

  it('BR-266: with no rows every list is empty, and the response schema is strict', async () => {
    const { admin } = serviceWith([]);
    const out = await admin.listAttributeOptions(adminScope);
    expect(out).toEqual({ botanicalNames: [], families: [], classifications: [], varieties: [] });
    expect(cropAttributeOptionsResponse.safeParse({ ...out, extra: [] }).success).toBe(false);
    expect(cropAttributeOptionsResponse.safeParse({ botanicalNames: [], families: [], classifications: [] }).success).toBe(false);
  });
});
