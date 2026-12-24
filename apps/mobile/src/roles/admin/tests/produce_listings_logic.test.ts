/**
 * Pure rules of the admin Produce listings screen (all listings across every
 * status, GET /admin/listings with an optional ?status):
 * screens/produce-listings/produceListingsLogic.ts and api/produceListings.ts.
 * Pins the filter chips, the status -> badge tone, the DTO -> card mapping
 * (money through integer paise, never a float; a missing value is null, the
 * dash), the permission gate, the cache key, and en/ta parity of the new
 * catalogue.
 */
import { describe, expect, it } from 'vitest';
import { adminKeys, listingKeys, LISTINGS_MODULE } from '../api/queryKeys';
import { PRODUCE_LISTING_STATUSES, produceListingKeys, type ProduceListingDto } from '../api/produceListings';
import en from '../i18n/produceListings.en.json';
import ta from '../i18n/produceListings.ta.json';
import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import {
  filterToStatus,
  PRODUCE_LISTING_FILTERS,
  PRODUCE_LISTINGS_PERMISSION,
  produceListingsAllowed,
  produceListingStatusTone,
  produceListingsTotal,
  toProduceListingCard,
} from '../screens/produce-listings/produceListingsLogic';

function dto(over: Partial<ProduceListingDto> = {}): ProduceListingDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    listingNumber: 'LST-2026-0040',
    cropId: '22222222-2222-4222-8222-222222222222',
    cropName: 'Carrot',
    grade: 'GRADE_1',
    quantityKg: '80.000',
    askingPricePerKg: '40.00',
    ceilingPricePerKg: '45.00',
    finalPricePerKg: null,
    status: 'PENDING_APPROVAL',
    createdAt: '2026-12-01T05:30:00.000Z',
    availableFrom: '2026-12-05',
    ...over,
  };
}

describe('permission', () => {
  it('is gated on listing.queue.view_pending only', () => {
    expect(PRODUCE_LISTINGS_PERMISSION).toBe('listing.queue.view_pending');
    expect(produceListingsAllowed(makeCan(['listing.queue.view_pending']))).toBe(true);
    expect(produceListingsAllowed(makeCan(['listing.approve', 'listing.reject']))).toBe(false);
    expect(produceListingsAllowed(makeCan([]))).toBe(false);
  });
});

describe('filters', () => {
  it('All first, then every status the API filters on, in lifecycle order', () => {
    expect(PRODUCE_LISTING_FILTERS).toEqual([
      'ALL',
      'PENDING_APPROVAL',
      'COUNTER_OFFERED',
      'ACCEPTED',
      'REJECTED',
      'WITHDRAWN',
      'EXPIRED',
      'FULFILLED',
    ]);
    expect(PRODUCE_LISTING_FILTERS.slice(1)).toEqual([...PRODUCE_LISTING_STATUSES]);
  });

  it('All sends no status; a status chip sends that status', () => {
    expect(filterToStatus('ALL')).toBeUndefined();
    expect(filterToStatus('ACCEPTED')).toBe('ACCEPTED');
    expect(filterToStatus('EXPIRED')).toBe('EXPIRED');
  });

  it('every chip has a label in the catalogue', () => {
    for (const f of PRODUCE_LISTING_FILTERS) {
      const key = f === 'ALL' ? 'produceListings.filter.ALL' : `produceListings.status.${f}`;
      expect(Object.keys(en)).toContain(key);
    }
  });
});

describe('status tone', () => {
  it('waiting amber, countered blue, decided-good green, ended red, unknown neutral', () => {
    expect(produceListingStatusTone('PENDING_APPROVAL')).toBe('warning');
    expect(produceListingStatusTone('COUNTER_OFFERED')).toBe('info');
    expect(produceListingStatusTone('ACCEPTED')).toBe('success');
    expect(produceListingStatusTone('FULFILLED')).toBe('success');
    expect(produceListingStatusTone('REJECTED')).toBe('danger');
    expect(produceListingStatusTone('WITHDRAWN')).toBe('danger');
    expect(produceListingStatusTone('EXPIRED')).toBe('danger');
    expect(produceListingStatusTone('DRAFT')).toBeUndefined();
    expect(produceListingStatusTone('SOMETHING_NEW')).toBeUndefined();
  });
});

describe('card mapping', () => {
  it('maps a full listing: reference, crop, grade, quantity, price per kg, status, dates', () => {
    const card = toProduceListingCard(dto());
    expect(card.id).toBe('11111111-1111-4111-8111-111111111111');
    expect(card.reference).toBe('LST-2026-0040');
    expect(card.cropName).toBe('Carrot');
    expect(card.grade).toBe(t('produceListings.grade.GRADE_1'));
    expect(card.quantity).toBe(t('produceListings.card.qtyValue', { qty: '80' }));
    expect(card.askingPrice).toBe(t('produceListings.card.perKg', { price: '₹40' }));
    expect(card.finalPrice).toBeNull();
    expect(card.status).toBe('PENDING_APPROVAL');
    expect(card.statusLabel).toBe(t('produceListings.status.PENDING_APPROVAL'));
    expect(card.tone).toBe('warning');
    expect(card.listedOn).toBe('1 Dec 2026');
    expect(card.availableFrom).toBe('5 Dec 2026');
  });

  it('formats paise exactly (no float drift) and shows the final price once set', () => {
    const card = toProduceListingCard(dto({ askingPricePerKg: '41.50', finalPricePerKg: '0.30', status: 'ACCEPTED', quantityKg: '12.500' }));
    expect(card.askingPrice).toBe(t('produceListings.card.perKg', { price: '₹41.50' }));
    expect(card.finalPrice).toBe(t('produceListings.card.perKg', { price: '₹0.30' }));
    expect(card.quantity).toBe(t('produceListings.card.qtyValue', { qty: '12.5' }));
    expect(card.tone).toBe('success');
  });

  it('a value the API did not send (or sent malformed) is null, never a guess', () => {
    const card = toProduceListingCard(
      dto({
        listingNumber: undefined,
        cropName: '  ',
        grade: 'GRADE_9',
        quantityKg: '',
        askingPricePerKg: 'abc',
        finalPricePerKg: '12.345',
        availableFrom: null,
        createdAt: 'not-a-date',
      }),
    );
    expect(card.reference).toBeNull();
    expect(card.cropName).toBeNull();
    expect(card.grade).toBeNull();
    expect(card.quantity).toBeNull();
    expect(card.askingPrice).toBeNull();
    expect(card.finalPrice).toBeNull();
    expect(card.availableFrom).toBeNull();
    expect(card.listedOn).toBeNull();
  });

  it('an unknown status keeps its raw code as the label', () => {
    const card = toProduceListingCard(dto({ status: 'CANCELLED' }));
    expect(card.statusLabel).toBe('CANCELLED');
    expect(card.tone).toBeUndefined();
  });

  it('carries no farmer identity onto the card', () => {
    const card = toProduceListingCard(dto({ farmerName: 'Lakshmi Devi', tohfaFarmerId: 'TF-001' }));
    expect(JSON.stringify(card)).not.toContain('Lakshmi');
    expect(JSON.stringify(card)).not.toContain('TF-001');
  });
});

describe('total', () => {
  it('reads summary.total from the first page; anything else is null', () => {
    expect(produceListingsTotal({ items: [], page: { nextCursor: null, hasMore: false }, summary: { total: 7, pending: 1, counterOffered: 0, approved: 0, rejected: 0, expired: 0 } })).toBe(7);
    expect(produceListingsTotal(undefined)).toBeNull();
    expect(produceListingsTotal({ items: [], page: { nextCursor: null, hasMore: false } })).toBeNull();
    expect(
      produceListingsTotal({ items: [], page: { nextCursor: null, hasMore: false }, summary: { total: -1, pending: 0, counterOffered: 0, approved: 0, rejected: 0, expired: 0 } }),
    ).toBeNull();
  });
});

describe('cache key', () => {
  it('lives under the listings module (so an approve / reject refetches it) but never shares the approval queue entry', () => {
    const all = produceListingKeys.list(undefined);
    const accepted = produceListingKeys.list('ACCEPTED');
    const prefix = adminKeys.module(LISTINGS_MODULE);
    expect(all.slice(0, prefix.length)).toEqual([...prefix]);
    expect(all).not.toEqual(accepted);
    expect(all).not.toEqual(listingKeys.queue(undefined, {}));
    expect(produceListingKeys.list('PENDING_APPROVAL')).not.toEqual(listingKeys.queue(undefined, { status: 'PENDING_APPROVAL' }));
  });
});

describe('catalogue', () => {
  it('produceListings.en.json and produceListings.ta.json have the same keys, all namespaced', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) expect(key).toMatch(/^produceListings\./);
  });

  it('every Tamil string is translated (not a copy of the English)', () => {
    const same = Object.keys(en).filter((k) => {
      const e = (en as Record<string, string>)[k];
      const tv = (ta as Record<string, string>)[k];
      return e === tv && /[A-Za-z]{2,}/.test(e!.replace(/\{\{\w+\}\}/g, ''));
    });
    expect(same).toEqual([]);
  });

  it('is registered in the admin t()', () => {
    expect(t('produceListings.title')).toBe('Produce listings');
  });
});
