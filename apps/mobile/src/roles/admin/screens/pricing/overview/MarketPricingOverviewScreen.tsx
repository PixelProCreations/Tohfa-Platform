import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../../theme';
import { useFairPriceList, useRetailPriceList } from '../../../api/pricingHooks';
import type { RetailPriceRowView } from '../../../api/pricingTypes';
import { t } from '../../../i18n';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { queryViewState } from '../../warehouse/shared/queryViewState';
import type { Can } from '../../../permissions/can';
import { PricingFilterSheet } from '../ceiling/PricingFilterSheet';
import { BackArrowIcon, SearchIcon } from '../ceiling/PricingIcons';
import { INITIAL_CEILING_FILTERS, toFairListFilters, type CeilingFilterState } from '../ceiling/pricingLogic';
import { toPricingRecords } from './overviewRecords';

// ─── SVG Icons ───────────────────────────────────────────────────────────────
// BackArrowIcon and SearchIcon come from the shared pricing icons; the filter glyph here differs from the shared ones, so it stays inline.

function HorizontalFilterIcon({ size = 18, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Top slider bar with vertical pip */}
      <Line x1="3.5" y1="8" x2="20.5" y2="8" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
      <Line x1="16" y1="4.5" x2="16" y2="11.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
      {/* Bottom slider bar with vertical pip */}
      <Line x1="3.5" y1="16" x2="20.5" y2="16" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
      <Line x1="8" y1="12.5" x2="8" y2="19.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PricingRecordItem {
  id: string;
  product: string;
  grade: string;
  category: string;
  badge: 'Compliant' | 'Action required' | 'No retail price' | 'Over ceiling';
  ceiling: string;
  retailPrice: string;
  difference: string;
  updatedAt: string;
  farmerPurchasePrice?: string;
  pricingUnit?: string;
  /** The retail price in force for this crop and grade, when there is one (lets the edit screen write it). */
  retailRow?: RetailPriceRowView;
}

// ─── Component Props ──────────────────────────────────────────────────────────

/** Fixture badge values are data keys; the label shown comes from the catalogue. */
function badgeLabel(badge: PricingRecordItem['badge']): string {
  switch (badge) {
    case 'Compliant':
      return t('pricingOverview.badge.compliant');
    case 'Action required':
      return t('pricingOverview.badge.actionRequired');
    case 'Over ceiling':
      return t('pricingOverview.badge.overCeiling');
    case 'No retail price':
    default:
      return t('pricingOverview.badge.noRetailPrice');
  }
}

export interface MarketPricingOverviewScreenProps {
  /** Permission check from /auth/me. Missing hides Edit Retail Price (fail closed). */
  can?: Can | undefined;
  onBack: () => void;
  onEditRetailPrice: (item: PricingRecordItem) => void;
  onViewBreakdown: (item: PricingRecordItem) => void;
  /** Overrides the live data (tests, previews). Nothing is fetched when given. */
  records?: PricingRecordItem[];
  /** The caller's warehouse, for query cache keys only; scoping is server-side. */
  warehouseId?: string | undefined;
}

export function MarketPricingOverviewScreen({
  can,
  onBack,
  onEditRetailPrice,
  onViewBreakdown,
  records: recordsOverride,
  warehouseId,
}: MarketPricingOverviewScreenProps) {
  const live = recordsOverride === undefined;
  const canSetRetail = can?.('pricing.retail_price.set') === true;
  // One card per ceiling, so the filter narrows the ceiling list; the retail list is only joined on.
  const [filters, setFilters] = useState<CeilingFilterState>(INITIAL_CEILING_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const listFilters = useMemo(() => toFairListFilters(filters), [filters]);
  const isFiltered = Object.keys(listFilters).length > 0;
  const ceilings = useFairPriceList(warehouseId, listFilters, { enabled: live });
  const retail = useRetailPriceList(warehouseId, {}, { enabled: live });

  // The card count and the retail join are only right once every page is in, so keep paging.
  const { hasMore: ceilingsHaveMore, isLoading: ceilingsLoading, loadMore: loadMoreCeilings } = ceilings;
  const { hasMore: retailHasMore, isLoading: retailLoading, loadMore: loadMoreRetail } = retail;
  useEffect(() => {
    if (live && ceilingsHaveMore && !ceilingsLoading) loadMoreCeilings();
  }, [live, ceilingsHaveMore, ceilingsLoading, loadMoreCeilings, ceilings.items.length]);
  useEffect(() => {
    if (live && retailHasMore && !retailLoading) loadMoreRetail();
  }, [live, retailHasMore, retailLoading, loadMoreRetail, retail.items.length]);

  const liveRecords = useMemo(() => toPricingRecords(ceilings.items, retail.items), [ceilings.items, retail.items]);
  const records = recordsOverride ?? liveRecords;
  const loadError = ceilings.error ?? retail.error;
  const view = live
    ? queryViewState({ isLoading: ceilings.isLoading || retail.isLoading, error: loadError, itemCount: records.length })
    : 'ready';
  const retryLoad = () => {
    ceilings.refresh();
    retail.refresh();
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRecordForDetails, setSelectedRecordForDetails] = useState<PricingRecordItem | null>(null);

  const filteredRecords = records.filter((item) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.product.toLowerCase().includes(q) ||
      item.grade.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const getBadgeStyle = (badge: PricingRecordItem['badge']) => {
    switch (badge) {
      case 'Compliant':
        return {
          pill: styles.badgeCompliant,
          text: styles.badgeTextCompliant,
        };
      case 'Action required':
      case 'Over ceiling':
        return {
          pill: styles.badgeActionRequired,
          text: styles.badgeTextActionRequired,
        };
      case 'No retail price':
      default:
        return {
          pill: styles.badgeNoRetail,
          text: styles.badgeTextNoRetail,
        };
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ── Header Banner Matching Image 2 & 3 ── */}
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
            {t('pricingOverview.header.title')}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {view === 'loading' ? <AdminLoadingState /> : null}
        {view === 'error' ? <AdminErrorState error={loadError} onRetry={retryLoad} /> : null}
        {view === 'empty' ? <AdminEmptyState title={t('pricingRetail.overview.empty.title')} subtitle={t('pricingRetail.overview.empty.subtitle')} /> : null}

        {/* A filter that matches nothing keeps the bar, or it could never be cleared. */}
        {view === 'ready' || (view === 'empty' && isFiltered) ? (
          <>
        {/* ── Search Bar with Filter Icon Matching Image 2 & 3 ── */}
        <View style={styles.searchBarContainer}>
          <SearchIcon />
          <TextInput
            style={styles.searchInput}
            placeholder={t('pricingOverview.search.placeholder')}
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={styles.filterBtn}
            onPress={() => setFilterOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('pricingOverview.a11y.filter')}
            testID="pricingOverview.filter"
          >
            <HorizontalFilterIcon />
          </TouchableOpacity>
        </View>

        {/* ── Subtitle Count ── */}
        <Text style={styles.countSubtitle}>
          {t('pricingOverview.list.count', { shown: filteredRecords.length, total: records.length })}
        </Text>

        {/* ── Pricing Records List ── */}
        <View style={styles.recordsList}>
          {filteredRecords.map((item) => {
            const badgeStyle = getBadgeStyle(item.badge);
            return (
              <View key={item.id} style={styles.pricingCard}>
                {/* Header Row */}
                <View style={styles.cardTopRow}>
                  <Text style={styles.cardTitle}>
                    {t('pricingOverview.card.title', { product: item.product, grade: item.grade })}
                  </Text>
                  <View style={[styles.badgePill, badgeStyle.pill]}>
                    <Text style={[styles.badgeText, badgeStyle.text]}>
                      {badgeLabel(item.badge)}
                    </Text>
                  </View>
                </View>

                {/* Category */}
                <Text style={styles.cardCategoryText}>{item.category}</Text>

                {/* Ceiling & Retail */}
                <Text style={styles.cardDetailsText}>
                  {t('pricingOverview.card.ceilingRetail', { ceiling: item.ceiling, retail: item.retailPrice })}
                </Text>

                {/* Difference */}
                <Text style={styles.cardDetailsText}>{item.difference}</Text>

                {/* Updated At */}
                <Text style={styles.cardUpdatedText}>
                  {t('pricingOverview.card.updated', { date: item.updatedAt })}
                </Text>

                {/* 3 Action Buttons Row Matching Image 2 & 3 */}
                <View style={styles.cardActionsRow}>
                  <TouchableOpacity
                    onPress={() => setSelectedRecordForDetails(item)}
                    activeOpacity={0.7}
                    style={styles.actionBtn}
                  >
                    <Text style={styles.actionBtnText}>{t('pricingOverview.action.viewDetails')}</Text>
                  </TouchableOpacity>

                  {canSetRetail ? (
                    <TouchableOpacity
                      testID={`pricingOverview.edit.${item.id}`}
                      onPress={() => onEditRetailPrice(item)}
                      activeOpacity={0.7}
                      style={styles.actionBtn}
                    >
                      <Text style={styles.actionBtnText}>{t('pricingOverview.action.editRetailPrice')}</Text>
                    </TouchableOpacity>
                  ) : null}

                  <TouchableOpacity
                    testID={`pricingOverview.breakdown.${item.id}`}
                    onPress={() => onViewBreakdown(item)}
                    activeOpacity={0.7}
                    style={styles.actionBtn}
                  >
                    <Text style={styles.actionBtnText}>{t('pricingOverview.action.viewBreakdown')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </View>
          </>
        ) : null}
      </ScrollView>

      {filterOpen ? (
        <PricingFilterSheet
          visible
          applied={filters}
          showDate={false}
          unavailableFields={[]}
          onApply={(next) => {
            setFilters(next);
            setFilterOpen(false);
          }}
          onReset={() => {
            setFilters(INITIAL_CEILING_FILTERS);
            setFilterOpen(false);
          }}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}

      {/* ════════════════════════════════════════════════════════════════════════
          PRICING DETAILS BOTTOM SHEET MODAL Matching Image 3 Right
         ════════════════════════════════════════════════════════════════════════ */}
      <Modal
        visible={selectedRecordForDetails !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedRecordForDetails(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setSelectedRecordForDetails(null)}
          />

          <View style={styles.modalSheet}>
            {/* Modal Title */}
            <Text style={styles.modalTitle}>{t('pricingOverview.details.title')}</Text>

            {/* Details Table Card */}
            {selectedRecordForDetails && (
              <View style={styles.detailsCard}>
                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.product')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.product}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.category')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.category}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.grade')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.grade}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.ceiling')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.ceiling}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.retailPrice')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.retailPrice}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.status')}</Text>
                  <Text style={styles.detailsValue}>{badgeLabel(selectedRecordForDetails.badge)}</Text>
                </View>
                <View style={styles.tableDivider} />

                <View style={styles.detailsRow}>
                  <Text style={styles.detailsLabel}>{t('pricingOverview.details.lastUpdated')}</Text>
                  <Text style={styles.detailsValue}>{selectedRecordForDetails.updatedAt}</Text>
                </View>
              </View>
            )}

            {/* Close Button */}
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setSelectedRecordForDetails(null)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalCloseBtnText}>{t('pricingOverview.details.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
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

  // Search Bar
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 8,
    ...adminShadow.sm,
  },
  searchInput: {
    ...adminType.readableBody,
    color: adminColors.ink,
    flex: 1,
    marginLeft: adminSpacing.sm,
    paddingVertical: 0,
  },
  filterBtn: {
    padding: adminSpacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countSubtitle: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginBottom: adminSpacing.md,
    marginLeft: adminSpacing.xs / 2,
  },

  // Records List
  recordsList: {
    rowGap: 12,
  },
  pricingCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  cardTitle: {
    ...adminType.readableValue,
    fontWeight: '800',
    color: adminColors.ink,
  },
  cardCategoryText: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginBottom: adminSpacing.xs,
  },
  cardDetailsText: {
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  cardUpdatedText: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginTop: adminSpacing.xs,
    marginBottom: adminSpacing.smMd,
  },

  // Badges
  badgePill: {
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs / 2,
    borderRadius: adminRadius.full,
    borderWidth: 1,
  },
  badgeText: {
    ...adminType.readableLabel,
  },
  badgeCompliant: {
    backgroundColor: adminColors.success.bg,
    borderColor: adminColors.success.text,
  },
  badgeTextCompliant: {
    color: adminColors.success.text,
  },
  badgeActionRequired: {
    backgroundColor: adminColors.danger.bg,
    borderColor: adminColors.danger.text,
  },
  badgeTextActionRequired: {
    color: adminColors.danger.text,
  },
  badgeNoRetail: {
    backgroundColor: adminColors.warning.bg,
    borderColor: adminColors.warning.text,
  },
  badgeTextNoRetail: {
    color: adminColors.warning.text,
  },

  // 3 Action Buttons Row
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
  },
  actionBtn: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  actionBtnText: {
    ...adminType.readableLabel,
    fontWeight: '800',
    color: adminColors.brandDeep,
  },

  // Modal
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: adminOverlay.scrim,
  },
  modalBackdrop: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.xl,
    maxHeight: '85%',
  },
  modalTitle: {
    ...adminType.title,
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },
  detailsCard: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    backgroundColor: adminColors.card,
    marginBottom: adminSpacing.lg,
  },
  detailsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: adminSpacing.sm,
  },
  detailsLabel: {
    ...adminType.readableMeta,
    color: adminColors.muted,
  },
  detailsValue: {
    ...adminType.readableValue,
    fontWeight: '700',
    color: adminColors.ink,
  },
  tableDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    opacity: 0.5,
  },
  modalCloseBtn: {
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtnText: {
    ...adminType.readableValue,
    fontWeight: '700',
    color: adminColors.ink,
  },
});
