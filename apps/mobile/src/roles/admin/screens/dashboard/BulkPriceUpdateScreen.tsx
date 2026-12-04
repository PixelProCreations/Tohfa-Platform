/**
 * Screen 41 — Bulk Update Ceilings (origin/Superadmin-main 3-step wizard),
 * wired to GET /fair-prices (live ceilings) and POST /fair-prices/bulk.
 *
 * BR-08: only pricing.fair_price.bulk_update may apply changes; the percentage
 * arithmetic is performed strictly on integer paise (toBulkDraftRows /
 * buildBulkFairPriceItems). All-or-nothing on the server.
 */
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { fromPaise, toPaise, type Money } from '@tohfa/shared-types';
import { adminErrorKey } from '../../api/errors';
import { PRICING_GRADES, type FairPriceCreateBody, type FairPriceFrequency, type PricingGrade } from '../../api/pricing';
import { useBulkFairPriceUpdate, useFairPriceList } from '../../api/pricingHooks';
import { formatPrice, toBulkDraftRows, todayInIndia } from '../../api/pricingMappers';
import { useCropMasterList } from '../../api/produceHooks';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { t } from '../../i18n';
import { parseRupeesToPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import { adminColors } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { queryViewState } from '../warehouse/shared/queryViewState';
import { bulkPriceUpdateStyles as styles } from './bulkPriceUpdateStyles';

export interface BulkPriceUpdateScreenProps {
  onBack: () => void;
  /** Permission check from /auth/me. Missing means nothing is permitted (fail closed). */
  can?: Can | undefined;
  /** The caller's warehouse, for the query cache key only. */
  warehouseId?: string | undefined;
  /** Fires only after the server applied the batch (a real 200). */
  onApplied?: ((applied: number) => void) | undefined;
}

const STEP_PERCENT = 1;
const PRESET_PERCENTS = [-10, -5, 5, 10] as const;

function BackArrowIcon({ size = 20, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M19 12H5M12 19l-7-7 7-7" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronDownIcon({ size = 15, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CalendarIcon({ size = 16, color = adminColors.muted }: { size?: number; color?: string }) {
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

function formatPercentLabel(pct: number): string {
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

function parsePercentValue(raw: string): number | null {
  const trimmed = raw.trim().replace(/^\+/, '').replace(/%$/, '');
  if (trimmed === '' || trimmed === '-') return null;
  const match = /^(-?)(\d{1,3})(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const neg = match[1] === '-';
  const wholeStr = match[2]!;
  const fracStr = (match[3] ?? '').padEnd(2, '0');
  let whole = 0;
  for (let i = 0; i < wholeStr.length; i++) {
    whole = whole * 10 + (wholeStr.charCodeAt(i) - 48);
  }
  let frac = 0;
  for (let i = 0; i < fracStr.length; i++) {
    frac = frac * 10 + (fracStr.charCodeAt(i) - 48);
  }
  const signedHundredths = (whole * 100 + frac) * (neg ? -1 : 1);
  const pct = signedHundredths / 100;
  if (pct < -99 || pct > 500) return null;
  return pct;
}

function paiseToPlainRupees(paise: number): string {
  const whole = Math.trunc(paise / 100);
  const frac = Math.abs(paise % 100);
  return frac === 0 ? `${whole}` : `${whole}.${String(frac).padStart(2, '0')}`;
}

function parsePositiveCeiling(raw: string): Money | null {
  const paise = parseRupeesToPaise(raw);
  if (paise === null || paise <= 0) return null;
  return fromPaise(paise);
}

interface BulkReviewEntry {
  key: string;
  cropId: string;
  cropName: string;
  grade: PricingGrade;
  currentCeiling: Money | null;
  proposedCeiling: Money | null;
  frequency: FairPriceFrequency | null;
  isCustom: boolean;
}

export function BulkPriceUpdateScreen({ onBack, can, warehouseId, onApplied }: BulkPriceUpdateScreenProps) {
  const canView = can !== undefined && can('pricing.fair_price.view');
  const canBulk = can !== undefined && can('pricing.fair_price.bulk_update');
  const canManageCrops = can !== undefined && can('admin.crop_taxonomy.manage');
  const list = useFairPriceList(warehouseId, {}, { enabled: canView });
  const cropMaster = useCropMasterList({ enabled: canManageCrops });
  const write = useBulkFairPriceUpdate({ enabled: canBulk });

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [percentage, setPercentage] = useState(5);
  const [percentageText, setPercentageText] = useState('5');
  const [priceOverrides, setPriceOverrides] = useState<Record<string, string>>({});
  const [unpricedGrades, setUnpricedGrades] = useState<Record<string, PricingGrade>>({});
  const [effectiveFrom, setEffectiveFrom] = useState(() => todayInIndia());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [confirmedCheckbox, setConfirmedCheckbox] = useState(true);
  const [filterCropId, setFilterCropId] = useState<string>('ALL');
  const [filterGrade, setFilterGrade] = useState<PricingGrade | 'ALL'>('ALL');
  const [dropdownKind, setDropdownKind] = useState<'crop' | 'grade' | null>(null);
  const [applied, setApplied] = useState<number | null>(null);

  const applyPercentageStep = (next: number) => {
    const clamped = Math.max(-99, Math.min(500, next));
    setApplied(null);
    setPercentage(clamped);
    setPercentageText(String(clamped));
  };

  const cropNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const crop of cropMaster.data?.items ?? []) {
      map.set(crop.id, crop.name);
    }
    return map;
  }, [cropMaster.data?.items]);

  const cropOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of list.items) {
      if (!map.has(row.cropId)) {
        map.set(row.cropId, row.cropName ?? cropNameMap.get(row.cropId) ?? t('pricingUpdate.noValue'));
      }
    }
    for (const crop of cropMaster.data?.items ?? []) {
      if (crop.isActive && !map.has(crop.id)) {
        map.set(crop.id, crop.name);
      }
    }
    return Array.from(map.entries()).map(([cropId, cropName]) => ({ cropId, cropName }));
  }, [list.items, cropMaster.data?.items, cropNameMap]);

  const unpricedCrops = useMemo(() => {
    const pricedIds = new Set(list.items.map((r) => r.cropId));
    return (cropMaster.data?.items ?? []).filter((crop) => crop.isActive && !pricedIds.has(crop.id));
  }, [list.items, cropMaster.data?.items]);

  const filteredUnpricedCrops = useMemo(
    () =>
      unpricedCrops.filter((crop) => {
        if (filterCropId !== 'ALL' && crop.id !== filterCropId) return false;
        if (filterGrade !== 'ALL' && (unpricedGrades[crop.id] ?? 'GRADE_1') !== filterGrade) return false;
        return true;
      }),
    [unpricedCrops, filterCropId, filterGrade, unpricedGrades],
  );

  const filteredRows = useMemo(() => {
    return list.items.filter((row) => {
      if (filterCropId !== 'ALL' && row.cropId !== filterCropId) return false;
      if (filterGrade !== 'ALL' && row.grade !== filterGrade) return false;
      return true;
    });
  }, [list.items, filterCropId, filterGrade]);

  const drafts = useMemo(() => toBulkDraftRows(filteredRows, selectedIds, percentage), [filteredRows, selectedIds, percentage]);

  const resolvedExistingRows = useMemo(
    () =>
      drafts.map((draft) => {
        const overrideRaw = priceOverrides[draft.row.id];
        const isCustom = overrideRaw !== undefined;
        const proposedCeiling = isCustom ? parsePositiveCeiling(overrideRaw) : draft.proposedCeiling;
        const inputValue = isCustom
          ? overrideRaw
          : draft.proposedCeiling === null
          ? ''
          : paiseToPlainRupees(toPaise(draft.proposedCeiling));
        return {
          draft,
          isCustom,
          proposedCeiling,
          inputValue,
        };
      }),
    [drafts, priceOverrides],
  );

  const resolvedUnpricedRows = useMemo(
    () =>
      filteredUnpricedCrops.map((crop) => {
        const key = `crop:${crop.id}`;
        const grade = unpricedGrades[crop.id] ?? 'GRADE_1';
        const overrideRaw = priceOverrides[key] ?? '';
        const proposedCeiling = parsePositiveCeiling(overrideRaw);
        const selected = selectedIds.includes(key) && proposedCeiling !== null;
        return {
          key,
          crop,
          grade,
          inputValue: overrideRaw,
          proposedCeiling,
          selected,
        };
      }),
    [filteredUnpricedCrops, unpricedGrades, priceOverrides, selectedIds],
  );

  const selectedReviewEntries = useMemo<BulkReviewEntry[]>(() => {
    const entries: BulkReviewEntry[] = [];
    for (const item of resolvedExistingRows) {
      if (!item.draft.selected) continue;
      entries.push({
        key: item.draft.row.id,
        cropId: item.draft.row.cropId,
        cropName: item.draft.row.cropName ?? cropNameMap.get(item.draft.row.cropId) ?? t('pricingUpdate.noValue'),
        grade: item.draft.row.grade,
        currentCeiling: item.draft.row.ceilingPrice,
        proposedCeiling: item.proposedCeiling,
        frequency: item.draft.row.frequency,
        isCustom: item.isCustom,
      });
    }
    for (const item of resolvedUnpricedRows) {
      if (!item.selected) continue;
      entries.push({
        key: item.key,
        cropId: item.crop.id,
        cropName: item.crop.name,
        grade: item.grade,
        currentCeiling: null,
        proposedCeiling: item.proposedCeiling,
        frequency: null,
        isCustom: true,
      });
    }
    return entries;
  }, [resolvedExistingRows, resolvedUnpricedRows, cropNameMap]);

  const items = useMemo<FairPriceCreateBody[] | null>(() => {
    if (selectedReviewEntries.length === 0) return null;
    const next: FairPriceCreateBody[] = [];
    for (const entry of selectedReviewEntries) {
      if (entry.proposedCeiling === null) return null;
      next.push({
        cropId: entry.cropId,
        grade: entry.grade,
        ceilingPrice: entry.proposedCeiling,
        effectiveFrom,
        ...(entry.frequency === null ? {} : { frequency: entry.frequency }),
      });
    }
    return next;
  }, [selectedReviewEntries, effectiveFrom]);

  const selectableVisibleIds = useMemo(() => {
    const ids: string[] = [];
    for (const item of resolvedExistingRows) {
      if (item.proposedCeiling !== null) ids.push(item.draft.row.id);
    }
    for (const item of resolvedUnpricedRows) {
      if (item.proposedCeiling !== null) ids.push(item.key);
    }
    return ids;
  }, [resolvedExistingRows, resolvedUnpricedRows]);

  const allFilteredSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedIds.includes(id));

  const toggleAllFiltered = () => {
    setApplied(null);
    if (allFilteredSelected) {
      const visibleSet = new Set(selectableVisibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...selectableVisibleIds])));
    }
  };

  const toggleSelection = (id: string) => {
    setApplied(null);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const setRowPriceInput = (rowKey: string, text: string) => {
    setApplied(null);
    setPriceOverrides((prev) => ({ ...prev, [rowKey]: text }));
    if (parsePositiveCeiling(text) !== null) {
      setSelectedIds((prev) => (prev.includes(rowKey) ? prev : [...prev, rowKey]));
    }
  };

  const cycleUnpricedGrade = (cropId: string) => {
    setUnpricedGrades((prev) => {
      const current = prev[cropId] ?? 'GRADE_1';
      const idx = PRICING_GRADES.indexOf(current);
      const next = PRICING_GRADES[(idx + 1) % PRICING_GRADES.length] ?? 'GRADE_1';
      return { ...prev, [cropId]: next };
    });
  };

  const overrideCount = Object.keys(priceOverrides).length;
  const hasCustomSelection = selectedReviewEntries.some((e) => e.isCustom);
  const adjustmentSummary = hasCustomSelection
    ? t('pricingUpdate.bulk.adjustmentCustom')
    : formatPercentLabel(percentage);

  const applyDisabled = !canBulk || !confirmedCheckbox || items === null || write.isPending;
  const errorKey = write.error === undefined || write.error === null ? null : adminErrorKey(write.error);

  const handleApply = () => {
    if (applyDisabled || items === null) return;
    setApplied(null);
    write.run(items, (result) => {
      setApplied(result.applied);
      setSelectedIds([]);
      setPriceOverrides({});
      write.finish();
      if (onApplied) onApplied(result.applied);
    });
  };

  const dash = t('pricingUpdate.noValue');
  const view = queryViewState({
    isLoading: list.isLoading,
    error: list.error,
    itemCount: list.items.length + unpricedCrops.length,
  });

  const handleHeaderBack = () => {
    if (currentStep > 1) {
      setCurrentStep((s) => (s - 1) as 1 | 2 | 3);
    } else {
      onBack();
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={handleHeaderBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('pricingUpdate.back')}
          testID="pricingUpdate.bulk.back"
        >
          <BackArrowIcon />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('pricingUpdate.bulk.title')}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 3-Step Wizard Stepper */}
        <View style={styles.stepperContainer}>
          <View style={styles.stepperRow}>
            <View style={styles.stepItem}>
              <View style={[styles.stepCircle, currentStep >= 1 ? styles.stepCircleActive : styles.stepCircleInactive]}>
                <Text style={[styles.stepCircleText, currentStep < 1 && styles.stepCircleTextInactive]}>1</Text>
              </View>
              <Text style={[styles.stepLabel, currentStep === 1 && styles.stepLabelActive]}>
                {t('pricingUpdate.bulk.stepEdit')}
              </Text>
            </View>
            <View style={[styles.stepConnector, currentStep > 1 && styles.stepConnectorActive]} />
            <View style={styles.stepItem}>
              <View style={[styles.stepCircle, currentStep >= 2 ? styles.stepCircleActive : styles.stepCircleInactive]}>
                <Text style={[styles.stepCircleText, currentStep < 2 && styles.stepCircleTextInactive]}>2</Text>
              </View>
              <Text style={[styles.stepLabel, currentStep === 2 && styles.stepLabelActive]}>
                {t('pricingUpdate.bulk.stepReview')}
              </Text>
            </View>
            <View style={[styles.stepConnector, currentStep > 2 && styles.stepConnectorActive]} />
            <View style={styles.stepItem}>
              <View style={[styles.stepCircle, currentStep >= 3 ? styles.stepCircleActive : styles.stepCircleInactive]}>
                <Text style={[styles.stepCircleText, currentStep < 3 && styles.stepCircleTextInactive]}>3</Text>
              </View>
              <Text style={[styles.stepLabel, currentStep === 3 && styles.stepLabelActive]}>
                {t('pricingUpdate.bulk.stepConfirm')}
              </Text>
            </View>
          </View>
        </View>

        {!canView ? <AdminEmptyState title={t('pricingCeiling.notAvailable.title')} /> : null}
        {canView && view === 'loading' ? <AdminLoadingState /> : null}
        {canView && view === 'error' ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
        {canView && view === 'empty' ? <AdminEmptyState title={t('pricingUpdate.bulk.empty')} /> : null}

        {canView && view === 'ready' && currentStep === 1 ? (
          <View>
            {/* Filter & Percentage Card */}
            <View style={styles.filterCard}>
              <View style={styles.rowGap}>
                <TouchableOpacity
                  style={[styles.dropdownBox, styles.flexOne]}
                  onPress={() => setDropdownKind('crop')}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.cropFilter"
                >
                  <Text style={styles.dropdownBoxText} numberOfLines={1}>
                    {filterCropId === 'ALL'
                      ? t('pricingUpdate.bulk.allCrops')
                      : cropOptions.find((c) => c.cropId === filterCropId)?.cropName ?? t('pricingUpdate.bulk.allCrops')}
                  </Text>
                  <ChevronDownIcon />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dropdownBox, styles.flexOne]} onPress={() => setDropdownKind('grade')} activeOpacity={0.7}>
                  <Text style={styles.dropdownBoxText} numberOfLines={1}>
                    {filterGrade === 'ALL' ? t('pricingUpdate.bulk.allGrades') : t(`pricingCeiling.grade.${filterGrade}` as never)}
                  </Text>
                  <ChevronDownIcon />
                </TouchableOpacity>
              </View>

              <View style={styles.percentControlsRow}>
                <View style={styles.flexOne}>
                  <Text style={styles.miniLabel}>{t('pricingUpdate.bulk.percentageLabel')}</Text>
                  <View style={styles.modeValueWrap}>
                    <TouchableOpacity
                      style={styles.stepMiniBtn}
                      onPress={() => applyPercentageStep(percentage - STEP_PERCENT)}
                      testID="pricingUpdate.bulk.decrease"
                    >
                      <Text style={styles.stepMiniBtnText}>−</Text>
                    </TouchableOpacity>
                    <View style={styles.percentInputWrap}>
                      <TextInput
                        style={styles.percentInput}
                        value={percentageText}
                        onChangeText={(txt) => {
                          setApplied(null);
                          setPercentageText(txt);
                          const parsed = parsePercentValue(txt);
                          if (parsed !== null) setPercentage(parsed);
                        }}
                        keyboardType="numbers-and-punctuation"
                        maxLength={6}
                        testID="pricingUpdate.bulk.percentInput"
                      />
                      <Text style={styles.percentSuffix}>%</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.stepMiniBtn}
                      onPress={() => applyPercentageStep(percentage + STEP_PERCENT)}
                      testID="pricingUpdate.bulk.increase"
                    >
                      <Text style={styles.stepMiniBtnText}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.flexOne}>
                  <Text style={styles.miniLabel}>{t('pricingUpdate.bulk.effectiveDateLabel')}</Text>
                  <TouchableOpacity style={styles.datePickerWrap} onPress={() => setCalendarOpen(true)} activeOpacity={0.7}>
                    <Text style={styles.datePickerText}>{effectiveFrom}</Text>
                    <CalendarIcon />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.presetRow}>
                {PRESET_PERCENTS.map((preset) => {
                  const active = percentage === preset;
                  return (
                    <TouchableOpacity
                      key={preset}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => applyPercentageStep(preset)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {formatPercentLabel(preset)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {overrideCount > 0 ? (
                <TouchableOpacity
                  style={styles.resetCustomBtn}
                  onPress={() => {
                    setApplied(null);
                    setPriceOverrides({});
                  }}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.resetCustom"
                >
                  <Text style={styles.resetCustomText}>
                    {t('pricingUpdate.bulk.resetCustom', { count: overrideCount })}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Price Table */}
            <View style={styles.tableCard}>
              <View style={styles.tableHeaderRow}>
                <TouchableOpacity style={styles.cropCheckCell} onPress={toggleAllFiltered} activeOpacity={0.7}>
                  <View style={[styles.checkbox, allFilteredSelected && styles.checkboxActive]}>
                    {allFilteredSelected ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                  </View>
                  <Text style={styles.tableColHeader}>{t('pricingUpdate.bulk.colCropGrade')}</Text>
                </TouchableOpacity>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colCurrent')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colProposed')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colChange')}</Text>
              </View>

              {resolvedExistingRows.map(({ draft, isCustom, inputValue }) => (
                <View key={draft.row.id} style={styles.tableRow}>
                  <TouchableOpacity
                    style={styles.cropCheckCell}
                    onPress={() => toggleSelection(draft.row.id)}
                    activeOpacity={0.7}
                    testID={`pricingUpdate.bulk.row.${draft.row.id}`}
                  >
                    <View style={[styles.checkbox, draft.selected && styles.checkboxActive]}>
                      {draft.selected ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                    </View>
                    <View>
                      <Text style={styles.cropName}>
                        {draft.row.cropName ?? cropNameMap.get(draft.row.cropId) ?? dash}
                      </Text>
                      <Text style={styles.gradeText}>{t(`pricingCeiling.grade.${draft.row.grade}` as never)}</Text>
                    </View>
                  </TouchableOpacity>
                  <Text style={styles.colPrice}>{formatPrice(draft.row.ceilingPrice) ?? dash}</Text>
                  <View style={[styles.colPrice, { alignItems: 'center' }]}>
                    <TextInput
                      style={[styles.proposedInput, isCustom && styles.proposedInputCustom]}
                      value={inputValue}
                      onChangeText={(txt) => setRowPriceInput(draft.row.id, txt)}
                      keyboardType="decimal-pad"
                      placeholder={t('pricingUpdate.bulk.pricePlaceholder')}
                      placeholderTextColor={adminColors.placeholder}
                      testID={`pricingUpdate.bulk.rowInput.${draft.row.id}`}
                    />
                  </View>
                  <Text style={styles.colPrice}>
                    {isCustom ? t('pricingUpdate.bulk.customLabel') : formatPercentLabel(percentage)}
                  </Text>
                </View>
              ))}

              {resolvedUnpricedRows.map(({ key, crop, grade, inputValue, proposedCeiling, selected }) => {
                const hasValidPrice = proposedCeiling !== null;
                return (
                  <View
                    key={`crop-${crop.id}`}
                    style={[styles.tableRow, !hasValidPrice && styles.tableRowMuted]}
                    testID={`pricingUpdate.bulk.cropMissing.${crop.id}`}
                  >
                    <View style={styles.cropCheckCell}>
                      <TouchableOpacity
                        onPress={() => {
                          if (hasValidPrice) toggleSelection(key);
                        }}
                        disabled={!hasValidPrice}
                        activeOpacity={0.7}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            !hasValidPrice && styles.checkboxDisabled,
                            selected && styles.checkboxActive,
                          ]}
                        >
                          {selected ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                        </View>
                      </TouchableOpacity>
                      <View>
                        <Text style={styles.cropName}>{crop.name}</Text>
                        <TouchableOpacity
                          style={styles.gradeCycleBtn}
                          onPress={() => cycleUnpricedGrade(crop.id)}
                          activeOpacity={0.7}
                          testID={`pricingUpdate.bulk.unpricedGrade.${crop.id}`}
                        >
                          <Text style={styles.gradeText}>{t(`pricingCeiling.grade.${grade}` as never)}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    <Text style={styles.colPrice}>{dash}</Text>
                    <View style={[styles.colPrice, { alignItems: 'center' }]}>
                      <TextInput
                        style={[styles.proposedInput, hasValidPrice && styles.proposedInputCustom]}
                        value={inputValue}
                        onChangeText={(txt) => setRowPriceInput(key, txt)}
                        keyboardType="decimal-pad"
                        placeholder={t('pricingUpdate.bulk.pricePlaceholder')}
                        placeholderTextColor={adminColors.placeholder}
                        testID={`pricingUpdate.bulk.unpricedInput.${crop.id}`}
                      />
                    </View>
                    <View style={[styles.colPrice, { alignItems: 'center' }]}>
                      {hasValidPrice ? (
                        <Text style={styles.colPrice}>{t('pricingUpdate.bulk.customLabel')}</Text>
                      ) : (
                        <View style={styles.missingPill}>
                          <Text style={styles.missingPillText}>{t('pricingUpdate.bulk.statusMissing')}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>

            {filteredUnpricedCrops.length > 0 ? (
              <Text style={[styles.noteText, { marginBottom: 12 }]} testID="pricingUpdate.bulk.missingCeilingNote">
                {t('pricingUpdate.bulk.missingCeilingNote')}
              </Text>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryBtn, items === null && styles.primaryBtnDisabled]}
              disabled={items === null}
              onPress={() => setCurrentStep(2)}
              activeOpacity={0.8}
              testID="pricingUpdate.bulk.toReview"
            >
              <Text style={styles.primaryBtnText}>{t('pricingUpdate.bulk.continueReview')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {canView && view === 'ready' && currentStep === 2 ? (
          <View>
            <View style={styles.tableCard}>
              <View style={styles.tableHeaderRow}>
                <Text style={[styles.tableColHeader, { flex: 1.4 }]}>{t('pricingUpdate.bulk.colCropGrade')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colCurrent')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colProposed')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colStatus')}</Text>
              </View>

              {selectedReviewEntries.map((entry) => {
                const ready = entry.proposedCeiling !== null;
                return (
                  <View key={entry.key} style={styles.tableRow}>
                    <View style={{ flex: 1.4 }}>
                      <Text style={styles.cropName}>{entry.cropName}</Text>
                      <Text style={styles.gradeText}>{t(`pricingCeiling.grade.${entry.grade}` as never)}</Text>
                    </View>
                    <Text style={styles.colPrice}>{formatPrice(entry.currentCeiling) ?? dash}</Text>
                    <Text style={[styles.colPrice, { fontWeight: '700' }]}>{formatPrice(entry.proposedCeiling) ?? dash}</Text>
                    <View style={[styles.colPrice, { alignItems: 'center' }]}>
                      <View style={ready ? styles.readyPill : styles.missingPill}>
                        <Text style={ready ? styles.readyPillText : styles.missingPillText}>
                          {ready ? t('pricingUpdate.bulk.statusReady') : t('pricingUpdate.bulk.statusMissing')}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.reviewSummaryCard}>
              <View style={styles.summaryHeader}>
                <Text style={styles.summaryTitle}>{t('pricingUpdate.bulk.reviewSummary')}</Text>
                <Text style={styles.summaryCount}>
                  {t('pricingUpdate.bulk.selectedCountLabel', { count: selectedReviewEntries.length })}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.totalRecords')}</Text>
                <Text style={styles.summaryValue}>{selectedReviewEntries.length}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.adjustment')}</Text>
                <Text style={styles.summaryValue}>{adjustmentSummary}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.effectiveFrom')}</Text>
                <Text style={styles.summaryValue}>{effectiveFrom}</Text>
              </View>
            </View>

            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setCurrentStep(1)} activeOpacity={0.8}>
                <Text style={styles.secondaryBtnText}>{t('pricingUpdate.bulk.backToEdit')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, items === null && styles.primaryBtnDisabled]}
                disabled={items === null}
                onPress={() => setCurrentStep(3)}
                activeOpacity={0.8}
                testID="pricingUpdate.bulk.toConfirm"
              >
                <Text style={styles.primaryBtnText}>{t('pricingUpdate.bulk.continueConfirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {canView && view === 'ready' && currentStep === 3 ? (
          <View>
            <View style={styles.detailsCardOrange}>
              <View style={styles.summaryHeader}>
                <Text style={styles.summaryTitle}>{t('pricingUpdate.bulk.finalConfirmation')}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.itemsToUpdate')}</Text>
                <Text style={styles.summaryValue}>{selectedReviewEntries.length}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.effectiveFrom')}</Text>
                <Text style={styles.summaryValue}>{effectiveFrom}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.adjustment')}</Text>
                <Text style={styles.summaryValue}>{adjustmentSummary}</Text>
              </View>
            </View>

            <TouchableOpacity style={styles.checkboxRow} onPress={() => setConfirmedCheckbox((c) => !c)} activeOpacity={0.8}>
              <View style={[styles.checkbox, confirmedCheckbox && styles.checkboxActive]}>
                {confirmedCheckbox ? <Text style={styles.checkboxCheck}>✓</Text> : null}
              </View>
              <Text style={styles.checkboxLabel}>{t('pricingUpdate.bulk.confirmCheck')}</Text>
            </TouchableOpacity>

            <Text style={styles.noteText}>{t('pricingUpdate.bulk.effectiveNote', { date: effectiveFrom })}</Text>
            {!canBulk ? <Text style={styles.noteText}>{t('pricingUpdate.bulk.notPermitted')}</Text> : null}
            {errorKey !== null ? <Text style={styles.errorText}>{t(errorKey)}</Text> : null}
            {applied !== null && errorKey === null ? (
              <Text style={styles.successText} testID="pricingUpdate.bulk.applied">
                {t('pricingUpdate.bulk.applied', { count: applied })}
              </Text>
            ) : null}

            <View style={[styles.btnRow, { marginTop: 12 }]}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setCurrentStep(2)} activeOpacity={0.8}>
                <Text style={styles.secondaryBtnText}>{t('pricingUpdate.back')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, applyDisabled && styles.primaryBtnDisabled]}
                disabled={applyDisabled}
                onPress={handleApply}
                activeOpacity={0.8}
                testID="pricingUpdate.bulk.apply"
              >
                {write.isPending ? <ActivityIndicator color={adminColors.onBrand} style={{ marginRight: 6 }} /> : null}
                <Text style={styles.primaryBtnText}>
                  {write.isPending ? t('pricingUpdate.bulk.applying') : t('pricingUpdate.bulk.apply')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Crop & Grade Filter Modals */}
      <Modal visible={dropdownKind !== null} transparent animationType="fade" onRequestClose={() => setDropdownKind(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setDropdownKind(null)}>
          <View style={styles.modalCard}>
            <ScrollView>
              {dropdownKind === 'crop' ? (
                <>
                  <TouchableOpacity
                    style={[styles.modalOption, filterCropId === 'ALL' && styles.modalOptionActive]}
                    onPress={() => {
                      setFilterCropId('ALL');
                      setDropdownKind(null);
                    }}
                  >
                    <Text style={[styles.modalOptionText, filterCropId === 'ALL' && styles.modalOptionTextActive]}>
                      {t('pricingUpdate.bulk.allCrops')}
                    </Text>
                  </TouchableOpacity>
                  {cropOptions.map((c) => {
                    const active = filterCropId === c.cropId;
                    return (
                      <TouchableOpacity
                        key={c.cropId}
                        style={[styles.modalOption, active && styles.modalOptionActive]}
                        onPress={() => {
                          setFilterCropId(c.cropId);
                          setDropdownKind(null);
                        }}
                        testID={`pricingUpdate.bulk.cropOption.${c.cropId}`}
                      >
                        <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>{c.cropName}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </>
              ) : null}
              {dropdownKind === 'grade'
                ? (['ALL', ...PRICING_GRADES] as const).map((g) => {
                    const active = filterGrade === g;
                    return (
                      <TouchableOpacity
                        key={g}
                        style={[styles.modalOption, active && styles.modalOptionActive]}
                        onPress={() => {
                          setFilterGrade(g);
                          setDropdownKind(null);
                        }}
                      >
                        <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>
                          {g === 'ALL' ? t('pricingUpdate.bulk.allGrades') : t(`pricingCeiling.grade.${g}` as never)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                : null}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <AdminCalendarPickerModal
        visible={calendarOpen}
        format="YYYY-MM-DD"
        value={effectiveFrom}
        onSelect={setEffectiveFrom}
        onClose={() => setCalendarOpen(false)}
      />
    </SafeAreaView>
  );
}
