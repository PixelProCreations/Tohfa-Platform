/**
 * The figures of the Overview, Profit & Loss, Sales Income and Business Overview views. Only what the server reports is
 * a number; a figure the API does not give (cost of goods, profit, margin, ...) is a dash and is never computed here
 * (BR-63 clause 5: the formula is the finance owner's to approve).
 */
import { NO_VALUE, dayOnly } from '../audits/audits-dates.logic';
import { moneyText } from './finance-money.logic';
import type { FinanceView } from './finance-views.logic';
import { ft } from './finance.strings';
import type { FinanceReportDto, FinanceSummaryDto, PayoutDuesTotals, RevenueItemDto } from './finance.types';

export interface Kpi {
  id: string;
  label: string;
  value: string;
  sub?: string;
  /** The view the tile opens; a tile without one is not a button. */
  opens?: FinanceView | 'purchases';
}

interface OverviewSources {
  revenue?: FinanceReportDto | undefined;
  expenses?: FinanceReportDto | undefined;
  dues?: PayoutDuesTotals | undefined;
}

export function overviewKpis({ revenue, expenses, dues }: OverviewSources): Kpi[] {
  return [
    { id: 'sales', label: ft('finance.web.overview.kpi.sales'), value: moneyText(revenue?.summary.total), opens: 'sales-income' },
    { id: 'purchase', label: ft('finance.web.overview.kpi.purchase'), value: NO_VALUE, opens: 'purchases' },
    { id: 'dues', label: ft('finance.web.overview.kpi.dues'), value: moneyText(dues?.totals.totalDue), opens: 'dues' },
    { id: 'expenses', label: ft('finance.web.overview.kpi.expenses'), value: moneyText(expenses?.summary.total), opens: 'expenses' },
    { id: 'liability', label: ft('finance.web.overview.kpi.liability'), value: NO_VALUE, opens: 'wallet' },
    { id: 'pending', label: ft('finance.web.overview.kpi.pending'), value: NO_VALUE, opens: 'dues' },
    { id: 'refunds', label: ft('finance.web.overview.kpi.refunds'), value: NO_VALUE, opens: 'returns' },
    { id: 'net', label: ft('finance.web.overview.kpi.net'), value: NO_VALUE, opens: 'profit-loss' },
  ];
}

export function businessKpis({ revenue, expenses, dues, summary }: OverviewSources & { summary?: FinanceSummaryDto | undefined }): Kpi[] {
  const period = ft('saFinance.period');
  return [
    { id: 'purchase', label: ft('saFinance.kpi.purchaseValue'), value: moneyText(summary?.farmerPurchaseValue), opens: 'dues' },
    { id: 'sales', label: ft('saFinance.kpi.salesRevenue'), value: moneyText(revenue?.summary.total), sub: period, opens: 'sales-income' },
    { id: 'pending', label: ft('saFinance.kpi.pendingPayouts'), value: countText(summary?.pendingPayouts.count), opens: 'payout-processing' },
    { id: 'awaiting', label: ft('saFinance.kpi.awaitingApproval'), value: NO_VALUE },
    { id: 'dues', label: ft('saFinance.kpi.outstandingDues'), value: moneyText(dues?.totals.totalDue), opens: 'dues' },
    { id: 'expenses', label: ft('saFinance.kpi.expenses'), value: moneyText(expenses?.summary.total), sub: period, opens: 'expenses' },
  ];
}

export function countText(count: number | undefined): string {
  return count === undefined ? NO_VALUE : String(count);
}

export function profitLossKpis(revenue: string | undefined, expenses: string | undefined): Kpi[] {
  return [
    { id: 'revenue', label: ft('finance.web.pl.kpi.revenue'), value: moneyText(revenue) },
    { id: 'cogs', label: ft('finance.web.pl.kpi.cogs'), value: NO_VALUE },
    { id: 'gross', label: ft('finance.web.pl.gross'), value: NO_VALUE },
    { id: 'opex', label: ft('finance.web.pl.opex'), value: moneyText(expenses) },
    { id: 'net', label: ft('finance.web.pl.net'), value: NO_VALUE },
    { id: 'margin', label: ft('finance.web.pl.kpi.margin'), value: NO_VALUE },
  ];
}

export interface StatementRow {
  id: string;
  label: string;
  value: string;
  /** A total line, drawn highlighted. */
  total?: boolean;
}

/** The P&L statement. "Total Revenue" is the server's revenue total: no other income is reported. */
export function profitLossRows(revenue: string | undefined, expenses: string | undefined): StatementRow[] {
  const spent = moneyText(expenses);
  return [
    { id: 'sales', label: ft('finance.web.pl.sales'), value: moneyText(revenue) },
    { id: 'other', label: ft('finance.web.pl.otherIncome'), value: NO_VALUE },
    { id: 'total', label: ft('finance.web.pl.totalRevenue'), value: moneyText(revenue), total: true },
    { id: 'cogs', label: ft('finance.web.pl.cogs'), value: NO_VALUE },
    { id: 'gross', label: ft('finance.web.pl.gross'), value: NO_VALUE, total: true },
    { id: 'opex', label: ft('finance.web.pl.opex'), value: spent === NO_VALUE ? NO_VALUE : ft('wiringFinance.profitLoss.negative', { amount: spent }) },
    { id: 'otherExpenses', label: ft('finance.web.pl.otherExpenses'), value: NO_VALUE },
    { id: 'net', label: ft('finance.web.pl.net'), value: NO_VALUE, total: true },
  ];
}

/** The API gives gross sales only. */
export function salesIncomeKpis(gross: string | undefined): Kpi[] {
  return [
    { id: 'gross', label: ft('finance.web.sales.kpi.gross'), value: moneyText(gross) },
    { id: 'discounts', label: ft('finance.web.sales.kpi.discounts'), value: NO_VALUE },
    { id: 'refunds', label: ft('finance.web.sales.kpi.refunds'), value: NO_VALUE },
    { id: 'collected', label: ft('finance.web.sales.kpi.collected'), value: NO_VALUE },
    { id: 'pending', label: ft('finance.web.sales.kpi.pending'), value: NO_VALUE },
    { id: 'failed', label: ft('finance.web.sales.kpi.failed'), value: NO_VALUE },
    { id: 'net', label: ft('finance.web.sales.kpi.net'), value: NO_VALUE },
  ];
}

export type Tone = 'ok' | 'warn' | 'err' | 'info' | 'muted';

export interface SaleRow {
  id: string;
  title: string;
  status: string;
  tone: Tone;
  line1: string;
  line2: string;
}

function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'PAID':
    case 'FAILED':
    case 'PENDING':
      return ft(`wiringFinance.salesIncome.status.${status}`);
    default:
      return status;
  }
}

/** A revenue row carries no buyer, order number or invoice: dashes, never the order's uuid. */
export function saleRow(item: RevenueItemDto, warehouseName: (id: string) => string): SaleRow {
  return {
    id: item.orderId,
    title: ft('wiringFinance.salesIncome.title', { number: NO_VALUE, customer: NO_VALUE }),
    status: paymentStatusLabel(item.paymentStatus),
    tone: item.paymentStatus === 'PAID' ? 'ok' : item.paymentStatus === 'FAILED' ? 'err' : 'warn',
    line1: ft('wiringFinance.salesIncome.line1', {
      channel: item.channel,
      amount: moneyText(item.totalAmount),
      warehouse: warehouseName(item.warehouseId),
      date: dayOnly(item.completedAt),
    }),
    line2: ft('wiringFinance.salesIncome.line2', { invoice: NO_VALUE, tax: moneyText(item.gstAmount) }),
  };
}

/** "UPI", "Bank Transfer": a payment method in words, or as sent when it is unknown. */
export function paymentMethodLabel(method: string | null): string {
  switch (method) {
    case 'CASH':
    case 'UPI':
    case 'BANK':
    case 'WALLET':
    case 'CARD':
    case 'NETBANKING':
      return ft(`finance.paymentMethod.${method}`);
    case null:
      return ft('finance.paymentMethod.none');
    default:
      return method;
  }
}

export function channelLabel(channel: string): string {
  switch (channel) {
    case 'ONLINE':
    case 'MARKET':
    case 'HORECA':
    case 'B2B':
      return ft(`finance.channel.${channel}`);
    default:
      return channel;
  }
}
