/**
 * BR-320: the figures of the order stock check, as ONE read-only statement.
 *
 * The same statement (`stockCheckFiguresSql`) serves `GET /admin/orders/{id}/stock-check` (filtered to
 * one order) and the `stockShortageOrders` figure of `GET /admin/orders/summary` (filtered to the
 * CONFIRMED orders in the caller's scope). The rule applied to the figures lives in stockCheck.rule.ts,
 * once, for both. A bounded number of queries whatever the number of lines or orders: no per-line or
 * per-order loop.
 *
 * Nothing here re-derives a definition another module owns:
 *  - "set aside for this order" is the order's own `stock_ledger` rows: the checkout SALE rows
 *    (`ref_type` ORDER, `ref_id` the order, orders.repo.ts `convertAllocationsAndAppendStockLedger`,
 *    and the DIRECT/MARKET confirm in sales.repo.ts), net of the RETURN_IN rows a cancellation
 *    (`ORDER_CANCEL`, the order) or a refunded return (`return_request`, a return of the order) put
 *    back (BR-249). Matched to a line by the batch's crop and grade, at the order's warehouse, exactly
 *    as BR-249's return restock matches them (checkout writes no order_items.batch_id);
 *    BR-337: while the order is still to be picked (CONFIRMED), stock set aside from a batch that has
 *    since expired covers nothing. Once packed, the goods were picked: the record does not change;
 *  - "free on the shelf" is `sellableShelfFreeSql` (BR-100, unexpired only: BR-337) summed over the ACTIVE batches of the line's
 *    crop and grade at the order's warehouse: qty_available less cart holds and pending DIRECT/MARKET
 *    sale lines.
 *
 * Read only: the ledger is append-only (BR-37) and nothing here writes. BR-16: no farm column is read.
 */
import type { Executor } from '../../db/pool.js';
import { notExpiredSql, sellableShelfFreeSql } from '../../db/shelfAvailability.js';
import type { StockFigureRow } from './stockCheck.rule.js';

/** Which orders to read figures for: one order, or the CONFIRMED orders of a summary scope. */
export type StockFigureFilter =
  | { orderId: string }
  | {
      status: 'CONFIRMED';
      /** Confine to these warehouses (a Sub admin's own scope). */
      warehouseIds?: string[];
      /** Or to this one warehouse (an all-scope caller's filter). */
      warehouseId?: string;
      from?: string;
      to?: string;
    };

export interface StockCheckRepo {
  /** One row per order line, in line order (order id, then created_at, then id). */
  stockFigures(db: Executor, filter: StockFigureFilter): Promise<StockFigureRow[]>;
}

/**
 * The shared statement. `orderWhere` is a predicate on `orders o` (parameters are the caller's). It
 * is the only part that differs between the single-order check and the summary count.
 */
export function stockCheckFiguresSql(orderWhere: string): string {
  return `WITH sc_orders AS (
       SELECT o.id AS order_id, o.status::text AS order_status, o.warehouse_id
         FROM orders o
        WHERE ${orderWhere}
     ),
     sc_lines AS (
       SELECT so.order_id, so.order_status, so.warehouse_id,
              oi.id AS order_item_id, oi.crop_id, oi.grade, oi.qty_kg, oi.created_at
         FROM sc_orders so
         JOIN order_items oi ON oi.order_id = so.order_id
     ),
     sc_moves AS (
       SELECT so.order_id, so.order_status, so.warehouse_id AS order_warehouse_id, l.batch_id, l.warehouse_id, l.qty_delta
         FROM sc_orders so
         JOIN stock_ledger l ON l.ref_type = 'ORDER'
                            AND l.ref_id = so.order_id
                            AND l.movement_type = 'SALE'
       UNION ALL
       SELECT so.order_id, so.order_status, so.warehouse_id, l.batch_id, l.warehouse_id, l.qty_delta
         FROM sc_orders so
         JOIN stock_ledger l ON l.ref_type = 'ORDER_CANCEL'
                            AND l.ref_id = so.order_id
                            AND l.movement_type = 'RETURN_IN'
       UNION ALL
       SELECT so.order_id, so.order_status, so.warehouse_id, l.batch_id, l.warehouse_id, l.qty_delta
         FROM sc_orders so
         JOIN return_requests rr ON rr.order_id = so.order_id
         JOIN stock_ledger l ON l.ref_type = 'return_request'
                            AND l.ref_id = rr.id
                            AND l.movement_type = 'RETURN_IN'
     ),
     sc_set_aside AS (
       SELECT m.order_id, b.crop_id, b.grade, GREATEST(0::numeric, -SUM(m.qty_delta)) AS qty
         FROM sc_moves m
         JOIN inventory_batches b ON b.id = m.batch_id
        WHERE m.warehouse_id = m.order_warehouse_id
          AND (m.order_status <> 'CONFIRMED' OR ${notExpiredSql('b')})
        GROUP BY m.order_id, b.crop_id, b.grade
     ),
     sc_keys AS (
       SELECT DISTINCT warehouse_id, crop_id, grade FROM sc_lines
     ),
     sc_shelf AS (
       SELECT k.warehouse_id, k.crop_id, k.grade, SUM(${sellableShelfFreeSql('b')}) AS qty
         FROM sc_keys k
         JOIN inventory_batches b ON b.warehouse_id = k.warehouse_id
                                 AND b.crop_id = k.crop_id
                                 AND b.grade = k.grade
                                 AND b.status = 'ACTIVE'
        GROUP BY k.warehouse_id, k.crop_id, k.grade
     )
     SELECT l.order_id AS "orderId",
            l.order_status AS "orderStatus",
            l.order_item_id AS "orderItemId",
            l.crop_id AS "cropId",
            cm.name AS "cropName",
            l.grade::text AS grade,
            l.qty_kg::numeric(12,3)::text AS "orderedKg",
            COALESCE(sa.qty, 0)::numeric(12,3)::text AS "setAsideKg",
            COALESCE(sh.qty, 0)::numeric(12,3)::text AS "freeShelfKg"
       FROM sc_lines l
       JOIN crop_master cm ON cm.id = l.crop_id
       LEFT JOIN sc_set_aside sa ON sa.order_id = l.order_id AND sa.crop_id = l.crop_id AND sa.grade = l.grade
       LEFT JOIN sc_shelf sh ON sh.warehouse_id = l.warehouse_id AND sh.crop_id = l.crop_id AND sh.grade = l.grade
      ORDER BY l.order_id, l.created_at, l.order_item_id`;
}

/** The `orders o` predicate and its parameters for a filter. Exported for the tests. */
export function stockFigureWhere(filter: StockFigureFilter): { sql: string; params: unknown[] } {
  if ('orderId' in filter) return { sql: 'o.id = $1', params: [filter.orderId] };

  const params: unknown[] = [filter.status];
  const conditions = ['o.status::text = $1'];
  if (filter.warehouseIds !== undefined) {
    params.push(filter.warehouseIds);
    conditions.push(`o.warehouse_id = ANY($${params.length}::uuid[])`);
  } else if (filter.warehouseId !== undefined) {
    params.push(filter.warehouseId);
    conditions.push(`o.warehouse_id = $${params.length}`);
  }
  if (filter.from !== undefined) {
    params.push(filter.from);
    conditions.push(`o.placed_at >= $${params.length}::timestamptz`);
  }
  if (filter.to !== undefined) {
    params.push(filter.to);
    conditions.push(`o.placed_at <= $${params.length}::timestamptz`);
  }
  return { sql: conditions.join(' AND '), params };
}

export const stockCheckRepo: StockCheckRepo = {
  async stockFigures(db, filter) {
    const where = stockFigureWhere(filter);
    const result = await db.query<StockFigureRow>(stockCheckFiguresSql(where.sql), where.params);
    return result.rows;
  },
};
