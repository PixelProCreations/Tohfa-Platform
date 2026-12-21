/**
 * The invoice API rows -> the billing screens' types. Pure (no React), so
 * plain-Node vitest covers every rule (../../../tests/mappers_invoices.test.ts).
 *
 * Money becomes integer paise (parseMoney/toPaise through the order area's
 * moneyToPaise) and a line quantity integer grams (parseKgToGrams), read as
 * text and never through float maths. A figure the server did not send shows
 * as "no value", never as 0.
 *
 * Nothing is recomputed: the taxable value, each tax component and the total
 * are the invoice's own figures (the signed PDF is the document of record,
 * BR-36). The app adds nothing up.
 *
 * Every mapper is an allow-list: it copies named fields only, so a customer,
 * farm or farmer field a future server might add can never reach a screen
 * (BR-16). Statuses and types go through exhaustive tables with a fallback.
 */
import type { Paise } from '@tohfa/shared-types';
import type {
  InvoiceAdminContextDto,
  InvoiceDetailDto,
  InvoiceLineDto,
  InvoiceListItemDto,
  InvoiceStatus,
  InvoiceSummaryDto,
  InvoiceType,
} from '../../../api/invoices';
import type { SaleChannel, SaleDto, SaleListItemDto } from '../../../api/sales';
import { t, type TranslationKey } from '../../../i18n';
import { formatPaise } from '../../../money/paise';
import { formatKg, parseKgToGrams } from '../../../money/quantity';
import type { AdminTone } from '../../../theme';
import { formatAdminDate, formatAdminDay } from '../../../utils/datetime';
import { CHANNEL_TABLE } from '../customers/mappers';
import { moneyToPaise, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from '../orders/mappers';
import type {
  BillingRouteParams,
  InvoiceDayGroup,
  InvoiceDetailView,
  InvoiceHistoryChip,
  InvoiceKpiView,
  InvoiceLineView,
  InvoiceOrderContext,
  InvoiceOrderRef,
  InvoiceRow,
  InvoiceTaxRow,
  InvoiceTransactionRecord,
  InvoiceUiStatus,
  WizardSaleView,
} from './types';

function has<K extends string>(table: Readonly<Record<K, unknown>>, key: string): key is K {
  return Object.prototype.hasOwnProperty.call(table, key);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** docs/openapi.yaml Invoice.issueDate is a calendar date. */

function noValue(): string {
  return t('billing.noValue');
}

function paiseLabel(paise: Paise | null): string {
  return paise === null ? noValue() : formatPaise(paise);
}

/**
 * A line quantity in integer grams. The spec sends a kg string; the server
 * sends a JSON number today, which is read through its shortest text form
 * (1.25 -> "1.25"), so no float arithmetic ever touches it. Anything that is
 * not a plain kg value (an exponent, a unit) is null.
 */
function gramsOf(value: unknown): number | null {
  if (typeof value === 'string') return parseKgToGrams(value);
  if (typeof value === 'number' && Number.isFinite(value)) return parseKgToGrams(String(value));
  return null;
}

// ─── Ids and filters ─────────────────────────────────────────────────────────

/**
 * An invoice uuid, or undefined. Hosts that still pass a sample invoice
 * number ('INV-2026-001245') get "not found" instead of a request (BR-36: the
 * server answers 404 for anything it does not show this caller anyway).
 */
export function invoiceIdParam(value: unknown): string | undefined {
  return typeof value === 'string' && UUID_RE.test(value) ? value : undefined;
}

/** docs/openapi.yaml listInvoices `type`: the history chips filter on the server. */
const HISTORY_TYPE: Readonly<Record<InvoiceHistoryChip, InvoiceType | undefined>> = {
  All: undefined,
  Retail: 'SALE_RETAIL',
  B2B: 'SALE_B2B',
};

export function historyTypeFilter(chip: InvoiceHistoryChip): InvoiceType | undefined {
  return HISTORY_TYPE[chip];
}

/**
 * Where the Main hub's GST Invoice tile goes (M9-05): the history layout on
 * its B2B chip, i.e. GET /invoices?type=SALE_B2B. GST applies only to B2B and
 * Horeca sales (BR-15), and the chip stays visible, so the filter is never a
 * hidden one. Viewing only: there is no create-invoice route.
 */
export const GST_INVOICE_LIST_PARAMS: Readonly<BillingRouteParams> = { layout: 'history', historyChip: 'B2B' };

// ─── Status and type ─────────────────────────────────────────────────────────

/** docs/openapi.yaml Invoice.status, every value, 1:1. */
export const INVOICE_STATUS_TABLE: Readonly<Record<InvoiceStatus, InvoiceUiStatus>> = {
  DRAFT: 'draft',
  ISSUED: 'issued',
  CANCELLED: 'cancelled',
  CREDIT_NOTED: 'creditNoted',
};

const INVOICE_STATUS_LABEL: Readonly<Record<InvoiceUiStatus, TranslationKey>> = {
  issued: 'billing.status.issued',
  draft: 'billing.status.draft',
  cancelled: 'billing.status.cancelled',
  creditNoted: 'billing.status.creditNoted',
  unknown: 'billing.status.unknown',
};

const INVOICE_STATUS_TONE: Readonly<Record<InvoiceUiStatus, AdminTone>> = {
  issued: 'success',
  draft: 'warning',
  cancelled: 'danger',
  creditNoted: 'info',
  unknown: 'brandSoft',
};

export function invoiceStatusOf(status: string): InvoiceUiStatus {
  return has(INVOICE_STATUS_TABLE, status) ? INVOICE_STATUS_TABLE[status] : 'unknown';
}

/** docs/openapi.yaml InvoiceType, every value. */
export const INVOICE_TYPE_TABLE: Readonly<Record<InvoiceType, TranslationKey>> = {
  SALE_RETAIL: 'billing.type.SALE_RETAIL',
  SALE_B2B: 'billing.type.SALE_B2B',
  PURCHASE_FARMER: 'billing.type.PURCHASE_FARMER',
  PAYOUT: 'billing.type.PAYOUT',
  SUBSCRIPTION: 'billing.type.SUBSCRIPTION',
};

function invoiceTypeLabel(type: string): string {
  return has(INVOICE_TYPE_TABLE, type) ? t(INVOICE_TYPE_TABLE[type]) : noValue();
}

function issueDateLabel(date: unknown): string {
  if (typeof date !== 'string') return noValue();
  // The server's issue date is a calendar day, but it reaches JSON either as 'YYYY-MM-DD' or as the instant
  // of that day's IST midnight ('2026-12-14T18:30:00.000Z'): formatAdminDay reads both as the IST day, and
  // anything that is not a date is '' (the dash).
  return formatAdminDay(date) || noValue();
}

// ─── Rows ────────────────────────────────────────────────────────────────────

/** A non-empty trimmed string, else null. */
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** BR-325: a GET /invoices row's buyer name (BR-128 rule, never a mobile), or null for the dash. */
export function invoiceListBuyer(dto: InvoiceListItemDto): string | null {
  return textOrNull(dto.buyerName);
}

/** BR-325: a GET /invoices row's order number, or null for the dash. */
export function invoiceListOrderNumber(dto: InvoiceListItemDto): string | null {
  return textOrNull(dto.orderNumber);
}

export function toInvoiceRow(dto: InvoiceListItemDto): InvoiceRow {
  const status = invoiceStatusOf(dto.status);
  const amountPaise = moneyToPaise(dto.totalAmount);
  return {
    buyerName: invoiceListBuyer(dto),
    orderNumber: invoiceListOrderNumber(dto),
    id: dto.id,
    invoiceNumber: dto.invoiceNumber,
    typeLabel: invoiceTypeLabel(dto.invoiceType),
    status,
    statusLabel: t(INVOICE_STATUS_LABEL[status]),
    tone: INVOICE_STATUS_TONE[status],
    amountPaise,
    amountLabel: paiseLabel(amountPaise),
    issueDate: typeof dto.issueDate === 'string' ? dto.issueDate : '',
    issueDateLabel: issueDateLabel(dto.issueDate),
  };
}

function toLine(dto: InvoiceLineDto, index: number): InvoiceLineView {
  const qtyGrams = gramsOf(dto.qty);
  const unitPricePaise = moneyToPaise(dto.unitPrice);
  const totalPaise = moneyToPaise(dto.total);
  return {
    key: String(index),
    description: typeof dto.description === 'string' ? dto.description : noValue(),
    hsnCode: typeof dto.hsnCode === 'string' && dto.hsnCode !== '' ? dto.hsnCode : null,
    qtyGrams,
    qtyLabel: qtyGrams === null ? noValue() : formatKg(qtyGrams),
    unitPricePaise,
    unitPriceLabel: paiseLabel(unitPricePaise),
    totalPaise,
    totalLabel: paiseLabel(totalPaise),
    unitLabel: textOrNull(dto.unit),
  };
}

/** A label from one of the shared tables, or null (the dash) for a value the app does not know. */
function tableLabel(table: Readonly<Record<string, TranslationKey>>, value: unknown): string | null {
  const key = typeof value === 'string' && has(table, value) ? table[value] : undefined;
  return key === undefined ? null : t(key);
}

function instantLabel(iso: unknown, now: Date): string | null {
  if (typeof iso !== 'string' || iso === '') return null;
  const label = formatAdminDate(iso, now);
  return label === '' ? null : label;
}

/**
 * BR-325 "Generated by": the i18n "System" for a SYSTEM issue (checkout, the
 * buyer's own action, no issuer; the server never names a customer here), the
 * staff member's name for a STAFF issue, else null (the dash).
 */
function generatedByLabel(generatedBy: InvoiceAdminContextDto['generatedBy'] | undefined): string | null {
  if (generatedBy === null || generatedBy === undefined) return null;
  if (generatedBy.source === 'SYSTEM') return t('billing.detail.generatedBySystem');
  if (generatedBy.source === 'STAFF') return textOrNull(generatedBy.staffName);
  return null;
}

/**
 * BR-325: the admin figures, picked by name from `adminContext` (an
 * allow-list: nothing else the block might carry is read). Without the block
 * (a non-admin read or an older server) every figure is null.
 */
function adminFigures(context: InvoiceAdminContextDto | null | undefined, now: Date) {
  const order = context?.order ?? null;
  const discountPaise = order === null ? null : moneyToPaise(order.discount);
  return {
    orderNumber: textOrNull(order?.orderNumber),
    customerCode: textOrNull(context?.customerCode),
    salesChannelLabel: order === null ? null : tableLabel(CHANNEL_TABLE, order.channel),
    warehouseName: textOrNull(order?.warehouseName),
    paymentStatusLabel: order === null ? null : tableLabel(PAYMENT_STATUS_LABEL, order.paymentStatus),
    paymentMethodLabel: order === null ? null : tableLabel(PAYMENT_METHOD_LABEL, order.paymentMethod),
    // No order: no discount to show (the row is hidden, never an invented 0).
    discountLabel: order === null ? null : paiseLabel(discountPaise),
    generatedAtLabel: context === null || context === undefined ? null : instantLabel(context.createdAt, now),
    linkedAtLabel: order === null ? null : instantLabel(order.placedAt, now),
    generatedByLabel: generatedByLabel(context?.generatedBy),
  };
}

const TAX_LABEL: Readonly<Record<InvoiceTaxRow['key'], TranslationKey>> = {
  cgst: 'billing.detail.cgst',
  sgst: 'billing.detail.sgst',
  igst: 'billing.detail.igst',
};

/** The tax components the invoice carries, in CGST, SGST, IGST order; a zero or invalid one is left out. */
function taxRows(dto: InvoiceDetailDto): InvoiceTaxRow[] {
  const rows: InvoiceTaxRow[] = [];
  for (const key of ['cgst', 'sgst', 'igst'] as const) {
    const paise = moneyToPaise(dto[key]);
    if (paise === null || paise === 0) continue;
    rows.push({ key, label: t(TAX_LABEL[key]), paise, amountLabel: formatPaise(paise) });
  }
  return rows;
}

/** A buyer field of the detail: a non-empty string, else null (BR-128). */
function buyerText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export function toInvoiceDetail(dto: InvoiceDetailDto, now: Date = new Date()): InvoiceDetailView {
  const row = toInvoiceRow(dto);
  const taxablePaise = moneyToPaise(dto.taxableAmount);
  return {
    ...row,
    ...adminFigures(dto.adminContext, now),
    orderId: typeof dto.orderId === 'string' && UUID_RE.test(dto.orderId) ? dto.orderId : null,
    buyerName: buyerText(dto.buyerName),
    buyerGstin: buyerText(dto.buyerGstin),
    placeOfSupply: typeof dto.placeOfSupply === 'string' && dto.placeOfSupply !== '' ? dto.placeOfSupply : null,
    gstApplicable: dto.gstApplicable === true,
    gstInclusive: dto.gstInclusive === true,
    lines: Array.isArray(dto.lines) ? dto.lines.map(toLine) : [],
    taxablePaise,
    taxableLabel: paiseLabel(taxablePaise),
    taxRows: taxRows(dto),
    totalPaise: row.amountPaise,
    totalLabel: row.amountLabel,
  };
}

/**
 * The Order No. and Customer rows of an order's invoice (M5-18). Since BR-325
 * an admin read carries the order number in `adminContext`; this is the
 * fallback when it does not: the number comes
 * from the order detail the screen already holds, and only when the invoice
 * names that very order: a stale or mismatched order never labels another
 * invoice. The detail screen prefers the invoice's own buyerName (BR-128) and
 * uses this order's buyer name only as a fallback. A mobile never reaches the
 * invoice view (BR-92).
 */
export function invoiceOrderContext(
  invoice: Pick<InvoiceDetailView, 'orderId'>,
  order: InvoiceOrderRef | undefined,
): InvoiceOrderContext | null {
  if (order === undefined || invoice.orderId === null || invoice.orderId !== order.id) return null;
  const name = order.buyerName.trim();
  return { orderNumber: order.orderNumber, customerName: name === '' ? null : name };
}

// ─── KPI tiles ─────────────────────────────────────────────────────

/** The count of one invoice status in a summary, or null when the summary did not carry it. */
function statusCount(summary: InvoiceSummaryDto | undefined, status: InvoiceStatus): number | null {
  if (summary === undefined || !Array.isArray(summary.byStatus)) return null;
  const bucket = summary.byStatus.find((entry) => entry.status === status);
  return bucket === undefined || !Number.isFinite(bucket.count) ? null : bucket.count;
}

function countLabel(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : noValue();
}

/**
 * The hub's four KPI tiles (M9-S01) from GET /invoices/summary: `all` is the
 * caller's whole visible set, `today` the same summary asked for today's
 * issue date. Nothing is added up here — each figure is the server's own.
 * "Failed" has no source: docs/openapi.yaml InvoiceStatus has no such value,
 * and calling a cancelled invoice failed would be inventing a meaning, so the
 * tile renders the dash.
 */
export function toInvoiceKpis(all: InvoiceSummaryDto | undefined, today: InvoiceSummaryDto | undefined): InvoiceKpiView {
  return {
    today: countLabel(today?.count),
    generated: countLabel(statusCount(all, 'ISSUED')),
    pending: countLabel(statusCount(all, 'DRAFT')),
    failed: noValue(),
  };
}

/** The history layout: rows grouped by issue day, in the order the server sent them (newest first). */
export function groupInvoicesByDay(rows: readonly InvoiceRow[]): InvoiceDayGroup[] {
  const groups: InvoiceDayGroup[] = [];
  const byDay = new Map<string, InvoiceDayGroup>();
  for (const row of rows) {
    let group = byDay.get(row.issueDate);
    if (group === undefined) {
      group = { day: row.issueDate, label: row.issueDateLabel, rows: [] };
      byDay.set(row.issueDate, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

// ─── Generate Invoice: the sales to invoice ──────────────────────────────────

/** The sale type the picker and the wizard show, by sales channel. */
const SALE_CHANNEL_LABEL: Readonly<Record<SaleChannel, string>> = {
  DIRECT: 'Retail Sale',
  MARKET: 'Market Sale',
};

function saleTypeLabel(channel: string): string {
  return has(SALE_CHANNEL_LABEL, channel) ? SALE_CHANNEL_LABEL[channel] : noValue();
}

/**
 * The invoice type a sale's invoice carries. B2B sales are invoiced as B2B;
 * every other sale (direct, market) is a retail sale. The server defaults to
 * SALE_RETAIL, so only the B2B case has to be said.
 */
export function invoiceTypeForSale(saleType: string): InvoiceType {
  return saleType === 'B2B Sale' ? 'SALE_B2B' : 'SALE_RETAIL';
}

/**
 * One completed sale of GET /admin/sales as a picker row. A sale is selectable
 * only while it has no invoice (`invoiceNumber` null): the server list is asked
 * for completed sales only (PICKED_UP), so every row is either still to invoice
 * ('Completed') or already invoiced ('Invoice Exists'). Allow-list: a buyer's
 * mobile or any farm field never reaches the row (BR-90, BR-92).
 */
export function toInvoiceTransaction(dto: SaleListItemDto): InvoiceTransactionRecord {
  const paise = moneyToPaise(dto.total);
  return {
    id: dto.id,
    orderNumber: dto.saleNumber,
    customerName: typeof dto.buyer?.name === 'string' && dto.buyer.name !== '' ? dto.buyer.name : noValue(),
    amount: paiseLabel(paise),
    status: dto.invoiceNumber === null ? 'Completed' : 'Invoice Exists',
    saleType: saleTypeLabel(dto.channel),
    warehouseId: dto.warehouseId,
  };
}

function gradeLabel(grade: string): string {
  if (grade === 'REJECT') return 'Reject';
  return grade.startsWith('GRADE_') ? `Grade ${grade.slice('GRADE_'.length)}` : noValue();
}

/** The sale the wizard is invoicing, as the strings its steps draw (the server's own figures, nothing added up). */
export function toWizardSale(dto: SaleDto): WizardSaleView {
  return {
    items: (Array.isArray(dto.items) ? dto.items : []).map((line, index) => {
      const grams = gramsOf(line.qtyKg);
      return {
        key: String(index),
        name: typeof line.name === 'string' ? line.name : noValue(),
        grade: gradeLabel(String(line.grade)),
        quantity: grams === null ? noValue() : formatKg(grams),
        unitPrice: paiseLabel(moneyToPaise(line.unitPrice)),
        lineTotal: paiseLabel(moneyToPaise(line.lineTotal)),
      };
    }),
    subtotal: paiseLabel(moneyToPaise(dto.totals?.subtotal)),
    gst: paiseLabel(moneyToPaise(dto.totals?.gst)),
    total: paiseLabel(moneyToPaise(dto.totals?.total)),
    paymentStatus: typeof dto.paymentStatus === 'string' ? dto.paymentStatus : noValue(),
    customerName: typeof dto.buyer?.name === 'string' && dto.buyer.name !== '' ? dto.buyer.name : noValue(),
    customerCode: dto.buyer?.customerCode ?? noValue(),
    contact: dto.buyer?.mobileMasked ?? noValue(),
  };
}
