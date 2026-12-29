import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../shell/api/client';
import { getMyUpiPreference, listMyBankAccounts } from '../../api/payoutDestinations';
import { listMyPayouts, type FarmerPayout, type FarmerPayoutStatus } from '../../api/payouts';
import {
  formatMoneyAmount,
  getMyWalletTransactions,
  type WalletTransaction,
} from '../../api/wallet';
import { authPalette as P, typography } from '../../theme';

function ArrowBackIcon({ size = 20, color = P.twGray800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function BankColumnsIcon({ size = 20, color = P.twGreen700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 9.5L12 4l9 5.5v2H3v-2z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
      <Line x1="6" y1="11.5" x2="6" y2="18.5" stroke={color} strokeWidth="1.8" />
      <Line x1="10" y1="11.5" x2="10" y2="18.5" stroke={color} strokeWidth="1.8" />
      <Line x1="14" y1="11.5" x2="14" y2="18.5" stroke={color} strokeWidth="1.8" />
      <Line x1="18" y1="11.5" x2="18" y2="18.5" stroke={color} strokeWidth="1.8" />
      <Path d="M2 19h20v2H2v-2z" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

function QrCodeIcon({ size = 20, color = P.twAmber800 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="6" height="6" rx="1.5" stroke={color} strokeWidth="1.8" />
      <Rect x="14" y="4" width="6" height="6" rx="1.5" stroke={color} strokeWidth="1.8" />
      <Rect x="4" y="14" width="6" height="6" rx="1.5" stroke={color} strokeWidth="1.8" />
      <Circle cx="7" cy="7" r="1" fill={color} />
      <Circle cx="17" cy="7" r="1" fill={color} />
      <Circle cx="7" cy="17" r="1" fill={color} />
      <Path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" fill={color} />
    </Svg>
  );
}

export type PayoutStatus = 'Paid' | 'Processing' | 'Failed';

export interface PayoutRecord {
  id: string;
  title: string;
  method: string;
  date: string;
  refId: string;
  status: PayoutStatus;
  amount: string;
  requestedOn: string;
  source: string;
  /** The payout's own status as words; `status` only groups it under a tab. */
  statusLabel: string;
  /** Why it failed; null unless it failed (BR-356). */
  failureReason: string | null;
  /** Why an admin rejected it; null unless rejected. */
  rejectionReason: string | null;
}

/** Which tab a payout belongs to: money that did not arrive is under Failed. */
const TAB_OF_STATUS: Record<FarmerPayoutStatus, PayoutStatus> = {
  REQUESTED: 'Processing',
  PENDING_APPROVAL: 'Processing',
  APPROVED: 'Processing',
  PROCESSING: 'Processing',
  PAID: 'Paid',
  FAILED: 'Failed',
  REVERSED: 'Failed',
  REJECTED: 'Failed',
};

type FilterTab = 'All' | 'Paid' | 'Processing' | 'Failed';

function formatDateShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const time = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${formatDateShort(iso)}, ${time}`;
}

function toPayoutRecord(
  tx: WalletTransaction,
  bankLabel: string | null,
  upiLabel: string | null,
): PayoutRecord {
  const unsignedAmount = tx.amount.startsWith('-') ? tx.amount.slice(1) : tx.amount;
  const amount = formatMoneyAmount(unsignedAmount);
  const remarks = tx.remarks?.trim() ?? '';
  const fallbackTitle = bankLabel
    ? `Payout to ${bankLabel}`
    : t('farmer.payment.payoutHistory.titlePaid');

  return {
    id: tx.id,
    title: remarks || fallbackTitle,
    method: remarks || bankLabel || upiLabel || t('farmer.wallet.type.PAYOUT_DEBIT'),
    date: formatDateShort(tx.performedAt),
    refId: tx.refId ?? tx.id.slice(0, 8),
    status: 'Paid',
    amount,
    requestedOn: formatDateTime(tx.performedAt),
    source: t('farmer.payment.payoutHistory.sourceWallet'),
    statusLabel: t('farmer.payment.payout.status.PAID'),
    failureReason: null,
    rejectionReason: null,
  };
}

function fromPayout(p: FarmerPayout): PayoutRecord {
  return {
    id: p.id,
    title: t('farmer.payment.payout.title', { number: p.payoutNumber }),
    method: p.accountLast4 ? t('farmer.payment.payout.account', { last4: p.accountLast4 }) : (p.mode ?? '—'),
    date: formatDateShort(p.paidAt ?? p.requestedAt),
    refId: p.bankReference ?? p.payoutNumber,
    status: TAB_OF_STATUS[p.status],
    amount: formatMoneyAmount(p.amount),
    requestedOn: formatDateTime(p.requestedAt),
    source: t('farmer.payment.payout.source'),
    statusLabel: t(`farmer.payment.payout.status.${p.status}`),
    failureReason: p.failureReason,
    rejectionReason: p.rejectionReason,
  };
}

export interface PayoutHistoryScreenProps {
  onBack?: () => void;
  onNavigateToDetail?: (payout: PayoutRecord) => void;
}

export function PayoutHistoryScreen({
  onBack,
  onNavigateToDetail,
}: PayoutHistoryScreenProps): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<FilterTab>('All');
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadPayouts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [payoutRes, txnRes, bankList, upiPref] = await Promise.all([
        listMyPayouts(),
        getMyWalletTransactions({ type: 'PAYOUT_DEBIT' }),
        listMyBankAccounts().catch(() => []),
        getMyUpiPreference().catch(() => null),
      ]);
      const banks = bankList.filter((a) => a.bankName !== null);
      const primaryBank = banks.find((a) => a.isDefault) ?? banks[0] ?? null;
      const bankLabel = primaryBank
        ? primaryBank.accountNumberLast4
          ? `${primaryBank.bankName ?? 'Bank'} • • • • ${primaryBank.accountNumberLast4}`
          : primaryBank.bankName
        : null;
      const upiLabel = upiPref ? `UPI — ${upiPref.upiVpa}` : null;
      // A wallet debit that settles a listed payout is the same money: show it once.
      const listed = new Set(payoutRes.items.flatMap((p) => [p.id, p.payoutNumber]));
      const debits = txnRes.items.filter((tx) => tx.refId === null || !listed.has(tx.refId));
      setPayouts([
        ...payoutRes.items.map(fromPayout),
        ...debits.map((tx) => toPayoutRecord(tx, bankLabel, upiLabel)),
      ]);
    } catch (err) {
      setLoadError(formatErrorMessage(err, t('farmer.payment.loadFailed')));
      setPayouts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPayouts();
  }, [loadPayouts]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  const filteredPayouts = payouts.filter((p) => {
    if (activeTab === 'All') return true;
    return p.status === activeTab;
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <ArrowBackIcon size={20} color={P.twGreen800} />
          </TouchableOpacity>

          <View style={styles.headerTitleGroup}>
            <Text style={styles.headerTitle}>Payout History</Text>
          </View>
        </View>

        {/* Filter Tabs */}
        <View style={styles.tabsRow}>
          {(['All', 'Paid', 'Processing', 'Failed'] as FilterTab[]).map((tab) => {
            const isSelected = activeTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.tabPill, isSelected && styles.tabPillActive]}
                onPress={() => setActiveTab(tab)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
              >
                <Text style={[styles.tabText, isSelected && styles.tabTextActive]}>
                  {tab}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator size="small" color={P.forestGreen} />
            <Text style={styles.stateText}>{t('farmer.payment.loading')}</Text>
          </View>
        ) : loadError ? (
          <View style={styles.errorCard} accessibilityRole="alert">
            <Text style={styles.errorText}>{loadError}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                void loadPayouts();
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.payment.retry')}
            >
              <Text style={styles.retryBtnText}>{t('farmer.payment.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : filteredPayouts.length === 0 ? (
          <View style={styles.stateCard}>
            <Text style={styles.emptyTitle}>
              {activeTab === 'All'
                ? t('farmer.payment.payoutHistory.emptyTitle')
                : t('farmer.payment.payoutHistory.emptyFiltered', { status: activeTab })}
            </Text>
            <Text style={styles.stateText}>
              {t('farmer.payment.payoutHistory.emptyBody')}
            </Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filteredPayouts.map((item) => {
              const isUpi = item.title.toUpperCase().includes('UPI');
              const isFailed = item.status === 'Failed';
              const isProcessing = item.status === 'Processing';

              const iconBg = isFailed
                ? P.twRed50
                : isProcessing
                ? P.twAmber50
                : P.twGreen50;

              const iconColor = isFailed
                ? P.twRed600
                : isProcessing
                ? P.twAmber800
                : P.twGreen700;

              const badgeBg = isFailed
                ? P.twRed100
                : isProcessing
                ? P.twAmber100
                : P.twGreen100;

              const badgeText = isFailed
                ? P.twRed600
                : isProcessing
                ? P.twAmber900
                : P.twGreen800;

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.payoutCard}
                  onPress={() => onNavigateToDetail && onNavigateToDetail(item)}
                  activeOpacity={0.78}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title}, ${item.amount}, ${item.statusLabel}`}
                >
                  <View style={[styles.iconBox, { backgroundColor: iconBg }]}>
                    {isUpi ? (
                      <QrCodeIcon size={20} color={iconColor} />
                    ) : (
                      <BankColumnsIcon size={20} color={iconColor} />
                    )}
                  </View>

                  <View style={styles.cardDetails}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.cardSubtitle}>
                      {item.date} · Ref {item.refId}
                    </Text>
                    <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.statusBadgeText, { color: badgeText }]}>
                        {item.statusLabel}
                      </Text>
                    </View>
                    {item.failureReason ? (
                      <Text style={[styles.cardSubtitle, { color: P.twRed600 }]}>{item.failureReason}</Text>
                    ) : null}
                  </View>

                  <Text style={styles.amountText}>{item.amount}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.white,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 6 : 4,
    paddingBottom: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitleGroup: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.twGray900,
    letterSpacing: -0.3,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tabPill: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  tabPillActive: {
    backgroundColor: P.forestGreen,
    borderColor: P.forestGreen,
  },
  tabText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray700,
  },
  tabTextActive: {
    color: P.white,
    fontWeight: '700',
  },
  scrollContainer: {
    flex: 1,
    backgroundColor: P.twGray50,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  listContainer: {
    gap: 12,
  },
  payoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardDetails: {
    flex: 1,
    paddingRight: 8,
  },
  cardTitle: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
  },
  cardSubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
    marginTop: 6,
  },
  statusBadgeText: {
    fontSize: typography.caption,
    fontWeight: '700',
  },
  stateCard: {
    backgroundColor: P.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
    textAlign: 'center',
  },
  stateText: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorCard: {
    backgroundColor: P.twRed50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 16,
    gap: 10,
  },
  errorText: {
    fontSize: typography.bodySmall,
    color: P.red700,
    fontWeight: '600',
  },
  retryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: P.forestGreen,
  },
  retryBtnText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.white,
  },
  amountText: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.twGray900,
  },
});
