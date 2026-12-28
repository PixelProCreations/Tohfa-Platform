/**
 * Farmer subscription tab logic. Run with `npm run test:unit`.
 * Pins the web mapping to the Super Admin mobile module (Dev: api/farmerSubscription.ts,
 * api/farmerMappers.ts toFarmerSubscription): the GET shape, the {days, reason} and {reason} bodies.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays,
  buildExtendBody,
  buildWaiveBody,
  daysBetween,
  isoDay,
  toFarmerSubscriptionView,
} from '../src/app/features/farmers/farmer-subscription.logic';

describe('toFarmerSubscriptionView', () => {
  it('maps a current subscription and cuts the timestamps to calendar days', () => {
    const v = toFarmerSubscriptionView({
      farmerId: 'f1',
      current: { tier: 'PAID', status: 'ACTIVE', periodStart: '2026-01-01T00:00:00.000Z', periodEnd: '2026-12-31T00:00:00.000Z' },
      freeTierLimits: { enforced: true, listingLimit: 5 },
    });
    assert.deepEqual(v, {
      hasSubscription: true,
      tier: 'PAID',
      status: 'ACTIVE',
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      limitsEnforced: true,
      listingLimit: 5,
    });
  });

  it('BR-14: no subscription and the gate off keeps every value null, never a number', () => {
    const v = toFarmerSubscriptionView({ farmerId: 'f1', current: null, freeTierLimits: { enforced: false, listingLimit: null } });
    assert.equal(v.hasSubscription, false);
    assert.equal(v.tier, null);
    assert.equal(v.periodEnd, null);
    assert.equal(v.listingLimit, null);
    assert.equal(v.limitsEnforced, false);
  });
});

describe('date helpers', () => {
  it('adds days in UTC across a month and a leap day', () => {
    assert.equal(addDays('2026-01-31', 30), '2026-03-02');
    assert.equal(addDays('2028-02-28', 2), '2028-03-01');
  });
  it('counts whole days between two calendar dates', () => {
    assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
    assert.equal(daysBetween('2026-01-01', '2027-01-01'), 365);
  });
  it('isoDay tolerates null and short values', () => {
    assert.equal(isoDay(null), null);
    assert.equal(isoDay('2026'), null);
    assert.equal(isoDay('2026-05-04T10:00:00Z'), '2026-05-04');
  });
});

describe('write bodies', () => {
  it('extend sends the day gap and the trimmed reason', () => {
    assert.deepEqual(buildExtendBody('2026-11-20', '2026-12-20', '  goodwill  '), { days: 30, reason: 'goodwill' });
  });
  it('waive sends only the trimmed reason', () => {
    assert.deepEqual(buildWaiveBody(' outage '), { reason: 'outage' });
  });
});
