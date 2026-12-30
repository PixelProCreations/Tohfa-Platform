/**
 * BR-354 against PostgreSQL: the payout sum the "Earned this month" card reads. Everything runs
 * inside one transaction that is rolled back, so nothing is left behind.
 *
 * The month arithmetic and the percent rule are unit-tested in farmer-earnings.test.ts; this
 * file proves the SQL counts the right rows on real timestamptz values.
 *
 * Skips visibly when no migrated database is configured.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { aScope, newId } from '../../test/factories.js';
import { insertUser, requireDatabaseTables } from '../../test/dbFixtures.js';
import { farmerEarningsRepo } from './farmer-earnings.repo.js';
import { createFarmerEarningsService } from './farmer-earnings.service.js';

class RollbackFixture extends Error {}

const dbReady = (): Promise<boolean> => requireDatabaseTables('users', 'farmers', 'payouts');

async function inRolledBackTx(fn: (tx: Executor) => Promise<void>): Promise<void> {
  const { withTransaction } = await import('../../db/pool.js');
  await withTransaction(async (tx) => {
    await fn(tx);
    throw new RollbackFixture();
  }).catch((e: unknown) => {
    if (!(e instanceof RollbackFixture)) throw e;
  });
}

async function addFarmer(tx: Executor): Promise<string> {
  const userId = await insertUser(tx, 'FARMER', 'BR-354 Farmer');
  const farmerId = newId();
  await tx.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
    farmerId,
    userId,
    `TOHFA-331-${farmerId.slice(0, 8)}`,
  ]);
  return farmerId;
}

async function addPayout(
  tx: Executor,
  p: { farmerId: string; initiatedBy: string; amount: string; status: string; paidAt: string | null },
): Promise<void> {
  const id = newId();
  await tx.query(
    `INSERT INTO payouts (id, payout_number, farmer_id, amount, status, initiated_by, paid_at)
     VALUES ($1, $2, $3, $4, $5::payout_status, $6, $7::timestamptz)`,
    [id, `PO-331-${id.slice(0, 8)}`, p.farmerId, p.amount, p.status, p.initiatedBy, p.paidAt],
  );
}

// 1 Dec 2026 00:00 IST = 30 Nov 2026 18:30 UTC.
const DEC_START = new Date('2026-11-30T18:30:00.000Z');
const JAN_START = new Date('2026-12-31T18:30:00.000Z');
const NOV_START = new Date('2026-10-31T18:30:00.000Z');

describe('BR-354: own PAID payout sums (PostgreSQL, rolled back)', () => {
  it('BR-354a/b/c: counts only PAID, only this farmer, only inside the IST month, exactly in paise', async (ctx) => {
    if (!(await dbReady())) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const admin = await insertUser(tx, 'ADMIN', 'BR-354 Admin');
      const me = await addFarmer(tx);
      const other = await addFarmer(tx);
      const pay = (farmerId: string, amount: string, status: string, paidAt: string | null) =>
        addPayout(tx, { farmerId, initiatedBy: admin, amount, status, paidAt });

      // Counted in December: 0.10 + 0.20 must be exactly 0.30, plus 100.00.
      await pay(me, '0.10', 'PAID', '2026-12-05T10:00:00Z');
      await pay(me, '0.20', 'PAID', '2026-12-06T10:00:00Z');
      await pay(me, '100.00', 'PAID', DEC_START.toISOString()); // exactly 00:00 IST on 1 Dec: December
      // 23:59:59.999 IST on 30 Nov: November, not December.
      await pay(me, '7.00', 'PAID', new Date(DEC_START.getTime() - 1).toISOString());
      // 00:00 IST on 1 Jan: next month, not December.
      await pay(me, '9999.00', 'PAID', JAN_START.toISOString());
      // Not PAID: never counted whatever paid_at says.
      for (const status of ['REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'FAILED', 'REVERSED']) {
        await pay(me, '500.00', status, status === 'REVERSED' || status === 'FAILED' ? '2026-12-10T10:00:00Z' : null);
      }
      // Another farmer's PAID payout in the same month: never mine.
      await pay(other, '4242.00', 'PAID', '2026-12-10T10:00:00Z');

      expect(await farmerEarningsRepo.sumPaidPayouts(tx, me, DEC_START, JAN_START)).toBe('100.30');
      expect(await farmerEarningsRepo.sumPaidPayouts(tx, me, NOV_START, DEC_START)).toBe('7.00');
      expect(await farmerEarningsRepo.sumPaidPayouts(tx, other, DEC_START, JAN_START)).toBe('4242.00');

      const service = createFarmerEarningsService({ db: tx, now: () => new Date('2026-12-23T06:00:00Z') });
      const scope = aScope({ level: ScopeLevel.OWN, permission: 'farmer.earnings.view_own', roleCode: RoleCode.FARMER, farmerId: me });
      expect(await service.getMyEarnings(scope)).toEqual({
        month: '2026-12',
        thisMonth: '100.30',
        lastMonth: '7.00',
        // (10030 - 700) / 700 = 1332.857..% -> 1332.9
        percentChange: 1332.9,
        currency: 'INR',
      });
    });
  });

  it('BR-354c/d: a farmer with no payouts gets "0.00" both months and a null percent', async (ctx) => {
    if (!(await dbReady())) return ctx.skip();
    await inRolledBackTx(async (tx) => {
      const me = await addFarmer(tx);
      const service = createFarmerEarningsService({ db: tx, now: () => new Date('2026-12-23T06:00:00Z') });
      const scope = aScope({ level: ScopeLevel.OWN, permission: 'farmer.earnings.view_own', roleCode: RoleCode.FARMER, farmerId: me });
      expect(await service.getMyEarnings(scope)).toEqual({
        month: '2026-12',
        thisMonth: '0.00',
        lastMonth: '0.00',
        percentChange: null,
        currency: 'INR',
      });
    });
  });
});
