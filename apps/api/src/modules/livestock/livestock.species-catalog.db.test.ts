/**
 * BR-274 against PostgreSQL: livestock_animals.species is checked against the ACTIVE
 * LIVESTOCK_SPECIES options of catalog_options (migration 0237), on the farmer path and the admin
 * on-behalf path, and an animal whose species is later retired stays readable and editable.
 *
 * Every test runs inside one transaction that is ROLLED BACK; the services' own transactions are
 * savepoints of it. Needs a migrated `*_test` database (migration 0237).
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { ensureStandardUsers, insertFarmerWithPlot, requireDatabaseTables, requireTestDatabaseName, type FarmerFixture } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS } from '../../test/factories.js';
import type { FarmsService } from '../farms/farms.service.js';
import { createAnimalBody, seededAnimalSpeciesCodes, updateAnimalBody } from './livestock.schema.js';
import { createLivestockAdminService, createLivestockService, type TransactionRunner } from './livestock.service.js';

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
    const name = `br274_lv_${depth++}`;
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

function world(tx: Executor, f: FarmerFixture) {
  const farmsSvc = {
    async list() {
      return [{ id: f.farmId }];
    },
  } as unknown as FarmsService;
  const farmerScope = (permission: string): ResolvedScope =>
    aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission, farmerId: f.farmerId, userId: f.userId });
  const adminScope = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'farmer.farm_records.manage', userId: IDS.userTohfaAdmin });
  return {
    farmer: createLivestockService({ db: tx, runTx: savepointRunner(tx), farmsSvc }),
    admin: createLivestockAdminService({ db: tx, runTx: savepointRunner(tx) }),
    create: farmerScope('farmer.livestock.create_own'),
    edit: farmerScope('farmer.livestock.edit_own'),
    view: farmerScope('farmer.livestock.view_own'),
    adminScope,
  };
}

const body = (tag: string, species: string) => createAnimalBody.parse({ tag, species, gender: 'FEMALE' });

async function addSpecies(tx: Executor, code: string, name: string): Promise<void> {
  await tx.query(`INSERT INTO catalog_options (kind, code, name, sort_order) VALUES ('LIVESTOCK_SPECIES', $1, $2, 900)`, [code, name]);
}

beforeAll(async () => {
  ready = await requireDatabaseTables('catalog_options', 'livestock_animals', 'farms');
});

describeIfDatabase('BR-274 livestock species from the catalog (PostgreSQL)', () => {
  it('BR-274: every seeded species and an admin-added active species can be registered; the old CHECK no longer blocks the new one', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = world(tx, await insertFarmerWithPlot(tx));
      await addSpecies(tx, 'ZZ_RABBIT', 'Zz Rabbit');
      for (const [i, species] of [...seededAnimalSpeciesCodes, 'ZZ_RABBIT'].entries()) {
        const animal = await w.farmer.createAnimal(w.create, body(`BR274-${i}`, species));
        expect(animal.species).toBe(species);
      }
    });
  });

  it('BR-274: unknown and retired species are refused (422 body.species) on the farmer and admin on-behalf paths; nothing is stored', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f = await insertFarmerWithPlot(tx);
      const w = world(tx, f);
      await tx.query(`UPDATE catalog_options SET is_active = false WHERE code = 'SHEEP'`);
      for (const species of ['ZZ_UNKNOWN', 'SHEEP']) {
        await expect(w.farmer.createAnimal(w.create, body('X-1', species))).rejects.toMatchObject({
          code: 'VALIDATION_FAILED',
          status: 422,
          errors: { 'body.species': [expect.any(String)] },
        });
        await expect(w.admin.createAnimalForFarmer(w.adminScope, f.farmerId, body('X-2', species))).rejects.toMatchObject({
          code: 'VALIDATION_FAILED',
          status: 422,
        });
      }
      const stored = await tx.query(`SELECT 1 FROM livestock_animals WHERE farm_id = $1`, [f.farmId]);
      expect(stored.rowCount).toBe(0);
    });
  });

  it('BR-274: an animal whose species is retired later stays readable and updatable without changing species; it cannot move to a retired species', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f = await insertFarmerWithPlot(tx);
      const w = world(tx, f);
      await addSpecies(tx, 'ZZ_EMU', 'Zz Emu');
      const emu = await w.farmer.createAnimal(w.create, body('E-1', 'ZZ_EMU'));
      const cow = await w.farmer.createAnimal(w.create, body('C-1', 'CATTLE'));
      await tx.query(`UPDATE catalog_options SET is_active = false WHERE code = 'ZZ_EMU'`);

      expect((await w.farmer.getAnimal(w.view, emu.id)).species).toBe('ZZ_EMU');
      const list = await w.farmer.listAnimals(w.view, { limit: 20, species: 'ZZ_EMU' });
      expect(list.items.map((a) => a.id)).toEqual([emu.id]);
      expect((await w.farmer.updateAnimal(w.edit, emu.id, updateAnimalBody.parse({ notes: 'kept' }))).species).toBe('ZZ_EMU');
      expect((await w.farmer.updateAnimal(w.edit, emu.id, updateAnimalBody.parse({ species: 'ZZ_EMU', breed: 'Local' }))).breed).toBe('Local');
      expect((await w.admin.listAnimalsForFarmer(w.adminScope, f.farmerId)).items.map((a) => a.species).sort()).toEqual(['CATTLE', 'ZZ_EMU']);

      await expect(w.farmer.updateAnimal(w.edit, cow.id, updateAnimalBody.parse({ species: 'ZZ_EMU' }))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        status: 422,
      });
      await expect(w.admin.updateAnimalForFarmer(w.adminScope, f.farmerId, cow.id, updateAnimalBody.parse({ species: 'ZZ_EMU' }))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
      expect((await w.farmer.getAnimal(w.view, cow.id)).species).toBe('CATTLE');
      // Moving an emu to an active species is still allowed.
      expect((await w.farmer.updateAnimal(w.edit, emu.id, updateAnimalBody.parse({ species: 'POULTRY' }))).species).toBe('POULTRY');
    });
  });
});
