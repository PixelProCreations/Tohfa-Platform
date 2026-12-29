/**
 * The controls of the inspection forms (BR-336): one component per field kind
 * of inspectionForm.ts, all read-only when `onChange` is absent.
 */
import React, { useState } from 'react';
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import type { InspectionContextDto } from '../../../api/auditInspection';
import { AdminCalendarPickerModal } from '../../../components/AdminCalendarPickerModal';
import { BackArrowIcon } from '../../../components/AdminIcons';
import { t } from '../../../i18n';
import { adminColors, adminSpacing } from '../../../theme';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { choiceKey, choicesOf, codeLabel, cropName, dayLabel, type Choice, type InspectionField, type Row } from './inspectionForm';
import { inspectionStyles as styles } from './inspectionStyles';

export function InspectionHeader({ title, subtitle, pill, onBack }: { title: string; subtitle: string; pill?: string; onBack: () => void }) {
  return (
    <>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <View style={styles.row}>
          <TouchableOpacity
            testID="inspection.back"
            style={styles.backBtn}
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={t('auditFlow.back')}
          >
            <BackArrowIcon size={adminSpacing.xl} color={adminColors.onBrand} />
          </TouchableOpacity>
          <View style={styles.flex}>
            <Text style={styles.headerTitle}>{title}</Text>
            <Text style={styles.headerSubtitle}>{subtitle}</Text>
          </View>
          {pill !== undefined ? (
            <View style={styles.stepPill}>
              <Text style={styles.stepPillText}>{pill}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </>
  );
}

export function InspectionScreen({ children }: { children: React.ReactNode }) {
  return <SafeAreaView style={styles.root}>{children}</SafeAreaView>;
}

export function BottomButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID: string }) {
  return (
    <TouchableOpacity
      testID={testID}
      style={[styles.saveBtn, disabled === true && styles.disabled]}
      onPress={onPress}
      disabled={disabled === true}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
    >
      <Text style={styles.saveText}>{label}</Text>
    </TouchableOpacity>
  );
}

function FieldLabel({ label, required }: { label: string; required?: boolean | undefined }) {
  return (
    <Text style={styles.label}>
      {label}
      {required === true ? <Text style={styles.asterisk}> *</Text> : null}
    </Text>
  );
}

export function LockedField({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={styles.group}>
      <FieldLabel label={label} />
      <View style={[styles.control, styles.locked]}>
        <Text style={styles.controlText}>{value === null || value === undefined || value === '' ? ADMIN_NO_VALUE : value}</Text>
      </View>
    </View>
  );
}

export function MetaLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.rowBetween}>
      <Text style={styles.meta}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

interface SelectProps {
  id: string;
  label: string;
  required?: boolean | undefined;
  help?: string | undefined;
  /** Selected keys; one at most unless `multiple`. */
  selected: readonly string[];
  choices: readonly Choice[];
  multiple?: boolean | undefined;
  onChange?: ((picked: Choice[]) => void) | undefined;
}

/** The design's select box and its option list. */
export function SelectField({ id, label, required, help, selected, choices, multiple = false, onChange }: SelectProps) {
  const [open, setOpen] = useState(false);
  const shown = selected.map((key) => choices.find((c) => c.key === key)?.label ?? t('auditFlow.staleChoice')).join(', ');
  const pick = (choice: Choice) => {
    if (onChange === undefined) return;
    if (!multiple) {
      onChange([choice]);
      setOpen(false);
      return;
    }
    const next = selected.includes(choice.key) ? selected.filter((key) => key !== choice.key) : [...selected, choice.key];
    onChange(choices.filter((c) => next.includes(c.key)));
  };
  return (
    <View style={styles.group}>
      <FieldLabel label={label} required={required} />
      <TouchableOpacity
        testID={`field.${id}`}
        style={[styles.control, onChange === undefined && styles.locked]}
        onPress={() => setOpen(true)}
        disabled={onChange === undefined}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={[styles.controlText, shown === '' && styles.placeholder]}>
          {shown !== '' ? shown : onChange === undefined ? ADMIN_NO_VALUE : t('auditFlow.select')}
        </Text>
      </TouchableOpacity>
      {help !== undefined ? <Text style={styles.help}>{help}</Text> : null}
      {open ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <View style={styles.overlay}>
            <View style={styles.modalCard}>
              <Text style={styles.label}>{label}</Text>
              <ScrollView style={styles.modalList}>
                {choices.length === 0 ? <Text style={styles.notice}>{t('auditFlow.noChoices')}</Text> : null}
                {choices.map((choice) => {
                  const active = selected.includes(choice.key);
                  return (
                    <TouchableOpacity
                      key={choice.key}
                      testID={`field.${id}.${choice.key}`}
                      style={[styles.option, active && styles.optionActive]}
                      onPress={() => pick(choice)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.value, active && styles.optionTextActive]}>{choice.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <View style={styles.rowBetween}>
                {selected.length > 0 ? (
                  <TouchableOpacity
                    testID={`field.${id}.clear`}
                    onPress={() => {
                      onChange?.([]);
                      setOpen(false);
                    }}
                  >
                    <Text style={styles.link}>{t('auditFlow.clear')}</Text>
                  </TouchableOpacity>
                ) : (
                  <View />
                )}
                <TouchableOpacity testID={`field.${id}.close`} onPress={() => setOpen(false)}>
                  <Text style={styles.link}>{t('auditFlow.close')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

interface TextProps {
  id: string;
  label: string;
  value: string | null;
  max: number;
  required?: boolean | undefined;
  multiline?: boolean | undefined;
  counter?: boolean | undefined;
  phone?: boolean | undefined;
  help?: string | undefined;
  onChange?: ((value: string) => void) | undefined;
}

export function TextField({ id, label, value, max, required, multiline = false, counter = false, phone = false, help, onChange }: TextProps) {
  return (
    <View style={styles.group}>
      <FieldLabel label={label} required={required} />
      <TextInput
        testID={`field.${id}`}
        style={[styles.input, multiline && styles.textarea, onChange === undefined && styles.locked]}
        value={value ?? ''}
        onChangeText={onChange}
        editable={onChange !== undefined}
        maxLength={max}
        multiline={multiline}
        keyboardType={phone ? 'phone-pad' : 'default'}
        accessibilityLabel={label}
      />
      {counter ? <Text style={styles.counter}>{t('auditFlow.counter', { count: (value ?? '').length, max })}</Text> : null}
      {help !== undefined ? <Text style={styles.help}>{help}</Text> : null}
    </View>
  );
}

/** Holds YYYY-MM-DD, shown as a day. */
export function DateField({ id, label, value, required, onChange }: {
  id: string;
  label: string;
  value: string | null;
  required?: boolean | undefined;
  onChange?: ((value: string | null) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.group}>
      <FieldLabel label={label} required={required} />
      <View style={[styles.control, onChange === undefined && styles.locked]}>
        <TouchableOpacity
          testID={`field.${id}`}
          style={styles.flex}
          onPress={() => setOpen(true)}
          disabled={onChange === undefined}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <Text style={[styles.value, value === null && styles.placeholder]}>
            {value !== null ? dayLabel(value) : onChange === undefined ? ADMIN_NO_VALUE : t('auditFlow.select')}
          </Text>
        </TouchableOpacity>
        {value !== null && onChange !== undefined ? (
          <TouchableOpacity testID={`field.${id}.clear`} onPress={() => onChange(null)}>
            <Text style={styles.link}>{t('auditFlow.clear')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {open ? (
        <AdminCalendarPickerModal
          visible
          title={label}
          format="YYYY-MM-DD"
          // The calendar's own fallback month is a fixed one, so an empty field opens on today.
          value={value ?? new Date().toISOString().slice(0, 10)}
          onSelect={(picked) => {
            onChange?.(picked);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

/** Draws `fields` over one group of values. `idPrefix` keeps repeated groups apart. */
export function FieldGroup({ fields, row, ctx, idPrefix = '', onChange }: {
  fields: readonly InspectionField[];
  row: Row;
  ctx: InspectionContextDto;
  idPrefix?: string;
  onChange?: ((name: string, value: unknown) => void) | undefined;
}) {
  return (
    <>
      {fields.map((field) => {
        const id = `${idPrefix}${field.name}`;
        const value = row[field.name] ?? null;
        const set = onChange === undefined ? undefined : (next: unknown) => onChange(field.name, next);
        const shared = { id, label: t(field.label), required: field.required, help: field.help === undefined ? undefined : t(field.help) };
        switch (field.kind) {
          case 'text':
            return (
              <TextField
                key={id}
                {...shared}
                value={value as string | null}
                max={field.max}
                multiline={field.multiline}
                counter={field.counter}
                phone={field.phone}
                onChange={set}
              />
            );
          case 'date':
            return <DateField key={id} {...shared} value={value as string | null} onChange={set} />;
          case 'code':
            return (
              <SelectField
                key={id}
                {...shared}
                selected={value === null ? [] : [String(value)]}
                choices={field.codes.map((code) => ({ key: code, value: code, label: codeLabel(code) }))}
                onChange={set === undefined ? undefined : (picked) => set(picked[0]?.value ?? null)}
              />
            );
          case 'crops':
            return (
              <SelectField
                key={id}
                {...shared}
                multiple
                selected={Array.isArray(value) ? value.map(String) : []}
                choices={ctx.crops.map((crop) => ({ key: crop.id, value: crop.id, label: cropName(crop) }))}
                onChange={set === undefined ? undefined : (picked) => set(picked.map((c) => c.value))}
              />
            );
          case 'choice': {
            const key = choiceKey(value);
            return (
              <SelectField
                key={id}
                {...shared}
                selected={key === null ? [] : [key]}
                choices={choicesOf(field.source, ctx)}
                onChange={set === undefined ? undefined : (picked) => set(picked[0]?.value ?? null)}
              />
            );
          }
        }
      })}
    </>
  );
}
