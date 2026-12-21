import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon, SkeletonScreen } from '@tohfa/mobile-ui';
import { getLocale, t } from '../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { CropCategoryChips } from '../farm/crops/CropCategoryChips';
import { cropCategoryLabel } from '../farm/crops/cropCategories';
import { CropThumb } from '../farm/crops/CropThumb';
import { TohfaCalendarMonthGrid } from './TohfaCalendarMonthGrid';
import { dayItemsOf, weekdayOfIso } from './tohfaCalendarGrid';
import { cropDisplayName, type CalendarCrop, type OwnHarvestRow, type PlatformEventRow } from './tohfaCalendarLogic';
import {
  cropRowA11yLabel,
  cropRowSubtitle,
  dayTitle,
  eventTypeLabel,
  formatDayMonth,
  harvestDateText,
  monthName,
  ownRowA11yLabel,
  plantingStatusLabel,
  yearMonthLabel,
} from './tohfaCalendarText';
import type { MonthListKey, TohfaCalendarCrops } from './useTohfaCalendarCrops';

/**
 * BR-290 (brief 19, M2): the crop calendar on the TOHFA Calendar screen, above
 * the community block. Month picker, (BR-292) the month grid, category chips,
 * then (BR-291) the month's TOHFA events, the farmer's own harvests, crops good
 * to sow and crops in their harvest season. A tapped day of the grid replaces
 * the chips and the month lists with that day's items until it is tapped again
 * or "Show whole month" is pressed.
 *
 * Design pending: there is no owner design for this section. It is built only
 * from pieces already on this screen and the farmer crop screens (the section
 * label, white bordered cards, the stateCard look, CropCategoryChips,
 * CropThumb, SkeletonScreen) and existing theme tokens; no new colour.
 *
 * BR-293 (owner request 2026-12-10, "accordion type button"): "Your harvests",
 * "Good to sow" and "Harvest season" each open and close under a tappable
 * header (title, count, chevron). No shared accordion exists in the app; the
 * header follows the farmer Help Center FAQ rows (AboutSupportScreen): a
 * full-width row, bold title, chevron down when closed and up when open, body
 * mounted only when open, no animation (the app uses no LayoutAnimation).
 * Which lists start open is TOHFA_CALENDAR_DEFAULT_OPEN in the hook. The day
 * list (BR-292) is not an accordion.
 *
 * Renders only host components the screen's tests already mock (View, Text,
 * TouchableOpacity, ActivityIndicator, Image via CropThumb) and Svg/Path.
 */
export interface TohfaCalendarCropsSectionProps {
  calendar: TohfaCalendarCrops;
  onOpenCrop: (crop: CalendarCrop) => void;
}

type ListKey = 'sow' | 'harvest';

type ChevronDirection = 'left' | 'right' | 'up' | 'down';
const CHEVRON_PATHS: Record<ChevronDirection, string> = {
  left: 'M15 18L9 12L15 6',
  right: 'M9 18L15 12L9 6',
  // BR-293 accordion header: down when closed, up when open.
  down: 'M6 9L12 15L18 9',
  up: 'M18 15L12 9L6 15',
};

/** Month-picker, header and accordion chevron (left is the calendar screen's back chevron). */
export const ChevronIcon = ({ direction, color }: { direction: ChevronDirection; color: string }) => (
  <Svg width={spacing.input} height={spacing.input} viewBox="0 0 24 24" fill="none">
    <Path
      d={CHEVRON_PATHS[direction]}
      stroke={color}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** The crop's picture, or the seedling glyph in a tinted circle when it has none (or the URL expired). */
export function Thumb({ uri, label }: { uri: string | null; label: string }): React.JSX.Element {
  return (
    <View style={styles.thumbBox}>
      <CropThumb
        uri={uri}
        label={label}
        fallback={
          <View style={styles.thumbFallback}>
            <Icon name="eco" size={spacing.input} color={colors.brandGreen} />
          </View>
        }
      />
    </View>
  );
}

export function TohfaCalendarCropsSection({ calendar, onOpenCrop }: TohfaCalendarCropsSectionProps): React.JSX.Element {
  const locale = getLocale();
  const month = monthName(calendar.ym.month);
  const cropsById = new Map(calendar.crops.map((c) => [c.id, c]));

  const renderCropRow = (list: ListKey, crop: CalendarCrop, isLast: boolean): React.JSX.Element => {
    const name = cropDisplayName(crop, locale);
    const category = cropCategoryLabel(crop);
    return (
      <TouchableOpacity
        key={crop.id}
        testID={`tohfaCalendar.crops.row.${list}.${crop.id}`}
        style={[styles.row, !isLast && styles.rowBorder]}
        onPress={() => onOpenCrop(crop)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={cropRowA11yLabel(name, category, crop.season)}
      >
        <Thumb uri={crop.imageUrl} label={name} />
        <View style={styles.rowText}>
          <Text style={styles.rowName}>{name}</Text>
          {category !== null ? <Text style={styles.rowCategory}>{category}</Text> : null}
          <Text style={styles.rowSub}>{cropRowSubtitle(crop.season)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  // `idPrefix`: the month list and the day list (BR-292) render the same row under their own testIDs.
  const renderOwnRow = (row: OwnHarvestRow, isLast: boolean, idPrefix = 'tohfaCalendar.crops.own'): React.JSX.Element => {
    const p = row.planting;
    const name = cropDisplayName({ name: p.cropName, nameTa: p.cropNameTa }, locale);
    const crop = cropsById.get(p.cropMasterId);
    const harvest = harvestDateText(row.date === null ? null : { date: row.date, estimated: row.estimated });
    return (
      <TouchableOpacity
        key={p.farmCropId}
        testID={`${idPrefix}.${p.farmCropId}`}
        style={[styles.row, !isLast && styles.rowBorder]}
        // A planting of a crop type no longer in the crop master has no detail to open.
        onPress={crop === undefined ? undefined : () => onOpenCrop(crop)}
        disabled={crop === undefined}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ disabled: crop === undefined }}
        accessibilityLabel={ownRowA11yLabel(name, p.plotName, plantingStatusLabel(p.status), harvest)}
      >
        <Thumb uri={p.cropImageUrl} label={name} />
        <View style={styles.rowText}>
          <Text style={styles.rowName}>{name}</Text>
          <Text style={styles.rowCategory}>
            {p.plotName}
            {t('farmer.tohfaCalendar.crops.row.separator')}
            {plantingStatusLabel(p.status)}
          </Text>
          <Text style={[styles.rowSub, styles.harvestText]}>{harvest}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderEventRow = (event: PlatformEventRow, isLast: boolean, idPrefix = 'tohfaCalendar.crops.event'): React.JSX.Element => {
    const details = [eventTypeLabel(event.eventType), formatDayMonth(event.date)];
    if (event.startTime !== null) {
      details.push(
        event.endTime === null
          ? event.startTime
          : t('farmer.tohfaCalendar.crops.event.time', { start: event.startTime, end: event.endTime }),
      );
    }
    if (event.locationName !== null) details.push(event.locationName);
    return (
      <View key={event.id} testID={`${idPrefix}.${event.id}`} style={[styles.row, !isLast && styles.rowBorder]}>
        <View style={styles.thumbFallback}>
          <Icon name="calendar_month" size={spacing.input} color={colors.brandGreen} />
        </View>
        <View style={styles.rowText}>
          {/* Admin text, shown as typed (not translated). */}
          <Text style={styles.rowName}>{event.title}</Text>
          <Text style={styles.rowSub}>{details.join(t('farmer.tohfaCalendar.crops.row.separator'))}</Text>
          {event.description !== null ? <Text style={styles.rowCategory}>{event.description}</Text> : null}
        </View>
      </View>
    );
  };

  const emptyLine = (testID: string, text: string): React.JSX.Element => (
    <Text testID={testID} style={styles.emptyText}>
      {text}
    </Text>
  );

  const inlineError = (testID: string, text: string, onRetry: () => void): React.JSX.Element => (
    <View style={styles.inlineError}>
      <Text style={styles.emptyText}>{text}</Text>
      <TouchableOpacity testID={testID} style={styles.retryButton} onPress={onRetry} activeOpacity={0.7} accessibilityRole="button">
        <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
      </TouchableOpacity>
    </View>
  );

  /**
   * BR-293: the tappable header of a month list. `count` is null while the
   * list's data is not loaded (no number is shown then).
   */
  const renderAccordionHeader = (key: MonthListKey, title: string, count: number | null): React.JSX.Element => {
    const open = calendar.openLists[key];
    const countText =
      count === null
        ? null
        : count === 1
          ? t('farmer.tohfaCalendar.crops.accordion.count.one')
          : t('farmer.tohfaCalendar.crops.accordion.count.many', { count });
    const stateText = open ? t('farmer.tohfaCalendar.crops.accordion.expanded') : t('farmer.tohfaCalendar.crops.accordion.collapsed');
    const label = [title, countText, stateText]
      .filter((part): part is string => part !== null)
      .join(t('farmer.tohfaCalendar.crops.listSeparator'));
    return (
      <TouchableOpacity
        testID={`tohfaCalendar.crops.section.${key}.header`}
        style={styles.accordionHeader}
        onPress={() => calendar.toggleList(key)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label}
      >
        <Text style={styles.accordionTitle}>{title}</Text>
        {count === null ? null : (
          <View style={styles.countBadge}>
            <Text testID={`tohfaCalendar.crops.section.${key}.count`} style={styles.countBadgeText}>
              {count}
            </Text>
          </View>
        )}
        <ChevronIcon direction={open ? 'up' : 'down'} color={open ? colors.brandGreen : colors.textSubtle} />
      </TouchableOpacity>
    );
  };

  const renderEvents = (): React.JSX.Element => (
    <View testID="tohfaCalendar.crops.section.events" style={styles.card}>
      <Text style={styles.cardTitle}>{t('farmer.tohfaCalendar.crops.section.events', { month })}</Text>
      {calendar.eventsState === 'loading' ? <ActivityIndicator color={colors.brandGreen} /> : null}
      {calendar.eventsState === 'error'
        ? inlineError('tohfaCalendar.crops.events.retry', t('farmer.tohfaCalendar.crops.eventsError'), calendar.retryEvents)
        : null}
      {calendar.eventsState === 'ready'
        ? calendar.events.length === 0
          ? emptyLine('tohfaCalendar.crops.empty.events', t('farmer.tohfaCalendar.crops.empty.events', { month }))
          : calendar.events.map((e, i) => renderEventRow(e, i === calendar.events.length - 1))
        : null}
    </View>
  );

  const renderOwn = (): React.JSX.Element | null => {
    // D5: hidden when the farmer has no plantings at all.
    if (calendar.plantingsState === 'ready' && calendar.plantings.length === 0) return null;
    const rows = calendar.view.yourHarvests;
    const ready = calendar.plantingsState === 'ready';
    return (
      <View testID="tohfaCalendar.crops.section.own" style={styles.card}>
        {renderAccordionHeader('own', t('farmer.tohfaCalendar.crops.section.yourHarvests', { month }), ready ? rows.length : null)}
        {calendar.openLists.own ? (
          <View testID="tohfaCalendar.crops.section.own.body" style={styles.accordionBody}>
            {calendar.plantingsState === 'loading' ? <ActivityIndicator color={colors.brandGreen} /> : null}
            {calendar.plantingsState === 'error'
              ? inlineError('tohfaCalendar.crops.own.retry', t('farmer.tohfaCalendar.crops.ownLoadError'), calendar.retryPlantings)
              : null}
            {ready ? (
              <>
                {rows.length === 0
                  ? emptyLine('tohfaCalendar.crops.empty.own', t('farmer.tohfaCalendar.crops.empty.yourHarvests', { month }))
                  : rows.map((r, i) => renderOwnRow(r, i === rows.length - 1))}
                {calendar.plantingsComplete ? null : (
                  <Text testID="tohfaCalendar.crops.own.incomplete" style={styles.emptyText}>
                    {t('farmer.tohfaCalendar.crops.ownIncomplete')}
                  </Text>
                )}
              </>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  const renderList = (list: ListKey): React.JSX.Element => {
    const crops = list === 'sow' ? calendar.view.sow : calendar.view.harvest;
    const title =
      list === 'sow'
        ? t('farmer.tohfaCalendar.crops.section.sow', { month })
        : t('farmer.tohfaCalendar.crops.section.harvest', { month });
    return (
      <View testID={`tohfaCalendar.crops.section.${list}`} style={styles.card}>
        {renderAccordionHeader(list, title, crops.length)}
        {calendar.openLists[list] ? (
          <View testID={`tohfaCalendar.crops.section.${list}.body`} style={styles.accordionBody}>
            {crops.length === 0
              ? emptyLine(
                  `tohfaCalendar.crops.empty.${list}`,
                  list === 'sow'
                    ? t('farmer.tohfaCalendar.crops.empty.sow', { month })
                    : t('farmer.tohfaCalendar.crops.empty.harvest', { month }),
                )
              : crops.map((c, i) => renderCropRow(list, c, i === crops.length - 1))}
          </View>
        ) : null}
      </View>
    );
  };

  /** BR-292 item 5: the tapped day's harvests and events, under the grid. */
  const renderDay = (iso: string): React.JSX.Element => {
    const items = dayItemsOf(calendar.days, iso);
    const rows: Array<{ key: string; render: (isLast: boolean) => React.JSX.Element }> = [
      ...items.harvests.map((h) => ({
        key: `h-${h.planting.farmCropId}`,
        render: (isLast: boolean) => renderOwnRow(h, isLast, 'tohfaCalendar.crops.day.own'),
      })),
      ...items.events.map((e) => ({
        key: `e-${e.id}`,
        render: (isLast: boolean) => renderEventRow(e, isLast, 'tohfaCalendar.crops.day.event'),
      })),
    ];
    // "Nothing on this day" only when both sources answered; a failed or pending source says so instead.
    const settled = calendar.plantingsState === 'ready' && calendar.eventsState === 'ready';
    return (
      <View testID="tohfaCalendar.crops.day" style={styles.card}>
        <View style={styles.dayHeader}>
          <Text style={[styles.cardTitle, styles.dayTitle]}>{dayTitle(iso, weekdayOfIso(iso))}</Text>
          <TouchableOpacity
            testID="tohfaCalendar.crops.day.showMonth"
            style={styles.todayChip}
            hitSlop={CHIP_HIT_SLOP}
            onPress={calendar.clearDay}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.todayChipText}>{t('farmer.tohfaCalendar.crops.day.showMonth')}</Text>
          </TouchableOpacity>
        </View>
        {calendar.plantingsState === 'loading' || calendar.eventsState === 'loading' ? (
          <ActivityIndicator color={colors.brandGreen} />
        ) : null}
        {calendar.plantingsState === 'error'
          ? inlineError('tohfaCalendar.crops.day.own.retry', t('farmer.tohfaCalendar.crops.ownLoadError'), calendar.retryPlantings)
          : null}
        {calendar.eventsState === 'error'
          ? inlineError('tohfaCalendar.crops.day.events.retry', t('farmer.tohfaCalendar.crops.eventsError'), calendar.retryEvents)
          : null}
        {rows.map((r, i) => (
          <React.Fragment key={r.key}>{r.render(i === rows.length - 1)}</React.Fragment>
        ))}
        {settled && rows.length === 0 ? emptyLine('tohfaCalendar.crops.day.empty', t('farmer.tohfaCalendar.crops.day.empty')) : null}
      </View>
    );
  };

  const renderBody = (): React.JSX.Element => {
    if (calendar.state === 'loading') {
      return (
        <View testID="tohfaCalendar.crops.loading" style={styles.stateCard}>
          <SkeletonScreen variant="list" screenName="TohfaCalendarCropsSection" label={t('farmer.common.loading')} />
        </View>
      );
    }
    if (calendar.state === 'error') {
      return (
        <View testID="tohfaCalendar.crops.error" style={styles.stateCard}>
          <Text style={styles.stateText}>{t('farmer.tohfaCalendar.crops.loadError')}</Text>
          <TouchableOpacity
            testID="tohfaCalendar.crops.retry"
            style={styles.retryButton}
            onPress={calendar.retry}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <>
        <TohfaCalendarMonthGrid
          ym={calendar.ym}
          today={calendar.today}
          days={calendar.days}
          selectedDay={calendar.selectedDay}
          onSelectDay={calendar.selectDay}
        />
        {calendar.selectedDay !== null ? renderDay(calendar.selectedDay) : renderMonth()}
      </>
    );
  };

  const renderMonth = (): React.JSX.Element => {
    return (
      <>
        <CropCategoryChips
          categories={calendar.categories}
          selected={calendar.category}
          onChange={calendar.setCategory}
          testID="tohfaCalendar.crops"
        />
        {renderEvents()}
        {renderOwn()}
        {renderList('sow')}
        {renderList('harvest')}
      </>
    );
  };

  return (
    <View testID="tohfaCalendar.crops">
      <Text style={styles.sectionLabel}>{t('farmer.tohfaCalendar.crops.title')}</Text>

      {/* D7: month picker, today's month (Asia/Kolkata) +/- 12 */}
      <View style={styles.monthRow}>
        <TouchableOpacity
          testID="tohfaCalendar.crops.month.prev"
          style={[styles.monthButton, !calendar.canPrev && styles.monthButtonDisabled]}
          hitSlop={MONTH_BUTTON_HIT_SLOP}
          onPress={calendar.prevMonth}
          disabled={!calendar.canPrev}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.tohfaCalendar.crops.month.prev')}
          accessibilityState={{ disabled: !calendar.canPrev }}
        >
          <ChevronIcon direction="left" color={calendar.canPrev ? colors.brandGreen : colors.textSubtle} />
        </TouchableOpacity>
        <Text testID="tohfaCalendar.crops.month.label" style={styles.monthLabel}>
          {yearMonthLabel(calendar.ym)}
        </Text>
        <TouchableOpacity
          testID="tohfaCalendar.crops.month.next"
          style={[styles.monthButton, !calendar.canNext && styles.monthButtonDisabled]}
          hitSlop={MONTH_BUTTON_HIT_SLOP}
          onPress={calendar.nextMonth}
          disabled={!calendar.canNext}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.tohfaCalendar.crops.month.next')}
          accessibilityState={{ disabled: !calendar.canNext }}
        >
          <ChevronIcon direction="right" color={calendar.canNext ? colors.brandGreen : colors.textSubtle} />
        </TouchableOpacity>
        {calendar.isThisMonth ? null : (
          <TouchableOpacity
            testID="tohfaCalendar.crops.month.today"
            style={styles.todayChip}
            hitSlop={CHIP_HIT_SLOP}
            onPress={calendar.thisMonth}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.todayChipText}>{t('farmer.tohfaCalendar.crops.month.today')}</Text>
          </TouchableOpacity>
        )}
      </View>

      {renderBody()}
    </View>
  );
}

/**
 * BR-294 item 6: touch areas of at least MIN_TOUCH_TARGET without changing what
 * is drawn. The round month buttons get the missing size as hitSlop. The
 * chips are at least their font size plus their padding tall (more with the
 * line height), and get the rest up to MIN_TOUCH_TARGET above and below.
 */
const MONTH_BUTTON_SIZE = spacing.xxl + spacing.xs;
const MONTH_BUTTON_SLOP = Math.max(0, (MIN_TOUCH_TARGET - MONTH_BUTTON_SIZE) / 2);
const MONTH_BUTTON_HIT_SLOP = { top: MONTH_BUTTON_SLOP, bottom: MONTH_BUTTON_SLOP, left: MONTH_BUTTON_SLOP, right: MONTH_BUTTON_SLOP };
const CHIP_SLOP = Math.max(0, (MIN_TOUCH_TARGET - (typography.bodySmall + 2 * spacing.xsSm)) / 2);
const CHIP_HIT_SLOP = { top: CHIP_SLOP, bottom: CHIP_SLOP, left: 0, right: 0 };

// Tokens only (no hex, no numeric layout literal); the smallest text is typography.bodySmall.
const styles = StyleSheet.create({
  sectionLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.textSubtle,
    letterSpacing: 1,
    marginBottom: spacing.md,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  monthButton: {
    width: MONTH_BUTTON_SIZE,
    height: MONTH_BUTTON_SIZE,
    borderRadius: radius.full,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthButtonDisabled: {
    backgroundColor: P.nearWhiteTint1,
  },
  monthLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: colors.textDark,
  },
  todayChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xsSm,
    borderRadius: radius.chip,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  todayChipText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.brandGreen,
  },
  card: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  cardTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.textDark,
    marginBottom: spacing.xs,
  },
  // BR-293 accordion header: the whole row is the button, at least the minimum touch size.
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET,
  },
  accordionTitle: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.textDark,
  },
  countBadge: {
    minWidth: spacing.xl,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
  },
  countBadgeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: colors.brandGreen,
  },
  accordionBody: {
    gap: spacing.xs,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dayTitle: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: P.nearWhiteTint1,
  },
  thumbBox: {
    width: spacing.largeSection,
    height: spacing.largeSection,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: P.surfaceMuted,
  },
  thumbFallback: {
    width: spacing.largeSection,
    height: spacing.largeSection,
    borderRadius: radius.full,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
  },
  rowCategory: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
  rowSub: {
    fontSize: typography.bodySmall,
    color: colors.textBody,
    marginTop: spacing.xs,
  },
  harvestText: {
    color: P.twOrange700,
    fontWeight: '600',
  },
  emptyText: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
  inlineError: {
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  stateCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    marginBottom: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  stateText: {
    fontSize: typography.body,
    color: colors.textSubtle,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: colors.brandGreen,
    borderRadius: radius.button,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    // BR-294 item 6: at least the minimum touch size.
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  retryButtonText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.weatherCloudWhite,
  },
});
