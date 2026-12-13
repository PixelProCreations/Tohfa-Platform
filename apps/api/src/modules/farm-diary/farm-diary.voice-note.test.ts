/**
 * BR-272 unit tests (probe, resolver, upload signing, diary voice-note create/update/audit).
 * Written test-first before the S1 implementation.
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import {
  probeMp4Audio,
  VOICE_NOTE_MAX_BYTES_PER_SECOND,
} from '../../storage/audioProbe.js';
import type { UploadsRepo, UploadRow } from '../uploads/uploads.repo.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { AllowedMimeType } from '../../storage/imageProcessor.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import type { CropsService } from '../crops/crops.service.js';
import type { FarmsService } from '../farms/farms.service.js';
import {
  attachDiaryPhotoBody,
  createDiaryEntryBody,
  updateDiaryEntryBody,
} from './farm-diary.schema.js';
import type { DiaryEntryRecord, FarmDiaryRepo } from './farm-diary.repo.js';
import {
  createAdminFarmerDiaryService,
  createFarmDiaryService,
} from './farm-diary.service.js';
import { resolveVoiceNoteUpload } from './voiceNote.js';

function u32(n: number): Buffer {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function u64(n: number | bigint): Buffer {
  const b = Buffer.allocUnsafe(8);
  b.writeBigUInt64BE(BigInt(n), 0);
  return b;
}

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'ascii'), body]);
}

function buildValidM4a(options: {
  durationSeconds?: number;
  timescale?: number;
  version?: 0 | 1;
  handler?: string;
  extraTrackHandler?: string;
  moovAfterMdat?: boolean;
  includeMvhd?: boolean;
  timescaleOverride?: number;
  durationOverride?: number;
} = {}): Buffer {
  const timescale = options.timescaleOverride ?? options.timescale ?? 1000;
  const durationUnits =
    options.durationOverride ?? Math.round((options.durationSeconds ?? 10) * timescale);
  const version = options.version ?? 0;
  const handler = options.handler ?? 'soun';
  const includeMvhd = options.includeMvhd ?? true;

  const ftyp = box('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A mp42', 'latin1'));

  let mvhd: Buffer = Buffer.alloc(0);
  if (includeMvhd) {
    if (version === 0) {
      mvhd = box(
        'mvhd',
        Buffer.from([0, 0, 0, 0]),
        u32(0),
        u32(0),
        u32(timescale),
        u32(durationUnits),
        Buffer.alloc(76),
      );
    } else {
      mvhd = box(
        'mvhd',
        Buffer.from([1, 0, 0, 0]),
        u64(0),
        u64(0),
        u32(timescale),
        u64(durationUnits),
        Buffer.alloc(76),
      );
    }
  }

  const hdlr = (code: string) =>
    box('hdlr', Buffer.from([0, 0, 0, 0]), u32(0), Buffer.from(code, 'ascii'), Buffer.alloc(12));
  const trak = (code: string) => box('trak', box('mdia', hdlr(code)));

  const moovChildren = [mvhd, trak(handler)];
  if (options.extraTrackHandler !== undefined) {
    moovChildren.push(trak(options.extraTrackHandler));
  }
  const moov = box('moov', ...moovChildren);
  const mdat = box('mdat', Buffer.from([1, 2, 3, 4, 5, 6]));

  return options.moovAfterMdat === true
    ? Buffer.concat([ftyp, mdat, moov])
    : Buffer.concat([ftyp, moov, mdat]);
}

function makeUploadsRepo(initial: UploadRow[] = []): { repo: UploadsRepo; rows: Map<string, UploadRow> } {
  const rows = new Map<string, UploadRow>(initial.map((r) => [r.id, r]));
  const repo: UploadsRepo = {
    async createUpload(_db, params) {
      const row: UploadRow = {
        id: newId(),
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
      };
      rows.set(row.id, row);
      return row;
    },
    async findByKey(_db, key) {
      for (const r of rows.values()) {
        if (r.storage_key === key) return r;
      }
      return null;
    },
    async findById(_db, id) {
      return rows.get(id) ?? null;
    },
  };
  return { repo, rows };
}

async function catchAppError(p: Promise<unknown>): Promise<AppError> {
  const err = await p.then(
    () => {
      throw new Error('Expected promise to reject');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

describe('BR-272a: DIARY_VOICE_NOTE upload signing', () => {
  const farmerActor = {
    userId: IDS.userFarmer,
    roles: [{ code: RoleCode.FARMER }],
    farmerId: IDS.farmer,
    customerId: null,
  };

  it('BR-272a: DIARY_VOICE_NOTE accepts audio/mp4, audio/x-m4a and audio/aac, forces .m4a even with x.html fileName, and keeps isPublic=false', async () => {
    const storage = new InMemoryBlobStorage();
    const { repo, rows } = makeUploadsRepo();
    const service = createUploadsService(storage, repo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });

    for (const contentType of ['audio/mp4', 'audio/x-m4a', 'audio/aac'] as const) {
      const target = await service.signUpload(farmerActor, {
        purpose: 'DIARY_VOICE_NOTE',
        contentType: contentType as unknown as AllowedMimeType,
        sizeBytes: 120_000,
        fileName: 'x.html',
      });
      expect(target.storageKey).toMatch(/^diary_voice_note\/[0-9a-f-]+\.m4a$/);
      const saved = rows.get(target.id);
      expect(saved?.is_public).toBe(false);
    }
  });

  it('BR-272a: DIARY_VOICE_NOTE rejects image/jpeg and application/pdf with 422 on body.contentType', async () => {
    const storage = new InMemoryBlobStorage();
    const { repo } = makeUploadsRepo();
    const service = createUploadsService(storage, repo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });

    for (const badType of ['image/jpeg', 'application/pdf'] as const) {
      const err = await catchAppError(
        service.signUpload(farmerActor, {
          purpose: 'DIARY_VOICE_NOTE',
          contentType: badType,
          sizeBytes: 1024,
        }),
      );
      expect(err.status).toBe(422);
      expect(err.errors?.['body.contentType']).toBeDefined();
    }
  });

  it('BR-272a: non-audio purposes (DIARY_PHOTO, CROP_IMAGE) reject audio/mp4 with 422', async () => {
    const storage = new InMemoryBlobStorage();
    const { repo } = makeUploadsRepo();
    const service = createUploadsService(storage, repo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });
    const superActor = {
      userId: IDS.userSuperAdmin,
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      farmerId: null,
      customerId: null,
    };

    for (const purpose of ['DIARY_PHOTO', 'CROP_IMAGE'] as const) {
      const err = await catchAppError(
        service.signUpload(superActor, {
          purpose,
          contentType: 'audio/mp4' as unknown as AllowedMimeType,
          sizeBytes: 1024,
        }),
      );
      expect(err.status).toBe(422);
      expect(err.errors?.['body.contentType']).toBeDefined();
    }
  });

  it('BR-272a: DIARY_VOICE_NOTE sizeBytes = cap is 201 and sizeBytes = cap + 1 is 422 on body.sizeBytes', async () => {
    const storage = new InMemoryBlobStorage();
    const { repo } = makeUploadsRepo();
    const service = createUploadsService(storage, repo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });
    const cap = 60 * VOICE_NOTE_MAX_BYTES_PER_SECOND;

    const ok = await service.signUpload(farmerActor, {
      purpose: 'DIARY_VOICE_NOTE',
      contentType: 'audio/mp4' as unknown as AllowedMimeType,
      sizeBytes: cap,
    });
    expect(ok.storageKey.endsWith('.m4a')).toBe(true);

    const err = await catchAppError(
      service.signUpload(farmerActor, {
        purpose: 'DIARY_VOICE_NOTE',
        contentType: 'audio/mp4' as unknown as AllowedMimeType,
        sizeBytes: cap + 1,
      }),
    );
    expect(err.status).toBe(422);
    expect(err.errors?.['body.sizeBytes']).toBeDefined();
  });

  it('BR-272a: CUSTOMER, MAIN_WH_ADMIN, SUB_WH_ADMIN, FARMER_ADMIN get 403; applicant sibling gets 403', async () => {
    const storage = new InMemoryBlobStorage();
    const { repo } = makeUploadsRepo();
    const service = createUploadsService(storage, repo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });

    // Applicant sibling (no userId / uploadedBy)
    const applicantErr = await catchAppError(
      service.signUploadForOwner(
        { entityType: 'farmer_application', entityId: newId(), isPublic: false },
        {
          purpose: 'DIARY_VOICE_NOTE',
          contentType: 'audio/mp4' as unknown as AllowedMimeType,
          sizeBytes: 2048,
        },
      ),
    );
    expect(applicantErr.status).toBe(403);

    const app = createApp();
    for (const roleCode of [
      RoleCode.CUSTOMER,
      RoleCode.MAIN_WH_ADMIN,
      RoleCode.SUB_WH_ADMIN,
      RoleCode.FARMER_ADMIN,
    ]) {
      const token = signAccessToken({
        sub: newId(),
        roles: [
          roleCode === RoleCode.SUB_WH_ADMIN
            ? { code: roleCode, warehouseId: IDS.warehouseOoty }
            : roleCode === RoleCode.FARMER_ADMIN
              ? { code: roleCode, zoneId: IDS.zoneNorth }
              : { code: roleCode },
        ],
        farmerId: null,
        customerId: roleCode === RoleCode.CUSTOMER ? IDS.customer : null,
      });
      const res = await request(app)
        .post('/v1/uploads/sign')
        .set('Authorization', `Bearer ${token}`)
        .send({ purpose: 'DIARY_VOICE_NOTE', contentType: 'audio/mp4', sizeBytes: 4096 });
      expect(res.status, roleCode).toBe(403);
    }
  });
});

describe('BR-272b: probeMp4Audio and resolveVoiceNoteUpload', () => {
  it('BR-272b: probeMp4Audio reads v0/v1 mvhd with moov before and after mdat', () => {
    const v0Before = buildValidM4a({ durationSeconds: 42.4, version: 0, moovAfterMdat: false });
    expect(probeMp4Audio(v0Before)?.durationSeconds).toBeCloseTo(42.4, 2);

    const v1After = buildValidM4a({ durationSeconds: 18.75, version: 1, moovAfterMdat: true });
    expect(probeMp4Audio(v1After)?.durationSeconds).toBeCloseTo(18.75, 2);
  });

  it('BR-272b: probeMp4Audio returns null for JPEG, PDF, ADTS, random bytes, truncated boxes, overrun size, vide track, duration 0', () => {
    expect(probeMp4Audio(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBeNull(); // JPEG
    expect(probeMp4Audio(Buffer.from('%PDF-1.7\n1 0 obj', 'ascii'))).toBeNull(); // PDF
    expect(probeMp4Audio(Buffer.from([0xff, 0xf1, 0x50, 0x80, 0, 0, 0]))).toBeNull(); // ADTS
    expect(probeMp4Audio(Buffer.from('not-a-media-container-at-all'))).toBeNull(); // random
    expect(probeMp4Audio(buildValidM4a().subarray(0, 14))).toBeNull(); // truncated
    expect(probeMp4Audio(Buffer.concat([u32(9999), Buffer.from('ftypM4A ', 'ascii')]))).toBeNull(); // size past end
    expect(probeMp4Audio(buildValidM4a({ handler: 'vide' }))).toBeNull(); // video-only
    expect(probeMp4Audio(buildValidM4a({ extraTrackHandler: 'vide' }))).toBeNull(); // audio + video
    expect(probeMp4Audio(buildValidM4a({ durationOverride: 0 }))).toBeNull(); // mvhd duration 0
  });

  it('BR-272b: resolveVoiceNoteUpload checks all 8 conditions cleanly on body.voiceNoteUploadId and hides foreign ownership', async () => {
    const storage = new InMemoryBlobStorage();
    const goodAudio = buildValidM4a({ durationSeconds: 12 });
    const ownedKey = 'diary_voice_note/good.m4a';
    await storage.upload(ownedKey, goodAudio, 'audio/mp4');

    const foreignId = newId();
    const missingId = newId();
    const wrongPurposeId = newId();
    const wrongMimeId = newId();
    const emptyBytesId = newId();
    const oversizeId = newId();
    const badAudioId = newId();
    const tooShortId = newId();
    const tooLongId = newId();
    const alreadyAttachedId = newId();
    const okId = newId();

    await storage.upload('diary_voice_note/oversize.m4a', Buffer.concat([goodAudio, Buffer.alloc(60 * VOICE_NOTE_MAX_BYTES_PER_SECOND)]), 'audio/mp4');
    await storage.upload('diary_voice_note/bad.m4a', Buffer.from([0xff, 0xf1, 0x50, 0x80]), 'audio/mp4');
    await storage.upload('diary_voice_note/short.m4a', buildValidM4a({ durationSeconds: 0.3 }), 'audio/mp4');
    await storage.upload('diary_voice_note/long.m4a', buildValidM4a({ durationSeconds: 61.6 }), 'audio/mp4');
    await storage.upload('diary_voice_note/attached.m4a', goodAudio, 'audio/mp4');
    await storage.upload('diary_photo/photo.jpg', goodAudio, 'audio/mp4');
    await storage.upload('diary_voice_note/pdf.m4a', goodAudio, 'application/pdf');

    const baseRow = (id: string, key: string, mime = 'audio/mp4', owner: string = IDS.userFarmer): UploadRow => ({
      id,
      storage_key: key,
      bucket: 'local',
      mime_type: mime,
      size_bytes: '100',
      checksum: null,
      entity_type: null,
      entity_id: null,
      is_public: false,
      uploaded_by: owner,
      created_at: new Date(),
    });

    const { repo } = makeUploadsRepo([
      baseRow(foreignId, ownedKey, 'audio/mp4', newId()),
      baseRow(wrongPurposeId, 'diary_photo/photo.jpg', 'audio/mp4'),
      baseRow(wrongMimeId, 'diary_voice_note/pdf.m4a', 'application/pdf'),
      baseRow(emptyBytesId, 'diary_voice_note/missing_bytes.m4a', 'audio/mp4'),
      baseRow(oversizeId, 'diary_voice_note/oversize.m4a', 'audio/mp4'),
      baseRow(badAudioId, 'diary_voice_note/bad.m4a', 'audio/mp4'),
      baseRow(tooShortId, 'diary_voice_note/short.m4a', 'audio/mp4'),
      baseRow(tooLongId, 'diary_voice_note/long.m4a', 'audio/mp4'),
      baseRow(alreadyAttachedId, 'diary_voice_note/attached.m4a', 'audio/mp4'),
      baseRow(okId, ownedKey, 'audio/mp4'),
    ]);

    const deps = {
      uploads: repo,
      storage,
      isUploadAttached: async (_db: unknown, uploadId: string) => uploadId === alreadyAttachedId,
    };
    const db = {} as Parameters<typeof resolveVoiceNoteUpload>[0];

    const missingErr = await catchAppError(resolveVoiceNoteUpload(db, deps, IDS.userFarmer, missingId, 60));
    const foreignErr = await catchAppError(resolveVoiceNoteUpload(db, deps, IDS.userFarmer, foreignId, 60));
    expect(missingErr.status).toBe(422);
    expect(foreignErr.status).toBe(422);
    expect(missingErr.detail).toBe(foreignErr.detail);
    expect(foreignErr.errors?.['body.voiceNoteUploadId']).toBeDefined();

    for (const id of [wrongPurposeId, wrongMimeId, emptyBytesId, oversizeId, badAudioId, tooShortId, tooLongId, alreadyAttachedId]) {
      const err = await catchAppError(resolveVoiceNoteUpload(db, deps, IDS.userFarmer, id, 60));
      expect(err.status, id).toBe(422);
      expect(err.errors?.['body.voiceNoteUploadId'], id).toBeDefined();
    }

    const resolved = await resolveVoiceNoteUpload(db, deps, IDS.userFarmer, okId, 60);
    expect(resolved).toEqual({ storageKey: ownedKey, durationS: 12 });
  });
});

describe('BR-272c / BR-272e: diary voice-note schemas, service and audit (mocked)', () => {
  const PLOT_ID = newId();
  const CROP_ID = newId();

  function setupService() {
    const storage = new InMemoryBlobStorage();
    const { repo: uploadsRepo } = makeUploadsRepo();
    const entries = new Map<string, DiaryEntryRecord>();
    const auditRows: unknown[] = [];

    const fakeRepo = {
      async findActiveSubActivityScope() {
        return 'CROP' as const;
      },
      async isSubActivityAllowedForFarmCrop() {
        return true;
      },
      async isPlotOwnedByFarmer() {
        return true;
      },
      async findGrowingCropOnPlot() {
        return CROP_ID;
      },
      async getVoiceNoteMaxSeconds() {
        return 60;
      },
      async isVoiceNoteUploadAttached(_db: unknown, uploadId: string, excludeEntryId?: string) {
        for (const e of entries.values()) {
          if (e.voiceNoteUploadId === uploadId && e.id !== excludeEntryId) return true;
        }
        return false;
      },
      async createEntry(_db: unknown, data: Record<string, unknown>) {
        const id = newId();
        entries.set(id, {
          id,
          plotId: data.plotId as string,
          plotName: 'Plot A',
          farmCropId: data.farmCropId as string,
          cropName: 'Tomato',
          appliesTo: 'CROP',
          categoryKey: data.categoryKey as string,
          subActivityKey: data.subActivityKey as string,
          minutes: data.minutes as number,
          notes: (data.notes as string | null) ?? null,
          activityOn: (data.activityOn as string | null) ?? '2026-09-01',
          activityTime: (data.activityTime as string | null) ?? null,
          loggedAt: new Date().toISOString(),
          totalLabourCostPaise: 0,
          createdAt: new Date().toISOString(),
          updatedAt: null,
          createdByAdminId: (data.createdByAdminId as string | null) ?? null,
          createdByAdminName: null,
          addedOnBehalf: data.createdByAdminId !== null,
          activityFields: (data.activityFields as Record<string, unknown>) ?? {},
          voiceNoteUploadId: (data.voiceNoteUploadId as string | null) ?? null,
          voiceNoteKey: (data.voiceNoteKey as string | null) ?? null,
          voiceNoteDurationS: (data.voiceNoteDurationS as number | null) ?? null,
          workers: [],
          photos: [],
        });
        return id;
      },
      async replaceWorkers() {},
      async findEntry(_db: unknown, _farmerId: string, entryId: string) {
        return entries.get(entryId) ?? null;
      },
      async updateEntry(_db: unknown, _farmerId: string, entryId: string, patch: Record<string, unknown>) {
        const cur = entries.get(entryId);
        if (!cur) return false;
        entries.set(entryId, {
          ...cur,
          ...patch,
          updatedAt: new Date().toISOString(),
        });
        return true;
      },
      async findVisibleFarmerId(_db: unknown, _filter: unknown, farmerId: string) {
        return farmerId;
      },
    } as unknown as FarmDiaryRepo;

    const fakeDb = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('INSERT INTO audit_log')) {
          auditRows.push(params);
          return { rows: [{ id: newId() }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    } as never;

    const uploadsSvc = createUploadsService(storage, uploadsRepo, {
      getVoiceNoteMaxSeconds: async () => 60,
    });
    const service = createFarmDiaryService({
      repo: fakeRepo,
      db: fakeDb,
      runTx: async (fn) => fn(fakeDb),
      farmsSvc: {} as FarmsService,
      cropsSvc: {} as CropsService,
      voiceNoteDeps: {
        uploads: uploadsRepo,
        storage,
        sign: (k) => (k ? storage.generateReadUrl(k, 15) : Promise.resolve(null)),
      },
    });
    const adminService = createAdminFarmerDiaryService({
      repo: fakeRepo,
      db: fakeDb,
      runTx: async (fn) => fn(fakeDb),
      voiceNoteSigner: (k) => (k ? storage.generateReadUrl(k, 15) : Promise.resolve(null)),
    });

    return { storage, uploadsSvc, service, adminService, entries, auditRows };
  }

  it('BR-272c: schemas strictly reject legacy voiceNoteKey and voiceNoteDurationS', () => {
    expect(() =>
      createDiaryEntryBody.parse({
        plotId: PLOT_ID,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 20,
        voiceNoteKey: 'diary_voice_note/x.m4a',
      }),
    ).toThrow();
    expect(() =>
      createDiaryEntryBody.parse({
        plotId: PLOT_ID,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 20,
        voiceNoteDurationS: 10,
      }),
    ).toThrow();
    expect(() =>
      updateDiaryEntryBody.parse({ voiceNoteKey: 'diary_voice_note/x.m4a' }),
    ).toThrow();
    expect(() =>
      updateDiaryEntryBody.parse({ voiceNoteDurationS: 10 }),
    ).toThrow();
    expect(attachDiaryPhotoBody).toBeDefined();
  });

  it('BR-272c: rounds 42.4->42 and 60.6->60, rejects 61.6 and 0.3 with nothing written, replaces and clears cleanly', async () => {
    const { storage, uploadsSvc, service, entries } = setupService();
    const farmerScope: ResolvedScope = aScope({
      level: ScopeLevel.OWN,
      roleCode: RoleCode.FARMER,
      permission: 'farmer.diary.create_own',
      farmerId: IDS.farmer,
      userId: IDS.userFarmer,
    });
    const actor = {
      userId: IDS.userFarmer,
      roles: [{ code: RoleCode.FARMER }],
      farmerId: IDS.farmer,
      customerId: null,
    };

    const uploadWithAudio = async (seconds: number) => {
      const buf = buildValidM4a({ durationSeconds: seconds });
      const target = await uploadsSvc.signUpload(actor, {
        purpose: 'DIARY_VOICE_NOTE',
        contentType: 'audio/mp4' as unknown as AllowedMimeType,
        sizeBytes: buf.length,
      });
      await storage.upload(target.storageKey, buf, 'audio/mp4');
      return target.id;
    };

    const u42 = await uploadWithAudio(42.4);
    const e1 = await service.createEntry(farmerScope, {
      plotId: PLOT_ID,
      categoryKey: 'water_mgmt',
      subActivityKey: 'water_mgmt.irrigation',
      minutes: 20,
      activityFields: { irrigationMethod: 'DRIP' },
      workers: [],
      voiceNoteUploadId: u42,
    });
    expect(e1.voiceNoteDurationS).toBe(42);
    expect(e1.voiceNoteUrl).toContain('diary_voice_note/');
    expect((e1 as Record<string, unknown>).voiceNoteKey).toBeUndefined();

    const u60 = await uploadWithAudio(60.6);
    const updated = await service.updateEntry(farmerScope, e1.id, { voiceNoteUploadId: u60 });
    expect(updated.voiceNoteDurationS).toBe(60);
    expect(updated.voiceNoteUrl).not.toBe(e1.voiceNoteUrl);

    const onlyNotes = await service.updateEntry(farmerScope, e1.id, { notes: 'kept note' });
    expect(onlyNotes.voiceNoteDurationS).toBe(60);
    expect(onlyNotes.voiceNoteUrl).toBe(updated.voiceNoteUrl);

    const cleared = await service.updateEntry(farmerScope, e1.id, { voiceNoteUploadId: null });
    expect(cleared.voiceNoteUrl).toBeNull();
    expect(cleared.voiceNoteDurationS).toBeNull();

    const beforeCount = entries.size;
    for (const badSec of [61.6, 0.3]) {
      const badId = await uploadWithAudio(badSec);
      const err = await catchAppError(
        service.createEntry(farmerScope, {
          plotId: PLOT_ID,
          categoryKey: 'water_mgmt',
          subActivityKey: 'water_mgmt.irrigation',
          minutes: 20,
          activityFields: { irrigationMethod: 'DRIP' },
          workers: [],
          voiceNoteUploadId: badId,
        }),
      );
      expect(err.status).toBe(422);
      expect(entries.size).toBe(beforeCount);
    }
  });

  it('BR-272e: admin on-behalf refuses voiceNoteUploadId, and admin note edit writes safe audit image', async () => {
    const { storage, uploadsSvc, service, adminService, auditRows } = setupService();
    const farmerScope: ResolvedScope = aScope({
      level: ScopeLevel.OWN,
      roleCode: RoleCode.FARMER,
      permission: 'farmer.diary.create_own',
      farmerId: IDS.farmer,
      userId: IDS.userFarmer,
    });
    const superScope: ResolvedScope = aScope({
      level: ScopeLevel.ALL,
      roleCode: RoleCode.SUPER_ADMIN,
      permission: 'farmer.farm_records.manage',
      userId: IDS.userSuperAdmin,
    });

    const buf = buildValidM4a({ durationSeconds: 15 });
    const signed = await uploadsSvc.signUpload(
      { userId: IDS.userFarmer, roles: [{ code: RoleCode.FARMER }], farmerId: IDS.farmer, customerId: null },
      { purpose: 'DIARY_VOICE_NOTE', contentType: 'audio/mp4' as unknown as AllowedMimeType, sizeBytes: buf.length },
    );
    await storage.upload(signed.storageKey, buf, 'audio/mp4');

    const created = await service.createEntry(farmerScope, {
      plotId: PLOT_ID,
      categoryKey: 'water_mgmt',
      subActivityKey: 'water_mgmt.irrigation',
      minutes: 20,
      activityFields: { irrigationMethod: 'DRIP' },
      workers: [],
      voiceNoteUploadId: signed.id,
    });

    const createErr = await catchAppError(
      adminService.createEntry(superScope, IDS.farmer, {
        plotId: PLOT_ID,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 20,
        activityFields: { irrigationMethod: 'DRIP' },
        workers: [],
        voiceNoteUploadId: signed.id,
      }),
    );
    expect(createErr.status).toBe(422);

    const updateErr = await catchAppError(
      adminService.updateEntry(superScope, IDS.farmer, created.id, { voiceNoteUploadId: null }),
    );
    expect(updateErr.status).toBe(422);

    await adminService.updateEntry(superScope, IDS.farmer, created.id, { notes: 'admin typo fix' });
    const serializedAudit = JSON.stringify(auditRows);
    expect(serializedAudit).toContain(signed.id);
    expect(serializedAudit).not.toContain('http');
    expect(serializedAudit).not.toContain('diary_voice_note/');
  });
});
