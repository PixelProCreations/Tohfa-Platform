import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, radius, spacing, typography } from '../../theme';
import { monthName, monthShort } from './tohfaCalendarText';

/**
 * BR-290 (brief 19, M3): the crop detail's 12-month strip, Jan to Dec in two
 * rows of six, with the sowing and harvest months highlighted.
 *
 * Design pending (no owner design). Colours are existing tokens only (D10):
 * sow = P.paleMintBg / colors.brandGreen (as on this screen), harvest =
 * P.twOrange100 / P.twOrange700 (as the screen's HeartIcon), a month that is
 * both shows both as two stacked bands (no mixed colour), the chosen month has
 * a colors.brandGreen border, off months are white with colors.borderSoft.
 * Tests assert the accessibility labels ("June: sow, harvest"), not colours.
 *
 * BR-294 item 7 (BR-292 "shape, not only colour"): each month also carries a
 * mark under its name, a short bar for sowing and a round dot for harvest, and
 * the legend shows the same marks, so the two can be told apart without colour.
 */
export interface CropSeasonStripProps {
  sowMonths: readonly number[];
  harvestMonths: readonly number[];
  /** The month chosen on the calendar, outlined. */
  selectedMonth: number;
}

const ROWS: readonly (readonly number[])[] = [
  [1, 2, 3, 4, 5, 6],
  [7, 8, 9, 10, 11, 12],
];

function a11yLabel(month: number, sow: boolean, harvest: boolean): string {
  const name = monthName(month);
  if (sow && harvest) return t('farmer.tohfaCalendar.crop.strip.a11yBoth', { month: name });
  if (sow) return t('farmer.tohfaCalendar.crop.strip.a11ySow', { month: name });
  if (harvest) return t('farmer.tohfaCalendar.crop.strip.a11yHarvest', { month: name });
  return t('farmer.tohfaCalendar.crop.strip.a11yNone', { month: name });
}

export function CropSeasonStrip({ sowMonths, harvestMonths, selectedMonth }: CropSeasonStripProps): React.JSX.Element {
  const hasSow = sowMonths.length > 0;
  return (
    <View>
      {ROWS.map((row) => (
        <View key={row[0]} style={styles.row}>
          {row.map((month) => {
            const sow = sowMonths.includes(month);
            const harvest = harvestMonths.includes(month);
            // Two stacked bands: the label band and a lower band. Sow-only and
            // harvest-only colour both; a month that is both shows sow over harvest.
            const topStyle = sow ? styles.sowBand : harvest ? styles.harvestBand : styles.offBand;
            const bottomStyle = harvest ? styles.harvestBand : sow ? styles.sowBand : styles.offBand;
            const textStyle = sow ? styles.sowText : harvest ? styles.harvestText : styles.offText;
            return (
              <View
                key={month}
                testID={`tohfaCalendar.strip.${month}`}
                accessible
                accessibilityLabel={a11yLabel(month, sow, harvest)}
                style={[styles.cell, month === selectedMonth && styles.cellSelected]}
              >
                <View style={[styles.labelBand, topStyle]}>
                  <Text style={[styles.cellText, textStyle]} numberOfLines={1}>
                    {monthShort(month)}
                  </Text>
                  <View style={styles.markRow}>
                    {sow ? <View testID={`tohfaCalendar.strip.mark.sow.${month}`} style={styles.sowMark} /> : null}
                    {harvest ? <View testID={`tohfaCalendar.strip.mark.harvest.${month}`} style={styles.harvestMark} /> : null}
                  </View>
                </View>
                <View style={[styles.lowerBand, bottomStyle]} />
              </View>
            );
          })}
        </View>
      ))}
      <View style={styles.legend}>
        {hasSow ? (
          <View style={styles.legendItem}>
            <View style={[styles.swatch, styles.sowBand]} />
            <View testID="tohfaCalendar.strip.legend.sow" style={styles.sowMark} />
            <Text style={styles.legendText}>{t('farmer.tohfaCalendar.crop.legend.sow')}</Text>
          </View>
        ) : null}
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.harvestBand]} />
          <View testID="tohfaCalendar.strip.legend.harvest" style={styles.harvestMark} />
          <Text style={styles.legendText}>{t('farmer.tohfaCalendar.crop.legend.harvest')}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  cell: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    overflow: 'hidden',
  },
  cellSelected: {
    borderColor: colors.brandGreen,
  },
  labelBand: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  // Fixed height, so a month with no mark is as tall as one with marks.
  markRow: {
    height: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sowMark: {
    width: spacing.md,
    height: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.brandGreen,
  },
  harvestMark: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: P.twOrange700,
  },
  lowerBand: {
    height: spacing.sm,
  },
  sowBand: {
    backgroundColor: P.paleMintBg,
  },
  harvestBand: {
    backgroundColor: P.twOrange100,
  },
  offBand: {
    backgroundColor: P.weatherCloudWhite,
  },
  cellText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
  },
  sowText: {
    color: colors.brandGreen,
  },
  harvestText: {
    color: P.twOrange700,
  },
  offText: {
    color: colors.textSubtle,
  },
  legend: {
    flexDirection: 'row',
    gap: spacing.lg,
    marginTop: spacing.xs,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  swatch: {
    width: spacing.md,
    height: spacing.md,
    borderRadius: radius.xs,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  legendText: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
});
