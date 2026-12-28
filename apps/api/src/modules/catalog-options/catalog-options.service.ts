/**
 * Catalog options (BR-274) — business logic for the admin-managed master lists and the farmer's
 * read of them. Takes a `ResolvedScope`, never a Request; throws `AppError`.
 *
 * The catalog is global reference data (like crop_master): it belongs to no farmer, zone or
 * warehouse, so there is no scope filter to apply. `admin.catalog_options.manage` (SA / TOHFA
 * Admin only) guards the writes; `farmer.catalog_options.view` guards the farmer read.
 *
 * Invariants checked here for a clean 409/422 are ALSO enforced by migration 0237 (CHECKs,
 * triggers, unique indexes), so a script or a race cannot break them either.
 */
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { catalogOptionsRepo, type AdminCatalogOptionRow, type CatalogOptionRow, type CatalogOptionsRepo } from './catalog-options.repo.js';
import {
  CODED_KIND_FALLBACK,
  PARENT_KIND,
  PARENTED_KIND,
  type AdminCatalogOption,
  type AdminCatalogOptionList,
  type AdminListCatalogOptionsQuery,
  type CatalogOptionKind,
  type CreateCatalogOptionBody,
  type FarmerCatalogOption,
  type FarmerCatalogOptionList,
  type FarmerListCatalogOptionsQuery,
  type UpdateCatalogOptionBody,
} from './catalog-options.schema.js';
import { deriveSpeciesCodeBase, pickFreeSpeciesCode } from './speciesCode.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CatalogOptionsServiceDeps {
  repo: CatalogOptionsRepo;
  db: Executor;
  runTx: TransactionRunner;
}

export interface CatalogOptionsAdminService {
  list(scope: ResolvedScope, query: AdminListCatalogOptionsQuery): Promise<AdminCatalogOptionList>;
  create(scope: ResolvedScope, body: CreateCatalogOptionBody): Promise<AdminCatalogOption>;
  update(scope: ResolvedScope, id: string, body: UpdateCatalogOptionBody): Promise<AdminCatalogOption>;
}

export interface CatalogOptionsFarmerService {
  list(scope: ResolvedScope, query: FarmerListCatalogOptionsQuery): Promise<FarmerCatalogOptionList>;
}

/** How many times a derived code is re-picked after losing the unique-index race. */
const CODE_ATTEMPTS = 5;

/** Codes are unique per kind (0256, BR-306): a purpose may share a species' code. */
const CODE_INDEX = 'uq_catalog_options_kind_code';

/** A unique violation (23505) and the index it hit. */
function uniqueViolationOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const e = error as { code?: unknown; constraint?: unknown };
  if (e.code !== '23505') return null;
  return typeof e.constraint === 'string' ? e.constraint : '';
}

/** The derived code was taken between the check and the insert; create() retries. */
class CodeRaceLost extends Error {}

function invalid(field: string, detail: string): AppError {
  return new AppError('VALIDATION_FAILED', { detail, errors: { [field]: [detail] } });
}

/** Only breeds have a parent; a parent on any other list is a client error, not an empty list. */
function assertParentAllowed(kind: CatalogOptionKind, parentId: string | undefined, field: string): void {
  if (parentId !== undefined && kind !== PARENTED_KIND) {
    throw invalid(field, `parentId only applies to ${PARENTED_KIND}; a ${kind} option has no parent.`);
  }
}

function duplicateName(kind: CatalogOptionKind, name: string, existing: CatalogOptionRow | null): AppError {
  const retired = existing !== null && !existing.isActive ? ' It is retired: reactivate it instead of adding it again.' : '';
  return new AppError('CONFLICT', { detail: `A ${kind} option named "${name}" already exists in this list.${retired}` });
}

/** The admin item. An explicit copy so a future repo field never reaches a response unnoticed. */
function toAdminItem(r: AdminCatalogOptionRow): AdminCatalogOption {
  return {
    id: r.id,
    kind: r.kind,
    parentId: r.parentId,
    code: r.code,
    name: r.name,
    nameTa: r.nameTa,
    sortOrder: r.sortOrder,
    isActive: r.isActive,
    usageCount: r.usageCount,
  };
}

/** The farmer item: an allow-list (root CLAUDE.md §2.5). No counts, no state, no audit fields. */
function toFarmerItem(r: CatalogOptionRow): FarmerCatalogOption {
  return { id: r.id, kind: r.kind, parentId: r.parentId, code: r.code, name: r.name, nameTa: r.nameTa };
}

export function createCatalogOptionsAdminService(deps: Partial<CatalogOptionsServiceDeps> = {}): CatalogOptionsAdminService {
  const repo = deps.repo ?? catalogOptionsRepo;
  const db = deps.db ?? pool;
  const runTx: TransactionRunner = deps.runTx ?? withTransaction;

  /** 422 unless the parent rules hold: a breed has a species parent, nothing else has a parent. */
  async function assertParent(tx: Executor, body: CreateCatalogOptionBody): Promise<void> {
    assertParentAllowed(body.kind, body.parentId, 'body.parentId');
    if (body.kind !== PARENTED_KIND) return;
    if (body.parentId === undefined) {
      throw invalid('body.parentId', `A ${PARENTED_KIND} needs parentId: the ${PARENT_KIND} it belongs to.`);
    }
    const parent = await repo.findById(tx, body.parentId);
    if (parent === null || parent.kind !== PARENT_KIND) {
      throw invalid('body.parentId', `parentId must be the id of a ${PARENT_KIND} option.`);
    }
  }

  async function loadAdmin(tx: Executor, id: string): Promise<AdminCatalogOptionRow> {
    const row = await repo.findAdminById(tx, id);
    if (row === null) throw new AppError('NOT_FOUND', { detail: `No catalog option with id ${id}.` });
    return row;
  }

  /** One create attempt in the caller's transaction. */
  async function createIn(tx: Executor, scope: ResolvedScope, body: CreateCatalogOptionBody): Promise<AdminCatalogOption> {
    await assertParent(tx, body);
    const parentId = body.parentId ?? null;

    const existing = await repo.findByName(tx, { kind: body.kind, parentId, name: body.name });
    if (existing !== null) throw duplicateName(body.kind, body.name, existing);

    // BR-274 / BR-306: a species or purpose code is derived from the name once, here, and never
    // changes. Only codes of the same kind can clash (uq_catalog_options_kind_code).
    let code: string | null = null;
    const fallback = CODED_KIND_FALLBACK[body.kind];
    if (fallback !== undefined) {
      const base = deriveSpeciesCodeBase(body.name, fallback);
      code = pickFreeSpeciesCode(base, new Set(await repo.findTakenCodes(tx, base, body.kind)));
    }
    const sortOrder = body.sortOrder ?? (await repo.nextSortOrder(tx, body.kind, parentId));

    let id: string;
    try {
      id = await repo.insert(tx, {
        kind: body.kind,
        parentId,
        code,
        name: body.name,
        nameTa: body.nameTa ?? null,
        sortOrder,
        createdBy: scope.userId,
      });
    } catch (error) {
      const index = uniqueViolationOf(error);
      if (index === CODE_INDEX) throw new CodeRaceLost();
      // uq_catalog_options_kind_parent_name: a concurrent create of the same name won the race.
      if (index !== null) throw duplicateName(body.kind, body.name, null);
      throw error;
    }

    const created = await loadAdmin(tx, id);
    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'catalog_options.create',
      entityType: 'catalog_option',
      entityId: id,
      after: toAdminItem(created),
    });
    return toAdminItem(created);
  }

  return {
    async list(_scope, query) {
      assertParentAllowed(query.kind, query.parentId, 'query.parentId');
      const rows = await repo.listAdmin(db, { kind: query.kind, parentId: query.parentId, includeInactive: query.includeInactive });
      return { items: rows.map(toAdminItem) };
    },

    async create(scope, body) {
      for (let attempt = 1; attempt <= CODE_ATTEMPTS; attempt += 1) {
        try {
          return await runTx((tx) => createIn(tx, scope, body));
        } catch (error) {
          if (!(error instanceof CodeRaceLost)) throw error;
        }
      }
      throw new AppError('CONFLICT', { detail: `Could not allocate a unique code for "${body.name}". Please retry.` });
    },

    async update(scope, id, body) {
      return runTx(async (tx) => {
        const before = await loadAdmin(tx, id);

        if (body.name !== undefined) {
          const clash = await repo.findByName(tx, { kind: before.kind, parentId: before.parentId, name: body.name, excludeId: id });
          if (clash !== null) throw duplicateName(before.kind, body.name, clash);
        }

        // Retiring (isActive: false) is an UPDATE only: farmer records hold text, never this id,
        // so nothing else is touched. A retired species' breeds keep their own flag and are hidden
        // with it by the list queries.
        try {
          const updated = await repo.update(tx, id, {
            name: body.name,
            nameTa: body.nameTa,
            sortOrder: body.sortOrder,
            isActive: body.isActive,
          });
          if (!updated) throw new AppError('NOT_FOUND', { detail: `No catalog option with id ${id}.` });
        } catch (error) {
          if (uniqueViolationOf(error) !== null) throw duplicateName(before.kind, body.name ?? before.name, null);
          throw error;
        }

        const after = await loadAdmin(tx, id);
        const beforeItem = toAdminItem(before);
        const afterItem = toAdminItem(after);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'catalog_options.update',
          entityType: 'catalog_option',
          entityId: id,
          before: beforeItem,
          after: afterItem,
          changedFields: changedFields(beforeItem, afterItem),
        });
        return afterItem;
      });
    },
  };
}

export function createCatalogOptionsFarmerService(
  deps: Partial<Pick<CatalogOptionsServiceDeps, 'repo' | 'db'>> = {},
): CatalogOptionsFarmerService {
  const repo = deps.repo ?? catalogOptionsRepo;
  const db = deps.db ?? pool;
  return {
    async list(_scope, query) {
      assertParentAllowed(query.kind, query.parentId, 'query.parentId');
      const rows = await repo.listActive(db, { kind: query.kind, parentId: query.parentId });
      return { items: rows.map(toFarmerItem) };
    },
  };
}

export const catalogOptionsAdminService: CatalogOptionsAdminService = createCatalogOptionsAdminService();
export const catalogOptionsFarmerService: CatalogOptionsFarmerService = createCatalogOptionsFarmerService();
