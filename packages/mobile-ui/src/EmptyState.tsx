/**
 * The ONE empty-state ("no data") UI for the whole mobile app — farmer,
 * customer and admin. Renders a restrained, farm-themed swaying seedling scene
 * with crisp compact typography across all roles (`screen` and `compact`
 * variants), using guarded `RN.Animated` so Hermes / Node test runners never
 * crash if `Animated` is unavailable.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import * as RN from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { tokens } from '@tohfa/design-tokens';
import { useTheme } from './theme';
import { Icon } from './Icon';
import { Button } from './Button';
import { createFarmEmptyAnimation, type LottieAnimationObject } from './farmEmptyAnimation';

const { StyleSheet, Text, View } = RN;
const RNAnimated: typeof RN.Animated | undefined = 'Animated' in RN ? RN.Animated : undefined;

export interface LottieComponentProps {
  source: LottieAnimationObject;
  autoPlay?: boolean | undefined;
  loop?: boolean | undefined;
  style?: StyleProp<ViewStyle> | undefined;
  testID?: string | undefined;
}

let LottieComponent: React.ComponentType<LottieComponentProps> | null = null;
try {
  // Runtime-optional native dependency: falls back cleanly in plain-Node test runners.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const lottieMod = require('lottie-react-native') as {
    default?: React.ComponentType<LottieComponentProps>;
  };
  LottieComponent = lottieMod?.default ?? (lottieMod as unknown as React.ComponentType<LottieComponentProps>) ?? null;
} catch {
  LottieComponent = null;
}

/** Allows hosts or tests to override the LottieView implementation explicitly. */
export function setEmptyStateLottieComponent(
  component: React.ComponentType<LottieComponentProps> | null,
): void {
  LottieComponent = component;
}

export type EmptyStateVariant = 'screen' | 'compact';

export interface EmptyStateAction {
  /** Already-translated button label, e.g. t('farmer.listings.market.createListing'). */
  label: string;
  onPress: () => void;
  testID?: string | undefined;
}

export interface EmptyStateProps {
  /** Already-translated headline, e.g. "No orders yet". */
  title: string;
  /** Optional already-translated secondary line under the title. */
  message?: string | undefined;
  /**
   * Material Symbols name (see ./iconCodepoints.ts). Defaults to `eco`
   * (botanical seedling). Pass `null` for no illustration.
   */
  iconName?: string | null | undefined;
  /** Optional primary call to action, e.g. "Create listing". */
  action?: EmptyStateAction | undefined;
  /** `screen` (default) for a whole empty screen/list, `compact` inside a card or section. */
  variant?: EmptyStateVariant | undefined;
  testID?: string | undefined;
  /** Layout-only overrides from the caller (margins, flex). Not for colours. */
  style?: StyleProp<ViewStyle> | undefined;
}

function canUseAnimated(): boolean {
  return (
    RNAnimated !== undefined &&
    typeof RNAnimated.Value === 'function' &&
    typeof RNAnimated.loop === 'function' &&
    typeof RNAnimated.sequence === 'function' &&
    typeof RNAnimated.timing === 'function' &&
    RNAnimated.View !== undefined
  );
}

interface FarmBadgeProps {
  iconName: string;
  iconSize: number;
  badgeSize: number;
  compact: boolean;
  primaryColor: string;
  tintColor: string;
  borderRadius: number;
  marginRight: number;
  marginBottom: number;
}

function AnimatedFarmBadge({
  iconName,
  iconSize,
  badgeSize,
  compact,
  primaryColor,
  tintColor,
  borderRadius,
  marginRight,
  marginBottom,
}: FarmBadgeProps) {
  const animatedReady = canUseAnimated();
  const sway = useRef(animatedReady && RNAnimated ? new RNAnimated.Value(0) : null).current;
  const breath = useRef(animatedReady && RNAnimated ? new RNAnimated.Value(0) : null).current;
  const sprout = useRef(animatedReady && RNAnimated ? new RNAnimated.Value(0.88) : null).current;

  useEffect(() => {
    if (!animatedReady || !RNAnimated || !sway || !breath || !sprout) return;

    const riseAnim = RNAnimated.spring
      ? RNAnimated.spring(sprout, { toValue: 1, friction: 6, tension: 55, useNativeDriver: true })
      : RNAnimated.timing(sprout, { toValue: 1, duration: 360, useNativeDriver: true });

    const breezeLoop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(sway, { toValue: 1, duration: 1800, useNativeDriver: true }),
        RNAnimated.timing(sway, { toValue: -1, duration: 1800, useNativeDriver: true }),
        RNAnimated.timing(sway, { toValue: 0, duration: 1600, useNativeDriver: true }),
      ]),
    );

    const pulseLoop = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(breath, { toValue: 1, duration: 2200, useNativeDriver: true }),
        RNAnimated.timing(breath, { toValue: 0, duration: 2200, useNativeDriver: true }),
      ]),
    );

    riseAnim.start();
    breezeLoop.start();
    pulseLoop.start();

    return () => {
      riseAnim.stop();
      breezeLoop.stop();
      pulseLoop.stop();
    };
  }, [animatedReady, sway, breath, sprout]);

  const outerStyle = [
    styles.badge,
    {
      width: badgeSize,
      height: badgeSize,
      borderRadius,
      backgroundColor: tintColor,
    },
    compact ? { marginRight } : { marginBottom },
  ];

  const soilWidth = Math.round(badgeSize * 0.46);
  const soilBar = (
    <View
      style={[
        styles.soilLine,
        {
          width: soilWidth,
          bottom: compact ? 6 : 10,
          backgroundColor: primaryColor,
        },
      ]}
    />
  );

  if (animatedReady && RNAnimated?.View && sway && breath && sprout) {
    const AnimatedView = RNAnimated.View;
    const rotate = sway.interpolate({ inputRange: [-1, 1], outputRange: ['-4.5deg', '4.5deg'] });
    const haloScale = breath.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1.05] });
    const haloOpacity = breath.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] });
    const dotY = breath.interpolate({ inputRange: [0, 1], outputRange: [1, -3] });
    const dotOpacity = breath.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.7, 0.35] });

    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={outerStyle}
      >
        <AnimatedView
          style={[
            styles.haloFill,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius,
              backgroundColor: tintColor,
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />
        {!compact ? (
          <AnimatedView
            style={[
              styles.sunDot,
              {
                backgroundColor: primaryColor,
                opacity: dotOpacity,
                transform: [{ translateY: dotY }],
              },
            ]}
          />
        ) : null}
        <AnimatedView style={{ transform: [{ scale: sprout }, { rotate }] }}>
          <Icon color={primaryColor} name={iconName} size={iconSize} />
        </AnimatedView>
        {soilBar}
      </View>
    );
  }

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={outerStyle}
    >
      <Icon color={primaryColor} name={iconName} size={iconSize} />
      {soilBar}
    </View>
  );
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  message,
  iconName = 'eco',
  action,
  variant = 'screen',
  testID,
  style,
}) => {
  const theme = useTheme();
  const compact = variant === 'compact';

  const iconSize = compact ? tokens.size.emptyStateIconCompact : tokens.size.emptyStateIcon;
  const badgeSize = compact ? tokens.size.emptyStateBadgeCompact : tokens.size.emptyStateBadge;
  const actionTestID = action?.testID ?? (testID ? `${testID}-action` : undefined);
  const titleStyle = compact ? tokens.typeStyle.adminBody : tokens.typeStyle.bodyMedium;
  const messageStyle = tokens.typeStyle.small;
  const tintColor = theme.colors.primaryTint ?? theme.colors.surfaceVariant ?? theme.colors.surface;
  const primaryColor = theme.colors.primary;
  const lottieSource = useMemo(
    () => createFarmEmptyAnimation(primaryColor, tintColor),
    [primaryColor, tintColor],
  );
  const useLottie = iconName === 'eco' && LottieComponent !== null;

  const badge = iconName ? (
    useLottie && LottieComponent ? (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.badge,
          {
            width: badgeSize,
            height: badgeSize,
            borderRadius: theme.radius.pill,
            backgroundColor: tintColor,
          },
          compact ? { marginRight: theme.spacing.md } : { marginBottom: theme.spacing.md },
        ]}
      >
        <LottieComponent
          source={lottieSource}
          autoPlay
          loop
          style={{ width: badgeSize, height: badgeSize }}
        />
      </View>
    ) : (
      <AnimatedFarmBadge
        iconName={iconName}
        iconSize={iconSize}
        badgeSize={badgeSize}
        compact={compact}
        primaryColor={primaryColor}
        tintColor={tintColor}
        borderRadius={theme.radius.pill}
        marginRight={theme.spacing.md}
        marginBottom={theme.spacing.md}
      />
    )
  ) : null;

  const textBlock = (
    <>
      <Text
        accessibilityRole="header"
        style={[
          compact ? styles.textStart : styles.textCentered,
          {
            fontSize: titleStyle.size,
            lineHeight: titleStyle.lineHeight,
            fontWeight: compact ? theme.weights.medium : theme.weights.semibold,
            color: theme.colors.onSurface,
          },
          !compact && { maxWidth: tokens.size.emptyStateTextMaxWidth },
        ]}
      >
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            compact ? styles.textStart : styles.textCentered,
            {
              fontSize: messageStyle.size,
              lineHeight: messageStyle.lineHeight,
              color: theme.colors.textMuted ?? theme.colors.onSurface,
              marginTop: theme.spacing.xs,
            },
            !compact && { maxWidth: tokens.size.emptyStateTextMaxWidth },
          ]}
        >
          {message}
        </Text>
      ) : null}
      {action ? (
        <Button
          onPress={action.onPress}
          style={{
            marginTop: compact ? theme.spacing.sm : theme.spacing.lg,
            alignSelf: compact ? 'flex-start' : 'stretch',
            borderRadius: compact ? theme.radius.pill : (theme.radius.md ?? theme.radius.button),
          }}
          size={compact ? 'sm' : 'md'}
          title={action.label}
          {...(actionTestID ? { testID: actionTestID } : {})}
        />
      ) : null}
    </>
  );

  if (compact) {
    return (
      <View
        testID={testID}
        style={[
          styles.compactContainer,
          {
            alignItems: message || action ? 'flex-start' : 'center',
            paddingVertical: theme.spacing.md,
            paddingHorizontal: theme.spacing.lg,
            borderRadius: theme.radius.lg ?? theme.radius.cardMin,
            backgroundColor: theme.colors.surfaceVariant ?? theme.colors.surface,
          },
          style,
        ]}
      >
        {badge}
        <View style={styles.compactText}>{textBlock}</View>
      </View>
    );
  }

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        { paddingVertical: theme.spacing.lg, paddingHorizontal: theme.spacing.xl },
        style,
      ]}
    >
      {badge}
      {textBlock}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactContainer: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  compactText: {
    flex: 1,
    alignItems: 'flex-start',
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  haloFill: {
    position: 'absolute',
  },
  soilLine: {
    position: 'absolute',
    height: 2,
    borderRadius: 2,
    opacity: 0.25,
  },
  sunDot: {
    position: 'absolute',
    top: 12,
    right: 14,
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  textCentered: {
    textAlign: 'center',
  },
  textStart: {
    textAlign: 'left',
  },
});
