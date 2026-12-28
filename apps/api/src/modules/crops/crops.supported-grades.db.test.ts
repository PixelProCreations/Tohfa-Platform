/**
 * BR-265 against PostgreSQL: `crop_master.supported_grades produce_grade[]` (migration 0229), its
 * sellable-only CHECK, the grade_system backfill, and the admin / farmer round trip.
 *
 * Every write runs inside one transaction that is ROLLED BACK, with the services' own transactions
 * as savepoints of it. The HTTP tests are read-only or are refused before any write. Needs a
 * migrated + seeded `*_test` database (migration 0229 and db/seed/001_reference.sql).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { REPO_ROOT } from '../../paths.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { cropsRepo } from './crops.repo.js';
import { adminCropMasterResponse, cropMasterResponse, createCropMasterBody, updateCropMasterBody } from './crops.schema.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const TABLES = ['crop_master', 'audit_log'] as const;
const MIGRATION = '0229_crop_supported_grades.sql';
const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'admin.crop_taxonomy.manage', userId: IDS.userTohfaAdmin });
const farmerScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: IDS.userFarmer });

let ready = false;

async function inRolledBackTx(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await requireTestDatabaseName(client);
    await client.query('BEGIN');
    await ensureStandardUsers(client, 'userTohfaAdmin'); // the audit row needs its actor
    await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

function savepointRunner(tx: Executor): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br265_${depth++}`;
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

const adminService = (tx: Executor) => createCropTaxonomyAdminService({ repo: cropsRepo, db: tx, runTx: savepointRunner(tx) });

async function categoryId(tx: Executor): Promise<string> {
  const r = await tx.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1');
  return r.rows[0]!.id;
}

const body = async (tx: Executor, extra: Record<string, unknown> = {}) => {
  const slug = `br265-${newId().slice(0, 8)}`;
  return createCropMasterBody.parse({ slug, name: `Crop ${slug}`, categoryId: await categoryId(tx), ...extra });
};

const stored = async (tx: Executor, id: string): Promise<string[]> =>
  (await tx.query<{ g: string[] }>(`SELECT supported_grades::text[] AS g FROM crop_master WHERE id = $1`, [id])).rows[0]!.g;

const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
  signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });

/** The Up section of migration 0229 with comments removed. */
function migrationUp(): string {
  const sql = readFileSync(join(REPO_ROOT, 'db', 'migrations', MIGRATION), 'utf8');
  return sql.split('-- +migrate Down')[0]!.split('-- +migrate Up')[1]!.replace(/--.*$/gm, '');
}

beforeAll(async () => {
  ready = await requireDatabaseTables(...TABLES);
});

describeIfDatabase('BR-265 crop supported grades (PostgreSQL)', () => {
  it('BR-265: migration 0229 adds supported_grades produce_grade[] NOT NULL DEFAULT {} and keeps grade_system', async (ctx) => {
    if (!ready) ctx.skip();
    const cols = await pool.query<{ column_name: string; data_type: string; udt_name: string; is_nullable: string; column_default: string | null }>(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'crop_master' AND column_name IN ('supported_grades', 'grade_system') ORDER BY column_name`,
    );
    expect(cols.rows).toEqual([
      { column_name: 'grade_system', data_type: 'text', udt_name: 'text', is_nullable: 'YES', column_default: null },
      { column_name: 'supported_grades', data_type: 'ARRAY', udt_name: '_produce_grade', is_nullable: 'NO', column_default: "'{}'::produce_grade[]" },
    ]);
  });

  it('BR-265: the database itself refuses REJECT in supported_grades (CHECK), and accepts the sellable grades', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(adminScope(), await body(tx));
      await tx.query('SAVEPOINT reject_check');
      const err = await tx
        .query(`UPDATE crop_master SET supported_grades = '{GRADE_1,REJECT}'::produce_grade[] WHERE id = $1`, [created.id])
        .then(() => null, (e: unknown) => e as { code?: string });
      expect(err?.code).toBe('23514');
      await tx.query('ROLLBACK TO SAVEPOINT reject_check');
      await tx.query(`UPDATE crop_master SET supported_grades = '{GRADE_1,GRADE_2,GRADE_3}' WHERE id = $1`, [created.id]);
      expect(await stored(tx, created.id)).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_3']);
    });
  });

  it('BR-265: the 0229 backfill maps G1/G2/G3 mentions in grade_system to enum values and leaves other text []', async (ctx) => {
    if (!ready) ctx.skip();
    const up = migrationUp();
    const backfill = /UPDATE\s+crop_master[\s\S]*?;/i.exec(up)?.[0];
    expect(backfill).toBeDefined();
    // The Up section writes no other table.
    expect([...up.matchAll(/(?:^|;)\s*(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO)\s+(\w+)/gim)].map((m) => m[1])).toEqual(['crop_master']);
    await inRolledBackTx(async (tx) => {
      const cases: Array<[string | null, string[]]> = [
        ['Grade (G1), Grade (G2)', ['GRADE_1', 'GRADE_2']],
        ['G3, G1', ['GRADE_1', 'GRADE_3']],
        ['grade (g2)', ['GRADE_2']],
        ['Grade 1, Grade 3', ['GRADE_1', 'GRADE_3']],
        ['GRADE_2', ['GRADE_2']],
        ['Standard Quality System', []],
        ['G12 premium', []],
        ['', []],
        [null, []],
      ];
      const ids: string[] = [];
      for (const [gradeSystem] of cases) {
        const created = await adminService(tx).create(adminScope(), await body(tx));
        await tx.query(`UPDATE crop_master SET grade_system = $2, supported_grades = '{}' WHERE id = $1`, [created.id, gradeSystem]);
        ids.push(created.id);
      }
      await tx.query(backfill!);
      for (const [i, [gradeSystem, expected]] of cases.entries()) {
        expect([gradeSystem, await stored(tx, ids[i]!)]).toEqual([gradeSystem, expected]);
      }
    });
  });

  it('BR-265: create, PATCH replace / omit / clear round-trip through the real repo in canonical order', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { supportedGrades: ['GRADE_3', 'GRADE_1', 'GRADE_3'] }));
      expect(created.supportedGrades).toEqual(['GRADE_1', 'GRADE_3']);
      expect(adminCropMasterResponse.safeParse(created).success).toBe(true);
      expect(await stored(tx, created.id)).toEqual(['GRADE_1', 'GRADE_3']);

      const plain = await svc.create(adminScope(), await body(tx));
      expect(plain.supportedGrades).toEqual([]);
      expect(await stored(tx, plain.id)).toEqual([]);

      const renamed = await svc.update(adminScope(), created.id, updateCropMasterBody.parse({ name: 'Renamed' }));
      expect(renamed.supportedGrades).toEqual(['GRADE_1', 'GRADE_3']);
      const replaced = await svc.update(adminScope(), created.id, updateCropMasterBody.parse({ supportedGrades: ['GRADE_2', 'GRADE_1'] }));
      expect(replaced.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
      expect(await stored(tx, created.id)).toEqual(['GRADE_1', 'GRADE_2']);
      const cleared = await svc.update(adminScope(), created.id, updateCropMasterBody.parse({ supportedGrades: [] }));
      expect(cleared.supportedGrades).toEqual([]);
      expect(await stored(tx, created.id)).toEqual([]);

      // Stored out of order (e.g. by hand), still read back canonically.
      await tx.query(`UPDATE crop_master SET supported_grades = '{GRADE_3,GRADE_1}' WHERE id = $1`, [created.id]);
      expect((await svc.list(adminScope())).items.find((i) => i.id === created.id)?.supportedGrades).toEqual(['GRADE_1', 'GRADE_3']);

      // The farmer crop picker carries the same field (CropMaster shape).
      const farmer = createCropsService({ repo: cropsRepo, db: tx, runTx: savepointRunner(tx) });
      const mine = (await farmer.listCropMaster(farmerScope())).items.find((i) => i.id === created.id)!;
      expect(mine.supportedGrades).toEqual(['GRADE_1', 'GRADE_3']);
      expect(cropMasterResponse.safeParse(mine).success).toBe(true);
    });
  });

  it('BR-265: the audit row (same transaction) carries supportedGrades before/after and in changed fields', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { supportedGrades: ['GRADE_1'] }));
      const createAudit = (
        await tx.query(`SELECT after FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.create'`, [created.id])
      ).rows[0];
      expect(createAudit.after.supportedGrades).toEqual(['GRADE_1']);

      await svc.update(adminScope(), created.id, updateCropMasterBody.parse({ supportedGrades: ['GRADE_1', 'GRADE_2'] }));
      const upd = (
        await tx.query(`SELECT before, after, changed_fields FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.update'`, [created.id])
      ).rows[0];
      expect(upd.before.supportedGrades).toEqual(['GRADE_1']);
      expect(upd.after.supportedGrades).toEqual(['GRADE_1', 'GRADE_2']);
      expect(upd.changed_fields).toContain('supportedGrades');
    });
  });

  it('BR-265: over HTTP, REJECT is 422 on create and update and nothing is written; the admin list carries supportedGrades', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const admin = { Authorization: `Bearer ${token(RoleCode.SUPER_ADMIN)}` };
    const slug = `br265-422-${newId().slice(0, 8)}`;
    const res = await request(app)
      .post('/v1/admin/crop-master')
      .set(admin)
      .send({ slug, name: 'Rejected', categoryId: await categoryId(pool), supportedGrades: ['GRADE_1', 'REJECT'] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(res.body.errors).every((k: string) => k.startsWith('body.supportedGrades'))).toBe(true);
    expect((await pool.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [slug])).rowCount).toBe(0);

    const patch = await request(app).patch(`/v1/admin/crop-master/${newId()}`).set(admin).send({ supportedGrades: ['REJECT'] });
    expect(patch.status).toBe(422);

    const list = await request(app).get('/v1/admin/crop-master').set(admin);
    expect(list.status).toBe(200);
    for (const item of list.body.items as Array<Record<string, unknown>>) {
      expect(Array.isArray(item['supportedGrades'])).toBe(true);
      expect(adminCropMasterResponse.safeParse(item).success).toBe(true);
    }
  });
});
