import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authPalette as P } from '../../../../theme';
import { CheckIcon, CloseIcon } from '../pestManagement/icons';
import { ALL_CROPS } from './constants';
import { pl } from './i18n';
import { styles } from './styles';

const CLOSE_ICON_SIZE = 18;
const CHECK_ICON_SIZE = 18;

interface Props {
  visible: boolean;
  selectedCrop: string;
  /** The farmer's own growing crops (distinct names); "All crops" is always first. */
  cropNames: string[];
  cropsLoading: boolean;
  cropsError: boolean;
  onRetryCrops: () => void;
  onSelect: (value: string) => void;
  onClose: () => void;
}

export function CropPickerModal({
  visible,
  selectedCrop,
  cropNames,
  cropsLoading,
  cropsError,
  onRetryCrops,
  onSelect,
  onClose,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const options = [
    { value: ALL_CROPS, label: pl('farmer.pestLibrary.crop.all') },
    ...cropNames.map((name) => ({ value: name, label: name })),
  ];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.modalCard, { marginTop: insets.top, marginBottom: insets.bottom }]}>
          <View style={styles.modalCardHeader}>
            <Text style={styles.modalCardTitle}>{pl('farmer.pestLibrary.cropPicker.title')}</Text>
            <TouchableOpacity onPress={onClose}>
              <CloseIcon size={CLOSE_ICON_SIZE} color={P.twGray500} />
            </TouchableOpacity>
          </View>

          {options.map((opt) => {
            const isSelected = selectedCrop === opt.value;
            return (
              <TouchableOpacity
                key={opt.value}
                testID={`pestLibrary.cropOption.${opt.value}`}
                style={[styles.modalCardOption, isSelected && styles.modalCardOptionSelected]}
                onPress={() => onSelect(opt.value)}
                activeOpacity={0.7}
              >
                <Text
                  style={[styles.modalCardOptionText, isSelected && styles.modalCardOptionTextSelected]}
                >
                  {opt.label}
                </Text>
                {isSelected && <CheckIcon size={CHECK_ICON_SIZE} color={P.twGreen700} />}
              </TouchableOpacity>
            );
          })}

          {cropsLoading ? (
            <View style={styles.modalCardOption} testID="pestLibrary.cropsLoading">
              <Text style={styles.modalCardOptionText}>{pl('farmer.pestLibrary.cropPicker.loading')}</Text>
              <ActivityIndicator size="small" color={P.twGreen700} />
            </View>
          ) : cropsError ? (
            <TouchableOpacity
              style={styles.modalCardOption}
              testID="pestLibrary.cropsRetry"
              onPress={onRetryCrops}
              accessibilityRole="button"
              accessibilityLabel={pl('farmer.pestLibrary.cropPicker.retry')}
            >
              <Text style={styles.modalCardOptionText}>{pl('farmer.pestLibrary.cropPicker.loadError')}</Text>
              <Text style={styles.modalCardOptionTextSelected}>{pl('farmer.pestLibrary.cropPicker.retry')}</Text>
            </TouchableOpacity>
          ) : cropNames.length === 0 ? (
            <View style={styles.modalCardOption} testID="pestLibrary.cropsEmpty">
              <Text style={styles.modalCardOptionText}>{pl('farmer.pestLibrary.cropPicker.empty')}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
