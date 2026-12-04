/**
 * Profit & Loss, Sales Income and Revenue — currently served from MOCK DATA
 * (finance-reports.mock.ts). No HttpClient call is made.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `revenue` / `revenueExport` → `GET /admin/finance/revenue` (listFinanceRevenue,
 *   `finance.sales_income.view`, BR-63) and `GET /admin/exports/finance-revenue`
 *   (exportFinanceRevenueReportCsv, `report.export.file`, BR-76).
 * - `sales` → `GET /admin/sales` (listAdminSales, `sales.history.view`) with
 *   `GET /admin/finance/reports/revenue` (getFinanceRevenueReport, `finance.sales_income.view`) for
 *   the totals.
 * - `pnlOverview` / `pnlByWarehouse` → no endpoint (see gap 1).
 *
 * SPEC GAPS between the designs (32, 36, 67, 68) and the API — the mock fills them, the API cannot:
 * 1. P&L: `finance.pnl.view` exists in rbac.json but no endpoint serves a P&L statement, COGS, other
 *    income or per-zone figures; BR-63 §5 says finance reports return raw sums and counts only, "no
 *    profit/loss". Zones are not an API concept at all.
 * 2. Sales Income: no endpoint returns per-sale discount / refund / collected / pending split, a
 *    "Refund Failed" status, or the KPI tiles; "Net Sales Value" has no definition (shown as the
 *    design's "Not defined").
 * 3. Revenue: the API's revenue list has no "Direct Sales vs Orders vs Other" grouping beyond
 *    `channel`, no free-text search, and its summary is per filtered set, not "today" plus
 *    "month to date" tiles.
 * 4. Exports here are built client-side from the mock rows (with BR-76's cell rules); against the API
 *    they are the `/admin/exports/*` downloads.
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import {
  clampPage,
  filterPnlRows,
  filterRevenue,
  filterSales,
  isDefaultSaleFilter,
  paginate,
  profitMarginTenths,
  revenueKpis,
  salesKpis,
  scalePaise,
  scaleStatement,
  sumPnlRows,
  changeTenths,
  type PnlStatement,
  type PnlWarehouseRow,
  type RevenueFilter,
  type RevenueKpis,
  type RevenueRow,
  type SaleFilter,
  type SaleRow,
  type SalesKpis,
  type TrendPoint,
} from './finance-reports.logic';
import {
  PNL_PERIODS,
  PNL_ROWS,
  REVENUE,
  REVENUE_DEFAULT_WAREHOUSE,
  REVENUE_TODAY,
  REVENUE_WAREHOUSES,
  SALES,
  SALES_MONTHS,
  SALES_WAREHOUSES,
  STATED_COMPARISON,
  STATED_KPIS,
  STATED_PNL_TOTAL,
  STATED_PNL_TOTAL_MARGIN_TENTHS,
  STATED_SALES_KPIS,
  STATED_STATEMENT,
  STATED_REVENUE_KPIS,
  TREND,
  type MockWarehouse,
  type PnlPeriod,
  type PnlPeriodId,
} from './finance-reports.mock';

/** Mock periods are rounded to whole ₹1,000, as the drawn figures are. */
const ROUND_STEP = 100_000;

export interface PnlScope {
  period: PnlPeriodId;
  zone: string;
  warehouseId: string;
}

export interface PnlKpis {
  totalRevenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  marginTenths: number | null;
}

export interface PnlOverview {
  kpis: PnlKpis;
  statement: PnlStatement;
  comparison: { current: number; previous: number; changeTenths: number | null };
  trend: TrendPoint[];
}

export interface PnlTablePage {
  items: PnlWarehouseRow[];
  total: number;
  page: number;
  totals: PnlStatement;
  totalsMarginTenths: number | null;
}

export interface SalesPage {
  items: SaleRow[];
  total: number;
  page: number;
  kpis: SalesKpis;
}

export interface RevenuePage {
  items: RevenueRow[];
  total: number;
  page: number;
  kpis: RevenueKpis;
}

export interface WarehouseOption {
  id: string;
  name: string;
  zone: string;
}

function isDefaultScope(s: PnlScope): boolean {
  return s.period === 'this_month' && s.zone === '' && s.warehouseId === '';
}

@Injectable({ providedIn: 'root' })
export class FinanceReportsService {
  pnlPeriods(): readonly PnlPeriodId[] {
    return PNL_PERIODS.map((p) => p.id);
  }

  pnlWarehouses(): readonly WarehouseOption[] {
    return PNL_ROWS.map((r) => ({ id: r.id, name: r.warehouse, zone: r.zone }));
  }

  pnlZones(): readonly string[] {
    return [...new Set(PNL_ROWS.map((r) => r.zone))];
  }

  /** KPI tiles, statement, comparison and trend for one period / zone / warehouse. */
  pnlOverview(scope: PnlScope): Observable<PnlOverview> {
    if (isDefaultScope(scope)) {
      return of({
        kpis: { ...STATED_KPIS },
        statement: { ...STATED_STATEMENT },
        comparison: { ...STATED_COMPARISON },
        trend: [...TREND],
      });
    }
    const period = this.period(scope.period);
    const all = sumPnlRows(PNL_ROWS);
    const base = sumPnlRows(filterPnlRows(PNL_ROWS, { query: '', zone: scope.zone, warehouseId: scope.warehouseId }));
    const statement = scaleStatement(base, period.factor[0], period.factor[1], ROUND_STEP);
    const previous = scalePaise(base.salesRevenue, period.previousFactor[0], period.previousFactor[1], ROUND_STEP);
    const trend = TREND.map((p) => ({
      label: p.label,
      revenue: scalePaise(p.revenue, base.totalRevenue, all.totalRevenue, ROUND_STEP),
      expenses: scalePaise(p.expenses, base.totalRevenue, all.totalRevenue, ROUND_STEP),
    }));
    return of({
      kpis: {
        totalRevenue: statement.totalRevenue,
        cogs: statement.cogs,
        grossProfit: statement.grossProfit,
        operatingExpenses: statement.operatingExpenses,
        netProfit: statement.netProfit,
        marginTenths: profitMarginTenths(statement),
      },
      statement,
      comparison: { current: statement.salesRevenue, previous, changeTenths: changeTenths(statement.salesRevenue, previous) },
      trend,
    });
  }

  /** The zone & warehouse table: one page plus the Total row of the whole filtered set. */
  pnlByWarehouse(scope: PnlScope & { query: string; page: number; pageSize: number }): Observable<PnlTablePage> {
    const period = this.period(scope.period);
    const scaled = PNL_ROWS.map((r) => ({ ...r, ...scaleStatement(r, period.factor[0], period.factor[1], ROUND_STEP) }));
    const matching = filterPnlRows(scaled, scope);
    const page = clampPage(scope.page, matching.length, scope.pageSize);
    const stated = isDefaultScope(scope) && scope.query.trim() === '';
    const totals = stated ? { ...STATED_PNL_TOTAL } : sumPnlRows(matching);
    return of({
      items: paginate(matching, page, scope.pageSize),
      total: matching.length,
      page,
      totals,
      totalsMarginTenths: stated ? STATED_PNL_TOTAL_MARGIN_TENTHS : profitMarginTenths(totals),
    });
  }

  /** Every row of the filtered set, for Export. */
  pnlExportRows(scope: PnlScope & { query: string }): Observable<PnlWarehouseRow[]> {
    const period = this.period(scope.period);
    const scaled = PNL_ROWS.map((r) => ({ ...r, ...scaleStatement(r, period.factor[0], period.factor[1], ROUND_STEP) }));
    return of(filterPnlRows(scaled, scope));
  }

  salesWarehouses(): readonly MockWarehouse[] {
    return SALES_WAREHOUSES;
  }

  salesMonths(): readonly string[] {
    return SALES_MONTHS;
  }

  /** One page of sales; the tiles cover the whole filtered set (the drawn tiles while unfiltered). */
  sales(filter: SaleFilter & { page: number; pageSize: number }): Observable<SalesPage> {
    const matching = filterSales(SALES, filter);
    const page = clampPage(filter.page, matching.length, filter.pageSize);
    return of({
      items: paginate(matching, page, filter.pageSize),
      total: matching.length,
      page,
      kpis: isDefaultSaleFilter(filter) ? { ...STATED_SALES_KPIS } : salesKpis(matching),
    });
  }

  revenueWarehouses(): readonly MockWarehouse[] {
    return REVENUE_WAREHOUSES;
  }

  revenueDefaultWarehouse(): string {
    return REVENUE_DEFAULT_WAREHOUSE;
  }

  /** One page of completed revenue; tiles are month-to-date / today for the warehouse. */
  revenue(filter: RevenueFilter & { page: number; pageSize: number }): Observable<RevenuePage> {
    const matching = filterRevenue(REVENUE, filter, REVENUE_TODAY);
    const page = clampPage(filter.page, matching.length, filter.pageSize);
    return of({
      items: paginate(matching, page, filter.pageSize),
      total: matching.length,
      page,
      kpis: filter.warehouseId === REVENUE_DEFAULT_WAREHOUSE ? { ...STATED_REVENUE_KPIS } : revenueKpis(REVENUE, filter.warehouseId, REVENUE_TODAY),
    });
  }

  /** Every row of the filtered set, for Export CSV. */
  revenueExport(filter: RevenueFilter): Observable<RevenueRow[]> {
    return of(filterRevenue(REVENUE, filter, REVENUE_TODAY));
  }

  private period(id: PnlPeriodId): PnlPeriod {
    return PNL_PERIODS.find((p) => p.id === id) ?? { id: 'this_month', factor: [1, 1], previousFactor: [4, 5] };
  }
}

/** Re-exported so components need not reach into the mock for a type. */
export type { PnlPeriodId };
