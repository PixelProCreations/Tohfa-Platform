/**
 * One BR-331 decision on a farmer dispute (resolve, escalate or dismiss),
 * ported from the design (origin/Superadmin-main
 * screens/dashboard/FarmerDisputeResolutionScreen.tsx) onto
 * POST /admin/disputes/{id}/mediate.
 *
 * The API takes a summary and, for resolve only, a settlement amount; so the
 * design's outcome picker, action taken, TOHFA response, follow-up and
 * attachment upload are left out, as are its category and "proposed" notice.
 *
 * Flow: form -> Review (validates on the phone, sends nothing) -> confirm
 * modal (the one press that sends) -> success view, shown only after the
 * server answered. A failed send keeps the modal open with the reason; the
 * confirm button stays so a retry is one press and reuses the same
 * Idempotency-Key (the hook keys by dispute + body), so money moves once
 * (BR-331h). The screen reads the dispute itself so a refusal's refetch
 * (403 / 404 / 409) lands here.
 *
 * Back: the confirm modal claims it (closes back to the form); on the form
 * and on the success view back pops the screen.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import type { DisputeDetailView, MediateDisputeBody } from '../../api/disputes';
import { useAdminDispute, useMediateDispute } from '../../api/disputesHooks';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { roleLabel } from '../dashboard/system-settings/systemSettingsLogic';
import { BackArrowIcon, CheckmarkCircleSuccessIcon, InfoCircleIcon } from './DisputeIcons';
import type { DisputeResolutionScreenProps } from './disputesFlowTypes';
import { dateTimeLabel, decisionText, disputeErrorText, linkedRecordLabel, moneyLabel, orDash, statusLabel, statusTone } from './disputesLabels';
import { allowedActions, showsAmountField, validateDecision, type DecisionCheck } from './disputesLogic';
import { styles } from './disputesStyles';

type Stage = 'form' | 'confirm' | 'done';
type FieldErrors = Extract<DecisionCheck, { ok: false }>['errors'];

export function FarmerDisputeResolutionScreen({ disputeId, action, access, backRef, doneTarget, onDone, onBack }: DisputeResolutionScreenProps) {
  const live = useAdminDispute(disputeId, { enabled: access.mediate });
  const write = useMediateDispute({ enabled: access.mediate });

  const [summary, setSummary] = useState('');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [stage, setStage] = useState<Stage>('form');
  const [body, setBody] = useState<MediateDisputeBody | null>(null);
  /** A confirm was pressed since the last Review: only then is the write's error about this body. */
  const [attempted, setAttempted] = useState(false);
  /** The status before the send, so the success view shows the new one only once it is re-read. */
  const [statusBefore, setStatusBefore] = useState<string | null>(null);

  const closeConfirm = () => {
    // A send in flight finishes first, so its answer is not lost.
    if (write.isPending) return;
    setStage('form');
  };

  useEffect(() => {
    const claim = () => {
      if (stage === 'confirm') {
        closeConfirm();
        return true;
      }
      return false;
    };
    backRef.current = claim;
    return () => {
      if (backRef.current === claim) backRef.current = null;
    };
  });

  // Leaving the screen abandons the decision (the next one gets a fresh key).
  const finishRef = useRef(write.finish);
  useEffect(() => {
    finishRef.current = write.finish;
  });
  useEffect(() => () => finishRef.current(), []);

  const detail = live.detail;

  const review = (d: DisputeDetailView) => {
    const check = validateDecision(action, { summary, amount }, { claim: d.claim, access });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setBody(check.body);
    setAttempted(false);
    setStage('confirm');
  };

  const confirm = (d: DisputeDetailView) => {
    if (body === null) return;
    setAttempted(true);
    setStatusBefore(d.status);
    write.run(disputeId, body, () => {
      write.finish();
      setStage('done');
    });
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          testID="disputeDecision.back"
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('disputesAdmin.back')}
        >
          <BackArrowIcon />
        </TouchableOpacity>
        <View style={styles.headerTitleBlock}>
          <Text style={styles.headerTitle}>{decisionText(action, 'title')}</Text>
          {detail !== undefined && <Text style={styles.headerSubtitle}>{`${orDash(detail.number)} · ${statusLabel(detail.status)}`}</Text>}
        </View>
      </View>
    </View>
  );

  function renderDone(d: DisputeDetailView) {
    const reRead = statusBefore !== null && d.status !== statusBefore;
    const tone = statusTone(d.status);
    return (
      <ScrollView testID="disputeDecision.done" style={styles.scroll} contentContainerStyle={styles.successContentPad} showsVerticalScrollIndicator={false}>
        <View style={styles.successIconBadgeWrap}>
          <CheckmarkCircleSuccessIcon />
        </View>
        <Text style={styles.successTitle}>{decisionText(action, 'done')}</Text>
        {reRead && <Text style={styles.successSub}>{t('disputesAdmin.decision.doneSub', { number: orDash(d.number), status: statusLabel(d.status) })}</Text>}

        <View style={styles.successCard}>
          <View style={styles.successCardRow}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.number')}</Text>
              <Text style={styles.fieldValueBold}>{orDash(d.number)}</Text>
            </View>
            {reRead && (
              <View style={[styles.badgePill, { backgroundColor: tone.bg }]}>
                <Text style={[styles.badgeText, { color: tone.text }]}>{statusLabel(d.status)}</Text>
              </View>
            )}
          </View>
          {body?.resolutionSummary !== undefined && (
            <View>
              <Text style={styles.fieldLabel}>{decisionText(action, 'summary')}</Text>
              <Text style={styles.fieldValueRegular}>{body.resolutionSummary}</Text>
            </View>
          )}
          {body?.resolutionAmount !== undefined && (
            <Text style={styles.fieldValueBold}>{t('disputesAdmin.timeline.decisionAmount', { amount: moneyLabel(body.resolutionAmount) })}</Text>
          )}
        </View>

        <TouchableOpacity testID="disputeDecision.finish" style={styles.successBackBtn} onPress={onDone} activeOpacity={0.85} accessibilityRole="button">
          <Text style={styles.primaryBtnText}>{doneTarget === 'list' ? t('disputesAdmin.decision.backToList') : t('disputesAdmin.decision.backToDispute')}</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  function renderForm(d: DisputeDetailView) {
    const withAmount = action === 'resolve' && showsAmountField(access, d.claim);
    // The dispute may have moved on (another admin, or a refusal's refetch): then this step is no longer offered.
    const stillAllowed = allowedActions(d.status, access).includes(action);
    return (
      <>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {/* Dispute summary */}
          <Text style={styles.sectionHeader}>{t('disputesAdmin.decision.disputeSummary')}</Text>
          <View style={styles.card}>
            <View style={styles.twoColRow}>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.number')}</Text>
                <Text style={styles.fieldValueBold}>{orDash(d.number)}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.status')}</Text>
                <Text style={styles.fieldValueBold}>{statusLabel(d.status)}</Text>
              </View>
            </View>
            <View style={styles.twoColRow}>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.farmer')}</Text>
                <Text style={styles.fieldValueBold}>{orDash(d.farmerName)}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.claim')}</Text>
                <Text style={styles.fieldValueBold}>{d.claim === null ? t('disputesAdmin.detail.noClaim') : moneyLabel(d.claim)}</Text>
              </View>
            </View>
            <View style={styles.fullWidthField}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.subject')}</Text>
              <Text style={styles.fieldValueBold}>{orDash(d.subject)}</Text>
            </View>
            <View style={styles.fullWidthField}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.description')}</Text>
              <Text style={styles.fieldValueRegular}>{d.description ?? t('disputesAdmin.notProvided')}</Text>
            </View>
            <View style={styles.twoColRowLast}>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.linked')}</Text>
                <Text style={styles.fieldValueBold}>{linkedRecordLabel(d.purchaseOrderId, d.orderId)}</Text>
              </View>
              <View style={styles.col}>
                <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.evidence')}</Text>
                <Text style={styles.fieldValueBold}>{d.evidence.length > 0 ? String(d.evidence.length) : t('disputesAdmin.detail.noEvidence')}</Text>
              </View>
            </View>
          </View>

          {/* Previous notes */}
          <Text style={styles.sectionHeader}>{t('disputesAdmin.decision.previousNotes')}</Text>
          <View style={styles.card}>
            {d.notes.length === 0 ? (
              <Text style={styles.emptyText}>{t('disputesAdmin.detail.noNotes')}</Text>
            ) : (
              d.notes.map((n) => (
                <View key={n.id} style={styles.noteBlock}>
                  <Text style={styles.fieldValueRegular}>{n.note}</Text>
                  <View style={styles.noteChipsRow}>
                    <View style={styles.neutralChip}>
                      <Text style={styles.neutralChipText}>{n.authorName ?? roleLabel(n.authorRole)}</Text>
                    </View>
                    <View style={styles.neutralChip}>
                      <Text style={styles.neutralChipText}>{dateTimeLabel(n.createdAt)}</Text>
                    </View>
                    <View style={n.internal ? styles.internalChip : styles.neutralChip}>
                      <Text style={n.internal ? styles.internalChipText : styles.neutralChipText}>
                        {n.internal ? t('disputesAdmin.detail.noteInternal') : t('disputesAdmin.detail.noteShared')}
                      </Text>
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* The decision */}
          <View style={styles.card}>
            <Text style={styles.formFieldLabel}>
              {decisionText(action, 'summary')} <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              testID="disputeDecision.summary"
              style={styles.textarea}
              placeholder={t('disputesAdmin.decision.summaryPlaceholder')}
              placeholderTextColor={adminColors.placeholder}
              multiline
              value={summary}
              onChangeText={(v) => {
                setSummary(v);
                if (errors.summary) setErrors(({ summary: _cleared, ...rest }) => rest);
              }}
            />
            {errors.summary && (
              <Text testID="disputeDecision.fieldError.summary" style={styles.fieldError}>
                {t('disputesAdmin.decision.summaryError')}
              </Text>
            )}

            {withAmount && (
              <>
                <Text style={styles.formFieldLabel}>{t('disputesAdmin.decision.amountLabel')}</Text>
                <TextInput
                  testID="disputeDecision.amount"
                  style={styles.amountInput}
                  keyboardType="decimal-pad"
                  placeholderTextColor={adminColors.placeholder}
                  value={amount}
                  onChangeText={(v) => {
                    setAmount(v);
                    if (errors.amount) setErrors(({ amount: _cleared, ...rest }) => rest);
                  }}
                />
                <Text style={styles.helpText}>{t('disputesAdmin.decision.amountHelp', { claim: moneyLabel(d.claim) })}</Text>
                {errors.amount !== undefined && (
                  <Text testID="disputeDecision.fieldError.amount" style={styles.fieldError}>
                    {errors.amount === 'overClaim'
                      ? t('disputesAdmin.decision.amountError.overClaim', { claim: moneyLabel(d.claim) })
                      : t('disputesAdmin.decision.amountError.invalid')}
                  </Text>
                )}
              </>
            )}
          </View>

          {withAmount && (
            <View style={styles.infoNote}>
              <InfoCircleIcon />
              <Text style={styles.infoNoteText}>{t('disputesAdmin.decision.walletNotice')}</Text>
            </View>
          )}

          {!stillAllowed && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{t('disputesAdmin.error.invalidStep')}</Text>
            </View>
          )}

          <View style={styles.bottomSpacer} />
        </ScrollView>

        <View style={styles.bottomBar}>
          <TouchableOpacity
            testID="disputeDecision.review"
            style={[styles.primaryBtn, !stillAllowed && styles.disabledBtn]}
            onPress={() => review(d)}
            disabled={!stillAllowed}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.primaryBtnText}>{t('disputesAdmin.decision.review')}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="disputeDecision.cancel" style={styles.secondaryBtn} onPress={onBack} activeOpacity={0.85} accessibilityRole="button">
            <Text style={styles.secondaryBtnText}>{t('disputesAdmin.note.cancel')}</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  }

  let content: React.ReactNode;
  if (!access.mediate) {
    content = (
      <View testID="disputeDecision.state.noAccess" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.noAccess')}</Text>
      </View>
    );
  } else if (detail !== undefined) {
    content = stage === 'done' ? renderDone(detail) : renderForm(detail);
  } else if (live.isLoading) {
    content = (
      <View testID="disputeDecision.state.loading" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.loading')}</Text>
      </View>
    );
  } else {
    content = (
      <TouchableOpacity testID="disputeDecision.state.error" style={styles.stateBox} onPress={live.refresh} activeOpacity={0.8} accessibilityRole="button">
        <Text style={styles.stateText}>{disputeErrorText(live.error) ?? t('disputesAdmin.detail.error')}</Text>
        <Text style={styles.stateRetry}>{t('disputesAdmin.detail.error')}</Text>
      </TouchableOpacity>
    );
  }

  const sendError = attempted && !write.isPending ? disputeErrorText(write.error) : null;

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      {header}
      {content}

      {stage === 'confirm' && body !== null && detail !== undefined && (
        <Modal visible transparent animationType="fade" onRequestClose={closeConfirm}>
          <TouchableWithoutFeedback onPress={closeConfirm}>
            <View style={styles.centerOverlay}>
              <TouchableWithoutFeedback onPress={() => undefined}>
                <View style={styles.confirmCard}>
                  <Text style={styles.confirmTitle}>{decisionText(action, 'confirmTitle')}</Text>
                  <Text style={styles.confirmSubtitle}>{`${orDash(detail.number)} · ${orDash(detail.subject)}`}</Text>

                  <View style={styles.confirmReviewBox}>
                    <Text style={styles.fieldLabel}>{decisionText(action, 'summary')}</Text>
                    <Text style={styles.fieldValueRegular}>{body.resolutionSummary ?? ''}</Text>
                    {body.resolutionAmount !== undefined ? (
                      <Text style={styles.confirmCredit}>
                        {detail.farmerName !== null
                          ? t('disputesAdmin.decision.confirmCredit', { amount: moneyLabel(body.resolutionAmount), farmer: detail.farmerName })
                          : t('disputesAdmin.decision.confirmCreditNoName', { amount: moneyLabel(body.resolutionAmount) })}
                      </Text>
                    ) : (
                      action === 'resolve' && <Text style={styles.fieldValueBold}>{t('disputesAdmin.decision.confirmNoCredit')}</Text>
                    )}
                  </View>

                  {sendError !== null && (
                    <View testID="disputeDecision.error" style={styles.errorBanner}>
                      <Text style={styles.errorBannerText}>{sendError}</Text>
                    </View>
                  )}

                  <View style={styles.confirmBtnRow}>
                    <TouchableOpacity
                      testID="disputeDecision.confirm"
                      style={[styles.primaryBtn, write.isPending && styles.disabledBtn]}
                      onPress={() => confirm(detail)}
                      disabled={write.isPending}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                    >
                      <Text style={styles.primaryBtnText}>{write.isPending ? t('disputesAdmin.decision.sending') : decisionText(action, 'confirm')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity testID="disputeDecision.edit" style={styles.secondaryBtn} onPress={closeConfirm} activeOpacity={0.85} accessibilityRole="button">
                      <Text style={styles.secondaryBtnText}>{t('disputesAdmin.decision.edit')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </Modal>
      )}
    </SafeAreaView>
  );
}
