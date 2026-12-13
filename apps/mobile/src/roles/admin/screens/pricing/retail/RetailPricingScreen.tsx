/**
 * Retail pricing (Market & Pricing phase 2B): the team design's
 * RetailPricingScreen (origin/tofhafarmfin-rbac) on Dev's structure, wired to
 * GET /retail-prices through useRetailPriceList.
 *
 * One shared screen for every admin role. The design had a Tohfa layout (list
 * with "Edit Retail Price" and an inline edit drawer) and a Farmer Admin
 * layout (view-only cards); the owner wants one view-only set for Tohfa,
 * Farmer Admin, Main WH and Sub WH, with every edit control gated only by
 * `can('pricing.retail_price.set')` (Super Admin only in rbac.json). There is
 * no role prop.
 *
 * Without pricing.retail_price.view (or without `can`) a neutral
 * not-available state is drawn and the list hook runs with enabled=false.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRetailPriceList } from '../../../api/pricingHooks';
import { useCropMasterList } from '../../../api/produceHooks';
import type { RetailPriceRowView } from '../../../api/pricingTypes';
import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { adminColors } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { queryViewState } from '../../warehouse/shared/queryViewState';
import { CropGradeCard, type CropGradeCardAction } from '../ceiling/CropGradeCard';
import { HorizontalSlidersIcon, SearchIcon } from './PricingIcons';
import { PricingScreenFrame } from './PricingScreenFrame';
import { RetailEditDrawer } from './RetailEditDrawer';
import { RetailFilterSheet } from './RetailFilterSheet';
import {
  ALL_GRADES,
  canReadCropPictures,
  filterRetailRows,
  groupRetailRowsByCrop,
  INITIAL_RETAIL_FILTERS,
  retailCropCardView,
  retailPricingAccess,
  toRetailListFilters,
  type RetailCropGroup,
  type RetailFilterValues,
} from './retailPricingLogic';
import { frameStyles as styles } from './pricingFrameStyles';

export interface RetailPricingScreenProps {
  onBack?: (() => void) | undefined;
  /** Permission check from /auth/me. Missing means nothing is permitted. */
  can?: Can | undefined;
  /** The caller's warehouse, for the query cache key only. */
  warehouseId?: string | undefined;
  /** A card's Details (or, for a reader, the card itself): open the markup breakdown for the crop's row. */
  onSelectBreakdown?: ((row: RetailPriceRowView) => void) | undefined;
  /** Edit Retail Price action (when provided for Super Admin, opens full-screen editor). */
  onEditRetailPrice?: ((row: RetailPriceRowView) => void) | undefined;
  /** Set / Add Retail Price action (when provided for Super Admin, opens create flow). */
  onCreateRetailPrice?: (() => void) | undefined;
}

export function RetailPricingScreen({
  onBack,
  can,
  warehouseId,
  onSelectBreakdown,
  onEditRetailPrice,
  onCreateRetailPrice,
}: RetailPricingScreenProps) {
  const access = retailPricingAccess(can);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<RetailFilterValues>(INITIAL_RETAIL_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const listFilters = useMemo(() => toRetailListFilters(filters), [filters]);
  const list = useRetailPriceList(warehouseId, listFilters, { enabled: access.canViewRetail });
  // GET /retail-prices sends no crop picture; the crop master is its only source, and only
  // admin.crop_taxonomy.manage may read it. Without it the card shows the crop's initial.
  const canSeePictures = access.canViewRetail && canReadCropPictures(can);
  const cropMaster = useCropMasterList({ enabled: canSeePictures });
  // A cached crop master is never used once the permission is gone.
  const cropItems = canSeePictures ? cropMaster.data?.items : undefined;
  const pictureByCrop = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const crop of cropItems ?? []) map.set(crop.id, crop.imageUrl ?? null);
    return map;
  }, [cropItems]);

  // Hardware back closes an open drawer before leaving the screen.
  const onHardwareBack = useCallback(() => {
    if (editingId === null) return false;
    setEditingId(null);
    return true;
  }, [editingId]);

  const frame = {
    title: t('pricingRetail.header.title'),
    subtitle: t('pricingRetail.header.subtitle'),
    onBack,
    testIdPrefix: 'pricingRetail',
  };

  if (!access.canViewRetail) {
    return (
      <PricingScreenFrame {...frame}>
        <AdminEmptyState title={t('pricingRetail.notAvailable.title')} subtitle={t('pricingRetail.notAvailable.subtitle')} />
      </PricingScreenFrame>
    );
  }

  const shown = filterRetailRows(list.items, search);
  // One card per crop with its Grade 1 / 2 / 3 strip (owner 2026-12-11: the ceiling list's card).
  const groups = groupRetailRowsByCrop(shown);
  const filtering = search.trim() !== '' || filters.grade !== ALL_GRADES || filters.categoryId !== undefined;
  const view = queryViewState({ isLoading: list.isLoading, error: list.error, itemCount: list.items.length });
  const onEdit = access.canEditRetail
    ? (row: RetailPriceRowView) => {
        if (onEditRetailPrice) onEditRetailPrice(row);
        else setEditingId((current) => (current === row.id ? null : row.id));
      }
    : undefined;

  // As on the ceiling card: the card (chevron) edits when the caller may, else opens Details.
  const cardPress = (group: RetailCropGroup): (() => void) | undefined => {
    if (onEdit) return () => onEdit(group.primaryRow);
    if (onSelectBreakdown) return () => onSelectBreakdown(group.primaryRow);
    return undefined;
  };

  // No History link: the API keeps no retail price history (GET /fair-prices/history is ceilings only).
  const cardActions = (group: RetailCropGroup): CropGradeCardAction[] => [
    ...(onSelectBreakdown
      ? [
          {
            key: 'details',
            label: t('pricingRetail.cropCard.details'),
            onPress: () => onSelectBreakdown(group.primaryRow),
            testID: `pricingRetail.cropCard.${group.cropId}.details`,
          },
        ]
      : []),
    ...(onEdit
      ? [
          {
            key: 'edit',
            label: t('pricingRetail.edit.button'),
            onPress: () => onEdit(group.primaryRow),
            testID: `pricingRetail.cropCard.${group.cropId}.edit`,
          },
        ]
      : []),
  ];

  return (
    <PricingScreenFrame
      {...frame}
      onHardwareBack={onHardwareBack}
      onRefresh={list.refresh}
      isRefreshing={list.isRefreshing}
      overlay={
        filterOpen ? (
          <RetailFilterSheet
            values={filters}
            onApply={(next) => {
              setFilters(next);
              setFilterOpen(false);
            }}
            onClose={() => setFilterOpen(false)}
          />
        ) : null
      }
    >
      <View style={styles.searchBarContainer}>
        <SearchIcon size={18} color={adminColors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder={t('pricingRetail.search.placeholder')}
          placeholderTextColor={adminColors.placeholder}
          value={search}
          onChangeText={setSearch}
          testID="pricingRetail.search"
        />
        <TouchableOpacity
          style={styles.searchFilterBtn}
          onPress={() => setFilterOpen(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('pricingRetail.filter.open')}
          testID="pricingRetail.filter"
        >
          <HorizontalSlidersIcon size={18} color={adminColors.brand} />
        </TouchableOpacity>
      </View>

      {access.canEditRetail && onCreateRetailPrice !== undefined ? (
        <TouchableOpacity
          style={styles.createActionBtn}
          onPress={onCreateRetailPrice}
          activeOpacity={0.8}
          accessibilityRole="button"
          testID="pricingRetail.create"
        >
          <Text style={styles.createActionBtnText}>{t('pricingRetail.create.button')}</Text>
        </TouchableOpacity>
      ) : null}

      {view === 'loading' ? <AdminLoadingState /> : null}
      {view === 'error' ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
      {view === 'empty' ? <AdminEmptyState title={t(filtering ? 'pricingRetail.empty.filtered' : 'pricingRetail.empty.title')} /> : null}
      {view === 'ready' ? (
        <View>
          <Text style={styles.recordCountText}>{t('pricingRetail.list.count', { count: shown.length })}</Text>
          {shown.length === 0 ? <AdminEmptyState title={t('pricingRetail.empty.filtered')} /> : null}
          {groups.map((group) => {
            const card = retailCropCardView(group, access);
            return (
              <View key={group.cropId}>
                <CropGradeCard
                  testID={`pricingRetail.cropCard.${group.cropId}`}
                  cropName={group.cropName}
                  categoryName={group.categoryName}
                  imageUrl={pictureByCrop.get(group.cropId)}
                  dateLine={card.dateLine}
                  cells={card.cells}
                  badge={
                    card.badge === null
                      ? null
                      : {
                          label: t(card.badge === 'above' ? 'pricingRetail.badge.above' : 'pricingRetail.badge.within'),
                          tone: card.badge === 'above' ? 'danger' : 'weekly',
                        }
                  }
                  onPress={cardPress(group)}
                  actions={cardActions(group)}
                />
                {access.canEditRetail && editingId === group.primaryRow.id ? (
                  <RetailEditDrawer row={group.primaryRow} ceiling={access.canViewCeiling ? group.primaryRow.ceilingPrice : null} />
                ) : null}
              </View>
            );
          })}
          {list.hasMore ? (
            <TouchableOpacity style={styles.loadMore} onPress={list.loadMore} accessibilityRole="button" testID="pricingRetail.loadMore">
              <Text style={styles.linkText}>{t('pricingRetail.loadMore')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </PricingScreenFrame>
  );
}
