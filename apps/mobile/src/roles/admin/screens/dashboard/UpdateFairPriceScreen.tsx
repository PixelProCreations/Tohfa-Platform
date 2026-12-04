/**
 * Screen 40 — Set / Update Fair Price Ceilings (origin/Superadmin-main design),
 * wired live to GET /fair-prices (crop options) and POST /fair-prices (write).
 *
 * BR-08: only pricing.fair_price.set may save a ceiling; Save stays disabled
 * without permission, without a valid positive crop+amount, or while pending.
 * Money stays in integer paise (parseRupeesToPaise / formatPaise).
 */
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { toPaise, type Money } from '@tohfa/shared-types';
import { adminErrorKey } from '../../api/errors';
import { FAIR_PRICE_FREQUENCIES, PRICING_GRADES, type FairPriceFrequency, type PricingGrade } from '../../api/pricing';
import { useCreateFairPrice, useCreateRetailPrice, useFairPriceList, useRetailPriceList } from '../../api/pricingHooks';
import { buildFairPriceBody, buildRetailPriceBody, formatPrice, todayInIndia } from '../../api/pricingMappers';
import { useCropMasterList } from '../../api/produceHooks';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { t } from '../../i18n';
import { formatPaise, parseRupeesToPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import {
  ADMIN_BUTTON_HEIGHT,
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';

/** The ceiling row the list handed over. Everything comes from GET /fair-prices. */
export interface FairPriceSelection {
  cropId: string;
  cropName: string | null;
  grade: PricingGrade;
  ceilingPrice: Money | null;
  frequency: FairPriceFrequency | null;
}

export interface UpdateFairPriceScreenProps {
  onBack: () => void;
  /** Permission check from /auth/me. Missing means nothing is permitted (fail closed). */
  can?: Can | undefined;
  /** The caller's warehouse, for the query cache key only. */
  warehouseId?: string | undefined;
  /** The ceiling being changed. When omitted, the Super Admin picks a crop from live ceilings. */
  selection?: FairPriceSelection | undefined;
  /** Fires only after the server stored the new ceiling (a real 201). */
  onSaved?: (() => void) | undefined;
}

const STEP_PAISE = 100;

function BackArrowIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M19 12H5M12 19l-7-7 7-7" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function SproutCircleIcon() {
  return (
    <View style={styles.sproutCircle}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 21V12M12 12C12 7 7 5 4 5c0 4 2 7 8 7zM12 12c0-5 5-7 8-7 0 4-2 7-8 7z"
          stroke={adminColors.brand}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

function ChevronDownIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CalendarIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 4H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2zM16 2v4M8 2v4M3 10h18"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function paiseToPlainRupees(paise: number): string {
  const whole = Math.trunc(paise / 100);
  const rem = Math.abs(paise % 100);
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

export function UpdateFairPriceScreen({ onBack, can, warehouseId, selection, onSaved }: UpdateFairPriceScreenProps) {
  const canView = can !== undefined && can('pricing.fair_price.view');
  const canSet = can !== undefined && can('pricing.fair_price.set');
  const canViewRetail = can !== undefined && can('pricing.retail_price.view');
  const canSetRetail = can !== undefined && can('pricing.retail_price.set');
  const canManageCrops = can !== undefined && can('admin.crop_taxonomy.manage');
  const list = useFairPriceList(warehouseId, {}, { enabled: canView });
  const retailList = useRetailPriceList(warehouseId, {}, { enabled: canViewRetail && canSetRetail });
  const cropMaster = useCropMasterList({ enabled: canManageCrops });
  const write = useCreateFairPrice({ enabled: canSet });
  const retailWrite = useCreateRetailPrice({ enabled: canSetRetail });

  const [pickedCropId, setPickedCropId] = useState<string>(selection?.cropId ?? '');
  const [pickedCropName, setPickedCropName] = useState<string | null>(selection?.cropName ?? null);
  const [grade, setGrade] = useState<PricingGrade>(selection?.grade ?? 'GRADE_1');
  const [amountInput, setAmountInput] = useState<string>(
    selection?.ceilingPrice != null ? paiseToPlainRupees(toPaise(selection.ceilingPrice)) : '',
  );
  const [retailPriceInput, setRetailPriceInput] = useState<string>('');
  const [frequency, setFrequency] = useState<FairPriceFrequency>(selection?.frequency ?? 'WEEKLY');
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => todayInIndia());
  const [notes, setNotes] = useState<string>('');
  const [saved, setSaved] = useState(false);

  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [gradeModalVisible, setGradeModalVisible] = useState(false);
  const [calendarVisible, setCalendarVisible] = useState(false);

  const cropOptions = useMemo(() => {
    const seen = new Map<string, string>();
    if (selection?.cropId) {
      seen.set(selection.cropId, selection.cropName ?? t('pricingUpdate.noValue'));
    }
    for (const row of list.items) {
      if (!seen.has(row.cropId)) {
        seen.set(row.cropId, row.cropName ?? t('pricingUpdate.noValue'));
      }
    }
    for (const crop of cropMaster.data?.items ?? []) {
      if (crop.isActive && !seen.has(crop.id)) {
        seen.set(crop.id, crop.name);
      }
    }
    return Array.from(seen.entries()).map(([cropId, cropName]) => ({ cropId, cropName }));
  }, [list.items, cropMaster.data?.items, selection]);

  const activeCropId = pickedCropId !== '' ? pickedCropId : (selection?.cropId ?? '');
  const activeCropName =
    pickedCropName ?? cropOptions.find((c) => c.cropId === activeCropId)?.cropName ?? null;

  const matchingRow = useMemo(
    () => list.items.find((r) => r.cropId === activeCropId && r.grade === grade) ?? null,
    [list.items, activeCropId, grade],
  );
  const matchingRetailRow = useMemo(
    () => retailList.items.find((r) => r.cropId === activeCropId && r.grade === grade) ?? null,
    [retailList.items, activeCropId, grade],
  );

  const selectCropAndSeedFields = (cropId: string, cropName: string) => {
    setPickedCropId(cropId);
    setPickedCropName(cropName);
    setRetailPriceInput('');
    setSaved(false);
    const row = list.items.find((r) => r.cropId === cropId && r.grade === grade)
      ?? list.items.find((r) => r.cropId === cropId);
    if (row) {
      setGrade(row.grade);
      if (row.ceilingPrice != null) {
        setAmountInput(paiseToPlainRupees(toPaise(row.ceilingPrice)));
      }
      if (row.frequency != null) {
        setFrequency(row.frequency);
      }
    } else {
      setAmountInput('');
    }
    setCropModalVisible(false);
  };

  const stepAmount = (deltaPaise: number) => {
    const current = parseRupeesToPaise(amountInput) ?? 0;
    const next = Math.max(STEP_PAISE, current + deltaPaise);
    setAmountInput(paiseToPlainRupees(next));
    setSaved(false);
  };

  const body =
    activeCropId === ''
      ? null
      : buildFairPriceBody({
          cropId: activeCropId,
          grade,
          ceilingInput: amountInput,
          effectiveFrom,
          frequency,
          notes,
        });

  const parsedPreviewPaise = parseRupeesToPaise(amountInput);
  const hasRetailInput = canSetRetail && retailPriceInput.trim() !== '';
  const parsedRetailPaise = hasRetailInput ? parseRupeesToPaise(retailPriceInput) : null;
  const retailBody =
    hasRetailInput && activeCropId !== ''
      ? buildRetailPriceBody({
          cropId: activeCropId,
          grade,
          priceInput: retailPriceInput,
          effectiveFrom,
        })
      : null;
  const retailInvalid = hasRetailInput && (parsedRetailPaise === null || parsedRetailPaise <= 0);
  const retailAboveCeiling =
    hasRetailInput &&
    !retailInvalid &&
    parsedRetailPaise !== null &&
    parsedPreviewPaise !== null &&
    parsedRetailPaise > parsedPreviewPaise;

  const isSaving = write.isPending || retailWrite.isPending;
  const saveDisabled = !canSet || body === null || retailInvalid || retailAboveCeiling || isSaving;
  const activeError = retailWrite.error ?? write.error;
  const errorKey = activeError === undefined || activeError === null ? null : adminErrorKey(activeError);

  const handleSave = () => {
    if (saveDisabled || body === null) return;
    setSaved(false);
    if (retailBody === null) {
      write.run(body, () => {
        setSaved(true);
        write.finish();
        if (onSaved) onSaved();
      });
      return;
    }
    write.run(body, () => {
      write.finish();
      retailWrite.run(retailBody, () => {
        setSaved(true);
        retailWrite.finish();
        if (onSaved) onSaved();
      });
    });
  };

  const dash = t('pricingUpdate.noValue');
  const currentCeilingMoney = matchingRow?.ceilingPrice ?? (selection?.grade === grade ? selection.ceilingPrice : null);
  const currentText =
    currentCeilingMoney == null
      ? t('pricingUpdate.fair.currentUnknown')
      : t('pricingUpdate.fair.current', { price: formatPrice(currentCeilingMoney) ?? dash });

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('pricingUpdate.back')}
          testID="pricingUpdate.fair.back"
        >
          <BackArrowIcon size={20} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('pricingUpdate.fair.headerTitle')}</Text>
      </View>

      <KeyboardAvoidingView style={styles.flexOne} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.flexOne} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Crop Selector Card */}
          <TouchableOpacity
            style={styles.cropSelectorCard}
            onPress={() => setCropModalVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            testID="pricingUpdate.fair.cropPicker"
          >
            <View style={styles.cropSelectorLeft}>
              <SproutCircleIcon />
              <View style={styles.cropSelectorMeta}>
                <Text style={styles.cropName}>{activeCropName ?? t('pricingUpdate.fair.selectCrop')}</Text>
                <Text style={styles.cropSubtitle}>{currentText}</Text>
              </View>
            </View>
            <ChevronDownIcon size={20} color={adminColors.muted} />
          </TouchableOpacity>

          {/* Main Form Card */}
          <View style={styles.formCard}>
            {/* Grade Dropdown */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {t('pricingUpdate.fair.gradeLabel')} <Text style={styles.requiredStar}>*</Text>
              </Text>
              <TouchableOpacity
                style={styles.dropdownInput}
                onPress={() => setGradeModalVisible(true)}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID="pricingUpdate.fair.gradePicker"
              >
                <Text style={styles.dropdownInputValue}>{t(`pricingCeiling.grade.${grade}` as never)}</Text>
                <ChevronDownIcon size={18} color={adminColors.muted} />
              </TouchableOpacity>
            </View>

            {/* Ceiling Amount + Steppers */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {t('pricingUpdate.fair.amountLabel')} <Text style={styles.requiredStar}>*</Text>
              </Text>
              <View style={styles.amountStepRow}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => stepAmount(-STEP_PAISE)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={t('pricingUpdate.fair.decrease')}
                  testID="pricingUpdate.fair.decrease"
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.amountInput}
                  value={amountInput}
                  onChangeText={(txt) => {
                    setAmountInput(txt);
                    setSaved(false);
                  }}
                  keyboardType="decimal-pad"
                  placeholder={t('pricingUpdate.fair.amountPlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  testID="pricingUpdate.fair.amountInput"
                />
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => stepAmount(STEP_PAISE)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={t('pricingUpdate.fair.increase')}
                  testID="pricingUpdate.fair.increase"
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>
              {parsedPreviewPaise !== null ? (
                <Text style={styles.previewText} testID="pricingUpdate.fair.amount">
                  {formatPaise(parsedPreviewPaise)}
                </Text>
              ) : null}
            </View>

            {canSetRetail ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('pricingUpdate.fair.retailAmountLabel')}</Text>
                <TextInput
                  style={styles.amountInput}
                  value={retailPriceInput}
                  onChangeText={(txt) => {
                    setRetailPriceInput(txt);
                    setSaved(false);
                  }}
                  keyboardType="decimal-pad"
                  placeholder={t('pricingUpdate.fair.retailAmountPlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  testID="pricingUpdate.fair.retailAmountInput"
                />
                {matchingRetailRow?.retailPrice != null ? (
                  <Text style={styles.noteText}>
                    {t('pricingUpdate.fair.current', { price: formatPrice(matchingRetailRow.retailPrice) ?? dash })}
                  </Text>
                ) : null}
                {parsedRetailPaise !== null && !retailInvalid && !retailAboveCeiling ? (
                  <Text style={styles.previewText} testID="pricingUpdate.fair.retailAmount">
                    {formatPaise(parsedRetailPaise)}
                  </Text>
                ) : null}
                {retailInvalid ? (
                  <Text style={styles.errorText} testID="pricingUpdate.fair.retailError">
                    {t('pricingUpdate.fair.retailInvalid')}
                  </Text>
                ) : null}
                {retailAboveCeiling ? (
                  <Text style={styles.errorText} testID="pricingUpdate.fair.retailError">
                    {t('pricingUpdate.fair.retailAboveCeiling')}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Frequency Selection */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {t('pricingUpdate.fair.frequencyLabel')} <Text style={styles.requiredStar}>*</Text>
              </Text>
              <View style={styles.frequencyRow}>
                {FAIR_PRICE_FREQUENCIES.map((freq) => {
                  const isSelected = frequency === freq;
                  return (
                    <TouchableOpacity
                      key={freq}
                      style={[styles.frequencyPill, isSelected && styles.frequencyPillActive]}
                      onPress={() => setFrequency(freq)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      testID={`pricingUpdate.fair.freq.${freq}`}
                    >
                      <View style={[styles.radioCircle, isSelected && styles.radioCircleActive]}>
                        {isSelected ? <View style={styles.radioDot} /> : null}
                      </View>
                      <Text style={[styles.frequencyText, isSelected && styles.frequencyTextActive]}>
                        {t(`pricingCeiling.frequency.${freq}` as never)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Effective From Calendar */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('pricingUpdate.fair.effectiveFromLabel')}</Text>
              <TouchableOpacity
                style={styles.iconInputWrap}
                onPress={() => setCalendarVisible(true)}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID="pricingUpdate.fair.effectivePicker"
              >
                <CalendarIcon size={18} color={adminColors.muted} />
                <Text style={styles.effectiveText}>{effectiveFrom}</Text>
              </TouchableOpacity>
            </View>

            {/* Reason / Notes */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('pricingUpdate.fair.reasonLabel')}</Text>
              <View style={styles.textareaContainer}>
                <TextInput
                  style={styles.textarea}
                  value={notes}
                  onChangeText={(txt) => setNotes(txt.slice(0, 300))}
                  placeholder={t('pricingUpdate.fair.reasonPlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />
                <Text style={styles.charCounter}>{`${notes.length} / 300`}</Text>
              </View>
            </View>

            <Text style={styles.noteText}>{t('pricingUpdate.fair.effectiveNote', { date: effectiveFrom })}</Text>
            {!canSet ? <Text style={styles.noteText}>{t('pricingUpdate.fair.notPermitted')}</Text> : null}
            {canSet && activeCropId === '' ? <Text style={styles.noteText}>{t('pricingUpdate.fair.noSelection')}</Text> : null}
            {errorKey !== null ? (
              <Text style={styles.errorText} testID="pricingUpdate.fair.error">
                {t(errorKey)}
              </Text>
            ) : null}
            {saved && errorKey === null ? (
              <Text style={styles.successText} testID="pricingUpdate.fair.saved">
                {retailBody !== null ? t('pricingUpdate.fair.retailBothSaved') : t('pricingUpdate.fair.saved')}
              </Text>
            ) : null}
          </View>

          {/* Bottom Actions */}
          <View style={styles.bottomActions}>
            <TouchableOpacity
              style={[styles.primarySaveBtn, saveDisabled && styles.primarySaveBtnDisabled]}
              onPress={handleSave}
              disabled={saveDisabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: saveDisabled, busy: isSaving }}
              testID="pricingUpdate.fair.save"
            >
              {isSaving ? <ActivityIndicator color={adminColors.onBrand} style={styles.spinnerMargin} /> : null}
              <Text style={styles.primarySaveBtnText}>
                {isSaving ? t('pricingUpdate.fair.saving') : t('pricingUpdate.fair.save')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryCancelBtn}
              onPress={onBack}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryCancelBtnText}>{t('pricingUpdate.fair.cancel')}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Live Crop Picker Modal */}
      <Modal visible={cropModalVisible} transparent animationType="fade" onRequestClose={() => setCropModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCropModalVisible(false)}>
          <View style={styles.dropdownModalCard}>
            <Text style={styles.dropdownModalTitle}>{t('pricingUpdate.fair.selectCrop')}</Text>
            <ScrollView style={styles.modalScroll}>
              {cropOptions.map((c) => {
                const chosen = activeCropId === c.cropId;
                return (
                  <TouchableOpacity
                    key={c.cropId}
                    style={[styles.dropdownOptionRow, chosen && styles.dropdownOptionRowActive]}
                    onPress={() => selectCropAndSeedFields(c.cropId, c.cropName)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextActive]}>{c.cropName}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      {/* Grade Picker Modal */}
      <Modal visible={gradeModalVisible} transparent animationType="fade" onRequestClose={() => setGradeModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setGradeModalVisible(false)}>
          <View style={styles.dropdownModalCard}>
            <Text style={styles.dropdownModalTitle}>{t('pricingUpdate.fair.gradeLabel')}</Text>
            {PRICING_GRADES.map((g) => {
              const chosen = grade === g;
              return (
                <TouchableOpacity
                  key={g}
                  style={[styles.dropdownOptionRow, chosen && styles.dropdownOptionRowActive]}
                  onPress={() => {
                    setGrade(g);
                    setGradeModalVisible(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextActive]}>
                    {t(`pricingCeiling.grade.${g}` as never)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>

      <AdminCalendarPickerModal
        visible={calendarVisible}
        format="YYYY-MM-DD"
        value={effectiveFrom}
        onSelect={setEffectiveFrom}
        onClose={() => setCalendarVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flexOne: { flex: 1 },
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: adminSpacing.sm,
  },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  scrollContent: { padding: adminSpacing.md, paddingBottom: adminSpacing.xxxl },
  cropSelectorCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  cropSelectorLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  sproutCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cropSelectorMeta: { marginLeft: adminSpacing.sm, flex: 1 },
  cropName: { ...adminType.rowTitle, color: adminColors.ink },
  cropSubtitle: { ...adminType.caption, color: adminColors.muted, marginTop: 2 },
  formCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  fieldGroup: { marginBottom: adminSpacing.md },
  fieldLabel: { ...adminType.rowTitle, color: adminColors.ink, marginBottom: adminSpacing.xs },
  requiredStar: { color: adminColors.danger.text },
  dropdownInput: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.sm,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownInputValue: { ...adminType.body, color: adminColors.ink },
  amountStepRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { ...adminType.title, color: adminColors.ink },
  amountInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.sm,
    height: 44,
    ...adminType.body,
    color: adminColors.ink,
  },
  previewText: { ...adminType.caption, color: adminColors.brandDeep, marginTop: adminSpacing.xs },
  frequencyRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    overflow: 'hidden',
  },
  frequencyPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: adminSpacing.sm,
    backgroundColor: adminColors.card,
    gap: adminSpacing.xs,
  },
  frequencyPillActive: { backgroundColor: adminColors.brandTint },
  radioCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: adminColors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: { borderColor: adminColors.brand },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: adminColors.brand },
  frequencyText: { ...adminType.body, color: adminColors.muted },
  frequencyTextActive: { color: adminColors.brand, fontWeight: '700' },
  iconInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.sm,
    height: 44,
    gap: adminSpacing.sm,
  },
  effectiveText: { ...adminType.body, color: adminColors.ink },
  textareaContainer: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    padding: adminSpacing.sm,
  },
  textarea: { minHeight: 84, ...adminType.body, color: adminColors.ink, padding: 0 },
  charCounter: { ...adminType.caption, color: adminColors.muted, textAlign: 'right', marginTop: adminSpacing.xs },
  noteText: { ...adminType.caption, color: adminColors.muted, marginTop: adminSpacing.xs },
  errorText: { ...adminType.caption, color: adminColors.danger.text, marginTop: adminSpacing.sm },
  successText: { ...adminType.caption, color: adminColors.success.text, marginTop: adminSpacing.sm },
  bottomActions: { gap: adminSpacing.sm },
  primarySaveBtn: {
    backgroundColor: adminColors.brand,
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySaveBtnDisabled: { opacity: 0.5 },
  spinnerMargin: { marginRight: adminSpacing.xs },
  primarySaveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  secondaryCancelBtn: {
    backgroundColor: adminColors.card,
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryCancelBtnText: { ...adminType.rowTitle, color: adminColors.ink },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    padding: adminSpacing.xl,
  },
  dropdownModalCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    maxHeight: '70%',
    ...adminShadow.md,
  },
  dropdownModalTitle: { ...adminType.sectionHead, color: adminColors.ink, marginBottom: adminSpacing.sm },
  modalScroll: { maxHeight: 320 },
  dropdownOptionRow: {
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.sm,
    borderRadius: adminRadius.sm,
  },
  dropdownOptionRowActive: { backgroundColor: adminColors.brandTint },
  dropdownOptionText: { ...adminType.body, color: adminColors.ink },
  dropdownOptionTextActive: { color: adminColors.brand, fontWeight: '700' },
});
