import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { useTheme, authPalette as P } from '../../theme';
import { Icon } from '@tohfa/mobile-ui';
import { BackButtonIcon } from '../../assets/icons/AssetIcons';
import { validateCrossStepSubmission } from './validation';
import { useRegistrationDraftStore } from '../../storage/registrationDraft';
import type { RegistrationDraft } from '../../storage/registrationDraft';
import { resubmitFarmerApplication, saveFarmerApplicationStep, submitFarmerApplication } from '../../api/registration';
import { formatErrorMessage } from '../../../../shell/api/client';
import { t } from '../../../../i18n/farmer';
import { buildReviewSections } from './step5Review/reviewModel';
import { ReviewSection } from './step5Review/ReviewSection';
import { modelT, s5 } from './step5Review/i18n';
import { styles, HIT_SLOP } from './step5Review/styles';

/**
 * Final review screen. All row building (labels, formatting, masking, uploaded-or-not) lives in
 * `step5Review/reviewModel.ts` as pure functions so it is unit-tested in plain Node; this file only
 * renders that model and owns the submit flow.
 */
interface Step5Props {
  draft: RegistrationDraft;
  onSubmitSuccess: (applicationId: string) => void;
  onBack: () => void;
  onEditStep?: ((step: number) => void) | undefined;
}

export const Step5Review: React.FC<Step5Props> = ({ draft, onSubmitSuccess, onBack, onEditStep }) => {
  const theme = useTheme();
  const { colors } = theme;

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Must default to false: an unticked checkbox is not consent, and a farmer who
  // never touches this box must not have the app record explicit agreement on
  // their behalf.
  const [termsAccepted, setTermsAccepted] = useState(false);
  const resetDraft = useRegistrationDraftStore((s) => s.reset);

  // Rebuilt only when the draft changes (the locale is process-wide and not switched on this screen).
  const sections = useMemo(() => buildReviewSections(draft, modelT), [draft]);

  async function handleSubmit() {
    if (!termsAccepted) {
      setErrorMsg(s5('termsRequired'));
      return;
    }

    // 1. Cross-step validation pass
    const crossCheck = validateCrossStepSubmission(draft);
    if (!crossCheck.valid) {
      setErrorMsg(crossCheck.errors.join(' '));
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      // Safety net: Steps 1-4 already save in the background as the farmer moves through the
      // stepper (RegistrationFlowScreen's updateStepAndAdvance), but a save can silently fail
      // (a network blip) without blocking progress -- by design, so registration keeps working
      // offline. Nothing later ever retries that ONE step's failed save on its own; a farmer who
      // never manually revisits that screen would reach here with data that exists only in the
      // local draft. This is the last point before the point of no return, so re-send every
      // step's current local data one more time. Each call just overwrites that step's own
      // JSONB column with the same data, so re-sending unchanged data is harmless -- and unlike
      // every earlier background save, a failure HERE must stop submission (falls through to
      // the outer catch below), because submitting now would otherwise commit an application the
      // server never fully received.
      const stepsToResave: [number, unknown][] = [
        [1, draft.step1],
        [2, draft.step2],
        [3, draft.step3],
        [4, draft.step4],
      ];
      for (const [step, payload] of stepsToResave) {
        if (payload === undefined) continue;
        await saveFarmerApplicationStep(draft.applicationId, step, payload);
      }

      // Persist the review-step confirmation itself, the same
      // saveFarmerApplicationStep mechanism every earlier step in this flow uses
      // (see RegistrationFlowScreen's updateStepAndAdvance). Step5ReviewData /
      // step5ReviewSchema already exist server-side for exactly this shape, but
      // nothing ever called it. Step 5 is the terminal review step, so this does
      // not advance currentStep -- it only records that the farmer ticked the box.
      // Best-effort, like every other step's background save: a failure here must
      // never block the actual submission below.
      try {
        await saveFarmerApplicationStep(draft.applicationId, 5, { confirmed: termsAccepted });
      } catch (err) {
        console.warn('saveFarmerApplicationStep 5 failed:', err);
      }

      // Unlike the step-5-confirmation save above, a failure HERE must be real: this is the
      // actual submission the farmer is certifying. It used to be swallowed by its own
      // try/catch ("if offline or mock draft ID, still proceed gracefully"), which reset the
      // draft and told the farmer they were done even when the server never received the
      // submission -- indistinguishable from a real success. By the time a farmer reaches
      // Step 5, `draft.applicationId` is already a real server-assigned id (Step 1 blocks
      // advancing to Step 2 until `createFarmerApplication` succeeds -- see
      // RegistrationFlowScreen's `updateStepAndAdvance`), so there is no legitimate
      // placeholder-id case left to special-case here; any failure is a real one and must
      // reach the farmer, not be logged and hidden.
      const res = draft.isResubmit
        ? await resubmitFarmerApplication(draft.applicationId)
        : await submitFarmerApplication(draft.applicationId, `sub-${draft.applicationId}-${Date.now()}`);
      resetDraft();
      onSubmitSuccess(res.id);
    } catch (err) {
      setErrorMsg(
        formatErrorMessage(err, s5('submitFailed')),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.bgLight }]}>
      {/* HEADER */}
      <View style={[styles.header, { backgroundColor: colors.white, borderBottomColor: colors.borderSoft }]}>
        <View style={styles.headerTitleRow}>
          <TouchableOpacity
            activeOpacity={0.7}
            style={[styles.backButtonCircle, { borderColor: colors.borderMedium, backgroundColor: colors.white }]}
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={s5('backA11y')}
          >
            <BackButtonIcon size={20} />
          </TouchableOpacity>
          <View style={styles.headerTitleCol}>
            <Text style={[styles.headerTitle, { color: colors.textDark }]}>{t('farmer.registration.step5')}</Text>
            <Text style={[styles.headerSubtitle, { color: colors.textSubtle }]}>{s5('stepIndicator')}</Text>
          </View>
        </View>

        {/* Progress Bar */}
        <View style={styles.progressRow}>
          {[1, 2, 3, 4, 5].map((s) => (
            <View key={s} style={[styles.progressSegment, { backgroundColor: colors.brandGreen }]} />
          ))}
        </View>
      </View>

      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.scrollContent}>
        {errorMsg ? (
          <View style={[styles.errorBanner, { backgroundColor: P.amber50, borderColor: P.amber200 }]}>
            <Icon name="warning" size={16} color={P.twAmber900} />
            <Text style={[styles.errorBannerText, { color: P.twAmber900 }]}>{errorMsg}</Text>
            <TouchableOpacity
              onPress={() => setErrorMsg(null)}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={s5('dismissA11y')}
            >
              <Icon name="close" size={16} color={P.twAmber900} />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Identity rows never fall back to demo values; see reviewModel.personalSection. */}
        {sections.map((section, index) => (
          <ReviewSection
            key={`${section.key}-${index}`}
            title={section.title}
            step={section.step}
            rows={section.rows}
            onEditStep={onEditStep}
          />
        ))}

        {/* Terms Confirmation Box */}
        <TouchableOpacity
          activeOpacity={0.9}
          style={[styles.termsBox, { backgroundColor: colors.brandGreenLight, borderColor: colors.brandGreen }]}
          onPress={() => setTermsAccepted(!termsAccepted)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: termsAccepted }}
        >
          <View style={[styles.checkbox, { backgroundColor: termsAccepted ? colors.brandGreen : colors.white, borderColor: colors.brandGreen }]}>
            {termsAccepted && <Icon name="check" size={14} color={colors.white} />}
          </View>
          <Text style={[styles.termsText, { color: colors.textDark }]}>{s5('termsConfirm')}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* FOOTER */}
      <View style={[styles.footer, { borderTopColor: colors.borderDivider, backgroundColor: colors.white }]}>
        <TouchableOpacity
          activeOpacity={0.85}
          style={[styles.footerBtn, styles.backButton, { borderColor: colors.brandGreen, backgroundColor: colors.white }]}
          onPress={onBack}
          accessibilityRole="button"
        >
          <Text style={[styles.footerBtnText, { color: colors.brandGreen }]}>{s5('back')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.85}
          style={[styles.footerBtn, styles.nextButton, { backgroundColor: colors.brandGreen, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSubmit}
          disabled={submitting}
          accessibilityRole="button"
          accessibilityState={{ disabled: submitting, busy: submitting }}
          testID="farmer.registration.submitBtn"
        >
          <Text style={[styles.footerBtnText, { color: colors.white }]}>
            {submitting ? s5('submitting') : draft.isResubmit ? t('farmer.registration.resubmit') : s5('submit')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};
