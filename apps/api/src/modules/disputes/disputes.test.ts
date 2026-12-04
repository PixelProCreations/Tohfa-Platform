import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';

describe('Batch B: Disputes RBAC & validation', () => {
  let server: Server;

  const bearer = (
    roles: Array<{ code: RoleCode; warehouseId?: string }>,
    extra: { farmerId?: string | null; userId?: string } = {},
  ) =>
    `Bearer ${signAccessToken({
      sub: extra.userId ?? IDS.userSuperAdmin,
      roles,
      farmerId: extra.farmerId ?? null,
      customerId: null,
    })}`;

  beforeAll(() => {
    server = createApp().listen(0);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('requires dispute.farmer.mediate for admin endpoints and dispute.farmer.manage_own for farmer endpoints', async () => {
    expect((await request(server).get('/v1/admin/disputes')).status).toBe(401);
    expect(
      (await request(server).get('/v1/admin/disputes').set('Authorization', bearer([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]))).status,
    ).toBe(403);

    expect((await request(server).get('/v1/farmers/me/disputes')).status).toBe(401);
    expect(
      (await request(server).get('/v1/farmers/me/disputes').set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]))).status,
    ).toBe(403);
  });

  it('validates mediation body & Idempotency-Key with 422 before SQL', async () => {
    const auth = bearer([{ code: RoleCode.FARMER_ADMIN }]);
    const noKey = await request(server)
      .post(`/v1/admin/disputes/${newId()}/mediate`)
      .set('Authorization', auth)
      .send({ action: 'resolve', resolutionSummary: 'Agreed partial payout' });
    expect(noKey.status).toBe(422);

    const badAction = await request(server)
      .post(`/v1/admin/disputes/${newId()}/mediate`)
      .set('Authorization', auth)
      .set('Idempotency-Key', `dsp-${newId()}`)
      .send({ action: 'invalid', resolutionSummary: 'nope' });
    expect(badAction.status).toBe(422);
  });
});

describeIfDatabase('Batch B: Disputes lifecycle (PostgreSQL)', () => {
  let server: Server;
  const createdDisputeIds: string[] = [];

  const tokenFor = (
    userId: string,
    roles: Array<{ code: RoleCode }>,
    farmerId: string | null = null,
  ) => `Bearer ${signAccessToken({ sub: userId, roles, farmerId, customerId: null })}`;

  beforeAll(async () => {
    expect(await databaseReady('disputes')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    for (const id of createdDisputeIds) {
      await pool.query(`DELETE FROM dispute_notes WHERE dispute_id = $1`, [id]);
      await pool.query(`DELETE FROM disputes WHERE id = $1`, [id]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('farmer raises dispute -> admin mediates with wallet adjustment -> idempotent replay & notes', async () => {
    const farmerRow = await pool.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM farmers LIMIT 1`,
    );
    const adminRow = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE deleted_at IS NULL LIMIT 1`,
    );
    const farmerId = farmerRow.rows[0]!.id;
    const farmerUserId = farmerRow.rows[0]!.user_id;
    const adminUserId = adminRow.rows[0]!.id;

    const farmerAuth = tokenFor(farmerUserId, [{ code: RoleCode.FARMER }], farmerId);
    const adminAuth = tokenFor(adminUserId, [{ code: RoleCode.SUPER_ADMIN }]);

    const createRes = await request(server)
      .post('/v1/farmers/me/disputes')
      .set('Authorization', farmerAuth)
      .send({
        subject: 'Weight deduction mismatch on GRN',
        description: 'Weighed 120 kg on farm scale before dispatch.',
        claimAmount: '250.00',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe('OPEN');
    expect(createRes.body.disputeNumber).toMatch(/^DSP-/);
    createdDisputeIds.push(createRes.body.id);

    const listFarmerRes = await request(server)
      .get('/v1/farmers/me/disputes')
      .set('Authorization', farmerAuth);
    expect(listFarmerRes.status).toBe(200);
    expect(listFarmerRes.body.items.some((d: { id: string }) => d.id === createRes.body.id)).toBe(true);

    const noteRes = await request(server)
      .post(`/v1/admin/disputes/${createRes.body.id}/notes`)
      .set('Authorization', adminAuth)
      .send({ note: 'Checked warehouse weighbridge calibration logs.', isInternal: true });
    expect(noteRes.status).toBe(201);

    // Internal note hidden from farmer view, visible in admin view
    const farmerDetail = await request(server)
      .get(`/v1/farmers/me/disputes/${createRes.body.id}`)
      .set('Authorization', farmerAuth);
    expect(farmerDetail.status).toBe(200);
    expect(farmerDetail.body.notes).toHaveLength(0);

    const adminDetail = await request(server)
      .get(`/v1/admin/disputes/${createRes.body.id}`)
      .set('Authorization', adminAuth);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.notes).toHaveLength(1);

    const medKey = `med-${newId()}`;
    const medRes = await request(server)
      .post(`/v1/admin/disputes/${createRes.body.id}/mediate`)
      .set('Authorization', adminAuth)
      .set('Idempotency-Key', medKey)
      .send({
        action: 'resolve',
        resolutionSummary: 'Approved difference adjustment credit.',
        resolutionAmount: '150.00',
      });
    expect(medRes.status).toBe(200);
    expect(medRes.body.status).toBe('RESOLVED');
    expect(medRes.body.resolutionAmount).toBe('150.00');
    expect(medRes.body.payoutAdjustmentTxnId).toBeTruthy();

    // Idempotent replay
    const replayRes = await request(server)
      .post(`/v1/admin/disputes/${createRes.body.id}/mediate`)
      .set('Authorization', adminAuth)
      .set('Idempotency-Key', medKey)
      .send({
        action: 'resolve',
        resolutionSummary: 'Approved difference adjustment credit.',
        resolutionAmount: '150.00',
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.payoutAdjustmentTxnId).toBe(medRes.body.payoutAdjustmentTxnId);
  });
});
