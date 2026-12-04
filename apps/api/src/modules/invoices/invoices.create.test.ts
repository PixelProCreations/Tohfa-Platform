import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';

describe('Batch D: Admin invoice creation RBAC & validation', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode; warehouseId?: string }>) =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      roles,
      farmerId: null,
      customerId: null,
    })}`;

  beforeAll(() => {
    server = createApp().listen(0);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('requires authentication and invoice.create permission', async () => {
    const body = {
      invoiceType: 'SALE_RETAIL',
      lines: [{ description: 'Organic Carrots', qty: 2, unitPrice: '60.00', gstRate: 0 }],
    };
    expect((await request(server).post('/v1/admin/invoices').send(body)).status).toBe(401);

    const denied = await request(server)
      .post('/v1/admin/invoices')
      .set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]))
      .send(body);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('FORBIDDEN');
  });

  it('rejects missing lines/orderId or missing Idempotency-Key with 422', async () => {
    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    const noLines = await request(server)
      .post('/v1/admin/invoices')
      .set('Authorization', auth)
      .set('Idempotency-Key', `inv-bad-${newId()}`)
      .send({ invoiceType: 'SALE_RETAIL' });
    expect(noLines.status).toBe(422);

    const noKey = await request(server)
      .post('/v1/admin/invoices')
      .set('Authorization', auth)
      .send({
        invoiceType: 'SALE_RETAIL',
        lines: [{ description: 'Potatoes', qty: 1, unitPrice: '40.00', gstRate: 0 }],
      });
    expect(noKey.status).toBe(422);
  });
});

describeIfDatabase('Batch D & J: Admin invoice creation + warehouse & auth/me additions (PostgreSQL)', () => {
  let server: Server;
  const createdInvoiceIds: string[] = [];

  const bearer = (
    roles: Array<{ code: RoleCode; warehouseId?: string }>,
    extra: { sessionId?: string } = {},
  ) =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      sessionId: extra.sessionId,
      roles,
      farmerId: null,
      customerId: null,
    })}`;

  beforeAll(async () => {
    expect(await databaseReady('invoices')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    for (const id of createdInvoiceIds) {
      await pool.query(`DELETE FROM invoices WHERE id = $1`, [id]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('POST /v1/admin/invoices creates an invoice with billTo, writes audit_log, and replays idempotently', async () => {
    const auth = bearer([{ code: RoleCode.TOHFA_ADMIN }]);
    const idemKey = `admin-inv-${newId()}`;

    const res1 = await request(server)
      .post('/v1/admin/invoices')
      .set('Authorization', auth)
      .set('Idempotency-Key', idemKey)
      .send({
        invoiceType: 'SALE_RETAIL',
        billTo: 'Nilgiri Fresh Mart, Ooty',
        lines: [
          { description: 'Fresh Beans', qty: 2, unitPrice: '55.00', gstRate: 0 },
          { description: 'Ooty Carrots', qty: 1, unitPrice: '90.00', gstRate: 5 },
        ],
      });

    expect(res1.status).toBe(201);
    expect(res1.body.billTo).toBe('Nilgiri Fresh Mart, Ooty');
    expect(res1.body.invoiceNumber).toMatch(/^TOH\/\d{4}-\d{2}\//);
    expect(res1.body.totalAmount).toBe('200.00');
    expect(res1.body.lines).toHaveLength(2);
    createdInvoiceIds.push(res1.body.id);

    const auditRes = await pool.query(
      `SELECT action_code FROM audit_log WHERE entity_type = 'invoice' AND entity_id = $1`,
      [res1.body.id],
    );
    expect(auditRes.rowCount).toBe(1);
    expect(auditRes.rows[0]?.action_code).toBe('invoice.create');

    const res2 = await request(server)
      .post('/v1/admin/invoices')
      .set('Authorization', auth)
      .set('Idempotency-Key', idemKey)
      .send({
        invoiceType: 'SALE_RETAIL',
        billTo: 'Nilgiri Fresh Mart, Ooty',
        lines: [
          { description: 'Fresh Beans', qty: 2, unitPrice: '55.00', gstRate: 0 },
          { description: 'Ooty Carrots', qty: 1, unitPrice: '90.00', gstRate: 5 },
        ],
      });
    expect(res2.status).toBe(200);
    expect(res2.body.id).toBe(res1.body.id);
    expect(res2.body.invoiceNumber).toBe(res1.body.invoiceNumber);
  });

  it('Batch J1/J2/J3: GET /v1/admin/warehouses/:id exposes region, assignedAdminId, occupancyPercent & /auth/me exposes sessionId', async () => {
    const whRow = await pool.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE deleted_at IS NULL ORDER BY code LIMIT 1`,
    );
    const whId = whRow.rows[0]!.id;

    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    const whRes = await request(server)
      .get(`/v1/admin/warehouses/${whId}`)
      .set('Authorization', auth);
    expect(whRes.status).toBe(200);
    expect(whRes.body).toHaveProperty('region');
    expect(whRes.body).toHaveProperty('assignedAdminId');
    expect(whRes.body).toHaveProperty('occupancyPercent');

    const userRow = await pool.query<{ id: string }>(`SELECT id FROM users WHERE deleted_at IS NULL LIMIT 1`);
    const sid = newId();
    const meToken = `Bearer ${signAccessToken({
      sub: userRow.rows[0]!.id,
      sessionId: sid,
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      farmerId: null,
      customerId: null,
    })}`;
    const meRes = await request(server).get('/v1/auth/me').set('Authorization', meToken);
    expect(meRes.status).toBe(200);
    expect(meRes.body.sessionId).toBe(sid);
  });
});
