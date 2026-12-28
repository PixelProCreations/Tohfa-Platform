/** Overview, Profit & Loss, Sales Income and Business Overview figures: live ones from the server, the rest dashed. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { businessKpis, overviewKpis, profitLossKpis, profitLossRows, salesIncomeKpis, saleRow } from '../src/app/features/finance/finance-reports.logic';

const report = (total: string, count: number) => ({ from: '2026-11-29', to: '2026-12-28', summary: { total, count }, byDay: [], byPaymentMethod: [] });
const byId = (rows: readonly { id: string; value: string }[]) => Object.fromEntries(rows.map((r) => [r.id, r.value]));

describe('overview KPIs', () => {
  it('shows only the three figures the server reports; nothing is derived', () => {
    const v = byId(overviewKpis({ revenue: report('1500.50', 3), expenses: report('200.00', 1), dues: { totals: { totalDue: '35000.00', farmerCount: 1 } } }));
    assert.deepEqual(v, {
      sales: '₹1,500.50',
      purchase: '—',
      dues: '₹35,000',
      expenses: '₹200',
      liability: '—',
      pending: '—',
      refunds: '—',
      net: '—',
    });
  });

  it('is all dashes before anything loads', () => {
    assert.ok(overviewKpis({}).every((k) => k.value === '—'));
  });
});

describe('profit and loss', () => {
  it('never computes cost, profit or margin (BR-63 clause 5)', () => {
    const v = byId(profitLossKpis('1000.00', '400.00'));
    assert.deepEqual(v, { revenue: '₹1,000', cogs: '—', gross: '—', opex: '₹400', net: '—', margin: '—' });
  });

  it('writes the expenses in brackets, and a dash when they are unknown', () => {
    assert.equal(byId(profitLossRows('1000.00', '400.00'))['opex'], '(₹400)');
    assert.equal(byId(profitLossRows(undefined, undefined))['opex'], '—');
    assert.equal(byId(profitLossRows('1000.00', '400.00'))['total'], '₹1,000');
  });
});

describe('sales income', () => {
  it('has seven tiles and only the gross value is live', () => {
    const tiles = salesIncomeKpis('99.90');
    assert.equal(tiles.length, 7);
    assert.deepEqual(tiles.filter((t) => t.value !== '—').map((t) => [t.id, t.value]), [['gross', '₹99.90']]);
  });

  it('labels a payment status and dashes the buyer, order number and invoice', () => {
    const row = saleRow(
      { orderId: 'o1', channel: 'ONLINE', paymentMethod: 'UPI', paymentStatus: 'PAID', status: 'DELIVERED', totalAmount: '100.00', gstAmount: '5.00', placedAt: '2026-12-01T00:00:00Z', completedAt: '2026-12-02T00:00:00Z', warehouseId: 'w1' },
      () => 'Coonoor',
    );
    assert.equal(row.title, '— · —');
    assert.equal(row.status, 'Collected');
    assert.equal(row.line1, 'ONLINE · ₹100 · Coonoor · 2 Dec 2026');
    assert.equal(row.line2, 'Invoice — · Tax ₹5');
  });
});

describe('business overview KPIs', () => {
  it('takes purchase value and pending payouts from the summary, and dashes "awaiting SA approval"', () => {
    const v = byId(
      businessKpis({
        revenue: report('10.00', 1),
        expenses: report('4.00', 1),
        dues: { totals: { totalDue: '7.00', farmerCount: 1 } },
        summary: { farmerPurchaseValue: '50000.00', pendingPayouts: { count: 1, total: '35000.00' } },
      }),
    );
    assert.deepEqual(v, { purchase: '₹50,000', sales: '₹10', pending: '1', awaiting: '—', dues: '₹7', expenses: '₹4' });
  });
});
