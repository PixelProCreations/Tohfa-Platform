import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useTheme } from './theme';
import { Icon } from './Icon';

export interface DocumentPreviewButtonProps {
  /** Visible label, e.g. t('...preview'). This component holds no copy of its own. */
  label: string;
  onPress: () => void;
  /** This row's URL is being resolved: shows a spinner instead of the eye. */
  busy?: boolean;
  /** Another row is resolving (or there is nothing to preview). */
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Accessibility label while busy. Falls back to `accessibilityLabel`. */
  busyAccessibilityLabel?: string;
  /** Icon / label / border accent. Defaults to the theme primary; admin passes its own palette's accent. */
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The "Preview" action on any row that has a document: an eye icon plus the
 * caller's label, at least MIN_TOUCH_TARGET tall, a spinner while the signed
 * URL resolves. The same look as the soil lab report's Preview button
 * (SoilTestScreen), built from design tokens only. Pair it with
 * useDocumentPreview().
 */
export function DocumentPreviewButton({
  label,
  onPress,
  busy = false,
  disabled = false,
  accessibilityLabel,
  busyAccessibilityLabel,
  color,
  style,
  testID,
}: DocumentPreviewButtonProps): React.JSX.Element {
  const theme = useTheme();
  const accent = color ?? theme.colors.primary;
  const inactive = disabled || busy;
  return (
    <TouchableOpacity
      style={[
        styles.button,
        {
          minHeight: theme.minTouchTarget,
          paddingHorizontal: theme.spacing.md,
          gap: theme.spacing.xs,
          borderRadius: theme.radius.button,
          borderColor: accent,
          backgroundColor: theme.colors.white,
        },
        disabled && !busy ? styles.disabled : null,
        style,
      ]}
      activeOpacity={0.75}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={busy ? (busyAccessibilityLabel ?? accessibilityLabel ?? label) : (accessibilityLabel ?? label)}
      accessibilityState={{ disabled: inactive, busy }}
      testID={testID}
    >
      {busy ? (
        <ActivityIndicator size="small" color={accent} />
      ) : (
        <Icon name="visibility" size={theme.typography.bodyLarge} color={accent} />
      )}
      <Text
        style={{
          color: accent,
          fontSize: theme.typography.body,
          fontWeight: theme.weights.semibold,
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  disabled: { opacity: 0.5 },
});
