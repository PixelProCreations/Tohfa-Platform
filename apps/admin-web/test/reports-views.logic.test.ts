/** Which Reports view a URL opens, where Back goes, and who may open it. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parentTarget as financeParent, financeQueryParams, parseFinanceOrigin } from '../src/app/features/finance/finance-views.logic';
import {
  ANALYTICS_CATEGORIES,
  PERM,
  REPORT_VIEWS,
  canOpen,
  canOpenProfitLoss,
  canRead,
  parentTarget,
  parseReportsView,
  reportsNavItem,
  reportsQueryParams,
  visibleAnalytics,
  visibleCards,
} from '../src/app/features/reports/reports-views.logic';

const only = (...codes: string[]) => (code: string) => codes.includes(code);
const all = () => true;
const none = () => false;

describe('views in the URL', () => {
  it('no view, an unknown one and the removed mock ones open the hub', () => {
    for (const raw of [undefined, null, '', 'nope', 'reports', 'export_report', 'view_report', 'notifications']) assert.equal(parseReportsView(raw), 'home');
    assert.equal(parseReportsView('cash-topups'), 'cash-topups');
  });

  it('the hub is the bare /reports', () => {
    assert.deepEqual(reportsQueryParams({ view: 'home' }), {});
    assert.deepEqual(reportsQueryParams({ view: 'farmers', from: 'builder' }), { view: 'farmers', from: 'builder' });
  });

  it('Back opens the parent, and the hub leaves the module', () => {
    assert.equal(parentTarget({ view: 'home' }), null);
    for (const view of ['sales', 'inventory', 'receiving', 'customers', 'revenue', 'expenses', 'cash-topups', 'returns', 'summary'] as const) {
      assert.deepEqual(parentTarget({ view }), { view: 'operational' });
    }
    assert.deepEqual(parentTarget({ view: 'operational' }), { view: 'home' });
    assert.deepEqual(parentTarget({ view: 'farmers' }), { view: 'home' });
    assert.deepEqual(parentTarget({ view: 'farmers', from: 'builder' }), { view: 'builder' });
    assert.deepEqual(parentTarget({ view: 'builder-field' }), { view: 'builder' });
    assert.deepEqual(parentTarget({ view: 'announcement-new' }), { view: 'announcements' });
    assert.deepEqual(parentTarget({ view: 'alert-thresholds' }), { view: 'alerts' });
  });

  it('the sidebar marks Notifications, Reports or Operational Reports', () => {
    assert.equal(reportsNavItem('/notifications?view=tasks'), 'notifications');
    assert.equal(reportsNavItem('/reports'), 'reports');
    assert.equal(reportsNavItem('/reports?view=alerts'), 'reports');
    assert.equal(reportsNavItem('/reports?view=sales'), 'operational');
    assert.equal(reportsNavItem('/payouts?tab=reports'), null);
  });
});

describe('who may open what', () => {
  it('every report needs the code of its endpoint', () => {
    for (const [view, code] of [
      ['sales', 'order.list.view_all'],
      ['inventory', 'inventory.batch.view'],
      ['receiving', 'inventory.goods_receipt.record'],
      ['customers', 'customer.list.view'],
      ['revenue', 'finance.sales_income.view'],
      ['expenses', 'finance.expense.log'],
      ['cash-topups', 'wallet.cash_topup.process'],
      ['returns', 'rma.request.process'],
      ['farmers', 'farmer.profile.view_all'],
      ['alerts', 'alert.own.view'],
    ] as const) {
      assert.equal(canOpen(view, only(code)), true, view);
      assert.equal(canOpen(view, (c) => c !== code), false, view);
    }
  });

  it('the summary needs one of its parts; the customers report is not one', () => {
    assert.equal(canOpen('summary', only('rma.request.process')), true);
    assert.equal(canOpen('summary', only('customer.list.view')), false);
  });

  it('announcements open for either create permission', () => {
    for (const view of ['announcements', 'announcement-new'] as const) {
      assert.equal(canOpen(view, only(PERM.announceSystem)), true);
      assert.equal(canOpen(view, only(PERM.announceWarehouse)), true);
      assert.equal(canOpen(view, none), false);
    }
  });

  it('the hub draws only the cards the caller may open, and no empty section', () => {
    assert.deepEqual(visibleCards(only('order.list.view_all')).map((s) => [s.id, s.cards.map((c) => c.view)]), [
      ['SALES', ['sales']],
      ['SUMMARY', ['summary']],
    ]);
    assert.equal(visibleCards(all).flatMap((s) => s.cards).length, 9);
    assert.deepEqual(visibleCards(none), []);
  });

  it('analytics shows the categories the caller may read', () => {
    assert.deepEqual(visibleAnalytics(all), ANALYTICS_CATEGORIES);
    assert.deepEqual(visibleAnalytics(only('customer.list.view')), ['customers']);
    assert.equal(canOpen('analytics', none), false);
  });

  it('a part is read only with its code', () => {
    assert.equal(canRead('cashTopups', only('wallet.cash_topup.process')), true);
    assert.equal(canRead('cashTopups', only('order.list.view_all')), false);
  });

  it('Profit & Loss lives in Finance and needs its codes', () => {
    assert.equal(canOpenProfitLoss(only('payout.dues.view', 'finance.sales_income.view', 'finance.expense.log')), true);
    assert.equal(canOpenProfitLoss(only('finance.sales_income.view', 'finance.expense.log')), false);
  });

  it('every code exists in docs/rbac.json', () => {
    const doc = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const known = new Set(doc.permissions.map((p) => p.code));
    for (const code of Object.values(PERM)) assert.ok(known.has(code), code);
    assert.ok(REPORT_VIEWS.length > 0);
  });
});

describe('Finance opened from Reports', () => {
  it('Back of Profit & Loss leaves Finance for Reports', () => {
    assert.equal(parseFinanceOrigin('reports'), 'reports');
    assert.deepEqual(financeQueryParams({ view: 'profit-loss', from: 'reports' }), { tab: 'profit-loss', from: 'reports' });
    assert.equal(financeParent({ view: 'profit-loss', from: 'reports' }), null);
    assert.deepEqual(financeParent({ view: 'profit-loss' }), { view: 'overview' });
  });
});
