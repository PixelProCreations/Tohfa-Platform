/**
 * BR-257 against PostgreSQL: the admin crop form's botanical / growing fields and growth stages,
 * stored as crop_master columns and the crop's own crop_milestone_templates rows.
 *
 * Every write runs inside one transaction that is ROLLED BACK, with the services' own transactions
 * as savepoints of it (so a forced failure rolls back exactly as a real withTransaction would). The
 * HTTP tests are read-only or are refused before any write. Needs a migrated + seeded `*_test`
 * database (migration 0222 and db/seed/001_reference.sql).
 */
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  ensureStandardUsers,
  insertFarmerWithPlot,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { cropMilestonesRepo } from '../crop-milestones/crop-milestones.repo.js';
import { createCropMilestonesService } from '../crop-milestones/crop-milestones.service.js';
import { cropsRepo, type CropsRepo } from './crops.repo.js';
import { listAdminCropMasterResponse, adminCropMasterResponse } from './crops.schema.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const TABLES = ['crop_master', 'crop_milestone_templates', 'farm_crop_milestones', 'audit_log'] as const;
const adminScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.TOHFA_ADMIN, permission: 'admin.crop_taxonomy.manage', userId: IDS.userTohfaAdmin });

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
    const name = `br257_${depth++}`;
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

const adminService = (tx: Executor, repo: CropsRepo = cropsRepo) =>
  createCropTaxonomyAdminService({ repo, db: tx, runTx: savepointRunner(tx) });

async function categoryId(tx: Executor): Promise<string> {
  const r = await tx.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1');
  return r.rows[0]!.id;
}

const SEVEN = [
  { stageCode: 'seeding', days: 5 },
  { stageCode: 'germination', days: 7 },
  { stageCode: 'vegetative', days: 20 },
  { stageCode: 'flowering', days: 15 },
  { stageCode: 'fruit_setting', days: 10 },
  { stageCode: 'ripening', days: 15 },
  { stageCode: 'harvest', days: 10 },
] as const;

/**
 * BR-264 (2026-12-08): admin responses now carry each stage's stored name and nameTa beside
 * {stageCode, days}; a legacy stage's name is BR-257's readable name. Codes, order and days below
 * are unchanged.
 */
const LEGACY_NAMES: Record<string, string> = {
  seeding: 'Seeding',
  germination: 'Germination',
  vegetative: 'Vegetative',
  flowering: 'Flowering',
  fruit_setting: 'Fruit-setting',
  ripening: 'Ripening',
  harvest: 'Harvest',
};
const named = (stages: ReadonlyArray<{ stageCode: string; days: number }>) =>
  stages.map((s) => ({ stageCode: s.stageCode, name: LEGACY_NAMES[s.stageCode], nameTa: null, days: s.days }));

const body = async (tx: Executor, extra: Record<string, unknown> = {}) => {
  const slug = `br257-${newId().slice(0, 8)}`;
  return { slug, name: `Crop ${slug}`, categoryId: await categoryId(tx), defaultUnit: 'kg' as const, ...extra };
};

interface TemplateDbRow {
  stage_code: string;
  stage_name: string;
  sequence_order: number;
  expected_days_after_planting: number;
}
const ownTemplates = async (tx: Executor, cropId: string) =>
  (
    await tx.query<TemplateDbRow>(
      `SELECT stage_code, stage_name, sequence_order, expected_days_after_planting
         FROM crop_milestone_templates WHERE crop_master_id = $1 ORDER BY sequence_order`,
      [cropId],
    )
  ).rows;

beforeAll(async () => {
  ready = await requireDatabaseTables(...TABLES);
  if (ready) {
    const cols = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'crop_master' AND column_name = 'suitable_soils'`);
    ready = cols.rowCount === 1; // migration 0222 applied
  }
});

describeIfDatabase('BR-257 admin crop master (PostgreSQL)', () => {
  it('BR-257a: create with every new field stores the columns and returns them', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(
        adminScope(),
        await body(tx, {
          family: 'Amaranthaceae',
          classification: 'Root vegetable',
          variety: 'Detroit',
          suitableZones: ['Zone A', 'Zone B'],
          suitableSoils: ['Loamy', 'Sandy loam'],
          notes: 'Cool nights',
        }),
      );
      const row = (
        await tx.query(
          `SELECT family, classification, variety, suitable_zones, suitable_soils, notes FROM crop_master WHERE id = $1`,
          [created.id],
        )
      ).rows[0];
      expect(row).toEqual({
        family: 'Amaranthaceae',
        classification: 'Root vegetable',
        variety: 'Detroit',
        suitable_zones: ['Zone A', 'Zone B'],
        suitable_soils: ['Loamy', 'Sandy loam'],
        notes: 'Cool nights',
      });
      expect(created).toMatchObject({ family: 'Amaranthaceae', suitableZones: ['Zone A', 'Zone B'], suitableSoils: ['Loamy', 'Sandy loam'], notes: 'Cool nights', growthStages: [] });
      expect(adminCropMasterResponse.safeParse(created).success).toBe(true);

      // A crop created with none of them still works and returns nulls.
      const plain = await adminService(tx).create(adminScope(), await body(tx));
      expect(plain).toMatchObject({ family: null, classification: null, variety: null, suitableZones: null, suitableSoils: null, notes: null, growthStages: [] });
      expect(plain.updatedAt).toBeNull();
    });
  });

  it('BR-257b: growthStages become template rows with STAGE_ codes, names, order and cumulative offsets', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(adminScope(), await body(tx, { growthStages: SEVEN.map((s) => ({ ...s })) }));
      expect(await ownTemplates(tx, created.id)).toEqual([
        { stage_code: 'STAGE_SEEDING', stage_name: 'Seeding', sequence_order: 1, expected_days_after_planting: 5 },
        { stage_code: 'STAGE_GERMINATION', stage_name: 'Germination', sequence_order: 2, expected_days_after_planting: 12 },
        { stage_code: 'STAGE_VEGETATIVE', stage_name: 'Vegetative', sequence_order: 3, expected_days_after_planting: 32 },
        { stage_code: 'STAGE_FLOWERING', stage_name: 'Flowering', sequence_order: 4, expected_days_after_planting: 47 },
        { stage_code: 'STAGE_FRUIT_SETTING', stage_name: 'Fruit-setting', sequence_order: 5, expected_days_after_planting: 57 },
        { stage_code: 'STAGE_RIPENING', stage_name: 'Ripening', sequence_order: 6, expected_days_after_planting: 72 },
        { stage_code: 'STAGE_HARVEST', stage_name: 'Harvest', sequence_order: 7, expected_days_after_planting: 82 },
      ]);
      // Zero-day stages are not written.
      const sparse = await adminService(tx).create(
        adminScope(),
        await body(tx, { growthStages: [{ stageCode: 'seeding', days: 4 }, { stageCode: 'germination', days: 0 }, { stageCode: 'harvest', days: 6 }] }),
      );
      expect((await ownTemplates(tx, sparse.id)).map((r) => [r.stage_code, r.sequence_order, r.expected_days_after_planting])).toEqual([
        ['STAGE_SEEDING', 1, 4],
        ['STAGE_HARVEST', 2, 10],
      ]);
      // The universal templates are untouched.
      const universal = await tx.query(`SELECT count(*)::int AS n FROM crop_milestone_templates WHERE crop_master_id IS NULL`);
      expect(universal.rows[0].n).toBe(6);
    });
  });

  it('BR-257c: update replaces the template; an empty array removes it so BR-57b uses the universal one', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { growthStages: [{ stageCode: 'seeding', days: 5 }, { stageCode: 'harvest', days: 60 }] }));

      const replaced = await svc.update(adminScope(), created.id, {
        growthStages: [{ stageCode: 'flowering', days: 30 }, { stageCode: 'harvest', days: 20 }],
      });
      expect((await ownTemplates(tx, created.id)).map((r) => [r.stage_code, r.expected_days_after_planting])).toEqual([
        ['STAGE_FLOWERING', 30],
        ['STAGE_HARVEST', 50],
      ]);
      expect(replaced.growthStages).toEqual(named([{ stageCode: 'flowering', days: 30 }, { stageCode: 'harvest', days: 20 }]));
      // a template-only edit still counts as an edit
      expect(replaced.updatedAt).not.toBeNull();

      // null / absent: untouched
      await svc.update(adminScope(), created.id, { name: 'Renamed' });
      await svc.update(adminScope(), created.id, { notes: 'n', growthStages: null });
      expect(await ownTemplates(tx, created.id)).toHaveLength(2);

      // BR-57b: with its own template a crop gets ONLY those stages ...
      const fx = await insertFarmerWithPlot(tx);
      const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, created.id, 'PLANNED');
      const milestones = createCropMilestonesService({ repo: cropMilestonesRepo, cropsRepo, db: tx, runTx: savepointRunner(tx) });
      const scope = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crop_milestone.manage_own', farmerId: fx.farmerId, userId: fx.userId });
      const own = (await milestones.initializeMilestones(scope, farmCropId)).milestones.items;
      expect(own.map((m) => m.stageCode)).toEqual(['STAGE_FLOWERING', 'STAGE_HARVEST']);

      // ... and after the template is removed a crop planted later gets the universal six.
      const cleared = await svc.update(adminScope(), created.id, { growthStages: [] });
      expect(cleared.growthStages).toEqual([]);
      expect(await ownTemplates(tx, created.id)).toEqual([]);
      const fx2 = await insertFarmerWithPlot(tx);
      const planted2 = await plantFarmCrop(tx, fx2.farmerId, created.id, 'PLANNED');
      const scope2 = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crop_milestone.manage_own', farmerId: fx2.farmerId, userId: fx2.userId });
      const universal = (await milestones.initializeMilestones(scope2, planted2.farmCropId)).milestones.items;
      expect(universal.map((m) => m.stageCode)).toEqual(['STAGE_SOWING', 'STAGE_VEGETATIVE', 'STAGE_FLOWERING', 'STAGE_FRUITING', 'STAGE_MATURITY', 'STAGE_HARVEST']);
    });
  });

  it('BR-257d: the template write rolls back with the crop write (create and update)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      // A repo whose template write succeeds in SQL and THEN fails, so the rows exist when it throws.
      const failing: CropsRepo = {
        ...cropsRepo,
        replaceOwnMilestoneTemplate: async (db, id, stages) => {
          await cropsRepo.replaceOwnMilestoneTemplate(db, id, stages);
          throw new Error('boom after the template write');
        },
      };
      const slugBody = await body(tx, { growthStages: [{ stageCode: 'seeding', days: 5 }] });
      const auditsBefore = (await tx.query(`SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'crop_taxonomy.crop_master.%'`)).rows[0].n;
      await expect(adminService(tx, failing).create(adminScope(), slugBody)).rejects.toThrow('boom');
      expect((await tx.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [slugBody.slug])).rowCount).toBe(0);
      expect((await tx.query(`SELECT count(*)::int AS n FROM crop_milestone_templates WHERE stage_code = 'STAGE_SEEDING' AND crop_master_id IS NOT NULL`)).rows[0].n).toBe(0);

      // update: the new name and the new template both go, the old template stays.
      const created = await adminService(tx).create(adminScope(), await body(tx, { growthStages: [{ stageCode: 'harvest', days: 9 }] }));
      await expect(
        adminService(tx, failing).update(adminScope(), created.id, { name: 'Should not stick', growthStages: [{ stageCode: 'seeding', days: 1 }] }),
      ).rejects.toThrow('boom');
      expect((await tx.query(`SELECT name FROM crop_master WHERE id = $1`, [created.id])).rows[0].name).toBe(created.name);
      expect((await ownTemplates(tx, created.id)).map((r) => r.stage_code)).toEqual(['STAGE_HARVEST']);

      // Only the successful create left an audit row.
      const auditsAfter = (await tx.query(`SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'crop_taxonomy.crop_master.%'`)).rows[0].n;
      expect(auditsAfter - auditsBefore).toBe(1);
    });
  });

  it('BR-257e: replacing a template never rewrites existing farm_crop_milestones', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { growthStages: [{ stageCode: 'seeding', days: 5 }, { stageCode: 'harvest', days: 40 }] }));
      const fx = await insertFarmerWithPlot(tx);
      const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, created.id, 'PLANNED');
      const milestones = createCropMilestonesService({ repo: cropMilestonesRepo, cropsRepo, db: tx, runTx: savepointRunner(tx) });
      const scope = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crop_milestone.manage_own', farmerId: fx.farmerId, userId: fx.userId });
      await milestones.initializeMilestones(scope, farmCropId);

      const snapshot = async () =>
        (
          await tx.query(
            `SELECT id, template_id, stage_code, stage_name, sequence_order, status, target_date::text, completed_on::text, notes, created_at, updated_at
               FROM farm_crop_milestones WHERE farm_crop_id = $1 ORDER BY sequence_order`,
            [farmCropId],
          )
        ).rows;
      const before = await snapshot();
      expect(before.map((r) => r.stage_code)).toEqual(['STAGE_SEEDING', 'STAGE_HARVEST']);

      // Same stages, different days: every milestone row is identical afterwards, template_id included.
      await svc.update(adminScope(), created.id, { growthStages: [{ stageCode: 'seeding', days: 9 }, { stageCode: 'harvest', days: 99 }] });
      expect(await snapshot()).toEqual(before);

      // A stage that is dropped and one that is added: the farmer's milestones keep their stage,
      // status and dates; only the dropped stage's link to its (now deleted) template is cleared by
      // the foreign key. The kept stage is byte-identical.
      await svc.update(adminScope(), created.id, { growthStages: [{ stageCode: 'seeding', days: 9 }, { stageCode: 'flowering', days: 20 }] });
      const after = await snapshot();
      expect(after).toHaveLength(2);
      expect(after[0]).toEqual(before[0]);
      const { template_id: _t1, ...harvestBefore } = before[1];
      const { template_id: harvestTemplate, ...harvestAfter } = after[1];
      expect(harvestTemplate).toBeNull();
      expect({ ...harvestAfter, updated_at: null }).toEqual({ ...harvestBefore, updated_at: null });
    });
  });

  it('BR-257f: responses carry per-stage days rebuilt from the template (get-after-write, update and list)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { growthStages: SEVEN.map((s) => ({ ...s })) }));
      expect(created.growthStages).toEqual(named(SEVEN));
      const noStages = await svc.create(adminScope(), await body(tx));

      const list = await svc.list(adminScope());
      expect(listAdminCropMasterResponse.safeParse(list).success).toBe(true);
      expect(list.items.find((i) => i.id === created.id)?.growthStages).toEqual(named(SEVEN));
      expect(list.items.find((i) => i.id === noStages.id)?.growthStages).toEqual([]);
      // Seeded crops (no own template) come back with an empty list, never the universal stages.
      for (const item of list.items.filter((i) => i.id !== created.id)) expect(item.growthStages).toEqual([]);

      const updated = await svc.update(adminScope(), created.id, { growthStages: [{ stageCode: 'ripening', days: 11 }, { stageCode: 'harvest', days: 4 }] });
      expect(updated.growthStages).toEqual(named([{ stageCode: 'ripening', days: 11 }, { stageCode: 'harvest', days: 4 }]));
    });
  });

  it('BR-257g: the farmer crop-master list has none of the new fields, even for a crop that has them', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(
        adminScope(),
        await body(tx, { family: 'F', classification: 'C', variety: 'V', suitableZones: ['z'], suitableSoils: ['s'], notes: 'n', growthStages: [{ stageCode: 'seeding', days: 5 }] }),
      );
      const farmerSvc = createCropsService({ repo: cropsRepo, db: tx, runTx: savepointRunner(tx) });
      const { items } = await farmerSvc.listCropMaster(
        aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: IDS.userFarmer }),
      );
      const mine = items.find((i) => i.id === created.id);
      expect(mine).toBeDefined();
      expect(Object.keys(mine!).sort()).toEqual(
        [
          'id', 'code', 'slug', 'name', 'nameTa', 'categoryId', 'botanicalName', 'defaultUnit', 'seasonMonths', 'shelfLifeDays',
          'iconKey', 'isActive', 'gradeSystem', 'durationDays', 'storageTemp', 'description', 'deactivationReason', 'createdBy',
          'createdAt', 'updatedAt', 'imageUrl', // BR-263: the crop image (signed URL) reaches the farmer picker
          'supportedGrades', // BR-265: the crop's sellable grades are on the CropMaster shape (farmer and admin)
          'categorySlug', 'categoryName', // BR-263 item 10: the crop category, on the farmer picker only
          'isPerennial', // BR-290 item 1: a derived boolean only; growthPatternKey itself stays admin-only
        ].sort(),
      );
    });
  });

  it('BR-257h: farmer and customer are 403 on every admin crop-master route; super and tohfa admin are 200 on the list', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
      signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });
    const stages = { growthStages: [{ stageCode: 'seeding', days: 3 }] };
    const someId = newId();
    for (const t of [token(RoleCode.FARMER, { farmerId: newId() }), token(RoleCode.CUSTOMER, { customerId: newId() })]) {
      const auth = { Authorization: `Bearer ${t}` };
      expect((await request(app).get('/v1/admin/crop-master').set(auth)).status).toBe(403);
      expect((await request(app).post('/v1/admin/crop-master').set(auth).send({ slug: 'x', name: 'X', categoryId: newId(), ...stages })).status).toBe(403);
      expect((await request(app).patch(`/v1/admin/crop-master/${someId}`).set(auth).send(stages)).status).toBe(403);
    }
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const res = await request(app).get('/v1/admin/crop-master').set({ Authorization: `Bearer ${token(role)}` });
      expect(res.status).toBe(200);
      expect(listAdminCropMasterResponse.safeParse(res.body).success).toBe(true);
    }
    // The farmer's own list is still 200 and carries no admin-only key.
    const farmerRes = await request(app).get('/v1/farmers/me/crop-master').set({ Authorization: `Bearer ${token(RoleCode.FARMER, { farmerId: IDS.farmer })}` });
    expect(farmerRes.status).toBe(200);
    for (const item of farmerRes.body.items) {
      for (const leaked of ['family', 'classification', 'variety', 'suitableZones', 'suitableSoils', 'notes', 'growthStages', 'createdByName']) {
        expect(item).not.toHaveProperty(leaked);
      }
    }
  });

  it('BR-257i: a duplicate stage, an unknown code and negative days are 422 over HTTP, and nothing is written', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const admin = { Authorization: `Bearer ${signAccessToken({ sub: newId(), roles: [{ code: RoleCode.SUPER_ADMIN }], customerId: null, farmerId: null })}` };
    const cat = await categoryId(pool);
    const slug = `br257-422-${newId().slice(0, 8)}`;
    const base = { slug, name: 'Rejected', categoryId: cat };
    const cases: unknown[] = [
      [{ stageCode: 'seeding', days: 1 }, { stageCode: 'seeding', days: 2 }],
      [{ stageCode: 'dormancy', days: 1 }],
      [{ stageCode: 'seeding', days: -1 }],
    ];
    for (const growthStages of cases) {
      const res = await request(app).post('/v1/admin/crop-master').set(admin).send({ ...base, growthStages });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      const patch = await request(app).patch(`/v1/admin/crop-master/${newId()}`).set(admin).send({ growthStages });
      expect(patch.status).toBe(422);
    }
    expect((await pool.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [slug])).rowCount).toBe(0);
  });
});
