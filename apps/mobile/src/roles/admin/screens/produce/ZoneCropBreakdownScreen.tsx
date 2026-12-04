import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  OverviewCardsGrid,
  OverviewDashboardCard,
} from '../../components/OverviewDashboardCard';
import {
  BackArrowIcon,
  FilterSlidersIcon,
  Grid4Icon,
} from './produceIcons';
import { useCatalogCategories, useProduceRecordList } from '../../api/produceHooks';
import type { ProduceRecordSummaryDto } from '../../api/w5ProduceRecords';
import type { Can } from '../../permissions/can';
import { formatAdminDay } from '../../utils/datetime';
import { t } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { todayInIndia } from '../../api/pricingMappers';
import { countText } from './produceLogic';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

export interface ZoneCropBreakdownScreenProps {
  can: Can;
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
  onBack: () => void;
  onOpenFilters: () => void;
  onSelectCropRecord: (recordId: string, record: ProduceRecordSummaryDto) => void;
}

const OPEN_STATUSES = ['GROWING', 'PLANNED'] as const;
const STAGE_SEGMENTS = [0, 1, 2, 3, 4, 5, 6] as const;

/**
 * Zone & Crop Breakdown. The crop records are GET /admin/produce/records
 * (open records: GROWING, PLANNED; produce.calendar.view_consolidated). The
 * four headline figures have no server aggregate, so they are dashed, and the
 * list carries no growth stage, so the 7-segment stage bar is drawn empty
 * rather than at an invented stage.
 */
export function ZoneCropBreakdownScreen({
  can,
  farmerId,
  zoneId,
  cropId,
  onBack,
  onOpenFilters,
  onSelectCropRecord,
}: ZoneCropBreakdownScreenProps): React.JSX.Element {
  const canView = can('produce.calendar.view_consolidated');
  // Real catalog categories. The records endpoint takes no category filter and a record summary
  // carries no category, so the chips are display-only toggles (they do not narrow the list).
  const categories = useCatalogCategories({ enabled: canView });
  const categoryItems = categories.data?.items ?? [];
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const activeCategoryId = selectedCategoryId ?? categoryItems[0]?.id ?? null;
  const [selectedSubCategory, setSelectedSubCategory] = useState('Vegetables');
  const records = useProduceRecordList({ statuses: OPEN_STATUSES, farmerId, zoneId, cropId }, { enabled: canView });
  const firstZone = records.items.find((r) => r.zone !== null)?.zone ?? null;
  // The zone panel lists the farms of the first zone among the loaded records (names only; the
  // design's soil / sun / irrigation line is per plot and not on a record summary).
  const zoneFarms = useMemo(() => {
    if (firstZone === null) return [];
    const seen = new Map<string, string>();
    for (const r of records.items) if (r.zone?.id === firstZone.id) seen.set(r.farm.id, r.farm.name);
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [records.items, firstZone]);

  const kpis = useMemo(() => {
    const items = records.items;
    if (items.length === 0) return null;
    const farmIds = new Set(items.map((r) => r.farm.id));
    const zoneIds = new Set(items.filter((r) => r.zone !== null).map((r) => r.zone!.id));
    const growingCropIds = new Set(items.filter((r) => r.status === 'GROWING').map((r) => r.crop.id));
    const todayIso = todayInIndia();
    const d = new Date(todayIso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 30);
    const thirtyDayIso = d.toISOString().slice(0, 10);
    const harvestIn30 = items.filter(
      (r) => r.expectedHarvestOn !== null && r.expectedHarvestOn >= todayIso && r.expectedHarvestOn <= thirtyDayIso,
    ).length;
    return { farms: farmIds.size, zones: zoneIds.size, growingCrops: growingCropIds.size, harvestIn30 };
  }, [records.items]);

  const day = (iso: string | null) => (iso === null ? ADMIN_NO_VALUE : formatAdminDay(iso) || ADMIN_NO_VALUE);

  const renderRecords = () => {
    if (!canView) return <AdminEmptyState title={t('wiringFarmers.produce.notLoaded')} />;
    if (records.isLoading) return <AdminLoadingState />;
    if (records.error) return <AdminErrorState error={records.error} onRetry={records.refresh} />;
    if (records.items.length === 0) return <AdminEmptyState title={t('wiringFarmers.produce.breakdown.empty')} />;
    return records.items.map((r) => (
      <TouchableOpacity
        key={r.id}
        style={styles.cropRecordCard}
        onPress={() => onSelectCropRecord(r.id, r)}
        activeOpacity={0.8}
        accessibilityRole="button"
      >
        <View style={styles.cropRecordTopRow}>
          <Text style={styles.cropRecordName}>
            {t('wiringFarmers.produce.breakdown.cardTitle', { crop: r.crop.name, farm: r.farm.name })}
          </Text>
          <View style={styles.growingBadge}>
            <Text style={styles.growingBadgeText}>{t(`wiringFarmers.produce.status.${r.status}`)}</Text>
          </View>
        </View>
        <Text style={styles.cropRecordSub}>
          {t('wiringFarmers.produce.breakdown.cardSub', {
            zone: r.zone?.name ?? ADMIN_NO_VALUE,
            plot: r.plot.name,
            planted: day(r.plantedOn),
            stage: ADMIN_NO_VALUE,
          })}
        </Text>

        {/* 7-Segment stage bar: the list sends no stage, so no segment is filled. */}
        <View style={styles.progressBarRow}>
          {STAGE_SEGMENTS.map((i) => (
            <View key={i} style={[styles.progressSegment, styles.segmentGray]} />
          ))}
        </View>

        <Text style={styles.cropRecordHarvest}>
          {t('wiringFarmers.produce.breakdown.expectedHarvest', { date: day(r.expectedHarvestOn) })}
        </Text>
      </TouchableOpacity>
    ));
  };

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.headerBanner}>
        <View style={styles.headerTopRowBetween}>
          <View style={styles.headerTitleWrap}>
            <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backBtnTouch} accessibilityRole="button">
              <BackArrowIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
            <Grid4Icon size={20} color={adminColors.onBrand} />
            <Text style={styles.headerTitle}>Zone & Crop Breakdown</Text>
          </View>

          <TouchableOpacity style={styles.headerRightIconTouch} onPress={onOpenFilters} activeOpacity={0.8} accessibilityRole="button">
            <FilterSlidersIcon size={20} color={adminColors.onBrand} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* 2x2 Metric Cards Grid: no server aggregate exists for any of the four. */}
        <OverviewCardsGrid style={{ marginBottom: adminSpacing.sm }}>
          <OverviewDashboardCard
            value={countText(kpis?.farms ?? null)}
            title="Farms with crop records"
            icon="orders"
            titlePosition="bottom"
          />
          <OverviewDashboardCard
            value={countText(kpis?.zones ?? null)}
            title="Zones with active plans"
            icon="inventory"
            titlePosition="bottom"
          />
          <OverviewDashboardCard
            value={countText(kpis?.growingCrops ?? null)}
            title="Crops in growth stages"
            icon="receiving"
            titlePosition="bottom"
          />
          <OverviewDashboardCard
            value={countText(kpis?.harvestIn30 ?? null)}
            subtitle={t('wiringFarmers.produce.breakdown.excluded', { count: ADMIN_NO_VALUE })}
            title="Expected harvests in 30 days"
            icon="box"
            titlePosition="bottom"
          />
        </OverviewCardsGrid>

        {/* Footnote: the exclusion count has no source. */}
        <Text style={styles.breakdownFootnote}>
          {t('wiringFarmers.produce.breakdown.footnote', { count: ADMIN_NO_VALUE })}
        </Text>

        {/* ─── Crops category Section ─── */}
        <Text style={styles.breakdownSectionHeader}>Crops category</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScrollRow}>
          {categoryItems.map((cat) => {
            const isSelected = activeCategoryId === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.categoryChip, isSelected && styles.categoryChipActive]}
                onPress={() => setSelectedCategoryId(cat.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Category Row 2 */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScrollRow}>
          {['Vegetables', 'Fruits', 'Spices & Condiments'].map((sub) => {
            const isSelected = selectedSubCategory === sub;
            return (
              <TouchableOpacity
                key={sub}
                style={[styles.categoryChip, isSelected && styles.categoryChipActive]}
                onPress={() => setSelectedSubCategory(sub)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                  {sub}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ─── Zone panel Section ─── */}
        <Text style={styles.breakdownSectionHeader}>
          {t('wiringFarmers.produce.breakdown.zonePanel', { zone: firstZone?.name ?? ADMIN_NO_VALUE })}
        </Text>

        <View style={styles.zonePanelCard}>
          {zoneFarms.map((farm, idx) => (
            <React.Fragment key={farm.id}>
              {idx > 0 && <View style={styles.zonePanelDivider} />}
              <View style={styles.zonePanelRow}>
                <Text style={styles.zonePanelFarm}>{farm.name}</Text>
                <Text style={styles.zonePanelDetail}>{ADMIN_NO_VALUE}</Text>
              </View>
            </React.Fragment>
          ))}
          {zoneFarms.length === 0 && (
            <View style={styles.zonePanelRow}>
              <Text style={styles.zonePanelFarm}>{ADMIN_NO_VALUE}</Text>
              <Text style={styles.zonePanelDetail}>{ADMIN_NO_VALUE}</Text>
            </View>
          )}
        </View>

        {/* ─── Crop records Section ─── */}
        <Text style={styles.breakdownSectionHeader}>Crop records</Text>

        {renderRecords()}

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
  },
  headerTopRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  backBtnTouch: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
  },
  headerTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: adminColors.onBrand,
  },
  headerRightIconTouch: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  breakdownFootnote: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 18,
    color: adminColors.muted,
    marginVertical: adminSpacing.sm,
  },
  breakdownSectionHeader: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  chipScrollRow: {
    flexDirection: 'row',
    marginBottom: adminSpacing.sm,
  },
  categoryChip: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginRight: 8,
  },
  categoryChipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  categoryChipText: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: adminColors.ink,
  },
  categoryChipTextActive: {
    color: adminColors.onBrand,
    fontWeight: '800',
  },
  zonePanelCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  zonePanelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  zonePanelFarm: {
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: adminColors.muted,
  },
  zonePanelDetail: {
    ...adminType.rowTitle,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '800',
    color: adminColors.ink,
  },
  zonePanelDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    marginVertical: 8,
  },
  cropRecordCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  cropRecordTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.xs,
  },
  cropRecordName: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
    flex: 1,
    paddingRight: adminSpacing.sm,
  },
  growingBadge: {
    backgroundColor: adminColors.success.bg,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  growingBadgeText: {
    ...adminType.caption,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '700',
    color: adminColors.success.text,
  },
  cropRecordSub: {
    ...adminType.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: adminColors.muted,
    marginTop: 4,
  },
  progressBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 10,
    marginBottom: 8,
  },
  progressSegment: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  segmentGreen: {
    backgroundColor: adminColors.success.text,
  },
  segmentOrange: {
    backgroundColor: adminColors.brand,
  },
  segmentGray: {
    backgroundColor: adminColors.border,
  },
  cropRecordHarvest: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
    color: adminColors.muted,
  },
});
