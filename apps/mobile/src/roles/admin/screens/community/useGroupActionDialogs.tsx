/**
 * Shared `AdminConfirmDialog` controller for deleting or archiving a
 * community group (BR-59q), replacing native `Alert.alert` with the Admin
 * design system's confirmation & notice popups.
 */
import React, { useCallback, useContext, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import { archiveLearningGroup, deleteLearningGroup, LEARNING_MODULE } from '../../api/learning';
import { adminKeys, COMMUNITIES_MODULE } from '../../api/queryKeys';
import { AdminConfirmDialog } from '../../components';
import { t } from '../../i18n';

export function isGroupConflictError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 409 || err.code === 'CONFLICT';
  }
  if (err !== null && typeof err === 'object') {
    const rec = err as { status?: unknown; code?: unknown };
    return rec.status === 409 || rec.code === 'CONFLICT';
  }
  return false;
}

export interface GroupActionTrigger {
  groupId: string;
  groupName: string;
}

export interface UseGroupActionDialogsOptions {
  onDeleted?: ((groupId: string) => void) | undefined;
  onArchived?: ((groupId: string) => void) | undefined;
}

type GroupDialogState =
  | { kind: 'closed' }
  | { kind: 'confirmDelete'; groupId: string; groupName: string }
  | { kind: 'confirmArchive'; groupId: string; groupName: string }
  | { kind: 'conflictArchive'; groupId: string; groupName: string }
  | {
      kind: 'notice';
      title: string;
      message: string;
      variant: 'success' | 'danger';
      afterClose?: (() => void) | undefined;
    };

export function useGroupActionDialogs(options: UseGroupActionDialogsOptions = {}) {
  const { onDeleted, onArchived } = options;
  const queryClient = useContext(QueryClientContext);
  const [dialog, setDialog] = useState<GroupDialogState>({ kind: 'closed' });
  const [busy, setBusy] = useState(false);

  const invalidateGroupCaches = useCallback(() => {
    if (!queryClient) return;
    void queryClient.invalidateQueries({ queryKey: adminKeys.module(LEARNING_MODULE) });
    void queryClient.invalidateQueries({ queryKey: adminKeys.module(COMMUNITIES_MODULE) });
  }, [queryClient]);

  const requestDeleteGroup = useCallback((target: GroupActionTrigger) => {
    setDialog({ kind: 'confirmDelete', groupId: target.groupId, groupName: target.groupName });
  }, []);

  const requestArchiveGroup = useCallback((target: GroupActionTrigger) => {
    setDialog({ kind: 'confirmArchive', groupId: target.groupId, groupName: target.groupName });
  }, []);

  const closeDialog = useCallback(() => {
    if (busy) return;
    setDialog({ kind: 'closed' });
  }, [busy]);

  const runArchive = useCallback(
    async (groupId: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await archiveLearningGroup(groupId);
        invalidateGroupCaches();
        setDialog({
          kind: 'notice',
          title: t('community.publish.success.title'),
          message: t('community.group.archive.success'),
          variant: 'success',
          afterClose: () => onArchived?.(groupId),
        });
      } catch (err) {
        setDialog({
          kind: 'notice',
          title: t('community.group.errorTitle'),
          message: t(adminErrorKey(err)),
          variant: 'danger',
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, invalidateGroupCaches, onArchived],
  );

  const runDelete = useCallback(
    async (groupId: string, groupName: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await deleteLearningGroup(groupId);
        invalidateGroupCaches();
        setDialog({
          kind: 'notice',
          title: t('community.publish.success.title'),
          message: t('community.group.delete.success'),
          variant: 'success',
          afterClose: () => onDeleted?.(groupId),
        });
      } catch (err) {
        if (isGroupConflictError(err)) {
          setDialog({ kind: 'conflictArchive', groupId, groupName });
          return;
        }
        setDialog({
          kind: 'notice',
          title: t('community.group.errorTitle'),
          message: t(adminErrorKey(err)),
          variant: 'danger',
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, invalidateGroupCaches, onDeleted],
  );

  const dialogElement = (() => {
    if (dialog.kind === 'confirmDelete') {
      return (
        <AdminConfirmDialog
          visible
          title={t('community.group.delete.confirm.title')}
          message={t('community.group.delete.confirm.message', { name: dialog.groupName })}
          confirmLabel={busy ? t('community.action.saving') : t('community.group.delete.confirm.action')}
          cancelLabel={t('community.action.cancel')}
          destructive
          variant="danger"
          onConfirm={() => {
            void runDelete(dialog.groupId, dialog.groupName);
          }}
          onCancel={closeDialog}
        />
      );
    }

    if (dialog.kind === 'conflictArchive') {
      return (
        <AdminConfirmDialog
          visible
          title={t('community.group.delete.conflictTitle')}
          message={t('community.group.delete.conflictMessage', { name: dialog.groupName })}
          confirmLabel={busy ? t('community.action.saving') : t('community.group.archive.confirm.action')}
          cancelLabel={t('community.action.cancel')}
          destructive
          variant="danger"
          onConfirm={() => {
            void runArchive(dialog.groupId);
          }}
          onCancel={closeDialog}
        />
      );
    }

    if (dialog.kind === 'confirmArchive') {
      return (
        <AdminConfirmDialog
          visible
          title={t('community.group.archive.confirm.title')}
          message={t('community.group.archive.confirm.message', { name: dialog.groupName })}
          confirmLabel={busy ? t('community.action.saving') : t('community.group.archive.confirm.action')}
          cancelLabel={t('community.action.cancel')}
          destructive
          variant="brand"
          onConfirm={() => {
            void runArchive(dialog.groupId);
          }}
          onCancel={closeDialog}
        />
      );
    }

    if (dialog.kind === 'notice') {
      return (
        <AdminConfirmDialog
          visible
          title={dialog.title}
          message={dialog.message}
          confirmLabel={t('community.action.ok')}
          hideCancel
          variant={dialog.variant}
          onConfirm={() => {
            const after = dialog.afterClose;
            setDialog({ kind: 'closed' });
            after?.();
          }}
        />
      );
    }

    return <AdminConfirmDialog visible={false} title="" message="" onConfirm={() => undefined} />;
  })();

  return {
    requestDeleteGroup,
    requestArchiveGroup,
    dialogElement,
  };
}
