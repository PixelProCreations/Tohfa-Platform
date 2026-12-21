/**
 * Add / Edit Crop Type (M4-S28a inner screen), admin.crop_taxonomy.manage.
 *
 * The form is the Crops tab of the Farm Records "Add record" screen (field spec:
 * docs/antigravity/08a-farm-records-fields.md section 5), which is really the
 * crop-type MASTER record: basic information, botanical and classification,
 * growing information and the growth stages. The owner replaced the older
 * Add Crop Type design with it entirely.
 *
 * Create is POST /admin/crop-master, Edit is PATCH /admin/crop-master/{id} with
 * only the fields that changed (cropFormLogic.ts builds both bodies). The growth
 * stages become the crop's own milestone template on the server (BR-57b). Since
 * BR-264 they are not a fixed seven: a "Growth pattern" (GET /admin/crop-growth-patterns)
 * fills the list, and the admin then renames, times, reorders, removes or adds stages.
 *
 * The Section 1 "Upload Crop Image" control is wired (BR-263, ./CropImageField.tsx): sign + PUT as
 * CROP_IMAGE, then Save sends imageUploadId. It is the form's only upload: the owner removed the notes-row
 * image and document buttons (12/8), so no crop document is uploaded. The owner then removed the Notes box
 * itself (12/9): the form neither shows nor sends notes, so an edited crop keeps whatever notes it had.
 * Scientific name / family / classification / variety options come from GET /admin/crop-attribute-options
 * (every value already saved on a crop), plus "+ Add"; a typed value is saved on the crop, so the server offers
 * it next time. "Grades supported" is the fixed GRADE_1..GRADE_3 set (labels from i18n), with no "+ Add".
 * Suitable zone / soil option lists are the design's hard-coded ones, plus "+ Add".
 * Crop category (owner, 12/10): every category GET /catalog/categories returns, in its sortOrder, never a fixed set
 * (the old Vegetable / Fruit / Spice / Others chips could not reach Grains, Herbs & Greens or Dry Goods). The form
 * holds the category id; an edited crop's own category stays selectable even when the list no longer has it.
 * BR-307: editing an existing crop (with admin.crop_taxonomy.manage) also shows the "Reference values" card under the
 * Save / Cancel row (./CropReferenceValuesSection.tsx). It loads and saves on its own (GET / PUT
 * /admin/crop-master/{id}/reference-values) with its own Save button; Save Crop never sends it.
 */
import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import type { Can } from '../../permissions/can';
import { getLocale, t, type TranslationKey } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import {
  useCatalogCategories,
  useCreateCropMaster,
  useCropAttributeOptions,
  useCropGrowthPatterns,
  useUpdateCropMaster,
} from '../../api/produceHooks';
import type { CropGrowthPatternDto, CropSupportedGrade } from '../../api/produce';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { ChevronDownIcon, ChevronUpIcon, TrashIcon } from '../../components/AdminIcons';
import { BackArrowIcon } from './produceIcons';
import { localizedTaxonomyName } from './produceLogic';
import type { CropTypeItem } from './CropDataScreen';
import { CropImageField, useCropImage } from './CropImageField';
import { CropReferenceValuesSection } from './CropReferenceValuesSection';
import { isCropImageUploadIdRejected } from './cropImageUpload';
import {
  CROP_FIELD_MAX,
  GRADE_OPTIONS,
  SEASON_OPTIONS,
  SOIL_OPTIONS,
  STAGE_LIMITS,
  ZONE_OPTIONS,
  addStage,
  applyPattern,
  attributeOptionsFor,
  buildCreateBody,
  buildUpdateBody,
  cropFormFromSource,
  emptyCropForm,
  firstMissingRequired,
  hasAnyStageDays,
  isSupportedGrade,
  moveStage,
  offeredCategories,
  removeStage,
  renameStage,
  resolveCategoryId,
  sanitizeDays,
  setStageDays,
  stageTotal,
  validateStages,
  type AttributeField,
  type CategoryChoice,
  type CropFormValues,
  type RequiredField,
  type SeasonLabel,
  type StageProblem,
} from './cropFormLogic';

export interface AddCropTypeScreenProps {
  can: Can;
  crop?: CropTypeItem | undefined;
  /** View mode: the form is shown but cannot be changed, and there is no Save. */
  readOnly?: boolean | undefined;
  onBack: () => void;
  onSuccess?: (() => void) | undefined;
}

type ListKey = 'zones' | 'soils' | 'grades';
type SelectKey =
  | 'category'
  | 'scientificName'
  | 'family'
  | 'classification'
  | 'variety'
  | 'season'
  | 'zone'
  | 'soil'
  | 'grade'
  | 'growthPattern';

/** The fixed option lists; the Botanical & classification lists come from the server (useCropAttributeOptions). */
const BASE_OPTIONS: Record<'zone' | 'soil' | 'grade', readonly string[]> = {
  zone: ZONE_OPTIONS,
  soil: SOIL_OPTIONS,
  grade: GRADE_OPTIONS,
};

const isAttributeField = (key: SelectKey): key is AttributeField =>
  key === 'scientificName' || key === 'family' || key === 'classification' || key === 'variety';

/** What a supported grade reads as; the form holds the enum value. */
const GRADE_LABEL: Record<CropSupportedGrade, TranslationKey> = {
  GRADE_1: 'produce.addCrop.grade.GRADE_1',
  GRADE_2: 'produce.addCrop.grade.GRADE_2',
  GRADE_3: 'produce.addCrop.grade.GRADE_3',
};
const gradeLabel = (grade: string): string => (isSupportedGrade(grade) ? t(GRADE_LABEL[grade]) : grade);

/**
 * The i18n label of each seeded catalog slug (db/seed); any other category reads as its own server name, so a
 * category the server adds later is offered without an app change. A Map, so no slug can hit an Object prototype key.
 */
const CATEGORY_LABEL = new Map<string, TranslationKey>([
  ['vegetables', 'produce.category.Vegetable'],
  ['fruits', 'produce.category.Fruit'],
  ['grains', 'produce.category.Grains'],
  ['spices', 'produce.category.Spice'],
  ['herbs-greens', 'produce.category.HerbsGreens'],
  ['dry-goods', 'produce.category.DryGoods'],
]);
const categoryLabel = (c: CategoryChoice): string => {
  const key = c.slug === null ? undefined : CATEGORY_LABEL.get(c.slug);
  if (key !== undefined) return t(key);
  // The kept current category of an edited crop may have no known name (the catalog no longer lists it).
  return c.name.trim() !== '' ? c.name : t('produce.addCrop.categoryInactive');
};

const SEASON_LABEL: Record<SeasonLabel, TranslationKey> = {
  Kharif: 'produce.addCrop.season.Kharif',
  Rabi: 'produce.addCrop.season.Rabi',
  Zaid: 'produce.addCrop.season.Zaid',
  'All Seasons': 'produce.addCrop.season.All Seasons',
};

/** BR-264: the message for each stage-list problem validateStages reports, and the limit it quotes. */
const STAGE_PROBLEM: Record<StageProblem, { key: TranslationKey; max?: number }> = {
  tooManyStages: { key: 'produce.addCrop.stages.error.tooManyStages', max: STAGE_LIMITS.maxStages },
  stageNameMissing: { key: 'produce.addCrop.stages.error.stageNameMissing' },
  stageNameTooLong: { key: 'produce.addCrop.stages.error.stageNameTooLong', max: STAGE_LIMITS.nameMax },
  stageNameDuplicate: { key: 'produce.addCrop.stages.error.stageNameDuplicate' },
  stageDaysTooLarge: { key: 'produce.addCrop.stages.error.stageDaysTooLarge', max: STAGE_LIMITS.daysMax },
};

/** Longest value the "+ Add" box accepts for each select (the server's per-field limit). */
const ADD_MAX: Record<SelectKey, number> = {
  category: CROP_FIELD_MAX.name,
  scientificName: CROP_FIELD_MAX.botanicalName,
  family: CROP_FIELD_MAX.family,
  classification: CROP_FIELD_MAX.classification,
  variety: CROP_FIELD_MAX.variety,
  season: CROP_FIELD_MAX.name,
  zone: CROP_FIELD_MAX.listItem,
  soil: CROP_FIELD_MAX.listItem,
  // Never shown: the grades are a fixed set and a growth pattern is server reference data, so neither has "+ Add".
  grade: CROP_FIELD_MAX.listItem,
  growthPattern: CROP_FIELD_MAX.listItem,
};

const LIST_OF: Partial<Record<SelectKey, ListKey>> = { zone: 'zones', soil: 'soils', grade: 'grades' };

const STAGE_DIGITS = 4;

const REQUIRED_LABEL: Record<Exclude<RequiredField, 'name'>, TranslationKey> = {
  category: 'produce.addCrop.cropCategory',
  scientificName: 'produce.addCrop.scientificName',
  family: 'produce.addCrop.family',
  classification: 'produce.addCrop.classification',
  variety: 'produce.addCrop.variety',
  season: 'produce.addCrop.season',
};

interface PickerState {
  key: SelectKey;
  label: string;
  options: readonly string[];
  selected: string;
  optionLabel: (option: string) => string;
  onSelect: (option: string) => void;
}

interface AddPromptState {
  key: SelectKey;
  label: string;
  onApply: (value: string) => void;
}

export function AddCropTypeScreen({ can, crop, readOnly = false, onBack, onSuccess }: AddCropTypeScreenProps): React.JSX.Element {
  const isEditing = Boolean(crop);
  const canManage = can('admin.crop_taxonomy.manage');

  // What the crop looked like when the form opened: the base of the changed-fields-only PATCH.
  const [original] = useState<CropFormValues | undefined>(() => (crop ? cropFormFromSource(crop) : undefined));
  const [form, setForm] = useState<CropFormValues>(() => original ?? emptyCropForm());
  const set = <K extends keyof CropFormValues>(key: K, value: CropFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Options the admin added with "+ Add", plus the edited crop's own values, so they stay selectable even while the
  // server's option lists load or when that request fails. (Grades are a fixed set, so they have no extras.)
  const [extraOptions, setExtraOptions] = useState<Partial<Record<SelectKey, string[]>>>(() => {
    if (!original) return {};
    return {
      scientificName: original.scientificName ? [original.scientificName] : [],
      family: original.family ? [original.family] : [],
      classification: original.classification ? [original.classification] : [],
      variety: original.variety ? [original.variety] : [],
      zone: original.zones,
      soil: original.soils,
    };
  });
  // The dropdown of a multi-value field shows the last option picked; the chips are the chosen set.
  const [lastPicked, setLastPicked] = useState<Partial<Record<SelectKey, string>>>({});
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [addPrompt, setAddPrompt] = useState<AddPromptState | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  // BR-264: a pattern picked while days are typed waits here for the admin to confirm the replace.
  const [pendingPattern, setPendingPattern] = useState<CropGrowthPatternDto | null>(null);

  const categories = useCatalogCategories({ enabled: canManage });
  // Loading or failed: the picker simply offers nothing; the rest of the form is not blocked.
  const growthPatterns = useCropGrowthPatterns({ enabled: canManage });
  // Same rule: while loading or failed the four dropdowns offer only the crop's own value and "+ Add".
  const attributeOptions = useCropAttributeOptions({ enabled: canManage });
  const patternList = growthPatterns.data?.items ?? [];
  const locale = getLocale();
  const patternLabel = (p: CropGrowthPatternDto) => localizedTaxonomyName(p.name, p.nameTa, locale);
  const patternByKey = (key: string | null) => (key === null ? undefined : patternList.find((p) => p.key === key));
  const setStages = (update: (rows: CropFormValues['stages']) => CropFormValues['stages']) =>
    setForm((f) => ({ ...f, stages: update(f.stages) }));
  const createCrop = useCreateCropMaster();
  const updateCrop = useUpdateCropMaster();
  const isPending = createCrop.isPending || updateCrop.isPending;
  // BR-263: the crop image; Save waits while it uploads.
  const image = useCropImage(crop?.imageUrl ?? crop?.master?.imageUrl);
  const catalog = categories.data?.items;
  // Without the permission the query is disabled, so it would read as loading forever; the field just offers nothing.
  const categoryStatus: 'ready' | 'loading' | 'error' =
    !canManage || catalog !== undefined ? 'ready' : categories.isError ? 'error' : 'loading';
  // Every real category (owner), plus an edited crop's own category when the list lacks it, so Edit can keep it.
  const categoryChoices = offeredCategories(catalog, crop ? { id: crop.categoryId, name: crop.categoryName } : undefined);
  const categoryChoice = (id: string | undefined) => (id === undefined ? undefined : categoryChoices.find((c) => c.id === id));

  const finish = () => {
    const title = isEditing ? t('produce.addCrop.updated') : t('produce.addCrop.registered');
    Alert.alert(title, t('produce.addCrop.savedBody', { name: form.name.trim() }), [
      { text: t('produce.ok'), onPress: () => (onSuccess ? onSuccess() : onBack()) },
    ]);
  };
  const showError = (err: unknown) =>
    Alert.alert(
      t('produce.error.title'),
      t(isCropImageUploadIdRejected(err) ? 'produce.addCrop.image.error.rejected' : adminErrorKey(err)),
    );

  const optionsFor = (key: SelectKey): string[] => {
    if (key === 'category') return categoryChoices.map((c) => c.id);
    if (key === 'season') return [...SEASON_OPTIONS];
    if (key === 'growthPattern') return patternList.map((p) => p.key);
    const base = isAttributeField(key) ? attributeOptionsFor(attributeOptions.data, key) : BASE_OPTIONS[key];
    return [...new Set([...base, ...(extraOptions[key] ?? [])])];
  };

  const addToList = (listKey: ListKey, value: string) => {
    if (listKey === 'grades') {
      // A fixed set of three: never more than the list limit, and only a real grade is held.
      if (isSupportedGrade(value) && !form.grades.includes(value)) set('grades', [...form.grades, value]);
      return;
    }
    const current = form[listKey];
    if (current.includes(value)) return;
    if (current.length >= CROP_FIELD_MAX.listItems) {
      Alert.alert(t('produce.required.title'), t('produce.addCrop.tooMany'));
      return;
    }
    set(listKey, [...current, value]);
  };
  const removeFromList = (listKey: ListKey, value: string) => {
    if (listKey === 'grades') set('grades', form.grades.filter((x) => x !== value));
    else set(listKey, form[listKey].filter((x) => x !== value));
  };

  const choose = (key: SelectKey, value: string) => {
    const listKey = LIST_OF[key];
    if (listKey) {
      addToList(listKey, value);
      setLastPicked((p) => ({ ...p, [key]: value }));
      return;
    }
    if (key === 'growthPattern') {
      const pattern = patternByKey(value);
      if (!pattern) return;
      // Replacing the list would throw away typed days, so ask first; with none typed there is nothing to lose.
      if (hasAnyStageDays(form.stages)) setPendingPattern(pattern);
      else setForm((f) => applyPattern(f, pattern));
      return;
    }
    if (key === 'category') set('categoryId', value);
    else if (key === 'season') set('season', value as SeasonLabel);
    else set(key as 'scientificName' | 'family' | 'classification' | 'variety', value);
  };

  const handleSave = () => {
    // The button is disabled meanwhile; this also covers a tap that lands as the upload starts.
    if (image.isUploading) return;
    if (!canManage) {
      Alert.alert(t('produce.permissionDenied.title'), t('produce.permissionDenied.cropTaxonomy'));
      return;
    }
    const categoryId = resolveCategoryId(form.categoryId, categoryChoices);
    const missing = firstMissingRequired(form, categoryId !== undefined, original);
    if (missing === 'name') {
      Alert.alert(t('produce.required.title'), t('produce.required.cropName'));
      return;
    }
    // The list has not loaded (or failed), so there was nothing to pick: say so rather than "category is required".
    if (missing === 'category' && categoryStatus !== 'ready') {
      Alert.alert(t('produce.error.title'), t('produce.error.categoryUnavailable'));
      return;
    }
    if (missing !== undefined) {
      Alert.alert(t('produce.required.title'), t('produce.required.field', { field: t(REQUIRED_LABEL[missing]) }));
      return;
    }
    if (categoryId === undefined) {
      Alert.alert(t('produce.error.title'), t('produce.error.categoryUnavailable'));
      return;
    }
    // BR-264: the server's stage-list checks, here first so the admin sees a clear message instead of a 422.
    const stageProblem = validateStages(form.stages);
    if (stageProblem !== undefined) {
      const { key, max } = STAGE_PROBLEM[stageProblem];
      Alert.alert(t('produce.required.title'), t(key, max === undefined ? undefined : { max }));
      return;
    }
    if (crop && original) {
      const body = buildUpdateBody(form, original, categoryId, crop.categoryId);
      // BR-263: a new upload id, null for a removed image, or left out when the image did not change.
      const imageUploadId = image.saveField();
      if (imageUploadId !== undefined) body.imageUploadId = imageUploadId;
      // A PATCH body must never be empty: nothing changed means nothing to send.
      if (Object.keys(body).length === 0) {
        onBack();
        return;
      }
      updateCrop.mutate({ id: crop.id, body }, { onSuccess: finish, onError: showError });
      return;
    }
    const createBody = buildCreateBody(form, categoryId);
    // On create there is no stored image, so the field is an upload id or nothing (never null).
    const newImageId = image.saveField();
    if (typeof newImageId === 'string') createBody.imageUploadId = newImageId;
    createCrop.mutate(createBody, { onSuccess: finish, onError: showError });
  };

  const renderSelect = ({
    fieldKey,
    label,
    placeholder,
    required = false,
    value,
    optionLabel = (o) => o,
    allowAdd = true,
    disabled = false,
  }: {
    fieldKey: SelectKey;
    label: string;
    placeholder: string;
    required?: boolean;
    value: string;
    optionLabel?: (option: string) => string;
    allowAdd?: boolean;
    /** The options are not available (still loading, or failed): the box shows the placeholder and does not open. */
    disabled?: boolean;
  }) => {
    const listKey = LIST_OF[fieldKey];
    const chips: readonly string[] = listKey ? form[listKey] : [];
    return (
      <>
        <Text style={styles.fieldLabel}>
          {label}
          {required ? ' *' : ''}
        </Text>
        <View style={styles.dropdownAddRow}>
          <TouchableOpacity
            testID={`addCrop.select.${fieldKey}`}
            style={styles.dropdownBox}
            onPress={() =>
              setPicker({
                key: fieldKey,
                label,
                options: optionsFor(fieldKey),
                selected: value,
                optionLabel,
                onSelect: (option) => choose(fieldKey, option),
              })
            }
            disabled={disabled}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            accessibilityLabel={label}
          >
            <Text style={value ? styles.dropdownValue : styles.dropdownPlaceholder} numberOfLines={1}>
              {value || placeholder}
            </Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>
          {allowAdd ? (
            <TouchableOpacity
              testID={`addCrop.add.${fieldKey}`}
              style={styles.addOutlineBtn}
              onPress={() => {
                setNewOptionText('');
                setAddPrompt({
                  key: fieldKey,
                  label,
                  onApply: (added) => {
                    setExtraOptions((prev) => {
                      const existing = prev[fieldKey] ?? [];
                      return existing.includes(added) ? prev : { ...prev, [fieldKey]: [...existing, added] };
                    });
                    choose(fieldKey, added);
                  },
                });
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('produce.addCrop.addTitle', { field: label })}
            >
              <Text style={styles.addOutlineBtnText}>{t('produce.addCrop.add')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {listKey && chips.length > 0 ? (
          <View style={styles.tagsWrap}>
            {chips.map((chip) => (
              <TouchableOpacity
                key={chip}
                testID={`addCrop.tag.${fieldKey}.${chip}`}
                style={styles.removableTag}
                onPress={() => removeFromList(listKey, chip)}
              >
                <Text style={styles.removableTagText}>{optionLabel(chip)}</Text>
                <Text style={styles.removableTagClose}>✕</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </>
    );
  };

  const chosenCategory = categoryChoice(form.categoryId);
  const categoryShown = chosenCategory ? categoryLabel(chosenCategory) : '';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={t('produce.back')}
        >
          <BackArrowIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{readOnly ? t('produce.addCrop.titleView') : isEditing ? t('produce.addCrop.titleEdit') : t('produce.addCrop.titleAdd')}</Text>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.keyboardWrap}>
        <ScrollView
          style={styles.content}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionHeading}>{t('produce.addCrop.formHeading')}</Text>

          {/* View mode: each card (and the image box) sets pointerEvents none, which stops every field, picker and
              button inside while the ScrollView still scrolls. Set per card, not on a wrapper View, so the cards
              stay direct siblings of the Save / Cancel row (the spacing the form was designed with). */}
          {/* Section 1 · Basic crop information */}
          <Text style={styles.subSectionTitle}>{t('produce.addCrop.section1')}</Text>
          <View style={styles.formCard} pointerEvents={readOnly ? 'none' : 'auto'}>
            <Text style={styles.fieldLabel}>{t('produce.addCrop.name')} *</Text>
            <TextInput
              testID="addCrop.input.name"
              style={styles.textInput}
              value={form.name}
              onChangeText={(v) => set('name', v)}
              placeholder={t('produce.addCrop.namePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              maxLength={CROP_FIELD_MAX.name}
            />

            {renderSelect({
              fieldKey: 'category',
              label: t('produce.addCrop.cropCategory'),
              required: true,
              placeholder:
                categoryStatus === 'loading' ? t('produce.addCrop.categoryLoading') : t('produce.addCrop.categoryPlaceholder'),
              value: categoryShown,
              optionLabel: (id) => {
                const c = categoryChoice(id);
                return c ? categoryLabel(c) : id;
              },
              // A category must be a real catalog id, so a typed one has no meaning.
              allowAdd: false,
              disabled: categoryStatus !== 'ready',
            })}
            {/* The list failed: the standard error line + Retry; only a Save that needs a category is blocked. */}
            {categoryStatus === 'error' ? (
              <View style={styles.categoryErrorRow}>
                <Text testID="addCrop.category.error" style={[styles.helperText, styles.categoryErrorText]}>
                  {t('produce.addCrop.categoryLoadFailed')}
                </Text>
                <TouchableOpacity
                  testID="addCrop.category.retry"
                  style={styles.uploadInnerBtn}
                  onPress={() => void categories.refetch()}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={styles.categoryRetryText}>{t('produce.addCrop.categoryRetry')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>{t('produce.addCrop.localName')}</Text>
            <TextInput
              testID="addCrop.input.localName"
              style={styles.textInput}
              value={form.localName}
              onChangeText={(v) => set('localName', v)}
              maxLength={CROP_FIELD_MAX.nameTa}
            />

            <Text style={styles.fieldLabel}>{t('produce.addCrop.description')}</Text>
            <TextInput
              testID="addCrop.input.description"
              style={styles.textArea}
              value={form.description}
              onChangeText={(v) => set('description', v)}
              multiline
              numberOfLines={3}
              maxLength={CROP_FIELD_MAX.description}
            />
          </View>

          {/* Upload Crop Image (BR-263): pick, upload as CROP_IMAGE, thumbnail, Replace / Remove */}
          <Text style={styles.subSectionTitle}>{t('produce.addCrop.uploadImage')}</Text>
          <View pointerEvents={readOnly ? 'none' : 'auto'}>
            <CropImageField
              image={image}
              enabled={canManage}
              look={{
                box: styles.dashedUploadBox,
                unavailable: styles.actionUnavailable,
                innerBtn: styles.uploadInnerBtn,
                innerBtnText: styles.uploadInnerBtnText,
                helper: styles.helperText,
              }}
            />
          </View>

          {/* Section 2 · Botanical & classification */}
          <Text style={styles.subSectionTitle}>{t('produce.addCrop.section2')}</Text>
          <View style={styles.formCard} pointerEvents={readOnly ? 'none' : 'auto'}>
            {renderSelect({
              fieldKey: 'scientificName',
              label: t('produce.addCrop.scientificName'),
              required: true,
              placeholder: t('produce.addCrop.scientificNamePlaceholder'),
              value: form.scientificName,
            })}
            {renderSelect({
              fieldKey: 'family',
              label: t('produce.addCrop.family'),
              required: true,
              placeholder: t('produce.addCrop.familyPlaceholder'),
              value: form.family,
            })}
            {renderSelect({
              fieldKey: 'classification',
              label: t('produce.addCrop.classification'),
              required: true,
              placeholder: t('produce.addCrop.classificationPlaceholder'),
              value: form.classification,
            })}
            {renderSelect({
              fieldKey: 'variety',
              label: t('produce.addCrop.variety'),
              required: true,
              placeholder: t('produce.addCrop.varietyPlaceholder'),
              value: form.variety,
            })}
          </View>

          {/* Section 3 · Growing information */}
          <Text style={styles.subSectionTitle}>{t('produce.addCrop.section3')}</Text>
          <View style={styles.formCard} pointerEvents={readOnly ? 'none' : 'auto'}>
            {renderSelect({
              fieldKey: 'season',
              label: t('produce.addCrop.season'),
              required: true,
              placeholder: t('produce.addCrop.seasonPlaceholder'),
              value: form.season === '' ? '' : t(SEASON_LABEL[form.season]),
              optionLabel: (o) => t(SEASON_LABEL[o as SeasonLabel]),
              // A season is a fixed set of months, so a new one has no meaning.
              allowAdd: false,
            })}
            {renderSelect({
              fieldKey: 'zone',
              label: t('produce.addCrop.zone'),
              placeholder: t('produce.addCrop.zonePlaceholder'),
              value: lastPicked.zone ?? '',
            })}
            {renderSelect({
              fieldKey: 'soil',
              label: t('produce.addCrop.soil'),
              placeholder: t('produce.addCrop.soilPlaceholder'),
              value: lastPicked.soil ?? '',
            })}

            <Text style={styles.fieldLabel}>{t('produce.addCrop.harvestDays')}</Text>
            <TextInput
              testID="addCrop.input.harvestDays"
              style={styles.textInput}
              value={form.harvestDays}
              onChangeText={(v) => set('harvestDays', sanitizeDays(v))}
              placeholder={t('produce.addCrop.harvestDaysPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              keyboardType="numeric"
              maxLength={STAGE_DIGITS}
            />

            {renderSelect({
              fieldKey: 'grade',
              label: t('produce.addCrop.grades'),
              placeholder: t('produce.addCrop.gradesPlaceholder'),
              value: lastPicked.grade ? gradeLabel(lastPicked.grade) : '',
              optionLabel: gradeLabel,
              // The grades are the fixed GRADE_1..GRADE_3 set the server accepts, so a typed one has no meaning.
              allowAdd: false,
            })}
          </View>

          {/* Section 4 · Growth stages */}
          <Text style={styles.subSectionTitle}>{t('produce.addCrop.section4')}</Text>
          <Text style={[styles.helperText, styles.helperTextBeforeCard]}>{t('produce.addCrop.stagesHint')}</Text>
          <View style={styles.formCard} pointerEvents={readOnly ? 'none' : 'auto'}>
            {/* BR-264: a growth pattern fills the stage rows below; no "+ Add" (patterns are server reference data). */}
            {renderSelect({
              fieldKey: 'growthPattern',
              label: t('produce.addCrop.growthPattern'),
              placeholder: t('produce.addCrop.growthPatternPlaceholder'),
              value: (() => {
                const picked = patternByKey(form.growthPatternKey);
                return picked ? patternLabel(picked) : '';
              })(),
              optionLabel: (key) => {
                const p = patternByKey(key);
                return p ? patternLabel(p) : key;
              },
              allowAdd: false,
            })}

            {form.stages.map((stage, index) => {
              const n = index + 1;
              const isFirst = index === 0;
              const isLast = index === form.stages.length - 1;
              return (
                <React.Fragment key={stage.id}>
                  <Text style={styles.fieldLabel}>{t('produce.addCrop.stages.rowLabel', { n })}</Text>
                  <View style={styles.stageRow}>
                    <TextInput
                      testID={`addCrop.stage.${index}.name`}
                      style={[styles.textInput, styles.stageNameInput]}
                      value={stage.name}
                      onChangeText={(v) => setStages((rows) => renameStage(rows, stage.id, v))}
                      placeholder={t('produce.addCrop.stages.namePlaceholder')}
                      placeholderTextColor={adminColors.placeholder}
                      maxLength={STAGE_LIMITS.nameMax}
                      accessibilityLabel={t('produce.addCrop.stages.nameA11y', { n })}
                    />
                    <TextInput
                      testID={`addCrop.stage.${index}.days`}
                      style={[styles.textInput, styles.stageDaysInput]}
                      value={stage.days}
                      onChangeText={(v) => setStages((rows) => setStageDays(rows, stage.id, v))}
                      placeholder={t('produce.addCrop.stages.daysPlaceholder')}
                      placeholderTextColor={adminColors.placeholder}
                      keyboardType="numeric"
                      maxLength={STAGE_DIGITS}
                      accessibilityLabel={t('produce.addCrop.stages.daysA11y', { n })}
                    />
                  </View>
                  <View style={styles.stageControls}>
                    <TouchableOpacity
                      testID={`addCrop.stage.${index}.up`}
                      style={[styles.stageControlBtn, isFirst && styles.actionUnavailable]}
                      onPress={() => setStages((rows) => moveStage(rows, stage.id, -1))}
                      disabled={isFirst}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: isFirst }}
                      accessibilityLabel={t('produce.addCrop.stages.moveUp', { n })}
                    >
                      <ChevronUpIcon size={18} color={adminColors.brandDeep} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`addCrop.stage.${index}.down`}
                      style={[styles.stageControlBtn, isLast && styles.actionUnavailable]}
                      onPress={() => setStages((rows) => moveStage(rows, stage.id, 1))}
                      disabled={isLast}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: isLast }}
                      accessibilityLabel={t('produce.addCrop.stages.moveDown', { n })}
                    >
                      <ChevronDownIcon size={18} color={adminColors.brandDeep} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`addCrop.stage.${index}.remove`}
                      style={styles.stageControlBtn}
                      onPress={() => setStages((rows) => removeStage(rows, stage.id))}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={t('produce.addCrop.stages.remove', { n })}
                    >
                      <TrashIcon size={18} />
                    </TouchableOpacity>
                  </View>
                </React.Fragment>
              );
            })}

            {form.stages.length < STAGE_LIMITS.maxStages ? (
              <TouchableOpacity
                testID="addCrop.addStage"
                style={[styles.addOutlineBtn, styles.addStageBtn]}
                onPress={() => setStages(addStage)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('produce.addCrop.stages.add')}
              >
                <Text style={styles.addOutlineBtnText}>{t('produce.addCrop.stages.add')}</Text>
              </TouchableOpacity>
            ) : (
              <Text testID="addCrop.stagesFull" style={styles.helperText}>
                {t('produce.addCrop.stages.tooMany', { max: STAGE_LIMITS.maxStages })}
              </Text>
            )}

            <View style={styles.totalDaysBanner}>
              <Text testID="addCrop.total" style={styles.totalDaysText}>
                {t('produce.addCrop.total', { days: stageTotal(form.stages) })}
              </Text>
            </View>
          </View>

          {readOnly ? (
            <View style={styles.btnRow}>
              <TouchableOpacity testID="addCrop.close" style={[styles.cancelBtn, styles.flexOne]} onPress={onBack} accessibilityRole="button">
                <Text style={styles.cancelBtnText}>{t('produce.addCrop.close')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
          <View style={styles.btnRow}>
            <TouchableOpacity
              testID="addCrop.save"
              style={[styles.primarySolidBtn, styles.flexOne]}
              onPress={handleSave}
              activeOpacity={0.8}
              disabled={isPending || image.isUploading}
              accessibilityRole="button"
            >
              <Text style={styles.primarySolidBtnText}>{t('produce.addCrop.save')}</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="addCrop.cancel" style={[styles.cancelBtn, styles.flexOne]} onPress={onBack} accessibilityRole="button">
              <Text style={styles.cancelBtnText}>{t('produce.cancel')}</Text>
            </TouchableOpacity>
          </View>
          )}

          {/* BR-307: an existing crop's reference values, saved on their own (not by Save Crop above). */}
          {crop && canManage && !readOnly ? (
            <CropReferenceValuesSection
              cropId={crop.id}
              cropName={crop.name}
              look={{
                subSectionTitle: styles.subSectionTitle,
                hint: [styles.helperText, styles.helperTextBeforeCard],
                card: styles.formCard,
                label: styles.fieldLabel,
                input: styles.textInput,
                textArea: styles.textArea,
                helper: styles.helperText,
                errorRow: styles.categoryErrorRow,
                errorText: [styles.helperText, styles.categoryErrorText],
                retryBtn: styles.uploadInnerBtn,
                retryText: styles.categoryRetryText,
                saveBtn: [styles.addOutlineBtn, styles.addStageBtn],
                saveText: styles.addOutlineBtnText,
                unavailable: styles.actionUnavailable,
              }}
            />
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Dropdown picker */}
      <Modal visible={picker !== null} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setPicker(null)} />
          <View style={styles.pickerModalCard}>
            <Text style={styles.pickerModalTitle}>{picker?.label ?? ''}</Text>
            <ScrollView style={styles.pickerListScroll} showsVerticalScrollIndicator={false}>
              {(picker?.options ?? []).map((opt) => {
                const selected = picker?.selected === picker?.optionLabel(opt);
                return (
                  <TouchableOpacity
                    key={opt}
                    testID={`addCrop.option.${opt}`}
                    style={[styles.pickerOptionRow, selected && styles.pickerOptionRowActive]}
                    onPress={() => {
                      picker?.onSelect(opt);
                      setPicker(null);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.pickerOptionRowText, selected && styles.pickerOptionRowTextActive]}>
                      {picker?.optionLabel(opt)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* + Add option prompt */}
      <Modal visible={addPrompt !== null} transparent animationType="fade" onRequestClose={() => setAddPrompt(null)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setAddPrompt(null)} />
          <View style={styles.pickerModalCard}>
            <Text style={styles.pickerModalTitle}>{t('produce.addCrop.addTitle', { field: addPrompt?.label ?? '' })}</Text>
            <TextInput
              testID="addCrop.addInput"
              style={styles.textInput}
              value={newOptionText}
              onChangeText={setNewOptionText}
              placeholder={t('produce.addCrop.addPlaceholder', { field: addPrompt?.label ?? '' })}
              placeholderTextColor={adminColors.placeholder}
              maxLength={addPrompt ? ADD_MAX[addPrompt.key] : undefined}
              autoFocus
            />
            <View style={styles.btnRow}>
              <TouchableOpacity style={[styles.cancelBtn, styles.flexOne]} onPress={() => setAddPrompt(null)}>
                <Text style={styles.cancelBtnText}>{t('produce.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="addCrop.addConfirm"
                style={[styles.primarySolidBtn, styles.flexOne]}
                onPress={() => {
                  const cleaned = newOptionText.replace(/\s+/g, ' ').trim();
                  if (!cleaned) return;
                  addPrompt?.onApply(cleaned);
                  setAddPrompt(null);
                }}
              >
                <Text style={styles.primarySolidBtnText}>{t('produce.addCrop.addConfirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* BR-264: picking a pattern over typed days replaces them, so it asks first */}
      <AdminConfirmDialog
        visible={pendingPattern !== null}
        title={t('produce.addCrop.stages.replaceTitle')}
        message={t('produce.addCrop.stages.replaceBody', { pattern: pendingPattern ? patternLabel(pendingPattern) : '' })}
        confirmLabel={t('produce.addCrop.stages.replaceConfirm')}
        cancelLabel={t('produce.cancel')}
        variant="info"
        onConfirm={() => {
          const pattern = pendingPattern;
          setPendingPattern(null);
          if (pattern) setForm((f) => applyPattern(f, pattern));
        }}
        onCancel={() => setPendingPattern(null)}
      />
    </SafeAreaView>
  );
}

// Style entries were copied from the Crops tab of AdminAddFarmRecordScreen so the form looks as designed.
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  keyboardWrap: { flex: 1 },
  flexOne: { flex: 1 },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    gap: adminSpacing.sm,
  },
  backBtn: {
    padding: adminSpacing.xs,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontSize: 18,
    fontWeight: '700',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: adminSpacing.md,
    paddingBottom: adminSpacing.xxxl,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    fontSize: 15,
    fontWeight: '700',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.md,
  },
  subSectionTitle: {
    ...adminType.rowTitle,
    fontSize: 14,
    fontWeight: '700',
    color: adminColors.brandDeep,
    marginTop: adminSpacing.lg,
    marginBottom: adminSpacing.md,
  },
  // Field rhythm: label to control sm, one field group to the next lg. The lg comes from fieldLabel's marginTop,
  // and every card here opens with a label, so the card's top padding is sm: the first label's lg tops it up to
  // xl, so the first header has air under the card edge.
  formCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  fieldLabel: {
    ...adminType.caption,
    fontSize: 12,
    // adminType.caption is a 10px style (14 line height); raising only the font size left 12px Poppins in a 14px
    // line, so a label sat on the helper line above it. The body token's line height fits every size used here.
    lineHeight: adminType.body.lineHeight,
    fontWeight: '600',
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
    marginTop: adminSpacing.lg,
  },
  // minHeight, not height: a fixed height clips the text at large system font scales.
  textInput: {
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    minHeight: 42,
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
  },
  // stretch keeps the box and its + Add button the same height if either grows with the font scale.
  dropdownAddRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: adminSpacing.sm,
  },
  dropdownBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    minHeight: 42,
  },
  dropdownPlaceholder: {
    ...adminType.caption,
    fontSize: 13,
    lineHeight: adminType.body.lineHeight,
    color: adminColors.placeholder,
  },
  dropdownValue: {
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
  },
  addOutlineBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1.2,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addOutlineBtnText: {
    ...adminType.caption,
    fontSize: 13,
    lineHeight: adminType.body.lineHeight,
    fontWeight: '700',
    color: adminColors.brand,
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.xs,
  },
  removableTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 4,
  },
  removableTagText: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.brandDeep,
    fontWeight: '500',
  },
  removableTagClose: {
    fontSize: 11,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  textArea: {
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
    // Room for the three lines numberOfLines promises; the same step the warehouse expense notes box uses.
    minHeight: adminSpacing.page * 2,
    textAlignVertical: 'top',
  },
  primarySolidBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySolidBtnText: {
    ...adminType.body,
    color: adminColors.onBrand,
    fontWeight: '700',
    fontSize: 15,
  },
  helperText: {
    ...adminType.caption,
    fontSize: 11,
    lineHeight: adminType.body.lineHeight,
    color: adminColors.muted,
    marginTop: adminSpacing.sm,
  },
  // A hint that sits between a section title and its card needs the title-to-card gap below it.
  helperTextBeforeCard: {
    marginBottom: adminSpacing.sm,
  },
  // The crop image field's error line + Retry pattern (CropImageField), under the category picker. The row owns the
  // sm gap, so the message and its button share one centre line.
  categoryErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.sm,
  },
  // The helper line's type, in the admin danger colour (as the crop image error).
  categoryErrorText: {
    flex: 1,
    marginTop: 0,
    color: adminColors.danger.text,
  },
  // The uploadInnerBtnText look, with the body line height so the 12px text never sits in caption's 14px line.
  categoryRetryText: {
    ...adminType.caption,
    fontSize: 12,
    lineHeight: adminType.body.lineHeight,
    fontWeight: '700',
    color: adminColors.brandDeep,
  },
  dashedUploadBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brandTint,
    padding: adminSpacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.xs,
  },
  uploadInnerBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 4,
  },
  uploadInnerBtnText: {
    ...adminType.caption,
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.brandDeep,
  },
  // BR-264 stage row: the name takes two thirds, the days one third; the row adds no margin (its label owns the lg).
  stageRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: adminSpacing.sm,
  },
  stageNameInput: { flex: 2 },
  stageDaysInput: { flex: 1 },
  stageControls: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: adminSpacing.xs,
    marginTop: adminSpacing.xs,
  },
  // Each control is a full touch target (design-tokens minTouchTarget), not just the glyph.
  stageControlBtn: {
    minWidth: tokens.size.minTouchTarget,
    minHeight: tokens.size.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: adminRadius.md,
  },
  // "+ Add stage" is its own field group, so it takes the lg a field label would.
  addStageBtn: {
    marginTop: adminSpacing.lg,
  },
  totalDaysBanner: {
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: adminSpacing.md,
  },
  totalDaysText: {
    ...adminType.rowTitle,
    fontSize: 14,
    fontWeight: '700',
    color: adminColors.brandDeep,
  },
  // The admin app's disabled look (same 0.5 as the community attachment button and the registration decision
  // actions): the crop image box without admin.crop_taxonomy.manage.
  actionUnavailable: { opacity: 0.5 },
  // The row owns the top margin, not the buttons, so Save and Cancel share one top edge.
  btnRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.md,
  },
  cancelBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '600',
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.lg,
  },
  modalDismiss: {
    ...StyleSheet.absoluteFill,
  },
  pickerModalCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    gap: adminSpacing.sm,
    ...adminShadow.lg,
  },
  pickerModalTitle: {
    ...adminType.sectionHead,
    fontWeight: '700',
    color: adminColors.ink,
  },
  pickerListScroll: {
    maxHeight: 280,
  },
  pickerOptionRow: {
    paddingVertical: adminSpacing.sm + 2,
    paddingHorizontal: adminSpacing.md,
    borderRadius: adminRadius.md,
  },
  pickerOptionRowActive: {
    backgroundColor: adminColors.brandTint,
  },
  pickerOptionRowText: {
    ...adminType.body,
    color: adminColors.ink,
  },
  pickerOptionRowTextActive: {
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
});
