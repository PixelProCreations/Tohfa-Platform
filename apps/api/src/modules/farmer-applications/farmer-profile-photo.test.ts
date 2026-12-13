/**
 * BR-259: a farmer's own profile photo (PATCH /farmers/me `photoUploadId`, GET /farmers/me
 * `photoUrl`). Unit tests against a mocked repo, upload lookup, storage and sanitiser; the one
 * EXIF test runs the REAL sanitiser (sharp) against an in-memory storage so "EXIF stripped" is
 * proven on bytes, not on a spy.
 */
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { PoolClient } from 'pg';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { anActor, IDS } from '../../test/factories.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import type { FarmerApplicationsRepo, FarmerProfileRow } from './farmer-applications.repo.js';
import { updateFarmerProfileBody } from './farmer-applications.schema.js';
import { createFarmerApplicationsService } from './farmer-applications.service.js';

const FARMER_USER = IDS.userFarmer;
const OTHER_USER = IDS.userSubWhAdmin;
const UPLOAD_ID = '20000000-0000-4000-8000-0000000000a1';
const PHOTO_KEY = 'profile_photo/5f0c2a8e-0000-4000-8000-000000000001.jpg';
const OLD_KEY = 'profile_photo/5f0c2a8e-0000-4000-8000-000000000099.jpg';

function aProfileRow(overrides: Partial<FarmerProfileRow> = {}): FarmerProfileRow {
  return {
    id: IDS.farmer,
    user_id: FARMER_USER,
    tohfa_farmer_id: 'TOHFA-F-2026-0001',
    full_name: 'Murugan S',
    mobile: '+919812345678',
    email: null,
    email_verified_at: null,
    verified_email: null,
    alt_mobile: null,
    preferred_locale: 'ta',
    zone_id: null,
    zone_name: null,
    farming_experience_years: 15,
    farming_type: null,
    address_line1: '12 Organic Valley',
    village: 'Ithalar',
    taluk: 'Ooty',
    district: 'The Nilgiris',
    aadhaar_last4: '4321',
    kyc_status: 'VERIFIED',
    application_status: 'APPROVED',
    overall_rating: null,
    rating_tier_code: null,
    is_market_blocked: false,
    market_block_reason: null,
    dob: null,
    gender: null,
    photo_key: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function anUpload(overrides: Partial<UploadRow> = {}): UploadRow {
  return {
    id: UPLOAD_ID,
    storage_key: PHOTO_KEY,
    bucket: 'test',
    mime_type: 'image/jpeg',
    size_bytes: '1234',
    checksum: null,
    entity_type: null,
    entity_id: null,
    is_public: false,
    uploaded_by: FARMER_USER,
    created_at: new Date(),
    ...overrides,
  };
}

interface Harness {
  service: ReturnType<typeof createFarmerApplicationsService>;
  updates: Array<Record<string, unknown>>;
  sanitize: ReturnType<typeof vi.fn>;
  readUrl: ReturnType<typeof vi.fn>;
}

function harness(opts: {
  profile?: Partial<FarmerProfileRow>;
  upload?: UploadRow | null;
  stored?: Buffer | null;
}): Harness {
  let row = aProfileRow(opts.profile);
  const updates: Array<Record<string, unknown>> = [];
  const repo = {
    findFarmerByUserId: async () => row,
    findFarmerById: async () => row,
    updateFarmerProfile: async (_db: unknown, _id: string, u: Record<string, unknown>) => {
      updates.push(u);
      if (u['photoKey'] !== undefined) row = { ...row, photo_key: u['photoKey'] as string | null };
      return row;
    },
  } as unknown as FarmerApplicationsRepo;
  const uploads: Pick<UploadsRepo, 'findById'> = {
    findById: async (_db, id) => (opts.upload !== undefined && opts.upload?.id === id ? opts.upload : null),
  };
  const readUrl = vi.fn(async (key: string, minutes?: number) => `https://blob.test/${key}?sig=short&ttl=${minutes}`);
  const sanitize = vi.fn(async () => ({ sanitizedBuffer: Buffer.from('clean'), mimeType: 'image/jpeg' }));
  const service = createFarmerApplicationsService(repo, undefined, {
    uploads,
    photoStorage: {
      generateReadUrl: readUrl,
      download: async () => (opts.stored === undefined ? Buffer.from('raw-jpeg-bytes') : opts.stored),
    },
    sanitizeImage: sanitize,
    transaction: stubTransaction,
  });
  return { service, updates, sanitize, readUrl };
}

const farmer = () => anActor({ userId: FARMER_USER, farmerId: IDS.farmer });

// BR-302: the profile save runs in a transaction with an audit row; this stub stands in for the
// database (the audit INSERT ... RETURNING id answers one row).
const stubTx = { query: async () => ({ rows: [{ id: 'audit-row' }], rowCount: 1 }) } as unknown as PoolClient;
const stubTransaction = async <T>(fn: (tx: PoolClient) => Promise<T>): Promise<T> => fn(stubTx);

describe('BR-259: farmer profile photo', () => {
  it('BR-259a: GET /farmers/me carries photoUrl as a short-lived signed read URL, never the storage key', async () => {
    const h = harness({ profile: { photo_key: PHOTO_KEY } });
    const profile = (await h.service.getMyProfile(farmer())) as Record<string, unknown>;

    expect(profile['photoUrl']).toMatch(/^https:\/\/blob\.test\/profile_photo\/.+\?sig=/);
    expect(h.readUrl).toHaveBeenCalledWith(PHOTO_KEY, expect.any(Number));
    const ttl = h.readUrl.mock.calls[0]![1] as number;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
    expect(profile).not.toHaveProperty('photoKey');
    expect(profile).not.toHaveProperty('photo_key');
  });

  it('BR-259a: photoUrl is present-and-null for a farmer without a photo', async () => {
    const h = harness({});
    const profile = (await h.service.getMyProfile(farmer())) as Record<string, unknown>;
    expect(profile).toHaveProperty('photoUrl', null);
    expect(h.readUrl).not.toHaveBeenCalled();
  });

  it('BR-259b: rejects a photoUploadId owned by another user with 422 and writes nothing', async () => {
    const h = harness({ upload: anUpload({ uploaded_by: OTHER_USER }) });
    await expect(h.service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(h.updates).toHaveLength(0);
    expect(h.sanitize).not.toHaveBeenCalled();
  });

  it('BR-259b: rejects an unknown photoUploadId with 422', async () => {
    const h = harness({ upload: null });
    await expect(h.service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(h.updates).toHaveLength(0);
  });

  it('BR-259b: rejects an upload signed for a purpose other than PROFILE_PHOTO with 422', async () => {
    const h = harness({ upload: anUpload({ storage_key: 'farmer_document/5f0c2a8e-0000-4000-8000-000000000001.jpg' }) });
    await expect(h.service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(h.updates).toHaveLength(0);
  });

  it('BR-259b: rejects an upload whose bytes never arrived with 422', async () => {
    const h = harness({ upload: anUpload(), stored: null });
    await expect(h.service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(h.updates).toHaveLength(0);
  });

  it('BR-259c: an accepted photo is re-sanitised (EXIF/GPS stripped) before its key is stored', async () => {
    const h = harness({ upload: anUpload() });
    const updated = (await h.service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID })) as Record<string, unknown>;

    expect(h.sanitize).toHaveBeenCalledWith(PHOTO_KEY, Buffer.from('raw-jpeg-bytes'));
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]).toMatchObject({ photoKey: PHOTO_KEY });
    expect(updated['photoUrl']).toMatch(/\?sig=/);
    expect(updated).not.toHaveProperty('photoKey');
  });

  it('BR-259d: photoUploadId null removes the photo', async () => {
    const h = harness({ profile: { photo_key: OLD_KEY } });
    const updated = (await h.service.updateMyProfile(farmer(), { photoUploadId: null })) as Record<string, unknown>;

    expect(h.updates[0]).toMatchObject({ photoKey: null });
    expect(updated).toHaveProperty('photoUrl', null);
    expect(h.sanitize).not.toHaveBeenCalled();
  });

  it('BR-259d: omitting photoUploadId leaves the stored photo untouched', async () => {
    const h = harness({ profile: { photo_key: OLD_KEY } });
    await h.service.updateMyProfile(farmer(), { fullName: 'Murugan Selvam' });

    expect(h.updates[0]).not.toHaveProperty('photoKey');
  });

  it('BR-259e: PATCH body accepts photoUploadId as a uuid or null and rejects anything else', () => {
    expect(updateFarmerProfileBody.safeParse({ photoUploadId: UPLOAD_ID }).success).toBe(true);
    expect(updateFarmerProfileBody.safeParse({ photoUploadId: null }).success).toBe(true);
    expect(updateFarmerProfileBody.safeParse({ photoUploadId: 'profile_photo/x.jpg' }).success).toBe(false);
  });

  it('BR-16 / BR-259c: the stored farmer profile photo carries no EXIF or GPS (real sanitiser)', async () => {
    const withExif = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 90, g: 160, b: 70 } } })
      .withMetadata({
        exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'Farm at 11.3530, 76.7959' } },
      })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();

    const storage = new InMemoryBlobStorage();
    await storage.upload(PHOTO_KEY, withExif, 'image/jpeg');
    const uploadsSvc = createUploadsService(storage);
    let row = aProfileRow();
    const repo = {
      findFarmerByUserId: async () => row,
      findFarmerById: async () => row,
      updateFarmerProfile: async (_db: unknown, _id: string, u: { photoKey?: string | null }) => {
        if (u.photoKey !== undefined) row = { ...row, photo_key: u.photoKey };
        return row;
      },
    } as unknown as FarmerApplicationsRepo;
    const service = createFarmerApplicationsService(repo, undefined, {
      uploads: { findById: async () => anUpload() },
      photoStorage: storage,
      sanitizeImage: (key, buf) => uploadsSvc.processAndSanitizeImage(key, buf),
      transaction: stubTransaction,
    });

    await service.updateMyProfile(farmer(), { photoUploadId: UPLOAD_ID });

    const stored = await storage.download(PHOTO_KEY);
    expect(stored).not.toBeNull();
    expect((await sharp(stored!).metadata()).exif).toBeUndefined();
  });

  it('BR-259f: a farmer signing a PROFILE_PHOTO upload is never recorded as a public upload', async () => {
    const created: Array<{ isPublic?: boolean | undefined }> = [];
    const repo: UploadsRepo = {
      createUpload: async (_db, params) => {
        created.push(params);
        return anUpload({ storage_key: params.storageKey, is_public: params.isPublic ?? false });
      },
      findByKey: async () => null,
      findById: async () => null,
    };
    const svc = createUploadsService(new InMemoryBlobStorage(), repo);
    await svc.signUpload(farmer(), { purpose: 'PROFILE_PHOTO', contentType: 'image/jpeg', sizeBytes: 1000 });
    expect(created[0]!.isPublic).toBe(false);
  });

  it('BR-259: findFarmerByUserId and findFarmerById select farmers.photo_key', async () => {
    const { farmerApplicationsRepo } = await import('./farmer-applications.repo.js');
    const sqls: string[] = [];
    const executor = {
      query: async (sql: string) => {
        sqls.push(sql);
        return { rows: [], rowCount: 0 };
      },
    } as unknown as PoolClient;
    await farmerApplicationsRepo.findFarmerByUserId(executor, FARMER_USER);
    await farmerApplicationsRepo.findFarmerById(executor, IDS.farmer);
    for (const sql of sqls) expect(sql).toMatch(/f\.photo_key\b/);
  });
});
