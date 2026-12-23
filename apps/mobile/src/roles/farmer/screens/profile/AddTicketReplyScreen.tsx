import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import Svg, { Circle, Path } from 'react-native-svg';
import { authPalette as P, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { t } from '../../../../i18n/farmer';
import {
  addMySupportTicketMessage,
  getMySupportTicket,
  SUPPORT_FORM_TEXT_MAX,
  SUPPORT_MAX_ATTACHMENTS,
  type FarmerSupportTicketSummary,
  type UploadedSupportAttachment,
} from '../../api/supportTickets';
import {
  ClipboardTicketIcon,
  CopySvg,
  PaperclipSvg,
  SendPlaneSvg,
  SupportAttachmentCard,
  SupportFileUploadZone,
  SupportScreenHeader,
  SupportStatusPill,
} from './support/supportComponents';
import { pickAndUploadSupportAttachment } from './support/supportAttachmentPicker';

export interface AddTicketReplyScreenProps {
  ticketId: string;
  onBack: () => void;
  onViewTicketDetails: (ticketId: string) => void;
  onCloseSuccess: () => void;
}

function SuccessPlaneIllustration() {
  return (
    <View style={successStyles.badgeWrap}>
      <View style={successStyles.circleBg}>
        <SendPlaneSvg size={32} color={P.greenDeep1} />
      </View>
      <View style={successStyles.checkDot}>
        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
          <Path d="M20 6 9 17l-5-5" stroke={P.weatherCloudWhite} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
    </View>
  );
}

const successStyles = StyleSheet.create({
  badgeWrap: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBg: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: P.greenTint3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDot: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: P.weatherCloudWhite,
  },
});

export function AddTicketReplyScreen({
  ticketId,
  onBack,
  onViewTicketDetails,
  onCloseSuccess,
}: AddTicketReplyScreenProps): React.JSX.Element {
  const [ticket, setTicket] = useState<FarmerSupportTicketSummary | null>(null);
  const [replyText, setReplyText] = useState('');
  const [attachments, setAttachments] = useState<UploadedSupportAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getMySupportTicket(ticketId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTicket(res.ticket);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [ticketId]);

  const handlePickAttachment = async () => {
    if (attachments.length >= SUPPORT_MAX_ATTACHMENTS || uploadingFile) return;
    setFormError(null);
    setUploadingFile(true);
    try {
      const result = await pickAndUploadSupportAttachment(attachments.length + 1);
      if (result.kind === 'ok') {
        setAttachments((prev) => [...prev, result.attachment]);
      } else if (result.kind === 'error') {
        setFormError(result.message);
      }
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSendReply = async () => {
    if (submitting || uploadingFile) return;
    setFormError(null);
    const clean = replyText.trim();
    if (!clean) {
      setFormError(t('farmer.support.reply.errorEmpty'));
      return;
    }

    try {
      setSubmitting(true);
      await addMySupportTicketMessage(ticketId, {
        message: clean,
        attachments: attachments.map((a) => ({ uploadId: a.uploadId, fileName: a.fileName })),
      });
      setSentSuccess(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('farmer.support.reply.sendFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const displayNumber = ticket?.ticketNumber ?? '—';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      <SupportScreenHeader
        title={t('farmer.support.reply.title')}
        subtitle={t('farmer.support.reply.subtitle')}
        onBack={onBack}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Ticket Summary Header Card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryTopRow}>
            <View>
              <Text style={styles.ticketIdLabel}>{t('farmer.support.detail.ticketIdLabel')}</Text>
              <View style={styles.ticketNumberRow}>
                <Text style={styles.ticketNumber}>{displayNumber}</Text>
                {ticket ? (
                  <TouchableOpacity
                    onPress={() => {
                      void Share.share({ message: ticket.ticketNumber }).catch(() => undefined);
                    }}
                    style={styles.copyBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.support.detail.copyId')}
                  >
                    <CopySvg size={16} color={P.greenDeep1} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            {ticket ? <SupportStatusPill status={ticket.status} /> : null}
          </View>
          <View style={styles.divider} />
          <Text style={styles.subjectText} numberOfLines={2}>
            {ticket?.subject ?? '—'}
          </Text>
        </View>

        {/* Your Reply */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.reply.fieldLabel')} <Text style={styles.requiredMark}>*</Text>
        </Text>
        <View style={styles.textAreaWrap}>
          <TextInput
            value={replyText}
            onChangeText={setReplyText}
            maxLength={SUPPORT_FORM_TEXT_MAX}
            multiline
            placeholder={t('farmer.support.reply.placeholder')}
            placeholderTextColor={P.stoneMuted}
            style={styles.textArea}
            textAlignVertical="top"
            accessibilityLabel={t('farmer.support.reply.fieldLabel')}
            testID="farmer-support-reply-input"
          />
          <Text style={styles.charCounter}>{`${replyText.length} / ${SUPPORT_FORM_TEXT_MAX}`}</Text>
        </View>

        {/* Add Attachments */}
        <Text style={styles.fieldLabel}>
          {t('farmer.support.attachments.title')}{' '}
          <Text style={styles.optionalTag}>{t('farmer.support.attachments.optional')}</Text>
        </Text>
        <Text style={styles.fieldHelper}>{t('farmer.support.attachments.helper')}</Text>

        <SupportFileUploadZone
          onPress={handlePickAttachment}
          uploading={uploadingFile}
          count={attachments.length}
        />

        {attachments.length > 0 ? (
          <View style={styles.attachedBox}>
            <View style={styles.attachedHeaderRow}>
              <PaperclipSvg size={16} color={P.greenDeep1} />
              <Text style={styles.attachedHeaderText}>
                {t('farmer.support.attachments.attachedFilesCount', {
                  count: attachments.length,
                  max: SUPPORT_MAX_ATTACHMENTS,
                })}
              </Text>
            </View>
            <View style={styles.attachedList}>
              {attachments.map((att) => (
                <SupportAttachmentCard
                  key={att.uploadId}
                  fileName={att.fileName}
                  mimeType={att.mimeType}
                  sizeBytes={att.sizeBytes}
                  onRemove={() =>
                    setAttachments((prev) => prev.filter((item) => item.uploadId !== att.uploadId))
                  }
                />
              ))}
            </View>
          </View>
        ) : null}

        {formError ? (
          <View style={styles.errorBanner} testID="farmer-support-reply-error">
            <Text style={styles.errorText}>{formError}</Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom Sticky Action Row */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          testID="farmer-support-reply-cancel-btn"
        >
          <Text style={styles.cancelBtnText}>{t('farmer.common.cancel')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.sendBtn, (submitting || uploadingFile) && styles.sendBtnDisabled]}
          onPress={handleSendReply}
          disabled={submitting || uploadingFile}
          activeOpacity={0.85}
          accessibilityRole="button"
          testID="farmer-support-send-reply-btn"
        >
          {submitting ? (
            <ActivityIndicator color={P.weatherCloudWhite} />
          ) : (
            <>
              <SendPlaneSvg size={17} color={P.weatherCloudWhite} />
              <Text style={styles.sendBtnText}>{t('farmer.support.reply.sendBtn')}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Reply Sent Successfully Modal */}
      <Modal
        visible={sentSuccess}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setSentSuccess(false);
          onCloseSuccess();
        }}
      >
        <View style={styles.modalBackdrop} testID="farmer-support-reply-success-modal">
          <View style={styles.modalCard}>
            <TouchableOpacity
              style={styles.modalCloseX}
              onPress={() => {
                setSentSuccess(false);
                onCloseSuccess();
              }}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.common.close')}
            >
              <Text style={styles.modalCloseXText}>✕</Text>
            </TouchableOpacity>

            <SuccessPlaneIllustration />

            <Text style={styles.modalTitle}>{t('farmer.support.reply.successTitle')}</Text>
            <Text style={styles.modalSubtitle}>{t('farmer.support.reply.successBody')}</Text>

            <View style={styles.ticketIdPill}>
              <ClipboardTicketIcon size={18} color={P.greenDeep1} />
              <Text style={styles.ticketIdPillLabel}>{t('farmer.support.detail.ticketIdLabel')}</Text>
              <Text style={styles.ticketIdPillValue}>{displayNumber}</Text>
            </View>

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={() => {
                setSentSuccess(false);
                onViewTicketDetails(ticketId);
              }}
              activeOpacity={0.85}
              testID="farmer-support-success-view-details-btn"
            >
              <Text style={styles.modalPrimaryText}>{t('farmer.support.reply.viewDetailsBtn')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => {
                setSentSuccess(false);
                onCloseSuccess();
              }}
              activeOpacity={0.85}
              testID="farmer-support-success-close-btn"
            >
              <Text style={styles.modalSecondaryText}>{t('farmer.common.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  summaryCard: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    gap: spacing.md,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  ticketIdLabel: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  ticketNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
  },
  ticketNumber: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  copyBtn: {
    padding: spacing.xs,
  },
  divider: {
    height: 1,
    backgroundColor: P.borderGreyLight,
  },
  subjectText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  fieldLabel: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  requiredMark: {
    color: P.twRed600,
  },
  optionalTag: {
    color: P.greyMid1,
    fontWeight: weights.regular,
  },
  fieldHelper: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginBottom: spacing.smMd,
    marginTop: -2,
    lineHeight: 17,
  },
  textAreaWrap: {
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.sageBorder,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  textArea: {
    minHeight: 120,
    fontSize: typography.body,
    color: P.nearBlackDark2,
  },
  charCounter: {
    textAlign: 'right',
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: spacing.xs,
  },
  attachedBox: {
    marginTop: spacing.md,
    backgroundColor: P.greenTint3,
    borderRadius: radius.xl,
    padding: spacing.md,
    gap: spacing.sm,
  },
  attachedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  attachedHeaderText: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  attachedList: {
    gap: spacing.sm,
  },
  errorBanner: {
    marginTop: spacing.md,
    backgroundColor: P.red50,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: P.twRed200,
  },
  errorText: {
    fontSize: typography.bodySmall,
    color: P.twRed700,
    fontWeight: weights.semibold,
  },
  bottomBar: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: P.borderGreyLight,
    backgroundColor: P.weatherCloudWhite,
  },
  cancelBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET + 6,
    borderRadius: radius.xl,
    borderWidth: 1.5,
    borderColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.weatherCloudWhite,
  },
  cancelBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
  sendBtn: {
    flex: 1.35,
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET + 6,
    borderRadius: radius.xl,
    backgroundColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.65,
  },
  sendBtnText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.weatherCloudWhite,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: radius.xl + 4,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  modalCloseX: {
    position: 'absolute',
    right: spacing.mdLg,
    top: spacing.mdLg,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: P.creamTint1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseXText: {
    fontSize: typography.body,
    color: P.nearBlackDark2,
    fontWeight: weights.bold,
  },
  modalTitle: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: typography.body,
    color: P.greyMid1,
    textAlign: 'center',
    lineHeight: 20,
  },
  ticketIdPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: P.greenTint3,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.mdLg,
    paddingVertical: spacing.md,
    width: '100%',
    justifyContent: 'center',
  },
  ticketIdPillLabel: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  ticketIdPillValue: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.nearBlackDark2,
  },
  modalPrimaryBtn: {
    width: '100%',
    minHeight: MIN_TOUCH_TARGET + 6,
    borderRadius: radius.pill,
    backgroundColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  modalPrimaryText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.weatherCloudWhite,
  },
  modalSecondaryBtn: {
    width: '100%',
    minHeight: MIN_TOUCH_TARGET + 6,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: P.greenDeep1,
    backgroundColor: P.weatherCloudWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryText: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: P.greenDeep1,
  },
});
