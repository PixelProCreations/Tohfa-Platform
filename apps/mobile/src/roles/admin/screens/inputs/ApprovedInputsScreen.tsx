import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';

import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import {
  BackArrowIcon,
  PlusIcon,
  SearchIcon,
  FilterSlidersIcon,
  ChevronDownIcon,
  CalendarIcon,
  UploadTrayIcon,
} from './inputsIcons';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { useAdminInputs, useCreateAdminInput, useUpdateAdminInput } from '../../api/inputsHooks';
import { INPUT_TYPES, INPUT_UNITS, type ApprovedInputDto, type InputStatus } from '../../api/inputs';
import { adminErrorKey } from '../../api/errors';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import {
  buildCreateInputBody,
  buildUpdateInputBody,
  DOSAGE_UNIT_OPTIONS,
  dtoToRow,
  formatNpkTotal,
  formValuesFromDto,
  inputStatusKey,
  inputTypeKey,
  inputUnitKey,
  listInputsQuery,
  npkTotal,
  validateInputForm,
  type InputFormErrors,
  type InputFormValues,
  type InputStatusFilter,
} from './inputFormLogic';

/** Distance from the bottom (px) at which the next page is requested (same as the listing queue). */
const LOAD_MORE_EDGE = 200;
/** Form errors shown while typing; the "required" ones wait for a save attempt. */
const LIVE_FIELDS = ['phiDays', 'nitrogenPct', 'phosphorusPct', 'potassiumPct', 'npkTotal'] as const;

// ─── Data Types ──────────────────────────────────────────────────────────────

export interface CatalogInputItem {
  id: string;
  name: string;
  code: string;
  category: string;
  manufacturer: string;
  applicableCrops: string;
  status: 'Approved' | 'Pending' | 'Inactive' | string;
  updatedDate: string;
  updatedBy: string;
  referenceNote?: string | undefined;
  hasEdit?: boolean | undefined;
  crops?: string[] | undefined;
  method?: string | undefined;
  usage?: string | undefined;
  frequency?: string | undefined;
  subcategory?: string | undefined;
  farmingType?: string | undefined;
  approvedDate?: string | undefined;
  /** The server status, when the row came from GET /admin/inputs. */
  statusCode?: InputStatus | undefined;
  /** createdAt, formatted: for a farmer request, when it was requested. */
  requestedDate?: string | undefined;
  /** The real row, so the detail and edit screens read the server's values. */
  dto?: ApprovedInputDto | undefined;
}

export type ApprovedInputItem = CatalogInputItem;

/**
 * The admin catalogue, GET /v1/admin/inputs (BR-235, BR-304), cursor-paged. Reading needs
 * `inputs.catalog.view` (Super Admin, Tohfa Admin, Farmer Admin); Add and Edit need
 * `inputs.catalog.manage` (Super Admin, Tohfa Admin). The status chips and search go to the
 * server; "Requests" is the PENDING filter, where farmer requests (BR-305) live.
 */
export interface ApprovedInputsScreenProps {
  onBack: () => void;
  onSelectInput?: (inputItem: CatalogInputItem) => void;
  onAddNewInput?: () => void;
  onEditInput?: (inputItem: CatalogInputItem) => void;
  can?: Can | undefined;
}

export function ApprovedInputsScreen({
  onBack,
  onSelectInput,
  onAddNewInput,
  onEditInput,
  can,
}: ApprovedInputsScreenProps): React.JSX.Element {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<InputStatusFilter>('All');
  const [showFiltersModal, setShowFiltersModal] = useState(false);

  // Fail closed: no `can` means no permission (permissions/can.ts).
  const canView = can ? can('inputs.catalog.view') : false;
  const canManage = can ? can('inputs.catalog.manage') : false;
  const list = useAdminInputs(listInputsQuery(statusFilter, searchQuery), { enabled: canView });
  const filteredInputs: CatalogInputItem[] = canView ? list.items.map((dto) => dtoToRow(dto, canManage)) : [];

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (canView && list.hasMore && layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_EDGE) {
      list.loadMore();
    }
  };

  const showRows = canView && !list.isLoading && !list.error && filteredInputs.length > 0;
  let recordsText: string = ADMIN_NO_VALUE;
  if (showRows) {
    recordsText = list.hasMore
      ? t('inputsCatalog.list.countMore', { count: filteredInputs.length })
      : t('inputsCatalog.list.count', { count: filteredInputs.length });
  } else if (canView && !list.isLoading && !list.error) {
    recordsText = t('inputsCatalog.list.count', { count: 0 });
  }

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityLabel="Go back"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Approved Inputs Catalog</Text>

          {canManage ? (
            <TouchableOpacity
              style={styles.headerAddBtn}
              onPress={onAddNewInput}
              activeOpacity={0.8}
              accessibilityLabel="Add input"
            >
              <PlusIcon size={20} color={adminColors.onBrand} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Scroll Container */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {/* Search Bar with Filter Sliders Icon */}
        <View style={styles.searchBar}>
          <SearchIcon size={18} color={adminColors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search name, ID or manufacturer"
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          <TouchableOpacity
            style={styles.filterBtn}
            onPress={() => setShowFiltersModal(true)}
            activeOpacity={0.7}
            accessibilityLabel="Filter inputs"
          >
            <FilterSlidersIcon size={20} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        {/* All / Requests: farmer requests are the PENDING rows (BR-305). Same chips as the filter sheet. */}
        <View style={styles.statusChipsRow}>
          {(
            [
              ['All', t('inputsCatalog.list.tabAll')],
              ['Pending', t('inputsCatalog.list.tabRequests')],
            ] as const
          ).map(([value, label]) => {
            const isActive = statusFilter === value;
            return (
              <TouchableOpacity
                key={value}
                style={[styles.statusChip, isActive && styles.statusChipActive]}
                onPress={() => setStatusFilter(value)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.statusChipText, isActive && styles.statusChipTextActive]}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Records Count */}
        <Text style={styles.recordsCount}>{recordsText}</Text>
        {!canView ? (
          <AdminEmptyState title={t('inputsCatalog.list.noAccess')} subtitle={t('inputsCatalog.list.noAccessSub')} />
        ) : list.isLoading ? (
          <AdminLoadingState />
        ) : list.error ? (
          <AdminErrorState error={list.error} onRetry={list.refresh} />
        ) : filteredInputs.length === 0 ? (
          <AdminEmptyState title={t('inputsCatalog.list.empty')} subtitle={t('inputsCatalog.list.emptySub')} />
        ) : null}

        {/* Input Cards List */}
        {filteredInputs.map((item) => {
          const isApproved = item.status === 'Approved';
          const isPending = item.status === 'Pending';
          const isInactive = item.status === 'Inactive';

          return (
            <TouchableOpacity
              key={item.id}
              style={styles.inputCard}
              onPress={() => onSelectInput && onSelectInput(item)}
              activeOpacity={0.85}
            >
              {/* Card Header Row: Title & Status Badge */}
              <View style={styles.cardTopRow}>
                <Text style={styles.inputCardTitle}>{item.name}</Text>
                <View
                  style={[
                    styles.badge,
                    isApproved && styles.badgeApproved,
                    isPending && styles.badgePending,
                    isInactive && styles.badgeInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      isApproved && styles.badgeTextApproved,
                      isPending && styles.badgeTextPending,
                      isInactive && styles.badgeTextInactive,
                    ]}
                  >
                    {(() => {
                      const key = inputStatusKey(item.statusCode);
                      return key ? t(key) : item.status;
                    })()}
                  </Text>
                </View>
              </View>

              {isPending && item.dto ? (
                <>
                  {/* Farmer request (BR-305): code · input type, then requested date and the farmer's note. */}
                  <Text style={styles.cardLineMeta}>
                    {item.code} · {(() => {
                      const key = inputTypeKey(item.dto?.inputType);
                      return key ? t(key) : ADMIN_NO_VALUE;
                    })()}
                  </Text>
                  <Text style={styles.cardLineMeta}>
                    {t('inputsCatalog.list.requested', { date: item.requestedDate ?? ADMIN_NO_VALUE })}
                  </Text>
                  <Text style={styles.cardLineMeta}>
                    {t('inputsCatalog.list.farmerNote', { note: item.referenceNote ?? ADMIN_NO_VALUE })}
                  </Text>
                </>
              ) : (
                <>
                  {/* Line 1: Code · Category · Manufacturer */}
                  <Text style={styles.cardLineMeta}>
                    {item.code} · {item.category} · {item.manufacturer}
                  </Text>

                  {/* Line 2: Applicable crops / Reference notes */}
                  {item.referenceNote ? (
                    <Text style={styles.cardLineMeta}>
                      Updated {item.updatedDate} · {item.referenceNote}
                    </Text>
                  ) : (
                    <Text style={styles.cardLineMeta}>
                      {item.applicableCrops} · Updated {item.updatedDate} · {item.updatedBy}
                    </Text>
                  )}
                </>
              )}

              {/* Actions Row: View · Edit · History */}
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  onPress={() => onSelectInput && onSelectInput(item)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.actionLink}>View</Text>
                </TouchableOpacity>

                {item.hasEdit && canManage ? (
                  <TouchableOpacity
                    onPress={() => {
                      if (onEditInput) {
                        onEditInput(item);
                      } else if (onSelectInput) {
                        onSelectInput(item);
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.actionLink}>Edit</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  onPress={() => onSelectInput && onSelectInput(item)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.actionLink}>History</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        })}

        <View style={{ height: 60 }} />
      </ScrollView>

      {/* Filters Modal */}
      <Modal
        visible={showFiltersModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowFiltersModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setShowFiltersModal(false)} />
          <View style={styles.bottomSheet}>
            <Text style={styles.filtersModalTitle}>Filter Inputs</Text>

            <Text style={styles.filterFieldLabel}>Status</Text>
            <View style={styles.statusChipsRow}>
              {(['All', 'Approved', 'Pending', 'Inactive'] as const).map((st) => {
                const isActive = statusFilter === st;
                return (
                  <TouchableOpacity
                    key={st}
                    style={[styles.statusChip, isActive && styles.statusChipActive]}
                    onPress={() => setStatusFilter(st)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.statusChipText, isActive && styles.statusChipTextActive]}>
                      {st}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.modalApplyBtn}
                onPress={() => setShowFiltersModal(false)}
                activeOpacity={0.85}
              >
                <Text style={styles.modalApplyBtnText}>Apply</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalResetBtn}
                onPress={() => {
                  setStatusFilter('All');
                  setSearchQuery('');
                  setShowFiltersModal(false);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.modalResetBtnText}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ─── Add New Input Screen ───────────────────────────────────────────────────

/**
 * POST /v1/admin/inputs (create) and PATCH /v1/admin/inputs/{id} (edit), both
 * `inputs.catalog.manage`. The mapping to the server lives in ./inputFormLogic.ts.
 *
 * Fields with no server column are kept on screen and NOT sent: Referred Pest &
 * Disease, Validity date, Approved usage purpose, Frequency, and Restrictions /
 * safety instructions. They start empty (they used to be prefilled from unrelated
 * fields).
 */
export interface AddNewInputScreenProps {
  onBack: () => void;
  onSave?: (newItem: Partial<CatalogInputItem>) => void;
  initialItem?: CatalogInputItem | null | undefined;
  isEditing?: boolean;
  can?: Can | undefined;
}

/** Edit values from the real row; a legacy item with no row keeps only what it has. */
function initialFormValues(item: CatalogInputItem | null | undefined): InputFormValues {
  const values = formValuesFromDto(item?.dto);
  if (item && !item.dto) {
    const real = (v: string | undefined) => (v && v !== ADMIN_NO_VALUE ? v : '');
    values.name = real(item.name);
    values.code = real(item.code);
    values.category = real(item.category);
    values.manufacturer = real(item.manufacturer);
  }
  return values;
}

export function AddNewInputScreen({
  onBack,
  onSave,
  initialItem,
  isEditing = false,
  can,
}: AddNewInputScreenProps): React.JSX.Element {
  const canManage = can ? can('inputs.catalog.manage') : false;
  const [initial] = useState<InputFormValues>(() => initialFormValues(initialItem));
  const [inputName, setInputName] = useState(initial.name);
  const [inputCode, setInputCode] = useState(initial.code);
  // No server column: kept on screen, never sent.
  const [pestDisease, setPestDisease] = useState('');
  const [inputCategory, setInputCategory] = useState(initial.category);
  const [manufacturer, setManufacturer] = useState(initial.manufacturer);
  const [registrationId, setRegistrationId] = useState(initial.registrationId);
  const [description, setDescription] = useState(initial.description);
  // No server column: kept on screen, never sent.
  const [validityDate, setValidityDate] = useState('');
  const createInput = useCreateAdminInput();
  const updateInput = useUpdateAdminInput(initialItem?.id ?? '');

  const [composition, setComposition] = useState(initial.composition);
  // No server column: kept on screen, never sent.
  const [usagePurpose, setUsagePurpose] = useState('');
  const [applicableCrops, setApplicableCrops] = useState(initial.applicableCrops);
  const [dosage, setDosage] = useState(initial.dosage);
  const [unit, setUnit] = useState(initial.unit);
  const [applicationMethod, setApplicationMethod] = useState(initial.applicationMethod);
  // No server column: kept on screen, never sent.
  const [frequency, setFrequency] = useState('');
  // No server column: kept on screen, never sent.
  const [safetyInstructions, setSafetyInstructions] = useState('');
  const [inputType, setInputType] = useState<InputFormValues['inputType']>(initial.inputType);
  const [defaultUnit, setDefaultUnit] = useState<InputFormValues['defaultUnit']>(initial.defaultUnit);
  const [phiDays, setPhiDays] = useState(initial.phiDays);
  const [nitrogenPct, setNitrogenPct] = useState(initial.nitrogenPct);
  const [phosphorusPct, setPhosphorusPct] = useState(initial.phosphorusPct);
  const [potassiumPct, setPotassiumPct] = useState(initial.potassiumPct);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const values: InputFormValues = {
    name: inputName,
    code: inputCode,
    category: inputCategory,
    manufacturer,
    registrationId,
    description,
    composition,
    applicableCrops,
    dosage,
    unit,
    applicationMethod,
    inputType,
    defaultUnit,
    phiDays,
    nitrogenPct,
    phosphorusPct,
    potassiumPct,
  };
  const allErrors = validateInputForm(values);
  // Number errors show as you type; "required" errors only after a save attempt.
  const errors: InputFormErrors = submitAttempted
    ? allErrors
    : Object.fromEntries(LIVE_FIELDS.filter((f) => allErrors[f]).map((f) => [f, allErrors[f]]));
  const fieldError = (field: keyof InputFormErrors) => {
    const key = errors[field];
    return key ? <Text style={addStyles.errorText}>{t(key)}</Text> : null;
  };
  const total = npkTotal(nitrogenPct, phosphorusPct, potassiumPct);
  const isPending = createInput.isPending || updateInput.isPending;

  const onSubmit = () => {
    setSubmitAttempted(true);
    if (Object.keys(allErrors).length > 0) {
      setFormError(t('inputsCatalog.form.fixFields'));
      return;
    }
    setFormError(null);
    const onSuccess = (dto: ApprovedInputDto) => {
      onSave?.(dtoToRow(dto, canManage));
      onBack();
    };
    const onError = (err: unknown) => setFormError(t(adminErrorKey(err)));
    if (isEditing && initialItem?.id) {
      const body = buildUpdateInputBody(initial, values);
      if (Object.keys(body).length === 0) {
        setFormError(t('inputsCatalog.form.noChanges'));
        return;
      }
      updateInput.mutate(body, { onSuccess, onError });
    } else {
      createInput.mutate(buildCreateInputBody(values), { onSuccess, onError });
    }
  };

  const [pickerModalTitle, setPickerModalTitle] = useState('');
  const [pickerModalOptions, setPickerModalOptions] = useState<string[]>([]);
  const [pickerOnSelect, setPickerOnSelect] = useState<(val: string) => void>(() => () => {});
  const [showPickerModal, setShowPickerModal] = useState(false);
  const [validityCalendarOpen, setValidityCalendarOpen] = useState(false);

  const openPicker = (title: string, options: string[], onSelect: (val: string) => void) => {
    setPickerModalTitle(title);
    setPickerModalOptions(options);
    setPickerOnSelect(() => onSelect);
    setShowPickerModal(true);
  };

  return (
    <View style={addStyles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={addStyles.header}>
        <View style={addStyles.headerRow}>
          <TouchableOpacity
            style={addStyles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityLabel="Back"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={addStyles.headerTitle}>{isEditing ? 'Edit Input' : 'Add New Input'}</Text>
        </View>
      </View>

      {/* Scroll Form Container */}
      <ScrollView
        style={addStyles.scroll}
        contentContainerStyle={addStyles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Basic Info */}
        <Text style={addStyles.sectionTitle}>Basic Info</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Input name <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={inputName}
              onChangeText={setInputName}
              placeholderTextColor={adminColors.placeholder}
            />
            {fieldError('name')}
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              {t('inputsCatalog.form.code')} <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={inputCode}
              onChangeText={setInputCode}
              autoCapitalize="characters"
              placeholderTextColor={adminColors.placeholder}
            />
            {fieldError('code')}
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Referred Pest & Disease <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() =>
                openPicker(
                  'Select Pest & Disease',
                  [
                    'Late Blight (Tomato)',
                    'Early Blight (Potato)',
                    'Powdery Mildew',
                    'Aphids & Thrips',
                    'Root Rot Complex',
                    'Fruit Borer',
                    'General Protection',
                  ],
                  setPestDisease
                )
              }
              activeOpacity={0.8}
            >
              <Text
                style={[
                  addStyles.selectText,
                  !pestDisease && addStyles.selectPlaceholder,
                ]}
              >
                {pestDisease || 'Select...'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Input category <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() =>
                openPicker(
                  'Select Category',
                  [
                    'Pest control',
                    'Soil input',
                    'Bio-fungicide',
                    'Bio-bactericide',
                    'Bio-insecticide',
                    'Growth promoter',
                    'Botanical extract',
                  ],
                  setInputCategory
                )
              }
              activeOpacity={0.8}
            >
              <Text
                style={[
                  addStyles.selectText,
                  !inputCategory && addStyles.selectPlaceholder,
                ]}
              >
                {inputCategory || 'Select...'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
            {fieldError('category')}
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>{t('inputsCatalog.form.inputType')}</Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() => {
                const labels = INPUT_TYPES.map((code) => t(`inputsCatalog.inputType.${code}`));
                openPicker(t('inputsCatalog.form.selectInputType'), [t('inputsCatalog.form.none'), ...labels], (label) => {
                  const idx = labels.indexOf(label);
                  setInputType(idx >= 0 ? INPUT_TYPES[idx]! : '');
                });
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={[addStyles.selectText, !inputType && addStyles.selectPlaceholder]}>
                {(() => {
                  const key = inputTypeKey(inputType);
                  return key ? t(key) : t('inputsCatalog.form.select');
                })()}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Manufacturer / supplier <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={manufacturer}
              onChangeText={setManufacturer}
              placeholderTextColor={adminColors.placeholder}
            />
            {fieldError('manufacturer')}
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Product / registration ID (optional)</Text>
            <TextInput
              style={addStyles.textInput}
              value={registrationId}
              onChangeText={setRegistrationId}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Description</Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Validity date (if one applies)</Text>
            <View style={addStyles.dateBox}>
              <TextInput
                style={addStyles.dateInput}
                placeholder="dd-mm-yyyy"
                placeholderTextColor={adminColors.placeholder}
                value={validityDate}
                onChangeText={setValidityDate}
              />
              <TouchableOpacity
                onPress={() => setValidityCalendarOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Pick validity date"
              >
                <CalendarIcon size={18} color={adminColors.muted} />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Section 2: Composition & Usage */}
        <Text style={addStyles.sectionTitle}>Composition & Usage</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Ingredients or composition</Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={composition}
              onChangeText={setComposition}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Approved usage purpose <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={usagePurpose}
              onChangeText={setUsagePurpose}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Applicable crops (none selected means every crop)</Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() =>
                openPicker(
                  'Select Applicable Crops',
                  ['All crops', 'Tomato, Cabbage', 'Potato, Tomato', 'Root crops', 'All vegetables'],
                  setApplicableCrops
                )
              }
              activeOpacity={0.8}
            >
              <Text
                style={[
                  addStyles.selectText,
                  !applicableCrops && addStyles.selectPlaceholder,
                ]}
              >
                {applicableCrops || 'Select...'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={addStyles.twoColRow}>
            <View style={addStyles.colLeft}>
              <Text style={addStyles.label}>Dosage</Text>
              <TextInput
                style={addStyles.textInput}
                value={dosage}
                onChangeText={setDosage}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            <View style={addStyles.colRight}>
              <Text style={addStyles.label}>Unit</Text>
              <TouchableOpacity
                style={addStyles.selectBox}
                onPress={() =>
                  openPicker('Select Unit', [...DOSAGE_UNIT_OPTIONS], setUnit)
                }
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    addStyles.selectText,
                    !unit && addStyles.selectPlaceholder,
                  ]}
                >
                  {unit || 'Select...'}
                </Text>
                <ChevronDownIcon size={16} color={adminColors.muted} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Application method</Text>
            <TextInput
              style={addStyles.textInput}
              value={applicationMethod}
              onChangeText={setApplicationMethod}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.twoColRow}>
            <View style={addStyles.colLeft}>
              <Text style={addStyles.label}>{t('inputsCatalog.form.defaultUnit')}</Text>
              <TouchableOpacity
                style={addStyles.selectBox}
                onPress={() => {
                  const labels = INPUT_UNITS.map((code) => t(`inputsCatalog.unit.${code}`));
                  openPicker(t('inputsCatalog.form.selectDefaultUnit'), [t('inputsCatalog.form.none'), ...labels], (label) => {
                    const idx = labels.indexOf(label);
                    setDefaultUnit(idx >= 0 ? INPUT_UNITS[idx]! : '');
                  });
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[addStyles.selectText, !defaultUnit && addStyles.selectPlaceholder]}>
                  {(() => {
                    const key = inputUnitKey(defaultUnit);
                    return key ? t(key) : t('inputsCatalog.form.select');
                  })()}
                </Text>
                <ChevronDownIcon size={16} color={adminColors.muted} />
              </TouchableOpacity>
            </View>

            <View style={addStyles.colRight}>
              <Text style={addStyles.label}>{t('inputsCatalog.form.phiDays')}</Text>
              <TextInput
                style={addStyles.textInput}
                value={phiDays}
                onChangeText={setPhiDays}
                keyboardType="number-pad"
                placeholderTextColor={adminColors.placeholder}
              />
              {fieldError('phiDays')}
            </View>
          </View>

          <View style={addStyles.twoColRow}>
            <View style={addStyles.colLeft}>
              <Text style={addStyles.label}>{t('inputsCatalog.form.nitrogen')}</Text>
              <TextInput
                style={addStyles.textInput}
                value={nitrogenPct}
                onChangeText={setNitrogenPct}
                keyboardType="decimal-pad"
                placeholderTextColor={adminColors.placeholder}
              />
              {fieldError('nitrogenPct')}
            </View>
            <View style={addStyles.colLeft}>
              <Text style={addStyles.label}>{t('inputsCatalog.form.phosphorus')}</Text>
              <TextInput
                style={addStyles.textInput}
                value={phosphorusPct}
                onChangeText={setPhosphorusPct}
                keyboardType="decimal-pad"
                placeholderTextColor={adminColors.placeholder}
              />
              {fieldError('phosphorusPct')}
            </View>
            <View style={addStyles.colRight}>
              <Text style={addStyles.label}>{t('inputsCatalog.form.potassium')}</Text>
              <TextInput
                style={addStyles.textInput}
                value={potassiumPct}
                onChangeText={setPotassiumPct}
                keyboardType="decimal-pad"
                placeholderTextColor={adminColors.placeholder}
              />
              {fieldError('potassiumPct')}
            </View>
          </View>
          {total !== null ? (
            <View style={addStyles.fieldGroup}>
              <Text style={addStyles.hintText}>
                {t('inputsCatalog.form.npkTotalHint', { total: formatNpkTotal(total) })}
              </Text>
              {fieldError('npkTotal')}
            </View>
          ) : null}

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Frequency, if established</Text>
            <TextInput
              style={addStyles.textInput}
              value={frequency}
              onChangeText={setFrequency}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Restrictions, incompatibilities and safety instructions</Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={safetyInstructions}
              onChangeText={setSafetyInstructions}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>
        </View>

        {/* Section 3: Documents */}
        <Text style={addStyles.sectionTitle}>Documents</Text>
        <View style={addStyles.uploadCard}>
          <UploadTrayIcon size={32} color={adminColors.muted} />
          <Text style={addStyles.uploadTitle}>Upload supporting document</Text>
          <Text style={addStyles.uploadSubtitle}>
            Save the draft first, then add the product label and supporting documents.
          </Text>
        </View>

        <View style={{ height: 85 }} />
      </ScrollView>

      {/* Pinned Bottom Save Button */}
      <View style={addStyles.bottomBar}>
        {formError ? <Text style={addStyles.formErrorText}>{formError}</Text> : null}
        <TouchableOpacity
          style={[addStyles.saveBtn, (isPending || !canManage) && addStyles.actionUnavailable]}
          disabled={isPending || !canManage}
          onPress={onSubmit}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled: isPending || !canManage }}
        >
          <Text style={addStyles.saveBtnText}>{isEditing ? 'Save Changes' : 'Save'}</Text>
        </TouchableOpacity>
      </View>

      {/* Picker Sheet Modal */}
      <Modal
        visible={showPickerModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPickerModal(false)}
      >
        <View style={addStyles.modalBackdrop}>
          <Pressable
            style={addStyles.modalDismissArea}
            onPress={() => setShowPickerModal(false)}
          />
          <View style={addStyles.modalSheet}>
            <Text style={addStyles.pickerSheetTitle}>{pickerModalTitle}</Text>
            {pickerModalOptions.map((opt) => (
              <TouchableOpacity
                key={opt}
                style={addStyles.pickerOptionRow}
                onPress={() => {
                  pickerOnSelect(opt);
                  setShowPickerModal(false);
                }}
                activeOpacity={0.7}
              >
                <Text style={addStyles.pickerOptionText}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      <AdminCalendarPickerModal
        visible={validityCalendarOpen}
        value={validityDate}
        onSelect={setValidityDate}
        onClose={() => setValidityCalendarOpen(false)}
      />
    </View>
  );
}

export function EditInputScreen(props: AddNewInputScreenProps): React.JSX.Element {
  return <AddNewInputScreen {...props} isEditing={true} />;
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    flex: 1,
    marginLeft: adminSpacing.xs,
  },
  headerAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    minHeight: tokens.size.adminButtonHeight,
    marginBottom: adminSpacing.sm,
    gap: adminSpacing.xs,
    ...adminShadow.sm,
  },
  searchInput: {
    flex: 1,
    paddingHorizontal: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  filterBtn: {
    padding: adminSpacing.xs,
  },
  recordsCount: {
    ...adminType.rowMeta,
    color: adminColors.ink,
    marginHorizontal: 4,
    marginVertical: adminSpacing.sm,
  },
  inputCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  inputCardTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  cardLineMeta: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    lineHeight: 18,
    marginBottom: 4,
  },
  badge: {
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgeApproved: {
    backgroundColor: adminColors.success.bg,
  },
  badgeTextApproved: {
    color: adminColors.success.text,
  },
  badgePending: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeTextPending: {
    color: adminColors.warning.text,
  },
  badgeInactive: {
    backgroundColor: adminColors.canvas,
  },
  badgeTextInactive: {
    color: adminColors.muted,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 22,
    marginTop: 10,
  },
  actionLink: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  bottomSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.xl,
    paddingTop: adminSpacing.xl,
    paddingBottom: adminSpacing.xl + 20,
  },
  filtersModalTitle: {
    ...adminType.title,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.lg,
  },
  filterFieldLabel: {
    ...adminType.caption,
    color: adminColors.ink,
    marginBottom: adminSpacing.xs,
  },
  statusChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.xsSm,
    marginBottom: adminSpacing.xl,
  },
  statusChip: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
  },
  statusChipActive: {
    backgroundColor: adminColors.brandTint,
    borderColor: adminColors.brand,
  },
  statusChipText: {
    ...adminType.caption,
    color: adminColors.ink,
  },
  statusChipTextActive: {
    color: adminColors.brand,
    fontWeight: '700',
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
  },
  modalApplyBtn: {
    flex: 1,
    height: 46,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalApplyBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  modalResetBtn: {
    flex: 1,
    height: 46,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalResetBtnText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
});

const addStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.xs,
  },
  backBtn: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  sectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
    paddingHorizontal: 2,
  },
  cardContainer: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  fieldGroup: {
    marginBottom: 14,
  },
  label: {
    ...adminType.readableLabel,
    color: adminColors.ink,
    marginBottom: adminSpacing.xsSm,
  },
  requiredStar: {
    color: adminColors.danger.text,
    fontWeight: '800',
  },
  textInput: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    minHeight: tokens.size.adminButtonHeight,
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  multilineInput: {
    minHeight: tokens.size.adminButtonHeight * 2 + adminSpacing.sm,
    textAlignVertical: 'top',
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    minHeight: tokens.size.adminButtonHeight,
  },
  selectText: {
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  selectPlaceholder: {
    color: adminColors.placeholder,
  },
  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    minHeight: tokens.size.adminButtonHeight,
  },
  dateInput: {
    flex: 1,
    ...adminType.readableBody,
    color: adminColors.ink,
    paddingVertical: adminSpacing.xs,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    marginBottom: 14,
  },
  colLeft: {
    flex: 1,
  },
  colRight: {
    flex: 1,
  },
  uploadCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 32,
    paddingHorizontal: adminSpacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  uploadTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginTop: 14,
    marginBottom: 6,
  },
  uploadSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 10,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm + 2,
    paddingBottom: adminSpacing.lg + 4,
  },
  saveBtn: {
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  saveBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.xl,
    paddingTop: adminSpacing.xl,
    paddingBottom: adminSpacing.xl + 20,
  },
  pickerSheetTitle: {
    ...adminType.title,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.md,
  },
  pickerOptionRow: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  pickerOptionText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
  },
  actionUnavailable: {
    opacity: 0.5,
  },
  unavailableNote: {
    ...adminType.caption,
    color: adminColors.muted,
    textAlign: 'center',
    marginTop: adminSpacing.xs,
  },
  // Inline validation text: the requiredStar colour on the caption type.
  errorText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    marginTop: adminSpacing.xs,
  },
  formErrorText: {
    ...adminType.caption,
    color: adminColors.danger.text,
    textAlign: 'center',
    marginBottom: adminSpacing.xs,
  },
  // The N+P+K total hint: same look as unavailableNote, left-aligned.
  hintText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
});
