import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { eventBus, type EventBus } from '../../events/bus.js';
import {
  beginIdempotent,
  idempotencyStore,
  requireIdempotencyKey,
  type IdempotencyStore,
} from '../../http/idempotency.js';
import { AppError } from '../../http/problem.js';
import { kgToGrams, gramsToKg } from '../sales/sales.math.js';
import {
  defaultCropImageAttachDeps,
  resolveImageUpload,
  signCropImage,
  type CropImageAttachDeps,
  type CropImageSigner,
} from '../crops/cropImage.js';
import { UploadPurpose } from '../uploads/uploads.schema.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseVisible } from '../../rbac/warehouseScope.js';
import { allocationsService, type AllocateBatchInput } from '../allocations/allocations.service.js';
import type { BatchView } from '../inventory/inventory.schema.js';
import type { ProduceGrade, ShortfallReason } from '../purchase-orders/purchase-orders.schema.js';
import {
  listingAcceptancesService,
  type ListingAcceptancesService,
  type TokenGate,
} from '../listings/listing-acceptances.service.js';
import { purchaseOrdersService, type PurchaseOrdersService } from '../purchase-orders/purchase-orders.service.js';
import type { PurchaseOrderResponse } from '../purchase-orders/purchase-orders.schema.js';
import { confineToAssignedWarehouses, visibleWarehouseIds, warehouseNotFound } from '../warehouse-ops/scope.js';
import { findPlaceableLocation } from '../warehouse-ops/storage-locations.repo.js';
import {
  goodsReceiptsRepo,
  type DeliveredLot,
  type GoodsReceiptsRepo,
  type QualityNegotiationTarget,
  type ReceiptIntake,
  type StoredQualityCheck,
  type StockingSource,
} from './goods-receipts.repo.js';
import {
  qcParameters,
  type QcOutcome,
  type CreateGoodsReceiptBody,
  type GoodsReceiptDetailResponse,
  type GoodsReceiptDocumentResponse,
  type GoodsReceiptDiscrepancyCreateBody,
  type GoodsReceiptDiscrepancyResponse,
  type GoodsReceiptResponse,
  type ListGoodsReceiptDiscrepanciesQuery,
  type ListGoodsReceiptDiscrepanciesResponse,
  type ListGoodsReceiptsQuery,
  type ListGoodsReceiptsResponse,
  type QualityCheckCreateBody,
  type QualityCheckResponse,
  type QualityCounterOfferBody,
  type QualityCounterOfferResponse,
  type RefusedPriceDecision,
  type ReturnToFarmerBody,
  type TokenLookupBody,
  type TokenLookupResponse,
} from './goods-receipts.schema.js';

/** BR-335.9: what the lot is settled at, once the two sides agree on a quality counter-offer. */
export interface SettleDeliveredLotInput {
  listingId: string;
  pricePerKg: string;
  /** The admin who committed the platform to this price: purchase_orders.issued_by. */
  issuedBy: string;
  /** The accepted offer; null when an admin settled at the originally agreed price. */
  counterOfferId: string | null;
}

export interface GoodsReceiptsService {
  /**
   * BR-335.4: the accepted offer behind a farmer's delivery token, confined to the caller's
   * warehouses. Every token that cannot be used here is the same 422 OTP_INVALID, and counts.
   */
  lookupDeliveryToken(actor: Actor, scope: ResolvedScope, input: TokenLookupBody): Promise<TokenLookupResponse>;

  /**
   * BR-335.9: raise the order for a checked token delivery whose price was renegotiated, link and
   * stock it, and close the listing. On the caller's transaction, like stockAcceptedQualityCounterOffer.
   * The listing must already be back to ACCEPTED.
   */
  settleDeliveredLot(
    tx: Executor,
    actor: Actor,
    scope: ResolvedScope,
    input: SettleDeliveredLotInput,
  ): Promise<PurchaseOrderResponse>;

  /** BR-118: `idempotencyKey` is the required Idempotency-Key header (422 when missing). */
  createGoodsReceipt(
    actor: Actor,
    scope: ResolvedScope,
    input: CreateGoodsReceiptBody,
    idempotencyKey?: string,
  ): Promise<GoodsReceiptResponse>;

  /** BR-118: `idempotencyKey` is the required Idempotency-Key header (422 when missing). */
  recordQualityCheck(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    input: QualityCheckCreateBody,
    idempotencyKey?: string,
    /** BR-335.9: whether the caller holds inventory.quality.counter_offer (needed for `counterOffer`). */
    mayCounterOffer?: boolean,
  ): Promise<QualityCheckResult>;

  /**
   * BR-106 hook: the farmer has just accepted counter-offer `offerId`, on transaction `tx`
   * (counter-offers.service respondAccept). When it is a quality counter-offer whose receipt is not
   * stocked yet, stock it now; otherwise do nothing. Takes the caller's executor rather than a
   * scope: it is a consequence of an acceptance already authorised and audited by the caller, and
   * must commit or roll back with it. Returns the batch it created, or null.
   */
  stockAcceptedQualityCounterOffer(tx: Executor, offerId: string): Promise<BatchView | null>;

  /** BR-118: `idempotencyKey` is the required Idempotency-Key header (422 when missing). */
  createQualityCounterOffer(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    input: QualityCounterOfferBody,
    idempotencyKey?: string,
  ): Promise<QualityCounterOfferResponse>;

  /**
   * BR-335.13: the farmer refused the new price (or let it lapse); buy the accepted kilograms at the
   * originally agreed price. `idempotencyKey` is the required Idempotency-Key header.
   */
  buyAtAgreedPrice(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    idempotencyKey?: string,
  ): Promise<PurchaseOrderResponse>;

  /** BR-335.13: the same moment, the other way out: nothing is bought and the goods go back. */
  returnToFarmer(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    input: ReturnToFarmerBody,
    idempotencyKey?: string,
  ): Promise<GoodsReceiptResponse>;

  /** BR-119: the receipt with its latest quality check (null before any check). */
  getById(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
  ): Promise<GoodsReceiptDetailResponse>;

  /** BR-124: the printable goods receipt note, derived at read time; another warehouse's is 404. */
  getDocument(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
  ): Promise<GoodsReceiptDocumentResponse>;

  list(
    actor: Actor,
    scope: ResolvedScope,
    query: ListGoodsReceiptsQuery,
  ): Promise<ListGoodsReceiptsResponse>;

  /** BR-121: an OPEN damage / mismatch report on a receipt in scope; Idempotency-Key required. */
  createDiscrepancy(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    input: GoodsReceiptDiscrepancyCreateBody,
    idempotencyKey?: string,
  ): Promise<GoodsReceiptDiscrepancyResponse>;

  /** BR-121: the receipt's reports, newest first; another warehouse's receipt is 404. */
  listDiscrepancies(
    actor: Actor,
    scope: ResolvedScope,
    goodsReceiptId: string,
    query: ListGoodsReceiptDiscrepanciesQuery,
  ): Promise<ListGoodsReceiptDiscrepanciesResponse>;
}

/** BR-335: only on a token delivery; both null when everything was rejected. */
interface TokenDeliveryResult {
  purchaseOrder?: PurchaseOrderResponse | null;
  counterOffer?: QualityCounterOfferResponse | null;
}

export type QualityCheckResult = { qualityCheck: QualityCheckResponse; batch: BatchView | null } & TokenDeliveryResult;

/** What is stored for an idempotent replay (BR-118): the check with storage KEYS, signed per response (BR-314). */
type StoredQualityCheckResult = { qualityCheck: StoredQualityCheck; batch: BatchView | null } & TokenDeliveryResult;

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

/**
 * The `operation` recorded on an idempotency_keys claim (BR-118). One per endpoint, so a key used on
 * one of them and sent to another is 409 IDEMPOTENCY_KEY_REUSED, never a replay of the wrong thing.
 */
const OPERATION = {
  createReceipt: 'inventory.goods_receipt.record',
  qualityCheck: 'inventory.quality_check.perform',
  qualityCounterOffer: 'inventory.quality.counter_offer',
  // BR-335.13: the choices after a refused price share that permission, so each has its own name.
  buyAtAgreedPrice: 'inventory.goods_receipt.buy_at_agreed_price',
  returnToFarmer: 'inventory.goods_receipt.return_to_farmer',
  // Not a permission code: the report shares inventory.quality_check.perform with the quality check,
  // and a key sent to one must never replay the other.
  discrepancy: 'inventory.goods_receipt.discrepancy',
} as const;

/** One 404 for an unknown receipt and another warehouse's (BR-30b): the body never tells them apart. */
function goodsReceiptNotFound(goodsReceiptId: string): AppError {
  return new AppError('NOT_FOUND', {
    detail: `Goods receipt "${goodsReceiptId}" was not found or is outside your warehouse scope (BR-30b).`,
  });
}

/** BR-12 channel allocation of a new batch, on the caller's transaction. Injected for unit tests. */
export type BatchAllocator = (input: AllocateBatchInput, tx: Executor) => Promise<unknown>;

const allocateNewBatch: BatchAllocator = (input, tx) => allocationsService.allocateBatch(input, tx);

/**
 * BR-106: a quality check stocks its goods when it accepted some (ACCEPTED or PARTIALLY_ACCEPTED,
 * accepted quantity above zero) at a sellable grade. A REJECT grade is never sellable
 * (docs/openapi.yaml recordQualityCheck), so it is never stocked.
 */
function qualityCheckStocks(outcome: QcOutcome, grade: ProduceGrade, acceptedGrams: number): boolean {
  return (outcome === 'ACCEPTED' || outcome === 'PARTIALLY_ACCEPTED') && grade !== 'REJECT' && acceptedGrams > 0;
}

/** uq_inventory_batches_goods_receipt_id (migration 0070) decided a race the row lock did not see. */
function isReceiptAlreadyStocked(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const pg = error as { code?: string; constraint?: string };
  return pg.code === '23505' && pg.constraint === 'uq_inventory_batches_goods_receipt_id';
}

function listingChanged(): AppError {
  return new AppError('CONFLICT', {
    detail: 'The listing was modified by another request. Please refresh and try again.',
  });
}

function receiptAlreadyStocked(goodsReceiptId: string, cause?: unknown): AppError {
  return new AppError('CONFLICT', {
    detail: `Goods receipt "${goodsReceiptId}" has already been stocked as an inventory batch.`,
    ...(cause === undefined ? {} : { cause }),
  });
}

interface StockReceiptInput {
  source: StockingSource;
  /** The inspector's assigned grade (owner decision 3). */
  grade: ProduceGrade;
  qtyKg: string;
  /** Pass-through of the QC's optional values; NULL when not given (owner decision 4). */
  expiryOn: string | null;
  storageLocation: string | null;
  /** BR-125: the linked location (already validated against the receipt's warehouse), or null. */
  storageLocationId: string | null;
  audit:
    | { trigger: 'quality_check'; actorId: string; actorRole: string; qualityCheckId: string }
    | { trigger: 'agreed_price'; actorId: string; actorRole: string }
    | { trigger: 'quality_counter_offer.accepted'; counterOfferId: string | null };
}

/*
 * Warehouse confinement (BR-30). docs/rbac.json grants inventory.goods_receipt.record,
 * inventory.quality_check.perform and inventory.quality.counter_offer to SUB_WH_ADMIN at `all`,
 * and `scopedWhere` adds no warehouse clause at `all`, so on its own it let a Sub admin list,
 * read and act on every warehouse's receipts. docs/rbac.json `scopeFilters` says every query of a
 * Sub admin is filtered by its assigned warehouse, so every method below first narrows a scope
 * that carries assigned warehouses to them (`confineToAssignedWarehouses`, the same narrowing
 * reports and warehouse-ops use). A scope with no assigned warehouse (Main, Super, Tohfa admin)
 * is left as it is and reaches all four warehouses.
 *
 * Another warehouse's receipt, purchase order or warehouse id is the SAME 404 as one that does
 * not exist, and it is raised before anything is written: a 403 or a different body would
 * confirm that the row exists.
 */

/**
 * BR-314: how a quality check's photos are attached and served. The SAME two halves as a crop
 * image and a learning article photo (crops/cropImage.ts): `attach` checks each upload is the
 * caller's own QC_PHOTO, an image whose bytes are in storage, and strips any EXIF/GPS still in it;
 * `sign` turns a stored key into a short-lived read URL. Injected so unit tests use fakes.
 */
export interface QcPhotoDeps {
  attach: CropImageAttachDeps;
  sign: CropImageSigner;
}

export const defaultQcPhotoDeps: QcPhotoDeps = { attach: defaultCropImageAttachDeps, sign: signCropImage };

/** The after-commit notifications of a new receipt (BR-321). Injected so unit tests record them. */
export type ReceiptEventPublisher = Pick<EventBus, 'publish'>;

/**
 * BR-321: the shortfall of a receipt, in integer grams, from what the purchase order still expected
 * (ordered minus the gross of its earlier receipts) and what arrived. Never negative: an over
 * delivery is not short, and an order already received in full expects nothing more.
 */
export function receiptShortfallGrams(orderedKg: string, priorGrossKg: string, grossKg: string): number {
  const outstanding = Math.max(0, kgToGrams(orderedKg) - kgToGrams(priorGrossKg));
  return Math.max(0, outstanding - kgToGrams(grossKg));
}

/**
 * BR-335.7: the extra checks of a token delivery, before anything is written. The purchase order is
 * raised from these figures, so they must account for every kilogram that arrived.
 */
function assertTokenDeliveryCheck(input: QualityCheckCreateBody, acceptedGrams: number, rejectedGrams: number, grossGrams: number): void {
  const refuse = (field: string, detail: string) =>
    new AppError('VALIDATION_FAILED', { status: 422, detail, errors: { [`body.${field}`]: [detail] } });
  if (acceptedGrams + rejectedGrams !== grossGrams) {
    throw refuse('rejectedQtyKg', `Accepted and rejected quantities must add up to the ${gramsToKg(grossGrams)} kg received (BR-335).`);
  }
  if (rejectedGrams > 0 && input.rejectionReasonCode === undefined) {
    throw refuse('rejectionReasonCode', 'A rejected quantity needs a reason (BR-335).');
  }
  const outcome = acceptedGrams === 0 ? 'REJECTED' : rejectedGrams === 0 ? 'ACCEPTED' : 'PARTIALLY_ACCEPTED';
  if (input.outcome !== outcome) {
    throw refuse('outcome', `These quantities are ${outcome}, not ${input.outcome} (BR-335).`);
  }
  if (acceptedGrams > 0 && input.assignedGrade === 'REJECT') {
    throw refuse('assignedGrade', 'Accepted goods cannot have the grade REJECT (BR-335).');
  }
  if (acceptedGrams === 0 && input.counterOffer !== undefined) {
    throw refuse('counterOffer', 'Nothing was accepted, so there is nothing to offer a price for (BR-335).');
  }
}

/** BR-321: the statuses a receipt moves on; RECEIVED and CANCELLED are left as they are. */
const RECEIVING_PO_STATUSES: ReadonlySet<string> = new Set(['ISSUED', 'PARTIALLY_RECEIVED']);

/** What a delivery is received against: an existing purchase order, or an accepted listing (BR-335). */
interface ReceiptSource {
  orderId: string | null;
  listing: { id: string; number: string } | null;
  /** The number shown for it: the order's, or the listing's while there is no order. */
  number: string;
  farmerId: string;
  cropName: string;
  grade: ProduceGrade;
  /** `status` is null when there is no order to move on. */
  intake: Pick<ReceiptIntake, 'quantityKg' | 'priorGrossQtyKg'> & { status: ReceiptIntake['status'] | null };
}

export function createGoodsReceiptsService(
  repo: GoodsReceiptsRepo = goodsReceiptsRepo,
  runTx: TransactionRunner = withTransaction,
  db: Executor = pool,
  allocate: BatchAllocator = allocateNewBatch,
  idempotency: IdempotencyStore = idempotencyStore,
  qcPhotos: QcPhotoDeps = defaultQcPhotoDeps,
  events: ReceiptEventPublisher = eventBus,
  acceptances: ListingAcceptancesService = listingAcceptancesService,
  purchaseOrders: PurchaseOrdersService = purchaseOrdersService,
): GoodsReceiptsService {
  /**
   * BR-314: the storage keys of `uploadIds`, in the order given, or 422 on `body.photoUploadIds`
   * before anything is written. Each id must be the caller's own upload signed for QC_PHOTO (the
   * shared resolveImageUpload checks, so a QC photo cannot be weaker than a crop image).
   */
  async function resolveQcPhotoKeys(tx: Executor, userId: string, uploadIds: readonly string[]): Promise<string[]> {
    return resolvePhotoKeys(tx, userId, uploadIds, { purpose: UploadPurpose.QC_PHOTO, field: 'photoUploadIds' }, new Set());
  }

  /**
   * BR-314: the shared attach for every photo field of a receipt and its quality check: the SAME
   * resolveImageUpload for all of them, only the purpose the upload must have been signed for and
   * the request field a refusal is reported on differ. `seen` is the set of upload ids already
   * used by the request, so an id repeated within a list OR across the points of one check is 422
   * on the field where it repeats (an upload is one photo in one place).
   */
  async function resolvePhotoKeys(
    tx: Executor,
    userId: string,
    uploadIds: readonly string[],
    target: { purpose: UploadPurpose; field: string },
    seen: Set<string>,
  ): Promise<string[]> {
    const keys: string[] = [];
    for (const uploadId of uploadIds) {
      if (seen.has(uploadId)) {
        const detail = 'The same photo is listed twice.';
        throw new AppError('VALIDATION_FAILED', { detail, errors: { [`body.${target.field}`]: [detail] } });
      }
      seen.add(uploadId);
      keys.push(await resolveImageUpload(tx, qcPhotos.attach, userId, uploadId, target));
    }
    return keys;
  }

  /**
   * BR-314: the storage keys of every point's `photoUploadIds` (QC_ITEM_PHOTO), by point order, or
   * 422 on `body.items.N.photoUploadIds` before anything is written.
   */
  async function resolveItemPhotoKeys(
    tx: Executor,
    userId: string,
    items: ReadonlyArray<{ photoUploadIds?: string[] | undefined }>,
  ): Promise<string[][]> {
    const seen = new Set<string>();
    const all: string[][] = [];
    for (const [index, item] of items.entries()) {
      all.push(
        await resolvePhotoKeys(
          tx,
          userId,
          item.photoUploadIds ?? [],
          { purpose: UploadPurpose.QC_ITEM_PHOTO, field: `items.${index}.photoUploadIds` },
          seen,
        ),
      );
    }
    return all;
  }

  /** BR-314: stored keys -> signed read URLs, minted at response time so a replay never hands out an expired URL. */
  async function signKeys(keys: readonly string[]): Promise<string[]> {
    const urls = await Promise.all(keys.map((key) => qcPhotos.sign(key)));
    return urls.filter((url): url is string => url !== null);
  }

  /**
   * BR-314: the repo and the idempotency store hold storage keys; every response carries signed
   * read URLs instead.
   */
  async function withSignedPhotos<T extends { photos: string[] }>(row: T): Promise<T> {
    return { ...row, photos: await signKeys(row.photos) };
  }

  /** BR-314: a stored check as its response: the check's photos and each point's photos signed, no key left. */
  async function toQualityCheckResponse(qc: StoredQualityCheck): Promise<QualityCheckResponse> {
    const { items, ...rest } = qc;
    const signed = await withSignedPhotos(rest);
    if (items === undefined) return signed;
    return {
      ...signed,
      items: await Promise.all(
        items.map(async ({ photoKeys, ...item }) => ({ ...item, photos: await signKeys(photoKeys) })),
      ),
    };
  }

  /**
   * BR-106: stock an accepted receipt as one batch, on the caller's transaction `tx`: the batch
   * (qty_available 0), one RECEIPT ledger row that fills it through the trigger (never a direct
   * write, CLAUDE.md 2.3), the BR-12 channel allocation, and one audit row. Any failure rolls back
   * the decision that accepted the goods with it.
   *
   * Cost = the purchase order's agreed price as-is: the QC's priceAdjustment is NOT applied, and a
   * quality counter-offer's price is NOT used (owner decision 1).
   */
  async function stockReceipt(tx: Executor, input: StockReceiptInput): Promise<BatchView> {
    const { source } = input;
    const batchCode = await repo.nextBatchCode(tx);
    let batchId: string;
    try {
      batchId = await repo.insertInventoryBatch(tx, {
        batchCode,
        warehouseId: source.warehouseId,
        cropId: source.cropId,
        grade: input.grade,
        goodsReceiptId: source.goodsReceiptId,
        sourceFarmerId: source.farmerId,
        qtyReceivedKg: input.qtyKg,
        costPerKg: source.purchasePricePerKg,
        storageLocation: input.storageLocation,
        storageLocationId: input.storageLocationId,
        expiryOn: input.expiryOn,
      });
    } catch (error) {
      if (isReceiptAlreadyStocked(error)) throw receiptAlreadyStocked(source.goodsReceiptId, error);
      throw error;
    }

    const { audit } = input;
    // The admin who accepted the goods, or null when the system stocks them after a farmer's
    // acceptance (that acceptance is audited by counter-offers.service as the farmer's own action;
    // the stocking that follows is not a farmer exercising an inventory permission).
    const admin = 'actorId' in audit ? audit : null;
    const adminId = admin?.actorId ?? null;
    await repo.insertReceiptMovement(tx, {
      batchId,
      warehouseId: source.warehouseId,
      qtyKg: input.qtyKg,
      goodsReceiptId: source.goodsReceiptId,
      createdBy: adminId,
    });

    await allocate(
      { batchId, warehouseId: source.warehouseId, cropId: source.cropId, grade: input.grade, qtyReceivedKg: input.qtyKg },
      tx,
    );

    const batch = await repo.findBatchView(tx, batchId);

    // Masked image: ids, codes, grade and quantities; no price and no farmer id.
    await repo.recordAudit(tx, {
      actorId: adminId,
      actorType: admin === null ? 'SYSTEM' : 'USER',
      ...(admin === null ? {} : { actorRole: admin.actorRole }),
      actionCode: 'inventory.batch.assign',
      entityType: 'batch',
      entityId: batchId,
      warehouseId: source.warehouseId,
      after: {
        batchCode,
        goodsReceiptId: source.goodsReceiptId,
        grade: input.grade,
        qtyReceivedKg: batch.qtyReceivedKg,
        expiryOn: batch.expiryOn,
        storageLocation: batch.storageLocation,
        storageLocationId: batch.storageLocationId ?? null,
        trigger: audit.trigger,
        ...(audit.trigger === 'quality_check'
          ? { qualityCheckId: audit.qualityCheckId }
          : audit.trigger === 'quality_counter_offer.accepted'
            ? { counterOfferId: audit.counterOfferId }
            : {}),
      },
    });

    return batch;
  }

  /**
   * BR-335.7: the accepted part of a token delivery becomes a purchase order (already RECEIVED: the
   * goods are here), linked to its receipt, stocked as one batch, and its listing is FULFILLED.
   */
  async function orderAndStock(
    tx: Executor,
    actor: Actor,
    scope: ResolvedScope,
    lot: DeliveredLot,
    terms: { pricePerKg: string; issuedBy: string },
    check: NonNullable<DeliveredLot['qualityCheck']>,
    audit: StockReceiptInput['audit'],
  ): Promise<{ purchaseOrder: PurchaseOrderResponse; batch: BatchView }> {
    const order = await purchaseOrders.createForListing(
      tx,
      actor,
      scope,
      {
        id: lot.listingId,
        farmerId: lot.farmerId,
        cropId: lot.cropId,
        grade: lot.grade,
        quantityKg: lot.acceptedQtyKg,
        askingPricePerKg: terms.pricePerKg,
      },
      { warehouseId: lot.warehouseId, expectedDeliveryDate: lot.expectedDeliveryDate, issuedBy: terms.issuedBy },
    );
    await repo.setPurchaseOrderStatus(tx, order.id, 'RECEIVED');
    await repo.linkPurchaseOrder(tx, lot.goodsReceiptId, order.id, check.outcome);

    const source = await repo.findStockingSource(tx, lot.goodsReceiptId);
    if (source === null || source.existingBatchId !== null) throw receiptAlreadyStocked(lot.goodsReceiptId);
    const batch = await stockReceipt(tx, {
      source,
      grade: check.assignedGrade,
      qtyKg: lot.acceptedQtyKg,
      expiryOn: check.expiryOn,
      storageLocation: check.storageLocation,
      storageLocationId: check.storageLocationId,
      audit,
    });
    if (!(await repo.closeListing(tx, lot, { status: 'FULFILLED' }))) throw listingChanged();
    return { purchaseOrder: { ...order, status: 'RECEIVED' }, batch };
  }

  /**
   * One more ADMIN round on the lot's listing (BR-10, BR-11): the offer row, the listing and the
   * receipt to COUNTER_OFFERED, and the audit row. The caller has checked that the lot may be offered.
   */
  async function sendQualityOffer(
    tx: Executor,
    actor: Actor,
    scope: ResolvedScope,
    receipt: { id: string; warehouseId: string; status: string },
    target: QualityNegotiationTarget,
    maxRound: number,
    input: QualityCounterOfferBody,
  ): Promise<QualityCounterOfferResponse> {
    // BR-10 / BR-11: the window and the round budget come from system_config, read by the
    // same helpers as the listing counter-offers, with the same refusal when they are unset.
    const config = await repo.getCounterOfferConfig(tx);
    if (!Number.isFinite(config.windowHours) || config.windowHours <= 0) {
      throw new AppError('INTERNAL', {
        detail: 'system_config.counter_offer_window_hours is missing or invalid.',
      });
    }
    if (!Number.isFinite(config.roundLimit) || config.roundLimit < 1) {
      throw new AppError('INTERNAL', {
        detail: 'system_config.max_counter_rounds is missing or invalid.',
      });
    }
    // Round 1 is the admin's opening counter, so the ceiling is max_counter_rounds + 1.
    const roundCeiling = config.roundLimit + 1;
    const round = maxRound + 1;
    if (round > roundCeiling) {
      throw new AppError('COUNTER_LIMIT_REACHED', {
        detail: "This lot's listing has no counter-offer rounds left.",
        meta: { maxRound, roundCeiling },
      });
    }

    // Server clock only (BR-10): no client-supplied timestamp exists on this path.
    const expiresAt = new Date(Date.now() + config.windowHours * 60 * 60 * 1000);
    let offer: QualityCounterOfferResponse;
    try {
      offer = await repo.insertQualityCounterOffer(tx, {
        listingId: target.listingId,
        goodsReceiptId: receipt.id,
        round,
        pricePerKg: input.pricePerKg,
        quantityKg: input.quantityKg,
        message: input.message,
        offeredByUserId: actor.userId,
        expiresAt,
      });
    } catch (error) {
      // UNIQUE(listing_id, round) decided a race the row lock did not see (BR-11b).
      if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505') {
        throw new AppError('CONFLICT', {
          detail: 'This round was submitted concurrently; exactly one counter-offer was recorded.',
          cause: error,
        });
      }
      throw error;
    }

    const listingVersion = await repo.markListingCounterOffered(tx, target.listingId, target.listingVersion);
    if (listingVersion === null) {
      throw new AppError('CONFLICT', {
        detail: 'The listing was modified by another request. Please refresh and try again.',
      });
    }
    await repo.markGoodsReceiptCounterOffered(tx, receipt.id);

    // Masked image: ids, statuses, the round and the expiry; never the message or the price.
    await repo.recordAudit(tx, {
      actorId: actor.userId,
      actorRole: scope.roleCode,
      actionCode: 'inventory.quality.counter_offer',
      entityType: 'counter_offer',
      entityId: offer.id,
      warehouseId: receipt.warehouseId,
      before: {
        goodsReceiptStatus: receipt.status,
        listingStatus: target.listingStatus,
        listingVersion: target.listingVersion,
      },
      after: {
        goodsReceiptId: receipt.id,
        listingId: target.listingId,
        round,
        status: offer.status,
        goodsReceiptStatus: 'COUNTER_OFFERED',
        listingStatus: 'COUNTER_OFFERED',
        listingVersion,
        expiresAt: offer.expiresAt,
      },
      changedFields: ['status'],
    });
    return offer;
  }

  /**
   * BR-335.13: a checked token delivery whose new price the farmer refused or let lapse, locked for
   * the one choice the admin may make. The LISTING is locked first, as the counter-offer and the
   * farmer's answer do, so parallel choices queue up; the later ones find the lot decided.
   */
  async function lockRefusedLot(
    tx: Executor,
    scope: ResolvedScope,
    goodsReceiptId: string,
  ): Promise<DeliveredLot & { qualityCheck: NonNullable<DeliveredLot['qualityCheck']> }> {
    const grn = await repo.findGoodsReceiptById(tx, goodsReceiptId, confineToAssignedWarehouses(scope));
    if (grn === null) throw goodsReceiptNotFound(goodsReceiptId);
    const target = await repo.findQualityNegotiationTarget(tx, goodsReceiptId);
    const lot = target === null ? null : await repo.lockDeliveredLot(tx, { goodsReceiptId });
    if (
      lot === null ||
      lot.qualityCheck === null ||
      lot.status !== 'COUNTER_OFFERED' ||
      lot.purchaseOrderId !== null ||
      lot.listingStatus !== 'ACCEPTED'
    ) {
      throw new AppError('INVALID_STATE_TRANSITION', {
        detail: 'This delivery is not waiting for a decision after a refused price (BR-335).',
        meta: { goodsReceiptStatus: lot?.status ?? grn.status, listingStatus: lot?.listingStatus ?? null },
      });
    }
    return { ...lot, qualityCheck: lot.qualityCheck };
  }

  /** BR-335.12: the farmer's quality result: quantities and the reason CODE, never the admin's note. */
  async function notifyChecked(
    { lot, offer }: { lot: DeliveredLot; offer: QualityCounterOfferResponse | null },
    reasonCode: string | undefined,
  ): Promise<void> {
    const about = { userId: lot.ownerUserId, listingId: lot.listingId };
    try {
      if (kgToGrams(lot.rejectedQtyKg) > 0) {
        await events.publish('listing.quality_rejected', {
          ...about,
          produceName: lot.cropName,
          passedKg: lot.acceptedQtyKg,
          rejectedKg: lot.rejectedQtyKg,
          reasonCode: reasonCode ?? 'OTHER',
        });
      } else {
        await events.publish('listing.quality_passed', { ...about, produceName: lot.cropName, passedKg: lot.acceptedQtyKg });
      }
      if (offer !== null) {
        await events.publish('counter_offer.received', {
          ...about,
          // BR-350 / BR-352: the offer is the occurrence; the text shows the listing number.
          listingNumber: lot.listingNumber,
          counterOfferId: offer.id,
          offerPrice: offer.pricePerKg,
          originalPrice: lot.agreedPricePerKg,
        });
      }
    } catch {
      // The check is recorded; a failing subscriber must not fail it.
    }
  }

  /** An existing purchase order, locked, as the thing a delivery is received against (BR-321, BR-335.6). */
  async function orderReceiptSource(
    tx: Executor,
    purchaseOrderId: string,
    warehouseId: string,
    confined: ResolvedScope,
  ): Promise<ReceiptSource> {
    // One destined for another warehouse is not found (BR-30),
    // so the mismatch check below can never name a warehouse the caller cannot reach.
    const po = await repo.findPurchaseOrderForReceipt(tx, purchaseOrderId, confined);
    if (po === null) {
      throw new AppError('NOT_FOUND', {
        detail: `Purchase order "${purchaseOrderId}" was not found.`,
      });
    }

    if (po.warehouseId !== warehouseId) {
      throw new AppError('VALIDATION_FAILED', {
        detail: `Purchase order destination warehouse (${po.warehouseId}) does not match intake warehouse (${warehouseId}).`,
      });
    }

    // BR-321: the order is locked and its earlier receipts summed, so the outstanding quantity
    // cannot move under this receipt. An order an admin closed short takes no new delivery (the
    // balance was declared not coming). Any other status keeps today's behaviour: an extra
    // delivery on a RECEIVED order is recorded (an over-delivery), and CANCELLED is not
    // re-decided here (UNCONFIRMED, BR-321 Not covered).
    const intake = await repo.findReceiptIntake(tx, po.id);
    if (intake === null) {
      throw new AppError('NOT_FOUND', { detail: `Purchase order "${purchaseOrderId}" was not found.` });
    }
    if (intake.shortClosed) {
      throw new AppError('INVALID_STATE_TRANSITION', {
        detail: `Purchase order "${po.poNumber}" was closed short and takes no new goods receipt (BR-321).`,
        meta: { purchaseOrderStatus: intake.status },
      });
    }
    if (intake.fromTokenDelivery === true) {
      throw new AppError('INVALID_STATE_TRANSITION', {
        detail: `Purchase order "${po.poNumber}" was raised for a delivery already received; it takes no other (BR-335).`,
        meta: { purchaseOrderStatus: intake.status },
      });
    }
    return {
      orderId: po.id,
      listing: null,
      number: po.poNumber,
      farmerId: po.farmerId,
      cropName: po.cropName,
      grade: po.grade,
      intake,
    };
  }

  return {
    async lookupDeliveryToken(actor: Actor, scope: ResolvedScope, input: TokenLookupBody): Promise<TokenLookupResponse> {
      const confined = confineToAssignedWarehouses(scope);
      if (input.warehouseId !== undefined && !warehouseVisible(confined, input.warehouseId)) {
        throw warehouseNotFound(input.warehouseId);
      }
      const warehouseIds = input.warehouseId === undefined ? visibleWarehouseIds(confined) : [input.warehouseId];
      const outcome = await runTx(async (tx) => {
        const gate = await acceptances.openGate(tx, actor.userId);
        acceptances.assertNotLocked(gate);
        const found = await acceptances.findOpen(tx, input.token, warehouseIds);
        // The count is committed with this transaction; the refusal is thrown after it.
        if (found.length === 0) return { refused: await acceptances.refuse(tx, gate) };
        return { found };
      });
      if (outcome.refused !== undefined) throw outcome.refused;
      const [open, second] = outcome.found;
      if (open === undefined || second !== undefined) {
        // Tokens are unique per warehouse only, so a caller who sees several may have to say which.
        const detail = 'This token is open in more than one warehouse; choose the warehouse.';
        throw new AppError('VALIDATION_FAILED', { status: 422, detail, errors: { 'body.warehouseId': [detail] } });
      }
      return {
        listingId: open.listingId,
        listingNumber: open.listingNumber,
        warehouseId: open.warehouseId,
        warehouseName: open.warehouseName,
        farmerName: open.farmerName,
        cropId: open.cropId,
        cropName: open.cropName,
        grade: open.grade,
        agreedQuantityKg: open.quantityKg,
        agreedPricePerKg: open.pricePerKg,
        expiresAt: open.expiresAt.toISOString(),
      };
    },

    async settleDeliveredLot(
      tx: Executor,
      actor: Actor,
      scope: ResolvedScope,
      input: SettleDeliveredLotInput,
    ): Promise<PurchaseOrderResponse> {
      const lot = await repo.lockDeliveredLot(tx, { listingId: input.listingId });
      if (lot === null || lot.qualityCheck === null || lot.status !== 'COUNTER_OFFERED' || lot.purchaseOrderId !== null) {
        throw new AppError('INVALID_STATE_TRANSITION', {
          detail: 'This delivery is not waiting for a price agreement.',
        });
      }
      const { purchaseOrder } = await orderAndStock(tx, actor, scope, lot, input, lot.qualityCheck, {
        trigger: 'quality_counter_offer.accepted',
        counterOfferId: input.counterOfferId,
      });
      return purchaseOrder;
    },

    async createGoodsReceipt(
      actor: Actor,
      scope: ResolvedScope,
      input: CreateGoodsReceiptBody,
      idempotencyKey?: string,
    ): Promise<GoodsReceiptResponse> {
      // BR-118: docs/openapi.yaml marks the Idempotency-Key required here; without one a retry
      // cannot be told from a second delivery.
      const key = requireIdempotencyKey(idempotencyKey);

      // One transaction for the claim, the receipt and its audit row (BR-35): a refused or failed
      // request leaves no claim and no row, and a replay returns before anything is written.
      let farmerIdToNotify: string | null = null;
      let shortfallToNotify: { shortfallKg: string; reasonCode: ShortfallReason } | null = null;
      const { deliveryToken, listingId, purchaseOrderId, ...delivery } = input;
      const outcome = await runTx(async (tx): Promise<{ response: GoodsReceiptResponse } | { refused: AppError }> => {
        // BR-335.4: a wrong token must be COUNTED although the request is refused, so everything it
        // did is undone to this savepoint and the count is committed. The attempt row is locked
        // before the savepoint: the lock has to outlive the undo.
        let gate: TokenGate | null = null;
        if (deliveryToken !== undefined) {
          gate = await acceptances.openGate(tx, actor.userId);
          await tx.query('SAVEPOINT delivery_token');
        }
        const idem = await beginIdempotent<GoodsReceiptResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.createReceipt,
          // The stored request hash is a plain SHA-256: six digits in it could be found by trying
          // them all, so the token is bound by its keyed digest.
          request: {
            body: deliveryToken === undefined ? input : { ...input, deliveryToken: acceptances.digest(deliveryToken) },
          },
        });
        if (idem.replay) return { response: idem.response };

        // 1. Warehouse scope check (BR-30): another warehouse is the same 404 as an unknown one.
        const confined = confineToAssignedWarehouses(scope);
        if (!warehouseVisible(confined, input.warehouseId)) {
          throw warehouseNotFound(input.warehouseId);
        }

        // 2. What this delivery is received against.
        let source: ReceiptSource;
        if (gate !== null && deliveryToken !== undefined && listingId !== undefined) {
          // BR-335.5: the accepted listing, opened by the farmer's token and locked until commit.
          acceptances.assertNotLocked(gate);
          const open = await acceptances.claim(tx, deliveryToken, listingId, input.warehouseId);
          if (open === null) {
            await tx.query('ROLLBACK TO SAVEPOINT delivery_token');
            return { refused: await acceptances.refuse(tx, gate) };
          }
          source = {
            orderId: null,
            listing: { id: open.listingId, number: open.listingNumber },
            number: open.listingNumber,
            farmerId: open.farmerId,
            cropName: open.cropName,
            grade: open.grade,
            // One token is one delivery: nothing came before it.
            intake: { status: null, quantityKg: open.quantityKg, priorGrossQtyKg: '0.000' },
          };
        } else if (purchaseOrderId !== undefined) {
          source = await orderReceiptSource(tx, purchaseOrderId, input.warehouseId, confined);
        } else {
          throw new AppError('VALIDATION_FAILED', { detail: 'Send purchaseOrderId, or listingId with deliveryToken.' });
        }
        const { intake } = source;

        const grossQty = Number(input.grossQtyKg);
        if (isNaN(grossQty) || grossQty <= 0) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'Gross quantity must be a positive number.',
          });
        }

        // BR-321: the shortfall is the SERVER's, from the stored order and receipts, never the
        // client's figure. A short receipt needs a reason (and a note for OTHER); a receipt that is
        // not short ignores a reason it was sent, because the app compares with the ordered
        // quantity and may ask for one on a later receipt that the server finds is not short.
        const shortfallGrams = receiptShortfallGrams(intake.quantityKg, intake.priorGrossQtyKg, input.grossQtyKg);
        const shortfall =
          shortfallGrams > 0
            ? {
                qtyKg: gramsToKg(shortfallGrams),
                reason: input.shortfallReason ?? null,
                note: input.shortfallNote ?? null,
              }
            : null;
        if (shortfall !== null && shortfall.reason === null) {
          const detail = `This delivery is ${shortfall.qtyKg} kg short of the ${gramsToKg(
            Math.max(0, kgToGrams(intake.quantityKg) - kgToGrams(intake.priorGrossQtyKg)),
          )} kg still expected; a shortfall reason is required (BR-321).`;
          throw new AppError('VALIDATION_FAILED', {
            detail,
            errors: { 'body.shortfallReason': ['A shortfall reason is required when the delivery is short.'] },
            meta: { shortfallQtyKg: shortfall.qtyKg },
          });
        }
        if (shortfall !== null && shortfall.reason === 'OTHER' && shortfall.note === null) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'A shortfall reason of OTHER needs a note (BR-321).',
            errors: { 'body.shortfallNote': ['A note is required when the shortfall reason is OTHER.'] },
          });
        }

        // BR-314: the receipt's photos are checked after the warehouse and order checks (so another
        // warehouse is a 404 before any upload is read) and before anything is written. Only their
        // storage keys are stored.
        const photoKeys = await resolvePhotoKeys(
          tx,
          actor.userId,
          input.photoUploadIds ?? [],
          { purpose: UploadPurpose.GRN_PHOTO, field: 'photoUploadIds' },
          new Set(),
        );

        // 3. Insert goods receipt note
        const {
          shortfallReason: _sentReason,
          shortfallNote: _sentNote,
          photoUploadIds: _photoUploadIds,
          ...receiptInput
        } = delivery;
        const grnRow = await repo.insertGoodsReceipt(tx, {
          ...receiptInput,
          purchaseOrderId: source.orderId,
          listingId: source.listing?.id ?? null,
          photos: photoKeys,
          farmerId: source.farmerId,
          receivedBy: actor.userId,
          shortfallQtyKg: shortfall?.qtyKg ?? null,
          shortfallReason: shortfall?.reason ?? null,
          shortfallNote: shortfall?.note ?? null,
        });

        // BR-321: the order moves on with its deliveries: RECEIVED once the gross received in total
        // covers the ordered quantity, PARTIALLY_RECEIVED while a balance is still outstanding.
        const receivedGrams = kgToGrams(intake.priorGrossQtyKg) + kgToGrams(input.grossQtyKg);
        const nextPoStatus = intake.status === null || !RECEIVING_PO_STATUSES.has(intake.status)
          ? intake.status
          : receivedGrams >= kgToGrams(intake.quantityKg)
            ? 'RECEIVED'
            : 'PARTIALLY_RECEIVED';
        if (
          source.orderId !== null &&
          nextPoStatus !== intake.status &&
          (nextPoStatus === 'RECEIVED' || nextPoStatus === 'PARTIALLY_RECEIVED')
        ) {
          await repo.setPurchaseOrderStatus(tx, source.orderId, nextPoStatus);
        }
        // BR-335.5: single use, in the receipt's own transaction, under the lock taken by claim().
        if (gate !== null && source.listing !== null) await acceptances.markUsed(tx, source.listing.id, gate);

        // 4. Audit log (BR-35b), through the shared helper on this transaction.
        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'inventory.goods_receipt.record',
          entityType: 'goods_receipt',
          entityId: grnRow.id,
          warehouseId: input.warehouseId,
          after: {
            ...grnRow,
            ...(source.orderId === null ? {} : { purchaseOrderStatus: { before: intake.status, after: nextPoStatus } }),
          },
        });

        const response: GoodsReceiptResponse = {
          id: grnRow.id,
          grnNumber: grnRow.grn_number,
          purchaseOrderId: grnRow.purchase_order_id,
          listingId: source.listing?.id ?? null,
          listingNumber: source.listing?.number ?? null,
          warehouseId: grnRow.warehouse_id,
          farmerId: grnRow.farmer_id,
          grossQtyKg: Number(grnRow.gross_qty_kg).toFixed(3),
          acceptedQtyKg: Number(grnRow.accepted_qty_kg).toFixed(3),
          rejectedQtyKg: Number(grnRow.rejected_qty_kg).toFixed(3),
          rejectionReason: grnRow.rejection_reason,
          vehicleNumber: grnRow.vehicle_number,
          photos: grnRow.photo_keys ?? [],
          status: grnRow.status,
          receivedBy: grnRow.received_by,
          receivedByName: grnRow.received_by_name ?? null,
          receivedAt: grnRow.received_at instanceof Date ? grnRow.received_at.toISOString() : String(grnRow.received_at),
          poNumber: source.number,
          cropName: source.cropName,
          grade: source.grade,
          // A new receipt awaits its quality check: nothing is stocked yet (BR-106).
          batchId: null,
          batchCode: null,
          // BR-123: as stored; null / null when the request carried none.
          packageCount: grnRow.package_count ?? null,
          packageUnit: grnRow.package_unit ?? null,
          // BR-321: as stored.
          shortfallQtyKg: grnRow.shortfall_qty_kg ?? null,
          shortfallReason: grnRow.shortfall_reason ?? null,
          shortfallNote: grnRow.shortfall_note ?? null,
        };
        await idem.complete(response);
        farmerIdToNotify = source.farmerId;
        if (shortfall !== null && shortfall.reason !== null) {
          shortfallToNotify = { shortfallKg: shortfall.qtyKg, reasonCode: shortfall.reason };
        }
        return { response };
      });
      // Thrown after the commit that counted it (BR-335.4).
      if ('refused' in outcome) throw outcome.refused;
      const { response } = outcome;
      // After commit, best-effort (the BR-163 pattern): a failing lookup or subscriber never fails
      // the receipt that is already recorded. A replay returned above without setting these, so it
      // notifies nobody again (BR-118).
      if (farmerIdToNotify !== null) {
        try {
          const userId = await repo.findFarmerUserId(db, farmerIdToNotify);
          if (userId) {
            await events.publish('goods.received', {
              userId,
              grnNumber: response.grnNumber,
              produceName: response.cropName ?? 'Produce',
              quantityKg: Number(response.grossQtyKg),
            });
            // BR-321: only this farmer's own receipt, and the reason CODE only: the admin's
            // free-text note never leaves the admin surface (allow-list discipline).
            if (shortfallToNotify !== null) {
              const notice: { shortfallKg: string; reasonCode: ShortfallReason } = shortfallToNotify;
              await events.publish('goods.receipt.short', {
                userId,
                grnNumber: response.grnNumber,
                produceName: response.cropName ?? 'Produce',
                shortfallKg: notice.shortfallKg,
                reasonCode: notice.reasonCode,
              });
            }
          }
        } catch {
          // Never fail GRN creation if notification/event lookup fails
        }
      }
      // BR-314: the stored answer (and a replay of it) holds keys; the caller gets signed URLs.
      return withSignedPhotos(response);
    },

    async recordQualityCheck(
      actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      input: QualityCheckCreateBody,
      idempotencyKey?: string,
      mayCounterOffer = false,
    ): Promise<QualityCheckResult> {
      const key = requireIdempotencyKey(idempotencyKey);
      if (input.counterOffer !== undefined && !mayCounterOffer) {
        throw new AppError('FORBIDDEN', { detail: 'You may not send a quality counter-offer.' });
      }
      let checked: { lot: DeliveredLot; offer: QualityCounterOfferResponse | null } | null = null;

      // BR-118: the key is claimed FIRST, inside the one transaction that records the check. A
      // replay must return the original result before the AWAITING_QC check below (the first call
      // has moved the receipt on, so it would be a spurious 409), and must stock nothing again
      // (BR-106: one receipt, one batch, one RECEIPT ledger row). The checks read on `tx`.
      const result = await runTx(async (tx) => {
        const idem = await beginIdempotent<StoredQualityCheckResult>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.qualityCheck,
          request: { goodsReceiptId, body: input },
        });
        if (idem.replay) return idem.response;

        // 1. Fetch GRN with warehouse scoping (BR-30b: cross-warehouse is 404)
        const grn = await repo.findGoodsReceiptById(tx, goodsReceiptId, confineToAssignedWarehouses(scope));
        if (grn === null) {
          throw new AppError('NOT_FOUND', {
            detail: `Goods receipt "${goodsReceiptId}" was not found or is outside your warehouse scope (BR-30b).`,
          });
        }

        if (grn.status !== 'AWAITING_QC') {
          throw new AppError('CONFLICT', {
            detail: `Goods receipt "${goodsReceiptId}" is already in status "${grn.status}" and cannot undergo quality check.`,
          });
        }

        // 2. Validate all 5 parameters of the 5-point quality check (BR-30, mandatory)
        const parameterSet = new Set(input.items.map((it) => it.parameter));
        for (const requiredParam of qcParameters) {
          if (!parameterSet.has(requiredParam)) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `5-point quality check is missing parameter: "${requiredParam}". All 5 parameters (APPEARANCE, SIZE_UNIFORMITY, MOISTURE, DAMAGE_PEST, FRESHNESS) are mandatory.`,
            });
          }
        }

        if (input.items.length !== 5) {
          throw new AppError('VALIDATION_FAILED', {
            detail: '5-point quality check must have exactly 5 items.',
          });
        }

        // 3. Validate quantity balance (accepted + rejected <= gross)
        const acceptedGrams = kgToGrams(input.acceptedQtyKg);
        const rejectedGrams = kgToGrams(input.rejectedQtyKg ?? '0.000');
        const grossGrams = kgToGrams(grn.grossQtyKg);

        if (acceptedGrams < 0 || rejectedGrams < 0) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'Accepted and rejected quantities must be non-negative.',
          });
        }

        if (acceptedGrams + rejectedGrams > grossGrams) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `acceptedQtyKg (${input.acceptedQtyKg}) + rejectedQtyKg (${input.rejectedQtyKg ?? '0.000'}) cannot exceed grossQtyKg (${grn.grossQtyKg}).`,
          });
        }

        if (rejectedGrams > 0 && !input.rejectionReason && !input.defectNotes && input.rejectionReasonCode === undefined) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'A non-zero rejected quantity requires a rejection reason, a rejection reason code or defect notes.',
          });
        }

        // BR-335.7: a token delivery has no order yet; this check decides it. Locked, so a second
        // check at the same time waits and then finds the receipt already checked.
        const lot =
          grn.listingId != null && grn.purchaseOrderId === null ? await repo.lockDeliveredLot(tx, { goodsReceiptId }) : null;
        if (lot !== null) {
          if (lot.status !== 'AWAITING_QC' || lot.listingStatus !== 'ACCEPTED') {
            throw new AppError('CONFLICT', {
              detail: `Goods receipt "${goodsReceiptId}" was checked by another request or its listing is closed.`,
            });
          }
          assertTokenDeliveryCheck(input, acceptedGrams, rejectedGrams, grossGrams);
        } else if (input.counterOffer !== undefined) {
          const detail = 'counterOffer is for a delivery made with a token; use the counter-offer endpoint (BR-335).';
          throw new AppError('VALIDATION_FAILED', { status: 422, detail, errors: { 'body.counterOffer': [detail] } });
        }

        // BR-120: damaged and spoiled are a breakdown OF the rejected quantity, never in addition to
        // it, so with accepted + rejected <= gross above they can never make the books hold more than
        // arrived. They never change what is stocked (accepted quantity only, BR-106). Integer grams.
        const damagedGrams = kgToGrams(input.damagedQtyKg ?? '0');
        const spoiledGrams = kgToGrams(input.spoiledQtyKg ?? '0');
        if (damagedGrams + spoiledGrams > rejectedGrams) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `damagedQtyKg (${input.damagedQtyKg}) + spoiledQtyKg (${input.spoiledQtyKg}) cannot exceed rejectedQtyKg (${input.rejectedQtyKg}): they are parts of the rejected quantity.`,
          });
        }
        if (input.rejectionReasonCode !== undefined && rejectedGrams === 0) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'rejectionReasonCode needs a non-zero rejectedQtyKg.',
          });
        }

        // BR-120: a crop mismatch is recorded only (the batch keeps the purchase order's crop), but
        // it must name a real crop other than the ordered one, for no more than arrived.
        if (input.actualCropId !== undefined) {
          const crop = await repo.findCropMismatchContext(tx, goodsReceiptId, input.actualCropId);
          if (crop === null || !crop.actualCropExists) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `actualCropId "${input.actualCropId}" is not a known crop.`,
            });
          }
          if (crop.purchaseOrderCropId === input.actualCropId) {
            throw new AppError('VALIDATION_FAILED', {
              detail: "actualCropId is the purchase order's own crop; omit it when the right crop was delivered.",
            });
          }
          if (kgToGrams(input.cropMismatchQtyKg ?? '0') > kgToGrams(grn.grossQtyKg)) {
            throw new AppError('VALIDATION_FAILED', {
              detail: `cropMismatchQtyKg (${input.cropMismatchQtyKg}) cannot exceed grossQtyKg (${grn.grossQtyKg}).`,
            });
          }
        }

        // BR-125: a named storage location must be a live, ACTIVE location of the receipt's
        // warehouse; it is share-locked until this transaction ends so it cannot be deactivated
        // under the batch. Without text, the batch's label is the location's code. Nothing is
        // inferred from text alone.
        let storageLocation = input.storageLocation;
        if (input.storageLocationId !== undefined) {
          const location = await findPlaceableLocation(tx, grn.warehouseId, input.storageLocationId);
          if (location === null || !location.isActive) {
            throw new AppError('VALIDATION_FAILED', {
              detail: 'The storage location cannot take stock of this receipt.',
              errors: {
                'body.storageLocationId': [
                  location === null ? "No storage location with that id in the receipt's warehouse." : 'The storage location is not active.',
                ],
              },
            });
          }
          storageLocation ??= location.code;
        }

        // BR-314: the photos are checked last among the refusals (each one reads storage), and
        // still before anything is written. Only their storage keys are stored.
        const photoKeys = await resolveQcPhotoKeys(tx, actor.userId, input.photoUploadIds ?? []);
        // BR-314: each point's own photos (QC_ITEM_PHOTO), checked the same way and in the same place.
        const itemPhotoKeys = await resolveItemPhotoKeys(tx, actor.userId, input.items);

        // 4. One transaction: the claim, the quality check & items, the GRN status, the batch the
        // accepted goods are stocked as (BR-106) and the audit rows commit or roll back together.
        const acceptedQtyKg = gramsToKg(acceptedGrams);
        const rejectedQtyKg = gramsToKg(rejectedGrams);
        const { counterOffer: requestedOffer, ...checkInput } = input;
        const qc = await repo.insertQualityCheckWithItems(tx, {
          ...checkInput,
          photos: photoKeys,
          items: input.items.map(({ photoUploadIds: _photoUploadIds, ...item }, index) => ({
            ...item,
            photoKeys: itemPhotoKeys[index] ?? [],
          })),
          ...(storageLocation === undefined ? {} : { storageLocation }),
          goodsReceiptId,
          warehouseId: grn.warehouseId,
          listedGrade: (grn as { grade?: ProduceGrade }).grade ?? input.assignedGrade,
          checkedBy: actor.userId,
        });

        await repo.updateGoodsReceiptStatus(
          tx,
          goodsReceiptId,
          input.outcome,
          acceptedQtyKg,
          rejectedQtyKg,
          // The free-text note first, as before; a structured code alone also satisfies the
          // receipt's "rejected needs a reason" CHECK (BR-120).
          input.rejectionReason ?? input.defectNotes ?? input.rejectionReasonCode,
        );

        // Audit log (BR-35), through the shared helper on this transaction. It used to be a raw
        // INSERT whose failure was swallowed; on PostgreSQL a failed statement aborts the
        // transaction, so the swallow would have let the batch below fail with a misleading error
        // (or a COMMIT silently become a ROLLBACK).
        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'inventory.quality_check.perform',
          entityType: 'quality_check',
          entityId: qc.id,
          warehouseId: grn.warehouseId,
          after: qc,
        });

        // BR-106: accepted goods become stock now, at the inspector's grade, for the accepted
        // quantity only (never the rejected part). A quality counter-offer sent on this receipt
        // later finds it stocked and stocks nothing again (stockAcceptedQualityCounterOffer).
        let batch: BatchView | null = null;
        let deliveryResult: TokenDeliveryResult = {};
        if (lot !== null) {
          const passed: DeliveredLot = { ...lot, acceptedQtyKg, rejectedQtyKg };
          let purchaseOrder: PurchaseOrderResponse | null = null;
          let offer: QualityCounterOfferResponse | null = null;
          if (acceptedGrams === 0) {
            // BR-335.8: nothing to buy. assertTokenDeliveryCheck made the reason code mandatory.
            const closed = await repo.closeListing(tx, lot, {
              status: 'REJECTED',
              rejectedBy: actor.userId,
              reasonCode: input.rejectionReasonCode ?? 'OTHER',
            });
            if (!closed) throw listingChanged();
          } else if (requestedOffer !== undefined) {
            // BR-335.9: a new price is proposed, so nothing is ordered or stocked until it is agreed.
            const state = await repo.findNegotiationState(tx, lot.listingId);
            offer = await sendQualityOffer(
              tx,
              actor,
              scope,
              { id: goodsReceiptId, warehouseId: lot.warehouseId, status: input.outcome },
              lot,
              state.maxRound,
              { pricePerKg: requestedOffer.pricePerKg, quantityKg: acceptedQtyKg, message: requestedOffer.message },
            );
          } else {
            const settled = await orderAndStock(
              tx,
              actor,
              scope,
              passed,
              { pricePerKg: lot.agreedPricePerKg, issuedBy: lot.committedBy },
              {
                assignedGrade: input.assignedGrade,
                outcome: input.outcome,
                expiryOn: input.expiryOn ?? null,
                storageLocation: storageLocation ?? null,
                storageLocationId: input.storageLocationId ?? null,
              },
              { trigger: 'quality_check', actorId: actor.userId, actorRole: scope.roleCode, qualityCheckId: qc.id },
            );
            ({ purchaseOrder, batch } = settled);
          }
          deliveryResult = { purchaseOrder, counterOffer: offer };
          checked = { lot: passed, offer };
        } else if (qualityCheckStocks(input.outcome, input.assignedGrade, acceptedGrams)) {
          const source = await repo.findStockingSource(tx, goodsReceiptId);
          if (source === null) {
            throw new AppError('NOT_FOUND', { detail: `Goods receipt "${goodsReceiptId}" was not found.` });
          }
          if (source.existingBatchId !== null) throw receiptAlreadyStocked(goodsReceiptId);
          batch = await stockReceipt(tx, {
            source,
            grade: input.assignedGrade,
            qtyKg: acceptedQtyKg,
            expiryOn: input.expiryOn ?? null,
            storageLocation: storageLocation ?? null,
            storageLocationId: input.storageLocationId ?? null,
            audit: { trigger: 'quality_check', actorId: actor.userId, actorRole: scope.roleCode, qualityCheckId: qc.id },
          });
        }

        const recorded: StoredQualityCheckResult = { qualityCheck: qc, batch, ...deliveryResult };
        await idem.complete(recorded);
        return recorded;
      });
      // After commit, best effort; a replay never sets `checked`, so it tells nobody again (BR-118).
      if (checked !== null) await notifyChecked(checked, input.rejectionReasonCode);
      // BR-314: signed after the claim is stored, for a fresh answer and a replay alike.
      return { ...result, qualityCheck: await toQualityCheckResponse(result.qualityCheck) };
    },

    async stockAcceptedQualityCounterOffer(tx: Executor, offerId: string): Promise<BatchView | null> {
      const offer = await repo.findQualityOfferStocking(tx, offerId);
      // A listing counter-offer (no goods receipt) has no stock to create.
      if (offer === null) return null;

      const source = await repo.findStockingSource(tx, offer.goodsReceiptId);
      if (source === null) return null;
      // Already stocked by its quality check (the check accepted goods before the offer was sent):
      // one receipt is one batch, so accepting the offer adds nothing (BR-106n).
      if (source.existingBatchId !== null) return null;
      // Counter-offered before any quality check: there is no inspector grade to stock it at
      // (owner decision 3 forbids falling back to the listed grade). UNCONFIRMED gap, BR-106.
      if (offer.qualityCheck === null) return null;
      if (offer.qualityCheck.assignedGrade === 'REJECT') return null;
      if (!(Number(offer.quantityKg) > 0)) return null;

      return stockReceipt(tx, {
        source,
        grade: offer.qualityCheck.assignedGrade,
        qtyKg: offer.quantityKg,
        expiryOn: offer.qualityCheck.expiryOn,
        storageLocation: offer.qualityCheck.storageLocation,
        storageLocationId: offer.qualityCheck.storageLocationId ?? null,
        audit: { trigger: 'quality_counter_offer.accepted', counterOfferId: offerId },
      });
    },

    async createQualityCounterOffer(
      actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      input: QualityCounterOfferBody,
      idempotencyKey?: string,
    ): Promise<QualityCounterOfferResponse> {
      const key = requireIdempotencyKey(idempotencyKey);

      /*
       * 2. The offer is a round of the negotiation on the LISTING behind the receipt's purchase
       * order, so the farmer answers it with the existing listing accept / reject / counter
       * endpoints and the BR-10b expiry sweep lapses it. This is an UNCONFIRMED default
       * (docs/rules.md BR-10): the rules list the quality counter-offer as a second surface that
       * is not specified yet. What follows from it:
       *   - the round is the listing's next one under the same ceiling (BR-11), so a lot whose
       *     listing used all its rounds before approval cannot be counter-offered (409);
       *   - one open offer per listing: a second offer while one is PENDING is 409;
       *   - only an ACCEPTED listing (the state a purchase order is raised from) is reopened, to
       *     COUNTER_OFFERED; a reject or a lapse returns it to ACCEPTED (counter-offers.service).
       */
      const outcome = await runTx(async (tx) => {
        // BR-118: claim first. A replay returns the stored offer before the "one open offer per
        // listing" check (the first call's offer IS that open offer), opens no second round and
        // notifies nobody again (the publish below runs only for a fresh offer).
        const idem = await beginIdempotent<QualityCounterOfferResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.qualityCounterOffer,
          request: { goodsReceiptId, body: input },
        });
        if (idem.replay) return { replayed: true as const, offer: idem.response };

        // 1. Fetch GRN with warehouse scoping (BR-30b: cross-warehouse is 404)
        const grn = await repo.findGoodsReceiptById(tx, goodsReceiptId, confineToAssignedWarehouses(scope));
        if (grn === null) {
          throw new AppError('NOT_FOUND', {
            detail: `Goods receipt "${goodsReceiptId}" was not found or is outside your warehouse scope (BR-30b).`,
          });
        }

        const target = await repo.findQualityNegotiationTarget(tx, goodsReceiptId);
        if (target === null) {
          throw new AppError('NOT_FOUND', {
            detail: `Goods receipt "${goodsReceiptId}" has no live listing to negotiate on.`,
          });
        }

        const state = await repo.findNegotiationState(tx, target.listingId);
        if (state.pendingOfferId !== null) {
          throw new AppError('CONFLICT', {
            detail: 'A counter-offer on this lot is still waiting for the farmer; wait for the response or for it to expire.',
            meta: { pendingOfferId: state.pendingOfferId },
          });
        }
        if (target.listingStatus !== 'ACCEPTED') {
          throw new AppError('INVALID_STATE_TRANSITION', {
            detail: `A quality counter-offer needs the lot's listing to be ACCEPTED (current status: ${target.listingStatus}).`,
          });
        }

        // BR-335.9: on a token delivery the first offer goes with the quality check; this endpoint sends
        // the next round after a refusal, for exactly the accepted quantity.
        if (grn.listingId != null) {
          if (grn.status !== 'COUNTER_OFFERED' || grn.purchaseOrderId !== null) {
            throw new AppError('INVALID_STATE_TRANSITION', {
              detail: 'Send the counter-offer with the quality check of this delivery (BR-335).',
              meta: { goodsReceiptStatus: grn.status },
            });
          }
          if (kgToGrams(input.quantityKg) !== kgToGrams(grn.acceptedQtyKg)) {
            const detail = `The offer must be for the accepted quantity, ${grn.acceptedQtyKg} kg (BR-335).`;
            throw new AppError('VALIDATION_FAILED', { status: 422, detail, errors: { 'body.quantityKg': [detail] } });
          }
        }

        const offer = await sendQualityOffer(
          tx,
          actor,
          scope,
          { id: goodsReceiptId, warehouseId: grn.warehouseId, status: grn.status },
          target,
          state.maxRound,
          input,
        );

        await idem.complete(offer);
        return { replayed: false as const, offer, target };
      });
      if (outcome.replayed) return outcome.offer;

      // After commit, like the listing counter-offer: a failing subscriber never rolls the offer back.
      // BR-350: the offer id is the occurrence; the listing may already have had a notified offer.
      await eventBus.publish('counter_offer.received', {
        userId: outcome.target.ownerUserId,
        listingId: outcome.target.listingId,
        listingNumber: outcome.target.listingNumber,
        counterOfferId: outcome.offer.id,
        offerPrice: outcome.offer.pricePerKg,
        originalPrice: outcome.target.agreedPricePerKg,
      });
      return outcome.offer;
    },

    async buyAtAgreedPrice(
      actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      idempotencyKey?: string,
    ): Promise<PurchaseOrderResponse> {
      const key = requireIdempotencyKey(idempotencyKey);
      return runTx(async (tx) => {
        const idem = await beginIdempotent<PurchaseOrderResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.buyAtAgreedPrice,
          request: { goodsReceiptId },
        });
        if (idem.replay) return idem.response;

        const lot = await lockRefusedLot(tx, scope, goodsReceiptId);
        const { purchaseOrder, batch } = await orderAndStock(
          tx,
          actor,
          scope,
          lot,
          { pricePerKg: lot.agreedPricePerKg, issuedBy: lot.committedBy },
          lot.qualityCheck,
          { trigger: 'agreed_price', actorId: actor.userId, actorRole: scope.roleCode },
        );
        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: OPERATION.buyAtAgreedPrice,
          entityType: 'goods_receipt',
          entityId: goodsReceiptId,
          warehouseId: lot.warehouseId,
          before: { goodsReceiptStatus: lot.status, listingStatus: lot.listingStatus },
          after: {
            goodsReceiptStatus: lot.qualityCheck.outcome,
            listingId: lot.listingId,
            listingStatus: 'FULFILLED',
            purchaseOrderId: purchaseOrder.id,
            batchId: batch.id,
          },
          changedFields: ['status', 'purchaseOrderId'],
        });
        await idem.complete(purchaseOrder);
        return purchaseOrder;
      });
    },

    async returnToFarmer(
      actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      input: ReturnToFarmerBody,
      idempotencyKey?: string,
    ): Promise<GoodsReceiptResponse> {
      const key = requireIdempotencyKey(idempotencyKey);
      const { receipt, returned } = await runTx(async (tx) => {
        const idem = await beginIdempotent<GoodsReceiptResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.returnToFarmer,
          request: { goodsReceiptId, body: input },
        });
        if (idem.replay) return { receipt: idem.response, returned: null };

        const lot = await lockRefusedLot(tx, scope, goodsReceiptId);
        // Nothing was accepted in the end, so no intake, due or report counts these kilograms. What
        // had passed stays on the quality check.
        const rejectedQtyKg = gramsToKg(kgToGrams(lot.acceptedQtyKg) + kgToGrams(lot.rejectedQtyKg));
        await repo.updateGoodsReceiptStatus(
          tx,
          goodsReceiptId,
          'REJECTED',
          gramsToKg(0),
          rejectedQtyKg,
          input.note ?? input.reasonCode,
        );
        const closed = await repo.closeListing(tx, lot, {
          status: 'REJECTED',
          rejectedBy: actor.userId,
          reasonCode: input.reasonCode,
        });
        if (!closed) throw listingChanged();
        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: OPERATION.returnToFarmer,
          entityType: 'goods_receipt',
          entityId: goodsReceiptId,
          warehouseId: lot.warehouseId,
          before: {
            goodsReceiptStatus: lot.status,
            listingStatus: lot.listingStatus,
            acceptedQtyKg: lot.acceptedQtyKg,
            rejectedQtyKg: lot.rejectedQtyKg,
          },
          after: {
            goodsReceiptStatus: 'REJECTED',
            listingId: lot.listingId,
            listingStatus: 'REJECTED',
            acceptedQtyKg: gramsToKg(0),
            rejectedQtyKg,
            reasonCode: input.reasonCode,
          },
          changedFields: ['status', 'acceptedQtyKg', 'rejectedQtyKg', 'rejectionReason'],
        });
        const after = await repo.findGoodsReceiptById(tx, goodsReceiptId, confineToAssignedWarehouses(scope));
        if (after === null) throw goodsReceiptNotFound(goodsReceiptId);
        await idem.complete(after);
        return { receipt: after, returned: lot };
      });
      // After commit, best effort; a replay tells nobody again (BR-118).
      if (returned !== null) {
        try {
          await events.publish('listing.goods_returned', {
            userId: returned.ownerUserId,
            listingId: returned.listingId,
            produceName: returned.cropName,
            reasonCode: input.reasonCode,
          });
        } catch {
          // The return is recorded; a failing subscriber must not fail it.
        }
      }
      // BR-314: storage keys are stored with the claim and signed per answer.
      return withSignedPhotos(receipt);
    },

    async getById(
      _actor: Actor,
      scope: ResolvedScope,
      id: string,
    ): Promise<GoodsReceiptDetailResponse> {
      const grn = await repo.findGoodsReceiptById(db, id, confineToAssignedWarehouses(scope));
      if (grn === null) {
        throw new AppError('NOT_FOUND', {
          detail: `Goods receipt "${id}" was not found or is outside your warehouse scope (BR-30b).`,
        });
      }
      // BR-119: read only once the receipt itself passed the scope filter above, so the check adds
      // no path to another warehouse's data.
      const qualityCheck = await repo.findQualityCheckByGoodsReceiptId(db, id);
      const refused = grn.status === 'COUNTER_OFFERED' ? await repo.findRefusedPrice(db, id) : null;
      let priceDecision: RefusedPriceDecision | null = null;
      if (refused !== null) {
        const { lastRound, ...terms } = refused;
        const { roundLimit } = await repo.getCounterOfferConfig(db);
        // The ceiling sendQualityOffer applies (BR-11); an unset limit reads as no round left.
        priceDecision = { ...terms, canOfferAgain: lastRound < roundLimit + 1 };
      }
      // BR-314: the receipt's, the check's and each point's photos as signed read URLs, never the stored keys.
      return {
        ...(await withSignedPhotos(grn)),
        qualityCheck: qualityCheck === null ? null : await toQualityCheckResponse(qualityCheck),
        priceDecision,
      };
    },

    async getDocument(
      _actor: Actor,
      scope: ResolvedScope,
      id: string,
    ): Promise<GoodsReceiptDocumentResponse> {
      // BR-124 / BR-30b: the receipt detail's own scoped read; another warehouse's receipt is the
      // same 404 as an unknown one, and nothing below is read until it passed.
      const grn = await repo.findGoodsReceiptById(db, id, confineToAssignedWarehouses(scope));
      if (grn === null) throw goodsReceiptNotFound(id);
      const context = await repo.findDocumentContext(db, id);
      if (context === null) throw goodsReceiptNotFound(id);
      const qc = await repo.findQualityCheckByGoodsReceiptId(db, id);

      // Built field by field (an allow-list): nothing a read model gains later reaches the paper.
      return {
        documentType: 'GOODS_RECEIPT_NOTE',
        goodsReceiptId: grn.id,
        grnNumber: grn.grnNumber,
        status: grn.status,
        purchaseOrder: grn.purchaseOrderId === null ? null : { id: grn.purchaseOrderId, poNumber: grn.poNumber ?? '' },
        warehouse: { id: grn.warehouseId, code: context.warehouseCode, name: context.warehouseName },
        farmer: { id: grn.farmerId, name: context.farmerName },
        crop: { id: context.cropId, name: grn.cropName ?? null },
        grade: { listed: grn.grade as ProduceGrade, assigned: qc?.assignedGrade ?? null },
        quantities: {
          grossQtyKg: grn.grossQtyKg,
          acceptedQtyKg: grn.acceptedQtyKg,
          rejectedQtyKg: grn.rejectedQtyKg,
          damagedQtyKg: qc?.damagedQtyKg ?? null,
          spoiledQtyKg: qc?.spoiledQtyKg ?? null,
        },
        packages:
          grn.packageCount != null && grn.packageUnit != null ? { count: grn.packageCount, unit: grn.packageUnit } : null,
        vehicleNumber: grn.vehicleNumber ?? null,
        receivedBy: { id: grn.receivedBy, name: grn.receivedByName ?? null },
        receivedAt: grn.receivedAt,
        batchCode: grn.batchCode ?? null,
        qualityCheck:
          qc === null
            ? null
            : {
                outcome: qc.outcome,
                assignedGrade: qc.assignedGrade,
                rejectionReasonCode: qc.rejectionReasonCode ?? null,
                passedPoints: (qc.items ?? []).filter((item) => item.passed).length,
                totalPoints: (qc.items ?? []).length,
                checkedBy: { id: qc.checkedBy, name: qc.checkedByName ?? null },
                checkedAt: qc.checkedAt,
              },
        discrepancyCount: context.discrepancyCount,
      };
    },

    async list(
      _actor: Actor,
      scope: ResolvedScope,
      query: ListGoodsReceiptsQuery,
    ): Promise<ListGoodsReceiptsResponse> {
      // A cross-scope LIST is an empty result set, never a 403 and never a leak (root CLAUDE.md
      // section 2.1; golden-thread BR-30 "unauthorized warehouse sees 0 items"). Only reads and
      // writes BY ID are 404. So a warehouse filter the caller cannot reach answers an empty
      // page without touching the database.
      const confined = confineToAssignedWarehouses(scope);
      if (query.warehouseId !== undefined && !warehouseVisible(confined, query.warehouseId)) {
        return { items: [], page: { nextCursor: null, hasMore: false } };
      }
      const res = await repo.listGoodsReceipts(db, confined, query);
      return {
        // BR-314: each receipt's photos as signed read URLs.
        items: await Promise.all(res.items.map((item) => withSignedPhotos(item))),
        page: {
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
        },
      };
    },

    async createDiscrepancy(
      actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      input: GoodsReceiptDiscrepancyCreateBody,
      idempotencyKey?: string,
    ): Promise<GoodsReceiptDiscrepancyResponse> {
      // BR-121.6: every create on this module requires the key (BR-118 convention).
      const key = requireIdempotencyKey(idempotencyKey);

      // `status` is accepted only as OPEN and every report is created OPEN (BR-121.2), so OPEN sent
      // and OPEN by default are the same request: it is left out of what the key is bound to.
      const report = { type: input.type, expected: input.expected, actual: input.actual, note: input.note ?? null };

      // One transaction for the claim, the report and its audit row (BR-35): a refused request
      // leaves no claim and no row, and a replay returns before anything is written.
      return runTx(async (tx) => {
        const idem = await beginIdempotent<GoodsReceiptDiscrepancyResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION.discrepancy,
          request: { goodsReceiptId, body: report },
        });
        if (idem.replay) return idem.response;

        // BR-30b: another warehouse's receipt is the same 404 as an unknown one, before any write.
        const grn = await repo.findGoodsReceiptById(tx, goodsReceiptId, confineToAssignedWarehouses(scope));
        if (grn === null) throw goodsReceiptNotFound(goodsReceiptId);

        // Any receipt status (BR-121.4, UNCONFIRMED): damage is often found after the check. Nothing
        // but the report and its audit row is written: no receipt, check, batch or ledger change.
        const created = await repo.insertDiscrepancy(tx, {
          goodsReceiptId,
          ...report,
          createdBy: actor.userId,
        });

        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'inventory.quality_check.perform',
          entityType: 'goods_receipt_discrepancy',
          entityId: created.id,
          warehouseId: created.warehouseId,
          after: {
            goodsReceiptId: created.goodsReceiptId,
            type: created.type,
            expected: created.expected,
            actual: created.actual,
            status: created.status,
            note: created.note,
          },
        });

        await idem.complete(created);
        return created;
      });
    },

    async listDiscrepancies(
      _actor: Actor,
      scope: ResolvedScope,
      goodsReceiptId: string,
      query: ListGoodsReceiptDiscrepanciesQuery,
    ): Promise<ListGoodsReceiptDiscrepanciesResponse> {
      // A read BY receipt id, so the same 404 as the receipt detail (BR-30b), not an empty page: an
      // empty page for another warehouse's receipt and a 404 for an unknown one would tell them apart.
      const grn = await repo.findGoodsReceiptById(db, goodsReceiptId, confineToAssignedWarehouses(scope));
      if (grn === null) throw goodsReceiptNotFound(goodsReceiptId);

      const res = await repo.listDiscrepancies(db, goodsReceiptId, query);
      return { items: res.items, page: { nextCursor: res.nextCursor, hasMore: res.hasMore } };
    },
  };
}

export const goodsReceiptsService = createGoodsReceiptsService();
