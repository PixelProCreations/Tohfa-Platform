/**
 * Staff & Admin Accounts: one account (GET /admin/accounts/{id}).
 *
 * Shows only what the server returns: name, admin code, email, role names
 * (GET /roles), status, zones, created / disabled dates and reason, plus the
 * BR-253 login details when the account has them (alternate mobile, ID proof
 * type, ID number masked to its stored last 4, emergency number;
 * accountLoginDetailRows). The API
 * never returns an admin's mobile, so the screen says so instead of drawing one.
 * The permissions section is the target's real grants from GET /roles, with a
 * link to the full matrix (BR-109).
 *
 * Actions, each gated by the code of the route it calls:
 *   Edit zones     admin.farmer_admin.assign_zones on a Farmer Admin (BR-113)
 *   Disable        disableDecision (BR-110): never self, LOWER_ROLES_ONLY for a
 *                  conditional grant; the status afterwards is the server's.
 *   Activity logs  auditlog.view, filtered to this account (actorId).
 * Honest notes instead of buttons that would pretend:
 *   - a DISABLED account cannot be re-enabled (BR-110: no such route);
 *   - passwords are set by their owner through Forgot password (BR-112: no
 *     admin-initiated reset route exists).
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';

import { getAdminAccount } from '../../api/adminAccounts';
import { useAdminQuery } from '../../api/hooks';
import { ADMIN_ACCOUNTS_MODULE, adminKeys } from '../../api/queryKeys';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, ADMIN_BUTTON_HEIGHT, adminRadius, adminSpacing, adminType } from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { ADMIN_ACCOUNT_CODES } from './admin-accounts/adminAccountsModel';
import {
  accountActions,
  accountLoginDetailRows,
  detailToAdminAccountData,
  permissionSummary,
  roleNamesOf,
  statusLabelKey,
} from './admin-accounts/adminAccountsFlowModel';
import { DisableAccountModal, type DisableTarget } from './admin-accounts/DisableAccountModal';
import { useAccountActor } from './admin-accounts/useAccountActor';
import { ADMIN_PALETTE, type AdminAccountData, AdminBackChevronIcon } from './CreateAdminAccountScreen';

export interface AdminDetailProfileScreenProps {
  admin: AdminAccountData;
  can: Can;
  onBack?: (() => void) | undefined;
  onEdit?: ((admin: AdminAccountData) => void) | undefined;
  onViewPermissionsMatrix?: (() => void) | undefined;
  onViewActivityLogs?: ((adminId: string) => void) | undefined;
}

function formatDate(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return ADMIN_NO_VALUE;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function AdminDetailProfileScreen({ admin, can, onBack, onEdit, onViewPermissionsMatrix, onViewActivityLogs }: AdminDetailProfileScreenProps) {
  const id = admin.id;
  const query = useAdminQuery(
    [...adminKeys.module(ADMIN_ACCOUNTS_MODULE), 'detail', id ?? ''],
    (signal) => getAdminAccount(id ?? '', signal),
    { enabled: id !== undefined },
  );
  const { me, roles, rolesLoading, rolesAvailable } = useAccountActor(can);
  const [disableTarget, setDisableTarget] = useState<DisableTarget | null>(null);

  const header = (
    <View style={styles.header}>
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
      <Text style={styles.headerTitle} accessibilityRole="header">
        {t('adminAccounts.detail.title')}
      </Text>
    </View>
  );

  const shell = (body: React.ReactNode) => (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />
      {header}
      {body}
    </SafeAreaView>
  );

  if (id === undefined) {
    return shell(<AdminEmptyState variant="screen" title={t('adminAccounts.detail.error.title')} />);
  }
  if (query.isPending) {
    return shell(<AdminLoadingState variant="detail" screenName="AdminDetailProfile" label={t('adminAccounts.detail.loading')} />);
  }
  if (query.isError || query.data === undefined) {
    return shell(<AdminErrorState title={t('adminAccounts.detail.error.title')} error={query.error} onRetry={() => void query.refetch()} />);
  }

  const account = query.data;
  const target = detailToAdminAccountData(account) ?? { ...admin, status: account.status, roleCodes: account.roles };
  const actions = accountActions({ can, me, roles, target });
  const isSelf = me !== undefined && me.id === account.id;
  const summary = permissionSummary(account.roles, roles);
  const showMatrix = can(ADMIN_ACCOUNT_CODES.roleView) && onViewPermissionsMatrix !== undefined;
  const showActivity = can(ADMIN_ACCOUNT_CODES.auditView) && onViewActivityLogs !== undefined;
  const zones = account.zones.map((z) => z.name).join(', ');

  return shell(
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.profileCard}>
        <View style={styles.avatar}>
          <Text style={styles.avatarInitial}>{account.fullName.charAt(0).toUpperCase()}</Text>
        </View>
        <Text style={styles.profileName}>{account.fullName}</Text>
        <Text style={styles.profileRoles}>{roleNamesOf(account.roles, roles)}</Text>
        <View style={[styles.statusPill, statusStyles[account.status].pill]}>
          <Text style={[styles.statusText, statusStyles[account.status].text]}>{t(statusLabelKey(account.status))}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t('adminAccounts.detail.section.account')}</Text>
        <InfoRow label={t('adminAccounts.detail.adminCode')} value={account.adminCode ?? ADMIN_NO_VALUE} />
        <InfoRow label={t('adminAccounts.detail.email')} value={account.email ?? ADMIN_NO_VALUE} />
        {accountLoginDetailRows(account).map((row) => (
          <InfoRow key={row.labelKey} label={t(row.labelKey)} value={row.value} />
        ))}
        <InfoRow label={t('adminAccounts.detail.roles')} value={roleNamesOf(account.roles, roles)} />
        <InfoRow label={t('adminAccounts.detail.zones')} value={zones === '' ? ADMIN_NO_VALUE : zones} />
        <InfoRow label={t('adminAccounts.detail.createdAt')} value={formatDate(account.createdAt)} />
        <Text style={styles.note}>{t('adminAccounts.detail.mobileNote')}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>{t('adminAccounts.detail.section.permissions')}</Text>
          {showMatrix ? (
            <TouchableOpacity onPress={onViewPermissionsMatrix} activeOpacity={0.7} accessibilityRole="button">
              <Text style={styles.link}>{t('adminAccounts.detail.permissions.matrix')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {!rolesAvailable ? (
          <Text style={styles.note}>{t('adminAccounts.detail.permissions.unavailable')}</Text>
        ) : rolesLoading ? (
          <Text style={styles.note}>{t('adminAccounts.detail.permissions.loading')}</Text>
        ) : (
          <>
            <Text style={styles.value}>{t('adminAccounts.detail.permissions.count', { count: summary.count })}</Text>
            {summary.modules.length > 0 ? (
              <Text style={styles.note}>{t('adminAccounts.detail.permissions.modules', { modules: summary.modules.join(', ') })}</Text>
            ) : null}
          </>
        )}
      </View>

      {account.status === 'DISABLED' ? (
        <View style={[styles.card, styles.dangerCard]}>
          <Text style={styles.sectionTitle}>{t('adminAccounts.detail.section.status')}</Text>
          <InfoRow label={t('adminAccounts.detail.disabledAt')} value={formatDate(account.disabledAt)} />
          <InfoRow label={t('adminAccounts.detail.disabledReason')} value={account.disabledReason ?? ADMIN_NO_VALUE} />
          <Text style={styles.note}>{t('adminAccounts.detail.noReactivation')}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t('adminAccounts.detail.password.title')}</Text>
        <Text style={styles.note}>{t('adminAccounts.detail.password.note')}</Text>
      </View>

      <View style={styles.actions}>
        {actions.edit && onEdit ? (
          <TouchableOpacity style={[styles.button, styles.secondary]} onPress={() => onEdit(target)} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('adminAccounts.action.editZones')}</Text>
          </TouchableOpacity>
        ) : null}
        {showActivity ? (
          <TouchableOpacity style={[styles.button, styles.secondary]} onPress={() => onViewActivityLogs?.(account.id)} accessibilityRole="button">
            <Text style={styles.secondaryText}>{t('adminAccounts.detail.activity')}</Text>
          </TouchableOpacity>
        ) : null}
        {actions.disable ? (
          <TouchableOpacity
            style={[styles.button, styles.danger]}
            onPress={() => setDisableTarget({ id: account.id, fullName: account.fullName })}
            accessibilityRole="button"
          >
            <Text style={styles.dangerText}>{t('adminAccounts.action.disable')}</Text>
          </TouchableOpacity>
        ) : null}
        {isSelf ? <Text style={styles.note}>{t('adminAccounts.detail.selfNote')}</Text> : null}
      </View>

      {/* On success the module is invalidated, so this screen refetches and shows the server's status. */}
      <DisableAccountModal target={disableTarget} onClose={() => setDisableTarget(null)} />
    </ScrollView>,
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const AVATAR = adminSpacing.xxxl + adminSpacing.lg;
const ICON_BUTTON = adminSpacing.xl + adminSpacing.md;

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: adminColors.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: adminSpacing.lg, paddingBottom: adminSpacing.xxxl, gap: adminSpacing.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: adminSpacing.md,
  },
  headerTitle: { ...adminType.sectionHead, color: adminColors.brandDeep },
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
  profileCard: {
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.xs,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: adminSpacing.sm,
  },
  avatarInitial: { ...adminType.title, color: adminColors.brand },
  profileName: { ...adminType.title, color: adminColors.ink },
  profileRoles: { ...adminType.body, color: adminColors.muted },
  statusPill: { paddingHorizontal: adminSpacing.sm, paddingVertical: adminSpacing.xs / 2, borderRadius: adminRadius.full, marginTop: adminSpacing.xs },
  statusText: { ...adminType.caption },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.sm,
  },
  dangerCard: { borderColor: adminColors.danger.border, backgroundColor: adminColors.danger.bg },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...adminType.sectionHead, color: adminColors.brandDeep },
  link: { ...adminType.caption, color: adminColors.brand },
  infoRow: { gap: adminSpacing.xs / 2 },
  label: { ...adminType.rowMeta, color: adminColors.muted },
  value: { ...adminType.rowTitle, color: adminColors.ink },
  note: { ...adminType.rowMeta, color: adminColors.muted },
  actions: { gap: adminSpacing.sm },
  button: {
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: adminColors.card, borderWidth: 1, borderColor: adminColors.border },
  secondaryText: { ...adminType.rowTitle, color: adminColors.ink },
  danger: { backgroundColor: adminColors.danger.bg, borderWidth: 1, borderColor: adminColors.danger.border },
  dangerText: { ...adminType.rowTitle, color: adminColors.danger.text },
});

const statusStyles = {
  ACTIVE: StyleSheet.create({ pill: { backgroundColor: adminColors.success.bg }, text: { color: adminColors.success.text } }),
  PENDING: StyleSheet.create({ pill: { backgroundColor: adminColors.warning.bg }, text: { color: adminColors.warning.text } }),
  DISABLED: StyleSheet.create({ pill: { backgroundColor: adminColors.danger.bg }, text: { color: adminColors.danger.text } }),
} as const;
