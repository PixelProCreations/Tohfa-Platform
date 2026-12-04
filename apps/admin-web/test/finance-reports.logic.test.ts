/**
 * Pure logic behind Profit & Loss (designs 32 / 67), Sales Income & Revenue (36) and Revenue (68).
 * Run with `pnpm test:unit`. Money is integer paise; the mock is pinned to the designs here, including
 * the places where a design's own arithmetic does not add up.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_PNL_FILTER,
  EMPTY_SALE_FILTER,
  buildCsv,
  changeTenths,
  clampPage,
  computePnl,
  csvCell,
  csvMoney,
  filterPnlRows,
  filterRevenue,
  filterSales,
  formatDay,
  formatDayTime,
  formatInr,
  formatInrDeduction,
  formatInrExact,
  formatTenths,
  inr,
  isDefaultSaleFilter,
  niceMax,
  pageBounds,
  paginate,
  pnlDiscrepancies,
  profitMarginTenths,
  ratioTenths,
  revenueKpis,
  salesKpis,
  scalePaise,
  sumPaise,
  sumPnlRows,
  trendGeometry,
} from '../src/app/features/finance-reports/finance-reports.logic';
import {
  PNL_ROWS,
  REVENUE,
  REVENUE_TODAY,
  SALES,
  STATED_COMPARISON,
  STATED_PNL_TOTAL,
  STATED_STATEMENT,
  TREND,
} from '../src/app/features/finance-reports/finance-reports.mock';

describe('money display', () => {
  it('formats paise with Indian grouping, dropping zero paise', () => {
    assert.equal(formatInr(inr(1_285_000)), '₹12,85,000');
    assert.equal(formatInr(28_050), '₹280.50');
    assert.equal(formatInrExact(inr(214_600)), '₹2,14,600.00');
    assert.equal(formatInrDeduction(inr(760_000)), '(₹7,60,000)');
  });

  it('BR-63a: money sums are exact (0.10 + 0.20 = 0.30)', () => {
    assert.equal(sumPaise([10, 20]), 30);
    assert.equal(csvMoney(sumPaise([10, 20])), '0.30');
  });

  it('rejects a non-integer rupee amount in mock data', () => {
    assert.throws(() => inr(10.5));
  });

  it('scales by an exact ratio, rounding half-up to the step', () => {
    assert.equal(scalePaise(inr(1_285_000), 4, 5, inr(1_000)), inr(1_028_000));
    assert.equal(scalePaise(150, 1, 1, 100), 200);
    assert.equal(scalePaise(100, 1, 0), 0);
  });
});

describe('P&L arithmetic', () => {
  it('computes total revenue, gross and net profit in integer paise', () => {
    const s = computePnl({ salesRevenue: inr(280_000 - 20_000), otherIncome: inr(20_000), cogs: inr(160_000), operatingExpenses: inr(45_000), otherExpenses: inr(15_000) });
    assert.equal(s.totalRevenue, inr(280_000));
    assert.equal(s.grossProfit, inr(120_000));
    assert.equal(s.netProfit, inr(60_000));
    assert.equal(formatTenths(profitMarginTenths(s)), '21.4%');
  });

  it('margin and change are tenths of a percent, null on a zero base', () => {
    assert.equal(ratioTenths(inr(315_000), inr(1_285_000)), 245);
    assert.equal(changeTenths(inr(1_285_000), inr(1_015_000)), 266);
    assert.equal(changeTenths(1, 0), null);
    assert.equal(formatTenths(266, true), '+26.6%');
    assert.equal(formatTenths(-55, true), '-5.5%');
    assert.equal(formatTenths(null), '—');
  });

  it('every drawn row of design 67 is internally consistent', () => {
    const margins = PNL_ROWS.map((r) => formatTenths(profitMarginTenths(r)));
    assert.deepEqual(margins, ['21.4%', '20.0%', '20.0%', '20.3%', '20.0%', '18.9%', '20.0%', '19.1%', '20.7%', '23.1%']);
    assert.deepEqual(PNL_ROWS.map((r) => r.netProfit / 100), [60_000, 40_000, 30_000, 24_000, 20_000, 17_000, 15_000, 13_000, 12_000, 12_000]);
    for (const r of PNL_ROWS) assert.deepEqual(pnlDiscrepancies(r), []);
  });

  it('design discrepancy: 67 Total row is not the column sums (except other income / other expenses)', () => {
    const sums = sumPnlRows(PNL_ROWS);
    assert.equal(sums.otherIncome, STATED_PNL_TOTAL.otherIncome);
    assert.equal(sums.otherExpenses, STATED_PNL_TOTAL.otherExpenses);
    assert.equal(sums.salesRevenue, inr(1_115_000));
    assert.notEqual(sums.salesRevenue, STATED_PNL_TOTAL.salesRevenue);
    assert.equal(sums.netProfit, inr(243_000));
    assert.notEqual(sums.netProfit, STATED_PNL_TOTAL.netProfit);
  });

  it('design discrepancy: 32 statement Total Revenue omits other income; gross and net follow the true total', () => {
    assert.deepEqual(pnlDiscrepancies(STATED_STATEMENT), ['totalRevenue']);
    const computed = computePnl(STATED_STATEMENT);
    assert.equal(computed.totalRevenue, inr(1_310_000));
    assert.equal(computed.grossProfit, STATED_STATEMENT.grossProfit);
    // Net 3,15,000 follows from the drawn gross 5,50,000, not from the KPI tile's 5,25,000.
    assert.equal(STATED_STATEMENT.grossProfit - STATED_STATEMENT.operatingExpenses - STATED_STATEMENT.otherExpenses, STATED_STATEMENT.netProfit);
  });

  it('design discrepancy: 32 period comparison +26.6% does not follow from 12,85,000 vs 2,48,000', () => {
    assert.equal(formatTenths(changeTenths(STATED_COMPARISON.current, STATED_COMPARISON.previous), true), '+418.1%');
    assert.equal(STATED_COMPARISON.changeTenths, 266);
  });

  it('filters zone / warehouse rows by search, zone and warehouse', () => {
    assert.equal(filterPnlRows(PNL_ROWS, EMPTY_PNL_FILTER).length, 10);
    assert.equal(filterPnlRows(PNL_ROWS, { ...EMPTY_PNL_FILTER, zone: 'Coonoor Zone' }).length, 3);
    assert.deepEqual(filterPnlRows(PNL_ROWS, { ...EMPTY_PNL_FILTER, query: 'kundah' }).map((r) => r.id), ['wh-kundah']);
    assert.deepEqual(filterPnlRows(PNL_ROWS, { ...EMPTY_PNL_FILTER, query: 'ooty zone' }).length, 3);
    assert.equal(filterPnlRows(PNL_ROWS, { ...EMPTY_PNL_FILTER, warehouseId: 'wh-coonoor', zone: 'Ooty Zone' }).length, 0);
  });
});

describe('trend chart geometry', () => {
  it('uses one nice y-scale for both series', () => {
    assert.equal(niceMax(1_340_000), 2_000_000);
    assert.equal(niceMax(240), 250);
    const g = trendGeometry(TREND, { width: 520, height: 200, padTop: 10, padBottom: 30, padX: 10 });
    assert.equal(g.xs.length, 7);
    assert.equal(g.xs[0], 10);
    assert.equal(g.xs[6], 510);
    assert.equal(g.baseline, 170);
    assert.ok(g.revenueLine.startsWith('M10,'));
    assert.ok(g.revenueArea.endsWith('Z'));
    // Revenue sits above expenses every month (smaller y is higher on screen).
    g.revenueYs.forEach((y, i) => assert.ok(y < (g.expenseYs[i] ?? 0)));
  });
});

describe('sales income', () => {
  it('pins the 24 sales and the first page order of design 36', () => {
    assert.equal(SALES.length, 24);
    assert.deepEqual(SALES.slice(0, 10).map((s) => s.id), ['SO-0013', 'SO-0011', 'SO-0012', 'SO-0010', 'SO-0009', 'SO-0008', 'SO-0007', 'SO-0006', 'SO-0005', 'SO-0004']);
    for (const s of SALES) assert.equal(s.gross - s.discount, s.collected + s.pending + (s.status === 'REFUND_FAILED' ? s.refund : 0), s.id);
  });

  it('BR-15: counts the distinct channels of the filtered sales (five since BR-85 added Direct)', () => {
    assert.equal(salesKpis(SALES).channels, 5);
    assert.equal(salesKpis(filterSales(SALES, { ...EMPTY_SALE_FILTER, channel: 'B2B' })).channels, 1);
  });

  it('computes the KPI tiles of a filtered set in exact paise', () => {
    const k = salesKpis(filterSales(SALES, { ...EMPTY_SALE_FILTER, warehouseId: 'wh-coonoor', month: '2026-10' }));
    assert.equal(k.count, 3);
    assert.equal(k.gross, inr(28_400 + 4_950 + 7_280));
    assert.equal(k.discount, inr(1_560));
    assert.equal(k.failed, inr(7_280));
  });

  it('filters by search over id, customer and invoice, and by status', () => {
    assert.deepEqual(filterSales(SALES, { ...EMPTY_SALE_FILTER, query: 'inv-0005' }).map((s) => s.id), ['SO-0008']);
    assert.equal(filterSales(SALES, { ...EMPTY_SALE_FILTER, query: 'green leaf' }).length, 2);
    assert.equal(filterSales(SALES, { ...EMPTY_SALE_FILTER, status: 'REFUND_FAILED' }).length, 2);
    assert.ok(isDefaultSaleFilter(EMPTY_SALE_FILTER));
    assert.ok(!isDefaultSaleFilter({ ...EMPTY_SALE_FILTER, query: ' x ' }));
  });
});

describe('revenue', () => {
  const base = { tab: 'all', query: '', method: '', warehouseId: 'wh-coonoor', period: 'today' } as const;

  it('shows 42 Coonoor records today, newest first, as design 68 draws', () => {
    const rows = filterRevenue(REVENUE, base, REVENUE_TODAY);
    assert.equal(rows.length, 42);
    assert.deepEqual(rows.slice(0, 10).map((r) => r.id), ['REV-0010', 'REV-0009', 'REV-0008', 'REV-0007', 'REV-0006', 'REV-0005', 'REV-0004', 'REV-0003', 'REV-0002', 'REV-0001']);
  });

  it('pills select channels: Orders = online, Direct Sales = direct, Other = market', () => {
    const online = filterRevenue(REVENUE, { ...base, tab: 'orders' }, REVENUE_TODAY);
    assert.ok(online.length > 0 && online.every((r) => r.channel === 'ONLINE'));
    assert.ok(filterRevenue(REVENUE, { ...base, tab: 'other' }, REVENUE_TODAY).every((r) => r.channel === 'MARKET'));
    assert.deepEqual(filterRevenue(REVENUE, { ...base, query: 'ord-10838' }, REVENUE_TODAY).map((r) => r.id), ['REV-0005']);
    assert.ok(filterRevenue(REVENUE, { ...base, method: 'CASH' }, REVENUE_TODAY).every((r) => r.method === 'CASH'));
    assert.ok(filterRevenue(REVENUE, { ...base, period: 'month' }, REVENUE_TODAY).length > 42);
  });

  it('computes month-to-date and today KPIs for a warehouse', () => {
    const k = revenueKpis(REVENUE, 'wh-coonoor', REVENUE_TODAY);
    const today = filterRevenue(REVENUE, base, REVENUE_TODAY);
    assert.equal(k.today, sumPaise(today.map((r) => r.amount)));
    assert.ok(k.total > k.today);
    assert.equal(k.online + k.market + sumPaise(today.filter((r) => r.channel === 'DIRECT').map((r) => r.amount)), k.today);
  });
});

describe('CSV export', () => {
  it('BR-76: quote-prefixes cells that start a formula and quotes per RFC 4180', () => {
    assert.equal(csvCell('=SUM(A1)'), `"'=SUM(A1)"`);
    assert.equal(csvCell('+91'), `"'+91"`);
    assert.equal(csvCell('-5'), `"'-5"`);
    assert.equal(csvCell('@x'), `"'@x"`);
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('plain'), 'plain');
  });

  it('BR-76: money is a 2-decimal string, lines end CRLF, header-only is header + CRLF', () => {
    assert.equal(buildCsv(['A', 'B'], []), 'A,B\r\n');
    assert.equal(buildCsv(['Id', 'Amount'], [['REV-0010', csvMoney(inr(3_200))]]), 'Id,Amount\r\nREV-0010,3200.00\r\n');
  });
});

describe('paging and dates', () => {
  it('pages, clamps and reports bounds', () => {
    const rows = Array.from({ length: 42 }, (_, i) => i);
    assert.deepEqual(paginate(rows, 5, 10), [40, 41]);
    assert.equal(clampPage(9, 42, 10), 5);
    assert.equal(clampPage(0, 0, 10), 1);
    assert.deepEqual(pageBounds(1, 10, 42), { first: 1, last: 10 });
    assert.deepEqual(pageBounds(1, 10, 0), { first: 0, last: 0 });
  });

  it('formats days and 12-hour times as the designs print them', () => {
    assert.equal(formatDay('2026-09-25'), '25 Sep 2026');
    assert.equal(formatDayTime('2026-09-30T16:12'), '30 Sep 2026, 04:12 PM');
    assert.equal(formatDayTime('2026-09-30T00:05'), '30 Sep 2026, 12:05 AM');
    assert.equal(formatDayTime('2026-09-30T12:50'), '30 Sep 2026, 12:50 PM');
  });
});
