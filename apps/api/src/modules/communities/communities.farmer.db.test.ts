/**
 * BR-270 against PostgreSQL: which communities and groups a farmer can see is decided in SQL, so
 * it is proved here through the real repo.
 *
 * The service tests run inside ONE transaction that is ROLLED BACK, so nothing is committed. The
 * HTTP tests cannot share that transaction (the app uses the pool), so they commit a small
 * fixture in beforeAll and delete it in afterAll; requireTestDatabaseName refuses to do that in
 * a database whose name does not contain "test".
 */
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { insertFarmerWithPlot, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { learningHubRepo } from '../learning-hub/learning-hub.repo.js';
import { z } from 'zod';
import { learningGroupResponse } from '../learning-hub/learning-hub.schema.js';
import { createLearningHubService } from '../learning-hub/learning-hub.service.js';
import { farmerCommunitiesRepo } from './communities.repo.js';
import { farmerCommunitiesListResponse, farmerCommunityDetailResponse } from './communities.schema.js';
import { FarmerCommunitiesService } from './communities.service.js';

let ready = false;

const learningGroupsListResponse = z.object({ items: z.array(learningGroupResponse), total: z.number(), page: z.number(), limit: z.number() });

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

async function insertCommunity(
  db: Executor,
  name: string,
  opts: { archived?: boolean; deleted?: boolean } = {},
): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO communities (name, description, category, rules, is_archived, archived_at, deleted_at)
     VALUES ($1, $2, 'Vegetables', 'internal moderation rules', $3, CASE WHEN $3 THEN now() END, CASE WHEN $4 THEN now() END)
     RETURNING id`,
    [name, `${name} description`, opts.archived ?? false, opts.deleted ?? false],
  );
  return res.rows[0]!.id;
}

async function insertGroup(db: Executor, name: string, communityId: string | null, opts: { archived?: boolean } = {}): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO learning_groups (name, description, category, community_id, archived_at)
     VALUES ($1, 'group description', 'Vegetables', $2, CASE WHEN $3 THEN now() END)
     RETURNING id`,
    [name, communityId, opts.archived ?? false],
  );
  return res.rows[0]!.id;
}

async function join(db: Executor, groupId: string, farmerId: string): Promise<void> {
  await db.query(`INSERT INTO learning_group_memberships (group_id, farmer_id) VALUES ($1, $2)`, [groupId, farmerId]);
}

/** Every page of the farmer list (other suites may have left communities behind). */
async function allVisible(service: FarmerCommunitiesService, farmerId: string | undefined) {
  const items = [];
  for (let page = 1; ; page++) {
    const res = await service.listCommunities({ page, limit: 100 }, farmerId);
    items.push(...res.items);
    if (page * 100 >= res.total) return { items, total: res.total };
  }
}

async function expectNotFound(p: Promise<unknown>): Promise<void> {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe('NOT_FOUND');
  expect((err as AppError).status).toBe(404);
}

describeIfDatabase('Farmer communities against PostgreSQL (BR-270)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables('communities', 'learning_groups', 'learning_group_memberships', 'farmers');
  });

  it('BR-270: the list shows only active communities with a published group; counts and isMember are over published groups only', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f1 = await insertFarmerWithPlot(tx);
      const f2 = await insertFarmerWithPlot(tx);
      const f3 = await insertFarmerWithPlot(tx);

      const active = await insertCommunity(tx, `BR270 Active ${newId()}`);
      const g1 = await insertGroup(tx, 'BR270 Carrots', active);
      const g2 = await insertGroup(tx, 'BR270 Beans', active);
      const gOld = await insertGroup(tx, 'BR270 Old', active, { archived: true });
      await join(tx, g1, f1.farmerId);
      await join(tx, g2, f1.farmerId);
      await join(tx, g1, f2.farmerId);
      await join(tx, gOld, f3.farmerId); // only in an archived group: not a member, not counted

      const archived = await insertCommunity(tx, `BR270 Archived ${newId()}`, { archived: true });
      const gInArchived = await insertGroup(tx, 'BR270 In archived', archived);
      await join(tx, gInArchived, f1.farmerId);
      const deleted = await insertCommunity(tx, `BR270 Deleted ${newId()}`, { deleted: true });
      await insertGroup(tx, 'BR270 In deleted', deleted);
      const empty = await insertCommunity(tx, `BR270 Empty ${newId()}`);
      const onlyArchivedGroups = await insertCommunity(tx, `BR270 Only archived groups ${newId()}`);
      await insertGroup(tx, 'BR270 Withdrawn', onlyArchivedGroups, { archived: true });

      const service = new FarmerCommunitiesService({ db: tx, repo: farmerCommunitiesRepo });

      const forF1 = await allVisible(service, f1.farmerId);
      const ids = forF1.items.map((c) => c.id);
      expect(ids).toContain(active);
      for (const hidden of [archived, deleted, empty, onlyArchivedGroups]) expect(ids).not.toContain(hidden);
      expect(forF1.total).toBe(forF1.items.length);

      const item = forF1.items.find((c) => c.id === active)!;
      expect(item.groupCount).toBe(2);
      expect(item.memberCount).toBe(2);
      expect(item.isMember).toBe(true);
      expect(item.description).toContain('description');

      const forF2 = (await allVisible(service, f2.farmerId)).items.find((c) => c.id === active)!;
      expect(forF2.isMember).toBe(true);
      const forF3 = (await allVisible(service, f3.farmerId)).items.find((c) => c.id === active)!;
      expect(forF3.isMember).toBe(false);
      const noFarmer = (await allVisible(service, undefined)).items.find((c) => c.id === active)!;
      expect(noFarmer.isMember).toBe(false);
      expect(noFarmer.memberCount).toBe(2);

      const page = await service.listCommunities({ page: 1, limit: 20 }, f1.farmerId);
      expect(farmerCommunitiesListResponse.strict().safeParse(page).success).toBe(true);
    });
  });

  it('BR-270: the detail lists only published groups, in the farmer group list item shape, with isJoined; hidden communities are 404', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f1 = await insertFarmerWithPlot(tx);
      const name = `BR270 Detail ${newId()}`;
      const active = await insertCommunity(tx, name);
      const g1 = await insertGroup(tx, 'BR270 Carrots', active);
      const g2 = await insertGroup(tx, 'BR270 Beans', active);
      const gOld = await insertGroup(tx, 'BR270 Old', active, { archived: true });
      await join(tx, g1, f1.farmerId);

      const archived = await insertCommunity(tx, `BR270 Archived ${newId()}`, { archived: true });
      await insertGroup(tx, 'BR270 In archived', archived);
      const deleted = await insertCommunity(tx, `BR270 Deleted ${newId()}`, { deleted: true });
      await insertGroup(tx, 'BR270 In deleted', deleted);
      const empty = await insertCommunity(tx, `BR270 Empty ${newId()}`);
      const onlyArchivedGroups = await insertCommunity(tx, `BR270 Only archived ${newId()}`);
      await insertGroup(tx, 'BR270 Withdrawn', onlyArchivedGroups, { archived: true });

      const service = new FarmerCommunitiesService({ db: tx, repo: farmerCommunitiesRepo });
      const detail = await service.getCommunity(active, f1.farmerId);

      // pg hands timestamps back as Date; the wire form (what the schema describes) is JSON.
      const wire = farmerCommunityDetailResponse.strict().safeParse(JSON.parse(JSON.stringify(detail)));
      expect(wire.success, JSON.stringify(wire.error?.issues)).toBe(true);
      expect(detail).toMatchObject({ id: active, name, groupCount: 2, memberCount: 1, isMember: true });
      expect(detail.groups.map((g) => g.id).sort()).toEqual([g1, g2].sort());
      expect(detail.groups.map((g) => g.id)).not.toContain(gOld);
      expect(detail.groups.find((g) => g.id === g1)).toMatchObject({ isJoined: true, memberCount: 1, communityId: active, communityName: name });
      expect(detail.groups.find((g) => g.id === g2)).toMatchObject({ isJoined: false, memberCount: 0 });

      // Exactly the item the farmer group list returns for the same group.
      const hub = createLearningHubService({ repo: learningHubRepo, db: tx, runTx: async (fn) => fn(tx) });
      const listed = await hub.listGroups({ page: 1, limit: 20, q: 'BR270 Carrots' }, f1.farmerId);
      expect(detail.groups.find((g) => g.id === g1)).toEqual(listed.items.find((g) => g.id === g1));

      for (const hidden of [archived, deleted, empty, onlyArchivedGroups, newId()]) {
        await expectNotFound(service.getCommunity(hidden, f1.farmerId));
      }
    });
  });

  it('BR-270: the farmer group list and detail carry communityId and communityName (null for a standalone group or a community that is not active)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f1 = await insertFarmerWithPlot(tx);
      const tag = newId().slice(0, 8);
      const activeName = `BR270 Active ${tag}`;
      const active = await insertCommunity(tx, activeName);
      const archived = await insertCommunity(tx, `BR270 Archived ${tag}`, { archived: true });
      const deleted = await insertCommunity(tx, `BR270 Deleted ${tag}`, { deleted: true });
      const gActive = await insertGroup(tx, `BR270G ${tag} a`, active);
      const gArchived = await insertGroup(tx, `BR270G ${tag} b`, archived);
      const gDeleted = await insertGroup(tx, `BR270G ${tag} c`, deleted);
      const gAlone = await insertGroup(tx, `BR270G ${tag} d`, null);

      const hub = createLearningHubService({ repo: learningHubRepo, db: tx, runTx: async (fn) => fn(tx) });
      const list = await hub.listGroups({ page: 1, limit: 20, q: `BR270G ${tag}` }, f1.farmerId);
      const byId = new Map(list.items.map((g) => [g.id, g]));
      expect(byId.get(gActive)).toMatchObject({ communityId: active, communityName: activeName });
      expect(byId.get(gArchived)).toMatchObject({ communityId: archived, communityName: null });
      expect(byId.get(gDeleted)).toMatchObject({ communityId: deleted, communityName: null });
      expect(byId.get(gAlone)).toMatchObject({ communityId: null, communityName: null });

      expect(await hub.getFarmerGroup(f1.farmerId, gActive)).toMatchObject({ communityId: active, communityName: activeName });
      expect(await hub.getFarmerGroup(f1.farmerId, gAlone)).toMatchObject({ communityId: null, communityName: null });

      // The admin list keeps its shape.
      const admin = await hub.listAdminGroups({ page: 1, limit: 20, q: `BR270G ${tag}` });
      for (const g of admin.items) expect(g).not.toHaveProperty('communityName');
    });
  });

  it('BR-270: no response carries a member identity, farm or zone data', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      const f1 = await insertFarmerWithPlot(tx);
      const f2 = await insertFarmerWithPlot(tx);
      const active = await insertCommunity(tx, `BR270 Private ${newId()}`);
      const g1 = await insertGroup(tx, 'BR270 Private group', active);
      await join(tx, g1, f1.farmerId);
      await join(tx, g1, f2.farmerId);

      const service = new FarmerCommunitiesService({ db: tx, repo: farmerCommunitiesRepo });
      const body = JSON.stringify([await allVisible(service, f1.farmerId), await service.getCommunity(active, f1.farmerId)]);
      for (const secret of [f1.farmerId, f2.farmerId, f1.userId, f2.userId, f1.farmId, f2.plotId, 'Fixture Farmer', 'Fixture Farm', 'internal moderation rules']) {
        expect(body).not.toContain(secret);
      }
    });
  });
});

describeIfDatabase('Farmer communities over HTTP (BR-270)', () => {
  const app = createApp();
  const bearer = (role: RoleCode, farmerId: string | null = null) => ({
    Authorization: `Bearer ${signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: role }], farmerId, customerId: null })}`,
  });
  const farmerId = newId(); // no farmers row is needed: only the membership flags read it
  const fixture = { active: '', archived: '', groupActive: '', groupArchived: '' };
  let httpReady = false;

  beforeAll(async () => {
    httpReady = await requireDatabaseTables('communities', 'learning_groups');
    if (!httpReady) return;
    await requireTestDatabaseName(pool);
    fixture.active = await insertCommunity(pool, `BR270 HTTP Active ${newId()}`);
    fixture.archived = await insertCommunity(pool, `BR270 HTTP Archived ${newId()}`, { archived: true });
    fixture.groupActive = await insertGroup(pool, `BR270 HTTP group ${newId()}`, fixture.active);
    fixture.groupArchived = await insertGroup(pool, `BR270 HTTP group ${newId()}`, fixture.archived);
  });

  afterAll(async () => {
    if (!httpReady) return;
    await pool.query(`DELETE FROM learning_groups WHERE id = ANY($1::uuid[])`, [[fixture.groupActive, fixture.groupArchived].filter(Boolean)]);
    await pool.query(`DELETE FROM communities WHERE id = ANY($1::uuid[])`, [[fixture.active, fixture.archived].filter(Boolean)]);
  });

  async function farmerListAll(): Promise<Array<{ id: string }>> {
    const items: Array<{ id: string }> = [];
    for (let page = 1; ; page++) {
      const res = await request(app).get(`/v1/farmers/me/learning/communities?page=${page}&limit=100`).set(bearer(RoleCode.FARMER, farmerId));
      expect(res.status).toBe(200);
      expect(farmerCommunitiesListResponse.strict().safeParse(res.body).success).toBe(true);
      items.push(...(res.body.items as Array<{ id: string }>));
      if (page * 100 >= (res.body.total as number)) return items;
    }
  }

  it('BR-270: a farmer sees the active community and never the archived one (list absent, detail 404 not 403)', async (ctx) => {
    if (!httpReady) ctx.skip();
    const ids = (await farmerListAll()).map((c) => c.id);
    expect(ids).toContain(fixture.active);
    expect(ids).not.toContain(fixture.archived);

    const ok = await request(app).get(`/v1/farmers/me/learning/communities/${fixture.active}`).set(bearer(RoleCode.FARMER, farmerId));
    expect(ok.status).toBe(200);
    expect(farmerCommunityDetailResponse.strict().safeParse(ok.body).success).toBe(true);
    expect(ok.body.groups.map((g: { id: string }) => g.id)).toEqual([fixture.groupActive]);
    expect(ok.body.groups[0]).toMatchObject({ isJoined: false, communityId: fixture.active });

    const hidden = await request(app).get(`/v1/farmers/me/learning/communities/${fixture.archived}`).set(bearer(RoleCode.FARMER, farmerId));
    expect(hidden.status).toBe(404);
    expect(hidden.body.code).toBe('NOT_FOUND');

    const unknown = await request(app).get(`/v1/farmers/me/learning/communities/${newId()}`).set(bearer(RoleCode.FARMER, farmerId));
    expect(unknown.status).toBe(404);
    const bad = await request(app).get('/v1/farmers/me/learning/communities/not-a-uuid').set(bearer(RoleCode.FARMER, farmerId));
    expect(bad.status).toBe(422);
  });

  it('BR-270: the farmer group list carries the community name of an active community and null for an archived one', async (ctx) => {
    if (!httpReady) ctx.skip();
    const res = await request(app).get('/v1/farmers/me/learning/groups?q=BR270%20HTTP%20group&limit=100').set(bearer(RoleCode.FARMER, farmerId));
    expect(res.status).toBe(200);
    expect(learningGroupsListResponse.safeParse(res.body).success).toBe(true);
    const byId = new Map((res.body.items as Array<{ id: string; communityName: string | null }>).map((g) => [g.id, g]));
    expect(byId.get(fixture.groupActive)?.communityName).toMatch(/^BR270 HTTP Active/);
    expect(byId.get(fixture.groupArchived)?.communityName).toBeNull();
  });

  it('BR-270: the admin community listing is unchanged (archived still listed with the admin shape; farmers still 403 there)', async (ctx) => {
    if (!httpReady) ctx.skip();
    const res = await request(app).get('/v1/admin/communities?isArchived=true&limit=100&q=BR270%20HTTP%20Archived').set(bearer(RoleCode.SUPER_ADMIN));
    expect(res.status).toBe(200);
    const row = (res.body.items as Array<Record<string, unknown>>).find((c) => c['id'] === fixture.archived);
    expect(row).toMatchObject({ isArchived: true, category: 'Vegetables', groupCount: 1 });
    expect(row).toHaveProperty('rules');

    const asFarmer = await request(app).get('/v1/admin/communities').set(bearer(RoleCode.FARMER, farmerId));
    expect(asFarmer.status).toBe(403);
  });

  it('BR-270: the farmer endpoints need farmer.learning.view (401 without a token, 403 for a customer or warehouse admin)', async (ctx) => {
    if (!httpReady) ctx.skip();
    expect((await request(app).get('/v1/farmers/me/learning/communities')).status).toBe(401);
    for (const role of [RoleCode.CUSTOMER, RoleCode.MAIN_WH_ADMIN, RoleCode.SUB_WH_ADMIN]) {
      const res = await request(app).get('/v1/farmers/me/learning/communities').set(bearer(role));
      expect(res.status, role).toBe(403);
      const detail = await request(app).get(`/v1/farmers/me/learning/communities/${fixture.active}`).set(bearer(role));
      expect(detail.status, role).toBe(403);
    }
  });
});
