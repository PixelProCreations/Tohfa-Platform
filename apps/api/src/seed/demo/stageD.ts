/**
 * Stage D: invoices (BR-251).
 *
 * Every online order stage C placed already carries its SALE_RETAIL invoice: stage C checks out
 * through `createOrdersService({ repo })` with the production repo and the production invoices
 * service, so `ordersService.checkout` issues the invoice in the order transaction exactly as the
 * API does. This stage writes no invoice of its own; it only:
 *
 *   SUPER_ADMIN  systemConfigService.update (system.config.manage, audited): the four
 *                `invoice_seller_*` keys, ONLY while they are still empty (migration 0180 ships
 *                them empty), with values that say DEMO on their face. A value the client has
 *                supplied is never overwritten. These are NOT the client's details: the real legal
 *                name, GSTIN, registered address and state code are an owner input.
 *   (check)      every seeded order has exactly one SALE_RETAIL invoice whose total is the order
 *                total, and fails the seed loudly otherwise.
 *
 * Re-running is safe: a filled key is skipped, and the check reads only.
 */
import type { Executor } from '../../db/pool.js';
import { systemConfigService } from '../../modules/system-config/system-config.service.js';
import { ensureStaff } from './accounts.js';
import { scopeFor, type DemoStage } from './context.js';
import { STAGE_B_STAFF } from './stageB.data.js';
import { findSeededOrder } from './stageC.js';
import { STAGE_C_ORDERS } from './stageC.data.js';

/** Obviously-demo seller placeholders: printed on demo invoices until the client supplies the real ones. */
export const DEMO_INVOICE_SELLER = {
  invoice_seller_legal_name: 'DEMO SELLER - TOHFA legal name not yet supplied',
  invoice_seller_gstin: 'DEMO-GSTIN-NOT-ISSUED',
  invoice_seller_address: 'DEMO ADDRESS - registered address not yet supplied',
  invoice_seller_state_code: 'DEMO',
} as const;

export interface SeededOrderInvoice {
  orderId: string;
  orderTotal: string;
  invoiceCount: number;
  invoiceId: string | null;
  invoiceTotal: string | null;
}

/** The SALE_RETAIL invoice(s) of every order stage C placed (also used by the stage D tests). */
export async function seededOrderInvoices(db: Executor): Promise<SeededOrderInvoice[]> {
  const out: SeededOrderInvoice[] = [];
  for (const spec of STAGE_C_ORDERS) {
    const order = await findSeededOrder(db, spec);
    if (order === null) throw new Error(`demo seed: stage C has not placed order ${spec.key}`);
    const res = await db.query<{ order_total: string; n: number; invoice_id: string | null; invoice_total: string | null }>(
      `SELECT o.total_amount::text AS order_total,
              (SELECT count(*)::int FROM invoices i WHERE i.order_id = o.id AND i.invoice_type = 'SALE_RETAIL') AS n,
              (SELECT i.id FROM invoices i WHERE i.order_id = o.id AND i.invoice_type = 'SALE_RETAIL' LIMIT 1) AS invoice_id,
              (SELECT i.total_amount::text FROM invoices i WHERE i.order_id = o.id AND i.invoice_type = 'SALE_RETAIL' LIMIT 1) AS invoice_total
         FROM orders o WHERE o.id = $1`,
      [order.id],
    );
    const row = res.rows[0]!;
    out.push({ orderId: order.id, orderTotal: row.order_total, invoiceCount: row.n, invoiceId: row.invoice_id, invoiceTotal: row.invoice_total });
  }
  return out;
}

export const stageD: DemoStage = {
  key: 'D',
  title: 'Invoices: demo seller placeholders and the checkout invoices',
  async run(ctx) {
    const superAdmin = await ensureStaff(ctx.db, STAGE_B_STAFF.find((s) => s.key === 'superadmin')!);
    const scope = scopeFor(superAdmin, 'system.config.manage');
    const current = await ctx.db.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM system_config WHERE key LIKE 'invoice_seller_%'`,
    );
    let set = 0;
    for (const [key, value] of Object.entries(DEMO_INVOICE_SELLER)) {
      const row = current.rows.find((r) => r.key === key);
      if (row === undefined) throw new Error(`demo seed: system_config.${key} is missing (migration 0180 not applied?)`);
      if (typeof row.value === 'string' && row.value.trim() !== '') continue; // supplied: never overwrite
      await systemConfigService.update(scope, key, { value, reason: 'Demo seed placeholder: the client has not supplied this yet' });
      set += 1;
    }
    ctx.log(`  invoice seller: ${set} empty key(s) set to DEMO placeholders (owner input still needed)`);

    const invoices = await seededOrderInvoices(ctx.db);
    const wrong = invoices.filter((i) => i.invoiceCount !== 1 || i.invoiceTotal !== i.orderTotal);
    if (wrong.length > 0) {
      throw new Error(
        `demo seed: ${wrong.length} seeded order(s) without exactly one SALE_RETAIL invoice at the order total: ` +
          wrong.map((w) => `${w.orderId} (${w.invoiceCount} invoice(s), ${w.invoiceTotal ?? '-'} vs ${w.orderTotal})`).join('; ') +
          '. Orders placed before BR-251 have no invoice: re-seed from an empty database.',
      );
    }
    ctx.log(`  ${invoices.length} seeded orders each carry one SALE_RETAIL invoice at the order total`);
  },
};
