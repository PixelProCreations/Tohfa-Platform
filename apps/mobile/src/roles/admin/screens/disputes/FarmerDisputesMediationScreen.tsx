/**
 * Disputes & Mediation: the list of farmer disputes (GET /admin/disputes),
 * newest first, page by page. Ported from the design of the same name
 * (origin/Superadmin-main); every value comes from the API.
 *
 * Left out of v1 because the API has no such data (plan D6): the keyword
 * search (the endpoint has no search), the category badge and filter, and
 * "Other party". The count says how many are shown, not a total: the API
 * sends no total, only pages.
 */
import React from 'react';
import { Alert, ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import type { DisputeRow } from '../../api/disputes';
import { useDisputeList } from '../../api/disputesHooks';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { BackArrowIcon, BellHeaderIcon, FilterSlidersIcon, GavelHeaderIcon, TrendingLineIcon } from './DisputeIcons';
import { dayLabel, disputeErrorText, orDash, statusLabel, statusTone } from './disputesLabels';
import { activeFilterCount, EMPTY_FILTERS } from './disputesLogic';
import type { DisputesListScreenProps } from './disputesFlowTypes';
import { styles } from './disputesStyles';

export function FarmerDisputesMediationScreen({ access, filters, onFiltersChange, onOpenFilters, onOpenDispute, onOpenNotifications, onBack }: DisputesListScreenProps) {
  const list = useDisputeList(filters, { enabled: access.mediate });
  const filtered = activeFilterCount(filters) > 0;

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerTitleWrap}>
            <TouchableOpacity testID="disputes.back" style={styles.backBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('disputesAdmin.back')}>
              <BackArrowIcon />
            </TouchableOpacity>
            <GavelHeaderIcon />
            <Text style={styles.headerTitle}>{t('disputesAdmin.title')}</Text>
          </View>
          <TouchableOpacity
            testID="disputes.notifications"
            style={styles.notificationBtn}
            onPress={onOpenNotifications ?? (() => Alert.alert(t('tohfaHome.notAvailable.title'), t('tohfaHome.notAvailable.body')))}
            accessibilityRole="button"
            accessibilityLabel={t('disputesAdmin.notifications')}
          >
            <BellHeaderIcon />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerSubtitle}>{t('disputesAdmin.subtitle')}</Text>
      </View>

      {!access.mediate ? (
        <View testID="disputes.state.noAccess" style={styles.stateBox}>
          <Text style={styles.stateText}>{t('disputesAdmin.list.noAccess')}</Text>
        </View>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          <TouchableOpacity testID="disputes.filters" style={styles.filterBtn} onPress={onOpenFilters} accessibilityRole="button" accessibilityLabel={t('disputesAdmin.list.filtersA11y')}>
            <FilterSlidersIcon />
            <Text style={styles.filterBtnText}>{t('disputesAdmin.list.filters')}</Text>
            {filtered ? (
              <View style={styles.filterActiveBadge}>
                <Text style={styles.filterActiveBadgeText}>{t('disputesAdmin.list.filterActive')}</Text>
              </View>
            ) : null}
          </TouchableOpacity>

          {filtered ? (
            <View style={styles.activeFiltersRow}>
              {filters.status !== null ? (
                <TouchableOpacity testID="disputes.chip.status" style={styles.activeFilterChip} onPress={() => onFiltersChange({ ...filters, status: null })}>
                  <Text style={styles.activeFilterChipText}>{t('disputesAdmin.list.chip.status', { status: statusLabel(filters.status) })}</Text>
                </TouchableOpacity>
              ) : null}
              {filters.from !== null ? (
                <TouchableOpacity testID="disputes.chip.from" style={styles.activeFilterChip} onPress={() => onFiltersChange({ ...filters, from: null })}>
                  <Text style={styles.activeFilterChipText}>{t('disputesAdmin.list.chip.from', { date: filters.from })}</Text>
                </TouchableOpacity>
              ) : null}
              {filters.to !== null ? (
                <TouchableOpacity testID="disputes.chip.to" style={styles.activeFilterChip} onPress={() => onFiltersChange({ ...filters, to: null })}>
                  <Text style={styles.activeFilterChipText}>{t('disputesAdmin.list.chip.to', { date: filters.to })}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity testID="disputes.clearFilters" style={styles.clearAllBtn} onPress={() => onFiltersChange(EMPTY_FILTERS)}>
                <Text style={styles.clearAllText}>{t('disputesAdmin.list.clearAll')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <ListBody list={list} filtered={filtered} onReset={() => onFiltersChange(EMPTY_FILTERS)} onOpenDispute={onOpenDispute} />
          <View style={styles.bottomSpacer} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

interface ListBodyProps {
  list: ReturnType<typeof useDisputeList>;
  filtered: boolean;
  onReset: () => void;
  onOpenDispute: (id: string) => void;
}

function ListBody({ list, filtered, onReset, onOpenDispute }: ListBodyProps) {
  if (list.isLoading) {
    return (
      <View testID="disputes.state.loading" style={styles.stateBox}>
        <ActivityIndicator color={adminColors.brand} />
        <Text style={styles.stateText}>{t('disputesAdmin.list.loading')}</Text>
      </View>
    );
  }
  if (list.items.length === 0 && list.error !== null && list.error !== undefined) {
    return (
      <TouchableOpacity testID="disputes.state.error" style={styles.stateBox} onPress={list.refresh} accessibilityRole="button">
        <Text style={styles.stateText}>{disputeErrorText(list.error)}</Text>
        <Text style={styles.stateRetry}>{t('disputesAdmin.list.error')}</Text>
      </TouchableOpacity>
    );
  }
  if (list.items.length === 0) {
    return (
      <View testID="disputes.state.empty" style={styles.emptyContainer}>
        <Text style={styles.emptyTitle}>{t(filtered ? 'disputesAdmin.list.emptyFiltered' : 'disputesAdmin.list.empty')}</Text>
        <Text style={styles.emptySubtitle}>{t(filtered ? 'disputesAdmin.list.emptyFilteredHint' : 'disputesAdmin.list.emptyHint')}</Text>
        {filtered ? (
          <TouchableOpacity testID="disputes.resetFilters" style={styles.resetFilterBtn} onPress={onReset}>
            <Text style={styles.resetFilterBtnText}>{t('disputesAdmin.list.resetFilters')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const count = list.items.length;
  return (
    <>
      <Text style={styles.disputeCount}>{count === 1 ? t('disputesAdmin.list.count.one') : t('disputesAdmin.list.count.other', { count })}</Text>
      {list.items.map((row) => (
        <DisputeCard key={row.id} row={row} onOpen={() => onOpenDispute(row.id)} />
      ))}
      {list.hasMore ? (
        <TouchableOpacity testID="disputes.loadMore" style={styles.loadMoreBtn} onPress={list.loadMore} accessibilityRole="button">
          <Text style={styles.detailsBtnText}>{t('disputesAdmin.list.loadMore')}</Text>
        </TouchableOpacity>
      ) : null}
      {list.error !== null && list.error !== undefined ? (
        <TouchableOpacity testID="disputes.state.moreError" style={styles.loadMoreBtn} onPress={list.loadMore} accessibilityRole="button">
          <Text style={styles.stateText}>{disputeErrorText(list.error)}</Text>
        </TouchableOpacity>
      ) : null}
    </>
  );
}

function DisputeCard({ row, onOpen }: { row: DisputeRow; onOpen: () => void }) {
  const tone = statusTone(row.status);
  return (
    <TouchableOpacity testID={`disputes.card.${row.id}`} style={styles.disputeCard} activeOpacity={0.85} onPress={onOpen} accessibilityRole="button">
      <View style={styles.cardTopRow}>
        <Text style={styles.cardId}>{orDash(row.number)}</Text>
        <TrendingLineIcon />
      </View>
      <View style={styles.badgesRow}>
        <View style={[styles.badgePill, { backgroundColor: tone.bg }]}>
          <Text style={[styles.badgeText, { color: tone.text }]}>{statusLabel(row.status)}</Text>
        </View>
      </View>
      <Text style={styles.disputeTitle}>{orDash(row.subject)}</Text>
      <Text style={styles.metaText}>{t('disputesAdmin.list.raisedBy', { name: orDash(row.farmerName) })}</Text>
      <Text style={styles.dateMetaText}>
        {t('disputesAdmin.list.dates', { created: dayLabel(row.createdAt), updated: dayLabel(row.updatedAt ?? row.mediatedAt) })}
      </Text>
      <TouchableOpacity testID={`disputes.details.${row.id}`} style={styles.detailsBtn} onPress={onOpen} accessibilityRole="button">
        <Text style={styles.detailsBtnText}>{t('disputesAdmin.list.viewDetails')}</Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );
}
