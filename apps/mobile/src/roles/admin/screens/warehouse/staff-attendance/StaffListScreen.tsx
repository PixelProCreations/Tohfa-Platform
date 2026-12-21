/**
 * Full staff directory: searchable, filterable list of every floor staff
 * member AND every admin account, merged into one name-ordered list by
 * staffAccountsMerge.ts (see its docblock for the merge / pagination rules).
 * Separate from StaffScreen (the hub with KPI cards). Ported from design
 * (origin/Superadmin-main StaffListScreen).
 *
 * - Floor staff: GET /admin/warehouse-staff via useStaffList, only with
 *   admin.staff.list_view (a Sub Warehouse Admin: its own warehouse, BR-84).
 *   Admin accounts: GET /admin/accounts via useAdminAccountsDirectory, only
 *   for roster maintainers (staffAccountSources: admin.staff.manage and
 *   list_view or role.definition.view). A missing source gets an inline notice.
 * - Each row carries its type (Floor staff / the admin role) and status;
 *   DISABLED admins are listed and marked. A floor-staff row opens Staff
 *   Detail, an admin row the Admin Accounts detail.
 * - Type/Status/Warehouse filters are chips in a bottom sheet. Type replaces
 *   the old designation-substring "role" guesses: floor staff or one admin
 *   role. A picked warehouse lists only that warehouse's floor staff (an admin
 *   account has no warehouse binding).
 * - "Create Account" docked button shown only with a code the route it opens
 *   accepts (canOpenCreateStaffAccount: admin.staff.manage or any
 *   admin.<role>.create). It used to check 'staff.account.create', which is not
 *   in docs/rbac.json, so it never rendered.
 * - Attendance column not yet available from the API — shown as `—` (spec gap).
 */
import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ADMIN_BUTTON_HEIGHT,
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../../theme';
import { t } from '../../../i18n';
import { CalendarIcon, EmptyState, SearchBar, WalletButton, WalletScreen, walletLayout } from '../wallet-cashtopup/WalletParts';
import { AdminErrorState } from '../shared/AsyncStates';
import { CloseIcon, FilterSlidersIcon, PersonIcon } from './StaffParts';
import { StaffAccountNotices } from './StaffAccountParts';
import {
  adminAutoFetchAllowed,
  mergedViewState,
  mergeStaffAccounts,
  sourceCount,
  sourceNotices,
  STAFF_ACCOUNT_TYPE_FILTERS,
  staffAccountSources,
  staffCountsKey,
  isFloorStaffOnly,
  staffAccountTypeLabelKey,
  type AdminAccountRow,
  type StaffAccountTone,
  type StaffAccountTypeFilter,
} from './staffAccountsMerge';
import { isStaffWarehouseLocked, staffWarehouseFilter } from './mappers';
import { canOpenCreateStaffAccount } from './mappers';
import { useAdminAccountsDirectory, useStaffList, useStaffWarehouses } from './useStaffData';
import type { AdminAccountData } from '../../dashboard/CreateAdminAccountScreen';
import type { StaffMember, StaffStatus, WarehouseScreenBaseProps } from './types';

export interface StaffListScreenProps extends WarehouseScreenBaseProps {
  onSelectStaff?: ((staff: StaffMember) => void) | undefined;
  /** An admin account row: opens the Admin Accounts module's detail. */
  onSelectAdmin?: ((admin: AdminAccountData) => void) | undefined;
  onCreateAccount?: (() => void) | undefined;
}

type StatusFilterOption = 'All' | 'ACTIVE' | 'INACTIVE';

const STATUS_OPTIONS: readonly StatusFilterOption[] = ['All', 'ACTIVE', 'INACTIVE'];

export function StaffListScreen({
  scope,
  can,
  onBack,
  onSelectStaff,
  onSelectAdmin,
  onCreateAccount,
}: StaffListScreenProps) {
  const [searchInput, setSearchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [roleFilter, setRoleFilter] = useState<StaffAccountTypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('All');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('ALL');

  // A scope bound to one warehouse (a Sub, BR-84; or a Main with an assigned one) is locked to it:
  // no warehouse filter, and every roster read names that warehouse (the server confines it too).
  const isSubWh = isStaffWarehouseLocked(scope);
  const warehouses = useStaffWarehouses(scope, can);
  const sources = staffAccountSources(can);

  const staffQuery = useStaffList(
    scope,
    {
      warehouseId: staffWarehouseFilter(scope, warehouseFilter !== 'ALL' ? warehouseFilter : undefined),
      status: statusFilter !== 'All' ? (statusFilter as StaffStatus) : undefined,
      q: searchInput,
    },
    warehouses.nameOf,
    sources.staff,
  );
  const adminQuery = useAdminAccountsDirectory(sources.admins);

  const pickedWarehouseId = !isSubWh && warehouseFilter !== 'ALL' ? warehouseFilter : undefined;
  const filtered = useMemo(
    () =>
      mergeStaffAccounts({
        staff: staffQuery.items,
        admins: adminQuery.items,
        filters: { q: searchInput, status: statusFilter, type: roleFilter, warehouseId: pickedWarehouseId },
        labelOf: t,
      }),
    [staffQuery.items, adminQuery.items, searchInput, statusFilter, roleFilter, pickedWarehouseId],
  );

  const staffState = { enabled: sources.staff, isLoading: staffQuery.isLoading, failed: sources.staff && staffQuery.error != null };
  const adminState = { enabled: sources.admins, quiet: isFloorStaffOnly(sources), isLoading: adminQuery.isLoading, failed: sources.admins && adminQuery.error != null };
  const notices = sourceNotices({ staff: staffState, admins: adminState });
  const view = mergedViewState({ rowCount: filtered.length, staff: staffState, admins: adminState });
  const unknown = t('staff.kpi.unknown');
  const countOf = (n: number | undefined) => (n === undefined ? unknown : String(n));
  const countsLine = t(staffCountsKey(sources), {
    staff: countOf(sourceCount({ loaded: staffQuery.items.length, hasMore: staffQuery.hasMore, serverTotal: undefined, ...staffState })),
    admins: countOf(
      sourceCount({ loaded: adminQuery.items.length, hasMore: adminQuery.hasMore, serverTotal: adminQuery.firstPage?.summary.total, ...adminState }),
    ),
  });
  const showLoadMoreAdmins =
    sources.admins && adminQuery.hasMore && !adminAutoFetchAllowed({ loaded: adminQuery.items.length, hasMore: adminQuery.hasMore });

  const hasActiveFilters = roleFilter !== 'ALL' || statusFilter !== 'All' || (!isSubWh && warehouseFilter !== 'ALL');

  const clearFilters = () => {
    setRoleFilter('ALL');
    setStatusFilter('All');
    setWarehouseFilter('ALL');
  };

  const canCreate = canOpenCreateStaffAccount(can);

  return (
    <WalletScreen
      title={t('staffList.title')}
      onBack={onBack}
      footer={
        canCreate && onCreateAccount ? (
          <View style={styles.dockedFooter}>
            <TouchableOpacity
              style={styles.createBtn}
              onPress={onCreateAccount}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t('staffList.createAccount')}
            >
              <Text style={styles.createBtnText}>{t('staffList.createAccount')}</Text>
            </TouchableOpacity>
          </View>
        ) : undefined
      }
    >
      <ScrollView
        contentContainerStyle={walletLayout.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Search + filter bar */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <SearchBar
              value={searchInput}
              onChangeText={setSearchInput}
              placeholder={t('staffList.searchPlaceholder')}
            />
          </View>
          <TouchableOpacity
            style={[styles.filterIconBtn, hasActiveFilters && styles.filterIconBtnActive]}
            onPress={() => setShowFilters(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('staffList.filterA11y')}
          >
            <FilterSlidersIcon size={18} color={hasActiveFilters ? adminColors.onBrand : adminColors.brand} />
            {hasActiveFilters && <View style={styles.filterDot} />}
          </TouchableOpacity>
        </View>

        <Text style={styles.countText}>{t('staffAccounts.count', { count: filtered.length })}</Text>
        <Text style={styles.countText}>{countsLine}</Text>
        <StaffAccountNotices
          notices={notices}
          onRetry={(source) => (source === 'staff' ? staffQuery.refresh() : adminQuery.refresh())}
        />

        {view === 'denied' ? (
          <EmptyState title={t('staffAccounts.denied')} />
        ) : view === 'loading' ? (
          <Text style={styles.loadingText}>{t('staffList.loading')}</Text>
        ) : view === 'error' ? (
          <AdminErrorState
            error={staffQuery.error ?? adminQuery.error}
            onRetry={() => {
              staffQuery.refresh();
              adminQuery.refresh();
            }}
          />
        ) : view === 'empty' ? (
          <EmptyState title={t('staffAccounts.empty.title')} subtitle={t('staffAccounts.empty.subtitle')} />
        ) : (
          <View style={styles.list}>
            {filtered.map((row) =>
              row.kind === 'staff' ? (
                <StaffRow
                  key={row.key}
                  staff={row.staff}
                  showWarehouse={!isSubWh}
                  onPress={onSelectStaff ? () => onSelectStaff(row.staff) : undefined}
                />
              ) : (
                <AdminRow key={row.key} row={row} onPress={onSelectAdmin ? () => onSelectAdmin(row.admin) : undefined} />
              ),
            )}
            {sources.staff && staffQuery.hasMore ? (
              <WalletButton label={t('staffAccounts.loadMoreStaff')} variant="outline" onPress={staffQuery.loadMore} />
            ) : null}
            {showLoadMoreAdmins ? (
              <WalletButton label={t('staffAccounts.loadMoreAdmins')} variant="outline" onPress={adminQuery.loadMore} />
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* Filter sheet */}
      <Modal visible={showFilters} transparent animationType="slide" onRequestClose={() => setShowFilters(false)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t('staffList.filter.title')}</Text>
              <View style={styles.sheetHeaderRight}>
                {hasActiveFilters && (
                  <TouchableOpacity onPress={clearFilters} activeOpacity={0.7}>
                    <Text style={styles.clearText}>{t('staffList.filter.clearAll')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => setShowFilters(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <CloseIcon size={20} color={adminColors.ink} />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 400 }}>
              <Text style={styles.groupLabel}>{t('staffList.filter.role')}</Text>
              <ChipRow
                options={STAFF_ACCOUNT_TYPE_FILTERS}
                selected={roleFilter}
                onSelect={setRoleFilter}
                labelFor={(o) => t(staffAccountTypeLabelKey(o))}
              />

              <Text style={styles.groupLabel}>{t('staffList.filter.status')}</Text>
              <ChipRow
                options={STATUS_OPTIONS}
                selected={statusFilter}
                onSelect={setStatusFilter}
                labelFor={(o) => o === 'ACTIVE' ? t('staffList.filter.active') : o === 'INACTIVE' ? t('staffList.filter.inactive') : t('staffList.filter.all')}
              />

              {!isSubWh && warehouses.options.length > 0 && (
                <>
                  <Text style={styles.groupLabel}>{t('staffList.filter.warehouse')}</Text>
                  <ChipRow
                    options={['ALL', ...warehouses.options.map((w) => w.warehouseId)]}
                    selected={warehouseFilter}
                    onSelect={setWarehouseFilter}
                    labelFor={(id) => id === 'ALL' ? t('staffList.filter.allWarehouses') : (warehouses.nameOf(id) ?? id)}
                  />
                </>
              )}
            </ScrollView>

            <TouchableOpacity style={styles.applyBtn} onPress={() => setShowFilters(false)} activeOpacity={0.85}>
              <Text style={styles.applyBtnText}>{t('staffList.filter.apply')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </WalletScreen>
  );
}

function StaffRow({
  staff,
  showWarehouse,
  onPress,
}: {
  staff: StaffMember;
  showWarehouse: boolean;
  onPress?: (() => void) | undefined;
}) {
  const isActive = staff.status === 'ACTIVE';
  // BR-84r: a limited read (no admin.staff.manage) carries no status or warehouse: neither is drawn.
  const statusKnown = staff.status !== undefined;

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.85} accessibilityRole="button">
      <View style={styles.cardTop}>
        <View style={styles.avatar}>
          <PersonIcon size={22} color={adminColors.brand} />
        </View>
        <View style={styles.cardInfo}>
          <Text style={styles.cardName}>{staff.name}</Text>
          <Text style={styles.cardSub}>
            {showWarehouse && staff.warehouseName !== undefined
              ? `${staff.warehouseName} · ${staff.designation}`
              : staff.designation}
          </Text>
          <Text style={styles.typeTag}>{t('staffAccounts.type.floorStaff')}</Text>
        </View>
        {statusKnown ? (
          <View style={[styles.badge, isActive ? styles.badgeActive : styles.badgeInactive]}>
            <Text style={[styles.badgeText, isActive ? styles.badgeTextActive : styles.badgeTextInactive]}>
              {isActive ? t('staffList.statusActive') : t('staffList.statusInactive')} ›
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.cardBottom}>
        <View style={styles.attendanceLabel}>
          <CalendarIcon size={15} color={adminColors.muted} />
          <Text style={styles.attendanceLabelText}>{t('staffList.todayAttendance')}</Text>
        </View>
        {/* Attendance not yet returned by GET /admin/staff (spec gap) */}
        <Text style={styles.attendanceDash}>—</Text>
      </View>
    </TouchableOpacity>
  );
}

const BADGE_STYLE: Record<StaffAccountTone, { box: object; text: object }> = {
  success: { box: { backgroundColor: adminColors.success.bg }, text: { color: adminColors.success.text } },
  danger: { box: { backgroundColor: adminColors.danger.bg }, text: { color: adminColors.danger.text } },
  warning: { box: { backgroundColor: adminColors.warning.bg }, text: { color: adminColors.warning.text } },
};

/** An admin account: name, role tag, zones (Farmer Admin), status. No phone: the API sends none. */
function AdminRow({ row, onPress }: { row: AdminAccountRow; onPress?: (() => void) | undefined }) {
  const tone = BADGE_STYLE[row.tone];
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={t('staffAccounts.rowA11y', { name: row.name, type: t(row.typeKey), status: t(row.statusKey) })}
    >
      <View style={styles.cardTop}>
        <View style={styles.avatar}>
          <PersonIcon size={22} color={adminColors.brand} />
        </View>
        <View style={styles.cardInfo}>
          <Text style={styles.cardName}>{row.name}</Text>
          <Text style={styles.cardSub}>
            {row.zonesText === '' ? t('staffAccounts.adminMetaNoZone') : t('staffAccounts.adminMeta', { zones: row.zonesText })}
          </Text>
          <Text style={styles.typeTag}>{t(row.typeKey)}</Text>
        </View>
        <View style={[styles.badge, tone.box]}>
          <Text style={[styles.badgeText, tone.text]}>{t(row.statusKey)} ›</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function ChipRow<T extends string>({
  options,
  selected,
  onSelect,
  labelFor,
}: {
  options: readonly T[];
  selected: T;
  onSelect: (v: T) => void;
  labelFor?: (v: T) => string;
}) {
  return (
    <View style={styles.chips}>
      {options.map((opt) => {
        const active = selected === opt;
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onSelect(opt)}
            activeOpacity={0.8}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {labelFor ? labelFor(opt) : opt}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  searchBox: {
    flex: 1,
  },
  filterIconBtn: {
    width: 42,
    height: 42,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterIconBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  filterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: adminColors.onBrand,
  },
  countText: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.md,
    marginLeft: 2,
  },
  loadingText: {
    ...adminType.body,
    color: adminColors.muted,
    textAlign: 'center',
    marginTop: adminSpacing.xl,
  },
  list: {
    gap: adminSpacing.md,
    paddingBottom: 80,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    ...adminShadow.sm,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  cardName: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  cardSub: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 2,
  },
  typeTag: {
    ...adminType.caption,
    color: adminColors.brand,
    fontWeight: '700',
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 3,
    borderRadius: adminRadius.sm,
  },
  badgeActive: { backgroundColor: adminColors.success.bg },
  badgeInactive: { backgroundColor: adminColors.danger.bg },
  badgeText: {
    ...adminType.caption,
    fontWeight: '600',
    fontSize: 11,
  },
  badgeTextActive: { color: adminColors.success.text },
  badgeTextInactive: { color: adminColors.danger.text },
  divider: {
    height: 1,
    backgroundColor: adminColors.border,
    marginVertical: 10,
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attendanceLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  attendanceLabelText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  attendanceDash: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  dockedFooter: {
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    padding: adminSpacing.md,
  },
  createBtn: {
    height: ADMIN_BUTTON_HEIGHT,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  createBtnText: {
    ...adminType.sectionHead,
    color: adminColors.onBrand,
    fontSize: 15,
    fontWeight: '700',
  },
  overlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    maxHeight: '80%',
    ...adminShadow.lg,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.md,
    paddingBottom: adminSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  sheetTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    fontSize: 17,
  },
  sheetHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
  },
  clearText: {
    ...adminType.caption,
    color: adminColors.brand,
    fontWeight: '600',
    fontSize: 13,
  },
  groupLabel: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
    fontSize: 13,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.xs,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.xs,
  },
  chip: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 7,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: 4,
  },
  chipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  chipText: {
    ...adminType.caption,
    color: adminColors.ink,
    fontWeight: '500',
    fontSize: 12,
  },
  chipTextActive: {
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  applyBtn: {
    height: ADMIN_BUTTON_HEIGHT,
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: adminSpacing.lg,
    ...adminShadow.sm,
  },
  applyBtnText: {
    ...adminType.sectionHead,
    color: adminColors.onBrand,
    fontSize: 15,
  },
});
