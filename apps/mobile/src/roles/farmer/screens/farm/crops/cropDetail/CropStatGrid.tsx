import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { t } from '../../../../../../i18n/farmer';
import { authPalette as P, spacing, typography } from '../../../../theme';
import type { HarvestedStats } from './linkedRecords';
import { heroOverlayColors } from './overlayColors';

export interface CropStatGridProps {
  daysOld: number;
  daysToHarvest: number;
  grade: string;
  /**
   * Set for a HARVESTED crop: the first two cards show "Harvested on" and
   * "Season (days)" instead of the growing-crop counts (which would keep
   * counting / go negative once the season is closed).
   */
  harvested?: HarvestedStats | null | undefined;
}

/** The three glassmorphism stat cards at the bottom of the hero banner. */
export function CropStatGrid({ daysOld, daysToHarvest, grade, harvested = null }: CropStatGridProps): React.JSX.Element {
  const first = harvested
    ? { value: harvested.harvestedOn, label: t('farmer.cropDetail.stat.harvestedOn') }
    : { value: String(daysOld), label: t('farmer.cropDetail.stat.daysOld') };
  const second = harvested
    ? { value: harvested.seasonDays, label: t('farmer.cropDetail.stat.seasonDays') }
    : { value: String(daysToHarvest), label: t('farmer.cropDetail.stat.daysToHarvest') };
  return (
    <View style={styles.row}>
      <View style={styles.card}>
        <Text testID="cropDetail.stat.first" style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
          {first.value}
        </Text>
        <Text style={styles.label}>{first.label}</Text>
      </View>

      <View style={styles.card}>
        <Text testID="cropDetail.stat.second" style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
          {second.value}
        </Text>
        <Text style={styles.label}>{second.label}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.value}>{grade}</Text>
        <Text style={styles.label}>{t('farmer.cropDetail.stat.expectedGrade')}</Text>
      </View>
    </View>
  );
}

const CARD_GAP = 10;
const CARD_RADIUS = 14;
const LABEL_TOP_GAP = 2;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: CARD_GAP,
  },
  card: {
    flex: 1,
    backgroundColor: heroOverlayColors.statBg,
    borderWidth: 1,
    borderColor: heroOverlayColors.statBorder,
    borderRadius: CARD_RADIUS,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  value: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.white,
  },
  label: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: heroOverlayColors.statLabel,
    marginTop: LABEL_TOP_GAP,
  },
});
