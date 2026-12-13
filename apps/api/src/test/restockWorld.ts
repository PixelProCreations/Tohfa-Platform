/**
 * BR-249 fixture: a paid, CONFIRMED wallet order whose two lines consumed stock from two batches
 * through real SALE ledger rows, built inside ONE client transaction that the caller rolls back.
 *
 * Nothing here writes a balance column: batch stock arrives through RECEIPT ledger rows and leaves
 * through SALE rows (trg_stock_ledger_balance / trg_stock_ledger_apply keep qty_available), and the
 * wallet is funded through a wallet_transactions credit. Batch B is sold out on purpose, so the
 * trigger has flipped it to DEPLETED and a restock can be seen to flip it back to ACTIVE.
 *
 * `runTx` mimics withTransaction on the shared client with a SAVEPOINT: a service failure rolls
 * back exactly what the service wrote, as a real transaction would, and the outer ROLLBACK then
 * discards the fixture.
 */
import type pg from 'pg';
import type { Executor } from '../db/pool.js';
import { insertCrop, insertFarmerWithPlot, insertUser } from './dbFixtures.js';
import { newId } from './factories.js';

export type SavepointRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface RestockWorld {
  warehouseId: string;
  customerUserId: string;
  customerId: string;
  walletId: string;
  adminUserId: string;
  orderId: string;
  orderNumber: string;
  /** Line A: 2.000 kg of a 10.000 kg batch. */
  batchA: string;
  itemA: string;
  /** Line B: 3.000 kg of a 3.000 kg batch (DEPLETED after checkout). */
  batchB: string;
  itemB: string;
}

export function savepointRunner(client: pg.PoolClient): SavepointRunner {
  let depth = 0;
  return async <T>(fn: (tx: Executor) => Promise<T>): Promise<T> => {
    const name = `restock_world_${(depth += 1)}`;
    await client.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(client);
      await client.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  };
}

export async function buildRestockWorld(db: Executor): Promise<RestockWorld> {
  const suffix = newId().slice(0, 8);
  const warehouseId = newId();
  await db.query(
    `INSERT INTO warehouses (id, code, name, type, address, city, pincode)
     VALUES ($1, $2, 'Restock WH', 'MAIN', '1 Rd', 'Ooty', '643001')`,
    [warehouseId, `WH-RS-${suffix}`],
  );

  const customerUserId = await insertUser(db, 'CUSTOMER', 'Restock Customer');
  const adminUserId = await insertUser(db, 'ADMIN', 'Restock Admin');
  const customerId = newId();
  await db.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [
    customerId,
    customerUserId,
    `C-RS-${suffix}`,
  ]);
  const walletId = newId();
  await db.query(
    `INSERT INTO wallets (id, owner_type, customer_id, balance, currency, status) VALUES ($1, 'CUSTOMER', $2, 0, 'INR', 'ACTIVE')`,
    [walletId, customerId],
  );
  await db.query(
    `INSERT INTO wallet_transactions (wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, remarks)
     VALUES ($1, $2, 'CREDIT', 'TOPUP_DIGITAL', 500.00, 500.00, 'TOPUP', gen_random_uuid(), 'restock fixture')`,
    [walletId, `restock-fixture-${walletId}`],
  );

  const { farmerId } = await insertFarmerWithPlot(db);
  const cropA = await insertCrop(db);
  const cropB = await insertCrop(db);

  const batchA = newId();
  const batchB = newId();
  await db.query(
    `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received)
     VALUES ($1, $2, $3, $4, 'GRADE_1', $5, 10.000), ($6, $7, $3, $8, 'GRADE_1', $5, 3.000)`,
    [batchA, `B-RS-A-${suffix}`, warehouseId, cropA, farmerId, batchB, `B-RS-B-${suffix}`, cropB],
  );
  await db.query(
    `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, remarks)
     VALUES ($1, $3, 'RECEIPT', 10.000, 0, 'fixture', 'restock fixture'),
            ($2, $3, 'RECEIPT', 3.000, 0, 'fixture', 'restock fixture')`,
    [batchA, batchB, warehouseId],
  );

  const orderId = newId();
  const orderNumber = `ORD-RS-${suffix}`;
  await db.query(
    `INSERT INTO orders (id, order_number, customer_id, warehouse_id, status, payment_status, payment_method, subtotal, total_amount)
     VALUES ($1, $2, $3, $4, 'CONFIRMED', 'PAID', 'WALLET', 110.00, 110.00)`,
    [orderId, orderNumber, customerId, warehouseId],
  );
  const itemA = newId();
  const itemB = newId();
  await db.query(
    `INSERT INTO order_items (id, order_id, crop_id, grade, qty_kg, unit_price, gst_rate, gst_amount, line_total)
     VALUES ($1, $3, $4, 'GRADE_1', 2.000, 25.00, 0, 0, 50.00),
            ($2, $3, $5, 'GRADE_1', 3.000, 20.00, 0, 0, 60.00)`,
    [itemA, itemB, orderId, cropA, cropB],
  );
  // The same rows checkout writes (orders.repo convertAllocationsAndAppendStockLedger).
  await db.query(
    `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, ref_id, remarks, created_by)
     VALUES ($1, $3, 'SALE', -2.000, 0, 'ORDER', $4, 'Customer order checkout', $5),
            ($2, $3, 'SALE', -3.000, 0, 'ORDER', $4, 'Customer order checkout', $5)`,
    [batchA, batchB, warehouseId, orderId, customerUserId],
  );

  return {
    warehouseId,
    customerUserId,
    customerId,
    walletId,
    adminUserId,
    orderId,
    orderNumber,
    batchA,
    itemA,
    batchB,
    itemB,
  };
}

export async function batchState(db: Executor, batchId: string): Promise<{ qty: string; status: string }> {
  const res = await db.query<{ qty: string; status: string }>(
    `SELECT qty_available::text AS qty, status FROM inventory_batches WHERE id = $1`,
    [batchId],
  );
  return res.rows[0]!;
}

/** Every RETURN_IN row on the batch, as signed kg strings. */
export async function returnInRows(db: Executor, batchId: string): Promise<{ qty: string; refType: string; refId: string }[]> {
  const res = await db.query<{ qty: string; refType: string; refId: string }>(
    `SELECT qty_delta::text AS qty, ref_type AS "refType", ref_id::text AS "refId"
       FROM stock_ledger
      WHERE batch_id = $1 AND movement_type = 'RETURN_IN'
      ORDER BY created_at, id`,
    [batchId],
  );
  return res.rows;
}

/** BR-37: qty_available equals the ledger sum for the batch. */
export async function ledgerMatchesBatch(db: Executor, batchId: string): Promise<boolean> {
  const res = await db.query<{ ok: boolean }>(
    `SELECT b.qty_available = COALESCE((SELECT SUM(l.qty_delta) FROM stock_ledger l WHERE l.batch_id = b.id), 0) AS ok
       FROM inventory_batches b WHERE b.id = $1`,
    [batchId],
  );
  return res.rows[0]!.ok;
}
