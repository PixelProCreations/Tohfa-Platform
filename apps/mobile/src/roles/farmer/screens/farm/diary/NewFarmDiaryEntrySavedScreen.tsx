/**
 * Screen 4 — Entry Saved confirmation screen for New Farm Diary Entry (T6, T7).
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';
import Svg, { Circle, Path } from 'react-native-svg';
import { t } from '../../../../../i18n/farmer';
import {
  authPalette as P,
  colors,
  MIN_TOUCH_TARGET,
  radius,
  spacing,
  typography,
  weights,
} from '../../../theme';

const BADGE_SIZE = 74;
const CHECK_ICON_SIZE = 38;
const HOME_ICON_SIZE = 18;

function CheckCircleIcon({ size = CHECK_ICON_SIZE, color = P.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth="2" />
      <Path
        d="M8.5 12.5L10.8 14.8L15.5 9.5"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function HomeIcon({ size = HOME_ICON_SIZE, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1v-9.5z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export interface NewFarmDiaryEntrySavedScreenProps {
  failedAttachCount?: number;
  voiceAttachFailed?: boolean;
  onBackToEntries: () => void;
}

export function NewFarmDiaryEntrySavedScreen({
  failedAttachCount = 0,
  voiceAttachFailed = false,
  onBackToEntries,
}: NewFarmDiaryEntrySavedScreenProps): React.JSX.Element {
  const warnings: string[] = [];
  if (failedAttachCount > 0) {
    warnings.push(
      t('farmer.farmDiary.newEntry.step3.photoAttachPartialFailure', {
        count: failedAttachCount,
      }),
    );
  }
  if (voiceAttachFailed) {
    warnings.push(t('farmer.farmDiary.newEntry.step3.voice.attachFailure'));
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>{t('farmer.farmDiary.common.newEntryTitle')}</Text>
      </View>

      <View style={styles.centerBody}>
        <View style={styles.iconCircle}>
          <CheckCircleIcon size={CHECK_ICON_SIZE} color={P.primary} />
        </View>

        <Text style={styles.title}>{t('farmer.farmDiary.newEntry.saved.title')}</Text>
        <Text style={styles.subtitle}>{t('farmer.farmDiary.newEntry.saved.body')}</Text>

        {warnings.length > 0 ? (
          <View style={styles.warningWrap}>
            {warnings.map((msg) => (
              <Text key={msg} style={styles.warningText}>
                {msg}
              </Text>
            ))}
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.primaryButton}
          onPress={onBackToEntries}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.farmDiary.newEntry.saved.backToEntriesButton')}
        >
          <HomeIcon size={HOME_ICON_SIZE} color={P.white} />
          <Text style={styles.primaryButtonText}>
            {t('farmer.farmDiary.newEntry.saved.backToEntriesButton')}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.paleSurface,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: P.white,
  },
  headerTitle: {
    fontSize: tokens.typeScale.h3,
    fontWeight: weights.bold,
    color: P.ink,
  },
  centerBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
  },
  iconCircle: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: radius.full,
    backgroundColor: P.lightGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: tokens.typeScale.h3,
    fontWeight: weights.bold,
    color: P.ink,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: typography.bodySmall,
    color: P.muted,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  warningWrap: {
    backgroundColor: P.twAmber50,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
    width: '100%',
  },
  warningText: {
    fontSize: typography.bodySmall,
    fontWeight: weights.semibold,
    color: colors.danger,
    textAlign: 'center',
  },
  primaryButton: {
    width: '100%',
    minHeight: MIN_TOUCH_TARGET,
    backgroundColor: P.primary,
    borderRadius: radius.pill,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  primaryButtonText: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.white,
  },
});
