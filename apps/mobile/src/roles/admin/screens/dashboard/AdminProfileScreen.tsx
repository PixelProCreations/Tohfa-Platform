/**
 * The admin "My profile" screen, shared by the Super Admin and Farmer Admin
 * (ProfileFlow's 'UserProfile' route) and the Tohfa Admin (its Settings
 * 'profile' view). Every value is the signed-in account from GET /auth/me
 * (BR-67); nothing on it is a placeholder or a local-only setting.
 *
 * - Edit Profile saves fullName and preferredLocale through PATCH /auth/me
 *   (BR-33 / BR-82: the mobile number and email are locked).
 * - Change Password posts to /auth/me/change-password. The server answers 204
 *   and revokes EVERY session of the account, this one included
 *   (docs/openapi.yaml changeOwnPassword), so a success signs out at once. The
 *   only rule the server applies to the new password is its length
 *   (NEW_PASSWORD_MIN_LENGTH..NEW_PASSWORD_MAX_LENGTH); the form checks no other.
 * - Notification preferences live on the existing Notification Settings
 *   screen (GET/PATCH the admin preferences); this screen only opens it, when
 *   the host passes `onOpenNotificationSettings`.
 * - There is no role switch: a staff admin holds exactly one role and admin
 *   roles are never combined (BR-135). A Farmer Admin who is also a farmer
 *   switches from the Farmer Admin dashboard, which owns POST /auth/switch-role.
 * - No activity timeline: the API sends no account history beyond createdAt
 *   and lastLoginAt, which are shown as such.
 */
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { logout } from '../../../farmer/api/auth';
import {
  NEW_PASSWORD_MAX_LENGTH,
  NEW_PASSWORD_MIN_LENGTH,
  updateMe,
  type AdminLocale,
  type CurrentUserDto,
} from '../../api/profile';
import { adminErrorKey } from '../../api/errors';
import { useMyAdminAccount, ADMIN_PROFILE_MODULE } from '../../api/profileHooks';
import { useAdminMutation } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { t } from '../../i18n';
import { formatAdminDate, formatAdminDay } from '../../utils/datetime';
import { AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { useStepBack } from '../warehouse/useFlowBack';
import { useChangePassword } from '../warehouse/profile-settings/useProfileData';
import {
  ADMIN_ROLE_LABEL,
  accountStatusDotTone,
  adminPasswordChangeMessage,
  adminPasswordFormMessage,
  adminProfileBackTarget,
  assignedRolesText,
  newPasswordLengthOk,
  resolveProfileRole,
  type AdminProfileInitialView,
  type AccountStatusDotTone,
  type AdminProfileView,
  type AdminRoleCode,
} from './adminProfileModel';
import {
  adminColors,
  adminRadius,
  adminSpacing,
  adminType,
} from '../../theme';

export type { AdminRoleCode } from './adminProfileModel';

// ─── SVG Icons (using strictly adminColors) ──────────────────────────────────

function BackArrowIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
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

function ProhibitionIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Line x1="5.6" y1="5.6" x2="18.4" y2="18.4" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkCircleIcon({ size = 32, color = adminColors.success.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2.2" />
      <Path d="M8 12l2.5 2.5L16 9" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ─── Props ───────────────────────────────────────────────────────────────────

export interface AdminProfileScreenProps {
  /** The role the host opened the profile for; without it, the account's own admin role from /auth/me. */
  role?: AdminRoleCode | undefined;
  onBack?: (() => void) | undefined;
  onSignOut?: (() => void) | undefined;
  /** Open the live Notification Settings screen. Without it the preferences row is not shown. */
  onOpenNotificationSettings?: (() => void) | undefined;
  onNavigateCustomers?: (() => void) | undefined;
  onNavigateBillingInvoices?: (() => void) | undefined;
  onNavigateWarehouseOperations?: (() => void) | undefined;
  initialView?: AdminProfileInitialView | undefined;
}

const NOT_AVAILABLE = '—';

const STATUS_DOT_COLOR: Readonly<Record<AccountStatusDotTone, string>> = {
  success: adminColors.success.text,
  warning: adminColors.warning.text,
  danger: adminColors.danger.text,
  neutral: adminColors.muted,
};

/**
 * The zone or warehouse the account is bound to, from /auth/me. A Main
 * Warehouse admin has no single warehouse (all of them); Super and Tohfa
 * admins are not zone-bound, so they show a dash rather than a made-up zone.
 * A Farmer Admin may hold several zones; each is listed.
 */
function assignedZoneOf(me: CurrentUserDto | undefined, role: AdminRoleCode | null): string {
  const names = [
    ...new Set(
      (me?.roles ?? [])
        .filter((r) => r.code === role)
        .map((r) => (r.zoneName ?? r.warehouseName ?? '').trim())
        .filter((name) => name !== ''),
    ),
  ];
  if (names.length > 0) return names.join(', ');
  return role === 'MAIN_WH_ADMIN' ? t('profile.scope.allWarehouses') : NOT_AVAILABLE;
}

function accountStatusOf(me: CurrentUserDto | undefined): string {
  if (me?.status === undefined) return NOT_AVAILABLE;
  return t(`profile.account.status.${me.status}`);
}

function languageLabel(locale: AdminLocale): string {
  return t(locale === 'ta' ? 'adminProfile.language.ta' : 'adminProfile.language.en');
}

// ─── Component Implementation ───────────────────────────────────────────────

export function AdminProfileScreen({
  role,
  onBack,
  onSignOut,
  onOpenNotificationSettings,
  initialView = 'main',
}: AdminProfileScreenProps): React.JSX.Element {
  const [currentView, setCurrentView] = useState<AdminProfileView>(initialView);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);

  // The signed-in account (GET /auth/me). Nothing below is a placeholder person.
  const { account: me, isLoading, error, refetch } = useMyAdminAccount();
  const updateProfile = useAdminMutation({
    mutationFn: updateMe,
    invalidates: [adminKeys.module(ADMIN_PROFILE_MODULE)],
  });
  // POST /auth/me/change-password: success revokes every session, this one too.
  const changePassword = useChangePassword();

  const profileRole = resolveProfileRole(role, me);
  const activeRole = profileRole === null ? NOT_AVAILABLE : t(ADMIN_ROLE_LABEL[profileRole]);
  const fullName = me?.fullName ?? '';
  const accountStatus = accountStatusOf(me);
  const assignedRoles = assignedRolesText(me, profileRole) || NOT_AVAILABLE;
  const assignedZone = assignedZoneOf(me, profileRole);
  const accountCreated = me?.createdAt === undefined ? NOT_AVAILABLE : formatAdminDay(me.createdAt) || NOT_AVAILABLE;
  const lastLogin =
    me?.lastLoginAt === undefined || me.lastLoginAt === null
      ? NOT_AVAILABLE
      : formatAdminDate(me.lastLoginAt, new Date()) || NOT_AVAILABLE;
  const locale: AdminLocale = me?.preferredLocale === 'ta' ? 'ta' : 'en';

  // Contact fields are locked identity fields (BR-33, BR-82): read-only here.
  const mobileNumber = me?.mobile ?? NOT_AVAILABLE;
  const emailAddress = me?.email ?? NOT_AVAILABLE;

  // Edit buffer
  const [editFullName, setEditFullName] = useState(fullName);
  const [editLocale, setEditLocale] = useState<AdminLocale>('en');

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);

  const goBack = () => {
    const target = adminProfileBackTarget(currentView, initialView);
    if (target === 'exit') onBack?.();
    else setCurrentView(target);
  };
  // Android back: the header arrow's own step; from the first view the press is the host's.
  useStepBack(currentView, () => {
    if (adminProfileBackTarget(currentView, initialView) === 'exit') return false;
    goBack();
    return true;
  });

  const handleOpenEdit = () => {
    setEditFullName(fullName);
    setEditLocale(locale);
    setCurrentView('edit');
  };

  // BR-33 / BR-82: only fullName and preferredLocale are ever sent.
  const handleSaveChanges = () => {
    const nextName = editFullName.trim() || fullName;
    updateProfile.mutate(
      { fullName: nextName, preferredLocale: editLocale },
      {
        onSuccess: () => setCurrentView('success'),
        onError: (err) => Alert.alert(t('adminProfile.edit.failedTitle'), t(adminErrorKey(err))),
      },
    );
  };

  const clearPasswordForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordFormError(null);
    changePassword.reset();
  };

  const leavePasswordForm = () => {
    clearPasswordForm();
    goBack();
  };

  const handleUpdatePassword = () => {
    const invalid = adminPasswordFormMessage({ current: currentPassword, next: newPassword, confirm: confirmPassword });
    setPasswordFormError(invalid);
    if (invalid !== null) return;
    // Success is reported only from the server's answer (run's onDone, after the 204).
    changePassword.run({ currentPassword, newPassword }, () => {
      clearPasswordForm();
      // Every session of the account is gone on the server: leave for login.
      Alert.alert(t('adminProfile.password.changedTitle'), t('adminProfile.password.changedBody'));
      onSignOut?.();
    });
  };

  const handleSignOutAction = async () => {
    setShowSignOutConfirm(false);
    try {
      await logout();
    } catch {
      // The local sign-out still proceeds; the refresh token expires on its own.
    }
    onSignOut?.();
  };

  const avatarLetter = (fullName.trim()[0] ?? '').toUpperCase();

  const header = (title: string, subtitle?: string) => (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <TouchableOpacity style={styles.backBtn} onPress={goBack} activeOpacity={0.7} accessibilityLabel={t('adminProfile.back')}>
          <BackArrowIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{title}</Text>
      </View>
      {subtitle !== undefined ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
    </View>
  );

  // The account has not answered yet (or failed): draw the shared state, never a placeholder person.
  if (me === undefined) {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header(t('adminProfile.title'))}
        {isLoading || error === null || error === undefined ? (
          <AdminLoadingState variant="detail" screenName="AdminProfile" />
        ) : (
          <AdminErrorState error={error} onRetry={() => void refetch()} />
        )}
      </SafeAreaView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VIEW: CHANGE PASSWORD
  // ════════════════════════════════════════════════════════════════════════════
  if (currentView === 'change_password') {
    const lengthMet = newPasswordLengthOk(newPassword);
    const serverError =
      changePassword.error !== null && changePassword.error !== undefined
        ? adminPasswordChangeMessage(changePassword.error)
        : null;
    const shownError = passwordFormError ?? serverError;
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <TouchableOpacity style={styles.backBtn} onPress={leavePasswordForm} activeOpacity={0.7} accessibilityLabel={t('adminProfile.back')}>
              <BackArrowIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{t('adminProfile.password.title')}</Text>
          </View>
          <Text style={styles.headerSubtitle}>{t('adminProfile.security.subtitle')}</Text>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionHeader}>{t('adminProfile.security.section')}</Text>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>{t('adminProfile.password.current')}</Text>
            <View style={styles.textInputBox}>
              <TextInput
                style={styles.textInputField}
                value={currentPassword}
                onChangeText={setCurrentPassword}
                secureTextEntry
                editable={!changePassword.isPending}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.password.new')}</Text>
            <View style={styles.textInputBox}>
              <TextInput
                style={styles.textInputField}
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                editable={!changePassword.isPending}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.password.confirm')}</Text>
            <View style={styles.textInputBox}>
              <TextInput
                style={styles.textInputField}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                editable={!changePassword.isPending}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.password.requirements')}</Text>
            <View style={styles.reqItemRow}>
              <Text style={[styles.reqBullet, lengthMet && styles.reqBulletMet]}>{lengthMet ? '✓' : '•'}</Text>
              <Text style={[styles.reqText, lengthMet && styles.reqTextMet]}>
                {t('adminProfile.password.rule', { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_LENGTH })}
              </Text>
            </View>

            {shownError !== null ? <Text style={styles.passwordErrorText}>{shownError}</Text> : null}
          </View>

          <View style={styles.noticeCard}>
            <Text style={styles.noticeCardText}>{t('adminProfile.password.signOutNote')}</Text>
          </View>

          <View style={styles.editActionButtonsContainer}>
            <TouchableOpacity
              style={styles.primarySaveBtn}
              onPress={handleUpdatePassword}
              disabled={changePassword.isPending}
              activeOpacity={0.85}
            >
              <Text style={styles.primarySaveBtnText}>
                {changePassword.isPending ? t('adminProfile.password.updating') : t('adminProfile.password.update')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelNeutralBtn}
              onPress={leavePasswordForm}
              disabled={changePassword.isPending}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelNeutralBtnText}>{t('adminProfile.action.cancel')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.bottomPad} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VIEW: SECURITY & PREFERENCES
  // ════════════════════════════════════════════════════════════════════════════
  if (currentView === 'security') {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header(t('adminProfile.action.security'), t('adminProfile.security.subtitle'))}

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionHeader}>{t('adminProfile.security.section')}</Text>
          <TouchableOpacity
            style={styles.changePasswordOutlineBtn}
            onPress={() => setCurrentView('change_password')}
            activeOpacity={0.8}
          >
            <Text style={styles.changePasswordOutlineBtnText}>{t('adminProfile.password.title')}</Text>
          </TouchableOpacity>

          {onOpenNotificationSettings !== undefined ? (
            <>
              <Text style={styles.sectionHeader}>{t('adminProfile.notifications.section')}</Text>
              <TouchableOpacity style={styles.changePasswordOutlineBtn} onPress={onOpenNotificationSettings} activeOpacity={0.8}>
                <Text style={styles.changePasswordOutlineBtnText}>{t('adminProfile.notifications.open')}</Text>
              </TouchableOpacity>
            </>
          ) : null}

          <Text style={styles.sectionHeader}>{t('adminProfile.signOut.section')}</Text>
          <TouchableOpacity
            style={styles.solidSignOutBtn}
            onPress={() => setShowSignOutConfirm(!showSignOutConfirm)}
            activeOpacity={0.85}
          >
            <Text style={styles.solidSignOutBtnText}>{t('adminProfile.signOut.action')}</Text>
          </TouchableOpacity>

          {showSignOutConfirm && (
            <View style={styles.signOutConfirmCard}>
              <Text style={styles.signOutConfirmTitle}>{t('adminProfile.signOut.confirm')}</Text>
              <TouchableOpacity style={styles.signOutConfirmActionBtn} onPress={handleSignOutAction} activeOpacity={0.85}>
                <Text style={styles.signOutConfirmActionBtnText}>{t('adminProfile.signOut.action')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.signOutConfirmCancelBtn}
                onPress={() => setShowSignOutConfirm(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.signOutConfirmCancelBtnText}>{t('adminProfile.action.cancel')}</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.bottomPad} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VIEW: PROFILE UPDATED (after PATCH /auth/me answered)
  // ════════════════════════════════════════════════════════════════════════════
  if (currentView === 'success') {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header(t('adminProfile.success.title'))}

        <View style={styles.successContainer}>
          <View style={styles.successIconCircle}>
            <CheckmarkCircleIcon size={32} color={adminColors.success.text} />
          </View>
          <Text style={styles.successTitle}>{t('adminProfile.success.title')}</Text>
          <Text style={styles.successSubtitle}>{t('adminProfile.success.body')}</Text>

          <TouchableOpacity style={styles.backToProfileBtn} onPress={() => setCurrentView('main')} activeOpacity={0.85}>
            <Text style={styles.backToProfileBtnText}>{t('adminProfile.success.back')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VIEW: EDIT PROFILE
  // ════════════════════════════════════════════════════════════════════════════
  if (currentView === 'edit') {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header(t('adminProfile.action.edit'), t('adminProfile.edit.subtitle'))}

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>
              {t('adminProfile.field.fullName')} <Text style={styles.requiredMark}>*</Text>
            </Text>
            <View style={styles.textInputBox}>
              <TextInput
                style={styles.textInputField}
                value={editFullName}
                onChangeText={setEditFullName}
                placeholder={t('adminProfile.edit.namePlaceholder')}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            {/* Mobile number and email are locked (BR-83) */}
            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.field.mobile')}</Text>
            <View style={styles.readOnlyInputBox}>
              <Text style={styles.readOnlyInputText}>{mobileNumber}</Text>
            </View>

            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.field.email')}</Text>
            <View style={styles.readOnlyInputBox}>
              <Text style={styles.readOnlyInputText}>{emailAddress}</Text>
            </View>

            <Text style={[styles.fieldLabel, styles.fieldGap]}>{t('adminProfile.field.language')}</Text>
            <View style={styles.editLanguageRow}>
              {(['en', 'ta'] as const).map((option) => (
                <TouchableOpacity
                  key={option}
                  style={[styles.langChip, editLocale === option && styles.langChipActive]}
                  onPress={() => setEditLocale(option)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.langChipText, editLocale === option && styles.langChipTextActive]}>
                    {languageLabel(option)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.noticeCard}>
            <Text style={styles.noticeCardText}>{t('adminProfile.lockedNotice')}</Text>
          </View>

          <View style={styles.editActionButtonsContainer}>
            <TouchableOpacity
              style={styles.primarySaveBtn}
              onPress={handleSaveChanges}
              disabled={updateProfile.isPending}
              activeOpacity={0.85}
            >
              <Text style={styles.primarySaveBtnText}>
                {updateProfile.isPending ? t('adminProfile.edit.saving') : t('adminProfile.edit.save')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelNeutralBtn} onPress={() => setCurrentView('main')} activeOpacity={0.8}>
              <Text style={styles.cancelNeutralBtnText}>{t('adminProfile.action.cancel')}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.bottomPad} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VIEW: MAIN "MY PROFILE"
  // ════════════════════════════════════════════════════════════════════════════
  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      {header(t('adminProfile.title'), t('adminProfile.subtitle'))}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.profileHeaderTopRow}>
            <View style={styles.avatarCircleLarge}>
              <Text style={styles.avatarInitialLarge}>{avatarLetter}</Text>
            </View>

            <View style={styles.profileNameWrap}>
              <Text style={styles.profileNameText}>{fullName}</Text>
              <Text style={styles.profileIdText}>{activeRole}</Text>
            </View>
          </View>

          <View style={styles.profileTwoColGrid}>
            <View style={styles.gridCol}>
              <Text style={styles.gridLabel}>{t('adminProfile.field.mobile')}</Text>
              <Text style={styles.gridValueBold}>{mobileNumber}</Text>
            </View>
            <View style={styles.gridCol}>
              <Text style={styles.gridLabel}>{t('adminProfile.field.status')}</Text>
              <View style={styles.statusDotRow}>
                <View style={[styles.statusDot, { backgroundColor: STATUS_DOT_COLOR[accountStatusDotTone(me?.status)] }]} />
                <Text style={styles.gridValueBold}>{accountStatus}</Text>
              </View>
            </View>
          </View>

          <View style={styles.profileTwoColGrid}>
            <View style={styles.gridCol}>
              <Text style={styles.gridLabel}>{t('adminProfile.field.activeRole')}</Text>
              <Text style={styles.gridValueBold}>{activeRole}</Text>
            </View>
            <View style={styles.gridCol}>
              <Text style={styles.gridLabel}>{t('adminProfile.field.assignedZone')}</Text>
              <Text style={styles.gridValueBold}>{assignedZone}</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.editProfileOutlineBtn} onPress={handleOpenEdit} activeOpacity={0.8}>
            <Text style={styles.editProfileOutlineBtnText}>{t('adminProfile.action.edit')}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionHeader}>{t('adminProfile.section.personal')}</Text>
        <View style={styles.card}>
          <View style={styles.infoRow}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.fullName')}</Text>
            <Text style={styles.infoRowValue}>{fullName}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.mobile')}</Text>
            <Text style={styles.infoRowValueLocked}>{mobileNumber}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.email')}</Text>
            <Text style={styles.infoRowValueLocked}>{emailAddress}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.language')}</Text>
            <Text style={styles.infoRowValue}>{languageLabel(locale)}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.assignedZone')}</Text>
            <Text style={styles.infoRowValueLocked}>{assignedZone}</Text>
          </View>
          <View style={[styles.infoRow, styles.lastRow]}>
            <Text style={styles.infoRowLabel}>{t('adminProfile.field.status')}</Text>
            <Text style={styles.infoRowValueLocked}>{accountStatus}</Text>
          </View>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeCardText}>{t('adminProfile.lockedNotice')}</Text>
        </View>

        <Text style={styles.sectionHeader}>{t('adminProfile.section.account')}</Text>
        <View style={styles.card}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('adminProfile.field.created')}</Text>
            <Text style={styles.tableValueBold}>{accountCreated}</Text>
          </View>
          <View style={[styles.tableRow, styles.lastRow]}>
            <Text style={styles.tableLabel}>{t('adminProfile.field.lastLogin')}</Text>
            <Text style={styles.tableValueBold}>{lastLogin}</Text>
          </View>
        </View>

        {/* Roles come from /auth/me; there is nothing to switch (BR-135). */}
        <Text style={styles.sectionHeader}>{t('adminProfile.section.role')}</Text>
        <View style={styles.card}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('adminProfile.field.activeRole')}</Text>
            <Text style={styles.tableValueBold}>{activeRole}</Text>
          </View>
          <View style={[styles.tableRow, styles.lastRow]}>
            <Text style={styles.tableLabel}>{t('adminProfile.field.assignedRoles')}</Text>
            <Text style={styles.tableValueBold}>{assignedRoles}</Text>
          </View>
        </View>

        <View style={styles.prohibitionNoticeCard}>
          <ProhibitionIcon size={18} color={adminColors.muted} />
          <Text style={styles.prohibitionNoticeText}>{t('adminProfile.roles.assignedNotice')}</Text>
        </View>

        <TouchableOpacity style={styles.securityPreferencesBtn} onPress={() => setCurrentView('security')} activeOpacity={0.8}>
          <Text style={styles.securityPreferencesBtnText}>{t('adminProfile.action.security')}</Text>
        </TouchableOpacity>

        <View style={styles.bottomPad} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── STYLES (Strictly conforming to Admin Theme Tokens) ─────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    paddingRight: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    marginRight: 6,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontWeight: '800',
  },
  headerSubtitle: {
    ...adminType.body,
    fontSize: 13,
    color: adminColors.onBrand,
    opacity: 0.95,
    marginTop: 6,
    fontWeight: '500',
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
  },


  // Cards
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
  },

  // Profile Header Card
  profileHeaderTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarCircleLarge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  avatarInitialLarge: {
    ...adminType.title,
    fontWeight: '800',
    color: adminColors.brandDeep,
  },
  profileNameWrap: {
    flex: 1,
  },
  profileNameText: {
    ...adminType.sectionHead,
    fontWeight: '800',
    color: adminColors.ink,
  },
  profileIdText: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 2,
  },
  profileTwoColGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  gridCol: {
    flex: 1,
  },
  gridLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: 2,
  },
  gridValueBold: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
  },
  statusDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  editProfileOutlineBtn: {
    height: 44,
    borderRadius: adminRadius.full,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
    marginTop: 6,
  },
  editProfileOutlineBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.brand,
  },

  // Section Headers
  sectionHeader: {
    ...adminType.sectionHead,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: 8,
    marginTop: 4,
  },

  // Personal Information Rows
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  infoRowLabel: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    flex: 1,
  },
  infoRowValue: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
    textAlign: 'right',
  },
  infoRowValueLocked: {
    ...adminType.body,
    fontWeight: '500',
    color: adminColors.muted,
    textAlign: 'right',
  },

  // Controlled Notice Card
  noticeCard: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.md,
  },
  noticeCardText: {
    ...adminType.caption,
    color: adminColors.muted,
    lineHeight: 18,
  },

  // Account Information Table
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  tableLabel: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
  },
  tableValueBold: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
  },

  // Role notice & Security button
  prohibitionNoticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: 10,
  },
  prohibitionNoticeText: {
    ...adminType.caption,
    color: adminColors.muted,
    marginLeft: 8,
    flex: 1,
    lineHeight: 18,
  },
  securityPreferencesBtn: {
    height: 44,
    borderRadius: adminRadius.full,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
    marginBottom: 16,
  },
  securityPreferencesBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.brand,
  },

  // Security & Preferences Screen
  changePasswordOutlineBtn: {
    height: 44,
    borderRadius: adminRadius.full,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
    marginBottom: 14,
  },
  changePasswordOutlineBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.brand,
  },



  // Solid Sign Out Button
  solidSignOutBtn: {
    height: 44,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.danger.text,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  solidSignOutBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
  signOutConfirmCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.danger.border,
    marginBottom: adminSpacing.md,
    gap: 10,
  },
  signOutConfirmTitle: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.ink,
    textAlign: 'center',
  },
  signOutConfirmActionBtn: {
    height: 40,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.danger.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutConfirmActionBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
  signOutConfirmCancelBtn: {
    height: 40,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  signOutConfirmCancelBtnText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.muted,
  },

  // Edit Profile Screen Styles
  fieldLabel: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 6,
  },
  textInputBox: {
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  textInputField: {
    ...adminType.body,
    color: adminColors.ink,
    padding: 0,
  },
  readOnlyInputBox: {
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  readOnlyInputText: {
    ...adminType.body,
    color: adminColors.muted,
  },
  editLanguageRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  langChip: {
    flex: 1,
    height: 40,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langChipActive: {
    borderColor: adminColors.brand,
    backgroundColor: adminColors.brandTint,
  },
  langChipText: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '600',
  },
  langChipTextActive: {
    color: adminColors.brandDeep,
    fontWeight: '800',
  },
  editActionButtonsContainer: {
    gap: 12,
    marginTop: 8,
  },
  primarySaveBtn: {
    height: 46,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySaveBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
  cancelNeutralBtn: {
    height: 46,
    borderRadius: adminRadius.full,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  cancelNeutralBtnText: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.muted,
  },

  // Password Requirements
  reqItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 3,
  },
  reqBullet: {
    fontSize: 16,
    color: adminColors.muted,
    marginRight: 8,
    fontWeight: '800',
  },
  reqBulletMet: {
    color: adminColors.success.text,
  },
  reqText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  reqTextMet: {
    color: adminColors.success.text,
    fontWeight: '700',
  },
  passwordErrorText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    fontWeight: '700',
    marginTop: 8,
  },


  // Success View Styles
  successContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: adminSpacing.xl,
    paddingTop: 56,
  },
  successIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: adminColors.success.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successTitle: {
    ...adminType.title,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: 6,
  },
  successSubtitle: {
    ...adminType.body,
    color: adminColors.muted,
    textAlign: 'center',
    marginBottom: 24,
  },
  backToProfileBtn: {
    backgroundColor: adminColors.brand,
    height: 48,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    marginTop: 8,
  },
  backToProfileBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.onBrand,
  },

  // Layout helpers
  fieldGap: {
    marginTop: adminSpacing.mdLg,
  },
  requiredMark: {
    color: adminColors.danger.text,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  bottomPad: {
    height: adminSpacing.largeSection,
  },
});
