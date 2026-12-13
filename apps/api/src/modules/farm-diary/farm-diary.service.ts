/**
 * Farm Diary business logic (BR-40..BR-45).
 *
 * Two services live here, sharing one repo:
 *   - createFarmDiaryService          farmer-facing `/farmers/me/diary/*`
 *   - createDiaryTaxonomyAdminService admin taxonomy management `/admin/diary/*`
 *
 * OWNERSHIP (BR-40 / BR-43). Every farmer-facing method resolves the owner
 * from `scope.farmerId` and nothing else — there is no client-supplied
 * farmerId anywhere in the request schemas. That holds even for a
 * SUPER_ADMIN/TOHFA_ADMIN whose rbac grant on `farmer.diary.*` is `all`: these
 * are `/me` endpoints, so "all" cannot mean "every farmer's diary" here. An
 * actor with no farmer profile gets NOT_FOUND, the same as farm-ratings'
 * getMyRating. The owner id goes into the repo's WHERE clause, so a foreign
 * entry is simply not matched and the caller sees NOT_FOUND / an empty list,
 * never a 403 that would confirm the row exists (requirePermission.ts, §4).
 */
import { checkDiaryActivityFields } from '@tohfa/shared-types';
import { writeAuditLog, changedFields } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { cropsService, type CropsService } from '../crops/crops.service.js';
import { farmsService, type FarmsService } from '../farms/farms.service.js';
import { farmerScopeFilter } from '../admin-farmers/admin-farmers.service.js';
import type { BlobStorage } from '../../storage/blobStorage.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { defaultCropImageAttachDeps, type CropImageSigner } from '../crops/cropImage.js';
import {
  farmDiaryRepo,
  type DiaryEntryRecord,
  type EntryCursor,
  type FarmDiaryRepo,
  type UpdateEntryPatch,
  type WorkerRowInput,
} from './farm-diary.repo.js';
import { resolveVoiceNoteUpload, signVoiceNote } from './voiceNote.js';
import type {
  AdminDiaryCategoriesListResponse,
  AttachDiaryPhotoBody,
  CreateDiaryActivitiesBody,
  CreateDiaryActivitiesResponse,
  CreateDiaryCategoryBody,
  CreateDiaryEntryBody,
  CreateDiarySubActivityBody,
  DiaryActiveCropResponse,
  DiaryAppliesTo,
  DiaryCalendarQuery,
  DiaryCalendarResponse,
  DiaryCategoryResponse,
  DiaryEntryResponse,
  DiaryPhotoResponse,
  DiaryPlotResponse,
  DiarySubActivityResponse,
  DiaryTaxonomyResponse,
  DiaryTaxonomySubActivityResponse,
  DiaryWorkerInput,
  ListDiaryEntriesQuery,
  ListDiaryEntriesResponse,
  UpdateDiaryCategoryBody,
  UpdateDiaryEntryBody,
  UpdateDiarySubActivityBody,
} from './farm-diary.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface VoiceNoteServiceDeps {
  uploads: Pick<UploadsRepo, 'findById'>;
  storage: Pick<BlobStorage, 'download'>;
  sign?: CropImageSigner;
}

export interface FarmDiaryServiceDeps {
  repo: FarmDiaryRepo;
  db: Executor;
  runTx: TransactionRunner;
  /** The farms module owns `farms`/`plots`; injectable so tests can supply a fake. */
  farmsSvc: FarmsService;
  /** The crops module owns `farm_crops`; injectable so tests can supply a fake. */
  cropsSvc: CropsService;
  /** BR-272: optional voice note upload/storage/signer deps (default real repo+storage). */
  voiceNoteDeps?: VoiceNoteServiceDeps;
}

/**
 * Upper bound of the Postgres `integer` column behind wage_rate_paise. A value
 * above it is not a plausible hourly wage and would otherwise surface as a raw
 * database overflow instead of the BR-44b domain error.
 */
const PG_INTEGER_MAX = 2_147_483_647;

/** Storage-key prefix the uploads module issues for purpose DIARY_PHOTO (`<purpose lowercased>/<uuid><ext>`). */
const DIARY_PHOTO_KEY_PREFIX = 'diary_photo/';

/** Server-side pending owner design default (D5) — single switch next to the rule. */
export const DIARY_SERVER_DESIGN_DEFAULTS = {
  /** D5: reject activityOn dates in the future relative to today in Asia/Kolkata. */
  allowFutureActivityDate: false,
} as const;

function todayAsiaKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** BR-268 (D5): disallow future diary activity dates when `allowFutureActivityDate` is false. */
function assertActivityOnNotFuture(activityOn: string | undefined): void {
  if (DIARY_SERVER_DESIGN_DEFAULTS.allowFutureActivityDate || activityOn === undefined) return;
  if (activityOn > todayAsiaKolkata()) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'activityOn cannot be in the future.',
      errors: { 'body.activityOn': ['cannot be in the future'] },
      meta: { activityOn },
    });
  }
}

/** BR-267: validate per-sub-activity `activityFields` shape, types, codes and ranges. */
function assertActivityFieldsValid(subActivityKey: string, activityFields: unknown): void {
  const fieldErrors = checkDiaryActivityFields(subActivityKey, activityFields);
  const keys = Object.keys(fieldErrors);
  if (keys.length === 0) return;

  const bodyErrors: Record<string, string[]> = {};
  for (const key of keys) {
    bodyErrors[`body.${key}`] = fieldErrors[key]!;
  }
  throw new AppError('VALIDATION_FAILED', {
    detail: `activityFields contains invalid values for "${subActivityKey}".`,
    errors: bodyErrors,
    meta: { subActivityKey },
  });
}

// ---------------------------------------------------------------------------
// Shared validation helpers
// ---------------------------------------------------------------------------

function ownFarmerId(scope: ResolvedScope): string {
  if (scope.farmerId === undefined) {
    throw new AppError('NOT_FOUND', { detail: 'No farmer profile for the current actor.' });
  }
  return scope.farmerId;
}

function entryNotFound(entryId: string): AppError {
  return new AppError('NOT_FOUND', { detail: `No diary entry with id ${entryId} is visible to you.` });
}

/** BR-42c. `minutes` is optional in zod so that a missing value reaches this check. */
function assertMinutes(minutes: number | undefined): number {
  if (minutes === undefined || minutes <= 0) {
    throw new AppError('DIARY_MINUTES_REQUIRED', {
      detail: 'minutes is required and must be greater than zero.',
      meta: { minutes: minutes ?? null },
    });
  }
  return minutes;
}

/** BR-44a / BR-44b, per worker. Returns the rows ready for the repo. */
function validateWorkers(workers: readonly DiaryWorkerInput[]): WorkerRowInput[] {
  return workers.map((worker, index) => {
    if (!(worker.hoursWorked > 0 && worker.hoursWorked <= 24)) {
      throw new AppError('DIARY_WORKER_HOURS_INVALID', {
        detail: `workers[${index}].hoursWorked must be greater than 0 and at most 24.`,
        meta: { index, hoursWorked: worker.hoursWorked },
      });
    }
    // Integer paise only (root CLAUDE.md §2.2): 250.5 paise is a float
    // pretending to be money.
    if (!Number.isInteger(worker.wageRatePaise) || worker.wageRatePaise <= 0 || worker.wageRatePaise > PG_INTEGER_MAX) {
      throw new AppError('DIARY_WAGE_RATE_INVALID', {
        detail: `workers[${index}].wageRatePaise must be a positive whole number of paise.`,
        meta: { index, wageRatePaise: worker.wageRatePaise },
      });
    }
    return {
      workerId: worker.workerId ?? null,
      name: worker.name,
      role: worker.role ?? null,
      hoursWorked: worker.hoursWorked,
      wageRatePaise: worker.wageRatePaise,
      paymentStatus: worker.paymentStatus,
    };
  });
}

/**
 * BR-273: every linked row must name a live registered worker on one of THIS entry's farmer's
 * farms (the farmer's own for a farmer write, the target farmer's for an admin on-behalf write).
 * Another farmer's worker, a removed worker and a non-existent id all get the same 422 with the
 * same message, so the check cannot be used to probe for other farmers' worker ids (BR-36).
 * Runs on the caller's transaction BEFORE any write.
 */
async function assertLinkedWorkersOwned(
  repo: FarmDiaryRepo,
  db: Executor,
  farmerId: string,
  workers: readonly WorkerRowInput[],
): Promise<void> {
  const requested = [...new Set(workers.flatMap((w) => (w.workerId === null ? [] : [w.workerId])))];
  if (requested.length === 0) return;
  const linkable = new Set(await repo.findLinkableWorkerIds(db, farmerId, requested));
  const errors: Record<string, string[]> = {};
  workers.forEach((worker, index) => {
    if (worker.workerId !== null && !linkable.has(worker.workerId)) {
      errors[`body.workers.${index}.workerId`] = ['is not a registered worker on your farm'];
    }
  });
  if (Object.keys(errors).length > 0) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'A linked worker must be a registered, active worker on your farm.',
      errors,
    });
  }
}

/**
 * BR-42a / BR-45b: checked against the live taxonomy tables, inactive rows excluded. Returns the
 * category's kind (BR-271), which decides whether the entry needs a plot and a crop.
 */
async function assertActiveSubActivity(
  repo: FarmDiaryRepo,
  db: Executor,
  categoryKey: string,
  subActivityKey: string,
): Promise<DiaryAppliesTo> {
  const appliesTo = await repo.findActiveSubActivityScope(db, categoryKey, subActivityKey);
  if (appliesTo === null) {
    throw new AppError('DIARY_INVALID_SUB_ACTIVITY', {
      detail: `"${subActivityKey}" is not an active sub-activity of category "${categoryKey}".`,
      meta: { categoryKey, subActivityKey },
    });
  }
  return appliesTo;
}

/**
 * BR-271: crop links (BR-258) only mean something for a CROP category — a FARM entry has no crop
 * to filter by. A non-empty `cropIds` for a FARM category is refused rather than silently stored.
 */
function assertNoCropLinksForFarmCategory(appliesTo: DiaryAppliesTo, categoryKey: string, cropIds: readonly string[] | undefined): void {
  if (appliesTo === 'FARM' && cropIds !== undefined && cropIds.length > 0) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `Category "${categoryKey}" is a FARM category: its activities are not about a crop and cannot be limited to crops.`,
      errors: { 'body.cropIds': ['must be empty for a FARM category'] },
      meta: { categoryKey },
    });
  }
}

/**
 * BR-258: an activity linked to crop types is accepted only for an entry whose crop is one of
 * them; an activity with no links is accepted for every crop. Checked against the entry's
 * resolved farm crop (never a client-supplied crop type), on the caller's transaction.
 */
async function assertSubActivityAllowedForCrop(
  repo: FarmDiaryRepo,
  db: Executor,
  subActivityKey: string,
  farmCropId: string,
): Promise<void> {
  const ok = await repo.isSubActivityAllowedForFarmCrop(db, subActivityKey, farmCropId);
  if (!ok) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `"${subActivityKey}" is limited to other crops and cannot be logged for this crop.`,
      errors: { 'body.subActivityKey': ['is not available for this crop'] },
      meta: { subActivityKey, farmCropId },
    });
  }
}

/** BR-258: the taxonomy row plus its crop links, built field by field (allow-list). */
function withCropIds(sub: DiarySubActivityResponse, links: Map<string, string[]>): DiaryTaxonomySubActivityResponse {
  return {
    key: sub.key,
    categoryKey: sub.categoryKey,
    name: sub.name,
    nameTa: sub.nameTa,
    sortOrder: sub.sortOrder,
    isActive: sub.isActive,
    cropIds: links.get(sub.key) ?? [],
  };
}

/**
 * BR-258: a crop set from a request body — de-duplicated, ascending, every id a live crop_master
 * row. 422 naming `body.cropIds` otherwise. Runs on the caller's transaction BEFORE any write, so
 * a bad id leaves nothing behind.
 */
async function resolveLiveCropIds(repo: FarmDiaryRepo, db: Executor, requested: readonly string[]): Promise<string[]> {
  const cropIds = [...new Set(requested)].sort();
  const live = new Set(await repo.findLiveCropIds(db, cropIds));
  const unknownCrops = cropIds.filter((id) => !live.has(id));
  if (unknownCrops.length > 0) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `Unknown or deleted crop id(s): ${unknownCrops.join(', ')}`,
      errors: { 'body.cropIds': [`unknown or deleted crop id(s): ${unknownCrops.join(', ')}`] },
    });
  }
  return cropIds;
}

/**
 * The list cursor is opaque base64url JSON of the last row's
 * (activityOn, loggedAt, id). The response envelope `{ items, page: {
 * nextCursor, hasMore } }` matches certifications/allocations; the cursor
 * itself is a composite rather than their bare `id < cursor`, because entries
 * are ordered by activity date and random UUIDs do not sort by date.
 */
function encodeCursor(cursor: EntryCursor): string {
  return Buffer.from(JSON.stringify([cursor.activityOn, cursor.loggedAt, cursor.id]), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): EntryCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      typeof parsed[0] === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      !Number.isNaN(Date.parse(parsed[1])) &&
      typeof parsed[2] === 'string' &&
      /^[0-9a-f-]{36}$/i.test(parsed[2])
    ) {
      return { activityOn: parsed[0], loggedAt: parsed[1], id: parsed[2] };
    }
  } catch {
    // fall through to the typed error below
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

// ---------------------------------------------------------------------------
// Farmer-facing service
// ---------------------------------------------------------------------------

export interface FarmDiaryService {
  listPlots(scope: ResolvedScope): Promise<{ items: DiaryPlotResponse[] }>;
  listActiveCrops(scope: ResolvedScope, plotId: string): Promise<{ items: DiaryActiveCropResponse[] }>;
  getTaxonomy(scope: ResolvedScope): Promise<DiaryTaxonomyResponse>;
  createEntry(scope: ResolvedScope, body: CreateDiaryEntryBody): Promise<DiaryEntryResponse>;
  listEntries(scope: ResolvedScope, query: ListDiaryEntriesQuery): Promise<ListDiaryEntriesResponse>;
  getCalendar(scope: ResolvedScope, query: DiaryCalendarQuery): Promise<DiaryCalendarResponse>;
  getEntry(scope: ResolvedScope, entryId: string): Promise<DiaryEntryResponse>;
  updateEntry(scope: ResolvedScope, entryId: string, body: UpdateDiaryEntryBody): Promise<DiaryEntryResponse>;
  deleteEntry(scope: ResolvedScope, entryId: string): Promise<void>;
  attachPhoto(scope: ResolvedScope, entryId: string, body: AttachDiaryPhotoBody): Promise<DiaryPhotoResponse>;
  deletePhoto(scope: ResolvedScope, entryId: string, photoId: string): Promise<void>;
}

async function toWireEntry(
  record: DiaryEntryRecord,
  signer: CropImageSigner,
  canListenVoiceNote = true,
): Promise<DiaryEntryResponse> {
  const hasNote = canListenVoiceNote && record.voiceNoteUploadId !== null && record.voiceNoteKey !== null;
  const voiceNoteUrl = hasNote ? await signer(record.voiceNoteKey) : null;
  const { voiceNoteUploadId: _omitUploadId, voiceNoteKey: _omitKey, ...rest } = record;
  return {
    ...rest,
    voiceNoteUrl,
    voiceNoteDurationS: hasNote ? record.voiceNoteDurationS : null,
  };
}

function toAuditImage(record: DiaryEntryRecord): Omit<DiaryEntryRecord, 'voiceNoteKey'> {
  // BR-272e: audit snapshots keep voiceNoteUploadId and duration, never signed URLs or raw keys.
  const { voiceNoteKey: _omitKey, ...image } = record;
  return image;
}

async function createEntryForFarmer(
  repo: FarmDiaryRepo,
  tx: Executor,
  farmerId: string,
  userId: string | null,
  body: CreateDiaryEntryBody,
  createdByAdminId: string | null = null,
  voiceDeps?: VoiceNoteServiceDeps,
): Promise<DiaryEntryRecord> {
  const minutes = assertMinutes(body.minutes); // BR-42c
  const workers = validateWorkers(body.workers); // BR-44a/b
  assertActivityOnNotFuture(body.activityOn); // BR-268 (D5)
  assertActivityFieldsValid(body.subActivityKey, body.activityFields); // BR-267

  const appliesTo = await assertActiveSubActivity(repo, tx, body.categoryKey, body.subActivityKey); // BR-42a

  // BR-271: the category decides the kind. A FARM entry never carries a crop; a CROP entry
  // always has a plot (the database CHECK diary_entries_crop_entry_has_plot backs this up).
  if (appliesTo === 'FARM' && body.farmCropId !== undefined) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `"${body.categoryKey}" is a FARM category: its entries are not about a crop, so farmCropId must be omitted.`,
      errors: { 'body.farmCropId': ['must be omitted for a FARM activity'] },
      meta: { categoryKey: body.categoryKey },
    });
  }
  if (appliesTo === 'CROP' && body.plotId === undefined) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `"${body.categoryKey}" is a CROP category: plotId is required.`,
      errors: { 'body.plotId': ['is required for a CROP activity'] },
      meta: { categoryKey: body.categoryKey },
    });
  }

  // Optional for FARM (a location such as "fence at Upper terrace"), required for CROP. Either
  // way it must be the farmer's own plot; a foreign one is indistinguishable from absent (BR-40a).
  const plotId = body.plotId ?? null;
  if (plotId !== null) {
    const owned = await repo.isPlotOwnedByFarmer(tx, plotId, farmerId);
    if (!owned) {
      throw new AppError('NOT_FOUND', { detail: `No plot with id ${plotId} is visible to you.` });
    }
  }

  let farmCropId: string | null = null;
  if (appliesTo === 'CROP') {
    // Unchanged BR-42b / BR-258 path. plotId is non-null here (checked above).
    farmCropId = await repo.findGrowingCropOnPlot(tx, plotId!, body.farmCropId);
    if (farmCropId === null) {
      throw new AppError('DIARY_NO_ACTIVE_CROP', {
        detail: `Plot ${plotId} has no crop in status GROWING${body.farmCropId === undefined ? '' : ` with id ${body.farmCropId}`}.`,
        meta: { plotId },
      });
    }
    await assertSubActivityAllowedForCrop(repo, tx, body.subActivityKey, farmCropId); // BR-258
  }

  await assertLinkedWorkersOwned(repo, tx, farmerId, workers); // BR-273

  let voiceNoteUploadId: string | null = null;
  let voiceNoteKey: string | null = null;
  let voiceNoteDurationS: number | null = null;
  if (body.voiceNoteUploadId !== undefined && userId !== null) {
    const maxSeconds = await repo.getVoiceNoteMaxSeconds(tx);
    const resolved = await resolveVoiceNoteUpload(
      tx,
      {
        uploads: voiceDeps?.uploads ?? uploadsRepo,
        storage: voiceDeps?.storage ?? defaultCropImageAttachDeps.storage,
        isUploadAttached: (dbExec, id, excludeId) => repo.isVoiceNoteUploadAttached(dbExec, id, excludeId),
      },
      userId,
      body.voiceNoteUploadId,
      maxSeconds,
    );
    voiceNoteUploadId = body.voiceNoteUploadId;
    voiceNoteKey = resolved.storageKey;
    voiceNoteDurationS = resolved.durationS;
  }

  let entryId: string;
  try {
    entryId = await repo.createEntry(tx, {
      farmerId,
      plotId,
      farmCropId,
      categoryKey: body.categoryKey,
      subActivityKey: body.subActivityKey,
      activityFields: body.activityFields,
      minutes,
      notes: body.notes ?? null,
      activityOn: body.activityOn ?? null,
      activityTime: body.activityTime ?? null,
      voiceNoteUploadId,
      voiceNoteKey,
      voiceNoteDurationS,
      createdByAdminId,
    });
  } catch (error) {
    if (isUniqueViolation(error) && voiceNoteUploadId !== null) {
      throw new AppError('VALIDATION_FAILED', {
        detail: 'This voice note is already attached to another diary entry.',
        errors: { 'body.voiceNoteUploadId': ['is already attached to another diary entry'] },
      });
    }
    throw error;
  }

  if (workers.length > 0) {
    await repo.replaceWorkers(tx, entryId, workers);
  }

  const created = await repo.findEntry(tx, farmerId, entryId);
  if (created === null) throw entryNotFound(entryId);
  return created;
}

async function updateEntryForFarmer(
  repo: FarmDiaryRepo,
  tx: Executor,
  farmerId: string,
  userId: string | null,
  entryId: string,
  body: UpdateDiaryEntryBody,
  voiceDeps?: VoiceNoteServiceDeps,
): Promise<{ before: DiaryEntryRecord; after: DiaryEntryRecord }> {
  if (body.minutes !== undefined) assertMinutes(body.minutes); // BR-42c
  if (body.activityOn !== undefined) assertActivityOnNotFuture(body.activityOn); // BR-268 (D5)
  const workers = body.workers === undefined ? undefined : validateWorkers(body.workers); // BR-44a/b

  const before = await repo.findEntry(tx, farmerId, entryId);
  if (before === null) throw entryNotFound(entryId);
  if (workers !== undefined) await assertLinkedWorkersOwned(repo, tx, farmerId, workers); // BR-273

  if (body.activityFields !== undefined || body.subActivityKey !== undefined) {
    assertActivityFieldsValid(
      body.subActivityKey ?? before.subActivityKey,
      body.activityFields ?? before.activityFields,
    ); // BR-267
  }

  if (body.categoryKey !== undefined || body.subActivityKey !== undefined) {
    const appliesTo = await assertActiveSubActivity(
      repo,
      tx,
      body.categoryKey ?? before.categoryKey,
      body.subActivityKey ?? before.subActivityKey,
    );
    // BR-271: an entry's kind is not editable (its crop and plot are not, BR-43). Checked only
    // when the category actually changes, so an older CROP entry already filed under a category
    // later made FARM (e.g. farm_maintenance before 0234) can still be edited within it.
    if (body.categoryKey !== undefined && body.categoryKey !== before.categoryKey && appliesTo !== before.appliesTo) {
      throw new AppError('VALIDATION_FAILED', {
        detail: `A ${before.appliesTo} entry cannot be moved to the ${appliesTo} category "${body.categoryKey}"; delete it and log a new entry instead.`,
        errors: { 'body.categoryKey': [`must be a ${before.appliesTo} category for this entry`] },
        meta: { categoryKey: body.categoryKey, entryAppliesTo: before.appliesTo },
      });
    }
  }
  // BR-258: moving an entry onto a crop-limited activity is checked like a create. The entry's
  // crop cannot change on edit, so an unchanged sub-activity needs no re-check. A FARM entry has
  // no crop to check against (BR-271).
  if (body.subActivityKey !== undefined && body.subActivityKey !== before.subActivityKey && before.farmCropId !== null) {
    await assertSubActivityAllowedForCrop(repo, tx, body.subActivityKey, before.farmCropId);
  }

  const patch: UpdateEntryPatch = {};
  if (body.categoryKey !== undefined) patch.categoryKey = body.categoryKey;
  if (body.subActivityKey !== undefined) patch.subActivityKey = body.subActivityKey;
  if (body.minutes !== undefined) patch.minutes = body.minutes;
  if (body.activityFields !== undefined) patch.activityFields = body.activityFields;
  if (body.notes !== undefined) patch.notes = body.notes;
  if (body.activityOn !== undefined) patch.activityOn = body.activityOn;
  if (body.activityTime !== undefined) patch.activityTime = body.activityTime;

  if (body.voiceNoteUploadId === null) {
    patch.voiceNoteUploadId = null;
    patch.voiceNoteKey = null;
    patch.voiceNoteDurationS = null;
  } else if (body.voiceNoteUploadId !== undefined && userId !== null) {
    const maxSeconds = await repo.getVoiceNoteMaxSeconds(tx);
    const resolved = await resolveVoiceNoteUpload(
      tx,
      {
        uploads: voiceDeps?.uploads ?? uploadsRepo,
        storage: voiceDeps?.storage ?? defaultCropImageAttachDeps.storage,
        isUploadAttached: (dbExec, id, excludeId) => repo.isVoiceNoteUploadAttached(dbExec, id, excludeId),
      },
      userId,
      body.voiceNoteUploadId,
      maxSeconds,
      entryId,
    );
    patch.voiceNoteUploadId = body.voiceNoteUploadId;
    patch.voiceNoteKey = resolved.storageKey;
    patch.voiceNoteDurationS = resolved.durationS;
  }

  let updated: boolean;
  try {
    updated = await repo.updateEntry(tx, farmerId, entryId, patch);
  } catch (error) {
    if (isUniqueViolation(error) && patch.voiceNoteUploadId !== undefined && patch.voiceNoteUploadId !== null) {
      throw new AppError('VALIDATION_FAILED', {
        detail: 'This voice note is already attached to another diary entry.',
        errors: { 'body.voiceNoteUploadId': ['is already attached to another diary entry'] },
      });
    }
    throw error;
  }
  if (!updated) throw entryNotFound(entryId);

  if (workers !== undefined) {
    await repo.replaceWorkers(tx, entryId, workers);
  }

  const after = await repo.findEntry(tx, farmerId, entryId);
  if (after === null) throw entryNotFound(entryId);
  return { before, after };
}

async function listEntriesForFarmer(
  repo: FarmDiaryRepo,
  db: Executor,
  farmerId: string,
  query: ListDiaryEntriesQuery,
): Promise<ListDiaryEntriesResponse> {
  const cursor = query.cursor !== undefined && query.cursor.length > 0 ? decodeCursor(query.cursor) : undefined;
  const { items, next } = await repo.listEntries(db, {
    farmerId,
    date: query.date,
    monthStart: query.month === undefined ? undefined : `${query.month}-01`,
    plotId: query.plotId,
    categoryKey: query.categoryKey,
    farmCropId: query.farmCropId,
    appliesTo: query.appliesTo,
    addedOnBehalf: query.addedOnBehalf,
    cursor,
    limit: query.limit,
  });
  return {
    items,
    page: { nextCursor: next === null ? null : encodeCursor(next), hasMore: next !== null },
  };
}

export function createFarmDiaryService(deps: Partial<FarmDiaryServiceDeps> = {}): FarmDiaryService {
  const repo = deps.repo ?? farmDiaryRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const farmsSvc: FarmsService = deps.farmsSvc ?? farmsService;
  const cropsSvc: CropsService = deps.cropsSvc ?? cropsService;
  const voiceDeps = deps.voiceNoteDeps;
  const voiceSigner = voiceDeps?.sign ?? signVoiceNote;

  return {
    async listPlots(scope) {
      ownFarmerId(scope);
      // A farmer's operation can have more than one `farms` row (no
      // uniqueness constraint on farms.farmer_id — only `is_primary` is
      // unique per farmer, db/migrations/0003), so every one of the
      // farmer's own farms is listed and their plots flattened into one
      // picker list. Ownership itself is enforced by farmsService (BR-40's
      // doctrine applies there identically): scope.farmerId never leaves
      // this process.
      const farms = await farmsSvc.list(scope);
      const plotsByFarm = await Promise.all(farms.map((farm) => farmsSvc.listPlots(scope, farm.id)));
      return {
        items: plotsByFarm.flat().map((plot) => ({
          id: plot.id,
          name: plot.name,
          areaAcres: plot.areaAcres,
        })),
      };
    },

    async listActiveCrops(scope, plotId) {
      ownFarmerId(scope);
      // cropsService re-derives ownership itself (plots -> farms.farmer_id)
      // and returns an empty page for a foreign plotId rather than 403/404
      // (root CLAUDE.md §2.1), which is exactly the behaviour this picker
      // needs. BR-46 guarantees at most one GROWING crop per plot, so
      // `limit: 1` is enough to get the whole answer in one query.
      const { items } = await cropsSvc.listFarmCrops(scope, plotId, { status: 'GROWING', limit: 1 });
      return {
        items: items.map((crop) => ({
          id: crop.id,
          cropName: crop.cropName,
          plantedOn: crop.plantedOn,
        })),
      };
    },

    async getTaxonomy(scope) {
      ownFarmerId(scope);
      const { categories, subActivities } = await repo.listActiveTaxonomy(db);
      // BR-258: the crop links of the listed (active) rows, in one extra query.
      const links = await repo.cropIdsBySubActivity(db, subActivities.map((sub) => sub.key));
      return {
        categories: categories.map((category) => ({
          ...category,
          subActivities: subActivities
            .filter((sub) => sub.categoryKey === category.key)
            .map((sub) => withCropIds(sub, links)),
        })),
      };
    },

    async createEntry(scope, body) {
      const farmerId = ownFarmerId(scope);
      assertMinutes(body.minutes); // BR-42c
      validateWorkers(body.workers); // BR-44a/b
      const created = await runTx((tx) => createEntryForFarmer(repo, tx, farmerId, scope.userId, body, null, voiceDeps));
      return toWireEntry(created, voiceSigner, true);
    },

    async listEntries(scope, query) {
      return listEntriesForFarmer(repo, db, ownFarmerId(scope), query);
    },

    async getCalendar(scope, query) {
      const farmerId = ownFarmerId(scope);
      const days = await repo.calendarDays(db, farmerId, `${query.month}-01`);
      return { month: query.month, days };
    },

    async getEntry(scope, entryId) {
      const farmerId = ownFarmerId(scope);
      const entry = await repo.findEntry(db, farmerId, entryId);
      if (entry === null) throw entryNotFound(entryId); // BR-40a: foreign == absent
      return toWireEntry(entry, voiceSigner, true);
    },

    async updateEntry(scope, entryId, body) {
      const farmerId = ownFarmerId(scope);
      if (body.minutes !== undefined) assertMinutes(body.minutes);
      if (body.workers !== undefined) validateWorkers(body.workers);
      const updated = await runTx(async (tx) => (await updateEntryForFarmer(repo, tx, farmerId, scope.userId, entryId, body, voiceDeps)).after);
      return toWireEntry(updated, voiceSigner, true);
    },

    async deleteEntry(scope, entryId) {
      const farmerId = ownFarmerId(scope);
      // BR-43b: soft delete only. BR-43a: foreign entry matches nothing -> 404.
      const deleted = await repo.softDeleteEntry(db, farmerId, entryId);
      if (!deleted) throw entryNotFound(entryId);
    },

    async attachPhoto(scope, entryId, body) {
      const farmerId = ownFarmerId(scope);

      // Only keys the uploads module issued for purpose DIARY_PHOTO are
      // accepted. EXIF/GPS stripping (BR-16/BR-41) belongs to the uploads
      // pipeline (uploadsService.processAndSanitizeImage); this endpoint only
      // attaches the resulting key, like listings/goods-receipts do.
      if (!body.storageKey.startsWith(DIARY_PHOTO_KEY_PREFIX)) {
        throw new AppError('VALIDATION_FAILED', {
          detail: `storageKey must be issued by POST /uploads/sign with purpose DIARY_PHOTO.`,
          errors: { 'body.storageKey': [`must start with "${DIARY_PHOTO_KEY_PREFIX}"`] },
        });
      }

      return runTx(async (tx) => {
        const entry = await repo.findEntry(tx, farmerId, entryId);
        if (entry === null) throw entryNotFound(entryId);
        return repo.addPhoto(tx, entryId, body);
      });
    },

    async deletePhoto(scope, entryId, photoId) {
      const farmerId = ownFarmerId(scope);
      const deleted = await repo.deletePhoto(db, farmerId, entryId, photoId);
      if (!deleted) {
        throw new AppError('NOT_FOUND', { detail: `No photo with id ${photoId} is visible to you.` });
      }
    },
  };
}

export const farmDiaryService: FarmDiaryService = createFarmDiaryService();

// ---------------------------------------------------------------------------
// Admin taxonomy service (BR-45)
//
// Every mutation writes exactly one audit_log row through the SAME transaction
// client as the change (apps/api/CLAUDE.md "Transactions"). audit_log.entity_id
// is a uuid column and taxonomy rows are keyed by text, so entity_id is null
// and the key travels in the before/after snapshots instead.
// ---------------------------------------------------------------------------

export interface DiaryTaxonomyAdminService {
  listCategories(scope: ResolvedScope): Promise<AdminDiaryCategoriesListResponse>;
  createCategory(scope: ResolvedScope, body: CreateDiaryCategoryBody): Promise<DiaryCategoryResponse>;
  updateCategory(scope: ResolvedScope, key: string, body: UpdateDiaryCategoryBody): Promise<DiaryCategoryResponse>;
  createSubActivity(
    scope: ResolvedScope,
    categoryKey: string,
    body: CreateDiarySubActivityBody,
  ): Promise<DiaryTaxonomySubActivityResponse>;
  /** `body.cropIds`, when present, REPLACES the BR-258 crop links (`[]` = every crop). */
  updateSubActivity(
    scope: ResolvedScope,
    key: string,
    body: UpdateDiarySubActivityBody,
  ): Promise<DiaryTaxonomySubActivityResponse>;
  /** BR-258: a category (found or created) and its activities, crop-linked, in one transaction. */
  createActivities(scope: ResolvedScope, body: CreateDiaryActivitiesBody): Promise<CreateDiaryActivitiesResponse>;
}

/** Taxonomy key limits (farm-diary.schema.ts `taxonomyKey`, smallint sort_order). */
const TAXONOMY_KEY_MAX = 80;
/** A derived category key leaves room for `<categoryKey>.<activity slug>` within TAXONOMY_KEY_MAX. */
const CATEGORY_SLUG_MAX = 40;
const SORT_ORDER_MAX = 32767;

/** Collapses runs of whitespace; zod already trimmed. Used for the stored name. */
function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** BR-258 duplicate test: case- and whitespace-insensitive. */
function nameKey(name: string): string {
  return tidyName(name).toLowerCase();
}

/**
 * Key slug of a name, in the seeded taxonomy's style (`land_prep`, `land_prep.ploughing_tilling`):
 * lowercase ASCII letters and digits joined by `_`, accents folded. Empty when the name has no
 * Latin letter or digit at all.
 */
function slugOf(name: string, max: number): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
    .replace(/_+$/g, '');
}

export function createDiaryTaxonomyAdminService(
  deps: Partial<Pick<FarmDiaryServiceDeps, 'repo' | 'runTx' | 'db'>> = {},
): DiaryTaxonomyAdminService {
  const repo = deps.repo ?? farmDiaryRepo;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const db: Executor = deps.db ?? pool;

  function conflict(what: string, key: string): AppError {
    return new AppError('CONFLICT', { detail: `A diary ${what} with key "${key}" already exists.` });
  }

  return {
    async listCategories(_scope) {
      // BR-146 summary (counts) plus BR-256 nested taxonomy; the nesting is a pure
      // fold over two flat reads, in the order the repo already returned them.
      const summary = await repo.listCategoriesWithCounts(db);
      const { categories, subActivities } = await repo.listAllTaxonomy(db);
      // BR-258: every sub-activity's crop links, in one extra query.
      const links = await repo.cropIdsBySubActivity(db, subActivities.map((sub) => sub.key));
      const byCategory = new Map<string, DiaryTaxonomySubActivityResponse[]>();
      for (const row of subActivities) {
        const sub = withCropIds(row, links);
        const bucket = byCategory.get(sub.categoryKey);
        if (bucket === undefined) byCategory.set(sub.categoryKey, [sub]);
        else bucket.push(sub);
      }
      return {
        ...summary,
        categories: categories.map((category) => ({
          ...category,
          subActivities: byCategory.get(category.key) ?? [],
        })),
      };
    },

    async createCategory(scope, body) {
      return runTx(async (tx) => {
        if ((await repo.findCategory(tx, body.key)) !== null) throw conflict('category', body.key);
        let created: DiaryCategoryResponse;
        try {
          created = await repo.createCategory(tx, body);
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict('category', body.key);
          throw error;
        }
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'diary_taxonomy.category.create',
          entityType: 'diary_activity_category',
          entityId: null,
          after: created,
        });
        return created;
      });
    },

    async updateCategory(scope, key, body) {
      return runTx(async (tx) => {
        const before = await repo.findCategory(tx, key);
        if (before === null) throw new AppError('NOT_FOUND', { detail: `No diary category with key "${key}".` });

        // BR-271: a category becomes FARM only once none of its activities is limited to crops
        // (BR-258 links would be meaningless there). Existing entries keep their own kind.
        if (body.appliesTo === 'FARM' && before.appliesTo !== 'FARM') {
          const { subActivities } = await repo.listAllTaxonomy(tx);
          const keys = subActivities.filter((sub) => sub.categoryKey === key).map((sub) => sub.key);
          const links = await repo.cropIdsBySubActivity(tx, keys);
          const linked = keys.filter((subKey) => (links.get(subKey) ?? []).length > 0);
          if (linked.length > 0) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `Category "${key}" cannot become FARM while these activities are limited to crops: ${linked.join(', ')}. Clear their cropIds first.`,
              errors: { 'body.appliesTo': ['cannot be FARM while an activity of the category is limited to crops'] },
              meta: { categoryKey: key, linkedSubActivities: linked },
            });
          }
        }

        // Deactivation is `isActive: false` — an UPDATE, never a DELETE, so
        // entries already filed under it stay valid (BR-45).
        const after = await repo.updateCategory(tx, key, body);
        if (after === null) throw new AppError('NOT_FOUND', { detail: `No diary category with key "${key}".` });

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'diary_taxonomy.category.update',
          entityType: 'diary_activity_category',
          entityId: null,
          before,
          after,
          changedFields: changedFields(before, after),
        });
        return after;
      });
    },

    async createSubActivity(scope, categoryKey, body) {
      // Sub-activity keys are dotted under their category
      // (0021_farm_diary.sql: "land_prep" -> "land_prep.ploughing_tilling").
      if (!body.key.startsWith(`${categoryKey}.`) || body.key.length <= categoryKey.length + 1) {
        throw new AppError('VALIDATION_FAILED', {
          detail: `Sub-activity key must be "${categoryKey}.<name>".`,
          errors: { 'body.key': [`must start with "${categoryKey}."`] },
        });
      }

      return runTx(async (tx) => {
        const category = await repo.findCategory(tx, categoryKey);
        if (category === null) {
          throw new AppError('NOT_FOUND', { detail: `No diary category with key "${categoryKey}".` });
        }
        if ((await repo.findSubActivity(tx, body.key)) !== null) throw conflict('sub-activity', body.key);
        assertNoCropLinksForFarmCategory(category.appliesTo, categoryKey, body.cropIds); // BR-271
        const cropIds = await resolveLiveCropIds(repo, tx, body.cropIds ?? []); // BR-258

        let created: DiarySubActivityResponse;
        try {
          created = await repo.createSubActivity(tx, categoryKey, body);
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict('sub-activity', body.key);
          throw error;
        }
        await repo.insertSubActivityCrops(tx, created.key, cropIds);
        const withLinks = withCropIds(created, new Map([[created.key, cropIds]]));
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'diary_taxonomy.sub_activity.create',
          entityType: 'diary_sub_activity',
          entityId: null,
          after: withLinks,
        });
        return withLinks;
      });
    },

    async updateSubActivity(scope, key, body) {
      return runTx(async (tx) => {
        const current = await repo.findSubActivity(tx, key);
        if (current === null) throw new AppError('NOT_FOUND', { detail: `No diary sub-activity with key "${key}".` });

        // BR-258: validate the new crop set before writing anything. BR-271: none on a FARM category.
        const { cropIds: requestedCropIds, ...fields } = body;
        if (requestedCropIds !== undefined && requestedCropIds.length > 0) {
          const category = await repo.findCategory(tx, current.categoryKey);
          if (category !== null) assertNoCropLinksForFarmCategory(category.appliesTo, category.key, requestedCropIds);
        }
        const newCropIds = requestedCropIds === undefined ? undefined : await resolveLiveCropIds(repo, tx, requestedCropIds);

        const beforeLinks = await repo.cropIdsBySubActivity(tx, [key]);
        const before = withCropIds(current, beforeLinks);

        const updated = await repo.updateSubActivity(tx, key, fields);
        if (updated === null) throw new AppError('NOT_FOUND', { detail: `No diary sub-activity with key "${key}".` });
        if (newCropIds !== undefined) await repo.replaceSubActivityCrops(tx, key, newCropIds);
        const after = withCropIds(updated, newCropIds === undefined ? beforeLinks : new Map([[key, newCropIds]]));

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'diary_taxonomy.sub_activity.update',
          entityType: 'diary_sub_activity',
          entityId: null,
          before,
          after,
          changedFields: changedFields(before, after),
        });
        return after;
      });
    },

    async createActivities(scope, body) {
      return runTx(async (tx) => {
        // Crop links: de-duplicated, ascending, every id a live crop_master row (422 otherwise).
        const cropIds = await resolveLiveCropIds(repo, tx, body.cropIds);

        // The whole taxonomy (two queries) answers every lookup below: name match, taken keys,
        // the last sort orders. Nothing is written until every check has passed.
        const { categories, subActivities } = await repo.listAllTaxonomy(tx);

        // (a) The category: the one named by `key`, else the one with the same name, else a new one.
        let category: DiaryCategoryResponse | undefined;
        if (body.category.key !== undefined) {
          category = categories.find((c) => c.key === body.category.key);
          if (category === undefined) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `No diary category with key "${body.category.key}".`,
              errors: { 'body.category.key': ['is not an existing diary category'] },
            });
          }
        } else {
          const wanted = nameKey(body.category.name);
          category = categories.find((c) => nameKey(c.name) === wanted);
        }

        let newCategory: CreateDiaryCategoryBody | null = null;
        if (category === undefined) {
          const base = slugOf(body.category.name, CATEGORY_SLUG_MAX);
          if (base.length === 0) {
            throw new AppError('VALIDATION_FAILED', {
              detail: 'The category name needs at least one Latin letter or digit to form its key.',
              errors: { 'body.category.name': ['must contain a Latin letter or digit'] },
            });
          }
          // A different category may already own the slug (its name differs, or the name check
          // above would have found it): number the new key rather than reuse that category.
          const takenCategoryKeys = new Set(categories.map((c) => c.key));
          let key = base;
          for (let n = 2; takenCategoryKeys.has(key); n += 1) {
            const suffix = `_${n}`;
            key = `${base.slice(0, CATEGORY_SLUG_MAX - suffix.length).replace(/_+$/g, '')}${suffix}`;
          }
          const sortOrder = Math.max(0, ...categories.map((c) => c.sortOrder)) + 1;
          if (sortOrder > SORT_ORDER_MAX) {
            throw new AppError('VALIDATION_FAILED', { detail: 'No sort order left after the last diary category.' });
          }
          newCategory = {
            key,
            name: tidyName(body.category.name),
            nameTa: body.category.nameTa,
            sortOrder,
            appliesTo: body.category.appliesTo ?? 'CROP',
          };
        }
        const categoryKey = category?.key ?? newCategory!.key;

        // BR-271: an existing category keeps its kind (PATCH changes it); crop links only for CROP.
        if (category !== undefined && body.category.appliesTo !== undefined && body.category.appliesTo !== category.appliesTo) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `Category "${category.key}" is ${category.appliesTo}; change its kind with PATCH /admin/diary/categories/${category.key}.`,
            errors: { 'body.category.appliesTo': [`must be ${category.appliesTo} for the existing category "${category.key}"`] },
          });
        }
        assertNoCropLinksForFarmCategory(category?.appliesTo ?? newCategory!.appliesTo ?? 'CROP', categoryKey, cropIds);

        // (b) The activities: keyed `<categoryKey>.<slug>`, after the category's last one. A
        // duplicate (key taken, same name in the category, or a repeat in this request) rejects
        // the whole request before anything is written.
        const inCategory = subActivities.filter((s) => s.categoryKey === categoryKey);
        const takenKeys = new Set(subActivities.map((s) => s.key));
        const takenNames = new Set(inCategory.map((s) => nameKey(s.name)));
        let sortOrder = Math.max(0, ...inCategory.map((s) => s.sortOrder));
        const planned = body.activities.map((activity, index) => {
          const slug = slugOf(activity.name, TAXONOMY_KEY_MAX - categoryKey.length - 1);
          if (slug.length === 0) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `activities[${index}].name needs at least one Latin letter or digit to form its key.`,
              errors: { [`body.activities[${index}].name`]: ['must contain a Latin letter or digit'] },
            });
          }
          const key = `${categoryKey}.${slug}`;
          if (takenKeys.has(key) || takenNames.has(nameKey(activity.name))) {
            throw new AppError('CONFLICT', {
              detail: `A diary sub-activity "${tidyName(activity.name)}" (key "${key}") already exists in category "${categoryKey}" or is repeated in this request.`,
              errors: { [`body.activities[${index}].name`]: ['duplicates an existing or repeated activity'] },
            });
          }
          takenKeys.add(key);
          takenNames.add(nameKey(activity.name));
          sortOrder += 1;
          if (sortOrder > SORT_ORDER_MAX) {
            throw new AppError('VALIDATION_FAILED', { detail: `No sort order left in category "${categoryKey}".` });
          }
          return { key, name: tidyName(activity.name), nameTa: activity.nameTa, sortOrder };
        });

        // Writes, each audited exactly like its BR-45 single-row create, on this transaction.
        let created = false;
        if (newCategory !== null) {
          try {
            category = await repo.createCategory(tx, newCategory);
          } catch (error) {
            if (isUniqueViolation(error)) throw conflict('category', newCategory.key);
            throw error;
          }
          created = true;
          await writeAuditLog(tx, {
            actorId: scope.userId,
            actorRole: scope.roleCode,
            actionCode: 'diary_taxonomy.category.create',
            entityType: 'diary_activity_category',
            entityId: null,
            after: category,
          });
        }

        const activities: DiaryTaxonomySubActivityResponse[] = [];
        for (const plan of planned) {
          let sub: DiarySubActivityResponse;
          try {
            sub = await repo.createSubActivity(tx, categoryKey, plan);
          } catch (error) {
            if (isUniqueViolation(error)) throw conflict('sub-activity', plan.key);
            throw error;
          }
          await repo.insertSubActivityCrops(tx, sub.key, cropIds); // (c) same crop set for each
          const withLinks = withCropIds(sub, new Map([[sub.key, cropIds]]));
          await writeAuditLog(tx, {
            actorId: scope.userId,
            actorRole: scope.roleCode,
            actionCode: 'diary_taxonomy.sub_activity.create',
            entityType: 'diary_sub_activity',
            entityId: null,
            after: withLinks,
          });
          activities.push(withLinks);
        }

        const resolved = category!;
        return {
          category: {
            key: resolved.key,
            name: resolved.name,
            nameTa: resolved.nameTa,
            iconKey: resolved.iconKey,
            sortOrder: resolved.sortOrder,
            isActive: resolved.isActive,
            appliesTo: resolved.appliesTo,
            created,
          },
          activities,
        };
      });
    },
  };
}

export const diaryTaxonomyAdminService: DiaryTaxonomyAdminService = createDiaryTaxonomyAdminService();

export interface AdminDiaryReadOptions {
  /** V10: true only when the caller holds `farmer.diary.voice_note.listen` (never warehouse admins). */
  canListenVoiceNote?: boolean;
}

export interface AdminFarmerDiaryService {
  listEntries(
    scope: ResolvedScope,
    farmerId: string,
    query: ListDiaryEntriesQuery,
    options?: AdminDiaryReadOptions,
  ): Promise<ListDiaryEntriesResponse>;
  getEntry(
    scope: ResolvedScope,
    farmerId: string,
    entryId: string,
    options?: AdminDiaryReadOptions,
  ): Promise<DiaryEntryResponse>;
  createEntry(scope: ResolvedScope, farmerId: string, body: CreateDiaryEntryBody): Promise<DiaryEntryResponse>;
  updateEntry(
    scope: ResolvedScope,
    farmerId: string,
    entryId: string,
    body: UpdateDiaryEntryBody,
    options?: AdminDiaryReadOptions,
  ): Promise<DiaryEntryResponse>;
}

export function createAdminFarmerDiaryService(
  deps: Partial<Pick<FarmDiaryServiceDeps, 'repo' | 'db' | 'runTx'>> & { voiceNoteSigner?: CropImageSigner } = {},
): AdminFarmerDiaryService {
  const repo = deps.repo ?? farmDiaryRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const signer = deps.voiceNoteSigner ?? signVoiceNote;

  async function requireVisibleFarmer(exec: Executor, scope: ResolvedScope, farmerId: string): Promise<string> {
    const visibleFarmerId = await repo.findVisibleFarmerId(exec, farmerScopeFilter(scope), farmerId);
    if (visibleFarmerId === null) {
      throw new AppError('NOT_FOUND', { detail: `No farmer with id "${farmerId}" is visible to you.` });
    }
    return visibleFarmerId;
  }

  return {
    async listEntries(scope, farmerId, query, options) {
      const visibleFarmerId = await requireVisibleFarmer(db, scope, farmerId);
      const res = await listEntriesForFarmer(repo, db, visibleFarmerId, query);
      if (options?.canListenVoiceNote) return res;
      return {
        ...res,
        items: res.items.map((item) => ({ ...item, voiceNoteDurationS: null })),
      };
    },

    async getEntry(scope, farmerId, entryId, options) {
      const visibleFarmerId = await requireVisibleFarmer(db, scope, farmerId);
      const entry = await repo.findEntry(db, visibleFarmerId, entryId);
      if (entry === null) throw entryNotFound(entryId);
      return toWireEntry(entry, signer, Boolean(options?.canListenVoiceNote));
    },

    async createEntry(scope, farmerId, body) {
      if (body.voiceNoteUploadId !== undefined) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'A voice note is recorded by the farmer and cannot be set on behalf of the farmer.',
          errors: { 'body.voiceNoteUploadId': ['cannot be set by an admin'] },
        });
      }
      assertMinutes(body.minutes);
      validateWorkers(body.workers);
      return runTx(async (tx) => {
        const visibleFarmerId = await requireVisibleFarmer(tx, scope, farmerId);
        const created = await createEntryForFarmer(repo, tx, visibleFarmerId, null, body, scope.userId);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'farmer.diary.admin_create',
          entityType: 'diary_entry',
          entityId: created.id,
          after: toAuditImage(created),
        });
        return toWireEntry(created, signer, false);
      });
    },

    async updateEntry(scope, farmerId, entryId, body, options) {
      if (body.voiceNoteUploadId !== undefined) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'A voice note is recorded by the farmer and cannot be modified or cleared by an admin.',
          errors: { 'body.voiceNoteUploadId': ['cannot be set or cleared by an admin'] },
        });
      }
      if (body.minutes !== undefined) assertMinutes(body.minutes);
      if (body.workers !== undefined) validateWorkers(body.workers);
      return runTx(async (tx) => {
        const visibleFarmerId = await requireVisibleFarmer(tx, scope, farmerId);
        const { before, after } = await updateEntryForFarmer(repo, tx, visibleFarmerId, null, entryId, body);
        const auditBefore = toAuditImage(before);
        const auditAfter = toAuditImage(after);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'farmer.diary.admin_update',
          entityType: 'diary_entry',
          entityId: after.id,
          before: auditBefore,
          after: auditAfter,
          changedFields: changedFields(auditBefore, auditAfter),
        });
        return toWireEntry(after, signer, Boolean(options?.canListenVoiceNote));
      });
    },
  };
}

export const adminFarmerDiaryService: AdminFarmerDiaryService = createAdminFarmerDiaryService();
