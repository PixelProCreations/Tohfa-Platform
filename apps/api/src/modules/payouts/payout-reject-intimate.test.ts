/**
 * BR-234: an admin rejects a waiting farmer payout, or sends the farmer a notice about an approved one.
 *
 * Service against a fake repo and an all-or-nothing fake transaction (no database), plus the real
 * router for the checks that run before any SQL. The PostgreSQL cases (dues released, real audit
 * rows) are in payouts.test.ts.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { eventBus } from '../../events/bus.js';
import { anActor, aRole, aScope, IDS, newId } from '../../test/factories.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { payoutsRepo, type PayoutRepo, type PayoutRow } from './payouts.repo.js';
import { createPayoutsService } from './payouts.service.js';

const actor = anActor({ roles: [aRole(RoleCode.SUPER_ADMIN)] });
const scope = aScope({ level: ScopeLevel.ALL, permission: 'payout.reject', roleCode: RoleCode.SUPER_ADMIN });

function aPayout(status: string): PayoutRow {
  return {
    id: newId(),
    payout_number: 'PO-2026-000001',
    farmer_id: IDS.farmer,
    farmer_name: 'Test Farmer',
    amount: '12000.00',
    mode: 'IMPS',
    status,
    requires_dual_approval: true,
    initiated_by: newId(),
    released_by: null,
    released_at: null,
    gateway_payout_id: null,
    failure_reason: null,
    paid_at: null,
    remarks: null,
    created_at: new Date(),
    updated_at: null,
  } as PayoutRow;
}

function harness(status: string, opts: { failAudit?: boolean } = {}) {
  const state = { payout: aPayout(status), audits: [] as unknown[][], updates: 0, locked: [] as boolean[] };
  const tx = {
    query: vi.fn(async (text: string, params: unknown[]) => {
      if (/INSERT INTO audit_log/i.test(text)) {
        if (opts.failAudit === true) throw new Error('audit_log unavailable');
        state.audits.push(params);
        return { rows: [{ id: newId() }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }),
  } as unknown as Executor;
  const repo = {
    async findPayoutById(_db: Executor, id: string, lock?: boolean) {
      state.locked.push(lock === true);
      return id === state.payout.id ? { payout: { ...state.payout }, approvals: [] } : null;
    },
    async updatePayoutStatus(
      _db: Executor,
      p: { status: string; rejectedBy?: string; rejectedAt?: Date; rejectionReason?: string; intimatedAt?: Date },
    ) {
      state.updates += 1;
      state.payout = {
        ...state.payout,
        status: p.status,
        rejected_by: p.rejectedBy ?? null,
        rejected_at: p.rejectedAt ?? null,
        rejection_reason: p.rejectionReason ?? null,
        intimated_at: p.intimatedAt ?? null,
      } as PayoutRow;
    },
    getFarmerUserId: async () => IDS.userFarmer,
  } as unknown as PayoutRepo;
  const svc = createPayoutsService({
    repo,
    idempotency: createInMemoryIdempotencyStore(),
    runTx: async (fn) => {
      const before = { ...state.payout };
      try {
        return await fn(tx);
      } catch (err) {
        state.payout = before;
        throw err;
      }
    },
  });
  return { svc, state };
}

describe('BR-234: payout rejection (fake repo)', () => {
  let publish: MockInstance<typeof eventBus.publish>;
  beforeEach(() => {
    publish = vi.spyOn(eventBus, 'publish').mockResolvedValue(undefined);
  });
  afterEach(() => {
    publish.mockRestore();
  });

  it.each(['REQUESTED', 'PENDING_APPROVAL'])('BR-234a: a %s payout becomes REJECTED with the reason, the actor and one audit row', async (from) => {
    const { svc, state } = harness(from);
    const res = await svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Bank mismatch' }, newId());
    expect(res).toMatchObject({ status: 'REJECTED', rejectionReason: 'Bank mismatch', rejectedBy: actor.userId, amount: '12000.00' });
    expect(res.rejectedAt).toBeTruthy();
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toContain('payout.reject');
    // The row is read under the lock, so an approval racing the rejection cannot also win.
    expect(state.locked[0]).toBe(true);
    expect(publish).toHaveBeenCalledWith('payout.rejected', expect.objectContaining({ userId: IDS.userFarmer, reason: 'Bank mismatch' }));
  });

  it.each(['APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED', 'REJECTED'])(
    'BR-234b: a %s payout cannot be rejected (409) and nothing changes',
    async (from) => {
      const { svc, state } = harness(from);
      await expect(svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Too late now' }, newId())).rejects.toMatchObject({
        code: 'INVALID_STATE_TRANSITION',
        status: 409,
      });
      expect(state.payout.status).toBe(from);
      expect(state.updates).toBe(0);
      expect(state.audits).toEqual([]);
      expect(publish).not.toHaveBeenCalled();
    },
  );

  it('BR-234c: replaying the key returns the original answer once: one update, one audit row, one notice', async () => {
    const { svc, state } = harness('PENDING_APPROVAL');
    const key = newId();
    const first = await svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Duplicate claim' }, key);
    const replay = await svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Duplicate claim' }, key);
    expect(replay).toEqual(first);
    expect(state.updates).toBe(1);
    expect(state.audits).toHaveLength(1);
    expect(publish).toHaveBeenCalledTimes(1);
    await expect(svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Another reason' }, key)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    await expect(svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Duplicate claim' }, undefined)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
  });

  it('BR-234d: a failed audit write rolls the rejection back and announces nothing', async () => {
    const { svc, state } = harness('PENDING_APPROVAL', { failAudit: true });
    await expect(svc.rejectPayout(actor, scope, state.payout.id, { reason: 'Bank mismatch' }, newId())).rejects.toThrow('audit_log');
    expect(state.payout.status).toBe('PENDING_APPROVAL');
    expect(publish).not.toHaveBeenCalled();
  });

  it('BR-234a: an unknown payout is 404', async () => {
    const { svc } = harness('PENDING_APPROVAL');
    await expect(svc.rejectPayout(actor, scope, newId(), { reason: 'Bank mismatch' }, newId())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('BR-234: payout intimation (fake repo)', () => {
  let publish: MockInstance<typeof eventBus.publish>;
  beforeEach(() => {
    publish = vi.spyOn(eventBus, 'publish').mockResolvedValue(undefined);
  });
  afterEach(() => {
    publish.mockRestore();
  });

  it.each(['APPROVED', 'PROCESSING', 'PAID'])('BR-234e: a %s payout is intimated: status and amount unchanged, one audit row, one notice', async (from) => {
    const { svc, state } = harness(from);
    const res = await svc.intimatePayout(actor, scope, state.payout.id, { note: 'Expected in 24 hours.' });
    expect(res).toMatchObject({ payoutId: state.payout.id, status: from, note: 'Expected in 24 hours.', intimatedBy: actor.userId });
    expect(state.payout.status).toBe(from);
    expect(state.payout.amount).toBe('12000.00');
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toContain('payout.intimate');
    expect(publish).toHaveBeenCalledWith(
      'payout.intimated',
      expect.objectContaining({ intimationId: `${state.payout.id}:${res.intimatedAt}`, note: 'Expected in 24 hours.' }),
    );
  });

  it.each(['REQUESTED', 'PENDING_APPROVAL', 'REJECTED', 'FAILED', 'REVERSED'])('BR-234e: a %s payout is not intimated (409)', async (from) => {
    const { svc, state } = harness(from);
    await expect(svc.intimatePayout(actor, scope, state.payout.id, {})).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    expect(state.updates).toBe(0);
    expect(state.audits).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('BR-234d: a failed audit write announces nothing', async () => {
    const { svc, state } = harness('APPROVED', { failAudit: true });
    await expect(svc.intimatePayout(actor, scope, state.payout.id, {})).rejects.toThrow('audit_log');
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('BR-234 / BR-31: rejected payouts release their dues (SQL)', () => {
  it('BR-234a: the dues query ignores REJECTED payouts, as it ignores FAILED and REVERSED', async () => {
    const texts: string[] = [];
    const db = {
      query: vi.fn(async (text: string) => {
        texts.push(text);
        return { rows: [], rowCount: 0 };
      }),
    } as unknown as Executor;
    await payoutsRepo.getGoodsReceiptsDues(db, IDS.farmer, [newId()]);
    expect(texts.join('\n')).toContain(`NOT IN ('FAILED', 'REVERSED', 'REJECTED')`);
  });
});

describe('BR-234: reject and intimate routes (real router, before any SQL)', () => {
  let server: Server;
  const bearer = (code: RoleCode) =>
    `Bearer ${signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code }], farmerId: null, customerId: null })}`;
  beforeAll(() => {
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-234f: 401 without a token; reject is SUPER_ADMIN only; intimate needs payout.farmer.initiate', async () => {
    const reject = `/v1/admin/payouts/${newId()}/reject`;
    const intimate = `/v1/admin/payouts/${newId()}/intimate`;
    expect((await request(server).post(reject).send({ reason: 'Bank mismatch' })).status).toBe(401);
    expect((await request(server).post(intimate).send({})).status).toBe(401);
    for (const role of [RoleCode.TOHFA_ADMIN, RoleCode.MAIN_WH_ADMIN, RoleCode.FARMER, RoleCode.CUSTOMER]) {
      const res = await request(server).post(reject).set('Authorization', bearer(role)).send({ reason: 'Bank mismatch' });
      expect(res.status, role).toBe(403);
    }
    expect((await request(server).post(intimate).set('Authorization', bearer(RoleCode.MAIN_WH_ADMIN)).send({})).status).toBe(403);
  });

  it('BR-234f: the reason is 5 to 500 characters, the note at most 500, and reject without an Idempotency-Key is 422', async () => {
    const auth = bearer(RoleCode.SUPER_ADMIN);
    const reject = `/v1/admin/payouts/${newId()}/reject`;
    for (const body of [{}, { reason: 'abc' }, { reason: '    a     ' }, { reason: 'x'.repeat(501) }, { reason: 'Bank mismatch', amount: '1.00' }]) {
      const res = await request(server).post(reject).set('Authorization', auth).set('Idempotency-Key', newId()).send(body);
      expect(res.status, JSON.stringify(body).slice(0, 40)).toBe(422);
    }
    const noKey = await request(server).post(reject).set('Authorization', auth).send({ reason: 'Bank mismatch' });
    expect(noKey.status).toBe(422);
    expect(noKey.body.code).toBe('VALIDATION_FAILED');
    const longNote = await request(server)
      .post(`/v1/admin/payouts/${newId()}/intimate`)
      .set('Authorization', auth)
      .send({ note: 'x'.repeat(501) });
    expect(longNote.status).toBe(422);
  });
});
