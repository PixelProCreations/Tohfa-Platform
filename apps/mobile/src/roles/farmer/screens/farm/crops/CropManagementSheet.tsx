import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { hex } from '@tohfa/design-tokens';
import { t, type TranslationKey } from '../../../../../i18n/farmer';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../../theme';

// Icons are drawn with Svg/Path/Circle/Rect only (no mobile-ui Icon, no Svg Line) so the sheet renders
// under every existing Dashboard and Farm Management test mock, which do not all provide those.

const MODULE_ICON_SIZE = 24;
const CLOSE_ICON_SIZE = 20;
const CHEVRON_SIZE = 20;
/** The panel never covers the whole screen, so large text scrolls inside it with the backdrop still visible. */
const PANEL_MAX_HEIGHT = '80%';

function TractorIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <Svg width={MODULE_ICON_SIZE} height={MODULE_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Circle cx="6.5" cy="17" r="2.5" stroke={color} strokeWidth="1.8" />
      <Circle cx="17.5" cy="15.5" r="4" stroke={color} strokeWidth="1.8" />
      <Circle cx="17.5" cy="15.5" r="1.2" fill={color} />
      <Path
        d="M4 17H2.5v-4H8l2.5-4H15v6.5"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M10.5 9V5.5H14v3.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M5.5 13V9" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function SoilTerrainIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <Svg width={MODULE_ICON_SIZE} height={MODULE_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path d="M2.5 18.5L8.5 7.5L13.5 14.5L16.5 10L21.5 18.5H2.5Z" fill={color} />
    </Svg>
  );
}

function PestBugIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <Svg width={MODULE_ICON_SIZE} height={MODULE_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path d="M9 7.5a3 3 0 0 1 6 0v0.5H9V7.5z" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M8 4L6.5 2M16 4l1.5-2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Rect x="7" y="8" width="10" height="11" rx="5" stroke={color} strokeWidth="1.8" />
      <Path d="M12 11V19" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Circle cx="12" cy="15" r="1.2" fill={color} />
      <Path
        d="M7 11.5H3.5M20.5 11.5H17M7 15H3.5M20.5 15H17M7 18.5l-3 1.5M20 20l-3-1.5"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function ChevronRightIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <Svg width={CHEVRON_SIZE} height={CHEVRON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CloseIcon({ color }: { color: string }): React.JSX.Element {
  return (
    <Svg width={CLOSE_ICON_SIZE} height={CLOSE_ICON_SIZE} viewBox="0 0 24 24" fill="none">
      <Path d="M6 6l12 12M18 6L6 18" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

export interface CropManagementSheetProps {
  visible: boolean;
  onClose: () => void;
  onNavigateToInputManagement?: (() => void) | undefined;
  onNavigateToSoilManagement?: (() => void) | undefined;
  onNavigateToPestManagement?: (() => void) | undefined;
}

interface ModuleRow {
  id: 'input' | 'soil' | 'pest';
  titleKey: TranslationKey;
  descKey: TranslationKey;
  /** Light tint behind the icon, like the Home grid tiles; the icon itself takes the strong colour. */
  bgColor: string;
  iconColor: string;
  icon: (color: string) => React.ReactNode;
  onSelect: (() => void) | undefined;
}

export const CROP_MANAGEMENT_SHEET_TEST_ID = 'farm.cropManagementSheet';

/**
 * Owner decision 2026-12-15: 'Crop Management' only ever led to three places (Input, Soil, Pest
 * Management), so a whole screen for it was one tap too many. Home's grid tile, Home search and the
 * Farm hub card now open this popup instead; picking a row closes it and opens that module, and
 * closing it (button, backdrop or Android back) leaves the farmer where they were. Same look as the
 * home 'Choose a crop' picker (white panel on a dimmed backdrop).
 */
export function CropManagementSheet({
  visible,
  onClose,
  onNavigateToInputManagement,
  onNavigateToSoilManagement,
  onNavigateToPestManagement,
}: CropManagementSheetProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const rows: ModuleRow[] = [
    {
      id: 'input',
      titleKey: 'farmer.cropManagementSheet.input.title',
      descKey: 'farmer.cropManagementSheet.input.desc',
      bgColor: P.paleMintBg,
      iconColor: P.forestGreen,
      icon: (color) => <TractorIcon color={color} />,
      onSelect: onNavigateToInputManagement,
    },
    {
      id: 'soil',
      titleKey: 'farmer.cropManagementSheet.soil.title',
      descKey: 'farmer.cropManagementSheet.soil.desc',
      bgColor: P.paleCreamBg,
      iconColor: P.earthBrown,
      icon: (color) => <SoilTerrainIcon color={color} />,
      onSelect: onNavigateToSoilManagement,
    },
    {
      id: 'pest',
      titleKey: 'farmer.cropManagementSheet.pest.title',
      descKey: 'farmer.cropManagementSheet.pest.desc',
      bgColor: P.twRed100,
      iconColor: P.twRed600,
      icon: (color) => <PestBugIcon color={color} />,
      onSelect: onNavigateToPestManagement,
    },
  ];

  // Close first, then navigate: the popup must not still be up over the module screen when the farmer
  // comes back to where they opened it from.
  const pick = (row: ModuleRow): void => {
    onClose();
    row.onSelect?.();
  };

  return (
    <Modal
      testID={CROP_MANAGEMENT_SHEET_TEST_ID}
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
          testID={`${CROP_MANAGEMENT_SHEET_TEST_ID}.backdrop`}
        />
        <View style={styles.panel}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">
                {t('farmer.cropManagementSheet.title')}
              </Text>
              <Text style={styles.subtitle}>{t('farmer.cropManagementSheet.subtitle')}</Text>
            </View>
            <TouchableOpacity
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.common.close')}
              testID={`${CROP_MANAGEMENT_SHEET_TEST_ID}.close`}
            >
              <CloseIcon color={P.twGray500} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {rows.map((row) => (
              <TouchableOpacity
                key={row.id}
                style={styles.row}
                activeOpacity={0.7}
                onPress={() => pick(row)}
                accessibilityRole="button"
                accessibilityLabel={`${t(row.titleKey)}, ${t(row.descKey)}`}
                testID={`${CROP_MANAGEMENT_SHEET_TEST_ID}.row.${row.id}`}
              >
                <View style={[styles.iconBox, { backgroundColor: row.bgColor }]}>{row.icon(row.iconColor)}</View>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{t(row.titleKey)}</Text>
                  <Text style={styles.rowDesc}>{t(row.descKey)}</Text>
                </View>
                <ChevronRightIcon color={P.twGray400} />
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
  // flexGrow 0: the list hugs its three rows and only scrolls when large text pushes it past the panel.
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
  iconBox: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    marginLeft: spacing.md,
    marginRight: spacing.sm,
  },
  rowTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  rowDesc: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: spacing.xs,
  },
});
