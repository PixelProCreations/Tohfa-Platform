import React, { useState } from 'react';
import { Image, StyleSheet, type ImageStyle, type StyleProp } from 'react-native';

/**
 * Private crop picture thumbnail for Market & Pricing screens (D15).
 * Mirrors farmer `CropThumb` fallback behaviour without any cross-role import.
 * A failed signed URL swaps to `fallback`; a fresh signed URL resets and retries.
 */
export interface PricingCropThumbProps {
  /** Signed picture URL; null / undefined / empty renders `fallback`. */
  uri: string | null | undefined;
  /** Accessibility label (the crop name). */
  label: string;
  /** Fallback node shown before/without an image or on image error. */
  fallback: React.ReactNode;
  /** Optional extra style for the image. */
  style?: StyleProp<ImageStyle>;
}

export function PricingCropThumb({
  uri,
  label,
  fallback,
  style,
}: PricingCropThumbProps): React.JSX.Element | null {
  const [failedUri, setFailedUri] = useState<string | null>(null);

  if (!uri || failedUri === uri) {
    return fallback === null || fallback === undefined ? null : <>{fallback}</>;
  }
  return (
    <Image
      source={{ uri }}
      style={[styles.image, style]}
      resizeMode="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      onError={() => setFailedUri(uri)}
    />
  );
}

const styles = StyleSheet.create({
  image: {
    width: '100%',
    height: '100%',
  },
});
