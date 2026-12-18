/**
 * Set / Edit Retail Price (origin/Superadmin-main design), wired to
 * GET /fair-prices, GET /retail-prices and POST /retail-prices.
 *
 * One crop at a time, every grade at once (owner 2026-12-11: "it's a separate
 * page also, where we need to set each grade's price separately"), the same
 * shape as the Set Fair Price Ceilings form. The crop, the effective date and
 * the reason are chosen once; each grade the crop sells (crop master
 * supportedGrades, never REJECT) gets a row with its current retail price, the
 * ceiling in force for it and a price box. Only the grades with a typed price
 * are sent.
 *
 * Why one POST per grade, and why that is NOT all-or-nothing: there is no bulk
 * retail endpoint (docs/openapi.yaml only has POST /retail-prices), so the typed
 * grades go one after another, in grade order, and the chain stops at the first
 * refusal. Grades stored before it stay stored (each grade's retail window is
 * its own, BR-282), are marked Saved and are never sent again; the refused grade
 * keeps its typed price and shows the reason on its row; the next Save sends
 * only the rows still waiting. The fair-price form is atomic (one bulk
 * transaction); this one cannot be until the server offers a bulk retail apply.
 *
 * Idempotency (root CLAUDE.md 2.4): useCreateRetailPrice keys a request by its
 * body. finish() (which mints a new key) runs only after a grade is stored, so
 * an unchanged retry of a refused grade replays the same Idempotency-Key.
 *
 * BR-09: each typed price is checked here first, in integer paise, against that
 * grade's ceiling in force; a missing ceiling, a price above it, or an amount
 * that is not positive with at most 2 decimals blocks Save, so nothing is sent
 * for an invalid form. The server checks again (422 PRICE_ABOVE_CEILING).
 * BR-282: the window starts today (India day), as before; a second price on the
 * same day is the server's 409, shown on its row.
 */
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { tokens } from '@tohfa/design-tokens';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { toPaise, type Money } from '@tohfa/shared-types';
import { adminErrorKey } from '../../../api/errors';
import {
  SELLABLE_PRICING_GRADES,
  type CreateRetailPriceBody,
  type SellablePricingGrade,
} from '../../../api/pricing';
import { useCreateRetailPrice, useFairPriceList, useRetailPriceList } from '../../../api/pricingHooks';
import { buildRetailPriceBody, formatPrice, toPricingMoney, todayInIndia } from '../../../api/pricingMappers';
import { useCatalogCategories, useCropMasterList } from '../../../api/produceHooks';
import { offeredCategories } from '../../produce/cropFormLogic';
import type { RetailPriceRowView } from '../../../api/pricingTypes';
import { t, type TranslationKey } from '../../../i18n';
import { parseRupeesToPaise } from '../../../money/paise';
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
  /** The retail price row the list handed over: its crop opens with every grade. */
  row?: RetailPriceRowView | undefined;
  record?: PricingRecordItem | null;
  /** Fires when the admin taps Done after at least one save; the screen does not leave on its own. */
  onSaveSuccess?: (updatedRecord?: PricingRecordItem) => void;
}

const ALL_CATEGORIES = 'ALL';

/** The crop's sellable grades in grade order (Grade 1, 2, 3), never REJECT. */
function toSellableGrades(raw: readonly string[] | null | undefined): readonly SellablePricingGrade[] {
  if (!Array.isArray(raw) || raw.length === 0) return SELLABLE_PRICING_GRADES;
  const filtered = SELLABLE_PRICING_GRADES.filter((g) => raw.includes(g));
  return filtered.length > 0 ? filtered : SELLABLE_PRICING_GRADES;
}

function isSellableGrade(g: string): g is SellablePricingGrade {
  return (SELLABLE_PRICING_GRADES as readonly string[]).includes(g);
}

type GradeText = Partial<Record<SellablePricingGrade, string>>;

/** The calendar day after an ISO date (YYYY-MM-DD); UTC arithmetic, so no timezone shifts it. */
function nextDayIso(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function EditRetailPriceScreen({
  onBack,
  can,
  warehouseId,
  row,
  record,
  onSaveSuccess,
}: EditRetailPriceScreenProps) {
  const canSet = Boolean(can?.('pricing.retail_price.set'));
  const canViewFair = Boolean(can?.('pricing.fair_price.view'));
  const canViewRetail = Boolean(can?.('pricing.retail_price.view'));
  const canManageCrops = Boolean(can?.('admin.crop_taxonomy.manage'));

  // The retail price the host opened (from the retail list, or joined on an overview record).
  const presetRow = row ?? record?.retailRow;
  const presetCropId = presetRow?.cropId ?? '';

  const [selectedCropId, setSelectedCropId] = useState<string>(presetCropId);
  /** Opened on a known crop: the crop is shown, not picked, until "Set another crop". */
  const [lockedToPreset, setLockedToPreset] = useState<boolean>(presetCropId !== '');
  const [cropCategoryFilter, setCropCategoryFilter] = useState<string>(ALL_CATEGORIES);
  const [cropModalVisible, setCropModalVisible] = useState(false);
  /** Typed retail price per grade, as typed ("48", "48.50"). Blank = not sent. */
  const [prices, setPrices] = useState<GradeText>({});
  const [reason, setReason] = useState('');
  /** The prices this form stored for the chosen crop, per grade. */
  const [savedByGrade, setSavedByGrade] = useState<Partial<Record<SellablePricingGrade, Money>>>({});
  /** The grade whose POST is (or last was) in flight, so a refusal lands on its row. */
  const [inFlight, setInFlight] = useState<SellablePricingGrade | null>(null);
  /** Every typed grade of the last Save was stored. */
  const [finished, setFinished] = useState(false);
  const inFlightRef = useRef(false);

  const activeCropId = selectedCropId;

  const categoriesQuery = useCatalogCategories({ enabled: canSet });
  const cropMaster = useCropMasterList({ enabled: canSet && (canManageCrops || canViewFair) });
  // One read per list for the whole crop: every grade's ceiling and retail price in force today.
  const fairList = useFairPriceList(
    warehouseId,
    activeCropId !== '' ? { cropId: activeCropId } : {},
    { enabled: canSet && canViewFair && activeCropId !== '' },
  );
  const retailList = useRetailPriceList(
    warehouseId,
    activeCropId !== '' ? { cropId: activeCropId } : {},
    { enabled: canSet && canViewRetail && activeCropId !== '' },
  );
  const write = useCreateRetailPrice({ enabled: canSet });

  const categoryChoices = useMemo(
    () => offeredCategories(categoriesQuery.data?.items),
    [categoriesQuery.data?.items],
  );
  const categoryNameById = useMemo(
    () => new Map(categoryChoices.map((c) => [c.id, c.name])),
    [categoryChoices],
  );

  const cropOptions = useMemo(() => {
    const map = new Map<
      string,
      {
        cropId: string;
        cropName: string;
        categoryId: string | null;
        categoryName: string | null;
        supportedGrades: readonly SellablePricingGrade[];
      }
    >();
    for (const crop of cropMaster.data?.items ?? []) {
      if (!crop.isActive) continue;
      map.set(crop.id, {
        cropId: crop.id,
        cropName: crop.name,
        categoryId: crop.categoryId,
        categoryName: categoryNameById.get(crop.categoryId) ?? null,
        supportedGrades: toSellableGrades(crop.supportedGrades),
      });
    }
    return Array.from(map.values()).sort((a, b) => a.cropName.localeCompare(b.cropName));
  }, [cropMaster.data?.items, categoryNameById]);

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

  const ceilingByGrade = useMemo(() => {
    const out = new Map<string, Money | null>();
    for (const fp of fairList.items) {
      if (fp.cropId === activeCropId && !out.has(fp.grade)) out.set(fp.grade, fp.ceilingPrice);
    }
    return out;
  }, [fairList.items, activeCropId]);
  const retailByGrade = useMemo(() => {
    const out = new Map<string, RetailPriceRowView>();
    for (const rp of retailList.items) {
      if (rp.cropId === activeCropId && !out.has(rp.grade)) out.set(rp.grade, rp);
    }
    return out;
  }, [retailList.items, activeCropId]);

  const presetFor = (g: SellablePricingGrade): RetailPriceRowView | null =>
    presetRow !== undefined && presetRow.cropId === activeCropId && presetRow.grade === g ? presetRow : null;
  const currentRetailFor = (g: SellablePricingGrade): RetailPriceRowView | null =>
    retailByGrade.get(g) ?? presetFor(g);
  const ceilingFor = (g: SellablePricingGrade): Money | null =>
    ceilingByGrade.get(g) ?? presetFor(g)?.ceilingPrice ?? null;

  const effectiveFrom = todayInIndia();
  // BR-282d: a second retail price on the date the current one started is a 409, but one from the next day
  // is accepted (and ends the current one). So a grade whose price already started today is sent for tomorrow.
  const tomorrow = nextDayIso(effectiveFrom);
  const dash = t('pricingUpdate.noValue');

  const productLabel = lockedToPreset
    ? (presetRow?.cropName ?? record?.product ?? selectedCropOption?.cropName ?? ADMIN_NO_VALUE)
    : activeCropId !== ''
    ? (selectedCropOption?.cropName ?? ADMIN_NO_VALUE)
    : t('pricingOverview.edit.selectCropPlaceholder');
  const firstFairRow = fairList.items.find((fp) => fp.cropId === activeCropId);
  const categoryLabel =
    (lockedToPreset ? (presetRow?.category?.name ?? record?.category) : null) ??
    firstFairRow?.category?.name ??
    selectedCropOption?.categoryName ??
    ADMIN_NO_VALUE;

  /** Each grade's typed price, checked the way the server will check it (BR-09). */
  const rows = gradeRows.map((g) => {
    const raw = prices[g] ?? '';
    const typed = raw.trim() !== '';
    const paise = typed ? parseRupeesToPaise(raw) : null;
    const ceiling = ceilingFor(g);
    const current = currentRetailFor(g);
    const invalid = typed && (paise === null || paise <= 0);
    const noCeiling = typed && !invalid && ceiling === null;
    const aboveCeiling = typed && !invalid && ceiling !== null && paise !== null && paise > toPaise(ceiling);
    const errorKey: TranslationKey | null = invalid
      ? 'pricingUpdate.fair.retailInvalid'
      : noCeiling
        ? 'pricingUpdate.retail.rowNoCeiling'
        : aboveCeiling
          ? 'pricingUpdate.fair.retailAboveCeiling'
          : null;
    const startsTomorrow = current !== null && current.effectiveFrom === effectiveFrom;
    // Markup and GST flag carry over from the grade's current retail price, as the one-grade form did.
    const body =
      typed && errorKey === null
        ? buildRetailPriceBody({
            cropId: activeCropId,
            grade: g,
            priceInput: raw,
            effectiveFrom: startsTomorrow ? tomorrow : effectiveFrom,
            ...(current?.markupPct == null ? {} : { markupPct: current.markupPct }),
            ...(current?.gstInclusive == null ? {} : { gstInclusive: current.gstInclusive }),
          })
        : null;
    return { grade: g, raw, typed, ceiling, current, aboveCeiling, errorKey, body, startsTomorrow };
  });

  // Grade order (rows follow SELLABLE_PRICING_GRADES), so a refusal stops the sends at a predictable row.
  const queue: CreateRetailPriceBody[] = rows.flatMap((r) => (r.body === null ? [] : [r.body]));
  const anyInvalid = rows.some((r) => r.errorKey !== null);
  const anyTyped = rows.some((r) => r.typed);
  const anyAbove = rows.some((r) => r.aboveCeiling);
  const allMissingCeiling =
    activeCropId !== '' && !fairList.isLoading && gradeRows.length > 0 && gradeRows.every((g) => ceilingFor(g) === null);

  const saveDisabled = !canSet || activeCropId === '' || anyInvalid || queue.length === 0 || write.isPending;

  // A refusal belongs to the grade that was in flight when it came back.
  const failedGrade = write.error != null ? inFlight : null;
  const savedCount = Object.keys(savedByGrade).length;

  const runQueue = (pending: readonly CreateRetailPriceBody[], index: number) => {
    const body = pending[index];
    if (body === undefined) {
      setInFlight(null);
      setFinished(true);
      return;
    }
    const grade = body.grade;
    if (isSellableGrade(grade)) setInFlight(grade);
    write.run(body, () => {
      // Stored: release this body's Idempotency-Key and move on. A refusal never gets
      // here, so a retry of the refused grade keeps its key.
      write.finish();
      const stored = toPricingMoney(body.price);
      if (isSellableGrade(grade)) {
        if (stored !== null) setSavedByGrade((prev) => ({ ...prev, [grade]: stored }));
        setPrices((prev) => ({ ...prev, [grade]: '' }));
      }
      runQueue(pending, index + 1);
    });
  };

  const handleSave = () => {
    if (saveDisabled || inFlightRef.current) return;
    inFlightRef.current = true;
    setFinished(false);
    try {
      runQueue(queue, 0);
    } finally {
      inFlightRef.current = false;
    }
  };

  const resetForCrop = () => {
    setPrices({});
    setSavedByGrade({});
    setInFlight(null);
    setFinished(false);
    // A refusal for the previous crop must not show under the next one.
    if (write.error != null) write.finish();
  };

  const selectCrop = (crop: (typeof cropOptions)[number]) => {
    if (crop.cropId !== activeCropId) resetForCrop();
    setSelectedCropId(crop.cropId);
    setCropModalVisible(false);
  };

  const startAnotherCrop = () => {
    resetForCrop();
    setSelectedCropId('');
    setLockedToPreset(false);
    setReason('');
    setCropModalVisible(true);
  };

  const finishAndLeave = () => {
    if (onSaveSuccess) onSaveSuccess(record ?? undefined);
    else onBack();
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
            {lockedToPreset ? t('pricingOverview.edit.title') : t('pricingOverview.edit.createTitle')}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {!lockedToPreset ? (
          <>
            <Text style={styles.fieldLabel}>{t('pricingOverview.edit.selectCrop')}</Text>
            <TouchableOpacity
              style={styles.pickerBox}
              onPress={() => setCropModalVisible(true)}
              activeOpacity={0.75}
              testID="editRetail.cropPicker"
            >
              <Text style={[styles.pickerText, activeCropId === '' && styles.pickerPlaceholder]} numberOfLines={1}>
                {productLabel}
              </Text>
              <ChevronDownIcon />
            </TouchableOpacity>
          </>
        ) : null}

        {allMissingCeiling ? (
          <View style={styles.warningBox} testID="editRetail.noCeilingWarning">
            <Text style={styles.warningText}>{t('pricingOverview.edit.noCeilingWarning')}</Text>
          </View>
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
            <Text style={styles.tableLabel}>{t('pricingOverview.edit.pricingUnit')}</Text>
            <Text style={styles.tableValue}>{record?.pricingUnit ?? '₹/kg'}</Text>
          </View>
        </View>

        {/* Every grade of the crop: current retail, its ceiling (BR-09) and the new price */}
        {rows.length > 0 ? (
          <>
            <Text style={styles.fieldLabel}>{t('pricingOverview.edit.newPriceLabel')}</Text>
            <Text style={styles.hintText}>{t('pricingUpdate.fair.gradesHint')}</Text>
            <View style={styles.tableCard}>
              <View style={styles.gradeHeaderRow}>
                <Text style={[styles.gradeColHeader, styles.gradeColName]}>{t('pricingUpdate.fair.gradeLabel')}</Text>
                <Text style={[styles.gradeColHeader, styles.gradeColCell]}>{t('pricingUpdate.retail.colCurrent')}</Text>
                <Text style={[styles.gradeColHeader, styles.gradeColCell]}>{t('pricingUpdate.retail.colCeiling')}</Text>
                <Text style={[styles.gradeColHeader, styles.gradeColCell]}>{t('pricingUpdate.fair.colNew')}</Text>
              </View>
              {rows.map((r) => {
                const g = r.grade;
                const savedMoney = savedByGrade[g];
                const rowError =
                  r.errorKey !== null
                    ? t(r.errorKey)
                    : failedGrade === g && write.error != null
                      ? t(adminErrorKey(write.error))
                      : null;
                const notSentYet = failedGrade !== null && failedGrade !== g && r.body !== null;
                return (
                  <View key={g} style={styles.gradeRowGroup} testID={`editRetail.gradeRow.${g}`}>
                    <View style={styles.gradeRow}>
                      <Text style={[styles.gradeName, styles.gradeColName]}>{gradeLabel(g)}</Text>
                      <Text style={[styles.gradeCurrent, styles.gradeColCell]} testID={`editRetail.current.${g}`}>
                        {formatPrice(r.current?.retailPrice ?? null) ?? dash}
                      </Text>
                      <Text style={[styles.gradeCurrent, styles.gradeColCell]} testID={`editRetail.ceiling.${g}`}>
                        {formatPrice(r.ceiling) ?? dash}
                      </Text>
                      <View style={[styles.gradeColCell, styles.gradeCellCenter]}>
                        <TextInput
                          style={styles.priceBox}
                          value={r.raw}
                          onChangeText={(txt) => {
                            setPrices((prev) => ({ ...prev, [g]: txt }));
                            // A changed price is a new request (new key), so its old refusal no longer applies.
                            if (failedGrade === g) write.finish();
                            setFinished(false);
                          }}
                          keyboardType="decimal-pad"
                          placeholder={t('pricingUpdate.bulk.pricePlaceholder')}
                          placeholderTextColor={adminColors.placeholder}
                          accessibilityLabel={`${gradeLabel(g)} ${t('pricingUpdate.fair.colNew')}`}
                          testID={`editRetail.input.${g}`}
                        />
                      </View>
                    </View>
                    {rowError !== null ? (
                      <Text style={styles.rowErrorLine} testID={`editRetail.rowError.${g}`}>
                        {rowError}
                      </Text>
                    ) : null}
                    {notSentYet ? (
                      <Text style={styles.rowNoteLine} testID={`editRetail.rowNotSent.${g}`}>
                        {t('pricingUpdate.retail.rowNotSent')}
                      </Text>
                    ) : null}
                    {savedMoney !== undefined ? (
                      <Text style={styles.rowSavedLine} testID={`editRetail.savedPrice.${g}`}>
                        {t('pricingUpdate.fair.savedPrice', { price: formatPrice(savedMoney) ?? dash })}
                      </Text>
                    ) : null}
                    {r.current !== null && savedMoney === undefined ? (
                      <Text style={styles.rowNoteLine}>
                        {t('pricingUpdate.retail.rowSince', { date: r.current.effectiveFrom })}
                      </Text>
                    ) : null}
                    {r.typed && r.startsTomorrow && savedMoney === undefined ? (
                      <Text style={styles.rowNoteLine} testID={`editRetail.startsTomorrow.${g}`}>
                        {t('pricingUpdate.retail.rowStartsTomorrow', { date: tomorrow })}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </>
        ) : null}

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
          <View style={styles.calloutBox}>
            <Text style={styles.calloutText}>
              {!anyTyped
                ? t('pricingOverview.edit.calloutEmpty')
                : anyAbove
                ? t('pricingOverview.edit.calloutAbove')
                : t('pricingOverview.edit.calloutWithin')}
            </Text>
          </View>

          {!canSet ? <Text style={styles.calloutText}>{t('pricingOverview.edit.notPermitted')}</Text> : null}
          {savedCount > 0 ? (
            <Text style={styles.successText} testID="editRetail.saved">
              {t('pricingUpdate.fair.retailSavedCount', { count: savedCount })}
            </Text>
          ) : null}
          {failedGrade !== null && savedCount > 0 ? (
            <Text style={styles.errorText} testID="editRetail.partial">
              {t('pricingUpdate.retail.partialSaved')}
            </Text>
          ) : null}
        </View>

        <View style={styles.bottomButtonsRow}>
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={finished ? finishAndLeave : onBack}
            activeOpacity={0.8}
            accessibilityRole="button"
            testID={finished ? 'editRetail.done' : 'editRetail.cancel'}
          >
            <Text style={styles.cancelBtnText}>
              {finished ? t('pricingUpdate.bulk.done') : t('pricingOverview.edit.cancel')}
            </Text>
          </TouchableOpacity>

          {finished ? (
            <TouchableOpacity
              style={[styles.saveBtn, styles.saveBtnActive]}
              onPress={startAnotherCrop}
              activeOpacity={0.8}
              accessibilityRole="button"
              testID="editRetail.setAnother"
            >
              <Text style={[styles.saveBtnText, styles.saveBtnTextActive]}>{t('pricingUpdate.fair.setAnotherCrop')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.saveBtn, !saveDisabled && styles.saveBtnActive]}
              onPress={handleSave}
              disabled={saveDisabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: saveDisabled, busy: write.isPending }}
              testID="editRetail.save"
            >
              {write.isPending ? <ActivityIndicator color={adminColors.onBrand} /> : null}
              <Text style={[styles.saveBtnText, !saveDisabled && styles.saveBtnTextActive]}>
                {write.isPending ? t('pricingOverview.edit.saving') : t('pricingUpdate.retail.saveAll')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      <Modal visible={cropModalVisible} transparent animationType="fade" onRequestClose={() => setCropModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCropModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={() => undefined}>
            <Text style={styles.modalTitle}>{t('pricingOverview.edit.selectCrop')}</Text>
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
                  testID="editRetail.categoryChip.ALL"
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
                      testID={`editRetail.categoryChip.${cat.id}`}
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
                    style={[styles.modalOption, chosen && styles.modalOptionActive]}
                    onPress={() => selectCrop(c)}
                    testID={`editRetail.cropOption.${c.cropId}`}
                  >
                    <Text style={[styles.modalOptionText, chosen && styles.modalOptionTextActive]}>{c.cropName}</Text>
                    {c.categoryName ? <Text style={styles.modalOptionSub}>{c.categoryName}</Text> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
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
    color: adminColors.onBrand,
    flex: 1,
    marginLeft: adminSpacing.xsSm,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },

  sectionHeading: {
    ...adminType.sectionHead,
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
    ...adminType.readableMeta,
    color: adminColors.muted,
  },
  tableValue: {
    ...adminType.readableValue,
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
    ...adminType.readableLabel,
    color: adminColors.ink,
    marginBottom: adminSpacing.xsSm,
    marginTop: adminSpacing.xs,
  },
  fieldLabelNoMargin: {
    ...adminType.readableLabel,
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
    ...adminType.readableBody,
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
    ...adminType.readableBody,
    color: adminColors.muted,
  },
  textAreaInput: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.smMd,
    height: 80,
    textAlignVertical: 'top',
    ...adminType.readableBody,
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
    ...adminType.readableMeta,
    color: adminColors.muted,
  },
  summaryValue: {
    ...adminType.readableValue,
    fontWeight: '700',
    color: adminColors.ink,
  },
  calloutBox: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.smMd,
    paddingHorizontal: adminSpacing.md,
    marginTop: adminSpacing.smMd,
  },
  calloutText: {
    ...adminType.readableMeta,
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
    ...adminType.readableValue,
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
    ...adminType.readableValue,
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
    ...adminType.readableBody,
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
    ...adminType.readableMeta,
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
  categoryChipScroll: {
    marginBottom: adminSpacing.sm,
  },
  categoryChipRow: {
    flexDirection: 'row',
    gap: adminSpacing.xs,
    paddingRight: adminSpacing.sm,
  },
  categoryChip: {
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
  },
  categoryChipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  categoryChipText: {
    ...adminType.readableLabel,
    color: adminColors.ink,
  },
  categoryChipTextActive: {
    color: adminColors.onBrand,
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
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  modalOptionTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  modalOptionSub: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginTop: adminSpacing.xs / 2,
  },

  // Grade table: duplicated from UpdateFairPriceScreen (which this change may not edit),
  // so the two price forms read alike: same header band, row rhythm and price box.
  hintText: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginBottom: adminSpacing.sm,
  },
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
  errorText: { ...adminType.readableMeta, color: adminColors.danger.text, marginTop: adminSpacing.sm },
  successText: { ...adminType.readableMeta, color: adminColors.success.text, marginTop: adminSpacing.sm },
});
