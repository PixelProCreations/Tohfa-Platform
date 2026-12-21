/**
 * BR-307: the "Reference values" card of Edit Crop Type (only for an existing crop, only with
 * admin.crop_taxonomy.manage; AddCropTypeScreen decides whether to mount it, so its hooks run only then).
 *
 * Soil pH min / max, N / P / K in kg PER HECTARE, and a note. Loaded with GET
 * /admin/crop-master/{id}/reference-values and saved on its own with PUT to the same path (all six keys, empty =
 * null clears), by the Save button inside this card: it is never part of the crop PATCH, and Save Crop does not send
 * it. The look is the form's own: the parent passes its style entries in (`look`), as it does for CropImageField, so
 * the card cannot drift from the sections above it. Validation and the save result use the form's Alert pattern;
 * the GET failure uses the form's inline error line + Retry (the category picker's).
 */
import React, { useEffect, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { adminErrorKey } from '../../api/errors';
import { useCropReferenceValues, usePutCropReferenceValues } from '../../api/produceHooks';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import {
  NUTRIENT_FIELDS,
  NUTRIENT_LABEL,
  REFERENCE_NOTE_MAX,
  buildCropReferencePutBody,
  cropReferenceFormFrom,
  sanitizeDecimal,
  validateCropReferenceForm,
  type CropReferenceForm,
} from './cropReferenceLogic';
import { formatProduceDate } from './produceParts';

export interface CropReferenceValuesLook {
  subSectionTitle: StyleProp<TextStyle>;
  hint: StyleProp<TextStyle>;
  card: StyleProp<ViewStyle>;
  label: StyleProp<TextStyle>;
  input: StyleProp<TextStyle>;
  textArea: StyleProp<TextStyle>;
  helper: StyleProp<TextStyle>;
  errorRow: StyleProp<ViewStyle>;
  errorText: StyleProp<TextStyle>;
  retryBtn: StyleProp<ViewStyle>;
  retryText: StyleProp<TextStyle>;
  saveBtn: StyleProp<ViewStyle>;
  saveText: StyleProp<TextStyle>;
  unavailable: StyleProp<ViewStyle>;
}

export interface CropReferenceValuesSectionProps {
  cropId: string;
  /** The crop's name, for the saved message. */
  cropName: string;
  look: CropReferenceValuesLook;
}

/** Room for "999999.99" / "14.0": the input refuses more characters than the longest valid value. */
const NPK_INPUT_MAX = 9;
const PH_INPUT_MAX = 4;

export function CropReferenceValuesSection({ cropId, cropName, look }: CropReferenceValuesSectionProps): React.JSX.Element {
  const query = useCropReferenceValues(cropId, { enabled: true });
  const put = usePutCropReferenceValues();
  const [form, setForm] = useState<CropReferenceForm | undefined>(undefined);
  const loaded = query.data;

  // Fill the inputs once the set arrives (and again after a save refetches it).
  useEffect(() => {
    if (loaded !== undefined) setForm(cropReferenceFormFrom(loaded));
  }, [loaded]);

  const set = (key: keyof CropReferenceForm, value: string) => setForm((f) => (f === undefined ? f : { ...f, [key]: value }));

  const save = () => {
    if (form === undefined || put.isPending) return;
    const problem = validateCropReferenceForm(form);
    if (problem !== null) {
      Alert.alert(
        t('produce.required.title'),
        t(problem.key, {
          ...(problem.field === undefined ? {} : { field: t(NUTRIENT_LABEL[problem.field]) }),
          ...(problem.max === undefined ? {} : { max: problem.max }),
        }),
      );
      return;
    }
    put.mutate(
      { cropId, body: buildCropReferencePutBody(form) },
      {
        onSuccess: () => Alert.alert(t('produce.addCrop.reference.savedTitle'), t('produce.addCrop.reference.savedBody', { name: cropName })),
        onError: (err) => Alert.alert(t('produce.error.title'), t(adminErrorKey(err))),
      },
    );
  };

  const field = (key: 'soilPhMin' | 'soilPhMax' | 'nKgPerHa' | 'pKgPerHa' | 'kKgPerHa', label: string, placeholder: string, max: number) => (
    <React.Fragment key={key}>
      <Text style={look.label}>{label}</Text>
      <TextInput
        testID={`cropReference.input.${key}`}
        style={look.input}
        value={form?.[key] ?? ''}
        onChangeText={(v) => set(key, sanitizeDecimal(v))}
        placeholder={placeholder}
        placeholderTextColor={adminColors.placeholder}
        keyboardType="decimal-pad"
        maxLength={max}
        accessibilityLabel={label}
      />
    </React.Fragment>
  );

  return (
    <View testID="cropReference.section">
      <Text style={look.subSectionTitle}>{t('produce.addCrop.reference.title')}</Text>
      <Text style={look.hint}>{t('produce.addCrop.reference.hint')}</Text>
      <View style={look.card}>
        {form === undefined ? (
          query.isError ? (
            <View style={look.errorRow}>
              <Text testID="cropReference.error" style={look.errorText}>
                {t('produce.addCrop.reference.loadFailed')}
              </Text>
              <TouchableOpacity
                testID="cropReference.retry"
                style={look.retryBtn}
                onPress={() => void query.refetch()}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={look.retryText}>{t('produce.addCrop.reference.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text testID="cropReference.loading" style={look.helper}>
              {t('produce.addCrop.reference.loading')}
            </Text>
          )
        ) : (
          <>
            {field('soilPhMin', t('produce.addCrop.reference.phMin'), t('produce.addCrop.reference.phPlaceholder'), PH_INPUT_MAX)}
            {field('soilPhMax', t('produce.addCrop.reference.phMax'), t('produce.addCrop.reference.phPlaceholder'), PH_INPUT_MAX)}
            {NUTRIENT_FIELDS.map((key) =>
              field(key, t(NUTRIENT_LABEL[key]), t('produce.addCrop.reference.npkPlaceholder'), NPK_INPUT_MAX),
            )}
            <Text testID="cropReference.unitNote" style={look.helper}>
              {t('produce.addCrop.reference.unitNote')}
            </Text>

            <Text style={look.label}>{t('produce.addCrop.reference.note')}</Text>
            <TextInput
              testID="cropReference.input.note"
              style={look.textArea}
              value={form.note}
              onChangeText={(v) => set('note', v)}
              multiline
              numberOfLines={3}
              maxLength={REFERENCE_NOTE_MAX}
              accessibilityLabel={t('produce.addCrop.reference.note')}
            />

            {/* updatedBy is the saving admin's user id (no name in the response), so only the date is shown. */}
            {loaded?.updatedAt ? (
              <Text testID="cropReference.lastSaved" style={look.helper}>
                {t('produce.addCrop.reference.lastSaved', { date: formatProduceDate(loaded.updatedAt) })}
              </Text>
            ) : null}

            <TouchableOpacity
              testID="cropReference.save"
              style={[look.saveBtn, put.isPending && look.unavailable]}
              onPress={save}
              disabled={put.isPending}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ disabled: put.isPending }}
            >
              <Text style={look.saveText}>{t('produce.addCrop.reference.save')}</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}
