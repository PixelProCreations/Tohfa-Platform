/** Cancel an audit: the server requires a reason (BR-03a frees the quarter). */
import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { adminErrorKey } from '../../api/errors';
import { t } from '../../i18n';
import { adminColors, adminOverlay, adminRadius, adminSpacing, adminType } from '../../theme';
import { CANCEL_REASON_MAX, isValidCancelReason } from './auditScheduleFormat';
import { useCancelAudit } from './useAuditsData';

export function CancelAuditDialog({ auditId, onClose, onCancelled }: { auditId: string; onClose: () => void; onCancelled: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cancel = useCancelAudit();
  const confirm = () => {
    if (!isValidCancelReason(reason)) {
      setError(t('auditFlow.cancel.invalid'));
      return;
    }
    cancel.mutate(
      { auditId, body: { reason: reason.trim() } },
      { onSuccess: onCancelled, onError: (err: unknown) => setError(t(adminErrorKey(err))) },
    );
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('auditFlow.cancel.title')}</Text>
          <Text style={styles.label}>{t('auditFlow.cancel.reason')}</Text>
          <TextInput
            testID="auditRecords.cancel.reason"
            style={styles.input}
            value={reason}
            onChangeText={(value) => {
              setReason(value);
              setError(null);
            }}
            maxLength={CANCEL_REASON_MAX}
            multiline
            placeholder={t('auditFlow.cancel.placeholder')}
            placeholderTextColor={adminColors.placeholder}
          />
          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity testID="auditRecords.cancel.keep" style={styles.button} onPress={onClose} accessibilityRole="button">
              <Text style={styles.label}>{t('auditFlow.cancel.keep')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="auditRecords.cancel.confirm"
              style={styles.button}
              onPress={confirm}
              disabled={cancel.isPending}
              accessibilityRole="button"
            >
              <Text style={styles.danger}>{t('auditFlow.cancel.confirm')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: adminOverlay.scrim, justifyContent: 'center', padding: adminSpacing.lg },
  card: { backgroundColor: adminColors.card, borderRadius: adminRadius.lg, padding: adminSpacing.md },
  title: { ...adminType.sectionHead, color: adminColors.ink, marginBottom: adminSpacing.md },
  label: { ...adminType.rowTitle, color: adminColors.ink, marginBottom: adminSpacing.xsSm },
  input: {
    ...adminType.body,
    color: adminColors.ink,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  error: { ...adminType.rowMeta, color: adminColors.danger.text, marginBottom: adminSpacing.sm },
  actions: { flexDirection: 'row', justifyContent: 'space-between', columnGap: adminSpacing.md },
  button: { paddingVertical: adminSpacing.sm },
  danger: { ...adminType.rowTitle, color: adminColors.danger.text },
});
