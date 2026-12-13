/**
 * BR-254 against PostgreSQL: completing a crop's first / last growth milestone moves the crop's
 * status, through the real crop-milestones and crops repos, BR-46's partial unique index
 * (`uq_farm_crops_one_growing_per_plot`) and the audit_log table.
 *
 * Every test but the race runs inside one transaction that is ROLLED BACK. The service's own
 * transaction is a SAVEPOINT inside it, so a refused update rolls back exactly as a real
 * `withTransaction` would and the test can then look at what was left behind.
 *
 * The race (BR-254g) needs two connections that see the same rows, so its fixtures are COMMITTED
 * and removed again in a `finally`. Needs a migrated + seeded `*_test` database.
 */
import type pg from 'pg';
import { expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  insertFarmerWithPlot,
  requireDatabaseTables,
  requireTestDatabaseName,
  type FarmerFixture,
} from '../../test/dbFixtures.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { cropsRepo } from '../crops/crops.repo.js';
import { cropMilestonesRepo } from './crop-milestones.repo.js';
import { cropMilestoneUpdateResponse, cropMilestonesListResponse } from './crop-milestones.schema.js';
import { createCropMilestonesService, type CropMilestonesService } from './crop-milestones.service.js';

const TABLES = ['farm_crops', 'farm_crop_milestones', 'crop_milestone_templates', 'audit_log', 'plots'] as const;

function todayIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );
}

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

/** The service with its transaction as a savepoint of the test's own (rolled-back) transaction. */
function serviceIn(tx: Executor): CropMilestonesService {
  let depth = 0;
  return createCropMilestonesService({
    repo: cropMilestonesRepo,
    cropsRepo,
    db: tx,
    runTx: async (fn) => {
      const name = `br254_${depth++}`;
      await tx.query(`SAVEPOINT ${name}`);
      try {
        const result = await fn(tx);
        await tx.query(`RELEASE SAVEPOINT ${name}`);
        return result;
      } catch (error) {
        await tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
        throw error;
      }
    },
  });
}

function scopeOf(fx: FarmerFixture): ResolvedScope {
  return {
    level: ScopeLevel.OWN,
    permission: 'farmer.crop_milestone.manage_own',
    roleCode: RoleCode.FARMER,
    warehouseIds: [],
    zoneIds: [],
    farmerId: fx.farmerId,
    userId: fx.userId,
  };
}

interface CropRow {
  status: string;
  planted_on: string | null;
  actual_harvest_on: string | null;
  actual_yield_kg: string | null;
}

async function cropRow(db: Executor, farmCropId: string): Promise<CropRow> {
  const res = await db.query<CropRow>(
    `SELECT status, planted_on::text, actual_harvest_on::text, actual_yield_kg::text FROM farm_crops WHERE id = $1`,
    [farmCropId],
  );
  return res.rows[0]!;
}

async function milestoneRow(db: Executor, id: string): Promise<{ status: string; completed_on: string | null }> {
  const res = await db.query<{ status: string; completed_on: string | null }>(
    `SELECT status, completed_on::text FROM farm_crop_milestones WHERE id = $1`,
    [id],
  );
  return res.rows[0]!;
}

async function cropMasterIds(db: Executor): Promise<[string, string]> {
  const res = await db.query<{ id: string }>(`SELECT id FROM crop_master ORDER BY slug LIMIT 2`);
  if (res.rows.length < 2) throw new Error('BR-254 db test needs two crop_master rows (db/seed/001_reference.sql)');
  return [res.rows[0]!.id, res.rows[1]!.id];
}

async function plant(
  db: Executor,
  plotId: string,
  cropId: string,
  status: string,
  dates: { plantedOn?: string | null; actualHarvestOn?: string | null; actualYieldKg?: number | null } = {},
): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO farm_crops (id, plot_id, crop_id, status, planted_on, actual_harvest_on, actual_yield_kg)
     VALUES ($1, $2, $3, $4, $5::date, $6::date, $7)`,
    [id, plotId, cropId, status, dates.plantedOn ?? null, dates.actualHarvestOn ?? null, dates.actualYieldKg ?? null],
  );
  return id;
}

/** A farmer, a plot, one crop in `status` with its milestones initialised; `completed` indexes are pre-completed. */
async function world(
  tx: Executor,
  status: string,
  dates: Parameters<typeof plant>[4] = {},
  completed: number[] = [],
) {
  const fx = await insertFarmerWithPlot(tx);
  const [cropId, otherCropId] = await cropMasterIds(tx);
  const farmCropId = await plant(tx, fx.plotId, cropId, status, dates);
  const service = serviceIn(tx);
  const scope = scopeOf(fx);
  const { items } = (await service.initializeMilestones(scope, farmCropId)).milestones;
  for (const index of completed) {
    await tx.query(`UPDATE farm_crop_milestones SET status = 'COMPLETED', completed_on = '2026-09-10' WHERE id = $1`, [
      items[index]!.id,
    ]);
  }
  const ids = items.map((m) => m.id);
  return { fx, scope, service, farmCropId, otherCropId, ids, first: ids[0]!, last: ids[ids.length - 1]! };
}

const updateAudits = async (db: Executor, milestoneId: string) =>
  (
    await db.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE action_code = 'crop_milestone.update' AND entity_id = $1 ORDER BY created_at`,
      [milestoneId],
    )
  ).rows;

/** Removes a race test's committed fixtures; audit_log is append-only, so its rows go with triggers off. */
async function removeCommitted(fx: FarmerFixture, farmCropIds: string[]): Promise<void> {
  const cleanup = await pool.connect();
  try {
    await cleanup.query('BEGIN');
    await cleanup.query('SET LOCAL session_replication_role = replica');
    await cleanup.query(
      `DELETE FROM audit_log WHERE actor_id = $1 OR entity_id = ANY($2::uuid[])
          OR entity_id IN (SELECT id FROM farm_crop_milestones WHERE farmer_id = $3)`,
      [fx.userId, farmCropIds, fx.farmerId],
    );
    await cleanup.query(`DELETE FROM farm_crop_milestones WHERE farmer_id = $1`, [fx.farmerId]);
    await cleanup.query(`DELETE FROM farm_crops WHERE plot_id = $1`, [fx.plotId]);
    await cleanup.query(`DELETE FROM plots WHERE id = $1`, [fx.plotId]);
    await cleanup.query(`DELETE FROM farms WHERE farmer_id = $1`, [fx.farmerId]);
    await cleanup.query(`DELETE FROM farmers WHERE id = $1`, [fx.farmerId]);
    await cleanup.query(`DELETE FROM users WHERE id = $1`, [fx.userId]);
    await cleanup.query('COMMIT');
  } finally {
    cleanup.release();
  }
}

/** Resolves once some backend of this database waits on a lock while running a farm_crops UPDATE. */
async function waitForBlockedCropUpdate(): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const waiting = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%UPDATE farm_crops%'`,
    );
    if (waiting.rows[0]!.n > 0) return;
    if (Date.now() > deadline) throw new Error('the milestone update never blocked on the rival transaction');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describeIfDatabase('BR-254: milestones drive the crop status (PostgreSQL)', () => {
  it('BR-254a: completing the first milestone of a PLANNED crop makes it GROWING and fills an empty planted_on with the completion date', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'PLANNED', { plantedOn: null });
      const res = await w.service.updateMilestone(w.scope, w.farmCropId, w.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      expect(res.cropStatus).toBe('GROWING');
      expect(await cropRow(tx, w.farmCropId)).toMatchObject({ status: 'GROWING', planted_on: '2026-09-03' });

      const kept = await world(tx, 'PLANNED', { plantedOn: '2026-08-20' });
      await kept.service.updateMilestone(kept.scope, kept.farmCropId, kept.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      expect(await cropRow(tx, kept.farmCropId)).toMatchObject({ status: 'GROWING', planted_on: '2026-08-20' });
    });
  });

  it('BR-254b: when the plot already grows another crop the update is 409 CROP_PLOT_ALREADY_GROWING and neither the milestone nor the crop changes', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'PLANNED', { plantedOn: null });
      await plant(tx, w.fx.plotId, w.otherCropId, 'GROWING');

      await expect(
        w.service.updateMilestone(w.scope, w.farmCropId, w.first, { status: 'COMPLETED', completedOn: '2026-09-03' }),
      ).rejects.toMatchObject({ code: 'CROP_PLOT_ALREADY_GROWING', status: 409, meta: { plotId: w.fx.plotId } });

      expect(await milestoneRow(tx, w.first)).toEqual({ status: 'PENDING', completed_on: null });
      expect(await cropRow(tx, w.farmCropId)).toMatchObject({ status: 'PLANNED', planted_on: null });
      expect(await updateAudits(tx, w.first)).toEqual([]);
    });
  });

  it('BR-254c: completing the last milestone of a GROWING crop makes it HARVESTED on that date and leaves actual_yield_kg untouched', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'GROWING', { plantedOn: '2026-06-01' }, [0, 1, 2, 3, 4]);
      const res = await w.service.updateMilestone(w.scope, w.farmCropId, w.last, { status: 'COMPLETED', completedOn: '2026-11-20' });
      expect(res.cropStatus).toBe('HARVESTED');
      expect(await cropRow(tx, w.farmCropId)).toEqual({
        status: 'HARVESTED',
        planted_on: '2026-06-01',
        actual_harvest_on: '2026-11-20',
        actual_yield_kg: null,
      });

      const today = await world(tx, 'GROWING', { plantedOn: '2026-06-01', actualYieldKg: 75 });
      await today.service.updateMilestone(today.scope, today.farmCropId, today.last, { status: 'COMPLETED' });
      expect(await cropRow(tx, today.farmCropId)).toMatchObject({ status: 'HARVESTED', actual_harvest_on: todayIst() });
      expect(Number((await cropRow(tx, today.farmCropId)).actual_yield_kg)).toBe(75);
    });
  });

  it('BR-254d: undo — the last milestone back to PENDING re-opens a HARVESTED crop (409 if the plot grows another), the first back to PENDING returns a GROWING crop with nothing else completed to PLANNED', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const harvested = await world(tx, 'HARVESTED', { plantedOn: '2026-06-01', actualHarvestOn: '2026-11-20', actualYieldKg: 90 }, [0, 1, 2, 3, 4, 5]);
      const reopened = await harvested.service.updateMilestone(harvested.scope, harvested.farmCropId, harvested.last, { status: 'PENDING' });
      expect(reopened.cropStatus).toBe('GROWING');
      expect(await cropRow(tx, harvested.farmCropId)).toMatchObject({ status: 'GROWING', actual_harvest_on: null, planted_on: '2026-06-01' });
      expect(Number((await cropRow(tx, harvested.farmCropId)).actual_yield_kg)).toBe(90);

      const blocked = await world(tx, 'HARVESTED', { plantedOn: '2026-06-01', actualHarvestOn: '2026-11-20' }, [0, 1, 2, 3, 4, 5]);
      await plant(tx, blocked.fx.plotId, blocked.otherCropId, 'GROWING');
      await expect(
        blocked.service.updateMilestone(blocked.scope, blocked.farmCropId, blocked.last, { status: 'PENDING' }),
      ).rejects.toMatchObject({ code: 'CROP_PLOT_ALREADY_GROWING', status: 409 });
      expect((await milestoneRow(tx, blocked.last)).status).toBe('COMPLETED');
      expect(await cropRow(tx, blocked.farmCropId)).toMatchObject({ status: 'HARVESTED', actual_harvest_on: '2026-11-20' });

      const started = await world(tx, 'GROWING', { plantedOn: '2026-09-03' }, [0]);
      const back = await started.service.updateMilestone(started.scope, started.farmCropId, started.first, { status: 'PENDING' });
      expect(back.cropStatus).toBe('PLANNED');
      expect(await cropRow(tx, started.farmCropId)).toMatchObject({ status: 'PLANNED', planted_on: '2026-09-03' });

      const further = await world(tx, 'GROWING', { plantedOn: '2026-09-03' }, [0, 1]);
      await further.service.updateMilestone(further.scope, further.farmCropId, further.first, { status: 'PENDING' });
      expect((await cropRow(tx, further.farmCropId)).status).toBe('GROWING');
    });
  });

  it('BR-254e: SKIPPED, a FAILED crop, a middle milestone and a status the crop already has change nothing', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const skipped = await world(tx, 'PLANNED');
      await skipped.service.updateMilestone(skipped.scope, skipped.farmCropId, skipped.first, { status: 'SKIPPED' });
      expect((await cropRow(tx, skipped.farmCropId)).status).toBe('PLANNED');

      const failed = await world(tx, 'FAILED', { plantedOn: '2026-06-01' });
      await failed.service.updateMilestone(failed.scope, failed.farmCropId, failed.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      await failed.service.updateMilestone(failed.scope, failed.farmCropId, failed.last, { status: 'COMPLETED', completedOn: '2026-09-04' });
      expect(await cropRow(tx, failed.farmCropId)).toMatchObject({ status: 'FAILED', actual_harvest_on: null });

      const middle = await world(tx, 'PLANNED');
      await middle.service.updateMilestone(middle.scope, middle.farmCropId, middle.ids[2]!, { status: 'COMPLETED', completedOn: '2026-09-03' });
      expect((await cropRow(tx, middle.farmCropId)).status).toBe('PLANNED');

      const already = await world(tx, 'HARVESTED', { plantedOn: '2026-06-01', actualHarvestOn: '2026-11-20' }, [0, 1, 2, 3, 4]);
      await already.service.updateMilestone(already.scope, already.farmCropId, already.first, { status: 'COMPLETED' });
      await already.service.updateMilestone(already.scope, already.farmCropId, already.last, { status: 'COMPLETED', completedOn: '2026-11-25' });
      expect(await cropRow(tx, already.farmCropId)).toMatchObject({ status: 'HARVESTED', actual_harvest_on: '2026-11-20' });
    });
  });

  it('BR-254f: the milestone audit row (same transaction) records the crop status transition as status codes only', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'PLANNED', { plantedOn: null });
      await w.service.updateMilestone(w.scope, w.farmCropId, w.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      await w.service.updateMilestone(w.scope, w.farmCropId, w.ids[1]!, { status: 'COMPLETED', completedOn: '2026-09-05' });

      const firstAudit = await updateAudits(tx, w.first);
      expect(firstAudit.length).toBe(1);
      expect(firstAudit[0]!.after['cropStatusTransition']).toEqual({ from: 'PLANNED', to: 'GROWING' });

      const secondAudit = await updateAudits(tx, w.ids[1]!);
      expect(secondAudit.length).toBe(1);
      expect(secondAudit[0]!.after).not.toHaveProperty('cropStatusTransition');
    });
  });

  const rejectsCompletedOn = (message: string) => ({
    code: 'VALIDATION_FAILED',
    status: 422,
    errors: { 'body.completedOn': [expect.stringContaining(message)] },
  });

  it('BR-254i: finishing with a completion date before planted_on is 422 on body.completedOn (not a 23514 500) and nothing is written; a stale stored date too', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'GROWING', { plantedOn: '2026-09-01' }, [0, 1, 2, 3, 4]);
      await expect(
        w.service.updateMilestone(w.scope, w.farmCropId, w.last, { status: 'COMPLETED', completedOn: '2026-08-15' }),
      ).rejects.toMatchObject(rejectsCompletedOn("before the crop's planting date"));
      expect(await milestoneRow(tx, w.last)).toEqual({ status: 'PENDING', completed_on: null });
      expect(await cropRow(tx, w.farmCropId)).toMatchObject({ status: 'GROWING', actual_harvest_on: null });
      expect(await updateAudits(tx, w.last)).toEqual([]);

      // A stored completion date from before planted_on changed, re-completed without a new date.
      await tx.query(`UPDATE farm_crop_milestones SET status = 'SKIPPED', completed_on = '2026-08-01' WHERE id = $1`, [w.last]);
      await expect(w.service.updateMilestone(w.scope, w.farmCropId, w.last, { status: 'COMPLETED' })).rejects.toMatchObject(
        rejectsCompletedOn("before the crop's planting date"),
      );
      expect(await milestoneRow(tx, w.last)).toEqual({ status: 'SKIPPED', completed_on: '2026-08-01' });

      // The planting day itself is a valid harvest day.
      await w.service.updateMilestone(w.scope, w.farmCropId, w.last, { status: 'COMPLETED', completedOn: '2026-09-01' });
      expect(await cropRow(tx, w.farmCropId)).toMatchObject({ status: 'HARVESTED', actual_harvest_on: '2026-09-01' });
    });
  });

  it('BR-254j: starting a crop whose new planted_on would fall after its actual_harvest_on is 422 on body.completedOn and nothing is written', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'PLANNED', { plantedOn: null, actualHarvestOn: '2026-09-02' });
      await expect(
        w.service.updateMilestone(w.scope, w.farmCropId, w.first, { status: 'COMPLETED', completedOn: '2026-09-05' }),
      ).rejects.toMatchObject(rejectsCompletedOn('after its harvest date'));
      expect(await milestoneRow(tx, w.first)).toEqual({ status: 'PENDING', completed_on: null });
      expect(await cropRow(tx, w.farmCropId)).toMatchObject({ status: 'PLANNED', planted_on: null, actual_harvest_on: '2026-09-02' });
      expect(await updateAudits(tx, w.first)).toEqual([]);
    });
  });

  it('BR-254h: the list and update responses carry the crop status after the call', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await world(tx, 'PLANNED');
      const listed = await w.service.listMilestones(w.scope, w.farmCropId);
      expect(listed.cropStatus).toBe('PLANNED');
      expect(cropMilestonesListResponse.strict().safeParse(listed).success).toBe(true);

      const updated = await w.service.updateMilestone(w.scope, w.farmCropId, w.first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      expect(updated.cropStatus).toBe('GROWING');
      expect(cropMilestoneUpdateResponse.strict().safeParse(updated).success).toBe(true);
      expect((await w.service.listMilestones(w.scope, w.farmCropId)).cropStatus).toBe('GROWING');
    });
  });

  it('BR-254g: a GROWING crop committed by a concurrent transaction while the milestone update waits on the index is 409, and the milestone is rolled back', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await requireTestDatabaseName(pool);

    // Committed fixtures: both connections must see them.
    const fx = await insertFarmerWithPlot(pool);
    const [cropId, otherCropId] = await cropMasterIds(pool);
    const farmCropId = await plant(pool, fx.plotId, cropId, 'PLANNED');
    const rivalId = await plant(pool, fx.plotId, otherCropId, 'PLANNED');
    const rival = await pool.connect();
    try {
      const service = createCropMilestonesService(); // the real pool and withTransaction
      const scope = scopeOf(fx);
      const { items } = (await service.initializeMilestones(scope, farmCropId)).milestones;
      const first = items[0]!.id;

      // The rival moves the other crop to GROWING without committing yet (the crops PATCH takes no farmer lock).
      await rival.query('BEGIN');
      await rival.query(`UPDATE farm_crops SET status = 'GROWING' WHERE id = $1`, [rivalId]);

      const pending = service.updateMilestone(scope, farmCropId, first, { status: 'COMPLETED', completedOn: '2026-09-03' });
      pending.catch(() => undefined);

      // Wait until the milestone transaction is blocked on the rival's uncommitted index entry.
      await waitForBlockedCropUpdate();
      await rival.query('COMMIT');

      await expect(pending).rejects.toMatchObject({ code: 'CROP_PLOT_ALREADY_GROWING', status: 409 });
      expect(await milestoneRow(pool, first)).toEqual({ status: 'PENDING', completed_on: null });
      expect((await cropRow(pool, farmCropId)).status).toBe('PLANNED');
      expect(await updateAudits(pool, first)).toEqual([]);
    } finally {
      await rival.query('ROLLBACK').catch(() => undefined);
      rival.release();
      await removeCommitted(fx, [farmCropId, rivalId]);
    }
  }, 30_000);

  it('BR-254k: a status changed by a concurrent request while the milestone update waits on the crop row is 409 CONFLICT, never overwritten', async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await requireTestDatabaseName(pool);

    const fx = await insertFarmerWithPlot(pool);
    const [cropId] = await cropMasterIds(pool);
    const farmCropId = await plant(pool, fx.plotId, cropId, 'GROWING', { plantedOn: '2026-06-01' });
    const rival = await pool.connect();
    try {
      const service = createCropMilestonesService();
      const scope = scopeOf(fx);
      const { items } = (await service.initializeMilestones(scope, farmCropId)).milestones;
      const last = items[items.length - 1]!.id;

      // The rival (e.g. the crops PATCH, which takes no farmer lock) marks the crop FAILED, not yet committed.
      await rival.query('BEGIN');
      await rival.query(`UPDATE farm_crops SET status = 'FAILED' WHERE id = $1`, [farmCropId]);

      const pending = service.updateMilestone(scope, farmCropId, last, { status: 'COMPLETED', completedOn: '2026-11-20' });
      pending.catch(() => undefined);
      await waitForBlockedCropUpdate();
      await rival.query('COMMIT');

      await expect(pending).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
      expect(await cropRow(pool, farmCropId)).toMatchObject({ status: 'FAILED', actual_harvest_on: null });
      expect(await milestoneRow(pool, last)).toEqual({ status: 'PENDING', completed_on: null });
      expect(await updateAudits(pool, last)).toEqual([]);
    } finally {
      await rival.query('ROLLBACK').catch(() => undefined);
      rival.release();
      await removeCommitted(fx, [farmCropId]);
    }
  }, 30_000);
});
