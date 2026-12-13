/**
 * Data-driven per-activity details renderer for Diary Step 3 (BR-267).
 * Renders exact controls from DIARY_ACTIVITY_FIELDS via `diaryActivityFieldsFor`.
 */
import React, { useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '@tohfa/design-tokens';
import Svg, { Path } from 'react-native-svg';
import { t, type TranslationKey } from '../../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../../theme';
import {
  diaryActivityFieldsFor,
  stepStepperValue,
  toggleSegmentedValue,
  type ActivityFormValues,
  type QtyDraftValue,
} from './activityFieldsLogic';
import type { DiaryFieldDef } from '@tohfa/shared-types';

function ChevronDownIcon({ size = 16, color = P.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function MinusIcon({ size = 16, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12h14" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
    </Svg>
  );
}

function PlusIcon({ size = 16, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
    </Svg>
  );
}

export interface ActivityFieldsFormProps {
  subActivityKey: string;
  values: ActivityFormValues;
  errors: Readonly<Record<string, string>>;
  onChangeValue: (fieldKey: string, nextValue: unknown) => void;
}

const INPUT_BOX_HEIGHT = 46;
const STEPPER_BTN_SIZE = 28;
const QTY_UNIT_WIDTH = 92;

function fieldLabelText(fieldKey: string): string {
  return t(`farmer.farmDiary.activityField.${fieldKey}.label` as TranslationKey);
}

function optionLabelText(fieldKey: string, code: string): string {
  return t(`farmer.farmDiary.activityField.${fieldKey}.option.${code}` as TranslationKey);
}

function unitLabelText(unit: string): string {
  return t(`farmer.farmDiary.unit.${unit}` as TranslationKey);
}

function placeholderText(field: DiaryFieldDef): string {
  if (field.type === 'text') {
    return t(`farmer.farmDiary.activityField.${field.key}.placeholder` as TranslationKey);
  }
  if (field.type === 'qty') {
    return t('farmer.farmDiary.newEntry.step3.qtyPlaceholder');
  }
  return t('farmer.farmDiary.newEntry.step3.numberPlaceholder');
}

export function ActivityFieldsForm({
  subActivityKey,
  values,
  errors,
  onChangeValue,
}: ActivityFieldsFormProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const fields = diaryActivityFieldsFor(subActivityKey);
  const [unitModalField, setUnitModalField] = useState<DiaryFieldDef | null>(null);

  return (
    <View>
      {fields.map((field) => {
        const label = fieldLabelText(field.key);
        const error = errors[field.key];
        const raw = values[field.key];

        return (
          <View
            key={field.key}
            style={styles.fieldGroup}
            testID={`diary-field-group-${field.key}`}
          >
            <Text style={styles.fieldLabel}>
              {label}
              {field.required ? <Text style={styles.requiredMark}> *</Text> : null}
            </Text>

            {field.type === 'segmented' && (
              <View style={styles.segmentedRow}>
                {(field.options ?? []).map((code) => {
                  const isSelected = raw === code;
                  const optLabel = optionLabelText(field.key, code);
                  return (
                    <TouchableOpacity
                      key={code}
                      style={[styles.segmentedOption, isSelected && styles.segmentedOptionSelected]}
                      activeOpacity={0.8}
                      onPress={() => onChangeValue(field.key, toggleSegmentedValue(field, raw, code))}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: isSelected }}
                      accessibilityLabel={`${label}: ${optLabel}`}
                      testID={`diary-seg-${field.key}-${code}`}
                    >
                      <Text
                        style={[
                          styles.segmentedOptionText,
                          isSelected && styles.segmentedOptionTextSelected,
                        ]}
                      >
                        {optLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {field.type === 'stepper' && (
              <View style={[styles.stepperWrap, error ? styles.inputWrapError : null]}>
                <TouchableOpacity
                  style={styles.stepperMinusBtn}
                  activeOpacity={0.8}
                  onPress={() => onChangeValue(field.key, stepStepperValue(field, raw, -1))}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.farmDiary.newEntry.step3.stepperDecrease', { field: label })}
                  testID={`diary-stepper-dec-${field.key}`}
                >
                  <MinusIcon size={16} color={P.deepGreen} />
                </TouchableOpacity>

                <Text style={styles.stepperValue} testID={`diary-stepper-val-${field.key}`}>
                  {String(typeof raw === 'number' ? raw : field.default ?? 0)}
                </Text>

                <TouchableOpacity
                  style={styles.stepperPlusBtn}
                  activeOpacity={0.8}
                  onPress={() => onChangeValue(field.key, stepStepperValue(field, raw, 1))}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.farmDiary.newEntry.step3.stepperIncrease', { field: label })}
                  testID={`diary-stepper-inc-${field.key}`}
                >
                  <PlusIcon size={16} color={P.white} />
                </TouchableOpacity>
              </View>
            )}

            {(field.type === 'number' || field.type === 'minutes') && (
              <View style={[styles.inputWrap, error ? styles.inputWrapError : null]}>
                <TextInput
                  style={styles.textInput}
                  value={typeof raw === 'string' ? raw : raw !== undefined && raw !== null ? String(raw) : ''}
                  onChangeText={(txt) => onChangeValue(field.key, txt.replace(/[^0-9]/g, ''))}
                  keyboardType="numeric"
                  placeholder={placeholderText(field)}
                  placeholderTextColor={P.twGray400}
                  maxLength={field.type === 'minutes' ? 4 : 8}
                  accessibilityLabel={label}
                  testID={`diary-field-${field.key}`}
                />
              </View>
            )}

            {field.type === 'text' && (
              <View style={[styles.inputWrap, error ? styles.inputWrapError : null]}>
                <TextInput
                  style={styles.textInput}
                  value={typeof raw === 'string' ? raw : ''}
                  onChangeText={(txt) => onChangeValue(field.key, txt)}
                  placeholder={placeholderText(field)}
                  placeholderTextColor={P.twGray400}
                  maxLength={120}
                  accessibilityLabel={label}
                  testID={`diary-field-${field.key}`}
                />
              </View>
            )}

            {field.type === 'qty' && (() => {
              const qtyVal = (typeof raw === 'object' && raw !== null
                ? raw
                : { value: '', unit: field.units?.[0] ?? '' }) as QtyDraftValue;
              const units = field.units ?? [];
              const currentUnit = qtyVal.unit || units[0] || '';
              return (
                <View style={styles.qtyRow}>
                  <View style={[styles.inputWrap, styles.qtyAmountWrap, error ? styles.inputWrapError : null]}>
                    <TextInput
                      style={styles.textInput}
                      value={qtyVal.value ?? ''}
                      onChangeText={(txt) =>
                        onChangeValue(field.key, {
                          value: txt.replace(/[^0-9.]/g, ''),
                          unit: currentUnit,
                        } satisfies QtyDraftValue)
                      }
                      keyboardType="decimal-pad"
                      placeholder={placeholderText(field)}
                      placeholderTextColor={P.twGray400}
                      accessibilityLabel={label}
                      testID={`diary-field-${field.key}`}
                    />
                  </View>

                  <TouchableOpacity
                    style={[styles.inputWrap, styles.qtyUnitBtn]}
                    activeOpacity={0.8}
                    disabled={units.length <= 1}
                    onPress={() => setUnitModalField(field)}
                    accessibilityRole="button"
                    accessibilityLabel={`${label} ${t('farmer.farmDiary.newEntry.step3.selectUnitTitle')}`}
                    testID={`diary-qty-unit-${field.key}`}
                  >
                    <Text style={styles.qtyUnitText}>{unitLabelText(currentUnit)}</Text>
                    {units.length > 1 ? <ChevronDownIcon size={16} color={P.muted} /> : null}
                  </TouchableOpacity>
                </View>
              );
            })()}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );
      })}

      {/* ── Unit Chooser Modal ── */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={unitModalField !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setUnitModalField(null)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setUnitModalField(null)}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('farmer.farmDiary.newEntry.step3.selectUnitTitle')}</Text>
            {(unitModalField?.units ?? []).map((u) => {
              const cur = unitModalField ? (values[unitModalField.key] as QtyDraftValue | undefined) : undefined;
              const isSelected = cur?.unit === u;
              return (
                <TouchableOpacity
                  key={u}
                  style={[styles.modalOption, isSelected && styles.modalOptionSelected]}
                  onPress={() => {
                    if (unitModalField) {
                      onChangeValue(unitModalField.key, {
                        value: cur?.value ?? '',
                        unit: u,
                      } satisfies QtyDraftValue);
                    }
                    setUnitModalField(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={unitLabelText(u)}
                >
                  <Text style={[styles.modalOptionText, isSelected && styles.modalOptionTextSelected]}>
                    {unitLabelText(u)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fieldGroup: {
    marginBottom: spacing.lg,
  },
  fieldLabel: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    color: P.ink,
    marginBottom: spacing.sm,
  },
  requiredMark: {
    color: colors.danger,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: P.twGray200,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    height: INPUT_BOX_HEIGHT,
    backgroundColor: P.white,
  },
  inputWrapError: {
    borderColor: colors.danger,
  },
  textInput: {
    flex: 1,
    fontSize: typography.body,
    color: P.ink,
    paddingVertical: spacing.xs,
  },
  qtyRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  qtyAmountWrap: {
    flex: 1,
  },
  qtyUnitBtn: {
    width: QTY_UNIT_WIDTH,
    justifyContent: 'space-between',
  },
  qtyUnitText: {
    fontSize: typography.body,
    fontWeight: weights.semibold,
    color: P.ink,
  },
  segmentedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: P.lightGreen,
    borderRadius: radius.lg,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  segmentedOption: {
    flex: 1,
    minWidth: 64,
    minHeight: MIN_TOUCH_TARGET - spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  segmentedOptionSelected: {
    backgroundColor: P.primary,
  },
  segmentedOptionText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    color: P.deepGreen,
    textAlign: 'center',
  },
  segmentedOptionTextSelected: {
    color: P.white,
  },
  stepperWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1.5,
    borderColor: P.twGray200,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    height: INPUT_BOX_HEIGHT,
    backgroundColor: P.white,
  },
  stepperMinusBtn: {
    width: STEPPER_BTN_SIZE,
    height: STEPPER_BTN_SIZE,
    borderRadius: radius.full,
    backgroundColor: P.lightGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperPlusBtn: {
    width: STEPPER_BTN_SIZE,
    height: STEPPER_BTN_SIZE,
    borderRadius: radius.full,
    backgroundColor: P.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.ink,
  },
  errorText: {
    marginTop: spacing.xs,
    fontSize: typography.bodySmall,
    fontWeight: weights.semibold,
    color: colors.danger,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: tokens.color.adminScrim.hex,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  modalCard: {
    backgroundColor: P.white,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.ink,
    marginBottom: spacing.xs,
  },
  modalOption: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  modalOptionSelected: {
    backgroundColor: P.lightGreen,
    borderColor: P.primary,
  },
  modalOptionText: {
    fontSize: typography.body,
    fontWeight: weights.semibold,
    color: P.ink,
  },
  modalOptionTextSelected: {
    color: P.deepGreen,
    fontWeight: weights.bold,
  },
});
