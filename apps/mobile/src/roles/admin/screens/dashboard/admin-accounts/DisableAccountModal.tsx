/**
 * BR-110: the confirm step before POST /admin/accounts/{id}/disable, shared by
 * the directory row menu and the account detail. Takes an optional reason
 * (1-500 chars) and reports success only with the server's response: the
 * status shown afterwards is the one the 200 returned, never a local flip.
 * A 409 is the last active Super Admin and is said in those words.
 *
 * The caller decides whether to offer it at all (adminAccountsFlowModel
 * accountActions); the server checks every rule again.
 */
import React, { useState } from 'react';
import { Alert, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { ApiError } from '../../../../../shell/api/client';
import { disableAdminAccount, type AdminAccountStatusDto } from '../../../api/adminAccounts';
import { adminErrorKey } from '../../../api/errors';
import { useAdminMutation } from '../../../api/hooks';
import { ADMIN_ACCOUNTS_MODULE, adminKeys } from '../../../api/queryKeys';
import { t } from '../../../i18n';
import { ADMIN_BUTTON_HEIGHT, adminColors, adminOverlay, adminRadius, adminSpacing, adminType } from '../../../theme';
import { DISABLE_REASON_MAX, normalizeDisableReason, statusLabelKey } from './adminAccountsFlowModel';

export interface DisableTarget {
  id: string;
  fullName: string;
}

export interface DisableAccountModalProps {
  /** The account to disable; null keeps the modal closed. */
  target: DisableTarget | null;
  onClose: () => void;
  /** Fires only after the server answered 200, with what it returned. */
  onDisabled?: ((result: AdminAccountStatusDto) => void) | undefined;
}

function disableErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.problem.code === 'CONFLICT') return t('adminAccounts.disable.error.lastSuperAdmin');
  return t(adminErrorKey(error));
}

export function DisableAccountModal({ target, onClose, onDisabled }: DisableAccountModalProps) {
  const [reason, setReason] = useState('');
  const mutation = useAdminMutation<{ id: string; reason: string | undefined }, AdminAccountStatusDto>({
    // Directory, detail and the promotion list all live under this module.
    invalidates: [adminKeys.module(ADMIN_ACCOUNTS_MODULE)],
    mutationFn: ({ id, reason: r }) => disableAdminAccount(id, r === undefined ? {} : { reason: r }),
  });
  const normalized = normalizeDisableReason(reason);

  const close = () => {
    if (mutation.isPending) return;
    setReason('');
    mutation.reset();
    onClose();
  };

  const confirm = () => {
    if (target === null || !normalized.ok || mutation.isPending) return;
    mutation.mutate(
      { id: target.id, reason: normalized.reason },
      {
        onSuccess: (result) => {
          setReason('');
          onClose();
          Alert.alert(
            t('adminAccounts.disable.success.title'),
            t('adminAccounts.disable.success.message', { name: result.fullName, status: t(statusLabelKey(result.status)) }),
          );
          onDisabled?.(result);
        },
        onError: (error) => Alert.alert(t('adminAccounts.disable.error.title'), disableErrorMessage(error)),
      },
    );
  };

  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.scrim}>
        <View style={styles.sheet}>
          <Text style={styles.title} accessibilityRole="header">
            {t('adminAccounts.disable.title', { name: target?.fullName ?? '' })}
          </Text>
          <Text style={styles.body}>{t('adminAccounts.disable.message')}</Text>
          <Text style={styles.label}>{t('adminAccounts.disable.reason.label')}</Text>
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder={t('adminAccounts.disable.reason.placeholder')}
            placeholderTextColor={adminColors.placeholder}
            multiline
            editable={!mutation.isPending}
          />
          {!normalized.ok ? (
            <Text style={styles.error}>{t('adminAccounts.disable.reason.tooLong', { max: DISABLE_REASON_MAX })}</Text>
          ) : null}
          <View style={styles.actions}>
            <TouchableOpacity style={[styles.button, styles.cancel]} onPress={close} accessibilityRole="button" disabled={mutation.isPending}>
              <Text style={styles.cancelText}>{t('adminAccounts.action.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.danger, (!normalized.ok || mutation.isPending) && styles.dimmed]}
              onPress={confirm}
              accessibilityRole="button"
              disabled={!normalized.ok || mutation.isPending}
            >
              <Text style={styles.dangerText}>
                {mutation.isPending ? t('adminAccounts.disable.sending') : t('adminAccounts.disable.confirm')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    padding: adminSpacing.lg,
  },
  sheet: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    gap: adminSpacing.sm,
  },
  title: { ...adminType.sectionHead, color: adminColors.ink },
  body: { ...adminType.body, color: adminColors.muted },
  label: { ...adminType.caption, color: adminColors.ink, marginTop: adminSpacing.sm },
  input: {
    ...adminType.body,
    color: adminColors.ink,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    minHeight: ADMIN_BUTTON_HEIGHT * 2,
    textAlignVertical: 'top',
  },
  error: { ...adminType.rowMeta, color: adminColors.danger.text },
  actions: { flexDirection: 'row', gap: adminSpacing.sm, marginTop: adminSpacing.md },
  button: {
    flex: 1,
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancel: { backgroundColor: adminColors.canvas, borderWidth: 1, borderColor: adminColors.border },
  cancelText: { ...adminType.rowTitle, color: adminColors.ink },
  danger: { backgroundColor: adminColors.danger.text },
  dangerText: { ...adminType.rowTitle, color: adminColors.onBrand },
  dimmed: { opacity: 0.5 },
});
