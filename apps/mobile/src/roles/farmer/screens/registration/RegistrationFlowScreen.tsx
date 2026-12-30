import React, { useState } from 'react';
import { View, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Icon, SkeletonScreen } from '@tohfa/mobile-ui';
import { BackButtonIcon } from '../../assets/icons/AssetIcons';
import { useTheme, authPalette, typography } from '../../theme';
import { Step1Personal } from './Step1Personal';
import { Step2FarmDetails } from './Step2FarmDetails';
import { Step3Location } from './Step3Location';
import { Step4Documents } from './Step4Documents';
import { Step5Review } from './Step5Review';
import {
  hasServerApplication,
  isNewApplicant,
  stepInitialData,
  useRegistrationDraftStore,
  type Step1PersonalData,
} from '../../storage/registrationDraft';
import {
  createFarmerApplication,
  getFarmerApplicationDraft,
  saveFarmerApplicationStep,
} from '../../api/registration';
import { ApiError, formatErrorMessage } from '../../../../shell/api/client';
import { getLocale, t } from '../../../../i18n/farmer';

interface RegistrationFlowProps {
  onNavigate: (screen: 'ApplicationStatus' | 'Welcome', params?: Record<string, string | number | undefined>) => void;
  onBack?: () => void;
}

const STEP_TITLES: Record<number, string> = {
  1: 'Personal Details',
  2: 'Farm Details',
  3: 'Location & Map',
  4: 'Documents & Certificates',
  5: 'Review & Submit',
};

export const RegistrationFlowScreen: React.FC<RegistrationFlowProps> = ({ onNavigate, onBack }) => {
  const theme = useTheme();
  const { colors } = theme;
  const [apiError, setApiError] = useState<string | null>(null);

  // `persist` restores `draft` from AsyncStorage asynchronously; `hasHydrated` flips true once
  // that restore has settled (found a draft, found nothing, or failed) -- see
  // `storage/registrationDraft.ts`'s `onRehydrateStorage`. Replaces the old manual `loading`
  // state + cold-start effect, which called a broken `getRegistrationDraft()`/
  // `saveRegistrationDraft()` pair backed by a `localStorage` global that doesn't exist in RN.
  const hasHydrated = useRegistrationDraftStore((s) => s.hasHydrated);
  const draft = useRegistrationDraftStore((s) => s.draft);
  const setApplicationId = useRegistrationDraftStore((s) => s.setApplicationId);
  const updateStepAndAdvanceInStore = useRegistrationDraftStore((s) => s.updateStepAndAdvance);
  const goBackInStore = useRegistrationDraftStore((s) => s.goBack);
  const restoreFullDraft = useRegistrationDraftStore((s) => s.restoreFullDraft);
  const editStepFromReview = useRegistrationDraftStore((s) => s.editStepFromReview);
  const saveStepInProgress = useRegistrationDraftStore((s) => s.saveStepInProgress);
  const startNewApplicant = useRegistrationDraftStore((s) => s.startNewApplicant);

  async function updateStepAndAdvance(step: number, payload: unknown) {
    let currentAppId = draft.applicationId;
    let startingNewApplicant = false;
    setApiError(null);

    // Bug sheet (step 4 said "already uploaded" with nothing uploaded): the local draft is one
    // per device, so a second person registering on it inherited the first one's application id
    // and step-4 files, and step 1 even PATCHed the new number onto the old application. A
    // different number is a different applicant (`farmer_applications.mobile` is fixed at create,
    // BR-33): start a fresh application for it.
    if (step === 1 && isNewApplicant(draft, (payload as Step1PersonalData).mobile ?? '')) {
      // Reset only AFTER the new application is created, so a failed create keeps the old draft.
      startingNewApplicant = true;
      currentAppId = 'draft-temp';
    }

    // When step 1 completes, create the real application draft on server
    if (step === 1 && (currentAppId === 'draft-temp' || currentAppId.startsWith('app-'))) {
      const step1 = payload as Step1PersonalData;
      try {
        const appRes = await createFarmerApplication({
          mobile: step1.mobile!,
          fullName: step1.fullName!,
          // The language the farmer is using the app in, not always English.
          preferredLocale: getLocale(),
        });
        if (appRes?.id) {
          currentAppId = appRes.id;
          if (startingNewApplicant) startNewApplicant();
          setApplicationId(currentAppId);
        }
      } catch (err) {
        // A live (non-terminal) application already exists for this mobile number -- the
        // farmer lost their local draft (reinstall, cleared storage, new device) and is
        // re-registering. The server's 409 carries the existing application's id in
        // `problem.meta` specifically so this path can recover it instead of dead-ending
        // (see `getFarmerApplicationDraft`'s docblock in `api/registration.ts`).
        const recoverableId =
          err instanceof ApiError && err.is('CONFLICT') && typeof err.problem.meta?.['applicationId'] === 'string'
            ? (err.problem.meta['applicationId'] as string)
            : null;

        if (recoverableId !== null) {
          try {
            const existingDraft = await getFarmerApplicationDraft(recoverableId);
            restoreFullDraft({
              applicationId: existingDraft.id,
              currentStep: existingDraft.currentStep,
              step1Personal: existingDraft.step1Personal,
              step2FarmDetails: existingDraft.step2FarmDetails,
              step3Location: existingDraft.step3Location,
              step4Documents: existingDraft.step4Documents,
            });

            if (!existingDraft.isDraft) {
              // `isDraft` false means the farmer already finished the 5-step form and called
              // submit -- `status` has moved into the review pipeline (DOCS_REVIEW,
              // FARM_VERIFICATION, ...) and there are no more steps to fill in. This mirrors
              // exactly what Step5Review's own `onSubmitSuccess` does right after a real
              // submit succeeds, just re-triggered from the recovered id instead of a fresh
              // one. `status` itself is not the right signal here -- see
              // `FullDraftResponse.isDraft`'s docblock for why.
              onNavigate('ApplicationStatus', { applicationId: existingDraft.id });
            }
            // Still drafting: `restoreFullDraft` already set `draft.currentStep` to wherever
            // the server left off, so this screen's own step-rendering below resumes there
            // exactly as it would for a normal in-progress draft.
            return;
          } catch (recoverErr) {
            console.warn('getFarmerApplicationDraft failed while recovering from CONFLICT:', recoverErr);
            const msg = formatErrorMessage(
              recoverErr,
              'Failed to create application. Please check your connection and try again.',
            );
            setApiError(msg);
            // Do not advance to Step 2 -- recovery failed and there is no usable application id.
            return;
          }
        }

        const msg = formatErrorMessage(err, 'Failed to create application. Please check your connection and try again.');
        setApiError(msg);
        console.warn('createFarmerApplication failed:', err);
        // Do not advance to Step 2 if server draft creation fails!
        return;
      }
    }

    if (currentAppId !== draft.applicationId) {
      setApplicationId(currentAppId);
    }
    updateStepAndAdvanceInStore(step, payload);

    // Persist step to server in background if we have a real app ID
    if (hasServerApplication({ applicationId: currentAppId })) {
      try {
        await saveFarmerApplicationStep(currentAppId, step, payload);
      } catch (err) {
        const msg = formatErrorMessage(err, `Failed to save Step ${step}. Your data is kept locally.`);
        setApiError(msg);
        console.warn(`saveFarmerApplicationStep ${step} failed:`, err);
      }
    }
  }

  function handleBack() {
    if (draft.currentStep <= 1) {
      if (onBack) onBack();
      else onNavigate('Welcome');
      return;
    }
    goBackInStore();
  }

  if (!hasHydrated) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: theme.colors.surface }]}>
        <SkeletonScreen variant="detail" screenName="RegistrationFlowScreen" />
      </View>
    );
  }

  const stepTitle = STEP_TITLES[draft.currentStep] ?? 'Personal Details';

  return (
    <View style={[styles.container, { backgroundColor: colors.bgLight }]}>
      {/* API error banner — dismissible, shown above the step header */}
      {apiError ? (
        <View style={[styles.apiBanner, { backgroundColor: authPalette.amber50, borderColor: authPalette.amber200 }]}>
          <Icon name="warning" size={16} color={authPalette.twAmber900} />
          <Text style={[styles.apiBannerText, { color: authPalette.twAmber900 }]}>{apiError}</Text>
          <TouchableOpacity onPress={() => setApiError(null)}>
            <Icon name="close" size={16} color={authPalette.twAmber900} />
          </TouchableOpacity>
        </View>
      ) : draft.isResubmit ? (
        <View style={[styles.apiBanner, { backgroundColor: authPalette.amber50, borderColor: authPalette.amber200 }]} testID="farmer.registration.resubmitBanner">
          <Icon name="info" size={16} color={authPalette.twAmber900} />
          <Text style={[styles.apiBannerText, { color: authPalette.twAmber900 }]}>{t('farmer.registration.resubmitBanner')}</Text>
        </View>
      ) : null}
      {/* Branding Spec Header */}
      {draft.currentStep < 3 && (
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.white,
              borderBottomColor: colors.borderSoft,
            },
          ]}
        >
          <View style={styles.headerTitleRow}>
            <TouchableOpacity
              activeOpacity={0.7}
              style={[
                styles.backButtonCircle,
                {
                  borderColor: colors.borderMedium,
                  backgroundColor: colors.white,
                },
              ]}
              onPress={handleBack}
            >
              <BackButtonIcon size={20} />
            </TouchableOpacity>
            <View>
              <Text style={[styles.headerTitle, { color: colors.textDark }]}>{stepTitle}</Text>
              <Text style={[styles.headerSubtitle, { color: colors.textSubtle }]}>
                Step {draft.currentStep} of 5
              </Text>
            </View>
          </View>

          {/* 5 Progress Bar Segments */}
          <View style={styles.progressRow}>
            {[1, 2, 3, 4, 5].map((s) => {
              const isActive = s <= draft.currentStep;
              return (
                <View
                  key={s}
                  style={[
                    styles.progressSegment,
                    { backgroundColor: isActive ? colors.brandGreen : colors.borderMedium },
                  ]}
                />
              );
            })}
          </View>
        </View>
      )}

      {/* Main Step Content */}
      <View style={styles.stepContent}>
        {draft.currentStep === 1 ? (
          // `key` remounts a step when a new draft replaces the old one, so it re-reads its data.
          <Step1Personal
            key={`1-${draft.applicationId}`}
            initialData={stepInitialData(draft, 1)}
            onDraftChange={(data) => saveStepInProgress(1, data)}
            onSave={(data) => updateStepAndAdvance(1, data)}
            onBack={handleBack}
          />
        ) : draft.currentStep === 2 ? (
          <Step2FarmDetails
            initialData={stepInitialData(draft, 2)}
            onDraftChange={(data) => saveStepInProgress(2, data)}
            onSave={(data) => updateStepAndAdvance(2, data)}
            onBack={handleBack}
          />
        ) : draft.currentStep === 3 ? (
          <Step3Location
            initialData={stepInitialData(draft, 3)}
            onDraftChange={(data) => saveStepInProgress(3, data)}
            onSave={(data) => updateStepAndAdvance(3, data)}
            onBack={handleBack}
          />
        ) : draft.currentStep === 4 ? (
          <Step4Documents
            applicationId={draft.applicationId}
            initialData={stepInitialData(draft, 4)}
            onDraftChange={(data) => saveStepInProgress(4, data)}
            onSave={(data) => updateStepAndAdvance(4, data)}
            onBack={handleBack}
          />
        ) : (
          <Step5Review
            draft={draft}
            onSubmitSuccess={(appId) =>
              onNavigate('ApplicationStatus', { applicationId: appId })
            }
            onBack={handleBack}
            onEditStep={(step) => editStepFromReview(step)}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  backButtonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonArrow: {
    fontSize: typography.title,
    fontWeight: '700',
    marginTop: -2,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 14,
  },
  progressSegment: {
    flex: 1,
    height: 5,
    borderRadius: 3,
  },
  stepContent: {
    flex: 1,
  },
  apiBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  apiBannerText: {
    flex: 1,
    fontSize: typography.body,
    lineHeight: 18,
  },
});
