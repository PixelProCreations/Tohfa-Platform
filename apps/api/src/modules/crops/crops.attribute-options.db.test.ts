/**
 * BR-266 against PostgreSQL: the `crop_attribute_options` reference table (migration 0230), its
 * seed and case-insensitive uniqueness, the merge with values saved on crops, and
 * `GET /v1/admin/crop-attribute-options` (permission and shape).
 *
 * Every write runs inside one transaction that is ROLLED BACK. The HTTP tests are read-only.
 * Needs a migrated + seeded `*_test` database (migration 0230 and db/seed/001_reference.sql).
 */
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { cropsRepo } from './crops.repo.js';
import { cropAttributeOptionsResponse, type CropAttributeOptionsResponse } from './crops.schema.js';
import { createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const TABLES = ['crop_master', 'crop_attribute_options'] as const;
const KINDS = ['BOTANICAL_NAME', 'FAMILY', 'CLASSIFICATION', 'VARIETY'] as const;
const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.crop_taxonomy.manage', userId: IDS.userTohfaAdmin });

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

const runTxOn = (tx: Executor): TransactionRunner => async (fn) => fn(tx);
const options = (tx: Executor) => createCropTaxonomyAdminService({ repo: cropsRepo, db: tx, runTx: runTxOn(tx) }).listAttributeOptions(adminScope());

const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
  signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });

async function insertCropWith(tx: Executor, cols: { botanical_name?: string; family?: string; classification?: string; variety?: string; deleted?: boolean }) {
  const cat = (await tx.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1')).rows[0]!.id;
  const id = newId();
  await tx.query(
    `INSERT INTO crop_master (id, slug, name, category_id, botanical_name, family, classification, variety, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::boolean THEN now() END)`,
    [id, `br266-${id.slice(0, 8)}`, 'BR-266 crop', cat, cols.botanical_name ?? null, cols.family ?? null, cols.classification ?? null, cols.variety ?? null, cols.deleted ?? false],
  );
  return id;
}

const isSortedCaseInsensitively = (xs: string[]) => xs.every((x, i) => i === 0 || xs[i - 1]!.toLowerCase() < x.toLowerCase());

beforeAll(async () => {
  ready = await requireDatabaseTables(...TABLES);
});

describeIfDatabase('BR-266 crop attribute options (PostgreSQL)', () => {
  it('BR-266: migration 0230 seeds at least 12 trimmed values per kind, unique ignoring case', async (ctx) => {
    if (!ready) ctx.skip();
    const counts = await pool.query<{ kind: string; n: number }>(`SELECT kind, count(*)::int AS n FROM crop_attribute_options GROUP BY kind ORDER BY kind`);
    expect(counts.rows.map((r) => r.kind).sort()).toEqual([...KINDS].sort());
    for (const r of counts.rows) expect(r.n).toBeGreaterThanOrEqual(12);
    const dupes = await pool.query(`SELECT kind, lower(value) FROM crop_attribute_options GROUP BY 1, 2 HAVING count(*) > 1`);
    expect(dupes.rowCount).toBe(0);
    const untrimmed = await pool.query(`SELECT 1 FROM crop_attribute_options WHERE value <> btrim(value) OR value = ''`);
    expect(untrimmed.rowCount).toBe(0);
    // Every botanical name of the reference crop seed is in the starter list.
    const seeded = await pool.query<{ value: string }>(`SELECT value FROM crop_attribute_options WHERE kind = 'BOTANICAL_NAME'`);
    const names = new Set(seeded.rows.map((r) => r.value));
    for (const name of ['Daucus carota', 'Solanum tuberosum', 'Camellia sinensis', 'Coffea arabica', 'Piper nigrum', 'Elettaria cardamomum']) {
      expect(names.has(name)).toBe(true);
    }
  });

  it('BR-266: the table refuses a case-insensitive duplicate, an unknown kind and a blank value', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const attempt = async (kind: string, value: string) => {
        await tx.query('SAVEPOINT br266');
        const err = await tx.query(`INSERT INTO crop_attribute_options (kind, value) VALUES ($1, $2)`, [kind, value]).then(
          () => null,
          (e: unknown) => e as { code?: string },
        );
        await tx.query('ROLLBACK TO SAVEPOINT br266');
        return err?.code ?? null;
      };
      expect(await attempt('FAMILY', 'APIACEAE')).toBe('23505');
      expect(await attempt('COLOUR', 'Red')).toBe('23514');
      expect(await attempt('FAMILY', '  ')).toBe('23514');
      expect(await attempt('FAMILY', ' Padded ')).toBe('23514');
      // The same text under another kind is fine.
      expect(await attempt('VARIETY', 'Apiaceae')).toBeNull();
    });
  });

  it('BR-266: values saved on non-deleted crops are merged in; seed casing wins; deleted crops are ignored; lists are sorted', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const marker = newId().slice(0, 6);
      await insertCropWith(tx, { family: `Zz${marker}aceae`, variety: `Ooty ${marker}`, classification: 'leafy vegetable', botanical_name: `Testus ${marker}` });
      await insertCropWith(tx, { family: 'APIACEAE', variety: `OOTY ${marker.toUpperCase()}` });
      await insertCropWith(tx, { family: `Deleted${marker}aceae`, deleted: true });
      const out: CropAttributeOptionsResponse = await options(tx);
      expect(cropAttributeOptionsResponse.safeParse(out).success).toBe(true);

      expect(out.families).toContain(`Zz${marker}aceae`);
      expect(out.families.filter((f) => f.toLowerCase() === 'apiaceae')).toEqual(['Apiaceae']);
      expect(out.families.some((f) => f.includes(`Deleted${marker}`))).toBe(false);
      expect(out.classifications.filter((c) => c.toLowerCase() === 'leafy vegetable')).toEqual(['Leafy Vegetable']);
      expect(out.botanicalNames).toContain(`Testus ${marker}`);
      expect(out.varieties.filter((v) => v.toLowerCase() === `ooty ${marker}`.toLowerCase())).toHaveLength(1);
      for (const list of [out.botanicalNames, out.families, out.classifications, out.varieties]) {
        expect(isSortedCaseInsensitively(list)).toBe(true);
        expect(list.length).toBeGreaterThanOrEqual(12);
      }
    });
  });

  it('BR-266: GET /v1/admin/crop-attribute-options: admins 200 with the strict shape; farmer, customer, other admins 403; no token 401', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const res = await request(app).get('/v1/admin/crop-attribute-options').set({ Authorization: `Bearer ${token(role)}` });
      expect(res.status).toBe(200);
      expect(cropAttributeOptionsResponse.safeParse(res.body).success).toBe(true);
      expect(Object.keys(res.body).sort()).toEqual(['botanicalNames', 'classifications', 'families', 'varieties']);
      expect(res.body.families).toContain('Solanaceae');
    }
    const denied = [
      token(RoleCode.FARMER, { farmerId: newId() }),
      token(RoleCode.CUSTOMER, { customerId: newId() }),
      token(RoleCode.MAIN_WH_ADMIN),
      token(RoleCode.SUB_WH_ADMIN),
    ];
    for (const t of denied) {
      expect((await request(app).get('/v1/admin/crop-attribute-options').set({ Authorization: `Bearer ${t}` })).status).toBe(403);
    }
    expect((await request(app).get('/v1/admin/crop-attribute-options')).status).toBe(401);
  });
});
