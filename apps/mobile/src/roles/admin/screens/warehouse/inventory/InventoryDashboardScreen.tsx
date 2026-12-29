// Design id: M3S01
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Platform, RefreshControl } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../i18n';
import { formatKg } from '../../../money/quantity';
import { OverviewDashboardCard } from '../../../components';
import { adminColors, adminOverlay, adminRadius, adminSpacing, adminType } from '../../../theme';
import Svg, { Path } from 'react-native-svg';
import { SWABottomNav } from '../../swa/components';
import { isAreaAvailable } from '../availability';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { queryViewState } from '../shared/queryViewState';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { WAREHOUSE_LIST_CODE } from './mappers';
import type { InventoryLiveStateProps, InventoryScreenBaseProps, StockLevel, StockSummary } from './types';
import { WarehouseSelector } from './WarehouseSelector';

export interface InventoryDashboardScreenProps extends InventoryScreenBaseProps, InventoryLiveStateProps {
  /** Stock per product over the ACTIVE batches (useStockSummary). */
  summary?: StockSummary | undefined;
  /** All allocation rows of the warehouse, summed; null = not known. */
  allocatedGrams?: number | null | undefined;
  /** LOW_STOCK alerts raised by the server for the warehouse; null = not known. */
  lowStockCount?: number | null | undefined;
  /** False when a walk stopped early or a quantity could not be read. */
  complete?: boolean | undefined;
  /** RECORDED stock verifications (overview, BR-107); null = not known for this view. */
  verificationPendingCount?: number | null | undefined;
}

/** How many products "Top Stock Products" lists (a layout choice, not a business rule). */
const TOP_PRODUCTS = 3;

const LEVEL_LABEL = {
  inStock: 'inventory.level.inStock',
  low: 'inventory.level.low',
  out: 'inventory.level.out',
} as const satisfies Record<StockLevel, string>;

// ─── Pixel-Perfect Custom SVGs matching Design Mockup ─────────────────────────

function HeaderBoxIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5.5 4A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 18.5 4h-13z" stroke={color} strokeWidth="2.2" />
      <Path d="M3 9.5h18" stroke={color} strokeWidth="2.2" />
      <Path d="M10 13.5h4" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function BackArrowIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function BellIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 15V10a6 6 0 0 0-12 0v5l-2 3h16l-2-3z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M10 18v1a2 2 0 0 0 4 0v-1"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LockBadgeIcon({ size = 12, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" stroke={color} strokeWidth="2.2" />
      <Path d="M7 11V7a5 5 0 0 1 10 0v4" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

// Stat Card 1: Available (Clipboard with checkmark)
function StatAvailableIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1z" stroke={color} strokeWidth="1.8" />
      <Path d="M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" stroke={color} strokeWidth="1.8" />
      <Path d="M8.5 13l2.5 2.5 4.5-4.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// Stat Card 2: Reserved (Padlock with mini-clock dial on bottom right)
function StatReservedIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 10h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" stroke={color} strokeWidth="1.8" />
      <Path d="M7 10V6.5a3 3 0 0 1 6 0V10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M17.5 12.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9z" fill={adminColors.card} stroke={color} strokeWidth="1.8" />
      <Path d="M17.5 15v2l1.2 1" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  );
}

// Stat Card 3: Allocated (Circle divided into pie sections)
function StatAllocatedIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z" stroke={color} strokeWidth="1.8" />
      <Path d="M12 2v20" stroke={color} strokeWidth="1.8" />
      <Path d="M12 12h10" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

// Stat Card 4: Low Stock (Diagonal downward zig-zag arrow with arrowhead, BROWN outline)
function StatLowStockIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 8l6 6 4-4 7 7" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M15 17h5v-5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// Stat Card 5: Verification Pending (Checklist box with checkmark and lines)
function StatVerificationPendingIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4z" stroke={color} strokeWidth="1.8" />
      <Path d="M7.5 10l2 2 3.5-3.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 15h10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

// Stat Card 6: Stock Ledger (Receipt ticket with serrated/jagged zigzag top edge)
function StatStockLedgerIcon({ size = 22, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 20V5.5L7.5 3.5 10 5.5l2-2 2 2 2-2 3 2V20H5z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8 9h8M8 13h8M8 16.5h5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function InventoryDashboardScreen({
  scope,
  can,
  onBack,
  onNavigate,
  onTabChange,
  warehouseOptions,
  selectedWarehouseId,
  onSelectWarehouse,
  summary,
  allocatedGrams = null,
  lowStockCount = null,
  complete = true,
  verificationPendingCount = null,
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
}: InventoryDashboardScreenProps) {
  // The ledger tile needs at least the own-warehouse ledger grant (rbac: MAIN all, SUB own).
  const canViewLedger = can('inventory.stock_ledger.view_own') || can('inventory.stock_ledger.view_all');
  // Stock counts (BR-107) are shown only with inventory.stock_verification.perform (availability.ts).
  const canVerify = isAreaAvailable('stockCounts', can);
  const products = summary?.products ?? [];
  // An empty warehouse still shows its zero tiles; only loading and error replace them.
  const view = queryViewState({ isLoading, error, itemCount: products.length });
  const kg = (grams: number | null) => (grams === null ? t('inventory.noValue') : formatKg(grams));
  const count = (value: number | null) => (value === null ? t('inventory.noValue') : String(value).padStart(2, '0'));
  // Design: "<Name> Warehouse · Assigned Warehouse" on the locked pill.
  // A name not loaded yet is the dash, never the raw id or another warehouse's name.
  const ownName = scope.warehouseName ?? ADMIN_NO_VALUE;
  // Someone who sees every warehouse opened this one; it is not "assigned" to them.
  const isAssigned = !can(WAREHOUSE_LIST_CODE);
  const pillName = ownName.includes('Warehouse') ? ownName : t('inventory.dashboard.warehouseNamed', { name: ownName });
  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.container}>
        {/* Custom Header matching Design Mockup Exactly */}
        <View style={styles.headerBand}>
          <View style={styles.header}>
            {/* Top Row: Back Button + Box Icon + "Inventory & Stock" (Left) and Notification Bell (Right) */}
            <View style={styles.headerTopRow}>
              <View style={styles.headerTitleGroup}>
                {onBack && (
                  <TouchableOpacity
                    style={styles.backButton}
                    onPress={onBack}
                    activeOpacity={0.7}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityLabel={t('inventory.dashboard.backA11y')}
                  >
                    <BackArrowIcon size={22} color={adminColors.onBrand} />
                  </TouchableOpacity>
                )}
                <HeaderBoxIcon size={24} color={adminColors.onBrand} />
                <Text style={styles.headerTitle}>{t('inventory.dashboard.title')}</Text>
              </View>
              <TouchableOpacity
                style={styles.notificationButton}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <BellIcon size={19} color={adminColors.onBrand} />
              </TouchableOpacity>
            </View>

            {/* Bottom Row: locked warehouse pill (Sub) or all-warehouses selector (Main) */}
            {scope.warehouseId !== undefined ? (
              <View style={styles.warehousePill}>
                <LockBadgeIcon size={12} color={adminColors.onBrand} />
                <Text style={styles.warehouseText}>
                  {isAssigned ? t('inventory.dashboard.assignedWarehouse', { name: pillName }) : pillName}
                </Text>
              </View>
            ) : (
              <WarehouseSelector
                scope={scope}
                options={warehouseOptions}
                selectedId={selectedWarehouseId}
                onSelect={(id) => onSelectWarehouse?.(id)}
              />
            )}
          </View>
        </View>

        <ScrollView
          style={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={onRefresh}
                colors={[adminColors.brand]}
                tintColor={adminColors.brand}
              />
            ) : undefined
          }
        >
          {view === 'loading' ? (
            <AdminLoadingState />
          ) : view === 'error' ? (
            <AdminErrorState error={error} onRetry={onRetry} />
          ) : (
          <>
          {/* Total Available Stock - White Card with Brown Text */}
          <View style={styles.totalStockCard}>
            <Text style={styles.totalStockValue}>{kg(summary?.totalAvailableGrams ?? null)}</Text>
            <Text style={styles.totalStockLabel}>{t('inventory.dashboard.totalAvailable')}</Text>
            {complete ? null : <Text style={styles.incompleteNote}>{t('inventory.totals.incomplete')}</Text>}
          </View>
          {/* 6 Stats Grid - 2 columns x 3 rows. Design (mod1213farmadmin M3S01 Sub): the
              shared card with the design's own icons; Low Stock in the danger tone. */}
          <View style={styles.statsGrid}>
            {/* Row 1 Left: Available */}
            <OverviewDashboardCard
              value={kg(summary?.totalAvailableGrams ?? null)}
              title={t('inventory.dashboard.available')}
              icon={<StatAvailableIcon size={22} color={adminColors.brandDeep} />}
              onPress={() => onNavigate?.('M3S02')}
            />

            {/* Row 1 Right: Reserved */}
            <OverviewDashboardCard
              value={kg(summary?.totalReservedGrams ?? null)}
              title={t('inventory.dashboard.reserved')}
              icon={<StatReservedIcon size={22} color={adminColors.brandDeep} />}
              onPress={() => onNavigate?.('M3S02')}
            />

            {/* Row 2 Left: Allocated */}
            <OverviewDashboardCard
              value={kg(allocatedGrams)}
              title={t('inventory.dashboard.allocated')}
              icon={<StatAllocatedIcon size={22} color={adminColors.brandDeep} />}
              onPress={() => onNavigate?.('M3S07')}
            />

            {/* Row 2 Right: Low Stock */}
            <OverviewDashboardCard
              value={count(lowStockCount)}
              title={t('inventory.dashboard.lowStock')}
              subtitle={lowStockCount === 0 ? undefined : t('inventory.dashboard.needsAttention')}
              icon={<StatLowStockIcon size={22} color={adminColors.brandDeep} />}
              tone={lowStockCount === 0 ? 'default' : 'danger'}
              onPress={() => onNavigate?.('M3S09')}
            />

            {/* Row 3 Left: Verification (gated on stock counts, availability.ts) */}
            {canVerify ? (
              <OverviewDashboardCard
                value={count(verificationPendingCount)}
                title={t('inventory.dashboard.verificationPending')}
                icon={<StatVerificationPendingIcon size={22} color={adminColors.brandDeep} />}
                onPress={() => onNavigate?.('M3S10')}
              />
            ) : null}

            {/* Row 3 Right: View Stock Ledger (only with a ledger grant) */}
            {canViewLedger ? (
              <OverviewDashboardCard
                value={t('inventory.dashboard.view')}
                title={t('inventory.dashboard.stockLedger')}
                icon={<StatStockLedgerIcon size={22} color={adminColors.brandDeep} />}
                onPress={() => onNavigate?.('M3S06')}
              />
            ) : null}
          </View>

          {/* Top Stock Products Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t('inventory.dashboard.topProducts')}</Text>
              <TouchableOpacity onPress={() => onNavigate?.('M3S02')} activeOpacity={0.7}>
                <Text style={styles.viewAllLink}>{t('inventory.dashboard.viewAllStock')}</Text>
              </TouchableOpacity>
            </View>

            {products.length === 0 ? <AdminEmptyState title={t('inventory.empty.stock')} /> : null}
            {products.slice(0, TOP_PRODUCTS).map((product) => (
              <TouchableOpacity
                key={product.key}
                style={styles.productCard}
                onPress={() =>
                  onNavigate?.(product.level === 'low' ? 'M3S09' : 'M3S03', { cropId: product.cropId, grade: product.grade })
                }
                activeOpacity={0.7}
              >
                <View style={styles.productHeader}>
                  <View>
                    <Text style={styles.productName}>{product.productName}</Text>
                    <Text style={styles.productGrade}>{product.gradeLabel}</Text>
                  </View>
                  <View style={product.level === 'inStock' ? styles.availableBadge : styles.lowStockBadge}>
                    <Text style={product.level === 'inStock' ? styles.availableBadgeText : styles.lowStockBadgeText}>
                      {t(LEVEL_LABEL[product.level])}
                    </Text>
                  </View>
                </View>
                <View style={styles.productStats}>
                  <View style={styles.productStat}>
                    <Text style={styles.productStatLabel}>{t('inventory.dashboard.available')}</Text>
                    <Text style={styles.productStatValue}>{kg(product.availableGrams)}</Text>
                  </View>
                  <View style={styles.productStat}>
                    <Text style={styles.productStatLabel}>{t('inventory.dashboard.reserved')}</Text>
                    <Text style={styles.productStatValue}>{kg(product.reservedGrams)}</Text>
                  </View>
                  <View style={styles.productStat}>
                    <Text style={styles.productStatLabel}>{t('inventory.dashboard.allocated')}</Text>
                    <Text style={styles.productStatValue}>{kg(product.allocatedGrams)}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
          </>
          )}
        </ScrollView>

        {/* The warehouse tabs belong to the warehouse shells; Super and TOHFA Admin keep their own. */}
        {onTabChange === undefined ? null : <SWABottomNav activeTab="Inventory" onTabChange={onTabChange} />}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  incompleteNote: {
    ...adminType.caption,
    color: adminColors.warning.text,
    marginTop: adminSpacing.sm,
    textAlign: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  // Dashboard Header matching Design Mockup
  headerBand: {
    backgroundColor: adminColors.brand,
  },
  header: {
    paddingTop: Platform.OS === 'android' ? 14 : 10,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  notificationButton: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warehousePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: adminOverlay.headerPill,
    borderWidth: 1,
    borderColor: adminOverlay.headerPillBorder,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: adminRadius.full,
    marginTop: 10,
    gap: 6,
  },
  warehouseText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  content: {
    flex: 1,
  },
  // Total Stock Card - WHITE background with BROWN text, 20px radius
  totalStockCard: {
    backgroundColor: adminColors.card,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 12,
    paddingVertical: 24,
    paddingHorizontal: 20,
    borderRadius: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  totalStockValue: {
    ...adminType.kpiValue,
    color: adminColors.brandDeep,
    marginBottom: 4,
  },
  totalStockLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    letterSpacing: 1.4,
  },
  // Stats Grid - 2 columns x 3 rows - WHITE background with subtle borders, LEFT-ALIGNED
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    justifyContent: 'space-between',
    rowGap: 12,
    columnGap: 10,
    marginBottom: 16,
  },
  statCard: {
    width: '48%',
    backgroundColor: adminColors.card,
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 16,
    alignItems: 'flex-start',
    minHeight: 104,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 10,
  },
  statValue: {
    ...adminType.kpiValue,
    color: adminColors.ink,
    marginTop: 4,
    marginBottom: 2,
  },
  lowStockValue: {
    ...adminType.kpiValue,
    color: adminColors.danger.text,
    marginTop: 4,
    marginBottom: 2,
  },
  statLabel: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  // Section
  section: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  viewAllLink: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
  },
  // Product Cards
  productCard: {
    backgroundColor: adminColors.card,
    padding: 16,
    borderRadius: 20,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  productHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  productName: {
    ...adminType.title,
    color: adminColors.ink,
  },
  productGrade: {
    ...adminType.body,
    color: adminColors.muted,
    marginTop: 2,
  },
  availableBadge: {
    backgroundColor: adminColors.success.bg,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  availableBadgeText: {
    ...adminType.rowTitle,
    color: adminColors.success.text,
  },
  lowStockBadge: {
    backgroundColor: adminColors.danger.bg,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  lowStockBadgeText: {
    ...adminType.rowTitle,
    color: adminColors.danger.text,
  },
  productStats: {
    flexDirection: 'row',
    gap: 24,
    marginTop: 14,
  },
  productStat: {
    minWidth: 64,
  },
  productStatLabel: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginBottom: 3,
  },
  productStatValue: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
});
