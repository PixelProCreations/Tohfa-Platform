import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';

describe('Batch G, H, I: RBAC & validation', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode; warehouseId?: string }>, userId = IDS.userSuperAdmin) =>
    `Bearer ${signAccessToken({
      sub: userId,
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

  it('enforces RBAC on pest catalog, treatment guides, platform accounts, and approvals', async () => {
    expect((await request(server).get('/v1/admin/pest-library')).status).toBe(401);
    expect((await request(server).get('/v1/admin/treatment-guides')).status).toBe(401);
    expect((await request(server).get('/v1/admin/platform-accounts')).status).toBe(401);
    expect((await request(server).get('/v1/admin/approvals')).status).toBe(401);

    expect(
      (await request(server).get('/v1/admin/pest-library').set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]))).status,
    ).toBe(403);
    expect(
      (await request(server).post('/v1/admin/pest-library').set('Authorization', bearer([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }])).send({ name: 'X', category: 'Pest' })).status,
    ).toBe(403);
    expect(
      (await request(server).get('/v1/admin/platform-accounts').set('Authorization', bearer([{ code: RoleCode.TOHFA_ADMIN }]))).status,
    ).toBe(403);
    expect(
      (await request(server).get('/v1/admin/approvals').set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]))).status,
    ).toBe(403);
  });

  it('rejects malformed payloads with 422', async () => {
    const sa = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    expect(
      (await request(server).post('/v1/admin/platform-accounts').set('Authorization', sa).send({ accountName: 'Ops', bankName: 'HDFC', accountNumber: '123', ifscCode: 'BAD' })).status,
    ).toBe(422);
    expect(
      (await request(server).post('/v1/admin/treatment-guides').set('Authorization', sa).send({ title: 'Neem spray', method: 'nuclear', summary: 'bad method' })).status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/approvals?types=bogus').set('Authorization', sa)).status,
    ).toBe(422);
  });
});

describeIfDatabase('Batch G, H, I: PostgreSQL end-to-end flows', () => {
  let server: Server;
  const createdPestIds: string[] = [];
  const createdGuideIds: string[] = [];
  const createdAccountIds: string[] = [];

  beforeAll(async () => {
    expect(await databaseReady('treatment_guides')).toBe(true);
    expect(await databaseReady('platform_bank_accounts')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    if (createdGuideIds.length > 0) {
      await pool.query(`DELETE FROM treatment_guides WHERE id = ANY($1::uuid[])`, [createdGuideIds]);
    }
    if (createdPestIds.length > 0) {
      await pool.query(`DELETE FROM pest_library WHERE id = ANY($1::uuid[])`, [createdPestIds]);
    }
    if (createdAccountIds.length > 0) {
      await pool.query(`DELETE FROM platform_bank_accounts WHERE id = ANY($1::uuid[])`, [createdAccountIds]);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('creates and reads pest catalog entries, treatment guides, platform bank accounts, and approvals inbox', async () => {
    const userRow = await pool.query<{ id: string }>(`SELECT id FROM users WHERE deleted_at IS NULL LIMIT 1`);
    const adminId = userRow.rows[0]!.id;
    const sa = `Bearer ${signAccessToken({ sub: adminId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null })}`;

    // Batch G: pest library create + list + detail
    const pestRes = await request(server)
      .post('/v1/admin/pest-library')
      .set('Authorization', sa)
      .send({
        name: `Test Aphid ${newId().slice(0, 8)}`,
        scientificName: 'Aphidoidea sp.',
        category: 'insect',
        riskLevel: 'High',
        crops: ['Carrot'],
        symptoms: ['Curled leaves'],
        organicTreatments: ['Neem oil'],
      });
    expect(pestRes.status).toBe(201);
    createdPestIds.push(pestRes.body.id);

    const pestListRes = await request(server)
      .get('/v1/admin/pest-library?category=insect')
      .set('Authorization', sa);
    expect(pestListRes.status).toBe(200);
    expect(pestListRes.body.items.some((p: { id: string }) => p.id === pestRes.body.id)).toBe(true);

    const pestGetRes = await request(server)
      .get(`/v1/admin/pest-library/${pestRes.body.id}`)
      .set('Authorization', sa);
    expect(pestGetRes.status).toBe(200);

    // Batch G: treatment guides create + list
    const guideRes = await request(server)
      .post('/v1/admin/treatment-guides')
      .set('Authorization', sa)
      .send({
        pestId: pestRes.body.id,
        cropName: 'Carrot',
        title: 'Neem Oil Foliar Spray',
        method: 'organic',
        summary: 'Apply diluted cold-pressed neem oil in late afternoon.',
        applicationSteps: ['Mix 3ml per liter', 'Spray leaf undersides'],
        phiDays: 2,
      });
    expect(guideRes.status).toBe(201);
    createdGuideIds.push(guideRes.body.id);

    const guideListRes = await request(server)
      .get(`/v1/admin/treatment-guides?pestId=${pestRes.body.id}&method=organic`)
      .set('Authorization', sa);
    expect(guideListRes.status).toBe(200);
    expect(guideListRes.body.items.some((g: { id: string }) => g.id === guideRes.body.id)).toBe(true);

    // Batch H: platform bank accounts CRUD
    const acctRes = await request(server)
      .post('/v1/admin/platform-accounts')
      .set('Authorization', sa)
      .send({
        accountName: 'TOHFA Escrow Settlement',
        bankName: 'HDFC Bank',
        accountNumber: '50200012345678',
        ifscCode: 'HDFC0001234',
        branch: 'Ooty Main',
        accountType: 'ESCROW',
        purpose: 'PAYOUTS',
        isPrimary: true,
      });
    expect(acctRes.status).toBe(201);
    expect(acctRes.body.accountNumberMasked).toBe('****5678');
    createdAccountIds.push(acctRes.body.id);

    const patchAcctRes = await request(server)
      .patch(`/v1/admin/platform-accounts/${acctRes.body.id}`)
      .set('Authorization', sa)
      .send({ isActive: false });
    expect(patchAcctRes.status).toBe(200);
    expect(patchAcctRes.body.isActive).toBe(false);

    const listAcctRes = await request(server)
      .get('/v1/admin/platform-accounts')
      .set('Authorization', sa);
    expect(listAcctRes.status).toBe(200);
    expect(listAcctRes.body.items.some((a: { id: string }) => a.id === acctRes.body.id)).toBe(true);

    // Batch I: unified approvals inbox
    const approvalsRes = await request(server)
      .get('/v1/admin/approvals?types=payout,listing,application,return,expense,document&status=pending')
      .set('Authorization', sa);
    expect(approvalsRes.status).toBe(200);
    expect(Array.isArray(approvalsRes.body.items)).toBe(true);
    expect(approvalsRes.body.totals).toMatchObject({
      payout: expect.any(Number),
      listing: expect.any(Number),
      application: expect.any(Number),
      return: expect.any(Number),
      expense: expect.any(Number),
      document: expect.any(Number),
    });
  });
});
