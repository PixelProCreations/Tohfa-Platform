import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';

describe('Batch C: Admin wallet endpoints RBAC & validation', () => {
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

  it('requires authentication and wallet.cash_topup.process permission on all 3 admin wallet endpoints', async () => {
    for (const path of ['/v1/admin/wallets/transactions', '/v1/admin/wallets/flagged', '/v1/admin/wallets/summary']) {
      expect((await request(server).get(path)).status).toBe(401);
      const denied = await request(server)
        .get(path)
        .set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]));
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
    }
  });

  it('rejects malformed query parameters with 422', async () => {
    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    expect(
      (await request(server).get('/v1/admin/wallets/transactions?customerId=not-a-uuid').set('Authorization', auth)).status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/wallets/transactions?type=bogus').set('Authorization', auth)).status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/wallets/transactions?cursor=bad').set('Authorization', auth)).status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/wallets/flagged?cursor=bad').set('Authorization', auth)).status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/wallets/summary?from=2026-12-01&to=2026-11-01').set('Authorization', auth)).status,
    ).toBe(422);
  });
});

describeIfDatabase('Batch C: Admin wallet PostgreSQL endpoints', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode; warehouseId?: string }>) =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      roles,
      farmerId: null,
      customerId: null,
    })}`;

  beforeAll(async () => {
    expect(await databaseReady('wallets')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves /transactions (with type filters & pagination), /flagged, and /summary against live DB', async () => {
    const auth = bearer([{ code: RoleCode.TOHFA_ADMIN }]);

    const txnRes = await request(server)
      .get('/v1/admin/wallets/transactions?type=top-up&limit=5')
      .set('Authorization', auth);
    expect(txnRes.status).toBe(200);
    expect(Array.isArray(txnRes.body.items)).toBe(true);
    expect(txnRes.body.page).toHaveProperty('hasMore');

    const custTxnRes = await request(server)
      .get(`/v1/admin/wallets/transactions?customerId=${newId()}`)
      .set('Authorization', auth);
    expect(custTxnRes.status).toBe(200);
    expect(custTxnRes.body.items).toEqual([]);

    const flaggedRes = await request(server)
      .get('/v1/admin/wallets/flagged?limit=10')
      .set('Authorization', auth);
    expect(flaggedRes.status).toBe(200);
    expect(Array.isArray(flaggedRes.body.items)).toBe(true);

    const summaryRes = await request(server)
      .get('/v1/admin/wallets/summary?from=2026-01-01&to=2026-12-31')
      .set('Authorization', auth);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body).toMatchObject({
      totalLiability: expect.stringMatching(/^-?\d+\.\d{2}$/),
      activeWallets: expect.any(Number),
      totalTopups: expect.stringMatching(/^-?\d+\.\d{2}$/),
      topupCount: expect.any(Number),
    });
  });
});
