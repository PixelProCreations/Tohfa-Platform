/**
 * The four analytics dashboards (mobile AnalyticsDashboardScreen). Only what an endpoint reports is a figure or a bar;
 * every other designed figure is a dash and every other chart says it is unavailable.
 */
import { NO_VALUE } from '../audits/audits-dates.logic';
import { moneyText, paiseOf } from '../finance/finance-money.logic';
import { totalBatches, type Kpi } from './reports-data.logic';
import type { ReportRange } from './reports-periods.logic';
import { rt, type ReportsStringKey } from './reports.strings';
import type { CustomersReportDto, FarmerCounts, InventoryReportDto, SalesReportDto } from './reports.types';

export interface Bar {
  label: string;
  text: string;
  /** What the height stands for: a count, or integer paise. */
  size: number;
}

export interface Chart {
  id: string;
  title: string;
  metric: string;
  subtitle?: string;
  bars: readonly Bar[];
}

export interface InfoBox {
  id: string;
  title: string;
  subtitle: string;
  rows: readonly { id: string; label: string; value: string; total?: boolean }[];
}

export interface AnalyticsBody {
  kpis: readonly Kpi[];
  charts: readonly Chart[];
  boxes: readonly InfoBox[];
}

/** Mobile draws the last four days that have rows. */
const CHART_DAYS = 4;
const monthDay = (date: string): string => date.slice(5);

type AnalyticsKey = Extract<ReportsStringKey, `reports.web.analytics.${string}` | `wiringReports.analytics.${string}`>;

function chart(id: string, title: AnalyticsKey, metric: string, subtitle?: string, bars: readonly Bar[] = []): Chart {
  return { id, title: rt(title), metric, bars, ...(subtitle === undefined ? {} : { subtitle }) };
}

function kpi(id: string, label: AnalyticsKey, value: string = NO_VALUE, sub?: string): Kpi {
  return { id, label: rt(label), value, ...(sub === undefined ? {} : { sub }) };
}

const box = (id: string, title: AnalyticsKey, subtitle = NO_VALUE, rows: InfoBox['rows'] = []): InfoBox => ({ id, title: rt(title), subtitle, rows });
const rangeText = ({ from, to }: ReportRange): string => rt('reports.web.range', { from, to });

/** Heights as a whole percentage of the largest bar. */
export function barHeights(bars: readonly Bar[]): number[] {
  const largest = Math.max(1, ...bars.map((bar) => bar.size));
  return bars.map((bar) => (bar.size <= 0 ? 0 : Math.max(1, Math.round((100 * bar.size) / largest))));
}

export function farmerAnalytics(summary: FarmerCounts): AnalyticsBody {
  const applications = String(summary.pendingApplications);
  return {
    kpis: [
      kpi('applications', 'reports.web.analytics.newApplications', applications),
      kpi('rating', 'reports.web.analytics.avgRating'),
      kpi('yield', 'reports.web.analytics.yieldIntake'),
      kpi('active', 'wiringReports.analytics.activeFarmers', String(summary.activeFarmers)),
    ],
    charts: [
      chart('applications', 'reports.web.analytics.chart.applications', applications, rt('reports.web.analytics.chart.applicationsSub')),
      chart('rating', 'reports.web.analytics.chart.rating', NO_VALUE, rt('reports.web.analytics.chart.ratingSub')),
      chart('yield', 'reports.web.analytics.chart.yield', NO_VALUE, rt('reports.web.analytics.chart.yieldSub')),
    ],
    boxes: [
      box('share', 'reports.web.analytics.box.commodityShare'),
      box('clusters', 'reports.web.analytics.box.clusters'),
      box('certification', 'reports.web.analytics.box.certification', NO_VALUE, [
        { id: 'pgs', label: rt('reports.web.analytics.box.pgs'), value: NO_VALUE },
        { id: 'npop', label: rt('reports.web.analytics.box.npop'), value: NO_VALUE },
        { id: 'audit', label: rt('reports.web.analytics.box.underAudit'), value: NO_VALUE },
      ]),
    ],
  };
}

export function customerAnalytics(dto: CustomersReportDto, range: ReportRange): AnalyticsBody {
  const buyers = String(dto.customersWithOrders);
  const period = rangeText(range);
  const bars = dto.byDay.slice(-CHART_DAYS).map((day) => ({ label: monthDay(day.date), text: String(day.count), size: day.count }));
  return {
    kpis: [
      kpi('buyers', 'reports.web.analytics.activeBuyers', buyers, period),
      kpi('retention', 'reports.web.analytics.retention'),
      kpi('basket', 'reports.web.analytics.basket'),
      kpi('new', 'wiringReports.analytics.newCustomers', String(dto.newCustomers), period),
    ],
    charts: [
      chart('orders', 'reports.web.analytics.chart.customerOrders', buyers, period, bars),
      chart('retention', 'reports.web.analytics.chart.retention', NO_VALUE),
      chart('basket', 'reports.web.analytics.chart.basket', NO_VALUE),
    ],
    boxes: [box('channels', 'reports.web.analytics.box.demand'), box('geography', 'reports.web.analytics.box.geography')],
  };
}

export function warehouseAnalytics(dto: InventoryReportDto): AnalyticsBody {
  const crops = String(dto.items.length);
  return {
    kpis: [
      kpi('crops', 'wiringReports.analytics.inventoryItems', crops),
      kpi('load', 'reports.web.analytics.capacityLoad'),
      kpi('turnaround', 'reports.web.analytics.turnaround'),
      kpi('batches', 'wiringReports.analytics.inventoryBatches', String(totalBatches(dto))),
    ],
    charts: [
      // Mobile heads this one with the crop count, which is not a throughput in tonnes.
      chart('intake', 'reports.web.analytics.chart.intake', NO_VALUE),
      chart('coldStorage', 'reports.web.analytics.chart.coldStorage', NO_VALUE, rt('reports.web.analytics.chart.coldStorageSub')),
      chart('turnaround', 'reports.web.analytics.chart.turnaround', NO_VALUE, rt('reports.web.analytics.chart.turnaroundSub')),
    ],
    boxes: [box('facilities', 'reports.web.analytics.box.facilities')],
  };
}

export function salesAnalytics(dto: SalesReportDto, range: ReportRange, periodLabel: string): AnalyticsBody {
  const gmv = moneyText(dto.total);
  const period = rangeText(range);
  const bars = dto.byDay.slice(-CHART_DAYS).map((day) => ({ label: monthDay(day.date), text: moneyText(day.total), size: paiseOf(day.total) ?? 0 }));
  return {
    kpis: [
      kpi('gmv', 'reports.web.analytics.gmv', gmv, period),
      kpi('orders', 'wiringReports.analytics.salesOrderCount', String(dto.count), period),
      kpi('average', 'wiringReports.analytics.salesAvgOrderValue', moneyText(dto.averageOrderValue), period),
      kpi('uplift', 'reports.web.analytics.uplift'),
    ],
    charts: [
      chart('gmv', 'reports.web.analytics.chart.gmv', gmv, period, bars),
      chart('uplift', 'reports.web.analytics.chart.uplift', NO_VALUE),
      chart('orders', 'reports.web.analytics.chart.salesOrders', String(dto.count), period),
    ],
    boxes: [
      box('ledger', 'reports.web.analytics.box.ledger', rt('reports.web.analytics.box.ledgerSub', { period: periodLabel }), [
        { id: 'revenue', label: rt('reports.web.analytics.box.revenue'), value: gmv },
        { id: 'procurement', label: rt('reports.web.analytics.box.procurement'), value: NO_VALUE },
        { id: 'transit', label: rt('reports.web.analytics.box.transit'), value: NO_VALUE },
        { id: 'packaging', label: rt('reports.web.analytics.box.packaging'), value: NO_VALUE },
        { id: 'margin', label: rt('reports.web.analytics.box.margin'), value: NO_VALUE, total: true },
      ]),
      box('payments', 'reports.web.analytics.box.payments'),
    ],
  };
}
