/**
 * Farmer Admin Home: which buttons, KPIs, cards and tabs a user sees and where
 * each one goes (screens/dashboard/farmerAdminHomeItems.ts). Pure, plain Node.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeCan } from '../permissions/can';
import {
  FA_HOME_ITEMS,
  canSeeFaItem,
  faHomeDestination,
  faShellBack,
  isDisputesDestination,
  isListingsDestination,
  quickGridFillers,
  resolveFaTab,
  type FaHomeItemId,
} from '../screens/dashboard/farmerAdminHomeItems';

const RBAC = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../../docs/rbac.json'), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const grantOf = (code: string) => RBAC.permissions.find((p) => p.code === code)?.grants['FARMER_ADMIN'] ?? 'none';
const held = RBAC.permissions.filter((p) => (p.grants['FARMER_ADMIN'] ?? 'none') !== 'none').map((p) => p.code);
const ids = Object.keys(FA_HOME_ITEMS) as FaHomeItemId[];

const EXPECTED: Record<FaHomeItemId, readonly string[]> = {
  kpiPendingListings: ['listing.queue.view_pending'],
  kpiTodaysReviews: [],
  kpiAuditSupport: ['audit.view'],
  kpiOpenDisputes: ['dispute.farmer.mediate'],
  cardPendingListing: ['listing.queue.view_pending'],
  // Phase 3: the card reads and opens the listing queue, so it needs the queue code too.
  cardCounterOffer: ['listing.queue.view_pending', 'listing.counter_offer.send'],
  cardUpcomingAudit: ['audit.view'],
  cardDispute: ['dispute.farmer.mediate'],
  listingsSection: ['listing.queue.view_pending'],
  activity: [],
  quickReviewListings: ['listing.queue.view_pending'],
  quickFarmers: ['farmer.profile.view_all'],
  quickAuditCalendar: ['audit.view'],
  quickDisputes: ['dispute.farmer.mediate'],
  quickCropBreakdown: ['produce.calendar.view_consolidated'],
  quickRatings: ['farmer.rating.view', 'farmer.profile.view_all'],
  tabFarmers: ['farmer.profile.view_all'],
  tabProduce: ['produce.calendar.view_consolidated'],
  tabAudits: ['audit.view'],
};

describe('Farmer Admin home: permission table', () => {
  it('maps every item to exactly the agreed codes', () => {
    expect(Object.fromEntries(ids.map((id) => [id, FA_HOME_ITEMS[id].codes]))).toEqual(EXPECTED);
  });

  it('every code exists in docs/rbac.json and is granted to FARMER_ADMIN, so the real role sees every item', () => {
    for (const code of new Set(ids.flatMap((id) => FA_HOME_ITEMS[id].codes))) expect(grantOf(code), code).not.toBe('none');
    for (const id of ids) expect(canSeeFaItem(id, makeCan(held)), id).toBe(true);
  });

  it('removing any one of its codes hides an item, and only items that need that code', () => {
    for (const code of new Set(Object.values(EXPECTED).flat())) {
      const can = makeCan(held.filter((c) => c !== code));
      for (const id of ids) expect(canSeeFaItem(id, can), `${id} without ${code}`).toBe(!EXPECTED[id].includes(code));
    }
  });

  it('fails closed with no permissions: only the two items without a code remain', () => {
    expect(ids.filter((id) => canSeeFaItem(id, makeCan(null)))).toEqual(['kpiTodaysReviews', 'activity']);
  });
});

describe('Farmer Admin home: destinations', () => {
  it('audit items open Audits; the card opens the loaded audit itself', () => {
    expect(faHomeDestination('quickAuditCalendar', 'a1')).toEqual({ tab: 'Audits' });
    expect(faHomeDestination('kpiAuditSupport', 'a1')).toEqual({ tab: 'Audits' });
    expect(faHomeDestination('cardUpcomingAudit', 'a1')).toEqual({ tab: 'Audits', auditId: 'a1' });
    expect(faHomeDestination('cardUpcomingAudit', undefined)).toEqual({ tab: 'Audits' });
  });

  it('Crop Breakdown opens Produce at zoneBreakdown; Ratings and View Farmers open Farmers', () => {
    expect(faHomeDestination('quickCropBreakdown')).toEqual({ tab: 'Produce', produceScreen: 'zoneBreakdown' });
    expect(faHomeDestination('quickRatings')).toEqual({ tab: 'Farmers' });
    expect(faHomeDestination('quickFarmers')).toEqual({ tab: 'Farmers' });
  });

  it('items of later phases have no destination (the "Not available" alert)', () => {
    for (const id of ['kpiTodaysReviews', 'activity'] as const) {
      expect(faHomeDestination(id), id).toBeNull();
    }
  });

  it('Phase 4: the disputes KPI and Review Disputes open the disputes list', () => {
    for (const id of ['kpiOpenDisputes', 'quickDisputes'] as const) {
      expect(faHomeDestination(id), id).toEqual({ disputes: 'list' });
    }
  });

  it('Phase 4: the dispute card opens that exact dispute, or the list before one is loaded', () => {
    expect(faHomeDestination('cardDispute', undefined, undefined, 'D1')).toEqual({ disputes: 'list', disputeId: 'D1' });
    expect(faHomeDestination('cardDispute')).toEqual({ disputes: 'list' });
    // A dispute id never travels onto another item.
    expect(faHomeDestination('quickDisputes', undefined, undefined, 'D1')).toEqual({ disputes: 'list' });
    expect(faHomeDestination('kpiPendingListings', undefined, undefined, 'D1')).toEqual({ listings: 'pending' });
    expect(isDisputesDestination({ disputes: 'list' })).toBe(true);
    expect(isDisputesDestination({ listings: 'pending' })).toBe(false);
    expect(isListingsDestination({ disputes: 'list' })).toBe(false);
  });

  it('Phase 3: the listing KPI, Review Listings and View All Listings open the pending queue', () => {
    for (const id of ['kpiPendingListings', 'quickReviewListings', 'listingsSection'] as const) {
      expect(faHomeDestination(id), id).toEqual({ listings: 'pending' });
    }
  });

  it('Phase 3: the pending listing card and a listing row open that exact listing', () => {
    expect(faHomeDestination('cardPendingListing', undefined, 'L1')).toEqual({ listings: 'pending', listingId: 'L1' });
    expect(faHomeDestination('listingsSection', undefined, 'L2')).toEqual({ listings: 'pending', listingId: 'L2' });
    // Before a listing is loaded the card opens the queue.
    expect(faHomeDestination('cardPendingListing')).toEqual({ listings: 'pending' });
  });

  it('Phase 3: Counter Offer Response opens the countered view', () => {
    expect(faHomeDestination('cardCounterOffer')).toEqual({ listings: 'countered' });
  });

  it('a listing id never travels onto a non-listing item, nor an audit id onto a listing item', () => {
    expect(faHomeDestination('quickFarmers', undefined, 'L1')).toEqual({ tab: 'Farmers' });
    expect(faHomeDestination('cardUpcomingAudit', 'a1', 'L1')).toEqual({ tab: 'Audits', auditId: 'a1' });
    expect(faHomeDestination('kpiPendingListings', 'a1', 'L1')).toEqual({ listings: 'pending' });
  });

  it('isListingsDestination tells a listings destination from a tab', () => {
    expect(isListingsDestination({ listings: 'countered' })).toBe(true);
    expect(isListingsDestination({ tab: 'Home' })).toBe(false);
  });
});

describe('Farmer Admin shell: tab guard, back and grid', () => {
  it('a tab without its permission falls back to Home', () => {
    expect(resolveFaTab('Audits', makeCan([]))).toBe('Home');
    expect(resolveFaTab('Produce', makeCan(['audit.view']))).toBe('Home');
    expect(resolveFaTab('Farmers', makeCan([]))).toBe('Home');
    expect(resolveFaTab('Audits', makeCan(['audit.view']))).toBe('Audits');
    expect(resolveFaTab('More', makeCan([]))).toBe('More');
  });

  it('back closes a sub-view onto its own tab, then a tab goes Home, then Home is not handled', () => {
    expect(faShellBack('More', true)).toBe('closeSubView');
    expect(faShellBack('Home', true)).toBe('closeSubView');
    expect(faShellBack('Audits', false)).toBe('goHome');
    expect(faShellBack('More', false)).toBe('goHome');
    expect(faShellBack('Home', false)).toBeNull();
  });

  it('Phase 3: while the listings flow is open the shell does not answer back; the flow does', () => {
    expect(faShellBack('Home', false, true)).toBeNull();
    expect(faShellBack('Home', true, true)).toBeNull();
  });

  it('Phase 4: while the disputes flow is open (from Home or More) the shell does not answer back; the flow does', () => {
    expect(faShellBack('Home', false, false, true)).toBeNull();
    expect(faShellBack('More', true, false, true)).toBeNull();
  });

  it('the quick grid is padded to full rows of three', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(quickGridFillers)).toEqual([0, 2, 1, 0, 2, 1, 0]);
  });
});
