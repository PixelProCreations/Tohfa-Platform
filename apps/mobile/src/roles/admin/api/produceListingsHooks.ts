/**
 * Live data for the Produce listings screen. A thin wrapper over ./hooks.ts;
 * every decision lives in ./produceListings.ts or
 * screens/produce-listings/produceListingsLogic.ts (tested), since hooks
 * cannot be rendered on their own in this app's plain-Node vitest.
 *
 * `{ enabled }` lets the screen fetch nothing when
 * `can('listing.queue.view_pending')` denies. The server still decides (root
 * CLAUDE.md 2.1). Read-only: there is no write here.
 */
import { useCursorList, type CursorList } from './hooks';
import {
  listProduceListings,
  produceListingKeys,
  type ProduceListingDto,
  type ProduceListingPage,
  type ProduceListingStatus,
} from './produceListings';

export interface ProduceListingsHookOptions {
  /** false: nothing is fetched and nothing is loading. Default true. */
  enabled?: boolean | undefined;
}

/** Module-level so useCursorList's memo sees a stable mapper. */
function identity(dto: ProduceListingDto): ProduceListingDto {
  return dto;
}

/** GET /admin/listings, cursor paged, filtered by `status` (undefined = every status). */
export function useProduceListings(
  status: ProduceListingStatus | undefined,
  options: ProduceListingsHookOptions = {},
): CursorList<ProduceListingDto, ProduceListingPage> {
  return useCursorList<ProduceListingDto, ProduceListingDto, ProduceListingPage>(
    produceListingKeys.list(status),
    (cursor, signal) => listProduceListings({ status, cursor }, signal),
    identity,
    { enabled: options.enabled ?? true },
  );
}
