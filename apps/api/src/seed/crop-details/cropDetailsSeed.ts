/**
 * Crop-detail seed: fills the crop-detail fields and the growth-stage milestone template of the 30
 * reference crops from cropDetails.data.ts. `pnpm --filter @tohfa/api seed:crop-details` (cli.ts)
 * and cropDetailsSeed.db.test.ts both call runCropDetailsSeed.
 *
 * FILL ONLY WHAT IS EMPTY. A field that already has a value (NULL, blank text and an empty list
 * count as empty) is never overwritten, so an admin's later edit survives a re-run. The single
 * exception is BOTANICAL_NAME_CORRECTIONS (three owner-approved corrections), which overwrite.
 * Season, shelf life, code, slug, name, category and is_active are never written.
 *
 * STAGES go through the same code the admin crop form's BR-264 path uses: the pattern's stage
 * names + the seeded days -> growthStagesToTemplateRows (derived STAGE_ codes, sequence 1..n,
 * cumulative days) -> cropsRepo.replaceOwnMilestoneTemplate. They are written ONLY for a crop that
 * has no template of its own yet: an existing own template (an admin's, or this seed's from an
 * earlier run) is left exactly as it is, so no template row a farmer milestone points at is ever
 * changed or deleted. farm_crops and farm_crop_milestones are never written.
 *
 * The whole run is one transaction. Every crop it changes gets one audit_log row in that same
 * transaction (actor SYSTEM, `crop_taxonomy.crop_master.seed_details`), the way the admin service
 * audits its own crop writes; a run that changes nothing writes nothing, audit included.
 */
import { writeAuditLog } from '../../audit/auditLog.js';
import { withTransaction, type Executor } from '../../db/pool.js';
import { cropsRepo, type CropMasterAdminBase, type CropGrowthPatternRecord, type UpdateCropMasterPatch } from '../../modules/crops/crops.repo.js';
import { updateCropMasterBody, type SupportedGrade } from '../../modules/crops/crops.schema.js';
import { growthStagesToTemplateRows, templateRowsToGrowthStages, type TransactionRunner } from '../../modules/crops/crops.service.js';
import { BOTANICAL_NAME_CORRECTIONS, CROP_DETAILS, type CropDetailSpec } from './cropDetails.data.js';

export const CROP_DETAILS_AUDIT_ACTION = 'crop_taxonomy.crop_master.seed_details';

/** The crop_master values the plan reads (the admin repo record has them all). */
export type CropDetailsCurrent = Pick<
  CropMasterAdminBase,
  | 'nameTa'
  | 'family'
  | 'classification'
  | 'variety'
  | 'suitableZones'
  | 'suitableSoils'
  | 'durationDays'
  | 'description'
  | 'storageTemp'
  | 'botanicalName'
> & { supportedGrades?: SupportedGrade[] | undefined; growthPatternKey?: string | null | undefined };

/** The patch fields the seed may write. */
export type CropDetailsPatch = Pick<
  UpdateCropMasterPatch,
  | 'nameTa'
  | 'family'
  | 'classification'
  | 'variety'
  | 'suitableZones'
  | 'suitableSoils'
  | 'durationDays'
  | 'storageTemp'
  | 'description'
  | 'supportedGrades'
  | 'growthPatternKey'
  | 'botanicalName'
>;

/** `duration_days` is TEXT; "<n> days" is the shape the admin form writes and reads back. */
export function durationDaysText(days: number): string {
  return `${days} days`;
}

const isBlank = (value: string | null | undefined): boolean => value === null || value === undefined || value.trim() === '';
const isEmptyList = (value: ReadonlyArray<unknown> | null | undefined): boolean => value === null || value === undefined || value.length === 0;

/**
 * Pure: what the seed would write for `spec` over a crop currently holding `current`. Only empty
 * fields are planned; botanical name only for the three corrections, and only when it differs.
 */
export function planCropDetailsPatch(current: CropDetailsCurrent, spec: CropDetailSpec): CropDetailsPatch {
  const patch: CropDetailsPatch = {};
  if (isBlank(current.nameTa)) patch.nameTa = spec.nameTa;
  if (isBlank(current.family)) patch.family = spec.family;
  if (isBlank(current.classification)) patch.classification = spec.classification;
  if (isBlank(current.variety)) patch.variety = spec.variety;
  if (isEmptyList(current.suitableZones)) patch.suitableZones = [...spec.suitableZones];
  if (isEmptyList(current.suitableSoils)) patch.suitableSoils = [...spec.suitableSoils];
  if (isBlank(current.durationDays)) patch.durationDays = durationDaysText(spec.expectedHarvestDays);
  if (isBlank(current.storageTemp)) patch.storageTemp = spec.storageTemp;
  if (isBlank(current.description)) patch.description = spec.description;
  if (isEmptyList(current.supportedGrades)) patch.supportedGrades = [...spec.supportedGrades];
  if (isBlank(current.growthPatternKey)) patch.growthPatternKey = spec.growthPatternKey;
  const corrected = BOTANICAL_NAME_CORRECTIONS[spec.slug];
  if (corrected !== undefined && current.botanicalName !== corrected) patch.botanicalName = corrected;
  return patch;
}

export interface CropDetailsSeedReport {
  /** Crops the run wrote anything to (a second run: []). */
  changedSlugs: string[];
  /** Per changed crop, the fields written (growthStages when its template was written). */
  filled: Record<string, string[]>;
  /** Crops whose botanical_name this run corrected. */
  botanicalCorrected: string[];
  /** Crops whose stage template this run wrote. */
  stagesWritten: string[];
  /** Crops whose stages were left alone, and why. */
  stagesSkipped: Array<{ slug: string; reason: string }>;
  /** Data slugs with no live crop_master row (nothing is created for them). */
  missingSlugs: string[];
}

export interface RunCropDetailsSeedOptions {
  /** The transaction runner; default withTransaction (tests pass a savepoint runner). */
  runTx?: TransactionRunner;
  log?: (message: string) => void;
  data?: readonly CropDetailSpec[];
}

/** The pattern's stages named, with this crop's days (the BR-264 "named" growthStages shape). */
function stagesFor(spec: CropDetailSpec, pattern: CropGrowthPatternRecord | undefined) {
  if (pattern === undefined) {
    throw new Error(`crop-detail seed: ${spec.slug}: growth pattern "${spec.growthPatternKey}" is not an active pattern`);
  }
  if (pattern.stages.length !== spec.stageDays.length) {
    throw new Error(
      `crop-detail seed: ${spec.slug}: ${spec.stageDays.length} stage days for pattern "${pattern.key}" ` +
        `which has ${pattern.stages.length} stages`,
    );
  }
  return pattern.stages.map((stage, i) => ({
    name: stage.name,
    ...(stage.nameTa === null ? {} : { nameTa: stage.nameTa }),
    days: spec.stageDays[i]!,
  }));
}

async function seedOne(
  tx: Executor,
  spec: CropDetailSpec,
  patterns: ReadonlyMap<string, CropGrowthPatternRecord>,
  report: CropDetailsSeedReport,
): Promise<void> {
  // Row lock: a concurrent admin edit of this crop waits for (or is waited on by) this run, so
  // the "is it empty?" decision below cannot be overtaken between the read and the write.
  const locked = await tx.query<{ id: string }>(
    `SELECT id FROM crop_master WHERE slug = $1 AND deleted_at IS NULL FOR UPDATE`,
    [spec.slug],
  );
  const id = locked.rows[0]?.id;
  if (id === undefined) {
    report.missingSlugs.push(spec.slug);
    return;
  }
  const before = await cropsRepo.findCropMasterAdmin(tx, id);
  if (before === null) {
    report.missingSlugs.push(spec.slug);
    return;
  }
  const ownBefore = await cropsRepo.listOwnMilestoneTemplates(tx, [id]);
  const plan = planCropDetailsPatch(before, spec);

  let growthStages: ReturnType<typeof stagesFor> | undefined;
  const effectivePattern = before.growthPatternKey ?? spec.growthPatternKey;
  if (ownBefore.length > 0) {
    report.stagesSkipped.push({ slug: spec.slug, reason: `crop already has its own milestone template (${ownBefore.length} rows)` });
  } else if (effectivePattern !== spec.growthPatternKey) {
    // An admin picked another pattern but saved no stages: the seeded days belong to a different
    // stage list, so writing them would mislabel every stage.
    report.stagesSkipped.push({
      slug: spec.slug,
      reason: `crop's growth pattern is "${effectivePattern}", the data is for "${spec.growthPatternKey}"`,
    });
  } else {
    growthStages = stagesFor(spec, patterns.get(spec.growthPatternKey));
  }

  const candidate = { ...plan, ...(growthStages === undefined ? {} : { growthStages }) };
  if (Object.keys(candidate).length === 0) return; // nothing empty left: the re-run case

  // The exact checks the admin PATCH applies (lengths, grade enum, stage names/days), so the seed
  // can never store what the crop form could not.
  const parsed = updateCropMasterBody.parse(candidate);
  const { growthStages: parsedStages, imageUploadId: _imageUploadId, ...columns } = parsed;
  const patch: UpdateCropMasterPatch = columns;
  const changedColumns = Object.keys(patch).filter((k) => patch[k as keyof UpdateCropMasterPatch] !== undefined);
  const writesStages = parsedStages !== undefined && parsedStages !== null && parsedStages.length > 0;
  if (changedColumns.length === 0 && !writesStages) return;

  if (changedColumns.length > 0) await cropsRepo.updateCropMaster(tx, id, patch);
  if (writesStages) {
    // ownBefore is empty here, so this only inserts: no existing template row is updated or deleted.
    await cropsRepo.replaceOwnMilestoneTemplate(tx, id, growthStagesToTemplateRows(parsedStages));
    if (changedColumns.length === 0) await cropsRepo.touchCropMaster(tx, id);
  }

  const after = await cropsRepo.findCropMasterAdmin(tx, id);
  const ownAfter = await cropsRepo.listOwnMilestoneTemplates(tx, [id]);
  const fields = [...changedColumns, ...(writesStages ? ['growthStages'] : [])];
  const pick = (record: CropMasterAdminBase | null, stages: typeof ownBefore) => {
    const out: Record<string, unknown> = {};
    for (const key of changedColumns) out[key] = record === null ? null : (record as Record<string, unknown>)[key];
    out['growthStages'] = templateRowsToGrowthStages(stages);
    return out;
  };
  await writeAuditLog(tx, {
    actorId: null,
    actorType: 'SYSTEM',
    actionCode: CROP_DETAILS_AUDIT_ACTION,
    entityType: 'crop_master',
    entityId: id,
    before: pick(before, ownBefore),
    after: pick(after, ownAfter),
    changedFields: fields,
  });

  report.changedSlugs.push(spec.slug);
  report.filled[spec.slug] = fields;
  if (changedColumns.includes('botanicalName')) report.botanicalCorrected.push(spec.slug);
  if (writesStages) report.stagesWritten.push(spec.slug);
}

export async function runCropDetailsSeed(options: RunCropDetailsSeedOptions = {}): Promise<CropDetailsSeedReport> {
  // eslint-disable-next-line no-console
  const log = options.log ?? ((message: string) => console.log(message));
  const data = options.data ?? CROP_DETAILS;
  const runTx: TransactionRunner = options.runTx ?? withTransaction;

  const report: CropDetailsSeedReport = {
    changedSlugs: [],
    filled: {},
    botanicalCorrected: [],
    stagesWritten: [],
    stagesSkipped: [],
    missingSlugs: [],
  };
  await runTx(async (tx) => {
    const patterns = new Map((await cropsRepo.listGrowthPatterns(tx)).map((p) => [p.key, p]));
    for (const spec of data) await seedOne(tx, spec, patterns, report);
  });

  for (const slug of report.changedSlugs) log(`  ${slug}: ${report.filled[slug]!.join(', ')}`);
  for (const skipped of report.stagesSkipped) log(`  ${skipped.slug}: stages skipped (${skipped.reason})`);
  if (report.missingSlugs.length > 0) log(`  no crop_master row for: ${report.missingSlugs.join(', ')}`);
  log(`crop-detail seed: ${report.changedSlugs.length} crop(s) changed, ${report.stagesWritten.length} template(s) written`);
  return report;
}
