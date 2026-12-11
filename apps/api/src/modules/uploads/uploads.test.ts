import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { InMemoryBlobStorage, defaultBlobStorage } from '../../storage/blobStorage.js';
import { sniffMimeType, stripExifAndGps, type AllowedMimeType } from '../../storage/imageProcessor.js';
import { anActor, describeIfDatabase, IDS } from '../../test/factories.js';
import { ensureStandardUsers, requireDatabaseTables } from '../../test/dbFixtures.js';
import { createUploadsService } from './uploads.service.js';
import type { CreateUploadParams, UploadsRepo } from './uploads.repo.js';
import { signUploadBody, storageKeyPrefixFor, uploadPurposeOfStorageKey } from './uploads.schema.js';

function mockUploadsRepo(): UploadsRepo {
  return {
    createUpload: async (_db, params) => ({
      id: '00000000-0000-0000-0000-000000000001',
      storage_key: params.storageKey,
      bucket: params.bucket,
      mime_type: params.mimeType,
      size_bytes: String(params.sizeBytes),
      checksum: null,
      entity_type: params.entityType ?? null,
      entity_id: params.entityId ?? null,
      is_public: params.isPublic ?? false,
      uploaded_by: params.uploadedBy ?? null,
      created_at: new Date(),
    }),
    findByKey: async () => null,
    findById: async () => null,
  };
}

/** Same shape as `mockUploadsRepo`, but also records every `createUpload` call so a test can
 * assert on exactly what was persisted -- `signUpload`/`signUploadForOwner` return the created
 * row's `id` alongside the signed target, but not the rest of the row (bucket, checksum, etc),
 * so this is still how a test inspects the full params a call was made with. */
function recordingUploadsRepo(): { repo: UploadsRepo; calls: CreateUploadParams[] } {
  const calls: CreateUploadParams[] = [];
  const base = mockUploadsRepo();
  return {
    calls,
    repo: {
      ...base,
      createUpload: async (db, params) => {
        calls.push(params);
        return base.createUpload(db, params);
      },
    },
  };
}

describe('Uploads Module & BR-16 Privacy Test Contract', () => {
  describe('BR-16: Server-side EXIF and GPS Stripping', () => {
    it('BR-16: uploaded image has no EXIF or GPS after processing', async () => {
      // 1. Create a genuine JPEG image with GPS and EXIF metadata
      const rawImageWithExif = await sharp({
        create: {
          width: 50,
          height: 50,
          channels: 3,
          background: { r: 120, g: 180, b: 90 },
        },
      })
        .withMetadata({
          orientation: 1,
          exif: {
            IFD0: {
              Make: 'FarmCameraPhone',
              Model: 'Model-X',
              ImageDescription: 'Coonoor Organic Tea Plantation GPS: 11.3530, 76.7959',
            },
          },
        })
        .jpeg()
        .toBuffer();

      // Verify the fixture contains EXIF metadata before stripping
      const initialMeta = await sharp(rawImageWithExif).metadata();
      expect(initialMeta.exif).toBeDefined();

      // 2. Process image through the stripping pipeline
      const { buffer: cleanBuffer, mimeType } = await stripExifAndGps(rawImageWithExif);
      expect(mimeType).toBe('image/jpeg');

      // 3. Assert on the parsed metadata of the stored object: no EXIF or GPS tags remain
      const cleanMeta = await sharp(cleanBuffer).metadata();
      expect(cleanMeta.exif).toBeUndefined();
      expect(cleanMeta.width).toBe(50);
      expect(cleanMeta.height).toBe(50);
    });
  });

  describe('MIME Detection & Magic Byte Sniffing', () => {
    it('sniffs true MIME type from magic numbers', async () => {
      const jpegBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      expect(sniffMimeType(jpegBuffer)).toBe('image/jpeg');

      const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
      expect(sniffMimeType(pngBuffer)).toBe('image/png');

      const pdfBuffer = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
      expect(sniffMimeType(pdfBuffer)).toBe('application/pdf');

      const fakeBuffer = Buffer.from([0x00, 0x01, 0x02, 0x03]);
      expect(sniffMimeType(fakeBuffer)).toBeNull();
    });
  });

  describe('Upload Signing Service', () => {
    it('generates a secure UUID storage key and does not use client fileName for the path', async () => {
      const storage = new InMemoryBlobStorage();
      const repo = mockUploadsRepo();
      const service = createUploadsService(storage, repo);

      const actor = anActor({ userId: IDS.userSuperAdmin });
      const target = await service.signUpload(actor, {
        purpose: 'CERTIFICATE',
        contentType: 'application/pdf',
        sizeBytes: 500000,
        fileName: '../../etc/passwd.pdf', // Path traversal attack attempt
      });

      expect(target.method).toBe('PUT');
      expect(target.resumable).toBe(false);
      expect(target.uploadUrl).not.toContain('..');
      expect(target.uploadUrl).toContain('certificate/');
      expect(target.fileUrl).toContain('.pdf');
      // Regression: the created `uploads` row's id must be surfaced so callers that
      // upload a file before the parent record exists (pest detections, soil test
      // reports, workforce id proof/photos) can link the two. Previously discarded.
      expect(target.id).toBe('00000000-0000-0000-0000-000000000001');
    });

    it('rejects disallowed MIME type with 422', async () => {
      const storage = new InMemoryBlobStorage();
      const repo = mockUploadsRepo();
      const service = createUploadsService(storage, repo);
      const actor = anActor();

      await expect(
        service.signUpload(actor, {
          purpose: 'LISTING_PHOTO',
          contentType: 'text/html' as unknown as AllowedMimeType,
          sizeBytes: 1000,
        }),
      ).rejects.toThrow(expect.objectContaining({ status: 422 }));
    });
  });

  describe('BR-264: staff photo and staff document uploads', () => {
    it('BR-264a: STAFF_PHOTO and STAFF_DOCUMENT are signable, recorded PRIVATE against the signing admin, and their key prefix reads back as the purpose', async () => {
      for (const [purpose, contentType] of [
        ['STAFF_PHOTO', 'image/jpeg'],
        ['STAFF_DOCUMENT', 'application/pdf'],
        ['STAFF_DOCUMENT', 'image/png'],
      ] as const) {
        expect(signUploadBody.safeParse({ purpose, contentType, sizeBytes: 1000 }).success, purpose).toBe(true);
        const storage = new InMemoryBlobStorage();
        const { repo, calls } = recordingUploadsRepo();
        const service = createUploadsService(storage, repo);
        const target = await service.signUpload(anActor({ userId: IDS.userSuperAdmin }), { purpose, contentType, sizeBytes: 1000 });
        expect(calls[0]!.isPublic, purpose).toBe(false);
        expect(calls[0]!.uploadedBy, purpose).toBe(IDS.userSuperAdmin);
        expect(target.storageKey.startsWith(storageKeyPrefixFor(purpose)), purpose).toBe(true);
        expect(uploadPurposeOfStorageKey(target.storageKey), purpose).toBe(purpose);
      }
    });
  });

  describe('signUploadForOwner (registration-scoped uploads with no Actor)', () => {
    it('records a null uploaded_by and the given entity_type/entity_id, never a user id', async () => {
      const storage = new InMemoryBlobStorage();
      const { repo, calls } = recordingUploadsRepo();
      const service = createUploadsService(storage, repo);
      const applicationId = '11111111-1111-1111-1111-111111111111';

      const target = await service.signUploadForOwner(
        { entityType: 'farmer_application', entityId: applicationId, isPublic: false },
        { purpose: 'FARMER_DOCUMENT', contentType: 'application/pdf', sizeBytes: 500000 },
      );

      expect(target.method).toBe('PUT');
      expect(target.resumable).toBe(false);
      expect(target.id).toBe('00000000-0000-0000-0000-000000000001');
      expect(calls).toHaveLength(1);
      // No Actor was ever involved -- uploaded_by must land as null (the column is
      // nullable precisely for this case), never coerced to some placeholder id.
      expect(calls[0]!.uploadedBy).toBeUndefined();
      expect(calls[0]!.entityType).toBe('farmer_application');
      expect(calls[0]!.entityId).toBe(applicationId);
      expect(calls[0]!.isPublic).toBe(false);
    });

    it('still validates MIME type the same way signUpload does', async () => {
      const storage = new InMemoryBlobStorage();
      const { repo } = recordingUploadsRepo();
      const service = createUploadsService(storage, repo);

      await expect(
        service.signUploadForOwner(
          { entityType: 'farmer_application', entityId: '11111111-1111-1111-1111-111111111111', isPublic: false },
          { purpose: 'FARMER_DOCUMENT', contentType: 'text/html' as unknown as AllowedMimeType, sizeBytes: 1000 },
        ),
      ).rejects.toThrow(expect.objectContaining({ status: 422 }));
    });
  });

  describe('HTTP Schema Validation', () => {
    const app = createApp();
    const token = signAccessToken({
      sub: IDS.userSuperAdmin,
      roles: [{ code: 'SUPER_ADMIN' }],
      farmerId: null,
      customerId: null,
    });

    it('rejects file size > 25 MiB with 422', async () => {
      const res = await request(app)
        .post('/v1/uploads/sign')
        .set('Authorization', `Bearer ${token}`)
        .send({
          purpose: 'LISTING_PHOTO',
          contentType: 'image/jpeg',
          sizeBytes: 30000000, // > 25 MiB
        });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('rejects unauthenticated calls with 401', async () => {
      const res = await request(app)
        .post('/v1/uploads/sign')
        .send({
          purpose: 'LISTING_PHOTO',
          contentType: 'image/jpeg',
          sizeBytes: 1000,
        });

      expect(res.status).toBe(401);
    });
  });

  describe('PUT /uploads/mock/* (BR-16 stripping on the actually-running upload path)', () => {
    const app = createApp();

    it('BR-16: an image PUT through the mock upload route is stored with EXIF/GPS stripped', async () => {
      const rawImageWithExif = await sharp({
        create: {
          width: 40,
          height: 40,
          channels: 3,
          background: { r: 60, g: 150, b: 40 },
        },
      })
        .withMetadata({
          orientation: 1,
          exif: {
            IFD0: {
              Make: 'FarmCameraPhone',
              Model: 'Model-X',
              ImageDescription: 'Coonoor Organic Tea Plantation GPS: 11.3530, 76.7959',
            },
          },
        })
        .jpeg()
        .toBuffer();

      // Sanity check the fixture actually carries EXIF before we assert it's gone.
      const rawMeta = await sharp(rawImageWithExif).metadata();
      expect(rawMeta.exif).toBeDefined();

      const storageKey = `listing_photo/br16-route-${Date.now()}.jpg`;
      const res = await request(app)
        .put(`/v1/uploads/mock/${storageKey}`)
        .set('Content-Type', 'image/jpeg')
        .send(rawImageWithExif);

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('fileUrl');
      expect(res.body.fileUrl).toContain(storageKey);

      try {
        const stored = await defaultBlobStorage.download(storageKey);
        expect(stored).not.toBeNull();
        // Bytes must actually have changed (re-encoded), not just be a copy of the raw upload.
        expect(stored!.equals(rawImageWithExif)).toBe(false);

        const storedMeta = await sharp(stored!).metadata();
        expect(storedMeta.exif).toBeUndefined();
        expect(storedMeta.width).toBe(40);
        expect(storedMeta.height).toBe(40);
      } finally {
        await defaultBlobStorage.delete(storageKey);
      }
    });

    it('stores a non-image upload byte-for-byte unchanged (BR-16 stripping does not apply)', async () => {
      const pdfLikeBuffer = Buffer.from('%PDF-1.4\nnot a real pdf, just bytes to store as-is\n');
      const storageKey = `farmer_document/br16-route-${Date.now()}.pdf`;

      const res = await request(app)
        .put(`/v1/uploads/mock/${storageKey}`)
        .set('Content-Type', 'application/pdf')
        .send(pdfLikeBuffer);

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('fileUrl');

      try {
        const stored = await defaultBlobStorage.download(storageKey);
        expect(stored).not.toBeNull();
        expect(stored!.equals(pdfLikeBuffer)).toBe(true);
      } finally {
        await defaultBlobStorage.delete(storageKey);
      }
    });

    it('rejects an image PUT whose bytes are not actually an image, even with an image/* content-type', async () => {
      const storageKey = `listing_photo/br16-route-invalid-${Date.now()}.jpg`;
      const notReallyAnImage = Buffer.from('this is not image bytes at all');

      const res = await request(app)
        .put(`/v1/uploads/mock/${storageKey}`)
        .set('Content-Type', 'image/jpeg')
        .send(notReallyAnImage);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    /** A WebP comfortably larger than the mobile uploader's 64 KiB chunk (random pixels do not compress). */
    async function largeWebp(): Promise<Buffer> {
      const side = 256;
      const pixels = randomBytes(side * side * 3);
      const webp = await sharp(pixels, { raw: { width: side, height: side, channels: 3 } }).webp({ lossless: true }).toBuffer();
      expect(webp.length).toBeGreaterThan(64 * 1024);
      return webp;
    }

    it('BR-259: a whole WebP profile photo larger than 64 KiB PUT in one request is stored (201)', async () => {
      const webp = await largeWebp();
      const storageKey = `profile_photo/br248-route-${Date.now()}.webp`;
      const res = await request(app).put(`/v1/uploads/mock/${storageKey}`).set('Content-Type', 'image/webp').send(webp);
      try {
        expect(res.status).toBe(201);
        const stored = await defaultBlobStorage.download(storageKey);
        expect((await sharp(stored!).metadata()).format).toBe('webp');
      } finally {
        await defaultBlobStorage.delete(storageKey);
      }
    });

    it('BR-259: a truncated image (e.g. only the first 64 KiB chunk of a WebP) is a 422 the client can explain, never a 500', async () => {
      // The reported phone bug: the app PUT the photo in 64 KiB pieces to this whole-object target,
      // so the first PUT carried a valid WebP header and a cut-off body; sharp threw while decoding
      // and the route answered 500 INTERNAL.
      const truncated = (await largeWebp()).subarray(0, 64 * 1024);
      const storageKey = `profile_photo/br248-route-truncated-${Date.now()}.webp`;
      const res = await request(app).put(`/v1/uploads/mock/${storageKey}`).set('Content-Type', 'image/webp').send(truncated);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(String(res.body.detail)).toMatch(/incomplete|could not be read/i);
      expect(await defaultBlobStorage.download(storageKey)).toBeNull();
    });
  });

  describeIfDatabase('Integration against PostgreSQL', () => {
    const app = createApp();
    const token = signAccessToken({
      sub: IDS.userSuperAdmin,
      roles: [{ code: 'SUPER_ADMIN' }],
      farmerId: null,
      customerId: null,
    });

    beforeAll(async () => {
      // POST /uploads/sign writes uploads.uploaded_by = the caller, an FK to users. The
      // caller used to exist only because golden-thread.e2e had committed it.
      if (await requireDatabaseTables('uploads', 'users')) {
        const { pool } = await import('../../db/pool.js');
        await ensureStandardUsers(pool, 'userSuperAdmin');
      }
    });


    it('returns 201 with signed target for valid payload', async (ctx) => {
      if (!(await requireDatabaseTables('uploads', 'users'))) return ctx.skip();

      const res = await request(app)
        .post('/v1/uploads/sign')
        .set('Authorization', `Bearer ${token}`)
        .send({
          purpose: 'LISTING_PHOTO',
          contentType: 'image/jpeg',
          sizeBytes: 1048576,
          fileName: 'fresh-carrots.jpg',
        });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('uploadUrl');
      expect(res.body).toHaveProperty('fileUrl');
      expect(res.body).toHaveProperty('method', 'PUT');
      expect(res.body).toHaveProperty('expiresAt');
      expect(res.body).toHaveProperty('resumable', false);
      // Regression: the uploads-table row id must round-trip to the caller.
      expect(res.body).toHaveProperty('id');
      expect(typeof res.body.id).toBe('string');
    });
  });
});
