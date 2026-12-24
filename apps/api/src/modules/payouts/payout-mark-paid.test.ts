/**
 * BR-250: an admin records that an APPROVED payout has been paid by the bank.
 *
 * Unit tests run the service against a fake repo. The real-database block
 * (gated on DATABASE_URL) goes through the real router and COMMITS rows, like
 * payout-idempotency.test.ts, so run it against a throwaway / CI database.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { idempotencyStore } from '../../http/idempotency.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { aScope, databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { randomMobile } from '../../test/dbFixtures.js';
import { eventBus } from '../../events/bus.js';
import { createPayoutsService, pollProcessingPayouts } from './payouts.service.js';
import { payoutsRepo, type PayoutRepo, type PayoutRow } from './payouts.repo.js';

// ---------------------------------------------------------------------------
// Unit — fake repo, recording executor
// ---------------------------------------------------------------------------

describe('BR-250: mark a payout PAID (service, fake repo)', () => {
  const admin = { userId: newId(), roles: [{ code: 'SUPER_ADMIN' as const }], farmerId: null, customerId: null };
  const scope = aScope({ permission: 'payout.mark_paid' });

  function payoutRow(status: string): PayoutRow {
    return {
      id: newId(), payout_number: 'PO-2026-000250', farmer_id: newId(), farmer_name: 'Test Farmer',
      amount: '500.00', mode: 'IMPS', status, requires_dual_approval: false, initiated_by: newId(),
      released_by: null, released_at: null, gateway_payout_id: null, failure_reason: null, paid_at: null,
      remarks: null, created_at: new Date(), updated_at: null,
    } as PayoutRow;
  }

  /** A service over one payout row. Every query run on the transaction is recorded. */
  function harness(status: string) {
    const row = payoutRow(status);
    const txQueries: string[] = [];
    const tx = {
      query: async (sql: string) => {
        txQueries.push(sql);
        return { rows: [{ id: 1 }], rowCount: 1 };
      },
    } as unknown as Executor;
    const markPayoutPaid = vi.fn(
      async (db: Executor, p: { payoutId: string; bankReference: string; paidAt: Date; paidBy: string }) => {
        expect(db).toBe(tx);
        row.status = 'PAID';
        row.paid_at = p.paidAt;
        row.bank_reference = p.bankReference;
        row.paid_by = p.paidBy;
        return true;
      },
    );
    const svc = createPayoutsService({
      repo: {
        findPayoutById: async () => ({ payout: { ...row }, approvals: [] }),
        markPayoutPaid,
        getFarmerUserId: async () => null,
      } as unknown as PayoutRepo,
      runTx: async (fn) => fn(tx),
      idempotency: createInMemoryIdempotencyStore(),
    });
    const auditInserts = () => txQueries.filter((q) => /INSERT INTO audit_log/i.test(q)).length;
    return { svc, row, markPayoutPaid, auditInserts };
  }

  it('BR-250: mark-paid moves an APPROVED payout to PAID with the bank reference', async () => {
    const { svc, row, markPayoutPaid } = harness('APPROVED');
    const before = Date.now();
    const res = await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR123456789' }, newId());
    expect(markPayoutPaid).toHaveBeenCalledTimes(1);
    const call = markPayoutPaid.mock.calls[0]![1];
    expect(call).toMatchObject({ payoutId: row.id, bankReference: 'UTR123456789', paidBy: admin.userId });
    // paidAt omitted: defaults to now.
    expect(call.paidAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(call.paidAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(res).toMatchObject({ id: row.id, status: 'PAID', bankReference: 'UTR123456789', paidBy: admin.userId });
    expect(res.paidAt).toBe(call.paidAt.toISOString());
  });

  it('BR-250: mark-paid stores the paid date the admin gives', async () => {
    const { svc, row, markPayoutPaid } = harness('APPROVED');
    const paidAt = '2026-11-30T10:15:00.000Z';
    const res = await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR1', paidAt }, newId());
    expect(markPayoutPaid.mock.calls[0]![1].paidAt.toISOString()).toBe(paidAt);
    expect(res.paidAt).toBe(paidAt);
  });

  it('BR-250: replaying the same Idempotency-Key changes nothing the second time', async () => {
    const { svc, row, markPayoutPaid, auditInserts } = harness('APPROVED');
    const key = newId();
    const first = await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR9' }, key);
    const replay = await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR9' }, key);
    expect(replay).toEqual(first);
    expect(markPayoutPaid).toHaveBeenCalledTimes(1);
    expect(auditInserts()).toBe(1);
    // A different reference under the same key is a different request.
    await expect(
      svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR-OTHER' }, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED', status: 409 });
  });

  it('BR-250: a missing Idempotency-Key is 422 and writes nothing', async () => {
    const { svc, row, markPayoutPaid, auditInserts } = harness('APPROVED');
    await expect(svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR1' }, undefined)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(markPayoutPaid).not.toHaveBeenCalled();
    expect(auditInserts()).toBe(0);
  });

  it.each(['REQUESTED', 'PENDING_APPROVAL', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED', 'REJECTED'])(
    'BR-250: marking a payout that is not APPROVED is refused (409) and changes nothing (%s)',
    async (status) => {
      const { svc, row, markPayoutPaid, auditInserts } = harness(status);
      await expect(
        svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR1' }, newId()),
      ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION', status: 409 });
      expect(markPayoutPaid).not.toHaveBeenCalled();
      expect(auditInserts()).toBe(0);
    },
  );

  it('BR-250: a paid date in the future is 422 and writes nothing', async () => {
    const { svc, row, markPayoutPaid, auditInserts } = harness('APPROVED');
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(
      svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR1', paidAt: future }, newId()),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 422 });
    expect(markPayoutPaid).not.toHaveBeenCalled();
    expect(auditInserts()).toBe(0);
  });

  it('BR-250: writes exactly one audit_log row in the same transaction as the status change', async () => {
    const { svc, row, auditInserts } = harness('APPROVED');
    await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR1' }, newId());
    // The recording executor is the one markPayoutPaid asserted it was given: both writes share it.
    expect(auditInserts()).toBe(1);
  });

  it('BR-250: an unknown payout is 404 and writes nothing', async () => {
    const markPayoutPaid = vi.fn();
    const svc = createPayoutsService({
      repo: { findPayoutById: async () => null, markPayoutPaid } as unknown as PayoutRepo,
      runTx: async (fn) => fn({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Executor),
      idempotency: createInMemoryIdempotencyStore(),
    });
    await expect(
      svc.markPayoutPaid(admin, scope, newId(), { bankReference: 'UTR1' }, newId()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(markPayoutPaid).not.toHaveBeenCalled();
  });
});

describe('BR-351: payout notifications say what actually happened (service, fake repo)', () => {
  const admin = { userId: newId(), roles: [{ code: 'SUPER_ADMIN' as const }], farmerId: null, customerId: null };
  const scope = aScope({ permission: 'payout.mark_paid' });
  const FARMER_USER = newId();

  function harness(status: string) {
    const row = {
      id: newId(), payout_number: 'PO-2026-000320', farmer_id: newId(), farmer_name: 'Test Farmer',
      amount: '500.00', mode: 'IMPS', status, requires_dual_approval: false, initiated_by: newId(),
      released_by: null, released_at: null, gateway_payout_id: null, failure_reason: null, paid_at: null,
      remarks: null, created_at: new Date(), updated_at: null,
    } as PayoutRow;
    const tx = { query: async () => ({ rows: [{ id: 1 }], rowCount: 1 }) } as unknown as Executor;
    const svc = createPayoutsService({
      repo: {
        findPayoutById: async () => ({ payout: { ...row }, approvals: [] }),
        markPayoutPaid: async () => {
          row.status = 'PAID';
          return true;
        },
        getFarmerUserId: async () => FARMER_USER,
      } as unknown as PayoutRepo,
      runTx: async (fn) => fn(tx),
      idempotency: createInMemoryIdempotencyStore(),
    });
    return { svc, row };
  }

  it('BR-351: marking a payout PAID publishes payout.paid to the farmer once; a replay and a refused mark publish nothing', async () => {
    const publish = vi.spyOn(eventBus, 'publish').mockResolvedValue(undefined);
    try {
      const { svc, row } = harness('APPROVED');
      const key = newId();
      await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR320' }, key);
      await svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR320' }, key);
      await expect(svc.markPayoutPaid(admin, scope, row.id, { bankReference: 'UTR320' }, newId())).rejects.toMatchObject({ status: 409 });

      expect(publish.mock.calls).toEqual([
        ['payout.paid', { userId: FARMER_USER, payoutId: row.id, amount: '500.00', reference: 'PO-2026-000320' }],
      ]);
    } finally {
      publish.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// Integration — real database, real router
// ---------------------------------------------------------------------------

describeIfDatabase('BR-250: mark a payout PAID (real database)', () => {
  const server = createApp().listen(0);
  const createdUsers: string[] = [];
  const createdFarmers: string[] = [];

  type Role = 'SUPER_ADMIN' | 'TOHFA_ADMIN' | 'MAIN_WH_ADMIN' | 'SUB_WH_ADMIN' | 'FARMER_ADMIN' | 'FARMER' | 'CUSTOMER';
  interface User {
    userId: string;
    token: string;
  }

  async function makeUser(role: Role): Promise<User> {
    const userId = newId();
    createdUsers.push(userId);
    const userType = role === 'FARMER' ? 'FARMER' : role === 'CUSTOMER' ? 'CUSTOMER' : 'ADMIN';
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'Mark Paid Test User', $3, 'ACTIVE')`,
      [userId, randomMobile(), userType],
    );
    return { userId, token: signAccessToken({ sub: userId, roles: [{ code: role }], customerId: null, farmerId: null }) };
  }

  async function makeFarmer(): Promise<string> {
    const userId = newId();
    createdUsers.push(userId);
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'Mark Paid Farmer', 'FARMER', 'ACTIVE')`,
      [userId, randomMobile()],
    );
    const farmerId = newId();
    createdFarmers.push(farmerId);
    await pool.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
      farmerId,
      userId,
      `TOHFA-MPD-${farmerId.slice(0, 8)}`,
    ]);
    return farmerId;
  }

  const createPayout = async (admin: User, farmerId: string, amount: string) => {
    const res = await request(server)
      .post('/v1/admin/payouts')
      .set('Authorization', `Bearer ${admin.token}`)
      .set('Idempotency-Key', newId())
      .send({ farmerId, amount, mode: 'NEFT' });
    expect(res.status).toBe(201);
    return res.body as { id: string; status: string };
  };

  const markPaid = (user: User, payoutId: string, body: object, key?: string) => {
    const req = request(server).post(`/v1/admin/payouts/${payoutId}/mark-paid`).set('Authorization', `Bearer ${user.token}`);
    return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
  };

  const count = async (sql: string, params: unknown[]): Promise<number> =>
    Number((await pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const auditRows = (payoutId: string) =>
    count(`SELECT count(*)::text AS n FROM audit_log WHERE entity_id = $1 AND action_code = 'payout.mark_paid'`, [payoutId]);
  const keyRows = (actorId: string) =>
    count(`SELECT count(*)::text AS n FROM idempotency_keys WHERE actor_user_id = $1 AND operation = 'payout.mark_paid'`, [actorId]);
  const payoutState = async (payoutId: string) =>
    (
      await pool.query<{ status: string; bank_reference: string | null; paid_by: string | null; paid_at: Date | null }>(
        `SELECT status::text AS status, bank_reference, paid_by, paid_at FROM payouts WHERE id = $1`,
        [payoutId],
      )
    ).rows[0]!;
  const walletTxnRows = (farmerId: string) =>
    count(
      `SELECT count(*)::text AS n FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id WHERE w.farmer_id = $1`,
      [farmerId],
    );

  beforeAll(async () => {
    if (!(await databaseReady('payouts')) || !(await databaseReady('idempotency_keys'))) {
      throw new Error('database is not migrated (needs payouts and idempotency_keys): run `pnpm db:migrate`');
    }
    const col = await pool.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'payouts' AND column_name = 'bank_reference'`,
    );
    if (col.rowCount === 0) throw new Error('payouts.bank_reference is missing: apply migration 0218_payout_mark_paid.sql');
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const farmerId of createdFarmers) {
      await pool.query(`DELETE FROM payout_approvals WHERE payout_id IN (SELECT id FROM payouts WHERE farmer_id = $1)`, [farmerId]).catch(() => undefined);
      await pool.query(`DELETE FROM payouts WHERE farmer_id = $1`, [farmerId]).catch(() => undefined);
      await pool.query(`DELETE FROM farmers WHERE id = $1`, [farmerId]).catch(() => undefined);
    }
    for (const userId of createdUsers) {
      await pool.query(`DELETE FROM idempotency_keys WHERE actor_user_id = $1`, [userId]).catch(() => undefined);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]).catch(() => undefined);
    }
  });

  it('BR-250: mark-paid moves an APPROVED payout to PAID with the bank reference', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const payout = await createPayout(admin, await makeFarmer(), '500.00');
    expect(payout.status).toBe('APPROVED');
    const paidAt = '2026-11-30T10:15:00.000Z';
    const res = await markPaid(admin, payout.id, { bankReference: 'UTR250000001', paidAt }, newId());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: payout.id, status: 'PAID', bankReference: 'UTR250000001', paidAt, paidBy: admin.userId });
    const row = await payoutState(payout.id);
    expect(row.status).toBe('PAID');
    expect(row.bank_reference).toBe('UTR250000001');
    expect(row.paid_by).toBe(admin.userId);
    expect(row.paid_at!.toISOString()).toBe(paidAt);
    expect(await auditRows(payout.id)).toBe(1);
  });

  it('BR-351: the settlement poll publishes payout.paid for a payout it moves PROCESSING -> PAID, once', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const farmerId = await makeFarmer();
    const payout = await createPayout(admin, farmerId, '640.00');
    const gatewayId = `gw-br320-${payout.id}`;
    await pool.query(`UPDATE payouts SET status = 'PROCESSING', gateway_payout_id = $2 WHERE id = $1`, [payout.id, gatewayId]);
    const farmerUser = (await pool.query<{ user_id: string }>(`SELECT user_id FROM farmers WHERE id = $1`, [farmerId])).rows[0]!.user_id;
    const seen: unknown[] = [];
    const unsub = eventBus.subscribe('payout.paid', (p) => {
      if (p.payoutId === payout.id) seen.push(p);
    });
    try {
      const settleOnlyMine = async (g: string | null) => (g === gatewayId ? 'SETTLED' : 'PENDING') as 'SETTLED' | 'PENDING';
      await pollProcessingPayouts(100000, settleOnlyMine);
      await pollProcessingPayouts(100000, settleOnlyMine);
      expect((await payoutState(payout.id)).status).toBe('PAID');
      expect(seen).toEqual([{ userId: farmerUser, payoutId: payout.id, amount: '640.00', reference: expect.stringMatching(/^PO-/) }]);
    } finally {
      unsub();
    }
  });

  it('BR-250: a TOHFA Admin may mark a payout paid; paidAt defaults to now', async () => {
    const sa = await makeUser('SUPER_ADMIN');
    const ta = await makeUser('TOHFA_ADMIN');
    const payout = await createPayout(sa, await makeFarmer(), '700.00');
    const res = await markPaid(ta, payout.id, { bankReference: 'UTR250000002' }, newId());
    expect(res.status).toBe(200);
    expect(Math.abs(Date.parse(res.body.paidAt as string) - Date.now())).toBeLessThan(60_000);
  });

  it('BR-250: replaying the same Idempotency-Key changes nothing the second time', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const payout = await createPayout(admin, await makeFarmer(), '500.00');
    const key = newId();
    const first = await markPaid(admin, payout.id, { bankReference: 'UTR250000003' }, key);
    expect(first.status).toBe(200);
    const stateAfterFirst = await payoutState(payout.id);
    const replay = await markPaid(admin, payout.id, { bankReference: 'UTR250000003' }, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await payoutState(payout.id)).toEqual(stateAfterFirst);
    expect(await auditRows(payout.id)).toBe(1);
    expect(await keyRows(admin.userId)).toBe(1);
    // The same request with a NEW key is a state error: the key is what made the first one repeatable.
    const fresh = await markPaid(admin, payout.id, { bankReference: 'UTR250000003' }, newId());
    expect(fresh.status).toBe(409);
    expect(fresh.body.code).toBe('INVALID_STATE_TRANSITION');
    const clash = await markPaid(admin, payout.id, { bankReference: 'UTR-DIFFERENT' }, key);
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await auditRows(payout.id)).toBe(1);
  });

  it('BR-250: marking a payout that is not APPROVED is refused (409) and changes nothing', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const payout = await createPayout(admin, await makeFarmer(), '18400.00');
    expect(payout.status).toBe('PENDING_APPROVAL');
    const before = await payoutState(payout.id);
    const res = await markPaid(admin, payout.id, { bankReference: 'UTR250000004' }, newId());
    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('INVALID_STATE_TRANSITION');
    expect(await payoutState(payout.id)).toEqual(before);
    expect(await auditRows(payout.id)).toBe(0);
    expect(await keyRows(admin.userId)).toBe(0);
  });

  it.each([
    ['missing Idempotency-Key', undefined, { bankReference: 'UTR1' }],
    ['missing bankReference', 'key', {}],
    ['blank bankReference', 'key', { bankReference: '   ' }],
    ['unknown body field', 'key', { bankReference: 'UTR1', amount: '1.00' }],
  ])('BR-250: a request with a %s is 422 and changes nothing', async (_n, key, body) => {
    const admin = await makeUser('SUPER_ADMIN');
    const payout = await createPayout(admin, await makeFarmer(), '500.00');
    const res = await markPaid(admin, payout.id, body, key === undefined ? undefined : newId());
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect((await payoutState(payout.id)).status).toBe('APPROVED');
    expect(await auditRows(payout.id)).toBe(0);
  });

  it('BR-250: writes exactly one audit_log row in the same transaction (a forced failure after the update leaves no PAID status and no audit row)', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const payout = await createPayout(admin, await makeFarmer(), '500.00');
    // The real repo, real transaction and real key store, except that the read-back
    // which follows the UPDATE and the audit insert fails. Both writes must vanish.
    let reads = 0;
    const failingRepo: PayoutRepo = {
      ...payoutsRepo,
      findPayoutById(db, id, forUpdate) {
        reads += 1;
        if (reads === 2) throw new Error('forced failure after the update');
        return payoutsRepo.findPayoutById.call(payoutsRepo, db, id, forUpdate);
      },
    };
    const svc = createPayoutsService({ repo: failingRepo, runTx: withTransaction, idempotency: idempotencyStore });
    const actor = { userId: admin.userId, roles: [{ code: 'SUPER_ADMIN' as const }], farmerId: null, customerId: null };
    await expect(
      svc.markPayoutPaid(actor, aScope({ permission: 'payout.mark_paid', userId: admin.userId }), payout.id, { bankReference: 'UTR250000005' }, newId()),
    ).rejects.toThrow('forced failure after the update');
    expect(reads).toBe(2);
    const row = await payoutState(payout.id);
    expect(row.status).toBe('APPROVED');
    expect(row.bank_reference).toBeNull();
    expect(row.paid_by).toBeNull();
    expect(row.paid_at).toBeNull();
    expect(await auditRows(payout.id)).toBe(0);
    expect(await keyRows(admin.userId)).toBe(0);

    // And on success exactly one audit row, carrying the before/after status.
    const ok = await markPaid(admin, payout.id, { bankReference: 'UTR250000005' }, newId());
    expect(ok.status).toBe(200);
    expect(await auditRows(payout.id)).toBe(1);
    const audit = await pool.query<{ before: { status: string }; after: { status: string; bankReference: string } }>(
      `SELECT before, after FROM audit_log WHERE entity_id = $1 AND action_code = 'payout.mark_paid'`,
      [payout.id],
    );
    expect(audit.rows[0]!.before.status).toBe('APPROVED');
    expect(audit.rows[0]!.after).toMatchObject({ status: 'PAID', bankReference: 'UTR250000005' });
  });

  it.each<Role>(['MAIN_WH_ADMIN', 'SUB_WH_ADMIN', 'FARMER_ADMIN', 'FARMER', 'CUSTOMER'])(
    'BR-250: a user without the permission gets 403 and an out-of-scope payout is 404 (%s is 403)',
    async (role) => {
      const sa = await makeUser('SUPER_ADMIN');
      const payout = await createPayout(sa, await makeFarmer(), '500.00');
      const other = await makeUser(role);
      const res = await markPaid(other, payout.id, { bankReference: 'UTR250000006' }, newId());
      expect(res.status).toBe(403);
      expect((await payoutState(payout.id)).status).toBe('APPROVED');
      expect(await auditRows(payout.id)).toBe(0);
    },
  );

  it('BR-250: a user without the permission gets 403 and an out-of-scope payout is 404 (unknown id is 404, nothing claimed)', async () => {
    // Every grant of payout.mark_paid is `all`, so the only payout outside a holder's
    // reach is one that does not exist; it gets the same body as any other 404.
    const sa = await makeUser('SUPER_ADMIN');
    const res = await markPaid(sa, newId(), { bankReference: 'UTR250000007' }, newId());
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(await keyRows(sa.userId)).toBe(0);
  });

  it('BR-250: marking paid writes no wallet ledger row and the ledgers stay append-only', async () => {
    const admin = await makeUser('SUPER_ADMIN');
    const farmerId = await makeFarmer();
    const payout = await createPayout(admin, farmerId, '500.00');
    const walletBefore = await walletTxnRows(farmerId);
    const res = await markPaid(admin, payout.id, { bankReference: 'UTR250000008' }, newId());
    expect(res.status).toBe(200);
    expect(await walletTxnRows(farmerId)).toBe(walletBefore);
    const link = await pool.query<{ wallet_txn_id: string | null }>(`SELECT wallet_txn_id FROM payouts WHERE id = $1`, [payout.id]);
    expect(link.rows[0]!.wallet_txn_id).toBeNull();
    const auditId = (
      await pool.query<{ id: string }>(`SELECT id::text AS id FROM audit_log WHERE entity_id = $1 AND action_code = 'payout.mark_paid'`, [payout.id])
    ).rows[0]!.id;
    await expect(pool.query(`UPDATE audit_log SET action_code = action_code WHERE id = $1`, [auditId])).rejects.toThrow();
    await expect(pool.query(`DELETE FROM audit_log WHERE id = $1`, [auditId])).rejects.toThrow();
  });
});
