/**
 * Invoice List / History: one read-only list with two layouts, on
 * GET /invoices (plan phase 7).
 *
 *   - 'list' (M9-S02): cards with the invoice number, type, date and total;
 *     tapping a card expands its View / Preview actions.
 *   - 'history' (M9-S07): Retail / B2B chips and cards grouped by issue day.
 *     The chips are the server's `type` filter (SALE_RETAIL / SALE_B2B).
 *
 * The rows are the server's: newest first, paged with "Load more" and pull to
 * refresh. The search box narrows the rows already loaded by invoice number;
 * the API has no search. Scope is the server's too (BR-36): a Sub admin sees
 * the invoices of orders placed at its own warehouse, and nothing here filters
 * by warehouse. Gates: read-only; View / Preview need invoice.view_own.
 *
 * Every designed element is drawn. The customer name and order number come
 * from the row (BR-325: buyerName / orderNumber, the dash when null). One the
 * API cannot back renders the dash: the time of day (the issue date is a
 * calendar date). The filter
 * button opens the filters screen (status, customer, order, amount and sort
 * have no query parameter; the type filter is the chips). The Main
 * all-warehouses selector is drawn from GET /warehouses; the API cannot
 * filter by warehouse, so choosing one does not narrow the list. Search
 * matches the loaded invoice numbers only.
 */
// Design id: M9-S02
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { queryViewState } from '../shared/queryViewState';
import { useWarehouseOptions } from '../shared/useWarehouseOptions';
import {
  ActionError,
  BillingButton,
  BillingScreen,
  ChipGroup,
  FilterSlidersIcon,
  HeaderIconButton,
  LoadMoreButton,
  ScopeHeader,
  SearchBar,
  ToneBadge,
} from './BillingParts';
import { groupInvoicesByDay } from './mappers';
import type {
  BillingLiveStateProps,
  InvoiceHistoryChip,
  InvoiceListLayout,
  InvoiceRow,
  WarehouseScope,
  WarehouseScreenBaseProps,
} from './types';

export interface InvoiceListScreenProps extends WarehouseScreenBaseProps, BillingLiveStateProps {
  initialLayout?: InvoiceListLayout | undefined;
  /** Lets the host keep the chosen layout. */
  onLayoutChange?: ((layout: InvoiceListLayout) => void) | undefined;
  onNavigateToInvoiceDetail: (invoiceId: string) => void;
  /** Opens the filters screen (the header filter button). */
  onOpenFilters?: (() => void) | undefined;
  /** Warehouses for the Main selector; omitted = the live GET /warehouses list. */
  warehouseOptions?: readonly WarehouseScope[] | undefined;
  /** The loaded rows, page by page. */
  invoices?: readonly InvoiceRow[] | undefined;
  /** The history chip, owned by the host because it is the server's type filter. */
  historyChip?: InvoiceHistoryChip | undefined;
  onHistoryChipChange?: ((chip: InvoiceHistoryChip) => void) | undefined;
  /** Shows the invoice PDF in the in-app viewer (a fresh signed link per tap, ./useBillingData.ts useInvoicePreview). */
  onPreview?: ((invoiceId: string, invoiceNumber: string) => void) | undefined;
  /** The invoice whose link is being fetched, or null. */
  previewingId?: string | null | undefined;
  previewError?: unknown;
}

const HISTORY_CHIPS: readonly InvoiceHistoryChip[] = ['All', 'Retail', 'B2B'];

export function InvoiceListScreen({
  scope,
  can,
  onBack,
  initialLayout = 'list',
  onNavigateToInvoiceDetail,
  onOpenFilters,
  warehouseOptions: warehouseOptionsProp,
  invoices = [],
  historyChip = 'All',
  onHistoryChipChange,
  onPreview,
  previewingId = null,
  previewError,
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onLoadMore,
  hasMore = false,
}: InvoiceListScreenProps) {
  const [layout, setLayout] = useState<InvoiceListLayout>(initialLayout);
  useEffect(() => {
    setLayout(initialLayout);
  }, [initialLayout]);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | undefined>(undefined);
  const canView = can('invoice.view_own');
  const dash = t('billing.noValue');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | undefined>(undefined);
  const live = useWarehouseOptions({
    enabled: scope.warehouseId === undefined && can('warehouse.all.view') && warehouseOptionsProp === undefined,
  });
  const warehouseOptions: readonly WarehouseScope[] =
    warehouseOptionsProp ??
    live.options.map((o) => ({ warehouseId: o.warehouseId, warehouseName: o.warehouseName, warehouseCode: o.warehouseCode }));
  const view = queryViewState({ isLoading, error, itemCount: invoices.length });

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((item) => item.invoiceNumber.toLowerCase().includes(q));
  }, [invoices, searchQuery]);
  const groups = useMemo(() => groupInvoicesByDay(rows), [rows]);

  const renderListCard = (inv: InvoiceRow) => {
    const expanded = expandedId === inv.id;
    return (
      <TouchableOpacity
        key={inv.id}
        style={styles.card}
        onPress={() => setExpandedId(expanded ? undefined : inv.id)}
        activeOpacity={0.88}
      >
        <View style={styles.rowBetween}>
          <Text style={styles.invoiceId}>{inv.invoiceNumber}</Text>
          <ToneBadge label={inv.statusLabel} tone={inv.tone} />
        </View>
        <Text style={styles.metaText}>{t('billing.list.customerOrder', { customer: inv.buyerName ?? dash, order: inv.orderNumber ?? dash })}</Text>
        <View style={[styles.rowBetween, styles.cardMidRow]}>
          <Text style={styles.metaText}>{inv.typeLabel}</Text>
          <Text style={styles.amountText}>{inv.amountLabel}</Text>
        </View>
        <Text style={styles.metaText}>{t('billing.list.dateTime', { date: inv.issueDateLabel, time: dash })}</Text>
        {expanded && canView ? (
          <View style={styles.actionRow}>
            <BillingButton
              label={t('billing.action.view')}
              variant="tint"
              compact
              flex
              onPress={() => onNavigateToInvoiceDetail(inv.id)}
            />
            {onPreview ? (
              <BillingButton
                label={t(previewingId === inv.id ? 'billing.action.downloading' : 'billing.action.download')}
                variant="tint"
                compact
                flex
                disabled={previewingId !== null}
                onPress={() => onPreview(inv.id, inv.invoiceNumber)}
              />
            ) : null}
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  const renderHistoryCard = (inv: InvoiceRow) => (
    <TouchableOpacity
      key={inv.id}
      style={styles.card}
      onPress={() => (canView ? onNavigateToInvoiceDetail(inv.id) : undefined)}
      disabled={!canView}
      activeOpacity={0.75}
    >
      <View style={styles.rowBetween}>
        <Text style={styles.invoiceId}>{inv.invoiceNumber}</Text>
        <ToneBadge label={inv.statusLabel} tone={inv.tone} />
      </View>
      <Text style={styles.metaText}>{inv.buyerName ?? dash}</Text>
      <View style={[styles.rowBetween, styles.cardMidRow]}>
        <Text style={styles.metaText}>{t('billing.list.typeTime', { type: inv.typeLabel, time: dash })}</Text>
        <Text style={styles.amountText}>{inv.amountLabel}</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <BillingScreen
      title={layout === 'history' ? 'Invoice History' : 'Invoice List'}
      onBack={onBack}
      headerRight={
        <HeaderIconButton onPress={() => onOpenFilters?.()} accessibilityLabel={t('billing.list.filter')}>
          <FilterSlidersIcon />
        </HeaderIconButton>
      }
      headerExtra={
        <ScopeHeader
          scope={scope}
          warehouseOptions={warehouseOptions}
          selectedWarehouseId={selectedWarehouseId}
          onSelectWarehouse={setSelectedWarehouseId}
        />
      }
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={adminColors.brand} colors={[adminColors.brand]} />
          ) : undefined
        }
      >
        <SearchBar value={searchQuery} onChangeText={setSearchQuery} placeholder={t(layout === 'history' ? 'billing.list.searchHistoryPlaceholder' : 'billing.list.searchPlaceholder')} />

        {layout === 'history' ? (
          <View style={styles.chipsWrap}>
            <ChipGroup options={HISTORY_CHIPS} value={historyChip} onChange={(chip) => onHistoryChipChange?.(chip)} />
          </View>
        ) : null}

        {previewError !== undefined && previewError !== null ? (
          <View style={styles.errorWrap}>
            <ActionError error={previewError} />
          </View>
        ) : null}

        {view === 'loading' ? (
          <AdminLoadingState />
        ) : view === 'error' ? (
          <AdminErrorState error={error} onRetry={onRetry} />
        ) : rows.length === 0 ? (
          <AdminEmptyState title={t(invoices.length === 0 ? 'billing.empty.invoices' : 'billing.empty.filtered')} />
        ) : layout === 'history' ? (
          groups.map((group) => (
            <View key={group.day}>
              <Text style={styles.dateHeading}>{group.label}</Text>
              {group.rows.map(renderHistoryCard)}
            </View>
          ))
        ) : (
          rows.map(renderListCard)
        )}

        {view === 'ready' && hasMore && onLoadMore ? <LoadMoreButton onPress={onLoadMore} /> : null}
      </ScrollView>
    </BillingScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: { paddingHorizontal: adminSpacing.lg, paddingTop: adminSpacing.md, paddingBottom: adminSpacing.xl },
  chipsWrap: { marginBottom: adminSpacing.sm },
  errorWrap: { marginBottom: adminSpacing.md },
  dateHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginTop: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardMidRow: { marginTop: adminSpacing.sm, marginBottom: adminSpacing.xs },
  invoiceId: { ...adminType.rowTitle, color: adminColors.ink },
  metaText: { ...adminType.rowMeta, color: adminColors.muted, marginTop: 2 },
  amountText: { ...adminType.sectionHead, color: adminColors.ink },
  actionRow: { flexDirection: 'row', gap: adminSpacing.sm, marginTop: adminSpacing.md },
});
