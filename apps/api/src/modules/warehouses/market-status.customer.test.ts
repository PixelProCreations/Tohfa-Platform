/**
 * BR-296: GET /v1/market/status — the customer home "market closed / closes at"
 * card. Reason-free, farm-free (BR-16), computed by the same function as the
 * cart/checkout gate so the card and the gate never disagree.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { executeDueMarketSchedules } from './market-control.js';
import { istDateOf } from './market-state.js';

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

/** IST wall-clock HH:MM of `instant`. */
function istTime(instant: Date): string {
  return new Date(instant.getTime() + 330 * 60_000).toISOString().slice(11, 16);
}

const ALLOWED_KEYS = ['isOpen', 'messageKey', 'nextChangeAction', 'nextChangeAt'];

describeIfDatabase('BR-296: customer market status', () => {
  let server: Server;
  let ready = false;

  const adminId = newId();
  const customerUserId = newId();
  const customerId = newId();
  const looseCustomerUserId = newId();
  const looseCustomerId = newId();
  const farmerUserId = newId();
  const warehouseId = newId();
  const cropId = newId();
  const batchId = newId();
  const farmerId = newId();
  const allocationId = newId();

  const token = (userId: string, roleCode: RoleCode, customerId: string | null = null) =>
    signAccessToken({ sub: userId, roles: [{ code: roleCode }], farmerId: null, customerId });

  beforeAll(async () => {
    try {
      await pool.query('SELECT 1 FROM market_open_close_schedules LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);

    for (const [id, name, type] of [
      [adminId, 'SA BR-296', 'ADMIN'],
      [customerUserId, 'Customer BR-296', 'CUSTOMER'],
      [looseCustomerUserId, 'Loose Customer BR-296', 'CUSTOMER'],
      [farmerUserId, 'Farmer BR-296', 'FARMER'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [id, name, randomMobile(), type],
      );
    }
    await pool.query(
      `INSERT INTO warehouses (id, code, name, type, city, is_active, is_market_open)
       VALUES ($1, $2, 'BR-296 Hub', 'MAIN', 'Ooty', true, true)`,
      [warehouseId, `WH-252-${warehouseId.slice(0, 6)}`],
    );
    await pool.query(
      `INSERT INTO customers (id, user_id, customer_code, preferred_warehouse_id) VALUES ($1, $2, $3, $4)`,
      [customerId, customerUserId, `CUS-${customerId.slice(0, 6)}`, warehouseId],
    );
    await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [
      looseCustomerId,
      looseCustomerUserId,
      `CUS-${looseCustomerId.slice(0, 6)}`,
    ]);

    // Stock so a cart add would succeed if the market were open (BR-296f).
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, kyc_status, application_status)
       VALUES ($1, $2, $3, 'VERIFIED', 'APPROVED')`,
      [farmerId, farmerUserId, `TF-${farmerId.slice(0, 6)}`],
    );
    const cat = await pool.query<{ id: string }>(`SELECT id FROM categories ORDER BY created_at LIMIT 1`);
    await pool.query(
      `INSERT INTO crop_master (id, code, slug, name, category_id, default_unit, is_active)
       VALUES ($1, $2, $3, 'BR-296 Greens', $4, 'kg', true)`,
      [cropId, `CRP-${cropId.slice(0, 4)}`, `br252-${cropId.slice(0, 6)}`, cat.rows[0]!.id],
    );
    await pool.query(
      `INSERT INTO retail_prices (crop_id, grade, price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 100.00, '2026-01-01', $2)`,
      [cropId, adminId],
    );
    await pool.query(
      `INSERT INTO inventory_batches (id, warehouse_id, crop_id, grade, source_farmer_id, batch_code, received_on, qty_received)
       VALUES ($1, $2, $3, 'GRADE_1', $4, $5, CURRENT_DATE, 50.000)`,
      [batchId, warehouseId, cropId, farmerId, `BCH-${batchId.slice(0, 6)}`],
    );
    await pool.query(
      `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, remarks)
       VALUES ($1, $2, 'RECEIPT', 50.000, 0, 'TEST', 'fixture receipt')`,
      [batchId, warehouseId],
    );
    await pool.query(
      `INSERT INTO allocations (id, batch_id, warehouse_id, channel, allocated_qty) VALUES ($1, $2, $3, 'ONLINE', 50.000)`,
      [allocationId, batchId, warehouseId],
    );
  });

  afterAll(async () => {
    if (!ready) return;
    try {
      await pool.query(`DELETE FROM market_open_close_schedules WHERE warehouse_id = $1`, [warehouseId]);
      await pool.query(`DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id = $1)`, [customerId]);
      await pool.query(`DELETE FROM carts WHERE customer_id = $1`, [customerId]);
      await pool.query(`DELETE FROM allocations WHERE id = $1`, [allocationId]);
      await pool.query(`UPDATE customers SET preferred_warehouse_id = NULL WHERE id = $1`, [customerId]);
      await pool.query(`UPDATE warehouses SET deleted_at = now(), is_active = false WHERE id = $1`, [warehouseId]);
    } finally {
      server?.close();
    }
  });

  it('BR-296: no token is 401; a FARMER session is 403', async (ctx) => {
    if (!ready) return ctx.skip();
    expect((await request(server).get('/v1/market/status')).status).toBe(401);
    const farmer = await request(server)
      .get('/v1/market/status')
      .set('Authorization', `Bearer ${token(farmerUserId, RoleCode.FARMER)}`);
    expect(farmer.status).toBe(403);
  });

  it('BR-296: reports the preferred warehouse closed, with only the allow-listed keys (no reason, no admin or farm data)', async (ctx) => {
    if (!ready) return ctx.skip();
    const sa = token(adminId, RoleCode.SUPER_ADMIN);
    const customer = token(customerUserId, RoleCode.CUSTOMER, customerId);

    const open = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${customer}`);
    expect(open.status).toBe(200);
    expect(open.body).toEqual({ isOpen: true, nextChangeAt: null, nextChangeAction: null, messageKey: 'MARKET_OPEN' });

    const close = await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-status`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ isMarketOpen: false, reason: 'Secret internal stocktake note' });
    expect(close.status).toBe(200);

    const closed = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${customer}`);
    expect(closed.status).toBe(200);
    expect(Object.keys(closed.body).sort()).toEqual(ALLOWED_KEYS);
    expect(closed.body.isOpen).toBe(false);
    expect(closed.body.messageKey).toBe('MARKET_CLOSED');
    expect(JSON.stringify(closed.body)).not.toContain('Secret internal');
    expect(JSON.stringify(closed.body)).not.toContain(warehouseId);
  });

  it('BR-296: a scheduled reopening is reported as nextChangeAt (UTC ISO) + OPEN; a past ONE_TIME schedule is refused', async (ctx) => {
    if (!ready) return ctx.skip();
    const sa = token(adminId, RoleCode.SUPER_ADMIN);
    const customer = token(customerUserId, RoleCode.CUSTOMER, customerId);
    // Make sure the market is closed regardless of test order.
    await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-status`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ isMarketOpen: false, reason: 'Closed for BR-296' });

    const past = new Date(Date.now() - 60 * 60_000);
    const refused = await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-schedules`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ mode: 'OPEN', scheduleDate: istDateOf(past), scheduleTime: istTime(past), repeatRule: 'ONE_TIME' });
    expect(refused.status).toBe(422);

    const future = new Date(Date.now() + 2 * 24 * 60 * 60_000);
    future.setUTCSeconds(0, 0);
    const created = await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-schedules`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ mode: 'OPEN', scheduleDate: istDateOf(future), scheduleTime: istTime(future), repeatRule: 'ONE_TIME' });
    expect(created.status).toBe(201);

    const res = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${customer}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      isOpen: false,
      nextChangeAt: future.toISOString(),
      nextChangeAction: 'OPEN',
      messageKey: 'MARKET_REOPENING_SCHEDULED',
    });

    // The admin read carries the same effective state.
    const admin = await request(server)
      .get(`/v1/admin/warehouses/${warehouseId}/market-status`)
      .set('Authorization', `Bearer ${sa}`);
    expect(admin.body.isMarketOpen).toBe(false);
    expect(admin.body.nextChangeAt).toBe(future.toISOString());
    expect(admin.body.nextChangeAction).toBe('OPEN');
  });

  it('BR-296: a scheduled close that is due closes the card AND the cart gate before the job has run; the job then persists it once', async (ctx) => {
    if (!ready) return ctx.skip();
    const sa = token(adminId, RoleCode.SUPER_ADMIN);
    const customer = token(customerUserId, RoleCode.CUSTOMER, customerId);
    await pool.query(`DELETE FROM market_open_close_schedules WHERE warehouse_id = $1`, [warehouseId]);
    await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-status`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ isMarketOpen: true });
    // A schedule saved two hours ago for one hour ago: due, and the flag is still open.
    const due = new Date(Date.now() - 60 * 60_000);
    await pool.query(
      `UPDATE warehouses SET market_status_updated_at = now() - interval '3 hours' WHERE id = $1`,
      [warehouseId],
    );
    await pool.query(
      `INSERT INTO market_open_close_schedules (warehouse_id, mode, schedule_date, schedule_time, repeat_rule, created_at, updated_at)
       VALUES ($1, 'CLOSE', $2::date, $3, 'ONE_TIME', now() - interval '2 hours', now() - interval '2 hours')`,
      [warehouseId, istDateOf(due), istTime(due)],
    );

    const status = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${customer}`);
    expect(status.body.isOpen).toBe(false);

    const cart = await request(server)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${customer}`)
      .send({ productId: cropId, grade: 'GRADE_1', qtyKg: '1.000', warehouseId });
    expect(cart.status).toBe(409);
    expect(cart.body.meta?.reason).toBe('MARKET_CLOSED');

    // The job persists what the shared function already says, as the system
    // actor, retires the fired one-off, and a second run changes nothing.
    await executeDueMarketSchedules(new Date());
    const persisted = await pool.query<{ is_market_open: boolean; market_status_updated_by: string | null }>(
      `SELECT is_market_open, market_status_updated_by FROM warehouses WHERE id = $1`,
      [warehouseId],
    );
    expect(persisted.rows[0]).toEqual({ is_market_open: false, market_status_updated_by: null });
    const retired = await pool.query<{ is_active: boolean }>(
      `SELECT is_active FROM market_open_close_schedules WHERE warehouse_id = $1`,
      [warehouseId],
    );
    expect(retired.rows.map((r) => r.is_active)).toEqual([false]);
    const again = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${customer}`);
    expect(again.body.isOpen).toBe(false);
    const audit = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM audit_log
        WHERE entity_id = $1 AND action_code = 'warehouse.market_status.update' AND actor_id IS NULL`,
      [warehouseId],
    );
    expect(audit.rows[0]?.n).toBe(1);
    // auditLog.ts: background jobs record actor_type 'JOB', never the 'USER' default.
    const actorTypes = await pool.query<{ actor_type: string }>(
      `SELECT actor_type::text AS actor_type FROM audit_log
        WHERE entity_id = $1 AND action_code = 'warehouse.market_status.update' AND actor_id IS NULL`,
      [warehouseId],
    );
    expect(actorTypes.rows.map((r) => r.actor_type)).toEqual(['JOB']);
    await executeDueMarketSchedules(new Date());
    const auditAfter = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM audit_log
        WHERE entity_id = $1 AND action_code = 'warehouse.market_status.update' AND actor_id IS NULL`,
      [warehouseId],
    );
    expect(auditAfter.rows[0]?.n).toBe(1);

    // Reopen so the warehouse is left open.
    await pool.query(`DELETE FROM market_open_close_schedules WHERE warehouse_id = $1`, [warehouseId]);
    await request(server)
      .post(`/v1/admin/warehouses/${warehouseId}/market-status`)
      .set('Authorization', `Bearer ${sa}`)
      .send({ isMarketOpen: true });
  });

  it('BR-296: an explicit warehouseId wins; a customer with no cart or preferred warehouse gets the all-warehouses answer', async (ctx) => {
    if (!ready) return ctx.skip();
    const loose = token(looseCustomerUserId, RoleCode.CUSTOMER, looseCustomerId);
    const res = await request(server).get('/v1/market/status').set('Authorization', `Bearer ${loose}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(ALLOWED_KEYS);

    const explicit = await request(server)
      .get(`/v1/market/status?warehouseId=${warehouseId}`)
      .set('Authorization', `Bearer ${loose}`);
    expect(explicit.status).toBe(200);
    expect(explicit.body.isOpen).toBe(true);

    const unknown = await request(server)
      .get(`/v1/market/status?warehouseId=${newId()}`)
      .set('Authorization', `Bearer ${loose}`);
    expect(unknown.status).toBe(404);
  });
});
