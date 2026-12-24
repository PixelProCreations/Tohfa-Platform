/**
 * DisputesFlow: the admin Disputes module (More menu -> Disputes). A small
 * useState router: list -> detail -> back. The host mounts it; nothing here
 * knows about the shell.
 *
 * Who sees what is decided by `can('dispute.farmer.mediate')` (docs/rbac.json)
 * and by the server; no role name appears here. Without the code both screens
 * draw the no-access state and every query is disabled.
 *
 * Android back (useFlowBack): an open action sheet closes first, then the
 * detail pops to the list, then the flow calls `onBack`. The flow always
 * handles the press (returns true), like the listing approval flow.
 */
import React, { useState } from 'react';
import type { MediationAction } from '../../api/disputes';
import type { Can } from '../../permissions/can';
import { useFlowBack } from '../warehouse/useFlowBack';
import { DisputeDetailScreen } from './DisputeDetailScreen';
import { DisputesListScreen } from './DisputesListScreen';
import { disputesAllowed } from './disputesLogic';

export interface DisputesFlowProps {
  /** The signed-in admin's permission check (makeCan(/auth/me permissions)). */
  can: Can;
  /** Leaves the flow (back from the list). */
  onBack: () => void;
}

export function DisputesFlow({ can, onBack }: DisputesFlowProps): React.JSX.Element {
  const allowed = disputesAllowed(can);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheetAction, setSheetAction] = useState<MediationAction | null>(null);

  const closeDetail = () => {
    setSheetAction(null);
    setSelectedId(null);
  };

  useFlowBack(() => {
    if (sheetAction !== null) {
      setSheetAction(null);
      return true;
    }
    if (selectedId !== null) {
      closeDetail();
      return true;
    }
    onBack();
    return true;
  });

  if (selectedId !== null) {
    return (
      <DisputeDetailScreen
        disputeId={selectedId}
        allowed={allowed}
        onBack={closeDetail}
        sheetAction={sheetAction}
        onOpenSheet={setSheetAction}
        onCloseSheet={() => setSheetAction(null)}
      />
    );
  }

  return <DisputesListScreen allowed={allowed} onBack={onBack} onOpen={setSelectedId} />;
}
