/**
 * BR-356 / BR-31: `GET /v1/farmers/me/payouts`, the farmer's own payouts. A FAILED payout says why
 * it failed; an approval note never reaches the farmer. Service and gate tests need no database;
 * the SQL is proved against PostgreSQL in a transaction that is rolled back.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import { insertUser, requireDatabaseTables } from '../../test/dbFixtures.js';
import { payoutsRepo, type PayoutRepo } from './payouts.repo.js';
import { createPayoutsService } from './payouts.service.js';

const farmerScope = (farmerId: string) =>
  aScope({ level: ScopeLevel.OWN, permission: 'payout.view_own', roleCode: RoleCode.FARMER, farmerId });

class RollbackFixture extends Error {}

async function inRolledBackTx(fn: (tx: Executor) => Promise<void>): Promise<void> {
  const { withTransaction } = await import('../../db/pool.js');
  await withTransaction(async (tx) => {
    await fn(tx);
    throw new RollbackFixture();
  }).catch((e: unknown) => {
    if (!(e instanceof RollbackFixture)) throw e;
  });
}

describe('BR-356: own payouts service', () => {
  it('BR-356a: asks for the farmer on the resolved scope only', async () => {
    const asked: string[] = [];
    const repo = {
      listFarmerPayouts: async (_db: Executor, farmerId: string) => {
        asked.push(farmerId);
        return { items: [], page: { nextCursor: null, hasMore: false } };
      },
    } as unknown as PayoutRepo;
    await createPayoutsService({ repo }).listMyPayouts(farmerScope(IDS.farmer), { limit: 20 });
    expect(asked).toEqual([IDS.farmer]);
  });

  it('BR-356a: a scope without a farmer id is NOT_FOUND and reads nothing', async () => {
    const repo = {
      listFarmerPayouts: async () => {
        throw new Error('must not be called');
      },
    } as unknown as PayoutRepo;
    const scope = aScope({ level: ScopeLevel.ALL, permission: 'payout.view_own', roleCode: RoleCode.SUPER_ADMIN });
    const err = await createPayoutsService({ repo }).listMyPayouts(scope, { limit: 20 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('NOT_FOUND');
  });
});

describe('BR-356: route gate', () => {
  let server: Server;
  beforeAll(() => {
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-356a: 401 without a token, 403 for an admin or a customer', async () => {
    expect((await request(server).get('/v1/farmers/me/payouts')).status).toBe(401);
    for (const code of [RoleCode.SUPER_ADMIN, RoleCode.CUSTOMER]) {
      const token = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code }], farmerId: null, customerId: null });
      const res = await request(server).get('/v1/farmers/me/payouts').set('Authorization', `Bearer ${token}`);
      expect(res.status, code).toBe(403);
    }
  });
});

describe('BR-356: own payouts (PostgreSQL, rolled back)', () => {
  it('BR-31: FAILED shows the failure reason to the farmer, other statuses do not, and an approval note never appears', async (ctx) => {
    if (!(await requireDatabaseTables('users', 'farmers', 'payouts', 'payout_approvals'))) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = await insertUser(tx, 'ADMIN', 'BR-356 Admin');
      const approver = await insertUser(tx, 'ADMIN', 'BR-356 Approver');
      const addFarmer = async (): Promise<string> => {
        const id = newId();
        const userId = await insertUser(tx, 'FARMER', 'BR-356 Farmer');
        await tx.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
          id,
          userId,
          `TOHFA-356-${id.slice(0, 8)}`,
        ]);
        return id;
      };
      const me = await addFarmer();
      const other = await addFarmer();
      let minute = 0;
      const pay = async (farmerId: string, status: string, failure: string | null, rejection: string | null) => {
        const id = newId();
        await tx.query(
          `INSERT INTO payouts (id, payout_number, farmer_id, amount, status, initiated_by, failure_reason, rejection_reason, created_at)
           VALUES ($1, $2, $3, '100.00', $4::payout_status, $5, $6, $7, $8::timestamptz)`,
          [id, `PO-356-${id.slice(0, 8)}`, farmerId, status, admin, failure, rejection, `2026-12-01T10:0${minute++}:00Z`],
        );
        await tx.query(
          `INSERT INTO payout_approvals (payout_id, approver_id, approver_role_code, note) VALUES ($1, $2, 'SUPER_ADMIN', 'internal approval note')`,
          [id, approver],
        );
        return id;
      };
      const failed = await pay(me, 'FAILED', 'Gateway settlement failed', null);
      const paid = await pay(me, 'PAID', 'an old failure', null);
      const rejected = await pay(me, 'REJECTED', null, 'Duplicate claim');
      await pay(other, 'FAILED', 'someone else', null);

      const first = await payoutsRepo.listFarmerPayouts(tx, me, { limit: 2 });
      expect(first.page.hasMore).toBe(true);
      const second = await payoutsRepo.listFarmerPayouts(tx, me, { limit: 2, cursor: first.page.nextCursor! });
      expect(second.page).toEqual({ nextCursor: null, hasMore: false });

      const items = [...first.items, ...second.items];
      // Newest first, own rows only.
      expect(items.map((p) => p.id)).toEqual([rejected, paid, failed]);
      expect(items.map((p) => p.failureReason)).toEqual([null, null, 'Gateway settlement failed']);
      expect(items.map((p) => p.rejectionReason)).toEqual(['Duplicate claim', null, null]);
      expect(JSON.stringify(items)).not.toContain('internal approval note');
      expect(items[2]).toMatchObject({ status: 'FAILED', amount: '100.00' });
    });
  });
});
