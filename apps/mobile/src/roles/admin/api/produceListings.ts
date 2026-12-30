/**
 * Every produce listing, any status, for the TOHFA Home "Produce list" quick
 * action: GET /admin/listings (docs/openapi.yaml listPendingListings,
 * x-permission listing.queue.view_pending, BR-29 / BR-227). `status` is
 * optional; omitted, the server returns ALL statuses
 * (apps/api/src/modules/listings/counter-offers.repo.ts).
 *
 * WHY a separate module from ./listings.ts: that one is the approval queue
 * (PENDING_APPROVAL only) and its `ListingQueueStatus` filter type stops at
 * WITHDRAWN. The openapi `ListingStatus` filter also accepts EXPIRED and
 * FULFILLED, which an all-listings screen needs, so this module carries its own
 * status union instead of widening the queue's type under its other callers.
 *
 * Cache key: under the listings module (adminKeys.module(LISTINGS_MODULE)) with
 * its own `resource`, so it never shares an entry with the approval queue, yet
 * an approve / reject / counter (which invalidates that whole module) refetches
 * this list too: a listing opened from here and approved shows its new status
 * on return. Kept in this file so ./queryKeys.ts is not edited.
 *
 * No UI imports.
 */
import { adminGet } from './http';
import type { AdminListingDto, AdminListingPage } from './listings';
import { adminKeys, LISTINGS_MODULE } from './queryKeys';

/**
 * The openapi `ListingStatus` values an admin can filter the list on, in
 * lifecycle order. DRAFT is left out: it is the farmer's unsubmitted state, and
 * the API's own filter (counter-offers.schema.ts listAdminQueueQuery) rejects it.
 */
export const PRODUCE_LISTING_STATUSES = [
  'PENDING_APPROVAL',
  'COUNTER_OFFERED',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
  'FULFILLED',
] as const;
export type ProduceListingStatus = (typeof PRODUCE_LISTING_STATUSES)[number];

/** Rows per page requested (server default 20, max 100). A transport page size, not a business threshold. */
export const PRODUCE_LISTINGS_PAGE_SIZE = 20;

/** openapi `AdminListing`, plus the `Listing` fields the queue DTO does not type. */
export type ProduceListingDto = AdminListingDto & {
  /** YYYY-MM-DD, when the farmer can hand the produce over. */
  availableFrom?: string | null | undefined;
};

export type ProduceListingPage = Omit<AdminListingPage, 'items'> & { items: ProduceListingDto[] };

export interface ListProduceListingsParams {
  /** undefined = every status. */
  status?: ProduceListingStatus | undefined;
  cursor?: string | undefined;
}

export function listProduceListings(params: ListProduceListingsParams = {}, signal?: AbortSignal): Promise<ProduceListingPage> {
  return adminGet<ProduceListingPage>(
    '/admin/listings',
    { status: params.status, cursor: params.cursor, limit: PRODUCE_LISTINGS_PAGE_SIZE },
    signal,
  );
}

export const produceListingKeys = {
  /** Unset status is null so the key shape is stable. No warehouse: the listing scope is the server's (BR-227). */
  list: (status: ProduceListingStatus | undefined) =>
    adminKeys.scoped(LISTINGS_MODULE, undefined, { resource: 'produceListings', status: status ?? null }),
};
