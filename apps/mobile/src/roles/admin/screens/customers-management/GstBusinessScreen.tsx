/**
 * GstBusinessScreen: GST & Business details management for B2B and HORECA
 * customers, opened from the Customers Management hub's "GST & Business" quick
 * action.
 *
 * Reads `GET /admin/customers` (`customer.list.view`) and updates business
 * name, business type, GSTIN, and GST verification via
 * `PATCH /admin/customers/{id}` (`customer.profile.edit` +
 * `customer.gst_details.manage`).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ApiError } from '../../../../shell/api/client';
import {
  listCustomers,
  updateCustomer,
  type AdminCustomerDetailDto,
  type AdminCustomerListItemDto,
  type CustomerListPage,
  type UpdateAdminCustomerBody,
} from '../../api/customers';
import { adminErrorKey } from '../../api/errors';
import { useAdminMutation, useCursorList } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import { LinkButton } from '../warehouse/customers/CustomersParts';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { BackArrowWhiteIcon, SearchIcon } from './customersManagementIcons';
import { customersManagementStyles as styles } from './customersManagementStyles';
import {
  filterGstBusinessCustomers,
  hasCompleteBusinessDetails,
  isBusinessCustomer,
  isValidGstin,
  normalizeGstinInput,
  type GstFilter,
} from './gstBusinessLogic';

const GRADIENT_ID = 'gstBizGrad';
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
const SEARCH_DEBOUNCE_MS = 300;
const CUSTOMER_LIST_PERMISSION = 'customer.list.view';
const CUSTOMER_EDIT_PERMISSION = 'customer.profile.edit';
const CUSTOMER_GST_PERMISSION = 'customer.gst_details.manage';

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export interface GstBusinessScreenProps {
  can: Can | undefined;
  onBack: () => void;
  onSelectCustomer: (customer: { id: string; name: string }) => void;
}

interface UpdateVars {
  customerId: string;
  body: UpdateAdminCustomerBody;
}

export function GstBusinessScreen({ can, onBack, onSelectCustomer }: GstBusinessScreenProps) {
  const canView = can?.(CUSTOMER_LIST_PERMISSION) === true;
  const canEdit = can?.(CUSTOMER_EDIT_PERMISSION) === true;
  const canManageGst = can?.(CUSTOMER_GST_PERMISSION) === true;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GstFilter>('All');
  const debouncedSearch = useDebounced(search, SEARCH_DEBOUNCE_MS);

  const [editing, setEditing] = useState<AdminCustomerListItemDto | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [gstin, setGstin] = useState('');
  const [gstVerified, setGstVerified] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const mapFn = useCallback((dto: AdminCustomerListItemDto) => dto, []);
  const list = useCursorList<AdminCustomerListItemDto, AdminCustomerListItemDto, CustomerListPage>(
    adminKeys.scoped('customersManagement', undefined, { resource: 'gstBusiness', q: debouncedSearch || null }),
    (cursor, signal) => listCustomers({ q: debouncedSearch || undefined, cursor, limit: 100 }, signal),
    mapFn,
    { enabled: canView },
  );

  const mutation = useAdminMutation<UpdateVars, AdminCustomerDetailDto>({
    mutationFn: ({ customerId, body }) => updateCustomer(customerId, body),
    invalidates: [
      adminKeys.module('customersManagement'),
      ['admin', 'customersDirectory'],
      adminKeys.module('customers'),
    ],
  });

  const businessItems = useMemo(() => list.items.filter(isBusinessCustomer), [list.items]);
  const verifiedCount = useMemo(
    () => businessItems.filter(hasCompleteBusinessDetails).length,
    [businessItems],
  );
  const pendingCount = businessItems.length - verifiedCount;
  const filtered = useMemo(() => filterGstBusinessCustomers(list.items, filter), [list.items, filter]);

  const openEditor = (item: AdminCustomerListItemDto) => {
    setEditing(item);
    setBusinessName(item.businessName ?? '');
    setBusinessType(item.businessType ?? '');
    setGstin(item.gstin ?? '');
    setGstVerified(item.gstVerified === true);
    setFormError(null);
  };

  const closeEditor = () => {
    if (mutation.isPending) return;
    setEditing(null);
    setFormError(null);
  };

  const handleGstinChange = (text: string) => {
    const upper = text.toUpperCase();
    setGstin(upper);
    if (upper.trim() === '') {
      setGstVerified(false);
    }
  };

  const handleSave = () => {
    if (!editing || mutation.isPending) return;
    const trimmedName = businessName.trim();
    if (trimmedName === '') {
      setFormError(t('gstBusiness.validation.businessName'));
      return;
    }

    const normalizedGstin = normalizeGstinInput(gstin);
    if (normalizedGstin !== null && !isValidGstin(normalizedGstin)) {
      setFormError(t('gstBusiness.validation.gstin'));
      return;
    }

    const body: UpdateAdminCustomerBody = {
      businessName: trimmedName,
      businessType: businessType.trim() === '' ? null : businessType.trim(),
      ...(canManageGst
        ? {
            gstin: normalizedGstin,
            gstVerified: normalizedGstin !== null && gstVerified,
          }
        : {}),
    };

    setFormError(null);
    mutation.mutate(
      { customerId: editing.id, body },
      {
        onSuccess: () => {
          setEditing(null);
          setFormError(null);
        },
        onError: (err) => {
          if (err instanceof ApiError) {
            setFormError(err.detail || t(adminErrorKey(err)));
          } else {
            setFormError(t(adminErrorKey(err)));
          }
        },
      },
    );
  };

  return (
    <SafeAreaView style={styles.rootContainer}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <Svg height="100%" width="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={adminColors.brand} />
              <Stop offset="1" stopColor={adminColors.brand} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${GRADIENT_ID})`} />
        </Svg>

        <View style={styles.headerTopRow}>
          <View style={styles.headerTitleWithIconRow}>
            <TouchableOpacity
              onPress={onBack}
              activeOpacity={0.7}
              hitSlop={HIT_SLOP}
              style={styles.headerBackBtn}
              accessibilityRole="button"
              accessibilityLabel={t('gstBusiness.backA11y')}
              testID="gstBusiness.back"
            >
              <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
            <Text style={styles.headerTitle} accessibilityRole="header">
              {t('gstBusiness.title')}
            </Text>
          </View>
        </View>
      </View>

      {!canView ? (
        <AdminEmptyState
          title={t('gstBusiness.notAvailable.title')}
          subtitle={t('gstBusiness.notAvailable.subtitle')}
        />
      ) : (
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.searchBox}>
            <SearchIcon size={18} color={adminColors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('gstBusiness.searchPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              testID="gstBusiness.search"
            />
          </View>

          <View style={localStyles.filterRow}>
            {(
              [
                { key: 'All', label: t('gstBusiness.filter.all', { count: String(businessItems.length) }) },
                { key: 'Pending', label: t('gstBusiness.filter.pending', { count: String(pendingCount) }) },
                { key: 'Verified', label: t('gstBusiness.filter.verified', { count: String(verifiedCount) }) },
              ] as const
            ).map((chip) => {
              const selected = filter === chip.key;
              return (
                <TouchableOpacity
                  key={chip.key}
                  style={[styles.filterChip, selected && styles.filterChipActive]}
                  onPress={() => setFilter(chip.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  testID={`gstBusiness.filter.${chip.key}`}
                >
                  <Text style={[styles.filterChipText, selected && styles.filterChipTextActive]}>{chip.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.directoryCountText}>
            {list.isLoading
              ? t('customersDirectory.loading')
              : t('gstBusiness.count', { count: String(filtered.length) })}
          </Text>

          {list.isLoading ? (
            <AdminLoadingState />
          ) : list.error !== null && list.error !== undefined ? (
            <AdminErrorState error={list.error} onRetry={list.refresh} />
          ) : filtered.length === 0 ? (
            <AdminEmptyState title={t('gstBusiness.empty.title')} subtitle={t('gstBusiness.empty.subtitle')} />
          ) : (
            <>
              {filtered.map((item) => {
                const verified = hasCompleteBusinessDetails(item);
                const title =
                  item.businessName && item.businessName.trim() !== ''
                    ? item.businessName
                    : t('gstBusiness.businessNameMissing');
                const typeText =
                  item.customerType === 'HORECA' ? t('gstBusiness.type.HORECA') : t('gstBusiness.type.B2B');

                return (
                  <View key={item.id} style={styles.customerCard} testID={`gstBusiness.card.${item.id}`}>
                    <View style={styles.cardTopRow}>
                      <Text style={styles.customerCardTitle}>
                        {title} · {item.customerCode}
                      </Text>
                      <View style={verified ? localStyles.badgeVerified : localStyles.badgePending}>
                        <Text style={verified ? localStyles.badgeVerifiedText : localStyles.badgePendingText}>
                          {verified ? t('gstBusiness.badge.verified') : t('gstBusiness.badge.pending')}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.customerCardMetaLine1}>
                      {typeText}
                      {item.businessType ? ` · ${item.businessType}` : ''}
                    </Text>

                    <Text style={styles.customerCardMetaLine2}>
                      {t('gstBusiness.contactLine', { name: item.name, mobile: item.mobileMasked })}
                    </Text>

                    <Text style={localStyles.gstinText}>
                      {item.gstin
                        ? t('gstBusiness.gstinLabel', { gstin: item.gstin })
                        : t('gstBusiness.gstinMissing')}
                    </Text>

                    <View style={localStyles.actionsRow}>
                      {canEdit ? (
                        <TouchableOpacity
                          style={localStyles.primaryActionBtn}
                          onPress={() => openEditor(item)}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          testID={`gstBusiness.edit.${item.id}`}
                        >
                          <Text style={localStyles.primaryActionText}>{t('gstBusiness.action.edit')}</Text>
                        </TouchableOpacity>
                      ) : null}

                      <TouchableOpacity
                        style={localStyles.secondaryActionBtn}
                        onPress={() => onSelectCustomer({ id: item.id, name: item.name })}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        testID={`gstBusiness.details.${item.id}`}
                      >
                        <Text style={localStyles.secondaryActionText}>{t('gstBusiness.action.details')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {list.hasMore && list.loadMore ? (
                <LinkButton label={t('customers.loadMore')} onPress={list.loadMore} />
              ) : null}
            </>
          )}

          <View style={styles.bottomSpacer} />
        </ScrollView>
      )}

      <Modal visible={editing !== null} transparent animationType="fade" onRequestClose={closeEditor}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={closeEditor}>
          <TouchableOpacity style={styles.modalCard} activeOpacity={1} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>{t('gstBusiness.modal.title')}</Text>
            {editing ? (
              <Text style={localStyles.modalSubtitle}>
                {t('gstBusiness.modal.subtitle', { code: editing.customerCode, name: editing.name })}
              </Text>
            ) : null}

            <Text style={localStyles.fieldLabel}>{t('gstBusiness.field.businessName')}</Text>
            <TextInput
              style={localStyles.input}
              value={businessName}
              onChangeText={setBusinessName}
              placeholder={t('gstBusiness.field.businessNamePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              testID="gstBusiness.input.businessName"
            />

            <Text style={localStyles.fieldLabel}>{t('gstBusiness.field.businessType')}</Text>
            <TextInput
              style={localStyles.input}
              value={businessType}
              onChangeText={setBusinessType}
              placeholder={t('gstBusiness.field.businessTypePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              testID="gstBusiness.input.businessType"
            />

            {canManageGst ? (
              <>
                <Text style={localStyles.fieldLabel}>{t('gstBusiness.field.gstin')}</Text>
                <TextInput
                  style={localStyles.input}
                  value={gstin}
                  onChangeText={handleGstinChange}
                  placeholder={t('gstBusiness.field.gstinPlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  autoCapitalize="characters"
                  maxLength={15}
                  testID="gstBusiness.input.gstin"
                />

                <TouchableOpacity
                  style={localStyles.toggleRow}
                  onPress={() => {
                    if (gstin.trim() !== '') setGstVerified((v) => !v);
                  }}
                  activeOpacity={0.75}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: gstVerified, disabled: gstin.trim() === '' }}
                  testID="gstBusiness.toggle.verified"
                >
                  <View style={[localStyles.checkbox, gstVerified && localStyles.checkboxChecked]}>
                    {gstVerified ? <View style={localStyles.checkboxDot} /> : null}
                  </View>
                  <View style={localStyles.toggleTextCol}>
                    <Text style={localStyles.toggleTitle}>{t('gstBusiness.field.gstVerified')}</Text>
                    <Text style={localStyles.toggleHint}>{t('gstBusiness.field.gstVerifiedHint')}</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : null}

            {formError ? <Text style={localStyles.errorText}>{formError}</Text> : null}

            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={styles.modalResetBtn}
                onPress={closeEditor}
                disabled={mutation.isPending}
                accessibilityRole="button"
              >
                <Text style={styles.modalResetBtnText}>{t('gstBusiness.modal.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalApplyBtn}
                onPress={handleSave}
                disabled={mutation.isPending}
                accessibilityRole="button"
                testID="gstBusiness.modal.save"
              >
                <Text style={styles.modalApplyBtnText}>
                  {mutation.isPending ? t('gstBusiness.modal.saving') : t('gstBusiness.modal.save')}
                </Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.md,
  },
  badgeVerified: {
    backgroundColor: adminColors.success.bg,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs - 1,
    borderRadius: adminRadius.md,
  },
  badgeVerifiedText: {
    ...adminType.caption,
    color: adminColors.success.text,
  },
  badgePending: {
    backgroundColor: adminColors.warning.bg,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.xs - 1,
    borderRadius: adminRadius.md,
  },
  badgePendingText: {
    ...adminType.caption,
    color: adminColors.warning.text,
  },
  gstinText: {
    ...adminType.rowMeta,
    color: adminColors.ink,
    fontWeight: '600',
    marginTop: adminSpacing.xsSm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.md,
  },
  primaryActionBtn: {
    flex: 1,
    backgroundColor: adminColors.brand,
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    borderRadius: adminRadius.md,
    alignItems: 'center',
  },
  primaryActionText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  secondaryActionBtn: {
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    borderRadius: adminRadius.md,
    alignItems: 'center',
  },
  secondaryActionText: {
    ...adminType.caption,
    color: adminColors.ink,
    fontWeight: '600',
  },
  modalSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginBottom: adminSpacing.smMd,
  },
  fieldLabel: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: adminSpacing.smMd,
    marginBottom: adminSpacing.xs,
  },
  input: {
    ...adminType.body,
    backgroundColor: adminColors.canvas,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    color: adminColors.ink,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.smMd,
    marginTop: adminSpacing.md,
  },
  checkbox: {
    width: adminSpacing.xl - adminSpacing.xs,
    height: adminSpacing.xl - adminSpacing.xs,
    borderRadius: adminRadius.xs,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: adminColors.brand,
    backgroundColor: adminColors.brand,
  },
  checkboxDot: {
    width: adminSpacing.sm,
    height: adminSpacing.sm,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.onBrand,
  },
  toggleTextCol: {
    flex: 1,
  },
  toggleTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    fontWeight: '600',
  },
  toggleHint: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  errorText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    marginTop: adminSpacing.smMd,
  },
});
