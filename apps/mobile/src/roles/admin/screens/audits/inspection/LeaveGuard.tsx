/** "Leave without saving?" for the header arrow and Android back alike. */
import React, { useState } from 'react';
import { AdminConfirmDialog } from '../../../components/AdminConfirmDialog';
import { t } from '../../../i18n';
import { useFlowBack } from '../../warehouse/useFlowBack';

export function useLeaveGuard(dirty: boolean, onLeave: () => void): { requestLeave: () => void; dialog: React.JSX.Element | null } {
  const [asking, setAsking] = useState(false);
  const requestLeave = () => {
    if (dirty) setAsking(true);
    else onLeave();
  };
  useFlowBack(() => {
    requestLeave();
    return true;
  });
  return {
    requestLeave,
    dialog: asking ? (
      <AdminConfirmDialog
        visible
        destructive
        title={t('auditFlow.leave.title')}
        message={t('auditFlow.leave.body')}
        confirmLabel={t('auditFlow.leave.confirm')}
        cancelLabel={t('auditFlow.leave.stay')}
        onConfirm={onLeave}
        onCancel={() => setAsking(false)}
      />
    ) : null,
  };
}
