/**
 * BR-320: the order stock check rule (owner decision 2026-12-15). Pure: no I/O, no floats.
 *
 * The figures come from ONE statement (`stockCheckFiguresSql`, stockCheck.repo.ts); this file is the
 * only place the rule itself is applied, by the single-order check AND by the dashboard count, so the
 * two can never disagree.
 *
 * Per order line (crop + grade) at the order's warehouse:
 *   orderedKg   = the line's qty_kg;
 *   setAsideKg  = what checkout already took off the shelf for THIS order (its SALE ledger rows, net
 *                 of the RETURN_IN rows a cancellation or refunded return put back, BR-249);
 *   freeShelfKg = what is on the shelf now and claimed by nothing else (BR-100), unexpired batches only (BR-337);
 *   coveredKg   = min(orderedKg, setAsideKg + freeShelfKg);
 *   shortageKg  = orderedKg - coveredKg.
 *
 * The set-aside and the free shelf are figures of the (order, crop, grade) group, because checkout
 * does not record which line a SALE row is for. When an order has more than one line of the same crop
 * and grade (a DIRECT sale split across batches), the group's set-aside and then its free shelf are
 * handed to those lines in line order, so the group as a whole is short exactly when its total
 * ordered quantity exceeds set-aside + free shelf.
 *
 * Every quantity is handled as INTEGER GRAMS (sales.math.ts kgToGrams / gramsToKg).
 */
import { gramsToKg, kgToGrams } from '../sales/sales.math.js';
import type { StockCheckResponse } from './fulfilment.schema.js';

/** One order line with its group's figures, as the shared SQL returns it (kg strings, 3 decimals). */
export interface StockFigureRow {
  orderId: string;
  orderStatus: string;
  orderItemId: string;
  cropId: string;
  cropName: string;
  grade: string;
  orderedKg: string;
  /** Set-aside of the line's (order, crop, grade) group, never below zero. */
  setAsideKg: string;
  /** Free shelf of the line's (warehouse, crop, grade), never below zero. */
  freeShelfKg: string;
}

export type StockCheckLine = StockCheckResponse['lines'][number];

/** The only order status the dashboard's shortage count looks at: still to be packed (BR-320). */
export const SHORTAGE_COUNTED_STATUS = 'CONFIRMED';

function groupKey(row: StockFigureRow): string {
  return `${row.orderId}|${row.cropId}|${row.grade}`;
}

/** BR-320 applied to the lines of ONE order, in the order the rows are given (line order). */
export function evaluateOrderStock(rows: readonly StockFigureRow[]): {
  status: StockCheckResponse['status'];
  lines: StockCheckLine[];
} {
  const pools = new Map<string, { setAside: number; free: number }>();
  const lines: StockCheckLine[] = [];
  let anyShort = false;

  for (const row of rows) {
    const key = groupKey(row);
    let pool = pools.get(key);
    if (pool === undefined) {
      pool = { setAside: kgToGrams(row.setAsideKg), free: kgToGrams(row.freeShelfKg) };
      pools.set(key, pool);
    }
    const ordered = kgToGrams(row.orderedKg);
    const fromSetAside = Math.min(ordered, pool.setAside);
    pool.setAside -= fromSetAside;
    const fromFree = Math.min(ordered - fromSetAside, pool.free);
    pool.free -= fromFree;
    const covered = fromSetAside + fromFree;
    const shortage = ordered - covered;
    if (shortage > 0) anyShort = true;

    lines.push({
      orderItemId: row.orderItemId,
      cropId: row.cropId,
      cropName: row.cropName,
      grade: row.grade,
      orderedKg: gramsToKg(ordered),
      availableStockKg: gramsToKg(kgToGrams(row.freeShelfKg)),
      reservedKg: gramsToKg(fromSetAside),
      availableKg: gramsToKg(covered),
      shortageKg: gramsToKg(shortage),
      status: shortage > 0 ? 'SHORTAGE' : 'IN_STOCK',
    });
  }

  return { status: anyShort ? 'INSUFFICIENT' : 'AVAILABLE', lines };
}

/**
 * BR-320: how many CONFIRMED orders among `rows` have at least one SHORTAGE line. Rows of any other
 * status are ignored here even if the query let them through (belt and braces).
 */
export function countShortOrders(rows: readonly StockFigureRow[]): number {
  const byOrder = new Map<string, StockFigureRow[]>();
  for (const row of rows) {
    if (row.orderStatus !== SHORTAGE_COUNTED_STATUS) continue;
    const list = byOrder.get(row.orderId);
    if (list === undefined) byOrder.set(row.orderId, [row]);
    else list.push(row);
  }
  let count = 0;
  for (const orderRows of byOrder.values()) {
    if (evaluateOrderStock(orderRows).status === 'INSUFFICIENT') count += 1;
  }
  return count;
}
