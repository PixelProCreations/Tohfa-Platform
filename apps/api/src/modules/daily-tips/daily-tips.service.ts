/**
 * daily-tips — business logic (BR-332, Tip of the Day).
 *
 * Takes a ResolvedScope, never a Request, so it is callable from a job, a script or a test.
 * Who may call which method is decided at the route by `requirePermission` against
 * docs/rbac.json (`daily_tips.manage` for the admin methods, `farmer.learning.view` for the
 * farmer feed); nothing here tests a role name. Tips are platform-wide editorial content, so
 * there is no row-level scope to narrow by: a `daily_tips.manage` holder sees every tip.
 *
 * The photo reuses the crop image / article photo mechanism unchanged (cropImage.ts):
 * `resolveImageUpload` with purpose DAILY_TIP_IMAGE checks the upload is the caller's own, is a
 * real JPEG/PNG/WebP whose bytes are in storage, and strips EXIF (BR-16) before it is attached;
 * `createCropImageSigner` turns the stored key into a 15-minute signed read URL per response.
 */
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { createCropImageSigner, resolveImageUpload } from '../crops/cropImage.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { UploadPurpose } from '../uploads/uploads.schema.js';
import { dailyTipsRepo, type DailyTipRow, type DailyTipsRepo, type UpdateDailyTipPatch } from './daily-tips.repo.js';
import {
  FARMER_DAILY_TIPS_MAX,
  type CreateDailyTipBody,
  type DailyTipAdmin,
  type DailyTipAdminListResponse,
  type FarmerDailyTip,
  type FarmerDailyTipListResponse,
  type UpdateDailyTipBody,
} from './daily-tips.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface DailyTipsServiceDeps {
  repo: DailyTipsRepo;
  db: Executor;
  runTx: TransactionRunner;
  /** Signs the photo's read URL. Defaults to the process-wide storage. */
  storage?: Pick<BlobStorage, 'generateReadUrl'>;
  /** Where an attached photo's bytes are checked (and, if they carry EXIF, rewritten). */
  imageStorage?: Pick<BlobStorage, 'download' | 'upload'>;
  uploads?: Pick<UploadsRepo, 'findById'>;
}

export interface DailyTipsService {
  list(scope: ResolvedScope): Promise<DailyTipAdminListResponse>;
  create(scope: ResolvedScope, body: CreateDailyTipBody): Promise<DailyTipAdmin>;
  update(scope: ResolvedScope, id: string, body: UpdateDailyTipBody): Promise<DailyTipAdmin>;
  remove(scope: ResolvedScope, id: string): Promise<void>;
  listForFarmer(scope: ResolvedScope): Promise<FarmerDailyTipListResponse>;
}

const ENTITY_TYPE = 'daily_tip';

/**
 * What the audit row records: the editable fields, with the photo by UPLOAD ID — never a signed
 * URL (a short-lived credential) and never the storage key.
 */
function auditImage(row: DailyTipRow): Record<string, unknown> {
  return {
    title: row.title,
    body: row.body,
    titleTa: row.title_ta,
    bodyTa: row.body_ta,
    imageUploadId: row.image_upload_id,
    isActive: row.is_active,
    sortOrder: row.sort_order,
  };
}

function notFound(id: string): AppError {
  return new AppError('NOT_FOUND', { detail: `No tip of the day with id ${id}.` });
}

export function createDailyTipsService(deps: Partial<DailyTipsServiceDeps> = {}): DailyTipsService {
  const repo = deps.repo ?? dailyTipsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? ((fn) => withTransaction(fn));
  const sign = createCropImageSigner(deps.storage ?? defaultBlobStorage);
  const attachDeps = { uploads: deps.uploads ?? uploadsRepo, storage: deps.imageStorage ?? defaultBlobStorage };

  async function toAdmin(row: DailyTipRow): Promise<DailyTipAdmin> {
    return {
      id: row.id,
      title: row.title,
      body: row.body,
      titleTa: row.title_ta,
      bodyTa: row.body_ta,
      imageUrl: await sign(row.image_storage_key),
      imageUploadId: row.image_upload_id,
      isActive: row.is_active,
      sortOrder: row.sort_order,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  /** BR-332b: the farmer view is an allow-list; nothing else on the row can reach a farmer. */
  async function toFarmer(row: DailyTipRow): Promise<FarmerDailyTip> {
    return {
      id: row.id,
      title: row.title,
      body: row.body,
      titleTa: row.title_ta,
      bodyTa: row.body_ta,
      imageUrl: await sign(row.image_storage_key),
    };
  }

  /** BR-332c: a NEW photo must pass the shared attach checks for purpose DAILY_TIP_IMAGE. */
  async function checkNewImage(tx: Executor, scope: ResolvedScope, uploadId: string): Promise<void> {
    await resolveImageUpload(tx, attachDeps, scope.userId, uploadId, {
      purpose: UploadPurpose.DAILY_TIP_IMAGE,
      field: 'imageUploadId',
    });
  }

  return {
    async list() {
      const rows = await repo.listAll(db);
      return { items: await Promise.all(rows.map(toAdmin)) };
    },

    async create(scope, body) {
      const row = await runTx(async (tx) => {
        const imageUploadId = body.imageUploadId ?? null;
        if (imageUploadId !== null) await checkNewImage(tx, scope, imageUploadId);

        const created = await repo.insert(tx, {
          title: body.title,
          body: body.body,
          titleTa: body.titleTa ?? null,
          bodyTa: body.bodyTa ?? null,
          imageUploadId,
          isActive: body.isActive ?? true,
          sortOrder: body.sortOrder ?? 0,
          createdBy: scope.userId,
        });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'daily_tip.create',
          entityType: ENTITY_TYPE,
          entityId: created.id,
          after: auditImage(created),
        });
        return created;
      });
      return toAdmin(row);
    },

    async update(scope, id, body) {
      const row = await runTx(async (tx) => {
        const before = await repo.lockById(tx, id);
        if (before === null) throw notFound(id);

        // A photo already on the tip is kept without re-checking whose upload it was, so a
        // second admin can edit the text of a colleague's tip (same contract as BR-269).
        if (
          body.imageUploadId !== undefined &&
          body.imageUploadId !== null &&
          body.imageUploadId !== before.image_upload_id
        ) {
          await checkNewImage(tx, scope, body.imageUploadId);
        }

        const patch: UpdateDailyTipPatch = {
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.body === undefined ? {} : { body: body.body }),
          ...(body.titleTa === undefined ? {} : { titleTa: body.titleTa }),
          ...(body.bodyTa === undefined ? {} : { bodyTa: body.bodyTa }),
          ...(body.imageUploadId === undefined ? {} : { imageUploadId: body.imageUploadId }),
          ...(body.isActive === undefined ? {} : { isActive: body.isActive }),
          ...(body.sortOrder === undefined ? {} : { sortOrder: body.sortOrder }),
        };
        const after = await repo.update(tx, id, patch);
        const beforeImage = auditImage(before);
        const afterImage = auditImage(after);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'daily_tip.update',
          entityType: ENTITY_TYPE,
          entityId: id,
          before: beforeImage,
          after: afterImage,
          changedFields: changedFields(beforeImage, afterImage),
        });
        return after;
      });
      return toAdmin(row);
    },

    async remove(scope, id) {
      await runTx(async (tx) => {
        const before = await repo.lockById(tx, id);
        if (before === null) throw notFound(id);
        await repo.delete(tx, id);
        // The photo file is not deleted (orphan sweep is a later job), so a rollback never loses it.
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'daily_tip.delete',
          entityType: ENTITY_TYPE,
          entityId: id,
          before: auditImage(before),
        });
      });
    },

    async listForFarmer() {
      const rows = await repo.listActive(db, FARMER_DAILY_TIPS_MAX);
      return { items: await Promise.all(rows.map(toFarmer)) };
    },
  };
}

/** The production instance. */
export const dailyTipsService: DailyTipsService = createDailyTipsService();
