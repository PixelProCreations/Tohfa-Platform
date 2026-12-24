/**
 * BR-269 (unit): a learning article carries ONE optional cover photo plus up to six more,
 * uploaded by an admin (purpose ARTICLE_IMAGE) and served to admins and farmers as short-lived
 * signed URLs. Service-level, against fakes: no database, an in-memory blob storage.
 *
 * The PostgreSQL + HTTP half (sign -> PUT -> create -> read; cascade; farmer visibility) is
 * learning-hub.article-images.db.test.ts.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aFarmer, anActor, aScope, IDS, newId } from '../../test/factories.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { ArticleImageRow, ArticleRow, LearningHubRepo } from './learning-hub.repo.js';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  createArticleBody,
  learningArticleResponse,
  learningArticleSummaryResponse,
  updateArticleBody,
  type CreateArticleBody,
} from './learning-hub.schema.js';
import { createLearningHubService } from './learning-hub.service.js';

const ADMIN = IDS.userTohfaAdmin;
const OTHER_ADMIN = IDS.userSuperAdmin;

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'learning.admin.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: ADMIN,
});
const otherAdminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'learning.admin.manage',
  roleCode: RoleCode.SUPER_ADMIN,
  userId: OTHER_ADMIN,
});

async function realJpeg(withExif = false): Promise<Buffer> {
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 140, b: 60 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'GPS 11.35, 76.79' } } }) : img)
    .jpeg()
    .toBuffer();
}

const baseBody: CreateArticleBody = {
  title: 'Mulching on terraces',
  content: 'Why and how to mulch on a slope.',
  readTime: '4 min',
  author: 'Agronomy team',
  tag: 'Soil',
  language: 'en',
  isPublished: true,
};

/**
 * An in-memory article store with the photo table beside it. Mirrors the real repo's read rule:
 * an article row carries its photos (`images`, joined to uploads for the storage key) on every
 * read, and `publishedOnly` hides unpublished articles (and so their photos) entirely.
 */
function fakeRepo(uploads: Map<string, UploadRow>) {
  const articles = new Map<string, ArticleRow>();
  const photos = new Map<string, Array<{ uploadId: string; sortOrder: number; isCover: boolean }>>();
  const calls: string[] = [];

  const imagesOf = (articleId: string): ArticleImageRow[] =>
    (photos.get(articleId) ?? [])
      .map((p) => ({ ...p, storageKey: uploads.get(p.uploadId)!.storage_key }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  const withImages = (row: ArticleRow): ArticleRow => ({ ...row, crops: [], images: imagesOf(row.id) });

  const repo: Partial<LearningHubRepo> = {
    async findArticles(_db, { publishedOnly = true }) {
      calls.push('findArticles');
      const rows = [...articles.values()]
        .filter((a) => !publishedOnly || a.is_published)
        .map((a) => {
          const { content: _c, ...summary } = withImages(a);
          return summary;
        });
      return { rows, total: rows.length };
    },
    async findArticleById(_db, id, publishedOnly = true) {
      calls.push('findArticleById');
      const a = articles.get(id);
      if (a === undefined || (publishedOnly && !a.is_published)) return null;
      return withImages(a);
    },
    async createArticle(_db, body) {
      calls.push('createArticle');
      const row: ArticleRow = {
        id: newId(),
        title: body.title,
        content: body.content,
        snippet: body.snippet ?? null,
        read_time: body.readTime,
        author: body.author,
        tag: body.tag,
        language: body.language,
        is_published: body.isPublished,
        review_status: 'NOT_SUBMITTED',
        created_at: '2026-12-09T00:00:00.000Z',
        updated_at: '2026-12-09T00:00:00.000Z',
      };
      articles.set(row.id, row);
      return withImages(row);
    },
    async updateArticle(_db, id, patch) {
      calls.push('updateArticle');
      const a = articles.get(id);
      if (a === undefined) return null;
      const next: ArticleRow = {
        ...a,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.isPublished !== undefined ? { is_published: patch.isPublished } : {}),
      };
      articles.set(id, next);
      return withImages(next);
    },
    async replaceArticleCrops() {
      return [];
    },
    async replaceArticleImages(_db, articleId, set) {
      calls.push('replaceArticleImages');
      const rows: Array<{ uploadId: string; sortOrder: number; isCover: boolean }> = [];
      if (set.coverUploadId !== null) rows.push({ uploadId: set.coverUploadId, sortOrder: 0, isCover: true });
      set.extraUploadIds.forEach((uploadId, i) => rows.push({ uploadId, sortOrder: i + 1, isCover: false }));
      photos.set(articleId, rows);
      return imagesOf(articleId);
    },
  };
  return { articles, photos, calls, repo: repo as LearningHubRepo };
}

function setup() {
  const storage = new InMemoryBlobStorage('http://api.test');
  const deletes: string[] = [];
  const origDelete = storage.delete.bind(storage);
  storage.delete = async (key: string) => {
    deletes.push(key);
    return origDelete(key);
  };
  const uploads = new Map<string, UploadRow>();
  const uploadsFake: Pick<UploadsRepo, 'findById'> = { findById: async (_db, id) => uploads.get(id) ?? null };
  const data = fakeRepo(uploads);
  const audits: unknown[][] = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[] = []) => {
      if (text.includes('INSERT INTO audit_log')) audits.push(params);
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  const service = createLearningHubService({
    repo: data.repo,
    db: tx,
    runTx: async (fn) => fn(tx),
    storage,
    imageStorage: storage,
    uploads: uploadsFake,
  });

  /** Records an upload row and (unless `bytes` is null) puts its bytes in storage. */
  async function addUpload(overrides: Partial<UploadRow> = {}, bytes: Buffer | null | 'jpeg' = 'jpeg'): Promise<UploadRow> {
    const row: UploadRow = {
      id: newId(),
      storage_key: `article_image/${newId()}.jpg`,
      bucket: 'test',
      mime_type: 'image/jpeg',
      size_bytes: '1000',
      checksum: null,
      entity_type: null,
      entity_id: null,
      is_public: false,
      uploaded_by: ADMIN,
      created_at: new Date(),
      ...overrides,
    };
    uploads.set(row.id, row);
    if (bytes !== null) await storage.upload(row.storage_key, bytes === 'jpeg' ? await realJpeg() : bytes, row.mime_type);
    return row;
  }
  return { storage, deletes, data, audits, service, addUpload };
}

/** audit_log params: [actor, actorType, role, action, entityType, entityId, wh, outcome, before, after, changedFields, ...] */
const auditBefore = (a: unknown[]) => JSON.parse(a[8] as string) as Record<string, unknown>;
const auditAfter = (a: unknown[]) => JSON.parse(a[9] as string) as Record<string, unknown>;
const auditChanged = (a: unknown[]) => a[10] as string[] | null;

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const outcome = await promise.then(
    () => new Error('expected a rejection'),
    (e: unknown) => e,
  );
  if (!(outcome instanceof AppError)) throw outcome;
  return outcome;
}

function expectSignedUrlFor(url: string | null | undefined, key: string): void {
  expect(url).toEqual(expect.any(String));
  const parsed = new URL(url!);
  expect(parsed.pathname).toBe(`/storage/${key}`);
  expect(parsed.searchParams.get('sig')).toMatch(/^[0-9a-f]{16,}$/);
  const ttlMs = Date.parse(parsed.searchParams.get('expires') ?? '') - Date.now();
  expect(ttlMs).toBeGreaterThan(0);
  expect(ttlMs).toBeLessThanOrEqual(15 * 60_000 + 1000);
}

describe('BR-269 learning article photos (unit)', () => {
  it('BR-269a: create with an own cover and extras returns a signed coverImageUrl and ordered images, never a key', async () => {
    const s = setup();
    const cover = await s.addUpload();
    const p1 = await s.addUpload();
    const p2 = await s.addUpload({ mime_type: 'image/png', storage_key: `article_image/${newId()}.png` }, await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer());

    const created = await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: cover.id, imageUploadIds: [p2.id, p1.id] });

    expect(learningArticleResponse.safeParse(created).success).toBe(true);
    expectSignedUrlFor(created.coverImageUrl, cover.storage_key);
    expect(created.images.map((i) => i.id)).toEqual([p2.id, p1.id]);
    expect(created.images.map((i) => i.sortOrder)).toEqual([0, 1]);
    expectSignedUrlFor(created.images[0]!.url, p2.storage_key);
    expectSignedUrlFor(created.images[1]!.url, p1.storage_key);
    for (const key of [cover.storage_key, p1.storage_key, p2.storage_key]) expect(JSON.stringify(created)).not.toContain(`"${key}"`);

    // Stored: the cover at 0 flagged as cover, the extras after it in the order sent.
    expect(s.data.photos.get(created.id)).toEqual([
      { uploadId: cover.id, sortOrder: 0, isCover: true },
      { uploadId: p2.id, sortOrder: 1, isCover: false },
      { uploadId: p1.id, sortOrder: 2, isCover: false },
    ]);

    // One audit row, carrying the ids (never a URL or the storage key).
    expect(s.audits).toHaveLength(1);
    const after = auditAfter(s.audits[0]!);
    expect(after['coverImageUploadId']).toBe(cover.id);
    expect(after['imageUploadIds']).toEqual([p2.id, p1.id]);
    expect(JSON.stringify(after)).not.toContain('/storage/');
    expect(JSON.stringify(after)).not.toContain(cover.storage_key);
  });

  it('BR-269a: an article without photos has coverImageUrl null and images []', async () => {
    const s = setup();
    const created = await s.service.createArticle(adminScope, baseBody);
    expect(created.coverImageUrl).toBeNull();
    expect(created.images).toEqual([]);
    expect(auditAfter(s.audits[0]!)['coverImageUploadId']).toBeNull();
    expect(auditAfter(s.audits[0]!)['imageUploadIds']).toEqual([]);
  });

  it('BR-269b: PATCH omitted leaves photos, cover null clears the cover, imageUploadIds replaces / [] clears; audited before/after', async () => {
    const s = setup();
    const cover = await s.addUpload();
    const [p1, p2, p3] = [await s.addUpload(), await s.addUpload(), await s.addUpload()];
    const created = await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: cover.id, imageUploadIds: [p1.id, p2.id] });

    // Omitted: unchanged.
    const renamed = await s.service.updateArticle(adminScope, created.id, { title: 'Renamed' });
    expectSignedUrlFor(renamed.coverImageUrl, cover.storage_key);
    expect(renamed.images.map((i) => i.id)).toEqual([p1.id, p2.id]);
    expect(s.data.calls.filter((c) => c === 'replaceArticleImages')).toHaveLength(1);

    // Replace the extras (reorder + add); the cover stays.
    const replaced = await s.service.updateArticle(adminScope, created.id, { imageUploadIds: [p3.id, p1.id] });
    expectSignedUrlFor(replaced.coverImageUrl, cover.storage_key);
    expect(replaced.images.map((i) => i.id)).toEqual([p3.id, p1.id]);
    const replaceAudit = s.audits.at(-1)!;
    expect(auditBefore(replaceAudit)['imageUploadIds']).toEqual([p1.id, p2.id]);
    expect(auditAfter(replaceAudit)['imageUploadIds']).toEqual([p3.id, p1.id]);
    expect(auditChanged(replaceAudit)).toContain('imageUploadIds');
    expect(auditChanged(replaceAudit)).not.toContain('coverImageUploadId');

    // Clear the cover only.
    const noCover = await s.service.updateArticle(adminScope, created.id, { coverImageUploadId: null });
    expect(noCover.coverImageUrl).toBeNull();
    expect(noCover.images.map((i) => i.id)).toEqual([p3.id, p1.id]);
    expect(auditBefore(s.audits.at(-1)!)['coverImageUploadId']).toBe(cover.id);
    expect(auditAfter(s.audits.at(-1)!)['coverImageUploadId']).toBeNull();
    expect(auditChanged(s.audits.at(-1)!)).toContain('coverImageUploadId');

    // [] clears the extras.
    const cleared = await s.service.updateArticle(adminScope, created.id, { imageUploadIds: [] });
    expect(cleared.images).toEqual([]);
    expect(s.data.photos.get(created.id)).toEqual([]);

    // The uploaded files are left to the upload cleanup: nothing is deleted by the request.
    expect(s.deletes).toEqual([]);
    expect(await s.storage.download(p2.storage_key)).not.toBeNull();
  });

  it('BR-269c: the body refuses more than 6 extras and a repeated extra; the cover may not also be an extra (422, nothing written)', async () => {
    expect(ARTICLE_EXTRA_IMAGES_MAX).toBe(6);
    const seven = Array.from({ length: 7 }, () => newId());
    expect(createArticleBody.safeParse({ ...baseBody, imageUploadIds: seven }).success).toBe(false);
    expect(updateArticleBody.safeParse({ imageUploadIds: seven }).success).toBe(false);
    expect(createArticleBody.safeParse({ ...baseBody, imageUploadIds: seven.slice(0, 6) }).success).toBe(true);
    const dup = newId();
    expect(createArticleBody.safeParse({ ...baseBody, imageUploadIds: [dup, dup] }).success).toBe(false);
    expect(updateArticleBody.safeParse({ imageUploadIds: [dup, dup] }).success).toBe(false);
    expect(createArticleBody.safeParse({ ...baseBody, imageUploadIds: ['not-a-uuid'] }).success).toBe(false);
    expect(updateArticleBody.safeParse({ coverImageUploadId: null }).success).toBe(true);
    expect(updateArticleBody.safeParse({ imageUploadIds: null }).success).toBe(false);

    const s = setup();
    const a = await s.addUpload();
    const err = await rejection(s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: a.id, imageUploadIds: [a.id] }));
    expect(err.status).toBe(422);
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.errors).toHaveProperty(['body.imageUploadIds']);
    expect(s.data.articles.size).toBe(0);
    expect(s.audits).toHaveLength(0);

    // On PATCH the check is against the RESULTING set: making an existing extra the cover
    // without also removing it from the extras is refused.
    const b = await s.addUpload();
    const created = await s.service.createArticle(adminScope, { ...baseBody, imageUploadIds: [b.id] });
    const audits = s.audits.length;
    const patchErr = await rejection(s.service.updateArticle(adminScope, created.id, { coverImageUploadId: b.id }));
    expect(patchErr.status).toBe(422);
    expect(patchErr.errors).toHaveProperty(['body.coverImageUploadId']);
    expect(s.audits).toHaveLength(audits);
    // ... and allowed when the same request moves it out of the extras.
    const moved = await s.service.updateArticle(adminScope, created.id, { coverImageUploadId: b.id, imageUploadIds: [] });
    expectSignedUrlFor(moved.coverImageUrl, b.storage_key);
    expect(moved.images).toEqual([]);
  });

  it("BR-269d: another user's upload, an unknown id, a CROP_IMAGE upload, a never-PUT upload or a PDF is 422 and nothing is written", async () => {
    const s = setup();
    const created = await s.service.createArticle(adminScope, baseBody);
    const auditsAfterCreate = s.audits.length;
    const bad = [
      (await s.addUpload({ uploaded_by: OTHER_ADMIN })).id,
      newId(),
      (await s.addUpload({ storage_key: `crop_image/${newId()}.jpg` })).id,
      (await s.addUpload({}, null)).id,
      (await s.addUpload({ mime_type: 'application/pdf', storage_key: `article_image/${newId()}.pdf` }, Buffer.from('%PDF-1.4 x'))).id,
      (await s.addUpload({}, Buffer.from('not an image at all'))).id,
    ];
    for (const id of bad) {
      const coverErr = await rejection(s.service.updateArticle(adminScope, created.id, { coverImageUploadId: id }));
      expect(coverErr.status).toBe(422);
      expect(coverErr.code).toBe('VALIDATION_FAILED');
      expect(coverErr.errors).toHaveProperty(['body.coverImageUploadId']);
      const extraErr = await rejection(s.service.updateArticle(adminScope, created.id, { imageUploadIds: [id] }));
      expect(extraErr.status).toBe(422);
      expect(extraErr.errors).toHaveProperty(['body.imageUploadIds']);
    }
    expect(s.data.photos.get(created.id) ?? []).toEqual([]);
    expect(s.audits).toHaveLength(auditsAfterCreate);

    // On create, a refused photo leaves no article behind.
    const before = s.data.articles.size;
    const createErr = await rejection(s.service.createArticle(adminScope, { ...baseBody, imageUploadIds: [bad[0]!] }));
    expect(createErr.status).toBe(422);
    expect(s.data.articles.size).toBe(before);
  });

  it('BR-269e: a photo that still carries EXIF is stripped when attached', async () => {
    const s = setup();
    const up = await s.addUpload({}, await realJpeg(true));
    expect((await sharp((await s.storage.download(up.storage_key))!).metadata()).exif).toBeDefined();
    await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: up.id });
    const stored = await s.storage.download(up.storage_key);
    expect((await sharp(stored!).metadata()).exif).toBeUndefined();
  });

  it("BR-269f: a different admin may keep and reorder photos already on the article; a NEW photo must be their own", async () => {
    const s = setup();
    const cover = await s.addUpload();
    const [p1, p2] = [await s.addUpload(), await s.addUpload()];
    const created = await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: cover.id, imageUploadIds: [p1.id, p2.id] });

    const reordered = await s.service.updateArticle(otherAdminScope, created.id, { coverImageUploadId: cover.id, imageUploadIds: [p2.id, p1.id] });
    expect(reordered.images.map((i) => i.id)).toEqual([p2.id, p1.id]);

    const notTheirs = await s.addUpload(); // uploaded by ADMIN, not OTHER_ADMIN
    const err = await rejection(s.service.updateArticle(otherAdminScope, created.id, { imageUploadIds: [p2.id, notTheirs.id] }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty(['body.imageUploadIds']);
  });

  it('BR-269g: the farmer list and detail carry the photos of published articles only, read without one query per article', async () => {
    const s = setup();
    const cover = await s.addUpload();
    const p1 = await s.addUpload();
    const published = await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: cover.id, imageUploadIds: [p1.id] });
    const hiddenCover = await s.addUpload();
    const hiddenExtra = await s.addUpload();
    const draft = await s.service.createArticle(adminScope, { ...baseBody, isPublished: false, coverImageUploadId: hiddenCover.id, imageUploadIds: [hiddenExtra.id] });
    for (let i = 0; i < 3; i++) await s.service.createArticle(adminScope, { ...baseBody, coverImageUploadId: (await s.addUpload()).id });

    s.data.calls.length = 0;
    const list = await s.service.listArticles({ page: 1, limit: 20 });
    // Photos come with the page's rows: one repo read for the whole page, no per-article call.
    expect(s.data.calls).toEqual(['findArticles']);
    expect(list.items).toHaveLength(4);
    for (const item of list.items) expect(learningArticleSummaryResponse.safeParse(item).success).toBe(true);
    const mine = list.items.find((i) => i.id === published.id)!;
    expectSignedUrlFor(mine.coverImageUrl, cover.storage_key);
    expect(mine.images.map((i) => i.id)).toEqual([p1.id]);

    const detail = await s.service.getArticle(published.id);
    expectSignedUrlFor(detail.coverImageUrl, cover.storage_key);
    expectSignedUrlFor(detail.images[0]!.url, p1.storage_key);

    // The unpublished article's photos are not reachable by a farmer by any route.
    const json = JSON.stringify(list);
    expect(json).not.toContain(draft.id);
    expect(json).not.toContain(hiddenCover.storage_key);
    expect(json).not.toContain(hiddenExtra.id);
    const err = await rejection(s.service.getArticle(draft.id));
    expect(err.status).toBe(404);

    // Unpublishing a published article hides its photos the same way.
    await s.service.updateArticle(adminScope, published.id, { isPublished: false });
    expect((await rejection(s.service.getArticle(published.id))).status).toBe(404);
    expect(JSON.stringify(await s.service.listArticles({ page: 1, limit: 20 }))).not.toContain(cover.storage_key);

    // The admin still sees them.
    const adminDetail = await s.service.getAdminArticle(draft.id);
    expectSignedUrlFor(adminDetail.coverImageUrl, hiddenCover.storage_key);
    const adminList = await s.service.listAdminArticles({ page: 1, limit: 20 });
    expect(adminList.items.find((i) => i.id === draft.id)!.images.map((i) => i.id)).toEqual([hiddenExtra.id]);
  });
});

describe('BR-269 ARTICLE_IMAGE upload signing (unit)', () => {
  const repo: UploadsRepo = {
    createUpload: async (_db, p) => ({
      id: newId(),
      storage_key: p.storageKey,
      bucket: 'test',
      mime_type: p.mimeType,
      size_bytes: String(p.sizeBytes),
      checksum: null,
      entity_type: null,
      entity_id: null,
      is_public: p.isPublic ?? false,
      uploaded_by: p.uploadedBy ?? null,
      created_at: new Date(),
    }),
    findByKey: async () => null,
    findById: async () => null,
  };
  const service = createUploadsService(new InMemoryBlobStorage('http://api.test'), repo);

  it('BR-269h: Super and Tohfa Admin (learning.admin.manage) sign an ARTICLE_IMAGE under article_image/, never public', async () => {
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      for (const contentType of ['image/jpeg', 'image/png', 'image/webp'] as const) {
        const target = await service.signUpload(anActor({ roles: [{ code: role }] }), { purpose: 'ARTICLE_IMAGE', contentType, sizeBytes: 2048 });
        expect(target.storageKey).toMatch(/^article_image\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
      }
    }
  });

  it('BR-269h: a farmer, customer, warehouse admin or Farmer Admin is 403 for ARTICLE_IMAGE', async () => {
    const others = [
      aFarmer(),
      anActor({ roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer }),
      anActor({ roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }] }),
      anActor({ roles: [{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: IDS.warehouseOoty }] }),
      anActor({ roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }] }),
    ];
    for (const actor of others) {
      const err = await rejection(service.signUpload(actor, { purpose: 'ARTICLE_IMAGE', contentType: 'image/jpeg', sizeBytes: 2048 }));
      expect(err.status).toBe(403);
      expect(err.code).toBe('FORBIDDEN');
    }
  });

  it('BR-269h: ARTICLE_IMAGE refuses a PDF with 422 on body.contentType', async () => {
    const err = await rejection(service.signUpload(anActor(), { purpose: 'ARTICLE_IMAGE', contentType: 'application/pdf', sizeBytes: 2048 }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty(['body.contentType']);
  });
});
