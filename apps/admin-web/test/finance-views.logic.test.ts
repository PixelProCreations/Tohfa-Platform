/** /payouts?tab=...: the view, where Back goes and which docs/rbac.json code opens it. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { FINANCE_VIEWS, PERM, canOpen, canOpenPurchases, financeQueryParams, parentTarget, parseFinanceView, viewPermissions } from '../src/app/features/finance/finance-views.logic';

const only = (...codes: string[]) => (code: string) => codes.includes(code);

describe('finance views', () => {
  it('opens the overview for a missing, unknown or removed tab', () => {
    assert.equal(parseFinanceView(undefined), 'overview');
    assert.equal(parseFinanceView('settlement'), 'overview');
    assert.equal(parseFinanceView('batches'), 'batches');
  });

  it('writes only what the view needs into the URL', () => {
    assert.deepEqual(financeQueryParams({ view: 'overview' }), {});
    assert.deepEqual(financeQueryParams({ view: 'payout', id: 'x' }), { tab: 'payout', id: 'x' });
    assert.deepEqual(financeQueryParams({ view: 'batch-payout', id: 'b', item: 'p' }), { tab: 'batch-payout', id: 'b', item: 'p' });
    assert.deepEqual(financeQueryParams({ view: 'expense', id: 'e', from: 'history' }), { tab: 'expense', id: 'e', from: 'history' });
  });

  it('goes back to the parent, and to the history when it was opened from there', () => {
    assert.equal(parentTarget({ view: 'overview' }), null);
    assert.deepEqual(parentTarget({ view: 'expenses' }), { view: 'overview' });
    assert.deepEqual(parentTarget({ view: 'payout', id: 'x' }), { view: 'payouts' });
    assert.deepEqual(parentTarget({ view: 'batch-payout', id: 'b', item: 'p' }), { view: 'batch', id: 'b' });
    assert.deepEqual(parentTarget({ view: 'voucher', id: 'e' }), { view: 'vouchers' });
    assert.deepEqual(parentTarget({ view: 'voucher', id: 'e', from: 'expense' }), { view: 'expense', id: 'e' });
    assert.deepEqual(parentTarget({ view: 'expense', id: 'e', from: 'history' }), { view: 'history' });
    assert.deepEqual(parentTarget({ view: 'invoice', id: 'i' }), { view: 'invoices' });
    assert.deepEqual(parentTarget({ view: 'wallet-history' }), { view: 'wallet' });
  });
});

describe('finance permission gating', () => {
  it('asks each view for the code of its endpoint', () => {
    assert.deepEqual(viewPermissions('sales-income'), ['finance.sales_income.view']);
    assert.deepEqual(viewPermissions('expenses'), ['finance.expense.log']);
    assert.deepEqual(viewPermissions('payouts'), ['payout.view']);
    assert.deepEqual(viewPermissions('payment-methods'), ['payment.method.configure']);
    assert.deepEqual(viewPermissions('daily-cash'), ['finance.cash_close.manage']);
    assert.deepEqual(viewPermissions('wallet-history'), ['wallet.cash_topup.process']);
    assert.deepEqual(viewPermissions('returns'), ['rma.request.process']);
    assert.deepEqual(viewPermissions('invoices'), ['invoice.view_own']);
  });

  it('refuses without the code and needs every code where a view reads two gated lists', () => {
    assert.equal(canOpen('payouts', only('payout.dues.view')), false);
    assert.equal(canOpen('payouts', only('payout.view')), true);
    assert.equal(canOpen('dues', only('payout.dues.view')), false);
    assert.equal(canOpen('dues', only('payout.dues.view', 'payout.view')), true);
    assert.equal(canOpen('profit-loss', only('finance.sales_income.view')), false);
    assert.equal(canOpen('overview', () => false), true);
  });

  it('opens the Purchase & Sales tile for the codes /purchases accepts, and no other', () => {
    assert.equal(canOpenPurchases(only('purchase.order.view')), true);
    assert.equal(canOpenPurchases(only('order.list.view_all')), true);
    assert.equal(canOpenPurchases(only('inventory.goods_receipt.record')), false);
  });

  it('uses only codes that exist in docs/rbac.json', () => {
    const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const known = new Set(rbac.permissions.map((p) => p.code));
    for (const code of [...Object.values(PERM), ...FINANCE_VIEWS.flatMap((v) => viewPermissions(v))]) assert.ok(known.has(code), code);
  });
});
