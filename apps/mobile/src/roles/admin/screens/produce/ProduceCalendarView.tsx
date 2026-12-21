/**
 * Produce Calendar & Overview (M4-S01) with its Filters popup (M4-S01-1), the
 * main view of ProduceControlFlow. Data: GET /admin/produce/{records,calendar,
 * calendar/events,filter-options}, all behind produce.calendar.view_consolidated.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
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
import { getAdminDiaryEntry, type AdminDiaryEntryDetailDto } from '../../api/adminFarmRecords';
import {
  getProduceRecordDetail,
  type ProduceCalendarEventDto,
  type ProduceEventType,
  type ProduceFilters,
  type ProduceRecordDetailDto,
} from '../../api/produce';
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
  formatActivityFieldLabel,
  formatActivityFieldValue,
  formatEventDuration,
  localizedTaxonomyName,
  monthCells,
  monthParam,
  nextOption,
  produceEventTitle,
  produceEventTypeKey,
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

/** Bright, high-contrast semantic marker colours so dots stand out cleanly on day cells. */
const PLANTING_DOT_COLOR = adminColors.platform.info;
const GROWTH_STAGE_DOT_COLOR = adminColors.brand;
const HARVEST_DOT_COLOR = adminColors.platform.success;
const ACTIVITY_DOT_COLOR = adminColors.platform.purple;

function eventDotColor(type: ProduceEventType): string {
  if (type === 'PLANTING') return PLANTING_DOT_COLOR;
  if (type === 'HARVEST') return HARVEST_DOT_COLOR;
  if (type === 'GROWTH_STAGE') return GROWTH_STAGE_DOT_COLOR;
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
  const [showDayModal, setShowDayModal] = useState(false);
  const [recordDetailsById, setRecordDetailsById] = useState<Record<string, ProduceRecordDetailDto>>({});
  const [diaryDetailsById, setDiaryDetailsById] = useState<Record<string, AdminDiaryEntryDetailDto>>({});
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

  const recordById = useMemo(() => {
    const map = new Map<string, (typeof records.items)[number]>();
    for (const r of records.items) map.set(r.id, r);
    return map;
  }, [records.items]);

  // Fetch richer record & diary details when the air-floating day popup is open;
  // failures are ignored silently so permission limits or mocked test runners never break.
  useEffect(() => {
    if (!showDayModal || !canView || events.items.length === 0) return undefined;
    const controller = new AbortController();

    const missingRecordIds = Array.from(new Set(events.items.map((item) => item.record.id))).filter(
      (id) => !recordDetailsById[id],
    );
    for (const recordId of missingRecordIds) {
      getProduceRecordDetail(recordId, controller.signal)
        .then((detail) => {
          if (controller.signal.aborted || !detail || typeof detail !== 'object' || !('id' in detail)) return;
          setRecordDetailsById((prev) => (prev[recordId] ? prev : { ...prev, [recordId]: detail }));
        })
        .catch(() => undefined);
    }

    if (canPickFarmer) {
      const missingActivities = events.items
        .filter((item) => item.eventType === 'ACTIVITY' && item.activity?.id && !diaryDetailsById[item.activity.id])
        .map((item) => ({ farmerId: item.record.farmer.id, entryId: item.activity!.id }));
      const seenEntry = new Set<string>();
      for (const { farmerId, entryId } of missingActivities) {
        if (seenEntry.has(entryId)) continue;
        seenEntry.add(entryId);
        getAdminDiaryEntry(farmerId, entryId, controller.signal)
          .then((detail) => {
            if (controller.signal.aborted || !detail || typeof detail !== 'object' || !('id' in detail)) return;
            setDiaryDetailsById((prev) => (prev[entryId] ? prev : { ...prev, [entryId]: detail }));
          })
          .catch(() => undefined);
      }
    }

    return () => controller.abort();
  }, [showDayModal, canView, canPickFarmer, events.items, recordDetailsById, diaryDetailsById]);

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

        <View style={styles.calendarOuterCard} testID="produceCalendar.outerCard">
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
                  return (
                    <View key={`empty-${cIdx}`} style={styles.calendarCellSlot}>
                      <View style={styles.calendarEmptyCell} />
                    </View>
                  );
                }
                const iso = dayParam(ym, day);
                const marks = dayMarks(calendar.data, iso);
                const isSelected = selectedDay === day;
                const isToday = iso === today;
                return (
                  <View key={`day-${day}`} style={styles.calendarCellSlot}>
                    <TouchableOpacity
                      style={[
                        styles.calendarDayCell,
                        isSelected && styles.calendarDayCellSelected,
                        isToday && styles.calendarDayCellToday,
                      ]}
                      onPress={() => {
                        setSelectedDay(day);
                        setShowDayModal(true);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.calendarDayNumber, isSelected && styles.calendarDayNumberSelected]}>{day}</Text>
                      <View style={styles.dayDotsRow}>
                        {marks.planting && <View style={[styles.calendarDot, { backgroundColor: PLANTING_DOT_COLOR }]} />}
                        {marks.growthStage && <View style={[styles.calendarDot, { backgroundColor: GROWTH_STAGE_DOT_COLOR }]} />}
                        {marks.harvest && <View style={[styles.calendarDot, { backgroundColor: HARVEST_DOT_COLOR }]} />}
                        {marks.activity && <View style={[styles.calendarDot, { backgroundColor: ACTIVITY_DOT_COLOR }]} />}
                      </View>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: PLANTING_DOT_COLOR }]} />
              <Text style={styles.legendText}>{t('produce.legend.planting')}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: GROWTH_STAGE_DOT_COLOR }]} />
              <Text style={styles.legendText}>{t('produce.legend.growthStage')}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendRing} />
              <Text style={styles.legendText}>{t('produce.legend.expectedHarvest')}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: HARVEST_DOT_COLOR }]} />
              <Text style={styles.legendText}>{t('produce.legend.pastHarvest')}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: ACTIVITY_DOT_COLOR }]} />
              <Text style={styles.legendText}>{t('produce.legend.activity')}</Text>
            </View>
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
      </ScrollView>

      <Modal visible={showDayModal} transparent animationType="fade" onRequestClose={() => setShowDayModal(false)}>
        <View style={styles.dayModalOverlay}>
          <Pressable style={styles.dayModalBackdrop} onPress={() => setShowDayModal(false)} />
          <View style={styles.dayModalCard}>
            <View style={styles.dayModalHeader}>
              <View style={styles.dayModalHeaderLeft}>
                <Text style={styles.filterModalTitle}>{formatProduceDate(selectedIso)}</Text>
                {events.items.length > 0 && (
                  <Text style={styles.dayModalCountSubtitle}>
                    {events.items.length === 1
                      ? t('produce.calendar.eventSingle')
                      : t('produce.calendar.eventsCount', { count: events.items.length })}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={() => setShowDayModal(false)}
                activeOpacity={0.7}
                accessibilityLabel={t('produce.close')}
                style={styles.modalCloseBtn}
              >
                <CloseIcon size={20} color={adminColors.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.dayModalScroll}
              contentContainerStyle={styles.dayModalScrollContent}
              showsVerticalScrollIndicator
              nestedScrollEnabled
            >
              {events.isLoading && events.items.length === 0 ? (
                <View style={styles.dayModalStateWrap}>
                  <ActivityIndicator size="small" color={adminColors.brand} />
                </View>
              ) : events.items.length === 0 ? (
                <View style={styles.dayModalStateWrap}>
                  <Text style={styles.dayModalEmptyText}>
                    {canView ? t('produce.calendar.noEvents') : PRODUCE_DASH}
                  </Text>
                </View>
              ) : (
                <>
                  {events.items.map((item, idx) => {
                    const locale = getLocale();
                    const recSummary = recordById.get(item.record.id);
                    const recDetail = recordDetailsById[item.record.id];
                    const diaryDetail = item.activity?.id ? diaryDetailsById[item.activity.id] : undefined;
                    const rec = recDetail ?? recSummary;

                    const cropName = item.record.crop?.name ?? t('produce.activity.farm');
                    const cropExtraParts = [
                      rec?.variety,
                      rec?.crop.botanicalName,
                    ].filter((v): v is string => typeof v === 'string' && v.trim() !== '');
                    const cropText =
                      item.record.crop && cropExtraParts.length > 0
                        ? `${cropName} · ${cropExtraParts.join(' · ')}`
                        : cropName;

                    const farmerText = rec?.farmer.tohfaFarmerId
                      ? `${item.record.farmer.name} (${rec.farmer.tohfaFarmerId})`
                      : item.record.farmer.name;

                    const plotBase = item.record.plot?.name ?? t('produce.activity.wholeFarm');
                    const plotParts = [
                      rec?.farm.name,
                      rec?.plot.areaAcres !== null && rec?.plot.areaAcres !== undefined
                        ? `${plotBase} (${t('produce.detail.acresUnit', { count: rec.plot.areaAcres })})`
                        : plotBase,
                    ].filter((v): v is string => typeof v === 'string' && v.trim() !== '');
                    const farmPlotText = item.record.plot ? plotParts.join(' · ') : plotBase;

                    const zoneText = item.record.zone?.name
                      ? rec?.zone?.code
                        ? `${item.record.zone.name} (${rec.zone.code})`
                        : item.record.zone.name
                      : null;

                    const timeDurationParts = diaryDetail
                      ? [
                          diaryDetail.activityTime?.trim() || null,
                          formatEventDuration(diaryDetail.minutes) || null,
                        ].filter((v): v is string => Boolean(v))
                      : [];

                    const mediaParts = diaryDetail
                      ? [
                          diaryDetail.workers.length > 0
                            ? `${diaryDetail.workers.length} ${t('produce.detail.workers').toLowerCase()}`
                            : null,
                          diaryDetail.photos.length > 0
                            ? `${diaryDetail.photos.length} ${t('produce.detail.photos').toLowerCase()}`
                            : null,
                          diaryDetail.voiceNoteDurationS !== null && diaryDetail.voiceNoteDurationS > 0
                            ? `${diaryDetail.voiceNoteDurationS}s ${t('produce.detail.voiceNote').toLowerCase()}`
                            : null,
                        ].filter((v): v is string => Boolean(v))
                      : [];

                    const soilIrrigationParts = recDetail
                      ? [recDetail.plot.soilType, recDetail.plot.irrigationType, recDetail.plot.sunExposure].filter(
                          (v): v is string => typeof v === 'string' && v.trim() !== '',
                        )
                      : [];

                    const detailRows: { label: string; value: string }[] = [
                      { label: t('produce.detail.crop'), value: cropText },
                      ...(item.activity
                        ? [
                            {
                              label: t('produce.detail.category'),
                              value: localizedTaxonomyName(
                                item.activity.categoryName,
                                item.activity.categoryNameTa,
                                locale,
                              ),
                            },
                          ]
                        : []),
                      ...(item.stage
                        ? [
                            {
                              label: t('produce.detail.stage'),
                              value: `${item.stage.name} (${item.stage.code})`,
                            },
                          ]
                        : []),
                      { label: t('produce.detail.farmer'), value: farmerText },
                      { label: t('produce.detail.farm'), value: farmPlotText },
                      ...(zoneText ? [{ label: t('produce.detail.zone'), value: zoneText }] : []),
                      ...(rec?.status ? [{ label: t('produce.detail.status'), value: rec.status }] : []),
                      ...(rec?.plantedOn
                        ? [{ label: t('produce.detail.planted'), value: formatProduceDate(rec.plantedOn) }]
                        : []),
                      ...(rec?.expectedHarvestOn
                        ? [{ label: t('produce.detail.expectedHarvest'), value: formatProduceDate(rec.expectedHarvestOn) }]
                        : []),
                      ...(rec?.actualHarvestOn
                        ? [{ label: t('produce.detail.actualHarvest'), value: formatProduceDate(rec.actualHarvestOn) }]
                        : []),
                      ...(rec?.expectedYieldKg !== null && rec?.expectedYieldKg !== undefined
                        ? [
                            {
                              label: t('produce.detail.expectedYield'),
                              value: t('produce.detail.kgUnit', { count: rec.expectedYieldKg }),
                            },
                          ]
                        : []),
                      ...(rec?.actualYieldKg !== null && rec?.actualYieldKg !== undefined
                        ? [
                            {
                              label: t('produce.detail.actualYield'),
                              value: t('produce.detail.kgUnit', { count: rec.actualYieldKg }),
                            },
                          ]
                        : []),
                      ...(soilIrrigationParts.length > 0
                        ? [{ label: t('produce.detail.soil'), value: soilIrrigationParts.join(' · ') }]
                        : []),
                      ...(recDetail
                        ? [
                            {
                              label: t('produce.detail.relatedLogs'),
                              value: `${recDetail.related.diaryEntryCount} diary · ${recDetail.related.inputLogCount} inputs`,
                            },
                          ]
                        : []),
                      ...(timeDurationParts.length > 0
                        ? [{ label: t('produce.detail.timeDuration'), value: timeDurationParts.join(' · ') }]
                        : []),
                      ...(mediaParts.length > 0
                        ? [{ label: t('produce.detail.activityDetails'), value: mediaParts.join(' · ') }]
                        : []),
                      ...(diaryDetail?.addedOnBehalf && diaryDetail.createdByAdminName
                        ? [{ label: t('produce.detail.loggedBy'), value: diaryDetail.createdByAdminName }]
                        : []),
                    ];

                    const activityFieldEntries = diaryDetail?.activityFields
                      ? Object.entries(diaryDetail.activityFields)
                          .map(([k, val]) => {
                            const formatted = formatActivityFieldValue(val);
                            return formatted ? { key: k, label: formatActivityFieldLabel(k), value: formatted } : null;
                          })
                          .filter((x): x is { key: string; label: string; value: string } => x !== null)
                      : [];

                    return (
                      <View key={`${item.record.id}-${item.eventType}-${idx}`} style={styles.activityCard}>
                        <View style={styles.activityTopRow}>
                          <View style={styles.activityTitleWrap}>
                            <View style={[styles.activityDot, { backgroundColor: eventDotColor(item.eventType) }]} />
                            <Text style={styles.activityTitle}>{eventTitleText(item)}</Text>
                          </View>
                          <ProduceStatusBadge label={t('produce.event.recorded')} tone="success" />
                        </View>

                        <View style={styles.cardEventTypeRow}>
                          <Text style={[styles.cardTypeTag, { color: eventDotColor(item.eventType) }]}>
                            {t(produceEventTypeKey(item.eventType))}
                          </Text>
                          <Text style={styles.activityDate}>{formatProduceDate(item.date)}</Text>
                        </View>

                        <View style={styles.cardDivider} />

                        <View style={styles.detailGrid}>
                          {detailRows.map((row) => (
                            <View key={row.label} style={styles.detailRow}>
                              <Text style={styles.detailLabel}>{row.label}</Text>
                              <Text style={styles.detailValue}>{row.value}</Text>
                            </View>
                          ))}
                        </View>

                        {activityFieldEntries.length > 0 && (
                          <View style={styles.activityFieldsBox}>
                            {activityFieldEntries.map((entry) => (
                              <View key={entry.key} style={styles.detailRow}>
                                <Text style={styles.detailLabel}>{entry.label}</Text>
                                <Text style={styles.detailValue}>{entry.value}</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    );
                  })}
                  {events.hasMore && (
                    <TouchableOpacity
                      style={styles.dayModalLoadMoreBtn}
                      onPress={() => events.loadMore()}
                      disabled={events.isLoading}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.dayModalLoadMoreText}>{t('stockShared.loadMore')}</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={showFiltersModal} transparent animationType="slide" onRequestClose={closeFilters}>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdropHit} onPress={closeFilters} />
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
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.xxl,
  },
  overviewCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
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
  calendarOuterCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  monthNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.md,
  },
  monthNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: adminColors.canvas,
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
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
  },
  weekHeadersRow: { flexDirection: 'row', marginBottom: adminSpacing.sm },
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
  calendarCellSlot: { width: '14.28%', padding: 3 },
  calendarEmptyCell: { width: '100%', height: 48 },
  calendarDayCell: {
    width: '100%',
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: adminColors.card,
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
  dayDotsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3, minHeight: 8 },
  calendarDot: { width: 6, height: 6, borderRadius: 3 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    flexWrap: 'wrap',
    paddingHorizontal: adminSpacing.xs,
    columnGap: adminSpacing.md,
    rowGap: adminSpacing.sm,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendRing: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 2,
    borderColor: HARVEST_DOT_COLOR,
    backgroundColor: 'transparent',
  },
  legendText: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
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
    height: 48,
    marginBottom: adminSpacing.lg,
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
  explanatoryFootnote: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 18,
    color: adminColors.muted,
    marginBottom: adminSpacing.xl,
  },
  quickActionsSectionHeader: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.md,
  },
  quickActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: adminSpacing.md,
  },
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
  modalOverlay: { flex: 1, backgroundColor: adminOverlay.scrim, justifyContent: 'flex-end' },
  modalBackdropHit: { flex: 1 },
  modalCloseBtn: { padding: adminSpacing.xs },
  dayModalOverlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: adminSpacing.xxl,
  },
  dayModalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  dayModalCard: {
    width: '100%',
    maxHeight: '82%',
    backgroundColor: adminColors.card,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.lg,
    ...adminShadow.lg,
  },
  dayModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.md,
  },
  dayModalHeaderLeft: { flex: 1, paddingRight: adminSpacing.sm },
  dayModalCountSubtitle: {
    ...adminType.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: adminColors.muted,
    marginTop: 2,
  },
  dayModalScroll: { flexGrow: 0 },
  dayModalScrollContent: { paddingBottom: adminSpacing.xs },
  dayModalStateWrap: {
    paddingVertical: adminSpacing.xl,
    alignItems: 'center',
  },
  dayModalEmptyText: {
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: adminColors.muted,
    textAlign: 'center',
  },
  dayModalLoadMoreBtn: {
    marginTop: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    backgroundColor: adminColors.canvas,
  },
  dayModalLoadMoreText: {
    ...adminType.rowTitle,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: adminColors.brand,
  },
  activityCard: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
  },
  activityTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  activityTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, flex: 1, paddingRight: adminSpacing.sm },
  activityDot: { width: 9, height: 9, borderRadius: 4.5 },
  activityTitle: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
    flexShrink: 1,
  },
  activityMeta: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 18,
    color: adminColors.muted,
    marginTop: 2,
  },
  cardEventTypeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: adminSpacing.xs,
  },
  cardTypeTag: {
    ...adminType.caption,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '700',
  },
  activityDate: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
    color: adminColors.muted,
  },
  cardDivider: {
    height: 1,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    borderStyle: 'dashed',
    marginVertical: adminSpacing.sm,
  },
  detailGrid: { gap: adminSpacing.xs },
  activityFieldsBox: {
    marginTop: adminSpacing.sm,
    paddingTop: adminSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    gap: adminSpacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: adminSpacing.md,
  },
  detailLabel: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: adminColors.muted,
  },
  detailValue: {
    ...adminType.body,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: adminColors.ink,
    flex: 1,
    textAlign: 'right',
  },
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
