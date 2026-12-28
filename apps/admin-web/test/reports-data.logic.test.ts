/** Report rows and KPIs: money as exact paise text, quantities as exact grams. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cashTopupsBody,
  customersBody,
  expensesBody,
  hubKpis,
  inventoryBody,
  receivingBody,
  returnsBody,
  revenueBody,
  salesBody,
  summarySections,
} from '../src/app/features/reports/reports-data.logic';

const head = { from: '2026-12-01', to: '2026-12-28', warehouseId: null };
const sales = {
  ...head,
  count: 3,
  total: '125000.55',
  averageOrderValue: '41666.85',
  byDay: [{ date: '2026-12-27', count: 3, total: '125000.55' }],
  byChannel: [{ channel: 'HORECA', count: 1, total: '0.10' }, { channel: 'NEW_ONE', count: 2, total: '125000.45' }],
  byStatus: [{ status: 'READY_FOR_PICKUP', count: 2 }, { status: 'SOMETHING', count: 1 }],
};
const inventory = {
  from: null,
  to: null,
  warehouseId: null,
  items: [
    { cropId: 'a', name: 'Carrot', totalQty: '1200.100', batchCount: 2 },
    { cropId: 'b', name: 'Beetroot', totalQty: '0.200', batchCount: 1 },
  ],
};
const receiving = {
  ...head,
  byDay: [
    { date: '2026-12-26', status: 'ACCEPTED', count: 2 },
    { date: '2026-12-27', status: 'ACCEPTED', count: 1 },
    { date: '2026-12-27', status: 'REJECTED', count: 4 },
    { date: '2026-12-27', status: 'QC_PENDING', count: 5 },
  ],
};
const customers = { ...head, customersWithOrders: 4, newCustomers: 0, byDay: [{ date: '2026-12-27', count: 4 }] };
const cashTopups = { ...head, count: 2, total: '700.50', byDay: [{ date: '2026-12-27', count: 2, total: '700.50' }] };
const returns = { ...head, byStatus: [{ status: 'PENDING', count: 2 }, { status: 'REFUNDED', count: 1 }], byDay: [{ date: '2026-12-27', count: 3 }], refundedTotal: '99.90' };
const revenue = {
  from: head.from,
  to: head.to,
  summary: { count: 2, total: '2100.00' },
  byDay: [{ date: '2026-12-27', count: 2, total: '2100.00' }],
  byChannel: [{ channel: 'ONLINE', count: 2, total: '2100.00' }],
  byPaymentMethod: [{ paymentMethod: 'UPI', count: 2, total: '2100.00' }],
};
const expenses = {
  from: head.from,
  to: head.to,
  summary: { count: 1, total: '250.75' },
  byDay: [],
  byCategory: [{ category: 'Transport', count: 1, total: '250.75' }],
  byPaymentMethod: [{ paymentMethod: null, count: 1, total: '250.75' }],
};

const kpis = (body: { kpis: readonly { id: string; value: string }[] }) => Object.fromEntries(body.kpis.map((k) => [k.id, k.value]));
const section = (body: { sections: readonly { id: string; rows: readonly { title: string; value: string; meta?: string }[] }[] }, id: string) =>
  body.sections.find((s) => s.id === id)?.rows.map((r) => [r.title, r.value, r.meta]);

describe('sales report', () => {
  it('shows totals to the paisa and names the channel filter', () => {
    assert.deepEqual(kpis(salesBody(sales, '')), { total: '₹1,25,000.55', orders: '3', average: '₹41,666.85', channel: 'All' });
    assert.equal(kpis(salesBody(sales, 'HORECA'))['channel'], 'HORECA');
  });

  it('names channels and statuses, and shows an unknown one as sent', () => {
    assert.deepEqual(section(salesBody(sales, ''), 'channel'), [['HORECA', '₹0.10', '1 orders'], ['NEW_ONE', '₹1,25,000.45', '2 orders']]);
    assert.deepEqual(section(salesBody(sales, ''), 'status'), [['Ready for Pickup', '2', undefined], ['SOMETHING', '1', undefined]]);
  });

  it('is empty without an order; a malformed amount is a dash, never a zero', () => {
    assert.equal(salesBody({ ...sales, count: 0 }, '').hasData, false);
    assert.equal(kpis(salesBody({ ...sales, total: 'oops' }, ''))['total'], '—');
  });
});

describe('inventory report', () => {
  it('adds grams, not floats, and counts crops and batches', () => {
    assert.deepEqual(kpis(inventoryBody(inventory, '')), { crops: '2', batches: '3', quantity: '1,200.3 kg' });
  });

  it('the search narrows the rows by crop name, never the totals', () => {
    const body = inventoryBody(inventory, '  CARR ');
    assert.deepEqual(section(body, 'crop'), [['Carrot', '1,200.1 kg', '2 batches']]);
    assert.equal(kpis(body)['crops'], '2');
    assert.equal(body.hasData, true);
    assert.deepEqual(section(inventoryBody(inventory, 'zzz'), 'crop'), []);
  });

  it('one malformed quantity makes the total a dash, not a partial sum', () => {
    const bad = { ...inventory, items: [...inventory.items, { cropId: 'c', name: 'Tea', totalQty: 'x', batchCount: 1 }] };
    assert.equal(kpis(inventoryBody(bad, ''))['quantity'], '—');
  });
});

describe('the other reports', () => {
  it('receiving counts receipts and the two QC outcomes', () => {
    assert.deepEqual(kpis(receivingBody(receiving)), { total: '12', accepted: '3', rejected: '4' });
    assert.deepEqual(section(receivingBody(receiving), 'day')?.[3], ['2026-12-27', 'QC Pending', '5 receipts']);
    assert.equal(receivingBody({ ...receiving, byDay: [] }).hasData, false);
  });

  it('customers are counts only, with data as soon as one count is not zero', () => {
    assert.deepEqual(kpis(customersBody(customers)), { ordering: '4', new: '0' });
    assert.equal(customersBody({ ...customers, customersWithOrders: 0 }).hasData, false);
    assert.equal(customersBody({ ...customers, customersWithOrders: 0, newCustomers: 1 }).hasData, true);
  });

  it('cash top-ups and returns', () => {
    assert.deepEqual(kpis(cashTopupsBody(cashTopups)), { count: '2', amount: '₹700.50' });
    assert.deepEqual(section(cashTopupsBody(cashTopups), 'day'), [['2026-12-27', '₹700.50', '2 top-ups']]);
    assert.deepEqual(kpis(returnsBody(returns)), { total: '3', refunded: '₹99.90' });
    assert.deepEqual(section(returnsBody(returns), 'status'), [['New', '2', undefined], ['Refunded', '1', undefined]]);
  });

  it('revenue and expenses, by group and payment method', () => {
    assert.deepEqual(kpis(revenueBody(revenue)), { total: '₹2,100', count: '2' });
    assert.deepEqual(section(revenueBody(revenue), 'group'), [['Online', '₹2,100', '2 transactions']]);
    assert.deepEqual(section(expensesBody(expenses), 'group'), [['Transport', '₹250.75', '1 expenses']]);
    assert.equal(section(expensesBody(expenses), 'payment')?.[0]?.[1], '₹250.75');
    assert.equal(expensesBody({ ...expenses, summary: { count: 0, total: '0.00' } }).hasData, false);
  });
});

describe('hub figures and summary', () => {
  const all = { sales, inventory, receiving, customers, cashTopups, revenue, expenses, returns };

  it('one tile per permitted report, in the mobile order', () => {
    const tiles = hubKpis(all, () => true);
    assert.deepEqual(tiles.map((k) => [k.id, k.value]), [
      ['sales', '₹1,25,000.55'],
      ['inventory', '1,200.3 kg'],
      ['receiving', '12'],
      ['customers', '4'],
      ['cashTopups', '₹700.50'],
      ['revenue', '₹2,100'],
      ['expenses', '₹250.75'],
      ['returns', '3'],
    ]);
    assert.deepEqual(hubKpis(all, (p) => p === 'returns').map((k) => k.id), ['returns']);
  });

  it('a permitted report that did not load is a dash', () => {
    assert.deepEqual(hubKpis({}, (p) => p === 'sales').map((k) => k.value), ['—']);
  });

  it('the summary holds only what has loaded, without customers', () => {
    const sections = summarySections(all);
    assert.deepEqual(sections.map((s) => s.id), ['sales', 'stock', 'finance', 'cashReturns']);
    assert.equal(sections[0]?.items[0]?.meta, '3 orders · Avg ₹41,666.85');
    assert.deepEqual(sections[3]?.items.map((i) => i.value), ['₹700.50', '₹99.90']);
    assert.deepEqual(summarySections({ receiving }).map((s) => [s.id, s.items.length]), [['stock', 1]]);
  });
});
