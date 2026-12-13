/**
 * Demo seed, stage D (BR-251 invoices on the seeded online orders, BR-16 farm anonymity). Runs
 * only against a throwaway `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

describeIfScratch('demo seed stage D: invoices (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 600_000);

  it('BR-251: every placed seeded order (delivered, picked up, in progress or cancelled) has exactly one SALE_RETAIL invoice whose total equals the order total', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    const { STAGE_C_ORDERS } = await import('./stageC.data.js');
    const rows = await seededOrderInvoices(pool);
    expect(rows).toHaveLength(STAGE_C_ORDERS.length);
    for (const row of rows) {
      expect(row.invoiceCount, `order ${row.orderId}`).toBe(1);
      expect(row.invoiceTotal, `order ${row.orderId}`).toBe(row.orderTotal);
    }
    // The same over the database: no ONLINE order of a demo customer without its one invoice.
    const loose = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders o
        WHERE o.channel = 'ONLINE' AND o.id = ANY($1::uuid[])
          AND (SELECT count(*) FROM invoices i WHERE i.order_id = o.id AND i.invoice_type = 'SALE_RETAIL'
                 AND i.total_amount = o.total_amount) <> 1`,
      [rows.map((r) => r.orderId)],
    );
    expect(loose.rows[0]!.n).toBe(0);
  });

  it('BR-251: the invoices were issued by the real checkout (R series, the order debit as payment reference, lines summing to the total)', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    for (const row of await seededOrderInvoices(pool)) {
      const inv = await pool.query<{ invoice_number: string; idempotency_key: string; paid_by: string | null; lines_paise: string; total_paise: string; tax_paise: string }>(
        `SELECT i.invoice_number, i.idempotency_key,
                (SELECT wt.type::text FROM wallet_transactions wt WHERE wt.id = i.payment_wallet_txn_id) AS paid_by,
                (SELECT sum(l.total * 100)::bigint::text FROM invoice_lines l WHERE l.invoice_id = i.id) AS lines_paise,
                (i.total_amount * 100)::bigint::text AS total_paise,
                ((i.cgst + i.sgst + i.igst) * 100)::bigint::text AS tax_paise
           FROM invoices i WHERE i.id = $1`,
        [row.invoiceId],
      );
      const r = inv.rows[0]!;
      expect(r.invoice_number).toMatch(/^TOH\/\d{4}-\d{2}\/R\/\d{6,}$/);
      expect(r.idempotency_key).toBe(`order-invoice:${row.orderId}`);
      expect(r.paid_by).toBe('ORDER_DEBIT');
      expect(Number(r.lines_paise) + Number(r.tax_paise)).toBe(Number(r.total_paise));
    }
  });

  it('BR-16: the customer invoice (detail, lines and PDF, read as the customer) contains no farm-identifying text', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const { invoicesService } = await import('../../modules/invoices/invoices.service.js');
    const { loadActor } = await import('./context.js');
    const { pdfText } = await import('../../test/pdfText.js');

    // Everything that identifies a demo farm or farmer. Villages and taluks are handled below: a
    // customer may legitimately LIVE in Coonoor or Kotagiri (their own bill-to address).
    const farmers = await pool.query<{ id: string; user_id: string; tohfa_farmer_id: string }>(
      `SELECT f.id, f.user_id, f.tohfa_farmer_id FROM farmers f JOIN users u ON u.id = f.user_id
        WHERE u.mobile = ANY($1::text[])`,
      [STAGE_A_FARMERS.map((f) => f.mobile)],
    );
    expect(farmers.rows).toHaveLength(STAGE_A_FARMERS.length);
    const farms = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM farms WHERE farmer_id = ANY($1::uuid[])`,
      [farmers.rows.map((f) => f.id)],
    );
    const always: string[] = [
      ...farmers.rows.flatMap((f) => [f.id, f.user_id, f.tohfa_farmer_id]),
      ...farms.rows.flatMap((f) => [f.id, f.name]),
      ...STAGE_A_FARMERS.flatMap((f) => [
        f.fullName,
        ...f.fullName.split(' '),
        f.operationName,
        f.addressLine1,
        f.mobile,
        f.email,
        f.certification.certNumber,
        ...f.locations.flatMap((l) => [
          l.label,
          l.surveyNumber,
          String(l.centroid.lat),
          String(l.centroid.lng),
          ...l.plots.map((p) => p.name),
        ]),
      ]),
    ];
    const places = [...new Set(STAGE_A_FARMERS.flatMap((f) => [f.village, f.taluk]))];
    expect(always).toContain('Mahalingam Bellie');
    expect(places).toEqual(expect.arrayContaining(['Kotagiri', 'Coonoor', 'Gudalur', 'Kil Kotagiri']));

    const catalog = await pool.query<{ name: string }>(`SELECT name FROM crop_master WHERE deleted_at IS NULL`);
    const productNames = catalog.rows.map((r) => r.name);

    for (const row of await seededOrderInvoices(pool)) {
      const owner = await pool.query<{ user_id: string }>(
        `SELECT c.user_id FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`,
        [row.orderId],
      );
      const customer = await loadActor(pool, owner.rows[0]!.user_id);
      const detail = await invoicesService.getInvoice(customer, row.invoiceId!);
      const pdf = pdfText(await invoicesService.getPdf(customer, row.invoiceId!));
      // Positive controls: the PDF was decoded, and every goods line names a catalog product.
      expect(pdf).toContain(detail.invoiceNumber);
      expect(pdf).toContain('TOHFA');
      for (const line of detail.lines.filter((l) => l.unit !== null)) {
        expect(productNames.some((name) => line.description.startsWith(`${name} - `)), line.description).toBe(true);
      }

      const { billTo, buyerName, ...rest } = detail;
      const json = JSON.stringify(rest);
      const own = `${billTo ?? ''} ${buyerName ?? ''}`;
      for (const needle of always) {
        expect(json, `${detail.invoiceNumber} detail leaks ${needle}`).not.toContain(needle);
        expect(own, `${detail.invoiceNumber} bill-to leaks ${needle}`).not.toContain(needle);
        expect(pdf, `${detail.invoiceNumber} PDF leaks ${needle}`).not.toContain(needle);
      }
      for (const place of places) {
        // A farm's village/taluk may appear only as part of the customer's OWN address.
        expect(json, `${detail.invoiceNumber} detail names ${place}`).not.toContain(place);
        if (pdf.includes(place)) expect(own, `${detail.invoiceNumber} PDF names ${place} outside the bill-to`).toContain(place);
      }
      expect(json).not.toMatch(/farm|village|taluk|gps|fmb|latitude|longitude|survey|batch/i);
    }
  });

  it('BR-251: the seller is the demo placeholder from system_config (never a farm), and a re-run leaves the invoices untouched', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const { DEMO_INVOICE_SELLER } = await import('./stageD.js');
    const config = await pool.query<{ key: string; value: unknown }>(`SELECT key, value FROM system_config WHERE key LIKE 'invoice_seller_%'`);
    for (const row of config.rows) {
      expect(typeof row.value === 'string' && row.value.trim() !== '', row.key).toBe(true);
      // Whatever is there was either supplied or is a DEMO placeholder; the seed never invents a real-looking one.
      if (row.value === DEMO_INVOICE_SELLER[row.key as keyof typeof DEMO_INVOICE_SELLER]) expect(String(row.value)).toMatch(/DEMO/);
    }
    const count = async () => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM invoices`)).rows[0]!.n;
    const before = await count();
    await runDemoSeed(pool, { log: () => undefined });
    expect(await count()).toBe(before);
  }, 600_000);

  it('BR-252: every cancelled or refunded seeded order has a credit note whose total equals the wallet refund', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    // Each wallet refund of a seeded order: the cancel's credit (ref ORDER_CANCEL -> the order) or a
    // return's credit (ref return_request -> the return), with the credit note that names it.
    const refunds = await pool.query<{
      order_id: string;
      kind: string;
      txn_id: string;
      amount: string;
      notes: number;
      note_total: string | null;
      note_reason: string | null;
      note_original: string | null;
    }>(
      `WITH refunds AS (
         SELECT o.id AS order_id, 'cancel' AS kind, wt.id AS txn_id, wt.amount
           FROM orders o JOIN wallet_transactions wt ON wt.ref_type = 'ORDER_CANCEL' AND wt.ref_id = o.id
          WHERE o.id = ANY($1::uuid[])
         UNION ALL
         SELECT rr.order_id, 'return', wt.id, wt.amount
           FROM return_requests rr JOIN wallet_transactions wt ON wt.ref_type = 'return_request' AND wt.ref_id = rr.id
          WHERE rr.order_id = ANY($1::uuid[]) AND rr.status = 'REFUNDED')
       SELECT r.order_id, r.kind, r.txn_id, r.amount::text,
              (SELECT count(*)::int FROM invoices cn WHERE cn.payment_wallet_txn_id = r.txn_id AND cn.invoice_type = 'CREDIT_NOTE') AS notes,
              (SELECT cn.total_amount::text FROM invoices cn WHERE cn.payment_wallet_txn_id = r.txn_id AND cn.invoice_type = 'CREDIT_NOTE') AS note_total,
              (SELECT cn.credit_reason FROM invoices cn WHERE cn.payment_wallet_txn_id = r.txn_id AND cn.invoice_type = 'CREDIT_NOTE') AS note_reason,
              (SELECT cn.original_invoice_id::text FROM invoices cn WHERE cn.payment_wallet_txn_id = r.txn_id AND cn.invoice_type = 'CREDIT_NOTE') AS note_original
         FROM refunds r`,
      [(await seededOrderInvoices(pool)).map((r) => r.orderId)],
    );
    // The seed has one customer cancellation and two wallet-refunded returns (one GOOD, one DAMAGED).
    expect(refunds.rows.filter((r) => r.kind === 'cancel').length).toBeGreaterThanOrEqual(1);
    expect(refunds.rows.filter((r) => r.kind === 'return').length).toBeGreaterThanOrEqual(2);

    const invoiceOf = new Map((await seededOrderInvoices(pool)).map((r) => [r.orderId, r]));
    for (const r of refunds.rows) {
      const label = `${r.kind} refund ${r.txn_id} on order ${r.order_id}`;
      expect(r.notes, label).toBe(1);
      expect(r.note_total, label).toBe(r.amount);
      expect(r.note_reason, label).toBe(r.kind === 'cancel' ? 'ORDER_CANCELLED' : 'RETURN_REFUND');
      expect(r.note_original, label).toBe(invoiceOf.get(r.order_id)!.invoiceId);
    }

    // No credit note on a seeded order that got no money back, and the credits never exceed the invoice.
    const notes = await pool.query<{ order_id: string; credited: string; invoice_total: string; status: string }>(
      `SELECT i.order_id, i.total_amount::text AS invoice_total, i.status::text AS status,
              COALESCE((SELECT sum(cn.total_amount) FROM invoices cn WHERE cn.original_invoice_id = i.id), 0)::numeric(12,2)::text AS credited
         FROM invoices i WHERE i.invoice_type = 'SALE_RETAIL' AND i.order_id = ANY($1::uuid[])`,
      [[...invoiceOf.keys()]],
    );
    const refundedOrders = new Set(refunds.rows.map((r) => r.order_id));
    for (const n of notes.rows) {
      if (!refundedOrders.has(n.order_id)) expect(n.credited, `order ${n.order_id}`).toBe('0.00');
      expect(Number(n.credited)).toBeLessThanOrEqual(Number(n.invoice_total));
      // CREDIT_NOTED exactly when the credits reach the total (the cancellation's full credit).
      expect(n.status, `order ${n.order_id}`).toBe(n.credited === n.invoice_total ? 'CREDIT_NOTED' : 'ISSUED');
    }
  });

  it('BR-16: credit notes contain no farm-identifying text', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');
    const { invoicesService } = await import('../../modules/invoices/invoices.service.js');
    const { loadActor } = await import('./context.js');
    const { pdfText } = await import('../../test/pdfText.js');

    const farmers = await pool.query<{ id: string; user_id: string; tohfa_farmer_id: string }>(
      `SELECT f.id, f.user_id, f.tohfa_farmer_id FROM farmers f JOIN users u ON u.id = f.user_id
        WHERE u.mobile = ANY($1::text[])`,
      [STAGE_A_FARMERS.map((f) => f.mobile)],
    );
    expect(farmers.rows).toHaveLength(STAGE_A_FARMERS.length);
    const farms = await pool.query<{ id: string; name: string }>(`SELECT id, name FROM farms WHERE farmer_id = ANY($1::uuid[])`, [
      farmers.rows.map((f) => f.id),
    ]);
    const batches = await pool.query<{ id: string; batch_code: string }>(
      `SELECT id::text, batch_code FROM inventory_batches WHERE source_farmer_id = ANY($1::uuid[])`,
      [farmers.rows.map((f) => f.id)],
    );
    const always: string[] = [
      ...farmers.rows.flatMap((f) => [f.id, f.user_id, f.tohfa_farmer_id]),
      ...farms.rows.flatMap((f) => [f.id, f.name]),
      ...batches.rows.flatMap((b) => [b.id, b.batch_code]),
      ...STAGE_A_FARMERS.flatMap((f) => [
        f.fullName,
        ...f.fullName.split(' '),
        f.operationName,
        f.addressLine1,
        f.mobile,
        f.email,
        f.certification.certNumber,
        ...f.locations.flatMap((l) => [l.label, l.surveyNumber, String(l.centroid.lat), String(l.centroid.lng), ...l.plots.map((p) => p.name)]),
      ]),
    ];
    const places = [...new Set(STAGE_A_FARMERS.flatMap((f) => [f.village, f.taluk]))];

    const orderIds = (await seededOrderInvoices(pool)).map((r) => r.orderId);
    const creditNotes = await pool.query<{ id: string; user_id: string }>(
      `SELECT cn.id, c.user_id FROM invoices cn JOIN customers c ON c.id = cn.customer_id
        WHERE cn.invoice_type = 'CREDIT_NOTE' AND cn.order_id = ANY($1::uuid[])`,
      [orderIds],
    );
    expect(creditNotes.rows.length).toBeGreaterThanOrEqual(3); // one cancellation + two refunded returns

    for (const cn of creditNotes.rows) {
      // Read as the customer, through the same paths the app uses (detail and PDF download).
      const customer = await loadActor(pool, cn.user_id);
      const detail = await invoicesService.getInvoice(customer, cn.id);
      const pdf = pdfText(await invoicesService.getPdf(customer, cn.id));
      expect(detail.invoiceType).toBe('CREDIT_NOTE');
      expect(pdf).toContain(detail.invoiceNumber); // positive control: the PDF was decoded

      const { billTo, buyerName, ...rest } = detail;
      const json = JSON.stringify(rest);
      const own = `${billTo ?? ''} ${buyerName ?? ''}`;
      for (const needle of always) {
        expect(json, `${detail.invoiceNumber} detail leaks ${needle}`).not.toContain(needle);
        expect(own, `${detail.invoiceNumber} bill-to leaks ${needle}`).not.toContain(needle);
        expect(pdf, `${detail.invoiceNumber} PDF leaks ${needle}`).not.toContain(needle);
      }
      for (const place of places) {
        // A farm's village/taluk may appear only as part of the customer's OWN address.
        expect(json, `${detail.invoiceNumber} detail names ${place}`).not.toContain(place);
        if (pdf.includes(place)) expect(own, `${detail.invoiceNumber} PDF names ${place} outside the bill-to`).toContain(place);
      }
      expect(json).not.toMatch(/farm|village|taluk|gps|fmb|latitude|longitude|survey|batch/i);
    }
  });
});
