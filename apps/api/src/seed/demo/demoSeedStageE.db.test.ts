/**
 * Demo seed, stage E (farmer purchase invoices, payouts BR-144 / BR-31 / BR-70 / BR-250, expenses
 * BR-62, cash close BR-74, and the finance reads over them). Runs only against a throwaway
 * `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

/** Tables any stage writes to; a second run of the whole seed must leave every count unchanged. */
const COUNTED_TABLES = [
  'users',
  'user_roles',
  'farmers',
  'purchase_orders',
  'goods_receipts',
  'inventory_batches',
  'stock_ledger',
  'wallet_transactions',
  'orders',
  'return_requests',
  'invoices',
  'invoice_lines',
  'payouts',
  'payout_items',
  'payout_approvals',
  'expenses',
  'cash_closes',
  'audit_log',
  'idempotency_keys',
];

describeIfScratch('demo seed stage E: farmer payments and warehouse finance (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 600_000);

  it('finance: each of the 4 farmers has at least one PURCHASE_FARMER invoice and at least one PAID payout with a bank reference', async () => {
    const { pool } = await import('../../db/pool.js');
    const { stageAFarmerRefs } = await import('./stageA.js');
    const farmers = await stageAFarmerRefs(pool);
    expect(farmers).toHaveLength(4);
    for (const farmer of farmers) {
      const res = await pool.query<{ pf: number; paid: number; numbers: string[] }>(
        `SELECT (SELECT count(*)::int FROM invoices i
                  WHERE i.farmer_id = $1 AND i.invoice_type = 'PURCHASE_FARMER') AS pf,
                (SELECT count(*)::int FROM payouts p
                  WHERE p.farmer_id = $1 AND p.status = 'PAID'
                    AND p.bank_reference IS NOT NULL AND p.paid_by IS NOT NULL AND p.paid_at IS NOT NULL) AS paid,
                (SELECT coalesce(array_agg(i.invoice_number), '{}') FROM invoices i
                  WHERE i.farmer_id = $1 AND i.invoice_type = 'PURCHASE_FARMER') AS numbers`,
        [farmer.farmerId],
      );
      const row = res.rows[0]!;
      expect(row.pf, farmer.key).toBeGreaterThanOrEqual(1);
      expect(row.paid, farmer.key).toBeGreaterThanOrEqual(1);
      for (const n of row.numbers) expect(n).toMatch(/^TOH\/\d{4}-\d{2}\/PF\/\d{6,}$/);
    }
    // One purchase invoice per accepted receipt of a demo farmer, at the receipt's accepted value.
    const receipts = await pool.query<{ gr_id: string; value_paise: string; invoice_paise: string | null; n: number }>(
      `SELECT gr.id AS gr_id,
              round(po.price_per_kg * gr.accepted_qty_kg * 100)::bigint::text AS value_paise,
              (SELECT round(sum(i.total_amount) * 100)::bigint::text FROM invoices i
                WHERE i.invoice_type = 'PURCHASE_FARMER' AND i.idempotency_key LIKE '%' || gr.id::text) AS invoice_paise,
              (SELECT count(*)::int FROM invoices i
                WHERE i.invoice_type = 'PURCHASE_FARMER' AND i.idempotency_key LIKE '%' || gr.id::text) AS n
         FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
        WHERE po.farmer_id = ANY($1::uuid[]) AND gr.accepted_qty_kg > 0
          AND gr.status IN ('ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE')`,
      [farmers.map((f) => f.farmerId)],
    );
    expect(receipts.rows.length).toBeGreaterThan(0);
    for (const r of receipts.rows) {
      expect(r.n, r.gr_id).toBe(1);
      expect(r.invoice_paise, r.gr_id).toBe(r.value_paise);
    }
  });

  it('BR-144: every payout amount equals procurement price x accepted quantity of its goods receipts (payout_items) to the paisa', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededPayouts } = await import('./stageE.js');
    const { STAGE_E_PAYOUTS } = await import('./stageE.data.js');
    const payouts = await seededPayouts(pool);
    expect(payouts).toHaveLength(STAGE_E_PAYOUTS.length);
    for (const p of payouts) {
      expect(p.payoutId, p.key).not.toBeNull();
      const res = await pool.query<{ amount_paise: string; items_paise: string; value_paise: string; items: number; foreign: number }>(
        `SELECT round(p.amount * 100)::bigint::text AS amount_paise,
                round(sum(pi.amount) * 100)::bigint::text AS items_paise,
                round(sum(po.price_per_kg * gr.accepted_qty_kg) * 100)::bigint::text AS value_paise,
                count(*)::int AS items,
                count(*) FILTER (WHERE po.farmer_id <> p.farmer_id)::int AS foreign
           FROM payouts p
           JOIN payout_items pi ON pi.payout_id = p.id
           JOIN goods_receipts gr ON gr.id = pi.goods_receipt_id
           JOIN purchase_orders po ON po.id = gr.purchase_order_id
          WHERE p.id = $1
          GROUP BY p.id, p.amount`,
        [p.payoutId],
      );
      const row = res.rows[0]!;
      expect(row.items, p.key).toBe(STAGE_E_PAYOUTS.find((s) => s.key === p.key)!.receipts.length);
      expect(row.foreign, p.key).toBe(0);
      expect(row.items_paise, p.key).toBe(row.amount_paise);
      expect(row.value_paise, p.key).toBe(row.amount_paise);
    }
  });

  it('payouts: the sum of PAID payouts never exceeds the sum of accepted goods-receipt value', async () => {
    const { pool } = await import('../../db/pool.js');
    const { stageAFarmerRefs } = await import('./stageA.js');
    const farmers = await stageAFarmerRefs(pool);
    for (const farmer of farmers) {
      const res = await pool.query<{ paid_paise: string; accepted_paise: string; settled_paise: string }>(
        `SELECT (SELECT coalesce(round(sum(p.amount) * 100), 0)::bigint::text FROM payouts p
                  WHERE p.farmer_id = $1 AND p.status = 'PAID') AS paid_paise,
                (SELECT coalesce(round(sum(po.price_per_kg * gr.accepted_qty_kg) * 100), 0)::bigint::text
                   FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
                  WHERE po.farmer_id = $1 AND gr.accepted_qty_kg > 0
                    AND gr.status IN ('ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE')) AS accepted_paise,
                (SELECT coalesce(round(sum(pi.amount) * 100), 0)::bigint::text FROM payout_items pi
                   JOIN payouts p ON p.id = pi.payout_id
                  WHERE p.farmer_id = $1 AND p.status NOT IN ('FAILED', 'REVERSED', 'REJECTED')) AS settled_paise`,
        [farmer.farmerId],
      );
      const row = res.rows[0]!;
      expect(Number(row.paid_paise), farmer.key).toBeGreaterThan(0);
      expect(Number(row.paid_paise), farmer.key).toBeLessThanOrEqual(Number(row.accepted_paise));
      // Every live (non-rejected) payout together, too: nothing is settled twice.
      expect(Number(row.settled_paise), farmer.key).toBeLessThanOrEqual(Number(row.accepted_paise));
    }
    // And per receipt: no goods receipt is over-settled.
    const over = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
        WHERE (SELECT coalesce(sum(pi.amount), 0) FROM payout_items pi JOIN payouts p ON p.id = pi.payout_id
                WHERE pi.goods_receipt_id = gr.id AND p.status NOT IN ('FAILED', 'REVERSED', 'REJECTED'))
              > po.price_per_kg * gr.accepted_qty_kg`,
    );
    expect(over.rows[0]!.n).toBe(0);
  });

  it('BR-250: replaying a seeded mark-paid with the same Idempotency-Key changes nothing', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededPayouts, markPaidIdempotencyKey, stageEActors } = await import('./stageE.js');
    const { STAGE_E_PAYOUTS } = await import('./stageE.data.js');
    const { payoutsService } = await import('../../modules/payouts/payouts.service.js');
    const { scopeFor } = await import('./context.js');
    const actors = await stageEActors(pool);
    const scope = scopeFor(actors.tohfaAdmin, 'payout.mark_paid');
    const paid = (await seededPayouts(pool)).filter((p) => p.status === 'PAID');
    expect(paid.length).toBeGreaterThanOrEqual(4);

    const snapshot = async () =>
      (
        await pool.query<{ rows: string }>(
          `SELECT (SELECT json_agg(p ORDER BY p.id)::text FROM payouts p) || '|' ||
                  (SELECT count(*) FROM audit_log)::text || '|' ||
                  (SELECT count(*) FROM idempotency_keys)::text || '|' ||
                  (SELECT count(*) FROM wallet_transactions)::text AS rows`,
        )
      ).rows[0]!.rows;
    const before = await snapshot();
    for (const p of paid) {
      const spec = STAGE_E_PAYOUTS.find((s) => s.key === p.key)!;
      const replay = await payoutsService.markPayoutPaid(
        actors.tohfaAdmin,
        scope,
        p.payoutId!,
        { bankReference: spec.bankReference! },
        markPaidIdempotencyKey(spec),
      );
      expect(replay.status).toBe('PAID');
      expect(replay.bankReference).toBe(spec.bankReference);
      expect(replay.paidBy).toBe(actors.tohfaAdmin.userId);
    }
    expect(await snapshot()).toBe(before);
    // BR-250 item 6: marking paid moved no wallet money.
    const walletRows = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM payouts WHERE status = 'PAID' AND wallet_txn_id IS NOT NULL`,
    );
    expect(walletRows.rows[0]!.n).toBe(0);
  });

  it('BR-31/70: payouts above the dual-approval threshold were approved by a Super Admin', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededPayouts } = await import('./stageE.js');
    const threshold = await pool.query<{ paise: string }>(
      `SELECT round((value #>> '{}')::numeric * 100)::bigint::text AS paise
         FROM system_config WHERE key = 'payout_dual_approval_threshold'`,
    );
    const thresholdPaise = Number(threshold.rows[0]!.paise);
    expect(thresholdPaise).toBeGreaterThan(0);

    let above = 0;
    let released = 0;
    for (const p of await seededPayouts(pool)) {
      const res = await pool.query<{
        amount_paise: string;
        dual: boolean;
        status: string;
        initiated_by: string;
        approvals: Array<{ approver_id: string; role: string; holds_super_admin: boolean }> | null;
        own_account: boolean;
      }>(
        `SELECT round(p.amount * 100)::bigint::text AS amount_paise, p.requires_dual_approval AS dual,
                p.status::text AS status, p.initiated_by,
                (SELECT json_agg(json_build_object(
                          'approver_id', pa.approver_id, 'role', pa.approver_role_code,
                          'holds_super_admin', EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                                                        WHERE ur.user_id = pa.approver_id AND r.code = 'SUPER_ADMIN')))
                   FROM payout_approvals pa WHERE pa.payout_id = p.id) AS approvals,
                EXISTS (SELECT 1 FROM farmer_bank_accounts b
                         WHERE b.id = p.bank_account_id AND b.farmer_id = p.farmer_id AND b.deleted_at IS NULL) AS own_account
           FROM payouts p WHERE p.id = $1`,
        [p.payoutId],
      );
      const row = res.rows[0]!;
      // BR-70: every seeded payout names an active account of the farmer being paid.
      expect(row.own_account, p.key).toBe(true);
      // BR-31c: the flag is the strict `>` comparison against the configured threshold.
      expect(row.dual, p.key).toBe(Number(row.amount_paise) > thresholdPaise);
      if (!row.dual) {
        expect(row.approvals ?? [], p.key).toHaveLength(0);
        continue;
      }
      above += 1;
      if (row.status === 'APPROVED' || row.status === 'PAID') {
        released += 1;
        expect(row.approvals, p.key).toHaveLength(1);
        const approval = row.approvals![0]!;
        expect(approval.role, p.key).toBe('SUPER_ADMIN');
        expect(approval.holds_super_admin, p.key).toBe(true);
        expect(approval.approver_id, p.key).not.toBe(row.initiated_by); // BR-31b
      } else {
        expect(['PENDING_APPROVAL', 'REJECTED'], p.key).toContain(row.status);
        expect(row.approvals ?? [], p.key).toHaveLength(0);
      }
    }
    expect(above).toBeGreaterThan(0);
    expect(released).toBeGreaterThan(0);
  });

  it('payouts: the admin screens show every state a service can produce (PENDING_APPROVAL, APPROVED, PAID, REJECTED)', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededPayouts } = await import('./stageE.js');
    const statuses = new Set((await seededPayouts(pool)).map((p) => p.status));
    for (const status of ['PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED']) expect(statuses).toContain(status);
  });

  it('audit: every seeded payout action has an audit_log row', async () => {
    const { pool } = await import('../../db/pool.js');
    const { seededPayouts } = await import('./stageE.js');
    for (const p of await seededPayouts(pool)) {
      const res = await pool.query<{ action_code: string; n: number }>(
        `SELECT action_code, count(*)::int AS n FROM audit_log WHERE entity_id = $1 GROUP BY action_code`,
        [p.payoutId],
      );
      const codes = new Map(res.rows.map((r) => [r.action_code, r.n]));
      const approvals = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM payout_approvals WHERE payout_id = $1`,
        [p.payoutId],
      );
      expect(codes.get('payout.farmer.initiate'), p.key).toBe(1);
      expect(codes.get('payout.approve_above_10k') ?? 0, p.key).toBe(approvals.rows[0]!.n);
      expect(codes.get('payout.reject') ?? 0, p.key).toBe(p.status === 'REJECTED' ? 1 : 0);
      expect(codes.get('payout.mark_paid') ?? 0, p.key).toBe(p.status === 'PAID' ? 1 : 0);
    }
    // The purchase invoices and expenses each carry their own audit row too. WHY the expense half
    // only counts expenses recorded since the recording user last came into being: the vitest
    // harness (purgeNonSeedUsers) deletes the demo staff and THEIR audit rows before every run but
    // leaves their expenses, which the re-seed then finds by Idempotency-Key and rightly does not
    // record again. On a database the harness never touched, that is every expense.
    const { stageAFarmerRefs } = await import('./stageA.js');
    const farmerIds = (await stageAFarmerRefs(pool)).map((f) => f.farmerId);
    const loose = await pool.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM invoices i
                WHERE i.invoice_type = 'PURCHASE_FARMER' AND i.idempotency_key LIKE 'demo:E:%' AND i.farmer_id = ANY($1::uuid[])
                  AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_id = i.id AND a.action_code = 'invoice.create'))
            + (SELECT count(*) FROM expenses e JOIN users u ON u.id = e.recorded_by
                WHERE e.idempotency_key LIKE 'demo:E:%' AND e.created_at >= u.created_at
                  AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_id = e.id AND a.action_code = 'finance.expense.log'))
            AS n`,
      [farmerIds],
    );
    expect(Number(loose.rows[0]!.n)).toBe(0);
  });

  it('finance: the finance summary service reports non-zero revenue, expenses and payouts that tie to the seeded rows', async () => {
    const { pool } = await import('../../db/pool.js');
    const { financeService } = await import('../../modules/finance/finance.service.js');
    const { payoutsService } = await import('../../modules/payouts/payouts.service.js');
    const { seededPayouts, stageEActors } = await import('./stageE.js');
    const { seededOrderInvoices } = await import('./stageD.js');
    const { STAGE_E_EXPENSES } = await import('./stageE.data.js');
    const { scopeFor, todayKolkata, addDays } = await import('./context.js');
    const { toPaise } = await import('@tohfa/shared-types');
    const actors = await stageEActors(pool);
    const summary = await financeService.summary(scopeFor(actors.superAdmin, 'finance.dashboard.view'), {});

    // Revenue: the completed, paid seeded orders, whose checkout invoices carry the same totals.
    const completed = await pool.query<{ id: string; total: string }>(
      `SELECT o.id, o.total_amount::text AS total FROM orders o
        WHERE o.payment_status = 'PAID' AND o.status IN ('DELIVERED', 'PICKED_UP') AND o.completed_at IS NOT NULL`,
    );
    expect(completed.rows.length).toBeGreaterThan(0);
    const revenuePaise = completed.rows.reduce((s, r) => s + toPaise(r.total as never), 0);
    expect(toPaise(summary.salesRevenue as never)).toBe(revenuePaise);
    expect(revenuePaise).toBeGreaterThan(0);
    const invoices = new Map((await seededOrderInvoices(pool)).map((i) => [i.orderId, i]));
    const invoicedPaise = completed.rows.reduce((s, r) => s + toPaise(invoices.get(r.id)!.invoiceTotal as never), 0);
    expect(invoicedPaise).toBe(revenuePaise);

    // Expenses: every seeded expense is in the total (the database holds nothing else here).
    const seededExpensePaise = STAGE_E_EXPENSES.reduce((s, e) => s + toPaise(e.amount as never), 0);
    const allExpenses = await pool.query<{ paise: string }>(
      `SELECT coalesce(round(sum(amount) * 100), 0)::bigint::text AS paise FROM expenses WHERE deleted_at IS NULL`,
    );
    expect(toPaise(summary.expenses as never)).toBe(Number(allExpenses.rows[0]!.paise));
    expect(toPaise(summary.expenses as never)).toBeGreaterThanOrEqual(seededExpensePaise);
    expect(seededExpensePaise).toBeGreaterThan(0);

    // Payouts: the pending figure is the seeded PENDING_APPROVAL payouts, and the outstanding dues
    // are every accepted receipt's value minus what the live payouts settle.
    const payouts = await seededPayouts(pool);
    const pendingSeeded = payouts.filter((p) => p.status === 'PENDING_APPROVAL' || p.status === 'REQUESTED');
    const pendingAll = await pool.query<{ n: number; paise: string }>(
      `SELECT count(*)::int AS n, coalesce(round(sum(amount) * 100), 0)::bigint::text AS paise
         FROM payouts WHERE status IN ('REQUESTED', 'PENDING_APPROVAL')`,
    );
    expect(summary.pendingPayouts.count).toBe(pendingAll.rows[0]!.n);
    expect(summary.pendingPayouts.count).toBeGreaterThanOrEqual(pendingSeeded.length);
    expect(pendingSeeded.length).toBeGreaterThan(0);
    expect(toPaise(summary.pendingPayouts.total as never)).toBe(Number(pendingAll.rows[0]!.paise));
    const dues = await pool.query<{ paise: string }>(
      `SELECT coalesce(round(sum(greatest(po.price_per_kg * gr.accepted_qty_kg - coalesce((
                SELECT sum(pi.amount) FROM payout_items pi JOIN payouts p ON p.id = pi.payout_id
                 WHERE pi.goods_receipt_id = gr.id AND p.status NOT IN ('FAILED', 'REVERSED', 'REJECTED')), 0), 0)) * 100), 0)::bigint::text AS paise
         FROM goods_receipts gr JOIN purchase_orders po ON po.id = gr.purchase_order_id
        WHERE gr.status IN ('ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE') AND gr.accepted_qty_kg > 0`,
    );
    expect(toPaise(summary.outstandingDues as never)).toBe(Number(dues.rows[0]!.paise));
    expect(toPaise(summary.outstandingDues as never)).toBeGreaterThan(0);
    expect(toPaise(summary.farmerPurchaseValue as never)).toBeGreaterThan(0);
    expect(toPaise(summary.netSummary as never)).toBe(
      toPaise(summary.salesRevenue as never) - toPaise(summary.expenses as never),
    );

    // The payouts list summary (the payouts screen) counts the PAID ones.
    const list = await payoutsService.listPayouts(actors.tohfaAdmin, scopeFor(actors.tohfaAdmin, 'payout.view'), { limit: 100 });
    expect(list.summary.paid).toBe(payouts.filter((p) => p.status === 'PAID').length);

    // The expense report over the seeded fortnight ties to the seeded expenses in that window.
    const today = todayKolkata();
    const from = addDays(today, -30);
    const report = await financeService.expenseReport(scopeFor(actors.superAdmin, 'finance.expense.log'), { from, to: today });
    const windowed = await pool.query<{ paise: string }>(
      `SELECT coalesce(round(sum(amount) * 100), 0)::bigint::text AS paise FROM expenses
        WHERE deleted_at IS NULL AND expense_date BETWEEN $1::date AND $2::date`,
      [from, today],
    );
    expect(toPaise(report.summary.total as never)).toBe(Number(windowed.rows[0]!.paise));
    expect(report.byCategory.length).toBeGreaterThanOrEqual(4);
  });

  it('stage E idempotency: running the whole seed twice yields identical row counts', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const counts = async () => {
      const out: Record<string, number> = {};
      for (const table of COUNTED_TABLES) {
        out[table] = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
      }
      return out;
    };
    const before = await counts();
    expect(before['payouts']).toBeGreaterThan(0);
    expect(before['expenses']).toBeGreaterThan(0);
    await runDemoSeed(pool, { log: () => undefined });
    expect(await counts()).toEqual(before);
  }, 600_000);
});
