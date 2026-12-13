/**
 * BR-258m/n against PostgreSQL: the 12 seeded diary categories carry the short display names
 * of the owner's design (farmer app New Entry Step 2 tiles), set by migration
 * 0233_diary_category_short_names.sql and by db/seed/001_reference.sql.
 *
 * The unit tests use their own fixture names, so they cannot notice a wrong seeded name. These
 * tests read the REAL rows, and run the migration's own SQL (read from the file, not copied)
 * inside a transaction that is ROLLED BACK, so nothing survives. Needs a migrated + seeded
 * `*_test` database.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { splitSections } from '../../db/migrationFiles.js';
import { pool } from '../../db/pool.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase } from '../../test/factories.js';

const MIGRATION_FILE = '0233_diary_category_short_names.sql';

/** key -> [old seeded long name, new short name], in sort order. Keys, icons and order unchanged. */
const NAMES: ReadonlyArray<readonly [key: string, oldName: string, newName: string, sortOrder: number, iconKey: string]> = [
  ['land_prep', 'Land Preparation', 'Land Prep', 1, 'mountain'],
  ['sowing_planting', 'Sowing / Planting', 'Sowing', 2, 'sowing_seed'],
  ['nutrient_mgmt', 'Nutrient Management', 'Nutrients', 3, 'nutrients_circle'],
  ['water_mgmt', 'Water Management', 'Water Mgmt', 4, 'water_droplet'],
  ['weed_mgmt', 'Weed Management', 'Weed Mgmt', 5, 'shield'],
  ['pest_mgmt', 'Pest Management', 'Pest Mgmt', 6, 'pest_bug'],
  ['crop_care', 'Crop Care', 'Crop Care', 7, 'scissors'],
  ['monitoring', 'Monitoring & Inspection', 'Monitoring', 8, 'search'],
  ['harvesting', 'Harvesting', 'Harvesting', 9, 'tractor_harvest'],
  ['post_harvest', 'Post-Harvest & Storage', 'Post-Harvest', 10, 'crate_box'],
  ['farm_maintenance', 'Farm Maintenance', 'Maintenance', 11, 'tools_hammer'],
  ['livestock', 'Livestock', 'Livestock', 12, 'paw'],
];
const KEYS = NAMES.map(([key]) => key);

function migrationSections(): { up: string; down: string } {
  const { up, down } = splitSections(readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8'));
  if (down === null) throw new Error(`${MIGRATION_FILE} has no -- +migrate Down section`);
  return { up, down };
}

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

async function namesByKey(tx: pg.ClientBase): Promise<Record<string, string>> {
  const { rows } = await tx.query<{ key: string; name: string }>(
    'SELECT key, name FROM diary_activity_categories WHERE key = ANY($1::text[])',
    [KEYS],
  );
  return Object.fromEntries(rows.map((r) => [r.key, r.name]));
}

/** Everything the migration must NOT touch: the other category columns and every sub-activity. */
async function untouchedSnapshot(tx: pg.ClientBase): Promise<unknown> {
  const categories = await tx.query(
    'SELECT key, name_ta, icon_key, sort_order, is_active FROM diary_activity_categories ORDER BY key',
  );
  const subs = await tx.query('SELECT * FROM diary_sub_activities ORDER BY key');
  return { categories: categories.rows, subs: subs.rows };
}

describeIfDatabase('BR-258m/n diary category short display names (migration 0233)', () => {
  let ready = false;

  beforeAll(async () => {
    ready = await requireDatabaseTables('diary_activity_categories', 'diary_sub_activities');
  });

  it('BR-258m: the seeded diary categories carry the short display names', async (ctx) => {
    if (!ready) return ctx.skip();
    const { rows } = await pool.query<{ key: string; name: string; sort_order: number; icon_key: string | null }>(
      'SELECT key, name, sort_order, icon_key FROM diary_activity_categories WHERE key = ANY($1::text[]) ORDER BY sort_order',
      [KEYS],
    );
    expect(rows.map((r) => [r.key, r.name, r.sort_order, r.icon_key])).toEqual(
      NAMES.map(([key, , newName, sortOrder, iconKey]) => [key, newName, sortOrder, iconKey]),
    );
  });

  it('BR-258n: the migration renames only a category still carrying its old seeded name, keeps an admin-edited name, is idempotent, and touches nothing else', async (ctx) => {
    if (!ready) return ctx.skip();
    const { up, down } = migrationSections();
    await inRolledBackTx(async (tx) => {
      // Back to the pre-migration state (every old long name), then an admin edits two names:
      // one category the owner renames (land_prep) and one whose name does not change (livestock).
      await tx.query(down);
      expect(await namesByKey(tx)).toEqual(Object.fromEntries(NAMES.map(([key, oldName]) => [key, oldName])));
      await tx.query(`UPDATE diary_activity_categories SET name = 'Our Land Work' WHERE key = 'land_prep'`);
      await tx.query(`UPDATE diary_activity_categories SET name = 'Cattle & Goats' WHERE key = 'livestock'`);
      const before = await untouchedSnapshot(tx);

      const expected = {
        ...Object.fromEntries(NAMES.map(([key, , newName]) => [key, newName])),
        land_prep: 'Our Land Work',
        livestock: 'Cattle & Goats',
      };
      await tx.query(up);
      expect(await namesByKey(tx)).toEqual(expected);
      expect(await untouchedSnapshot(tx)).toEqual(before);

      // Idempotent: a second run changes nothing.
      await tx.query(up);
      expect(await namesByKey(tx)).toEqual(expected);
      expect(await untouchedSnapshot(tx)).toEqual(before);

      // Down restores only the names that still carry the short name; the admin edits stay.
      await tx.query(down);
      expect(await namesByKey(tx)).toEqual({
        ...Object.fromEntries(NAMES.map(([key, oldName]) => [key, oldName])),
        land_prep: 'Our Land Work',
        livestock: 'Cattle & Goats',
      });
      expect(await untouchedSnapshot(tx)).toEqual(before);
    });
  });
});
