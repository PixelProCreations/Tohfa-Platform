/**
 * Super Admin Fair Price Ceilings layout, matching the origin/Superadmin-main
 * design (3 KPI cards, search & 3 inline dropdown filters, multi-grade crop
 * cards with Grade 1/2/3 columns + frequency badge, sticky bottom CTA) while
 * reading live data from GET /fair-prices.
 */
import React, { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { FAIR_PRICE_FREQUENCIES, type FairPriceFrequency, type PricingGrade } from '../../../api/pricing';
import { formatPrice } from '../../../api/pricingMappers';
import { useFairPriceList } from '../../../api/pricingHooks';
import type { FairPriceRowView } from '../../../api/pricingTypes';
import { t } from '../../../i18n';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { queryViewState } from '../../warehouse/shared/queryViewState';
import { CeilingDetailsSheet } from './CeilingCards';
import { PricingFilterSheet } from './PricingFilterSheet';
import { PricingFrame, type PricingFrameProps } from './PricingFrame';
import { BulkUploadIcon, ChevronDownIcon, ChevronRightIcon } from './PricingIcons';
import {
  GRADE_ALL,
  GRADE_FILTER_OPTIONS,
  INITIAL_CEILING_FILTERS,
  dayText,
  filterCeilingRows,
  frequencyLabel,
  gradeFilterLabel,
  gradeLabel,
  groupCeilingRowsByCrop,
  noValue,
  priceText,
  toCeilingEditSelection,
  toCropSelection,
  toFairListFilters,
  type CeilingEditSelection,
  type CeilingFilterState,
  type GradeFilter,
  type GroupedCropCeiling,
  type PricingCropSelection,
} from './pricingLogic';
import { LoadMoreLink, PricingSearchBar, PricingSheet } from './PricingParts';
import { styles } from './pricingStyles';

const FREQ_ALL = 'ALL';
type FrequencyFilter = FairPriceFrequency | typeof FREQ_ALL;
type ActiveDropdown = 'crop' | 'grade' | 'frequency' | null;

export interface SuperAdminCeilingViewProps {
  frame: Pick<PricingFrameProps, 'title' | 'subtitle' | 'onBack'>;
  warehouseId: string | undefined;
  searchText: string;
  onSearchTextChange: (text: string) => void;
  filters: CeilingFilterState;
  onFiltersChange: (filters: CeilingFilterState) => void;
  canBulkUpdate: boolean;
  onUpdatePrice?: ((selection?: CeilingEditSelection) => void) | undefined;
  onBulkUpdate?: (() => void) | undefined;
  onNavigateToHistory?: ((crop: PricingCropSelection) => void) | undefined;
}

function gradeCellPrice(row: FairPriceRowView | null): string {
  if (row === null) return noValue();
  const formatted = formatPrice(row.ceilingPrice);
  return formatted === null ? noValue() : priceText(row.ceilingPrice);
}

export function SuperAdminCeilingView({
  frame,
  warehouseId,
  searchText,
  onSearchTextChange,
  filters,
  onFiltersChange,
  canBulkUpdate,
  onUpdatePrice,
  onBulkUpdate,
  onNavigateToHistory,
}: SuperAdminCeilingViewProps) {
  const listFilters = useMemo(() => toFairListFilters(filters), [filters]);
  const list = useFairPriceList(warehouseId, listFilters, { enabled: true });
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedCropId, setSelectedCropId] = useState<string>(GRADE_ALL);
  const [selectedFreq, setSelectedFreq] = useState<FrequencyFilter>(FREQ_ALL);
  const [activeDropdown, setActiveDropdown] = useState<ActiveDropdown>(null);
  const [detailsRow, setDetailsRow] = useState<FairPriceRowView | null>(null);

  const cropOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of list.items) {
      if (!seen.has(row.cropId)) {
        seen.set(row.cropId, row.cropName ?? noValue());
      }
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [list.items]);

  const filteredRows = useMemo(() => {
    let rows = filterCeilingRows(list.items, searchText);
    if (selectedCropId !== GRADE_ALL) {
      rows = rows.filter((r) => r.cropId === selectedCropId);
    }
    if (selectedFreq !== FREQ_ALL) {
      rows = rows.filter((r) => r.frequency === selectedFreq);
    }
    return rows;
  }, [list.items, searchText, selectedCropId, selectedFreq]);

  const groups = useMemo(() => groupCeilingRowsByCrop(filteredRows), [filteredRows]);

  const activeCount = useMemo(
    () => list.items.filter((r) => r.windowStatus === 'current').length,
    [list.items],
  );
  const upcomingCount = useMemo(
    () => list.items.filter((r) => r.windowStatus === 'scheduled').length,
    [list.items],
  );

  const hasReadyData = !list.isLoading && list.error === null;
  const kpiTotal = hasReadyData ? String(list.items.length) : noValue();
  const kpiActive = hasReadyData ? String(activeCount) : noValue();
  const kpiUpcoming = hasReadyData ? String(upcomingCount) : noValue();

  const filtering =
    filters.grade !== GRADE_ALL ||
    listFilters.effectiveOn !== undefined ||
    selectedCropId !== GRADE_ALL ||
    selectedFreq !== FREQ_ALL;
  const view = queryViewState({ isLoading: list.isLoading, error: list.error, itemCount: list.items.length });

  const selectedCropLabel =
    selectedCropId === GRADE_ALL
      ? t('pricingCeiling.sa.allCrops')
      : cropOptions.find((c) => c.id === selectedCropId)?.name ?? t('pricingCeiling.sa.allCrops');
  const selectedGradeLabel =
    filters.grade === GRADE_ALL ? t('pricingCeiling.sa.allGrades') : gradeLabel(filters.grade);
  const selectedFreqLabel =
    selectedFreq === FREQ_ALL ? t('pricingCeiling.sa.allFrequency') : frequencyLabel(selectedFreq);

  const handleCardPress = (group: GroupedCropCeiling) => {
    if (onUpdatePrice) {
      onUpdatePrice(toCeilingEditSelection(group.primaryRow));
    } else {
      setDetailsRow(group.primaryRow);
    }
  };

  const renderGradeCell = (label: string, row: FairPriceRowView | null) => (
    <View style={styles.saGradeColWithBorder}>
      <Text style={styles.saGradeColLabel}>{label}</Text>
      <Text style={styles.saGradeColPrice}>{gradeCellPrice(row)}</Text>
    </View>
  );

  const headerRight =
    canBulkUpdate && onBulkUpdate ? (
      <TouchableOpacity
        style={styles.headerIconBtn}
        onPress={onBulkUpdate}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={t('pricingCeiling.sa.bulkUpdate')}
        testID="pricingCeiling.sa.bulkUpdateBtn"
      >
        <BulkUploadIcon size={18} color={styles.headerTitle.color} />
      </TouchableOpacity>
    ) : undefined;

  const footer = (
    <View style={styles.saBottomBar}>
      <TouchableOpacity
        style={styles.saBottomButton}
        onPress={() => onUpdatePrice?.()}
        disabled={!onUpdatePrice}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={t('pricingCeiling.sa.setFairPriceCeiling')}
        testID="pricingCeiling.sa.setCeilingBtn"
      >
        <Text style={styles.saBottomButtonText}>{t('pricingCeiling.sa.setFairPriceCeiling')}</Text>
      </TouchableOpacity>
    </View>
  );

  const dropdownSheet = activeDropdown !== null ? (
    <PricingSheet
      visible
      title={
        activeDropdown === 'crop'
          ? t('pricingCeiling.sa.allCrops')
          : activeDropdown === 'grade'
            ? t('pricingCeiling.sa.allGrades')
            : t('pricingCeiling.sa.allFrequency')
      }
      onClose={() => setActiveDropdown(null)}
      closeTestID="pricingCeiling.sa.dropdown.close"
    >
      <View style={styles.dropdownMenu}>
        {activeDropdown === 'crop' ? (
          <>
            <TouchableOpacity
              style={[styles.dropdownOption, selectedCropId === GRADE_ALL && styles.dropdownOptionSelected]}
              onPress={() => {
                setSelectedCropId(GRADE_ALL);
                setActiveDropdown(null);
              }}
              testID="pricingCeiling.sa.crop.ALL"
            >
              <Text style={[styles.dropdownOptionText, selectedCropId === GRADE_ALL && styles.dropdownOptionTextSelected]}>
                {t('pricingCeiling.sa.allCrops')}
              </Text>
            </TouchableOpacity>
            {cropOptions.map((c) => {
              const chosen = selectedCropId === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.dropdownOption, chosen && styles.dropdownOptionSelected]}
                  onPress={() => {
                    setSelectedCropId(c.id);
                    setActiveDropdown(null);
                  }}
                  testID={`pricingCeiling.sa.crop.${c.id}`}
                >
                  <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextSelected]}>{c.name}</Text>
                </TouchableOpacity>
              );
            })}
          </>
        ) : null}

        {activeDropdown === 'grade'
          ? GRADE_FILTER_OPTIONS.map((g: GradeFilter) => {
              const chosen = filters.grade === g;
              return (
                <TouchableOpacity
                  key={g}
                  style={[styles.dropdownOption, chosen && styles.dropdownOptionSelected]}
                  onPress={() => {
                    onFiltersChange({ ...filters, grade: g });
                    setActiveDropdown(null);
                  }}
                  testID={`pricingCeiling.sa.grade.${g}`}
                >
                  <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextSelected]}>
                    {g === GRADE_ALL ? t('pricingCeiling.sa.allGrades') : gradeFilterLabel(g)}
                  </Text>
                </TouchableOpacity>
              );
            })
          : null}

        {activeDropdown === 'frequency'
          ? ([FREQ_ALL, ...FAIR_PRICE_FREQUENCIES] as const).map((freq) => {
              const chosen = selectedFreq === freq;
              return (
                <TouchableOpacity
                  key={freq}
                  style={[styles.dropdownOption, chosen && styles.dropdownOptionSelected]}
                  onPress={() => {
                    setSelectedFreq(freq);
                    setActiveDropdown(null);
                  }}
                  testID={`pricingCeiling.sa.freq.${freq}`}
                >
                  <Text style={[styles.dropdownOptionText, chosen && styles.dropdownOptionTextSelected]}>
                    {freq === FREQ_ALL ? t('pricingCeiling.sa.allFrequency') : frequencyLabel(freq)}
                  </Text>
                </TouchableOpacity>
              );
            })
          : null}
      </View>
    </PricingSheet>
  ) : null;

  return (
    <PricingFrame
      {...frame}
      headerRight={headerRight}
      onRefresh={list.refresh}
      isRefreshing={list.isRefreshing}
      footer={footer}
      overlay={
        <>
          <CeilingDetailsSheet row={detailsRow} onClose={() => setDetailsRow(null)} />
          <PricingFilterSheet
            visible={filterOpen}
            applied={filters}
            showDate
            unavailableFields={[t('pricingCeiling.filter.category'), t('pricingCeiling.filter.records')]}
            onApply={(next) => {
              onFiltersChange(next);
              setFilterOpen(false);
            }}
            onReset={() => {
              onFiltersChange(INITIAL_CEILING_FILTERS);
              setSelectedCropId(GRADE_ALL);
              setSelectedFreq(FREQ_ALL);
              setFilterOpen(false);
            }}
            onClose={() => setFilterOpen(false)}
          />
          {dropdownSheet}
        </>
      }
    >
      {/* 3 KPI Cards */}
      <View style={styles.saKpiRow}>
        <View style={styles.saKpiCard} testID="pricingCeiling.sa.kpi.total">
          <Text style={styles.saKpiValue}>{kpiTotal}</Text>
          <Text style={styles.saKpiLabel}>{t('pricingCeiling.sa.totalCeilings')}</Text>
        </View>
        <View style={styles.saKpiCard} testID="pricingCeiling.sa.kpi.active">
          <Text style={styles.saKpiValue}>{kpiActive}</Text>
          <Text style={styles.saKpiLabel}>{t('pricingCeiling.sa.active')}</Text>
        </View>
        <View style={styles.saKpiCard} testID="pricingCeiling.sa.kpi.upcoming">
          <Text style={styles.saKpiValue}>{kpiUpcoming}</Text>
          <Text style={styles.saKpiLabel}>{t('pricingCeiling.sa.upcoming')}</Text>
        </View>
      </View>

      {/* Search Bar */}
      <PricingSearchBar
        value={searchText}
        onChangeText={onSearchTextChange}
        placeholder={t('pricingCeiling.sa.searchPlaceholder')}
        testID="pricingCeiling.search"
        onFilterPress={() => setFilterOpen(true)}
        filterTestID="pricingCeiling.filterButton"
      />

      <Text style={styles.saFilterCountText}>{t('pricingCeiling.sa.cropsCount', { count: groups.length })}</Text>

      {/* 3 Inline Filter Dropdowns */}
      <View style={styles.saFilterRowBoxes}>
        <TouchableOpacity
          style={styles.saFilterBoxBtn}
          onPress={() => setActiveDropdown('crop')}
          activeOpacity={0.7}
          accessibilityRole="button"
          testID="pricingCeiling.sa.filter.crop"
        >
          <Text style={styles.saFilterBoxText} numberOfLines={1}>{selectedCropLabel}</Text>
          <ChevronDownIcon size={14} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.saFilterBoxBtn}
          onPress={() => setActiveDropdown('grade')}
          activeOpacity={0.7}
          accessibilityRole="button"
          testID="pricingCeiling.sa.filter.grade"
        >
          <Text style={styles.saFilterBoxText} numberOfLines={1}>{selectedGradeLabel}</Text>
          <ChevronDownIcon size={14} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.saFilterBoxBtn}
          onPress={() => setActiveDropdown('frequency')}
          activeOpacity={0.7}
          accessibilityRole="button"
          testID="pricingCeiling.sa.filter.frequency"
        >
          <Text style={styles.saFilterBoxText} numberOfLines={1}>{selectedFreqLabel}</Text>
          <ChevronDownIcon size={14} />
        </TouchableOpacity>
      </View>

      {view === 'loading' ? <AdminLoadingState /> : null}
      {view === 'error' ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
      {view === 'empty' ? (
        <AdminEmptyState title={filtering ? t('pricingCeiling.ceiling.emptyFiltered') : t('pricingCeiling.ceiling.empty')} />
      ) : null}
      {view === 'ready' && groups.length === 0 ? (
        <AdminEmptyState title={filtering ? t('pricingCeiling.ceiling.emptyFiltered') : t('pricingCeiling.ceiling.emptySearch')} />
      ) : null}

      {view === 'ready'
        ? groups.map((group) => {
            const isDaily = group.frequency === 'DAILY';
            return (
              <TouchableOpacity
                key={group.cropId}
                style={styles.saCropCard}
                onPress={() => handleCardPress(group)}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID={`pricingCeiling.sa.cropCard.${group.cropId}`}
              >
                <View style={styles.saCropCardHeader}>
                  <View>
                    <Text style={styles.saCropTitle}>{group.cropName ?? noValue()}</Text>
                    <Text style={styles.saCropGradeSub}>
                      {t('pricingCeiling.cropGrade', {
                        crop: dayText(group.primaryRow.effectiveFrom),
                        grade: gradeLabel(group.primaryRow.grade),
                      })}
                    </Text>
                  </View>
                  <ChevronRightIcon />
                </View>

                <View style={styles.saCropGradesRow}>
                  {renderGradeCell(gradeLabel('GRADE_1' as PricingGrade), group.grade1)}
                  {renderGradeCell(gradeLabel('GRADE_2' as PricingGrade), group.grade2)}
                  {renderGradeCell(gradeLabel('GRADE_3' as PricingGrade), group.grade3)}
                  <View style={styles.saBadgeColRight}>
                    <View style={isDaily ? styles.saFreqBadgeDaily : styles.saFreqBadgeWeekly}>
                      <Text style={isDaily ? styles.saFreqTextDaily : styles.saFreqTextWeekly}>
                        {frequencyLabel(group.frequency)}
                      </Text>
                    </View>
                  </View>
                </View>

                {onNavigateToHistory ? (
                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity
                      style={styles.cardActionBtn}
                      onPress={() => onNavigateToHistory(toCropSelection(group.primaryRow))}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      testID={`pricingCeiling.sa.cropCard.${group.cropId}.history`}
                    >
                      <Text style={styles.cardActionText}>{t('pricingCeiling.sa.historyLink')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.cardActionBtn}
                      onPress={() => setDetailsRow(group.primaryRow)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      testID={`pricingCeiling.sa.cropCard.${group.cropId}.details`}
                    >
                      <Text style={styles.cardActionText}>{t('pricingCeiling.sa.detailsLink')}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })
        : null}

      {view === 'ready' && list.hasMore ? <LoadMoreLink onPress={list.loadMore} testID="pricingCeiling.loadMore" /> : null}
    </PricingFrame>
  );
}
