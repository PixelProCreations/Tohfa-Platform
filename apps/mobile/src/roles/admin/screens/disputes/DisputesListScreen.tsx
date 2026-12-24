/**
 * Disputes list: GET /admin/disputes, newest first, filterable by status.
 * Brand header with back, status chips (All + the five API statuses), one card
 * per dispute, pull-to-refresh, "Load more" for the next cursor page, and the
 * shared loading / error-with-retry / empty states.
 *
 * Gated on dispute.farmer.mediate: without it the no-access state is drawn and
 * the list query is disabled (nothing is fetched).
 */
import React, { useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Icon, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { useDisputeList } from '../../api/disputesHooks';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import { t, type TranslationKey } from '../../i18n';
import { adminColors } from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { DISPUTE_FILTERS, filterToStatus, toDisputeRow, type DisputeFilter, type DisputeRow } from './disputesLogic';
import { DISPUTES_ICON, styles } from './disputesStyles';

export interface DisputesListScreenProps {
  allowed: boolean;
  onBack: () => void;
  onOpen: (disputeId: string) => void;
}

function filterLabel(filter: DisputeFilter): string {
  return t(filter === 'ALL' ? 'disputes.filter.ALL' : (`disputes.status.${filter}` as TranslationKey));
}

export function DisputesListScreen({ allowed, onBack, onOpen }: DisputesListScreenProps) {
  const [filter, setFilter] = useState<DisputeFilter>('ALL');
  const list = useDisputeList(filterToStatus(filter), { enabled: allowed });
  const rows = allowed ? list.items.map(toDisputeRow) : [];

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />
      <Header
        title={t('disputes.title')}
        subtitle={
          allowed && !list.isLoading
            ? rows.length === 1
              ? t('disputes.subtitle.one')
              : t('disputes.subtitle.other', { count: rows.length })
            : null
        }
        onBack={onBack}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          allowed ? (
            <RefreshControl refreshing={list.isRefreshing} onRefresh={list.refresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
        testID="disputes.list.scroll"
      >
        {!allowed ? (
          <NoAccess />
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chipsContainer}>
              {DISPUTE_FILTERS.map((f) => {
                const active = f === filter;
                return (
                  <TouchableOpacity
                    key={f}
                    onPress={() => setFilter(f)}
                    style={[styles.chip, active && styles.chipActive]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={`disputes.filter.${f}`}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{filterLabel(f)}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {list.isLoading ? (
              <AdminLoadingState label={t('disputes.state.loading')} variant="cards" screenName="disputes" />
            ) : rows.length === 0 && list.error !== null && list.error !== undefined ? (
              <AdminErrorState error={list.error} onRetry={list.refresh} />
            ) : rows.length === 0 ? (
              <AdminEmptyState title={t('disputes.state.empty')} subtitle={t('disputes.state.emptyHint')} testID="disputes.empty" />
            ) : (
              <View style={styles.list}>
                {rows.map((row) => (
                  <DisputeCard key={row.id} row={row} onPress={() => onOpen(row.id)} />
                ))}
                {list.hasMore ? (
                  <TouchableOpacity style={styles.loadMore} onPress={list.loadMore} accessibilityRole="button" testID="disputes.loadMore">
                    <Text style={styles.loadMoreText}>{t('disputes.loadMore')}</Text>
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

function DisputeCard({ row, onPress }: { row: DisputeRow; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={t('disputes.card.open', { ref: row.reference })}
      testID={`disputes.row.${row.id}`}
    >
      <View style={styles.cardHead}>
        <View style={styles.cardHeadText}>
          <Text style={styles.reference}>{row.reference}</Text>
          <Text style={styles.subject} numberOfLines={2}>
            {row.subject}
          </Text>
        </View>
        <AdminStatusBadge status={row.status} label={row.statusLabel} tone={row.tone} size="sm" />
      </View>
      <Text style={styles.meta} numberOfLines={1}>
        {t('disputes.card.farmer', { name: row.farmerName ?? ADMIN_NO_VALUE })}
      </Text>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>{t('disputes.card.raised', { date: row.raisedOn ?? ADMIN_NO_VALUE })}</Text>
        {row.claim === null ? null : <Text style={styles.claim}>{t('disputes.card.claim', { amount: row.claim })}</Text>}
      </View>
    </TouchableOpacity>
  );
}

export function Header({ title, subtitle, onBack }: { title: string; subtitle: string | null; onBack: () => void }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        style={styles.backBtn}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('disputes.back')}
        testID="disputes.back"
      >
        <Icon name="arrow_back" size={DISPUTES_ICON} color={adminColors.ink} />
      </TouchableOpacity>
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle === null ? null : (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
    </View>
  );
}

export function NoAccess() {
  return (
    <View style={styles.stateBox} testID="disputes.noAccess">
      <View style={styles.stateIcon}>
        <Icon name="lock" size={DISPUTES_ICON} color={adminColors.brand} />
      </View>
      <Text style={styles.stateText}>{t('disputes.state.noAccess')}</Text>
    </View>
  );
}
