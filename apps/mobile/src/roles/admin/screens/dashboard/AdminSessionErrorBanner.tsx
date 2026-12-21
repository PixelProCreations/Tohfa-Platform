/**
 * Shown on a dashboard when GET /auth/me failed on every attempt (see ../../permissions/useAdminMe).
 * It is honest about the consequence (the admin's options stay hidden because their access could
 * not be loaded) and offers Retry. Existing admin theme tokens only.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { t } from '../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../theme';

export interface AdminSessionErrorBannerProps {
  onRetry: () => void;
}

export function AdminSessionErrorBanner({ onRetry }: AdminSessionErrorBannerProps): React.JSX.Element {
  return (
    <View testID="adminSession.error" style={styles.box} accessibilityRole="alert">
      <Text style={styles.text}>{t('adminSession.loadError')}</Text>
      <TouchableOpacity
        testID="adminSession.retry"
        onPress={onRetry}
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        <Text style={styles.retry}>{t('async.retry')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
    backgroundColor: adminColors.danger.bg,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    marginHorizontal: adminSpacing.md,
    marginVertical: adminSpacing.sm,
  },
  text: {
    ...adminType.rowMeta,
    color: adminColors.danger.text,
    flex: 1,
  },
  retry: {
    ...adminType.rowTitle,
    color: adminColors.danger.text,
  },
});
