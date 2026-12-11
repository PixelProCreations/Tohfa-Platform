/**
 * BR-252 (amended 2026-12-08): GET /v1/farmers/me/market-status — the farmer
 * dashboard "market closed / closes at" card. Same allow-listed shape as the
 * customer read (isOpen, nextChangeAt, nextChangeAction, messageKey), computed
 * by the same `resolveMarketState` as the cart/checkout gate. Warehouse: the
 * `warehouseId` query if given; else the warehouse of the farmer's zone
 * (farmers.zone_id -> zones.warehouse_id); else all active warehouses, closed
 * only if every one is closed.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';

const PATH = '/v1/farmers/me/market-status';
const ALLOWED_KEYS = ['isOpen', 'messageKey', 'nextChangeAction', 'nextChangeAt'];

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

describeIfDatabase('BR-252: farmer market status', () => {
  let server: Server;
  let ready = false;

  const adminId = newId();
  const zonedFarmerUserId = newId();
  const zonedFarmerId = newId();
  const looseFarmerUserId = newId();
  const looseFarmerId = newId();
  const customerUserId = newId();
  const customerId = newId();
  const warehouseId = newId();
  const otherWarehouseId = newId();
  const zoneId = newId();

  const farmerToken = (userId: string, farmerId: string) =>
    signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
  const sa = () => signAccessToken({ sub: adminId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null });

  async function setOpen(id: string, isMarketOpen: boolean): Promise<void> {
    const res = await request(server)
      .post(`/v1/admin/warehouses/${id}/market-status`)
      .set('Authorization', `Bearer ${sa()}`)
      .send(isMarketOpen ? { isMarketOpen } : { isMarketOpen, reason: 'Secret internal stocktake note' });
    expect(res.status).toBe(200);
  }

  beforeAll(async () => {
    try {
      await pool.query('SELECT 1 FROM market_open_close_schedules LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);

    for (const [id, name, type] of [
      [adminId, 'SA BR-252 farmer', 'ADMIN'],
      [zonedFarmerUserId, 'Zoned Farmer BR-252', 'FARMER'],
      [looseFarmerUserId, 'Loose Farmer BR-252', 'FARMER'],
      [customerUserId, 'Customer BR-252 farmer', 'CUSTOMER'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [id, name, randomMobile(), type],
      );
    }
    for (const id of [warehouseId, otherWarehouseId]) {
      await pool.query(
        `INSERT INTO warehouses (id, code, name, type, city, is_active, is_market_open)
         VALUES ($1, $2, 'BR-252 Farmer Hub', 'MAIN', 'Ooty', true, true)`,
        [id, `WH-252F-${id.slice(0, 6)}`],
      );
    }
    await pool.query(`INSERT INTO zones (id, code, name, warehouse_id, is_active) VALUES ($1, $2, 'BR-252 Zone', $3, true)`, [
      zoneId,
      `Z-252-${zoneId.slice(0, 6)}`,
      warehouseId,
    ]);
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, kyc_status, application_status, zone_id)
       VALUES ($1, $2, $3, 'VERIFIED', 'APPROVED', $4)`,
      [zonedFarmerId, zonedFarmerUserId, `TF-${zonedFarmerId.slice(0, 6)}`, zoneId],
    );
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, kyc_status, application_status)
       VALUES ($1, $2, $3, 'VERIFIED', 'APPROVED')`,
      [looseFarmerId, looseFarmerUserId, `TF-${looseFarmerId.slice(0, 6)}`],
    );
    await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [
      customerId,
      customerUserId,
      `CUS-${customerId.slice(0, 6)}`,
    ]);
  });

  afterAll(async () => {
    if (!ready) return;
    try {
      await pool.query(`UPDATE farmers SET zone_id = NULL WHERE id = $1`, [zonedFarmerId]);
      await pool.query(`UPDATE zones SET deleted_at = now(), is_active = false, warehouse_id = NULL WHERE id = $1`, [zoneId]);
      await pool.query(`UPDATE warehouses SET deleted_at = now(), is_active = false WHERE id = ANY($1::uuid[])`, [
        [warehouseId, otherWarehouseId],
      ]);
    } finally {
      server?.close();
    }
  });

  it('BR-252: no token is 401; a CUSTOMER session is 403 (farmer-only read)', async (ctx) => {
    if (!ready) return ctx.skip();
    expect((await request(server).get(PATH)).status).toBe(401);
    const customer = await request(server)
      .get(PATH)
      .set(
        'Authorization',
        `Bearer ${signAccessToken({ sub: customerUserId, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId })}`,
      );
    expect(customer.status).toBe(403);
  });

  it("BR-252: a FARMER gets 200 with only the allow-listed keys; closing the farmer's zone warehouse closes it (no reason, no warehouse id)", async (ctx) => {
    if (!ready) return ctx.skip();
    const farmer = farmerToken(zonedFarmerUserId, zonedFarmerId);
    await setOpen(warehouseId, true);

    const open = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
    expect(open.status).toBe(200);
    expect(open.body).toEqual({ isOpen: true, nextChangeAt: null, nextChangeAction: null, messageKey: 'MARKET_OPEN' });

    // Closing a different warehouse does not affect this farmer's zone market.
    await setOpen(otherWarehouseId, false);
    const stillOpen = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
    expect(stillOpen.body.isOpen).toBe(true);

    await setOpen(warehouseId, false);
    const closed = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
    expect(closed.status).toBe(200);
    expect(Object.keys(closed.body).sort()).toEqual(ALLOWED_KEYS);
    expect(closed.body.isOpen).toBe(false);
    expect(closed.body.messageKey).toBe('MARKET_CLOSED');
    expect(JSON.stringify(closed.body)).not.toContain('Secret internal');
    expect(JSON.stringify(closed.body)).not.toContain(warehouseId);

    await setOpen(warehouseId, true);
    await setOpen(otherWarehouseId, true);
  });

  it('BR-252: a farmer with no zone warehouse gets the all-warehouses answer: closed only when every active warehouse is closed', async (ctx) => {
    if (!ready) return ctx.skip();
    const farmer = farmerToken(looseFarmerUserId, looseFarmerId);
    const res = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(ALLOWED_KEYS);

    // Our open warehouse keeps the combined market open even with this one closed.
    await setOpen(warehouseId, false);
    const oneClosed = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
    expect(oneClosed.body.isOpen).toBe(true);

    // Close every active warehouse (this is a disposable test database), then restore.
    const wasOpen = await pool.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE deleted_at IS NULL AND is_active AND is_market_open AND id <> $1`,
      [warehouseId],
    );
    const ids = wasOpen.rows.map((r) => r.id);
    try {
      await pool.query(
        `UPDATE warehouses SET is_market_open = false, market_status_updated_at = now() WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      const allClosed = await request(server).get(PATH).set('Authorization', `Bearer ${farmer}`);
      expect(allClosed.body.isOpen).toBe(false);
    } finally {
      await pool.query(
        `UPDATE warehouses SET is_market_open = true, market_status_updated_at = now() WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      await setOpen(warehouseId, true);
    }
  });

  it('BR-252: an explicit valid warehouseId wins over the zone warehouse; an unknown one is 404', async (ctx) => {
    if (!ready) return ctx.skip();
    const farmer = farmerToken(zonedFarmerUserId, zonedFarmerId);
    await setOpen(otherWarehouseId, false);
    try {
      const explicit = await request(server)
        .get(`${PATH}?warehouseId=${otherWarehouseId}`)
        .set('Authorization', `Bearer ${farmer}`);
      expect(explicit.status).toBe(200);
      expect(explicit.body.isOpen).toBe(false);

      const unknown = await request(server).get(`${PATH}?warehouseId=${newId()}`).set('Authorization', `Bearer ${farmer}`);
      expect(unknown.status).toBe(404);

      const bad = await request(server).get(`${PATH}?warehouseId=not-a-uuid`).set('Authorization', `Bearer ${farmer}`);
      expect(bad.status).toBe(422);
    } finally {
      await setOpen(otherWarehouseId, true);
    }
  });
});
