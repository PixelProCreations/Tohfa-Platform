import React from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';

import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { useAdminQuery } from '../../api/hooks';
import { getPestIncident } from '../../api/pestIncidents';
import { adminKeys } from '../../api/queryKeys';
import { t } from '../../i18n';
import { formatAdminDate, formatAdminDay } from '../../utils/datetime';
import { PEST_SEVERITY_LABEL, PEST_STATUS_LABEL, type IncidentItem } from './FarmerPestIncidentsScreen';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import {
  BackArrowIcon,
  LockIcon,
} from './inputsIcons';

export interface PestIncidentDetailScreenProps {
  incident: IncidentItem;
  onBack: () => void;
}

/** One reported incident: the list row at once, then GET /admin/pest-incidents/{id} for its treatments. */
export function PestIncidentDetailScreen({ incident: row, onBack }: PestIncidentDetailScreenProps): React.JSX.Element {
  const query = useAdminQuery(
    adminKeys.scoped('pestIncidents', undefined, { resource: 'detail', id: row.id }),
    (signal) => getPestIncident(row.id, signal),
  );
  const incident = query.data ?? row;
  const treatmentLogs = query.data?.treatmentLogs;
  const crop = incident.cropLabel ?? ADMIN_NO_VALUE;
  const reported = formatAdminDay(incident.detectedOn) || ADMIN_NO_VALUE;
  const pest = incident.scientificName ? `${incident.pestName} (${incident.scientificName})` : incident.pestName;
  const history = [
    { date: incident.createdAt, note: t('moduleWiring.pest.historyReported') },
    ...(incident.reviewedAt ? [{ date: incident.reviewedAt, note: t('moduleWiring.pest.historyReviewed') }] : []),
    ...(incident.resolvedAt ? [{ date: incident.resolvedAt, note: t('moduleWiring.pest.historyResolved') }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityLabel="Go back"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{incident.farmerName}</Text>
        </View>

        <Text style={styles.headerSubtitle}>
          {incident.tohfaFarmerId} · {crop}
        </Text>
      </View>

      {/* Scroll Container */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* 1 · Report information */}
        <Text style={styles.sectionHeading}>1 · Report information</Text>
        <View style={styles.card}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Incident</Text>
            <Text style={styles.tableValueBold}>{incident.pestName}</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Reported</Text>
            <Text style={styles.tableValueBold}>{reported}</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Farmer and farm</Text>
            <Text style={styles.tableValueBold}>
              {incident.farmerName} · {incident.farmName}
            </Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Crop and field</Text>
            <Text style={styles.tableValueBold}>{crop} · {incident.plotName}</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Growth stage</Text>
            <Text style={styles.tableValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Farmer's description</Text>
            <Text style={styles.tableValueBold}>{incident.notes ?? ADMIN_NO_VALUE}</Text>
          </View>

          <View style={[styles.tableRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.tableLabel}>Photos</Text>
            <Text style={styles.tableValueBold}>{incident.photoUploadId ? t('moduleWiring.pest.onePhoto') : ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* 2 · Identification */}
        <Text style={styles.sectionHeading}>2 · Identification</Text>
        <View style={styles.card}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Pest or disease</Text>
            <Text style={styles.tableValueBold}>{pest}</Text>
          </View>

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Severity (as reported)</Text>
            <Text style={styles.tableValueBold}>{t(PEST_SEVERITY_LABEL[incident.severity])}</Text>
          </View>

          <View style={[styles.tableRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.tableLabel}>Identification notes</Text>
            <Text style={styles.tableValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* Drawn, disabled: reviewing an incident (PATCH /admin/pest-incidents/{id}) is not built here yet. */}
        <TouchableOpacity
          style={[styles.outlineActionBtn, styles.actionUnavailable]}
          disabled
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
        >
          <Text style={styles.outlineActionBtnText}>Link Pest / Disease</Text>
        </TouchableOpacity>

        {/* 3 · Treatment */}
        <Text style={styles.sectionHeading}>3 · Treatment</Text>
        <View style={styles.card}>
          <View style={styles.tableRowTreatment}>
            <Text style={styles.tableLabel}>{t('moduleWiring.pest.recommended')}</Text>
            <Text style={styles.tableValueBold}>{incident.adminRecommendedTreatment ?? ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* Drawn, disabled: reviewing an incident (PATCH /admin/pest-incidents/{id}) is not built here yet. */}
        <TouchableOpacity
          style={[styles.outlineActionBtn, styles.actionUnavailable]}
          disabled
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
        >
          <Text style={styles.outlineActionBtnText}>Link Treatment Guide</Text>
        </TouchableOpacity>

        <View style={styles.card}>
          <Text style={styles.followUpTitle}>Follow-up from the farmer</Text>
          {treatmentLogs === undefined || treatmentLogs.length === 0 ? (
            <Text style={styles.followUpText}>{treatmentLogs === undefined ? ADMIN_NO_VALUE : t('moduleWiring.pest.noFollowUp')}</Text>
          ) : (
            treatmentLogs.map((log) => (
              <Text key={log.id} style={styles.followUpText}>
                {formatAdminDay(log.appliedOn)} · {log.treatment}
              </Text>
            ))
          )}
        </View>

        {/* 4 · Resolution */}
        <Text style={styles.sectionHeading}>4 · Resolution</Text>
        <View style={styles.card}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Status</Text>
            <Text style={styles.tableValueBold}>{t(PEST_STATUS_LABEL[incident.status])}</Text>
          </View>

          <View style={[styles.tableRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.tableLabel}>Resolution notes</Text>
            <Text style={styles.tableValueBold}>{incident.adminReviewNote ?? ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* Drawn, disabled: reviewing an incident (PATCH /admin/pest-incidents/{id}) is not built here yet. */}
        <TouchableOpacity
          style={[styles.outlineActionBtn, styles.actionUnavailable]}
          disabled
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
        >
          <Text style={styles.outlineActionBtnText}>Record Admin Review Note</Text>
        </TouchableOpacity>


        {/* History */}
        <Text style={styles.sectionHeading}>History</Text>
        {history.map((hist) => (
          <View key={hist.note} style={[styles.card, { marginBottom: 12 }]}>
            <Text style={styles.historyMeta}>
              {formatAdminDate(hist.date, new Date())}
            </Text>
            <Text style={styles.historyNote}>{hist.note}</Text>
          </View>
        ))}

        {/* Append-only card */}
        <View style={styles.appendOnlyCard}>
          <LockIcon size={16} color={adminColors.muted} />
          <Text style={styles.appendOnlyText}>The history is append-only.</Text>
        </View>

        <View style={{ height: 40 }} />
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: Platform.OS === 'android' ? 6 : 8,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    paddingRight: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
    marginRight: 6,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  headerSubtitle: {
    ...adminType.caption,
    color: adminColors.onBrand,
    opacity: 0.95,
    marginTop: 6,
    paddingLeft: 34,
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginTop: 18,
    marginBottom: 8,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  tableRowTreatment: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
  },
  tableLabel: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    flex: 1,
  },
  tableValueBold: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    textAlign: 'right',
  },
  outlineActionBtn: {
    backgroundColor: adminColors.card,
    height: 48,
    borderRadius: adminRadius.md,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  outlineActionBtnText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  followUpTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: 4,
  },
  followUpText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  historyMeta: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: 4,
  },
  historyNote: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
  },
  appendOnlyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    gap: 8,
    marginTop: 4,
  },
  appendOnlyText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  actionUnavailable: {
    opacity: 0.5,
  },
});
