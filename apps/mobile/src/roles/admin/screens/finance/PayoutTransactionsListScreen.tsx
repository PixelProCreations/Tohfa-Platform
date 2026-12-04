// Design id: M13-S04
/**
 * Payout Transactions List Screen for Accounts & Finance (Super Admin).
 *
 * Displays all farmer payout transactions, status badges (Completed, Awaiting approval,
 * Processing, Failed), payment method details, and allows navigating into individual
 * payout approval / transaction details.
 *
 * Strictly follows admin design tokens (adminColors, adminRadius, adminSpacing, adminType).
 * No raw hex or rgba color literals.
 */
import React, { useMemo, useState } from 'react';
import { sum, type Money } from '@tohfa/shared-types';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  OverviewCardsGrid,
  OverviewDashboardCard,
} from '../../components/OverviewDashboardCard';
import {
  ChevronRightIcon,
  SearchIcon,
} from '../../components/AdminIcons';
import { PurchaseOrderPayoutScreen } from '../sales/PurchaseOrderPayoutScreen';
import { WalletScreen } from '../warehouse/wallet-cashtopup/WalletParts';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import {
  usePayoutPurchaseOrderLink,
  usePayoutTransactionList,
  type PayoutTransactionDto,
} from '../../api/payoutTransactions';
import { t } from '../../i18n';
import { formatAdminDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { moneyText } from '../dashboard/saOverviewFormat';

/** The four statuses the design shows. The API's eight map onto them in `toStatusLabel`. */
type PayoutStatusLabel = 'Completed' | 'Awaiting approval' | 'Processing' | 'Failed';

/**
 * One card. A payout summary row (openapi PayoutSummary) has no produce,
 * quantity, bank or payment mode, so the card shows the dash for those rather
 * than an invented value.
 */
export interface PayoutTransactionItem {
  id: string;
  payoutNumber: string;
  farmerName: string;
  farmerId: string;
  amount: Money;
  dateStr: string;
  status: PayoutStatusLabel;
}

/**
 * Presentation-only grouping: REQUESTED / PENDING_APPROVAL wait for approval,
 * APPROVED / PROCESSING are in flight, PAID is settled, and FAILED / REVERSED /
 * REJECTED all read as "Failed" because the design has no fifth state.
 */
function toStatusLabel(status: PayoutTransactionDto['status']): PayoutStatusLabel {
  switch (status) {
    case 'PAID':
      return 'Completed';
    case 'REQUESTED':
    case 'PENDING_APPROVAL':
      return 'Awaiting approval';
    case 'APPROVED':
    case 'PROCESSING':
      return 'Processing';
    default:
      return 'Failed';
  }
}

function toItem(dto: PayoutTransactionDto): PayoutTransactionItem {
  return {
    id: dto.id,
    payoutNumber: dto.payoutNumber,
    farmerName: dto.farmerName,
    farmerId: dto.farmerId,
    amount: dto.amount,
    dateStr: formatAdminDay(dto.requestedAt) || ADMIN_NO_VALUE,
    status: toStatusLabel(dto.status),
  };
}

type StatusFilter = 'All' | 'Completed' | 'Awaiting approval' | 'Processing' | 'Failed';

export interface PayoutTransactionsListScreenProps {
  onBack: () => void;
}

/**
 * Opens a payout's purchase order. The list row has no PO id, so it is read
 * from the payout detail; a payout with no purchase order goes back to the list.
 */
function PayoutPurchaseOrder({ payoutId, onBack }: { payoutId: string; onBack: () => void }) {
  const link = usePayoutPurchaseOrderLink(payoutId);
  const purchaseOrderId = link.data?.purchaseOrderId ?? null;
  if (purchaseOrderId) {
    return <PurchaseOrderPayoutScreen orderId={purchaseOrderId} onBack={onBack} />;
  }
  return (
    <WalletScreen
      title="Payout Transactions list"
      subtitle="Super Admin · Disbursals & Settlements"
      onBack={onBack}
    >
      {link.isPending ? (
        <AdminLoadingState variant="detail" screenName="payout-transaction-po" />
      ) : link.isError ? (
        <AdminErrorState error={link.error} onRetry={() => void link.refetch()} />
      ) : (
        <AdminEmptyState />
      )}
    </WalletScreen>
  );
}

export function PayoutTransactionsListScreen({ onBack }: PayoutTransactionsListScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<StatusFilter>('All');
  const [selectedPayoutId, setSelectedPayoutId] = useState<string | null>(null);

  const list = usePayoutTransactionList();
  const items = useMemo(() => list.items.map(toItem), [list.items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesFilter = selectedFilter === 'All' || item.status === selectedFilter;
      if (!matchesFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.payoutNumber.toLowerCase().includes(q) ||
        item.farmerName.toLowerCase().includes(q) ||
        item.farmerId.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, selectedFilter]);

  if (selectedPayoutId) {
    return <PayoutPurchaseOrder payoutId={selectedPayoutId} onBack={() => setSelectedPayoutId(null)} />;
  }

  // Counts come from the server's summary (they cover every page, not just the loaded ones).
  const summary = list.firstPage?.summary;
  const countOrDash = (n: number | undefined): string => (n === undefined ? ADMIN_NO_VALUE : String(n));
  const completedCount = summary?.paid;
  const awaitingCount = summary ? summary.requested + summary.pendingApproval : undefined;
  const failedCount = summary ? summary.failed + summary.reversed + (summary.rejected ?? 0) : undefined;
  // The summary has no amount, so the total is the sum of the paid rows. It is only the real total once every page is loaded.
  const totalDisbursedText =
    list.firstPage !== undefined && !list.hasMore
      ? moneyText(sum(items.filter((i) => i.status === 'Completed').map((i) => i.amount)))
      : ADMIN_NO_VALUE;

  return (
    <WalletScreen
      title="Payout Transactions list"
      subtitle="Super Admin · Disbursals & Settlements"
      onBack={onBack}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* KPI Grid using Reusable OverviewDashboardCard */}
        <OverviewCardsGrid style={styles.kpiGrid}>
          <OverviewDashboardCard
            value={totalDisbursedText}
            title="Total Disbursed"
            subtitle="Settled amounts"
            icon="wallet"
            preserveCase
          />
          <OverviewDashboardCard
            value={countOrDash(completedCount)}
            title="Completed"
            subtitle="Successful payouts"
            icon="clipboard"
            tone="success"
            preserveCase
          />
          <OverviewDashboardCard
            value={countOrDash(awaitingCount)}
            title="Awaiting"
            subtitle="Pending review"
            icon="clock"
            tone="warning"
            preserveCase
          />
          <OverviewDashboardCard
            value={countOrDash(failedCount)}
            title="Failed"
            subtitle="Requires retry"
            icon="alert"
            tone="danger"
            preserveCase
          />
        </OverviewCardsGrid>

        {/* Search Bar */}
        <View style={styles.searchBar}>
          <SearchIcon size={18} color={adminColors.placeholder} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by PY#, farmer, or produce"
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>

        {/* Status Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChipRow}>
          {(['All', 'Completed', 'Awaiting approval', 'Processing', 'Failed'] as StatusFilter[]).map((filter) => {
            const isActive = selectedFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[styles.filterChip, isActive && styles.filterChipActive]}
                onPress={() => setSelectedFilter(filter)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                  {filter}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* List of Payout Transactions */}
        <View style={styles.listContainer}>
          {filteredItems.map((item) => {
            const isCompleted = item.status === 'Completed';
            const isAwaiting = item.status === 'Awaiting approval';
            const isFailed = item.status === 'Failed';

            const badgeBg = isCompleted
              ? adminColors.success.bg
              : isAwaiting
              ? adminColors.brandTint
              : isFailed
              ? adminColors.danger.bg
              : adminColors.warning.bg;

            const badgeText = isCompleted
              ? adminColors.success.text
              : isAwaiting
              ? adminColors.brandDeep
              : isFailed
              ? adminColors.danger.text
              : adminColors.warning.text;

            return (
              <TouchableOpacity
                key={item.id}
                style={styles.transactionCard}
                onPress={() => setSelectedPayoutId(item.id)}
                activeOpacity={0.8}
              >
                <View style={styles.cardHeaderRow}>
                  <View style={styles.headerTitleGroup}>
                    <Text style={styles.payoutNumber}>{item.payoutNumber}</Text>
                    <Text style={styles.farmerName}>· {item.farmerName}</Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                    <Text style={[styles.statusBadgeText, { color: badgeText }]}>{item.status}</Text>
                  </View>
                </View>

                <View style={styles.amountProduceRow}>
                  <Text style={styles.amountText}>{moneyText(item.amount)}</Text>
                  <Text style={styles.produceText}>{ADMIN_NO_VALUE}</Text>
                </View>

                <View style={styles.cardFooterRow}>
                  <Text style={styles.bankDetailText}>{ADMIN_NO_VALUE}</Text>
                  <Text style={styles.dateText}>{item.dateStr}</Text>
                </View>

                <View style={styles.chevronHint}>
                  <ChevronRightIcon size={16} color={adminColors.muted} />
                </View>
              </TouchableOpacity>
            );
          })}

          {list.isLoading ? (
            <AdminLoadingState variant="list" screenName="payout-transactions-list" />
          ) : list.error ? (
            <AdminErrorState error={list.error} onRetry={list.refresh} />
          ) : filteredItems.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateText}>No payout transactions found.</Text>
            </View>
          ) : null}

          {list.hasMore && !list.isLoading ? (
            <TouchableOpacity style={styles.filterChip} onPress={list.loadMore} activeOpacity={0.8}>
              <Text style={styles.filterChipText}>{t('payoutTransactions.loadMore')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </WalletScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: adminSpacing.lg,
    paddingBottom: adminSpacing.xxxl * 2,
    gap: adminSpacing.md,
  },
  kpiGrid: {
    marginBottom: adminSpacing.xs,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  kpiLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.xs,
  },
  kpiValue: {
    ...adminType.kpiValue,
    color: adminColors.ink,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  searchInput: {
    ...adminType.body,
    flex: 1,
    color: adminColors.ink,
    paddingVertical: adminSpacing.sm,
  },
  filterChipRow: {
    flexDirection: 'row',
    gap: adminSpacing.xs,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  filterChipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  filterChipText: {
    ...adminType.caption,
    color: adminColors.muted,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: adminColors.onBrand,
  },
  listContainer: {
    gap: adminSpacing.sm,
    marginTop: adminSpacing.xs,
  },
  transactionCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.xs,
    ...adminShadow.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  payoutNumber: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  farmerName: {
    ...adminType.body,
    color: adminColors.muted,
  },
  statusBadge: {
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 2,
    borderRadius: adminRadius.sm,
  },
  statusBadgeText: {
    ...adminType.caption,
    fontWeight: '700',
  },
  amountProduceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  amountText: {
    ...adminType.title,
    color: adminColors.brandDeep,
  },
  produceText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  bankDetailText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  dateText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  chevronHint: {
    position: 'absolute',
    right: adminSpacing.md,
    top: '50%',
  },
  emptyState: {
    padding: adminSpacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyStateText: {
    ...adminType.body,
    color: adminColors.muted,
  },
});
