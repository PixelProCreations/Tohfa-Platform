/**
 * One payout, read only: what GET /admin/payouts/{id} holds, whatever its
 * status. Opened from the batch list and the transactions list. The API sends
 * no UTR and no bank reconciliation, so those rows are the dash. Approving,
 * creating and marking paid are not offered here.
 */
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';

import { usePayoutDetail, type PayoutDetailDto } from '../../api/payoutTransactions';
import { t, type TranslationKey } from '../../i18n';
import { formatKg, parseKgToGrams } from '../../money/quantity';
import { adminColors, adminShadow, adminSpacing } from '../../theme';
import { formatAdminDate } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { moneyText } from '../dashboard/saOverviewFormat';
import { AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { WalletScreen } from '../warehouse/wallet-cashtopup/WalletParts';

function BuildingBankIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 21h18M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M12 3l9 7H3l9-7z" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CoinsStackIcon({ size = 20, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Ellipse cx="12" cy="6" rx="8" ry="3" stroke={color} strokeWidth="1.9" />
      <Path d="M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6" stroke={color} strokeWidth="1.9" />
      <Path d="M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" stroke={color} strokeWidth="1.9" />
    </Svg>
  );
}

const STATUS_KEY: Record<PayoutDetailDto['status'], TranslationKey> = {
  REQUESTED: 'moduleWiring.payout.status.REQUESTED',
  PENDING_APPROVAL: 'moduleWiring.payout.status.PENDING_APPROVAL',
  APPROVED: 'moduleWiring.payout.status.APPROVED',
  PROCESSING: 'moduleWiring.payout.status.PROCESSING',
  PAID: 'moduleWiring.payout.status.PAID',
  FAILED: 'moduleWiring.payout.status.FAILED',
  REVERSED: 'moduleWiring.payout.status.REVERSED',
  REJECTED: 'moduleWiring.payout.status.REJECTED',
};

const EVENT_KEY: Readonly<Record<string, TranslationKey>> = {
  'payout.farmer.initiate': 'moduleWiring.payout.event.requested',
  'payout.approve_above_10k': 'moduleWiring.payout.event.approved',
  'payout.reject': 'moduleWiring.payout.event.rejected',
  'payout.mark_paid': 'moduleWiring.payout.event.paid',
  'payout.intimate': 'moduleWiring.payout.event.intimated',
  'payout.settlement_poll': 'moduleWiring.payout.event.settlement',
};

const orDash = (value: string | null | undefined): string => (value ? value : ADMIN_NO_VALUE);
const when = (iso: string): string => formatAdminDate(iso, new Date()) || ADMIN_NO_VALUE;

function quantityText(kg: string | null): string {
  const grams = kg === null ? null : parseKgToGrams(kg);
  return grams === null ? ADMIN_NO_VALUE : formatKg(grams);
}

function gradeText(grade: string | null): string {
  const digits = (grade ?? '').replace(/\D/g, '');
  return digits === '' ? ADMIN_NO_VALUE : t('saApprovals.listing.grade', { value: digits });
}

function Card({ title, rows }: { title: string; rows: readonly (readonly [string, string])[] }) {
  return (
    <View style={styles.detailCard}>
      <View style={styles.detailSectionHeaderRow}>
        <CoinsStackIcon size={18} color={adminColors.brand} />
        <Text style={styles.detailSectionTitle}>{title}</Text>
      </View>
      {rows.map(([label, value], index) => (
        <View key={label} style={[styles.detailRow, index === rows.length - 1 && styles.lastRow]}>
          <Text style={styles.detailLabel}>{label}</Text>
          <Text style={index === rows.length - 1 ? styles.detailValueBold : styles.detailValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

export interface PayoutDetailScreenProps {
  payoutId: string;
  onBack: () => void;
}

export function PayoutDetailScreen({ payoutId, onBack }: PayoutDetailScreenProps) {
  const query = usePayoutDetail(payoutId);
  const payout = query.data;
  return (
    <WalletScreen title={t('moduleWiring.payout.title')} subtitle={t('moduleWiring.payout.subtitle')} onBack={onBack}>
      {payout !== undefined ? (
        <PayoutBody payout={payout} />
      ) : query.isError ? (
        <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <AdminLoadingState variant="detail" screenName="payout-detail" />
      )}
    </WalletScreen>
  );
}

function PayoutBody({ payout }: { payout: PayoutDetailDto }) {
  const events = payout.auditTrail ?? [];
  const statusKey: TranslationKey | undefined = STATUS_KEY[payout.status];
  return (
    <ScrollView contentContainerStyle={styles.detailScroll} showsVerticalScrollIndicator={false}>
      <View style={styles.transStatusBox}>
        <View style={styles.transStatusIconWrap}>
          <BuildingBankIcon size={24} color={adminColors.brand} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.transStatusHead}>{t('moduleWiring.payout.statusHead')}</Text>
          <Text style={styles.transStatusSub}>{statusKey ? t(statusKey) : ADMIN_NO_VALUE}</Text>
          {payout.rejectionReason ? (
            <Text style={styles.transStatusSub}>{t('moduleWiring.payout.reason', { reason: payout.rejectionReason })}</Text>
          ) : null}
          {payout.failureReason ? (
            <Text style={styles.transStatusSub}>{t('moduleWiring.payout.failureReason', { reason: payout.failureReason })}</Text>
          ) : null}
        </View>
      </View>

      <Card
        title={t('moduleWiring.payout.details')}
        rows={[
          [t('moduleWiring.payout.ref'), orDash(payout.payoutNumber)],
          [t('moduleWiring.payout.farmer'), orDash(payout.farmerName)],
          [t('moduleWiring.payout.farmerCode'), orDash(payout.farmerCode)],
          [t('moduleWiring.payout.account'), orDash(payout.verifiedPayoutAccount)],
          [t('moduleWiring.payout.requestedOn'), when(payout.requestedAt)],
          [t('moduleWiring.payout.requestedBy'), orDash(payout.requestedBy)],
          [t('moduleWiring.payout.approver'), orDash(payout.approver)],
          [t('moduleWiring.payout.utr'), ADMIN_NO_VALUE],
          [t('moduleWiring.payout.reconciliation'), ADMIN_NO_VALUE],
          [t('moduleWiring.payout.amount'), moneyText(payout.amount)],
        ]}
      />

      {(payout.items ?? []).map((item) => (
        <Card
          key={item.id}
          title={t('moduleWiring.payout.item')}
          rows={[
            [t('moduleWiring.payout.order'), orDash(item.purchaseOrderNumber)],
            [t('moduleWiring.payout.receipt'), orDash(item.goodsReceiptNumber)],
            [t('moduleWiring.payout.produce'), orDash(item.produce)],
            [t('moduleWiring.payout.grade'), gradeText(item.acceptedGrade)],
            [t('moduleWiring.payout.quantity'), quantityText(item.acceptedQuantity)],
            [t('moduleWiring.payout.unitPrice'), moneyText(item.unitPrice)],
            // The server computes a value of 0 when no accepted quantity is recorded: not a real value.
            [t('moduleWiring.payout.purchaseValue'), item.acceptedQuantity === null ? ADMIN_NO_VALUE : moneyText(item.purchaseValue)],
            [t('moduleWiring.payout.lineAmount'), moneyText(item.amount)],
          ]}
        />
      ))}

      <View style={styles.timelineCard}>
        <Text style={[styles.detailSectionTitle, styles.detailSectionHeaderRow]}>{t('moduleWiring.payout.timeline')}</Text>
        {events.length === 0 ? <Text style={styles.timelineText}>{t('moduleWiring.payout.noTimeline')}</Text> : null}
        {events.map((event) => {
          const key = EVENT_KEY[event.actionCode];
          return (
            <View key={event.id} style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              <View style={styles.timelineContent}>
                <Text style={styles.timelineDate}>
                  {t('moduleWiring.payout.eventBy', { when: when(event.createdAt), who: orDash(event.actorName) })}
                </Text>
                <Text style={styles.timelineText}>{key ? t(key) : event.actionCode}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  lastRow: { borderBottomWidth: 0 },
  detailScroll: {
    padding: adminSpacing.lg,
    paddingBottom: adminSpacing.xxxl,
    gap: adminSpacing.md,
  },
  detailCard: {
    backgroundColor: adminColors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    ...adminShadow.sm,
  },
  detailSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: adminSpacing.sm,
  },
  detailSectionTitle: {
    color: adminColors.brandDeep,
    fontSize: 15,
    fontWeight: '700',
    includeFontPadding: false,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  detailLabel: {
    color: adminColors.muted,
    fontSize: 12,
    includeFontPadding: false,
  },
  detailValueBold: {
    color: adminColors.ink,
    fontSize: 13,
    fontWeight: '700',
    includeFontPadding: false,
  },
  transStatusBox: {
    backgroundColor: adminColors.brandTint,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  transStatusIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transStatusHead: {
    color: adminColors.brandDeep,
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
  },
  transStatusSub: {
    color: adminColors.ink,
    fontSize: 11,
    marginTop: 2,
    includeFontPadding: false,
  },
  detailValue: {
    color: adminColors.ink,
    fontSize: 12,
    fontWeight: '600',
    includeFontPadding: false,
  },
  timelineCard: {
    backgroundColor: adminColors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    ...adminShadow.sm,
  },
  timelineItem: {
    borderLeftWidth: 2,
    borderLeftColor: adminColors.border,
    paddingLeft: 14,
    paddingBottom: 16,
    position: 'relative',
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: adminColors.brand,
    position: 'absolute',
    left: -6,
    top: 2,
  },
  timelineContent: {
    gap: 2,
  },
  timelineDate: {
    color: adminColors.brandDeep,
    fontSize: 11,
    fontWeight: '700',
    includeFontPadding: false,
  },
  timelineText: {
    color: adminColors.ink,
    fontSize: 12,
    includeFontPadding: false,
  },
});
