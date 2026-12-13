/**
 * BR-271 against PostgreSQL: FARM diary entries (work that is not about any crop, e.g. fencing,
 * equipment repair, feeding livestock), migration 0234_diary_farm_scope.sql.
 *
 * Every test runs inside one transaction that is ROLLED BACK, so no fixture survives; the services
 * run on that transaction (their own transactions nest as savepoints). The migration test runs the
 * migration's own SQL (read from the file, not copied) inside the same kind of transaction.
 * Needs a migrated + seeded `*_test` database.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { splitSections } from '../../db/migrationFiles.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { MIGRATIONS_DIR } from '../../paths.js';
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
import { adminProduceRepo } from '../admin-produce/admin-produce.repo.js';
import { createAdminProduceService } from '../admin-produce/admin-produce.service.js';
import { diaryEntryResponse, listDiaryEntriesResponse, type CreateDiaryEntryBody } from './farm-diary.schema.js';
import {
  createAdminFarmerDiaryService,
  createDiaryTaxonomyAdminService,
  createFarmDiaryService,
  type TransactionRunner,
} from './farm-diary.service.js';

const MIGRATION_FILE = '0234_diary_farm_scope.sql';
const TABLES = ['diary_entries', 'diary_activity_categories', 'diary_sub_activities', 'farm_crops', 'zones'];

/** Past dates (BR-268 refuses future ones); every read below is narrowed to this test's own farmer. */
const DAY = '2026-03-10';
const MONTH = '2026-03';

const FARM_CATEGORY = 'farm_maintenance';
const FARM_SUB = 'farm_maintenance.fencing_boundary_work';
const CROP_CATEGORY = 'land_prep';
const CROP_SUB = 'land_prep.ploughing_tilling';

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

/** A transaction runner that nests a service's transaction as a savepoint of ours. */
function savepointRunner(tx: pg.PoolClient): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br271_${depth++}`;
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

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => {
      throw new Error('expected the call to reject');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const farmerScope = (farmerId: string, userId: string, permission = 'farmer.diary.create_own'): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission, farmerId, userId });

interface World {
  zoneA: string;
  zoneB: string;
  farmerA: string;
  userA: string;
  /** farmer A's first plot: no crop on it. */
  plotNoCrop: string;
  /** farmer A's second plot, growing a crop. */
  grown: { plotId: string; farmCropId: string };
  farmerB: string;
  plotB: string;
}

async function buildWorld(tx: pg.PoolClient): Promise<World> {
  await ensureStandardUsers(tx, 'userSuperAdmin', 'userFarmerAdmin');
  const tag = newId().slice(0, 8);
  const wh = await tx.query<{ id: string }>('SELECT id FROM warehouses WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1');
  const zone = async (suffix: string): Promise<string> =>
    (
      await tx.query<{ id: string }>(`INSERT INTO zones (code, name, warehouse_id) VALUES ($1, $2, $3) RETURNING id`, [
        `FS-${tag}-${suffix}`,
        `Farm Scope Zone ${suffix}`,
        wh.rows[0]!.id,
      ])
    ).rows[0]!.id;
  const zoneA = await zone('A');
  const zoneB = await zone('B');

  const a = await insertFarmerWithPlot(tx);
  const b = await insertFarmerWithPlot(tx);
  await tx.query('UPDATE farmers SET zone_id = $2 WHERE id = $1', [a.farmerId, zoneA]);
  await tx.query('UPDATE farmers SET zone_id = $2 WHERE id = $1', [b.farmerId, zoneB]);
  await tx.query(`UPDATE plots SET name = 'Upper terrace' WHERE id = $1`, [a.plotId]);

  const crop = await insertCrop(tx);
  await tx.query(`UPDATE crop_master SET name = 'Farm Scope Carrot' WHERE id = $1`, [crop]);
  const planted = await plantFarmCrop(tx, a.farmerId, crop, 'GROWING');
  await tx.query(`UPDATE farm_crops SET planted_on = '2026-01-05' WHERE id = $1`, [planted.farmCropId]);

  return {
    zoneA,
    zoneB,
    farmerA: a.farmerId,
    userA: a.userId,
    plotNoCrop: a.plotId,
    grown: { plotId: planted.plotId, farmCropId: planted.farmCropId },
    farmerB: b.farmerId,
    plotB: b.plotId,
  };
}

function services(tx: pg.PoolClient) {
  const runTx = savepointRunner(tx);
  return {
    farmer: createFarmDiaryService({ db: tx, runTx }),
    onBehalf: createAdminFarmerDiaryService({ db: tx, runTx }),
    taxonomy: createDiaryTaxonomyAdminService({ db: tx, runTx }),
    produce: createAdminProduceService(adminProduceRepo, tx),
  };
}

function farmBody(overrides: Partial<CreateDiaryEntryBody> = {}): CreateDiaryEntryBody {
  return {
    categoryKey: FARM_CATEGORY,
    subActivityKey: FARM_SUB,
    minutes: 120,
    activityFields: {},
    workers: [],
    activityOn: DAY,
    ...overrides,
  } as CreateDiaryEntryBody;
}

function cropBody(plotId: string, overrides: Partial<CreateDiaryEntryBody> = {}): CreateDiaryEntryBody {
  return {
    plotId,
    categoryKey: CROP_CATEGORY,
    subActivityKey: CROP_SUB,
    minutes: 60,
    activityFields: {},
    workers: [],
    activityOn: DAY,
    ...overrides,
  };
}

function migrationSections(): { up: string; down: string } {
  const { up, down } = splitSections(readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8'));
  if (down === null) throw new Error(`${MIGRATION_FILE} has no -- +migrate Down section`);
  return { up, down };
}

async function nullability(tx: pg.ClientBase): Promise<Record<string, string>> {
  const { rows } = await tx.query<{ column_name: string; is_nullable: string }>(
    `SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_name = 'diary_entries' AND column_name IN ('plot_id', 'farm_crop_id')`,
  );
  return Object.fromEntries(rows.map((r) => [r.column_name, r.is_nullable]));
}

async function hasAppliesTo(tx: pg.ClientBase): Promise<boolean> {
  const { rowCount } = await tx.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = 'diary_activity_categories' AND column_name = 'applies_to'`,
  );
  return rowCount === 1;
}

/** Every existing entry, column for column: the migration must not change a single one. */
async function entriesSnapshot(tx: pg.ClientBase): Promise<unknown[]> {
  const { rows } = await tx.query('SELECT * FROM diary_entries ORDER BY id');
  return rows;
}

describeIfDatabase('BR-271: FARM diary entries (PostgreSQL, rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
  });

  it('BR-271k: migration 0234 makes plot/crop nullable with a crop-needs-plot CHECK, marks Maintenance and Livestock FARM, keeps every existing row, and its Down refuses while FARM entries exist', async (ctx) => {
    if (!ready) ctx.skip();
    const { up, down } = migrationSections();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      // One existing CROP entry of our own, so the snapshot is never empty.
      await tx.query(
        `INSERT INTO diary_entries (farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, minutes, activity_on)
         VALUES ($1, $2, $3, $4, $5, 30, $6)`,
        [w.farmerA, w.grown.plotId, w.grown.farmCropId, CROP_CATEGORY, CROP_SUB, DAY],
      );
      const before = await entriesSnapshot(tx);

      // Back to the pre-0234 schema (nothing here is a FARM entry yet), then forward again.
      await tx.query(down);
      expect(await nullability(tx)).toEqual({ plot_id: 'NO', farm_crop_id: 'NO' });
      expect(await hasAppliesTo(tx)).toBe(false);
      expect(await entriesSnapshot(tx)).toEqual(before);

      await tx.query(up);
      expect(await nullability(tx)).toEqual({ plot_id: 'YES', farm_crop_id: 'YES' });
      expect(await entriesSnapshot(tx)).toEqual(before);
      const scopes = await tx.query<{ key: string; applies_to: string }>(
        `SELECT key, applies_to FROM diary_activity_categories WHERE key IN ('farm_maintenance', 'livestock', 'land_prep', 'water_mgmt', 'harvesting') ORDER BY key`,
      );
      expect(Object.fromEntries(scopes.rows.map((r) => [r.key, r.applies_to]))).toEqual({
        farm_maintenance: 'FARM',
        harvesting: 'CROP',
        land_prep: 'CROP',
        livestock: 'FARM',
        water_mgmt: 'CROP',
      });
      const farmCategories = await tx.query<{ key: string }>(`SELECT key FROM diary_activity_categories WHERE applies_to = 'FARM' ORDER BY key`);
      expect(farmCategories.rows.map((r) => r.key)).toEqual(['farm_maintenance', 'livestock']);

      // The CHECK on the column values themselves.
      await tx.query('SAVEPOINT bad_scope');
      await expect(tx.query(`UPDATE diary_activity_categories SET applies_to = 'BOTH' WHERE key = 'livestock'`)).rejects.toThrow(/check/i);
      await tx.query('ROLLBACK TO SAVEPOINT bad_scope');

      // A crop entry with no plot is refused by the database, whatever the API does.
      await tx.query('SAVEPOINT crop_without_plot');
      await expect(
        tx.query(
          `INSERT INTO diary_entries (farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, minutes)
           VALUES ($1, NULL, $2, $3, $4, 30)`,
          [w.farmerA, w.grown.farmCropId, CROP_CATEGORY, CROP_SUB],
        ),
      ).rejects.toThrow(/diary_entries_crop_entry_has_plot/);
      await tx.query('ROLLBACK TO SAVEPOINT crop_without_plot');

      // Down refuses (loudly, nothing dropped) once a FARM entry exists.
      await tx.query(
        `INSERT INTO diary_entries (farmer_id, category_key, sub_activity_key, minutes, activity_on) VALUES ($1, $2, $3, 45, $4)`,
        [w.farmerA, FARM_CATEGORY, FARM_SUB, DAY],
      );
      await tx.query('SAVEPOINT down_refused');
      await expect(tx.query(down)).rejects.toThrow(/FARM/);
      await tx.query('ROLLBACK TO SAVEPOINT down_refused');
      expect(await nullability(tx)).toEqual({ plot_id: 'YES', farm_crop_id: 'YES' });
      expect(await hasAppliesTo(tx)).toBe(true);
    });
  });

  it('BR-271a/b: a FARM entry is stored with no crop (and no plot, or an own plot), and reads back as FARM with null crop fields', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer } = services(tx);
      const scope = farmerScope(w.farmerA, w.userA);

      const bare = await farmer.createEntry(scope, farmBody({ notes: 'North fence mended' }));
      expect(diaryEntryResponse.parse(bare)).toMatchObject({
        appliesTo: 'FARM',
        plotId: null,
        plotName: null,
        farmCropId: null,
        cropName: null,
        categoryKey: FARM_CATEGORY,
        subActivityKey: FARM_SUB,
      });
      const row = await tx.query<{ plot_id: string | null; farm_crop_id: string | null }>(
        'SELECT plot_id, farm_crop_id FROM diary_entries WHERE id = $1',
        [bare.id],
      );
      expect(row.rows[0]).toEqual({ plot_id: null, farm_crop_id: null });

      // A field/location may be named; the plot's GROWING crop is NOT attached to a FARM entry.
      const located = await farmer.createEntry(scope, farmBody({ plotId: w.grown.plotId }));
      expect(located).toMatchObject({ appliesTo: 'FARM', plotId: w.grown.plotId, plotName: 'Fixture Zone', farmCropId: null, cropName: null });
      const onTerrace = await farmer.createEntry(scope, farmBody({ plotId: w.plotNoCrop }));
      expect(onTerrace).toMatchObject({ appliesTo: 'FARM', plotId: w.plotNoCrop, plotName: 'Upper terrace' });

      // Read paths agree with the create response.
      expect(await farmer.getEntry(farmerScope(w.farmerA, w.userA, 'farmer.diary.view_own'), located.id)).toEqual(located);
    });
  });

  it('BR-271b/c/d: a foreign plot is NOT_FOUND, farmCropId on a FARM activity is 422, a CROP activity still needs a plot and a GROWING crop', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer } = services(tx);
      const scope = farmerScope(w.farmerA, w.userA);
      const count = async (): Promise<number> =>
        (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM diary_entries WHERE farmer_id = $1', [w.farmerA])).rows[0]!.n;

      const foreign = await rejection(farmer.createEntry(scope, farmBody({ plotId: w.plotB })));
      expect([foreign.code, foreign.status]).toEqual(['NOT_FOUND', 404]);

      const withCrop = await rejection(farmer.createEntry(scope, farmBody({ plotId: w.grown.plotId, farmCropId: w.grown.farmCropId })));
      expect([withCrop.code, withCrop.status]).toEqual(['VALIDATION_FAILED', 422]);
      expect(withCrop.errors).toHaveProperty(['body.farmCropId']);

      const { plotId: _omit, ...noPlot } = cropBody(w.grown.plotId);
      const cropNoPlot = await rejection(farmer.createEntry(scope, noPlot as CreateDiaryEntryBody));
      expect([cropNoPlot.code, cropNoPlot.status]).toEqual(['VALIDATION_FAILED', 422]);
      expect(cropNoPlot.errors).toHaveProperty(['body.plotId']);

      const cropNoGrowing = await rejection(farmer.createEntry(scope, cropBody(w.plotNoCrop)));
      expect(cropNoGrowing.code).toBe('DIARY_NO_ACTIVE_CROP');
      expect(await count()).toBe(0);

      const crop = await farmer.createEntry(scope, cropBody(w.grown.plotId));
      expect(crop).toMatchObject({
        appliesTo: 'CROP',
        plotId: w.grown.plotId,
        plotName: 'Fixture Zone',
        farmCropId: w.grown.farmCropId,
        cropName: 'Farm Scope Carrot',
      });
      expect(await count()).toBe(1);
    });
  });

  it('BR-271e: the main list, plot filter and calendar include FARM entries; the per-crop list excludes them; appliesTo filters; keyset paging crosses both kinds', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer } = services(tx);
      const scope = farmerScope(w.farmerA, w.userA);
      const view = farmerScope(w.farmerA, w.userA, 'farmer.diary.view_own');

      const crop = await farmer.createEntry(scope, cropBody(w.grown.plotId));
      const farmOnPlot = await farmer.createEntry(scope, farmBody({ plotId: w.grown.plotId }));
      const farmBare = await farmer.createEntry(scope, farmBody());

      const all = listDiaryEntriesResponse.parse(await farmer.listEntries(view, { limit: 20 }));
      expect(all.items.map((i) => i.id).sort()).toEqual([crop.id, farmOnPlot.id, farmBare.id].sort());
      expect(all.items.find((i) => i.id === farmBare.id)).toMatchObject({ appliesTo: 'FARM', plotId: null, farmCropId: null, cropName: null });

      // Paging one row at a time returns every entry once.
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 10; i += 1) {
        const page = await farmer.listEntries(view, { limit: 1, ...(cursor === undefined ? {} : { cursor }) });
        seen.push(...page.items.map((item) => item.id));
        if (!page.page.hasMore) break;
        cursor = page.page.nextCursor ?? undefined;
      }
      expect(seen.sort()).toEqual([crop.id, farmOnPlot.id, farmBare.id].sort());

      const byPlot = await farmer.listEntries(view, { limit: 20, plotId: w.grown.plotId });
      expect(byPlot.items.map((i) => i.id).sort()).toEqual([crop.id, farmOnPlot.id].sort());

      const perCrop = await farmer.listEntries(view, { limit: 20, farmCropId: w.grown.farmCropId });
      expect(perCrop.items.map((i) => i.id)).toEqual([crop.id]);

      expect((await farmer.listEntries(view, { limit: 20, appliesTo: 'FARM' })).items.map((i) => i.id).sort()).toEqual(
        [farmOnPlot.id, farmBare.id].sort(),
      );
      expect((await farmer.listEntries(view, { limit: 20, appliesTo: 'CROP' })).items.map((i) => i.id)).toEqual([crop.id]);

      expect((await farmer.getCalendar(view, { month: MONTH })).days).toEqual([{ date: DAY, entryCount: 3 }]);
    });
  });

  it('BR-271g: the admin farm-records diary read (BR-228) includes FARM entries for an in-zone Farmer Admin, stays 404 out of zone; an on-behalf FARM create works', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer, onBehalf } = services(tx);
      const farm = await farmer.createEntry(farmerScope(w.farmerA, w.userA), farmBody());

      const faScope = (zoneId: string, permission: string): ResolvedScope =>
        aScope({ level: ScopeLevel.VIEW, roleCode: RoleCode.FARMER_ADMIN, permission, zoneIds: [zoneId], userId: IDS.userFarmerAdmin });
      const inZone = await onBehalf.listEntries(faScope(w.zoneA, 'farmer.profile.view_all'), w.farmerA, { limit: 20 });
      expect(inZone.items.map((i) => [i.id, i.appliesTo, i.plotId, i.farmCropId])).toEqual([[farm.id, 'FARM', null, null]]);
      expect((await onBehalf.getEntry(faScope(w.zoneA, 'farmer.profile.view_all'), w.farmerA, farm.id)).appliesTo).toBe('FARM');

      const outOfZone = await rejection(onBehalf.listEntries(faScope(w.zoneB, 'farmer.profile.view_all'), w.farmerA, { limit: 20 }));
      expect(outOfZone.status).toBe(404);

      const created = await onBehalf.createEntry(faScope(w.zoneA, 'farmer.farm_records.manage'), w.farmerA, farmBody({ plotId: w.plotNoCrop }));
      expect(created).toMatchObject({ appliesTo: 'FARM', plotId: w.plotNoCrop, farmCropId: null, addedOnBehalf: true });
      const audit = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_log WHERE action_code = 'farmer.diary.admin_create' AND entity_id = $1`,
        [created.id],
      );
      expect(audit.rows[0]!.n).toBe(1);
    });
  });

  it('BR-271e: the admin produce calendar and the crop record detail (by crop) exclude FARM entries', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer, produce } = services(tx);
      const scope = farmerScope(w.farmerA, w.userA);
      const crop = await farmer.createEntry(scope, cropBody(w.grown.plotId));
      const farm = await farmer.createEntry(scope, farmBody({ plotId: w.grown.plotId }));
      const sa = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'produce.calendar.view_consolidated', userId: IDS.userSuperAdmin });

      const events = await produce.listCalendarEvents(sa, { date: DAY, limit: 100, farmerId: w.farmerA });
      const activityIds = events.items.filter((e) => e.eventType === 'ACTIVITY').map((e) => e.activity!.id);
      expect(activityIds).toEqual([crop.id]);
      expect(activityIds).not.toContain(farm.id);
      expect((await produce.getCalendar(sa, { month: MONTH, farmerId: w.farmerA })).days.find((d) => d.date === DAY)?.activity).toBe(1);

      const record = await produce.getRecordById(
        aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'produce.calendar.view_consolidated', userId: IDS.userSuperAdmin }),
        w.grown.farmCropId,
      );
      expect(record.related.diaryEntryCount).toBe(1);
    });
  });

  it('BR-271f: editing never changes an entry\'s kind; a FARM entry edits within its kind', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer } = services(tx);
      const farm = await farmer.createEntry(farmerScope(w.farmerA, w.userA), farmBody());
      const edit = farmerScope(w.farmerA, w.userA, 'farmer.diary.edit_own');

      const toCrop = await rejection(farmer.updateEntry(edit, farm.id, { categoryKey: CROP_CATEGORY, subActivityKey: CROP_SUB }));
      expect(toCrop.errors).toHaveProperty(['body.categoryKey']);

      const edited = await farmer.updateEntry(edit, farm.id, { subActivityKey: 'farm_maintenance.equipment_maintenance', notes: 'Sprayer serviced' });
      expect(edited).toMatchObject({ appliesTo: 'FARM', subActivityKey: 'farm_maintenance.equipment_maintenance', plotId: null, farmCropId: null });
    });
  });

  it('BR-271h/i: the farmer and admin taxonomies carry appliesTo (Maintenance and Livestock FARM); crop links on a FARM category are 422', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const w = await buildWorld(tx);
      const { farmer, taxonomy } = services(tx);
      const admin = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.diary_taxonomy.manage', userId: IDS.userSuperAdmin });

      const farmerList = await farmer.getTaxonomy(farmerScope(w.farmerA, w.userA, 'farmer.diary.view_own'));
      const scopeOf = (cats: Array<{ key: string; appliesTo: string }>, key: string): string | undefined => cats.find((c) => c.key === key)?.appliesTo;
      expect(scopeOf(farmerList.categories, 'farm_maintenance')).toBe('FARM');
      expect(scopeOf(farmerList.categories, 'livestock')).toBe('FARM');
      expect(scopeOf(farmerList.categories, 'land_prep')).toBe('CROP');
      expect(farmerList.categories.every((c) => c.appliesTo === 'CROP' || c.appliesTo === 'FARM')).toBe(true);

      const adminList = await taxonomy.listCategories(admin);
      expect(scopeOf(adminList.categories, 'livestock')).toBe('FARM');
      expect(scopeOf(adminList.items, 'livestock')).toBe('FARM');

      const crop = await insertCrop(tx);
      const linked = await rejection(
        taxonomy.createSubActivity(admin, 'livestock', { key: 'livestock.goat_shed_cleaning', name: 'Goat shed cleaning', sortOrder: 50, cropIds: [crop] }),
      );
      expect(linked.errors).toHaveProperty(['body.cropIds']);
      const unlinked = await taxonomy.createSubActivity(admin, 'livestock', { key: 'livestock.goat_shed_cleaning', name: 'Goat shed cleaning', sortOrder: 50 });
      expect(unlinked.cropIds).toEqual([]);

      const created = await taxonomy.createCategory(admin, { key: `fs_${newId().slice(0, 8)}`, name: 'Poultry', sortOrder: 90, appliesTo: 'FARM' });
      expect(created.appliesTo).toBe('FARM');
      const stored = await tx.query<{ applies_to: string }>('SELECT applies_to FROM diary_activity_categories WHERE key = $1', [created.key]);
      expect(stored.rows[0]!.applies_to).toBe('FARM');
    });
  });
});
