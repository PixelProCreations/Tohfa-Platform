/**
 * Demo seed, whole-database reconciliation: after every stage (A-E) has run on ONE database, the
 * ledgers, the money and the customer-facing anonymity rule must all agree with each other.
 *
 * WHY a separate file: each stage test checks the rows its own stage wrote. The stages were built
 * one at a time, so nothing else proves that the numbers one stage writes (orders, refunds,
 * receipts, payouts) still reconcile with the numbers another stage writes (invoices, credit notes,
 * the finance summary). Every check below compares two independently written sources of the same
 * figure, computed in SQL over the seeded database, in integer paise (never a float).
 *
 * Runs only against a throwaway `*_scratch_test` database: see testSupport.ts for why and how. The
 * SQL checks read one REPEATABLE READ snapshot that is always rolled back, so the test never
 * changes data; the append-only check attempts its UPDATE/DELETE inside a transaction that is
 * rolled back as well.
 *
 * A human-readable table of every compared pair is printed at the end of the file's run.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

interface SummaryRow {
  check: string;
  compared: string;
  left: string;
  right: string;
  ok: boolean;
}

const summary: SummaryRow[] = [];

/** Integer paise (as text or bigint) -> "1234.56" for the printed table. */
function rupees(paise: string | bigint): string {
  const p = BigInt(paise);
  const negative = p < 0n;
  const abs = negative ? -p : p;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

function record(check: string, compared: string, left: string, right: string): void {
  summary.push({ check, compared, left, right, ok: left === right });
}

/** Run `fn` against one consistent snapshot of the database, then roll back whatever happened. */
async function inSnapshot<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const { pool } = await import('../../db/pool.js');
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** The SQL value of one accepted goods receipt in paise: what TOHFA owes the farmer for it (BR-144). */
const RECEIPT_VALUE_PAISE = `round(po.price_per_kg * gr.accepted_qty_kg * 100)`;
const ACCEPTED_RECEIPT = `gr.accepted_qty_kg > 0 AND gr.status IN ('ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE')`;

describeIfScratch('demo seed reconciliation: ledgers, money and BR-16 across stages A-E (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 600_000);

  afterAll(() => {
    if (summary.length === 0) return;
    const headers: SummaryRow = { check: 'check', compared: 'compared (left = right)', left: 'left', right: 'right', ok: true };
    const width = (key: keyof Omit<SummaryRow, 'ok'>) => Math.max(...[headers, ...summary].map((r) => r[key].length));
    const w = { check: width('check'), compared: width('compared'), left: width('left'), right: width('right') };
    const line = (r: SummaryRow, verdict: string) =>
      `| ${r.check.padEnd(w.check)} | ${r.compared.padEnd(w.compared)} | ${r.left.padStart(w.left)} | ${r.right.padStart(w.right)} | ${verdict.padEnd(4)} |`;
    const rule = `|${'-'.repeat(w.check + 2)}|${'-'.repeat(w.compared + 2)}|${'-'.repeat(w.left + 2)}|${'-'.repeat(w.right + 2)}|------|`;
    console.log(
      ['', 'DEMO SEED RECONCILIATION SUMMARY', line(headers, 'ok?'), rule, ...summary.map((r) => line(r, r.ok ? 'OK' : 'FAIL')), ''].join('\n'),
    );
  });

  it('ledger: every wallet balance equals the signed sum of its wallet_transactions (all wallets)', async () => {
    const rows = await inSnapshot((db) =>
      db.query<{ id: string; owner_type: string; balance: string; ledger: string; txns: number }>(
        `SELECT w.id::text, w.owner_type::text AS owner_type,
                round(w.balance * 100)::bigint::text AS balance,
                coalesce(round(sum(CASE t.direction WHEN 'CREDIT' THEN t.amount WHEN 'DEBIT' THEN -t.amount END) * 100), 0)::bigint::text AS ledger,
                count(t.id)::int AS txns
           FROM wallets w LEFT JOIN wallet_transactions t ON t.wallet_id = w.id
       GROUP BY w.id`,
      ),
    );
    // Positive control: 6 demo customers and 4 demo farmers each hold a wallet, and money moved.
    expect(rows.rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.rows.reduce((n, r) => n + r.txns, 0)).toBeGreaterThan(0);
    for (const ownerType of [...new Set(rows.rows.map((r) => r.owner_type))].sort()) {
      const mine = rows.rows.filter((r) => r.owner_type === ownerType);
      const balance = mine.reduce((s, r) => s + BigInt(r.balance), 0n);
      const ledger = mine.reduce((s, r) => s + BigInt(r.ledger), 0n);
      record('1 wallets', `${ownerType} wallets (${mine.length}): sum balance = sum signed txns`, rupees(balance), rupees(ledger));
    }
    const mismatched = rows.rows.filter((r) => r.balance !== r.ledger);
    record('1 wallets', 'wallets whose balance != own ledger', String(mismatched.length), '0');
    for (const r of rows.rows) expect(r.balance, `wallet ${r.id} (${r.owner_type}) balance = ledger`).toBe(r.ledger);
  });

  it('BR-253: every listing\'s crop is grown by its farmer (a live GROWING or HARVESTED planting on the farmer\'s own plot)', async () => {
    const rows = await inSnapshot((db) =>
      db.query<{ listing_number: string; farmer: string; crop: string; grown: boolean }>(
        `SELECT l.listing_number, u.full_name AS farmer, cm.slug AS crop,
                EXISTS (
                  SELECT 1
                    FROM farm_crops fc
                    JOIN plots p ON p.id = fc.plot_id
                    JOIN farms f ON f.id = p.farm_id
                   WHERE f.farmer_id = l.farmer_id
                     AND fc.crop_id = l.crop_id
                     AND fc.status IN ('GROWING', 'HARVESTED')
                     AND fc.deleted_at IS NULL AND p.deleted_at IS NULL AND f.deleted_at IS NULL
                ) AS grown
           FROM produce_listings l
           JOIN farmers fr ON fr.id = l.farmer_id
           JOIN users u ON u.id = fr.user_id
           JOIN crop_master cm ON cm.id = l.crop_id
          WHERE u.email LIKE '%@tohfa.demo' AND l.deleted_at IS NULL
       ORDER BY l.listing_number`,
      ),
    );
    // Positive control: stage B lists produce for every demo farmer.
    expect(rows.rows.length).toBeGreaterThan(0);
    const notGrown = rows.rows.filter((r) => !r.grown);
    record('0 listings', 'demo listings whose crop the farmer does not grow', String(notGrown.length), '0');
    expect(notGrown.map((r) => `${r.listing_number} ${r.farmer} ${r.crop}`)).toEqual([]);
  });

  it('ledger: every inventory batch qty_available equals the sum of its stock_ledger qty_delta (all batches)', async () => {
    const rows = await inSnapshot((db) =>
      db.query<{ batch_code: string; available: string; ledger: string; rows: number }>(
        `SELECT b.batch_code,
                round(b.qty_available * 1000)::bigint::text AS available,
                coalesce(round(sum(l.qty_delta) * 1000), 0)::bigint::text AS ledger,
                count(l.id)::int AS rows
           FROM inventory_batches b LEFT JOIN stock_ledger l ON l.batch_id = b.id
       GROUP BY b.id`,
      ),
    );
    expect(rows.rows.length).toBeGreaterThanOrEqual(15);
    const grams = (key: 'available' | 'ledger') => rows.rows.reduce((s, r) => s + BigInt(r[key]), 0n);
    const kg = (g: bigint) => `${(g / 1000n).toString()}.${(g % 1000n).toString().padStart(3, '0')} kg`;
    record('2 stock', `batches (${rows.rows.length}): sum qty_available = sum ledger qty_delta`, kg(grams('available')), kg(grams('ledger')));
    const mismatched = rows.rows.filter((r) => r.available !== r.ledger);
    record('2 stock', 'batches whose qty_available != own ledger', String(mismatched.length), '0');
    for (const r of rows.rows) expect(r.available, `${r.batch_code} qty_available = ledger`).toBe(r.ledger);
  });

  it('customer money: wallet-paid orders = order debits = SALE_RETAIL invoices; credit notes = wallet refunds; invoice net = finance summary sales revenue less refunds', async () => {
    const { pool } = await import('../../db/pool.js');
    const { stageCCustomerRefs } = await import('./stageC.js');
    const { stageEActors } = await import('./stageE.js');
    const { scopeFor } = await import('./context.js');
    const { financeService } = await import('../../modules/finance/finance.service.js');
    const { parseMoney, toPaise } = await import('@tohfa/shared-types');

    const customerIds = (await stageCCustomerRefs(pool)).map((c) => c.customerId);
    expect(customerIds).toHaveLength(6);

    const sums = await inSnapshot(async (db) => {
      const res = await db.query<Record<string, string>>(
        `WITH o AS (SELECT * FROM orders WHERE customer_id = ANY($1::uuid[])),
              sale AS (SELECT i.*, o.status AS order_status, o.payment_status AS order_payment_status, o.completed_at
                         FROM invoices i JOIN o ON o.id = i.order_id WHERE i.invoice_type = 'SALE_RETAIL'),
              cn AS (SELECT i.*, o.status AS order_status
                       FROM invoices i JOIN o ON o.id = i.order_id WHERE i.invoice_type = 'CREDIT_NOTE')
         SELECT
           (SELECT count(*) FROM orders WHERE NOT (customer_id = ANY($1::uuid[])))::text AS other_orders,
           (SELECT count(*) FROM o)::text AS orders,
           (SELECT count(*) FROM sale)::text AS sale_count,
           (SELECT count(*) FROM cn)::text AS cn_count,
           coalesce((SELECT round(sum(total_amount) * 100) FROM o WHERE payment_method = 'WALLET' AND payment_status = 'PAID'), 0)::bigint::text AS wallet_paid_orders,
           -- Checkout writes the debit BEFORE the order row exists, so its ref_id is the order's
           -- CART id (ref_type 'ORDER'): orders.service.ts checkout, walletSvc.move refId: cart.id.
           coalesce((SELECT round(sum(t.amount) * 100) FROM wallet_transactions t JOIN o ON o.cart_id = t.ref_id
                      WHERE t.type = 'ORDER_DEBIT' AND t.direction = 'DEBIT' AND t.ref_type = 'ORDER'), 0)::bigint::text AS order_debits,
           -- The same debits reached a second way: each SALE_RETAIL invoice names its payment row.
           coalesce((SELECT round(sum(t.amount) * 100) FROM wallet_transactions t JOIN sale ON sale.payment_wallet_txn_id = t.id
                      WHERE t.type = 'ORDER_DEBIT' AND t.direction = 'DEBIT'), 0)::bigint::text AS invoice_payment_debits,
           coalesce((SELECT round(sum(total_amount) * 100) FROM sale), 0)::bigint::text AS sale_invoices,
           coalesce((SELECT round(sum(total_amount) * 100) FROM cn), 0)::bigint::text AS credit_notes,
           coalesce((SELECT round(sum(t.amount) * 100) FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
                      WHERE w.customer_id = ANY($1::uuid[]) AND t.type = 'ORDER_REFUND' AND t.direction = 'CREDIT'), 0)::bigint::text AS refunds_credited,
           coalesce((SELECT round(sum(total_amount) * 100) FROM sale
                      WHERE order_status IN ('DELIVERED', 'PICKED_UP') AND order_payment_status = 'PAID' AND completed_at IS NOT NULL), 0)::bigint::text AS recognised_invoices,
           coalesce((SELECT round(sum(total_amount) * 100) FROM sale
                      WHERE order_status NOT IN ('DELIVERED', 'PICKED_UP', 'CANCELLED')), 0)::bigint::text AS in_flight_invoices,
           coalesce((SELECT round(sum(total_amount) * 100) FROM sale WHERE order_status = 'CANCELLED'), 0)::bigint::text AS cancelled_invoices,
           coalesce((SELECT round(sum(total_amount) * 100) FROM cn WHERE order_status = 'CANCELLED'), 0)::bigint::text AS cancel_credit_notes,
           coalesce((SELECT round(sum(total_amount) * 100) FROM cn WHERE order_status <> 'CANCELLED'), 0)::bigint::text AS return_credit_notes,
           (SELECT count(*) FROM cn
             WHERE NOT EXISTS (SELECT 1 FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
                                WHERE t.id = cn.payment_wallet_txn_id AND t.type = 'ORDER_REFUND' AND t.direction = 'CREDIT'
                                  AND t.amount = cn.total_amount AND w.customer_id = cn.customer_id))::text AS cn_without_refund`,
        [customerIds],
      );
      return res.rows[0]!;
    });

    const summaryView = await financeService.summary(
      scopeFor((await stageEActors(pool)).superAdmin, 'finance.dashboard.view'),
      {},
    );
    const salesRevenue = BigInt(toPaise(parseMoney(summaryView.salesRevenue)));
    const refunds = BigInt(toPaise(parseMoney(summaryView.refunds)));
    const net = BigInt(sums['sale_invoices']!) - BigInt(sums['credit_notes']!);
    const inFlight = BigInt(sums['in_flight_invoices']!);
    const cancelledNet = BigInt(sums['cancelled_invoices']!) - BigInt(sums['cancel_credit_notes']!);

    record('3 customer', `wallet-paid order totals = ORDER_DEBIT wallet txns (${sums['orders']} orders, via cart)`, rupees(sums['wallet_paid_orders']!), rupees(sums['order_debits']!));
    record('3 customer', 'wallet-paid order totals = debits named as invoice payment refs', rupees(sums['wallet_paid_orders']!), rupees(sums['invoice_payment_debits']!));
    record('3 customer', `wallet-paid order totals = SALE_RETAIL invoices (${sums['sale_count']})`, rupees(sums['wallet_paid_orders']!), rupees(sums['sale_invoices']!));
    record('3 customer', `credit notes (${sums['cn_count']}) = ORDER_REFUND wallet credits`, rupees(sums['credit_notes']!), rupees(sums['refunds_credited']!));
    record('3 customer', 'credit notes not matched 1:1 to their wallet refund', sums['cn_without_refund']!, '0');
    record('3 customer', 'cancelled: SALE_RETAIL invoice = its credit note', rupees(sums['cancelled_invoices']!), rupees(sums['cancel_credit_notes']!));
    record('3 customer', 'finance salesRevenue = invoices of DELIVERED/PICKED_UP paid orders', rupees(salesRevenue), rupees(sums['recognised_invoices']!));
    record('3 customer', 'finance refunds = credit notes for returns', rupees(refunds), rupees(sums['return_credit_notes']!));
    record(
      '3 customer',
      'invoices - credit notes = (salesRevenue - refunds) + in-flight order invoices',
      rupees(net),
      rupees(salesRevenue - refunds + inFlight),
    );
    record('3 customer', '  of which in-flight (CONFIRMED..OUT_FOR_DELIVERY) invoices', rupees(inFlight), rupees(inFlight));

    // Precondition: the finance summary is database-wide, so it is comparable only when every order
    // in the database belongs to a demo customer (true on the scratch database).
    expect(sums['other_orders']).toBe('0');
    // Positive controls: 11 orders, 11 invoices, 3 credit notes (one cancellation, two refunded returns).
    expect(Number(sums['orders'])).toBeGreaterThanOrEqual(11);
    expect(sums['sale_count']).toBe(sums['orders']);
    expect(Number(sums['cn_count'])).toBeGreaterThanOrEqual(3);
    expect(BigInt(sums['wallet_paid_orders']!)).toBeGreaterThan(0n);

    expect(sums['order_debits']).toBe(sums['wallet_paid_orders']);
    expect(sums['invoice_payment_debits']).toBe(sums['wallet_paid_orders']);
    expect(sums['sale_invoices']).toBe(sums['wallet_paid_orders']);
    expect(sums['credit_notes']).toBe(sums['refunds_credited']);
    expect(sums['cn_without_refund']).toBe('0');
    expect(cancelledNet).toBe(0n);
    expect(salesRevenue).toBe(BigInt(sums['recognised_invoices']!));
    expect(refunds).toBe(BigInt(sums['return_credit_notes']!));
    expect(net).toBe(salesRevenue - refunds + inFlight + cancelledNet);
  });

  it('farmer money: per farmer, PURCHASE_FARMER invoices = accepted receipt value >= PAID payouts; each payout = its receipts', async () => {
    const { pool } = await import('../../db/pool.js');
    const { stageAFarmerRefs } = await import('./stageA.js');
    const farmers = await stageAFarmerRefs(pool);
    expect(farmers).toHaveLength(4);

    await inSnapshot(async (db) => {
      for (const farmer of farmers) {
        const res = await db.query<Record<string, string>>(
          `SELECT
             (SELECT count(*) FROM invoices WHERE invoice_type = 'PURCHASE_FARMER' AND farmer_id = $1)::text AS pf_count,
             coalesce((SELECT round(sum(total_amount) * 100) FROM invoices
                        WHERE invoice_type = 'PURCHASE_FARMER' AND farmer_id = $1), 0)::bigint::text AS pf,
             (SELECT count(*) FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
               WHERE po.farmer_id = $1 AND ${ACCEPTED_RECEIPT})::text AS receipts,
             coalesce((SELECT sum(${RECEIPT_VALUE_PAISE}) FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
                        WHERE po.farmer_id = $1 AND ${ACCEPTED_RECEIPT}), 0)::bigint::text AS accepted,
             (SELECT count(*) FROM payouts WHERE farmer_id = $1 AND status = 'PAID')::text AS paid_count,
             coalesce((SELECT round(sum(amount) * 100) FROM payouts WHERE farmer_id = $1 AND status = 'PAID'), 0)::bigint::text AS paid`,
          [farmer.farmerId],
        );
        const r = res.rows[0]!;
        record('4 farmer', `${farmer.key}: PF invoices (${r['pf_count']}) = accepted receipts (${r['receipts']}) value`, rupees(r['pf']!), rupees(r['accepted']!));
        const paidOk = BigInt(r['paid']!) <= BigInt(r['accepted']!);
        summary.push({
          check: '4 farmer',
          compared: `${farmer.key}: PAID payouts (${r['paid_count']}) <= accepted value`,
          left: rupees(r['paid']!),
          right: rupees(r['accepted']!),
          ok: paidOk,
        });
        expect(Number(r['receipts']), farmer.key).toBeGreaterThan(0);
        expect(r['pf'], `${farmer.key} PF invoices = accepted receipt value`).toBe(r['accepted']);
        expect(paidOk, `${farmer.key} paid ${r['paid']} <= accepted ${r['accepted']}`).toBe(true);
      }

      const payouts = await db.query<{ id: string; status: string; amount: string; receipt_value: string; items_amount: string; items: number }>(
        `SELECT p.id::text, p.status::text, round(p.amount * 100)::bigint::text AS amount,
                coalesce(sum(${RECEIPT_VALUE_PAISE}), 0)::bigint::text AS receipt_value,
                coalesce(round(sum(pi.amount) * 100), 0)::bigint::text AS items_amount,
                count(pi.id)::int AS items
           FROM payouts p
      LEFT JOIN payout_items pi ON pi.payout_id = p.id
      LEFT JOIN goods_receipts gr ON gr.id = pi.goods_receipt_id
      LEFT JOIN purchase_orders po ON po.id = gr.purchase_order_id
          WHERE p.farmer_id = ANY($1::uuid[])
       GROUP BY p.id`,
        [farmers.map((f) => f.farmerId)],
      );
      expect(payouts.rows.length).toBeGreaterThanOrEqual(13);
      const total = (key: 'amount' | 'receipt_value') => payouts.rows.reduce((s, p) => s + BigInt(p[key]), 0n);
      record('4 farmer', `all payouts (${payouts.rows.length}, any status): sum amount = sum of their receipts' value`, rupees(total('amount')), rupees(total('receipt_value')));
      const off = payouts.rows.filter((p) => p.items === 0 || p.amount !== p.receipt_value || p.amount !== p.items_amount);
      record('4 farmer', 'payouts whose amount != own payout_items receipt value', String(off.length), '0');
      for (const p of payouts.rows) {
        expect(p.items, `payout ${p.id} settles at least one receipt`).toBeGreaterThan(0);
        expect(p.amount, `payout ${p.id} (${p.status}) = its receipts' value`).toBe(p.receipt_value);
        expect(p.amount, `payout ${p.id} (${p.status}) = its payout_items`).toBe(p.items_amount);
      }
    });
  });

  it('BR-250: no payout is PAID without a bank reference, paid_by and paid_at', async () => {
    const res = await inSnapshot((db) =>
      db.query<{ paid: number; incomplete: number }>(
        `SELECT count(*)::int AS paid,
                count(*) FILTER (WHERE bank_reference IS NULL OR btrim(bank_reference) = '' OR paid_by IS NULL OR paid_at IS NULL)::int AS incomplete
           FROM payouts WHERE status = 'PAID'`,
      ),
    );
    const r = res.rows[0]!;
    record('5 payouts', `PAID payouts (${r.paid}) missing bank_reference/paid_by/paid_at`, String(r.incomplete), '0');
    expect(r.paid).toBeGreaterThanOrEqual(4);
    expect(r.incomplete).toBe(0);
  });

  it('audit: every PAID payout, credit note, cancelled order and refunded return has its audit_log row', async () => {
    const res = await inSnapshot((db) =>
      db.query<{ subject: string; total: number; unaudited: number }>(
        `SELECT 'PAID payouts (payout.mark_paid)' AS subject, count(*)::int AS total,
                count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM audit_log a
                                   WHERE a.entity_id = p.id AND a.action_code = 'payout.mark_paid'))::int AS unaudited
           FROM payouts p WHERE p.status = 'PAID'
         UNION ALL
         SELECT 'credit notes (invoice.credit_note.issue)', count(*)::int,
                count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM audit_log a
                                   WHERE a.entity_id = i.id AND a.action_code = 'invoice.credit_note.issue'))::int
           FROM invoices i WHERE i.invoice_type = 'CREDIT_NOTE'
         UNION ALL
         SELECT 'cancelled orders (order.cancel*)', count(*)::int,
                count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM audit_log a
                                   WHERE a.entity_id = o.id AND a.action_code LIKE 'order.cancel%'))::int
           FROM orders o WHERE o.status = 'CANCELLED'
         UNION ALL
         SELECT 'refunded returns (rma.refund.wallet_process)', count(*)::int,
                count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM audit_log a
                                   WHERE a.entity_id = r.id AND a.action_code = 'rma.refund.wallet_process'))::int
           FROM return_requests r WHERE r.status = 'REFUNDED'`,
      ),
    );
    for (const r of res.rows) {
      record('6 audit', `${r.subject}: ${r.total} rows, without audit`, String(r.unaudited), '0');
      expect(r.total, `${r.subject} exist in the seed`).toBeGreaterThan(0);
      expect(r.unaudited, r.subject).toBe(0);
    }
  });

  it('ledger: UPDATE and DELETE are rejected on wallet_transactions, stock_ledger, order_status_history and audit_log (attempted inside a rolled-back transaction)', async () => {
    const { pool } = await import('../../db/pool.js');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const table of ['wallet_transactions', 'stock_ledger', 'order_status_history', 'audit_log']) {
        const row = await client.query<{ id: string }>(`SELECT id::text FROM ${table} LIMIT 1`);
        expect(row.rows.length, `${table} has rows to attempt on`).toBe(1);
        const id = row.rows[0]!.id;
        for (const [verb, sql] of [
          ['UPDATE', `UPDATE ${table} SET id = id WHERE id = $1`],
          ['DELETE', `DELETE FROM ${table} WHERE id = $1`],
        ] as const) {
          await client.query('SAVEPOINT attempt');
          let message = 'no error: the statement was ACCEPTED';
          try {
            await client.query(sql, [id]);
          } catch (error) {
            message = error instanceof Error ? error.message : String(error);
          }
          await client.query('ROLLBACK TO SAVEPOINT attempt');
          const rejected = message.includes(`append-only table public.${table}`) && message.includes(`${verb} is not permitted`);
          summary.push({ check: '7 append-only', compared: `${verb} ${table}`, left: rejected ? 'rejected' : 'ACCEPTED', right: 'rejected', ok: rejected });
          expect(message, `${verb} on ${table}`).toContain(`append-only table public.${table}`);
          expect(message, `${verb} on ${table}`).toContain(`${verb} is not permitted`);
        }
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('BR-16: customer-facing catalog, order, tracking, invoice and credit-note responses (and PDFs) for all seeded data name no demo farmer, farm, survey number or coordinate', async () => {
    const { pool } = await import('../../db/pool.js');
    const { catalogService } = await import('../../modules/catalog/catalog.service.js');
    const { ordersService } = await import('../../modules/orders/orders.service.js');
    const { fulfilmentService } = await import('../../modules/orders/fulfilment.service.js');
    const { invoicesService } = await import('../../modules/invoices/invoices.service.js');
    const { loadActor, scopeFor } = await import('./context.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const { stageCCustomerRefs } = await import('./stageC.js');
    const { pdfText } = await import('../../test/pdfText.js');

    // Catalog: what any customer sees.
    const list = await catalogService.listProducts({ limit: 100, sort: 'NAME_ASC' });
    const products = (list as { items: Array<{ id: string }> }).items;
    expect(products.length).toBeGreaterThan(0);
    const responses: unknown[] = [list, await catalogService.searchCatalog({ q: 'a', limit: 100 })];
    for (const p of products) responses.push(await catalogService.getProductById(p.id));

    // Every seeded customer's orders, tracking and invoices (sale invoices AND credit notes), with PDFs.
    const pdfs: string[] = [];
    let orders = 0;
    let saleInvoices = 0;
    let creditNotes = 0;
    for (const ref of await stageCCustomerRefs(pool)) {
      const actor = await loadActor(pool, ref.userId);
      const scope = scopeFor(actor, 'order.view_own');
      const own = await ordersService.listOrders(actor, scope, { limit: 100 });
      responses.push(own);
      for (const o of own.items) {
        orders += 1;
        responses.push(await ordersService.getOrder(actor, scope, o.id));
        responses.push(await fulfilmentService.getOrderTracking(actor, scope, o.id));
      }
      const invoices = await invoicesService.listInvoices(actor, { limit: 100 });
      responses.push(invoices);
      for (const inv of invoices.items) {
        const detail = await invoicesService.getInvoice(actor, inv.id);
        responses.push(detail);
        if (detail.invoiceType === 'CREDIT_NOTE') creditNotes += 1;
        if (detail.invoiceType === 'SALE_RETAIL') saleInvoices += 1;
        const text = pdfText(await invoicesService.getPdf(actor, inv.id));
        // Positive control: the PDF text was decoded and is TOHFA's document.
        expect(text, `${detail.invoiceNumber} PDF decoded`).toContain(detail.invoiceNumber);
        expect(text).toContain('TOHFA');
        pdfs.push(text);
      }
    }
    expect(orders).toBeGreaterThanOrEqual(11);
    expect(saleInvoices).toBe(orders);
    expect(creditNotes).toBeGreaterThanOrEqual(3);
    const body = `${JSON.stringify(responses)}\n${pdfs.join('\n')}`.toLowerCase();

    const terms = new Set<string>();
    for (const spec of STAGE_A_FARMERS) {
      for (const t of [spec.fullName, ...spec.fullName.split(' ').filter((part) => part.length >= 4)]) terms.add(t.toLowerCase());
      for (const t of [spec.village, spec.taluk, spec.operationName, spec.mobile, spec.email, spec.addressLine1, spec.certification.certNumber]) {
        terms.add(t.toLowerCase());
      }
      for (const loc of spec.locations) {
        terms.add(loc.label.toLowerCase());
        terms.add(loc.surveyNumber.toLowerCase());
        terms.add(String(loc.centroid.lat));
        terms.add(String(loc.centroid.lng));
        for (const plot of loc.plots) terms.add(plot.name.toLowerCase());
      }
    }
    const ids = await pool.query<{ id: string }>(
      `SELECT id::text FROM farmers UNION ALL SELECT user_id::text FROM farmers
       UNION ALL SELECT tohfa_farmer_id FROM farmers UNION ALL SELECT id::text FROM farms
       UNION ALL SELECT name FROM farms UNION ALL SELECT survey_number FROM farms WHERE survey_number IS NOT NULL
       UNION ALL SELECT id::text FROM produce_listings UNION ALL SELECT id::text FROM purchase_orders
       UNION ALL SELECT id::text FROM goods_receipts
       UNION ALL SELECT id::text FROM inventory_batches UNION ALL SELECT batch_code FROM inventory_batches`,
    );
    for (const row of ids.rows) terms.add(row.id.toLowerCase());
    for (const key of ['farmerid', 'farmid', 'farm_id', 'farmer_id', 'batchid', 'batch_id', 'village', 'survey', 'fmb', 'boundary', 'centroid']) {
      terms.add(key);
    }
    // The same allowance as the stage C test: a town that names a TOHFA warehouse ("Kotagiri
    // Warehouse") is TOHFA branding a customer legitimately sees, not farm identity. Every farmer
    // name, farm label, survey number, coordinate and internal id is still a leak term.
    const warehouses = await pool.query<{ name: string }>(`SELECT lower(name) AS name FROM warehouses`);
    const allowed = [...terms].filter((term) => warehouses.rows.some((w) => w.name.includes(term)));
    const checked = [...terms].filter((term) => !allowed.includes(term));
    const leaks = checked.filter((term) => body.includes(term));
    record('8 BR-16', `${responses.length} responses + ${pdfs.length} PDFs: leak terms found (of ${checked.length})`, String(leaks.length), '0');
    for (const term of checked) expect(body.includes(term), `customer-facing output contains "${term}"`).toBe(false);
  });
});
