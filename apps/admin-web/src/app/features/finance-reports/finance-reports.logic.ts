/**
 * Pure logic behind Accounts & Finance → Profit & Loss (designs 32 / 67), Sales Income & Revenue (36)
 * and Revenue (68). No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/finance-reports.logic.test.ts).
 *
 * Money is integer paise throughout (root CLAUDE.md §2.2); the only conversions are
 * `fromPaise` / `format` from @tohfa/shared-types at the display and CSV edges. Percentages are
 * ratios, not money, and are carried as integer tenths of a percent (245 = 24.5%).
 *
 * Filtering here is user convenience only: what a role may see is decided server-side (BR-63).
 */
import { format, fromPaise, type Paise } from '@tohfa/shared-types';

// ---------------------------------------------------------------------------
// Money display
// ---------------------------------------------------------------------------

/** Whole rupees to paise, for mock data written the way the designs print it. */
export function inr(rupees: number): Paise {
  if (!Number.isSafeInteger(rupees)) throw new Error(`whole rupees expected, received ${String(rupees)}`);
  return rupees * 100;
}

/** `₹12,85,000` — Indian grouping, paise dropped when they are zero (the P&L / Revenue designs). */
export function formatInr(paise: Paise): string {
  const full = format(fromPaise(paise));
  return full.endsWith('.00') ? full.slice(0, -3) : full;
}

/** `₹2,14,600.00` — always two decimals (the Sales Income design). */
export function formatInrExact(paise: Paise): string {
  return format(fromPaise(paise));
}

/** `(₹7,60,000)` — a deduction line in the P&L statement. */
export function formatInrDeduction(paise: Paise): string {
  return `(${formatInr(Math.abs(paise))})`;
}

/** Exact paise sum (BR-63a: 0.10 + 0.20 is 0.30, never 0.30000000000000004). */
export function sumPaise(values: readonly Paise[]): Paise {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Scale an amount by an exact ratio and round half-up to whole `step` paise. Used to derive the
 * mock's other periods and per-warehouse trend shares from the drawn figures.
 */
export function scalePaise(paise: Paise, numerator: number, denominator: number, step: Paise = 100): Paise {
  if (denominator === 0) return 0;
  const raw = (paise * numerator) / denominator / step;
  const rounded = raw < 0 ? -Math.round(-raw) : Math.round(raw);
  return rounded * step;
}

// ---------------------------------------------------------------------------
// Percentages (tenths of a percent)
// ---------------------------------------------------------------------------

/** `part / whole` as tenths of a percent, half-up; null when the whole is zero. */
export function ratioTenths(part: Paise, whole: Paise): number | null {
  if (whole === 0) return null;
  const raw = (part * 1000) / whole;
  return raw < 0 ? -Math.round(-raw) : Math.round(raw);
}

/** Period-over-period change as tenths of a percent; null when the previous period is zero. */
export function changeTenths(current: Paise, previous: Paise): number | null {
  if (previous === 0) return null;
  return ratioTenths(current - previous, Math.abs(previous));
}

/** `24.5%`; `+26.6%` with `signed`. */
export function formatTenths(tenths: number | null, signed = false, empty = '—'): string {
  if (tenths === null) return empty;
  const sign = tenths < 0 ? '-' : signed && tenths > 0 ? '+' : '';
  const abs = Math.abs(tenths);
  return `${sign}${Math.trunc(abs / 10)}.${abs % 10}%`;
}

// ---------------------------------------------------------------------------
// Profit & Loss arithmetic
// ---------------------------------------------------------------------------

/** The inputs of a P&L statement, all paise. */
export type PnlInputs = {
  salesRevenue: Paise;
  otherIncome: Paise;
  cogs: Paise;
  operatingExpenses: Paise;
  otherExpenses: Paise;
}

/** A full statement: the inputs plus the derived lines. */
export type PnlStatement = PnlInputs & {
  totalRevenue: Paise;
  grossProfit: Paise;
  netProfit: Paise;
}

/**
 * Total revenue = sales + other income; gross profit = total revenue − COGS;
 * net profit = gross profit − operating − other expenses.
 */
export function computePnl(f: PnlInputs): PnlStatement {
  const totalRevenue = f.salesRevenue + f.otherIncome;
  const grossProfit = totalRevenue - f.cogs;
  return { ...f, totalRevenue, grossProfit, netProfit: grossProfit - f.operatingExpenses - f.otherExpenses };
}

/** Net margin on total revenue, tenths of a percent. */
export function profitMarginTenths(s: Pick<PnlStatement, 'netProfit' | 'totalRevenue'>): number | null {
  return ratioTenths(s.netProfit, s.totalRevenue);
}

/** Lines whose stated (drawn) value differs from what the stated inputs compute to. */
export function pnlDiscrepancies(stated: PnlStatement): Array<keyof PnlStatement> {
  const computed = computePnl(stated);
  const keys: Array<keyof PnlStatement> = ['totalRevenue', 'grossProfit', 'netProfit'];
  return keys.filter((k) => computed[k] !== stated[k]);
}

// ---------------------------------------------------------------------------
// P&L by zone & warehouse (design 67)
// ---------------------------------------------------------------------------

export type PnlWarehouseRow = PnlStatement & {
  id: string;
  zone: string;
  warehouse: string;
}

export interface PnlRowFilter {
  query: string;
  /** '' = all zones. */
  zone: string;
  /** '' = all warehouses. */
  warehouseId: string;
}

export const EMPTY_PNL_FILTER: PnlRowFilter = { query: '', zone: '', warehouseId: '' };

export function filterPnlRows(rows: readonly PnlWarehouseRow[], f: PnlRowFilter): PnlWarehouseRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.zone === '' || r.zone === f.zone) &&
      (f.warehouseId === '' || r.id === f.warehouseId) &&
      (q === '' || r.zone.toLowerCase().includes(q) || r.warehouse.toLowerCase().includes(q)),
  );
}

/** Column sums of a set of rows (each derived line summed, not recomputed). */
export function sumPnlRows(rows: readonly PnlStatement[]): PnlStatement {
  const pick = (k: keyof PnlStatement): Paise => sumPaise(rows.map((r) => r[k]));
  return {
    salesRevenue: pick('salesRevenue'),
    otherIncome: pick('otherIncome'),
    totalRevenue: pick('totalRevenue'),
    cogs: pick('cogs'),
    grossProfit: pick('grossProfit'),
    operatingExpenses: pick('operatingExpenses'),
    otherExpenses: pick('otherExpenses'),
    netProfit: pick('netProfit'),
  };
}

/** Every amount of a statement scaled by `numerator / denominator`, to whole `step` paise. */
export function scaleStatement(s: PnlStatement, numerator: number, denominator: number, step: Paise): PnlStatement {
  const sc = (p: Paise): Paise => scalePaise(p, numerator, denominator, step);
  return computePnl({
    salesRevenue: sc(s.salesRevenue),
    otherIncome: sc(s.otherIncome),
    cogs: sc(s.cogs),
    operatingExpenses: sc(s.operatingExpenses),
    otherExpenses: sc(s.otherExpenses),
  });
}

// ---------------------------------------------------------------------------
// Trend chart geometry (design 32, inline SVG)
// ---------------------------------------------------------------------------

export interface TrendPoint {
  label: string;
  revenue: Paise;
  expenses: Paise;
}

export interface ChartBox {
  width: number;
  height: number;
  padTop: number;
  padBottom: number;
  padX: number;
}

export interface TrendGeometry {
  revenueLine: string;
  revenueArea: string;
  expenseLine: string;
  expenseArea: string;
  xs: number[];
  revenueYs: number[];
  expenseYs: number[];
  gridYs: number[];
  baseline: number;
}

/** A "nice" axis maximum: 1, 2, 2.5 or 5 × a power of ten, at or above `max`. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * power >= max) return m * power;
  }
  return 10 * power;
}

/** SVG paths for the two series on one shared y-axis (never two scales). */
export function trendGeometry(points: readonly TrendPoint[], box: ChartBox, gridLines = 4): TrendGeometry {
  const plotH = box.height - box.padTop - box.padBottom;
  const plotW = box.width - box.padX * 2;
  const baseline = box.padTop + plotH;
  const top = niceMax(Math.max(0, ...points.map((p) => Math.max(p.revenue, p.expenses))));
  const step = points.length > 1 ? plotW / (points.length - 1) : 0;
  const xs = points.map((_, i) => round1(box.padX + i * step));
  const y = (v: Paise): number => round1(baseline - (v / top) * plotH);
  const revenueYs = points.map((p) => y(p.revenue));
  const expenseYs = points.map((p) => y(p.expenses));
  const line = (ys: number[]): string => ys.map((yy, i) => `${i === 0 ? 'M' : 'L'}${xs[i] ?? 0},${yy}`).join(' ');
  const area = (ys: number[]): string =>
    ys.length === 0 ? '' : `${line(ys)} L${xs[xs.length - 1] ?? 0},${baseline} L${xs[0] ?? 0},${baseline} Z`;
  const gridYs: number[] = [];
  for (let i = 0; i <= gridLines; i++) gridYs.push(round1(box.padTop + (plotH * i) / gridLines));
  return {
    revenueLine: line(revenueYs),
    revenueArea: area(revenueYs),
    expenseLine: line(expenseYs),
    expenseArea: area(expenseYs),
    xs,
    revenueYs,
    expenseYs,
    gridYs,
    baseline,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

// ---------------------------------------------------------------------------
// Sales Income & Revenue (design 36)
// ---------------------------------------------------------------------------

/** BR-15 as amended by BR-85: Online, Market, Horeca, B2B and Direct. */
export type SalesChannel = 'B2B' | 'ONLINE' | 'HORECA' | 'MARKET' | 'DIRECT';
export type SaleStatus = 'COLLECTED' | 'PENDING' | 'FAILED' | 'REFUND_FAILED';

export type SaleRow = {
  id: string;
  customer: string;
  customerType: string;
  channel: SalesChannel;
  warehouseId: string;
  warehouse: string;
  /** Sale date, `YYYY-MM-DD`. */
  date: string;
  gross: Paise;
  discount: Paise;
  refund: Paise;
  collected: Paise;
  pending: Paise;
  status: SaleStatus;
  invoiceNo: string | null;
  tax: Paise | null;
}

export interface SaleFilter {
  query: string;
  /** '' = all dates, else a `YYYY-MM` month. */
  month: string;
  channel: SalesChannel | '';
  status: SaleStatus | '';
  warehouseId: string;
}

export const EMPTY_SALE_FILTER: SaleFilter = { query: '', month: '', channel: '', status: '', warehouseId: '' };

export function isDefaultSaleFilter(f: SaleFilter): boolean {
  return f.query.trim() === '' && f.month === '' && f.channel === '' && f.status === '' && f.warehouseId === '';
}

export function filterSales(rows: readonly SaleRow[], f: SaleFilter): SaleRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.month === '' || r.date.startsWith(f.month)) &&
      (f.channel === '' || r.channel === f.channel) &&
      (f.status === '' || r.status === f.status) &&
      (f.warehouseId === '' || r.warehouseId === f.warehouseId) &&
      (q === '' ||
        r.id.toLowerCase().includes(q) ||
        r.customer.toLowerCase().includes(q) ||
        (r.invoiceNo ?? '').toLowerCase().includes(q)),
  );
}

export interface SalesKpis {
  gross: Paise;
  discount: Paise;
  refund: Paise;
  collected: Paise;
  pending: Paise;
  /** Uncollected value of failed sales plus refunds that failed to go out. */
  failed: Paise;
  count: number;
  channels: number;
}

export function salesKpis(rows: readonly SaleRow[]): SalesKpis {
  const failed = sumPaise(
    rows.map((r) => (r.status === 'FAILED' ? r.gross - r.discount - r.collected : r.status === 'REFUND_FAILED' ? r.refund : 0)),
  );
  return {
    gross: sumPaise(rows.map((r) => r.gross)),
    discount: sumPaise(rows.map((r) => r.discount)),
    refund: sumPaise(rows.map((r) => r.refund)),
    collected: sumPaise(rows.map((r) => r.collected)),
    pending: sumPaise(rows.map((r) => r.pending)),
    failed,
    count: rows.length,
    channels: new Set(rows.map((r) => r.channel)).size,
  };
}

// ---------------------------------------------------------------------------
// Revenue (design 68)
// ---------------------------------------------------------------------------

export type RevenueChannel = 'ONLINE' | 'MARKET' | 'DIRECT';
export type RevenueTab = 'all' | 'orders' | 'direct' | 'other';
export type RevenueMethod = 'UPI' | 'CASH';
export type RevenuePeriod = 'today' | 'month';

export type RevenueRow = {
  id: string;
  orderId: string;
  customer: string;
  channel: RevenueChannel;
  amount: Paise;
  method: RevenueMethod;
  /** Completion time, Asia/Kolkata wall clock `YYYY-MM-DDTHH:mm` (BR-63 §3). */
  at: string;
  status: 'COMPLETED';
  warehouseId: string;
}

export interface RevenueFilter {
  tab: RevenueTab;
  query: string;
  method: RevenueMethod | '';
  warehouseId: string;
  period: RevenuePeriod;
}

/** Which channels each pill shows: Orders = online orders, Other = market sales. */
export const REVENUE_TAB_CHANNELS: Readonly<Record<RevenueTab, readonly RevenueChannel[]>> = {
  all: ['ONLINE', 'MARKET', 'DIRECT'],
  orders: ['ONLINE'],
  direct: ['DIRECT'],
  other: ['MARKET'],
};

/** Rows of one warehouse inside the period ending on `today` (`YYYY-MM-DD`). */
export function revenueInScope(rows: readonly RevenueRow[], warehouseId: string, period: RevenuePeriod, today: string): RevenueRow[] {
  return rows.filter(
    (r) => r.warehouseId === warehouseId && (period === 'today' ? r.at.startsWith(today) : r.at.startsWith(today.slice(0, 7)) && r.at.slice(0, 10) <= today),
  );
}

export function filterRevenue(rows: readonly RevenueRow[], f: RevenueFilter, today: string): RevenueRow[] {
  const q = f.query.trim().toLowerCase();
  const channels = REVENUE_TAB_CHANNELS[f.tab];
  return revenueInScope(rows, f.warehouseId, f.period, today)
    .filter(
      (r) =>
        channels.includes(r.channel) &&
        (f.method === '' || r.method === f.method) &&
        (q === '' || r.id.toLowerCase().includes(q) || r.orderId.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q)),
    )
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export interface RevenueKpis {
  /** Month to date. */
  total: Paise;
  today: Paise;
  /** Online orders, today. */
  online: Paise;
  /** Market sales, today. */
  market: Paise;
}

export function revenueKpis(rows: readonly RevenueRow[], warehouseId: string, today: string): RevenueKpis {
  const month = revenueInScope(rows, warehouseId, 'month', today);
  const day = revenueInScope(rows, warehouseId, 'today', today);
  return {
    total: sumPaise(month.map((r) => r.amount)),
    today: sumPaise(day.map((r) => r.amount)),
    online: sumPaise(day.filter((r) => r.channel === 'ONLINE').map((r) => r.amount)),
    market: sumPaise(day.filter((r) => r.channel === 'MARKET').map((r) => r.amount)),
  };
}

// ---------------------------------------------------------------------------
// CSV (BR-76 cell rules, mirrored for client-side exports of mock data)
// ---------------------------------------------------------------------------

/** One CSV cell: injection guard first (BR-76 §4), then RFC 4180 quoting. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== String(value) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Header + rows, CRLF line endings, a trailing CRLF (a header-only file is the header and a CRLF). */
export function buildCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Money in a CSV: a 2-decimal string, no symbol or grouping (BR-76 §4). */
export function csvMoney(paise: Paise): string {
  return fromPaise(paise);
}

// ---------------------------------------------------------------------------
// Paging and dates
// ---------------------------------------------------------------------------

export function paginate<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const start = (page - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

/** Clamp a requested page into 1..last for `total` rows. */
export function clampPage(page: number, total: number, pageSize: number): number {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(1, page), last);
}

/** `Showing 1 – 10 of 42` bounds; zeros for an empty set. */
export function pageBounds(page: number, pageSize: number, total: number): { first: number; last: number } {
  if (total === 0) return { first: 0, last: 0 };
  return { first: (page - 1) * pageSize + 1, last: Math.min(page * pageSize, total) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `2026-09-25` → `25 Sep 2026`. */
export function formatDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  const month = MONTHS[Number(m) - 1];
  if (y === undefined || d === undefined || month === undefined) return iso;
  return `${d} ${month} ${y}`;
}

/** `2026-09-30T16:12` → `30 Sep 2026, 04:12 PM`. */
export function formatDayTime(iso: string): string {
  const time = iso.slice(11, 16);
  const [hh, mm] = time.split(':');
  if (hh === undefined || mm === undefined || time.length !== 5) return formatDay(iso);
  const h = Number(hh);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${formatDay(iso)}, ${String(h12).padStart(2, '0')}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/** `2026-10` → `October 2026`. */
export function formatMonth(ym: string): string {
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [y, m] = ym.split('-');
  const name = names[Number(m) - 1];
  return name === undefined || y === undefined ? ym : `${name} ${y}`;
}
