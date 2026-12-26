/**
 * Item 5: HomeScreen "Recent orders" banner button opens OrderHistory (real orders),
 * instead of toggling a product filter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';

vi.mock('react-native', async () => (await import('./helpers/rnMock')).rnMock());
vi.mock('react-native-svg', async () => (await import('./helpers/rnMock')).svgMock());

import * as client from '../../../shell/api/client';
import { HomeScreen } from '../screens/HomeScreen';
import { mockGet, newQueryClient, renderWith, textOf } from './helpers/harness';
import { act } from 'react-test-renderer';

const PRODUCT = {
  id: 'p1',
  name: 'Carrot',
  categoryId: 'c1',
  grade: 'GRADE_1',
  pricePerKg: '69.00',
  availableQty: '10.000',
  unit: 'kg',
  photos: [],
  certificationBadges: [],
  warehouseIds: [],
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

describe('HomeScreen Recent Orders', () => {
  it('opens OrderHistory when Recent orders is tapped instead of showing products', async () => {
    mockGet({
      '/catalog/home': {
        heroBanners: [],
        sections: [],
        categories: [{ id: 'c1', name: 'Vegetables', slug: 'veg' }],
        featured: [PRODUCT],
        nearestWarehouseId: 'w1',
      },
      '/cart': { id: 'cart1', warehouseId: 'w1', status: 'ACTIVE', subtotal: '0.00', items: [], lockExpiresAt: null },
      '/wishlist': { items: [] },
      '/customers/me/addresses': { items: [] },
      '/wallets/me': { id: 'w', balance: '0.00', status: 'ACTIVE' },
    });
    const onNavigate = vi.fn();
    const root = await renderWith(qc, <HomeScreen onNavigate={onNavigate} />);

    const btn = root.root.findByProps({ accessibilityLabel: 'Recent orders' });
    await act(async () => {
      btn.props.onPress();
    });

    expect(onNavigate).toHaveBeenCalledWith('OrderHistory');
    expect(textOf(root)).not.toContain('Recent Orders');
  });
});
