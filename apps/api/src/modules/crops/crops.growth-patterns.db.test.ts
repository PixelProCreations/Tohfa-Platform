/**
 * BR-264 against PostgreSQL: the crop growth patterns of migration 0228, the crop's own freely
 * edited milestone template (named stages), and a farmer crop planted from it (BR-57b / BR-254).
 *
 * Every write runs inside one transaction that is ROLLED BACK, with the services' own transactions
 * as savepoints of it (so a forced failure rolls back exactly as a real withTransaction would). The
 * HTTP tests are read-only or are refused before any write. Needs a migrated + seeded `*_test`
 * database (migration 0228 and db/seed/001_reference.sql).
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
import {
  ensureStandardUsers,
  insertFarmerWithPlot,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
  type FarmerFixture,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { cropMilestonesRepo } from '../crop-milestones/crop-milestones.repo.js';
import { cropMilestonesListResponse, cropMilestoneUpdateResponse } from '../crop-milestones/crop-milestones.schema.js';
import { createCropMilestonesService } from '../crop-milestones/crop-milestones.service.js';
import { cropsRepo, type CropsRepo } from './crops.repo.js';
import { adminCropMasterResponse, listCropGrowthPatternsResponse } from './crops.schema.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const TABLES = ['crop_master', 'crop_milestone_templates', 'farm_crop_milestones', 'audit_log', 'crop_growth_patterns', 'crop_growth_pattern_stages'] as const;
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
    const name = `br264_${depth++}`;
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

const adminService = (tx: Executor, repo: CropsRepo = cropsRepo) => createCropTaxonomyAdminService({ repo, db: tx, runTx: savepointRunner(tx) });
const milestonesService = (tx: Executor) => createCropMilestonesService({ repo: cropMilestonesRepo, cropsRepo, db: tx, runTx: savepointRunner(tx) });
const farmerScope = (fx: FarmerFixture): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crop_milestone.manage_own', farmerId: fx.farmerId, userId: fx.userId });

async function categoryId(tx: Executor): Promise<string> {
  const r = await tx.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1');
  return r.rows[0]!.id;
}

const body = async (tx: Executor, extra: Record<string, unknown> = {}) => {
  const slug = `br264-${newId().slice(0, 8)}`;
  return { slug, name: `Crop ${slug}`, categoryId: await categoryId(tx), defaultUnit: 'kg' as const, ...extra };
};

interface TemplateDbRow {
  id: string;
  stage_code: string;
  stage_name: string;
  stage_name_ta: string | null;
  sequence_order: number;
  expected_days_after_planting: number;
}
const ownTemplates = async (tx: Executor, cropId: string) =>
  (
    await tx.query<TemplateDbRow>(
      `SELECT id, stage_code, stage_name, stage_name_ta, sequence_order, expected_days_after_planting
         FROM crop_milestone_templates WHERE crop_master_id = $1 ORDER BY sequence_order`,
      [cropId],
    )
  ).rows;

const milestoneSnapshot = async (tx: Executor, farmCropId: string) =>
  (
    await tx.query(
      `SELECT id, template_id, stage_code, stage_name, stage_name_ta, sequence_order, status, target_date::text, completed_on::text, notes, created_at, updated_at
         FROM farm_crop_milestones WHERE farm_crop_id = $1 ORDER BY sequence_order`,
      [farmCropId],
    )
  ).rows;

const EXPECTED_PATTERNS: Array<[string, string, string[]]> = [
  ['root_bulb', 'Root & bulb', ['Sowing', 'Germination', 'Leaf growth', 'Root/bulb filling', 'Maturity', 'Harvest']],
  ['tuber', 'Tuber', ['Planting', 'Sprouting', 'Vine growth', 'Tuber start', 'Tuber bulking', 'Maturity', 'Harvest']],
  ['leaf_head', 'Leaf & head', ['Nursery sowing', 'Transplant', 'Establishment', 'Leaf growth', 'Head/curd forming', 'Harvest']],
  ['cut_greens', 'Cut greens', ['Sowing', 'Germination', 'Leaf growth', 'First cut', 'Repeat cuts']],
  ['pods', 'Pods', ['Sowing', 'Germination', 'Plant growth', 'Flowering', 'Pod setting', 'Picking', 'Final harvest']],
  ['short_fruiting_cereal', 'Short fruiting & cereal', ['Planting', 'Establishment', 'Flowering', 'Fruit setting', 'Ripening', 'Harvest']],
  ['perennial_tree', 'Perennial & tree', ['Planting', 'Young growth', 'Flowering', 'Fruit/berry setting', 'Ripening', 'Harvest']],
  ['standard', 'Standard (7 stages)', ['Seeding', 'Germination', 'Vegetative', 'Flowering', 'Fruit setting', 'Ripening', 'Harvest']],
];

const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
  signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });

beforeAll(async () => {
  ready = await requireDatabaseTables(...TABLES);
});

describeIfDatabase('BR-264 crop growth patterns and named stages (PostgreSQL)', () => {
  it('BR-264a: GET /admin/crop-growth-patterns lists the 8 patterns in order with ordered stages; admin 200, farmer/customer 403, no token 401', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const res = await request(app).get('/v1/admin/crop-growth-patterns').set({ Authorization: `Bearer ${token(role)}` });
      expect(res.status).toBe(200);
      expect(listCropGrowthPatternsResponse.safeParse(res.body).success).toBe(true);
      const items = res.body.items as Array<{ key: string; name: string; nameTa: string | null; sortOrder: number; stages: Array<{ name: string; nameTa: string | null; sortOrder: number }> }>;
      expect(items.map((p) => [p.key, p.name, p.stages.map((s) => s.name)])).toEqual(EXPECTED_PATTERNS);
      expect(items.map((p) => p.sortOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      for (const p of items) {
        expect(p.nameTa).toBeNull(); // Tamil pending native review
        expect(p.stages.map((s) => s.sortOrder)).toEqual(p.stages.map((_s, i) => i + 1));
        expect(p.stages.every((s) => s.nameTa === null)).toBe(true);
      }
    }
    for (const t of [token(RoleCode.FARMER, { farmerId: newId() }), token(RoleCode.CUSTOMER, { customerId: newId() })]) {
      expect((await request(app).get('/v1/admin/crop-growth-patterns').set({ Authorization: `Bearer ${t}` })).status).toBe(403);
    }
    expect((await request(app).get('/v1/admin/crop-growth-patterns')).status).toBe(401);
  });

  it('BR-264a: an inactive pattern is not listed, and the repo reads every pattern and stage in two queries', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await tx.query(`UPDATE crop_growth_patterns SET is_active = false WHERE key = 'tuber'`);
      let queries = 0;
      const counting: Executor = { query: ((...args: Parameters<Executor['query']>) => { queries += 1; return tx.query(...args); }) as Executor['query'] };
      const items = await cropsRepo.listGrowthPatterns(counting);
      expect(items.map((p) => p.key)).not.toContain('tuber');
      expect(items).toHaveLength(7);
      expect(queries).toBe(2);
    });
  });

  it('BR-264b: create with custom stages writes derived codes, sequence 1..n, cumulative offsets, nameTa; 0-day dropped', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(
        adminScope(),
        await body(tx, {
          growthPatternKey: 'cut_greens',
          growthStages: [
            { name: 'Sowing', nameTa: 'விதைப்பு', days: 3 },
            { name: 'Germination', days: 0 },
            { name: 'Leaf growth', days: 20 },
            { name: 'First cut', days: 10 },
            { name: 'Repeat cuts', days: 30 },
          ],
        }),
      );
      expect((await ownTemplates(tx, created.id)).map(({ id: _id, ...r }) => r)).toEqual([
        { stage_code: 'STAGE_SOWING', stage_name: 'Sowing', stage_name_ta: 'விதைப்பு', sequence_order: 1, expected_days_after_planting: 3 },
        { stage_code: 'STAGE_LEAF_GROWTH', stage_name: 'Leaf growth', stage_name_ta: null, sequence_order: 2, expected_days_after_planting: 23 },
        { stage_code: 'STAGE_FIRST_CUT', stage_name: 'First cut', stage_name_ta: null, sequence_order: 3, expected_days_after_planting: 33 },
        { stage_code: 'STAGE_REPEAT_CUTS', stage_name: 'Repeat cuts', stage_name_ta: null, sequence_order: 4, expected_days_after_planting: 63 },
      ]);
      expect(created.growthStages).toEqual([
        { stageCode: null, name: 'Sowing', nameTa: 'விதைப்பு', days: 3 },
        { stageCode: null, name: 'Leaf growth', nameTa: null, days: 20 },
        { stageCode: null, name: 'First cut', nameTa: null, days: 10 },
        { stageCode: null, name: 'Repeat cuts', nameTa: null, days: 30 },
      ]);
      expect(adminCropMasterResponse.safeParse(created).success).toBe(true);
      // A standard name keeps the legacy code.
      const std = await adminService(tx).create(adminScope(), await body(tx, { growthStages: [{ name: 'Seeding', days: 2 }, { name: 'Fruit setting', days: 5 }] }));
      expect(std.growthStages).toEqual([
        { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 2 },
        { stageCode: 'fruit_setting', name: 'Fruit setting', nameTa: null, days: 5 },
      ]);
      expect((await ownTemplates(tx, std.id)).map((r) => r.stage_code)).toEqual(['STAGE_SEEDING', 'STAGE_FRUIT_SETTING']);
      // A perennial first harvest can take years: 3650 days per stage is accepted.
      const tree = await adminService(tx).create(adminScope(), await body(tx, { growthStages: [{ name: 'Planting', days: 3650 }, { name: 'Harvest', days: 3650 }] }));
      expect((await ownTemplates(tx, tree.id)).map((r) => r.expected_days_after_planting)).toEqual([3650, 7300]);
    });
  });

  it('BR-264c: the legacy shape still works; re-saving it with the custom shape from its own response keeps template row ids and farm template_id', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(
        adminScope(),
        await body(tx, { growthStages: [{ stageCode: 'seeding', days: 5 }, { stageCode: 'fruit_setting', days: 10 }, { stageCode: 'harvest', days: 7 }] }),
      );
      expect(created.growthStages).toEqual([
        { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 5 },
        { stageCode: 'fruit_setting', name: 'Fruit-setting', nameTa: null, days: 10 },
        { stageCode: 'harvest', name: 'Harvest', nameTa: null, days: 7 },
      ]);
      const before = await ownTemplates(tx, created.id);
      expect(before.map((r) => [r.stage_code, r.stage_name, r.stage_name_ta])).toEqual([
        ['STAGE_SEEDING', 'Seeding', null],
        ['STAGE_FRUIT_SETTING', 'Fruit-setting', null],
        ['STAGE_HARVEST', 'Harvest', null],
      ]);

      const fx = await insertFarmerWithPlot(tx);
      const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, created.id, 'PLANNED');
      await milestonesService(tx).initializeMilestones(farmerScope(fx), farmCropId);
      const milestonesBefore = await milestoneSnapshot(tx, farmCropId);

      const resaved = await svc.update(adminScope(), created.id, {
        growthStages: created.growthStages.map(({ name, nameTa, days }) => ({ name, nameTa, days })),
      });
      expect(resaved.growthStages).toEqual(created.growthStages);
      expect(await ownTemplates(tx, created.id)).toEqual(before);
      expect(await milestoneSnapshot(tx, farmCropId)).toEqual(milestonesBefore);
      expect(milestonesBefore.every((m) => m.template_id !== null)).toBe(true);
    });
  });

  it('BR-264d: invalid custom stages are 422 over HTTP (create and update) and nothing is written', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const admin = { Authorization: `Bearer ${token(RoleCode.SUPER_ADMIN)}` };
    const slug = `br264-422-${newId().slice(0, 8)}`;
    const base = { slug, name: 'Rejected', categoryId: await categoryId(pool) };
    const cases: unknown[] = [
      [{ name: 'Harvest', days: 1 }, { name: 'HARVEST', days: 2 }],
      [{ name: 'Fruit setting', days: 1 }, { name: 'Fruit-setting', days: 1 }],
      Array.from({ length: 21 }, (_v, i) => ({ name: `S${i}`, days: 1 })),
      [{ name: '  ', days: 1 }],
      [{ name: 'n'.repeat(81), days: 1 }],
      [{ name: 'Sowing', nameTa: 'த'.repeat(81), days: 1 }],
      [{ name: 'Sowing', days: 3651 }],
      [{ name: 'Sowing', days: -1 }],
      [{ name: 'Sowing', days: 0.5 }],
      [{ stageCode: 'seeding', days: 1 }, { name: 'Harvest', days: 1 }],
      [{ name: 'Sowing', days: 1, extra: true }],
    ];
    for (const growthStages of cases) {
      const res = await request(app).post('/v1/admin/crop-master').set(admin).send({ ...base, growthStages });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.errors).every((k: string) => k.startsWith('body.growthStages'))).toBe(true);
      expect((await request(app).patch(`/v1/admin/crop-master/${newId()}`).set(admin).send({ growthStages })).status).toBe(422);
    }
    expect((await pool.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [slug])).rowCount).toBe(0);
  });

  it('BR-264e: a farmer crop planted from a custom template gets its names, nameTa and order; first/last move the crop by sort order', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const created = await adminService(tx).create(
        adminScope(),
        await body(tx, {
          growthStages: [
            { name: 'Nursery sowing', nameTa: 'நாற்றங்கால்', days: 10 },
            { name: 'Transplant', days: 5 },
            { name: 'Repeat cuts', days: 20 },
          ],
        }),
      );
      const fx = await insertFarmerWithPlot(tx);
      const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, created.id, 'PLANNED');
      await tx.query(`UPDATE farm_crops SET planted_on = '2026-10-01' WHERE id = $1`, [farmCropId]);
      const svc = milestonesService(tx);
      const scope = farmerScope(fx);

      const list = await svc.listMilestones(scope, farmCropId);
      expect(cropMilestonesListResponse.safeParse(list).success).toBe(true);
      expect(list.items.map((m) => [m.stageCode, m.stageName, m.stageNameTa, m.sequenceOrder, m.targetDate])).toEqual([
        ['STAGE_NURSERY_SOWING', 'Nursery sowing', 'நாற்றங்கால்', 1, '2026-10-11'],
        ['STAGE_TRANSPLANT', 'Transplant', null, 2, '2026-10-16'],
        ['STAGE_REPEAT_CUTS', 'Repeat cuts', null, 3, '2026-11-05'],
      ]);
      const [first, middle, last] = list.items;

      // middle moves nothing; first starts the crop; last finishes it.
      expect((await svc.updateMilestone(scope, farmCropId, middle!.id, { status: 'COMPLETED', completedOn: '2026-10-20' })).cropStatus).toBe('PLANNED');
      const started = await svc.updateMilestone(scope, farmCropId, first!.id, { status: 'COMPLETED', completedOn: '2026-10-12' });
      expect(cropMilestoneUpdateResponse.safeParse(started).success).toBe(true);
      expect(started.stageNameTa).toBe('நாற்றங்கால்');
      expect(started.cropStatus).toBe('GROWING');
      const finished = await svc.updateMilestone(scope, farmCropId, last!.id, { status: 'COMPLETED', completedOn: '2026-11-06' });
      expect(finished.cropStatus).toBe('HARVESTED');
      const crop = async () => (await tx.query(`SELECT status, planted_on::text, actual_harvest_on::text FROM farm_crops WHERE id = $1`, [farmCropId])).rows[0];
      expect(await crop()).toEqual({ status: 'HARVESTED', planted_on: '2026-10-01', actual_harvest_on: '2026-11-06' });

      // Undo: last back to PENDING re-opens; first back to PENDING with another completed moves nothing.
      expect((await svc.updateMilestone(scope, farmCropId, last!.id, { status: 'PENDING', completedOn: null })).cropStatus).toBe('GROWING');
      expect(await crop()).toEqual({ status: 'GROWING', planted_on: '2026-10-01', actual_harvest_on: null });
      expect((await svc.updateMilestone(scope, farmCropId, first!.id, { status: 'PENDING', completedOn: null })).cropStatus).toBe('GROWING');
      // ... and once nothing else is completed, reverting the first returns the crop to PLANNED.
      await svc.updateMilestone(scope, farmCropId, first!.id, { status: 'COMPLETED', completedOn: '2026-10-12' });
      await svc.updateMilestone(scope, farmCropId, middle!.id, { status: 'PENDING', completedOn: null });
      expect((await svc.updateMilestone(scope, farmCropId, first!.id, { status: 'PENDING', completedOn: null })).cropStatus).toBe('PLANNED');
    });
  });

  it('BR-264f: migration 0228 adds only NULL columns; existing template and milestone rows are untouched (no backfill)', async (ctx) => {
    if (!ready) ctx.skip();
    const cols = await pool.query<{ table_name: string; column_name: string; is_nullable: string; column_default: string | null }>(
      `SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns
        WHERE (table_name, column_name) IN (('crop_milestone_templates', 'stage_name_ta'), ('farm_crop_milestones', 'stage_name_ta'), ('crop_master', 'growth_pattern_key'))
        ORDER BY table_name, column_name`,
    );
    expect(cols.rows).toEqual([
      { table_name: 'crop_master', column_name: 'growth_pattern_key', is_nullable: 'YES', column_default: null },
      { table_name: 'crop_milestone_templates', column_name: 'stage_name_ta', is_nullable: 'YES', column_default: null },
      { table_name: 'farm_crop_milestones', column_name: 'stage_name_ta', is_nullable: 'YES', column_default: null },
    ]);
    // The universal templates are exactly 0036's.
    const universal = await pool.query(
      `SELECT stage_code, stage_name, stage_name_ta, sequence_order, expected_days_after_planting
         FROM crop_milestone_templates WHERE crop_master_id IS NULL ORDER BY sequence_order`,
    );
    expect(universal.rows).toEqual([
      { stage_code: 'STAGE_SOWING', stage_name: 'Sowing & Germination', stage_name_ta: null, sequence_order: 1, expected_days_after_planting: 7 },
      { stage_code: 'STAGE_VEGETATIVE', stage_name: 'Vegetative Growth', stage_name_ta: null, sequence_order: 2, expected_days_after_planting: 30 },
      { stage_code: 'STAGE_FLOWERING', stage_name: 'Flowering & Budding', stage_name_ta: null, sequence_order: 3, expected_days_after_planting: 50 },
      { stage_code: 'STAGE_FRUITING', stage_name: 'Fruit & Pod Development', stage_name_ta: null, sequence_order: 4, expected_days_after_planting: 75 },
      { stage_code: 'STAGE_MATURITY', stage_name: 'Maturity & Ripening', stage_name_ta: null, sequence_order: 5, expected_days_after_planting: 90 },
      { stage_code: 'STAGE_HARVEST', stage_name: 'Harvest Ready', stage_name_ta: null, sequence_order: 6, expected_days_after_planting: 105 },
    ]);
    // The Up section writes no existing row: no UPDATE or DELETE, only DDL and the new tables' seed.
    const sql = readFileSync(join(REPO_ROOT, 'db', 'migrations', '0228_crop_growth_patterns.sql'), 'utf8');
    const up = sql.split('-- +migrate Down')[0]!.split('-- +migrate Up')[1]!;
    const statements = up.replace(/--.*$/gm, '');
    // (statement-leading keywords only: `ON DELETE CASCADE` / `SET NULL` are FK clauses, not writes)
    expect(statements).not.toMatch(/(^|;)\s*(UPDATE|DELETE|TRUNCATE)\s/im);
    expect([...statements.matchAll(/INSERT\s+INTO\s+(\w+)/gi)].map((m) => m[1])).toEqual(['crop_growth_patterns', 'crop_growth_pattern_stages']);
  });

  it('BR-264g: growthPatternKey is stored and returned; unknown/inactive is 422 naming body.growthPatternKey with nothing written; null clears; farmer list lacks it', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { growthPatternKey: 'pods' }));
      expect(created.growthPatternKey).toBe('pods');
      expect((await tx.query(`SELECT growth_pattern_key FROM crop_master WHERE id = $1`, [created.id])).rows[0].growth_pattern_key).toBe('pods');
      expect((await svc.list(adminScope())).items.find((i) => i.id === created.id)?.growthPatternKey).toBe('pods');

      await tx.query(`UPDATE crop_growth_patterns SET is_active = false WHERE key = 'tuber'`);
      const audits = async () => (await tx.query(`SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'crop_taxonomy.crop_master.%'`)).rows[0].n as number;
      const auditsBefore = await audits();
      for (const key of ['no_such_pattern', 'tuber']) {
        const b = await body(tx, { growthPatternKey: key, growthStages: [{ name: 'Sowing', days: 2 }] });
        const err = (await svc.create(adminScope(), b).then(() => null, (e: unknown) => e)) as { status: number; errors?: Record<string, string[]> };
        expect(err.status).toBe(422);
        expect(err.errors).toHaveProperty(['body.growthPatternKey']);
        expect((await tx.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [b.slug])).rowCount).toBe(0);
        const upd = (await svc.update(adminScope(), created.id, { name: 'Changed', growthPatternKey: key }).then(() => null, (e: unknown) => e)) as {
          status: number;
          errors?: Record<string, string[]>;
        };
        expect(upd.status).toBe(422);
        expect(upd.errors).toHaveProperty(['body.growthPatternKey']);
      }
      expect(await audits()).toBe(auditsBefore);
      const row = (await tx.query(`SELECT name, growth_pattern_key FROM crop_master WHERE id = $1`, [created.id])).rows[0];
      expect(row).toEqual({ name: created.name, growth_pattern_key: 'pods' });

      const cleared = await svc.update(adminScope(), created.id, { growthPatternKey: null });
      expect(cleared.growthPatternKey).toBeNull();

      const farmer = createCropsService({ repo: cropsRepo, db: tx, runTx: savepointRunner(tx) });
      await svc.update(adminScope(), created.id, { growthPatternKey: 'pods' });
      const { items } = await farmer.listCropMaster(
        aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.crops.view_own', farmerId: IDS.farmer, userId: IDS.userFarmer }),
      );
      const mine = items.find((i) => i.id === created.id)!;
      expect(mine).not.toHaveProperty('growthPatternKey');
      expect(mine).not.toHaveProperty('growthStages');
    });
  });

  it('BR-264h: the audit row carries the named stages and growthPatternKey; a failure leaves no crop, template or audit row', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(adminScope(), await body(tx, { growthPatternKey: 'leaf_head', growthStages: [{ name: 'Nursery sowing', nameTa: 'நாற்று', days: 9 }] }));
      const audit = (
        await tx.query(`SELECT after FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.create'`, [created.id])
      ).rows[0];
      const after = (audit.after ?? {}) as Record<string, unknown>;
      expect(after['growthPatternKey']).toBe('leaf_head');
      expect(after['growthStages']).toEqual([{ stageCode: null, name: 'Nursery sowing', nameTa: 'நாற்று', days: 9 }]);

      const updated = await svc.update(adminScope(), created.id, { growthPatternKey: 'tuber', growthStages: [{ name: 'Planting', days: 4 }] });
      const upd = (
        await tx.query(`SELECT before, after, changed_fields FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.update'`, [created.id])
      ).rows[0];
      expect(upd.before.growthPatternKey).toBe('leaf_head');
      expect(upd.after.growthPatternKey).toBe('tuber');
      expect(upd.after.growthStages).toEqual(updated.growthStages);
      expect(upd.changed_fields).toEqual(expect.arrayContaining(['growthPatternKey', 'growthStages']));

      const failing: CropsRepo = {
        ...cropsRepo,
        replaceOwnMilestoneTemplate: async (db, id, stages) => {
          await cropsRepo.replaceOwnMilestoneTemplate(db, id, stages);
          throw new Error('boom after the template write');
        },
      };
      const b = await body(tx, { growthPatternKey: 'pods', growthStages: [{ name: 'Sowing', days: 2 }] });
      const auditsBefore = (await tx.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n;
      await expect(adminService(tx, failing).create(adminScope(), b)).rejects.toThrow('boom');
      expect((await tx.query(`SELECT 1 FROM crop_master WHERE slug = $1`, [b.slug])).rowCount).toBe(0);
      expect((await tx.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n).toBe(auditsBefore);
      await expect(adminService(tx, failing).update(adminScope(), created.id, { growthPatternKey: 'pods', growthStages: [{ name: 'Sowing', days: 2 }] })).rejects.toThrow('boom');
      expect((await ownTemplates(tx, created.id)).map((r) => r.stage_name)).toEqual(['Planting']);
      expect((await tx.query(`SELECT growth_pattern_key FROM crop_master WHERE id = $1`, [created.id])).rows[0].growth_pattern_key).toBe('tuber');
      expect((await tx.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n).toBe(auditsBefore);
    });
  });

  it('BR-264i: renaming and reordering a template leaves farm milestones unchanged; a renamed stage only loses template_id', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const svc = adminService(tx);
      const created = await svc.create(
        adminScope(),
        await body(tx, { growthStages: [{ name: 'Sowing', days: 3 }, { name: 'Leaf growth', days: 10 }, { name: 'Harvest', days: 5 }] }),
      );
      const fx = await insertFarmerWithPlot(tx);
      const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, created.id, 'PLANNED');
      const scope = farmerScope(fx);
      const ms = milestonesService(tx);
      const items = (await ms.initializeMilestones(scope, farmCropId)).milestones.items;
      await ms.updateMilestone(scope, farmCropId, items[0]!.id, { status: 'COMPLETED', completedOn: '2026-10-01' });
      const before = await milestoneSnapshot(tx, farmCropId);
      const templatesBefore = await ownTemplates(tx, created.id);

      // Reorder only: same codes, so the same template rows (new sequence) and identical milestones.
      await svc.update(adminScope(), created.id, { growthStages: [{ name: 'Leaf growth', days: 10 }, { name: 'Sowing', days: 3 }, { name: 'Harvest', days: 5 }] });
      const reordered = await ownTemplates(tx, created.id);
      expect(reordered.map((r) => [r.stage_code, r.sequence_order])).toEqual([
        ['STAGE_LEAF_GROWTH', 1],
        ['STAGE_SOWING', 2],
        ['STAGE_HARVEST', 3],
      ]);
      expect(new Set(reordered.map((r) => r.id))).toEqual(new Set(templatesBefore.map((r) => r.id)));
      expect(await milestoneSnapshot(tx, farmCropId)).toEqual(before);

      // Rename 'Leaf growth' -> 'Vine growth': a new code, so its old template row goes.
      await svc.update(adminScope(), created.id, { growthStages: [{ name: 'Sowing', days: 3 }, { name: 'Vine growth', days: 10 }, { name: 'Harvest', days: 5 }] });
      const after = await milestoneSnapshot(tx, farmCropId);
      expect(after).toHaveLength(3);
      for (const [i, row] of after.entries()) {
        const old = before[i]!;
        if (old.stage_code === 'STAGE_LEAF_GROWTH') {
          expect(row.template_id).toBeNull();
          // (updated_at is stamped by the generic touch trigger when the FK nulls template_id, as in BR-257e)
          expect({ ...row, template_id: null, updated_at: null }).toEqual({ ...old, template_id: null, updated_at: null });
          expect(row.stage_name).toBe('Leaf growth'); // the farmer keeps its own copied name
        } else {
          expect(row).toEqual(old);
        }
      }
    });
  });
});
