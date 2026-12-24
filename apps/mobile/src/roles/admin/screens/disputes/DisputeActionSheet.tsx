/**
 * The sheet behind every mediation action (start mediation, resolve, escalate,
 * dismiss). The API requires a resolution summary on all four
 * (mediateDisputeBody); only Resolve also offers the optional settlement
 * amount, which the server credits to the farmer's wallet in the same
 * transaction. Nothing is sent until validateMediationDraft passes; the
 * server's failure (adminErrorKey) is shown inside the sheet, and the same
 * press retried replays the same Idempotency-Key (useMediateDispute).
 */
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MEDIATION_SUMMARY_MAX, MEDIATION_SUMMARY_MIN, type MediateDisputeBody, type MediationAction } from '../../api/disputes';
import { t, type TranslationKey } from '../../i18n';
import { adminColors } from '../../theme';
import { actionLabelKey, validateMediationDraft, type DisputeRow } from './disputesLogic';
import { styles } from './disputesStyles';

export interface DisputeActionSheetProps {
  action: MediationAction;
  row: DisputeRow;
  isPending: boolean;
  /** The server's failure, already through adminErrorKey + t; null when none. */
  errorText: string | null;
  onCancel: () => void;
  onConfirm: (body: MediateDisputeBody) => void;
}

const DESTRUCTIVE: readonly MediationAction[] = ['dismiss'];

export function DisputeActionSheet({ action, row, isPending, errorText, onCancel, onConfirm }: DisputeActionSheetProps) {
  const [summary, setSummary] = useState('');
  const [amount, setAmount] = useState('');
  const [summaryError, setSummaryError] = useState<TranslationKey | null>(null);
  const [amountError, setAmountError] = useState<TranslationKey | null>(null);
  const label = t(actionLabelKey(action));
  const danger = DESTRUCTIVE.includes(action);

  const submit = () => {
    if (isPending) return;
    const check = validateMediationDraft(action, summary, amount);
    if (!check.ok) {
      setSummaryError(check.summaryError ?? null);
      setAmountError(check.amountError ?? null);
      return;
    }
    setSummaryError(null);
    setAmountError(null);
    onConfirm(check.body);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <View style={styles.sheetCard}>
              <Text style={styles.sheetTitle} accessibilityRole="header">
                {label}
              </Text>
              <Text style={styles.sheetSubtitle} numberOfLines={2}>
                {t('disputes.sheet.subtitle', { ref: row.reference, subject: row.subject })}
              </Text>

              <Text style={styles.fieldLabel}>{t('disputes.sheet.summaryLabel')}</Text>
              <TextInput
                style={[styles.textArea, summaryError !== null && styles.inputError]}
                value={summary}
                onChangeText={setSummary}
                placeholder={t('disputes.sheet.summaryPlaceholder')}
                placeholderTextColor={adminColors.placeholder}
                multiline
                maxLength={MEDIATION_SUMMARY_MAX}
                editable={!isPending}
                testID="disputes.sheet.summary"
              />
              <Text style={styles.counter}>{t('disputes.sheet.counter', { count: summary.length, max: MEDIATION_SUMMARY_MAX })}</Text>
              {summaryError === null ? null : (
                <Text style={styles.fieldError} testID="disputes.sheet.summaryError">
                  {t(summaryError, { min: MEDIATION_SUMMARY_MIN, max: MEDIATION_SUMMARY_MAX })}
                </Text>
              )}

              {action === 'resolve' ? (
                <>
                  <Text style={styles.fieldLabel}>{t('disputes.sheet.amountLabel')}</Text>
                  <TextInput
                    style={[styles.input, amountError !== null && styles.inputError]}
                    value={amount}
                    onChangeText={setAmount}
                    placeholder={t('disputes.sheet.amountPlaceholder')}
                    placeholderTextColor={adminColors.placeholder}
                    keyboardType="decimal-pad"
                    editable={!isPending}
                    testID="disputes.sheet.amount"
                  />
                  <Text style={styles.fieldHint}>{t('disputes.sheet.amountHint')}</Text>
                  {amountError === null ? null : (
                    <Text style={styles.fieldError} testID="disputes.sheet.amountError">
                      {t(amountError)}
                    </Text>
                  )}
                </>
              ) : null}
            </View>
            {errorText === null ? null : (
              <View style={styles.errorBanner} testID="disputes.sheet.error" accessibilityRole="alert">
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            )}
          </ScrollView>
          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onCancel}
              disabled={isPending}
              activeOpacity={0.8}
              accessibilityRole="button"
              testID="disputes.sheet.cancel"
            >
              <Text style={styles.cancelBtnText}>{t('disputes.sheet.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, danger && styles.confirmBtnDanger, isPending && styles.disabled]}
              onPress={submit}
              disabled={isPending}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: isPending, busy: isPending }}
              testID="disputes.sheet.confirm"
            >
              {isPending ? <ActivityIndicator size="small" color={adminColors.onBrand} /> : null}
              <Text style={styles.confirmBtnText} numberOfLines={2}>
                {isPending ? t('disputes.sheet.sending') : label}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
