/**
 * Pure logic for the Purchase & Sales Orders screen (no Angular, so plain-Node tests cover it:
 * test/purchase-sales.logic.test.ts). Mirrors the final Super Admin mobile module (Dev:
 * apps/mobile/src/roles/admin/api/{purchaseOrders,receiving,orders,invoices,payouts}.ts and
 * screens/purchase-orders/purchaseOrdersLogic.ts); every shape is in docs/openapi.yaml.
 *
 * Money is read as text into integer paise and quantities as text into integer grams (root
 * CLAUDE.md 2.2); a value that does not parse renders as the dash, never a rounded float. A field
 * the API does not send is optional / null in the view model, never invented.
 */
import { isMoney, type Paise } from '@tohfa/shared-types';
import { formatAdminDay, formatKg, parseKgToGrams, type CursorPage } from '../approvals/approvals.logic';
import { formatAdminTime, formatPaise, moneyToPaise } from '../customers/customers.logic';

export const DASH = '—';

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

export const PURCHASE_ORDER_VIEW_PERMISSION = 'purchase.order.view';
export const ORDER_LIST_PERMISSION = 'order.list.view_all';
export const INVOICE_VIEW_PERMISSION = 'invoice.view_own';
/** Opens Accounts & Finance (/payouts), where the invoices tab lives. */
export const FINANCE_MODULE_PERMISSION = 'payout.dues.view';
export const PAYOUT_REJECT_PERMISSION = 'payout.reject';
export const PAYOUT_INTIMATE_PERMISSION = 'payout.farmer.initiate';

// ─── Tunables ────────────────────────────────────────────────────────────────

/** openapi `q`: trimmed, 1-100 characters (BR-122, BR-127). */
export const SEARCH_MAX_LENGTH = 100;
/** Mobile asks for 50 sales orders at a time; the API limit is 1-100. */
export const SALES_ORDERS_PAGE_LIMIT = 50;
export const PURCHASE_ORDERS_PAGE_LIMIT = 20;
/** openapi PayoutRejectRequest.reason bounds (mobile api/payouts.ts). */
export const REJECT_REASON_MIN = 5;
export const REJECT_REASON_MAX = 500;

// ─── DTOs ────────────────────────────────────────────────────────────────────

/** openapi `PurchaseOrderStatus`. */
export type PurchaseOrderStatus = 'ISSUED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';
export type GoodsReceiptStatus = 'AWAITING_QC' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED' | 'COUNTER_OFFERED';
export type ShortfallReason = 'TRANSIT_LOSS' | 'WEIGHING_DIFFERENCE' | 'PARTIAL_HARVEST' | 'FARMER_NOT_DELIVERED_BALANCE' | 'OTHER';
export type SalesChannel = 'ONLINE' | 'MARKET' | 'HORECA' | 'B2B' | 'DIRECT';
/** openapi `OrderStatus`: every value the `status` query accepts. */
export type OrderListStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'PACKED'
  | 'READY_FOR_PICKUP'
  | 'DISPATCHED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'RETURNED';

export interface GoodsReceiptDto {
  id: string;
  grnNumber: string;
  purchaseOrderId: string;
  warehouseId: string;
  grossQtyKg: string;
  acceptedQtyKg?: string;
  rejectedQtyKg?: string;
  rejectionReason?: string | null;
  vehicleNumber?: string | null;
  photos?: string[];
  status: GoodsReceiptStatus;
  receivedBy?: string;
  receivedAt: string;
  batchId?: string | null;
  batchCode?: string | null;
  poNumber?: string;
  cropName?: string;
  grade?: string;
  shortfallQtyKg?: string | null;
  shortfallReason?: ShortfallReason | null;
  shortfallNote?: string | null;
}

/** openapi `PurchaseOrder` + `PurchaseOrderListItem` (farmerName / cropName). */
export interface PurchaseOrderListItemDto {
  id: string;
  poNumber: string;
  farmerId: string;
  listingId?: string;
  warehouseId: string;
  cropId?: string;
  grade?: string;
  quantityKg: string;
  pricePerKg: string;
  totalAmount: string;
  status: string;
  expectedDeliveryDate?: string | null;
  issuedAt?: string;
  cropName?: string | null;
  farmerName?: string | null;
  shortClosedAt?: string | null;
  shortCloseReason?: ShortfallReason | null;
  shortCloseNote?: string | null;
}

/** openapi `PurchaseOrderDetail`. */
export interface PurchaseOrderDetailDto extends PurchaseOrderListItemDto {
  tohfaFarmerId?: string;
  receivedQtyKg?: string;
  goodsReceipts?: GoodsReceiptDto[];
}

/** openapi `AdminOrderSummary`. */
export interface OrderSummaryDto {
  id: string;
  orderNumber: string;
  status: string;
  channel?: string;
  fulfillmentType?: string;
  warehouseId?: string;
  itemCount?: number;
  totalAmount: string;
  paymentStatus?: string;
  deliveryDate?: string | null;
  placedAt: string;
  customerName?: string | null;
  customerMobileMasked?: string | null;
  packedAt?: string | null;
  readyAt?: string | null;
}

export interface AdminOrderLineDto {
  productId: string;
  name: string;
  grade: string;
  qtyKg: string;
  unitPrice: string;
  gstRate: string;
  gstAmount: string;
  lineTotal: string;
}

export interface AdminOrderDetailDto {
  id: string;
  orderNumber: string;
  channel: string;
  status: string;
  fulfilmentType: string;
  paymentMethod: string;
  paymentStatus: string;
  warehouse: { id: string; name: string };
  buyer: { kind: 'CUSTOMER' | 'WALK_IN'; customerId: string | null; customerCode: string | null; name: string; mobileMasked: string | null };
  items: AdminOrderLineDto[];
  totals: { subtotal: string; deliveryFee: string; discount: string; gst: string; total: string };
  invoice: { id: string; invoiceNumber: string; status: string } | null;
  fulfilment: { deliveryDate: string | null; deliverySlot: string | null; otpRequired: boolean; otpVerifiedAt: string | null };
  timeline: { fromStatus: string | null; toStatus: string; at: string }[];
  placedAt: string;
  packedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface RejectPayoutBody {
  reason: string;
}
export interface IntimatePayoutBody {
  note?: string;
}

// ─── Filters and query-param builders ───────────────────────────────────────

export interface PurchaseOrderFilters {
  status?: PurchaseOrderStatus;
  warehouseId?: string;
  q?: string;
  /** IST day, YYYY-MM-DD, inclusive (BR-122). */
  from?: string;
  to?: string;
}

export interface SalesOrderFilters {
  status?: OrderListStatus;
  warehouseId?: string;
  channel?: SalesChannel;
  /** YYYY-MM-DD */
  deliveryDate?: string;
  q?: string;
}

export interface PageRequest {
  cursor?: string;
  limit?: number;
}

/** The API's `q`: trimmed, 1-100 characters, absent when blank. */
export function searchParam(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, SEARCH_MAX_LENGTH);
}

function clampLimit(limit: number | undefined): number | undefined {
  if (limit === undefined || !Number.isFinite(limit)) return undefined;
  return Math.min(100, Math.max(1, Math.trunc(limit)));
}

function compact(entries: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) if (value !== undefined && value !== '') out[key] = value;
  return out;
}

/**
 * What the API is sent when the UI's "Received" status is chosen. This branch's server enum is
 * FULLY_RECEIVED (RECEIVED returns 422). Flip to 'RECEIVED' when Dev's API lands. Until then a
 * Dev-enum database may hold no FULLY_RECEIVED rows, so the filter can return nothing.
 */
export const RECEIVED_STATUS_QUERY_VALUE = 'FULLY_RECEIVED';

/** GET /admin/purchase-orders query. `to` before `from` is dropped (the API refuses it, 422). */
export function purchaseOrderQueryParams(filters: PurchaseOrderFilters = {}, page: PageRequest = {}): Record<string, string> {
  const limit = clampLimit(page.limit);
  const rangeOk = filters.from === undefined || filters.to === undefined || filters.to >= filters.from;
  return compact({
    cursor: page.cursor,
    limit: limit === undefined ? undefined : String(limit),
    status: filters.status === 'RECEIVED' ? RECEIVED_STATUS_QUERY_VALUE : filters.status,
    warehouseId: filters.warehouseId,
    q: searchParam(filters.q),
    from: filters.from,
    to: rangeOk ? filters.to : undefined,
  });
}

/** GET /admin/orders query (cursor, limit, status, warehouseId, channel, deliveryDate, q). */
export function salesOrderQueryParams(filters: SalesOrderFilters = {}, page: PageRequest = {}): Record<string, string> {
  const limit = clampLimit(page.limit);
  return compact({
    cursor: page.cursor,
    limit: limit === undefined ? undefined : String(limit),
    status: filters.status,
    warehouseId: filters.warehouseId,
    channel: filters.channel,
    deliveryDate: filters.deliveryDate,
    q: searchParam(filters.q),
  });
}

// ─── Formatting ──────────────────────────────────────────────────────────────

/** Integer paise of a Money string; null for anything else. */
export function paiseOf(value: unknown): Paise | null {
  return typeof value === 'string' && isMoney(value) ? moneyToPaise(value) : null;
}

export function moneyLabel(value: unknown): string {
  const paise = paiseOf(value);
  return paise === null ? DASH : formatPaise(paise);
}

export function pricePerKgLabel(value: unknown): string {
  const label = moneyLabel(value);
  return label === DASH ? DASH : `${label}/kg`;
}

/** Quantity text (kg, <= 3 decimals) as integer grams; null when it does not parse. */
export function gramsOf(value: unknown): number | null {
  return typeof value === 'string' ? parseKgToGrams(value) : null;
}

export function qtyLabel(value: unknown): string {
  const grams = gramsOf(value);
  return grams === null ? DASH : formatKg(grams);
}

export function textOrDash(value: string | null | undefined): string {
  return typeof value === 'string' && value.trim() !== '' ? value : DASH;
}

export function dayLabel(iso: string | null | undefined): string {
  if (typeof iso !== 'string') return DASH;
  const day = formatAdminDay(iso);
  return day === '' ? DASH : day;
}

/** "24 Sep 2026, 10:30 AM" (IST). */
export function dayTimeLabel(iso: string): string {
  const day = dayLabel(iso);
  const time = formatAdminTime(iso);
  return day === DASH || time === '' ? day : `${day}, ${time}`;
}

/** GRADE_1 -> "Grade 1"; unknown text is shown as sent; absent is the dash. */
export function gradeLabel(grade: string | undefined | null): string {
  if (typeof grade !== 'string' || grade === '') return DASH;
  const m = /^GRADE_(\d+)$/.exec(grade);
  if (m !== null) return `Grade ${m[1]}`;
  return grade === 'REJECT' ? 'Reject' : grade;
}

/** "Okra, Grade 1"; the crop alone without a grade; the dash without a crop. */
export function produceLabel(cropName: string | null | undefined, grade: string | undefined | null): string {
  if (typeof cropName !== 'string' || cropName.trim() === '') return DASH;
  const g = gradeLabel(grade);
  return g === DASH ? cropName : `${cropName}, ${g}`;
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((w) => (w === '' ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export type StatusTone = 'amber' | 'blue' | 'green' | 'red' | 'muted';

export function purchaseStatusView(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case 'ISSUED':
      return { label: 'Issued', tone: 'amber' };
    case 'PARTIALLY_RECEIVED':
      return { label: 'Partially received', tone: 'blue' };
    case 'RECEIVED':
    case 'FULLY_RECEIVED': // the server's own enum name (mobile treats it the same)
      return { label: 'Received', tone: 'green' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'muted' };
    case 'CLOSED':
      return { label: 'Closed', tone: 'muted' };
    default:
      return { label: DASH, tone: 'muted' };
  }
}

/** Mobile's receipt-progress mapping (PurchaseSalesOrdersScreen). */
export function receiptProgressLabel(status: string): string {
  if (status === 'RECEIVED' || status === 'FULLY_RECEIVED') return 'Completed';
  if (status === 'PARTIALLY_RECEIVED') return 'Partial';
  return 'Not received';
}

export function salesStatusView(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case 'PENDING_PAYMENT':
      return { label: 'Pending payment', tone: 'amber' };
    case 'CONFIRMED':
    case 'PACKED':
    case 'DISPATCHED':
    case 'READY_FOR_PICKUP':
    case 'OUT_FOR_DELIVERY':
      return { label: titleCase(status), tone: 'blue' };
    case 'DELIVERED':
    case 'PICKED_UP':
      return { label: titleCase(status), tone: 'green' };
    case 'CANCELLED':
    case 'RETURNED':
      return { label: titleCase(status), tone: 'red' };
    default:
      return { label: DASH, tone: 'muted' };
  }
}

export function channelLabel(channel: string | undefined): string {
  switch (channel) {
    case 'ONLINE':
      return 'Online';
    case 'MARKET':
      return 'Market';
    case 'HORECA':
      return 'HORECA';
    case 'B2B':
      return 'B2B';
    case 'DIRECT':
      return 'Direct';
    default:
      return DASH;
  }
}

export type OrderFulfilment = 'pickup' | 'delivery' | 'unknown';

/** The list spec says HOME_DELIVERY / WAREHOUSE_PICKUP, the detail (and the stored value) DELIVERY / PICKUP. */
export function normalizeFulfilment(value: string | null | undefined): OrderFulfilment {
  switch (value) {
    case 'PICKUP':
    case 'WAREHOUSE_PICKUP':
      return 'pickup';
    case 'DELIVERY':
    case 'HOME_DELIVERY':
      return 'delivery';
    default:
      return 'unknown';
  }
}

export function paymentStatusLabel(status: string | undefined): string {
  return typeof status === 'string' && status !== '' ? titleCase(status) : DASH;
}

// ─── Purchase order view models ─────────────────────────────────────────────

export interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  farmerName: string;
  cropName: string;
  grade: string;
  produce: string;
  warehouseId: string;
  quantityGrams: number | null;
  quantityLabel: string;
  pricePerKgPaise: Paise | null;
  pricePerKgLabel: string;
  totalPaise: Paise | null;
  totalLabel: string;
  status: string;
  statusLabel: string;
  tone: StatusTone;
  receiptStatusLabel: string;
  /** issuedAt day, else the expected delivery date. */
  dateLabel: string;
  expectedDeliveryDate: string | null;
}

export function toPurchaseOrderRow(dto: PurchaseOrderListItemDto): PurchaseOrderRow {
  const view = purchaseStatusView(dto.status);
  const quantityGrams = gramsOf(dto.quantityKg);
  const totalPaise = paiseOf(dto.totalAmount);
  return {
    id: dto.id,
    poNumber: textOrDash(dto.poNumber),
    farmerName: textOrDash(dto.farmerName),
    cropName: textOrDash(dto.cropName),
    grade: gradeLabel(dto.grade),
    produce: produceLabel(dto.cropName, dto.grade),
    warehouseId: dto.warehouseId,
    quantityGrams,
    quantityLabel: quantityGrams === null ? DASH : formatKg(quantityGrams),
    pricePerKgPaise: paiseOf(dto.pricePerKg),
    pricePerKgLabel: pricePerKgLabel(dto.pricePerKg),
    totalPaise,
    totalLabel: totalPaise === null ? DASH : formatPaise(totalPaise),
    status: dto.status,
    statusLabel: view.label,
    tone: view.tone,
    receiptStatusLabel: receiptProgressLabel(dto.status),
    dateLabel: dto.issuedAt !== undefined ? dayLabel(dto.issuedAt) : textOrDash(dto.expectedDeliveryDate),
    expectedDeliveryDate: dto.expectedDeliveryDate ?? null,
  };
}

const RECEIPT_STATUS_LABEL: Readonly<Record<string, string>> = {
  AWAITING_QC: 'Awaiting QC',
  ACCEPTED: 'Accepted',
  PARTIALLY_ACCEPTED: 'Partially accepted',
  REJECTED: 'Rejected',
  COUNTER_OFFERED: 'Counter offered',
};

export interface GoodsReceiptView {
  id: string;
  grnNumber: string;
  status: GoodsReceiptStatus;
  statusLabel: string;
  receivedDay: string;
  grossLabel: string;
  acceptedLabel: string;
  rejectedLabel: string;
  rejectionReason: string | null;
  vehicleNumber: string | null;
  batchCode: string | null;
  photos: string[];
  /** BR-321, only when the server reports a shortfall. */
  shortfallLabel: string | null;
  shortfallReason: ShortfallReason | null;
  shortfallNote: string | null;
}

export function toGoodsReceiptView(dto: GoodsReceiptDto): GoodsReceiptView {
  return {
    id: dto.id,
    grnNumber: textOrDash(dto.grnNumber),
    status: dto.status,
    statusLabel: RECEIPT_STATUS_LABEL[dto.status] ?? DASH,
    receivedDay: dayLabel(dto.receivedAt),
    grossLabel: qtyLabel(dto.grossQtyKg),
    acceptedLabel: qtyLabel(dto.acceptedQtyKg),
    rejectedLabel: qtyLabel(dto.rejectedQtyKg),
    rejectionReason: dto.rejectionReason ?? null,
    vehicleNumber: dto.vehicleNumber ?? null,
    batchCode: dto.batchCode ?? null,
    photos: dto.photos ?? [],
    shortfallLabel: dto.shortfallQtyKg === null || dto.shortfallQtyKg === undefined ? null : qtyLabel(dto.shortfallQtyKg),
    shortfallReason: dto.shortfallReason ?? null,
    shortfallNote: dto.shortfallNote ?? null,
  };
}

export interface PurchaseOrderDetail extends PurchaseOrderRow {
  /** Admin-visible farmer code (TOHFA-F-...). */
  tohfaFarmerId: string;
  farmerId: string;
  listingId: string;
  /** Sum of receipts' gross kg (integer grams), as the server's receivedQtyKg is not sent today. */
  receivedLabel: string;
  receipts: GoodsReceiptView[];
  shortClosedDay: string | null;
  shortCloseReason: ShortfallReason | null;
  shortCloseNote: string | null;
  // Not provided by the API (mobile shows the dash): farm location, listed qty / price, payout id.
  farmLocation: null;
  listedQtyLabel: null;
  listedPriceLabel: null;
  payoutId: null;
}

export function toPurchaseOrderDetail(dto: PurchaseOrderDetailDto): PurchaseOrderDetail {
  const receipts = (dto.goodsReceipts ?? []).map(toGoodsReceiptView);
  let receivedLabel = DASH;
  if (dto.receivedQtyKg !== undefined) receivedLabel = qtyLabel(dto.receivedQtyKg);
  else if (dto.goodsReceipts !== undefined) {
    let total = 0;
    let ok = true;
    for (const r of dto.goodsReceipts) {
      const g = gramsOf(r.acceptedQtyKg ?? r.grossQtyKg);
      if (g === null) ok = false;
      else total += g;
    }
    receivedLabel = ok ? formatKg(total) : DASH;
  }
  return {
    ...toPurchaseOrderRow(dto),
    tohfaFarmerId: textOrDash(dto.tohfaFarmerId),
    farmerId: dto.farmerId,
    listingId: textOrDash(dto.listingId),
    receivedLabel,
    receipts,
    shortClosedDay: dto.shortClosedAt === null || dto.shortClosedAt === undefined ? null : dayLabel(dto.shortClosedAt),
    shortCloseReason: dto.shortCloseReason ?? null,
    shortCloseNote: dto.shortCloseNote ?? null,
    farmLocation: null,
    listedQtyLabel: null,
    listedPriceLabel: null,
    payoutId: null,
  };
}

// ─── Sales order view models ────────────────────────────────────────────────

export interface SalesOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  customerMobileMasked: string | null;
  channel: string;
  channelLabel: string;
  status: string;
  statusLabel: string;
  tone: StatusTone;
  fulfilmentLabel: string;
  warehouseId: string | null;
  itemCount: number | null;
  totalPaise: Paise | null;
  totalLabel: string;
  paymentStatusLabel: string;
  deliveryDate: string | null;
  deliveryLabel: string;
  placedLabel: string;
}

export function toSalesOrderRow(dto: OrderSummaryDto): SalesOrderRow {
  const view = salesStatusView(dto.status);
  const totalPaise = paiseOf(dto.totalAmount);
  return {
    id: dto.id,
    orderNumber: textOrDash(dto.orderNumber),
    customerName: textOrDash(dto.customerName),
    customerMobileMasked: dto.customerMobileMasked ?? null,
    channel: dto.channel ?? '',
    channelLabel: channelLabel(dto.channel),
    status: dto.status,
    statusLabel: view.label,
    tone: view.tone,
    fulfilmentLabel: dto.fulfillmentType === undefined ? DASH : titleCase(dto.fulfillmentType),
    warehouseId: dto.warehouseId ?? null,
    itemCount: typeof dto.itemCount === 'number' ? dto.itemCount : null,
    totalPaise,
    totalLabel: totalPaise === null ? DASH : formatPaise(totalPaise),
    paymentStatusLabel: paymentStatusLabel(dto.paymentStatus),
    deliveryDate: dto.deliveryDate ?? null,
    deliveryLabel: textOrDash(dto.deliveryDate),
    placedLabel: dayLabel(dto.placedAt),
  };
}

export interface SalesOrderLineView {
  productId: string;
  name: string;
  grade: string;
  quantityLabel: string;
  unitPriceLabel: string;
  gstRateLabel: string;
  gstAmountLabel: string;
  lineTotalPaise: Paise | null;
  lineTotalLabel: string;
}

export interface SalesOrderDetail {
  id: string;
  orderNumber: string;
  channel: string;
  channelLabel: string;
  status: string;
  statusLabel: string;
  tone: StatusTone;
  fulfilment: OrderFulfilment;
  fulfilmentLabel: string;
  paymentMethodLabel: string;
  paymentStatusLabel: string;
  warehouseId: string;
  warehouseName: string;
  buyerName: string;
  buyerKind: 'CUSTOMER' | 'WALK_IN';
  buyerCode: string | null;
  buyerMobileMasked: string | null;
  lines: SalesOrderLineView[];
  subtotalLabel: string;
  deliveryFeeLabel: string;
  discountLabel: string;
  gstLabel: string;
  totalPaise: Paise | null;
  totalLabel: string;
  /** Present when an invoice exists; its id feeds the download. */
  invoice: { id: string; invoiceNumber: string; statusLabel: string } | null;
  deliveryDateLabel: string;
  deliverySlotLabel: string;
  otpRequired: boolean;
  otpVerified: boolean;
  timeline: { fromLabel: string; toLabel: string; atLabel: string }[];
  placedLabel: string;
  packedLabel: string;
  completedLabel: string;
  cancelledLabel: string;
}

export function toSalesOrderLine(dto: AdminOrderLineDto): SalesOrderLineView {
  const lineTotalPaise = paiseOf(dto.lineTotal);
  return {
    productId: dto.productId,
    name: textOrDash(dto.name),
    grade: gradeLabel(dto.grade),
    quantityLabel: qtyLabel(dto.qtyKg),
    unitPriceLabel: pricePerKgLabel(dto.unitPrice),
    gstRateLabel: /^\d+(\.\d+)?$/.test(dto.gstRate) ? `${dto.gstRate}%` : DASH,
    gstAmountLabel: moneyLabel(dto.gstAmount),
    lineTotalPaise,
    lineTotalLabel: lineTotalPaise === null ? DASH : formatPaise(lineTotalPaise),
  };
}

export function toSalesOrderDetail(dto: AdminOrderDetailDto): SalesOrderDetail {
  const view = salesStatusView(dto.status);
  const totalPaise = paiseOf(dto.totals.total);
  return {
    id: dto.id,
    orderNumber: textOrDash(dto.orderNumber),
    channel: dto.channel,
    channelLabel: channelLabel(dto.channel),
    status: dto.status,
    statusLabel: view.label,
    tone: view.tone,
    fulfilment: normalizeFulfilment(dto.fulfilmentType),
    fulfilmentLabel: titleCase(dto.fulfilmentType),
    paymentMethodLabel: paymentStatusLabel(dto.paymentMethod),
    paymentStatusLabel: paymentStatusLabel(dto.paymentStatus),
    warehouseId: dto.warehouse.id,
    warehouseName: textOrDash(dto.warehouse.name),
    buyerName: textOrDash(dto.buyer.name),
    buyerKind: dto.buyer.kind,
    buyerCode: dto.buyer.customerCode,
    buyerMobileMasked: dto.buyer.mobileMasked,
    lines: dto.items.map(toSalesOrderLine),
    subtotalLabel: moneyLabel(dto.totals.subtotal),
    deliveryFeeLabel: moneyLabel(dto.totals.deliveryFee),
    discountLabel: moneyLabel(dto.totals.discount),
    gstLabel: moneyLabel(dto.totals.gst),
    totalPaise,
    totalLabel: totalPaise === null ? DASH : formatPaise(totalPaise),
    invoice:
      dto.invoice === null
        ? null
        : { id: dto.invoice.id, invoiceNumber: textOrDash(dto.invoice.invoiceNumber), statusLabel: titleCase(dto.invoice.status) },
    deliveryDateLabel: textOrDash(dto.fulfilment.deliveryDate),
    deliverySlotLabel: dto.fulfilment.deliverySlot === null ? DASH : titleCase(dto.fulfilment.deliverySlot),
    otpRequired: dto.fulfilment.otpRequired,
    otpVerified: dto.fulfilment.otpVerifiedAt !== null,
    // A same-status row (a warehouse reassignment) is not a status change (mobile toTimeline).
    timeline: dto.timeline.filter((e) => e.fromStatus !== e.toStatus).map((e) => ({
      fromLabel: e.fromStatus === null ? DASH : salesStatusView(e.fromStatus).label,
      toLabel: salesStatusView(e.toStatus).label,
      atLabel: dayTimeLabel(e.at),
    })),
    placedLabel: dayLabel(dto.placedAt),
    packedLabel: dayLabel(dto.packedAt),
    completedLabel: dayLabel(dto.completedAt),
    cancelledLabel: dayLabel(dto.cancelledAt),
  };
}

// ─── Page parsing ───────────────────────────────────────────────────────────

/** Narrow an unknown body to a cursor page, undefined when it is not one. */
export function parseCursorPage<T>(body: unknown): CursorPage<T> | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { items, page } = body as { items?: unknown; page?: unknown };
  if (!Array.isArray(items) || typeof page !== 'object' || page === null) return undefined;
  const { nextCursor, hasMore } = page as { nextCursor?: unknown; hasMore?: unknown };
  return {
    items: items as T[],
    page: { nextCursor: typeof nextCursor === 'string' ? nextCursor : null, hasMore: hasMore === true },
  };
}

// ─── Payout actions ─────────────────────────────────────────────────────────

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPayoutId(id: string | undefined): id is string {
  return id !== undefined && UUID_RE.test(id);
}

export function isValidRejectReason(reason: string): boolean {
  const n = reason.trim().length;
  return n >= REJECT_REASON_MIN && n <= REJECT_REASON_MAX;
}

export function rejectPayoutBody(reason: string): RejectPayoutBody {
  return { reason: reason.trim() };
}

export function intimatePayoutBody(note: string | undefined): IntimatePayoutBody {
  const trimmed = note?.trim() ?? '';
  return trimmed === '' ? {} : { note: trimmed };
}
