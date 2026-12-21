import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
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
import {
  createTreatmentGuide,
  listPestLibrary,
  updateTreatmentGuide,
  type TreatmentGuideView,
  type UpdateTreatmentGuideDto,
} from '../../api/pestLibrary';
import { adminKeys } from '../../api/queryKeys';
import { adminErrorKey } from '../../api/errors';
import { useAdminInputs } from '../../api/inputsHooks';
import { useCropMasterList } from '../../api/produceHooks';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { PEST_LIBRARY_MODULE } from './PestLibraryScreen';
import {
  PEST_LIST_LIMIT,
  buildGuideCreate,
  buildGuidePatch,
  cropPickerOptions,
  guideFormFromView,
  pestListQuery,
  validateGuideForm,
  type GuideFormValues,
} from './pestFormLogic';
import {
  type ApplicationTreatmentGuideItem,
  TREATMENT_GUIDES_MODULE,
} from './ApplicationTreatmentGuidesScreen';
import {
  BackArrowIcon,
  ChevronDownIcon,
} from './inputsIcons';

export interface ApplicationGuideDraft {
  id?: string;
  guideTitle: string;
  guideType: string;
  linkedInput: string;
  linkedPestDisease: string;
  applicableCrops: string;
  growingStage: string;
  applicationMethod: string;
  instructions: string;
  dosage: string;
  unit: string;
  timingFrequency: string;
  precautions: string;
  restrictions: string;
}

export interface AddNewGuideScreenProps {
  /** Fail closed: Save needs pest.library.manage; the crop picker needs admin.crop_taxonomy.manage. */
  can?: Can | undefined;
  onBack: () => void;
  onSave?: (draft: ApplicationGuideDraft) => void;
  initialGuide?: ApplicationTreatmentGuideItem | ApplicationGuideDraft | null | undefined;
  isEditing?: boolean;
}

type GuidePickerKind = 'guideType' | 'input' | 'pest' | 'crop' | 'stage' | 'unit';

interface PickerOption {
  value: string;
  label: string;
}

const GUIDE_TYPE_OPTIONS = ['Preventive', 'Curative', 'Integrated Pest Management', 'Nutritional', 'Organic Treatment'];
const GROWING_STAGE_OPTIONS = [
  'Vegetative stage',
  'Flowering stage',
  'Fruiting stage',
  'Seedling stage',
  'Maturity stage',
  'All stages',
];
const UNIT_OPTIONS = ['mL/L', 'g/L', 'L/acre', 'kg/acre', 'g/plant', 'mL/plant'];
const asOptions = (values: readonly string[]): PickerOption[] => values.map((v) => ({ value: v, label: v }));

export function AddNewGuideScreen({
  can,
  onBack,
  onSave,
  initialGuide,
  isEditing = false,
}: AddNewGuideScreenProps): React.JSX.Element {
  const guideItem = initialGuide as (ApplicationTreatmentGuideItem & Partial<ApplicationGuideDraft>) | undefined;
  const raw = guideItem?.raw;
  const canManage = can?.('pest.library.manage') === true;
  /** The crop master list needs admin.crop_taxonomy.manage (Farmer Admin lacks it): then the crop is read-only. */
  const cropsEditable = can?.('admin.crop_taxonomy.manage') === true;
  const canViewInputs = can?.('inputs.catalog.view') === true;
  const canViewPests = can?.('pest.library.view') === true;
  // Edit starts from the server row; create starts empty (no sample text).
  const [initialForm] = useState(() => guideFormFromView(isEditing ? raw : undefined, guideItem?.guideType ?? ''));

  // Section 1: Overview
  const [guideTitle, setGuideTitle] = useState(initialForm.title);
  const [guideType, setGuideType] = useState(initialForm.guideType);
  const [inputId, setInputId] = useState<string | null>(initialForm.inputId);
  const [pestId, setPestId] = useState<string | null>(initialForm.pestId);
  const [cropId, setCropId] = useState<string | null>(initialForm.cropId);
  const [cropName, setCropName] = useState<string | null>(initialForm.cropName);
  const [growingStage, setGrowingStage] = useState(initialForm.growingStage);

  // Section 2: Instructions
  const [applicationMethod, setApplicationMethod] = useState(initialForm.applicationMethod);
  const [instructions, setInstructions] = useState(initialForm.instructions);
  const [dosage, setDosage] = useState(initialForm.dosage);
  const [unit, setUnit] = useState(initialForm.unit);
  const [timingFrequency, setTimingFrequency] = useState(initialForm.frequency);

  // Section 3: Safety & restrictions
  const [precautions, setPrecautions] = useState(initialForm.precautions);
  const [restrictions, setRestrictions] = useState(initialForm.restrictions);

  // Dropdown Picker Modal; option lists load the first time their picker opens (or to name a linked row).
  const [pickerKind, setPickerKind] = useState<GuidePickerKind | null>(null);
  const [inputsWanted, setInputsWanted] = useState(false);
  const [pestsWanted, setPestsWanted] = useState(false);
  const [cropsWanted, setCropsWanted] = useState(false);

  const approvedInputs = useAdminInputs(
    { status: 'APPROVED', limit: PEST_LIST_LIMIT },
    { enabled: canViewInputs && (inputsWanted || inputId !== null) },
  );
  const pestQuery = pestListQuery(false);
  const pestsQuery = useAdminQuery(
    adminKeys.scoped(PEST_LIBRARY_MODULE, undefined, { resource: 'list', ...pestQuery }),
    (signal) => listPestLibrary(pestQuery, signal),
    { enabled: canViewPests && (pestsWanted || pestId !== null) },
  );
  const cropMaster = useCropMasterList({ enabled: cropsEditable && cropsWanted });

  const inputLabel =
    inputId === null
      ? ''
      : approvedInputs.items.find((i) => i.id === inputId)?.name ??
        (approvedInputs.isLoading ? t('pestCatalog.picker.loading') : t('pestCatalog.guide.inputNotListed'));
  const pestLabel =
    pestId === null
      ? ''
      : pestsQuery.data?.items.find((p) => p.id === pestId)?.name ??
        (pestsQuery.isLoading ? t('pestCatalog.picker.loading') : t('pestCatalog.guide.pestNotListed'));

  const openPicker = (kind: GuidePickerKind) => {
    if (kind === 'input') setInputsWanted(true);
    if (kind === 'pest') setPestsWanted(true);
    if (kind === 'crop') setCropsWanted(true);
    setPickerKind(kind);
  };

  /** Rows for the open picker; `clear` adds a "None" row for an optional link; `state` is a loading / error / empty line. */
  const picker = useMemo((): {
    title: string;
    options: PickerOption[];
    clear: boolean;
    state: string | null;
    onSelect: (option: PickerOption | null) => void;
  } | null => {
    switch (pickerKind) {
      case 'guideType':
        return {
          title: 'Select Guide Type',
          options: asOptions(GUIDE_TYPE_OPTIONS),
          clear: false,
          state: null,
          onSelect: (o) => setGuideType(o?.value ?? ''),
        };
      case 'input': {
        const options = approvedInputs.items.map((i) => ({ value: i.id, label: i.name }));
        return {
          title: 'Select Linked Input',
          options,
          clear: true,
          state: !canViewInputs
            ? t('pestCatalog.picker.noInputAccess')
            : approvedInputs.isLoading
              ? t('pestCatalog.picker.loading')
              : approvedInputs.error
                ? t('pestCatalog.picker.loadError')
                : options.length === 0
                  ? t('pestCatalog.picker.emptyInputs')
                  : null,
          onSelect: (o) => setInputId(o?.value ?? null),
        };
      }
      case 'pest': {
        const options = (pestsQuery.data?.items ?? []).map((p) => ({ value: p.id, label: p.name }));
        return {
          title: 'Select Linked Pest or Disease',
          options,
          clear: true,
          state: pestsQuery.isLoading
            ? t('pestCatalog.picker.loading')
            : pestsQuery.isError
              ? t('pestCatalog.picker.loadError')
              : options.length === 0
                ? t('pestCatalog.picker.emptyPests')
                : null,
          onSelect: (o) => setPestId(o?.value ?? null),
        };
      }
      case 'crop': {
        const options = cropPickerOptions(cropMaster.data?.items ?? [], cropId ? [cropId] : []).map((c) => ({
          value: c.id,
          label: c.name,
        }));
        return {
          title: 'Select Applicable Crops',
          options,
          clear: true,
          state: cropMaster.isLoading
            ? t('pestCatalog.crops.loading')
            : cropMaster.isError
              ? t('pestCatalog.crops.loadError')
              : options.length === 0
                ? t('pestCatalog.crops.empty')
                : null,
          onSelect: (o) => {
            setCropId(o?.value ?? null);
            setCropName(o?.label ?? null);
          },
        };
      }
      case 'stage':
        return {
          title: 'Select Growing Stage',
          options: asOptions(GROWING_STAGE_OPTIONS),
          clear: true,
          state: null,
          onSelect: (o) => setGrowingStage(o?.value ?? ''),
        };
      case 'unit':
        return {
          title: 'Select Unit',
          options: asOptions(UNIT_OPTIONS),
          clear: true,
          state: null,
          onSelect: (o) => setUnit(o?.value ?? ''),
        };
      default:
        return null;
    }
  }, [
    pickerKind,
    approvedInputs.items,
    approvedInputs.isLoading,
    approvedInputs.error,
    canViewInputs,
    pestsQuery.data,
    pestsQuery.isLoading,
    pestsQuery.isError,
    cropMaster.data,
    cropMaster.isLoading,
    cropMaster.isError,
    cropId,
  ]);

  const createGuide = useAdminMutation({
    mutationFn: createTreatmentGuide,
    invalidates: [adminKeys.module(TREATMENT_GUIDES_MODULE)],
  });
  const updateGuide = useAdminMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateTreatmentGuideDto }) => updateTreatmentGuide(id, body),
    invalidates: [adminKeys.module(TREATMENT_GUIDES_MODULE)],
  });

  const handleSave = async () => {
    if (!canManage) return;
    const values: GuideFormValues = {
      title: guideTitle,
      guideType,
      inputId,
      pestId,
      cropId,
      cropName,
      growingStage,
      applicationMethod,
      instructions,
      dosage,
      unit,
      frequency: timingFrequency,
      precautions,
      restrictions,
    };
    if (validateGuideForm(values) !== null) {
      Alert.alert('Missing details', 'Guide title, guide type and instructions are required.');
      return;
    }

    try {
      let saved: TreatmentGuideView;
      if (isEditing) {
        if (!raw) {
          Alert.alert('Could not save guide', t('admin.error.generic'));
          return;
        }
        const body = buildGuidePatch(raw, values, { cropsEditable, initialGuideType: initialForm.guideType });
        if (Object.keys(body).length === 0) {
          Alert.alert(t('pestCatalog.form.nothingChanged'));
          return;
        }
        saved = await updateGuide.mutateAsync({ id: raw.id, body });
      } else {
        saved = await createGuide.mutateAsync(buildGuideCreate(values, { cropsEditable }));
      }

      const draft: ApplicationGuideDraft = {
        id: saved.id,
        guideTitle: saved.title,
        guideType,
        linkedInput: inputLabel,
        linkedPestDisease: pestLabel,
        applicableCrops: cropName ?? '',
        growingStage,
        applicationMethod,
        instructions,
        dosage,
        unit,
        timingFrequency,
        precautions,
        restrictions,
      };
      if (onSave) {
        onSave(draft);
      } else {
        onBack();
      }
    } catch (err) {
      Alert.alert('Could not save guide', t(adminErrorKey(err)));
    }
  };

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
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{isEditing ? 'Edit Guide' : 'Add New Guide'}</Text>
        </View>
      </View>

      {/* Scroll Form Container */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Overview */}
        <Text style={styles.sectionTitle}>Overview</Text>
        <View style={styles.cardContainer}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>
              Guide title <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={guideTitle}
              onChangeText={setGuideTitle}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>
              Guide type <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TouchableOpacity
              style={styles.selectBox}
              activeOpacity={0.75}
              onPress={() => openPicker('guideType')}
            >
              <Text style={[styles.selectText, !guideType && styles.selectPlaceholder]}>
                {guideType || 'Select'}
              </Text>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Linked input (approved only)</Text>
            <TouchableOpacity
              style={styles.selectBox}
              activeOpacity={0.75}
              onPress={() => openPicker('input')}
              testID="guide-input-select"
            >
              <Text style={[styles.selectText, !inputLabel && styles.selectPlaceholder]} numberOfLines={1}>
                {inputLabel || 'Select'}
              </Text>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
            <Text style={styles.subtextNote}>Only approved inputs are offered.</Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Linked pest or disease (published only)</Text>
            <TouchableOpacity
              style={styles.selectBox}
              activeOpacity={0.75}
              onPress={() => openPicker('pest')}
              testID="guide-pest-select"
            >
              <Text style={[styles.selectText, !pestLabel && styles.selectPlaceholder]} numberOfLines={1}>
                {pestLabel || 'Select'}
              </Text>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Applicable crops</Text>
            {cropsEditable ? (
              <TouchableOpacity
                style={styles.selectBox}
                activeOpacity={0.75}
                onPress={() => openPicker('crop')}
                testID="guide-crop-select"
              >
                <Text style={[styles.selectText, !cropName && styles.selectPlaceholder]} numberOfLines={1}>
                  {cropName || 'Select..'}
                </Text>
                <ChevronDownIcon size={18} color={adminColors.muted} />
              </TouchableOpacity>
            ) : (
              <>
                <View style={styles.selectBox} testID="guide-crop-readonly">
                  <Text style={[styles.selectText, !cropName && styles.selectPlaceholder]} numberOfLines={1}>
                    {cropName || t('pestCatalog.crops.noneSaved')}
                  </Text>
                </View>
                <Text style={styles.subtextNote}>{t('pestCatalog.guide.cropNoAccess')}</Text>
              </>
            )}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Growing stage (only if verified)</Text>
            <TouchableOpacity
              style={styles.selectBox}
              activeOpacity={0.75}
              onPress={() => openPicker('stage')}
            >
              <Text style={[styles.selectText, !growingStage && styles.selectPlaceholder]}>
                {growingStage || 'Select'}
              </Text>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Section 2: Instructions */}
        <Text style={styles.sectionTitle}>Instructions</Text>
        <View style={styles.cardContainer}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>
              Application method <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.textInput}
              value={applicationMethod}
              onChangeText={setApplicationMethod}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>
              Instructions <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              value={instructions}
              onChangeText={setInstructions}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.twoColRow}>
            <View style={styles.colLeft}>
              <Text style={styles.label}>Dosage</Text>
              <TextInput
                style={styles.textInput}
                value={dosage}
                onChangeText={setDosage}
                placeholderTextColor={adminColors.placeholder}
              />
            </View>
            <View style={styles.colRight}>
              <Text style={styles.label}>Unit</Text>
              <TouchableOpacity
                style={styles.selectBox}
                activeOpacity={0.75}
                onPress={() => openPicker('unit')}
              >
                <Text style={[styles.selectText, !unit && styles.selectPlaceholder]}>
                  {unit || 'Select'}
                </Text>
                <ChevronDownIcon size={18} color={adminColors.muted} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Timing / frequency</Text>
            <TextInput
              style={styles.textInput}
              value={timingFrequency}
              onChangeText={setTimingFrequency}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>
        </View>

        {/* Section 3: Safety & restrictions */}
        <Text style={styles.sectionTitle}>Safety & restrictions</Text>
        <View style={styles.cardContainer}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>
              Precautions <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              value={precautions}
              onChangeText={setPrecautions}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Restrictions and protective measures</Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              value={restrictions}
              onChangeText={setRestrictions}
              multiline
              numberOfLines={3}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>
        </View>

        {canManage ? (
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={() => void handleSave()}
            disabled={createGuide.isPending || updateGuide.isPending}
            activeOpacity={0.85}
            testID="guide-save"
          >
            <Text style={styles.saveBtnText}>{isEditing ? 'Save Changes' : 'Save Guide'}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.subtextNote} testID="guide-no-manage">
            {t('pestCatalog.form.noManage')}
          </Text>
        )}

        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={onBack}
          activeOpacity={0.85}
        >
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </TouchableOpacity>

        <View style={{ height: adminSpacing.xxxl }} />
      </ScrollView>

      {/* Picker Modal */}
      <Modal
        visible={picker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerKind(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setPickerKind(null)}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{picker?.title}</Text>
              <TouchableOpacity onPress={() => setPickerKind(null)} hitSlop={8}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            {picker?.clear ? (
              <TouchableOpacity
                style={styles.modalOption}
                onPress={() => {
                  picker.onSelect(null);
                  setPickerKind(null);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.modalOptionText}>{t('pestCatalog.picker.clear')}</Text>
              </TouchableOpacity>
            ) : null}
            {picker?.state ? <Text style={styles.subtextNote}>{picker.state}</Text> : null}
            <FlatList
              data={picker?.options ?? []}
              keyExtractor={(item) => item.value}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalOption}
                  onPress={() => {
                    picker?.onSelect(item);
                    setPickerKind(null);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalOptionText}>{item.label}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

export function EditGuideScreen(props: AddNewGuideScreenProps): React.JSX.Element {
  return <AddNewGuideScreen {...props} isEditing={true} />;
}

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
  subtextNote: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    marginTop: adminSpacing.xs,
    paddingHorizontal: 2,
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
  saveBtn: {
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: adminSpacing.sm,
  },
  saveBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  cancelBtn: {
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  cancelBtnText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: adminSpacing.lg,
  },
  modalContent: {
    width: '100%',
    maxHeight: '65%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    ...adminShadow.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: adminSpacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    marginBottom: adminSpacing.xs,
  },
  modalTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  modalCloseText: {
    ...adminType.title,
    color: adminColors.muted,
    paddingHorizontal: 4,
  },
  modalOption: {
    paddingVertical: 13,
    paddingHorizontal: adminSpacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  modalOptionText: {
    ...adminType.body,
    color: adminColors.ink,
  },
});
