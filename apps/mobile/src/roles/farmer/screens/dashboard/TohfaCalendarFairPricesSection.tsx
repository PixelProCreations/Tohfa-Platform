import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getLocale, t } from '../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { CropCategoryChips } from '../farm/crops/CropCategoryChips';
import {
  cropCategoryLabel,
  deriveCropCategories,
  filterByCropCategory,
  keepCategorySelection,
} from '../farm/crops/cropCategories';
import { pricePerKgLabel, gradeLabel } from '../listings/listingFormat';
import { ChevronIcon, Thumb } from './TohfaCalendarCropsSection';
import { buildFairPriceRows, type FairPriceRow } from './tohfaCalendarFairPrices';
import type { CalendarCrop, OwnPlanting } from './tohfaCalendarLogic';
import { formatDayMonthYear } from './tohfaCalendarText';
import type { CalendarLoadState } from './useTohfaCalendarCrops';
import type { TohfaCalendarFairPrices } from './useTohfaCalendarFairPrices';

/**
 * BR-07 (owner request 2026-12-16): "Fair prices" on the TOHFA Calendar, under
 * the crop calendar. Every crop with its ceiling per kg per grade, the farmer's
 * own GROWING crops first, then the rest A-Z. A crop with no ceiling says
 * "Price not set yet" (no figure is ever made up). Each row carries the crop's
 * own picture (CropThumb through the calendar's Thumb: the crop master's real
 * URL, the empty tile when it has none). A crop-master row opens the crop
 * detail, where the price history is.
 *
 * Design pending: no owner design for this section. It reuses the crop
 * calendar's card, row, thumb, accordion-header and retry looks and existing
 * theme tokens only. The list opens and closes under its header like the
 * calendar's month lists (BR-293); it starts open.
 *
 * Category chips (the crop master's own categories, only those with a crop here) filter the list;
 * each row names its category under the crop name. The crop master is the only place a category
 * lives: the FairPrice response has none, so a priced crop the master lacks falls under "Other".
 *
 * "Updated" is the newest `effectiveFrom` of the shown grades: the FairPrice
 * schema carries no separate updated-at.
 */
export interface TohfaCalendarFairPricesSectionProps {
  /** The crop master and the farmer's plantings, as the calendar loaded them. */
  crops: readonly CalendarCrop[];
  plantings: readonly OwnPlanting[];
  calendarState: CalendarLoadState;
  fairPrices: TohfaCalendarFairPrices;
  onOpenCrop: (crop: CalendarCrop) => void;
}

export function TohfaCalendarFairPricesSection({
  crops,
  plantings,
  calendarState,
  fairPrices,
  onOpenCrop,
}: TohfaCalendarFairPricesSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [category, setCategory] = useState<string | null>(null);
  const loading = fairPrices.state === 'loading' || calendarState === 'loading';
  const allRows =
    fairPrices.state === 'ready' && calendarState !== 'loading'
      ? buildFairPriceRows({ crops, plantings, ceilings: fairPrices.ceilings, locale: getLocale() })
      : [];
  // Chips exist only for categories that have a crop here; a reload that drops the chosen one falls back to "All".
  // Filtering keeps the row order (own growing crops first, then A-Z) inside the category.
  const categories = deriveCropCategories(allRows);
  const activeCategory = keepCategorySelection(categories, category);
  const rows = filterByCropCategory(allRows, activeCategory);

  const renderRow = (row: FairPriceRow, isLast: boolean): React.JSX.Element => {
    const prices =
      row.grades.length === 0
        ? t('farmer.tohfaCalendar.fairPrices.notSet')
        : row.grades
            .map((g) => t('farmer.tohfaCalendar.fairPrices.gradePrice', { grade: gradeLabel(g.grade), price: pricePerKgLabel(g.price) }))
            .join(t('farmer.tohfaCalendar.crops.row.separator'));
    const categoryText = cropCategoryLabel(row);
    const body = (
      <>
        <Thumb uri={row.imageUrl} label={row.name} />
        <View style={styles.rowText}>
          <Text style={styles.rowName}>{row.name}</Text>
          {categoryText !== null ? (
            <Text testID={`tohfaCalendar.fairPrices.category.${row.cropId}`} style={styles.mutedText}>
              {categoryText}
            </Text>
          ) : null}
          {row.growing ? (
            <Text testID={`tohfaCalendar.fairPrices.growing.${row.cropId}`} style={styles.growingText}>
              {t('farmer.tohfaCalendar.fairPrices.growing')}
            </Text>
          ) : null}
          <Text
            testID={`tohfaCalendar.fairPrices.prices.${row.cropId}`}
            style={row.grades.length === 0 ? styles.mutedText : styles.priceText}
          >
            {prices}
          </Text>
          {row.updatedOn !== null ? (
            <Text testID={`tohfaCalendar.fairPrices.updated.${row.cropId}`} style={styles.mutedText}>
              {t('farmer.tohfaCalendar.fairPrices.updated', { date: formatDayMonthYear(row.updatedOn) })}
            </Text>
          ) : null}
        </View>
      </>
    );
    const rowStyle = [styles.row, !isLast && styles.rowBorder];
    const crop = row.crop;
    // A crop no longer in the crop master has no detail to open.
    return crop === null ? (
      <View key={row.cropId} testID={`tohfaCalendar.fairPrices.row.${row.cropId}`} style={rowStyle}>
        {body}
      </View>
    ) : (
      <TouchableOpacity
        key={row.cropId}
        testID={`tohfaCalendar.fairPrices.row.${row.cropId}`}
        style={rowStyle}
        onPress={() => onOpenCrop(crop)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={[row.name, prices].join(t('farmer.tohfaCalendar.crops.listSeparator'))}
      >
        {body}
      </TouchableOpacity>
    );
  };

  const renderBody = (): React.ReactNode => {
    if (loading) return <ActivityIndicator testID="tohfaCalendar.fairPrices.loading" color={colors.brandGreen} />;
    if (fairPrices.state === 'error') {
      return (
        <View style={styles.inlineError}>
          <Text style={styles.mutedText}>{t('farmer.tohfaCalendar.fairPrices.error')}</Text>
          <TouchableOpacity
            testID="tohfaCalendar.fairPrices.retry"
            style={styles.retryButton}
            onPress={fairPrices.retry}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (allRows.length === 0) {
      return (
        <Text testID="tohfaCalendar.fairPrices.empty" style={styles.mutedText}>
          {t('farmer.tohfaCalendar.fairPrices.empty')}
        </Text>
      );
    }
    return (
      <>
        <Text style={styles.mutedText}>{t('farmer.tohfaCalendar.fairPrices.intro')}</Text>
        <CropCategoryChips
          categories={categories}
          selected={activeCategory}
          onChange={setCategory}
          testID="tohfaCalendar.fairPrices"
        />
        {rows.map((r, i) => renderRow(r, i === rows.length - 1))}
      </>
    );
  };

  const title = t('farmer.tohfaCalendar.fairPrices.cardTitle');
  const stateText = open ? t('farmer.tohfaCalendar.crops.accordion.expanded') : t('farmer.tohfaCalendar.crops.accordion.collapsed');
  return (
    <View testID="tohfaCalendar.fairPrices" style={styles.wrap}>
      <Text style={styles.sectionLabel}>{t('farmer.tohfaCalendar.fairPrices.title')}</Text>
      <View style={styles.card}>
        <TouchableOpacity
          testID="tohfaCalendar.fairPrices.header"
          style={styles.accordionHeader}
          onPress={() => setOpen((cur) => !cur)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={[title, stateText].join(t('farmer.tohfaCalendar.crops.listSeparator'))}
        >
          <Text style={styles.accordionTitle}>{title}</Text>
          <ChevronIcon direction={open ? 'up' : 'down'} color={open ? colors.brandGreen : colors.textSubtle} />
        </TouchableOpacity>
        {open ? (
          <View testID="tohfaCalendar.fairPrices.body" style={styles.accordionBody}>
            {renderBody()}
          </View>
        ) : null}
      </View>
    </View>
  );
}

// Tokens only (no hex, no numeric layout literal), the same looks as TohfaCalendarCropsSection.
const styles = StyleSheet.create({
  wrap: {
    marginTop: spacing.lg,
  },
  sectionLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.textSubtle,
    letterSpacing: 1,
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
  accordionBody: {
    gap: spacing.xs,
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
  rowText: {
    flex: 1,
    gap: spacing.xs,
  },
  rowName: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
  },
  growingText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: colors.brandGreen,
  },
  priceText: {
    fontSize: typography.bodySmall,
    color: colors.textBody,
  },
  mutedText: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
  inlineError: {
    alignItems: 'flex-start',
    gap: spacing.sm,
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
