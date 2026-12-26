/**
 * BR-334 — a farmer accepting an admin's counter-offer closes the deal at the zone's warehouse. Since
 * BR-335 the agreed terms are stored and the purchase order follows the quality check.
 *
 * Real PostgreSQL through the real app router. Rows are COMMITTED (the routes open their own
 * transactions), so run it against a throwaway / CI database; everything created is removed after.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, withTransaction } from '../../db/pool.js';
import { insertCrop, insertUser, randomMobile } from '../../test/dbFixtures.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';

const ASKING = '90.00';
const QUANTITY = '100.000';
const OFFER = { pricePerKg: '70.55', quantityKg: '80.500' };

/** The keys of the farmer's accept response today (AdminListingView). Nothing may be added. */
const LISTING_KEYS = [
  'approvedAt',
  'approvedBy',
  'askingPricePerKg',
  'createdAt',
  'cropId',
  'fairPriceId',
  'farmerId',
  'finalPricePerKg',
  'finalQuantityKg',
  'grade',
  'id',
  'listingNumber',
  'ownerUserId',
  'quantityKg',
  'rejectedAt',
  'rejectedBy',
  'rejectionReason',
  'rejectionReasonCode',
  'status',
  'updatedAt',
  'version',
];

describeIfDatabase('BR-334: accepting an admin counter-offer stores the agreed terms (PostgreSQL, real router)', () => {
  const app = createApp();
  let ready = false;

  const created = {
    users: [] as string[],
    farmers: [] as string[],
    zones: [] as string[],
    warehouses: [] as string[],
    listings: [] as string[],
  };

  interface Who {
    userId: string;
    farmerId: string;
    token: string;
  }

  let cropId = '';
  let fairPriceId = '';
  let whA = '';
  let whOther = '';
  let zoneA = '';
  let farmerA: Who;
  let adminA: Who;
  let tohfaUserId = '';
  let tohfaToken = '';

  async function warehouse(): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO warehouses (id, code, name, is_active) VALUES ($1, $2, 'BR-334 Warehouse', true)`,
      [id, `WH-334-${id.slice(0, 8)}`],
    );
    created.warehouses.push(id);
    return id;
  }

  async function zone(warehouseId: string | null): Promise<string> {
    const id = newId();
    await pool.query(`INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'BR-334 Zone', $3, true)`, [
      id,
      `ZN-334-${id.slice(0, 8)}`,
      warehouseId,
    ]);
    created.zones.push(id);
    return id;
  }

  async function farmer(zoneId: string | null, existingUserId?: string): Promise<Who> {
    const farmerId = newId();
    let userId = existingUserId;
    if (userId === undefined) {
      userId = newId();
      await pool.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-334 Farmer', 'FARMER', 'ACTIVE')`,
        [userId, randomMobile()],
      );
      created.users.push(userId);
    }
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, kyc_status, application_status)
       VALUES ($1, $2, $3, $4, 'VERIFIED', 'APPROVED')`,
      [farmerId, userId, `TF-334-${farmerId.slice(0, 8)}`, zoneId],
    );
    created.farmers.push(farmerId);
    return {
      userId,
      farmerId,
      token: signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null }),
    };
  }

  async function farmerAdmin(zoneId: string): Promise<Who> {
    const userId = await insertUser(pool, 'ADMIN', 'BR-334 Farmer Admin');
    created.users.push(userId);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id, role_code, zone_id)
       VALUES ($1, (SELECT id FROM roles WHERE code = 'FARMER_ADMIN'), 'FARMER_ADMIN', $2)`,
      [userId, zoneId],
    );
    return {
      userId,
      farmerId: '',
      token: signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId }], farmerId: null, customerId: null }),
    };
  }

  async function listing(farmerId: string): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO produce_listings (id, listing_number, farmer_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status)
       VALUES ($1, $2, $3, $4, 'GRADE_1', $5, $6, $7, 'PENDING_APPROVAL')`,
      [id, `LST-334-${id.slice(0, 8)}`, farmerId, cropId, QUANTITY, ASKING, fairPriceId],
    );
    created.listings.push(id);
    return id;
  }

  const counter = (token: string, listingId: string, body: object = OFFER) =>
    request(app)
      .post(`/v1/admin/listings/${listingId}/counter-offers`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', newId())
      .send(body);

  const accept = (who: Who, listingId: string, offerId: string, key: string = newId()) =>
    request(app)
      .post(`/v1/listings/${listingId}/counter-offers/${offerId}/accept`)
      .set('Authorization', `Bearer ${who.token}`)
      .set('Idempotency-Key', key)
      .send({});

  const approve = (token: string, listingId: string, body: object) =>
    request(app)
      .post(`/v1/admin/listings/${listingId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', newId())
      .send(body);

  /** Everything an accept could write about a listing. */
  async function footprint(listingId: string) {
    const res = await pool.query(
      `SELECT l.status, l.version, l.final_price_per_kg AS price, l.final_quantity_kg AS quantity,
              (SELECT count(*)::int FROM counter_offers WHERE listing_id = l.id) AS offers,
              (SELECT count(*)::int FROM counter_offers WHERE listing_id = l.id AND status = 'PENDING') AS pending,
              (SELECT count(*)::int FROM purchase_orders WHERE listing_id = l.id) AS orders,
              (SELECT count(*)::int FROM audit_log WHERE entity_id = l.id
                  OR entity_id IN (SELECT id FROM counter_offers WHERE listing_id = l.id)
                  OR entity_id IN (SELECT id FROM purchase_orders WHERE listing_id = l.id)) AS audits
         FROM produce_listings l WHERE l.id = $1`,
      [listingId],
    );
    return res.rows[0] as Record<string, unknown>;
  }

  async function orders(listingId: string) {
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      price_per_kg: string;
      quantity_kg: string;
      total_amount: string;
      issued_by: string;
    }>(
      `SELECT id, warehouse_id, price_per_kg::text, quantity_kg::text, total_amount::text, issued_by
         FROM purchase_orders WHERE listing_id = $1`,
      [listingId],
    );
    return res.rows;
  }

  /** BR-335: the terms stored at acceptance. The order itself is raised after the quality check. */
  async function agreed(listingId: string) {
    const res = await pool.query<{ warehouse_id: string; price_per_kg: string; quantity_kg: string; committed_by: string }>(
      `SELECT warehouse_id, price_per_kg::text, quantity_kg::text, committed_by FROM listing_acceptances WHERE listing_id = $1`,
      [listingId],
    );
    expect(await orders(listingId)).toHaveLength(0);
    return res.rows;
  }

  async function setWarehouse(id: string, patch: { isActive?: boolean; deleted?: boolean }): Promise<void> {
    await pool.query(
      `UPDATE warehouses SET is_active = COALESCE($2, is_active), deleted_at = CASE WHEN $3 THEN now() ELSE deleted_at END WHERE id = $1`,
      [id, patch.isActive ?? null, patch.deleted ?? false],
    );
  }

  beforeAll(async () => {
    ready = (await databaseReady('produce_listings')) && (await databaseReady('purchase_orders'));
    if (!ready) return;
    whA = await warehouse();
    whOther = await warehouse();
    zoneA = await zone(whA);
    cropId = await insertCrop(pool);
    adminA = await farmerAdmin(zoneA);
    const price = await pool.query<{ id: string }>(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', '100.00', '2020-01-01', $2) RETURNING id`,
      [cropId, adminA.userId],
    );
    fairPriceId = price.rows[0]!.id;
    farmerA = await farmer(zoneA);
    tohfaUserId = await insertUser(pool, 'ADMIN', 'BR-334 TOHFA Admin');
    created.users.push(tohfaUserId);
    tohfaToken = signAccessToken({ sub: tohfaUserId, roles: [{ code: RoleCode.TOHFA_ADMIN }], farmerId: null, customerId: null });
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

  // -------------------------------------------------------------- the order

  it("BR-334a: accepting a Farmer Admin's offer stores the offer's terms once, for the zone warehouse, and raises no order", async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(adminA.token, id);
    expect(offer.status).toBe(201);

    const res = await accept(farmerA, id, offer.body.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ACCEPTED', finalPricePerKg: OFFER.pricePerKg, finalQuantityKg: OFFER.quantityKg });

    const rows = await agreed(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ warehouse_id: whA, price_per_kg: '70.55', quantity_kg: '80.500' });

    const status = await pool.query<{ status: string }>('SELECT status FROM counter_offers WHERE id = $1', [offer.body.id]);
    expect(status.rows[0]!.status).toBe('ACCEPTED');

    // The admin can no longer approve it: the listing is decided, and the terms stay as agreed.
    expect((await approve(adminA.token, id, {})).status).toBe(409);
    expect(await agreed(id)).toEqual(rows);
  });

  it("BR-334a: accepting a TOHFA Admin's offer also goes to the warehouse of the farmer's zone (D4), never another", async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(tohfaToken, id);
    expect(offer.status).toBe(201);
    expect((await accept(farmerA, id, offer.body.id)).status).toBe(200);
    const rows = await agreed(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.warehouse_id).toBe(whA);
    expect(rows[0]!.warehouse_id).not.toBe(whOther);
  });

  it('BR-334b: the admin whose offer was accepted is stored as issuer of the later order; the audit row names the farmer who accepted', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(adminA.token, id);
    expect((await accept(farmerA, id, offer.body.id)).status).toBe(200);
    const [terms] = await agreed(id);
    expect(terms!.committed_by).toBe(adminA.userId);

    const audit = await pool.query<{ actor_id: string; actor_role: string | null; outcome: string }>(
      `SELECT actor_id, actor_role, outcome FROM audit_log WHERE action_code = 'listing.counter_offer.respond' AND entity_id = $1`,
      [offer.body.id],
    );
    expect(audit.rows).toEqual([{ actor_id: farmerA.userId, actor_role: RoleCode.FARMER, outcome: 'ALLOWED' }]);
  });

  // ---------------------------------------------------------- the warehouse

  it.each(['none', 'inactive', 'deleted'] as const)(
    'BR-334c: sending a counter-offer when the zone warehouse is %s is 422 WAREHOUSE_REQUIRED, for every admin, nothing written',
    async (state) => {
      if (!ready) return;
      let wh: string | null = null;
      if (state !== 'none') {
        wh = await warehouse();
        await setWarehouse(wh, state === 'inactive' ? { isActive: false } : { deleted: true });
      }
      const z = await zone(wh);
      const admin = await farmerAdmin(z);
      const id = await listing((await farmer(z)).farmerId);
      const before = await footprint(id);
      for (const token of [admin.token, tohfaToken]) {
        const res = await counter(token, id);
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('WAREHOUSE_REQUIRED');
      }
      expect(await footprint(id)).toEqual(before);
    },
  );

  it('BR-334c: a farmer with no zone cannot be sent a counter-offer by a TOHFA Admin (422 WAREHOUSE_REQUIRED)', async () => {
    if (!ready) return;
    const id = await listing((await farmer(null)).farmerId);
    const before = await footprint(id);
    const res = await counter(tohfaToken, id);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('WAREHOUSE_REQUIRED');
    expect(await footprint(id)).toEqual(before);
  });

  it.each(['inactive', 'deleted', 'unlinked'] as const)(
    'BR-334d: a zone warehouse that became %s after the offer refuses the accept with 422 WAREHOUSE_REQUIRED, nothing written',
    async (state) => {
      if (!ready) return;
      const wh = await warehouse();
      const z = await zone(wh);
      const admin = await farmerAdmin(z);
      const who = await farmer(z);
      const id = await listing(who.farmerId);
      const offer = await counter(admin.token, id);
      expect(offer.status).toBe(201);

      if (state === 'unlinked') await pool.query('UPDATE zones SET warehouse_id = NULL WHERE id = $1', [z]);
      else await setWarehouse(wh, state === 'inactive' ? { isActive: false } : { deleted: true });

      const before = await footprint(id);
      const res = await accept(who, id, offer.body.id);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('WAREHOUSE_REQUIRED');
      expect(await footprint(id)).toEqual(before);
      expect(before).toMatchObject({ status: 'COUNTER_OFFERED', pending: 1, orders: 0 });
    },
  );

  // ----------------------------------------------- quality counter-offers

  it('BR-334e: a listing that already has a purchase order raises no second one, and the warehouse check does not apply', async () => {
    if (!ready) return;
    // A zone with no warehouse at all: only the quality path can be accepted here.
    const z = await zone(null);
    const admin = await farmerAdmin(z);
    const who = await farmer(z);
    const id = await listing(who.farmerId);
    await pool.query(
      `INSERT INTO purchase_orders (po_number, farmer_id, listing_id, warehouse_id, crop_id, grade, quantity_kg, price_per_kg, total_amount, issued_by)
       VALUES ($1, $2, $3, $4, $5, 'GRADE_1', $6, $7, '9000.00', $8)`,
      [`PO-334-${id.slice(0, 8)}`, who.farmerId, id, whOther, cropId, QUANTITY, ASKING, tohfaUserId],
    );
    await pool.query(`UPDATE produce_listings SET status = 'ACCEPTED' WHERE id = $1`, [id]);
    // The warehouse reopens the negotiation after receipt (goods-receipts module), as COUNTER_OFFERED.
    await pool.query(`UPDATE produce_listings SET status = 'COUNTER_OFFERED' WHERE id = $1`, [id]);

    const offer = await counter(admin.token, id);
    expect(offer.status).toBe(201);
    const res = await accept(who, id, offer.body.id);
    expect(res.status).toBe(200);
    const rows = await orders(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ warehouse_id: whOther, price_per_kg: ASKING });
  });

  // ------------------------------------------------- replay and the response

  it('BR-334f: a replayed accept key returns the first body and stores exactly one acceptance', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(adminA.token, id);
    const key = newId();
    const first = await accept(farmerA, id, offer.body.id, key);
    expect(first.status).toBe(200);
    const again = await accept(farmerA, id, offer.body.id, key);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await agreed(id)).toHaveLength(1);
  });

  it('BR-334f: five parallel accepts with one key store exactly one acceptance', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(adminA.token, id);
    const key = newId();
    const results = await Promise.all(Array.from({ length: 5 }, () => accept(farmerA, id, offer.body.id, key)));
    // The idempotency row serialises them: every caller sees the first result (or a 409 in-flight).
    expect(results.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect(await agreed(id)).toHaveLength(1);
  });

  it('BR-334g: the farmer gets the listing back, with no warehouse, order or admin data added', async () => {
    if (!ready) return;
    const id = await listing(farmerA.farmerId);
    const offer = await counter(adminA.token, id);
    const res = await accept(farmerA, id, offer.body.id);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(LISTING_KEYS);
    expect(res.body.approvedBy).toBeNull();
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(whA);
    expect(text).not.toContain(adminA.userId);
    expect(text).not.toMatch(/token/i);
  });
});
