/**
 * BR-331: farmer dispute mediation, through the real HTTP app and PostgreSQL. Every fixture is
 * created here (no dependence on seeded farmers) and removed afterwards.
 */
import type { Server } from 'node:http';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, withTransaction } from '../../db/pool.js';
import { removeCommittedFixtures } from '../../test/committedFixtureCleanup.js';
import { insertCrop, insertFarmerWithPlot, insertUser, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase, newId } from '../../test/factories.js';

interface Farmer {
  userId: string;
  farmerId: string;
}

const SUMMARY = 'Checked the weighbridge logs with both sides.';

describeIfDatabase('BR-331: farmer dispute mediation (PostgreSQL)', () => {
  let server: Server;
  const zoneA = newId();
  const zoneB = newId();
  const warehouseId = newId();
  const users: string[] = [];
  const farmers: string[] = [];
  const customers: string[] = [];
  const crops: string[] = [];
  let farmerA: Farmer;
  let farmerB: Farmer;
  /** An elected farmer: both a farmer in zone A and the Farmer Admin of zone A. */
  let elected: Farmer;
  let superAdmin: string;
  let tohfaAdmin: string;
  let auth: { fa: string; elected: string; electedFarmer: string; ta: string; sa: string; farmerA: string };

  const token = (sub: string, roles: Array<{ code: RoleCode; zoneId?: string }>, farmerId: string | null = null) =>
    `Bearer ${signAccessToken({ sub, roles, farmerId, customerId: null })}`;

  async function farmerIn(zoneId: string): Promise<Farmer> {
    const f = await insertFarmerWithPlot(pool);
    users.push(f.userId);
    farmers.push(f.farmerId);
    await pool.query(`UPDATE farmers SET zone_id = $2 WHERE id = $1`, [f.farmerId, zoneId]);
    return { userId: f.userId, farmerId: f.farmerId };
  }

  async function admin(name: string): Promise<string> {
    const id = await insertUser(pool, 'ADMIN', name);
    users.push(id);
    return id;
  }

  async function dispute(farmer: Farmer, status = 'OPEN', claim: string | null = '250.00'): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO disputes (id, dispute_number, farmer_id, subject, description, status, claim_amount)
       VALUES ($1, $2, $3, 'Weight mismatch', 'Weighed 120 kg before dispatch.', $4, $5)`,
      [id, `DSP-FX-${id}`, farmer.farmerId, status, claim],
    );
    return id;
  }

  const mediate = (id: string, authz: string, body: Record<string, unknown>, key = newId()): Promise<Response> =>
    Promise.resolve(
      request(server).post(`/v1/admin/disputes/${id}/mediate`).set('Authorization', authz).set('Idempotency-Key', key).send(body),
    );
  const note = (id: string, authz: string): Promise<Response> =>
    Promise.resolve(
      request(server).post(`/v1/admin/disputes/${id}/notes`).set('Authorization', authz).send({ note: 'Called the farmer.' }),
    );
  const detail = (id: string, authz: string): Promise<Response> =>
    Promise.resolve(request(server).get(`/v1/admin/disputes/${id}`).set('Authorization', authz));

  async function credits(farmer: Farmer): Promise<{ n: number; total: string }> {
    const res = await pool.query<{ n: number; total: string }>(
      `SELECT count(*)::int AS n, COALESCE(sum(t.amount), 0)::numeric(12,2)::text AS total
         FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id WHERE w.farmer_id = $1`,
      [farmer.farmerId],
    );
    return res.rows[0]!;
  }
  async function row(id: string): Promise<{ status: string; resolution_amount: string | null }> {
    return (await pool.query<{ status: string; resolution_amount: string | null }>(`SELECT * FROM disputes WHERE id = $1`, [id])).rows[0]!;
  }
  async function audits(id: string, outcome: string): Promise<Array<{ action_code: string; actor_id: string }>> {
    return (
      await pool.query<{ action_code: string; actor_id: string }>(
        `SELECT action_code, actor_id FROM audit_log WHERE entity_type = 'dispute' AND entity_id = $1 AND outcome = $2`,
        [id, outcome],
      )
    ).rows;
  }

  beforeAll(async () => {
    await requireDatabaseTables('disputes', 'wallet_transactions', 'idempotency_keys');
    await requireTestDatabaseName(pool);
    server = createApp().listen(0);
    await pool.query(`INSERT INTO warehouses (id, code, name) VALUES ($1, $2, 'Dispute Warehouse')`, [warehouseId, `WH-DSP-${warehouseId.slice(0, 8)}`]);
    await pool.query(
      `INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'Dispute Zone A', $5, true), ($3, $4, 'Dispute Zone B', $5, true)`,
      [zoneA, `DZA-${zoneA.slice(0, 8)}`, zoneB, `DZB-${zoneB.slice(0, 8)}`, warehouseId],
    );
    farmerA = await farmerIn(zoneA);
    farmerB = await farmerIn(zoneB);
    elected = await farmerIn(zoneA);
    const farmerAdmin = await admin('Zone A Admin');
    tohfaAdmin = await admin('Dispute Tohfa Admin');
    superAdmin = await admin('Dispute Super Admin');
    auth = {
      fa: token(farmerAdmin, [{ code: RoleCode.FARMER_ADMIN, zoneId: zoneA }]),
      elected: token(elected.userId, [{ code: RoleCode.FARMER }, { code: RoleCode.FARMER_ADMIN, zoneId: zoneA }], elected.farmerId),
      electedFarmer: token(elected.userId, [{ code: RoleCode.FARMER }], elected.farmerId),
      ta: token(tohfaAdmin, [{ code: RoleCode.TOHFA_ADMIN }]),
      sa: token(superAdmin, [{ code: RoleCode.SUPER_ADMIN }]),
      farmerA: token(farmerA.userId, [{ code: RoleCode.FARMER }], farmerA.farmerId),
    };
  });

  afterAll(async () => {
    await withTransaction(async (tx) => {
      await tx.query(`SET LOCAL session_replication_role = replica`);
      await tx.query(`DELETE FROM dispute_notes WHERE dispute_id IN (SELECT id FROM disputes WHERE farmer_id = ANY($1::uuid[]))`, [farmers]);
      await tx.query(`DELETE FROM disputes WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
      await tx.query(`DELETE FROM purchase_orders WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
      await tx.query(`DELETE FROM produce_listings WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
      await tx.query(`DELETE FROM zones WHERE id = ANY($1::uuid[])`, [[zoneA, zoneB]]);
    });
    await removeCommittedFixtures(withTransaction, {
      userIds: users, farmerIds: farmers, customerIds: customers, cropIds: crops, warehouseIds: [warehouseId],
    });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  // --- zone scope -----------------------------------------------------------------------------

  it('BR-331a: a Farmer Admin lists only disputes of farmers in their own zone', async () => {
    const mine = await dispute(farmerA);
    const other = await dispute(farmerB);
    const list = async (authz: string, farmerId: string): Promise<string[]> => {
      const res = await request(server).get(`/v1/admin/disputes?limit=100&farmerId=${farmerId}`).set('Authorization', authz);
      expect(res.status).toBe(200);
      return (res.body.items as Array<{ id: string }>).map((d) => d.id);
    };
    expect(await list(auth.fa, farmerA.farmerId)).toContain(mine);
    expect(await list(auth.fa, farmerB.farmerId)).toEqual([]);
    expect(await list(auth.ta, farmerB.farmerId)).toContain(other);
  });

  it('BR-331a: another zone dispute is 404 on detail, mediate and notes, never 403, and nothing changes', async () => {
    const other = await dispute(farmerB);
    expect((await detail(other, auth.fa)).status).toBe(404);
    expect((await mediate(other, auth.fa, { action: 'dismiss', resolutionSummary: SUMMARY })).status).toBe(404);
    // Even a request the Farmer Admin could never make in their own zone must not reveal the row.
    expect((await mediate(other, auth.fa, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '10.00' })).status).toBe(404);
    expect((await note(other, auth.fa)).status).toBe(404);
    expect((await row(other)).status).toBe('OPEN');
  });

  // --- own dispute ----------------------------------------------------------------------------

  it('BR-331b: an elected farmer may not mediate or note their own dispute; the denial is audited', async () => {
    const own = await dispute(elected);
    const res = await mediate(own, auth.elected, { action: 'start_mediation', resolutionSummary: SUMMARY });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    const noted = await note(own, auth.elected);
    expect(noted.status).toBe(403);
    expect(noted.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect((await row(own)).status).toBe('OPEN');
    expect((await pool.query(`SELECT 1 FROM dispute_notes WHERE dispute_id = $1`, [own])).rowCount).toBe(0);
    const denied = await audits(own, 'DENIED');
    expect(denied).toHaveLength(2);
    expect(denied.every((a) => a.actor_id === elected.userId)).toBe(true);
  });

  it('BR-331b: the own-dispute block holds for every role, by user id or by farmer id', async () => {
    const own = await dispute(elected, 'UNDER_MEDIATION');
    const byUser = token(elected.userId, [{ code: RoleCode.SUPER_ADMIN }]);
    const byFarmer = token(tohfaAdmin, [{ code: RoleCode.TOHFA_ADMIN }], elected.farmerId);
    for (const authz of [byUser, byFarmer]) {
      const res = await mediate(own, authz, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '100.00' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    }
    expect((await credits(elected)).n).toBe(0);
    // Only their own is withheld: an all-zones admin with a farmer account still sees the others.
    expect((await detail(await dispute(farmerB), byFarmer)).status).toBe(200);
  });

  it('BR-331b: the admin routes hide an own dispute, so its internal notes never reach the farmer', async () => {
    const own = await dispute(elected);
    expect((await note(own, auth.ta)).status).toBe(201);
    expect((await detail(own, auth.elected)).status).toBe(404);
    const list = await request(server).get('/v1/admin/disputes?limit=100').set('Authorization', auth.elected);
    expect((list.body.items as Array<{ farmerId: string }>).some((d) => d.farmerId === elected.farmerId)).toBe(false);
    const farmerView = await request(server).get(`/v1/farmers/me/disputes/${own}`).set('Authorization', auth.electedFarmer);
    expect(farmerView.status).toBe(200);
    expect(farmerView.body.notes).toEqual([]);
  });

  // --- state machine --------------------------------------------------------------------------

  const ACTIONS = { start_mediation: 'UNDER_MEDIATION', resolve: 'RESOLVED', escalate: 'ESCALATED', dismiss: 'DISMISSED' } as const;
  const LEGAL: Record<string, string[]> = {
    OPEN: ['start_mediation', 'escalate', 'dismiss'],
    UNDER_MEDIATION: ['resolve', 'escalate', 'dismiss'],
    ESCALATED: ['resolve', 'dismiss'],
    RESOLVED: [],
    DISMISSED: [],
  };
  it.each(Object.keys(LEGAL))('BR-331c: from %s only the listed steps are allowed, any other is 409', async (from) => {
    for (const [action, to] of Object.entries(ACTIONS)) {
      const id = await dispute(farmerA, from);
      const res = await mediate(id, auth.ta, { action, resolutionSummary: SUMMARY });
      if (LEGAL[from]!.includes(action)) {
        expect(res.status, `${from} -> ${action}`).toBe(200);
        expect(res.body.status).toBe(to);
      } else {
        expect(res.status, `${from} -> ${action}`).toBe(409);
        expect(res.body.code).toBe('INVALID_STATE_TRANSITION');
        expect((await row(id)).status).toBe(from);
      }
    }
  });

  it('BR-331d: a Farmer Admin may escalate but not decide an escalated dispute; a Super Admin may', async () => {
    const id = await dispute(farmerA, 'UNDER_MEDIATION');
    expect((await mediate(id, auth.fa, { action: 'escalate', resolutionSummary: SUMMARY })).status).toBe(200);
    for (const action of ['resolve', 'dismiss']) {
      const res = await mediate(id, auth.fa, { action, resolutionSummary: SUMMARY });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    expect((await row(id)).status).toBe('ESCALATED');
    expect(await audits(id, 'DENIED')).toHaveLength(2);
    expect((await mediate(id, auth.sa, { action: 'resolve', resolutionSummary: SUMMARY })).status).toBe(200);
  });

  // --- money ----------------------------------------------------------------------------------

  it('BR-331e: a Farmer Admin may resolve without money but never with an amount', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION');
    const paid = await mediate(id, auth.fa, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '10.00' });
    expect(paid.status).toBe(403);
    expect(paid.body.code).toBe('FORBIDDEN');
    expect(await audits(id, 'DENIED')).toHaveLength(1);
    expect((await credits(farmer)).n).toBe(0);
    const free = await mediate(id, auth.fa, { action: 'resolve', resolutionSummary: SUMMARY });
    expect(free.status).toBe(200);
    expect(free.body.resolutionAmount).toBeNull();
    expect((await credits(farmer)).n).toBe(0);
  });

  it('BR-331e: an amount on any action other than resolve is 422', async () => {
    const id = await dispute(farmerA, 'UNDER_MEDIATION');
    for (const action of ['start_mediation', 'escalate', 'dismiss']) {
      const res = await mediate(id, auth.ta, { action, resolutionSummary: SUMMARY, resolutionAmount: '10.00' });
      expect(res.status, action).toBe(422);
    }
    expect((await row(id)).status).toBe('UNDER_MEDIATION');
  });

  it('BR-331f: a settlement may equal but not exceed the claim, and needs a claim', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION', '250.00');
    const over = await mediate(id, auth.ta, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '250.01' });
    expect(over.status).toBe(422);
    expect(over.body.code).toBe('VALIDATION_FAILED');
    const unclaimed = await dispute(farmer, 'UNDER_MEDIATION', null);
    expect((await mediate(unclaimed, auth.ta, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '1.00' })).status).toBe(422);
    expect((await credits(farmer)).n).toBe(0);
    expect((await mediate(id, auth.ta, { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '250.00' })).status).toBe(200);
    expect(await credits(farmer)).toEqual({ n: 1, total: '250.00' });
  });

  it('BR-331g: a second resolve with a new key is 409 and pays nothing', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION');
    const body = { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '100.00' };
    expect((await mediate(id, auth.ta, body)).status).toBe(200);
    const again = await mediate(id, auth.ta, body);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('INVALID_STATE_TRANSITION');
    expect(await credits(farmer)).toEqual({ n: 1, total: '100.00' });
  });

  it('BR-331g: two concurrent resolves by different admins credit once', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION');
    const body = { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '100.00' };
    const results = await Promise.all([mediate(id, auth.ta, body), mediate(id, auth.sa, body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await credits(farmer)).toEqual({ n: 1, total: '100.00' });
  });

  // --- idempotency ----------------------------------------------------------------------------

  it('BR-331h: replaying a key returns the first result and pays once, also when sent twice at once', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION');
    const body = { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '100.00' };
    const key = newId();
    const [a, b] = await Promise.all([mediate(id, auth.ta, body, key), mediate(id, auth.ta, body, key)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.body).toEqual(a.body);
    expect(await credits(farmer)).toEqual({ n: 1, total: '100.00' });
  });

  it('BR-331h: a key replayed after a later action still returns its own result', async () => {
    const id = await dispute(farmerA);
    const start = { action: 'start_mediation', resolutionSummary: SUMMARY };
    const key = newId();
    const first = await mediate(id, auth.fa, start, key);
    expect(first.status).toBe(200);
    expect((await mediate(id, auth.fa, { action: 'escalate', resolutionSummary: SUMMARY })).status).toBe(200);
    const replay = await mediate(id, auth.fa, start, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect((await row(id)).status).toBe('ESCALATED');
  });

  it('BR-331h: the same key with another dispute or another body is 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const id = await dispute(farmerA);
    const second = await dispute(farmerA);
    const key = newId();
    const body = { action: 'start_mediation', resolutionSummary: SUMMARY };
    expect((await mediate(id, auth.fa, body, key)).status).toBe(200);
    const otherDispute = await mediate(second, auth.fa, body, key);
    expect(otherDispute.status).toBe(409);
    expect(otherDispute.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const otherBody = await mediate(id, auth.fa, { ...body, action: 'dismiss' }, key);
    expect(otherBody.status).toBe(409);
    expect(otherBody.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await row(second)).status).toBe('OPEN');
  });

  it('BR-331h: a key cannot read an out-of-zone dispute, whoever used it first', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer);
    const body = { action: 'start_mediation', resolutionSummary: SUMMARY };
    const key = newId();
    expect((await mediate(id, auth.fa, body, key)).status).toBe(200);
    await pool.query(`UPDATE farmers SET zone_id = $2 WHERE id = $1`, [farmer.farmerId, zoneB]);
    expect((await mediate(id, auth.fa, body, key)).status).toBe(404);

    const other = await dispute(farmerB);
    const tohfaKey = newId();
    expect((await mediate(other, auth.ta, body, tohfaKey)).status).toBe(200);
    expect((await mediate(other, auth.fa, body, tohfaKey)).status).toBe(404);
  });

  it('BR-331i: a later action keeps an earlier settlement, and a settled dispute is never paid again', async () => {
    const farmer = await farmerIn(zoneA);
    const id = await dispute(farmer, 'UNDER_MEDIATION');
    const settle = { action: 'resolve', resolutionSummary: SUMMARY, resolutionAmount: '100.00' };
    expect((await mediate(id, auth.ta, settle)).status).toBe(200);
    // Rows reopened after a payment exist from before BR-331; the state machine cannot produce one.
    await pool.query(`UPDATE disputes SET status = 'ESCALATED' WHERE id = $1`, [id]);
    expect((await mediate(id, auth.ta, settle)).status).toBe(409);
    expect((await mediate(id, auth.ta, { action: 'dismiss', resolutionSummary: SUMMARY })).status).toBe(200);
    expect((await row(id)).resolution_amount).toBe('100.00');
    expect(await credits(farmer)).toEqual({ n: 1, total: '100.00' });
  });

  // --- farmer create --------------------------------------------------------------------------

  async function purchaseOrder(farmer: Farmer): Promise<string> {
    const cropId = await insertCrop(pool);
    crops.push(cropId);
    const fairPriceId = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by) VALUES ($1, $2, 'GRADE_1', 100.00, '2026-01-01', $3)`,
      [fairPriceId, cropId, superAdmin],
    );
    const listingId = newId();
    await pool.query(
      `INSERT INTO produce_listings (id, listing_number, farmer_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id)
       VALUES ($1, $2, $3, $4, 'GRADE_1', 100, 50.00, $5)`,
      [listingId, `LST-DSP-${listingId.slice(0, 8)}`, farmer.farmerId, cropId, fairPriceId],
    );
    const id = newId();
    await pool.query(
      `INSERT INTO purchase_orders (id, po_number, farmer_id, listing_id, warehouse_id, crop_id, grade, quantity_kg, price_per_kg, total_amount, issued_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'GRADE_1', 100, 50.00, 5000.00, $7)`,
      [id, `PO-DSP-${id.slice(0, 8)}`, farmer.farmerId, listingId, warehouseId, cropId, superAdmin],
    );
    return id;
  }

  /** A customer order whose SALE stock movement drew on `farmer`'s batch, as checkout records it. */
  async function customerOrder(farmer: Farmer): Promise<string> {
    const cropId = await insertCrop(pool);
    crops.push(cropId);
    const customerUser = await insertUser(pool, 'CUSTOMER', 'Dispute Customer');
    users.push(customerUser);
    const customerId = newId();
    customers.push(customerId);
    await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [customerId, customerUser, `CUST-DSP-${customerId.slice(0, 8)}`]);
    const orderId = newId();
    await pool.query(`INSERT INTO orders (id, order_number, customer_id, warehouse_id) VALUES ($1, $2, $3, $4)`, [
      orderId, `ORD-DSP-${orderId.slice(0, 8)}`, customerId, warehouseId,
    ]);
    const batchId = newId();
    await pool.query(
      `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received) VALUES ($1, $2, $3, $4, 'GRADE_1', $5, 10)`,
      [batchId, `B-DSP-${batchId.slice(0, 8)}`, warehouseId, cropId, farmer.farmerId],
    );
    await pool.query(
      `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, ref_id)
       VALUES ($1, $2, 'RECEIPT', 10, 0, 'FIXTURE', $1)`,
      [batchId, warehouseId],
    );
    await pool.query(
      `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, ref_id)
       VALUES ($1, $2, 'SALE', -2, 0, 'ORDER', $3)`,
      [batchId, warehouseId, orderId],
    );
    return orderId;
  }

  const raise = (extra: Record<string, unknown>): Promise<Response> =>
    Promise.resolve(
      request(server).post('/v1/farmers/me/disputes').set('Authorization', auth.farmerA)
        .send({ subject: 'Short payment', description: 'Paid for 90 kg, sent 100 kg.', ...extra }),
    );

  it('BR-331j: a farmer may attach only their own purchase order; another farmer\'s is the same 404 as an unknown one', async () => {
    expect((await raise({ purchaseOrderId: await purchaseOrder(farmerA) })).status).toBe(201);
    const foreign = await raise({ purchaseOrderId: await purchaseOrder(farmerB) });
    const unknown = await raise({ purchaseOrderId: newId() });
    expect([foreign.status, unknown.status]).toEqual([404, 404]);
    expect(foreign.body.detail).toBe(unknown.body.detail);
  });

  it('BR-331j: a farmer may attach a customer order only when it sold stock from their own batch', async () => {
    expect((await raise({ orderId: await customerOrder(farmerA) })).status).toBe(201);
    const foreign = await raise({ orderId: await customerOrder(farmerB) });
    const unknown = await raise({ orderId: newId() });
    expect([foreign.status, unknown.status]).toEqual([404, 404]);
    expect(foreign.body.detail).toBe(unknown.body.detail);
  });

  it('BR-331k: raising a dispute writes one audit row', async () => {
    const res = await raise({ claimAmount: '40.00' });
    expect(res.status).toBe(201);
    expect(await audits(res.body.id as string, 'ALLOWED')).toEqual([{ action_code: 'dispute.farmer.manage_own', actor_id: farmerA.userId }]);
  });

  it('BR-331l: start_mediation needs no summary; every deciding action does', async () => {
    const id = await dispute(farmerA);
    const started = await mediate(id, auth.fa, { action: 'start_mediation' });
    expect(started.status).toBe(200);
    expect(started.body.resolutionSummary).toBeNull();
    for (const action of ['resolve', 'escalate', 'dismiss']) {
      expect((await mediate(id, auth.ta, { action })).status, action).toBe(422);
    }
  });
});
