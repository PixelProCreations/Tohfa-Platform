/**
 * Demo seed, stage A (four fully onboarded Nilgiris farmers). Runs only against a throwaway
 * `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch } from './testSupport.js';

/** Every table stage A writes to, directly or through a service it calls. */
const TOUCHED_TABLES = [
  'users',
  'user_roles',
  'customers',
  'farmer_applications',
  'farmer_application_status_history',
  'farmer_application_reviews',
  'uploads',
  'farmers',
  'farms',
  'plots',
  'farm_crops',
  'diary_entries',
  'diary_entry_workers',
  'farm_crop_milestones',
  'crop_inputs',
  'farmer_documents',
  'certifications',
  'farmer_bank_accounts',
  'wallets',
  'wallet_transactions',
  'crop_master',
  'audit_log',
  'idempotency_keys',
] as const;

describeIfScratch('demo seed stage A (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await runDemoSeed(pool, { stages: ['A'], log: () => undefined });
  }, 120_000);

  it('demo seed stage A: Completeness: each of the 4 farmers has FMB verified, certification, bank details, at least 3 active crops', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const { demoId } = await import('./ids.js');
    expect(STAGE_A_FARMERS).toHaveLength(4);

    for (const spec of STAGE_A_FARMERS) {
      const userId = demoId(`user:${spec.key}`);
      const farmer = await pool.query<{
        id: string;
        kyc_status: string;
        application_status: string;
        is_market_blocked: boolean;
        zone_id: string | null;
        village: string | null;
        taluk: string | null;
        farming_type: string | null;
        farming_experience_years: number | null;
        user_status: string;
        preferred_locale: string;
      }>(
        `SELECT f.id, f.kyc_status::text, f.application_status::text, f.is_market_blocked, f.zone_id,
                f.village, f.taluk, f.farming_type, f.farming_experience_years,
                u.status AS user_status, u.preferred_locale
           FROM farmers f JOIN users u ON u.id = f.user_id
          WHERE f.user_id = $1 AND f.deleted_at IS NULL`,
        [userId],
      );
      expect(farmer.rows, `${spec.key} has a farmers row`).toHaveLength(1);
      const f = farmer.rows[0]!;
      expect(f).toMatchObject({
        kyc_status: 'VERIFIED',
        application_status: 'APPROVED',
        is_market_blocked: false,
        village: spec.village,
        taluk: spec.taluk,
        user_status: 'ACTIVE',
        preferred_locale: spec.locale,
      });
      expect(f.zone_id).not.toBeNull();
      expect(f.farming_type).toBe(spec.farmingType);
      expect(f.farming_experience_years).toBe(spec.experienceYears);

      // FMB: every land location of the approved application carries a VERIFIED FMB decision,
      // and every farm has a boundary, a centroid and a survey number.
      const fmb = await pool.query<{ locations: number; verified: number }>(
        `SELECT jsonb_array_length(fa.step3_location->'locations') AS locations,
                (SELECT count(DISTINCT r.subject_key)::int FROM farmer_application_reviews r
                  WHERE r.application_id = fa.id AND r.subject_type = 'FMB' AND r.decision = 'VERIFIED') AS verified
           FROM farmer_applications fa
          WHERE fa.farmer_id = $1 AND fa.status = 'APPROVED'`,
        [f.id],
      );
      expect(fmb.rows).toHaveLength(1);
      expect(fmb.rows[0]!.locations).toBe(spec.locations.length);
      expect(fmb.rows[0]!.verified).toBe(spec.locations.length);

      const farms = await pool.query<{ n: number; with_geo: number; with_survey: number }>(
        `SELECT count(*)::int AS n,
                count(*) FILTER (WHERE boundary IS NOT NULL AND centroid_lat IS NOT NULL)::int AS with_geo,
                count(*) FILTER (WHERE survey_number IS NOT NULL)::int AS with_survey
           FROM farms WHERE farmer_id = $1 AND deleted_at IS NULL`,
        [f.id],
      );
      expect(farms.rows[0]).toEqual({
        n: spec.locations.length,
        with_geo: spec.locations.length,
        with_survey: spec.locations.length,
      });

      // Every boundary lies inside the Nilgiris (a generous bounding box of the district).
      const outside = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM farms
          WHERE farmer_id = $1 AND deleted_at IS NULL
            AND NOT ST_Within(boundary::geometry, ST_MakeEnvelope(76.2, 11.1, 77.1, 11.7, 4326))`,
        [f.id],
      );
      expect(outside.rows[0]!.n).toBe(0);

      const docs = await pool.query<{ doc_type: string }>(
        `SELECT doc_type FROM farmer_documents
          WHERE farmer_id = $1 AND deleted_at IS NULL AND verification_status = 'VERIFIED'`,
        [f.id],
      );
      expect(docs.rows.map((r) => r.doc_type)).toEqual(expect.arrayContaining(['ID_PROOF', 'FARM_DOC']));

      const certs = await pool.query<{ cert_type: string; expires_on: string; issued_on: string }>(
        `SELECT cert_type::text, expires_on::text, issued_on::text FROM certifications
          WHERE farmer_id = $1 AND deleted_at IS NULL AND verification_status = 'VERIFIED'
            AND cert_type IN ('PGS', 'NPOP')
            AND issued_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date
            AND expires_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date`,
        [f.id],
      );
      expect(certs.rows, `${spec.key} has a valid verified certificate`).toHaveLength(1);
      expect(certs.rows[0]!.cert_type).toBe(spec.certification.certType);

      const bank = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM farmer_bank_accounts
          WHERE farmer_id = $1 AND deleted_at IS NULL AND is_default AND is_verified
            AND verified_by IS NOT NULL AND account_number_last4 IS NOT NULL`,
        [f.id],
      );
      expect(bank.rows[0]!.n).toBe(1);

      const crops = await pool.query<{ growing: number; harvested: number; total: number }>(
        `SELECT count(*) FILTER (WHERE fc.status = 'GROWING')::int AS growing,
                count(*) FILTER (WHERE fc.status = 'HARVESTED' AND fc.actual_yield_kg IS NOT NULL)::int AS harvested,
                count(*)::int AS total
           FROM farm_crops fc JOIN plots p ON p.id = fc.plot_id JOIN farms fm ON fm.id = p.farm_id
          WHERE fm.farmer_id = $1 AND fc.deleted_at IS NULL`,
        [f.id],
      );
      expect(crops.rows[0]!.growing).toBeGreaterThanOrEqual(3);
      expect(crops.rows[0]!.harvested).toBeGreaterThanOrEqual(1);
      expect(crops.rows[0]!.total).toBeGreaterThanOrEqual(3);
      expect(crops.rows[0]!.total).toBeLessThanOrEqual(5);

      const wallet = await pool.query<{ balance: string }>(
        `SELECT balance::text FROM wallets WHERE farmer_id = $1 AND owner_type = 'FARMER'`,
        [f.id],
      );
      expect(wallet.rows).toHaveLength(1);
      expect(wallet.rows[0]!.balance).toBe('0.00');
    }
  });

  it('Seed idempotency: running stage A twice yields identical row counts for every touched table', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const count = async (): Promise<Record<string, number>> => {
      const out: Record<string, number> = {};
      for (const table of TOUCHED_TABLES) {
        const res = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
        out[table] = res.rows[0]!.n;
      }
      return out;
    };
    const before = await count();
    await runDemoSeed(pool, { stages: ['A'], log: () => undefined });
    const after = await count();
    expect(after).toEqual(before);
  }, 120_000);

  it('BR-135: no farmer user holds a second role', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const { demoId } = await import('./ids.js');
    for (const spec of STAGE_A_FARMERS) {
      const userId = demoId(`user:${spec.key}`);
      const roles = await pool.query<{ code: string }>(
        `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = $1 AND (ur.valid_to IS NULL OR ur.valid_to > now())`,
        [userId],
      );
      expect(roles.rows.map((r) => r.code)).toEqual(['FARMER']);
      const customer = await pool.query(`SELECT 1 FROM customers WHERE user_id = $1`, [userId]);
      expect(customer.rowCount).toBe(0);
    }
  });

  it('BR-16: nothing farm-identifying is written to customer-facing fields', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const identifying = new Set<string>();
    for (const spec of STAGE_A_FARMERS) {
      identifying.add(spec.village.toLowerCase());
      identifying.add(spec.fullName.toLowerCase());
      identifying.add(spec.operationName.toLowerCase());
      for (const location of spec.locations) identifying.add(location.label.toLowerCase());
    }
    // The farmers must exist, or this check passes vacuously.
    const seeded = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM farmers f JOIN users u ON u.id = f.user_id WHERE u.email LIKE '%@tohfa.demo'
         AND u.email LIKE 'nilgiris.%'`,
    );
    expect(seeded.rows[0]!.n).toBe(STAGE_A_FARMERS.length);

    const customerFacing = await pool.query<{ slug: string; text: string }>(
      `SELECT slug, lower(concat_ws(' | ', name, origin_region, description, taste_notes, harvest_season)) AS text
         FROM crop_master`,
    );
    for (const row of customerFacing.rows) {
      for (const term of identifying) {
        expect(row.text.includes(term), `crop_master ${row.slug} mentions "${term}"`).toBe(false);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Crop history: every demo planting carries diary entries, milestones and input applications
  // that agree with its status and its planted -> harvest (or planted -> today) window.
  // ---------------------------------------------------------------------------

  it('BR-57: every demo farm crop has milestones consistent with its status (HARVESTED all completed by harvest day, GROWING an in-order completed prefix up to today)', async () => {
    const { pool } = await import('../../db/pool.js');
    const crops = await demoCrops();
    for (const crop of crops) {
      const res = await pool.query<{ sequence_order: number; status: string; completed_on: string | null }>(
        `SELECT sequence_order, status, completed_on::text FROM farm_crop_milestones
          WHERE farm_crop_id = $1 AND deleted_at IS NULL ORDER BY sequence_order`,
        [crop.id],
      );
      const label = `${crop.farmer} ${crop.plot} ${crop.slug} (${crop.status})`;
      const ms = res.rows;
      expect(ms.length, `${label} has milestones`).toBeGreaterThanOrEqual(2);
      const completed = ms.filter((m) => m.status === 'COMPLETED');
      // Strictly sequenced: every COMPLETED milestone precedes every PENDING one.
      const firstPending = ms.findIndex((m) => m.status !== 'COMPLETED');
      expect(ms.slice(firstPending === -1 ? ms.length : firstPending).every((m) => m.status === 'PENDING'), `${label} completed prefix`).toBe(true);
      let previous = crop.planted_on;
      for (const m of completed) {
        expect(m.completed_on, `${label} stage ${m.sequence_order} has a completion date`).not.toBeNull();
        expect(m.completed_on! >= previous, `${label} stage ${m.sequence_order} on ${m.completed_on} not before ${previous}`).toBe(true);
        expect(m.completed_on! <= crop.window_end, `${label} stage ${m.sequence_order} on ${m.completed_on} after ${crop.window_end}`).toBe(true);
        previous = m.completed_on!;
      }
      if (crop.status === 'HARVESTED') {
        expect(completed.length, `${label} every stage completed`).toBe(ms.length);
        expect(ms[ms.length - 1]!.completed_on, `${label} harvest stage on the harvest day`).toBe(crop.actual_harvest_on);
      } else {
        expect(completed.length, `${label} has progress`).toBeGreaterThanOrEqual(1);
        expect(ms[ms.length - 1]!.status, `${label} not yet harvested`).toBe('PENDING');
      }
    }
  });

  it('BR-42: every demo diary entry sits on a crop that was GROWING at its date and uses a valid category/sub-activity pair', async () => {
    const { pool } = await import('../../db/pool.js');
    const crops = await demoCrops();
    const res = await pool.query<{
      farm_crop_id: string;
      plot_id: string;
      crop_plot_id: string;
      category_key: string;
      sub_activity_key: string;
      valid_pair: boolean;
      minutes: number;
      activity_on: string;
    }>(
      `SELECT e.farm_crop_id, e.plot_id, fc.plot_id AS crop_plot_id, e.category_key, e.sub_activity_key,
              EXISTS (SELECT 1 FROM diary_sub_activities s
                       WHERE s.key = e.sub_activity_key AND s.category_key = e.category_key AND s.is_active) AS valid_pair,
              e.minutes, e.activity_on::text
         FROM diary_entries e JOIN farm_crops fc ON fc.id = e.farm_crop_id
        WHERE e.farm_crop_id = ANY($1::uuid[]) AND e.deleted_at IS NULL`,
      [crops.map((c) => c.id)],
    );
    // Positive control: at least three entries per demo crop.
    expect(res.rows.length).toBeGreaterThanOrEqual(crops.length * 3);
    for (const e of res.rows) {
      const crop = crops.find((c) => c.id === e.farm_crop_id)!;
      const label = `${crop.farmer} ${crop.plot} ${crop.slug} ${e.sub_activity_key} on ${e.activity_on}`;
      expect(e.valid_pair, `${label}: ${e.category_key}/${e.sub_activity_key} is a valid pair`).toBe(true);
      expect(e.minutes, label).toBeGreaterThan(0);
      expect(e.plot_id, `${label} is on its crop's plot`).toBe(e.crop_plot_id);
      expect(e.activity_on >= crop.planted_on && e.activity_on <= crop.window_end, `${label} within ${crop.planted_on}..${crop.window_end}`).toBe(true);
    }
  });

  it('BR-46: the demo plantings of one plot never overlap in time (one GROWING crop per plot at any date)', async () => {
    const crops = await demoCrops();
    for (const a of crops) {
      for (const b of crops) {
        if (a.id >= b.id || a.plot_id !== b.plot_id) continue;
        const overlap = a.planted_on <= b.window_end && b.planted_on <= a.window_end;
        expect(overlap, `${a.farmer} ${a.plot}: ${a.slug} ${a.planted_on}..${a.window_end} vs ${b.slug} ${b.planted_on}..${b.window_end}`).toBe(false);
      }
    }
  });

  it('BR-56: every demo crop has one to three organic input applications with positive quantity inside its window', async () => {
    const { pool } = await import('../../db/pool.js');
    const crops = await demoCrops();
    // Stage F adds its own DEMO input and pesticide logs to some GROWING crops (stageF.data.ts,
    // found by their notes); this test is about the history stage A records, so those are left out.
    const { STAGE_F_CROP_INPUTS } = await import('./stageF.data.js');
    const stageFNotes = STAGE_F_CROP_INPUTS.map((s) => s.notes);
    for (const crop of crops) {
      const res = await pool.query<{ input_type: string; quantity: string; applied_on: string }>(
        `SELECT input_type, quantity::text, applied_on::text FROM crop_inputs
          WHERE farm_crop_id = $1 AND deleted_at IS NULL AND NOT (coalesce(notes, '') = ANY($2::text[]))`,
        [crop.id, stageFNotes],
      );
      const label = `${crop.farmer} ${crop.plot} ${crop.slug}`;
      expect(res.rows.length, `${label} inputs`).toBeGreaterThanOrEqual(1);
      expect(res.rows.length, `${label} inputs`).toBeLessThanOrEqual(3);
      for (const input of res.rows) {
        expect(Number(input.quantity), label).toBeGreaterThan(0);
        // Certified-organic farmers: manures, bio-inputs and organic fertilisers only.
        expect(['MANURE', 'BIO_INPUT', 'FERTILIZER'], label).toContain(input.input_type);
        expect(input.applied_on >= crop.planted_on && input.applied_on <= crop.window_end, `${label} applied ${input.applied_on}`).toBe(true);
      }
    }
  });

  it('demo crop history: every demo crop has between 3 and 6 diary entries, and no two crops share the same history', async () => {
    const { pool } = await import('../../db/pool.js');
    const crops = await demoCrops();
    const fingerprints = new Set<string>();
    for (const crop of crops) {
      const res = await pool.query<{ sub_activity_key: string; minutes: number; notes: string | null }>(
        `SELECT sub_activity_key, minutes, notes FROM diary_entries
          WHERE farm_crop_id = $1 AND deleted_at IS NULL ORDER BY activity_on, sub_activity_key`,
        [crop.id],
      );
      const label = `${crop.farmer} ${crop.plot} ${crop.slug}`;
      expect(res.rows.length, `${label} diary entries`).toBeGreaterThanOrEqual(3);
      expect(res.rows.length, `${label} diary entries`).toBeLessThanOrEqual(6);
      fingerprints.add(JSON.stringify(res.rows));
    }
    expect(fingerprints.size).toBe(crops.length);
  });

  it('demo crop history: an already-seeded HARVESTED crop that lost its history gets it back on a re-run, keeping its dates and yield, while the plot\'s GROWING crop stays GROWING', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const { loadActor, scopeFor } = await import('./context.js');
    const { demoId } = await import('./ids.js');
    const { farmDiaryService } = await import('../../modules/farm-diary/farm-diary.service.js');
    const { cropInputsService } = await import('../../modules/crop-inputs/crop-inputs.service.js');
    const { cropMilestonesService } = await import('../../modules/crop-milestones/crop-milestones.service.js');

    const crops = await demoCrops();
    // Upper terrace, farmer-kotagiri: beans HARVESTED, then carrot GROWING on the same plot.
    const beans = crops.find((c) => c.farmer === 'farmer-kotagiri' && c.plot === 'Upper terrace' && c.slug === 'beans')!;
    const carrot = crops.find((c) => c.farmer === 'farmer-kotagiri' && c.plot === 'Upper terrace' && c.slug === 'carrot')!;
    expect(beans.status).toBe('HARVESTED');
    expect(carrot.status).toBe('GROWING');

    // Strip the beans history the way the farmer app would (soft deletes, milestones back to PENDING).
    const farmer = await loadActor(pool, demoId('user:farmer-kotagiri'));
    const entries = await pool.query<{ id: string }>(
      `SELECT id FROM diary_entries WHERE farm_crop_id = $1 AND deleted_at IS NULL`,
      [beans.id],
    );
    for (const e of entries.rows) await farmDiaryService.deleteEntry(scopeFor(farmer, 'farmer.diary.delete_own'), e.id);
    const inputs = await pool.query<{ id: string }>(
      `SELECT id FROM crop_inputs WHERE farm_crop_id = $1 AND deleted_at IS NULL`,
      [beans.id],
    );
    const inputScope = scopeFor(farmer, 'farmer.crop_input.manage_own');
    for (const i of inputs.rows) await cropInputsService.deleteCropInput(inputScope, beans.id, i.id);
    const milestoneScope = scopeFor(farmer, 'farmer.crop_milestone.manage_own');
    const milestones = await cropMilestonesService.listMilestones(milestoneScope, beans.id);
    const lastMilestone = milestones.items[milestones.items.length - 1]!;
    for (const m of milestones.items) {
      if (m.id === lastMilestone.id) continue;
      await cropMilestonesService.updateMilestone(milestoneScope, beans.id, m.id, { status: 'PENDING', completedOn: null });
    }
    // BR-254: reverting the last milestone would re-open beans as GROWING beside the GROWING carrot,
    // so the farmer app is refused (BR-46) and nothing changes. The row is reset directly instead,
    // standing in for a history stripped before BR-254 existed.
    await expect(
      cropMilestonesService.updateMilestone(milestoneScope, beans.id, lastMilestone.id, { status: 'PENDING', completedOn: null }),
    ).rejects.toMatchObject({ code: 'CROP_PLOT_ALREADY_GROWING', status: 409 });
    expect((await demoCrops()).find((c) => c.id === beans.id)).toEqual(beans);
    await pool.query(
      `UPDATE farm_crop_milestones SET status = 'PENDING', completed_on = NULL, updated_at = now() WHERE id = $1`,
      [lastMilestone.id],
    );
    const liveCount = async (table: string) =>
      (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE farm_crop_id = $1 AND deleted_at IS NULL`, [beans.id])).rows[0]!.n;
    expect(await liveCount('diary_entries')).toBe(0);
    expect(await liveCount('crop_inputs')).toBe(0);

    await runDemoSeed(pool, { stages: ['A'], log: () => undefined });

    const after = await demoCrops();
    const beansAfter = after.find((c) => c.id === beans.id)!;
    const carrotAfter = after.find((c) => c.id === carrot.id)!;
    expect(beansAfter).toEqual(beans);
    expect(carrotAfter).toEqual(carrot);
    expect(await liveCount('diary_entries')).toBeGreaterThanOrEqual(3);
    expect(await liveCount('crop_inputs')).toBeGreaterThanOrEqual(1);
    const restored = await cropMilestonesService.listMilestones(milestoneScope, beans.id);
    expect(restored.items.every((m) => m.status === 'COMPLETED')).toBe(true);
  }, 120_000);
});

interface DemoCropRow {
  id: string;
  farmer: string;
  plot_id: string;
  plot: string;
  slug: string;
  status: string;
  planted_on: string;
  actual_harvest_on: string | null;
  actual_yield_kg: string | null;
  /** The crop's GROWING window ends here: the harvest day, or today (Asia/Kolkata) while it grows. */
  window_end: string;
}

/** Every live farm crop of the four stage-A farmers; fails unless all planned crops are there. */
async function demoCrops(): Promise<DemoCropRow[]> {
  const { pool } = await import('../../db/pool.js');
  const { STAGE_A_FARMERS } = await import('./stageA.data.js');
  const { demoId } = await import('./ids.js');
  const keyByUser = new Map(STAGE_A_FARMERS.map((spec) => [demoId(`user:${spec.key}`), spec.key]));
  const res = await pool.query<Omit<DemoCropRow, 'farmer'> & { user_id: string }>(
    `SELECT f.user_id::text, fc.id::text, p.id::text AS plot_id, p.name AS plot, cm.slug, fc.status,
            fc.planted_on::text, fc.actual_harvest_on::text, fc.actual_yield_kg::text,
            coalesce(fc.actual_harvest_on, (now() AT TIME ZONE 'Asia/Kolkata')::date)::text AS window_end
       FROM farm_crops fc
       JOIN plots p ON p.id = fc.plot_id
       JOIN farms fm ON fm.id = p.farm_id
       JOIN farmers f ON f.id = fm.farmer_id
       JOIN crop_master cm ON cm.id = fc.crop_id
      WHERE f.user_id = ANY($1::uuid[]) AND f.deleted_at IS NULL
        AND fc.deleted_at IS NULL AND p.deleted_at IS NULL AND fm.deleted_at IS NULL
   ORDER BY f.user_id, p.name, fc.planted_on`,
    [[...keyByUser.keys()]],
  );
  const planned = STAGE_A_FARMERS.reduce(
    (n, spec) => n + spec.locations.reduce((m, l) => m + l.plots.reduce((k, p) => k + p.crops.length, 0), 0),
    0,
  );
  expect(res.rows.length, 'every planned demo crop exists').toBe(planned);
  return res.rows.map(({ user_id, ...row }) => ({ ...row, farmer: keyByUser.get(user_id)! }));
}
