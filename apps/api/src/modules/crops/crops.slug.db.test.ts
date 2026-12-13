/**
 * BR-257j..m against PostgreSQL: a crop created without a `slug` gets one derived from its name,
 * unique under the real `crop_master.slug` constraint (soft-deleted rows included), and still gets
 * its CRP-nnn display code from the repo.
 *
 * Every write runs inside one transaction that is ROLLED BACK, with the service's own transactions
 * as savepoints of it. Needs a migrated + seeded `*_test` database.
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { cropsRepo } from './crops.repo.js';
import { createCropMasterBody } from './crops.schema.js';
import { createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'admin.crop_taxonomy.manage', userId: IDS.userTohfaAdmin });

let ready = false;

async function inRolledBackTx(fn: (tx: pg.PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await requireTestDatabaseName(client);
    await client.query('BEGIN');
    await ensureStandardUsers(client, 'userTohfaAdmin');
    await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

function savepointRunner(tx: Executor): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br257slug_${depth++}`;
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

async function body(tx: Executor, name: string, extra: Record<string, unknown> = {}) {
  const r = await tx.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1');
  return createCropMasterBody.parse({ name, categoryId: r.rows[0]!.id, ...extra });
}

beforeAll(async () => {
  ready = await requireDatabaseTables('crop_master', 'audit_log');
});

describeIfDatabase('BR-257 crop slug derivation (PostgreSQL)', () => {
  it('BR-257k: create with no slug returns 201-shaped crop with a derived slug and the next CRP-nnn code', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const name = `Zz Derive ${newId().slice(0, 6)}`;
      const created = await adminService(tx).create(adminScope(), await body(tx, name));
      expect(created.slug).toBe(name.toLowerCase().replace(/ /g, '-'));
      expect(created.code).toMatch(/^CRP-\d{3,}$/);
      const row = await tx.query<{ slug: string; code: string }>('SELECT slug, code FROM crop_master WHERE id = $1', [created.id]);
      expect(row.rows[0]).toEqual({ slug: created.slug, code: created.code });
    });
  });

  it('BR-257k: two crops with the same name get distinct slugs (-2), and distinct codes', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = adminService(tx);
      const name = `Zz Twin ${newId().slice(0, 6)}`;
      const a = await admin.create(adminScope(), await body(tx, name));
      const b = await admin.create(adminScope(), await body(tx, name));
      expect(b.slug).toBe(`${a.slug}-2`);
      expect(a.code).not.toBe(b.code);
    });
  });

  it('BR-257k: a Tamil-only name works with the neutral "crop" prefix', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = adminService(tx);
      const a = await admin.create(adminScope(), await body(tx, 'தக்காளி'));
      const b = await admin.create(adminScope(), await body(tx, 'கேரற்'));
      expect(a.slug).toMatch(/^crop(-\d+)?$/);
      expect(b.slug).toMatch(/^crop-\d+$/);
      expect(b.slug).not.toBe(a.slug);
    });
  });

  it('BR-257k: a soft-deleted crop still owns its slug, so the derived slug skips it', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = adminService(tx);
      const name = `Zz Ghost ${newId().slice(0, 6)}`;
      const a = await admin.create(adminScope(), await body(tx, name));
      await tx.query('UPDATE crop_master SET deleted_at = now() WHERE id = $1', [a.id]);
      const b = await admin.create(adminScope(), await body(tx, name));
      expect(b.slug).toBe(`${a.slug}-2`);
    });
  });

  it('BR-257l: an explicit slug is stored as sent and a duplicate of it is 409 CONFLICT', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = adminService(tx);
      const slug = `zz-explicit-${newId().slice(0, 6)}`;
      const a = await admin.create(adminScope(), await body(tx, 'Explicit One', { slug }));
      expect(a.slug).toBe(slug);
      await expect(admin.create(adminScope(), await body(tx, 'Explicit Two', { slug }))).rejects.toMatchObject({ code: 'CONFLICT' });
    });
  });
});
