import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';

describe('Batch F: Payout batches RBAC & validation', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode }>) =>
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

  it('requires payout.view on reads and payout.approve_above_10k on batch creation', async () => {
    expect((await request(server).get('/v1/admin/payout-batches')).status).toBe(401);
    expect(
      (await request(server).get('/v1/admin/payout-batches').set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]))).status,
    ).toBe(403);

    const denyCreate = await request(server)
      .post('/v1/admin/payout-batches')
      .set('Authorization', bearer([{ code: RoleCode.TOHFA_ADMIN }]))
      .set('Idempotency-Key', `pb-${newId()}`)
      .send({ payoutIds: [newId()] });
    expect(denyCreate.status).toBe(403);
    expect(denyCreate.body.code).toBe('FORBIDDEN');
  });

  it('requires Idempotency-Key and valid payoutIds', async () => {
    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    expect(
      (await request(server).post('/v1/admin/payout-batches').set('Authorization', auth).send({ payoutIds: [newId()] })).status,
    ).toBe(422);
    expect(
      (await request(server).post('/v1/admin/payout-batches').set('Authorization', auth).set('Idempotency-Key', `pb-${newId()}`).send({ payoutIds: [] })).status,
    ).toBe(422);
  });
});

describeIfDatabase('Batch F: Payout batches lifecycle (PostgreSQL)', () => {
  let server: Server;
  const createdBatchIds: string[] = [];
  const createdPayoutIds: string[] = [];

  beforeAll(async () => {
    expect(await databaseReady('payout_batches')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    if (createdPayoutIds.length > 0) {
      await pool.query(`DELETE FROM payouts WHERE id = ANY($1::uuid[])`, [createdPayoutIds]);
    }
    if (createdBatchIds.length > 0) {
      await pool.query(`DELETE FROM payout_batches WHERE id = ANY($1::uuid[])`, [createdBatchIds]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('groups pending payouts into an idempotent batch, returns detail & list', async () => {
    const farmerRow = await pool.query<{ id: string }>(`SELECT id FROM farmers LIMIT 1`);
    const userRow = await pool.query<{ id: string }>(`SELECT id FROM users WHERE deleted_at IS NULL LIMIT 1`);
    const farmerId = farmerRow.rows[0]!.id;
    const adminId = userRow.rows[0]!.id;

    const p1 = newId();
    const p2 = newId();
    createdPayoutIds.push(p1, p2);

    await pool.query(
      `INSERT INTO payouts (id, payout_number, farmer_id, amount, mode, status, initiated_by)
       VALUES
         ($1, $2, $5, 2500.00, 'IMPS', 'REQUESTED', $6),
         ($3, $4, $5, 1750.50, 'NEFT', 'APPROVED', $6)`,
      [p1, `PAY-BF-${p1.slice(0, 8)}`, p2, `PAY-BF-${p2.slice(0, 8)}`, farmerId, adminId],
    );

    const auth = `Bearer ${signAccessToken({
      sub: adminId,
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      farmerId: null,
      customerId: null,
    })}`;
    const key = `pb-key-${newId()}`;

    const createRes = await request(server)
      .post('/v1/admin/payout-batches')
      .set('Authorization', auth)
      .set('Idempotency-Key', key)
      .send({ payoutIds: [p1, p2] });
    expect(createRes.status).toBe(201);
    expect(createRes.body.farmerCount).toBe(1);
    expect(createRes.body.totalAmount).toBe('4250.50');
    expect(createRes.body.status).toBe('PENDING');
    expect(createRes.body.payouts).toHaveLength(2);
    createdBatchIds.push(createRes.body.id);

    const replayRes = await request(server)
      .post('/v1/admin/payout-batches')
      .set('Authorization', auth)
      .set('Idempotency-Key', key)
      .send({ payoutIds: [p1, p2] });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.id).toBe(createRes.body.id);

    const listRes = await request(server)
      .get('/v1/admin/payout-batches')
      .set('Authorization', auth);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items.some((b: { id: string }) => b.id === createRes.body.id)).toBe(true);

    const getRes = await request(server)
      .get(`/v1/admin/payout-batches/${createRes.body.id}`)
      .set('Authorization', auth);
    expect(getRes.status).toBe(200);
    expect(getRes.body.payouts).toHaveLength(2);
  });
});
