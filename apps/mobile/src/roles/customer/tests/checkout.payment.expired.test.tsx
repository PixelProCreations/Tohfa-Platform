/**
 * BR-330: the payment page expires WITH the order. Once the order is cancelled / closed or its stock
 * was moved, the server closes the payment attempt (verify and the order read say so); the app must
 * stop at once: never open the Razorpay sheet again, show the "payment expired" notice and offer a
 * way back to the order. A stale page (app left in the background, sheet closed and reopened later)
 * is re-checked against the server before the sheet opens and when the app returns to the foreground.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import RazorpayCheckout from 'react-native-razorpay';
import type { Money } from '@tohfa/shared-types';

// AppState is part of this mock (the shared rnMock has none): `foreground.fire()` plays "app came back".
const foreground = vi.hoisted(() => ({
  listeners: [] as Array<(state: string) => void>,
  fire(state: string = 'active') {
    for (const l of [...foreground.listeners]) l(state);
  },
}));
vi.mock('react-native', async () => ({
  ...(await (await import('./helpers/rnMock')).rnMock()),
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, cb: (state: string) => void) => {
      foreground.listeners.push(cb);
      return { remove: () => { foreground.listeners = foreground.listeners.filter((l) => l !== cb); } };
    },
  },
}));
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { t } from '../../../i18n/customer';
import { CheckoutScreen } from '../screens/CheckoutScreen';
import { checkoutDraftStore } from '../state/checkoutDraft';
import { orderIdempotencyKeys, type Order } from '../api/orders';
import { outcomeForOrder, payPendingOrder, startOrderPayment, type OrderPaymentDeps } from '../api/orderPayment';
import { pendingOrderPaymentStore } from '../state/pendingOrderPayment';
import { byTestId, flush, hasTestId, mockGet, newQueryClient, press, problem, renderWith, textOf } from './helpers/harness';

const WH = 'w1';
const PAYMENT = {
  gateway: 'RAZORPAY' as const,
  gatewayOrderId: 'order_rzp_1',
  razorpayKeyId: 'rzp_test_key',
  amount: '149.90' as Money,
  currency: 'INR' as const,
  expiresAt: '2099-01-01T00:15:00Z',
  status: 'OPEN' as const,
};
const BASE_ORDER = {
  id: 'o-uuid',
  orderNumber: 'TOH-2026-0000042',
  fulfillmentType: 'PICKUP',
  warehouseId: WH,
  itemCount: 1,
  totalAmount: '149.90',
  placedAt: '2026-11-20T05:00:00Z',
  subtotal: '138.00',
  items: [{ id: 'oi1', productId: 'p1', name: 'Carrot', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '69.00', lineTotal: '138.00' }],
};
const PENDING = { ...BASE_ORDER, status: 'PENDING_PAYMENT', paymentStatus: 'PENDING', paymentMethod: 'UPI', payment: PAYMENT } as unknown as Order;
// Stock moved by a warehouse reassignment: still PENDING_PAYMENT, but the payment attempt is closed.
const PENDING_EXPIRED = { ...PENDING, payment: { ...PAYMENT, status: 'EXPIRED' } } as unknown as Order;
const CANCELLED = { ...BASE_ORDER, status: 'CANCELLED', paymentStatus: 'PENDING', paymentMethod: 'UPI', payment: null } as unknown as Order;
const CONFIRMED = { ...BASE_ORDER, status: 'CONFIRMED', paymentStatus: 'PAID', paymentMethod: 'UPI', payment: null } as unknown as Order;

const EXPIRED_TEXT = t('customer.checkout.screen.pay.paymentExpired');

describe('BR-330: the app never pays an expired payment (api)', () => {
  let clock = 0;
  const deps = (over: Partial<OrderPaymentDeps> = {}): Partial<OrderPaymentDeps> => ({
    placeOrder: vi.fn().mockResolvedValue(PENDING),
    verifyOrderPayment: vi.fn().mockResolvedValue(CONFIRMED),
    fetchOrder: vi.fn().mockResolvedValue(PENDING),
    openCheckout: vi.fn().mockResolvedValue({ status: 'success', paymentId: 'pay_1', orderId: 'order_rzp_1', signature: 'sig_1' }),
    sleep: vi.fn(async (ms: number) => {
      clock += ms;
    }),
    now: () => clock,
    pollIntervalMs: 2000,
    pollTimeoutMs: 10000,
    ...over,
  });
  beforeEach(() => {
    clock = 0;
    orderIdempotencyKeys.reset();
    pendingOrderPaymentStore.resetMemory();
  });

  it('BR-330: outcomeForOrder maps a PENDING_PAYMENT order whose payment block is EXPIRED to `expired`; an OPEN one stays awaiting', () => {
    expect(outcomeForOrder(PENDING_EXPIRED)).toEqual({ status: 'expired', order: PENDING_EXPIRED });
    expect(outcomeForOrder(PENDING)).toBeNull();
    // A server that predates `payment.status` (field absent) is treated as open.
    const legacy = { ...PENDING, payment: { ...PAYMENT, status: undefined } } as unknown as Order;
    expect(outcomeForOrder(legacy)).toBeNull();
  });

  it('BR-330: retrying an order whose payment block already says EXPIRED never opens the sheet and never calls verify', async () => {
    const d = deps();
    const out = await payPendingOrder(PENDING_EXPIRED, {}, d);
    expect(out.status).toBe('expired');
    expect(d.openCheckout).not.toHaveBeenCalled();
    expect(d.verifyOrderPayment).not.toHaveBeenCalled();
  });

  it('BR-330: before reopening the sheet the status is re-read; an order cancelled or moved meanwhile is `expired`, the sheet stays closed', async () => {
    for (const fresh of [CANCELLED, PENDING_EXPIRED]) {
      const d = deps({ fetchOrder: vi.fn().mockResolvedValue(fresh) });
      const out = await payPendingOrder(PENDING, {}, d);
      expect(out.status).toBe('expired');
      expect(d.fetchOrder).toHaveBeenCalledWith('o-uuid');
      expect(d.openCheckout).not.toHaveBeenCalled();
    }
  });

  it('BR-330: the re-read order that is still open does open the sheet (once), using the FRESH gateway block', async () => {
    const fresh = { ...PENDING, payment: { ...PAYMENT, gatewayOrderId: 'order_rzp_fresh' } } as unknown as Order;
    const d = deps({ fetchOrder: vi.fn().mockResolvedValueOnce(fresh).mockResolvedValue(CONFIRMED) });
    const out = await payPendingOrder(PENDING, {}, d);
    expect(out.status).toBe('confirmed');
    expect(d.openCheckout).toHaveBeenCalledTimes(1);
    expect(d.openCheckout).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'order_rzp_fresh' }));
  });

  it('BR-330: a transient failure of that re-read does not block payment (verify is the authority), but a 404 is expired', async () => {
    const flaky = deps({ fetchOrder: vi.fn().mockRejectedValueOnce(new client.NetworkError(new Error('x'))).mockResolvedValue(CONFIRMED) });
    expect((await payPendingOrder(PENDING, {}, flaky)).status).toBe('confirmed');
    const gone = deps({ fetchOrder: vi.fn().mockRejectedValue(problem(404, 'NOT_FOUND')) });
    expect((await payPendingOrder(PENDING, {}, gone)).status).toBe('expired');
    expect(gone.openCheckout).not.toHaveBeenCalled();
  });

  it('BR-330: a payment closed WHILE the sheet is open: verify 409 ORDER_PAYMENT_EXPIRED is `expired`, no further polling', async () => {
    const d = deps({ verifyOrderPayment: vi.fn().mockRejectedValue(problem(409, 'ORDER_PAYMENT_EXPIRED')) });
    const out = await startOrderPayment({ checkout: { fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: WH, paymentMethod: 'UPI' } }, d);
    expect(out.status).toBe('expired');
    expect(d.fetchOrder).not.toHaveBeenCalled();
    expect(pendingOrderPaymentStore.get().pending).toBeNull();
  });

  it('BR-330: polling after a 202 stops with `expired` when the payment block turns EXPIRED while the order is still PENDING_PAYMENT', async () => {
    const d = deps({
      verifyOrderPayment: vi.fn().mockResolvedValue({ code: 'PAYMENT_PENDING' }),
      fetchOrder: vi.fn().mockResolvedValueOnce(PENDING).mockResolvedValue(PENDING_EXPIRED),
    });
    const out = await startOrderPayment({ checkout: { fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: WH, paymentMethod: 'UPI' } }, d);
    expect(out.status).toBe('expired');
  });
});

describe('BR-330: CheckoutScreen shows the expired state and never reopens the gateway', () => {
  const QUOTE = {
    fulfillmentType: 'PICKUP', warehouseId: WH, cartId: 'c1', cartStatus: 'LOCKED', lockExpiresAt: '2099-01-01T00:00:00Z', lockExpired: false,
    lines: [{ id: 'l1', productId: 'p1', name: 'Carrot', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '69.00', lineTotal: '138.00' }],
    itemCount: 1, subtotal: '138.00', deliveryFee: '0.00', handlingFee: '5.00', gstRateBasisPoints: 500, gstAmount: '6.90', discount: '0.00',
    totalAmount: '149.90', freeDeliveryThreshold: '500.00', walletBalance: '200.00', walletSufficient: true, shortfall: '0.00', slot: null,
  };
  const CART = { id: 'c1', warehouseId: WH, status: 'LOCKED', subtotal: '138.00', items: [], lockExpiresAt: null };
  const sdkOpen = vi.mocked(RazorpayCheckout.open);
  let qc: QueryClient;

  function routesWith(orderGet: unknown) {
    mockGet({
      '/wallets/me': { id: 'w', balance: '200.00', status: 'ACTIVE' },
      '/cart': CART,
      '/pickup-points': { items: [{ id: WH, name: 'Coonoor Market', address: 'Bedford', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
      '/customers/me/addresses': { items: [] },
      '/orders/o-uuid': orderGet,
    });
  }
  const post = () =>
    vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/orders/quote') return QUOTE as never;
      if (path === '/orders') return PENDING as never;
      throw new Error(`unexpected ${path}`);
    });

  beforeEach(() => {
    qc = newQueryClient();
    client.setAccessToken('token');
    orderIdempotencyKeys.reset();
    pendingOrderPaymentStore.resetMemory();
    checkoutDraftStore.reset();
    checkoutDraftStore.setDraft({ fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: WH });
    sdkOpen.mockReset();
    foreground.listeners = [];
    routesWith(PENDING);
  });
  afterEach(() => {
    client.setAccessToken(null);
    vi.restoreAllMocks();
  });

  /** UPI checkout whose Razorpay sheet is closed by the customer: the screen shows Retry payment. */
  async function toRetryable(onNavigate = vi.fn()) {
    sdkOpen.mockRejectedValue({ code: 0, description: 'Payment Cancelled' });
    post();
    const root = await renderWith(qc, <CheckoutScreen onNavigate={onNavigate} />);
    await press(root, 'upi-method');
    await press(root, 'checkout-proceed');
    expect(hasTestId(root, 'checkout-payment-retryable')).toBe(true);
    expect(sdkOpen).toHaveBeenCalledTimes(1);
    return root;
  }

  it('BR-330: Retry payment after the order was cancelled shows the expired message with a way back to the order; the sheet is not reopened', async () => {
    const onNavigate = vi.fn();
    const root = await toRetryable(onNavigate);
    routesWith(CANCELLED);
    await press(root, 'checkout-retry-payment');
    expect(sdkOpen).toHaveBeenCalledTimes(1);
    expect(hasTestId(root, 'checkout-payment-closed')).toBe(true);
    expect(textOf(root)).toContain(EXPIRED_TEXT);
    expect(EXPIRED_TEXT).toMatch(/expired/i);
    expect(hasTestId(root, 'checkout-retry-payment')).toBe(false);
    await press(root, 'checkout-view-expired-order');
    expect(onNavigate).toHaveBeenCalledWith('OrderTracking', { orderId: 'o-uuid' });
  });

  it('BR-330: Retry payment when the stock was moved (order PENDING_PAYMENT, payment EXPIRED) is the same expired state', async () => {
    const root = await toRetryable();
    routesWith(PENDING_EXPIRED);
    await press(root, 'checkout-retry-payment');
    expect(sdkOpen).toHaveBeenCalledTimes(1);
    expect(hasTestId(root, 'checkout-payment-closed')).toBe(true);
    expect(textOf(root)).toContain(EXPIRED_TEXT);
  });

  it('BR-330: returning to the foreground re-checks the order: a payment that expired meanwhile replaces Retry payment with the expired notice', async () => {
    const root = await toRetryable();
    expect(foreground.listeners.length).toBeGreaterThan(0);
    routesWith(PENDING_EXPIRED);
    const { act } = await import('react-test-renderer');
    await act(async () => {
      foreground.fire('active');
    });
    await flush();
    expect(hasTestId(root, 'checkout-payment-closed')).toBe(true);
    expect(textOf(root)).toContain(EXPIRED_TEXT);
    expect(sdkOpen).toHaveBeenCalledTimes(1);
  });

  it('BR-330: coming back to the foreground with the payment still open leaves Retry payment in place; going to the background does nothing', async () => {
    const root = await toRetryable();
    const get = vi.spyOn(client.api, 'get');
    const before = get.mock.calls.length;
    const { act } = await import('react-test-renderer');
    await act(async () => {
      foreground.fire('background');
    });
    await flush();
    expect(get.mock.calls.length).toBe(before);
    await act(async () => {
      foreground.fire('active');
    });
    await flush();
    expect(hasTestId(root, 'checkout-payment-retryable')).toBe(true);
    expect(byTestId(root, 'checkout-retry-payment')).toBeTruthy();
  });

  it('BR-330: verify 409 ORDER_PAYMENT_EXPIRED while paying shows the expired notice (not a generic failure)', async () => {
    sdkOpen.mockResolvedValueOnce({ razorpay_payment_id: 'pay_1', razorpay_order_id: 'order_rzp_1', razorpay_signature: 'sig_1' });
    vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/orders/quote') return QUOTE as never;
      if (path === '/orders') return PENDING as never;
      if (path === '/orders/o-uuid/payment/verify') throw problem(409, 'ORDER_PAYMENT_EXPIRED');
      throw new Error(`unexpected ${path}`);
    });
    const root = await renderWith(qc, <CheckoutScreen onNavigate={vi.fn()} />);
    await press(root, 'upi-method');
    await press(root, 'checkout-proceed');
    expect(hasTestId(root, 'order-success')).toBe(false);
    expect(hasTestId(root, 'checkout-payment-closed')).toBe(true);
    expect(textOf(root)).toContain(EXPIRED_TEXT);
  });
});
