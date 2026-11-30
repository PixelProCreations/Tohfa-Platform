import React, { useEffect, useRef } from 'react';
import * as RN from 'react-native';
import type { DimensionValue, ViewStyle } from 'react-native';
import { useTheme } from './theme';

const { StyleSheet, View } = RN;
const RNAnimated: typeof RN.Animated | undefined = 'Animated' in RN ? RN.Animated : undefined;

export interface SkeletonProps {
  width?: number | `${number}%` | undefined;
  height?: number | undefined;
  borderRadius?: number | undefined;
  style?: ViewStyle | undefined;
}

export type SkeletonVariant = 'list' | 'cards' | 'detail';

export interface ActiveSkeletonLoad {
  screen: string;
  startedAt: number;
}

const activeLoads = new Map<string, ActiveSkeletonLoad>();
const listeners = new Set<(loads: readonly ActiveSkeletonLoad[]) => void>();
let skeletonInstanceSeq = 0;

function notifyListeners() {
  if (listeners.size === 0) return;
  const snapshot = Array.from(activeLoads.values());
  for (const listener of listeners) listener(snapshot);
}

/** Tracks active skeleton screens so slow or stuck loads can be observed. */
export function useSkeletonTracker(screenName?: string) {
  const keyRef = useRef<string | null>(null);
  if (keyRef.current === null) {
    skeletonInstanceSeq += 1;
    keyRef.current = `${screenName ?? 'screen'}#${skeletonInstanceSeq}`;
  }

  useEffect(() => {
    const key = keyRef.current!;
    activeLoads.set(key, { screen: screenName ?? 'screen', startedAt: Date.now() });
    notifyListeners();
    return () => {
      activeLoads.delete(key);
      notifyListeners();
    };
  }, [screenName]);
}

export function getActiveSkeletonLoads(): readonly ActiveSkeletonLoad[] {
  return Array.from(activeLoads.values());
}

export function subscribeSkeletonLoads(listener: (loads: readonly ActiveSkeletonLoad[]) => void): () => void {
  listeners.add(listener);
  listener(getActiveSkeletonLoads());
  return () => {
    listeners.delete(listener);
  };
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 20,
  borderRadius,
  style,
}) => {
  const theme = useTheme();
  const canAnimate =
    RNAnimated !== undefined &&
    typeof RNAnimated.Value === 'function' &&
    typeof RNAnimated.loop === 'function' &&
    typeof RNAnimated.sequence === 'function' &&
    typeof RNAnimated.timing === 'function' &&
    RNAnimated.View !== undefined;

  const pulse = useRef(canAnimate && RNAnimated ? new RNAnimated.Value(0.45) : null).current;

  useEffect(() => {
    if (!canAnimate || !pulse || !RNAnimated) return;
    const anim = RNAnimated.loop(
      RNAnimated.sequence([
        RNAnimated.timing(pulse, { toValue: 0.9, duration: 750, useNativeDriver: true }),
        RNAnimated.timing(pulse, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [canAnimate, pulse]);

  const boxStyle = [
    styles.skeleton,
    {
      backgroundColor: theme.colors.surfaceVariant ?? theme.colors.surface,
      width: width as DimensionValue,
      height,
      borderRadius: borderRadius ?? theme.radius.input,
    },
    style,
  ];

  if (canAnimate && pulse && RNAnimated?.View) {
    const AnimatedView = RNAnimated.View;
    return <AnimatedView style={[...boxStyle, { opacity: pulse }]} />;
  }

  return <View style={boxStyle} />;
};

export interface SkeletonScreenProps {
  variant?: SkeletonVariant | undefined;
  screenName?: string | undefined;
  label?: string | undefined;
  testID?: string | undefined;
  style?: ViewStyle | undefined;
}

export const SkeletonScreen: React.FC<SkeletonScreenProps> = ({
  variant = 'list',
  screenName,
  label,
  testID,
  style,
}) => {
  const theme = useTheme();
  useSkeletonTracker(screenName);

  const cardStyle = [
    styles.card,
    {
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.grey300 ?? theme.colors.surface,
      borderRadius: theme.radius.card,
    },
  ];

  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      accessibilityLabel={label}
      style={[styles.container, style]}
    >
      {variant === 'cards' ? (
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((idx) => (
            <View key={idx} style={[cardStyle, styles.gridCard]}>
              <Skeleton width="45%" height={12} />
              <Skeleton width="60%" height={24} style={styles.gapTop} />
              <Skeleton width="80%" height={10} style={styles.gapTopSm} />
            </View>
          ))}
        </View>
      ) : null}

      {variant === 'detail' ? (
        <View style={cardStyle}>
          <Skeleton width="55%" height={18} />
          <Skeleton width="35%" height={12} style={styles.gapTopSm} />
          <View style={styles.detailRows}>
            {[0, 1, 2, 3].map((row) => (
              <View key={row} style={styles.detailRow}>
                <Skeleton width="38%" height={12} />
                <Skeleton width="42%" height={14} />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {variant === 'list' ? (
        <>
          <View style={styles.grid}>
            {[0, 1].map((idx) => (
              <View key={idx} style={[cardStyle, styles.gridCard]}>
                <Skeleton width="50%" height={12} />
                <Skeleton width="40%" height={22} style={styles.gapTop} />
              </View>
            ))}
          </View>
          {[0, 1, 2].map((row) => (
            <View key={row} style={cardStyle}>
              <Skeleton width="62%" height={16} />
              <Skeleton width="40%" height={12} style={styles.gapTopSm} />
              <View style={styles.metaRow}>
                <Skeleton width="28%" height={12} />
                <Skeleton width="28%" height={12} />
              </View>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  skeleton: {
    opacity: 0.7,
  },
  container: {
    width: '100%',
    padding: 16,
    gap: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gridCard: {
    width: '48%',
    flexGrow: 1,
  },
  card: {
    borderWidth: 1,
    padding: 14,
  },
  gapTop: {
    marginTop: 10,
  },
  gapTopSm: {
    marginTop: 6,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  detailRows: {
    marginTop: 16,
    gap: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
