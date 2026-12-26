/**
 * Committed fixture for the checkout rules that need real, separate connections (BR-337, BR-338):
 * one warehouse, one funded customer, and crops / batches a test adds itself.
 *
 * Rows are COMMITTED (the routes open their own transactions), so this refuses any database whose
 * name does not end in _test; `cleanup` removes everything it made.
 */
import { signAccessToken } from '../auth/jwt.js';
import { pool, withTransaction } from '../db/pool.js';
import { deleteTestWarehouseAndFixtures, removeCommittedFixtures } from './committedFixtureCleanup.js';
import { insertFarmerWithPlot, insertUser, requireTestDatabaseName } from './dbFixtures.js';
import { newId } from './factories.js';

/** Asia/Kolkata calendar day in SQL, shifted by whole days. */
const istDay = (offset: number): string => `((now() AT TIME ZONE 'Asia/Kolkata')::date + (${offset}))`;

export interface CheckoutCustomer {
  userId: string;
  customerId: string;
  walletId: string;
  auth: { Authorization: string };
}

export interface CheckoutWorld {
  warehouseId: string;
  customer: CheckoutCustomer;
  /** A priced, active crop. */
  crop(): Promise<{ id: string; name: string }>;
  /** A stocked batch with an ONLINE allocation. `expiresInDays` null = no expiry date. */
  batch(
    cropId: string,
    opts: { qtyKg: string; expiresInDays: number | null; channels?: Record<string, string> },
  ): Promise<{ batchId: string; onlineAllocationId: string }>;
  setExpiry(batchId: string, expiresInDays: number | null): Promise<void>;
  cleanup(): Promise<void>;
}

export async function buildCheckoutWorld(): Promise<CheckoutWorld> {
  await requireTestDatabaseName(pool);
  const suffix = newId().slice(0, 8);
  const warehouseId = newId();
  await pool.query(
    `INSERT INTO warehouses (id, code, name, type, address, city, pincode)
     VALUES ($1, $2, 'Checkout WH', 'MAIN', '1 Rd', 'Ooty', '643001')`,
    [warehouseId, `WH-CO-${suffix}`],
  );
  const adminId = await insertUser(pool, 'ADMIN', 'Checkout Admin');
  const userId = await insertUser(pool, 'CUSTOMER', 'Checkout Customer');
  const customerId = newId();
  await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [
    customerId,
    userId,
    `C-CO-${suffix}`,
  ]);
  const walletId = newId();
  await pool.query(
    `INSERT INTO wallets (id, owner_type, customer_id, balance, currency, status) VALUES ($1, 'CUSTOMER', $2, 0, 'INR', 'ACTIVE')`,
    [walletId, customerId],
  );
  await pool.query(
    `INSERT INTO wallet_transactions (wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, remarks)
     VALUES ($1, $2, 'CREDIT', 'TOPUP_DIGITAL', 5000.00, 5000.00, 'TOPUP', gen_random_uuid(), 'checkout fixture')`,
    [walletId, `checkout-fixture-${walletId}`],
  );
  const { farmerId } = await insertFarmerWithPlot(pool);
  const farmerUser = await pool.query<{ user_id: string }>(`SELECT user_id FROM farmers WHERE id = $1`, [farmerId]);
  const category = await pool.query<{ id: string }>(`SELECT id FROM categories WHERE is_active LIMIT 1`);
  const cropIds: string[] = [];

  return {
    warehouseId,
    customer: {
      userId,
      customerId,
      walletId,
      auth: {
        Authorization: `Bearer ${signAccessToken({ sub: userId, roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId })}`,
      },
    },
    async crop() {
      const id = newId();
      const name = `Checkout Crop ${id.slice(0, 8)}`;
      await pool.query(`INSERT INTO crop_master (id, category_id, slug, name) VALUES ($1, $2, $3, $4)`, [
        id,
        category.rows[0]!.id,
        `checkout-${id}`,
        name,
      ]);
      await pool.query(
        `INSERT INTO retail_prices (crop_id, grade, price, effective_from, set_by) VALUES ($1, 'GRADE_1', 50.00, CURRENT_DATE - 2, $2)`,
        [id, adminId],
      );
      cropIds.push(id);
      return { id, name };
    },
    async batch(cropId, opts) {
      const batchId = newId();
      await pool.query(
        `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received, expiry_on)
         VALUES ($1, $2, $3, $4, 'GRADE_1', $5, $6::numeric, ${opts.expiresInDays === null ? 'NULL' : istDay(opts.expiresInDays)})`,
        [batchId, `B-CO-${batchId.slice(0, 12)}`, warehouseId, cropId, farmerId, opts.qtyKg],
      );
      await pool.query(
        `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, remarks)
         VALUES ($1, $2, 'RECEIPT', $3::numeric, 0, 'fixture', 'checkout fixture')`,
        [batchId, warehouseId, opts.qtyKg],
      );
      let onlineAllocationId = '';
      for (const [channel, qty] of Object.entries(opts.channels ?? { ONLINE: opts.qtyKg })) {
        const allocationId = newId();
        await pool.query(
          `INSERT INTO allocations (id, batch_id, warehouse_id, channel, allocated_qty) VALUES ($1, $2, $3, $4, $5::numeric)`,
          [allocationId, batchId, warehouseId, channel, qty],
        );
        if (channel === 'ONLINE') onlineAllocationId = allocationId;
      }
      return { batchId, onlineAllocationId };
    },
    async setExpiry(batchId, expiresInDays) {
      await pool.query(
        `UPDATE inventory_batches SET expiry_on = ${expiresInDays === null ? 'NULL' : istDay(expiresInDays)}, received_on = LEAST(received_on, ${istDay(expiresInDays ?? 0)}) WHERE id = $1`,
        [batchId],
      );
    },
    async cleanup() {
      await pool.query(
        `DELETE FROM payments WHERE ref_type = 'ORDER' AND ref_id IN (SELECT id FROM orders WHERE warehouse_id = $1)`,
        [warehouseId],
      );
      const client = await pool.connect();
      try {
        // Carts first, by warehouse; then everything reachable from the people and crops.
        await deleteTestWarehouseAndFixtures(client, warehouseId);
      } finally {
        client.release();
      }
      await removeCommittedFixtures(withTransaction, {
        warehouseIds: [warehouseId],
        cropIds,
        customerIds: [customerId],
        userIds: [userId, adminId, farmerUser.rows[0]!.user_id],
        farmerIds: [farmerId],
      });
    },
  };
}
