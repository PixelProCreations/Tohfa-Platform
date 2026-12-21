/**
 * "Request a missing input" (BR-305): the farmer asks the admin to add an
 * input that is not in the approved list. The request is stored as PENDING and
 * stays out of the picker until a Super Admin or Tohfa Admin approves it, so
 * nothing the farmer types here is ever offered as approved.
 *
 * Same card look as LogFertigationScreen's picker modals; field boxes follow
 * formFieldSizes.ts.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hex } from '@tohfa/design-tokens';
import { authPalette as P, radius, spacing, typography } from '../../../theme';
import { t } from '../../../../../i18n/farmer';
import { ApiError } from '../../../../../shell/api/client';
import { createInputSuggestion, INPUT_TYPES, type InputSuggestion, type InputType } from '../../../api/inputs';
import {
  FIELD_FONT_SIZE,
  FIELD_GROUP_GAP,
  FIELD_LABEL_GAP,
  NOTES_VISIBLE_LINES,
  fieldBoxSize,
  notesBoxSize,
} from '../formFieldSizes';
import { inputTypeLabelKey } from './fertigationCatalogue';

/** InputSuggestionCreateRequest limits (docs/openapi.yaml). */
const NAME_MIN = 2;
const NAME_MAX = 200;
const NOTE_MAX = 1000;
/** The farm modals' 45% black backdrop (the same token the profile sheets use). */
const MODAL_SCRIM = hex('farmerProfileModalScrim');

export interface RequestInputModalProps {
  visible: boolean;
  onClose: () => void;
  /** Called after the server stored the request (201). */
  onSent: (suggestion: InputSuggestion) => void;
}

type Outcome = { kind: 'none' } | { kind: 'sent' } | { kind: 'duplicate' } | { kind: 'error'; message: string };

export function RequestInputModal({ visible, onClose, onSent }: RequestInputModalProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [inputType, setInputType] = useState<InputType | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'none' });
  const [nameError, setNameError] = useState(false);

  // Each opening starts a fresh request.
  useEffect(() => {
    if (visible) {
      setName('');
      setInputType(null);
      setNote('');
      setOutcome({ kind: 'none' });
      setNameError(false);
    }
  }, [visible]);

  const handleSend = async () => {
    if (sending) return;
    const trimmed = name.trim();
    if (trimmed.length < NAME_MIN) {
      setNameError(true);
      return;
    }
    setNameError(false);
    setSending(true);
    setOutcome({ kind: 'none' });
    try {
      const noteText = note.trim();
      const created = await createInputSuggestion({
        name: trimmed,
        ...(inputType === null ? {} : { inputType }),
        ...(noteText === '' ? {} : { note: noteText }),
      });
      setOutcome({ kind: 'sent' });
      onSent(created);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setOutcome({ kind: 'duplicate' });
      } else {
        setOutcome({
          kind: 'error',
          message: err instanceof ApiError && err.problem.detail ? err.problem.detail : t('farmer.requestInput.error'),
        });
      }
    } finally {
      setSending(false);
    }
  };

  const sent = outcome.kind === 'sent';

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.modalOverlay, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} accessibilityLabel={t('farmer.requestInput.close')} />
        <View style={styles.modalContainer} testID="requestInput.modal">
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{t('farmer.requestInput.title')}</Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel={t('farmer.requestInput.close')}>
              <Text style={styles.closeText}>{t('farmer.requestInput.close')}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.helpText}>{t('farmer.requestInput.help')}</Text>

            {sent ? (
              <Text style={styles.successText} testID="requestInput.sent">
                {t('farmer.requestInput.sent')}
              </Text>
            ) : (
              <>
                <View style={styles.formGroup}>
                  <Text style={styles.label}>
                    {t('farmer.requestInput.name.label')} <Text style={styles.requiredAsterisk}>*</Text>
                  </Text>
                  <TextInput
                    testID="requestInput.name"
                    style={styles.textInput}
                    value={name}
                    onChangeText={setName}
                    maxLength={NAME_MAX}
                    placeholder={t('farmer.requestInput.name.placeholder')}
                    placeholderTextColor={P.twGray400}
                    accessibilityLabel={t('farmer.requestInput.name.label')}
                  />
                  {nameError ? (
                    <Text style={styles.errorText} testID="requestInput.nameError">
                      {t('farmer.requestInput.name.required')}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>{t('farmer.requestInput.type.label')}</Text>
                  <View style={styles.chipRow}>
                    {INPUT_TYPES.map((type) => {
                      const selected = inputType === type;
                      return (
                        <TouchableOpacity
                          key={type}
                          testID={`requestInput.type.${type}`}
                          style={[styles.chip, selected && styles.chipSelected]}
                          onPress={() => setInputType(selected ? null : type)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                            {t(inputTypeLabelKey(type))}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.formGroup}>
                  <Text style={styles.label}>{t('farmer.requestInput.note.label')}</Text>
                  <TextInput
                    testID="requestInput.note"
                    style={styles.notesInput}
                    value={note}
                    onChangeText={setNote}
                    maxLength={NOTE_MAX}
                    multiline
                    numberOfLines={NOTES_VISIBLE_LINES}
                    placeholder={t('farmer.requestInput.note.placeholder')}
                    placeholderTextColor={P.twGray400}
                    accessibilityLabel={t('farmer.requestInput.note.label')}
                  />
                </View>

                {outcome.kind === 'duplicate' ? (
                  <Text style={styles.errorText} testID="requestInput.duplicate">
                    {t('farmer.requestInput.duplicate')}
                  </Text>
                ) : null}
                {outcome.kind === 'error' ? (
                  <Text style={styles.errorText} testID="requestInput.error">
                    {outcome.message}
                  </Text>
                ) : null}
              </>
            )}

            <TouchableOpacity
              testID={sent ? 'requestInput.done' : 'requestInput.send'}
              style={styles.sendBtn}
              onPress={sent ? onClose : () => void handleSend()}
              disabled={sending}
              accessibilityRole="button"
              accessibilityState={{ disabled: sending, busy: sending }}
            >
              {sending ? <ActivityIndicator size="small" color={P.white} /> : null}
              <Text style={styles.sendBtnText}>
                {sent ? t('farmer.requestInput.done') : t('farmer.requestInput.send')}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: MODAL_SCRIM,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalContainer: {
    width: '100%',
    maxHeight: '100%',
    backgroundColor: P.white,
    borderRadius: radius.xl,
    padding: spacing.input,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
    marginBottom: spacing.sm,
  },
  modalTitle: {
    flexShrink: 1,
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  closeText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray600,
  },
  helpText: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
  },
  formGroup: {
    marginTop: FIELD_GROUP_GAP,
  },
  label: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray800,
    marginBottom: FIELD_LABEL_GAP,
  },
  requiredAsterisk: {
    color: P.red700,
    fontWeight: '700',
  },
  textInput: {
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    fontSize: FIELD_FONT_SIZE,
    color: P.twGray900,
  },
  notesInput: {
    ...notesBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    color: P.twGray900,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
  },
  chipSelected: {
    borderColor: P.forestGreen,
    backgroundColor: P.twGreen50,
  },
  chipText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
  },
  chipTextSelected: {
    color: P.forestGreen,
    fontWeight: '700',
  },
  errorText: {
    fontSize: typography.bodySmall,
    color: P.red700,
    marginTop: spacing.sm,
  },
  successText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.forestGreen,
    marginTop: FIELD_GROUP_GAP,
  },
  sendBtn: {
    minHeight: fieldBoxSize.minHeight,
    borderRadius: radius.lg,
    backgroundColor: P.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: FIELD_GROUP_GAP,
  },
  sendBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
});
