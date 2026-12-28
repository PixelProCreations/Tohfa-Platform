/**
 * pest.admin-catalog.service — business rules for the admin reference tools.
 *
 *  - BR-308 pest master: edit and retire (never delete); the crop link is
 *    `pest_library_crops`, and `pest_library.crops` (text[]) is rewritten from
 *    it in the same transaction so the two never disagree.
 *  - BR-309 treatment guides: four stored form fields, edit and retire.
 *  - BR-310 weather risk notes: admin-written static advisories.
 *
 * BR-38: everything here is text an admin typed. Nothing is computed,
 * suggested, scheduled or derived from a live feed.
 *
 * Every write runs in one transaction with its audit_log row (CLAUDE.md §6):
 * a write that rolls back must not leave an audit row claiming it happened.
 */
import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  pestAdminCatalogRepo,
  type AdminPestColumns,
  type AdminPestItem,
  type AdminTreatmentGuide,
  type AdminWeatherRiskNote,
  type GuideColumns,
  type NoteColumns,
  type PestAdminCatalogRepo,
} from './pest.admin-catalog.repo.js';
import type {
  AdminListPestLibraryQuery,
  CreateAdminPestBody,
  CreateTreatmentGuideBody,
  CreateWeatherRiskNoteBody,
  ListTreatmentGuidesQuery,
  UpdateAdminPestBody,
  UpdateTreatmentGuideBody,
  UpdateWeatherRiskNoteBody,
} from './pest.admin-catalog.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface PestAdminCatalogDeps {
  repo: PestAdminCatalogRepo;
  runTx: TransactionRunner;
  db: Executor;
}

export interface Page<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

function paginate<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, page: { nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null, hasMore } };
}

/** The unique index on pest_library.name is case-sensitive; a race past the lower() check still lands here. */
function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

function pestNameConflict(name: string): AppError {
  return new AppError('CONFLICT', { detail: `Pest entry "${name}" already exists.` });
}

function has<T extends object>(body: T, key: keyof T): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
}

export function createPestAdminCatalogService(deps: Partial<PestAdminCatalogDeps> = {}) {
  const repo = deps.repo ?? pestAdminCatalogRepo;
  const runTx = deps.runTx ?? withTransaction;
  const db = deps.db ?? pool;

  /**
   * BR-308 rule 3. Two ways in, never both:
   *  - `cropIds`: every id must be a live crop master row (else 422); the
   *    names written to `crops` are the linked crops' names in name order.
   *  - `crops` (legacy names): stored as sent; every name matching a live crop
   *    master name (case-insensitive, trimmed — the 0259 backfill rule) is linked.
   */
  async function resolveCropLink(
    tx: Executor,
    body: { crops?: string[] | undefined; cropIds?: string[] | undefined },
  ): Promise<{ crops: string[]; cropIds: string[] } | undefined> {
    if (body.cropIds !== undefined) {
      const unique = [...new Set(body.cropIds)];
      const found = await repo.findLiveCropsByIds(tx, unique);
      if (found.length !== unique.length) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Every cropId must reference an existing crop.',
          errors: { 'body.cropIds': ['Must reference existing, not deleted crop master entries.'] },
        });
      }
      return { crops: found.map((c) => c.name), cropIds: found.map((c) => c.id) };
    }
    if (body.crops !== undefined) {
      return { crops: body.crops, cropIds: await repo.findLiveCropIdsByNames(tx, body.crops) };
    }
    return undefined;
  }

  function refuseBothCropFields(body: { crops?: unknown; cropIds?: unknown }): void {
    if (body.crops !== undefined && body.cropIds !== undefined) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'Send either cropIds or crops, not both.',
        errors: { 'body.cropIds': ['Cannot be combined with crops.'] },
      });
    }
  }

  /** BR-309 rule 1: any status is linkable (inputName is hidden from farmers unless APPROVED), but not a deleted row. */
  async function requireLiveInput(tx: Executor, inputId: string | null | undefined): Promise<void> {
    if (inputId === null || inputId === undefined) return;
    if (!(await repo.liveInputExists(tx, inputId))) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'inputId does not reference an existing approved input.',
        errors: { 'body.inputId': ['Must reference an existing approved input.'] },
      });
    }
  }

  /** BR-310 rule 1. A null bound is open, so only two present bounds can be inverted. */
  function requireWindowOrder(validFrom: string | null | undefined, validUntil: string | null | undefined): void {
    if (validFrom !== null && validFrom !== undefined && validUntil !== null && validUntil !== undefined && validFrom > validUntil) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'validFrom must be on or before validUntil.',
        errors: { 'body.validFrom': ['Must be on or before validUntil.'] },
      });
    }
  }

  return {
    /** BR-312: the admin home's counts and latest pests (read-only, pest.library.view). */
    async summary() {
      return repo.summary(db);
    },

    // -----------------------------------------------------------------------
    // pest master (BR-308)
    // -----------------------------------------------------------------------

    async listPests(query: AdminListPestLibraryQuery): Promise<Page<AdminPestItem>> {
      const rows = await repo.listPests(db, {
        category: query.category,
        search: query.search,
        cropId: query.cropId,
        includeInactive: query.includeInactive,
        cursor: query.cursor,
        take: query.limit + 1,
      });
      return paginate(rows, query.limit);
    },

    /** The admin detail shows retired entries too (BR-308 rule 2). */
    async getPest(id: string): Promise<AdminPestItem> {
      const pest = await repo.findPestById(db, id);
      if (pest === null) throw new AppError('NOT_FOUND', { detail: 'Pest library entry not found.' });
      return pest;
    },

    async createPest(scope: ResolvedScope, body: CreateAdminPestBody): Promise<AdminPestItem> {
      refuseBothCropFields(body);
      try {
        return await runTx(async (tx) => {
          if ((await repo.findPestIdByName(tx, body.name)) !== null) throw pestNameConflict(body.name);
          const link = await resolveCropLink(tx, body);

          const id = await repo.insertPest(tx, {
            name: body.name,
            scientific_name: body.scientificName ?? null,
            category: body.category,
            risk_level: body.riskLevel,
            crops: link?.crops ?? [],
            season: body.season ?? null,
            symptoms: body.symptoms,
            organic_treatments: body.organicTreatments,
            prevention: body.prevention,
            recommended_treatment: body.recommendedTreatment ?? null,
            interval_days: body.intervalDays ?? null,
            phi_days: body.phiDays ?? null,
          });
          if (link !== undefined && link.cropIds.length > 0) await repo.replacePestCrops(tx, id, link.cropIds);

          const created = await repo.findPestById(tx, id);
          if (created === null) throw new Error('pest_library insert not readable in its own transaction');
          await writeAuditLog(tx, {
            actorId: scope.userId,
            actorRole: scope.roleCode,
            actionCode: 'pest.library.manage',
            entityType: 'pest_library',
            entityId: id,
            after: created,
          });
          return created;
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw pestNameConflict(body.name);
        throw err;
      }
    },

    async updatePest(scope: ResolvedScope, id: string, body: UpdateAdminPestBody): Promise<AdminPestItem> {
      refuseBothCropFields(body);
      try {
        return await runTx(async (tx) => {
          const before = await repo.findPestById(tx, id, true);
          if (before === null) throw new AppError('NOT_FOUND', { detail: 'Pest library entry not found.' });
          if (body.name !== undefined && (await repo.findPestIdByName(tx, body.name, id)) !== null) {
            throw pestNameConflict(body.name);
          }
          const link = await resolveCropLink(tx, body);

          // Body field -> column. `null` reaches the column only for optional
          // fields: the schema refuses null on the required ones.
          const columns: AdminPestColumns = {};
          if (body.name !== undefined) columns.name = body.name;
          if (has(body, 'scientificName')) columns.scientific_name = body.scientificName ?? null;
          if (body.category !== undefined) columns.category = body.category;
          if (body.riskLevel !== undefined) columns.risk_level = body.riskLevel;
          if (has(body, 'season')) columns.season = body.season ?? null;
          if (body.symptoms !== undefined) columns.symptoms = body.symptoms;
          if (body.organicTreatments !== undefined) columns.organic_treatments = body.organicTreatments;
          if (body.prevention !== undefined) columns.prevention = body.prevention;
          if (has(body, 'recommendedTreatment')) columns.recommended_treatment = body.recommendedTreatment ?? null;
          if (has(body, 'intervalDays')) columns.interval_days = body.intervalDays ?? null;
          if (has(body, 'phiDays')) columns.phi_days = body.phiDays ?? null;
          if (body.isActive !== undefined) columns.is_active = body.isActive;
          if (link !== undefined) columns.crops = link.crops;

          await repo.updatePest(tx, id, columns);
          if (link !== undefined) await repo.replacePestCrops(tx, id, link.cropIds);

          const after = await repo.findPestById(tx, id);
          if (after === null) throw new AppError('NOT_FOUND', { detail: 'Pest library entry not found.' });
          await writeAuditLog(tx, {
            actorId: scope.userId,
            actorRole: scope.roleCode,
            actionCode: 'pest.library.update',
            entityType: 'pest_library',
            entityId: id,
            before,
            after,
            changedFields: changedFields({ ...before }, { ...after }),
          });
          return after;
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw pestNameConflict(body.name ?? '');
        throw err;
      }
    },

    // -----------------------------------------------------------------------
    // treatment guides (BR-309)
    // -----------------------------------------------------------------------

    async listGuides(query: ListTreatmentGuidesQuery): Promise<Page<AdminTreatmentGuide>> {
      const rows = await repo.listGuides(db, {
        pestId: query.pestId,
        cropId: query.cropId,
        method: query.method,
        includeInactive: query.includeInactive,
        cursor: query.cursor,
        take: query.limit + 1,
      });
      return paginate(rows, query.limit);
    },

    async createGuide(scope: ResolvedScope, body: CreateTreatmentGuideBody): Promise<AdminTreatmentGuide> {
      return runTx(async (tx) => {
        await requireLiveInput(tx, body.inputId);
        const created = await repo.insertGuide(tx, {
          pest_library_id: body.pestId ?? null,
          crop_id: body.cropId ?? null,
          crop_name: body.cropName ?? null,
          title: body.title,
          method: body.method,
          summary: body.summary,
          dosage: body.dosage ?? null,
          application_steps: JSON.stringify(body.applicationSteps),
          phi_days: body.phiDays ?? null,
          safety_notes: body.safetyNotes ?? null,
          input_id: body.inputId ?? null,
          growing_stage: body.growingStage ?? null,
          frequency: body.frequency ?? null,
          restrictions: body.restrictions ?? null,
          created_by: scope.userId,
        });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'pest.library.manage',
          entityType: 'treatment_guide',
          entityId: created.id,
          after: created,
        });
        return created;
      });
    },

    async updateGuide(scope: ResolvedScope, id: string, body: UpdateTreatmentGuideBody): Promise<AdminTreatmentGuide> {
      return runTx(async (tx) => {
        const before = await repo.findGuideById(tx, id, true);
        if (before === null) throw new AppError('NOT_FOUND', { detail: 'Treatment guide not found.' });
        await requireLiveInput(tx, body.inputId);

        const columns: GuideColumns = {};
        if (has(body, 'pestId')) columns.pest_library_id = body.pestId ?? null;
        if (has(body, 'cropId')) columns.crop_id = body.cropId ?? null;
        if (has(body, 'cropName')) columns.crop_name = body.cropName ?? null;
        if (body.title !== undefined) columns.title = body.title;
        if (body.method !== undefined) columns.method = body.method;
        if (body.summary !== undefined) columns.summary = body.summary;
        if (has(body, 'dosage')) columns.dosage = body.dosage ?? null;
        if (body.applicationSteps !== undefined) columns.application_steps = JSON.stringify(body.applicationSteps);
        if (has(body, 'phiDays')) columns.phi_days = body.phiDays ?? null;
        if (has(body, 'safetyNotes')) columns.safety_notes = body.safetyNotes ?? null;
        if (has(body, 'inputId')) columns.input_id = body.inputId ?? null;
        if (has(body, 'growingStage')) columns.growing_stage = body.growingStage ?? null;
        if (has(body, 'frequency')) columns.frequency = body.frequency ?? null;
        if (has(body, 'restrictions')) columns.restrictions = body.restrictions ?? null;
        if (body.isActive !== undefined) columns.is_active = body.isActive;

        const after = await repo.updateGuide(tx, id, columns, scope.userId);
        if (after === null) throw new AppError('NOT_FOUND', { detail: 'Treatment guide not found.' });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'treatment_guide.update',
          entityType: 'treatment_guide',
          entityId: id,
          before,
          after,
          changedFields: changedFields({ ...before }, { ...after }),
        });
        return after;
      });
    },

    // -----------------------------------------------------------------------
    // weather risk notes (BR-310)
    // -----------------------------------------------------------------------

    /** Every note, retired and expired included, newest first (BR-310 rule 2). */
    async listWeatherNotes(): Promise<{ items: AdminWeatherRiskNote[] }> {
      return { items: await repo.listWeatherNotes(db) };
    },

    async createWeatherNote(scope: ResolvedScope, body: CreateWeatherRiskNoteBody): Promise<AdminWeatherRiskNote> {
      requireWindowOrder(body.validFrom, body.validUntil);
      return runTx(async (tx) => {
        const created = await repo.insertWeatherNote(tx, {
          region: body.region,
          note: body.note,
          risk_level: body.riskLevel ?? null,
          valid_from: body.validFrom ?? null,
          valid_until: body.validUntil ?? null,
          created_by: scope.userId,
        });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'weather_risk_note.create',
          entityType: 'weather_risk_note',
          entityId: created.id,
          after: created,
        });
        return created;
      });
    },

    async updateWeatherNote(scope: ResolvedScope, id: string, body: UpdateWeatherRiskNoteBody): Promise<AdminWeatherRiskNote> {
      return runTx(async (tx) => {
        const before = await repo.findWeatherNoteById(tx, id, true);
        if (before === null) throw new AppError('NOT_FOUND', { detail: 'Weather risk note not found.' });
        // The window is checked on the row as it will be after the patch, so a
        // patch of one bound cannot invert it against the stored other bound.
        requireWindowOrder(
          has(body, 'validFrom') ? body.validFrom : before.validFrom,
          has(body, 'validUntil') ? body.validUntil : before.validUntil,
        );

        const columns: NoteColumns = {};
        if (body.region !== undefined) columns.region = body.region;
        if (body.note !== undefined) columns.note = body.note;
        if (has(body, 'riskLevel')) columns.risk_level = body.riskLevel ?? null;
        if (has(body, 'validFrom')) columns.valid_from = body.validFrom ?? null;
        if (has(body, 'validUntil')) columns.valid_until = body.validUntil ?? null;
        if (body.isActive !== undefined) columns.is_active = body.isActive;

        const after = await repo.updateWeatherNote(tx, id, columns, scope.userId);
        if (after === null) throw new AppError('NOT_FOUND', { detail: 'Weather risk note not found.' });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'weather_risk_note.update',
          entityType: 'weather_risk_note',
          entityId: id,
          before,
          after,
          changedFields: changedFields({ ...before }, { ...after }),
        });
        return after;
      });
    },
  };
}

export type PestAdminCatalogService = ReturnType<typeof createPestAdminCatalogService>;

/** The production instance. */
export const pestAdminCatalogService: PestAdminCatalogService = createPestAdminCatalogService();
