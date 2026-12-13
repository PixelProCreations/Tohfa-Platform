import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { cropsRepo as defaultCropsRepo, type CropsRepo } from '../crops/crops.repo.js';
import type { FarmCropStatus, UpdateFarmCropBody } from '../crops/crops.schema.js';
import { updateFarmCropForFarmer } from '../crops/crops.service.js';
import {
  cropMilestonesRepo,
  type CropMilestoneRecord,
  type CropMilestoneTemplateRecord,
  type CropMilestonesRepo,
} from './crop-milestones.repo.js';
import type {
  CropMilestoneTemplateResponse,
  CropMilestoneUpdateResponse,
  CropMilestonesListResponse,
  ListTemplatesQuery,
  UpdateMilestoneBody,
} from './crop-milestones.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CropMilestonesServiceDeps {
  repo: CropMilestonesRepo;
  /** BR-254 writes the crop row through the crops module's own repo and BR-46 helper. */
  cropsRepo?: CropsRepo;
  db: Executor;
  runTx: TransactionRunner;
}

function ownFarmerId(scope: ResolvedScope): string {
  if (scope.farmerId === undefined) {
    throw new AppError('FORBIDDEN', { detail: 'Endpoint requires a farmer identity.' });
  }
  return scope.farmerId;
}

/**
 * BR-264: every milestone the API answers carries `stageNameTa` (null when the template had none),
 * whether or not the record it came from knew the column.
 */
function withStageNameTa<T extends CropMilestoneRecord>(m: T): T & { stageNameTa: string | null } {
  return { ...m, stageNameTa: m.stageNameTa ?? null };
}

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysToDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  // Past year 9999 toISOString() emits '+010000-..', which Postgres rejects as a 500; refuse it as a client error.
  if (d.getUTCFullYear() > 9999) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'planting date is too far in the future to schedule milestones',
    });
  }
  return d.toISOString().slice(0, 10);
}

/** A BR-254 crop status move: the status codes for the audit image, and the crop-row patch. */
interface CropStatusMove {
  from: FarmCropStatus;
  to: FarmCropStatus;
  patch: UpdateFarmCropBody;
}

/**
 * BR-254: whether this milestone update moves the crop's status.
 *
 * Only a real completion (from PENDING or SKIPPED to COMPLETED) or a real revert (COMPLETED to
 * PENDING) of the first or last milestone of the crop's own set counts. Each move starts from one
 * status only, so a move to the status the crop already has never happens: re-running the same
 * update, or re-seeding data that already has its final status, writes no crop row. A FAILED crop
 * never moves, SKIPPED never moves anything, and completion order is not enforced (BR-57 does not).
 * `items` is the crop's milestone set AFTER the update, ordered as the list endpoint orders it.
 */
function cropStatusMove(
  cropStatus: FarmCropStatus,
  plantedOn: string | null,
  before: CropMilestoneRecord,
  after: CropMilestoneRecord,
  items: CropMilestoneRecord[],
  today: string,
): CropStatusMove | null {
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) return null;
  const isFirst = after.id === first.id;
  const isLast = after.id === last.id;
  const completed = before.status !== 'COMPLETED' && after.status === 'COMPLETED';
  const reverted = before.status === 'COMPLETED' && after.status === 'PENDING';

  if (completed) {
    // Start (254a). The start is checked first, so a crop whose only milestone is both first and
    // last is started, never finished, by completing it; it then stays GROWING with every
    // milestone COMPLETED (see BR-254 open items for the way out).
    if (isFirst && cropStatus === 'PLANNED') {
      return {
        from: 'PLANNED',
        to: 'GROWING',
        patch: { status: 'GROWING', ...(plantedOn === null ? { plantedOn: after.completedOn ?? today } : {}) },
      };
    }
    // Finish (254c). The yield is not invented: actual_yield_kg is left as it is.
    if (isLast && cropStatus === 'GROWING') {
      return {
        from: 'GROWING',
        to: 'HARVESTED',
        patch: { status: 'HARVESTED', actualHarvestOn: after.completedOn ?? today },
      };
    }
    return null;
  }

  if (reverted) {
    // Undo the finish (254d).
    if (isLast && cropStatus === 'HARVESTED') {
      return { from: 'HARVESTED', to: 'GROWING', patch: { status: 'GROWING', actualHarvestOn: null } };
    }
    // Undo the start (254d), only while nothing else on the crop is completed.
    const otherCompleted = items.some((m) => m.id !== after.id && m.status === 'COMPLETED');
    if (isFirst && cropStatus === 'GROWING' && !otherCompleted) {
      return { from: 'GROWING', to: 'PLANNED', patch: { status: 'PLANNED' } };
    }
  }
  return null;
}

/**
 * BR-254i / BR-254j: a move must keep planted_on <= actual_harvest_on, which the database also
 * enforces (farm_crops_harvest_after_planting_chk). Checked here so the farmer gets a 422 naming the
 * date they sent, instead of a 500 from the constraint. Owner decision: reject, never clamp.
 */
function assertMoveKeepsDateOrder(
  crop: { plantedOn: string | null; actualHarvestOn: string | null },
  patch: UpdateFarmCropBody,
): void {
  const fail = (message: string) =>
    new AppError('VALIDATION_FAILED', { detail: message, errors: { 'body.completedOn': [message] } });
  const harvestOn = patch.actualHarvestOn;
  if (typeof harvestOn === 'string' && crop.plantedOn !== null && harvestOn < crop.plantedOn) {
    throw fail(
      `completedOn (${harvestOn}) cannot be before the crop's planting date (${crop.plantedOn}): ` +
        'completing the last milestone records the harvest on that date.',
    );
  }
  const plantedOn = patch.plantedOn;
  if (typeof plantedOn === 'string' && crop.actualHarvestOn !== null && plantedOn > crop.actualHarvestOn) {
    throw fail(
      `completedOn (${plantedOn}) cannot be after its harvest date (${crop.actualHarvestOn}): ` +
        "completing the first milestone records the crop's planting on that date.",
    );
  }
}

export interface CropMilestonesService {
  listMilestones(scope: ResolvedScope, farmCropId: string): Promise<CropMilestonesListResponse>;
  /** `created` is true only when this call inserted rows; the route answers 201 for that and 200 otherwise. */
  initializeMilestones(
    scope: ResolvedScope,
    farmCropId: string,
  ): Promise<{ created: boolean; milestones: CropMilestonesListResponse }>;
  updateMilestone(
    scope: ResolvedScope,
    farmCropId: string,
    id: string,
    body: UpdateMilestoneBody,
  ): Promise<CropMilestoneUpdateResponse>;
  listTemplates(scope: ResolvedScope, query: ListTemplatesQuery): Promise<CropMilestoneTemplateResponse[]>;
}

export function createCropMilestonesService(deps: CropMilestonesServiceDeps = {
  repo: cropMilestonesRepo,
  cropsRepo: defaultCropsRepo,
  db: pool,
  runTx: withTransaction,
}): CropMilestonesService {
  const { repo, db, runTx } = deps;
  const cropsRepo = deps.cropsRepo ?? defaultCropsRepo;

  async function getCropOrThrow(executor: Executor, farmerId: string, farmCropId: string) {
    const crop = await repo.getFarmCropBasicInfo(executor, farmerId, farmCropId);
    if (!crop) {
      throw new AppError('NOT_FOUND', { detail: `Farm crop with id "${farmCropId}" not found.` });
    }
    return crop;
  }

  function calculateProgress(items: CropMilestoneRecord[]) {
    const totalCount = items.length;
    const completedCount = items.filter((i) => i.status === 'COMPLETED').length;
    const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    return { totalCount, completedCount, progressPct };
  }

  /**
   * BR-57b: a crop that has templates of its own gets only those; otherwise it gets the universal ones.
   * Mixing the two would let a crop-specific and a universal stage share a sequence number.
   */
  async function templatesForCrop(executor: Executor, cropMasterId?: string): Promise<CropMilestoneTemplateRecord[]> {
    const templates = await repo.listTemplates(executor, cropMasterId);
    const own = templates.filter((t) => t.cropMasterId !== null);
    return own.length > 0 ? own : templates.filter((t) => t.cropMasterId === null);
  }

  /**
   * Populates missing milestones from templates under the owner lock. The audit row is written only when
   * rows were really inserted (BR-57e): the INSERT is ON CONFLICT DO NOTHING, so a concurrent initialiser
   * or a repeat call inserts nothing and must leave no trail claiming it did.
   */
  async function initializeUnderLock(tx: Executor, scope: ResolvedScope, farmerId: string, farmCropId: string) {
    await repo.lockFarmer(tx, farmerId);
    const crop = await getCropOrThrow(tx, farmerId, farmCropId);

    const templates = await templatesForCrop(tx, crop.cropId);
    const inserted = await repo.insertMilestones(
      tx,
      templates.map((t) => ({
        farmerId,
        farmCropId,
        templateId: t.id,
        stageCode: t.stageCode,
        stageName: t.stageName,
        stageNameTa: t.stageNameTa ?? null,
        sequenceOrder: t.sequenceOrder,
        targetDate:
          crop.plantedOn !== null && t.expectedDaysAfterPlanting !== null
            ? addDaysToDate(crop.plantedOn, t.expectedDaysAfterPlanting)
            : null,
      })),
    );

    if (inserted.length > 0) {
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'crop_milestone.initialize',
        entityType: 'crop_milestones',
        entityId: farmCropId,
        // Masked: the crop and the stages only, not the farmer id or the full rows.
        after: { insertedCount: inserted.length, stageCodes: inserted.map((m) => m.stageCode) },
      });
    }

    const items = (await repo.listMilestonesForCrop(tx, farmerId, farmCropId)).map(withStageNameTa);
    // Read under the farmer lock, so it is the status the milestones were initialised against.
    return { items, created: inserted.length > 0, cropStatus: crop.status };
  }

  return {
    async listMilestones(scope, farmCropId) {
      const farmerId = ownFarmerId(scope);
      const crop = await getCropOrThrow(db, farmerId, farmCropId);

      let items = (await repo.listMilestonesForCrop(db, farmerId, farmCropId)).map(withStageNameTa);
      let cropStatus = crop.status;
      if (items.length === 0) {
        // BR-57b: first access auto-initialises, under the same lock and audit as the explicit endpoint.
        ({ items, cropStatus } = await runTx((tx) => initializeUnderLock(tx, scope, farmerId, farmCropId)));
      }

      return { items, ...calculateProgress(items), cropStatus };
    },

    async initializeMilestones(scope, farmCropId) {
      const farmerId = ownFarmerId(scope);
      const { items, created, cropStatus } = await runTx((tx) => initializeUnderLock(tx, scope, farmerId, farmCropId));
      return { created, milestones: { items, ...calculateProgress(items), cropStatus } };
    },

    async updateMilestone(scope, farmCropId, id, body) {
      const farmerId = ownFarmerId(scope);

      // BR-57a: whatever status it arrives with, a completion date is never in the future.
      if (body.completedOn) {
        const today = getTodayKolkata();
        if (body.completedOn > today) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `completedOn cannot be in the future (today is ${today} in Asia/Kolkata).`,
          });
        }
      }

      return runTx(async (tx) => {
        // BR-57e: the farmer lock also serialises BR-254's crop move against this farmer's other milestone writes.
        await repo.lockFarmer(tx, farmerId);
        const crop = await getCropOrThrow(tx, farmerId, farmCropId);

        const before = await repo.findMilestoneById(tx, farmerId, farmCropId, id);
        if (before === null) {
          throw new AppError('NOT_FOUND', { detail: `Milestone with id "${id}" not found.` });
        }

        // BR-57c: marking COMPLETED records the completion date.
        const patch: UpdateMilestoneBody = { ...body };
        if (patch.status === 'COMPLETED' && !patch.completedOn && !before.completedOn) {
          patch.completedOn = getTodayKolkata();
        }

        const updated = await repo.updateMilestone(tx, farmerId, farmCropId, id, patch);
        if (updated === null) {
          throw new AppError('NOT_FOUND', { detail: `Milestone with id "${id}" not found.` });
        }

        // BR-254: completing / reverting the first or last milestone moves the crop, in this same
        // transaction. A second GROWING crop on the plot (BR-46) throws 409 here and rolls the
        // milestone update back with it, so nothing is partially applied.
        const items = await repo.listMilestonesForCrop(tx, farmerId, farmCropId);
        const move = cropStatusMove(crop.status, crop.plantedOn, before, updated, items, getTodayKolkata());
        if (move !== null) {
          // 422 before any crop write; the throw rolls the milestone update back too (BR-254i/j).
          assertMoveKeepsDateOrder(crop, move.patch);
          // Conditional on the status the move was decided from: the crops PATCH and admin paths take
          // no farmer lock, so a status they set meanwhile is answered 409 CONFLICT, not overwritten.
          await updateFarmCropForFarmer(cropsRepo, tx, farmerId, farmCropId, move.patch, move.from);
        }

        const changed = changedFields(before as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_milestone.update',
          entityType: 'crop_milestone',
          entityId: id,
          before,
          // BR-254: the crop move is recorded as status codes only, never the crop row.
          after: move === null ? updated : { ...updated, cropStatusTransition: { from: move.from, to: move.to } },
          changedFields: move === null ? changed : [...changed, 'cropStatusTransition'],
        });

        return { ...withStageNameTa(updated), cropStatus: move === null ? crop.status : move.to };
      });
    },

    async listTemplates(_scope, query) {
      const templates = await templatesForCrop(db, query.cropMasterId);
      return templates.map((t: CropMilestoneTemplateRecord) => ({
        id: t.id,
        cropMasterId: t.cropMasterId,
        stageCode: t.stageCode,
        stageName: t.stageName,
        stageNameTa: t.stageNameTa ?? null,
        description: t.description,
        sequenceOrder: t.sequenceOrder,
        expectedDaysAfterPlanting: t.expectedDaysAfterPlanting,
      }));
    },
  };
}

export const cropMilestonesService: CropMilestonesService = createCropMilestonesService();
