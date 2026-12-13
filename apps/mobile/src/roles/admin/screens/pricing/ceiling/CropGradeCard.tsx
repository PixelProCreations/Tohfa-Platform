/**
 * The per-crop pricing card of the origin/Superadmin-main design: crop
 * picture, name, category, a date line, a Grade 1 / 2 / 3 strip with a badge
 * on the right, and a row of text links (chevron = the whole card is tappable).
 *
 * Drawn first by the Super Admin fair price ceiling list. The owner asked
 * (2026-12-11) for the same card on the retail pricing list, so the card was
 * lifted out of SuperAdminCeilingView as is: every caller hands over finished
 * text (prices, date line, badge label) and its own handlers, and the card
 * only draws them. The ceiling list's rendering is unchanged by the move.
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { PricingCropThumb } from '../PricingCropThumb';
import { PRICING_UI_DEFAULTS } from '../pricingDecisions';
import { ChevronRightIcon } from './PricingIcons';
import { noValue } from './pricingLogic';
import { styles } from './pricingStyles';

/** One column of the grade strip; `price` is already formatted ("₹280/kg" or the dash). */
export interface CropGradeCell {
  key: string;
  label: string;
  price: string;
}

/**
 * The badge pill styles. weekly / daily are the ceiling's frequency badge
 * (success / purple); danger is the same pill on the danger tokens, used by
 * the retail list's "Above ceiling" flag.
 */
export type CropGradeBadgeTone = 'weekly' | 'daily' | 'danger';

export interface CropGradeBadge {
  label: string;
  tone: CropGradeBadgeTone;
}

export interface CropGradeCardAction {
  key: string;
  label: string;
  onPress: () => void;
  testID: string;
}

export interface CropGradeCardProps {
  /** The card's testID; the category line is `${testID}.category`. */
  testID: string;
  cropName: string | null;
  categoryName: string | null | undefined;
  imageUrl: string | null | undefined;
  dateLine: string;
  cells: readonly CropGradeCell[];
  /** null draws the strip without a pill. */
  badge: CropGradeBadge | null;
  /** The card tap (chevron); without one the card is not pressable. */
  onPress?: (() => void) | undefined;
  /** The text links under the strip; none hides the row. */
  actions: readonly CropGradeCardAction[];
}

const BADGE_STYLES = {
  weekly: { pill: styles.saFreqBadgeWeekly, text: styles.saFreqTextWeekly },
  daily: { pill: styles.saFreqBadgeDaily, text: styles.saFreqTextDaily },
  danger: { pill: styles.saBadgeDanger, text: styles.saBadgeDangerText },
} as const;

export function CropGradeCard({
  testID,
  cropName,
  categoryName,
  imageUrl,
  dateLine,
  cells,
  badge,
  onPress,
  actions,
}: CropGradeCardProps) {
  return (
    <TouchableOpacity
      style={styles.saCropCard}
      onPress={onPress}
      {...(onPress === undefined ? { disabled: true } : {})}
      activeOpacity={0.8}
      accessibilityRole="button"
      testID={testID}
    >
      <View style={styles.saCropCardHeader}>
        <View style={styles.saCropHeaderLeft}>
          {PRICING_UI_DEFAULTS.showCropPicture ? (
            <View style={styles.saCropThumbWrap}>
              <PricingCropThumb
                uri={imageUrl}
                label={cropName ?? noValue()}
                fallback={<Text style={styles.saCropThumbFallback}>{(cropName ?? '?').slice(0, 1).toUpperCase()}</Text>}
              />
            </View>
          ) : null}
          <View style={styles.saCropHeaderText}>
            <Text style={styles.saCropTitle}>{cropName ?? noValue()}</Text>
            {categoryName ? (
              <Text style={styles.saCropCategoryText} testID={`${testID}.category`}>
                {categoryName}
              </Text>
            ) : null}
            <Text style={styles.saCropGradeSub}>{dateLine}</Text>
          </View>
        </View>
        <ChevronRightIcon />
      </View>

      <View style={styles.saCropGradesRow}>
        {cells.map((cell, index) => (
          <View key={cell.key} style={[styles.saGradeColWithBorder, index > 0 && styles.saGradeColNotFirst]}>
            <Text style={styles.saGradeColLabel}>{cell.label}</Text>
            <Text style={styles.saGradeColPrice}>{cell.price}</Text>
          </View>
        ))}
        <View style={styles.saBadgeColRight}>
          {badge !== null ? (
            <View style={BADGE_STYLES[badge.tone].pill}>
              <Text style={BADGE_STYLES[badge.tone].text}>{badge.label}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {actions.length > 0 ? (
        <View style={styles.cardActionsRow}>
          {actions.map((action) => (
            <TouchableOpacity
              key={action.key}
              style={styles.cardActionBtn}
              onPress={action.onPress}
              activeOpacity={0.7}
              accessibilityRole="button"
              testID={action.testID}
            >
              <Text style={styles.cardActionText}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
