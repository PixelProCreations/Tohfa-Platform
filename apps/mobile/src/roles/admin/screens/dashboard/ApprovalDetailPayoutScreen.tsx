/**
 * Approval Detail, Farmer Payout (SA-M2-S06), ported from the Super Admin
 * design (origin/Superadmin-main screens/dashboard/ApprovalDetailPayoutScreen.tsx).
 *
 * Reads GET /admin/payouts/{id} (payout.view) and draws every design section
 * from it; a value the API did not send is the dash. The BR-31 banner and the
 * "Approval" row come from the server's `requiresDualApproval` and recorded
 * approvals, never from comparing the amount to a threshold here.
 *
 * Decisions go to the API directly, through the shared payout hooks:
 *   Approve  POST /admin/payouts/{id}/approve  payout.approve_above_10k (BR-31, BR-72)
 *   Reject   POST /admin/payouts/{id}/reject   payout.reject            (BR-228, reason 5-500)
 * Both send an Idempotency-Key that survives a retry (root CLAUDE.md 2.4). The
 * outcome shown is the server's answer (`status`): one approval of a
 * dual-approval payout leaves it PENDING_APPROVAL and the screen says so. A
 * failure (SAME_ACTOR_APPROVAL, FORBIDDEN, 409, ...) is shown, not swallowed.
 */
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';

import { adminColors, adminRadius, adminSpacing, adminType, ADMIN_BUTTON_HEIGHT } from '../../theme';
import { BackArrowIcon } from '../../components/AdminIcons';
import type { Can } from '../../permissions/can';
import { t, type TranslationKey } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { adminErrorKey } from '../../api/errors';
import { APPROVE_NOTE_MAX, REJECT_REASON_MAX, REJECT_REASON_MIN, type PayoutDetailDto, type PayoutDto } from '../../api/payouts';
import { useApprovePayout, usePayoutDetail, useRejectPayout } from '../../api/payoutsHooks';
import {
  isPayoutId,
  PAYOUT_APPROVE_CODE,
  PAYOUT_REJECT_CODE,
  PAYOUT_VIEW_CODE,
  payoutAuditLine,
  payoutDecisionState,
  payoutRowValues,
  payoutStatusLabel,
} from './approvalPayoutModel';

export interface ApprovalDetailPayoutScreenProps {
  payoutId?: string | undefined;
  /** Permission check from /auth/me. Missing denies the read and both decisions (fail closed). */
  can?: Can | undefined;
  onBack: () => void;
  /** After the server answered an approve or reject: its `Payout`. The host usually returns to its list. */
  onDecided?: ((payout: PayoutDto) => void) | undefined;
}

const BACK_SIZE = adminSpacing.xxl + adminSpacing.xs;
const BACK_ICON_SIZE = adminSpacing.lg + adminSpacing.xs + adminSpacing.xs;
const NOTE_MIN_HEIGHT = adminSpacing.xxxl + adminSpacing.md;
const BOTTOM_SPACER = adminSpacing.xxxl + adminSpacing.xl + adminSpacing.sm;

/** Both approvals are in: the payout has left for the gateway (api/payouts.ts). */
const FULLY_APPROVED: readonly string[] = ['APPROVED', 'PROCESSING', 'PAID'];

interface RowDef {
  id: string;
  label: TranslationKey;
}

interface SectionDef {
  id: string;
  title: TranslationKey;
  rows: readonly RowDef[];
  /** A caption line under the card (the design's audit line). */
  caption?: boolean;
}

const SECTIONS: readonly SectionDef[] = [
  {
    id: 'farmer',
    title: 'saApprovals.payout.sec.farmer',
    rows: [
      { id: 'farmerId', label: 'saApprovals.payout.row.farmerId' },
      { id: 'farmerName', label: 'saApprovals.payout.row.farmerName' },
      { id: 'contact', label: 'saApprovals.payout.row.contact' },
      { id: 'account', label: 'saApprovals.payout.row.account' },
    ],
  },
  {
    id: 'purchase',
    title: 'saApprovals.payout.sec.purchase',
    rows: [
      { id: 'po', label: 'saApprovals.payout.row.po' },
      { id: 'poDate', label: 'saApprovals.payout.row.poDate' },
      { id: 'gr', label: 'saApprovals.payout.row.gr' },
      { id: 'produce', label: 'saApprovals.payout.row.produce' },
      { id: 'qty', label: 'saApprovals.payout.row.qty' },
      { id: 'grade', label: 'saApprovals.payout.row.grade' },
      { id: 'unitPrice', label: 'saApprovals.payout.row.unitPrice' },
      { id: 'purchaseValue', label: 'saApprovals.payout.row.purchaseValue' },
    ],
  },
  {
    id: 'calc',
    title: 'saApprovals.payout.sec.calc',
    rows: [
      { id: 'produceValue', label: 'saApprovals.payout.row.produceValue' },
      { id: 'adjustments', label: 'saApprovals.payout.row.adjustments' },
      { id: 'net', label: 'saApprovals.payout.row.net' },
      { id: 'currency', label: 'saApprovals.payout.row.currency' },
      { id: 'calcRef', label: 'saApprovals.payout.row.calcRef' },
    ],
  },
  {
    id: 'history',
    title: 'saApprovals.payout.sec.history',
    caption: true,
    rows: [
      { id: 'requestedBy', label: 'saApprovals.payout.row.requestedBy' },
      { id: 'approval', label: 'saApprovals.payout.row.approval' },
      { id: 'approver', label: 'saApprovals.payout.row.approver' },
      { id: 'rejection', label: 'saApprovals.payout.row.rejection' },
      { id: 'processingRef', label: 'saApprovals.payout.row.processingRef' },
    ],
  },
  {
    id: 'payment',
    title: 'saApprovals.payout.sec.payment',
    rows: [
      { id: 'method', label: 'saApprovals.payout.row.method' },
      { id: 'providerRef', label: 'saApprovals.payout.row.providerRef' },
      { id: 'initiated', label: 'saApprovals.payout.row.initiated' },
      { id: 'processed', label: 'saApprovals.payout.row.processed' },
      { id: 'failure', label: 'saApprovals.payout.row.failure' },
      { id: 'reconciliation', label: 'saApprovals.payout.row.reconciliation' },
    ],
  },
];

export function ApprovalDetailPayoutScreen({ payoutId, can, onBack, onDecided }: ApprovalDetailPayoutScreenProps) {
  const has = (code: string): boolean => typeof can === 'function' && can(code);
  const validId = isPayoutId(payoutId) ? payoutId : undefined;
  const canView = has(PAYOUT_VIEW_CODE);
  const canApprove = has(PAYOUT_APPROVE_CODE);
  const canReject = has(PAYOUT_REJECT_CODE);

  const detail = usePayoutDetail(validId, { enabled: canView });
  const approve = useApprovePayout({ enabled: canApprove });
  const reject = useRejectPayout({ enabled: canReject });

  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  // The server's answer to our decision; until then the payout as loaded.
  const [result, setResult] = useState<PayoutDto | undefined>(undefined);

  const dto = detail.detail;
  const busy = approve.isPending || reject.isPending || result !== undefined;
  const decision = payoutDecisionState(dto, { approve: canApprove, reject: canReject }, busy);
  const values = payoutRowValues(dto, new Date());
  const value = (id: string) => values[id] ?? ADMIN_NO_VALUE;
  const trimmedNote = note.trim();
  const reasonValid = trimmedNote.length >= REJECT_REASON_MIN && trimmedNote.length <= REJECT_REASON_MAX;

  const finishDecision = (answer: PayoutDto, titleKey: TranslationKey, bodyKey: TranslationKey) => {
    setResult(answer);
    Alert.alert(t(titleKey), t(bodyKey, { code: answer.payoutNumber }), [
      { text: t('approvalDetail.ok'), onPress: () => onDecided?.(answer) },
    ]);
  };

  const handleApprove = () => {
    if (!decision.approve || dto === undefined) return;
    Alert.alert(t('saApprovals.payout.approveConfirm.title'), t('saApprovals.payout.approveConfirm.body'), [
      { text: t('saApprovals.payout.cancel'), style: 'cancel' },
      {
        text: t('saApprovals.payout.approve'),
        onPress: () => {
          reject.finish();
          const body = trimmedNote === '' ? {} : { note: trimmedNote };
          approve.run(dto.id, body, (answer) => {
            const fully = FULLY_APPROVED.includes(answer.status);
            finishDecision(
              answer,
              fully ? 'approvalDetail.payout.approved.title' : 'approvalDetail.payout.recorded.title',
              fully ? 'approvalDetail.payout.approved.body' : 'approvalDetail.payout.recorded.body',
            );
          });
        },
      },
    ]);
  };

  const handleReject = () => {
    if (!decision.reject || dto === undefined) return;
    // First press opens the reason field (the API requires one); the second sends.
    if (!rejecting) {
      setRejecting(true);
      return;
    }
    if (!reasonValid) return;
    Alert.alert(t('saApprovals.payout.rejectConfirm.title'), t('saApprovals.payout.rejectConfirm.body'), [
      { text: t('saApprovals.payout.cancel'), style: 'cancel' },
      {
        text: t('saApprovals.payout.reject'),
        style: 'destructive',
        onPress: () => {
          approve.finish();
          reject.run(dto.id, { reason: trimmedNote }, (answer) =>
            finishDecision(answer, 'approvalDetail.payout.rejected.title', 'approvalDetail.payout.rejected.body'),
          );
        },
      },
    ]);
  };

  const actionError = approve.error ?? reject.error;
  const status = result?.status ?? dto?.status;
  const headerId = dto?.payoutNumber ?? ADMIN_NO_VALUE;
  const rejectEnabled = decision.reject && (!rejecting || reasonValid);

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity
          testID="saPayout.back"
          onPress={onBack}
          style={styles.backButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('saApprovals.back')}
        >
          <BackArrowIcon size={BACK_ICON_SIZE} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('saApprovals.payout.headerTitle', { id: headerId })}</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {!canView ? (
          <StateBox testID="saPayout.noAccess" text={t('approvalDetail.noAccess')} />
        ) : validId === undefined ? (
          <StateBox testID="saPayout.notFound" text={t('approvalDetail.notFound')} />
        ) : detail.isLoading ? (
          <StateBox testID="saPayout.loading" text={t('approvalDetail.loading')} />
        ) : detail.error ? (
          <StateBox testID="saPayout.loadError" text={t(adminErrorKey(detail.error))} onRetry={detail.refresh} />
        ) : null}

        {status !== undefined ? (
          <Text style={styles.statusLine} testID="saPayout.status">
            {t('approvalDetail.payout.statusLine', { status: payoutStatusLabel(status), amount: value('net') })}
          </Text>
        ) : null}

        {SECTIONS.map((section) => (
          <React.Fragment key={section.id}>
            <Text style={styles.sectionHeader}>{t(section.title)}</Text>
            <View style={styles.card} testID={`saPayout.section.${section.id}`}>
              {section.rows.map((row, index) => (
                <React.Fragment key={row.id}>
                  {index > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.keyValueRow} testID={`saPayout.row.${row.id}`}>
                    <Text style={styles.labelCol}>{t(row.label)}</Text>
                    <Text style={styles.valueCol}>{value(row.id)}</Text>
                  </View>
                </React.Fragment>
              ))}
            </View>
            {section.caption === true ? <AuditCaption dto={dto} /> : null}
          </React.Fragment>
        ))}

        {/* BR-31: only when the server says this payout needs a second Super Admin. */}
        {dto?.requiresDualApproval === true ? (
          <View style={styles.warningBox} testID="saPayout.warning">
            <Text style={styles.warningText}>{t('saApprovals.payout.warning')}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionHeader}>
          {t(rejecting ? 'approvalDetail.payout.reasonHeading' : 'saApprovals.payout.noteHeading')}
        </Text>
        <View style={styles.noteBox}>
          <TextInput
            testID="saPayout.note"
            style={styles.noteInput}
            placeholder={t(rejecting ? 'approvalDetail.payout.reasonPlaceholder' : 'saApprovals.payout.notePlaceholder')}
            placeholderTextColor={adminColors.placeholder}
            value={note}
            onChangeText={setNote}
            maxLength={rejecting ? REJECT_REASON_MAX : APPROVE_NOTE_MAX}
            editable={result === undefined}
            multiline
          />
        </View>
        {rejecting && !reasonValid ? (
          <Text style={styles.hintText} testID="saPayout.reasonHint">
            {t('approvalDetail.payout.reasonHint', { min: REJECT_REASON_MIN })}
          </Text>
        ) : null}

        {actionError ? (
          <View style={styles.errorBox} testID="saPayout.actionError">
            <Text style={styles.errorText}>{t(adminErrorKey(actionError))}</Text>
          </View>
        ) : null}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={styles.bottomBar}>
        <TouchableOpacity
          testID="saPayout.approve"
          style={[styles.approveBtn, !decision.approve && styles.btnDisabled]}
          onPress={handleApprove}
          disabled={!decision.approve}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ disabled: !decision.approve, busy: approve.isPending }}
        >
          <Text style={styles.approveBtnText}>
            {t(approve.isPending ? 'approvalDetail.working' : 'saApprovals.payout.approve')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          testID="saPayout.reject"
          style={[styles.rejectBtn, !rejectEnabled && styles.btnDisabled]}
          onPress={handleReject}
          disabled={!rejectEnabled}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ disabled: !rejectEnabled, busy: reject.isPending }}
        >
          <Text style={styles.rejectBtnText}>
            {t(reject.isPending ? 'approvalDetail.working' : rejecting ? 'approvalDetail.payout.confirmReject' : 'saApprovals.payout.reject')}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

/** The design's audit line: the latest audit event, or dashes. */
function AuditCaption({ dto }: { dto: PayoutDetailDto | undefined }) {
  return (
    <Text style={styles.auditMetaText} testID="saPayout.audit">
      {t('saApprovals.payout.audit', payoutAuditLine(dto, new Date()))}
    </Text>
  );
}

function StateBox({ text, testID, onRetry }: { text: string; testID: string; onRetry?: (() => void) | undefined }) {
  return (
    <View style={styles.stateBox} testID={testID}>
      <Text style={styles.stateText}>{text}</Text>
      {onRetry !== undefined ? (
        <TouchableOpacity testID="saPayout.retry" onPress={onRetry} accessibilityRole="button" activeOpacity={0.7}>
          <Text style={styles.retryText}>{t('approvalDetail.retry')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  backButton: {
    width: BACK_SIZE,
    height: BACK_SIZE,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: adminSpacing.md,
  },
  statusLine: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '700',
    marginBottom: adminSpacing.xs,
  },
  sectionHeader: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    fontWeight: '700',
    marginTop: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  keyValueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: adminSpacing.xs,
  },
  labelCol: {
    ...adminType.body,
    color: adminColors.muted,
    flex: 1,
  },
  valueCol: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '600',
    textAlign: 'right',
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: adminColors.border,
    marginVertical: adminSpacing.xs / 2,
  },
  auditMetaText: {
    ...adminType.caption,
    color: adminColors.muted,
    marginHorizontal: adminSpacing.xs,
    marginBottom: adminSpacing.sm,
  },
  warningBox: {
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginVertical: adminSpacing.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  warningText: {
    ...adminType.body,
    color: adminColors.ink,
    fontWeight: '600',
  },
  noteBox: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.xs,
  },
  noteInput: {
    ...adminType.body,
    color: adminColors.ink,
    minHeight: NOTE_MIN_HEIGHT,
    textAlignVertical: 'top',
  },
  hintText: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.sm,
  },
  errorBox: {
    backgroundColor: adminColors.danger.bg,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    marginVertical: adminSpacing.sm,
  },
  errorText: {
    ...adminType.body,
    color: adminColors.danger.text,
    fontWeight: '600',
  },
  stateBox: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  stateText: {
    ...adminType.body,
    color: adminColors.muted,
    textAlign: 'center',
  },
  retryText: {
    ...adminType.body,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  bottomSpacer: {
    height: BOTTOM_SPACER,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    gap: adminSpacing.md,
  },
  approveBtn: {
    flex: 1,
    height: ADMIN_BUTTON_HEIGHT,
    backgroundColor: adminColors.success.text,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveBtnText: {
    ...adminType.body,
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  rejectBtn: {
    flex: 1,
    height: ADMIN_BUTTON_HEIGHT,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.danger.text,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectBtnText: {
    ...adminType.body,
    color: adminColors.danger.text,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
