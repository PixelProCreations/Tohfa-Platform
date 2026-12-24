/**
 * Generated from the warehouses reference module. See CLAUDE.md.
 *
 * BR-331 — the farmer dashboard's "Earned this month".
 *
 * There is no `scopedWhere` here, for the same reason as the weather module: the endpoint has
 * exactly one addressable subject, the caller's own farmer row, so `scope.farmerId` IS the
 * lookup key and there is no parameter a farmer could put somebody else's id in.
 *
 * All money maths is in integer paise (root CLAUDE.md §2.2). The percentage is not money, so it
 * is returned as a plain number — but it is still computed from paise with integer arithmetic so
 * the rounding is exact, not at the mercy of a float division.
 */
import type { Money } from '@tohfa/shared-types';
import { fromPaise, parseMoney, toPaise } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { farmerEarningsRepo, type FarmerEarningsRepo } from './farmer-earnings.repo.js';
import type { FarmerEarningsSummary } from './farmer-earnings.schema.js';

/**
 * Asia/Kolkata is UTC+05:30 all year (India observes no daylight saving), so a fixed offset is
 * exact. This is a fact about the time zone, not a business threshold, which is why it is not in
 * system_config.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export interface IstMonthBounds {
  /** The IST calendar month containing `now`, `YYYY-MM`. */
  month: string;
  /** 00:00 IST on the 1st of the previous month, as a UTC instant. */
  prevStart: Date;
  /** 00:00 IST on the 1st of this month. */
  thisStart: Date;
  /** 00:00 IST on the 1st of next month (exclusive end of this month). */
  nextStart: Date;
}

/** 00:00 IST on the 1st of (year, monthIndex) as a UTC instant; Date.UTC normalises month overflow. */
function istMonthStart(year: number, monthIndex: number): Date {
  return new Date(Date.UTC(year, monthIndex, 1) - IST_OFFSET_MS);
}

/** BR-331b: the IST calendar month of `now`, and the bounds of it and the month before. */
export function istMonthBounds(now: Date): IstMonthBounds {
  // Shift into IST wall-clock and read it with the UTC getters.
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const monthIndex = ist.getUTCMonth();
  return {
    month: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    prevStart: istMonthStart(year, monthIndex - 1),
    thisStart: istMonthStart(year, monthIndex),
    nextStart: istMonthStart(year, monthIndex + 1),
  };
}

/**
 * BR-331d: (this - last) / last x 100 to one decimal, half away from zero; null when last is 0.
 * Integer maths: tenths of a percent = diff x 1000 / last, rounded, then / 10.
 */
export function percentChange(thisPaise: number, lastPaise: number): number | null {
  if (lastPaise === 0) return null;
  const last = BigInt(lastPaise);
  const numerator = (BigInt(thisPaise) - last) * 1000n;
  const negative = numerator < 0n !== last < 0n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = last < 0n ? -last : last;
  const tenths = (absNum * 2n + absDen) / (absDen * 2n);
  const signed = negative ? -tenths : tenths;
  // `-0` would serialise as 0 anyway, but keep the value clean for strict equality in tests.
  return signed === 0n ? 0 : Number(signed) / 10;
}

export interface FarmerEarningsService {
  getMyEarnings(scope: ResolvedScope): Promise<FarmerEarningsSummary>;
}

export interface FarmerEarningsServiceDeps {
  repo: FarmerEarningsRepo;
  db: Executor;
  /** Injected so tests can pin the month; production uses the server clock. */
  now: () => Date;
}

export function createFarmerEarningsService(deps: Partial<FarmerEarningsServiceDeps> = {}): FarmerEarningsService {
  const repo = deps.repo ?? farmerEarningsRepo;
  const db = deps.db ?? pool;
  const now = deps.now ?? (() => new Date());

  return {
    async getMyEarnings(scope): Promise<FarmerEarningsSummary> {
      const farmerId = scope.farmerId;
      // BR-331e: fail closed. The code is granted to FARMER alone; a scope without a farmer id
      // means the grant was widened without this service being updated. NOT_FOUND, not
      // FORBIDDEN, so the response confirms nothing about anybody's payouts.
      if (farmerId === undefined || farmerId === null) {
        throw new AppError('NOT_FOUND', { detail: 'No farmer earnings are available for the current actor.' });
      }

      const bounds = istMonthBounds(now());
      const thisMonth: Money = parseMoney(await repo.sumPaidPayouts(db, farmerId, bounds.thisStart, bounds.nextStart));
      const lastMonth: Money = parseMoney(await repo.sumPaidPayouts(db, farmerId, bounds.prevStart, bounds.thisStart));
      const thisPaise = toPaise(thisMonth);
      const lastPaise = toPaise(lastMonth);

      return {
        month: bounds.month,
        thisMonth: fromPaise(thisPaise),
        lastMonth: fromPaise(lastPaise),
        percentChange: percentChange(thisPaise, lastPaise),
        currency: 'INR',
      };
    },
  };
}

export const farmerEarningsService = createFarmerEarningsService();
