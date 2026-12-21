import { fromPaise, toPaise } from '@tohfa/shared-types';
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import {
  beginIdempotent,
  idempotencyStore,
  optionalIdempotencyKey,
  type IdempotencyStore,
} from '../../http/idempotency.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import {
  cropInputsRepo,
  type CropInputCursor,
  type CropInputsRepo,
  type CropReferenceBlock,
  type FarmCropInputCursor,
  type PendingNextApplicationCursor,
} from './crop-inputs.repo.js';
import type {
  CreateCropInputBody,
  CropInputResponse,
  CropNpkContributionResponse,
  CropPlantingReferenceResponse,
  CropReferenceBlockResponse,
  ListCropInputsQuery,
  ListCropInputsResponse,
  ListFarmCropInputsQuery,
  ListFarmCropInputsResponse,
  InputUnit,
  UpdateCropInputBody,
} from './crop-inputs.schema.js';

/**
 * BR-307 item 4: the farmer-facing block is built key by key (an allow-list), so a column added to
 * the repo record can never reach the farmer by a spread. A saved set whose every value is null
 * (the admin cleared it) is the same as none: null.
 */
function toReferenceBlock(reference: CropReferenceBlock | null): CropReferenceBlockResponse | null {
  if (reference === null) return null;
  const block: CropReferenceBlockResponse = {
    soilPhMin: reference.soilPhMin,
    soilPhMax: reference.soilPhMax,
    nKgPerHa: reference.nKgPerHa,
    pKgPerHa: reference.pKgPerHa,
    kKgPerHa: reference.kKgPerHa,
    note: reference.note,
  };
  return Object.values(block).every((v) => v === null) ? null : block;
}

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CropInputsServiceDeps {
  repo: CropInputsRepo;
  db: Executor;
  runTx: TransactionRunner;
  /** BR-56i. Defaults to the PostgreSQL store; tests inject an in-memory one. */
  idempotency?: IdempotencyStore;
}

function ownFarmerId(scope: ResolvedScope): string {
  if (scope.farmerId === undefined) {
    throw new AppError('FORBIDDEN', { detail: 'Endpoint requires a farmer identity.' });
  }
  return scope.farmerId;
}

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function encodeCursor(cursor: CropInputCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdAt, cursor.id]), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): CropInputCursor {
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
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

function encodeFarmCursor(cursor: FarmCropInputCursor): string {
  return Buffer.from(JSON.stringify([cursor.appliedOn, cursor.createdAt, cursor.id]), 'utf8').toString('base64url');
}

/** Every component is checked here so a hand-edited cursor is a 422, never a Postgres cast error (a 500). */
function decodeFarmCursor(raw: string): FarmCropInputCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      typeof parsed[0] === 'string' &&
      isCalendarDate(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      !Number.isNaN(Date.parse(parsed[1])) &&
      typeof parsed[2] === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed[2])
    ) {
      return { appliedOn: parsed[0], createdAt: parsed[1], id: parsed[2] };
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

function encodePendingCursor(cursor: PendingNextApplicationCursor): string {
  return Buffer.from(JSON.stringify([cursor.nextApplicationDate, cursor.id]), 'utf8').toString('base64url');
}

/**
 * BR-311: the pending list's cursor is [date, id], two parts, where the default list's is three, so a
 * cursor from one list is a 422 in the other and never a wrong page. Every part is checked so a
 * hand-edited cursor is a 422, never a Postgres cast error (a 500).
 */
function decodePendingCursor(raw: string): PendingNextApplicationCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      isCalendarDate(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed[1])
    ) {
      return { nextApplicationDate: parsed[0], id: parsed[1] };
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

/**
 * BR-311: a next application date cannot precede the date the input was applied. Both values are
 * 'YYYY-MM-DD', so string comparison is date comparison. The database CHECK repeats this.
 */
function assertNextNotBeforeApplied(appliedOn: string, nextApplicationDate: string | null | undefined): void {
  if (nextApplicationDate !== undefined && nextApplicationDate !== null && nextApplicationDate < appliedOn) {
    throw new AppError('VALIDATION_FAILED', {
      detail: `nextApplicationDate (${nextApplicationDate}) must not be before appliedOn (${appliedOn}).`,
    });
  }
}

/** UNAPPROVED DEFAULTS pending owner decision (not in docs/rules.md): BAG = 50 kg, ML and GRAM = 0.001 kg, LITRE and OTHER = 1 kg. */
const UNAPPROVED_UNIT_TO_KG_DEFAULTS: Record<InputUnit, number> = {
  TONNE: 1000,
  KG: 1,
  GRAM: 0.001,
  ML: 0.001,
  BAG: 50,
  LITRE: 1,
  OTHER: 1,
};

/** BR-56c: the three percentages are shares of one product's mass, so together they cannot pass 100. */
function assertNpkTotal(parts: ReadonlyArray<number | null | undefined>): void {
  const total = parts.reduce<number>((acc, part) => acc + (part ?? 0), 0);
  if (total > 100) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'nitrogenPct + phosphorusPct + potassiumPct must not exceed 100.',
    });
  }
}

export interface CropInputsService {
  listCropInputs(
    scope: ResolvedScope,
    farmCropId: string,
    query: ListCropInputsQuery,
  ): Promise<ListCropInputsResponse>;
  /**
   * BR-56h: the caller's own inputs across every own crop (live, HARVESTED or FAILED), newest appliedOn
   * first. There is no farmCropId to own-check, so a farmer with nothing to show gets an empty page.
   */
  listFarmCropInputs(
    scope: ResolvedScope,
    query: ListFarmCropInputsQuery,
  ): Promise<ListFarmCropInputsResponse>;
  getCropInput(
    scope: ResolvedScope,
    farmCropId: string,
    id: string,
  ): Promise<CropInputResponse>;
  /**
   * BR-56i: with an `idempotencyKey`, a replay of the same request returns the original row and writes
   * nothing; without one, every call creates a row (the behaviour before the key was honoured).
   */
  createCropInput(
    scope: ResolvedScope,
    farmCropId: string,
    body: CreateCropInputBody,
    idempotencyKey?: string,
  ): Promise<CropInputResponse>;
  updateCropInput(
    scope: ResolvedScope,
    farmCropId: string,
    id: string,
    body: UpdateCropInputBody,
  ): Promise<CropInputResponse>;
  deleteCropInput(
    scope: ResolvedScope,
    farmCropId: string,
    id: string,
  ): Promise<void>;
  getNpkContribution(
    scope: ResolvedScope,
    farmCropId: string,
  ): Promise<CropNpkContributionResponse>;
  /** BR-307 item 4: the crop's reference values for the farmer's own planting. */
  getPlantingReference(
    scope: ResolvedScope,
    farmCropId: string,
  ): Promise<CropPlantingReferenceResponse>;
}

export function createCropInputsService(deps: CropInputsServiceDeps = {
  repo: cropInputsRepo,
  db: pool,
  runTx: withTransaction,
}): CropInputsService {
  const { repo, db, runTx } = deps;
  const idempotency = deps.idempotency ?? idempotencyStore;

  async function assertCropOwnership(executor: Executor, farmerId: string, farmCropId: string): Promise<void> {
    const belongs = await repo.checkFarmCropBelongsToFarmer(executor, farmerId, farmCropId);
    if (!belongs) {
      throw new AppError('NOT_FOUND', { detail: `Farm crop with id "${farmCropId}" not found.` });
    }
  }

  function validateInputValues(body: {
    quantity?: number | undefined;
    appliedOn?: string | undefined;
    nitrogenPct?: number | null | undefined;
    phosphorusPct?: number | null | undefined;
    potassiumPct?: number | null | undefined;
  }) {
    if (body.quantity !== undefined && body.quantity <= 0) {
      throw new AppError('VALIDATION_FAILED', { detail: 'quantity must be greater than 0.' });
    }
    if (body.appliedOn) {
      const today = getTodayKolkata();
      if (body.appliedOn > today) {
        throw new AppError('VALIDATION_FAILED', {
          detail: `appliedOn cannot be in the future (today is ${today} in Asia/Kolkata).`,
        });
      }
    }
    for (const [name, val] of [
      ['nitrogenPct', body.nitrogenPct],
      ['phosphorusPct', body.phosphorusPct],
      ['potassiumPct', body.potassiumPct],
    ] as const) {
      if (val !== undefined && val !== null && (val < 0 || val > 100)) {
        throw new AppError('VALIDATION_FAILED', { detail: `${name} must be between 0 and 100.` });
      }
    }
    assertNpkTotal([body.nitrogenPct, body.phosphorusPct, body.potassiumPct]);
  }

  return {
    async listCropInputs(scope, farmCropId, query) {
      const farmerId = ownFarmerId(scope);
      await assertCropOwnership(db, farmerId, farmCropId);

      const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
      const { items, next } = await repo.listCropInputs(db, farmerId, farmCropId, query.limit, cursor);

      return {
        items,
        page: {
          nextCursor: next === null ? null : encodeCursor(next),
          hasMore: next !== null,
        },
      };
    },

    async listFarmCropInputs(scope, query) {
      const farmerId = ownFarmerId(scope);
      const filters = {
        ...(query.inputType !== undefined ? { inputType: query.inputType } : {}),
        ...(query.from !== undefined ? { from: query.from } : {}),
        ...(query.to !== undefined ? { to: query.to } : {}),
      };
      if (query.nextDue === 'pending') {
        const pendingCursor = query.cursor ? decodePendingCursor(query.cursor) : undefined;
        const pending = await repo.listFarmerPendingNextApplications(db, farmerId, filters, query.limit, pendingCursor);
        return {
          items: pending.items,
          page: {
            nextCursor: pending.next === null ? null : encodePendingCursor(pending.next),
            hasMore: pending.next !== null,
          },
        };
      }
      const cursor = query.cursor ? decodeFarmCursor(query.cursor) : undefined;
      const { items, next } = await repo.listFarmerCropInputs(db, farmerId, filters, query.limit, cursor);

      return {
        items,
        page: {
          nextCursor: next === null ? null : encodeFarmCursor(next),
          hasMore: next !== null,
        },
      };
    },

    async getCropInput(scope, farmCropId, id) {
      const farmerId = ownFarmerId(scope);
      await assertCropOwnership(db, farmerId, farmCropId);

      const record = await repo.findCropInputById(db, farmerId, farmCropId, id);
      if (record === null) {
        throw new AppError('NOT_FOUND', { detail: `Crop input with id "${id}" not found.` });
      }
      return record;
    },

    async createCropInput(scope, farmCropId, body, idempotencyKey) {
      const farmerId = ownFarmerId(scope);
      const key = optionalIdempotencyKey(idempotencyKey);
      validateInputValues(body);
      assertNextNotBeforeApplied(body.appliedOn, body.nextApplicationDate);

      return runTx(async (tx) => {
        // BR-56i: claim the key in this transaction before the write, so a replay returns the
        // stored row without a second insert or audit entry, and a failed create frees the key.
        const idem = key === undefined
          ? undefined
          : await beginIdempotent<CropInputResponse>(idempotency, tx, {
              actorUserId: scope.userId,
              key,
              operation: 'crop_input.create',
              request: { farmCropId, body },
            });
        if (idem?.replay === true) return idem.response;

        await repo.lockFarmer(tx, farmerId);
        await assertCropOwnership(tx, farmerId, farmCropId);

        const created = await repo.createCropInput(tx, farmerId, farmCropId, body);

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_input.create',
          entityType: 'crop_input',
          entityId: created.id,
          after: created,
        });

        if (idem !== undefined && idem.replay === false) await idem.complete(created);
        return created;
      });
    },

    async updateCropInput(scope, farmCropId, id, body) {
      const farmerId = ownFarmerId(scope);
      validateInputValues(body);

      return runTx(async (tx) => {
        await repo.lockFarmer(tx, farmerId);
        await assertCropOwnership(tx, farmerId, farmCropId);

        const before = await repo.findCropInputById(tx, farmerId, farmCropId, id);
        if (before === null) {
          throw new AppError('NOT_FOUND', { detail: `Crop input with id "${id}" not found.` });
        }

        // A patch may change one percentage; the total is judged against the two it leaves untouched.
        assertNpkTotal([
          body.nitrogenPct !== undefined ? body.nitrogenPct : before.nitrogenPct,
          body.phosphorusPct !== undefined ? body.phosphorusPct : before.phosphorusPct,
          body.potassiumPct !== undefined ? body.potassiumPct : before.potassiumPct,
        ]);
        // BR-311: judged against the values the row will have AFTER the patch, so moving appliedOn past a
        // stored date is refused too. Checked before the write, so a refusal leaves the row untouched.
        assertNextNotBeforeApplied(
          body.appliedOn !== undefined ? body.appliedOn : before.appliedOn,
          body.nextApplicationDate !== undefined ? body.nextApplicationDate : before.nextApplicationDate,
        );

        const updated = await repo.updateCropInput(tx, farmerId, farmCropId, id, body);
        if (updated === null) {
          throw new AppError('NOT_FOUND', { detail: `Crop input with id "${id}" not found.` });
        }

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_input.update',
          entityType: 'crop_input',
          entityId: id,
          before,
          after: updated,
          changedFields: changedFields(before as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>),
        });

        return updated;
      });
    },

    async deleteCropInput(scope, farmCropId, id) {
      const farmerId = ownFarmerId(scope);

      return runTx(async (tx) => {
        await repo.lockFarmer(tx, farmerId);
        await assertCropOwnership(tx, farmerId, farmCropId);

        const before = await repo.findCropInputById(tx, farmerId, farmCropId, id);
        if (before === null) {
          throw new AppError('NOT_FOUND', { detail: `Crop input with id "${id}" not found.` });
        }

        const deleted = await repo.softDeleteCropInput(tx, farmerId, farmCropId, id);
        if (!deleted) {
          throw new AppError('NOT_FOUND', { detail: `Crop input with id "${id}" not found.` });
        }

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_input.delete',
          entityType: 'crop_input',
          entityId: id,
          before,
        });
      });
    },

    async getNpkContribution(scope, farmCropId) {
      const farmerId = ownFarmerId(scope);
      await assertCropOwnership(db, farmerId, farmCropId);

      const activeInputs = await repo.getAllActiveInputsForCrop(db, farmerId, farmCropId);

      let totalQuantityKg = 0;
      let totalNitrogenKg = 0;
      let totalPhosphorusKg = 0;
      let totalPotassiumKg = 0;
      let totalCostPaise = 0;

      for (const input of activeInputs) {
        const factor = UNAPPROVED_UNIT_TO_KG_DEFAULTS[input.unit];
        const effectiveKg = input.quantity * factor;
        totalQuantityKg += effectiveKg;

        if (input.nitrogenPct !== null) {
          totalNitrogenKg += effectiveKg * (input.nitrogenPct / 100);
        }
        if (input.phosphorusPct !== null) {
          totalPhosphorusKg += effectiveKg * (input.phosphorusPct / 100);
        }
        if (input.potassiumPct !== null) {
          totalPotassiumKg += effectiveKg * (input.potassiumPct / 100);
        }
        if (input.costInr !== null) {
          totalCostPaise += toPaise(input.costInr);
        }
      }

      const planting = await repo.getPlantingReference(db, farmerId, farmCropId);

      return {
        farmCropId,
        totalInputsCount: activeInputs.length,
        totalQuantityKg: Math.round(totalQuantityKg * 100) / 100,
        totalNitrogenKg: Math.round(totalNitrogenKg * 100) / 100,
        totalPhosphorusKg: Math.round(totalPhosphorusKg * 100) / 100,
        totalPotassiumKg: Math.round(totalPotassiumKg * 100) / 100,
        totalCostInr: fromPaise(totalCostPaise),
        reference: toReferenceBlock(planting?.reference ?? null),
        plotAreaAcres: planting?.plotAreaAcres ?? null,
      };
    },

    async getPlantingReference(scope, farmCropId) {
      const farmerId = ownFarmerId(scope);
      // The repo's own owner join answers null for someone else's (or an unknown) planting: 404,
      // never 403, so the id's existence is not confirmed (BR-36). No input needs to be logged.
      const planting = await repo.getPlantingReference(db, farmerId, farmCropId);
      if (planting === null) {
        throw new AppError('NOT_FOUND', { detail: `Farm crop with id "${farmCropId}" not found.` });
      }
      return { farmCropId, cropId: planting.cropId, reference: toReferenceBlock(planting.reference) };
    },
  };
}

export const cropInputsService: CropInputsService = createCropInputsService();
