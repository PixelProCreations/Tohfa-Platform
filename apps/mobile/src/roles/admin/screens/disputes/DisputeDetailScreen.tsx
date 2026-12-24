/**
 * Dispute detail: GET /admin/disputes/{id} — the dispute's fields, the
 * mediation timeline (every note, internal ones flagged), the actions its
 * status allows (disputesLogic.allowedActions), and an "Add note" box.
 *
 * The open action sheet is owned by the flow (DisputesFlow) so the Android
 * hardware back can close it before leaving the detail. Each action posts
 * through useMediateDispute (stable Idempotency-Key per dispute + body); on a
 * 2xx the sheet closes, a success banner shows, and the disputes module's
 * queries (this detail and the list) are invalidated.
 */
import React, { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Icon, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { DISPUTE_NOTE_MAX, type MediationAction } from '../../api/disputes';
import { useAddDisputeNote, useDisputeDetail, useMediateDispute } from '../../api/disputesHooks';
import { adminErrorKey } from '../../api/errors';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import { t, type TranslationKey } from '../../i18n';
import { adminColors } from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { DisputeActionSheet } from './DisputeActionSheet';
import { Header, NoAccess } from './DisputesListScreen';
import { actionLabelKey, toDisputeDetailView, validateNote, type DisputeDetailView } from './disputesLogic';
import { DISPUTES_ICON, styles } from './disputesStyles';

export interface DisputeDetailScreenProps {
  disputeId: string;
  allowed: boolean;
  onBack: () => void;
  /** The action whose sheet is open, or null. Owned by the flow for the hardware back. */
  sheetAction: MediationAction | null;
  onOpenSheet: (action: MediationAction) => void;
  onCloseSheet: () => void;
}

function errorText(err: unknown): string | null {
  return err === null || err === undefined ? null : t(adminErrorKey(err));
}

export function DisputeDetailScreen({ disputeId, allowed, onBack, sheetAction, onOpenSheet, onCloseSheet }: DisputeDetailScreenProps) {
  const detail = useDisputeDetail(disputeId, { enabled: allowed });
  const mediate = useMediateDispute({ enabled: allowed });
  const addNote = useAddDisputeNote({ enabled: allowed });
  const [done, setDone] = useState(false);
  const view = detail.dto === undefined ? undefined : toDisputeDetailView(detail.dto);

  const openSheet = (action: MediationAction) => {
    if (mediate.isPending) return;
    mediate.finish();
    setDone(false);
    onOpenSheet(action);
  };

  const closeSheet = () => {
    mediate.finish();
    onCloseSheet();
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />
      <Header title={t('disputes.detail.title')} subtitle={view?.row.reference ?? null} onBack={onBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          allowed ? (
            <RefreshControl refreshing={detail.isRefreshing} onRefresh={detail.refresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
        testID="disputes.detail.scroll"
      >
        {!allowed ? (
          <NoAccess />
        ) : detail.isLoading ? (
          <AdminLoadingState label={t('disputes.state.loading')} variant="detail" screenName="disputeDetail" />
        ) : view === undefined ? (
          <AdminErrorState error={detail.error} onRetry={detail.refresh} />
        ) : (
          <>
            {done ? (
              <View style={styles.successBanner} testID="disputes.success" accessibilityRole="alert">
                <Icon name="check_circle" size={DISPUTES_ICON} color={adminColors.success.text} />
                <Text style={styles.successText}>{t('disputes.success')}</Text>
              </View>
            ) : null}
            <Summary view={view} />
            <Lines view={view} />
            <Actions view={view} busy={mediate.isPending} onAction={openSheet} />
            <Timeline view={view} />
            <AddNote
              isPending={addNote.isPending}
              serverError={errorText(addNote.error)}
              onSend={(note, isInternal, onDone) =>
                addNote.run(disputeId, { note, isInternal }, () => {
                  addNote.finish();
                  onDone();
                })
              }
            />
          </>
        )}
      </ScrollView>

      {sheetAction !== null && view !== undefined ? (
        <DisputeActionSheet
          action={sheetAction}
          row={view.row}
          isPending={mediate.isPending}
          errorText={errorText(mediate.error)}
          onCancel={closeSheet}
          onConfirm={(body) =>
            mediate.run(disputeId, body, () => {
              mediate.finish();
              onCloseSheet();
              setDone(true);
            })
          }
        />
      ) : null}
    </SafeAreaView>
  );
}

function Summary({ view }: { view: DisputeDetailView }) {
  return (
    <View style={styles.section} testID="disputes.detail.summary">
      <View style={styles.cardHead}>
        <View style={styles.cardHeadText}>
          <Text style={styles.reference}>{view.row.reference}</Text>
          <Text style={styles.subject}>{view.row.subject}</Text>
        </View>
        <AdminStatusBadge status={view.row.status} label={view.row.statusLabel} tone={view.row.tone} />
      </View>
      <Text style={styles.sectionHead}>{t('disputes.detail.description')}</Text>
      <Text style={styles.body}>{view.description === '' ? ADMIN_NO_VALUE : view.description}</Text>
    </View>
  );
}

function Lines({ view }: { view: DisputeDetailView }) {
  return (
    <View style={styles.section} testID="disputes.detail.lines">
      <Text style={styles.sectionHead} accessibilityRole="header">
        {t('disputes.detail.section')}
      </Text>
      {view.lines.map((line) => (
        <View key={line.id} style={styles.detailRow} testID={`disputes.detail.${line.id}`}>
          <Text style={styles.detailLabel}>{t(line.label)}</Text>
          <Text style={styles.detailValue}>{line.value ?? ADMIN_NO_VALUE}</Text>
        </View>
      ))}
    </View>
  );
}

function Actions({ view, busy, onAction }: { view: DisputeDetailView; busy: boolean; onAction: (a: MediationAction) => void }) {
  return (
    <View style={styles.section} testID="disputes.detail.actions">
      <Text style={styles.sectionHead} accessibilityRole="header">
        {t('disputes.actions.title')}
      </Text>
      {view.actions.length === 0 ? (
        <Text style={styles.closedText}>{t('disputes.actions.closed')}</Text>
      ) : (
        <View style={styles.actionGrid}>
          {view.actions.map((action) => {
            const fill = action === 'resolve' ? styles.actionBtnSuccess : action === 'start_mediation' ? styles.actionBtnPrimary : null;
            const danger = action === 'dismiss';
            return (
              <TouchableOpacity
                key={action}
                style={[styles.actionBtn, fill, danger && styles.actionBtnDanger, busy && styles.disabled]}
                onPress={() => onAction(action)}
                disabled={busy}
                activeOpacity={0.8}
                accessibilityRole="button"
                testID={`disputes.action.${action}`}
              >
                <Text style={[styles.actionBtnText, fill !== null && styles.actionBtnTextOnFill, danger && styles.actionBtnTextDanger]}>
                  {t(actionLabelKey(action))}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

function Timeline({ view }: { view: DisputeDetailView }) {
  return (
    <View style={styles.section} testID="disputes.detail.timeline">
      <Text style={styles.sectionHead} accessibilityRole="header">
        {t('disputes.timeline.title')}
      </Text>
      {view.notes.length === 0 ? (
        <Text style={styles.closedText}>{t('disputes.timeline.empty')}</Text>
      ) : (
        view.notes.map((note) => (
          <View key={note.id} style={[styles.note, note.isInternal && styles.noteInternal]} testID={`disputes.note.${note.id}`}>
            <View style={styles.noteHead}>
              <Text style={styles.noteByline} numberOfLines={1}>
                {t('disputes.timeline.byline', { author: note.author, date: note.date ?? ADMIN_NO_VALUE })}
              </Text>
              <AdminStatusBadge
                label={t(note.isInternal ? 'disputes.timeline.internal' : 'disputes.timeline.shared')}
                tone={note.isInternal ? 'info' : 'success'}
                size="sm"
              />
            </View>
            <Text style={styles.noteText}>{note.text}</Text>
          </View>
        ))
      )}
    </View>
  );
}

interface AddNoteProps {
  isPending: boolean;
  serverError: string | null;
  onSend: (note: string, isInternal: boolean, onDone: () => void) => void;
}

function AddNote({ isPending, serverError, onSend }: AddNoteProps) {
  const [note, setNote] = useState('');
  // Internal by default, as the API defaults it: a note is shown to the farmer only when the admin says so.
  const [isInternal, setIsInternal] = useState(true);
  const [error, setError] = useState<TranslationKey | null>(null);

  const send = () => {
    if (isPending) return;
    const check = validateNote(note);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    onSend(check.value, isInternal, () => setNote(''));
  };

  return (
    <View style={styles.section} testID="disputes.note">
      <Text style={styles.sectionHead} accessibilityRole="header">
        {t('disputes.note.label')}
      </Text>
      <TextInput
        style={[styles.textArea, error !== null && styles.inputError]}
        value={note}
        onChangeText={setNote}
        placeholder={t('disputes.note.placeholder')}
        placeholderTextColor={adminColors.placeholder}
        multiline
        maxLength={DISPUTE_NOTE_MAX}
        editable={!isPending}
        testID="disputes.note.input"
      />
      <TouchableOpacity
        style={styles.toggleRow}
        onPress={() => setIsInternal((v) => !v)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isInternal }}
        testID="disputes.note.internal"
      >
        <Icon name={isInternal ? 'check_box' : 'check_box_outline_blank'} size={DISPUTES_ICON} color={adminColors.brand} />
        <Text style={styles.toggleText}>{t('disputes.note.internal')}</Text>
      </TouchableOpacity>
      {error === null ? null : (
        <Text style={styles.fieldError} testID="disputes.note.error">
          {t(error, { max: DISPUTE_NOTE_MAX })}
        </Text>
      )}
      {serverError === null ? null : (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{serverError}</Text>
        </View>
      )}
      <TouchableOpacity
        style={[styles.noteSend, isPending && styles.disabled]}
        onPress={send}
        disabled={isPending}
        accessibilityRole="button"
        testID="disputes.note.send"
      >
        {isPending ? <ActivityIndicator size="small" color={adminColors.onBrand} /> : null}
        <Text style={styles.noteSendText}>{t(isPending ? 'disputes.note.sending' : 'disputes.note.send')}</Text>
      </TouchableOpacity>
    </View>
  );
}
