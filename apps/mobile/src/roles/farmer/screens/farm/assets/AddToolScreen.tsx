import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Path, Circle, Rect, Line } from 'react-native-svg';
import { Calendar } from 'react-native-calendars';
import type { DateData } from 'react-native-calendars';
import { authPalette as P, colors, radius, spacing, typography } from '../../../theme';
import { formatSafeDate } from '../../../polyfills';
import { t } from '../../../../../i18n/farmer';
import { useFieldValidation } from '../../../utils/validation';
import { TOOL_RULES, ASSET_NAME_MAX_LENGTH, ASSET_INTERVAL_MAX_DIGITS } from './assetFormRules';
import { ApiError, extractFieldErrors, formatErrorMessage } from '../../../../../shell/api/client';
import { getFarms } from '../../../api/farms';
import { createFarmAsset } from '../../../api/farmAssets';
import { CatalogDropdown } from '../catalogOptions/CatalogDropdown';
import {
  dateFromCalendarDay,
  toCalendarDateString,
  todayCalendarDateString,
} from '../toolPurchaseDate';

// ── Calendar theme ───────────────────────────────────────────────────────────
//
// Built from the farmer theme rather than literal hex so the calendar's green
// is the same green as the rest of the screen (see theme/index.ts, "Screens
// must import from here — never inline hex literals").

const CALENDAR_THEME = {
  calendarBackground: colors.white,
  backgroundColor: colors.white,
  monthTextColor: colors.textDark,
  textMonthFontWeight: '700',
  textMonthFontSize: 16,
  textSectionTitleColor: colors.textSubtle,
  textDayHeaderFontWeight: '600',
  textDayFontSize: 15,
  textDayFontWeight: '500',
  dayTextColor: colors.textDark,
  selectedDayBackgroundColor: colors.brandGreen,
  selectedDayTextColor: colors.white,
  todayTextColor: colors.brandGreen,
  textDisabledColor: colors.textPlaceholder,
  arrowColor: colors.brandGreen,
  disabledArrowColor: colors.borderMedium,
} as const;

// ── SVG Icons ────────────────────────────────────────────────────────────────

const ChevronLeft = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
    <Path d="M15 18L9 12L15 6" stroke={colors.brandGreen} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const ToolsIcon = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
    <Path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" stroke={P.weatherCloudWhite} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const CalendarIcon = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Rect x="3" y="4" width="18" height="18" rx="2" stroke={colors.textSubtle} strokeWidth="2" />
    <Line x1="3" y1="10" x2="21" y2="10" stroke={colors.textSubtle} strokeWidth="2" />
    <Line x1="8" y1="2" x2="8" y2="6" stroke={colors.textSubtle} strokeWidth="2" strokeLinecap="round" />
    <Line x1="16" y1="2" x2="16" y2="6" stroke={colors.textSubtle} strokeWidth="2" strokeLinecap="round" />
  </Svg>
);

const InfoIcon = () => (
  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="9" stroke={P.twGray400} strokeWidth="2" />
    <Line x1="12" y1="16" x2="12" y2="12" stroke={P.twGray400} strokeWidth="2" strokeLinecap="round" />
    <Circle cx="12" cy="8" r="1" fill={P.twGray400} />
  </Svg>
);

const PlusIcon = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Line x1="12" y1="5" x2="12" y2="19" stroke={P.weatherCloudWhite} strokeWidth="2.5" strokeLinecap="round" />
    <Line x1="5" y1="12" x2="19" y2="12" stroke={P.weatherCloudWhite} strokeWidth="2.5" strokeLinecap="round" />
  </Svg>
);

// ── Component ────────────────────────────────────────────────────────────────

interface AddToolScreenProps {
  onNavigateBack: () => void;
  onSave?: () => void;
}

export function AddToolScreen({ onNavigateBack, onSave }: AddToolScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  // Purchase date is optional in the design (no asterisk), so it starts empty
  // instead of defaulting to today: the farmer opens the calendar and picks.
  const [purchaseDate, setPurchaseDate] = useState<Date | null>(null);
  const [showPurchaseDateCalendar, setShowPurchaseDateCalendar] = useState(false);
  const [serviceInterval, setServiceInterval] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const validation = useFieldValidation<'name' | 'serviceInterval'>({
    values: { name, serviceInterval },
    rules: TOOL_RULES,
    order: ['name', 'serviceInterval'],
  });

  const purchaseDateLabel = purchaseDate ? formatSafeDate(purchaseDate) : null;

  // The calendar reads `current` only when it mounts, so the date under the
  // grid has to be resolved here, before it is rendered: the selected month
  // when there is one, otherwise today's.
  const calendarStartDate = toCalendarDateString(purchaseDate ?? new Date());
  const latestSelectableDate = todayCalendarDateString();

  function openPurchaseDateCalendar(): void {
    setShowPurchaseDateCalendar(true);
  }

  function closePurchaseDateCalendar(): void {
    setShowPurchaseDateCalendar(false);
  }

  function handlePurchaseDateSelected(day: DateData): void {
    setPurchaseDate(dateFromCalendarDay(day));
    closePurchaseDateCalendar();
  }

  async function handleSave(): Promise<void> {
    if (isSaving) return;
    setSaveError('');
    setFieldErrors({});
    if (!validation.validateAll().valid) return;

    const intervalDays = Number(serviceInterval.trim());
    if (!Number.isInteger(intervalDays) || intervalDays <= 0) {
      setFieldErrors({ serviceInterval: t('farmer.farmAssets.intervalInvalid') });
      return;
    }

    setIsSaving(true);
    try {
      // No farm-picker exists on this screen (the mocks never had one) — the
      // caller's primary farm is used, the same default a single-farm
      // farmer's registration already implies.
      const farms = await getFarms();
      const farm = farms.find((f) => f.isPrimary) ?? farms[0];
      if (!farm) {
        setSaveError(t('farmer.farmAssets.noFarmError'));
        return;
      }

      await createFarmAsset({
        farmId: farm.id,
        category: 'TOOL',
        name: name.trim(),
        serviceIntervalDays: intervalDays,
        ...(purchaseDate ? { purchasedOn: toCalendarDateString(purchaseDate) } : {}),
      });

      onSave?.();
      onNavigateBack();
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setFieldErrors(extractFieldErrors(err));
      }
      setSaveError(formatErrorMessage(err, t('farmer.farmAssets.saveError')));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onNavigateBack} activeOpacity={0.7}>
          <ChevronLeft />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Add Tool</Text>
          <Text style={styles.headerSubtitle}>Add a new item</Text>
        </View>
        <TouchableOpacity onPress={onNavigateBack} activeOpacity={0.7}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Category Locked Banner */}
        <View style={styles.categoryBanner}>
          <View style={styles.categoryIconCircle}>
            <ToolsIcon />
          </View>
          <View style={styles.categoryTextWrap}>
            <Text style={styles.categoryTitle}>Tools</Text>
            <Text style={styles.categorySubtitle}>Category for this item</Text>
          </View>
        </View>

        {/* Name Field */}
        <Text style={styles.fieldLabel}>
          Name <Text style={styles.required}>*</Text>
        </Text>
        <CatalogDropdown
          kind="TOOL"
          value={name}
          onChange={setName}
          title={t('farmer.catalog.choose.tool')}
          renderInput={({ value, onChangeText }) => (
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.textInput}
                value={value}
                onChangeText={onChangeText}
                placeholder="e.g. Pruning Shears"
                placeholderTextColor={P.legal}
                maxLength={ASSET_NAME_MAX_LENGTH}
                onBlur={() => validation.onBlur('name')}
              />
            </View>
          )}
          boxStyle={styles.inputContainer}
          valueTextStyle={styles.inputText}
          placeholderTextStyle={styles.placeholderText}
          testID="tool-name"
        />
        {validation.messageFor('name') ?? fieldErrors.name ? (
          <Text style={styles.fieldErrorText}>{validation.messageFor('name') ?? fieldErrors.name}</Text>
        ) : null}

        {/* Purchase Date Field */}
        <Text style={styles.fieldLabel}>Purchase date</Text>
        <TouchableOpacity
          style={styles.inputContainer}
          activeOpacity={0.7}
          onPress={openPurchaseDateCalendar}
          accessibilityRole="button"
          accessibilityLabel={
            purchaseDateLabel
              ? `Purchase date, ${purchaseDateLabel}. Change date`
              : 'Select purchase date'
          }
        >
          <Text style={[styles.inputText, !purchaseDate && styles.placeholderText]}>
            {purchaseDateLabel ?? 'Select date'}
          </Text>
          <CalendarIcon />
        </TouchableOpacity>

        {/* Service Interval Field */}
        <Text style={styles.fieldLabel}>
          Service interval (days) <Text style={styles.required}>*</Text>
        </Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={serviceInterval}
            onChangeText={setServiceInterval}
            placeholder="e.g. 90"
            placeholderTextColor={P.legal}
            keyboardType="numeric"
            maxLength={ASSET_INTERVAL_MAX_DIGITS}
            onBlur={() => validation.onBlur('serviceInterval')}
          />
        </View>
        {validation.messageFor('serviceInterval') ?? fieldErrors.serviceInterval ? (
          <Text style={styles.fieldErrorText}>{validation.messageFor('serviceInterval') ?? fieldErrors.serviceInterval}</Text>
        ) : null}

        {/* Info Note */}
        <View style={styles.infoRow}>
          <InfoIcon />
          <Text style={styles.infoText}>
            Next-due date is calculated from this interval and the last service.
          </Text>
        </View>

        {saveError ? <Text style={styles.saveErrorText}>{saveError}</Text> : null}
      </ScrollView>

      {/* Purchase Date Calendar */}
      {/*
        Mounted only while open: react-native-calendars reads `current` when the
        grid mounts, so remounting per open is what guarantees it lands on the
        selected month (or today) instead of wherever the farmer swiped last.
        The Modal is what gives the sheet its own layer above the sticky footer.
      */}
      {showPurchaseDateCalendar ? (
        <Modal statusBarTranslucent navigationBarTranslucent transparent visible animationType="fade" onRequestClose={closePurchaseDateCalendar}>
          <View style={[styles.calendarOverlay, { paddingBottom: insets.bottom }]}>
            <View style={styles.calendarScrim} pointerEvents="none" />
            <TouchableOpacity
              style={styles.calendarBackdrop}
              activeOpacity={1}
              onPress={closePurchaseDateCalendar}
              accessibilityRole="button"
              accessibilityLabel="Close date picker"
            />
            <View style={styles.calendarSheet}>
              <View style={styles.calendarHeader}>
                <Text style={styles.calendarTitle}>Purchase date</Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={closePurchaseDateCalendar}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel date selection"
                >
                  <Text style={styles.calendarCancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>

              <Calendar
                current={calendarStartDate}
                maxDate={latestSelectableDate}
                onDayPress={handlePurchaseDateSelected}
                enableSwipeMonths
                theme={CALENDAR_THEME}
                markedDates={
                  purchaseDate
                    ? {
                        [toCalendarDateString(purchaseDate)]: {
                          selected: true,
                          selectedColor: colors.brandGreen,
                          selectedTextColor: colors.white,
                        },
                      }
                    : {}
                }
              />
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Sticky Save Button */}
      <View style={styles.stickyBottom}>
        <TouchableOpacity
          style={[styles.saveButton, (!name || !serviceInterval || isSaving) && styles.saveButtonDisabled]}
          activeOpacity={0.8}
          disabled={isSaving}
          onPress={() => {
            void handleSave();
          }}
        >
          <PlusIcon />
          <Text style={styles.saveButtonText}>
            {isSaving ? t('farmer.farmAssets.adding') : 'Add tool'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.creamTint1,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: P.weatherCloudWhite,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: P.paleMintBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: colors.textDark,
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: typography.body,
    fontWeight: '400',
    color: colors.textSubtle,
    marginTop: 1,
  },
  cancelText: {
    fontSize: typography.bodyLarge,
    fontWeight: '600',
    color: colors.brandGreen,
  },

  // Scroll
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 100,
  },

  // Category Banner
  categoryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.brandGreen,
    borderRadius: 12,
    padding: 14,
    marginBottom: 24,
  },
  categoryIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  categoryTextWrap: {
    flex: 1,
  },
  categoryTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.weatherCloudWhite,
  },
  categorySubtitle: {
    fontSize: typography.bodySmall,
    fontWeight: '400',
    color: P.green100,
    marginTop: 1,
  },

  // Fields
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.textDark,
    marginBottom: 8,
  },
  required: {
    color: P.twRed600,
    fontWeight: '600',
  },
  inputContainer: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    fontSize: typography.bodyLarge,
    fontWeight: '500',
    color: colors.textDark,
    padding: 0,
  },
  inputText: {
    flex: 1,
    fontSize: typography.bodyLarge,
    fontWeight: '500',
    color: colors.textDark,
  },
  placeholderText: {
    color: P.legal,
  },

  fieldErrorText: {
    fontSize: typography.bodySmall,
    color: P.twRed600,
    marginTop: -14,
    marginBottom: 20,
  },
  saveErrorText: {
    fontSize: typography.body,
    color: P.twRed600,
    textAlign: 'center',
    marginTop: 4,
  },

  // Info
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: -8,
  },
  infoText: {
    flex: 1,
    fontSize: typography.bodySmall,
    fontWeight: '400',
    color: P.twGray400,
    lineHeight: 17,
  },

  // Sticky Bottom
  stickyBottom: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    paddingTop: 12,
    backgroundColor: P.creamTint1,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brandGreen,
    borderRadius: 14,
    paddingVertical: 16,
    gap: 8,
    shadowColor: colors.brandGreen,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.weatherCloudWhite,
  },

  // Purchase date calendar (new code — tokens from ../../theme, see CLAUDE.md)
  calendarOverlay: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  // The scrim is its own layer because a colour token has no alpha: tinting a
  // theme colour and dropping its opacity keeps the backdrop on-palette.
  calendarScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.textDark,
    opacity: 0.5,
  },
  calendarBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  calendarSheet: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    overflow: 'hidden',
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  calendarTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: colors.textDark,
  },
  calendarCancelText: {
    fontSize: typography.bodyLarge,
    fontWeight: '600',
    color: colors.brandGreen,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
});
