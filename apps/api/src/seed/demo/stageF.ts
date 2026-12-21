/**
 * Stage F: DEMO Input Management and Pest Management content (fixtures in stageF.data.ts), driven
 * through the same services production uses, as the role that would act. Everything it writes is
 * demo content the owner replaces with the client's real catalogue (see stageF.data.ts header).
 *
 *   SUPER_ADMIN  inputsService.create (inputs.catalog.manage, BR-304): 13 APPROVED inputs with type,
 *                unit, PHI and N/P/K %.
 *                cropReferenceValuesService.set (admin.crop_taxonomy.manage, BR-307): ideal soil pH
 *                and N/P/K kg per hectare for the demo reference crops that exist.
 *                pestAdminCatalogService.updatePest (pest.library.manage, BR-308): ONLY for a pest
 *                whose crop names have no link at all (seed 006 loaded after migration 0259's
 *                backfill), re-sending its own `crops` names so the service links them. Nothing
 *                else about the pest changes.
 *                pestAdminCatalogService.createGuide (BR-309) and createWeatherNote (BR-310).
 *   FARMER       inputsService.suggest (inputs.catalog.suggest, BR-305): two PENDING requests.
 *                cropInputsService.createCropInput (farmer.crop_input.manage_own, BR-56) on the
 *                demo farmers' GROWING crops, copying the approved input's name and N/P/K %.
 *                pestService.createDetection / createTreatmentLog / createReminder /
 *                updateDetection / updateReminder (farmer.pest.manage_own).
 *   TOHFA_ADMIN  pestService.adminReviewIncident (farmer.pest.review): triage of one report.
 *
 * Every write's audit_log row is written by the service in its own transaction; the stage writes
 * no SQL of its own (the only SQL is the reads that decide what is still missing).
 *
 * Adapts and never overwrites: an input whose code or name already exists, a crop that already has
 * reference values, a guide with the same pest and title (retired ones included) and a weather note
 * with the same region and text that is still valid (retired ones included) are left alone. Farmer
 * activity attaches only to stage-A plantings that exist and are GROWING; a missing demo farmer,
 * crop, pest or input is skipped with a log line, never invented.
 *
 * Re-running is safe: a second run writes nothing. Re-run keys: input code/name; reference row per
 * crop; guide pest + title; weather region + text; crop input crop + notes; detection plot + crop +
 * pest name; treatment log plot + detection + treatment; reminder plot + title. One day-dependent
 * effect, by design: once the demo weather notes have expired, a later re-run writes fresh ones for
 * that week (the expired ones stay as history).
 */
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { createCropInputBody } from '../../modules/crop-inputs/crop-inputs.schema.js';
import { cropInputsService } from '../../modules/crop-inputs/crop-inputs.service.js';
import { cropReferenceValuesPutBody } from '../../modules/crops/crop-reference-values.schema.js';
import { cropReferenceValuesService } from '../../modules/crops/crop-reference-values.service.js';
import { createInputBody, createInputSuggestionBody } from '../../modules/inputs/inputs.schema.js';
import { inputsService } from '../../modules/inputs/inputs.service.js';
import {
  createTreatmentGuideBody,
  createWeatherRiskNoteBody,
  updateAdminPestBody,
} from '../../modules/pest/pest.admin-catalog.schema.js';
import { pestAdminCatalogService } from '../../modules/pest/pest.admin-catalog.service.js';
import {
  createPestDetectionBody,
  createPestTreatmentLogBody,
  createPestTreatmentReminderBody,
  updateAdminPestIncidentBody,
  updatePestDetectionBody,
  updatePestTreatmentReminderBody,
} from '../../modules/pest/pest.schema.js';
import { pestService } from '../../modules/pest/pest.service.js';
import { ensureStaff } from './accounts.js';
import { addDays, loadActor, scopeFor, todayKolkata, type DemoSeedContext, type DemoStage } from './context.js';
import { demoId } from './ids.js';
import { DEMO_VERIFIER } from './stageA.data.js';
import { STAGE_B_STAFF } from './stageB.data.js';
import {
  DEMO_INPUT_NOTE_PREFIX,
  DEMO_REFERENCE_NOTE,
  STAGE_F_CROP_INPUTS,
  STAGE_F_CROP_REFERENCES,
  STAGE_F_DETECTIONS,
  STAGE_F_GUIDES,
  STAGE_F_INPUTS,
  STAGE_F_REMINDERS,
  STAGE_F_SUGGESTIONS,
  STAGE_F_TREATMENT_LOGS,
  STAGE_F_WEATHER_NOTES,
  WEATHER_NOTE_VALID_DAYS_AHEAD,
  WEATHER_NOTE_VALID_FROM_DAYS_AGO,
  type DemoApprovedInput,
  type DemoCropRef,
} from './stageF.data.js';

const STAGE = 'F';

/** The crops whose pest links stage F checks and reports (the demo reference crops). */
const DEMO_PEST_CROPS = ['carrot', 'cabbage', 'potato', 'beetroot', 'beans'];

interface StageFActors {
  superAdmin: Actor;
  tohfaAdmin: Actor;
}

async function stageFActors(db: Executor): Promise<StageFActors> {
  return {
    superAdmin: await ensureStaff(db, STAGE_B_STAFF.find((s) => s.key === 'superadmin')!),
    tohfaAdmin: await ensureStaff(db, { ...DEMO_VERIFIER, warehouseCode: null }),
  };
}

async function cropIdBySlug(db: Executor, slug: string): Promise<{ id: string; name: string } | null> {
  const res = await db.query<{ id: string; name: string }>(
    `SELECT id, name FROM crop_master WHERE slug = $1 AND deleted_at IS NULL`,
    [slug],
  );
  return res.rows[0] ?? null;
}

async function pestIdByName(db: Executor, name: string): Promise<string | null> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM pest_library WHERE lower(btrim(name)) = lower(btrim($1)) ORDER BY is_active DESC LIMIT 1`,
    [name],
  );
  return res.rows[0]?.id ?? null;
}

export interface LiveApprovedInput {
  id: string;
  name: string;
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
}

/** The live APPROVED input for a demo code (or, when an admin re-coded it, the same name). */
export async function liveApprovedInput(db: Executor, spec: DemoApprovedInput): Promise<LiveApprovedInput | null> {
  const res = await db.query<{ id: string; name: string; n: string | null; p: string | null; k: string | null }>(
    `SELECT id, name, nitrogen_pct::text AS n, phosphorus_pct::text AS p, potassium_pct::text AS k
       FROM approved_inputs
      WHERE deleted_at IS NULL AND status = 'APPROVED'
        AND (upper(code) = upper($1) OR lower(btrim(name)) = lower(btrim($2)))
      ORDER BY (upper(code) = upper($1)) DESC
      LIMIT 1`,
    [spec.code, spec.name],
  );
  const row = res.rows[0];
  if (row === undefined) return null;
  const num = (v: string | null) => (v === null ? null : Number(v));
  return { id: row.id, name: row.name, nitrogenPct: num(row.n), phosphorusPct: num(row.p), potassiumPct: num(row.k) };
}

function inputSpec(code: string): DemoApprovedInput {
  const spec = STAGE_F_INPUTS.find((i) => i.code === code);
  if (spec === undefined) throw new Error(`demo seed: stage F fixture names unknown input code ${code}`);
  return spec;
}

// ------------------------------------------------------------------ catalogue (admin)

async function ensureApprovedInputs(ctx: DemoSeedContext, superAdmin: Actor): Promise<void> {
  const scope = scopeFor(superAdmin, 'inputs.catalog.manage');
  let created = 0;
  for (const spec of STAGE_F_INPUTS) {
    // A soft-deleted demo code counts as present: an admin removed it, the seed does not bring it back.
    const existing = await ctx.db.query(
      `SELECT 1 FROM approved_inputs
        WHERE upper(code) = upper($1) OR (deleted_at IS NULL AND lower(btrim(name)) = lower(btrim($2)))
        LIMIT 1`,
      [spec.code, spec.name],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    await inputsService.create(
      scope,
      createInputBody.parse({
        code: spec.code,
        name: spec.name,
        category: spec.category,
        ...(spec.subcategory !== undefined ? { subcategory: spec.subcategory } : {}),
        farmingType: 'Organic',
        manufacturer: spec.manufacturer,
        composition: spec.composition,
        applicableCrops: spec.applicableCrops,
        dosage: spec.dosage,
        applicationMethod: spec.applicationMethod,
        inputType: spec.inputType,
        defaultUnit: spec.defaultUnit,
        phiDays: spec.phiDays,
        ...(spec.npk !== null
          ? { nitrogenPct: spec.npk.n, phosphorusPct: spec.npk.p, potassiumPct: spec.npk.k }
          : {}),
        status: 'APPROVED',
        referenceNote: `${DEMO_INPUT_NOTE_PREFIX} ${spec.npkNote}`,
      }),
    );
    created += 1;
  }
  ctx.log(`  approved inputs: ${created} created (${STAGE_F_INPUTS.length - created} already present)`);
}

async function ensureCropReferences(ctx: DemoSeedContext, superAdmin: Actor): Promise<void> {
  const scope = scopeFor(superAdmin, 'admin.crop_taxonomy.manage');
  let set = 0;
  for (const spec of STAGE_F_CROP_REFERENCES) {
    const crop = await cropIdBySlug(ctx.db, spec.cropSlug);
    if (crop === null) {
      ctx.log(`  reference values: no crop "${spec.cropSlug}" in crop_master, skipped`);
      continue;
    }
    const existing = await ctx.db.query(
      `SELECT 1 FROM crop_reference_values
        WHERE crop_id = $1
          AND (soil_ph_min IS NOT NULL OR soil_ph_max IS NOT NULL OR n_kg_per_ha IS NOT NULL
               OR p_kg_per_ha IS NOT NULL OR k_kg_per_ha IS NOT NULL OR note IS NOT NULL)`,
      [crop.id],
    );
    if ((existing.rowCount ?? 0) > 0) continue; // an admin's values (or ours) stay as they are
    await cropReferenceValuesService.set(
      scope,
      crop.id,
      cropReferenceValuesPutBody.parse({
        soilPhMin: spec.soilPhMin,
        soilPhMax: spec.soilPhMax,
        nKgPerHa: spec.nKgPerHa,
        pKgPerHa: spec.pKgPerHa,
        kKgPerHa: spec.kKgPerHa,
        note: DEMO_REFERENCE_NOTE,
      }),
    );
    set += 1;
  }
  ctx.log(`  crop reference values: ${set} crop(s) set`);
}

/**
 * BR-308: migration 0259 linked crop names that existed when it ran. Pests loaded afterwards (seed
 * 006 on a fresh database) have names but no links. For such a pest only, re-send its own names
 * through the admin service, which links the ones that match a crop master name.
 */
async function ensurePestCropLinks(ctx: DemoSeedContext, superAdmin: Actor): Promise<void> {
  const scope = scopeFor(superAdmin, 'pest.library.manage');
  const unlinked = await ctx.db.query<{ id: string; name: string; crops: string[] }>(
    `SELECT pl.id, pl.name, pl.crops
       FROM pest_library pl
      WHERE coalesce(cardinality(pl.crops), 0) > 0
        AND NOT EXISTS (SELECT 1 FROM pest_library_crops l WHERE l.pest_library_id = pl.id)
        AND EXISTS (SELECT 1 FROM unnest(pl.crops) AS c(name)
                      JOIN crop_master cm ON lower(btrim(cm.name)) = lower(btrim(c.name)) AND cm.deleted_at IS NULL)
      ORDER BY pl.name`,
  );
  for (const pest of unlinked.rows) {
    await pestAdminCatalogService.updatePest(scope, pest.id, updateAdminPestBody.parse({ crops: pest.crops }));
  }
  const report: string[] = [];
  for (const slug of DEMO_PEST_CROPS) {
    const res = await ctx.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pest_library_crops l
         JOIN pest_library pl ON pl.id = l.pest_library_id AND pl.is_active
         JOIN crop_master cm ON cm.id = l.crop_id
        WHERE cm.slug = $1`,
      [slug],
    );
    report.push(`${slug} ${res.rows[0]!.n}`);
  }
  ctx.log(`  pest crop links: ${unlinked.rows.length} pest(s) linked now; linked pests per crop: ${report.join(', ')}`);
}

async function ensureGuides(ctx: DemoSeedContext, superAdmin: Actor): Promise<void> {
  const scope = scopeFor(superAdmin, 'pest.library.manage');
  let created = 0;
  for (const spec of STAGE_F_GUIDES) {
    const pestId = await pestIdByName(ctx.db, spec.pest);
    const crop = await cropIdBySlug(ctx.db, spec.cropSlug);
    if (pestId === null || crop === null) {
      ctx.log(`  treatment guide "${spec.title}": no pest "${spec.pest}" or crop "${spec.cropSlug}", skipped`);
      continue;
    }
    const existing = await ctx.db.query(
      `SELECT 1 FROM treatment_guides WHERE pest_library_id = $1 AND title = $2`,
      [pestId, spec.title],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    const input = spec.inputCode === null ? null : await liveApprovedInput(ctx.db, inputSpec(spec.inputCode));
    await pestAdminCatalogService.createGuide(
      scope,
      createTreatmentGuideBody.parse({
        pestId,
        cropId: crop.id,
        cropName: crop.name,
        title: spec.title,
        method: spec.method,
        summary: spec.summary,
        dosage: spec.dosage,
        applicationSteps: spec.applicationSteps,
        phiDays: spec.phiDays,
        safetyNotes: spec.safetyNotes,
        ...(input !== null ? { inputId: input.id } : {}),
        growingStage: spec.growingStage,
        frequency: spec.frequency,
        restrictions: spec.restrictions,
      }),
    );
    created += 1;
  }
  ctx.log(`  treatment guides: ${created} created`);
}

async function ensureWeatherNotes(ctx: DemoSeedContext, superAdmin: Actor, today: string): Promise<void> {
  const scope = scopeFor(superAdmin, 'pest.library.manage');
  let created = 0;
  for (const spec of STAGE_F_WEATHER_NOTES) {
    const existing = await ctx.db.query(
      `SELECT 1 FROM weather_risk_notes
        WHERE region = $1 AND note = $2 AND (valid_until IS NULL OR valid_until >= $3::date)`,
      [spec.region, spec.note, today],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    await pestAdminCatalogService.createWeatherNote(
      scope,
      createWeatherRiskNoteBody.parse({
        region: spec.region,
        note: spec.note,
        riskLevel: spec.riskLevel,
        validFrom: addDays(today, -WEATHER_NOTE_VALID_FROM_DAYS_AGO),
        validUntil: addDays(today, WEATHER_NOTE_VALID_DAYS_AHEAD),
      }),
    );
    created += 1;
  }
  ctx.log(`  weather risk notes: ${created} created`);
}

// ------------------------------------------------------------------ farmer side

/** The demo farmer's Actor, or null when stage A has not created them on this database. */
async function demoFarmer(db: Executor, farmerKey: string): Promise<Actor | null> {
  const actor = await loadActor(db, demoId(`user:${farmerKey}`));
  return actor.farmerId === null ? null : actor;
}

export interface DemoPlanting {
  farmCropId: string;
  plotId: string;
  farmId: string;
  plantedOn: string;
  cropName: string;
  plotName: string;
}

/** A stage-A planting that exists and is GROWING, or null. */
export async function findDemoPlanting(db: Executor, farmerId: string, ref: DemoCropRef): Promise<DemoPlanting | null> {
  const res = await db.query<{
    farm_crop_id: string;
    plot_id: string;
    farm_id: string;
    planted_on: string;
    crop_name: string;
    plot_name: string;
  }>(
    `SELECT fc.id AS farm_crop_id, p.id AS plot_id, f.id AS farm_id, fc.planted_on::text AS planted_on,
            cm.name AS crop_name, p.name AS plot_name
       FROM farm_crops fc
       JOIN plots p ON p.id = fc.plot_id AND p.deleted_at IS NULL
       JOIN farms f ON f.id = p.farm_id AND f.deleted_at IS NULL
       JOIN crop_master cm ON cm.id = fc.crop_id
      WHERE f.farmer_id = $1 AND p.name = $2 AND cm.slug = $3
        AND fc.status = 'GROWING' AND fc.deleted_at IS NULL AND fc.planted_on IS NOT NULL
      ORDER BY fc.created_at, fc.id
      LIMIT 1`,
    [farmerId, ref.plotName, ref.cropSlug],
  );
  const row = res.rows[0];
  if (row === undefined) return null;
  return {
    farmCropId: row.farm_crop_id,
    plotId: row.plot_id,
    farmId: row.farm_id,
    plantedOn: row.planted_on,
    cropName: row.crop_name,
    plotName: row.plot_name,
  };
}

/** `daysAgo` before today, never before the crop was planted. */
function dateInWindow(today: string, daysAgo: number, plantedOn: string): string {
  const date = addDays(today, -daysAgo);
  return date < plantedOn ? plantedOn : date;
}

interface FarmerResolver {
  farmer(key: string): Promise<Actor | null>;
  planting(ref: DemoCropRef): Promise<{ farmer: Actor; planting: DemoPlanting } | null>;
}

function farmerResolver(ctx: DemoSeedContext): FarmerResolver {
  const farmers = new Map<string, Actor | null>();
  const skipped = new Set<string>();
  const farmer = async (key: string) => {
    if (!farmers.has(key)) farmers.set(key, await demoFarmer(ctx.db, key));
    return farmers.get(key)!;
  };
  return {
    farmer,
    async planting(ref) {
      const actor = await farmer(ref.farmerKey);
      const planting = actor === null ? null : await findDemoPlanting(ctx.db, actor.farmerId!, ref);
      if (actor === null || planting === null) {
        const label = `${ref.farmerKey}/${ref.plotName}/${ref.cropSlug}`;
        if (!skipped.has(label)) ctx.log(`  no GROWING demo planting ${label}: its activity is skipped`);
        skipped.add(label);
        return null;
      }
      return { farmer: actor, planting };
    },
  };
}

async function ensureSuggestions(ctx: DemoSeedContext, farmers: FarmerResolver): Promise<void> {
  let created = 0;
  for (const spec of STAGE_F_SUGGESTIONS) {
    const farmer = await farmers.farmer(spec.farmerKey);
    if (farmer === null) {
      ctx.log(`  input request "${spec.name}": demo farmer ${spec.farmerKey} missing, skipped`);
      continue;
    }
    // BR-305 rule 3: a live input of that name (any status) means the request exists or is moot.
    const existing = await ctx.db.query(
      `SELECT 1 FROM approved_inputs WHERE deleted_at IS NULL AND lower(btrim(name)) = lower(btrim($1))`,
      [spec.name],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    await inputsService.suggest(
      scopeFor(farmer, 'inputs.catalog.suggest'),
      createInputSuggestionBody.parse({
        name: spec.name,
        inputType: spec.inputType,
        manufacturer: spec.manufacturer,
        composition: spec.composition,
        note: spec.note,
      }),
    );
    created += 1;
  }
  ctx.log(`  farmer input requests: ${created} created (PENDING)`);
}

async function ensureCropInputs(ctx: DemoSeedContext, farmers: FarmerResolver, today: string): Promise<void> {
  let created = 0;
  for (const spec of STAGE_F_CROP_INPUTS) {
    const found = await farmers.planting(spec.crop);
    if (found === null) continue;
    const { farmer, planting } = found;
    const existing = await ctx.db.query(
      `SELECT 1 FROM crop_inputs WHERE farm_crop_id = $1 AND notes = $2 AND deleted_at IS NULL`,
      [planting.farmCropId, spec.notes],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    const fixture = inputSpec(spec.inputCode);
    // What the farmer app does when the farmer picks the input: name and N/P/K % from the catalogue.
    const live = await liveApprovedInput(ctx.db, fixture);
    const npk =
      live === null
        ? {}
        : {
            ...(live.nitrogenPct !== null ? { nitrogenPct: live.nitrogenPct } : {}),
            ...(live.phosphorusPct !== null ? { phosphorusPct: live.phosphorusPct } : {}),
            ...(live.potassiumPct !== null ? { potassiumPct: live.potassiumPct } : {}),
          };
    // No Idempotency-Key, as in stage A: crop + notes is the re-run key.
    await cropInputsService.createCropInput(
      scopeFor(farmer, 'farmer.crop_input.manage_own'),
      planting.farmCropId,
      createCropInputBody.parse({
        inputType: spec.inputType,
        inputName: live?.name ?? fixture.name,
        appliedOn: dateInWindow(today, spec.daysAgo, planting.plantedOn),
        quantity: spec.quantity,
        unit: spec.unit,
        ...npk,
        applicationMethod: spec.applicationMethod,
        purpose: spec.purpose,
        ...(spec.targetPest !== undefined ? { targetPest: spec.targetPest } : {}),
        notes: spec.notes,
      }),
    );
    created += 1;
  }
  ctx.log(`  crop input applications: ${created} created`);
}

interface SeededDetection {
  id: string;
  farmer: Actor;
  planting: DemoPlanting;
}

async function ensurePestActivity(
  ctx: DemoSeedContext,
  farmers: FarmerResolver,
  tohfaAdmin: Actor,
  today: string,
): Promise<void> {
  const detections = new Map<string, SeededDetection>();
  const counts = { detections: 0, logs: 0, reminders: 0, resolved: 0, completed: 0, triaged: 0 };

  for (const spec of STAGE_F_DETECTIONS) {
    const found = await farmers.planting(spec.crop);
    if (found === null) continue;
    const { farmer, planting } = found;
    const scope = scopeFor(farmer, 'farmer.pest.manage_own');
    const existing = await ctx.db.query<{ id: string }>(
      `SELECT id FROM pest_detections WHERE plot_id = $1 AND farm_crop_id = $2 AND pest_name = $3
        ORDER BY created_at, id LIMIT 1`,
      [planting.plotId, planting.farmCropId, spec.pestName],
    );
    let id = existing.rows[0]?.id;
    if (id === undefined) {
      const libraryId = spec.libraryPest === null ? null : await pestIdByName(ctx.db, spec.libraryPest);
      const created = await pestService.createDetection(
        scope,
        planting.farmId,
        planting.plotId,
        createPestDetectionBody.parse({
          farmCropId: planting.farmCropId,
          ...(libraryId !== null ? { pestLibraryId: libraryId } : {}),
          pestName: spec.pestName,
          cropLabel: `${planting.cropName} - ${planting.plotName}`,
          severity: spec.severity,
          detectedOn: dateInWindow(today, spec.daysAgo, planting.plantedOn),
          notes: spec.notes,
        }),
      );
      id = created.id;
      counts.detections += 1;
    }
    detections.set(spec.key, { id, farmer, planting });

    // Admin triage (before the farmer's treatment, which follows the advice): once, never redone.
    if (spec.triage !== null) {
      const review = await ctx.db.query<{ reviewed_by: string | null }>(
        `SELECT reviewed_by FROM pest_detections WHERE id = $1`,
        [id],
      );
      if (review.rows[0]!.reviewed_by === null) {
        const libraryId = await pestIdByName(ctx.db, spec.triage.libraryPest);
        await pestService.adminReviewIncident(
          scopeFor(tohfaAdmin, 'farmer.pest.review'),
          id,
          updateAdminPestIncidentBody.parse({
            ...(libraryId !== null ? { pestLibraryId: libraryId } : {}),
            adminRecommendedTreatment: spec.triage.adminRecommendedTreatment,
            adminReviewNote: spec.triage.adminReviewNote,
          }),
        );
        counts.triaged += 1;
      }
    }
  }

  for (const spec of STAGE_F_TREATMENT_LOGS) {
    const detection = detections.get(spec.detectionKey);
    if (detection === undefined) continue;
    const dSpec = STAGE_F_DETECTIONS.find((d) => d.key === spec.detectionKey)!;
    const { farmer, planting } = detection;
    const existing = await ctx.db.query(
      `SELECT 1 FROM pest_treatment_logs WHERE plot_id = $1 AND detection_id = $2 AND treatment = $3`,
      [planting.plotId, detection.id, spec.treatment],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    const libraryName = dSpec.libraryPest ?? dSpec.triage?.libraryPest ?? null;
    const libraryId = libraryName === null ? null : await pestIdByName(ctx.db, libraryName);
    await pestService.createTreatmentLog(
      scopeFor(farmer, 'farmer.pest.manage_own'),
      planting.farmId,
      planting.plotId,
      createPestTreatmentLogBody.parse({
        farmCropId: planting.farmCropId,
        detectionId: detection.id,
        ...(libraryId !== null ? { pestLibraryId: libraryId } : {}),
        pestName: libraryName ?? dSpec.pestName,
        category: spec.category,
        severity: dSpec.severity,
        treatment: spec.treatment,
        intervalDays: spec.intervalDays,
        phiDays: spec.phiDays,
        appliedOn: dateInWindow(today, spec.daysAgo, planting.plantedOn),
      }),
    );
    counts.logs += 1;
  }

  for (const spec of STAGE_F_REMINDERS) {
    const detection = detections.get(spec.detectionKey);
    if (detection === undefined) continue;
    const { farmer, planting } = detection;
    const scope = scopeFor(farmer, 'farmer.pest.manage_own');
    const existing = await ctx.db.query<{ id: string; status: string; updated_at: string | null }>(
      `SELECT id, status, updated_at::text FROM pest_treatment_reminders WHERE plot_id = $1 AND title = $2
        ORDER BY created_at, id LIMIT 1`,
      [planting.plotId, spec.title],
    );
    let reminder = existing.rows[0];
    if (reminder === undefined) {
      const created = await pestService.createReminder(
        scope,
        planting.farmId,
        planting.plotId,
        createPestTreatmentReminderBody.parse({
          detectionId: detection.id,
          title: spec.title,
          targetPest: spec.targetPest,
          dueDate: addDays(today, spec.dueInDays),
          repeatInterval: spec.repeatInterval,
          notes: spec.notes,
        }),
      );
      reminder = { id: created.id, status: created.status, updated_at: null };
      counts.reminders += 1;
    }
    // Completed only if the farmer never touched it since the seed created it.
    if (spec.complete && reminder.status === 'Upcoming' && reminder.updated_at === null) {
      await pestService.updateReminder(
        scope,
        planting.farmId,
        planting.plotId,
        reminder.id,
        updatePestTreatmentReminderBody.parse({ status: 'Completed' }),
      );
      counts.completed += 1;
    }
  }

  for (const spec of STAGE_F_DETECTIONS) {
    const detection = detections.get(spec.key);
    if (detection === undefined) continue;
    const state = await ctx.db.query<{ status: string; updated_at: string | null }>(
      `SELECT status, updated_at::text FROM pest_detections WHERE id = $1`,
      [detection.id],
    );
    const row = state.rows[0]!;
    // The farmer resolves it after the treatments; only a report nobody has changed since the seed.
    if (spec.resolve && row.status === 'Ongoing' && row.updated_at === null) {
      await pestService.updateDetection(
        scopeFor(detection.farmer, 'farmer.pest.manage_own'),
        detection.planting.farmId,
        detection.planting.plotId,
        detection.id,
        updatePestDetectionBody.parse({ status: 'Resolved', resolutionEffective: true }),
      );
      counts.resolved += 1;
    }
  }

  ctx.log(
    `  pest activity: ${counts.detections} detection(s), ${counts.logs} treatment log(s), ` +
      `${counts.reminders} reminder(s) created; ${counts.resolved} resolved, ${counts.completed} reminder(s) completed, ` +
      `${counts.triaged} triaged by the TOHFA Admin`,
  );
}

export const stageF: DemoStage = {
  key: STAGE,
  title: 'DEMO input and pest management content (approved inputs, crop references, pest guides, farmer activity)',
  async run(ctx) {
    const today = todayKolkata();
    const actors = await stageFActors(ctx.db);
    await ensureApprovedInputs(ctx, actors.superAdmin);
    await ensureCropReferences(ctx, actors.superAdmin);
    await ensurePestCropLinks(ctx, actors.superAdmin);
    await ensureGuides(ctx, actors.superAdmin);
    await ensureWeatherNotes(ctx, actors.superAdmin, today);

    const farmers = farmerResolver(ctx);
    await ensureSuggestions(ctx, farmers);
    await ensureCropInputs(ctx, farmers, today);
    await ensurePestActivity(ctx, farmers, actors.tohfaAdmin, today);
  },
};
