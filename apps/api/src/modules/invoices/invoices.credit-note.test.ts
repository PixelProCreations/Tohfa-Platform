/**
 * BR-252: credit notes against PostgreSQL. The service-level arithmetic is in
 * invoices.checkout.test.ts; this file proves what only the database can: the CN number series,
 * the shape CHECKs, the row lock that stops two concurrent credits over-crediting one invoice, the
 * audit row committed with the credit note, and that a customer reads their own credit note (and
 * only theirs) through the existing invoice endpoints with no farm identity (BR-16, BR-36).
 *
 * Fixture rows are committed (the HTTP server reads through its own pool), tagged with this run and
 * deleted in afterAll; audit_log rows are append-only and stay, like every other suite's.
 */
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { parseMoney, RoleCode } from '@tohfa/shared-types';
import { IDS, newId } from '../../test/factories.js';
import { insertUser, requireDatabaseTables } from '../../test/dbFixtures.js';
import { pdfText } from '../../test/pdfText.js';
import type * as PoolModuleNs from '../../db/pool.js';
import type * as InvoicesServiceNs from './invoices.service.js';

type PoolModule = typeof PoolModuleNs;
type InvoicesServiceModule = typeof InvoicesServiceNs;

const FARM_TEXT = /farm|village|gps|fmb|latitude|longitude|batch/i;

describe('credit notes (PostgreSQL) — BR-252', () => {
  let ready = false;
  const dbIt = (name: string, fn: () => Promise<void>, timeout?: number): void => {
    it(name, async (ctx) => {
      if (!ready) return ctx.skip();
      await fn();
    }, timeout);
  };

  let server: Server;
  const tag = `br252-${Date.now()}`;
  const users: string[] = [];
  const orders: string[] = [];
  const invoiceIds: string[] = [];
  const customers = { a: '', b: '' };
  const tokens: Record<string, string> = {};
  let ootyId = '';
  let farmerName = '';
  let farmerId = '';

  // Loaded lazily so a run without a database never opens the pool.
  let pool: PoolModule['pool'];
  let withTransaction: PoolModule['withTransaction'];
  let invoicesService: InvoicesServiceModule['invoicesService'];

  /** A committed SALE_RETAIL invoice for customer A: 2 goods lines (300.00) + GST 15.00 = 315.00. */
  async function issueOriginal(): Promise<{ id: string; invoiceNumber: string }> {
    const orderId = newId();
    await pool.query(`INSERT INTO orders (id, order_number, customer_id, warehouse_id) VALUES ($1, $2, $3, $4)`, [
      orderId, `ORD-${tag}-${orders.length}`, customers.a, ootyId,
    ]);
    orders.push(orderId);
    const inv = await withTransaction((tx) =>
      invoicesService.issue(tx, {
        invoiceType: 'SALE_RETAIL',
        customerId: customers.a,
        orderId,
        totalAmount: parseMoney('315.00'),
        invoiceGst: parseMoney('15.00'),
        billTo: 'Credit Note Customer A',
        idempotencyKey: `${tag}-orig-${orders.length}`,
        lines: [
          { lineNo: 1, description: 'Carrot - Grade 1', qty: 2, unitPrice: parseMoney('50.00'), gstRate: 5, total: parseMoney('100.00') },
          { lineNo: 2, description: 'Beans - Grade 2', qty: 4, unitPrice: parseMoney('50.00'), gstRate: 5, total: parseMoney('200.00') },
        ],
      }),
    );
    invoiceIds.push(inv.id);
    return { id: inv.id, invoiceNumber: inv.invoiceNumber };
  }

  const credit = (input: Parameters<typeof invoicesService.issueCreditNote>[1]) =>
    withTransaction(async (tx) => {
      const out = await invoicesService.issueCreditNote(tx, input);
      if (!invoiceIds.includes(out.creditNote.id)) invoiceIds.push(out.creditNote.id);
      return out;
    });
  const actor = { userId: IDS.userSuperAdmin, roleCode: RoleCode.SUPER_ADMIN };

  beforeAll(async () => {
    ready = await requireDatabaseTables('invoices', 'invoice_lines', 'orders', 'customers', 'invoice_number_counters');
    if (!ready) return;
    const [{ createApp }, { signAccessToken }, poolModule, svc] = await Promise.all([
      import('../../app.js'),
      import('../../auth/jwt.js'),
      import('../../db/pool.js'),
      import('./invoices.service.js'),
    ]);
    pool = poolModule.pool;
    withTransaction = poolModule.withTransaction;
    invoicesService = svc.invoicesService;

    ootyId = (await pool.query<{ id: string }>(`SELECT id FROM warehouses WHERE code = 'WH-OOTY'`)).rows[0]!.id;
    const userA = await insertUser(pool, 'CUSTOMER', 'Credit Note Customer A');
    const userB = await insertUser(pool, 'CUSTOMER', 'Credit Note Customer B');
    farmerName = `Velu Farmer ${tag}`;
    const farmerUser = await insertUser(pool, 'FARMER', farmerName);
    users.push(userA, userB, farmerUser);
    customers.a = newId();
    customers.b = newId();
    await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3), ($4, $5, $6)`, [
      customers.a, userA, `${tag}-A`, customers.b, userB, `${tag}-B`,
    ]);
    farmerId = newId();
    await pool.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [farmerId, farmerUser, `TOHFA-${tag}`]);

    const sign = (sub: string, customerId: string): string =>
      signAccessToken({ sub, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId });
    tokens['a'] = sign(userA, customers.a);
    tokens['b'] = sign(userB, customers.b);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    if (!ready) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await withTransaction(async (tx) => {
      // Credit notes reference their originals: delete them first.
      await tx.query(`DELETE FROM invoice_lines WHERE invoice_id = ANY($1::uuid[])`, [invoiceIds]);
      await tx.query(`DELETE FROM invoices WHERE id = ANY($1::uuid[]) AND original_invoice_id IS NOT NULL`, [invoiceIds]);
      await tx.query(`DELETE FROM invoices WHERE id = ANY($1::uuid[])`, [invoiceIds]);
      // As invoice-buyer.test.ts: these orders never had a history row (asserted), and replica mode
      // only lets the orders DELETE skip the append-only statement trigger's cascade.
      const history = await tx.query(`SELECT 1 FROM order_status_history WHERE order_id = ANY($1::uuid[])`, [orders]);
      if (history.rowCount !== 0) throw new Error('fixture orders unexpectedly have order_status_history rows; refusing to delete them');
      await tx.query(`SET LOCAL session_replication_role = replica`);
      await tx.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orders]);
      await tx.query(`SET LOCAL session_replication_role = origin`);
      await tx.query(`DELETE FROM farmers WHERE id = $1`, [farmerId]);
      await tx.query(`DELETE FROM customers WHERE id = ANY($1::uuid[])`, [[customers.a, customers.b]]);
      await tx.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [users]);
    });
  });

  dbIt('BR-252a: a full credit note is numbered in its own CN series, references the original, flips it to CREDIT_NOTED and commits its audit row; a replay returns the same credit note', async () => {
    const orig = await issueOriginal();
    const out = await credit({ originalInvoiceId: orig.id, reason: 'ORDER_CANCELLED', idempotencyKey: `${tag}-full`, actor });
    expect(out.replayed).toBe(false);
    expect(out.creditNote.invoiceNumber).toMatch(/^TOH\/\d{4}-\d{2}\/CN\/\d{6,}$/);
    expect(out.creditNote).toMatchObject({
      invoiceType: 'CREDIT_NOTE',
      originalInvoiceId: orig.id,
      originalInvoiceNumber: orig.invoiceNumber,
      creditReason: 'ORDER_CANCELLED',
      totalAmount: '315.00',
      taxableAmount: '300.00',
      status: 'ISSUED',
    });
    const status = await pool.query<{ status: string }>(`SELECT status FROM invoices WHERE id = $1`, [orig.id]);
    expect(status.rows[0]!.status).toBe('CREDIT_NOTED');
    const audit = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action_code = 'invoice.credit_note.issue' AND entity_id = $1`,
      [out.creditNote.id],
    );
    expect(audit.rows[0]!.n).toBe(1);

    const replay = await credit({ originalInvoiceId: orig.id, reason: 'ORDER_CANCELLED', idempotencyKey: `${tag}-full`, actor });
    expect(replay.replayed).toBe(true);
    expect(replay.creditNote.id).toBe(out.creditNote.id);
    const count = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM invoices WHERE original_invoice_id = $1`, [orig.id]);
    expect(count.rows[0]!.n).toBe(1);
    const audits = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action_code = 'invoice.credit_note.issue' AND entity_id = $1`,
      [out.creditNote.id],
    );
    expect(audits.rows[0]!.n).toBe(1);
  });

  dbIt('BR-252b: partial credits keep the original ISSUED until they reach its total, then it is CREDIT_NOTED; a credit beyond the total is refused', async () => {
    const orig = await issueOriginal();
    await credit({ originalInvoiceId: orig.id, amount: parseMoney('100.00'), reason: 'RETURN_REFUND', idempotencyKey: `${tag}-p1`, actor });
    expect((await pool.query<{ status: string }>(`SELECT status FROM invoices WHERE id = $1`, [orig.id])).rows[0]!.status).toBe('ISSUED');
    await expect(
      credit({ originalInvoiceId: orig.id, amount: parseMoney('215.01'), reason: 'RETURN_REFUND', idempotencyKey: `${tag}-p2`, actor }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await credit({ originalInvoiceId: orig.id, amount: parseMoney('215.00'), reason: 'RETURN_REFUND', idempotencyKey: `${tag}-p3`, actor });
    expect((await pool.query<{ status: string }>(`SELECT status FROM invoices WHERE id = $1`, [orig.id])).rows[0]!.status).toBe('CREDIT_NOTED');
    const sum = await pool.query<{ total: string }>(
      `SELECT sum(total_amount)::text AS total FROM invoices WHERE original_invoice_id = $1`,
      [orig.id],
    );
    expect(sum.rows[0]!.total).toBe('315.00');
  });

  dbIt('BR-252c: two concurrent credits that together exceed the invoice cannot both commit (the original is row-locked)', async () => {
    const orig = await issueOriginal();
    const results = await Promise.allSettled([
      credit({ originalInvoiceId: orig.id, amount: parseMoney('200.00'), reason: 'RETURN_REFUND', idempotencyKey: `${tag}-c1`, actor }),
      credit({ originalInvoiceId: orig.id, amount: parseMoney('200.00'), reason: 'RETURN_REFUND', idempotencyKey: `${tag}-c2`, actor }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const sum = await pool.query<{ total: string }>(
      `SELECT sum(total_amount)::text AS total FROM invoices WHERE original_invoice_id = $1`,
      [orig.id],
    );
    expect(sum.rows[0]!.total).toBe('200.00');
  });

  dbIt('BR-252d: the database refuses a CREDIT_NOTE without an original, a sale invoice pointing at an original, and an unknown credit reason', async () => {
    const orig = await issueOriginal();
    const insert = (type: string, original: string | null, reason: string | null) =>
      pool.query(
        `INSERT INTO invoices (invoice_number, invoice_type, fiscal_year, taxable_amount, total_amount, status, original_invoice_id, credit_reason)
         VALUES ($1, $2::invoice_type, '2026-27', 1.00, 1.00, 'ISSUED', $3, $4)`,
        [`TOH/${tag}/${newId()}`, type, original, reason],
      );
    await expect(insert('CREDIT_NOTE', null, 'ORDER_CANCELLED')).rejects.toMatchObject({ code: '23514' });
    await expect(insert('SALE_RETAIL', orig.id, null)).rejects.toMatchObject({ code: '23514' });
    await expect(insert('CREDIT_NOTE', orig.id, 'GOODWILL')).rejects.toMatchObject({ code: '23514' });
  });

  dbIt('BR-252e / BR-16: the customer reads and downloads their own credit note through the invoice endpoints, with no farm identity; another customer gets 404', async () => {
    const orig = await issueOriginal();
    const out = await credit({
      originalInvoiceId: orig.id,
      lines: [{ originalLineNo: 2, qty: 1, amount: parseMoney('52.50') }],
      reason: 'RETURN_REFUND',
      // The free-text note is audit-only: it must never reach the customer.
      note: `Spoiled at ${farmerName}'s farm`,
      idempotencyKey: `${tag}-read`,
      actor,
    });
    const cnId = out.creditNote.id;

    const detail = await request(server).get(`/v1/invoices/${cnId}`).set('Authorization', `Bearer ${tokens['a']}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      invoiceType: 'CREDIT_NOTE',
      originalInvoiceId: orig.id,
      originalInvoiceNumber: orig.invoiceNumber,
      creditReason: 'RETURN_REFUND',
      totalAmount: '52.50',
    });
    expect(detail.body.lines.map((l: { description: string }) => l.description)).toEqual(['Beans - Grade 2']);
    const json = JSON.stringify(detail.body);
    expect(json).not.toContain(farmerName);
    expect(json).not.toContain(farmerId);
    expect(json).not.toMatch(FARM_TEXT);

    const list = await request(server).get('/v1/invoices?type=CREDIT_NOTE').set('Authorization', `Bearer ${tokens['a']}`);
    expect(list.status).toBe(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).toContain(cnId);

    const pdf = await request(server)
      .get(`/v1/invoices/${cnId}/download`)
      .set('Authorization', `Bearer ${tokens['a']}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdf.status).toBe(200);
    const text = pdfText(pdf.body as Buffer);
    expect(text).toContain('CREDIT NOTE');
    expect(text).toContain(out.creditNote.invoiceNumber);
    expect(text).toContain(orig.invoiceNumber);
    expect(text).toContain('Beans - Grade 2');
    expect(text).not.toContain(farmerName);
    expect(text).not.toContain('Spoiled');

    const other = await request(server).get(`/v1/invoices/${cnId}`).set('Authorization', `Bearer ${tokens['b']}`);
    expect(other.status).toBe(404);
    const otherPdf = await request(server).get(`/v1/invoices/${cnId}/download`).set('Authorization', `Bearer ${tokens['b']}`);
    expect(otherPdf.status).toBe(404);
    const otherList = await request(server).get('/v1/invoices?type=CREDIT_NOTE').set('Authorization', `Bearer ${tokens['b']}`);
    expect(otherList.body.items.map((i: { id: string }) => i.id)).not.toContain(cnId);
  });
});
