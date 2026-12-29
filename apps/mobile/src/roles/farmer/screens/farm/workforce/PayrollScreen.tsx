import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { EmptyState, Skeleton, SafeAreaView, appAlert } from '@tohfa/mobile-ui';
import { format as formatMoney, fromPaise } from '@tohfa/shared-types';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, spacing, typography } from '../../../theme';
import { formatErrorMessage } from '../../../../../shell/api/client';
import { createIdempotencyKeyCache, newIdempotencyKey } from '../../../../../shell/api/idempotency';
import { getFarms } from '../../../api/farms';
import {
  createMyWorkerPayout,
  getMyWorkforcePayrollSummary,
  listMyWorkerAttendance,
  listMyWorkerPayouts,
  listMyWorkers,
  type PaymentMethod,
  type PayrollSummaryItem,
  type Worker,
  type WorkerAdvance,
  type WorkerPayout,
} from '../../../api/workforce';
import { AdvanceSheet } from './AdvanceSheet';
import { MonthStepper } from './MonthStepper';
import { currentYearMonth, formatIsoDay, monthNameOf, periodBounds } from './payrollPeriod';

/** How the farmer says they paid; the order the confirmation offers them. */
const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'upi', 'bank_transfer'];
function isPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}

// ── SVG Icons ────────────────────────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.deepGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function BanknoteCashIcon({ size = 18, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="20" height="12" rx="2" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth="2" />
      <Path d="M6 12h.01M18 12h.01" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkCircleIcon({ size = 13, color = colors.brandGreen }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
      <Path d="M8.5 12l2.5 2.5 5-5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ── Period helpers ───────────────────────────────────────────────────────────
// currentYearMonth / periodBounds / month names live in ./payrollPeriod, shared
// with WorkerDetailScreen.

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS_SHORT[d.getMonth()]}`;
}

function formatPaiseFull(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

/**
 * Diary labour already inside a worker's gross (BR-273), as integer paise.
 * An older server leaves the field out; anything that is not a positive
 * integer is read as 0 so the caption simply does not show.
 */
function diaryLabourPaiseOf(item: PayrollSummaryItem): number {
  const paise = item.diaryLabourPaise;
  return typeof paise === 'number' && Number.isSafeInteger(paise) && paise > 0 ? paise : 0;
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?'
  );
}

const AVATAR_PALETTE: { bg: string; fg: string }[] = [
  { bg: P.twGreen100, fg: P.twGreen800 },
  { bg: P.twOrange100, fg: P.twOrange700 },
  { bg: P.twPurple100, fg: P.deepPurple600 },
  { bg: P.twBlue50, fg: P.blue700 },
];

// ── View model ───────────────────────────────────────────────────────────────

interface WorkerPayrollRow {
  workerId: string;
  name: string;
  payType: string;
  avatar: { bg: string; fg: string };
  /** e.g. "12 days × ₹450 · 84 h" or "Monthly salary · 98 h" -- computed
   * client-side from this month's attendance (see loadPayroll below); the API
   * has no single endpoint that returns this pre-formatted. */
  calcSubtitle: string;
  grossPaise: number;
  advancesPaise: number;
  netPayablePaise: number;
  /** Integer paise of diary labour already included in `grossPaise` (BR-273); 0 when none. */
  diaryLabourPaise: number;
  paidStatus: string;
  /** Only set for already-paid workers, from their own payout history
   * (listMyWorkerPayouts) -- "Paid" with no detail is the honest fallback
   * when no payout row for this exact period can be found. */
  paidDetails?: string | undefined;
}

export interface PayrollScreenProps {
  /**
   * Threaded down like WorkforceScreen's farmId when a caller already has
   * one; resolved locally (first farm, via `getFarms()`) otherwise -- App.tsx's
   * `navigate('Payroll')` passes no farmId today.
   */
  farmId?: string | undefined;
  onBack?: () => void;
  onNavigateToWorkerDetail?: (id: string, name: string) => void;
}

export function PayrollScreen({ farmId, onBack, onNavigateToWorkerDetail }: PayrollScreenProps): React.JSX.Element {
  // ── Farm context ── (same self-resolution pattern as WorkforceScreen.tsx)
  const [resolvedFarmId, setResolvedFarmId] = useState(farmId ?? '');
  const [contextLoading, setContextLoading] = useState(true);
  const [contextError, setContextError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setContextLoading(true);
      setContextError(null);
      try {
        let fid = farmId;
        if (!fid) {
          const farms = await getFarms();
          fid = farms[0]?.id;
        }
        if (!fid) {
          if (!cancelled) setContextError('No farm found. Add a farm before managing payroll.');
          return;
        }
        if (!cancelled) setResolvedFarmId(fid);
      } catch (err) {
        if (!cancelled) setContextError(formatErrorMessage(err, 'Could not load your farm.'));
      } finally {
        if (!cancelled) setContextLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [farmId]);

  // The pay month on screen, `YYYY-MM`. Opens on this month; MonthStepper lets
  // the farmer step back to past months and forward again up to this month.
  // Everything below (summary, attendance, payout lookup, "mark as paid"
  // bounds) is for this month.
  const [period, setPeriod] = useState(currentYearMonth);
  const [rows, setRows] = useState<WorkerPayrollRow[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Stepping through months quickly starts several loads; only the latest may
  // fill the screen, so an older month's answer never shows under a newer label.
  const loadSeq = useRef(0);

  const loadPayroll = useCallback(async () => {
    if (!resolvedFarmId) return;
    const seq = ++loadSeq.current;
    const isLatest = () => seq === loadSeq.current;
    setDataLoading(true);
    setDataError(null);
    try {
      const [summary, workers]: [PayrollSummaryItem[], Worker[]] = await Promise.all([
        getMyWorkforcePayrollSummary(resolvedFarmId, period),
        listMyWorkers(resolvedFarmId),
      ]);
      const workerById = new Map(workers.map((w) => [w.id, w] as const));

      // Per-worker days/hours breakdown for `calcSubtitle`: one attendance
      // query per worker for this month, same tradeoff CropWorkforceHoursScreen
      // and WorkforceScreen already accept for this feature -- payroll rows
      // are few (one per worker on the farm), so this stays cheap.
      const built = await Promise.all(
        summary.map(async (item): Promise<WorkerPayrollRow> => {
          const worker = workerById.get(item.workerId);
          const payType = worker?.payType ?? 'daily';
          const rateRupees = worker ? Math.round(worker.payRatePaise / 100) : null;

          let daysWorked = 0;
          let hoursWorked = 0;
          try {
            const records = await listMyWorkerAttendance(resolvedFarmId, item.workerId, { month: period });
            const present = records.filter((r) => r.present);
            daysWorked = present.length;
            hoursWorked = present.reduce((sum, r) => sum + (r.hoursWorked ?? 0), 0);
          } catch {
            // Leave at 0/0 -- the subtitle still renders, just without a
            // days/hours breakdown, rather than failing the whole row.
          }

          const calcSubtitle =
            payType === 'monthly'
              ? `Monthly salary · ${hoursWorked} h`
              : `${daysWorked} day${daysWorked === 1 ? '' : 's'}${
                  rateRupees != null ? ` × ₹${rateRupees}` : ''
                } · ${hoursWorked} h`;

          let paidDetails: string | undefined;
          if (item.paidStatus === 'paid') {
            try {
              const payouts = await listMyWorkerPayouts(resolvedFarmId, item.workerId);
              const { start, end } = periodBounds(period);
              const match: WorkerPayout | undefined = payouts.find(
                (p) => p.periodStart === start && p.periodEnd === end,
              );
              const method = match && isPaymentMethod(match.paymentMethod) ? match.paymentMethod : null;
              paidDetails =
                match && method
                  ? t('farmer.workforce.payroll.paidVia', {
                      method: t(`farmer.workforce.payroll.methodName.${method}`),
                      date: formatShortDate(match.paidAt),
                    })
                  : t('farmer.workforce.payroll.paidNoDetail');
            } catch {
              paidDetails = t('farmer.workforce.payroll.paidNoDetail');
            }
          }

          return {
            workerId: item.workerId,
            name: item.workerName,
            payType,
            avatar: AVATAR_PALETTE[0]!,
            calcSubtitle,
            grossPaise: item.grossPaise,
            advancesPaise: item.advancesPaise,
            netPayablePaise: item.netPayablePaise,
            diaryLabourPaise: diaryLabourPaiseOf(item),
            paidStatus: item.paidStatus,
            paidDetails,
          };
        }),
      );
      if (!isLatest()) return;
      setRows(built.map((r, idx) => ({ ...r, avatar: AVATAR_PALETTE[idx % AVATAR_PALETTE.length]! })));
    } catch (err) {
      if (isLatest()) setDataError(formatErrorMessage(err, t('farmer.workforce.payroll.loadFailed')));
    } finally {
      if (isLatest()) setDataLoading(false);
    }
  }, [resolvedFarmId, period]);

  useEffect(() => {
    void loadPayroll();
  }, [loadPayroll]);

  const [payingId, setPayingId] = useState<string | null>(null);

  // One Idempotency-Key per payment (farm, worker, period, amount, method). The
  // server requires a UUIDv4. A retry of the same payment -- after a timeout or
  // a dropped connection, when the first attempt may already have been
  // recorded -- must replay the SAME key so it is recorded once. The key is
  // dropped once the server has confirmed the payment.
  const payoutKeys = useRef(new Map<string, string>());
  const payoutKeyFor = (fingerprint: string): string => {
    const existing = payoutKeys.current.get(fingerprint);
    if (existing) return existing;
    const key = newIdempotencyKey();
    payoutKeys.current.set(fingerprint, key);
    return key;
  };

  // ── Salary advances ── The worker whose advances sheet is open, if any. The
  // sheet is only mounted while open, so it loads the worker's advances then.
  const [advanceFor, setAdvanceFor] = useState<{ workerId: string; name: string } | null>(null);
  // One Idempotency-Key per advance, kept here (not in the sheet) so retrying
  // the same advance after a failure -- even after closing and reopening the
  // sheet -- replays the same key; it is dropped once the server confirms.
  const [advanceKeys] = useState(() => createIdempotencyKeyCache());

  // The app does not move money for an advance either: the farmer gave it in
  // person, the server only records it. The new net comes from the server.
  const handleAdvanceRecorded = (advance: WorkerAdvance) => {
    const name = advanceFor?.name ?? '';
    setAdvanceFor(null);
    appAlert(
      t('farmer.workforce.advances.recordedTitle'),
      t('farmer.workforce.advances.recordedMessage', {
        amount: formatMoney(fromPaise(advance.amountPaise)),
        name,
        date: formatIsoDay(advance.givenOn),
      }),
      undefined,
      { tone: 'success' },
    );
    void loadPayroll();
  };

  const pendingTotal = rows.filter((r) => r.paidStatus === 'pending').reduce((sum, r) => sum + r.netPayablePaise, 0);
  const totalPayable = rows.reduce((sum, r) => sum + r.netPayablePaise, 0);
  const paidCount = rows.filter((r) => r.paidStatus === 'paid').length;

  // The app does not move money: the farmer pays the worker themselves and this
  // only RECORDS that they did, with the method they say they used. Nothing here
  // may say a payment was sent.
  const submitPayout = async (row: WorkerPayrollRow, paymentMethod: PaymentMethod) => {
    if (!resolvedFarmId) return;
    setPayingId(row.workerId);
    try {
      const { start, end } = periodBounds(period);
      const fingerprint = [resolvedFarmId, row.workerId, start, end, row.netPayablePaise, paymentMethod].join('|');
      await createMyWorkerPayout(
        resolvedFarmId,
        row.workerId,
        {
          periodStart: start,
          periodEnd: end,
          amountPaise: row.netPayablePaise,
          paymentMethod,
        },
        payoutKeyFor(fingerprint),
      );
      payoutKeys.current.delete(fingerprint);
      appAlert(
        t('farmer.workforce.payroll.recordedTitle'),
        t('farmer.workforce.payroll.recordedMessage', { amount: formatPaiseFull(row.netPayablePaise), name: row.name }),
        undefined,
        { tone: 'success' },
      );
      await loadPayroll();
    } catch (err) {
      // The backend rejects an overpayment (422) and a duplicate payout for
      // the same period (409) -- both land here as a real error, not a
      // silent success like the old mock assumed.
      appAlert(
        t('farmer.workforce.payroll.recordFailedTitle'),
        formatErrorMessage(err, t('farmer.workforce.payroll.recordFailedMessage')),
        undefined,
        { tone: 'error' },
      );
    } finally {
      setPayingId(null);
    }
  };

  const handlePayout = (row: WorkerPayrollRow) => {
    appAlert(
      t('farmer.workforce.payroll.confirmTitle'),
      t('farmer.workforce.payroll.confirmMessage', { amount: formatPaiseFull(row.netPayablePaise), name: row.name }),
      [
        { text: t('farmer.workforce.payroll.cancel'), style: 'cancel' },
        ...PAYMENT_METHODS.map((method) => ({
          text: t(`farmer.workforce.payroll.method.${method}`),
          onPress: () => void submitPayout(row, method),
        })),
      ],
      { tone: 'warning' },
    );
  };

  /**
   * BR-273: diary labour of linked diary worker rows is already inside the
   * server's gross/net -- this caption only says how much, it adds nothing.
   * Exact rupees and paise from integer paise (never a float); reuses the
   * card's existing muted caption style.
   */
  const renderDiaryLabourCaption = (worker: WorkerPayrollRow) =>
    worker.diaryLabourPaise > 0 ? (
      <Text style={styles.workerSubtitle}>
        {t('farmer.workforce.payroll.diaryLabourIncluded', {
          amount: formatMoney(fromPaise(worker.diaryLabourPaise)),
        })}
      </Text>
    ) : null;

  const showError = contextError || dataError;
  const showSkeleton = contextLoading || dataLoading;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.container}>
        {/* ── Top Header ── */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ArrowBackIcon size={20} color={P.deepGreen} />
          </TouchableOpacity>

          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle}>Payroll</Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* The month (was a fixed subtitle under the title): shown even while
              a month loads or fails, so the farmer can always step away. */}
          {contextError ? null : <MonthStepper period={period} onChange={setPeriod} testIDPrefix="payroll.month" />}

          {showError ? (
            <Text style={styles.loadErrorText}>{showError}</Text>
          ) : showSkeleton ? (
            <View style={{ gap: 14 }}>
              <Skeleton height={130} width="100%" />
              <Skeleton height={110} width="100%" />
              <Skeleton height={110} width="100%" />
            </View>
          ) : (
            <>
              {/* ── Total Payable Banner Card ── */}
              <View style={styles.totalPayableCard}>
                <Text style={styles.totalPayableLabel}>
                  {t('farmer.workforce.payroll.totalPayable', { month: monthNameOf(period) })}
                </Text>
                <Text style={styles.totalPayableAmount}>{formatPaiseFull(totalPayable)}</Text>

                {/* 3-column stats bar */}
                <View style={styles.totalPayableStatsRow}>
                  <View style={styles.payableStatCol}>
                    <Text style={styles.payableStatNumber}>{rows.length}</Text>
                    <Text style={styles.payableStatLabel}>workers</Text>
                  </View>

                  <View style={styles.payableStatDivider} />

                  <View style={styles.payableStatCol}>
                    <Text style={styles.payableStatNumber}>{formatPaiseFull(pendingTotal)}</Text>
                    <Text style={styles.payableStatLabel}>still pending</Text>
                  </View>

                  <View style={styles.payableStatDivider} />

                  <View style={styles.payableStatCol}>
                    <Text style={styles.payableStatNumber}>{paidCount}</Text>
                    <Text style={styles.payableStatLabel}>paid</Text>
                  </View>
                </View>
              </View>

              {/* ── Section: PER WORKER ── */}
              <Text style={styles.sectionHeader}>PER WORKER</Text>

              {rows.length === 0 ? (
                <EmptyState variant="compact" iconName="account_balance_wallet" title={t('farmer.workforce.payroll.noWorkers')} />
              ) : (
                <View style={styles.workersList}>
                  {rows.map((worker) => (
                    <View key={worker.workerId} style={styles.workerPayrollCard}>
                      {/* Top Row: Avatar, Name, Subtitle, Status Badge */}
                      <TouchableOpacity
                        style={styles.workerHeaderRow}
                        activeOpacity={0.8}
                        onPress={() => onNavigateToWorkerDetail?.(worker.workerId, worker.name)}
                      >
                        <View style={[styles.avatarCircle, { backgroundColor: worker.avatar.bg }]}>
                          <Text style={[styles.avatarText, { color: worker.avatar.fg }]}>
                            {initialsOf(worker.name)}
                          </Text>
                        </View>

                        <View style={styles.workerInfoCol}>
                          <Text style={styles.workerName}>{worker.name}</Text>
                          <Text style={styles.workerSubtitle}>{worker.calcSubtitle}</Text>
                        </View>

                        {worker.paidStatus === 'pending' ? (
                          <View style={styles.pendingBadge}>
                            <Text style={styles.pendingBadgeText}>Pending</Text>
                          </View>
                        ) : (
                          <View style={styles.paidBadge}>
                            <CheckmarkCircleIcon size={13} color={colors.brandGreen} />
                            <Text style={styles.paidBadgeText}>Paid</Text>
                          </View>
                        )}
                      </TouchableOpacity>

                      <View style={styles.cardDivider} />

                      {/* Financial Breakdown */}
                      {worker.paidStatus === 'pending' ? (
                        <View style={styles.financialSection}>
                          {worker.payType === 'monthly' ? (
                            <View style={styles.financeRow}>
                              <Text style={styles.financeLabel}>Monthly salary</Text>
                              <Text style={styles.financeValue}>{formatPaiseFull(worker.grossPaise)}</Text>
                            </View>
                          ) : (
                            <View style={styles.financeRow}>
                              <Text style={styles.financeLabel}>Gross salary</Text>
                              <Text style={styles.financeValue}>{formatPaiseFull(worker.grossPaise)}</Text>
                            </View>
                          )}
                          {renderDiaryLabourCaption(worker)}

                          {worker.advancesPaise > 0 && (
                            <View style={styles.financeRow}>
                              <Text style={styles.financeLabel}>{t('farmer.workforce.payroll.advanceTaken')}</Text>
                              <Text style={styles.financeValueRed}>- {formatPaiseFull(worker.advancesPaise)}</Text>
                            </View>
                          )}

                          <View style={styles.netPayableRow}>
                            <Text style={styles.netPayableLabel}>Net payable</Text>
                            <Text style={styles.netPayableValue}>{formatPaiseFull(worker.netPayablePaise)}</Text>
                          </View>

                          {/* Pay Out Action Button */}
                          <TouchableOpacity
                            style={[styles.payoutButton, payingId === worker.workerId && { opacity: 0.6 }]}
                            onPress={() => handlePayout(worker)}
                            activeOpacity={0.85}
                            disabled={payingId === worker.workerId}
                            accessibilityRole="button"
                            accessibilityLabel={t('farmer.workforce.payroll.markPaid', {
                              amount: formatPaiseFull(worker.netPayablePaise),
                            })}
                          >
                            <BanknoteCashIcon size={18} color={P.white} />
                            <Text style={styles.payoutButtonText}>
                              {payingId === worker.workerId
                                ? t('farmer.workforce.payroll.saving')
                                : t('farmer.workforce.payroll.markPaid', { amount: formatPaiseFull(worker.netPayablePaise) })}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <View style={styles.paidSection}>
                          <View style={styles.netPaidRow}>
                            <View>
                              <Text style={styles.netPaidLabel}>Net paid</Text>
                              <Text style={styles.paidMethodText}>{worker.paidDetails}</Text>
                              {renderDiaryLabourCaption(worker)}
                            </View>
                            <Text style={styles.netPaidValue}>{formatPaiseFull(worker.netPayablePaise)}</Text>
                          </View>
                        </View>
                      )}

                      {/* Salary advances: see the worker's advances and record a new one. */}
                      <TouchableOpacity
                        testID={`payroll.advances.open:${worker.workerId}`}
                        style={styles.advancesLink}
                        onPress={() => setAdvanceFor({ workerId: worker.workerId, name: worker.name })}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                      >
                        <Text style={styles.advancesLinkText}>{t('farmer.workforce.advances.open')}</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      </View>

      {advanceFor && resolvedFarmId ? (
        <AdvanceSheet
          farmId={resolvedFarmId}
          workerId={advanceFor.workerId}
          workerName={advanceFor.name}
          keyCache={advanceKeys}
          onClose={() => setAdvanceFor(null)}
          onRecorded={handleAdvanceRecorded}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },
  container: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  backButton: {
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
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitles: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '700',
    color: P.nearBlack,
    letterSpacing: -0.2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  loadErrorText: {
    fontSize: typography.body,
    color: P.twRed600,
  },

  // Total Payable Banner Card
  totalPayableCard: {
    backgroundColor: colors.brandGreen,
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 16,
    marginBottom: 20,
    shadowColor: colors.brandGreen,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  totalPayableLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
  },
  totalPayableAmount: {
    fontSize: typography.display,
    fontWeight: '800',
    color: P.white,
    marginTop: 4,
    marginBottom: 16,
    letterSpacing: -0.5,
  },
  totalPayableStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
  },
  payableStatCol: {
    flex: 1,
  },
  payableStatNumber: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
  payableStatLabel: {
    fontSize: typography.bodySmall,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 2,
  },
  payableStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    marginHorizontal: 8,
  },

  sectionHeader: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray500,
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  workersList: {
    gap: 14,
  },
  workerPayrollCard: {
    backgroundColor: P.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.twGray200,
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  workerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
  },
  workerInfoCol: {
    flex: 1,
  },
  workerName: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.nearBlack,
  },
  workerSubtitle: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginTop: 2,
  },
  pendingBadge: {
    backgroundColor: P.twAmber100,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  pendingBadgeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twAmber800,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.brandGreenLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  paidBadgeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: colors.brandGreen,
  },
  cardDivider: {
    height: 1,
    backgroundColor: P.twGray100,
    marginVertical: 12,
  },

  financialSection: {
    gap: 8,
  },
  financeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  financeLabel: {
    fontSize: typography.body,
    color: P.twGray500,
  },
  financeValue: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.nearBlack,
  },
  financeValueRed: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twRed600,
  },
  netPayableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
    marginBottom: 6,
  },
  netPayableLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.nearBlack,
  },
  netPayableValue: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.nearBlack,
  },
  payoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.brandGreen,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 4,
    shadowColor: colors.brandGreen,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  payoutButtonText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.white,
  },

  paidSection: {
    paddingVertical: 2,
  },
  advancesLink: {
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  advancesLinkText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.brandGreen,
  },
  netPaidRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  netPaidLabel: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.nearBlack,
  },
  paidMethodText: {
    fontSize: typography.bodySmall,
    color: P.twGray400,
    marginTop: 2,
  },
  netPaidValue: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: colors.brandGreen,
  },
});
