/**
 * Phase 3 (Farmer Admin listing approvals), the pure decisions behind the
 * listing queue: who picks the destination warehouse, what an approval closes
 * at (BR-332), whose turn a countered listing is, which errors refresh the
 * list, and the offer embedded in the queue row. Plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';
import { toListingQueueRow, type AdminListingDto, type ListingQueueRow } from '../api/listings';
import { listingKeys, adminKeys, LISTINGS_MODULE } from '../api/queryKeys';
import { hasKey } from '../i18n';
import { makeCan } from '../permissions/can';
import {
  approvalTerms,
  approveBodyFor,
  approveDestinationMode,
  isActionable,
  newestFarmerCounter,
  offerTurn,
  VIEW_STATUS,
  zoneWarehouseName,
} from '../screens/listings/listingsLogic';
import { listingErrorHintKey, listingErrorNeedsRefresh } from '../screens/listings/listingsLabels';

const WH = '3f1b7c2e-2a44-4f0e-9b1a-6b0d2f0f1a01';
const NOW = new Date('2026-12-23T06:00:00.000Z');
const LATER = '2026-12-24T06:00:00.000Z';
const EARLIER = '2026-12-22T06:00:00.000Z';

function row(over: Partial<ListingQueueRow> = {}): ListingQueueRow {
  return {
    id: 'L1',
    cropName: 'Carrot',
    quantityKg: '100.000',
    askingPrice: '40.00' as Money,
    ceilingPrice: '45.00' as Money,
    farmerName: 'Anitha',
    farmerCode: 'TF-1',
    grade: 'GRADE_1',
    status: 'PENDING_APPROVAL',
    routedAway: false,
    ...over,
  };
}

const farmerOffer = (over: Record<string, unknown> = {}) => ({
  id: 'o1', round: 2, offeredBy: 'FARMER' as const, price: '38.50' as Money, quantityKg: '80.000', expiresAt: LATER, ...over,
});
const adminOffer = (over: Record<string, unknown> = {}) => ({
  id: 'o2', round: 1, offeredBy: 'ADMIN' as const, price: '35.00' as Money, quantityKg: '100.000', expiresAt: LATER, ...over,
});

const problem = (status: number, code: string) => new ApiError({ type: 'about:blank', title: 'x', status, code: code as never });

describe('destination warehouse: decided by permission codes, never a role name', () => {
  it('a host-given warehouse is fixed (Sub warehouse admin keeps its own)', () => {
    expect(approveDestinationMode(makeCan(['listing.approve']), WH)).toBe('fixed');
    expect(approveDestinationMode(makeCan(['listing.approve', 'warehouse.all.view']), WH)).toBe('fixed');
  });

  it('a caller who may list every warehouse (Super / TOHFA Admin) picks one', () => {
    expect(approveDestinationMode(makeCan(['listing.approve', 'warehouse.all.view']), undefined)).toBe('picker');
  });

  it('BR-332: a caller who cannot list warehouses (Farmer Admin) does not choose: the server uses the zone warehouse', () => {
    expect(approveDestinationMode(makeCan(['listing.approve', 'zone.view']), undefined)).toBe('zone');
    expect(approveDestinationMode(makeCan([]), undefined)).toBe('zone');
  });

  it('BR-332: the zone mode sends no warehouseId at all; the others send the chosen one or nothing', () => {
    expect(approveBodyFor('zone', undefined)).toEqual({});
    expect(approveBodyFor('zone', WH)).toEqual({});
    expect('warehouseId' in (approveBodyFor('zone', WH) ?? {})).toBe(false);
    expect(approveBodyFor('fixed', WH)).toEqual({ warehouseId: WH });
    expect(approveBodyFor('picker', WH)).toEqual({ warehouseId: WH });
    expect(approveBodyFor('picker', undefined)).toBeNull();
    expect(approveBodyFor('fixed', '  ')).toBeNull();
  });

  it("the zone's warehouse name comes from GET /admin/zones, matched on the listing's zone; otherwise null", () => {
    const zones = [
      { id: 'z1', warehouseName: 'Ooty Warehouse' },
      { id: 'z2', warehouseName: null },
    ];
    expect(zoneWarehouseName(zones, 'z1')).toBe('Ooty Warehouse');
    expect(zoneWarehouseName(zones, 'z2')).toBeNull();
    expect(zoneWarehouseName(zones, 'z9')).toBeNull();
    expect(zoneWarehouseName(zones, null)).toBeNull();
    expect(zoneWarehouseName(undefined, 'z1')).toBeNull();
  });
});

describe('countered listings', () => {
  it('each view asks the server for its own status', () => {
    expect(VIEW_STATUS).toEqual({ pending: 'PENDING_APPROVAL', countered: 'COUNTER_OFFERED' });
  });

  it("BR-29: the farmer's counter is the admin's turn; the admin's own offer waits for the farmer", () => {
    expect(offerTurn(row({ offer: farmerOffer() }))).toBe('adminToAnswer');
    expect(offerTurn(row({ offer: adminOffer() }))).toBe('waitingForFarmer');
    expect(offerTurn(row())).toBeNull();
    expect(offerTurn(row({ offer: null }))).toBeNull();
  });

  it("BR-332: approving over the farmer's live counter closes at the farmer's price AND quantity", () => {
    const terms = approvalTerms(row({ status: 'COUNTER_OFFERED', offer: farmerOffer() }), NOW);
    expect(terms).toMatchObject({ source: 'farmerCounter', price: '38.50', quantityKg: '80.000', waitingAdminOffer: null });
  });

  it("BR-332: an unanswered admin offer is never the price: the farmer's asking terms apply", () => {
    const terms = approvalTerms(row({ status: 'COUNTER_OFFERED', offer: adminOffer() }), NOW);
    expect(terms).toMatchObject({ source: 'asking', price: '40.00', quantityKg: '100.000' });
    expect(terms.waitingAdminOffer?.price).toBe('35.00');
  });

  it("BR-10: an expired farmer counter is nobody's: asking terms apply", () => {
    expect(approvalTerms(row({ offer: farmerOffer({ expiresAt: EARLIER }) }), NOW)).toMatchObject({ source: 'asking', price: '40.00' });
    expect(approvalTerms(row({ offer: farmerOffer({ expiresAt: null }) }), NOW)).toMatchObject({ source: 'asking' });
  });

  it('a plain pending listing approves at its asking terms', () => {
    expect(approvalTerms(row(), NOW)).toMatchObject({ source: 'asking', price: '40.00', quantityKg: '100.000', waitingAdminOffer: null });
  });

  it('the home card shows the newest farmer counter (latest offer), never an admin offer', () => {
    const rows = [
      row({ id: 'a', offer: farmerOffer({ expiresAt: '2026-12-24T01:00:00.000Z' }) }),
      row({ id: 'b', offer: adminOffer({ expiresAt: '2026-12-25T01:00:00.000Z' }) }),
      row({ id: 'c', offer: farmerOffer({ expiresAt: '2026-12-24T09:00:00.000Z' }) }),
      row({ id: 'd' }),
    ];
    expect(newestFarmerCounter(rows)?.id).toBe('c');
    expect(newestFarmerCounter([rows[1]!, rows[3]!])).toBeUndefined();
    expect(newestFarmerCounter([])).toBeUndefined();
  });

  it('only pending or countered listings can still be acted on', () => {
    expect(isActionable(row())).toBe(true);
    expect(isActionable(row({ status: 'COUNTER_OFFERED' }))).toBe(true);
    for (const status of ['ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'FULFILLED']) expect(isActionable(row({ status }))).toBe(false);
  });
});

describe('queue row: zone and embedded offer', () => {
  const dto = (over: Partial<AdminListingDto> = {}): AdminListingDto => ({
    id: 'L1', cropId: 'c1', cropName: 'Carrot', grade: 'GRADE_1', quantityKg: '100.000', askingPricePerKg: '40.00',
    status: 'COUNTER_OFFERED', createdAt: '2026-12-20T04:00:00.000Z', zoneId: 'z1', ...over,
  });

  it('keeps the zone and maps the live offer with Money, never a float', () => {
    const r = toListingQueueRow(dto({
      activeCounterOffer: {
        id: 'o1', listingId: 'L1', round: 2, offeredBy: 'FARMER', pricePerKg: '38.50', quantityKg: '80.000',
        message: null, status: 'PENDING', expiresAt: LATER,
      },
    }));
    expect(r.zoneId).toBe('z1');
    expect(r.offer).toEqual({ id: 'o1', round: 2, offeredBy: 'FARMER', price: '38.50', quantityKg: '80.000', expiresAt: LATER });
  });

  it('no offer, or an offer from an unknown party, maps to null', () => {
    expect(toListingQueueRow(dto()).offer).toBeNull();
    expect(toListingQueueRow(dto({ activeCounterOffer: null })).offer).toBeNull();
    const odd = toListingQueueRow(dto({
      activeCounterOffer: {
        id: 'o', listingId: 'L1', round: 1, offeredBy: 'SYSTEM' as never, pricePerKg: '1.00', quantityKg: '1', message: null, status: 'PENDING', expiresAt: LATER,
      },
    }));
    expect(odd.offer).toBeNull();
  });

  it('the single-listing read shares the listings module, so a write refreshes it too', () => {
    const key = listingKeys.detail('L1');
    expect(key.slice(0, 2)).toEqual(adminKeys.module(LISTINGS_MODULE));
  });
});

describe('errors on approve, reject and counter', () => {
  it.each([
    [403, 'SELF_APPROVAL_FORBIDDEN', 'listingsAdmin.error.SELF_APPROVAL_FORBIDDEN'],
    [404, 'NOT_FOUND', 'listingsAdmin.error.NOT_FOUND'],
    [409, 'LISTING_NOT_PENDING', 'listingsAdmin.error.LISTING_NOT_PENDING'],
    [409, 'CONFLICT', 'listingsAdmin.error.CONFLICT'],
    [422, 'WAREHOUSE_REQUIRED', 'listingsAdmin.error.WAREHOUSE_REQUIRED'],
    [422, 'PRICE_ABOVE_CEILING', 'listingsAdmin.error.PRICE_ABOVE_CEILING'],
  ])('%s %s has its own explanation with an English string', (status, code, key) => {
    expect(listingErrorHintKey(problem(status, code))).toBe(key);
    expect(hasKey(key), key).toBe(true);
  });

  it('other errors add nothing to the admin error text', () => {
    expect(listingErrorHintKey(problem(422, 'VALIDATION_FAILED'))).toBeNull();
    expect(listingErrorHintKey(new Error('x'))).toBeNull();
    expect(listingErrorHintKey(null)).toBeNull();
  });

  it('BR-29: errors that mean the listing changed on the server refresh the list', () => {
    for (const [s, c] of [[403, 'SELF_APPROVAL_FORBIDDEN'], [404, 'NOT_FOUND'], [409, 'LISTING_NOT_PENDING'], [409, 'CONFLICT']] as const) {
      expect(listingErrorNeedsRefresh(problem(s, c)), c).toBe(true);
    }
    for (const [s, c] of [[422, 'WAREHOUSE_REQUIRED'], [422, 'PRICE_ABOVE_CEILING'], [422, 'VALIDATION_FAILED']] as const) {
      expect(listingErrorNeedsRefresh(problem(s, c)), c).toBe(false);
    }
    expect(listingErrorNeedsRefresh(null)).toBe(false);
  });
});
