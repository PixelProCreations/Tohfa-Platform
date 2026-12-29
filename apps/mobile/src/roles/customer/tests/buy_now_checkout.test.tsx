/**
 * Item 3: ProductDetailScreen "Buy now" -> CheckoutScreen must not open empty,
 * and must show the chosen product, grade, and quantity.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';

vi.mock('react-native', async () => (await import('./helpers/rnMock')).rnMock());
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { ProductDetailScreen } from '../screens/ProductDetailScreen';
import { CheckoutScreen } from '../screens/CheckoutScreen';
import { checkoutDraftStore } from '../state/checkoutDraft';
import { orderIdempotencyKeys } from '../api/orders';
import { flush, hasTestId, mockGet, newQueryClient, press, renderWith, textOf } from './helpers/harness';
import { act } from 'react-test-renderer';

const WH = 'w1';
const PRODUCT_DETAIL = {
  id: 'p1',
  name: 'Carrot',
  categoryId: 'c1',
  grade: 'GRADE_1',
  pricePerKg: '69.00',
  availableQty: '10.000',
  unit: 'kg',
  photos: [],
  certificationBadges: [],
  warehouseIds: [WH],
  tasteNotes: 'Sweet',
  originRegion: 'Nilgiris',
  compareAtPrice: null,
  discountPercent: null,
  isComingSoon: false,
  comingTomorrow: false,
  isUnsalable: false,
  ratingAverage: 4.5,
  ratingCount: 3,
  packSize: null,
  packUnit: null,
  farmingType: null,
  harvestSeason: null,
  shelfLifeDays: null,
  variants: [
    {
      grade: 'GRADE_1',
      pricePerKg: '69.00',
      availableKg: '10.000',
      compareAtPrice: null,
      discountPercent: null,
      flags: { isComingSoon: false, comingTomorrow: false, isUnsalable: false },
    },
    {
      grade: 'GRADE_2',
      pricePerKg: '52.00',
      availableKg: '5.000',
      compareAtPrice: null,
      discountPercent: null,
      flags: { isComingSoon: false, comingTomorrow: false, isUnsalable: false },
    },
  ],
};

const CART_AFTER_BUY_NOW = {
  id: 'cart-bn-1',
  warehouseId: WH,
  status: 'LOCKED',
  subtotal: '78.00',
  lockedAt: '2026-11-20T05:00:00Z',
  lockExpiresAt: '2099-01-01T00:00:00Z',
  items: [
    {
      id: 'l1',
      productId: 'p1',
      name: 'Carrot',
      grade: 'GRADE_2',
      qtyKg: '1.500',
      unitPrice: '52.00',
      lineTotal: '78.00',
      availability: 'OK',
      availableKg: '5.000',
    },
  ],
};

const QUOTE_AFTER_BUY_NOW = {
  fulfillmentType: 'PICKUP',
  warehouseId: WH,
  cartId: 'cart-bn-1',
  cartStatus: 'LOCKED',
  lockExpiresAt: '2099-01-01T00:00:00Z',
  lockExpired: false,
  lines: [
    {
      id: 'l1',
      productId: 'p1',
      name: 'Carrot',
      grade: 'GRADE_2',
      qtyKg: '1.500',
      unitPrice: '52.00',
      lineTotal: '78.00',
    },
  ],
  itemCount: 1,
  subtotal: '78.00',
  deliveryFee: '0.00',
  handlingFee: '5.00',
  gstRateBasisPoints: 0,
  gstAmount: '0.00',
  discount: '0.00',
  totalAmount: '83.00',
  freeDeliveryThreshold: '500.00',
  walletBalance: '200.00',
  walletSufficient: true,
  shortfall: '0.00',
  slot: null,
};

let qc: QueryClient;

beforeEach(() => {
  qc = newQueryClient();
  client.setAccessToken('token');
  orderIdempotencyKeys.reset();
  checkoutDraftStore.reset();
});

afterEach(() => {
  client.setAccessToken(null);
  vi.restoreAllMocks();
});

describe('ProductDetailScreen Buy Now -> CheckoutScreen', () => {
  it('adds chosen product, grade and qty to cart and opens Checkout populated (never empty)', async () => {
    mockGet({
      '/catalog/products/p1/reviews': { summary: { averageRating: 4.5, ratingCount: 0, distribution: {} }, items: [], total: 0, page: 1, limit: 20 },
      '/catalog/products/p1': PRODUCT_DETAIL,
      '/wishlist': { items: [] },
      '/cart': CART_AFTER_BUY_NOW,
      '/wallets/me': { id: 'w', balance: '200.00', status: 'ACTIVE' },
      '/pickup-points': { items: [{ id: WH, name: 'Coonoor Market', address: 'Bedford', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
      '/customers/me/addresses': { items: [] },
    });

    const postSpy = vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/cart/items') return CART_AFTER_BUY_NOW as never;
      if (path === '/orders/quote') return QUOTE_AFTER_BUY_NOW as never;
      throw new Error(`Unexpected POST ${path}`);
    });

    const onNavigate = vi.fn();
    const detailRoot = await renderWith(qc, <ProductDetailScreen productId="p1" onNavigate={onNavigate} />);

    await press(detailRoot, 'grade-GRADE_2');
    await act(async () => {
      detailRoot.root.findByProps({ accessibilityLabel: 'Increase quantity' }).props.onPress();
    });
    await press(detailRoot, 'detail-buy');
    await flush();

    expect(postSpy).toHaveBeenCalledWith('/cart/items', { productId: 'p1', grade: 'GRADE_2', qtyKg: '1.500' });
    expect(onNavigate).toHaveBeenCalledWith('Checkout');

    // Now render CheckoutScreen without any test-seeded checkoutDraftStore:
    const checkoutRoot = await renderWith(qc, <CheckoutScreen onNavigate={onNavigate} />);
    await flush();

    expect(hasTestId(checkoutRoot, 'checkout-no-draft')).toBe(false);
    expect(postSpy).toHaveBeenCalledWith('/orders/quote', expect.objectContaining({ warehouseId: WH }), undefined, expect.anything());
    const t = textOf(checkoutRoot);
    expect(t).toContain('Carrot');
    expect(t).toContain('Grade B');
    expect(t).toContain('1.5 kg');
    expect(t).toContain('₹83.00');
  });

  it('recovers checkout draft from server cart and pickup points when cart response lacks warehouseId', async () => {
    mockGet({
      '/catalog/products/p1/reviews': { summary: { averageRating: 4.5, ratingCount: 0, distribution: {} }, items: [], total: 0, page: 1, limit: 20 },
      '/catalog/products/p1': PRODUCT_DETAIL,
      '/wishlist': { items: [] },
      '/cart': { ...CART_AFTER_BUY_NOW, warehouseId: null },
      '/wallets/me': { id: 'w', balance: '200.00', status: 'ACTIVE' },
      '/pickup-points': { items: [{ id: WH, name: 'Coonoor Market', address: 'Bedford', phone: null, openingHours: null, isOpenNow: true, lat: null, lng: null }] },
      '/customers/me/addresses': { items: [] },
    });
    vi.spyOn(client.api, 'post').mockImplementation(async (path: string) => {
      if (path === '/cart/items') return { ...CART_AFTER_BUY_NOW, warehouseId: null } as never;
      if (path === '/orders/quote') return QUOTE_AFTER_BUY_NOW as never;
      throw new Error(`Unexpected POST ${path}`);
    });

    const detailRoot = await renderWith(qc, <ProductDetailScreen productId="p1" onNavigate={vi.fn()} />);
    await press(detailRoot, 'grade-GRADE_2');
    await press(detailRoot, 'detail-buy');

    const checkoutRoot = await renderWith(qc, <CheckoutScreen onNavigate={vi.fn()} />);
    await flush();

    expect(hasTestId(checkoutRoot, 'checkout-no-draft')).toBe(false);
    expect(textOf(checkoutRoot)).toContain('Carrot');
    expect(textOf(checkoutRoot)).toContain('Grade B');
    expect(textOf(checkoutRoot)).toContain('₹83.00');
  });
});
