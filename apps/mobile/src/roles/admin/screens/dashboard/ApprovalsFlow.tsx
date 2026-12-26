/**
 * Approval Inbox and the item a row opens. The inbox only reads; each kind is
 * decided on its own existing screen, which checks its own codes, and the
 * server checks again. Back from an item returns to the inbox.
 */
import React, { useMemo, useState } from 'react';

import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { ListingsFlow } from '../listings/ListingsFlow';
import { AdminApplicationDetailScreen, AdminApplicationRejectScreen } from '../registration';
import { InventoryFlow } from '../warehouse/inventory/InventoryFlow';
import { TransfersFlow } from '../warehouse/transfers/TransfersFlow';
import { useStepBack } from '../warehouse/useFlowBack';
import { AdminAccountsFlow } from './admin-accounts/AdminAccountsFlow';
import { ApprovalDetailPayoutScreen } from './ApprovalDetailPayoutScreen';
import { ApprovalsInboxScreen, type ApprovalItem } from './ApprovalsInboxScreen';

export interface ApprovalsFlowProps {
  can: Can;
  onBack: () => void;
}

export function ApprovalsFlow({ can, onBack }: ApprovalsFlowProps) {
  const [open, setOpen] = useState<Pick<ApprovalItem, 'id' | 'type'> | null>(null);
  const [rejecting, setRejecting] = useState(false);

  const close = () => {
    setRejecting(false);
    setOpen(null);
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
  // InventoryFlow restarts when this object changes, so it is kept stable.
  const adjustmentParams = useMemo(() => (adjustmentId === undefined ? null : { adjustmentId }), [adjustmentId]);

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
      return <TransfersFlow scope={scope} can={can} initialScreen="TransferDetail" initialParams={{ transferId: open.id }} onBack={close} />;
    case 'promotion':
      return <AdminAccountsFlow can={can} initialScreen="requests" onBack={close} />;
    case 'payout':
      return <ApprovalDetailPayoutScreen payoutId={open.id} can={can} onBack={close} />;
    default:
      return <ApprovalsInboxScreen can={can} onBack={onBack} onSelectApproval={(item) => setOpen({ id: item.id, type: item.type })} />;
  }
}
