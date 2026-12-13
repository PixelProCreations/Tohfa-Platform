/**
 * Screen 41 — Bulk Update Ceilings (BR-08, BR-281), rebuilt on POST /fair-prices/bulk/preview
 * and hardened POST /fair-prices/bulk, preserving HEAD's 3-step clean table layout.
 *
 * Categories come from useCatalogCategories() + offeredCategories(); every price comes from the
 * per-row boxes and the server preview (owner 12/11: no percent box, −/+ or preset chips, so the
 * screen always sends MANUAL); REJECT grade is never offered; Confirmation opens
 * AdminConfirmDialog before submitting; result panel stays visible until Done is tapped.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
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
import { fromPaise, type Money } from '@tohfa/shared-types';
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import {
  SELLABLE_PRICING_GRADES,
  type BulkFairPriceResult,
  type BulkPreviewRequest,
  type BulkPreviewRowDto,
  type FairPriceCreateBody,
  type FairPriceFrequency,
  type SellablePricingGrade,
} from '../../api/pricing';
import { useBulkFairPricePreview, useBulkFairPriceUpdate, useFairPriceList } from '../../api/pricingHooks';
import { formatPrice, todayInIndia } from '../../api/pricingMappers';
import { useCatalogCategories, useCropMasterList } from '../../api/produceHooks';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { t } from '../../i18n';
import { parseRupeesToPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import { adminColors } from '../../theme';
import { offeredCategories } from '../produce/cropFormLogic';
import { PRICING_UI_DEFAULTS } from '../pricing/pricingDecisions';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { bulkPriceUpdateStyles as styles } from './bulkPriceUpdateStyles';

export interface BulkPriceUpdateScreenProps {
  onBack: () => void;
  /** Permission check from /auth/me. Missing means nothing is permitted (fail closed). */
  can?: Can | undefined;
  /** The caller's warehouse, for the query cache key only. */
  warehouseId?: string | undefined;
  /** Fires when the user taps Done after the server applied the batch (a real 200). */
  onApplied?: ((applied: number) => void) | undefined;
}

const PREVIEW_DEBOUNCE_MS = 400;
const NOTE_MAX_LENGTH = 300;
const ALL_FILTER = 'ALL';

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

function parsePositiveCeiling(raw: string): Money | null {
  const paise = parseRupeesToPaise(raw);
  if (paise === null || paise <= 0) return null;
  return fromPaise(paise);
}

function rowKey(cropId: string, grade: SellablePricingGrade): string {
  return `${cropId}:${grade}`;
}

function formatChangeHundredths(change: number | null): string {
  if (change === null) return t('pricingUpdate.noValue');
  const abs = Math.abs(change);
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  const numStr = frac === 0 ? `${whole}` : `${whole}.${String(frac).padStart(2, '0')}`;
  return change >= 0 ? `+${numStr}%` : `-${numStr}%`;
}

function extractRowErrors(err: unknown, sentItems: readonly FairPriceCreateBody[] | null): Record<string, string> {
  if (!(err instanceof ApiError)) return {};
  const out: Record<string, string> = {};
  const problemErrors = err.problem.errors;
  if (problemErrors) {
    for (const [k, msgs] of Object.entries(problemErrors)) {
      if (Array.isArray(msgs) && msgs.length > 0) {
        const msg = String(msgs[0]);
        const idxMatch = /^(?:body\.)?items\.(\d+)/.exec(k);
        if (idxMatch && sentItems) {
          const item = sentItems[Number(idxMatch[1])];
          if (item) {
            out[`${item.cropId}:${item.grade}`] = msg;
            continue;
          }
        }
        out[k] = msg;
      }
    }
  }
  const meta = err.problem.meta;
  if (meta && Array.isArray(meta['errors'])) {
    meta['errors'].forEach((entry: unknown, idx: number) => {
      if (!entry || typeof entry !== 'object') return;
      const obj = entry as Record<string, unknown>;
      const msg = obj['message'] ?? obj['detail'] ?? obj['reason'];
      if (typeof msg !== 'string' || msg.trim() === '') return;
      if (typeof obj['cropId'] === 'string' && typeof obj['grade'] === 'string') {
        out[`${obj['cropId']}:${obj['grade']}`] = msg;
      } else if (typeof obj['index'] === 'number' && sentItems && sentItems[obj['index']]) {
        const item = sentItems[obj['index']]!;
        out[`${item.cropId}:${item.grade}`] = msg;
      } else {
        out[`meta-err-${idx}`] = msg;
      }
    });
  }
  if (meta && typeof meta['cropId'] === 'string' && typeof meta['grade'] === 'string') {
    const rk = `${meta['cropId']}:${meta['grade']}`;
    if (!out[rk]) {
      out[rk] = err.problem.detail ?? err.problem.title;
    }
  }
  return out;
}

export function BulkPriceUpdateScreen({ onBack, can, warehouseId, onApplied }: BulkPriceUpdateScreenProps) {
  const canView = can !== undefined && can('pricing.fair_price.view');
  const canBulk = can !== undefined && can('pricing.fair_price.bulk_update');
  const canManageCrops = can !== undefined && can('admin.crop_taxonomy.manage');

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [filterCategoryId, setFilterCategoryId] = useState<string>(ALL_FILTER);
  const [filterCropId, setFilterCropId] = useState<string>(ALL_FILTER);
  const [filterGrade, setFilterGrade] = useState<SellablePricingGrade | typeof ALL_FILTER>(ALL_FILTER);
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => todayInIndia());
  const [note, setNote] = useState<string>('');
  const [overridesMap, setOverridesMap] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [confirmedCheckbox, setConfirmedCheckbox] = useState<boolean>(PRICING_UI_DEFAULTS.confirmPreticked);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState<boolean>(false);
  const [dropdownKind, setDropdownKind] = useState<'crop' | 'grade' | null>(null);
  const [calendarOpen, setCalendarOpen] = useState<boolean>(false);
  const [applyResult, setApplyResult] = useState<BulkFairPriceResult | null>(null);
  const [rowErrorMap, setRowErrorMap] = useState<Record<string, string>>({});
  const inFlightRef = useRef(false);
  // Rows whose checkbox the user tapped. Every other row's tick follows its price box (owner
  // 12/11): a typed price that differs from the current one ticks it, clearing the box unticks it.
  const handTickedRef = useRef<Set<string>>(new Set());

  const categoriesQuery = useCatalogCategories({ enabled: canView });
  const cropMasterQuery = useCropMasterList({ enabled: canManageCrops });
  const existingCeilingsQuery = useFairPriceList(warehouseId, {}, { enabled: canView });
  const write = useBulkFairPriceUpdate({ enabled: canBulk });

  const categoryChoices = useMemo(
    () => offeredCategories(categoriesQuery.data?.items),
    [categoriesQuery.data?.items],
  );

  const cropOptions = useMemo(() => {
    const all = cropMasterQuery.data?.items ?? [];
    return all
      .filter((c) => c.isActive && (filterCategoryId === ALL_FILTER || c.categoryId === filterCategoryId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [cropMasterQuery.data?.items, filterCategoryId]);

  const frequencyByKey = useMemo(() => {
    const map = new Map<string, FairPriceFrequency>();
    for (const r of existingCeilingsQuery.items) {
      if (r.frequency && (r.grade === 'GRADE_1' || r.grade === 'GRADE_2' || r.grade === 'GRADE_3')) {
        map.set(`${r.cropId}:${r.grade}`, r.frequency);
      }
    }
    return map;
  }, [existingCeilingsQuery.items]);

  const validOverrides = useMemo(() => {
    const list: Array<{ cropId: string; grade: SellablePricingGrade; ceilingPrice: Money }> = [];
    for (const [k, raw] of Object.entries(overridesMap)) {
      const parsed = parsePositiveCeiling(raw);
      if (!parsed) continue;
      const [cropId, grade] = k.split(':') as [string, SellablePricingGrade];
      if (cropId && grade) {
        list.push({ cropId, grade, ceilingPrice: parsed });
      }
    }
    return list;
  }, [overridesMap]);

  // Owner 12/11: no Percentage | Manual switch and no percent box, -/+ or preset chips. Every price
  // is typed in its row, so the screen always previews and applies in MANUAL (the server still
  // accepts PERCENT; this screen no longer sends it). Only rows with a typed price are READY.
  const livePreviewRequest = useMemo<BulkPreviewRequest | null>(() => {
    if (!canView) return null;
    const filter: NonNullable<BulkPreviewRequest['filter']> = {};
    if (filterCategoryId !== ALL_FILTER) filter.categoryIds = [filterCategoryId];
    if (filterCropId !== ALL_FILTER) filter.cropIds = [filterCropId];
    if (filterGrade !== ALL_FILTER) filter.grades = [filterGrade];

    return {
      effectiveFrom,
      mode: 'MANUAL',
      ...(Object.keys(filter).length > 0 ? { filter } : {}),
      ...(validOverrides.length > 0 ? { overrides: validOverrides } : {}),
    };
  }, [canView, filterCategoryId, filterCropId, filterGrade, effectiveFrom, validOverrides]);

  const [debouncedRequest, setDebouncedRequest] = useState<BulkPreviewRequest | null>(livePreviewRequest);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedRequest(livePreviewRequest), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [livePreviewRequest]);

  const preview = useBulkFairPricePreview(warehouseId, debouncedRequest, { enabled: canView });

  const previewRows = preview.data?.rows ?? [];
  const readyRows = useMemo(() => previewRows.filter((r) => r.status === 'READY'), [previewRows]);
  const selectedRows = useMemo(
    () => previewRows.filter((r) => r.status === 'READY' && Boolean(selectedKeys[rowKey(r.cropId, r.grade)])),
    [previewRows, selectedKeys],
  );

  const items = useMemo<FairPriceCreateBody[] | null>(() => {
    if (selectedRows.length === 0) return null;
    const list: FairPriceCreateBody[] = [];
    for (const r of selectedRows) {
      if (r.proposedCeiling === null) return null;
      const existingFreq = frequencyByKey.get(rowKey(r.cropId, r.grade));
      list.push({
        cropId: r.cropId,
        grade: r.grade,
        ceilingPrice: r.proposedCeiling,
        effectiveFrom,
        ...(existingFreq ? { frequency: existingFreq } : {}),
        basisFairPriceId: r.basisFairPriceId,
        source: 'MANUAL',
      });
    }
    return list;
  }, [selectedRows, frequencyByKey, effectiveFrom]);

  const overrideCount = useMemo(
    () => Object.values(overridesMap).filter((v) => v.trim() !== '').length,
    [overridesMap],
  );

  const hasMissingBasisRow = useMemo(
    () => previewRows.some((r) => r.status === 'NO_BASIS' || r.currentCeiling === null),
    [previewRows],
  );

  const warningTotals = useMemo(() => {
    let retail = 0;
    let listings = 0;
    for (const r of selectedRows) {
      retail += r.warnings.retailAbove.length;
      listings += r.warnings.listingsAbove;
    }
    return { retail, listings };
  }, [selectedRows]);

  const allReadySelected =
    readyRows.length > 0 && readyRows.every((r) => Boolean(selectedKeys[rowKey(r.cropId, r.grade)]));

  const toggleAllReady = () => {
    if (allReadySelected) {
      setSelectedKeys({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of readyRows) next[rowKey(r.cropId, r.grade)] = true;
      setSelectedKeys(next);
    }
  };

  const toggleRow = (r: BulkPreviewRowDto) => {
    if (r.status !== 'READY') return;
    const k = rowKey(r.cropId, r.grade);
    handTickedRef.current.add(k);
    setSelectedKeys((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  /** Tick a row when its typed price changes the current ceiling; untick it when that is undone. */
  const autoTickFromPrice = (r: BulkPreviewRowDto, typed: string) => {
    const k = rowKey(r.cropId, r.grade);
    if (handTickedRef.current.has(k)) return;
    const typedPaise = parseRupeesToPaise(typed);
    const currentPaise = r.currentCeiling === null ? null : parseRupeesToPaise(r.currentCeiling);
    const changesPrice = typedPaise !== null && typedPaise > 0 && typedPaise !== currentPaise;
    setSelectedKeys((prev) => {
      if (Boolean(prev[k]) === changesPrice) return prev;
      const next = { ...prev };
      if (changesPrice) next[k] = true;
      else delete next[k];
      return next;
    });
  };

  const handleConfirmApply = async () => {
    if (inFlightRef.current || !canBulk || items === null || write.isPending) return;
    inFlightRef.current = true;
    setRowErrorMap({});
    try {
      const res = await write.mutateAsync({
        mode: 'MANUAL',
        ...(note.trim() !== '' ? { note: note.trim() } : {}),
        items,
      });
      setApplyResult(res);
      setConfirmDialogOpen(false);
      write.finish();
    } catch (err) {
      setConfirmDialogOpen(false);
      const errorsByKey = extractRowErrors(err, items);
      setRowErrorMap(errorsByKey);
      // A refused row is shown on its own row, which only step 1 draws, so go back there.
      if (previewRows.some((r) => errorsByKey[rowKey(r.cropId, r.grade)] !== undefined)) setCurrentStep(1);
      void preview.refetch();
    } finally {
      inFlightRef.current = false;
    }
  };

  const leaveAfterApply = (applied: number) => {
    if (onApplied) onApplied(applied);
    else onBack();
  };

  const handleHeaderBack = () => {
    if (applyResult !== null) {
      // After a successful apply, back leaves like Done (the result has been seen).
      leaveAfterApply(applyResult.applied);
    } else if (currentStep > 1) {
      setCurrentStep((s) => (s - 1) as 1 | 2 | 3);
    } else {
      onBack();
    }
  };

  // Android hardware back does what the header back does. The ref keeps one subscription.
  const headerBackRef = useRef(handleHeaderBack);
  headerBackRef.current = handleHeaderBack;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      headerBackRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const statusTextForRow = (row: BulkPreviewRowDto): { label: string; tone: 'ready' | 'danger' | 'muted' } => {
    switch (row.status) {
      case 'READY':
        return { label: t('pricingUpdate.bulk.statusReady'), tone: 'ready' };
      case 'UNCHANGED':
        return { label: t('pricingUpdate.bulk.statusUnchanged'), tone: 'muted' };
      case 'NO_BASIS':
        return { label: t('pricingUpdate.bulk.statusNoBasis'), tone: 'danger' };
      case 'SAME_DATE_EXISTS':
        return { label: t('pricingUpdate.bulk.statusSameDate'), tone: 'danger' };
      case 'SCHEDULED_CONFLICT':
        return {
          label: t('pricingUpdate.bulk.statusScheduled', { date: row.scheduledFrom ?? t('pricingUpdate.noValue') }),
          tone: 'danger',
        };
      case 'NOT_CHANGED_IN_MANUAL':
      default:
        return { label: t('pricingUpdate.bulk.statusManualUnchanged'), tone: 'muted' };
    }
  };

  const applyDisabled = !canBulk || items === null || !confirmedCheckbox || write.isPending;
  const dash = t('pricingUpdate.noValue');
  const activeCropLabel =
    filterCropId === ALL_FILTER
      ? t('pricingUpdate.bulk.allCrops')
      : cropOptions.find((c) => c.id === filterCropId)?.name ?? t('pricingUpdate.bulk.allCrops');
  const activeGradeLabel =
    filterGrade === ALL_FILTER
      ? t('pricingUpdate.bulk.allGrades')
      : t(`pricingCeiling.grade.${filterGrade}` as never);
  // HEAD: the apply error only; a preview error is drawn by AdminErrorState above the steps.
  const errorKey = write.error ? adminErrorKey(write.error) : null;
  const previewRowKeys = new Set(previewRows.map((r) => rowKey(r.cropId, r.grade)));
  // Errors the server did not tie to a row on screen: listed under the step's buttons.
  const unplacedErrors = Object.entries(rowErrorMap).filter(([k]) => !previewRowKeys.has(k));
  const isRefetching = preview.isFetching && preview.data !== undefined;

  /** At most one muted line under a row: its apply error, else its first preview warning. */
  const rowNoteFor = (row: BulkPreviewRowDto): string | null => {
    const err = rowErrorMap[rowKey(row.cropId, row.grade)];
    if (err) return err;
    const retail = row.warnings.retailAbove[0];
    if (retail) return t('pricingUpdate.bulk.warnRetailAbove', { price: retail.price });
    if (row.warnings.listingsAbove > 0) {
      return t('pricingUpdate.bulk.warnListingsAbove', { count: row.warnings.listingsAbove });
    }
    if (row.warnings.customerPriceFollows) return t('pricingUpdate.bulk.warnCustomerFollows');
    return null;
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
        {/* 3-Step Wizard Stepper (non-tappable) */}
        <View style={styles.stepperContainer}>
          <View style={styles.stepperRow}>
            {[
              { step: 1 as const, label: t('pricingUpdate.bulk.stepEdit') },
              { step: 2 as const, label: t('pricingUpdate.bulk.stepReview') },
              { step: 3 as const, label: t('pricingUpdate.bulk.stepConfirm') },
            ].map((s, idx) => {
              const active = currentStep >= s.step;
              return (
                <React.Fragment key={s.step}>
                  {idx > 0 ? <View style={[styles.stepConnector, currentStep > s.step - 1 && styles.stepConnectorActive]} /> : null}
                  <View style={styles.stepItem}>
                    <View style={[styles.stepCircle, active ? styles.stepCircleActive : styles.stepCircleInactive]}>
                      <Text style={[styles.stepCircleText, !active && styles.stepCircleTextInactive]}>{s.step}</Text>
                    </View>
                    <Text style={[styles.stepLabel, currentStep === s.step && styles.stepLabelActive]}>
                      {s.label}
                    </Text>
                  </View>
                </React.Fragment>
              );
            })}
          </View>
        </View>

        {!canView ? <AdminEmptyState title={t('pricingCeiling.notAvailable.title')} /> : null}
        {/* Loading and error show on every step, as in HEAD (the preview is the table's data). */}
        {canView && preview.isLoading && !preview.data ? <AdminLoadingState /> : null}
        {canView && preview.error ? <AdminErrorState error={preview.error} onRetry={() => void preview.refetch()} /> : null}

        {canView && currentStep === 1 ? (
          <View>
            <View style={styles.filterCard}>
              {/* Category Chips from /catalog/categories in sortOrder */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.categoryChipsScroll}
                contentContainerStyle={styles.categoryChipsRow}
              >
                <TouchableOpacity
                  style={[styles.categoryChip, filterCategoryId === ALL_FILTER && styles.categoryChipActive]}
                  onPress={() => {
                    setFilterCategoryId(ALL_FILTER);
                    setFilterCropId(ALL_FILTER);
                  }}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.categoryChip.ALL"
                >
                  <Text style={[styles.categoryChipText, filterCategoryId === ALL_FILTER && styles.categoryChipTextActive]}>
                    {t('pricingUpdate.bulk.allCategories')}
                  </Text>
                </TouchableOpacity>
                {categoryChoices.map((cat) => {
                  const chosen = filterCategoryId === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.categoryChip, chosen && styles.categoryChipActive]}
                      onPress={() => {
                        setFilterCategoryId(cat.id);
                        setFilterCropId(ALL_FILTER);
                      }}
                      activeOpacity={0.7}
                      testID={`pricingUpdate.bulk.categoryChip.${cat.id}`}
                    >
                      <Text style={[styles.categoryChipText, chosen && styles.categoryChipTextActive]}>{cat.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Crop & Grade Dropdowns */}
              <View style={styles.rowGap}>
                <TouchableOpacity
                  style={[styles.dropdownBox, styles.dropdownCell]}
                  onPress={() => setDropdownKind('crop')}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.cropFilter"
                >
                  <Text style={styles.dropdownBoxText} numberOfLines={1}>
                    {activeCropLabel}
                  </Text>
                  <ChevronDownIcon />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dropdownBox, styles.dropdownCell]}
                  onPress={() => setDropdownKind('grade')}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.gradeBox"
                >
                  <Text style={styles.dropdownBoxText} numberOfLines={1}>
                    {activeGradeLabel}
                  </Text>
                  <ChevronDownIcon />
                </TouchableOpacity>
              </View>

              {/* Effective date (the percent box, -/+ and preset chips were removed, owner 12/11) */}
              <View style={styles.dateControlsRow}>
                <View style={styles.flexOne}>
                  <Text style={styles.miniLabel}>{t('pricingUpdate.bulk.effectiveDateLabel')}</Text>
                  <TouchableOpacity style={styles.datePickerWrap} onPress={() => setCalendarOpen(true)} activeOpacity={0.7}>
                    <Text style={styles.datePickerText}>{effectiveFrom}</Text>
                    <CalendarIcon />
                  </TouchableOpacity>
                </View>
              </View>

              {overrideCount > 0 ? (
                <TouchableOpacity
                  style={styles.resetCustomBtn}
                  onPress={() => {
                    setApplyResult(null);
                    setOverridesMap({});
                    // The boxes are cleared, so rows ticked by their price are unticked too.
                    setSelectedKeys((prev) => {
                      const next: Record<string, boolean> = {};
                      for (const [key, on] of Object.entries(prev)) {
                        if (handTickedRef.current.has(key)) next[key] = on;
                      }
                      return next;
                    });
                  }}
                  activeOpacity={0.7}
                  testID="pricingUpdate.bulk.resetCustom"
                >
                  <Text style={styles.resetCustomText}>
                    {t('pricingUpdate.bulk.resetCustom', { count: overrideCount })}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {/* Optional Note */}
              <TextInput
                style={styles.noteInput}
                value={note}
                onChangeText={setNote}
                placeholder={t('pricingUpdate.bulk.notePlaceholder')}
                placeholderTextColor={adminColors.placeholder}
                maxLength={NOTE_MAX_LENGTH}
                testID="pricingUpdate.bulk.noteInput"
              />
            </View>

            {/* Preview Table (kept mounted across refetches so TextInput focus/value survive) */}
            {preview.data && previewRows.length === 0 ? (
              <AdminEmptyState title={t('pricingUpdate.bulk.empty')} />
            ) : null}

            {preview.data && previewRows.length > 0 ? (
              <View style={styles.tableCard}>
                <View style={styles.tableHeaderRow}>
                  <TouchableOpacity
                    style={styles.cropCheckCell}
                    onPress={toggleAllReady}
                    activeOpacity={0.7}
                    testID="pricingUpdate.bulk.selectAll"
                  >
                    <View style={[styles.checkbox, allReadySelected && styles.checkboxActive]}>
                      {allReadySelected ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                    </View>
                    <Text style={styles.tableColHeader}>{t('pricingUpdate.bulk.colCropGrade')}</Text>
                    {/* The table stays while the preview refetches (typing keeps focus); this shows it is updating. */}
                    {isRefetching ? (
                      <ActivityIndicator size="small" color={adminColors.brand} testID="pricingUpdate.bulk.refetching" />
                    ) : null}
                  </TouchableOpacity>
                  <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colCurrent')}</Text>
                  <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colProposed')}</Text>
                  <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colChange')}</Text>
                </View>

                {previewRows.map((row) => {
                  const k = rowKey(row.cropId, row.grade);
                  const selectable = row.status === 'READY';
                  const checked = selectable && Boolean(selectedKeys[k]);
                  const hasOverride = Object.prototype.hasOwnProperty.call(overridesMap, k);
                  const overrideVal = overridesMap[k] ?? '';
                  const inputValue = hasOverride ? overrideVal : (row.proposedCeiling ?? '');
                  const isCustom = (hasOverride && overrideVal.trim() !== '') || row.source === 'MANUAL';
                  const st = statusTextForRow(row);
                  const mutedRow = !selectable && !(hasOverride && overrideVal.trim() !== '');
                  const note = rowNoteFor(row);
                  const noteIsError = rowErrorMap[k] !== undefined;
                  // A cleared box stays empty (no override is sent) and hints the server's price.
                  const serverPrice = row.proposedCeiling ?? row.currentCeiling;
                  const cleared = hasOverride && overrideVal.trim() === '';
                  const placeholder =
                    cleared && serverPrice !== null ? serverPrice : t('pricingUpdate.bulk.pricePlaceholder');

                  let changeCell: React.ReactNode;
                  if (isCustom) {
                    changeCell = <Text style={styles.colPrice}>{t('pricingUpdate.bulk.customLabel')}</Text>;
                  } else if (row.status === 'READY') {
                    changeCell = <Text style={styles.colPrice}>{formatChangeHundredths(row.changeHundredths)}</Text>;
                  } else if (
                    row.status === 'NO_BASIS' ||
                    (row.status === 'NOT_CHANGED_IN_MANUAL' && row.currentCeiling === null)
                  ) {
                    // HEAD's "Missing" pill for a crop+grade with no ceiling yet.
                    changeCell = (
                      <View style={styles.missingPill}>
                        <Text style={styles.missingPillText}>{t('pricingUpdate.bulk.statusMissing')}</Text>
                      </View>
                    );
                  } else if (row.status === 'NOT_CHANGED_IN_MANUAL') {
                    // No typed price for this row yet: nothing proposed.
                    changeCell = <Text style={styles.colPrice}>{dash}</Text>;
                  } else {
                    changeCell = (
                      <View style={st.tone === 'danger' ? styles.missingPill : styles.mutedPill}>
                        <Text style={st.tone === 'danger' ? styles.missingPillText : styles.mutedPillText}>{st.label}</Text>
                      </View>
                    );
                  }

                  return (
                    <View key={k} style={note !== null ? styles.tableRowGroup : undefined}>
                      <View
                        style={[styles.tableRow, note !== null && styles.tableRowInGroup, mutedRow && styles.tableRowMuted]}
                      >
                        <TouchableOpacity
                          style={styles.cropCheckCell}
                          disabled={!selectable}
                          onPress={() => toggleRow(row)}
                          activeOpacity={0.7}
                          testID={`pricingUpdate.bulk.row.${row.cropId}.${row.grade}`}
                        >
                          <View
                            style={[
                              styles.checkbox,
                              !selectable && styles.checkboxDisabled,
                              checked && styles.checkboxActive,
                            ]}
                          >
                            {checked ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                          </View>
                          <View style={styles.cropTextCol}>
                            <Text style={styles.cropName} numberOfLines={2}>
                              {row.cropName}
                            </Text>
                            <Text style={styles.gradeText}>{t(`pricingCeiling.grade.${row.grade}` as never)}</Text>
                          </View>
                        </TouchableOpacity>

                        <Text style={styles.colPrice}>{formatPrice(row.currentCeiling) ?? dash}</Text>

                        <View style={[styles.colPrice, styles.colPriceCenter]}>
                          <TextInput
                            style={[styles.proposedInput, isCustom && styles.proposedInputCustom]}
                            value={inputValue}
                            onChangeText={(val) => {
                              setApplyResult(null);
                              setOverridesMap((prev) => ({ ...prev, [k]: val }));
                              autoTickFromPrice(row, val);
                              if (rowErrorMap[k] !== undefined) {
                                setRowErrorMap((prev) => {
                                  const next = { ...prev };
                                  delete next[k];
                                  return next;
                                });
                              }
                            }}
                            keyboardType="decimal-pad"
                            placeholder={placeholder}
                            placeholderTextColor={adminColors.muted}
                            testID={`pricingUpdate.bulk.rowInput.${row.cropId}.${row.grade}`}
                          />
                        </View>

                        <View style={[styles.colPrice, styles.colPriceCenter]}>{changeCell}</View>
                      </View>

                      {note !== null ? (
                        <Text
                          style={noteIsError ? styles.rowErrorLine : styles.warningLine}
                          testID={`pricingUpdate.bulk.rowNote.${row.cropId}.${row.grade}`}
                        >
                          {note}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}

            {hasMissingBasisRow ? (
              <Text style={[styles.noteText, styles.missingNoteSpaced]} testID="pricingUpdate.bulk.missingCeilingNote">
                {t('pricingUpdate.bulk.missingCeilingNote')}
              </Text>
            ) : null}

            {errorKey !== null ? <Text style={[styles.errorText, styles.missingNoteSpaced]}>{t(errorKey)}</Text> : null}
            {unplacedErrors.map(([ek, msg]) => (
              <Text key={ek} style={[styles.errorText, styles.missingNoteSpaced]}>
                {msg}
              </Text>
            ))}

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

        {canView && currentStep === 2 ? (
          <View>
            {/* Step 2: Review Table FIRST */}
            <View style={styles.tableCard}>
              <View style={styles.tableHeaderRow}>
                <Text style={[styles.tableColHeader, styles.reviewCropCol]}>{t('pricingUpdate.bulk.colCropGrade')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colCurrent')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colProposed')}</Text>
                <Text style={[styles.tableColHeader, styles.colPrice]}>{t('pricingUpdate.bulk.colStatus')}</Text>
              </View>

              {selectedRows.map((row) => {
                const ready = row.proposedCeiling !== null;
                return (
                  <View key={rowKey(row.cropId, row.grade)} style={styles.tableRow}>
                    <View style={styles.reviewCropCol}>
                      <Text style={styles.cropName} numberOfLines={2}>
                        {row.cropName}
                      </Text>
                      <Text style={styles.gradeText}>{t(`pricingCeiling.grade.${row.grade}` as never)}</Text>
                    </View>
                    <Text style={styles.colPrice}>{formatPrice(row.currentCeiling) ?? dash}</Text>
                    <Text style={[styles.colPrice, styles.colPriceBold]}>{formatPrice(row.proposedCeiling) ?? dash}</Text>
                    <View style={[styles.colPrice, styles.colPriceCenter]}>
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

            {/* Step 2: Review Summary Card SECOND */}
            <View style={styles.reviewSummaryCard}>
              <View style={styles.summaryHeader}>
                <Text style={styles.summaryTitle}>{t('pricingUpdate.bulk.reviewSummary')}</Text>
                <Text style={styles.summaryCount}>
                  {t('pricingUpdate.bulk.selectedCountLabel', { count: selectedRows.length })}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.totalRecords')}</Text>
                <Text style={styles.summaryValue}>{selectedRows.length}</Text>
              </View>
              {/* HEAD's Adjustment row. With no percent left every selected row carries its own typed
                  price, so "Custom per-row" is the true description (here and on step 3). */}
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.adjustment')}</Text>
                <Text style={styles.summaryValue}>{t('pricingUpdate.bulk.adjustmentCustom')}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.effectiveFrom')}</Text>
                <Text style={styles.summaryValue}>{effectiveFrom}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.colStatus')}</Text>
                <Text style={styles.summaryValue}>{t('pricingUpdate.bulk.warningTotals', warningTotals)}</Text>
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

        {canView && currentStep === 3 ? (
          <View>
            <View style={styles.detailsCardOrange}>
              <View style={styles.summaryHeader}>
                <Text style={styles.summaryTitle}>{t('pricingUpdate.bulk.finalConfirmation')}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.itemsToUpdate')}</Text>
                <Text style={styles.summaryValue}>{selectedRows.length}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.effectiveFrom')}</Text>
                <Text style={styles.summaryValue}>{effectiveFrom}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('pricingUpdate.bulk.adjustment')}</Text>
                <Text style={styles.summaryValue}>{t('pricingUpdate.bulk.adjustmentCustom')}</Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.checkboxRow}
              onPress={() => setConfirmedCheckbox((c) => !c)}
              activeOpacity={0.8}
              testID="pricingUpdate.bulk.confirmCheck"
            >
              <View style={[styles.checkbox, confirmedCheckbox && styles.checkboxActive]}>
                {confirmedCheckbox ? <Text style={styles.checkboxCheck}>✓</Text> : null}
              </View>
              <Text style={styles.checkboxLabel}>{t('pricingUpdate.bulk.confirmCheck')}</Text>
            </TouchableOpacity>

            <Text style={styles.noteText}>{t('pricingUpdate.bulk.effectiveNote', { date: effectiveFrom })}</Text>
            {!canBulk ? <Text style={styles.noteText}>{t('pricingUpdate.bulk.notPermitted')}</Text> : null}
            {errorKey !== null ? <Text style={styles.errorText}>{t(errorKey)}</Text> : null}
            {unplacedErrors.map(([ek, msg]) => (
              <Text key={ek} style={styles.errorText}>
                {msg}
              </Text>
            ))}

            {applyResult !== null && errorKey === null ? (
              <View>
                <Text style={styles.successText} testID="pricingUpdate.bulk.applied">
                  {t('pricingUpdate.bulk.applied', { count: applyResult.applied })}
                </Text>
                {applyResult.affectedRetailPrices && applyResult.affectedRetailPrices.length > 0 ? (
                  <View style={styles.affectedRetailCard}>
                    <Text style={styles.affectedRetailHeading}>
                      {t('pricingUpdate.bulk.affectedRetailHeading', {
                        count: applyResult.affectedRetailPrices.length,
                      })}
                    </Text>
                    {applyResult.affectedRetailPrices.map((rp) => (
                      <Text key={rp.id} style={styles.affectedRetailItem}>
                        {t('pricingUpdate.bulk.affectedRetailItem', {
                          crop: rp.cropName ?? rp.cropId,
                          grade: t(`pricingCeiling.grade.${rp.grade}` as never),
                          price: rp.price,
                        })}
                      </Text>
                    ))}
                  </View>
                ) : null}
                <View style={styles.doneBtnWrap}>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => leaveAfterApply(applyResult.applied)}
                    activeOpacity={0.8}
                    testID="pricingUpdate.bulk.done"
                  >
                    <Text style={styles.primaryBtnText}>{t('pricingUpdate.bulk.done')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.btnRowSpaced}>
                <TouchableOpacity style={styles.secondaryBtn} onPress={() => setCurrentStep(2)} activeOpacity={0.8}>
                  <Text style={styles.secondaryBtnText}>{t('pricingUpdate.back')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, applyDisabled && styles.primaryBtnDisabled]}
                  disabled={applyDisabled}
                  onPress={() => setConfirmDialogOpen(true)}
                  activeOpacity={0.8}
                  testID="pricingUpdate.bulk.apply"
                >
                  {write.isPending ? <ActivityIndicator color={adminColors.onBrand} style={styles.spinnerRight} /> : null}
                  <Text style={styles.primaryBtnText}>
                    {write.isPending ? t('pricingUpdate.bulk.applying') : t('pricingUpdate.bulk.apply')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* Crop & Grade Dropdown Modals (sellable grades only, never REJECT) */}
      <Modal visible={dropdownKind !== null} transparent animationType="fade" onRequestClose={() => setDropdownKind(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setDropdownKind(null)}>
          <View style={styles.modalCard}>
            <ScrollView>
              {dropdownKind === 'crop' ? (
                <>
                  <TouchableOpacity
                    style={[styles.modalOption, filterCropId === ALL_FILTER && styles.modalOptionActive]}
                    onPress={() => {
                      setFilterCropId(ALL_FILTER);
                      setDropdownKind(null);
                    }}
                  >
                    <Text style={[styles.modalOptionText, filterCropId === ALL_FILTER && styles.modalOptionTextActive]}>
                      {t('pricingUpdate.bulk.allCrops')}
                    </Text>
                  </TouchableOpacity>
                  {cropOptions.map((c) => {
                    const active = filterCropId === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.modalOption, active && styles.modalOptionActive]}
                        onPress={() => {
                          setFilterCropId(c.id);
                          setDropdownKind(null);
                        }}
                        testID={`pricingUpdate.bulk.cropOption.${c.id}`}
                      >
                        <Text style={[styles.modalOptionText, active && styles.modalOptionTextActive]}>{c.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </>
              ) : null}
              {dropdownKind === 'grade'
                ? ([ALL_FILTER, ...SELLABLE_PRICING_GRADES] as const).map((g) => {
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
                          {g === ALL_FILTER
                            ? t('pricingUpdate.bulk.allGrades')
                            : t(`pricingCeiling.grade.${g}` as never)}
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

      <AdminConfirmDialog
        visible={confirmDialogOpen}
        title={t('pricingUpdate.bulk.confirmDialogTitle', { count: selectedRows.length, date: effectiveFrom })}
        message={t('pricingUpdate.bulk.confirmDialogBody', { date: effectiveFrom })}
        confirmLabel={t('pricingUpdate.bulk.confirmDialogConfirm')}
        cancelLabel={t('pricingUpdate.bulk.confirmDialogCancel')}
        onConfirm={() => void handleConfirmApply()}
        onCancel={() => setConfirmDialogOpen(false)}
      />
    </SafeAreaView>
  );
}
