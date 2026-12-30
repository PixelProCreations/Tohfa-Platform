/**
 * Create account: one form for a person who works for TOHFA, with or without
 * a login.
 *
 *   Application login       POST /admin/accounts (SUPER_ADMIN, TOHFA_ADMIN, FARMER_ADMIN,
 *                           MAIN_WH_ADMIN; admin.<role>.create) or POST /admin/sub-warehouse-admins
 *                           (admin.sub_wh_admin.create, needs a warehouse)
 *   No application access   POST /admin/warehouse-staff (admin.staff.manage, needs a warehouse)
 *
 * Only roles the viewer holds a create code for can be picked; the server
 * checks again (BR-28).
 *
 * A staff record (no login) carries: first and last name, mobile, designation,
 * joining date, status, warehouse and the BR-295 details (personal, contact,
 * ID proof type, employment, bank account, emergency contact). The personal
 * fields BR-295 dropped from this form (see staffDetailsValidation.ts) are not
 * collected or sent. The ID proof NUMBER is an input as on the login path:
 * the full number is sent and the server keeps its last 4 characters (BR-298).
 * The photo, the bank proof and the documents are real uploads (BR-299): each
 * row picks a file and uploads it at once (POST /uploads/sign, STAFF_PHOTO /
 * STAFF_DOCUMENT), shows uploading / uploaded / failed with Retry and Remove,
 * and only finished uploads are sent (staffUploads.ts); Create is disabled
 * while one is uploading. Everything is checked by staffDetailsValidation
 * before sending, and a 422 / 409 from the server is shown under the field or
 * upload row it names.
 *
 * A login creates an admin account and NO staff record, and both login bodies
 * are strict, so a login shows only what they store (BR-297): first and last
 * name, mobile, a REQUIRED login email, and the optional alternate mobile, ID
 * proof type and number (last 4 kept) and ONE emergency number,
 * checked by loginAccountDetails before sending. The staff-only sections
 * (personal, address, employment, bank, the full emergency contact) are
 * hidden for a login with one note saying what a login stores, and the photo
 * and document upload rows are not drawn at all. A Farmer Admin picks its one
 * zone from GET /admin/zones (zone.view), as the Create Admin screen does.
 *
 * Selects open OptionSheetModal and dates open DatePickerModal, both Modals:
 * menus drawn inside the scrolling cards could not be tapped reliably.
 */
// Design id: SA-M14 Create account
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { ApiError } from '../../../../../shell/api/client';
import { ADMIN_EMAIL_MAX, ADMIN_ID_PROOF_NUMBER_INPUT_MAX } from '../../../api/adminAccounts';
import { adminErrorKey } from '../../../api/errors';
import {
  STAFF_BANK_ACCOUNT_TYPES,
  STAFF_BLOOD_GROUPS,
  STAFF_EMERGENCY_RELATIONSHIPS,
  STAFF_EMPLOYMENT_TYPES,
  STAFF_GENDERS,
  STAFF_ID_PROOF_TYPES,
  STAFF_LANGUAGES,
  STAFF_MIN_DATE_OF_BIRTH,
  STAFF_PROFILE_LIMITS,
  type StaffStatus,
} from '../../../api/staff';
import { useAdminZones } from '../../../api/zonesHooks';
import { t, type TranslationKey } from '../../../i18n';
import { staffUploadDeps } from '../../../native/staffFilePicker';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../../theme';
import { ADMIN_ACCOUNT_CODES } from '../../dashboard/admin-accounts/adminAccountsModel';
import { zonePickerRows } from '../../dashboard/admin-accounts/createAdminModel';
import { AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { CalendarIcon, WalletButton, WalletFooter, WalletScreen } from '../wallet-cashtopup/WalletParts';
import {
  canGoNextMonth,
  canGoPrevMonth,
  clampDate,
  joiningDateText,
  maxDayIn,
  nextMonthDate,
  nextYearDate,
  optionRows,
  pickerStartDate,
  previousMonthDate,
  previousYearDate,
  type OptionRow,
} from './createAccountFields';
import {
  accountServerFieldErrors,
  APPLICATION_ROLE_LABEL,
  APPLICATION_ROLES,
  applicationRoleSelectable,
  buildAccountRequest,
  creatableLoginRoles,
  emptyAccountForm,
  type AccountAccess,
  type AccountForm,
  type ApplicationRole,
} from './accessMappers';
import type { LoginDetailsForm } from './loginAccountDetails';
import { calendarMonthOf, canManageStaff, dayOf, istToday, STAFF_CODES, STAFF_NONE_KEY, staffStatusLabel, withDay } from './mappers';
import {
  optionLabel,
  type AccountFormField,
  type FieldErrors,
  type OptionKind,
  type StaffBankForm,
  type StaffDetailsForm,
  type StaffEmergencyForm,
} from './staffDetailsValidation';
import { ChevronDownIcon, DatePickerModal, OptionSheetModal } from './StaffParts';
import {
  isAnyUploading,
  pickAndUploadStaffFile,
  STAFF_DOCUMENT_ROWS,
  staffUploadErrorKey,
  staffUploadServerErrors,
  uploadFailed,
  uploadRefused,
  uploadRemoved,
  uploadStarted,
  uploadSucceeded,
  withServerUploadErrors,
  type StaffUploads,
  type StaffUploadSlot,
} from './staffUploads';
import type { WarehouseScreenBaseProps } from './types';
import { useCreateAccountMutation, useStaffWarehouses } from './useStaffData';

export interface CreateStaffAccountScreenProps extends WarehouseScreenBaseProps {
  /** After the success dialog: back to the staff list. */
  onSave: () => void;
}

const STATUS_OPTIONS: readonly StaffStatus[] = ['ACTIVE', 'INACTIVE'];

/** The BR-295 enum selects, by the option-label kind they use. */
type DetailSelect = OptionKind;
type SelectField = 'role' | 'status' | 'warehouse' | 'zone' | DetailSelect;

/** What the one OptionSheetModal shows for the open select. */
interface SheetSpec {
  titleKey: TranslationKey;
  rows: OptionRow<string>[];
  pick: (value: string) => void;
}

function sheetFor<T extends string>(
  titleKey: TranslationKey,
  options: readonly T[],
  selected: T | null | undefined,
  labelOf: (option: T) => string,
  onPick: (option: T) => void,
  enabled?: (option: T) => boolean,
): SheetSpec {
  return {
    titleKey,
    rows: optionRows(options, selected, labelOf, enabled),
    // Looked up rather than cast, so only a real option can reach the form.
    pick: (value) => {
      const option = options.find((o) => o === value);
      if (option !== undefined) onPick(option);
    },
  };
}

function RadioIcon({ selected, color }: { selected: boolean; color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth={selected ? 2.5 : 2} />
      {selected ? <Circle cx="12" cy="12" r="5" fill={color} /> : null}
    </Svg>
  );
}

/** A date field: shows the picked day, opens the calendar sheet on tap. */
function DateRow({ labelKey, value, onPress }: { labelKey: TranslationKey; value: string; onPress: () => void }) {
  const text = joiningDateText(value);
  return (
    <TouchableOpacity
      style={styles.inputRow}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`${t(labelKey)}, ${text || t('staffAccountCreate.pickDate')}`}
    >
      <Text style={text === '' ? styles.mutedText : styles.inputText}>{text || t('staffAccountCreate.pickDate')}</Text>
      <CalendarIcon color={adminColors.brand} />
    </TouchableOpacity>
  );
}

type Mark = 'required' | 'optional' | 'none';
type DateTarget = 'joinedOn' | 'dateOfBirth';

interface TextOptions {
  keyboardType?: 'default' | 'phone-pad' | 'email-address' | 'number-pad';
  maxLength?: number;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
  secure?: boolean;
}

export function CreateStaffAccountScreen({ scope, can, onBack, onSave }: CreateStaffAccountScreenProps) {
  const [now] = useState(() => new Date());
  const [form, setForm] = useState<AccountForm>(() => ({
    ...emptyAccountForm(istToday(now)),
    access: creatableLoginRoles(can).length > 0 ? 'login' : 'no_login',
  }));
  const [openField, setOpenField] = useState<SelectField | null>(null);
  const [dateTarget, setDateTarget] = useState<DateTarget | null>(null);
  const [pickerDate, setPickerDate] = useState('');
  const [pickedWarehouseId, setPickedWarehouseId] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const confined = scope.warehouseId !== undefined;
  const pickerAllowed = !confined && can(STAFF_CODES.warehouseList);
  const warehouses = useStaffWarehouses(scope, pickerAllowed ? can : () => false);
  const create = useCreateAccountMutation();

  // BR-112: a Farmer Admin needs exactly one zone, from GET /admin/zones (zone.view).
  const zoneWanted = form.access === 'login' && form.role === 'FARMER_ADMIN';
  const zoneViewAllowed = can(ADMIN_ACCOUNT_CODES.zoneView);
  const zones = useAdminZones({ enabled: zoneWanted && zoneViewAllowed });
  const zoneRows = zonePickerRows(zones.zones ?? [], form.zoneId === null ? [] : [form.zoneId]);

  const dash = t(STAFF_NONE_KEY);
  const loginAllowed = creatableLoginRoles(can).length > 0;
  const recordAllowed = canManageStaff(can);
  const isRecord = form.access === 'no_login';
  const warehouseId = confined ? scope.warehouseId : pickedWarehouseId;
  const warehouseText = confined ? (scope.warehouseName ?? dash) : pickedWarehouseId === undefined ? dash : warehouses.nameOf(pickedWarehouseId);
  const today = istToday(now);
  const pickerCal = calendarMonthOf(pickerDate === '' ? today : pickerDate);
  const details = form.details;

  const clearError = (field: AccountFormField) =>
    setFieldErrors((prev) => {
      if (prev[field] === undefined) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  const set = (patch: Partial<AccountForm>) => setForm((prev) => ({ ...prev, ...patch }));
  const setDetails = (patch: Partial<StaffDetailsForm>) => setForm((prev) => ({ ...prev, details: { ...prev.details, ...patch } }));
  const setBank = (patch: Partial<StaffBankForm>) =>
    setForm((prev) => ({ ...prev, details: { ...prev.details, bank: { ...prev.details.bank, ...patch } } }));
  const setEmergency = (patch: Partial<StaffEmergencyForm>) =>
    setForm((prev) => ({ ...prev, details: { ...prev.details, emergency: { ...prev.details.emergency, ...patch } } }));
  const setLogin = (patch: Partial<LoginDetailsForm>) => setForm((prev) => ({ ...prev, login: { ...prev.login, ...patch } }));
  const login = form.login;

  // BR-299: each pick gets a token, so a late result of a removed or replaced upload is ignored.
  const uploadToken = useRef(0);
  const setUploads = (change: (uploads: StaffUploads) => StaffUploads) => setForm((prev) => ({ ...prev, uploads: change(prev.uploads) }));
  const uploading = isRecord && isAnyUploading(form.uploads);

  const startUpload = async (slot: StaffUploadSlot) => {
    uploadToken.current += 1;
    const token = uploadToken.current;
    let started = false;
    const outcome = await pickAndUploadStaffFile(slot, staffUploadDeps, (fileName) => {
      started = true;
      setUploads((u) => uploadStarted(u, slot, token, fileName));
    });
    if (outcome.kind === 'uploaded') {
      setUploads((u) => uploadSucceeded(u, slot, token, outcome.uploadId));
      return;
    }
    const errorKey = staffUploadErrorKey(outcome);
    if (errorKey === null) return;
    setUploads((u) => (started ? uploadFailed(u, slot, token, errorKey) : uploadRefused(u, slot, errorKey)));
  };

  const openJoiningDate = () => {
    setPickerDate(pickerStartDate(form.joinedOn, today));
    setDateTarget('joinedOn');
  };

  const openDateOfBirth = () => {
    setPickerDate(clampDate(pickerStartDate(details.dateOfBirth, today), STAFF_MIN_DATE_OF_BIRTH, today));
    setDateTarget('dateOfBirth');
  };

  // The date of birth is bounded by 1900-01-01 and today (BR-295); the joining date is not.
  const dobBounded = dateTarget === 'dateOfBirth';
  const bounded = (date: string) => (dobBounded ? clampDate(date, STAFF_MIN_DATE_OF_BIRTH, today) : date);
  const prevAllowed = !dobBounded || canGoPrevMonth(pickerDate, STAFF_MIN_DATE_OF_BIRTH);
  const nextAllowed = !dobBounded || canGoNextMonth(pickerDate, today);

  const setAccess = (access: AccountAccess) => {
    // A role chosen for the other kind of account no longer applies.
    setForm((prev) => ({ ...prev, access, role: prev.role !== null && applicationRoleSelectable(prev.role, access, can) ? prev.role : null }));
  };

  const submit = () => {
    const result = buildAccountRequest(form, warehouseId, today);
    if (!result.ok) {
      setFormError(t(result.errorKey));
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    setFormError(null);
    setFieldErrors({});
    // Server paths are read for the endpoint this request goes to (login vs staff record).
    const access = form.access;
    // BR-299: the documents as sent, so body.documents.<i> errors land on the right row.
    const sentDocuments = result.body.kind === 'staff' ? result.body.body.documents : undefined;
    create.mutate(result.body, {
      onSuccess: (code) => {
        Alert.alert(t('staffAccess.create.doneTitle'), t('staffAccess.create.doneMessage', { code: code ?? dash }), [
          { text: t('staffAccess.common.ok'), onPress: onSave },
        ]);
      },
      onError: (err) => {
        // 422 field details and a taken employee id / login email / mobile (409) are shown under their fields.
        const serverFieldErrors = err instanceof ApiError ? accountServerFieldErrors(access, err.problem.code, err.problem.errors) : {};
        setFieldErrors(serverFieldErrors);
        // A taken mobile / email is named in the popup, not the generic "changed by someone else" (that field may be scrolled out of view).
        const takenKey = serverFieldErrors.mobile ?? serverFieldErrors['login.email'] ?? serverFieldErrors.email;
        if (takenKey !== undefined && err instanceof ApiError && (err.problem.code === 'CONFLICT' || err.problem.code === 'ADMIN_EMAIL_TAKEN')) {
          Alert.alert(t('staffAccountCreate.failedTitle'), t(takenKey), [{ text: t('staffAccess.common.ok') }]);
          return;
        }
        // A refused or already-attached upload (422 / 409) is dropped from its row with the reason.
        if (access === 'no_login' && err instanceof ApiError) {
          const slotErrors = staffUploadServerErrors(err.problem.code, err.problem.errors, sentDocuments);
          setUploads((u) => withServerUploadErrors(u, slotErrors));
        }
        Alert.alert(t('staffAccountCreate.failedTitle'), t(adminErrorKey(err)), [{ text: t('staffAccess.common.ok') }]);
      },
    });
  };

  // ─── Building blocks ────────────────────────────────────────────────────────

  const card = (step: string, title: TranslationKey, subtitle: TranslationKey, children: React.ReactNode) => (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.stepBadge}>
          <Text style={styles.stepBadgeText}>{step}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.cardTitle}>{t(title)}</Text>
          <Text style={styles.cardSubtitle}>{t(subtitle)}</Text>
        </View>
      </View>
      <View style={styles.divider} />
      {children}
    </View>
  );

  const field = (
    labelKey: TranslationKey,
    mark: Mark,
    children: React.ReactNode,
    helper?: TranslationKey,
    errorField?: AccountFormField,
    onClear?: () => void,
  ) => {
    const errorKey = errorField === undefined ? undefined : fieldErrors[errorField];
    return (
      <View style={styles.field}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t(labelKey)}</Text>
          {mark === 'required' ? <Text style={styles.requiredStar}>{t('staffAccess.common.required')}</Text> : null}
          {mark === 'optional' ? <Text style={styles.optionalText}>{t('staffAccess.create.optional')}</Text> : null}
          {onClear !== undefined ? (
            <TouchableOpacity
              style={styles.clearLink}
              onPress={onClear}
              hitSlop={CLEAR_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`${t('staffAccountCreate.clear')}, ${t(labelKey)}`}
            >
              <Text style={styles.clearText}>{t('staffAccountCreate.clear')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {children}
        {helper !== undefined ? <Text style={styles.helper}>{t(helper)}</Text> : null}
        {errorKey !== undefined ? (
          <Text style={styles.fieldError} accessibilityLiveRegion="polite">
            {t(errorKey)}
          </Text>
        ) : null}
      </View>
    );
  };

  /** A non-input row: what the design drew as an input but nothing stores, and why. */
  const note = (labelKey: TranslationKey, noteKey: TranslationKey) => (
    <View style={styles.field}>
      <Text style={styles.label}>{t(labelKey)}</Text>
      <View style={styles.noteRow} accessible accessibilityLabel={`${t(labelKey)}, ${t(noteKey)}`}>
        <Text style={styles.noteText}>{t(noteKey)}</Text>
      </View>
    </View>
  );

  /** One upload's state, as text: never "uploaded" unless the upload finished (BR-299). */
  const uploadStatusText = (slot: StaffUploadSlot): string => {
    const state = form.uploads[slot];
    if (state.status === 'uploading') return t('staffAccountCreate.upload.uploading', { name: state.fileName });
    if (state.status === 'uploaded') return t('staffAccountCreate.upload.uploaded', { name: state.fileName });
    if (state.status === 'failed') return t(state.errorKey);
    return t('staffAccountCreate.upload.notUploaded');
  };

  /** BR-299: pick + upload at once, with uploading / uploaded / failed state, Retry and Remove. */
  const uploadControl = (slot: StaffUploadSlot, labelKey: TranslationKey) => {
    const state = form.uploads[slot];
    const busy = state.status === 'uploading';
    const actionKey: TranslationKey =
      state.status === 'failed'
        ? 'staffAccountCreate.upload.retry'
        : state.status === 'uploaded'
          ? 'staffAccountCreate.upload.replace'
          : slot === 'photo'
            ? 'staffAccountCreate.upload.choosePhoto'
            : 'staffAccountCreate.upload.chooseFile';
    return (
      <View style={styles.uploadBox}>
        <Text style={state.status === 'failed' ? styles.uploadErrorText : styles.uploadStatusText} accessibilityLiveRegion="polite">
          {uploadStatusText(slot)}
        </Text>
        <View style={styles.uploadActions}>
          {busy ? (
            <ActivityIndicator color={adminColors.brand} accessibilityLabel={uploadStatusText(slot)} />
          ) : (
            <TouchableOpacity
              style={styles.uploadButton}
              onPress={() => void startUpload(slot)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${t(actionKey)}, ${t(labelKey)}`}
            >
              <Text style={styles.uploadButtonText}>{t(actionKey)}</Text>
            </TouchableOpacity>
          )}
          {state.status !== 'empty' ? (
            <TouchableOpacity
              style={styles.clearLink}
              onPress={() => setUploads((u) => uploadRemoved(u, slot))}
              hitSlop={CLEAR_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`${t('staffAccountCreate.upload.remove')}, ${t(labelKey)}`}
            >
              <Text style={styles.clearText}>{t('staffAccountCreate.upload.remove')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const textInput = (value: string, onChange: (v: string) => void, labelKey: TranslationKey, options: TextOptions = {}, errorField?: AccountFormField) => (
    <TextInput
      style={[styles.input, options.multiline === true && styles.inputMultiline, errorField !== undefined && fieldErrors[errorField] !== undefined && styles.inputError]}
      value={value}
      onChangeText={(v) => {
        onChange(v);
        if (errorField !== undefined) clearError(errorField);
      }}
      keyboardType={options.keyboardType ?? 'default'}
      maxLength={options.maxLength}
      autoCapitalize={options.autoCapitalize}
      autoCorrect={options.autoCapitalize === 'none' || options.autoCapitalize === 'characters' ? false : undefined}
      multiline={options.multiline}
      secureTextEntry={options.secure}
      placeholderTextColor={adminColors.placeholder}
      accessibilityLabel={t(labelKey)}
    />
  );

  /** A text field of the form: label, input and its inline error. */
  const textField = (
    labelKey: TranslationKey,
    mark: Mark,
    value: string,
    onChange: (v: string) => void,
    errorField: AccountFormField,
    options: TextOptions = {},
    helper?: TranslationKey,
  ) => field(labelKey, mark, textInput(value, onChange, labelKey, options, errorField), helper, errorField);

  /** A select: opens its OptionSheetModal (rendered once, at the end of the screen). */
  const select = (selectField: SelectField, labelKey: TranslationKey, value: string, placeholder: boolean, errorField?: AccountFormField) => (
    <TouchableOpacity
      style={[styles.inputRow, errorField !== undefined && fieldErrors[errorField] !== undefined && styles.inputError]}
      onPress={() => setOpenField(selectField)}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`${t(labelKey)}, ${value}`}
      accessibilityState={{ expanded: openField === selectField }}
    >
      <Text style={placeholder ? styles.mutedText : styles.inputText} numberOfLines={1}>
        {value}
      </Text>
      <ChevronDownIcon size={16} color={adminColors.ink} />
    </TouchableOpacity>
  );

  /** An optional BR-295 enum select with its inline error and a Clear action once set. */
  const detailSelect = (
    kind: DetailSelect,
    labelKey: TranslationKey,
    mark: Mark,
    value: string | null,
    errorField: AccountFormField,
    onClear: () => void,
    helper?: TranslationKey,
  ) =>
    field(
      labelKey,
      mark,
      select(kind, labelKey, value === null ? dash : optionLabel(kind, value), value === null, errorField),
      helper,
      errorField,
      value === null ? undefined : () => {
        onClear();
        clearError(errorField);
      },
    );

  const radio = (access: AccountAccess, titleKey: TranslationKey, subKey: TranslationKey, enabled: boolean) => {
    const selected = form.access === access;
    return (
      <TouchableOpacity
        style={[styles.radioCard, selected && styles.radioCardSelected, !enabled && styles.disabled]}
        onPress={() => setAccess(access)}
        disabled={!enabled}
        activeOpacity={0.8}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled: !enabled }}
      >
        <RadioIcon selected={selected} color={selected ? adminColors.brand : adminColors.muted} />
        <View style={styles.flex}>
          <Text style={styles.radioTitle}>{t(titleKey)}</Text>
          <Text style={styles.radioSub}>{t(subKey)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const zoneLabel = (id: string) => {
    const zone = (zones.zones ?? []).find((z) => z.id === id);
    if (zone === undefined) return dash;
    return zone.isActive ? zone.name : t('staffAccountCreate.zoneInactive', { name: zone.name });
  };

  const sheet: SheetSpec | null = (() => {
    switch (openField) {
      case 'status':
        return sheetFor('staffAccess.create.employmentStatus', STATUS_OPTIONS, form.status, staffStatusLabel, (status) => set({ status }));
      case 'warehouse':
        return sheetFor(
          'staffAccess.create.workLocation',
          warehouses.options.map((o) => o.warehouseId),
          pickedWarehouseId,
          warehouses.nameOf,
          (id) => {
            setPickedWarehouseId(id);
            clearError('warehouse');
          },
        );
      case 'role':
        return sheetFor<ApplicationRole>(
          'staffAccess.create.appRole',
          APPLICATION_ROLES,
          form.role,
          (r) => t(APPLICATION_ROLE_LABEL[r]),
          // A zone belongs to a Farmer Admin only; another role never keeps one.
          (role) => set({ role, zoneId: role === 'FARMER_ADMIN' ? form.zoneId : null }),
          (r) => applicationRoleSelectable(r, form.access, can),
        );
      case 'zone':
        return sheetFor(
          'adminAccountCreate.field.zone',
          zoneRows.map((z) => z.id),
          form.zoneId,
          zoneLabel,
          (zoneId) => {
            set({ zoneId });
            clearError('zone');
          },
        );
      case 'gender':
        return sheetFor('staffAccess.create.gender', STAFF_GENDERS, details.gender, (v) => optionLabel('gender', v), (gender) => setDetails({ gender }));
      case 'preferredLanguage':
        return sheetFor('staffAccess.create.language', STAFF_LANGUAGES, details.preferredLanguage, (v) => optionLabel('preferredLanguage', v), (preferredLanguage) =>
          setDetails({ preferredLanguage }),
        );
      case 'bloodGroup':
        return sheetFor('staffAccess.create.bloodGroup', STAFF_BLOOD_GROUPS, details.bloodGroup, (v) => optionLabel('bloodGroup', v), (bloodGroup) =>
          setDetails({ bloodGroup }),
        );
      case 'idProofType':
        // One ID type select; a login keeps its own value (BR-297), a staff record its BR-295 one.
        return isRecord
          ? sheetFor('staffAccess.create.idProofType', STAFF_ID_PROOF_TYPES, details.idProofType, (v) => optionLabel('idProofType', v), (idProofType) => {
              setDetails({ idProofType });
              clearError('idProofType');
            })
          : sheetFor('staffAccess.create.idProofType', STAFF_ID_PROOF_TYPES, login.idProofType, (v) => optionLabel('idProofType', v), (idProofType) => {
              setLogin({ idProofType });
              clearError('login.idProofType');
            });
      case 'employmentType':
        return sheetFor('staffAccess.create.employmentType', STAFF_EMPLOYMENT_TYPES, details.employmentType, (v) => optionLabel('employmentType', v), (employmentType) =>
          setDetails({ employmentType }),
        );
      case 'accountType':
        return sheetFor('staffAccess.create.accountType', STAFF_BANK_ACCOUNT_TYPES, details.bank.accountType, (v) => optionLabel('accountType', v), (accountType) => {
          setBank({ accountType });
          clearError('bank.accountType');
        });
      case 'relationship':
        return sheetFor('staffAccess.create.relationship', STAFF_EMERGENCY_RELATIONSHIPS, details.emergency.relationship, (v) => optionLabel('relationship', v), (relationship) => {
          setEmergency({ relationship });
          clearError('emergency.relationship');
        });
      default:
        return null;
    }
  })();

  const statusBoxText =
    form.access === 'login' ? t('staffAccess.create.statusLogin') : staffStatusLabel(form.status);
  const statusBoxHelper = form.access === 'login' ? t('staffAccess.create.statusLoginHelp') : t('staffAccess.create.statusRecordHelp');

  const zoneField = (() => {
    if (!zoneWanted) return null;
    if (!zoneViewAllowed) return note('adminAccountCreate.field.zone', 'staffAccountCreate.zoneNoPermission');
    if (zones.isLoading) return field('adminAccountCreate.field.zone', 'required', <AdminLoadingState />);
    if (zones.error) return field('adminAccountCreate.field.zone', 'required', <AdminErrorState error={zones.error} onRetry={zones.refresh} />);
    if (zoneRows.length === 0) return note('adminAccountCreate.field.zone', 'staffAccountCreate.zoneEmpty');
    return field(
      'adminAccountCreate.field.zone',
      'required',
      select('zone', 'adminAccountCreate.field.zone', form.zoneId === null ? dash : zoneLabel(form.zoneId), form.zoneId === null, 'zone'),
      undefined,
      'zone',
    );
  })();

  const L = STAFF_PROFILE_LIMITS;
  let sectionNumber = 0;
  const nextSection = () => String(++sectionNumber);

  return (
    <WalletScreen
      title={t('staffAccess.create.title')}
      onBack={onBack}
      footer={
        <WalletFooter>
          <View style={styles.footerRow}>
            <WalletButton flex label={t('staffAccess.create.submit')} disabled={create.isPending || uploading} onPress={submit} />
            <WalletButton flex label={t('staff.common.cancel')} variant="neutral" onPress={onBack} />
          </View>
        </WalletFooter>
      }
    >
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {card(
          nextSection(),
          'staffAccess.create.personal',
          'staffAccess.create.personalSub',
          <>
            {/* A login has no photo upload row (BR-297); a staff record uploads one (BR-299). */}
            {isRecord
              ? field(
                  'staffAccess.create.photo',
                  'optional',
                  <View style={styles.photoRow}>
                    <View style={styles.photoPlaceholder}>
                      <Text style={styles.photoPlaceholderText}>{dash}</Text>
                    </View>
                    <View style={styles.flex}>{uploadControl('photo', 'staffAccess.create.photo')}</View>
                  </View>,
                  'staffAccountCreate.upload.photoHelp',
                )
              : null}
            {textField('staffAccess.create.firstName', 'required', form.firstName, (v) => set({ firstName: v }), 'firstName', { autoCapitalize: 'words' })}
            {textField('staffAccess.create.lastName', 'required', form.lastName, (v) => set({ lastName: v }), 'lastName', { autoCapitalize: 'words' })}
            {isRecord ? (
              <>
                {field(
                  'staffAccess.create.dob',
                  'optional',
                  <DateRow labelKey="staffAccess.create.dob" value={details.dateOfBirth} onPress={openDateOfBirth} />,
                  undefined,
                  'dateOfBirth',
                  details.dateOfBirth === ''
                    ? undefined
                    : () => {
                        setDetails({ dateOfBirth: '' });
                        clearError('dateOfBirth');
                      },
                )}
                {detailSelect('gender', 'staffAccess.create.gender', 'optional', details.gender, 'gender', () => setDetails({ gender: null }))}
                {detailSelect('preferredLanguage', 'staffAccess.create.language', 'optional', details.preferredLanguage, 'preferredLanguage', () =>
                  setDetails({ preferredLanguage: null }),
                )}
                {detailSelect('bloodGroup', 'staffAccess.create.bloodGroup', 'optional', details.bloodGroup, 'bloodGroup', () => setDetails({ bloodGroup: null }))}
              </>
            ) : null}
          </>,
        )}

        {card(
          nextSection(),
          'staffAccess.create.contact',
          'staffAccess.create.contactSub',
          <>
            {textField(
              'staffAccess.create.mobile',
              'required',
              form.mobile,
              (v) => set({ mobile: v }),
              'mobile',
              { keyboardType: 'phone-pad' },
              'staffAccess.create.mobileHelp',
            )}
            {isRecord ? (
              <>
                {textField('staffAccess.create.altMobile', 'optional', details.altPhone, (v) => setDetails({ altPhone: v }), 'altPhone', { keyboardType: 'phone-pad' })}
                {textField(
                  'staffAccess.create.email',
                  'optional',
                  details.email,
                  (v) => setDetails({ email: v }),
                  'email',
                  { keyboardType: 'email-address', autoCapitalize: 'none', maxLength: L.email },
                  'staffAccess.create.emailHelp',
                )}
                {textField('staffAccess.create.address', 'optional', details.addressLine, (v) => setDetails({ addressLine: v }), 'addressLine', {
                  multiline: true,
                  maxLength: L.addressLine,
                })}
                {textField('staffAccess.create.state', 'optional', details.state, (v) => setDetails({ state: v }), 'state', { autoCapitalize: 'words', maxLength: L.state })}
                {textField('staffAccess.create.district', 'optional', details.district, (v) => setDetails({ district: v }), 'district', {
                  autoCapitalize: 'words',
                  maxLength: L.district,
                })}
                {textField('staffAccess.create.city', 'optional', details.city, (v) => setDetails({ city: v }), 'city', { autoCapitalize: 'words', maxLength: L.city })}
                {textField('staffAccess.create.pin', 'optional', details.pinCode, (v) => setDetails({ pinCode: v }), 'pinCode', { keyboardType: 'number-pad', maxLength: L.pinCode })}
              </>
            ) : (
              textField('staffAccess.create.altMobile', 'optional', login.altMobile, (v) => setLogin({ altMobile: v }), 'login.altMobile', {
                keyboardType: 'phone-pad',
              })
            )}
          </>,
        )}

        {card(
          nextSection(),
          'staffAccess.create.idProofSection',
          'staffAccess.create.idProofSectionSub',
          isRecord ? (
            <>
              {detailSelect(
                'idProofType',
                'staffAccess.create.idProofType',
                'optional',
                details.idProofType,
                'idProofType',
                () => setDetails({ idProofType: null }),
                'staffAccess.create.idProofTypeHelp',
              )}
              {/* BR-298: the full number is sent; the server keeps only its last 4 characters. */}
              {textField(
                'staffAccountCreate.idProofNumber',
                'optional',
                details.idProofNumber,
                (v) => setDetails({ idProofNumber: v }),
                'idProofNumber',
                { autoCapitalize: 'characters', maxLength: ADMIN_ID_PROOF_NUMBER_INPUT_MAX },
                'staffAccountCreate.idProofNumberLast4Note',
              )}
              {/* BR-299: the ID_PROOF document slot (the Documents card shows its state only). */}
              {field('staffAccountCreate.upload.idProofDocument', 'optional', uploadControl('ID_PROOF', 'staffAccountCreate.upload.idProofDocument'), 'staffAccountCreate.upload.documentHelp')}
            </>
          ) : (
            <>
              {detailSelect(
                'idProofType',
                'staffAccess.create.idProofType',
                'optional',
                login.idProofType,
                'login.idProofType',
                () => setLogin({ idProofType: null }),
                'staffAccess.create.idProofTypeHelp',
              )}
              {/* BR-297: the full number is sent; the server keeps only its last 4 characters. */}
              {textField(
                'staffAccountCreate.idProofNumber',
                'optional',
                login.idProofNumber,
                (v) => setLogin({ idProofNumber: v }),
                'login.idProofNumber',
                { autoCapitalize: 'characters', maxLength: ADMIN_ID_PROOF_NUMBER_INPUT_MAX },
                'staffAccountCreate.idProofNumberLast4Note',
              )}
            </>
          ),
        )}

        {/* A login has no bank details and no bank-proof upload row (BR-297): the card is not drawn. */}
        {isRecord
          ? card(
              nextSection(),
              'staffAccess.create.bank',
              'staffAccess.create.bankSub',
              <>
                {textField('staffAccess.create.accountHolder', 'optional', details.bank.accountHolderName, (v) => setBank({ accountHolderName: v }), 'bank.accountHolderName', {
                  autoCapitalize: 'words',
                  maxLength: L.bankText,
                })}
                {textField('staffAccess.create.bankName', 'optional', details.bank.bankName, (v) => setBank({ bankName: v }), 'bank.bankName', {
                  autoCapitalize: 'words',
                  maxLength: L.bankText,
                })}
                {textField('staffAccess.create.accountNumber', 'optional', details.bank.accountNumber, (v) => setBank({ accountNumber: v }), 'bank.accountNumber', {
                  keyboardType: 'number-pad',
                  secure: true,
                })}
                {textField(
                  'staffAccess.create.confirmAccount',
                  'optional',
                  details.bank.confirmAccountNumber,
                  (v) => setBank({ confirmAccountNumber: v }),
                  'bank.confirmAccountNumber',
                  { keyboardType: 'number-pad', secure: true },
                )}
                {textField(
                  'staffAccess.create.ifsc',
                  'optional',
                  details.bank.ifsc,
                  (v) => setBank({ ifsc: v }),
                  'bank.ifsc',
                  { autoCapitalize: 'characters', maxLength: L.ifsc },
                  'staffAccess.create.ifscHelp',
                )}
                {textField('staffAccess.create.branch', 'optional', details.bank.branchName, (v) => setBank({ branchName: v }), 'bank.branchName', {
                  autoCapitalize: 'words',
                  maxLength: L.bankText,
                })}
                {detailSelect('accountType', 'staffAccess.create.accountType', 'optional', details.bank.accountType, 'bank.accountType', () =>
                  setBank({ accountType: null }),
                )}
                {/* BR-299: the BANK_PROOF document slot (the Documents card shows its state only). */}
                {field('staffAccess.create.bankProofUpload', 'optional', uploadControl('BANK_PROOF', 'staffAccess.create.bankProofUpload'), 'staffAccountCreate.upload.documentHelp')}
              </>,
            )
          : null}

        {card(
          nextSection(),
          'staffAccess.create.employment',
          'staffAccess.create.employmentSub',
          <>
            {field(
              'staffAccess.create.staffId',
              'none',
              <View style={[styles.inputRow, styles.disabled]}>
                <Text style={styles.mutedText}>{t('staffAccess.create.generatedOnSave')}</Text>
              </View>,
            )}
            {isRecord ? (
              <>
                {textField('staffAccess.create.employeeId', 'optional', details.employeeId, (v) => setDetails({ employeeId: v }), 'employeeId', {
                  autoCapitalize: 'characters',
                  maxLength: L.employeeId,
                })}
                {field('staffAccess.create.joiningDate', 'required', <DateRow labelKey="staffAccess.create.joiningDate" value={form.joinedOn} onPress={openJoiningDate} />, undefined, 'joinedOn')}
                {detailSelect('employmentType', 'staffAccess.create.employmentType', 'optional', details.employmentType, 'employmentType', () =>
                  setDetails({ employmentType: null }),
                )}
                {textField('staffAccess.create.department', 'optional', details.department, (v) => setDetails({ department: v }), 'department', {
                  autoCapitalize: 'words',
                  maxLength: L.department,
                })}
                {textField('staffAccess.create.designation', 'required', form.designation, (v) => set({ designation: v }), 'designation', { autoCapitalize: 'words' })}
                {field(
                  'staffAccess.create.employmentStatus',
                  'optional',
                  select('status', 'staffAccess.create.employmentStatus', staffStatusLabel(form.status), false),
                )}
              </>
            ) : null}
            {field(
              'staffAccess.create.workLocation',
              'none',
              confined ? (
                <View style={[styles.inputRow, styles.disabled]}>
                  <Text style={styles.inputText}>{warehouseText}</Text>
                </View>
              ) : !pickerAllowed ? (
                <View style={[styles.inputRow, styles.disabled]}>
                  <Text style={styles.mutedText}>{dash}</Text>
                </View>
              ) : warehouses.isLoading ? (
                <AdminLoadingState />
              ) : warehouses.error ? (
                <AdminErrorState error={warehouses.error} onRetry={warehouses.refresh} />
              ) : (
                select('warehouse', 'staffAccess.create.workLocation', warehouseText, pickedWarehouseId === undefined, 'warehouse')
              ),
              undefined,
              'warehouse',
            )}
          </>,
        )}

        {card(
          nextSection(),
          'staffAccess.create.roleAccess',
          'staffAccess.create.roleAccessSub',
          <>
            {field(
              'staffAccess.create.accountAccess',
              'required',
              <>
                {radio('login', 'staffAccess.create.accessLogin', 'staffAccess.create.accessLoginSub', loginAllowed)}
                {radio('no_login', 'staffAccess.create.accessNone', 'staffAccess.create.accessNoneSub', recordAllowed)}
              </>,
            )}
            {field(
              'staffAccess.create.appRole',
              'required',
              select('role', 'staffAccess.create.appRole', form.role === null ? dash : t(APPLICATION_ROLE_LABEL[form.role]), form.role === null),
              'staffAccess.create.appRoleHelp',
            )}
            {zoneField}
            {/* BR-297: the client requires a login email (the API takes it as optional for other callers). */}
            {form.access === 'login'
              ? textField('staffAccountCreate.loginEmail', 'required', login.email, (v) => setLogin({ email: v }), 'login.email', {
                  keyboardType: 'email-address',
                  autoCapitalize: 'none',
                  maxLength: ADMIN_EMAIL_MAX,
                })
              : null}
            {field(
              'staffAccess.create.accountStatus',
              'none',
              <View style={styles.statusBox}>
                <Text style={styles.statusBoxText}>{statusBoxText}</Text>
                <Text style={styles.statusBoxHelper}>{statusBoxHelper}</Text>
              </View>,
            )}
          </>,
        )}

        {card(
          nextSection(),
          'staffAccess.create.emergency',
          isRecord ? 'staffAccess.create.emergencySub' : 'staffAccountCreate.emergencyLoginSub',
          isRecord ? (
            <>
              {textField('staffAccess.create.contactName', 'optional', details.emergency.name, (v) => setEmergency({ name: v }), 'emergency.name', {
                autoCapitalize: 'words',
                maxLength: L.emergencyName,
              })}
              {detailSelect('relationship', 'staffAccess.create.relationship', 'optional', details.emergency.relationship, 'emergency.relationship', () =>
                setEmergency({ relationship: null }),
              )}
              {textField('staffAccess.create.contactPhone', 'optional', details.emergency.phone, (v) => setEmergency({ phone: v }), 'emergency.phone', {
                keyboardType: 'phone-pad',
              })}
              {textField('staffAccess.create.contactAltPhone', 'optional', details.emergency.altPhone, (v) => setEmergency({ altPhone: v }), 'emergency.altPhone', {
                keyboardType: 'phone-pad',
              })}
              {textField('staffAccess.create.contactAddress', 'optional', details.emergency.address, (v) => setEmergency({ address: v }), 'emergency.address', {
                multiline: true,
                maxLength: L.emergencyAddress,
              })}
            </>
          ) : (
            // A login keeps one optional emergency number, nothing else (BR-297).
            textField('staffAccountCreate.emergencyPhone', 'optional', login.emergencyPhone, (v) => setLogin({ emergencyPhone: v }), 'login.emergencyPhone', {
              keyboardType: 'phone-pad',
            })
          ),
        )}

        {/* No document uploads exist for a login at all (BR-297): the section is not drawn. */}
        {isRecord
          ? card(
              nextSection(),
              'staffAccess.create.documents',
              'staffAccess.create.documentsSub',
              <>
                {STAFF_DOCUMENT_ROWS.map((doc, i) => (
                  <View key={doc.docType} style={[styles.docItem, i === STAFF_DOCUMENT_ROWS.length - 1 && styles.docItemLast]}>
                    <Text style={styles.docTitle}>{t(doc.title)}</Text>
                    <Text style={styles.helper}>{t(doc.sub)}</Text>
                    <View style={styles.docPill}>
                      <Text style={styles.docPillText}>{t('staffAccess.create.optionalPill')}</Text>
                    </View>
                    {/* ID proof and bank proof are uploaded in their own cards; one slot each, never sent twice. */}
                    {doc.managedIn === null ? (
                      uploadControl(doc.docType, doc.title)
                    ) : (
                      <Text style={form.uploads[doc.docType].status === 'failed' ? styles.uploadErrorText : styles.uploadStatusText}>
                        {uploadStatusText(doc.docType)}
                      </Text>
                    )}
                  </View>
                ))}
              </>,
            )
          : null}

        {formError !== null ? <Text style={styles.errorText}>{formError}</Text> : null}
        {create.error ? <Text style={styles.errorText}>{t(adminErrorKey(create.error))}</Text> : null}
      </ScrollView>

      <OptionSheetModal
        visible={sheet !== null}
        title={sheet === null ? '' : t('staffAccountCreate.selectTitle', { field: t(sheet.titleKey) })}
        rows={sheet?.rows ?? []}
        disabledHint={t('staffAccountCreate.optionUnavailable')}
        onPick={(value) => {
          sheet?.pick(value);
          setOpenField(null);
        }}
        onClose={() => setOpenField(null)}
      />

      <DatePickerModal
        visible={dateTarget !== null}
        monthLabel={pickerCal.label}
        daysInMonth={pickerCal.daysInMonth}
        firstWeekday={pickerCal.firstWeekday}
        selectedDay={dayOf(pickerDate)}
        maxDay={dobBounded ? maxDayIn(pickerDate, today) : undefined}
        onSelectDay={(day) => setPickerDate(withDay(pickerDate, day))}
        onPrevMonth={prevAllowed ? () => setPickerDate(bounded(previousMonthDate(pickerDate))) : undefined}
        onNextMonth={nextAllowed ? () => setPickerDate(bounded(nextMonthDate(pickerDate))) : undefined}
        yearNav={
          dobBounded
            ? {
                onPrevYear: prevAllowed ? () => setPickerDate(bounded(previousYearDate(pickerDate))) : undefined,
                onNextYear: nextAllowed ? () => setPickerDate(bounded(nextYearDate(pickerDate))) : undefined,
                prevLabel: t('staffAccountCreate.previousYear'),
                nextLabel: t('staffAccountCreate.nextYear'),
              }
            : undefined
        }
        onApply={() => {
          if (dateTarget === 'dateOfBirth') {
            setDetails({ dateOfBirth: bounded(pickerDate) });
            clearError('dateOfBirth');
          } else {
            set({ joinedOn: pickerDate });
            clearError('joinedOn');
          }
          setDateTarget(null);
        }}
        onClose={() => setDateTarget(null)}
      />
    </WalletScreen>
  );
}

const STEP_BADGE = 24;
const INPUT_HEIGHT = 44;
const MULTILINE_HEIGHT = 2 * INPUT_HEIGHT;
const PHOTO = 58;
const CLEAR_HIT_SLOP = { top: adminSpacing.sm, bottom: adminSpacing.sm, left: adminSpacing.sm, right: adminSpacing.sm };

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { padding: adminSpacing.lg, paddingBottom: adminSpacing.largeSection },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  stepBadge: {
    width: STEP_BADGE,
    height: STEP_BADGE,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: adminSpacing.smMd,
  },
  stepBadgeText: { ...adminType.sectionHead, color: adminColors.brand },
  cardTitle: { ...adminType.sectionHead, color: adminColors.ink },
  cardSubtitle: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  divider: { height: 1, backgroundColor: adminColors.border, marginTop: adminSpacing.md, marginBottom: adminSpacing.lg },
  field: { marginBottom: adminSpacing.mdLg },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: adminSpacing.xsSm },
  label: { ...adminType.rowTitle, color: adminColors.ink },
  requiredStar: { ...adminType.rowTitle, color: adminColors.danger.text },
  optionalText: { ...adminType.rowMeta, color: adminColors.muted, marginLeft: adminSpacing.xsSm },
  clearLink: { marginLeft: 'auto' },
  clearText: { ...adminType.rowMeta, color: adminColors.brand },
  helper: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  fieldError: { ...adminType.rowMeta, color: adminColors.danger.text, marginTop: adminSpacing.xs },
  input: {
    height: INPUT_HEIGHT,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    ...adminType.body,
    color: adminColors.ink,
  },
  inputMultiline: { height: MULTILINE_HEIGHT, paddingTop: adminSpacing.sm, textAlignVertical: 'top' },
  inputError: { borderColor: adminColors.danger.text },
  inputRow: {
    height: INPUT_HEIGHT,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  disabled: { backgroundColor: adminColors.canvas },
  inputText: { ...adminType.body, color: adminColors.ink },
  mutedText: { ...adminType.body, color: adminColors.muted },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.mdLg },
  photoPlaceholder: {
    width: PHOTO,
    height: PHOTO,
    borderRadius: PHOTO / 2,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  photoPlaceholderText: { ...adminType.title, color: adminColors.brandDeep },
  noteRow: {
    minHeight: INPUT_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    marginTop: adminSpacing.xsSm,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.canvas,
  },
  noteText: { ...adminType.rowMeta, color: adminColors.muted },
  radioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: adminSpacing.md,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    marginBottom: adminSpacing.sm,
    gap: adminSpacing.md,
  },
  radioCardSelected: { borderWidth: 1.5, borderColor: adminColors.brand, backgroundColor: adminColors.brandTint },
  radioTitle: { ...adminType.rowTitle, color: adminColors.ink },
  radioSub: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
  statusBox: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.xs,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.warning.border,
  },
  statusBoxText: { ...adminType.rowTitle, color: adminColors.warning.text },
  statusBoxHelper: { ...adminType.rowMeta, color: adminColors.warning.text, marginTop: adminSpacing.xs },
  docItem: { paddingVertical: adminSpacing.md, borderBottomWidth: 1, borderBottomColor: adminColors.border, gap: adminSpacing.xs },
  docItemLast: { borderBottomWidth: 0 },
  docTitle: { ...adminType.rowTitle, color: adminColors.ink },
  docPill: {
    alignSelf: 'flex-start',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.xs / 2,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: adminSpacing.xs / 2,
  },
  docPillText: { ...adminType.caption, color: adminColors.muted },
  uploadBox: { gap: adminSpacing.xsSm, marginTop: adminSpacing.xs },
  uploadStatusText: { ...adminType.rowMeta, color: adminColors.muted },
  uploadErrorText: { ...adminType.rowMeta, color: adminColors.danger.text },
  uploadActions: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.md },
  uploadButton: {
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xsSm,
  },
  uploadButtonText: { ...adminType.rowTitle, color: adminColors.brand },
  footerRow: { flexDirection: 'row', gap: adminSpacing.md },
  errorText: { ...adminType.rowMeta, color: adminColors.danger.text, marginBottom: adminSpacing.md },
});
