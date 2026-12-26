import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../../theme';
import { currentYearMonth, isBeforeCurrentMonth, periodLabel, shiftYearMonth } from './payrollPeriod';

/**
 * Previous / month / next row for choosing a pay month. It is the TOHFA
 * Calendar's month picker (dashboard/TohfaCalendarCropsSection.tsx: same
 * round buttons, chevrons, label and "This month" chip, same tokens), here
 * stepping through pay months. There is no lower bound; the upper bound is
 * this month, because a month that has not started has no attendance or pay.
 */
export interface MonthStepperProps {
  /** `YYYY-MM`. */
  period: string;
  onChange: (period: string) => void;
  /** testIDs are `<prefix>.prev`, `.label`, `.next`, `.today`. */
  testIDPrefix: string;
}

const CHEVRON_LEFT = 'M15 18L9 12L15 6';
const CHEVRON_RIGHT = 'M9 18L15 12L9 6';

function Chevron({ d, color }: { d: string; color: string }): React.JSX.Element {
  return (
    <Svg width={spacing.input} height={spacing.input} viewBox="0 0 24 24" fill="none">
      <Path d={d} stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function MonthStepper({ period, onChange, testIDPrefix }: MonthStepperProps): React.JSX.Element {
  const canNext = isBeforeCurrentMonth(period);
  const isThisMonth = period === currentYearMonth();

  return (
    <View style={styles.monthRow}>
      <TouchableOpacity
        testID={`${testIDPrefix}.prev`}
        style={styles.monthButton}
        hitSlop={MONTH_BUTTON_HIT_SLOP}
        onPress={() => onChange(shiftYearMonth(period, -1))}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('farmer.farmDiary.common.previousMonthLabel')}
      >
        <Chevron d={CHEVRON_LEFT} color={colors.brandGreen} />
      </TouchableOpacity>
      <Text testID={`${testIDPrefix}.label`} style={styles.monthLabel}>
        {periodLabel(period)}
      </Text>
      {/* The upper bound is enforced in onPress and announced through
          accessibilityState, not with a `disabled` prop: on this screen the
          `disabled` prop marks the per-worker "mark as paid" buttons only. */}
      <TouchableOpacity
        testID={`${testIDPrefix}.next`}
        style={[styles.monthButton, !canNext && styles.monthButtonDisabled]}
        hitSlop={MONTH_BUTTON_HIT_SLOP}
        onPress={() => {
          if (canNext) onChange(shiftYearMonth(period, 1));
        }}
        activeOpacity={canNext ? 0.7 : 1}
        accessibilityRole="button"
        accessibilityLabel={t('farmer.farmDiary.common.nextMonthLabel')}
        accessibilityState={{ disabled: !canNext }}
      >
        <Chevron d={CHEVRON_RIGHT} color={canNext ? colors.brandGreen : colors.textSubtle} />
      </TouchableOpacity>
      {isThisMonth ? null : (
        <TouchableOpacity
          testID={`${testIDPrefix}.today`}
          style={styles.todayChip}
          hitSlop={CHIP_HIT_SLOP}
          onPress={() => onChange(currentYearMonth())}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={styles.todayChipText}>{t('farmer.tohfaCalendar.crops.month.today')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// Same sizes as the TOHFA Calendar month row: the round buttons get the
// missing size up to MIN_TOUCH_TARGET as hitSlop, and so does the chip.
const MONTH_BUTTON_SIZE = spacing.xxl + spacing.xs;
const MONTH_BUTTON_SLOP = Math.max(0, (MIN_TOUCH_TARGET - MONTH_BUTTON_SIZE) / 2);
const MONTH_BUTTON_HIT_SLOP = {
  top: MONTH_BUTTON_SLOP,
  bottom: MONTH_BUTTON_SLOP,
  left: MONTH_BUTTON_SLOP,
  right: MONTH_BUTTON_SLOP,
};
const CHIP_SLOP = Math.max(0, (MIN_TOUCH_TARGET - (typography.bodySmall + 2 * spacing.xsSm)) / 2);
const CHIP_HIT_SLOP = { top: CHIP_SLOP, bottom: CHIP_SLOP, left: 0, right: 0 };

const styles = StyleSheet.create({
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
});
