import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenStatusBar, SafeAreaView, appAlert } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { authPalette as P, spacing, typography } from '../../../theme';
import { getLocale, t } from '../../../../../i18n/farmer';
import { createIdempotencyKeyCache } from '../../../../../shell/api/idempotency';
import { ApiError, createCropInput, type CropInputUnit } from '../../../api/crops';
import { todayInKolkata } from '../../certifications/certificationForm';
import { IN_GROUND_CROP_STATUSES, useActiveCropItems, type CropItem } from './cropItems';
import {
  FERTIGATION_UNITS,
  inputTypeLabelKey,
  npkBodyFor,
  unitLabelKey,
  useApprovedInputs,
  useMyInputSuggestions,
  type FertigationInputChoice,
} from './fertigationCatalogue';
import { formatPhRange, formatReferenceNumber, useCropReference } from './cropReference';
import { RequestInputModal } from './RequestInputModal';
import { useCatalogOptions } from '../catalogOptions/useCatalogOptions';
import { catalogOptionLabel, findCatalogOption } from '../catalogOptions/catalogDropdownModel';
import type { InputStatus } from '../../../api/inputs';
import { parseQuantity } from './fertigationQuantity';
import { normalizeDecimal, useFieldValidation } from '../../../utils/validation';
import { FieldErrorText } from '../FieldErrorText';
import {
  FIELD_FONT_SIZE,
  FIELD_GROUP_GAP,
  FIELD_LABEL_GAP,
  FIELD_MIN_HEIGHT,
  FIELD_RADIUS,
  fieldBoxSize,
} from '../formFieldSizes';
import { FERTIGATION_FIELD_ORDER, FERTIGATION_RULES } from './fertigationValidation';
import { NextApplicationDateField } from './NextApplicationDateField';
import { isBeforeApplied, nextDateBadge } from './nextApplicationDate';

// ─────────────────────────────────────────────
// Vector Icons (Strictly no emojis, theme tokens only)
// ─────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FieldBoxIcon({ size = 15, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="18" height="18" rx="3" stroke={color} strokeWidth="2.4" />
      <Line x1="3" y1="12" x2="21" y2="12" stroke={color} strokeWidth="1.8" strokeDasharray="3 3" />
      <Line x1="12" y1="3" x2="12" y2="21" stroke={color} strokeWidth="1.8" strokeDasharray="3 3" />
    </Svg>
  );
}

function InfoCircleIcon({ size = 16, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Line x1="12" y1="11" x2="12" y2="16" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="12" cy="8" r="1.2" fill={color} />
    </Svg>
  );
}

function FlaskIcon({ size = 16, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10 3v4.5L5 18a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3L14 7.5V3"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1="8.5" y1="3" x2="15.5" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="7" y1="15.5" x2="17" y2="15.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function ChevronDownIcon({ size = 18, color = P.forestGreen }: { size?: number; color?: string }) {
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

function CalculatorIcon({ size = 18, color = P.forestGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="2" width="16" height="20" rx="3" stroke={color} strokeWidth="2" />
      <Rect x="7" y="5" width="10" height="4" rx="1" fill={color} fillOpacity={0.2} stroke={color} strokeWidth="1.5" />
      <Circle cx="8" cy="13" r="1" fill={color} />
      <Circle cx="12" cy="13" r="1" fill={color} />
      <Circle cx="16" cy="13" r="1" fill={color} />
      <Circle cx="8" cy="17" r="1" fill={color} />
      <Circle cx="12" cy="17" r="1" fill={color} />
      <Circle cx="16" cy="17" r="1" fill={color} />
    </Svg>
  );
}

function CalendarIcon({ size = 16, color = P.twGray600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="3" stroke={color} strokeWidth="2" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="2" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkIcon({ size = 18, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17l-5-5"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseIcon({ size = 18, color = P.twGray800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─────────────────────────────────────────────
// Data sources
// ─────────────────────────────────────────────
//
//  - crops: the farmer's GROWING crops (cropItems.ts, API-backed). A PLANNED
//    crop is not in the ground yet, so nothing can be applied to it;
//  - approved inputs (name, type, method, unit, PHI, dosage text, N-P-K %):
//    the admin catalogue, GET /inputs (fertigationCatalogue.ts). No list of
//    the app's own: empty, loading or failed shows an honest state;
//  - application methods: the admin list, GET /farmers/me/catalog-options
//    ?kind=APPLICATION_METHOD (the log stores the method NAME);
//  - the crop's ideal pH and N/P/K reference (kg per hectare): GET
//    /farmers/me/crops/{id}/reference-values (BR-307), "—" when not set;
//  - there is NO unit price anywhere (no API field, no system_config key), so
//    the cost is never calculated: it is an optional amount the farmer types
//    (sent as `costInr`, a decimal string, only when entered);
//  - the next application date is an optional date the farmer picks (sent as
//    `nextApplicationDate` only when picked); nothing is scheduled by the app.

const UNITS: readonly CropInputUnit[] = FERTIGATION_UNITS.map((u) => u.unit);
const FIRST_UNIT: CropInputUnit = UNITS[0] ?? 'KG';

const REQUEST_STATUS_KEY = {
  PENDING: 'farmer.logFertigation.request.status.PENDING',
  APPROVED: 'farmer.logFertigation.request.status.APPROVED',
  INACTIVE: 'farmer.logFertigation.request.status.INACTIVE',
} as const satisfies Record<InputStatus, string>;

export interface LogFertigationScreenProps {
  crop?: CropItem | null | undefined;
  /**
   * An upcoming-application reminder's Log-now button: select this crop (by id, from the farmer's
   * in-ground crops) and the approved input with this name (case-insensitive) when they exist.
   * No match leaves that field for the farmer to choose; nothing else is guessed.
   */
  initialCropId?: string | undefined;
  initialInputName?: string | undefined;
  onBack?: (() => void) | undefined;
  onSave?: ((data?: unknown) => void) | undefined;
}

export function LogFertigationScreen({
  crop,
  initialCropId,
  initialInputName,
  onBack,
  onSave,
}: LogFertigationScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  // Android hardware back
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  // Selected crop / field
  // Crop picker options: the farmer's real active crops (see cropItems.ts).
  const {
    items: cropOptions,
    loading: cropsLoading,
    error: cropsError,
    reload: reloadCrops,
  } = useActiveCropItems({ statuses: IN_GROUND_CROP_STATUSES });
  const [selectedCrop, setSelectedCrop] = useState<CropItem | null>(crop ?? null);
  useEffect(() => {
    if (selectedCrop) return;
    if (initialCropId) {
      // Opened for one crop: never fall back to a different one.
      const match = cropOptions.find((item) => item.id === initialCropId);
      if (match) setSelectedCrop(match);
      return;
    }
    if (cropOptions[0]) setSelectedCrop(cropOptions[0]);
  }, [cropOptions, selectedCrop, initialCropId]);

  // The selected crop's admin reference values (BR-307), re-fetched when the crop changes.
  const cropReference = useCropReference(selectedCrop?.id);

  // Approved inputs (admin catalogue) and the farmer's own requests for missing ones.
  const approvedInputs = useApprovedInputs();
  const myRequests = useMyInputSuggestions();
  // Application methods (admin list).
  const methodOptions = useCatalogOptions('APPLICATION_METHOD');

  // Selected input: nothing is preselected; the farmer picks from the server's list.
  const [selectedInput, setSelectedInput] = useState<FertigationInputChoice | null>(null);
  const [method, setMethod] = useState<string>('');
  // Starts empty (still required): no real source gives a default quantity.
  const [quantity, setQuantity] = useState<string>('');
  const [unit, setUnit] = useState<CropInputUnit>(FIRST_UNIT);
  const [phiDays, setPhiDays] = useState<string>('');
  // Optional amount paid, in rupees, as typed. Empty = not recorded (omitted from the POST).
  const [cost, setCost] = useState<string>('');
  // Optional next application date (YYYY-MM-DD) the farmer picked; null = none.
  const [nextDate, setNextDate] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fieldValues = useMemo(() => ({ quantity, phiDays, cost }), [quantity, phiDays, cost]);
  const validation = useFieldValidation({ values: fieldValues, rules: FERTIGATION_RULES, order: FERTIGATION_FIELD_ORDER });

  // One Idempotency-Key per logical save: a retry of the same body after a
  // failure replays the same key, a changed form gets a new one (root CLAUDE.md 2.4).
  const idempotencyKeys = useRef(createIdempotencyKeyCache()).current;

  // Modals
  const [showCropModal, setShowCropModal] = useState(false);
  const [showInputModal, setShowInputModal] = useState(false);
  const [showMethodModal, setShowMethodModal] = useState(false);
  const [showUnitModal, setShowUnitModal] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);

  // Any value not set or not loaded shows this neutral value (see "Data sources" above).
  const noValue = t('farmer.logFertigation.empty');
  const unitLabel = (value: CropInputUnit): string => t(unitLabelKey(value));
  // A method is stored as its name. The admin list gives its label (Tamil when
  // set); a name no longer in the list is shown as it was stored.
  const methodLabel = (value: string): string => {
    if (value.trim() === '') return noValue;
    const option = findCatalogOption(methodOptions.options, value, 'name');
    return option ? catalogOptionLabel(option, getLocale()) : value;
  };
  // A unit the admin set as an input's default stays selectable even when the picker does not list it.
  const unitOptions: readonly CropInputUnit[] = UNITS.includes(unit) ? UNITS : [...UNITS, unit];

  const reference = cropReference.reference;
  const referenceValues = [
    { label: t('farmer.logFertigation.reference.idealPh'), value: formatPhRange(reference) },
    { label: t('farmer.logFertigation.reference.n'), value: formatReferenceNumber(reference?.nKgPerHa) },
    { label: t('farmer.logFertigation.reference.p'), value: formatReferenceNumber(reference?.pKgPerHa) },
    { label: t('farmer.logFertigation.reference.k'), value: formatReferenceNumber(reference?.kKgPerHa) },
  ];

  const handleSelectInput = (item: FertigationInputChoice) => {
    setSelectedInput(item);
    setMethod(item.method);
    setUnit(item.unit ?? FIRST_UNIT);
    setPhiDays(item.phiDays);
    setShowInputModal(false);
  };

  // A reminder's input is pre-selected once, when the approved list has the same name; the
  // farmer can change it afterwards, and no match leaves the field empty.
  const preselectDone = useRef(false);
  useEffect(() => {
    if (preselectDone.current || !initialInputName || approvedInputs.state !== 'ready') return;
    preselectDone.current = true;
    const wanted = initialInputName.trim().toLowerCase();
    const match = approvedInputs.items.find((item) => item.name.trim().toLowerCase() === wanted);
    if (match) handleSelectInput(match);
  }, [approvedInputs.state, approvedInputs.items, initialInputName]);

  // While the approved list failed to load and nothing is chosen, the input
  // selector is a retry; otherwise it opens the picker (which shows its own
  // loading / empty / error state).
  const handleInputPress = () => {
    if (!selectedInput && approvedInputs.state === 'error') {
      approvedInputs.retry();
      return;
    }
    setShowInputModal(true);
  };

  const openRequestModal = () => {
    setShowInputModal(false);
    setShowRequestModal(true);
  };

  const inputText = selectedInput
    ? selectedInput.name
    : approvedInputs.state === 'loading'
      ? t('farmer.logFertigation.input.loading')
      : approvedInputs.state === 'error'
        ? t('farmer.logFertigation.input.loadError')
        : approvedInputs.items.length === 0
          ? t('farmer.logFertigation.input.empty')
          : t('farmer.logFertigation.input.placeholder');

  // While the crop list failed to load and nothing is selected, the field
  // selector is a retry; otherwise it opens the crop picker.
  const handleFieldPress = () => {
    if (!selectedCrop && cropsError) {
      void reloadCrops();
      return;
    }
    setShowCropModal(true);
  };

  const fieldText = selectedCrop
    ? t('farmer.logFertigation.field.option', { zone: selectedCrop.zone, crop: selectedCrop.name })
    : cropsLoading
      ? t('farmer.logFertigation.field.loading')
      : cropsError
        ? t('farmer.logFertigation.field.loadError')
        : t('farmer.logFertigation.field.placeholder');

  const handleSave = async () => {
    if (isSaving) return;
    if (!selectedCrop?.id) {
      appAlert(
        t('farmer.logFertigation.alert.cropRequiredTitle'),
        t('farmer.logFertigation.alert.cropRequiredBody'),
        undefined,
        { tone: 'warning' },
      );
      return;
    }
    if (!selectedInput) {
      appAlert(
        t('farmer.logFertigation.alert.inputRequiredTitle'),
        t('farmer.logFertigation.alert.inputRequiredBody'),
        undefined,
        { tone: 'warning' },
      );
      return;
    }
    // Inline messages under quantity / PHI; the Alert below stays as the backstop.
    const { valid: fieldsValid } = validation.validateAll();
    const parsedQuantity = parseQuantity(quantity);
    if (parsedQuantity === null) {
      appAlert(
        t('farmer.logFertigation.alert.invalidQuantityTitle'),
        t('farmer.logFertigation.alert.invalidQuantityBody'),
        undefined,
        { tone: 'warning' },
      );
      return;
    }
    if (!fieldsValid) return;
    // The log is always dated today (India), so a next date before today is before the
    // application itself (the server answers 422); the field shows the message.
    const appliedOn = todayInKolkata();
    if (nextDate !== null && isBeforeApplied(nextDate, appliedOn)) return;

    // Only what the farmer chose or typed is recorded, plus the chosen input's
    // admin-set N-P-K percentages (BR-56), sent only when the admin set them,
    // so the NPK contribution reflects the real product. The cost is what the
    // farmer typed, as a decimal string (CropInputCost, never a float), and is
    // omitted when left empty; the next date is omitted unless picked.
    const phi = phiDays.trim();
    const costInr = cost.trim() === '' ? null : normalizeDecimal(cost);
    const body = {
      inputType: selectedInput.backendType,
      inputName: selectedInput.name,
      ...npkBodyFor(selectedInput),
      appliedOn,
      // The API types quantity as a JSON number (numeric(10,2)); parsedQuantity
      // has at most 2 decimals, so Number() serialises back to the same digits.
      quantity: Number(parsedQuantity),
      unit,
      applicationMethod: method ? method.slice(0, 100) : undefined,
      notes: phi ? t('farmer.logFertigation.notes', { phi }) : undefined,
      ...(costInr === null ? {} : { costInr }),
      ...(nextDate === null ? {} : { nextApplicationDate: nextDate }),
    };
    const key = idempotencyKeys.keyFor(JSON.stringify([selectedCrop.id, body]));

    setIsSaving(true);
    try {
      const created = await createCropInput(selectedCrop.id, body, key);
      idempotencyKeys.reset();
      appAlert(
        t('farmer.logFertigation.alert.savedTitle'),
        t('farmer.logFertigation.alert.savedBody', { input: selectedInput.name, crop: selectedCrop.name }),
        [
          {
            text: t('farmer.logFertigation.alert.ok'),
            onPress: () => {
              if (onSave) {
                onSave(created);
              } else if (onBack) {
                onBack();
              }
            },
          },
        ],
    { tone: 'success' },
  );
    } catch (err: unknown) {
      const message =
        err instanceof ApiError && err.problem.detail
          ? err.problem.detail
          : t('farmer.logFertigation.error.saveFailed');
      appAlert(t('farmer.logFertigation.alert.saveFailedTitle'), message, undefined, { tone: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Header Bar */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.logFertigation.back')}
        >
          <ArrowBackIcon size={20} color={P.deepGreen} />
        </TouchableOpacity>

        <View style={styles.headerTextGroup}>
          <Text style={styles.headerTitle}>{t('farmer.logFertigation.title')}</Text>
          <Text style={styles.headerSubtitle}>{t('farmer.logFertigation.subtitle')}</Text>
        </View>

        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.logFertigation.cancel')}
        >
          <Text style={styles.cancelButtonText}>{t('farmer.logFertigation.cancel')}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Field Selector */}
        <View style={styles.formGroup}>
          <View style={styles.labelRow}>
            <FieldBoxIcon size={15} color={P.forestGreen} />
            <Text style={styles.label}>
              {t('farmer.logFertigation.field.label')} <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
          </View>

          <TouchableOpacity
            style={styles.selectBoxGreen}
            onPress={handleFieldPress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.logFertigation.field.select')}
          >
            <Text style={styles.selectBoxTextGreen}>{fieldText}</Text>
            <ChevronDownIcon size={18} color={P.forestGreen} />
          </TouchableOpacity>
        </View>

        {/* Reference Card (REFERENCE · CARROT) */}
        <View style={styles.referenceCard} testID="logFertigation.referenceCard">
          <View style={styles.referenceHeader}>
            <InfoCircleIcon size={16} color={P.forestGreen} />
            <Text style={styles.referenceHeaderText}>
              {t('farmer.logFertigation.reference.title', {
                crop: selectedCrop ? selectedCrop.name.toUpperCase() : noValue,
              })}
            </Text>
          </View>

          <View style={styles.statBoxesRow}>
            {referenceValues.map((item) => (
              <View key={item.label} style={styles.statBox}>
                <Text style={styles.statValue} testID="logFertigation.referenceValue">{item.value}</Text>
                <Text style={styles.statLabel}>{item.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Input Name Selector */}
        <View style={styles.formGroup}>
          <View style={styles.labelRow}>
            <FlaskIcon size={16} color={P.forestGreen} />
            <Text style={styles.label}>
              {t('farmer.logFertigation.input.label')} <Text style={styles.requiredAsterisk}>*</Text>
            </Text>
          </View>

          <TouchableOpacity
            style={styles.selectBoxGreen}
            onPress={handleInputPress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.logFertigation.input.select')}
            testID="logFertigation.inputSelect"
          >
            <Text style={styles.selectBoxTextGreen}>{inputText}</Text>
            <ChevronDownIcon size={18} color={P.forestGreen} />
          </TouchableOpacity>

          <Text style={styles.helpText}>
            {t('farmer.logFertigation.input.help')}
          </Text>
        </View>

        {/* Type & Method Row */}
        <View style={styles.rowTwoCols}>
          {/* Type */}
          <View style={styles.col}>
            <Text style={styles.subLabel}>{t('farmer.logFertigation.inputType.label')}</Text>
            <View style={styles.autoFieldBox}>
              <Text style={styles.autoFieldValue} testID="logFertigation.inputTypeValue">
                {/* The admin's type for the chosen input; none chosen, or none set, is "—". */}
                {selectedInput?.adminType ? t(inputTypeLabelKey(selectedInput.adminType)) : noValue}
              </Text>
              <View style={styles.autoBadge}>
                <Text style={styles.autoBadgeText}>{t('farmer.logFertigation.auto')}</Text>
              </View>
            </View>
          </View>

          {/* Method */}
          <View style={styles.col}>
            <Text style={styles.subLabel}>{t('farmer.logFertigation.method.label')}</Text>
            <TouchableOpacity
              style={styles.methodSelectBox}
              onPress={() => setShowMethodModal(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.logFertigation.method.select')}
            >
              <Text style={styles.methodSelectText}>{methodLabel(method)}</Text>
              <ChevronDownIcon size={18} color={P.twGray500} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Dosage Guidance */}
        <View style={styles.formGroup}>
          <Text style={styles.subLabel}>{t('farmer.logFertigation.dosage.label')}</Text>
          <View style={styles.dosageBox}>
            {/* The admin's dosage guidance text for the chosen input, as written. */}
            <Text style={styles.dosageText} testID="logFertigation.dosage">
              {selectedInput?.dosage ?? noValue}
            </Text>
          </View>
        </View>

        {/* Quantity & PHI (days) Row */}
        <View style={styles.rowTwoCols}>
          {/* Quantity */}
          <View style={styles.colQty}>
            <Text style={styles.subLabel}>{t('farmer.logFertigation.quantity.label')}</Text>
            <View style={styles.qtyInputRow}>
              <TextInput
                testID="logFertigation.quantity"
                style={styles.qtyInput}
                value={quantity}
                onChangeText={setQuantity}
                onBlur={() => validation.onBlur('quantity')}
                maxLength={11}
                keyboardType="decimal-pad"
                accessibilityLabel={t('farmer.logFertigation.quantity.label')}
              />
              <TouchableOpacity
                style={styles.unitBtn}
                onPress={() => setShowUnitModal(true)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.logFertigation.unit.select')}
              >
                <Text style={styles.unitBtnText}>{unitLabel(unit)}</Text>
              </TouchableOpacity>
            </View>
            <FieldErrorText message={validation.messageFor('quantity')} testID="logFertigation.quantityError" />
          </View>

          {/* PHI (days) */}
          <View style={styles.colPhi}>
            <Text style={styles.subLabel}>{t('farmer.logFertigation.phi.label')}</Text>
            <TextInput
              style={styles.phiInput}
              value={phiDays}
              onChangeText={setPhiDays}
              onBlur={() => validation.onBlur('phiDays')}
              maxLength={3}
              keyboardType="number-pad"
              accessibilityLabel={t('farmer.logFertigation.phi.a11y')}
            />
            <FieldErrorText message={validation.messageFor('phiDays')} testID="logFertigation.phiError" />
          </View>
        </View>

        {/* Cost card: the amount the farmer paid, optional. No unit price exists, so nothing is calculated. */}
        <View style={styles.costCard}>
          <View style={styles.costLeftRow}>
            <View style={styles.calcIconBox}>
              <CalculatorIcon size={18} color={P.forestGreen} />
            </View>
            <View style={styles.costBody}>
              <Text style={styles.costFormula}>{t('farmer.logFertigation.cost.label')}</Text>
              <View style={styles.costInputRow}>
                <Text style={styles.costPrefix}>{t('farmer.logFertigation.cost.prefix')}</Text>
                <TextInput
                  testID="logFertigation.cost"
                  style={styles.costInput}
                  value={cost}
                  onChangeText={setCost}
                  onBlur={() => validation.onBlur('cost')}
                  maxLength={11}
                  keyboardType="decimal-pad"
                  placeholder={t('farmer.logFertigation.cost.placeholder')}
                  placeholderTextColor={P.twGray400}
                  accessibilityLabel={t('farmer.logFertigation.cost.a11y')}
                />
              </View>
              <FieldErrorText message={validation.messageFor('cost')} testID="logFertigation.costError" />
            </View>
          </View>

          <View style={styles.editableBadge}>
            <Text style={styles.editableBadgeText}>{t('farmer.logFertigation.cost.badgeOptional')}</Text>
          </View>
        </View>

        {/* Next Application Date: optional, only what the farmer picks (BR-38: nothing is scheduled for them) */}
        <View style={styles.formGroup} testID="logFertigation.nextDate">
          <View style={styles.labelRow}>
            <CalendarIcon size={16} color={P.twGray600} />
            <Text style={styles.labelDate}>{t('farmer.logFertigation.nextDate.label')}</Text>
          </View>

          <NextApplicationDateField
            testID="logFertigation.nextDate"
            value={nextDate}
            onChange={setNextDate}
            appliedOn={todayInKolkata()}
            badge={nextDate === null ? null : nextDateBadge(nextDate, todayInKolkata())}
          />
        </View>

        {/* Bottom Button: Save application */}
        <TouchableOpacity
          testID="logFertigation.save"
          style={styles.saveBtn}
          onPress={handleSave}
          disabled={isSaving}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.logFertigation.save')}
          accessibilityState={{ disabled: isSaving, busy: isSaving }}
        >
          {isSaving ? (
            <ActivityIndicator size="small" color={P.white} />
          ) : (
            <CheckmarkIcon size={18} color={P.white} />
          )}
          <Text style={styles.saveBtnText}>
            {isSaving ? t('farmer.logFertigation.saving') : t('farmer.logFertigation.save')}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Modal: Select Field / Crop */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showCropModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCropModal(false)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowCropModal(false)}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('farmer.logFertigation.field.modalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowCropModal(false)}>
                <CloseIcon size={18} color={P.twGray800} />
              </TouchableOpacity>
            </View>
            {cropOptions.map((item) => {
              const isSelected = selectedCrop?.id === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.modalItem, isSelected && styles.modalItemSelected]}
                  onPress={() => {
                    setSelectedCrop(item);
                    setShowCropModal(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalItemText,
                      isSelected && styles.modalItemTextSelected,
                    ]}
                  >
                    {t('farmer.logFertigation.field.option', { zone: item.zone, crop: item.name })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Modal: Select Input Name */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showInputModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowInputModal(false)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowInputModal(false)}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('farmer.logFertigation.input.modalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowInputModal(false)}>
                <CloseIcon size={18} color={P.twGray800} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} testID="logFertigation.inputList">
              {approvedInputs.state === 'loading' ? (
                <View style={styles.modalStateRow} testID="logFertigation.inputsLoading">
                  <ActivityIndicator size="small" color={P.forestGreen} />
                  <Text style={styles.modalSubItemText}>{t('farmer.logFertigation.input.loading')}</Text>
                </View>
              ) : approvedInputs.state === 'error' ? (
                <View style={styles.modalStateRow} testID="logFertigation.inputsError">
                  <Text style={styles.modalItemText}>{t('farmer.logFertigation.input.loadError')}</Text>
                  <TouchableOpacity
                    testID="logFertigation.inputsRetry"
                    onPress={approvedInputs.retry}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.logFertigation.input.retry')}
                  >
                    <Text style={styles.modalLinkText}>{t('farmer.logFertigation.input.retry')}</Text>
                  </TouchableOpacity>
                </View>
              ) : approvedInputs.items.length === 0 ? (
                <View style={styles.modalStateRow} testID="logFertigation.inputsEmpty">
                  <Text style={styles.modalItemText}>{t('farmer.logFertigation.input.empty')}</Text>
                </View>
              ) : (
                approvedInputs.items.map((item) => {
                  const isSelected = selectedInput?.id === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      testID={`logFertigation.inputOption.${item.id}`}
                      style={[styles.modalItem, isSelected && styles.modalItemSelected]}
                      onPress={() => handleSelectInput(item)}
                    >
                      <View>
                        <Text
                          style={[
                            styles.modalItemText,
                            isSelected && styles.modalItemTextSelected,
                          ]}
                        >
                          {t('farmer.logFertigation.input.option', {
                            name: item.name,
                            type: item.adminType ? t(inputTypeLabelKey(item.adminType)) : noValue,
                          })}
                        </Text>
                        <Text style={styles.modalSubItemText}>
                          {t('farmer.logFertigation.input.optionDetail', {
                            price: noValue,
                            unit: unitLabel(item.unit ?? FIRST_UNIT),
                            method: methodLabel(item.method),
                          })}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}

              {/* BR-305: an input that is not listed can be requested; it stays out of this list until approved. */}
              <TouchableOpacity
                testID="logFertigation.requestInput"
                style={styles.requestAction}
                onPress={openRequestModal}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.logFertigation.request.action')}
              >
                <Text style={styles.modalLinkText}>{t('farmer.logFertigation.request.action')}</Text>
              </TouchableOpacity>

              {myRequests.items.length > 0 ? (
                <View style={styles.myRequests} testID="logFertigation.myRequests">
                  <Text style={styles.myRequestsTitle}>
                    {t('farmer.logFertigation.request.mine', { count: myRequests.items.length })}
                  </Text>
                  {myRequests.items.map((request) => (
                    <Text key={request.id} style={styles.modalSubItemText}>
                      {t('farmer.logFertigation.request.row', {
                        name: request.name,
                        status: t(REQUEST_STATUS_KEY[request.status]),
                      })}
                    </Text>
                  ))}
                </View>
              ) : null}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <RequestInputModal
        visible={showRequestModal}
        onClose={() => setShowRequestModal(false)}
        onSent={() => myRequests.reload()}
      />

      {/* Modal: Select Method */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showMethodModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMethodModal(false)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowMethodModal(false)}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('farmer.logFertigation.method.modalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowMethodModal(false)}>
                <CloseIcon size={18} color={P.twGray800} />
              </TouchableOpacity>
            </View>
            {methodOptions.state === 'loading' ? (
              <View style={styles.modalStateRow} testID="logFertigation.methodsLoading">
                <ActivityIndicator size="small" color={P.forestGreen} />
                <Text style={styles.modalSubItemText}>{t('farmer.logFertigation.method.loading')}</Text>
              </View>
            ) : methodOptions.state === 'error' ? (
              <View style={styles.modalStateRow} testID="logFertigation.methodsError">
                <Text style={styles.modalItemText}>{t('farmer.logFertigation.method.loadError')}</Text>
                <TouchableOpacity
                  testID="logFertigation.methodsRetry"
                  onPress={methodOptions.retry}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.logFertigation.input.retry')}
                >
                  <Text style={styles.modalLinkText}>{t('farmer.logFertigation.input.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : methodOptions.options.length === 0 ? (
              <View style={styles.modalStateRow} testID="logFertigation.methodsEmpty">
                <Text style={styles.modalItemText}>{t('farmer.logFertigation.method.empty')}</Text>
              </View>
            ) : (
              <ScrollView style={styles.modalScroll}>
                {methodOptions.options.map((m) => {
                  const isSelected = findCatalogOption([m], method, 'name') !== undefined;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      testID={`logFertigation.methodOption.${m.id}`}
                      style={[styles.modalItem, isSelected && styles.modalItemSelected]}
                      onPress={() => {
                        setMethod(m.name);
                        setShowMethodModal(false);
                      }}
                    >
                      <Text
                        style={[
                          styles.modalItemText,
                          isSelected && styles.modalItemTextSelected,
                        ]}
                      >
                        {catalogOptionLabel(m, getLocale())}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Modal: Select Unit */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showUnitModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowUnitModal(false)}
      >
        <TouchableOpacity
          style={[styles.modalOverlay, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => setShowUnitModal(false)}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('farmer.logFertigation.unit.modalTitle')}</Text>
              <TouchableOpacity onPress={() => setShowUnitModal(false)}>
                <CloseIcon size={18} color={P.twGray800} />
              </TouchableOpacity>
            </View>
            {unitOptions.map((u) => {
              const isSelected = unit === u;
              return (
                <TouchableOpacity
                  key={u}
                  style={[styles.modalItem, isSelected && styles.modalItemSelected]}
                  onPress={() => {
                    setUnit(u);
                    setShowUnitModal(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalItemText,
                      isSelected && styles.modalItemTextSelected,
                    ]}
                  >
                    {unitLabel(u)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 6 : 4,
    paddingBottom: 10,
    backgroundColor: P.white,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTextGroup: {
    flex: 1,
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: typography.body,
    color: P.twGray500,
    marginTop: 1,
  },
  cancelButtonText: {
    fontSize: typography.bodyLarge,
    fontWeight: '600',
    color: P.twGray600,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  scrollView: {
    flex: 1,
    backgroundColor: P.white,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 36,
  },
  formGroup: {
    marginTop: FIELD_GROUP_GAP,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: FIELD_LABEL_GAP,
  },
  label: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
    marginLeft: 6,
  },
  labelDate: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray800,
    marginLeft: 6,
  },
  requiredAsterisk: {
    color: P.red700,
    fontWeight: '700',
  },
  selectBoxGreen: {
    ...fieldBoxSize,
    borderWidth: 1.5,
    borderColor: P.forestGreen,
    backgroundColor: P.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectBoxTextGreen: {
    flexShrink: 1,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '600',
    color: P.twGray900,
  },
  helpText: {
    fontSize: typography.bodySmall,
    lineHeight: 16,
    color: P.twGray400,
    marginTop: 6,
  },
  referenceCard: {
    backgroundColor: P.nearWhiteTint2,
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  referenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  referenceHeaderText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGray600,
    letterSpacing: 0.6,
    marginLeft: 6,
  },
  statBoxesRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  statBox: {
    flex: 1,
    backgroundColor: P.white,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: P.twGray100,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  statValue: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
  },
  statLabel: {
    fontSize: typography.caption,
    color: P.twGray500,
    marginTop: 2,
  },
  rowTwoCols: {
    flexDirection: 'row',
    gap: 12,
    marginTop: FIELD_GROUP_GAP,
  },
  col: {
    flex: 1,
  },
  colQty: {
    flex: 1.25,
  },
  colPhi: {
    flex: 1,
  },
  subLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray800,
    marginBottom: FIELD_LABEL_GAP,
  },
  autoFieldBox: {
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.twGray50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  autoFieldValue: {
    flexShrink: 1,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '600',
    color: P.twGray900,
  },
  autoBadge: {
    backgroundColor: P.twGray200,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  autoBadgeText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGray500,
  },
  methodSelectBox: {
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  methodSelectText: {
    flexShrink: 1,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '600',
    color: P.twGray900,
  },
  dosageBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    padding: 12,
  },
  dosageText: {
    fontSize: typography.body,
    lineHeight: 18,
    color: P.twGray700,
  },
  qtyInputRow: {
    flexDirection: 'row',
    // Stretch, so the unit button is always exactly as tall as the quantity box.
    alignItems: 'stretch',
  },
  qtyInput: {
    flex: 1,
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray900,
  },
  unitBtn: {
    minWidth: FIELD_MIN_HEIGHT,
    minHeight: FIELD_MIN_HEIGHT,
    paddingHorizontal: FIELD_LABEL_GAP,
    borderRadius: FIELD_RADIUS,
    backgroundColor: P.twGray100,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  unitBtnText: {
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray700,
  },
  phiInput: {
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray900,
  },
  costCard: {
    backgroundColor: P.greenTint1,
    borderWidth: 1.2,
    borderColor: P.green300,
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  costLeftRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  costBody: {
    flex: 1,
  },
  costInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  costPrefix: {
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray900,
  },
  costInput: {
    flex: 1,
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.green200,
    backgroundColor: P.white,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray900,
  },
  calcIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.green200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  costFormula: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGray500,
    letterSpacing: 0.4,
  },
  editableBadge: {
    marginLeft: spacing.sm,
    backgroundColor: P.white,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: P.green200,
  },
  editableBadgeText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.forestGreen,
    letterSpacing: 0.3,
  },
  saveBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: P.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 22,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  saveBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContainer: {
    width: '100%',
    // Never taller than the screen: a long server list scrolls inside (modalScroll).
    maxHeight: '100%',
    backgroundColor: P.white,
    borderRadius: 18,
    padding: 20,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  modalItem: {
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray50,
  },
  modalItemSelected: {
    backgroundColor: P.twGreen50,
    borderRadius: 8,
  },
  modalItemText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray900,
  },
  modalItemTextSelected: {
    color: P.forestGreen,
    fontWeight: '700',
  },
  modalSubItemText: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  // The picker lists come from the server and can be long: they scroll inside the card.
  modalScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  modalStateRow: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    gap: spacing.sm,
  },
  modalLinkText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.forestGreen,
  },
  requestAction: {
    minHeight: FIELD_MIN_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginTop: spacing.sm,
  },
  myRequests: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
  },
  myRequestsTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray700,
  },
});
