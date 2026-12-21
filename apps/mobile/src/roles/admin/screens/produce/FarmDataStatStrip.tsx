/**
 * Compact 4-cell horizontal KPI stat strip used across all Farm Data tabs.
 * Replaces the taller 2x2 OverviewCardsGrid while preserving the exact tone colours,
 * readable typography (no caption), sentence-case labels, and screen-reader contract.
 */
import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { overviewCardA11yLabel, overviewCardToneColors, type OverviewCardTone } from '../../components/overviewDashboardCardStyle';
import { toSentenceCase } from '../../components/OverviewDashboardCard';

export interface FarmDataStatItem {
  label: string;
  value: string;
  tone?: OverviewCardTone;
}

export interface FarmDataStatStripProps {
  stats: readonly FarmDataStatItem[];
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Single slim card holding up to four equal-width KPI cells in one row. */
export function FarmDataStatStrip({ stats, testID = 'cropData.statStrip', style }: FarmDataStatStripProps): React.JSX.Element {
  return (
    <View testID={testID} style={[styles.strip, style]}>
      {stats.map((item, idx) => {
        const tone = overviewCardToneColors(item.tone ?? 'default');
        return (
          <View
            key={`${idx}-${item.label}`}
            testID={`${testID}.cell.${idx}`}
            accessible
            accessibilityLabel={overviewCardA11yLabel(item.label, item.value, undefined)}
            style={[styles.cell, idx > 0 && styles.cellDivider]}
          >
            <Text
              testID={`${testID}.cell.${idx}.value`}
              style={[styles.value, { color: tone.value }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {item.value}
            </Text>
            <Text
              testID={`${testID}.cell.${idx}.label`}
              style={styles.label}
              numberOfLines={2}
              adjustsFontSizeToFit
            >
              {toSentenceCase(item.label)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.lg,
    paddingVertical: adminSpacing.xs,
    ...adminShadow.sm,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.xs,
  },
  cellDivider: {
    borderLeftWidth: 1,
    borderLeftColor: adminColors.border,
  },
  label: {
    ...adminType.readableLabel,
    color: adminColors.muted,
    minHeight: adminType.readableLabel.lineHeight * 2,
    textAlign: 'center',
  },
  value: {
    ...adminType.kpiValue,
    textAlign: 'center',
  },
});
