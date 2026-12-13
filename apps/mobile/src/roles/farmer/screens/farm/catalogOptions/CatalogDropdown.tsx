/**
 * A form field filled from an admin-managed list (GET /farmers/me/catalog-options).
 *
 * - Shows the list's options (Tamil name in Tamil when the admin entered one),
 *   then a final "Other" that reveals the form's own text input for typing.
 * - Hands the form plain text: the option's name (or code, for the animal
 *   species) or the typed text. The record stays free text; no id is sent.
 * - A saved value that is not in the list preselects "Other" with that text,
 *   so editing an older record never loses what was saved.
 * - Never blocks the form: if the list cannot be loaded (or has nothing in it)
 *   the field falls back to what it was before -- the form's text input, or a
 *   fixed fallback list -- and a failed load offers Retry.
 *
 * The look is the host form's: it passes its own box / text styles and its
 * own text input, and the options open in the farmer form option picker
 * (livestock/animalForm/chrome.tsx `OptionPickerModal`).
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { authPalette as P, colors, spacing, typography } from '../../../theme';
import { getLocale, t } from '../../../../../i18n/farmer';
import type { CatalogOption, CatalogOptionKind } from '../../../api/catalogOptions';
import { OptionPickerModal, type PickerVariant } from '../livestock/animalForm/chrome';
import { ChevronDownIcon } from '../livestock/animalForm/icons';
import {
  catalogOptionLabel,
  OTHER_OPTION_KEY,
  resolveCatalogSelection,
  type CatalogValueField,
} from './catalogDropdownModel';
import { useCatalogOptions } from './useCatalogOptions';

export interface CatalogTextInputProps {
  value: string;
  onChangeText: (value: string) => void;
}

export interface CatalogDropdownProps {
  kind: CatalogOptionKind;
  /** LIVESTOCK_BREED: the chosen species option's id. */
  parentId?: string | undefined;
  /** False = do not load; the field is the plain text input (e.g. breed before a species list exists). */
  enabled?: boolean | undefined;
  value: string;
  onChange: (value: string) => void;
  /** "Choose …": the empty box's text and the picker's title. */
  title: string;
  /** Default true. The animal species has no "Other": it must be a listed code. */
  allowOther?: boolean | undefined;
  /** Default 'name'. 'code' for the animal species. */
  valueField?: CatalogValueField | undefined;
  /**
   * The form's own text input, used for "Other" and as the fallback when the
   * list cannot be used. Receives the value and change handler to wire up.
   */
  renderInput?: ((input: CatalogTextInputProps) => React.ReactNode) | undefined;
  /** Used instead of the text input when the list fails / is empty (the animal species' fixed list). */
  fallbackOptions?: readonly CatalogOption[] | undefined;
  /** Label for a saved value no listed option matches (lists without "Other"). Default: the value. */
  unlistedLabel?: ((value: string) => string) | undefined;
  boxStyle: StyleProp<ViewStyle>;
  valueTextStyle: StyleProp<TextStyle>;
  placeholderTextStyle?: StyleProp<TextStyle> | undefined;
  /** Wraps the "Other" input (spacing between the box and the input). */
  otherInputStyle?: StyleProp<ViewStyle> | undefined;
  pickerVariant?: PickerVariant | undefined;
  testID?: string | undefined;
}

export function CatalogDropdown({
  kind,
  parentId,
  enabled = true,
  value,
  onChange,
  title,
  allowOther = true,
  valueField = 'name',
  renderInput,
  fallbackOptions,
  unlistedLabel,
  boxStyle,
  valueTextStyle,
  placeholderTextStyle,
  otherInputStyle,
  pickerVariant = 'register',
  testID,
}: CatalogDropdownProps): React.JSX.Element {
  const catalog = useCatalogOptions(kind, parentId, enabled);
  const [open, setOpen] = useState(false);
  const [otherChosen, setOtherChosen] = useState(false);
  const locale = getLocale();

  const listUsable = catalog.state === 'ready' && catalog.options.length > 0;
  const failed = catalog.state === 'error';
  const usingFallbackList = !listUsable && fallbackOptions !== undefined && catalog.state !== 'loading';
  const options: readonly CatalogOption[] = listUsable ? catalog.options : usingFallbackList ? fallbackOptions : [];

  const retryNotice = failed ? (
    <RetryNotice
      message={t(usingFallbackList ? 'farmer.catalog.loadErrorFallbackList' : 'farmer.catalog.loadErrorTypeInstead')}
      onRetry={catalog.retry}
      testID={testID ? `${testID}-retry` : undefined}
    />
  ) : null;

  // Degraded: no usable list and no fixed fallback list -> the form's old text input.
  if (!listUsable && !usingFallbackList && catalog.state !== 'loading') {
    return (
      <>
        {renderInput ? renderInput({ value, onChangeText: onChange }) : null}
        {retryNotice}
      </>
    );
  }

  const loading = catalog.state === 'loading';
  const selection = resolveCatalogSelection({ options, value, field: valueField, allowOther, otherChosen });
  const optionValue = (o: CatalogOption) => (valueField === 'code' ? o.code : o.name);

  let boxText: string;
  let isPlaceholder = false;
  switch (selection.kind) {
    case 'option':
      boxText = catalogOptionLabel(selection.option, locale);
      break;
    case 'other':
      boxText = t('farmer.catalog.other');
      break;
    case 'unlisted':
      boxText = unlistedLabel ? unlistedLabel(value) : value;
      break;
    case 'none':
      boxText = loading ? t('farmer.catalog.loading') : title;
      isPlaceholder = true;
      break;
  }

  const pickerKeys = [...options.map((o) => o.id), ...(allowOther ? [OTHER_OPTION_KEY] : [])];
  const selectedKey =
    selection.kind === 'option' ? selection.option.id : selection.kind === 'other' ? OTHER_OPTION_KEY : '';
  const labelForKey = (key: string): string => {
    if (key === OTHER_OPTION_KEY) return t('farmer.catalog.other');
    const option = options.find((o) => o.id === key);
    return option ? catalogOptionLabel(option, locale) : key;
  };

  const choose = (key: string) => {
    setOpen(false);
    if (key === OTHER_OPTION_KEY) {
      // Switching from a listed option to "Other" starts the input empty;
      // a typed / unlisted value already in the field is kept.
      if (selection.kind === 'option') onChange('');
      setOtherChosen(true);
      return;
    }
    const option = options.find((o) => o.id === key);
    if (!option) return;
    setOtherChosen(false);
    onChange(optionValue(option));
  };

  return (
    <>
      <TouchableOpacity
        style={boxStyle}
        activeOpacity={0.8}
        disabled={loading}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={isPlaceholder ? title : `${title}: ${boxText}`}
        accessibilityState={{ disabled: loading, busy: loading }}
        testID={testID}
      >
        <Text style={[valueTextStyle, isPlaceholder && placeholderTextStyle]}>{boxText}</Text>
        <ChevronDownIcon size={16} color={P.twGray500} />
      </TouchableOpacity>
      {selection.kind === 'other' && renderInput ? (
        <View style={otherInputStyle}>{renderInput({ value, onChangeText: onChange })}</View>
      ) : null}
      {retryNotice}
      {open ? (
        <OptionPickerModal
          variant={pickerVariant}
          visible
          title={title}
          options={pickerKeys}
          selected={selectedKey}
          labelFor={labelForKey}
          onSelect={choose}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function RetryNotice({
  message,
  onRetry,
  testID,
}: {
  message: string;
  onRetry: () => void;
  testID?: string | undefined;
}): React.JSX.Element {
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>{message}</Text>
      <TouchableOpacity onPress={onRetry} accessibilityRole="button" testID={testID}>
        <Text style={styles.retryText}>{t('farmer.common.retry')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  noticeText: {
    flex: 1,
    fontSize: typography.bodySmall,
    color: colors.textSubtle,
  },
  retryText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: colors.brandGreen,
  },
});
