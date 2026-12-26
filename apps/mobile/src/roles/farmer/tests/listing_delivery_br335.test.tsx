/**
 * BR-335 on the farmer's listing detail: after both sides agree the screen says
 * "Offer accepted" and shows the delivery token, its last date and time and the
 * warehouse to bring it to. A used or expired token is never shown. After the
 * quality check it shows the passed kg, the rejected kg and the reason.
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path', Circle: 'Circle', Line: 'Line' }));
vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const client = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../shell/api/client', () => ({
  api: client,
  ApiError: class ApiError extends Error {},
  NetworkError: class NetworkError extends Error {},
}));

import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';
import {
  DELIVERY_REJECTION_REASON_LABEL_KEY,
  getListing,
  listingStatusTone,
  LISTING_STATUS_LABEL_KEY,
  type FarmerDelivery,
  type Listing,
  type ListingDetail,
} from '../api/listings';
import { dateTimeLabel } from '../screens/listings/listingFormat';
import { ListingDetailScreen } from '../screens/listings/ListingDetailScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = '482913';

function listing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'l1',
    listingNumber: 'LST-2026-000001',
    farmerId: 'f1',
    farmId: null,
    cropId: 'c1',
    cropName: 'Carrot',
    grade: 'GRADE_1',
    quantityKg: '100.000',
    askingPricePerKg: '45.00',
    ceilingPricePerKg: '50.00',
    finalPricePerKg: '40.00',
    finalQuantityKg: '100.000',
    status: 'ACCEPTED',
    availableFrom: null,
    photos: [],
    rejectionReason: null,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function delivery(overrides: Partial<FarmerDelivery> = {}): FarmerDelivery {
  return {
    status: 'AWAITING_DELIVERY',
    token: TOKEN,
    expiresAt: '2026-12-25T10:30:00.000Z',
    warehouseName: 'Coonoor Hub',
    agreedQuantityKg: '100.000',
    agreedPricePerKg: '40.00',
    receivedQtyKg: null,
    shortfallQtyKg: null,
    shortfallReason: null,
    passedQtyKg: null,
    rejectedQtyKg: null,
    rejectionReasonCode: null,
    returnReasonCode: null,
    ...overrides,
  };
}

async function show(detail: ListingDetail): Promise<string> {
  client.get.mockResolvedValue(detail);
  const { delivery: _delivery, ...row } = detail;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ListingDetailScreen listing={row} />);
  });
  return textOf(tree);
}

function textOf(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => [n.props['children']].flat(3).join(''))
    .join('\n');
}

beforeEach(() => client.get.mockReset());

describe('BR-335: the farmer listing detail', () => {
  it('BR-335: reads GET /listings/{id}', async () => {
    client.get.mockResolvedValue({ ...listing(), delivery: null });
    await getListing('l1');
    expect(client.get).toHaveBeenCalledWith('/listings/l1', undefined);
  });

  it('BR-335: an accepted offer shows the token, the last date and time (IST) and the warehouse', async () => {
    const text = await show({ ...listing(), delivery: delivery() });
    expect(text).toContain('Offer accepted');
    expect(text).toContain(TOKEN);
    expect(text).toContain('25 Dec 2026, 4:00 PM');
    expect(text).toContain('Coonoor Hub');
  });

  it('BR-335: midnight and noon read as 12, in IST', () => {
    expect(dateTimeLabel('2026-12-24T18:30:00.000Z')).toBe('25 Dec 2026, 12:00 AM');
    expect(dateTimeLabel('2026-12-25T06:35:00.000Z')).toBe('25 Dec 2026, 12:05 PM');
  });

  it('BR-335: a used token is not shown, even if one were sent', async () => {
    const text = await show({ ...listing(), delivery: delivery({ status: 'DELIVERED', receivedQtyKg: '100.000' }) });
    expect(text).not.toContain(TOKEN);
    expect(text).toContain(en['farmer.listings.detail.delivery.waitingCheck']);
  });

  it('BR-335: an expired token is not shown and the farmer is told to list again', async () => {
    const text = await show({ ...listing({ status: 'EXPIRED' }), delivery: delivery({ status: 'EXPIRED' }) });
    expect(text).not.toContain(TOKEN);
    expect(text).toContain(en['farmer.listings.detail.delivery.expired']);
  });

  it('BR-335: after the check it shows passed kg, rejected kg and the reason, and pays for the passed kg', async () => {
    const text = await show({
      ...listing({ status: 'FULFILLED' }),
      delivery: delivery({
        status: 'CHECKED',
        token: null,
        receivedQtyKg: '100.000',
        passedQtyKg: '80.000',
        rejectedQtyKg: '20.000',
        rejectionReasonCode: 'SPOILAGE',
      }),
    });
    expect(text).toContain('80 kg');
    expect(text).toContain('20 kg');
    expect(text).toContain(en['farmer.listings.detail.delivery.reason.SPOILAGE']);
    expect(text).toContain('₹3,200.00');
    expect(text).not.toContain('₹4,000.00');
  });

  it('BR-335: a fully rejected delivery shows the reason in words, never the raw code', async () => {
    const text = await show({
      ...listing({ status: 'REJECTED', rejectionReason: 'PEST_OR_DISEASE' }),
      delivery: delivery({
        status: 'CHECKED',
        token: null,
        passedQtyKg: '0.000',
        rejectedQtyKg: '100.000',
        rejectionReasonCode: 'PEST_OR_DISEASE',
      }),
    });
    expect(text).toContain(en['farmer.listings.detail.delivery.reason.PEST_OR_DISEASE']);
    expect(text).not.toContain('PEST_OR_DISEASE');
  });

  it('BR-335p: returned goods say so with the reason in words, and nothing is to be paid', async () => {
    const text = await show({
      ...listing({ status: 'REJECTED', rejectionReason: 'BELOW_GRADE' }),
      delivery: delivery({
        status: 'RETURNED',
        token: null,
        receivedQtyKg: '100.000',
        passedQtyKg: '80.000',
        rejectedQtyKg: '20.000',
        rejectionReasonCode: 'SPOILAGE',
        returnReasonCode: 'BELOW_GRADE',
      }),
    });
    expect(text).toContain(en['farmer.listings.detail.delivery.returned']);
    expect(text).toContain(en['farmer.listings.detail.delivery.returnedNote']);
    expect(text).toContain(en['farmer.listings.detail.delivery.reason.BELOW_GRADE']);
    expect(text).toContain(en['farmer.listings.detail.delivery.reason.SPOILAGE']);
    expect(text).not.toContain('BELOW_GRADE');
    expect(text).toContain('₹0.00');
    expect(text).not.toContain('₹4,000.00');
    for (const key of ['returned', 'returnedNote', 'returnReason']) {
      expect((ta as Record<string, string>)[`farmer.listings.detail.delivery.${key}`], key).toBeTruthy();
    }
  });

  it('BR-335: a failed load shows an error with a retry, not a missing token', async () => {
    client.get.mockRejectedValue(new Error('down'));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<ListingDetailScreen listing={listing()} />);
    });
    const error = tree.root.find((n) => (n.type as unknown) === 'ErrorState');
    client.get.mockResolvedValue({ ...listing(), delivery: delivery() });
    await act(async () => {
      (error.props['onRetry'] as () => void)();
    });
    expect(textOf(tree)).toContain(TOKEN);
  });

  it('BR-335: FULFILLED and every rejection reason have English and Tamil words', () => {
    expect(listingStatusTone('FULFILLED')).toBe('approved');
    const keys = [LISTING_STATUS_LABEL_KEY.FULFILLED, ...Object.values(DELIVERY_REJECTION_REASON_LABEL_KEY)];
    expect(keys).toHaveLength(9);
    for (const key of keys) {
      expect((en as Record<string, string>)[key], key).toBeTruthy();
      expect((ta as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
