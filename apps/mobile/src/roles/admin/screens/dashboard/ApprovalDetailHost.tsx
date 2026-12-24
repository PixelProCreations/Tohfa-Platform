/**
 * Opens the detail of one Approvals Inbox row (SA-M2-S04 -> its entity's own
 * screen). Every row carries its entity `id` and `type`; each type goes to the
 * live detail screen that already owns that entity's read and decisions:
 *
 *   payout              ApprovalDetailPayoutScreen        GET /admin/payouts/{id}
 *   transfer            TransfersFlow @ TransferDetail    GET /warehouse-transfers/{id}
 *   stock               InventoryFlow @ M3S17             GET /admin/stock-adjustments/{id}
 *   farmer_application  AdminApplicationDetailScreen      GET /admin/farmer-applications/{id}
 *   listing             ListingsFlow (one listing)        GET /admin/listings/{id}
 *   promotion           AdminRequestsApprovalScreen       GET /admin/promotions (the one request)
 *
 * Each of those screens checks its own rbac codes and the server checks again;
 * this host adds no permission logic. Back (and a finished decision) returns to
 * the inbox through `onBack`.
 */
import React, { useMemo, useState } from 'react';
import type { Can } from '../../permissions/can';
import type { WarehouseScope } from '../warehouse';
import { TransfersFlow } from '../warehouse/transfers/TransfersFlow';
import { InventoryFlow } from '../warehouse/inventory/InventoryFlow';
import { ListingsFlow } from '../listings/ListingsFlow';
import { AdminApplicationDetailScreen } from '../registration/AdminApplicationDetailScreen';
import { AdminApplicationRejectScreen } from '../registration/AdminApplicationRejectScreen';
import { AdminRequestsApprovalScreen } from './AdminRequestsApprovalScreen';
import { ApprovalDetailPayoutScreen } from './ApprovalDetailPayoutScreen';
import type { ApprovalItem } from './ApprovalsInboxScreen';

export interface ApprovalDetailHostProps {
  item: Pick<ApprovalItem, 'id' | 'type'>;
  can: Can;
  /** The Super Admin's all-warehouses scope (what the dashboard's other flows get). */
  scope: WarehouseScope;
  /** Back to the inbox. */
  onBack: () => void;
}

export function ApprovalDetailHost({ item, can, scope, onBack }: ApprovalDetailHostProps) {
  // Stable route params: the flows restart their stack when these change identity.
  const transferParams = useMemo(() => ({ transferId: item.id }), [item.id]);
  const adjustmentParams = useMemo(() => ({ adjustmentId: item.id }), [item.id]);

  switch (item.type) {
    case 'payout':
      return <ApprovalDetailPayoutScreen payoutId={item.id} can={can} onBack={onBack} onDecided={onBack} />;
    case 'transfer':
      return (
        <TransfersFlow scope={scope} can={can} initialScreen="TransferDetail" initialParams={transferParams} onBack={onBack} />
      );
    case 'stock':
      return <InventoryFlow scope={scope} can={can} initialScreen="M3S17" initialParams={adjustmentParams} onBack={onBack} />;
    case 'farmer_application':
      return <ApplicationReview applicationId={item.id} can={can} onBack={onBack} />;
    case 'listing':
      return <ListingsFlow can={can} listingId={item.id} onBack={onBack} />;
    case 'promotion':
      return <AdminRequestsApprovalScreen can={can} focusRequestId={item.id} onBack={onBack} onRequestHandled={onBack} />;
  }
}

/** Application detail, with its Reject screen as a second step (as FarmerManagementFlow does). */
function ApplicationReview({ applicationId, can, onBack }: { applicationId: string; can: Can; onBack: () => void }) {
  const [rejecting, setRejecting] = useState(false);
  if (rejecting) {
    return (
      <AdminApplicationRejectScreen
        applicationId={applicationId}
        can={can}
        onBack={() => setRejecting(false)}
        onConfirmReject={onBack}
      />
    );
  }
  return (
    <AdminApplicationDetailScreen
      applicationId={applicationId}
      can={can}
      onBack={onBack}
      onApproved={onBack}
      onReject={() => setRejecting(true)}
    />
  );
}
