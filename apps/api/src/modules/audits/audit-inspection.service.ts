/**
 * BR-336 — the 12-step audit inspection.
 *
 * Saving a step records what the auditor saw. It writes audit_inspection_steps and one audit_log
 * row, and nothing that belongs to the farmer: a certificate marked expired here is still judged
 * only by the certification module, and a corrected phone number does not touch the profile.
 *
 * Which steps are mandatory for completing is NOT decided, so unfinished steps are only returned.
 */
import { isDeepStrictEqual } from 'node:util';
import { writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { assertPredicate, type ResolvedScope } from '../../rbac/requirePermission.js';
import { auditInspectionRepo as repo, type StoredStepRow } from './audit-inspection.repo.js';
import {
  EXTERNAL_AUDIT_STEP,
  RATING_STEP,
  STORED_STEPS,
  inspectionStepSchemas,
  missingStepFields,
  practiceSections,
  type AnyStepData,
  type AuditInspection,
  type InspectionStep,
  type InspectionStepBody,
  type InspectionStepData,
  type InspectionStepSaved,
  type StoredStep,
} from './audit-inspection.schema.js';
import { farmRatingsRepo } from '../farm-ratings/farm-ratings.repo.js';
import { auditsRepo, type AuditRow } from './audits.repo.js';
import { adminAccess, fieldError, invalidState, notFound, resolveReportUpload } from './audits.service.js';

/** Which source data the reader may see (rule 10), resolved by the route from docs/rbac.json. */
export interface InspectionReadAccess {
  contact: boolean;
  documents: boolean;
  certifications: boolean;
  soilTests: boolean;
}

function toStep(step: StoredStep, row: StoredStepRow | undefined): InspectionStep {
  if (row === undefined) {
    return { step, state: 'NOT_STARTED', version: 0, data: null, missingFields: [], savedAt: null, savedByName: null };
  }
  const missingFields = missingStepFields(step, row.data);
  return {
    step,
    state: missingFields.length === 0 ? 'DONE' : 'IN_PROGRESS',
    version: row.version,
    data: row.data as Record<string, unknown>,
    missingFields,
    savedAt: row.savedAt.toISOString(),
    savedByName: row.savedByName,
  };
}

/** Step 12 is the score sheet; a category without a score is missing, never zero (BR-06). */
async function ratingStep(tx: Executor, auditId: string): Promise<InspectionStep> {
  const categories = await auditsRepo.findActiveCategories(tx);
  const scored = new Set((await auditsRepo.findCategoryScores(tx, auditId)).map((row) => row.categoryId));
  const missingFields = categories.filter((category) => !scored.has(category.id)).map((category) => category.code);
  const state = missingFields.length === 0 ? 'DONE' : scored.size === 0 ? 'NOT_STARTED' : 'IN_PROGRESS';
  return { step: RATING_STEP, state, version: 0, data: null, missingFields, savedAt: null, savedByName: null };
}

/** The tier the ten saved scores would complete with. The bands themselves stay with their own permission. */
async function provisionalTier(tx: Executor, auditId: string, rating: InspectionStep): Promise<string | null> {
  if (rating.state !== 'DONE') return null;
  const scores = await auditsRepo.findCategoryScores(tx, auditId);
  return farmRatingsRepo.resolveTierForScore(tx, scores.reduce((sum, row) => sum + row.score, 0));
}

async function allSteps(tx: Executor, auditId: string): Promise<{ steps: InspectionStep[]; unfinishedSteps: number[] }> {
  const rows = new Map((await repo.findSteps(tx, auditId)).map((row) => [row.step, row] as const));
  const steps = [...STORED_STEPS.map((step) => toStep(step, rows.get(step))), await ratingStep(tx, auditId)];
  return { steps, unfinishedSteps: steps.filter((step) => step.state !== 'DONE').map((step) => step.step) };
}

function parseStepData(step: StoredStep, data: Record<string, unknown>): AnyStepData {
  const parsed = inspectionStepSchemas[step].safeParse(data);
  if (parsed.success) return parsed.data;
  const errors: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const field = ['body', 'data', ...issue.path].join('.');
    (errors[field] ??= []).push(issue.message);
  }
  throw new AppError('VALIDATION_FAILED', { detail: `Step ${step} has invalid fields.`, errors });
}

/** Rule 6: every id must be the audited farm's own. Another farm's id reads as "not one of this farm's". */
async function assertOwnData(tx: Executor, audit: AuditRow, step: StoredStep, data: AnyStepData): Promise<void> {
  const farmIds = await repo.auditedFarmIds(tx, audit);
  const check = async (field: string, belongs: Promise<boolean>): Promise<void> => {
    if (!(await belongs)) throw fieldError(`body.data.${field}`, 'must be one of the audited farm\'s own records.');
  };

  switch (step) {
    case 3: {
      const { cropIds, plotId, waterSource } = data as InspectionStepData[3];
      if (cropIds.length > 0) await check('cropIds', repo.cropsBelong(tx, cropIds, farmIds));
      if (plotId !== null) await check('plotId', repo.plotBelongs(tx, plotId, farmIds));
      if (waterSource !== null) await check('waterSource', repo.waterSourceBelongs(tx, waterSource, farmIds));
      return;
    }
    case 4:
      for (const [i, row] of (data as InspectionStepData[4]).certifications.entries()) {
        await check(
          `certifications.${i}.certificationId`,
          repo.certificationBelongs(tx, row.certificationId, audit.farmerId, farmIds),
        );
      }
      return;
    case 5: {
      const { soilTestId, plotId } = data as InspectionStepData[5];
      if (soilTestId !== null) await check('soilTestId', repo.soilTestBelongs(tx, soilTestId, farmIds));
      if (plotId !== null) await check('plotId', repo.plotBelongs(tx, plotId, farmIds));
      return;
    }
    case 6:
      for (const [i, row] of (data as InspectionStepData[6]).sources.entries()) {
        if (row.waterSource !== null) {
          await check(`sources.${i}.waterSource`, repo.waterSourceBelongs(tx, row.waterSource, farmIds));
        }
      }
      return;
    case 7:
      for (const name of practiceSections) {
        const { evidence } = (data as InspectionStepData[7])[name];
        if (evidence !== null) {
          await check(`${name}.evidence`, repo.documentBelongs(tx, evidence, audit.farmerId, farmIds));
        }
      }
      return;
    case 8:
      for (const [i, row] of (data as InspectionStepData[8]).evidence.entries()) {
        if (row.document !== null) {
          await check(`evidence.${i}.document`, repo.documentBelongs(tx, row.document, audit.farmerId, farmIds));
        }
      }
      return;
    case 10: {
      const { upcomingAuditId } = data as InspectionStepData[10];
      if (upcomingAuditId !== null) await check('upcomingAuditId', repo.upcomingAuditBelongs(tx, upcomingAuditId, audit.id));
      return;
    }
    default:
      return;
  }
}

/** Names only: step 1 holds a phone number and an address, which must not reach the audit log. */
function changedFieldNames(before: AnyStepData | undefined, after: AnyStepData): string[] {
  return Object.entries(after)
    .filter(([key, value]) => {
      const previous = before === undefined ? null : (before as Record<string, unknown>)[key];
      return !isDeepStrictEqual(previous ?? null, value);
    })
    .map(([key]) => key);
}

export const auditInspectionService = {
  async get(scope: ResolvedScope, id: string, access: InspectionReadAccess): Promise<AuditInspection> {
    const audit = await auditsRepo.findAudit(pool, id, adminAccess(scope));
    if (audit === null) throw notFound(id);
    const farmIds = await repo.auditedFarmIds(pool, audit);
    const { steps, unfinishedSteps } = await allSteps(pool, id);
    return {
      auditId: id,
      status: audit.status,
      steps,
      unfinishedSteps,
      provisionalTier: await provisionalTier(pool, id, steps[RATING_STEP - 1]!),
      context: {
        zoneName: audit.zoneName,
        ...(await repo.farmTotals(pool, audit.farmerId)),
        contact: access.contact ? await repo.contact(pool, audit.farmerId) : null,
        farms: await repo.farms(pool, farmIds),
        plots: await repo.plots(pool, farmIds),
        crops: await repo.crops(pool, farmIds),
        certifications: access.certifications ? await repo.certifications(pool, audit.farmerId, farmIds) : null,
        soilTests: access.soilTests ? await repo.soilTests(pool, farmIds) : null,
        documents: access.documents ? await repo.documents(pool, audit.farmerId) : null,
        upcomingAudits: await repo.upcomingAudits(pool, id),
      },
    };
  },

  async saveStep(scope: ResolvedScope, id: string, stepNumber: number, body: InspectionStepBody): Promise<InspectionStepSaved> {
    const step = stepNumber as StoredStep; // 1-11, checked by inspectionStepParams
    return withTransaction(async (tx) => {
      // The row lock serialises two saves of the same audit, and a save against completing it.
      const audit = await auditsRepo.findAudit(tx, id, adminAccess(scope), { forUpdate: true });
      if (audit === null) throw notFound(id);
      assertPredicate(scope, { zoneId: audit.farmerZoneId ?? undefined });
      if (audit.status !== 'IN_PROGRESS') throw invalidState(audit.status, 'save an inspection step of');
      if (body.reportStorageKey !== undefined && step !== EXTERNAL_AUDIT_STEP) {
        throw fieldError('body.reportStorageKey', `Only step ${EXTERNAL_AUDIT_STEP} can attach a report.`);
      }

      const data = parseStepData(step, body.data);
      const current = (await repo.findSteps(tx, id)).find((row) => row.step === step);
      const currentVersion = current?.version ?? 0;
      if (body.expectedVersion !== currentVersion) {
        // The person's own last save, resent because its answer was lost, is not a conflict.
        const resent =
          current !== undefined &&
          currentVersion === body.expectedVersion + 1 &&
          current.savedBy === scope.userId &&
          isDeepStrictEqual(current.data, data);
        if (!resent) {
          throw new AppError('CONFLICT', {
            detail: `Step ${step} was saved by someone else since you opened it.`,
            meta: { step, currentVersion, savedByName: current?.savedByName ?? null },
          });
        }
        return { auditId: id, status: audit.status, step: toStep(step, current), unfinishedSteps: (await allSteps(tx, id)).unfinishedSteps };
      }

      await assertOwnData(tx, audit, step, data);
      const reportUploadId =
        body.reportStorageKey === undefined ? undefined : await resolveReportUpload(auditsRepo, tx, scope, body.reportStorageKey);
      await repo.saveStep(tx, id, step, data, scope.userId);
      if (reportUploadId !== undefined) await auditsRepo.updateSummaryAndReport(tx, id, { reportUploadId });

      const { steps, unfinishedSteps } = await allSteps(tx, id);
      const saved = steps[step - 1]!;
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'audit.inspection.save',
        entityType: 'audit',
        entityId: id,
        before: { step, version: currentVersion },
        after: { step, version: saved.version, missingFields: saved.missingFields, reportAttached: reportUploadId !== undefined },
        changedFields: changedFieldNames(current?.data, data),
      });
      return { auditId: id, status: audit.status, step: saved, unfinishedSteps };
    });
  },
};
