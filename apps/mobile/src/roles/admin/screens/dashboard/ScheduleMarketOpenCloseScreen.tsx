/**
 * Schedule Market Open / Close Screen (SA-M2-S02 / SA-M2-S03), BR-252.
 * Unified scheduling screen for automated market opening and closing windows.
 * Gated by market.schedule.manage (Super Admin and TOHFA Admin).
 *
 * The Super Admin Market Control card is ONE global control over every active
 * warehouse, so Save creates the schedule on every active warehouse
 * (POST /admin/warehouses/{id}/market-schedules, docs/openapi.yaml), fanned out
 * by useCreateScheduleForAll; the warehouse list comes from the same cached
 * overview query the card reads. Date and time are IST wall-clock values
 * ('YYYY-MM-DD', 'HH:MM') carried as values and shown as formatted labels; the
 * server compares them in UTC. A One Time (or Custom) schedule must be in the
 * future: the submit is disabled with an inline error otherwise.
 *
 * Edit: the dashboard passes a grouped row's values plus `replaceMembers`; Save
 * creates the edited schedule on every warehouse and then deletes the old
 * copies (there is no group PATCH, and a row may span warehouses).
 *
 * The date list is the next seven IST days and the time list is hourly 06:00
 * to 22:00 IST (api/marketControlModel.ts).
 */
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';

import { adminColors } from '../../theme';
import {
  BackArrowIcon,
  CalendarIcon,
  ChevronDownIcon,
  HistoryClockIcon,
  RepeatIcon,
  StoreIcon,
} from '../../components/AdminIcons';
import {
  useCreateScheduleForAll,
  useDeleteScheduleGroup,
  useMarketOverview,
} from '../../api/marketControlHooks';
import type { MarketRepeatRule } from '../../api/marketControl';
import {
  REPEAT_LABEL_KEY,
  fanOutFeedbackMessage,
  istDateChoices,
  istDateLabel,
  istTimeChoices,
  istTimeLabel,
  scheduleDateTimeError,
  type PickerChoice,
  type ScheduleGroupMember,
} from '../../api/marketControlModel';
import { adminErrorKey } from '../../api/errors';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { scheduleStyles as styles } from './scheduleMarketStyles';

/**
 * Gated by market.schedule.manage (docs/rbac.json, BR-106a: Super Admin and
 * TOHFA Admin only). It used to borrow sales.market_day.view while that code
 * did not exist; a view permission must not unlock a scheduling action.
 */
export const SCHEDULE_MARKET_CODES = { manage: 'market.schedule.manage' } as const;

function ScheduleOpenPlayIcon({ size = 18, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.8" />
      <Path d="M10 8.5L16 12L10 15.5V8.5Z" fill={color} />
    </Svg>
  );
}

function ScheduleCloseCrossIcon({ size = 18, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.8" />
      <Path d="M9 9L15 15M15 9L9 15" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export interface ScheduleMarketOpenCloseScreenProps {
  initialMode?: 'open' | 'close' | undefined;
  /** IST 'YYYY-MM-DD'. */
  initialDate?: string | undefined;
  /** IST 'HH:MM'. */
  initialTime?: string | undefined;
  initialRepeat?: MarketRepeatRule | undefined;
  initialNotes?: string | undefined;
  /** Edit: the old copies of the grouped schedule, deleted after the edited one is saved. */
  replaceMembers?: readonly ScheduleGroupMember[] | undefined;
  can: Can;
  onBack: () => void;
}

const REPEAT_OPTIONS: readonly MarketRepeatRule[] = ['ONE_TIME', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'];
const DATE_CHOICES = 7;

export function ScheduleMarketOpenCloseScreen({
  initialMode = 'open',
  initialDate = '',
  initialTime = '',
  initialRepeat = 'ONE_TIME',
  initialNotes = '',
  replaceMembers,
  can,
  onBack,
}: ScheduleMarketOpenCloseScreenProps) {
  const [mode, setMode] = useState<'open' | 'close'>(initialMode);
  const [date, setDate] = useState<string>(initialDate);
  const [time, setTime] = useState<string>(initialTime);
  const [repeat, setRepeat] = useState<MarketRepeatRule>(initialRepeat);
  const [notes, setNotes] = useState<string>(initialNotes);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [showRepeatDropdown, setShowRepeatDropdown] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const dates = useMemo(() => istDateChoices(new Date(), DATE_CHOICES), []);
  const times = useMemo(() => istTimeChoices(), []);

  const hasPermission = can(SCHEDULE_MARKET_CODES.manage);
  const overview = useMarketOverview(hasPermission);
  const warehouseIds = overview.data?.warehouseIds ?? [];
  const createForAll = useCreateScheduleForAll();
  const deleteGroup = useDeleteScheduleGroup();
  const isSaving = createForAll.isPending || deleteGroup.isPending;

  // Re-evaluated every render so a slot that passes while the form is open turns invalid.
  const dateTimeError = scheduleDateTimeError(date, time, repeat, new Date());
  const submitEnabled = hasPermission && warehouseIds.length > 0 && dateTimeError === null && !isSaving;
  const isModeOpen = mode === 'open';
  const repeatLabel = t(REPEAT_LABEL_KEY[repeat]);
  const dateText = date === '' ? ADMIN_NO_VALUE : istDateLabel(date) || ADMIN_NO_VALUE;
  const timeText = time === '' ? ADMIN_NO_VALUE : istTimeLabel(time) || ADMIN_NO_VALUE;

  const handleSave = () => {
    if (!submitEnabled) return;
    setSaveError(null);
    const trimmedNotes = notes.trim();
    createForAll.mutate(
      {
        warehouseIds,
        body: {
          mode: isModeOpen ? 'OPEN' : 'CLOSE',
          scheduleDate: date,
          scheduleTime: time,
          repeatRule: repeat,
          ...(trimmedNotes === '' ? {} : { notes: trimmedNotes }),
        },
      },
      {
        onSuccess: async (summary) => {
          if (replaceMembers && replaceMembers.length > 0) {
            try {
              await deleteGroup.mutateAsync(replaceMembers);
            } catch (err) {
              // The edited schedule is saved; the old copies stay and can be deleted from the card.
              Alert.alert(t('marketControl.feedback.failed'), t(adminErrorKey(err)));
              onBack();
              return;
            }
          }
          Alert.alert(t('marketControl.feedback.scheduleSaved'), fanOutFeedbackMessage(summary));
          onBack();
        },
        onError: (err) => setSaveError(t(adminErrorKey(err))),
      },
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('saSchedule.back')}
        >
          <BackArrowIcon size={20} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('saSchedule.title')}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.segmentedContainer}>
          <TouchableOpacity
            style={[styles.segmentTab, isModeOpen ? styles.segmentTabActive : styles.segmentTabInactive]}
            onPress={() => setMode('open')}
            activeOpacity={0.8}
          >
            <ScheduleOpenPlayIcon size={18} color={isModeOpen ? adminColors.onBrand : adminColors.muted} />
            <Text style={[styles.segmentTabText, isModeOpen ? styles.segmentTabTextActive : styles.segmentTabTextInactive]}>
              {t('saSchedule.scheduleOpen')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segmentTab, !isModeOpen ? styles.segmentTabActive : styles.segmentTabInactive]}
            onPress={() => setMode('close')}
            activeOpacity={0.8}
          >
            <ScheduleCloseCrossIcon size={18} color={!isModeOpen ? adminColors.onBrand : adminColors.muted} />
            <Text style={[styles.segmentTabText, !isModeOpen ? styles.segmentTabTextActive : styles.segmentTabTextInactive]}>
              {t('saSchedule.scheduleClose')}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.infoBanner}>
          <View style={styles.infoIconBadge}>
            <Text style={styles.infoIconLetter}>i</Text>
          </View>
          <Text style={styles.infoText}>{isModeOpen ? t('saSchedule.infoOpen') : t('saSchedule.infoClose')}</Text>
        </View>

        <View style={styles.formSection}>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              {isModeOpen ? t('saSchedule.openDate') : t('saSchedule.closeDate')} <Text style={styles.asterisk}>*</Text>
            </Text>
            <TouchableOpacity style={styles.inputBox} onPress={() => setShowDatePicker(true)} activeOpacity={0.7}>
              <View style={styles.inputLeft}>
                <CalendarIcon size={18} color={adminColors.muted} />
                <Text style={styles.inputValue}>{dateText}</Text>
              </View>
              <CalendarIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              {isModeOpen ? t('saSchedule.openTime') : t('saSchedule.closeTime')} <Text style={styles.asterisk}>*</Text>
            </Text>
            <TouchableOpacity style={styles.inputBox} onPress={() => setShowTimePicker(true)} activeOpacity={0.7}>
              <View style={styles.inputLeft}>
                <HistoryClockIcon size={18} color={adminColors.muted} />
                <Text style={styles.inputValue}>{timeText}</Text>
              </View>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              {t('saSchedule.repeat')} <Text style={styles.optionalText}>{t('saSchedule.optional')}</Text>
            </Text>
            <TouchableOpacity
              style={styles.inputBox}
              onPress={() => setShowRepeatDropdown(!showRepeatDropdown)}
              activeOpacity={0.7}
            >
              <View style={styles.inputLeft}>
                <RepeatIcon size={18} color={adminColors.muted} />
                <Text style={styles.inputValue}>{repeatLabel}</Text>
              </View>
              <ChevronDownIcon size={18} color={adminColors.muted} />
            </TouchableOpacity>

            {showRepeatDropdown && (
              <View style={styles.dropdownCard}>
                {REPEAT_OPTIONS.map((opt, idx) => (
                  <TouchableOpacity
                    key={opt}
                    style={[styles.dropdownItem, idx < REPEAT_OPTIONS.length - 1 && styles.dropdownItemBorder]}
                    onPress={() => {
                      setRepeat(opt);
                      setShowRepeatDropdown(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.dropdownItemText, repeat === opt && styles.dropdownItemTextSelected]}>
                      {t(REPEAT_LABEL_KEY[opt])}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {date !== '' && time !== '' && dateTimeError === 'PAST' ? (
            <Text style={styles.errorText}>{t('marketControl.form.pastError')}</Text>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              {t('marketControl.form.notesLabel')} <Text style={styles.optionalText}>{t('saSchedule.optional')}</Text>
            </Text>
            <TextInput
              style={styles.notesInput}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('marketControl.form.notesPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              multiline
            />
          </View>
        </View>

        <Text style={styles.scopeText}>
          {overview.isSuccess && warehouseIds.length === 0
            ? t('marketControl.form.noWarehouses')
            : t('marketControl.scope', { count: overview.isSuccess ? warehouseIds.length : ADMIN_NO_VALUE })}
        </Text>
        {saveError !== null ? <Text style={styles.errorText}>{saveError}</Text> : null}

        <View style={styles.summaryCard}>
          <View style={styles.summaryHeader}>
            <StoreIcon size={20} color={adminColors.success.text} />
            <Text style={styles.summaryTitle}>{t('saSchedule.summary')}</Text>
          </View>
          <View style={styles.summaryHeaderDivider} />

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{t('saSchedule.action')}</Text>
            <Text style={styles.summaryValue}>
              {t('saSchedule.summaryValue', {
                value: isModeOpen ? t('saSchedule.actionOpen') : t('saSchedule.actionClose'),
              })}
            </Text>
          </View>
          <View style={styles.summaryRowDivider} />

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{t('saSchedule.date')}</Text>
            <Text style={styles.summaryValue}>{t('saSchedule.summaryValue', { value: dateText })}</Text>
          </View>
          <View style={styles.summaryRowDivider} />

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{t('saSchedule.time')}</Text>
            <Text style={styles.summaryValue}>{t('saSchedule.summaryValue', { value: timeText })}</Text>
          </View>
          <View style={styles.summaryRowDivider} />

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{t('saSchedule.summaryRepeat')}</Text>
            <Text style={styles.summaryValue}>{t('saSchedule.summaryValue', { value: repeatLabel })}</Text>
          </View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity style={styles.cancelBtn} onPress={onBack} activeOpacity={0.7}>
          <Text style={styles.cancelBtnText}>{t('saSchedule.cancel')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.submitBtn, !submitEnabled && styles.submitBtnDisabled]}
          onPress={handleSave}
          disabled={!submitEnabled}
          accessibilityState={{ disabled: !submitEnabled, busy: isSaving }}
          activeOpacity={0.8}
        >
          <Text style={styles.submitBtnText}>
            {isModeOpen ? t('saSchedule.submitOpen') : t('saSchedule.submitClose')}
          </Text>
        </TouchableOpacity>
      </View>

      <PickerModal
        visible={showTimePicker}
        title={t('saSchedule.selectTime')}
        options={times}
        selected={time}
        onPick={(v) => {
          setTime(v);
          setShowTimePicker(false);
        }}
        onClose={() => setShowTimePicker(false)}
      />
      <PickerModal
        visible={showDatePicker}
        title={t('saSchedule.selectDate')}
        options={dates}
        selected={date}
        onPick={(v) => {
          setDate(v);
          setShowDatePicker(false);
        }}
        onClose={() => setShowDatePicker(false)}
      />
    </SafeAreaView>
  );
}

interface PickerModalProps {
  visible: boolean;
  title: string;
  options: readonly PickerChoice[];
  selected: string;
  onPick: (value: string) => void;
  onClose: () => void;
}

function PickerModal({ visible, title, options, selected, onPick, onClose }: PickerModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={onClose}>
        <View style={styles.pickerModalContent}>
          <Text style={styles.pickerModalTitle}>{title}</Text>
          <ScrollView style={styles.pickerModalScroll}>
            {options.map(({ value, label }) => (
              <TouchableOpacity
                key={value}
                style={[styles.pickerModalItem, selected === value && styles.pickerModalItemSelected]}
                onPress={() => onPick(value)}
                activeOpacity={0.7}
              >
                <Text style={[styles.pickerModalItemText, selected === value && styles.pickerModalItemTextSelected]}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}
