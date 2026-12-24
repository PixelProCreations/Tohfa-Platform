/**
 * D-06 / D-05 / D-xx (docs/test-cases/results/notifications-live-check.md):
 * the farmer Notifications screen must put each item in its tab, pick its icon
 * and choose its tap target from the event the item came from, never from the
 * English title text (Tamil items all fell into Reminders).
 *
 * GET /v1/notifications `data` is the raw domain-event payload
 * (apps/api/src/events/bus.ts); it carries no event name today, so the event is
 * inferred from the payload's keys, with an explicit `eventName` honoured first.
 */
import { describe, expect, it } from 'vitest';
import {
  farmerNotificationEvent,
  farmerNotificationTab,
  farmerNotificationTarget,
  type FarmerNotificationEvent,
} from '../screens/notifications/notificationRouting';

const U = { userId: 'u-1' };

/** Real payload shapes, as seen on F-OK via GET /v1/notifications. */
const PAYLOADS: ReadonlyArray<[FarmerNotificationEvent, Record<string, unknown>]> = [
  ['farmer.application.approved', { ...U, applicationId: 'app-1', tohfaFarmerId: 'TOHFA-F-2026-0007' }],
  ['farmer.application.rejected', { ...U, applicationId: 'app-1', reason: 'DOCUMENTS_INVALID' }],
  [
    'farmer.application.info_requested',
    { ...U, applicationId: 'app-1', infoRequestId: 'ir-1', steps: [4], items: ['AADHAAR'], message: 'clearer copy' },
  ],
  ['counter_offer.received', { ...U, listingId: 'l-1', counterOfferId: 'co-1', offerPrice: '26.00', originalPrice: '30.00' }],
  ['counter_offer.expiring', { ...U, listingId: 'l-1', counterOfferId: 'co-1', hoursRemaining: 3 }],
  ['goods.received', { ...U, grnNumber: 'GRN-2026-000022', produceName: 'Cabbage', quantityKg: 35 }],
  [
    'goods.receipt.short',
    { ...U, grnNumber: 'GRN-2026-000022', produceName: 'Cabbage', shortfallKg: '5.000', reasonCode: 'TRANSIT_LOSS' },
  ],
  ['payout.released', { ...U, payoutId: 'p-1', amount: '500.00', reference: 'PO-2026-000001' }],
  ['payout.rejected', { ...U, payoutId: 'p-1', amount: '500.00', reference: 'PO-2026-000001', reason: 'x' }],
  [
    'payout.intimated',
    { ...U, payoutId: 'p-1', amount: '500.00', reference: 'PO-2026-000001', note: 'n', intimationId: 'i-1' },
  ],
  ['wallet', { ...U, amount: '150.00', balance: '3198.00', reference: 'tr-1' }],
];

describe('farmerNotificationEvent: event from the payload shape', () => {
  it.each(PAYLOADS)('%s', (event, data) => {
    expect(farmerNotificationEvent(data)).toBe(event);
  });

  it('a pre-BR-319 counter-offer row without counterOfferId is still a counter offer', () => {
    expect(farmerNotificationEvent({ ...U, listingId: 'l-1', offerPrice: '35.00', originalPrice: '40.00' })).toBe(
      'counter_offer.received',
    );
  });

  it('an explicit eventName (if the server adds one) wins over the shape', () => {
    expect(farmerNotificationEvent({ eventName: 'wallet.debited', amount: '1.00', balance: '2.00' })).toBe('wallet.debited');
    expect(farmerNotificationEvent({ eventName: 'COUNTER_OFFER_EXPIRING', listingId: 'l-1', offerPrice: '1' })).toBe(
      'counter_offer.expiring',
    );
  });

  it('an unknown payload is null', () => {
    expect(farmerNotificationEvent({ ...U })).toBeNull();
    expect(farmerNotificationEvent(undefined)).toBeNull();
  });
});

describe('farmerNotificationTab: every implemented farmer event -> tab', () => {
  const TABLE: ReadonlyArray<[FarmerNotificationEvent | null, string | null]> = [
    ['farmer.application.approved', 'success'],
    ['farmer.application.rejected', 'alerts'],
    ['farmer.application.info_requested', 'reminders'],
    ['counter_offer.received', 'approvals'],
    ['counter_offer.expiring', 'reminders'],
    ['goods.received', 'success'],
    ['goods.receipt.short', 'alerts'],
    ['payout.released', 'success'],
    ['payout.paid', 'success'],
    ['payout.rejected', 'alerts'],
    ['payout.intimated', 'reminders'],
    ['wallet.credited', 'success'],
    ['wallet.debited', 'success'],
    ['wallet', 'success'],
    [null, null],
  ];
  it.each(TABLE)('%s -> %s', (event, tab) => {
    expect(farmerNotificationTab(event)).toBe(tab);
  });

  it('D-06: a Tamil item lands in the same tab as its English twin (no text matching)', () => {
    const data = { ...U, listingId: 'l-1', offerPrice: '35.00', originalPrice: '40.00' };
    expect(farmerNotificationTab(farmerNotificationEvent(data))).toBe('approvals');
  });
});

describe('farmerNotificationTarget: tap -> screen in the farmer router', () => {
  it('counter offers open the Counter-Offer screen for that listing', () => {
    expect(farmerNotificationTarget('counter_offer.received', { listingId: 'l-1' })).toEqual({
      screen: 'CounterOffer',
      params: { listingId: 'l-1' },
    });
    expect(farmerNotificationTarget('counter_offer.expiring', { listingId: 'l-2' })).toEqual({
      screen: 'CounterOffer',
      params: { listingId: 'l-2' },
    });
  });

  it('a counter offer with no listing id opens the Listings tab', () => {
    expect(farmerNotificationTarget('counter_offer.received', {})).toEqual({ screen: 'MainTabs', tab: 'Listings' });
  });

  it('goods received / short open the Listings tab (deepLinks.ts GOODS_RECEIVED)', () => {
    expect(farmerNotificationTarget('goods.received', { grnNumber: 'G' })).toEqual({ screen: 'MainTabs', tab: 'Listings' });
    expect(farmerNotificationTarget('goods.receipt.short', { grnNumber: 'G' })).toEqual({
      screen: 'MainTabs',
      tab: 'Listings',
    });
  });

  it('payouts open Payout History; wallet events open the Wallet', () => {
    for (const e of ['payout.released', 'payout.paid', 'payout.rejected', 'payout.intimated'] as const) {
      expect(farmerNotificationTarget(e, { payoutId: 'p' })).toEqual({ screen: 'PayoutHistory' });
    }
    for (const e of ['wallet.credited', 'wallet.debited', 'wallet'] as const) {
      expect(farmerNotificationTarget(e, {})).toEqual({ screen: 'Wallet' });
    }
  });

  it('application events open Application Status for that application', () => {
    for (const e of ['farmer.application.rejected', 'farmer.application.info_requested'] as const) {
      expect(farmerNotificationTarget(e, { applicationId: 'app-1' })).toEqual({
        screen: 'ApplicationStatus',
        params: { applicationId: 'app-1', fromNotification: true },
      });
    }
  });

  it('application approved has no target: the farmer is already signed in to the approved account', () => {
    expect(farmerNotificationTarget('farmer.application.approved', { applicationId: 'app-1' })).toBeNull();
  });

  it('unknown events and an application event without an id stay put', () => {
    expect(farmerNotificationTarget(null, {})).toBeNull();
    expect(farmerNotificationTarget('farmer.application.rejected', {})).toBeNull();
  });
});
