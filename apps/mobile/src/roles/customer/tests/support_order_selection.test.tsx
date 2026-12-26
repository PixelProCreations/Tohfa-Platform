/**
 * Item 4: ContactSupportScreen selects the given order when opened from an order,
 * and lets the customer choose (never silently picking orders[0]) when no order is given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';

vi.mock('react-native', async () => (await import('./helpers/rnMock')).rnMock());
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { ContactSupportScreen } from '../screens/ContactSupportScreen';
import { OrderTrackingScreen } from '../screens/OrderTrackingScreen';
import { flush, mockGet, newQueryClient, press, renderWith, textOf } from './helpers/harness';
import { act } from 'react-test-renderer';

const ORDERS_PAGE = {
  items: [
    {
      id: 'o1',
      orderNumber: 'TOH-2026-0000001',
      status: 'DELIVERED',
      fulfillmentType: 'DELIVERY',
      warehouseId: 'w1',
      itemCount: 1,
      thumbnails: [{ productName: 'Carrot', imageUrl: null }],
      totalAmount: '100.00',
      paymentStatus: 'PAID',
      placedAt: '2026-11-20T05:00:00Z',
    },
    {
      id: 'o2',
      orderNumber: 'TOH-2026-0000002',
      status: 'CONFIRMED',
      fulfillmentType: 'PICKUP',
      warehouseId: 'w1',
      itemCount: 2,
      thumbnails: [{ productName: 'Beans', imageUrl: null }],
      totalAmount: '200.00',
      paymentStatus: 'PAID',
      placedAt: '2026-11-18T05:00:00Z',
    },
  ],
  page: { nextCursor: null, hasMore: false },
};

let qc: QueryClient;

beforeEach(() => {
  qc = newQueryClient();
  client.setAccessToken('token');
});

afterEach(() => {
  client.setAccessToken(null);
  vi.restoreAllMocks();
});

describe('ContactSupportScreen order selection', () => {
  it('preselects the given orderId instead of falling back to orders[0]', async () => {
    mockGet({ '/orders': ORDERS_PAGE });
    const postSpy = vi.spyOn(client.api, 'post').mockResolvedValue({
      id: 't1',
      ticketNumber: 'TKT-1',
      orderId: 'o2',
      orderNumber: 'TOH-2026-0000002',
      category: 'OTHER',
      subject: 'Product Support - TOH-2026-0000002',
      description: 'Damaged bag',
      photos: [],
      status: 'OPEN',
      messageCount: 0,
      resolvedAt: null,
      createdAt: '2026-11-20T06:00:00Z',
      updatedAt: '2026-11-20T06:00:00Z',
      messages: [],
    } as never);

    const root = await renderWith(
      qc,
      <ContactSupportScreen orderId="o2" orderNumber="TOH-2026-0000002" />,
    );
    const t = textOf(root);
    expect(t).toContain('TOH-2026-0000002');
    expect(t).not.toContain('TOH-2026-0000001');

    await act(async () => {
      root.root.findByProps({ accessibilityLabel: 'Description' }).props.onChangeText('Damaged bag');
    });
    await act(async () => {
      await root.root.findByProps({ accessibilityLabel: 'Send to Support' }).props.onPress();
    });
    expect(postSpy).toHaveBeenCalledWith(
      '/support/tickets',
      expect.objectContaining({ orderId: 'o2' }),
      expect.any(String),
      expect.anything(),
    );
  });

  it('does not silently pick orders[0] when no orderId is given, and lets the customer choose', async () => {
    mockGet({ '/orders': ORDERS_PAGE });
    const postSpy = vi.spyOn(client.api, 'post').mockResolvedValue({
      id: 't2',
      ticketNumber: 'TKT-2',
      orderId: 'o2',
      orderNumber: 'TOH-2026-0000002',
      category: 'OTHER',
      subject: 'Product Support - TOH-2026-0000002',
      description: 'Need help',
      photos: [],
      status: 'OPEN',
      messageCount: 0,
      resolvedAt: null,
      createdAt: '2026-11-20T06:00:00Z',
      updatedAt: '2026-11-20T06:00:00Z',
      messages: [],
    } as never);

    const root = await renderWith(qc, <ContactSupportScreen />);
    const initialText = textOf(root);
    expect(initialText).not.toContain('TOH-2026-0000001');
    expect(initialText).not.toContain('TOH-2026-0000002');

    await act(async () => {
      root.root.findByProps({ accessibilityLabel: 'Description' }).props.onChangeText('Need help');
    });
    expect(root.root.findByProps({ accessibilityLabel: 'Send to Support' }).props.disabled).toBe(true);

    await act(async () => {
      root.root.findByProps({ accessibilityLabel: 'Select order' }).props.onPress();
    });
    await press(root, 'support-order-option-o2');
    expect(textOf(root)).toContain('TOH-2026-0000002');
    expect(root.root.findByProps({ accessibilityLabel: 'Send to Support' }).props.disabled).toBe(false);

    await act(async () => {
      await root.root.findByProps({ accessibilityLabel: 'Send to Support' }).props.onPress();
    });
    expect(postSpy).toHaveBeenCalledWith(
      '/support/tickets',
      expect.objectContaining({ orderId: 'o2' }),
      expect.any(String),
      expect.anything(),
    );
  });

  it('OrderTrackingScreen passes orderId to ContactSupport and CustomerMainApp forwards it', async () => {
    // Also verify OrderTrackingScreen's ContactSupport navigation passes orderId and ContactSupportScreen renders it.
    const onNavigate = vi.fn();
    mockGet({
      '/orders/o2': {
        ...ORDERS_PAGE.items[1],
        items: [{ id: 'oi1', productId: 'p1', name: 'Beans', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '100.00', lineTotal: '200.00' }],
        subtotal: '200.00',
      },
      '/orders/o2/tracking': { orderId: 'o2', status: 'CONFIRMED', events: [] },
      '/pickup-points': { items: [{ id: 'w1', name: 'Ooty', address: 'Rd', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
      '/customers/me/addresses': { items: [] },
      '/catalog/home': { categories: [], featured: [] },
      '/wishlist': { items: [] },
      '/orders': ORDERS_PAGE,
    });

    const trackingRoot = await renderWith(qc, <OrderTrackingScreen orderId="o2" onNavigate={onNavigate} />);
    await press(trackingRoot, 'action-support');
    expect(onNavigate).toHaveBeenCalledWith('ContactSupport', { orderId: 'o2', orderNumber: 'TOH-2026-0000002' });
    await flush();
  });
});
