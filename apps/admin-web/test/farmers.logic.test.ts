/** Farmers Management mapping (farmers.logic.ts). Run with `pnpm test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FARMER_LIST_MAX_LIMIT,
  listQueryParams,
  matchesClientFilters,
  toDetail,
  toFarmingMethod,
  toListItem,
  toSummary,
} from '../src/app/features/farmers/farmers.logic';

const item = {
  id: 'f1',
  tohfaFarmerId: 'TOHFA-F-2026-0001',
  fullName: 'A',
  mobile: '+919812345678',
  accountStatus: 'ACTIVE',
  applicationStatus: 'APPROVED',
  kycStatus: 'VERIFIED',
  zone: null,
  overallRating: null,
  ratingTier: null,
  landLocationCount: 1,
  isMarketBlocked: false,
  createdAt: '2026-01-01T00:00:00Z',
  farmingType: ' organic ',
  village: 'Kotagiri',
  areaAcres: '3.75',
} as const;

describe('farmers.logic', () => {
  it('maps free-text farmingType to the web enum only when it matches', () => {
    assert.equal(toFarmingMethod('ORGANIC'), 'Organic');
    assert.equal(toFarmingMethod('Zero budget'), undefined);
    assert.equal(toFarmingMethod(null), undefined);
  });

  it('drops API-only fields and derives farmingMethod on list items', () => {
    const out = toListItem({ ...item } as never);
    assert.equal(out.farmingMethod, 'Organic');
    assert.equal('farmingType' in out, false);
    assert.equal('areaAcres' in out, false);
  });

  it('maps detail farmingType', () => {
    const out = toDetail({ id: 'x', farmingType: 'Natural' } as never);
    assert.equal(out.farmingMethod, 'Natural');
  });

  it('builds query params: trims q, skips blanks, clamps limit', () => {
    assert.deepEqual(listQueryParams({ q: '  ravi ', status: 'ACTIVE', zoneId: '', limit: 500 }), {
      q: 'ravi',
      status: 'ACTIVE',
      limit: String(FARMER_LIST_MAX_LIMIT),
    });
    assert.deepEqual(listQueryParams({ q: '   ' }), {});
  });

  it('applies the filters the server lacks to the page', () => {
    const li = toListItem({ ...item } as never);
    assert.equal(matchesClientFilters(li, { kycStatus: 'VERIFIED' }), true);
    assert.equal(matchesClientFilters(li, { kycStatus: 'PENDING' }), false);
    assert.equal(matchesClientFilters(li, { farmingMethod: 'Natural' }), false);
  });

  it('defaults a missing summary to zeros, not a guess', () => {
    const s = toSummary(undefined);
    assert.equal(s.totalFarmers, 0);
    assert.deepEqual(s.zones, []);
  });
});
