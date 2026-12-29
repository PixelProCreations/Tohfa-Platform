export type NotificationTemplateCode =
  | 'FARMER_APP_APPROVED'
  | 'FARMER_APP_REJECTED'
  | 'FARMER_APP_INFO_REQUESTED'
  | 'COUNTER_OFFER_RECEIVED'
  | 'COUNTER_OFFER_EXPIRING'
  | 'GOODS_RECEIVED'
  | 'GOODS_RECEIPT_SHORT'
  | 'LISTING_OFFER_ACCEPTED'
  | 'LISTING_TOKEN_EXPIRING'
  | 'LISTING_TOKEN_EXPIRED'
  | 'LISTING_QUALITY_PASSED'
  | 'LISTING_QUALITY_REJECTED'
  | 'LISTING_GOODS_RETURNED'
  | 'PAYOUT_RELEASED'
  | 'PAYOUT_PAID'
  | 'PAYOUT_REJECTED'
  | 'PAYOUT_INTIMATED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED'
  | 'ORDER_CANCELLED'
  | 'WALLET_CREDITED'
  | 'WALLET_DEBITED';

export interface DeepLinkMapping {
  app: 'farmer-mobile' | 'customer-mobile';
  screen: string;
  url: string;
  params?: Record<string, string>;
}

export type DeepLinkResolver = (data: Record<string, unknown>) => DeepLinkMapping;

function goodsReceiptLink(data: Record<string, unknown>): DeepLinkMapping {
  const grnNumber = String(data['grnNumber'] ?? '');
  return {
    app: 'farmer-mobile',
    screen: 'MainTabs',
    url: `tohfa-farmer://app/main-tabs?tab=Listings&grn=${encodeURIComponent(grnNumber)}`,
    params: { tab: 'Listings', grnNumber },
  };
}

function payoutLink(data: Record<string, unknown>): DeepLinkMapping {
  const payoutId = String(data['payoutId'] ?? '');
  return {
    app: 'farmer-mobile',
    screen: 'MainTabs',
    url: `tohfa-farmer://app/main-tabs?tab=Wallet&payoutId=${encodeURIComponent(payoutId)}`,
    params: { tab: 'Wallet', payoutId },
  };
}

/** BR-335: the listings tab, where the farmer opens the listing named in `params`. */
const farmerListing: DeepLinkResolver = (data) => {
  const listingId = String(data['listingId'] ?? '');
  return {
    app: 'farmer-mobile',
    screen: 'MainTabs',
    url: `tohfa-farmer://app/main-tabs?tab=Listings&listingId=${encodeURIComponent(listingId)}`,
    params: { tab: 'Listings', listingId },
  };
};

/**
 * Table-driven registry of deep links for all notification template types.
 * Typed as Record<NotificationTemplateCode, ...> so any missing template code is a compile error.
 */
export const NOTIFICATION_DEEP_LINKS: Record<NotificationTemplateCode, DeepLinkResolver> = {
  LISTING_OFFER_ACCEPTED: farmerListing,
  LISTING_TOKEN_EXPIRING: farmerListing,
  LISTING_TOKEN_EXPIRED: farmerListing,
  LISTING_QUALITY_PASSED: farmerListing,
  LISTING_QUALITY_REJECTED: farmerListing,
  LISTING_GOODS_RETURNED: farmerListing,
  FARMER_APP_APPROVED: () => ({
    app: 'farmer-mobile',
    screen: 'ApplicationStatus',
    url: 'tohfa-farmer://app/application-status',
  }),
  FARMER_APP_REJECTED: () => ({
    app: 'farmer-mobile',
    screen: 'ApplicationStatus',
    url: 'tohfa-farmer://app/application-status',
  }),
  FARMER_APP_INFO_REQUESTED: () => ({
    app: 'farmer-mobile',
    screen: 'ApplicationStatus',
    url: 'tohfa-farmer://app/application-status',
  }),
  COUNTER_OFFER_RECEIVED: (data) => {
    const listingId = String(data['listingId'] ?? '');
    return {
      app: 'farmer-mobile',
      screen: 'CounterOffer',
      url: `tohfa-farmer://app/counter-offer?listingId=${encodeURIComponent(listingId)}`,
      params: { listingId },
    };
  },
  COUNTER_OFFER_EXPIRING: (data) => {
    const listingId = String(data['listingId'] ?? '');
    return {
      app: 'farmer-mobile',
      screen: 'CounterOffer',
      url: `tohfa-farmer://app/counter-offer?listingId=${encodeURIComponent(listingId)}`,
      params: { listingId },
    };
  },
  GOODS_RECEIVED: (data) => goodsReceiptLink(data),
  // BR-321: a delivery received short lands on the same farmer screen as a normal receipt.
  GOODS_RECEIPT_SHORT: (data) => goodsReceiptLink(data),
  PAYOUT_RELEASED: (data) => payoutLink(data),
  // BR-351: the paid notice opens the same payout as the approval notice.
  PAYOUT_PAID: (data) => payoutLink(data),
  PAYOUT_REJECTED: (data) => {
    const payoutId = String(data['payoutId'] ?? '');
    return {
      app: 'farmer-mobile',
      screen: 'MainTabs',
      url: `tohfa-farmer://app/main-tabs?tab=Wallet&payoutId=${encodeURIComponent(payoutId)}`,
      params: { tab: 'Wallet', payoutId },
    };
  },
  PAYOUT_INTIMATED: (data) => {
    const payoutId = String(data['payoutId'] ?? '');
    return {
      app: 'farmer-mobile',
      screen: 'MainTabs',
      url: `tohfa-farmer://app/main-tabs?tab=Wallet&payoutId=${encodeURIComponent(payoutId)}`,
      params: { tab: 'Wallet', payoutId },
    };
  },
  ORDER_CONFIRMED: (data) => {
    const orderId = String(data['orderId'] ?? '');
    return {
      app: 'customer-mobile',
      screen: 'OrderTracking',
      url: `tohfa-customer://app/order-tracking?orderId=${encodeURIComponent(orderId)}`,
      params: { orderId },
    };
  },
  ORDER_DISPATCHED: (data) => {
    const orderId = String(data['orderId'] ?? '');
    return {
      app: 'customer-mobile',
      screen: 'OrderTracking',
      url: `tohfa-customer://app/order-tracking?orderId=${encodeURIComponent(orderId)}`,
      params: { orderId },
    };
  },
  ORDER_DELIVERED: (data) => {
    const orderId = String(data['orderId'] ?? '');
    return {
      app: 'customer-mobile',
      screen: 'OrderHistory',
      url: `tohfa-customer://app/order-history?orderId=${encodeURIComponent(orderId)}`,
      params: { orderId },
    };
  },
  ORDER_CANCELLED: (data) => {
    const orderId = String(data['orderId'] ?? '');
    return {
      app: 'customer-mobile',
      screen: 'OrderHistory',
      url: `tohfa-customer://app/order-history?orderId=${encodeURIComponent(orderId)}`,
      params: { orderId },
    };
  },
  WALLET_CREDITED: () => ({
    app: 'customer-mobile',
    screen: 'Topup',
    url: 'tohfa-customer://app/topup',
  }),
  WALLET_DEBITED: () => ({
    app: 'customer-mobile',
    screen: 'Topup',
    url: 'tohfa-customer://app/topup',
  }),
};

export function resolveDeepLink(
  templateCode: string,
  data: Record<string, unknown> = {},
): DeepLinkMapping | null {
  const resolver = NOTIFICATION_DEEP_LINKS[templateCode as NotificationTemplateCode];
  if (!resolver) return null;
  return resolver(data);
}
