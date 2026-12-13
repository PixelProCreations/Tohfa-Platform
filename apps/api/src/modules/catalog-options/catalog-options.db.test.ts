/**
 * BR-274 against PostgreSQL: the `catalog_options` table (migration 0237), its invariants, its
 * idempotent seed, usage counts, the admin service on a real transaction, and the HTTP permission
 * matrix of `/v1/admin/catalog-options` and `/v1/farmers/me/catalog-options`.
 *
 * Every write runs inside one transaction that is ROLLED BACK (the service's own transactions are
 * savepoints of it). The HTTP tests only read, or are refused before any write.
 * Needs a migrated `*_test` database (migration 0237).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { splitSections } from '../../db/migrationFiles.js';
import { pool, type Executor } from '../../db/pool.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { ensureStandardUsers, insertFarmerWithPlot, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { seededAnimalSpeciesCodes } from '../livestock/livestock.schema.js';
import { catalogOptionsRepo } from './catalog-options.repo.js';
import {
  adminCatalogOptionList,
  adminListCatalogOptionsQuery,
  createCatalogOptionBody,
  farmerCatalogOptionList,
  farmerListCatalogOptionsQuery,
  updateCatalogOptionBody,
} from './catalog-options.schema.js';
import { createCatalogOptionsAdminService, createCatalogOptionsFarmerService, type TransactionRunner } from './catalog-options.service.js';

const MIGRATION_FILE = '0237_catalog_options.sql';

const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'admin.catalog_options.manage', userId: IDS.userTohfaAdmin });
const farmerScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.catalog_options.view', farmerId: IDS.farmer, userId: IDS.userFarmer });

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
    const name = `br274_${depth++}`;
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

const services = (tx: Executor) => ({
  admin: createCatalogOptionsAdminService({ repo: catalogOptionsRepo, db: tx, runTx: savepointRunner(tx) }),
  farmer: createCatalogOptionsFarmerService({ repo: catalogOptionsRepo, db: tx }),
});

/** The SQL error code of `sql`, run in its own savepoint so the outer transaction survives. */
async function sqlErrorCode(tx: Executor, sql: string, params: unknown[] = []): Promise<string | null> {
  await tx.query('SAVEPOINT br274_sql');
  const err = await tx.query(sql, params).then(
    () => null,
    (e: unknown) => e as { code?: string },
  );
  await tx.query('ROLLBACK TO SAVEPOINT br274_sql');
  return err === null ? null : (err.code ?? 'unknown');
}

async function idOf(tx: Executor, kind: string, name: string): Promise<string> {
  const r = await tx.query<{ id: string }>(`SELECT id FROM catalog_options WHERE kind = $1 AND name = $2`, [kind, name]);
  if (r.rows[0] === undefined) throw new Error(`no ${kind} option named ${name}`);
  return r.rows[0].id;
}

function migrationSections(): { up: string; down: string } {
  const { up, down } = splitSections(readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8'));
  if (down === null) throw new Error(`${MIGRATION_FILE} has no -- +migrate Down section`);
  return { up, down };
}

const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
  signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });

beforeAll(async () => {
  ready = await requireDatabaseTables('catalog_options', 'livestock_animals', 'tree_plantings', 'farm_assets', 'audit_log');
});

describeIfDatabase('BR-274 catalog options (PostgreSQL)', () => {
  it('BR-274: the seed: species codes equal the former fixed enum, every breed sits under the right species, every list is filled', async (ctx) => {
    if (!ready) ctx.skip();
    const species = await pool.query<{ code: string; name: string; name_ta: string | null }>(
      `SELECT code, name, name_ta FROM catalog_options WHERE kind = 'LIVESTOCK_SPECIES' AND code = ANY($1::text[]) ORDER BY code`,
      [[...seededAnimalSpeciesCodes]],
    );
    expect(species.rows.map((r) => r.code)).toEqual([...seededAnimalSpeciesCodes].sort());
    expect(seededAnimalSpeciesCodes).toEqual(['CATTLE', 'BUFFALO', 'GOAT', 'POULTRY', 'SHEEP']);
    for (const r of species.rows) expect(r.name_ta).not.toBeNull();

    const breedOf = async (name: string) =>
      (
        await pool.query<{ code: string }>(
          `SELECT p.code FROM catalog_options b JOIN catalog_options p ON p.id = b.parent_id WHERE b.kind = 'LIVESTOCK_BREED' AND b.name = $1`,
          [name],
        )
      ).rows.map((r) => r.code);
    expect(await breedOf('Jersey')).toEqual(['CATTLE']);
    expect(await breedOf('Kangayam')).toEqual(['CATTLE']);
    expect(await breedOf('Murrah')).toEqual(['BUFFALO']);
    expect(await breedOf('Toda')).toEqual(['BUFFALO']);
    expect(await breedOf('Tellicherry')).toEqual(['GOAT']);
    expect(await breedOf('Kodi Aadu')).toEqual(['GOAT']);
    expect(await breedOf('Mecheri')).toEqual(['SHEEP']);
    expect(await breedOf('Nilgiri')).toEqual(['SHEEP']);
    expect(await breedOf('Kadaknath')).toEqual(['POULTRY']);
    expect(await breedOf('Country (Nattu Kozhi)')).toEqual(['POULTRY']);

    const counts = await pool.query<{ kind: string; n: number }>(`SELECT kind, count(*)::int AS n FROM catalog_options GROUP BY kind`);
    const n = Object.fromEntries(counts.rows.map((r) => [r.kind, r.n]));
    expect(n['LIVESTOCK_BREED']).toBeGreaterThanOrEqual(30);
    expect(n['PLANT_TYPE']).toBeGreaterThanOrEqual(30);
    expect(n['TOOL']).toBeGreaterThanOrEqual(25);
    expect(n['EQUIPMENT']).toBeGreaterThanOrEqual(20);
    expect(n['MACHINERY']).toBeGreaterThanOrEqual(15);
    expect(n['FUEL_TYPE']).toBeGreaterThanOrEqual(6);
    for (const fuel of ['Diesel', 'Petrol', 'Electric', 'Solar', 'Manual (no fuel)', 'CNG']) {
      expect((await pool.query(`SELECT 1 FROM catalog_options WHERE kind = 'FUEL_TYPE' AND name = $1`, [fuel])).rowCount).toBe(1);
    }
  });

  it('BR-274: every species already stored on an animal is an active catalog species (existing records stay valid)', async (ctx) => {
    if (!ready) ctx.skip();
    const orphans = await pool.query(
      `SELECT DISTINCT la.species FROM livestock_animals la
        WHERE NOT EXISTS (SELECT 1 FROM catalog_options c WHERE c.kind = 'LIVESTOCK_SPECIES' AND c.code = la.species)`,
    );
    expect(orphans.rows).toEqual([]);
  });

  it('BR-274: migration 0237 Down removes the table and restores the old species CHECK; Up re-creates it; Up again is idempotent and keeps admin edits', async (ctx) => {
    if (!ready) ctx.skip();
    const { up, down } = migrationSections();
    await inRolledBackTx(async (tx) => {
      const touchTriggers = async () =>
        (
          await tx.query<{ tgname: string }>(
            `SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\\_%\\_touch\\_updated\\_at' ORDER BY tgname`,
          )
        ).rows.map((r) => r.tgname);
      const triggersBefore = await touchTriggers();
      const before = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM catalog_options`);
      await tx.query(down);
      // Down removes only this table's touch trigger (with the table).
      expect(await touchTriggers()).toEqual(triggersBefore.filter((t) => t !== 'trg_catalog_options_touch_updated_at'));
      expect((await tx.query(`SELECT to_regclass('catalog_options') AS t`)).rows[0]).toEqual({ t: null });
      const check = await tx.query(`SELECT 1 FROM pg_constraint WHERE conname = 'livestock_animals_species_check'`);
      expect(check.rowCount).toBe(1);

      await tx.query(up);
      // Up attaches the touch trigger to catalog_options ONLY: never to a table that deliberately
      // has none (the append-only support_messages, whose 0066 Down would then fail).
      expect(await touchTriggers()).toEqual(triggersBefore);
      expect(triggersBefore).toContain('trg_catalog_options_touch_updated_at');
      expect(triggersBefore).not.toContain('trg_support_messages_touch_updated_at');
      expect((await tx.query(`SELECT 1 FROM pg_constraint WHERE conname = 'livestock_animals_species_check'`)).rowCount).toBe(0);
      const fresh = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM catalog_options`);
      // The rolled-back DB may hold admin-added rows; a fresh seed has at least the seeded ones.
      expect(fresh.rows[0]!.n).toBeGreaterThanOrEqual(140);
      expect(fresh.rows[0]!.n).toBeLessThanOrEqual(before.rows[0]!.n);

      // An admin edit of a seeded row, then the Up section again: nothing duplicated, the edit survives.
      await tx.query(`UPDATE catalog_options SET name = 'Cow', is_active = false WHERE code = 'CATTLE'`);
      await tx.query(up);
      const again = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM catalog_options`);
      expect(again.rows[0]!.n).toBe(fresh.rows[0]!.n);
      const cattle = await tx.query(`SELECT name, is_active FROM catalog_options WHERE code = 'CATTLE'`);
      expect(cattle.rows).toEqual([{ name: 'Cow', is_active: false }]);
      expect((await tx.query(`SELECT 1 FROM catalog_options WHERE kind = 'LIVESTOCK_SPECIES' AND lower(name) = 'cattle'`)).rowCount).toBe(0);
    });
  });

  it('BR-274: the table enforces the kind / parent / code invariants and name uniqueness', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const cattle = await idOf(tx, 'LIVESTOCK_SPECIES', 'Cattle');
      const coffee = await idOf(tx, 'PLANT_TYPE', 'Coffee');
      const ins = `INSERT INTO catalog_options (kind, parent_id, code, name) VALUES ($1, $2, $3, $4)`;
      expect(await sqlErrorCode(tx, ins, ['COLOUR', null, null, 'Red'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_BREED', null, null, 'Orphan'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_BREED', coffee, null, 'Under a plant'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['PLANT_TYPE', cattle, null, 'With a parent'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['PLANT_TYPE', null, 'CODED', 'With a code'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_SPECIES', null, null, 'No code'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_SPECIES', null, 'lower_case', 'Bad code'])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_SPECIES', null, 'CATTLE', 'Second cattle code'])).toBe('23505');
      expect(await sqlErrorCode(tx, ins, ['PLANT_TYPE', null, null, ' Padded '])).toBe('23514');
      expect(await sqlErrorCode(tx, ins, ['PLANT_TYPE', null, null, 'COFFEE'])).toBe('23505');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_BREED', cattle, null, 'jersey'])).toBe('23505');
      // Same breed name under another species is fine.
      const goat = await idOf(tx, 'LIVESTOCK_SPECIES', 'Goat');
      expect(await sqlErrorCode(tx, ins, ['LIVESTOCK_BREED', goat, null, 'Jersey'])).toBeNull();
      // kind, parent and code are immutable; name is not.
      expect(await sqlErrorCode(tx, `UPDATE catalog_options SET code = 'COW' WHERE id = $1`, [cattle])).toBe('23514');
      expect(await sqlErrorCode(tx, `UPDATE catalog_options SET kind = 'TOOL' WHERE id = $1`, [coffee])).toBe('23514');
      const jersey = await idOf(tx, 'LIVESTOCK_BREED', 'Jersey');
      expect(await sqlErrorCode(tx, `UPDATE catalog_options SET parent_id = $2 WHERE id = $1`, [jersey, goat])).not.toBeNull();
      expect(await sqlErrorCode(tx, `UPDATE catalog_options SET name = 'Cow' WHERE id = $1`, [cattle])).toBeNull();
      // No hard delete of a species that still has breeds.
      expect(await sqlErrorCode(tx, `DELETE FROM catalog_options WHERE id = $1`, [cattle])).toBe('23503');
    });
  });

  it('BR-274: admin create on PostgreSQL: a new species gets a code, a duplicate name is 409, a breed needs a species parent (422), each write is audited', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin } = services(tx);
      const marker = newId().slice(0, 6).toUpperCase().replace(/[^A-Z]/g, 'Q');
      const name = `Zz Duck ${marker}`;
      const duck = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'LIVESTOCK_SPECIES', name }));
      expect(duck.code).toBe(`ZZ_DUCK_${marker}`);
      expect(duck.sortOrder).toBeGreaterThan(50);
      await expect(admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'LIVESTOCK_SPECIES', name: name.toLowerCase() }))).rejects.toMatchObject({
        code: 'CONFLICT',
        status: 409,
      });

      // Rename it, then create the same name again: the code is taken, so it gets _2.
      await admin.update(adminScope(), duck.id, updateCatalogOptionBody.parse({ name: `${name} old` }));
      const duck2 = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'LIVESTOCK_SPECIES', name }));
      expect(duck2.code).toBe(`ZZ_DUCK_${marker}_2`);

      const coffee = await idOf(tx, 'PLANT_TYPE', 'Coffee');
      await expect(admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'LIVESTOCK_BREED', name: 'Pekin', parentId: coffee }))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        status: 422,
      });
      const pekin = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'LIVESTOCK_BREED', name: 'Pekin', parentId: duck2.id }));
      expect(pekin.parentId).toBe(duck2.id);

      const audits = await tx.query<{ action_code: string; entity_id: string; before: unknown; after: { name?: string } | null; actor_id: string }>(
        `SELECT action_code, entity_id, before, after, actor_id FROM audit_log WHERE entity_type = 'catalog_option' AND entity_id = ANY($1::uuid[]) ORDER BY created_at, action_code`,
        [[duck.id, duck2.id, pekin.id]],
      );
      expect(audits.rows.map((r) => r.action_code).sort()).toEqual(['catalog_options.create', 'catalog_options.create', 'catalog_options.create', 'catalog_options.update']);
      const update = audits.rows.find((r) => r.action_code === 'catalog_options.update')!;
      expect(update.before).toMatchObject({ name });
      expect(update.after).toMatchObject({ name: `${name} old`, code: `ZZ_DUCK_${marker}` });
      for (const r of audits.rows) expect(r.actor_id).toBe(IDS.userTohfaAdmin);
      const row = await tx.query(`SELECT created_by FROM catalog_options WHERE id = $1`, [duck.id]);
      expect(row.rows[0]).toEqual({ created_by: IDS.userTohfaAdmin });
    });
  });

  it('BR-274: usageCount counts the farmer records using each option, case- and space-insensitively, in one query per list', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin } = services(tx);
      const countsOf = async (kind: string, parentId?: string) => {
        const q = adminListCatalogOptionsQuery.parse({ kind, includeInactive: 'true', ...(parentId === undefined ? {} : { parentId }) });
        const out = await admin.list(adminScope(), q);
        expect(adminCatalogOptionList.safeParse(out).success).toBe(true);
        return Object.fromEntries(out.items.map((i) => [i.name, i.usageCount]));
      };
      const cattle = await idOf(tx, 'LIVESTOCK_SPECIES', 'Cattle');
      const base = {
        species: await countsOf('LIVESTOCK_SPECIES'),
        breeds: await countsOf('LIVESTOCK_BREED', cattle),
        plants: await countsOf('PLANT_TYPE'),
        tools: await countsOf('TOOL'),
        machinery: await countsOf('MACHINERY'),
        fuel: await countsOf('FUEL_TYPE'),
      };

      const f = await insertFarmerWithPlot(tx);
      const animal = (tag: string, species: string, breed: string | null, deleted = false) =>
        tx.query(
          `INSERT INTO livestock_animals (farm_id, tag, species, breed, gender, deleted_at) VALUES ($1, $2, $3, $4, 'FEMALE', CASE WHEN $5::boolean THEN now() END)`,
          [f.farmId, tag, species, breed, deleted],
        );
      await animal('C1', 'CATTLE', 'Jersey');
      await animal('C2', 'CATTLE', ' jersey ');
      await animal('C3', 'CATTLE', 'Gir', true); // soft-deleted: not counted
      await animal('G1', 'GOAT', 'Jersey'); // a goat called "Jersey" is not a Cattle Jersey
      await tx.query(`INSERT INTO tree_plantings (farmer_id, species_name, tree_count) VALUES ($1, 'coffee', 10)`, [f.farmerId]);
      await tx.query(`INSERT INTO farm_assets (farm_id, category, name) VALUES ($1, 'TOOL', 'Sickle'), ($1, 'EQUIPMENT', 'Sickle')`, [f.farmId]);
      await tx.query(`INSERT INTO farm_assets (farm_id, category, name, fuel_type) VALUES ($1, 'MACHINERY', 'mini tractor', 'DIESEL')`, [f.farmId]);

      const plus = (b: Record<string, number>, k: string) => (b[k] ?? 0);
      expect((await countsOf('LIVESTOCK_SPECIES'))['Cattle']).toBe(plus(base.species, 'Cattle') + 2);
      expect((await countsOf('LIVESTOCK_SPECIES'))['Goat']).toBe(plus(base.species, 'Goat') + 1);
      const breeds = await countsOf('LIVESTOCK_BREED', cattle);
      expect(breeds['Jersey']).toBe(plus(base.breeds, 'Jersey') + 2);
      expect(breeds['Gir']).toBe(plus(base.breeds, 'Gir'));
      expect((await countsOf('PLANT_TYPE'))['Coffee']).toBe(plus(base.plants, 'Coffee') + 1);
      expect((await countsOf('TOOL'))['Sickle']).toBe(plus(base.tools, 'Sickle') + 1);
      expect((await countsOf('MACHINERY'))['Mini Tractor']).toBe(plus(base.machinery, 'Mini Tractor') + 1);
      expect((await countsOf('FUEL_TYPE'))['Diesel']).toBe(plus(base.fuel, 'Diesel') + 1);
    });
  });

  it('BR-274: retiring hides an option (and a retired species hides its breeds) from the farmer list, keeps it in the admin list, and never touches farmer records', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      const goat = await idOf(tx, 'LIVESTOCK_SPECIES', 'Goat');
      const f = await insertFarmerWithPlot(tx);
      await tx.query(`INSERT INTO livestock_animals (farm_id, tag, species, breed, gender) VALUES ($1, 'G-9', 'GOAT', 'Boer', 'MALE')`, [f.farmId]);

      await admin.update(adminScope(), goat, updateCatalogOptionBody.parse({ isActive: false }));

      const species = await farmer.list(farmerScope(), farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_SPECIES' }));
      expect(species.items.some((i) => i.code === 'GOAT')).toBe(false);
      expect(farmerCatalogOptionList.safeParse(species).success).toBe(true);
      const goatBreeds = await farmer.list(farmerScope(), farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED', parentId: goat }));
      expect(goatBreeds.items).toEqual([]);
      const allBreeds = await farmer.list(farmerScope(), farmerListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED' }));
      expect(allBreeds.items.some((i) => i.parentId === goat)).toBe(false);
      expect(allBreeds.items.some((i) => i.name === 'Jersey')).toBe(true);

      const adminActive = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_SPECIES' }));
      expect(adminActive.items.some((i) => i.code === 'GOAT')).toBe(false);
      const adminAll = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_SPECIES', includeInactive: 'true' }));
      expect(adminAll.items.find((i) => i.code === 'GOAT')).toMatchObject({ isActive: false, usageCount: expect.any(Number) });
      const adminBreeds = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind: 'LIVESTOCK_BREED', parentId: goat, includeInactive: 'true' }));
      expect(adminBreeds.items.map((i) => i.name)).toContain('Boer');

      const stored = await tx.query(`SELECT species, breed FROM livestock_animals WHERE farm_id = $1`, [f.farmId]);
      expect(stored.rows).toEqual([{ species: 'GOAT', breed: 'Boer' }]);
    });
  });

  it('BR-274: the farmer list is active-only and sorted by sortOrder then name', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      const tea = await idOf(tx, 'PLANT_TYPE', 'Tea');
      await admin.update(adminScope(), tea, updateCatalogOptionBody.parse({ isActive: false }));
      await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'PLANT_TYPE', name: 'Aaa first', sortOrder: 0 }));
      const out = await farmer.list(farmerScope(), farmerListCatalogOptionsQuery.parse({ kind: 'PLANT_TYPE' }));
      expect(out.items[0]!.name).toBe('Aaa first');
      expect(out.items.some((i) => i.name === 'Tea')).toBe(false);
      const order = await tx.query<{ name: string }>(
        `SELECT name FROM catalog_options WHERE kind = 'PLANT_TYPE' AND is_active ORDER BY sort_order, lower(name), id`,
      );
      expect(out.items.map((i) => i.name)).toEqual(order.rows.map((r) => r.name));
    });
  });

  it('BR-274: HTTP permission matrix: admin routes for SUPER/TOHFA only; the farmer list for farmers; customers and warehouse admins 403; anonymous 401', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const adminPath = '/v1/admin/catalog-options?kind=FUEL_TYPE';
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const res = await request(app).get(adminPath).set({ Authorization: `Bearer ${token(role)}` });
      expect(res.status).toBe(200);
      expect(adminCatalogOptionList.safeParse(res.body).success).toBe(true);
      expect(res.body.items.map((i: { name: string }) => i.name)).toContain('Diesel');
      expect((await request(app).get('/v1/admin/catalog-options').set({ Authorization: `Bearer ${token(role)}` })).status).toBe(422);
    }
    const deniedAdmin = [
      token(RoleCode.FARMER, { farmerId: newId() }),
      token(RoleCode.CUSTOMER, { customerId: newId() }),
      token(RoleCode.FARMER_ADMIN),
      token(RoleCode.MAIN_WH_ADMIN),
      token(RoleCode.SUB_WH_ADMIN),
    ];
    for (const t of deniedAdmin) {
      expect((await request(app).get(adminPath).set({ Authorization: `Bearer ${t}` })).status).toBe(403);
      expect((await request(app).post('/v1/admin/catalog-options').set({ Authorization: `Bearer ${t}` }).send({ kind: 'TOOL', name: 'Nope' })).status).toBe(403);
      expect((await request(app).patch(`/v1/admin/catalog-options/${newId()}`).set({ Authorization: `Bearer ${t}` }).send({ name: 'Nope' })).status).toBe(403);
    }
    expect((await request(app).get(adminPath)).status).toBe(401);

    const farmerPath = '/v1/farmers/me/catalog-options?kind=LIVESTOCK_SPECIES';
    const farmerRes = await request(app).get(farmerPath).set({ Authorization: `Bearer ${token(RoleCode.FARMER, { farmerId: newId() })}` });
    expect(farmerRes.status).toBe(200);
    expect(farmerCatalogOptionList.safeParse(farmerRes.body).success).toBe(true);
    expect(farmerRes.body.items.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining([...seededAnimalSpeciesCodes]));
    for (const t of [token(RoleCode.CUSTOMER, { customerId: newId() }), token(RoleCode.MAIN_WH_ADMIN), token(RoleCode.SUB_WH_ADMIN)]) {
      expect((await request(app).get(farmerPath).set({ Authorization: `Bearer ${t}` })).status).toBe(403);
    }
    expect((await request(app).get(farmerPath)).status).toBe(401);
  });
});
