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
});
