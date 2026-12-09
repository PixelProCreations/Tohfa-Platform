import React, { useState, useMemo } from 'react';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle } from 'react-native-svg';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  BackArrowWhiteIcon,
  CalendarIcon,
  ChevronDownIcon,
  ImageIcon,
  UploadIcon,
} from '../../components/AdminIcons';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import type { EditFarmRecordData } from './AdminEditFarmRecordScreen';
import {
  useCreateAdminAnimal,
  useCreateAdminFarmAsset,
  useUpdateAdminFarmAsset,
} from '../../api/adminFarmRecordsHooks';
import { useCreateDiaryActivities, useCropMasterList } from '../../api/produceHooks';
import type { CreateDiaryActivitiesBody, DiaryCategoryWithSubsDto } from '../../api/produce';
import { DiaryEditSave } from '../produce/DiaryEditSave';
import { diaryEditInitialForm, planDiaryEdit, type DiaryEditRow } from '../produce/diaryEditLogic';
import { adminErrorKey } from '../../api/errors';
import { ApiError } from '../../../../shell/api/client';
import { localizedTaxonomyName } from '../produce/produceLogic';
import { getLocale, t } from '../../i18n';

export type AddRecordTab = 'Diary' | 'Plant' | 'Crops' | 'Livestock' | 'Assets';

export interface AdminAddFarmRecordScreenProps {
  initialTab?: AddRecordTab;
  farmerName?: string;
  farmerId?: string;
  allowAddOptions?: boolean;
  mode?: 'add' | 'edit';
  /**
   * Default true. When false every tab's Save is disabled with the "saving is not available" note and nothing is
   * sent: the admin Farm Data screen opens this form for design only, until the server operations are decided.
   */
  saveEnabled?: boolean;
  /**
   * Default false. Governs the Diary tab's Save only, which is real (POST /admin/diary/activities) and so is not
   * switched off by saveEnabled: the caller passes its can('admin.diary_taxonomy.manage'). The server still decides.
   */
  canManageDiary?: boolean;
  /**
   * BR-45: a Diary category being edited (Farm Data > Diary > Edit, with mode="edit"). The Diary tab is then
   * prefilled from it, the tab strip is hidden, and Save PATCHes / POSTs the changes instead of creating the
   * category. Category and activity keys are immutable, so only names and linked crops are editable.
   */
  diaryEdit?: DiaryCategoryWithSubsDto | undefined;
  initialRecord?: EditFarmRecordData;
  onBack: () => void;
  onSave?: (tab: AddRecordTab, data: any) => void;
}

/**
 * How many activity inputs the Diary tab offers at once. A form-length limit, not a business threshold: it keeps
 * one request to a reviewable size, and the server validates the list itself.
 */
const DIARY_ACTIVITY_INPUTS_MAX = 20;

/** POST /admin/diary/activities answers a duplicate activity name with 409 CONFLICT (errors["body.activities[i].name"]). */
function isDuplicateActivityError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 409 || err.code === 'CONFLICT');
}
/** The activePicker key of the Diary tab's crop multi-select; its options are crop ids, not fieldOptions. */
const DIARY_CROPS_PICKER = 'diaryLinkedCrops';

const DEFAULT_FIELD_OPTIONS: Record<string, string[]> = {
  plantType: ['Banana Tree', 'Coconut tree', 'Tomato', 'Beans', 'Carrot', 'Pepper'],
  plantVariant: ['Nendran', 'Grand Naine', 'Dwarf Green', 'Hybrid F1', 'Country'],
  plantArea: ['0.5', '1.0', '1.5', '2.0', '2.5'],
  plantGrade: ['Grade (G1)', 'Grade (G2)', 'Grade (G3)', 'Not Mentions'],
  cropCategory: ['Vegetable', 'Fruit', 'Spice', 'Others'],
  scientificName: ['Daucus carota', 'Solanum lycopersicum', 'Phaseolus vulgaris', 'Brassica oleracea'],
  cropFamily: ['Apiaceae', 'Solanaceae', 'Fabaceae', 'Brassicaceae'],
  cropClassification: ['Root Crop', 'Fruiting Vegetable', 'Legume', 'Leafy Vegetable'],
  speciesVariety: ['Ooty Carrot', 'Nantes', 'Pusa Kesar', 'Roma'],
  suitableSeason: ['Kharif', 'Rabi', 'Zaid', 'All Seasons'],
  suitableZone: [],
  suitableSoil: ['Loam', 'Black Clay', 'Forest Loam'],
  gradeSupported: ['Grade (G1)', 'Grade (G2)', 'Grade (G3)', 'Not Mentions'],
  livestockType: ['Cattle', 'Poultry', 'Goat', 'Sheep'],
  livestockId: [],
  livestockSpecies: ['Cow', 'Buffalo', 'Goat', 'Hen'],
  livestockGender: ['Female', 'Male'],
  sourceFarm: [],
  organicStatus: ['Certified Organic', 'In Conversion', 'Conventional'],
  feedPlan: ['Morning fodder + mineral mix', 'Twice daily silage', 'Free range + grain'],
  feedType: ['Green Napier Grass', 'Dry Hay', 'Silage', 'Concentrate Feed'],
  feedSource: ['On-farm grown', 'Local Co-op', 'Organic Supplier'],
  prodType: ['Milk', 'Eggs', 'Manure', 'Wool'],
  prodSection: ['Morning Yield', 'Evening Yield', 'Daily Collection'],
  prodGenderUnit: ['lt', 'kg', 'pcs'],
  prodFat: ['3.8', '4.2', '4.5', '5.0'],
  qualityGrade: ['A+', 'A', 'B'],
  appearanceType: ['Normal', 'Rich Cream', 'Standard'],
  breedType: ['Jersey', 'HF Cross', 'Sahiwal', 'Gir', 'Malabari'],
  sireBull: [],
  breedingMethod: ['Artificial Insemination', 'Natural Service'],
  breedColor: ['Brown & White', 'Black & White', 'Dark Red'],
  inseminationType: ['Fresh Semen', 'Frozen Straws', 'Sorted Semen'],
  pregnancyCheckType: ['Palpation', 'Ultrasound', 'Milk Progesterone'],
  pregnancyResult: ['Positive', 'Negative', 'Pending Re-check'],
  examinationMethod: ['Rectal Examination', 'Ultrasound Scan'],
  calving: ['Normal', 'Assisted'],
  calvingOutcome: ['Live Calf', 'Twins', 'Stillborn'],
  deliveryType: ['Normal', 'C-Section', 'Assisted'],
  checkupType: ['Routine Checkup', 'Vaccination', 'Deworming', 'Emergency'],
  healthStatus: ['Healthy', 'Under Treatment', 'Recovering', 'Quarantine'],
  treatmentType: ['Preventive', 'Antibiotic', 'Deworming', 'Topical'],
  medicineType: ['Vaccine', 'Oral Suspension', 'Injectable', 'Herbal Supplement'],
  frequency: ['Once', 'Daily', 'Twice Daily', 'Weekly', 'Monthly'],
  symptomsObservations: ['None / Normal', 'Mild Fever', 'Reduced Appetite', 'Skin Rash'],
  examinationFindings: ['Normal Vitals', 'Elevated Temp', 'Dehydration'],
  diagnosis: ['Healthy', 'Seasonal Fever', 'Parasite Infection', 'Nutritional Deficiency'],
  treatmentRequired: ['No', 'Yes - Medication', 'Yes - Observation'],
  targetParasite: ['None', 'Ticks & Mites', 'Internal Worms', 'Liver Fluke'],
  administrationRoute: ['Oral', 'Intramuscular', 'Subcutaneous', 'Topical'],
  assetsType: ['Power Tiller', 'Sprayer', 'Tractor', 'Water Pump', 'Chaff Cutter'],
  assetCategory: ['Machinery', 'Equipment', 'Irrigation', 'Storage'],
  assetSources: ['Added by Farmer', 'Purchased New', 'Co-op Grant', 'Leased'],
};

/**
 * The design's Add / Edit farm record screen (Diary, Plant, Crops, Livestock in
 * five steps, Assets). Every form, picker and stepper works as drawn; no admin
 * write endpoint exists yet, so each Save is disabled with a note and nothing
 * reports a save (R3). Option lists that are per-farmer data (plots, linked
 * crops, livestock ids, source farms, sires, zones) start empty until an API
 * supplies them; no field is prefilled with the design's sample values. The
 * fields each form collects are listed in docs/antigravity/08a-farm-records-fields.md.
 * `onSave` stays on the props for the day a write exists.
 *
 * The Diary tab is the exception (owner, 2026-12-08): it no longer records a
 * diary entry but defines diary activities (category, sub-activity names,
 * optional linked crops) for the farmer's dropdowns, and its Save is real:
 * POST /admin/diary/activities, gated by canManageDiary rather than saveEnabled.
 */
export function AdminAddFarmRecordScreen({
  initialTab = 'Diary',
  farmerName: _farmerName = ADMIN_NO_VALUE,
  farmerId = '',
  allowAddOptions = true,
  mode = 'add',
  saveEnabled = true,
  canManageDiary = false,
  diaryEdit,
  initialRecord,
  onBack,
  onSave,
}: AdminAddFarmRecordScreenProps): React.JSX.Element {
  const createDiaryActivities = useCreateDiaryActivities();
  // GET /admin/crop-master needs admin.crop_taxonomy.manage, granted to the same roles as the diary permission.
  const cropMaster = useCropMasterList({ enabled: canManageDiary });
  const createAnimal = useCreateAdminAnimal(farmerId);
  const createAsset = useCreateAdminFarmAsset(farmerId);
  const updateAsset = useUpdateAdminFarmAsset(farmerId);
  const isEditMode = mode === 'edit';
  const rawCropParts = (initialRecord?.subCategory ?? '')
    .split('·')
    .map((s) => s.trim())
    .filter(Boolean);
  const rawPlotAreaMatch = (initialRecord?.plot ?? '').match(/(\d+(?:\.\d+)?)\s*acre/i);
  const rawAssetParts = (initialRecord?.subCategory ?? '').split('(')[0]?.trim() ?? '';
  const initialLivestockSubParts = (initialRecord?.subCategory ?? '')
    .split('·')
    .map((s) => s.trim())
    .filter(Boolean);

  const [activeTab, setActiveTab] = useState<AddRecordTab>(initialTab);
  const [fieldOptions, setFieldOptions] = useState<Record<string, string[]>>(DEFAULT_FIELD_OPTIONS);
  const [activePicker, setActivePicker] = useState<{
    key: string;
    label: string;
    selectedValue: string;
    onSelect: (val: string) => void;
    /** Overrides fieldOptions[key]; optionLabel turns an option (e.g. a crop id) into what the row shows. */
    options?: string[];
    optionLabel?: (val: string) => string;
  } | null>(null);
  const [addOptionPrompt, setAddOptionPrompt] = useState<{
    key: string;
    label: string;
    onApply: (val: string) => void;
  } | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  const [calendarTarget, setCalendarTarget] = useState<'acquired' | null>(null);

  // ─── DIARY FORM STATE ───
  // The Diary tab defines activities for the farmer's diary dropdowns: one category, one or more sub-activity
  // names, and optionally the crop types they apply to (none chosen = every crop).
  // In edit mode the rows carry the existing activity's key (null for one added here) so Save knows which is which.
  const [diaryInitial] = useState(() => (diaryEdit === undefined ? undefined : diaryEditInitialForm(diaryEdit)));
  const [diaryCategoryName, setDiaryCategoryName] = useState(diaryInitial?.name ?? '');
  const [diaryRows, setDiaryRows] = useState<DiaryEditRow[]>(() =>
    diaryInitial !== undefined && diaryInitial.rows.length > 0 ? diaryInitial.rows : [{ key: null, name: '' }],
  );
  const [diaryCropIds, setDiaryCropIds] = useState<string[]>(diaryInitial?.cropIds ?? []);
  const diaryActivityNames = diaryRows.map((r) => r.name);
  const isDiaryEdit = diaryEdit !== undefined;
  // Every Diary notice and confirmation (validation, saved, failed, retire, discard) is the shared
  // AdminConfirmDialog, never Alert.alert. A dialog with no onCancel is a one-button notice.
  const [dialog, setDialog] = useState<{
    title: string;
    message: string;
    variant: 'info' | 'success' | 'danger';
    confirmLabel: string;
    cancelLabel?: string;
    destructive?: boolean;
    onConfirm?: () => void;
    onCancel?: () => void;
  } | null>(null);
  const notify = (title: string, message: string, variant: 'info' | 'success' | 'danger' = 'info', onConfirm?: () => void) =>
    setDialog({ title, message, variant, confirmLabel: t('produce.ok'), ...(onConfirm === undefined ? {} : { onConfirm }) });
  const closeDialog = () => setDialog(null);

  // ─── PLANT FORM STATE ───
  const [plantType, setPlantType] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (rawCropParts[0] ?? '') : '',
  );
  const [plantTypeTags, setPlantTypeTags] = useState<string[]>([]);
  const [plantVariant, setPlantVariant] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (rawCropParts[1] ?? '') : '',
  );
  const [plantArea, setPlantArea] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (rawPlotAreaMatch?.[1] ?? '') : '',
  );
  const [plantGrade, setPlantGrade] = useState(
    isEditMode && initialRecord?.type === 'crop'
      ? (initialRecord.grade ?? '')
      : '',
  );
  const [plantExpectedHarvestDays, setPlantExpectedHarvestDays] = useState(
    '',
  );
  const [plantNotes, setPlantNotes] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (initialRecord.notes ?? '') : '',
  );

  // ─── CROPS FORM STATE ───
  const [cropName, setCropName] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (initialRecord.subCategory ?? '') : '',
  );
  const [cropCode, setCropCode] = useState(
    '',
  );
  const [cropCategory, setCropCategory] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (initialRecord.category ?? '') : '',
  );
  const [cropCategoryTags, setCropCategoryTags] = useState<string[]>([]);
  const [localAltName, setLocalAltName] = useState('');
  const [cropDesc, setCropDesc] = useState(
    isEditMode && initialRecord?.type === 'crop' ? (initialRecord.notes ?? '') : '',
  );
  const [scientificName, setScientificName] = useState('');
  const [cropFamily, setCropFamily] = useState('');
  const [cropClassification, setCropClassification] = useState('');
  const [speciesVariety, setSpeciesVariety] = useState('');
  const [suitableSeason, setSuitableSeason] = useState('');
  const [suitableZone, setSuitableZone] = useState('');
  const [suitableZoneTags, setSuitableZoneTags] = useState<string[]>([]);
  const [suitableSoil, setSuitableSoil] = useState('');
  const [suitableSoilTags, setSuitableSoilTags] = useState<string[]>([]);
  const [examHarvestDays, setExamHarvestDays] = useState('');
  const [gradeSupported, setGradeSupported] = useState('');
  const [gradeTags, setGradeTags] = useState<string[]>([]);
  const [growthStages, setGrowthStages] = useState({
    seeding: '0',
    germination: '0',
    vegetative: '0',
    flowering: '0',
    fruitSetting: '0',
    ripening: '0',
    harvest: '0',
  });
  const [cropNotes, setCropNotes] = useState('');

  const totalCropGrowthDays = useMemo(() => {
    return Object.values(growthStages).reduce((acc, curr) => acc + (parseInt(curr, 10) || 0), 0);
  }, [growthStages]);

  // ─── LIVESTOCK FORM STATE (5 Steps) ───
  const [livestockStep, setLivestockStep] = useState<number>(1);
  const [livestockType, setLivestockType] = useState(
    isEditMode && initialRecord?.type === 'livestock'
      ? (initialRecord.category ?? '')
      : '',
  );
  const [livestockId, setLivestockId] = useState(
    isEditMode && initialRecord?.type === 'livestock'
      ? (initialLivestockSubParts[0] ?? '')
      : '',
  );
  const [livestockSpecies, setLivestockSpecies] = useState(
    isEditMode && initialRecord?.type === 'livestock' ? (initialRecord.category ?? '') : '',
  );
  const [livestockGender, setLivestockGender] = useState(
    '',
  );
  const [sourceFarm, setSourceFarm] = useState(
    '',
  );
  const [organicStatus, setOrganicStatus] = useState(
    '',
  );
  const [livestockTag, setLivestockTag] = useState(
    isEditMode && initialRecord?.type === 'livestock'
      ? (initialLivestockSubParts[0] ?? '')
      : '',
  );
  const [livestockName, setLivestockName] = useState(
    isEditMode && initialRecord?.type === 'livestock' ? (initialLivestockSubParts[1] ?? '') : '',
  );
  const [acquiredOn, setAcquiredOn] = useState(
    isEditMode && initialRecord?.type === 'livestock'
      ? (initialRecord.date ?? '')
      : '',
  );
  const [livestockNotes, setLivestockNotes] = useState(
    isEditMode && initialRecord?.type === 'livestock' ? (initialRecord.notes ?? '') : '',
  );

  // Step 2 Feed
  const [feedPlan, setFeedPlan] = useState('');
  const [feedType, setFeedType] = useState('');
  const [feedSource, setFeedSource] = useState('');
  const [feedNotes, setFeedNotes] = useState('');

  // Step 3 Production
  const [prodType, setProdType] = useState('');
  const [prodSection, setProdSection] = useState('');
  const [prodQty, setProdQty] = useState('');
  const [prodGenderUnit, setProdGenderUnit] = useState('lt');
  const [prodFat, setProdFat] = useState('');
  const [qualityGrade, setQualityGrade] = useState('');
  const [appearanceType, setAppearanceType] = useState('');
  const [prodNotes, setProdNotes] = useState('');

  // Step 4 Breeding Record (Images 1 & 2)
  const [breedType, setBreedType] = useState(
    isEditMode && initialRecord?.type === 'livestock' ? (initialRecord.breed ?? '') : '',
  );
  const [sireBull, setSireBull] = useState('');
  const [breedingMethod, setBreedingMethod] = useState('');
  const [breedColor, setBreedColor] = useState('');
  const [inseminationType, setInseminationType] = useState('');
  const [pregnancyCheckType, setPregnancyCheckType] = useState('');
  const [pregnancyResult, setPregnancyResult] = useState('');
  const [examinationMethod, setExaminationMethod] = useState('');
  const [calving, setCalving] = useState('');
  const [calvingOutcome, setCalvingOutcome] = useState('');
  const [deliveryType, setDeliveryType] = useState('');
  const [expectedDeliveryDay, setExpectedDeliveryDay] = useState('');
  const [breedingNotes, setBreedingNotes] = useState('');

  // Step 5 Health Record (Images 3 & 4)
  const [checkupType, setCheckupType] = useState('');
  const [healthStatus, setHealthStatus] = useState('');
  const [treatmentType, setTreatmentType] = useState('');
  const [medicineType, setMedicineType] = useState('');
  const [frequency, setFrequency] = useState('');
  const [symptomsObservations, setSymptomsObservations] = useState('');
  const [examinationFindings, setExaminationFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [treatmentRequired, setTreatmentRequired] = useState('');
  const [targetParasite, setTargetParasite] = useState('');
  const [administrationRoute, setAdministrationRoute] = useState('');
  const [healthNotes, setHealthNotes] = useState('');

  // Assets Form State (Image 5)
  const [assetsType, setAssetsType] = useState(
    isEditMode && initialRecord?.type === 'asset'
      ? rawAssetParts
      : '',
  );
  const [assetCategory, setAssetCategory] = useState(
    isEditMode && initialRecord?.type === 'asset' ? (initialRecord.category ?? '') : '',
  );
  const [assetSources, setAssetSources] = useState(
    '',
  );
  const [_purchaseDate, _setPurchaseDate] = useState(
    isEditMode && initialRecord?.type === 'asset'
      ? (initialRecord.date ?? '')
      : '',
  );
  const [_serviceEveryDays, _setServiceEveryDays] = useState(
    isEditMode && initialRecord?.type === 'asset' ? (initialRecord.serviceInterval ?? '') : '',
  );
  const [_assetNotes, _setAssetNotes] = useState(
    isEditMode && initialRecord?.type === 'asset' ? (initialRecord.notes ?? '') : '',
  );

  const tabs: AddRecordTab[] = ['Diary', 'Plant', 'Crops', 'Livestock', 'Assets'];

  const removeTag = (list: string[], setList: (val: string[]) => void, itemToRemove: string) => {
    setList(list.filter((x) => x !== itemToRemove));
  };

  // ─── DIARY: crop choices, activity inputs, Save ───
  const locale = getLocale();
  const cropNameById = useMemo(() => {
    const names = new Map<string, string>();
    for (const c of cropMaster.data?.items ?? []) {
      // A deactivated crop type is not offered: no farmer can plant it.
      if (c.isActive !== false) names.set(c.id, localizedTaxonomyName(c.name, c.nameTa, locale));
    }
    return names;
  }, [cropMaster.data, locale]);
  const cropLabel = (id: string) => cropNameById.get(id) ?? id;

  const setDiaryActivityName = (index: number, value: string) =>
    setDiaryRows((prev) => prev.map((row, i) => (i === index ? { ...row, name: value } : row)));
  const addDiaryActivityInput = () =>
    setDiaryRows((prev) => (prev.length >= DIARY_ACTIVITY_INPUTS_MAX ? prev : [...prev, { key: null, name: '' }]));
  const removeDiaryActivityInput = (index: number) =>
    setDiaryRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));

  /** The checks both Saves share; returns the trimmed category and names, or null after showing why not. */
  const validateDiaryForm = (): { category: string; names: string[] } | null => {
    if (!canManageDiary) {
      notify(t('produce.permissionDenied.title'), t('produce.permissionDenied.diaryActivities'));
      return null;
    }
    const category = diaryCategoryName.trim();
    if (category === '') {
      notify(t('produce.required.title'), t('produce.diaryForm.categoryRequired'));
      return null;
    }
    // An existing activity cleared to blank would otherwise be dropped from the form and so retired without the
    // admin ever choosing to; a blank NEW row is just an unused input, as in the add form.
    if (diaryRows.some((row) => row.key !== null && row.name.trim() === '')) {
      notify(t('produce.required.title'), t('produce.diaryForm.activityNameRequired'));
      return null;
    }
    const names = diaryActivityNames.map((n) => n.trim()).filter((n) => n !== '');
    if (names.length === 0) {
      notify(t('produce.required.title'), t('produce.diaryForm.activityRequired'));
      return null;
    }
    const seen = new Set<string>();
    const duplicate = names.find((n) => {
      const folded = n.toLowerCase();
      if (seen.has(folded)) return true;
      seen.add(folded);
      return false;
    });
    if (duplicate !== undefined) {
      notify(t('produce.required.title'), t('produce.diaryForm.duplicateActivity', { name: duplicate }));
      return null;
    }
    return { category, names };
  };

  const handleDiarySave = () => {
    const valid = validateDiaryForm();
    if (valid === null) return;
    const { category, names } = valid;
    const body: CreateDiaryActivitiesBody = {
      category: { name: category },
      activities: names.map((name) => ({ name })),
      ...(diaryCropIds.length > 0 ? { cropIds: diaryCropIds } : {}),
    };
    createDiaryActivities.mutate(body, {
      onSuccess: () => {
        onSave?.('Diary', body);
        notify(t('produce.diaryForm.savedTitle'), t('produce.diaryForm.savedBody', { count: names.length, category }), 'success', onBack);
      },
      // The form stays filled so the admin can fix the name the server refused.
      // On this call a 409 CONFLICT only ever means a duplicate activity name (already in the category, or
      // repeated in the request), so adminErrorKey's generic "changed by someone else" wording would mislead.
      onError: (err) =>
        notify(
          t('produce.error.title'),
          t(isDuplicateActivityError(err) ? 'produce.diaryForm.duplicateActivityServer' : adminErrorKey(err)),
          'danger',
        ),
    });
  };

  // Leaving an edit with unsaved changes asks first. Hardware back is handled by the parent flow, not here.
  const handleBackPress = () => {
    const dirty =
      diaryEdit !== undefined &&
      planDiaryEdit(diaryEdit, { name: diaryCategoryName, rows: diaryRows, cropIds: diaryCropIds }).length > 0;
    if (!dirty) {
      onBack();
      return;
    }
    setDialog({
      title: t('produce.diaryForm.discardTitle'),
      message: t('produce.diaryForm.discardBody'),
      variant: 'danger',
      destructive: true,
      confirmLabel: t('produce.diaryForm.discardConfirm'),
      cancelLabel: t('produce.diaryForm.keepEditing'),
      onConfirm: onBack,
      onCancel: closeDialog,
    });
  };

  const renderSelectOrAddField = ({
    label,
    required = false,
    optionKey,
    value,
    placeholder,
    onChange,
    tags,
    setTags,
    showAddControl = true,
  }: {
    label: string;
    required?: boolean;
    optionKey: string;
    value: string;
    placeholder: string;
    onChange: (val: string) => void;
    tags?: string[];
    setTags?: (val: string[]) => void;
    showAddControl?: boolean;
  }) => {
    const pickerTitle = label.replace(/\s*\*\s*$/, '');
    return (
      <>
        <Text style={styles.fieldLabel}>
          {label}
          {required ? ' *' : ''}
        </Text>
        <View style={styles.dropdownAddRow}>
          <TouchableOpacity
            style={styles.dropdownBox}
            onPress={() =>
              setActivePicker({
                key: optionKey,
                label: pickerTitle,
                selectedValue: value,
                onSelect: onChange,
              })
            }
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={pickerTitle}
          >
            <Text
              style={value ? styles.dropdownValue : styles.dropdownPlaceholder}
              numberOfLines={1}
            >
              {value || placeholder}
            </Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>
          {allowAddOptions && showAddControl ? (
            <TouchableOpacity
              style={styles.addOutlineBtn}
              onPress={() => {
                setNewOptionText('');
                setAddOptionPrompt({
                  key: optionKey,
                  label: pickerTitle,
                  onApply: (added) => {
                    setFieldOptions((prev) => {
                      const existing = prev[optionKey] ?? [];
                      return existing.includes(added)
                        ? prev
                        : { ...prev, [optionKey]: [...existing, added] };
                    });
                    onChange(added);
                    if (tags && setTags && !tags.includes(added)) {
                      setTags([...tags, added]);
                    }
                  },
                });
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Add ${pickerTitle}`}
            >
              <Text style={styles.addOutlineBtnText}>+ Add</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {allowAddOptions && tags && setTags && tags.length > 0 ? (
          <View style={styles.tagsWrap}>
            {tags.map((tag) => (
              <TouchableOpacity
                key={tag}
                style={styles.removableTag}
                onPress={() => removeTag(tags, setTags, tag)}
              >
                <Text style={styles.removableTagText}>{tag}</Text>
                <Text style={styles.removableTagClose}>✕</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Top App Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={handleBackPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Back"
          testID="farmrec.back"
        >
          <BackArrowWhiteIcon size={20} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {isEditMode ? 'Edit Records' : activeTab === 'Assets' ? 'Register assets' : 'Add Records'}
        </Text>
      </View>

      {/* Top 5 Horizontal Tabs (Hidden for standalone Assets screen) */}
      {activeTab !== 'Assets' && !isDiaryEdit && (
        <View style={styles.tabsContainer}>
          <View style={styles.tabsRow}>
            {tabs.map((tab) => {
              const isActive = activeTab === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  style={[styles.tabButton, isActive && styles.tabButtonActive]}
                  onPress={() => {
                    setActiveTab(tab);
                    if (tab === 'Livestock') setLivestockStep(1);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[styles.tabButtonText, isActive && styles.tabButtonTextActive]}
                    numberOfLines={1}
                  >
                    {tab}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ═══════════════════════════════════════════════════
            1. DIARY RECORDS FORM
        ═════════════════════════════════════════════════════ */}
        {activeTab === 'Diary' && (
          <View>
            <Text style={styles.sectionHeading}>{t(isDiaryEdit ? 'produce.diaryForm.headingEdit' : 'produce.diaryForm.heading')}</Text>

            <View style={styles.formCard}>
              {/* Activity Category: typed; the server reuses a category with this name or creates it. */}
              <Text style={styles.fieldLabel}>{t('produce.diaryForm.categoryLabel')}</Text>
              <TextInput
                testID="farmrec.add.diary.category"
                style={styles.textInput}
                value={diaryCategoryName}
                onChangeText={setDiaryCategoryName}
                placeholder={t('produce.diaryForm.categoryPlaceholder')}
                placeholderTextColor={adminColors.placeholder}
              />

              {/* Activity: each non-empty input becomes a sub-activity, i.e. an option in the farmer's dropdown. */}
              <Text style={styles.fieldLabel}>{t('produce.diaryForm.activityLabel')}</Text>
              {diaryActivityNames.map((name, index) => {
                const atMax = diaryActivityNames.length >= DIARY_ACTIVITY_INPUTS_MAX;
                return (
                  <View key={index} style={[styles.dropdownAddRow, index > 0 && styles.activityInputRowNext]}>
                    <TextInput
                      testID={`farmrec.add.diary.activity.${index}`}
                      style={[styles.textInput, styles.activityInput]}
                      value={name}
                      onChangeText={(value) => setDiaryActivityName(index, value)}
                      placeholder={t('produce.diaryForm.activityPlaceholder')}
                      placeholderTextColor={adminColors.placeholder}
                    />
                    {index === 0 && !isDiaryEdit ? (
                      <TouchableOpacity
                        testID="farmrec.add.diary.addActivity"
                        style={[styles.addOutlineBtn, atMax && styles.actionUnavailable]}
                        onPress={addDiaryActivityInput}
                        disabled={atMax}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: atMax }}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.addOutlineBtnText}>{t('produce.diaryForm.addActivity')}</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        testID={`farmrec.add.diary.removeActivity.${index}`}
                        style={[styles.addOutlineBtn, diaryActivityNames.length <= 1 && styles.actionUnavailable]}
                        onPress={() => removeDiaryActivityInput(index)}
                        disabled={diaryActivityNames.length <= 1}
                        accessibilityRole="button"
                        accessibilityLabel={t('produce.diaryForm.removeActivity', { n: index + 1 })}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.removableTagClose}>✕</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}

              {/* Edit mode: every row has a remove control, so + Add moves under the list. */}
              {isDiaryEdit ? (
                <TouchableOpacity
                  testID="farmrec.add.diary.addActivity"
                  style={[styles.addOutlineBtn, styles.diaryEditAddBtn, diaryActivityNames.length >= DIARY_ACTIVITY_INPUTS_MAX && styles.actionUnavailable]}
                  onPress={addDiaryActivityInput}
                  disabled={diaryActivityNames.length >= DIARY_ACTIVITY_INPUTS_MAX}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: diaryActivityNames.length >= DIARY_ACTIVITY_INPUTS_MAX }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.addOutlineBtnText}>{t('produce.diaryForm.addActivity')}</Text>
                </TouchableOpacity>
              ) : null}
              {isDiaryEdit && (diaryEdit?.subActivities ?? []).some((sub) => sub.isActive === false) ? (
                <Text style={styles.helperText} testID="farmrec.add.diary.reAddHint">
                  {t('produce.diaryForm.reAddHint')}
                </Text>
              ) : null}

              {/* Linked crops: only these crop types get the activities; none chosen means every crop. */}
              <Text style={styles.fieldLabel}>{t('produce.diaryForm.cropsLabel')}</Text>
              <TouchableOpacity
                testID="farmrec.add.diary.crops"
                style={styles.dropdownBox}
                onPress={() =>
                  setActivePicker({
                    key: DIARY_CROPS_PICKER,
                    label: t('produce.diaryForm.cropsPlaceholder'),
                    selectedValue: '',
                    options: [...cropNameById.keys()].filter((id) => !diaryCropIds.includes(id)),
                    optionLabel: cropLabel,
                    onSelect: (id) => setDiaryCropIds((prev) => (prev.includes(id) ? prev : [...prev, id])),
                  })
                }
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t('produce.diaryForm.cropsLabel')}
              >
                <Text style={styles.dropdownPlaceholder} numberOfLines={1}>
                  {t('produce.diaryForm.cropsPlaceholder')}
                </Text>
                <ChevronDownIcon size={16} color={adminColors.muted} />
              </TouchableOpacity>
              {diaryCropIds.length > 0 ? (
                <View style={styles.tagsWrap}>
                  {diaryCropIds.map((id) => (
                    <TouchableOpacity
                      key={id}
                      testID={`farmrec.add.diary.cropChip.${id}`}
                      style={styles.removableTag}
                      onPress={() => removeTag(diaryCropIds, setDiaryCropIds, id)}
                      accessibilityRole="button"
                      accessibilityLabel={t('produce.diaryForm.removeCrop', { name: cropLabel(id) })}
                    >
                      <Text style={styles.removableTagText}>{cropLabel(id)}</Text>
                      <Text style={styles.removableTagClose}>✕</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <Text style={styles.helperText}>{t(isDiaryEdit ? 'produce.diaryForm.editCropsHelper' : 'produce.diaryForm.cropsHelper')}</Text>
            </View>

            {/* Real Save, governed by canManageDiary and not by saveEnabled. Without the permission it looks
                disabled but stays pressable, so the admin is told why instead of nothing happening. */}
            {diaryEdit !== undefined ? (
              <DiaryEditSave
                category={diaryEdit}
                form={{ name: diaryCategoryName, rows: diaryRows, cropIds: diaryCropIds }}
                onSaved={() =>
                  notify(
                    t('produce.diaryForm.savedEditTitle'),
                    t('produce.diaryForm.savedEditBody', { category: diaryCategoryName.trim() }),
                    'success',
                    onBack,
                  )
                }
              >
                {({ save, isPending, error }) => (
                  <>
                    {error !== null ? (
                      <Text testID="farmrec.add.diary.editError" style={styles.diaryEditError}>
                        {error}
                      </Text>
                    ) : null}
                    <TouchableOpacity
                      testID="farmrec.add.diary.save"
                      style={[styles.primarySolidBtn, !canManageDiary && styles.actionUnavailable]}
                      disabled={isPending}
                      onPress={() => {
                        if (validateDiaryForm() === null) return;
                        // Removed existing activities are retired on Save, which hides them from farmers: ask first.
                        const retiring = planDiaryEdit(diaryEdit, { name: diaryCategoryName, rows: diaryRows, cropIds: diaryCropIds }).filter(
                          (step) => step.kind === 'retireSub',
                        ).length;
                        if (retiring === 0) {
                          void save();
                          return;
                        }
                        setDialog({
                          title: t('produce.diaryForm.retireActivitiesTitle'),
                          message: t(retiring === 1 ? 'produce.diaryForm.retireActivitiesBody' : 'produce.diaryForm.retireActivitiesBodyMany', { count: retiring }),
                          variant: 'danger',
                          destructive: true,
                          confirmLabel: t('produce.action.retire'),
                          cancelLabel: t('produce.cancel'),
                          onConfirm: () => void save(),
                          onCancel: closeDialog,
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !canManageDiary || isPending }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.primarySolidBtnText}>{t('produce.diaryForm.saveEdit')}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </DiaryEditSave>
            ) : (
              <TouchableOpacity
                testID="farmrec.add.diary.save"
                style={[styles.primarySolidBtn, !canManageDiary && styles.actionUnavailable]}
                disabled={createDiaryActivities.isPending}
                onPress={handleDiarySave}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canManageDiary || createDiaryActivities.isPending }}
                activeOpacity={0.8}
              >
                <Text style={styles.primarySolidBtnText}>{t('produce.diaryForm.save')}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ═══════════════════════════════════════════════════
            2. PLANT RECORDS FORM (SA-M3-S20)
        ═════════════════════════════════════════════════════ */}
        {activeTab === 'Plant' && (
          <View>
            <Text style={styles.sectionHeading}>Plant Records</Text>

            <View style={styles.formCard}>
              {renderSelectOrAddField({
                label: 'Plant Type',
                required: true,
                optionKey: 'plantType',
                value: plantType,
                placeholder: 'Select Plant Type',
                onChange: setPlantType,
                tags: plantTypeTags,
                setTags: setPlantTypeTags,
              })}

              {renderSelectOrAddField({
                label: 'Plant Variant',
                required: true,
                optionKey: 'plantVariant',
                value: plantVariant,
                placeholder: 'Select Plant Variant',
                onChange: setPlantVariant,
              })}

              {renderSelectOrAddField({
                label: 'Area (Acres, one decimal)',
                required: true,
                optionKey: 'plantArea',
                value: plantArea,
                placeholder: 'Select Area',
                onChange: setPlantArea,
              })}

              {renderSelectOrAddField({
                label: 'Grade',
                required: true,
                optionKey: 'plantGrade',
                value: plantGrade,
                placeholder: 'Select Grade',
                onChange: setPlantGrade,
              })}

              {/* Expected harvest days */}
              <Text style={styles.fieldLabel}>Expected harvest days *</Text>
              <TextInput
                style={styles.textInput}
                value={plantExpectedHarvestDays}
                onChangeText={setPlantExpectedHarvestDays}
                placeholder="e.g. 90"
                placeholderTextColor={adminColors.placeholder}
                keyboardType="numeric"
              />

              {/* Notes */}
              <Text style={styles.fieldLabel}>Notes</Text>
              <TextInput
                style={styles.textArea}
                value={plantNotes}
                onChangeText={setPlantNotes}
                multiline
                numberOfLines={3}
                placeholder="Additional notes about planting"
                placeholderTextColor={adminColors.placeholder}
              />
            </View>

            <TouchableOpacity
              testID="farmrec.add.plant.save"
              style={[styles.primarySolidBtn, styles.actionUnavailable]}
              disabled
              accessibilityRole="button"
              accessibilityState={{ disabled: true }}
              activeOpacity={0.8}
            >
              <Text style={styles.primarySolidBtnText}>Save Plant</Text>
            </TouchableOpacity>
            <Text style={styles.unavailableNote}>{t('wiringFarmers.records.saveUnavailable')}</Text>
          </View>
        )}

        {/* ═══════════════════════════════════════════════════
            3. CROPS RECORDS FORM
        ═════════════════════════════════════════════════════ */}
        {activeTab === 'Crops' && (
          <View>
            <Text style={styles.sectionHeading}>Crops Records</Text>

            {/* Section 1 · Basic crop information */}
            <Text style={styles.subSectionTitle}>Section 1 · Basic crop information</Text>
            <View style={styles.formCard}>
              <Text style={styles.fieldLabel}>Crop Name *</Text>
              <TextInput
                style={styles.textInput}
                value={cropName}
                onChangeText={setCropName}
                placeholder="e.g. Carrot"
                placeholderTextColor={adminColors.placeholder}
              />

              <Text style={styles.fieldLabel}>Crop Code *</Text>
              <View style={styles.codeGenerateRow}>
                <TextInput
                  style={[styles.textInput, { flex: 1 }]}
                  value={cropCode}
                  onChangeText={setCropCode}
                />
                <TouchableOpacity
                  testID="farmrec.add.crops.generateCode"
                  style={[styles.generateBtn, styles.actionUnavailable]}
                  disabled
                  accessibilityRole="button"
                  accessibilityState={{ disabled: true }}
                >
                  <Text style={styles.generateBtnText}>Generate</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.helperText}>
                The code is a permanent identifier and cannot be changed.
              </Text>

              {renderSelectOrAddField({
                label: 'Crop category',
                required: true,
                optionKey: 'cropCategory',
                value: cropCategory,
                placeholder: 'Select Category',
                onChange: setCropCategory,
                tags: cropCategoryTags,
                setTags: setCropCategoryTags,
              })}

              <Text style={styles.fieldLabel}>Local / Alternative Name</Text>
              <TextInput
                style={styles.textInput}
                value={localAltName}
                onChangeText={setLocalAltName}
              />

              <Text style={styles.fieldLabel}>Crop Description</Text>
              <TextInput
                style={styles.textArea}
                value={cropDesc}
                onChangeText={setCropDesc}
                multiline
                numberOfLines={3}
              />
            </View>

            {/* Upload Crop Image */}
            <Text style={styles.subSectionTitle}>Upload Crop Image</Text>
            <View style={styles.dashedUploadBox}>
              <UploadIcon size={24} color={adminColors.brand} />
              <TouchableOpacity style={styles.uploadInnerBtn} disabled accessibilityState={{ disabled: true }}>
                <Text style={styles.uploadInnerBtnText}>Upload</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              JPG, PNG or PDF, up to 5 MB. Replacing a verified document creates a new version; the previous version stays in history.
            </Text>

            {/* Section 2 · Botanical & classification */}
            <Text style={styles.subSectionTitle}>Section 2 · Botanical & classification</Text>
            <View style={styles.formCard}>
              {renderSelectOrAddField({
                label: 'Scientific Name',
                required: true,
                optionKey: 'scientificName',
                value: scientificName,
                placeholder: 'Select Scientific Name',
                onChange: setScientificName,
              })}

              {renderSelectOrAddField({
                label: 'Crop Family',
                required: true,
                optionKey: 'cropFamily',
                value: cropFamily,
                placeholder: 'Select Crop Family',
                onChange: setCropFamily,
              })}

              {renderSelectOrAddField({
                label: 'Crop type / Classification',
                required: true,
                optionKey: 'cropClassification',
                value: cropClassification,
                placeholder: 'Select Classification',
                onChange: setCropClassification,
              })}

              {renderSelectOrAddField({
                label: 'Species / Variety',
                required: true,
                optionKey: 'speciesVariety',
                value: speciesVariety,
                placeholder: 'Select Variety',
                onChange: setSpeciesVariety,
              })}
            </View>

            {/* Section 3 · Growing information */}
            <Text style={styles.subSectionTitle}>Section 3 · Growing information</Text>
            <View style={styles.formCard}>
              {renderSelectOrAddField({
                label: 'Suitable Season',
                required: true,
                optionKey: 'suitableSeason',
                value: suitableSeason,
                placeholder: 'Select Season',
                onChange: setSuitableSeason,
              })}

              {renderSelectOrAddField({
                label: 'Suitable zone',
                optionKey: 'suitableZone',
                value: suitableZone,
                placeholder: 'Select Zone',
                onChange: setSuitableZone,
                tags: suitableZoneTags,
                setTags: setSuitableZoneTags,
              })}

              {renderSelectOrAddField({
                label: 'Suitable soil',
                optionKey: 'suitableSoil',
                value: suitableSoil,
                placeholder: 'Select Soil',
                onChange: setSuitableSoil,
                tags: suitableSoilTags,
                setTags: setSuitableSoilTags,
              })}

              <Text style={styles.fieldLabel}>Examination harvest days</Text>
              <TextInput
                style={styles.textInput}
                value={examHarvestDays}
                onChangeText={setExamHarvestDays}
                placeholder="e.g. 90"
                keyboardType="numeric"
              />

              {renderSelectOrAddField({
                label: 'Grades supported',
                optionKey: 'gradeSupported',
                value: gradeSupported,
                placeholder: 'Select Grade',
                onChange: setGradeSupported,
                tags: gradeTags,
                setTags: setGradeTags,
              })}
            </View>

            {/* Section 4 · Growth stages */}
            <Text style={styles.subSectionTitle}>Section 4 · Growth stages</Text>
            <Text style={[styles.helperText, styles.helperTextBeforeCard]}>Typical days spent in each of the 7 stages. All optional.</Text>
            <View style={styles.formCard}>
              <Text style={styles.fieldLabel}>1. Seeding (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.seeding}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, seeding: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>2. Germination (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.germination}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, germination: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>3. Vegetative (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.vegetative}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, vegetative: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>4. Flowering (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.flowering}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, flowering: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>5. Fruit-setting (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.fruitSetting}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, fruitSetting: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>6. Ripening (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.ripening}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, ripening: val }))}
                keyboardType="numeric"
              />

              <Text style={styles.fieldLabel}>7. Harvest (days)</Text>
              <TextInput
                style={styles.textInput}
                value={growthStages.harvest}
                onChangeText={(val) => setGrowthStages((p) => ({ ...p, harvest: val }))}
                keyboardType="numeric"
              />

              {/* Total Banner */}
              <View style={styles.totalDaysBanner}>
                <Text style={styles.totalDaysText}>Total: {totalCropGrowthDays} days</Text>
              </View>
            </View>

            <View style={styles.formCard}>
              <Text style={styles.fieldLabel}>Notes</Text>
              <TextInput
                style={styles.textArea}
                value={cropNotes}
                onChangeText={setCropNotes}
                multiline
                numberOfLines={3}
                placeholder="Up to 300 characters."
                placeholderTextColor={adminColors.placeholder}
              />

              <View style={styles.uploadRow}>
                <TouchableOpacity style={styles.uploadDashedBtn} activeOpacity={0.7} disabled accessibilityState={{ disabled: true }}>
                  <UploadIcon size={16} color={adminColors.brand} />
                  <Text style={styles.uploadDashedBtnText}>Upload Crop image</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.uploadDashedBtn} activeOpacity={0.7} disabled accessibilityState={{ disabled: true }}>
                  <UploadIcon size={16} color={adminColors.brand} />
                  <Text style={styles.uploadDashedBtnText}>Upload Crop Document</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.btnRow}>
              <TouchableOpacity
                testID="farmrec.add.crops.save"
                style={[styles.primarySolidBtn, { flex: 1 }, styles.actionUnavailable]}
                disabled
                accessibilityRole="button"
                accessibilityState={{ disabled: true }}
              >
                <Text style={styles.primarySolidBtnText}>Save Crop</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.cancelBtn, { flex: 1 }]} onPress={onBack}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.unavailableNote}>{t('wiringFarmers.records.saveUnavailable')}</Text>
          </View>
        )}

        {/* ═══════════════════════════════════════════════════
            4. LIVESTOCK RECORDS FORM (5 Steps Exact UI)
        ═════════════════════════════════════════════════════ */}
        {activeTab === 'Livestock' && (
          <View>
            <Text style={styles.sectionHeading}>Livestock Records</Text>

            {/* Step fraction & Segmented Progress Bar */}
            <Text style={styles.stepFractionText}>{livestockStep}/5</Text>
            <View style={styles.progressSegmentsBar}>
              {[1, 2, 3, 4, 5].map((seg) => (
                <View
                  key={seg}
                  style={[
                    styles.segmentDash,
                    seg <= livestockStep ? styles.segmentDashActive : styles.segmentDashInactive,
                  ]}
                />
              ))}
            </View>

            {/* STEP 1: Basic Information */}
            {livestockStep === 1 && (
              <View>
                <Text style={styles.stepTitle}>Step 1: Basic Information</Text>

                <View style={styles.avatarPhotoContainer}>
                  <View style={styles.avatarCirclePhoto}>
                    <Svg width={36} height={36} viewBox="0 0 24 24" fill={adminColors.brand}>
                      <Circle cx="12" cy="14" r="4" />
                      <Circle cx="6.5" cy="8.5" r="2.2" />
                      <Circle cx="17.5" cy="8.5" r="2.2" />
                      <Circle cx="9" cy="5" r="1.8" />
                      <Circle cx="15" cy="5" r="1.8" />
                    </Svg>
                    <View style={styles.cameraIconBadge}>
                      <ImageIcon size={12} color={adminColors.onBrand} />
                    </View>
                  </View>
                  <Text style={styles.avatarPhotoLabel}>Add photo (optional)</Text>
                </View>

                <View style={styles.formCard}>
                  {renderSelectOrAddField({
                    label: 'Livestock Type',
                    required: true,
                    optionKey: 'livestockType',
                    value: livestockType,
                    placeholder: 'Select Livestock Type',
                    onChange: setLivestockType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Livestock ID',
                    required: true,
                    optionKey: 'livestockId',
                    value: livestockId,
                    placeholder: 'Select Livestock ID',
                    onChange: setLivestockId,
                  })}

                  {renderSelectOrAddField({
                    label: 'Species',
                    required: true,
                    optionKey: 'livestockSpecies',
                    value: livestockSpecies,
                    placeholder: 'Select Species',
                    onChange: setLivestockSpecies,
                  })}

                  {renderSelectOrAddField({
                    label: 'Gender',
                    required: true,
                    optionKey: 'livestockGender',
                    value: livestockGender,
                    placeholder: 'Select Gender',
                    onChange: setLivestockGender,
                  })}

                  {renderSelectOrAddField({
                    label: 'Source Farm',
                    required: true,
                    optionKey: 'sourceFarm',
                    value: sourceFarm,
                    placeholder: 'Select Source Farm',
                    onChange: setSourceFarm,
                  })}

                  {renderSelectOrAddField({
                    label: 'Organic status',
                    required: true,
                    optionKey: 'organicStatus',
                    value: organicStatus,
                    placeholder: 'Select Organic status',
                    onChange: setOrganicStatus,
                  })}

                  <Text style={styles.fieldLabel}>Tag (required)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={livestockTag}
                    onChangeText={setLivestockTag}
                    placeholder="Unique per farmer in any case"
                    placeholderTextColor={adminColors.placeholder}
                  />

                  <Text style={styles.fieldLabel}>Name</Text>
                  <TextInput
                    style={styles.textInput}
                    value={livestockName}
                    onChangeText={setLivestockName}
                    placeholder="Optional"
                    placeholderTextColor={adminColors.placeholder}
                  />

                  <Text style={styles.fieldLabel}>Acquired on (required)</Text>
                  <View style={styles.inputWithIconWrap}>
                    <TextInput
                      style={styles.inputWithIcon}
                      value={acquiredOn}
                      onChangeText={setAcquiredOn}
                      placeholder="28-10-2026"
                      placeholderTextColor={adminColors.placeholder}
                    />
                    <TouchableOpacity
                      onPress={() => setCalendarTarget('acquired')}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Pick acquired date"
                    >
                      <CalendarIcon size={18} color={adminColors.muted} />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.fieldLabel}>Notes</Text>
                  <TextInput
                    style={styles.textArea}
                    value={livestockNotes}
                    onChangeText={setLivestockNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <TouchableOpacity
                  style={styles.primarySolidBtn}
                  onPress={() => setLivestockStep(2)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.primarySolidBtnText}>Next</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* STEP 2: Feed Record */}
            {livestockStep === 2 && (
              <View>
                <Text style={styles.stepTitle}>Step 2: Feed Record</Text>
                <View style={styles.formCard}>
                  {renderSelectOrAddField({
                    label: 'Feed Plan',
                    required: true,
                    optionKey: 'feedPlan',
                    value: feedPlan,
                    placeholder: 'Select Feed Plan',
                    onChange: setFeedPlan,
                  })}

                  {renderSelectOrAddField({
                    label: 'Feed Type',
                    required: true,
                    optionKey: 'feedType',
                    value: feedType,
                    placeholder: 'Select Feed Type',
                    onChange: setFeedType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Source',
                    required: true,
                    optionKey: 'feedSource',
                    value: feedSource,
                    placeholder: 'Select Source',
                    onChange: setFeedSource,
                  })}

                  <Text style={styles.fieldLabel}>Notes</Text>
                  <TextInput
                    style={styles.textArea}
                    value={feedNotes}
                    onChangeText={setFeedNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.cancelBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(1)}
                  >
                    <Text style={styles.cancelBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primarySolidBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(3)}
                  >
                    <Text style={styles.primarySolidBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* STEP 3: Production Record */}
            {livestockStep === 3 && (
              <View>
                <Text style={styles.stepTitle}>Step 3: Production Record</Text>
                <View style={styles.formCard}>
                  {renderSelectOrAddField({
                    label: 'Production Type',
                    required: true,
                    optionKey: 'prodType',
                    value: prodType,
                    placeholder: 'Select Production Type',
                    onChange: setProdType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Production section',
                    required: true,
                    optionKey: 'prodSection',
                    value: prodSection,
                    placeholder: 'Select Production section',
                    onChange: setProdSection,
                  })}

                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1.5 }}>
                      <Text style={styles.fieldLabel}>Production Quantity *</Text>
                      <TextInput
                        style={styles.textInput}
                        value={prodQty}
                        onChangeText={setProdQty}
                        placeholder="12"
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      {renderSelectOrAddField({
                        label: 'Unit',
                        optionKey: 'prodGenderUnit',
                        value: prodGenderUnit,
                        placeholder: 'Unit',
                        onChange: setProdGenderUnit,
                        showAddControl: false,
                      })}
                    </View>
                  </View>

                  {renderSelectOrAddField({
                    label: 'Fat %',
                    required: true,
                    optionKey: 'prodFat',
                    value: prodFat,
                    placeholder: 'Select Fat %',
                    onChange: setProdFat,
                  })}

                  {renderSelectOrAddField({
                    label: 'Quality grade',
                    required: true,
                    optionKey: 'qualityGrade',
                    value: qualityGrade,
                    placeholder: 'Select Quality grade',
                    onChange: setQualityGrade,
                  })}

                  {renderSelectOrAddField({
                    label: 'Appearance type',
                    required: true,
                    optionKey: 'appearanceType',
                    value: appearanceType,
                    placeholder: 'Select Appearance type',
                    onChange: setAppearanceType,
                  })}

                  <Text style={styles.fieldLabel}>Notes</Text>
                  <TextInput
                    style={styles.textArea}
                    value={prodNotes}
                    onChangeText={setProdNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.cancelBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(2)}
                  >
                    <Text style={styles.cancelBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primarySolidBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(4)}
                  >
                    <Text style={styles.primarySolidBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* STEP 4: Breeding Record (Images 1 & 2) */}
            {livestockStep === 4 && (
              <View>
                <Text style={styles.stepTitle}>Step 4: Breeding Record</Text>
                <View style={styles.formCard}>
                  {renderSelectOrAddField({
                    label: 'Breed Type',
                    required: true,
                    optionKey: 'breedType',
                    value: breedType,
                    placeholder: 'Select Breed Type',
                    onChange: setBreedType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Sire / Bull',
                    required: true,
                    optionKey: 'sireBull',
                    value: sireBull,
                    placeholder: 'Select Sire / Bull',
                    onChange: setSireBull,
                  })}

                  {renderSelectOrAddField({
                    label: 'Breeding Method',
                    required: true,
                    optionKey: 'breedingMethod',
                    value: breedingMethod,
                    placeholder: 'Select Breeding Method',
                    onChange: setBreedingMethod,
                  })}

                  {renderSelectOrAddField({
                    label: 'Breed color',
                    required: true,
                    optionKey: 'breedColor',
                    value: breedColor,
                    placeholder: 'Select Breed color',
                    onChange: setBreedColor,
                  })}

                  {renderSelectOrAddField({
                    label: 'Insemination type',
                    required: true,
                    optionKey: 'inseminationType',
                    value: inseminationType,
                    placeholder: 'Select Insemination type',
                    onChange: setInseminationType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Pregnancy check Type',
                    required: true,
                    optionKey: 'pregnancyCheckType',
                    value: pregnancyCheckType,
                    placeholder: 'Select Check Type',
                    onChange: setPregnancyCheckType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Pregnancy Result',
                    required: true,
                    optionKey: 'pregnancyResult',
                    value: pregnancyResult,
                    placeholder: 'Select Pregnancy Result',
                    onChange: setPregnancyResult,
                  })}

                  {renderSelectOrAddField({
                    label: 'Examination method',
                    required: true,
                    optionKey: 'examinationMethod',
                    value: examinationMethod,
                    placeholder: 'Select Examination method',
                    onChange: setExaminationMethod,
                  })}

                  {renderSelectOrAddField({
                    label: 'Calving',
                    required: true,
                    optionKey: 'calving',
                    value: calving,
                    placeholder: 'Select Calving',
                    onChange: setCalving,
                  })}

                  {renderSelectOrAddField({
                    label: 'Calving Outcome',
                    required: true,
                    optionKey: 'calvingOutcome',
                    value: calvingOutcome,
                    placeholder: 'Select Calving Outcome',
                    onChange: setCalvingOutcome,
                  })}

                  {renderSelectOrAddField({
                    label: 'Delivery type',
                    required: true,
                    optionKey: 'deliveryType',
                    value: deliveryType,
                    placeholder: 'Select Delivery type',
                    onChange: setDeliveryType,
                  })}

                  <Text style={styles.fieldLabel}>Expected Delivery Day *</Text>
                  <TextInput
                    style={styles.textInput}
                    value={expectedDeliveryDay}
                    onChangeText={setExpectedDeliveryDay}
                    placeholder="e.g. 15-11-2026"
                    placeholderTextColor={adminColors.placeholder}
                  />

                  <Text style={styles.fieldLabel}>Notes</Text>
                  <TextInput
                    style={styles.textArea}
                    value={breedingNotes}
                    onChangeText={setBreedingNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.cancelBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(3)}
                  >
                    <Text style={styles.cancelBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primarySolidBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(5)}
                  >
                    <Text style={styles.primarySolidBtnText}>Next</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* STEP 5: Health Record (Images 3 & 4) */}
            {livestockStep === 5 && (
              <View>
                <Text style={styles.stepTitle}>Step 5: Health Record</Text>
                <View style={styles.formCard}>
                  {renderSelectOrAddField({
                    label: 'Checkup Type',
                    required: true,
                    optionKey: 'checkupType',
                    value: checkupType,
                    placeholder: 'Select Checkup Type',
                    onChange: setCheckupType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Health status',
                    required: true,
                    optionKey: 'healthStatus',
                    value: healthStatus,
                    placeholder: 'Select Health status',
                    onChange: setHealthStatus,
                  })}

                  {renderSelectOrAddField({
                    label: 'Treatment type',
                    required: true,
                    optionKey: 'treatmentType',
                    value: treatmentType,
                    placeholder: 'Select Treatment type',
                    onChange: setTreatmentType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Medicine type',
                    required: true,
                    optionKey: 'medicineType',
                    value: medicineType,
                    placeholder: 'Select Medicine type',
                    onChange: setMedicineType,
                  })}

                  {renderSelectOrAddField({
                    label: 'Frequency',
                    required: true,
                    optionKey: 'frequency',
                    value: frequency,
                    placeholder: 'Select Frequency',
                    onChange: setFrequency,
                  })}

                  {renderSelectOrAddField({
                    label: 'Symptoms / Observations',
                    required: true,
                    optionKey: 'symptomsObservations',
                    value: symptomsObservations,
                    placeholder: 'Select Symptoms / Observations',
                    onChange: setSymptomsObservations,
                  })}

                  {renderSelectOrAddField({
                    label: 'Examination findings',
                    required: true,
                    optionKey: 'examinationFindings',
                    value: examinationFindings,
                    placeholder: 'Select Examination findings',
                    onChange: setExaminationFindings,
                  })}

                  {renderSelectOrAddField({
                    label: 'Diagnosis',
                    required: true,
                    optionKey: 'diagnosis',
                    value: diagnosis,
                    placeholder: 'Select Diagnosis',
                    onChange: setDiagnosis,
                  })}

                  {renderSelectOrAddField({
                    label: 'Treatment required',
                    required: true,
                    optionKey: 'treatmentRequired',
                    value: treatmentRequired,
                    placeholder: 'Select Treatment required',
                    onChange: setTreatmentRequired,
                  })}

                  {renderSelectOrAddField({
                    label: 'Target parasite',
                    required: true,
                    optionKey: 'targetParasite',
                    value: targetParasite,
                    placeholder: 'Select Target parasite',
                    onChange: setTargetParasite,
                  })}

                  {renderSelectOrAddField({
                    label: 'Administration route',
                    required: true,
                    optionKey: 'administrationRoute',
                    value: administrationRoute,
                    placeholder: 'Select Administration route',
                    onChange: setAdministrationRoute,
                  })}

                  <Text style={styles.fieldLabel}>Notes</Text>
                  <TextInput
                    style={styles.textArea}
                    value={healthNotes}
                    onChangeText={setHealthNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.cancelBtn, { flex: 1 }]}
                    onPress={() => setLivestockStep(4)}
                  >
                    <Text style={styles.cancelBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="farmrec.add.livestock.save"
                    style={[styles.primarySolidBtn, { flex: 1 }, !saveEnabled && styles.actionUnavailable]}
                    disabled={!saveEnabled || createAnimal.isPending || !farmerId || !livestockSpecies.trim()}
                    onPress={() => {
                      if (!saveEnabled) return;
                      const payload = {
                        species: livestockSpecies.trim(),
                        ...(breedType.trim() ? { breed: breedType.trim() } : {}),
                        ...(livestockTag.trim() ? { tagNumber: livestockTag.trim() } : {}),
                        ...(acquiredOn.trim() ? { acquisitionDate: acquiredOn.trim() } : {}),
                        ...(healthStatus.trim() ? { healthStatus: healthStatus.trim() } : {}),
                        ...(livestockNotes.trim() ? { notes: livestockNotes.trim() } : {}),
                      };
                      createAnimal.mutate(payload, {
                        onSuccess: () => {
                          onSave?.('Livestock', payload);
                          onBack();
                        },
                      });
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.primarySolidBtnText}>Save Livestock</Text>
                  </TouchableOpacity>
                </View>
                {!saveEnabled ? <Text style={styles.unavailableNote}>{t('wiringFarmers.records.saveUnavailable')}</Text> : null}
              </View>
            )}
          </View>
        )}

        {/* ═══════════════════════════════════════════════════
            5. ASSETS RECORDS FORM (Image 5: Register assets)
        ═════════════════════════════════════════════════════ */}
        {activeTab === 'Assets' && (
          <View>
            <View style={styles.formCard}>
              {renderSelectOrAddField({
                label: 'Assets Type',
                required: true,
                optionKey: 'assetsType',
                value: assetsType,
                placeholder: 'Select Assets Type',
                onChange: setAssetsType,
              })}

              {renderSelectOrAddField({
                label: 'Category',
                required: true,
                optionKey: 'assetCategory',
                value: assetCategory,
                placeholder: 'Select Category',
                onChange: setAssetCategory,
              })}

              {renderSelectOrAddField({
                label: 'Sources',
                required: true,
                optionKey: 'assetSources',
                value: assetSources,
                placeholder: 'Select Sources',
                onChange: setAssetSources,
              })}
            </View>

            <TouchableOpacity
              testID="farmrec.add.assets.save"
              style={[styles.primarySolidBtn, !saveEnabled && styles.actionUnavailable]}
              disabled={!saveEnabled || createAsset.isPending || updateAsset.isPending || !farmerId || !assetsType.trim()}
              onPress={() => {
                if (!saveEnabled) return;
                const payload = {
                  name: assetsType.trim(),
                  category: assetCategory.trim() || 'GENERAL',
                  ...(assetSources.trim() ? { notes: assetSources.trim() } : {}),
                };
                if (isEditMode && initialRecord?.id) {
                  updateAsset.mutate(
                    { assetId: initialRecord.id, body: payload },
                    {
                      onSuccess: () => {
                        onSave?.('Assets', payload);
                        onBack();
                      },
                    },
                  );
                } else {
                  createAsset.mutate(payload, {
                    onSuccess: () => {
                      onSave?.('Assets', payload);
                      onBack();
                    },
                  });
                }
              }}
              accessibilityRole="button"
              activeOpacity={0.8}
            >
              <Text style={styles.primarySolidBtnText}>
                {isEditMode ? 'Save Changes' : 'Save Assets'}
              </Text>
            </TouchableOpacity>
            {!saveEnabled ? <Text style={styles.unavailableNote}>{t('wiringFarmers.records.saveUnavailable')}</Text> : null}
          </View>
        )}
      </ScrollView>

      {/* Shared Dropdown Picker Modal */}
      <Modal
        visible={activePicker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActivePicker(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setActivePicker(null)} />
          <View style={styles.pickerModalCard}>
            <Text style={styles.pickerModalTitle}>{activePicker?.label ?? 'Select option'}</Text>
            <ScrollView style={styles.pickerListScroll} showsVerticalScrollIndicator={false}>
              {activePicker?.options !== undefined && activePicker.options.length === 0 ? (
                <Text style={styles.pickerOptionRowText}>{t('produce.diaryForm.noCrops')}</Text>
              ) : null}
              {(activePicker ? activePicker.options ?? fieldOptions[activePicker.key] ?? [] : []).map((opt) => {
                const selected = activePicker?.selectedValue === opt;
                return (
                  <TouchableOpacity
                    key={opt}
                    style={[styles.pickerOptionRow, selected && styles.pickerOptionRowActive]}
                    onPress={() => {
                      activePicker?.onSelect(opt);
                      setActivePicker(null);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.pickerOptionRowText,
                        selected && styles.pickerOptionRowTextActive,
                      ]}
                    >
                      {activePicker?.optionLabel ? activePicker.optionLabel(opt) : opt}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Shared + Add Option Prompt Modal */}
      <Modal
        visible={addOptionPrompt !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setAddOptionPrompt(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setAddOptionPrompt(null)} />
          <View style={styles.pickerModalCard}>
            <Text style={styles.pickerModalTitle}>Add {addOptionPrompt?.label ?? 'Option'}</Text>
            <TextInput
              style={styles.textInput}
              value={newOptionText}
              onChangeText={setNewOptionText}
              placeholder={`Enter ${addOptionPrompt?.label ?? 'option'}`}
              placeholderTextColor={adminColors.placeholder}
              autoFocus
            />
            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.cancelBtn, { flex: 1 }]}
                onPress={() => setAddOptionPrompt(null)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primarySolidBtn, { flex: 1 }]}
                onPress={() => {
                  const trimmed = newOptionText.trim();
                  if (!trimmed) return;
                  addOptionPrompt?.onApply(trimmed);
                  setAddOptionPrompt(null);
                }}
              >
                <Text style={styles.primarySolidBtnText}>Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <AdminConfirmDialog
        visible={dialog !== null}
        title={dialog?.title ?? ''}
        message={dialog?.message ?? ''}
        variant={dialog?.variant ?? 'info'}
        destructive={dialog?.destructive ?? false}
        confirmLabel={dialog?.confirmLabel ?? t('produce.ok')}
        cancelLabel={dialog?.cancelLabel ?? t('produce.cancel')}
        onConfirm={() => {
          const confirmed = dialog;
          setDialog(null);
          confirmed?.onConfirm?.();
        }}
        onCancel={dialog?.onCancel}
      />

      <AdminCalendarPickerModal
        visible={calendarTarget !== null}
        value={acquiredOn}
        onSelect={setAcquiredOn}
        onClose={() => setCalendarTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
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
  tabsContainer: {
    backgroundColor: adminColors.canvas,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabButton: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  tabButtonActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  tabButtonText: {
    ...adminType.caption,
    fontSize: 12,
    fontWeight: '700',
    color: adminColors.ink,
  },
  tabButtonTextActive: {
    color: adminColors.onBrand,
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
    fontWeight: '600',
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
    marginTop: adminSpacing.lg,
  },
  // minHeight, not height: a fixed height clips the text at large system font scales. 42 matches the dropdowns.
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
  inputWithIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    minHeight: 42,
  },
  inputWithIcon: {
    flex: 1,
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
    fontWeight: '700',
    color: adminColors.brand,
  },
  // Diary tab: an activity input shares its row with + Add (first) or a remove control (the rest); each extra
  // row sits sm under the one above, the same gap the chip rows use.
  activityInput: {
    flex: 1,
  },
  activityInputRowNext: {
    marginTop: adminSpacing.sm,
  },
  // Edit mode: + Add sits under the list of rows, the same sm gap below the last input.
  diaryEditAddBtn: {
    marginTop: adminSpacing.sm,
    alignSelf: 'flex-start',
  },
  diaryEditError: {
    ...adminType.body,
    color: adminColors.danger.text,
    marginBottom: adminSpacing.sm,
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
    paddingVertical: 8,
    ...adminType.body,
    fontSize: 13,
    color: adminColors.ink,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  // Unlike AddCropTypeScreen, Save / Next also stand alone here (Diary, Plant, Livestock step 1, Assets), so the
  // buttons own the top margin and btnRow adds none: a lone button and a Back / Next row then start at the same
  // distance below the card, and both buttons in a row share one top edge.
  primarySolidBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: adminSpacing.md,
  },
  primarySolidBtnText: {
    ...adminType.body,
    color: adminColors.onBrand,
    fontWeight: '700',
    fontSize: 15,
  },
  codeGenerateRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: adminSpacing.sm,
  },
  generateBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1.2,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  generateBtnText: {
    ...adminType.caption,
    fontWeight: '700',
    color: adminColors.brand,
  },
  helperText: {
    ...adminType.caption,
    fontSize: 11,
    color: adminColors.muted,
    marginTop: adminSpacing.sm,
  },
  // A hint that sits between a section title and its card needs the title-to-card gap below it.
  helperTextBeforeCard: {
    marginBottom: adminSpacing.sm,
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
  uploadRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
    marginTop: adminSpacing.md,
  },
  uploadDashedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: 8,
    backgroundColor: adminColors.card,
  },
  uploadDashedBtnText: {
    ...adminType.caption,
    fontSize: 11,
    fontWeight: '600',
    color: adminColors.brandDeep,
  },
  btnRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  cancelBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: adminSpacing.md,
  },
  cancelBtnText: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '600',
    fontSize: 14,
  },
  stepFractionText: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.muted,
    marginBottom: 4,
  },
  progressSegmentsBar: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: adminSpacing.md,
  },
  segmentDash: {
    flex: 1,
    height: 4,
    borderRadius: 2,
  },
  segmentDashActive: {
    backgroundColor: adminColors.brand,
  },
  segmentDashInactive: {
    backgroundColor: adminColors.border,
  },
  stepTitle: {
    ...adminType.rowTitle,
    fontSize: 14,
    fontWeight: '700',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
  },
  avatarPhotoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: adminSpacing.sm,
  },
  avatarCirclePhoto: {
    width: 64,
    height: 64,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraIconBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: adminColors.brand,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: adminColors.card,
  },
  avatarPhotoLabel: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.muted,
    marginTop: 4,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  reviewSummaryCard: {
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginTop: adminSpacing.sm,
  },
  reviewSummaryTitle: {
    ...adminType.rowTitle,
    fontSize: 13,
    fontWeight: '700',
    color: adminColors.ink,
    marginBottom: 4,
  },
  reviewSummaryRow: {
    ...adminType.caption,
    fontSize: 12,
    color: adminColors.muted,
    marginTop: 2,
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
  actionUnavailable: {
    opacity: 0.5,
  },
  unavailableNote: {
    ...adminType.caption,
    color: adminColors.muted,
    textAlign: 'center',
    marginTop: adminSpacing.xs,
  },
});

