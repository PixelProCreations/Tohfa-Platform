/**
 * Farmer Admin shell: which Home items and bottom tabs a user sees, and where
 * each one goes.
 *
 * One table, gated by docs/rbac.json codes, never by a role name. This only
 * decides what is worth rendering; every screen behind an item is authorised
 * again on the server (root CLAUDE.md 2.1). An item whose permission is held
 * but whose destination is not built yet stays visible and has no destination:
 * the host shows the "Not available" alert (owner rule: never hide a design
 * element just because it is not built).
 *
 * No React and no react-native import, so the rules are unit-testable in plain
 * Node (tests/farmer_admin_home_items.test.ts).
 */
import type { AuditListFilters } from '../audits/useAuditsData';
import type { Can } from '../../permissions/can';
import { FARMERS_ENTRY_CODE } from '../farmers/flow/farmersFlowNav';
import type { ListingView } from '../listings/listingsLogic';
import { dayRange, istDateOf, type IstDate } from './audit-schedule/scheduleFormat';

/** Matches the design: 5 tabs. */
export type FarmerAdminTab = 'Home' | 'Farmers' | 'Produce' | 'Audits' | 'More';

/** A bottom tab; `auditId` / `produceScreen` open the tab's flow deeper than its root. */
export interface FaTabDestination {
  tab: FarmerAdminTab;
  auditId?: string;
  produceScreen?: 'zoneBreakdown';
}

/**
 * The listing approval flow (ListingsFlow), drawn over Home: a view of the
 * queue, or one listing. Not a bottom tab, so back returns to Home.
 */
export interface FaListingsDestination {
  listings: ListingView;
  listingId?: string;
}

/**
 * The farmer-disputes flow (DisputesFlow), drawn over Home like the listings
 * flow: the list, or one dispute. Back returns to Home.
 */
export interface FaDisputesDestination {
  disputes: 'list';
  disputeId?: string;
}

/** Where an item goes. */
export type FaDestination = FaTabDestination | FaListingsDestination | FaDisputesDestination;

export function isListingsDestination(d: FaDestination): d is FaListingsDestination {
  return 'listings' in d;
}

export function isDisputesDestination(d: FaDestination): d is FaDisputesDestination {
  return 'disputes' in d;
}

interface FaItemDef {
  /** Every code is needed. Empty: rbac.json has no code for it yet, so it is always shown. */
  codes: readonly string[];
  /** Missing: a later phase builds it. */
  to?: FaDestination;
}

const AUDITS = ['audit.view'] as const;
const LISTINGS = ['listing.queue.view_pending'] as const;
const DISPUTES = ['dispute.farmer.mediate'] as const;
const PRODUCE = ['produce.calendar.view_consolidated'] as const;
const FARMERS = [FARMERS_ENTRY_CODE] as const;

const PENDING_QUEUE: FaListingsDestination = { listings: 'pending' };
const DISPUTE_LIST: FaDisputesDestination = { disputes: 'list' };

export const FA_HOME_ITEMS = {
  kpiPendingListings: { codes: LISTINGS, to: PENDING_QUEUE },
  kpiTodaysReviews: { codes: [] },
  kpiAuditSupport: { codes: AUDITS, to: { tab: 'Audits' } },
  kpiOpenDisputes: { codes: DISPUTES, to: DISPUTE_LIST },
  // The card shows the newest pending listing and opens it.
  cardPendingListing: { codes: LISTINGS, to: PENDING_QUEUE },
  // It reads and opens the queue (GET /admin/listings needs the queue code) and is about answering offers.
  cardCounterOffer: { codes: [...LISTINGS, 'listing.counter_offer.send'], to: { listings: 'countered' } },
  cardUpcomingAudit: { codes: AUDITS, to: { tab: 'Audits' } },
  // The card shows the newest open dispute and opens it.
  cardDispute: { codes: DISPUTES, to: DISPUTE_LIST },
  // "View All Listings" opens the queue; a listing row in the section opens that listing.
  listingsSection: { codes: LISTINGS, to: PENDING_QUEUE },
  activity: { codes: [] },
  quickReviewListings: { codes: LISTINGS, to: PENDING_QUEUE },
  quickFarmers: { codes: FARMERS, to: { tab: 'Farmers' } },
  quickAuditCalendar: { codes: AUDITS, to: { tab: 'Audits' } },
  quickDisputes: { codes: DISPUTES, to: DISPUTE_LIST },
  quickCropBreakdown: { codes: PRODUCE, to: { tab: 'Produce', produceScreen: 'zoneBreakdown' } },
  // The rating is read in the farmer detail, so the farmers list must open too.
  quickRatings: { codes: ['farmer.rating.view', FARMERS_ENTRY_CODE], to: { tab: 'Farmers' } },
  tabFarmers: { codes: FARMERS, to: { tab: 'Farmers' } },
  tabProduce: { codes: PRODUCE, to: { tab: 'Produce' } },
  tabAudits: { codes: AUDITS, to: { tab: 'Audits' } },
} as const satisfies Record<string, FaItemDef>;

export type FaHomeItemId = keyof typeof FA_HOME_ITEMS;

/** True when every code of the item is held. `can` denies everything until /auth/me answers (fail closed). */
export function canSeeFaItem(id: FaHomeItemId, can: Can): boolean {
  return FA_HOME_ITEMS[id].codes.every((code) => can(code));
}

/** The items that open the listing they show (the pending card, a row of the listings section). */
const OPENS_ITS_LISTING: readonly FaHomeItemId[] = ['cardPendingListing', 'listingsSection'];

/**
 * What pressing an item opens, or null when it is not built yet. The upcoming
 * audit card opens the audit it shows, and the pending listing card / a
 * listing row open their listing, and the dispute card opens its dispute;
 * before one is loaded they open the hub, the queue or the dispute list.
 */
export function faHomeDestination(id: FaHomeItemId, nextAuditId?: string, listingId?: string, disputeId?: string): FaDestination | null {
  const def: FaItemDef = FA_HOME_ITEMS[id];
  const to = def.to;
  if (to === undefined) return null;
  if (isDisputesDestination(to)) {
    return id === 'cardDispute' && disputeId !== undefined ? { ...to, disputeId } : to;
  }
  if (isListingsDestination(to)) {
    return OPENS_ITS_LISTING.includes(id) && listingId !== undefined ? { ...to, listingId } : to;
  }
  return id === 'cardUpcomingAudit' && nextAuditId !== undefined ? { ...to, auditId: nextAuditId } : to;
}

const TAB_ITEM: Partial<Record<FarmerAdminTab, FaHomeItemId>> = {
  Farmers: 'tabFarmers',
  Produce: 'tabProduce',
  Audits: 'tabAudits',
};

/** The tab to draw: a tab whose permission is missing draws Home instead of a flow that would be refused. */
export function resolveFaTab(tab: FarmerAdminTab, can: Can): FarmerAdminTab {
  const item = TAB_ITEM[tab];
  return item === undefined || canSeeFaItem(item, can) ? tab : 'Home';
}

/**
 * Android back at the shell. A sub-view closes onto the tab it was opened from
 * (Home or More); any other tab goes Home; Home is not ours, so App.tsx decides.
 * The listings and disputes flows answer their own back (a sheet closes first,
 * then a screen pops, then they call onBack, which returns to where they were
 * opened), so the shell stays out of their way.
 */
export function faShellBack(
  tab: FarmerAdminTab,
  subViewOpen: boolean,
  listingsOpen = false,
  disputesOpen = false,
): 'closeSubView' | 'goHome' | null {
  if (listingsOpen || disputesOpen) return null;
  if (subViewOpen) return 'closeSubView';
  return tab === 'Home' ? null : 'goHome';
}

const QUICK_GRID_COLUMNS = 3;

/** Empty cells that complete the last row, so a hidden tile never stretches the ones left. */
export function quickGridFillers(visibleTiles: number): number {
  return (QUICK_GRID_COLUMNS - (visibleTiles % QUICK_GRID_COLUMNS)) % QUICK_GRID_COLUMNS;
}

/**
 * The audits a Farmer Admin still has to support: SCHEDULED, from the start of
 * today (IST), soonest first. The server keeps it to their own zones. Starting
 * at midnight rather than "now" keeps the query key stable for the day and
 * keeps today's audit that has not been started yet.
 */
export function faUpcomingAuditsQuery(now: Date): AuditListFilters {
  const { scheduledFrom } = dayRange(istDateOf(now) as IstDate);
  return { status: ['SCHEDULED'], scheduledFrom, sort: 'scheduledFor', limit: 100 };
}
