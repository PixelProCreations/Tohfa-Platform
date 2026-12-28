/** Invoices, returns and the transaction history, worded as mobile words them. A slot the list row cannot fill is a dash. */
import { NO_VALUE, dayAndTime, dayOnly, orDash } from '../audits/audits-dates.logic';
import { moneyText, paiseOf } from './finance-money.logic';
import { channelLabel, paymentMethodLabel, type Tone } from './finance-reports.logic';
import type { DetailRow } from './finance-payouts.logic';
import type { FinanceTarget } from './finance-views.logic';
import { ft } from './finance.strings';
import type { ExpenseDto, InvoiceDetailDto, InvoiceListItemDto, InvoiceTaxes, ReturnHistoryDto, ReturnOrderDto, ReturnSummaryDto, RevenueItemDto } from './finance.types';

/** The rows whose shown text contains `query`; all of them for a blank one. */
export function searchRows<T>(rows: readonly T[], query: string, texts: (row: T) => readonly string[]): T[] {
  const q = query.trim().toLowerCase();
  return q === '' ? [...rows] : rows.filter((row) => texts(row).some((text) => text.toLowerCase().includes(q)));
}

// ── Invoices ─────────────────────────────────────────────

const INVOICE_TONE: Readonly<Record<string, Tone>> = { ISSUED: 'ok', DRAFT: 'muted', CANCELLED: 'err', CREDIT_NOTED: 'warn' };

export function invoiceStatusLabel(status: string): string {
  switch (status) {
    case 'ISSUED':
    case 'DRAFT':
    case 'CANCELLED':
    case 'CREDIT_NOTED':
      return ft(`wiringFinance.history.invoiceStatus.${status}`);
    default:
      return status;
  }
}

export function invoiceTypeLabel(type: string): string {
  switch (type) {
    case 'SALE_RETAIL':
    case 'SALE_B2B':
    case 'PURCHASE_FARMER':
    case 'PAYOUT':
    case 'SUBSCRIPTION':
      return ft(`wiringFinance.invoices.type.${type}`);
    default:
      return type;
  }
}

export type InvoiceAction = 'Download' | 'Details' | 'History';

/** An issued invoice has a PDF; a cancelled one shows its history. */
export function invoiceActions(status: string): readonly InvoiceAction[] {
  if (status === 'ISSUED') return ['Download', 'Details'];
  return status === 'CANCELLED' ? ['History'] : ['Details'];
}

export interface InvoiceRow {
  id: string;
  title: string;
  status: string;
  tone: Tone;
  subtitle: string;
  actions: readonly InvoiceAction[];
}

export function invoiceRow(dto: InvoiceListItemDto): InvoiceRow {
  return {
    id: dto.id,
    title: ft('wiringFinance.invoices.title', { number: dto.invoiceNumber, order: orDash(dto.orderNumber) }),
    status: invoiceStatusLabel(dto.status),
    tone: INVOICE_TONE[dto.status] ?? 'muted',
    subtitle: ft('wiringFinance.invoices.subtitle', {
      buyer: orDash(dto.buyerName),
      type: invoiceTypeLabel(dto.invoiceType),
      amount: moneyText(dto.totalAmount),
      date: dayOnly(dto.issueDate),
    }),
    actions: invoiceActions(dto.status),
  };
}

/** Only the taxes the invoice charges. */
export function invoiceTaxRows(taxes: InvoiceTaxes): DetailRow[] {
  return (['cgst', 'sgst', 'igst'] as const)
    .filter((tax) => (paiseOf(taxes[tax]) ?? 0) !== 0)
    .map((tax) => ({ id: tax, label: ft(`billing.detail.${tax}`), value: moneyText(taxes[tax]) }));
}

export function invoiceInfoRows(i: InvoiceDetailDto): DetailRow[] {
  const order = i.adminContext?.order ?? null;
  return [
    { id: 'number', label: ft('billing.detail.invoiceNumber'), value: i.invoiceNumber },
    { id: 'order', label: ft('billing.detail.orderNumberFull'), value: orDash(i.orderNumber ?? order?.orderNumber) },
    { id: 'date', label: ft('billing.detail.date'), value: dayOnly(i.issueDate) },
    { id: 'channel', label: ft('billing.detail.salesChannel'), value: order === null ? NO_VALUE : channelLabel(order.channel) },
    { id: 'warehouse', label: ft('billing.detail.warehouse'), value: orDash(order?.warehouseName) },
    { id: 'type', label: ft('billing.detail.invoiceType'), value: invoiceTypeLabel(i.invoiceType) },
    { id: 'status', label: ft('billing.detail.status'), value: invoiceStatusLabel(i.status) },
    ...(i.buyerGstin ? [{ id: 'gstin', label: ft('billing.detail.buyerGstin'), value: i.buyerGstin }] : []),
    ...(i.placeOfSupply ? [{ id: 'supply', label: ft('billing.detail.placeOfSupply'), value: i.placeOfSupply }] : []),
  ];
}

export function invoiceAmountRows(i: InvoiceDetailDto): DetailRow[] {
  const discount = i.adminContext?.order?.discount;
  return [
    { id: 'taxable', label: ft('billing.detail.taxable'), value: moneyText(i.taxableAmount) },
    ...((paiseOf(discount) ?? 0) === 0 ? [] : [{ id: 'discount', label: ft('billing.detail.discount'), value: moneyText(discount) }]),
    ...invoiceTaxRows(i),
    { id: 'total', label: ft('billing.detail.total'), value: moneyText(i.totalAmount) },
  ];
}

function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'PENDING':
    case 'PAID':
    case 'PARTIALLY_PAID':
    case 'REFUNDED':
    case 'FAILED':
      return ft(`orders.payment.status.${status}`);
    default:
      return status;
  }
}

export function invoicePaymentRows(i: InvoiceDetailDto): DetailRow[] {
  const order = i.adminContext?.order ?? null;
  return [
    { id: 'paymentStatus', label: ft('billing.detail.paymentStatus'), value: order === null ? NO_VALUE : paymentStatusLabel(order.paymentStatus) },
    { id: 'paymentMethod', label: ft('billing.detail.paymentMethod'), value: order === null ? NO_VALUE : paymentMethodLabel(order.paymentMethod) },
  ];
}

export interface TimelineStep {
  id: string;
  title: string;
  time: string;
}

/** "Linked to order" only when the invoice names an order (BR-325). */
export function invoiceTimeline(i: InvoiceDetailDto): TimelineStep[] {
  const context = i.adminContext ?? null;
  return [
    { id: 'generated', title: ft('billing.detail.timeline.generated'), time: dayAndTime(context?.createdAt) },
    ...(context?.order ? [{ id: 'linked', title: ft('billing.detail.timeline.linked'), time: dayAndTime(context.order.placedAt) }] : []),
  ];
}

export function invoiceGeneratedBy(i: InvoiceDetailDto): string {
  const by = i.adminContext?.generatedBy ?? null;
  if (by === null) return NO_VALUE;
  return by.source === 'SYSTEM' ? ft('billing.detail.generatedBySystem') : orDash(by.staffName);
}

// ── Returns ──────────────────────────────────────────────

const RETURN_TONE: Readonly<Record<string, Tone>> = { APPROVED: 'ok', REFUNDED: 'ok', REJECTED: 'err' };

/** APPROVED is "Approved", never "Refunded"; only REFUNDED is. */
export function returnStatusLabel(status: string): string {
  switch (status) {
    case 'PENDING':
    case 'INSPECTED':
    case 'APPROVED':
    case 'REJECTED':
    case 'REFUND_PENDING_BANK':
    case 'REFUNDED':
      return ft(`wiringPayouts.returnStatus.${status}`);
    default:
      return ft('wiringPayouts.returnStatus.unknown');
  }
}

/** A label derived from the id (BR-91h): return_requests has no number column. */
export function returnReference(id: string): string {
  return `RET-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export interface ReturnRow {
  id: string;
  reference: string;
  status: string;
  tone: Tone;
  reason: string;
  created: string;
  action: string;
}

export function returnRow(dto: ReturnSummaryDto): ReturnRow {
  const closed = dto.status === 'REJECTED' || dto.status === 'REFUNDED';
  return {
    id: dto.id,
    reference: returnReference(dto.id),
    status: returnStatusLabel(dto.status),
    tone: RETURN_TONE[dto.status] ?? 'warn',
    reason: orDash(dto.reason),
    created: dayOnly(dto.createdAt),
    action: ft(closed ? 'wiringPayouts.returns.action.details' : 'wiringPayouts.returns.action.review'),
  };
}

/** Counts of the loaded rows are totals only once every page is in. */
export function returnsCounter(items: readonly ReturnSummaryDto[], complete: boolean): string {
  return ft('wiringPayouts.returns.counter', {
    count: complete ? items.length : NO_VALUE,
    pending: complete ? items.filter((r) => r.status === 'PENDING').length : NO_VALUE,
  });
}

export function returnTimeline(history: ReturnHistoryDto): TimelineStep[] {
  return history.items.map((entry) => ({
    id: entry.id,
    title: returnStatusLabel(entry.toStatus),
    time: entry.note ? `${dayAndTime(entry.createdAt)} · ${entry.note}` : dayAndTime(entry.createdAt),
  }));
}

export function returnOrderRows(order: ReturnOrderDto | undefined): DetailRow[] {
  return [
    { id: 'orderId', label: ft('finance.web.return.orderId'), value: orDash(order?.orderNumber) },
    { id: 'orderDate', label: ft('finance.web.return.orderDate'), value: dayOnly(order?.placedAt) },
    { id: 'warehouse', label: ft('finance.web.return.warehouse'), value: orDash(order?.warehouse?.name) },
    { id: 'orderType', label: ft('finance.web.return.orderType'), value: order === undefined ? NO_VALUE : channelLabel(order.channel) },
    { id: 'payment', label: ft('finance.web.return.payment'), value: order === undefined ? NO_VALUE : paymentStatusLabel(order.paymentStatus) },
  ];
}

// ── Transaction history ──────────────────────────────────

export interface HistoryRow {
  id: string;
  /** What the row opens: the live detail of its own record. */
  target: FinanceTarget;
  /** Newest first: an ISO day or instant. */
  sortKey: string;
  title: string;
  badge: string;
  tone: Tone;
  lines: readonly [string, string, string, string];
}

/** Nobody is named on these rows, so "Updated by" is always the dash. */
const amountLine = (amount: string): string => ft('wiringFinance.history.amountBy', { amount: moneyText(amount), by: NO_VALUE });

function invoiceEvent(i: InvoiceListItemDto): HistoryRow {
  const status = invoiceStatusLabel(i.status);
  return {
    id: `inv-${i.id}`,
    target: { view: 'invoice', id: i.id, from: 'history' },
    sortKey: i.issueDate,
    title: ft('wiringFinance.history.invoiceTitle', { number: i.invoiceNumber }),
    badge: status,
    tone: INVOICE_TONE[i.status] ?? 'muted',
    lines: [
      ft('wiringFinance.history.when', { date: dayOnly(i.issueDate), kind: invoiceTypeLabel(i.invoiceType) }),
      NO_VALUE,
      ft('wiringFinance.history.orderStatus', { order: NO_VALUE, status }),
      amountLine(i.totalAmount),
    ],
  };
}

function saleEvent(s: RevenueItemDto): HistoryRow {
  return {
    id: `rev-${s.orderId}`,
    target: { view: 'sale', id: s.orderId, from: 'history' },
    sortKey: s.completedAt,
    title: ft('wiringFinance.history.saleTitle', { number: NO_VALUE }),
    badge: s.paymentStatus,
    tone: s.paymentStatus === 'PAID' ? 'ok' : 'warn',
    lines: [
      ft('wiringFinance.history.when', { date: dayOnly(s.completedAt), kind: s.channel }),
      NO_VALUE,
      ft('wiringFinance.history.payment', { method: s.paymentMethod }),
      amountLine(s.totalAmount),
    ],
  };
}

function expenseEvent(e: ExpenseDto): HistoryRow {
  return {
    id: `exp-${e.id}`,
    target: { view: 'expense', id: e.id, from: 'history' },
    sortKey: e.expenseDate,
    title: ft('wiringFinance.history.expenseTitle', { category: e.category }),
    badge: ft(`wiringFinance.expenses.status.${e.status}`),
    tone: e.status === 'REJECTED' ? 'err' : 'muted',
    lines: [
      ft('wiringFinance.history.when', { date: dayOnly(e.expenseDate), kind: ft('wiringFinance.history.expenseKind') }),
      orDash(e.vendor),
      ft('wiringFinance.history.payment', { method: orDash(e.paymentMethod) }),
      amountLine(e.amount),
    ],
  };
}

/** One page of each source, newest first. ISO days and instants compare as text. */
export function historyRows(invoices: readonly InvoiceListItemDto[], revenue: readonly RevenueItemDto[], expenses: readonly ExpenseDto[]): HistoryRow[] {
  return [...invoices.map(invoiceEvent), ...revenue.map(saleEvent), ...expenses.map(expenseEvent)].sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}
