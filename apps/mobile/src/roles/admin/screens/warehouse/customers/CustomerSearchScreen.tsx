/**
 * Customer Search: find a customer to view their wallet or take a cash top-up.
 *
 * Serves both Main Warehouse admins (scope.warehouseId undefined = all
 * warehouses) and Sub Warehouse admins (one warehouse). The whole screen is
 * gated by 'customer.list.view'. This is presentation only; the server
 * re-checks the code and the warehouse scope on every request (CLAUDE.md 2.1).
 *
 * Live mode (plan phase 9, `live`): the wallet flow passes the counter lookup
 * (GET /admin/sales/customers/lookup, sales.sale.create) and this screen only
 * draws it: the search box, the server's matches (masked mobile as sent,
 * BR-92g) and the loading / error / no-match states. No sample rows, recent
 * searches or scanner stub are shown then. Without `live` the screen reads the
 * server customer list instead (GET /admin/customers, customer.list.view, the
 * same search the Customers list uses): loading, error and empty states, no
 * sample rows.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import { CustomerWalletScreen } from '../wallet-cashtopup/CustomerWalletScreen';
import { LOOKUP_NO_MATCH_KEY, type LookupView, type TopUpCustomer } from '../wallet-cashtopup/mappers';
import { useAdminQuery } from '../../../api/hooks';
import { adminKeys } from '../../../api/queryKeys';
import type { WalletTransactionDto } from '../../../api/customers';
import { listAdminWalletTransactions, type AdminWalletTransactionItemDto } from '../../../api/walletAdmin';
import { t } from '../../../i18n';
import { formatPaise } from '../../../money/paise';
import { adminColors, adminType, adminRadius, adminSpacing } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import type { WarehouseScreenBaseProps } from '../finance-expenses';
import { customerIdParam, customerSearchQuery, toWalletScreenTransaction, toWalletTxnRow } from './mappers';
import type { CustomerRow, CustomerSearchItem } from './types';
import { useCustomerList } from './useCustomersData';

/** Newest ledger rows shown in the customer wallet's history (server max is 100). */
const WALLET_HISTORY_LIMIT = 50;

/** Pause after the last keystroke before the list is searched (same as the Customers list). */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The admin ledger row as the per-customer ledger row the shared mapper takes. The fields the mapper
 * reads are identical; the admin endpoint also returns TRANSFER_OUT, which the mapper's type table
 * does not list and shows as the 'unknown' label rather than failing.
 */
function toLedgerRowDto(item: AdminWalletTransactionItemDto): WalletTransactionDto {
  return {
    id: item.id,
    walletId: item.walletId,
    txnType: item.txnType as WalletTransactionDto['txnType'],
    amount: item.amount as WalletTransactionDto['amount'],
    balanceAfter: item.balanceAfter as WalletTransactionDto['balanceAfter'],
    refType: item.refType,
    refId: item.refId,
    fiscalCashTag: item.fiscalCashTag,
    warehouseId: item.warehouseId,
    performedBy: item.performedBy,
    performedAt: item.performedAt,
    remarks: item.remarks,
  };
}

function ArrowBackIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M21 21l-4.35-4.35"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** The live counter lookup, owned by the wallet flow (plan phase 9). */
export interface CustomerLookupLiveProps {
  query: string;
  onQueryChange: (text: string) => void;
  customers: readonly TopUpCustomer[];
  view: LookupView;
  error: unknown;
  onRetry: () => void;
  onSelect: (customer: TopUpCustomer) => void;
}

export interface CustomerSearchScreenProps extends WarehouseScreenBaseProps {
  onSelectCustomer?: ((name: string, id?: string) => void) | ((customer: CustomerSearchItem) => void);
  onNavigateToWallet?: (customer: CustomerSearchItem) => void;
  onNavigateToCashTopUp?: ((customer?: CustomerSearchItem) => void) | undefined;
  /** Live mode: the server lookup instead of the sample search. */
  live?: CustomerLookupLiveProps | undefined;
}

/** The live lookup's body (search box, matches, states). */
function LiveLookupBody({ can, live }: { can: WarehouseScreenBaseProps['can']; live: CustomerLookupLiveProps }) {
  // The lookup's own code; hiding is presentation only, the server re-checks it.
  if (!can('sales.sale.create')) {
    return (
      <View style={styles.scrollContent}>
        <View style={styles.deniedCard}>
          <Text style={styles.deniedText}>{t('wallet.lookup.notAvailable')}</Text>
        </View>
      </View>
    );
  }
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.searchBarContainer}>
        <SearchIcon size={18} color={adminColors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder={t('wallet.lookup.placeholder')}
          placeholderTextColor={adminColors.placeholder}
          value={live.query}
          onChangeText={live.onQueryChange}
          autoFocus={true}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>

      <View style={styles.sectionWrap}>
        {live.view === 'idle' ? <Text style={styles.emptyText}>{t('wallet.lookup.prompt')}</Text> : null}
        {live.view === 'loading' ? <AdminLoadingState /> : null}
        {live.view === 'error' ? <AdminErrorState error={live.error} onRetry={live.onRetry} /> : null}
        {live.view === 'noMatch' ? <AdminEmptyState title={t(LOOKUP_NO_MATCH_KEY)} /> : null}
        {live.view === 'ready' ? (
          <>
            <Text style={styles.resultsHeader}>{t('wallet.lookup.results')}</Text>
            {live.customers.map((c) => (
              <TouchableOpacity
                key={c.customerUuid}
                style={styles.customerResultCard}
                onPress={() => live.onSelect(c)}
                activeOpacity={0.75}
                accessibilityRole="button"
              >
                <View style={styles.flex}>
                  <Text style={styles.custResultName}>{c.name}</Text>
                  <Text style={styles.custResultSub}>
                    {c.code} · {c.mobileMasked}
                  </Text>
                </View>
                {c.balancePaise === null ? null : (
                  <View style={styles.custBalancePill}>
                    <Text style={styles.custBalanceText}>{formatPaise(c.balancePaise)}</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))}
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

/**
 * A listed customer as the search row. The list carries no wallet balance, so `balance` is empty
 * and the row shows none (never a made-up figure). `id` is the uuid, the only key the API looks a
 * customer up by; `phone` is the masked mobile exactly as the server sent it (BR-92).
 */
function toSearchItem(row: CustomerRow): CustomerSearchItem {
  return { name: row.name, code: row.code, id: row.id, phone: row.mobileMasked, balance: '', status: row.statusLabel };
}

/** The non-live body: the search box and the server's customer list with its states. */
function CustomerListBody({
  scope,
  onPress,
}: {
  scope: WarehouseScreenBaseProps['scope'];
  onPress: (customer: CustomerSearchItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState<string | undefined>(undefined);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(customerSearchQuery(query)), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const list = useCustomerList(scope.warehouseId, debounced);
  const hasQuery = debounced !== undefined;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.searchBarContainer}>
        <SearchIcon size={18} color={adminColors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search Customer ID or mobile number"
          placeholderTextColor={adminColors.placeholder}
          value={query}
          onChangeText={setQuery}
          autoFocus={true}
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>

      {/* Read-only scope indicator, not a toggle. Main Warehouse searches every warehouse; a Sub
          Warehouse admin is limited to their own warehouse server-side, so no pill is shown for them. */}
      {scope.warehouseId === undefined && (
        <View style={styles.scopePill}>
          <Text style={styles.scopePillText}>All warehouses</Text>
        </View>
      )}

      <View style={styles.sectionWrap}>
        <Text style={styles.resultsHeader}>{hasQuery ? 'Matching Customers' : 'Recent / Suggested Customers'}</Text>
        {list.items.length === 0 ? (
          list.isLoading ? (
            <AdminLoadingState />
          ) : list.error !== null && list.error !== undefined ? (
            <AdminErrorState error={list.error} onRetry={list.refresh} />
          ) : (
            <AdminEmptyState variant="compact" title={t(hasQuery ? 'customers.search.noMatch' : 'customers.search.noRecent')} />
          )
        ) : (
          list.items.map((row) => (
            <TouchableOpacity
              key={row.id}
              style={styles.customerResultCard}
              onPress={() => onPress(toSearchItem(row))}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <View style={styles.flex}>
                <Text style={styles.custResultName}>{row.name}</Text>
                <Text style={styles.custResultSub}>
                  {row.code} · {row.mobileMasked}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
        {list.hasMore ? (
          <TouchableOpacity style={styles.loadMore} onPress={list.loadMore} activeOpacity={0.7} accessibilityRole="button">
            <Text style={styles.loadMoreText}>{t('customers.loadMore')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
}

export function CustomerSearchScreen({
  scope,
  can,
  onBack,
  onSelectCustomer,
  onNavigateToWallet,
  onNavigateToCashTopUp,
  live,
}: CustomerSearchScreenProps) {
  // Hooks stay unconditional and before every early return.
  const [selectedCustomerForWallet, setSelectedCustomerForWallet] = useState<CustomerSearchItem | null>(null);

  // The selected customer's ledger (GET /admin/wallets/transactions, wallet.admin.view; the server
  // scopes it to the caller's warehouse). Search rows carry the customer uuid; a row without one
  // (a host-supplied customer) has nothing the API can look up, so no request is sent.
  const walletCustomerId = customerIdParam(selectedCustomerForWallet?.id);
  const walletHistory = useAdminQuery(
    adminKeys.scoped('wallet', scope.warehouseId, { resource: 'customer-transactions', customerId: walletCustomerId ?? null }),
    (signal) => listAdminWalletTransactions({ customerId: walletCustomerId, limit: WALLET_HISTORY_LIMIT }, signal),
    { enabled: walletCustomerId !== undefined },
  );
  const walletTransactions = useMemo(() => {
    // No uuid or a failed/pending read: nothing to show (the screen draws its own empty state).
    if (walletCustomerId === undefined || walletHistory.data === undefined) return [];
    const now = new Date();
    return walletHistory.data.items.map((item) => toWalletScreenTransaction(toWalletTxnRow(toLedgerRowDto(item), now)));
  }, [walletCustomerId, walletHistory.data, walletHistory.error]);

  if (live !== undefined) {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
          >
            <ArrowBackIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('wallet.lookup.title')}</Text>
        </View>
        <LiveLookupBody can={can} live={live} />
      </SafeAreaView>
    );
  }

  // Declared before the internal-wallet branch below, which calls it.
  const handleCustomerPress = (c: CustomerSearchItem) => {
    if (onNavigateToWallet) {
      onNavigateToWallet(c);
    } else if (onSelectCustomer) {
      if ((onSelectCustomer as any).length >= 2) {
        // Navigate by uuid, not the human-readable code (CLAUDE.md: UUID-based navigation).
        (onSelectCustomer as any)(c.name, c.id ?? c.code);
      } else {
        (onSelectCustomer as any)(c);
      }
    } else {
      setSelectedCustomerForWallet(c);
    }
  };

  // If a customer is opened internally without onNavigateToWallet, show customer wallet
  if (selectedCustomerForWallet) {
    return (
      <CustomerWalletScreen
        scope={scope}
        can={can}
        customer={{
          name: selectedCustomerForWallet.name,
          id: selectedCustomerForWallet.code,
          mobile: selectedCustomerForWallet.phone,
          // The list carries no balance or totals; the screen shows an em-dash for what is absent.
          ...(selectedCustomerForWallet.balance === '' ? {} : { balance: selectedCustomerForWallet.balance }),
        }}
        transactions={walletTransactions}
        onBack={() => setSelectedCustomerForWallet(null)}
        onCashTopUp={() => {
          if (onNavigateToCashTopUp) {
            onNavigateToCashTopUp(selectedCustomerForWallet);
          } else if (onSelectCustomer) {
            handleCustomerPress(selectedCustomerForWallet);
          }
        }}
      />
    );
  }

  // Hiding the screen is presentation only; the server re-checks
  // 'customer.list.view' (and the warehouse scope) on every request.
  if (!can('customer.list.view')) {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <ArrowBackIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Search Customers</Text>
        </View>
        <View style={styles.scrollContent}>
          <View style={styles.deniedCard}>
            <Text style={styles.deniedText}>Customer search is not available for your role.</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ─── Header (Orange Theme with Back Arrow) ─── */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <ArrowBackIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Search Customers</Text>
      </View>

      <CustomerListBody scope={scope} onPress={handleCustomerPress} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  flex: { flex: 1 },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.lg,
    paddingTop: Platform.OS === 'android' ? adminSpacing.md : adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    gap: adminSpacing.md,
  },
  backBtn: {
    padding: adminSpacing.xs,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  scroll: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  deniedCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.xl,
    alignItems: 'center',
  },
  deniedText: {
    ...adminType.body,
    color: adminColors.muted,
    textAlign: 'center',
  },
  searchBarContainer: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  searchInput: {
    ...adminType.body,
    flex: 1,
    color: adminColors.ink,
    paddingVertical: 0,
  },
  scopePill: {
    alignSelf: 'flex-start',
    marginTop: adminSpacing.sm,
    backgroundColor: adminColors.brandSoft.bg,
    borderWidth: 1,
    borderColor: adminColors.brandSoft.border,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
  },
  scopePillText: {
    ...adminType.caption,
    color: adminColors.brandSoft.text,
  },
  // Old notice (pale orange bg, orange-200 border, orange-700 text) -> brandTint bg + border, brandDeep text.
  noticeBanner: {
    backgroundColor: adminColors.brandTint,
    borderWidth: 1,
    borderColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginTop: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
  },
  noticeIconWrap: {
    marginTop: 1,
  },
  noticeBannerText: {
    ...adminType.rowMeta,
    flex: 1,
    color: adminColors.brandDeep,
  },
  sectionWrap: {
    marginTop: adminSpacing.lg,
  },
  resultsHeader: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },
  customerResultCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
  },
  custResultName: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  custResultSub: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 3,
  },
  custBalancePill: {
    backgroundColor: adminColors.success.bg,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.xs,
  },
  custBalanceText: {
    ...adminType.rowTitle,
    color: adminColors.success.text,
  },
  emptyText: {
    ...adminType.body,
    color: adminColors.muted,
  },
  loadMore: { alignItems: 'center', paddingVertical: adminSpacing.md },
  loadMoreText: { ...adminType.rowTitle, color: adminColors.brand },
});
