/**
 * Pieces shared by the two screens that draw the merged Staff list
 * (StaffScreen, StaffListScreen): the per-source notice ("not listed for your
 * account" / "could not be loaded" + Retry). Decisions live in
 * staffAccountsMerge.ts; this only renders them.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import type { SourceNotice } from './staffAccountsMerge';

export function StaffAccountNotices({
  notices,
  onRetry,
}: {
  notices: readonly SourceNotice[];
  onRetry: (source: SourceNotice['source']) => void;
}) {
  if (notices.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {notices.map((notice) => (
        <View
          key={notice.key}
          style={[styles.notice, notice.reason === 'failed' ? styles.failed : styles.forbidden]}
          accessibilityRole="alert"
        >
          <Text style={[styles.text, notice.reason === 'failed' ? styles.failedText : styles.forbiddenText]}>{t(notice.key)}</Text>
          {notice.reason === 'failed' ? (
            <TouchableOpacity onPress={() => onRetry(notice.source)} accessibilityRole="button" activeOpacity={0.7}>
              <Text style={styles.retry}>{t('staffAccounts.notice.retry')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: adminSpacing.xs, marginBottom: adminSpacing.sm },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
  },
  forbidden: { backgroundColor: adminColors.info.bg },
  failed: { backgroundColor: adminColors.danger.bg },
  text: { ...adminType.caption, flex: 1 },
  forbiddenText: { color: adminColors.info.text },
  failedText: { color: adminColors.danger.text },
  retry: { ...adminType.caption, fontWeight: '700', color: adminColors.brand },
});
