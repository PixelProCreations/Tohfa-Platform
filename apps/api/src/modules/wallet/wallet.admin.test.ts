import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { listAdminWalletTransactions, listFlaggedWallets } from './wallet.admin.js';

describe('BR-18: Admin wallet reads, RBAC & validation', () => {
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

  it('BR-18: requires authentication and wallet.cash_topup.process on both admin wallet reads', async () => {
    for (const path of ['/v1/admin/wallets/transactions', '/v1/admin/wallets/flagged']) {
      expect((await request(server).get(path)).status).toBe(401);
      const denied = await request(server)
        .get(path)
        .set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]));
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
    }
  });

  it('BR-18: rejects malformed query parameters with 422', async () => {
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
      (await request(server).get('/v1/admin/wallets/transactions?from=2026-12-01&to=2026-11-01').set('Authorization', auth)).status,
    ).toBe(422);
  });
});

describe('BR-18: Admin wallet reads (fake executor)', () => {
  const capture = (rows: unknown[] = []) => {
    const texts: string[] = [];
    const db = {
      query: vi.fn(async (text: string) => {
        texts.push(text);
        return { rows, rowCount: rows.length };
      }),
    } as unknown as Executor;
    return { db, texts };
  };

  it('BR-18: every type group compares as text, so a type the database enum lacks (TRANSFER_FEE before 0267) matches nothing instead of failing', async () => {
    for (const type of ['top-up', 'deduction', 'refund'] as const) {
      const { db, texts } = capture();
      await listAdminWalletTransactions(db, { type, limit: 20 });
      expect(texts[0], type).toMatch(/t\.type::text (IN|=)/);
    }
  });

  it('BR-18: both reads are SELECTs only (the ledger is append-only and balances are never written)', async () => {
    const { db, texts } = capture();
    await listAdminWalletTransactions(db, { limit: 20 });
    await listFlaggedWallets(db, { limit: 20 });
    expect(texts).toHaveLength(2);
    for (const text of texts) expect(text).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });

  it('BR-18: a flagged wallet names every reason and keeps the balance as Money', async () => {
    const { db } = capture([
      {
        id: newId(), owner_type: 'CUSTOMER', customer_id: newId(), farmer_id: null, owner_name: 'Asha', balance: '-0.10',
        status: 'FROZEN', recent_txn_count: 5, pending_reconcile: true,
      },
    ]);
    const { items } = await listFlaggedWallets(db, { limit: 20 });
    expect(items[0]!.balance).toBe('-0.10');
    expect(items[0]!.flags).toEqual(['NEGATIVE_BALANCE', 'FROZEN', 'UNUSUAL_ACTIVITY', 'PENDING_RECONCILIATION']);
  });
});

describeIfDatabase('BR-18: Admin wallet reads (PostgreSQL)', () => {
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

  it('BR-18: serves /transactions (with type filters) and /flagged', async () => {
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
  });
});
