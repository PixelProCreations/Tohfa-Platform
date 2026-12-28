/** Market & Pricing: views in the URL, Back, permissions, Idempotency-Key lifetime and request addresses. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bodyFingerprint, createIdempotencyKeyCache } from '../src/app/features/pricing/pricing-idempotency.logic';
import { fairPriceQuery, IDEMPOTENCY_HEADER, idempotencyHeaders, listingPath } from '../src/app/features/pricing/pricing-api.logic';
import { canOpen, parentTarget, parsePricingView, PERM, pricingQueryParams, PRICING_VIEWS } from '../src/app/features/pricing/pricing-views.logic';

const only = (...codes: string[]) => (code: string): boolean => codes.includes(code);

describe('views', () => {
  it('opens the home for an unknown or removed tab', () => {
    for (const raw of [undefined, null, '', 'overview', 'categories-grades', 'nope']) assert.equal(parsePricingView(raw), 'home');
    assert.equal(parsePricingView('listings'), 'listings');
    assert.equal(parsePricingView('fair-prices'), 'fair-prices');
  });
  it('writes only what is set', () => {
    assert.deepEqual(pricingQueryParams({ view: 'home' }), {});
    assert.deepEqual(pricingQueryParams({ view: 'history', cropId: 'c1', grade: 'GRADE_2', from: 'fair-prices' }), { tab: 'history', cropId: 'c1', grade: 'GRADE_2', from: 'fair-prices' });
  });
  it('goes Back where the mobile flow goes', () => {
    assert.equal(parentTarget({ view: 'home' }), null);
    assert.deepEqual(parentTarget({ view: 'listings' }), { view: 'home' });
    assert.deepEqual(parentTarget({ view: 'edit-retail', cropId: 'c1' }), { view: 'retail-prices' });
    assert.deepEqual(parentTarget({ view: 'breakdown' }), { view: 'retail-prices' });
    assert.deepEqual(parentTarget({ view: 'set-ceiling' }), { view: 'home' });
    assert.deepEqual(parentTarget({ view: 'set-ceiling', from: 'fair-prices' }), { view: 'fair-prices' });
    assert.deepEqual(parentTarget({ view: 'bulk-update', from: 'fair-prices' }), { view: 'fair-prices' });
    assert.deepEqual(parentTarget({ view: 'history', cropId: 'c1', from: 'fair-prices' }), { view: 'fair-prices' });
    assert.deepEqual(parentTarget({ view: 'history', cropId: 'c1' }), { view: 'history' });
    assert.equal(parentTarget({ view: 'fair-prices', from: 'dashboard' }), null);
  });
});

describe('permission gating', () => {
  it('uses the codes of the endpoints', () => {
    assert.deepEqual(PERM, {
      fairView: 'pricing.fair_price.view',
      fairSet: 'pricing.fair_price.set',
      fairBulk: 'pricing.fair_price.bulk_update',
      retailView: 'pricing.retail_price.view',
      retailSet: 'pricing.retail_price.set',
      listingView: 'listing.queue.view_pending',
      listingApprove: 'listing.approve',
      listingReject: 'listing.reject',
      listingCounter: 'listing.counter_offer.send',
      crops: 'admin.crop_taxonomy.manage',
      warehouses: 'warehouse.all.view',
    });
  });
  it('fails closed', () => {
    for (const view of PRICING_VIEWS) assert.equal(canOpen(view, () => false), false, view);
  });
  it('opens each view with its own code only', () => {
    const reader = only(PERM.fairView);
    assert.equal(canOpen('fair-prices', reader), true);
    assert.equal(canOpen('history', reader), true);
    assert.equal(canOpen('retail-prices', reader), false);
    assert.equal(canOpen('set-ceiling', reader), false);
    assert.equal(canOpen('bulk-update', reader), false);
    assert.equal(canOpen('listings', reader), false);
    assert.equal(canOpen('edit-retail', only(PERM.fairView, PERM.retailView)), false);
    assert.equal(canOpen('edit-retail', only(PERM.retailView, PERM.retailSet)), true);
    assert.equal(canOpen('listings', only(PERM.listingView)), true);
  });
});

describe('Idempotency-Key', () => {
  it('replays the key for the same request, whatever the key order, and mints one for another', () => {
    let n = 0;
    const cache = createIdempotencyKeyCache(() => `k${(n += 1)}`);
    const first = cache.keyFor(bodyFingerprint({ a: 1, b: { c: 2, d: 3 } }));
    assert.equal(cache.keyFor(bodyFingerprint({ b: { d: 3, c: 2 }, a: 1 })), first);
    assert.notEqual(cache.keyFor(bodyFingerprint({ a: 2, b: { c: 2, d: 3 } })), first);
  });
  it('mints a new key once the action is finished, even for the same body', () => {
    let n = 0;
    const cache = createIdempotencyKeyCache(() => `k${(n += 1)}`);
    const first = cache.keyFor('x');
    cache.reset();
    assert.notEqual(cache.keyFor('x'), first);
  });
  it('makes a UUID v4 by default', () => {
    assert.match(createIdempotencyKeyCache().keyFor('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('travels in the header', () => {
    assert.equal(IDEMPOTENCY_HEADER, 'Idempotency-Key');
    assert.deepEqual(idempotencyHeaders('k1'), { 'Idempotency-Key': 'k1' });
  });
});

describe('addresses', () => {
  it('drops unset filters', () => {
    assert.deepEqual(fairPriceQuery({ grade: 'GRADE_1', categoryId: undefined, effectiveOn: '2026-12-27', limit: 100 }), { grade: 'GRADE_1', effectiveOn: '2026-12-27', limit: '100' });
  });
  it('addresses the listing decisions', () => {
    assert.equal(listingPath('a/b', 'counter-offers'), '/v1/admin/listings/a%2Fb/counter-offers');
  });
});
