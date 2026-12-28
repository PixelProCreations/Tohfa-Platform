import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { getPayoutBatchById, listPayoutBatches } from './payout-batches.js';

const bearer = (code: RoleCode) =>
  `Bearer ${signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code }], farmerId: null, customerId: null })}`;

const batchRow = (id: string) => ({
  id,
  batch_number: 'PB-20261228-ABCDEF',
  batch_date: '2026-12-28',
  status: 'PENDING',
  farmer_count: 1,
  total_amount: '4250.50',
  created_by: IDS.userSuperAdmin,
  created_at: new Date('2026-12-28T05:00:00.000Z'),
  cursor_ts: '2026-12-28T05:00:00.000000Z',
});

describe('BR-63: payout batch reads, RBAC and validation (real router, before any SQL)', () => {
  let server: Server;
  beforeAll(() => {
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-63: list and detail need a token and payout.view', async () => {
    for (const path of ['/v1/admin/payout-batches', `/v1/admin/payout-batches/${newId()}`]) {
      expect((await request(server).get(path)).status, path).toBe(401);
      const denied = await request(server).get(path).set('Authorization', bearer(RoleCode.CUSTOMER));
      expect(denied.status, path).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
    }
  });

  it('BR-63: bad filters, a foreign cursor and a non-UUID id are 422', async () => {
    const auth = bearer(RoleCode.SUPER_ADMIN);
    for (const path of ['?status=NOPE', '?from=2026-12-02&to=2026-12-01', '?from=2026-02-30', '?cursor=bad', '?extra=1', '/not-a-uuid']) {
      const res = await request(server).get(`/v1/admin/payout-batches${path}`).set('Authorization', auth);
      expect(res.status, path).toBe(422);
    }
  });

  it('BR-31: this API has no route that creates a batch', async () => {
    const res = await request(server)
      .post('/v1/admin/payout-batches')
      .set('Authorization', bearer(RoleCode.SUPER_ADMIN))
      .set('Idempotency-Key', newId())
      .send({ payoutIds: [newId()] });
    expect(res.status).toBe(404);
  });
});

describe('BR-63: payout batch reads (fake executor)', () => {
  it('BR-63: the list pages by an opaque cursor and returns Money strings', async () => {
    const ids = [newId(), newId()];
    const calls: unknown[][] = [];
    const db = {
      query: vi.fn(async (_text: string, params: unknown[]) => {
        calls.push(params);
        return { rows: ids.map(batchRow), rowCount: 2 };
      }),
    } as unknown as Executor;
    const page = await listPayoutBatches(db, { limit: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ id: ids[0], date: '2026-12-28', totalAmount: '4250.50', status: 'PENDING' });
    expect(page.page.hasMore).toBe(true);
    await listPayoutBatches(db, { limit: 1, cursor: page.page.nextCursor! });
    expect(calls[1]).toEqual(['2026-12-28T05:00:00.000000Z', ids[0], 2]);
  });

  it('BR-63: an unknown batch is 404', async () => {
    const db = { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) } as unknown as Executor;
    await expect(getPayoutBatchById(db, newId())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describeIfDatabase('BR-63: payout batch reads (PostgreSQL)', () => {
  let server: Server;
  const batchId = newId();
  const payoutIds = [newId(), newId()];

  beforeAll(async () => {
    expect(await databaseReady('payout_batches')).toBe(true);
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await pool.query(`DELETE FROM payouts WHERE id = ANY($1::uuid[])`, [payoutIds]);
    await pool.query(`DELETE FROM payout_batches WHERE id = $1`, [batchId]);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-63: a batch is listed and its detail carries its payouts', async () => {
    const farmerId = (await pool.query<{ id: string }>(`SELECT id FROM farmers LIMIT 1`)).rows[0]!.id;
    const adminId = (await pool.query<{ id: string }>(`SELECT id FROM users WHERE deleted_at IS NULL LIMIT 1`)).rows[0]!.id;
    await pool.query(
      `INSERT INTO payout_batches (id, batch_number, status, farmer_count, total_amount, created_by) VALUES ($1, $2, 'PENDING', 1, 4250.50, $3)`,
      [batchId, `PB-T-${batchId.slice(0, 8)}`, adminId],
    );
    await pool.query(
      `INSERT INTO payouts (id, payout_number, farmer_id, amount, mode, status, initiated_by, batch_id)
       VALUES ($1, $2, $5, 2500.00, 'IMPS', 'REQUESTED', $6, $7), ($3, $4, $5, 1750.50, 'NEFT', 'APPROVED', $6, $7)`,
      [payoutIds[0], `PAY-BF-${payoutIds[0]!.slice(0, 8)}`, payoutIds[1], `PAY-BF-${payoutIds[1]!.slice(0, 8)}`, farmerId, adminId, batchId],
    );
    const auth = bearer(RoleCode.SUPER_ADMIN);
    const list = await request(server).get('/v1/admin/payout-batches').set('Authorization', auth);
    expect(list.status).toBe(200);
    expect(list.body.items.some((b: { id: string }) => b.id === batchId)).toBe(true);
    const detail = await request(server).get(`/v1/admin/payout-batches/${batchId}`).set('Authorization', auth);
    expect(detail.status).toBe(200);
    expect(detail.body.payouts).toHaveLength(2);
  });
});
