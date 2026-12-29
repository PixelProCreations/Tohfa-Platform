import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon, ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { getComplianceTiersReport } from '../../api/reports';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

const P = {
  bg: '#FAF8F5',
  cardBg: '#FFFFFF',
  cardBorder: '#F2ECE4',
  ink: '#1A1412',
  titleBrown: '#662208',
  subtitle: '#827871',
  textSecondary: '#6B6560',
  tierGreenDot: '#1B5E20',
  tierBlueDot: '#0D47A1',
  tierAmberDot: '#8D4F00',
  tierRedDot: '#D32F2F',
  greenBadgeBg: '#E8F5E9',
  greenBadgeText: '#2E7D32',
  redBadgeBg: '#FFEBEE',
  redBadgeText: '#D32F2F',
};

const TIER_DOT: Record<string, string> = {
  EXCELLENT: P.tierGreenDot,
  GOOD: P.tierBlueDot,
  MODERATE: P.tierAmberDot,
  POOR: P.tierRedDot,
};

interface Props {
  can?: Can | undefined;
  onBack: () => void;
}

/** "42.50" -> "42.5", "88.00" -> "88". Text only: a score is never recalculated here. */
const scoreText = (score: string): string => (score.includes('.') ? score.replace(/\.?0+$/, '') : score);

function bandText(tier: { minScore: string; maxScore: string | null }): string {
  const min = scoreText(tier.minScore);
  return tier.maxScore === null
    ? t('moduleWiring.tiers.from', { min })
    : t('moduleWiring.tiers.range', { min, max: scoreText(tier.maxScore) });
}

const denyAll: Can = () => false;

export const AdminComplianceTiersScreen: React.FC<Props> = ({ can = denyAll, onBack }) => {
  const allowed = can('farmer.profile.view_all');
  const query = useAdminQuery(
    adminKeys.scoped('reports', undefined, { resource: 'complianceTiers' }),
    (signal) => getComplianceTiersReport(signal),
    { enabled: allowed },
  );
  const report = query.data;
  // Best tier first, as the cards are drawn; the server sends the bands lowest first.
  const tiers = [...(report?.tiers ?? [])].reverse();

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.bg} />

      {/* Header with Back button */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
            <Path
              d="M15 19L8 12L15 5"
              stroke="#2B2523"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
      >
        {/* Title & Subtitle */}
        <Text style={styles.title}>Compliance Tiers</Text>
        <Text style={styles.subtitle}>
          {report === undefined
            ? t('moduleWiring.tiers.classifiedNone')
            : t('moduleWiring.tiers.classified', { total: String(report.totalFarmers), unrated: String(report.unratedCount) })}
        </Text>

        {/* One card per configured band */}
        <View style={styles.tiersList}>
          {allowed && query.isError ? <AdminErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
          {allowed && query.isPending ? <AdminLoadingState variant="list" screenName="compliance-tiers" /> : null}
          {!allowed ? <Text style={styles.tierSub}>{ADMIN_NO_VALUE}</Text> : null}
          {tiers.map((tier) => (
            <View key={tier.tierCode} style={styles.tierCard}>
              <View style={[styles.tierDotSquare, { backgroundColor: TIER_DOT[tier.tierCode] ?? P.subtitle }]} />
              <View style={styles.tierInfo}>
                <Text style={styles.tierTitle}>{tier.label}</Text>
                <Text style={styles.tierSub}>{bandText(tier)}</Text>
              </View>
              <View style={styles.tierStats}>
                <Text style={styles.tierCount}>{String(tier.farmerCount)}</Text>
                <Text style={styles.tierPct}>
                  {report !== undefined && report.totalFarmers > 0
                    ? `${Math.round((tier.farmerCount * 100) / report.totalFarmers)}%`
                    : ADMIN_NO_VALUE}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Section Heading */}
        <Text style={styles.sectionHeading}>Quarterly audit compliance</Text>

        {/* 2 Metric Cards */}
        <View style={styles.metricsRow}>
          {/* Card 1: Audited This Quarter */}
          <View style={styles.metricCard}>
            <View style={[styles.metricIconBox, { backgroundColor: P.greenBadgeBg }]}>
              <Icon name="check" size={18} color={P.greenBadgeText} />
            </View>
            <Text style={styles.metricValue}>{ADMIN_NO_VALUE}</Text>
            <Text style={styles.metricLabel}>Audited This Quarter</Text>
          </View>

          {/* Card 2: Overdue Audits */}
          <View style={styles.metricCard}>
            <View style={[styles.metricIconBox, { backgroundColor: P.redBadgeBg }]}>
              <Icon name="shield" size={18} color={P.redBadgeText} />
            </View>
            <Text style={styles.metricValue}>{ADMIN_NO_VALUE}</Text>
            <Text style={styles.metricLabel}>Overdue Audits</Text>
          </View>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: P.bg,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 6,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#EFE7DE',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
    cursor: 'pointer' as any,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: P.titleBrown,
    marginBottom: 4,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: P.subtitle,
    marginBottom: 20,
  },
  tiersList: {
    gap: 12,
    marginBottom: 24,
  },
  tierCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.cardBorder,
    paddingHorizontal: 16,
    paddingVertical: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 2,
  },
  tierDotSquare: {
    width: 18,
    height: 18,
    borderRadius: 5,
    marginRight: 14,
  },
  tierInfo: {
    flex: 1,
  },
  tierTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: P.ink,
    marginBottom: 3,
  },
  tierSub: {
    fontSize: 12,
    color: P.subtitle,
  },
  tierStats: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  tierCount: {
    fontSize: 16,
    fontWeight: '800',
    color: P.ink,
  },
  tierPct: {
    fontSize: 12,
    color: P.subtitle,
    marginTop: 2,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: P.titleBrown,
    marginBottom: 14,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  metricCard: {
    flex: 1,
    backgroundColor: P.cardBg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.cardBorder,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 2,
  },
  metricIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  metricValue: {
    fontSize: 24,
    fontWeight: '800',
    color: P.ink,
    marginBottom: 4,
  },
  metricLabel: {
    fontSize: 12,
    color: P.subtitle,
    fontWeight: '500',
  },
});
