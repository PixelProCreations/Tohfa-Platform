/**
 * Item 2: Pay for an unpaid PENDING_PAYMENT order later from OrderHistoryScreen,
 * OrderTrackingScreen, and CheckoutScreen (BR-220, BR-222, BR-317, BR-330).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import RazorpayCheckout from 'react-native-razorpay';
import type { Money } from '@tohfa/shared-types';

vi.mock('react-native', async () => (await import('./helpers/rnMock')).rnMock());
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { t } from '../../../i18n/customer';
import { OrderHistoryScreen } from '../screens/OrderHistoryScreen';
import { OrderTrackingScreen } from '../screens/OrderTrackingScreen';
import { CheckoutScreen } from '../screens/CheckoutScreen';
import { checkoutDraftStore } from '../state/checkoutDraft';
import { orderIdempotencyKeys, type Order } from '../api/orders';
import { pendingOrderPaymentStore } from '../state/pendingOrderPayment';
import { flush, hasTestId, mockGet, newQueryClient, press, renderWith, textOf } from './helpers/harness';

const WH = 'w1';
const PAYMENT_OPEN = {
  gateway: 'RAZORPAY' as const,
  gatewayOrderId: 'order_rzp_later_1',
  razorpayKeyId: 'rzp_test_key',
  amount: '149.90' as Money,
  currency: 'INR' as const,
  expiresAt: '2099-01-01T00:15:00Z',
  status: 'OPEN' as const,
};
const PAYMENT_EXPIRED = { ...PAYMENT_OPEN, status: 'EXPIRED' as const };

const BASE_ORDER = {
  id: 'o-pending',
  orderNumber: 'TOH-2026-0000201',
  fulfillmentType: 'PICKUP',
  warehouseId: WH,
  itemCount: 1,
  thumbnails: [{ productName: 'Carrot', imageUrl: null }],
  totalAmount: '149.90',
  placedAt: '2026-11-20T05:00:00Z',
  subtotal: '138.00',
  items: [{ id: 'oi1', productId: 'p1', name: 'Carrot', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '69.00', lineTotal: '138.00' }],
  invoiceId: null,
};

const PENDING_OPEN = {
  ...BASE_ORDER,
  status: 'PENDING_PAYMENT',
  paymentStatus: 'PENDING',
  paymentMethod: 'UPI',
  payment: PAYMENT_OPEN,
} as unknown as Order;

const PENDING_EXPIRED = {
  ...PENDING_OPEN,
  payment: PAYMENT_EXPIRED,
} as unknown as Order;

const CONFIRMED = {
  ...BASE_ORDER,
  status: 'CONFIRMED',
  paymentStatus: 'PAID',
  paymentMethod: 'UPI',
  payment: null,
} as unknown as Order;

const CANCELLED = {
  ...BASE_ORDER,
  status: 'CANCELLED',
  paymentStatus: 'FAILED',
  paymentMethod: 'UPI',
  payment: null,
} as unknown as Order;

const COMMON = {
  '/pickup-points': { items: [{ id: WH, name: 'Ooty Market', address: 'Commercial Rd', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
  '/customers/me/addresses': { items: [] },
  '/catalog/home': { categories: [], featured: [] },
  '/wishlist': { items: [] },
  '/wallets/me': { id: 'w', balance: '0.00', status: 'ACTIVE' },
  '/cart': { id: 'c1', warehouseId: WH, status: 'ACTIVE', subtotal: '0.00', items: [], lockExpiresAt: null },
};

const sdkOpen = vi.mocked(RazorpayCheckout.open);
let qc: QueryClient;

beforeEach(() => {
  qc = newQueryClient();
  client.setAccessToken('token');
  orderIdempotencyKeys.reset();
  pendingOrderPaymentStore.resetMemory();
  checkoutDraftStore.reset();
  sdkOpen.mockReset();
});

afterEach(() => {
  client.setAccessToken(null);
  vi.restoreAllMocks();
});

describe('Pay for an unpaid order later', () => {
  it('OrderHistoryScreen shows Pay button only for PENDING_PAYMENT orders and opens Checkout with orderId', async () => {
    mockGet({
      '/orders': {
        items: [
          {
            id: 'o-pending',
            orderNumber: 'TOH-2026-0000201',
            status: 'PENDING_PAYMENT',
            fulfillmentType: 'PICKUP',
            warehouseId: WH,
            itemCount: 1,
            thumbnails: [{ productName: 'Carrot', imageUrl: null }],
            totalAmount: '149.90',
            paymentStatus: 'PENDING',
            placedAt: '2026-11-20T05:00:00Z',
          },
          {
            id: 'o-confirmed',
            orderNumber: 'TOH-2026-0000202',
            status: 'CONFIRMED',
            fulfillmentType: 'PICKUP',
            warehouseId: WH,
            itemCount: 1,
            thumbnails: [{ productName: 'Beetroot', imageUrl: null }],
            totalAmount: '99.00',
            paymentStatus: 'PAID',
            placedAt: '2026-11-20T04:00:00Z',
          },
          {
            id: 'o-cancelled',
            orderNumber: 'TOH-2026-0000203',
            status: 'CANCELLED',
            fulfillmentType: 'PICKUP',
            warehouseId: WH,
            itemCount: 1,
            thumbnails: [{ productName: 'Potato', imageUrl: null }],
            totalAmount: '80.00',
            paymentStatus: 'FAILED',
            placedAt: '2026-11-19T04:00:00Z',
          },
        ],
        page: { nextCursor: null, hasMore: false },
      },
    });
    const onNavigate = vi.fn();
    const root = await renderWith(qc, <OrderHistoryScreen onNavigate={onNavigate} />);

    expect(hasTestId(root, 'order-pay-o-pending')).toBe(true);
    expect(hasTestId(root, 'order-pay-o-confirmed')).toBe(false);
    expect(hasTestId(root, 'order-pay-o-cancelled')).toBe(false);

    await press(root, 'order-pay-o-pending');
    expect(onNavigate).toHaveBeenCalledWith('Checkout', { orderId: 'o-pending' });
  });

  it('OrderTrackingScreen shows Pay button for open PENDING_PAYMENT and navigates to Checkout with orderId', async () => {
    mockGet({
      ...COMMON,
      '/orders/o-pending/tracking': { orderId: 'o-pending', status: 'PENDING_PAYMENT', events: [] },
      '/orders/o-pending': PENDING_OPEN,
    });
    const onNavigate = vi.fn();
    const root = await renderWith(qc, <OrderTrackingScreen orderId="o-pending" onNavigate={onNavigate} />);

    expect(hasTestId(root, 'action-pay')).toBe(true);
    expect(hasTestId(root, 'order-payment-expired')).toBe(false);
    await press(root, 'action-pay');
    expect(onNavigate).toHaveBeenCalledWith('Checkout', { orderId: 'o-pending' });
  });

  it('OrderTrackingScreen shows expired notice and NO Pay button when payment is EXPIRED (BR-330)', async () => {
    mockGet({
      ...COMMON,
      '/orders/o-pending/tracking': { orderId: 'o-pending', status: 'PENDING_PAYMENT', events: [] },
      '/orders/o-pending': PENDING_EXPIRED,
    });
    const root = await renderWith(qc, <OrderTrackingScreen orderId="o-pending" onNavigate={vi.fn()} />);

    expect(hasTestId(root, 'action-pay')).toBe(false);
    expect(hasTestId(root, 'order-payment-expired')).toBe(true);
    expect(textOf(root)).toMatch(/expired/i);
  });

  it('CheckoutScreen resumes a PENDING_PAYMENT order by orderId without a cart draft and never creates a second order', async () => {
    let serverOrder: Order = PENDING_OPEN;
    mockGet({
      ...COMMON,
      '/orders/o-pending': () => serverOrder,
    });
    sdkOpen.mockResolvedValueOnce({
      razorpay_payment_id: 'pay_later_1',
      razorpay_order_id: 'order_rzp_later_1',
      razorpay_signature: 'sig_later_1',
    });
    const postSpy = vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/orders/o-pending/payment/verify') {
        serverOrder = CONFIRMED;
        return CONFIRMED as never;
      }
      throw new Error(`Unexpected POST ${path}`);
    });

    const root = await renderWith(qc, <CheckoutScreen onNavigate={vi.fn()} params={{ orderId: 'o-pending' }} />);
    expect(hasTestId(root, 'checkout-no-draft')).toBe(false);
    expect(hasTestId(root, 'checkout-payment-retryable')).toBe(true);
    expect(hasTestId(root, 'checkout-retry-payment')).toBe(true);

    await press(root, 'checkout-retry-payment');
    await flush();

    // Must reuse existing gatewayOrderId and never call POST /orders or POST /orders/quote.
    expect(postSpy.mock.calls.filter((c) => c[0] === '/orders')).toHaveLength(0);
    expect(postSpy.mock.calls.filter((c) => c[0] === '/orders/quote')).toHaveLength(0);
    expect(sdkOpen).toHaveBeenCalledWith(expect.objectContaining({ order_id: 'order_rzp_later_1', amount: 14990, method: 'upi' }));
    expect(hasTestId(root, 'order-success')).toBe(true);
    expect(textOf(root)).toContain('TOH-2026-0000201');
  });

  it('CheckoutScreen shows expired notice with no Pay button when resuming an expired or cancelled order', async () => {
    for (const stale of [PENDING_EXPIRED, CANCELLED]) {
      const localQc = newQueryClient();
      mockGet({
        ...COMMON,
        '/orders/o-pending': stale,
      });
      const root = await renderWith(localQc, <CheckoutScreen onNavigate={vi.fn()} params={{ orderId: 'o-pending' }} />);
      expect(hasTestId(root, 'checkout-payment-closed')).toBe(true);
      expect(hasTestId(root, 'checkout-retry-payment')).toBe(false);
      expect(textOf(root)).toContain(t('customer.checkout.screen.pay.paymentExpired'));
      expect(sdkOpen).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });
});
