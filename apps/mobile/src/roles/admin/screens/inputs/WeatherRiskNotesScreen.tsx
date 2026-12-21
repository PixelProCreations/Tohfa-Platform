/**
 * BR-310: Weather risk notes, the admin side (Inputs & Pest Management > Weather Risk Notes).
 *
 *   List  GET   /admin/weather-risk-notes        every note, retired and expired included; active first
 *   Add   POST  /admin/weather-risk-notes        {region, note, riskLevel?, validFrom?, validUntil?}
 *   Edit  PATCH /admin/weather-risk-notes/{id}   only the changed fields; a cleared optional field is null
 *   Retire / Reactivate  PATCH {isActive}        after a confirm step; there is no delete
 *
 * Every admin weather route needs pest.library.manage, so without it nothing is requested and the list says so
 * honestly (never an empty list). A note is static text an admin writes: no computed risk (BR-38), and riskLevel is
 * free text.
 *
 * The look is the neighbouring Pest & Disease Library screens' (header with a + button, search bar, card with a
 * status badge and text actions; the Add form's section title, card container, labels, inputs and fixed bottom
 * Save). The date boxes are the Add Input validity-date box (typed dd-mm-yyyy or picked from
 * AdminCalendarPickerModal); weatherNotesLogic.ts converts them to the API's YYYY-MM-DD.
 */
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';

import { ADMIN_BUTTON_HEIGHT, adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import type { Can } from '../../permissions/can';
import { t, type TranslationKey } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import type { WeatherRiskNoteView } from '../../api/pestLibrary';
import { useCreateWeatherRiskNote, useUpdateWeatherRiskNote, useWeatherRiskNotes } from '../../api/weatherNotesHooks';
import { AdminCalendarPickerModal } from '../../components/AdminCalendarPickerModal';
import { AdminConfirmDialog } from '../../components/AdminConfirmDialog';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { BackArrowIcon, CalendarIcon, PlusIcon, SearchIcon } from './inputsIcons';
import {
  WEATHER_NOTE_MAX,
  WEATHER_REGION_MAX,
  WEATHER_RISK_LEVEL_MAX,
  buildWeatherNoteCreateBody,
  buildWeatherNotePatchBody,
  canManageWeatherNotes,
  filterWeatherNotes,
  sortWeatherNotes,
  validateWeatherNoteForm,
  weatherNoteFormFrom,
  weatherNoteStatusBody,
  weatherNoteValidity,
  type WeatherNoteFormValues,
} from './weatherNotesLogic';

// ─── List ────────────────────────────────────────────────────────────────────

export interface WeatherRiskNotesScreenProps {
  can?: Can | undefined;
  onBack: () => void;
  onAddNote?: (() => void) | undefined;
  onEditNote?: ((note: WeatherRiskNoteView) => void) | undefined;
}

export function WeatherRiskNotesScreen({ can, onBack, onAddNote, onEditNote }: WeatherRiskNotesScreenProps): React.JSX.Element {
  const canManage = canManageWeatherNotes(can);
  const notes = useWeatherRiskNotes({ enabled: canManage });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTarget, setStatusTarget] = useState<WeatherRiskNoteView | null>(null);

  const all = useMemo(() => (notes.data ? sortWeatherNotes(notes.data.items) : undefined), [notes.data]);
  const shown = all === undefined ? undefined : filterWeatherNotes(all, searchQuery);

  const body = (): React.JSX.Element => {
    if (!canManage) {
      return (
        <AdminEmptyState
          testID="weatherNotes.noAccess"
          title={t('weatherNotes.noAccess.title')}
          subtitle={t('weatherNotes.noAccess.body')}
        />
      );
    }
    if (all === undefined) {
      if (notes.isError) return <AdminErrorState error={notes.error} onRetry={() => void notes.refetch()} />;
      return <AdminLoadingState label={t('weatherNotes.loading')} screenName="weatherNotes" />;
    }
    if (all.length === 0) {
      return <AdminEmptyState testID="weatherNotes.empty" title={t('weatherNotes.empty.title')} subtitle={t('weatherNotes.empty.body')} />;
    }
    const list = shown ?? [];
    return (
      <>
        <Text style={styles.recordsCount} testID="weatherNotes.count">
          {t('weatherNotes.count', { count: list.length })}
        </Text>
        {list.length === 0 ? (
          <AdminEmptyState testID="weatherNotes.noMatch" variant="compact" title={t('weatherNotes.empty.search')} />
        ) : (
          list.map((note) => {
            const { from, until } = weatherNoteValidity(note);
            return (
              <View key={note.id} style={styles.noteCard} testID={`weatherNotes.card.${note.id}`}>
                <View style={styles.cardTopRow}>
                  <Text style={[styles.cardTitle, !note.isActive && styles.cardTitleRetired]}>{note.region}</Text>
                  <View style={[styles.badge, note.isActive ? styles.badgeActive : styles.badgeRetired]}>
                    <Text style={[styles.badgeText, note.isActive ? styles.badgeTextActive : styles.badgeTextRetired]}>
                      {note.isActive ? t('weatherNotes.status.active') : t('weatherNotes.status.retired')}
                    </Text>
                  </View>
                </View>
                <Text style={styles.noteText}>{note.note}</Text>
                <Text style={styles.cardLineMeta}>{t('weatherNotes.card.riskLevel', { value: note.riskLevel ?? ADMIN_NO_VALUE })}</Text>
                <Text style={styles.cardLineMeta}>{t('weatherNotes.card.validity', { from, until })}</Text>

                <View style={styles.actionsRow}>
                  {onEditNote ? (
                    <TouchableOpacity
                      testID={`weatherNotes.edit.${note.id}`}
                      onPress={() => onEditNote(note)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      style={styles.actionTouch}
                    >
                      <Text style={styles.actionLink}>{t('weatherNotes.action.edit')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    testID={note.isActive ? `weatherNotes.retire.${note.id}` : `weatherNotes.reactivate.${note.id}`}
                    onPress={() => setStatusTarget(note)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    style={styles.actionTouch}
                  >
                    <Text style={[styles.actionLink, note.isActive ? styles.actionDanger : styles.actionSuccess]}>
                      {note.isActive ? t('weatherNotes.action.retire') : t('weatherNotes.action.reactivate')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </>
    );
  };

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('weatherNotes.back')}
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('weatherNotes.title')}</Text>
          {canManage && onAddNote ? (
            <TouchableOpacity
              testID="weatherNotes.add"
              style={styles.headerAddBtn}
              onPress={onAddNote}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('weatherNotes.add')}
            >
              <PlusIcon size={20} color={adminColors.onBrand} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
        {canManage ? (
          <View style={styles.searchBar}>
            <SearchIcon size={18} color={adminColors.muted} />
            <TextInput
              testID="weatherNotes.search"
              style={styles.searchInput}
              placeholder={t('weatherNotes.searchPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
        ) : null}
        {body()}
      </ScrollView>

      {statusTarget !== null && canManage ? (
        <WeatherNoteStatusConfirm note={statusTarget} onClose={() => setStatusTarget(null)} />
      ) : null}
    </View>
  );
}

/**
 * Retire OR Reactivate, through the shared AdminConfirmDialog (the Farm Data master-list flow): confirm first,
 * then a success dialog, or the error worded by adminErrorKey. The direction is fixed at mount, so the wording
 * never flips while the list refetches behind the success dialog.
 */
function WeatherNoteStatusConfirm({ note, onClose }: { note: WeatherRiskNoteView; onClose: () => void }): React.JSX.Element {
  const update = useUpdateWeatherRiskNote();
  const [reactivating] = useState(!note.isActive);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await update.mutateAsync({ id: note.id, body: weatherNoteStatusBody({ isActive: !reactivating }) });
      setDone(true);
    } catch (err) {
      setFailure(t(adminErrorKey(err)));
    }
    setBusy(false);
  };

  if (failure !== null) {
    return (
      <AdminConfirmDialog
        visible
        variant="danger"
        hideCancel
        title={t('weatherNotes.error.title')}
        message={failure}
        confirmLabel={t('weatherNotes.ok')}
        onConfirm={onClose}
      />
    );
  }
  if (done) {
    return (
      <AdminConfirmDialog
        visible
        variant="success"
        hideCancel
        title={t(reactivating ? 'weatherNotes.reactivated.doneTitle' : 'weatherNotes.retired.doneTitle')}
        message={t(reactivating ? 'weatherNotes.reactivated.doneBody' : 'weatherNotes.retired.doneBody', { region: note.region })}
        confirmLabel={t('weatherNotes.ok')}
        onConfirm={onClose}
      />
    );
  }
  return (
    <AdminConfirmDialog
      visible
      destructive={!reactivating}
      title={t(reactivating ? 'weatherNotes.reactivate.title' : 'weatherNotes.retire.title')}
      message={t(reactivating ? 'weatherNotes.reactivate.body' : 'weatherNotes.retire.body', { region: note.region })}
      confirmLabel={t(reactivating ? 'weatherNotes.action.reactivate' : 'weatherNotes.action.retire')}
      cancelLabel={t('weatherNotes.cancel')}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}

// ─── Add / Edit form ─────────────────────────────────────────────────────────

export interface WeatherRiskNoteFormScreenProps {
  can?: Can | undefined;
  /** The note being edited; null to add a new one. */
  initialNote: WeatherRiskNoteView | null;
  onBack: () => void;
  onSaved: () => void;
}

/** The {{max}} each length message names. */
const ERROR_MAX: Partial<Record<TranslationKey, number>> = {
  'weatherNotes.form.error.regionTooLong': WEATHER_REGION_MAX,
  'weatherNotes.form.error.noteTooLong': WEATHER_NOTE_MAX,
  'weatherNotes.form.error.riskLevelTooLong': WEATHER_RISK_LEVEL_MAX,
};

type DateField = 'validFrom' | 'validUntil';

export function WeatherRiskNoteFormScreen({ can, initialNote, onBack, onSaved }: WeatherRiskNoteFormScreenProps): React.JSX.Element {
  const canManage = canManageWeatherNotes(can);
  const isEditing = initialNote !== null;
  const create = useCreateWeatherRiskNote();
  const update = useUpdateWeatherRiskNote();
  const [values, setValues] = useState<WeatherNoteFormValues>(() => weatherNoteFormFrom(initialNote));
  const [formError, setFormError] = useState<string | null>(null);
  const [calendarFor, setCalendarFor] = useState<DateField | null>(null);
  const isPending = create.isPending || update.isPending;
  const saveDisabled = isPending || !canManage;

  const set = (field: keyof WeatherNoteFormValues) => (text: string) => setValues((v) => ({ ...v, [field]: text }));

  const save = () => {
    if (saveDisabled) return;
    const invalid = validateWeatherNoteForm(values);
    if (invalid !== null) {
      const max = ERROR_MAX[invalid];
      setFormError(t(invalid, max === undefined ? undefined : { max }));
      return;
    }
    setFormError(null);
    const onError = (err: unknown) => setFormError(t(adminErrorKey(err)));
    if (initialNote !== null) {
      const body = buildWeatherNotePatchBody(initialNote, values);
      // A PATCH body must never be empty: nothing changed means nothing to send.
      if (Object.keys(body).length === 0) {
        onBack();
        return;
      }
      update.mutate({ id: initialNote.id, body }, { onSuccess: onSaved, onError });
      return;
    }
    create.mutate(buildWeatherNoteCreateBody(values), { onSuccess: onSaved, onError });
  };

  const dateField = (field: DateField, label: string) => (
    <View style={addStyles.fieldGroup}>
      <Text style={addStyles.label}>{label}</Text>
      <View style={addStyles.dateBox}>
        <TextInput
          testID={`weatherNoteForm.${field}`}
          style={addStyles.dateInput}
          placeholder={t('weatherNotes.form.datePlaceholder')}
          placeholderTextColor={adminColors.placeholder}
          value={values[field]}
          onChangeText={set(field)}
          accessibilityLabel={label}
        />
        <TouchableOpacity
          testID={`weatherNoteForm.${field}.calendar`}
          onPress={() => setCalendarFor(field)}
          hitSlop={adminSpacing.sm}
          accessibilityRole="button"
          accessibilityLabel={t('weatherNotes.form.pickDate', { field: label })}
        >
          <CalendarIcon size={18} color={adminColors.muted} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={addStyles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={addStyles.header}>
        <View style={addStyles.headerRow}>
          <TouchableOpacity
            style={addStyles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('weatherNotes.back')}
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={addStyles.headerTitle}>{isEditing ? t('weatherNotes.form.titleEdit') : t('weatherNotes.form.titleAdd')}</Text>
        </View>
      </View>

      <ScrollView style={addStyles.scroll} contentContainerStyle={addStyles.scrollPad} showsVerticalScrollIndicator={false}>
        {!canManage ? (
          <Text testID="weatherNoteForm.noAccess" style={addStyles.errorText}>
            {t('weatherNotes.form.noAccess')}
          </Text>
        ) : null}

        <Text style={addStyles.sectionTitle}>{t('weatherNotes.form.section')}</Text>
        <View style={addStyles.cardContainer}>
          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              {t('weatherNotes.form.region')} <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              testID="weatherNoteForm.region"
              style={addStyles.textInput}
              value={values.region}
              onChangeText={set('region')}
              maxLength={WEATHER_REGION_MAX}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>
              {t('weatherNotes.form.note')} <Text style={addStyles.requiredStar}>*</Text>
            </Text>
            <TextInput
              testID="weatherNoteForm.note"
              style={[addStyles.textInput, addStyles.multilineInput]}
              value={values.note}
              onChangeText={set('note')}
              multiline
              numberOfLines={3}
              maxLength={WEATHER_NOTE_MAX}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={addStyles.fieldGroup}>
            <Text style={addStyles.label}>{t('weatherNotes.form.riskLevel')}</Text>
            <TextInput
              testID="weatherNoteForm.riskLevel"
              style={addStyles.textInput}
              value={values.riskLevel}
              onChangeText={set('riskLevel')}
              maxLength={WEATHER_RISK_LEVEL_MAX}
              placeholderTextColor={adminColors.placeholder}
            />
            <Text style={addStyles.subtextNote}>{t('weatherNotes.form.riskLevelHint')}</Text>
          </View>

          {dateField('validFrom', t('weatherNotes.form.validFrom'))}
          {dateField('validUntil', t('weatherNotes.form.validUntil'))}
          <Text style={addStyles.subtextNote}>{t('weatherNotes.form.datesHint')}</Text>
        </View>

        {formError !== null ? (
          <Text testID="weatherNoteForm.error" style={addStyles.errorText} accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}

        <View style={addStyles.bottomSpacer} />
      </ScrollView>

      <View style={addStyles.bottomBar}>
        <TouchableOpacity
          testID="weatherNoteForm.save"
          style={[addStyles.saveBtn, saveDisabled && addStyles.saveBtnDisabled]}
          onPress={save}
          disabled={saveDisabled}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled: saveDisabled }}
        >
          <Text style={addStyles.saveBtnText}>{isEditing ? t('weatherNotes.form.saveChanges') : t('weatherNotes.form.save')}</Text>
        </TouchableOpacity>
      </View>

      <AdminCalendarPickerModal
        visible={calendarFor !== null}
        value={calendarFor === null ? undefined : values[calendarFor]}
        title={t('weatherNotes.form.calendarTitle')}
        onSelect={(date) => {
          if (calendarFor !== null) set(calendarFor)(date);
        }}
        onClose={() => setCalendarFor(null)}
      />
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
// Copied from PestLibraryScreen (list: `styles`, form: `addStyles`) and the Add Input date box, with the literal
// numbers swapped for the nearest design tokens.

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { paddingRight: adminSpacing.xs, paddingVertical: adminSpacing.xs, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { ...adminType.title, color: adminColors.onBrand, flex: 1, marginLeft: adminSpacing.xs },
  headerAddBtn: {
    width: tokens.size.buttonSmallHeight,
    height: tokens.size.buttonSmallHeight,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flex: 1 },
  scrollPad: { paddingHorizontal: adminSpacing.md, paddingTop: adminSpacing.md, paddingBottom: adminSpacing.xl },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    minHeight: ADMIN_BUTTON_HEIGHT,
    marginBottom: adminSpacing.sm,
    gap: adminSpacing.xs,
    ...adminShadow.sm,
  },
  searchInput: { flex: 1, paddingHorizontal: adminSpacing.xs, paddingVertical: adminSpacing.xs, ...adminType.readableBody, color: adminColors.ink },
  recordsCount: { ...adminType.rowMeta, color: adminColors.ink, marginHorizontal: adminSpacing.xs, marginVertical: adminSpacing.sm },
  noteCard: {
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
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  cardTitle: { ...adminType.sectionHead, color: adminColors.ink, flexShrink: 1 },
  cardTitleRetired: { color: adminColors.muted },
  noteText: { ...adminType.body, color: adminColors.ink, marginBottom: adminSpacing.xs },
  cardLineMeta: { ...adminType.rowMeta, color: adminColors.muted, marginBottom: adminSpacing.xs },
  badge: { borderRadius: adminRadius.sm, paddingHorizontal: adminSpacing.xsSm, paddingVertical: adminSpacing.xs },
  badgeText: { ...adminType.caption },
  badgeActive: { backgroundColor: adminColors.success.bg },
  badgeTextActive: { color: adminColors.success.text },
  badgeRetired: { backgroundColor: adminColors.warning.bg },
  badgeTextRetired: { color: adminColors.warning.text },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.input, marginTop: adminSpacing.xsSm },
  actionTouch: { minHeight: tokens.size.minTouchTarget, justifyContent: 'center' },
  actionLink: { ...adminType.rowTitle, color: adminColors.brandDeep },
  actionDanger: { color: adminColors.danger.text },
  actionSuccess: { color: adminColors.success.text },
});

const addStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xs },
  backBtn: { paddingRight: adminSpacing.xs, paddingVertical: adminSpacing.xs, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  scroll: { flex: 1 },
  scrollPad: { paddingHorizontal: adminSpacing.md, paddingTop: adminSpacing.md, paddingBottom: adminSpacing.xl },
  sectionTitle: { ...adminType.sectionHead, color: adminColors.brandDeep, marginBottom: adminSpacing.sm, paddingHorizontal: adminSpacing.xs },
  cardContainer: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  fieldGroup: { marginBottom: adminSpacing.mdLg },
  label: { ...adminType.readableLabel, color: adminColors.ink, marginBottom: adminSpacing.xsSm },
  requiredStar: { color: adminColors.danger.text, fontWeight: '800' },
  textInput: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    minHeight: ADMIN_BUTTON_HEIGHT,
    ...adminType.readableBody,
    color: adminColors.ink,
  },
  multilineInput: { minHeight: ADMIN_BUTTON_HEIGHT * 2 + adminSpacing.sm, textAlignVertical: 'top', paddingTop: adminSpacing.md, paddingBottom: adminSpacing.md },
  subtextNote: { ...adminType.readableMeta, color: adminColors.muted, marginTop: adminSpacing.xsSm },
  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    minHeight: ADMIN_BUTTON_HEIGHT,
  },
  dateInput: { flex: 1, ...adminType.readableBody, color: adminColors.ink, paddingVertical: adminSpacing.xs },
  errorText: { ...adminType.body, color: adminColors.danger.text, marginBottom: adminSpacing.md },
  bottomSpacer: { height: adminSpacing.pageMargin },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.smMd,
    paddingBottom: adminSpacing.input,
  },
  saveBtn: {
    height: ADMIN_BUTTON_HEIGHT,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  // The admin app's disabled look (opacity 0.5), as on the Add Crop Type image box.
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
});
