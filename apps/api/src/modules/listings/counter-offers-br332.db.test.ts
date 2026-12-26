/**
 * BR-332 — Farmer Admin listing decisions: zone, warehouse and price.
 *
 * Real PostgreSQL through the real app router. Rows are COMMITTED (the routes open their own
 * transactions), so run it against a throwaway / CI database; everything created is removed after.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, withTransaction } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { insertCrop, insertUser, randomMobile } from '../../test/dbFixtures.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { counterOffersRepo } from './counter-offers.repo.js';
import { CounterOffersService } from './counter-offers.service.js';

type Verb = 'approve' | 'reject' | 'counter-offers';

const ASKING = '90.00';
const QUANTITY = '100.000';
const REJECT_BODY = { reasonCode: 'NO_DEMAND', reason: 'No demand this week.' };
const COUNTER_BODY = { pricePerKg: '70.00', quantityKg: '80.000' };

describeIfDatabase('BR-332: Farmer Admin listing decisions (PostgreSQL, real router)', () => {
  const app = createApp();
  let ready = false;

  const created = {
    users: [] as string[],
    farmers: [] as string[],
    zones: [] as string[],
    warehouses: [] as string[],
    listings: [] as string[],
  };

  let cropId = '';
  let fairPriceId = '';
  let whA = '';
  let whB = '';
  let zoneA = '';
  let zoneB = '';
  let farmerA: FarmerActor;
  let farmerB: FarmerActor;
  /** Farmer Admin of zone A whose own farm is in zone A. */
  let adminA: { userId: string; farmerId: string; token: string };
  let superToken = '';
  let tohfaToken = '';

  interface FarmerActor {
    userId: string;
    farmerId: string;
    token: string;
  }

  async function warehouse(patch: { isActive?: boolean; deleted?: boolean } = {}): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO warehouses (id, code, name, is_active, deleted_at)
       VALUES ($1, $2, 'BR-332 Warehouse', $3, CASE WHEN $4 THEN now() END)`,
      [id, `WH-332-${id.slice(0, 8)}`, patch.isActive ?? true, patch.deleted ?? false],
    );
    created.warehouses.push(id);
    return id;
  }

  async function zone(warehouseId: string | null): Promise<string> {
    const id = newId();
    await pool.query(`INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'BR-332 Zone', $3, true)`, [
      id,
      `ZN-332-${id.slice(0, 8)}`,
      warehouseId,
    ]);
    created.zones.push(id);
    return id;
  }

  async function farmer(zoneId: string | null, existingUserId?: string): Promise<FarmerActor> {
    const farmerId = newId();
    let userId = existingUserId;
    if (userId === undefined) {
      userId = newId();
      await pool.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-332 Farmer', 'FARMER', 'ACTIVE')`,
        [userId, randomMobile()],
      );
      created.users.push(userId);
    }
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, kyc_status, application_status)
       VALUES ($1, $2, $3, $4, 'VERIFIED', 'APPROVED')`,
      [farmerId, userId, `TF-332-${farmerId.slice(0, 8)}`, zoneId],
    );
    created.farmers.push(farmerId);
    return {
      userId,
      farmerId,
      token: signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null }),
    };
  }

  async function farmerAdmin(zoneId: string, farmZoneId: string | null = null): Promise<{ userId: string; farmerId: string; token: string }> {
    const userId = await insertUser(pool, 'ADMIN', 'BR-332 Farmer Admin');
    created.users.push(userId);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id, role_code, zone_id)
       VALUES ($1, (SELECT id FROM roles WHERE code = 'FARMER_ADMIN'), 'FARMER_ADMIN', $2)`,
      [userId, zoneId],
    );
    const own = await farmer(farmZoneId, userId);
    return { userId, farmerId: own.farmerId, token: adminToken(userId, own.farmerId, zoneId) };
  }

  const adminToken = (userId: string, farmerId: string | null, zoneId: string): string =>
    signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId }], farmerId, customerId: null });

  async function listing(farmerId: string): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO produce_listings (id, listing_number, farmer_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status)
       VALUES ($1, $2, $3, $4, 'GRADE_1', $5, $6, $7, 'PENDING_APPROVAL')`,
      [id, `LST-332-${id.slice(0, 8)}`, farmerId, cropId, QUANTITY, ASKING, fairPriceId],
    );
    created.listings.push(id);
    return id;
  }

  const post = (token: string, listingId: string, verb: Verb, body: object, key: string = newId()) =>
    request(app)
      .post(`/v1/admin/listings/${listingId}/${verb}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(body);

  /** The farmer's counter-back through the real farmer endpoint. */
  const farmerCounters = (who: FarmerActor, listingId: string, offerId: string, body: object) =>
    request(app)
      .post(`/v1/listings/${listingId}/counter-offers/${offerId}/counter`)
      .set('Authorization', `Bearer ${who.token}`)
      .set('Idempotency-Key', newId())
      .send(body);

  /** Everything a decision could write about a listing. */
  async function footprint(listingId: string) {
    const res = await pool.query(
      `SELECT l.status, l.version, l.final_price_per_kg AS price, l.final_quantity_kg AS quantity,
              (SELECT count(*)::int FROM counter_offers WHERE listing_id = l.id) AS offers,
              (SELECT count(*)::int FROM purchase_orders WHERE listing_id = l.id) AS orders,
              (SELECT count(*)::int FROM listing_acceptances WHERE listing_id = l.id) AS acceptances,
              (SELECT count(*)::int FROM listing_routing WHERE listing_id = l.id) AS routings,
              (SELECT count(*)::int FROM audit_log WHERE entity_id = l.id) AS audits
         FROM produce_listings l WHERE l.id = $1`,
      [listingId],
    );
    return res.rows[0] as Record<string, unknown>;
  }

  const UNTOUCHED = {
    status: 'PENDING_APPROVAL',
    version: 1,
    price: null,
    quantity: null,
    offers: 0,
    orders: 0,
    acceptances: 0,
    routings: 0,
    audits: 0,
  };

  /** BR-335: the terms stored at acceptance. The order itself is raised after the quality check. */
  async function agreed(listingId: string) {
    const res = await pool.query<{ warehouse_id: string; price_per_kg: string; quantity_kg: string; committed_by: string }>(
      `SELECT warehouse_id, price_per_kg::text, quantity_kg::text, committed_by FROM listing_acceptances WHERE listing_id = $1`,
      [listingId],
    );
    const orders = await pool.query('SELECT 1 FROM purchase_orders WHERE listing_id = $1', [listingId]);
    expect(orders.rows).toHaveLength(0);
    expect(res.rows).toHaveLength(1);
    return res.rows[0]!;
  }

  beforeAll(async () => {
    ready = (await databaseReady('produce_listings')) && (await databaseReady('purchase_orders'));
    if (!ready) return;
    whA = await warehouse();
    whB = await warehouse();
    zoneA = await zone(whA);
    zoneB = await zone(whB);
    cropId = await insertCrop(pool);
    adminA = await farmerAdmin(zoneA, zoneA);
    const price = await pool.query<{ id: string }>(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', '100.00', '2020-01-01', $2) RETURNING id`,
      [cropId, adminA.userId],
    );
    fairPriceId = price.rows[0]!.id;
    farmerA = await farmer(zoneA);
    farmerB = await farmer(zoneB);
    const hq = await insertUser(pool, 'ADMIN', 'BR-332 HQ Admin');
    created.users.push(hq);
    const hqToken = (code: RoleCode): string => signAccessToken({ sub: hq, roles: [{ code }], farmerId: null, customerId: null });
    superToken = hqToken(RoleCode.SUPER_ADMIN);
    tohfaToken = hqToken(RoleCode.TOHFA_ADMIN);
  });

  afterAll(async () => {
    if (!ready) return;
    await withTransaction(async (tx) => {
      // Append-only tables and FKs: the only way to remove committed fixtures.
      await tx.query('SET LOCAL session_replication_role = replica');
      for (const table of ['purchase_orders', 'listing_acceptances', 'listing_routing', 'counter_offers']) {
        await tx.query(`DELETE FROM ${table} WHERE listing_id = ANY($1::uuid[])`, [created.listings]);
      }
      await tx.query('DELETE FROM produce_listings WHERE id = ANY($1::uuid[])', [created.listings]);
      await tx.query('DELETE FROM fair_prices WHERE crop_id = $1', [cropId]);
      await tx.query('DELETE FROM crop_master WHERE id = $1', [cropId]);
      await tx.query('DELETE FROM farmers WHERE id = ANY($1::uuid[])', [created.farmers]);
      await tx.query('DELETE FROM idempotency_keys WHERE actor_user_id = ANY($1::uuid[])', [created.users]);
      await tx.query('DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])', [created.users]);
      await tx.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [created.users]);
      await tx.query('DELETE FROM zones WHERE id = ANY($1::uuid[])', [created.zones]);
      await tx.query('DELETE FROM warehouses WHERE id = ANY($1::uuid[])', [created.warehouses]);
    });
  });

  // ------------------------------------------------------------------ zone

  it.each<[Verb, object]>([
    ['approve', {}],
    ['reject', REJECT_BODY],
    ['counter-offers', COUNTER_BODY],
  ])("BR-332a: %s on another zone's listing is the same 404 as an unknown id, and nothing is written", async (verb, body) => {
    if (!ready) return;
    const foreign = await listing(farmerB.farmerId);
    const payload = verb === 'approve' ? { warehouseId: whB } : body;

    const res = await post(adminA.token, foreign, verb, payload);
    const unknown = await post(adminA.token, newId(), verb, payload);

    expect(res.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(res.body.detail).toBe(unknown.body.detail);
    expect(await footprint(foreign)).toEqual(UNTOUCHED);
  });

  it('BR-332a: a farmer with no zone is out of every Farmer Admin zone', async () => {
    if (!ready) return;
    const unzoned = await listing((await farmer(null)).farmerId);
    expect((await post(adminA.token, unzoned, 'reject', REJECT_BODY)).status).toBe(404);
    expect(await footprint(unzoned)).toEqual(UNTOUCHED);
  });

  it('BR-332a: a Farmer Admin with no zone assigned reaches nothing (service fails closed)', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const service = new CounterOffersService();
    const actor = { userId: adminA.userId, roles: [{ code: RoleCode.FARMER_ADMIN }], farmerId: null, customerId: null };
    const scope = (permission: string, level: ResolvedScope['level'] = ScopeLevel.CONDITIONAL): ResolvedScope => ({
      level,
      permission,
      roleCode: RoleCode.FARMER_ADMIN,
      warehouseIds: [],
      zoneIds: [],
      userId: adminA.userId,
      predicate: 'NOT_OWN_LISTING',
    });
    const notFound = expect.objectContaining({ code: 'NOT_FOUND' });
    await expect(service.approveListing(actor, scope('listing.approve'), id, {}, newId())).rejects.toEqual(notFound);
    await expect(
      service.rejectListing(actor, scope('listing.reject'), id, { reasonCode: 'NO_DEMAND', reason: 'No demand' }, newId()),
    ).rejects.toEqual(notFound);
    await expect(service.sendCounterOffer(actor, scope('listing.counter_offer.send'), id, COUNTER_BODY, newId())).rejects.toEqual(
      notFound,
    );
    // Reads too, whatever level a BR-300 override gives the role.
    for (const level of [ScopeLevel.OWN, ScopeLevel.VIEW] as const) {
      await expect(service.getAdminListing(scope('listing.queue.view_pending', level), id)).rejects.toEqual(notFound);
    }
    expect(await footprint(id)).toEqual(UNTOUCHED);
  });

  it('BR-332a: the queue and the detail read stay in the zone at `view` level too', async () => {
    if (!ready) return;
    const mine = await listing(farmerA.farmerId);
    const foreign = await listing(farmerB.farmerId);
    const service = new CounterOffersService();
    const scope: ResolvedScope = {
      level: ScopeLevel.VIEW,
      permission: 'listing.queue.view_pending',
      roleCode: RoleCode.FARMER_ADMIN,
      warehouseIds: [],
      zoneIds: [zoneA],
      userId: adminA.userId,
    };
    await expect(service.getAdminListing(scope, mine)).resolves.toMatchObject({ id: mine });
    await expect(service.getAdminListing(scope, foreign)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const page = await service.listAdminQueue(scope, { cropId, limit: 100 });
    const ids = (page.items as Array<{ id: string }>).map((i) => i.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(foreign);
  });

  it.each<[Verb, object]>([
    ['approve', {}],
    ['reject', REJECT_BODY],
    ['counter-offers', COUNTER_BODY],
  ])('BR-332b: a replayed %s stops answering once the listing is out of the actor zone', async (verb, body) => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const key = newId();
    const first = await post(adminA.token, id, verb, body, key);
    expect(first.status).toBeLessThan(300);
    expect((await post(adminA.token, id, verb, body, key)).body).toEqual(first.body);

    // The same person, now assigned to zone B only.
    const moved = adminToken(adminA.userId, adminA.farmerId, zoneB);
    const replay = await post(moved, id, verb, body, key);
    expect(replay.status).toBe(404);
    expect(replay.body.code).toBe('NOT_FOUND');
  });

  it.each<[Verb, object, string]>([
    ['approve', {}, 'approve'],
    ['reject', REJECT_BODY, 'reject'],
    ['counter-offers', COUNTER_BODY, 'counter_offer'],
  ])('BR-332c / BR-29: %s on the own listing in the own zone stays 403 and is routed away', async (verb, body, attempted) => {
    if (!ready) return;
    const own = await listing(adminA.farmerId);
    const res = await post(adminA.token, own, verb, body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect(await footprint(own)).toMatchObject({ status: 'PENDING_APPROVAL', version: 1, offers: 0, orders: 0, routings: 1 });
    const routing = await pool.query('SELECT routed_reason, attempted_action FROM listing_routing WHERE listing_id = $1', [own]);
    expect(routing.rows[0]).toEqual({ routed_reason: 'self_approval', attempted_action: attempted });
  });

  it('BR-332c / BR-29: the own listing in another zone is 404 and nothing is approved or routed', async () => {
    if (!ready) return;
    const admin = await farmerAdmin(zoneA, zoneB);
    const own = await listing(admin.farmerId);
    for (const [verb, body] of [
      ['approve', {}],
      ['reject', REJECT_BODY],
      ['counter-offers', COUNTER_BODY],
    ] as Array<[Verb, object]>) {
      expect((await post(admin.token, own, verb, body)).status).toBe(404);
    }
    expect(await footprint(own)).toEqual(UNTOUCHED);
  });

  // ------------------------------------------------------------- warehouse

  it('BR-332d: a Farmer Admin approval without a warehouse goes to the warehouse of the farmer zone', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const res = await post(adminA.token, id, 'approve', {});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ purchaseOrderId: null, purchaseOrder: null });
    expect((await agreed(id)).warehouse_id).toBe(whA);
  });

  it('BR-332d: the zone warehouse may be named; any other warehouse is 422 and nothing is written', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const wrong = await post(adminA.token, id, 'approve', { warehouseId: whB });
    expect(wrong.status).toBe(422);
    expect(wrong.body.code).toBe('VALIDATION_FAILED');
    expect(wrong.body.errors).toHaveProperty('warehouseId');
    expect(await footprint(id)).toEqual(UNTOUCHED);
    expect((await post(adminA.token, id, 'approve', { warehouseId: whA })).status).toBe(200);
  });

  it.each(['none', 'inactive', 'deleted'] as const)(
    'BR-332e: a zone whose warehouse is %s refuses the approval with 422 WAREHOUSE_REQUIRED',
    async (state) => {
      if (!ready) return;
      const wh = state === 'none' ? null : await warehouse(state === 'inactive' ? { isActive: false } : { deleted: true });
      const z = await zone(wh);
      const admin = await farmerAdmin(z);
      const id = await listing((await farmer(z)).farmerId);
      for (const body of wh === null ? [{}] : [{}, { warehouseId: wh }]) {
        const res = await post(admin.token, id, 'approve', body);
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('WAREHOUSE_REQUIRED');
      }
      expect(await footprint(id)).toEqual(UNTOUCHED);
    },
  );

  it('BR-332f: Super and TOHFA Admin must name a warehouse that exists, is active and is not deleted', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const bad = [
      {},
      { warehouseId: newId() },
      { warehouseId: await warehouse({ isActive: false }) },
      { warehouseId: await warehouse({ deleted: true }) },
    ];
    for (const token of [superToken, tohfaToken]) {
      for (const body of bad) {
        const res = await post(token, id, 'approve', body);
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('VALIDATION_FAILED');
        expect(res.body.errors).toHaveProperty('warehouseId');
      }
    }
    expect(await footprint(id)).toEqual(UNTOUCHED);

    // Any live warehouse, in any zone: unchanged for these roles.
    expect((await post(tohfaToken, id, 'approve', { warehouseId: whB })).status).toBe(200);
    expect((await agreed(id)).warehouse_id).toBe(whB);
  });

  // ----------------------------------------------------------------- price

  it("BR-332g: approving the farmer's live counter uses that counter's price and quantity on the listing and the acceptance", async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await post(adminA.token, id, 'counter-offers', COUNTER_BODY);
    expect(offer.status).toBe(201);
    const back = await farmerCounters(farmerA, id, offer.body.id, { pricePerKg: '80.55', quantityKg: '60.500' });
    expect(back.status).toBe(201);

    const res = await post(adminA.token, id, 'approve', {});
    expect(res.status).toBe(200);
    expect(res.body.listing).toMatchObject({ status: 'ACCEPTED', finalPricePerKg: '80.55', finalQuantityKg: '60.500' });
    expect(res.body.purchaseOrder).toBeNull();
    expect(await agreed(id)).toMatchObject({ price_per_kg: '80.55', quantity_kg: '60.500', warehouse_id: whA });

    const offers = await pool.query<{ actor: string; status: string; responded_by: string | null }>(
      'SELECT actor, status, responded_by FROM counter_offers WHERE listing_id = $1 ORDER BY round',
      [id],
    );
    expect(offers.rows.map((o) => [o.actor, o.status])).toEqual([
      ['ADMIN', 'COUNTERED'],
      ['FARMER', 'ACCEPTED'],
    ]);
    expect(offers.rows[1]!.responded_by).toBe(adminA.userId);
  });

  it('BR-332g: the same price rule holds for a TOHFA Admin', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await post(tohfaToken, id, 'counter-offers', COUNTER_BODY);
    await farmerCounters(farmerA, id, offer.body.id, { pricePerKg: '82.00', quantityKg: '90.000' });
    expect((await post(tohfaToken, id, 'approve', { warehouseId: whA })).status).toBe(200);
    expect(await agreed(id)).toMatchObject({ price_per_kg: '82.00', quantity_kg: '90.000' });
  });

  it("BR-332h: an unanswered admin offer is never the price: approval uses the farmer's asking terms", async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    expect((await post(adminA.token, id, 'counter-offers', COUNTER_BODY)).status).toBe(201);
    expect((await post(adminA.token, id, 'approve', {})).status).toBe(200);
    expect(await agreed(id)).toMatchObject({ price_per_kg: ASKING, quantity_kg: QUANTITY });
    const offer = await pool.query('SELECT status FROM counter_offers WHERE listing_id = $1', [id]);
    expect(offer.rows).toEqual([{ status: 'COUNTERED' }]);
  });

  it('BR-332h: a farmer counter past its window is not live, even before the sweep: asking terms apply', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    await seedFarmerOffer(id, '75.00', "now() - interval '1 minute'");
    expect((await post(adminA.token, id, 'approve', {})).status).toBe(200);
    expect(await agreed(id)).toMatchObject({ price_per_kg: ASKING, quantity_kg: QUANTITY });
  });

  it('BR-332i / BR-07: a farmer counter above the ceiling in effect at approval is 422 and nothing is written', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    await seedFarmerOffer(id, '100.01', "now() + interval '1 hour'");
    const before = await footprint(id);
    const res = await post(adminA.token, id, 'approve', {});
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('PRICE_ABOVE_CEILING');
    expect(await footprint(id)).toEqual(before);
  });

  it('BR-332j: an offer answered while the approval runs is a 409 and the approval rolls back', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    expect((await post(adminA.token, id, 'counter-offers', COUNTER_BODY)).status).toBe(201);
    const before = await footprint(id);
    // The farmer's counter-back wins the offer row: the guarded update moves nothing.
    const service = new CounterOffersService({ ...counterOffersRepo, transitionOfferStatus: async () => false });
    const actor = { userId: adminA.userId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: zoneA }], farmerId: null, customerId: null };
    const scope: ResolvedScope = {
      level: ScopeLevel.CONDITIONAL,
      permission: 'listing.approve',
      roleCode: RoleCode.FARMER_ADMIN,
      warehouseIds: [],
      zoneIds: [zoneA],
      userId: adminA.userId,
      predicate: 'NOT_OWN_LISTING',
    };
    await expect(service.approveListing(actor, scope, id, {}, newId())).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await footprint(id)).toEqual(before);
  });

  /** A PENDING farmer counter written directly, for states the endpoints refuse to create. */
  async function seedFarmerOffer(listingId: string, price: string, expiresAtSql: string): Promise<void> {
    await pool.query(
      `INSERT INTO counter_offers (listing_id, round, actor, actor_user_id, price_per_kg, quantity_kg, status, created_at, expires_at)
       VALUES ($1, 2, 'FARMER', $2, $3, '50.000', 'PENDING', now() - interval '1 day', ${expiresAtSql})`,
      [listingId, farmerA.userId, price],
    );
    await pool.query(`UPDATE produce_listings SET status = 'COUNTER_OFFERED' WHERE id = $1`, [listingId]);
  }
});
