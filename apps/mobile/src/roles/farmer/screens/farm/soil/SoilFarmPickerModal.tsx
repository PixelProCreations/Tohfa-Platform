import React from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../../../../i18n/farmer';
import { farmLocationLine, type SoilFarmOption } from './soilFarmChoice';
// Same sheet as the upload form's Lime Status picker, so choosing a farm or a
// zone looks like every other choice in the soil flow (no new look).
import { styles } from './uploadSoilTest/styles';

export interface SoilChoiceOption {
  id: string;
  label: string;
  /** Optional second line (a farm's village/district, a zone's area). */
  detail: string;
}

interface ChoiceProps {
  testID: string;
  /** Each option's testID is this prefix followed by the option id. */
  optionTestIdPrefix: string;
  title: string;
  visible: boolean;
  options: readonly SoilChoiceOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/** One-of-N picker sheet used for the soil flow's Farm and Zone choices. */
export function SoilChoicePickerModal({
  testID,
  optionTestIdPrefix,
  title,
  visible,
  options,
  selectedId,
  onSelect,
  onClose,
}: ChoiceProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      testID={testID}
      statusBarTranslucent
      navigationBarTranslucent
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableOpacity style={[styles.modalOverlay, { paddingBottom: insets.bottom }]} activeOpacity={1} onPress={onClose}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>{title}</Text>
          {options.map((option) => {
            const selected = option.id === selectedId;
            return (
              <TouchableOpacity
                key={option.id}
                testID={`${optionTestIdPrefix}${option.id}`}
                style={[styles.modalOption, selected ? styles.modalOptionSelected : undefined]}
                onPress={() => onSelect(option.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text style={[styles.modalOptionText, selected ? styles.modalOptionTextSelected : undefined]}>
                  {option.label}
                </Text>
                {option.detail ? <Text style={styles.modalOptionSubText}>{option.detail}</Text> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

interface FarmProps {
  visible: boolean;
  farms: readonly SoilFarmOption[];
  selectedId: string;
  onSelect: (farmId: string) => void;
  onClose: () => void;
}

/** Lists the farmer's farms (name + village/district) for the soil hub and the upload form. */
export function SoilFarmPickerModal({ visible, farms, selectedId, onSelect, onClose }: FarmProps): React.JSX.Element {
  return (
    <SoilChoicePickerModal
      testID="soil-farm-picker"
      optionTestIdPrefix="soil-farm-option-"
      title={t('farmer.soil.farm.pickerTitle')}
      visible={visible}
      options={farms.map((farm) => ({ id: farm.id, label: farm.name, detail: farmLocationLine(farm) }))}
      selectedId={selectedId}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}
