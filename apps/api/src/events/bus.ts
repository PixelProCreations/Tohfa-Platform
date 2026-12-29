/**
 * In-process Domain Event Bus.
 *
 * All mutating domain actions publish typed events here.
 * Delivery is fault-isolated: a subscriber failure or notification template error
 * is logged and NEVER throws back into or rolls back the publisher's business transaction.
 */
import { logger } from '../logger.js';

export interface DomainEvents {
  'farmer.application.approved': {
    userId: string;
    applicationId: string;
    /** BR-352: the code the applicant sees (APP-<year>-<XXXX>); the text never shows the UUID. */
    applicationCode: string;
    tohfaFarmerId: string;
  };
  'farmer.application.rejected': {
    userId: string;
    applicationId: string;
    /** BR-352: see farmer.application.approved. */
    applicationCode: string;
    reason: string;
  };
  'farmer.application.info_requested': {
    userId: string;
    applicationId: string;
    /** BR-352: see farmer.application.approved. */
    applicationCode: string;
    /**
     * BR-350: this request's occurrence id (the audit_log row written with it), so a second
     * request on the same application is notified while a replay of this one is not.
     */
    infoRequestId: string;
    steps: number[];
    /** BR-217: the requested checklist (FMB_SKETCH, AADHAAR, ...). */
    items?: string[];
    message: string;
  };
  'counter_offer.received': {
    userId: string;
    listingId: string;
    /** BR-352: produce_listings.listing_number (LST-...), the listing as the farmer knows it. */
    listingNumber: string;
    /** BR-350: the new offer's counter_offers.id; each round is its own notification. */
    counterOfferId: string;
    offerPrice: string;
    originalPrice: string;
  };
  'counter_offer.expiring': {
    userId: string;
    listingId: string;
    /** BR-352: see counter_offer.received. */
    listingNumber: string;
    /** BR-350: the offer being reminded about; one reminder per offer. */
    counterOfferId: string;
    hoursRemaining: number;
  };
  'goods.received': {
    userId: string;
    grnNumber: string;
    produceName: string;
    quantityKg: number;
  };
  /**
   * BR-321: the farmer's delivery was received short of what the purchase order still expected.
   * The reason CODE only: the admin's free-text note never reaches the farmer.
   */
  'goods.receipt.short': {
    userId: string;
    grnNumber: string;
    produceName: string;
    /** kg string with 3 decimals, as computed by the server. */
    shortfallKg: string;
    /** Rendered as `reasonLabel` through notification_labels set SHORTFALL_REASON (BR-352). */
    reasonCode: string;
  };
  /** BR-335: both sides agreed. Never the delivery token: the farmer opens the listing to read it. */
  'listing.offer_accepted': { userId: string; listingId: string; produceName: string };
  'listing.token_expiring': { userId: string; listingId: string; produceName: string };
  'listing.token_expired': { userId: string; listingId: string; produceName: string };
  /** BR-335: the quality result; kg strings with 3 decimals, and the reason CODE only. */
  'listing.quality_passed': { userId: string; listingId: string; produceName: string; passedKg: string };
  'listing.quality_rejected': {
    userId: string;
    listingId: string;
    produceName: string;
    passedKg: string;
    rejectedKg: string;
    reasonCode: string;
  };
  /** BR-335.13: no price was agreed after the quality check, so the goods go back; the reason CODE only. */
  'listing.goods_returned': { userId: string; listingId: string; produceName: string; reasonCode: string };
  /**
   * Published when a payout becomes APPROVED (single approval at creation, the second approval,
   * or a bulk item). The money has NOT moved yet: the text says "approved, being processed"
   * (BR-351). The event name is kept so stored rows and dedupe keys stay valid.
   */
  'payout.released': {
    userId: string;
    payoutId: string;
    amount: string;
    reference: string;
  };
  /** BR-351: the payout actually became PAID (mark-paid BR-250, or the settlement poll BR-246). */
  'payout.paid': {
    userId: string;
    payoutId: string;
    amount: string;
    reference: string;
  };
  'payout.rejected': {
    userId: string;
    payoutId: string;
    amount: string;
    reference: string;
    reason: string;
  };
  'payout.intimated': {
    userId: string;
    payoutId: string;
    amount: string;
    reference: string;
    note: string;
    intimationId?: string;
  };
  'order.confirmed': {
    userId: string;
    orderId: string;
    orderNumber: string;
    totalAmount: string;
  };
  'order.dispatched': {
    userId: string;
    orderId: string;
    orderNumber: string;
  };
  'order.delivered': {
    userId: string;
    orderId: string;
    orderNumber: string;
  };
  /**
   * BR-163: who or what cancelled the order, as a code (rendered through notification_labels set
   * ORDER_CANCEL_SOURCE). Never the free-text cancellation reason: an admin's note is internal.
   */
  'order.cancelled': {
    userId: string;
    orderId: string;
    orderNumber: string;
    cancelledBy: OrderCancelSource;
  };
  'wallet.credited': {
    userId: string;
    amount: string;
    balance: string;
    reference: string;
  };
  /** BR-150h: the sender of a customer-to-customer transfer (in-app only). */
  'wallet.debited': {
    userId: string;
    amount: string;
    balance: string;
    reference: string;
  };
}

export type DomainEventName = keyof DomainEvents;

/** BR-163: the cancel sources an order.cancelled event can carry. */
export type OrderCancelSource = 'CUSTOMER' | 'ADMIN' | 'PAYMENT_EXPIRED' | 'STOCK_UNAVAILABLE';

export type EventHandler<E extends DomainEventName> = (
  payload: DomainEvents[E],
  eventName: E,
) => Promise<void> | void;

export interface EventBus {
  publish<E extends DomainEventName>(eventName: E, payload: DomainEvents[E]): Promise<void>;
  subscribe<E extends DomainEventName>(eventName: E, handler: EventHandler<E>): () => void;
  clear(): void;
}

type GenericEventHandler = (payload: unknown, eventName: DomainEventName) => Promise<void> | void;

class InProcessEventBus implements EventBus {
  private readonly handlers = new Map<DomainEventName, Set<GenericEventHandler>>();

  subscribe<E extends DomainEventName>(eventName: E, handler: EventHandler<E>): () => void {
    let set = this.handlers.get(eventName);
    if (!set) {
      set = new Set();
      this.handlers.set(eventName, set);
    }
    const genericHandler = handler as unknown as GenericEventHandler;
    set.add(genericHandler);
    return () => {
      set?.delete(genericHandler);
    };
  }

  /**
   * Publishes an event to all subscribers with fault isolation.
   * A failure in any subscriber is logged and never thrown to the caller.
   */
  async publish<E extends DomainEventName>(eventName: E, payload: DomainEvents[E]): Promise<void> {
    const set = this.handlers.get(eventName);
    if (!set || set.size === 0) {
      return;
    }

    const promises = Array.from(set).map(async (handler) => {
      try {
        await handler(payload, eventName);
      } catch (err) {
        logger.error(
          {
            err,
            eventName,
            payload,
          },
          'event handler failed (fault isolated — business transaction unaffected)',
        );
      }
    });

    await Promise.all(promises);
  }

  clear(): void {
    this.handlers.clear();
  }
}

export const eventBus: EventBus = new InProcessEventBus();
