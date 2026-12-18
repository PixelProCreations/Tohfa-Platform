import { z } from 'zod';
import { isCalendarDate } from '../certifications/certifications.schema.js';

// docs/openapi.yaml PurchaseOrderStatus and the database enum po_status (migration 0001). This
// list used to say FULLY_RECEIVED / CLOSED, values the database cannot hold, so `status=RECEIVED`
// on the list was refused; BR-310 is the first code path that moves an order past ISSUED.
export const poStatuses = [
  'ISSUED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;
export type PoStatus = (typeof poStatuses)[number];

export const produceGrades = ['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT'] as const;
export type ProduceGrade = (typeof produceGrades)[number];

/**
 * BR-310 (UNCONFIRMED set): why a farmer delivery came in short of what the purchase order still
 * expected, and why an order was closed short. Mirrored by docs/openapi.yaml ShortfallReason and
 * the CHECK constraints of migration 0256.
 */
export const shortfallReasons = [
  'TRANSIT_LOSS',
  'WEIGHING_DIFFERENCE',
  'PARTIAL_HARVEST',
  'FARMER_NOT_DELIVERED_BALANCE',
  'OTHER',
] as const;
export type ShortfallReason = (typeof shortfallReasons)[number];

/** BR-310: the free-text note next to a shortfall reason; same 500 bound as the other receiving notes. */
export const SHORTFALL_NOTE_MAX = 500;
export const shortfallNote = z
  .string()
  .trim()
  .min(1, 'note must not be blank')
  .max(SHORTFALL_NOTE_MAX, `note must be at most ${SHORTFALL_NOTE_MAX} characters`);

export const purchaseOrderIdParams = z
  .object({
    id: z.string().uuid('Purchase Order id must be a valid UUID'),
  })
  .strict();
export type PurchaseOrderIdParams = z.infer<typeof purchaseOrderIdParams>;

/** A real calendar date, `YYYY-MM-DD` (2026-02-30 is refused, not rolled over). */
const calendarDate = z
  .string()
  .refine(isCalendarDate, { message: 'Must be a real calendar date in YYYY-MM-DD format' });

/**
 * BR-122: the search and date-range parameters shared by the admin purchase-order and goods-receipt
 * lists. `q` is matched literally by the repos (wildcards escaped); `from` / `to` are inclusive
 * Asia/Kolkata days of the list's own timestamp (the BR-115 convention).
 */
export const intakeListSearchFields = {
  q: z.string().trim().min(1, 'q must not be blank').max(100, 'q must be at most 100 characters').optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
};

/** BR-122: `from` later than `to` is 422 on `query.to`. */
export function fromNotAfterTo(query: { from?: string | undefined; to?: string | undefined }): boolean {
  return query.from === undefined || query.to === undefined || query.from <= query.to;
}
export const fromNotAfterToIssue = { message: '"from" must be earlier than or equal to "to"', path: ['to'] };

export const listPurchaseOrdersQuery = z
  .object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(poStatuses).optional(),
    warehouseId: z.string().uuid().optional(),
    ...intakeListSearchFields,
  })
  .strict()
  .refine(fromNotAfterTo, fromNotAfterToIssue);
export type ListPurchaseOrdersQuery = z.infer<typeof listPurchaseOrdersQuery>;

export const purchaseOrderResponse = z.object({
  id: z.string().uuid(),
  poNumber: z.string(),
  farmerId: z.string().uuid(),
  listingId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  cropId: z.string().uuid(),
  grade: z.enum(produceGrades),
  quantityKg: z.string(),
  pricePerKg: z.string(),
  totalAmount: z.string(),
  status: z.enum(poStatuses),
  expectedDeliveryDate: z.string().nullable().optional(),
  issuedAt: z.string(),
  // BR-119: crop_master.name, joined in the read; null when the crop row is missing.
  cropName: z.string().nullable().optional(),
  // BR-310: set when an admin closed the order short (the balance will not be delivered); null
  // otherwise. Optional because the approval response (createForListing) does not read them.
  shortClosedAt: z.string().nullable().optional(),
  shortCloseReason: z.enum(shortfallReasons).nullable().optional(),
  shortCloseNote: z.string().nullable().optional(),
});
export type PurchaseOrderResponse = z.infer<typeof purchaseOrderResponse>;

export const goodsReceiptSummary = z.object({
  id: z.string().uuid(),
  grnNumber: z.string(),
  purchaseOrderId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  grossQtyKg: z.string(),
  acceptedQtyKg: z.string().optional(),
  rejectedQtyKg: z.string().optional(),
  status: z.string(),
  receivedAt: z.string(),
  // BR-119: the purchase order's crop name, joined in the receipts query (no per-row lookup).
  cropName: z.string().nullable().optional(),
  // BR-310: the shortfall recorded at intake; null when the receipt was not short or predates BR-310.
  shortfallQtyKg: z.string().nullable().optional(),
  shortfallReason: z.enum(shortfallReasons).nullable().optional(),
  shortfallNote: z.string().nullable().optional(),
});
export type GoodsReceiptSummary = z.infer<typeof goodsReceiptSummary>;

export const purchaseOrderDetailResponse = purchaseOrderResponse.extend({
  farmerName: z.string().optional(),
  tohfaFarmerId: z.string().optional(),
  receivedQtyKg: z.string().optional(),
  goodsReceipts: z.array(goodsReceiptSummary).default([]),
});
export type PurchaseOrderDetailResponse = z.infer<typeof purchaseOrderDetailResponse>;

/**
 * A row of GET /admin/purchase-orders (openapi `PurchaseOrderListItem`): the purchase order plus
 * the farmer's and crop's display names. Admin-only surface (`purchase.order.view`), so naming the
 * farmer here is not a BR-16 leak; null when the farmer, its user or the crop row is missing.
 */
export const purchaseOrderListItem = purchaseOrderResponse.extend({
  farmerName: z.string().nullable(),
  cropName: z.string().nullable(),
});
export type PurchaseOrderListItem = z.infer<typeof purchaseOrderListItem>;

export const listPurchaseOrdersResponse = z.object({
  items: z.array(purchaseOrderListItem),
  page: z.object({
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  }),
});
export type ListPurchaseOrdersResponse = z.infer<typeof listPurchaseOrdersResponse>;

/**
 * BR-310: POST /admin/purchase-orders/{id}/close-short. The reason is required; the note is
 * required when the reason is OTHER (the same rule as a short receipt's note).
 */
export const closeShortBody = z
  .object({
    reason: z.enum(shortfallReasons),
    note: shortfallNote.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.reason === 'OTHER' && body.note === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'note is required when reason is OTHER' });
    }
  });
export type CloseShortBody = z.infer<typeof closeShortBody>;
