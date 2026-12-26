/**
 * Goods receiving against purchase orders (docs/openapi.yaml tag Purchase):
 *   GET  /admin/purchase-orders                        purchase.order.view             (BR-30; Sub = own)
 *   GET  /admin/purchase-orders/{id}                   purchase.order.view
 *   POST /admin/purchase-orders/{id}/close-short       purchase.order.close_short      (BR-321; Sub = own)
 *   GET  /admin/goods-receipts                         inventory.goods_receipt.record  (BR-30)
 *   POST /admin/goods-receipts                         inventory.goods_receipt.record  (BR-30, BR-37; Idempotency-Key)
 *   POST /admin/goods-receipts/token-lookup           inventory.goods_receipt.record  (BR-335)
 *   GET  /admin/goods-receipts/{id}                    inventory.goods_receipt.record
 *   POST /admin/goods-receipts/{id}/quality-check      inventory.quality_check.perform (BR-37; Idempotency-Key)
 *   POST /admin/goods-receipts/{id}/counter-offer      inventory.quality.counter_offer (BR-10, BR-11; Idempotency-Key)
 *   POST /admin/goods-receipts/{id}/buy-at-agreed-price  inventory.quality.counter_offer (BR-335; Idempotency-Key)
 *   POST /admin/goods-receipts/{id}/return-to-farmer     inventory.quality.counter_offer (BR-335; Idempotency-Key)
 *
 * Quantities stay as the API's kg strings here (`Quantity`, at most 3
 * decimals) and Money as its decimal string; the screens' mappers turn them
 * into integer grams and paise. Ids are uuids; poNumber / grnNumber are the
 * human codes.
 *
 * The three writes take an Idempotency-Key as the spec asks. The server
 * IGNORES it on all three today (server gap), so a retry after a timeout could
 * record a second receipt; the wizard therefore keeps the created receipt id
 * and re-reads the order before it retries a create (see
 * screens/warehouse/receiving-qc/submission.ts).
 *
 * Spec gaps the types below make visible (docs/openapi.yaml should say these):
 *  - QualityCheckCreate: the server REQUIRES `items`, the five checklist rows,
 *    and refuses a rejected quantity without `defectNotes` (or a
 *    `rejectionReason` the spec does not list). Neither is in the spec.
 *  - GoodsReceipt rows also carry `poNumber`, `cropName` and `grade`, which the
 *    spec omits; they are typed optional and only used when present.
 *  - The batch the accepted goods were stocked as (BR-106) comes back on the
 *    quality check answer (`batch`) and on every receipt (`batchId`,
 *    `batchCode`, null until stocked); the app shows one only when it is sent.
 *
 * BR-321 short farmer delivery: a receipt whose gross is below what the order
 * still expects carries a `shortfallReason` (and a `shortfallNote`, required
 * for OTHER). The server computes the shortfall itself (`shortfallQtyKg` on
 * every receipt read, null when there is none or for receipts recorded before
 * BR-321) and ignores a reason it does not need, so the app may send one
 * whenever it shows a shortage. A PARTIALLY_RECEIVED order can be closed short
 * (closeShortPurchaseOrder): it becomes RECEIVED with `shortClosedAt`,
 * `shortCloseReason` and `shortCloseNote` set. That write takes no
 * Idempotency-Key (it moves no money; a replay is a 409).
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { ErrorCode, GenericProblemCode, Money } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPost } from './http';
import type { BatchDto, Grade, QuantityKg } from './inventory';

/** docs/openapi.yaml `PurchaseOrderStatus`. */
export type PurchaseOrderStatus = 'ISSUED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

/** docs/openapi.yaml `GoodsReceipt.status`. */
export type GoodsReceiptStatus = 'AWAITING_QC' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED' | 'COUNTER_OFFERED';

/** docs/openapi.yaml `QualityCheckCreate.outcome`. */
export type QualityOutcome = 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED';

/** docs/openapi.yaml `CounterOfferStatus`. */
export type CounterOfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'LAPSED';

/** BR-321: why a delivery came in short of the order (the docs/openapi.yaml shortfall reason enum). */
export type ShortfallReason = 'TRANSIT_LOSS' | 'WEIGHING_DIFFERENCE' | 'PARTIAL_HARVEST' | 'FARMER_NOT_DELIVERED_BALANCE' | 'OTHER';

/** The five shortfall reasons, in the order a picker offers them. */
export const SHORTFALL_REASONS: readonly ShortfallReason[] = [
  'TRANSIT_LOSS',
  'WEIGHING_DIFFERENCE',
  'PARTIAL_HARVEST',
  'FARMER_NOT_DELIVERED_BALANCE',
  'OTHER',
];

/** docs/openapi.yaml `PurchaseOrder`. */
export interface PurchaseOrderDto {
  id: string;
  poNumber: string;
  farmerId: string;
  listingId?: string;
  warehouseId: string;
  cropId?: string;
  grade?: Grade;
  quantityKg: QuantityKg;
  pricePerKg: Money;
  totalAmount: Money;
  status: PurchaseOrderStatus;
  /** date (YYYY-MM-DD). */
  expectedDeliveryDate?: string | null;
  issuedAt?: string;
  /** `crop_master.name`, joined by the API on the list and the detail; null when the crop row is missing. Admin surface only. */
  cropName?: string | null;
  /** BR-321: when the order was closed short (ISO instant); null / absent when it never was. */
  shortClosedAt?: string | null;
  /** BR-321: why it was closed short. */
  shortCloseReason?: ShortfallReason | null;
  /** BR-321: the note given when it was closed short. */
  shortCloseNote?: string | null;
}

/** docs/openapi.yaml `PurchaseOrderDetail`: the order plus the farmer and its receipts (admin-only, BR-16). */
export interface PurchaseOrderDetailDto extends PurchaseOrderDto {
  farmerName?: string;
  tohfaFarmerId?: string;
  /** In the spec; the server does not send it today. */
  receivedQtyKg?: QuantityKg;
  goodsReceipts?: GoodsReceiptDto[];
}

/** docs/openapi.yaml `GoodsReceipt`. */
export interface GoodsReceiptDto {
  id: string;
  grnNumber: string;
  /** BR-335: null while a token delivery has no order (its quality check creates it). */
  purchaseOrderId: string | null;
  /** BR-335: the listing a token delivery is for. */
  listingId?: string | null;
  listingNumber?: string | null;
  warehouseId: string;
  grossQtyKg: QuantityKg;
  acceptedQtyKg?: QuantityKg;
  rejectedQtyKg?: QuantityKg;
  rejectionReason?: string | null;
  vehicleNumber?: string | null;
  /** BR-314: the receipt's photos as short-lived signed read URLs (never storage keys). */
  photos?: string[];
  status: GoodsReceiptStatus;
  /** A user uuid only; the spec carries no name. */
  receivedBy?: string;
  receivedAt: string;
  /** BR-106: the batch this receipt was stocked as; null until accepted goods are stocked. */
  batchId?: string | null;
  /** BR-106: that batch's code (`BATCH-<year>-<6 digits>`). */
  batchCode?: string | null;
  /** The order's number; the listing's while there is no order (BR-335). */
  poNumber?: string;
  /** Sent by the server, not in the spec (spec gap). */
  cropName?: string;
  /** Sent by the server, not in the spec (spec gap). */
  grade?: Grade;
  /**
   * BR-321: how far this receipt fell short of what the order still expected
   * (kg string), computed by the server. Null when it did not, and absent /
   * null on receipts recorded before BR-321.
   */
  shortfallQtyKg?: QuantityKg | null;
  /** BR-321: the reason given for that shortfall. */
  shortfallReason?: ShortfallReason | null;
  /** BR-321: the note given with it. */
  shortfallNote?: string | null;
  /** BR-335.13: on the single-receipt read only; null when there is nothing to choose. */
  priceDecision?: RefusedPriceDecisionDto | null;
}

/** docs/openapi.yaml `RefusedPriceDecision` (BR-335.13): the farmer refused the new price, or let it lapse. */
export interface RefusedPriceDecisionDto {
  agreedPricePerKg: Money;
  offeredPricePerKg: Money;
  lastOffer: 'REJECTED' | 'LAPSED';
  /** BR-11: false when every round is used. */
  canOfferAgain: boolean;
}

/** docs/openapi.yaml `GoodsReturnToFarmer`. */
export interface ReturnToFarmerCreate {
  reasonCode: DeliveryRejectionReason;
  /** Internal; the farmer never sees it. */
  note?: string;
}

/** docs/openapi.yaml `DeliveryTokenLookup` (BR-335): the accepted offer behind a farmer's token. */
export interface DeliveryTokenLookupDto {
  listingId: string;
  listingNumber: string;
  warehouseId: string;
  warehouseName: string;
  farmerName: string | null;
  cropId: string;
  cropName: string;
  grade: Grade;
  agreedQuantityKg: QuantityKg;
  agreedPricePerKg: Money;
  expiresAt: string;
}

export interface DeliveryTokenLookupInput {
  token: string;
  warehouseId?: string | undefined;
}

/** docs/openapi.yaml `GoodsReceiptCreate`: an existing order, or a listing with its delivery token (BR-335), never both. */
export interface GoodsReceiptCreate {
  purchaseOrderId?: string;
  listingId?: string;
  deliveryToken?: string;
  warehouseId: string;
  grossQtyKg: QuantityKg;
  vehicleNumber?: string;
  /**
   * BR-314: up to 5 ids of the admin's own GRN_PHOTO uploads (`SignedUploadTarget.id`).
   * The old `photos` field is not sent: the server refuses anything in it. No screen
   * attaches receipt photos yet (the wizard has no photo section on its receipt step).
   */
  photoUploadIds?: string[];
  photos?: string[];
  remarks?: string;
  /** BR-321: required by the server when the gross is below what the order still expects. */
  shortfallReason?: ShortfallReason;
  /** BR-321: trimmed, 1-500 characters; required when the reason is OTHER. */
  shortfallNote?: string;
}

/** The body of POST /admin/purchase-orders/{id}/close-short (BR-321). */
export interface PurchaseOrderCloseShort {
  reason: ShortfallReason;
  /** Trimmed, 1-500 characters; required when the reason is OTHER. */
  note?: string;
}

/** The five checklist rows the server requires on a quality check (spec gap: not in QualityCheckCreate). */
export type QualityCheckParameter = 'APPEARANCE' | 'SIZE_UNIFORMITY' | 'MOISTURE' | 'DAMAGE_PEST' | 'FRESHNESS';

export interface QualityCheckItem {
  parameter: QualityCheckParameter;
  passed: boolean;
  /**
   * BR-314: up to 5 ids of the admin's own QC_ITEM_PHOTO uploads for this point. No screen
   * attaches them yet (the checklist rows have no photo section).
   */
  photoUploadIds?: string[];
}

/** Why a weight was rejected at the quality check (docs/openapi.yaml), in the order a picker offers them. */
export const DELIVERY_REJECTION_REASONS = [
  'BELOW_GRADE',
  'PHYSICAL_DAMAGE',
  'SPOILAGE',
  'PEST_OR_DISEASE',
  'MOISTURE_OUT_OF_RANGE',
  'FOREIGN_MATTER',
  'WRONG_CROP',
  'OTHER',
] as const;
export type DeliveryRejectionReason = (typeof DELIVERY_REJECTION_REASONS)[number];

/** docs/openapi.yaml `QualityCheckCreate`, plus the server-required `items`. */
export interface QualityCheckCreate {
  assignedGrade: Grade;
  outcome: QualityOutcome;
  acceptedQtyKg: QuantityKg;
  rejectedQtyKg?: QuantityKg;
  moisturePct?: number;
  /** Whole number 0-10. */
  visualScore?: number;
  defectNotes?: string;
  /**
   * BR-314: up to 5 ids of the admin's own QC_PHOTO uploads (`SignedUploadTarget.id`).
   * The old `photos` field is not sent: the server refuses anything in it.
   */
  photoUploadIds?: string[];
  /** Signed per-kg adjustment when the assigned grade differs from the listed one. */
  priceAdjustment?: Money;
  /** Free text (max 40); the app sends a storage location's code. */
  storageLocation?: string;
  /** date (YYYY-MM-DD). */
  expiryOn?: string;
  /** BR-335: required on a token delivery as soon as a weight is rejected. */
  rejectionReasonCode?: DeliveryRejectionReason;
  /** BR-335.9: a new price for the accepted weight of a token delivery (inventory.quality.counter_offer). */
  counterOffer?: { pricePerKg: Money; message?: string };
  items: QualityCheckItem[];
}

/** docs/openapi.yaml `QualityCheck`. */
export interface QualityCheckDto {
  id: string;
  goodsReceiptId: string;
  assignedGrade: Grade;
  outcome: QualityOutcome;
  acceptedQtyKg?: QuantityKg;
  rejectedQtyKg?: QuantityKg;
  moisturePct?: number | null;
  visualScore?: number | null;
  defectNotes?: string | null;
  /** BR-314: short-lived signed read URLs of the check's photos (never storage keys). */
  photos?: string[];
  priceAdjustment?: Money;
  checkedBy?: string;
  checkedAt: string;
}

/** The 201 body of POST .../quality-check: the check, and the batch when stock was accepted. */
export interface QualityCheckResultDto {
  qualityCheck: QualityCheckDto;
  batch?: BatchDto | null;
  /** BR-335: the order this check created for the accepted weight of a token delivery. */
  purchaseOrder?: { id: string; poNumber: string } | null;
  /** BR-335.9: the new price sent to the farmer with this check. */
  counterOffer?: CounterOfferDto | null;
}

/** docs/openapi.yaml `CounterOfferCreate`. */
export interface CounterOfferCreate {
  pricePerKg: Money;
  quantityKg: QuantityKg;
  message?: string;
}

/** docs/openapi.yaml `CounterOffer`. */
export interface CounterOfferDto {
  id: string;
  listingId?: string | null;
  goodsReceiptId?: string | null;
  round: number;
  offeredBy: 'ADMIN' | 'FARMER';
  offeredByUserId?: string | null;
  pricePerKg: Money;
  quantityKg: QuantityKg;
  message?: string | null;
  status: CounterOfferStatus;
  /** Created plus the configured window (BR-10). */
  expiresAt: string;
  respondedAt?: string | null;
}

export interface ListPurchaseOrdersParams {
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
  status?: PurchaseOrderStatus | undefined;
  warehouseId?: string | undefined;
}

export interface ListGoodsReceiptsParams {
  cursor?: string | undefined;
  limit?: number | undefined;
  warehouseId?: string | undefined;
  status?: GoodsReceiptStatus | undefined;
  purchaseOrderId?: string | undefined;
  /** Search text; matches the receipt, order and listing numbers. */
  q?: string | undefined;
}

/**
 * Problem codes these endpoints document: 401/403/404/422/500 and the 409s
 * (CONFLICT on a QC already recorded or a pending offer, INVALID_STATE_TRANSITION
 * and COUNTER_LIMIT_REACHED on the counter-offer, BR-11). COUNTER_OFFER_EXPIRED
 * (BR-10) is the counter-offer window's code; the farmer's late answer gets it.
 */
export const ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_FAILED',
  'INTERNAL',
  'INVALID_STATE_TRANSITION',
  'COUNTER_LIMIT_REACHED',
  'COUNTER_OFFER_EXPIRED',
];

export function listPurchaseOrders(params: ListPurchaseOrdersParams = {}, signal?: AbortSignal): Promise<Page<PurchaseOrderDto>> {
  return adminGet<Page<PurchaseOrderDto>>(
    '/admin/purchase-orders',
    { cursor: params.cursor, limit: params.limit, status: params.status, warehouseId: params.warehouseId },
    signal,
  );
}

/** One order with its farmer and receipts; 404 when it is outside the caller's scope. */
export function getPurchaseOrder(id: string, signal?: AbortSignal): Promise<PurchaseOrderDetailDto> {
  return adminGet<PurchaseOrderDetailDto>(`/admin/purchase-orders/${encodeURIComponent(id)}`, undefined, signal);
}

export function listGoodsReceipts(params: ListGoodsReceiptsParams = {}, signal?: AbortSignal): Promise<Page<GoodsReceiptDto>> {
  return adminGet<Page<GoodsReceiptDto>>(
    '/admin/goods-receipts',
    {
      cursor: params.cursor,
      limit: params.limit,
      warehouseId: params.warehouseId,
      status: params.status,
      purchaseOrderId: params.purchaseOrderId,
      q: params.q,
    },
    signal,
  );
}

export function getGoodsReceipt(id: string, signal?: AbortSignal): Promise<GoodsReceiptDto> {
  return adminGet<GoodsReceiptDto>(`/admin/goods-receipts/${encodeURIComponent(id)}`, undefined, signal);
}

/** BR-335: the accepted offer behind a farmer's token. A POST, so the token never sits in a URL; it changes nothing. */
export function lookupDeliveryToken(input: DeliveryTokenLookupInput, signal?: AbortSignal): Promise<DeliveryTokenLookupDto> {
  const { token, warehouseId } = input;
  return adminPost<DeliveryTokenLookupDto>(
    '/admin/goods-receipts/token-lookup',
    { token, ...(warehouseId === undefined ? {} : { warehouseId }) },
    { signal },
  );
}

/** Record a delivery against an order or a delivery token; the receipt starts AWAITING_QC. */
export function createGoodsReceipt(body: GoodsReceiptCreate, idempotencyKey: string): Promise<GoodsReceiptDto> {
  return adminPost<GoodsReceiptDto>('/admin/goods-receipts', body, { idempotencyKey });
}

/** Record the quality check of a receipt awaiting QC (409 CONFLICT once it has one). */
export function recordQualityCheck(id: string, body: QualityCheckCreate, idempotencyKey: string): Promise<QualityCheckResultDto> {
  return adminPost<QualityCheckResultDto>(`/admin/goods-receipts/${encodeURIComponent(id)}/quality-check`, body, { idempotencyKey });
}

/** Offer the farmer a revised price for the delivered lot (a round of the listing's negotiation, BR-10/BR-11). */
export function createCounterOffer(id: string, body: CounterOfferCreate, idempotencyKey: string): Promise<CounterOfferDto> {
  return adminPost<CounterOfferDto>(`/admin/goods-receipts/${encodeURIComponent(id)}/counter-offer`, body, { idempotencyKey });
}

/** BR-335.13: the farmer refused the new price; buy the accepted weight at the originally agreed one. */
export function buyAtAgreedPrice(id: string, idempotencyKey: string): Promise<PurchaseOrderDto> {
  return adminPost<PurchaseOrderDto>(`/admin/goods-receipts/${encodeURIComponent(id)}/buy-at-agreed-price`, {}, { idempotencyKey });
}

/** BR-335.13: the farmer refused the new price; close the receipt and the listing and give the goods back. */
export function returnToFarmer(id: string, body: ReturnToFarmerCreate, idempotencyKey: string): Promise<GoodsReceiptDto> {
  return adminPost<GoodsReceiptDto>(`/admin/goods-receipts/${encodeURIComponent(id)}/return-to-farmer`, body, { idempotencyKey });
}

/**
 * BR-321: close a PARTIALLY_RECEIVED order short of its quantity; it becomes
 * RECEIVED. 409 INVALID_STATE_TRANSITION in any other status, 404 outside the
 * caller's scope, 422 on the reason / note. No Idempotency-Key: it moves no
 * money, and a replay finds the order RECEIVED (409).
 */
export function closeShortPurchaseOrder(id: string, body: PurchaseOrderCloseShort, signal?: AbortSignal): Promise<PurchaseOrderDetailDto> {
  return adminPost<PurchaseOrderDetailDto>(`/admin/purchase-orders/${encodeURIComponent(id)}/close-short`, body, { signal });
}
