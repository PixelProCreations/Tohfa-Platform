import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView, appAlert } from '@tohfa/mobile-ui';
import Svg, { Line, Path, Rect } from 'react-native-svg';
import { Calendar } from 'react-native-calendars';
import type { DateData } from 'react-native-calendars';
import { ErrorState, Skeleton } from '@tohfa/mobile-ui';
import { authPalette as P, colors, radius, spacing, typography } from '../../../theme';
import { formatSafeDate } from '../../../polyfills';
import {
  dateFromCalendarDay,
  toCalendarDateString,
  todayCalendarDateString,
} from '../toolPurchaseDate';
import { canDeleteAsset, TREE_REMOVE_UNAVAILABLE_MESSAGE } from '../assets/RemoveItemScreen';
import { t } from '../../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../../shell/api/client';
import { useFieldValidation } from '../../../utils/validation';
import { FieldErrorText } from '../FieldErrorText';
import { CatalogDropdown } from '../catalogOptions/CatalogDropdown';
import { PLANTING_FIELD_ORDER, PLANTING_RULES } from './plantingValidation';
import { getTreePlanting, parsePlantedOn, updateTreePlanting } from '../../../api/treePlantings';

// ── Calendar theme ───────────────────────────────────────────────────────────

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

function ChevronLeft({ size = 20, color = P.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18L9 12L15 6" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function TreeBannerIcon({ size = 22, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3L6 13h4l-3 8h10l-3-8h4L12 3z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1="12" y1="21" x2="12" y2="23" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function LockIcon({ size = 18, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="11" width="18" height="11" rx="2" stroke={color} strokeWidth="2" />
      <Path d="M7 11V7a5 5 0 0 1 10 0v4" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CalendarIcon({ size = 18, color = P.twGray500 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="2" stroke={color} strokeWidth="2" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="2" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function MinusIcon({ size = 16, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="5" y1="12" x2="19" y2="12" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    </Svg>
  );
}

function PlusIcon({ size = 16, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="12" y1="5" x2="12" y2="19" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      <Line x1="5" y1="12" x2="19" y2="12" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    </Svg>
  );
}

function TrashIcon({ size = 16, color = P.twRed600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 6h18" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="10" y1="11" x2="10" y2="17" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="14" y1="11" x2="14" y2="17" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckIcon({ size = 18, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20 6L9 17l-5-5" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface PlantingFormData {
  id?: string | undefined;
  species: string;
  treeCount: number;
  plantedDate: string;
  locationZone?: string | undefined;
  purpose?: string | undefined;
}

export interface EditPlantingScreenInputData {
  id?: string | undefined;
  species?: string | undefined;
  treeCount?: number | undefined;
  plantedDate?: string | undefined;
  locationZone?: string | undefined;
  purpose?: string | undefined;
}

export interface EditPlantingScreenProps {
  planting?: EditPlantingScreenInputData | undefined;
  onNavigateBack: () => void;
  onSave?: ((data: PlantingFormData) => void) | undefined;
  onRemove?: (() => void) | undefined;
}

export function EditPlantingScreen({
  planting,
  onNavigateBack,
  onSave,
  onRemove,
}: EditPlantingScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const plantingId = planting?.id;
  const [species, setSpecies] = useState(planting?.species || '');
  const [treeCount, setTreeCount] = useState<number>(planting?.treeCount ?? 1);
  const [plantedDate, setPlantedDate] = useState<Date | null>(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [locationZone, setLocationZone] = useState(planting?.locationZone || '');
  const [purpose, setPurpose] = useState(planting?.purpose || '');
  // The form is filled from the stored record, not from the list card handed
  // over by the caller: that card holds display text ("Planted 05 Mar 2022",
  // translated), not the values to save back.
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(plantingId ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState<unknown | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadPlanting = useCallback(async () => {
    if (!plantingId) return;
    setLoadState('loading');
    setLoadError(null);
    try {
      const record = await getTreePlanting(plantingId);
      setSpecies(record.speciesName);
      setTreeCount(record.treeCount);
      setPlantedDate(parsePlantedOn(record.plantedOn));
      setLocationZone(record.zoneName ?? '');
      setPurpose(record.purpose ?? '');
      setLoadState('ready');
    } catch (err: unknown) {
      setLoadError(err);
      setLoadState('error');
    }
  }, [plantingId]);

  useEffect(() => {
    void loadPlanting();
  }, [loadPlanting]);

  // Saving needs a stored record to update (BR-55): no id, or a record that
  // failed to load, means there is nothing real to write back.
  // treeCount is a +/- counter (not typed), but is validated with the same rule
  // as Add so both forms enforce the API's 1..2147483647 range.
  const values = useMemo(
    () => ({ species, treeCount: String(treeCount), zone: locationZone, purpose }),
    [species, treeCount, locationZone, purpose],
  );
  const validation = useFieldValidation({ values, rules: PLANTING_RULES, order: PLANTING_FIELD_ORDER });
  const canSave = Boolean(plantingId) && loadState === 'ready' && !isSaving;

  const plantedDateLabel = plantedDate ? formatSafeDate(plantedDate) : null;
  const calendarStartDate = toCalendarDateString(plantedDate ?? new Date());
  const latestSelectableDate = todayCalendarDateString();

  function handleDecrementCount(): void {
    setTreeCount((prev) => (prev > 1 ? prev - 1 : 1));
  }

  function handleIncrementCount(): void {
    setTreeCount((prev) => prev + 1);
  }

  function handleDateSelected(day: DateData): void {
    setPlantedDate(dateFromCalendarDay(day));
    setShowCalendar(false);
  }

  // This screen only ever edits a Trees/planting record (see the locked
  // category banner below). Plantings are deleted through
  // DELETE /farmers/me/tree-plantings/:id (BR-55d); canDeleteAsset
  // (RemoveItemScreen.tsx) stays the single source of truth for whether a
  // category can be removed, so the button is gated in one place.
  const canRemove = canDeleteAsset('Trees');

  function handleRemove(): void {
    if (!canRemove) {
      appAlert('Not available yet', TREE_REMOVE_UNAVAILABLE_MESSAGE, undefined, { tone: 'error' });
      return;
    }
    onRemove?.();
  }

  async function handleSave(): Promise<void> {
    if (!species.trim() || !plantingId || !canSave) {
      validation.validateAll();
      return;
    }
    if (!validation.validateAll().valid) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await updateTreePlanting(plantingId, {
        speciesName: species.trim(),
        treeCount,
        plantedOn: plantedDate ? toCalendarDateString(plantedDate) : null,
        zoneName: locationZone.trim() || null,
        purpose: purpose.trim() || null,
      });
      onSave?.({
        id: plantingId,
        species: species.trim(),
        treeCount,
        plantedDate: plantedDate ? formatSafeDate(plantedDate) : '',
        locationZone: locationZone.trim() || undefined,
        purpose: purpose.trim() || undefined,
      });
      onNavigateBack();
    } catch (err: unknown) {
      setSaveError(formatErrorMessage(err, t('farmer.trees.updateError')));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onNavigateBack} activeOpacity={0.7}>
          <ChevronLeft size={20} color={P.primary} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Edit Planting</Text>
          <Text style={styles.headerSubtitle}>Update tree/planting details</Text>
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
            <TreeBannerIcon size={22} color={colors.brandGreen} />
          </View>
          <View style={styles.categoryTextWrap}>
            <Text style={styles.categoryTitle}>Trees</Text>
            <Text style={styles.categorySubtitle}>Category locked for this item</Text>
          </View>
          <LockIcon size={18} color={P.twGray500} />
        </View>

        {loadState === 'loading' ? (
          <View style={styles.loadingContainer}>
            <Skeleton width="100%" height={spacing.xxxl} borderRadius={radius.lg} />
            <Skeleton width="100%" height={spacing.xxxl} borderRadius={radius.lg} />
            <Skeleton width="100%" height={spacing.xxxl} borderRadius={radius.lg} />
          </View>
        ) : loadState === 'error' ? (
          <ErrorState error={loadError} onRetry={() => void loadPlanting()} />
        ) : (
        <>
        {/* Species / Variety Field */}
        <Text style={styles.fieldLabel}>
          Species / Variety <Text style={styles.required}>*</Text>
        </Text>
        <CatalogDropdown
          kind="PLANT_TYPE"
          value={species}
          onChange={setSpecies}
          title={t('farmer.catalog.choose.plantType')}
          renderInput={({ value, onChangeText }) => (
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.textInput}
                value={value}
                onChangeText={onChangeText}
                onBlur={() => validation.onBlur('species')}
                maxLength={200}
                placeholder="e.g. Silver Oak"
                placeholderTextColor={P.twGray400}
              />
            </View>
          )}
          boxStyle={styles.inputContainer}
          valueTextStyle={styles.inputText}
          placeholderTextStyle={styles.placeholderText}
          testID="edit-planting-species"
        />
        <FieldErrorText message={validation.messageFor('species')} testID="edit-planting-species-error" />

        {/* Number of trees */}
        <Text style={styles.fieldLabel}>
          Number of trees <Text style={styles.required}>*</Text>
        </Text>
        <View style={styles.counterRow}>
          <TouchableOpacity
            style={styles.counterButton}
            onPress={handleDecrementCount}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Decrease tree count"
          >
            <MinusIcon size={16} color={colors.brandGreen} />
          </TouchableOpacity>
          <Text style={styles.counterValueText}>{treeCount}</Text>
          <TouchableOpacity
            style={styles.counterButton}
            onPress={handleIncrementCount}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Increase tree count"
          >
            <PlusIcon size={16} color={colors.brandGreen} />
          </TouchableOpacity>
        </View>

        {/* Planting Date Field */}
        <Text style={styles.fieldLabel}>Planting date</Text>
        <TouchableOpacity
          style={styles.inputContainer}
          activeOpacity={0.7}
          onPress={() => setShowCalendar(true)}
          accessibilityRole="button"
          accessibilityLabel={
            plantedDateLabel
              ? `Planting date, ${plantedDateLabel}. Change date`
              : 'Select planting date'
          }
        >
          <Text style={[styles.inputText, !plantedDate && styles.placeholderText]}>
            {plantedDateLabel ?? 'Select date'}
          </Text>
          <CalendarIcon size={18} color={P.twGray500} />
        </TouchableOpacity>

        {/* Location / Zone Field */}
        <Text style={styles.fieldLabel}>Location / Zone</Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={locationZone}
            onChangeText={setLocationZone}
            onBlur={() => validation.onBlur('zone')}
            maxLength={200}
            placeholder="e.g. Zone A boundary"
            placeholderTextColor={P.twGray400}
          />
        </View>
        <FieldErrorText message={validation.messageFor('zone')} />

        {/* Purpose Field */}
        <Text style={styles.fieldLabel}>Purpose</Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={purpose}
            onChangeText={setPurpose}
            onBlur={() => validation.onBlur('purpose')}
            maxLength={500}
            placeholder="e.g. Shade & windbreak"
            placeholderTextColor={P.twGray400}
          />
        </View>
        <FieldErrorText message={validation.messageFor('purpose')} />

        {/* Remove Button — muted and honestly labelled when unsupported, rather
            than handing off to a screen that only says so after the fact. */}
        <TouchableOpacity
          style={[styles.removeButton, !canRemove && styles.removeButtonDisabled]}
          onPress={handleRemove}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={canRemove ? 'Remove this planting' : 'Remove this planting (not available yet)'}
        >
          <TrashIcon size={16} color={canRemove ? P.twRed600 : P.twGray500} />
          <Text style={[styles.removeButtonText, !canRemove && styles.removeButtonTextDisabled]}>
            Remove this planting
          </Text>
        </TouchableOpacity>

        {saveError ? (
          <Text style={styles.saveErrorText} testID="edit-planting-error">
            {saveError}
          </Text>
        ) : null}
        </>
        )}
      </ScrollView>

      {/* Planting Date Calendar Modal */}
      {showCalendar ? (
        <Modal statusBarTranslucent navigationBarTranslucent transparent visible animationType="fade" onRequestClose={() => setShowCalendar(false)}>
          <View style={[styles.calendarOverlay, { paddingBottom: insets.bottom }]}>
            <View style={styles.calendarScrim} pointerEvents="none" />
            <TouchableOpacity
              style={styles.calendarBackdrop}
              activeOpacity={1}
              onPress={() => setShowCalendar(false)}
              accessibilityRole="button"
              accessibilityLabel="Close date picker"
            />
            <View style={styles.calendarSheet}>
              <View style={styles.calendarHeader}>
                <Text style={styles.calendarTitle}>Planting date</Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setShowCalendar(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel date selection"
                >
                  <Text style={styles.calendarCancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>

              <Calendar
                current={calendarStartDate}
                maxDate={latestSelectableDate}
                onDayPress={handleDateSelected}
                enableSwipeMonths
                theme={CALENDAR_THEME}
                markedDates={
                  plantedDate
                    ? {
                        [toCalendarDateString(plantedDate)]: {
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

      {/* Sticky Save Changes Button */}
      <View style={styles.stickyBottom}>
        <TouchableOpacity
          style={[styles.saveButton, (!species.trim() || !canSave) && styles.saveButtonDisabled]}
          activeOpacity={0.8}
          disabled={!canSave}
          onPress={() => void handleSave()}
        >
          <CheckIcon size={18} color={P.white} />
          <Text style={styles.saveButtonText}>Save changes</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: P.sageTintBg,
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
    color: P.nearBlack,
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: typography.body,
    fontWeight: '400',
    color: P.twGray500,
    marginTop: 1,
  },
  cancelText: {
    fontSize: typography.body,
    fontWeight: '500',
    color: P.twGray500,
    paddingHorizontal: 4,
  },

  // Scroll Content
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 110,
  },

  // Category Banner
  categoryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.lightGreen,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.twGreen100,
    padding: 14,
    marginBottom: 20,
  },
  categoryIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: P.white,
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
    color: P.nearBlack,
  },
  categorySubtitle: {
    fontSize: typography.body,
    color: P.twGray500,
    marginTop: 2,
  },

  // Form Fields
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
    marginBottom: 6,
    marginTop: 14,
  },
  required: {
    color: P.twRed500,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray200,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
  },
  textInput: {
    flex: 1,
    fontSize: typography.bodyLarge,
    color: P.nearBlack,
    height: '100%',
  },
  inputText: {
    fontSize: typography.bodyLarge,
    color: P.nearBlack,
  },
  placeholderText: {
    color: P.twGray400,
  },

  // Counter Row
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 6,
  },
  counterButton: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: P.twGreen100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterValueText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.nearBlack,
    minWidth: 28,
    textAlign: 'center',
  },

  // Remove Button
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.twRed50,
    borderWidth: 1,
    borderColor: P.twRed300,
    borderRadius: 12,
    paddingVertical: 14,
    gap: 8,
    marginTop: 24,
  },
  removeButtonText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twRed600,
  },
  // Muted, not brand red: Trees has no real delete to perform yet (no backend
  // entity for tree plantings — root CLAUDE.md §1/§7), so this must not look
  // like a confident, fully-wired destructive action.
  removeButtonDisabled: {
    backgroundColor: P.twGray100,
    borderColor: P.twGray200,
  },
  removeButtonTextDisabled: {
    color: P.twGray500,
  },

  // Sticky Bottom
  stickyBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: P.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: P.twGray100,
  },
  saveButton: {
    height: 48,
    backgroundColor: colors.brandGreen,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: colors.brandGreen,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },

  // Calendar Modal
  calendarOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  calendarScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  calendarBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  calendarSheet: {
    width: '90%',
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calendarTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.nearBlack,
  },
  calendarCancelText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray500,
  },

  // Loading and save-error states (new; token values only)
  loadingContainer: {
    gap: spacing.md,
    marginTop: spacing.md,
  },
  saveErrorText: {
    fontSize: typography.bodySmall,
    color: P.twRed600,
    marginTop: spacing.md,
  },
});
