import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import { t } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState } from '../warehouse/shared/AsyncStates';
import { tm } from './AuditManagementFormat';
import { toHistoryRecord, trendText } from './auditScreensFormat';
import { useAuditList } from './useAuditsData';

// ─── Design Tokens ────────────────────────────────────────────────────────────
const PALETTE = {
  titleRust:  '#8E3314', // Terracotta/rust
  orange:     '#E85226', // Vibrant orange
  pageBg:     '#FAF8F5', // Warm light cream
  cardBg:     '#FFFFFF',
  ink:        '#1A1412',
  labelMuted: '#6D6761',
  timeline:   '#E5DFD5', // Vertical connecting line
  greenBg:    '#EAF2E1',
  greenText:  '#2A572D',
};

// ─── Types ────────────────────────────────────────────────────────────────────
export interface AuditHistoryRecord {
  id: string;
  date: string;
  type: string;
  auditor: string;
  title: string;
  violations: string;
}

export interface FarmerAuditHistoryScreenProps {
  /** The farmer's API id; the history is fetched for it unless `records` is passed. */
  farmerId?: string | undefined;
  farmerName?: string | undefined;
  farmId?: string | undefined;
  zone?: string | undefined;
  /** Override: when given, nothing is fetched and these rows are drawn as-is. */
  records?: AuditHistoryRecord[] | undefined;
  onBack: () => void;
  onSelectAuditRecord?: (record: AuditHistoryRecord) => void;
}

// ─── Icons ────────────────────────────────────────────────────────────────────
function BackChevronIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 19l-7-7 7-7"
        stroke="#1A1412"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckmarkWhiteIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 13l4 4L19 7"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TrendingUpIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 6l-9.5 9.5-5-5L1 18"
        stroke={PALETTE.greenText}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M17 6h6v6"
        stroke={PALETTE.greenText}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────
export function FarmerAuditHistoryScreen({
  farmerId,
  farmerName,
  farmId,
  records: propsRecords,
  onBack,
  onSelectAuditRecord,
}: FarmerAuditHistoryScreenProps) {
  // History = this farmer's COMPLETED audits, newest first. Nothing is fetched without a
  // farmer id, or when the parent supplied its own rows.
  const list = useAuditList(
    { farmerId, status: ['COMPLETED'], sort: '-scheduledFor', limit: 50 },
    { enabled: farmerId !== undefined && farmerId !== '' && propsRecords === undefined },
  );
  const liveRecords = useMemo(() => list.items.map(toHistoryRecord), [list.items]);
  const records = propsRecords ?? liveRecords;
  const trend = propsRecords === undefined ? trendText(list.items) : null;
  const count = records.length;
  const subtitle = tm('admin.audits.management.histScreen.subtitle', {
    farmer: farmerName ?? list.items[0]?.farmerName ?? ADMIN_NO_VALUE,
    farmId: farmId ?? list.items[0]?.tohfaFarmerId ?? ADMIN_NO_VALUE,
    count,
  });
  const loading = propsRecords === undefined && list.isLoading;

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={PALETTE.pageBg} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Navigation Back Button */}
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          activeOpacity={0.7}
          accessibilityLabel="Go back"
        >
          <BackChevronIcon />
        </TouchableOpacity>

        {/* Title */}
        <Text style={styles.pageTitle}>Audit History</Text>
        <Text style={styles.pageSubtitle}>{subtitle}</Text>

        {/* Timeline List */}
        {loading ? <ActivityIndicator color={PALETTE.orange} accessibilityLabel={t('async.loading')} /> : null}
        {!loading && records.length === 0 ? (
          <AdminEmptyState
            variant="compact"
            title={tm('admin.audits.management.histScreen.emptyTitle')}
            subtitle={tm('admin.audits.management.histScreen.emptyMessage')}
          />
        ) : null}
        <View style={styles.timelineContainer}>
          {records.map((item, index) => {
            const isLast = index === records.length - 1;
            const meta = tm('admin.audits.management.histScreen.meta', { date: item.date, auditor: item.auditor });

            return (
              <TouchableOpacity
                key={item.id}
                style={styles.timelineItem}
                onPress={() => onSelectAuditRecord?.(item)}
                activeOpacity={onSelectAuditRecord ? 0.75 : 1}
              >
                {/* Timeline Column */}
                <View style={styles.timelineCol}>
                  <View style={styles.badge}>
                    <CheckmarkWhiteIcon />
                  </View>
                  {!isLast && <View style={styles.line} />}
                </View>

                {/* Content Column */}
                <View style={[styles.contentCol, !isLast && styles.contentColSpacing]}>
                  <Text style={styles.itemMeta}>{meta}</Text>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemViolations}>{item.violations}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Improvement Trend Banner */}
        {trend !== null ? (
          <View style={styles.trendBanner}>
            <View style={styles.trendIconWrap}>
              <TrendingUpIcon />
            </View>
            <Text style={styles.trendText}>{trend}</Text>
          </View>
        ) : null}

        <View style={{ height: 48 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PALETTE.pageBg,
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },

  // Back Button
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: PALETTE.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#ECE8E1',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
    marginBottom: 14,
  },
  // Header Titles
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: PALETTE.titleRust,
    marginTop: 18,
    marginBottom: 4,
    letterSpacing: -0.2,
  },
  pageSubtitle: {
    fontSize: 13,
    color: PALETTE.labelMuted,
    marginBottom: 28,
    lineHeight: 18,
  },

  // Timeline
  timelineContainer: {
    paddingLeft: 4,
    marginBottom: 24,
  },
  timelineItem: {
    flexDirection: 'row',
  },
  timelineCol: {
    alignItems: 'center',
    width: 28,
    marginRight: 14,
  },
  badge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: PALETTE.orange,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  line: {
    width: 2,
    flex: 1,
    backgroundColor: PALETTE.timeline,
    marginVertical: 4,
  },
  contentCol: {
    flex: 1,
    paddingTop: 2,
  },
  contentColSpacing: {
    paddingBottom: 28,
  },
  itemMeta: {
    fontSize: 12,
    color: PALETTE.labelMuted,
    marginBottom: 3,
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: PALETTE.ink,
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  itemViolations: {
    fontSize: 12.5,
    color: PALETTE.labelMuted,
  },

  // Trend Banner
  trendBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PALETTE.greenBg,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  trendIconWrap: {
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trendText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: PALETTE.greenText,
    fontWeight: '500',
  },
});
