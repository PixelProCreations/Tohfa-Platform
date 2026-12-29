/**
 * BR-335 — an accepted offer gives the farmer a delivery token; the purchase order is raised only
 * for the kilograms that pass the quality check.
 *
 * Real PostgreSQL through the real app router. Rows are COMMITTED (the routes open their own
 * transactions), so run it against a throwaway / CI database; everything created is removed after.
 */
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, withTransaction } from '../../db/pool.js';
import { eventBus } from '../../events/bus.js';
import { insertCrop, insertUser, randomMobile } from '../../test/dbFixtures.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { counterOffersService } from './counter-offers.service.js';
import { listingAcceptancesService } from './listing-acceptances.service.js';

const ASKING = '40.00';
const HOUR = 3_600_000;

type Json = Record<string, unknown>;
interface Farmer {
  userId: string;
  farmerId: string;
  token: string;
}
interface Admin {
  userId: string;
  token: string;
}

const POINTS = ['APPEARANCE', 'SIZE_UNIFORMITY', 'MOISTURE', 'DAMAGE_PEST', 'FRESHNESS'];

describeIfDatabase('BR-335: delivery token, and an order only for what passes (PostgreSQL, real router)', () => {
  const app = createApp();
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
  let farmer: Farmer;
  let tohfa: Admin;

  async function warehouse(): Promise<string> {
    const id = newId();
    await pool.query(`INSERT INTO warehouses (id, code, name, is_active) VALUES ($1, $2, $3, true)`, [
      id,
      `WH-335-${id.slice(0, 8)}`,
      `BR-335 Warehouse ${id.slice(0, 8)}`,
    ]);
    created.warehouses.push(id);
    return id;
  }

  async function zone(warehouseId: string): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'BR-335 Zone', $3, true)`,
      [id, `ZN-335-${id.slice(0, 8)}`, warehouseId],
    );
    created.zones.push(id);
    return id;
  }

  async function newFarmer(zoneId: string): Promise<Farmer> {
    const userId = newId();
    const farmerId = newId();
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-335 Farmer', 'FARMER', 'ACTIVE')`,
      [userId, randomMobile()],
    );
    created.users.push(userId);
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, kyc_status, application_status)
       VALUES ($1, $2, $3, $4, 'VERIFIED', 'APPROVED')`,
      [farmerId, userId, `TF-335-${farmerId.slice(0, 8)}`, zoneId],
    );
    created.farmers.push(farmerId);
    return {
      userId,
      farmerId,
      token: signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null }),
    };
  }

  async function admin(code: RoleCode, warehouseId?: string): Promise<Admin> {
    const userId = await insertUser(pool, 'ADMIN', `BR-335 ${code}`);
    created.users.push(userId);
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id, role_code, warehouse_id)
       VALUES ($1, (SELECT id FROM roles WHERE code = $2), $2, $3)`,
      [userId, code, warehouseId ?? null],
    );
    const role = warehouseId === undefined ? { code } : { code, warehouseId };
    return { userId, token: signAccessToken({ sub: userId, roles: [role], farmerId: null, customerId: null }) };
  }
  /** A new Sub Warehouse Admin each time, so one test's wrong attempts never lock another's. */
  const keeper = (warehouseId = whA) => admin(RoleCode.SUB_WH_ADMIN, warehouseId);

  async function listing(
    who: Farmer = farmer,
    opts: { quantityKg?: string; availableFrom?: string | null; status?: string } = {},
  ): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO produce_listings
         (id, listing_number, farmer_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status, available_from)
       VALUES ($1, $2, $3, $4, 'GRADE_1', $5, $6, $7, $8::listing_status, $9::date)`,
      [
        id,
        `LST-335-${id.slice(0, 8)}`,
        who.farmerId,
        cropId,
        opts.quantityKg ?? '100.000',
        ASKING,
        fairPriceId,
        opts.status ?? 'PENDING_APPROVAL',
        opts.availableFrom ?? null,
      ],
    );
    created.listings.push(id);
    return id;
  }

  const post = (token: string, path: string, body: object, key: string = newId()) =>
    request(app).post(`/v1${path}`).set('Authorization', `Bearer ${token}`).set('Idempotency-Key', key).send(body);
  const get = (token: string, path: string) => request(app).get(`/v1${path}`).set('Authorization', `Bearer ${token}`);

  const approve = (id: string, warehouseId = whA) => post(tohfa.token, `/admin/listings/${id}/approve`, { warehouseId });
  const mine = async (id: string, who: Farmer = farmer) => {
    const res = await get(who.token, `/listings/${id}`);
    expect(res.status).toBe(200);
    return res.body as Json & { status: string; delivery: Json | null };
  };
  const tokenOf = async (id: string, who: Farmer = farmer): Promise<string> => {
    const token = (await mine(id, who)).delivery?.['token'];
    expect(token).toMatch(/^\d{6}$/);
    return token as string;
  };
  /** An approved listing and its token. */
  async function accepted(opts: Parameters<typeof listing>[1] = {}, warehouseId = whA) {
    const id = await listing(farmer, opts);
    expect((await approve(id, warehouseId)).status).toBe(200);
    return { id, token: await tokenOf(id) };
  }
  const wrong = (token: string) => String((Number(token) + 1) % 1_000_000).padStart(6, '0');

  const lookup = (who: Admin, token: string, extra: object = {}) =>
    post(who.token, '/admin/goods-receipts/token-lookup', { token, ...extra });
  const receive = (who: Admin, listingId: string, deliveryToken: string, body: object = {}, key?: string) =>
    post(who.token, '/admin/goods-receipts', { listingId, deliveryToken, warehouseId: whA, grossQtyKg: '100.000', ...body }, key);

  const check = (who: Admin, receiptId: string, acceptedQtyKg: string, rejectedQtyKg: string, extra: object = {}, key?: string) => {
    const outcome =
      Number(acceptedQtyKg) === 0 ? 'REJECTED' : Number(rejectedQtyKg) === 0 ? 'ACCEPTED' : 'PARTIALLY_ACCEPTED';
    return post(
      who.token,
      `/admin/goods-receipts/${receiptId}/quality-check`,
      {
        assignedGrade: 'GRADE_1',
        outcome,
        acceptedQtyKg,
        rejectedQtyKg,
        ...(Number(rejectedQtyKg) > 0 ? { rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'SECRET-NOTE' } : {}),
        items: POINTS.map((parameter) => ({ parameter, passed: true, score: 8 })),
        ...extra,
      },
      key,
    );
  };
  /** An approved listing, delivered and waiting for its check. */
  async function delivered(grossQtyKg = '100.000', opts: Parameters<typeof listing>[1] = {}) {
    const who = await keeper();
    const lot = await accepted(opts);
    const res = await receive(who, lot.id, lot.token, { grossQtyKg });
    expect(res.status).toBe(201);
    return { ...lot, who, receiptId: res.body.id as string };
  }

  const rows = async <T extends object = Json>(sql: string, params: unknown[]): Promise<T[]> =>
    (await pool.query(sql, params)).rows as T[];
  const orders = (listingId: string) =>
    rows<{ id: string; quantity_kg: string; price_per_kg: string; total_amount: string; status: string; issued_by: string; warehouse_id: string }>(
      `SELECT id, quantity_kg::text, price_per_kg::text, total_amount::text, status, issued_by, warehouse_id
         FROM purchase_orders WHERE listing_id = $1`,
      [listingId],
    );
  const receipts = (listingId: string) =>
    rows<{ id: string; status: string; purchase_order_id: string | null; accepted_qty_kg: string; rejected_qty_kg: string }>(
      `SELECT id, status, purchase_order_id, accepted_qty_kg::text, rejected_qty_kg::text FROM goods_receipts WHERE listing_id = $1`,
      [listingId],
    );
  const batches = (receiptId: string) =>
    rows<{ qty_received: string; cost_per_kg: string }>(
      `SELECT qty_received::text, cost_per_kg::text FROM inventory_batches WHERE goods_receipt_id = $1`,
      [receiptId],
    );
  const listingRow = async (id: string) =>
    (await rows<{ status: string; rejection_reason_code: string | null; rejection_reason: string | null }>(
      `SELECT status, rejection_reason_code, rejection_reason FROM produce_listings WHERE id = $1`,
      [id],
    ))[0]!;
  const acceptance = async (id: string) =>
    (await rows<Json & { token_status: string; expires_at: Date; accepted_at: Date }>(
      `SELECT * FROM listing_acceptances WHERE listing_id = $1`,
      [id],
    ))[0];
  const setExpiry = (id: string, at: Date) =>
    pool.query(`UPDATE listing_acceptances SET expires_at = $2 WHERE listing_id = $1`, [id, at]);

  beforeAll(async () => {
    // Fail loudly, never pass quietly, when the migration is missing.
    expect(await databaseReady('listing_acceptances')).toBe(true);
    whA = await warehouse();
    whB = await warehouse();
    zoneA = await zone(whA);
    cropId = await insertCrop(pool);
    tohfa = await admin(RoleCode.TOHFA_ADMIN);
    fairPriceId = (
      await rows<{ id: string }>(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', '100.00', '2020-01-01', $2) RETURNING id`,
        [cropId, tohfa.userId],
      )
    )[0]!.id;
    farmer = await newFarmer(zoneA);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await withTransaction(async (tx) => {
      // Append-only tables and FKs: the only way to remove committed fixtures.
      await tx.query('SET LOCAL session_replication_role = replica');
      const wh = [created.warehouses];
      await tx.query(`DELETE FROM allocations WHERE batch_id IN (SELECT id FROM inventory_batches WHERE warehouse_id = ANY($1::uuid[]))`, wh);
      await tx.query(`DELETE FROM stock_ledger WHERE warehouse_id = ANY($1::uuid[])`, wh);
      await tx.query(`DELETE FROM inventory_batches WHERE warehouse_id = ANY($1::uuid[])`, wh);
      await tx.query(`DELETE FROM quality_check_items WHERE quality_check_id IN (SELECT id FROM quality_checks WHERE warehouse_id = ANY($1::uuid[]))`, wh);
      await tx.query(`DELETE FROM quality_checks WHERE warehouse_id = ANY($1::uuid[])`, wh);
      await tx.query(`DELETE FROM counter_offers WHERE listing_id = ANY($1::uuid[])`, [created.listings]);
      await tx.query(`DELETE FROM goods_receipts WHERE warehouse_id = ANY($1::uuid[])`, wh);
      await tx.query(`DELETE FROM purchase_orders WHERE warehouse_id = ANY($1::uuid[])`, wh);
      for (const table of ['listing_acceptances', 'listing_routing']) {
        await tx.query(`DELETE FROM ${table} WHERE listing_id = ANY($1::uuid[])`, [created.listings]);
      }
      await tx.query('DELETE FROM produce_listings WHERE crop_id = $1', [cropId]);
      await tx.query('DELETE FROM farm_crops WHERE crop_id = $1', [cropId]);
      await tx.query('DELETE FROM fair_prices WHERE crop_id = $1', [cropId]);
      await tx.query('DELETE FROM crop_master WHERE id = $1', [cropId]);
      await tx.query('DELETE FROM farmers WHERE id = ANY($1::uuid[])', [created.farmers]);
      for (const [table, column] of [
        ['notifications', 'user_id'],
        ['delivery_token_attempts', 'user_id'],
        ['idempotency_keys', 'actor_user_id'],
        ['user_roles', 'user_id'],
        ['users', 'id'],
      ]) {
        await tx.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [created.users]);
      }
      await tx.query('DELETE FROM zones WHERE id = ANY($1::uuid[])', [created.zones]);
      await tx.query('DELETE FROM warehouses WHERE id = ANY($1::uuid[])', [created.warehouses]);
    });
  });

  // ------------------------------------------------------------- acceptance

  it('BR-335a: approving raises no order and stores the agreed terms and warehouse', async () => {
    const id = await listing();
    const res = await approve(id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ purchaseOrderId: null, purchaseOrder: null, listing: { status: 'ACCEPTED' } });
    expect(await orders(id)).toEqual([]);
    expect(await acceptance(id)).toMatchObject({
      warehouse_id: whA,
      quantity_kg: '100.000',
      price_per_kg: ASKING,
      committed_by: tohfa.userId,
      token_status: 'OPEN',
    });
  });

  it("BR-335a: accepting an admin's offer raises no order, stores the offer's terms, the zone warehouse and the offering admin", async () => {
    const id = await listing();
    const offer = await post(tohfa.token, `/admin/listings/${id}/counter-offers`, { pricePerKg: '35.50', quantityKg: '80.000' });
    expect(offer.status).toBe(201);
    const key = newId();
    const path = `/listings/${id}/counter-offers/${offer.body.id as string}/accept`;
    const first = await post(farmer.token, path, {}, key);
    expect(first.status).toBe(200);
    expect((await post(farmer.token, path, {}, key)).body).toEqual(first.body);
    expect(await orders(id)).toEqual([]);
    expect(await acceptance(id)).toMatchObject({
      warehouse_id: whA,
      quantity_kg: '80.000',
      price_per_kg: '35.50',
      committed_by: tohfa.userId,
    });
  });

  // ------------------------------------------------------------------ token

  it('BR-335b: only the owning farmer reads the token, and it is stored and sent nowhere', async () => {
    const publish = vi.spyOn(eventBus, 'publish');
    const id = await listing();
    const approved = await approve(id);
    const detail = await mine(id);
    const token = await tokenOf(id);
    expect(detail.delivery).toMatchObject({
      status: 'AWAITING_DELIVERY',
      warehouseName: `BR-335 Warehouse ${whA.slice(0, 8)}`,
      agreedQuantityKg: '100.000',
      agreedPricePerKg: ASKING,
    });
    const stranger = await newFarmer(zoneA);
    const other = await get(stranger.token, `/listings/${id}`);
    expect(other.status).toBe(404);
    expect((await get(farmer.token, `/listings/${id}`)).headers['cache-control']).toBe('no-store');

    const who = await keeper();
    const found = await lookup(who, token);
    const received = await receive(who, id, token);
    expect(received.status).toBe(201);

    const holds = (value: unknown) => new RegExp(`(?<![0-9])${token}(?![0-9])`).test(JSON.stringify(value));
    for (const res of [
      approved,
      found,
      received,
      await get(farmer.token, '/listings?limit=100'),
      await get(tohfa.token, `/admin/listings/${id}`),
      await get(tohfa.token, '/admin/listings?limit=100'),
      await get(who.token, `/admin/goods-receipts/${received.body.id as string}`),
    ]) {
      expect(res.status).toBeLessThan(300);
      expect(holds(res.body)).toBe(false);
    }
    const users = [created.users];
    expect(holds(await rows(`SELECT "before", "after" FROM audit_log WHERE actor_id = ANY($1::uuid[])`, users))).toBe(false);
    expect(holds(await rows(`SELECT * FROM idempotency_keys WHERE actor_user_id = ANY($1::uuid[])`, users))).toBe(false);
    expect(holds(await rows(`SELECT * FROM listing_acceptances WHERE listing_id = $1`, [id]))).toBe(false);
    expect(holds(publish.mock.calls)).toBe(false);
  });

  it('BR-335b: open tokens of one warehouse are unique', async () => {
    const ids = await Promise.all(Array.from({ length: 6 }, () => accepted()));
    expect(new Set(ids.map((l) => l.token)).size).toBe(6);
  });

  // ----------------------------------------------------------------- lookup

  it('BR-335c: lookup returns what the receiving screen needs, and every bad token gets one identical answer', async () => {
    const { id, token } = await accepted();
    const res = await lookup(await keeper(), token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      listingId: id,
      warehouseId: whA,
      cropId,
      grade: 'GRADE_1',
      agreedQuantityKg: '100.000',
      agreedPricePerKg: ASKING,
      farmerName: 'BR-335 Farmer',
    });

    const used = await delivered();
    const expired = await accepted();
    await setExpiry(expired.id, new Date(Date.now() - 1000));
    const closed = await accepted();
    await pool.query(`UPDATE produce_listings SET status = 'CANCELLED' WHERE id = $1`, [closed.id]);
    const elsewhere = await accepted({}, whB);
    const answers = [];
    for (const bad of [wrong(token), used.token, expired.token, closed.token, elsewhere.token]) {
      const { status, body } = await lookup(await keeper(), bad);
      const { traceId: _traceId, instance: _instance, ...problem } = body as Json;
      answers.push(JSON.stringify({ status, problem }));
    }
    expect(JSON.parse(answers[0]!)).toMatchObject({ status: 422, problem: { code: 'OTP_INVALID' } });
    expect(new Set(answers).size).toBe(1);
  });

  it('BR-335c: a warehouse outside the scope is 404, and a role without the permission is 403', async () => {
    const { token } = await accepted();
    expect((await lookup(await keeper(), token, { warehouseId: whB })).status).toBe(404);
    expect((await post(farmer.token, '/admin/goods-receipts/token-lookup', { token })).status).toBe(403);
  });

  it('BR-335d: wrong tokens lock the admin, the right one included; another admin is not locked; the lock ends', async () => {
    const { id, token } = await accepted();
    const who = await keeper();
    expect((await lookup(who, wrong(token))).status).toBe(422);
    // A correct lookup does not reset the count, and a wrong receipt counts too.
    expect((await lookup(who, token)).status).toBe(200);
    expect((await receive(who, id, wrong(token))).status).toBe(422);
    expect((await lookup(who, wrong(token))).status).toBe(422);
    const locked = await lookup(who, token);
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('OTP_LOCKED');
    expect((await receive(who, id, token)).status).toBe(429);
    expect(await receipts(id)).toEqual([]);
    expect((await lookup(await keeper(), token)).status).toBe(200);

    await pool.query(`UPDATE delivery_token_attempts SET last_failed_at = now() - interval '1 day' WHERE user_id = $1`, [who.userId]);
    expect((await receive(who, id, token)).status).toBe(201);
    expect(await rows(`SELECT 1 FROM delivery_token_attempts WHERE user_id = $1 AND failed_count > 0`, [who.userId])).toEqual([]);
  });

  it('BR-335d: parallel guesses cannot exceed the limit', async () => {
    const { token } = await accepted();
    const who = await keeper();
    const guesses = Array.from({ length: 10 }, (_, i) => String((Number(token) + 1 + i) % 1_000_000).padStart(6, '0'));
    const statuses = (await Promise.all(guesses.map((g) => lookup(who, g)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 422)).toHaveLength(3);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
  });

  // --------------------------------------------------------------- delivery

  it('BR-335e: a delivery is recorded with no order; a replay returns it; the token is used up', async () => {
    const { id, token } = await accepted();
    const who = await keeper();
    const key = newId();
    const first = await receive(who, id, token, {}, key);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ purchaseOrderId: null, listingId: id, status: 'AWAITING_QC', shortfallQtyKg: null });
    const again = await receive(who, id, token, {}, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect((await receive(who, id, token)).status).toBe(422);
    expect(await receipts(id)).toHaveLength(1);
    expect(await orders(id)).toEqual([]);
    expect(await acceptance(id)).toMatchObject({ token_status: 'USED', used_by: who.userId });
    expect((await mine(id)).delivery).toMatchObject({ status: 'DELIVERED', token: null, receivedQtyKg: '100.000' });
  });

  it('BR-335e: two receipts at once make one', async () => {
    const { id, token } = await accepted();
    const [a, b] = [await keeper(), await keeper()];
    const statuses = (await Promise.all([receive(a, id, token), receive(b, id, token)])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 422]);
    expect(await receipts(id)).toHaveLength(1);
  });

  it('BR-335e: the request names an order or a listing with its token, never both or half', async () => {
    const { id, token } = await accepted();
    const who = await keeper();
    const base = { warehouseId: whA, grossQtyKg: '100.000' };
    for (const body of [
      base,
      { ...base, listingId: id },
      { ...base, deliveryToken: token },
      { ...base, listingId: id, deliveryToken: token, purchaseOrderId: newId() },
    ]) {
      expect((await post(who.token, '/admin/goods-receipts', body)).status).toBe(422);
    }
    // A right token for another listing is a wrong token.
    const other = await accepted();
    expect((await receive(who, other.id, token)).status).toBe(422);
    expect(await receipts(id)).toEqual([]);
  });

  it('BR-335f: a short delivery needs its reason, records it, and is final', async () => {
    const { id, token } = await accepted();
    const who = await keeper();
    const refused = await receive(who, id, token, { grossQtyKg: '60.000' });
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('VALIDATION_FAILED');
    expect(await acceptance(id)).toMatchObject({ token_status: 'OPEN' });
    const res = await receive(who, id, token, { grossQtyKg: '60.000', shortfallReason: 'PARTIAL_HARVEST' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ shortfallQtyKg: '40.000', shortfallReason: 'PARTIAL_HARVEST' });
    expect((await check(who, res.body.id as string, '60.000', '0')).status).toBe(201);
    expect(await orders(id)).toMatchObject([{ quantity_kg: '60.000', status: 'RECEIVED' }]);
    expect((await listingRow(id)).status).toBe('FULFILLED');
  });

  it('BR-335g: an order raised before this rule is received and checked as before', async () => {
    const id = await listing(farmer, { status: 'ACCEPTED' });
    const [po] = await rows<{ id: string }>(
      `INSERT INTO purchase_orders (po_number, farmer_id, listing_id, warehouse_id, crop_id, grade, quantity_kg, price_per_kg, total_amount, issued_by)
       VALUES ($1, $2, $3, $4, $5, 'GRADE_1', '100.000', $6, '4000.00', $7) RETURNING id`,
      [`PO-335-${id.slice(0, 8)}`, farmer.farmerId, id, whA, cropId, ASKING, tohfa.userId],
    );
    const who = await keeper();
    const res = await post(who.token, '/admin/goods-receipts', {
      purchaseOrderId: po!.id,
      warehouseId: whA,
      grossQtyKg: '50.000',
      shortfallReason: 'PARTIAL_HARVEST',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ purchaseOrderId: po!.id });
    // The old path still allows accepted + rejected below the received quantity.
    expect((await check(who, res.body.id as string, '40.000', '0')).status).toBe(201);
    expect(await orders(id)).toMatchObject([{ id: po!.id, quantity_kg: '100.000', status: 'PARTIALLY_RECEIVED' }]);
    expect((await listingRow(id)).status).toBe('ACCEPTED');
    expect((await mine(id)).delivery).toBeNull();
  });

  // ---------------------------------------------------------- quality check

  it('BR-335h: 100 delivered, 80 passed: an order for 80 at the agreed price, linked, stocked and payable', async () => {
    const publish = vi.spyOn(eventBus, 'publish');
    const lot = await delivered();
    const key = newId();
    const res = await check(lot.who, lot.receiptId, '80.000', '20.000', {}, key);
    expect(res.status).toBe(201);
    expect(res.body.purchaseOrder).toMatchObject({ quantityKg: '80.000', pricePerKg: ASKING, status: 'RECEIVED' });
    expect((await check(lot.who, lot.receiptId, '80.000', '20.000', {}, key)).body).toEqual(res.body);

    const [po, ...rest] = await orders(lot.id);
    expect(rest).toEqual([]);
    expect(po).toMatchObject({
      quantity_kg: '80.000',
      price_per_kg: ASKING,
      total_amount: '3200.00',
      status: 'RECEIVED',
      issued_by: tohfa.userId,
      warehouse_id: whA,
    });
    expect(await receipts(lot.id)).toEqual([
      { id: lot.receiptId, status: 'PARTIALLY_ACCEPTED', purchase_order_id: po!.id, accepted_qty_kg: '80.000', rejected_qty_kg: '20.000' },
    ]);
    expect(await batches(lot.receiptId)).toEqual([{ qty_received: '80.000', cost_per_kg: ASKING }]);
    expect((await listingRow(lot.id)).status).toBe('FULFILLED');

    const detail = await mine(lot.id);
    expect(detail.delivery).toMatchObject({
      status: 'CHECKED',
      token: null,
      passedQtyKg: '80.000',
      rejectedQtyKg: '20.000',
      rejectionReasonCode: 'PHYSICAL_DAMAGE',
    });
    expect(JSON.stringify(detail)).not.toContain('SECRET-NOTE');
    expect(publish).toHaveBeenCalledWith(
      'listing.quality_rejected',
      expect.objectContaining({ userId: farmer.userId, listingId: lot.id, passedKg: '80.000', rejectedKg: '20.000', reasonCode: 'PHYSICAL_DAMAGE' }),
    );
    expect(JSON.stringify(publish.mock.calls)).not.toContain('SECRET-NOTE');

    const dues = await get(tohfa.token, `/admin/payout-dues?farmerId=${farmer.farmerId}`);
    expect(dues.status).toBe(200);
    expect(JSON.stringify(dues.body)).toContain(po!.id);
  });

  it.each([
    ['less than received', '80.000', '10.000', {}],
    ['a rejected quantity without a reason code', '80.000', '20.000', { rejectionReasonCode: undefined }],
    ['an outcome that does not match', '80.000', '20.000', { outcome: 'ACCEPTED' }],
    ['accepted goods at grade REJECT', '100.000', '0', { assignedGrade: 'REJECT' }],
  ])('BR-335i: a check with %s is 422 and writes nothing', async (_name, pass, fail, extra) => {
    const lot = await delivered();
    const res = await check(lot.who, lot.receiptId, pass, fail, extra);
    expect(res.status).toBe(422);
    expect(await orders(lot.id)).toEqual([]);
    expect(await receipts(lot.id)).toMatchObject([{ status: 'AWAITING_QC', purchase_order_id: null }]);
    expect(await rows('SELECT 1 FROM quality_checks WHERE goods_receipt_id = $1', [lot.receiptId])).toEqual([]);
  });

  it('BR-335j: everything rejected: no order, no batch, no payout, and the listing is closed with the reason', async () => {
    const lot = await delivered();
    const res = await check(lot.who, lot.receiptId, '0', '100.000');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ batch: null, purchaseOrder: null });
    expect(await orders(lot.id)).toEqual([]);
    expect(await batches(lot.receiptId)).toEqual([]);
    expect(await receipts(lot.id)).toMatchObject([{ status: 'REJECTED', purchase_order_id: null }]);
    expect(await listingRow(lot.id)).toEqual({
      status: 'REJECTED',
      rejection_reason_code: 'PHYSICAL_DAMAGE',
      rejection_reason: 'PHYSICAL_DAMAGE',
    });
    expect((await mine(lot.id)).delivery).toMatchObject({ status: 'CHECKED', passedQtyKg: '0.000', rejectedQtyKg: '100.000' });
    const dues = await get(tohfa.token, `/admin/payout-dues?farmerId=${farmer.farmerId}`);
    expect(JSON.stringify(dues.body)).not.toContain(lot.receiptId);
  });

  // -------------------------------------------------- quality counter-offer

  async function offered(price = '30.00') {
    const lot = await delivered();
    const res = await check(lot.who, lot.receiptId, '80.000', '20.000', { counterOffer: { pricePerKg: price } });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ batch: null, purchaseOrder: null, counterOffer: { pricePerKg: price, quantityKg: '80.000' } });
    expect(await orders(lot.id)).toEqual([]);
    expect((await listingRow(lot.id)).status).toBe('COUNTER_OFFERED');
    expect(await receipts(lot.id)).toMatchObject([{ status: 'COUNTER_OFFERED', accepted_qty_kg: '80.000' }]);
    return { ...lot, offerId: res.body.counterOffer.id as string };
  }
  async function expectSettled(lot: { id: string; receiptId: string }, price: string) {
    const [po, ...rest] = await orders(lot.id);
    expect(rest).toEqual([]);
    expect(po).toMatchObject({ quantity_kg: '80.000', price_per_kg: price, status: 'RECEIVED' });
    expect(await receipts(lot.id)).toMatchObject([{ status: 'PARTIALLY_ACCEPTED', purchase_order_id: po!.id }]);
    expect(await batches(lot.receiptId)).toEqual([{ qty_received: '80.000', cost_per_kg: price }]);
    expect((await listingRow(lot.id)).status).toBe('FULFILLED');
  }

  it('BR-335k: the order is raised when the farmer accepts the quality offer, at the new price, for the accepted kg', async () => {
    const lot = await offered();
    const key = newId();
    const path = `/listings/${lot.id}/counter-offers/${lot.offerId}/accept`;
    expect((await post(farmer.token, path, {}, key)).status).toBe(200);
    expect((await post(farmer.token, path, {}, key)).status).toBe(200);
    await expectSettled(lot, '30.00');
  });

  it('BR-335k: a refusal raises no order and keeps the listing accepted; another round can be sent and accepted', async () => {
    const lot = await offered();
    expect((await post(farmer.token, `/listings/${lot.id}/counter-offers/${lot.offerId}/reject`, {})).status).toBe(200);
    expect((await listingRow(lot.id)).status).toBe('ACCEPTED');
    expect(await orders(lot.id)).toEqual([]);
    const path = `/admin/goods-receipts/${lot.receiptId}/counter-offer`;
    expect((await post(lot.who.token, path, { pricePerKg: '33.00', quantityKg: '70.000' })).status).toBe(422);
    const next = await post(lot.who.token, path, { pricePerKg: '33.00', quantityKg: '80.000' });
    expect(next.status).toBe(201);
    expect((await post(farmer.token, `/listings/${lot.id}/counter-offers/${next.body.id as string}/accept`, {})).status).toBe(200);
    await expectSettled(lot, '33.00');
  });

  it("BR-335k: approving the farmer's counter on a delivered lot closes it at the farmer's price", async () => {
    const lot = await offered();
    const path = `/listings/${lot.id}/counter-offers/${lot.offerId}/counter`;
    expect((await post(farmer.token, path, { pricePerKg: '36.00', quantityKg: '100.000' })).status).toBe(422);
    expect((await post(farmer.token, path, { pricePerKg: '36.00', quantityKg: '80.000' })).status).toBe(201);
    const res = await approve(lot.id);
    expect(res.status).toBe(200);
    expect(res.body.purchaseOrder).toMatchObject({ quantityKg: '80.000', pricePerKg: '36.00' });
    await expectSettled(lot, '36.00');
  });

  it('BR-335k: a lot waiting for its check takes no separate counter-offer', async () => {
    const lot = await delivered();
    const res = await post(lot.who.token, `/admin/goods-receipts/${lot.receiptId}/counter-offer`, { pricePerKg: '30.00', quantityKg: '100.000' });
    expect(res.status).toBe(409);
    expect((await listingRow(lot.id)).status).toBe('ACCEPTED');
  });

  // ------------------------- the price was refused (owner decision 23 Dec 2026)

  const buy = (who: Admin, receiptId: string, key?: string) =>
    post(who.token, `/admin/goods-receipts/${receiptId}/buy-at-agreed-price`, {}, key);
  const giveBack = (who: Admin, receiptId: string, body: object = { reasonCode: 'BELOW_GRADE', note: 'SECRET-NOTE' }, key?: string) =>
    post(who.token, `/admin/goods-receipts/${receiptId}/return-to-farmer`, body, key);
  const offerAgain = (who: Admin, receiptId: string) =>
    post(who.token, `/admin/goods-receipts/${receiptId}/counter-offer`, { pricePerKg: '33.00', quantityKg: '80.000' });
  async function refused() {
    const lot = await offered();
    expect((await post(farmer.token, `/listings/${lot.id}/counter-offers/${lot.offerId}/reject`, {})).status).toBe(200);
    return lot;
  }
  async function lapsed() {
    const lot = await offered();
    await pool.query(`UPDATE counter_offers SET created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour' WHERE id = $1`, [lot.offerId]);
    await counterOffersService.sweepExpiredOffers();
    expect((await listingRow(lot.id)).status).toBe('ACCEPTED');
    return lot;
  }
  const duesText = async () => JSON.stringify((await get(tohfa.token, `/admin/payout-dues?farmerId=${farmer.farmerId}`)).body);
  async function expectReturned(lot: { id: string; receiptId: string }) {
    expect(await orders(lot.id)).toEqual([]);
    expect(await batches(lot.receiptId)).toEqual([]);
    expect(await receipts(lot.id)).toMatchObject([
      { status: 'REJECTED', purchase_order_id: null, accepted_qty_kg: '0.000', rejected_qty_kg: '100.000' },
    ]);
    expect((await listingRow(lot.id)).status).toBe('REJECTED');
  }

  it.each([
    ['a refusal', refused],
    ['a lapse', lapsed],
  ])('BR-335o: after %s the admin buys the accepted kg at the originally agreed price, once', async (_name, end) => {
    const lot = await end();
    const key = newId();
    const first = await buy(lot.who, lot.receiptId, key);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ quantityKg: '80.000', pricePerKg: ASKING, status: 'RECEIVED' });
    const replay = await buy(lot.who, lot.receiptId, key);
    expect([replay.status, replay.body]).toEqual([200, first.body]);
    await expectSettled(lot, ASKING);
    // The admin who committed to the price, as after a passed check; the audit row names who bought.
    expect((await orders(lot.id))[0]!.issued_by).toBe(tohfa.userId);
    expect(await duesText()).toContain(first.body.id as string);
    expect(
      await rows(`SELECT actor_id, action_code FROM audit_log WHERE entity_id = $1 AND action_code = 'inventory.goods_receipt.buy_at_agreed_price'`, [lot.receiptId]),
    ).toEqual([{ actor_id: lot.who.userId, action_code: 'inventory.goods_receipt.buy_at_agreed_price' }]);
    expect((await mine(lot.id)).delivery).toMatchObject({ status: 'CHECKED', passedQtyKg: '80.000', returnReasonCode: null });
  });

  it.each([
    ['a refusal', refused],
    ['a lapse', lapsed],
  ])('BR-335p: after %s the goods are returned with a reason: nothing bought, receipt and listing closed, farmer told', async (_name, end) => {
    const lot = await end();
    const publish = vi.spyOn(eventBus, 'publish');
    const key = newId();
    const first = await giveBack(lot.who, lot.receiptId, undefined, key);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ id: lot.receiptId, status: 'REJECTED', purchaseOrderId: null, batchId: null });
    const replay = await giveBack(lot.who, lot.receiptId, undefined, key);
    expect([replay.status, replay.body.id]).toEqual([200, lot.receiptId]);
    await expectReturned(lot);
    expect(await listingRow(lot.id)).toMatchObject({ rejection_reason_code: 'BELOW_GRADE', rejection_reason: 'BELOW_GRADE' });

    const detail = await mine(lot.id);
    expect(detail.status).toBe('REJECTED');
    // What passed stays what passed; the reason of the 20 kg stays the check's.
    expect(detail.delivery).toMatchObject({
      status: 'RETURNED',
      passedQtyKg: '80.000',
      rejectedQtyKg: '20.000',
      rejectionReasonCode: 'PHYSICAL_DAMAGE',
      returnReasonCode: 'BELOW_GRADE',
    });
    expect(JSON.stringify(detail)).not.toContain('SECRET-NOTE');

    const notices = publish.mock.calls.filter(([name]) => name === 'listing.goods_returned');
    expect(notices).toEqual([
      ['listing.goods_returned', { userId: farmer.userId, listingId: lot.id, produceName: expect.any(String), reasonCode: 'BELOW_GRADE' }],
    ]);
    expect(await duesText()).not.toContain(lot.receiptId);
    const audit = await rows<{ actor_id: string; after: Json }>(
      `SELECT actor_id, after FROM audit_log WHERE entity_id = $1 AND action_code = 'inventory.goods_receipt.return_to_farmer'`,
      [lot.receiptId],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: lot.who.userId, after: { reasonCode: 'BELOW_GRADE', listingStatus: 'REJECTED' } });
  });

  it('BR-335p: a return without a known reason is 422 and changes nothing', async () => {
    const lot = await refused();
    for (const body of [{}, { note: 'because' }, { reasonCode: 'WHATEVER' }]) {
      expect((await giveBack(lot.who, lot.receiptId, body)).status).toBe(422);
    }
    expect(await receipts(lot.id)).toMatchObject([{ status: 'COUNTER_OFFERED' }]);
    expect((await listingRow(lot.id)).status).toBe('ACCEPTED');
  });

  it('BR-335p: the notice reaches the farmer in the app, in English and Tamil', async () => {
    const templates = await rows<{ locale: string; body_template: string }>(
      `SELECT locale, body_template FROM notification_templates WHERE code = 'LISTING_GOODS_RETURNED' AND channel = 'IN_APP' AND is_active ORDER BY locale`,
      [],
    );
    expect(templates.map((row) => row.locale)).toEqual(['en', 'ta']);
    for (const { body_template } of templates) expect(body_template).toContain('{{produceName}}');
  });

  it('BR-335q: once one choice is made the others are 409 and change nothing', async () => {
    const refuse = async (lot: Awaited<ReturnType<typeof refused>>, calls: ((who: Admin, id: string) => PromiseLike<{ status: number }>)[]) => {
      for (const call of calls) expect((await call(lot.who, lot.receiptId)).status).toBe(409);
    };
    const bought = await refused();
    expect((await buy(bought.who, bought.receiptId)).status).toBe(200);
    await refuse(bought, [buy, giveBack, offerAgain]);
    await expectSettled(bought, ASKING);

    const returned = await refused();
    expect((await giveBack(returned.who, returned.receiptId)).status).toBe(200);
    await refuse(returned, [buy, giveBack, offerAgain]);
    await expectReturned(returned);

    const again = await refused();
    const next = await offerAgain(again.who, again.receiptId);
    expect(next.status).toBe(201);
    await refuse(again, [buy, giveBack, offerAgain]);
    // The farmer still answers it.
    expect((await post(farmer.token, `/listings/${again.id}/counter-offers/${next.body.id as string}/accept`, {})).status).toBe(200);
    await expectSettled(again, '33.00');
  });

  it('BR-335t: the receipt says when a choice is waiting, what was agreed and offered, and whether another offer is possible', async () => {
    const decision = async (lot: { who: Admin; receiptId: string }) =>
      (await get(lot.who.token, `/admin/goods-receipts/${lot.receiptId}`)).body.priceDecision as unknown;
    const waiting = await offered();
    expect(await decision(waiting)).toBeNull();
    const old = await lapsed();
    expect(await decision(old)).toEqual({ agreedPricePerKg: ASKING, offeredPricePerKg: '30.00', lastOffer: 'LAPSED', canOfferAgain: true });
    const lot = await refused();
    expect(await decision(lot)).toMatchObject({ lastOffer: 'REJECTED', canOfferAgain: true });
    // Use every round (BR-11): the offer is then refused, the other two choices are not.
    for (;;) {
      const next = await offerAgain(lot.who, lot.receiptId);
      if (next.status !== 201) {
        expect(next.body.code).toBe('COUNTER_LIMIT_REACHED');
        break;
      }
      expect((await post(farmer.token, `/listings/${lot.id}/counter-offers/${next.body.id as string}/reject`, {})).status).toBe(200);
    }
    expect(await decision(lot)).toMatchObject({ lastOffer: 'REJECTED', offeredPricePerKg: '33.00', canOfferAgain: false });
    expect((await giveBack(lot.who, lot.receiptId)).status).toBe(200);
    expect(await decision(lot)).toBeNull();
  });

  it('BR-335q: there is nothing to choose before the check, before the answer, or on a settled delivery', async () => {
    const unchecked = await delivered();
    const waiting = await offered();
    const passed = await delivered();
    expect((await check(passed.who, passed.receiptId, '80.000', '20.000')).status).toBe(201);
    for (const lot of [unchecked, waiting, passed]) {
      for (const call of [buy, giveBack]) {
        const res = await call(lot.who, lot.receiptId);
        expect([res.status, res.body.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
      }
    }
    expect(await orders(unchecked.id)).toEqual([]);
    expect(await orders(waiting.id)).toEqual([]);
    expect(await orders(passed.id)).toHaveLength(1);
  });

  it('BR-335r: parallel choices make one result', async () => {
    const twice = await refused();
    const buys = await Promise.all([buy(twice.who, twice.receiptId), buy(twice.who, twice.receiptId), buy(twice.who, twice.receiptId)]);
    expect(buys.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    await expectSettled(twice, ASKING);

    for (let i = 0; i < 4; i += 1) {
      const lot = await refused();
      const [bought, returned, offer] = await Promise.all([
        buy(lot.who, lot.receiptId),
        giveBack(lot.who, lot.receiptId),
        offerAgain(lot.who, lot.receiptId),
      ]);
      expect([bought.status, returned.status, offer.status].filter((code) => code < 300)).toHaveLength(1);
      expect([bought.status, returned.status, offer.status].filter((code) => code === 409 || code === 404)).toHaveLength(2);
      if (bought.status === 200) await expectSettled(lot, ASKING);
      else if (returned.status === 200) await expectReturned(lot);
      else {
        expect(await orders(lot.id)).toEqual([]);
        expect((await listingRow(lot.id)).status).toBe('COUNTER_OFFERED');
      }
    }
  });

  it('BR-335s: only the admin of that warehouse with the permission chooses, and with a key', async () => {
    const lot = await refused();
    const elsewhere = await keeper(whB);
    const farmerAdmin = await admin(RoleCode.FARMER_ADMIN);
    for (const call of [buy, giveBack]) {
      expect((await call(elsewhere, lot.receiptId)).status).toBe(404);
      expect((await call(farmerAdmin, lot.receiptId)).status).toBe(403);
    }
    for (const [path, body] of [['buy-at-agreed-price', {}], ['return-to-farmer', { reasonCode: 'OTHER' }]] as const) {
      const res = await request(app)
        .post(`/v1/admin/goods-receipts/${lot.receiptId}/${path}`)
        .set('Authorization', `Bearer ${lot.who.token}`)
        .send(body);
      expect(res.status).toBe(422);
    }
    expect(await receipts(lot.id)).toMatchObject([{ status: 'COUNTER_OFFERED', purchase_order_id: null }]);
  });

  // ----------------------------------------------------------------- expiry

  it('BR-335l: 48 hours from acceptance, or from the start of the available day in India when that is later', async () => {
    const now = await accepted();
    const row = (await acceptance(now.id))!;
    expect(row.expires_at.getTime() - row.accepted_at.getTime()).toBe(48 * HOUR);
    const later = await accepted({ availableFrom: '2099-03-01' });
    expect((await acceptance(later.id))!.expires_at.toISOString()).toBe('2099-03-02T18:30:00.000Z');
    const earlier = await accepted({ availableFrom: '2020-01-01' });
    const past = (await acceptance(earlier.id))!;
    expect(past.expires_at.getTime() - past.accepted_at.getTime()).toBe(48 * HOUR);
  });

  it('BR-335l: past its time the token is refused by the clock, before the job has run', async () => {
    const { id, token } = await accepted();
    await setExpiry(id, new Date(Date.now() - 1000));
    expect((await receive(await keeper(), id, token)).status).toBe(422);
    expect((await mine(id)).delivery).toMatchObject({ status: 'EXPIRED', token: null });
    expect((await listingRow(id)).status).toBe('ACCEPTED');
  });

  it('BR-335l: the job closes the listing once with one audit row, and never a delivered one', async () => {
    const publish = vi.spyOn(eventBus, 'publish');
    const { id } = await accepted();
    const lot = await delivered();
    for (const x of [id, lot.id]) await setExpiry(x, new Date(Date.now() - 1000));
    await Promise.all([listingAcceptancesService.sweep(500), listingAcceptancesService.sweep(500)]);
    await listingAcceptancesService.sweep(500);
    expect((await listingRow(id)).status).toBe('EXPIRED');
    expect((await listingRow(lot.id)).status).toBe('ACCEPTED');
    expect(await acceptance(lot.id)).toMatchObject({ token_status: 'USED' });
    expect(
      await rows(`SELECT actor_type FROM audit_log WHERE entity_id = $1 AND action_code = 'listing.delivery_token.expire'`, [id]),
    ).toEqual([{ actor_type: 'JOB' }]);
    const notices = publish.mock.calls.filter(([name, data]) => name === 'listing.token_expired' && (data as Json)['listingId'] === id);
    expect(notices).toHaveLength(1);
  });

  it('BR-335l: after expiry the farmer can list the same crop again', async () => {
    const { id } = await accepted();
    await setExpiry(id, new Date(Date.now() - 1000));
    await listingAcceptancesService.sweep(500);
    const again = await listing();
    expect((await approve(again)).status).toBe(200);
    expect(await tokenOf(again)).toMatch(/^\d{6}$/);
  });

  // ------------------------------------------------------- reads and notices

  it('BR-335m: a receipt with no order can be listed, searched, opened and printed', async () => {
    const lot = await delivered();
    const listingNumber = `LST-335-${lot.id.slice(0, 8)}`;
    const list = await get(lot.who.token, '/admin/goods-receipts?limit=100');
    const row = (list.body.items as Json[]).find((r) => r['id'] === lot.receiptId);
    expect(row).toMatchObject({ purchaseOrderId: null, listingId: lot.id, listingNumber, poNumber: listingNumber, grade: 'GRADE_1' });
    const found = await get(lot.who.token, `/admin/goods-receipts?q=${listingNumber}`);
    expect((found.body.items as Json[]).map((r) => r['id'])).toEqual([lot.receiptId]);
    const one = await get(lot.who.token, `/admin/goods-receipts/${lot.receiptId}`);
    expect(one.body).toMatchObject({ purchaseOrderId: null, listingNumber, qualityCheck: null });
    const doc = await get(lot.who.token, `/admin/goods-receipts/${lot.receiptId}/document`);
    expect(doc.status).toBe(200);
    expect(doc.body).toMatchObject({ purchaseOrder: null, crop: { id: cropId }, grade: { listed: 'GRADE_1' } });
    // Another warehouse still sees nothing (BR-30).
    const elsewhere = await keeper(whB);
    expect((await get(elsewhere.token, `/admin/goods-receipts/${lot.receiptId}`)).status).toBe(404);
  });

  it('BR-335n: the farmer is told on acceptance, once a day before expiry, and of a clean check', async () => {
    const publish = vi.spyOn(eventBus, 'publish');
    const sent = (name: string, id: string) =>
      publish.mock.calls.filter(([event, data]) => event === name && (data as Json)['listingId'] === id);
    const { id } = await accepted();
    expect(sent('listing.offer_accepted', id)).toHaveLength(1);
    await listingAcceptancesService.sweep(500);
    expect(sent('listing.token_expiring', id)).toHaveLength(0);
    await setExpiry(id, new Date(Date.now() + 23 * HOUR));
    await listingAcceptancesService.sweep(500);
    await listingAcceptancesService.sweep(500);
    expect(sent('listing.token_expiring', id)).toHaveLength(1);

    const lot = await delivered();
    expect((await check(lot.who, lot.receiptId, '100.000', '0')).status).toBe(201);
    expect(sent('listing.quality_passed', lot.id)).toHaveLength(1);
    expect(sent('listing.quality_rejected', lot.id)).toHaveLength(0);
  });
});
