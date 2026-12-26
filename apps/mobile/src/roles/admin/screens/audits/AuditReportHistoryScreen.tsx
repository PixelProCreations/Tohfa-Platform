/**
 * Report History. docs/openapi.yaml has no endpoint that lists generated audit
 * reports (each is produced from its audit on request), so this screen says so
 * instead of drawing rows, a search or filters over nothing.
 */
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { BackArrowIcon } from '../../components/AdminIcons';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState } from '../warehouse/shared/AsyncStates';

export interface AuditReportHistoryScreenProps {
  /** Kept for the flow's call shape: there is nothing here to gate. */
  can?: Can | undefined;
  onBack: () => void;
}

export function AuditReportHistoryScreen({ onBack }: AuditReportHistoryScreenProps): React.JSX.Element {
  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('auditFlow.back')}>
          <BackArrowIcon size={adminSpacing.xl} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>
          {t('auditFlow.reportHistory.title')}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <AdminEmptyState title={t('auditFlow.reportHistory.empty')} subtitle={t('auditFlow.reportHistory.emptyBody')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: adminColors.brand, padding: adminSpacing.md },
  back: { padding: adminSpacing.xsSm, marginRight: adminSpacing.sm },
  title: { ...adminType.title, color: adminColors.onBrand, flex: 1 },
  content: { padding: adminSpacing.md },
});
