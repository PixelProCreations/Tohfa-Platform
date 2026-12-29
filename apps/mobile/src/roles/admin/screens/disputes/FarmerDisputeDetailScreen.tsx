/**
 * One farmer dispute (BR-331), ported from the design
 * (origin/Superadmin-main screens/dashboard/FarmerDisputeDetailScreen.tsx)
 * onto GET /admin/disputes/{id}. Only what the API holds is drawn: the design's
 * dispute type, category, assigned admin, farmer ID, farm, zone, TOHFA
 * department / representative, masked-contact notice, incident date, expected
 * outcome, attachment viewer and "Request Information" have no backend data
 * and are left out rather than filled with a guess.
 *
 * The steps offered are exactly disputesLogic.allowedActions; the server
 * checks them again. Start mediation is a confirm here (it carries no text);
 * resolve, escalate and dismiss open the decision screen. A toast is shown
 * only from a write's onDone, after the server answered.
 *
 * Sheets and dialogs render only while open (`{open && <Modal …>}`) and claim
 * hardware back through `backRef` so back closes them before the flow pops.
 */
import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { isDisputeStatus, type DisputeDetailView, type MediationAction } from '../../api/disputes';
import { useAddDisputeNote, useAdminDispute, useMediateDispute } from '../../api/disputesHooks';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { roleLabel } from '../dashboard/system-settings/systemSettingsLogic';
import { BackArrowIcon, DocumentFileIcon, InfoCircleIcon } from './DisputeIcons';
import type { DisputeDetailScreenProps } from './disputesFlowTypes';
import {
  actionLabel,
  dateTimeLabel,
  dayLabel,
  disputeErrorText,
  linkedRecordLabel,
  moneyLabel,
  noteSavedToast,
  orDash,
  startedToast,
  statusLabel,
  statusTone,
} from './disputesLabels';
import { allowedActions, canAddNote, DISPUTE_STEPS, escalatedNeedsSettle, validateNote } from './disputesLogic';
import { styles } from './disputesStyles';

/** RESOLVED and DISMISSED: a known status that allows no further step. */
function isFinal(status: string): boolean {
  return isDisputeStatus(status) && DISPUTE_STEPS[status].length === 0;
}

function actionStyle(action: MediationAction) {
  switch (action) {
    case 'start_mediation':
    case 'resolve':
      return { button: styles.primaryActionBtn, text: styles.primaryActionBtnText };
    case 'dismiss':
      return { button: styles.dangerActionBtn, text: styles.dangerActionBtnText };
    default:
      return { button: styles.fullOutlineActionBtn, text: styles.outlineActionBtnText };
  }
}

export function FarmerDisputeDetailScreen({ disputeId, access, backRef, showToast, onViewTimeline, onDecide, onBack }: DisputeDetailScreenProps) {
  const live = useAdminDispute(disputeId, { enabled: access.mediate });
  const mediate = useMediateDispute({ enabled: access.mediate });
  const noteWrite = useAddDisputeNote({ enabled: access.mediate });

  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteInternal, setNoteInternal] = useState(true);
  const [noteInvalid, setNoteInvalid] = useState(false);
  const [startOpen, setStartOpen] = useState(false);

  const closeNote = () => {
    // A note in flight finishes first, so its answer is not lost.
    if (noteWrite.isPending) return;
    setNoteOpen(false);
    setNoteText('');
    setNoteInternal(true);
    setNoteInvalid(false);
    noteWrite.finish();
  };
  const closeStart = () => {
    if (mediate.isPending) return;
    setStartOpen(false);
    mediate.finish();
  };

  // Back closes an open sheet or dialog first; otherwise the flow pops.
  useEffect(() => {
    const claim = () => {
      if (noteOpen) {
        closeNote();
        return true;
      }
      if (startOpen) {
        closeStart();
        return true;
      }
      return false;
    };
    backRef.current = claim;
    return () => {
      if (backRef.current === claim) backRef.current = null;
    };
  });

  // Leaving the screen abandons any write it started (fresh key, no stale error next time).
  const finishers = useRef({ note: noteWrite.finish, mediate: mediate.finish });
  useEffect(() => {
    finishers.current = { note: noteWrite.finish, mediate: mediate.finish };
  });
  useEffect(
    () => () => {
      finishers.current.note();
      finishers.current.mediate();
    },
    [],
  );

  const detail = live.detail;

  const openNote = () => {
    setNoteText('');
    setNoteInternal(true);
    setNoteInvalid(false);
    noteWrite.finish();
    setNoteOpen(true);
  };

  const saveNote = (d: DisputeDetailView) => {
    const check = validateNote({ text: noteText, internal: noteInternal });
    if (!check.ok) {
      setNoteInvalid(true);
      return;
    }
    setNoteInvalid(false);
    noteWrite.run(disputeId, check.body, () => {
      setNoteOpen(false);
      setNoteText('');
      setNoteInternal(true);
      noteWrite.finish();
      showToast(noteSavedToast(d.number));
    });
  };

  const confirmStart = (d: DisputeDetailView) => {
    mediate.run(disputeId, { action: 'start_mediation' }, () => {
      setStartOpen(false);
      mediate.finish();
      showToast(startedToast(d.number));
    });
  };

  const onAction = (action: MediationAction) => {
    if (action === 'start_mediation') {
      mediate.finish();
      setStartOpen(true);
      return;
    }
    onDecide(action);
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          testID="disputeDetail.back"
          style={styles.backBtn}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('disputesAdmin.back')}
        >
          <BackArrowIcon />
        </TouchableOpacity>
        <View style={styles.headerTitleBlock}>
          <Text style={styles.headerTitle}>{t('disputesAdmin.detail.title')}</Text>
          {detail !== undefined && <Text style={styles.headerSubtitle}>{`${orDash(detail.number)} · ${statusLabel(detail.status)}`}</Text>}
        </View>
      </View>
    </View>
  );

  let body: React.ReactNode;
  if (!access.mediate) {
    body = (
      <View testID="disputeDetail.state.noAccess" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.noAccess')}</Text>
      </View>
    );
  } else if (detail !== undefined) {
    body = renderDetail(detail);
  } else if (live.isLoading) {
    body = (
      <View testID="disputeDetail.state.loading" style={styles.stateBox}>
        <Text style={styles.stateText}>{t('disputesAdmin.detail.loading')}</Text>
      </View>
    );
  } else {
    body = (
      <TouchableOpacity testID="disputeDetail.state.error" style={styles.stateBox} onPress={live.refresh} activeOpacity={0.8} accessibilityRole="button">
        <Text style={styles.stateText}>{disputeErrorText(live.error) ?? t('disputesAdmin.detail.error')}</Text>
        <Text style={styles.stateRetry}>{t('disputesAdmin.detail.error')}</Text>
      </TouchableOpacity>
    );
  }

  function renderDetail(d: DisputeDetailView) {
    const tone = statusTone(d.status);
    const actions = allowedActions(d.status, access);
    const hasDecision = d.summary !== null || d.settled !== null;
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
        {/* Dispute Overview */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.overview')}</Text>
        <View style={styles.card}>
          <View style={styles.twoColRow}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.number')}</Text>
              <Text style={styles.fieldValueBold}>{orDash(d.number)}</Text>
            </View>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.status')}</Text>
              <View style={styles.badgesRow}>
                <View style={[styles.badgePill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.badgeText, { color: tone.text }]}>{statusLabel(d.status)}</Text>
                </View>
              </View>
            </View>
          </View>
          <View style={styles.fullWidthField}>
            <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.subject')}</Text>
            <Text style={styles.fieldValueBold}>{orDash(d.subject)}</Text>
          </View>
          <View style={styles.twoColRowLast}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.created')}</Text>
              <Text style={styles.fieldValueBold}>{dayLabel(d.createdAt)}</Text>
            </View>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.updated')}</Text>
              <Text style={styles.fieldValueBold}>{dayLabel(d.updatedAt)}</Text>
            </View>
          </View>
        </View>

        {/* Farmer */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.farmer')}</Text>
        <View style={styles.card}>
          <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.farmerName')}</Text>
          <Text style={styles.fieldValueBold}>{orDash(d.farmerName)}</Text>
        </View>

        {/* Dispute Description */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.description')}</Text>
        <View style={styles.card}>
          <Text style={styles.fieldValueRegular}>{d.description ?? t('disputesAdmin.notProvided')}</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.twoColRowLast}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.linked')}</Text>
              <Text style={styles.fieldValueBold}>{linkedRecordLabel(d.purchaseOrderId, d.orderId)}</Text>
            </View>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>{t('disputesAdmin.detail.claim')}</Text>
              <Text style={styles.fieldValueBold}>{d.claim === null ? t('disputesAdmin.detail.noClaim') : moneyLabel(d.claim)}</Text>
            </View>
          </View>
        </View>

        {/* Latest decision (the API keeps only the latest one) */}
        {hasDecision && (
          <View style={styles.resolutionBox}>
            <Text style={styles.resolutionTitle}>{t('disputesAdmin.detail.decision')}</Text>
            {d.summary !== null && <Text style={styles.resolutionBody}>{d.summary}</Text>}
            {d.settled !== null && <Text style={styles.resolutionBody}>{t('disputesAdmin.detail.settled', { amount: moneyLabel(d.settled) })}</Text>}
            {d.mediatedAt !== null && <Text style={styles.resolutionBody}>{t('disputesAdmin.detail.decisionAt', { date: dateTimeLabel(d.mediatedAt) })}</Text>}
          </View>
        )}

        {/* Evidence: file names only; the app has no viewer for them yet. */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.evidence')}</Text>
        {d.evidence.length > 0 ? (
          <View style={styles.evidenceList}>
            {d.evidence.map((name, index) => (
              <View key={`${name}-${index}`} style={styles.attachmentCard}>
                <View style={styles.attachmentIconBox}>
                  <DocumentFileIcon />
                </View>
                <Text style={styles.attachmentTitle}>{name}</Text>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.emptyText}>{t('disputesAdmin.detail.noEvidence')}</Text>
          </View>
        )}

        {/* Admin Notes */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.notes')}</Text>
        <View style={styles.card}>
          {d.notes.length === 0 ? (
            <Text style={styles.emptyText}>{t('disputesAdmin.detail.noNotes')}</Text>
          ) : (
            d.notes.map((n) => (
              <View key={n.id} style={styles.noteBlock}>
                <Text style={styles.adminNoteBody}>{n.note}</Text>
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

        {/* Actions */}
        <Text style={styles.sectionHeader}>{t('disputesAdmin.detail.actions')}</Text>
        <View style={styles.actionsTopRow}>
          <TouchableOpacity testID="disputeDetail.timeline" style={styles.outlineActionBtn} onPress={onViewTimeline} activeOpacity={0.8} accessibilityRole="button">
            <Text style={styles.outlineActionBtnText}>{t('disputesAdmin.detail.viewTimeline')}</Text>
          </TouchableOpacity>
          {canAddNote(access) && (
            <TouchableOpacity testID="disputeDetail.addNote" style={styles.outlineActionBtn} onPress={openNote} activeOpacity={0.8} accessibilityRole="button">
              <Text style={styles.outlineActionBtnText}>{t('disputesAdmin.detail.addNote')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {escalatedNeedsSettle(d.status, access) && (
          <View style={styles.infoNote}>
            <InfoCircleIcon />
            <Text style={styles.infoNoteText}>{t('disputesAdmin.detail.escalatedNeedsSettle')}</Text>
          </View>
        )}
        {isFinal(d.status) && (
          <View style={styles.infoNote}>
            <InfoCircleIcon />
            <Text style={styles.infoNoteText}>{t('disputesAdmin.detail.closed')}</Text>
          </View>
        )}

        {actions.map((action) => {
          const look = actionStyle(action);
          return (
            <TouchableOpacity
              key={action}
              testID={`disputeDetail.action.${action}`}
              style={look.button}
              onPress={() => onAction(action)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={look.text}>{actionLabel(action)}</Text>
            </TouchableOpacity>
          );
        })}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    );
  }

  const noteError = disputeErrorText(noteWrite.error);
  const startError = disputeErrorText(mediate.error);

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      {header}
      {body}

      {/* Add Note sheet */}
      {noteOpen && detail !== undefined && (
        <Modal visible transparent animationType="slide" onRequestClose={closeNote}>
          <KeyboardAvoidingView style={styles.sheetKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <TouchableWithoutFeedback onPress={closeNote}>
              <View style={styles.bottomSheetOverlay}>
                <TouchableWithoutFeedback onPress={() => undefined}>
                  <View style={styles.bottomSheetCard}>
                    <Text style={styles.bottomSheetTitle}>{t('disputesAdmin.note.title')}</Text>

                    <Text style={styles.formFieldLabel}>
                      {t('disputesAdmin.note.label')} <Text style={styles.requiredStar}>*</Text>
                    </Text>
                    <TextInput
                      testID="disputeNote.input"
                      style={styles.textarea}
                      placeholder={t('disputesAdmin.note.placeholder')}
                      placeholderTextColor={adminColors.placeholder}
                      multiline
                      value={noteText}
                      onChangeText={(v) => {
                        setNoteText(v);
                        if (noteInvalid) setNoteInvalid(false);
                      }}
                    />
                    {noteInvalid && <Text style={styles.fieldError}>{t('disputesAdmin.note.error')}</Text>}

                    <Text style={styles.formFieldLabel}>{t('disputesAdmin.note.visibility')}</Text>
                    <View style={styles.chipsWrap}>
                      <TouchableOpacity
                        testID="disputeNote.visibility.internal"
                        style={[styles.filterChip, noteInternal && styles.filterChipActive]}
                        onPress={() => setNoteInternal(true)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ selected: noteInternal }}
                      >
                        <Text style={[styles.filterChipText, noteInternal && styles.filterChipTextActive]}>{t('disputesAdmin.note.internal')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="disputeNote.visibility.shared"
                        style={[styles.filterChip, !noteInternal && styles.filterChipActive]}
                        onPress={() => setNoteInternal(false)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ selected: !noteInternal }}
                      >
                        <Text style={[styles.filterChipText, !noteInternal && styles.filterChipTextActive]}>{t('disputesAdmin.note.shared')}</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.helpText}>{t('disputesAdmin.note.visibilityHelp')}</Text>

                    {noteError !== null && (
                      <View style={styles.errorBanner}>
                        <Text style={styles.errorBannerText}>{noteError}</Text>
                      </View>
                    )}

                    <View style={styles.sheetButtonsRow}>
                      <TouchableOpacity
                        testID="disputeNote.save"
                        style={[styles.sheetButton, styles.sheetButtonPrimary, noteWrite.isPending && styles.disabledBtn]}
                        onPress={() => saveNote(detail)}
                        disabled={noteWrite.isPending}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.sheetButtonText, styles.sheetButtonTextPrimary]}>
                          {noteWrite.isPending ? t('disputesAdmin.note.saving') : t('disputesAdmin.note.save')}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity testID="disputeNote.cancel" style={styles.sheetButton} onPress={closeNote} activeOpacity={0.8} accessibilityRole="button">
                        <Text style={styles.sheetButtonText}>{t('disputesAdmin.note.cancel')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableWithoutFeedback>
              </View>
            </TouchableWithoutFeedback>
          </KeyboardAvoidingView>
        </Modal>
      )}

      {/* Start mediation confirm */}
      {startOpen && detail !== undefined && (
        <Modal visible transparent animationType="fade" onRequestClose={closeStart}>
          <TouchableWithoutFeedback onPress={closeStart}>
            <View style={styles.centerOverlay}>
              <TouchableWithoutFeedback onPress={() => undefined}>
                <View style={styles.confirmCard}>
                  <Text style={styles.confirmTitle}>{t('disputesAdmin.start.title')}</Text>
                  <Text style={styles.confirmSubtitle}>{t('disputesAdmin.start.body', { number: orDash(detail.number) })}</Text>
                  {startError !== null && (
                    <View style={styles.errorBanner}>
                      <Text style={styles.errorBannerText}>{startError}</Text>
                    </View>
                  )}
                  <View style={styles.confirmBtnRow}>
                    <TouchableOpacity
                      testID="disputeStart.confirm"
                      style={[styles.primaryBtn, mediate.isPending && styles.disabledBtn]}
                      onPress={() => confirmStart(detail)}
                      disabled={mediate.isPending}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                    >
                      <Text style={styles.primaryBtnText}>{mediate.isPending ? t('disputesAdmin.start.sending') : t('disputesAdmin.start.confirm')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity testID="disputeStart.cancel" style={styles.secondaryBtn} onPress={closeStart} activeOpacity={0.85} accessibilityRole="button">
                      <Text style={styles.secondaryBtnText}>{t('disputesAdmin.start.cancel')}</Text>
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
