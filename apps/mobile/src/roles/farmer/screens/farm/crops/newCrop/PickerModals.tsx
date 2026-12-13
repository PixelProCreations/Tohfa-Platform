import React, { useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CropThumb } from '../CropThumb';
import { CropCategoryChips } from '../CropCategoryChips';
import { cropCategoryLabel, deriveCropCategories, filterByCropCategory, keepCategorySelection } from '../cropCategories';
import { PICKER_LIST_MAX_HEIGHT_RATIO, SEED_QUANTITY_UNITS } from './constants';
import { nt } from './i18n';
import { styles } from './styles';
import type { NewCropFormApi } from './useNewCropForm';

/**
 * Option rows of a picker. The cap is a maxHeight (a share of the window), never a
 * fixed height, so a short list still hugs its content while a long one (30 crops,
 * many plots) scrolls and leaves backdrop visible above and below the panel. The
 * title stays outside, fixed at the top of the panel.
 */
function PickerList({ maxHeight, children }: { maxHeight: number; children: React.ReactNode }): React.JSX.Element {
  return (
    <ScrollView
      style={{ maxHeight }}
      showsVerticalScrollIndicator
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/** Crop, unit and zone selection modals. */
export function PickerModals({ form }: { form: NewCropFormApi }): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const listMaxHeight = Math.round(windowHeight * PICKER_LIST_MAX_HEIGHT_RATIO);
  const { state, set } = form;
  // BR-263 item 10: the category chip row over the crop list. Local to the picker (it is a view
  // filter, not form data); a category that is no longer in the list falls back to "All".
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const cropCategories = deriveCropCategories(state.cropMasterList);
  const selectedCategory = keepCategorySelection(cropCategories, categoryFilter);
  const visibleCrops = filterByCropCategory(state.cropMasterList, selectedCategory);
  return (
    <>
      {/* ── Crop Picker Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => set({ showCropPicker: false })} visible={state.showCropPicker} transparent animationType="fade">
        <TouchableOpacity
          style={[styles.modalBackdrop, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => set({ showCropPicker: false })}
        >
          <View style={styles.pickerModalContent}>
            <Text style={styles.pickerTitle}>{nt('picker.selectCrop')}</Text>
            <CropCategoryChips
              categories={cropCategories}
              selected={selectedCategory}
              onChange={setCategoryFilter}
              testID="newCrop"
            />
            <PickerList maxHeight={listMaxHeight}>
              {visibleCrops.map((crop) => {
                const categoryLabel = cropCategoryLabel(crop);
                return (
                  <TouchableOpacity
                    key={crop.id}
                    style={[
                      styles.pickerOption,
                      styles.pickerOptionRow,
                      state.selectedCropMasterId === crop.id && styles.pickerOptionSelected,
                    ]}
                    onPress={() => form.selectCrop(crop)}
                  >
                    {/* BR-263: the crop type's picture; nothing (today's row) when it has none or it fails to load. */}
                    <CropThumb uri={crop.imageUrl} label={crop.name} style={styles.pickerThumb} fallback={null} />
                    <View style={styles.pickerOptionRowText}>
                      <Text
                        style={[
                          styles.pickerOptionText,
                          state.selectedCropMasterId === crop.id && styles.pickerOptionTextSelected,
                        ]}
                      >
                        {crop.name}
                      </Text>
                      {/* BR-263 item 10: the crop's category, a muted second line. */}
                      {categoryLabel !== null ? (
                        <Text style={styles.pickerOptionCategory}>{categoryLabel}</Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </PickerList>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Unit Picker Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => set({ showUnitPicker: false })} visible={state.showUnitPicker} transparent animationType="fade">
        <TouchableOpacity
          style={[styles.modalBackdrop, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => set({ showUnitPicker: false })}
        >
          <View style={styles.pickerModalContent}>
            <Text style={styles.pickerTitle}>{nt('picker.selectUnit')}</Text>
            <PickerList maxHeight={listMaxHeight}>
              {SEED_QUANTITY_UNITS.map((u) => (
                <TouchableOpacity
                  key={u}
                  style={[styles.pickerOption, state.quantityUnit === u && styles.pickerOptionSelected]}
                  onPress={() => set({ quantityUnit: u, showUnitPicker: false })}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      state.quantityUnit === u && styles.pickerOptionTextSelected,
                    ]}
                  >
                    {nt(`unit.${u}`)}
                  </Text>
                </TouchableOpacity>
              ))}
            </PickerList>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ── Zone Picker Modal ── */}
      <Modal statusBarTranslucent navigationBarTranslucent onRequestClose={() => set({ showZonePicker: false })} visible={state.showZonePicker} transparent animationType="fade">
        <TouchableOpacity
          style={[styles.modalBackdrop, { paddingBottom: insets.bottom }]}
          activeOpacity={1}
          onPress={() => set({ showZonePicker: false })}
        >
          <View style={styles.pickerModalContent}>
            <Text style={styles.pickerTitle}>{nt('picker.selectZone')}</Text>
            <PickerList maxHeight={listMaxHeight}>
              {state.plots.map((plot) => (
                <TouchableOpacity
                  key={plot.id}
                  style={[
                    styles.pickerOption,
                    state.selectedPlotId === plot.id && styles.pickerOptionSelected,
                  ]}
                  onPress={() => form.selectZone(plot)}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      state.selectedPlotId === plot.id && styles.pickerOptionTextSelected,
                    ]}
                  >
                    {plot.name}
                    {plot.areaAcres !== null ? nt('picker.zoneArea', { area: plot.areaAcres }) : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </PickerList>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}
