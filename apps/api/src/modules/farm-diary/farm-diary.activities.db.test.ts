/**
 * BR-258 against PostgreSQL: an admin creates a diary category and its activities in one
 * operation, each optionally linked to crop types, and a farmer's diary entry honours the links.
 *
 * Every write runs inside one transaction that is ROLLED BACK, so no fixture survives. The
 * services take an injectable `db` / `runTx`; their own transaction is a SAVEPOINT of the test's,
 * so a failure inside the service rolls back exactly what the service wrote — which is what the
 * "nothing saved" assertions read. Needs a migrated + seeded `*_test` database (0224 applied).
 */
import type pg from 'pg';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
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
import { farmDiaryRepo, type FarmDiaryRepo } from './farm-diary.repo.js';
import { createDiaryActivitiesResponse } from './farm-diary.schema.js';
import {
  createDiaryTaxonomyAdminService,
  createFarmDiaryService,
  type TransactionRunner,
} from './farm-diary.service.js';

const TABLES = ['diary_activity_categories', 'diary_sub_activities', 'diary_sub_activity_crops', 'audit_log', 'farm_crops'];

const adminScope = (): ResolvedScope =>
  aScope({
    level: ScopeLevel.ALL,
    roleCode: RoleCode.SUPER_ADMIN,
    permission: 'admin.diary_taxonomy.manage',
    userId: IDS.userSuperAdmin,
  });
const farmerScopeOf = (farmerId: string, userId: string): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'farmer.diary.create_own', farmerId, userId });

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

function savepointRunner(tx: pg.PoolClient): TransactionRunner {
  let depth = 0;
  return async (fn) => {
    const name = `br258_${depth++}`;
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

const services = (tx: pg.PoolClient, repo: FarmDiaryRepo = farmDiaryRepo) => ({
  admin: createDiaryTaxonomyAdminService({ repo, db: tx, runTx: savepointRunner(tx) }),
  farmer: createFarmDiaryService({ repo, db: tx, runTx: savepointRunner(tx) }),
});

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

const count = async (tx: pg.PoolClient, sql: string, params: unknown[] = []): Promise<number> =>
  (await tx.query<{ n: number }>(sql, params)).rows[0]!.n;

/** A category name nobody else uses, with its expected slug key. */
function freshName(): { name: string; key: string } {
  const tag = newId().slice(0, 8).replace(/[^a-z0-9]/g, 'x');
  return { name: `Br258 Type ${tag}`, key: `br258_type_${tag}` };
}

describeIfDatabase('BR-258: diary activities with optional crop links (PostgreSQL, rolled back)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
  });

  it('BR-258a: a new category and two activities are created in one call; keys, sort orders, created=true', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      const { name, key } = freshName();
      const maxSort = await count(tx, 'SELECT COALESCE(max(sort_order), 0)::int AS n FROM diary_activity_categories');

      const result = await admin.createActivities(adminScope(), {
        category: { name: `  ${name.toUpperCase()} `, nameTa: 'சோதனை' },
        activities: [{ name: 'Neem Spray' }, { name: 'Pheromone Traps', nameTa: 'பொறிகள்' }],
        cropIds: [],
      });
      expect(createDiaryActivitiesResponse.safeParse(result).success).toBe(true);
      expect(result.category).toMatchObject({ key, nameTa: 'சோதனை', sortOrder: maxSort + 1, isActive: true, created: true });
      expect(result.activities.map((a) => [a.key, a.sortOrder, a.isActive, a.cropIds])).toEqual([
        [`${key}.neem_spray`, 1, true, []],
        [`${key}.pheromone_traps`, 2, true, []],
      ]);
      const rows = await tx.query<{ key: string; name_ta: string | null }>(
        'SELECT key, name_ta FROM diary_sub_activities WHERE category_key = $1 ORDER BY sort_order',
        [key],
      );
      expect(rows.rows).toEqual([
        { key: `${key}.neem_spray`, name_ta: null },
        { key: `${key}.pheromone_traps`, name_ta: 'பொறிகள்' },
      ]);
    });
  });

  it('BR-258b: an existing category is reused by case/space-insensitive name and by key (created=false); activities sort after the last', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      const categoriesBefore = await count(tx, 'SELECT count(*)::int AS n FROM diary_activity_categories');
      const lastSort = await count(tx, `SELECT COALESCE(max(sort_order), 0)::int AS n FROM diary_sub_activities WHERE category_key = 'land_prep'`);

      const byName = await admin.createActivities(adminScope(), {
        category: { name: '  land   PREP ' },
        activities: [{ name: 'Br258 Stone Picking' }],
        cropIds: [],
      });
      expect(byName.category).toMatchObject({ key: 'land_prep', name: 'Land Prep', created: false });
      expect(byName.activities[0]).toMatchObject({ key: 'land_prep.br258_stone_picking', sortOrder: lastSort + 1 });

      const byKey = await admin.createActivities(adminScope(), {
        category: { key: 'land_prep', name: 'anything' },
        activities: [{ name: 'Br258 Bund Repair' }],
        cropIds: [],
      });
      expect(byKey.category).toMatchObject({ key: 'land_prep', created: false });
      expect(byKey.activities[0]).toMatchObject({ key: 'land_prep.br258_bund_repair', sortOrder: lastSort + 2 });
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_activity_categories')).toBe(categoriesBefore);

      const unknown = await rejection(
        admin.createActivities(adminScope(), { category: { key: 'br258_no_such', name: 'x' }, activities: [{ name: 'y' }], cropIds: [] }),
      );
      expect(unknown.code).toBe('VALIDATION_FAILED');
      expect(unknown.errors).toHaveProperty(['body.category.key']);
    });
  });

  it('BR-258c: a duplicate activity (existing key, existing name in another case, in-request repeat) is 409 and nothing is saved', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      // An existing sub-activity whose key is NOT the slug of its name.
      await tx.query(
        `INSERT INTO diary_sub_activities (key, category_key, name, sort_order) VALUES ('land_prep.br258_odd_key', 'land_prep', 'Br258 Hand Weeding', 900)`,
      );
      const snapshot = async () => [
        await count(tx, 'SELECT count(*)::int AS n FROM diary_activity_categories'),
        await count(tx, 'SELECT count(*)::int AS n FROM diary_sub_activities'),
        await count(tx, 'SELECT count(*)::int AS n FROM diary_sub_activity_crops'),
        await count(tx, `SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'diary_taxonomy.%'`),
      ];
      const before = await snapshot();
      const crop = await insertCrop(tx);
      const { name } = freshName();

      const cases = [
        { category: { key: 'land_prep', name: 'x' }, activities: [{ name: 'Br258 New One' }, { name: 'BR258 ODD KEY' }] }, // existing key land_prep.br258_odd_key
        { category: { name: 'Land Prep' }, activities: [{ name: ' br258   hand WEEDING ' }] }, // existing name, different key
        { category: { name }, activities: [{ name: 'Weeding' }, { name: 'WEEDING' }] }, // repeat in request, new category
      ];
      for (const body of cases) {
        const error = await rejection(admin.createActivities(adminScope(), { ...body, cropIds: [crop] }));
        expect(error.code).toBe('CONFLICT');
        expect(error.status).toBe(409);
      }
      expect(await snapshot()).toEqual(before);
    });
  });

  it('BR-258d: crop links are stored per activity and returned; an unknown or deleted crop id is 422 naming body.cropIds and nothing is saved', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      const cropA = await insertCrop(tx);
      const cropB = await insertCrop(tx);
      const { name, key } = freshName();

      const result = await admin.createActivities(adminScope(), {
        category: { name },
        activities: [{ name: 'Neem Spray' }, { name: 'Sticky Traps' }],
        cropIds: [cropB, cropA, cropB],
      });
      const expected = [cropA, cropB].sort();
      expect(result.activities.map((a) => a.cropIds)).toEqual([expected, expected]);
      const links = await tx.query<{ sub_activity_key: string; crop_master_id: string }>(
        'SELECT sub_activity_key, crop_master_id FROM diary_sub_activity_crops WHERE sub_activity_key LIKE $1 ORDER BY 1, 2',
        [`${key}.%`],
      );
      expect(links.rows).toEqual([
        { sub_activity_key: `${key}.neem_spray`, crop_master_id: expected[0] },
        { sub_activity_key: `${key}.neem_spray`, crop_master_id: expected[1] },
        { sub_activity_key: `${key}.sticky_traps`, crop_master_id: expected[0] },
        { sub_activity_key: `${key}.sticky_traps`, crop_master_id: expected[1] },
      ]);

      const deleted = await insertCrop(tx);
      await tx.query('UPDATE crop_master SET deleted_at = now() WHERE id = $1', [deleted]);
      const other = freshName();
      for (const bad of [newId(), deleted]) {
        const error = await rejection(
          admin.createActivities(adminScope(), { category: { name: other.name }, activities: [{ name: 'X' }], cropIds: [cropA, bad] }),
        );
        expect(error.code).toBe('VALIDATION_FAILED');
        expect(error.errors).toHaveProperty(['body.cropIds']);
      }
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_activity_categories WHERE key = $1', [other.key])).toBe(0);
    });
  });

  it('BR-258e: the admin list and the farmer taxonomy return cropIds; an unlinked activity has []', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin, farmer } = services(tx);
      const crop = await insertCrop(tx);
      const { name, key } = freshName();
      await admin.createActivities(adminScope(), { category: { name }, activities: [{ name: 'Linked' }], cropIds: [crop] });
      await admin.createActivities(adminScope(), { category: { key, name }, activities: [{ name: 'Open' }], cropIds: [] });

      const adminCat = (await admin.listCategories(adminScope())).categories.find((c) => c.key === key)!;
      expect(adminCat.subActivities.map((s) => [s.key, s.cropIds])).toEqual([
        [`${key}.linked`, [crop]],
        [`${key}.open`, []],
      ]);
      const fx = await insertFarmerWithPlot(tx);
      const farmerCat = (await farmer.getTaxonomy(farmerScopeOf(fx.farmerId, fx.userId))).categories.find((c) => c.key === key)!;
      expect(farmerCat.subActivities.map((s) => [s.key, s.cropIds])).toEqual([
        [`${key}.linked`, [crop]],
        [`${key}.open`, []],
      ]);
      // Seeded activities have no links.
      const landPrep = (await farmer.getTaxonomy(farmerScopeOf(fx.farmerId, fx.userId))).categories.find((c) => c.key === 'land_prep')!;
      expect(landPrep.subActivities.every((s) => Array.isArray(s.cropIds))).toBe(true);
    });
  });

  it('BR-258f: a farmer diary entry on a linked activity is refused for another crop, accepted for the linked crop; an unlinked activity is accepted for all', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin, farmer } = services(tx);
      const beans = await insertCrop(tx);
      const carrot = await insertCrop(tx);
      const fx = await insertFarmerWithPlot(tx);
      const beansPlot = await plantFarmCrop(tx, fx.farmerId, beans);
      const carrotPlot = await plantFarmCrop(tx, fx.farmerId, carrot);
      const { name, key } = freshName();
      await admin.createActivities(adminScope(), { category: { name }, activities: [{ name: 'Beans Only' }, { name: 'Any Crop' }], cropIds: [beans] });
      await tx.query('DELETE FROM diary_sub_activity_crops WHERE sub_activity_key = $1', [`${key}.any_crop`]);
      const scope = farmerScopeOf(fx.farmerId, fx.userId);
      const entry = (plotId: string, sub: string) =>
        farmer.createEntry(scope, { plotId, categoryKey: key, subActivityKey: `${key}.${sub}`, minutes: 30, activityFields: {}, workers: [] });

      const error = await rejection(entry(carrotPlot.plotId, 'beans_only'));
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.status).toBe(422);
      expect(error.errors).toHaveProperty(['body.subActivityKey']);
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_entries WHERE farmer_id = $1', [fx.farmerId])).toBe(0);

      expect((await entry(beansPlot.plotId, 'beans_only')).farmCropId).toBe(beansPlot.farmCropId);
      expect((await entry(beansPlot.plotId, 'any_crop')).farmCropId).toBe(beansPlot.farmCropId);
      expect((await entry(carrotPlot.plotId, 'any_crop')).farmCropId).toBe(carrotPlot.farmCropId);
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_entries WHERE farmer_id = $1', [fx.farmerId])).toBe(3);
    });
  });

  it('BR-258j: PATCH cropIds replaces the stored links (name + links in one write), [] clears them, and the audit row records before/after crop ids', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      const cropA = await insertCrop(tx);
      const cropB = await insertCrop(tx);
      const cropC = await insertCrop(tx);
      const { name, key } = freshName();
      await admin.createActivities(adminScope(), { category: { name }, activities: [{ name: 'Linked' }], cropIds: [cropA] });
      const sub = `${key}.linked`;
      const links = async () =>
        (await tx.query<{ crop_master_id: string }>('SELECT crop_master_id FROM diary_sub_activity_crops WHERE sub_activity_key = $1 ORDER BY 1', [sub])).rows.map(
          (r) => r.crop_master_id,
        );

      const replaced = await admin.updateSubActivity(adminScope(), sub, { name: 'Linked v2', cropIds: [cropC, cropB, cropC] });
      expect(replaced).toMatchObject({ key: sub, name: 'Linked v2', cropIds: [cropB, cropC].sort() });
      expect(await links()).toEqual([cropB, cropC].sort());

      const audit = await tx.query<{ before: { cropIds: string[] }; after: { cropIds: string[] }; changed_fields: string[] }>(
        `SELECT before, after, changed_fields FROM audit_log WHERE action_code = 'diary_taxonomy.sub_activity.update' ORDER BY created_at DESC, id DESC LIMIT 1`,
      );
      expect(audit.rows[0]!.before.cropIds).toEqual([cropA]);
      expect(audit.rows[0]!.after.cropIds).toEqual([cropB, cropC].sort());
      expect(audit.rows[0]!.changed_fields.sort()).toEqual(['cropIds', 'name']);

      // Name-only edit keeps the links.
      expect((await admin.updateSubActivity(adminScope(), sub, { name: 'Linked v3' })).cropIds).toEqual([cropB, cropC].sort());
      expect(await links()).toEqual([cropB, cropC].sort());

      expect((await admin.updateSubActivity(adminScope(), sub, { cropIds: [] })).cropIds).toEqual([]);
      expect(await links()).toEqual([]);

      // Unknown / deleted: 422, name and links untouched.
      await admin.updateSubActivity(adminScope(), sub, { cropIds: [cropA] });
      const deleted = await insertCrop(tx);
      await tx.query('UPDATE crop_master SET deleted_at = now() WHERE id = $1', [deleted]);
      for (const bad of [newId(), deleted]) {
        const error = await rejection(admin.updateSubActivity(adminScope(), sub, { name: 'Nope', cropIds: [cropB, bad] }));
        expect(error.code).toBe('VALIDATION_FAILED');
        expect(error.errors).toHaveProperty(['body.cropIds']);
      }
      expect(await links()).toEqual([cropA]);
      expect((await tx.query('SELECT name FROM diary_sub_activities WHERE key = $1', [sub])).rows[0]!.name).toBe('Linked v3');
    });
  });

  it('BR-258k: POST .../sub-activities with cropIds adds an activity to an existing category with its links; invalid ids create nothing', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin } = services(tx);
      const cropA = await insertCrop(tx);
      const cropB = await insertCrop(tx);
      const created = await admin.createSubActivity(adminScope(), 'land_prep', {
        key: 'land_prep.br258_edit_new',
        name: 'Br258 Edit New',
        sortOrder: 900,
        cropIds: [cropB, cropA, cropB],
      });
      expect(created).toMatchObject({ key: 'land_prep.br258_edit_new', categoryKey: 'land_prep', isActive: true, cropIds: [cropA, cropB].sort() });
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_sub_activity_crops WHERE sub_activity_key = $1', ['land_prep.br258_edit_new'])).toBe(2);

      const open = await admin.createSubActivity(adminScope(), 'land_prep', { key: 'land_prep.br258_edit_open', name: 'Br258 Edit Open', sortOrder: 901 });
      expect(open.cropIds).toEqual([]);

      const error = await rejection(
        admin.createSubActivity(adminScope(), 'land_prep', { key: 'land_prep.br258_edit_bad', name: 'Bad', sortOrder: 902, cropIds: [cropA, newId()] }),
      );
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.errors).toHaveProperty(['body.cropIds']);
      expect(await count(tx, `SELECT count(*)::int AS n FROM diary_sub_activities WHERE key = 'land_prep.br258_edit_bad'`)).toBe(0);
    });
  });

  it('BR-258l: editing an activity\'s cropIds changes what a farmer entry is allowed', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const { admin, farmer } = services(tx);
      const beans = await insertCrop(tx);
      const carrot = await insertCrop(tx);
      const fx = await insertFarmerWithPlot(tx);
      const beansPlot = await plantFarmCrop(tx, fx.farmerId, beans);
      const carrotPlot = await plantFarmCrop(tx, fx.farmerId, carrot);
      const { name, key } = freshName();
      await admin.createActivities(adminScope(), { category: { name }, activities: [{ name: 'Flexible' }], cropIds: [] });
      const sub = `${key}.flexible`;
      const scope = farmerScopeOf(fx.farmerId, fx.userId);
      const entry = (plotId: string) =>
        farmer.createEntry(scope, { plotId, categoryKey: key, subActivityKey: sub, minutes: 30, activityFields: {}, workers: [] });

      await entry(carrotPlot.plotId); // unlinked: accepted for carrot

      await admin.updateSubActivity(adminScope(), sub, { cropIds: [beans] });
      const refused = await rejection(entry(carrotPlot.plotId));
      expect(refused.code).toBe('VALIDATION_FAILED');
      expect(refused.status).toBe(422);
      expect(refused.errors).toHaveProperty(['body.subActivityKey']);
      await entry(beansPlot.plotId);

      await admin.updateSubActivity(adminScope(), sub, { cropIds: [carrot] });
      await entry(carrotPlot.plotId);
      expect((await rejection(entry(beansPlot.plotId))).status).toBe(422);

      await admin.updateSubActivity(adminScope(), sub, { cropIds: [] });
      await entry(beansPlot.plotId);
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_entries WHERE farmer_id = $1', [fx.farmerId])).toBe(4);
    });
  });

  it('BR-258g: the audit rows are written in the same transaction, and a failure after the writes leaves no category, activity, link or audit row', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await ensureStandardUsers(tx, 'userSuperAdmin');
      const crop = await insertCrop(tx);
      const audits = () => count(tx, `SELECT count(*)::int AS n FROM audit_log WHERE action_code LIKE 'diary_taxonomy.%'`);
      const before = await audits();

      const ok = freshName();
      await services(tx).admin.createActivities(adminScope(), { category: { name: ok.name }, activities: [{ name: 'A' }, { name: 'B' }], cropIds: [crop] });
      expect(await audits()).toBe(before + 3); // category + two activities
      const rows = await tx.query<{ action_code: string; actor_id: string }>(
        `SELECT action_code, actor_id FROM audit_log WHERE action_code LIKE 'diary_taxonomy.%' ORDER BY created_at DESC, id DESC LIMIT 3`,
      );
      expect(rows.rows.map((r) => r.action_code).sort()).toEqual([
        'diary_taxonomy.category.create',
        'diary_taxonomy.sub_activity.create',
        'diary_taxonomy.sub_activity.create',
      ]);
      expect(rows.rows.every((r) => r.actor_id === IDS.userSuperAdmin)).toBe(true);

      // Forced failure AFTER the category, activities and audit rows are written: all of it rolls back.
      const failing: FarmDiaryRepo = {
        ...farmDiaryRepo,
        async insertSubActivityCrops() {
          throw new Error('forced failure after the writes');
        },
      };
      const bad = freshName();
      await expect(
        services(tx, failing).admin.createActivities(adminScope(), { category: { name: bad.name }, activities: [{ name: 'A' }], cropIds: [crop] }),
      ).rejects.toThrow('forced failure');
      expect(await audits()).toBe(before + 3);
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_activity_categories WHERE key = $1', [bad.key])).toBe(0);
      expect(await count(tx, 'SELECT count(*)::int AS n FROM diary_sub_activities WHERE category_key = $1', [bad.key])).toBe(0);
    });
  });

  it('BR-258h: over HTTP a FARMER and a CUSTOMER get 403 and a Farmer Admin gets 403; an admin body error is 422 before any write', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const token = (role: RoleCode, extra: { customerId?: string; farmerId?: string } = {}): string =>
      signAccessToken({ sub: newId(), roles: [{ code: role }], customerId: extra.customerId ?? null, farmerId: extra.farmerId ?? null });
    const post = (t: string, body: unknown) =>
      request(app).post('/v1/admin/diary/activities').set('Authorization', `Bearer ${t}`).send(body as object);
    const body = { category: { name: 'Br258 Http' }, activities: [{ name: 'X' }] };

    expect((await post(token(RoleCode.FARMER, { farmerId: newId() }), body)).status).toBe(403);
    expect((await post(token(RoleCode.CUSTOMER, { customerId: newId() }), body)).status).toBe(403);
    expect((await post(token(RoleCode.FARMER_ADMIN), body)).status).toBe(403);
    const invalid = await post(token(RoleCode.SUPER_ADMIN), { ...body, activities: [] });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
  });

  it('BR-258i: the farmer taxonomy exposes exactly the old fields plus cropIds', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const { farmer } = services(tx);
      const fx = await insertFarmerWithPlot(tx);
      const taxonomy = await farmer.getTaxonomy(farmerScopeOf(fx.farmerId, fx.userId));
      expect(Object.keys(taxonomy)).toEqual(['categories']);
      expect(taxonomy.categories.length).toBeGreaterThan(0);
      for (const category of taxonomy.categories) {
        // BR-271 adds appliesTo to every category.
        expect(Object.keys(category).sort()).toEqual(['appliesTo', 'iconKey', 'isActive', 'key', 'name', 'nameTa', 'sortOrder', 'subActivities']);
        for (const sub of category.subActivities) {
          expect(Object.keys(sub).sort()).toEqual(['categoryKey', 'cropIds', 'isActive', 'key', 'name', 'nameTa', 'sortOrder']);
        }
      }
    });
  });
});
