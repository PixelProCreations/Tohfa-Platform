/**
 * Demo seed, stage F (DEMO input and pest management content: approved inputs BR-304, farmer
 * requests BR-305, crop reference values BR-307, pest crop links BR-308, treatment guides BR-309,
 * weather notes BR-310, and the demo farmers' input and pest activity). Runs only against a
 * throwaway `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

/** Tables stage F writes to (directly through services), plus the audit and key tables. */
const COUNTED_TABLES = [
  'users',
  'user_roles',
  'farmers',
  'farm_crops',
  'crop_inputs',
  'approved_inputs',
  'crop_reference_values',
  'pest_library',
  'pest_library_crops',
  'treatment_guides',
  'weather_risk_notes',
  'pest_detections',
  'pest_treatment_logs',
  'pest_treatment_reminders',
  'audit_log',
  'idempotency_keys',
];

async function farmerActor(key: string) {
  const { pool } = await import('../../db/pool.js');
  const { loadActor } = await import('./context.js');
  const { demoId } = await import('./ids.js');
  const actor = await loadActor(pool, demoId(`user:${key}`));
  expect(actor.farmerId, key).not.toBeNull();
  return actor;
}

async function planting(ref: { farmerKey: string; plotName: string; cropSlug: string }) {
  const { pool } = await import('../../db/pool.js');
  const { findDemoPlanting } = await import('./stageF.js');
  const farmer = await farmerActor(ref.farmerKey);
  const found = await findDemoPlanting(pool, farmer.farmerId!, ref);
  expect(found, `${ref.farmerKey}/${ref.plotName}/${ref.cropSlug}`).not.toBeNull();
  return { farmer, planting: found! };
}

describeIfScratch('demo seed stage F: input and pest management demo content (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 600_000);

  it('BR-304: the 13 DEMO inputs are APPROVED with category, manufacturer, type, unit and PHI, N+P+K at most 100, and the farmer catalogue lists them through the allow-list', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_INPUTS, DEMO_INPUT_NOTE_PREFIX } = await import('./stageF.data.js');
    const { demoId } = await import('./ids.js');
    const { inputsService } = await import('../../modules/inputs/inputs.service.js');
    const rows = await pool.query<{
      code: string; status: string; category: string | null; manufacturer: string | null; input_type: string | null;
      default_unit: string | null; phi_days: number | null; approved_by: string | null; reference_note: string | null; npk: string;
    }>(
      `SELECT code, status, category, manufacturer, input_type, default_unit, phi_days, approved_by, reference_note,
              (coalesce(nitrogen_pct, 0) + coalesce(phosphorus_pct, 0) + coalesce(potassium_pct, 0))::text AS npk
         FROM approved_inputs WHERE code LIKE 'DEMO-%' AND deleted_at IS NULL`,
    );
    expect(rows.rows).toHaveLength(STAGE_F_INPUTS.length);
    for (const row of rows.rows) {
      expect(row.status, row.code).toBe('APPROVED');
      expect(row.category, row.code).not.toBeNull();
      expect(row.manufacturer, row.code).not.toBeNull();
      expect(row.input_type, row.code).not.toBeNull();
      expect(row.default_unit, row.code).not.toBeNull();
      expect(row.phi_days, row.code).not.toBeNull();
      expect(row.approved_by, row.code).toBe(demoId('user:superadmin'));
      expect(row.reference_note?.startsWith(DEMO_INPUT_NOTE_PREFIX), row.code).toBe(true);
      expect(Number(row.npk), row.code).toBeLessThanOrEqual(100);
    }
    // Only the materials with a meaningful N/P/K carry one.
    const withNpk = STAGE_F_INPUTS.filter((i) => i.npk !== null).map((i) => i.code).sort();
    const stored = await pool.query<{ code: string }>(
      `SELECT code FROM approved_inputs WHERE code LIKE 'DEMO-%' AND nitrogen_pct IS NOT NULL ORDER BY code`,
    );
    expect(stored.rows.map((r) => r.code).sort()).toEqual(withNpk);

    const publicList = await inputsService.listPublic({ limit: 100 });
    const codes = publicList.items.map((i) => i.code);
    for (const spec of STAGE_F_INPUTS) expect(codes, spec.code).toContain(spec.code);
    for (const item of publicList.items) {
      expect(item.status).toBe('APPROVED');
      expect(item).not.toHaveProperty('referenceNote');
      expect(item).not.toHaveProperty('approvedBy');
    }
  });

  it('BR-305: the two farmer requests are PENDING rows created by the demo farmers, with REQ- codes, kept out of the farmer catalogue and listed only to their own farmer', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_SUGGESTIONS } = await import('./stageF.data.js');
    const { demoId } = await import('./ids.js');
    const { scopeFor } = await import('./context.js');
    const { inputsService } = await import('../../modules/inputs/inputs.service.js');
    const publicNames = (await inputsService.listPublic({ limit: 100 })).items.map((i) => i.name);
    for (const spec of STAGE_F_SUGGESTIONS) {
      const row = await pool.query<{ code: string; status: string; created_by: string; category: string | null }>(
        `SELECT code, status, created_by, category FROM approved_inputs
          WHERE deleted_at IS NULL AND lower(name) = lower($1)`,
        [spec.name],
      );
      expect(row.rows, spec.name).toHaveLength(1);
      expect(row.rows[0]!.status).toBe('PENDING');
      expect(row.rows[0]!.code).toMatch(/^REQ-[0-9A-F]{8}$/);
      expect(row.rows[0]!.created_by).toBe(demoId(`user:${spec.farmerKey}`));
      expect(row.rows[0]!.category).toBeNull();
      expect(publicNames).not.toContain(spec.name);

      const own = await inputsService.listSuggestions(scopeFor(await farmerActor(spec.farmerKey), 'inputs.catalog.suggest'));
      expect(own.items.map((i) => i.name)).toEqual([spec.name]);
    }
  });

  it('BR-307: the demo reference crops carry demo reference values (kg per hectare), and the farmer reads them for their own planting', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_CROP_REFERENCES, DEMO_REFERENCE_NOTE, CARROT_KOTAGIRI } = await import('./stageF.data.js');
    const { scopeFor } = await import('./context.js');
    const { ensureStaff } = await import('./accounts.js');
    const { STAGE_B_STAFF } = await import('./stageB.data.js');
    const { cropReferenceValuesService } = await import('../../modules/crops/crop-reference-values.service.js');
    const { cropInputsService } = await import('../../modules/crop-inputs/crop-inputs.service.js');
    const superAdmin = await ensureStaff(pool, STAGE_B_STAFF.find((s) => s.key === 'superadmin')!);
    const scope = scopeFor(superAdmin, 'admin.crop_taxonomy.manage');
    let present = 0;
    for (const spec of STAGE_F_CROP_REFERENCES) {
      const crop = await pool.query<{ id: string }>(`SELECT id FROM crop_master WHERE slug = $1 AND deleted_at IS NULL`, [spec.cropSlug]);
      if (crop.rows.length === 0) continue; // e.g. tomato: not in crop_master, skipped by design
      present += 1;
      const values = await cropReferenceValuesService.get(scope, crop.rows[0]!.id);
      expect(values.note, spec.cropSlug).toBe(DEMO_REFERENCE_NOTE);
      expect(values.soilPhMin!, spec.cropSlug).toBeLessThanOrEqual(values.soilPhMax!);
      expect(values.nKgPerHa, spec.cropSlug).toBe(spec.nKgPerHa);
    }
    expect(present).toBeGreaterThanOrEqual(5);

    const { farmer, planting: carrot } = await planting(CARROT_KOTAGIRI);
    const reference = await cropInputsService.getPlantingReference(scopeFor(farmer, 'farmer.crop_input.manage_own'), carrot.farmCropId);
    expect(reference.reference).not.toBeNull();
    expect(reference.reference!.nKgPerHa).toBe(60);
  });

  it('BR-307: the NPK contribution of the demo carrot planting is above zero (from the approved inputs\' N/P/K) and carries the reference block and the plot area', async () => {
    const { pool } = await import('../../db/pool.js');
    const { CARROT_KOTAGIRI, STAGE_F_CROP_INPUTS } = await import('./stageF.data.js');
    const { scopeFor } = await import('./context.js');
    const { cropInputsService } = await import('../../modules/crop-inputs/crop-inputs.service.js');
    const { farmer, planting: carrot } = await planting(CARROT_KOTAGIRI);
    const npk = await cropInputsService.getNpkContribution(scopeFor(farmer, 'farmer.crop_input.manage_own'), carrot.farmCropId);
    expect(npk.totalNitrogenKg).toBeGreaterThan(0);
    expect(npk.totalPhosphorusKg).toBeGreaterThan(0);
    expect(npk.totalPotassiumKg).toBeGreaterThan(0);
    expect(npk.reference).not.toBeNull();
    expect(npk.plotAreaAcres).toBe(1.2);

    // Each demo log copied its N/P/K % from the approved input of the same name (BR-304 rule 3).
    const logs = await pool.query<{ notes: string; input_name: string; n: string | null; master_n: string | null }>(
      `SELECT ci.notes, ci.input_name, ci.nitrogen_pct::text AS n,
              (SELECT ai.nitrogen_pct::text FROM approved_inputs ai
                WHERE ai.deleted_at IS NULL AND ai.status = 'APPROVED' AND ai.name = ci.input_name) AS master_n
         FROM crop_inputs ci WHERE ci.farm_crop_id = $1 AND ci.deleted_at IS NULL AND ci.notes = ANY($2::text[])`,
      [carrot.farmCropId, STAGE_F_CROP_INPUTS.filter((s) => s.crop === CARROT_KOTAGIRI).map((s) => s.notes)],
    );
    expect(logs.rows).toHaveLength(STAGE_F_CROP_INPUTS.filter((s) => s.crop === CARROT_KOTAGIRI).length);
    for (const log of logs.rows) expect(log.n, log.notes).toBe(log.master_n);
  });

  it('crop inputs: every demo log sits on a GROWING demo planting, inside the last 8 weeks and after planting, as FERTIGATION, PESTICIDE or BIO_INPUT', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_CROP_INPUTS } = await import('./stageF.data.js');
    const { todayKolkata, addDays } = await import('./context.js');
    const today = todayKolkata();
    const types = new Set<string>();
    for (const spec of STAGE_F_CROP_INPUTS) {
      const { planting: p } = await planting(spec.crop);
      const row = await pool.query<{ applied_on: string; input_type: string; purpose: string | null }>(
        `SELECT applied_on::text, input_type::text, purpose FROM crop_inputs
          WHERE farm_crop_id = $1 AND notes = $2 AND deleted_at IS NULL`,
        [p.farmCropId, spec.notes],
      );
      expect(row.rows, spec.notes).toHaveLength(1);
      const r = row.rows[0]!;
      expect(r.applied_on <= today, spec.notes).toBe(true);
      expect(r.applied_on >= addDays(today, -56), spec.notes).toBe(true);
      expect(r.applied_on >= p.plantedOn, spec.notes).toBe(true);
      expect(r.purpose, spec.notes).toBe(spec.purpose);
      types.add(r.input_type);
    }
    expect(types.has('FERTIGATION')).toBe(true);
    expect(types.has('PESTICIDE')).toBe(true);
  });

  it('BR-308: the demo crops resolve to linked pest library entries (Aphids and Carrot Rust Fly on carrot, Diamondback Moth on cabbage, Early Blight on potato)', async () => {
    const { pool } = await import('../../db/pool.js');
    const { pestAdminCatalogService } = await import('../../modules/pest/pest.admin-catalog.service.js');
    const { adminListPestLibraryQuery } = await import('../../modules/pest/pest.admin-catalog.schema.js');
    const expected: Record<string, string[]> = {
      carrot: ['Aphids', 'Carrot Rust Fly'],
      cabbage: ['Diamondback Moth'],
      potato: ['Early Blight'],
    };
    for (const [slug, pests] of Object.entries(expected)) {
      const crop = await pool.query<{ id: string }>(`SELECT id FROM crop_master WHERE slug = $1`, [slug]);
      const list = await pestAdminCatalogService.listPests(adminListPestLibraryQuery.parse({ cropId: crop.rows[0]!.id, limit: 100 }));
      const names = list.items.map((p) => p.name);
      for (const pest of pests) expect(names, slug).toContain(pest);
      for (const item of list.items) expect(item.cropIds, item.name).toContain(crop.rows[0]!.id);
    }
  });

  it('BR-309: the demo treatment guides exist with stage, frequency and restrictions, and the farmer sees the linked approved input by name', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_GUIDES } = await import('./stageF.data.js');
    const { pestService } = await import('../../modules/pest/pest.service.js');
    const guides = await pool.query<{ title: string; growing_stage: string | null; frequency: string | null; restrictions: string | null; input_id: string | null; crop_id: string | null }>(
      `SELECT title, growing_stage, frequency, restrictions, input_id, crop_id FROM treatment_guides
        WHERE is_active AND title = ANY($1::text[])`,
      [STAGE_F_GUIDES.map((g) => g.title)],
    );
    expect(guides.rows).toHaveLength(STAGE_F_GUIDES.length);
    for (const g of guides.rows) {
      expect(g.growing_stage, g.title).not.toBeNull();
      expect(g.frequency, g.title).not.toBeNull();
      expect(g.restrictions, g.title).not.toBeNull();
      expect(g.crop_id, g.title).not.toBeNull();
      const spec = STAGE_F_GUIDES.find((s) => s.title === g.title)!;
      expect(g.input_id === null, g.title).toBe(spec.inputCode === null);
    }
    const aphids = await pool.query<{ id: string }>(`SELECT id FROM pest_library WHERE name = 'Aphids'`);
    const farmerGuides = await pestService.listPestTreatmentGuides(aphids.rows[0]!.id);
    const neem = farmerGuides.find((g) => g.title === 'Neem oil spray for aphids on carrot');
    expect(neem?.inputName).toBe('Neem oil');
    expect(neem).not.toHaveProperty('createdBy');
  });

  it('BR-310: the three demo weather notes are active and valid today, so the farmer list shows them', async () => {
    const { STAGE_F_WEATHER_NOTES } = await import('./stageF.data.js');
    const { pestService } = await import('../../modules/pest/pest.service.js');
    const notes = await pestService.listWeatherRiskNotes();
    for (const spec of STAGE_F_WEATHER_NOTES) {
      const note = notes.find((n) => n.region === spec.region && n.note === spec.note);
      expect(note, spec.region).toBeDefined();
      expect(note!.riskLevel).toBe(spec.riskLevel);
      expect(note).not.toHaveProperty('createdBy');
    }
  });

  it('pest activity: three reports (one Resolved and effective, one Ongoing triaged by the TOHFA Admin), three treatment logs and three reminders (overdue, upcoming, completed)', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_F_DETECTIONS, STAGE_F_REMINDERS, STAGE_F_TREATMENT_LOGS } = await import('./stageF.data.js');
    const { demoVerifierUserId } = await import('./stageA.js');
    const { todayKolkata } = await import('./context.js');
    const today = todayKolkata();
    const detectionIds = new Map<string, string>();
    for (const spec of STAGE_F_DETECTIONS) {
      const { planting: p } = await planting(spec.crop);
      const row = await pool.query<{
        id: string; status: string; severity: string; resolution_effective: boolean | null; resolved_at: string | null;
        reviewed_by: string | null; pest_library_id: string | null; admin_recommended_treatment: string | null;
      }>(
        `SELECT id, status, severity, resolution_effective, resolved_at::text, reviewed_by, pest_library_id, admin_recommended_treatment
           FROM pest_detections WHERE plot_id = $1 AND farm_crop_id = $2 AND pest_name = $3`,
        [p.plotId, p.farmCropId, spec.pestName],
      );
      expect(row.rows, spec.key).toHaveLength(1);
      const r = row.rows[0]!;
      detectionIds.set(spec.key, r.id);
      expect(r.severity).toBe(spec.severity);
      expect(r.status, spec.key).toBe(spec.resolve ? 'Resolved' : 'Ongoing');
      if (spec.resolve) {
        expect(r.resolution_effective).toBe(true);
        expect(r.resolved_at).not.toBeNull();
      }
      if (spec.triage !== null) {
        expect(r.reviewed_by).toBe(demoVerifierUserId());
        expect(r.pest_library_id).not.toBeNull();
        expect(r.admin_recommended_treatment).toBe(spec.triage.adminRecommendedTreatment);
      }
    }
    expect(new Set(STAGE_F_DETECTIONS.map((d) => d.severity)).size).toBe(3);

    const logs = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pest_treatment_logs WHERE detection_id = ANY($1::uuid[])`,
      [[...detectionIds.values()]],
    );
    expect(logs.rows[0]!.n).toBe(STAGE_F_TREATMENT_LOGS.length);

    const reminders = await pool.query<{ title: string; status: string; due_date: string; completed_at: string | null }>(
      `SELECT title, status, due_date::text, completed_at::text FROM pest_treatment_reminders WHERE detection_id = ANY($1::uuid[])`,
      [[...detectionIds.values()]],
    );
    expect(reminders.rows).toHaveLength(STAGE_F_REMINDERS.length);
    const overdue = reminders.rows.filter((r) => r.status === 'Upcoming' && r.due_date < today);
    const upcoming = reminders.rows.filter((r) => r.status === 'Upcoming' && r.due_date > today);
    const completed = reminders.rows.filter((r) => r.status === 'Completed' && r.completed_at !== null);
    expect(overdue).toHaveLength(1);
    expect(upcoming).toHaveLength(1);
    expect(completed).toHaveLength(1);
  });

  it('audit: the catalogue rows were written by the demo Super Admin through the services, and every farmer-side demo row has its service audit row', async () => {
    const { pool } = await import('../../db/pool.js');
    const { demoId } = await import('./ids.js');
    const { demoVerifierUserId } = await import('./stageA.js');
    const { STAGE_F_CROP_INPUTS, STAGE_F_DETECTIONS } = await import('./stageF.data.js');
    // The catalogue rows survive the test harness's user purge, which also deletes the audit rows
    // of purged users (the demo Super Admin among them), so authorship is checked on the rows here.
    const superAdmin = demoId('user:superadmin');
    const authors = await pool.query<{ inputs: number; guides: number; notes: number; refs: number }>(
      `SELECT
         (SELECT count(*)::int FROM approved_inputs WHERE code LIKE 'DEMO-%' AND (created_by <> $1 OR approved_by <> $1)) AS inputs,
         (SELECT count(*)::int FROM treatment_guides WHERE safety_notes LIKE '%(DEMO guide)' AND created_by <> $1) AS guides,
         (SELECT count(*)::int FROM weather_risk_notes WHERE note LIKE '%(DEMO)' AND created_by <> $1) AS notes,
         (SELECT count(*)::int FROM crop_reference_values WHERE note LIKE 'Demo value%' AND updated_by <> $1) AS refs`,
      [superAdmin],
    );
    expect(authors.rows[0]).toEqual({ inputs: 0, guides: 0, notes: 0, refs: 0 });

    // Farmer-side rows are re-created after every purge, so their audit rows are all present.
    const ids: string[] = [];
    for (const spec of STAGE_F_CROP_INPUTS) {
      const { planting: p } = await planting(spec.crop);
      const r = await pool.query<{ id: string }>(
        `SELECT id FROM crop_inputs WHERE farm_crop_id = $1 AND notes = $2 AND deleted_at IS NULL`,
        [p.farmCropId, spec.notes],
      );
      ids.push(r.rows[0]!.id);
    }
    const missing = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM unnest($1::uuid[]) AS x(id)
        WHERE NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_id = x.id AND a.action_code = 'crop_input.create')`,
      [ids],
    );
    expect(missing.rows[0]!.n).toBe(0);
    for (const spec of STAGE_F_DETECTIONS) {
      const { planting: p } = await planting(spec.crop);
      const d = await pool.query<{ id: string }>(
        `SELECT id FROM pest_detections WHERE plot_id = $1 AND farm_crop_id = $2 AND pest_name = $3`,
        [p.plotId, p.farmCropId, spec.pestName],
      );
      const actions = await pool.query<{ action_code: string; actor_id: string }>(
        `SELECT action_code, actor_id FROM audit_log WHERE entity_id = $1`,
        [d.rows[0]!.id],
      );
      const codes = actions.rows.map((a) => a.action_code);
      expect(codes, spec.key).toContain('farmer.pest.detection.create');
      if (spec.resolve) expect(codes, spec.key).toContain('farmer.pest.detection.update');
      if (spec.triage !== null) {
        expect(actions.rows.find((a) => a.action_code === 'farmer.pest.review')?.actor_id).toBe(demoVerifierUserId());
      }
    }
  });

  it('stage F idempotency: running the whole seed twice yields identical row counts', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const counts = async () => {
      const out: Record<string, number> = {};
      for (const table of COUNTED_TABLES) {
        out[table] = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
      }
      return out;
    };
    const before = await counts();
    expect(before['approved_inputs']).toBeGreaterThan(0);
    expect(before['pest_detections']).toBeGreaterThan(0);
    await runDemoSeed(pool, { log: () => undefined });
    expect(await counts()).toEqual(before);
  }, 600_000);
});
