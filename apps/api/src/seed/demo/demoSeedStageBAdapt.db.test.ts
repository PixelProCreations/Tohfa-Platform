/**
 * Demo seed, stage B against a database that already holds pricing data (the owner's dev database
 * had fair-price ceilings below the seed's planned prices). Runs only against a throwaway
 * `*_scratch_test` database: see testSupport.ts for why and how.
 *
 * WHY a crop x grade of its own: every crop x grade of the real plan already carries the seed's
 * own ceiling after the first run, and ceilings are append-only (BR-08c), so a "pre-existing lower
 * ceiling" can only be staged on a pair the real plan never prices. Carrot GRADE_3 is such a pair
 * (the plan prices GRADE_1 and GRADE_2 only); the test plants the lower ceiling once (as a Super
 * Admin, through the pricing service) and runs stage B with a one-listing plan priced above it.
 *
 * WHY carrot (it was radish): BR-253 lets a farmer list only a crop they grow, and stage A gives
 * farmer-kotagiri a GROWING carrot but no radish. A crop the farmer grows keeps the listing legal
 * without planting anything extra (which would also change stage A's per-farmer crop counts).
 */
import { beforeAll, expect, it } from 'vitest';
import type { DemoListingSpec, DemoPriceSpec } from './stageB.data.js';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

const CROP = 'carrot';
const GRADE = 'GRADE_3' as const;
/** The "owner's" ceiling, already in effect before the seed runs. */
const EXISTING_CEILING = '20.00';

const PLANNED_PRICE: DemoPriceSpec = { cropSlug: CROP, grade: GRADE, ceiling: '40.00', retail: '38.00' };
const PLANNED_LISTING: DemoListingSpec = {
  key: 'adapt-test-carrot-g3',
  farmerKey: 'farmer-kotagiri',
  cropSlug: CROP,
  grade: GRADE,
  quantityKg: '10.000',
  askingPricePerKg: '35.00',
  warehouseCode: 'WH-KOTA',
  outcome: 'COUNTER_PENDING',
  counter: { pricePerKg: '30.00', quantityKg: '10.000', message: 'Adaptation test counter-offer.' },
};

describeIfScratch('demo seed stage B over pre-existing pricing (scratch database only)', () => {
  beforeAll(async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const { runStageBPlan } = await import('./stageB.js');
    const { ensureStaff } = await import('./accounts.js');
    const { STAGE_B_STAFF } = await import('./stageB.data.js');
    const { addDays, todayKolkata } = await import('./context.js');
    const { pricingService } = await import('../../modules/pricing/pricing.service.js');

    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { stages: ['A'], log: () => undefined });

    const crop = await pool.query<{ id: string }>(`SELECT id FROM crop_master WHERE slug = $1`, [CROP]);
    const cropId = crop.rows[0]!.id;
    const existing = await pool.query(`SELECT 1 FROM fair_prices WHERE crop_id = $1 AND grade = $2::produce_grade`, [
      cropId,
      GRADE,
    ]);
    if (existing.rowCount === 0) {
      const superAdmin = await ensureStaff(pool, STAGE_B_STAFF.find((s) => s.key === 'superadmin')!);
      await pricingService.createFairPrice(
        superAdmin,
        {
          cropId,
          grade: GRADE,
          ceilingPrice: EXISTING_CEILING,
          frequency: 'WEEKLY',
          effectiveFrom: addDays(todayKolkata(), -30),
          notes: 'Pre-existing ceiling below the demo plan (stage B adaptation test)',
        },
        'test:demo-seed:stage-b-adapt:carrot-g3-ceiling',
        { allowPastEffectiveDate: true },
      );
    }

    await runStageBPlan({ db: pool, log: () => undefined }, { prices: [PLANNED_PRICE], listings: [PLANNED_LISTING] });
  }, 300_000);

  it('BR-07: over a pre-existing lower ceiling, stage B keeps that ceiling and clamps retail, asking and counter-offer prices to it', async () => {
    const { pool } = await import('../../db/pool.js');
    const { stageAFarmerRefs } = await import('./stageA.js');

    // The pre-existing ceiling is the only one, unchanged and still open (never replaced or ended).
    const ceilings = await pool.query<{ id: string; ceiling: string; effective_to: string | null }>(
      `SELECT fp.id, fp.ceiling_price::text AS ceiling, fp.effective_to::text AS effective_to
         FROM fair_prices fp JOIN crop_master cm ON cm.id = fp.crop_id
        WHERE cm.slug = $1 AND fp.grade = $2::produce_grade`,
      [CROP, GRADE],
    );
    expect(ceilings.rows).toEqual([{ id: expect.any(String), ceiling: EXISTING_CEILING, effective_to: null }]);
    const ceilingId = ceilings.rows[0]!.id;

    // BR-09: the retail price is the planned 38.00 lowered to the 20.00 ceiling.
    const retail = await pool.query<{ price: string; fair_price_id: string }>(
      `SELECT rp.price::text AS price, rp.fair_price_id
         FROM retail_prices rp JOIN crop_master cm ON cm.id = rp.crop_id
        WHERE cm.slug = $1 AND rp.grade = $2::produce_grade AND rp.effective_from <= CURRENT_DATE
          AND (rp.effective_to IS NULL OR rp.effective_to > CURRENT_DATE)`,
      [CROP, GRADE],
    );
    expect(retail.rows).toEqual([{ price: EXISTING_CEILING, fair_price_id: ceilingId }]);

    // BR-07: the listing asks the ceiling (planned 35.00), validated against the pre-existing row,
    // and never more than the retail price; the counter keeps its planned ratio to the asking
    // price (30/35 of 20.00 = 17.14) and stays below it.
    const farmerId = (await stageAFarmerRefs(pool)).find((f) => f.key === PLANNED_LISTING.farmerKey)!.farmerId;
    const listing = await pool.query<{ id: string; asking: string; fair_price_id: string; status: string }>(
      `SELECT l.id, l.price_per_kg::text AS asking, l.fair_price_id, l.status::text AS status
         FROM produce_listings l JOIN crop_master cm ON cm.id = l.crop_id
        WHERE l.farmer_id = $1 AND cm.slug = $2 AND l.grade = $3::produce_grade
          AND l.quantity_kg = $4::numeric AND l.deleted_at IS NULL`,
      [farmerId, CROP, GRADE, PLANNED_LISTING.quantityKg],
    );
    expect(listing.rows).toEqual([{ id: expect.any(String), asking: EXISTING_CEILING, fair_price_id: ceilingId, status: 'COUNTER_OFFERED' }]);

    const offers = await pool.query<{ price: string }>(
      `SELECT price_per_kg::text AS price FROM counter_offers WHERE listing_id = $1`,
      [listing.rows[0]!.id],
    );
    expect(offers.rows).toEqual([{ price: '17.14' }]);
  });
});
