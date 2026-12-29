// Design id: M8-S07
/**
 * Top-Up History: read-only list of cash top-ups. Rows are limited to the own
 * warehouse when scope.warehouseId is set; the all-warehouses selector (and a
 * per-row warehouse label) appears only for Main (scope.warehouseId undefined).
 * Opening a row is the flow's TopUpDetails route (it used to be nested here).
 *
 * Absorbs dashboard/MainWarehouseTopUpHistoryScreen: its per-row warehouse
 * label and Success / Failed counters are the Main (all-warehouses) view here.
 */
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAdminQuery } from '../../../api/hooks';
import { adminKeys } from '../../../api/queryKeys';
import { listAdminWalletTransactions } from '../../../api/walletAdmin';
import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { AdminErrorState } from '../shared/AsyncStates';
import { istToday } from '../finance-expenses/mappers';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { useWalletWarehouseScopes } from './useWalletData';
import { toTopUpHistoryRow, topUpHistoryKpis } from './mappers';
import type { TopUpHistoryRow, TopUpStatus, WalletTransactionRecord, WarehouseScope, WarehouseScreenBaseProps } from './types';
import {
  EmptyState,
  HeaderIconButton,
  KpiRow,
  ScopeHeader,
  SearchBar,
  SlidersIcon,
  StatusBadge,
  WalletScreen,
  WarehouseTabBar,
  inScope,
  isAllWarehouses,
  walletLayout,
} from './WalletParts';

export interface TopUpHistoryScreenProps extends WarehouseScreenBaseProps {
  /** Host override (tests, previews). Undefined reads GET /admin/wallets/transactions. */
  rows?: readonly TopUpHistoryRow[] | undefined;
  /** Warehouses for the Main all-warehouses selector (ignored for a Sub scope). */
  warehouseOptions?: readonly WarehouseScope[] | undefined;
  onSelectTransaction: (transaction: WalletTransactionRecord) => void;
}

const PAGE = 2;
/** Server maximum page size; Load More below pages the loaded rows on the client. */
const HISTORY_LIMIT = 100;
const STATUS_TONE: Record<TopUpStatus, 'success' | 'warning' | 'danger'> = {
  Completed: 'success',
  Pending: 'warning',
  Failed: 'danger',
};

/** The history row as a top-up record for the details screen; what the row does not carry stays out. */
export function toTopUpRecord(row: TopUpHistoryRow, warehouseName: string | undefined): WalletTransactionRecord {
  return {
    customerName: row.customerName,
    customerId: row.customerId,
    previousBalance: row.previousBalance,
    amount: row.amount,
    newBalance: row.newBalance,
    transactionId: row.id,
    status: row.status,
    type: 'Cash Top-Up',
    fiscalCashTag: row.fiscalTag,
    dateTime: `${row.date}, ${row.time}`,
    createdAt: `${row.date}, ${row.time}`,
    warehouseId: row.warehouseId,
    warehouseName,
  };
}

export function TopUpHistoryScreen({
  scope,
  can,
  onBack,
  onTabChange,
  rows: rowsOverride,
  warehouseOptions: warehouseOptionsOverride,
  onSelectTransaction,
}: TopUpHistoryScreenProps) {
  const [search, setSearch] = useState('');
  const [itemsCount, setItemsCount] = useState(PAGE);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | undefined>(undefined);
  const allWarehouses = isAllWarehouses(scope);
  // The live list (warehouse uuids, as the rows carry); a sample code would name and match nothing.
  const liveWarehouses = useWalletWarehouseScopes(scope, can);
  const warehouseOptions = warehouseOptionsOverride ?? liveWarehouses;

  // All top-ups (cash + digital). The server scopes the ledger to the caller (BR-30).
  const history = useAdminQuery(
    adminKeys.scoped('wallet', scope.warehouseId, { resource: 'topup-history', type: 'top-up' }),
    (signal) => listAdminWalletTransactions({ type: 'top-up', limit: HISTORY_LIMIT }, signal),
    { enabled: rowsOverride === undefined },
  );
  const liveRows = useMemo(() => history.data?.items.map(toTopUpHistoryRow), [history.data]);
  const kpis = topUpHistoryKpis(history.data?.items, Boolean(history.data?.page.nextCursor), istToday(), scope.warehouseId);
  // No sample fallback: a pending or failed read shows its own state below, never invented rows.
  const rows: readonly TopUpHistoryRow[] = rowsOverride ?? liveRows ?? [];
  const isLoading = rowsOverride === undefined && history.isPending;
  const loadError = rowsOverride === undefined ? history.error : null;
  // Live rows carry the server's warehouse uuid, host-supplied rows may carry a code (WH-COON); see inScope.
  const isLive = rowsOverride === undefined && liveRows !== undefined;

  const warehouseLabelOf = (warehouseId: string): string =>
    warehouseOptions.find((w) => w.warehouseId === warehouseId)?.warehouseName ?? ADMIN_NO_VALUE;

  const scoped = useMemo(() => {
    const rowScope: WarehouseScope = isLive ? { ...scope, warehouseCode: undefined } : scope;
    return rows.filter((row) => inScope(rowScope, row.warehouseId === '' ? undefined : row.warehouseId, selectedWarehouseId));
  }, [rows, scope, selectedWarehouseId, isLive]);
  const query = search.trim().toLowerCase();
  const filtered = scoped
    .slice(0, itemsCount)
    .filter(
      (row) =>
        row.id.toLowerCase().includes(query) ||
        row.customerName.toLowerCase().includes(query) ||
        row.customerId.toLowerCase().includes(query) ||
        row.fiscalTag.toLowerCase().includes(query),
    );
  const completed = scoped.filter((row) => row.status === 'Completed').length;
  const failed = scoped.filter((row) => row.status === 'Failed').length;

  return (
    <WalletScreen
      title="Top-Up History"
      onBack={onBack}
      headerRight={
        <HeaderIconButton
          accessibilityLabel="Filter top-ups"
          onPress={() => Alert.alert('Filter', 'Filter by Date, Amount range or Status.')}
        >
          <SlidersIcon />
        </HeaderIconButton>
      }
      headerExtra={
        <ScopeHeader
          scope={scope}
          warehouseOptions={warehouseOptions}
          selectedWarehouseId={selectedWarehouseId}
          onSelectWarehouse={(id) => {
            setSelectedWarehouseId(id);
            setItemsCount(PAGE);
          }}
        />
      }
      footer={<WarehouseTabBar onTabChange={onTabChange} onBack={onBack} />}
    >
      <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false}>
        {allWarehouses ? (
          <KpiRow
            items={[
              { value: String(scoped.length), label: 'TOP-UPS' },
              { value: String(completed), label: 'SUCCESS', tone: 'success' },
              { value: String(failed), label: 'FAILED', tone: 'danger' },
            ]}
          />
        ) : (
          <KpiRow
            items={[
              { value: kpis.today, label: 'TODAY' },
              { value: kpis.thisMonth, label: 'THIS MONTH' },
              { value: kpis.cashCollected, label: 'CASH COLLECTED' },
            ]}
          />
        )}

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search Customer ID / Transaction ID / Fiscal Tag"
        />

        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color={adminColors.brand} />
          </View>
        ) : loadError !== null && loadError !== undefined ? (
          <AdminErrorState error={loadError} onRetry={() => void history.refetch()} />
        ) : filtered.length === 0 ? (
          <EmptyState title={t('wallet.history.empty.title')} subtitle={t('wallet.history.empty.subtitle')} />
        ) : (
          filtered.map((row) => (
            <TouchableOpacity
              key={row.id}
              style={styles.rowCard}
              onPress={() => onSelectTransaction(toTopUpRecord(row, warehouseOptions.find((w) => w.warehouseId === row.warehouseId)?.warehouseName))}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <View style={styles.rowTop}>
                <Text style={styles.rowId}>{row.id}</Text>
                <StatusBadge label={row.status} tone={STATUS_TONE[row.status]} />
              </View>
              <Text style={styles.rowCustomer}>
                {row.customerName} · {row.customerId}
              </Text>
              <View style={styles.rowMiddle}>
                <Text style={styles.rowMeta}>Fiscal Tag: {row.fiscalTag}</Text>
                <Text style={styles.rowAmount}>{row.amount}</Text>
              </View>
              <View style={styles.rowBottom}>
                <Text style={styles.rowMeta}>
                  {allWarehouses ? `${row.date} · ${warehouseLabelOf(row.warehouseId)}` : row.date}
                </Text>
                <Text style={styles.rowMeta}>{row.time}</Text>
              </View>
            </TouchableOpacity>
          ))
        )}

        {itemsCount < scoped.length ? (
          <TouchableOpacity
            style={styles.loadMore}
            onPress={() => setItemsCount((count) => Math.min(count + PAGE, scoped.length))}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.loadMoreText}>Load More ↓</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </WalletScreen>
  );
}

const styles = StyleSheet.create({
  rowCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowId: { ...adminType.rowTitle, color: adminColors.brandDeep },
  rowCustomer: { ...adminType.body, color: adminColors.ink, marginTop: adminSpacing.xs },
  rowMiddle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: adminSpacing.xs },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', marginTop: adminSpacing.xs },
  rowMeta: { ...adminType.rowMeta, color: adminColors.muted },
  rowAmount: { ...adminType.sectionHead, color: adminColors.ink },
  loading: { alignItems: 'center', paddingVertical: adminSpacing.lg },
  loadMore: { alignItems: 'center', paddingVertical: adminSpacing.md },
  loadMoreText: { ...adminType.rowTitle, color: adminColors.brand },
});
