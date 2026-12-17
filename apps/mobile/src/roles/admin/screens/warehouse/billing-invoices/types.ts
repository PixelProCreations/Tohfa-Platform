/**
 * Shared types for the warehouse billing & invoice screens (design module M9).
 *
 * One set of screens serves both warehouse roles. As in finance-expenses,
 * orders and returns-rma, the role difference is carried by `scope`
 * (warehouseId undefined = all warehouses, the Main Warehouse view) and `can`
 * (a docs/rbac.json code check that only decides what to render; the server
 * enforces every action again, CLAUDE.md 2.1).
 *
 * SubWarehouseGenerateInvoiceScreen and SubWarehouseInvoiceWizardScreen each
 * declared their own `TransactionRecord` with different shapes, and the
 * dashboard barrel re-exported both with `export *`, so the name clashed
 * (TS2308). Each shape has its own name here (W3b), unchanged.
 *
 * Folded designs (W4, owner decision 2026-10-09):
 *   - Invoice History (SubWarehouseInvoiceHistoryScreen, Main InvoiceHistoryScreen)
 *     is InvoiceListScreen layout 'history'; its filter screen
 *     (SubWarehouseInvoiceHistoryFiltersScreen) is InvoiceFiltersScreen, so the
 *     two filter states are one InvoiceFilterState.
 *   - Review Invoice (SubWarehouseReviewInvoiceScreen) is the Review step of
 *     InvoiceWizardScreen; the post-sale entry passes `review` (InvoiceReviewData).
 *   - Invoice Preview / History Detail / Main Download Invoice are InvoiceDetailScreen.
 *   - The GST Invoice restricted notice is dropped (invoice.gst.generate is
 *     none/none for both warehouse roles, SPEC_GAPS W4g).
 */
import type { Paise } from '@tohfa/shared-types';
import type { AdminTone } from '../../../theme';

export type {
  PermissionCheck,
  WarehouseNavigate,
  WarehouseScope,
  WarehouseScreenBaseProps,
  WarehouseTab,
} from '../finance-expenses/types';

/** One completed sale on the Generate Invoice picker list. */
export interface InvoiceTransactionRecord {
  /** The sale's uuid: the `orderId` the create-invoice route takes. */
  id: string;
  /** The human sale number, shown in place of the uuid; absent on a sample row. */
  orderNumber?: string | undefined;
  customerName: string;
  amount: string;
  status: 'Completed' | 'Invoice Exists';
  saleType: string;
  /** Warehouse that made the sale. Optional until the API returns it. */
  warehouseId?: string | undefined;
}

/** The sale the invoice wizard is generating an invoice for. */
export interface WizardTransactionRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  amount: string;
  saleType: string;
  status: string;
  date: string;
}

/** One line of the sale the wizard is about to invoice (GET /admin/sales/{id}). */
export interface WizardSaleItem {
  key: string;
  name: string;
  grade: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

/**
 * What the wizard shows for the sale it invoices: the server's own figures
 * (BR-98), never recomputed. A figure the sale did not carry is the "no value"
 * dash. The invoice's lines come from the order on the server (createInvoice
 * with `orderId`), so these are for display only.
 */
export interface WizardSaleView {
  items: WizardSaleItem[];
  subtotal: string;
  gst: string;
  total: string;
  paymentStatus: string;
  customerName: string;
  /** The customer's code, or the dash for a walk-in. */
  customerCode: string;
  /** The masked mobile the sale carries (BR-92), or the dash. */
  contact: string;
}

/** Invoice workflow status. */
export type InvoiceStatus = 'Generated' | 'Pending' | 'Cancelled';

/** Sale type an invoice derives from its source transaction. */
export type InvoiceSaleType = 'Retail Sale' | 'Market Sale' | 'B2B Sale';

/** One invoice row (list, history and hub "recent" card). Mock until the invoice API is wired. */
export interface InvoiceRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  saleType: InvoiceSaleType;
  amount: string;
  /** Display date, e.g. '25 Sep 2026' (the history layout groups by it). */
  date: string;
  /** Display time, e.g. '10:42 AM'. */
  time: string;
  status: InvoiceStatus;
  /** Warehouse that issued the invoice. Optional until the API returns it. */
  warehouseId?: string | undefined;
}

/** One product line on an invoice. */
export interface InvoiceLineItem {
  name: string;
  grade: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

/** Everything the invoice detail shows. Optional fields render only when present. */
export interface InvoiceDetailRecord {
  invoiceId: string;
  orderNumber: string;
  date: string;
  salesChannel: string;
  invoiceType: string;
  status: InvoiceStatus;
  warehouseId?: string | undefined;
  warehouseName?: string | undefined;
  customerName: string;
  customerId: string;
  customerPhone: string;
  items: InvoiceLineItem[];
  subtotal: string;
  discount: string;
  gst: string;
  total: string;
  paymentStatus: string;
  paymentMethod: string;
  generatedBy?: string | undefined;
  generatedAt?: string | undefined;
  linkedAt?: string | undefined;
  downloadAvailable?: boolean | undefined;
}

// ─── Live invoice views (GET /invoices, GET /invoices/{id}; plan phase 7) ────

/**
 * docs/openapi.yaml Invoice.status as the screens show it (./mappers.ts
 * INVOICE_STATUS_TABLE), plus 'unknown' for a value the app does not know yet.
 */
export type InvoiceUiStatus = 'issued' | 'draft' | 'cancelled' | 'creditNoted' | 'unknown';

/** One invoice row of the live list and the hub's recent card. */
export interface InvoiceRow {
  /** The invoice uuid: the only key and the only id the detail and download take. */
  id: string;
  /** The human invoice number (a label, never a key). */
  invoiceNumber: string;
  typeLabel: string;
  status: InvoiceUiStatus;
  statusLabel: string;
  tone: AdminTone;
  /** Integer paise; null when the server sent no valid amount (shown as "no value", never 0). */
  amountPaise: Paise | null;
  amountLabel: string;
  /** The issue date as sent (`YYYY-MM-DD`); the history layout groups by it. */
  issueDate: string;
  issueDateLabel: string;
  /** BR-128 / BR-314: the buyer's name the server sent, or null (shown as the dash). Never a mobile (BR-92). */
  buyerName: string | null;
  /** BR-314: the number of the order the invoice names, or null (shown as the dash). */
  orderNumber: string | null;
}

/** One line of the live invoice detail. */
export interface InvoiceLineView {
  key: string;
  description: string;
  hsnCode: string | null;
  /** Integer grams; null when the quantity is not a valid kg value. */
  qtyGrams: number | null;
  qtyLabel: string;
  unitPricePaise: Paise | null;
  unitPriceLabel: string;
  totalPaise: Paise | null;
  totalLabel: string;
  /** BR-314: the line's unit as issued (InvoiceDetail.lines[].unit), or null (a fee line). */
  unitLabel: string | null;
}

/** One tax component the invoice carries (only those the server sent and that are not zero). */
export interface InvoiceTaxRow {
  key: 'cgst' | 'sgst' | 'igst';
  label: string;
  paise: Paise;
  amountLabel: string;
}

/**
 * The hub's four KPI tiles (M9-S01), from GET /invoices/summary. Each is
 * already a display string: a figure the summary has no source for carries
 * the module's "no value" dash, so the tile always renders.
 */
export interface InvoiceKpiView {
  /** Invoices issued today (the summary asked for today's issue date). */
  today: string;
  /** Issued invoices (InvoiceSummary.byStatus ISSUED). */
  generated: string;
  /** Draft invoices awaiting action (InvoiceSummary.byStatus DRAFT). */
  pending: string;
  /** No invoice status means "failed", so this tile has no source. */
  failed: string;
}

/** Everything the live invoice detail shows: what GET /invoices/{id} returns, nothing more. */
export interface InvoiceDetailView extends InvoiceRow {
  /** The order uuid the invoice names (Invoice.orderId), or null; never shown, only matched (invoiceOrderContext). */
  orderId: string | null;
  /** InvoiceDetail.buyerName (BR-128): the invoice's buyer, or null when it names none (farmer purchase, payout). */
  buyerName: string | null;
  /** InvoiceDetail.buyerGstin (BR-128): the buyer's GSTIN, or null when none is stored. */
  buyerGstin: string | null;
  placeOfSupply: string | null;
  gstApplicable: boolean;
  gstInclusive: boolean;
  lines: InvoiceLineView[];
  taxablePaise: Paise | null;
  taxableLabel: string;
  taxRows: InvoiceTaxRow[];
  totalPaise: Paise | null;
  totalLabel: string;
  // BR-314: from InvoiceDetail.adminContext (admin readers only). Null = no source: the screen
  // shows the dash, or hides the row where the rule says so (discount, linked-to-order).
  /** The invoice customer's code (Bill To), never a mobile (BR-92). */
  customerCode: string | null;
  salesChannelLabel: string | null;
  warehouseName: string | null;
  paymentStatusLabel: string | null;
  paymentMethodLabel: string | null;
  /** The order's discount; null when the invoice names no order (the row is hidden, never 0). */
  discountLabel: string | null;
  /** When the invoice was generated (IST). */
  generatedAtLabel: string | null;
  /** When the order was placed (IST); null hides the "linked to order" step. */
  linkedAtLabel: string | null;
  /** "System" or the staff member's name; null = the dash. */
  generatedByLabel: string | null;
}

/**
 * The order an invoice is shown for (M5-18): the admin order detail the order
 * invoice screen already holds. Structural, so OrderDetailView fits as is.
 */
export interface InvoiceOrderRef {
  id: string;
  orderNumber: string;
  buyerName: string;
}

/** What the order adds to its invoice: the number and the buyer's name, nothing else (BR-92: no mobile). */
export interface InvoiceOrderContext {
  orderNumber: string;
  /** Null when the order names no buyer; the row is then hidden. */
  customerName: string | null;
}

/** A day of the history layout. */
export interface InvoiceDayGroup {
  day: string;
  label: string;
  rows: InvoiceRow[];
}

/** The history layout's chips; each is the server `type` filter (./mappers.ts historyTypeFilter). */
export type InvoiceHistoryChip = 'All' | 'Retail' | 'B2B';

/** The loading / error / refresh / paging state a live billing screen draws (./useBillingData.ts). */
export interface BillingLiveStateProps {
  isLoading?: boolean | undefined;
  error?: unknown;
  onRetry?: (() => void) | undefined;
  onRefresh?: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
  onLoadMore?: (() => void) | undefined;
  hasMore?: boolean | undefined;
}

/** Filter state of the invoice list (both layouts). */
export interface InvoiceFilterState {
  searchQuery: string;
  status: 'All' | InvoiceStatus;
  invoiceType: 'All' | InvoiceSaleType;
  datePreset: 'All Time' | 'Today' | 'Last 7 Days' | 'This Month' | 'Custom';
  startDate: string;
  endDate: string;
  customer: string;
  orderId: string;
  minAmount: string;
  maxAmount: string;
  sortBy: 'Newest First' | 'Oldest First' | 'Highest Amount' | 'Lowest Amount';
  /** Main view only: one warehouse, or undefined for all. Ignored for a Sub scope. */
  warehouseId?: string | undefined;
}

/** Invoice list layouts: card list (M9-S02) or date-grouped history (M9-S07). */
export type InvoiceListLayout = 'list' | 'history';

/** Summary the wizard's Review step shows; prefilled when launched from a completed sale. */
export interface InvoiceReviewData {
  invoiceType: string;
  customerName: string;
  itemsCount: number;
  subtotal: string;
  gst: string;
  total: string;
}

/** Wizard steps, in order. */
export type InvoiceWizardStep = 'summary' | 'items' | 'customer' | 'review';

/**
 * Route keys of BillingFlow. They are the old App.tsx keys without the
 * 'SubWarehouse' prefix, so App.tsx maps a legacy key by stripping it.
 */
export type BillingRoute =
  | 'BillingHub'
  | 'InvoiceList'
  | 'InvoiceFilters'
  | 'InvoiceDetail'
  | 'GenerateInvoice'
  | 'InvoiceWizard'
  | 'InvoiceGenerated';

/** Params carried between BillingFlow routes. All optional: a deep link may carry none. */
export interface BillingRouteParams {
  invoiceId?: string | undefined;
  /** The number the server assigned, for InvoiceGenerated; `invoiceId` is the uuid the detail needs. */
  invoiceNumber?: string | undefined;
  transaction?: WizardTransactionRecord | undefined;
  /** Post-sale entry: open the wizard on its Review step with this summary. */
  review?: InvoiceReviewData | undefined;
  layout?: InvoiceListLayout | undefined;
  /** The history chip the list opens on (the GST tile opens 'B2B'); omitted = 'All'. */
  historyChip?: InvoiceHistoryChip | undefined;
}
