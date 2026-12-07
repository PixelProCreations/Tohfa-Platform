/**
 * BR-252 wiring: money going back to a customer's wallet for an order also credits that order's
 * SALE_RETAIL invoice (BR-251), in the SAME transaction as the wallet credit and the restock.
 *
 *  - Customer cancellation (ordersService.cancelOwnOrder): a full credit note, reason
 *    ORDER_CANCELLED, key `credit-note:cancel:<orderId>`.
 *  - Wallet-refunded return (returnRequestsService.refundWallet): a credit note for the refunded
 *    amount, reason RETURN_REFUND, key `credit-note:return:<returnId>`.
 *  - No checkout invoice (orders placed before BR-251): nothing is credited, the money flow is
 *    unchanged.
 *
 * Every test runs on one client inside BEGIN ... ROLLBACK (src/test/restockWorld.ts), so nothing is
 * committed to the test database.
 */
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { pool } from '../../db/pool.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { pdfText } from '../../test/pdfText.js';
import { batchState, buildRestockWorld, returnInRows, savepointRunner, type RestockWorld } from '../../test/restockWorld.js';
import type { Actor } from '../../auth/requireAuth.js';
import { createOrdersService } from '../orders/orders.service.js';
import { createReturnRequestsService } from '../returnRequests/returnRequests.service.js';
import { invoicesRepo } from './invoices.repo.js';
import { createInvoicesService, invoicesService } from './invoices.service.js';
import { renderInvoicePdf } from './pdf/invoice-pdf.js';

interface InvoiceRow {
  id: string;
  invoiceType: string;
  status: string;
  total: string;
  originalInvoiceId: string | null;
  creditReason: string | null;
  idempotencyKey: string | null;
  paymentWalletTxnId: string | null;
}

describeIfDatabase('BR-252: cancellations and wallet refunds issue a credit note in the same transaction', () => {
  let ready = false;
  let client: pg.PoolClient;
  let world: RestockWorld;
  let invoiceId: string;

  beforeAll(async () => {
    ready = await requireDatabaseTables('orders', 'invoices', 'stock_ledger', 'wallet_transactions', 'return_requests');
    if (ready) await requireTestDatabaseName(pool);
  });

  beforeEach(async (ctx) => {
    if (!ready) ctx.skip();
    client = await pool.connect();
    await client.query('BEGIN');
    world = await buildRestockWorld(client);
    // The checkout's invoice (BR-251), issued exactly as checkout does, on this transaction.
    const invoice = await invoicesService.issueForOnlineOrder(client, {
      orderId: world.orderId,
      gstRateBasisPoints: 0,
      paymentWalletTxnId: null,
      issuedBy: world.customerUserId,
    });
    invoiceId = invoice.id;
  });

  afterEach(async () => {
    if (!client) return;
    await client.query('ROLLBACK');
    client.release();
  });

  function customer(): Actor {
    return { userId: world.customerUserId, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId: world.customerId };
  }
  function admin(): Actor {
    return { userId: world.adminUserId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null };
  }
  const cancelScope = () =>
    aScope({ permission: 'order.cancel_own', roleCode: RoleCode.CUSTOMER, userId: world.customerUserId });
  const refundScope = () =>
    aScope({ permission: 'rma.refund.wallet_process', roleCode: RoleCode.SUPER_ADMIN, userId: world.adminUserId });

  function orders(creditNotes = invoicesService) {
    return createOrdersService({
      db: client,
      runTx: savepointRunner(client),
      events: { publish: async () => undefined },
      creditNotes,
    });
  }
  function returns(creditNotes = invoicesService) {
    return createReturnRequestsService({ db: client, runTx: savepointRunner(client), creditNotes });
  }

  async function invoicesOfOrder(): Promise<InvoiceRow[]> {
    const res = await client.query<InvoiceRow>(
      `SELECT id, invoice_type AS "invoiceType", status, total_amount::text AS total,
              original_invoice_id AS "originalInvoiceId", credit_reason AS "creditReason",
              idempotency_key AS "idempotencyKey", payment_wallet_txn_id AS "paymentWalletTxnId"
         FROM invoices WHERE order_id = $1 ORDER BY created_at, invoice_number`,
      [world.orderId],
    );
    return res.rows;
  }
  const creditNotesOf = async (): Promise<InvoiceRow[]> =>
    (await invoicesOfOrder()).filter((r) => r.invoiceType === 'CREDIT_NOTE');
  const original = async (): Promise<InvoiceRow> => (await invoicesOfOrder()).find((r) => r.id === invoiceId)!;

  /** An APPROVED return of the DELIVERED world order: line A GOOD 1.500 kg, line B DAMAGED 3.000 kg. */
  async function approvedReturn(lines: Array<{ item: string; qty: string; condition: string }>): Promise<string> {
    const returnId = newId();
    await client.query(
      `INSERT INTO return_requests (id, order_id, customer_id, status, reason) VALUES ($1, $2, $3, 'APPROVED', 'Not as expected')`,
      [returnId, world.orderId, world.customerId],
    );
    for (const line of lines) {
      await client.query(
        `INSERT INTO return_request_items (return_request_id, order_item_id, requested_qty, accepted_qty, damaged_qty, condition)
         VALUES ($1, $2, $3::numeric, $3::numeric, 0, $4)`,
        [returnId, line.item, line.qty, line.condition],
      );
    }
    return returnId;
  }
  const deliver = () => client.query(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [world.orderId]);

  it('BR-252: cancelling an order issues a full credit note for the invoice in the same transaction', async () => {
    await orders().cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind');

    const credits = await creditNotesOf();
    expect(credits).toHaveLength(1);
    const refund = await client.query<{ id: string; amount: string }>(
      `SELECT id, amount::text AS amount FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`,
      [world.orderId],
    );
    expect(credits[0]).toMatchObject({
      originalInvoiceId: invoiceId,
      creditReason: 'ORDER_CANCELLED',
      idempotencyKey: `credit-note:cancel:${world.orderId}`,
      total: '110.00',
      status: 'ISSUED',
      paymentWalletTxnId: refund.rows[0]!.id,
    });
    expect(refund.rows[0]!.amount).toBe('110.00');
    // A full credit: the original is now CREDIT_NOTED.
    expect((await original()).status).toBe('CREDIT_NOTED');
    // The wallet and stock behaviour of the cancel is unchanged (BR-247, BR-249).
    expect(await batchState(client, world.batchA)).toEqual({ qty: '10.000', status: 'ACTIVE' });
  });

  it('BR-252: a refunded return issues a credit note for the refunded amount', async () => {
    await deliver();
    const returnId = await approvedReturn([
      { item: world.itemA, qty: '1.500', condition: 'GOOD' },
      { item: world.itemB, qty: '3.000', condition: 'DAMAGED' },
    ]);
    const result = await returns().refundWallet(admin(), refundScope(), returnId, 'refund-key-1');
    expect(result.amount).toBe('97.50'); // 1.5 x 25 + 3 x 20

    const credits = await creditNotesOf();
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({
      originalInvoiceId: invoiceId,
      creditReason: 'RETURN_REFUND',
      idempotencyKey: `credit-note:return:${returnId}`,
      total: '97.50',
      paymentWalletTxnId: result.walletTransactionId,
    });
    // A partial credit leaves the original ISSUED.
    expect((await original()).status).toBe('ISSUED');
  });

  it('BR-252: the original invoice becomes CREDIT_NOTED only when its credits reach its total', async () => {
    await deliver();
    const first = await approvedReturn([{ item: world.itemB, qty: '3.000', condition: 'GOOD' }]);
    await returns().refundWallet(admin(), refundScope(), first, 'refund-key-1');
    expect((await original()).status).toBe('ISSUED'); // 60.00 of 110.00

    const second = await approvedReturn([{ item: world.itemA, qty: '2.000', condition: 'GOOD' }]);
    await returns().refundWallet(admin(), refundScope(), second, 'refund-key-2');
    const credits = await creditNotesOf();
    expect(credits.map((c) => c.total)).toEqual(['60.00', '50.00']);
    expect((await original()).status).toBe('CREDIT_NOTED'); // 110.00 of 110.00
  });

  it('BR-252: replaying a cancel/refund does not issue a second credit note', async () => {
    const svc = orders();
    await svc.cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind');
    await expect(svc.cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind')).rejects.toMatchObject({
      status: 409,
    });
    expect(await creditNotesOf()).toHaveLength(1);

    // The credit step itself is keyed: called again with the cancel's key it returns the same note.
    const again = await invoicesService.creditOrderRefund(client, {
      orderId: world.orderId,
      reason: 'ORDER_CANCELLED',
      idempotencyKey: `credit-note:cancel:${world.orderId}`,
      paymentWalletTxnId: null,
      actor: { userId: world.customerUserId },
    });
    expect(again).toMatchObject({ outcome: 'REPLAYED', creditNoteId: (await creditNotesOf())[0]!.id });
    expect(await creditNotesOf()).toHaveLength(1);
  });

  it('BR-252: replaying a wallet refund (same or new key) does not issue a second credit note', async () => {
    await deliver();
    const returnId = await approvedReturn([{ item: world.itemA, qty: '1.500', condition: 'GOOD' }]);
    const svc = returns();
    await svc.refundWallet(admin(), refundScope(), returnId, 'refund-key-1');
    await svc.refundWallet(admin(), refundScope(), returnId, 'refund-key-1');
    await svc.refundWallet(admin(), refundScope(), returnId, 'refund-key-2');
    const credits = await creditNotesOf();
    expect(credits).toHaveLength(1);
    expect(credits[0]!.total).toBe('37.50');
  });

  it('BR-252: a failed credit note rolls back the wallet credit and restock (cancel)', async () => {
    const broken = createInvoicesService({
      ...invoicesRepo,
      createInvoice: async () => {
        throw new Error('credit note refused');
      },
    });
    await expect(
      orders(broken).cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind'),
    ).rejects.toThrow('credit note refused');

    const refund = await client.query(`SELECT 1 FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`, [
      world.orderId,
    ]);
    expect(refund.rowCount).toBe(0);
    expect(await returnInRows(client, world.batchA)).toEqual([]);
    expect(await batchState(client, world.batchB)).toEqual({ qty: '0.000', status: 'DEPLETED' });
    const order = await client.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [world.orderId]);
    expect(order.rows[0]!.status).toBe('CONFIRMED');
    expect(await creditNotesOf()).toEqual([]);
    expect((await original()).status).toBe('ISSUED');
  });

  it('BR-252: a failed credit note rolls back the wallet credit and restock (return refund)', async () => {
    await deliver();
    const returnId = await approvedReturn([{ item: world.itemA, qty: '1.500', condition: 'GOOD' }]);
    const broken = createInvoicesService({
      ...invoicesRepo,
      createInvoice: async () => {
        throw new Error('credit note refused');
      },
    });
    await expect(returns(broken).refundWallet(admin(), refundScope(), returnId, 'refund-key-1')).rejects.toThrow(
      'credit note refused',
    );

    const refund = await client.query(`SELECT 1 FROM wallet_transactions WHERE ref_type = 'return_request' AND ref_id = $1`, [
      returnId,
    ]);
    expect(refund.rowCount).toBe(0);
    expect(await returnInRows(client, world.batchA)).toEqual([]);
    const status = await client.query<{ status: string }>(`SELECT status FROM return_requests WHERE id = $1`, [returnId]);
    expect(status.rows[0]!.status).toBe('APPROVED');
    expect(await creditNotesOf()).toEqual([]);
  });

  it('BR-252: an order without a checkout invoice is cancelled and refunded as before, with no credit note', async () => {
    // Orders placed before BR-251 have no invoice: the credit step is skipped, the money flow is not.
    await client.query(`DELETE FROM invoice_lines WHERE invoice_id = $1`, [invoiceId]);
    await client.query(`DELETE FROM invoices WHERE id = $1`, [invoiceId]);
    await orders().cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind');
    expect(await invoicesOfOrder()).toEqual([]);
    const refund = await client.query<{ amount: string }>(
      `SELECT amount::text AS amount FROM wallet_transactions WHERE ref_type = 'ORDER_CANCEL' AND ref_id = $1`,
      [world.orderId],
    );
    expect(refund.rows).toEqual([{ amount: '110.00' }]);
  });

  it('BR-16: credit note response/PDF contains no farm-identifying text', async () => {
    await orders().cancelOwnOrder(customer(), cancelScope(), world.orderId, 'Changed my mind');
    const credit = (await creditNotesOf())[0]!;

    const farm = await client.query<{ farmerId: string; farmerName: string; tohfaId: string; farmName: string; batchCodes: string[] }>(
      `SELECT f.id AS "farmerId", u.full_name AS "farmerName", f.tohfa_farmer_id AS "tohfaId", fm.name AS "farmName",
              ARRAY(SELECT batch_code FROM inventory_batches WHERE id IN ($2, $3)) AS "batchCodes"
         FROM inventory_batches b
         JOIN farmers f ON f.id = b.source_farmer_id
         JOIN users u ON u.id = f.user_id
         JOIN farms fm ON fm.farmer_id = f.id
        WHERE b.id = $1`,
      [world.batchA, world.batchA, world.batchB],
    );
    const identity = farm.rows[0]!;
    const forbidden = [identity.farmerId, identity.farmerName, identity.tohfaId, identity.farmName, ...identity.batchCodes, 'Fixture Zone'];

    const view = await invoicesRepo.findById(client, credit.id, { kind: 'customer', customerId: world.customerId });
    expect(view).not.toBeNull();
    const json = JSON.stringify(view);
    const text = pdfText(await renderInvoicePdf({ invoice: view! }));
    for (const needle of forbidden) {
      expect(json).not.toContain(needle);
      expect(text).not.toContain(needle);
    }
    expect(view).not.toHaveProperty('farmerId');
  });
});
