/**
 * BR-256 against PostgreSQL: the admin list of the whole diary taxonomy.
 *
 * Every write runs inside one transaction that is ROLLED BACK, so no fixture survives. The list
 * and the farmer taxonomy are read through that same transaction client (the services take an
 * injectable `db`). The HTTP test is read-only and needs no fixture. Needs a migrated + seeded
 * `*_test` database (the seeded taxonomy comes from db/seed/001_reference.sql).
 */
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { farmDiaryRepo } from './farm-diary.repo.js';
import { adminDiaryTaxonomyListSchema } from './farm-diary.schema.js';
import {
  createDiaryTaxonomyAdminService,
  createFarmDiaryService,
  type TransactionRunner,
} from './farm-diary.service.js';

const TABLES = ['diary_activity_categories', 'diary_sub_activities', 'audit_log'];

const adminScope = (): ResolvedScope =>
  aScope({
    level: ScopeLevel.ALL,
    roleCode: RoleCode.SUPER_ADMIN,
    permission: 'admin.diary_taxonomy.manage',
    userId: IDS.userSuperAdmin,
  });
const farmerScope = (): ResolvedScope =>
  aScope({
    level: ScopeLevel.OWN,
    roleCode: RoleCode.FARMER,
    permission: 'farmer.diary.view_own',
    farmerId: IDS.farmer,
    userId: IDS.userFarmer,
  });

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

/** The taxonomy service's own transaction, nested as a savepoint of the test's rolled-back one. */
function savepointRunner(tx: pg.PoolClient): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br256_${depth++}`;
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

const services = (tx: pg.PoolClient) => ({
  admin: createDiaryTaxonomyAdminService({ db: tx, runTx: savepointRunner(tx) }),
  farmer: createFarmDiaryService({ db: tx, runTx: savepointRunner(tx) }),
});

describeIfDatabase('BR-256: admin diary taxonomy list (PostgreSQL, rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
  });

  it('BR-256a: lists every seeded category with its nested sub-activities, inactive included, in sortOrder-then-key order (the farmer taxonomy order)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      const tag = newId().slice(0, 8);
      // Rows tied on sortOrder: KEY decides, deliberately against the name order (the owner
      // decided the admin list must match the farmer's New Entry order: sort_order, key).
      await tx.query(
        `INSERT INTO diary_activity_categories (key, name, sort_order, is_active)
         VALUES ($1, 'Aaa tie', 30000, true), ($2, 'Zzz tie', 30000, false), ($3, 'Mmm tie', 30000, true)`,
        [`fz_${tag}`, `fa_${tag}`, `fm_${tag}`],
      );
      await tx.query(
        `INSERT INTO diary_sub_activities (key, category_key, name, sort_order, is_active)
         VALUES ($1, $3, 'Ay', 1, true), ($2, $3, 'Zed', 1, false), ($4, $3, 'First', 0, true)`,
        [`fz_${tag}.zed`, `fz_${tag}.ay`, `fz_${tag}`, `fz_${tag}.first`],
      );

      const { categories } = await admin.listCategories(adminScope());
      const seeded = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM diary_activity_categories');
      expect(categories).toHaveLength(seeded.rows[0]!.n);
      expect(categories.length).toBeGreaterThanOrEqual(12);

      // Ordered by (sortOrder, key) across the whole list. Compared with plain < / > (code-unit
      // order), which is what the SQL ORDER BY key does under the test database's collation for
      // these ASCII keys.
      const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      expect(categories.map((c) => c.key)).toEqual(sorted.map((c) => c.key));
      const tied = categories.filter((c) => c.sortOrder === 30000).map((c) => c.key);
      expect(tied).toEqual([`fa_${tag}`, `fm_${tag}`, `fz_${tag}`]); // key order, not name order; the inactive row is present

      // The farmer's New Entry screen shows the active rows in the SAME relative order.
      const farmerKeys = (await farmer.getTaxonomy(farmerScope())).categories.map((c) => c.key);
      expect(categories.filter((c) => c.isActive).map((c) => c.key)).toEqual(farmerKeys);

      const fz = categories.find((c) => c.key === `fz_${tag}`)!;
      expect(fz.subActivities.map((s) => [s.key, s.isActive])).toEqual([
        [`fz_${tag}.first`, true],
        [`fz_${tag}.ay`, false],
        [`fz_${tag}.zed`, true],
      ]);
      const farmerFz = (await farmer.getTaxonomy(farmerScope())).categories.find((c) => c.key === `fz_${tag}`)!;
      expect(farmerFz.subActivities.map((s) => s.key)).toEqual(fz.subActivities.filter((s) => s.isActive).map((s) => s.key));

      // Every sub-activity in the table appears exactly once, under its own category.
      const subTotal = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM diary_sub_activities');
      expect(categories.reduce((n, c) => n + c.subActivities.length, 0)).toBe(subTotal.rows[0]!.n);
      expect(categories.every((c) => c.subActivities.every((s) => s.categoryKey === c.key))).toBe(true);

      // The seeded farmer-facing categories are all there (Land Preparation first).
      const names = categories.map((c) => c.name);
      for (const n of ['Land Preparation', 'Sowing / Planting', 'Weed Management']) expect(names).toContain(n);
      expect(adminDiaryTaxonomyListSchema.safeParse({ categories }).success).toBe(true);
    });
  });

  it('BR-256b: a category with no sub-activities lists an empty subActivities array', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin } = services(tx);
      const key = `fe_${newId().slice(0, 8)}`;
      await tx.query(`INSERT INTO diary_activity_categories (key, name, sort_order) VALUES ($1, 'Empty one', 1)`, [key]);
      const { categories } = await admin.listCategories(adminScope());
      expect(categories.find((c) => c.key === key)?.subActivities).toEqual([]);
    });
  });

  it('BR-256c: a category and sub-activity created through the BR-45 admin service appear at once in the admin list and, while active, in the farmer taxonomy', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      const key = `fc_${newId().slice(0, 8)}`;
      await ensureStandardUsers(tx, 'userSuperAdmin'); // the BR-45 audit row needs its actor
      await admin.createCategory(adminScope(), { key, name: 'Fixture type', nameTa: 'சோதனை', sortOrder: 31000 });
      await admin.createSubActivity(adminScope(), key, { key: `${key}.step`, name: 'Fixture step', sortOrder: 1 });

      const adminCat = (await admin.listCategories(adminScope())).categories.find((c) => c.key === key);
      expect(adminCat).toMatchObject({ name: 'Fixture type', nameTa: 'சோதனை', iconKey: null, sortOrder: 31000, isActive: true });
      expect(adminCat?.subActivities).toEqual([
        { key: `${key}.step`, categoryKey: key, name: 'Fixture step', nameTa: null, sortOrder: 1, isActive: true, cropIds: [] },
      ]);

      const farmerCat = (await farmer.getTaxonomy(farmerScope())).categories.find((c) => c.key === key);
      expect(farmerCat?.subActivities.map((s) => s.key)).toEqual([`${key}.step`]);
    });
  });

  it('BR-256d: deactivated rows are in the admin list with isActive=false but absent from the farmer taxonomy', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      const key = `fd_${newId().slice(0, 8)}`;
      await ensureStandardUsers(tx, 'userSuperAdmin'); // the BR-45 audit row needs its actor
      await admin.createCategory(adminScope(), { key, name: 'To retire', sortOrder: 31001 });
      await admin.createSubActivity(adminScope(), key, { key: `${key}.a`, name: 'Keep', sortOrder: 1 });
      await admin.createSubActivity(adminScope(), key, { key: `${key}.b`, name: 'Retire', sortOrder: 2 });
      await admin.updateSubActivity(adminScope(), `${key}.b`, { isActive: false });

      let adminCat = (await admin.listCategories(adminScope())).categories.find((c) => c.key === key)!;
      expect(adminCat.subActivities.map((s) => [s.key, s.isActive])).toEqual([[`${key}.a`, true], [`${key}.b`, false]]);
      let farmerCat = (await farmer.getTaxonomy(farmerScope())).categories.find((c) => c.key === key);
      expect(farmerCat?.subActivities.map((s) => s.key)).toEqual([`${key}.a`]);

      await admin.updateCategory(adminScope(), key, { isActive: false });
      adminCat = (await admin.listCategories(adminScope())).categories.find((c) => c.key === key)!;
      expect(adminCat.isActive).toBe(false);
      expect(adminCat.subActivities).toHaveLength(2);
      farmerCat = (await farmer.getTaxonomy(farmerScope())).categories.find((c) => c.key === key);
      expect(farmerCat).toBeUndefined();
    });
  });

  it('BR-256e: over HTTP a FARMER and a CUSTOMER get 403, a Tohfa Admin gets the strict-valid list; reading writes no audit row', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
      signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });
    const get = (t: string) => request(app).get('/v1/admin/diary/categories').set('Authorization', `Bearer ${t}`);

    expect((await get(token(RoleCode.FARMER, { farmerId: newId() }))).status).toBe(403);
    expect((await get(token(RoleCode.CUSTOMER, { customerId: newId() }))).status).toBe(403);

    const before = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'diary_taxonomy.%'`);
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const res = await get(token(role));
      expect(res.status).toBe(200);
      expect(adminDiaryTaxonomyListSchema.safeParse({ categories: res.body.categories }).success).toBe(true);
      expect(res.body.categories[0]).toMatchObject({ key: expect.any(String), subActivities: expect.any(Array) });
    }
    const after = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'diary_taxonomy.%'`);
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it('BR-256f: the repo reads the whole taxonomy in two queries, however many categories there are', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      let queries = 0;
      const counting = { query: ((...args: unknown[]) => { queries += 1; return (tx.query as (...a: unknown[]) => unknown)(...args); }) } as unknown as pg.PoolClient;
      const all = await farmDiaryRepo.listAllTaxonomy(counting);
      expect(queries).toBe(2);
      expect(all.categories.length).toBeGreaterThanOrEqual(12);
    });
  });
});
