/**
 * Create Event, platform.event.manage. Save & Publish is POST
 * /admin/platform-events with isPublished = true. Event type and target
 * audience pick from the server's enums (calendar.schema.ts).
 *
 * Edit mode (an `event` is passed, from the Platform events card's Edit, the
 * same way AddCropTypeScreen is reused for crop types): the fields are
 * prefilled and Save is PATCH /admin/platform-events/{id} with only the fields
 * that changed. The published / draft state is left as it is.
 */
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { adminErrorKey } from '../../api/errors';
import {
  PLATFORM_EVENT_AUDIENCES,
  PLATFORM_EVENT_TYPES,
  type PlatformEventAudience,
  type PlatformEventDto,
  type PlatformEventType,
  type UpdatePlatformEventBody,
} from '../../api/produce';
import { useCreatePlatformEvent, useUpdatePlatformEvent } from '../../api/produceHooks';
import { BackArrowIcon, CalendarIcon, CheckmarkIcon, DownloadIcon, HistoryClockIcon, PlusIcon } from './produceIcons';
import { AUDIENCE_LABEL, EVENT_TYPE_LABEL } from './CropDataScreen';
import { isoToDdMmYyyy, nextOption, parseClock, parseDdMmYyyy } from './produceLogic';

export interface CreateEventScreenProps {
  can: Can;
  /** The event being edited; absent means Create. */
  event?: PlatformEventDto | undefined;
  onBack: () => void;
  onSuccess?: (() => void) | undefined;
}

export function CreateEventScreen({ can, event, onBack, onSuccess }: CreateEventScreenProps): React.JSX.Element {
  const canManage = can('platform.event.manage');
  const [eventTitle, setEventTitle] = useState(event?.title ?? '');
  const [eventType, setEventType] = useState<PlatformEventType>(event?.eventType ?? PLATFORM_EVENT_TYPES[0]);
  const [description, setDescription] = useState(event?.description ?? '');
  const [eventLocation, setEventLocation] = useState(event?.locationName ?? '');
  const [registerLink, setRegisterLink] = useState('');
  const [startDate, setStartDate] = useState(event ? isoToDdMmYyyy(event.eventDate) : '');
  const [endDate, setEndDate] = useState('');
  // The server may send HH:MM:SS; the form reads HH:MM.
  const [startTime, setStartTime] = useState(event?.startTime?.slice(0, 5) ?? '');
  const [endTime, setEndTime] = useState(event?.endTime?.slice(0, 5) ?? '');
  const [targetAudience, setTargetAudience] = useState<PlatformEventAudience>(
    event?.targetAudience ?? PLATFORM_EVENT_AUDIENCES[0],
  );
  const [audienceConfirmed, setAudienceConfirmed] = useState(false);
  const createEvent = useCreatePlatformEvent();
  const updateEvent = useUpdatePlatformEvent();

  const handleSaveAndPublish = () => {
    if (!canManage) {
      Alert.alert(t('produce.permissionDenied.title'), t('produce.permissionDenied.platformEvents'));
      return;
    }
    if (!eventTitle.trim()) {
      Alert.alert(t('produce.required.title'), t('produce.required.eventTitle'));
      return;
    }
    const eventDate = parseDdMmYyyy(startDate);
    if (eventDate === null) {
      Alert.alert(t('produce.required.title'), t('produce.required.eventDate'));
      return;
    }
    const start = startTime.trim() === '' ? undefined : parseClock(startTime);
    const end = endTime.trim() === '' ? undefined : parseClock(endTime);
    if (start === null || end === null) {
      Alert.alert(t('produce.required.title'), t('produce.required.eventTime'));
      return;
    }
    if (!audienceConfirmed) {
      Alert.alert(t('produce.event.confirmTitle'), t('produce.event.confirmBody'));
      return;
    }
    if (event) {
      const body: UpdatePlatformEventBody = {};
      if (eventTitle.trim() !== event.title) body.title = eventTitle.trim();
      if (eventType !== event.eventType) body.eventType = eventType;
      if (description.trim() !== (event.description ?? '')) body.description = description.trim() === '' ? null : description.trim();
      if (eventDate !== event.eventDate.slice(0, 10)) body.eventDate = eventDate;
      if ((start ?? null) !== (event.startTime?.slice(0, 5) ?? null)) body.startTime = start ?? null;
      if ((end ?? null) !== (event.endTime?.slice(0, 5) ?? null)) body.endTime = end ?? null;
      if (eventLocation.trim() !== (event.locationName ?? '')) body.locationName = eventLocation.trim() === '' ? null : eventLocation.trim();
      if (targetAudience !== event.targetAudience) body.targetAudience = targetAudience;
      if (Object.keys(body).length === 0) {
        onBack();
        return;
      }
      updateEvent.mutate(
        { id: event.id, body },
        {
          onSuccess: () =>
            Alert.alert(t('produce.event.updatedTitle'), t('produce.event.updatedBody'), [
              { text: t('produce.ok'), onPress: () => (onSuccess ? onSuccess() : onBack()) },
            ]),
          onError: (err) => Alert.alert(t('produce.error.title'), t(adminErrorKey(err))),
        },
      );
      return;
    }
    createEvent.mutate(
      {
        title: eventTitle.trim(),
        description: description.trim() === '' ? undefined : description.trim(),
        eventType,
        eventDate,
        startTime: start,
        endTime: end,
        locationName: eventLocation.trim() === '' ? undefined : eventLocation.trim(),
        targetAudience,
        isPublished: true,
      },
      {
        onSuccess: () =>
          Alert.alert(t('produce.event.publishedTitle'), t('produce.event.publishedBody'), [
            { text: t('produce.ok'), onPress: () => (onSuccess ? onSuccess() : onBack()) },
          ]),
        onError: (err) => Alert.alert(t('produce.error.title'), t(adminErrorKey(err))),
      },
    );
  };

  const iconInput = (value: string, onChange: (v: string) => void, placeholder: string, icon: React.ReactNode) => (
    <View style={styles.inputWithIconRow}>
      <TextInput
        style={styles.textInput}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={adminColors.placeholder}
      />
      {icon}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t('produce.back')}
        >
          <BackArrowIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{event ? t('produce.createEvent.titleEdit') : t('produce.createEvent.title')}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionTitle}>{t('produce.createEvent.section1')}</Text>
        <View style={styles.fieldCard}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.eventTitle')}</Text>
            <TextInput
              style={styles.textInput}
              value={eventTitle}
              onChangeText={setEventTitle}
              placeholder={t('produce.createEvent.eventTitlePlaceholder')}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.eventType')}</Text>
            <View style={styles.inputWithBtnRow}>
              <TouchableOpacity
                style={[styles.textInput, styles.pickerInput]}
                onPress={() => setEventType((cur) => nextOption(PLATFORM_EVENT_TYPES, cur) ?? PLATFORM_EVENT_TYPES[0])}
                activeOpacity={0.7}
              >
                <Text style={styles.pickerText}>{t(EVENT_TYPE_LABEL[eventType])}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.fieldActionBtn} activeOpacity={0.7}>
                <PlusIcon size={14} color={adminColors.brand} />
                <Text style={styles.fieldActionBtnText}>{t('produce.add')}</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.banner')}</Text>
            <TouchableOpacity style={styles.uploadBox} activeOpacity={0.7}>
              <DownloadIcon size={20} color={adminColors.brand} />
              <Text style={styles.uploadText}>{t('produce.createEvent.upload')}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.description')}</Text>
            <TextInput
              style={styles.textArea}
              value={description}
              onChangeText={setDescription}
              placeholder={t('produce.createEvent.descriptionPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          </View>

          <Text style={styles.codePermanentNote}>{t('produce.createEvent.codeNote')}</Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.location')}</Text>
            <TextInput
              style={styles.textInput}
              value={eventLocation}
              onChangeText={setEventLocation}
              placeholder={t('produce.createEvent.locationPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.registerLink')}</Text>
            <TextInput
              style={styles.textInput}
              value={registerLink}
              onChangeText={setRegisterLink}
              placeholder={t('produce.createEvent.registerLinkPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              autoCapitalize="none"
            />
          </View>
        </View>

        <Text style={[styles.sectionTitle, styles.sectionSpaced]}>{t('produce.createEvent.section2')}</Text>
        <View style={styles.fieldCard}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.startDate')}</Text>
            {iconInput(startDate, setStartDate, t('produce.createEvent.datePlaceholder'), <CalendarIcon size={18} color={adminColors.muted} />)}
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.endDate')}</Text>
            {iconInput(endDate, setEndDate, t('produce.createEvent.datePlaceholder'), <CalendarIcon size={18} color={adminColors.muted} />)}
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.startTime')}</Text>
            {iconInput(startTime, setStartTime, t('produce.createEvent.timePlaceholder'), <HistoryClockIcon size={18} color={adminColors.muted} />)}
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.endTime')}</Text>
            {iconInput(endTime, setEndTime, t('produce.createEvent.timePlaceholder'), <HistoryClockIcon size={18} color={adminColors.muted} />)}
          </View>
        </View>

        <Text style={[styles.sectionTitle, styles.sectionSpaced]}>{t('produce.createEvent.section3')}</Text>
        <View style={styles.fieldCard}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('produce.createEvent.audience')}</Text>
            <TouchableOpacity
              style={styles.dropdownBtn}
              onPress={() =>
                setTargetAudience((cur) => nextOption(PLATFORM_EVENT_AUDIENCES, cur) ?? PLATFORM_EVENT_AUDIENCES[0])
              }
              activeOpacity={0.7}
            >
              <Text style={styles.dropdownBtnText}>{t(AUDIENCE_LABEL[targetAudience])}</Text>
              <Text style={styles.dropdownArrow}>{'▾'}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.checkboxRow} onPress={() => setAudienceConfirmed((prev) => !prev)} activeOpacity={0.7}>
            <View style={[styles.checkbox, audienceConfirmed && styles.checkboxActive]}>
              {audienceConfirmed && <CheckmarkIcon size={14} color={adminColors.onBrand} />}
            </View>
            <Text style={styles.checkboxLabel}>{t('produce.createEvent.confirmAudience')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity style={styles.saveBtn} onPress={handleSaveAndPublish} activeOpacity={0.8} disabled={createEvent.isPending || updateEvent.isPending}>
          <Text style={styles.saveBtnText}>{event ? t('produce.createEvent.saveEdit') : t('produce.createEvent.publish')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.cancelBtn} onPress={onBack} activeOpacity={0.8}>
          <Text style={styles.cancelBtnText}>{t('produce.cancel')}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  backBtn: { padding: adminSpacing.xs },
  headerTitle: { ...adminType.title, color: adminColors.onBrand },
  scroll: { flex: 1 },
  scrollContent: { padding: adminSpacing.md },
  sectionTitle: { ...adminType.sectionHead, color: adminColors.brandDeep, marginBottom: adminSpacing.sm },
  sectionSpaced: { marginTop: adminSpacing.lg },
  fieldCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: adminSpacing.md,
  },
  fieldGroup: { gap: adminSpacing.xs },
  label: { ...adminType.rowTitle, color: adminColors.ink },
  textInput: {
    flex: 1,
    height: 46,
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    ...adminType.body,
    color: adminColors.ink,
  },
  pickerInput: { justifyContent: 'center' },
  pickerText: { ...adminType.body, color: adminColors.ink },
  inputWithBtnRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.xs },
  fieldActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.sm,
    height: 46,
    backgroundColor: adminColors.card,
  },
  fieldActionBtnText: { ...adminType.caption, color: adminColors.brand },
  uploadBox: {
    height: 72,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.xs,
  },
  uploadText: { ...adminType.caption, color: adminColors.brand },
  textArea: {
    height: 80,
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.sm,
    ...adminType.body,
    color: adminColors.ink,
  },
  codePermanentNote: { ...adminType.caption, color: adminColors.muted, fontStyle: 'italic' },
  inputWithIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingRight: adminSpacing.sm,
  },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    height: 46,
  },
  dropdownBtnText: { ...adminType.body, color: adminColors.ink, fontWeight: '500' },
  dropdownArrow: { ...adminType.sectionHead, color: adminColors.muted },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: adminSpacing.sm, marginTop: adminSpacing.xs },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: adminRadius.xs,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: { backgroundColor: adminColors.brand, borderColor: adminColors.brand },
  checkboxLabel: { ...adminType.caption, color: adminColors.ink, flex: 1 },
  bottomSpacer: { height: 90 },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    gap: adminSpacing.md,
  },
  saveBtn: {
    flex: 1,
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { ...adminType.rowTitle, color: adminColors.onBrand },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { ...adminType.rowTitle, color: adminColors.ink },
});
