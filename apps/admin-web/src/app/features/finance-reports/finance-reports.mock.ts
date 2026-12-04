/**
 * MOCK DATA for Profit & Loss (designs 32 / 67), Sales Income & Revenue (36) and Revenue (68) — the
 * only file that holds it. finance-reports.service.ts is its only importer (plus the unit test that
 * pins it to the designs); reconnecting to the API replaces that one use.
 *
 * Values marked "drawn" are copied from the design images. Where a design's own numbers do not add
 * up, the drawn value is kept as the "stated" figure shown on the unfiltered screen, and the
 * discrepancy is pinned by a test (test/finance-reports.logic.test.ts) rather than silently fixed:
 *
 * - 32: the Total Revenue KPI tile reads ₹1,84,500 (the Revenue screen's figure, 68) while 67 and
 *   the statement read ₹12,85,000; ₹12,85,000 is used on both tabs (it is what the 24.5% margin uses).
 * - 32: Total Revenue ₹12,85,000 ≠ Sales ₹12,85,000 + Other income ₹25,000. The statement's Gross
 *   Profit ₹5,50,000 (and so Net ₹3,15,000) follows from the true total ₹13,10,000, while the KPI
 *   tiles' Gross Profit ₹5,25,000 follows from ₹12,85,000 yet shows the same Net ₹3,15,000.
 * - 32: Previous Month ₹2,48,000 with "+26.6%" — ₹12,85,000 vs ₹2,48,000 is +418.1%.
 * - 67: every row is internally consistent, but the drawn Total row is not the column sums except
 *   Other Income (₹76,000) and Other Expenses (₹52,000).
 * - 36: the KPI tiles cannot come from the 24 sales (discounts ₹0.00 although SO-0008 has ₹1,560 off;
 *   pending ₹15,860 although the first page alone pends ₹22,360); "4 channels" predates BR-85's
 *   Direct channel, and five channels are drawn.
 * - 68: the KPI tiles do not match the rows (the ten drawn rows of "today" already sum to ₹26,900).
 */
import {
  computePnl,
  inr,
  type PnlStatement,
  type PnlWarehouseRow,
  type RevenueChannel,
  type RevenueMethod,
  type RevenueRow,
  type SaleRow,
  type SaleStatus,
  type SalesChannel,
  type SalesKpis,
  type RevenueKpis,
  type TrendPoint,
} from './finance-reports.logic';

// ---------------------------------------------------------------------------
// Profit & Loss
// ---------------------------------------------------------------------------

/** Drawn statement of 32 (This Month, All Warehouses). */
export const STATED_STATEMENT: PnlStatement = {
  salesRevenue: inr(1_285_000),
  otherIncome: inr(25_000),
  totalRevenue: inr(1_285_000),
  cogs: inr(760_000),
  grossProfit: inr(550_000),
  operatingExpenses: inr(210_000),
  otherExpenses: inr(25_000),
  netProfit: inr(315_000),
};

/** Drawn KPI tiles of 67 (32 differs only on Total Revenue, see the header). */
export const STATED_KPIS = {
  totalRevenue: inr(1_285_000),
  cogs: inr(760_000),
  grossProfit: inr(525_000),
  operatingExpenses: inr(210_000),
  netProfit: inr(315_000),
  marginTenths: 245,
} as const;

/** Drawn Period Comparison card of 32. */
export const STATED_COMPARISON = {
  current: inr(1_285_000),
  previous: inr(248_000),
  changeTenths: 266,
} as const;

function row(
  id: string,
  zone: string,
  warehouse: string,
  sales: number,
  other: number,
  cogs: number,
  opex: number,
  otherExp: number,
): PnlWarehouseRow {
  return {
    id,
    zone,
    warehouse,
    ...computePnl({
      salesRevenue: inr(sales),
      otherIncome: inr(other),
      cogs: inr(cogs),
      operatingExpenses: inr(opex),
      otherExpenses: inr(otherExp),
    }),
  };
}

/**
 * The ten drawn rows of 67. Total, gross and net are computed from the drawn inputs and equal the
 * drawn values on every row. The design prints the zone of rows 4 and 9 as "Gudalar Zone", a typo
 * of the Gudalur warehouse beside it; it is spelled Gudalur here.
 */
export const PNL_ROWS: readonly PnlWarehouseRow[] = [
  row('wh-main-ooty', 'Ooty Zone', 'Main Warehouse – Ooty', 260_000, 20_000, 160_000, 45_000, 15_000),
  row('wh-coonoor', 'Coonoor Zone', 'Coonoor Warehouse', 185_000, 15_000, 120_000, 32_000, 8_000),
  row('wh-kotagiri', 'Kotagiri Zone', 'Kotagiri Warehouse', 140_000, 10_000, 90_000, 25_000, 5_000),
  row('wh-gudalur', 'Gudalur Zone', 'Gudalur Warehouse', 110_000, 8_000, 70_000, 18_000, 6_000),
  row('wh-ooty-sub-1', 'Ooty Zone', 'Ooty Sub Warehouse – 1', 95_000, 5_000, 60_000, 16_000, 4_000),
  row('wh-ooty-sub-2', 'Ooty Zone', 'Ooty Sub Warehouse – 2', 85_000, 5_000, 55_000, 14_000, 4_000),
  row('wh-wellington', 'Coonoor Zone', 'Wellington Sub Warehouse', 70_000, 5_000, 45_000, 12_000, 3_000),
  row('wh-aravenu', 'Kotagiri Zone', 'Aravenu Sub Warehouse', 65_000, 3_000, 42_000, 10_000, 3_000),
  row('wh-devarshola', 'Gudalur Zone', 'Devarshola Sub Warehouse', 55_000, 3_000, 36_000, 8_000, 2_000),
  row('wh-kundah', 'Coonoor Zone', 'Kundah Sub Warehouse', 50_000, 2_000, 32_000, 6_000, 2_000),
];

/** Drawn Total row of 67 (not the column sums — see the header). */
export const STATED_PNL_TOTAL: PnlStatement = {
  salesRevenue: inr(1_015_000),
  otherIncome: inr(76_000),
  totalRevenue: inr(1_285_000),
  cogs: inr(760_000),
  grossProfit: inr(525_000),
  operatingExpenses: inr(210_000),
  otherExpenses: inr(52_000),
  netProfit: inr(315_000),
};
export const STATED_PNL_TOTAL_MARGIN_TENTHS = 245;

export type PnlPeriodId = 'this_month' | 'last_month' | 'this_quarter';

export interface PnlPeriod {
  id: PnlPeriodId;
  /** Scale of this period's figures against the drawn month, as an exact ratio. */
  factor: readonly [number, number];
  /** Scale of the period before it (the comparison card's "previous"). */
  previousFactor: readonly [number, number];
}

/** Mock only: the other periods are the drawn month scaled, so the selector really changes figures. */
export const PNL_PERIODS: readonly PnlPeriod[] = [
  { id: 'this_month', factor: [1, 1], previousFactor: [4, 5] },
  { id: 'last_month', factor: [4, 5], previousFactor: [3, 4] },
  { id: 'this_quarter', factor: [27, 10], previousFactor: [12, 5] },
];

/** Monthly figures read off 32's chart (no axis is drawn, so the magnitudes are estimates). */
export const TREND: readonly TrendPoint[] = [
  { label: 'Apr', revenue: inr(740_000), expenses: inr(390_000) },
  { label: 'May', revenue: inr(840_000), expenses: inr(430_000) },
  { label: 'Jun', revenue: inr(830_000), expenses: inr(460_000) },
  { label: 'Jul', revenue: inr(970_000), expenses: inr(490_000) },
  { label: 'Aug', revenue: inr(1_010_000), expenses: inr(540_000) },
  { label: 'Sep', revenue: inr(1_340_000), expenses: inr(630_000) },
  { label: 'Oct', revenue: inr(1_285_000), expenses: inr(590_000) },
];

// ---------------------------------------------------------------------------
// Sales Income & Revenue (36)
// ---------------------------------------------------------------------------

export interface MockWarehouse {
  id: string;
  name: string;
}

export const SALES_WAREHOUSES: readonly MockWarehouse[] = [
  { id: 'wh-main-ooty', name: 'Main Warehouse, Ooty' },
  { id: 'wh-coonoor', name: 'Coonoor Warehouse' },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse' },
  { id: 'wh-gudalur', name: 'Gudalur Warehouse' },
];

function wh(id: string): string {
  return SALES_WAREHOUSES.find((w) => w.id === id)?.name ?? id;
}

function sale(
  id: string,
  customer: string,
  customerType: string,
  channel: SalesChannel,
  warehouseId: string,
  date: string,
  amounts: { gross: number; discount?: number; refund?: number; collected: number; pending?: number },
  status: SaleStatus,
  invoiceNo: string | null,
  tax: number | null,
): SaleRow {
  return {
    id,
    customer,
    customerType,
    channel,
    warehouseId,
    warehouse: wh(warehouseId),
    date,
    gross: inr(amounts.gross),
    discount: inr(amounts.discount ?? 0),
    refund: inr(amounts.refund ?? 0),
    collected: inr(amounts.collected),
    pending: inr(amounts.pending ?? 0),
    status,
    invoiceNo,
    tax: tax === null ? null : inr(tax),
  };
}

/** Rows 1–10 are 36 as drawn (in its order); 11–24 are demo rows so paging and filters work. */
export const SALES: readonly SaleRow[] = [
  sale('SO-0013', 'Nilgiri Fresh Traders', 'B2B Client', 'B2B', 'wh-main-ooty', '2026-10-28', { gross: 12_560, collected: 12_560 }, 'COLLECTED', 'INV-0001', 0),
  sale('SO-0011', 'Demo Customer E', 'Retail Customer', 'ONLINE', 'wh-main-ooty', '2026-10-27', { gross: 280, refund: 280, collected: 0 }, 'REFUND_FAILED', null, null),
  sale('SO-0012', 'Green Leaf Restaurants', 'HORECA Partner', 'HORECA', 'wh-coonoor', '2026-10-26', { gross: 28_400, collected: 28_400 }, 'COLLECTED', 'INV-0002', 1_420),
  sale('SO-0010', 'Kumar Farm Foods', 'Distributor', 'MARKET', 'wh-kotagiri', '2026-10-24', { gross: 18_750, collected: 2_890, pending: 15_860 }, 'PENDING', 'INV-0003', 960),
  sale('SO-0009', 'Healthy Greens Stores', 'Retail Customer', 'DIRECT', 'wh-main-ooty', '2026-10-22', { gross: 6_300, collected: 6_300 }, 'COLLECTED', 'INV-0004', 300),
  sale('SO-0008', 'Ooty Organic Mart', 'Retail Customer', 'ONLINE', 'wh-coonoor', '2026-10-21', { gross: 4_950, discount: 1_560, collected: 3_390 }, 'COLLECTED', 'INV-0005', 180),
  sale('SO-0007', 'Blue Hills Cafeteria', 'HORECA Partner', 'B2B', 'wh-main-ooty', '2026-10-19', { gross: 32_000, collected: 32_000 }, 'COLLECTED', 'INV-0006', 1_600),
  sale('SO-0006', 'Coonoor Fresh & More', 'Retail Customer', 'DIRECT', 'wh-coonoor', '2026-10-17', { gross: 7_280, collected: 0, pending: 7_280 }, 'FAILED', 'INV-0007', 350),
  sale('SO-0005', 'Karthik Vegetables', 'Retail Customer', 'MARKET', 'wh-kotagiri', '2026-10-15', { gross: 15_600, collected: 15_600 }, 'COLLECTED', 'INV-0008', 780),
  sale('SO-0004', 'Eco Foods Traders', 'Distributor', 'B2B', 'wh-main-ooty', '2026-10-14', { gross: 25_400, collected: 18_900, pending: 6_500 }, 'PENDING', 'INV-0009', 1_270),
  sale('SO-0024', 'Hilltop Bakery', 'HORECA Partner', 'HORECA', 'wh-gudalur', '2026-09-29', { gross: 9_800, collected: 9_800 }, 'COLLECTED', 'INV-0010', 490),
  sale('SO-0023', 'Demo Customer F', 'Retail Customer', 'ONLINE', 'wh-coonoor', '2026-09-27', { gross: 1_240, collected: 1_240 }, 'COLLECTED', 'INV-0011', 60),
  sale('SO-0022', 'Mountain Mart', 'Distributor', 'B2B', 'wh-kotagiri', '2026-09-25', { gross: 21_300, collected: 21_300 }, 'COLLECTED', 'INV-0012', 1_065),
  sale('SO-0021', 'Lakshmi Stores', 'Retail Customer', 'MARKET', 'wh-gudalur', '2026-09-23', { gross: 3_450, collected: 3_450 }, 'COLLECTED', 'INV-0013', 170),
  sale('SO-0020', 'Demo Customer G', 'Retail Customer', 'DIRECT', 'wh-main-ooty', '2026-09-21', { gross: 860, collected: 860 }, 'COLLECTED', 'INV-0014', 40),
  sale('SO-0019', 'Tea Valley Resort', 'HORECA Partner', 'HORECA', 'wh-coonoor', '2026-09-18', { gross: 14_200, collected: 10_000, pending: 4_200 }, 'PENDING', 'INV-0015', 710),
  sale('SO-0018', 'Green Basket', 'Retail Customer', 'ONLINE', 'wh-main-ooty', '2026-09-16', { gross: 2_150, discount: 150, collected: 2_000 }, 'COLLECTED', 'INV-0016', 100),
  sale('SO-0017', 'Kotagiri Fresh Hub', 'Distributor', 'MARKET', 'wh-kotagiri', '2026-09-13', { gross: 6_900, collected: 6_900 }, 'COLLECTED', 'INV-0017', 345),
  sale('SO-0016', 'Demo Customer H', 'Retail Customer', 'ONLINE', 'wh-gudalur', '2026-09-10', { gross: 1_560, refund: 1_560, collected: 0 }, 'REFUND_FAILED', null, null),
  sale('SO-0015', 'Sunrise Traders', 'B2B Client', 'B2B', 'wh-main-ooty', '2026-09-07', { gross: 18_400, collected: 18_400 }, 'COLLECTED', 'INV-0018', 920),
  sale('SO-0014', 'Demo Customer I', 'Retail Customer', 'DIRECT', 'wh-kotagiri', '2026-09-04', { gross: 2_900, collected: 0, pending: 2_900 }, 'FAILED', 'INV-0019', 140),
  sale('SO-0003', 'Nilgiri Fresh Traders', 'B2B Client', 'B2B', 'wh-main-ooty', '2026-08-28', { gross: 16_800, collected: 16_800 }, 'COLLECTED', 'INV-0020', 840),
  sale('SO-0002', 'Demo Customer J', 'Retail Customer', 'ONLINE', 'wh-coonoor', '2026-08-20', { gross: 740, collected: 740 }, 'COLLECTED', 'INV-0021', 35),
  sale('SO-0001', 'Green Leaf Restaurants', 'HORECA Partner', 'HORECA', 'wh-coonoor', '2026-08-12', { gross: 11_600, collected: 11_600 }, 'COLLECTED', 'INV-0022', 580),
];

/** Drawn KPI tiles and count line of 36 (shown while no filter is applied). */
export const STATED_SALES_KPIS: SalesKpis = {
  gross: inr(214_600),
  discount: 0,
  refund: inr(1_840),
  collected: inr(196_900),
  pending: inr(15_860),
  failed: inr(1_840),
  count: 24,
  channels: 4,
};

/** The Date Range select's months (the mock's sales fall in these). */
export const SALES_MONTHS: readonly string[] = ['2026-10', '2026-09', '2026-08'];

// ---------------------------------------------------------------------------
// Revenue (68)
// ---------------------------------------------------------------------------

/** The mock's "today" (Asia/Kolkata): the drawn rows are all 30 Sep 2026. */
export const REVENUE_TODAY = '2026-09-30';
export const REVENUE_DEFAULT_WAREHOUSE = 'wh-coonoor';

export const REVENUE_WAREHOUSES: readonly MockWarehouse[] = [
  { id: 'wh-coonoor', name: 'Coonoor Warehouse' },
  { id: 'wh-main-ooty', name: 'Main Warehouse – Ooty' },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse' },
  { id: 'wh-gudalur', name: 'Gudalur Warehouse' },
];

/** Drawn KPI tiles of 68 (Coonoor Warehouse). */
export const STATED_REVENUE_KPIS: RevenueKpis = {
  total: inr(184_500),
  today: inr(24_850),
  online: inr(12_400),
  market: inr(9_850),
};

function rev(id: string, orderNo: number, customer: string, channel: RevenueChannel, amount: number, method: RevenueMethod, at: string, warehouseId = 'wh-coonoor'): RevenueRow {
  return { id, orderId: `ORD-${orderNo}`, customer, channel, amount: inr(amount), method, at, status: 'COMPLETED', warehouseId };
}

const DRAWN_REVENUE: readonly RevenueRow[] = [
  rev('REV-0010', 10843, 'Ravi Kumar', 'ONLINE', 3_200, 'UPI', '2026-09-30T16:12'),
  rev('REV-0009', 10842, 'Anitha S', 'MARKET', 2_850, 'CASH', '2026-09-30T15:50'),
  rev('REV-0008', 10841, 'Suresh B', 'DIRECT', 1_900, 'CASH', '2026-09-30T15:20'),
  rev('REV-0007', 10840, 'Divya M', 'ONLINE', 2_400, 'UPI', '2026-09-30T14:45'),
  rev('REV-0006', 10839, 'Karthik M', 'MARKET', 1_750, 'CASH', '2026-09-30T13:30'),
  rev('REV-0005', 10838, 'Meena R', 'ONLINE', 3_850, 'UPI', '2026-09-30T12:50'),
  rev('REV-0004', 10837, 'Vignesh P', 'DIRECT', 2_100, 'CASH', '2026-09-30T11:35'),
  rev('REV-0003', 10836, 'Priya Nair', 'ONLINE', 4_200, 'UPI', '2026-09-30T11:20'),
  rev('REV-0002', 10835, 'Arun Kumar', 'MARKET', 2_700, 'CASH', '2026-09-30T10:40'),
  rev('REV-0001', 10834, 'Lakshmi S', 'ONLINE', 1_950, 'UPI', '2026-09-30T09:55'),
];

const NAMES = ['Kavya R', 'Mohan K', 'Sathya P', 'Deepa N', 'Ganesh V', 'Revathi L', 'Bala S', 'Nisha T'] as const;
const AMOUNTS = [1_200, 2_450, 980, 3_100, 1_675, 2_200, 860, 1_430, 2_760] as const;
const CHANNELS: readonly RevenueChannel[] = ['ONLINE', 'MARKET', 'DIRECT', 'ONLINE'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Deterministic demo rows: 32 more Coonoor completions earlier today (42 in all, as drawn). */
function generatedToday(): RevenueRow[] {
  const out: RevenueRow[] = [];
  for (let i = 0; i < 32; i++) {
    const minutes = 9 * 60 + 50 - (i + 1) * 7;
    const channel = CHANNELS[i % CHANNELS.length] ?? 'ONLINE';
    out.push(
      rev(
        `REV-${String(11 + i).padStart(4, '0')}`,
        10833 - i,
        NAMES[i % NAMES.length] ?? 'Demo Customer',
        channel,
        AMOUNTS[i % AMOUNTS.length] ?? 1_000,
        channel === 'ONLINE' ? 'UPI' : i % 3 === 0 ? 'UPI' : 'CASH',
        `${REVENUE_TODAY}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
      ),
    );
  }
  return out;
}

/** Earlier this month at Coonoor, and the other warehouses (so the selector has something to show). */
function generatedOther(): RevenueRow[] {
  const out: RevenueRow[] = [];
  const warehouses = ['wh-coonoor', 'wh-main-ooty', 'wh-kotagiri', 'wh-gudalur'] as const;
  for (let i = 0; i < 48; i++) {
    const warehouseId = warehouses[i % warehouses.length] ?? 'wh-coonoor';
    const day = warehouseId === 'wh-coonoor' ? 29 - (i % 20) : 30 - (i % 12);
    const channel = CHANNELS[(i + 1) % CHANNELS.length] ?? 'ONLINE';
    out.push(
      rev(
        `REV-${String(100 + i).padStart(4, '0')}`,
        10700 + i,
        NAMES[(i + 3) % NAMES.length] ?? 'Demo Customer',
        channel,
        AMOUNTS[(i + 2) % AMOUNTS.length] ?? 1_000,
        channel === 'ONLINE' ? 'UPI' : 'CASH',
        `2026-09-${pad(day)}T${pad(10 + (i % 8))}:${pad((i * 13) % 60)}`,
        warehouseId,
      ),
    );
  }
  return out;
}

export const REVENUE: readonly RevenueRow[] = [...DRAWN_REVENUE, ...generatedToday(), ...generatedOther()];
