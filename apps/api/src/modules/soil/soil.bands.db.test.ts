/**
 * BR-40: the soil classification bands seeded into system_config by migration
 * 0215_soil_classification_config.sql (owner-approved values from the design;
 * resolves docs/rules.md open contradiction 15).
 *
 * The unit tests in soil.test.ts use their own mock BANDS, so they cannot
 * notice a wrong seeded value. These tests read the REAL rows through the
 * real repo and run every boundary reading through the real classify function:
 * a seeded `high` off by 0.01 flips a label here, not in production.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { splitSections } from '../../db/migrationFiles.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import { requireDatabaseTables } from '../../test/dbFixtures.js';
import { describeIfDatabase } from '../../test/factories.js';
import { SOIL_CLASSIFICATION_CONFIG_KEYS, soilRepo, type SoilMetricKey } from './soil.repo.js';
import { classifySoilMetric } from './soil.service.js';

const MIGRATION_FILE = '0215_soil_classification_config.sql';

/** [metric, reading, expected label] — the design's boundaries, both sides of each edge. */
const BOUNDARY_READINGS: ReadonlyArray<readonly [SoilMetricKey, number, string]> = [
  // EC: <= 1.0 Normal, (1.0, 2.0] Slight, > 2.0 Saline (low = 1.01, see the migration).
  ['ec', 1.0, 'Normal'],
  ['ec', 1.01, 'Slight'],
  ['ec', 2.0, 'Slight'],
  ['ec', 2.01, 'Saline'],
  ['ph', 5.99, 'Acidic'],
  ['ph', 6.0, 'Good'],
  ['ph', 7.5, 'Good'],
  ['ph', 7.51, 'Alkaline'],
  ['organicCarbon', 0.5, 'Low'],
  ['organicCarbon', 0.51, 'Medium'],
  ['organicCarbon', 0.75, 'Medium'],
  ['organicCarbon', 0.76, 'High'],
  ['tds', 500, 'Good'],
  ['tds', 501, 'High'],
  ['potassium', 110, 'Good'],
  ['potassium', 280, 'Good'],
  ['potassium', 281, 'High'],
  ['nitrogen', 279, 'Low'],
  ['nitrogen', 560, 'Medium'],
  ['nitrogen', 561, 'High'],
  ['phosphorus', 9.99, 'Low'],
  ['phosphorus', 25, 'Medium'],
  ['phosphorus', 25.01, 'High'],
];

const SEVEN_KEYS = Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS);

function migrationSections(): { up: string; down: string } {
  const { up, down } = splitSections(readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8'));
  if (down === null) throw new Error(`${MIGRATION_FILE} has no -- +migrate Down section`);
  return { up, down };
}

describeIfDatabase('BR-40 soil classification bands (migration 0215)', () => {
  let ready = false;

  beforeAll(async () => {
    ready = await requireDatabaseTables('system_config');
  });

  it('BR-40: the migrated bands classify every design boundary reading through the real classifier', async (ctx) => {
    if (!ready) return ctx.skip();
    const { pool } = await import('../../db/pool.js');

    const bands = await soilRepo.getClassificationBands(pool);

    expect(Object.keys(bands).sort()).toEqual(Object.keys(SOIL_CLASSIFICATION_CONFIG_KEYS).sort());
    for (const band of Object.values(bands)) {
      // jsonb numbers, not numeric strings: a string '1.01' would compare lexically.
      expect(typeof band.low).toBe('number');
      expect(typeof band.high).toBe('number');
    }
    const actual = BOUNDARY_READINGS.map(([metric, reading]) => [
      metric,
      reading,
      classifySoilMetric(metric, reading, bands[metric]),
    ]);
    expect(actual).toEqual(BOUNDARY_READINGS);
  });

  it('BR-40: re-applying the migration is idempotent and never overwrites an admin-set band', async (ctx) => {
    if (!ready) return ctx.skip();
    const { pool } = await import('../../db/pool.js');
    const { up } = migrationSections();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(up);
      await client.query(
        `UPDATE system_config SET value = jsonb_set(value, '{high}', '9'::jsonb) WHERE key = $1`,
        [SOIL_CLASSIFICATION_CONFIG_KEYS.ph],
      );
      await client.query(up);

      const { rows } = await client.query<{ key: string; high: number }>(
        `SELECT key, (value->>'high')::numeric::float8 AS high FROM system_config WHERE key = ANY($1::text[])`,
        [SEVEN_KEYS],
      );
      expect(rows).toHaveLength(7);
      expect(rows.find((r) => r.key === SOIL_CLASSIFICATION_CONFIG_KEYS.ph)?.high).toBe(9);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('BR-40: the Down section deletes exactly the seven soil classification keys', async (ctx) => {
    if (!ready) return ctx.skip();
    const { pool } = await import('../../db/pool.js');
    const { up, down } = migrationSections();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(up);
      const count = async (): Promise<number> =>
        Number((await client.query<{ n: string }>('SELECT count(*) AS n FROM system_config')).rows[0]!.n);
      const before = await count();

      await client.query(down);

      expect(await count()).toBe(before - 7);
      const { rows } = await client.query(`SELECT key FROM system_config WHERE key = ANY($1::text[])`, [
        SEVEN_KEYS,
      ]);
      expect(rows).toHaveLength(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
