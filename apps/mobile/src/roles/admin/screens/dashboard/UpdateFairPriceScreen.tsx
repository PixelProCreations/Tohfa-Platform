/**
 * Screen 40 — Set Fair Price Ceilings (origin/Superadmin-main design), wired
 * live to GET /fair-prices (current ceilings) and POST /fair-prices/bulk (write).
 *
 * One crop at a time, every grade at once (owner 2026-12-11: refilling the form
 * once per grade was "the worst user experience"). The crop, effective date,
 * frequency and reason are chosen once; each grade the crop sells (crop master
 * supportedGrades, never REJECT) gets a row with its current ceiling and a price
 * box. Only the grades with a typed price are sent.
 *
 * Why the bulk apply and not N calls to POST /fair-prices: the bulk apply is one
 * transaction (BR-281 rule 4), so either every typed grade of the crop is saved
 * or none is, and a refused grade comes back keyed to its own row (BR-281j).
 * Looping the single endpoint could leave Grade 1 saved and Grade 2 refused.
 * No basisFairPriceId is sent, so there is no stale-basis check, exactly as the
 * single POST /fair-prices this form used before.
 *
 * BR-08: only pricing.fair_price.set (and the bulk apply's
 * pricing.fair_price.bulk_update, the same Super Admin grant) may save; Save
 * stays disabled without them, without a valid positive amount, or while
 * pending. Money stays in integer paise (parseRupeesToPaise / formatPaise).
 *
 * BR-09: each grade given a new ceiling also needs its retail price (owner
 * 2026-12-11: retail is mandatory), and it must not exceed that grade's new
 * ceiling. An admin without pricing.retail_price.set has no retail column and
 * still saves ceilings only. Retail prices go to POST /retail-prices after the
 * ceilings are stored, as before (a separate endpoint, so a retail failure
 * leaves the stored ceilings in place and is shown on its row for a retry; until
 * then the customer pays the ceiling, BR-283).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { tokens } from '@tohfa/design-tokens';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { toPaise, type Money } from '@tohfa/shared-types';
import { ApiError } from '../../../../shell/api/client';
import { adminErrorKey } from '../../api/errors';
import {
  FAIR_PRICE_FREQUENCIES,
  SELLABLE_PRICING_GRADES,
  type BulkFairPriceResult,
  type CreateRetailPriceBody,
  type FairPriceCreateBody,
  type FairPriceFrequency,
  type PricingGrade,
  type SellablePricingGrade,
} from '../../api/pricing';
import { useBulkFairPriceUpdate, useCreateRetailPrice, useFairPriceList, useRetailPriceList } from '../../api/pricingHooks';
import { buildFairPriceBody, buildRetailPriceBody, formatPrice, toPricingMoney, todayInIndia } from '../../api/pricingMappers';
import { useCatalogCategories, useCropMasterList } from '../../api/produceHooks';
import { offeredCategories } from '../produce/cropFormLogic';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { t, type TranslationKey } from '../../i18n';
import { parseRupeesToPaise } from '../../money/paise';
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
  /** The crop to open with. When omitted, the Super Admin picks a crop. */
  selection?: FairPriceSelection | undefined;
  /**
   * Fires when the admin taps Done after a save the server stored (a real 200).
   * The screen no longer leaves on its own, so the saved result stays visible.
   */
  onSaved?: (() => void) | undefined;
}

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

const ALL_CATEGORIES = 'ALL';

function toSellableGrades(raw: readonly string[] | null | undefined): readonly SellablePricingGrade[] {
  if (!Array.isArray(raw) || raw.length === 0) return SELLABLE_PRICING_GRADES;
  const filtered = raw.filter((g): g is SellablePricingGrade =>
    (SELLABLE_PRICING_GRADES as readonly string[]).includes(g),
  );
  return filtered.length > 0 ? filtered : SELLABLE_PRICING_GRADES;
}

function isSellableGrade(g: string): g is SellablePricingGrade {
  return (SELLABLE_PRICING_GRADES as readonly string[]).includes(g);
}

type GradeText = Partial<Record<SellablePricingGrade, string>>;

/** A message for one grade's row, as an i18n key (never the server's English text). */
interface RowNote {
  key: TranslationKey;
  params?: Record<string, string | number>;
}

/**
 * Null when the refusal is about the whole form rather than the grade (a past
 * effective date is refused on every row): the form-level error line says it.
 */
function rowNoteFor(reason: unknown, field: unknown, scheduledFrom: unknown): RowNote | null {
  if (reason === 'SAME_DATE_EXISTS') return { key: 'pricingUpdate.bulk.statusSameDate' };
  if (reason === 'SCHEDULED_CONFLICT' && typeof scheduledFrom === 'string') {
    return { key: 'pricingUpdate.bulk.statusScheduled', params: { date: scheduledFrom } };
  }
  if (field === 'effectiveFrom') return null;
  if (field === 'ceilingPrice') return { key: 'pricingUpdate.fair.rowPriceInvalid' };
  return { key: 'pricingUpdate.fair.rowNotSaved' };
}

/**
 * The refused grades of a failed bulk apply (BR-281j): the server reports every
 * bad row by its index in `meta.errors` and in the `errors` map
 * (`body.items.<i>.<field>`); the index maps back to the grade that was sent.
 */
export function rowErrorsFromBulkFailure(
  err: unknown,
  sent: readonly FairPriceCreateBody[],
): Partial<Record<SellablePricingGrade, RowNote>> {
  if (!(err instanceof ApiError)) return {};
  const out: Partial<Record<SellablePricingGrade, RowNote>> = {};
  const gradeAt = (index: number): SellablePricingGrade | null => {
    const g = sent[index]?.grade;
    return g !== undefined && isSellableGrade(g) ? g : null;
  };
  const metaErrors = err.problem.meta?.['errors'];
  if (Array.isArray(metaErrors)) {
    for (const entry of metaErrors) {
      if (entry === null || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const grade = typeof e['index'] === 'number' ? gradeAt(e['index']) : null;
      if (grade === null || out[grade] !== undefined) continue;
      const note = rowNoteFor(e['reason'], e['field'], e['scheduledFrom']);
      if (note !== null) out[grade] = note;
    }
  }
  for (const key of Object.keys(err.problem.errors ?? {})) {
    const m = /^body\.items\.(\d+)\.(\w+)/.exec(key);
    if (m === null) continue;
    const grade = gradeAt(Number(m[1]));
    if (grade === null || out[grade] !== undefined) continue;
    const note = rowNoteFor(undefined, m[2], undefined);
    if (note !== null) out[grade] = note;
  }
  return out;
}

export function UpdateFairPriceScreen({ onBack, can, warehouseId, selection, onSaved }: UpdateFairPriceScreenProps) {
  const canView = can !== undefined && can('pricing.fair_price.view');
  // The bulk apply checks pricing.fair_price.bulk_update; docs/rbac.json grants it
  // exactly where it grants pricing.fair_price.set (Super Admin only).
  const canSet = can !== undefined && can('pricing.fair_price.set') && can('pricing.fair_price.bulk_update');
  const canViewRetail = can !== undefined && can('pricing.retail_price.view');
  const canSetRetail = can !== undefined && can('pricing.retail_price.set');
  const canManageCrops = can !== undefined && can('admin.crop_taxonomy.manage');
  const categoriesQuery = useCatalogCategories({ enabled: canView || canManageCrops });
  const cropMaster = useCropMasterList({ enabled: canManageCrops });
  const write = useBulkFairPriceUpdate({ enabled: canSet });
  const retailWrite = useCreateRetailPrice({ enabled: canSetRetail });

  const [pickedCropId, setPickedCropId] = useState<string>(selection?.cropId ?? '');
  const [pickedCropName, setPickedCropName] = useState<string | null>(selection?.cropName ?? null);
  /** Typed ceiling per grade, as typed ("48", "48.50"). Blank = not sent. */
  const [prices, setPrices] = useState<GradeText>({});
  const [retailInputs, setRetailInputs] = useState<GradeText>({});
  const [frequency, setFrequency] = useState<FairPriceFrequency>(selection?.frequency ?? 'WEEKLY');
  const [frequencyDirty, setFrequencyDirty] = useState<boolean>(false);
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => todayInIndia());
  const [notes, setNotes] = useState<string>('');

  /** The ceilings this form stored for the chosen crop, per grade. */
  const [savedCeilings, setSavedCeilings] = useState<Partial<Record<SellablePricingGrade, Money>>>({});
  const [applyResult, setApplyResult] = useState<BulkFairPriceResult | null>(null);
  const [retailSavedCount, setRetailSavedCount] = useState<number>(0);
  const [rowErrors, setRowErrors] = useState<Partial<Record<SellablePricingGrade, RowNote>>>({});
  const [retailInFlight, setRetailInFlight] = useState<SellablePricingGrade | null>(null);
  /** Every typed ceiling and retail price of the last Save was stored. */
  const [finished, setFinished] = useState(false);
  const inFlightRef = useRef(false);

  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [cropCategoryFilter, setCropCategoryFilter] = useState<string>(ALL_CATEGORIES);
  const [calendarVisible, setCalendarVisible] = useState(false);

  const activeCropId = pickedCropId;
  // One read for the whole crop: every grade's ceiling in force today.
  const list = useFairPriceList(
    warehouseId,
    activeCropId !== '' ? { cropId: activeCropId } : {},
    { enabled: canView && activeCropId !== '' },
  );
  const retailList = useRetailPriceList(
    warehouseId,
    activeCropId !== '' ? { cropId: activeCropId } : {},
    { enabled: canViewRetail && canSetRetail && activeCropId !== '' },
  );

  const categoryChoices = useMemo(
    () => offeredCategories(categoriesQuery.data?.items),
    [categoriesQuery.data?.items],
  );
  const categoryNameById = useMemo(
    () => new Map(categoryChoices.map((c) => [c.id, c.name])),
    [categoryChoices],
  );

  const cropOptions = useMemo(() => {
    const seen = new Map<
      string,
      {
        cropId: string;
        cropName: string;
        categoryId: string | null;
        categoryName: string | null;
        supportedGrades: readonly SellablePricingGrade[];
      }
    >();
    if (selection?.cropId) {
      seen.set(selection.cropId, {
        cropId: selection.cropId,
        cropName: selection.cropName ?? t('pricingUpdate.noValue'),
        categoryId: null,
        categoryName: null,
        supportedGrades: SELLABLE_PRICING_GRADES,
      });
    }
    for (const crop of cropMaster.data?.items ?? []) {
      if (!crop.isActive) continue;
      seen.set(crop.id, {
        cropId: crop.id,
        cropName: crop.name,
        categoryId: crop.categoryId,
        categoryName: categoryNameById.get(crop.categoryId) ?? null,
        supportedGrades: toSellableGrades(crop.supportedGrades),
      });
    }
    return Array.from(seen.values()).sort((a, b) => a.cropName.localeCompare(b.cropName));
  }, [cropMaster.data?.items, selection, categoryNameById]);

  const filteredCropOptions = useMemo(
    () =>
      cropCategoryFilter === ALL_CATEGORIES
        ? cropOptions
        : cropOptions.filter((c) => c.categoryId === cropCategoryFilter),
    [cropOptions, cropCategoryFilter],
  );

  const selectedCropOption = useMemo(
    () => cropOptions.find((c) => c.cropId === activeCropId) ?? null,
    [cropOptions, activeCropId],
  );
  const gradeRows: readonly SellablePricingGrade[] =
    activeCropId === '' ? [] : (selectedCropOption?.supportedGrades ?? SELLABLE_PRICING_GRADES);
  const activeCropName = pickedCropName ?? selectedCropOption?.cropName ?? null;

  const currentByGrade = useMemo(() => {
    const out = new Map<string, Money | null>();
    for (const r of list.items) {
      if (r.cropId === activeCropId && !out.has(r.grade)) out.set(r.grade, r.ceilingPrice);
    }
    return out;
  }, [list.items, activeCropId]);
  const retailByGrade = useMemo(() => {
    const out = new Map<string, Money | null>();
    for (const r of retailList.items) {
      if (r.cropId === activeCropId && !out.has(r.grade)) out.set(r.grade, r.retailPrice);
    }
    return out;
  }, [retailList.items, activeCropId]);
  const listFrequency = list.items.find((r) => r.cropId === activeCropId && r.frequency !== null)?.frequency ?? null;

  // The crop's stored review frequency is the starting choice until the admin picks one.
  useEffect(() => {
    if (frequencyDirty || listFrequency === null) return;
    setFrequency(listFrequency);
  }, [frequencyDirty, listFrequency]);

  const currentCeilingFor = (g: SellablePricingGrade): Money | null => {
    const fromList = currentByGrade.get(g);
    if (fromList != null) return fromList;
    return selection?.cropId === activeCropId && selection.grade === g ? selection.ceilingPrice : null;
  };

  const clearRowError = (g: SellablePricingGrade) => {
    if (rowErrors[g] === undefined) return;
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[g];
      return next;
    });
  };

  const resetForCrop = () => {
    setPrices({});
    setRetailInputs({});
    setSavedCeilings({});
    setApplyResult(null);
    setRetailSavedCount(0);
    setRowErrors({});
    setFinished(false);
    setFrequencyDirty(false);
    // A refusal for the previous crop must not show under the next one.
    if (write.error != null) write.reset();
    if (retailWrite.error != null) retailWrite.finish();
  };

  const selectCrop = (crop: (typeof cropOptions)[number]) => {
    if (crop.cropId !== activeCropId) resetForCrop();
    setPickedCropId(crop.cropId);
    setPickedCropName(crop.cropName);
    setCropModalVisible(false);
  };

  const startAnotherCrop = () => {
    resetForCrop();
    setPickedCropId('');
    setPickedCropName(null);
    setNotes('');
    setCropModalVisible(true);
  };

  /** Each grade's typed values, checked the way the server will check them. */
  const rows = gradeRows.map((g) => {
    const raw = prices[g] ?? '';
    const typed = raw.trim() !== '';
    const paise = typed ? parseRupeesToPaise(raw) : null;
    const priceInvalid = typed && (paise === null || paise <= 0);
    const item =
      typed && !priceInvalid
        ? buildFairPriceBody({ cropId: activeCropId, grade: g, ceilingInput: raw, effectiveFrom, frequency })
        : null;

    const retailRaw = retailInputs[g] ?? '';
    const retailTyped = canSetRetail && retailRaw.trim() !== '';
    const retailPaise = retailTyped ? parseRupeesToPaise(retailRaw) : null;
    const retailInvalid = retailTyped && (retailPaise === null || retailPaise <= 0);
    // BR-09: the ceiling the retail price must stay under is this grade's new one:
    // typed now, or stored by this form a moment ago (a retail retry).
    const saved = savedCeilings[g];
    const ceilingPaise = item !== null ? paise : saved !== undefined ? toPaise(saved) : null;
    const retailNeedsCeiling = retailTyped && !retailInvalid && ceilingPaise === null;
    const retailAboveCeiling =
      retailTyped && !retailInvalid && ceilingPaise !== null && retailPaise !== null && retailPaise > ceilingPaise;
    const retailBody =
      retailTyped && !retailInvalid && !retailNeedsCeiling && !retailAboveCeiling
        ? buildRetailPriceBody({ cropId: activeCropId, grade: g, priceInput: retailRaw, effectiveFrom })
        : null;
    // Owner 2026-12-11: a grade given a new ceiling must also be given its retail
    // price. Only for an admin who can set retail prices: without
    // pricing.retail_price.set there is no retail column, and blocking them would
    // stop them saving ceilings at all. Keyed to the ceiling typed now, so a retry
    // after a failed retail save (ceiling already stored and cleared) is not blocked.
    const retailMissing = canSetRetail && typed && !retailTyped;
    const retailErrorKey: TranslationKey | null = retailInvalid
      ? 'pricingUpdate.fair.retailInvalid'
      : retailAboveCeiling
        ? 'pricingUpdate.fair.retailAboveCeiling'
        : retailNeedsCeiling
          ? 'pricingUpdate.fair.retailNeedsCeiling'
          : retailMissing
            ? 'pricingUpdate.fair.retailRequired'
            : null;
    return { grade: g, raw, retailRaw, priceInvalid, item, retailBody, retailErrorKey };
  });

  const items: FairPriceCreateBody[] = rows.flatMap((r) => (r.item === null ? [] : [{ ...r.item, source: 'MANUAL' as const }]));
  const retailQueue: CreateRetailPriceBody[] = rows.flatMap((r) => (r.retailBody === null ? [] : [r.retailBody]));
  const anyInvalid = rows.some((r) => r.priceInvalid || r.retailErrorKey !== null);

  const isSaving = write.isPending || retailWrite.isPending;
  const saveDisabled =
    !canSet || activeCropId === '' || anyInvalid || (items.length === 0 && retailQueue.length === 0) || isSaving;

  // A retail write that failed is shown on the row it belongs to.
  const retailFailedGrade = retailWrite.error != null ? retailInFlight : null;
  const hasRowErrors = Object.keys(rowErrors).length > 0;
  const generalError = write.error != null && !hasRowErrors ? write.error : retailFailedGrade === null ? retailWrite.error : null;
  const errorKey = generalError === undefined || generalError === null ? null : adminErrorKey(generalError);

  const runRetail = (queue: readonly CreateRetailPriceBody[], index: number) => {
    const body = queue[index];
    if (body === undefined) {
      setRetailInFlight(null);
      setFinished(true);
      return;
    }
    const grade = body.grade;
    if (isSellableGrade(grade)) setRetailInFlight(grade);
    retailWrite.run(body, () => {
      retailWrite.finish();
      setRetailInputs((prev) => ({ ...prev, [grade]: '' }));
      setRetailSavedCount((c) => c + 1);
      runRetail(queue, index + 1);
    });
  };

  const handleSave = async () => {
    if (saveDisabled || inFlightRef.current) return;
    inFlightRef.current = true;
    setFinished(false);
    setRowErrors({});
    setApplyResult(null);
    setRetailSavedCount(0);
    const sent = items;
    const queue = retailQueue;
    try {
      if (sent.length > 0) {
        const trimmedNote = notes.trim();
        let result: BulkFairPriceResult;
        try {
          result = await write.mutateAsync({
            mode: 'MANUAL',
            ...(trimmedNote !== '' ? { note: trimmedNote } : {}),
            items: sent,
          });
        } catch (err) {
          // All or nothing: no grade was stored. Keep every typed price and mark the refused rows.
          setRowErrors(rowErrorsFromBulkFailure(err, sent));
          return;
        }
        write.finish();
        setApplyResult(result);
        setSavedCeilings((prev) => {
          const next = { ...prev };
          for (const stored of result.items) {
            const money = toPricingMoney(stored.ceilingPrice);
            if (stored.cropId === activeCropId && isSellableGrade(stored.grade) && money !== null) {
              next[stored.grade] = money;
            }
          }
          return next;
        });
        setPrices((prev) => {
          const next = { ...prev };
          for (const s of sent) if (isSellableGrade(s.grade)) next[s.grade] = '';
          return next;
        });
      }
      runRetail(queue, 0);
    } finally {
      inFlightRef.current = false;
    }
  };

  const dash = t('pricingUpdate.noValue');
  const affectedRetail = applyResult?.affectedRetailPrices ?? [];
  const appliedCount = applyResult?.applied ?? 0;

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
                {selectedCropOption?.categoryName ? (
                  <Text style={styles.cropSubtitle}>{selectedCropOption.categoryName}</Text>
                ) : null}
              </View>
            </View>
            <ChevronDownIcon size={20} color={adminColors.muted} />
          </TouchableOpacity>

          {/* Main Form Card */}
          <View style={styles.formCard}>
            {/* Every grade of the crop: current ceiling and the new price */}
            {gradeRows.length > 0 ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {t('pricingUpdate.fair.amountLabel')} <Text style={styles.requiredStar}>*</Text>
                </Text>
                <Text style={styles.hintText}>{t('pricingUpdate.fair.gradesHint')}</Text>
                <View style={styles.gradeHeaderRow}>
                  <Text style={[styles.gradeColHeader, styles.gradeColName]}>{t('pricingUpdate.fair.gradeLabel')}</Text>
                  <Text style={[styles.gradeColHeader, styles.gradeColCell]}>{t('pricingUpdate.bulk.colCurrent')}</Text>
                  <Text style={[styles.gradeColHeader, styles.gradeColCell]}>{t('pricingUpdate.fair.colNew')}</Text>
                  {canSetRetail ? (
                    <Text style={[styles.gradeColHeader, styles.gradeColCell]}>
                      {t('pricingUpdate.fair.colRetail')} <Text style={styles.requiredStar}>*</Text>
                    </Text>
                  ) : null}
                </View>
                {rows.map((row) => {
                  const g = row.grade;
                  const current = currentCeilingFor(g);
                  const savedMoney = savedCeilings[g];
                  const rowError = row.priceInvalid ? { key: 'pricingUpdate.fair.rowPriceInvalid' as TranslationKey } : rowErrors[g];
                  const retailNow = retailByGrade.get(g) ?? null;
                  const retailError =
                    row.retailErrorKey !== null
                      ? t(row.retailErrorKey)
                      : retailFailedGrade === g && retailWrite.error != null
                        ? t(adminErrorKey(retailWrite.error))
                        : null;
                  return (
                    <View key={g} style={styles.gradeRowGroup} testID={`pricingUpdate.fair.gradeRow.${g}`}>
                      <View style={styles.gradeRow}>
                        <Text style={[styles.gradeName, styles.gradeColName]}>{t(`pricingCeiling.grade.${g}` as never)}</Text>
                        <Text style={[styles.gradeCurrent, styles.gradeColCell]} testID={`pricingUpdate.fair.gradeCurrent.${g}`}>
                          {formatPrice(current) ?? dash}
                        </Text>
                        <View style={[styles.gradeColCell, styles.gradeCellCenter]}>
                          <TextInput
                            style={styles.priceBox}
                            value={row.raw}
                            onChangeText={(txt) => {
                              setPrices((prev) => ({ ...prev, [g]: txt }));
                              clearRowError(g);
                              setFinished(false);
                            }}
                            keyboardType="decimal-pad"
                            placeholder={t('pricingUpdate.bulk.pricePlaceholder')}
                            placeholderTextColor={adminColors.muted}
                            accessibilityLabel={`${t(`pricingCeiling.grade.${g}` as never)} ${t('pricingUpdate.fair.colNew')}`}
                            testID={`pricingUpdate.fair.amountInput.${g}`}
                          />
                        </View>
                        {canSetRetail ? (
                          <View style={[styles.gradeColCell, styles.gradeCellCenter]}>
                            <TextInput
                              style={styles.priceBox}
                              value={row.retailRaw}
                              onChangeText={(txt) => {
                                setRetailInputs((prev) => ({ ...prev, [g]: txt }));
                                setFinished(false);
                              }}
                              keyboardType="decimal-pad"
                              placeholder={t('pricingUpdate.bulk.pricePlaceholder')}
                              placeholderTextColor={adminColors.muted}
                              accessibilityLabel={`${t(`pricingCeiling.grade.${g}` as never)} ${t('pricingUpdate.fair.colRetail')}`}
                              testID={`pricingUpdate.fair.retailAmountInput.${g}`}
                            />
                          </View>
                        ) : null}
                      </View>
                      {rowError !== undefined ? (
                        <Text style={styles.rowErrorLine} testID={`pricingUpdate.fair.rowError.${g}`}>
                          {t(rowError.key, rowError.params)}
                        </Text>
                      ) : null}
                      {retailError !== null ? (
                        <Text style={styles.rowErrorLine} testID={`pricingUpdate.fair.retailError.${g}`}>
                          {retailError}
                        </Text>
                      ) : null}
                      {savedMoney !== undefined ? (
                        <Text style={styles.rowSavedLine} testID={`pricingUpdate.fair.savedPrice.${g}`}>
                          {t('pricingUpdate.fair.savedPrice', { price: formatPrice(savedMoney) ?? dash })}
                        </Text>
                      ) : null}
                      {canSetRetail && retailNow !== null ? (
                        <Text style={styles.rowNoteLine}>
                          {t('pricingUpdate.fair.retailCurrent', { price: formatPrice(retailNow) ?? dash })}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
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
                      onPress={() => {
                        setFrequency(freq);
                        setFrequencyDirty(true);
                      }}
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
            {applyResult !== null ? (
              <Text style={styles.successText} testID="pricingUpdate.fair.saved">
                {appliedCount === 1 ? t('pricingUpdate.fair.saved') : t('pricingUpdate.bulk.applied', { count: appliedCount })}
              </Text>
            ) : null}
            {retailSavedCount > 0 ? (
              <Text style={styles.successText} testID="pricingUpdate.fair.retailSaved">
                {t('pricingUpdate.fair.retailSavedCount', { count: retailSavedCount })}
              </Text>
            ) : null}
            {/* BR-09b: retail prices the new ceilings left above them, as the server reported. */}
            {affectedRetail.length > 0 ? (
              <View style={styles.affectedRetailCard} testID="pricingUpdate.fair.affectedRetail">
                <Text style={styles.affectedRetailHeading}>
                  {t('pricingUpdate.bulk.affectedRetailHeading', { count: affectedRetail.length })}
                </Text>
                {affectedRetail.map((rp) => (
                  <Text key={rp.id} style={styles.affectedRetailItem}>
                    {t('pricingUpdate.bulk.affectedRetailItem', {
                      crop: rp.cropName ?? activeCropName ?? dash,
                      grade: t(`pricingCeiling.grade.${rp.grade}` as never),
                      price: rp.price,
                    })}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>

          {/* Bottom Actions */}
          <View style={styles.bottomActions}>
            {finished ? (
              <TouchableOpacity
                style={styles.primarySaveBtn}
                onPress={startAnotherCrop}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID="pricingUpdate.fair.setAnother"
              >
                <Text style={styles.primarySaveBtnText}>{t('pricingUpdate.fair.setAnotherCrop')}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.primarySaveBtn, saveDisabled && styles.primarySaveBtnDisabled]}
                onPress={() => void handleSave()}
                disabled={saveDisabled}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ disabled: saveDisabled, busy: isSaving }}
                testID="pricingUpdate.fair.save"
              >
                {isSaving ? <ActivityIndicator color={adminColors.onBrand} style={styles.spinnerMargin} /> : null}
                <Text style={styles.primarySaveBtnText}>
                  {isSaving ? t('pricingUpdate.fair.saving') : t('pricingUpdate.fair.saveAll')}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.secondaryCancelBtn}
              onPress={finished ? (onSaved ?? onBack) : onBack}
              activeOpacity={0.8}
              accessibilityRole="button"
              testID={finished ? 'pricingUpdate.fair.done' : 'pricingUpdate.fair.cancel'}
            >
              <Text style={styles.secondaryCancelBtnText}>
                {finished ? t('pricingUpdate.bulk.done') : t('pricingUpdate.fair.cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Live Crop Picker Modal (aligned with Crop Master & grouped by Category) */}
      <Modal visible={cropModalVisible} transparent animationType="fade" onRequestClose={() => setCropModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCropModalVisible(false)}>
          <Pressable style={styles.dropdownModalCard} onPress={() => undefined}>
            <Text style={styles.dropdownModalTitle}>{t('pricingUpdate.fair.selectCrop')}</Text>
            {categoryChoices.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryChipRow}
                style={styles.categoryChipScroll}
              >
                <TouchableOpacity
                  style={[styles.categoryChip, cropCategoryFilter === ALL_CATEGORIES && styles.categoryChipActive]}
                  onPress={() => setCropCategoryFilter(ALL_CATEGORIES)}
                  testID="pricingUpdate.fair.categoryChip.ALL"
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      cropCategoryFilter === ALL_CATEGORIES && styles.categoryChipTextActive,
                    ]}
                  >
                    {t('pricingUpdate.bulk.allCategories')}
                  </Text>
                </TouchableOpacity>
                {categoryChoices.map((cat) => {
                  const chosen = cropCategoryFilter === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.categoryChip, chosen && styles.categoryChipActive]}
                      onPress={() => setCropCategoryFilter(cat.id)}
                      testID={`pricingUpdate.fair.categoryChip.${cat.id}`}
                    >
                      <Text style={[styles.categoryChipText, chosen && styles.categoryChipTextActive]}>
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
            <ScrollView style={styles.modalScroll}>
              {filteredCropOptions.map((c) => {
                const chosen = activeCropId === c.cropId;
                return (
                  <TouchableOpacity
                    key={c.cropId}
                    style={[styles.dropdownOptionRow, chosen && styles.dropdownOptionRowActive]}
                    onPress={() => selectCrop(c)}
                    activeOpacity={0.7}
                    testID={`pricingUpdate.fair.cropOption.${c.cropId}`}
                  >
                    <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextActive]}>{c.cropName}</Text>
                    {c.categoryName ? <Text style={styles.dropdownOptionSub}>{c.categoryName}</Text> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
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
  cropName: { ...adminType.readableValue, color: adminColors.ink },
  cropSubtitle: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xs / 2 },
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
  hintText: { ...adminType.readableMeta, color: adminColors.muted, marginBottom: adminSpacing.sm },
  // Grade table: the bulk screen's header band and row rhythm, so both price forms read alike.
  gradeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
  },
  gradeColHeader: { ...adminType.readableLabel, color: adminColors.brandDeep, fontWeight: '700' },
  gradeColName: { flex: 1.1 },
  gradeColCell: { flex: 1, textAlign: 'center', marginLeft: adminSpacing.xs },
  gradeCellCenter: { alignItems: 'stretch', justifyContent: 'center' },
  gradeRowGroup: {
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: adminColors.border,
  },
  gradeRow: { flexDirection: 'row', alignItems: 'center' },
  gradeName: { ...adminType.readableValue, color: adminColors.ink, fontWeight: '700' },
  gradeCurrent: { ...adminType.readableValue, color: adminColors.ink },
  // Same box as the bulk screen's Proposed input (bulkPriceUpdateStyles.proposedInput).
  priceBox: {
    minWidth: 62,
    minHeight: tokens.size.minTouchTarget,
    borderWidth: 1,
    borderColor: adminColors.muted,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    textAlign: 'center',
    textAlignVertical: 'center',
    ...adminType.readableValue,
    color: adminColors.ink,
    fontWeight: '700',
  },
  rowErrorLine: { ...adminType.readableMeta, color: adminColors.danger.text, marginTop: adminSpacing.xs },
  rowSavedLine: { ...adminType.readableMeta, color: adminColors.success.text, marginTop: adminSpacing.xs },
  rowNoteLine: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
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
  effectiveText: { ...adminType.readableBody, color: adminColors.ink },
  textareaContainer: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    padding: adminSpacing.sm,
  },
  textarea: { minHeight: 84, ...adminType.readableBody, color: adminColors.ink, padding: 0 },
  charCounter: { ...adminType.readableMeta, color: adminColors.muted, textAlign: 'right', marginTop: adminSpacing.xs },
  noteText: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  errorText: { ...adminType.readableMeta, color: adminColors.danger.text, marginTop: adminSpacing.sm },
  successText: { ...adminType.readableMeta, color: adminColors.success.text, marginTop: adminSpacing.sm },
  affectedRetailCard: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginTop: adminSpacing.sm,
    gap: adminSpacing.xs,
  },
  affectedRetailHeading: { ...adminType.readableLabel, color: adminColors.warning.text },
  affectedRetailItem: { ...adminType.readableMeta, color: adminColors.ink },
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
  categoryChipScroll: { marginBottom: adminSpacing.sm },
  categoryChipRow: { flexDirection: 'row', gap: adminSpacing.xs, paddingRight: adminSpacing.sm },
  categoryChip: {
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
  },
  categoryChipActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  categoryChipText: { ...adminType.readableLabel, color: adminColors.ink },
  categoryChipTextActive: { color: adminColors.onBrand },
  modalScroll: { maxHeight: 320 },
  dropdownOptionRow: {
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.sm,
    borderRadius: adminRadius.sm,
  },
  dropdownOptionRowActive: { backgroundColor: adminColors.brandTint },
  dropdownOptionText: { ...adminType.readableBody, color: adminColors.ink },
  dropdownOptionTextActive: { color: adminColors.brand, fontWeight: '700' },
  dropdownOptionSub: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xs / 2 },
});
