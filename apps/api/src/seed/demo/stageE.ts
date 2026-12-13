/**
 * Stage E: TOHFA paying its farmers, and the warehouses' own finance (fixtures in stageE.data.ts),
 * driven through the same services production uses, as the role that would act:
 *
 *   TOHFA_ADMIN    invoicesService.createAdminInvoice (invoice.create): one PURCHASE_FARMER invoice
 *                  ("PF" series) per accepted goods receipt of a demo farmer, at the purchase
 *                  order's price x accepted kg. A TOHFA <-> farmer document: it names the farmer by
 *                  id; BR-16 governs customer responses only, and BR-128e keeps its buyer fields null.
 *                  payoutsService.listPayoutDues (payout.dues.view) -> createPayout
 *                  (payout.farmer.initiate, BR-144 items, BR-70 the farmer's own bank account): at or
 *                  below system_config.payout_dual_approval_threshold the service releases it at
 *                  once (APPROVED); above it the payout waits in PENDING_APPROVAL (BR-31).
 *                  payoutsService.markPayoutPaid (payout.mark_paid, BR-250) with a DEMO bank reference.
 *   SUPER_ADMIN    payoutsService.approvePayout (payout.approve_above_10k, a different user from the
 *                  initiator, BR-31b) / rejectPayout (payout.reject, BR-234).
 *   WH admins      financeService.createExpense (finance.expense.log, BR-62; Sub admin for its own
 *                  warehouse, Main admin naming the warehouse elsewhere) and
 *                  cashCloseService.dailySummary -> close (finance.cash_close.manage, BR-74) for today.
 *   (check)        financeService.summary / expenseReport and payoutsService.listPayouts are read back
 *                  and logged, so a report that reads nothing shows up in the seed output.
 *
 * Every money-moving call carries `demoIdempotencyKey('E', ...)`. Nothing here writes SQL except
 * reads: no payout, invoice, expense or cash-close row is inserted or updated by the seed itself.
 *
 * What the application cannot do, and therefore this stage does not fake:
 *   - No payout is left REQUESTED: createPayout moves every payout to APPROVED or PENDING_APPROVAL in
 *     its own transaction, and no other service writes REQUESTED.
 *   - Every expense is RECORDED: BR-62 has no approval workflow (owner decision 2026-10-11).
 *   - Marking a payout paid moves no wallet money (BR-250 item 6), and no farmer notification on PAID.
 *
 * Re-running is safe: each step reads the state it would produce first and skips when it is there.
 */
import { fromPaise, parseMoney, toPaise } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { cashCloseService } from '../../modules/finance/cash-close.service.js';
import { financeService } from '../../modules/finance/finance.service.js';
import { invoicesService } from '../../modules/invoices/invoices.service.js';
import { payoutsService } from '../../modules/payouts/payouts.service.js';
import { ensureStaff } from './accounts.js';
import { addDays, scopeFor, todayKolkata, type DemoSeedContext, type DemoStage } from './context.js';
import { demoIdempotencyKey } from './ids.js';
import { stageAFarmerRefs } from './stageA.js';
import { DEMO_VERIFIER } from './stageA.data.js';
import { STAGE_B_STAFF } from './stageB.data.js';
import {
  STAGE_E_CASH_CLOSES,
  STAGE_E_EXPENSES,
  STAGE_E_PAYOUTS,
  type DemoPayoutSpec,
  type DemoReceiptRef,
} from './stageE.data.js';

const STAGE = 'E';
const key = (entity: string) => demoIdempotencyKey(STAGE, entity);

/** Goods-receipt statuses whose accepted kg are owed to the farmer (the BR-144 dues definition). */
const PAYABLE_RECEIPT_STATUSES = ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE'];

export function payoutCreateIdempotencyKey(spec: DemoPayoutSpec): string {
  return key(`payout:${spec.key}`);
}
export function markPaidIdempotencyKey(spec: DemoPayoutSpec): string {
  return key(`payout-paid:${spec.key}`);
}
/** Keyed by the receipt: receipt ids are the service's own, so a re-seeded receipt gets a fresh key. */
export function purchaseInvoiceIdempotencyKey(goodsReceiptId: string): string {
  return key(`pf-invoice:${goodsReceiptId}`);
}

export interface StageEActors {
  superAdmin: Actor;
  tohfaAdmin: Actor;
  mainWh: Actor;
  kotagiriWh: Actor;
}

export async function stageEActors(db: Executor): Promise<StageEActors> {
  const staff = (k: (typeof STAGE_B_STAFF)[number]['key']) => ensureStaff(db, STAGE_B_STAFF.find((s) => s.key === k)!);
  return {
    superAdmin: await staff('superadmin'),
    tohfaAdmin: await ensureStaff(db, { ...DEMO_VERIFIER, warehouseCode: null }),
    mainWh: await staff('main-wh-admin'),
    kotagiriWh: await staff('kotagiri-wh-admin'),
  };
}

interface ReceiptRow {
  id: string;
  grn_number: string;
  purchase_order_id: string;
  crop_name: string;
  hsn_code: string | null;
  grade: string;
  price_per_kg: string;
  accepted_qty_kg: string;
  accepted_value: string;
}

const RECEIPT_SELECT = `
  SELECT gr.id, gr.grn_number, gr.purchase_order_id, cm.name AS crop_name, cm.hsn_code,
         po.grade::text AS grade, po.price_per_kg::text AS price_per_kg,
         gr.accepted_qty_kg::text AS accepted_qty_kg,
         (po.price_per_kg * gr.accepted_qty_kg)::numeric(12,2)::text AS accepted_value
    FROM goods_receipts gr
    JOIN purchase_orders po ON po.id = gr.purchase_order_id
    JOIN crop_master cm ON cm.id = po.crop_id
   WHERE po.farmer_id = $1 AND gr.accepted_qty_kg > 0 AND gr.status::text = ANY($2::text[])`;

async function payableReceipts(db: Executor, farmerId: string): Promise<ReceiptRow[]> {
  const res = await db.query<ReceiptRow>(`${RECEIPT_SELECT} ORDER BY gr.created_at, gr.id`, [
    farmerId,
    PAYABLE_RECEIPT_STATUSES,
  ]);
  return res.rows;
}

async function findReceipt(db: Executor, farmerId: string, ref: DemoReceiptRef): Promise<ReceiptRow> {
  const res = await db.query<ReceiptRow>(`${RECEIPT_SELECT} AND cm.slug = $3 AND po.grade = $4::produce_grade`, [
    farmerId,
    PAYABLE_RECEIPT_STATUSES,
    ref.cropSlug,
    ref.grade,
  ]);
  if (res.rows.length !== 1) {
    throw new Error(
      `demo seed: expected exactly one accepted goods receipt for ${ref.cropSlug} ${ref.grade} of farmer ${farmerId}, found ${res.rows.length}`,
    );
  }
  return res.rows[0]!;
}

function gradeLabel(grade: string): string {
  return grade.replace('GRADE_', 'Grade ');
}

// ------------------------------------------------------------------ purchase invoices

async function ensurePurchaseInvoices(ctx: DemoSeedContext, actors: StageEActors): Promise<void> {
  const scope = scopeFor(actors.tohfaAdmin, 'invoice.create');
  let issued = 0;
  let total = 0;
  for (const farmer of await stageAFarmerRefs(ctx.db)) {
    for (const receipt of await payableReceipts(ctx.db, farmer.farmerId)) {
      total += 1;
      const { replayed } = await invoicesService.createAdminInvoice(scope, purchaseInvoiceIdempotencyKey(receipt.id), {
        invoiceType: 'PURCHASE_FARMER',
        farmerId: farmer.farmerId,
        purchaseOrderId: receipt.purchase_order_id,
        lines: [
          {
            // Produce, grade and the receipt it pays for; the price is the purchase order's (BR-144).
            description: `${receipt.crop_name} - ${gradeLabel(receipt.grade)} (${receipt.grn_number})`,
            ...(receipt.hsn_code !== null ? { hsnCode: receipt.hsn_code } : {}),
            qty: Number(receipt.accepted_qty_kg),
            unitPrice: receipt.price_per_kg,
            gstRate: 0,
          },
        ],
      });
      if (!replayed) issued += 1;
    }
  }
  ctx.log(`  ${total} accepted goods receipts carry a PURCHASE_FARMER invoice (${issued} issued now)`);
}

// ------------------------------------------------------------------ payouts

export interface SeededPayout {
  key: string;
  farmerKey: string;
  payoutId: string | null;
  status: string | null;
}

/**
 * The payout a spec produced: found by its first receipt (a receipt is settled by at most one live
 * payout, BR-144). A REJECTED spec looks for its rejected payout; every other spec ignores rejected
 * ones, whose receipts are due again.
 */
async function findPayout(
  db: Executor,
  firstReceiptId: string,
  spec: DemoPayoutSpec,
): Promise<{ id: string; status: string } | null> {
  const res = await db.query<{ id: string; status: string }>(
    `SELECT p.id, p.status::text AS status
       FROM payouts p JOIN payout_items pi ON pi.payout_id = p.id
      WHERE pi.goods_receipt_id = $1
        AND (CASE WHEN $2 THEN p.status = 'REJECTED' ELSE p.status NOT IN ('REJECTED', 'FAILED', 'REVERSED') END)
      ORDER BY p.created_at, p.id
      LIMIT 1`,
    [firstReceiptId, spec.target === 'REJECTED'],
  );
  return res.rows[0] ?? null;
}

/** Every planned payout with its current id and status (also used by the stage E tests). */
export async function seededPayouts(db: Executor): Promise<SeededPayout[]> {
  const farmers = new Map((await stageAFarmerRefs(db)).map((f) => [f.key, f.farmerId]));
  const out: SeededPayout[] = [];
  for (const spec of STAGE_E_PAYOUTS) {
    const farmerId = farmers.get(spec.farmerKey);
    if (farmerId === undefined) throw new Error(`demo seed: no farmer ${spec.farmerKey}`);
    const receipt = await findReceipt(db, farmerId, spec.receipts[0]!);
    const payout = await findPayout(db, receipt.id, spec);
    out.push({ key: spec.key, farmerKey: spec.farmerKey, payoutId: payout?.id ?? null, status: payout?.status ?? null });
  }
  return out;
}

async function farmerBankAccountId(db: Executor, farmerId: string): Promise<string> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM farmer_bank_accounts
      WHERE farmer_id = $1 AND deleted_at IS NULL
      ORDER BY is_default DESC, created_at, id
      LIMIT 1`,
    [farmerId],
  );
  const id = res.rows[0]?.id;
  if (id === undefined) throw new Error(`demo seed: farmer ${farmerId} has no bank account (stage A not run?)`);
  return id;
}

async function ensurePayout(
  ctx: DemoSeedContext,
  actors: StageEActors,
  farmerId: string,
  spec: DemoPayoutSpec,
): Promise<string> {
  const receipts: ReceiptRow[] = [];
  for (const ref of spec.receipts) receipts.push(await findReceipt(ctx.db, farmerId, ref));

  let payout = await findPayout(ctx.db, receipts[0]!.id, spec);
  if (payout === null) {
    // The amounts come from the payout-dues computation the dues screen shows, never from here.
    const dues = await payoutsService.listPayoutDues(actors.tohfaAdmin, scopeFor(actors.tohfaAdmin, 'payout.dues.view'), {
      farmerId,
      limit: 100,
    });
    const items = receipts.map((receipt) => {
      const due = dues.items.find((d) => d.goodsReceiptId === receipt.id);
      // Settled in full, once: a part-paid receipt would make this payout less than its receipt.
      if (due === undefined || due.amountDue !== receipt.accepted_value) {
        throw new Error(
          `demo seed: goods receipt ${receipt.grn_number} is due ${due?.amountDue ?? 'nothing'}, expected its full value ${receipt.accepted_value}`,
        );
      }
      return { goodsReceiptId: receipt.id, amount: due.amountDue };
    });
    const amount = fromPaise(items.reduce((sum, item) => sum + toPaise(parseMoney(item.amount)), 0));
    const created = await payoutsService.createPayout(
      actors.tohfaAdmin,
      scopeFor(actors.tohfaAdmin, 'payout.farmer.initiate'),
      {
        farmerId,
        amount,
        mode: spec.mode,
        bankAccountId: await farmerBankAccountId(ctx.db, farmerId),
        items,
        remarks: `Payment for ${receipts.map((r) => r.grn_number).join(', ')}`,
      },
      payoutCreateIdempotencyKey(spec),
    );
    payout = { id: created.id, status: created.status };
  }

  if (payout.status === 'PENDING_APPROVAL') {
    if (spec.target === 'REJECTED') {
      const rejected = await payoutsService.rejectPayout(
        actors.superAdmin,
        scopeFor(actors.superAdmin, 'payout.reject'),
        payout.id,
        { reason: spec.rejectionReason ?? 'Rejected in the demo seed' },
        key(`payout-reject:${spec.key}`),
      );
      payout = { id: rejected.id, status: rejected.status };
    } else if (spec.target === 'APPROVED' || spec.target === 'PAID') {
      const approved = await payoutsService.approvePayout(
        actors.superAdmin,
        scopeFor(actors.superAdmin, 'payout.approve_above_10k'),
        payout.id,
        { note: 'Second approval: receipt value checked against the goods receipt (demo)' },
        key(`payout-approve:${spec.key}`),
      );
      payout = { id: approved.id, status: approved.status };
    }
  } else if (payout.status === 'APPROVED' && (spec.target === 'PENDING_APPROVAL' || spec.target === 'REJECTED')) {
    // The configured threshold released it at once; a released payout cannot be put back.
    ctx.log(`  payout ${spec.key}: planned ${spec.target}, but it is within the dual-approval threshold, so it is APPROVED`);
  }

  if (payout.status === 'APPROVED' && spec.target === 'PAID') {
    if (spec.bankReference === undefined) throw new Error(`demo seed: payout ${spec.key} is planned PAID without a bank reference`);
    const paid = await payoutsService.markPayoutPaid(
      actors.tohfaAdmin,
      scopeFor(actors.tohfaAdmin, 'payout.mark_paid'),
      payout.id,
      { bankReference: spec.bankReference },
      markPaidIdempotencyKey(spec),
    );
    payout = { id: paid.id, status: paid.status };
  }
  return payout.status;
}

async function ensurePayouts(ctx: DemoSeedContext, actors: StageEActors): Promise<void> {
  const farmers = new Map((await stageAFarmerRefs(ctx.db)).map((f) => [f.key, f.farmerId]));
  const byStatus = new Map<string, number>();
  for (const spec of STAGE_E_PAYOUTS) {
    const farmerId = farmers.get(spec.farmerKey);
    if (farmerId === undefined) throw new Error(`demo seed: no farmer ${spec.farmerKey}`);
    const status = await ensurePayout(ctx, actors, farmerId, spec);
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
  }
  ctx.log(`  ${STAGE_E_PAYOUTS.length} payouts: ${[...byStatus].map(([s, n]) => `${n} ${s}`).join(', ')}`);
}

// ------------------------------------------------------------------ expenses and cash close

async function warehouseIds(db: Executor): Promise<Map<string, string>> {
  const res = await db.query<{ id: string; code: string }>(`SELECT id, code FROM warehouses`);
  return new Map(res.rows.map((r) => [r.code, r.id]));
}

function warehouseActor(actors: StageEActors, code: string): Actor {
  // The Sub admin runs its own warehouse; the Main admin (assigned to none) acts for the others.
  return code === 'WH-KOTA' ? actors.kotagiriWh : actors.mainWh;
}

async function ensureExpenses(ctx: DemoSeedContext, actors: StageEActors, today: string): Promise<void> {
  const categories = await ctx.db.query<{ id: string; name: string }>(
    `SELECT id, name FROM expense_categories WHERE is_active`,
  );
  const categoryId = new Map(categories.rows.map((r) => [r.name, r.id]));
  const warehouses = await warehouseIds(ctx.db);
  let recorded = 0;
  for (const spec of STAGE_E_EXPENSES) {
    const idempotencyKey = key(`expense:${spec.key}`);
    // The key is stored on the expense row (BR-62). Checked first: on a later day the relative date
    // differs, and the service would rightly refuse the same key for a different request.
    const existing = await ctx.db.query(`SELECT 1 FROM expenses WHERE idempotency_key = $1`, [idempotencyKey]);
    if ((existing.rowCount ?? 0) > 0) continue;
    const category = categoryId.get(spec.category);
    const warehouseId = warehouses.get(spec.warehouseCode);
    if (category === undefined) throw new Error(`demo seed: no active expense category "${spec.category}"`);
    if (warehouseId === undefined) throw new Error(`demo seed: no warehouse ${spec.warehouseCode}`);
    const actor = warehouseActor(actors, spec.warehouseCode);
    await financeService.createExpense(scopeFor(actor, 'finance.expense.log'), idempotencyKey, {
      categoryId: category,
      expenseDate: addDays(today, -spec.daysAgo),
      amount: spec.amount,
      paymentMethod: spec.paymentMethod,
      vendor: spec.vendor,
      description: spec.description,
      warehouseId,
    });
    recorded += 1;
  }
  ctx.log(`  ${STAGE_E_EXPENSES.length} warehouse expenses (${recorded} recorded now), all RECORDED (BR-62: no approval step)`);
}

async function ensureCashCloses(ctx: DemoSeedContext, actors: StageEActors, today: string): Promise<void> {
  const warehouses = await warehouseIds(ctx.db);
  for (const spec of STAGE_E_CASH_CLOSES) {
    const warehouseId = warehouses.get(spec.warehouseCode);
    if (warehouseId === undefined) throw new Error(`demo seed: no warehouse ${spec.warehouseCode}`);
    // One close per warehouse and day, never changed (BR-74): a day already closed is left alone.
    const closed = await ctx.db.query(`SELECT 1 FROM cash_closes WHERE warehouse_id = $1 AND close_date = $2::date`, [
      warehouseId,
      today,
    ]);
    if ((closed.rowCount ?? 0) > 0) continue;
    const scope = scopeFor(warehouseActor(actors, spec.warehouseCode), 'finance.cash_close.manage');
    const summary = await cashCloseService.dailySummary(scope, { warehouseId, date: today });
    const countedPaise = Math.max(0, toPaise(parseMoney(summary.system.expectedClosing)) - toPaise(parseMoney(spec.shortBy)));
    const { close } = await cashCloseService.close(scope, key(`cash-close:${spec.warehouseCode}:${today}`), {
      warehouseId,
      date: today,
      countedCash: fromPaise(countedPaise),
      ...(spec.note !== undefined ? { note: spec.note } : {}),
    });
    ctx.log(
      `  cash close ${spec.warehouseCode} ${today}: expected ${close.expectedClosing}, counted ${close.countedCash}, difference ${close.difference}`,
    );
  }
}

// ------------------------------------------------------------------ the finance reads

async function logFinanceReads(ctx: DemoSeedContext, actors: StageEActors, today: string): Promise<void> {
  const summary = await financeService.summary(scopeFor(actors.superAdmin, 'finance.dashboard.view'), {});
  ctx.log(
    `  finance summary: sales revenue ${summary.salesRevenue}, farmer purchase value ${summary.farmerPurchaseValue}, ` +
      `outstanding dues ${summary.outstandingDues}, expenses ${summary.expenses}, wallet liability ${summary.walletLiability}, ` +
      `pending payouts ${summary.pendingPayouts.count} (${summary.pendingPayouts.total}), refunds ${summary.refunds}, net ${summary.netSummary}`,
  );
  const report = await financeService.expenseReport(scopeFor(actors.superAdmin, 'finance.expense.log'), {
    from: addDays(today, -30),
    to: today,
  });
  ctx.log(`  expense report (30 days): ${report.summary.count} expenses, ${report.summary.total} in ${report.byCategory.length} categories`);
  const list = await payoutsService.listPayouts(actors.tohfaAdmin, scopeFor(actors.tohfaAdmin, 'payout.view'), { limit: 1 });
  const s = list.summary;
  ctx.log(
    `  payouts screen: ${s.total} total, ${s.paid} paid, ${s.approved} approved, ${s.pendingApproval} pending approval, ` +
      `${s.requested} requested, ${s.rejected} rejected`,
  );
  if (summary.expenses === '0.00' || summary.outstandingDues === '0.00') {
    throw new Error('demo seed: the finance summary reads zero expenses or dues after stage E: check the finance repo');
  }
}

export const stageE: DemoStage = {
  key: 'E',
  title: 'Finance: farmer purchase invoices, payouts, expenses and the daily cash close',
  async run(ctx) {
    const actors = await stageEActors(ctx.db);
    const today = todayKolkata();
    await ensurePurchaseInvoices(ctx, actors);
    await ensurePayouts(ctx, actors);
    await ensureExpenses(ctx, actors, today);
    await ensureCashCloses(ctx, actors, today);
    await logFinanceReads(ctx, actors, today);
  },
};
