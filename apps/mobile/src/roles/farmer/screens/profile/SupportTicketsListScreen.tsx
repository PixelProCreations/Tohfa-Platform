import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyState, ErrorState, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { t } from '../../../../i18n/farmer';
import {
  formatTicketTimestamp,
  listMySupportTickets,
  listSupportTicketCategories,
  type FarmerSupportTicketCounts,
  type FarmerSupportTicketSummary,
  type SupportTicketCategory,
  type SupportTicketStatus,
} from '../../api/supportTickets';
import {
  CalendarSmallSvg,
  ChevronLeftSvg,
  ChevronRightSvg,
  ClipboardTicketIcon,
  FilterSvg,
  SearchSvg,
  SupportBannerCard,
  SupportCategoryPill,
  SupportScreenHeader,
  SupportStatusPill,
} from './support/supportComponents';

export interface SupportTicketsListScreenProps {
  onBack: () => void;
  onSelectTicket: (ticketId: string) => void;
  onNavigateToCreateTicket: () => void;
}

const PAGE_LIMIT = 4;

type TabStatus = 'ALL' | SupportTicketStatus;

const EMPTY_COUNTS: FarmerSupportTicketCounts = {
  all: 0,
  open: 0,
  inProgress: 0,
  resolved: 0,
  closed: 0,
};

export function SupportTicketsListScreen({
  onBack,
  onSelectTicket,
  onNavigateToCreateTicket,
}: SupportTicketsListScreenProps): React.JSX.Element {
  const [selectedStatus, setSelectedStatus] = useState<TabStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryCode, setSelectedCategoryCode] = useState<string>('');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [categories, setCategories] = useState<SupportTicketCategory[]>([]);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<FarmerSupportTicketSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<FarmerSupportTicketCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listSupportTicketCategories(controller.signal)
      .then((cats) => {
        if (!controller.signal.aborted) setCategories(cats);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const loadTickets = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const res = await listMySupportTickets(
        {
          page,
          limit: PAGE_LIMIT,
          status: selectedStatus === 'ALL' ? undefined : selectedStatus,
          categoryCode: selectedCategoryCode || undefined,
          search: searchQuery || undefined,
        },
        signal,
      );
      if (signal?.aborted) return;
      setItems(res.items);
      setTotal(res.total);
      setCounts(res.counts);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : t('farmer.support.list.loadFailed'));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [page, selectedStatus, selectedCategoryCode, searchQuery]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void loadTickets(controller.signal);
    return () => controller.abort();
  }, [loadTickets]);

  const categoryNameMap = new Map(categories.map((c) => [c.code, c.name]));
  const resolveCategoryName = (code: string): string => {
    const fromApi = categoryNameMap.get(code);
    if (fromApi) return fromApi;
    if (code === 'LISTINGS') return t('farmer.support.categories.listings');
    if (code === 'PAYMENTS') return t('farmer.support.categories.payments');
    if (code === 'CROPS_HARVESTING') return t('farmer.support.categories.cropsHarvesting');
    if (code === 'INVENTORY_STOCK') return t('farmer.support.categories.inventoryStock');
    if (code === 'ACCOUNT') return t('farmer.support.categories.account');
    return t('farmer.support.categories.other');
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1).slice(
    Math.max(0, Math.min(page - 2, totalPages - 3)),
    Math.max(3, Math.min(page + 1, totalPages)),
  );

  const statusTabs: { id: TabStatus; label: string; count: number }[] = [
    { id: 'ALL', label: t('farmer.support.list.tabAll'), count: counts.all },
    { id: 'OPEN', label: t('farmer.support.status.open'), count: counts.open },
    { id: 'IN_PROGRESS', label: t('farmer.support.status.inProgress'), count: counts.inProgress },
    { id: 'RESOLVED', label: t('farmer.support.status.resolved'), count: counts.resolved },
    { id: 'CLOSED', label: t('farmer.support.status.closed'), count: counts.closed },
  ];

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      <SupportScreenHeader
        title={t('farmer.support.list.title')}
        subtitle={t('farmer.support.list.subtitle')}
        onBack={onBack}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadTickets();
            }}
            colors={[P.greenDeep1]}
          />
        }
      >
        <SupportBannerCard
          icon={<ClipboardTicketIcon size={22} color={P.greenDeep1} />}
          title={t('farmer.support.list.bannerTitle')}
          subtitle={t('farmer.support.list.bannerSubtitle')}
        />

        {/* Status Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          {statusTabs.map((tab) => {
            const active = selectedStatus === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.statusChip, active && styles.statusChipActive]}
                onPress={() => {
                  setSelectedStatus(tab.id);
                  setPage(1);
                }}
                activeOpacity={0.8}
                testID={`farmer-support-tab-${tab.id}`}
              >
                <Text style={[styles.statusChipText, active && styles.statusChipTextActive]}>
                  {tab.count > 0 || tab.id === 'ALL' ? `${tab.label} (${tab.count})` : tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search + Filter */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <SearchSvg size={18} color={P.greenDeep1} />
            <TextInput
              value={searchQuery}
              onChangeText={(txt) => {
                setSearchQuery(txt);
                setPage(1);
              }}
              placeholder={t('farmer.support.list.searchPlaceholder')}
              placeholderTextColor={P.stoneMuted}
              style={styles.searchInput}
              testID="farmer-support-tickets-search"
            />
          </View>
          <TouchableOpacity
            style={[styles.filterBtn, selectedCategoryCode !== '' && styles.filterBtnActive]}
            onPress={() => setShowFilterModal(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.support.list.filterCategory')}
            testID="farmer-support-filter-btn"
          >
            <FilterSvg size={18} color={P.greenDeep1} />
          </TouchableOpacity>
        </View>

        {/* List Body */}
        {loading && items.length === 0 ? (
          <View style={styles.loaderWrap}>
            <ActivityIndicator size="large" color={P.greenDeep1} />
          </View>
        ) : error ? (
          <ErrorState
            message={error}
            onRetry={() => {
              setLoading(true);
              void loadTickets();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            iconName="assignment"
            title={t('farmer.support.list.emptyTitle')}
            message={t('farmer.support.list.emptyMessage')}
            action={{
              label: t('farmer.support.home.createTicketTitle'),
              onPress: onNavigateToCreateTicket,
            }}
            testID="farmer-support-tickets-empty"
          />
        ) : (
          <View style={styles.cardsList}>
            {items.map((ticket) => (
              <TouchableOpacity
                key={ticket.id}
                style={styles.ticketCard}
                onPress={() => onSelectTicket(ticket.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID={`farmer-support-ticket-card-${ticket.ticketNumber}`}
              >
                <View style={styles.cardTopRow}>
                  <Text style={styles.ticketNumber}>{ticket.ticketNumber}</Text>
                  <SupportStatusPill status={ticket.status} />
                </View>

                <Text style={styles.ticketSubject} numberOfLines={2}>
                  {ticket.subject}
                </Text>

                <View style={styles.snippetRow}>
                  <Text style={styles.ticketSnippet} numberOfLines={1}>
                    {ticket.description}
                  </Text>
                  <ChevronRightSvg size={18} color={P.twGray500} />
                </View>

                <View style={styles.cardMetaRow}>
                  <SupportCategoryPill
                    code={ticket.categoryCode}
                    label={resolveCategoryName(ticket.categoryCode)}
                  />
                  <View style={styles.dateRow}>
                    <CalendarSmallSvg size={14} color={P.greyMid1} />
                    <Text style={styles.dateText}>{formatTicketTimestamp(ticket.createdAt)}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}

            {/* Pagination */}
            {totalPages > 1 ? (
              <View style={styles.paginationRow} testID="farmer-support-pagination">
                <TouchableOpacity
                  style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
                  disabled={page <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.support.list.prevPage')}
                >
                  <ChevronLeftSvg size={18} color={P.twGray700} />
                </TouchableOpacity>

                {pageNumbers.map((num) => {
                  const active = num === page;
                  return (
                    <TouchableOpacity
                      key={num}
                      style={[styles.pageBtn, active && styles.pageBtnActive]}
                      onPress={() => setPage(num)}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.pageBtnText, active && styles.pageBtnTextActive]}>{num}</Text>
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  style={[styles.pageBtn, page >= totalPages && styles.pageBtnDisabled]}
                  disabled={page >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.support.list.nextPage')}
                >
                  <ChevronRightSvg size={18} color={P.twGray700} />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* Category Filter Modal */}
      <Modal
        visible={showFilterModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowFilterModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t('farmer.support.list.filterCategory')}</Text>
            <TouchableOpacity
              style={[styles.filterOption, selectedCategoryCode === '' && styles.filterOptionActive]}
              onPress={() => {
                setSelectedCategoryCode('');
                setPage(1);
                setShowFilterModal(false);
              }}
            >
              <Text style={styles.filterOptionText}>{t('farmer.support.list.allCategories')}</Text>
            </TouchableOpacity>
            {categories.map((cat) => (
              <TouchableOpacity
                key={cat.code}
                style={[styles.filterOption, selectedCategoryCode === cat.code && styles.filterOptionActive]}
                onPress={() => {
                  setSelectedCategoryCode(cat.code);
                  setPage(1);
                  setShowFilterModal(false);
                }}
              >
                <Text style={styles.filterOptionText}>{cat.name}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setShowFilterModal(false)}>
              <Text style={styles.modalCloseText}>{t('farmer.common.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  chipsScroll: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  statusChip: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.sm,
    minHeight: MIN_TOUCH_TARGET - 6,
    justifyContent: 'center',
  },
  statusChipActive: {
    backgroundColor: P.greenDeep1,
    borderColor: P.greenDeep1,
  },
  statusChipText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.semibold,
    color: P.nearBlackDark2,
  },
  statusChipTextActive: {
    color: P.weatherCloudWhite,
    fontWeight: weights.bold,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smMd,
    marginBottom: spacing.mdLg,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    minHeight: MIN_TOUCH_TARGET + 4,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.body,
    color: P.nearBlackDark2,
  },
  filterBtn: {
    width: MIN_TOUCH_TARGET + 4,
    height: MIN_TOUCH_TARGET + 4,
    borderRadius: radius.lg,
    backgroundColor: P.greenTint3,
    borderWidth: 1,
    borderColor: P.green200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    borderColor: P.greenDeep1,
    backgroundColor: P.greenTint5,
  },
  loaderWrap: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
  },
  cardsList: {
    gap: spacing.md,
  },
  ticketCard: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.xsSm,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ticketNumber: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    fontWeight: weights.medium,
  },
  ticketSubject: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  snippetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ticketSnippet: {
    flex: 1,
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.smMd,
    marginTop: spacing.xs,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  dateText: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  pageBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: P.sageBorder,
    backgroundColor: P.weatherCloudWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBtnActive: {
    backgroundColor: P.greenDeep1,
    borderColor: P.greenDeep1,
  },
  pageBtnDisabled: {
    opacity: 0.45,
  },
  pageBtnText: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  pageBtnTextActive: {
    color: P.weatherCloudWhite,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.xsSm,
  },
  modalTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    marginBottom: spacing.xs,
  },
  filterOption: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
  },
  filterOptionActive: {
    backgroundColor: P.greenTint3,
  },
  filterOptionText: {
    fontSize: typography.body,
    color: P.nearBlackDark2,
    fontWeight: weights.medium,
  },
  modalCloseBtn: {
    marginTop: spacing.sm,
    alignSelf: 'flex-end',
    padding: spacing.sm,
  },
  modalCloseText: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
});
