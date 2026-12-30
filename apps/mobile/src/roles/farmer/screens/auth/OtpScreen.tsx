import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  Text,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { formKeyboardBehavior } from '../../utils/formKeyboard';
import { SafeAreaView } from '@tohfa/mobile-ui';
import type { TextInputInstance } from 'react-native';
import { authPalette as P, colors, typography, weights } from '../../theme';
import { BackButtonIcon, LockIcon } from '../../assets/icons/AssetIcons';
import {
  verifyOtp,
  requestOtp,
  renderOtpState,
  resolveRouteAfterAuth,
  fetchMe,
  isOtpVerifiedNoAccount,
  logout,
  type UserMe,
} from '../../api/auth';
import { routeForExistingApplication, type ExistingApplicationRoute } from '../../utils/resumeApplication';
import {
  needsEntryRoleChoice,
  rememberEntryRole,
  rolesForEntry,
  type EntryRole,
} from '../../../../shell/auth/entryRole';
import { preferredRoleForSelection } from '../../utils/adminShell';
import { EntryRoleChooser } from './EntryRoleChooser';
import { ApiError, formatErrorMessage } from '../../../../shell/api/client';
import { t } from '../../../../i18n/farmer';
import {
  OTP_CODE_LENGTH,
  otpTextInputProps,
  sanitizeOtpInput,
  useOtpSmsAutofill,
} from '../../../../shell/otp';

interface OtpScreenProps {
  mobile: string;
  challengeId?: string | undefined;
  resendAvailableAt?: string | undefined;
  attemptsRemaining?: number | undefined;
  purpose?: 'LOGIN' | 'PASSWORD_RESET';
  /**
   * BR-39, optional. Set only when this OTP challenge was requested to
   * complete an OAuth link (see `LoginScreen.tsx`'s `onSocialLogin`,
   * NOT_LINKED branch). Passed through unchanged to `verifyOtp()`.
   */
  linkToken?: string | undefined;
  /**
   * The API's `_mockCode`, which exists only when its SMS_PROVIDER is `mock`
   * (auth.service.ts sendOtp). Shown as a dev hint, gated again on `__DEV__`.
   */
  mockCode?: string | undefined;
  onNavigate: (
    screen:
      | 'CreatePassword'
      | 'ApplicationStatus'
      | 'MainTabs'
      | 'AdminMain'
      | 'CustomerMain'
      | 'CustomerProfileName'
      | 'Unsupported'
      | 'Login'
      | 'ResetPassword'
      | 'Register',
    params?: Record<string, string | number | undefined>
  ) => void;
}

/** The farmer-side role the farmer option opens (for its label): an admin role first, else FARMER. */
function farmerRoleCodeOf(me: UserMe): string | null {
  const entry = rolesForEntry('FARMER', me.roles);
  return entry.ok ? preferredRoleForSelection(entry.roles) : null;
}

// Dev-only pre-fill: a full-length numeric mock code, and only under __DEV__.
// Uses the same 6-digit length the screen already validates against.
function devPrefill(mock: string | undefined): string {
  return __DEV__ && mock !== undefined && /^\d{6}$/.test(mock) ? mock : '';
}

export const OtpScreen: React.FC<OtpScreenProps> = ({
  mobile,
  challengeId: initialChallengeId,
  resendAvailableAt: initialResendAvailableAt,
  attemptsRemaining: initialAttemptsRemaining = 3,
  purpose = 'LOGIN',
  linkToken,
  mockCode: initialMockCode,
  onNavigate,
}) => {
  const [mockCode, setMockCode] = useState<string | undefined>(initialMockCode);
  const [activeChallengeId, setActiveChallengeId] = useState(initialChallengeId || '');
  const [code, setCode] = useState(() => devPrefill(initialMockCode));
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // BR-135: a verified account holding a farmer-side role and CUSTOMER, waiting
  // for the person to choose which side to open.
  const [entryChoiceMe, setEntryChoiceMe] = useState<UserMe | null>(null);
  const [entryChoiceBusy, setEntryChoiceBusy] = useState<EntryRole | null>(null);

  const inputRef = useRef<TextInputInstance>(null);

  const [resendAvailableAt, setResendAvailableAt] = useState<string | undefined>(initialResendAvailableAt);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(initialAttemptsRemaining);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const otpState = renderOtpState({
    resendAvailableAt,
    attemptsRemaining,
    now,
  });

  // Android: fill the boxes from the SMS once the user allows it on the
  // system sheet. Farmer/admin login never auto-submitted, so this only
  // fills; the user still taps Verify. Re-armed per challenge (resend).
  useOtpSmsAutofill({
    enabled: !otpState.isLocked,
    armKey: activeChallengeId,
    onCode: (smsCode) => {
      setCode(smsCode);
      setErrorMsg(null);
    },
  });

  async function handleVerify() {
    if (code.length < 6) {
      setErrorMsg('Please enter the complete 6-digit verification code.');
      return;
    }
    if (otpState.isLocked) {
      setErrorMsg('Too many failed attempts. Please try again later.');
      return;
    }
    if (purpose === 'PASSWORD_RESET') {
      onNavigate('ResetPassword', { challengeId: activeChallengeId, code });
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      // BR-39: `linkToken`, when present, tells the server to link (or
      // create-and-link) the OAuth identity that started this OTP challenge
      // atomically with this verify call. Its `oauthProfile` result field
      // (fullName/email/photoUrl the provider returned) is intentionally not
      // consumed here — see this task's sub-agent report for why routing a
      // brand-new OAuth-created account into the farmer registration wizard
      // was left unimplemented rather than guessed. Every verify outcome,
      // linked or not, proceeds through the same existing post-login route.
      const verified = await verifyOtp({
        challengeId: activeChallengeId,
        code,
        ...(linkToken !== undefined ? { linkToken } : {}),
      });

      // A correct code for a number with no account mints no tokens (the
      // server answers `{ verified, mobile, purpose }`, see openapi
      // OtpVerifiedNoAccount). Calling /auth/me now would only 401 into the
      // refresh path and bounce to Welcome with no explanation (BR-142).
      if (isOtpVerifiedNoAccount(verified)) {
        const appId = (verified as { applicationId?: string }).applicationId;
        if (appId) {
          // BR-214g (BUG-10): a draft resumes registration; only a submitted application shows
          // the status timeline. If the draft lookup fails, ApplicationStatus still handles a
          // DRAFT status itself, so the farmer is never told an unsubmitted draft was submitted.
          const route = await routeForExistingApplication(appId).catch(
            (): ExistingApplicationRoute => ({ name: 'ApplicationStatus', params: { applicationId: appId } }),
          );
          onNavigate(route.name, route.name === 'ApplicationStatus' ? route.params : undefined);
          return;
        }
        setErrorMsg(t('farmer.auth.otp.noAccount'));
        return;
      }

      // BR-135: this OTP screen is reached only from the farmer/staff Login, so
      // it is the farmer entry. `/auth/otp/verify` takes no roleCode and signs
      // the session for every role held, so the entry narrows the roles the
      // server returned. An account holding a farmer-side role and CUSTOMER is
      // asked which side to open; any other account opens the farmer/staff
      // side, and a customer-only account is refused and signed out rather
      // than opened as a customer.
      const me = await fetchMe();
      if (needsEntryRoleChoice(me.roles)) {
        setEntryChoiceMe(me);
        return;
      }
      await openSide(me, 'FARMER');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.is('OTP_INVALID') || err.is('OTP_EXPIRED')) {
          const nextAttempts = Math.max(0, attemptsRemaining - 1);
          setAttemptsRemaining(nextAttempts);
        } else if (err.is('OTP_LOCKED')) {
          setAttemptsRemaining(0);
        }
      }
      setErrorMsg(formatErrorMessage(err, t('error.generic')));
    } finally {
      setLoading(false);
    }
  }

  /** Routes a verified sign-in to the side it opens, narrowing the roles to that entry. */
  async function openSide(me: UserMe, side: EntryRole) {
    const entry = rolesForEntry(side, me.roles);
    if (!entry.ok) {
      await logout().catch(() => undefined);
      setErrorMsg(t('farmer.auth.login.notFarmerAccount'));
      return;
    }
    await rememberEntryRole(side);
    // BR-142: an account with no password yet is routed to Create Password
    // by resolveRouteAfterAuth (it reads `hasPassword` from /auth/me); a
    // customer side is passwordless and is never sent there.
    const route = resolveRouteAfterAuth({ ...me, roles: entry.roles });
    onNavigate(route.name, route.params);
  }

  async function chooseSide(side: EntryRole) {
    const me = entryChoiceMe;
    if (me === null) return;
    setEntryChoiceBusy(side);
    try {
      await openSide(me, side);
    } catch (err: unknown) {
      setErrorMsg(formatErrorMessage(err, t('error.generic')));
    } finally {
      setEntryChoiceBusy(null);
      setEntryChoiceMe(null);
    }
  }

  /** Cancelling the chooser ends the session the verify just issued and returns to Login. */
  async function cancelChooseSide() {
    setEntryChoiceMe(null);
    await logout().catch(() => undefined);
    onNavigate('Login');
  }

  async function handleResend() {
    if (!otpState.canResend) return;
    setResendLoading(true);
    setErrorMsg(null);

    try {
      const res = await requestOtp({ mobile, purpose: linkToken ? 'REGISTRATION' : purpose });
      if (res.challengeId) {
        setActiveChallengeId(res.challengeId);
      }
      setMockCode(res._mockCode || undefined);
      setResendAvailableAt(res.resendAvailableAt);
      setAttemptsRemaining(res.attemptsRemaining);
      setCode(devPrefill(res._mockCode));
    } catch (err: unknown) {
      setErrorMsg(formatErrorMessage(err, 'Could not resend OTP. Please try again.'));
    } finally {
      setResendLoading(false);
    }
  }

  const renderOtpBoxes = () => {
    const boxes = [];
    for (let i = 0; i < 6; i++) {
      const isFilled = i < code.length;
      const isActive = i === code.length;
      
      boxes.push(
        <View
          key={i}
          style={[
            styles.otpBox,
            isFilled && styles.otpBoxFilled,
            isActive && styles.otpBoxActive,
          ]}
        >
          <Text style={[styles.otpBoxText, isFilled && styles.otpBoxTextFilled]}>
            {code[i] || ''}
          </Text>
        </View>
      );
    }
    return boxes;
  };

  const canVerify = code.length === OTP_CODE_LENGTH && !otpState.isLocked;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={formKeyboardBehavior(Platform.OS)}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <TouchableOpacity style={styles.backButton} onPress={() => onNavigate('Login')} activeOpacity={0.7}>
              <BackButtonIcon size={20} />
            </TouchableOpacity>
          </View>

          <View style={styles.iconCircle}>
            <LockIcon size={30} color={P.primary} />
          </View>

          <Text style={styles.title}>{t('farmer.auth.otp.title')}</Text>
          <Text style={styles.subtitle}>
            {t('farmer.auth.otp.subtitle', { mobile: mobile || '+91 98XXX XX789' })}
          </Text>

          <TouchableOpacity onPress={() => onNavigate('Login')} activeOpacity={0.7}>
            <Text style={styles.changeMobile}>{t('farmer.auth.otp.changeMobile')}</Text>
          </TouchableOpacity>

          {__DEV__ && mockCode ? (
            <View style={styles.devHintPill}>
              <Text style={styles.devHintText}>{t('farmer.auth.otp.devMockCode', { code: mockCode })}</Text>
            </View>
          ) : null}

          {otpState.isLocked ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerTitle}>{t('farmer.auth.otp.lockedTitle')}</Text>
              <Text style={styles.errorBannerText}>{t('farmer.auth.otp.lockedSubtitle')}</Text>
            </View>
          ) : errorMsg ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{errorMsg}</Text>
            </View>
          ) : null}

          <Pressable style={styles.otpContainer} onPress={() => inputRef.current?.focus()}>
            {renderOtpBoxes()}
            <TextInput
              ref={inputRef}
              style={styles.hiddenInput}
              value={code}
              onChangeText={(text) => setCode(sanitizeOtpInput(text, OTP_CODE_LENGTH))}
              {...otpTextInputProps}
              autoFocus
            />
          </Pressable>

          <View style={styles.resendContainer}>
            {otpState.canResend ? (
              <TouchableOpacity onPress={handleResend} disabled={resendLoading} activeOpacity={0.7}>
                <Text style={styles.resendAction}>
                  {resendLoading ? '...' : t('farmer.auth.otp.resendNow')}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.resendLabel}>
                {t('farmer.auth.otp.resendIn', { seconds: otpState.secondsUntilResend })}
              </Text>
            )}
          </View>

          {/* Faded only when there is nothing valid to submit (incomplete
              code, or BR-32 locked). While verifying it stays solid with a
              spinner: busy, not unavailable. */}
          <TouchableOpacity
            style={[
              styles.verifyButton,
              !canVerify && styles.verifyButtonDisabled,
            ]}
            testID="otp-verify"
            onPress={handleVerify}
            disabled={!canVerify || loading}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.auth.otp.verify')}
            accessibilityState={{ disabled: !canVerify || loading, busy: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color={P.white} />
            ) : (
              <Text style={[styles.verifyButtonText, !canVerify && styles.verifyButtonTextDisabled]}>
                {t('farmer.auth.otp.verify')}
              </Text>
            )}
          </TouchableOpacity>

          <View style={styles.supportContainer}>
            <Text style={styles.supportText}>
              {t('farmer.auth.otp.supportPrompt')}{' '}
              <Text style={styles.supportLink} onPress={() => {}}>
                {t('farmer.auth.otp.supportLink')}
              </Text>
            </Text>
          </View>

        </ScrollView>
      </KeyboardAvoidingView>
      <EntryRoleChooser
        visible={entryChoiceMe !== null}
        farmerRoleCode={entryChoiceMe ? farmerRoleCodeOf(entryChoiceMe) : null}
        busy={entryChoiceBusy}
        onChoose={(side) => void chooseSide(side)}
        onCancel={() => void cancelChooseSide()}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: P.bg,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 32,
    alignItems: 'center',
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    paddingTop: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: P.progressInactive,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: P.lightGreen,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
  title: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: P.ink,
    textAlign: 'center',
    marginTop: 18,
  },
  subtitle: {
    fontSize: typography.bodySmall,
    fontWeight: weights.regular,
    lineHeight: 19,
    color: P.muted,
    textAlign: 'center',
    marginTop: 6,
  },
  changeMobile: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    color: P.primary,
    marginTop: 10,
    marginBottom: 24,
  },
  devHintPill: {
    backgroundColor: P.lightGreen,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 16,
  },
  devHintText: {
    fontSize: typography.caption,
    fontWeight: weights.bold,
    color: P.primary,
    textAlign: 'center',
  },
  errorBanner: {
    width: '100%',
    backgroundColor: P.red50,
    borderWidth: 1,
    borderColor: P.red100,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
  },
  errorBannerTitle: {
    color: P.red700,
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    textAlign: 'center',
    marginBottom: 2,
  },
  errorBannerText: {
    color: P.red700,
    fontSize: typography.caption,
    textAlign: 'center',
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    marginBottom: 24,
  },
  otpBox: {
    flex: 1,
    height: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: P.tanTint2,
    backgroundColor: P.weatherCloudWhite,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  otpBoxFilled: {
    backgroundColor: P.lightGreen,
    borderColor: P.primary,
  },
  otpBoxActive: {
    borderColor: P.primary,
    shadowColor: P.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  otpBoxText: {
    fontSize: typography.title,
    fontWeight: weights.bold,
    color: colors.textDark,
  },
  otpBoxTextFilled: {
    color: P.primary,
  },
  hiddenInput: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  resendContainer: {
    marginBottom: 24,
  },
  resendLabel: {
    fontSize: typography.bodySmall,
    fontWeight: weights.medium,
    color: P.muted,
  },
  resendAction: {
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
    color: P.primary,
  },
  verifyButton: {
    width: '100%',
    height: 48,
    backgroundColor: P.primary,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  verifyButtonDisabled: {
    backgroundColor: P.progressInactive,
  },
  verifyButtonText: {
    color: P.white,
    fontSize: typography.bodySmall,
    fontWeight: weights.bold,
  },
  verifyButtonTextDisabled: {
    color: P.muted,
  },
  supportContainer: {
    marginBottom: 16,
  },
  supportText: {
    fontSize: typography.caption,
    color: P.blueDeep1,
  },
  supportLink: {
    fontWeight: weights.bold,
    color: P.primary,
  },
});

