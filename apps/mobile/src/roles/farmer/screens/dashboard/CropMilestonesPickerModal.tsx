import React from 'react';
import { Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hex } from '@tohfa/design-tokens';
import { Icon } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { CropThumb } from '../farm/crops/CropThumb';

/** One active crop as the home screen already shows it (no request of its own). */
export interface CropMilestonesPickerRow {
  /** The farm-crop id: the row key and the testID suffix. */
  id: string;
  name: string;
  /** Plot/zone line: "Zone A · 74 days" for a crop in the ground, "Zone A · Planting 20 Dec" for a planned one. */
  plotLine: string;
  /** Owner 2026-12-14: crop-status pill beside the name ("Planned"); null for a crop in the ground. */
  statusLabel: string | null;
  /**
   * Status line in the home crop card's accent: the harvest status for a growing crop ("Harvest in 16d"),
   * or "Not started · complete the first stage to begin" for a planned one (owner 2026-12-14).
   */
  statusText: string;
  statusColor: string;
  imageUrl: string | null | undefined;
  /** Stock picture of the crop type, the home card's fallback when the crop has no picture. */
  photo: ImageSourcePropType | null;
}

interface Props {
  visible: boolean;
  /** Already in display order (the home crop-card order: in the ground first, nearest harvest first). */
  rows: readonly CropMilestonesPickerRow[];
  onSelect: (id: string) => void;
  onClose: () => void;
}

const TEST_ID = 'dashboard.cropMilestonesPicker';
/** The panel never covers the whole screen, so a long list scrolls inside it with the backdrop still visible. */
const PANEL_MAX_HEIGHT = '80%';
const THUMB_SIZE = MIN_TOUCH_TARGET;
const CLOSE_ICON_SIZE = 20;
const CHEVRON_SIZE = 20;

/**
 * Owner 2026-12-14: the home 'Crop Milestones' tile used to open the crop with the nearest harvest
 * directly, so a farmer with several crops could not choose which one to update. With several active
 * crops the tile now opens this sheet; nothing opens until a row is picked, and closing it (button,
 * backdrop or Android back) leaves the farmer on Home. Same look as the New Crop crop picker (white
 * panel on a dimmed backdrop, crop picture beside the name).
 */
export function CropMilestonesPickerModal({ visible, rows, onSelect, onClose }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      testID={TEST_ID}
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        {/* Tapping outside the panel closes it, like the other farmer pickers. */}
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={styles.panel}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">
                {t('farmer.dashboard.milestonesPicker.title')}
              </Text>
              <Text style={styles.subtitle}>{t('farmer.dashboard.milestonesPicker.subtitle')}</Text>
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.common.close')}
              testID={`${TEST_ID}.close`}
            >
              <Icon name="close" size={CLOSE_ICON_SIZE} color={P.twGray500} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.list} showsVerticalScrollIndicator>
            {rows.map((row) => (
              <TouchableOpacity
                key={row.id}
                style={styles.row}
                activeOpacity={0.7}
                onPress={() => onSelect(row.id)}
                accessibilityRole="button"
                accessibilityLabel={[row.name, row.statusLabel, row.plotLine, row.statusText]
                  .filter((part): part is string => part !== null)
                  .join(', ')}
                testID={`${TEST_ID}.row.${row.id}`}
              >
                <View style={styles.thumbBox}>
                  <CropThumb
                    uri={row.imageUrl}
                    label={row.name}
                    fallback={row.photo !== null ? <Image source={row.photo} style={styles.thumbBox} resizeMode="cover" /> : null}
                  />
                </View>
                <View style={styles.rowText}>
                  <View style={styles.nameLine}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {row.name}
                    </Text>
                    {row.statusLabel !== null ? (
                      <View style={styles.statusPill}>
                        <Text style={styles.statusPillText} numberOfLines={1}>
                          {row.statusLabel}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rowPlot} numberOfLines={1}>
                    {row.plotLine}
                  </Text>
                  <Text style={[styles.rowStatus, { color: row.statusColor }]} numberOfLines={1}>
                    {row.statusText}
                  </Text>
                </View>
                <Icon name="chevron_right" size={CHEVRON_SIZE} color={P.twGray400} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: hex('dialogScrim'),
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  panel: {
    maxHeight: PANEL_MAX_HEIGHT,
    backgroundColor: P.white,
    borderRadius: radius.xl,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  headerText: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  title: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.ink,
  },
  subtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: spacing.xs,
  },
  closeButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // flexGrow 0: a short list hugs its rows; a long one shrinks to the panel's max height and scrolls.
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: P.twGray200,
  },
  // Same neutral tile as the home crop card picture; the picture is a transparent cut-out drawn whole.
  thumbBox: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: radius.md,
    backgroundColor: P.twGray100,
    overflow: 'hidden',
  },
  rowText: {
    flex: 1,
    marginLeft: spacing.md,
    marginRight: spacing.sm,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // flexShrink: a long crop name truncates before it pushes the Planned pill out of the row.
  rowName: {
    flexShrink: 1,
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  // Same blue the home crop card and this row's harvest line use for a planned crop.
  statusPill: {
    marginLeft: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: P.blue50,
  },
  statusPillText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.blue700,
  },
  rowPlot: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: spacing.xs,
  },
  rowStatus: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
});
