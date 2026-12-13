/**
 * BR-45: Retire OR Activate on a Farm Data > Diary category card. Mounted only while a category is waiting on the
 * answer, so the update hook is only called then (the Diary list and its tests never need it). The direction is
 * fixed when the dialog mounts from the category's own status: an active category is being retired
 * (PATCH isActive=false), a retired one is being activated (PATCH isActive=true). Both ask first through the shared
 * AdminConfirmDialog, never Alert.alert: nothing is sent until the admin confirms, and Cancel sends nothing.
 *
 * Three steps, each its own dialog so the admin always sees what happened:
 *   confirm  -> destructive for Retire, plain for Activate
 *   done     -> a success dialog with one OK button (the card behind it is already refetched and shows the new badge)
 *   failure  -> the error dialog worded by adminErrorKey; the category stays as it was
 */
import React, { useState } from 'react';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { adminErrorKey } from '../../api/errors';
import type { DiaryCategoryWithSubsDto } from '../../api/produce';
import { useUpdateDiaryCategory } from '../../api/produceHooks';
import { t } from '../../i18n';
import { localizedTaxonomyName } from './produceLogic';

export interface DiaryRetireConfirmProps {
  category: DiaryCategoryWithSubsDto;
  locale: string;
  /** Called when the dialog goes away: after Cancel, after the success dialog's OK, after the failure notice is dismissed. */
  onClose: () => void;
}

export function DiaryRetireConfirm({ category, locale, onClose }: DiaryRetireConfirmProps): React.JSX.Element {
  const update = useUpdateDiaryCategory();
  // Fixed at mount: the list refetches while the success dialog is up, and the wording must not flip under the admin.
  const [activating] = useState(category.isActive !== true);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = localizedTaxonomyName(category.name ?? category.key, category.nameTa, locale);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await update.mutateAsync({ key: category.key, body: { isActive: activating } });
      setDone(true);
      setBusy(false);
    } catch (err) {
      setFailure(t(adminErrorKey(err)));
      setBusy(false);
    }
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
        title={t(activating ? 'produce.diary.activatedDoneTitle' : 'produce.diary.retiredDoneTitle')}
        message={t(activating ? 'produce.diary.activatedDoneBody' : 'produce.diary.retiredDoneBody', { name })}
        confirmLabel={t('produce.ok')}
        onConfirm={onClose}
      />
    );
  }
  return (
    <AdminConfirmDialog
      visible
      destructive={!activating}
      title={t(activating ? 'produce.diary.activateTitle' : 'produce.diary.retireTitle')}
      message={t(activating ? 'produce.diary.activateBody' : 'produce.diary.retireBody', { name })}
      confirmLabel={t(activating ? 'produce.action.activate' : 'produce.action.retire')}
      cancelLabel={t('produce.cancel')}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
