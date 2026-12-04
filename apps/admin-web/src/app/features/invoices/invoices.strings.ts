/**
 * UI string catalogue for Invoices & GST Billing (design 33.png). Per root CLAUDE.md §2.7 strings do
 * not live in components.
 */
import type { CustomerType, InvoiceChannel, InvoiceEventKind, InvoiceFileLabels, InvoiceStatus } from './invoices.logic';

const STATUS: Readonly<Record<InvoiceStatus, string>> = {
  ISSUED: 'Issued',
  DRAFT: 'Draft',
  CANCELLED: 'Cancelled',
};

const CHANNEL: Readonly<Record<InvoiceChannel, string>> = {
  B2B: 'B2B',
  HORECA: 'HORECA',
  ONLINE: 'Online',
  MARKET_SALE: 'Market Sale',
  DIRECT_SALE: 'Direct Sale',
};

const CUSTOMER_TYPE: Readonly<Record<CustomerType, string>> = {
  B2B: 'B2B',
  HORECA: 'HORECA',
  RETAIL: 'Retail',
};

const EVENT: Readonly<Record<InvoiceEventKind, string>> = {
  CREATED: 'Draft created',
  ISSUED: 'Invoice issued',
  CANCELLED: 'Invoice cancelled',
};

const FILE: InvoiceFileLabels = {
  header: 'Field,Value',
  draft: 'DRAFT',
  invoiceNumber: 'Invoice Number',
  salesOrder: 'Sales Order',
  invoiceDate: 'Invoice Date',
  seller: 'Seller',
  customer: 'Customer',
  gstin: 'Customer GSTIN',
  status: 'Status',
  taxable: 'Taxable Amount',
  cgst: (half) => `CGST (${half}%)`,
  sgst: (half) => `SGST (${half}%)`,
  igst: (rate) => `IGST (${rate}%)`,
  gst: (rate) => `GST (${rate}%)`,
  total: 'Total Amount',
};

export const INVOICES_STRINGS = {
  NOT_AVAILABLE: '—',
  STATUS,
  CHANNEL,
  CUSTOMER_TYPE,
  EVENT,
  FILE,
  /** Seller named on every customer invoice (BR-16b: TOHFA, never the farm). */
  SELLER: 'TOHFA',

  TITLE: 'Invoices & GST Billing',
  SUBTITLE: 'View, download and manage customer invoices and GST billing records.',

  KPI_REGION: 'Invoice summary',
  KPI_TOTAL: 'Total Invoices',
  KPI_ISSUED: 'Issued',
  KPI_DRAFT: 'Draft',
  KPI_CANCELLED: 'Cancelled',
  KPI_VALUE: 'Total Invoice Value',

  FILTERS_REGION: 'Invoice filters',
  SEARCH_LABEL: 'Search invoices',
  SEARCH_PLACEHOLDER: 'Search by Invoice ID, Sales Order ID or Customer...',
  FILTER_STATUS: 'Status',
  FILTER_DATE: 'Date Range',
  FILTER_CHANNEL: 'Sales Channel',
  FILTER_CUSTOMER_TYPE: 'Customer Type',
  ALL_STATUSES: 'Status',
  ALL_DATES: 'Date Range',
  ALL_CHANNELS: 'Sales Channel',
  ALL_TYPES: 'Customer Type',

  COL_NUMBER: 'Invoice Number',
  COL_SO: 'Sales Order',
  COL_CUSTOMER: 'Customer',
  COL_TYPE: 'Customer Type / Channel',
  COL_DATE: 'Invoice Date',
  COL_TAXABLE: 'Taxable Amount',
  colGst: (rate: number): string => `GST (${rate}%)`,
  COL_TOTAL: 'Total Amount',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',

  gstinLine: (gstin: string | null): string => `GSTIN: ${gstin ?? '—'}`,
  reason: (text: string): string => `Reason: ${text}`,
  DOWNLOAD: 'Download',
  VIEW_DETAILS: 'View Details',
  HISTORY: 'History',
  MENU_ISSUE: 'Issue Invoice',
  MENU_CANCEL: 'Cancel Invoice',
  moreActions: (id: string): string => `More actions for ${id}`,
  viewInvoice: (id: string): string => `View details of ${id}`,
  downloadInvoice: (id: string): string => `Download ${id}`,
  EMPTY: 'No invoices match these filters.',
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
  showing: (first: number, last: number, total: number): string => `Showing ${first}–${last} of ${total} invoices`,
  fileName: (id: string): string => `${id}.csv`,
  DRAFT_ID: 'draft',

  // ---------- View Details drawer (no design image) ----------
  DETAIL_TITLE: 'Invoice Details',
  DRAFT_TITLE: 'Draft Invoice',
  CLOSE: 'Close',
  SEC_HEADER: 'Invoice',
  SEC_LINES: 'Line Summary',
  SEC_TAX: 'Tax Split',
  ROW_NUMBER: 'Invoice Number',
  ROW_SO: 'Sales Order',
  ROW_DATE: 'Invoice Date',
  ROW_CUSTOMER: 'Customer',
  ROW_GSTIN: 'GSTIN',
  ROW_TYPE: 'Customer Type',
  ROW_CHANNEL: 'Sales Channel',
  ROW_WAREHOUSE: 'Warehouse',
  ROW_STATUS: 'Status',
  ROW_SELLER: 'Seller',
  lineItem: (so: string): string => `Produce supplied against ${so}`,
  ROW_TAXABLE: 'Taxable Amount',
  cgst: (half: number): string => `CGST (${half}%)`,
  sgst: (half: number): string => `SGST (${half}%)`,
  igst: (rate: number): string => `IGST (${rate}%)`,
  gstTotal: (rate: number): string => `Total GST (${rate}%)`,
  ROW_TOTAL: 'Total Amount',
  PLACE_INTRA: 'Intra-state supply',
  PLACE_INTER: 'Inter-state supply',

  // ---------- History modal (no design image) ----------
  historyTitle: (id: string): string => `Invoice History · ${id}`,

  // ---------- Cancel dialog ----------
  cancelTitle: (id: string): string => `Cancel ${id}?`,
  CANCEL_BODY: 'A cancelled invoice stays on record and cannot be issued again.',
  CANCEL_REASON: 'Reason for cancellation',
  CANCEL_REASON_PLACEHOLDER: 'e.g. Wrong billing details',
  CANCEL_REASON_REQUIRED: 'Enter a reason.',
  KEEP: 'Keep Invoice',
  CONFIRM_CANCEL: 'Cancel Invoice',

  // ---------- Toasts ----------
  DISMISS: 'Dismiss',
  issued: (id: string): string => `${id} issued.`,
  cancelled: (id: string): string => `${id} cancelled.`,
  downloaded: (file: string): string => `${file} downloaded.`,
  ACTION_FAILED: 'That change is not allowed for this invoice.',
} as const;
