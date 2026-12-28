import { randomBytes } from 'node:crypto';
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { inputsRepo, type InputCursor } from './inputs.repo.js';
import {
  publicInputResponse,
  type AdminInputResponse,
  type CreateInputBody,
  type CreateInputSuggestionBody,
  type InputStatus,
  type InputSuggestionList,
  type InputSuggestionResponse,
  type ListInputsQuery,
  type PublicInputResponse,
  type UpdateInputBody,
} from './inputs.schema.js';

function encodeCursor(cursor: InputCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdAt, cursor.id]), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): InputCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      !Number.isNaN(Date.parse(parsed[0])) &&
      typeof parsed[1] === 'string'
    ) {
      return { createdAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // fall through
  }
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is invalid.' });
}

/**
 * BR-304 rule 5: the farmer item, copied field by field from an explicit list. `.parse()` on the
 * strict schema then refuses anything that does not fit it (a null category on an APPROVED row
 * is impossible: approved_inputs_complete_unless_pending_chk).
 */
function toPublicInput(row: AdminInputResponse): PublicInputResponse {
  return publicInputResponse.parse({
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    farmingType: row.farmingType,
    manufacturer: row.manufacturer,
    registrationId: row.registrationId,
    composition: row.composition,
    applicableCrops: row.applicableCrops,
    dosage: row.dosage,
    applicationMethod: row.applicationMethod,
    inputType: row.inputType,
    defaultUnit: row.defaultUnit,
    phiDays: row.phiDays,
    nitrogenPct: row.nitrogenPct,
    phosphorusPct: row.phosphorusPct,
    potassiumPct: row.potassiumPct,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

/** BR-305 rule 6: what a farmer sees of their own request. No note, reason or documents. */
function toSuggestion(row: AdminInputResponse): InputSuggestionResponse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    inputType: row.inputType,
    status: row.status,
    createdAt: row.createdAt,
  };
}

/**
 * BR-304 rule 2: N+P+K at most 100, exactly BR-56's assertNpkTotal (crop-inputs.service.ts, not
 * exported). Kept identical on purpose: the farmer app copies these percentages into a crop-input
 * log, which runs the BR-56 check, so the master must never hold a set that check would refuse.
 * Each value's own 0-100 range is the schema's job.
 */
function assertNpkTotal(parts: ReadonlyArray<number | null | undefined>): void {
  const total = parts.reduce<number>((acc, part) => acc + (part ?? 0), 0);
  if (total > 100) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'nitrogenPct + phosphorusPct + potassiumPct must not exceed 100.',
    });
  }
}

/** The value a PATCH leaves in a column: the sent value (null included), else the stored one. */
function merged<T>(sent: T | undefined, stored: T): T {
  return sent === undefined ? stored : sent;
}

/**
 * BR-305 rule 4: only a PENDING row (a farmer's request) may lack category or manufacturer; an
 * APPROVED or INACTIVE row must carry both. The database refuses it too
 * (approved_inputs_complete_unless_pending_chk); checked here for a 422 that names the field.
 */
function assertCompleteUnlessPending(status: InputStatus, category: string | null, manufacturer: string | null): void {
  if (status === 'PENDING') return;
  const missing = [
    ...(category === null ? ['category'] : []),
    ...(manufacturer === null ? ['manufacturer'] : []),
  ];
  if (missing.length === 0) return;
  const detail = `An ${status} input needs ${missing.join(' and ')}. Complete the request before changing its status.`;
  throw new AppError('VALIDATION_FAILED', {
    detail,
    errors: Object.fromEntries(missing.map((field) => [`body.${field}`, [`${field} is required when status is ${status}.`]])),
  });
}

/** BR-305 rule 2: `REQ-` + 8 upper-case hex characters. */
function newRequestCode(): string {
  return `REQ-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** How many generated request codes are tried before giving up with 409. */
const REQUEST_CODE_ATTEMPTS = 5;
const CODE_INDEX = 'uq_approved_inputs_code';

/** The generated code was taken (the unique index refused it); suggest() picks another. */
class RequestCodeTaken extends Error {}

/** How many of a farmer's own requests GET /inputs/suggestions returns. */
const SUGGESTION_LIST_LIMIT = 100;

function mapUniqueViolation(error: unknown, code: string): never {
  if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505') {
    throw new AppError('CONFLICT', { detail: `An input with code "${code}" already exists.` });
  }
  throw error;
}

export const inputsService = {
  /** BR-312: the admin home's counts and latest rows. Catalogue-wide, like the admin list. */
  async summaryAdmin() {
    return inputsRepo.summary(pool);
  },

  async listAdmin(query: ListInputsQuery) {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const { items, next } = await inputsRepo.list(pool, {
      status: query.status,
      category: query.category,
      search: query.search,
      cursor,
      limit: query.limit,
    });
    return {
      items,
      page: { nextCursor: next === null ? null : encodeCursor(next), hasMore: next !== null },
    };
  },

  async getAdmin(id: string): Promise<AdminInputResponse> {
    const row = await inputsRepo.findById(pool, id, false);
    if (row === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });
    return row;
  },

  async create(scope: ResolvedScope, body: CreateInputBody): Promise<AdminInputResponse> {
    assertNpkTotal([body.nitrogenPct, body.phosphorusPct, body.potassiumPct]);
    return withTransaction(async (tx) => {
      let id: string;
      try {
        id = await inputsRepo.create(tx, {
          code: body.code.toUpperCase(),
          name: body.name,
          category: body.category,
          subcategory: body.subcategory ?? null,
          farmingType: body.farmingType ?? null,
          manufacturer: body.manufacturer,
          registrationId: body.registrationId ?? null,
          composition: body.composition ?? null,
          applicableCrops: body.applicableCrops,
          dosage: body.dosage ?? null,
          applicationMethod: body.applicationMethod ?? null,
          inputType: body.inputType ?? null,
          defaultUnit: body.defaultUnit ?? null,
          phiDays: body.phiDays ?? null,
          nitrogenPct: body.nitrogenPct ?? null,
          phosphorusPct: body.phosphorusPct ?? null,
          potassiumPct: body.potassiumPct ?? null,
          status: body.status,
          referenceNote: body.referenceNote ?? null,
          statusReason: body.statusReason ?? null,
          supportingDocs: body.supportingDocs,
          approvedBy: body.status === 'APPROVED' ? scope.userId : null,
          actorId: scope.userId,
        });
      } catch (error) {
        mapUniqueViolation(error, body.code);
      }

      const created = await inputsRepo.findById(tx, id, false);
      if (created === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'inputs.create',
        entityType: 'approved_input',
        entityId: id,
        after: created,
      });
      return created;
    });
  },

  async update(scope: ResolvedScope, id: string, body: UpdateInputBody): Promise<AdminInputResponse> {
    return withTransaction(async (tx) => {
      const before = await inputsRepo.findById(tx, id, false);
      if (before === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });

      // Both checks run on the row as it will be after the patch, before anything is written.
      assertNpkTotal([
        merged(body.nitrogenPct, before.nitrogenPct),
        merged(body.phosphorusPct, before.phosphorusPct),
        merged(body.potassiumPct, before.potassiumPct),
      ]);
      assertCompleteUnlessPending(
        merged(body.status, before.status),
        merged(body.category, before.category),
        merged(body.manufacturer, before.manufacturer),
      );

      const patch: Record<string, unknown> = { ...body };
      if (body.code !== undefined) patch['code'] = body.code.toUpperCase();
      if (body.status === 'APPROVED') {
        patch['approvedBy'] = scope.userId;
      }

      try {
        await inputsRepo.update(tx, id, patch, scope.userId);
      } catch (error) {
        mapUniqueViolation(error, body.code ?? before.code);
      }

      const after = await inputsRepo.findById(tx, id, false);
      if (after === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'inputs.update',
        entityType: 'approved_input',
        entityId: id,
        before,
        after,
        changedFields: changedFields(before, after),
      });
      return after;
    });
  },

  async remove(scope: ResolvedScope, id: string): Promise<void> {
    await withTransaction(async (tx) => {
      const before = await inputsRepo.findById(tx, id, false);
      if (before === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });
      const deleted = await inputsRepo.softDelete(tx, id, scope.userId);
      if (!deleted) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'inputs.delete',
        entityType: 'approved_input',
        entityId: id,
        before,
      });
    });
  },

  async listPublic(query: ListInputsQuery) {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const { items, next } = await inputsRepo.list(pool, {
      status: 'APPROVED',
      category: query.category,
      search: query.search,
      cursor,
      limit: query.limit,
    });
    return {
      items: items.map(toPublicInput),
      page: { nextCursor: next === null ? null : encodeCursor(next), hasMore: next !== null },
    };
  },

  /**
   * BR-305: a farmer's request for a missing input. `scope.userId` is the farmer's user id; the
   * row is PENDING and stays out of the farmer catalogue until an admin approves it.
   */
  async suggest(scope: ResolvedScope, body: CreateInputSuggestionBody): Promise<InputSuggestionResponse> {
    for (let attempt = 1; attempt <= REQUEST_CODE_ATTEMPTS; attempt += 1) {
      try {
        // A unique violation aborts the PostgreSQL transaction, so each attempt is its own.
        return await withTransaction(async (tx) => {
          const existing = await inputsRepo.findLiveIdByName(tx, body.name);
          if (existing !== null) {
            throw new AppError('CONFLICT', {
              detail: `An input named "${body.name}" is already in the catalogue or waiting for review.`,
            });
          }

          let id: string;
          try {
            id = await inputsRepo.createSuggestion(tx, {
              code: newRequestCode(),
              name: body.name,
              inputType: body.inputType ?? null,
              manufacturer: body.manufacturer ?? null,
              composition: body.composition ?? null,
              referenceNote: body.note ?? null,
              actorId: scope.userId,
            });
          } catch (error) {
            const e = error as { code?: unknown; constraint?: unknown };
            if (e?.code === '23505' && e.constraint === CODE_INDEX) throw new RequestCodeTaken();
            throw error;
          }

          const created = await inputsRepo.findById(tx, id, false);
          if (created === null) throw new AppError('NOT_FOUND', { detail: `Input ${id} not found.` });
          await writeAuditLog(tx, {
            actorId: scope.userId,
            actorRole: scope.roleCode,
            actionCode: 'inputs.suggest',
            entityType: 'approved_input',
            entityId: id,
            after: created,
          });
          return toSuggestion(created);
        });
      } catch (error) {
        if (!(error instanceof RequestCodeTaken)) throw error;
      }
    }
    throw new AppError('CONFLICT', { detail: 'Could not allocate a unique request code. Please retry.' });
  },

  /** BR-305 rule 6: the caller's own requests only; none is an empty list, not an error. */
  async listSuggestions(scope: ResolvedScope): Promise<InputSuggestionList> {
    const rows = await inputsRepo.listByCreator(pool, scope.userId, SUGGESTION_LIST_LIMIT);
    return { items: rows.map(toSuggestion) };
  },

  async getPublic(id: string): Promise<PublicInputResponse> {
    const row = await inputsRepo.findById(pool, id, true);
    if (row === null) throw new AppError('NOT_FOUND', { detail: `Approved input ${id} not found.` });
    return toPublicInput(row);
  },
};
