/**
 * Approval Inbox and the item a row opens. The inbox only reads; each kind is
 * decided on its own existing screen, which checks its own codes, and the
 * server checks again. Back from an item (or a finished decision) returns to
 * the inbox, whose reads are refreshed: a decision there changes what waits.
 */
import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { adminKeys } from '../../api/queryKeys';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { ListingsFlow } from '../listings/ListingsFlow';
import { AdminApplicationDetailScreen, AdminApplicationRejectScreen } from '../registration';
import { InventoryFlow } from '../warehouse/inventory/InventoryFlow';
import { TransfersFlow } from '../warehouse/transfers/TransfersFlow';
import { useStepBack } from '../warehouse/useFlowBack';
import { AdminRequestsApprovalScreen } from './AdminRequestsApprovalScreen';
import { ApprovalDetailPayoutScreen } from './ApprovalDetailPayoutScreen';
import { APPROVALS_INBOX_MODULE, ApprovalsInboxScreen, type ApprovalItem } from './ApprovalsInboxScreen';

export interface ApprovalsFlowProps {
  can: Can;
  onBack: () => void;
}

export function ApprovalsFlow({ can, onBack }: ApprovalsFlowProps) {
  const [open, setOpen] = useState<Pick<ApprovalItem, 'id' | 'type'> | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const queryClient = useQueryClient();

  const close = () => {
    setRejecting(false);
    setOpen(null);
    // The inbox's own reads are cached for minutes.
    void queryClient.invalidateQueries({ queryKey: adminKeys.module(APPROVALS_INBOX_MODULE) });
  };
  useStepBack(open === null ? 'inbox' : `${open.type}:${open.id}:${rejecting}`, () => {
    if (rejecting) setRejecting(false);
    else if (open !== null) close();
    else return false;
    return true;
  });

  // The inbox lists every warehouse the server lets this admin see, so an item is opened unnarrowed.
  const scope = useMemo(() => ({ warehouseId: undefined, warehouseName: t('profile.scope.allWarehouses') }), []);
  const adjustmentId = open?.type === 'stock' ? open.id : undefined;
  const transferId = open?.type === 'transfer' ? open.id : undefined;
  // The flows restart when these objects change, so they are kept stable.
  const adjustmentParams = useMemo(() => (adjustmentId === undefined ? null : { adjustmentId }), [adjustmentId]);
  const transferParams = useMemo(() => (transferId === undefined ? undefined : { transferId }), [transferId]);

  switch (open?.type) {
    case 'farmer_application':
      return rejecting ? (
        <AdminApplicationRejectScreen applicationId={open.id} can={can} onBack={() => setRejecting(false)} onConfirmReject={close} />
      ) : (
        <AdminApplicationDetailScreen applicationId={open.id} can={can} onBack={close} onApproved={close} onReject={() => setRejecting(true)} />
      );
    case 'listing':
      return <ListingsFlow can={can} listingId={open.id} onBack={close} />;
    case 'stock':
      return <InventoryFlow scope={scope} can={can} initialScreen="M3S17" initialParams={adjustmentParams} onBack={close} />;
    case 'transfer':
      return <TransfersFlow scope={scope} can={can} initialScreen="TransferDetail" initialParams={transferParams} onBack={close} />;
    case 'promotion':
      return <AdminRequestsApprovalScreen can={can} focusRequestId={open.id} onBack={close} onRequestHandled={close} />;
    case 'payout':
      return <ApprovalDetailPayoutScreen payoutId={open.id} can={can} onBack={close} onDecided={close} />;
    default:
      return <ApprovalsInboxScreen can={can} onBack={onBack} onSelectApproval={(item) => setOpen({ id: item.id, type: item.type })} />;
  }
}
