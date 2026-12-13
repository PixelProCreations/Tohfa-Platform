/**
 * BR-269 against PostgreSQL + the real HTTP app: an admin signs ARTICLE_IMAGE uploads, PUTs the
 * bytes, and sets / reorders / replaces / clears the cover and extra photos of a learning
 * article; admins and farmers are served signed URLs; a farmer never reaches the photos of an
 * unpublished article; deleting an article cascades its photo rows.
 *
 * These tests go through HTTP, so their writes commit (learning_articles rows titled `BR-269 ...`,
 * their photo rows, uploads rows and audit rows). The articles and the stored files are removed
 * in afterAll (the photo rows cascade); uploads and audit_log rows stay (audit_log is append-only
 * by design). Needs a migrated + seeded `*_test` database with migration 0232.
 */
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { learningArticleResponse, learningArticleSummaryResponse } from './learning-hub.schema.js';

const app = createApp();
const bearer = (sub: string, roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>, extra: { farmerId?: string; customerId?: string } = {}) => ({
  Authorization: `Bearer ${signAccessToken({ sub, roles, farmerId: extra.farmerId ?? null, customerId: extra.customerId ?? null })}`,
});
const superAdmin = bearer(IDS.userSuperAdmin, [{ code: RoleCode.SUPER_ADMIN }]);
const tohfaAdmin = bearer(IDS.userTohfaAdmin, [{ code: RoleCode.TOHFA_ADMIN }]);
const farmer = bearer(IDS.userFarmer, [{ code: RoleCode.FARMER }], { farmerId: IDS.farmer });

let ready = false;
const createdArticleIds: string[] = [];
const storedKeys: string[] = [];

const articleBody = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  content: 'Photos of a terrace mulching demo.',
  readTime: '3 min',
  author: 'Agronomy team',
  tag: 'Soil',
  language: 'en',
  isPublished: true,
  ...extra,
});

async function jpeg(withExif: boolean): Promise<Buffer> {
  const img = sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 30, g: 120, b: 60 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'GPS 11.35, 76.79' } } }) : img).jpeg().toBuffer();
}

/** sign -> (optionally) PUT, as the mobile admin does. Returns the upload id and key. */
async function upload(
  auth: Record<string, string>,
  opts: { purpose?: string; put?: boolean; withExif?: boolean } = {},
): Promise<{ id: string; storageKey: string }> {
  const bytes = await jpeg(opts.withExif ?? false);
  const signed = await request(app)
    .post('/v1/uploads/sign')
    .set(auth)
    .send({ purpose: opts.purpose ?? 'ARTICLE_IMAGE', contentType: 'image/jpeg', sizeBytes: bytes.length, fileName: 'photo.jpg' });
  expect(signed.status).toBe(201);
  storedKeys.push(signed.body.storageKey as string);
  if (opts.put !== false) {
    const put = await request(app).put(`/v1/uploads/mock/${signed.body.storageKey as string}`).set('Content-Type', 'image/jpeg').send(bytes);
    expect(put.status).toBe(201);
  }
  return { id: signed.body.id as string, storageKey: signed.body.storageKey as string };
}

async function photoRows(articleId: string): Promise<Array<{ upload_id: string; sort_order: number; is_cover: boolean }>> {
  return (
    await pool.query<{ upload_id: string; sort_order: number; is_cover: boolean }>(
      'SELECT upload_id, sort_order, is_cover FROM learning_article_images WHERE article_id = $1 ORDER BY sort_order',
      [articleId],
    )
  ).rows;
}

function readPath(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}

beforeAll(async () => {
  ready = await requireDatabaseTables('learning_articles', 'learning_article_images', 'uploads', 'audit_log');
  if (!ready) return;
  await requireTestDatabaseName(pool);
  await ensureStandardUsers(pool, 'userSuperAdmin', 'userTohfaAdmin');
});

afterAll(async () => {
  if (createdArticleIds.length > 0) {
    await pool.query('DELETE FROM learning_articles WHERE id = ANY($1::uuid[])', [createdArticleIds]).catch(() => undefined);
  }
  for (const key of storedKeys) await defaultBlobStorage.delete(key).catch(() => undefined);
});

describeIfDatabase('BR-269 learning article photos (PostgreSQL + HTTP)', () => {
  it('BR-269i: migration 0232 enforces one cover per article, unique positions and uploads, and cascades on article delete', async (ctx) => {
    if (!ready) ctx.skip();
    const cols = await pool.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'learning_article_images' ORDER BY ordinal_position`,
    );
    expect(cols.rows.map((c) => c.column_name)).toEqual(['id', 'article_id', 'upload_id', 'sort_order', 'is_cover', 'created_at']);
    expect(cols.rows.every((c) => c.is_nullable === 'NO')).toBe(true);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const art = (await client.query<{ id: string }>(
        `INSERT INTO learning_articles (title, content, read_time, author, tag, language, is_published)
         VALUES ('BR-269 schema', 'x', '1 min', 'a', 't', 'en', false) RETURNING id`,
      )).rows[0]!.id;
      const ups: string[] = [];
      for (let i = 0; i < 3; i++) {
        ups.push((await client.query<{ id: string }>(
          `INSERT INTO uploads (storage_key, bucket, mime_type, size_bytes) VALUES ($1, 'test', 'image/jpeg', 10) RETURNING id`,
          [`article_image/${newId()}.jpg`],
        )).rows[0]!.id);
      }
      const insert = (upload: string, sort: number, cover: boolean) =>
        client.query('INSERT INTO learning_article_images (article_id, upload_id, sort_order, is_cover) VALUES ($1, $2, $3, $4)', [art, upload, sort, cover]);
      await insert(ups[0]!, 0, true);
      await insert(ups[1]!, 1, false);
      const refused = async (fn: () => Promise<unknown>, code: string) => {
        await client.query('SAVEPOINT s');
        await expect(fn()).rejects.toMatchObject({ code });
        await client.query('ROLLBACK TO SAVEPOINT s');
      };
      await refused(() => insert(ups[2]!, 2, true), '23505'); // a second cover
      await refused(() => insert(ups[2]!, 1, false), '23505'); // same position
      await refused(() => insert(ups[1]!, 3, false), '23505'); // same upload twice
      await refused(() => insert(ups[2]!, -1, false), '23514'); // negative position
      await refused(() => insert(newId(), 4, false), '23503'); // unknown upload

      await client.query('DELETE FROM learning_articles WHERE id = $1', [art]);
      expect((await client.query('SELECT 1 FROM learning_article_images WHERE article_id = $1', [art])).rowCount).toBe(0);
      // The uploads themselves are left alone by the cascade.
      expect((await client.query('SELECT 1 FROM uploads WHERE id = ANY($1::uuid[])', [ups])).rowCount).toBe(3);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('BR-269j: sign -> PUT -> create -> reorder -> clear over HTTP; signed URLs serve EXIF-free bytes; audited by upload id', async (ctx) => {
    if (!ready) ctx.skip();
    const cover = await upload(tohfaAdmin, { withExif: true });
    expect(cover.storageKey).toMatch(/^article_image\//);
    const p1 = await upload(tohfaAdmin);
    const p2 = await upload(tohfaAdmin);

    const created = await request(app)
      .post('/v1/admin/learning/articles')
      .set(tohfaAdmin)
      .send(articleBody(`BR-269 ${newId().slice(0, 8)}`, { coverImageUploadId: cover.id, imageUploadIds: [p1.id, p2.id] }));
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    createdArticleIds.push(id);
    expect(learningArticleResponse.safeParse(created.body).success).toBe(true);
    expect(new URL(created.body.coverImageUrl as string).pathname).toBe(`/storage/${cover.storageKey}`);
    expect(created.body.images.map((i: { id: string }) => i.id)).toEqual([p1.id, p2.id]);
    expect(created.body.images.map((i: { sortOrder: number }) => i.sortOrder)).toEqual([0, 1]);
    expect(await photoRows(id)).toEqual([
      { upload_id: cover.id, sort_order: 0, is_cover: true },
      { upload_id: p1.id, sort_order: 1, is_cover: false },
      { upload_id: p2.id, sort_order: 2, is_cover: false },
    ]);
    for (const k of [cover.storageKey, p1.storageKey, p2.storageKey]) expect(JSON.stringify(created.body)).not.toContain(`"${k}"`);

    // The cover URL serves the image, EXIF-free (BR-16), privately; the bare key is not a way in.
    const served = await request(app).get(readPath(created.body.coverImageUrl as string)).buffer(true);
    expect(served.status).toBe(200);
    expect(served.headers['cache-control']).toBe('private, no-store');
    expect((await sharp(served.body as Buffer).metadata()).exif).toBeUndefined();
    expect((await request(app).get(`/storage/${cover.storageKey}`)).status).toBe(404);

    const createAudit = await pool.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE entity_id = $1 AND action_code = 'learning.article.create'`,
      [id],
    );
    expect(createAudit.rows).toHaveLength(1);
    expect(createAudit.rows[0]!.after['coverImageUploadId']).toBe(cover.id);
    expect(createAudit.rows[0]!.after['imageUploadIds']).toEqual([p1.id, p2.id]);
    expect(JSON.stringify(createAudit.rows[0]!.after)).not.toContain('/storage/');

    // Another admin reorders (photos already on the article need not be theirs) and adds their own.
    const p3 = await upload(superAdmin);
    const reordered = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(superAdmin).send({ imageUploadIds: [p3.id, p2.id, p1.id] });
    expect(reordered.status).toBe(200);
    expect(reordered.body.images.map((i: { id: string }) => i.id)).toEqual([p3.id, p2.id, p1.id]);
    expect(new URL(reordered.body.coverImageUrl as string).pathname).toBe(`/storage/${cover.storageKey}`);
    const updAudit = await pool.query<{ before: Record<string, unknown>; after: Record<string, unknown>; changed_fields: string[] }>(
      `SELECT before, after, changed_fields FROM audit_log WHERE entity_id = $1 AND action_code = 'learning.article.update' ORDER BY created_at DESC LIMIT 1`,
      [id],
    );
    expect(updAudit.rows[0]!.before['imageUploadIds']).toEqual([p1.id, p2.id]);
    expect(updAudit.rows[0]!.after['imageUploadIds']).toEqual([p3.id, p2.id, p1.id]);
    expect(updAudit.rows[0]!.changed_fields).toContain('imageUploadIds');

    // A title-only PATCH leaves the photos.
    const renamed = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(superAdmin).send({ title: 'BR-269 renamed' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.images).toHaveLength(3);
    expect(renamed.body.coverImageUrl).not.toBeNull();

    // Clear the cover, then the extras.
    const noCover = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(superAdmin).send({ coverImageUploadId: null });
    expect(noCover.status).toBe(200);
    expect(noCover.body.coverImageUrl).toBeNull();
    expect(noCover.body.images).toHaveLength(3);
    const cleared = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(superAdmin).send({ imageUploadIds: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.images).toEqual([]);
    expect(await photoRows(id)).toEqual([]);
    // The uploaded files are not deleted by the request.
    expect(await defaultBlobStorage.download(p1.storageKey)).not.toBeNull();

    // Once removed, a photo is no longer "on the article": re-attaching it is a new attach, so
    // only its uploader may do it.
    const notTheirs = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(superAdmin).send({ coverImageUploadId: p1.id });
    expect(notTheirs.status).toBe(422);

    // Deleting the article cascades the photo rows (and keeps the uploads rows).
    const withPhoto = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(tohfaAdmin).send({ coverImageUploadId: p1.id });
    expect(withPhoto.status).toBe(200);
    expect(await photoRows(id)).toHaveLength(1);
    expect((await request(app).delete(`/v1/admin/learning/articles/${id}`).set(superAdmin)).status).toBe(204);
    expect(await photoRows(id)).toEqual([]);
    expect((await pool.query('SELECT 1 FROM uploads WHERE id = $1', [p1.id])).rowCount).toBe(1);
  });

  it("BR-269k: over HTTP a foreign, wrong-purpose, never-PUT or unknown upload, 7 extras, a repeated extra or cover-as-extra is 422 and nothing changes", async (ctx) => {
    if (!ready) ctx.skip();
    const created = await request(app).post('/v1/admin/learning/articles').set(tohfaAdmin).send(articleBody(`BR-269 ${newId().slice(0, 8)}`));
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    createdArticleIds.push(id);
    expect(created.body.coverImageUrl).toBeNull();
    expect(created.body.images).toEqual([]);

    const foreign = await upload(superAdmin);
    const cropImage = await upload(tohfaAdmin, { purpose: 'CROP_IMAGE' });
    const neverPut = await upload(tohfaAdmin, { put: false });
    for (const bad of [foreign.id, cropImage.id, neverPut.id, newId()]) {
      const coverRes = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(tohfaAdmin).send({ coverImageUploadId: bad });
      expect(coverRes.status).toBe(422);
      expect(coverRes.body.code).toBe('VALIDATION_FAILED');
      expect(coverRes.body.errors).toHaveProperty(['body.coverImageUploadId']);
      const extraRes = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(tohfaAdmin).send({ imageUploadIds: [bad] });
      expect(extraRes.status).toBe(422);
      expect(extraRes.body.errors).toHaveProperty(['body.imageUploadIds']);
    }
    const own = await upload(tohfaAdmin);
    const seven = Array.from({ length: 7 }, () => newId());
    for (const body of [{ imageUploadIds: seven }, { imageUploadIds: [own.id, own.id] }, { coverImageUploadId: own.id, imageUploadIds: [own.id] }]) {
      const res = await request(app).patch(`/v1/admin/learning/articles/${id}`).set(tohfaAdmin).send(body);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect(await photoRows(id)).toEqual([]);
    expect((await pool.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action_code = 'learning.article.update'`, [id])).rowCount).toBe(0);

    // On create, a refused photo leaves no article behind.
    const title = `BR-269 refused ${newId().slice(0, 8)}`;
    const refused = await request(app).post('/v1/admin/learning/articles').set(tohfaAdmin).send(articleBody(title, { coverImageUploadId: foreign.id }));
    expect(refused.status).toBe(422);
    expect((await pool.query('SELECT 1 FROM learning_articles WHERE title = $1', [title])).rowCount).toBe(0);
  });

  it('BR-269l: farmers get the photos of published articles (list + detail, signed); an unpublished article and its photos are unreachable', async (ctx) => {
    if (!ready) ctx.skip();
    const cover = await upload(tohfaAdmin);
    const extra = await upload(tohfaAdmin);
    const pub = await request(app)
      .post('/v1/admin/learning/articles')
      .set(tohfaAdmin)
      .send(articleBody(`BR-269 pub ${newId().slice(0, 8)}`, { coverImageUploadId: cover.id, imageUploadIds: [extra.id] }));
    expect(pub.status).toBe(201);
    createdArticleIds.push(pub.body.id as string);

    const hiddenCover = await upload(tohfaAdmin);
    const hiddenExtra = await upload(tohfaAdmin);
    const draft = await request(app)
      .post('/v1/admin/learning/articles')
      .set(tohfaAdmin)
      .send(articleBody(`BR-269 draft ${newId().slice(0, 8)}`, { isPublished: false, coverImageUploadId: hiddenCover.id, imageUploadIds: [hiddenExtra.id] }));
    expect(draft.status).toBe(201);
    createdArticleIds.push(draft.body.id as string);

    const list = await request(app).get('/v1/farmers/me/learning/articles?limit=100').set(farmer);
    expect(list.status).toBe(200);
    for (const item of list.body.items) expect(learningArticleSummaryResponse.safeParse(item).success).toBe(true);
    const mine = list.body.items.find((i: { id: string }) => i.id === pub.body.id);
    expect(new URL(mine.coverImageUrl as string).pathname).toBe(`/storage/${cover.storageKey}`);
    expect(mine.images.map((i: { id: string }) => i.id)).toEqual([extra.id]);
    expect(new URL(mine.images[0].url as string).searchParams.get('sig')).toMatch(/^[0-9a-f]{64}$/);

    const detail = await request(app).get(`/v1/farmers/me/learning/articles/${pub.body.id as string}`).set(farmer);
    expect(detail.status).toBe(200);
    expect(learningArticleResponse.safeParse(detail.body).success).toBe(true);
    expect(new URL(detail.body.images[0].url as string).pathname).toBe(`/storage/${extra.storageKey}`);

    const listJson = JSON.stringify(list.body);
    for (const leak of [draft.body.id as string, hiddenCover.id, hiddenExtra.id, hiddenCover.storageKey, hiddenExtra.storageKey]) {
      expect(listJson).not.toContain(leak);
    }
    expect((await request(app).get(`/v1/farmers/me/learning/articles/${draft.body.id as string}`).set(farmer)).status).toBe(404);

    // Unpublishing the published one hides its photos from farmers too.
    const unpub = await request(app).patch(`/v1/admin/learning/articles/${pub.body.id as string}`).set(tohfaAdmin).send({ isPublished: false });
    expect(unpub.status).toBe(200);
    expect((await request(app).get(`/v1/farmers/me/learning/articles/${pub.body.id as string}`).set(farmer)).status).toBe(404);
    expect(JSON.stringify((await request(app).get('/v1/farmers/me/learning/articles?limit=100').set(farmer)).body)).not.toContain(cover.storageKey);

    // Admin reads still carry them.
    const adminDetail = await request(app).get(`/v1/admin/learning/articles/${draft.body.id as string}`).set(tohfaAdmin);
    expect(adminDetail.status).toBe(200);
    expect(new URL(adminDetail.body.coverImageUrl as string).pathname).toBe(`/storage/${hiddenCover.storageKey}`);
    const adminList = await request(app).get('/v1/admin/learning/articles?limit=100').set(tohfaAdmin);
    expect(adminList.status).toBe(200);
    expect(adminList.body.items.find((i: { id: string }) => i.id === draft.body.id).images.map((i: { id: string }) => i.id)).toEqual([hiddenExtra.id]);
  });

  it('BR-269m: only learning.admin.manage holders sign ARTICLE_IMAGE or set article photos; a PDF ARTICLE_IMAGE is 422', async (ctx) => {
    if (!ready) ctx.skip();
    const others = [
      farmer,
      bearer(newId(), [{ code: RoleCode.CUSTOMER }], { customerId: IDS.customer }),
      bearer(newId(), [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      bearer(newId(), [{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }]),
    ];
    for (const auth of others) {
      const signed = await request(app).post('/v1/uploads/sign').set(auth).send({ purpose: 'ARTICLE_IMAGE', contentType: 'image/jpeg', sizeBytes: 100 });
      expect(signed.status).toBe(403);
      const created = await request(app).post('/v1/admin/learning/articles').set(auth).send(articleBody('BR-269 nope', { imageUploadIds: [newId()] }));
      expect(created.status).toBe(403);
    }
    const pdf = await request(app).post('/v1/uploads/sign').set(tohfaAdmin).send({ purpose: 'ARTICLE_IMAGE', contentType: 'application/pdf', sizeBytes: 100 });
    expect(pdf.status).toBe(422);
    expect(pdf.body.errors).toHaveProperty(['body.contentType']);
  });
});
