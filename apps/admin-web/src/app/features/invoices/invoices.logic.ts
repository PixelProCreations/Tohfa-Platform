/**
 * Pure logic behind Accounts & Finance → Invoices & GST Billing (design 33.png).
 *
 * No Angular imports, so it is unit-tested directly (apps/admin-web/test/invoices.logic.test.ts).
 * Every amount is integer paise (root CLAUDE.md §2.2); rendering goes through the shared `Money`
 * formatter. GST follows BR-98: computed once per invoice, half-up on integer paise, with the rate
 * passed in (it is `system_config` data, never a constant here). Filtering is convenience only: what
 * a role may see is decided server-side (`invoice.view_own` scope, BR-30 / BR-36).
 */
import { allocate, format, fromPaise, toPaise } from '@tohfa/shared-types';

export type InvoiceStatus = 'ISSUED' | 'DRAFT' | 'CANCELLED';
/** The design's "Customer Type / Channel" pill. */
export type InvoiceChannel = 'B2B' | 'HORECA' | 'ONLINE' | 'MARKET_SALE' | 'DIRECT_SALE';
export type CustomerType = 'B2B' | 'HORECA' | 'RETAIL';
export type InvoiceEventKind = 'CREATED' | 'ISSUED' | 'CANCELLED';

export type InvoiceEvent = {
  kind: InvoiceEventKind;
  /** `YYYY-MM-DDTHH:mm`, Asia/Kolkata wall time. */
  at: string;
  note: string | null;
};

export type InvoiceRow = {
  id: string;
  /** null while the invoice is a draft (the design shows "—"). */
  invoiceNumber: string | null;
  salesOrder: string;
  customerName: string;
  gstin: string | null;
  channel: InvoiceChannel;
  customerType: CustomerType;
  /** `YYYY-MM-DD`. */
  invoiceDate: string;
  taxablePaise: number;
  gstPaise: number;
  totalPaise: number;
  status: InvoiceStatus;
  cancelReason: string | null;
  warehouse: string;
  history: readonly InvoiceEvent[];
};

export interface InvoiceFilter {
  query: string;
  status: InvoiceStatus | '';
  /** `YYYY-MM`, or '' for every month. */
  month: string;
  channel: InvoiceChannel | '';
  customerType: CustomerType | '';
}

export const EMPTY_INVOICE_FILTER: InvoiceFilter = {
  query: '',
  status: '',
  month: '',
  channel: '',
  customerType: '',
};

export interface InvoiceKpis {
  total: number;
  issued: number;
  draft: number;
  cancelled: number;
  /** Sum of totals over issued and draft invoices; a cancelled invoice is not value. */
  valuePaise: number;
}

export const INVOICE_STATUSES: readonly InvoiceStatus[] = ['ISSUED', 'DRAFT', 'CANCELLED'];
export const INVOICE_CHANNELS: readonly InvoiceChannel[] = ['B2B', 'HORECA', 'ONLINE', 'MARKET_SALE', 'DIRECT_SALE'];
export const CUSTOMER_TYPES: readonly CustomerType[] = ['B2B', 'HORECA', 'RETAIL'];

/** Badge class per status (theme.css). */
export const INVOICE_STATUS_BADGE: Readonly<Record<InvoiceStatus, string>> = {
  ISSUED: 'tohfa-badge-success',
  DRAFT: 'tohfa-badge-warning',
  CANCELLED: 'tohfa-badge-danger',
};

export const INVOICE_STATUS_ICON: Readonly<Record<InvoiceStatus, string>> = {
  ISSUED: 'check_circle',
  DRAFT: 'edit',
  CANCELLED: 'cancel',
};

/** Pill class per channel (theme.css badges). */
export const CHANNEL_BADGE: Readonly<Record<InvoiceChannel, string>> = {
  B2B: 'tohfa-badge-info',
  HORECA: 'tohfa-badge-amber-tint',
  ONLINE: 'tohfa-badge-purple',
  MARKET_SALE: 'tohfa-badge-success',
  DIRECT_SALE: 'tohfa-badge-neutral',
};

function assertPaise(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be integer paise, got ${String(value)}`);
}

/**
 * BR-98: `gst = round_half_up(taxable × rate / 100)` in integer arithmetic, `total = taxable + gst`.
 * The rate must be a whole percent (18), which keeps the arithmetic exact.
 */
export function gstSplit(taxablePaise: number, ratePercent: number): { gstPaise: number; totalPaise: number } {
  assertPaise(taxablePaise, 'taxable');
  assertPaise(ratePercent, 'rate');
  const gstPaise = Math.floor((taxablePaise * ratePercent + 50) / 100);
  return { gstPaise, totalPaise: taxablePaise + gstPaise };
}

/** Intra-state supply: CGST and SGST are equal halves that always sum back to the GST exactly. */
export function splitCgstSgst(gstPaise: number): { cgstPaise: number; sgstPaise: number } {
  assertPaise(gstPaise, 'gst');
  const [cgst, sgst] = allocate(fromPaise(gstPaise), [1, 1]);
  return { cgstPaise: toPaise(cgst ?? fromPaise(0)), sgstPaise: toPaise(sgst ?? fromPaise(0)) };
}

export type TaxSplit =
  | { kind: 'INTRA'; cgstPaise: number; sgstPaise: number }
  | { kind: 'INTER'; igstPaise: number };

/**
 * Place of supply: a buyer GSTIN from another state (its first two digits) is inter-state, so the
 * whole GST is IGST; otherwise (same state, or no GSTIN: a local retail buyer) it is CGST + SGST.
 */
export function taxSplit(gstin: string | null, gstPaise: number, homeStateCode: string): TaxSplit {
  if (gstin !== null && gstin.slice(0, 2) !== homeStateCode) return { kind: 'INTER', igstPaise: gstPaise };
  return { kind: 'INTRA', ...splitCgstSgst(gstPaise) };
}

/** `₹2,84,600.00`; with `whole`, a round rupee amount drops its `.00` (`₹2,84,600`). */
export function formatRupees(paise: number, options: { whole?: boolean } = {}): string {
  const text = format(fromPaise(paise));
  return options.whole === true && paise % 100 === 0 ? text.slice(0, -3) : text;
}

/** `7400.00`: the plain decimal used in the downloaded file. */
export function plainRupees(paise: number): string {
  return fromPaise(paise);
}

export function invoiceKpis(rows: readonly InvoiceRow[]): InvoiceKpis {
  const k: InvoiceKpis = { total: rows.length, issued: 0, draft: 0, cancelled: 0, valuePaise: 0 };
  for (const r of rows) {
    if (r.status === 'ISSUED') k.issued += 1;
    else if (r.status === 'DRAFT') k.draft += 1;
    else k.cancelled += 1;
    if (r.status !== 'CANCELLED') k.valuePaise += r.totalPaise;
  }
  return k;
}

export function filterInvoices(rows: readonly InvoiceRow[], f: InvoiceFilter): InvoiceRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (q === '' ||
        (r.invoiceNumber ?? '').toLowerCase().includes(q) ||
        r.salesOrder.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q)) &&
      (f.status === '' || r.status === f.status) &&
      (f.month === '' || r.invoiceDate.startsWith(f.month)) &&
      (f.channel === '' || r.channel === f.channel) &&
      (f.customerType === '' || r.customerType === f.customerType),
  );
}

/** One page; an out-of-range page is clamped to the nearest valid one. */
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const p = Math.min(Math.max(1, page), last);
  return rows.slice((p - 1) * pageSize, p * pageSize);
}

export function clampPage(total: number, page: number, pageSize: number): number {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
}

/** Distinct `YYYY-MM` months of the given dates, newest first (the Date Range select). */
export function monthOptions(rows: readonly { invoiceDate: string }[]): string[] {
  return [...new Set(rows.map((r) => r.invoiceDate.slice(0, 7)))].sort().reverse();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-10` → `Oct 2026`. */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1] ?? ''} ${y ?? ''}`.trim();
}

/** `2026-10-05` → `5 Oct 2026`; `pad` gives `05 Oct 2026`. */
export function formatDate(date: string, pad = false): string {
  const [y, m, d] = date.slice(0, 10).split('-');
  if (!y || !m || !d) return date;
  return `${pad ? d : String(Number(d))} ${MONTHS[Number(m) - 1] ?? ''} ${y}`;
}

/** `2026-09-25T10:35` → `25 Sep, 10:35 AM`. */
export function formatDateTime(at: string): string {
  const [date, time] = at.split('T');
  const [, m, d] = (date ?? '').split('-');
  const [hh, mm] = (time ?? '00:00').split(':');
  const h = Number(hh);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? ''}, ${String(h12).padStart(2, '0')}:${mm ?? '00'} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Invoice numbers are gap-free (BR-98g): the next is one past the highest issued so far. */
export function nextInvoiceNumber(existing: readonly (string | null)[], year = '2026'): string {
  const prefix = `INV-${year}-`;
  let max = 0;
  for (const n of existing) {
    if (n?.startsWith(prefix)) max = Math.max(max, Number(n.slice(prefix.length)) || 0);
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

export function issueInvoice(row: InvoiceRow, invoiceNumber: string, at: string): InvoiceRow {
  if (row.status !== 'DRAFT') throw new Error('INVALID_STATE_TRANSITION');
  return {
    ...row,
    invoiceNumber,
    status: 'ISSUED',
    history: [...row.history, { kind: 'ISSUED', at, note: invoiceNumber }],
  };
}

export function cancelInvoice(row: InvoiceRow, reason: string, at: string): InvoiceRow {
  if (row.status !== 'ISSUED') throw new Error('INVALID_STATE_TRANSITION');
  const trimmed = reason.trim();
  if (trimmed === '') throw new Error('REASON_REQUIRED');
  return {
    ...row,
    status: 'CANCELLED',
    cancelReason: trimmed,
    history: [...row.history, { kind: 'CANCELLED', at, note: trimmed }],
  };
}

/** Row labels of the downloaded file; the strings live in invoices.strings.ts. */
export interface InvoiceFileLabels {
  header: string;
  draft: string;
  invoiceNumber: string;
  salesOrder: string;
  invoiceDate: string;
  seller: string;
  customer: string;
  gstin: string;
  status: string;
  taxable: string;
  cgst: (half: number) => string;
  sgst: (half: number) => string;
  igst: (rate: number) => string;
  gst: (rate: number) => string;
  total: string;
}

/**
 * The client-side download (mock for `GET /invoices/{id}/download`): a CSV with TOHFA as the seller
 * (BR-16b) and the intra-state CGST/SGST split.
 */
export function invoiceFile(
  row: InvoiceRow,
  ratePercent: number,
  homeStateCode: string,
  seller: string,
  l: InvoiceFileLabels,
): string {
  const split = taxSplit(row.gstin, row.gstPaise, homeStateCode);
  const half = ratePercent / 2;
  const cell = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines: [string, string][] = [
    [l.invoiceNumber, row.invoiceNumber ?? l.draft],
    [l.salesOrder, row.salesOrder],
    [l.invoiceDate, row.invoiceDate],
    [l.seller, seller],
    [l.customer, row.customerName],
    [l.gstin, row.gstin ?? ''],
    [l.status, row.status],
    [l.taxable, plainRupees(row.taxablePaise)],
    ...((split.kind === 'INTRA'
      ? [
          [l.cgst(half), plainRupees(split.cgstPaise)],
          [l.sgst(half), plainRupees(split.sgstPaise)],
        ]
      : [[l.igst(ratePercent), plainRupees(split.igstPaise)]]) satisfies [string, string][]),
    [l.gst(ratePercent), plainRupees(row.gstPaise)],
    [l.total, plainRupees(row.totalPaise)],
  ];
  return [l.header, ...lines.map(([k, v]) => `${cell(k)},${cell(v)}`)].join('\n') + '\n';
}
