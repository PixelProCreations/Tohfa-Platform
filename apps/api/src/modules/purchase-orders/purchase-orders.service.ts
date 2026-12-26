import { fromPaise, parseMoney, toPaise } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { amountForGramsPaise, gramsToKg, kgToGrams } from '../sales/sales.math.js';
import { confineToAssignedWarehouses } from '../warehouse-ops/scope.js';
import {
  purchaseOrdersRepo,
  type PurchaseOrdersRepo,
  type PurchaseOrderRow,
} from './purchase-orders.repo.js';
import type {
  CloseShortBody,
  ListPurchaseOrdersQuery,
  ListPurchaseOrdersResponse,
  ProduceGrade,
  PurchaseOrderDetailResponse,
  PurchaseOrderResponse,
} from './purchase-orders.schema.js';

export interface ListingForApproval {
  id: string;
  farmerId: string;
  cropId: string;
  grade: ProduceGrade;
  quantityKg: string;
  askingPricePerKg: string;
  finalPricePerKg?: string | null;
  finalQuantityKg?: string | null;
}

export interface ApproveListingInput {
  warehouseId: string;
  expectedDeliveryDate?: string | null;
  note?: string;
  /**
   * BR-334: the admin who committed the platform to buy, recorded as `issued_by`. Defaults to the
   * actor (an admin approving). When a farmer accepts an admin's counter-offer the actor is the
   * farmer, who never issues an order to themselves: the issuer is the admin whose offer it was.
   * The audit row still names the actor, because that is who caused the order to exist.
   */
  issuedBy?: string;
}

export interface PurchaseOrdersService {
  createForListing(
    tx: Executor,
    actor: Actor,
    scope: ResolvedScope,
    listing: ListingForApproval,
    input: ApproveListingInput,
  ): Promise<PurchaseOrderResponse>;

  getById(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
  ): Promise<PurchaseOrderDetailResponse>;

  list(
    actor: Actor,
    scope: ResolvedScope,
    query: ListPurchaseOrdersQuery,
  ): Promise<ListPurchaseOrdersResponse>;

  /**
   * BR-321: close a PARTIALLY_RECEIVED order short (the balance will not be delivered). It becomes
   * RECEIVED, so it is no longer an incoming shipment and takes no new receipt. 409 from any other
   * status; another warehouse's order is the same 404 as an unknown one. Payout maths is untouched.
   */
  closeShort(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
    body: CloseShortBody,
  ): Promise<PurchaseOrderDetailResponse>;
}

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

function purchaseOrderNotFound(id: string): AppError {
  return new AppError('NOT_FOUND', {
    detail: `Purchase order "${id}" was not found or is outside your assigned warehouse scope.`,
  });
}

export function formatPoRowToResponse(row: PurchaseOrderRow): PurchaseOrderResponse {
  return {
    id: row.id,
    poNumber: row.po_number,
    farmerId: row.farmer_id,
    listingId: row.listing_id,
    warehouseId: row.warehouse_id,
    cropId: row.crop_id,
    grade: row.grade,
    quantityKg: Number(row.quantity_kg).toFixed(3),
    pricePerKg: Number(row.price_per_kg).toFixed(2),
    totalAmount: Number(row.total_amount).toFixed(2),
    status: row.status,
    expectedDeliveryDate: row.expected_delivery_date,
    issuedAt: row.issued_at instanceof Date ? row.issued_at.toISOString() : String(row.issued_at),
    // BR-119: joined by the insert and by the existing-order read; null when the crop is missing.
    cropName: row.crop_name ?? null,
  };
}

export function calculateTotalAmountPaise(pricePerKg: string, quantityKg: string): string {
  // Compute in integer paise to eliminate floating point inaccuracy (BR-30, Money)
  const pricePaise = toPaise(parseMoney(pricePerKg));
  const qtyGrams = kgToGrams(quantityKg);
  const totalPaise = amountForGramsPaise(pricePaise, qtyGrams);
  return fromPaise(totalPaise);
}

export function createPurchaseOrdersService(
  repo: PurchaseOrdersRepo = purchaseOrdersRepo,
  runTx: TransactionRunner = withTransaction,
): PurchaseOrdersService {
  return {
    async createForListing(
      tx: Executor,
      actor: Actor,
      scope: ResolvedScope,
      listing: ListingForApproval,
      input: ApproveListingInput,
    ): Promise<PurchaseOrderResponse> {
      // 1. Idempotency check: if PO already exists for this listing, return it
      const existing = await repo.findPurchaseOrderByListingId(tx, listing.id);
      if (existing !== null) {
        return formatPoRowToResponse(existing);
      }

      // 2. Adopt negotiated terms if present, otherwise fall back to original asking terms
      const effectivePricePerKg = listing.finalPricePerKg ?? listing.askingPricePerKg;
      const effectiveQuantityKg = listing.finalQuantityKg ?? listing.quantityKg;

      // 3. Compute total in integer paise via Money
      const totalAmount = calculateTotalAmountPaise(effectivePricePerKg, effectiveQuantityKg);

      // 4. Insert PO record
      const poRow = await repo.insertPurchaseOrder(tx, {
        farmerId: listing.farmerId,
        listingId: listing.id,
        warehouseId: input.warehouseId,
        cropId: listing.cropId,
        grade: listing.grade,
        pricePerKg: parseMoney(effectivePricePerKg),
        quantityKg: gramsToKg(kgToGrams(effectiveQuantityKg)),
        totalAmount,
        issuedBy: input.issuedBy ?? actor.userId,
        expectedDeliveryDate: input.expectedDeliveryDate,
      });

      // 5. Append-only audit log inside same transaction (BR-35)
      await writeAuditLog(tx, {
        actorId: actor.userId,
        actorRole: scope.roleCode,
        actionCode: 'purchase.order.create',
        entityType: 'purchase_order',
        entityId: poRow.id,
        warehouseId: input.warehouseId,
        outcome: 'ALLOWED',
        after: poRow,
      });

      return formatPoRowToResponse(poRow);
    },

    async getById(
      _actor: Actor,
      scope: ResolvedScope,
      id: string,
    ): Promise<PurchaseOrderDetailResponse> {
      const po = await repo.findPurchaseOrderById(pool, id, scope);
      if (po === null) {
        // BR-30b: Cross-warehouse reads return 404, never 403
        throw new AppError('NOT_FOUND', {
          detail: `Purchase order "${id}" was not found or is outside your assigned warehouse scope.`,
        });
      }
      return po;
    },

    async list(
      _actor: Actor,
      scope: ResolvedScope,
      query: ListPurchaseOrdersQuery,
    ): Promise<ListPurchaseOrdersResponse> {
      const res = await repo.listPurchaseOrders(pool, scope, query);
      return {
        items: res.items,
        page: {
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
        },
      };
    },

    async closeShort(
      actor: Actor,
      scope: ResolvedScope,
      id: string,
      body: CloseShortBody,
    ): Promise<PurchaseOrderDetailResponse> {
      // BR-30: a caller with assigned warehouses reaches only those, whatever its grant level.
      const confined = confineToAssignedWarehouses(scope);
      return runTx(async (tx) => {
        const po = await repo.lockPurchaseOrderForClose(tx, id, confined);
        if (po === null) throw purchaseOrderNotFound(id);
        if (po.status !== 'PARTIALLY_RECEIVED') {
          throw new AppError('INVALID_STATE_TRANSITION', {
            detail: `Only a PARTIALLY_RECEIVED purchase order can be closed short (current status: ${po.status}).`,
            meta: { purchaseOrderStatus: po.status },
          });
        }
        const note = body.note ?? null;
        await repo.markClosedShort(tx, id, { closedBy: actor.userId, reason: body.reason, note });

        // Same transaction (BR-35): a close that rolls back leaves no audit row claiming it.
        const outstandingGrams = Math.max(0, kgToGrams(po.quantityKg) - kgToGrams(po.receivedGrossQtyKg));
        await repo.recordAudit(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'purchase.order.close_short',
          entityType: 'purchase_order',
          entityId: id,
          warehouseId: po.warehouseId,
          before: { status: po.status },
          after: {
            status: 'RECEIVED',
            reason: body.reason,
            note,
            orderedQtyKg: gramsToKg(kgToGrams(po.quantityKg)),
            receivedGrossQtyKg: gramsToKg(kgToGrams(po.receivedGrossQtyKg)),
            outstandingQtyKg: gramsToKg(outstandingGrams),
          },
          changedFields: ['status', 'short_closed_at', 'short_closed_by', 'short_close_reason', 'short_close_note'],
        });

        const closed = await repo.findPurchaseOrderById(tx, id, confined);
        if (closed === null) throw purchaseOrderNotFound(id);
        return closed;
      });
    },
  };
}

export const purchaseOrdersService = createPurchaseOrdersService();
