/**
 * Stage A, crop lifecycle with history: every demo planting reaches its planned status (GROWING or
 * HARVESTED) carrying the diary entries, growth milestones and input applications a farmer would
 * have recorded along the way (fixtures in stageA.history.data.ts). All of it goes through the
 * farmer's own services, acting as the farmer:
 *
 *   status      cropsService.updateFarmCrop          (farmer.crops.edit_own)
 *   diary       farmDiaryService.createEntry          (farmer.diary.create_own; BR-42 checks)
 *   milestones  cropMilestonesService.initialize/update (farmer.crop_milestone.manage_own; BR-57)
 *   inputs      cropInputsService.createCropInput     (farmer.crop_input.manage_own; BR-56)
 *
 * WHY the HARVESTED path goes through GROWING. BR-42b: a diary entry needs a GROWING crop on the
 * plot. A harvested planting's diary is therefore written while it is GROWING, and only then is it
 * moved to HARVESTED. BR-46 allows one GROWING crop per plot, so when the plot already has a
 * GROWING crop (a database seeded before this history existed: e.g. beans HARVESTED beside carrot
 * GROWING on one terrace), that crop is moved to PLANNED for the few writes and put back to
 * GROWING straight after, always (`runThenRestore`, which never lets a failed restore hide the
 * error that stopped the seed). The crops service allows every one of these status moves
 * (it has no transition table); only the status changes, never a date or a yield. Nothing here
 * writes SQL to a table: the only SQL is the reads that decide what is still missing.
 *
 * WHY milestones come last (BR-254). Completing a crop's first milestone starts a PLANNED crop and
 * completing its last finishes a GROWING one. The milestones are written only after the crop has
 * its final status (and after any displaced crop is back to GROWING), so for the seed every one of
 * those moves starts from a status the crop no longer has and is a no-op: the seed, not the
 * milestones, decides each demo crop's status, dates and yield. Keep that order.
 *
 * Re-running is safe. Each record has a natural key inside its crop: a diary entry its
 * sub-activity, an input its name, a milestone its stage. A key already present (live) is skipped,
 * and a milestone the farmer already completed or skipped is never touched. Dates come from the
 * crop's own stored dates, so a database seeded on an earlier day keeps consistent history.
 * One day-dependent effect, by design: a GROWING crop's milestones are completed up to TODAY, so a
 * re-run on a later day may complete a further stage that has since fallen due.
 */
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { cropInputsService } from '../../modules/crop-inputs/crop-inputs.service.js';
import { cropMilestonesService } from '../../modules/crop-milestones/crop-milestones.service.js';
import { cropsService } from '../../modules/crops/crops.service.js';
import { farmDiaryService } from '../../modules/farm-diary/farm-diary.service.js';
import { addDays, scopeFor, type DemoSeedContext } from './context.js';
import type { DemoCrop } from './stageA.data.js';
import {
  APPROVED_ORGANIC_INPUTS,
  STAGE_A_CROP_HISTORY,
  cropHistoryKey,
  type DemoCropHistory,
  type HistoryDay,
} from './stageA.history.data.js';

interface StoredCrop {
  id: string;
  crop_id: string;
  status: string;
  planted_on: string | null;
  expected_harvest_on: string | null;
  actual_harvest_on: string | null;
  actual_yield_kg: string | null;
}

/** The fixture for one planting; a crop without one, or with a repeated natural key, stops the seed. */
export function cropHistoryFor(farmerKey: string, plotName: string, cropSlug: string): DemoCropHistory {
  const key = cropHistoryKey(farmerKey, plotName, cropSlug);
  const history = STAGE_A_CROP_HISTORY[key];
  if (history === undefined) throw new Error(`demo seed: no crop history fixture for ${key}`);
  const subActivities = history.diary.map((e) => e.subActivityKey);
  const inputs = history.inputs.map((i) => i.input);
  if (new Set(subActivities).size !== subActivities.length || new Set(inputs).size !== inputs.length) {
    throw new Error(`demo seed: crop history ${key} repeats a sub-activity or an input (each is a re-run key)`);
  }
  return history;
}

async function loadCrop(db: Executor, farmCropId: string): Promise<StoredCrop> {
  const res = await db.query<StoredCrop>(
    `SELECT id, crop_id, status, planted_on::text, expected_harvest_on::text, actual_harvest_on::text,
            actual_yield_kg::text
       FROM farm_crops WHERE id = $1 AND deleted_at IS NULL`,
    [farmCropId],
  );
  const row = res.rows[0];
  if (row === undefined) throw new Error(`demo seed: farm crop ${farmCropId} is missing`);
  if (row.planted_on === null) throw new Error(`demo seed: farm crop ${farmCropId} has no planted_on`);
  return row;
}

/** Calendar days from `from` to `to` (both YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function clampDate(date: string, min: string, max: string): string {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}

/** A fixture offset as a date inside the crop's GROWING window plantedOn..windowEnd. */
function resolveDay(on: HistoryDay, plantedOn: string, windowEnd: string): string {
  const raw = 'afterPlanting' in on ? addDays(plantedOn, on.afterPlanting) : addDays(windowEnd, -on.beforeEnd);
  return clampDate(raw, plantedOn, windowEnd);
}

async function liveKeys(db: Executor, sql: string, farmCropId: string): Promise<Set<string>> {
  const res = await db.query<{ key: string }>(sql, [farmCropId]);
  return new Set(res.rows.map((r) => r.key));
}

async function missingDiary(db: Executor, farmCropId: string, history: DemoCropHistory) {
  const present = await liveKeys(
    db,
    `SELECT sub_activity_key AS key FROM diary_entries WHERE farm_crop_id = $1 AND deleted_at IS NULL`,
    farmCropId,
  );
  return history.diary.filter((entry) => !present.has(entry.subActivityKey));
}

/** BR-42: written only while the crop is GROWING; the diary service rejects anything else. */
async function writeDiary(
  farmer: Actor,
  plotId: string,
  farmCropId: string,
  entries: DemoCropHistory['diary'],
  plantedOn: string,
  windowEnd: string,
): Promise<void> {
  const scope = scopeFor(farmer, 'farmer.diary.create_own');
  const dated = entries
    .map((entry) => ({ entry, activityOn: resolveDay(entry.on, plantedOn, windowEnd) }))
    .sort((a, b) => a.activityOn.localeCompare(b.activityOn));
  for (const { entry, activityOn } of dated) {
    await farmDiaryService.createEntry(scope, {
      plotId,
      farmCropId,
      categoryKey: entry.categoryKey,
      subActivityKey: entry.subActivityKey,
      minutes: entry.minutes,
      notes: entry.notes,
      activityOn,
      activityFields: entry.irrigationMethod === undefined ? {} : { irrigationMethod: entry.irrigationMethod },
      workers: entry.workers ?? [],
    });
  }
}

/** The other GROWING planting on the plot, if any (BR-46: at most one). */
async function otherGrowingCrop(db: Executor, plotId: string, farmCropId: string): Promise<string | null> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM farm_crops WHERE plot_id = $1 AND id <> $2 AND status = 'GROWING' AND deleted_at IS NULL`,
    [plotId, farmCropId],
  );
  return res.rows[0]?.id ?? null;
}

/**
 * BR-57: milestones from the crop's templates, completed in sequence. Each stage's date is the
 * template's share of the crop's own season (expected_days_after_planting / the last stage's), so a
 * 65-day bean crop and a 340-day banana both finish their last stage on their harvest day:
 *   targetDate   planted_on + share x (expected_harvest_on - planted_on)  (the plan)
 *   completedOn  HARVESTED: planted_on + share x (actual_harvest_on - planted_on), the last stage
 *                on the harvest day; GROWING: the target date, for every stage but the last whose
 *                target date has passed (the harvest stage stays PENDING until the harvest).
 * A few days' drift (0-2) keeps completions from all landing exactly on target, never past the
 * window end and never before the previous stage.
 */
async function ensureMilestones(farmer: Actor, crop: StoredCrop, today: string): Promise<void> {
  const scope = scopeFor(farmer, 'farmer.crop_milestone.manage_own');
  await cropMilestonesService.initializeMilestones(scope, crop.id);
  const { items } = await cropMilestonesService.listMilestones(scope, crop.id);
  if (items.length === 0) return;
  const templates = await cropMilestonesService.listTemplates(scope, { cropMasterId: crop.crop_id });
  const daysByTemplate = new Map(templates.map((t) => [t.id, t.expectedDaysAfterPlanting]));

  const plantedOn = crop.planted_on!;
  const harvested = crop.status === 'HARVESTED';
  const windowEnd = harvested && crop.actual_harvest_on !== null ? crop.actual_harvest_on : today;
  const planEnd = crop.expected_harvest_on ?? windowEnd;
  const lastDays = daysByTemplate.get(items[items.length - 1]!.templateId ?? '') ?? null;
  const share = (index: number): number => {
    const days = daysByTemplate.get(items[index]!.templateId ?? '') ?? null;
    if (days !== null && lastDays !== null && lastDays > 0) return Math.min(days / lastDays, 1);
    return (index + 1) / items.length;
  };
  const dateAt = (index: number, end: string) =>
    addDays(plantedOn, Math.round(share(index) * Math.max(daysBetween(plantedOn, end), 0)));

  let previous = plantedOn;
  for (const [index, milestone] of items.entries()) {
    const isLast = index === items.length - 1;
    const targetDate = dateAt(index, planEnd);
    let completedOn: string | null = null;
    if (harvested) {
      completedOn = isLast ? windowEnd : clampDate(addDays(dateAt(index, windowEnd), index % 3), previous, windowEnd);
    } else if (!isLast && targetDate <= today) {
      completedOn = clampDate(addDays(targetDate, index % 3), previous, today);
    }

    if (milestone.status === 'PENDING') {
      if (completedOn !== null) {
        await cropMilestonesService.updateMilestone(scope, crop.id, milestone.id, {
          status: 'COMPLETED',
          completedOn,
          targetDate,
        });
      } else if (milestone.targetDate !== targetDate) {
        await cropMilestonesService.updateMilestone(scope, crop.id, milestone.id, { targetDate });
      }
    }
    if (completedOn !== null) previous = completedOn;
  }
}

/** BR-56: organic inputs from the farmer app's approved list, dated inside the crop's window. */
async function ensureInputs(
  ctx: DemoSeedContext,
  farmer: Actor,
  crop: StoredCrop,
  history: DemoCropHistory,
  today: string,
): Promise<void> {
  const present = await liveKeys(
    ctx.db,
    `SELECT input_name AS key FROM crop_inputs WHERE farm_crop_id = $1 AND deleted_at IS NULL`,
    crop.id,
  );
  const windowEnd = crop.status === 'HARVESTED' && crop.actual_harvest_on !== null ? crop.actual_harvest_on : today;
  const scope = scopeFor(farmer, 'farmer.crop_input.manage_own');
  for (const application of history.inputs) {
    const input = APPROVED_ORGANIC_INPUTS[application.input];
    if (present.has(input.inputName)) continue;
    // No Idempotency-Key: the crop + input name is the re-run key, and a key would make a re-run
    // replay a row the farmer has since deleted instead of recording it again.
    await cropInputsService.createCropInput(scope, crop.id, {
      inputType: input.inputType,
      inputName: input.inputName,
      appliedOn: resolveDay(application.on, crop.planted_on!, windowEnd),
      quantity: application.quantity,
      unit: application.unit,
      applicationMethod: application.applicationMethod,
      notes: application.notes,
    });
  }
}

/**
 * Runs `work`, then always `restore`. A restore that fails after `work` already failed is only
 * logged, so the error that stopped the seed is the one reported: when a write fails before the
 * planting reaches HARVESTED, putting the displaced crop back to GROWING hits BR-46 (two GROWING
 * crops on one plot) and its 409 would otherwise replace the real cause. A restore failure after a
 * successful `work` is thrown as usual.
 */
export async function runThenRestore<T>(
  work: () => Promise<T>,
  restore: () => Promise<void>,
  log: (message: string) => void,
): Promise<T> {
  let result: T;
  try {
    result = await work();
  } catch (error) {
    try {
      await restore();
    } catch (restoreError) {
      log(
        `demo seed: could not restore the displaced GROWING crop after an earlier failure: ` +
          `${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
      );
    }
    throw error;
  }
  await restore();
  return result;
}

/**
 * Brings one demo planting (already created, in any status) to its planned status with its full
 * history. See the file header for the GROWING-first ordering of a HARVESTED crop.
 */
export async function ensureCropLifecycle(
  ctx: DemoSeedContext,
  farmer: Actor,
  plotId: string,
  farmCropId: string,
  spec: DemoCrop,
  history: DemoCropHistory,
  today: string,
): Promise<void> {
  const edit = scopeFor(farmer, 'farmer.crops.edit_own');
  let crop = await loadCrop(ctx.db, farmCropId);
  const missing = await missingDiary(ctx.db, farmCropId, history);

  if (spec.status === 'GROWING') {
    if (crop.status !== 'GROWING') await cropsService.updateFarmCrop(edit, farmCropId, { status: 'GROWING' });
    if (missing.length > 0) await writeDiary(farmer, plotId, farmCropId, missing, crop.planted_on!, today);
  } else {
    const harvestOn = crop.actual_harvest_on ?? addDays(today, -(spec.harvestedDaysAgo ?? 0));
    let displaced: string | null = null;
    await runThenRestore(
      async () => {
        if (missing.length > 0) {
          if (crop.status !== 'GROWING') {
            displaced = await otherGrowingCrop(ctx.db, plotId, farmCropId);
            if (displaced !== null) await cropsService.updateFarmCrop(edit, displaced, { status: 'PLANNED' });
            await cropsService.updateFarmCrop(edit, farmCropId, { status: 'GROWING' });
          }
          await writeDiary(farmer, plotId, farmCropId, missing, crop.planted_on!, harvestOn);
        }
        crop = await loadCrop(ctx.db, farmCropId);
        if (crop.status !== 'HARVESTED') {
          await cropsService.updateFarmCrop(edit, farmCropId, {
            status: 'HARVESTED',
            ...(crop.actual_harvest_on === null ? { actualHarvestOn: harvestOn } : {}),
            ...(crop.actual_yield_kg === null ? { actualYieldKg: spec.actualYieldKg ?? spec.expectedYieldKg } : {}),
          });
        }
      },
      async () => {
        if (displaced !== null) await cropsService.updateFarmCrop(edit, displaced, { status: 'GROWING' });
      },
      ctx.log,
    );
  }

  crop = await loadCrop(ctx.db, farmCropId);
  await ensureMilestones(farmer, crop, today);
  await ensureInputs(ctx, farmer, crop, history, today);
}
