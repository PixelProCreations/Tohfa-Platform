/**
 * Counter-offer state machine (S-22) — BR-10, BR-11, BR-29.
 *
 * The negotiation in one paragraph: an admin opens with a counter (round 1);
 * the farmer answers within a server-computed window by accepting, rejecting
 * or countering back; every response opens the next round and supersedes the
 * pending offer; the window length and the farmer-counter budget come from
 * system_config, never a literal; a lapsed offer is nobody's response and
 * drops the listing back into the admin queue; a Farmer Admin touching their
 * own listing is denied AND the listing is routed to another admin.
 *
 * Concurrency posture: every transition is a guarded conditional update. The
 * listing's `version` column is the optimistic lock for status changes; the
 * offer's `status = 'PENDING'` guard serialises responses to one offer; and
 * UNIQUE(listing_id, round) is the backstop that makes a concurrent
 * double-submit impossible rather than merely unlikely (BR-11b) — the service
 * computes the round from MAX(round) and lets the constraint, not a SELECT,
 * decide the race.
 */
import { greaterThan, parseMoney, ScopeLevel } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { beginIdempotent, idempotencyStore, requireIdempotencyKey, type IdempotencyStore } from '../../http/idempotency.js';
import { eventBus } from '../../events/bus.js';
import { AppError } from '../../http/problem.js';
import { logger } from '../../logger.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { goodsReceiptsService } from '../goods-receipts/goods-receipts.service.js';
import { getTodayKolkata } from '../pricing/pricing.service.js';
import { purchaseOrdersService, type PurchaseOrdersService } from '../purchase-orders/purchase-orders.service.js';
import type { PurchaseOrderResponse } from '../purchase-orders/purchase-orders.schema.js';
import { channelDedupePrefix } from '../notifications/notificationDedupe.js';
import {
  counterOffersRepo,
  type AdminListingView,
  type CounterActor,
  type CounterOfferRow,
  type CounterOfferStatus,
} from './counter-offers.repo.js';
import type {
  AdminApproveListingBody,
  AdminRejectListingBody,
  CounterOfferCreateBody,
  ListAdminQueueQuery,
} from './counter-offers.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

/**
 * BR-106: what accepting a QUALITY counter-offer (one sent at goods receipt) does to the warehouse
 * stock. It runs on the accept's own transaction, so the stock and the acceptance commit or roll
 * back together. Injected so the mocked-repo unit tests need no database; the default is the
 * goods-receipts module, which owns receipts and the batches stocked from them.
 */
export type QualityOfferAcceptedHook = (tx: Executor, offerId: string) => Promise<unknown>;

const stockAcceptedQualityOffer: QualityOfferAcceptedHook = (tx, offerId) =>
  goodsReceiptsService.stockAcceptedQualityCounterOffer(tx, offerId);

/** Statuses a listing must be in for the negotiation to act on it. */
const PENDABLE_STATUSES = ['PENDING_APPROVAL', 'COUNTER_OFFERED'] as const;

/** Upper bound on offers the sweep lapses per pass; the next tick takes the rest. */
const SWEEP_BATCH = 500;


/**
 * One negotiation round = one offer row. Rounds are contiguous from 1 and the
 * ceiling is 1 + max_counter_rounds (round 1 is the admin's opening counter),
 * which is exactly what the `counter_offers.round BETWEEN 1 AND 4` CHECK
 * encodes with the seeded max_counter_rounds of 3.
 */
function roundCeiling(roundLimit: number): number {
  return roundLimit + 1;
}

/**
 * Translate the UNIQUE(listing_id, round) violation into a conflict. This is
 * the BR-11b backstop path: two concurrent submissions computed the same
 * round, the constraint fired, the loser gets a 409 instead of a 500.
 */
function isUniqueRoundViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === '23505'
  );
}

/**
 * Mirrors the NOT_OWN_LISTING branch of `assertPredicate` — but returns a
 * boolean instead of throwing, because BR-29b requires the listing_routing
 * row to COMMIT in the same transaction as the denial. Throwing mid-transaction
 * would roll that row straight back out of existence.
 */
function isOwnListing(scope: ResolvedScope, listing: AdminListingView): boolean {
  if (scope.level !== ScopeLevel.CONDITIONAL || scope.predicate !== 'NOT_OWN_LISTING') {
    return false;
  }
  return (
    listing.ownerUserId === scope.userId ||
    (scope.farmerId !== undefined && listing.farmerId === scope.farmerId)
  );
}

/** The openapi `CounterOffer` response shape (actor column is named offeredBy there). */
export interface CounterOfferView {
  id: string;
  listingId: string;
  round: number;
  offeredBy: CounterActor;
  offeredByUserId: string;
  pricePerKg: string;
  quantityKg: string;
  message: string | null;
  status: CounterOfferStatus;
  expiresAt: string;
  respondedAt: string | null;
}

export interface ApproveListingResult {
  purchaseOrderId: string;
  listing: AdminListingView;
  purchaseOrder: PurchaseOrderResponse;
}

export function toCounterOfferView(row: CounterOfferRow): CounterOfferView {
  return {
    id: row.id,
    listingId: row.listingId,
    round: row.round,
    offeredBy: row.actor,
    offeredByUserId: row.actorUserId,
    pricePerKg: row.pricePerKg,
    quantityKg: row.quantityKg,
    message: row.message,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    respondedAt: row.respondedAt === null ? null : row.respondedAt.toISOString(),
  };
}

/** The tx either produced a result or committed a BR-29 denial to re-throw. */
type TxOutcome<T> = { denied: AppError; result?: undefined } | { denied?: undefined; result: T };

export class CounterOffersService {
  constructor(
    private readonly repo = counterOffersRepo,
    private readonly runTx: TransactionRunner = withTransaction,
    private readonly dbPool: Executor = pool,
    private readonly idempotency: IdempotencyStore = idempotencyStore,
    private readonly onQualityOfferAccepted: QualityOfferAcceptedHook = stockAcceptedQualityOffer,
    private readonly purchaseOrders: PurchaseOrdersService = purchaseOrdersService,
  ) {}

  // ------------------------------------------------------------------ config

  private async requireWindowHours(db: Executor): Promise<number> {
    const hours = await this.repo.getCounterOfferWindowHours(db);
    if (!Number.isFinite(hours) || hours <= 0) {
      throw new AppError('INTERNAL', {
        detail: 'system_config.counter_offer_window_hours is missing or invalid.',
      });
    }
    return hours;
  }

  private async requireRoundLimit(db: Executor): Promise<number> {
    const limit = await this.repo.getCounterOfferRoundLimit(db);
    if (!Number.isFinite(limit) || limit < 1) {
      throw new AppError('INTERNAL', {
        detail: 'system_config.max_counter_rounds is missing or invalid.',
      });
    }
    return limit;
  }

  // ------------------------------------------------------------ BR-29 helper

  /**
   * BR-29a/b: the owner was denied — route the listing away in the SAME
   * transaction and record the denial in the audit trail. The 403 is thrown
   * by the caller AFTER this transaction commits, otherwise the routing row
   * would be rolled back and BR-29b would fail ("rejecting without routing").
   */
  private async routeAwayFromOwner(
    tx: Executor,
    scope: ResolvedScope,
    listing: AdminListingView,
    attemptedAction: 'approve' | 'reject' | 'counter_offer',
  ): Promise<AppError> {
    const target = await this.repo.findRouteTarget(tx, scope.userId);
    await this.repo.insertListingRouting(tx, {
      listingId: listing.id,
      routedFromUserId: scope.userId,
      routedToUserId: target?.userId ?? null,
      routedReason: 'self_approval',
      attemptedAction,
    });
    await this.repo.recordAudit(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode:
        attemptedAction === 'counter_offer'
          ? 'listing.counter_offer.send'
          : `listing.${attemptedAction}`,
      entityType: 'listing',
      entityId: listing.id,
      outcome: 'DENIED',
      before: { status: listing.status, version: listing.version },
      after: { routedReason: 'self_approval', routedToUserId: target?.userId ?? null },
    });
    return new AppError('SELF_APPROVAL_FORBIDDEN', {
      detail: 'This listing is your own; it has been routed to another admin.',
      meta: { predicate: 'NOT_OWN_LISTING', attemptedAction },
    });
  }

  /**
   * BR-10: a negotiation that closes without agreement (farmer reject, expiry) returns the
   * listing to its prior state. Before approval that is PENDING_APPROVAL, the admin queue. A
   * listing with a purchase order was ACCEPTED until a warehouse quality counter-offer reopened
   * it (goods-receipts module), so it goes back to ACCEPTED and is never approved, priced or
   * purchased a second time. Quality counter-offer design = UNCONFIRMED default (rules.md BR-10).
   */
  private async priorListingStatus(tx: Executor, listingId: string): Promise<'ACCEPTED' | 'PENDING_APPROVAL'> {
    return (await this.repo.hasPurchaseOrder(tx, listingId)) ? 'ACCEPTED' : 'PENDING_APPROVAL';
  }

  // ---------------------------------------------------------- farmer helpers

  /** OWN scope narrowing: a foreign listing is indistinguishable from a missing one. */
  private async requireOwnListing(
    tx: Executor,
    scope: ResolvedScope,
    listingId: string,
  ): Promise<AdminListingView> {
    const listing = await this.repo.findAdminListing(tx, listingId);
    // Cross-scope reads return an empty result set, not a 403 — a 403 would
    // leak the existence of another farmer's listing.
    if (listing === null || scope.farmerId === undefined || listing.farmerId !== scope.farmerId) {
      throw new AppError('NOT_FOUND', { detail: 'Listing not found.' });
    }
    return listing;
  }

  /**
   * Load the offer a farmer wants to respond to and enforce BR-10 with the
   * SERVER clock: a response at expires_at + 1s is refused, one millisecond
   * before is allowed, and no client input can move either boundary.
   */
  private async requireRespondableOffer(
    tx: Executor,
    listingId: string,
    offerId: string,
  ): Promise<CounterOfferRow> {
    const offer = await this.repo.findOfferById(tx, listingId, offerId);
    if (offer === null) {
      throw new AppError('NOT_FOUND', { detail: 'Counter-offer not found.' });
    }
    if (offer.status === 'LAPSED') {
      throw new AppError('COUNTER_OFFER_EXPIRED', {
        detail: 'This counter-offer expired unanswered; the listing is back in the admin queue.',
      });
    }
    if (offer.status !== 'PENDING') {
      throw new AppError('CONFLICT', {
        detail: `This counter-offer has already been answered.`,
      });
    }
    if (offer.expiresAt.getTime() <= Date.now()) {
      // Deliberately no mutation here: lapsing the offer is the sweep's job.
      // The response is refused and reported as expired — never as accepted
      // and never as rejected (BR-10).
      throw new AppError('COUNTER_OFFER_EXPIRED', {
        detail: 'The response window for this counter-offer has closed.',
        meta: { expiredAt: offer.expiresAt.toISOString() },
      });
    }
    return offer;
  }

  // ----------------------------------------------------------- admin actions

  /**
   * POST /admin/listings/{id}/counter-offers — the admin's counter, opening
   * the negotiation (round 1) or answering a pending offer. The 24-hour
   * window is computed HERE from system_config, server-side (BR-10); a
   * Farmer Admin countering their own listing is denied and routed (BR-29).
   */
  async sendCounterOffer(
    _actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    body: CounterOfferCreateBody,
    idempotencyKey?: string,
  ): Promise<CounterOfferView> {
    const key = requireIdempotencyKey(idempotencyKey);
    const outcome = await this.runTx(
      async (tx): Promise<TxOutcome<CounterOfferView>> => {
        const listing = await this.repo.findAdminListing(tx, listingId);
        if (listing === null) {
          throw new AppError('NOT_FOUND', { detail: 'Listing not found.' });
        }

        if (isOwnListing(scope, listing)) {
          return { denied: await this.routeAwayFromOwner(tx, scope, listing, 'counter_offer') };
        }

        const idem = await beginIdempotent<CounterOfferView>(this.idempotency, tx, {
          actorUserId: scope.userId,
          key,
          operation: 'listing.counter_offer.send',
          request: { listingId, body },
        });
        if (idem.replay) return { result: idem.response };

        if (!PENDABLE_STATUSES.includes(listing.status as (typeof PENDABLE_STATUSES)[number])) {
          throw new AppError('LISTING_NOT_PENDING', {
            detail: `Counter-offers require a pending listing (current status: ${listing.status}).`,
          });
        }

        // BR-07d: check price against active ceiling
        const ceiling = await this.repo.findEffectiveFairPrice(tx, listing.cropId, listing.grade, getTodayKolkata());
        if (ceiling !== null && greaterThan(parseMoney(body.pricePerKg), parseMoney(ceiling.ceilingPrice))) {
          throw new AppError('PRICE_ABOVE_CEILING', {
            status: 422,
            detail: `Counter-offer price ₹${body.pricePerKg} exceeds fair price ceiling of ₹${ceiling.ceilingPrice}.`,
            meta: {
              ceilingPrice: parseMoney(ceiling.ceilingPrice),
              attemptedPrice: parseMoney(body.pricePerKg),
            },
          });
        }

        const [windowHours, roundLimit] = await Promise.all([
          this.requireWindowHours(tx),
          this.requireRoundLimit(tx),
        ]);
        const maxRound = await this.repo.getMaxRound(tx, listingId);
        const round = maxRound + 1;
        if (round > roundCeiling(roundLimit)) {
          throw new AppError('COUNTER_LIMIT_REACHED', {
            detail: 'This listing has no counter rounds left; approve or reject it.',
            meta: { maxRound, roundCeiling: roundCeiling(roundLimit) },
          });
        }

        // Capture the offer being answered BEFORE the insert, or the newest
        // PENDING row would be the one we are about to create.
        const priorPending = await this.repo.findLatestPendingOffer(tx, listingId);

        // Server clock only. No client-supplied timestamp exists on this path.
        const expiresAt = new Date(Date.now() + windowHours * 60 * 60 * 1000);
        const offer = await this.repo.insertCounterOffer(tx, {
          listingId,
          round,
          actor: 'ADMIN',
          actorUserId: scope.userId,
          pricePerKg: body.pricePerKg,
          quantityKg: body.quantityKg,
          message: body.message ?? null,
          expiresAt,
        });

        if (priorPending !== null) {
          // The new counter supersedes whatever was on the table.
          await this.repo.transitionOfferStatus(
            tx,
            priorPending.id,
            'COUNTERED',
            scope.userId,
          );
        }

        // The optimistic lock serialises this against a concurrent accept /
        // reject / approve on the same listing: the loser sees rowCount 0.
        const updated = await this.repo.transitionListingStatus(
          tx,
          listingId,
          'COUNTER_OFFERED',
          [...PENDABLE_STATUSES],
          listing.version,
        );
        if (updated === null) {
          throw new AppError('CONFLICT', {
            detail: 'The listing was modified by another request. Please refresh and try again.',
          });
        }

        await this.repo.recordAudit(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'listing.counter_offer.send',
          entityType: 'counter_offer',
          entityId: offer.id,
          before: { status: listing.status, version: listing.version },
          after: { status: updated.status, version: updated.version, round, expiresAt: expiresAt.toISOString() },
          changedFields: ['status', 'version'],
        });

        const view = toCounterOfferView(offer);
        await idem.complete(view);
        return {
          result: view,
        };
      },
    );

    if (outcome.denied !== undefined) throw outcome.denied;

    // After commit, not inside the tx — a slow or failing subscriber must
    // never roll back the business change (S-15 fault isolation).
    const listing = await this.repo.findAdminListing(this.dbPool, listingId);
    if (listing !== null) {
      // BR-350: keyed on the offer, so round 3 is notified; an idempotent replay returns
      // the same offer and is deduplicated.
      await eventBus.publish('counter_offer.received', {
        userId: listing.ownerUserId,
        listingId,
        listingNumber: listing.listingNumber,
        counterOfferId: outcome.result.id,
        offerPrice: outcome.result.pricePerKg,
        originalPrice: listing.askingPricePerKg,
      });
    }
    return outcome.result;
  }

  /**
   * POST /admin/listings/{id}/approve — approval accepts the listing at its
   * asking price (BR-29 denial + auto-route for the owner). Any offer still
   * pending is superseded by the decision. The purchase order is created
   * atomically within the same transaction.
   */
  async approveListing(
    actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    body: AdminApproveListingBody,
    idempotencyKey?: string,
  ): Promise<ApproveListingResult> {
    const key = requireIdempotencyKey(idempotencyKey);
    const outcome = await this.runTx(
      async (tx): Promise<TxOutcome<ApproveListingResult>> => {
        const listing = await this.repo.findAdminListing(tx, listingId);
        if (listing === null) {
          throw new AppError('NOT_FOUND', { detail: 'Listing not found.' });
        }

        if (isOwnListing(scope, listing)) {
          return { denied: await this.routeAwayFromOwner(tx, scope, listing, 'approve') };
        }

        const idem = await beginIdempotent<ApproveListingResult>(this.idempotency, tx, {
          actorUserId: scope.userId,
          key,
          operation: 'listing.approve',
          request: { listingId, body },
        });
        if (idem.replay) return { result: idem.response };

        if (!PENDABLE_STATUSES.includes(listing.status as (typeof PENDABLE_STATUSES)[number])) {
          throw new AppError('LISTING_NOT_PENDING', {
            detail: `Only pending listings can be approved (current status: ${listing.status}).`,
          });
        }

        const updated = await this.repo.transitionListingStatus(
          tx,
          listingId,
          'ACCEPTED',
          [...PENDABLE_STATUSES],
          listing.version,
          {
            finalPricePerKg: listing.askingPricePerKg,
            finalQuantityKg: listing.quantityKg,
            approvedBy: scope.userId,
            approvedAt: new Date(),
          },
        );
        if (updated === null) {
          throw new AppError('CONFLICT', {
            detail: 'The listing was modified by another request. Please refresh and try again.',
          });
        }

        // A live negotiation dies with the decision: supersede the pending
        // offer so the "one PENDING offer per listing" invariant holds.
        const priorPending = await this.repo.findLatestPendingOffer(tx, listingId);
        if (priorPending !== null) {
          await this.repo.transitionOfferStatus(tx, priorPending.id, 'COUNTERED', scope.userId);
        }

        await this.repo.recordAudit(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'listing.approve',
          entityType: 'listing',
          entityId: listingId,
          before: { status: listing.status, version: listing.version },
          after: { status: updated.status, version: updated.version },
          changedFields: ['status', 'version', 'finalPricePerKg', 'finalQuantityKg', 'approvedBy', 'approvedAt'],
        });

        const po = await this.purchaseOrders.createForListing(
          tx,
          actor,
          scope,
          {
            id: updated.id,
            farmerId: updated.farmerId,
            cropId: updated.cropId,
            grade: updated.grade as Parameters<PurchaseOrdersService['createForListing']>[3]['grade'],
            quantityKg: updated.quantityKg,
            askingPricePerKg: updated.askingPricePerKg,
            finalPricePerKg: updated.finalPricePerKg,
            finalQuantityKg: updated.finalQuantityKg,
          },
          {
            warehouseId: body.warehouseId,
            expectedDeliveryDate: body.expectedDeliveryDate ?? null,
            ...(body.note ? { note: body.note } : {}),
          },
        );

        const approveResult: ApproveListingResult = {
          purchaseOrderId: po.id,
          listing: updated,
          purchaseOrder: po,
        };
        await idem.complete(approveResult);

        return {
          result: approveResult,
        };
      },
    );

    if (outcome.denied !== undefined) throw outcome.denied;
    return outcome.result;
  }

  /**
   * POST /admin/listings/{id}/reject — the listing leaves the queue with the
   * reason the farmer sees; the same BR-29 denial + auto-route applies.
   */
  async rejectListing(
    _actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    body: AdminRejectListingBody,
    idempotencyKey?: string,
  ): Promise<AdminListingView> {
    const key = requireIdempotencyKey(idempotencyKey);
    const outcome = await this.runTx(
      async (tx): Promise<TxOutcome<AdminListingView>> => {
        const listing = await this.repo.findAdminListing(tx, listingId);
        if (listing === null) {
          throw new AppError('NOT_FOUND', { detail: 'Listing not found.' });
        }

        if (isOwnListing(scope, listing)) {
          return { denied: await this.routeAwayFromOwner(tx, scope, listing, 'reject') };
        }

        const idem = await beginIdempotent<AdminListingView>(this.idempotency, tx, {
          actorUserId: scope.userId,
          key,
          operation: 'listing.reject',
          request: { listingId, body },
        });
        if (idem.replay) return { result: idem.response };

        if (!PENDABLE_STATUSES.includes(listing.status as (typeof PENDABLE_STATUSES)[number])) {
          throw new AppError('LISTING_NOT_PENDING', {
            detail: `Only pending listings can be rejected (current status: ${listing.status}).`,
          });
        }

        const updated = await this.repo.transitionListingStatus(
          tx,
          listingId,
          'REJECTED',
          [...PENDABLE_STATUSES],
          listing.version,
          {
            rejectedBy: scope.userId,
            rejectedAt: new Date(),
            rejectionReason: body.reason,
            rejectionReasonCode: body.reasonCode,
          },
        );
        if (updated === null) {
          throw new AppError('CONFLICT', {
            detail: 'The listing was modified by another request. Please refresh and try again.',
          });
        }

        const priorPending = await this.repo.findLatestPendingOffer(tx, listingId);
        if (priorPending !== null) {
          // The decision kills the live offer; the audit row below carries the
          // reason code so this is never confused with the farmer's own reject.
          await this.repo.transitionOfferStatus(tx, priorPending.id, 'REJECTED', scope.userId);
        }

        await this.repo.recordAudit(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'listing.reject',
          entityType: 'listing',
          entityId: listingId,
          before: { status: listing.status, version: listing.version },
          after: { status: updated.status, version: updated.version, reasonCode: body.reasonCode },
          changedFields: ['status', 'version', 'rejectedBy', 'rejectedAt', 'rejectionReason', 'rejectionReasonCode'],
        });

        await idem.complete(updated);
        return { result: updated };
      },
    );

    if (outcome.denied !== undefined) throw outcome.denied;
    return outcome.result;
  }

  // --------------------------------------------------------- farmer responses

  /**
   * POST /listings/{id}/counter-offers/{offerId}/accept — accepting fixes the
   * final price and quantity at the offer's terms and moves the listing to
   * ACCEPTED. Refused with 409 COUNTER_OFFER_EXPIRED past the window (BR-10a).
   */
  async respondAccept(
    _actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    offerId: string,
    idempotencyKey?: string,
  ): Promise<AdminListingView> {
    // BR-68: the key is required, and a replay returns the original result
    // before any state check (a second accept would be LISTING_NOT_PENDING).
    const key = requireIdempotencyKey(idempotencyKey);
    return this.runTx(async (tx) => {
      const idem = await beginIdempotent<AdminListingView>(this.idempotency, tx, {
        actorUserId: scope.userId,
        key,
        operation: 'listing.counter_offer.accept',
        request: { listingId, offerId },
      });
      if (idem.replay) return idem.response;

      const listing = await this.requireOwnListing(tx, scope, listingId);
      if (listing.status !== 'COUNTER_OFFERED') {
        throw new AppError('LISTING_NOT_PENDING', {
          detail: `This listing is not open for a response (current status: ${listing.status}).`,
        });
      }
      const offer = await this.requireRespondableOffer(tx, listingId, offerId);
      if (offer.actor !== 'ADMIN') {
        throw new AppError('CONFLICT', {
          detail: 'You cannot accept your own counter-offer.',
        });
      }

      const updated = await this.repo.transitionListingStatus(
        tx,
        listingId,
        'ACCEPTED',
        ['COUNTER_OFFERED'],
        listing.version,
        {
          finalPricePerKg: offer.pricePerKg,
          finalQuantityKg: offer.quantityKg,
        },
      );
      if (updated === null) {
        throw new AppError('CONFLICT', {
          detail: 'The listing was modified by another request. Please refresh and try again.',
        });
      }

      const moved = await this.repo.transitionOfferStatus(tx, offerId, 'ACCEPTED', scope.userId);
      if (!moved) {
        throw new AppError('CONFLICT', {
          detail: 'This counter-offer was answered by another request.',
        });
      }

      await this.repo.recordAudit(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'listing.counter_offer.respond',
        entityType: 'counter_offer',
        entityId: offerId,
        before: { status: offer.status },
        after: { status: 'ACCEPTED', listingStatus: updated.status },
        changedFields: ['status'],
      });

      // BR-106 (owner decision 5): a quality counter-offer defers stocking the receipt until the
      // farmer agrees, so the batch is created HERE, on this transaction, and only on accept (a
      // reject or a lapse stocks nothing). A replayed key returned above and never reaches this.
      // The response stays the farmer's Listing: the batch is warehouse data, read on the receipt.
      if (offer.goodsReceiptId !== null && offer.goodsReceiptId !== undefined) {
        await this.onQualityOfferAccepted(tx, offerId);
      }

      await idem.complete(updated);
      return updated;
    });
  }

  /**
   * POST /listings/{id}/counter-offers/{offerId}/reject — the farmer declines
   * the counter; the round closes and the listing returns to the admin queue
   * for a further decision (BR-10), or to ACCEPTED when it already has a
   * purchase order (a quality counter-offer; see priorListingStatus).
   */
  async respondReject(
    _actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    offerId: string,
    message: string | null,
    idempotencyKey?: string,
  ): Promise<CounterOfferView> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.runTx(async (tx) => {
      const idem = await beginIdempotent<CounterOfferView>(this.idempotency, tx, {
        actorUserId: scope.userId,
        key,
        operation: 'listing.counter_offer.reject',
        request: { listingId, offerId, message },
      });
      if (idem.replay) return idem.response;

      const listing = await this.requireOwnListing(tx, scope, listingId);
      if (listing.status !== 'COUNTER_OFFERED') {
        throw new AppError('LISTING_NOT_PENDING', {
          detail: `This listing is not open for a response (current status: ${listing.status}).`,
        });
      }
      const offer = await this.requireRespondableOffer(tx, listingId, offerId);
      if (offer.actor !== 'ADMIN') {
        throw new AppError('CONFLICT', {
          detail: 'You cannot reject your own counter-offer.',
        });
      }

      const moved = await this.repo.transitionOfferStatus(tx, offerId, 'REJECTED', scope.userId);
      if (!moved) {
        throw new AppError('CONFLICT', {
          detail: 'This counter-offer was answered by another request.',
        });
      }

      const updated = await this.repo.transitionListingStatus(
        tx,
        listingId,
        await this.priorListingStatus(tx, listingId),
        ['COUNTER_OFFERED'],
        listing.version,
      );
      if (updated === null) {
        throw new AppError('CONFLICT', {
          detail: 'The listing was modified by another request. Please refresh and try again.',
        });
      }

      await this.repo.recordAudit(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'listing.counter_offer.respond',
        entityType: 'counter_offer',
        entityId: offerId,
        before: { status: offer.status },
        after: { status: 'REJECTED', listingStatus: updated.status, message },
        changedFields: ['status'],
      });

      const view = toCounterOfferView({ ...offer, status: 'REJECTED' });
      await idem.complete(view);
      return view;
    });
  }

  /**
   * POST /listings/{id}/counter-offers/{offerId}/counter — the farmer counters
   * back, opening round N+1. The farmer budget (BR-11) and the round ceiling
   * both refuse with 409 COUNTER_LIMIT_REACHED; a concurrent double-submit
   * loses to UNIQUE(listing_id, round) and surfaces as a 409 conflict
   * (BR-11b) — never two rows with the same round.
   */
  async respondCounter(
    _actor: Actor,
    scope: ResolvedScope,
    listingId: string,
    offerId: string,
    body: CounterOfferCreateBody,
    idempotencyKey?: string,
  ): Promise<CounterOfferView> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.runTx(async (tx) => {
      const idem = await beginIdempotent<CounterOfferView>(this.idempotency, tx, {
        actorUserId: scope.userId,
        key,
        operation: 'listing.counter_offer.counter',
        request: { listingId, offerId, body },
      });
      if (idem.replay) return idem.response;

      const listing = await this.requireOwnListing(tx, scope, listingId);
      if (listing.status !== 'COUNTER_OFFERED') {
        throw new AppError('LISTING_NOT_PENDING', {
          detail: `This listing is not open for a response (current status: ${listing.status}).`,
        });
      }
      const offer = await this.requireRespondableOffer(tx, listingId, offerId);

      const [windowHours, roundLimit] = await Promise.all([
        this.requireWindowHours(tx),
        this.requireRoundLimit(tx),
      ]);

      const farmerCounters = await this.repo.countFarmerCounters(tx, listingId);
      if (farmerCounters >= roundLimit) {
        throw new AppError('COUNTER_LIMIT_REACHED', {
          detail: 'You have countered the maximum number of times; accept or reject the offer.',
          meta: { farmerCounters, roundLimit },
        });
      }
      const maxRound = await this.repo.getMaxRound(tx, listingId);
      const round = maxRound + 1;
      if (round > roundCeiling(roundLimit)) {
        throw new AppError('COUNTER_LIMIT_REACHED', {
          detail: 'No counter rounds remain for this listing; accept or reject the offer.',
          meta: { maxRound, roundCeiling: roundCeiling(roundLimit) },
        });
      }

      // BR-07d: check price against active ceiling
      const ceiling = await this.repo.findEffectiveFairPrice(tx, listing.cropId, listing.grade, getTodayKolkata());
      if (ceiling !== null && greaterThan(parseMoney(body.pricePerKg), parseMoney(ceiling.ceilingPrice))) {
        throw new AppError('PRICE_ABOVE_CEILING', {
          status: 422,
          detail: `Counter-offer price ₹${body.pricePerKg} exceeds fair price ceiling of ₹${ceiling.ceilingPrice}.`,
          meta: {
            ceilingPrice: parseMoney(ceiling.ceilingPrice),
            attemptedPrice: parseMoney(body.pricePerKg),
          },
        });
      }

      // Server-computed window again — the farmer's clock is irrelevant.
      const expiresAt = new Date(Date.now() + windowHours * 60 * 60 * 1000);
      let created: CounterOfferRow;
      try {
        created = await this.repo.insertCounterOffer(tx, {
          listingId,
          round,
          actor: 'FARMER',
          actorUserId: scope.userId,
          pricePerKg: body.pricePerKg,
          quantityKg: body.quantityKg,
          message: body.message ?? null,
          expiresAt,
        });
      } catch (error) {
        if (isUniqueRoundViolation(error)) {
          // The constraint decided the race; translate, never pre-check.
          throw new AppError('CONFLICT', {
            detail: 'This round was submitted concurrently; exactly one counter-offer was recorded.',
            cause: error,
          });
        }
        throw error;
      }

      // The countered offer (the admin's, or the farmer's own earlier counter)
      // is superseded by the new round.
      const superseded = await this.repo.transitionOfferStatus(
        tx,
        offerId,
        'COUNTERED',
        scope.userId,
      );
      if (!superseded) {
        throw new AppError('CONFLICT', {
          detail: 'This counter-offer was answered by another request.',
        });
      }

      await this.repo.recordAudit(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'listing.counter_offer.respond',
        entityType: 'counter_offer',
        entityId: created.id,
        before: { status: offer.status, round: offer.round },
        after: { status: 'PENDING', round, expiresAt: expiresAt.toISOString() },
        changedFields: ['round'],
      });

      const view = toCounterOfferView(created);
      await idem.complete(view);
      return view;
    });
  }

  // ----------------------------------------------------------- expiry sweep

  /**
   * BR-10b: lapse every offer whose window ran out and return its listing to
   * the admin queue. Idempotent by construction — the offer transition only
   * fires while the row is still PENDING, so a second run (or a second
   * worker) observes rowCount 0 and changes nothing. A lapse is NOT an
   * acceptance and NOT a rejection: `responded_at`/`responded_by` stay NULL.
   */
  async sweepExpiredOffers(): Promise<{
    scanned: number;
    offersLapsed: number;
    listingsReverted: number;
  }> {
    const expired = await this.repo.findExpiredPendingOffers(this.dbPool, SWEEP_BATCH);
    let offersLapsed = 0;
    let listingsReverted = 0;

    // BR-350 rule 4: one counter_offer.expiring per PENDING admin offer inside the reminder window.
    // The query skips offers whose in-app reminder row (the BR-350 key) already exists, and that
    // key also makes a concurrent or repeated sweep create no second row. Best effort: a reminder
    // failure never blocks the lapse below.
    try {
      // The window is system_config.counter_offer_expiry_reminder_hours (migration 0280 seeded the
      // earlier hard-coded 4). Missing or not positive: no reminders this run, never a guessed window.
      const withinHours = await this.repo.getExpiryReminderHours(this.dbPool);
      if (!Number.isFinite(withinHours) || withinHours <= 0) {
        throw new Error('system_config.counter_offer_expiry_reminder_hours is missing or invalid');
      }
      const due = await this.repo.findOffersDueExpiryReminder(this.dbPool, {
        withinHours,
        inAppKeyPrefix: channelDedupePrefix('in_app', 'counter_offer.expiring'),
        limit: SWEEP_BATCH,
      });
      for (const row of due) {
        const hoursRemaining = Math.max(1, Math.ceil((row.expiresAt.getTime() - Date.now()) / (60 * 60 * 1000)));
        await eventBus.publish('counter_offer.expiring', {
          userId: row.ownerUserId,
          listingId: row.listingId,
          listingNumber: row.listingNumber,
          counterOfferId: row.offerId,
          hoursRemaining,
        });
      }
    } catch (err) {
      logger.warn({ err }, 'counter-offer expiry reminder lookup failed; lapsing continues');
    }

    for (const offer of expired) {
      await this.runTx(async (tx) => {
        const lapsed = await this.repo.transitionOfferStatus(tx, offer.id, 'LAPSED', null);
        if (!lapsed) return; // already answered or lapsed — the guard IS the idempotency

        offersLapsed += 1;

        const listing = await this.repo.findAdminListing(tx, offer.listingId);
        if (listing !== null && listing.status === 'COUNTER_OFFERED') {
          const reverted = await this.repo.transitionListingStatus(
            tx,
            listing.id,
            await this.priorListingStatus(tx, listing.id),
            ['COUNTER_OFFERED'],
            listing.version,
          );
          if (reverted !== null) listingsReverted += 1;
        }

        await this.repo.recordAudit(tx, {
          actorId: null,
          actorType: 'JOB',
          actionCode: 'counter_offer.expiry_sweep',
          entityType: 'counter_offer',
          entityId: offer.id,
          before: { status: 'PENDING' },
          after: { status: 'LAPSED' },
          changedFields: ['status'],
        });
      });
    }

    return { scanned: expired.length, offersLapsed, listingsReverted };
  }

  /** D1: Zone-scoped admin queue listing read. */
  async listAdminQueue(scope: ResolvedScope, query: ListAdminQueueQuery) {
    return this.repo.listAdminQueue(this.dbPool, query, scope);
  }

  /** D1: Zone-scoped admin single listing detail (returns 404 when out of zone or missing). */
  async getAdminListing(scope: ResolvedScope, id: string) {
    const item = await this.repo.findAdminQueueItemById(this.dbPool, id, scope);
    if (!item) {
      throw new AppError('NOT_FOUND', { detail: `Listing ${id} was not found.` });
    }
    return item;
  }
}

export const counterOffersService = new CounterOffersService();
