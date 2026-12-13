/**
 * Staff & Admin Accounts: the directory (GET /admin/accounts, cursor paged).
 *
 * Everything shown is what the server sent: names, role names (GET /roles),
 * statuses and zones. The list never carries a mobile, so none is shown or
 * searched; the search box is the server's `q`, and the role chips are the
 * server's `role` filter built from GET /roles.
 *
 * Every control is gated by the docs/rbac.json code of the route it calls
 * (adminAccountsFlowModel), never by a role name:
 *   Create                  any admin.<role>.create (BR-28)
 *   Role permissions link   role.definition.view (BR-109)
 *   Security logs link      auditlog.view (BR-35)
 *   Requests banner         admin.promotion.view (BR-114), with the real pending count
 *   Row: Edit zones         admin.farmer_admin.assign_zones on a Farmer Admin (BR-113)
 *   Row: Disable            disableDecision (BR-110), confirmed, sent, then refetched
 * There is no password action: admins set their own through Forgot password
 * (BR-112), and no re-enable action: the route does not exist (BR-110).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View, type AlertButton } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';

import { listAdminAccounts, type AdminAccountListItemDto, type AdminAccountListPage } from '../../api/adminAccounts';
import { useCursorList } from '../../api/hooks';
import { listPromotionRequests } from '../../api/promotions';
import { adminAccountKeys, adminKeys, ADMIN_ACCOUNTS_MODULE } from '../../api/queryKeys';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { ADMIN_ACCOUNT_CODES, canCreateAnyAdmin, canOpenAdminDirectory, promotionActions } from './admin-accounts/adminAccountsModel';
import {
  accountActions,
  pendingRequestsBadge,
  roleFilterOptions,
  roleNamesOf,
  statusLabelKey,
  toAdminAccountData,
} from './admin-accounts/adminAccountsFlowModel';
import { DisableAccountModal, type DisableTarget } from './admin-accounts/DisableAccountModal';
import { useAccountActor } from './admin-accounts/useAccountActor';
import { ADMIN_PALETTE, type AdminAccountData, AdminBackChevronIcon } from './CreateAdminAccountScreen';

// Kept exported: other modules import the directory mapping from here.
export { toAdminAccountData };

// ─── SVG Icons ────────────────────────────────────────────────────────────────
function SearchIcon({ color = adminColors.muted, size = 16 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="8" stroke={color} strokeWidth="2" />
      <Path d="M21 21l-4.35-4.35" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function PlusIcon({ color = adminColors.onBrand, size = 16 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function MoreDotsIcon({ color = adminColors.muted, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="5" r="1.5" fill={color} />
      <Circle cx="12" cy="12" r="1.5" fill={color} />
      <Circle cx="12" cy="19" r="1.5" fill={color} />
    </Svg>
  );
}

/** Transport page size (the server maximum), not a business threshold; more pages load on scroll. */
const DIRECTORY_PAGE_SIZE = 100;
/** UI debounce before the search is sent as the server's `q`. */
const SEARCH_DEBOUNCE_MS = 300;

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function identity<T>(item: T): T {
  return item;
}

export interface ManageAdminsScreenProps {
  can: Can;
  onBack?: (() => void) | undefined;
  onCreateNew?: (() => void) | undefined;
  onEditAdmin?: ((admin: AdminAccountData) => void) | undefined;
  onViewAdminDetail?: ((admin: AdminAccountData) => void) | undefined;
  onViewPermissionsMatrix?: (() => void) | undefined;
  onViewActivityLogs?: (() => void) | undefined;
  onViewRequests?: (() => void) | undefined;
}

export function ManageAdminsScreen({
  can,
  onBack,
  onCreateNew,
  onEditAdmin,
  onViewAdminDetail,
  onViewPermissionsMatrix,
  onViewActivityLogs,
  onViewRequests,
}: ManageAdminsScreenProps) {
  const directoryAllowed = canOpenAdminDirectory(can);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);
  const [roleFilter, setRoleFilter] = useState<string | undefined>(undefined);
  const [disableTarget, setDisableTarget] = useState<DisableTarget | null>(null);

  const { me, roles } = useAccountActor(can);

  const directory = useCursorList<AdminAccountListItemDto, AdminAccountListItemDto, AdminAccountListPage>(
    [...adminAccountKeys.list(), { role: roleFilter ?? null, q }],
    (cursor, signal) => listAdminAccounts({ cursor, limit: DIRECTORY_PAGE_SIZE, role: roleFilter, q }, signal),
    identity,
    { enabled: directoryAllowed },
  );
  const admins = useMemo(() => directory.items.flatMap((dto) => toAdminAccountData(dto) ?? []), [directory.items]);

  // BR-114: the real pending count. The page has no total, so a number is drawn only for a complete list.
  const requestsAllowed = promotionActions(can).view && onViewRequests !== undefined;
  const pending = useCursorList(
    [...adminKeys.module(ADMIN_ACCOUNTS_MODULE), 'promotions', 'pending', 'badge'],
    (cursor, signal) => listPromotionRequests({ status: 'PENDING', cursor }, signal),
    identity,
    { enabled: requestsAllowed },
  );
  const pendingBadge = pending.isLoading || pending.error ? null : pendingRequestsBadge(pending.items.length, pending.hasMore);

  const chips = roleFilterOptions(roles);
  const total = directory.firstPage?.summary.total;

  const showCreate = canCreateAnyAdmin(can) && onCreateNew !== undefined;
  const showMatrix = can(ADMIN_ACCOUNT_CODES.roleView) && onViewPermissionsMatrix !== undefined;
  const showLogs = can(ADMIN_ACCOUNT_CODES.auditView) && onViewActivityLogs !== undefined;

  const openRowMenu = (admin: AdminAccountData) => {
    const actions = accountActions({ can, me, roles, target: admin });
    const buttons: AlertButton[] = [];
    if (actions.view && onViewAdminDetail) buttons.push({ text: t('adminAccounts.action.viewProfile'), onPress: () => onViewAdminDetail(admin) });
    if (actions.edit && onEditAdmin) buttons.push({ text: t('adminAccounts.action.editZones'), onPress: () => onEditAdmin(admin) });
    if (actions.disable && admin.id !== undefined) {
      const id = admin.id;
      buttons.push({
        text: t('adminAccounts.action.disable'),
        style: 'destructive',
        onPress: () => setDisableTarget({ id, fullName: admin.fullName }),
      });
    }
    buttons.push({ text: t('adminAccounts.action.cancel'), style: 'cancel' });
    Alert.alert(
      admin.fullName,
      t('adminAccounts.row.actions.message', {
        role: roleNamesOf(admin.roleCodes ?? [], roles),
        status: t(statusLabelKey(admin.status ?? 'ACTIVE')),
      }),
      buttons,
    );
  };

  if (!directoryAllowed) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />
        <View style={styles.header}>
          <BackButton onBack={onBack} />
        </View>
        <AdminEmptyState
          variant="screen"
          title={t('adminAccounts.directory.unavailable.title')}
          subtitle={t('adminAccounts.directory.unavailable.message')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />

      <View style={styles.header}>
        <BackButton onBack={onBack} />
        {showCreate ? (
          <TouchableOpacity style={styles.createBtn} onPress={onCreateNew} activeOpacity={0.85} accessibilityRole="button">
            <PlusIcon />
            <Text style={styles.createBtnText}>{t('adminAccounts.directory.create')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.titleBlock}>
        <Text style={styles.screenTitle} accessibilityRole="header">
          {t('adminAccounts.directory.title')}
        </Text>
        <Text style={styles.screenSubtitle}>{t('adminAccounts.directory.subtitle')}</Text>
      </View>

      {showMatrix || showLogs ? (
        <View style={styles.govRow}>
          {showMatrix ? (
            <TouchableOpacity style={styles.govCard} onPress={onViewPermissionsMatrix} activeOpacity={0.75} accessibilityRole="button">
              <Text style={styles.govCardTitle}>{t('adminAccounts.directory.gov.matrix.title')}</Text>
              <Text style={styles.govCardSub}>{t('adminAccounts.directory.gov.matrix.subtitle')}</Text>
            </TouchableOpacity>
          ) : null}
          {showLogs ? (
            <TouchableOpacity style={styles.govCard} onPress={onViewActivityLogs} activeOpacity={0.75} accessibilityRole="button">
              <Text style={styles.govCardTitle}>{t('adminAccounts.directory.gov.logs.title')}</Text>
              <Text style={styles.govCardSub}>{t('adminAccounts.directory.gov.logs.subtitle')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {requestsAllowed ? (
        <TouchableOpacity style={styles.requestsBanner} onPress={onViewRequests} activeOpacity={0.8} accessibilityRole="button">
          {pendingBadge !== null ? (
            <View style={styles.requestsBadge}>
              <Text style={styles.requestsBadgeText}>{pendingBadge}</Text>
            </View>
          ) : null}
          <View style={styles.flex}>
            <Text style={styles.requestsTitle}>{t('adminAccounts.directory.requests.title')}</Text>
            <Text style={styles.requestsSubtitle}>{t('adminAccounts.directory.requests.subtitle')}</Text>
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={styles.searchBar}>
        <SearchIcon />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t('adminAccounts.directory.search.placeholder')}
          placeholderTextColor={adminColors.placeholder}
        />
      </View>

      {chips.length > 0 ? (
        <View style={styles.filtersWrapper}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={[{ code: undefined as string | undefined, label: '' }, ...chips]}
            keyExtractor={(item) => item.code ?? 'ALL'}
            contentContainerStyle={styles.filtersList}
            renderItem={({ item }) => {
              const selected = roleFilter === item.code;
              const label =
                item.code === undefined
                  ? total === undefined || roleFilter !== undefined || q !== ''
                    ? t('adminAccounts.directory.filter.all')
                    : t('adminAccounts.directory.filter.allCount', { count: total })
                  : item.label;
              return (
                <TouchableOpacity
                  style={[styles.filterPill, selected && styles.filterPillActive]}
                  onPress={() => setRoleFilter(item.code)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.filterPillText, selected && styles.filterPillTextActive]}>{label}</Text>
                </TouchableOpacity>
              );
            }}
          />
        </View>
      ) : null}

      <FlatList
        data={admins}
        keyExtractor={(item) => item.id ?? item.fullName}
        contentContainerStyle={styles.adminListContent}
        showsVerticalScrollIndicator={false}
        onEndReached={directory.loadMore}
        onEndReachedThreshold={0.5}
        refreshing={directory.isRefreshing}
        onRefresh={directory.refresh}
        renderItem={({ item }) => {
          const status = item.status ?? 'ACTIVE';
          return (
            <TouchableOpacity style={styles.adminCard} onPress={() => onViewAdminDetail?.(item)} activeOpacity={0.8}>
              <View style={styles.adminCardHeader}>
                <View style={styles.flex}>
                  <Text style={styles.adminName}>{item.fullName}</Text>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeText}>{roleNamesOf(item.roleCodes ?? [], roles)}</Text>
                  </View>
                  {item.warehouse !== undefined ? (
                    <Text style={styles.adminMeta}>{t('adminAccounts.directory.zones', { zones: item.warehouse })}</Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  style={styles.moreBtn}
                  onPress={() => openRowMenu(item)}
                  activeOpacity={0.6}
                  accessibilityRole="button"
                  accessibilityLabel={item.fullName}
                >
                  <MoreDotsIcon />
                </TouchableOpacity>
              </View>

              <View style={styles.adminCardFooter}>
                <View style={[styles.statusPill, statusStyles[status].pill]}>
                  <Text style={[styles.statusText, statusStyles[status].text]}>{t(statusLabelKey(status))}</Text>
                </View>
                <TouchableOpacity style={styles.viewBtn} onPress={() => onViewAdminDetail?.(item)} activeOpacity={0.7}>
                  <Text style={styles.viewBtnText}>{t('adminAccounts.directory.view')}</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          directory.isLoading ? (
            <AdminLoadingState screenName="ManageAdmins" />
          ) : directory.error !== null && directory.error !== undefined ? (
            <AdminErrorState error={directory.error} onRetry={directory.refresh} />
          ) : (
            <AdminEmptyState
              variant="screen"
              title={t('adminAccounts.directory.empty.title')}
              subtitle={t('adminAccounts.directory.empty.message')}
            />
          )
        }
      />

      <DisableAccountModal target={disableTarget} onClose={() => setDisableTarget(null)} />
    </SafeAreaView>
  );
}

function BackButton({ onBack }: { onBack?: (() => void) | undefined }) {
  return (
    <TouchableOpacity
      style={styles.backButton}
      onPress={onBack}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={t('adminAccounts.back')}
      hitSlop={{ top: adminSpacing.sm, bottom: adminSpacing.sm, left: adminSpacing.sm, right: adminSpacing.sm }}
    >
      <AdminBackChevronIcon />
    </TouchableOpacity>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const ICON_BUTTON = adminSpacing.xl + adminSpacing.md;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: adminColors.canvas },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  backButton: {
    width: ICON_BUTTON,
    height: ICON_BUTTON,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    borderRadius: adminRadius.md,
    gap: adminSpacing.xs,
    ...adminShadow.sm,
  },
  createBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  titleBlock: { paddingHorizontal: adminSpacing.md, marginBottom: adminSpacing.md },
  screenTitle: { ...adminType.title, color: adminColors.brandDeep, marginBottom: adminSpacing.xs },
  screenSubtitle: { ...adminType.body, color: adminColors.muted },
  govRow: { flexDirection: 'row', paddingHorizontal: adminSpacing.md, gap: adminSpacing.sm, marginBottom: adminSpacing.md },
  govCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  govCardTitle: { ...adminType.rowTitle, color: adminColors.ink },
  govCardSub: { ...adminType.caption, color: adminColors.brand },
  requestsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brandTint,
    borderWidth: 1,
    borderColor: adminColors.brandSoft.border,
    borderRadius: adminRadius.lg,
    marginHorizontal: adminSpacing.md,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  requestsBadge: {
    minWidth: adminSpacing.lg,
    height: adminSpacing.lg,
    paddingHorizontal: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestsBadgeText: { ...adminType.caption, color: adminColors.onBrand },
  requestsTitle: { ...adminType.rowTitle, color: adminColors.brandDeep },
  requestsSubtitle: { ...adminType.rowMeta, color: adminColors.muted },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginHorizontal: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    marginBottom: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  searchInput: { ...adminType.body, flex: 1, color: adminColors.ink, paddingVertical: 0 },
  filtersWrapper: { marginBottom: adminSpacing.md },
  filtersList: { paddingHorizontal: adminSpacing.md, gap: adminSpacing.sm },
  filterPill: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  filterPillActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  filterPillText: { ...adminType.caption, color: adminColors.muted },
  filterPillTextActive: { color: adminColors.onBrand },
  adminListContent: { paddingHorizontal: adminSpacing.md, paddingBottom: adminSpacing.xxxl, gap: adminSpacing.md },
  adminCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  adminCardHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: adminSpacing.sm, gap: adminSpacing.sm },
  adminName: { ...adminType.rowTitle, color: adminColors.ink, marginBottom: adminSpacing.xs },
  roleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs / 2,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandTint,
  },
  roleBadgeText: { ...adminType.caption, color: adminColors.brandDeep },
  adminMeta: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  moreBtn: { padding: adminSpacing.xs },
  adminCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: adminSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: adminColors.canvas,
  },
  statusPill: { paddingHorizontal: adminSpacing.sm, paddingVertical: adminSpacing.xs / 2, borderRadius: adminRadius.full },
  statusText: { ...adminType.caption },
  viewBtn: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  viewBtnText: { ...adminType.caption, color: adminColors.ink },
});

const statusStyles = {
  ACTIVE: StyleSheet.create({ pill: { backgroundColor: adminColors.success.bg }, text: { color: adminColors.success.text } }),
  PENDING: StyleSheet.create({ pill: { backgroundColor: adminColors.warning.bg }, text: { color: adminColors.warning.text } }),
  DISABLED: StyleSheet.create({ pill: { backgroundColor: adminColors.danger.bg }, text: { color: adminColors.danger.text } }),
} as const;
