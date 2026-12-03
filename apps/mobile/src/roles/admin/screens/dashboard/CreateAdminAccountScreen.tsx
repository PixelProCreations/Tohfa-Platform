import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import {
  ADMIN_BUTTON_HEIGHT,
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { ApiError } from '../../../../shell/api/client';
import {
  ADMIN_MOBILE_PATTERN,
  createAdminAccount,
  disableAdminAccount,
  type AdminAccountRole,
  type AdminAccountStatusDto,
} from '../../api/adminAccounts';
import { adminErrorKey } from '../../api/errors';
import { useAdminMutation } from '../../api/hooks';
import { createSubAdmin } from '../../api/subAdmins';
import { t, type TranslationKey } from '../../i18n';
import type { Can } from '../../permissions/can';
import { useWarehouseOptions } from '../warehouse/shared/useWarehouseOptions';

// ─── Design Tokens ────────────────────────────────────────────────────────────
export const ADMIN_PALETTE = {
  primaryOrange: adminColors.brand,
  primaryOrangeLight: adminColors.brandTint,
  primaryOrangeBorder: adminColors.brandSoft.border,
  pageBg: adminColors.canvas,
  cardBg: adminColors.card,
  textHeading: adminColors.brandDeep,
  textPrimary: adminColors.ink,
  textSecondary: adminColors.muted,
  textMuted: adminColors.muted,
  borderSoft: adminColors.border,
  blueBg: adminColors.info.bg,
  blueText: adminColors.info.text,
  blueBorder: adminColors.info.border,
  dangerBg: adminColors.danger.bg,
  dangerText: adminColors.danger.text,
  dangerBorder: adminColors.danger.border,
  successBg: adminColors.success.bg,
  successText: adminColors.success.text,
  inactivePillBg: adminColors.canvas,
  inactivePillText: adminColors.muted,
};

// ─── SVG Icons ────────────────────────────────────────────────────────────────
export function AdminBackChevronIcon({ color = adminColors.ink, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function UserIcon({ color = ADMIN_PALETTE.textSecondary, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="7" r="4" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

function PhoneIcon({ color = ADMIN_PALETTE.textSecondary, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LockIcon({ color = ADMIN_PALETTE.blueText, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="11" width="18" height="11" rx="2" stroke={color} strokeWidth="2" />
      <Path
        d="M7 11V7a5 5 0 0 1 10 0v4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDownIcon({ color = ADMIN_PALETTE.textSecondary, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 9l6 6 6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckCircleIcon({ color = adminColors.onBrand, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path
        d="M8 12l2.5 2.5L16 9"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function BanIcon({ color = ADMIN_PALETTE.dangerText, size = 18 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path d="M4.93 4.93l14.14 14.14" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

// ─── Interfaces ───────────────────────────────────────────────────────────────
export type AdminRoleType = 'SA' | 'TA' | 'FA' | 'SW' | 'MW';

export interface AdminAccountData {
  id?: string | undefined;
  fullName: string;
  mobile: string;
  role: AdminRoleType;
  warehouse?: string | undefined;
  status?: ('ACTIVE' | 'PENDING' | 'DISABLED') | undefined;
}

export interface CreateAdminAccountScreenProps {
  initialData?: AdminAccountData | null | undefined;
  /**
   * The signed-in admin's permission check (/auth/me codes). Fail closed: with
   * none, every role and the disable action are unavailable. Which roles may be
   * created is decided by the `admin.*.create` codes, never by a role name here.
   */
  can?: Can | undefined;
  onBack?: (() => void) | undefined;
  /** Fires only after the server accepted a create (201). Never on a failed or unsent call. */
  onSuccess?: ((account: AdminAccountData) => void) | undefined;
  onViewDirectory?: (() => void) | undefined;
}

/** The create permission for each role button (docs/rbac.json; the server checks the same code). */
const ROLE_CREATE_CODE: Record<'SA' | 'TA' | 'FA' | 'SW', string> = {
  SA: 'admin.super_admin.create',
  TA: 'admin.tohfa_admin.create',
  FA: 'admin.farmer_admin.create',
  SW: 'admin.sub_wh_admin.create',
};
const DISABLE_CODE = 'admin.account.disable';
const WAREHOUSE_LIST_CODE = 'warehouse.all.view';

/** The role value POST /admin/accounts takes; SW goes through POST /admin/sub-warehouse-admins instead. */
const ACCOUNT_API_ROLE: Record<'SA' | 'TA' | 'FA', AdminAccountRole> = {
  SA: 'SUPER_ADMIN',
  TA: 'TOHFA_ADMIN',
  FA: 'FARMER_ADMIN',
};

const DENY_ALL: Can = () => false;
const MOBILE_COUNTRY_CODE = '+91';
const MOBILE_DIGITS = 10;

interface CreateInput {
  role: 'SA' | 'TA' | 'SW';
  fullName: string;
  mobileE164: string;
  warehouseId: string | undefined;
}

interface CreatedAccount {
  userId: string;
  adminCode: string;
  fullName: string;
  role: AdminRoleType;
  mobile: string;
  warehouse: string | undefined;
}

/** The national number from what was typed or pasted ("+91 98765 43210" and "98765 43210" both work). */
function nationalDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length === MOBILE_DIGITS + 2 && digits.startsWith('91') ? digits.slice(2) : digits;
}

/** A taken mobile / full warehouse (create) and the last Super Admin (disable) are both 409; say which. */
function conflictAwareErrorKey(error: unknown, conflictKey: TranslationKey): TranslationKey {
  if (error instanceof ApiError && error.problem.code === 'CONFLICT') return conflictKey;
  return adminErrorKey(error);
}

export function CreateAdminAccountScreen({
  initialData,
  can = DENY_ALL,
  onBack,
  onSuccess,
  onViewDirectory,
}: CreateAdminAccountScreenProps) {
  const isEditing = !!initialData?.id;

  const [fullName, setFullName] = useState(initialData?.fullName ?? '');
  const [mobile, setMobile] = useState(initialData?.mobile ?? '');
  const [pickedRole, setPickedRole] = useState<AdminRoleType | null>(null);
  const [warehouseId, setWarehouseId] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<'ACTIVE' | 'PENDING' | 'DISABLED'>(initialData?.status ?? 'ACTIVE');

  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [created, setCreated] = useState<CreatedAccount | null>(null);

  // Role availability comes from the caller's permission codes, not from a role name.
  const roleOptions: { key: AdminRoleType; label: string; allowed: boolean; name: string }[] = [
    { key: 'SA', label: 'SA', allowed: can(ROLE_CREATE_CODE.SA), name: 'Super Admin' },
    { key: 'TA', label: 'TA', allowed: can(ROLE_CREATE_CODE.TA), name: 'TOHFA Admin' },
    { key: 'FA', label: 'FA', allowed: can(ROLE_CREATE_CODE.FA), name: 'Field / Finance Admin' },
    { key: 'SW', label: 'SW', allowed: can(ROLE_CREATE_CODE.SW), name: 'Sub Warehouse Admin' },
  ];
  const allRolesGrantable = roleOptions.every((r) => r.allowed);
  // Least privilege first: the default is the lowest role this caller may create that the app can send.
  const defaultRole: AdminRoleType =
    (['SW', 'TA', 'SA', 'FA'] as const).find((k) => roleOptions.some((r) => r.key === k && r.allowed)) ?? 'SW';
  const selectedRole: AdminRoleType = isEditing ? (initialData?.role ?? defaultRole) : (pickedRole ?? defaultRole);
  const roleGrantable = selectedRole === 'MW' ? false : can(ROLE_CREATE_CODE[selectedRole]);
  // POST /admin/accounts needs exactly one zoneId for a Farmer Admin and no zone list is served, so the
  // call cannot be built; it is not sent rather than sent to a certain 422.
  const zoneBlocked = !isEditing && selectedRole === 'FA';

  // Live sub-warehouses for the SW picker (GET /warehouses, warehouse.all.view). Only fetched when it can be used.
  const warehouses = useWarehouseOptions({
    enabled: !isEditing && selectedRole === 'SW' && can(WAREHOUSE_LIST_CODE),
    activeOnly: true,
  });
  const subWarehouses = warehouses.options.filter((o) => o.type === 'SUB');
  const warehouseName = isEditing
    ? initialData?.warehouse
    : subWarehouses.find((o) => o.warehouseId === warehouseId)?.warehouseName;

  const createMutation = useAdminMutation<CreateInput, CreatedAccount>({
    mutationFn: async (input) => {
      if (input.role === 'SW') {
        const res = await createSubAdmin({
          fullName: input.fullName,
          mobile: input.mobileE164,
          warehouseId: input.warehouseId ?? '',
        });
        return {
          userId: res.userId,
          adminCode: res.adminCode,
          fullName: res.fullName,
          role: 'SW',
          mobile: input.mobileE164,
          warehouse: undefined,
        };
      }
      const res = await createAdminAccount({
        role: ACCOUNT_API_ROLE[input.role],
        fullName: input.fullName,
        mobile: input.mobileE164,
      });
      return {
        userId: res.userId,
        adminCode: res.adminCode,
        fullName: res.fullName,
        role: input.role,
        mobile: input.mobileE164,
        warehouse: undefined,
      };
    },
  });

  const disableMutation = useAdminMutation<string, AdminAccountStatusDto>({
    mutationFn: (id) => disableAdminAccount(id),
  });

  const handleRoleSelect = (roleKey: AdminRoleType, allowed: boolean) => {
    if (isEditing) return;
    if (!allowed) {
      Alert.alert(t('adminAccount.restricted.title'), t('adminAccount.restricted.body'));
      return;
    }
    createMutation.reset();
    setPickedRole(roleKey);
    if (roleKey !== 'SW') setWarehouseId(undefined);
  };

  const handleSave = () => {
    // Editing has no server route (no update endpoint exists), so there is nothing to save: the
    // button is disabled and this is never reached; it must never report an update that was not sent.
    if (isEditing || zoneBlocked || !roleGrantable || createMutation.isPending) return;
    if (!fullName.trim()) {
      Alert.alert(t('adminAccount.validation.title'), t('adminAccount.validation.name'));
      return;
    }
    const digits = nationalDigits(mobile);
    const mobileE164 = `${MOBILE_COUNTRY_CODE}${digits}`;
    if (digits.length !== MOBILE_DIGITS || !ADMIN_MOBILE_PATTERN.test(mobileE164)) {
      Alert.alert(t('adminAccount.validation.title'), t('adminAccount.validation.mobile'));
      return;
    }
    if (selectedRole === 'SW' && warehouseId === undefined) {
      Alert.alert(t('adminAccount.validation.title'), t('adminAccount.validation.warehouse'));
      return;
    }
    if (selectedRole !== 'SA' && selectedRole !== 'TA' && selectedRole !== 'SW') return;
    const sentWarehouse = warehouseName;
    createMutation.mutate(
      { role: selectedRole, fullName: fullName.trim(), mobileE164, warehouseId },
      // Only a real 201 gets here: the credentials modal is the success state.
      { onSuccess: (res) => setCreated({ ...res, warehouse: sentWarehouse }) },
    );
  };

  const handleFinishCreate = () => {
    const account = created;
    setCreated(null);
    if (account === null) return;
    onSuccess?.({
      id: account.userId,
      fullName: account.fullName,
      mobile: nationalDigits(account.mobile),
      role: account.role,
      warehouse: account.warehouse,
      status: 'ACTIVE',
    });
    onBack?.();
  };

  const canDisable = can(DISABLE_CODE);
  const handleToggleDisable = () => {
    // Only DISABLE exists on the server; there is no re-enable route.
    if (status === 'DISABLED' || !canDisable || disableMutation.isPending) return;
    const id = initialData?.id;
    if (id === undefined) return;
    Alert.alert(
      t('adminAccount.disable.confirmTitle'),
      t('adminAccount.disable.confirmBody', { name: fullName }),
      [
        { text: t('adminAccount.disable.cancel'), style: 'cancel' },
        {
          text: t('adminAccount.disable.confirmAction'),
          style: 'destructive',
          onPress: () => {
            disableMutation.mutate(id, {
              // Only a real 200: the status shown is the server's, not an assumption.
              onSuccess: (res) => {
                setStatus(res.status);
                Alert.alert(t('adminAccount.disable.doneTitle'), t('adminAccount.disable.doneBody', { name: res.fullName }));
              },
            });
          },
        },
      ],
    );
  };

  const isDisabledAccount = status === 'DISABLED';
  const primaryDisabled = isEditing || zoneBlocked || !roleGrantable || createMutation.isPending;
  const disableUnavailable = isDisabledAccount || !canDisable || disableMutation.isPending;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Brand Header Bar */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.75}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <AdminBackChevronIcon color={adminColors.onBrand} size={20} />
        </TouchableOpacity>

        <View style={styles.headerTitleCol}>
          <Text style={styles.screenTitle} numberOfLines={1}>
            {isEditing ? 'Manage Admin Account' : 'Create Admin Account'}
          </Text>
          <Text style={styles.screenSubtitle} numberOfLines={1}>
            Role-based provisioning & hierarchy
          </Text>
        </View>

        {onViewDirectory ? (
          <TouchableOpacity
            style={styles.directoryBtn}
            onPress={onViewDirectory}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={styles.directoryBtnText}>All Admins</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Hierarchy Rule Card */}
        <View style={styles.ruleCard}>
          <Text style={styles.ruleCardTitle}>Who can create whom</Text>

          <View style={styles.ruleItemRow}>
            <View style={styles.ruleBadge}>
              <Text style={styles.ruleBadgeText}>1</Text>
            </View>
            <Text style={styles.ruleItemText}>
              <Text style={styles.ruleItemBold}>Super Admin</Text> creates SA, TA, FA, and SW
            </Text>
          </View>

          <View style={styles.ruleItemRow}>
            <View style={styles.ruleBadge}>
              <Text style={styles.ruleBadgeText}>2</Text>
            </View>
            <Text style={styles.ruleItemText}>
              <Text style={styles.ruleItemBold}>TOHFA Admin</Text> creates FA and SW
            </Text>
          </View>
        </View>

        {/* Form Card */}
        <View style={styles.formCard}>
          {/* Full name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Full name</Text>
            <View style={styles.inputContainer}>
              <View style={styles.inputIcon}>
                <UserIcon />
              </View>
              <TextInput
                style={styles.input}
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g. Anitha Raghavan"
                placeholderTextColor={adminColors.placeholder}
                autoCapitalize="words"
                editable={!isEditing}
              />
            </View>
          </View>

          {/* Mobile number */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Mobile number</Text>
            <View style={styles.inputContainer}>
              <View style={styles.inputIcon}>
                <PhoneIcon />
              </View>
              <Text style={styles.countryCodePrefix}>+91</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 4 }]}
                value={mobile}
                onChangeText={setMobile}
                placeholder="98765 43210"
                placeholderTextColor={adminColors.placeholder}
                keyboardType="phone-pad"
                maxLength={14}
                editable={!isEditing}
              />
            </View>
          </View>

          {/* Assign role */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Assign role</Text>
            <View style={styles.roleSegmentRow}>
              {roleOptions.map((role) => {
                const isSelected = selectedRole === role.key;
                const isAllowed = role.allowed;

                return (
                  <TouchableOpacity
                    key={role.key}
                    style={[
                      styles.roleSegmentBtn,
                      isSelected && styles.roleSegmentBtnActive,
                      !isAllowed && styles.roleSegmentBtnDisabled,
                    ]}
                    onPress={() => handleRoleSelect(role.key, isAllowed)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !isAllowed, selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.roleSegmentText,
                        isSelected && styles.roleSegmentTextActive,
                        !isAllowed && styles.roleSegmentTextDisabled,
                      ]}
                    >
                      {role.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Helper Caption */}
            <Text style={styles.roleHelperCaption}>
              {!allRolesGrantable
                ? t('adminAccount.roleHelper.restricted')
                : 'As Super Admin, you can provision Super Admin (SA), Tohfa Admin (TA), Field Admin (FA), and Sub Warehouse (SW).'}
            </Text>
          </View>

          {/* Assigned warehouse (if SW) */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Assigned warehouse (if SW)</Text>
            <TouchableOpacity
              style={[
                styles.selectInputContainer,
                (selectedRole !== 'SW' || isEditing) && styles.selectInputDisabled,
              ]}
              onPress={() => {
                if (selectedRole === 'SW' && !isEditing) {
                  setShowWarehouseModal(true);
                }
              }}
              activeOpacity={selectedRole === 'SW' && !isEditing ? 0.7 : 1}
            >
              <Text
                style={[
                  styles.selectInputText,
                  (selectedRole !== 'SW' || isEditing) && styles.selectInputTextDisabled,
                ]}
                numberOfLines={1}
              >
                {selectedRole === 'SW'
                  ? (warehouseName ?? t('adminAccount.warehouse.placeholder'))
                  : 'Not applicable for ' + selectedRole}
              </Text>
              <ChevronDownIcon color={selectedRole === 'SW' ? adminColors.muted : adminColors.placeholder} />
            </TouchableOpacity>
          </View>

          {/* Info Notice Box */}
          <View style={styles.infoNoticeBox}>
            <View style={styles.infoNoticeIcon}>
              <LockIcon />
            </View>
            <Text style={styles.infoNoticeText}>{t('adminAccount.create.infoNotice')}</Text>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actionBlock}>
            <TouchableOpacity
              style={[styles.primaryButton, primaryDisabled && styles.actionUnavailable]}
              onPress={handleSave}
              disabled={primaryDisabled}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ disabled: primaryDisabled, busy: createMutation.isPending }}
            >
              <CheckCircleIcon size={19} />
              <Text style={styles.primaryButtonText}>
                {createMutation.isPending ? t('adminAccount.create.saving') : isEditing ? 'Save Changes' : 'Create Account'}
              </Text>
            </TouchableOpacity>
            {isEditing ? <Text style={styles.noteText}>{t('adminAccount.edit.unavailable')}</Text> : null}
            {zoneBlocked ? <Text style={styles.noteText}>{t('adminAccount.create.zoneUnavailable')}</Text> : null}
            {createMutation.error !== null ? (
              <Text style={styles.errorText}>{t(conflictAwareErrorKey(createMutation.error, 'adminAccount.error.conflict'))}</Text>
            ) : null}

            {isEditing && (
              <TouchableOpacity
                style={[
                  styles.disableButton,
                  isDisabledAccount && styles.enableButton,
                  disableUnavailable && styles.actionUnavailable,
                ]}
                onPress={handleToggleDisable}
                disabled={disableUnavailable}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ disabled: disableUnavailable, busy: disableMutation.isPending }}
              >
                <BanIcon color={isDisabledAccount ? ADMIN_PALETTE.successText : ADMIN_PALETTE.dangerText} />
                <Text
                  style={[
                    styles.disableButtonText,
                    isDisabledAccount && styles.enableButtonText,
                  ]}
                >
                  {disableMutation.isPending
                    ? t('adminAccount.disable.saving')
                    : isDisabledAccount
                      ? 'Reactivate This Account'
                      : 'Disable This Account'}
                </Text>
              </TouchableOpacity>
            )}
            {isEditing && isDisabledAccount ? <Text style={styles.noteText}>{t('adminAccount.reactivate.unavailable')}</Text> : null}
            {isEditing && !isDisabledAccount && !canDisable ? (
              <Text style={styles.noteText}>{t('adminAccount.disable.noPermission')}</Text>
            ) : null}
            {disableMutation.error !== null ? (
              <Text style={styles.errorText}>{t(conflictAwareErrorKey(disableMutation.error, 'adminAccount.error.lastSuperAdmin'))}</Text>
            ) : null}
        </View>
        <View style={{ height: adminSpacing.xl }} />
      </ScrollView>

      {/* Warehouse Selector Modal */}
      <Modal
        visible={showWarehouseModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowWarehouseModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Assigned Warehouse</Text>
            <Text style={styles.modalSubtitle}>Choose the regional hub or sub-warehouse for this admin</Text>

            <View style={styles.modalList}>
              {warehouses.isLoading ? (
                <Text style={styles.noteText}>{t('adminAccount.warehouse.loading')}</Text>
              ) : warehouses.error !== null && warehouses.error !== undefined ? (
                <Text style={styles.errorText}>{t(adminErrorKey(warehouses.error))}</Text>
              ) : subWarehouses.length === 0 ? (
                <Text style={styles.noteText}>{t('adminAccount.warehouse.empty')}</Text>
              ) : (
                subWarehouses.map((opt) => (
                  <TouchableOpacity
                    key={opt.warehouseId}
                    style={[
                      styles.modalOptionRow,
                      warehouseId === opt.warehouseId && styles.modalOptionRowSelected,
                    ]}
                    onPress={() => {
                      setWarehouseId(opt.warehouseId);
                      setShowWarehouseModal(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        warehouseId === opt.warehouseId && styles.modalOptionTextSelected,
                      ]}
                    >
                      {opt.warehouseName}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </View>

            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setShowWarehouseModal(false)}
              activeOpacity={0.7}
            >
              <Text style={styles.modalCancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Created Credentials Modal: opens only from a real 201 */}
      <Modal
        visible={created !== null}
        transparent
        animationType="slide"
        onRequestClose={handleFinishCreate}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.successIconCircle}>
              <CheckCircleIcon color={adminColors.success.text} size={32} />
            </View>
            <Text style={styles.modalTitle}>Admin Account Created</Text>
            <Text style={styles.modalSubtitle}>
              {t('adminAccount.created.subtitle', { name: created?.fullName ?? '', role: created?.role ?? '' })}
            </Text>

            <View style={styles.credsCard}>
              <View style={styles.credRow}>
                <Text style={styles.credLabel}>Mobile / User ID</Text>
                <Text style={styles.credValue}>
                  {MOBILE_COUNTRY_CODE} {nationalDigits(created?.mobile ?? '')}
                </Text>
              </View>
              <View style={styles.credDivider} />
              <View style={styles.credRow}>
                <Text style={styles.credLabel}>{t('adminAccount.created.adminCode')}</Text>
                <Text style={[styles.credValue, { color: ADMIN_PALETTE.primaryOrange, fontWeight: '800' }]}>
                  {created?.adminCode ?? ''}
                </Text>
              </View>
            </View>

            <Text style={styles.credsNotice}>{t('adminAccount.created.notice')}</Text>
            <Text style={styles.credsNotice}>{t('adminAccount.created.directoryNote')}</Text>

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={handleFinishCreate}
              activeOpacity={0.85}
            >
              <Text style={styles.modalPrimaryBtnText}>Done & Return</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  contentContainer: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xxxl,
  },

  // Brand Header Bar
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm + 4,
    gap: adminSpacing.sm,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
  },
  screenTitle: {
    ...adminType.title,
    fontSize: 18,
    color: adminColors.onBrand,
  },
  screenSubtitle: {
    ...adminType.caption,
    color: adminColors.onBrand,
    opacity: 0.9,
    marginTop: 1,
  },
  directoryBtn: {
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.sm + 4,
    paddingVertical: adminSpacing.xs + 2,
    borderRadius: adminRadius.full,
    ...adminShadow.sm,
  },
  directoryBtnText: {
    ...adminType.caption,
    fontWeight: '700',
    color: adminColors.brandDeep,
  },

  // Rule Card
  ruleCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.brandSoft.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  ruleCardTitle: {
    ...adminType.rowTitle,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  ruleItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: adminSpacing.xs + 2,
  },
  ruleBadge: {
    width: 22,
    height: 22,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: adminSpacing.sm,
  },
  ruleBadgeText: {
    ...adminType.caption,
    fontWeight: '700',
    color: adminColors.brand,
  },
  ruleItemText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    flex: 1,
  },
  ruleItemBold: {
    fontWeight: '700',
    color: adminColors.ink,
  },

  // Form Card
  formCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.md,
    ...adminShadow.sm,
  },
  fieldGroup: {
    gap: adminSpacing.xs + 2,
  },
  fieldLabel: {
    ...adminType.rowTitle,
    fontSize: 13,
    color: adminColors.ink,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm + 4,
    height: ADMIN_BUTTON_HEIGHT,
  },
  inputIcon: {
    marginRight: adminSpacing.xs + 4,
  },
  countryCodePrefix: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginRight: adminSpacing.xs + 2,
  },
  input: {
    flex: 1,
    ...adminType.body,
    color: adminColors.ink,
    paddingVertical: 0,
  },

  // Role Segment Row
  roleSegmentRow: {
    flexDirection: 'row',
    gap: adminSpacing.xs + 2,
    marginTop: 2,
  },
  roleSegmentBtn: {
    flex: 1,
    height: 44,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  roleSegmentBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
    ...adminShadow.sm,
  },
  roleSegmentBtnDisabled: {
    backgroundColor: adminColors.canvas,
    opacity: 0.55,
  },
  roleSegmentText: {
    ...adminType.rowTitle,
    color: adminColors.muted,
  },
  roleSegmentTextActive: {
    color: adminColors.onBrand,
  },
  roleSegmentTextDisabled: {
    color: adminColors.placeholder,
  },
  roleHelperCaption: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 4,
  },

  // Select Input
  selectInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm + 6,
    height: ADMIN_BUTTON_HEIGHT,
  },
  selectInputDisabled: {
    backgroundColor: adminColors.canvas,
    opacity: 0.65,
  },
  selectInputText: {
    ...adminType.body,
    fontSize: 13.5,
    color: adminColors.ink,
    flex: 1,
    marginRight: adminSpacing.xs + 4,
  },
  selectInputTextDisabled: {
    color: adminColors.placeholder,
  },

  // Info Notice Box
  infoNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: adminColors.info.bg,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.sm + 4,
    borderWidth: 1,
    borderColor: adminColors.info.border,
  },
  infoNoticeIcon: {
    marginRight: adminSpacing.sm,
    marginTop: 1,
  },
  infoNoticeText: {
    ...adminType.caption,
    color: adminColors.info.text,
    flex: 1,
    fontWeight: '500',
  },

  // Action Buttons
  actionBlock: {
    marginTop: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  actionUnavailable: {
    opacity: 0.5,
  },
  noteText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  errorText: {
    ...adminType.rowMeta,
    color: adminColors.danger.text,
    fontWeight: '600',
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.lg,
    height: ADMIN_BUTTON_HEIGHT + 4,
    gap: adminSpacing.xs + 4,
    ...adminShadow.sm,
  },
  primaryButtonText: {
    ...adminType.rowTitle,
    fontSize: 15,
    color: adminColors.onBrand,
  },
  disableButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.danger.bg,
    borderRadius: adminRadius.lg,
    height: ADMIN_BUTTON_HEIGHT,
    borderWidth: 1,
    borderColor: adminColors.danger.border,
    gap: adminSpacing.xs + 4,
  },
  disableButtonText: {
    ...adminType.rowTitle,
    color: adminColors.danger.text,
  },
  enableButton: {
    backgroundColor: adminColors.success.bg,
    borderColor: adminColors.success.border,
  },
  enableButtonText: {
    color: adminColors.success.text,
  },

  // Modals
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  modalCard: {
    width: '100%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    ...adminShadow.lg,
  },
  modalTitle: {
    ...adminType.title,
    fontSize: 17,
    color: adminColors.brandDeep,
    marginBottom: 4,
    textAlign: 'center',
  },
  modalSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginBottom: adminSpacing.md,
    textAlign: 'center',
  },
  modalList: {
    gap: adminSpacing.xs + 4,
    marginBottom: adminSpacing.md,
  },
  modalOptionRow: {
    paddingVertical: adminSpacing.sm + 4,
    paddingHorizontal: adminSpacing.sm + 6,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  modalOptionRowSelected: {
    backgroundColor: adminColors.brandTint,
    borderColor: adminColors.brand,
  },
  modalOptionText: {
    ...adminType.body,
    fontSize: 13.5,
    fontWeight: '600',
    color: adminColors.ink,
  },
  modalOptionTextSelected: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  modalCancelBtn: {
    alignItems: 'center',
    paddingVertical: adminSpacing.sm,
  },
  modalCancelBtnText: {
    ...adminType.body,
    fontSize: 13.5,
    fontWeight: '600',
    color: adminColors.muted,
  },

  // Success Creds Modal
  successIconCircle: {
    width: 54,
    height: 54,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.success.bg,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: adminSpacing.sm + 4,
  },
  credsCard: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.sm + 6,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.sm + 6,
  },
  credRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  credLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    fontWeight: '600',
  },
  credValue: {
    ...adminType.body,
    fontSize: 13.5,
    fontWeight: '700',
    color: adminColors.ink,
  },
  credDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    marginVertical: adminSpacing.xs + 4,
  },
  credsNotice: {
    ...adminType.caption,
    color: adminColors.muted,
    textAlign: 'center',
    marginBottom: adminSpacing.md,
  },
  modalPrimaryBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.lg,
    height: ADMIN_BUTTON_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
});
