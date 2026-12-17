import { z } from 'zod';
import type { Money } from '@tohfa/shared-types';
import {
  orderStatuses,
  salesChannels,
  deliverySlots,
  type OrderStatus,
  type SalesChannel,
  type FulfillmentType,
  type DeliverySlot,
  type ProduceGrade,
} from './orders.schema.js';
import { decodeAdminOrderCursor } from './fulfilment.cursor.js';

export const adminOrdersQuerySchema = z.object({
  // Opaque keyset cursor (fulfilment.cursor.ts); anything this endpoint did not produce is 422.
  cursor: z
    .string()
    .refine((raw) => decodeAdminOrderCursor(raw) !== null, { message: 'Invalid cursor.' })
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(orderStatuses).optional(),
  warehouseId: z.string().uuid().optional(),
  channel: z.enum(salesChannels).optional(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // BR-127: a literal, case-insensitive substring of the order number or the buyer name (never a
  // mobile number). Trimmed; blank or longer than 100 characters is 422. Same shape as BR-122's `q`.
  q: z.string().trim().min(1, 'q must not be blank').max(100, 'q must be at most 100 characters').optional(),
});
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;

export const assignWarehouseSchema = z.object({
  warehouseId: z.string().uuid(),
  reason: z.string().max(300).optional(),
});
export type AssignWarehouseRequest = z.infer<typeof assignWarehouseSchema>;

export const packOrderSchema = z.object({
  packedLines: z
    .array(
      z.object({
        orderItemId: z.string().uuid(),
        fulfilledQtyKg: z.string().regex(/^[0-9]{1,9}(\.[0-9]{1,3})?$/),
      }),
    )
    .optional(),
});
export type PackOrderRequest = z.infer<typeof packOrderSchema>;

export const dispatchOrderSchema = z.object({
  vehicleNumber: z.string().max(20).optional(),
  deliveryPartnerId: z.string().uuid().optional(),
  slot: z.enum(deliverySlots).optional(),
});
export type DispatchOrderRequest = z.infer<typeof dispatchOrderSchema>;

export const verifyOtpSchema = z.object({
  otp: z.string().regex(/^[0-9]{4}$/, 'OTP must be 4 digits'),
  podPhotoUrl: z.string().url().optional(),
});
export type VerifyOtpRequest = z.infer<typeof verifyOtpSchema>;

export const orderTrackingEventSchema = z.object({
  id: z.string().optional(),
  status: z.enum(orderStatuses),
  at: z.string(),
  note: z.string().nullable().optional(),
});
export type OrderTrackingEvent = z.infer<typeof orderTrackingEventSchema>;

export const orderTrackingSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum(orderStatuses),
  otpRequired: z.boolean(),
  estimatedArrival: z.string().nullable().optional(),
  events: z.array(orderTrackingEventSchema),
});
export type OrderTracking = z.infer<typeof orderTrackingSchema>;

export interface AdminOrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  channel: SalesChannel;
  fulfillmentType: FulfillmentType;
  warehouseId: string;
  itemCount: number;
  totalAmount: Money;
  paymentStatus: string;
  deliveryDate: string | null;
  placedAt: string;
}

/**
 * GET /admin/orders list item (openapi `AdminOrderSummary`, BR-101 owner amendment 2026-10-23): the
 * summary plus the buyer's name and BR-92-masked mobile. Built only by `toAdminOrderListItem`.
 */
export interface AdminOrderListItem extends AdminOrderSummary {
  buyerName: string | null;
  customerName: string | null;
  customerMobileMasked: string | null;
  /** BR-101 owner amendment 2026-10-26: `orders.packed_at`, the value the detail reports. */
  packedAt: string | null;
  /** BR-101 owner amendment 2026-10-26: the first READY_FOR_PICKUP row of order_status_history. */
  readyAt: string | null;
}

export interface AdminOrderDetail extends AdminOrderSummary {
  subtotal: Money;
  deliveryFee: Money;
  discount: Money;
  gstAmount: Money;
  deliverySlot: DeliverySlot | null;
  deliveryAddressId: string | null;
  otpRequired: boolean;
  cancellationReason: string | null;
  deliveredAt: string | null;
  items: Array<{
    id: string;
    productId: string;
    name: string;
    grade: ProduceGrade;
    qtyKg: string;
    fulfilledQtyKg?: string;
    unitPrice: Money;
    gstRate?: number;
    gstAmount?: Money;
    lineTotal: Money;
  }>;
}

// ---------------------------------------------------------------------------
// GET /admin/orders/{orderId} — general admin order detail (BR-99).
//
// Strict (allow-list) response schema matching docs/openapi.yaml `AdminOrderDetail`. Every object
// is `.strict()` so an extra key at any depth (a farmer id, a batch id, the OTP hash) fails the
// parse in the service instead of reaching the wire (BR-16, BR-20, BR-90).
// The enums are the database values (any channel, including DIRECT); they are declared here rather
// than reusing `salesChannels` / `fulfillmentTypes`, which predate DIRECT and carry legacy aliases.
// ---------------------------------------------------------------------------
export const adminOrderChannels = ['ONLINE', 'DIRECT', 'MARKET', 'HORECA', 'B2B'] as const;
export type AdminOrderChannel = (typeof adminOrderChannels)[number];
export const adminOrderStatuses = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PACKED',
  'DISPATCHED',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'PICKED_UP',
  'CANCELLED',
  'RETURNED',
] as const;
export type AdminOrderStatus = (typeof adminOrderStatuses)[number];
export const adminOrderFulfilmentTypes = ['PICKUP', 'DELIVERY'] as const;
export type AdminOrderFulfilmentType = (typeof adminOrderFulfilmentTypes)[number];
export const adminOrderPaymentMethods = ['WALLET', 'UPI', 'CARD', 'NETBANKING', 'CASH'] as const;
export type AdminOrderPaymentMethod = (typeof adminOrderPaymentMethods)[number];
// REFUND_DUE (migration 0068, BR-94i): a counter sale cancelled after its UPI payment was captured.
export const adminOrderPaymentStatuses = ['PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUNDED', 'FAILED', 'REFUND_DUE'] as const;
export type AdminOrderPaymentStatus = (typeof adminOrderPaymentStatuses)[number];
export const adminOrderInvoiceStatuses = ['DRAFT', 'ISSUED', 'CANCELLED', 'CREDIT_NOTED'] as const;
export type AdminOrderInvoiceStatus = (typeof adminOrderInvoiceStatuses)[number];

const moneyString = z.string().regex(/^-?[0-9]{1,10}\.[0-9]{2}$/);
const qtyKgString = z.string().regex(/^[0-9]{1,9}\.[0-9]{3}$/);
const isoInstant = z.string().datetime({ offset: true });
const maskedMobile = z.string().regex(/^\*+[0-9]{0,4}$/);

export const adminOrderIdParams = z.object({ orderId: z.string().uuid() });

export const adminOrderDeliveryAddressSchema = z
  .object({
    line1: z.string(),
    line2: z.string().nullable(),
    city: z.string(),
    district: z.string().nullable(),
    state: z.string().nullable(),
    pincode: z.string(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  })
  .strict();
export type AdminOrderDeliveryAddress = z.infer<typeof adminOrderDeliveryAddressSchema>;

export const adminOrderDeliveryPartnerSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    phone: z.string(),
    vehicleRef: z.string().nullable(),
  })
  .strict();
export type AdminOrderDeliveryPartner = z.infer<typeof adminOrderDeliveryPartnerSchema>;

export const adminOrderDetailResponse = z
  .object({
    id: z.string().uuid(),
    orderNumber: z.string(),
    channel: z.enum(adminOrderChannels),
    status: z.enum(adminOrderStatuses),
    fulfilmentType: z.enum(adminOrderFulfilmentTypes),
    pickupType: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    paymentMethod: z.enum(adminOrderPaymentMethods),
    paymentStatus: z.enum(adminOrderPaymentStatuses),
    warehouse: z.object({ id: z.string().uuid(), name: z.string() }).strict(),
    buyer: z
      .object({
        kind: z.enum(['CUSTOMER', 'WALK_IN']),
        customerId: z.string().uuid().nullable(),
        customerCode: z.string().nullable(),
        name: z.string(),
        mobileMasked: maskedMobile.nullable(),
      })
      .strict(),
    items: z.array(
      z
        .object({
          id: z.string().uuid().optional(),
          productId: z.string().uuid(),
          name: z.string(),
          grade: z.enum(['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT']),
          qtyKg: qtyKgString,
          unitPrice: moneyString,
          gstRate: z.string().regex(/^[0-9]{1,3}\.[0-9]{2}$/),
          gstAmount: moneyString,
          lineTotal: moneyString,
        })
        .strict(),
    ),
    totals: z
      .object({
        subtotal: moneyString,
        deliveryFee: moneyString,
        discount: moneyString,
        gst: moneyString,
        total: moneyString,
      })
      .strict(),
    invoice: z
      .object({ id: z.string().uuid(), invoiceNumber: z.string(), status: z.enum(adminOrderInvoiceStatuses) })
      .strict()
      .nullable(),
    fulfilment: z
      .object({
        deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        deliverySlot: z.enum(deliverySlots).nullable(),
        otpRequired: z.boolean(),
        otpVerifiedAt: isoInstant.nullable(),
      })
      .strict(),
    timeline: z.array(
      z
        .object({
          fromStatus: z.enum(adminOrderStatuses).nullable(),
          toStatus: z.enum(adminOrderStatuses),
          at: isoInstant,
        })
        .strict(),
    ),
    placedAt: isoInstant,
    packedAt: isoInstant.nullable(),
    completedAt: isoInstant.nullable(),
    cancelledAt: isoInstant.nullable(),
    deliveryAddress: adminOrderDeliveryAddressSchema.nullable(),
    deliveryPartner: adminOrderDeliveryPartnerSchema.nullable(),
    deliverySlot: z.enum(deliverySlots).nullable(),
  })
  .strict();
export type AdminOrderDetailResponse = z.infer<typeof adminOrderDetailResponse>;

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type CancelOrderRequest = z.infer<typeof cancelOrderSchema>;

export const orderIssueSchema = z.object({
  lineItemIds: z.array(z.string().uuid()).optional(),
  issueType: z.string().trim().max(100).optional().default('OTHER'),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().default('MEDIUM'),
  description: z.string().trim().min(1).max(4000),
});
export type OrderIssueRequest = z.infer<typeof orderIssueSchema>;

export const orderIssueResponseSchema = z.object({
  id: z.string().uuid(),
  issueNumber: z.string(),
  status: z.string(),
});
export type OrderIssueResponse = z.infer<typeof orderIssueResponseSchema>;

/** kg with exactly three decimals, as every quantity of the stock check is sent (BR-309). */
const stockKg = z.string().regex(/^\d+\.\d{3}$/);

/**
 * BR-309 (owner decision 2026-12-15; supersedes the BR-156 definitions). Per order line, at the
 * order's warehouse, for the line's crop and grade:
 *   orderedKg        the line's ordered quantity;
 *   reservedKg       already set aside for THIS order: its checkout SALE ledger rows net of any
 *                    cancellation / refunded-return restock (BR-249), counted for this line;
 *   availableStockKg free on the shelf now, claimed by nothing else (BR-100 effective shelf);
 *   availableKg      what can fill the line: min(orderedKg, reservedKg + free shelf);
 *   shortageKg       orderedKg - availableKg;
 *   status           SHORTAGE when shortageKg > 0, else IN_STOCK.
 */
export const stockCheckLineSchema = z.object({
  orderItemId: z.string().uuid(),
  cropId: z.string().uuid(),
  cropName: z.string(),
  grade: z.string(),
  orderedKg: stockKg,
  availableStockKg: stockKg,
  reservedKg: stockKg,
  availableKg: stockKg,
  shortageKg: stockKg,
  status: z.enum(['IN_STOCK', 'SHORTAGE']),
});

export const stockCheckResponseSchema = z.object({
  orderId: z.string().uuid(),
  orderNumber: z.string(),
  status: z.enum(['AVAILABLE', 'INSUFFICIENT']),
  lines: z.array(stockCheckLineSchema),
});
export type StockCheckResponse = z.infer<typeof stockCheckResponseSchema>;

export const ordersSummaryQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type OrdersSummaryQuery = z.infer<typeof ordersSummaryQuerySchema>;

export const warehouseOrderCountSchema = z.object({
  warehouseId: z.string().uuid(),
  name: z.string(),
  count: z.number().int().nonnegative(),
});
export type WarehouseOrderCount = z.infer<typeof warehouseOrderCountSchema>;

/** docs/openapi.yaml GET /admin/orders/summary 200 (BR-163; `stockShortageOrders` BR-309). */
export const ordersSummaryResponseSchema = z.object({
  total: z.number().int().nonnegative(),
  byStatus: z.record(z.number().int().nonnegative()),
  byWarehouse: z.array(warehouseOrderCountSchema),
  /** CONFIRMED orders in the same filter with at least one SHORTAGE line under BR-309. */
  stockShortageOrders: z.number().int().nonnegative(),
});
export type OrdersSummaryResponse = z.infer<typeof ordersSummaryResponseSchema>;
