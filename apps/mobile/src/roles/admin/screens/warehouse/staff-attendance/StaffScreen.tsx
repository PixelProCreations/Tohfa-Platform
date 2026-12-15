/**
 * Staff: ONE list of warehouse floor staff (GET /admin/warehouse-staff) and
 * admin accounts (GET /admin/accounts), merged by staffAccountsMerge.ts, each
 * row tagged Floor staff / its admin role and its status (DISABLED admins
 * included). A floor-staff row opens Staff Detail; an admin row opens the
 * Admin Accounts module's detail (onSelectAdmin). Each source is requested
 * only with its code; a missing source gets an inline notice, not a blank
 * screen. The KPI tiles stay per source: floor staff and admin accounts are
 * counted separately, never added up under one label.
 *
 * Floor staff roster:
 *
 * Gate: `admin.staff.list_view` (SA/TOHFA all, MAIN own, SUB own: its one
 * warehouse, BR-84 owner instruction 2026-12-11). A Sub gets no admin-account
 * rows, no Add Staff and no Roles / Assign Access shortcuts (staffHubShowsRoles). Without it the screen renders a
 * not-available note and sends no request. The Main scope (warehouseId
 * undefined) gets the warehouse selector, fed by GET /warehouses; a confined
 * scope gets its locked pill.
 *
 * Server filters only: warehouse, status (ACTIVE / INACTIVE) and a search on
 * name or staff code. The record has no driver / warehouse-staff type, so the
 * old DRIVERS / WAREHOUSE STAFF split and the "Deliveries Today" figure are gone.
 * Today's attendance badge and the KPI tiles come from today's roll call
 * (admin.staff.attendance.view), never from fixed numbers.
 */
// Design id: M14-S01
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { OverviewCardsGrid, OverviewDashboardCard } from '../../../components';
import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import {
  CalendarIcon,
  ChipGroup,
  isAllWarehouses,
  ScopeHeader,
  SearchBar,
  StatusBadge,
  WalletButton,
  WalletScreen,
  WarehouseTabBar,
  walletLayout,
} from '../wallet-cashtopup/WalletParts';
import {
  attendanceByStaff,
  attendanceStatusLabel,
  attendanceStatusTone,
  canManageStaff,
  canViewAttendance,
  istToday,
  STAFF_CODES,
  staffHubShowsRoles,
  staffStatusLabel,
  staffStatusTone,
  staffWarehouseFilter,
} from './mappers';
import { absentTotal } from './staffAbsentTotal';
import { ChevronRightIcon, HistoryIcon, PersonIcon, StaffAvatar, StaffGroupIcon } from './StaffParts';
import type { StaffStatusFilter } from './StaffFiltersScreen';
import { StaffAccountNotices } from './StaffAccountParts';
import {
  activeAccountCount,
  adminAutoFetchAllowed,
  mergedViewState,
  mergeStaffAccounts,
  sourceCount,
  sourceNotices,
  staffAccountSources,
  staffCountsKey,
  isFloorStaffOnly,
  type AdminAccountRow,
  type StaffAccountRow,
} from './staffAccountsMerge';
import type { AdminAccountData } from '../../dashboard/CreateAdminAccountScreen';
import type { StaffMember, WarehouseScreenBaseProps } from './types';
import { useAdminAccountsDirectory, useRollCall, useStaffList, useStaffWarehouses } from './useStaffData';

/** The docs/rbac.json code that lists the roster (admin.staff.list_view). */
export const STAFF_ROSTER_CODE = STAFF_CODES.listView;

const STATUS_FILTERS: readonly StaffStatusFilter[] = ['All', 'ACTIVE', 'INACTIVE'];
/** Wait this long after the last keystroke before searching (UI pacing, not a business rule). */
const SEARCH_DEBOUNCE_MS = 350;

function statusFilterLabel(value: StaffStatusFilter): string {
  return value === 'All' ? t('staff.filter.all') : staffStatusLabel(value);
}

export interface StaffScreenProps extends WarehouseScreenBaseProps {
  onSelectStaff?: ((staff: StaffMember) => void) | undefined;
  /** An admin account row: opens the Admin Accounts module's detail. */
  onSelectAdmin?: ((admin: AdminAccountData) => void) | undefined;
  /** "Add Staff": opens the form in create mode (admin.staff.manage). */
  onAddStaff?: (() => void) | undefined;
  onNavigateToAttendance?: (() => void) | undefined;
  onNavigateToHistory?: (() => void) | undefined;
  /** "System Roles" quick action (role.definition.view). */
  onNavigateToRoles?: (() => void) | undefined;
  /** "Assign Access" quick action (role.definition.view). */
  onNavigateToAssignAccess?: (() => void) | undefined;
  /** "View All Staff" link opens the full searchable StaffListScreen. */
  onNavigateToStaffList?: (() => void) | undefined;
  /** Current user's role code — used to show the Super Admin workforce dashboard. */
  role?: string | undefined;
}

export function StaffScreen({
  scope,
  can,
  onBack,
  onTabChange,
  onSelectStaff,
  onSelectAdmin,
  onAddStaff,
  onNavigateToAttendance,
  onNavigateToHistory,
  onNavigateToRoles,
  onNavigateToAssignAccess,
  onNavigateToStaffList,
  role,
}: StaffScreenProps) {
  const isMain = isAllWarehouses(scope);
  const sources = staffAccountSources(can);
  const allowed = can(STAFF_ROSTER_CODE);
  const anySource = sources.staff || sources.admins;
  const attendanceAllowed = allowed && canViewAttendance(can);
  const [now] = useState(() => new Date());
  const today = istToday(now);

  const [statusFilter, setStatusFilter] = useState<StaffStatusFilter>('All');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchInput]);

  const warehouses = useStaffWarehouses(scope, can);
  const warehouseId = staffWarehouseFilter(scope, selectedWarehouseId);
  const list = useStaffList(
    scope,
    { warehouseId, status: statusFilter === 'All' ? undefined : statusFilter, q: search },
    warehouses.nameOf,
    allowed,
  );
  const admins = useAdminAccountsDirectory(sources.admins);
  const rollCall = useRollCall(scope, today, warehouseId, warehouses.nameOf, now, attendanceAllowed);
  const todayByStaff = useMemo(() => attendanceByStaff(rollCall.rows), [rollCall.rows]);

  // Admin rows drop out only for a warehouse the viewer picked (an admin account has no warehouse binding).
  const pickedWarehouseId = scope.warehouseId === undefined ? selectedWarehouseId : undefined;
  const rows = useMemo(
    () =>
      mergeStaffAccounts({
        staff: list.items,
        admins: admins.items,
        filters: { q: search, status: statusFilter, type: 'ALL', warehouseId: pickedWarehouseId },
        labelOf: t,
      }),
    [list.items, admins.items, search, statusFilter, pickedWarehouseId],
  );
  const staffState = { enabled: sources.staff, isLoading: list.isLoading, failed: sources.staff && list.error != null };
  const adminState = { enabled: sources.admins, quiet: isFloorStaffOnly(sources), isLoading: admins.isLoading, failed: sources.admins && admins.error != null };
  const notices = sourceNotices({ staff: staffState, admins: adminState });
  const retrySource = (source: 'staff' | 'admins') => (source === 'staff' ? list.refresh() : admins.refresh());

  const frame = (children: React.ReactNode, footer?: React.ReactNode) => (
    <WalletScreen
      title={
        <View style={styles.headerTitleRow}>
          <StaffGroupIcon color={adminColors.onBrand} />
          <Text style={styles.headerTitleText}>{t('staff.list.title')}</Text>
        </View>
      }
      onBack={onBack}
      headerExtra={
        <ScopeHeader
          scope={scope}
          label={isMain ? t('staff.scope.all') : scope.warehouseName ?? scope.warehouseId}
          warehouseOptions={warehouses.options}
          selectedWarehouseId={selectedWarehouseId}
          onSelectWarehouse={isMain && can(STAFF_CODES.warehouseList) ? setSelectedWarehouseId : undefined}
        />
      }
      footer={footer ?? <WarehouseTabBar onTabChange={onTabChange} onBack={onBack} />}
    >
      {children}
    </WalletScreen>
  );

  if (!anySource) {
    return frame(<AdminEmptyState title={t('staff.denied.title')} subtitle={t('staffAccounts.denied')} />);
  }

  const isSuperAdmin = role === 'SUPER_ADMIN';

  const view = mergedViewState({ rowCount: rows.length, staff: staffState, admins: adminState });
  const summary = rollCall.summary;
  const kpi = (value: number | undefined) => (value === undefined ? t('staff.kpi.unknown') : String(value));
  const floorStaffCount = sourceCount({ loaded: list.items.length, hasMore: list.hasMore, serverTotal: undefined, ...staffState });
  const adminCount = sourceCount({
    loaded: admins.items.length,
    hasMore: admins.hasMore,
    serverTotal: admins.firstPage?.summary.total,
    ...adminState,
  });
  const activeCount = activeAccountCount({
    floorActive: summary?.total,
    admins: admins.items,
    adminsEnabled: sources.admins,
    adminsLoading: admins.isLoading,
    adminsFailed: adminState.failed,
    adminsHasMore: admins.hasMore,
    warehousePicked: pickedWarehouseId !== undefined,
  });
  const countsLine = t(staffCountsKey(sources), { staff: kpi(floorStaffCount), admins: kpi(adminCount) });

  const renderAdminCard = (row: AdminAccountRow) => (
    <TouchableOpacity
      key={row.key}
      style={styles.card}
      onPress={onSelectAdmin ? () => onSelectAdmin(row.admin) : undefined}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={t('staffAccounts.rowA11y', { name: row.name, type: t(row.typeKey), status: t(row.statusKey) })}
    >
      <View style={styles.cardHeader}>
        <StaffAvatar />
        <View style={styles.cardInfo}>
          <Text style={styles.name}>{row.name}</Text>
          <Text style={styles.meta}>
            {row.zonesText === '' ? t('staffAccounts.adminMetaNoZone') : t('staffAccounts.adminMeta', { zones: row.zonesText })}
          </Text>
          <View style={styles.badgeRow}>
            <StatusBadge label={t(row.typeKey)} tone="brandSoft" />
            <StatusBadge label={t(row.statusKey)} tone={row.tone} />
          </View>
        </View>
        <ChevronRightIcon color={adminColors.muted} />
      </View>
    </TouchableOpacity>
  );
  const renderRow = (row: StaffAccountRow) => (row.kind === 'staff' ? renderCard(row.staff) : renderAdminCard(row));
  const loadMoreButtons = (
    <>
      {sources.staff && list.hasMore ? (
        <WalletButton label={t('staffAccounts.loadMoreStaff')} variant="outline" onPress={list.loadMore} />
      ) : null}
      {sources.admins && admins.hasMore && !adminAutoFetchAllowed({ loaded: admins.items.length, hasMore: admins.hasMore }) ? (
        <WalletButton label={t('staffAccounts.loadMoreAdmins')} variant="outline" onPress={admins.loadMore} />
      ) : null}
    </>
  );

  const renderCard = (staff: StaffMember) => {
    const mark = todayByStaff.get(staff.id);
    return (
      <TouchableOpacity
        key={staff.id}
        style={styles.card}
        onPress={onSelectStaff ? () => onSelectStaff(staff) : undefined}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={t('staff.list.rowA11y', { name: staff.name, code: staff.staffCode })}
      >
        <View style={styles.cardHeader}>
          <StaffAvatar />
          <View style={styles.cardInfo}>
            <Text style={styles.name}>{staff.name}</Text>
            <Text style={styles.meta}>
              {isMain
                ? t('staff.list.metaWithWarehouse', { code: staff.staffCode, designation: staff.designation, warehouse: staff.warehouseName })
                : t('staff.list.meta', { code: staff.staffCode, designation: staff.designation })}
            </Text>
            <View style={styles.badgeRow}>
              <StatusBadge label={t('staffAccounts.type.floorStaff')} tone="info" />
              <StatusBadge label={staffStatusLabel(staff.status)} tone={staffStatusTone(staff.status)} />
              {attendanceAllowed && mark !== undefined ? (
                <StatusBadge label={attendanceStatusLabel(mark)} tone={attendanceStatusTone(mark)} />
              ) : null}
            </View>
          </View>
          <ChevronRightIcon color={adminColors.muted} />
        </View>
      </TouchableOpacity>
    );
  };

  const footer = canManageStaff(can) && onAddStaff ? (
    <View>
      <View style={styles.footerAction}>
        <WalletButton label={t('staff.list.add')} onPress={onAddStaff} />
      </View>
      <WarehouseTabBar onTabChange={onTabChange} onBack={onBack} />
    </View>
  ) : undefined;

  // Super Admin gets the workforce dashboard (design M14-S01 SA view).
  if (isSuperAdmin) {
    const present = summary?.present;
    const total = summary?.total;
    const attendanceSummary = present !== undefined && total !== undefined ? `${present} of ${total}` : t('staff.kpi.unknown');
    return frame(
      <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false}>
        {/* 6-KPI overview grid */}
        <OverviewCardsGrid style={styles.kpiGrid}>
          {/* Each tile counts its own source: admin accounts vs floor staff, never summed under one label. */}
          <OverviewDashboardCard value={kpi(adminCount)} title={t('staff.sa.adminStaff')} icon="users" titlePosition="bottom" />
          <OverviewDashboardCard value={kpi(floorStaffCount)} title={t('staff.sa.warehouseStaff')} icon="box" titlePosition="bottom" />
          <OverviewDashboardCard value="—" title={t('staff.sa.activeDrivers')} icon="truck" titlePosition="bottom" />
          <OverviewDashboardCard value={attendanceSummary} title={t('staff.sa.todayAttendance')} icon="clipboard" tone="success" titlePosition="bottom" />
          <OverviewDashboardCard value="—" title={t('staff.sa.pendingCorrections')} icon="orders" titlePosition="bottom" />
          <OverviewDashboardCard value="—" title={t('staff.sa.needsAttention')} icon="alert" tone="danger" titlePosition="bottom" />
        </OverviewCardsGrid>

        {/* Staff directory preview */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitleText}>{t('staff.sa.directory').toUpperCase()}</Text>
          {onNavigateToStaffList ? (
            <TouchableOpacity onPress={onNavigateToStaffList} activeOpacity={0.7} accessibilityRole="button">
              <Text style={styles.viewAllText}>{t('staff.sa.viewAllLink')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <StaffAccountNotices notices={notices} onRetry={retrySource} />
        {view === 'loading' ? <AdminLoadingState /> : null}
        {view === 'error' ? <AdminErrorState error={list.error ?? admins.error} onRetry={() => { list.refresh(); admins.refresh(); }} /> : null}
        {view === 'empty' ? <AdminEmptyState title={t('staffAccounts.empty.title')} subtitle={t('staffAccounts.empty.subtitle')} /> : null}
        {view === 'ready' ? rows.slice(0, 3).map(renderRow) : null}

        {/* Quick actions */}
        <Text style={styles.quickActionsTitle}>{t('staff.sa.quickActions').toUpperCase()}</Text>
        <View style={styles.actionRow}>
          {onNavigateToStaffList ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToStaffList} activeOpacity={0.8} accessibilityRole="button">
              <PersonIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.sa.action.directory')}</Text>
            </TouchableOpacity>
          ) : null}
          {onNavigateToAttendance ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToAttendance} activeOpacity={0.8} accessibilityRole="button">
              <CalendarIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.sa.action.attendance')}</Text>
            </TouchableOpacity>
          ) : null}
          {onNavigateToHistory ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToHistory} activeOpacity={0.8} accessibilityRole="button">
              <HistoryIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.sa.action.history')}</Text>
            </TouchableOpacity>
          ) : null}
          {onNavigateToRoles ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToRoles} activeOpacity={0.8} accessibilityRole="button">
              <StaffGroupIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.sa.action.roles')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.gap} />
      </ScrollView>,
      footer,
    );
  }

  return frame(
    <ScrollView contentContainerStyle={walletLayout.scrollContent} showsVerticalScrollIndicator={false}>
      {attendanceAllowed && onNavigateToAttendance ? (
        <TouchableOpacity style={styles.banner} onPress={onNavigateToAttendance} activeOpacity={0.8} accessibilityRole="button">
          <View style={styles.bannerIcon}>
            <CalendarIcon color={adminColors.brand} />
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.bannerTitle}>{t('staff.list.attendanceBanner')}</Text>
            <Text style={styles.meta}>{t('staff.list.attendanceBannerSub')}</Text>
          </View>
          <ChevronRightIcon color={adminColors.brand} />
        </TouchableOpacity>
      ) : null}

      {attendanceAllowed ? (
        // Design (mod1213farmadmin M14-S01): the shared card, two across; the
        // lone third card spans the row so the grid has no empty half.
        <View style={styles.kpiGrid}>
          <OverviewDashboardCard value={kpi(activeCount)} title={t('staff.kpi.active')} icon="orders" />
          <OverviewDashboardCard value={kpi(summary?.present)} title={t('staff.kpi.presentToday')} icon="pickup" tone="success" />
          <OverviewDashboardCard value={kpi(absentTotal(summary))} title={t('staff.kpi.absent')} icon="alert" tone="danger" style={styles.kpiCardFull} />
        </View>
      ) : null}

      <ChipGroup options={STATUS_FILTERS} value={statusFilter} onChange={setStatusFilter} labelOf={statusFilterLabel} />
      <View style={styles.gap} />
      <SearchBar value={searchInput} onChangeText={setSearchInput} placeholder={t('staff.list.searchPlaceholder')} />

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitleText}>{t('staff.list.sectionTitle')}</Text>
        {onNavigateToStaffList && sources.staff ? (
          <TouchableOpacity onPress={onNavigateToStaffList} activeOpacity={0.7} accessibilityRole="button">
            <Text style={styles.viewAllText}>{t('staff.list.viewAll')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={styles.countsText}>{countsLine}</Text>
      <StaffAccountNotices notices={notices} onRetry={retrySource} />

      {view === 'loading' ? <AdminLoadingState /> : null}
      {view === 'error' ? <AdminErrorState error={list.error ?? admins.error} onRetry={() => { list.refresh(); admins.refresh(); }} /> : null}
      {view === 'empty' ? <AdminEmptyState title={t('staffAccounts.empty.title')} subtitle={t('staffAccounts.empty.subtitle')} /> : null}
      {view === 'ready' ? rows.map(renderRow) : null}
      {view === 'ready' ? loadMoreButtons : null}
      {view === 'ready' && onNavigateToStaffList && sources.staff ? (
        <WalletButton label={t('staff.list.viewAll')} variant="outline" onPress={onNavigateToStaffList} />
      ) : null}

      {attendanceAllowed && !isMain ? (
        <View style={styles.actionRow}>
          {onNavigateToAttendance ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToAttendance} activeOpacity={0.8} accessibilityRole="button">
              <CalendarIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.attendance.title')}</Text>
            </TouchableOpacity>
          ) : null}
          {onNavigateToHistory ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToHistory} activeOpacity={0.8} accessibilityRole="button">
              <HistoryIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staff.history.title')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {staffHubShowsRoles(can) && (onNavigateToRoles || onNavigateToAssignAccess) ? (
        <View style={styles.actionRow}>
          {onNavigateToRoles ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToRoles} activeOpacity={0.8} accessibilityRole="button">
              <StaffGroupIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staffAccess.quick.roles')}</Text>
            </TouchableOpacity>
          ) : null}
          {onNavigateToAssignAccess ? (
            <TouchableOpacity style={styles.actionCard} onPress={onNavigateToAssignAccess} activeOpacity={0.8} accessibilityRole="button">
              <PersonIcon color={adminColors.brand} />
              <Text style={styles.actionText}>{t('staffAccess.quick.assignAccess')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </ScrollView>,
    footer,
  );
}

const BANNER_ICON = 40;

const styles = StyleSheet.create({
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm },
  headerTitleText: { ...adminType.title, color: adminColors.onBrand },
  gap: { height: adminSpacing.md },
  // Design grid (mod1213farmadmin `kpiGrid`): the card sets its own 48.5% width.
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    marginBottom: adminSpacing.md,
  },
  kpiCardFull: { width: '100%' },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  sectionTitleText: {
    ...adminType.caption,
    fontSize: 11,
    fontWeight: '800',
    color: adminColors.brandDeep,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  viewAllText: {
    ...adminType.body,
    fontSize: 13,
    fontWeight: '700',
    color: adminColors.brand,
  },
  quickActionsTitle: {
    ...adminType.caption,
    fontSize: 11,
    fontWeight: '800',
    color: adminColors.brandDeep,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: adminSpacing.lg,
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
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.md },
  cardInfo: { flex: 1 },
  name: { ...adminType.rowTitle, color: adminColors.ink },
  meta: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  countsText: { ...adminType.caption, color: adminColors.muted, marginBottom: adminSpacing.sm },
  badgeRow: { flexDirection: 'row', gap: adminSpacing.xs, marginTop: adminSpacing.xs },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    backgroundColor: adminColors.brandTint,
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  bannerIcon: {
    width: BANNER_ICON,
    height: BANNER_ICON,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: { ...adminType.rowTitle, color: adminColors.brandDeep },
  footerAction: { paddingHorizontal: adminSpacing.md, paddingTop: adminSpacing.sm, backgroundColor: adminColors.card },
  actionRow: { flexDirection: 'row', gap: adminSpacing.md, marginTop: adminSpacing.sm },
  actionCard: {
    flex: 1,
    alignItems: 'center',
    gap: adminSpacing.sm,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.lg,
  },
  actionText: { ...adminType.rowTitle, color: adminColors.ink },
});
