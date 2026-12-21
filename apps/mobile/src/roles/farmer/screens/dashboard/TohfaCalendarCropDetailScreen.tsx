import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Icon, SafeAreaView } from '@tohfa/mobile-ui';
import { getLocale, t } from '../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { formatCommunityKg } from '../../api/community';
import { cropCategoryLabel } from '../farm/crops/cropCategories';
import { CropThumb } from '../farm/crops/CropThumb';
import { gradeLabel, pricePerKgLabel } from '../listings/listingFormat';
import { CropSeasonStrip } from './CropSeasonStrip';
import { ChevronIcon, Thumb } from './TohfaCalendarCropsSection';
import { cropDisplayName, ownPlantingsForCrop, todayInKolkata, type TohfaCalendarCropParams } from './tohfaCalendarLogic';
import { durationText, formatDayMonthYear, harvestDateText, plantingStatusLabel } from './tohfaCalendarText';
import { useTohfaCalendarCropDetail } from './useTohfaCalendarCropDetail';

/**
 * BR-290 (brief 19, M3): one crop on the TOHFA Calendar: its 12-month strip,
 * days to harvest, growth stages, today's maximum price per grade (BR-07), the
 * k-anonymous community count (BR-136, only as the server released it) and the
 * farmer's own plantings of it.
 *
 * The crop and the farmer's plantings come from the route params (like
 * PayoutDetail); the three server reads each load, fail and retry on their own,
 * so one failure never blanks the screen. When the calendar's plantings were
 * still loading or had failed (`plantingsState`), this screen loads them itself
 * and shows loading / error / the rows accordingly (BR-294 item 5).
 *
 * Design pending: there is no owner design for this screen. It reuses the
 * calendar screen's header, white bordered cards, CropThumb and existing tokens.
 */
export interface TohfaCalendarCropDetailScreenProps {
  params: TohfaCalendarCropParams;
  onNavigateBack: () => void;
}

export function TohfaCalendarCropDetailScreen({ params, onNavigateBack }: TohfaCalendarCropDetailScreenProps): React.JSX.Element {
  const { crop, ym } = params;
  const locale = getLocale();
  const name = cropDisplayName(crop, locale);
  const category = cropCategoryLabel(crop);
  const season = crop.season;
  const [today] = useState(() => todayInKolkata());
  const detail = useTohfaCalendarCropDetail(crop.id, { items: params.plantings, loaded: params.plantingsState === 'ready' });
  const ownRows = ownPlantingsForCrop(detail.plantings.items, crop.id, today, season.duration);

  const retryRow = (testID: string, text: string, onRetry: () => void): React.JSX.Element => (
    <View style={styles.inlineError}>
      <Text style={styles.mutedText}>{text}</Text>
      <TouchableOpacity testID={testID} style={styles.retryButton} onPress={onRetry} activeOpacity={0.7} accessibilityRole="button">
        <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
      </TouchableOpacity>
    </View>
  );

  const renderStages = (): React.ReactNode => {
    const { state, value, retry } = detail.stages;
    if (state === 'loading') return <ActivityIndicator testID="tohfaCalendar.crop.stages.loading" color={colors.brandGreen} />;
    if (state === 'error' || value === null) {
      return retryRow('tohfaCalendar.crop.stages.retry', t('farmer.tohfaCalendar.crop.stages.error'), retry);
    }
    if (value.rows.length === 0) {
      return <Text style={styles.mutedText}>{t('farmer.tohfaCalendar.crop.stages.empty')}</Text>;
    }
    return (
      <>
        {value.universal ? (
          <Text testID="tohfaCalendar.crop.stages.general" style={styles.mutedText}>
            {t('farmer.tohfaCalendar.crop.stages.general')}
          </Text>
        ) : null}
        {season.perennial ? <Text style={styles.mutedText}>{t('farmer.tohfaCalendar.crop.stages.perennialNote')}</Text> : null}
        {value.rows.map((row) => {
          const stage = locale === 'ta' && row.stageNameTa ? row.stageNameTa : row.stageName;
          return (
            <Text key={row.id} testID={`tohfaCalendar.crop.stage.${row.sequenceOrder}`} style={styles.bodyText}>
              {row.expectedDaysAfterPlanting === null
                ? stage
                : t('farmer.tohfaCalendar.crop.stages.row', { day: row.expectedDaysAfterPlanting, stage })}
            </Text>
          );
        })}
      </>
    );
  };

  const renderPrices = (): React.ReactNode => {
    const { state, rows, retry } = detail.prices;
    if (state === 'loading') return <ActivityIndicator testID="tohfaCalendar.crop.price.loading" color={colors.brandGreen} />;
    if (state === 'error') return retryRow('tohfaCalendar.crop.price.retry', t('farmer.tohfaCalendar.crop.price.error'), retry);
    if (rows.length === 0) {
      return (
        <Text testID="tohfaCalendar.crop.price.none" style={styles.mutedText}>
          {t('farmer.tohfaCalendar.crop.price.none')}
        </Text>
      );
    }
    return rows.map((row) => (
      <Text key={row.grade} testID={`tohfaCalendar.crop.price.${row.grade}`} style={styles.bodyText}>
        {t('farmer.tohfaCalendar.crop.price.row', { grade: gradeLabel(row.grade), price: pricePerKgLabel(row.price) })}
      </Text>
    ));
  };

  /** BR-08: earlier ceiling windows (date window -> price per kg), newest first, per grade. */
  const renderHistory = (): React.ReactNode => {
    const { state, groups, retry } = detail.history;
    let body: React.ReactNode;
    if (state === 'loading') body = <ActivityIndicator testID="tohfaCalendar.crop.history.loading" color={colors.brandGreen} />;
    else if (state === 'error') {
      body = retryRow('tohfaCalendar.crop.history.retry', t('farmer.tohfaCalendar.crop.priceHistory.error'), retry);
    } else if (groups.length === 0) {
      body = (
        <Text testID="tohfaCalendar.crop.history.empty" style={styles.mutedText}>
          {t('farmer.tohfaCalendar.crop.priceHistory.empty')}
        </Text>
      );
    } else {
      body = groups.map((group) => (
        <View key={group.grade} style={styles.historyGroup}>
          <Text style={styles.bodyStrong}>{gradeLabel(group.grade)}</Text>
          {group.windows.map((w, i) => {
            const window =
              w.to === null
                ? t('farmer.tohfaCalendar.crop.priceHistory.windowOpen', { from: formatDayMonthYear(w.from) })
                : t('farmer.tohfaCalendar.crop.priceHistory.window', { from: formatDayMonthYear(w.from), to: formatDayMonthYear(w.to) });
            return (
              <Text key={w.id} testID={`tohfaCalendar.crop.history.row.${group.grade}.${i}`} style={styles.mutedText}>
                {t('farmer.tohfaCalendar.crop.priceHistory.row', { window, price: pricePerKgLabel(w.price) })}
              </Text>
            );
          })}
        </View>
      ));
    }
    return (
      <View testID="tohfaCalendar.crop.history" style={styles.history}>
        <View testID="tohfaCalendar.crop.history.header" style={styles.historyHeader}>
          <Thumb uri={crop.imageUrl} label={name} />
          <Text style={[styles.bodyStrong, styles.historyTitle]}>{t('farmer.tohfaCalendar.crop.priceHistory.title')}</Text>
        </View>
        {body}
      </View>
    );
  };

  const renderCommunity = (): React.ReactNode => {
    const c = detail.community;
    if (c.kind === 'loading') return <ActivityIndicator testID="tohfaCalendar.crop.community.loading" color={colors.brandGreen} />;
    if (c.kind === 'error') {
      return retryRow('tohfaCalendar.crop.community.retry', t('farmer.tohfaCalendar.crop.community.error'), detail.retryCommunity);
    }
    let text: string;
    if (c.kind === 'released') {
      text = t('farmer.tohfaCalendar.crop.community.released', { farmers: c.farmers, qty: formatCommunityKg(c.quantityKg) });
    } else if (c.kind === 'withheld') {
      text = t('farmer.tohfaCalendar.crop.community.withheld', { count: c.minGroupSize });
    } else {
      text = t('farmer.tohfaCalendar.unavailable');
    }
    return (
      <Text testID="tohfaCalendar.crop.community" style={c.kind === 'released' ? styles.bodyText : styles.mutedText}>
        {text}
      </Text>
    );
  };

  const renderOwn = (): React.ReactNode => {
    if (detail.plantings.state === 'loading') {
      return <ActivityIndicator testID="tohfaCalendar.crop.own.loading" color={colors.brandGreen} />;
    }
    if (detail.plantings.state === 'error') {
      return retryRow('tohfaCalendar.crop.own.retry', t('farmer.tohfaCalendar.crops.ownLoadError'), detail.plantings.retry);
    }
    if (ownRows.length === 0) {
      return (
        <Text testID="tohfaCalendar.crop.own.empty" style={styles.mutedText}>
          {t('farmer.tohfaCalendar.crop.own.empty', { crop: name })}
        </Text>
      );
    }
    return ownRows.map(({ planting, harvest }, i) => (
      <View
        key={planting.farmCropId}
        testID={`tohfaCalendar.crop.own.${planting.farmCropId}`}
        style={[styles.ownRow, i < ownRows.length - 1 && styles.rowBorder]}
      >
        <Text style={styles.ownTitle}>
          {planting.plotName}
          {t('farmer.tohfaCalendar.crops.row.separator')}
          {plantingStatusLabel(planting.status)}
        </Text>
        <Text style={styles.mutedText}>
          {planting.plantedOn === null
            ? t('farmer.tohfaCalendar.crop.own.notPlanted')
            : t('farmer.tohfaCalendar.crop.own.planted', { date: formatDayMonthYear(planting.plantedOn) })}
        </Text>
        <Text style={styles.harvestText}>{harvestDateText(harvest, true)}</Text>
      </View>
    ));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          hitSlop={BACK_HIT_SLOP}
          onPress={onNavigateBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.common.back')}
        >
          <ChevronIcon direction="left" color={colors.brandGreen} />
        </TouchableOpacity>
        <Text testID="tohfaCalendar.crop.title" style={styles.headerTitle} numberOfLines={1}>
          {name}
        </Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={[styles.card, styles.hero]}>
          <View style={styles.heroThumb}>
            <CropThumb
              uri={crop.imageUrl}
              label={name}
              fallback={
                <View style={styles.heroFallback}>
                  <Icon name="eco" size={spacing.xxl} color={colors.brandGreen} />
                </View>
              }
            />
          </View>
          <View style={styles.heroText}>
            {category !== null ? <Text style={styles.mutedText}>{category}</Text> : null}
            <Text testID="tohfaCalendar.crop.duration" style={styles.bodyStrong}>
              {durationText(season)}
            </Text>
            {season.harvestSeasonOnly ? (
              <Text testID="tohfaCalendar.crop.treeNote" style={styles.harvestText}>
                {t('farmer.tohfaCalendar.crop.treeNote')}
              </Text>
            ) : null}
          </View>
        </View>

        {/* 12-month strip */}
        <View style={styles.card}>
          <CropSeasonStrip sowMonths={season.sowMonths} harvestMonths={season.harvestMonths} selectedMonth={ym.month} />
        </View>

        <View testID="tohfaCalendar.crop.stages" style={styles.card}>
          <Text style={styles.cardTitle}>{t('farmer.tohfaCalendar.crop.stages.title')}</Text>
          {renderStages()}
        </View>

        <View testID="tohfaCalendar.crop.prices" style={styles.card}>
          <Text style={styles.cardTitle}>{t('farmer.tohfaCalendar.crop.price.title')}</Text>
          {renderPrices()}
          {renderHistory()}
        </View>

        <View testID="tohfaCalendar.crop.communityCard" style={styles.card}>
          <Text style={styles.cardTitle}>{t('farmer.tohfaCalendar.crop.community.title')}</Text>
          {renderCommunity()}
        </View>

        <View testID="tohfaCalendar.crop.own" style={styles.card}>
          <Text style={styles.cardTitle}>{t('farmer.tohfaCalendar.crop.own.title')}</Text>
          {renderOwn()}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// BR-294 item 6: the round back button stays its drawn size; its touch area reaches MIN_TOUCH_TARGET.
const BACK_SIZE = spacing.xxl + spacing.xs;
const BACK_SLOP = Math.max(0, (MIN_TOUCH_TARGET - BACK_SIZE) / 2);
const BACK_HIT_SLOP = { top: BACK_SLOP, bottom: BACK_SLOP, left: BACK_SLOP, right: BACK_SLOP };

// Tokens only (no hex, no numeric layout literal); the smallest text is typography.bodySmall.
const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.creamTint1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.mdLg,
    backgroundColor: P.weatherCloudWhite,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  backButton: {
    width: BACK_SIZE,
    height: BACK_SIZE,
    borderRadius: radius.full,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  headerTitle: {
    flex: 1,
    fontSize: typography.title,
    fontWeight: '700',
    color: colors.textDark,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  heroThumb: {
    width: spacing.modalGap,
    height: spacing.modalGap,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: P.surfaceMuted,
  },
  heroFallback: {
    width: spacing.modalGap,
    height: spacing.modalGap,
    borderRadius: radius.full,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: {
    flex: 1,
    gap: spacing.xs,
  },
  cardTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.textDark,
    marginBottom: spacing.xs,
  },
  bodyText: {
    fontSize: typography.body,
    color: colors.textBody,
  },
  bodyStrong: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
  },
  mutedText: {
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
  harvestText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.twOrange700,
  },
  history: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  historyTitle: {
    flex: 1,
  },
  historyGroup: {
    gap: spacing.xs,
  },
  ownRow: {
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: P.nearWhiteTint1,
  },
  ownTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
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
