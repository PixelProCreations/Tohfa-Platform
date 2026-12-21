import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { EmptyState, ErrorState, Skeleton, ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, typography } from '../../../theme';
import type { DiaryPlot } from '../../../api/farmDiary';
import { listAllHarvestedFarmCrops } from '../../../api/crops';
import {
  ACTIVE_CROP_STATUSES,
  cropDisplayTitle,
  loadFarmCropEntries,
  sortHarvestedNewestFirst,
  toHarvestedCropData,
  type CropItem,
  type FarmCropEntry,
  type HarvestedCropData,
} from './cropItems';
import { CropThumb } from './CropThumb';

// `CropItem` moved to ./cropItems (it is now built from real farm_crops rows);
// re-exported here so the many screens that import the type from this file
// keep compiling unchanged.
export type { CropItem } from './cropItems';

/**
 * Width of the "Harvest soon" filter bucket. Purely a presentational grouping
 * on this screen (the same window the original design used), not a business
 * rule -- nothing is enforced or charged against it.
 */
const HARVEST_SOON_WINDOW_DAYS = 30;

// ─────────────────────────────────────────────
// Inline Vector Icons (strictly no emoji, no raw hex)
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDownIcon({ size = 16, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 9l6 6 6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronRightIcon({ size = 18, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 18l6-6-6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ClockMiniIcon({ size = 13, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Path
        d="M12 7v5l3 2"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CalendarMiniIcon({ size = 13, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="3" stroke={color} strokeWidth="2" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Rect x="7" y="14" width="3" height="3" rx="0.5" fill={color} />
      <Rect x="14" y="14" width="3" height="3" rx="0.5" fill={color} />
    </Svg>
  );
}

function PlusIcon({ size = 18, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="12" y1="5" x2="12" y2="19" stroke={color} strokeWidth="2.8" strokeLinecap="round" />
      <Line x1="5" y1="12" x2="19" y2="12" stroke={color} strokeWidth="2.8" strokeLinecap="round" />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Crop picture
// ─────────────────────────────────────────────

/**
 * The crop type's own picture (BR-263) on a neutral tile. A crop with no picture,
 * or one whose signed URL fails to load, leaves the tile empty: no bundled stock
 * photo and no drawn stand-in for the crop (owner 2026-12-15).
 */
function CropThumbnail({ name, imageUrl }: { name: string; imageUrl: string | null | undefined }) {
  return (
    <View style={styles.thumbnailImgWrapper}>
      <CropThumb uri={imageUrl} label={name} fallback={null} />
    </View>
  );
}

// ─────────────────────────────────────────────
// Filters
// ─────────────────────────────────────────────

/** `'all'` or a real plot id. */
type ZoneFilter = string;
const ALL_ZONES: ZoneFilter = 'all';

/**
 * 'any' / 'ready' / 'harvestSoon' filter the ACTIVE (PLANNED + GROWING) crops.
 * 'harvested' swaps the list for the farmer's HARVESTED crops instead, so a
 * finished crop can be found and reopened from this screen too.
 */
type StatusFilter = 'any' | 'ready' | 'harvestSoon' | 'harvested';
const STATUS_FILTERS: StatusFilter[] = ['any', 'ready', 'harvestSoon', 'harvested'];

function statusFilterLabel(filter: StatusFilter): string {
  switch (filter) {
    case 'any':
      return t('farmer.crops.calendar.statusAny');
    case 'ready':
      return t('farmer.crops.calendar.statusReady');
    case 'harvestSoon':
      return t('farmer.crops.calendar.statusHarvestSoon');
    case 'harvested':
      return t('farmer.crops.status.harvested');
  }
}

/** A harvested crop card plus the plot it is on, so the zone filter can use the real plot id. */
interface HarvestedEntry {
  plotId: string;
  item: HarvestedCropData;
}

/** "Harvested 25 Aug 2026", or just "Harvested" when the server recorded no harvest date. */
function harvestedStatusText(crop: HarvestedCropData): string {
  return crop.harvestedOn !== null
    ? t('farmer.crops.calendar.harvestedOn', { date: crop.harvestedOnText })
    : t('farmer.crops.status.harvested');
}

function cropTitle(crop: CropItem): string {
  return cropDisplayTitle(crop.name, crop.variety);
}

function cropZoneLine(crop: CropItem): string {
  return crop.area ? t('farmer.crops.calendar.zoneArea', { zone: crop.zone, area: crop.area }) : crop.zone;
}

// ─────────────────────────────────────────────
// Screen
// ─────────────────────────────────────────────

export interface ProduceCalendarScreenProps {
  onBack?: () => void;
  /** Opens NewCropScreen, which creates the crop via createFarmCrop(). This
   * screen reloads from the API when it is shown again. */
  onNavigateToNewCrop?: () => void;
  onNavigateToCropDetail?: (crop: CropItem) => void;
}

export function ProduceCalendarScreen({
  onBack,
  onNavigateToNewCrop,
  onNavigateToCropDetail,
}: ProduceCalendarScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [entries, setEntries] = useState<FarmCropEntry[]>([]);
  const [plots, setPlots] = useState<DiaryPlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown | null>(null);

  const [selectedZone, setSelectedZone] = useState<ZoneFilter>(ALL_ZONES);
  const [selectedStatus, setSelectedStatus] = useState<StatusFilter>('any');
  const [showZonePicker, setShowZonePicker] = useState<boolean>(false);
  const [showStatusPicker, setShowStatusPicker] = useState<boolean>(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadFarmCropEntries({ statuses: ACTIVE_CROP_STATUSES });
      setPlots(result.plots);
      setEntries(result.entries);
    } catch (err: unknown) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Harvested crops have their own loading/error state so a failure here can
  // never take down the active list. They are fetched only when the farmer
  // first picks "Harvested" (most visits never need years of history).
  const [harvested, setHarvested] = useState<HarvestedEntry[] | null>(null);
  const [harvestedLoading, setHarvestedLoading] = useState(false);
  const [harvestedError, setHarvestedError] = useState<unknown | null>(null);

  const loadHarvested = useCallback(async () => {
    setHarvestedLoading(true);
    setHarvestedError(null);
    try {
      const { items } = await listAllHarvestedFarmCrops();
      const plotIdByCrop = new Map(items.map(({ crop, plot }) => [crop.id, plot.id]));
      const sorted = sortHarvestedNewestFirst(items.map(({ crop, plot }) => toHarvestedCropData(crop, plot)));
      setHarvested(sorted.map((item) => ({ plotId: plotIdByCrop.get(item.id) ?? '', item })));
    } catch (err: unknown) {
      setHarvestedError(err);
    } finally {
      setHarvestedLoading(false);
    }
  }, []);

  const showingHarvested = selectedStatus === 'harvested';

  useEffect(() => {
    // After a failure, the visible Retry button is the way to try again.
    if (showingHarvested && harvested === null && !harvestedLoading && harvestedError === null) {
      void loadHarvested();
    }
  }, [showingHarvested, harvested, harvestedLoading, harvestedError, loadHarvested]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [onBack]);

  // The ACTIVE crops for the current filters. With "Harvested" selected this
  // is the zone-filtered active list (same as "Any status"), which keeps the
  // header's "N crops actively growing" about active crops.
  const filteredCrops = useMemo(() => {
    return entries
      .filter((entry) => {
        if (selectedZone !== ALL_ZONES && entry.plot.id !== selectedZone) return false;
        if (selectedStatus === 'ready') return entry.item.statusType === 'ready';
        if (selectedStatus === 'harvestSoon') {
          return entry.item.statusDays !== null && entry.item.statusDays <= HARVEST_SOON_WINDOW_DAYS;
        }
        return true;
      })
      .map((entry) => entry.item);
  }, [entries, selectedZone, selectedStatus]);

  const filteredHarvested = useMemo(
    () =>
      (harvested ?? [])
        .filter((entry) => selectedZone === ALL_ZONES || entry.plotId === selectedZone)
        .map((entry) => entry.item),
    [harvested, selectedZone],
  );

  const selectedZoneLabel =
    selectedZone === ALL_ZONES
      ? t('farmer.crops.calendar.zoneAll')
      : (plots.find((p) => p.id === selectedZone)?.name ?? t('farmer.crops.calendar.zoneAll'));
  const selectedStatusLabel = statusFilterLabel(selectedStatus);

  const zoneOptions: { value: ZoneFilter; label: string }[] = [
    { value: ALL_ZONES, label: t('farmer.crops.calendar.zoneAll') },
    ...plots.map((plot) => ({ value: plot.id, label: plot.name })),
  ];

  /** The one crop card this screen uses, for active and harvested crops alike; only the badges differ. */
  const renderCropCard = (crop: CropItem, badges: React.ReactNode) => (
    <TouchableOpacity
      key={crop.id}
      testID={`produceCalendar.card.${crop.id}`}
      style={styles.cropCard}
      activeOpacity={0.85}
      disabled={!onNavigateToCropDetail}
      // A harvested item carries cropStatus 'HARVESTED', so Crop Detail opens it read-only.
      onPress={() => onNavigateToCropDetail?.(crop)}
      accessibilityRole="button"
      accessibilityLabel={`${cropTitle(crop)}, ${cropZoneLine(crop)}`}
    >
      {/* Left accent bar */}
      <View style={[styles.cropCardAccent, { backgroundColor: crop.accentColor }]} />

      {/* Card Body */}
      <View style={styles.cropCardBody}>
        {/* Top info row */}
        <View style={styles.cardTopRow}>
          <CropThumbnail name={cropTitle(crop)} imageUrl={crop.imageUrl} />

          <View style={styles.cropTitleCol}>
            <Text style={styles.cropName}>{cropTitle(crop)}</Text>
            <Text style={styles.cropZoneSubtitle}>{cropZoneLine(crop)}</Text>
          </View>

          {onNavigateToCropDetail && <ChevronRightIcon size={18} color={P.twGray400} />}
        </View>

        {/* Badges row */}
        <View style={styles.badgesRow}>{badges}</View>
      </View>
    </TouchableOpacity>
  );

  const renderFilteredEmpty = () => (
    <EmptyState
      iconName="search"
      message={t('farmer.crops.calendar.emptyFilteredSubtitle')}
      title={t('farmer.crops.calendar.emptyFilteredTitle')}
      variant="screen"
    />
  );

  /** The list area when "Harvested" is selected; the filters and header above it stay usable. */
  const renderHarvestedList = () => {
    if (harvestedError) {
      return <ErrorState error={harvestedError} onRetry={loadHarvested} />;
    }
    if (harvestedLoading || harvested === null) {
      return (
        <View style={styles.cropList}>
          <Skeleton width="100%" height={120} borderRadius={16} />
          <Skeleton width="100%" height={120} borderRadius={16} />
        </View>
      );
    }
    if (harvested.length === 0) {
      return <EmptyState iconName="eco" title={t('farmer.crops.harvestedCrops.emptyTitle')} variant="screen" />;
    }
    if (filteredHarvested.length === 0) {
      return renderFilteredEmpty();
    }
    return (
      <View style={styles.cropList}>
        {filteredHarvested.map((crop) =>
          renderCropCard(
            crop,
            <>
              {/* Season length (planted -> harvested), only when both dates were recorded */}
              {crop.seasonDays !== null && (
                <View style={styles.badgeGray}>
                  <ClockMiniIcon size={12} color={P.twGray600} />
                  <Text style={styles.badgeGrayText}>{crop.seasonText}</Text>
                </View>
              )}

              {/* Harvested badge: never the green "ready" style, which implies a growing crop */}
              <View style={styles.badgeGray}>
                <CalendarMiniIcon size={12} color={P.twGray600} />
                <Text style={styles.badgeGrayText}>{harvestedStatusText(crop)}</Text>
              </View>
            </>,
          ),
        )}
      </View>
    );
  };

  const renderBody = () => {
    if (loading) {
      return (
        <View style={styles.loadingContainer}>
          <Skeleton width="100%" height={44} borderRadius={12} />
          <Skeleton width="100%" height={120} borderRadius={16} />
          <Skeleton width="100%" height={120} borderRadius={16} />
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.errorContainer}>
          <ErrorState error={error} onRetry={load} />
        </View>
      );
    }

    return (
      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Filter Dropdowns Row ── */}
        <View style={styles.filtersRow}>
          <TouchableOpacity
            style={styles.filterButton}
            onPress={() => setShowZonePicker(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.crops.calendar.filterZoneA11y', { value: selectedZoneLabel })}
          >
            <Text style={styles.filterButtonText} numberOfLines={1}>
              {selectedZoneLabel}
            </Text>
            <ChevronDownIcon size={16} color={P.twGray500} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.filterButton}
            onPress={() => setShowStatusPicker(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.crops.calendar.filterStatusA11y', { value: selectedStatusLabel })}
          >
            <Text style={styles.filterButtonText} numberOfLines={1}>
              {selectedStatusLabel}
            </Text>
            <ChevronDownIcon size={16} color={P.twGray500} />
          </TouchableOpacity>
        </View>

        {/* ── Section Title ── */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} testID="produceCalendar.sectionTitle">
            {showingHarvested
              ? t('farmer.crops.calendar.sectionHarvested')
              : t('farmer.crops.calendar.sectionActive')}
          </Text>
        </View>

        {/* ── Crop Cards ── */}
        {showingHarvested ? (
          renderHarvestedList()
        ) : entries.length === 0 ? (
          <EmptyState
            iconName="eco"
            message={t('farmer.crops.calendar.emptySubtitle')}
            title={t('farmer.crops.activeCrops.emptyTitle')}
            variant="screen"
          />
        ) : filteredCrops.length === 0 ? (
          renderFilteredEmpty()
        ) : (
          <View style={styles.cropList}>
            {filteredCrops.map((crop) =>
              renderCropCard(
                crop,
                <>
                  {/* Age badge */}
                  <View style={styles.badgeGray}>
                    <ClockMiniIcon size={12} color={P.twGray600} />
                    <Text style={styles.badgeGrayText}>
                      {crop.daysOld !== null
                        ? t('farmer.crops.calendar.ageDays', { days: crop.daysOld })
                        : t('farmer.crops.calendar.ageUnknown')}
                    </Text>
                  </View>

                  {/* Status badge */}
                  {crop.statusType === 'ready' ? (
                    <View style={styles.badgeGreen}>
                      <CalendarMiniIcon size={12} color={P.twGreen700} />
                      <Text style={styles.badgeGreenText}>{crop.statusText}</Text>
                    </View>
                  ) : (
                    <View style={styles.badgeGray}>
                      <CalendarMiniIcon size={12} color={P.twGray600} />
                      <Text style={styles.badgeGrayText}>{crop.statusText}</Text>
                    </View>
                  )}
                </>,
              ),
            )}
          </View>
        )}

        {/* Space for FAB */}
        <View style={styles.bottomSpacer} />
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* ── Top Header ── */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.farmDiary.common.goBackLabel')}
        >
          <ArrowBackIcon size={20} color={P.twGreen800} />
        </TouchableOpacity>

        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>{t('farmer.crops.calendar.title')}</Text>
          {!loading && !error && (
            <Text style={styles.headerSubtitle}>
              {t('farmer.crops.activeCrops.countSubtitle', { count: filteredCrops.length })}
            </Text>
          )}
        </View>
      </View>

      {renderBody()}

      {/* ── Floating Action Button: + New crop (opens NewCropScreen) ── */}
      {onNavigateToNewCrop && !loading && !error && (
        <TouchableOpacity
          style={styles.fabButton}
          activeOpacity={0.85}
          onPress={onNavigateToNewCrop}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.crops.calendar.newCropA11y')}
        >
          <PlusIcon size={18} color={P.white} />
          <Text style={styles.fabText}>{t('farmer.crops.calendar.newCrop')}</Text>
        </TouchableOpacity>
      )}

      {/* ── Zone Filter Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => setShowZonePicker(false)} visible={showZonePicker} transparent animationType="fade">
        <TouchableOpacity
          style={[styles.modalBackdrop, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowZonePicker(false)}
        >
          <View style={styles.pickerModalContent}>
            <Text style={styles.pickerTitle}>{t('farmer.crops.calendar.selectZone')}</Text>
            {zoneOptions.map((zoneOpt) => (
              <TouchableOpacity
                key={zoneOpt.value}
                style={[
                  styles.pickerOption,
                  selectedZone === zoneOpt.value && styles.pickerOptionSelected,
                ]}
                onPress={() => {
                  setSelectedZone(zoneOpt.value);
                  setShowZonePicker(false);
                }}
              >
                <Text
                  style={[
                    styles.pickerOptionText,
                    selectedZone === zoneOpt.value && styles.pickerOptionTextSelected,
                  ]}
                >
                  {zoneOpt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Status Filter Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => setShowStatusPicker(false)} visible={showStatusPicker} transparent animationType="fade">
        <TouchableOpacity
          style={[styles.modalBackdrop, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowStatusPicker(false)}
        >
          <View style={styles.pickerModalContent}>
            <Text style={styles.pickerTitle}>{t('farmer.crops.calendar.selectStatus')}</Text>
            {STATUS_FILTERS.map((statusOpt) => (
              <TouchableOpacity
                key={statusOpt}
                testID={`produceCalendar.statusOption.${statusOpt}`}
                style={[
                  styles.pickerOption,
                  selectedStatus === statusOpt && styles.pickerOptionSelected,
                ]}
                onPress={() => {
                  setSelectedStatus(statusOpt);
                  setShowStatusPicker(false);
                }}
              >
                <Text
                  style={[
                    styles.pickerOptionText,
                    selectedStatus === statusOpt && styles.pickerOptionTextSelected,
                  ]}
                >
                  {statusFilterLabel(statusOpt)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────
// Stylesheet (No raw hex literals)
// ─────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: P.white,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.white,
    zIndex: 10,
    elevation: 2,
  },
  headerTitleGroup: {
    marginLeft: 14,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.ink,
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: typography.body,
    fontWeight: '500',
    color: P.twGreen700,
    marginTop: 2,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
    padding: 16,
    gap: 12,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
    padding: 24,
    justifyContent: 'center',
  },
  scrollContainer: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  filtersRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  filterButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray200,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  filterButtonText: {
    flexShrink: 1,
    fontSize: typography.body,
    fontWeight: '500',
    color: P.twGray800,
  },
  sectionHeader: {
    marginBottom: 12,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray500,
    letterSpacing: 0.8,
  },
  cropList: {
    gap: 14,
  },
  cropCard: {
    flexDirection: 'row',
    backgroundColor: P.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray100,
    overflow: 'hidden',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cropCardAccent: {
    width: 4.5,
  },
  cropCardBody: {
    flex: 1,
    padding: 14,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnailImgWrapper: {
    width: 48,
    height: 48,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: P.twGray100,
  },
  cropTitleCol: {
    flex: 1,
    marginLeft: 12,
  },
  cropName: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.ink,
  },
  cropZoneSubtitle: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.twGray500,
    marginTop: 3,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  badgeGray: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twGray100,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 4,
  },
  badgeGrayText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: P.twGray600,
  },
  badgeGreen: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twEmerald100,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 4,
  },
  badgeGreenText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGreen800,
  },
  bottomSpacer: {
    height: 80,
  },
  fabButton: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.deepGreen,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 24,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
  fabText: {
    color: P.white,
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    marginLeft: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  pickerModalContent: {
    backgroundColor: P.white,
    borderRadius: 16,
    width: '85%',
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
  },
  pickerTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.ink,
    marginBottom: 12,
  },
  pickerOption: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  pickerOptionSelected: {
    backgroundColor: P.twGreen100,
  },
  pickerOptionText: {
    fontSize: typography.bodyLarge,
    color: P.twGray800,
  },
  pickerOptionTextSelected: {
    fontWeight: '700',
    color: P.twGreen900,
  },
});
