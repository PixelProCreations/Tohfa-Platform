/**
 * BR-253 against PostgreSQL: what "the farmer grows this crop" means in SQL, for both the
 * Create Listing picker (listingsRepo.listGrowableCrops) and the create gate
 * (listingsRepo.farmerGrowsCrop, through ListingsService.createListing).
 *
 * Every test runs inside one transaction that is ROLLED BACK, so nothing is committed. Needs a
 * migrated + seeded `*_test` database (categories from 001_reference.sql).
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  insertCrop,
  insertFarmerWithPlot,
  insertUser,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { describeIfDatabase } from '../../test/factories.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { listingsRepo } from './listings.repo.js';
import { getTodayKolkata, LISTABLE_FARM_CROP_STATUSES, ListingsService } from './listings.service.js';

async function inRolledBackTx(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await requireTestDatabaseName(client);
    await client.query('BEGIN');
    await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

/** A farmer who passes every other listing gate: verified PGS certificate, not market-blocked. */
async function listableFarmer(tx: pg.PoolClient): Promise<{ farmerId: string; actor: Actor; scope: ResolvedScope }> {
  const { userId, farmerId } = await insertFarmerWithPlot(tx);
  const verifier = await insertUser(tx, 'ADMIN', 'BR-253 Verifier');
  await tx.query(
    `INSERT INTO certifications
       (farmer_id, cert_type, cert_number, issuing_body, issued_on, expires_on,
        verification_status, verified_by, verified_at)
     VALUES ($1, 'PGS', $2, 'Test Body', $3::date - 30, $3::date + 365, 'VERIFIED', $4, now())`,
    [farmerId, `PGS/BR253/${farmerId}`, getTodayKolkata(), verifier],
  );
  await tx.query(`UPDATE farmers SET is_market_blocked = false WHERE id = $1`, [farmerId]);
  const actor: Actor = { userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null };
  const scope: ResolvedScope = {
    level: ScopeLevel.OWN,
    permission: 'listing.create_own',
    roleCode: RoleCode.FARMER,
    warehouseIds: [],
    zoneIds: [],
    farmerId,
    userId,
  };
  return { farmerId, actor, scope };
}

const grows = (tx: pg.PoolClient, farmerId: string, cropId: string) =>
  listingsRepo.farmerGrowsCrop(tx, farmerId, cropId, LISTABLE_FARM_CROP_STATUSES);

const pickerIds = async (tx: pg.PoolClient, farmerId: string) =>
  (await listingsRepo.listGrowableCrops(tx, farmerId, LISTABLE_FARM_CROP_STATUSES)).map((c) => c.id);

describeIfDatabase('BR-253: a farmer may list only a crop they grow (PostgreSQL, rolled back)', () => {
  it('BR-253: GROWING and HARVESTED count; PLANNED and FAILED do not', async (ctx) => {
    if (!(await requireDatabaseTables('farm_crops', 'crop_master', 'plots', 'farms'))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { farmerId } = await insertFarmerWithPlot(tx);
      const growing = await insertCrop(tx);
      const harvested = await insertCrop(tx);
      const planned = await insertCrop(tx);
      const failed = await insertCrop(tx);
      await plantFarmCrop(tx, farmerId, growing, 'GROWING');
      await plantFarmCrop(tx, farmerId, harvested, 'HARVESTED');
      await plantFarmCrop(tx, farmerId, planned, 'PLANNED');
      await plantFarmCrop(tx, farmerId, failed, 'FAILED');

      expect(await grows(tx, farmerId, growing)).toBe(true);
      expect(await grows(tx, farmerId, harvested)).toBe(true);
      expect(await grows(tx, farmerId, planned)).toBe(false);
      expect(await grows(tx, farmerId, failed)).toBe(false);

      expect((await pickerIds(tx, farmerId)).sort()).toEqual([growing, harvested].sort());
    });
  });

  it('BR-253: a soft-deleted planting, plot or farm does not count, and neither does another farmer\'s plot', async (ctx) => {
    if (!(await requireDatabaseTables('farm_crops', 'crop_master', 'plots', 'farms'))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { farmerId } = await insertFarmerWithPlot(tx);
      const other = await insertFarmerWithPlot(tx);
      const deletedCrop = await insertCrop(tx);
      const deletedPlot = await insertCrop(tx);
      const deletedFarm = await insertCrop(tx);
      const othersCrop = await insertCrop(tx);

      const a = await plantFarmCrop(tx, farmerId, deletedCrop);
      await tx.query(`UPDATE farm_crops SET deleted_at = now() WHERE id = $1`, [a.farmCropId]);
      const b = await plantFarmCrop(tx, farmerId, deletedPlot);
      await tx.query(`UPDATE plots SET deleted_at = now() WHERE id = $1`, [b.plotId]);
      const c = await plantFarmCrop(tx, farmerId, deletedFarm);
      await tx.query(`UPDATE farms SET deleted_at = now() WHERE id = $1`, [c.farmId]);
      await plantFarmCrop(tx, other.farmerId, othersCrop);

      for (const crop of [deletedCrop, deletedPlot, deletedFarm, othersCrop]) {
        expect(await grows(tx, farmerId, crop)).toBe(false);
      }
      expect(await pickerIds(tx, farmerId)).toEqual([]);
      expect(await pickerIds(tx, other.farmerId)).toEqual([othersCrop]);
    });
  });

  it('BR-253: a crop grown on two plots is offered once, with only id, slug, name and nameTa; an inactive crop is not offered', async (ctx) => {
    if (!(await requireDatabaseTables('farm_crops', 'crop_master', 'plots', 'farms'))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { farmerId } = await insertFarmerWithPlot(tx);
      const twice = await insertCrop(tx);
      const inactive = await insertCrop(tx);
      await plantFarmCrop(tx, farmerId, twice, 'GROWING');
      await plantFarmCrop(tx, farmerId, twice, 'HARVESTED');
      await plantFarmCrop(tx, farmerId, inactive, 'GROWING');
      await tx.query(`UPDATE crop_master SET is_active = false WHERE id = $1`, [inactive]);

      const items = await listingsRepo.listGrowableCrops(tx, farmerId, LISTABLE_FARM_CROP_STATUSES);
      expect(items).toHaveLength(1);
      // BR-263: the repo also selects the crop image key (the service signs it; it never leaves the API)
      // and (item 10) the crop type's category slug and name.
      expect(Object.keys(items[0]!).sort()).toEqual(['categoryName', 'categorySlug', 'id', 'imageKey', 'name', 'nameTa', 'slug']);
      expect(items[0]!.id).toBe(twice);
    });
  });

  it('BR-253: createListing refuses a crop the farmer does not grow with 422 LISTING_CROP_NOT_GROWN and inserts nothing; a grown crop is listed', async (ctx) => {
    if (!(await requireDatabaseTables('farm_crops', 'produce_listings', 'fair_prices', 'certifications'))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f = await listableFarmer(tx);
      const admin = await insertUser(tx, 'ADMIN', 'BR-253 Pricing Admin');
      const notGrown = await insertCrop(tx);
      const grown = await insertCrop(tx);
      for (const cropId of [notGrown, grown]) {
        await tx.query(
          `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by) VALUES ($1, 'GRADE_1', '52.00', '2020-01-01', $2)`,
          [cropId, admin],
        );
      }
      await plantFarmCrop(tx, f.farmerId, notGrown, 'PLANNED');
      await plantFarmCrop(tx, f.farmerId, grown, 'GROWING');

      const service = new ListingsService(listingsRepo, async (fn) => fn(tx), tx, createInMemoryIdempotencyStore());
      const body = (cropId: string) => ({ cropId, grade: 'GRADE_1' as const, quantityKg: '100.000', askingPricePerKg: '50.00' });

      const err = await service.createListing(f.actor, f.scope, body(notGrown), randomUUID()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('LISTING_CROP_NOT_GROWN');
      expect((err as AppError).status).toBe(422);

      const created = await service.createListing(f.actor, f.scope, body(grown), randomUUID());
      expect(created.cropId).toBe(grown);

      const rows = await tx.query<{ crop_id: string }>(`SELECT crop_id FROM produce_listings WHERE farmer_id = $1`, [f.farmerId]);
      expect(rows.rows.map((r) => r.crop_id)).toEqual([grown]);

      expect(await service.listGrowableCrops(f.scope)).toEqual({
        items: [expect.objectContaining({ id: grown })],
      });
    });
  });
});
