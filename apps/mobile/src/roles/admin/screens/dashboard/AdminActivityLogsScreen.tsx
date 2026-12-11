import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import {
  ADMIN_PALETTE,
  AdminBackChevronIcon,
} from './CreateAdminAccountScreen';
import { t } from '../../i18n';
import { adminColors, adminSpacing, adminType } from '../../theme';
import { AdminEmptyState, AdminErrorState } from '../warehouse/shared/AsyncStates';
import { useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { listAuditLog, type AuditLogEntryDto } from '../../api/auditLog';
import type { Can } from '../../permissions/can';
import { activityGate, auditLogParams } from './admin-accounts/adminAccountsFlowModel';

export interface AdminActivityEntry {
  id: string;
  adminName: string;
  adminRole: string;
  actionTitle: string;
  timestamp: string;
  ipAddress: string;
  device: string;
  category: 'AUTH' | 'KYC' | 'CONFIG' | 'PAYOUT' | 'WAREHOUSE' | 'SALES' | 'LISTING' | 'CUSTOMER' | 'PRODUCE';
  details: string;
}

const ACTIVITY_MODULE = 'auditLog';

type ActivityCategory = AdminActivityEntry['category'];

/**
 * The audit log has no "category" column; derive one from the entity type and
 * the action so the existing pills keep working. Anything unrecognised is AUTH
 * only for auth-ish rows, otherwise CONFIG (the catch-all for admin changes).
 */
function categoryFor(entry: AuditLogEntryDto): ActivityCategory {
  const key = `${entry.entityType} ${entry.action}`.toLowerCase();
  if (/order|sale|cart|invoice|billing/.test(key)) return 'SALES';
  if (/listing|counter.?offer|pricing|fair.?price|retail.?price/.test(key)) return 'LISTING';
  if (/customer/.test(key)) return 'CUSTOMER';
  if (/crop|pest|treatment|diary|harvest/.test(key)) return 'PRODUCE';
  if (/payout|wallet|settlement|payment|finance/.test(key)) return 'PAYOUT';
  if (/farmer|certification|kyc|application/.test(key)) return 'KYC';
  if (/warehouse|stock|inventory|dispatch|grn|goods/.test(key)) return 'WAREHOUSE';
  if (/auth|login|user|oauth|role|session|otp/.test(key)) return 'AUTH';
  return 'CONFIG';
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function humanize(code: string): string {
  const text = code.replace(/[._-]+/g, ' ').trim();
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : code;
}

/** AuditLogEntryDto (docs/openapi.yaml AuditLogEntry) → the card's view model. */
function toActivityEntry(entry: AuditLogEntryDto): AdminActivityEntry {
  const target = entry.entityId ? `${entry.entityType} ${entry.entityId}` : entry.entityType;
  const changed = entry.changedFields && entry.changedFields.length > 0 ? ` Changed: ${entry.changedFields.join(', ')}.` : '';
  const outcome = entry.outcome === 'ALLOWED' ? '' : ` (${entry.outcome})`;
  // The API returns the actor id, not a display name; show the actor kind for
  // system/job rows and a short id for people.
  const adminName =
    entry.actorType === 'USER' && entry.actorId ? entry.actorId.slice(0, 8) : humanize(entry.actorType.toLowerCase());
  return {
    id: entry.id,
    adminName,
    adminRole: entry.actorRole ?? entry.actorType,
    actionTitle: `${humanize(entry.action)}${outcome}`,
    timestamp: formatTimestamp(entry.at),
    ipAddress: entry.ip ?? '—',
    device: '',
    category: categoryFor(entry),
    details: `${target}.${changed}`,
  };
}

export interface AdminActivityLogsScreenProps {
  /** GET /admin/audit-log needs auditlog.view (BR-35); without it nothing is requested. */
  can: Can;
  /** When set, the feed is the server's `actorId` filter for this admin, not every row. */
  adminId?: string | undefined;
  onBack?: (() => void) | undefined;
}

export function AdminActivityLogsScreen({ can, adminId, onBack }: AdminActivityLogsScreenProps) {
  const gate = activityGate(can);
  const params = auditLogParams(adminId);
  const [selectedCat, setSelectedCat] = useState<string>('ALL');

  const categories = ['ALL', 'SALES', 'LISTING', 'CUSTOMER', 'PRODUCE', 'PAYOUT', 'KYC', 'CONFIG', 'WAREHOUSE', 'AUTH'];

  const query = useAdminQuery(
    adminKeys.scoped(ACTIVITY_MODULE, undefined, { limit: params.limit, actorId: params.actorId ?? null }),
    (signal) => listAuditLog(params, signal),
    { enabled: gate.available },
  );

  const logs = useMemo(() => (query.data?.items ?? []).map(toActivityEntry), [query.data]);

  const filteredLogs = logs.filter(
    (l) => selectedCat === 'ALL' || l.category === selectedCat
  );

  const getCategoryColor = (cat: string) => {
    switch (cat) {
      case 'SALES':
        return { bg: '#DBEAFE', text: '#1E40AF' };
      case 'LISTING':
        return { bg: '#D1FAE5', text: '#065F46' };
      case 'CUSTOMER':
        return { bg: '#EDE9FE', text: '#6D28D9' };
      case 'PRODUCE':
        return { bg: '#CCFBF1', text: '#0F766E' };
      case 'PAYOUT':
        return { bg: '#FEF3C7', text: '#B45309' };
      case 'KYC':
        return { bg: '#DCFCE7', text: '#15803D' };
      case 'CONFIG':
        return { bg: '#FFF1EB', text: '#F0562A' };
      case 'WAREHOUSE':
        return { bg: '#EBF3FA', text: '#1D6399' };
      case 'AUTH':
        return { bg: '#FDEEE9', text: '#943818' };
      default:
        return { bg: '#F5F1EB', text: '#786F68' };
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={ADMIN_PALETTE.pageBg} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <AdminBackChevronIcon />
        </TouchableOpacity>
      </View>

      {/* Title */}
      <View style={styles.titleBlock}>
        <Text style={styles.screenTitle}>Admin Activity Audit</Text>
        <Text style={styles.screenSubtitle}>
          Immutable administrative activity log with IP & device authentication trail
        </Text>
      </View>

      {adminId !== undefined ? (
        <Text style={styles.filteredTo}>{t('adminAccounts.activity.filteredTo', { id: adminId.slice(0, 8) })}</Text>
      ) : null}

      {/* Category Pills */}
      <View style={styles.catWrapper}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={categories}
          keyExtractor={(c) => c}
          contentContainerStyle={styles.catList}
          renderItem={({ item }) => {
            const isSel = selectedCat === item;
            return (
              <TouchableOpacity
                style={[styles.catPill, isSel && styles.catPillActive]}
                onPress={() => setSelectedCat(item)}
                activeOpacity={0.7}
              >
                <Text style={[styles.catPillText, isSel && styles.catPillTextActive]}>
                  {item}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {/* Logs Feed */}
      {!gate.available ? (
        <AdminEmptyState
          variant="screen"
          title={t('adminAccounts.activity.unavailable.title')}
          subtitle={t('adminAccounts.activity.unavailable.message')}
        />
      ) : query.isLoading ? (
        <View style={styles.stateWrap}>
          <ActivityIndicator size="large" color={ADMIN_PALETTE.primaryOrange} />
        </View>
      ) : query.isError ? (
        <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
      <FlatList
        data={filteredLogs}
        ListEmptyComponent={<AdminEmptyState variant="screen" title={t('adminActivityLogs.empty.title')} subtitle={t('adminActivityLogs.empty.message')} />}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.logListContent}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => {
          const catMeta = getCategoryColor(item.category);

          return (
            <View style={styles.logCard}>
              <View style={styles.logCardHeader}>
                <View style={[styles.catBadge, { backgroundColor: catMeta.bg }]}>
                  <Text style={[styles.catBadgeText, { color: catMeta.text }]}>
                    {item.category}
                  </Text>
                </View>

                <Text style={styles.logTime}>{item.timestamp}</Text>
              </View>

              <Text style={styles.actionTitle}>{item.actionTitle}</Text>
              <Text style={styles.actionDetails}>{item.details}</Text>

              <View style={styles.logCardFooter}>
                <Text style={styles.actorName}>
                  By <Text style={{ fontWeight: '700', color: ADMIN_PALETTE.textPrimary }}>{item.adminName} ({item.adminRole})</Text>
                </Text>
                <Text style={styles.ipText}>{item.ipAddress}</Text>
              </View>
            </View>
          );
        }}
        ListFooterComponent={<View style={{ height: 110 }} />}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
      />
      )}
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  filteredTo: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    paddingHorizontal: adminSpacing.lg,
    marginBottom: adminSpacing.sm,
  },
  safeArea: {
    flex: 1,
    backgroundColor: ADMIN_PALETTE.pageBg,
  },
  stateWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    marginBottom: 12,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: ADMIN_PALETTE.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  titleBlock: {
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: ADMIN_PALETTE.textHeading,
    letterSpacing: -0.3,
    marginBottom: 4,
  },
  screenSubtitle: {
    fontSize: 13,
    color: ADMIN_PALETTE.textSecondary,
    lineHeight: 18,
  },
  catWrapper: {
    marginBottom: 14,
  },
  catList: {
    paddingHorizontal: 16,
    gap: 8,
  },
  catPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: ADMIN_PALETTE.cardBg,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
  },
  catPillActive: {
    backgroundColor: ADMIN_PALETTE.primaryOrange,
    borderColor: ADMIN_PALETTE.primaryOrange,
  },
  catPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: ADMIN_PALETTE.textSecondary,
  },
  catPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  logListContent: {
    paddingHorizontal: 16,
    gap: 12,
    paddingBottom: 40,
  },
  logCard: {
    backgroundColor: ADMIN_PALETTE.cardBg,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: ADMIN_PALETTE.borderSoft,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  logCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  catBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  logTime: {
    fontSize: 11.5,
    color: ADMIN_PALETTE.textMuted,
  },
  actionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: ADMIN_PALETTE.textPrimary,
    marginBottom: 4,
  },
  actionDetails: {
    fontSize: 12.5,
    color: ADMIN_PALETTE.textSecondary,
    lineHeight: 17,
    marginBottom: 10,
  },
  logCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: ADMIN_PALETTE.pageBg,
  },
  actorName: {
    fontSize: 11.5,
    color: ADMIN_PALETTE.textSecondary,
  },
  ipText: {
    fontSize: 11,
    color: ADMIN_PALETTE.textMuted,
    fontFamily: 'monospace',
  },
});
