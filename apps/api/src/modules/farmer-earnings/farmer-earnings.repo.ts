/**
 * Generated from the warehouses reference module. See CLAUDE.md.
 *
 * SQL only. BR-354: the sum of one farmer's PAID payouts whose `paid_at` falls in a
 * half-open [from, to) window. The window is computed by the service (Asia/Kolkata month
 * bounds); this file applies the filter it is handed and decides nothing.
 *
 * `payouts.amount` is NUMERIC(12,2); SUM over it stays NUMERIC in PostgreSQL, so the
 * total is exact and comes back as a string. It is never turned into a JS number here.
 */
import type { Money } from '@tohfa/shared-types';
import { parseMoney } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';

export interface FarmerEarningsRepo {
  /** Exact total of `farmerId`'s PAID payouts with from <= paid_at < to; "0.00" when none. */
  sumPaidPayouts(db: Executor, farmerId: string, from: Date, to: Date): Promise<Money>;
}

export const farmerEarningsRepo: FarmerEarningsRepo = {
  async sumPaidPayouts(db, farmerId, from, to): Promise<Money> {
    const result = await db.query<{ total: string }>(
      `SELECT COALESCE(SUM(p.amount), 0)::text AS total
         FROM payouts p
        WHERE p.farmer_id = $1
          AND p.status = 'PAID'
          AND p.paid_at IS NOT NULL
          AND p.paid_at >= $2
          AND p.paid_at <  $3`,
      [farmerId, from.toISOString(), to.toISOString()],
    );
    return parseMoney(result.rows[0]?.total ?? '0');
  },
};
