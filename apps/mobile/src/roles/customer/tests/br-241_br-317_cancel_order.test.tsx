/**
 * Item 1: Cancel an order from OrderTrackingScreen (BR-241, BR-317, cancelOwnOrder).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';

vi.mock('react-native', async () => (await import('./helpers/rnMock')).rnMock());
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { orderQueryKeys } from '../api/orders';
import { cancelOrderIdempotencyKeys } from '../api/orderPayment';
import { OrderTrackingScreen } from '../screens/OrderTrackingScreen';
import { flush, hasTestId, mockGet, newQueryClient, press, renderWith, textOf } from './helpers/harness';

const BASE_ORDER = {
  id: 'o1',
  orderNumber: 'TOH-2026-0000101',
  status: 'CONFIRMED',
  fulfillmentType: 'DELIVERY',
  warehouseId: 'w1',
  itemCount: 1,
  thumbnails: [{ productName: 'Carrot', imageUrl: null }],
  totalAmount: '149.90',
  paymentStatus: 'PAID',
  paymentMethod: 'WALLET',
  paymentMethodLabel: 'Wallet',
  deliveryDate: '2026-11-19',
  placedAt: '2026-11-18T04:00:00Z',
  items: [{ id: 'oi1', productId: 'p1', name: 'Carrot', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '69.00', lineTotal: '138.00' }],
  subtotal: '138.00',
  deliveryFee: '0.00',
  handlingFee: '5.00',
  gstAmount: '6.90',
  deliverySlot: 'MORNING_8_12',
  deliveryAddressId: 'a1',
  invoiceId: null,
};

const COMMON = {
  '/pickup-points': { items: [{ id: 'w1', name: 'Ooty Market', address: 'Commercial Rd', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
  '/customers/me/addresses': { items: [{ id: 'a1', label: 'HOME', line1: '12 Hill Rd', line2: null, city: 'Ooty', state: 'TN', pincode: '643001', contactPhone: '9876543210', isDefault: true }] },
  '/catalog/home': { categories: [], featured: [] },
  '/wishlist': { items: [] },
};

let qc: QueryClient;

beforeEach(() => {
  qc = newQueryClient();
  client.setAccessToken('token');
  cancelOrderIdempotencyKeys.reset();
});

afterEach(() => {
  client.setAccessToken(null);
  vi.restoreAllMocks();
});

describe('OrderTrackingScreen cancel order (BR-241 / BR-317)', () => {
  it('BR-241 / BR-317: shows Cancel button only for CONFIRMED WALLET orders and PENDING_PAYMENT gateway orders', async () => {
    const cases: Array<{ name: string; order: Record<string, unknown>; expectedCancel: boolean }> = [
      { name: 'CONFIRMED WALLET', order: { ...BASE_ORDER, status: 'CONFIRMED', paymentMethod: 'WALLET' }, expectedCancel: true },
      { name: 'PACKED WALLET', order: { ...BASE_ORDER, status: 'PACKED', paymentMethod: 'WALLET' }, expectedCancel: false },
      { name: 'DELIVERED WALLET', order: { ...BASE_ORDER, status: 'DELIVERED', paymentMethod: 'WALLET' }, expectedCancel: false },
      { name: 'CANCELLED WALLET', order: { ...BASE_ORDER, status: 'CANCELLED', paymentMethod: 'WALLET' }, expectedCancel: false },
      {
        name: 'PENDING_PAYMENT UPI',
        order: {
          ...BASE_ORDER,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'PENDING',
          paymentMethod: 'UPI',
          payment: {
            gateway: 'RAZORPAY',
            gatewayOrderId: 'order_rzp_1',
            razorpayKeyId: 'rzp_test_key',
            amount: '149.90',
            currency: 'INR',
            expiresAt: '2099-01-01T00:15:00Z',
            status: 'OPEN',
          },
        },
        expectedCancel: true,
      },
      { name: 'CONFIRMED UPI', order: { ...BASE_ORDER, status: 'CONFIRMED', paymentMethod: 'UPI' }, expectedCancel: false },
      { name: 'CONFIRMED CARD', order: { ...BASE_ORDER, status: 'CONFIRMED', paymentMethod: 'CARD' }, expectedCancel: false },
      { name: 'CONFIRMED NETBANKING', order: { ...BASE_ORDER, status: 'CONFIRMED', paymentMethod: 'NETBANKING' }, expectedCancel: false },
    ];

    for (const c of cases) {
      const localQc = newQueryClient();
      mockGet({
        ...COMMON,
        '/orders/o1/tracking': { orderId: 'o1', status: c.order['status'], events: [{ id: 'e1', status: c.order['status'], at: '2026-11-18T04:00:00Z', note: null }] },
        '/orders/o1': c.order,
      });
      const root = await renderWith(localQc, <OrderTrackingScreen orderId="o1" />);
      expect(hasTestId(root, 'action-cancel'), c.name).toBe(c.expectedCancel);
      vi.restoreAllMocks();
    }
  });

  it('BR-241: confirms before cancelling a CONFIRMED WALLET order, sends Idempotency-Key, refreshes order and order list', async () => {
    let orderData = { ...BASE_ORDER, status: 'CONFIRMED', paymentMethod: 'WALLET' };
    let trackingData = { orderId: 'o1', status: 'CONFIRMED', events: [{ id: 'e1', status: 'CONFIRMED', at: '2026-11-18T04:00:00Z', note: null as string | null }] };
    const listQuerySpy = vi.fn().mockResolvedValue({ items: [orderData], page: { nextCursor: null, hasMore: false } });
    await qc.fetchQuery({ queryKey: orderQueryKeys.list(), queryFn: listQuerySpy });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    mockGet({
      ...COMMON,
      '/orders/o1/tracking': () => trackingData,
      '/orders/o1': () => orderData,
    });

    const postSpy = vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/orders/o1/cancel') {
        // Server returns minimal { id, orderNumber, status } for WALLET orders (openapi.yaml cancelOwnOrder).
        orderData = { ...orderData, status: 'CANCELLED' };
        trackingData = {
          orderId: 'o1',
          status: 'CANCELLED',
          events: [
            ...trackingData.events,
            { id: 'e2', status: 'CANCELLED', at: '2026-11-18T04:05:00Z', note: 'Cancelled by customer' },
          ],
        };
        return { id: 'o1', orderNumber: 'TOH-2026-0000101', status: 'CANCELLED' } as never;
      }
      throw new Error(`Unexpected POST ${path}`);
    });

    const root = await renderWith(qc, <OrderTrackingScreen orderId="o1" />);
    expect(hasTestId(root, 'action-cancel')).toBe(true);

    // Clicking Cancel opens confirmation modal without calling POST yet.
    await press(root, 'action-cancel');
    expect(hasTestId(root, 'cancel-confirm-modal')).toBe(true);
    expect(postSpy).not.toHaveBeenCalled();

    // Dismissing keeps order intact.
    await press(root, 'cancel-dismiss');
    expect(hasTestId(root, 'cancel-confirm-modal')).toBe(false);
    expect(postSpy).not.toHaveBeenCalled();

    // Confirming calls POST /orders/o1/cancel with Idempotency-Key and refreshes order + list.
    await press(root, 'action-cancel');
    await press(root, 'cancel-confirm');
    await flush();

    expect(postSpy).toHaveBeenCalledWith('/orders/o1/cancel', {}, expect.any(String), expect.anything());
    expect(hasTestId(root, 'cancel-confirm-modal')).toBe(false);
    expect(hasTestId(root, 'action-cancel')).toBe(false);
    expect(textOf(root)).toContain('Cancelled');
    expect(invalidateSpy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: orderQueryKeys.all }));
  });

  it('BR-317: keeps the exact same Idempotency-Key when retrying a failed cancel', async () => {
    const pendingUpi = {
      ...BASE_ORDER,
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
      paymentMethod: 'UPI',
      payment: {
        gateway: 'RAZORPAY',
        gatewayOrderId: 'order_rzp_1',
        razorpayKeyId: 'rzp_test_key',
        amount: '149.90',
        currency: 'INR',
        expiresAt: '2099-01-01T00:15:00Z',
        status: 'OPEN',
      },
    };
    let currentOrder = pendingUpi;
    mockGet({
      ...COMMON,
      '/orders/o1/tracking': () => ({ orderId: 'o1', status: currentOrder.status, events: [] }),
      '/orders/o1': () => currentOrder,
    });

    const postSpy = vi
      .spyOn(client.api, 'post')
      .mockRejectedValueOnce(new client.NetworkError(new Error('offline')))
      .mockImplementationOnce(async () => {
        currentOrder = { ...pendingUpi, status: 'CANCELLED', paymentStatus: 'FAILED', payment: { ...pendingUpi.payment, status: 'EXPIRED' } };
        return currentOrder as never;
      });

    const root = await renderWith(qc, <OrderTrackingScreen orderId="o1" />);
    await press(root, 'action-cancel');
    await press(root, 'cancel-confirm');
    await flush();

    expect(postSpy).toHaveBeenCalledTimes(1);
    const firstKey = postSpy.mock.calls[0]?.[2];
    expect(typeof firstKey).toBe('string');
    expect(firstKey).toBeTruthy();

    // Retry cancel on the same order -> must reuse the same Idempotency-Key.
    if (!hasTestId(root, 'cancel-confirm-modal')) {
      await press(root, 'action-cancel');
    }
    await press(root, 'cancel-confirm');
    await flush();

    expect(postSpy).toHaveBeenCalledTimes(2);
    expect(postSpy.mock.calls[1]?.[2]).toBe(firstKey);
    expect(hasTestId(root, 'action-cancel')).toBe(false);
  });
});
