import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, Skeleton } from '@tohfa/mobile-ui';
import { format as formatMoney, fromPaise } from '@tohfa/shared-types';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, radius, spacing } from '../../../theme';
import { formatErrorMessage } from '../../../../../shell/api/client';
import type { IdempotencyKeyCache } from '../../../../../shell/api/idempotency';
import {
  createMyWorkerAdvance,
  listMyWorkerAdvances,
  type CreateWorkerAdvanceInput,
  type WorkerAdvance,
} from '../../../api/workforce';
import { FormCalendarIcon, FormCheckmarkIcon, GreenBackArrowIcon } from '../../../assets/icons/AssetIcons';
// The add-record sheet of the livestock Animal detail screen (layout, fields,
// buttons, error box) and the livestock calendar picker, reused as they are.
import { styles } from '../livestock/animalDetail/styles';
import { DatePickerModal } from '../livestock/animalForm/DatePickerModal';
import { formatDisplayDate, parseDisplayDateStrict } from '../livestock/animalForm/model';
import { useDatePicker } from '../livestock/animalForm/useDatePicker';
import { rupeesTextToPaise } from './advanceAmount';
import { formatIsoDay, toIsoDay } from './payrollPeriod';

/** docs/openapi.yaml WorkerAdvanceCreate `notes.maxLength` (an API contract limit, not a business threshold). */
const NOTES_MAX_LENGTH = 2000;

export interface AdvanceSheetProps {
  farmId: string;
  workerId: string;
  workerName: string;
  /**
   * Owned by the screen so that a retry of the same advance, even after the
   * sheet was closed and opened again, sends the same Idempotency-Key; a
   * changed advance gets a new one, and the screen drops it after success.
   */
  keyCache: IdempotencyKeyCache;
  onClose: () => void;
  /** Called once the server has recorded the advance (the screen reloads payroll). */
  onRecorded: (advance: WorkerAdvance) => void;
}

interface SheetError {
  title: string;
  message: string;
}

/**
 * A worker's salary advances: the list the server has (GET .../advances) and a
 * form to record a new one (POST .../advances): amount, date given, note.
 *
 * The app does not move money for an advance. The farmer has already given it
 * in person; this only records it, and the server deducts it from that
 * month's pay when payroll is read (BR-41c). Nothing here says money was sent.
 */
export function AdvanceSheet({
  farmId,
  workerId,
  workerName,
  keyCache,
  onClose,
  onRecorded,
}: AdvanceSheetProps): React.JSX.Element {
  const [history, setHistory] = useState<WorkerAdvance[]>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    listMyWorkerAdvances(farmId, workerId)
      .then((items) => {
        if (cancelled) return;
        setHistory(items);
        setHistoryState('ready');
      })
      .catch(() => {
        if (!cancelled) setHistoryState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [farmId, workerId]);

  const [amountText, setAmountText] = useState('');
  const [givenOn, setGivenOn] = useState<Date>(() => new Date());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<SheetError | null>(null);
  const datePicker = useDatePicker(formatDisplayDate(givenOn));

  const handleSave = async (): Promise<void> => {
    if (saving) return;
    const amountPaise = rupeesTextToPaise(amountText);
    if (amountPaise === null) {
      setError({
        title: t('farmer.workforce.advances.recordFailedTitle'),
        message: t('farmer.workforce.advances.amountInvalid'),
      });
      return;
    }
    const iso = toIsoDay(givenOn);
    const trimmedNotes = notes.trim();
    const input: CreateWorkerAdvanceInput = {
      amountPaise,
      givenOn: iso,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    };
    const fingerprint = [farmId, workerId, amountPaise, iso, trimmedNotes].join('|');

    setSaving(true);
    setError(null);
    try {
      const advance = await createMyWorkerAdvance(farmId, workerId, input, keyCache.keyFor(fingerprint));
      keyCache.reset();
      setSaving(false);
      onRecorded(advance);
    } catch (err) {
      // The server's reason (validation, not found, ...) is shown as it is;
      // nothing is recorded locally and the farmer can retry.
      setSaving(false);
      setError({
        title: t('farmer.workforce.advances.recordFailedTitle'),
        message: formatErrorMessage(err, t('farmer.workforce.advances.recordFailedMessage')),
      });
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      testID="advance.sheet"
    >
      <SafeAreaView style={styles.modalSafeArea}>
        <View style={styles.modalHeader}>
          <TouchableOpacity
            style={styles.modalBackBtn}
            onPress={onClose}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.workforce.advances.close')}
          >
            <GreenBackArrowIcon size={24} color={P.deepGreen} />
          </TouchableOpacity>
          <Text style={styles.modalHeaderTitle}>
            {t('farmer.workforce.advances.title', { name: workerName })}
          </Text>
        </View>

        <ScrollView
          style={styles.modalScrollView}
          contentContainerStyle={styles.modalScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sectionBanner}>
            <Text style={styles.sectionBannerText}>{t('farmer.workforce.advances.hint')}</Text>
          </View>

          {/* What the server already has */}
          <Text style={styles.sectionHeaderTitle}>{t('farmer.workforce.advances.historyTitle')}</Text>
          {historyState === 'loading' ? (
            <Skeleton width="100%" height={spacing.xxxl} borderRadius={radius.lg} />
          ) : historyState === 'error' ? (
            <Text style={styles.formErrorText}>{t('farmer.workforce.advances.loadFailed')}</Text>
          ) : history.length === 0 ? (
            <Text style={styles.itemSubtitle}>{t('farmer.workforce.advances.empty')}</Text>
          ) : (
            <View style={styles.whiteCardContainer} testID="advance.history">
              {history.map((advance, index) => (
                <View key={advance.id}>
                  <View style={styles.itemRow}>
                    <View style={styles.itemMainCol}>
                      <Text style={styles.itemTitle}>{formatIsoDay(advance.givenOn)}</Text>
                      {advance.notes ? <Text style={styles.itemSubtitle}>{advance.notes}</Text> : null}
                    </View>
                    <Text style={styles.itemAmountBold}>{formatMoney(fromPaise(advance.amountPaise))}</Text>
                  </View>
                  {index < history.length - 1 ? <View style={styles.dividerLine} /> : null}
                </View>
              ))}
            </View>
          )}

          {/* A new advance */}
          <Text style={styles.sectionHeaderTitle}>{t('farmer.workforce.advances.newTitle')}</Text>

          <View style={styles.formGroup}>
            <Text style={styles.formLabel}>
              {t('farmer.workforce.advances.amountLabel')} <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <TextInput
              testID="advance.amount"
              style={styles.formTextInput}
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              placeholderTextColor={P.twGray400}
              accessibilityLabel={t('farmer.workforce.advances.amountLabel')}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.formLabel}>
              {t('farmer.workforce.advances.dateLabel')} <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
            <TouchableOpacity
              testID="advance.date"
              style={styles.formInputContainer}
              onPress={() => datePicker.open('eventDate', formatDisplayDate(givenOn))}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.workforce.advances.dateLabel')}
            >
              <FormCalendarIcon size={18} color={P.twGray500} />
              <Text style={styles.formInputWithIcon}>{formatIsoDay(toIsoDay(givenOn))}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.formLabel}>{t('farmer.workforce.advances.notesLabel')}</Text>
            <TextInput
              testID="advance.notes"
              style={styles.formNotesInput}
              value={notes}
              onChangeText={setNotes}
              multiline
              textAlignVertical="top"
              placeholderTextColor={P.twGray400}
              maxLength={NOTES_MAX_LENGTH}
              accessibilityLabel={t('farmer.workforce.advances.notesLabel')}
            />
          </View>

          {error ? (
            <View style={styles.formErrorBox} testID="advance.error" accessibilityLiveRegion="polite">
              <Text style={styles.formErrorTitle}>{error.title}</Text>
              <Text style={styles.formErrorText}>{error.message}</Text>
            </View>
          ) : null}

          <View style={styles.modalActionButtonsRow}>
            <TouchableOpacity
              testID="advance.cancel"
              style={styles.cancelBtn}
              onPress={onClose}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.cancelBtnText}>{t('farmer.common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="advance.save"
              style={[styles.saveBtn, saving && styles.saveBtnBusy]}
              onPress={() => void handleSave()}
              disabled={saving}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving, busy: saving }}
            >
              <View style={styles.saveBtnRow}>
                <FormCheckmarkIcon size={18} color={P.white} />
                <Text style={styles.saveBtnText}>
                  {saving ? t('farmer.workforce.payroll.saving') : t('farmer.workforce.advances.save')}
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </ScrollView>

        <DatePickerModal
          picker={datePicker}
          onApply={(_field, value) => {
            const picked = parseDisplayDateStrict(value);
            if (picked) setGivenOn(picked);
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}
