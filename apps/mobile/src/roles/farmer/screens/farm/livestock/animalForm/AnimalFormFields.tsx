import React from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { authPalette as P } from '../../../../theme';
import { t } from '../../../../../../i18n/farmer';
import { af } from './i18n';
import { CalendarIcon, ChevronDownIcon } from './icons';
import {
  computeAgeLabel,
  genderLabel,
  organicStatusLabel,
  SPECIES_OPTIONS,
  speciesFromApi,
  speciesLabel,
  speciesToApi,
} from './model';
import { styles } from './styles';
import type { AnimalForm } from './useAnimalForm';
import type { FormSource } from './model';
import type { PickerVariant } from './chrome';
import { ANIMAL_BREED_MAX, ANIMAL_SOURCE_FARM_MAX, ANIMAL_TAG_MAX } from './validation';
import type { CatalogOption } from '../../../../api/catalogOptions';
import { CatalogDropdown } from '../../catalogOptions/CatalogDropdown';
import { useCatalogOptions } from '../../catalogOptions/useCatalogOptions';

export interface AnimalFormFieldsProps {
  form: AnimalForm;
  tagPlaceholder: string;
  onPressDob: () => void;
  onPressPurchaseDate: () => void;
  /** The screen-specific note under the organic-status picker. */
  statusExplainer: React.ReactNode;
  /** Which option-picker look the species / breed lists open in (register vs edit screen). */
  pickerVariant?: PickerVariant | undefined;
}

/**
 * The shipped five species, used as the species list when the admin-managed
 * list cannot be loaded (the form's old fixed list). Built per render so the
 * labels follow the app language.
 */
function fallbackSpeciesOptions(): CatalogOption[] {
  return SPECIES_OPTIONS.map((identifier) => {
    const code = speciesToApi(identifier);
    return { id: `fallback-${code}`, kind: 'LIVESTOCK_SPECIES', parentId: null, code, name: speciesLabel(identifier), nameTa: null };
  });
}

/** Shown in a date box that has no value yet (only reachable on the edit screen). */
const EMPTY_VALUE = '—';

/**
 * The register / edit animal form body: tag, species, gender, breed, date of
 * birth, source (+ purchase details), organic status and the submit error.
 * Field values are form identifiers (model.ts); the pickers show their
 * translated labels.
 */
export function AnimalFormFields({
  form,
  tagPlaceholder,
  onPressDob,
  onPressPurchaseDate,
  statusExplainer,
  pickerVariant = 'register',
}: AnimalFormFieldsProps): React.JSX.Element {
  const { state, setField, patch } = form;

  // The species list also gives the breed list its parent: breeds belong to
  // the species option. Shared request with the species dropdown (cached).
  const speciesCatalog = useCatalogOptions('LIVESTOCK_SPECIES');
  const speciesCode = speciesToApi(state.species);
  const speciesOption = speciesCatalog.options.find((o) => o.code === speciesCode);

  // Breeds belong to one species: picking another species clears the breed.
  const chooseSpecies = (code: string) => {
    const next = speciesFromApi(code);
    if (next === state.species) return;
    patch({ species: next, breed: '' });
  };

  return (
    <View style={styles.formContainer}>
      {/* Animal ID / tag */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>
          {af('field.tag')} <Text style={styles.requiredAsterisk}>*</Text>
        </Text>
        <TextInput
          style={styles.textInput}
          value={state.tag}
          onChangeText={(v) => setField('tag', v)}
          placeholder={tagPlaceholder}
          placeholderTextColor={P.twGray400}
          autoCapitalize="characters"
          maxLength={ANIMAL_TAG_MAX}
        />
        {state.fieldErrors['tag'] ? <Text style={styles.fieldErrorText}>{state.fieldErrors['tag']}</Text> : null}
      </View>

      {/* Species & Gender (2 columns) */}
      <View style={styles.twoColumnRow}>
        <View style={styles.columnField}>
          <Text style={styles.fieldLabel}>
            {af('field.species')} <Text style={styles.requiredAsterisk}>*</Text>
          </Text>
          <CatalogDropdown
            kind="LIVESTOCK_SPECIES"
            value={speciesCode}
            onChange={chooseSpecies}
            title={af('picker.species')}
            allowOther={false}
            valueField="code"
            fallbackOptions={fallbackSpeciesOptions()}
            unlistedLabel={speciesLabel}
            boxStyle={styles.pickerInputBox}
            valueTextStyle={styles.pickerValueText}
            pickerVariant={pickerVariant}
            testID="animal-species"
          />
        </View>

        <View style={styles.columnField}>
          <Text style={styles.fieldLabel}>{t('farmer.registration.step1.genderLabel')}</Text>
          <PickerBox value={genderLabel(state.gender)} onPress={() => patch({ openPicker: 'gender' })} />
        </View>
      </View>

      {/* Breed */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>{af('field.breed')}</Text>
        {/* Keyed by species: a new species starts its breed field fresh (no stale "Other"). */}
        <CatalogDropdown
          key={speciesOption?.id ?? 'no-species-option'}
          kind="LIVESTOCK_BREED"
          parentId={speciesOption?.id}
          enabled={speciesOption !== undefined}
          value={state.breed}
          onChange={(v) => setField('breed', v)}
          title={t('farmer.catalog.choose.breed')}
          renderInput={({ value, onChangeText }) => (
            <TextInput
              style={styles.textInput}
              value={value}
              onChangeText={onChangeText}
              placeholder={af('field.breedPlaceholder')}
              placeholderTextColor={P.twGray400}
              maxLength={ANIMAL_BREED_MAX}
            />
          )}
          boxStyle={styles.pickerInputBox}
          valueTextStyle={styles.pickerValueText}
          placeholderTextStyle={styles.pickerPlaceholderText}
          otherInputStyle={styles.catalogOtherInput}
          pickerVariant={pickerVariant}
          testID="animal-breed"
        />
        {state.fieldErrors['breed'] ? <Text style={styles.fieldErrorText}>{state.fieldErrors['breed']}</Text> : null}
      </View>

      {/* Date of Birth */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>{af('field.dob')}</Text>
        <DateBox value={state.dob} onPress={onPressDob} />
        {state.dob ? <Text style={styles.ageHelperText}>{computeAgeLabel(state.dob)}</Text> : null}
        {state.fieldErrors['dob'] ? <Text style={styles.fieldErrorText}>{state.fieldErrors['dob']}</Text> : null}
      </View>

      {/* Source */}
      <Text style={styles.sectionHeaderTitle}>{af('section.source')}</Text>
      <View style={styles.sourceSegmentContainer}>
        <SourceSegment
          value="born_on_farm"
          label={af('source.bornOnFarm')}
          active={state.source === 'born_on_farm'}
          onPress={(v) => setField('source', v)}
        />
        <SourceSegment
          value="purchased"
          label={af('source.purchased')}
          active={state.source === 'purchased'}
          onPress={(v) => setField('source', v)}
        />
      </View>

      {/* Purchase details, only for purchased animals */}
      {state.source === 'purchased' && (
        <View style={styles.twoColumnRow}>
          <View style={styles.columnField}>
            <Text style={styles.fieldLabel}>{af('field.purchaseDate')}</Text>
            <DateBox value={state.purchaseDate} onPress={onPressPurchaseDate} />
            {state.fieldErrors['purchaseDate'] ? (
              <Text style={styles.fieldErrorText}>{state.fieldErrors['purchaseDate']}</Text>
            ) : null}
          </View>

          <View style={styles.columnField}>
            <Text style={styles.fieldLabel}>{af('field.sourceFarm')}</Text>
            <TextInput
              style={styles.textInput}
              value={state.sourceFarm}
              onChangeText={(v) => setField('sourceFarm', v)}
              placeholder={af('field.sourceFarmPlaceholder')}
              placeholderTextColor={P.twGray400}
              maxLength={ANIMAL_SOURCE_FARM_MAX}
            />
            {state.fieldErrors['sourceFarm'] ? (
              <Text style={styles.fieldErrorText}>{state.fieldErrors['sourceFarm']}</Text>
            ) : null}
          </View>
        </View>
      )}

      {/* Organic Status */}
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>
          {af('field.organicStatus')} <Text style={styles.requiredAsterisk}>*</Text>
        </Text>
        <PickerBox value={organicStatusLabel(state.organicStatus)} onPress={() => patch({ openPicker: 'status' })} />
        <Text style={styles.statusExplainerText}>{statusExplainer}</Text>
      </View>

      {state.submitError ? (
        <View style={styles.errorBanner} accessibilityLiveRegion="polite">
          <Text style={styles.errorBannerText}>{state.submitError}</Text>
        </View>
      ) : null}
    </View>
  );
}

function PickerBox({ value, onPress }: { value: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.pickerInputBox} activeOpacity={0.8} onPress={onPress}>
      <Text style={styles.pickerValueText}>{value}</Text>
      <ChevronDownIcon size={16} color={P.twGray500} />
    </TouchableOpacity>
  );
}

/** Dates are shown in the form's own "02 Jun 2026" data format. */
function DateBox({ value, onPress }: { value: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.pickerInputBox} activeOpacity={0.8} onPress={onPress}>
      <Text style={styles.pickerValueText}>{value || EMPTY_VALUE}</Text>
      <CalendarIcon size={18} color={P.twGray400} />
    </TouchableOpacity>
  );
}

function SourceSegment({
  value,
  label,
  active,
  onPress,
}: {
  value: FormSource;
  label: string;
  active: boolean;
  onPress: (value: FormSource) => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.sourceSegmentBtn, active && styles.sourceSegmentBtnActive]}
      onPress={() => onPress(value)}
      activeOpacity={0.8}
    >
      <Text style={[styles.sourceSegmentText, active && styles.sourceSegmentTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}
