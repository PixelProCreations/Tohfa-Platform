/**
 * BR-331 — the farmer dashboard's "Earned this month" summary.
 *
 * Service tests against a recording fake repo: no database. They pin
 *  - the Asia/Kolkata month bounds the repo is asked for (including the IST-midnight edge),
 *  - that the farmer id comes from the resolved scope and nowhere else,
 *  - the percent rule (null when last month is zero, one decimal, half away from zero),
 *  - Money exactness (sums handed back as Money strings, maths in paise).
 *
 * The SQL itself (only PAID, other farmers excluded, the boundary on real timestamptz) is
 * covered by farmer-earnings.db.test.ts against PostgreSQL.
 */
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { aScope, IDS } from '../../test/factories.js';
import type { FarmerEarningsRepo } from './farmer-earnings.repo.js';
import { createFarmerEarningsService, istMonthBounds, percentChange } from './farmer-earnings.service.js';

interface Call {
  farmerId: string;
  from: string;
  to: string;
}

/** Answers each [from, to) window from a table keyed by `from` ISO string; records every call. */
function fakeRepo(sums: Record<string, string> = {}): FarmerEarningsRepo & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async sumPaidPayouts(_db: Executor, farmerId: string, from: Date, to: Date): Promise<Money> {
      calls.push({ farmerId, from: from.toISOString(), to: to.toISOString() });
      return (sums[from.toISOString()] ?? '0.00') as Money;
    },
  };
}

const noopDb: Executor = {
  query: async () => {
    throw new Error('the fake repo should never reach the database');
  },
};

const farmerScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.earnings.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: IDS.farmer,
  userId: IDS.userFarmer,
});

// IST is UTC+05:30 with no DST: 1 Dec 2026 00:00 IST = 30 Nov 2026 18:30 UTC.
const DEC_START = '2026-11-30T18:30:00.000Z';
const NOV_START = '2026-10-31T18:30:00.000Z';
const JAN_START = '2026-12-31T18:30:00.000Z';

describe('BR-331: IST calendar-month bounds', () => {
  it('BR-331b: a mid-month instant maps to its IST month, the previous month and the next month start', () => {
    const b = istMonthBounds(new Date('2026-12-23T06:00:00Z'));
    expect(b.month).toBe('2026-12');
    expect(b.thisStart.toISOString()).toBe(DEC_START);
    expect(b.nextStart.toISOString()).toBe(JAN_START);
    expect(b.prevStart.toISOString()).toBe(NOV_START);
  });

  it('BR-331b: 18:30 UTC on the last day of the month is already the next IST month', () => {
    // 30 Nov 18:30 UTC = 1 Dec 00:00 IST.
    expect(istMonthBounds(new Date(DEC_START)).month).toBe('2026-12');
    // One millisecond earlier is still 30 Nov IST.
    expect(istMonthBounds(new Date(Date.parse(DEC_START) - 1)).month).toBe('2026-11');
  });

  it('BR-331b: January rolls the previous month back into December of the prior year', () => {
    const b = istMonthBounds(new Date('2027-01-10T00:00:00Z'));
    expect(b.month).toBe('2027-01');
    expect(b.prevStart.toISOString()).toBe(JAN_START.replace('2026-12-31', '2026-11-30'));
    expect(b.thisStart.toISOString()).toBe(JAN_START);
  });
});

describe('BR-331: percent change', () => {
  it('BR-331d: null when last month is zero (no base), never 0 or 100', () => {
    expect(percentChange(0, 0)).toBeNull();
    expect(percentChange(2_456_000, 0)).toBeNull();
  });

  it('BR-331d: (this - last) / last x 100, one decimal, half away from zero', () => {
    expect(percentChange(11_250, 10_000)).toBe(12.5);
    expect(percentChange(9_700, 10_000)).toBe(-3);
    expect(percentChange(10_000, 10_000)).toBe(0);
    // 1/3 = 33.333.. -> 33.3; 2/3 = 66.666.. -> 66.7
    expect(percentChange(4, 3)).toBe(33.3);
    expect(percentChange(5, 3)).toBe(66.7);
    // exactly x.x5 rounds away from zero: +0.05% and -0.05%
    expect(percentChange(2_001, 2_000)).toBe(0.1);
    expect(percentChange(1_999, 2_000)).toBe(-0.1);
    // below half a tenth rounds to zero (0.005%)
    expect(percentChange(20_001, 20_000)).toBe(0);
    expect(percentChange(0, 5_000)).toBe(-100);
  });
});

describe('BR-331: farmerEarningsService.getMyEarnings', () => {
  const now = () => new Date('2026-12-23T06:00:00Z');

  it('BR-331e: sums by the farmer id on the resolved scope, for this IST month and last', async () => {
    const repo = fakeRepo();
    await createFarmerEarningsService({ repo, db: noopDb, now }).getMyEarnings(farmerScope);
    expect(repo.calls).toEqual([
      { farmerId: IDS.farmer, from: DEC_START, to: JAN_START },
      { farmerId: IDS.farmer, from: NOV_START, to: DEC_START },
    ]);
  });

  it('BR-331c: no payouts in either month -> "0.00" and "0.00" with a null percent', async () => {
    const res = await createFarmerEarningsService({ repo: fakeRepo(), db: noopDb, now }).getMyEarnings(farmerScope);
    expect(res).toEqual({ month: '2026-12', thisMonth: '0.00', lastMonth: '0.00', percentChange: null, currency: 'INR' });
  });

  it('BR-331c/d: returns Money strings and the change from paise', async () => {
    const repo = fakeRepo({ [DEC_START]: '24560.00', [NOV_START]: '21831.11' });
    const res = await createFarmerEarningsService({ repo, db: noopDb, now }).getMyEarnings(farmerScope);
    expect(res.thisMonth).toBe('24560.00');
    expect(res.lastMonth).toBe('21831.11');
    // (2456000 - 2183111) / 2183111 = 12.4999... -> 12.5
    expect(res.percentChange).toBe(12.5);
  });

  it('BR-331c: a pg NUMERIC sum like "0.3" or "0" is normalised to a two-decimal Money', async () => {
    const repo = fakeRepo({ [DEC_START]: '0.3', [NOV_START]: '0' });
    const res = await createFarmerEarningsService({ repo, db: noopDb, now }).getMyEarnings(farmerScope);
    expect(res.thisMonth).toBe('0.30');
    expect(res.lastMonth).toBe('0.00');
    expect(res.percentChange).toBeNull();
  });

  it('BR-331e: a scope without a farmer id fails closed with NOT_FOUND and queries nothing', async () => {
    const repo = fakeRepo();
    const scope = aScope({ level: ScopeLevel.OWN, permission: 'farmer.earnings.view_own', roleCode: RoleCode.FARMER });
    await expect(createFarmerEarningsService({ repo, db: noopDb, now }).getMyEarnings(scope)).rejects.toSatisfy(
      (e: unknown) => e instanceof AppError && e.code === 'NOT_FOUND',
    );
    expect(repo.calls).toHaveLength(0);
  });
});
