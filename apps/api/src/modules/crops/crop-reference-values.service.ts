/**
 * BR-307: the admin sets static reference values per crop (ideal soil pH range, recommended N/P/K
 * in kg of nutrient per hectare per crop cycle). Nothing here computes, compares or advises from them
 * (BR-38): they are stored as typed and shown to the farmer as typed.
 */
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  cropReferenceValuesRepo,
  type CropReferenceValuesRecord,
  type CropReferenceValuesRepo,
} from './crop-reference-values.repo.js';
import type { CropReferenceValuesPutBody, CropReferenceValuesResponse } from './crop-reference-values.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CropReferenceValuesServiceDeps {
  repo: CropReferenceValuesRepo;
  db: Executor;
  runTx: TransactionRunner;
}

export interface CropReferenceValuesService {
  get(scope: ResolvedScope, cropId: string): Promise<CropReferenceValuesResponse>;
  set(scope: ResolvedScope, cropId: string, body: CropReferenceValuesPutBody): Promise<CropReferenceValuesResponse>;
}

/** The shape of a crop with nothing saved: every value null, never a 404 (the crop exists). */
function emptySet(cropId: string): CropReferenceValuesResponse {
  return {
    cropId,
    soilPhMin: null,
    soilPhMax: null,
    nKgPerHa: null,
    pKgPerHa: null,
    kKgPerHa: null,
    note: null,
    updatedBy: null,
    updatedAt: null,
  };
}

/** Explicit mapping, so a column added to the repo record cannot reach the response by a spread. */
function toResponse(record: CropReferenceValuesRecord): CropReferenceValuesResponse {
  return {
    cropId: record.cropId,
    soilPhMin: record.soilPhMin,
    soilPhMax: record.soilPhMax,
    nKgPerHa: record.nKgPerHa,
    pKgPerHa: record.pKgPerHa,
    kKgPerHa: record.kKgPerHa,
    note: record.note,
    updatedBy: record.updatedBy,
    updatedAt: record.updatedAt,
  };
}

function notFound(cropId: string): AppError {
  return new AppError('NOT_FOUND', { detail: `No crop with id ${cropId}.` });
}

function invalid(field: string, detail: string): AppError {
  return new AppError('VALIDATION_FAILED', { detail, errors: { [`body.${field}`]: [detail] } });
}

/**
 * BR-307 item 1: the pH range is a pair. Checked before the transaction opens, so a refusal writes
 * nothing; migration 0258's CHECKs repeat it in case another writer ever skips this service.
 */
function assertPhRange(body: CropReferenceValuesPutBody): void {
  const { soilPhMin: min, soilPhMax: max } = body;
  if ((min === null) !== (max === null)) {
    throw invalid(min === null ? 'soilPhMin' : 'soilPhMax', 'Set both soil pH values or neither.');
  }
  if (min !== null && max !== null && min > max) {
    throw invalid('soilPhMin', 'soilPhMin must not be above soilPhMax.');
  }
}

export function createCropReferenceValuesService(
  deps: Partial<CropReferenceValuesServiceDeps> = {},
): CropReferenceValuesService {
  const repo = deps.repo ?? cropReferenceValuesRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;

  return {
    async get(_scope, cropId) {
      if (!(await repo.findLiveCrop(db, cropId))) throw notFound(cropId);
      const record = await repo.find(db, cropId);
      return record === null ? emptySet(cropId) : toResponse(record);
    },

    async set(scope, cropId, body) {
      assertPhRange(body);
      return runTx(async (tx) => {
        if (!(await repo.findLiveCrop(tx, cropId, { forUpdate: true }))) throw notFound(cropId);
        const previous = await repo.find(tx, cropId);
        const before = previous === null ? emptySet(cropId) : toResponse(previous);
        const after = toResponse(
          await repo.upsert(
            tx,
            cropId,
            {
              soilPhMin: body.soilPhMin,
              soilPhMax: body.soilPhMax,
              nKgPerHa: body.nKgPerHa,
              pKgPerHa: body.pKgPerHa,
              kKgPerHa: body.kKgPerHa,
              note: body.note,
            },
            scope.userId,
          ),
        );
        // Same tx as the upsert: a write that rolls back leaves no audit row claiming it happened.
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'crop_master.reference_values.set',
          entityType: 'crop_master',
          entityId: cropId,
          before,
          after,
          changedFields: changedFields(before, after),
        });
        return after;
      });
    },
  };
}

export const cropReferenceValuesService: CropReferenceValuesService = createCropReferenceValuesService();
