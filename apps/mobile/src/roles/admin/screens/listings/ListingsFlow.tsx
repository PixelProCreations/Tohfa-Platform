/**
 * ListingsFlow: the listing approval flow any admin host mounts. The Super
 * Admin and Tohfa Admin dashboards open it on the queue; the Farmer Admin Home
 * opens it on the queue, on the countered view, or on one listing.
 *
 * In the design this flow is one screen, the Listing Approval Queue; the
 * other produce screens on the design branch (ProduceListings,
 * ProduceListingDetails, ReviewProduceListing, ListingHistory,
 * FarmerCounterOffer) are opened from the warehouse receiving flow, not from
 * this queue. One listing opened from a host is the same screen showing that
 * listing's card only, so back from it leaves the flow (to where it was opened).
 *
 * Who sees what is decided by `can` (rbac.json codes from GET /auth/me) and
 * by the server; no role name appears here. A missing `can` denies.
 *
 * The flow root hosts the one TohfaToast so a success toast survives the
 * sheet closing under it; toasts are raised only after the server answered.
 */
import React, { useState } from 'react';
import { useAdminListing } from '../../api/listingsHooks';
import { TohfaToast, type ToastData } from '../../components/TohfaToast';
import type { Can } from '../../permissions/can';
import { ListingApprovalQueueScreen, type ListingApprovalQueueScreenProps } from './ListingApprovalQueueScreen';
import { listingAccess, type ListingView } from './listingsLogic';

export interface ListingsFlowProps {
  /** The signed-in admin's permission check (makeCan(/auth/me permissions)). Required: no default grant exists. */
  can: Can;
  /** Leaves the flow (back from its root screen). */
  onBack: () => void;
  /**
   * The caller's own warehouse, when it has one: the query cache key (BR-30)
   * and the approve destination. Without it a caller with
   * `warehouse.all.view` picks one, and a caller without that code sends none
   * (the server uses the listing's zone warehouse, BR-332).
   */
  warehouseId?: string | undefined;
  /** The view to open on: awaiting review (default) or countered. */
  view?: ListingView | undefined;
  /** Open on this one listing (GET /admin/listings/{id}). */
  listingId?: string | undefined;
}

export function ListingsFlow({ can, onBack, warehouseId, view, listingId }: ListingsFlowProps) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const screen: ListingApprovalQueueScreenProps = { can, onBack, warehouseId, showToast: setToast, initialView: view };
  return (
    <>
      {listingId === undefined ? <ListingApprovalQueueScreen {...screen} /> : <OneListing listingId={listingId} screen={screen} />}
      <TohfaToast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

/** Reads the one listing (only when the caller may view the queue) and hands it to the queue screen. */
function OneListing({ listingId, screen }: { listingId: string; screen: ListingApprovalQueueScreenProps }) {
  const focus = useAdminListing(listingId, { enabled: listingAccess(screen.can).view });
  return <ListingApprovalQueueScreen {...screen} focus={focus} />;
}
