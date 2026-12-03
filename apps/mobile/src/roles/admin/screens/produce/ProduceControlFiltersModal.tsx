import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { adminColors, adminOverlay, adminSpacing, adminType } from '../../theme';
import { ChevronDownIcon } from './produceIcons';
import { t } from '../../i18n';

export interface FilterOption {
  id: string;
  name: string;
}

export interface ProduceControlFiltersModalProps {
  visible: boolean;
  zones: FilterOption[];
  crops: FilterOption[];
  farmers: FilterOption[];
  onClose: () => void;
  selectedFarmer: string;
  onChangeFarmer: (v: string) => void;
  selectedZone: string;
  onChangeZone: (v: string) => void;
  selectedCrop: string;
  onChangeCrop: (v: string) => void;
  selectedSeason: string;
  onChangeSeason: (v: string) => void;
  selectedGrowthStage: string;
  onChangeGrowthStage: (v: string) => void;
}

const ALL = 'All';

/**
 * Farmer, zone and crop are real pickers fed by the parent: tapping cycles All -> each option ->
 * All, and the selected value held by the parent is the option's ID (or 'All'). Season and growth
 * stage have no server filter, so they stay drawn and disabled. Apply only closes: the parent
 * already holds the IDs through the onChange callbacks.
 */
export function ProduceControlFiltersModal({
  visible,
  zones,
  crops,
  farmers,
  onClose,
  selectedFarmer,
  onChangeFarmer,
  selectedZone,
  onChangeZone,
  selectedCrop,
  onChangeCrop,
  selectedSeason,
  onChangeSeason,
  selectedGrowthStage,
  onChangeGrowthStage,
}: ProduceControlFiltersModalProps): React.JSX.Element {
  const labelOf = (options: FilterOption[], id: string): string =>
    id === ALL ? ALL : (options.find((o) => o.id === id)?.name ?? ALL);

  const cycle = (options: FilterOption[], current: string, onChange: (v: string) => void) => () => {
    if (options.length === 0) return;
    const idx = options.findIndex((o) => o.id === current);
    // Not found (including 'All') starts at the first option; past the last goes back to 'All'.
    const next = idx === -1 ? options[0] : options[idx + 1];
    onChange(next === undefined ? ALL : next.id);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={styles.modalDismissArea} onPress={onClose} />
        <View style={styles.bottomSheet}>
          <Text style={styles.filtersModalTitle}>Filters</Text>

          {/* 1. Farmer / farm */}
          <Text style={styles.filterFieldLabel}>Farmer / farm</Text>
          <TouchableOpacity
            style={styles.filterDropdown}
            onPress={cycle(farmers, selectedFarmer, onChangeFarmer)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.filterDropdownValue}>{labelOf(farmers, selectedFarmer)}</Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>

          {/* 2. Zone */}
          <Text style={styles.filterFieldLabel}>Zone</Text>
          <TouchableOpacity
            style={styles.filterDropdown}
            onPress={cycle(zones, selectedZone, onChangeZone)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.filterDropdownValue}>{labelOf(zones, selectedZone)}</Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>

          {/* 3. Crop */}
          <Text style={styles.filterFieldLabel}>Crop</Text>
          <TouchableOpacity
            style={styles.filterDropdown}
            onPress={cycle(crops, selectedCrop, onChangeCrop)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.filterDropdownValue}>{labelOf(crops, selectedCrop)}</Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>

          {/* 4. Season */}
          <Text style={styles.filterFieldLabel}>Season</Text>
          <TouchableOpacity
            style={[styles.filterDropdown, styles.actionUnavailable]}
            disabled
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
          >
            <Text style={styles.filterDropdownValue}>{selectedSeason}</Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>

          {/* 5. Growth stage */}
          <Text style={styles.filterFieldLabel}>Growth stage</Text>
          <TouchableOpacity
            style={[styles.filterDropdown, styles.actionUnavailable]}
            disabled
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
          >
            <Text style={styles.filterDropdownValue}>{selectedGrowthStage}</Text>
            <ChevronDownIcon size={16} color={adminColors.muted} />
          </TouchableOpacity>

          <Text style={styles.unavailableNote}>{t('wiringFarmers.produce.filtersUnavailable')}</Text>

          {/* Bottom Buttons Row: [Apply]  [Reset] */}
          <View style={styles.filterButtonsRow}>
            <TouchableOpacity style={styles.filterApplyBtn} onPress={onClose} activeOpacity={0.8} accessibilityRole="button">
              <Text style={styles.filterApplyBtnText}>Apply</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.filterResetBtn}
              onPress={() => {
                onChangeFarmer('All');
                onChangeZone('All');
                onChangeCrop('All');
                onChangeSeason('All');
                onChangeGrowthStage('All');
                onClose();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={styles.filterResetBtnText}>Reset</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  bottomSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: adminSpacing.xl,
    paddingTop: adminSpacing.xl,
    paddingBottom: adminSpacing.xl + 20,
    maxHeight: '85%',
  },
  filtersModalTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.md,
  },
  filterFieldLabel: {
    ...adminType.rowTitle,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: adminColors.ink,
    marginTop: adminSpacing.xs,
    marginBottom: 4,
  },
  filterDropdown: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 48,
    backgroundColor: adminColors.canvas,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    marginTop: 4,
    marginBottom: adminSpacing.sm,
  },
  filterDropdownValue: {
    ...adminType.body,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: adminColors.ink,
  },
  filterButtonsRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    marginTop: adminSpacing.md,
  },
  filterApplyBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterApplyBtnText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.onBrand,
  },
  filterResetBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterResetBtnText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
  },
  actionUnavailable: {
    opacity: 0.5,
  },
  unavailableNote: {
    ...adminType.body,
    fontSize: 12,
    lineHeight: 17,
    color: adminColors.muted,
    marginTop: adminSpacing.xs,
  },
});
