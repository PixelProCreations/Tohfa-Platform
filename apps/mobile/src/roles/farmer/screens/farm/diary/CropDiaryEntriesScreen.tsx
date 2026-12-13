import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView, appAlert } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, typography } from '../../../theme';
import { listDiaryEntries, type DiaryEntrySummary } from '../../../api/farmDiary';
import type { CropItem } from '../crops/ProduceCalendarScreen';
import { cropDisplayTitle } from '../crops/cropItems';
import {
  resolveDiaryEntry,
  useDiaryReferenceData,
  type IconComponentType,
  type LoadState,
} from './diaryLookups';

// ─────────────────────────────────────────────
// Inline Vector Icons (strictly no emojis, no raw hex)
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.twGray800 }: { size?: number; color?: string }) {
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

function CalendarIcon({ size = 18, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="3" stroke={color} strokeWidth="2" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function ClockIcon({ size = 18, color = P.twBlue600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Path
        d="M12 7v5l3 3"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function PlusIcon({ size = 22, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 5v14M5 12h14"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Types & data loading
// ─────────────────────────────────────────────

/** One diary row as the list renders it, resolved from a real DiaryEntrySummary. */
export interface DiaryEntryItem {
  id: string;
  categoryKey: string;
  categoryName: string;
  Icon: IconComponentType;
  title: string;
  timestamp: string;
  /** null when the farmer logged no note; rendered as an em-dash, never invented. */
  note: string | null;
  duration: string;
}

/** Filter-pill value meaning "no category filter". */
const ALL_FILTER = 'all';

/** Server max page size; see ListDiaryEntriesQuery in farm-diary.schema.ts. */
const ENTRIES_PAGE_LIMIT = 100;
/** Guard against a runaway cursor loop. */
const MAX_ENTRY_PAGES = 10;
const MS_PER_DAY = 86_400_000;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * GET /farmers/me/diary/entries has no `farmCropId` filter (only date / month /
 * plotId / categoryKey), and a crop screen only has the crop's id, not its plot
 * id. So this follows the cursor over the farmer's entries and the screen
 * narrows to the crop client-side.
 */
async function fetchAllEntries(signal: AbortSignal): Promise<DiaryEntrySummary[]> {
  const all: DiaryEntrySummary[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_ENTRY_PAGES; page++) {
    const res = await listDiaryEntries(
      { limit: ENTRIES_PAGE_LIMIT, ...(cursor !== undefined ? { cursor } : {}) },
      signal,
    );
    all.push(...res.items);
    if (!res.page.hasMore || res.page.nextCursor === null) break;
    cursor = res.page.nextCursor;
  }
  return all;
}

/** `YYYY-MM-DD` → local-midnight Date, or null on malformed input. */
function parseDateOnly(ymd: string): Date | null {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/** `2026-07-15` → "15 Jul". Empty string on malformed input. */
function formatActivityDate(ymd: string): string {
  const date = parseDateOnly(ymd);
  if (date === null) return '';
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()] ?? ''}`;
}

/** Whole local days between `ymd` and today, never negative; null on malformed input. */
function daysSince(ymd: string): number | null {
  const date = parseDateOnly(ymd);
  if (date === null) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - date.getTime()) / MS_PER_DAY));
}

export interface CropDiaryEntriesScreenProps {
  crop?: CropItem | null;
  onBack?: () => void;
  onNewEntry?: () => void;
}

export function CropDiaryEntriesScreen({
  crop,
  onBack,
  onNewEntry,
}: CropDiaryEntriesScreenProps): React.JSX.Element {
  const [activeFilter, setActiveFilter] = useState<string>(ALL_FILTER);
  const [entriesState, setEntriesState] = useState<LoadState>('loading');
  const [entries, setEntries] = useState<DiaryEntrySummary[]>([]);
  const [reloadKey, setReloadKey] = useState<number>(0);
  // Category / sub-activity names are not on the entry, only their keys.
  const ref = useDiaryReferenceData();

  const cropId = crop?.id;

  useEffect(() => {
    const controller = new AbortController();
    setEntriesState('loading');
    fetchAllEntries(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        // With no crop in scope (the route can pass null) show the farmer's whole log.
        setEntries(cropId === undefined ? items : items.filter((e) => e.farmCropId === cropId));
        setActiveFilter(ALL_FILTER);
        setEntriesState('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEntries([]);
        setEntriesState('error');
      });
    return () => controller.abort();
  }, [cropId, reloadKey]);

  // Handle Android hardware back
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  const cropName = crop?.name ?? '—';
  const variety = crop?.variety ?? '—';
  const zone = crop?.zoneShort || crop?.zone || '—';
  // Owner 2026-12-14: the crop name once when there is no seed variety of the farmer's own.
  const subtitle = `${cropDisplayTitle(cropName, variety)} · ${zone}`;

  const isLoading = entriesState === 'loading' || ref.state === 'loading';
  const hasError = !isLoading && (entriesState === 'error' || ref.state === 'error');

  const rows: DiaryEntryItem[] = useMemo(() => {
    const noCropNames = new Map<string, string>();
    return [...entries]
      .sort((a, b) =>
        a.activityOn === b.activityOn
          ? b.loggedAt.localeCompare(a.loggedAt)
          : b.activityOn.localeCompare(a.activityOn),
      )
      .map((entry) => {
        const r = resolveDiaryEntry(entry, ref, noCropNames);
        return {
          id: entry.id,
          categoryKey: entry.categoryKey,
          categoryName: r.categoryName,
          Icon: r.Icon,
          title: r.subActivityName ?? r.categoryName,
          timestamp: [formatActivityDate(entry.activityOn), r.time].filter(Boolean).join(' · '),
          note: entry.notes,
          duration: r.duration,
        };
      });
  }, [entries, ref]);

  // Filter pills come from the categories this crop's entries actually use.
  const filterOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of rows) if (!seen.has(row.categoryKey)) seen.set(row.categoryKey, row.categoryName);
    return [...seen].map(([key, name]) => ({ key, name }));
  }, [rows]);

  const filteredEntries =
    activeFilter === ALL_FILTER ? rows : rows.filter((row) => row.categoryKey === activeFilter);

  const latestActivityOn = entries.reduce<string | null>(
    (latest, e) => (latest === null || e.activityOn > latest ? e.activityOn : latest),
    null,
  );
  const sinceLastDays = latestActivityOn === null ? null : daysSince(latestActivityOn);
  const sinceLastLabel =
    sinceLastDays === null
      ? '—'
      : sinceLastDays === 0
        ? t('farmer.cropDiary.sinceLastEntry.today')
        : t(
            sinceLastDays === 1
              ? 'farmer.cropDiary.sinceLastEntry.day'
              : 'farmer.cropDiary.sinceLastEntry.days',
            { count: sinceLastDays },
          );

  const handleRetry = () => {
    if (ref.state === 'error') ref.retry();
    setReloadKey((k) => k + 1);
  };

  const handleFabPress = () => {
    if (onNewEntry) {
      onNewEntry();
    } else {
      appAlert('New Diary Entry', `Add a new activity log for ${cropName} (${zone})`);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.paleStoneBg} />

      <View style={styles.container}>
        {/* ── Header ── */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.7}
            hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowBackIcon size={20} color={P.twGray800} />
          </TouchableOpacity>

          <View style={styles.headerTitleCol}>
            <Text style={styles.headerTitle}>{t('farmer.cropDiary.title')}</Text>
            <Text style={styles.headerSubtitle}>{subtitle}</Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {isLoading ? (
            <View style={styles.stateBlock}>
              <ActivityIndicator size="large" color={P.deepGreen} />
            </View>
          ) : hasError ? (
            <View style={styles.stateBlock}>
              <Text style={styles.stateTitle}>{t('farmer.cropDiary.loadError')}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={handleRetry}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.common.retry')}
              >
                <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* ── Top Stat Cards ── */}
              <View style={styles.statsRow}>
                {/* Card 1: Entries Logged */}
                <View style={styles.statCard}>
                  <View style={[styles.statIconBadge, { backgroundColor: P.twGreen100 }]}>
                    <CalendarIcon size={18} color={P.twGreen700} />
                  </View>
                  <Text style={styles.statValue}>{rows.length}</Text>
                  <Text style={styles.statLabel}>{t('farmer.cropDiary.statEntries')}</Text>
                </View>

                {/* Card 2: Days Since Last Entry */}
                <View style={styles.statCard}>
                  <View style={[styles.statIconBadge, { backgroundColor: P.twBlue50 }]}>
                    <ClockIcon size={18} color={P.twBlue600} />
                  </View>
                  <Text style={styles.statValue}>{sinceLastLabel}</Text>
                  <Text style={styles.statLabel}>{t('farmer.cropDiary.statSinceLast')}</Text>
                </View>
              </View>

              {rows.length === 0 ? (
                <View style={styles.stateBlock}>
                  <Text style={styles.stateTitle}>{t('farmer.farmDiary.list.emptyTitle')}</Text>
                  <Text style={styles.stateSubtitle}>{t('farmer.cropDiary.emptySubtitle')}</Text>
                </View>
              ) : (
                <>
                  {/* ── Filter Pills (categories this crop's entries use) ── */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRow}
                  >
                    {[{ key: ALL_FILTER, name: t('farmer.cropDiary.filterAll') }, ...filterOptions].map(
                      (filter) => {
                        const isSelected = activeFilter === filter.key;
                        return (
                          <TouchableOpacity
                            key={filter.key}
                            style={[
                              styles.filterChip,
                              isSelected ? styles.filterChipActive : styles.filterChipInactive,
                            ]}
                            onPress={() => setActiveFilter(filter.key)}
                            activeOpacity={0.75}
                          >
                            <Text
                              style={[
                                styles.filterChipText,
                                isSelected ? styles.filterChipTextActive : styles.filterChipTextInactive,
                              ]}
                            >
                              {filter.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      },
                    )}
                  </ScrollView>

                  {/* ── Diary Activity Cards List ── */}
                  <View style={styles.entriesList}>
                    {filteredEntries.map((item) => {
                      const fullSubtitle = [item.timestamp, item.note ?? '—'].filter(Boolean).join(' · ');
                      return (
                        <View key={item.id} style={styles.entryCard}>
                          {/* Category Icon Badge (icon comes from the taxonomy's iconKey) */}
                          <View style={[styles.entryIconBadge, { backgroundColor: P.twGreen100 }]}>
                            <item.Icon size={18} color={P.twGreen700} />
                          </View>

                          <View style={styles.entryTextCol}>
                            <Text style={styles.entryTitle}>{item.title}</Text>
                            <Text style={styles.entrySubtitle}>{fullSubtitle}</Text>
                          </View>

                          <Text style={styles.entryDurationText}>{item.duration}</Text>
                        </View>
                      );
                    })}
                  </View>
                </>
              )}
            </>
          )}

          <View style={styles.bottomSpacer} />
        </ScrollView>

        {/* ── Floating Action Button (FAB) ── */}
        <TouchableOpacity
          style={styles.fabButton}
          onPress={handleFabPress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add diary entry"
        >
          <PlusIcon size={24} color={P.white} />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────
// Stylesheet (strictly no raw hex literals)
// ─────────────────────────────────────────────

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
  },
  container: {
    flex: 1,
    backgroundColor: P.paleStoneBg,
    position: 'relative',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: P.paleStoneBg,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.ink,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.twGray500,
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 90,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 18,
  },
  statCard: {
    flex: 1,
    backgroundColor: P.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 1,
  },
  statIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  statValue: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.ink,
  },
  statLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.twGray500,
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 16,
  },
  filterChip: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 20,
  },
  filterChipActive: {
    backgroundColor: P.deepGreen,
  },
  filterChipInactive: {
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray300,
  },
  filterChipText: {
    fontSize: typography.body,
  },
  filterChipTextActive: {
    color: P.white,
    fontWeight: '700',
  },
  filterChipTextInactive: {
    color: P.twGray700,
    fontWeight: '600',
  },
  entriesList: {
    gap: 10,
  },
  entryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    paddingHorizontal: 14,
    paddingVertical: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 1,
  },
  entryIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entryTextCol: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  entryTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.ink,
  },
  entrySubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  entryDurationText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGreen700,
  },
  stateBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  stateTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.ink,
    textAlign: 'center',
  },
  stateSubtitle: {
    fontSize: typography.body,
    color: P.twGray500,
    textAlign: 'center',
    marginTop: 6,
  },
  retryButton: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: P.deepGreen,
  },
  retryButtonText: {
    color: P.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  bottomSpacer: {
    height: 20,
  },
  fabButton: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: P.deepGreen,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
});
