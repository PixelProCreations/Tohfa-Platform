import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, spacing, typography } from '../../../theme';
import { todayInKolkata } from '../../certifications/certificationForm';
import { FieldErrorText } from '../FieldErrorText';
import { FIELD_FONT_SIZE, FIELD_MIN_HEIGHT, fieldBoxSize } from '../formFieldSizes';
import { CalendarPickerOverlay } from '../pest/pestManagement/CalendarPickerOverlay';
import { toIsoDate } from '../pest/pestManagement/dateUtils';
import { formatAppliedDate } from './inputApplications';
import { isBeforeApplied, isoToLocalDate } from './nextApplicationDate';

/**
 * The optional "next application date" box: a tap opens the same calendar the Report Detection
 * form uses (CalendarPickerOverlay, in its own Modal here), a Clear button empties it again.
 * It shows only what the farmer picked, never a computed date (BR-38). A date before
 * `appliedOn` shows its message under the box; the screen also blocks the save on it.
 */
export interface NextApplicationDateFieldProps {
  /** YYYY-MM-DD, or null when the farmer has not picked one. */
  value: string | null;
  onChange: (next: string | null) => void;
  /** The day the input was applied (YYYY-MM-DD) when known; a pick before it is an error. */
  appliedOn: string | null;
  testID: string;
  /** Small pill at the right of the box (e.g. "in 14 days"); omit for none. */
  badge?: string | null | undefined;
}

export function NextApplicationDateField({
  value,
  onChange,
  appliedOn,
  testID,
  badge,
}: NextApplicationDateFieldProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const initial = isoToLocalDate(value ?? appliedOn ?? todayInKolkata());
  const [calendarDate, setCalendarDate] = useState<Date>(initial);
  const [calendarYear, setCalendarYear] = useState<number>(initial.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(initial.getMonth());
  const [isYearPickerOpen, setIsYearPickerOpen] = useState(false);

  const openCalendar = () => {
    const start = isoToLocalDate(value ?? appliedOn ?? todayInKolkata());
    setCalendarDate(start);
    setCalendarYear(start.getFullYear());
    setCalendarMonth(start.getMonth());
    setIsYearPickerOpen(false);
    setOpen(true);
  };

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear((y) => y - 1);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  };
  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear((y) => y + 1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  };
  const handleSelectYear = (y: number) => {
    setCalendarYear(y);
    setCalendarDate(
      new Date(y, calendarMonth, Math.min(calendarDate.getDate(), new Date(y, calendarMonth + 1, 0).getDate())),
    );
    setIsYearPickerOpen(false);
  };
  const handleApplyCalendarDate = () => {
    onChange(toIsoDate(calendarDate));
    setOpen(false);
  };

  const error =
    value !== null && appliedOn !== null && isBeforeApplied(value, appliedOn)
      ? t('farmer.nextApplicationDate.beforeApplied')
      : undefined;

  return (
    <View>
      <View style={styles.row}>
        <TouchableOpacity
          testID={`${testID}.pick`}
          style={styles.box}
          onPress={openCalendar}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.nextApplicationDate.pickA11y')}
        >
          <Text
            testID={`${testID}.value`}
            style={value === null ? styles.placeholderText : styles.valueText}
          >
            {value === null ? t('farmer.nextApplicationDate.placeholder') : formatAppliedDate(value, true)}
          </Text>
          {badge ? (
            <View style={styles.badge}>
              <Text testID={`${testID}.badge`} style={styles.badgeText}>
                {badge}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>

        {value !== null ? (
          <TouchableOpacity
            testID={`${testID}.clear`}
            style={styles.clearBtn}
            onPress={() => onChange(null)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.nextApplicationDate.clearA11y')}
          >
            <Text style={styles.clearText}>{t('farmer.nextApplicationDate.clear')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <FieldErrorText message={error} testID={`${testID}.error`} />

      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalFill}>
          <CalendarPickerOverlay
            title={t('farmer.nextApplicationDate.calendarTitle')}
            form={{
              setIsCalendarOpen: setOpen,
              calendarDate,
              setCalendarDate,
              calendarYear,
              calendarMonth,
              isYearPickerOpen,
              setIsYearPickerOpen,
              handlePrevMonth,
              handleNextMonth,
              handleApplyCalendarDate,
              handleSelectYear,
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.sm,
  },
  box: {
    flex: 1,
    ...fieldBoxSize,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  valueText: {
    flexShrink: 1,
    fontSize: FIELD_FONT_SIZE,
    fontWeight: '700',
    color: P.twGray900,
  },
  placeholderText: {
    flexShrink: 1,
    fontSize: FIELD_FONT_SIZE,
    color: P.twGray400,
  },
  badge: {
    backgroundColor: P.twGray100,
    borderRadius: 10,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  badgeText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGray500,
  },
  clearBtn: {
    minHeight: FIELD_MIN_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  clearText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.forestGreen,
  },
  modalFill: {
    flex: 1,
  },
});
