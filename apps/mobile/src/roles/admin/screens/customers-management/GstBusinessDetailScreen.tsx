/**
 * GstBusinessDetailScreen: "GST & Business Details" (owner design 2026-12-16,
 * frame "M12-574a Edit GST & Business Details", BR-323).
 *
 * Reads `GET /admin/customers/{id}` (`customer.detail.view`): a summary card
 * (name, code, type, Recorded / Incomplete, missing items, invoices issued,
 * last updated) and a full-page form. The form is editable only for a caller
 * with BOTH `customer.profile.edit` and `customer.gst_details.manage`, read-only
 * otherwise; the server enforces the same split (BR-323 rule 6).
 *
 * Save sends `PATCH /admin/customers/{id}` with ONLY the changed fields
 * (gstBusinessLogic.buildPatchBody); a 422 is mapped back onto the fields.
 * GST is recorded, not verified: there is no verified toggle, and the GST
 * registration status / verification reference are fixed read-only text.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type KeyboardTypeOptions } from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ApiError } from '../../../../shell/api/client';
import { getCustomer, updateCustomer, type AdminCustomerDetailDto, type UpdateAdminCustomerBody } from '../../api/customers';
import { adminErrorKey } from '../../api/errors';
import { useAdminMutation, useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { InfoCircleIcon, LockIcon } from '../../components/AdminIcons';
import { t, type TranslationKey } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors } from '../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { BackArrowWhiteIcon, PencilIcon } from './customersManagementIcons';
import { customersManagementStyles as styles } from './customersManagementStyles';
import {
  GST_DETAIL_PERMISSION,
  GST_EDIT_PERMISSION,
  GST_MANAGE_PERMISSION,
  GST_REQUIRED_FIELDS,
  buildPatchBody,
  canSave,
  customerTypeLabel,
  fieldErrorsFromServer,
  formFromDetail,
  invoicesText,
  isBusinessCustomer,
  lastUpdatedText,
  missingText,
  recordStatusOf,
  statusText,
  validateGstForm,
  type GstFormErrors,
  type GstFormField,
  type GstFormValues,
} from './gstBusinessLogic';

const GRADIENT_ID = 'gstBizDetailGrad';
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
const MODULE = 'customersManagement';

export interface GstBusinessDetailScreenProps {
  can: Can | undefined;
  customerId: string;
  onBack: () => void;
}

interface UpdateVars {
  body: UpdateAdminCustomerBody;
}

/** Per-field input options; labels are `gstBusiness.field.<field>`. */
const FIELD_INPUT: Partial<Record<GstFormField, { keyboardType?: KeyboardTypeOptions; autoCapitalize?: 'none' | 'characters' | 'words'; maxLength?: number; placeholder?: TranslationKey; multiline?: boolean }>> = {
  businessType: { placeholder: 'gstBusiness.field.businessTypePlaceholder' },
  businessPhone: { keyboardType: 'phone-pad', maxLength: 20 },
  businessEmail: { keyboardType: 'email-address', autoCapitalize: 'none' },
  gstin: { autoCapitalize: 'characters', maxLength: 15, placeholder: 'gstBusiness.field.gstinPlaceholder' },
  gstRegisteredAddress: { multiline: true },
  billingPincode: { keyboardType: 'number-pad', maxLength: 6 },
};

/** Fields the server leaves out for a masked (own-scope) actor (BR-92). */
const PERSONAL_FIELDS: readonly GstFormField[] = [
  'businessPhone',
  'businessEmail',
  'billingLine1',
  'billingLine2',
  'billingCity',
  'billingState',
  'billingPincode',
];

function SummaryRow({ label, value, danger, last }: { label: string; value: React.ReactNode; danger?: boolean; last?: boolean }) {
  return (
    <View style={[styles.detailRow, last === true && styles.detailRowLast]}>
      <Text style={styles.detailLabel}>{label}</Text>
      {typeof value === 'string' ? (
        <Text style={[styles.detailValue, danger === true && styles.detailValueDanger]}>{value}</Text>
      ) : (
        value
      )}
    </View>
  );
}

export function GstBusinessDetailScreen({ can, customerId, onBack }: GstBusinessDetailScreenProps) {
  const canView = can?.(GST_DETAIL_PERMISSION) === true;
  const canManageGst = can?.(GST_MANAGE_PERMISSION) === true;
  const editable = can?.(GST_EDIT_PERMISSION) === true && canManageGst;

  const query = useAdminQuery<AdminCustomerDetailDto>(
    adminKeys.scoped(MODULE, undefined, { resource: 'gstBusinessDetail', customerId }),
    (signal) => getCustomer(customerId, signal),
    { enabled: canView },
  );

  const [detail, setDetail] = useState<AdminCustomerDetailDto | undefined>(undefined);
  const [initial, setInitial] = useState<GstFormValues | undefined>(undefined);
  const [values, setValues] = useState<GstFormValues | undefined>(undefined);
  const [errors, setErrors] = useState<GstFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const firstInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  // The form starts from the server's record; a refetch does not overwrite edits in progress.
  useEffect(() => {
    if (query.data === undefined || initial !== undefined) return;
    const start = formFromDetail(query.data);
    setDetail(query.data);
    setInitial(start);
    setValues(start);
  }, [query.data, initial]);

  const mutation = useAdminMutation<UpdateVars, AdminCustomerDetailDto>({
    mutationFn: ({ body }) => updateCustomer(customerId, body),
    invalidates: [adminKeys.module(MODULE), ['admin', 'customersDirectory'], adminKeys.module('customers')],
  });

  const options = useMemo(() => ({ canManageGst }), [canManageGst]);
  const saveEnabled = editable && initial !== undefined && values !== undefined && !mutation.isPending && canSave(initial, values, options);

  const setField = (field: GstFormField) => (text: string) => {
    setValues((prev) => (prev === undefined ? prev : { ...prev, [field]: text }));
    setErrors((prev) => {
      if (prev[field] === undefined) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setSaved(false);
  };

  const handleSave = () => {
    if (initial === undefined || values === undefined || mutation.isPending) return;
    const clientErrors = validateGstForm(values);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;
    const body = buildPatchBody(initial, values, options);
    if (Object.keys(body).length === 0) return;
    setFormError(null);
    mutation.mutate(
      { body },
      {
        onSuccess: (updated) => {
          const next = formFromDetail(updated);
          setDetail(updated);
          setInitial(next);
          setValues(next);
          setErrors({});
          setSaved(true);
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 422) {
            const mapped = fieldErrorsFromServer(err.fieldErrors);
            setErrors(mapped.fields);
            setFormError(mapped.other[0] ?? (Object.keys(mapped.fields).length === 0 ? err.detail ?? t(adminErrorKey(err)) : null));
            return;
          }
          setFormError(t(adminErrorKey(err)));
        },
      },
    );
  };

  const masked = detail?.piiMasked === true;

  const renderField = (field: GstFormField) => {
    if (values === undefined) return null;
    const label = t(`gstBusiness.field.${field}` as TranslationKey);
    const required = GST_REQUIRED_FIELDS.includes(field);
    const hiddenForRole = masked && PERSONAL_FIELDS.includes(field);
    const fieldEditable = editable && !hiddenForRole;
    const opts = FIELD_INPUT[field] ?? {};
    const error = errors[field];
    return (
      <View key={field}>
        <Text style={styles.fieldLabel}>{required ? t('gstBusiness.field.required', { label }) : label}</Text>
        <TextInput
          ref={field === 'businessName' ? firstInput : undefined}
          style={[styles.input, error !== undefined && styles.inputError, !fieldEditable && styles.inputReadOnly]}
          value={values[field]}
          onChangeText={setField(field)}
          editable={fieldEditable}
          placeholder={opts.placeholder === undefined ? undefined : t(opts.placeholder)}
          placeholderTextColor={adminColors.placeholder}
          {...(opts.keyboardType === undefined ? {} : { keyboardType: opts.keyboardType })}
          {...(opts.autoCapitalize === undefined ? {} : { autoCapitalize: opts.autoCapitalize })}
          {...(opts.maxLength === undefined ? {} : { maxLength: opts.maxLength })}
          {...(opts.multiline === true ? { multiline: true } : {})}
          accessibilityLabel={label}
          testID={`gstBusinessDetail.input.${field}`}
        />
        {field === 'gstin' ? <Text style={styles.helperText}>{t('gstBusiness.field.gstinHelper')}</Text> : null}
        {error !== undefined ? (
          <Text style={styles.fieldErrorText} testID={`gstBusinessDetail.error.${field}`}>
            {error}
          </Text>
        ) : null}
      </View>
    );
  };

  const renderReadOnly = (labelKey: TranslationKey, valueKey: TranslationKey, icon: React.ReactNode, testID: string) => (
    <View>
      <Text style={styles.fieldLabel}>{t(labelKey)}</Text>
      <View style={styles.readOnlyField} testID={testID}>
        <Text style={styles.readOnlyText}>{t(valueKey)}</Text>
        {icon}
      </View>
    </View>
  );

  const status = detail === undefined ? undefined : recordStatusOf(detail);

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
              accessibilityLabel={t('gstBusiness.details.backA11y')}
              testID="gstBusinessDetail.back"
            >
              <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
            <Text style={styles.headerTitle} accessibilityRole="header">
              {t('gstBusiness.details.title')}
            </Text>
          </View>
          {editable ? (
            <TouchableOpacity
              style={styles.circularHeaderBtn}
              onPress={() => firstInput.current?.focus()}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('gstBusiness.details.editA11y')}
              testID="gstBusinessDetail.edit"
            >
              <PencilIcon size={18} color={adminColors.onBrand} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {!canView ? (
        <AdminEmptyState title={t('gstBusiness.notAvailable.title')} subtitle={t('gstBusiness.notAvailable.subtitle')} />
      ) : query.isLoading ? (
        <AdminLoadingState />
      ) : query.error !== null && query.error !== undefined ? (
        <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : detail === undefined || values === undefined || status === undefined ? (
        <AdminLoadingState />
      ) : (
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.detailsCard} testID="gstBusinessDetail.summary">
            <SummaryRow label={t('gstBusiness.details.row.customerName')} value={detail.name} />
            <SummaryRow label={t('gstBusiness.details.row.customerId')} value={detail.customerCode} />
            <SummaryRow label={t('gstBusiness.details.row.customerType')} value={customerTypeLabel(detail.customerType)} />
            <SummaryRow
              label={t('gstBusiness.details.row.recordStatus')}
              value={
                <View style={status === 'INCOMPLETE' ? styles.badgeIncomplete : styles.badgeRecorded}>
                  <Text style={status === 'INCOMPLETE' ? styles.badgeIncompleteText : styles.badgeRecordedText}>
                    {statusText(status)}
                  </Text>
                </View>
              }
            />
            <SummaryRow
              label={t('gstBusiness.details.row.missing')}
              value={missingText(detail.missingRequired)}
              danger={(detail.missingRequired ?? []).length > 0}
            />
            <SummaryRow label={t('gstBusiness.details.row.invoices')} value={invoicesText(detail.invoicesIssued)} />
            <SummaryRow
              label={t('gstBusiness.details.row.lastUpdated')}
              value={lastUpdatedText(detail.updatedAt ?? detail.createdAt)}
              last
            />
          </View>

          {!isBusinessCustomer(detail) ? <Text style={styles.noteText}>{t('gstBusiness.notBusiness')}</Text> : null}
          {!editable ? <Text style={styles.noteText}>{t('gstBusiness.readOnlyNote')}</Text> : null}
          {masked ? <Text style={styles.noteText}>{t('gstBusiness.hiddenNote')}</Text> : null}

          <Text style={styles.formSectionTitle}>{t('gstBusiness.section.identity')}</Text>
          <View style={styles.formCard}>
            {(['businessName', 'businessType', 'contactPerson', 'businessPhone', 'businessEmail'] as const).map(renderField)}
          </View>

          <Text style={styles.formSectionTitle}>{t('gstBusiness.section.gst')}</Text>
          <View style={styles.formCard}>
            {(['gstin', 'registeredBusinessName', 'gstRegisteredAddress'] as const).map(renderField)}
            {renderReadOnly(
              'gstBusiness.field.gstStatus',
              'gstBusiness.field.gstStatusValue',
              <InfoCircleIcon size={18} color={adminColors.muted} />,
              'gstBusinessDetail.gstStatus',
            )}
            {renderReadOnly(
              'gstBusiness.field.verificationRef',
              'gstBusiness.field.verificationRefValue',
              <LockIcon size={16} color={adminColors.muted} />,
              'gstBusinessDetail.verificationRef',
            )}
          </View>

          <Text style={styles.formSectionTitle}>{t('gstBusiness.section.billing')}</Text>
          <View style={styles.formCard}>
            {(['billingLine1', 'billingLine2', 'billingCity', 'billingState', 'billingPincode'] as const).map(renderField)}
            {renderReadOnly('gstBusiness.field.country', 'gstBusiness.field.countryValue', <LockIcon size={16} color={adminColors.muted} />, 'gstBusinessDetail.country')}
          </View>

          {formError !== null ? <Text style={styles.fieldErrorText}>{formError}</Text> : null}

          {editable ? (
            <TouchableOpacity
              style={[styles.saveBtn, !saveEnabled && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={!saveEnabled}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ disabled: !saveEnabled }}
              testID="gstBusinessDetail.save"
            >
              <Text style={styles.saveBtnText}>{mutation.isPending ? t('gstBusiness.saving') : t('gstBusiness.save')}</Text>
            </TouchableOpacity>
          ) : null}

          {saved ? (
            <View style={styles.notice} accessibilityLiveRegion="polite" testID="gstBusinessDetail.saved">
              <Text style={styles.noticeText}>{t('gstBusiness.saved')}</Text>
            </View>
          ) : null}

          <View style={styles.bottomSpacer} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
