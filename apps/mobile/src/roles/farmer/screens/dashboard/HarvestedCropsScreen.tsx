import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { EmptyState, ErrorState, Skeleton, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, typography } from '../../theme';
import { listAllHarvestedFarmCrops } from '../../api/crops';
import {
  sortHarvestedNewestFirst,
  summarizeHarvestedCrops,
  toHarvestedCropData,
  zoneAndVariety,
  type CropItem,
  type HarvestedCropData,
} from '../farm/crops/cropItems';

// ─────────────────────────────────────────────
// Inline Vector Icons (same shapes as ActiveCropsScreen; strictly no emoji, no raw hex)
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronRightIcon({ size = 16, color = P.twGray400 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 18l6-6-6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LeafIcon({ size = 13, color = P.twBlue600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 21 3c-1.5 4-2 5.5-3.1 11.2A7 7 0 0 1 11 20z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M10.5 13.5L14 10"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function CheckMiniIcon({ size = 12, color = P.twBlue600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" fill={P.twBlue100} />
      <Path
        d="M8 12l2.5 2.5L16 9"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Screen
// ─────────────────────────────────────────────

export interface HarvestedCropsScreenProps {
  onNavigateBack: () => void;
  /** Opens the existing Crop Detail, exactly as All Active Crops does. */
  onNavigateToCropDetail?: (crop: CropItem) => void;
}

/**
 * Every HARVESTED crop on the farm, newest harvest first, so a farmer can reopen
 * a finished crop and read its milestones, diary and inputs. Server data only
 * (listAllHarvestedFarmCrops); there is no Add button because a harvested crop
 * is a closed season. Layout mirrors ActiveCropsScreen: header, summary bar,
 * then the card list.
 */
export function HarvestedCropsScreen({
  onNavigateBack,
  onNavigateToCropDetail,
}: HarvestedCropsScreenProps): React.JSX.Element {
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [crops, setCrops] = useState<HarvestedCropData[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { items } = await listAllHarvestedFarmCrops();
      setCrops(sortHarvestedNewestFirst(items.map(({ crop, plot }) => toHarvestedCropData(crop, plot))));
    } catch (err: unknown) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const allCrops = crops ?? [];
  const summary = summarizeHarvestedCrops(allCrops);

  const handleImageError = (id: string) => {
    setImageErrors((prev) => ({ ...prev, [id]: true }));
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.loadingContainer}>
          <Skeleton width="100%" height={64} borderRadius={16} />
          <Skeleton width="100%" height={140} borderRadius={16} />
          <Skeleton width="100%" height={140} borderRadius={16} />
        </View>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={[styles.screen, styles.errorContainer]}>
        <ErrorState error={error} onRetry={load} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      {/* Header: same structure as All Active Crops, without the Add button */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            onPress={onNavigateBack}
            style={styles.backButton}
            accessibilityLabel={t('farmer.crops.harvestedCrops.backA11y')}
            activeOpacity={0.7}
          >
            <ArrowBackIcon size={20} color={P.deepGreen} />
          </TouchableOpacity>
          <View style={styles.headerTitleGroup}>
            <Text style={styles.headerTitle}>{t('farmer.crops.harvestedCrops.title')}</Text>
            <Text style={styles.headerSubtitle}>
              {t('farmer.crops.harvestedCrops.countSubtitle', { count: summary.count })}
            </Text>
          </View>
        </View>
      </View>

      {/* Summary: Harvested | Total Yield | Last Harvest */}
      <View style={styles.summaryBar} testID="harvestedCrops.summary">
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{summary.count}</Text>
          <Text style={styles.summaryLabel}>{t('farmer.crops.harvestedCrops.summaryHarvested')}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{summary.totalYieldText}</Text>
          <Text style={styles.summaryLabel}>{t('farmer.crops.harvestedCrops.summaryTotalYield')}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={[styles.summaryValue, styles.summaryValueAccent]}>{summary.lastHarvestText}</Text>
          <Text style={styles.summaryLabel}>{t('farmer.crops.harvestedCrops.summaryLastHarvest')}</Text>
        </View>
      </View>

      {/* Crop Cards List */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {allCrops.map((crop) => {
          const hasImgError = imageErrors[crop.id];
          return (
            <TouchableOpacity
              key={crop.id}
              testID={`harvestedCrops.card.${crop.id}`}
              style={styles.cropCard}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.crops.harvestedCrops.cardA11y', {
                crop: crop.name,
                date: crop.harvestedOnText,
              })}
              onPress={() => onNavigateToCropDetail?.(crop)}
            >
              {/* Card Top Row: Thumbnail + Identity + Status */}
              <View style={styles.cardHeader}>
                <View style={styles.imageWrapper}>
                  {!hasImgError && crop.imageUri ? (
                    <Image
                      source={{ uri: crop.imageUri }}
                      style={styles.cropImage}
                      resizeMode="cover"
                      onError={() => handleImageError(crop.id)}
                    />
                  ) : (
                    <View style={styles.imageFallback}>
                      <LeafIcon size={24} color={crop.accentColor} />
                    </View>
                  )}
                </View>

                <View style={styles.cropMeta}>
                  <Text style={styles.cropName}>{crop.name}</Text>
                  <Text style={styles.cropSub}>
                    {zoneAndVariety(crop.zoneShort, crop.name, crop.variety)}
                  </Text>
                  {crop.area ? <Text style={styles.cropFootnote}>{crop.area}</Text> : null}
                </View>

                <View style={styles.cardHeaderRight}>
                  <View style={styles.statusPill}>
                    <CheckMiniIcon size={11} color={P.twBlue700} />
                    <Text style={styles.statusPillText}>{crop.statusText}</Text>
                  </View>
                  <ChevronRightIcon size={15} color={P.twGray400} />
                </View>
              </View>

              {/* Card Mid: the season (replaces the growth progress bar) */}
              <View style={styles.seasonSection}>
                <View style={styles.seasonRow}>
                  <View style={styles.seasonDatesGroup}>
                    <LeafIcon size={12} color={P.twGray500} />
                    <Text style={styles.seasonDatesText}>{crop.datesText}</Text>
                  </View>
                  <Text style={styles.seasonLengthText}>{crop.seasonText}</Text>
                </View>
              </View>

              {/* Card Bottom: actual yield */}
              <View style={styles.cardFooter}>
                <View style={styles.yieldTag}>
                  <CheckMiniIcon size={12} color={P.twBlue600} />
                  <Text style={styles.yieldText}>{crop.yieldText}</Text>
                </View>
                <Text style={styles.viewDetailLink}>{t('farmer.crops.harvestedCrops.viewDetails')}</Text>
              </View>
            </TouchableOpacity>
          );
        })}

        {allCrops.length === 0 ? (
          <EmptyState iconName="eco" title={t('farmer.crops.harvestedCrops.emptyTitle')} variant="screen" />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────
// Stylesheet: ActiveCropsScreen's values, harvested accent in blue (strictly no raw hex literals)
// ─────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.twGray50,
  },
  loadingContainer: {
    padding: 16,
    gap: 12,
  },
  errorContainer: {
    padding: 24,
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitleGroup: {
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.deepGreen,
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 1,
  },

  // Summary Bar
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: P.white,
    marginHorizontal: 16,
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  summaryItem: {
    alignItems: 'center',
  },
  summaryValue: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  summaryValueAccent: {
    color: P.twBlue600,
  },
  summaryLabel: {
    fontSize: typography.caption,
    color: P.twGray500,
    marginTop: 1,
  },
  summaryDivider: {
    width: 1,
    height: 24,
    backgroundColor: P.twGray200,
  },

  // Scroll Content & Cards (no filter row here, so the list keeps the same gap from the summary)
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 12,
  },
  cropCard: {
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  imageWrapper: {
    width: 54,
    height: 54,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: P.twGray100,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  cropImage: {
    width: '100%',
    height: '100%',
  },
  imageFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.twGray100,
  },
  cropMeta: {
    flex: 1,
    marginLeft: 12,
  },
  cropName: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  cropSub: {
    fontSize: typography.body,
    color: P.twGray600,
    marginTop: 1,
  },
  cropFootnote: {
    fontSize: typography.caption,
    color: P.twGray400,
    marginTop: 2,
  },
  cardHeaderRight: {
    alignItems: 'flex-end',
    gap: 8,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: P.twBlue50,
    borderColor: P.twBlue100,
  },
  statusPillText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: P.twBlue700,
  },

  // Season Section (where an active card has its progress bar)
  seasonSection: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: P.twGray100,
  },
  seasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  seasonDatesGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  seasonDatesText: {
    fontSize: typography.bodySmall,
    color: P.twGray600,
    fontWeight: '500',
    flexShrink: 1,
  },
  seasonLengthText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray700,
  },

  // Footer
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  yieldTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  yieldText: {
    fontSize: typography.caption,
    color: P.twGray500,
  },
  viewDetailLink: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.brandGreen,
  },
});
