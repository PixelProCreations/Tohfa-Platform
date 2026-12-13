import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, radius, spacing, typography } from '../../../theme';
import type { CropCategoryOption } from './cropCategories';

/**
 * BR-263 item 10: the crop category filter ("All", Vegetables, Fruits, ...) shared by the New Crop
 * picker, All Active Crops and Create Listing step 1. A horizontally scrolling row of chips styled
 * like the farmer app's existing filter chips (Active Crops' status tabs): white with a grey border,
 * filled brand green when selected.
 *
 * `categories` comes from deriveCropCategories() over the screen's own crops, so a chip only ever
 * exists for a category the list actually holds. With fewer than two categories there is nothing to
 * filter, so nothing is rendered and the screen looks exactly as it did before categories existed.
 */
export interface CropCategoryChipsProps {
  categories: readonly CropCategoryOption[];
  /** The selected category key, or null for "All". */
  selected: string | null;
  onChange: (key: string | null) => void;
  /** Prefix for the chips' testIDs (`<testID>.cropCategory.<key>` / `.all`). */
  testID?: string;
}

export function CropCategoryChips({
  categories,
  selected,
  onChange,
  testID = 'crops',
}: CropCategoryChipsProps): React.JSX.Element | null {
  if (categories.length < 2) return null;
  const chips: Array<{ key: string | null; label: string }> = [
    { key: null, label: t('farmer.cropCategory.all') },
    ...categories,
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={t('farmer.cropCategory.filterA11y')}
    >
      {chips.map((chip) => {
        const isSelected = chip.key === selected;
        return (
          <TouchableOpacity
            key={chip.key ?? 'all'}
            testID={`${testID}.cropCategory.${chip.key ?? 'all'}`}
            style={[styles.chip, isSelected && styles.chipActive]}
            onPress={() => onChange(chip.key)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={chip.label}
            accessibilityState={{ selected: isSelected }}
          >
            <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>{chip.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Never grows to fill a column parent; the row is only as tall as its chips.
  scroller: {
    flexGrow: 0,
  },
  row: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xsSm,
    borderRadius: radius.chip,
    backgroundColor: P.white,
    borderWidth: 1, // the same 1dp hairline as the existing filter chips
    borderColor: P.twGray200,
  },
  chipActive: {
    backgroundColor: P.brandGreen,
    borderColor: P.brandGreen,
  },
  chipText: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.twGray600,
  },
  chipTextActive: {
    color: P.white,
    fontWeight: '600',
  },
});
