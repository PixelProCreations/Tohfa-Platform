/**
 * Produce listings: every produce listing across statuses (GET /admin/listings,
 * `status` omitted for All). Opened from the TOHFA Home "Produce list" quick
 * action, which used to open the pending-only Listing Approval Queue.
 *
 * Read-only. Brand header with back (Android hardware back too), status chips
 * (All + the seven filterable statuses), one card per listing, pull-to-refresh,
 * "Load more" for the next cursor page, and the shared loading /
 * error-with-retry / empty states. Tapping a card hands the id to the host
 * (`onOpenListing`), which opens the review; without it the cards are plain
 * views, not buttons.
 *
 * Gated on listing.queue.view_pending: without it the no-access state is drawn
 * and the query is disabled (nothing is fetched). The server still decides
 * (root CLAUDE.md 2.1).
 */
import React, { useEffect, useState } from 'react';
import { BackHandler, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Icon, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { useProduceListings } from '../../api/produceListingsHooks';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminSpacing } from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import {
  filterLabel,
  filterToStatus,
  PRODUCE_LISTING_FILTERS,
  produceListingsAllowed,
  produceListingsTotal,
  toProduceListingCard,
  type ProduceListingCard,
  type ProduceListingFilter,
} from './produceListingsLogic';
import { PRODUCE_LISTINGS_ICON, styles } from './produceListingsStyles';

export interface ProduceListingsScreenProps {
  can: Can;
  onBack: () => void;
  /** Opens the review of one listing. Absent: the cards are not pressable. */
  onOpenListing?: ((listingId: string) => void) | undefined;
}

export function ProduceListingsScreen({ can, onBack, onOpenListing }: ProduceListingsScreenProps): React.JSX.Element {
  const allowed = produceListingsAllowed(can);
  const [filter, setFilter] = useState<ProduceListingFilter>('ALL');
  const list = useProduceListings(filterToStatus(filter), { enabled: allowed });
  const cards = allowed ? list.items.map(toProduceListingCard) : [];
  const total = allowed && !list.isLoading ? produceListingsTotal(list.firstPage) : null;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('produceListings.back')}
          testID="produceListings.back"
        >
          <Icon name="arrow_back" size={PRODUCE_LISTINGS_ICON} color={adminColors.ink} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {t('produceListings.title')}
          </Text>
          {total === null ? null : (
            <Text style={styles.subtitle} numberOfLines={1}>
              {total === 1 ? t('produceListings.subtitle.one') : t('produceListings.subtitle.other', { count: total })}
            </Text>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          allowed ? (
            <RefreshControl refreshing={list.isRefreshing} onRefresh={list.refresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
        testID="produceListings.scroll"
      >
        {!allowed ? (
          <NoAccess />
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chipsContainer}>
              {PRODUCE_LISTING_FILTERS.map((f) => {
                const active = f === filter;
                return (
                  <TouchableOpacity
                    key={f}
                    onPress={() => setFilter(f)}
                    style={[styles.chip, active && styles.chipActive]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`produceListings.filter.${f}`}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{filterLabel(f)}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {list.isLoading ? (
              <AdminLoadingState label={t('produceListings.state.loading')} variant="cards" screenName="produceListings" />
            ) : cards.length === 0 && list.error !== null && list.error !== undefined ? (
              <AdminErrorState error={list.error} onRetry={list.refresh} />
            ) : cards.length === 0 ? (
              <AdminEmptyState
                title={t('produceListings.state.empty')}
                subtitle={t('produceListings.state.emptyHint')}
                testID="produceListings.empty"
              />
            ) : (
              <View style={styles.list}>
                {cards.map((card) => (
                  <ListingCard
                    key={card.id}
                    card={card}
                    onPress={onOpenListing === undefined ? undefined : () => onOpenListing(card.id)}
                  />
                ))}
                {list.hasMore ? (
                  <TouchableOpacity style={styles.loadMore} onPress={list.loadMore} accessibilityRole="button" testID="produceListings.loadMore">
                    <Text style={styles.loadMoreText}>{t('produceListings.loadMore')}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ListingCard({ card, onPress }: { card: ProduceListingCard; onPress: (() => void) | undefined }) {
  const body = (
    <>
      <View style={styles.cardTop}>
        <Text style={styles.reference} numberOfLines={1}>
          {card.reference ?? t('produceListings.card.noReference')}
        </Text>
        <AdminStatusBadge label={card.statusLabel} tone={card.tone ?? 'default'} size="sm" />
      </View>

      <View style={styles.cardHead}>
        <View style={styles.iconBox}>
          <Icon name="eco" size={PRODUCE_LISTINGS_ICON} color={adminColors.success.text} />
        </View>
        <View style={styles.cardHeadText}>
          <Text style={styles.cropName} numberOfLines={2}>
            {card.cropName ?? ADMIN_NO_VALUE}
          </Text>
          {card.grade === null ? null : <AdminStatusBadge label={card.grade} tone="info" size="sm" />}
        </View>
        {onPress === undefined ? null : (
          <Icon name="chevron_right" size={PRODUCE_LISTINGS_ICON} color={adminColors.muted} style={styles.chevron} />
        )}
      </View>

      <View style={styles.figures}>
        <View style={styles.figureCell}>
          <Text style={styles.figureLabel}>{t('produceListings.card.quantity')}</Text>
          <Text style={styles.figureValue} numberOfLines={1}>
            {card.quantity ?? ADMIN_NO_VALUE}
          </Text>
        </View>
        <View style={styles.figureDivider} />
        <View style={styles.figureCell}>
          <Text style={styles.figureLabel}>{t('produceListings.card.askingPrice')}</Text>
          <Text style={styles.figureValue} numberOfLines={1}>
            {card.askingPrice ?? ADMIN_NO_VALUE}
          </Text>
        </View>
        {card.finalPrice === null ? null : (
          <>
            <View style={styles.figureDivider} />
            <View style={styles.figureCell}>
              <Text style={styles.figureLabel}>{t('produceListings.card.finalPrice')}</Text>
              <Text style={[styles.figureValue, styles.figureValueFinal]} numberOfLines={1}>
                {card.finalPrice}
              </Text>
            </View>
          </>
        )}
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Icon name="calendar_today" size={PRODUCE_LISTINGS_ICON - adminSpacing.xs} color={adminColors.muted} />
          <Text style={styles.meta}>{t('produceListings.card.listedOn', { date: card.listedOn ?? ADMIN_NO_VALUE })}</Text>
        </View>
        {card.availableFrom === null ? null : (
          <View style={styles.metaItem}>
            <Icon name="local_shipping"size={PRODUCE_LISTINGS_ICON - adminSpacing.xs} color={adminColors.muted} />
            <Text style={styles.meta}>{t('produceListings.card.availableFrom', { date: card.availableFrom })}</Text>
          </View>
        )}
      </View>
    </>
  );

  const testID = `produceListings.card.${card.id}`;
  if (onPress === undefined) {
    return (
      <View style={styles.card} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={t('produceListings.card.open', { ref: card.reference ?? card.cropName ?? ADMIN_NO_VALUE })}
      testID={testID}
    >
      {body}
    </TouchableOpacity>
  );
}

function NoAccess() {
  return (
    <View style={styles.stateBox} testID="produceListings.noAccess">
      <View style={styles.stateIcon}>
        <Icon name="lock" size={PRODUCE_LISTINGS_ICON} color={adminColors.brand} />
      </View>
      <Text style={styles.stateText}>{t('produceListings.state.noAccess')}</Text>
    </View>
  );
}
