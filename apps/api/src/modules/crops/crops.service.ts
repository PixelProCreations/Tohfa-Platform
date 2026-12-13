/**
 * Crops business logic (BR-46).
 *
 * Two services live here, sharing one repo:
 *   - createCropsService              farmer-facing `/farmers/me/plots/*`, `/farmers/me/crops/*`, `/farmers/me/crop-master`
 *   - createCropTaxonomyAdminService  admin crop taxonomy management `/admin/crop-master/*`
 *
 * OWNERSHIP. Every farmer-facing method resolves the owner from
 * `scope.farmerId` and nothing else — there is no client-supplied farmerId
 * anywhere in the request schemas. That holds even for a SUPER_ADMIN/
 * TOHFA_ADMIN whose rbac grant on `farmer.crops.*` is `all`: these are `/me`
 * endpoints, so "all" cannot mean "every farmer's crops" here — exactly the
 * doctrine farm-diary.service.ts documents and tests for its own `/me`
 * endpoints. A foreign plot or farm_crops row is NOT_FOUND, never 403 — a 403
 * would confirm the row exists for someone else.
 *
 * BR-46. A plot cannot have two live crops in status GROWING at once. The
 * database enforces this with a partial unique index
 * (`uq_farm_crops_one_growing_per_plot`, db/migrations/0023); this service
 * only translates the resulting constraint violation into the domain error
 * `CROP_PLOT_ALREADY_GROWING`. It does not re-implement the check in
 * application code, because a check-then-write in the service would still
 * race two concurrent requests against the same plot.
 */
import { writeAuditLog, changedFields } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import type { BlobStorage } from '../../storage/blobStorage.js';
import { assertVisibleFarmer } from '../admin-farmers/admin-farmers.service.js';
import type { UploadsRepo } from '../uploads/uploads.repo.js';
import {
  createCropImageSigner,
  defaultCropImageAttachDeps,
  resolveCropImageUpload,
  signCropImage,
  type CropImageSigner,
} from './cropImage.js';
import {
  cropsRepo,
  type CropsRepo,
  type CropAttributeOptionRow,
  type CropMasterAdminBase,
  type CropMasterRecord,
  type FarmCropCursor,
  type FarmCropRecord,
  type OwnTemplateRow,
  type TemplateStageRow,
  type UpdateCropMasterPatch,
  type UpdateFarmCropPatch,
} from './crops.repo.js';
import {
  growthStageCodes,
  isLegacyGrowthStages,
  type AdminCropMasterResponse,
  type CreateCropMasterBody,
  type CropAttributeKind,
  type CropAttributeOptionsResponse,
  type CreateFarmCropBody,
  type FarmCropResponse,
  type FarmCropStatus,
  type GrowthStageCode,
  type GrowthStageInput,
  type GrowthStageResponse,
  type LegacyGrowthStageInput,
  type ListAdminCropMasterResponse,
  type ListCropGrowthPatternsResponse,
  type FarmerCropMasterResponse,
  type ListFarmerCropMasterResponse,
  type ListFarmCropsQuery,
  type ListFarmCropsResponse,
  type PlotRotationHistoryResponse,
  type SupportedGrade,
  type UpdateCropMasterBody,
  type UpdateFarmCropBody,
} from './crops.schema.js';
import { deriveCropSlugBase, pickFreeSlug } from './cropSlug.js';
import { deriveStageCode } from './growthStageKey.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CropsServiceDeps {
  repo: CropsRepo;
  db: Executor;
  runTx: TransactionRunner;
  /** BR-263: signs crop image keys into read URLs (and, for the admin service, reads uploads). */
  storage: Pick<BlobStorage, 'generateReadUrl' | 'download' | 'upload'>;
  /** BR-263: where the admin service looks up an `imageUploadId`. */
  uploads: Pick<UploadsRepo, 'findById'>;
}

/** The signer for `deps.storage`, or the shared default one when none is injected. */
function signerFor(storage: CropsServiceDeps['storage'] | undefined): CropImageSigner {
  return storage === undefined ? signCropImage : createCropImageSigner(storage);
}

/**
 * BR-263: a repo record -> its response shape. `imageKey` is dropped and `imageUrl` (signed) is
 * added, so the storage key can never reach a response by a spread. BR-265: `supportedGrades` is
 * always answered (`[]` when the record has none).
 */
async function withImageUrl<T extends CropMasterRecord>(
  record: T,
  sign: CropImageSigner,
): Promise<Omit<T, 'imageKey' | 'supportedGrades'> & { imageUrl: string | null; supportedGrades: SupportedGrade[] }> {
  const { imageKey, supportedGrades, ...rest } = record;
  return { ...rest, supportedGrades: supportedGrades ?? [], imageUrl: await sign(imageKey) };
}

/**
 * BR-263: the ONE farm crop record -> response mapper. `cropImageKey` is dropped and
 * `cropImageUrl` (signed by the same signer as crop master `imageUrl`) is added, so the storage
 * key can never reach a response by a spread. Every farm crop response (farmer list / detail /
 * create / update, admin on-behalf list / create / update) goes through here.
 */
async function toFarmCropResponse(record: FarmCropRecord, sign: CropImageSigner): Promise<FarmCropResponse> {
  const { cropImageKey, categorySlug, categoryName, ...rest } = record;
  // BR-263 item 10: always answered, null when the record carries no category.
  return { ...rest, cropImageUrl: await sign(cropImageKey), categorySlug: categorySlug ?? null, categoryName: categoryName ?? null };
}

/**
 * What an admin on-behalf crop write audits: the record without its image key. Neither the key
 * (internal) nor the signed URL (a short-lived credential that differs on every read, so it would
 * always show up as "changed") belongs in the audit trail; the picture is the crop type's, not
 * something this write changed.
 */
function farmCropAuditView(record: FarmCropRecord): Omit<FarmCropRecord, 'cropImageKey' | 'categorySlug' | 'categoryName'> {
  // BR-263 item 10: the crop type's category is reference data this write never changes either, so
  // the audit before/after shape stays what it was.
  const { cropImageKey: _cropImageKey, categorySlug: _categorySlug, categoryName: _categoryName, ...rest } = record;
  return rest;
}

/** BR-266: which response list each `crop_attribute_options.kind` fills. */
const ATTRIBUTE_LIST_OF: Record<CropAttributeKind, keyof CropAttributeOptionsResponse> = {
  BOTANICAL_NAME: 'botanicalNames',
  FAMILY: 'families',
  CLASSIFICATION: 'classifications',
  VARIETY: 'varieties',
};

/**
 * BR-266: merge the option rows into the four lists. Per kind, values equal ignoring case appear
 * once: a seed row's casing wins over any crop row's, otherwise the first one seen (the repo
 * returns crop rows oldest crop first). Values are trimmed; a blank one is dropped. Each list is
 * sorted ignoring case (plain code-point order of the lower-cased text, so it is deterministic and
 * locale-independent).
 */
export function mergeCropAttributeOptions(rows: ReadonlyArray<CropAttributeOptionRow>): CropAttributeOptionsResponse {
  const byKind = new Map<CropAttributeKind, Map<string, { value: string; fromSeed: boolean }>>();
  for (const row of rows) {
    const value = row.value.trim();
    if (value === '') continue;
    const seen = byKind.get(row.kind) ?? new Map<string, { value: string; fromSeed: boolean }>();
    byKind.set(row.kind, seen);
    const key = value.toLowerCase();
    const existing = seen.get(key);
    if (existing === undefined || (row.fromSeed && !existing.fromSeed)) seen.set(key, { value, fromSeed: row.fromSeed });
  }
  const out: CropAttributeOptionsResponse = { botanicalNames: [], families: [], classifications: [], varieties: [] };
  for (const [kind, seen] of byKind) {
    out[ATTRIBUTE_LIST_OF[kind]] = [...seen.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, v]) => v.value);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function ownFarmerId(scope: ResolvedScope): string {
  if (scope.farmerId === undefined) {
    throw new AppError('NOT_FOUND', { detail: 'No farmer profile for the current actor.' });
  }
  return scope.farmerId;
}

function farmCropNotFound(farmCropId: string): AppError {
  return new AppError('NOT_FOUND', { detail: `No crop with id ${farmCropId} is visible to you.` });
}

function plotNotFound(plotId: string): AppError {
  return new AppError('NOT_FOUND', { detail: `No plot with id ${plotId} is visible to you.` });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

/** BR-46: the database's partial unique index rejected a second live GROWING crop on the plot. */
function cropPlotAlreadyGrowing(plotId: string): AppError {
  return new AppError('CROP_PLOT_ALREADY_GROWING', {
    detail: `Plot ${plotId} already has another crop in status GROWING.`,
    meta: { plotId },
  });
}

/** BR-254: the crop's status changed after the caller read it; the move is not applied over it. */
function cropStatusChanged(farmCropId: string): AppError {
  return new AppError('CONFLICT', {
    detail: `Crop ${farmCropId} changed status while this update was in progress. Reload and try again.`,
  });
}

/**
 * The list cursor is opaque base64url JSON of the last row's (createdAt, id),
 * the same shape farm-diary's list cursor uses for its own composite key.
 */
function encodeCursor(cursor: FarmCropCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdAt, cursor.id]), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): FarmCropCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      !Number.isNaN(Date.parse(parsed[0])) &&
      typeof parsed[1] === 'string' &&
      /^[0-9a-f-]{36}$/i.test(parsed[1])
    ) {
      return { createdAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // fall through to the typed error below
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

// ---------------------------------------------------------------------------
// Farmer-facing service
// ---------------------------------------------------------------------------

export interface CropsService {
  listCropMaster(scope: ResolvedScope): Promise<ListFarmerCropMasterResponse>;
  createFarmCrop(scope: ResolvedScope, plotId: string, body: CreateFarmCropBody): Promise<FarmCropResponse>;
  listFarmCrops(scope: ResolvedScope, plotId: string, query: ListFarmCropsQuery): Promise<ListFarmCropsResponse>;
  getFarmCrop(scope: ResolvedScope, farmCropId: string): Promise<FarmCropResponse>;
  updateFarmCrop(scope: ResolvedScope, farmCropId: string, body: UpdateFarmCropBody): Promise<FarmCropResponse>;
  getPlotRotationHistory(scope: ResolvedScope, plotId: string): Promise<PlotRotationHistoryResponse>;
}

async function createFarmCropForFarmer(
  repo: CropsRepo,
  tx: Executor,
  farmerId: string,
  plotId: string,
  body: CreateFarmCropBody,
  createdByAdminId: string | null = null,
): Promise<FarmCropRecord> {
  const owned = await repo.isPlotOwnedByFarmer(tx, plotId, farmerId);
  if (!owned) throw plotNotFound(plotId);

  const cropMaster = await repo.findCropMaster(tx, body.cropMasterId);
  if (cropMaster === null) {
    throw new AppError('NOT_FOUND', { detail: `No crop type with id ${body.cropMasterId}.` });
  }

  const farmCropId = await repo.createFarmCrop(tx, { ...body, plotId, createdByAdminId });
  const created = await repo.findFarmCrop(tx, farmerId, farmCropId);
  if (created === null) throw farmCropNotFound(farmCropId);
  return created;
}

async function listFarmCropsForFarmer(
  repo: CropsRepo,
  db: Executor,
  farmerId: string,
  plotId: string,
  query: ListFarmCropsQuery,
  sign: CropImageSigner,
): Promise<ListFarmCropsResponse> {
  const owned = await repo.isPlotOwnedByFarmer(db, plotId, farmerId);
  if (!owned) return { items: [], page: { nextCursor: null, hasMore: false } };

  const cursor = query.cursor !== undefined && query.cursor.length > 0 ? decodeCursor(query.cursor) : undefined;
  const { items, next } = await repo.listFarmCrops(db, {
    plotId,
    status: query.status,
    addedOnBehalf: query.addedOnBehalf,
    cursor,
    limit: query.limit,
  });
  return {
    items: await Promise.all(items.map((item) => toFarmCropResponse(item, sign))),
    page: { nextCursor: next === null ? null : encodeCursor(next), hasMore: next !== null },
  };
}

/**
 * The one write path for a farmer's crop row, shared with the crop-milestones service (BR-254
 * moves a crop's status when its first / last milestone completes). Runs on the caller's
 * transaction; a second live GROWING crop on the plot comes back from the database as 23505 and is
 * translated here, once, into 409 `CROP_PLOT_ALREADY_GROWING` (BR-46).
 *
 * `expectedStatus` (BR-254 only): write only while the crop still has the status the caller
 * decided from. The crops PATCH and the admin paths take no farmer lock, so without it a status
 * another request just set (e.g. FAILED) would be overwritten. A mismatch is 409 `CONFLICT`.
 */
export async function updateFarmCropForFarmer(
  repo: CropsRepo,
  tx: Executor,
  farmerId: string,
  farmCropId: string,
  body: UpdateFarmCropBody,
  expectedStatus?: FarmCropStatus,
): Promise<{ before: FarmCropRecord; after: FarmCropRecord }> {
  const before = await repo.findFarmCrop(tx, farmerId, farmCropId);
  if (before === null) throw farmCropNotFound(farmCropId);
  if (expectedStatus !== undefined && before.status !== expectedStatus) throw cropStatusChanged(farmCropId);

  const patch: UpdateFarmCropPatch = {};
  if (body.status !== undefined) patch.status = body.status;
  if (body.plantedOn !== undefined) patch.plantedOn = body.plantedOn;
  if (body.expectedHarvestOn !== undefined) patch.expectedHarvestOn = body.expectedHarvestOn;
  if (body.actualHarvestOn !== undefined) patch.actualHarvestOn = body.actualHarvestOn;
  if (body.expectedYieldKg !== undefined) patch.expectedYieldKg = body.expectedYieldKg;
  if (body.actualYieldKg !== undefined) patch.actualYieldKg = body.actualYieldKg;
  if (body.seedVariety !== undefined) patch.seedVariety = body.seedVariety;
  if (body.seedCompany !== undefined) patch.seedCompany = body.seedCompany;
  if (body.seedQuantity !== undefined) patch.seedQuantity = body.seedQuantity;
  if (body.seedQuantityUnit !== undefined) patch.seedQuantityUnit = body.seedQuantityUnit;
  if (body.seedCostPaise !== undefined) patch.seedCostPaise = body.seedCostPaise;
  if (body.expectedGrade !== undefined) patch.expectedGrade = body.expectedGrade;
  if (body.notes !== undefined) patch.notes = body.notes;

  let updated: boolean;
  try {
    updated = await repo.updateFarmCrop(tx, farmerId, farmCropId, patch, expectedStatus);
  } catch (error) {
    if (isUniqueViolation(error)) throw cropPlotAlreadyGrowing(before.plotId); // BR-46
    throw error;
  }
  // The row was there a moment ago, so with a status condition a miss means its status moved.
  if (!updated) throw expectedStatus !== undefined ? cropStatusChanged(farmCropId) : farmCropNotFound(farmCropId);

  const after = await repo.findFarmCrop(tx, farmerId, farmCropId);
  if (after === null) throw farmCropNotFound(farmCropId);
  return { before, after };
}

export function createCropsService(deps: Partial<CropsServiceDeps> = {}): CropsService {
  const repo = deps.repo ?? cropsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const sign = signerFor(deps.storage);

  return {
    async listCropMaster(scope) {
      ownFarmerId(scope);
      const rows = await repo.listCropMaster(db, true);
      // A farmer picking a crop type has no need of which admin created it. BR-263 item 10: the
      // category is always answered (null when the row carries none). BR-290 item 1: isPerennial
      // is always a boolean (false when the row does not know), never absent.
      const items: FarmerCropMasterResponse[] = await Promise.all(
        rows.map(async ({ createdByName: _createdByName, categorySlug, categoryName, isPerennial, ...rest }) => ({
          ...(await withImageUrl(rest, sign)),
          categorySlug: categorySlug ?? null,
          categoryName: categoryName ?? null,
          isPerennial: isPerennial === true,
        })),
      );
      return { items };
    },

    async createFarmCrop(scope, plotId, body) {
      const farmerId = ownFarmerId(scope);
      const created = await runTx((tx) => createFarmCropForFarmer(repo, tx, farmerId, plotId, body, null));
      return toFarmCropResponse(created, sign);
    },

    async listFarmCrops(scope, plotId, query) {
      const farmerId = ownFarmerId(scope);
      return listFarmCropsForFarmer(repo, db, farmerId, plotId, query, sign);
    },

    async getFarmCrop(scope, farmCropId) {
      const farmerId = ownFarmerId(scope);
      const crop = await repo.findFarmCrop(db, farmerId, farmCropId);
      if (crop === null) throw farmCropNotFound(farmCropId);
      return toFarmCropResponse(crop, sign);
    },

    async updateFarmCrop(scope, farmCropId, body) {
      const farmerId = ownFarmerId(scope);
      const { after } = await runTx((tx) => updateFarmCropForFarmer(repo, tx, farmerId, farmCropId, body));
      return toFarmCropResponse(after, sign);
    },

    async getPlotRotationHistory(scope, plotId) {
      const farmerId = ownFarmerId(scope);
      const owned = await repo.isPlotOwnedByFarmer(db, plotId, farmerId);
      if (!owned) return { plotId, history: [] };
      const history = await repo.getPlotRotationHistory(db, plotId);
      return { plotId, history };
    },
  };
}

export const cropsService: CropsService = createCropsService();

// ---------------------------------------------------------------------------
// Admin crop taxonomy service
//
// Every mutation writes exactly one audit_log row through the SAME
// transaction client as the change (apps/api/CLAUDE.md "Transactions"),
// mirroring diaryTaxonomyAdminService. Unlike the diary taxonomy,
// crop_master is keyed by uuid, so entityId carries the real id instead of
// travelling only in the before/after snapshots.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// BR-257 growth stages <-> the crop's own milestone template
// ---------------------------------------------------------------------------

/** Readable stage name stored on the template row, in the fixed stage order. */
const GROWTH_STAGE_NAMES: Record<GrowthStageCode, string> = {
  seeding: 'Seeding',
  germination: 'Germination',
  vegetative: 'Vegetative',
  flowering: 'Flowering',
  fruit_setting: 'Fruit-setting',
  ripening: 'Ripening',
  harvest: 'Harvest',
};

/** `seeding` <-> `STAGE_SEEDING`: the existing `STAGE_` convention of the universal templates. */
const stageCodeToTemplateCode = (code: GrowthStageCode): string => `STAGE_${code.toUpperCase()}`;
const templateCodeToStageCode = new Map<string, GrowthStageCode>(
  growthStageCodes.map((code) => [stageCodeToTemplateCode(code), code]),
);

/**
 * BR-257b. The form asks for days spent IN each stage; the template stores days since planting
 * (BR-57's `expected_days_after_planting`, which sets each farm milestone's target date). So the
 * rows are the running total, in the fixed stage order whatever order the client sent, and a
 * stage with 0 days is left out, with the order and the totals closing up around it.
 */
function legacyStagesToTemplateRows(stages: ReadonlyArray<LegacyGrowthStageInput>): TemplateStageRow[] {
  const daysByStage = new Map(stages.map((s) => [s.stageCode, s.days]));
  const rows: TemplateStageRow[] = [];
  let running = 0;
  for (const code of growthStageCodes) {
    const days = daysByStage.get(code) ?? 0;
    if (days <= 0) continue;
    running += days;
    rows.push({
      stageCode: stageCodeToTemplateCode(code),
      stageName: GROWTH_STAGE_NAMES[code],
      sequenceOrder: rows.length + 1,
      expectedDaysAfterPlanting: running,
    });
  }
  return rows;
}

/**
 * BR-264 (supersedes BR-257's fixed list for this shape). Named stages are written in the ORDER
 * SENT; a 0-day stage is left out and the rest close up (same as BR-257b); the stage code is
 * derived from the name (growthStageKey.ts), so a standard name keeps its legacy STAGE_ code and
 * re-saving a legacy crop through this shape leaves its rows (and the farmers' template_id) alone.
 */
export function growthStagesToTemplateRows(stages: ReadonlyArray<GrowthStageInput>): TemplateStageRow[] {
  if (isLegacyGrowthStages(stages)) return legacyStagesToTemplateRows(stages);
  const rows: TemplateStageRow[] = [];
  let running = 0;
  for (const stage of stages) {
    if ('stageCode' in stage || stage.days <= 0) continue; // mixed lists never pass the schema
    running += stage.days;
    rows.push({
      stageCode: deriveStageCode(stage.name),
      stageName: stage.name,
      stageNameTa: stage.nameTa ?? null,
      sequenceOrder: rows.length + 1,
      expectedDaysAfterPlanting: running,
    });
  }
  return rows;
}

/**
 * The inverse, for the admin responses. Per-stage days are the difference of consecutive
 * cumulative offsets. BR-264 (supersedes BR-257f's "only the seven"): EVERY own template row is
 * reported, in sequence order, with its stored name; `stageCode` is the legacy lowercase code when
 * the row is one of the seven standard stages, else null.
 */
export function templateRowsToGrowthStages(rows: ReadonlyArray<OwnTemplateRow>): GrowthStageResponse[] {
  const out: GrowthStageResponse[] = [];
  let previous = 0;
  const ordered = [...rows].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  for (const row of ordered) {
    out.push({
      stageCode: templateCodeToStageCode.get(row.stageCode) ?? null,
      name: row.stageName,
      nameTa: row.stageNameTa ?? null,
      days: Math.max(0, row.expectedDaysAfterPlanting - previous),
    });
    previous = row.expectedDaysAfterPlanting;
  }
  return out;
}

/**
 * The admin record WITH its growth stages but still holding `imageKey`, not a URL: this is what
 * the audit trail stores (a signed URL is a short-lived credential and must never be logged).
 */
type AdminCropMasterRecord = CropMasterAdminBase & {
  growthPatternKey: string | null;
  supportedGrades: SupportedGrade[];
  growthStages: GrowthStageResponse[];
};

function withGrowthStages(base: CropMasterAdminBase, templates: ReadonlyArray<OwnTemplateRow>): AdminCropMasterRecord {
  return {
    ...base,
    imageKey: base.imageKey ?? null,
    growthPatternKey: base.growthPatternKey ?? null,
    // BR-265: always present, so the audit before/after carry it even for a row that predates it.
    supportedGrades: base.supportedGrades ?? [],
    growthStages: templateRowsToGrowthStages(templates),
  };
}

/** The slug this create attempt chose is taken (pre-check or unique constraint). Internal: create() turns it into a retry or a 409. */
class SlugRaceLost extends Error {}

/** BR-257k: how many times a derived slug is re-picked after losing the unique-constraint race. */
const DERIVED_SLUG_ATTEMPTS = 5;

export interface CropTaxonomyAdminService {
  list(scope: ResolvedScope): Promise<ListAdminCropMasterResponse>;
  create(scope: ResolvedScope, body: CreateCropMasterBody): Promise<AdminCropMasterResponse>;
  update(scope: ResolvedScope, id: string, body: UpdateCropMasterBody): Promise<AdminCropMasterResponse>;
  /** BR-264: the active growth patterns (reference data that pre-fills the crop form's stages). */
  listGrowthPatterns(scope: ResolvedScope): Promise<ListCropGrowthPatternsResponse>;
  /** BR-266: the crop form's option lists (seeded values UNION values saved on crops). */
  listAttributeOptions(scope: ResolvedScope): Promise<CropAttributeOptionsResponse>;
}

export function createCropTaxonomyAdminService(
  deps: Partial<Pick<CropsServiceDeps, 'repo' | 'runTx' | 'db' | 'storage' | 'uploads'>> = {},
): CropTaxonomyAdminService {
  const repo = deps.repo ?? cropsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const sign = signerFor(deps.storage);
  const attachDeps = {
    uploads: deps.uploads ?? defaultCropImageAttachDeps.uploads,
    storage: deps.storage ?? defaultCropImageAttachDeps.storage,
  };

  const toResponse = (record: AdminCropMasterRecord): Promise<AdminCropMasterResponse> => withImageUrl(record, sign);

  /** BR-263: the storage key for `imageUploadId` (422 if it may not be attached); undefined/null pass through. */
  async function imageKeyFor(tx: Executor, scope: ResolvedScope, imageUploadId: string | null | undefined) {
    if (imageUploadId === undefined || imageUploadId === null) return imageUploadId;
    return resolveCropImageUpload(tx, attachDeps, scope.userId, imageUploadId);
  }

  function conflict(slug: string): AppError {
    return new AppError('CONFLICT', { detail: `A crop with slug "${slug}" already exists.` });
  }

  async function ownTemplatesOf(executor: Executor, cropId: string): Promise<OwnTemplateRow[]> {
    return repo.listOwnMilestoneTemplates(executor, [cropId]);
  }

  /**
   * BR-264g: a growthPatternKey must name an existing, ACTIVE pattern; checked before any write,
   * so a refusal leaves no crop, template or audit row. undefined (absent) and null (clear) pass.
   */
  async function assertGrowthPattern(tx: Executor, key: string | null | undefined): Promise<void> {
    if (key === undefined || key === null) return;
    if (await repo.isActiveGrowthPattern(tx, key)) return;
    const detail = `growthPatternKey "${key}" is not an active growth pattern.`;
    throw new AppError('VALIDATION_FAILED', { detail, errors: { 'body.growthPatternKey': [detail] } });
  }

  /** One create attempt, in the caller's transaction, with the slug already decided. */
  async function createIn(tx: Executor, scope: ResolvedScope, body: CreateCropMasterBody, slug: string) {
    if ((await repo.findCropMasterBySlug(tx, slug)) !== null) throw new SlugRaceLost();

    const { growthStages, imageUploadId, slug: _clientSlug, ...columns } = body;
    // BR-264g / BR-263: refused (422) before anything is written.
    await assertGrowthPattern(tx, columns.growthPatternKey);
    const imageKey = await imageKeyFor(tx, scope, imageUploadId);
    let created: CropMasterAdminBase;
    try {
      created = await repo.createCropMaster(tx, {
        ...columns,
        slug,
        createdBy: scope.userId,
        ...(imageKey === undefined ? {} : { imageKey }),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint =
          typeof error === 'object' && error !== null && 'constraint' in error
            ? (error as { constraint?: string }).constraint
            : undefined;
        if (constraint === 'crop_master_code_key') {
          throw new AppError('CONFLICT', { detail: 'Generated crop code already exists. Please retry.' });
        }
        throw new SlugRaceLost();
      }
      throw error;
    }

    // BR-257: the template is written on the crop's own transaction, so a failure here leaves
    // neither the crop nor an audit row behind.
    const rows = growthStagesToTemplateRows(growthStages ?? []);
    if (rows.length > 0) await repo.replaceOwnMilestoneTemplate(tx, created.id, rows);
    const record = withGrowthStages(created, await ownTemplatesOf(tx, created.id));

    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'crop_taxonomy.crop_master.create',
      entityType: 'crop_master',
      entityId: created.id,
      after: record,
    });
    return toResponse(record);
  }

  return {
    async list(_scope) {
      const rows = await repo.listCropMasterAdmin(db);
      // One query for every crop's stages, not one per crop.
      const templates = await repo.listOwnMilestoneTemplates(db, rows.map((r) => r.id));
      const byCrop = new Map<string, OwnTemplateRow[]>();
      for (const t of templates) byCrop.set(t.cropMasterId, [...(byCrop.get(t.cropMasterId) ?? []), t]);
      return { items: await Promise.all(rows.map((r) => toResponse(withGrowthStages(r, byCrop.get(r.id) ?? [])))) };
    },

    async create(scope, body) {
      // An explicit slug (existing API clients, seeds) is used as sent: taken is 409, no retry.
      if (body.slug !== undefined) {
        const slug = body.slug;
        return runTx((tx) => createIn(tx, scope, body, slug)).catch((error: unknown) => {
          if (error instanceof SlugRaceLost) throw conflict(slug);
          throw error;
        });
      }

      // BR-257k: derive it from the name. The free suffix is picked inside the transaction; a
      // concurrent create can still take it between our check and our insert, in which case the
      // unique constraint rejects ours (the transaction rolls back) and we try again, bounded.
      const base = deriveCropSlugBase(body.name);
      for (let attempt = 1; attempt <= DERIVED_SLUG_ATTEMPTS; attempt += 1) {
        try {
          return await runTx(async (tx) => {
            const taken = new Set(await repo.findTakenCropSlugs(tx, base));
            return createIn(tx, scope, body, pickFreeSlug(base, taken));
          });
        } catch (error) {
          if (!(error instanceof SlugRaceLost)) throw error;
        }
      }
      throw new AppError('CONFLICT', {
        detail: `Could not allocate a unique slug for "${body.name}". Please retry.`,
      });
    },

    async update(scope, id, body) {
      const { growthStages, imageUploadId, ...columns } = body;
      const patch: UpdateCropMasterPatch = { ...columns };

      return runTx(async (tx) => {
        const beforeRow = await repo.findCropMasterAdmin(tx, id);
        if (beforeRow === null) throw new AppError('NOT_FOUND', { detail: `No crop with id ${id}.` });
        const before = withGrowthStages(beforeRow, await ownTemplatesOf(tx, id));

        // BR-264g: an unknown or inactive pattern is 422 before any write.
        await assertGrowthPattern(tx, patch.growthPatternKey);

        // BR-263: an id sets/replaces the image (422 before any write if it may not be used), null
        // removes it, absent leaves it. The replaced object is not deleted here (see cropImage.ts).
        const imageKey = await imageKeyFor(tx, scope, imageUploadId);
        if (imageKey !== undefined) patch.imageKey = imageKey;

        // Deactivation is `isActive: false` — an UPDATE, never a DELETE, so
        // listings/farm_crops rows already referencing this crop stay valid,
        // exactly as diary_activity_categories.is_active does (BR-45).
        const updated = await repo.updateCropMaster(tx, id, patch);
        if (updated === null) throw new AppError('NOT_FOUND', { detail: `No crop with id ${id}.` });

        // BR-257c: null / absent leaves the template alone; an array (even empty) replaces it.
        // Existing farm_crop_milestones are never written here.
        if (growthStages !== undefined && growthStages !== null) {
          await repo.replaceOwnMilestoneTemplate(tx, id, growthStagesToTemplateRows(growthStages));
          if (Object.values(patch).every((v) => v === undefined)) await repo.touchCropMaster(tx, id);
        }
        const finalRow = growthStages !== undefined && growthStages !== null ? ((await repo.findCropMasterAdmin(tx, id)) ?? updated) : updated;
        const after = withGrowthStages(finalRow, await ownTemplatesOf(tx, id));

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_taxonomy.crop_master.update',
          entityType: 'crop_master',
          entityId: id,
          before,
          // BR-181: the response omits the display metadata, so audit the requested patch too.
          // BR-263: before/after carry imageKey (the stored key), never the signed imageUrl.
          after: { ...after, ...patch },
          changedFields: changedFields(before, { ...after, ...patch }),
        });
        return toResponse(after);
      });
    },

    async listGrowthPatterns(_scope) {
      return { items: await repo.listGrowthPatterns(db) };
    },

    async listAttributeOptions(_scope) {
      return mergeCropAttributeOptions(await repo.listCropAttributeOptionRows(db));
    },
  };
}

export const cropTaxonomyAdminService: CropTaxonomyAdminService = createCropTaxonomyAdminService();

export interface AdminFarmerCropsService {
  listFarmCrops(
    scope: ResolvedScope,
    farmerId: string,
    plotId: string,
    query: ListFarmCropsQuery,
  ): Promise<ListFarmCropsResponse>;
  createFarmCrop(
    scope: ResolvedScope,
    farmerId: string,
    plotId: string,
    body: CreateFarmCropBody,
  ): Promise<FarmCropResponse>;
  updateFarmCrop(
    scope: ResolvedScope,
    farmerId: string,
    farmCropId: string,
    body: UpdateFarmCropBody,
  ): Promise<FarmCropResponse>;
}

export function createAdminFarmerCropsService(
  deps: Partial<Pick<CropsServiceDeps, 'repo' | 'db' | 'runTx' | 'storage'>> = {},
): AdminFarmerCropsService {
  const repo = deps.repo ?? cropsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;
  const sign = signerFor(deps.storage);

  return {
    async listFarmCrops(scope, farmerId, plotId, query) {
      await assertVisibleFarmer(db, scope, farmerId);
      return listFarmCropsForFarmer(repo, db, farmerId, plotId, query, sign);
    },

    async createFarmCrop(scope, farmerId, plotId, body) {
      const created = await runTx(async (tx) => {
        await assertVisibleFarmer(tx, scope, farmerId);
        const row = await createFarmCropForFarmer(repo, tx, farmerId, plotId, body, scope.userId);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'farmer.crops.admin_create',
          entityType: 'farm_crop',
          entityId: row.id,
          after: farmCropAuditView(row),
        });
        return row;
      });
      return toFarmCropResponse(created, sign);
    },

    async updateFarmCrop(scope, farmerId, farmCropId, body) {
      const updated = await runTx(async (tx) => {
        await assertVisibleFarmer(tx, scope, farmerId);
        const { before, after } = await updateFarmCropForFarmer(repo, tx, farmerId, farmCropId, body);
        const beforeView = farmCropAuditView(before);
        const afterView = farmCropAuditView(after);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'farmer.crops.admin_update',
          entityType: 'farm_crop',
          entityId: after.id,
          before: beforeView,
          after: afterView,
          changedFields: changedFields(beforeView, afterView),
        });
        return after;
      });
      return toFarmCropResponse(updated, sign);
    },
  };
}

export const adminFarmerCropsService: AdminFarmerCropsService = createAdminFarmerCropsService();
