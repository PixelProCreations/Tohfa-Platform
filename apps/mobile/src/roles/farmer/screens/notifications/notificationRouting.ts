/**
 * Which tab, icon and tap target a farmer notification gets.
 *
 * Why the payload shape and not the text: GET /v1/notifications `data` is the
 * raw domain-event payload (apps/api/src/events/bus.ts) with no event name in
 * it (live check D-06). The old screen matched English words in the title, so
 * every Tamil item fell into Reminders. Each farmer event has a distinct set of
 * keys, so the event is inferred from those keys; an explicit
 * `eventName`/`event`/`templateCode` is honoured first, so nothing changes here
 * when the server starts sending one.
 *
 * Tap targets follow apps/api/src/modules/notifications/push/deepLinks.ts,
 * limited to screens the farmer's hand-rolled router actually has. Pure: no React.
 */

export type FarmerNotificationEvent =
  | 'farmer.application.approved'
  | 'farmer.application.rejected'
  | 'farmer.application.info_requested'
  | 'counter_offer.received'
  | 'counter_offer.expiring'
  | 'goods.received'
  | 'goods.receipt.short'
  | 'payout.released'
  /** Same payload as payout.released; told apart only by an explicit event name. */
  | 'payout.paid'
  | 'payout.rejected'
  | 'payout.intimated'
  | 'wallet.credited'
  | 'wallet.debited'
  /** wallet.credited and wallet.debited have identical payloads; without an event name the direction is unknown. */
  | 'wallet';

export type FarmerNotificationTab = 'reminders' | 'approvals' | 'alerts' | 'success';

type Data = Record<string, unknown> | null | undefined;

const KNOWN_EVENTS: readonly FarmerNotificationEvent[] = [
  'farmer.application.approved',
  'farmer.application.rejected',
  'farmer.application.info_requested',
  'counter_offer.received',
  'counter_offer.expiring',
  'goods.received',
  'goods.receipt.short',
  'payout.released',
  'payout.paid',
  'payout.rejected',
  'payout.intimated',
  'wallet.credited',
  'wallet.debited',
];

/** Template code -> event (FARMER_APP_APPROVED is the code of farmer.application.approved). */
const TEMPLATE_EVENTS: Record<string, FarmerNotificationEvent> = {
  FARMER_APP_APPROVED: 'farmer.application.approved',
  FARMER_APP_REJECTED: 'farmer.application.rejected',
  FARMER_APP_INFO_REQUESTED: 'farmer.application.info_requested',
  COUNTER_OFFER_RECEIVED: 'counter_offer.received',
  COUNTER_OFFER_EXPIRING: 'counter_offer.expiring',
  GOODS_RECEIVED: 'goods.received',
  GOODS_RECEIPT_SHORT: 'goods.receipt.short',
  PAYOUT_RELEASED: 'payout.released',
  PAYOUT_PAID: 'payout.paid',
  PAYOUT_REJECTED: 'payout.rejected',
  PAYOUT_INTIMATED: 'payout.intimated',
  WALLET_CREDITED: 'wallet.credited',
  WALLET_DEBITED: 'wallet.debited',
};

function has(data: Data, key: string): boolean {
  const v = data?.[key];
  return v !== undefined && v !== null && v !== '';
}

function str(data: Data, key: string): string | null {
  const v = data?.[key];
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

function explicitEvent(data: Data): FarmerNotificationEvent | null {
  for (const key of ['eventName', 'event', 'templateCode', 'type']) {
    const raw = str(data, key);
    if (raw === null) continue;
    const template = TEMPLATE_EVENTS[raw.toUpperCase()];
    if (template !== undefined) return template;
    const lower = raw.toLowerCase();
    const known = KNOWN_EVENTS.find((e) => e === lower);
    if (known !== undefined) return known;
  }
  return null;
}

/** The farmer event a notification came from, or null when it is not one we know. */
export function farmerNotificationEvent(data: Data): FarmerNotificationEvent | null {
  const explicit = explicitEvent(data);
  if (explicit !== null) return explicit;

  if (has(data, 'listingId') || has(data, 'counterOfferId')) {
    return has(data, 'hoursRemaining') ? 'counter_offer.expiring' : 'counter_offer.received';
  }
  if (has(data, 'grnNumber')) {
    return has(data, 'shortfallKg') || has(data, 'reasonCode') ? 'goods.receipt.short' : 'goods.received';
  }
  if (has(data, 'payoutId')) {
    if (has(data, 'reason')) return 'payout.rejected';
    if (has(data, 'intimationId') || has(data, 'note')) return 'payout.intimated';
    return 'payout.released';
  }
  if (has(data, 'applicationId')) {
    if (has(data, 'tohfaFarmerId')) return 'farmer.application.approved';
    if (has(data, 'infoRequestId') || has(data, 'steps') || has(data, 'message')) {
      return 'farmer.application.info_requested';
    }
    if (has(data, 'reason')) return 'farmer.application.rejected';
    return null;
  }
  if (has(data, 'balance') && has(data, 'amount')) return 'wallet';
  return null;
}

const TAB_BY_EVENT: Record<FarmerNotificationEvent, FarmerNotificationTab> = {
  'farmer.application.approved': 'success',
  'farmer.application.rejected': 'alerts',
  'farmer.application.info_requested': 'reminders',
  // Needs the farmer's accept / reject / counter.
  'counter_offer.received': 'approvals',
  // A nudge about an offer that is still open.
  'counter_offer.expiring': 'reminders',
  'goods.received': 'success',
  'goods.receipt.short': 'alerts',
  'payout.released': 'success',
  'payout.paid': 'success',
  'payout.rejected': 'alerts',
  'payout.intimated': 'reminders',
  'wallet.credited': 'success',
  'wallet.debited': 'success',
  wallet: 'success',
};

/** The tab an item belongs to; null = shown under All only. */
export function farmerNotificationTab(event: FarmerNotificationEvent | null): FarmerNotificationTab | null {
  return event === null ? null : TAB_BY_EVENT[event];
}

export type FarmerNotificationIcon = 'cart' | 'warning' | 'check' | 'calendar' | 'clipboard';

/** Icon per event, so a Tamil and an English item look the same. */
export function farmerNotificationIcon(event: FarmerNotificationEvent | null): FarmerNotificationIcon {
  switch (farmerNotificationTab(event)) {
    case 'approvals':
      return 'cart';
    case 'alerts':
      return 'warning';
    case 'success':
      return event === 'farmer.application.approved' ? 'clipboard' : 'check';
    default:
      return 'calendar';
  }
}

/** Whether the card shows the "Review offer" action. */
export function farmerNotificationHasOfferAction(event: FarmerNotificationEvent | null): boolean {
  return event === 'counter_offer.received' || event === 'counter_offer.expiring';
}

export type FarmerNotificationTarget =
  | { screen: 'CounterOffer'; params: { listingId: string } }
  | { screen: 'MainTabs'; tab: 'Listings' }
  | { screen: 'PayoutHistory' }
  | { screen: 'Wallet' }
  | { screen: 'ApplicationStatus'; params: { applicationId: string; fromNotification: true } };

/**
 * Where a tap goes. null = only mark it read. Not mapped (no matching farmer
 * screen): a single payout (PayoutDetail needs the whole payout row, not just
 * its id) and a single GRN (the farmer app has no GRN screen), so those open the
 * list they live in. Application approved has no target: the recipient is
 * already signed in to the approved account, and the status screen is a
 * pre-login screen.
 */
export function farmerNotificationTarget(
  event: FarmerNotificationEvent | null,
  data: Data,
): FarmerNotificationTarget | null {
  switch (event) {
    case 'counter_offer.received':
    case 'counter_offer.expiring': {
      const listingId = str(data, 'listingId');
      return listingId === null ? { screen: 'MainTabs', tab: 'Listings' } : { screen: 'CounterOffer', params: { listingId } };
    }
    case 'goods.received':
    case 'goods.receipt.short':
      return { screen: 'MainTabs', tab: 'Listings' };
    case 'payout.released':
    case 'payout.paid':
    case 'payout.rejected':
    case 'payout.intimated':
      return { screen: 'PayoutHistory' };
    case 'wallet.credited':
    case 'wallet.debited':
    case 'wallet':
      return { screen: 'Wallet' };
    case 'farmer.application.rejected':
    case 'farmer.application.info_requested': {
      const applicationId = str(data, 'applicationId');
      return applicationId === null
        ? null
        : { screen: 'ApplicationStatus', params: { applicationId, fromNotification: true } };
    }
    default:
      return null;
  }
}
