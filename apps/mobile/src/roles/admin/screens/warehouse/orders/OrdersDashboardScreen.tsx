// Design id: M5S01 (M5S01_OrdersDashboard); Main-only parts ported from MainWarehouseCustomerOrdersScreen and OrderFulfilmentOperationsScreen.
/**
 * Orders dashboard — the entry screen of the warehouse customer-order module.
 *
 * One screen for both warehouse roles. `scope.warehouseId` decides the shape:
 *   - set (Sub Warehouse): the header shows the assigned warehouse, locked.
 *   - undefined (Main Warehouse, all warehouses): the header shows a warehouse
 *     selector, and two all-warehouse cards appear (per-warehouse order
 *     breakdown and the fulfilment summary). Scoping here is presentation
 *     only; the server scopes every order read again (CLAUDE.md 2.1).
 *
 * Gates: none of the tiles on this screen assigns an order to a warehouse, so
 * `order.warehouse.assign` currently has nothing to hide. Every other tile is
 * navigation and stays ungated, as it was in the design.
 *
 * Live data (API integration plan, phase 5): the counts are the open order
 * tasks from GET /admin/tasks/summary (ORDER_PACK = orders confirmed and not
 * packed, ORDER_DISPATCH = packed and not yet ready, ORDER_PICKUP_OTP = ready
 * and waiting for the customer); a count that has not loaded shows as no
 * value, never 0. Every designed figure renders; one the API has no source
 * for shows ADMIN_NO_VALUE. "Pending" is CONFIRMED + PACKED + READY_FOR_PICKUP
 * (owner definition), the sum of the three task counts. Main's recent orders
 * are the newest rows of GET /admin/orders. Main's "Stock Shortage" card is
 * the summary's `stockShortageOrders` (BR-320: CONFIRMED orders with a line the
 * warehouse cannot fill); no value only while it loads, and 0 reads as "no
 * stock shortages".
 */
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Modal, RefreshControl } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import Svg, { Path, Circle, Rect } from 'react-native-svg';

import { adminColors, adminType, adminRadius, adminSpacing, adminShadow } from '../../../theme';
import { OverviewDashboardCard } from '../../../components';
import { t, type TranslationKey } from '../../../i18n';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { orderToneColors } from './statusTone';
import { stockShortageHint, stockShortageTitle } from './stockCheckMappers';
import type {
  OrderListRow,
  OrderScreenBaseProps,
  OrdersLiveStateProps,
  OrdersWarehouseSelector,
  OrderTaskCounts,
} from './types';

export interface OrdersDashboardScreenProps extends OrderScreenBaseProps, OrdersLiveStateProps, OrdersWarehouseSelector {
  /** The open order task counts; null until they load. */
  counts?: OrderTaskCounts | null | undefined;
  /** Main only: every order in scope, from GET /admin/orders/summary; undefined until it loads. */
  totalOrders?: number | undefined;
  /** Main only: orders per warehouse uuid; a warehouse missing from it (or before it loads) shows no value. */
  warehouseOrderCounts?: Readonly<Record<string, number>> | undefined;
  /** Main only: open + in-progress order issues; undefined until loaded. */
  openIssues?: number | undefined;
  /** Main only: CONFIRMED orders with a stock shortage (BR-320); undefined until loaded, 0 is real. */
  stockShortageOrders?: number | undefined;
  /** Main only: the newest orders of the selected warehouse(s). */
  recentOrders?: readonly OrderListRow[] | undefined;
}

/** How many recent orders the Main dashboard shows (a layout choice, not a business rule). */
const RECENT_ORDER_ROWS = 3;

/** A count, or the no-value mark while it has not loaded. */
function countText(value: number | undefined): string {
  return value === undefined ? t('orders.noValue') : String(value);
}

/** Pending orders (CONFIRMED + PACKED + READY_FOR_PICKUP), or undefined until the counts load. */
function pendingCount(counts: OrderTaskCounts | null): number | undefined {
  return counts === null ? undefined : counts.toPack + counts.toMarkReady + counts.awaitingPickup;
}

const FILTER_PILLS = [
  { key: 'All', label: 'ordersLive.dashboard.pill.all' },
  { key: 'New', label: 'ordersLive.dashboard.pill.new' },
  { key: 'Confirmed', label: 'ordersLive.dashboard.pill.confirmed' },
  { key: 'Packing', label: 'ordersLive.dashboard.pill.packing' },
  { key: 'Ready', label: 'ordersLive.dashboard.pill.ready' },
  { key: 'Completed', label: 'ordersLive.dashboard.pill.completed' },
  { key: 'Issues', label: 'ordersLive.dashboard.pill.issues' },
] as const satisfies readonly { key: string; label: TranslationKey }[];

// Fixed component size (no size token exists for it).
const BELL_BADGE = 16;

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };

// ─── Icons ──────────────────────────────────────────────────────────────────

function BackArrowIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path d="M19 12H5M12 19l-7-7 7-7" stroke={adminColors.onBrand} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function GridMenuIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="7.5" height="7.5" rx="1.5" stroke={adminColors.onBrand} strokeWidth="2" />
      <Rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" stroke={adminColors.onBrand} strokeWidth="2" />
      <Rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" stroke={adminColors.onBrand} strokeWidth="2" />
      <Rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" stroke={adminColors.onBrand} strokeWidth="2" />
    </Svg>
  );
}

function ChevronDownSmallIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={adminColors.onBrand} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CheckSmallIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path d="M20 6L9 17l-5-5" stroke={adminColors.brand} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ShelfPickupIcon() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="2" stroke={adminColors.brand} strokeWidth="1.8" />
      <Path d="M4 12h16" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M10 8h4M10 16h4" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function ReceiptHeaderIcon() {
  const c = adminColors.onBrand;
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 6.5l1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2v10H5V6.5z"
        stroke={c}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect x="7.5" y="8" width="9" height="4.5" rx="0.5" stroke={c} strokeWidth="1.2" />
      <Path d="M12 8v4.5" stroke={c} strokeWidth="1.2" />
      <Path d="M7.5 14.5h9" stroke={c} strokeWidth="1.3" strokeLinecap="round" />
      <Path
        d="M18.5 16.5H5c-1.6 0-2.6 1-2.6 2.2 0 1.3 1 2.3 2.6 2.3h13.2c1 0 1.8-.7 1.8-1.7 0-1.2-.9-2.1-1.8-2.1"
        stroke={c}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M4.8 16.6c-.8.4-1.3 1-1.3 1.8 0 .8.5 1.5 1.3 1.8" stroke={c} strokeWidth="1.2" strokeLinecap="round" />
    </Svg>
  );
}

function BellIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"
        stroke={adminColors.onBrand}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LockSmallIcon() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" stroke={adminColors.onBrand} strokeWidth="2" />
      <Path d="M7 11V7a5 5 0 0 1 10 0v4" stroke={adminColors.onBrand} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function BuildingWarehouseIcon({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 21h18M3 10h18M5 10v11M9 10v11M15 10v11M19 10v11M12 3l9 7H3l9-7z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function WarningTriangleIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"
        stroke={adminColors.warning.text}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M12 9v4M12 17h.01" stroke={adminColors.warning.text} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function AttentionChecklistIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="18" height="18" rx="3.5" stroke={adminColors.brand} strokeWidth="1.8" />
      <Path d="M7 8.5h2M7 12.5h2M7 16.5h2M12 8.5h5M12 12.5h5M12 16.5h5" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function AttentionPersonIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="9" cy="7" r="3" stroke={adminColors.brand} strokeWidth="1.8" />
      <Path d="M3 19v-1.5a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4V19" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M15 11.5l2 2 4-4" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ErrorExclamationIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9.5" stroke={adminColors.danger.text} strokeWidth="1.8" />
      <Path d="M12 7v5.5M12 15.5h.01" stroke={adminColors.danger.text} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function WarningTriangleAccentIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"
        stroke={adminColors.brand}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M12 9v4M12 17h.01" stroke={adminColors.brand} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function ViewOrdersReceiptIcon() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2l-3 2-3-2-3 2-3-2-3 2-3-2z" stroke={adminColors.brand} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8 8h8M8 12h8M8 16h5" stroke={adminColors.brand} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}



// ─── Screen ─────────────────────────────────────────────────────────────────

export function OrdersDashboardScreen({
  scope,
  onBack,
  onNavigate,
  warehouseOptions = [],
  selectedWarehouseId,
  onSelectWarehouse,
  counts = null,
  totalOrders,
  openIssues,
  stockShortageOrders,
  warehouseOrderCounts,
  recentOrders = [],
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
}: OrdersDashboardScreenProps) {
  const [activeFilterPill, setActiveFilterPill] = useState('All');
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const setSelectedWarehouseId = (id: string | undefined) => onSelectWarehouse?.(id);
  const warehouses = warehouseOptions.flatMap((w) =>
    w.warehouseId === undefined ? [] : [{ id: w.warehouseId, name: w.warehouseName ?? w.warehouseCode ?? w.warehouseId }],
  );

  const isAllWarehouses = scope.warehouseId === undefined;
  const warehouseNameOf = (id: string | null): string => warehouses.find((w) => w.id === id)?.name ?? ADMIN_NO_VALUE;
  // The design's per-warehouse rows: the selected warehouse, or every warehouse offered. Order counts per warehouse come from the orders summary's byWarehouse.
  const summaryWarehouses = selectedWarehouseId !== undefined ? warehouses.filter((w) => w.id === selectedWarehouseId) : warehouses;
  const summaryRows = summaryWarehouses.length > 0 ? summaryWarehouses : [{ id: '', name: ADMIN_NO_VALUE }];
  const pending = pendingCount(counts);

  // The flow holds the Main warehouse selection, so the list it opens is already narrowed.
  const listParams = (extra?: Record<string, unknown>): Record<string, unknown> => ({ ...extra });

  const refreshControl = onRefresh ? (
    <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
  ) : undefined;
  // The counts are the only data here; with none and a failure, the attention area says so.
  const countsState = counts !== null ? 'ready' : isLoading ? 'loading' : error !== null && error !== undefined ? 'error' : 'ready';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.container}>
        {isAllWarehouses ? (
          // Main Warehouse Header (Matches M5-01 Customer Orders design)
          <View style={styles.header}>
            <View style={styles.headerTopRow}>
              <View style={styles.titleWrap}>
                {onBack ? (
                  <TouchableOpacity style={styles.backButton} activeOpacity={0.7} onPress={onBack} hitSlop={HIT_SLOP}>
                    <BackArrowIcon />
                  </TouchableOpacity>
                ) : null}
                <GridMenuIcon />
                <Text style={styles.headerTitle}>{t('ordersLive.dashboard.titleMain')}</Text>
              </View>
              <TouchableOpacity style={styles.bellBtn} activeOpacity={0.75}>
                <BellIcon />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.dropdownBtn}
              activeOpacity={0.8}
              onPress={() => setShowWarehouseModal(true)}
            >
              <BuildingWarehouseIcon color={adminColors.onBrand} />
              <Text style={styles.dropdownBtnText}>
                {selectedWarehouseId
                  ? (warehouses.find((w) => w.id === selectedWarehouseId)?.name ?? selectedWarehouseId)
                  : t('ordersLive.dashboard.allWarehouses')}
              </Text>
              <ChevronDownSmallIcon />
            </TouchableOpacity>

            <Modal
              visible={showWarehouseModal}
              transparent
              animationType="fade"
              onRequestClose={() => setShowWarehouseModal(false)}
            >
              <TouchableOpacity
                style={styles.modalOverlay}
                activeOpacity={1}
                onPress={() => setShowWarehouseModal(false)}
              >
                <View style={styles.dropdownModalMenu}>
                  <Text style={styles.dropdownModalTitle}>{t('ordersLive.dashboard.selectWarehouse')}</Text>
                  <TouchableOpacity
                    style={[styles.dropdownModalItem, selectedWarehouseId === undefined && styles.dropdownModalItemActive]}
                    onPress={() => {
                      setSelectedWarehouseId(undefined);
                      setShowWarehouseModal(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.dropdownModalItemText,
                        selectedWarehouseId === undefined && styles.dropdownModalItemTextActive,
                      ]}
                    >
                      {t('ordersLive.dashboard.allWarehouses')}
                    </Text>
                    {selectedWarehouseId === undefined ? <CheckSmallIcon /> : null}
                  </TouchableOpacity>
                  {warehouses.map((w) => {
                    const isSelected = selectedWarehouseId === w.id;
                    return (
                      <TouchableOpacity
                        key={w.id}
                        style={[styles.dropdownModalItem, isSelected && styles.dropdownModalItemActive]}
                        onPress={() => {
                          setSelectedWarehouseId(w.id);
                          setShowWarehouseModal(false);
                        }}
                      >
                        <Text
                          style={[
                            styles.dropdownModalItemText,
                            isSelected && styles.dropdownModalItemTextActive,
                          ]}
                        >
                          {w.name}
                        </Text>
                        {isSelected ? <CheckSmallIcon /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </TouchableOpacity>
            </Modal>
          </View>
        ) : (
          // Sub Warehouse Header (unchanged)
          <View style={styles.header}>
            <View style={styles.headerTopRow}>
              <View style={styles.titleWrap}>
                <TouchableOpacity style={styles.backButton} activeOpacity={0.7} onPress={onBack} hitSlop={HIT_SLOP}>
                  <BackArrowIcon />
                </TouchableOpacity>
                <ReceiptHeaderIcon />
                <Text style={styles.headerTitle}>{t('ordersLive.dashboard.titleSub')}</Text>
              </View>
              <TouchableOpacity style={styles.bellBtn} activeOpacity={0.75}>
                <BellIcon />
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>{ADMIN_NO_VALUE}</Text>
                </View>
              </TouchableOpacity>
            </View>

            <View style={styles.warehousePill}>
              <LockSmallIcon />
              <Text style={styles.warehousePillText}>
                {t('ordersLive.dashboard.assignedWarehouse', { name: scope.warehouseName ?? ADMIN_NO_VALUE })}
              </Text>
            </View>
          </View>
        )}

        {isAllWarehouses ? (
          // Main Warehouse Content (Matches M5-01 Customer Orders design)
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false} refreshControl={refreshControl}>
            {/* Design (mod1213farmadmin M5-01): the shared card, design icons. */}
            <View style={styles.mainKpiGrid}>
              <OverviewDashboardCard
                value={countText(totalOrders)}
                title={t('ordersLive.dashboard.kpi.totalOrders')}
                subtitle={t('ordersLive.dashboard.kpi.totalOrdersHint')}
                icon="orders"
              />
              <OverviewDashboardCard
                value={countText(counts?.toPack)}
                title={t('ordersLive.dashboard.kpi.newOrders')}
                subtitle={t('ordersLive.dashboard.kpi.newOrdersHint')}
                icon="receiving"
              />
              <OverviewDashboardCard
                value={countText(counts?.awaitingPickup)}
                title={t('ordersLive.dashboard.kpi.readyPickup')}
                subtitle={t('ordersLive.dashboard.kpi.readyPickupHint')}
                icon="pickup"
              />
              <OverviewDashboardCard
                value={countText(openIssues)}
                title={t('ordersLive.dashboard.kpi.issues')}
                subtitle={t('ordersLive.dashboard.kpi.issuesHint')}
                icon="alert"
                tone="danger"
              />
            </View>
            {countsState === 'error' ? <AdminErrorState error={error} onRetry={onRetry} /> : null}

            {/* Warehouse Order Summary */}
            <View style={styles.mainSectionHeaderRow}>
              <Text style={styles.mainSectionTitle}>{t('ordersLive.dashboard.warehouseSummary')}</Text>
              <TouchableOpacity activeOpacity={0.7} onPress={() => onNavigate?.('M5S02', listParams())}>
                <Text style={styles.mainViewLinkText}>{t('ordersLive.dashboard.viewLink')}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.whSummaryList}>
              {summaryRows.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.whSummaryCard}
                  activeOpacity={0.75}
                  onPress={() => onNavigate?.('M5S02', item.id === '' ? listParams() : { warehouseId: item.id })}
                >
                  <Text style={styles.whSummaryName}>{item.name}</Text>
                  <View style={styles.orderCountBadge}>
                    <Text style={styles.orderCountBadgeText}>{t('ordersLive.dashboard.warehouseOrders', { count: countText(warehouseOrderCounts?.[item.id]) })}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>

            {/* Needs Attention */}
            <View style={styles.mainSectionHeaderRow}>
              <Text style={styles.mainSectionTitle}>{t('ordersLive.dashboard.needsAttention')}</Text>
              <TouchableOpacity activeOpacity={0.7} onPress={() => onNavigate?.('M5S05', { step: 'shortage' })}>
                <Text style={styles.mainViewLinkText}>{t('ordersLive.dashboard.viewLink')}</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.needsAttentionCard}
              activeOpacity={0.75}
              onPress={() => onNavigate?.('M5S05', { step: 'shortage' })}
            >
              <View style={styles.needsAttentionAccent} />
              <View style={styles.needsAttentionInner}>
                <WarningTriangleAccentIcon />
                <View style={styles.needsAttentionTextWrap}>
                  <Text style={styles.needsAttentionTitle}>{stockShortageTitle(stockShortageOrders)}</Text>
                  <Text style={styles.needsAttentionSubtitle}>{stockShortageHint(stockShortageOrders)}</Text>
                </View>
              </View>
            </TouchableOpacity>

            {/* Quick Actions */}
            <Text style={styles.mainSectionTitleStandalone}>{t('ordersLive.dashboard.quickActions')}</Text>
            <View style={styles.mainQuickActionsRow}>
              <TouchableOpacity
                style={styles.mainQuickActionCard}
                activeOpacity={0.75}
                onPress={() => onNavigate?.('M5S02', listParams())}
              >
                <View style={styles.mainQuickActionIconWrap}>
                  <ViewOrdersReceiptIcon />
                </View>
                <Text style={styles.mainQuickActionLabel}>{t('ordersLive.dashboard.viewOrders')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.mainQuickActionCard}
                activeOpacity={0.75}
                onPress={() => onNavigate?.('M5S09')}
              >
                <View style={styles.mainQuickActionIconWrap}>
                  <ShelfPickupIcon />
                </View>
                <Text style={styles.mainQuickActionLabel}>{t('ordersLive.dashboard.readyForPickup')}</Text>
              </TouchableOpacity>
            </View>

            {/* Recent Orders */}
            <Text style={styles.mainSectionTitleStandalone}>{t('ordersLive.dashboard.recentOrders')}</Text>
            {recentOrders.slice(0, RECENT_ORDER_ROWS).map((order) => {
              const tone = orderToneColors(order.tone);
              return (
                <TouchableOpacity
                  key={order.id}
                  style={styles.recentOrderCard}
                  activeOpacity={0.75}
                  onPress={() => onNavigate?.('M5S04', { orderId: order.id })}
                >
                  <View style={styles.recentOrderTopRow}>
                    <Text style={styles.recentOrderId}>{order.orderNumber}</Text>
                    <View style={[styles.confirmedBadge, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.confirmedBadgeText, { color: tone.text }]}>{order.statusLabel}</Text>
                    </View>
                  </View>
                  {/* The buyer's name from GET /admin/orders (the mobile is masked server-side, BR-92). */}
                  <Text style={styles.recentOrderCustomer}>{order.buyerName ?? ADMIN_NO_VALUE}</Text>
                  <View style={styles.recentOrderDivider} />
                  <View style={styles.recentOrderBottomRow}>
                    <Text style={styles.recentOrderMeta}>
                      {t('ordersLive.dashboard.recentMeta', { warehouse: warehouseNameOf(order.warehouseId), items: order.itemsLabel })}
                    </Text>
                    <Text style={styles.recentOrderAmount}>{order.amountLabel}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            <View style={styles.bottomSpacer} />
          </ScrollView>
        ) : (
          // Sub Warehouse Content (existing, untouched)
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false} refreshControl={refreshControl}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeaderInline}>{t('ordersLive.dashboard.orderStatus')}</Text>
              <TouchableOpacity activeOpacity={0.7} onPress={() => onNavigate?.('M5S02', listParams())}>
                <Text style={styles.viewAllText}>{t('ordersLive.dashboard.viewAll')}</Text>
              </TouchableOpacity>
            </View>

            {/* Design (mod1213farmadmin M5S01 Sub): the shared card in the design grid.
                "Packed" has no design card; it uses the same shared card (owner, 2026-11-03). */}
            <View style={styles.mainKpiGrid}>
              <OverviewDashboardCard
                value={ADMIN_NO_VALUE}
                title={t('ordersLive.dashboard.tile.newOrders')}
                icon="orders"
                onPress={() => onNavigate?.('M5S02', listParams())}
              />

              <OverviewDashboardCard
                value={countText(counts?.toPack)}
                title={t('ordersLive.dashboard.tile.confirmed')}
                icon="receiving"
                onPress={() => onNavigate?.('M5S02', listParams({ status: 'CONFIRMED' }))}
              />

              <OverviewDashboardCard
                value={countText(counts?.toMarkReady)}
                title={t('orders.status.packed')}
                icon="box"
                onPress={() => onNavigate?.('M5S02', listParams({ status: 'PACKED' }))}
              />

              <OverviewDashboardCard
                value={countText(counts?.awaitingPickup)}
                title={t('ordersLive.dashboard.tile.readyForPickup')}
                icon="pickup"
                onPress={() => onNavigate?.('M5S09')}
              />

              <OverviewDashboardCard
                value={ADMIN_NO_VALUE}
                title={t('ordersLive.dashboard.tile.delivery')}
                icon="truck"
                onPress={() => onNavigate?.('M5S02', listParams())}
              />

              <OverviewDashboardCard
                value={ADMIN_NO_VALUE}
                title={t('ordersLive.dashboard.tile.orderIssues')}
                icon="alert"
                tone="danger"
                onPress={() => onNavigate?.('M5S16')}
              />
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillsScrollContent}
              style={styles.pillsScrollView}
            >
              {FILTER_PILLS.map((pill) => {
                const isActive = activeFilterPill === pill.key;
                return (
                  <TouchableOpacity
                    key={pill.key}
                    style={[styles.pillBtn, isActive && styles.pillBtnActive]}
                    activeOpacity={0.75}
                    onPress={() => setActiveFilterPill(pill.key)}
                  >
                    <Text style={[styles.pillText, isActive && styles.pillTextActive]}>{t(pill.label)}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.attentionHeaderRow}>
              <WarningTriangleIcon />
              <Text style={styles.attentionSectionTitle}>{t('ordersLive.dashboard.needsAttention')}</Text>
            </View>

            {countsState === 'loading' ? (
              <AdminLoadingState />
            ) : countsState === 'error' ? (
              <AdminErrorState error={error} onRetry={onRetry} />
            ) : counts !== null && counts.toPack + counts.toMarkReady + counts.awaitingPickup === 0 ? (
              <AdminEmptyState
                variant="compact"
                iconName="check_circle"
                title={t('orders.attention.noneTitle')}
                subtitle={t('orders.attention.noneHint')}
                testID="orders-attention-empty"
              />
            ) : (
              <>
                {counts !== null && counts.toPack > 0 ? (
                  <TouchableOpacity
                    style={[styles.attentionCard, styles.brandLeftBorder]}
                    activeOpacity={0.75}
                    onPress={() => onNavigate?.('M5S02', listParams({ status: 'CONFIRMED' }))}
                  >
                    <AttentionChecklistIcon />
                    <View style={styles.attentionContent}>
                      <Text style={styles.attentionTitle}>{t('orders.attention.toPack', { count: counts.toPack })}</Text>
                      <Text style={styles.attentionDesc}>{t('orders.attention.toPackHint')}</Text>
                    </View>
                    <ChevronRightIcon />
                  </TouchableOpacity>
                ) : null}

                {counts !== null && counts.toMarkReady > 0 ? (
                  <TouchableOpacity
                    style={[styles.attentionCard, styles.brandLeftBorder]}
                    activeOpacity={0.75}
                    onPress={() => onNavigate?.('M5S02', listParams({ status: 'PACKED' }))}
                  >
                    <AttentionChecklistIcon />
                    <View style={styles.attentionContent}>
                      <Text style={styles.attentionTitle}>{t('orders.attention.toMarkReady', { count: counts.toMarkReady })}</Text>
                      <Text style={styles.attentionDesc}>{t('orders.attention.toMarkReadyHint')}</Text>
                    </View>
                    <ChevronRightIcon />
                  </TouchableOpacity>
                ) : null}

                {counts !== null && counts.awaitingPickup > 0 ? (
                  <TouchableOpacity
                    style={[styles.attentionCard, styles.brandLeftBorder]}
                    activeOpacity={0.75}
                    onPress={() => onNavigate?.('M5S09')}
                  >
                    <AttentionPersonIcon />
                    <View style={styles.attentionContent}>
                      <Text style={styles.attentionTitle}>{t('orders.attention.awaitingPickup', { count: counts.awaitingPickup })}</Text>
                      <Text style={styles.attentionDesc}>{t('orders.attention.awaitingPickupHint')}</Text>
                    </View>
                    <ChevronRightIcon />
                  </TouchableOpacity>
                ) : null}
              </>
            )}

            <TouchableOpacity
              style={[styles.attentionCard, styles.dangerLeftBorder]}
              activeOpacity={0.75}
              onPress={() => onNavigate?.('M5S16')}
            >
              <ErrorExclamationIcon />
              <View style={styles.attentionContent}>
                <Text style={styles.attentionTitle}>{t('ordersLive.dashboard.attention.issues', { count: countText(openIssues) })}</Text>
                <Text style={styles.attentionDesc}>{t('ordersLive.dashboard.attention.issuesHint')}</Text>
              </View>
              <ChevronRightIcon />
            </TouchableOpacity>

            <Text style={styles.sectionHeader}>{t('ordersLive.dashboard.todaySummary')}</Text>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{ADMIN_NO_VALUE}</Text>
                <Text style={styles.summaryLabel}>{t('ordersLive.dashboard.today.orders')}</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{ADMIN_NO_VALUE}</Text>
                <Text style={styles.summaryLabel}>{t('ordersLive.dashboard.today.completed')}</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryValue}>{countText(pending)}</Text>
                <Text style={styles.summaryLabel}>{t('ordersLive.dashboard.today.pending')}</Text>
              </View>
            </View>

            <Text style={styles.sectionHeader}>{t('ordersLive.dashboard.quickActions')}</Text>
            <View style={styles.quickActionsRow}>
              <TouchableOpacity style={styles.quickActionCard} activeOpacity={0.75} onPress={() => onNavigate?.('M5S02', listParams())}>
                <View style={styles.quickActionIconWrap}>
                  <ViewOrdersReceiptIcon />
                </View>
                <Text style={styles.quickActionText}>{t('ordersLive.dashboard.viewOrders')}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.quickActionCard} activeOpacity={0.75} onPress={() => onNavigate?.('M5S09')}>
                <View style={styles.quickActionIconWrap}>
                  <AttentionPersonIcon />
                </View>
                <Text style={styles.quickActionText}>{t('ordersLive.dashboard.readyForPickup')}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.quickActionCard} activeOpacity={0.75} onPress={() => onNavigate?.('M5S16')}>
                <View style={styles.quickActionIconWrap}>
                  <ErrorExclamationIcon />
                </View>
                <Text style={styles.quickActionText}>{t('ordersLive.dashboard.orderIssues')}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.bottomSpacer} />
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: 14,
    paddingBottom: adminSpacing.lg,
    paddingHorizontal: adminSpacing.lg,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.xs,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  backButton: {
    width: 28,
    height: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 2,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  bellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: BELL_BADGE,
    height: BELL_BADGE,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.danger.text,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: { ...adminType.caption, color: adminColors.onBrand },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: adminColors.brandDeep,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 6,
    gap: 6,
    marginTop: 4,
  },
  dropdownBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminColors.toast.bg,
    opacity: 0.96,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  dropdownModalMenu: {
    width: '85%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    ...adminShadow.md,
  },
  dropdownModalTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
    paddingBottom: adminSpacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  dropdownModalItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
    paddingHorizontal: adminSpacing.sm,
    borderRadius: adminRadius.sm,
  },
  dropdownModalItemActive: {
    backgroundColor: adminColors.brandTint,
  },
  dropdownModalItemText: {
    ...adminType.body,
    color: adminColors.ink,
  },
  dropdownModalItemTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  warehousePill: {
    alignSelf: 'flex-start',
    backgroundColor: adminColors.brandDeep,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 4.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  warehousePillText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  content: {
    flex: 1,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: 14,
  },
  mainKpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: 16,
  },
  mainKpiCard: {
    width: '48.5%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 10,
    ...adminShadow.sm,
  },
  mainKpiLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  mainKpiValue: {
    ...adminType.kpiValue,
    color: adminColors.ink,
  },
  mainSectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 10,
  },
  mainSectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  mainViewLinkText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
    fontWeight: '600',
  },
  whSummaryList: {
    gap: 10,
    marginBottom: 16,
  },
  whSummaryCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...adminShadow.sm,
  },
  whSummaryName: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '600',
  },
  orderCountBadge: {
    backgroundColor: adminColors.success.bg,
    borderRadius: adminRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  orderCountBadgeText: {
    ...adminType.caption,
    color: adminColors.success.text,
    fontWeight: '600',
  },
  needsAttentionCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    flexDirection: 'row',
    overflow: 'hidden',
    marginBottom: 16,
    ...adminShadow.sm,
  },
  needsAttentionAccent: {
    width: 4.5,
    backgroundColor: adminColors.brand,
  },
  needsAttentionInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  needsAttentionTextWrap: {
    flex: 1,
  },
  needsAttentionTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '700',
  },
  needsAttentionSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 2,
  },
  mainSectionTitleStandalone: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginTop: 6,
    marginBottom: 10,
  },
  mainQuickActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  mainQuickActionCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  mainQuickActionIconWrap: {
    marginBottom: 8,
  },
  mainQuickActionLabel: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '600',
    textAlign: 'center',
  },
  recentOrderCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 14,
    marginBottom: 16,
    ...adminShadow.sm,
  },
  recentOrderTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  recentOrderId: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '700',
  },
  confirmedBadge: {
    backgroundColor: adminColors.success.bg,
    borderRadius: adminRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  confirmedBadgeText: {
    ...adminType.caption,
    color: adminColors.success.text,
    fontWeight: '600',
  },
  recentOrderCustomer: {
    ...adminType.body,
    color: adminColors.muted,
  },
  recentOrderDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    marginVertical: 10,
  },
  recentOrderBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  recentOrderMeta: {
    ...adminType.body,
    color: adminColors.muted,
  },
  recentOrderAmount: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '700',
  },
  sectionHeader: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: 10,
    marginTop: adminSpacing.xs,
  },
  sectionHeaderInline: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: adminSpacing.xs,
  },
  viewAllText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  statusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pillsScrollView: {
    marginBottom: 18,
    marginHorizontal: -adminSpacing.lg,
  },
  pillsScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.lg,
    gap: adminSpacing.sm,
  },
  pillBtn: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: 7,
  },
  pillBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  pillText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  pillTextActive: {
    color: adminColors.onBrand,
  },
  attentionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  attentionSectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  attentionCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    marginBottom: 10,
    ...adminShadow.sm,
  },
  brandLeftBorder: {
    borderLeftWidth: 4.5,
    borderLeftColor: adminColors.brand,
  },
  dangerLeftBorder: {
    borderLeftWidth: 4.5,
    borderLeftColor: adminColors.danger.text,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryValue: {
    ...adminType.kpiValue,
    color: adminColors.ink,
  },
  summaryLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  attentionContent: {
    flex: 1,
  },
  attentionTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  attentionDesc: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 2,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  quickActionCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionIconWrap: {
    marginBottom: 6,
  },
  quickActionText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    textAlign: 'center',
  },
  bottomSpacer: {
    height: 28,
  },
});

