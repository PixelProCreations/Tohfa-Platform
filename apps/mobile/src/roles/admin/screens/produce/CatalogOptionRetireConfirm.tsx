/**
 * Retire OR Activate on a master-list card (Farm Data > Plants / Livestock / Assets). The same three-step flow as
 * the Diary tab's DiaryRetireConfirm, through the shared AdminConfirmDialog, never Alert.alert:
 *   confirm  -> destructive for Retire, plain for Activate; nothing is sent until the admin confirms
 *   done     -> a success dialog with one OK button (the list behind it is already refetched)
 *   failure  -> the error dialog worded by adminErrorKey; the option stays as it was
 * Mounted only while an option is waiting on the answer, so the update hook is only called then. The direction is
 * fixed at mount from the option's own status (the list refetches while the success dialog is up, and the wording
 * must not flip under the admin).
 *
 * Retiring only hides the option from farmers' dropdowns: the farmer records that already use it are not changed.
 * The wording says so plainly, because "retire" alone reads like "delete".
 */
import React, { useState } from 'react';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { adminErrorKey } from '../../api/errors';
import type { CatalogOptionDto } from '../../api/catalogOptions';
import { useUpdateCatalogOption } from '../../api/catalogOptionsHooks';
import { t } from '../../i18n';
import { localizedTaxonomyName } from './produceLogic';

export interface CatalogOptionRetireConfirmProps {
  option: CatalogOptionDto;
  locale: string;
  /** Called when the dialog goes away: after Cancel, after the success dialog's OK, after the failure notice. */
  onClose: () => void;
}

export function CatalogOptionRetireConfirm({ option, locale, onClose }: CatalogOptionRetireConfirmProps): React.JSX.Element {
  const update = useUpdateCatalogOption();
  const [activating] = useState(option.isActive !== true);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = localizedTaxonomyName(option.name, option.nameTa, locale);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await update.mutateAsync({ id: option.id, body: { isActive: activating } });
      setDone(true);
    } catch (err) {
      setFailure(t(adminErrorKey(err)));
    }
    setBusy(false);
  };

  if (failure !== null) {
    return (
      <AdminConfirmDialog
        visible
        variant="danger"
        title={t('produce.error.title')}
        message={failure}
        confirmLabel={t('produce.ok')}
        onConfirm={onClose}
      />
    );
  }
  if (done) {
    return (
      <AdminConfirmDialog
        visible
        variant="success"
        hideCancel
        title={t(activating ? 'produce.catalog.activatedDoneTitle' : 'produce.catalog.retiredDoneTitle')}
        message={t(activating ? 'produce.catalog.activatedDoneBody' : 'produce.catalog.retiredDoneBody', { name })}
        confirmLabel={t('produce.ok')}
        onConfirm={onClose}
      />
    );
  }
  return (
    <AdminConfirmDialog
      visible
      destructive={!activating}
      title={t(activating ? 'produce.catalog.activateTitle' : 'produce.catalog.retireTitle')}
      message={t(activating ? 'produce.catalog.activateBody' : 'produce.catalog.retireBody', { name })}
      confirmLabel={t(activating ? 'produce.action.activate' : 'produce.action.retire')}
      cancelLabel={t('produce.cancel')}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
