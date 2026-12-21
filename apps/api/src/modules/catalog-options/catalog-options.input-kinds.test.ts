/**
 * BR-306: application methods and input purposes are admin-managed catalog options (BR-274 kinds
 * APPLICATION_METHOD and INPUT_PURPOSE, migrations 0256 and 0257).
 *
 * The derivation helpers are tested pure; everything else runs against a migrated `*_test`
 * database. Writes run inside one transaction that is ROLLED BACK (the service's own transactions
 * are savepoints of it); the HTTP test only reads.
 */
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  ensureStandardUsers,
  insertCrop,
  insertFarmerWithPlot,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { catalogOptionsRepo } from './catalog-options.repo.js';
import {
  adminListCatalogOptionsQuery,
  catalogOptionKinds,
  createCatalogOptionBody,
  farmerCatalogOptionList,
  farmerListCatalogOptionsQuery,
  updateCatalogOptionBody,
} from './catalog-options.schema.js';
import { createCatalogOptionsAdminService, createCatalogOptionsFarmerService, type TransactionRunner } from './catalog-options.service.js';
import { deriveSpeciesCodeBase } from './speciesCode.js';

const SEEDED_METHODS = ['Drench', 'Foliar spray', 'Drip irrigation', 'Soil incorporation', 'Broadcasting', 'Root drench'];
const SEEDED_PURPOSES = [
  { code: 'GENERAL_NUTRITION', name: 'General nutrition' },
  { code: 'PEST_PREVENTION', name: 'Pest prevention' },
  { code: 'DISEASE_CONTROL', name: 'Disease control' },
  { code: 'SOIL_FERTILITY', name: 'Soil fertility' },
  { code: 'FLOWERING_BOOSTER', name: 'Flowering booster' },
];

const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'admin.catalog_options.manage', userId: IDS.userTohfaAdmin });
const farmerScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.catalog_options.view', farmerId: IDS.farmer, userId: IDS.userFarmer });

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
    const name = `br306_${depth++}`;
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

async function idOf(tx: Executor, kind: string, name: string): Promise<string> {
  const r = await tx.query<{ id: string }>(`SELECT id FROM catalog_options WHERE kind = $1 AND name = $2`, [kind, name]);
  if (r.rows[0] === undefined) throw new Error(`no ${kind} option named ${name}`);
  return r.rows[0].id;
}

describe('BR-306: the two input kinds in the schema and the code derivation', () => {
  it('BR-306b: APPLICATION_METHOD and INPUT_PURPOSE are accepted kinds on every request schema', () => {
    for (const kind of ['APPLICATION_METHOD', 'INPUT_PURPOSE'] as const) {
      expect(catalogOptionKinds).toContain(kind);
      expect(adminListCatalogOptionsQuery.safeParse({ kind }).success).toBe(true);
      expect(farmerListCatalogOptionsQuery.safeParse({ kind }).success).toBe(true);
      expect(createCatalogOptionBody.safeParse({ kind, name: 'Something' }).success).toBe(true);
    }
  });

  it('BR-306b: a purpose name with no Latin letter falls back to the neutral PURPOSE base, not SPECIES', () => {
    expect(deriveSpeciesCodeBase('வேர் வளர்ச்சி', 'PURPOSE')).toBe('PURPOSE');
    expect(deriveSpeciesCodeBase('2nd flush booster', 'PURPOSE')).toBe('PURPOSE_2ND_FLUSH_BOOSTER');
    expect(deriveSpeciesCodeBase('Root growth', 'PURPOSE')).toBe('ROOT_GROWTH');
    // The species default is unchanged.
    expect(deriveSpeciesCodeBase('வாத்து')).toBe('SPECIES');
  });
});

let ready = false;
beforeAll(async () => {
  ready = await requireDatabaseTables('catalog_options', 'crop_inputs', 'farm_crops', 'audit_log');
});

describeIfDatabase('BR-306 input catalog options (PostgreSQL)', () => {
  it('BR-306a: the farmer endpoint returns the seeded methods (code null) and purposes (with codes), active only, in sort order', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const farmerToken = signAccessToken({ sub: newId(), roles: [{ code: RoleCode.FARMER }], farmerId: newId(), customerId: null });

    const methods = await request(app).get('/v1/farmers/me/catalog-options?kind=APPLICATION_METHOD').set({ Authorization: `Bearer ${farmerToken}` });
    expect(methods.status).toBe(200);
    expect(farmerCatalogOptionList.safeParse(methods.body).success).toBe(true);
    const methodItems = methods.body.items as Array<{ name: string; code: string | null; kind: string }>;
    // The seeded ones appear, in their seeded order (an admin may have added more around them).
    expect(methodItems.map((i) => i.name).filter((n) => SEEDED_METHODS.includes(n))).toEqual(SEEDED_METHODS);
    for (const i of methodItems) expect(i).toMatchObject({ kind: 'APPLICATION_METHOD', code: null });

    const purposes = await request(app).get('/v1/farmers/me/catalog-options?kind=INPUT_PURPOSE').set({ Authorization: `Bearer ${farmerToken}` });
    expect(purposes.status).toBe(200);
    expect(farmerCatalogOptionList.safeParse(purposes.body).success).toBe(true);
    const purposeItems = purposes.body.items as Array<{ name: string; code: string | null }>;
    const seededCodes = SEEDED_PURPOSES.map((p) => p.code);
    expect(purposeItems.filter((i) => i.code !== null && seededCodes.includes(i.code)).map((i) => ({ code: i.code, name: i.name }))).toEqual(SEEDED_PURPOSES);
    for (const i of purposeItems) expect(i.code).not.toBeNull();

    // Exactly the active rows, in the BR-274 order.
    for (const [kind, items] of [
      ['APPLICATION_METHOD', methodItems],
      ['INPUT_PURPOSE', purposeItems],
    ] as const) {
      const order = await pool.query<{ name: string }>(
        `SELECT name FROM catalog_options WHERE kind = $1 AND is_active ORDER BY sort_order, lower(name), id`,
        [kind],
      );
      expect(items.map((i) => i.name)).toEqual(order.rows.map((r) => r.name));
    }
  });

  it('BR-306b: creating a purpose derives an immutable code (unique per kind, _2 on a clash); a method stores no code; a purpose may share a species code', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin } = services(tx);
      const marker = newId().slice(0, 6).toUpperCase().replace(/[^A-Z]/g, 'Q');

      const purpose = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'INPUT_PURPOSE', name: `Root growth ${marker}` }));
      expect(purpose).toMatchObject({ kind: 'INPUT_PURPOSE', code: `ROOT_GROWTH_${marker}`, parentId: null, isActive: true });

      const renamed = await admin.update(adminScope(), purpose.id, updateCatalogOptionBody.parse({ name: `Root development ${marker}` }));
      expect(renamed).toMatchObject({ code: `ROOT_GROWTH_${marker}`, name: `Root development ${marker}` });

      // A different name whose code base is taken within the kind gets _2.
      const clash = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'INPUT_PURPOSE', name: 'General nutrition!' }));
      expect(clash.code).toBe('GENERAL_NUTRITION_2');

      const method = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'APPLICATION_METHOD', name: `Seed treatment ${marker}` }));
      expect(method).toMatchObject({ kind: 'APPLICATION_METHOD', code: null });

      // CATTLE is a LIVESTOCK_SPECIES code; a purpose with the same code is a different list.
      const cattle = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'INPUT_PURPOSE', name: 'Cattle' }));
      expect(cattle.code).toBe('CATTLE');
      const species = await tx.query(`SELECT 1 FROM catalog_options WHERE kind = 'LIVESTOCK_SPECIES' AND code = 'CATTLE'`);
      expect(species.rowCount).toBe(1);

      // A Tamil-only purpose name gets the neutral PURPOSE base (never SPECIES).
      const tamil = await admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'INPUT_PURPOSE', name: 'வேர் வளர்ச்சி' }));
      expect(tamil.code).toMatch(/^PURPOSE(_\d+)?$/);

      // A duplicate name within the kind is still 409; the code is still not a body field.
      await expect(admin.create(adminScope(), createCatalogOptionBody.parse({ kind: 'APPLICATION_METHOD', name: 'drench' }))).rejects.toMatchObject({
        code: 'CONFLICT',
        status: 409,
      });
      expect(createCatalogOptionBody.safeParse({ kind: 'INPUT_PURPOSE', name: 'X', code: 'X' }).success).toBe(false);

      // A parent is refused on both kinds.
      const cattleSpecies = await idOf(tx, 'LIVESTOCK_SPECIES', 'Cattle');
      for (const kind of ['APPLICATION_METHOD', 'INPUT_PURPOSE'] as const) {
        await expect(admin.create(adminScope(), createCatalogOptionBody.parse({ kind, name: `Parented ${marker}`, parentId: cattleSpecies }))).rejects.toMatchObject({
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  it('BR-306c: retiring an option hides it from the farmer list and keeps it in the admin list with includeInactive=true', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin, farmer } = services(tx);
      for (const [kind, name] of [
        ['APPLICATION_METHOD', 'Root drench'],
        ['INPUT_PURPOSE', 'Flowering booster'],
      ] as const) {
        const id = await idOf(tx, kind, name);
        await admin.update(adminScope(), id, updateCatalogOptionBody.parse({ isActive: false }));

        const farmerList = await farmer.list(farmerScope(), farmerListCatalogOptionsQuery.parse({ kind }));
        expect(farmerList.items.some((i) => i.id === id)).toBe(false);
        const adminActive = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind }));
        expect(adminActive.items.some((i) => i.id === id)).toBe(false);
        const adminAll = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind, includeInactive: 'true' }));
        expect(adminAll.items.find((i) => i.id === id)).toMatchObject({ isActive: false, name });
      }
    });
  });

  it('BR-306d: usage counts match live crop_inputs rows by name (methods, case and spaces ignored) and by code (purposes)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { admin } = services(tx);
      const countsOf = async (kind: 'APPLICATION_METHOD' | 'INPUT_PURPOSE', key: 'name' | 'code') => {
        const out = await admin.list(adminScope(), adminListCatalogOptionsQuery.parse({ kind, includeInactive: 'true' }));
        return Object.fromEntries(out.items.map((i) => [i[key] ?? i.name, i.usageCount]));
      };
      const baseMethods = await countsOf('APPLICATION_METHOD', 'name');
      const basePurposes = await countsOf('INPUT_PURPOSE', 'code');

      const f = await insertFarmerWithPlot(tx);
      const cropId = await insertCrop(tx);
      const { farmCropId } = await plantFarmCrop(tx, f.farmerId, cropId);
      const log = (method: string | null, purpose: string | null, deleted = false) =>
        tx.query(
          `INSERT INTO crop_inputs (farmer_id, farm_crop_id, input_type, input_name, applied_on, quantity, unit, application_method, purpose, deleted_at)
           VALUES ($1, $2, 'BIO_INPUT', 'Panchagavya', current_date, 1, 'LITRE', $3, $4, CASE WHEN $5::boolean THEN now() END)`,
          [f.farmerId, farmCropId, method, purpose, deleted],
        );
      await log('Drench', 'GENERAL_NUTRITION');
      await log('  drench ', 'GENERAL_NUTRITION');
      await log('FOLIAR SPRAY', 'PEST_PREVENTION');
      await log('Drench', 'PEST_PREVENTION', true); // soft-deleted: not counted
      await log('Something typed', 'General nutrition'); // free text: a label is not a code
      await log(null, null);

      const plus = (b: Record<string, number>, k: string) => b[k] ?? 0;
      const methods = await countsOf('APPLICATION_METHOD', 'name');
      expect(methods['Drench']).toBe(plus(baseMethods, 'Drench') + 2);
      expect(methods['Foliar spray']).toBe(plus(baseMethods, 'Foliar spray') + 1);
      expect(methods['Root drench']).toBe(plus(baseMethods, 'Root drench'));
      const purposes = await countsOf('INPUT_PURPOSE', 'code');
      expect(purposes['GENERAL_NUTRITION']).toBe(plus(basePurposes, 'GENERAL_NUTRITION') + 2);
      expect(purposes['PEST_PREVENTION']).toBe(plus(basePurposes, 'PEST_PREVENTION') + 1);
      expect(purposes['SOIL_FERTILITY']).toBe(plus(basePurposes, 'SOIL_FERTILITY'));

      // The single-row admin read uses the same count.
      const drenchId = await idOf(tx, 'APPLICATION_METHOD', 'Drench');
      const one = await admin.update(adminScope(), drenchId, updateCatalogOptionBody.parse({ sortOrder: 15 }));
      expect(one.usageCount).toBe(methods['Drench']);
    });
  });
});
