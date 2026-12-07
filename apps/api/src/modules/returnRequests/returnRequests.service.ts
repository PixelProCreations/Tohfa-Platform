/**
 * Returns & Issues (RMA). See CLAUDE.md for the four-file module pattern.
 *
 * <name>.service.ts holds the business logic and is the ONLY layer that makes
 * authorization decisions beyond "does the actor hold this permission".
 * Rules:
 *  - Take the `ResolvedScope` produced by `requirePermission`, never a Request.
 *    That keeps the service callable from a job, a script or a test.
 *  - Cross-scope rows come back EMPTY/404, never 403 — see
 *    requirePermission.ts for why.
 *  - Wrap multi-statement writes in `withTransaction` and write the audit row
 *    with the same client.
 *  - Throw `AppError` with a domain `ErrorCode`; never return an error shape.
 *
 * BR-61 state machine (see docs/rules.md):
 *
 *   PENDING --inspect--> INSPECTED --approve--> APPROVED --refund/wallet--> REFUNDED
 *      |                     |                     \--refund/bank--> REFUND_PENDING_BANK
 *      \--reject------------/--reject-->  REJECTED
 *
 * Both refund endpoints require status APPROVED to START a refund — once a
 * return has left APPROVED there is no path back into it, which is what makes
 * "refunded at most once" true by construction rather than by a flag.
 */
import { ScopeLevel, parseMoney, toPaise } from '@tohfa/shared-types';
import { gramsToKg, kgToGrams } from '../sales/sales.math.js';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { confineToAssignedWarehouses } from '../warehouse-ops/scope.js';
import { walletService, type WalletService } from '../wallet/wallet.service.js';
import { invoicesService, returnCreditNoteKey, type InvoicesService } from '../invoices/invoices.service.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';
import {
  findUploadsForReturn,
  returnRequestsRepo,
  type OrderForReturn,
  type ReturnRequestsRepo,
  type ReturnRestockCandidate,
  type ReturnSummaryRowShape,
} from './returnRequests.repo.js';
import type {
  CustomerReturnResponse,
  CustomerReturnSummaryResponse,
  ListMyReturnsQuery,
  ListMyReturnsResponse,
  ReturnSummaryResponse,
  CreateReturnRequestBody,
  InspectReturnBody,
  ListReturnsQuery,
  ListReturnsResponse,
  RejectReturnBody,
  ReturnHistoryResponse,
  ReturnRefundResponse,
  ReturnRequestItemResponse,
  ReturnRequestResponse,
  ReturnStatus,
  ReturnsSummaryQuery,
  ReturnsSummaryResponse,
} from './returnRequests.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface ReturnRequestsServiceDeps {
  repo: ReturnRequestsRepo;
  db: Executor;
  runTx: TransactionRunner;
  walletSvc: WalletService;
  /** BR-204: upload lookup for photo validation. */
  findUploads: typeof findUploadsForReturn;
  /** BR-204: storage key -> short-lived signed read URL. */
  photoUrl: (storageKey: string) => Promise<string>;
  /** BR-252: credits the order's checkout invoice on the wallet refund's transaction. */
  creditNotes: Pick<InvoicesService, 'creditOrderRefund'>;
}

/**
 * A row is visible to a non-`all`/`conditional` scope only when it matches the
 * caller's own customer id or one of their assigned warehouse ids. Mirrors
 * `scopedWhere`'s column-matching logic for a row already loaded by id (rather
 * than filtered in SQL), including the fail-closed default.
 */
function orderVisible(scope: ResolvedScope, order: OrderForReturn): boolean {
  if (scope.level === ScopeLevel.ALL || scope.level === ScopeLevel.CONDITIONAL) return true;
  if (scope.customerId !== undefined) return order.customerId === scope.customerId;
  if (scope.warehouseIds.length > 0) return scope.warehouseIds.includes(order.warehouseId);
  return false;
}

/** BR-155: the permission a customer files under; staff file under rma.request.process. */
export const CUSTOMER_FILE_PERMISSION = 'rma.request.create_own';
/** BR-155c: a customer may only return what was handed over. */
const CUSTOMER_RETURNABLE_ORDER_STATUSES: ReadonlySet<string> = new Set(['DELIVERED', 'PICKED_UP']);

/** BR-155f: the customer allow-list. Built field by field so a new internal field cannot leak. */
function toCustomerSummary(row: ReturnSummaryResponse): CustomerReturnSummaryResponse {
  return {
    id: row.id,
    orderId: row.orderId,
    status: row.status,
    reason: row.reason,
    note: row.note,
    photos: row.photos,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCustomerReturn(row: ReturnRequestResponse): CustomerReturnResponse {
  return {
    ...toCustomerSummary(row),
    items: row.items.map((item) => ({
      id: item.id,
      orderItemId: item.orderItemId,
      requestedQty: item.requestedQty,
      acceptedQty: item.acceptedQty,
    })),
  };
}

function notFound(id: string): AppError {
  // NOTE: 404 rather than 403 when the row exists but is out of scope.
  // Returning 403 would confirm the row's existence to an actor who is not
  // allowed to know about it (root CLAUDE.md §2.1).
  return new AppError('NOT_FOUND', { detail: `No return request with id ${id} is visible to you.` });
}

function invalidTransition(id: string, current: ReturnStatus, detail: string): AppError {
  return new AppError('INVALID_STATE_TRANSITION', {
    status: 409,
    detail: `Return ${id} is ${current}; ${detail} (BR-61).`,
  });
}

/**
 * BR-249: which batches a wallet-refunded return puts stock back on, and how much.
 *
 * Only a line inspected `GOOD` is restocked, for its accepted quantity. docs/rules.md says nothing
 * about whether `DAMAGED` or `SPOILED` goods may be sold again, so those lines are refunded but not
 * restocked until the owner decides (BR-249 open item) — never guessed here. Each batch gives back
 * at most what the order's SALE rows took from it, net of what a cancellation or an earlier return
 * already put back, so the ledger can never be restocked past the sale. Quantities are integer
 * grams throughout (no float kg).
 */
export function planReturnRestock(
  candidates: ReturnRestockCandidate[],
): { batchId: string; warehouseId: string; qtyKg: string }[] {
  const room = new Map<string, number>();
  const planned = new Map<string, { warehouseId: string; grams: number }>();
  const byItem = new Map<string, ReturnRestockCandidate[]>();
  for (const candidate of candidates) {
    const group = byItem.get(candidate.orderItemId) ?? [];
    group.push(candidate);
    byItem.set(candidate.orderItemId, group);
  }

  for (const group of byItem.values()) {
    const line = group[0]!;
    if (line.condition !== 'GOOD') continue;
    let remaining = kgToGrams(line.acceptedQty ?? '0');
    for (const candidate of group) {
      if (remaining <= 0) break;
      if (!room.has(candidate.batchId)) {
        room.set(candidate.batchId, Math.max(0, kgToGrams(candidate.soldQty) - kgToGrams(candidate.restockedQty)));
      }
      const take = Math.min(remaining, room.get(candidate.batchId)!);
      if (take <= 0) continue;
      room.set(candidate.batchId, room.get(candidate.batchId)! - take);
      remaining -= take;
      const entry = planned.get(candidate.batchId) ?? { warehouseId: candidate.warehouseId, grams: 0 };
      entry.grams += take;
      planned.set(candidate.batchId, entry);
    }
  }

  return [...planned.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([batchId, entry]) => ({ batchId, warehouseId: entry.warehouseId, qtyKg: gramsToKg(entry.grams) }));
}

export function createReturnRequestsService(
  deps: Partial<ReturnRequestsServiceDeps> = {},
): ReturnRequestsService {
  const repo = deps.repo ?? returnRequestsRepo;
  const db = deps.db ?? pool;
  const runTx = deps.runTx ?? (deps.db ? <T>(fn: (tx: Executor) => Promise<T>) => fn(deps.db!) : withTransaction);
  const walletSvc = deps.walletSvc ?? walletService;
  const creditNotes = deps.creditNotes ?? invoicesService;
  const findUploads = deps.findUploads ?? findUploadsForReturn;
  const photoUrl = deps.photoUrl ?? ((key: string) => defaultBlobStorage.generateReadUrl(key));

  /** BR-204: the repo carries storage keys; every response carries signed URLs instead. */
  async function withPhotoUrls<T extends { photos: string[] }>(row: T): Promise<T> {
    return { ...row, photos: await Promise.all(row.photos.map((key) => photoUrl(key))) };
  }

  /**
   * BR-204: the caller's own ISSUE_PHOTO uploads, as storage keys; 422 for anything else (the same
   * rule as support-ticket photos, customer-support.service resolvePhotos).
   */
  async function resolvePhotoKeys(executor: Executor, userId: string, uploadIds: string[]): Promise<string[]> {
    if (uploadIds.length === 0) return [];
    const unique = [...new Set(uploadIds)];
    const byId = new Map((await findUploads(executor, unique)).map((u) => [u.id, u]));
    return unique.map((id) => {
      const upload = byId.get(id);
      if (upload === undefined || upload.uploadedBy !== userId) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'A photo does not reference an upload you own.',
          errors: { 'body.photoUploadIds': ['Must be uploads you signed yourself.'] },
        });
      }
      if (uploadPurposeOfStorageKey(upload.storageKey) !== UploadPurpose.ISSUE_PHOTO) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'A photo must be an upload signed with purpose ISSUE_PHOTO.',
          errors: { 'body.photoUploadIds': ['Must be ISSUE_PHOTO uploads.'] },
        });
      }
      return upload.storageKey;
    });
  }

  // A warehouse admin holds the return permissions at `all`, and `scopedWhere` adds no warehouse
  // clause at `all`, so every read and write below first narrows a scope that carries assigned
  // warehouses to them (BR-30; docs/rbac.json scopeFilters). Without it a Sub Warehouse Admin
  // could list, read, inspect, approve, reject and refund any warehouse's returns.
  async function loadVisible(scope: ResolvedScope, id: string): Promise<ReturnRequestResponse> {
    const found = await repo.findById(db, id, confineToAssignedWarehouses(scope));
    if (found === null) throw notFound(id);
    return withPhotoUrls(found);
  }

  return {
    async createReturnRequest(actor, scope, orderId, input) {
      const orderNotFound = () =>
        new AppError('NOT_FOUND', { detail: `No order with id ${orderId} is visible to you.` });
      const asCustomer = scope.permission === CUSTOMER_FILE_PERMISSION;
      // BR-155b: the customer path fails closed without a customer id, and another customer's
      // order is the same 404 as an unknown one.
      if (asCustomer && scope.customerId === undefined) throw orderNotFound();

      const order = await repo.findOrderForReturn(db, orderId);
      const visible =
        order !== null &&
        (asCustomer
          ? order.customerId === scope.customerId
          : orderVisible(confineToAssignedWarehouses(scope), order));
      if (!visible || order === null) throw orderNotFound();

      if (asCustomer && !CUSTOMER_RETURNABLE_ORDER_STATUSES.has(order.status)) {
        throw new AppError('INVALID_STATE_TRANSITION', {
          status: 409,
          detail: `Order ${orderId} is ${order.status}; only a DELIVERED or PICKED_UP order can be returned (BR-155).`,
        });
      }

      const orderItemIds = input.items.map((item) => item.orderItemId);
      if (new Set(orderItemIds).size !== orderItemIds.length) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Each order item may appear only once in a return request.',
        });
      }
      const orderItems = await repo.findOrderItemsByIds(db, orderId, orderItemIds);
      const byId = new Map(orderItems.map((item) => [item.id, item]));
      const alreadyReturned = await repo.sumAlreadyReturnedQty(db, orderId, orderItemIds);

      for (const item of input.items) {
        const orderItem = byId.get(item.orderItemId);
        if (orderItem === undefined) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `Order item ${item.orderItemId} does not belong to order ${orderId}.`,
          });
        }
        if (orderItem.status === 'RETURNED' || orderItem.status === 'CANCELLED') {
          throw new AppError('INVALID_STATE_TRANSITION', {
            status: 409,
            detail: `Order item ${item.orderItemId} is already ${orderItem.status} and cannot be returned again.`,
          });
        }
        // BR-155e: integer grams, never floats; returns not REJECTED already claim their share.
        // Dev's remaining-quantity check subsumes HEAD's plain ordered-qty check.
        const remainingGrams =
          kgToGrams(orderItem.qtyKg) - kgToGrams(alreadyReturned[item.orderItemId] ?? '0');
        if (kgToGrams(item.qty) > remainingGrams) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `Requested return quantity (${item.qty}) exceeds what is still returnable for item ${item.orderItemId} (ordered ${orderItem.qtyKg}, already on a return ${alreadyReturned[item.orderItemId] ?? '0.000'}).`,
          });
        }
      }

      const photoKeys = await resolvePhotoKeys(db, actor.userId, input.photoUploadIds ?? []);

      const { returnRow, items } = await runTx(async (tx) => {
        const inserted = await repo.insertReturnRequest(tx, {
          orderId,
          customerId: order.customerId,
          reason: input.reason,
          note: input.note ?? null,
          issueCategory: input.issueCategory ?? null,
          issueTicket: input.issueTicket ?? null,
          requestedResolution: input.requestedResolution ?? null,
          customerEvidence: input.customerEvidence ?? [],
          photoKeys,
        });

        const insertedItems = await repo.insertReturnRequestItems(
          tx,
          inserted.id,
          input.items.map((item) => ({ orderItemId: item.orderItemId, requestedQty: item.qty })),
        );

        await repo.insertStatusHistory(tx, {
          returnRequestId: inserted.id,
          fromStatus: null,
          toStatus: 'PENDING',
          changedBy: actor.userId,
        });

        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: asCustomer ? CUSTOMER_FILE_PERMISSION : 'rma.request.process',
          entityType: 'return_request',
          entityId: inserted.id,
          warehouseId: order.warehouseId,
          after: { status: 'PENDING', orderId, items: insertedItems },
        });

        return { returnRow: inserted, items: insertedItems };
      });

      const full = await withPhotoUrls(toResponse(returnRow, order.warehouseId, items));
      return asCustomer ? toCustomerReturn(full) : full;
    },

    async listOwn(scope, query): Promise<ListMyReturnsResponse> {
      // BR-155g: no customer id, no rows (fail closed), never a 403.
      if (scope.customerId === undefined) return { items: [], page: { nextCursor: null, hasMore: false } };
      const result = await repo.listForCustomer(db, {
        customerId: scope.customerId,
        cursor: query.cursor,
        limit: query.limit,
      });
      return {
        items: await Promise.all(result.items.map(async (row) => toCustomerSummary(await withPhotoUrls(row)))),
        page: { nextCursor: result.nextCursor, hasMore: result.hasMore },
      };
    },

    async getOwn(scope, id): Promise<CustomerReturnResponse> {
      const found =
        scope.customerId === undefined ? null : await repo.findByIdForCustomer(db, id, scope.customerId);
      if (found === null) throw notFound(id);
      return toCustomerReturn(await withPhotoUrls(found));
    },

    async list(scope, query): Promise<ListReturnsResponse> {
      const result = await repo.list(db, { filters: query, scope: confineToAssignedWarehouses(scope) });
      return {
        items: await Promise.all(result.items.map(withPhotoUrls)),
        page: { nextCursor: result.nextCursor, hasMore: result.hasMore },
        summary: result.summary,
      };
    },

    async getSummary(scope, query): Promise<ReturnsSummaryResponse> {
      return repo.getSummary(db, { scope: confineToAssignedWarehouses(scope), filters: query });
    },

    async getById(scope, id): Promise<ReturnRequestResponse> {
      return loadVisible(scope, id);
    },

    async inspect(actor, scope, id, input): Promise<ReturnRequestResponse> {
      const existing = await loadVisible(scope, id);
      if (existing.status !== 'PENDING') {
        throw invalidTransition(id, existing.status, 'only a PENDING return can be inspected');
      }

      const knownItemIds = new Set(existing.items.map((item) => item.orderItemId));
      for (const item of input.items) {
        if (!knownItemIds.has(item.orderItemId)) {
          throw new AppError('VALIDATION_FAILED', {
            detail: `Order item ${item.orderItemId} is not part of return ${id}.`,
          });
        }
      }

      await runTx(async (tx) => {
        await repo.updateInspectionItems(tx, id, input.items, input.inspectionNotes, input.inspectionPhotos);
        await repo.updateStatus(tx, id, 'INSPECTED');
        await repo.insertStatusHistory(tx, {
          returnRequestId: id,
          fromStatus: 'PENDING',
          toStatus: 'INSPECTED',
          changedBy: actor.userId,
        });
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'inventory.quality_check.perform',
          entityType: 'return_request',
          entityId: id,
          warehouseId: existing.warehouseId,
          before: { status: 'PENDING' },
          after: { status: 'INSPECTED', items: input.items },
        });
      });

      return loadVisible(scope, id);
    },

    async approve(actor, scope, id): Promise<ReturnRequestResponse> {
      const existing = await loadVisible(scope, id);
      if (existing.status !== 'INSPECTED') {
        throw invalidTransition(id, existing.status, 'only an INSPECTED return can be approved');
      }

      await runTx(async (tx) => {
        await repo.updateStatus(tx, id, 'APPROVED');
        await repo.markOrderItemsReturned(tx, existing.items.map((item) => item.orderItemId));
        await repo.insertStatusHistory(tx, {
          returnRequestId: id,
          fromStatus: 'INSPECTED',
          toStatus: 'APPROVED',
          changedBy: actor.userId,
        });
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'rma.refund.approve',
          entityType: 'return_request',
          entityId: id,
          warehouseId: existing.warehouseId,
          before: { status: 'INSPECTED' },
          after: { status: 'APPROVED' },
        });
      });

      return loadVisible(scope, id);
    },

    async reject(actor, scope, id, input): Promise<ReturnRequestResponse> {
      const existing = await loadVisible(scope, id);
      if (existing.status !== 'PENDING' && existing.status !== 'INSPECTED') {
        throw invalidTransition(id, existing.status, 'only a PENDING or INSPECTED return can be rejected');
      }

      await runTx(async (tx) => {
        await repo.updateStatus(tx, id, 'REJECTED');
        await repo.insertStatusHistory(tx, {
          returnRequestId: id,
          fromStatus: existing.status,
          toStatus: 'REJECTED',
          changedBy: actor.userId,
          note: input.reason,
        });
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'rma.refund.approve',
          entityType: 'return_request',
          entityId: id,
          warehouseId: existing.warehouseId,
          before: { status: existing.status },
          after: { status: 'REJECTED', reason: input.reason },
        });
      });

      return loadVisible(scope, id);
    },

    async refundWallet(actor, scope, id, idempotencyKey): Promise<ReturnRefundResponse> {
      if (idempotencyKey === undefined || idempotencyKey.trim().length === 0) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Idempotency-Key header is required for a wallet refund.',
        });
      }

      const existing = await loadVisible(scope, id);
      if (existing.status !== 'APPROVED' && existing.status !== 'REFUNDED') {
        throw invalidTransition(id, existing.status, 'a wallet refund requires status APPROVED');
      }

      const amount = parseMoney(await repo.sumAcceptedAmount(db, id));

      // The wallet-side idempotency key is DERIVED from the return id, not
      // taken verbatim from the client header. A client that forgets its own
      // header value and retries with a brand-new one must still hit the same
      // `wallet_transactions.idempotency_key` row — otherwise a second,
      // differently-keyed call would credit the wallet twice, which is exactly
      // what BR-61 forbids. The header is still required above so the
      // contract matches every other money-moving endpoint (root CLAUDE.md
      // §2.4); it is echoed into the audit log for traceability.
      const walletIdempotencyKey = `return_refund_wallet_${id}`;

      const walletTxn = await runTx(async (tx) => {
        const txn = await walletSvc.move(
          scope,
          {
            customerId: existing.customerId,
            direction: 'CREDIT',
            type: 'ORDER_REFUND',
            amount,
            refType: 'return_request',
            refId: id,
            idempotencyKey: walletIdempotencyKey,
            remarks: `Wallet refund for return ${id}`,
            createdBy: actor.userId,
          },
          tx,
        );

        // Only the FIRST call to actually move the row out of APPROVED writes
        // history/audit; a replay (status already REFUNDED) is a no-op here —
        // wallet.move already guaranteed it did not credit twice above.
        const advanced = await repo.updateStatusIfCurrent(tx, id, 'APPROVED', 'REFUNDED');
        if (advanced) {
          // BR-249: only the call that moved the row out of APPROVED restocks, so a replay (same or
          // new key) cannot restock twice; it runs in this transaction, so a refused restock also
          // undoes the wallet credit above and the transition.
          const restock = planReturnRestock(await repo.listRestockCandidates(tx, id));
          await repo.restockRefundedReturn(tx, { returnRequestId: id, actorUserId: actor.userId, lines: restock });
          // BR-252: the refunded amount is credited against the order's checkout invoice, in this
          // transaction (a refused credit note undoes the credit, the restock and the transition).
          // Only the advancing call issues it, and its key is fixed per return, so a replay cannot
          // issue a second one. Nothing refunded (every line rejected) credits nothing.
          const creditNote =
            toPaise(amount) > 0
              ? await creditNotes.creditOrderRefund(tx, {
                  orderId: existing.orderId,
                  reason: 'RETURN_REFUND',
                  amount,
                  idempotencyKey: returnCreditNoteKey(id),
                  paymentWalletTxnId: txn.id,
                  actor: { userId: actor.userId, roleCode: scope.roleCode },
                })
              : null;
          await repo.insertStatusHistory(tx, {
            returnRequestId: id,
            fromStatus: 'APPROVED',
            toStatus: 'REFUNDED',
            changedBy: actor.userId,
            note: `wallet txn ${txn.id}`,
          });
          await writeAuditLog(tx, {
            actorId: actor.userId,
            actorRole: scope.roleCode,
            actionCode: 'rma.refund.wallet_process',
            entityType: 'return_request',
            entityId: id,
            warehouseId: existing.warehouseId,
            before: { status: 'APPROVED' },
            after: {
              status: 'REFUNDED',
              walletTxnId: txn.id,
              amount,
              clientIdempotencyKey: idempotencyKey,
              restocked: restock,
              creditNote,
            },
          });
        }

        return txn;
      });

      const updated = await loadVisible(scope, id);
      return { returnRequest: updated, walletTransactionId: walletTxn.id, amount };
    },

    async refundBank(actor, scope, id, idempotencyKey): Promise<ReturnRefundResponse> {
      if (idempotencyKey === undefined || idempotencyKey.trim().length === 0) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Idempotency-Key header is required for a bank refund.',
        });
      }

      const existing = await loadVisible(scope, id);
      if (existing.status !== 'APPROVED' && existing.status !== 'REFUND_PENDING_BANK') {
        throw invalidTransition(id, existing.status, 'a bank refund requires status APPROVED');
      }

      const amount = parseMoney(await repo.sumAcceptedAmount(db, id));

      await runTx(async (tx) => {
        // No ledger write here — a bank refund is a manual 2-4 day hand-off to
        // SA/TA outside TOHFA's own rails (docs/rbac.json
        // rma.refund.bank_process; the resolved "Process returns (RMA) for
        // MW/SW" contradiction in docs/rules.md). The status-history row IS
        // the record for SA/TA to action; the conditional UPDATE makes a
        // replay of this call a no-op rather than a second record.
        const advanced = await repo.updateStatusIfCurrent(tx, id, 'APPROVED', 'REFUND_PENDING_BANK');
        if (advanced) {
          await repo.insertStatusHistory(tx, {
            returnRequestId: id,
            fromStatus: 'APPROVED',
            toStatus: 'REFUND_PENDING_BANK',
            changedBy: actor.userId,
            note: `Bank refund of ${amount} initiated; action manually (Idempotency-Key ${idempotencyKey}).`,
          });
          await writeAuditLog(tx, {
            actorId: actor.userId,
            actorRole: scope.roleCode,
            actionCode: 'rma.refund.bank_process',
            entityType: 'return_request',
            entityId: id,
            warehouseId: existing.warehouseId,
            before: { status: 'APPROVED' },
            after: { status: 'REFUND_PENDING_BANK', amount, clientIdempotencyKey: idempotencyKey },
          });
        }
      });

      const updated = await loadVisible(scope, id);
      return { returnRequest: updated, walletTransactionId: null, amount };
    },

    async getHistory(scope, id): Promise<ReturnHistoryResponse> {
      // Confirms visibility (404, not leak-via-history) before reading the trail.
      await loadVisible(scope, id);
      const items = await repo.getHistory(db, id);
      return { items };
    },
  };
}

function toResponse(
  row: ReturnSummaryRowShape,
  warehouseId: string,
  items: ReturnRequestItemResponse[],
): ReturnRequestResponse {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.orderNumber ?? null,
    customerId: row.customerId,
    customerName: row.customerName ?? null,
    warehouseId,
    status: row.status,
    reason: row.reason,
    note: row.note,
    issueCategory: row.issueCategory ?? null,
    issueTicket: row.issueTicket ?? null,
    requestedResolution: row.requestedResolution ?? null,
    customerEvidence: row.customerEvidence ?? [],
    inspectionNotes: row.inspectionNotes ?? null,
    inspectionPhotos: row.inspectionPhotos ?? [],
    returnWindowEligible: row.returnWindowEligible ?? true,
    projectedRefundAmount: row.projectedRefundAmount ?? null,
    projectedRefundMethod: row.projectedRefundMethod ?? null,
    photos: row.photoKeys ?? [],
    items,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt === null ? null : row.updatedAt.toISOString(),
  };
}

export interface ReturnRequestsService {
  createReturnRequest(
    actor: Actor,
    scope: ResolvedScope,
    orderId: string,
    input: CreateReturnRequestBody,
  ): Promise<ReturnRequestResponse | CustomerReturnResponse>;
  /** BR-155g: GET /returns/me. */
  listOwn(scope: ResolvedScope, query: ListMyReturnsQuery): Promise<ListMyReturnsResponse>;
  /** BR-155h: GET /returns/me/{id}. */
  getOwn(scope: ResolvedScope, id: string): Promise<CustomerReturnResponse>;
  list(scope: ResolvedScope, query: ListReturnsQuery): Promise<ListReturnsResponse>;
  getSummary(scope: ResolvedScope, query: ReturnsSummaryQuery): Promise<ReturnsSummaryResponse>;
  getById(scope: ResolvedScope, id: string): Promise<ReturnRequestResponse>;
  inspect(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
    input: InspectReturnBody,
  ): Promise<ReturnRequestResponse>;
  approve(actor: Actor, scope: ResolvedScope, id: string): Promise<ReturnRequestResponse>;
  reject(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
    input: RejectReturnBody,
  ): Promise<ReturnRequestResponse>;
  refundWallet(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
    idempotencyKey: string | undefined,
  ): Promise<ReturnRefundResponse>;
  refundBank(
    actor: Actor,
    scope: ResolvedScope,
    id: string,
    idempotencyKey: string | undefined,
  ): Promise<ReturnRefundResponse>;
  getHistory(scope: ResolvedScope, id: string): Promise<ReturnHistoryResponse>;
}

/** The production instance. */
export const returnRequestsService: ReturnRequestsService = createReturnRequestsService();
