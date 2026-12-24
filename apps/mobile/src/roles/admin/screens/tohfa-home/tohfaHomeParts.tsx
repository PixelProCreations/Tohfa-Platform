/**
 * Building blocks of the Tohfa Admin Home tab: the brand header, the greeting
 * card (with its refresh button), the search bar with its filter button and
 * date-range chip, the date-range modal, a summary card of label/value rows,
 * and an empty-state card. Layout
 * and styles follow the design (origin/tofhafarmfin-rbac
 * TohfaAdminDashboardScreen, Home tab); see ./tohfaHomeStyles.ts.
 */
import React from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../i18n';
import {
  CalendarIcon,
  ChevronDownIcon,
  HomeHeaderIcon,
} from './tohfaHomeIcons';
import {
  TOHFA_DATE_RANGES,
  tohfaDateRangeLabel,
  type TohfaDateRange,
  type TohfaDayPhase,
  type TohfaSummaryRowView,
  type TohfaWarehouseView,
  type TohfaWeatherView,
} from './tohfaHomeLogic';
import { AdminHomeBanner, type AdminHeaderSearchResult } from '../../components/AdminHomeBanner';
import { AdminHomeHeroCard } from '../../components/AdminHomeHeroCard';
import { tohfaHomeStyles as styles } from './tohfaHomeStyles';

export function TohfaHomeHeader({
  dateText,
  unreadCount,
  onOpenNotifications,
  onOpenProfile,
  searchQuery,
  onChangeSearchQuery,
  onOpenFilter,
  rangeLabel,
  onOpenRange,
  searchResults,
}: {
  dateText: string;
  /** Unread notifications. The design's red dot shows only for a real count above zero. */
  unreadCount: number | undefined;
  onOpenNotifications: (() => void) | undefined;
  onOpenProfile: (() => void) | undefined;
  searchQuery: string;
  onChangeSearchQuery: (next: string) => void;
  onOpenFilter: (() => void) | undefined;
  rangeLabel: string;
  onOpenRange: () => void;
  searchResults: readonly AdminHeaderSearchResult[];
}) {
  return (
    <AdminHomeBanner
      title={t('tohfaHome.header.brand')}
      dateText={dateText}
      icon={<HomeHeaderIcon size={20} />}
      showUnreadDot={unreadCount !== undefined && unreadCount > 0}
      onPressNotifications={onOpenNotifications}
      onPressProfile={onOpenProfile}
      notificationsTestID="home.header.notifications"
      profileTestID="home.header.profile"
      unreadDotTestID="home.header.unreadDot"
      notificationsAccessibilityLabel={t('tohfaHome.header.notifications')}
      profileAccessibilityLabel={t('tohfaHome.header.profile')}
      searchQuery={searchQuery}
      onChangeSearchQuery={onChangeSearchQuery}
      searchPlaceholder={t('tohfaHome.search.placeholder')}
      searchTestID="home.search.input"
      onOpenSearchFilter={onOpenFilter}
      searchFilterTestID="home.search.filter"
      searchFilterAccessibilityLabel={t('tohfaHome.search.filter')}
      searchResults={searchResults}
      searchTrailing={
        <TouchableOpacity
          testID="home.dateRange"
          style={styles.headerDateChip}
          onPress={onOpenRange}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('tohfaHome.dateRange.a11y', { range: rangeLabel })}
        >
          <CalendarIcon size={14} />
          <Text style={styles.headerDateChipText}>{rangeLabel}</Text>
          <ChevronDownIcon size={14} />
        </TouchableOpacity>
      }
    />
  );
}

export function TohfaGreetingCard({
  phase,
  phaseLabel,
  greeting,
  subtitle,
  weather,
  lastUpdatedText,
  onRefreshWeather,
  isWeatherRefreshing,
  onRefresh,
  isRefreshing,
}: {
  phase: TohfaDayPhase;
  phaseLabel: string;
  greeting: string;
  subtitle: string;
  weather: TohfaWeatherView;
  lastUpdatedText?: string | undefined;
  onRefreshWeather?: (() => void) | undefined;
  isWeatherRefreshing?: boolean | undefined;
  onRefresh: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
}) {
  return (
    <AdminHomeHeroCard
      phase={phase}
      phaseLabel={phaseLabel}
      greeting={greeting}
      subtitle={subtitle}
      weather={weather}
      onRefreshWeather={onRefreshWeather}
      isWeatherRefreshing={isWeatherRefreshing}
      lastUpdatedText={lastUpdatedText ?? t('tohfaHome.greeting.lastUpdated', { value: t('tohfaHome.dash') })}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      refreshAccessibilityLabel={t('tohfaHome.greeting.refresh')}
      refreshTestID="home.refresh"
      weatherTestID="home.weatherStrip"
      style={styles.heroOuterMargin}
    />
  );
}

export interface SummaryRowDef {
  label: string;
  value: string;
  big?: boolean;
}

/**
 * The design's summary card: rows split by hairlines. Pressable (and given
 * `testID`) only when the host can open the overview behind it; otherwise a
 * plain card with the same look.
 */
export function TohfaSummaryCard({
  rows,
  onPress,
  testID,
  accessibilityLabel,
  spaced,
}: {
  rows: readonly SummaryRowDef[];
  onPress: (() => void) | undefined;
  testID: string;
  accessibilityLabel: string;
  spaced?: boolean;
}) {
  const body = rows.map((row, i) => (
    <React.Fragment key={row.label}>
      {i > 0 ? <View style={styles.summaryDivider} /> : null}
      <View style={styles.summaryRow}>
        <Text style={styles.summaryRowLabel}>{row.label}</Text>
        <Text testID="home.summary.value" style={row.big ? styles.summaryOrderValueBig : styles.summaryRowValue}>
          {row.value}
        </Text>
      </View>
    </React.Fragment>
  ));
  const style = [styles.summaryListCard, spaced && styles.summaryListCardSpaced];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <TouchableOpacity
      testID={testID}
      style={style}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {body}
    </TouchableOpacity>
  );
}

export function TohfaSectionHeader({
  title,
  onOpen,
  openTestID,
  openA11y,
}: {
  title: string;
  onOpen?: (() => void) | undefined;
  openTestID?: string;
  openA11y?: string;
}) {
  if (!onOpen) return <Text style={styles.sectionHeading}>{title}</Text>;
  return (
    <View style={styles.sectionHeaderRow}>
      <Text style={styles.sectionHeading}>{title}</Text>
      <TouchableOpacity testID={openTestID} onPress={onOpen} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={openA11y}>
        <Text style={styles.sectionOpenLink}>{t('tohfaHome.section.open')}</Text>
      </TouchableOpacity>
    </View>
  );
}

export function TohfaEmptyCard({ text }: { text: string }) {
  return (
    <View style={styles.emptyCard}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

export function TohfaWarehouseList({
  items,
  onPress,
  onPressItem,
}: {
  items: readonly TohfaWarehouseView[];
  /** The whole card (all warehouses). */
  onPress?: (() => void) | undefined;
  /** One warehouse row: opens that warehouse. Without it rows are not pressable on their own. */
  onPressItem?: ((warehouseId: string) => void) | undefined;
}) {
  const rows = items.map((w, i) => {
    const body = (
      <>
        <View style={styles.warehouseTextCol}>
          <Text style={styles.warehouseName}>{w.name}</Text>
          <Text style={styles.warehouseMeta}>{w.meta}</Text>
        </View>
        <View style={styles.warehouseBadgePill}>
          <Text style={styles.warehouseBadgeText}>{w.kindLabel}</Text>
        </View>
      </>
    );
    return (
      <React.Fragment key={w.id}>
        {i > 0 ? <View style={styles.summaryDivider} /> : null}
        {onPressItem ? (
          <TouchableOpacity
            testID={`home.warehouse.row.${w.id}`}
            style={styles.warehouseRow}
            onPress={() => onPressItem(w.id)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={w.name}
          >
            {body}
          </TouchableOpacity>
        ) : (
          <View testID={`home.warehouse.row.${w.id}`} style={styles.warehouseRow}>
            {body}
          </View>
        )}
      </React.Fragment>
    );
  });
  if (!onPress) return <View style={styles.summaryListCard}>{rows}</View>;
  return (
    <TouchableOpacity
      testID="home.warehouse.card"
      style={styles.summaryListCard}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
    >
      {rows}
    </TouchableOpacity>
  );
}

export function TohfaActivityList({
  rows,
  onPress,
}: {
  rows: readonly TohfaSummaryRowView[];
  onPress?: (() => void) | undefined;
}) {
  const body = rows.map((row, i) => (
    <React.Fragment key={`${row.label}-${i}`}>
      {i > 0 ? <View style={styles.summaryDivider} /> : null}
      <View testID="home.activity.row" style={styles.activityRow}>
        <Text style={styles.activityTitle}>{row.label}</Text>
        <Text style={styles.activityMeta}>{row.value}</Text>
      </View>
    </React.Fragment>
  ));
  if (!onPress) return <View style={styles.summaryListCard}>{body}</View>;
  return (
    <TouchableOpacity
      testID="home.activity.card"
      style={styles.summaryListCard}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
    >
      {body}
    </TouchableOpacity>
  );
}

/** The design's "Select Time Period" modal. Picking a range only changes the chip (state). */
export function TohfaDateRangeModal({
  visible,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selected: TohfaDateRange;
  onSelect: (range: TohfaDateRange) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity testID="home.dateRange.backdrop" style={styles.modalBackdrop} activeOpacity={1} onPress={onClose}>
        <View style={styles.datePickerModalContent}>
          <Text style={styles.modalSheetTitle}>{t('tohfaHome.dateRange.title')}</Text>
          {TOHFA_DATE_RANGES.map((range) => {
            const isSelected = range === selected;
            return (
              <TouchableOpacity
                key={range}
                testID={`home.dateRange.option.${range}`}
                style={[styles.datePickerOption, isSelected && styles.datePickerOptionSelected]}
                onPress={() => onSelect(range)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
              >
                <Text style={[styles.datePickerOptionText, isSelected && styles.datePickerOptionTextSelected]}>
                  {tohfaDateRangeLabel(range)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}
