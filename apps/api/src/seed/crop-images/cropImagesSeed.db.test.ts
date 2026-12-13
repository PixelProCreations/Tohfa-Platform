/**
 * The crop-image seed against PostgreSQL and a throwaway local-disk blob storage. Needs a migrated
 * `*_test` database holding the 30 reference crops (migrations through 0227 for image_key).
 *
 * Every test runs inside ONE transaction that is ROLLED BACK; the seed's own transaction is a
 * savepoint of it, so nothing is committed. Storage is a LocalDiskBlobStorage rooted in a fresh
 * temp directory per test, deleted afterwards: the developer's apps/api/.local-uploads is never
 * written.
 *
 * WHY "no-op" is proved with ctid and not only updated_at: inside one transaction now() does not
 * move, so a second UPDATE would stamp the same updated_at. Any UPDATE writes a new row version,
 * so an unchanged ctid proves the row was not written at all.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import { resolveCropImageUpload } from '../../modules/crops/cropImage.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from '../../modules/crops/crops.service.js';
import { uploadsRepo } from '../../modules/uploads/uploads.repo.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../../modules/uploads/uploads.schema.js';
import { LocalDiskBlobStorage } from '../../storage/blobStorage.js';
import { insertFarmerWithPlot, insertUser, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase } from '../../test/factories.js';
import { CROP_IMAGES, CROP_IMAGES_NO_MATCH, cropImageAssetPath } from './cropImages.data.js';
import { CROP_IMAGES_AUDIT_ACTION, runCropImagesSeed } from './cropImagesSeed.js';

let ready = false;
let storageRoot = '';
let storage: LocalDiskBlobStorage;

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
    const name = `crop_images_${depth++}`;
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

const seed = (tx: Executor, store: Pick<LocalDiskBlobStorage, 'upload' | 'download'> = storage) =>
  runCropImagesSeed({ runTx: savepointRunner(tx), storage: store, log: () => undefined });

const ALL_SLUGS = [...CROP_IMAGES.map((c) => c.slug), ...CROP_IMAGES_NO_MATCH];
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Start every test from "no crop has an image" (the state of every database today). */
const clearImages = (tx: Executor) =>
  tx.query(`UPDATE crop_master SET image_key = NULL WHERE slug = ANY($1::text[])`, [ALL_SLUGS]);

interface CropRow {
  id: string;
  slug: string;
  image_key: string | null;
  updated_at: Date | null;
  ctid: string;
  /** Every column except image_key and updated_at, as one value. */
  rest: string;
}

const cropRows = async (tx: Executor) =>
  (
    await tx.query<CropRow>(
      `SELECT id, slug, image_key, updated_at, ctid::text AS ctid,
              md5((to_jsonb(cm) - 'image_key' - 'updated_at')::text) AS rest
         FROM crop_master cm WHERE slug = ANY($1::text[]) AND deleted_at IS NULL ORDER BY slug`,
      [ALL_SLUGS],
    )
  ).rows;

const bySlug = async (tx: Executor) => new Map((await cropRows(tx)).map((r) => [r.slug, r]));

const auditCount = async (tx: Executor) =>
  (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action_code = $1`, [CROP_IMAGES_AUDIT_ACTION])).rows[0]!.n;

const uploadCount = async (tx: Executor) =>
  (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM uploads`)).rows[0]!.n;

async function storedFiles(): Promise<string[]> {
  try {
    return (await readdir(path.join(storageRoot, 'crop_image'))).sort();
  } catch {
    return [];
  }
}

const adminScope = () => aScope({ permission: 'admin.crop_taxonomy.manage' });

describeIfDatabase('crop-image seed (rolled back, temp storage)', () => {
  beforeAll(async () => {
    ready = await requireDatabaseTables('crop_master', 'uploads', 'audit_log');
  });

  beforeEach(async () => {
    storageRoot = await mkdtemp(path.join(os.tmpdir(), 'tohfa-crop-images-'));
    storage = new LocalDiskBlobStorage('http://localhost:3000', storageRoot);
  });

  afterEach(async () => {
    await rm(storageRoot, { recursive: true, force: true });
  });

  it('BR-263: gives the 28 mapped crops an image whose stored bytes are the asset bytes, recorded as a CROP_IMAGE png upload', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      const report = await seed(tx);
      expect(report.missingSlugs).toEqual([]);
      expect(report.skippedHasImage).toEqual([]);
      expect(report.attached.map((a) => a.slug).sort()).toEqual(CROP_IMAGES.map((c) => c.slug).sort());

      const rows = await bySlug(tx);
      for (const { slug } of CROP_IMAGES) {
        const row = rows.get(slug)!;
        // The key scheme of the real upload flow: `<purpose lower-cased>/<uuid>.png`.
        expect(row.image_key, slug).toMatch(/^crop_image\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/);
        expect(uploadPurposeOfStorageKey(row.image_key!), slug).toBe(UploadPurpose.CROP_IMAGE);

        const asset = await readFile(cropImageAssetPath(slug));
        const stored = await storage.download(row.image_key!);
        expect(stored, slug).not.toBeNull();
        expect(sha256(stored!), slug).toBe(sha256(asset));

        const upload = await uploadsRepo.findByKey(tx, row.image_key!);
        expect(upload, slug).not.toBeNull();
        expect(upload).toMatchObject({
          mime_type: 'image/png',
          size_bytes: String(asset.length),
          is_public: false,
          uploaded_by: null,
          entity_type: 'crop_master',
          entity_id: row.id,
        });
      }
      // The files went under the storage root only, one per crop.
      expect(await storedFiles()).toHaveLength(28);
    });
  });

  it('BR-263: leek and rajma (no picture) stay without an image', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      await seed(tx);
      const rows = await bySlug(tx);
      for (const slug of CROP_IMAGES_NO_MATCH) expect(rows.get(slug)!.image_key, slug).toBeNull();
    });
  });

  it('BR-263: the admin crop list, the farmer crop picker and the attach checks accept every seeded image', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      await seed(tx);
      const rows = await bySlug(tx);

      // Admin DTO: a signed imageUrl the local storage route would accept, minted by the real signer.
      const admin = createCropTaxonomyAdminService({ db: tx, runTx: savepointRunner(tx), storage });
      const adminItems = new Map((await admin.list(adminScope())).items.map((i) => [i.slug, i]));
      for (const { slug } of CROP_IMAGES) {
        const url = adminItems.get(slug)!.imageUrl;
        expect(url, slug).not.toBeNull();
        const parsed = new URL(url!);
        const key = decodeURIComponent(parsed.pathname.replace(/^\/storage\//, ''));
        expect(key, slug).toBe(rows.get(slug)!.image_key);
        expect(storage.verifyReadSignature(key, parsed.searchParams.get('expires')!, parsed.searchParams.get('sig')!), slug).toBe(true);
      }
      for (const slug of CROP_IMAGES_NO_MATCH) expect(adminItems.get(slug)!.imageUrl, slug).toBeNull();

      // Farmer crop picker: the same image, through the same signer.
      const fx = await insertFarmerWithPlot(tx);
      const farmer = createCropsService({ db: tx, runTx: savepointRunner(tx), storage });
      const farmerScope = aScope({
        level: ScopeLevel.OWN,
        roleCode: RoleCode.FARMER,
        permission: 'farmer.crop.manage_own',
        farmerId: fx.farmerId,
        userId: fx.userId,
      });
      const farmerItems = new Map((await farmer.listCropMaster(farmerScope)).items.map((i) => [i.slug, i]));
      for (const { slug } of CROP_IMAGES) expect(farmerItems.get(slug)!.imageUrl, slug).not.toBeNull();

      // The BR-263 attach checks (purpose by key prefix, image mime row, bytes present and really a
      // PNG, no metadata to strip) pass for every seeded upload. Ownership is the one check that
      // names a user, and a seeded upload has none (uploaded_by NULL), so it is handed to a
      // throwaway admin here, inside the rolled-back transaction, to run the rest of the path.
      const adminUserId = await insertUser(tx, 'ADMIN', 'Crop image check');
      for (const { slug } of CROP_IMAGES) {
        const upload = (await uploadsRepo.findByKey(tx, rows.get(slug)!.image_key!))!;
        await tx.query(`UPDATE uploads SET uploaded_by = $2 WHERE id = $1`, [upload.id, adminUserId]);
        const before = await storage.download(upload.storage_key);
        await expect(resolveCropImageUpload(tx, { uploads: uploadsRepo, storage }, adminUserId, upload.id), slug).resolves.toBe(
          upload.storage_key,
        );
        // Nothing to strip: the stored bytes were not rewritten.
        expect((await storage.download(upload.storage_key))!.equals(before!), slug).toBe(true);
      }
    });
  });

  it('BR-263: never overwrites an image a crop already has (an admin upload survives the seed)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      await tx.query(`UPDATE crop_master SET image_key = 'crop_image/00000000-0000-4000-8000-0000000000aa.png' WHERE slug = 'carrot'`);
      const carrotBefore = (await bySlug(tx)).get('carrot')!;
      // Counted, not assumed zero: a database the seed already ran on holds earlier rows for carrot.
      const carrotUploads = async () =>
        (await tx.query(`SELECT 1 FROM uploads WHERE entity_type = 'crop_master' AND entity_id = $1`, [carrotBefore.id])).rowCount;
      const carrotAudit = async () =>
        (await tx.query(`SELECT 1 FROM audit_log WHERE action_code = $1 AND entity_id = $2`, [CROP_IMAGES_AUDIT_ACTION, carrotBefore.id])).rowCount;
      const uploadsBefore = await carrotUploads();
      const auditBefore = await carrotAudit();

      const report = await seed(tx);
      expect(report.skippedHasImage).toEqual(['carrot']);
      expect(report.attached.map((a) => a.slug)).not.toContain('carrot');
      expect((await bySlug(tx)).get('carrot')).toEqual(carrotBefore); // includes ctid: not even rewritten
      expect(await carrotUploads()).toBe(uploadsBefore);
      expect(await carrotAudit()).toBe(auditBefore);
      expect(await storedFiles()).toHaveLength(27);
    });
  });

  it('a second run is a no-op: no crop row rewritten, no upload, audit row or stored file added', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      await seed(tx);
      const crops1 = await cropRows(tx);
      const uploads1 = await uploadCount(tx);
      const audit1 = await auditCount(tx);
      const files1 = await storedFiles();

      const second = await seed(tx);
      expect(second.attached).toEqual([]);
      expect(second.skippedHasImage.sort()).toEqual(CROP_IMAGES.map((c) => c.slug).sort());
      expect(await cropRows(tx)).toEqual(crops1); // includes ctid and updated_at
      expect(await uploadCount(tx)).toBe(uploads1);
      expect(await auditCount(tx)).toBe(audit1);
      expect(await storedFiles()).toEqual(files1);
    });
  });

  it('changes only image_key (and the trigger-stamped updated_at) and writes one SYSTEM audit row per crop', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      const before = await bySlug(tx);
      const audit0 = await auditCount(tx);
      const uploads0 = await uploadCount(tx);
      // Audit rows already there (a database the seed already ran on) are excluded below.
      const earlierAuditIds = (
        await tx.query<{ id: string }>(`SELECT id FROM audit_log WHERE action_code = $1`, [CROP_IMAGES_AUDIT_ACTION])
      ).rows.map((r) => r.id);
      const report = await seed(tx);
      const after = await bySlug(tx);

      for (const slug of ALL_SLUGS) expect(after.get(slug)!.rest, slug).toBe(before.get(slug)!.rest);
      expect(await auditCount(tx)).toBe(audit0 + 28);
      expect(await uploadCount(tx)).toBe(uploads0 + 28);

      const carrot = after.get('carrot')!;
      const row = (
        await tx.query<{ actor_id: string | null; actor_type: string; entity_type: string; before: unknown; after: Record<string, unknown>; changed_fields: string[] }>(
          `SELECT actor_id, actor_type, entity_type, before, after, changed_fields FROM audit_log
            WHERE action_code = $1 AND entity_id = $2 AND NOT (id = ANY($3::uuid[]))`,
          [CROP_IMAGES_AUDIT_ACTION, carrot.id, earlierAuditIds],
        )
      ).rows;
      expect(row).toHaveLength(1);
      expect(row[0]).toMatchObject({ actor_id: null, actor_type: 'SYSTEM', entity_type: 'crop_master', before: { imageKey: null }, changed_fields: ['imageKey'] });
      const attached = report.attached.find((a) => a.slug === 'carrot')!;
      expect(row[0]!.after).toMatchObject({ imageKey: carrot.image_key, uploadId: attached.uploadId });
      // The audit trail carries the key, never a signed URL.
      expect(JSON.stringify(row[0])).not.toMatch(/sig=/);
    });
  });

  it('a run that fails part-way leaves no image, upload or audit row (one transaction)', async (ctx) => {
    if (!ready) ctx.skip();
    await inRolledBackTx(async (tx) => {
      await clearImages(tx);
      const uploads0 = await uploadCount(tx);
      const audit0 = await auditCount(tx);
      let calls = 0;
      const failing = {
        upload: async (key: string, data: Buffer, contentType: string) => {
          calls += 1;
          if (calls === 5) throw new Error('storage unavailable');
          return storage.upload(key, data, contentType);
        },
        download: (key: string) => storage.download(key),
      };
      await expect(seed(tx, failing)).rejects.toThrow('storage unavailable');
      const rows = await cropRows(tx);
      expect(rows.filter((r) => r.image_key !== null)).toEqual([]);
      expect(await uploadCount(tx)).toBe(uploads0);
      expect(await auditCount(tx)).toBe(audit0);
    });
  });
});
