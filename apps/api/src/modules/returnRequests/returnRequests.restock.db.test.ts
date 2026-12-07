/**
 * BR-249 (returns half): a return refunded to the wallet (BR-61, APPROVED -> REFUNDED) puts the
 * accepted quantity of each line inspected as GOOD back on the batch that line was sold from, as a
 * RETURN_IN stock_ledger row, in the same transaction as the wallet credit. Lines inspected DAMAGED
 * or SPOILED are refunded but NOT restocked: docs/rules.md does not say whether such goods may be
 * sold again, so that sub-case is left to the owner (BR-249, open item) and this file pins the
 * implemented default.
 *
 * Every test runs on one client inside BEGIN ... ROLLBACK (src/test/restockWorld.ts).
 */
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { pool } from '../../db/pool.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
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
import { returnRequestsRepo, type ReturnRestockCandidate } from './returnRequests.repo.js';
import { createReturnRequestsService, planReturnRestock } from './returnRequests.service.js';

describeIfDatabase('BR-249: a refunded return restores stock through the ledger', () => {
  let ready = false;
  let client: pg.PoolClient;
  let world: RestockWorld;
  let returnId: string;

  beforeAll(async () => {
    ready = await requireDatabaseTables('return_requests', 'stock_ledger', 'wallet_transactions');
    if (ready) await requireTestDatabaseName(pool);
  });

  beforeEach(async (ctx) => {
    if (!ready) ctx.skip();
    client = await pool.connect();
    await client.query('BEGIN');
    world = await buildRestockWorld(client);
    await client.query(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [world.orderId]);
    // An APPROVED return, as inspect + approve leave it: line A came back GOOD (1.500 of 2.000 kg
    // accepted, 0.500 damaged), line B came back DAMAGED with all 3.000 kg accepted for refund.
    returnId = newId();
    await client.query(
      `INSERT INTO return_requests (id, order_id, customer_id, status, reason)
       VALUES ($1, $2, $3, 'APPROVED', 'Not as expected')`,
      [returnId, world.orderId, world.customerId],
    );
    await client.query(
      `INSERT INTO return_request_items (return_request_id, order_item_id, requested_qty, accepted_qty, damaged_qty, condition)
       VALUES ($1, $2, 2.000, 1.500, 0.500, 'GOOD'),
              ($1, $3, 3.000, 3.000, 0.000, 'DAMAGED')`,
      [returnId, world.itemA, world.itemB],
    );
  });

  afterEach(async () => {
    if (!client) return;
    await client.query('ROLLBACK');
    client.release();
  });

  function admin(): Actor {
    return { userId: world.adminUserId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null };
  }
  const scope = () =>
    aScope({ permission: 'rma.refund.wallet_process', roleCode: RoleCode.SUPER_ADMIN, userId: world.adminUserId });

  function service(repo = returnRequestsRepo) {
    return createReturnRequestsService({ db: client, runTx: savepointRunner(client), repo });
  }

  it('BR-249: a refunded return restores stock through the ledger', async () => {
    const result = await service().refundWallet(admin(), scope(), returnId, 'refund-key-1');
    expect(result.returnRequest.status).toBe('REFUNDED');
    // 1.500 kg x Rs 25 + 3.000 kg x Rs 20: the refund itself is unchanged by this rule.
    expect(result.amount).toBe('97.50');

    expect(await returnInRows(client, world.batchA)).toEqual([
      { qty: '1.500', refType: 'return_request', refId: returnId },
    ]);
    expect(await batchState(client, world.batchA)).toEqual({ qty: '9.500', status: 'ACTIVE' });
    expect(await ledgerMatchesBatch(client, world.batchA)).toBe(true);
  });

  it('BR-249: a DAMAGED or SPOILED returned line is refunded but not restocked (owner decision pending)', async () => {
    await service().refundWallet(admin(), scope(), returnId, 'refund-key-1');
    expect(await returnInRows(client, world.batchB)).toEqual([]);
    expect(await batchState(client, world.batchB)).toEqual({ qty: '0.000', status: 'DEPLETED' });
  });

  it('BR-249: replaying the refund (same or new Idempotency-Key) does not restock twice', async () => {
    const svc = service();
    const first = await svc.refundWallet(admin(), scope(), returnId, 'refund-key-1');
    const again = await svc.refundWallet(admin(), scope(), returnId, 'refund-key-1');
    const retried = await svc.refundWallet(admin(), scope(), returnId, 'refund-key-2');
    expect(again.walletTransactionId).toBe(first.walletTransactionId);
    expect(retried.walletTransactionId).toBe(first.walletTransactionId);

    expect(await returnInRows(client, world.batchA)).toHaveLength(1);
    expect(await batchState(client, world.batchA)).toEqual({ qty: '9.500', status: 'ACTIVE' });
  });

  it('BR-249: a failed restock rolls back the wallet credit and the REFUNDED transition', async () => {
    const svc = service({
      ...returnRequestsRepo,
      restockRefundedReturn: async () => {
        throw new Error('ledger refused the restock');
      },
    });

    await expect(svc.refundWallet(admin(), scope(), returnId, 'refund-key-1')).rejects.toThrow(
      'ledger refused the restock',
    );

    const credit = await client.query(
      `SELECT 1 FROM wallet_transactions WHERE ref_type = 'return_request' AND ref_id = $1`,
      [returnId],
    );
    expect(credit.rowCount).toBe(0);
    const row = await client.query<{ status: string }>(`SELECT status::text FROM return_requests WHERE id = $1`, [returnId]);
    expect(row.rows[0]!.status).toBe('APPROVED');
    expect(await returnInRows(client, world.batchA)).toEqual([]);
  });
});

describe('BR-249: planReturnRestock (pure)', () => {
  const candidate = (over: Partial<ReturnRestockCandidate>): ReturnRestockCandidate => ({
    orderItemId: 'item-1',
    condition: 'GOOD',
    acceptedQty: '1.000',
    batchId: 'batch-a',
    warehouseId: 'wh-1',
    soldQty: '2.000',
    restockedQty: '0.000',
    ...over,
  });

  it('BR-249: restocks a GOOD line for its accepted quantity, on the batch it was sold from', () => {
    expect(planReturnRestock([candidate({})])).toEqual([{ batchId: 'batch-a', warehouseId: 'wh-1', qtyKg: '1.000' }]);
  });

  it('BR-249: never restocks a batch past what the order took from it, net of earlier restocks', () => {
    expect(
      planReturnRestock([candidate({ acceptedQty: '2.000', soldQty: '2.000', restockedQty: '1.250' })]),
    ).toEqual([{ batchId: 'batch-a', warehouseId: 'wh-1', qtyKg: '0.750' }]);
    expect(planReturnRestock([candidate({ acceptedQty: '1.000', soldQty: '1.000', restockedQty: '1.000' })])).toEqual([]);
  });

  it('BR-249: spreads a line over several batches of its crop and grade, sharing each batch between lines', () => {
    expect(
      planReturnRestock([
        candidate({ orderItemId: 'item-1', acceptedQty: '1.500', batchId: 'batch-a', soldQty: '1.000' }),
        candidate({ orderItemId: 'item-1', acceptedQty: '1.500', batchId: 'batch-b', soldQty: '1.000' }),
        candidate({ orderItemId: 'item-2', acceptedQty: '1.000', batchId: 'batch-b', soldQty: '1.000' }),
      ]),
    ).toEqual([
      { batchId: 'batch-a', warehouseId: 'wh-1', qtyKg: '1.000' },
      { batchId: 'batch-b', warehouseId: 'wh-1', qtyKg: '1.000' },
    ]);
  });

  it('BR-249: a DAMAGED, SPOILED or uninspected line is not restocked (owner decision pending)', () => {
    expect(
      planReturnRestock([
        candidate({ orderItemId: 'item-1', condition: 'DAMAGED' }),
        candidate({ orderItemId: 'item-2', condition: 'SPOILED' }),
        candidate({ orderItemId: 'item-3', condition: null }),
      ]),
    ).toEqual([]);
  });
});
