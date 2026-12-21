import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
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
import { useAdminMutation, useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import {
  createPest,
  listPestLibrary,
  listTreatmentGuides,
  updatePest,
  type PestLibraryItem,
} from '../../api/pestLibrary';
import { adminErrorKey } from '../../api/errors';
import { useAdminInputs } from '../../api/inputsHooks';
import { useCropMasterList } from '../../api/produceHooks';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { AdminEmptyState } from '../warehouse/shared/AsyncStates';
import { TREATMENT_GUIDES_MODULE } from './ApplicationTreatmentGuidesScreen';
import {
  activeTogglePayload,
  buildPestCreate,
  buildPestPatch,
  cropPickerOptions,
  formatAdminDate,
  guideListQuery,
  pestFormFromItem,
  pestListQuery,
  selectedCropNames,
  toggleId,
  validatePestForm,
  type PestFormError,
} from './pestFormLogic';
import {
  BackArrowIcon,
  PlusIcon,
  SearchIcon,
  FilterSlidersIcon,
  ChevronDownIcon,
} from './inputsIcons';

// ─── Data Types ──────────────────────────────────────────────────────────────

export interface PestItem {
  id: string;
  name: string;
  scientificName?: string | undefined;
  type?: 'Pest' | 'Disease' | string | undefined;
  crop?: string | undefined;
  crops?: string | undefined;
  severity?: 'Low' | 'Medium' | 'High' | string | undefined;
  status: 'Published' | 'Draft' | string;
  riskPeriod?: string | undefined;
  updatedDate: string;
  metaLine?: string | undefined;
  symptoms?: string | undefined;
  treatment?: string | undefined;
  /** False once retired (BR-308); retired rows are listed only with "Include retired". */
  isActive?: boolean | undefined;
  /** The server row, so the edit form starts from real values. */
  raw?: PestLibraryItem | undefined;
}

// ─── API wiring ──────────────────────────────────────────────────────────────

/** Module segment of the pest library query keys; mutations invalidate by this prefix. */
export const PEST_LIBRARY_MODULE = 'pestLibrary';

/**
 * Maps one `/admin/pest-library` row to the screen's PestItem. Active rows are
 * 'Published'; a retired row (listed only with includeInactive) is 'Retired'.
 * There is no Draft state server-side (the Draft filter chip matches nothing).
 */
export function mapPestLibraryItem(item: PestLibraryItem): PestItem {
  const updatedDate = formatAdminDate(item.updatedAt);
  const crops = item.crops.join(', ');
  const metaLine = [
    item.category,
    crops,
    item.season ? `Risk: ${item.season}` : '',
    updatedDate ? `Updated ${updatedDate}` : '',
  ]
    .filter((part) => part.length > 0)
    .join(' · ');
  return {
    id: item.id,
    name: item.name,
    scientificName: item.scientificName ?? undefined,
    type: item.category,
    crop: item.crops[0],
    crops: crops || undefined,
    severity: item.riskLevel,
    status: item.isActive === false ? 'Retired' : 'Published',
    riskPeriod: item.season ?? undefined,
    updatedDate,
    metaLine,
    symptoms: item.symptoms[0],
    treatment: item.organicTreatments[0],
    isActive: item.isActive !== false,
    raw: item,
  };
}

// ─── Component Props ──────────────────────────────────────────────────────────

export interface PestLibraryScreenProps {
  /** Fail closed: without `can` nothing is listed and no write action is offered. */
  can?: Can | undefined;
  onBack: () => void;
  onAddNewPest?: () => void;
  onSelectPest?: (pest: PestItem) => void;
  onEditPest?: (pest: PestItem) => void;
}

export function PestLibraryScreen({
  can,
  onBack,
  onAddNewPest,
  onSelectPest,
  onEditPest,
}: PestLibraryScreenProps): React.JSX.Element {
  const canView = can?.('pest.library.view') === true;
  const canManage = can?.('pest.library.manage') === true;
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Published' | 'Draft'>('All');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [includeRetired, setIncludeRetired] = useState(false);

  const listQuery = pestListQuery(includeRetired);
  const pestsQuery = useAdminQuery(
    adminKeys.scoped(PEST_LIBRARY_MODULE, undefined, { resource: 'list', ...listQuery }),
    (signal) => listPestLibrary(listQuery, signal),
    { enabled: canView },
  );

  const toggleActive = useAdminMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updatePest(id, activeTogglePayload(isActive)),
    invalidates: [adminKeys.module(PEST_LIBRARY_MODULE)],
  });

  /** Retire / reactivate after an explicit confirm; nothing is sent on Cancel. */
  const confirmToggleActive = (item: PestItem) => {
    const active = item.isActive !== false;
    Alert.alert(
      t(active ? 'pestCatalog.retire.pestTitle' : 'pestCatalog.reactivate.pestTitle', { name: item.name }),
      t(active ? 'pestCatalog.retire.pestBody' : 'pestCatalog.reactivate.pestBody'),
      [
        { text: t('pestCatalog.action.cancel'), style: 'cancel' },
        {
          text: t(active ? 'pestCatalog.action.retire' : 'pestCatalog.action.reactivate'),
          style: active ? 'destructive' : 'default',
          onPress: () =>
            toggleActive.mutate(
              { id: item.id, isActive: active },
              { onError: (err) => Alert.alert(t('pestCatalog.error.saveTitle'), t(adminErrorKey(err))) },
            ),
        },
      ],
    );
  };
  const pests = useMemo(
    () => (pestsQuery.data?.items ?? []).map(mapPestLibraryItem),
    [pestsQuery.data],
  );

  const filteredPests = pests.filter((pest) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      pest.name.toLowerCase().includes(q) ||
      (pest.scientificName && pest.scientificName.toLowerCase().includes(q)) ||
      (pest.crops && pest.crops.toLowerCase().includes(q)) ||
      (pest.type && pest.type.toLowerCase().includes(q));

    const matchesStatus = statusFilter === 'All' || pest.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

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

          <Text style={styles.headerTitle}>Pest & Disease Library</Text>

          {canManage ? (
            <TouchableOpacity
              style={styles.headerAddBtn}
              onPress={onAddNewPest}
              activeOpacity={0.8}
              accessibilityLabel="Add new pest or disease"
              testID="pest-add"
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
      >
        {!canView ? (
          <AdminEmptyState
            title={t('pestCatalog.list.noAccess.title')}
            subtitle={t('pestCatalog.list.noAccess.body')}
            variant="compact"
            testID="pest-no-access"
          />
        ) : (
        <>
        {/* Search Bar with Filter Sliders Icon */}
        <View style={styles.searchBar}>
          <SearchIcon size={18} color={adminColors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search common or scientific name"
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          <TouchableOpacity
            style={styles.filterBtn}
            onPress={() => setShowFilterModal(true)}
            activeOpacity={0.7}
            accessibilityLabel="Filter records"
          >
            <FilterSlidersIcon size={20} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        {/* Include retired toggle (sends includeInactive=true) */}
        <View style={styles.statusChipsRow}>
          <TouchableOpacity
            style={[styles.statusChip, includeRetired && styles.statusChipActive]}
            onPress={() => setIncludeRetired((v) => !v)}
            activeOpacity={0.8}
            accessibilityRole="switch"
            accessibilityState={{ checked: includeRetired }}
            testID="pest-include-retired"
          >
            <Text style={[styles.statusChipText, includeRetired && styles.statusChipTextActive]}>
              {t('pestCatalog.filter.includeRetired')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Records Count */}
        {pestsQuery.isLoading ? (
          <ActivityIndicator color={adminColors.brand} style={{ marginVertical: adminSpacing.md }} />
        ) : pestsQuery.isError ? (
          <TouchableOpacity onPress={() => void pestsQuery.refetch()} activeOpacity={0.7} testID="pest-retry">
            <Text style={styles.recordsCount}>Could not load the library. Tap to retry.</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.recordsCount}>{filteredPests.length} records</Text>
        )}

        {!pestsQuery.isLoading && !pestsQuery.isError && filteredPests.length === 0 ? (
          <AdminEmptyState
            title={pests.length === 0 ? t('pestCatalog.list.empty.title') : t('pestCatalog.list.empty.filtered')}
            subtitle={pests.length === 0 ? t('pestCatalog.list.empty.subtitle') : undefined}
            variant="compact"
            testID="pest-empty"
          />
        ) : null}

        {/* Pest / Disease Cards List */}
        {filteredPests.map((item) => {
          const isRetired = item.isActive === false;
          const isPublished = !isRetired && item.status === 'Published';
          const isDraft = isRetired || item.status === 'Draft';

          return (
            <TouchableOpacity
              key={item.id}
              style={styles.pestCard}
              onPress={() => onSelectPest && onSelectPest(item)}
              activeOpacity={0.85}
            >
              <View style={styles.cardTopRow}>
                <Text style={styles.cardTitle}>{item.name}</Text>
                <View
                  style={[
                    styles.badge,
                    isPublished && styles.badgePublished,
                    isDraft && styles.badgeDraft,
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      isPublished && styles.badgeTextPublished,
                      isDraft && styles.badgeTextDraft,
                    ]}
                  >
                    {isRetired ? t('pestCatalog.badge.retired') : item.status}
                  </Text>
                </View>
              </View>

              {item.scientificName ? (
                <Text style={styles.scientificName}>{item.scientificName}</Text>
              ) : null}

              {item.metaLine ? <Text style={styles.cardLineMeta}>{item.metaLine}</Text> : null}

              <View style={styles.actionsRow}>
                <TouchableOpacity
                  onPress={() => onSelectPest && onSelectPest(item)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.actionLink}>View</Text>
                </TouchableOpacity>

                {canManage ? (
                  <TouchableOpacity
                    onPress={() => onEditPest?.(item)}
                    activeOpacity={0.7}
                    testID={`pest-edit-${item.id}`}
                  >
                    <Text style={styles.actionLink}>Edit</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  onPress={() =>
                    Alert.alert(
                      `${item.name} History`,
                      [
                        t('pestCatalog.history.recordId', { id: item.id }),
                        formatAdminDate(item.raw?.createdAt)
                          ? t('pestCatalog.history.created', { date: formatAdminDate(item.raw?.createdAt) })
                          : '',
                        item.updatedDate ? t('pestCatalog.history.updated', { date: item.updatedDate }) : '',
                      ]
                        .filter((line) => line.length > 0)
                        .join('\n'),
                    )
                  }
                  activeOpacity={0.7}
                >
                  <Text style={styles.actionLink}>History</Text>
                </TouchableOpacity>

                {canManage ? (
                  <TouchableOpacity
                    onPress={() => confirmToggleActive(item)}
                    disabled={toggleActive.isPending}
                    activeOpacity={0.7}
                    testID={`pest-toggle-${item.id}`}
                  >
                    <Text style={styles.actionLink}>
                      {isRetired ? t('pestCatalog.action.reactivate') : t('pestCatalog.action.retire')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
        </>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>

      {/* Filters Sheet Modal */}
      <Modal
        visible={showFilterModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowFilterModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setShowFilterModal(false)} />
          <View style={styles.bottomSheet}>
            <Text style={styles.filtersModalTitle}>Filter Library</Text>

            <Text style={styles.filterFieldLabel}>Status</Text>
            <View style={styles.statusChipsRow}>
              {(['All', 'Published', 'Draft'] as const).map((st) => {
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
                onPress={() => setShowFilterModal(false)}
                activeOpacity={0.85}
              >
                <Text style={styles.modalApplyBtnText}>Apply</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalResetBtn}
                onPress={() => {
                  setStatusFilter('All');
                  setSearchQuery('');
                  setShowFilterModal(false);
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

// ─── Add New Pest Screen ────────────────────────────────────────────────────

export interface AddNewPestScreenProps {
  /** Fail closed: Save needs pest.library.manage; the crop picker needs admin.crop_taxonomy.manage. */
  can?: Can | undefined;
  onBack: () => void;
  onSave?: (pest: Partial<PestItem>) => void;
  initialPest?: PestItem | null | undefined;
  isEditing?: boolean;
}

type PestPickerKind = 'category' | 'organic' | 'guide';

/** "Pest or disease" choices (category is free text on the server; an existing value outside this list still shows). */
const PEST_CATEGORY_OPTIONS = ['Disease', 'Pest', 'Nematode', 'Weed'];

export function AddNewPestScreen({
  can,
  onBack,
  onSave,
  initialPest,
  isEditing = false,
}: AddNewPestScreenProps): React.JSX.Element {
  const canManage = can?.('pest.library.manage') === true;
  /** The crop master list needs admin.crop_taxonomy.manage (Farmer Admin lacks it): then crops are read-only. */
  const cropsEditable = can?.('admin.crop_taxonomy.manage') === true;
  const canViewInputs = can?.('inputs.catalog.view') === true;
  const canViewGuides = can?.('pest.library.view') === true;
  const raw = initialPest?.raw;
  const [initialForm] = useState(() => pestFormFromItem(isEditing ? raw : undefined));

  const [commonName, setCommonName] = useState(initialForm.name);
  const [scientificName, setScientificName] = useState(initialForm.scientificName);
  const [pestOrDisease, setPestOrDisease] = useState(initialForm.category);
  // Not stored by the server (used as symptoms on create only when "Visible symptoms" is empty).
  const [descriptionNotes, setDescriptionNotes] = useState(initialForm.descriptionNotes);
  // Not stored by the server.
  const [verificationSource, setVerificationSource] = useState('');

  const [selectedCropIds, setSelectedCropIds] = useState<string[]>(initialForm.cropIds);
  // Not stored by the server.
  const [affectedPlantParts, setAffectedPlantParts] = useState('');
  const [visibleSymptoms, setVisibleSymptoms] = useState(initialForm.symptomsText);
  // Not stored by the server.
  const [identificationIndicators, setIdentificationIndicators] = useState('');
  // Not stored by the server.
  const [similarConditions, setSimilarConditions] = useState('');

  const [knownRiskPeriod, setKnownRiskPeriod] = useState(initialForm.season);
  // Not stored by the server.
  const [growingConditions, setGrowingConditions] = useState('');
  // Not stored by the server.
  const [weatherRiskInfo, setWeatherRiskInfo] = useState('');
  const [severityGuidance, setSeverityGuidance] = useState(initialForm.riskLevel);

  const [preventivePractices, setPreventivePractices] = useState(initialForm.preventionText);
  const [organicTreatments, setOrganicTreatments] = useState<string[]>(initialForm.organicTreatments);
  // Not stored by the server.
  const [applicationGuide, setApplicationGuide] = useState('');
  // Not stored by the server.
  const [safetyPrecautions, setSafetyPrecautions] = useState('');
  const [recommendedTreatment, setRecommendedTreatment] = useState(initialForm.recommendedTreatment);
  const [intervalDays, setIntervalDays] = useState(initialForm.intervalDays);
  const [phiDays, setPhiDays] = useState(initialForm.phiDays);

  const [pickerKind, setPickerKind] = useState<PestPickerKind | null>(null);
  const [showCropPicker, setShowCropPicker] = useState(false);
  // Option lists load the first time their picker opens, not with the form.
  const [inputsWanted, setInputsWanted] = useState(false);
  const [guidesWanted, setGuidesWanted] = useState(false);
  const [cropsWanted, setCropsWanted] = useState(false);

  const approvedInputs = useAdminInputs(
    { status: 'APPROVED' },
    { enabled: canViewInputs && inputsWanted },
  );
  const guideQuery = guideListQuery(false);
  const guidesQuery = useAdminQuery(
    adminKeys.scoped(TREATMENT_GUIDES_MODULE, undefined, { ...guideQuery }),
    (signal) => listTreatmentGuides(guideQuery, signal),
    { enabled: canViewGuides && guidesWanted },
  );
  const cropMaster = useCropMasterList({ enabled: cropsEditable && cropsWanted });
  const cropItems = cropMaster.data?.items;
  const cropOptions = useMemo(
    () => cropPickerOptions(cropItems ?? [], selectedCropIds),
    [cropItems, selectedCropIds],
  );
  const cropNames = selectedCropNames(selectedCropIds, cropItems, {
    cropIds: initialForm.cropIds,
    crops: isEditing ? raw?.crops ?? [] : [],
  });

  const openPicker = (kind: PestPickerKind) => {
    if (kind === 'organic') setInputsWanted(true);
    if (kind === 'guide') setGuidesWanted(true);
    setPickerKind(kind);
  };
  const openCropPicker = () => {
    setCropsWanted(true);
    setShowCropPicker(true);
  };

  /** Rows for the open picker; `clear` adds a "None" row for optional fields. */
  const picker = useMemo((): {
    title: string;
    options: string[];
    clear: boolean;
    state: string | null;
    onSelect: (v: string | null) => void;
  } | null => {
    if (pickerKind === 'category') {
      return {
        title: 'Pest or Disease',
        options: PEST_CATEGORY_OPTIONS,
        clear: false,
        state: null,
        onSelect: (v) => setPestOrDisease(v ?? ''),
      };
    }
    if (pickerKind === 'organic') {
      const names = approvedInputs.items.map((i) => i.name);
      return {
        title: 'Organic Treatment',
        options: names,
        clear: true,
        state: !canViewInputs
          ? t('pestCatalog.picker.noInputAccess')
          : approvedInputs.isLoading
            ? t('pestCatalog.picker.loading')
            : approvedInputs.error
              ? t('pestCatalog.picker.loadError')
              : names.length === 0
                ? t('pestCatalog.picker.emptyInputs')
                : null,
        onSelect: (v) => setOrganicTreatments(v === null ? [] : [v]),
      };
    }
    if (pickerKind === 'guide') {
      const titles = (guidesQuery.data?.items ?? []).map((g) => g.title);
      return {
        title: 'Application Guide',
        options: titles,
        clear: true,
        state: guidesQuery.isLoading
          ? t('pestCatalog.picker.loading')
          : guidesQuery.isError
            ? t('pestCatalog.picker.loadError')
            : titles.length === 0
              ? t('pestCatalog.picker.emptyGuides')
              : null,
        onSelect: (v) => setApplicationGuide(v ?? ''),
      };
    }
    return null;
  }, [pickerKind, approvedInputs.items, approvedInputs.isLoading, approvedInputs.error, canViewInputs, guidesQuery.data, guidesQuery.isLoading, guidesQuery.isError]);

  const createMutation = useAdminMutation({
    mutationFn: (body: Parameters<typeof createPest>[0]) => createPest(body),
    // Refetch the library list so the new record shows up.
    invalidates: [adminKeys.module(PEST_LIBRARY_MODULE)],
  });
  const updateMutation = useAdminMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof updatePest>[1] }) => updatePest(id, body),
    invalidates: [adminKeys.module(PEST_LIBRARY_MODULE)],
  });

  const showFormError = (error: PestFormError) => {
    if (error === 'name') {
      Alert.alert('Common name required', 'Enter the common name (at least 2 characters).');
    } else if (error === 'category') {
      Alert.alert('Pest or disease required', 'Select whether this is a pest or a disease.');
    } else {
      const field = t(error === 'intervalDays' ? 'pestCatalog.form.intervalDays' : 'pestCatalog.form.phiDays');
      Alert.alert(t('pestCatalog.error.formTitle'), t('pestCatalog.error.daysInvalid', { field }));
    }
  };

  const onSaved = (saved: PestLibraryItem) => {
    if (onSave) {
      onSave(mapPestLibraryItem(saved));
    } else {
      onBack();
    }
  };
  const onSaveError = (err: unknown) => {
    Alert.alert(t('pestCatalog.error.saveTitle'), t(adminErrorKey(err)));
  };

  const handleSave = () => {
    if (!canManage) return;
    const values = {
      ...initialForm,
      name: commonName,
      scientificName,
      category: pestOrDisease,
      descriptionNotes,
      symptomsText: visibleSymptoms,
      season: knownRiskPeriod,
      riskLevel: severityGuidance,
      preventionText: preventivePractices,
      organicTreatments,
      recommendedTreatment,
      intervalDays,
      phiDays,
      cropIds: selectedCropIds,
    };
    const error = validatePestForm(values);
    if (error) {
      showFormError(error);
      return;
    }

    if (isEditing) {
      if (!raw) {
        Alert.alert(t('pestCatalog.error.saveTitle'), t('admin.error.generic'));
        return;
      }
      const body = buildPestPatch(raw, values, { cropsEditable });
      if (Object.keys(body).length === 0) {
        Alert.alert(t('pestCatalog.form.nothingChanged'));
        return;
      }
      updateMutation.mutate({ id: raw.id, body }, { onSuccess: onSaved, onError: onSaveError });
      return;
    }

    createMutation.mutate(buildPestCreate(values, { cropsEditable }), { onSuccess: onSaved, onError: onSaveError });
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
          <Text style={addStyles.headerTitle}>{isEditing ? 'Edit Pest/Disease' : 'Add New Pest/Disease'}</Text>
        </View>
      </View>

      {/* Scroll Form Container */}
      <ScrollView
        style={addStyles.scroll}
        contentContainerStyle={addStyles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Identification */}
        <Text style={addStyles.sectionTitle}>Identification</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Common name <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={commonName}
              onChangeText={setCommonName}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Scientific name (only when verified)</Text>
            <TextInput
              style={addStyles.textInput}
              value={scientificName}
              onChangeText={setScientificName}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Pest or disease <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() => openPicker('category')}
              activeOpacity={0.8}
            >
              <Text style={[addStyles.selectText, !pestOrDisease && addStyles.selectPlaceholder]}>
                {pestOrDisease || 'Select...'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Description and identification notes <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={descriptionNotes}
              onChangeText={setDescriptionNotes}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Verification source <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={verificationSource}
              onChangeText={setVerificationSource}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
            <Text style={addStyles.subtextNote}>
              Reference images and the approved documentation the entry comes from.
            </Text>
          </View>
        </View>

        {/* Section 2: Crops & symptoms */}
        <Text style={addStyles.sectionTitle}>Crops & symptoms</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Applicable crops</Text>
            {cropsEditable ? (
              <TouchableOpacity
                style={addStyles.selectBox}
                onPress={openCropPicker}
                activeOpacity={0.8}
                testID="pest-crops-select"
              >
                <Text
                  style={[addStyles.selectText, cropNames.length === 0 && addStyles.selectPlaceholder]}
                  numberOfLines={1}
                >
                  {cropNames.length > 0 ? cropNames.join(', ') : 'Select...'}
                </Text>
                <ChevronDownIcon size={16} color={adminColors.muted} />
              </TouchableOpacity>
            ) : (
              <>
                <View style={addStyles.selectBox} testID="pest-crops-readonly">
                  <Text
                    style={[addStyles.selectText, cropNames.length === 0 && addStyles.selectPlaceholder]}
                    numberOfLines={1}
                  >
                    {cropNames.length > 0 ? cropNames.join(', ') : t('pestCatalog.crops.noneSaved')}
                  </Text>
                </View>
                <Text style={addStyles.subtextNote}>{t('pestCatalog.crops.noAccess')}</Text>
              </>
            )}
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Affected plant parts</Text>
            <TextInput
              style={addStyles.textInput}
              value={affectedPlantParts}
              onChangeText={setAffectedPlantParts}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              Visible symptoms <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={addStyles.textInput}
              value={visibleSymptoms}
              onChangeText={setVisibleSymptoms}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Identification indicators</Text>
            <TextInput
              style={addStyles.textInput}
              value={identificationIndicators}
              onChangeText={setIdentificationIndicators}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Similar conditions or lookalikes (when verified)</Text>
            <TextInput
              style={addStyles.textInput}
              value={similarConditions}
              onChangeText={setSimilarConditions}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>
        </View>

        {/* Section 3: Seasonal risk */}
        <Text style={addStyles.sectionTitle}>Seasonal risk</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Known seasonal risk period</Text>
            <TextInput
              style={addStyles.textInput}
              value={knownRiskPeriod}
              onChangeText={setKnownRiskPeriod}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Relevant growing conditions</Text>
            <TextInput
              style={addStyles.textInput}
              value={growingConditions}
              onChangeText={setGrowingConditions}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Weather-based risk information (only from a verified source)</Text>
            <TextInput
              style={addStyles.textInput}
              value={weatherRiskInfo}
              onChangeText={setWeatherRiskInfo}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Severity guidance</Text>
            <TextInput
              style={addStyles.textInput}
              value={severityGuidance}
              onChangeText={setSeverityGuidance}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>
        </View>

        {/* Section 4: Prevention & management */}
        <Text style={addStyles.sectionTitle}>Prevention & management</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Preventive practices</Text>
            <TextInput
              style={addStyles.textInput}
              value={preventivePractices}
              onChangeText={setPreventivePractices}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Linked approved organic treatment</Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() => openPicker('organic')}
              activeOpacity={0.8}
            >
              <Text
                style={[addStyles.selectText, organicTreatments.length === 0 && addStyles.selectPlaceholder]}
                numberOfLines={1}
              >
                {organicTreatments.length > 0 ? organicTreatments.join(', ') : 'Select'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
            <Text style={addStyles.subtextNote}>Only approved inputs are offered.</Text>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Relevant application guide</Text>
            <TouchableOpacity
              style={addStyles.selectBox}
              onPress={() => openPicker('guide')}
              activeOpacity={0.8}
            >
              <Text style={[addStyles.selectText, !applicationGuide && addStyles.selectPlaceholder]}>
                {applicationGuide || 'Select'}
              </Text>
              <ChevronDownIcon size={16} color={adminColors.muted} />
            </TouchableOpacity>
            <Text style={addStyles.subtextNote}>Only published guides are offered.</Text>
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>Safety precautions and follow-up</Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={safetyPrecautions}
              onChangeText={setSafetyPrecautions}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>{t('pestCatalog.form.recommendedTreatment')}</Text>
            <TextInput
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={recommendedTreatment}
              onChangeText={setRecommendedTreatment}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>{t('pestCatalog.form.intervalDays')}</Text>
            <TextInput
              style={addStyles.textInput}
              value={intervalDays}
              onChangeText={setIntervalDays}
              keyboardType="number-pad"
              placeholderTextColor={adminColors.placeholder}
              testID="pest-interval-days"
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>{t('pestCatalog.form.phiDays')}</Text>
            <TextInput
              style={addStyles.textInput}
              value={phiDays}
              onChangeText={setPhiDays}
              keyboardType="number-pad"
              placeholderTextColor={adminColors.placeholder}
              testID="pest-phi-days"
            />
          </View>
        </View>

        <View style={{ height: 85 }} />
      </ScrollView>

      {/* Fixed Bottom Save Button (pest.library.manage only) */}
      <View style={addStyles.bottomBar}>
        {canManage ? (
          <TouchableOpacity
            style={addStyles.saveBtn}
            onPress={handleSave}
            disabled={createMutation.isPending || updateMutation.isPending}
            activeOpacity={0.85}
            testID="pest-save"
          >
            <Text style={addStyles.saveBtnText}>{isEditing ? 'Save Changes' : 'Save'}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={addStyles.subtextNote} testID="pest-no-manage">
            {t('pestCatalog.form.noManage')}
          </Text>
        )}
      </View>

      {/* Picker Sheet Modal */}
      <Modal
        visible={picker !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerKind(null)}
      >
        <View style={addStyles.modalBackdrop}>
          <Pressable style={addStyles.modalDismissArea} onPress={() => setPickerKind(null)} />
          <View style={[addStyles.modalSheet, addStyles.modalSheetBounded]}>
            <Text style={addStyles.pickerSheetTitle}>{picker?.title}</Text>
            <ScrollView style={addStyles.pickerScroll}>
              {picker?.clear ? (
                <TouchableOpacity
                  style={addStyles.pickerOptionRow}
                  onPress={() => {
                    picker.onSelect(null);
                    setPickerKind(null);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={addStyles.pickerOptionText}>{t('pestCatalog.picker.clear')}</Text>
                </TouchableOpacity>
              ) : null}
              {picker?.state ? <Text style={addStyles.subtextNote}>{picker.state}</Text> : null}
              {(picker?.options ?? []).map((opt) => (
                <TouchableOpacity
                  key={opt}
                  style={addStyles.pickerOptionRow}
                  onPress={() => {
                    picker?.onSelect(opt);
                    setPickerKind(null);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={addStyles.pickerOptionText}>{opt}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Crop multi-select (crop master; sends cropIds) */}
      <Modal
        visible={showCropPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCropPicker(false)}
      >
        <View style={addStyles.modalBackdrop}>
          <Pressable style={addStyles.modalDismissArea} onPress={() => setShowCropPicker(false)} />
          <View style={[addStyles.modalSheet, addStyles.modalSheetBounded]}>
            <Text style={addStyles.pickerSheetTitle}>{t('pestCatalog.crops.pickerTitle')}</Text>
            {cropMaster.isLoading ? (
              <Text style={addStyles.subtextNote}>{t('pestCatalog.crops.loading')}</Text>
            ) : cropMaster.isError ? (
              <>
                <Text style={addStyles.subtextNote}>{t('pestCatalog.crops.loadError')}</Text>
                <TouchableOpacity
                  style={addStyles.pickerOptionRow}
                  onPress={() => void cropMaster.refetch()}
                  activeOpacity={0.7}
                  testID="pest-crops-retry"
                >
                  <Text style={addStyles.pickerOptionText}>{t('pestCatalog.action.retry')}</Text>
                </TouchableOpacity>
              </>
            ) : cropOptions.length === 0 ? (
              <Text style={addStyles.subtextNote}>{t('pestCatalog.crops.empty')}</Text>
            ) : (
              <ScrollView style={addStyles.pickerScroll}>
                {cropOptions.map((crop) => {
                  const selected = selectedCropIds.includes(crop.id);
                  return (
                    <TouchableOpacity
                      key={crop.id}
                      style={[addStyles.pickerOptionRow, selected && addStyles.pickerOptionRowSelected]}
                      onPress={() => setSelectedCropIds((ids) => toggleId(ids, crop.id))}
                      activeOpacity={0.7}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      testID={`pest-crop-${crop.id}`}
                    >
                      <Text style={[addStyles.pickerOptionText, selected && addStyles.pickerOptionTextSelected]}>
                        {crop.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TouchableOpacity
              style={[addStyles.saveBtn, addStyles.pickerDoneBtn]}
              onPress={() => setShowCropPicker(false)}
              activeOpacity={0.85}
              testID="pest-crops-done"
            >
              <Text style={addStyles.saveBtnText}>{t('pestCatalog.action.done')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function EditPestScreen(props: AddNewPestScreenProps): React.JSX.Element {
  return <AddNewPestScreen {...props} isEditing={true} />;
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
  pestCard: {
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
    marginBottom: 4,
  },
  cardTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  scientificName: {
    ...adminType.caption,
    fontStyle: 'italic',
    color: adminColors.muted,
    marginBottom: 4,
  },
  cardLineMeta: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    lineHeight: 18,
    marginBottom: 8,
  },
  badge: {
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgePublished: {
    backgroundColor: adminColors.success.bg,
  },
  badgeTextPublished: {
    color: adminColors.success.text,
  },
  badgeDraft: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeTextDraft: {
    color: adminColors.warning.text,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 22,
    marginTop: 6,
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
    marginBottom: adminSpacing.md,
  },
  filterFieldLabel: {
    ...adminType.caption,
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  statusChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: adminSpacing.lg,
  },
  statusChip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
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
    marginTop: adminSpacing.sm,
  },
  modalApplyBtn: {
    flex: 1,
    height: 48,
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
    height: 48,
    borderRadius: adminRadius.md,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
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
  subtextNote: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginTop: adminSpacing.xsSm,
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
  // Long option lists (crops, inputs) scroll inside the sheet instead of running off screen.
  modalSheetBounded: {
    maxHeight: '80%',
  },
  pickerScroll: {
    flexShrink: 1,
  },
  // Selected crop row: the same tint / brand pair as the list's active status chip.
  pickerOptionRowSelected: {
    backgroundColor: adminColors.brandTint,
  },
  pickerOptionTextSelected: {
    color: adminColors.brand,
  },
  pickerDoneBtn: {
    marginTop: adminSpacing.md,
  },
});
