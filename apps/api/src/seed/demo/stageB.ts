/**
 * Stage B: procurement -> inventory -> customer-visible catalog (fixtures in stageB.data.ts),
 * driven through the same services production uses, as the role that would act:
 *
 *   SUPER_ADMIN    pricingService.createFairPrice (BR-07 ceilings) and createRetailPrice (BR-09)
 *                  cropTaxonomyAdminService.update (display metadata on empty fields only)
 *   FARMER         listingsService.createListing (cert, market-block, grown-crop BR-253 and
 *                  ceiling gates; every listed crop is planted for its farmer in stage A),
 *                  withdrawListing, counterOffersService.respondAccept / respondReject
 *   TOHFA_ADMIN    counterOffersService.sendCounterOffer / rejectListing / approveListing
 *                  (BR-335: approval stores the agreed terms and the farmer's delivery token)
 *   WH admins      goodsReceiptsService.createGoodsReceipt with the farmer's token, then
 *                  recordQualityCheck (BR-335: the check raises the purchase order for what
 *                  passed; BR-106: it stocks ONE batch through a RECEIPT stock_ledger row and allocates
 *                  it by allocation_config, BR-12), stockAdjustmentsService.create (receiving
 *                  admin) -> approve (a different admin, BR-37a), an ADJUSTMENT ledger row
 *
 * Nothing here writes SQL except reads. No balance, stock or allocation column is written.
 *
 * Pricing that already exists is adapted to, never changed (see ensurePrices): a ceiling or retail
 * price in effect today is kept even when it differs from the plan; a new retail price, a listing's
 * asking price and a counter-offer are lowered to whatever ceiling (BR-07/BR-09) and retail price
 * are in effect, so procurement never exceeds the ceiling or the retail price. A new ceiling or
 * retail window starts after every existing one, so the services' close-the-open-window step
 * never shortens a row someone else set. On an empty database nothing is lowered.
 *
 * What the application cannot do, and therefore this stage does not fake:
 *   - An accepted listing with no delivery has no purchase order (BR-335), and its token expires
 *     after system_config.delivery_token_ttl_hours: the "incoming" listings then become EXPIRED.
 *   - inventory_batches.received_on is always the day of the quality check (column default).
 *
 * Re-running is safe: each step reads the state it would produce first and skips when it is there.
 */
import { fromPaise, greaterThan, parseMoney, toPaise, type Money } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import { cropTaxonomyAdminService } from '../../modules/crops/crops.service.js';
import type { UpdateCropMasterBody } from '../../modules/crops/crops.schema.js';
import { goodsReceiptsService } from '../../modules/goods-receipts/goods-receipts.service.js';
import { counterOffersService } from '../../modules/listings/counter-offers.service.js';
import { listingAcceptancesService } from '../../modules/listings/listing-acceptances.service.js';
import { listingsService } from '../../modules/listings/listings.service.js';
import { pricingService } from '../../modules/pricing/pricing.service.js';
import { stockAdjustmentsService } from '../../modules/stock-adjustments/stock-adjustments.service.js';
import { ensureStaff } from './accounts.js';
import { addDays, loadActor, scopeFor, todayKolkata, type DemoSeedContext, type DemoStage } from './context.js';
import { demoIdempotencyKey } from './ids.js';
import { ensureVerifier, stageAFarmerRefs } from './stageA.js';
import {
  DEMO_ORIGIN_REGION,
  STAGE_B_CROP_DISPLAY,
  STAGE_B_LISTINGS,
  STAGE_B_PRICES,
  STAGE_B_STAFF,
  type DemoDeliverySpec,
  type DemoListingSpec,
  type DemoPriceSpec,
  type StaffKey,
} from './stageB.data.js';

const STAGE = 'B';
const key = (entity: string) => demoIdempotencyKey(STAGE, entity);

/** Ceilings and retail prices start a week back, so a catalog read on the server's UTC date and a
 *  listing checked on the Asia/Kolkata date both fall inside the window on any hour of the day. */
const FAIR_PRICE_LEAD_DAYS = 14;
const RETAIL_PRICE_LEAD_DAYS = 7;
/** Approvals ask for delivery this many days later. */
const EXPECTED_DELIVERY_DAYS = 2;

interface StageBActors {
  superAdmin: Actor;
  verifier: Actor;
  staff: Record<StaffKey, Actor>;
}

interface Lookups {
  cropIdBySlug: Map<string, string>;
  shelfLifeBySlug: Map<string, number | null>;
  warehouseIdByCode: Map<string, string>;
  farmerUserIdByKey: Map<string, string>;
}

async function loadLookups(ctx: DemoSeedContext): Promise<Lookups> {
  const crops = await ctx.db.query<{ id: string; slug: string; shelf_life_days: number | null }>(
    `SELECT id, slug, shelf_life_days FROM crop_master WHERE deleted_at IS NULL`,
  );
  const warehouses = await ctx.db.query<{ id: string; code: string }>(`SELECT id, code FROM warehouses`);
  const farmers = await stageAFarmerRefs(ctx.db);
  return {
    cropIdBySlug: new Map(crops.rows.map((r) => [r.slug, r.id])),
    shelfLifeBySlug: new Map(crops.rows.map((r) => [r.slug, r.shelf_life_days])),
    warehouseIdByCode: new Map(warehouses.rows.map((r) => [r.code, r.id])),
    farmerUserIdByKey: new Map(farmers.map((f) => [f.key, f.userId])),
  };
}

function need<T>(map: Map<string, T>, k: string, what: string): T {
  const value = map.get(k);
  if (value === undefined) throw new Error(`demo seed: no ${what} "${k}"`);
  return value;
}

// ------------------------------------------------------------------ prices and display metadata

/**
 * The prices the seed actually works with for one crop x grade, after reading what the database
 * already holds. On an empty database these are exactly the planned STAGE_B_PRICES values; on a
 * database that already carries pricing (the owner's dev database had its own ceilings, some below
 * the plan) they are the rows already in effect, which the seed adapts to and never changes.
 */
export interface EffectivePrice {
  /** The fair-price ceiling in effect today (BR-07): pre-existing, or the seed's own. */
  ceiling: Money;
  /** The retail price in effect today (BR-09), or null when the crop x grade is not sold online. */
  retail: Money | null;
}

type PriceBook = Map<string, EffectivePrice>;

const priceKey = (cropSlug: string, grade: string) => `${cropSlug}:${grade}`;

interface PriceWindow {
  price: string;
  effective_from: string;
  effective_to: string | null;
}

async function priceWindows(
  ctx: DemoSeedContext,
  table: 'fair_prices' | 'retail_prices',
  cropId: string,
  grade: string,
): Promise<PriceWindow[]> {
  const column = table === 'fair_prices' ? 'ceiling_price' : 'price';
  const res = await ctx.db.query<PriceWindow>(
    `SELECT ${column}::text AS price, effective_from::text AS effective_from, effective_to::text AS effective_to
       FROM ${table}
      WHERE crop_id = $1 AND grade = $2::produce_grade
      ORDER BY effective_from DESC`,
    [cropId, grade],
  );
  return res.rows;
}

/**
 * The first day on or after `wanted` (and no later than `today`) where a new open-ended price
 * window can start without touching an existing row, or null when there is none.
 *
 * WHY: createFairPrice / createRetailPrice first CLOSE any window still open on the new start date
 * (effective_to = start - 1) and then insert; the windows are non-overlapping (BR-08b). Starting
 * after every existing window means that close step matches nothing, so a row someone else set
 * is never shortened. A window that starts after today (a future-dated price) cannot be stepped
 * over without overlapping it, so the seed leaves that crop x grade to its owner and says so.
 */
function freeStart(rows: readonly PriceWindow[], wanted: string, today: string): string | null {
  let start = wanted;
  for (const row of rows) {
    if (row.effective_from > today || row.effective_to === null) return null;
    if (row.effective_to >= start) start = addDays(row.effective_to, 1);
  }
  return start <= today ? start : null;
}

const minMoney = (a: Money, b: Money): Money => (greaterThan(a, b) ? b : a);

async function ensurePrices(
  ctx: DemoSeedContext,
  actors: StageBActors,
  lk: Lookups,
  today: string,
  prices: readonly DemoPriceSpec[],
): Promise<PriceBook> {
  scopeFor(actors.superAdmin, 'pricing.fair_price.set');
  scopeFor(actors.superAdmin, 'pricing.retail_price.set');
  const book: PriceBook = new Map();

  for (const price of prices) {
    const cropId = need(lk.cropIdBySlug, price.cropSlug, 'crop');
    const label = `${price.cropSlug} ${price.grade}`;

    // The ceiling every listing and counter-offer of today is checked against (BR-07, BR-07d).
    const fairRows = await priceWindows(ctx, 'fair_prices', cropId, price.grade);
    let ceiling = fairRows.find((r) => r.effective_from <= today && (r.effective_to === null || r.effective_to >= today));
    if (ceiling === undefined) {
      const effectiveFrom = freeStart(fairRows, addDays(today, -FAIR_PRICE_LEAD_DAYS), today);
      if (effectiveFrom === null) {
        throw new Error(
          `demo seed: ${label} has a future-dated fair-price ceiling and none in effect today; ` +
            'the seed does not change ceilings it did not set. Remove it from the plan or set a ceiling for today.',
        );
      }
      await pricingService.createFairPrice(
        actors.superAdmin,
        {
          cropId,
          grade: price.grade,
          ceilingPrice: price.ceiling,
          frequency: 'WEEKLY',
          effectiveFrom,
          notes: 'Demo ceiling (weekly fair-price review)',
        },
        key(`fair:${price.cropSlug}:${price.grade}`),
        { allowPastEffectiveDate: true },
      );
      ceiling = { price: price.ceiling, effective_from: effectiveFrom, effective_to: null };
    } else if (ceiling.price !== price.ceiling) {
      ctx.log(`  ${label}: using the ceiling already in effect, ${ceiling.price} (planned ${price.ceiling})`);
    }
    const ceilingPrice = parseMoney(ceiling.price);

    // Retail: a price already in effect today is kept whatever it is (only the Super Admin sets
    // it, BR-09). A new one is the planned price, never above today's ceiling, and starts no
    // earlier than that ceiling so the service validates it against the same row.
    const retailRows = await priceWindows(ctx, 'retail_prices', cropId, price.grade);
    const retailToday = retailRows.find((r) => r.effective_from <= today && (r.effective_to === null || r.effective_to > today));
    let retail: Money | null = retailToday === undefined ? null : parseMoney(retailToday.price);
    if (retailToday === undefined && price.retail !== null) {
      const wanted = addDays(today, -RETAIL_PRICE_LEAD_DAYS);
      const effectiveFrom = freeStart(
        retailRows,
        ceiling.effective_from > wanted ? ceiling.effective_from : wanted,
        today,
      );
      if (effectiveFrom === null) {
        throw new Error(
          `demo seed: ${label} has a future-dated retail price and none in effect today; ` +
            'the seed does not change retail prices it did not set.',
        );
      }
      retail = minMoney(parseMoney(price.retail), ceilingPrice);
      if (retail !== price.retail) {
        ctx.log(`  ${label}: retail ${retail} (planned ${price.retail}, lowered to the ceiling in effect, BR-09)`);
      }
      await pricingService.createRetailPrice(
        actors.superAdmin,
        { cropId, grade: price.grade, price: retail, gstInclusive: true, effectiveFrom },
        key(`retail:${price.cropSlug}:${price.grade}`),
      );
    }
    book.set(priceKey(price.cropSlug, price.grade), { ceiling: ceilingPrice, retail });
  }
  return book;
}

/**
 * The listing's planned prices, adapted to the prices in effect: the asking price is at most the
 * ceiling (BR-07) and at most today's retail price (TOHFA does not buy above what it sells for),
 * and a planned counter-offer keeps its ratio to the asking price, so it stays below it and below
 * the ceiling (BR-07d). With no pre-existing prices nothing is lowered and the plan is unchanged.
 */
export function adaptListingPrices(
  spec: Pick<DemoListingSpec, 'askingPricePerKg' | 'counter'>,
  price: EffectivePrice,
): { askingPricePerKg: Money; counterPricePerKg: Money | null } {
  const planned = parseMoney(spec.askingPricePerKg);
  const cap = price.retail !== null ? minMoney(price.ceiling, price.retail) : price.ceiling;
  const asking = minMoney(planned, cap);
  if (spec.counter === undefined) return { askingPricePerKg: asking, counterPricePerKg: null };
  const plannedCounter = parseMoney(spec.counter.pricePerKg);
  if (asking === planned) return { askingPricePerKg: asking, counterPricePerKg: minMoney(plannedCounter, cap) };
  const scaled = Math.floor((toPaise(plannedCounter) * toPaise(asking)) / toPaise(planned));
  return { askingPricePerKg: asking, counterPricePerKg: fromPaise(Math.max(1, scaled)) };
}

async function ensureCropDisplay(ctx: DemoSeedContext, actors: StageBActors, lk: Lookups): Promise<void> {
  const scope = scopeFor(actors.superAdmin, 'admin.crop_taxonomy.manage');
  for (const spec of STAGE_B_CROP_DISPLAY) {
    const cropId = need(lk.cropIdBySlug, spec.cropSlug, 'crop');
    const row = (
      await ctx.db.query<{
        icon_key: string | null;
        pack_size: string | null;
        taste_notes: string | null;
        harvest_season: string | null;
        origin_region: string | null;
        farming_type: string | null;
      }>(
        `SELECT icon_key, pack_size::text, taste_notes, harvest_season, origin_region, farming_type
           FROM crop_master WHERE id = $1`,
        [cropId],
      )
    ).rows[0]!;
    // Only empty fields: a value an admin already set is never overwritten.
    const patch: UpdateCropMasterBody = {
      ...(row.icon_key === null ? { iconKey: spec.iconKey } : {}),
      ...(row.pack_size === null ? { packSize: spec.packSize, packUnit: spec.packUnit } : {}),
      ...(row.taste_notes === null ? { tasteNotes: spec.tasteNotes } : {}),
      ...(row.harvest_season === null ? { harvestSeason: spec.harvestSeason } : {}),
      ...(row.origin_region === null ? { originRegion: DEMO_ORIGIN_REGION } : {}),
      ...(row.farming_type === null ? { farmingType: 'ORGANIC' as const } : {}),
    };
    if (Object.keys(patch).length > 0) await cropTaxonomyAdminService.update(scope, cropId, patch);
  }
}

// ------------------------------------------------------------------ listings and negotiation

interface ListingState {
  id: string;
  status: string;
  version: number;
  offers: number;
}

async function findListing(
  ctx: DemoSeedContext,
  farmerId: string,
  cropId: string,
  spec: DemoListingSpec,
): Promise<ListingState | null> {
  const res = await ctx.db.query<{ id: string; status: string; version: number; offers: number }>(
    `SELECT l.id, l.status::text AS status, l.version,
            (SELECT count(*)::int FROM counter_offers co WHERE co.listing_id = l.id) AS offers
       FROM produce_listings l
      WHERE l.farmer_id = $1 AND l.crop_id = $2 AND l.grade = $3::produce_grade
        AND l.quantity_kg = $4::numeric AND l.deleted_at IS NULL
      ORDER BY l.created_at ASC, l.id ASC
      LIMIT 1`,
    [farmerId, cropId, spec.grade, spec.quantityKg],
  );
  return res.rows[0] ?? null;
}

async function pendingAdminOffer(ctx: DemoSeedContext, listingId: string): Promise<string> {
  const res = await ctx.db.query<{ id: string }>(
    `SELECT id FROM counter_offers
      WHERE listing_id = $1 AND status = 'PENDING' AND actor = 'ADMIN'
      ORDER BY round DESC LIMIT 1`,
    [listingId],
  );
  const id = res.rows[0]?.id;
  if (id === undefined) throw new Error(`demo seed: listing ${listingId} has no pending admin offer`);
  return id;
}

async function ensureListing(
  ctx: DemoSeedContext,
  actors: StageBActors,
  lk: Lookups,
  spec: DemoListingSpec,
  price: EffectivePrice,
  today: string,
): Promise<void> {
  const prices = adaptListingPrices(spec, price);
  const farmer = await loadActor(ctx.db, need(lk.farmerUserIdByKey, spec.farmerKey, 'stage-A farmer'));
  if (farmer.farmerId === null) throw new Error(`demo seed: ${spec.farmerKey} has no farmer profile`);
  const cropId = need(lk.cropIdBySlug, spec.cropSlug, 'crop');
  const warehouseId = need(lk.warehouseIdByCode, spec.warehouseCode, 'warehouse');
  const admin = actors.verifier;

  let listing = await findListing(ctx, farmer.farmerId, cropId, spec);
  if (listing === null) {
    const farm = await ctx.db.query<{ id: string }>(
      `SELECT id FROM farms WHERE farmer_id = $1 AND is_primary AND deleted_at IS NULL`,
      [farmer.farmerId],
    );
    if (prices.askingPricePerKg !== spec.askingPricePerKg) {
      ctx.log(`  ${spec.key}: asking ${prices.askingPricePerKg} (planned ${spec.askingPricePerKg}, lowered to the prices in effect)`);
    }
    await listingsService.createListing(
      farmer,
      scopeFor(farmer, 'listing.create_own'),
      {
        cropId,
        grade: spec.grade,
        quantityKg: spec.quantityKg,
        askingPricePerKg: prices.askingPricePerKg,
        ...(farm.rows[0] !== undefined ? { farmId: farm.rows[0].id } : {}),
        availableFrom: today,
      },
      key(`listing:${spec.key}`),
    );
    listing = await findListing(ctx, farmer.farmerId, cropId, spec);
    if (listing === null) throw new Error(`demo seed: listing ${spec.key} was not created`);
  }
  const reload = async () => (await findListing(ctx, farmer.farmerId!, cropId, spec))!;

  const sendCounter = async () => {
    if (spec.counter === undefined) throw new Error(`demo seed: ${spec.key} needs a counter`);
    await counterOffersService.sendCounterOffer(
      admin,
      scopeFor(admin, 'listing.counter_offer.send'),
      listing!.id,
      { ...spec.counter, pricePerKg: prices.counterPricePerKg ?? spec.counter.pricePerKg },
      key(`counter:${spec.key}`),
    );
    listing = await reload();
  };
  const approve = async () => {
    await counterOffersService.approveListing(
      admin,
      scopeFor(admin, 'listing.approve'),
      listing!.id,
      {
        warehouseId,
        expectedDeliveryDate: addDays(today, EXPECTED_DELIVERY_DAYS),
        note: 'Approved for the weekly procurement run.',
      },
      key(`approve:${spec.key}`),
    );
    listing = await reload();
  };

  switch (spec.outcome) {
    case 'PENDING':
      return;
    case 'WITHDRAWN':
      if (listing.status === 'PENDING_APPROVAL') {
        await listingsService.withdrawListing(
          farmer,
          scopeFor(farmer, 'listing.withdraw_own'),
          listing.id,
          listing.version,
          key(`withdraw:${spec.key}`),
        );
      }
      return;
    case 'REJECTED':
      if (listing.status === 'PENDING_APPROVAL') {
        if (spec.rejection === undefined) throw new Error(`demo seed: ${spec.key} needs a rejection`);
        await counterOffersService.rejectListing(
          admin,
          scopeFor(admin, 'listing.reject'),
          listing.id,
          spec.rejection,
          key(`reject:${spec.key}`),
        );
      }
      return;
    case 'COUNTER_PENDING':
      if (listing.status === 'PENDING_APPROVAL' && listing.offers === 0) await sendCounter();
      return;
    case 'COUNTER_ACCEPTED':
      if (listing.status === 'PENDING_APPROVAL' && listing.offers === 0) await sendCounter();
      if (listing.status === 'COUNTER_OFFERED') {
        await counterOffersService.respondAccept(
          farmer,
          scopeFor(farmer, 'listing.counter_offer.respond'),
          listing.id,
          await pendingAdminOffer(ctx, listing.id),
          key(`counter-accept:${spec.key}`),
        );
      }
      return;
    case 'NEGOTIATED_STOCKED':
      if (listing.status === 'PENDING_APPROVAL' && listing.offers === 0) await sendCounter();
      if (listing.status === 'COUNTER_OFFERED') {
        await counterOffersService.respondReject(
          farmer,
          scopeFor(farmer, 'listing.counter_offer.respond'),
          listing.id,
          await pendingAdminOffer(ctx, listing.id),
          'My price stands: these are first-grade tubers.',
          key(`counter-reject:${spec.key}`),
        );
        listing = await reload();
      }
      if (listing.status === 'PENDING_APPROVAL') await approve();
      break;
    case 'STOCKED':
      if (listing.status === 'PENDING_APPROVAL') await approve();
      break;
  }

  await ensureDeliveries(ctx, actors, lk, spec, listing.id, today);
}

// ------------------------------------------------------------------ receiving and stock

function receivingAdmin(actors: StageBActors, warehouseCode: string): Actor {
  return warehouseCode === 'WH-KOTA' ? actors.staff['kotagiri-wh-admin'] : actors.staff['main-wh-admin'];
}

/** The token as the farmer reads it, from their own listing; nobody else can (BR-335.2). */
async function farmerToken(ctx: DemoSeedContext, lk: Lookups, spec: DemoListingSpec, listingId: string): Promise<string> {
  const farmer = await loadActor(ctx.db, need(lk.farmerUserIdByKey, spec.farmerKey, 'stage-A farmer'));
  const token = (await listingsService.getMyListing(farmer, listingId)).delivery?.token ?? null;
  if (token === null) throw new Error(`demo seed: ${spec.key} has no usable delivery token`);
  return token;
}

async function ensureDeliveries(
  ctx: DemoSeedContext,
  actors: StageBActors,
  lk: Lookups,
  spec: DemoListingSpec,
  listingId: string,
  today: string,
): Promise<void> {
  const po = (
    await ctx.db.query<{ id: string; warehouse_id: string }>(
      `SELECT id, warehouse_id FROM purchase_orders WHERE listing_id = $1`,
      [listingId],
    )
  ).rows[0];
  const acceptance = await listingAcceptancesService.find(ctx.db, listingId);
  if (po === undefined && acceptance === null) throw new Error(`demo seed: ${spec.key} was never accepted`);
  const deliveries = spec.deliveries ?? [];
  const receiver = receivingAdmin(actors, spec.warehouseCode);

  const receipts = async () =>
    (
      await ctx.db.query<{ id: string; status: string }>(
        `SELECT id, status FROM goods_receipts WHERE purchase_order_id = $1 OR listing_id = $2 ORDER BY received_at ASC, id ASC`,
        [po?.id ?? null, listingId],
      )
    ).rows;

  let existing = await receipts();
  for (let i = existing.length; i < deliveries.length; i++) {
    const d = deliveries[i]!;
    // A database seeded before BR-335 holds orders without an acceptance: those keep their old path.
    const source =
      acceptance === null
        ? { purchaseOrderId: po!.id, warehouseId: po!.warehouse_id }
        : {
            listingId,
            deliveryToken: await farmerToken(ctx, lk, spec, listingId),
            warehouseId: acceptance.warehouseId,
          };
    await goodsReceiptsService.createGoodsReceipt(
      receiver,
      scopeFor(receiver, 'inventory.goods_receipt.record'),
      {
        ...source,
        grossQtyKg: d.grossKg,
        vehicleNumber: d.vehicleNumber,
        photos: [],
        remarks: 'Delivered by the farmer',
        packageCount: d.packageCount,
        packageUnit: d.packageUnit,
        ...(d.shortfallReason !== undefined ? { shortfallReason: d.shortfallReason } : {}),
      },
      key(`grn:${spec.key}:${i + 1}`),
    );
  }
  existing = await receipts();

  for (let i = 0; i < deliveries.length; i++) {
    const d = deliveries[i]!;
    const receipt = existing[i]!;
    if (d.qc !== undefined && receipt.status === 'AWAITING_QC') {
      await recordQualityCheck(receiver, spec, d, receipt.id, lk, today, i);
    }
  }

  if (spec.adjustment !== undefined) {
    const first = existing[0];
    if (first !== undefined) await ensureAdjustment(ctx, actors, spec, first.id);
  }
}

async function recordQualityCheck(
  receiver: Actor,
  spec: DemoListingSpec,
  delivery: DemoDeliverySpec,
  goodsReceiptId: string,
  lk: Lookups,
  today: string,
  index: number,
): Promise<void> {
  const qc = delivery.qc!;
  const rejected = Number(qc.rejectedKg) > 0;
  const shelfLife = lk.shelfLifeBySlug.get(spec.cropSlug) ?? null;
  const point = (parameter: 'APPEARANCE' | 'SIZE_UNIFORMITY' | 'MOISTURE' | 'DAMAGE_PEST' | 'FRESHNESS') => ({
    parameter,
    score: rejected && parameter === 'DAMAGE_PEST' ? 7 : 9,
    passed: true,
    condition: (rejected && parameter === 'DAMAGE_PEST' ? 'FAIR' : 'GOOD') as 'FAIR' | 'GOOD',
    photoKeys: [],
  });
  await goodsReceiptsService.recordQualityCheck(
    receiver,
    scopeFor(receiver, 'inventory.quality_check.perform'),
    goodsReceiptId,
    {
      assignedGrade: spec.grade,
      outcome: rejected ? 'PARTIALLY_ACCEPTED' : 'ACCEPTED',
      acceptedQtyKg: qc.acceptedKg,
      rejectedQtyKg: qc.rejectedKg,
      ...(qc.rejectionReasonCode !== undefined ? { rejectionReasonCode: qc.rejectionReasonCode } : {}),
      ...(qc.rejectionReason !== undefined ? { rejectionReason: qc.rejectionReason } : {}),
      items: [point('APPEARANCE'), point('SIZE_UNIFORMITY'), point('MOISTURE'), point('DAMAGE_PEST'), point('FRESHNESS')],
      photos: [],
      priceAdjustment: '0.00',
      storageLocation: 'Bay A',
      ...(shelfLife !== null ? { expiryOn: addDays(today, shelfLife) } : {}),
    },
    key(`qc:${spec.key}:${index + 1}`),
  );
}

/**
 * Maker-checker stock adjustment (BR-37a): raised by the receiving admin, approved by another
 * (the Main admin for a sub-warehouse; the TOHFA admin for the Main admin's own).
 */
async function ensureAdjustment(
  ctx: DemoSeedContext,
  actors: StageBActors,
  spec: DemoListingSpec,
  goodsReceiptId: string,
): Promise<void> {
  const adj = spec.adjustment!;
  const batch = (
    await ctx.db.query<{ id: string; qty_available: string }>(
      `SELECT id, qty_available::text FROM inventory_batches WHERE goods_receipt_id = $1`,
      [goodsReceiptId],
    )
  ).rows[0];
  if (batch === undefined) throw new Error(`demo seed: ${spec.key} was never stocked`);

  const find = async () =>
    (
      await ctx.db.query<{ id: string; status: string }>(
        `SELECT id, status FROM stock_adjustments WHERE batch_id = $1 AND reason = $2 ORDER BY created_at LIMIT 1`,
        [batch.id, adj.reason],
      )
    ).rows[0];

  const maker = receivingAdmin(actors, spec.warehouseCode);
  const checker = spec.warehouseCode === 'WH-KOTA' ? actors.staff['main-wh-admin'] : actors.verifier;

  let row = await find();
  if (row === undefined) {
    await stockAdjustmentsService.create(scopeFor(maker, 'inventory.stock_adjustment.create'), key(`adjust:${spec.key}`), {
      batchId: batch.id,
      adjustmentType: adj.type,
      qtyDeltaKg: adj.qtyDeltaKg === 'ALL' ? `-${batch.qty_available}` : adj.qtyDeltaKg,
      reason: adj.reason,
    });
    row = await find();
  }
  if (row !== undefined && row.status === 'PENDING') {
    await stockAdjustmentsService.approve(
      scopeFor(checker, 'inventory.stock_adjustment.approve'),
      row.id,
      key(`adjust-approve:${spec.key}`),
    );
  }
}

// ------------------------------------------------------------------ the stage

export interface StageBPlan {
  prices: readonly DemoPriceSpec[];
  listings: readonly DemoListingSpec[];
}

/**
 * Stage B over a given plan. `stageB` runs it with the fixtures in stageB.data.ts; the stage-B
 * adaptation test runs it with a one-crop plan of its own against a pre-existing lower ceiling.
 */
export async function runStageBPlan(ctx: DemoSeedContext, plan: StageBPlan): Promise<void> {
  const today = todayKolkata();
  const staffActors = {} as Record<StaffKey, Actor>;
  for (const staff of STAGE_B_STAFF) staffActors[staff.key] = await ensureStaff(ctx.db, staff);
  const actors: StageBActors = {
    superAdmin: staffActors['superadmin'],
    verifier: await ensureVerifier(ctx),
    staff: staffActors,
  };
  const lk = await loadLookups(ctx);

  const book = await ensurePrices(ctx, actors, lk, today, plan.prices);
  await ensureCropDisplay(ctx, actors, lk);
  ctx.log('  prices and crop display ready');
  for (const spec of plan.listings) {
    await ensureListing(ctx, actors, lk, spec, need(book, priceKey(spec.cropSlug, spec.grade), 'planned price for'), today);
  }
  ctx.log(`  ${plan.listings.length} listings processed`);
}

export const stageB: DemoStage = {
  key: STAGE,
  title: 'Procurement, inventory and the customer catalog',
  async run(ctx) {
    await runStageBPlan(ctx, { prices: STAGE_B_PRICES, listings: STAGE_B_LISTINGS });
  },
};
