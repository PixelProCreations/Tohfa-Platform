import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { fromPaise, toPaise } from '@tohfa/shared-types';
import { adminErrorKey } from '../../../api/errors';
import { PRICING_GRADES, type PricingGrade } from '../../../api/pricing';
import { useCreateRetailPrice, useFairPriceList, useRetailPriceList } from '../../../api/pricingHooks';
import { buildRetailPriceBody, formatPrice, retailDraftCheck, todayInIndia } from '../../../api/pricingMappers';
import { useCropMasterList } from '../../../api/produceHooks';
import type { RetailPriceRowView } from '../../../api/pricingTypes';
import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../../theme';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { BackArrowIcon } from '../ceiling/PricingIcons';
import { gradeLabel } from '../ceiling/pricingLogic';
import type { PricingRecordItem } from './MarketPricingOverviewScreen';

function LockIcon({ size = 14, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 11H5a2 2 0 00-2 2v7a2 2 0 002 2h14a2 2 0 002-2v-7a2 2 0 00-2-2zM7 11V7a5 5 0 0110 0v4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDownIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export interface EditRetailPriceScreenProps {
  onBack: () => void;
  can?: Can | undefined;
  warehouseId?: string | undefined;
  row?: RetailPriceRowView | undefined;
  record?: PricingRecordItem | null;
  onSaveSuccess?: (updatedRecord?: PricingRecordItem) => void;
}

export function EditRetailPriceScreen({
  onBack,
  can,
  warehouseId,
  row,
  record,
  onSaveSuccess,
}: EditRetailPriceScreenProps) {
  const isCreateMode = row === undefined && (record === undefined || record === null);
  const canSet = Boolean(can?.('pricing.retail_price.set'));
  const canViewFair = Boolean(can?.('pricing.fair_price.view'));
  const canViewRetail = Boolean(can?.('pricing.retail_price.view'));
  const canManageCrops = Boolean(can?.('admin.crop_taxonomy.manage'));

  const fairList = useFairPriceList(warehouseId, {}, { enabled: isCreateMode && canSet && canViewFair });
  const retailList = useRetailPriceList(warehouseId, {}, { enabled: isCreateMode && canSet && canViewRetail });
  const cropMaster = useCropMasterList({ enabled: isCreateMode && canSet && canManageCrops });
  const write = useCreateRetailPrice({ enabled: canSet && (row !== undefined || isCreateMode) });

  const [selectedCropId, setSelectedCropId] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<PricingGrade>('GRADE_1');
  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [gradeModalVisible, setGradeModalVisible] = useState(false);
  const [newPrice, setNewPrice] = useState('');
  const [reason, setReason] = useState('');

  const cropOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const fp of fairList.items) {
      if (!map.has(fp.cropId)) map.set(fp.cropId, fp.cropName ?? ADMIN_NO_VALUE);
    }
    for (const crop of cropMaster.data?.items ?? []) {
      if (crop.isActive && !map.has(crop.id)) map.set(crop.id, crop.name);
    }
    return Array.from(map.entries()).map(([cropId, cropName]) => ({ cropId, cropName }));
  }, [fairList.items, cropMaster.data?.items]);

  const effectiveCropId = row?.cropId ?? selectedCropId;
  const effectiveGrade: PricingGrade = row?.grade ?? selectedGrade;
  const matchedFairRow = useMemo(
    () =>
      isCreateMode && effectiveCropId !== ''
        ? fairList.items.find((fp) => fp.cropId === effectiveCropId && fp.grade === effectiveGrade) ?? null
        : null,
    [isCreateMode, fairList.items, effectiveCropId, effectiveGrade],
  );
  const matchedRetailRow = useMemo(
    () =>
      isCreateMode && effectiveCropId !== ''
        ? retailList.items.find((rp) => rp.cropId === effectiveCropId && rp.grade === effectiveGrade) ?? null
        : null,
    [isCreateMode, retailList.items, effectiveCropId, effectiveGrade],
  );

  const effectiveFrom = todayInIndia();
  const selectedCropLabel = cropOptions.find((c) => c.cropId === effectiveCropId)?.cropName ?? ADMIN_NO_VALUE;
  const productLabel = row
    ? (row.cropName ?? ADMIN_NO_VALUE)
    : record
    ? record.product
    : effectiveCropId !== ''
    ? selectedCropLabel
    : t('pricingOverview.edit.selectCropPlaceholder');
  const categoryLabel = row ? (row.category ?? ADMIN_NO_VALUE) : (record?.category ?? ADMIN_NO_VALUE);
  const gradeDisplay = row
    ? gradeLabel(row.grade)
    : record
    ? record.grade
    : gradeLabel(selectedGrade);
  const currentRetailMoney = row?.retailPrice ?? matchedRetailRow?.retailPrice ?? null;
  const currentRetailDisplay = row || isCreateMode ? (formatPrice(currentRetailMoney) ?? ADMIN_NO_VALUE) : (record?.retailPrice ?? ADMIN_NO_VALUE);
  const ceilingMoney = row?.ceilingPrice ?? matchedFairRow?.ceilingPrice ?? null;
  const ceilingDisplay = row || isCreateMode ? (formatPrice(ceilingMoney) ?? ADMIN_NO_VALUE) : (record?.ceiling ?? ADMIN_NO_VALUE);
  const effectiveDisplay = row?.effectiveFrom ?? matchedRetailRow?.effectiveFrom ?? (record?.updatedAt ?? ADMIN_NO_VALUE);

  const missingCeilingInCreate = isCreateMode && effectiveCropId !== '' && matchedFairRow === null;
  const check = retailDraftCheck(newPrice, ceilingMoney);
  const activeRetailContext = row ?? matchedRetailRow;
  const body =
    effectiveCropId === ''
      ? null
      : buildRetailPriceBody({
          cropId: effectiveCropId,
          grade: effectiveGrade,
          priceInput: newPrice,
          effectiveFrom,
          ...(activeRetailContext?.markupPct == null ? {} : { markupPct: activeRetailContext.markupPct }),
          ...(activeRetailContext?.gstInclusive == null ? {} : { gstInclusive: activeRetailContext.gstInclusive }),
        });

  const proposedText = check.kind === 'checked' || check.kind === 'noCeiling' ? (formatPrice(check.proposed) ?? ADMIN_NO_VALUE) : ADMIN_NO_VALUE;
  const diffText =
    check.kind === 'checked' && ceilingMoney !== null
      ? fromPaise(Math.abs(toPaise(ceilingMoney) - toPaise(check.proposed)))
      : ADMIN_NO_VALUE;
  const isOverCeiling = check.kind === 'checked' && check.comparison.position === 'above';
  const hasProposed = check.kind === 'checked' || check.kind === 'noCeiling';
  const canSubmit = canSet && body !== null && !missingCeilingInCreate && !isOverCeiling && !write.isPending;

  const errorKey = write.error !== undefined && write.error !== null ? adminErrorKey(write.error) : null;

  const handleSave = () => {
    if (!hasProposed) {
      Alert.alert(t('pricingOverview.edit.alert.requiredTitle'), t('pricingOverview.edit.alert.requiredPrice'));
      return;
    }
    if (isOverCeiling || body === null) {
      Alert.alert(t('pricingOverview.edit.alert.requiredTitle'), t('pricingOverview.edit.calloutAbove'));
      return;
    }
    if (!canSet) {
      Alert.alert(t('pricingOverview.edit.alert.requiredTitle'), t('pricingOverview.edit.notPermitted'));
      return;
    }
    write.run(body, () => {
      write.finish();
      if (onSaveSuccess) onSaveSuccess(record ?? undefined);
      else onBack();
    });
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.headerBackBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('pricingOverview.a11y.back')}
          >
            <BackArrowIcon />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            {isCreateMode ? t('pricingOverview.edit.createTitle') : t('pricingOverview.edit.title')}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {isCreateMode ? (
          <>
            <Text style={styles.fieldLabel}>{t('pricingOverview.edit.selectCrop')}</Text>
            <TouchableOpacity
              style={styles.pickerBox}
              onPress={() => setCropModalVisible(true)}
              activeOpacity={0.75}
              testID="editRetail.cropPicker"
            >
              <Text style={[styles.pickerText, effectiveCropId === '' && styles.pickerPlaceholder]} numberOfLines={1}>
                {productLabel}
              </Text>
              <ChevronDownIcon />
            </TouchableOpacity>

            <Text style={styles.fieldLabel}>{t('pricingOverview.edit.selectGrade')}</Text>
            <TouchableOpacity
              style={styles.pickerBox}
              onPress={() => setGradeModalVisible(true)}
              activeOpacity={0.75}
              testID="editRetail.gradePicker"
            >
              <Text style={styles.pickerText}>{gradeDisplay}</Text>
              <ChevronDownIcon />
            </TouchableOpacity>

            {missingCeilingInCreate ? (
              <View style={styles.warningBox} testID="editRetail.noCeilingWarning">
                <Text style={styles.warningText}>{t('pricingOverview.edit.noCeilingWarning')}</Text>
              </View>
            ) : null}
          </>
        ) : null}

        <Text style={styles.sectionHeading}>{t('pricingOverview.edit.section')}</Text>

        <View style={styles.tableCard}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.productCrop')}</Text>
            <Text style={styles.tableValue}>{productLabel}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.category')}</Text>
            <Text style={styles.tableValue}>{categoryLabel}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.grade')}</Text>
            <Text style={styles.tableValue}>{gradeDisplay}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.pricingUnit')}</Text>
            <Text style={styles.tableValue}>{record?.pricingUnit ?? '₹/kg'}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.currentRetail')}</Text>
            <Text style={styles.tableValue}>{currentRetailDisplay}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.applicableCeiling')}</Text>
            <Text style={styles.tableValue}>{ceilingDisplay}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.currentEffectiveDate')}</Text>
            <Text style={styles.tableValue}>{effectiveDisplay}</Text>
          </View>
        </View>

        <Text style={styles.fieldLabel}>{t('pricingOverview.edit.newPriceLabel')}</Text>
        <TextInput
          style={styles.textInput}
          keyboardType="decimal-pad"
          value={newPrice}
          onChangeText={setNewPrice}
          placeholder={t('pricingOverview.edit.newPricePlaceholder')}
          placeholderTextColor={adminColors.placeholder}
          testID="editRetail.input"
        />

        <View style={styles.fieldLabelWithIconRow}>
          <Text style={styles.fieldLabelNoMargin}>{t('pricingOverview.edit.effectiveFrom')}</Text>
          <LockIcon />
        </View>
        <View style={styles.readonlyInputBox}>
          <Text style={styles.readonlyInputText}>{effectiveFrom}</Text>
        </View>

        <Text style={styles.fieldLabel}>{t('pricingOverview.edit.reasonLabel')}</Text>
        <TextInput
          style={styles.textAreaInput}
          multiline
          numberOfLines={3}
          value={reason}
          onChangeText={setReason}
          placeholder={t('pricingOverview.edit.reasonPlaceholder')}
          placeholderTextColor={adminColors.placeholder}
        />

        <View style={styles.summaryCard}>
          <View style={styles.tableRow}>
            <Text style={styles.summaryLabel}>{t('pricingOverview.edit.currentRetail')}</Text>
            <Text style={styles.summaryValue}>{currentRetailDisplay}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.summaryLabel}>{t('pricingOverview.edit.proposedRetail')}</Text>
            <Text style={styles.summaryValue}>{proposedText}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.summaryLabel}>{t('pricingOverview.edit.applicableCeiling')}</Text>
            <Text style={styles.summaryValue}>{ceilingDisplay}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.summaryLabel}>{t('pricingOverview.edit.difference')}</Text>
            <Text style={styles.summaryValue}>{diffText === ADMIN_NO_VALUE ? diffText : `₹${diffText}`}</Text>
          </View>

          <View style={styles.calloutBox}>
            <Text style={styles.calloutText}>
              {!hasProposed
                ? t('pricingOverview.edit.calloutEmpty')
                : isOverCeiling
                ? t('pricingOverview.edit.calloutAbove')
                : t('pricingOverview.edit.calloutWithin')}
            </Text>
          </View>

          {errorKey !== null ? <Text style={styles.calloutText}>{t(errorKey)}</Text> : null}
        </View>

        <View style={styles.bottomButtonsRow}>
          <TouchableOpacity style={styles.cancelBtn} onPress={onBack} activeOpacity={0.8}>
            <Text style={styles.cancelBtnText}>{t('pricingOverview.edit.cancel')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveBtn, canSubmit && styles.saveBtnActive]}
            onPress={handleSave}
            disabled={!canSubmit}
            activeOpacity={0.8}
            testID="editRetail.save"
          >
            {write.isPending ? <ActivityIndicator color={adminColors.onBrand} /> : null}
            <Text style={[styles.saveBtnText, canSubmit && styles.saveBtnTextActive]}>
              {write.isPending ? t('pricingOverview.edit.saving') : t('pricingOverview.edit.save')}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal visible={cropModalVisible} transparent animationType="fade" onRequestClose={() => setCropModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCropModalVisible(false)}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('pricingOverview.edit.selectCrop')}</Text>
            <ScrollView style={styles.modalScroll}>
              {cropOptions.map((c) => {
                const chosen = effectiveCropId === c.cropId;
                return (
                  <TouchableOpacity
                    key={c.cropId}
                    style={[styles.modalOption, chosen && styles.modalOptionActive]}
                    onPress={() => {
                      setSelectedCropId(c.cropId);
                      setCropModalVisible(false);
                    }}
                    testID={`editRetail.cropOption.${c.cropId}`}
                  >
                    <Text style={[styles.modalOptionText, chosen && styles.modalOptionTextActive]}>{c.cropName}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={gradeModalVisible} transparent animationType="fade" onRequestClose={() => setGradeModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setGradeModalVisible(false)}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('pricingOverview.edit.selectGrade')}</Text>
            {PRICING_GRADES.map((g) => {
              const chosen = selectedGrade === g;
              return (
                <TouchableOpacity
                  key={g}
                  style={[styles.modalOption, chosen && styles.modalOptionActive]}
                  onPress={() => {
                    setSelectedGrade(g);
                    setGradeModalVisible(false);
                  }}
                  testID={`editRetail.gradeOption.${g}`}
                >
                  <Text style={[styles.modalOptionText, chosen && styles.modalOptionTextActive]}>{gradeLabel(g)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.onBrand,
    flex: 1,
    marginLeft: 6,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl * 2,
  },

  sectionHeading: {
    ...adminType.sectionHead,
    fontSize: 14,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
  },

  // Table Card
  tableCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
  },
  tableLabel: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.muted,
  },
  tableValue: {
    ...adminType.body,
    fontSize: 12.5,
    fontWeight: '700',
    color: adminColors.ink,
  },
  tableDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    opacity: 0.5,
  },

  // Fields
  fieldLabel: {
    ...adminType.caption,
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 6,
    marginTop: 4,
  },
  fieldLabelNoMargin: {
    ...adminType.caption,
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.ink,
  },
  fieldLabelWithIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 4,
    marginBottom: 6,
    marginTop: 4,
  },
  textInput: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },
  readonlyInputBox: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.canvas,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    justifyContent: 'center',
    marginBottom: adminSpacing.md,
  },
  readonlyInputText: {
    ...adminType.body,
    fontSize: 13,
    color: adminColors.muted,
  },
  textAreaInput: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 10,
    height: 80,
    textAlignVertical: 'top',
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },

  // Summary Comparison Card
  summaryCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  summaryLabel: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.muted,
  },
  summaryValue: {
    ...adminType.body,
    fontSize: 12.5,
    fontWeight: '700',
    color: adminColors.ink,
  },
  calloutBox: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    paddingVertical: 10,
    paddingHorizontal: adminSpacing.md,
    marginTop: 10,
  },
  calloutText: {
    ...adminType.caption,
    fontSize: 12,
    fontWeight: '600',
    color: adminColors.muted,
  },

  // Bottom Buttons
  bottomButtonsRow: {
    flexDirection: 'row',
    columnGap: 10,
    marginBottom: adminSpacing.xl,
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  saveBtnText: {
    ...adminType.rowTitle,
    fontSize: 13.5,
    fontWeight: '700',
    color: adminColors.muted,
  },
  saveBtnTextActive: {
    color: adminColors.onBrand,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    ...adminType.rowTitle,
    fontSize: 13.5,
    fontWeight: '700',
    color: adminColors.ink,
  },
  pickerBox: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.md,
  },
  pickerText: {
    ...adminType.body,
    color: adminColors.ink,
    flex: 1,
  },
  pickerPlaceholder: {
    color: adminColors.placeholder,
  },
  warningBox: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  warningText: {
    ...adminType.caption,
    color: adminColors.warning.text,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    padding: adminSpacing.xl,
  },
  modalCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    maxHeight: '70%',
    ...adminShadow.md,
  },
  modalTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  modalScroll: {
    maxHeight: 320,
  },
  modalOption: {
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.sm,
    borderRadius: adminRadius.sm,
  },
  modalOptionActive: {
    backgroundColor: adminColors.brandTint,
  },
  modalOptionText: {
    ...adminType.body,
    color: adminColors.ink,
  },
  modalOptionTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
});
