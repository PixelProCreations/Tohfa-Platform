/**
 * The warehouse order queue and its fulfilment actions (docs/openapi.yaml tag
 * Fulfilment):
 *   GET  /admin/orders                     order.list.view_all      (BR-101, BR-30; Sub = own)
 *   GET  /admin/orders/{orderId}           order.list.view_all      (BR-99, BR-30)
 *   GET  /admin/orders/{id}/stock-check    order.list.view_all      (BR-320, BR-30)
 *   GET  /admin/orders/summary             order.list.view_all      (BR-163, BR-320)
 *   POST /admin/orders/{id}/pack           order.mark_packed        (BR-37; Idempotency-Key)
 *   POST /admin/orders/{id}/dispatch       order.dispatch           (BR-21; Idempotency-Key)
 *   POST /admin/orders/{id}/verify-otp     order.pickup_otp.verify  (BR-20; Idempotency-Key)
 *   POST /admin/orders/{id}/cancel         order.cancel             (BR-35, BR-151; Idempotency-Key)
 *   POST /admin/orders/{id}/issues         warehouse.issue.manage   (BR-35, BR-152; Idempotency-Key)
 *   GET  /admin/delivery-partners          delivery.partner.manage  (BR-157; the dispatch picker)
 * POST /admin/orders/{id}/assign-warehouse is `none` for a Sub Warehouse Admin
 * and is not used here.
 *
 * Money stays as the API's decimal string (`Money`) and weights as kg strings;
 * the screens' mappers turn them into integer paise and grams. Ids are uuids;
 * `orderNumber` is the human code.
 *
 * The three writes take an Idempotency-Key as the spec asks. The server
 * IGNORES it on all three today (server gap), so the screens re-read the order
 * after an unknown outcome and treat a status that has already moved as done
 * (screens/warehouse/orders/orderActions.ts).
 *
 * Spec gaps the types below make visible (docs/openapi.yaml should say these):
 *  - OrderSummary.status is the 6-value OrderStatus, but the server sends the
 *    stored status (also PENDING_PAYMENT, READY_FOR_PICKUP, PICKED_UP,
 *    RETURNED) and filters on it. The list filter therefore also takes
 *    READY_FOR_PICKUP, which the Ready for Pickup queue needs.
 *  - OrderSummary.fulfillmentType is HOME_DELIVERY / WAREHOUSE_PICKUP, but the
 *    server sends the stored PICKUP / DELIVERY; AdminOrderDetail.fulfilmentType
 *    is PICKUP / DELIVERY. The mappers normalise both.
 *  - AdminOrderDetail.items carry no order-item id, so `packedLines` (keyed by
 *    orderItemId) cannot be built from the detail; the app packs the whole order.
 *  - POST .../dispatch is "specified but not enabled" in the spec, yet the
 *    server moves a PICKUP order PACKED -> READY_FOR_PICKUP with it (and a
 *    DELIVERY order to DISPATCHED). The app uses it only to mark a pickup order
 *    ready. There is no delivery-partner list endpoint.
 *  - pack / dispatch / verify-otp return the server's own order shape, not the
 *    spec's `Order`; the app reads only `status` from it and re-reads the detail.
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { ErrorCode, GenericProblemCode, Money } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPost } from './http';
import type { Grade, QuantityKg } from './inventory';

/** docs/openapi.yaml `OrderStatus` (OrderSummary, the list). */
export type OrderStatus = 'CONFIRMED' | 'PACKED' | 'DISPATCHED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

/** docs/openapi.yaml `AdminOrderDetail.status` (the detail and its timeline). */
export type AdminOrderStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'PACKED'
  | 'DISPATCHED'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'RETURNED';

/** The list's status filter: the spec enum plus READY_FOR_PICKUP, which the server accepts (spec gap). */
export type OrderListStatusFilter = OrderStatus | 'READY_FOR_PICKUP';

/** docs/openapi.yaml `FulfillmentType` (OrderSummary). */
export type FulfillmentType = 'HOME_DELIVERY' | 'WAREHOUSE_PICKUP';

/** docs/openapi.yaml `AdminOrderDetail.fulfilmentType`. */
export type AdminFulfilmentType = 'PICKUP' | 'DELIVERY';

/** docs/openapi.yaml `SalesChannel`. */
export type SalesChannel = 'ONLINE' | 'MARKET' | 'HORECA' | 'B2B' | 'DIRECT';

/** docs/openapi.yaml `OrderSummary.paymentStatus` / `AdminOrderDetail.paymentStatus`. */
export type OrderPaymentStatus = 'PENDING' | 'PAID' | 'PARTIALLY_PAID' | 'REFUNDED' | 'FAILED';

/** docs/openapi.yaml `AdminOrderDetail.paymentMethod`. */
export type AdminPaymentMethod = 'WALLET' | 'UPI' | 'CARD' | 'NETBANKING' | 'CASH';

/** docs/openapi.yaml `DeliverySlot`. */
export type DeliverySlot = 'MORNING_8_12' | 'AFTERNOON_12_4' | 'EVENING_4_8';

/** docs/openapi.yaml `AdminOrderDetail.invoice.status`. */
export type OrderInvoiceStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'CREDIT_NOTED';

/** docs/openapi.yaml `OrderSummary`: no farm identity and no buyer PII (BR-101). */
export interface OrderSummaryDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  channel?: SalesChannel;
  fulfillmentType?: FulfillmentType;
  warehouseId?: string;
  itemCount?: number;
  totalAmount: Money;
  paymentStatus?: OrderPaymentStatus;
  /** date (YYYY-MM-DD). */
  deliveryDate?: string | null;
  placedAt: string;
  /** Display name for the buyer (CUSTOMER or WALK_IN); `null` for walk-in. openapi `AdminOrderSummary.customerName`. */
  customerName?: string | null;
  /** Masked mobile `******XXXX` (BR-92); null when not applicable. openapi `AdminOrderSummary.customerMobileMasked`. */
  customerMobileMasked?: string | null;
  /** ISO-8601: when the order was packed. `null` until packed. openapi `AdminOrderSummary.packedAt`. */
  packedAt?: string | null;
  /** ISO-8601: when the order moved to READY_FOR_PICKUP. `null` until then. openapi `AdminOrderSummary.readyAt`. */
  readyAt?: string | null;
}

/** One line of `AdminOrderDetail.items` (farm-anonymous, BR-99). */
export interface AdminOrderLineDto {
  /** The crop id. */
  productId: string;
  name: string;
  grade: Grade;
  /** kg, exactly 3 decimals. */
  qtyKg: QuantityKg;
  unitPrice: Money;
  /** Percent, 2 decimals, as stored on the line. */
  gstRate: string;
  gstAmount: Money;
  lineTotal: Money;
}

/** `AdminOrderDetail.buyer`: CUSTOMER (id and code) or WALK_IN. The mobile is masked for every scope (BR-92). */
export interface AdminOrderBuyerDto {
  kind: 'CUSTOMER' | 'WALK_IN';
  customerId: string | null;
  customerCode: string | null;
  name: string;
  /** `******1234` (MaskedMobile), or null. */
  mobileMasked: string | null;
}

/** `AdminOrderDetail.timeline`: status changes and times only; no note, no actor. */
export interface AdminOrderTimelineDto {
  fromStatus: AdminOrderStatus | null;
  toStatus: AdminOrderStatus;
  at: string;
}

/**
 * docs/openapi.yaml `AdminOrderDetail`: an allow-list with no farm identity,
 * no batch ids, no OTP or its hash, no delivery address (BR-99, BR-16, BR-20).
 */
export interface AdminOrderDetailDto {
  id: string;
  orderNumber: string;
  channel: 'ONLINE' | 'DIRECT' | 'MARKET' | 'HORECA' | 'B2B';
  status: AdminOrderStatus;
  fulfilmentType: AdminFulfilmentType;
  paymentMethod: AdminPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  warehouse: { id: string; name: string };
  buyer: AdminOrderBuyerDto;
  items: AdminOrderLineDto[];
  totals: { subtotal: Money; deliveryFee: Money; discount: Money; gst: Money; total: Money };
  invoice: { id: string; invoiceNumber: string; status: OrderInvoiceStatus } | null;
  fulfilment: {
    deliveryDate: string | null;
    deliverySlot: DeliverySlot | null;
    /** True while a handover OTP is set and not yet verified. The code itself is never sent (BR-20). */
    otpRequired: boolean;
    otpVerifiedAt: string | null;
  };
  timeline: AdminOrderTimelineDto[];
  placedAt: string;
  packedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

/**
 * The 200 body of pack / dispatch / verify-otp: docs/openapi.yaml `Order`
 * (OrderSummary plus lines and amounts). The server sends its own order shape
 * (spec gap), so only the fields both share are typed; the app reads `status`.
 */
export interface OrderDto {
  id: string;
  orderNumber?: string;
  /** The stored status after the action, e.g. PACKED or READY_FOR_PICKUP. */
  status: AdminOrderStatus;
  otpRequired?: boolean;
}

/** One packed line: docs/openapi.yaml pack body `packedLines[]`. */
export interface PackedLine {
  orderItemId: string;
  fulfilledQtyKg: QuantityKg;
}

/** docs/openapi.yaml pack request body (optional). */
export interface PackOrderBody {
  packedLines?: PackedLine[];
}

/** docs/openapi.yaml dispatch request body. */
export interface DispatchOrderBody {
  /** Max 20 characters. */
  vehicleNumber?: string;
  deliveryPartnerId?: string;
  /** date-time. */
  expectedArrival?: string;
}

/** docs/openapi.yaml cancel request body: a reason of 1 to 500 characters. */
export interface CancelOrderBody {
  reason: string;
}

/** docs/openapi.yaml createAdminOrderIssue request body. */
export interface CreateOrderIssueBody {
  /** 1 to 100 characters. */
  issueType: string;
  /** 1 to 4000 characters. */
  description: string;
  /** Order line ids (uuid). The detail carries no order-item id today, so the app sends none. */
  lineItemIds?: string[];
}

/** docs/openapi.yaml `OrderIssueResponse`: the created issue. */
export interface OrderIssueResponseDto {
  id: string;
  issueNumber: string;
  status: string;
}

/** docs/openapi.yaml `DeliveryPartner`. */
export interface DeliveryPartnerDto {
  id: string;
  name: string;
  phone: string;
  vehicleRef?: string | null;
  isActive: boolean;
  createdAt: string;
}

/** docs/openapi.yaml verify-otp request body. */
export interface VerifyOtpBody {
  /** The customer's 4-digit code, `^[0-9]{4}$` (BR-20). */
  otp: string;
  podPhotoUrl?: string;
}

/** docs/openapi.yaml assign-warehouse request body. */
export interface AssignWarehouseBody {
  /** The fulfilling warehouse (uuid). */
  warehouseId: string;
  /** Max 300 characters. */
  reason?: string;
}

export interface ListAdminOrdersParams {
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
  status?: OrderListStatusFilter | undefined;
  /** Narrows the caller's scope only; another warehouse is an empty page (BR-30). */
  warehouseId?: string | undefined;
  channel?: SalesChannel | undefined;
  /** date (YYYY-MM-DD). */
  deliveryDate?: string | undefined;
}

/**
 * Problem codes these endpoints document: 401/403/404/422/500, 409 CONFLICT and
 * INVALID_STATE_TRANSITION (an action from the wrong status), OTP_INVALID (422,
 * wrong code; `meta.remainingAttempts`) and OTP_LOCKED (429, too many wrong
 * codes) on verify-otp (BR-20), and WAREHOUSE_SCOPE_VIOLATION for a Sub
 * Warehouse Admin with no warehouse assigned.
 */
export const ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_FAILED',
  'RATE_LIMITED',
  'INTERNAL',
  'INVALID_STATE_TRANSITION',
  'OTP_INVALID',
  'OTP_LOCKED',
  'WAREHOUSE_SCOPE_VIOLATION',
];

/** docs/openapi.yaml verify-otp `otp` pattern: exactly four ASCII digits. */
const PICKUP_OTP_RE = /^[0-9]{4}$/;

/** True for a code the server can accept: exactly four digits (BR-20). */
export function isPickupOtp(otp: string): boolean {
  return PICKUP_OTP_RE.test(otp);
}

/** Thrown, with no request made, for a pickup code that is not exactly four digits. */
export class PickupOtpFormatError extends Error {
  constructor() {
    super('A pickup OTP is exactly 4 digits.');
    this.name = 'PickupOtpFormatError';
  }
}

/** docs/openapi.yaml GET /admin/orders/summary: order counts in the caller's scope (order.list.view_all). */
export interface OrdersSummaryDto {
  total: number;
  byStatus: Record<string, number>;
  byWarehouse: { warehouseId: string; name: string; count: number }[];
  /** CONFIRMED orders in the same scope and filters with at least one SHORTAGE line (BR-320). */
  stockShortageOrders: number;
}

/** docs/openapi.yaml stock-check line `status`. */
export type StockLineStatus = 'IN_STOCK' | 'SHORTAGE';

/** docs/openapi.yaml stock-check `status`: INSUFFICIENT when any line is short. */
export type StockCheckStatus = 'AVAILABLE' | 'INSUFFICIENT';

/**
 * One line of GET /admin/orders/{id}/stock-check (BR-320). Every quantity is a
 * kg string with exactly three decimals; the screens turn them into grams.
 */
export interface StockCheckLineDto {
  orderItemId: string;
  cropId: string;
  cropName: string;
  grade: Grade;
  /** The line's ordered quantity. */
  orderedKg: QuantityKg;
  /** Free on the shelf now, claimed by nothing else (BR-100), for the line's crop and grade. */
  availableStockKg: QuantityKg;
  /** Already set aside for THIS order at checkout (net of any restock, BR-249). */
  reservedKg: QuantityKg;
  /** What can fill the line: min(ordered, set aside + free shelf). */
  availableKg: QuantityKg;
  /** ordered - available, never negative. */
  shortageKg: QuantityKg;
  status: StockLineStatus;
}

/** docs/openapi.yaml GET /admin/orders/{id}/stock-check 200 (BR-320). Farm-anonymous. */
export interface StockCheckDto {
  orderId: string;
  orderNumber: string;
  status: StockCheckStatus;
  lines: StockCheckLineDto[];
}

/**
 * BR-320: per line, what checkout already set aside for this order plus the
 * free shelf at its warehouse, against what was ordered. Any order status
 * answers; 404 outside the caller's scope (BR-30).
 */
export function getOrderStockCheck(orderId: string, signal?: AbortSignal): Promise<StockCheckDto> {
  return adminGet<StockCheckDto>(`/admin/orders/${encodeURIComponent(orderId)}/stock-check`, undefined, signal);
}

export function getOrdersSummary(params: { warehouseId?: string | undefined } = {}, signal?: AbortSignal): Promise<OrdersSummaryDto> {
  return adminGet<OrdersSummaryDto>('/admin/orders/summary', { warehouseId: params.warehouseId }, signal);
}

export function listAdminOrders(params: ListAdminOrdersParams = {}, signal?: AbortSignal): Promise<Page<OrderSummaryDto>> {
  return adminGet<Page<OrderSummaryDto>>(
    '/admin/orders',
    {
      cursor: params.cursor,
      limit: params.limit,
      status: params.status,
      warehouseId: params.warehouseId,
      channel: params.channel,
      deliveryDate: params.deliveryDate,
    },
    signal,
  );
}

/** One order of any channel; 404 when it is outside the caller's scope (BR-30). */
export function getAdminOrder(orderId: string, signal?: AbortSignal): Promise<AdminOrderDetailDto> {
  return adminGet<AdminOrderDetailDto>(`/admin/orders/${encodeURIComponent(orderId)}`, undefined, signal);
}

/** Mark a CONFIRMED order packed (409 INVALID_STATE_TRANSITION from any other status). */
export function packOrder(orderId: string, body: PackOrderBody, idempotencyKey: string): Promise<OrderDto> {
  return adminPost<OrderDto>(`/admin/orders/${encodeURIComponent(orderId)}/pack`, body, { idempotencyKey });
}

/** Move a PACKED order on: a pickup order to READY_FOR_PICKUP (the server's rule; see the header). */
export function dispatchOrder(orderId: string, body: DispatchOrderBody, idempotencyKey: string): Promise<OrderDto> {
  return adminPost<OrderDto>(`/admin/orders/${encodeURIComponent(orderId)}/dispatch`, body, { idempotencyKey });
}

/** Assign or reassign a CONFIRMED / PENDING_PAYMENT order's fulfilling warehouse (order.warehouse.assign, BR-27). */
export function assignOrderWarehouse(orderId: string, body: AssignWarehouseBody, idempotencyKey: string): Promise<OrderDto> {
  return adminPost<OrderDto>(`/admin/orders/${encodeURIComponent(orderId)}/assign-warehouse`, body, { idempotencyKey });
}

/**
 * Verify the customer's handover code; success moves a pickup order to
 * PICKED_UP. A code that is not exactly four digits is refused here, before
 * any request, so it never costs the customer one of the server's attempts.
 */
export function verifyPickupOtp(orderId: string, body: VerifyOtpBody, idempotencyKey: string): Promise<OrderDto> {
  if (!isPickupOtp(body.otp)) return Promise.reject(new PickupOtpFormatError());
  return adminPost<OrderDto>(`/admin/orders/${encodeURIComponent(orderId)}/verify-otp`, body, { idempotencyKey });
}

/**
 * Cancel an order (order.cancel, BR-35). 409 when it is already DELIVERED or
 * PICKED_UP; returns the cancelled order detail.
 */
export function cancelAdminOrder(orderId: string, body: CancelOrderBody, idempotencyKey: string): Promise<AdminOrderDetailDto> {
  return adminPost<AdminOrderDetailDto>(`/admin/orders/${encodeURIComponent(orderId)}/cancel`, body, { idempotencyKey });
}

/** Record an operational issue against an order (warehouse.issue.manage, BR-152); 201 with the issue id and number. */
export function createAdminOrderIssue(orderId: string, body: CreateOrderIssueBody, idempotencyKey: string): Promise<OrderIssueResponseDto> {
  return adminPost<OrderIssueResponseDto>(`/admin/orders/${encodeURIComponent(orderId)}/issues`, body, { idempotencyKey });
}

/** The active delivery partners the dispatch step offers (delivery.partner.manage, BR-157). */
export function listDeliveryPartners(signal?: AbortSignal): Promise<DeliveryPartnerDto[]> {
  return adminGet<DeliveryPartnerDto[]>('/admin/delivery-partners', { status: 'active' }, signal);
}
