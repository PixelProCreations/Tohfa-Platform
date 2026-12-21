/**
 * Customers list: the entry of the customer area (GET /admin/customers).
 *
 * Scope is the server's (BR-91): customer.list.view is `own` for both
 * warehouse roles, and an `own` actor sees only the customers with an order
 * or a top-up at its warehouse, or who prefer it. The rows come already
 * scoped; nothing is filtered here. No Add Customer button:
 * customer.record.create is SA/TA only.
 *
 * Live (plan phase 6): the KPI tiles are the server's `summary` over the whole
 * visible set (total, active, new; BR-91e), shown as no value until it loads.
 * The search box is the server's `q` (name or customer code; the mobile only
 * for an unmasked actor, BR-92h). Each row shows the masked mobile exactly as
 * sent (BR-92). Pull to refresh; "Load more" pages on.
 *
 * Hidden, because the API cannot do them: the Main all-warehouses selector and
 * the per-row warehouse label (the list takes no warehouseId and carries only
 * a preferred warehouse id), the Main "With Orders" / "With Issues" tiles and
 * the per-row purchases total (no such figures). The design's filter icon
 * (inside the search box) is shown disabled: the list takes no status filter.
 *
 * BR-328: a "Support Tickets" link opens the central customer support inbox.
 * Drawn only when the flow passes `onOpenSupportInbox`, which it does only for
 * a caller holding customer.support_history.view.
 */
// Design id: M7-S01
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../../i18n';
import { OverviewDashboardCard } from '../../../components';
import { adminColors, adminSpacing } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { queryViewState } from '../shared/queryViewState';
import {
  BellIcon,
  cardStyles,
  CustomersScreen,
  EmptyState,
  FilterIcon,
  HeaderIconButton,
  isAllWarehouses,
  LinkButton,
  SearchField,
  SearchIcon,
  StatusBadge,
} from './CustomersParts';
import type { CustomerRow, CustomersLiveStateProps, CustomerSummary, WarehouseScreenBaseProps } from './types';

export interface CustomersListScreenProps extends WarehouseScreenBaseProps, CustomersLiveStateProps {
  onSelectCustomer?: ((customer: CustomerRow) => void) | undefined;
  onNavigateToSearch?: (() => void) | undefined;
  onNavigateToNotifications?: (() => void) | undefined;
  /** The loaded rows, page by page (already scoped by the server). */
  customers?: readonly CustomerRow[] | undefined;
  /** The server's counts over the whole visible set; null until it loads. */
  summary?: CustomerSummary | null | undefined;
  /** The search box text; the flow sends it as `q`. */
  searchText?: string | undefined;
  onSearchTextChange?: ((text: string) => void) | undefined;
  /** BR-328: open the central support inbox. Undefined: no entry is drawn. */
  onOpenSupportInbox?: (() => void) | undefined;
}


function countLabel(value: number | undefined): string | number {
  return value === undefined ? t('customers.noValue') : value;
}

export function CustomersListScreen({
  scope,
  can,
  onBack,
  onSelectCustomer,
  onNavigateToSearch,
  onNavigateToNotifications,
  customers = [],
  summary = null,
  searchText = '',
  onSearchTextChange,
  onOpenSupportInbox,
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onLoadMore,
  hasMore = false,
}: CustomersListScreenProps) {
  const allWarehouses = isAllWarehouses(scope);

  if (!can('customer.list.view')) {
    return (
      <CustomersScreen title="Customers" onBack={onBack}>
        <EmptyState iconName="lock" title={t('customers.list.notAvailable.title')} subtitle={t('customers.list.notAvailable.subtitle')} />
      </CustomersScreen>
    );
  }

  const view = queryViewState({ isLoading, error, itemCount: customers.length });
  const searching = searchText.trim() !== '';

  const headerRight =
    allWarehouses && onNavigateToSearch ? (
      <HeaderIconButton label="Search customers" onPress={onNavigateToSearch}>
        <SearchIcon color={adminColors.onBrand} />
      </HeaderIconButton>
    ) : (
      <HeaderIconButton label="Notifications" onPress={onNavigateToNotifications}>
        <BellIcon />
      </HeaderIconButton>
    );

  return (
    <CustomersScreen
      title="Customers"
      subtitle={allWarehouses ? undefined : scope.warehouseName}
      onBack={onBack}
      headerRight={headerRight}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    >
      {/* Design (mod1213farmadmin M7-S01): the shared card in a 2-column grid. The
          design's Total / Active icons are swapped between Main and Sub, so they
          follow the scope. "New" has a design card on Sub only; Main shows it too
          because the server sends it for both. */}
      <View style={styles.kpiGrid}>
        <OverviewDashboardCard
          value={countLabel(summary?.total)}
          title={t('customers.kpi.total')}
          icon={allWarehouses ? 'pickup' : 'orders'}
        />
        <OverviewDashboardCard
          value={countLabel(summary?.active)}
          title={t('customers.kpi.active')}
          icon={allWarehouses ? 'orders' : 'pickup'}
        />
        <OverviewDashboardCard value={countLabel(summary?.new)} title={t('customers.kpi.new')} icon="orders" />
      </View>

      {onOpenSupportInbox ? (
        <TouchableOpacity
          style={[cardStyles.card, styles.inboxEntry]}
          onPress={onOpenSupportInbox}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('customers.supportInbox.entryA11y')}
          testID="customers.supportInbox.entry"
        >
          <Text style={cardStyles.title}>{t('customers.supportInbox.entry')}</Text>
          <Text style={cardStyles.meta}>{t('customers.supportInbox.subtitle')}</Text>
        </TouchableOpacity>
      ) : null}

      <SearchField
        value={searchText}
        onChangeText={(text) => onSearchTextChange?.(text)}
        placeholder={t('customers.list.searchPlaceholder')}
        // Design: the filter icon sits inside the search box. No filter screen exists yet: shown, inert.
        right={
          <TouchableOpacity
            style={styles.filterDisabled}
            disabled
            accessibilityRole="button"
            accessibilityLabel="Open Filters"
            accessibilityState={{ disabled: true }}
          >
            <FilterIcon color={adminColors.muted} />
          </TouchableOpacity>
        }
      />
      {view === 'loading' ? (
        <AdminLoadingState />
      ) : view === 'error' ? (
        <AdminErrorState error={error} onRetry={onRetry} />
      ) : view === 'empty' ? (
        <AdminEmptyState title={t(searching ? 'customers.empty.search' : 'customers.empty.list')} />
      ) : (
        <>
          {customers.map((customer) => (
            <TouchableOpacity
              key={customer.id}
              style={cardStyles.card}
              activeOpacity={0.8}
              onPress={() => onSelectCustomer?.(customer)}
              accessibilityRole="button"
            >
              <View style={cardStyles.rowBetween}>
                <Text style={cardStyles.title}>{customer.name}</Text>
                <StatusBadge label={customer.statusLabel} tone={customer.tone} />
              </View>
              <Text style={cardStyles.meta}>
                {customer.code} · {customer.mobileMasked}
              </Text>
              <View style={cardStyles.divider} />
              <View style={cardStyles.rowBetween}>
                <View>
                  <Text style={cardStyles.meta}>Orders</Text>
                  <Text style={cardStyles.body}>{customer.totalOrders ?? t('customers.noValue')}</Text>
                </View>
                <View>
                  <Text style={cardStyles.meta}>{t('customers.list.lastActivity')}</Text>
                  <Text style={cardStyles.body}>{customer.lastActivityLabel}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
          {hasMore && onLoadMore ? <LinkButton label={t('customers.loadMore')} onPress={onLoadMore} /> : null}
        </>
      )}
    </CustomersScreen>
  );
}

const styles = StyleSheet.create({
  filterDisabled: { opacity: 0.5 },
  inboxEntry: { borderColor: adminColors.brand },
  // Design grid (mod1213farmadmin `mainKpiGrid`): the card sets its own 48.5% width.
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: adminSpacing.lg,
  },
});
