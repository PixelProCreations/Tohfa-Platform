/**
 * Produce Calendar & Overview (M4-S01) with its Filters popup (M4-S01-1), the
 * main view of ProduceControlFlow. Data: GET /admin/produce/{records,calendar,
 * calendar/events,filter-options}, all behind produce.calendar.view_consolidated.
 */
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import type { Can } from '../../permissions/can';
import { getLocale, t, type TranslationKey } from '../../i18n';
import { todayInIndia } from '../../api/pricingMappers';
import { useFarmerList } from '../../api/farmerHooks';
import type { ProduceCalendarEventDto, ProduceEventType, ProduceFilters } from '../../api/produce';
import {
  useProduceCalendar,
  useProduceCalendarEvents,
  useProduceFilterOptions,
  useProduceRecordCount,
  useProduceRecordList,
} from '../../api/produceHooks';
import {
  BackArrowIcon,
  ChevronDownIcon,
  CloseIcon,
  DatabaseCylinderIcon,
  FilterSlidersIcon,
  HistoryClockIcon,
  LeafIcon,
  SearchIcon,
  TractorIcon,
  TrendChartIcon,
} from './produceIcons';
import { ProduceStatusBadge, formatProduceDate, longMonthName } from './produceParts';
import {
  PRODUCE_DASH,
  countText,
  dayMarks,
  dayParam,
  monthCells,
  monthParam,
  nextOption,
  produceEventMeta,
  produceEventTitle,
  shiftMonth,
  yearMonthOf,
} from './produceLogic';

/** The farmer a filter is set to; the name is kept so the dropdown can show it after the picker list is gone. */
interface FarmerChoice {
  id: string;
  name: string;
}

export interface ProduceCalendarViewProps {
  can: Can;
  onBack: () => void;
  onOpenCropData: () => void;
  onOpenZoneBreakdown?: (() => void) | undefined;
  onOpenHarvestForecast?: (() => void) | undefined;
  onOpenCropHistory?: (() => void) | undefined;
}

const WEEKDAY_KEYS: readonly TranslationKey[] = [
  'produce.weekday.mon',
  'produce.weekday.tue',
  'produce.weekday.wed',
  'produce.weekday.thu',
  'produce.weekday.fri',
  'produce.weekday.sat',
  'produce.weekday.sun',
];

/** Farm diary activity: purple, the one admin semantic tone the other three markers do not use. */
const ACTIVITY_DOT_COLOR = adminColors.purple.text;

function eventDotColor(type: ProduceEventType): string {
  if (type === 'PLANTING') return adminColors.info.text;
  if (type === 'HARVEST') return adminColors.success.text;
  if (type === 'GROWTH_STAGE') return adminColors.brandDeep;
  if (type === 'ACTIVITY') return ACTIVITY_DOT_COLOR;
  // A type a newer server sends that this build does not know: neutral, never a guess.
  return adminColors.muted;
}

function eventTitleText(item: ProduceCalendarEventDto): string {
  const title = produceEventTitle(item, getLocale());
  return 'text' in title ? title.text : t(title.key);
}

export function ProduceCalendarView({
  can,
  onBack,
  onOpenCropData,
  onOpenZoneBreakdown,
  onOpenHarvestForecast,
  onOpenCropHistory,
}: ProduceCalendarViewProps): React.JSX.Element {
  const canView = can('produce.calendar.view_consolidated');
  const canOpenCropData =
    can('admin.crop_taxonomy.manage') || can('admin.diary_taxonomy.manage') || can('platform.event.manage');

  const today = useMemo(() => todayInIndia(), []);
  const [ym, setYm] = useState(() => yearMonthOf(today));
  const [selectedDay, setSelectedDay] = useState<number>(() => Number(today.slice(8, 10)));
  const [showFiltersModal, setShowFiltersModal] = useState(false);
  const [searchTxt, setSearchTxt] = useState('');
  const [zoneId, setZoneId] = useState<string | undefined>(undefined);
  const [cropId, setCropId] = useState<string | undefined>(undefined);
  const [farmer, setFarmer] = useState<FarmerChoice | undefined>(undefined);
  // Applied only on Apply, as in the design's popup.
  const [draftZoneId, setDraftZoneId] = useState<string | undefined>(undefined);
  const [draftCropId, setDraftCropId] = useState<string | undefined>(undefined);
  const [draftFarmer, setDraftFarmer] = useState<FarmerChoice | undefined>(undefined);
  const [pickingFarmer, setPickingFarmer] = useState(false);
  const [farmerSearch, setFarmerSearch] = useState('');

  const q = searchTxt.trim();
  const filters: ProduceFilters = { farmerId: farmer?.id, zoneId, cropId, q: q === '' ? undefined : q };
  const selectedIso = dayParam(ym, selectedDay);

  const recordCount = useProduceRecordCount(filters, { enabled: canView });
  const calendar = useProduceCalendar(monthParam(ym), filters, { enabled: canView });
  const events = useProduceCalendarEvents(selectedIso, filters, { enabled: canView });
  const records = useProduceRecordList(filters, { enabled: canView });
  const options = useProduceFilterOptions({ enabled: canView });
  // filter-options carries zones and crops only, so the farmer list comes from the directory; that
  // route has its own permission, and without it the farmer dropdown stays inert rather than 403ing.
  const canPickFarmer = can('farmer.profile.view_all');
  const farmerList = useFarmerList(undefined, { q: farmerSearch.trim() === '' ? undefined : farmerSearch.trim() }, {
    enabled: canView && canPickFarmer && showFiltersModal && pickingFarmer,
  });

  const total = recordCount.data?.page.total;
  const cells = monthCells(ym);
  const monthTitle = `${longMonthName(ym.month)} ${ym.year}`;
  const zoneName = options.data?.zones.find((z) => z.id === draftZoneId)?.name;
  const cropName = options.data?.crops.find((c) => c.id === draftCropId)?.name;

  const goMonth = (delta: number) => {
    setYm((prev) => shiftMonth(prev, delta));
    setSelectedDay(1);
  };

  const expectedHarvestsThisMonth = useMemo(() => {
    if (records.items.length === 0) return null;
    const prefix = monthParam(ym);
    return records.items.filter((r) => r.expectedHarvestOn?.startsWith(prefix)).length;
  }, [records.items, ym]);

  const missingPlantingDate = useMemo(() => {
    if (records.items.length === 0) return null;
    return records.items.filter((r) => r.plantedOn === null).length;
  }, [records.items]);

  const openFilters = () => {
    setDraftZoneId(zoneId);
    setDraftCropId(cropId);
    setDraftFarmer(farmer);
    setPickingFarmer(false);
    setFarmerSearch('');
    setShowFiltersModal(true);
  };

  const closeFilters = () => {
    setPickingFarmer(false);
    setShowFiltersModal(false);
  };

  const openQuick = (target: (() => void) | undefined) => {
    if (target) target();
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            onPress={onBack}
            activeOpacity={0.7}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={t('produce.back')}
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <TractorIcon size={24} color={adminColors.onBrand} />
          <Text style={styles.headerTitle}>
            {canOpenCropData ? t('produce.calendar.titleSuperAdmin') : t('produce.calendar.title')}
          </Text>
        </View>
        <Text style={styles.headerSubtitle}>
          {t('produce.calendar.subtitle', { month: monthTitle, count: countText(total) })}
        </Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.overviewCard}>
          <Text style={styles.overviewTitle}>{t('produce.overview.title')}</Text>

          <View style={styles.overviewRow}>
            <Text style={styles.overviewLabel}>{t('produce.overview.recordsInView')}</Text>
            <Text style={styles.overviewValue}>{countText(total)}</Text>
          </View>
          <View style={styles.dottedDivider} />

          <View style={styles.overviewRow}>
            <Text style={styles.overviewLabel}>{t('produce.overview.expectedHarvests')}</Text>
            <Text style={styles.overviewValue}>{countText(expectedHarvestsThisMonth)}</Text>
          </View>
          <View style={styles.dottedDivider} />

          <View style={styles.overviewRow}>
            <Text style={styles.overviewLabel}>{t('produce.overview.missingPlanting')}</Text>
            <Text style={styles.overviewValue}>{countText(missingPlantingDate)}</Text>
          </View>
          <View style={styles.dottedDivider} />

          <View style={styles.overviewRow}>
            <Text style={styles.overviewLabel}>{t('produce.overview.needingUpdate')}</Text>
            <Text style={styles.overviewValue}>{t('produce.overview.ruleNotDefined')}</Text>
          </View>
        </View>

        <View style={styles.monthNavRow}>
          <TouchableOpacity
            style={styles.monthNavBtn}
            activeOpacity={0.7}
            onPress={() => goMonth(-1)}
            accessibilityLabel={t('produce.calendar.previousMonth')}
          >
            <Text style={styles.monthNavArrow}>{'‹'}</Text>
          </TouchableOpacity>
          <Text style={styles.monthNavTitle}>{monthTitle}</Text>
          <TouchableOpacity
            style={styles.monthNavBtn}
            activeOpacity={0.7}
            onPress={() => goMonth(1)}
            accessibilityLabel={t('produce.calendar.nextMonth')}
          >
            <Text style={styles.monthNavArrow}>{'›'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.calendarContainer}>
          <View style={styles.weekHeadersRow}>
            {WEEKDAY_KEYS.map((key) => (
              <Text key={key} style={styles.weekHeaderCell}>
                {t(key)}
              </Text>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {cells.map((day, cIdx) => {
              if (day === null) {
                return <View key={`empty-${cIdx}`} style={styles.calendarEmptyCell} />;
              }
              const iso = dayParam(ym, day);
              const marks = dayMarks(calendar.data, iso);
              const isSelected = selectedDay === day;
              const isToday = iso === today;
              return (
                <TouchableOpacity
                  key={`day-${day}`}
                  style={[
                    styles.calendarDayCell,
                    isSelected && styles.calendarDayCellSelected,
                    isToday && styles.calendarDayCellToday,
                  ]}
                  onPress={() => setSelectedDay(day)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.calendarDayNumber, isSelected && styles.calendarDayNumberSelected]}>{day}</Text>
                  <View style={styles.dayDotsRow}>
                    {marks.planting && <View style={[styles.calendarDot, { backgroundColor: adminColors.info.text }]} />}
                    {marks.growthStage && <View style={[styles.calendarDot, { backgroundColor: adminColors.brandDeep }]} />}
                    {marks.harvest && <View style={[styles.calendarDot, { backgroundColor: adminColors.success.text }]} />}
                    {marks.activity && <View style={[styles.calendarDot, { backgroundColor: ACTIVITY_DOT_COLOR }]} />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: adminColors.info.text }]} />
            <Text style={styles.legendText}>{t('produce.legend.planting')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: adminColors.brandDeep }]} />
            <Text style={styles.legendText}>{t('produce.legend.growthStage')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendRing} />
            <Text style={styles.legendText}>{t('produce.legend.expectedHarvest')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: adminColors.success.text }]} />
            <Text style={styles.legendText}>{t('produce.legend.pastHarvest')}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: ACTIVITY_DOT_COLOR }]} />
            <Text style={styles.legendText}>{t('produce.legend.activity')}</Text>
          </View>
        </View>

        <View style={styles.searchBarContainer}>
          <SearchIcon size={18} color={adminColors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder={t('produce.calendar.searchPlaceholder')}
            placeholderTextColor={adminColors.placeholder}
            value={searchTxt}
            onChangeText={setSearchTxt}
          />
          <TouchableOpacity
            style={styles.filterTouchBtn}
            onPress={openFilters}
            activeOpacity={0.7}
            accessibilityLabel={t('produce.filters.title')}
          >
            <FilterSlidersIcon size={20} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        <Text style={styles.dateSectionHeader}>{formatProduceDate(selectedIso)}</Text>

        {events.items.map((item, idx) => (
          <View key={`${item.record.id}-${item.eventType}-${idx}`} style={styles.activityCard}>
            <View style={styles.activityTopRow}>
              <View style={styles.activityTitleWrap}>
                <View style={[styles.activityDot, { backgroundColor: eventDotColor(item.eventType) }]} />
                <Text style={styles.activityTitle}>{eventTitleText(item)}</Text>
              </View>
              <ProduceStatusBadge label={t('produce.event.recorded')} tone="success" />
            </View>
            <Text style={styles.activityMeta}>{produceEventMeta(item, getLocale())}</Text>
            <Text style={styles.activityDate}>{formatProduceDate(item.date)}</Text>
          </View>
        ))}
        {!events.isLoading && events.items.length === 0 && (
          <Text style={styles.activityMeta}>{canView ? t('produce.calendar.noEvents') : PRODUCE_DASH}</Text>
        )}

        <Text style={styles.explanatoryFootnote}>{t('produce.calendar.footnote')}</Text>

        <Text style={styles.quickActionsSectionHeader}>{t('produce.quick.title')}</Text>
        <View style={styles.quickActionsGrid}>
          <TouchableOpacity style={styles.quickActionTile} onPress={() => openQuick(onOpenZoneBreakdown)} activeOpacity={0.8}>
            <LeafIcon size={24} color={adminColors.brand} />
            <Text style={styles.quickActionLabel}>{t('produce.quick.zoneBreakdown')}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.quickActionTile} onPress={() => openQuick(onOpenHarvestForecast)} activeOpacity={0.8}>
            <TrendChartIcon size={24} color={adminColors.brand} />
            <Text style={styles.quickActionLabel}>{t('produce.quick.harvestForecast')}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.quickActionTile} onPress={() => openQuick(onOpenCropHistory)} activeOpacity={0.8}>
            <HistoryClockIcon size={24} color={adminColors.brand} />
            <Text style={styles.quickActionLabel}>{t('produce.quick.cropHistory')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.quickActionTile}
            onPress={() => {
              if (canOpenCropData) onOpenCropData();
              else Alert.alert(t('produce.permissionDenied.title'), t('produce.permissionDenied.cropData'));
            }}
            activeOpacity={0.8}
          >
            <DatabaseCylinderIcon size={24} color={adminColors.brand} />
            <Text style={styles.quickActionLabel}>{t('produce.quick.cropData')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <Modal visible={showFiltersModal} transparent animationType="slide" onRequestClose={closeFilters}>
        <View style={styles.modalOverlay}>
          <View style={styles.filterCard}>
            <View style={styles.filterModalHeader}>
              <Text style={styles.filterModalTitle}>{t('produce.filters.title')}</Text>
              <TouchableOpacity onPress={closeFilters} activeOpacity={0.7} accessibilityLabel={t('produce.close')}>
                <CloseIcon size={20} color={adminColors.muted} />
              </TouchableOpacity>
            </View>

            {pickingFarmer ? (
              <View>
                <Text style={styles.filterFieldLabel}>{t('produce.filters.farmer')}</Text>
                <TextInput
                  style={[styles.filterDropdown, styles.filterDropdownValue]}
                  placeholder={t('produce.filters.farmerSearch')}
                  placeholderTextColor={adminColors.placeholder}
                  value={farmerSearch}
                  onChangeText={setFarmerSearch}
                  autoCorrect={false}
                />
                <ScrollView style={styles.farmerPickerList} keyboardShouldPersistTaps="handled">
                  <TouchableOpacity
                    style={styles.filterDropdown}
                    onPress={() => {
                      setDraftFarmer(undefined);
                      setPickingFarmer(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.filterDropdownValue}>{t('produce.filters.all')}</Text>
                  </TouchableOpacity>
                  {farmerList.items.map((f) => (
                    <TouchableOpacity
                      key={f.id}
                      style={[styles.filterDropdown, draftFarmer?.id === f.id && styles.filterDropdownSelected]}
                      onPress={() => {
                        setDraftFarmer({ id: f.id, name: f.name });
                        setPickingFarmer(false);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.filterDropdownValue}>{f.name}</Text>
                    </TouchableOpacity>
                  ))}
                  {!farmerList.isLoading && farmerList.items.length === 0 && (
                    <Text style={styles.activityMeta}>{t('produce.filters.farmerNone')}</Text>
                  )}
                </ScrollView>
              </View>
            ) : (
              <>
            <Text style={styles.filterFieldLabel}>{t('produce.filters.farmer')}</Text>
            <TouchableOpacity
              style={[styles.filterDropdown, !canPickFarmer && styles.filterDropdownDisabled]}
              onPress={() => setPickingFarmer(true)}
              disabled={!canPickFarmer}
              activeOpacity={0.7}
            >
              <Text style={styles.filterDropdownValue}>{draftFarmer?.name ?? t('produce.filters.all')}</Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>

            <Text style={styles.filterFieldLabel}>{t('produce.filters.zone')}</Text>
            <TouchableOpacity
              style={styles.filterDropdown}
              onPress={() => setDraftZoneId((cur) => nextOption((options.data?.zones ?? []).map((z) => z.id), cur))}
              activeOpacity={0.7}
            >
              <Text style={styles.filterDropdownValue}>{zoneName ?? t('produce.filters.all')}</Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>

            <Text style={styles.filterFieldLabel}>{t('produce.filters.crop')}</Text>
            <TouchableOpacity
              style={styles.filterDropdown}
              onPress={() => setDraftCropId((cur) => nextOption((options.data?.crops ?? []).map((c) => c.id), cur))}
              activeOpacity={0.7}
            >
              <Text style={styles.filterDropdownValue}>{cropName ?? t('produce.filters.all')}</Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>

            {/* Season and growth stage are not filters the produce endpoints accept, so they stay visibly inert. */}
            <Text style={styles.filterFieldLabel}>{t('produce.filters.season')}</Text>
            <View style={[styles.filterDropdown, styles.filterDropdownDisabled]}>
              <Text style={styles.filterDropdownValue}>{t('produce.filters.all')}</Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </View>

            <Text style={styles.filterFieldLabel}>{t('produce.filters.growthStage')}</Text>
            <View style={[styles.filterDropdown, styles.filterDropdownDisabled]}>
              <Text style={styles.filterDropdownValue}>{t('produce.filters.all')}</Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </View>

            <View style={styles.filterButtonsRow}>
              <TouchableOpacity
                style={styles.filterApplyBtn}
                onPress={() => {
                  setZoneId(draftZoneId);
                  setCropId(draftCropId);
                  setFarmer(draftFarmer);
                  closeFilters();
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.filterApplyBtnText}>{t('produce.filters.apply')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.filterResetBtn}
                onPress={() => {
                  setDraftZoneId(undefined);
                  setDraftCropId(undefined);
                  setDraftFarmer(undefined);
                  setZoneId(undefined);
                  setCropId(undefined);
                  setFarmer(undefined);
                  closeFilters();
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.filterResetBtnText}>{t('produce.filters.reset')}</Text>
              </TouchableOpacity>
            </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: adminColors.canvas },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
  },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  backBtn: { paddingRight: adminSpacing.xs, paddingVertical: adminSpacing.xs },
  headerTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: adminColors.onBrand,
  },
  headerSubtitle: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 18,
    color: adminOverlay.headerSubtitle,
    marginTop: 4,
    paddingLeft: 34,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  overviewCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  overviewTitle: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  overviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  overviewLabel: {
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: adminColors.brandDeep,
    flexShrink: 1,
    paddingRight: 8,
  },
  overviewValue: {
    ...adminType.rowTitle,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '800',
    color: adminColors.ink,
  },
  dottedDivider: {
    height: 1,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    borderStyle: 'dashed',
    marginVertical: 8,
  },
  monthNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.xs,
  },
  monthNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavArrow: { ...adminType.title, color: adminColors.brandDeep },
  monthNavTitle: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.brandDeep,
  },
  calendarContainer: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.sm,
  },
  weekHeadersRow: { flexDirection: 'row', marginBottom: adminSpacing.xsSm },
  weekHeaderCell: {
    flex: 1,
    textAlign: 'center',
    ...adminType.rowTitle,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: adminColors.brandDeep,
  },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarEmptyCell: { width: '14.28%', height: 48 },
  calendarDayCell: {
    width: '14.28%',
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: adminColors.card,
    marginVertical: 2,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  calendarDayCellSelected: { backgroundColor: adminColors.brandTint, borderWidth: 1.5, borderColor: adminColors.brand },
  calendarDayCellToday: { borderWidth: 2, borderColor: adminColors.brandDeep },
  calendarDayNumber: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
    color: adminColors.ink,
  },
  calendarDayNumberSelected: { color: adminColors.brand, fontWeight: '800' },
  dayDotsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2, minHeight: 8 },
  calendarDot: { width: 5, height: 5, borderRadius: 3 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    paddingHorizontal: 2,
    rowGap: 6,
    marginTop: adminSpacing.xs,
    marginBottom: adminSpacing.md,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendRing: {
    width: 8.5,
    height: 8.5,
    borderRadius: 4.5,
    borderWidth: 1.8,
    borderColor: adminColors.success.text,
    backgroundColor: 'transparent',
  },
  legendText: {
    ...adminType.body,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '500',
    color: adminColors.muted,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    height: 46,
    marginBottom: adminSpacing.md,
    gap: adminSpacing.xs,
  },
  searchInput: {
    flex: 1,
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: adminColors.ink,
  },
  filterTouchBtn: { padding: adminSpacing.xs },
  dateSectionHeader: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginTop: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  activityCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.sm,
  },
  activityTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  activityTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  activityDot: { width: 8, height: 8, borderRadius: 4 },
  activityTitle: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
  },
  activityMeta: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 18,
    color: adminColors.muted,
    marginTop: 4,
  },
  activityDate: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
    color: adminColors.muted,
    marginTop: 2,
  },
  explanatoryFootnote: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 18,
    color: adminColors.muted,
    marginVertical: adminSpacing.md,
  },
  quickActionsSectionHeader: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
  },
  quickActionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: adminSpacing.sm },
  quickActionTile: {
    width: '48%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.lg,
    paddingHorizontal: adminSpacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.sm,
    minHeight: 112,
    ...adminShadow.sm,
  },
  quickActionLabel: {
    ...adminType.rowTitle,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: adminColors.ink,
    textAlign: 'center',
  },
  bottomSpacer: { height: 70 },
  modalOverlay: { flex: 1, backgroundColor: adminOverlay.scrim, justifyContent: 'flex-end' },
  filterCard: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: adminSpacing.xl,
    paddingTop: adminSpacing.xl,
    paddingBottom: adminSpacing.xl + 20,
    maxHeight: '85%',
  },
  filterModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: adminSpacing.md },
  filterModalTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    color: adminColors.brandDeep,
  },
  filterFieldLabel: {
    ...adminType.rowTitle,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: adminColors.ink,
    marginTop: adminSpacing.xs,
    marginBottom: 4,
  },
  filterDropdown: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 48,
    backgroundColor: adminColors.canvas,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    marginTop: 4,
    marginBottom: adminSpacing.sm,
  },
  filterDropdownValue: {
    ...adminType.body,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: adminColors.ink,
  },
  filterDropdownSelected: { borderColor: adminColors.brand, backgroundColor: adminColors.brandTint },
  // Visibly inert: a control with no backing filter must not look interactive.
  filterDropdownDisabled: { opacity: 0.5 },
  farmerPickerList: { maxHeight: 320 },
  filterButtonsRow: { flexDirection: 'row', gap: adminSpacing.md, marginTop: adminSpacing.md },
  filterApplyBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterApplyBtnText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
  filterResetBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterResetBtnText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
  },
});
