/**
 * BR-255 against PostgreSQL: farm diary activities on the admin Produce Calendar.
 *
 * Every test runs inside one transaction that is ROLLED BACK, so no fixture survives. Fixtures are
 * built with the shared helpers (insertFarmerWithPlot, plantFarmCrop, insertCrop) plus private
 * zones and a private diary taxonomy row (the seeded taxonomy has no Tamil names). Dates are far in
 * the future so rows committed by other suites cannot land on them.
 * Needs a migrated + seeded `*_test` database.
 */
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createDiaryTaxonomyAdminService, type TransactionRunner } from '../farm-diary/farm-diary.service.js';
import {
  ensureStandardUsers,
  insertCrop,
  insertFarmerWithPlot,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { adminProduceRepo } from './admin-produce.repo.js';
import { produceCalendarEventItemSchema, type ProduceCalendarEventItem } from './admin-produce.schema.js';
import { createAdminProduceService, type AdminProduceService } from './admin-produce.service.js';

const TABLES = ['diary_entries', 'diary_activity_categories', 'diary_sub_activities', 'farm_crops', 'farm_crop_milestones', 'zones'];
const PERMISSION = 'produce.calendar.view_consolidated';

const DAY = '2031-03-10';
const OTHER_DAY = '2031-03-11';
const MONTH = '2031-03';

const superScope = (): ResolvedScope =>
  aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: PERMISSION, userId: IDS.userSuperAdmin });
const farmerAdminScope = (zoneIds: string[]): ResolvedScope =>
  aScope({ level: ScopeLevel.VIEW, roleCode: RoleCode.FARMER_ADMIN, permission: PERMISSION, zoneIds, userId: IDS.userFarmerAdmin });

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

interface World {
  zoneA: string;
  zoneB: string;
  cropX: string;
  cropY: string;
  farmerA: string;
  farmerB: string;
  /** farmer A, crop X (zone A) */
  fcAX: { farmCropId: string; plotId: string; farmId: string };
  /** farmer A, crop Y (zone A) */
  fcAY: { farmCropId: string; plotId: string; farmId: string };
  /** farmer B, crop X (zone B) */
  fcBX: { farmCropId: string; plotId: string; farmId: string };
  catKey: string;
  subKey: string;
}

async function buildWorld(tx: pg.PoolClient): Promise<World> {
  const tag = newId().slice(0, 8);
  const wh = await tx.query<{ id: string }>('SELECT id FROM warehouses WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1');
  const warehouseId = wh.rows[0]!.id;
  const zone = async (suffix: string): Promise<string> =>
    (
      await tx.query<{ id: string }>(`INSERT INTO zones (code, name, warehouse_id) VALUES ($1, $2, $3) RETURNING id`, [
        `FX-${tag}-${suffix}`,
        `Fixture Zone ${suffix}`,
        warehouseId,
      ])
    ).rows[0]!.id;
  const zoneA = await zone('A');
  const zoneB = await zone('B');

  const cropX = await insertCrop(tx);
  const cropY = await insertCrop(tx);
  await tx.query(`UPDATE crop_master SET name = 'Fixture Crop Y' WHERE id = $1`, [cropY]);

  const a = await insertFarmerWithPlot(tx);
  const b = await insertFarmerWithPlot(tx);
  await tx.query('UPDATE farmers SET zone_id = $2 WHERE id = $1', [a.farmerId, zoneA]);
  await tx.query('UPDATE farmers SET zone_id = $2 WHERE id = $1', [b.farmerId, zoneB]);

  const fcAX = await plantFarmCrop(tx, a.farmerId, cropX, 'GROWING');
  const fcAY = await plantFarmCrop(tx, a.farmerId, cropY, 'GROWING');
  const fcBX = await plantFarmCrop(tx, b.farmerId, cropX, 'GROWING');

  const catKey = `fx_${tag}`;
  const subKey = `${catKey}.weeding`;
  await tx.query(`INSERT INTO diary_activity_categories (key, name, name_ta, sort_order) VALUES ($1, 'Weed Management', 'களை மேலாண்மை', 99)`, [catKey]);
  await tx.query(
    `INSERT INTO diary_sub_activities (key, category_key, name, name_ta, sort_order) VALUES ($1, $2, 'Weeding', 'களை எடுத்தல்', 1)`,
    [subKey, catKey],
  );

  return { zoneA, zoneB, cropX, cropY, farmerA: a.farmerId, farmerB: b.farmerId, fcAX, fcAY, fcBX, catKey, subKey };
}

async function insertDiary(
  tx: pg.PoolClient,
  farmerId: string,
  fc: { farmCropId: string; plotId: string },
  on: string,
  keys: { category: string; sub: string } = { category: 'land_prep', sub: 'land_prep.ploughing_tilling' },
): Promise<string> {
  const id = newId();
  await tx.query(
    `INSERT INTO diary_entries (id, farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, minutes, activity_on)
     VALUES ($1, $2, $3, $4, $5, $6, 30, $7::date)`,
    [id, farmerId, fc.plotId, fc.farmCropId, keys.category, keys.sub, on],
  );
  return id;
}

async function allEvents(service: AdminProduceService, scope: ResolvedScope, query: Record<string, unknown>, limit = 100): Promise<ProduceCalendarEventItem[]> {
  const out: ProduceCalendarEventItem[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 100; i += 1) {
    const page = await service.listCalendarEvents(scope, { date: DAY, limit, ...query, ...(cursor ? { cursor } : {}) });
    out.push(...page.items);
    if (!page.page.hasMore) return out;
    cursor = page.page.nextCursor ?? undefined;
  }
  throw new Error('paging did not terminate');
}

/** A transaction runner that nests the taxonomy service's transaction as a savepoint of ours. */
function savepointRunner(tx: pg.PoolClient): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br255_${depth++}`;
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

const activityIds = (items: ProduceCalendarEventItem[]): string[] =>
  items.filter((i) => i.eventType === 'ACTIVITY').map((i) => i.activity!.id);

describeIfDatabase('BR-255: diary activities on the admin produce calendar (PostgreSQL, rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
  });

  it('BR-255a: ACTIVITY events appear on the activity date with category and sub-activity names (English and Tamil)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const weeding = await insertDiary(tx, w.farmerA, w.fcAX, DAY, { category: w.catKey, sub: w.subKey });
      const ploughing = await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      const otherDay = await insertDiary(tx, w.farmerA, w.fcAX, OTHER_DAY);
      const service = createAdminProduceService(adminProduceRepo, tx);

      const items = await allEvents(service, superScope(), { farmerId: w.farmerA });
      const byId = new Map(items.filter((i) => i.eventType === 'ACTIVITY').map((i) => [i.activity!.id, i]));
      expect(new Set(byId.keys())).toEqual(new Set([weeding, ploughing]));
      expect(byId.has(otherDay)).toBe(false);

      const ev = byId.get(weeding)!;
      expect(ev.date).toBe(DAY);
      expect(ev.stage).toBeNull();
      expect(ev.record.id).toBe(w.fcAX.farmCropId);
      expect(ev.record.crop.id).toBe(w.cropX);
      expect(ev.record.farmer.id).toBe(w.farmerA);
      expect(ev.record.zone?.id).toBe(w.zoneA);
      expect(ev.record.plot.id).toBe(w.fcAX.plotId);
      expect(ev.activity).toEqual({
        id: weeding,
        categoryKey: w.catKey,
        categoryName: 'Weed Management',
        categoryNameTa: 'களை மேலாண்மை',
        subActivityKey: w.subKey,
        subActivityName: 'Weeding',
        subActivityNameTa: 'களை எடுத்தல்',
      });
      expect(byId.get(ploughing)!.activity).toMatchObject({
        categoryKey: 'land_prep',
        categoryName: 'Land Preparation',
        subActivityKey: 'land_prep.ploughing_tilling',
        subActivityName: 'Ploughing/Tilling',
      });
    });
  });

  it('BR-255b: a Farmer Admin of zone A sees zone A activities only; an out-of-zone request is empty, not 403; Super Admin sees all', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const inA = await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      const inB = await insertDiary(tx, w.farmerB, w.fcBX, DAY);
      const service = createAdminProduceService(adminProduceRepo, tx);
      const fa = farmerAdminScope([w.zoneA]);

      const faIds = activityIds(await allEvents(service, fa, {}));
      expect(faIds).toContain(inA);
      expect(faIds).not.toContain(inB);

      expect((await service.listCalendarEvents(fa, { date: DAY, limit: 20, zoneId: w.zoneB })).items).toEqual([]);
      expect((await service.listCalendarEvents(fa, { date: DAY, limit: 20, farmerId: w.farmerB })).items).toEqual([]);
      expect((await service.getCalendar(fa, { month: MONTH, farmerId: w.farmerB })).days).toEqual([]);

      const faDay = (await service.getCalendar(fa, { month: MONTH, farmerId: w.farmerA })).days.find((d) => d.date === DAY);
      expect(faDay?.activity).toBe(1);

      const saIds = activityIds(await allEvents(service, superScope(), {}));
      expect(saIds).toEqual(expect.arrayContaining([inA, inB]));
    });
  });

  it('BR-255c: the farmer, zone and crop filters apply to activities (the crop filter drops other crops\' activities)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const aX = await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      const aY = await insertDiary(tx, w.farmerA, w.fcAY, DAY);
      const bX = await insertDiary(tx, w.farmerB, w.fcBX, DAY);
      const service = createAdminProduceService(adminProduceRepo, tx);
      const sa = superScope();

      expect(new Set(activityIds(await allEvents(service, sa, { farmerId: w.farmerA })))).toEqual(new Set([aX, aY]));
      expect(new Set(activityIds(await allEvents(service, sa, { zoneId: w.zoneB })))).toEqual(new Set([bX]));
      expect(new Set(activityIds(await allEvents(service, sa, { cropId: w.cropY })))).toEqual(new Set([aY]));
      expect(new Set(activityIds(await allEvents(service, sa, { cropId: w.cropX, farmerId: w.farmerA })))).toEqual(new Set([aX]));

      const cropYDay = (await service.getCalendar(sa, { month: MONTH, cropId: w.cropY })).days.find((d) => d.date === DAY);
      expect(cropYDay?.activity).toBe(1);
    });
  });

  it('BR-255d: month markers count ACTIVITY days, including a day with no other event', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      await insertDiary(tx, w.farmerA, w.fcAY, OTHER_DAY);
      await insertDiary(tx, w.farmerA, w.fcAX, '2031-04-01'); // next month: not in March
      await tx.query(`UPDATE farm_crops SET planted_on = $2::date WHERE id = $1`, [w.fcAX.farmCropId, DAY]);
      const service = createAdminProduceService(adminProduceRepo, tx);

      const cal = await service.getCalendar(superScope(), { month: MONTH, farmerId: w.farmerA });
      expect(cal.days).toEqual([
        { date: DAY, planting: 1, growthStage: 0, harvest: 0, activity: 2 },
        { date: OTHER_DAY, planting: 0, growthStage: 0, harvest: 0, activity: 1 },
      ]);
    });
  });

  it('BR-255e: cursor paging is total and stable across same-crop same-day activities; pre-BR-255 cursors still work', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      // One crop, one day: a planting, a harvest on a second crop, two completed growth stages and
      // seven diary entries. Every row shares the (eventType, recordId) of at least one other row
      // except the planting and the harvest.
      await tx.query(`UPDATE farm_crops SET planted_on = $2::date WHERE id = $1`, [w.fcAX.farmCropId, DAY]);
      await tx.query(`UPDATE farm_crops SET status = 'HARVESTED', planted_on = '2031-01-01', actual_harvest_on = $2::date WHERE id = $1`, [
        w.fcAY.farmCropId,
        DAY,
      ]);
      for (const [code, seq] of [['FX_ONE', 1], ['FX_TWO', 2]] as const) {
        await tx.query(
          `INSERT INTO farm_crop_milestones (farmer_id, farm_crop_id, stage_code, stage_name, sequence_order, status, completed_on)
           VALUES ($1, $2, $3, $3, $4, 'COMPLETED', $5::date)`,
          [w.farmerA, w.fcAX.farmCropId, code, seq, DAY],
        );
      }
      const diaryIds: string[] = [];
      for (let i = 0; i < 7; i += 1) diaryIds.push(await insertDiary(tx, w.farmerA, w.fcAX, DAY));
      const service = createAdminProduceService(adminProduceRepo, tx);
      const sa = superScope();
      const key = (i: ProduceCalendarEventItem): string =>
        `${i.eventType}:${i.record.id}:${i.activity?.id ?? i.stage?.code ?? ''}`;

      const oneShot = await allEvents(service, sa, { farmerId: w.farmerA }, 100);
      expect(oneShot).toHaveLength(1 + 1 + 2 + 7);

      for (const limit of [1, 2, 3]) {
        const paged = await allEvents(service, sa, { farmerId: w.farmerA }, limit);
        const keys = paged.map(key);
        expect(new Set(keys).size).toBe(keys.length); // no duplicates
        expect(keys).toEqual(oneShot.map(key)); // no gaps, same stable order
      }
      expect(new Set(activityIds(oneShot))).toEqual(new Set(diaryIds));

      // The old types keep their relative order (GROWTH_STAGE, HARVEST, PLANTING); activities follow.
      expect(oneShot.map((i) => i.eventType)).toEqual([
        'GROWTH_STAGE',
        'GROWTH_STAGE',
        'HARVEST',
        'PLANTING',
        ...Array<string>(7).fill('ACTIVITY'),
      ]);

      // A cursor issued before BR-255 was [tag, eventType, recordId]; it resumes strictly after
      // that (eventType, recordId) pair, exactly as it used to.
      const oldCursor = (type: string, recordId: string): string =>
        Buffer.from(JSON.stringify(['pce', type, recordId]), 'utf8').toString('base64url');
      const afterGrowth = await service.listCalendarEvents(sa, {
        date: DAY,
        limit: 100,
        farmerId: w.farmerA,
        cursor: oldCursor('GROWTH_STAGE', w.fcAX.farmCropId),
      });
      expect(afterGrowth.items.map((i) => i.eventType)).toEqual(['HARVEST', 'PLANTING', ...Array<string>(7).fill('ACTIVITY')]);
      const afterHarvest = await service.listCalendarEvents(sa, {
        date: DAY,
        limit: 1,
        farmerId: w.farmerA,
        cursor: oldCursor('HARVEST', w.fcAY.farmCropId),
      });
      expect(afterHarvest.items.map((i) => `${i.eventType}:${i.record.id}`)).toEqual([`PLANTING:${w.fcAX.farmCropId}`]);
      expect(afterHarvest.page.hasMore).toBe(true);
    });
  });

  it('BR-255f: soft-deleted diary entries, plots, farms and crop records are excluded from events and markers', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const kept = await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      const deletedEntry = await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      const onDeletedCrop = await insertDiary(tx, w.farmerA, w.fcAY, DAY);
      const onDeletedPlot = await insertDiary(tx, w.farmerB, w.fcBX, DAY);
      await tx.query('UPDATE diary_entries SET deleted_at = now() WHERE id = $1', [deletedEntry]);
      await tx.query('UPDATE farm_crops SET deleted_at = now() WHERE id = $1', [w.fcAY.farmCropId]);
      await tx.query('UPDATE plots SET deleted_at = now() WHERE id = $1', [w.fcBX.plotId]);
      const service = createAdminProduceService(adminProduceRepo, tx);
      const sa = superScope();

      const ids = activityIds(await allEvents(service, sa, {}));
      expect(ids).toContain(kept);
      expect(ids).not.toContain(deletedEntry);
      expect(ids).not.toContain(onDeletedCrop);
      expect(ids).not.toContain(onDeletedPlot);
      expect((await service.getCalendar(sa, { month: MONTH, farmerId: w.farmerA })).days.find((d) => d.date === DAY)?.activity).toBe(1);
      expect((await service.getCalendar(sa, { month: MONTH, farmerId: w.farmerB })).days).toEqual([]);

      await tx.query('UPDATE farms SET deleted_at = now() WHERE id = $1', [w.fcAX.farmId]);
      expect(activityIds(await allEvents(service, sa, { farmerId: w.farmerA }))).toEqual([]);
    });
  });

  it('BR-255g: every item validates against the strict schema and activity is null for non-ACTIVITY types', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      await tx.query(`UPDATE farm_crops SET planted_on = $2::date WHERE id = $1`, [w.fcAX.farmCropId, DAY]);
      await tx.query(`UPDATE farm_crops SET status = 'HARVESTED', planted_on = '2031-01-01', actual_harvest_on = $2::date WHERE id = $1`, [
        w.fcAY.farmCropId,
        DAY,
      ]);
      await tx.query(
        `INSERT INTO farm_crop_milestones (farmer_id, farm_crop_id, stage_code, stage_name, sequence_order, status, completed_on)
         VALUES ($1, $2, 'FX_ONE', 'Fixture One', 1, 'COMPLETED', $3::date)`,
        [w.farmerA, w.fcAX.farmCropId, DAY],
      );
      await insertDiary(tx, w.farmerA, w.fcAX, DAY, { category: w.catKey, sub: w.subKey });
      const service = createAdminProduceService(adminProduceRepo, tx);

      const items = await allEvents(service, superScope(), { farmerId: w.farmerA });
      expect(new Set(items.map((i) => i.eventType))).toEqual(new Set(['PLANTING', 'GROWTH_STAGE', 'HARVEST', 'ACTIVITY']));
      for (const item of items) {
        expect(produceCalendarEventItemSchema.safeParse(item).success).toBe(true);
        if (item.eventType === 'ACTIVITY') expect(item.activity).not.toBeNull();
        else expect(item.activity).toBeNull();
      }
    });
  });

  it('BR-255i: a category and sub-activity added by an admin through the taxonomy service label new entries with no code change', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const taxonomy = createDiaryTaxonomyAdminService({ runTx: savepointRunner(tx) });
      const catKey = `fx_new_${newId().slice(0, 8)}`;
      await taxonomy.createCategory(superScope(), { key: catKey, name: 'Pollination Support', nameTa: 'மகரந்தச் சேர்க்கை', sortOrder: 50 });
      await taxonomy.createSubActivity(superScope(), catKey, { key: `${catKey}.bee_boxes`, name: 'Bee box placement', sortOrder: 1 });

      const entry = await insertDiary(tx, w.farmerA, w.fcAX, DAY, { category: catKey, sub: `${catKey}.bee_boxes` });
      const service = createAdminProduceService(adminProduceRepo, tx);

      const ev = (await allEvents(service, superScope(), { farmerId: w.farmerA })).find((i) => i.activity?.id === entry);
      expect(ev?.activity).toEqual({
        id: entry,
        categoryKey: catKey,
        categoryName: 'Pollination Support',
        categoryNameTa: 'மகரந்தச் சேர்க்கை',
        subActivityKey: `${catKey}.bee_boxes`,
        subActivityName: 'Bee box placement',
        subActivityNameTa: null,
      });
      expect((await service.getCalendar(superScope(), { month: MONTH, farmerId: w.farmerA })).days.find((d) => d.date === DAY)?.activity).toBe(1);
    });
  });

  it('BR-255j: a deactivated (or renamed) sub-activity or category still labels its historic entries', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const entry = await insertDiary(tx, w.farmerA, w.fcAX, DAY, { category: w.catKey, sub: w.subKey });
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const taxonomy = createDiaryTaxonomyAdminService({ runTx: savepointRunner(tx) });
      await taxonomy.updateSubActivity(superScope(), w.subKey, { isActive: false });
      const service = createAdminProduceService(adminProduceRepo, tx);

      const find = async () => (await allEvents(service, superScope(), { farmerId: w.farmerA })).find((i) => i.activity?.id === entry);
      expect((await find())?.activity).toMatchObject({ subActivityKey: w.subKey, subActivityName: 'Weeding', subActivityNameTa: 'களை எடுத்தல்' });

      await taxonomy.updateCategory(superScope(), w.catKey, { isActive: false, name: 'Weed Control' });
      expect((await find())?.activity).toMatchObject({ categoryKey: w.catKey, categoryName: 'Weed Control', subActivityName: 'Weeding' });
      expect((await service.getCalendar(superScope(), { month: MONTH, farmerId: w.farmerA })).days.find((d) => d.date === DAY)?.activity).toBe(1);
    });
  });

  it('BR-255h: diary entries change neither the crop records list and its total nor the planting / growth / harvest counts', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      await tx.query(`UPDATE farm_crops SET planted_on = $2::date WHERE id = $1`, [w.fcAX.farmCropId, DAY]);
      const service = createAdminProduceService(adminProduceRepo, tx);
      const sa = superScope();

      const recordsBefore = await service.listRecords(sa, { limit: 100, includeTotal: true, farmerId: w.farmerA });
      const calBefore = await service.getCalendar(sa, { month: MONTH, farmerId: w.farmerA });

      for (let i = 0; i < 3; i += 1) await insertDiary(tx, w.farmerA, w.fcAX, DAY);
      await insertDiary(tx, w.farmerA, w.fcAY, OTHER_DAY);

      const recordsAfter = await service.listRecords(sa, { limit: 100, includeTotal: true, farmerId: w.farmerA });
      const calAfter = await service.getCalendar(sa, { month: MONTH, farmerId: w.farmerA });

      expect(recordsAfter).toEqual(recordsBefore);
      expect(recordsAfter.page.total).toBe(2);
      const strip = (days: typeof calAfter.days) =>
        days.filter((d) => d.planting + d.growthStage + d.harvest > 0).map(({ date, planting, growthStage, harvest }) => ({ date, planting, growthStage, harvest }));
      expect(strip(calAfter.days)).toEqual(strip(calBefore.days));
      expect(calAfter.days.find((d) => d.date === DAY)?.activity).toBe(3);
    });
  });
});
