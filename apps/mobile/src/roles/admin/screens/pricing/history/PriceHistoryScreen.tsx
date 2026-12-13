/**
 * Price history & counter-offers (Market & Pricing, phase 2A): the team
 * design's PriceHistoryScreen (Tohfa layout) on Dev's structure, wired to
 * GET /fair-prices/history through useFairPriceHistory.
 *
 * The API keeps history per crop only (cropId is required; there is no
 * cross-crop list). So the screen needs a `crop`, handed over by a ceiling
 * row's History action. Opened without one (the existing host mounts), it
 * shows a neutral "pick a crop" state and never mounts the history hook; the
 * old itemName / category / currentPrice props are accepted and ignored
 * (they were fixture values, never a crop id).
 *
 * Access is by permission code only, fail-closed: no `can`, or no
 * pricing.fair_price.view, draws the not-available state with no request.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFairPriceList } from '../../../api/pricingHooks';
import { useCatalogCategories, useCropMasterList } from '../../../api/produceHooks';
import { t } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { offeredCategories } from '../../produce/cropFormLogic';
import { AdminEmptyState } from '../../warehouse/shared/AsyncStates';
import { PricingFrame } from '../ceiling/PricingFrame';
import {
  cropGradeTitle,
  pricingAccess,
  toCropSelection,
  type PricingCropSelection,
} from '../ceiling/pricingLogic';
import { styles } from '../ceiling/pricingStyles';
import { CounterOffersSection } from './HistoryCards';
import { LiveHistoryList } from './LiveHistoryList';

export interface PriceHistoryScreenProps {
  onBack?: (() => void) | undefined;
  /** Permission check from /auth/me. Missing means nothing is permitted. */
  can?: Can | undefined;
  /** The caller's warehouse, for the query cache key only. */
  warehouseId?: string | undefined;
  /** The crop (and grade) whose ceiling history to show; from FairPriceCeilingScreen's onNavigateToHistory. */
  crop?: PricingCropSelection | undefined;
  /** Legacy (Dev host mounts): accepted, ignored. */
  itemName?: string | undefined;
  /** Legacy: accepted, ignored. */
  category?: string | undefined;
  /** Legacy: accepted, ignored. */
  currentPrice?: number | undefined;
}

export function PriceHistoryScreen({ onBack, can, warehouseId, crop }: PriceHistoryScreenProps) {
  const access = pricingAccess(can);
  const canManageCrops = can !== undefined && can('admin.crop_taxonomy.manage');
  const [searchText, setSearchText] = useState('');
  const [pickedCrop, setPickedCrop] = useState<PricingCropSelection | undefined>(crop);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const activeCrop = crop ?? pickedCrop;
  const pickerOpen = access.canViewFair && activeCrop === undefined;
  const list = useFairPriceList(warehouseId, {}, { enabled: pickerOpen });
  const categoriesQuery = useCatalogCategories({ enabled: pickerOpen });
  const cropMaster = useCropMasterList({ enabled: pickerOpen && canManageCrops });

  // The picker lists crops from the fair-price rows; only Super Admin / Tohfa Admin may read the
  // crop master, so for every other role these rows are the whole list. Load every page, not the
  // first one. loadMore is a no-op while a page is in flight; the next page re-runs this.
  const { hasMore, loadMore, error: listError } = list;
  const loadedCount = list.items.length;
  useEffect(() => {
    if (pickerOpen && hasMore && !listError) loadMore();
    // loadMore is a new function each render; the page count is what moves this on.
  }, [pickerOpen, hasMore, listError, loadedCount]);

  const categoryChoices = useMemo(
    () => offeredCategories(categoriesQuery.data?.items),
    [categoriesQuery.data?.items],
  );
  const categoryNameById = useMemo(
    () => new Map(categoryChoices.map((c) => [c.id, c.name])),
    [categoryChoices],
  );

  const cropChoices = useMemo(() => {
    const seen = new Map<string, PricingCropSelection & { categoryId: string | null; categoryName: string | null }>();
    const representedCropIds = new Set<string>();
    for (const row of list.items) {
      representedCropIds.add(row.cropId);
      const key = `${row.cropId}:${row.grade}`;
      if (!seen.has(key)) {
        seen.set(key, {
          ...toCropSelection(row),
          categoryId: row.category?.id ?? null,
          categoryName: row.category?.name ?? null,
        });
      }
    }
    for (const cm of cropMaster.data?.items ?? []) {
      if (!cm.isActive || representedCropIds.has(cm.id)) continue;
      const defaultGrade = cm.supportedGrades && cm.supportedGrades.length > 0 ? cm.supportedGrades[0]! : 'GRADE_1';
      seen.set(`${cm.id}:${defaultGrade}`, {
        cropId: cm.id,
        cropName: cm.name,
        grade: defaultGrade,
        categoryId: cm.categoryId,
        categoryName: categoryNameById.get(cm.categoryId) ?? null,
      });
    }
    return Array.from(seen.values());
  }, [list.items, cropMaster.data?.items, categoryNameById]);

  const filteredChoices = useMemo(
    () => (categoryFilter === 'ALL' ? cropChoices : cropChoices.filter((c) => c.categoryId === categoryFilter)),
    [cropChoices, categoryFilter],
  );

  const frame = {
    title: t('pricingCeiling.history.title'),
    subtitle: t('pricingCeiling.history.subtitle'),
    onBack: () => {
      if (crop === undefined && pickedCrop !== undefined) setPickedCrop(undefined);
      else onBack?.();
    },
  };

  if (!access.canViewFair) {
    return (
      <PricingFrame {...frame}>
        <AdminEmptyState title={t('pricingCeiling.notAvailable.title')} subtitle={t('pricingCeiling.notAvailable.subtitle')} />
      </PricingFrame>
    );
  }

  if (activeCrop === undefined) {
    return (
      <PricingFrame {...frame}>
        <CounterOffersSection />
        {cropChoices.length > 0 ? (
          <View style={styles.sectionSpacer}>
            {categoryChoices.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.historyCategoryRow}>
                <TouchableOpacity
                  style={[styles.historyCategoryChip, categoryFilter === 'ALL' && styles.historyCategoryChipActive]}
                  onPress={() => setCategoryFilter('ALL')}
                  testID="pricingHistory.categoryChip.ALL"
                >
                  <Text style={[styles.historyCategoryChipText, categoryFilter === 'ALL' && styles.historyCategoryChipTextActive]}>
                    {t('pricingCeiling.filter.all')}
                  </Text>
                </TouchableOpacity>
                {categoryChoices.map((cat) => {
                  const chosen = categoryFilter === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.historyCategoryChip, chosen && styles.historyCategoryChipActive]}
                      onPress={() => setCategoryFilter(cat.id)}
                      testID={`pricingHistory.categoryChip.${cat.id}`}
                    >
                      <Text style={[styles.historyCategoryChipText, chosen && styles.historyCategoryChipTextActive]}>
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
            {filteredChoices.map((choice) => (
              <TouchableOpacity
                key={`${choice.cropId}:${choice.grade}`}
                style={styles.saCropCard}
                onPress={() => setPickedCrop(choice)}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID={`pricingHistory.pickCrop.${choice.cropId}`}
              >
                <Text style={styles.saCropTitle}>{cropGradeTitle(choice.cropName, choice.grade)}</Text>
                {choice.categoryName ? <Text style={styles.saCropCategoryText}>{choice.categoryName}</Text> : null}
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <View style={styles.sectionSpacer}>
            <AdminEmptyState title={t('pricingCeiling.history.pickCrop.title')} subtitle={t('pricingCeiling.history.pickCrop.subtitle')} />
          </View>
        )}
      </PricingFrame>
    );
  }

  return (
    <LiveHistoryList
      frame={frame}
      warehouseId={warehouseId}
      crop={activeCrop}
      searchText={searchText}
      onSearchTextChange={setSearchText}
    />
  );
}
