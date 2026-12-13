/**
 * The database gate shared by the demo-seed tests.
 *
 * WHY the demo-seed tests refuse most databases: the seed COMMITS (it drives the real services,
 * each of which opens and commits its own transaction), so it cannot be rolled back like an
 * ordinary integration test. src/test/dbSafety.ts already refuses any database whose name does not
 * end in `_test`; on top of that the demo-seed tests run only when
 *   - the database name ends with `_scratch_test` (e.g. `tohfa_seed_scratch_test`), or
 *   - it ends with `_test` AND `SEED_DEMO_TESTS=true` is set explicitly.
 * An unset DATABASE_URL (which src/test/setup.ts defaults to `tohfa_test`) never qualifies, so a
 * plain `pnpm test` or CI run never writes demo rows into the shared test database.
 */
import { describe } from 'vitest';

function targetDatabaseName(): string | null {
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw.length === 0) return null;
  try {
    return decodeURIComponent(new URL(raw).pathname.replace(/^\//, ''));
  } catch {
    return null;
  }
}

export function demoSeedTestsAllowed(): boolean {
  if (process.env['TOHFA_TEST_DATABASE_URL_DEFAULTED'] === '1') return false;
  const name = targetDatabaseName();
  if (name === null) return false;
  if (name.endsWith('_scratch_test')) return true;
  return name.endsWith('_test') && process.env['SEED_DEMO_TESTS'] === 'true';
}

/**
 * WHY this exists: the suite's globalSetup (src/test/globalSetup.ts -> purgeNonSeedUsers) deletes
 * every non-canonical user and farmer at the start and end of EVERY vitest run, demo accounts
 * included, but leaves the farmer's purchase orders, quality checks, batches, ledger rows,
 * allocations and stock adjustments behind (with FK triggers off, so they become orphans); for
 * customers it likewise leaves carts, top-ups and wallet ledger rows behind. Those
 * orphans would then be counted by the catalog next to the freshly re-seeded stock. This removes
 * exactly them (rows whose farmer, receipt or batch no longer exists), the same way the harness
 * deletes committed fixtures (replica mode, one transaction), and refuses any database that is
 * not a `*_scratch_test` one.
 */
export async function purgeHarnessOrphans(pool: {
  connect(): Promise<{ query(sql: string, params?: unknown[]): Promise<unknown>; release(): void }>;
  query<R>(sql: string): Promise<{ rows: R[] }>;
}): Promise<void> {
  const name = (await pool.query<{ name: string }>('SELECT current_database() AS name')).rows[0]?.name ?? '';
  if (!name.endsWith('_scratch_test')) throw new Error(`refusing to purge orphans in "${name}"`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    // Stage C: the harness deletes customers and their wallets but leaves their carts, top-ups and
    // wallet ledger rows. A stale top-up would keep its UNIQUE fiscal cash tag, so the re-seed
    // would skip it and the fresh wallet would stay empty. Carts go first: they hold allocations.
    const orphanCarts = `(SELECT id FROM carts WHERE customer_id NOT IN (SELECT id FROM customers))`;
    await client.query(`DELETE FROM cart_items WHERE cart_id IN ${orphanCarts}`);
    await client.query(`DELETE FROM carts WHERE id IN ${orphanCarts}`);
    await client.query(`DELETE FROM topups WHERE wallet_id NOT IN (SELECT id FROM wallets)`);
    await client.query(`DELETE FROM wallet_transactions WHERE wallet_id NOT IN (SELECT id FROM wallets)`);
    const orphanBatches = `(SELECT id FROM inventory_batches WHERE source_farmer_id NOT IN (SELECT id FROM farmers))`;
    await client.query(
      `DELETE FROM stock_adjustment_evidence WHERE adjustment_id IN (SELECT id FROM stock_adjustments WHERE batch_id IN ${orphanBatches})`,
    );
    await client.query(`DELETE FROM stock_adjustments WHERE batch_id IN ${orphanBatches}`);
    await client.query(`DELETE FROM stock_ledger WHERE batch_id IN ${orphanBatches}`);
    await client.query(`DELETE FROM allocations WHERE batch_id IN ${orphanBatches}`);
    await client.query(`DELETE FROM inventory_batches WHERE id IN ${orphanBatches}`);
    await client.query(
      `DELETE FROM quality_check_items WHERE quality_check_id IN
         (SELECT id FROM quality_checks WHERE goods_receipt_id NOT IN (SELECT id FROM goods_receipts))`,
    );
    await client.query(`DELETE FROM quality_checks WHERE goods_receipt_id NOT IN (SELECT id FROM goods_receipts)`);
    await client.query(
      `DELETE FROM goods_receipt_discrepancies WHERE goods_receipt_id NOT IN (SELECT id FROM goods_receipts)`,
    );
    await client.query(`DELETE FROM purchase_orders WHERE farmer_id NOT IN (SELECT id FROM farmers)`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

type DescribeFn = (name: string, fn: () => void) => void;

export const describeIfScratch: DescribeFn = demoSeedTestsAllowed() ? describe : describe.skip;
