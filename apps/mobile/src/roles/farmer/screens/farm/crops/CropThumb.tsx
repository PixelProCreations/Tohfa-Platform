import React, { useState } from 'react';
import { Image, StyleSheet, type ImageResizeMode, type ImageStyle, type StyleProp } from 'react-native';

/**
 * BR-263: a crop type's picture on the farmer crop screens (Active Crops cards,
 * the Crop Detail hero thumbnail, the New Crop picker rows).
 *
 * The URL is a short-lived (15-minute) signed URL, so it can expire on a screen
 * left open, and a crop type may have no picture at all. In both cases the
 * caller's `fallback` (the icon / avatar that screen showed before pictures
 * existed) is rendered instead, so the farmer never sees an empty or broken
 * image box. A different URL (a re-fetched crop, freshly signed) is tried again.
 *
 * The picture is drawn `contain` so the transparent cut-outs sit whole on the
 * caller's neutral tile; the caller's box decides the size and the rounding.
 */
export interface CropThumbProps {
  /** The signed picture URL; null / undefined / empty means "no picture". */
  uri: string | null | undefined;
  /** Accessibility label: the crop name. */
  label: string;
  /** What the screen showed before pictures existed; null renders nothing. */
  fallback: React.ReactNode;
  /** Extra image style (the default fills the caller's box). */
  style?: StyleProp<ImageStyle>;
  /** Defaults to 'contain' so transparent cutouts sit whole; 'cover' fills rounded badges cleanly. */
  resizeMode?: ImageResizeMode;
}

export function CropThumb({ uri, label, fallback, style, resizeMode = 'contain' }: CropThumbProps): React.JSX.Element | null {
  // The URL that failed, not a boolean: a new URL for the same crop gets its own try.
  const [failedUri, setFailedUri] = useState<string | null>(null);

  if (!uri || failedUri === uri) {
    return fallback === null || fallback === undefined ? null : <>{fallback}</>;
  }
  return (
    <Image
      source={{ uri }}
      style={[styles.image, style]}
      resizeMode={resizeMode}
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
