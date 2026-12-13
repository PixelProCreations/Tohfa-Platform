/**
 * BR-290 item 1 against PostgreSQL: migration 0245's `crop_growth_patterns.is_perennial` and the
 * farmer crop-master SELECT that derives `isPerennial` from it (LEFT JOIN on the crop's pattern).
 *
 * Every test runs inside ONE transaction that is ROLLED BACK; the crop-detail seed's own
 * transaction is a savepoint of it, so it can run against a shared `*_test` database. Needs
 * migrations through 0245 and db/seed/001_reference.sql's 30 crops.
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import { CROP_DETAILS } from '../../seed/crop-details/cropDetails.data.js';
import { runCropDetailsSeed } from '../../seed/crop-details/cropDetailsSeed.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS } from '../../test/factories.js';
import { cropsRepo } from './crops.repo.js';
import { createCropsService, type TransactionRunner } from './crops.service.js';

let ready = false;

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

function savepointRunner(tx: Executor): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br290_${depth++}`;
    await tx.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(tx);
      await tx.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
}

const farmerScope = () =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: IDS.userFarmer });

const farmerList = async (tx: Executor) => (await createCropsService({ repo: cropsRepo, db: tx, runTx: savepointRunner(tx) }).listCropMaster(farmerScope())).items;

/** The 9 crops the crop-detail seed puts on the `perennial_tree` growth pattern. */
const PERENNIAL_NAMES = ['Avocado', 'Black Pepper', 'Cardamom', 'Coffee', 'Orange', 'Passion Fruit', 'Peach', 'Pear', 'Plum'];

describeIfDatabase('BR-290b: isPerennial on the farmer crop master (rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables('crop_master', 'crop_growth_patterns', 'crop_growth_pattern_stages', 'crop_milestone_templates', 'audit_log');
  });

  it('BR-290b: migration 0245 marks exactly the perennial_tree growth pattern perennial', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const rows = (await tx.query<{ key: string; is_perennial: boolean }>(`SELECT key, is_perennial FROM crop_growth_patterns ORDER BY key`)).rows;
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.filter((r) => r.is_perennial).map((r) => r.key)).toEqual(['perennial_tree']);
    });
  });

  it('BR-290b: after the crop-detail seed, the farmer list marks exactly the perennial_tree crops isPerennial and no admin field leaks', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const report = await runCropDetailsSeed({ runTx: savepointRunner(tx), log: () => undefined });
      expect(report.missingSlugs).toEqual([]);

      const patternOf = new Map(
        (await tx.query<{ id: string; growth_pattern_key: string | null }>(`SELECT id, growth_pattern_key FROM crop_master WHERE deleted_at IS NULL`)).rows.map((r) => [
          r.id,
          r.growth_pattern_key,
        ]),
      );
      const items = await farmerList(tx);
      expect(items.length).toBeGreaterThanOrEqual(30);
      for (const item of items) {
        const record = item as Record<string, unknown>;
        expect(record['isPerennial'], item.name).toBe(patternOf.get(item.id) === 'perennial_tree');
        expect(Object.keys(record)).not.toContain('growthPatternKey');
        expect(record).toHaveProperty('durationDays');
      }
      const seededSlugs = new Set(CROP_DETAILS.map((c) => c.slug));
      const seededPerennials = items
        .filter((i) => seededSlugs.has(i.slug) && (i as Record<string, unknown>)['isPerennial'] === true)
        .map((i) => i.name)
        .sort();
      expect(seededPerennials).toEqual(PERENNIAL_NAMES);
    });
  });

  it('BR-290b: a crop with no pattern, or on a pattern not marked perennial, is false; the flag is read from the data', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await runCropDetailsSeed({ runTx: savepointRunner(tx), log: () => undefined });
      const idOf = async (slug: string) => (await tx.query<{ id: string }>(`SELECT id FROM crop_master WHERE slug = $1 AND deleted_at IS NULL`, [slug])).rows[0]!.id;
      const coffee = await idOf('coffee');
      const orange = await idOf('orange');
      const beans = await idOf('beans');

      // null pattern
      await tx.query(`UPDATE crop_master SET growth_pattern_key = NULL WHERE id = $1`, [coffee]);
      // a pattern added later without the flag: the column default keeps it non-perennial
      await tx.query(`INSERT INTO crop_growth_patterns (key, name, sort_order) VALUES ('br290_new', 'BR-290 new', 99)`);
      await tx.query(`UPDATE crop_master SET growth_pattern_key = 'br290_new' WHERE id = $1`, [orange]);
      // data, not a code constant: marking another pattern perennial flips its crops
      await tx.query(`UPDATE crop_growth_patterns SET is_perennial = true WHERE key = 'pods'`);

      const byId = new Map((await farmerList(tx)).map((i) => [i.id, i as Record<string, unknown>]));
      expect(byId.get(coffee)!['isPerennial']).toBe(false);
      expect(byId.get(orange)!['isPerennial']).toBe(false);
      expect(byId.get(beans)!['isPerennial']).toBe(true);
    });
  });
});
