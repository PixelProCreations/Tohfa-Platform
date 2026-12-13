import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, ScreenStatusBar, SafeAreaView, SkeletonScreen } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { format, fromPaise } from '@tohfa/shared-types';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors, radius, spacing, typography } from '../../../theme';
import { getDiaryEntry } from '../../../api/farmDiary';
import {
  deleteFile,
  downloadToCache,
  pausePlayback,
  startPlayback,
  stopPlayback,
} from '../../../native/voiceRecorder';
import { formatVoiceDuration } from './voiceNoteLogic';
import { diaryAddActions } from './diaryAddActions';
import {
  formatMinutes,
  resolveDiaryEntry,
  toIsoMonth,
  useDiaryCalendarMonth,
  useDiaryDayEntries,
  useDiaryReferenceData,
  type ResolvedDiaryEntry,
} from './diaryLookups';
import { toCalendarDateString } from '../toolPurchaseDate';

// ── Icons ────────────────────────────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.white }: { size?: number; color?: string }) {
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

/** Filter values that are not a field id / crop name (farm entries have neither, BR-271). */
const WHOLE_FARM_FILTER = '__whole_farm__';
const FARM_ACTIVITIES_FILTER = '__farm_activities__';

function CalendarIcon({ size = 20, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="2" stroke={color} strokeWidth="2" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="14" x2="16" y2="14" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="18" x2="12" y2="18" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function ChevronDownIcon({ size = 20, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronUpIcon({ size = 20, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 15l-6-6-6 6" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronLeftIcon({ size = 18, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon({ size = 18, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CheckIcon({ size = 18, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 13l4 4L19 7" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CloseIcon({ size = 18, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function UsersIcon({ size = 14, color = P.twGray700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="9" cy="7" r="4" stroke={color} strokeWidth="2" />
      <Path d="M23 21v-2a4 4 0 0 0-3-3.87" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M16 3.13a4 4 0 0 1 0 7.75" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function VoicePlayIcon({ size = 12, color = P.twGreen800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 3l14 9-14 9V3z" fill={color} />
    </Svg>
  );
}

function VoicePauseIcon({ size = 12, color = P.twGreen800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="6" y="4" width="4" height="16" rx="1" fill={color} />
      <Rect x="14" y="4" width="4" height="16" rx="1" fill={color} />
    </Svg>
  );
}

// ── Date Helpers ─────────────────────────────────────────────────────────────

const MONTH_KEYS = [
  'farmer.weather.month.jan', 'farmer.weather.month.feb', 'farmer.weather.month.mar',
  'farmer.weather.month.apr', 'farmer.weather.month.may', 'farmer.weather.month.jun',
  'farmer.weather.month.jul', 'farmer.weather.month.aug', 'farmer.weather.month.sep',
  'farmer.weather.month.oct', 'farmer.weather.month.nov', 'farmer.weather.month.dec',
] as const;
const DAY_KEYS = [
  'farmer.weather.dayFull.sun', 'farmer.weather.dayFull.mon', 'farmer.weather.dayFull.tue',
  'farmer.weather.dayFull.wed', 'farmer.weather.dayFull.thu', 'farmer.weather.dayFull.fri',
  'farmer.weather.dayFull.sat',
] as const;
const WEEKDAY_LETTER_KEYS = [
  'farmer.farmDiary.common.weekdayLetter.sun', 'farmer.farmDiary.common.weekdayLetter.mon',
  'farmer.farmDiary.common.weekdayLetter.tue', 'farmer.farmDiary.common.weekdayLetter.wed',
  'farmer.farmDiary.common.weekdayLetter.thu', 'farmer.farmDiary.common.weekdayLetter.fri',
  'farmer.farmDiary.common.weekdayLetter.sat',
] as const;

// ── Component ────────────────────────────────────────────────────────────────

interface FarmDiaryScreenProps {
  onBack?: () => void;
  onNavigateToNewEntry?: () => void;
  onNavigateToCalendar?: () => void;
}

export function FarmDiaryScreen({
  onBack,
  onNavigateToNewEntry,
  onNavigateToCalendar,
}: FarmDiaryScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  /** Plot id, or null for "All fields". */
  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(null);
  /** Resolved crop name, or null for "All crops". */
  const [selectedCrop, setSelectedCrop] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // V12 (BR-272): inline voice-note playback in expanded card (singleton).
  const [playingEntryId, setPlayingEntryId] = useState<string | null>(null);
  const [loadingAudioEntryId, setLoadingAudioEntryId] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<{ entryId: string; message: string } | null>(null);
  const cachedAudioPathRef = useRef<string | null>(null);
  const playbackSessionRef = useRef<number>(0);

  const cleanupAudioFile = () => {
    const p = cachedAudioPathRef.current;
    cachedAudioPathRef.current = null;
    if (p) void deleteFile(p);
  };

  useEffect(() => {
    return () => {
      playbackSessionRef.current += 1;
      void stopPlayback();
      cleanupAudioFile();
    };
  }, []);

  const handleVoicePillPress = async (entryId: string) => {
    if (playingEntryId === entryId) {
      playbackSessionRef.current += 1;
      setPlayingEntryId(null);
      try {
        await pausePlayback();
      } catch {
        // ignore pause failure
      }
      return;
    }

    const session = ++playbackSessionRef.current;
    setAudioError(null);
    setPlayingEntryId(null);
    setLoadingAudioEntryId(entryId);
    await stopPlayback();
    cleanupAudioFile();

    try {
      const detail = await getDiaryEntry(entryId);
      if (playbackSessionRef.current !== session) return;
      if (!detail.voiceNoteUrl) {
        throw new Error(t('farmer.farmDiary.list.voiceNotePlayError'));
      }
      const localPath = await downloadToCache(detail.voiceNoteUrl);
      if (playbackSessionRef.current !== session) {
        void deleteFile(localPath);
        return;
      }
      cachedAudioPathRef.current = localPath;
      setLoadingAudioEntryId(null);
      setPlayingEntryId(entryId);
      await startPlayback(
        localPath,
        () => undefined,
        () => {
          if (playbackSessionRef.current === session) {
            setPlayingEntryId(null);
          }
          cleanupAudioFile();
        },
      );
    } catch {
      if (playbackSessionRef.current === session) {
        setLoadingAudioEntryId(null);
        setPlayingEntryId(null);
        setAudioError({
          entryId,
          message: t('farmer.farmDiary.list.voiceNotePlayError'),
        });
      }
      cleanupAudioFile();
    }
  };

  // Filter Modals
  const [isFieldPickerOpen, setIsFieldPickerOpen] = useState<boolean>(false);
  const [isCropPickerOpen, setIsCropPickerOpen] = useState<boolean>(false);

  // Dynamic Date Picker Modal State
  const [isDatePickerOpen, setIsDatePickerOpen] = useState<boolean>(false);
  const [calendarDate, setCalendarDate] = useState<Date>(() => new Date());
  const [calendarYear, setCalendarYear] = useState<number>(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(() => new Date().getMonth());
  const [isYearPickerOpen, setIsYearPickerOpen] = useState<boolean>(false);

  // ── Server data ──
  const ref = useDiaryReferenceData();
  const day = useDiaryDayEntries(toCalendarDateString(selectedDate));
  // Only fetch "which days have entries" while the picker is actually open.
  const pickerMonth = useDiaryCalendarMonth(
    isDatePickerOpen ? toIsoMonth(calendarYear, calendarMonth) : null,
  );

  const listState = ref.state === 'error' || day.state === 'error'
    ? 'error'
    : ref.state === 'loading' || day.state === 'loading'
      ? 'loading'
      : 'ready';
  const listError = ref.state === 'error' ? ref.error : day.error;
  const retryList = () => {
    if (ref.state === 'error') ref.retry();
    if (day.state === 'error') day.retry();
  };

  const { plotNameById, categoryByKey, subActivityByKey } = ref;
  const resolvedEntries: ResolvedDiaryEntry[] = useMemo(
    () =>
      day.entries.map((e) =>
        resolveDiaryEntry(e, { plotNameById, categoryByKey, subActivityByKey }, day.cropNameById),
      ),
    [day.entries, day.cropNameById, plotNameById, categoryByKey, subActivityByKey],
  );

  const allFieldsLabel = t('farmer.farmDiary.common.allFields');
  const allCropsLabel = t('farmer.farmDiary.list.allCrops');
  const wholeFarmLabel = t('farmer.farmDiary.wholeFarm');
  const farmActivitiesLabel = t('farmer.farmDiary.list.farmActivities');

  const fieldOptions: { id: string | null; label: string }[] = [
    { id: null, label: allFieldsLabel },
    // Farm entries (BR-271) can have no field: this filter shows exactly those.
    { id: WHOLE_FARM_FILTER, label: wholeFarmLabel },
    ...ref.plots.map((p) => ({ id: p.id, label: p.name })),
  ];

  // No bulk "all my crops" endpoint exists, so crop options are the distinct
  // crops present in the currently loaded day — a known, accepted limitation.
  const cropOptions: { value: string | null; label: string }[] = [
    { value: null, label: allCropsLabel },
    // Always offered, so farm entries (no crop, BR-271) are one tap away even on a day that has none.
    { value: FARM_ACTIVITIES_FILTER, label: farmActivitiesLabel },
    ...Array.from(new Set(resolvedEntries.filter((r) => r.entry.farmCropId !== null).map((r) => r.cropName)))
      .sort()
      .map((name) => ({ value: name, label: name })),
  ];

  const selectedFieldLabel =
    selectedPlotId === null
      ? allFieldsLabel
      : selectedPlotId === WHOLE_FARM_FILTER
        ? wholeFarmLabel
        : ref.plotNameById.get(selectedPlotId) ?? allFieldsLabel;
  const selectedCropLabel =
    selectedCrop === null ? allCropsLabel : selectedCrop === FARM_ACTIVITIES_FILTER ? farmActivitiesLabel : selectedCrop;

  const openDatePicker = () => {
    setCalendarDate(new Date(selectedDate));
    setCalendarYear(selectedDate.getFullYear());
    setCalendarMonth(selectedDate.getMonth());
    setIsYearPickerOpen(false);
    setIsDatePickerOpen(true);
  };

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear((y) => y - 1);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear((y) => y + 1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  };

  const handleConfirmDate = () => {
    setSelectedDate(new Date(calendarDate));
    // Crop options are derived from the loaded day, so a crop picked for the
    // previous day may not exist on the new one.
    setSelectedCrop(null);
    setExpandedId(null);
    setIsDatePickerOpen(false);
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const filteredEntries = resolvedEntries.filter(
    (r) =>
      (selectedPlotId === null ||
        (selectedPlotId === WHOLE_FARM_FILTER ? r.entry.plotId === null : r.entry.plotId === selectedPlotId)) &&
      (selectedCrop === null ||
        (selectedCrop === FARM_ACTIVITIES_FILTER
          ? r.entry.farmCropId === null
          : r.entry.farmCropId !== null && r.cropName === selectedCrop)),
  );

  // Header stats describe the whole day, independent of the list filters.
  const statsReady = listState === 'ready';
  const entriesCount = statsReady ? String(day.entries.length) : '–';
  const timeLogged = statsReady
    ? formatMinutes(day.entries.reduce((sum, e) => sum + e.minutes, 0))
    : '–';
  // A whole-farm FARM entry (plotId null) covers no particular field, so it is
  // not counted as one.
  const fieldsCovered = statsReady
    ? String(new Set(day.entries.flatMap((e) => (e.plotId === null ? [] : [e.plotId]))).size)
    : '–';
  const formattedFullDate = `${t(DAY_KEYS[selectedDate.getDay()] ?? DAY_KEYS[0])}, ${selectedDate.getDate()} ${t(MONTH_KEYS[selectedDate.getMonth()] ?? MONTH_KEYS[0])} ${selectedDate.getFullYear()}`;
  const hasActiveFilter = selectedPlotId !== null || selectedCrop !== null;
  const { showFab, showBottomAddButton } = diaryAddActions({
    listState,
    visibleEntryCount: filteredEntries.length,
    canAddEntry: onNavigateToNewEntry !== undefined,
  });

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={P.deepGreen} />

      {/* ── Top Green Header ── */}
      <View style={styles.topHeader}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.common.back')}
          >
            <ArrowBackIcon size={20} color={P.white} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerTitleCol}
            onPress={openDatePicker}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.list.changeDateLabel')}
          >
            <Text style={styles.headerTitle}>{t('farmer.farmDiary.list.title')}</Text>
            <View style={styles.headerSubtitleRow}>
              <Text style={styles.headerSubtitle}>{formattedFullDate}</Text>
              <ChevronDownIcon size={14} color="rgba(255,255,255,0.7)" />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.calendarBtn}
            activeOpacity={0.7}
            onPress={() => {
              if (onNavigateToCalendar) {
                onNavigateToCalendar();
              } else {
                openDatePicker();
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.list.openCalendarLabel')}
          >
            <CalendarIcon size={22} color={P.deepGreen} />
          </TouchableOpacity>
        </View>

        {/* 3 Summary Stats Cards */}
        <View style={styles.summaryStatsRow}>
          <View style={styles.summaryStatCard}>
            <Text style={styles.summaryStatNumber}>{entriesCount}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmDiary.list.statEntriesToday')}</Text>
          </View>
          <View style={styles.summaryStatCard}>
            <Text style={styles.summaryStatNumber}>{timeLogged}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmDiary.list.statTimeLogged')}</Text>
          </View>
          <View style={styles.summaryStatCard}>
            <Text style={styles.summaryStatNumber}>{fieldsCovered}</Text>
            <Text style={styles.summaryStatLabel}>{t('farmer.farmDiary.list.statFieldsCovered')}</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          // Without the FAB there is nothing floating to clear, and the empty
          // state grows to fill the space above the pinned button so it stays
          // centred between the filters and the button.
          showBottomAddButton && styles.scrollContentWithBottomButton,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Filters Row (Interactive Dropdowns) ── */}
        <View style={styles.filtersRow}>
          <TouchableOpacity
            style={[styles.filterBtn, selectedPlotId !== null && styles.filterBtnActive]}
            activeOpacity={0.75}
            onPress={() => setIsFieldPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.common.filterByFieldLabel')}
          >
            <Text style={[styles.filterBtnText, selectedPlotId !== null && styles.filterBtnTextActive]} numberOfLines={1}>
              {selectedFieldLabel}
            </Text>
            <ChevronDownIcon size={16} color={selectedPlotId !== null ? P.deepGreen : P.twGray400} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterBtn, selectedCrop !== null && styles.filterBtnActive]}
            activeOpacity={0.75}
            onPress={() => setIsCropPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.farmDiary.list.filterByCropLabel')}
          >
            <Text style={[styles.filterBtnText, selectedCrop !== null && styles.filterBtnTextActive]} numberOfLines={1}>
              {selectedCropLabel}
            </Text>
            <ChevronDownIcon
              size={16}
              color={selectedCrop !== null ? P.deepGreen : P.twGray400}
            />
          </TouchableOpacity>
        </View>

        {/* ── Section Title ── */}
        <Text style={styles.sectionTitle}>{t('farmer.farmDiary.list.sectionTitle')}</Text>

        {/* ── Entries List / Loading / Error / Empty State ── */}
        {listState === 'loading' ? (
          <SkeletonScreen
            variant="list"
            screenName="FarmDiaryScreen"
            label={t('farmer.farmDiary.common.loadingEntries')}
          />
        ) : listState === 'error' ? (
          <View style={[styles.statusBox, styles.errorBox]}>
            <Text style={styles.errorText}>{listError}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={retryList}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.farmDiary.common.retryDiaryEntriesLabel')}
            >
              <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : filteredEntries.length === 0 ? (
          // The add-entry action is not passed here: on an empty day it is
          // pinned at the bottom of the screen instead (see diaryAddActions).
          <EmptyState
            variant="screen"
            iconName={hasActiveFilter ? 'search' : 'menu_book'}
            title={t('farmer.farmDiary.list.emptyTitle')}
            message={
              hasActiveFilter
                ? t('farmer.farmDiary.list.emptyFilteredSubtitle')
                : t('farmer.farmDiary.list.emptySubtitle')
            }
            style={styles.emptyStateFill}
          />
        ) : (
          <View style={styles.entriesList}>
            {filteredEntries.map((r) => {
              const { entry } = r;
              const isExpanded = expandedId === entry.id;
              const hasDetails =
                r.subActivityName !== null ||
                entry.workerCount > 0 ||
                entry.totalLabourCostPaise > 0 ||
                entry.photoCount > 0 ||
                (entry.voiceNoteDurationS !== null &&
                  entry.voiceNoteDurationS !== undefined &&
                  entry.voiceNoteDurationS > 0) ||
                (entry.notes !== null && entry.notes.trim() !== '');
              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.entryCard, isExpanded && styles.entryCardExpanded]}
                  activeOpacity={0.9}
                  onPress={() => toggleExpand(entry.id)}
                >
                  <View style={styles.entryHeaderRow}>
                    <View style={styles.entryIconBox}>
                      <r.Icon size={24} color={P.twGreen700} />
                    </View>
                    <View style={styles.entryTitleCol}>
                      <Text style={styles.entryTitle}>
                        {r.categoryName} · {r.cropName}
                      </Text>
                      <Text style={styles.entrySubtitle}>
                        {r.time !== '' ? `${r.plotName} · ${r.time}` : r.plotName}
                      </Text>
                    </View>
                    <View style={styles.entryRightCol}>
                      <Text style={[styles.entryDuration, isExpanded && styles.entryDurationActive]}>
                        {r.duration}
                      </Text>
                      {isExpanded ? (
                        <ChevronUpIcon size={20} color={P.twGray400} />
                      ) : (
                        <ChevronDownIcon size={20} color={P.twGray400} />
                      )}
                    </View>
                  </View>

                  {isExpanded && (
                    <View style={styles.entryDetails}>
                      {hasDetails ? (
                        <>
                          <View style={styles.pillsRow}>
                            {r.subActivityName !== null && (
                              <View style={styles.detailPill}>
                                <Text style={styles.detailPillText}>{r.subActivityName}</Text>
                              </View>
                            )}
                            {entry.workerCount > 0 && (
                              <View style={styles.detailPill}>
                                <UsersIcon size={12} color={P.twGray600} />
                                <Text style={styles.detailPillText}>
                                  {entry.workerCount}{' '}
                                  {entry.workerCount === 1
                                    ? t('farmer.farmDiary.list.worker')
                                    : t('farmer.farmDiary.list.workers')}
                                </Text>
                              </View>
                            )}
                            {entry.totalLabourCostPaise > 0 && (
                              <View style={styles.detailPill}>
                                <Text style={styles.detailPillText}>
                                  {t('farmer.farmDiary.list.labourCost', {
                                    amount: format(fromPaise(entry.totalLabourCostPaise)),
                                  })}
                                </Text>
                              </View>
                            )}
                            {entry.photoCount > 0 && (
                              <View style={styles.detailPill}>
                                <Text style={styles.detailPillText}>
                                  {entry.photoCount}{' '}
                                  {entry.photoCount === 1
                                    ? t('farmer.farmDiary.list.photo')
                                    : t('farmer.farmDiary.list.photos')}
                                </Text>
                              </View>
                            )}
                            {entry.voiceNoteDurationS !== null &&
                            entry.voiceNoteDurationS !== undefined &&
                            entry.voiceNoteDurationS > 0 && (
                              <TouchableOpacity
                                style={[
                                  styles.detailPill,
                                  playingEntryId === entry.id && styles.voiceNotePillActive,
                                ]}
                                activeOpacity={0.8}
                                onPress={() => {
                                  void handleVoicePillPress(entry.id);
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={t('farmer.farmDiary.list.voiceNotePillLabel', {
                                  duration: formatVoiceDuration(entry.voiceNoteDurationS),
                                })}
                              >
                                {loadingAudioEntryId === entry.id ? (
                                  <ActivityIndicator size="small" color={P.twGreen800} />
                                ) : playingEntryId === entry.id ? (
                                  <VoicePauseIcon size={12} color={P.twGreen800} />
                                ) : (
                                  <VoicePlayIcon size={12} color={P.twGreen800} />
                                )}
                                <Text style={styles.detailPillText}>
                                  {t('farmer.farmDiary.list.voiceNotePill', {
                                    duration: formatVoiceDuration(entry.voiceNoteDurationS),
                                  })}
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                          {audioError?.entryId === entry.id && (
                            <Text style={styles.voiceNoteErrorText}>{audioError.message}</Text>
                          )}
                          {entry.notes !== null && entry.notes.trim() !== '' && (
                            <Text style={styles.entryDesc}>{entry.notes}</Text>
                          )}
                        </>
                      ) : (
                        <Text style={styles.entryDesc}>{t('farmer.farmDiary.list.noDetails')}</Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ── Pinned bottom add button (empty day only) ──
          A normal flex sibling below the ScrollView, not absolutely positioned,
          so it can never cover list content. The bottom system inset is already
          reserved by the root (NavigationBarInset on Android, SafeAreaView
          padding on iOS), so it is not added again here. */}
      {showBottomAddButton && onNavigateToNewEntry && (
        <View style={styles.bottomAddBar}>
          <Button
            title={t('farmer.farmDiary.list.emptyAddEntry')}
            onPress={onNavigateToNewEntry}
            variant="primary"
            testID="farmDiary.empty.add"
          />
        </View>
      )}

      {/* ── Floating Action Button ── */}
      {showFab && (
        <TouchableOpacity style={styles.fab} activeOpacity={0.85} onPress={onNavigateToNewEntry}>
          <Text style={styles.fabIcon}>+</Text>
          <Text style={styles.fabText}>{t('farmer.farmDiary.list.newEntryFab')}</Text>
        </TouchableOpacity>
      )}

      {/* ── Field Filter Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={isFieldPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsFieldPickerOpen(false)}
      >
        <View style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsFieldPickerOpen(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{t('farmer.farmDiary.common.selectFieldModalTitle')}</Text>
              <TouchableOpacity
                onPress={() => setIsFieldPickerOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <CloseIcon size={18} color={P.twGray400} />
              </TouchableOpacity>
            </View>
            {fieldOptions.map((opt) => {
              const isSelected = selectedPlotId === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id ?? '__all__'}
                  style={[styles.modalOption, isSelected && styles.modalOptionSelected]}
                  onPress={() => {
                    setSelectedPlotId(opt.id);
                    setIsFieldPickerOpen(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.modalOptionText, isSelected && styles.modalOptionTextSelected]}>
                    {opt.label}
                  </Text>
                  {isSelected && <CheckIcon size={18} color={P.twGreen700} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* ── Crop Filter Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={isCropPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCropPickerOpen(false)}
      >
        <View style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsCropPickerOpen(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{t('farmer.farmDiary.list.selectCropModalTitle')}</Text>
              <TouchableOpacity
                onPress={() => setIsCropPickerOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <CloseIcon size={18} color={P.twGray400} />
              </TouchableOpacity>
            </View>
            {cropOptions.map((opt) => {
              const isSelected = selectedCrop === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value ?? '__all__'}
                  style={[styles.modalOption, isSelected && styles.modalOptionSelected]}
                  onPress={() => {
                    setSelectedCrop(opt.value);
                    setIsCropPickerOpen(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.modalOptionText, isSelected && styles.modalOptionTextSelected]}>
                    {opt.label}
                  </Text>
                  {isSelected && <CheckIcon size={18} color={P.twGreen700} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* ── Dynamic Calendar Modal (Before Calendar Style) ── */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={isDatePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDatePickerOpen(false)}
      >
        <View style={[styles.calModalOverlay, { paddingBottom: insets.bottom }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsDatePickerOpen(false)}
          />
          <View style={styles.calModalCard}>
            {/* Header */}
            <View style={styles.calHeader}>
              <Text style={styles.calFieldBadge}>{t('farmer.farmDiary.list.selectDateModalTitle')}</Text>
              <Text style={styles.calSelectedDateTitle}>
                {calendarDate.getDate()} {t(MONTH_KEYS[calendarDate.getMonth()] ?? MONTH_KEYS[0])} {calendarDate.getFullYear()}
              </Text>
            </View>

            {/* Navigation Row */}
            <View style={styles.calMonthNav}>
              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={handlePrevMonth}
                accessibilityLabel={t('farmer.farmDiary.common.previousMonthLabel')}
              >
                <ChevronLeftIcon size={18} color={P.deepGreen} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.calMonthYearBtn}
                onPress={() => setIsYearPickerOpen(!isYearPickerOpen)}
                activeOpacity={0.75}
              >
                <Text style={styles.calMonthYearLabel}>
                  {t(MONTH_KEYS[calendarMonth] ?? MONTH_KEYS[0])} {calendarYear}
                </Text>
                <ChevronDownIcon size={14} color={P.deepGreen} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={handleNextMonth}
                accessibilityLabel={t('farmer.farmDiary.common.nextMonthLabel')}
              >
                <ChevronRightIcon size={18} color={P.deepGreen} />
              </TouchableOpacity>
            </View>

            {/* Year Quick Selector View */}
            {isYearPickerOpen ? (
              <View style={styles.yearGridContainer}>
                <ScrollView style={styles.yearScrollView} showsVerticalScrollIndicator={true}>
                  <View style={styles.yearGrid}>
                    {Array.from({ length: 75 }).map((_, i) => {
                      const y = new Date().getFullYear() - i;
                      const isSel = calendarYear === y;
                      return (
                        <TouchableOpacity
                          key={`yr-${y}`}
                          style={[styles.yearChip, isSel && styles.yearChipActive]}
                          onPress={() => {
                            setCalendarYear(y);
                            setCalendarDate(
                              new Date(
                                y,
                                calendarMonth,
                                Math.min(
                                  calendarDate.getDate(),
                                  new Date(y, calendarMonth + 1, 0).getDate(),
                                ),
                              ),
                            );
                            setIsYearPickerOpen(false);
                          }}
                        >
                          <Text style={[styles.yearChipText, isSel && styles.yearChipTextActive]}>
                            {y}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
            ) : (
              <>
                {/* Weekdays Row */}
                <View style={styles.calWeekdaysRow}>
                  {WEEKDAY_LETTER_KEYS.map((weekdayKey, idx) => (
                    <Text key={`${weekdayKey}-${idx}`} style={styles.calWeekdayText}>
                      {t(weekdayKey)}
                    </Text>
                  ))}
                </View>

                {/* Days Grid */}
                <View style={styles.calDaysGrid}>
                  {Array.from({ length: new Date(calendarYear, calendarMonth, 1).getDay() }).map((_, idx) => (
                    <View key={`empty-${idx}`} style={styles.calDayCellEmpty} />
                  ))}
                  {Array.from({ length: new Date(calendarYear, calendarMonth + 1, 0).getDate() }).map((_, idx) => {
                    const day = idx + 1;
                    const isSelected =
                      calendarDate.getFullYear() === calendarYear &&
                      calendarDate.getMonth() === calendarMonth &&
                      calendarDate.getDate() === day;
                    const isToday =
                      new Date().getFullYear() === calendarYear &&
                      new Date().getMonth() === calendarMonth &&
                      new Date().getDate() === day;
                    const hasEntries = pickerMonth.countsByDate.has(
                      toCalendarDateString(new Date(calendarYear, calendarMonth, day)),
                    );

                    return (
                      <TouchableOpacity
                        key={`day-${day}`}
                        style={styles.calDayCell}
                        onPress={() => setCalendarDate(new Date(calendarYear, calendarMonth, day))}
                      >
                        <View
                          style={[
                            styles.calDayInner,
                            isSelected && styles.calDayInnerSelected,
                            !isSelected && isToday && styles.calDayInnerToday,
                          ]}
                        >
                          <Text
                            style={[
                              styles.calDayText,
                              isSelected && styles.calDayTextSelected,
                              !isSelected && isToday && styles.calDayTextToday,
                            ]}
                          >
                            {day}
                          </Text>
                          {hasEntries && !isSelected && (
                            <View style={styles.calEntryDot} />
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {/* Entry dots are a hint, not essential — a failure here
                    must not block picking a date. */}
                {pickerMonth.state === 'error' && (
                  <TouchableOpacity
                    style={styles.calDotsErrorRow}
                    onPress={pickerMonth.retry}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.farmDiary.common.retryDaysWithEntriesLabel')}
                  >
                    <Text style={styles.calDotsErrorText}>
                      {t('farmer.farmDiary.common.errorTapToRetry', { error: pickerMonth.error })}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}

            {/* Actions */}
            <View style={styles.calFooterActions}>
              <TouchableOpacity
                style={styles.calCancelBtn}
                onPress={() => setIsDatePickerOpen(false)}
              >
                <Text style={styles.calCancelBtnText}>{t('farmer.common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.calApplyBtn}
                onPress={handleConfirmDate}
              >
                <Text style={styles.calApplyBtnText}>{t('farmer.farmDiary.list.applyDateButton')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },
  topHeader: {
    backgroundColor: P.deepGreen,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.white,
    letterSpacing: -0.3,
  },
  headerSubtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  headerSubtitle: {
    fontSize: typography.body,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: '500',
  },
  // A filled button (not an outline ghost) so the calendar entry point is clearly visible on the green header.
  calendarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryStatsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryStatCard: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  summaryStatNumber: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.white,
    marginBottom: 2,
  },
  summaryStatLabel: {
    fontSize: typography.bodySmall,
    color: 'rgba(255,255,255,0.8)',
    fontWeight: '500',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 90,
  },
  scrollContentWithBottomButton: {
    flexGrow: 1,
    paddingBottom: spacing.lg,
  },
  emptyStateFill: {
    flex: 1,
  },
  bottomAddBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    backgroundColor: P.lightSurfaceAlt,
  },
  filtersRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  filterBtn: {
    flex: 1,
    height: 44,
    backgroundColor: P.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray200,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  filterBtnActive: {
    borderColor: P.deepGreen,
    backgroundColor: P.twGreen50,
  },
  filterBtnText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
  },
  filterBtnTextActive: {
    color: P.deepGreen,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray500,
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  entriesList: {
    gap: 12,
  },
  entryCard: {
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: P.twGray100,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  entryCardExpanded: {
    borderColor: P.twGray300,
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  entryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  entryIconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    backgroundColor: P.twGreen50,
  },
  entryTitleCol: {
    flex: 1,
  },
  entryTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.twGray900,
  },
  entrySubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 4,
  },
  entryRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  entryDuration: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGreen700,
  },
  entryDurationActive: {
    color: P.twGreen700,
  },
  entryDetails: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: P.twGray100,
    paddingTop: 16,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  detailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: P.twGray100,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  detailPillText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.twGray700,
  },
  voiceNotePillActive: {
    backgroundColor: P.mintTintBg,
    borderRadius: radius.pill,
  },
  voiceNoteErrorText: {
    fontSize: typography.caption,
    color: colors.danger,
    marginBottom: spacing.xs,
  },
  entryDesc: {
    fontSize: typography.body,
    lineHeight: 20,
    color: P.twGray600,
  },

  /* Loading / error states (same treatment as the New Entry flow) */
  statusBox: {
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray100,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  statusText: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
  },
  errorBox: {
    backgroundColor: P.twRed50,
    borderColor: P.twRed200,
  },
  errorText: {
    fontSize: typography.bodySmall,
    color: P.twRed700,
    textAlign: 'center',
  },
  retryButton: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twRed200,
  },
  retryButtonText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twRed700,
  },

  fab: {
    position: 'absolute',
    bottom: 32,
    right: 24,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twGreen700,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 28,
    shadowColor: P.twGreen800,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
    gap: 8,
  },
  fabIcon: {
    fontSize: typography.title,
    fontWeight: '600',
    color: P.white,
    lineHeight: 24,
    marginTop: -2,
  },
  fabText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },

  // Dropdown Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: P.white,
    borderRadius: 18,
    padding: 20,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.nearBlack,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  modalOptionSelected: {
    backgroundColor: P.twGreen50,
  },
  modalOptionText: {
    fontSize: typography.bodyLarge,
    color: P.twGray700,
  },
  modalOptionTextSelected: {
    fontWeight: '700',
    color: P.twGreen800,
  },

  // Calendar Modal
  calModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  calModalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: P.white,
    borderRadius: 24,
    padding: 20,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  calHeader: {
    borderBottomWidth: 1,
    borderColor: P.twGray100,
    paddingBottom: 14,
    marginBottom: 14,
  },
  calFieldBadge: {
    fontSize: typography.caption,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.brandGreen,
    marginBottom: 4,
  },
  calSelectedDateTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.nearBlack,
  },
  calMonthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  calNavBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: P.twGray100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthYearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: P.twGray100,
  },
  calMonthYearLabel: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.deepGreen,
  },
  yearGridContainer: {
    height: 220,
  },
  yearScrollView: {
    flex: 1,
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  yearChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: P.twGray100,
    borderWidth: 1,
    borderColor: P.twGray200,
    minWidth: 62,
    alignItems: 'center',
  },
  yearChipActive: {
    backgroundColor: P.deepGreen,
    borderColor: P.deepGreen,
  },
  yearChipText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray800,
  },
  yearChipTextActive: {
    color: P.white,
    fontWeight: '700',
  },
  calWeekdaysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  calWeekdayText: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray400,
  },
  calDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calDayCell: {
    width: '14.28%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayCellEmpty: {
    width: '14.28%',
    height: 40,
  },
  calDayInner: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  calDayInnerSelected: {
    backgroundColor: P.deepGreen,
  },
  calDayInnerToday: {
    borderWidth: 1.5,
    borderColor: P.twGreen700,
  },
  calDayText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray800,
  },
  calDayTextSelected: {
    fontWeight: '700',
    color: P.white,
  },
  calDayTextToday: {
    color: P.twGreen700,
    fontWeight: '700',
  },
  calEntryDot: {
    position: 'absolute',
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.brandGreen,
  },
  calDotsErrorRow: {
    marginTop: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  calDotsErrorText: {
    fontSize: typography.bodySmall,
    color: P.twRed700,
    textAlign: 'center',
  },
  calFooterActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderColor: P.twGray200,
  },
  calCancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: P.twGray300,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: P.white,
  },
  calCancelBtnText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
  },
  calApplyBtn: {
    flex: 1.4,
    backgroundColor: P.deepGreen,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  calApplyBtnText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.white,
  },
});
