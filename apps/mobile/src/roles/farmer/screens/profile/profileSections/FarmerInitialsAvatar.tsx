import React, { useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Icon } from '@tohfa/mobile-ui';
import { farmerInitials } from './farmerAvatar';
import { avatarPhotoUri } from './profilePhoto';

interface FarmerInitialsAvatarProps {
  name: string | null | undefined;
  /**
   * BR-259: the farmer's own photo (`FarmerProfile.photoUrl`, a short-lived signed
   * URL). Shown when set; initials otherwise, and also when the image fails to load
   * (e.g. the signed URL has expired) so a broken image is never shown.
   */
  photoUrl?: string | null | undefined;
  /** Circle size, border and background -- owned by the calling screen's stylesheet. */
  style: StyleProp<ViewStyle>;
  /** Initials font size/colour. */
  textStyle: StyleProp<TextStyle>;
  /** Person-icon fallback, shown while the name is unknown. */
  iconSize: number;
  iconColor: string;
}

/**
 * The farmer's own avatar: their photo when they have set one, else initials
 * from their name, else a person icon while the name is not known yet. See
 * farmerAvatar.ts for why there is no shared stock photo.
 */
export function FarmerInitialsAvatar({
  name,
  photoUrl,
  style,
  textStyle,
  iconSize,
  iconColor,
}: FarmerInitialsAvatarProps): React.JSX.Element {
  const uri = avatarPhotoUri(photoUrl);
  // Remembers which URL failed, so a fresh URL from the next profile read is tried again.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const initials = farmerInitials(name);
  const showPhoto = uri !== null && uri !== failedUri;
  return (
    <View style={[style, showPhoto ? styles.clip : null]}>
      {showPhoto ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onError={() => setFailedUri(uri)}
          accessibilityIgnoresInvertColors
        />
      ) : initials ? (
        <Text style={textStyle} allowFontScaling={false}>
          {initials}
        </Text>
      ) : (
        <Icon name="person" size={iconSize} color={iconColor} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The circle's borderRadius comes from the caller's style; clipping makes the photo follow it.
  clip: { overflow: 'hidden' },
});
