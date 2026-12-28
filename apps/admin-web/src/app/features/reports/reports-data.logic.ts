/**
 * What each operational report shows, from the API's answer (mobile warehouse/reports/mappers.ts and ReportsScreen).
 * Money stays exact paise text and quantities exact grams; a value the API sent malformed is a dash, never a zero.
 */
import { NO_VALUE } from '../audits/audits-dates.logic';
import { paymentMethodLabel, type Kpi as FinanceKpi } from '../finance/finance-reports.logic';
import { moneyText } from '../finance/finance-money.logic';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import { REPORT_PARTS, type ReportPart, type SalesChannel } from './reports-api.logic';
import { isReportsStringKey, rt, type ReportsStringKey } from './reports.strings';
import type {
  CashTopupsReportDto,
  CustomersReportDto,
  DayCount,
  ExpensesReportDto,
  InventoryReportDto,
  ReceivingReportDto,
  ReportDtos,
  ReturnsReportDto,
  RevenueReportDto,
  SalesReportDto,
} from './reports.types';

export type Kpi = Omit<FinanceKpi, 'opens'>;

export interface DataRow {
  id: string;
  title: string;
  value: string;
  meta?: string;
}

export interface ReportSection {
  id: string;
  title: string;
  rows: readonly DataRow[];
}

export interface ReportBody {
  /** False draws the report's empty state. */
  hasData: boolean;
  kpis: readonly Kpi[];
  sections: readonly ReportSection[];
}

type CountKey = Extract<ReportsStringKey, `reports.count.${string}`>;
const counted = (key: CountKey, count: number): string => rt(key, { count });
const kpi = (id: string, label: ReportsStringKey, value: string): Kpi => ({ id, label: rt(label), value });
const totalCount = (rows: readonly { count: number }[]): number => rows.reduce((sum, row) => sum + row.count, 0);

/** The label of a status, or the status as sent when the client does not know it. */
function statusLabel(kind: 'order' | 'grn' | 'return', status: string): string {
  const key = `reports.status.${kind}.${status}`;
  return isReportsStringKey(key) ? rt(key) : status;
}

function channelLabel(channel: string): string {
  const key = `reports.channel.${channel}`;
  return isReportsStringKey(key) ? rt(key) : channel;
}

export function salesChannelLabel(channel: SalesChannel): string {
  return channel === '' ? rt('reports.channel.all') : channelLabel(channel);
}

/** Rows of a group with an amount and a count. */
function amountRows(rows: readonly { label: string; count: number; total: string }[], key: CountKey): DataRow[] {
  return rows.map((row) => ({ id: row.label, title: row.label, value: moneyText(row.total), meta: counted(key, row.count) }));
}

const byDate = (rows: readonly (DayCount & { total: string })[]) => rows.map((row) => ({ ...row, label: row.date }));
const countRows = (rows: readonly DayCount[], key: CountKey): DataRow[] => rows.map((row) => ({ id: row.date, title: row.date, value: counted(key, row.count) }));

export function salesBody(dto: SalesReportDto, channel: SalesChannel): ReportBody {
  return {
    hasData: dto.count > 0,
    kpis: [
      kpi('total', 'reports.sales.kpi.total', moneyText(dto.total)),
      kpi('orders', 'reports.sales.kpi.orders', String(dto.count)),
      kpi('average', 'reports.sales.kpi.average', moneyText(dto.averageOrderValue)),
      kpi('channel', 'reports.sales.kpi.channel', salesChannelLabel(channel)),
    ],
    sections: [
      { id: 'channel', title: rt('reports.sales.byChannel'), rows: amountRows(dto.byChannel.map((c) => ({ ...c, label: channelLabel(c.channel) })), 'reports.count.orders') },
      { id: 'status', title: rt('reports.sales.byStatus'), rows: dto.byStatus.map((s) => ({ id: s.status, title: statusLabel('order', s.status), value: String(s.count) })) },
      { id: 'day', title: rt('reports.sales.byDay'), rows: amountRows(byDate(dto.byDay), 'reports.count.orders') },
    ],
  };
}

function kgText(grams: number | null): string {
  return grams === null ? NO_VALUE : rt('reports.unit.kg', { qty: formatKg(grams) });
}

function totalStock(dto: InventoryReportDto): string {
  let total = 0;
  for (const item of dto.items) {
    const grams = parseKgToGrams(item.totalQty);
    if (grams === null) return NO_VALUE;
    total += grams;
  }
  return kgText(total);
}

export const totalBatches = (dto: InventoryReportDto): number => dto.items.reduce((sum, item) => sum + item.batchCount, 0);

/** `search` narrows the crops listed, never the totals. */
export function inventoryBody(dto: InventoryReportDto, search: string): ReportBody {
  const needle = search.trim().toLowerCase();
  return {
    hasData: dto.items.length > 0,
    kpis: [
      kpi('crops', 'reports.inventory.kpi.crops', String(dto.items.length)),
      kpi('batches', 'reports.inventory.kpi.batches', String(totalBatches(dto))),
      kpi('quantity', 'reports.inventory.kpi.quantity', totalStock(dto)),
    ],
    sections: [
      {
        id: 'crop',
        title: rt('reports.inventory.byCrop'),
        rows: dto.items
          .filter((item) => item.name.toLowerCase().includes(needle))
          .map((item) => ({ id: item.cropId, title: item.name, value: kgText(parseKgToGrams(item.totalQty)), meta: counted('reports.count.batches', item.batchCount) })),
      },
    ],
  };
}

export function receivingBody(dto: ReceivingReportDto): ReportBody {
  const withStatus = (status: string): string => String(totalCount(dto.byDay.filter((row) => row.status === status)));
  const total = totalCount(dto.byDay);
  return {
    hasData: total > 0,
    kpis: [
      kpi('total', 'reports.receiving.kpi.total', String(total)),
      kpi('accepted', 'reports.receiving.kpi.accepted', withStatus('ACCEPTED')),
      kpi('rejected', 'reports.receiving.kpi.rejected', withStatus('REJECTED')),
    ],
    sections: [
      {
        id: 'day',
        title: rt('reports.receiving.byDay'),
        rows: dto.byDay.map((row) => ({ id: `${row.date}:${row.status}`, title: row.date, value: statusLabel('grn', row.status), meta: counted('reports.count.receipts', row.count) })),
      },
    ],
  };
}

/** Counts only: this report never names a customer (BR-64). */
export function customersBody(dto: CustomersReportDto): ReportBody {
  return {
    hasData: dto.customersWithOrders > 0 || dto.newCustomers > 0,
    kpis: [
      kpi('ordering', 'reports.customers.kpi.ordering', String(dto.customersWithOrders)),
      kpi('new', 'reports.customers.kpi.new', String(dto.newCustomers)),
    ],
    sections: [{ id: 'day', title: rt('reports.customers.byDay'), rows: countRows(dto.byDay, 'reports.count.customers') }],
  };
}

export function cashTopupsBody(dto: CashTopupsReportDto): ReportBody {
  return {
    hasData: dto.count > 0,
    kpis: [kpi('count', 'reports.cashTopup.kpi.count', String(dto.count)), kpi('amount', 'reports.cashTopup.kpi.amount', moneyText(dto.total))],
    sections: [{ id: 'day', title: rt('reports.cashTopup.byDay'), rows: amountRows(byDate(dto.byDay), 'reports.count.topups') }],
  };
}

export function returnsBody(dto: ReturnsReportDto): ReportBody {
  const total = totalCount(dto.byStatus);
  return {
    hasData: total > 0,
    kpis: [kpi('total', 'reports.returns.kpi.total', String(total)), kpi('refunded', 'reports.returns.kpi.refunded', moneyText(dto.refundedTotal))],
    sections: [
      { id: 'status', title: rt('reports.returns.byStatus'), rows: dto.byStatus.map((s) => ({ id: s.status, title: statusLabel('return', s.status), value: String(s.count) })) },
      { id: 'day', title: rt('reports.returns.byDay'), rows: countRows(dto.byDay, 'reports.count.returns') },
    ],
  };
}

export function revenueBody(dto: RevenueReportDto): ReportBody {
  const key = 'reports.count.transactions';
  return {
    hasData: dto.summary.count > 0,
    kpis: [kpi('total', 'reports.revenue.kpi.total', moneyText(dto.summary.total)), kpi('count', 'reports.revenue.kpi.count', String(dto.summary.count))],
    sections: [
      { id: 'group', title: rt('reports.revenue.byChannel'), rows: amountRows(dto.byChannel.map((c) => ({ ...c, label: channelLabel(c.channel) })), key) },
      { id: 'payment', title: rt('reports.revenue.byPayment'), rows: amountRows(dto.byPaymentMethod.map((p) => ({ ...p, label: paymentMethodLabel(p.paymentMethod) })), key) },
      { id: 'day', title: rt('reports.revenue.byDay'), rows: amountRows(byDate(dto.byDay), key) },
    ],
  };
}

export function expensesBody(dto: ExpensesReportDto): ReportBody {
  const key = 'reports.count.expenses';
  return {
    hasData: dto.summary.count > 0,
    kpis: [kpi('total', 'reports.expense.kpi.total', moneyText(dto.summary.total)), kpi('count', 'reports.expense.kpi.count', String(dto.summary.count))],
    sections: [
      { id: 'group', title: rt('reports.expense.byCategory'), rows: amountRows(dto.byCategory.map((c) => ({ ...c, label: c.category })), key) },
      { id: 'payment', title: rt('reports.expense.byPayment'), rows: amountRows(dto.byPaymentMethod.map((p) => ({ ...p, label: paymentMethodLabel(p.paymentMethod) })), key) },
      { id: 'day', title: rt('reports.expense.byDay'), rows: amountRows(byDate(dto.byDay), key) },
    ],
  };
}

/** The reports loaded so far. */
export type LoadedReports = { [P in ReportPart]?: ReportDtos[P] | undefined };

const HUB_LABEL: Readonly<Record<ReportPart, ReportsStringKey>> = {
  sales: 'reports.hub.kpi.sales',
  inventory: 'reports.hub.kpi.inventory',
  receiving: 'reports.hub.kpi.received',
  customers: 'reports.hub.kpi.customers',
  cashTopups: 'reports.hub.kpi.cashTopup',
  revenue: 'reports.hub.kpi.revenue',
  expenses: 'reports.hub.kpi.expenses',
  returns: 'reports.hub.kpi.returns',
};

function hubValue(part: ReportPart, r: LoadedReports): string | undefined {
  switch (part) {
    case 'sales':
      return moneyText(r.sales?.total);
    case 'inventory':
      return r.inventory && totalStock(r.inventory);
    case 'receiving':
      return r.receiving && String(totalCount(r.receiving.byDay));
    case 'customers':
      return r.customers && String(r.customers.customersWithOrders);
    case 'cashTopups':
      return moneyText(r.cashTopups?.total);
    case 'revenue':
      return moneyText(r.revenue?.summary.total);
    case 'expenses':
      return moneyText(r.expenses?.summary.total);
    case 'returns':
      return r.returns && String(totalCount(r.returns.byStatus));
  }
}

/** One figure per report the caller may read; one that did not load is a dash. */
export function hubKpis(reports: LoadedReports, mayRead: (part: ReportPart) => boolean): Kpi[] {
  return REPORT_PARTS.filter(mayRead).map((part) => kpi(part, HUB_LABEL[part], hubValue(part, reports) ?? NO_VALUE));
}

export interface SummaryItem {
  id: string;
  label: string;
  value: string;
  meta?: string;
}

export interface SummarySection {
  id: string;
  title: string;
  items: readonly SummaryItem[];
}

/** The totals of the loaded reports, in the sections of the mobile summary. */
export function summarySections({ sales, inventory, receiving, revenue, expenses, cashTopups, returns }: LoadedReports): SummarySection[] {
  const item = (id: string, label: ReportsStringKey, value: string, meta?: string): SummaryItem => ({ id, label: rt(label), value, ...(meta === undefined ? {} : { meta }) });
  const sections: SummarySection[] = [
    {
      id: 'sales',
      title: rt('reports.summary.section.sales'),
      items: sales
        ? [item('sales', 'reports.summary.totalSales', moneyText(sales.total), rt('reports.summary.salesMeta', { count: sales.count, average: moneyText(sales.averageOrderValue) }))]
        : [],
    },
    {
      id: 'stock',
      title: rt('reports.summary.section.stock'),
      items: [
        ...(inventory ? [item('inventory', 'reports.summary.inventory', totalStock(inventory), counted('reports.count.batches', totalBatches(inventory)))] : []),
        ...(receiving ? [item('receiving', 'reports.summary.received', counted('reports.count.receipts', totalCount(receiving.byDay)))] : []),
      ],
    },
    {
      id: 'finance',
      title: rt('reports.summary.section.finance'),
      items: [
        ...(revenue ? [item('revenue', 'reports.summary.revenue', moneyText(revenue.summary.total), counted('reports.count.transactions', revenue.summary.count))] : []),
        ...(expenses ? [item('expenses', 'reports.summary.expenses', moneyText(expenses.summary.total), counted('reports.count.expenses', expenses.summary.count))] : []),
      ],
    },
    {
      id: 'cashReturns',
      title: rt('reports.summary.section.cashReturns'),
      items: [
        ...(cashTopups ? [item('cashTopups', 'reports.summary.cashTopups', moneyText(cashTopups.total), counted('reports.count.topups', cashTopups.count))] : []),
        ...(returns ? [item('returns', 'reports.summary.returns', moneyText(returns.refundedTotal), counted('reports.count.returns', totalCount(returns.byStatus)))] : []),
      ],
    },
  ];
  return sections.filter((section) => section.items.length > 0);
}
