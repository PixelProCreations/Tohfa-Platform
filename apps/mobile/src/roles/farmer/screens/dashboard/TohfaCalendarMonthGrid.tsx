import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { buildMonthGrid, dayItemsOf, type DayItems, type MonthGridCell } from './tohfaCalendarGrid';
import type { YearMonth } from './tohfaCalendarLogic';
import { dayCellLabel, weekdayShort } from './tohfaCalendarText';

/**
 * BR-292 (owner request 2026-12-10, "we need calendar view"): the month as a
 * 7-column day grid inside the crop calendar section, under the BR-290 month
 * picker. It holds no month of its own: it draws `ym` from the picker.
 *
 * Design pending: there is no owner design for this grid. It follows the farm
 * diary calendar's grid (screens/farm/diary/DiaryCalendarScreen.tsx: Sunday
 * first, a bordered today box, a filled selected day, a small marker under the
 * day number, a legend), rebuilt with tokens only because that screen's styles
 * carry numeric literals this section's guard forbids.
 *
 * Markers differ in shape, not only colour (BR-292 item 4): a filled dot is one
 * of the farmer's own harvests, a hollow ring a TOHFA event.
 *
 * Renders only host components the screen's tests already mock (View, Text,
 * TouchableOpacity).
 */
export interface TohfaCalendarMonthGridProps {
  ym: YearMonth;
  /** Today in Asia/Kolkata, YYYY-MM-DD. */
  today: string;
  days: ReadonlyMap<string, DayItems>;
  selectedDay: string | null;
  onSelectDay: (iso: string) => void;
}

function TohfaCalendarMonthGridImpl({ ym, today, days, selectedDay, onSelectDay }: TohfaCalendarMonthGridProps): React.JSX.Element {
  const rows = useMemo(() => buildMonthGrid(ym), [ym]);

  const renderCell = (cell: MonthGridCell): React.JSX.Element => {
    const testID = `tohfaCalendar.crops.grid.cell.${cell.iso}`;
    if (!cell.inMonth) {
      // The neighbouring month's day: shown for orientation only, no markers (its data is not loaded).
      return (
        <View key={cell.iso} testID={testID} style={styles.cell} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={[styles.dayNumber, styles.dayNumberOut]}>{String(cell.day)}</Text>
          <View style={styles.markRow} />
        </View>
      );
    }
    const items = dayItemsOf(days, cell.iso);
    const isToday = cell.iso === today;
    const isSelected = cell.iso === selectedDay;
    return (
      <TouchableOpacity
        key={cell.iso}
        testID={testID}
        style={[styles.cell, isToday && styles.cellToday, isSelected && styles.cellSelected]}
        // BR-294 item 6: the cell is MIN_TOUCH_TARGET high; the hitSlop adds half of
        // the column gap on each side, the widest the column allows (about 44 dp
        // on a 360 dp phone) without overlapping the next cell.
        hitSlop={CELL_HIT_SLOP}
        onPress={() => onSelectDay(cell.iso)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={dayCellLabel(cell.iso, cell.weekday, items.count, isToday)}
        accessibilityState={{ selected: isSelected }}
      >
        <Text
          testID={isToday ? 'tohfaCalendar.crops.grid.today' : undefined}
          style={[styles.dayNumber, isToday && styles.dayNumberToday, isSelected && styles.dayNumberSelected]}
        >
          {String(cell.day)}
        </Text>
        <View style={styles.markRow}>
          {items.harvests.length > 0 ? (
            <View
              testID={`tohfaCalendar.crops.grid.mark.harvest.${cell.iso}`}
              style={[styles.markHarvest, isSelected && styles.markHarvestOnDark]}
            />
          ) : null}
          {items.events.length > 0 ? (
            <View testID={`tohfaCalendar.crops.grid.mark.event.${cell.iso}`} style={[styles.markEvent, isSelected && styles.markEventOnDark]} />
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const headings = rows[0] ?? [];

  return (
    <View testID="tohfaCalendar.crops.grid" style={styles.card}>
      <View style={styles.weekRow}>
        {headings.map((c) => (
          <Text key={c.weekday} testID={`tohfaCalendar.crops.grid.weekday.${c.weekday}`} style={styles.weekday} numberOfLines={1}>
            {weekdayShort(c.weekday)}
          </Text>
        ))}
      </View>
      {rows.map((row) => (
        <View key={row[0]?.iso ?? 'row'} style={styles.weekRow}>
          {row.map(renderCell)}
        </View>
      ))}

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View testID="tohfaCalendar.crops.grid.legend.harvest" style={styles.markHarvest} />
          <Text style={styles.legendText}>{t('farmer.tohfaCalendar.crops.grid.legend.harvest')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View testID="tohfaCalendar.crops.grid.legend.event" style={styles.markEvent} />
          <Text style={styles.legendText}>{t('farmer.tohfaCalendar.crops.grid.legend.event')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={styles.legendToday} />
          <Text style={styles.legendText}>{t('farmer.weather.today')}</Text>
        </View>
      </View>
      <Text style={styles.hint}>{t('farmer.tohfaCalendar.crops.grid.hint')}</Text>
    </View>
  );
}

/** Memoised: the section re-renders on every chip tap, the grid only when its month, data or day changes. */
export const TohfaCalendarMonthGrid = React.memo(TohfaCalendarMonthGridImpl);

const CELL_HIT_SLOP = { top: 0, bottom: 0, left: spacing.xs / 2, right: spacing.xs / 2 };

// Tokens only (no hex, no numeric layout literal); the smallest text is typography.bodySmall.
const styles = StyleSheet.create({
  card: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  weekRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.textSubtle,
    marginBottom: spacing.xs,
  },
  cell: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
    borderRadius: radius.lg,
    // Every cell has the border, so the today box does not shift the grid.
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cellToday: {
    borderColor: colors.brandGreen,
    backgroundColor: P.paleMintBg,
  },
  cellSelected: {
    borderColor: colors.brandGreen,
    backgroundColor: colors.brandGreen,
  },
  dayNumber: {
    textAlign: 'center',
    // Android adds invisible top/bottom font padding that pushes digits off-centre.
    includeFontPadding: false,
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
  },
  dayNumberToday: {
    color: colors.brandGreen,
    fontWeight: '700',
  },
  dayNumberSelected: {
    color: P.weatherCloudWhite,
    fontWeight: '700',
  },
  dayNumberOut: {
    color: P.twGray400,
    fontWeight: '400',
  },
  // Pinned to the bottom edge of the cell (not stacked under the number) so the
  // day number sits in the exact centre of the cell whether or not it has marks.
  markRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: spacing.xs,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  markHarvest: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: P.twOrange700,
  },
  markHarvestOnDark: {
    backgroundColor: P.weatherCloudWhite,
  },
  markEvent: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: radius.full,
    // 2 dp, not 1: a 1 dp ring at this size reads as a dot outdoors, and shape is what tells it apart.
    borderWidth: 2,
    borderColor: colors.brandGreen,
    backgroundColor: 'transparent',
  },
  markEventOnDark: {
    borderColor: P.weatherCloudWhite,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsSm,
  },
  legendToday: {
    width: spacing.md,
    height: spacing.md,
    borderRadius: radius.xs,
    borderWidth: 1,
    borderColor: colors.brandGreen,
    backgroundColor: P.paleMintBg,
  },
  legendText: {
    fontSize: typography.bodySmall,
    color: colors.textBody,
  },
  hint: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
    textAlign: 'center',
  },
});
