/** Farmer directory view logic (farmer-directory.logic.ts). Run with `pnpm test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RATING_TIER_CODES,
  directoryKpis,
  directoryQuery,
  directoryTitle,
  hasActiveFilters,
  kycDisplay,
  ratingDisplay,
  statusDisplay,
  zoneBarPercent,
} from '../src/app/features/farmers/farmer-directory.logic';
import { listQueryParams, toSummary } from '../src/app/features/farmers/farmers.logic';

const NONE = { search: '', zoneId: '', status: '', ratingTier: '' } as const;

describe('farmer directory: rating (BR-04, BR-06)', () => {
  it('BR-06: shows the 0-100 score as sent, never a 0-5 figure', () => {
    assert.equal(ratingDisplay(82, { code: 'GOOD', label: 'Good' })?.score, '82/100');
    assert.equal(ratingDisplay(4, null)?.score, '4/100');
    assert.equal(ratingDisplay(0, null)?.score, '0/100');
  });

  it('is null for a farmer never rated', () => {
    assert.equal(ratingDisplay(null, null), null);
  });

  it('BR-04: the tier is the one the server resolved, never derived from the score', () => {
    const tiers = RATING_TIER_CODES.map((code) => ratingDisplay(50, { code, label: 'x' })?.tier);
    assert.deepEqual(tiers, ['Poor', 'Moderate', 'Good', 'Excellent']);
    assert.equal(ratingDisplay(95, null)?.tier, null);
  });

  it('falls back to the server label for a tier code this build does not know', () => {
    assert.equal(ratingDisplay(50, { code: 'PLATINUM', label: 'Platinum' })?.tier, 'Platinum');
  });
});

describe('farmer directory: status and KYC labels', () => {
  it('labels the account status as mobile does', () => {
    assert.deepEqual(
      ['ACTIVE', 'PENDING', 'DISABLED', 'OTHER'].map((s) => statusDisplay(s).label),
      ['Active', 'Pending', 'Disabled', 'Unknown'],
    );
  });

  it('labels KYC as mobile does; an unknown value is never shown as verified', () => {
    assert.deepEqual(
      ['VERIFIED', 'PENDING', 'REJECTED', 'OTHER'].map((s) => kycDisplay(s).label),
      ['KYC Verified', 'KYC Pending', 'KYC Rejected', '—'],
    );
  });
});

describe('farmer directory: filters to request params', () => {
  it('sends zone, status, rating tier, search and cursor to the server', () => {
    const query = directoryQuery({ search: ' ravi ', zoneId: 'z1', status: 'DISABLED', ratingTier: 'GOOD' }, 20, 'c1');
    assert.deepEqual(listQueryParams(query), {
      q: 'ravi',
      zoneId: 'z1',
      status: 'DISABLED',
      ratingTier: 'GOOD',
      cursor: 'c1',
      limit: '20',
    });
  });

  it('omits blank filters', () => {
    assert.deepEqual(directoryQuery({ ...NONE, search: '  ' }, 20), { limit: 20 });
  });

  it('knows whether any filter is active, for the empty state wording', () => {
    assert.equal(hasActiveFilters({ ...NONE, search: '  ' }), false);
    assert.equal(hasActiveFilters({ ...NONE, ratingTier: 'POOR' }), true);
    assert.equal(hasActiveFilters({ ...NONE, search: 'a' }), true);
  });
});

describe('farmer directory: KPIs per scope (mobile AdminAllFarmersScreen)', () => {
  const summary = toSummary({
    totalFarmers: 1,
    pendingApplications: 2,
    activeFarmers: 3,
    deactivatedFarmers: 4,
    inactiveFarmers: 5,
    expiredCertifications: 6,
    activeSubscriptions: 7,
    approvalInbox: 8,
  });

  it('Super Admin and TOHFA Admin get the eight cards, in the mobile order', () => {
    assert.deepEqual(
      directoryKpis(true).map((k) => [k.label, k.value(summary)]),
      [
        ['Total Farmers', 1],
        ['Pending Applications', 2],
        ['Active Farmers', 3],
        ['Deactivated', 4],
        ['Inactive', 5],
        ['Expired Certifications', 6],
        ['Subscription Overview', 7],
        ['Approval Inbox', 8],
      ],
    );
    assert.equal(directoryTitle(true), 'Farmers Management');
  });

  it('scoped admins get the four cards', () => {
    assert.deepEqual(
      directoryKpis(false).map((k) => [k.label, k.value(summary)]),
      [
        ['All farmers', 1],
        ['Active', 3],
        ['Pending application', 2],
        ['Inactive', 5],
      ],
    );
    assert.equal(directoryTitle(false), 'Farmer Management');
  });

  it('turns a zone ratio into a bar width inside 0-100', () => {
    assert.deepEqual([0, 0.254, 1, 1.5].map(zoneBarPercent), [0, 25, 100, 100]);
  });
});
