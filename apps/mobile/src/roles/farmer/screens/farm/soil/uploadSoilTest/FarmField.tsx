import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { authPalette as P } from '../../../../theme';
import { t } from '../../../../../../i18n/farmer';
import type { Plot } from '../../../../api/farms';
import type { SoilFarmOption } from '../soilFarmChoice';
import { ICON } from './constants';
import { FieldLabel } from './FieldLabel';
import { ChevronDownIcon } from './icons';
import { styles } from './styles';

interface ChoiceFieldProps {
  label: string;
  value: string;
  /** Two or more options: a dropdown. One: the value read-only (nothing to choose, no extra tap). */
  choosable: boolean;
  testID: string;
  a11yLabel: string;
  disabled: boolean;
  onOpen: () => void;
}

/** A required one-of-N field in the same style as Lime Status. */
function ChoiceField({ label, value, choosable, testID, a11yLabel, disabled, onOpen }: ChoiceFieldProps): React.JSX.Element {
  if (!choosable) {
    return (
      <View style={styles.fieldContainer}>
        <FieldLabel label={label} />
        <Text style={styles.readOnlyValueText}>{value}</Text>
      </View>
    );
  }
  return (
    <View style={styles.fieldContainer}>
      <FieldLabel label={label} required />
      <TouchableOpacity
        testID={testID}
        style={styles.dropdownBox}
        activeOpacity={0.8}
        onPress={onOpen}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
      >
        <Text style={styles.dropdownSelectedText}>{value}</Text>
        <ChevronDownIcon size={ICON.base} color={P.twGray500} />
      </TouchableOpacity>
    </View>
  );
}

interface FarmFieldProps {
  farms: readonly SoilFarmOption[];
  selectedFarmId: string;
  disabled: boolean;
  onOpen: () => void;
}

/** Which farm this soil test is for. */
export function FarmField({ farms, selectedFarmId, disabled, onOpen }: FarmFieldProps): React.JSX.Element | null {
  const selected = farms.find((f) => f.id === selectedFarmId);
  if (!selected) return null;
  return (
    <ChoiceField
      label={t('farmer.soil.farm.label')}
      value={selected.name}
      choosable={farms.length > 1}
      testID="soil-upload-farm-field"
      a11yLabel={t('farmer.soil.farm.selectA11y', { name: selected.name })}
      disabled={disabled}
      onOpen={onOpen}
    />
  );
}

interface ZoneFieldProps {
  plots: readonly Pick<Plot, 'id' | 'name'>[];
  selectedPlotId: string;
  disabled: boolean;
  onOpen: () => void;
}

/** Which zone (plot) of the chosen farm this soil test is for. */
export function ZoneField({ plots, selectedPlotId, disabled, onOpen }: ZoneFieldProps): React.JSX.Element | null {
  const selected = plots.find((p) => p.id === selectedPlotId);
  if (!selected) return null;
  return (
    <ChoiceField
      label={t('farmer.soil.zone.label')}
      value={selected.name}
      choosable={plots.length > 1}
      testID="soil-upload-zone-field"
      a11yLabel={t('farmer.soil.zone.selectA11y', { name: selected.name })}
      disabled={disabled}
      onOpen={onOpen}
    />
  );
}
