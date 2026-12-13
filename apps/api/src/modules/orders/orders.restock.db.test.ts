/**
 * BR-249 (cancellation half): a customer cancellation that refunds the wallet also puts back, through
 * the append-only stock_ledger, exactly the stock the order's checkout took — one RETURN_IN row per
 * consumed batch, for the quantity that batch's SALE rows removed, in the same transaction as the
 * wallet credit and the status change.
 *
 * Every test runs on one client inside BEGIN ... ROLLBACK (src/test/restockWorld.ts), so nothing is
 * committed to the test database.
 */
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, aScope } from '../../test/factories.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import {
  batchState,
  buildRestockWorld,
  ledgerMatchesBatch,
  returnInRows,
  savepointRunner,
  type RestockWorld,
} from '../../test/restockWorld.js';
import type { Actor } from '../../auth/requireAuth.js';
import { createOrdersService } from './orders.service.js';

describeIfDatabase('BR-249: order cancellation restores stock through the ledger', () => {
  let ready = false;
  let client: pg.PoolClient;
  let world: RestockWorld;

  beforeAll(async () => {
    ready = await requireDatabaseTables('orders', 'stock_ledger', 'wallet_transactions');
    if (ready) await requireTestDatabaseName(pool);
  });

  beforeEach(async (ctx) => {
    if (!ready) ctx.skip();
    client = await pool.connect();
    await client.query('BEGIN');
    world = await buildRestockWorld(client);
  });

  afterEach(async () => {
    if (!client) return;
    await client.query('ROLLBACK');
    client.release();
  });

  function customer(): Actor {
    return {
      userId: world.customerUserId,
      roles: [{ code: RoleCode.CUSTOMER }],
      farmerId: null,
      customerId: world.customerId,
    };
  }

  function service() {
    return createOrdersService({
      db: client,
      runTx: savepointRunner(client),
      events: { publish: async () => undefined },
    });
  }

  const scope = () =>
    aScope({ permission: 'order.cancel_own', roleCode: RoleCode.CUSTOMER, userId: world.customerUserId });

  it('BR-249: cancelling an order restores each consumed batch quantity through the stock ledger', async () => {
    expect(await batchState(client, world.batchA)).toEqual({ qty: '8.000', status: 'ACTIVE' });
    expect(await batchState(client, world.batchB)).toEqual({ qty: '0.000', status: 'DEPLETED' });

    const result = await service().cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind');
    expect(result.status).toBe('CANCELLED');

    expect(await returnInRows(client, world.batchA)).toEqual([
      { qty: '2.000', refType: 'ORDER_CANCEL', refId: world.orderId },
    ]);
    expect(await returnInRows(client, world.batchB)).toEqual([
      { qty: '3.000', refType: 'ORDER_CANCEL', refId: world.orderId },
    ]);
    // The trigger, not the service, moved the cache — and a sold-out batch is sellable again.
    expect(await batchState(client, world.batchA)).toEqual({ qty: '10.000', status: 'ACTIVE' });
    expect(await batchState(client, world.batchB)).toEqual({ qty: '3.000', status: 'ACTIVE' });
    expect(await ledgerMatchesBatch(client, world.batchA)).toBe(true);
    expect(await ledgerMatchesBatch(client, world.batchB)).toBe(true);

    // The wallet credit the cancel already made is unchanged by this rule: exactly one, for the total.
    const credit = await client.query<{ amount: string }>(
      `SELECT amount::text AS amount FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`,
      [world.orderId],
    );
    expect(credit.rows).toEqual([{ amount: '110.00' }]);
  });

  it('BR-249: replaying the same cancel does not restock twice', async () => {
    const svc = service();
    await svc.cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind');
    await expect(svc.cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind')).rejects.toMatchObject({
      status: 409,
    });

    expect(await returnInRows(client, world.batchA)).toHaveLength(1);
    expect(await returnInRows(client, world.batchB)).toHaveLength(1);
    expect(await batchState(client, world.batchA)).toEqual({ qty: '10.000', status: 'ACTIVE' });
    expect(await batchState(client, world.batchB)).toEqual({ qty: '3.000', status: 'ACTIVE' });
  });

  it('BR-249: a rollback of the wallet credit leaves no restock row', async () => {
    // Occupy the wallet credit's idempotency key, so the credit INSERT fails AFTER the restock has
    // been written in the same transaction. The whole cancel must roll back: no restock, no status.
    await client.query(
      `INSERT INTO wallet_transactions (wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, remarks)
       VALUES ($1, $2, 'CREDIT', 'TOPUP_DIGITAL', 1.00, 501.00, 'TOPUP', gen_random_uuid(), 'collides with the cancel credit')`,
      [world.walletId, `order-cancel-${world.orderId}`],
    );

    await expect(
      service().cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind'),
    ).rejects.toBeDefined();

    expect(await returnInRows(client, world.batchA)).toEqual([]);
    expect(await returnInRows(client, world.batchB)).toEqual([]);
    expect(await batchState(client, world.batchA)).toEqual({ qty: '8.000', status: 'ACTIVE' });
    expect(await batchState(client, world.batchB)).toEqual({ qty: '0.000', status: 'DEPLETED' });
    const order = await client.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [world.orderId]);
    expect(order.rows[0]!.status).toBe('CONFIRMED');
  });

  it('BR-249: a failed restock rolls back the cancel and its wallet credit', async () => {
    // The opposite direction: a restock the ledger refuses (here, a batch whose warehouse no longer
    // matches the ledger row it would copy) must not leave a refund behind. Simulated by sabotaging
    // the repo's restock step.
    const { ordersRepo } = await import('./orders.repo.js');
    const svc = createOrdersService({
      db: client,
      runTx: savepointRunner(client),
      events: { publish: async () => undefined },
      repo: {
        ...ordersRepo,
        restockCancelledOrder: async () => {
          throw new Error('ledger refused the restock');
        },
      },
    });

    await expect(svc.cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind')).rejects.toThrow(
      'ledger refused the restock',
    );

    const credit = await client.query(
      `SELECT 1 FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`,
      [world.orderId],
    );
    expect(credit.rowCount).toBe(0);
    const order = await client.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [world.orderId]);
    expect(order.rows[0]!.status).toBe('CONFIRMED');
  });

  it('BR-249: the restock rows are append-only like every ledger row (UPDATE and DELETE refused)', async () => {
    await service().cancelOwnOrder(customer(), scope(), world.orderId, 'Changed my mind');
    const row = await client.query<{ id: string }>(
      `SELECT id FROM stock_ledger WHERE batch_id = $1 AND movement_type = 'RETURN_IN'`,
      [world.batchA],
    );
    expect(row.rowCount).toBe(1);
    for (const sql of [
      `UPDATE stock_ledger SET qty_delta = 99 WHERE id = $1`,
      `DELETE FROM stock_ledger WHERE id = $1`,
    ]) {
      await client.query('SAVEPOINT attack');
      await expect(client.query(sql, [row.rows[0]!.id])).rejects.toBeDefined();
      await client.query('ROLLBACK TO SAVEPOINT attack');
    }
    expect(await batchState(client, world.batchA)).toEqual({ qty: '10.000', status: 'ACTIVE' });
  });
});
