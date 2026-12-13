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
  createAdminAccount,
  disableAdminAccount,
  setFarmerAdminZones,
  type AdminAccountStatusDto,
  type FarmerAdminZonesDto,
} from '../../api/adminAccounts';
import { adminErrorKey } from '../../api/errors';
import { useAdminMutation } from '../../api/hooks';
import { ADMIN_ACCOUNTS_MODULE, adminKeys } from '../../api/queryKeys';
import { createSubAdmin } from '../../api/subAdmins';
import { useAdminZones } from '../../api/zonesHooks';
import { t, type TranslationKey } from '../../i18n';
import type { Can } from '../../permissions/can';
import { useWarehouseOptions } from '../warehouse/shared/useWarehouseOptions';
import { ADMIN_ACCOUNT_CODES, editZonesAllowed } from './admin-accounts/adminAccountsModel';
import {
  buildCreateRequest,
  defaultRoleKey,
  disableOffer,
  nationalDigits,
  roleLabelKey,
  roleOptions as buildRoleOptions,
  zoneEditPlan,
  zonePickerRows,
  type CreateRequest,
} from './admin-accounts/createAdminModel';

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
  /** Every role code the account holds (GET /admin/accounts `roles`). */
  roleCodes?: string[] | undefined;
  /** A Farmer Admin's bound zone ids (GET /admin/accounts `zones`), for the BR-113 zone editor. */
  zoneIds?: string[] | undefined;
}

export interface CreateAdminAccountScreenProps {
  initialData?: AdminAccountData | null | undefined;
  /**
   * The signed-in admin's permission check (/auth/me codes). Fail closed: with
   * none, every role and every write is unavailable. Which roles may be
   * created is decided by the `admin.*.create` codes, never by a role name here.
   */
  can?: Can | undefined;
  /**
   * BR-110: whether the signed-in admin may disable THIS account, computed by
   * the caller with adminAccountsModel.disableDecision (it needs the actor's id,
   * roles and GET /roles, which this screen does not load). Undefined hides the
   * action (fail closed).
   */
  canDisableTarget?: boolean | undefined;
  onBack?: (() => void) | undefined;
  /**
   * Fires only after the server accepted the write: a create (201) or a Farmer
   * Admin zone change (200). Never on a failed or unsent call.
   */
  onSuccess?: ((account: AdminAccountData) => void) | undefined;
  onViewDirectory?: (() => void) | undefined;
}

const DENY_ALL: Can = () => false;
const WAREHOUSE_LIST_CODE = 'warehouse.all.view';
/** The dialling prefix drawn beside the mobile field; the number is always sent as +91 E.164. */
const MOBILE_COUNTRY_CODE = '+91';

type SendableCreate = Exclude<CreateRequest, { kind: 'invalid' }>;

const INVALID_MESSAGE: Record<Extract<CreateRequest, { kind: 'invalid' }>['reason'], TranslationKey> = {
  name: 'adminAccount.validation.name',
  mobile: 'adminAccount.validation.mobile',
  zone: 'adminAccountCreate.validation.zone',
  warehouse: 'adminAccount.validation.warehouse',
};

interface CreatedAccount {
  userId: string;
  adminCode: string;
  fullName: string;
  role: AdminRoleType;
  mobile: string;
  warehouse: string | undefined;
}

/** A taken mobile / full warehouse (create) and the last Super Admin (disable) are both 409; say which. */
function conflictAwareErrorKey(error: unknown, conflictKey: TranslationKey): TranslationKey {
  if (error instanceof ApiError && error.problem.code === 'CONFLICT') return conflictKey;
  return adminErrorKey(error);
}

export function CreateAdminAccountScreen({
  initialData,
  can = DENY_ALL,
  canDisableTarget,
  onBack,
  onSuccess,
  onViewDirectory,
}: CreateAdminAccountScreenProps) {
  const isEditing = !!initialData?.id;

  const [fullName, setFullName] = useState(initialData?.fullName ?? '');
  const [mobile, setMobile] = useState(initialData?.mobile ?? '');
  const [pickedRole, setPickedRole] = useState<AdminRoleType | null>(null);
  const [warehouseId, setWarehouseId] = useState<string | undefined>(undefined);
  const [zoneId, setZoneId] = useState<string | undefined>(undefined);
  const [selectedZoneIds, setSelectedZoneIds] = useState<string[]>(initialData?.zoneIds ?? []);
  const [status, setStatus] = useState<'ACTIVE' | 'PENDING' | 'DISABLED'>(initialData?.status ?? 'ACTIVE');

  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [created, setCreated] = useState<CreatedAccount | null>(null);

  // Role availability comes from the caller's permission codes, not from a role name (BR-28).
  const roleOptions = buildRoleOptions(can);
  const allRolesGrantable = roleOptions.every((r) => r.allowed);
  const selectedRole: AdminRoleType = isEditing
    ? (initialData?.role ?? 'SW')
    : (pickedRole ?? defaultRoleKey(roleOptions) ?? 'SW');
  const selectedOption = roleOptions.find((o) => o.key === selectedRole)!;
  const zoneView = can(ADMIN_ACCOUNT_CODES.zoneView);
  // BR-112 rule 3: a Farmer Admin needs exactly one zone, read from GET /admin/zones (zone.view).
  const createSendable = !isEditing && selectedOption.allowed && selectedOption.blocked === null;

  // BR-113: the only edit route is PUT /admin/accounts/{id}/zones, for a Farmer Admin target.
  const zoneEditAllowed = isEditing && editZonesAllowed(can, { roles: initialData?.roleCodes ?? [] });
  const zonePickerWanted = isEditing ? zoneEditAllowed : selectedRole === 'FA' && selectedOption.allowed;
  const zones = useAdminZones({ enabled: zonePickerWanted && zoneView });
  const zoneRows = zonePickerRows(zones.zones ?? [], isEditing ? selectedZoneIds : []);
  const zoneSaveReady = zoneEditAllowed && zoneView;

  // Live sub-warehouses for the SW picker (GET /warehouses, warehouse.all.view). Only fetched when it can be used.
  const warehouses = useWarehouseOptions({
    enabled: !isEditing && selectedRole === 'SW' && can(WAREHOUSE_LIST_CODE),
    activeOnly: true,
  });
  const subWarehouses = warehouses.options.filter((o) => o.type === 'SUB');
  const warehouseName = isEditing
    ? initialData?.warehouse
    : subWarehouses.find((o) => o.warehouseId === warehouseId)?.warehouseName;

  // Every write refreshes the Staff & Admin Accounts module (directory, detail).
  const invalidates = [adminKeys.module(ADMIN_ACCOUNTS_MODULE)];

  const createMutation = useAdminMutation<SendableCreate, CreatedAccount>({
    invalidates,
    mutationFn: async (req) => {
      if (req.kind === 'subAdmin') {
        const res = await createSubAdmin(req.body);
        return { userId: res.userId, adminCode: res.adminCode, fullName: res.fullName, role: 'SW', mobile: req.body.mobile, warehouse: undefined };
      }
      const res = await createAdminAccount(req.body);
      return { userId: res.userId, adminCode: res.adminCode, fullName: res.fullName, role: selectedRole, mobile: req.body.mobile, warehouse: undefined };
    },
  });

  const disableMutation = useAdminMutation<string, AdminAccountStatusDto>({
    invalidates,
    mutationFn: (id) => disableAdminAccount(id),
  });

  const zonesMutation = useAdminMutation<{ id: string; zoneIds: string[] }, FarmerAdminZonesDto>({
    invalidates,
    mutationFn: ({ id, zoneIds }) => setFarmerAdminZones(id, zoneIds),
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
    if (roleKey !== 'FA') setZoneId(undefined);
  };

  const toggleZone = (id: string) => {
    if (isEditing) {
      zonesMutation.reset();
      setSelectedZoneIds((prev) => (prev.includes(id) ? prev.filter((z) => z !== id) : [...prev, id]));
    } else {
      setZoneId(id);
    }
  };

  const handleSaveZones = () => {
    const id = initialData?.id;
    if (!zoneSaveReady || zonesMutation.isPending || id === undefined) return;
    const plan = zoneEditPlan(initialData?.zoneIds ?? [], selectedZoneIds);
    if (plan === 'empty') {
      Alert.alert(t('adminAccount.validation.title'), t('adminAccountCreate.validation.zonesEmpty'));
      return;
    }
    if (plan === 'unchanged') {
      Alert.alert(t('adminAccountCreate.zones.unchangedTitle'), t('adminAccountCreate.zones.unchangedBody'));
      return;
    }
    zonesMutation.mutate(
      { id, zoneIds: plan.zoneIds },
      {
        // Only a real 200: the zones reported are the server's.
        onSuccess: (res) => {
          Alert.alert(
            t('adminAccountCreate.zones.doneTitle'),
            t('adminAccountCreate.zones.doneBody', { name: fullName, count: String(res.zoneIds.length) }),
          );
          // One navigation step only: the host's onSuccess already moves its
          // stack; calling onBack too popped a second entry (PR #206 review).
          if (initialData && onSuccess) onSuccess({ ...initialData, zoneIds: res.zoneIds });
          else onBack?.();
        },
      },
    );
  };

  const handleSave = () => {
    if (isEditing) {
      handleSaveZones();
      return;
    }
    if (!createSendable || createMutation.isPending) return;
    const req = buildCreateRequest({ role: selectedRole, fullName, mobile, zoneId, warehouseId });
    if (req.kind === 'invalid') {
      Alert.alert(t('adminAccount.validation.title'), t(INVALID_MESSAGE[req.reason]));
      return;
    }
    const sentWarehouse = warehouseName;
    createMutation.mutate(req, {
      // Only a real 201 gets here: the credentials modal is the success state.
      onSuccess: (res) => setCreated({ ...res, warehouse: sentWarehouse }),
    });
  };

  const handleFinishCreate = () => {
    const account = created;
    setCreated(null);
    if (account === null) return;
    // One navigation step only (see handleSaveZones).
    if (onSuccess === undefined) {
      onBack?.();
      return;
    }
    onSuccess({
      id: account.userId,
      fullName: account.fullName,
      mobile: nationalDigits(account.mobile),
      role: account.role,
      warehouse: account.warehouse,
      status: 'ACTIVE',
    });
  };

  const disable = disableOffer({ can, canDisableTarget, status });
  const handleDisable = () => {
    // Only DISABLE exists on the server; there is no re-enable route (BR-110).
    if (disable !== 'offer' || disableMutation.isPending) return;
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

  const savePending = isEditing ? zonesMutation.isPending : createMutation.isPending;
  const primaryDisabled = isEditing ? !zoneSaveReady || savePending : !createSendable || savePending;
  const saveError = isEditing ? zonesMutation.error : createMutation.error;

  const zoneSection = (() => {
    if (!zonePickerWanted) return null;
    if (!zoneView) {
      return (
        <Text style={styles.noteText}>
          {t(isEditing ? 'adminAccountCreate.zones.editNoPermission' : 'adminAccountCreate.zones.noPermission')}
        </Text>
      );
    }
    const isSelected = (id: string) => (isEditing ? selectedZoneIds.includes(id) : zoneId === id);
    return (
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>
          {t(isEditing ? 'adminAccountCreate.field.zonesEdit' : 'adminAccountCreate.field.zone')}
        </Text>
        <Text style={styles.roleHelperCaption}>
          {t(isEditing ? 'adminAccountCreate.zones.editHint' : 'adminAccountCreate.zones.hint')}
        </Text>
        {zones.isLoading ? (
          <Text style={styles.noteText}>{t('adminAccountCreate.zones.loading')}</Text>
        ) : zones.error !== null && zones.error !== undefined ? (
          <Text style={styles.errorText}>{t(adminErrorKey(zones.error))}</Text>
        ) : zoneRows.length === 0 ? (
          <Text style={styles.noteText}>{t('adminAccountCreate.zones.empty')}</Text>
        ) : (
          <View style={styles.zoneList}>
            {zoneRows.map((z) => {
              const selected = isSelected(z.id);
              return (
                <TouchableOpacity
                  key={z.id}
                  style={[styles.zoneRow, selected && styles.zoneRowSelected]}
                  onPress={() => toggleZone(z.id)}
                  activeOpacity={0.7}
                  accessibilityRole={isEditing ? 'checkbox' : 'radio'}
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[styles.zoneRowText, selected && styles.zoneRowTextSelected]}>
                    {z.isActive ? z.name : t('adminAccountCreate.zones.inactive', { name: z.name })}
                  </Text>
                  <Text style={styles.zoneRowCode}>{z.code}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    );
  })();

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
          accessibilityLabel={t('adminAccountCreate.back')}
        >
          <AdminBackChevronIcon color={adminColors.onBrand} size={20} />
        </TouchableOpacity>

        <View style={styles.headerTitleCol}>
          <Text style={styles.screenTitle} numberOfLines={1}>
            {t(isEditing ? 'adminAccountCreate.title.edit' : 'adminAccountCreate.title.create')}
          </Text>
          <Text style={styles.screenSubtitle} numberOfLines={1}>
            {t('adminAccountCreate.subtitle')}
          </Text>
        </View>

        {onViewDirectory ? (
          <TouchableOpacity
            style={styles.directoryBtn}
            onPress={onViewDirectory}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={styles.directoryBtnText}>{t('adminAccountCreate.directory')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Hierarchy Rule Card (BR-28) */}
        {!isEditing ? (
          <View style={styles.ruleCard}>
            <Text style={styles.ruleCardTitle}>{t('adminAccountCreate.rules.title')}</Text>
            {(['adminAccountCreate.rules.super', 'adminAccountCreate.rules.tohfa', 'adminAccountCreate.rules.main'] as const).map(
              (key, index) => (
                <View key={key} style={styles.ruleItemRow}>
                  <View style={styles.ruleBadge}>
                    <Text style={styles.ruleBadgeText}>{String(index + 1)}</Text>
                  </View>
                  <Text style={styles.ruleItemText}>{t(key)}</Text>
                </View>
              ),
            )}
          </View>
        ) : null}

        {/* Form Card */}
        <View style={styles.formCard}>
          {/* Full name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t('adminAccountCreate.field.name')}</Text>
            <View style={styles.inputContainer}>
              <View style={styles.inputIcon}>
                <UserIcon />
              </View>
              <TextInput
                style={styles.input}
                value={fullName}
                onChangeText={setFullName}
                placeholder={t('adminAccountCreate.field.namePlaceholder')}
                placeholderTextColor={adminColors.placeholder}
                autoCapitalize="words"
                editable={!isEditing}
              />
            </View>
          </View>

          {/* Mobile number */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t('adminAccountCreate.field.mobile')}</Text>
            <View style={styles.inputContainer}>
              <View style={styles.inputIcon}>
                <PhoneIcon />
              </View>
              <Text style={styles.countryCodePrefix}>{MOBILE_COUNTRY_CODE}</Text>
              <TextInput
                style={[styles.input, { paddingLeft: 4 }]}
                value={mobile}
                onChangeText={setMobile}
                placeholder={t(isEditing ? 'adminAccountCreate.field.mobileHidden' : 'adminAccountCreate.field.mobilePlaceholder')}
                placeholderTextColor={adminColors.placeholder}
                keyboardType="phone-pad"
                maxLength={14}
                editable={!isEditing}
              />
            </View>
          </View>

          {/* Assign role */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t('adminAccountCreate.field.role')}</Text>
            <View style={styles.roleSegmentRow}>
              {(isEditing ? roleOptions.filter((r) => r.key === selectedRole) : roleOptions).map((role) => {
                const isSelected = selectedRole === role.key;
                const isAllowed = !isEditing && role.allowed;

                return (
                  <TouchableOpacity
                    key={role.key}
                    style={[
                      styles.roleSegmentBtn,
                      isSelected && styles.roleSegmentBtnActive,
                      !isAllowed && !isSelected && styles.roleSegmentBtnDisabled,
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
                        !isAllowed && !isSelected && styles.roleSegmentTextDisabled,
                      ]}
                    >
                      {t(role.labelKey)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {!isEditing ? (
              <Text style={styles.roleHelperCaption}>
                {t(allRolesGrantable ? 'adminAccountCreate.roleHelper.all' : 'adminAccount.roleHelper.restricted')}
              </Text>
            ) : null}
            {!isEditing && selectedRole === 'MW' ? (
              <Text style={styles.noteText}>{t('adminAccountCreate.mw.note')}</Text>
            ) : null}
          </View>

          {/* Assigned sub-warehouse (SW only; BR-81) */}
          {selectedRole === 'SW' && (!isEditing || warehouseName !== undefined) ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('adminAccountCreate.field.warehouse')}</Text>
              <TouchableOpacity
                style={[styles.selectInputContainer, isEditing && styles.selectInputDisabled]}
                onPress={() => {
                  if (!isEditing) setShowWarehouseModal(true);
                }}
                activeOpacity={isEditing ? 1 : 0.7}
              >
                <Text style={[styles.selectInputText, isEditing && styles.selectInputTextDisabled]} numberOfLines={1}>
                  {warehouseName ?? t('adminAccount.warehouse.placeholder')}
                </Text>
                <ChevronDownIcon color={isEditing ? adminColors.placeholder : adminColors.muted} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Zone(s): one at create for a Farmer Admin (BR-112), the whole set when editing one (BR-113) */}
          {zoneSection}

          {/* Info Notice Box */}
          <View style={styles.infoNoticeBox}>
            <View style={styles.infoNoticeIcon}>
              <LockIcon />
            </View>
            <Text style={styles.infoNoticeText}>
              {t(isEditing ? 'adminAccountCreate.edit.readOnlyNote' : 'adminAccount.create.infoNotice')}
            </Text>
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
              accessibilityState={{ disabled: primaryDisabled, busy: savePending }}
            >
              <CheckCircleIcon size={19} />
              <Text style={styles.primaryButtonText}>
                {isEditing
                  ? t(savePending ? 'adminAccountCreate.action.saving' : 'adminAccountCreate.action.save')
                  : t(savePending ? 'adminAccount.create.saving' : 'adminAccountCreate.action.create')}
              </Text>
            </TouchableOpacity>
            {isEditing && zoneEditAllowed ? (
              <Text style={styles.noteText}>{t('adminAccountCreate.edit.zonesOnlyNote')}</Text>
            ) : null}
            {saveError !== null ? (
              <Text style={styles.errorText}>{t(conflictAwareErrorKey(saveError, 'adminAccount.error.conflict'))}</Text>
            ) : null}

            {isEditing && disable === 'offer' ? (
              <TouchableOpacity
                style={[styles.disableButton, disableMutation.isPending && styles.actionUnavailable]}
                onPress={handleDisable}
                disabled={disableMutation.isPending}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ disabled: disableMutation.isPending, busy: disableMutation.isPending }}
              >
                <BanIcon color={ADMIN_PALETTE.dangerText} />
                <Text style={styles.disableButtonText}>
                  {t(disableMutation.isPending ? 'adminAccount.disable.saving' : 'adminAccountCreate.action.disable')}
                </Text>
              </TouchableOpacity>
            ) : null}
            {/* BR-110: there is no re-enable route, so a disabled account gets a note, never an action. */}
            {isEditing && disable === 'alreadyDisabled' ? (
              <Text style={styles.noteText}>{t('adminAccount.reactivate.unavailable')}</Text>
            ) : null}
            {isEditing && disable === 'notAllowed' ? (
              <Text style={styles.noteText}>{t('adminAccountCreate.disable.notAllowed')}</Text>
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
            <Text style={styles.modalTitle}>{t('adminAccountCreate.warehouseModal.title')}</Text>
            <Text style={styles.modalSubtitle}>{t('adminAccountCreate.warehouseModal.subtitle')}</Text>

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
              <Text style={styles.modalCancelBtnText}>{t('adminAccountCreate.warehouseModal.cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Created Modal: opens only from a real 201. BR-112: no credential exists, so none is shown. */}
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
            <Text style={styles.modalTitle}>{t('adminAccountCreate.created.title')}</Text>
            <Text style={styles.modalSubtitle}>
              {t('adminAccount.created.subtitle', {
                name: created?.fullName ?? '',
                role: created !== null ? t(roleLabelKey(created.role)) : '',
              })}
            </Text>

            <View style={styles.credsCard}>
              <View style={styles.credRow}>
                <Text style={styles.credLabel}>{t('adminAccountCreate.created.mobile')}</Text>
                <Text style={styles.credValue}>
                  {MOBILE_COUNTRY_CODE} {nationalDigits(created?.mobile ?? '')}
                </Text>
              </View>
              <View style={styles.credDivider} />
              <View style={styles.credRow}>
                <Text style={styles.credLabel}>{t('adminAccount.created.adminCode')}</Text>
                <Text style={[styles.credValue, styles.credValueCode]}>{created?.adminCode ?? ''}</Text>
              </View>
            </View>

            <Text style={styles.credsNotice}>{t('adminAccount.created.notice')}</Text>
            <Text style={styles.credsNotice}>{t('adminAccountCreate.created.activeNote')}</Text>

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={handleFinishCreate}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.modalPrimaryBtnText}>{t('adminAccountCreate.created.done')}</Text>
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
  // Wraps: five translated role names do not fit one row.
  roleSegmentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.xs + 2,
    marginTop: 2,
  },
  roleSegmentBtn: {
    paddingHorizontal: adminSpacing.sm + 4,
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

  // Zone picker (BR-112 create: one; BR-113 edit: the whole set)
  zoneList: {
    gap: adminSpacing.xs + 2,
  },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.sm + 4,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  zoneRowSelected: {
    backgroundColor: adminColors.brandTint,
    borderColor: adminColors.brand,
  },
  zoneRowText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
    flex: 1,
  },
  zoneRowTextSelected: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  zoneRowCode: {
    ...adminType.caption,
    color: adminColors.muted,
    marginLeft: adminSpacing.sm,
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
  credValueCode: {
    color: adminColors.brand,
    fontWeight: '800',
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
