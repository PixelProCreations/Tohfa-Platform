/**
 * The crop-detail seed against PostgreSQL. Needs a migrated + seeded `*_test` database (migrations
 * through 0230 and db/seed/001_reference.sql's 30 crops).
 *
 * Every test runs inside ONE transaction that is ROLLED BACK; the seed's own transaction is a
 * savepoint of it. So nothing here is committed, and the test can run against the shared test DB.
 *
 * WHY "no-op" is proved with ctid and not only updated_at: inside one transaction now() does not
 * move, so a second UPDATE would stamp the same updated_at. Any UPDATE writes a new row version,
 * so an unchanged ctid proves the row was not written at all.
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import { cropMilestonesRepo } from '../../modules/crop-milestones/crop-milestones.repo.js';
import { createCropMilestonesService } from '../../modules/crop-milestones/crop-milestones.service.js';
import { cropsRepo } from '../../modules/crops/crops.repo.js';
import type { TransactionRunner } from '../../modules/crops/crops.service.js';
import { deriveStageCode } from '../../modules/crops/growthStageKey.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { insertFarmerWithPlot, plantFarmCrop, requireDatabaseTables, requireTestDatabaseName, type FarmerFixture } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase } from '../../test/factories.js';
import { BOTANICAL_NAME_CORRECTIONS, CROP_DETAILS } from './cropDetails.data.js';
import { runCropDetailsSeed } from './cropDetailsSeed.js';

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

function savepointRunner(tx: Executor): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `crop_details_${depth++}`;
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

const seed = (tx: Executor) => runCropDetailsSeed({ runTx: savepointRunner(tx), log: () => undefined });
const SLUGS = CROP_DETAILS.map((c) => c.slug);

interface SeededRow {
  id: string;
  slug: string;
  name_ta: string | null;
  family: string | null;
  classification: string | null;
  variety: string | null;
  suitable_zones: string[] | null;
  suitable_soils: string[] | null;
  duration_days: string | null;
  description: string | null;
  storage_temp: string | null;
  supported_grades: string[];
  growth_pattern_key: string | null;
  botanical_name: string | null;
  updated_at: Date | null;
  ctid: string;
}

const cropRows = async (tx: Executor) =>
  (
    await tx.query<SeededRow>(
      `SELECT id, slug, name_ta, family, classification, variety, suitable_zones, suitable_soils, duration_days,
              description, storage_temp, supported_grades::text[] AS supported_grades, growth_pattern_key,
              botanical_name, updated_at, ctid::text AS ctid
         FROM crop_master WHERE slug = ANY($1::text[]) AND deleted_at IS NULL ORDER BY slug`,
      [SLUGS],
    )
  ).rows;

const templateRows = async (tx: Executor) =>
  (
    await tx.query<{ id: string; slug: string; stage_code: string; stage_name: string; sequence_order: number; expected_days_after_planting: number; ctid: string }>(
      `SELECT t.id, cm.slug, t.stage_code, t.stage_name, t.sequence_order, t.expected_days_after_planting, t.ctid::text AS ctid
         FROM crop_milestone_templates t JOIN crop_master cm ON cm.id = t.crop_master_id
        WHERE cm.slug = ANY($1::text[]) ORDER BY cm.slug, t.sequence_order`,
      [SLUGS],
    )
  ).rows;

/** md5 of every farmer milestone and farmer crop row, whole-row text: any change shows. */
const farmerChecksum = async (tx: Executor) =>
  (
    await tx.query<{ milestones: string | null; crops: string | null; n_m: number; n_c: number }>(
      `SELECT (SELECT md5(string_agg(m::text, '|' ORDER BY m.id)) FROM farm_crop_milestones m) AS milestones,
              (SELECT md5(string_agg(c::text, '|' ORDER BY c.id)) FROM farm_crops c) AS crops,
              (SELECT count(*)::int FROM farm_crop_milestones) AS n_m,
              (SELECT count(*)::int FROM farm_crops) AS n_c`,
    )
  ).rows[0]!;

const auditCount = async (tx: Executor) =>
  (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action_code = 'crop_taxonomy.crop_master.seed_details'`)).rows[0]!.n;

describeIfDatabase('crop-detail seed (rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables('crop_master', 'crop_milestone_templates', 'crop_growth_patterns', 'crop_growth_pattern_stages', 'farm_crop_milestones', 'audit_log');
  });

  it('BR-264 / BR-265: fills every crop-detail field of all 30 crops, with valid grades, pattern and stage templates', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const report = await seed(tx);
      expect(report.missingSlugs).toEqual([]);

      const rows = await cropRows(tx);
      expect(rows).toHaveLength(30);
      const patterns = new Map((await cropsRepo.listGrowthPatterns(tx)).map((p) => [p.key, p]));
      const templates = await templateRows(tx);

      for (const row of rows) {
        const spec = CROP_DETAILS.find((c) => c.slug === row.slug)!;
        for (const text of [row.name_ta, row.family, row.classification, row.variety, row.duration_days, row.description, row.storage_temp]) {
          expect(text !== null && text.trim().length > 0, `${row.slug}: ${JSON.stringify(row)}`).toBe(true);
        }
        expect(row.suitable_zones?.length ?? 0, row.slug).toBeGreaterThan(0);
        expect(row.suitable_soils?.length ?? 0, row.slug).toBeGreaterThan(0);
        expect(row.supported_grades.length, row.slug).toBeGreaterThan(0);
        for (const g of row.supported_grades) expect(['GRADE_1', 'GRADE_2', 'GRADE_3']).toContain(g);
        expect(row.duration_days, row.slug).toMatch(/^\d+ days$/);

        // The template is the pattern's stages, in order, with the seeded days.
        const pattern = patterns.get(row.growth_pattern_key ?? '');
        expect(pattern, `${row.slug} pattern ${row.growth_pattern_key}`).toBeDefined();
        const own = templates.filter((t) => t.slug === row.slug);
        expect(own.map((t) => t.stage_name), row.slug).toEqual(pattern!.stages.map((s) => s.name));
        expect(own.map((t) => t.stage_code), row.slug).toEqual(pattern!.stages.map((s) => deriveStageCode(s.name)));
        // BR-254 / BR-264f: first and last are decided by sequence_order, so it must be exactly 1..n.
        expect(own.map((t) => t.sequence_order), row.slug).toEqual(own.map((_, i) => i + 1));
        let running = 0;
        expect(own.map((t) => t.expected_days_after_planting), row.slug).toEqual(spec.stageDays.map((d) => (running += d)));
        expect(own[own.length - 1]!.expected_days_after_planting, row.slug).toBe(spec.expectedHarvestDays);
        expect(row.duration_days).toBe(`${spec.expectedHarvestDays} days`);
      }

      for (const [slug, name] of Object.entries(BOTANICAL_NAME_CORRECTIONS)) {
        expect(rows.find((r) => r.slug === slug)!.botanical_name).toBe(name);
      }
      // Every other botanical name is the reference seed's, untouched.
      expect(rows.find((r) => r.slug === 'banana')!.botanical_name).toBe('Musa acuminata');
      expect(rows.find((r) => r.slug === 'carrot')!.botanical_name).toBe('Daucus carota');
    });
  });

  it('a second run is a no-op: no crop or template row is rewritten, no audit row is added', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await seed(tx);
      const crops1 = await cropRows(tx);
      const templates1 = await templateRows(tx);
      const audit1 = await auditCount(tx);
      const counts1 = (await tx.query(`SELECT (SELECT count(*) FROM crop_master)::int AS c, (SELECT count(*) FROM crop_milestone_templates)::int AS t`)).rows[0];

      const second = await seed(tx);
      expect(second.changedSlugs).toEqual([]);
      expect(await cropRows(tx)).toEqual(crops1); // includes ctid and updated_at
      expect(await templateRows(tx)).toEqual(templates1); // includes ids and ctid
      expect(await auditCount(tx)).toBe(audit1);
      expect((await tx.query(`SELECT (SELECT count(*) FROM crop_master)::int AS c, (SELECT count(*) FROM crop_milestone_templates)::int AS t`)).rows[0]).toEqual(counts1);
    });
  });

  it('never overwrites a value already set: neither one set before the first run nor an admin edit after it', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await tx.query(`UPDATE crop_master SET family = 'Admin family', suitable_soils = ARRAY['Black Clay'] WHERE slug = 'carrot'`);
      await seed(tx);
      const carrot = async () => (await cropRows(tx)).find((r) => r.slug === 'carrot')!;
      expect((await carrot()).family).toBe('Admin family');
      expect((await carrot()).suitable_soils).toEqual(['Black Clay']);
      expect((await carrot()).classification).toBe('Root Crop'); // the empty ones were still filled

      const { id } = await carrot();
      await cropsRepo.updateCropMaster(tx, id, { description: 'Edited by an admin', supportedGrades: ['GRADE_2'] });
      await seed(tx);
      expect((await carrot()).description).toBe('Edited by an admin');
      expect((await carrot()).supported_grades).toEqual(['GRADE_2']);
    });
  });

  it('a crop that already has its own template keeps it exactly and is reported as skipped', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { id } = (await cropRows(tx)).find((r) => r.slug === 'garlic')!;
      await cropsRepo.replaceOwnMilestoneTemplate(tx, id, [
        { stageCode: 'STAGE_PLANTING_CLOVES', stageName: 'Planting cloves', sequenceOrder: 1, expectedDaysAfterPlanting: 5 },
        { stageCode: 'STAGE_LIFTING', stageName: 'Lifting', sequenceOrder: 2, expectedDaysAfterPlanting: 130 },
      ]);
      const before = (await templateRows(tx)).filter((t) => t.slug === 'garlic');

      const report = await seed(tx);
      expect(report.stagesSkipped).toContainEqual({ slug: 'garlic', reason: 'crop already has its own milestone template (2 rows)' });
      expect((await templateRows(tx)).filter((t) => t.slug === 'garlic')).toEqual(before);
      // Its crop_master fields are still filled.
      expect((await cropRows(tx)).find((r) => r.slug === 'garlic')!.family).toBe('Amaryllidaceae');
    });
  });

  it('writes one SYSTEM audit row per changed crop, in the same transaction, carrying the stages', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const before = await auditCount(tx);
      const report = await seed(tx);
      expect(await auditCount(tx)).toBe(before + report.changedSlugs.length);
      const carrotId = (await cropRows(tx)).find((r) => r.slug === 'carrot')!.id;
      const row = (
        await tx.query<{ actor_id: string | null; actor_type: string; entity_type: string; after: { growthStages: unknown[] }; changed_fields: string[] }>(
          `SELECT actor_id, actor_type, entity_type, after, changed_fields FROM audit_log
            WHERE action_code = 'crop_taxonomy.crop_master.seed_details' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [carrotId],
        )
      ).rows[0];
      expect(row).toMatchObject({ actor_id: null, actor_type: 'SYSTEM', entity_type: 'crop_master' });
      expect(row!.after.growthStages).toHaveLength(6);
      expect(row!.changed_fields).toEqual(expect.arrayContaining(['family', 'supportedGrades', 'growthPatternKey', 'growthStages']));
    });
  });

  it('BR-254: existing farmer milestones and crop statuses are byte-identical; a crop planted from a seeded template starts and finishes by sequence order', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      // A farmer crop of carrot whose milestones were initialised from the universal template BEFORE the seed.
      const carrotId = (await cropRows(tx)).find((r) => r.slug === 'carrot')!.id;
      const fx = await insertFarmerWithPlot(tx);
      const scope: ResolvedScope = aScope({
        level: ScopeLevel.OWN,
        roleCode: RoleCode.FARMER,
        permission: 'farmer.crop_milestone.manage_own',
        farmerId: fx.farmerId,
        userId: fx.userId,
      });
      const svc = createCropMilestonesService({ repo: cropMilestonesRepo, cropsRepo, db: tx, runTx: savepointRunner(tx) });
      const existing = await plantFarmCrop(tx, fx.farmerId, carrotId, 'PLANNED');
      expect(await cropsRepo.listOwnMilestoneTemplates(tx, [carrotId])).toEqual([]);
      const initialised = await svc.listMilestones(scope, existing.farmCropId); // from the universal template
      expect(initialised.items.length).toBeGreaterThan(0);

      const checksumBefore = await farmerChecksum(tx);
      await seed(tx);
      expect(await farmerChecksum(tx)).toEqual(checksumBefore);

      // A new carrot crop planted after the seed follows the seeded template, first/last by order.
      await plantAndRun(tx, svc, scope, fx, carrotId);
    });
  });
});

async function plantAndRun(
  tx: Executor,
  svc: ReturnType<typeof createCropMilestonesService>,
  scope: ResolvedScope,
  fx: FarmerFixture,
  cropId: string,
): Promise<void> {
  const { farmCropId } = await plantFarmCrop(tx, fx.farmerId, cropId, 'PLANNED');
  await tx.query(`UPDATE farm_crops SET planted_on = '2026-08-01' WHERE id = $1`, [farmCropId]);
  const list = await svc.listMilestones(scope, farmCropId);
  const template = await cropsRepo.listOwnMilestoneTemplates(tx, [cropId]);
  expect(list.items.map((m) => m.stageName)).toEqual(template.map((t) => t.stageName));
  const first = list.items[0]!;
  const middle = list.items[1]!;
  const last = list.items[list.items.length - 1]!;
  expect((await svc.updateMilestone(scope, farmCropId, middle.id, { status: 'COMPLETED', completedOn: '2026-08-10' })).cropStatus).toBe('PLANNED');
  expect((await svc.updateMilestone(scope, farmCropId, first.id, { status: 'COMPLETED', completedOn: '2026-08-02' })).cropStatus).toBe('GROWING');
  expect((await svc.updateMilestone(scope, farmCropId, last.id, { status: 'COMPLETED', completedOn: '2026-11-20' })).cropStatus).toBe('HARVESTED');
}
