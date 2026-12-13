import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { Icon, ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, typography } from '../../theme';
import { ApiError, formatErrorMessage } from '../../../../shell/api/client';
import {
  getMyFarmerProfile,
  requestFarmerEmailOtp,
  updateMyFarmerProfile,
  verifyFarmerEmailOtp,
  maskAadhaar,
  maskMobile,
  type FarmerProfile,
} from '../../api/farmer';
import {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  email as validateEmail,
  toE164IndianMobile,
  useFieldValidation,
} from '../../utils/validation';
import { FarmerInitialsAvatar } from './profileSections/FarmerInitialsAvatar';
import {
  AVATAR_BADGE_HIT_SLOP,
  EMAIL_CODE_CONFIRM_HIT_SLOP,
  EMAIL_CODE_LINK_HIT_SLOP,
  EMAIL_VERIFY_HIT_SLOP,
  FARMING_TYPE_CHIP_HIT_SLOP,
  FARMING_TYPE_CODES,
  farmingTypeLabel,
  normalizeFarmingTypeCode,
} from './profileSections/profileHelpers';
import { useProfilePhoto } from './profileSections/useProfilePhoto';
import {
  ADDRESS_MAX_LENGTH,
  formatIndianMobile,
  limitAltMobileInput,
  parseDobInput,
  personalDetailsRules,
  type PersonalDetailsField,
} from './profileValidation';

// ──────────────────────────────────────────────────────────────────────────
// SVG Icons
// ──────────────────────────────────────────────────────────────────────────

function ChevronLeft({ size = 20, color = P.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 19L8 12L15 5" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function PencilIcon({ size = 18, color = P.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CameraIcon({ size = 16, color = P.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="13" r="4" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────────────────

/**
 * The editable rows, kept as the text the farmer sees and types; saveEdit()
 * converts them to the `FarmerProfileUpdate` shape for PATCH /farmers/me.
 * `aadhaar`/`mobile` are deliberately absent -- BR-33 locks them server-side
 * and the server never accepts them in a PATCH body. `altMobile` and
 * `farmingType` are sent with the rest. `email` is different: PATCH accepts it
 * only as null (remove) or the current address, and refuses any other address
 * (422). A new address becomes the farmer's email only through a code sent to
 * it (POST /farmers/me/email/otp + /verify), so Save never sends a typed-in new
 * address -- it stays in the box with a "not saved yet" notice until verified.
 */
interface PersonalData {
  fullName: string;
  /** Display format `DD Mon YYYY`, matching `farmer.profile.dobPlaceholder`. */
  dob: string;
  gender: string;
  altMobile: string;
  email: string;
  address: string;
  /** Digits only, e.g. "14" -- maps to `FarmerProfile.farmingExperienceYears`. */
  yearsInOrganic: string;
  farmingType: string;
}

export interface PersonalDetailsScreenProps {
  onBack: () => void;
  /** Opens the screen straight into edit mode (used by Profile's Edit buttons). */
  startEditing?: boolean | undefined;
  initialData?: Partial<PersonalData> | undefined;
}

const checkEmailValid = validateEmail();
/** Used only when the server does not say how long to wait (a successful send carries no wait). */
const OTP_DEFAULT_RESEND_SECONDS = 60;
/** The server sends `codeLength` (system_config otp_length); this covers a response without it. */
const OTP_FALLBACK_CODE_LENGTH = 6;

/**
 * Seconds the server asked us to wait before another code: the `Retry-After` header when the
 * transport saw one, else the problem's `meta.retryAfterSeconds` (OTP_RESEND_TOO_SOON / RATE_LIMITED).
 */
function serverRetryAfterSeconds(err: unknown): number | null {
  if (!(err instanceof ApiError)) return null;
  if (err.retryAfterSeconds != null && err.retryAfterSeconds > 0) return err.retryAfterSeconds;
  const fromMeta = err.meta['retryAfterSeconds'];
  return typeof fromMeta === 'number' && fromMeta > 0 ? Math.ceil(fromMeta) : null;
}

/** A server-imposed wait, rendered with the live countdown rather than a frozen number. */
type EmailWaitKey = 'error.OTP_RESEND_TOO_SOON.seconds' | 'error.RATE_LIMITED.seconds';

type EmailCodeError = { message: string } | { waitKey: EmailWaitKey };

/**
 * Turns a failure of POST /farmers/me/email/otp or /verify into what the farmer reads under the
 * email row, in their language. Branches on the problem `code` (the server's English `detail`
 * is never shown for these), with the HTTP status as a backstop for the same meanings.
 */
function emailCodeError(err: unknown, step: 'request' | 'verify', wait: number | null): EmailCodeError {
  if (err instanceof ApiError) {
    const code: string = err.code;
    if (code === 'CONFLICT' || err.status === 409) return { message: t('farmer.profile.personal.emailInUse') };
    if (code === 'OTP_RESEND_TOO_SOON') {
      return wait !== null ? { waitKey: 'error.OTP_RESEND_TOO_SOON.seconds' } : { message: t('error.OTP_RESEND_TOO_SOON') };
    }
    if (code === 'RATE_LIMITED') {
      return wait !== null ? { waitKey: 'error.RATE_LIMITED.seconds' } : { message: t('error.RATE_LIMITED') };
    }
    if (code === 'OTP_LOCKED') return { message: t('farmer.profile.personal.emailCodeLocked') };
    if (code === 'OTP_EXPIRED') return { message: t('error.OTP_EXPIRED') };
    if (code === 'OTP_INVALID') {
      const left = err.meta['remainingAttempts'];
      return typeof left === 'number' && left >= 0
        ? { message: t('farmer.profile.personal.emailCodeWrongAttempts', { count: left }) }
        : { message: t('farmer.profile.personal.emailCodeWrong') };
    }
    if (code === 'EMAIL_NOT_CONFIGURED' || err.status === 503) return { message: t('error.EMAIL_NOT_CONFIGURED') };
    if (code === 'EMAIL_DELIVERY_FAILED' || err.status === 502) return { message: t('error.EMAIL_DELIVERY_FAILED') };
    // The request body carries only the address, so a 422 there is the address itself.
    if (step === 'request' && err.status === 422) return { message: t('farmer.validation.emailInvalid') };
  }
  return { message: formatErrorMessage(err, t('error.generic')) };
}

/**
 * `FarmerProfile.dob` (docs/openapi.yaml) is an ISO `YYYY-MM-DD` date. Built
 * from the string's parts, not `Date`, so a farmer's date of birth never
 * shifts by a day across timezones the way `new Date(iso)` combined with
 * locale formatting can.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function formatDobDisplay(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const monthIdx = Number(mo) - 1;
  if (monthIdx < 0 || monthIdx > 11) return iso;
  return `${Number(d)} ${MONTHS[monthIdx]} ${y}`;
}

/** `FarmerProfile.gender` display, title-cased for the same free-text field
 * the farmer edits (`normalizeGenderInput` below is the inverse). */
function genderToDisplay(gender: FarmerProfile['gender']): string {
  if (gender === 'MALE') return 'Male';
  if (gender === 'FEMALE') return 'Female';
  if (gender === 'OTHER') return 'Other';
  return '';
}

/**
 * `FarmerProfileUpdate.gender` only accepts the exact enum `MALE`/`FEMALE`/
 * `OTHER` (docs/openapi.yaml). Rather than guess at anything that doesn't
 * match one of those three (or their single-letter shorthand), this returns
 * `null` and the caller blocks the save -- silently mapping an unrecognised
 * typo to `OTHER` would misrecord the farmer's own answer.
 */
function normalizeGenderInput(raw: string): 'MALE' | 'FEMALE' | 'OTHER' | null {
  const v = raw.trim().toUpperCase();
  if (v === 'MALE' || v === 'M') return 'MALE';
  if (v === 'FEMALE' || v === 'F') return 'FEMALE';
  if (v === 'OTHER' || v === 'O') return 'OTHER';
  return null;
}

// ──────────────────────────────────────────────────────────────────────────
// Main Screen
// ──────────────────────────────────────────────────────────────────────────

const FIELD_ORDER: readonly PersonalDetailsField[] = [
  'fullName',
  'dob',
  'gender',
  'altMobile',
  'email',
  'address',
  'yearsInOrganic',
  'farmingType',
];

function buildDraftFromProfile(profile: FarmerProfile): PersonalData {
  const canonicalType = normalizeFarmingTypeCode(profile.farmingType);
  return {
    fullName: profile.fullName ?? '',
    dob: formatDobDisplay(profile.dob),
    gender: genderToDisplay(profile.gender),
    altMobile: formatIndianMobile(profile.altMobile),
    email: profile.email ?? '',
    address: profile.address ?? '',
    yearsInOrganic:
      profile.farmingExperienceYears != null ? String(profile.farmingExperienceYears) : '',
    farmingType: canonicalType ?? profile.farmingType ?? '',
  };
}

export function PersonalDetailsScreen({
  onBack,
  startEditing = false,
}: PersonalDetailsScreenProps): React.JSX.Element {
  const [profile, setProfile] = useState<FarmerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const didAutoEditRef = useRef(false);
  const [draft, setDraft] = useState<PersonalData>({
    fullName: '',
    dob: '',
    gender: '',
    altMobile: '',
    email: '',
    address: '',
    yearsInOrganic: '',
    farmingType: '',
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [otpChallenge, setOtpChallenge] = useState<{
    email: string;
    codeLength: number;
    mockCode?: string | undefined;
  } | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  // Errors from requesting or verifying a code. Shown under the email row (inside the code box
  // once one is open) so a farmer sees the problem next to the address it is about.
  const [otpError, setOtpError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  // Set when the server refused a code with a wait (429): the message then counts down with
  // `resendIn`, and no new code can be requested until it reaches 0.
  const [otpWaitKey, setOtpWaitKey] = useState<EmailWaitKey | null>(null);
  // The server's 422 for altMobile, shown under that field until the farmer edits the number.
  const [altMobileServerError, setAltMobileServerError] = useState<string | null>(null);
  // Bumped whenever the code box opens or closes; a verify that finishes under an older number
  // belongs to an address the farmer has since left.
  const otpBoxGenerationRef = useRef(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  useEffect(() => {
    if (resendIn <= 0) setOtpWaitKey(null);
  }, [resendIn]);

  // Inline errors under each field; validateAll() on save reveals every failure and blocks the PATCH.
  // Rebuilt only when the primary changes: the alternate must differ from it (server 422 otherwise).
  const rules = useMemo(() => personalDetailsRules(profile?.mobile), [profile?.mobile]);
  const validation = useFieldValidation<PersonalDetailsField>({
    values: draft,
    rules,
    order: FIELD_ORDER,
  });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getMyFarmerProfile();
      setProfile(res);
    } catch (err) {
      setLoadError(formatErrorMessage(err, t('error.generic')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (startEditing && !didAutoEditRef.current && profile !== null && !loading) {
      didAutoEditRef.current = true;
      setDraft(buildDraftFromProfile(profile));
      setSaveError(null);
      validation.reset();
      setIsEditing(true);
    }
  }, [startEditing, profile, loading, validation]);

  const data: PersonalData = {
    fullName: profile?.fullName ?? '',
    dob: formatDobDisplay(profile?.dob),
    gender: genderToDisplay(profile?.gender),
    altMobile: formatIndianMobile(profile?.altMobile),
    email: profile?.email ?? '',
    address: profile?.address ?? '',
    yearsInOrganic:
      profile?.farmingExperienceYears != null
        ? `${profile.farmingExperienceYears} ${profile.farmingExperienceYears === 1 ? 'year' : 'years'}`
        : '',
    farmingType: farmingTypeLabel(profile?.farmingType ?? ''),
  };

  // BR-259: the camera badge sets / changes / removes the farmer's own photo. It saves on its
  // own (PATCH photoUploadId), independent of the text-field edit mode, and the screen shows
  // the profile exactly as the server returned it.
  const photo = useProfilePhoto({
    hasPhoto: Boolean(profile?.photoUrl),
    onUpdated: setProfile,
  });

  const aadhaarDisplay = maskAadhaar(profile?.aadhaarLast4);
  const mobileDisplay = maskMobile(profile?.mobile);
  const notProvidedText = t('farmer.profile.personal.notProvided');

  const currentEmailCandidate = (isEditing ? draft.email : (profile?.email ?? '')).trim().toLowerCase();
  const isCurrentEmailVerified = Boolean(
    currentEmailCandidate &&
      profile?.email?.toLowerCase() === currentEmailCandidate &&
      profile?.emailVerified,
  );
  const canRequestEmailOtp = Boolean(
    currentEmailCandidate.length > 0 && checkEmailValid(currentEmailCandidate) === null,
  );
  const savedEmail = (profile?.email ?? '').trim().toLowerCase();
  // A well-formed address the farmer typed that is not their saved one. Save never sends it
  // (the server refuses a changed email in PATCH); it becomes theirs only once verified.
  const emailPendingVerification =
    isEditing && canRequestEmailOtp && currentEmailCandidate !== savedEmail;
  const serverWaitActive = otpWaitKey !== null && resendIn > 0;
  const otpErrorText = serverWaitActive ? t(otpWaitKey, { seconds: resendIn }) : otpError;

  const closeOtpBox = () => {
    otpBoxGenerationRef.current += 1;
    setOtpChallenge(null);
    setOtpCode('');
    setOtpError(null);
  };

  const sendOtpForEmail = async (targetEmail: string) => {
    if (sendingOtp) return;
    setSendingOtp(true);
    setOtpError(null);
    setOtpWaitKey(null);
    try {
      const res = await requestFarmerEmailOtp(targetEmail);
      otpBoxGenerationRef.current += 1;
      setOtpChallenge({
        email: res.email,
        codeLength: res.codeLength > 0 ? res.codeLength : OTP_FALLBACK_CODE_LENGTH,
        ...(res._mockCode !== undefined ? { mockCode: res._mockCode } : {}),
      });
      setOtpCode('');
      setResendIn(OTP_DEFAULT_RESEND_SECONDS);
    } catch (err) {
      const wait = serverRetryAfterSeconds(err);
      if (wait !== null) setResendIn(wait);
      // EMAIL_NOT_CONFIGURED, "already in use", rate limits: about this address, so shown under
      // the email row (or inside the open code box), not as a page-level save error.
      const shown = emailCodeError(err, 'request', wait);
      if ('waitKey' in shown) {
        setOtpWaitKey(shown.waitKey);
      } else {
        setOtpError(shown.message);
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleRequestEmailOtp = () => {
    if (!canRequestEmailOtp || serverWaitActive) return;
    void sendOtpForEmail(currentEmailCandidate);
  };

  const otpCodeComplete = otpChallenge !== null && otpCode.length >= otpChallenge.codeLength;

  const handleVerifyEmailOtp = async () => {
    if (!otpChallenge || verifyingOtp || !otpCodeComplete) return;
    const challengeEmail = otpChallenge.email;
    const generation = otpBoxGenerationRef.current;
    const cleanCode = otpCode.replace(/[^0-9]/g, '');
    setVerifyingOtp(true);
    setOtpError(null);
    try {
      const updated = await verifyFarmerEmailOtp({ email: challengeEmail, code: cleanCode });
      // The verify response is the full FarmerProfile with the new email and emailVerified, so
      // it replaces this screen's copy -- the same state the hero, the view rows and Save read.
      // Profile and Home re-read GET /farmers/me when they mount again on the way back.
      setProfile(updated);
      // But if the farmer changed the address (or closed / reopened the box) while this was in
      // flight, the old result must not overwrite their newer typing or a newer code box.
      if (otpBoxGenerationRef.current !== generation) return;
      setDraft((d) => ({ ...d, email: updated.email ?? '' }));
      setOtpChallenge(null);
      setOtpCode('');
      setResendIn(0);
      setOtpWaitKey(null);
    } catch (err) {
      if (otpBoxGenerationRef.current !== generation) return;
      const wait = serverRetryAfterSeconds(err);
      const shown = emailCodeError(err, 'verify', wait);
      if ('waitKey' in shown) {
        if (wait !== null) setResendIn(wait);
        setOtpWaitKey(shown.waitKey);
      } else {
        setOtpError(shown.message);
      }
    } finally {
      setVerifyingOtp(false);
    }
  };

  const startEdit = () => {
    if (!profile) return;
    setDraft(buildDraftFromProfile(profile));
    setSaveError(null);
    setAltMobileServerError(null);
    validation.reset();
    setIsEditing(true);
  };

  const cancelEdit = () => {
    validation.reset();
    setIsEditing(false);
    setSaveError(null);
    setAltMobileServerError(null);
    // Discarding drops a typed, unverified email too: the draft goes back to the saved profile.
    if (profile) setDraft(buildDraftFromProfile(profile));
    // A code box opened for a draft address the farmer is now discarding has nothing to verify.
    closeOtpBox();
  };

  const saveEdit = async () => {
    if (!validation.validateAll().valid) return;
    const fullName = draft.fullName.trim();

    let dob: string | null | undefined;
    if (draft.dob.trim()) {
      const parsed = parseDobInput(draft.dob);
      if (!parsed) return;
      dob = parsed;
    } else if (profile?.dob) {
      dob = null;
    }

    let gender: 'MALE' | 'FEMALE' | 'OTHER' | null | undefined;
    if (draft.gender.trim()) {
      const normalized = normalizeGenderInput(draft.gender);
      if (!normalized) return;
      gender = normalized;
    } else if (profile?.gender) {
      gender = null;
    }

    let altMobile: string | null | undefined;
    if (draft.altMobile.trim()) {
      const e164 = toE164IndianMobile(draft.altMobile);
      if (!e164) return;
      altMobile = e164;
    } else if (profile?.altMobile) {
      altMobile = null;
    }

    // PATCH takes `email` only as null (remove it) or the current address. A cleared box sends
    // null; anything else is left out -- a new address changes only through the code.
    const emailValue: null | undefined = !draft.email.trim() && profile?.email ? null : undefined;
    // Kept as typed (not lower-cased) so the box shows exactly what the farmer entered.
    const pendingEmail = draft.email;

    let farmingExperienceYears: number | undefined;
    if (draft.yearsInOrganic.trim()) {
      const n = Number(draft.yearsInOrganic.trim());
      if (!Number.isInteger(n) || n < 0 || n > 90) return;
      farmingExperienceYears = n;
    }

    let farmingType: string | null | undefined;
    if (draft.farmingType.trim()) {
      farmingType = normalizeFarmingTypeCode(draft.farmingType) ?? draft.farmingType.trim();
    } else if (profile?.farmingType) {
      farmingType = null;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const updated = await updateMyFarmerProfile({
        fullName,
        address: draft.address.trim(),
        ...(dob !== undefined ? { dob } : {}),
        ...(gender !== undefined ? { gender } : {}),
        ...(altMobile !== undefined ? { altMobile } : {}),
        ...(emailValue !== undefined ? { email: emailValue } : {}),
        ...(farmingExperienceYears !== undefined ? { farmingExperienceYears } : {}),
        ...(farmingType !== undefined ? { farmingType } : {}),
      });
      setProfile(updated);
      const typed = pendingEmail.trim().toLowerCase();
      if (typed && typed !== (updated.email ?? '').trim().toLowerCase()) {
        // The other fields are saved, but the typed address is not the farmer's email until a
        // code proves it. Stay in edit mode with it still in the box, where the "not saved yet"
        // notice and the Verify button sit; Cancel puts the saved address back.
        setDraft({ ...buildDraftFromProfile(updated), email: pendingEmail });
      } else {
        setIsEditing(false);
      }
    } catch (err) {
      // The client already checks the format with the server's own rule, so a 422 on altMobile
      // that gets this far is the server's "must differ from your primary mobile" (the client's
      // copy of the primary was missing or stale). It belongs under the field, in the farmer's
      // language, not as the server's English text at the top of the page.
      if (err instanceof ApiError && err.status === 422 && err.fieldErrors['altMobile'] !== undefined) {
        setAltMobileServerError(t('farmer.profile.personal.altMobileSameAsPrimary'));
      } else {
        setSaveError(formatErrorMessage(err, t('error.generic')));
      }
    } finally {
      setSaving(false);
    }
  };

  const updateDraftField = (key: keyof PersonalData, raw: string) => {
    const value = key === 'altMobile' ? limitAltMobileInput(raw) : raw;
    setDraft((d) => ({ ...d, [key]: value }));
    if (key === 'altMobile') setAltMobileServerError(null);
    if (key === 'email') {
      setOtpError(null);
      // A code box belongs to the address it was sent to; typing another address closes it.
      if (otpChallenge !== null && value.trim().toLowerCase() !== otpChallenge.email.toLowerCase()) {
        closeOtpBox();
      }
    }
  };

  const handleFieldBlur = (key: keyof PersonalData) => {
    // Re-show a valid alternate mobile in the same "+91 XXXXX XXXXX" shape as the view row.
    if (key === 'altMobile') {
      setDraft((d) => {
        const formatted = formatIndianMobile(d.altMobile);
        return formatted && formatted !== d.altMobile ? { ...d, altMobile: formatted } : d;
      });
    }
    validation.onBlur(key);
  };

  // ── Field helpers ──
  const field = (
    key: keyof PersonalData,
    placeholder: string,
    opts?: {
      keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric';
      multiline?: boolean;
      autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
      maxLength?: number;
      testID?: string;
    },
  ) =>
    isEditing ? (
      <>
      <TextInput
        testID={opts?.testID ?? `personalDetails.input.${key}`}
        style={[
          styles.editInput,
          opts?.multiline && { minHeight: 52 },
          validation.errorFor(key) || (key === 'altMobile' && altMobileServerError) ? styles.editInputError : null,
        ]}
        value={draft[key]}
        onChangeText={(v) => updateDraftField(key, v)}
        onBlur={() => handleFieldBlur(key)}
        placeholder={placeholder}
        keyboardType={opts?.keyboardType ?? 'default'}
        autoCapitalize={opts?.autoCapitalize ?? 'sentences'}
        multiline={opts?.multiline}
        textAlignVertical={opts?.multiline ? 'top' : 'center'}
        maxLength={opts?.maxLength}
      />
      {validation.messageFor(key) ? (
        <Text style={styles.fieldErrorText}>{validation.messageFor(key)}</Text>
      ) : key === 'altMobile' && altMobileServerError ? (
        <Text style={styles.fieldErrorText}>{altMobileServerError}</Text>
      ) : null}
      </>
    ) : (
      <Text style={styles.detailValue}>{data[key] || notProvidedText}</Text>
    );

  const editBtnDisabled = saving || loading || !!loadError || !profile;

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('farmer.profile.personal.a11yBack')} activeOpacity={0.7}>
          <ChevronLeft />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>{t('farmer.profile.personal.title')}</Text>
          <Text style={styles.headerSubtitle}>{t('farmer.profile.personal.subtitle')}</Text>
        </View>

        <TouchableOpacity
          style={[
            styles.editBtn,
            isEditing && styles.editBtnSavePill,
            editBtnDisabled && !isEditing ? styles.editBtnDisabled : null,
          ]}
          onPress={isEditing ? () => void saveEdit() : startEdit}
          accessibilityRole="button"
          accessibilityLabel={isEditing ? t('farmer.common.save') : t('farmer.common.edit')}
          activeOpacity={0.7}
          disabled={editBtnDisabled}
        >
          {isEditing ? (
            saving ? (
              <ActivityIndicator size="small" color={P.white} />
            ) : (
              <Text style={styles.editBtnSaveText}>{t('farmer.common.save')}</Text>
            )
          ) : (
            <PencilIcon />
          )}
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerFill}>
          <ActivityIndicator size="large" color={P.primary} />
          <Text style={styles.loadingText}>{t('farmer.common.loading')}</Text>
        </View>
      ) : loadError ? (
        <View style={styles.centerFill}>
          <Text style={styles.loadErrorText}>{loadError}</Text>
          <TouchableOpacity onPress={() => void loadProfile()} activeOpacity={0.7} style={styles.retryBtn}>
            <Text style={styles.retryBtnText}>{t('farmer.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* ── Profile Hero Card ── */}
        <View style={styles.profileHero}>
          <View style={styles.avatarWrap}>
            <FarmerInitialsAvatar
              name={data.fullName}
              photoUrl={profile?.photoUrl}
              style={styles.avatar}
              textStyle={styles.avatarInitials}
              iconSize={36}
              iconColor={P.primary}
            />
            {photo.busy ? (
              <View style={styles.avatarBusy} accessibilityLabel={t('farmer.profile.photo.updating')}>
                <ActivityIndicator size="small" color={P.primary} />
              </View>
            ) : null}
            <TouchableOpacity
              style={styles.cameraBadge}
              onPress={photo.openPhotoMenu}
              disabled={photo.busy}
              hitSlop={AVATAR_BADGE_HIT_SLOP}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.profile.a11y.editPhoto')}
              accessibilityState={{ disabled: photo.busy, busy: photo.busy }}
            >
              <CameraIcon />
            </TouchableOpacity>
          </View>
          <View style={styles.heroTextWrap}>
            <Text style={styles.heroName} numberOfLines={2}>{data.fullName || notProvidedText}</Text>
            {data.address ? (
              <Text style={styles.heroSub} numberOfLines={2}>{t('farmer.profile.personal.heroRole', { location: data.address })}</Text>
            ) : null}
          </View>
        </View>

        {saveError ? <Text style={styles.saveErrorText}>{saveError}</Text> : null}

        {/* ── IDENTITY ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>{t('farmer.profile.personal.sectionIdentity')}</Text>

          {/* Full Name */}
          <View style={styles.detailRow}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.fullName')}</Text>
              {field('fullName', t('farmer.profile.fullName'), { autoCapitalize: 'words', maxLength: NAME_MAX_LENGTH })}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* DOB + Gender (side by side) */}
          <View style={styles.detailRowSplit}>
            <View style={[styles.splitCell, { borderRightWidth: 1, borderRightColor: P.twGray100 }]}>
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('farmer.profile.dob')}</Text>
                {field('dob', t('farmer.profile.dobPlaceholder'), { maxLength: 11 })}
              </View>
            </View>
            <View style={styles.splitCell}>
              <View style={styles.detailContent}>
                <Text style={styles.detailLabel}>{t('farmer.profile.personal.genderLabel')}</Text>
                {field('gender', t('farmer.profile.personal.genderPlaceholder'), { maxLength: 6 })}
              </View>
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* Aadhaar – locked server-side (BR-33) */}
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.aadhaar')}</Text>
              <Text style={styles.detailValue}>{aadhaarDisplay}</Text>
            </View>
            <View style={styles.lockedBadge}>
              <Icon name="lock" size={11} color={P.twGray500} style={styles.lockedBadgeIcon} />
              <Text style={styles.lockedBadgeText}>{t('farmer.profile.personal.locked')}</Text>
            </View>
          </View>
        </View>

        {/* ── CONTACT ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>{t('farmer.profile.personal.sectionContact')}</Text>

          {/* Mobile – locked server-side (BR-33), not editable */}
          <View style={styles.detailRow}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.personal.mobileNumber')}</Text>
              <Text style={styles.detailValue}>{mobileDisplay}</Text>
            </View>
            <View style={styles.verifiedBadge}>
              <Text style={styles.verifiedBadgeText}>✓ {t('farmer.profile.personal.verified')}</Text>
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* Alternate Mobile */}
          <View style={styles.detailRow}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.personal.altMobile')}</Text>
              {/* No maxLength: limitAltMobileInput caps by digits, so '+91 98765 43210' keeps its last digit. */}
              {field('altMobile', t('farmer.profile.personal.altMobilePlaceholder'), {
                keyboardType: 'phone-pad',
                testID: 'personalDetails.input.altMobile',
              })}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* Email + OTP verification */}
          <View style={styles.detailRow}>
            <View style={styles.detailContent}>
              <View style={styles.emailHeaderRow}>
                <View style={styles.detailContent}>
                  <Text style={styles.detailLabel}>{t('farmer.profile.personal.email')}</Text>
                  {field('email', t('farmer.profile.personal.emailPlaceholder'), {
                    keyboardType: 'email-address',
                    autoCapitalize: 'none',
                    maxLength: EMAIL_MAX_LENGTH,
                    testID: 'personalDetails.input.email',
                  })}
                </View>

                {isCurrentEmailVerified ? (
                  <View testID="personalDetails.email.verifiedBadge" style={styles.verifiedBadge}>
                    <Text style={styles.verifiedBadgeText}>✓ {t('farmer.profile.personal.verified')}</Text>
                  </View>
                ) : canRequestEmailOtp ? (
                  <TouchableOpacity
                    testID="personalDetails.email.verifyBtn"
                    style={styles.verifyEmailBtn}
                    onPress={handleRequestEmailOtp}
                    disabled={sendingOtp || serverWaitActive}
                    hitSlop={EMAIL_VERIFY_HIT_SLOP}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={t('farmer.profile.personal.verifyEmail')}
                    accessibilityState={{ disabled: sendingOtp || serverWaitActive, busy: sendingOtp }}
                  >
                    {sendingOtp ? (
                      <ActivityIndicator size="small" color={P.primary} />
                    ) : (
                      <Text style={styles.verifyEmailBtnText}>{t('farmer.profile.personal.verifyEmail')}</Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>

              {otpErrorText && !otpChallenge ? (
                <Text testID="personalDetails.email.requestError" style={styles.fieldErrorText}>
                  {otpErrorText}
                </Text>
              ) : null}

              {emailPendingVerification && !otpChallenge ? (
                <Text testID="personalDetails.email.notSavedNotice" style={styles.fieldErrorText}>
                  {t('farmer.profile.personal.emailNotSavedNotice')}
                </Text>
              ) : null}

              {otpChallenge ? (
                <View testID="personalDetails.email.otpBox" style={styles.emailOtpBox}>
                  <Text style={styles.emailOtpPrompt}>
                    {t('farmer.profile.personal.emailOtpSentTo', {
                      length: otpChallenge.codeLength,
                      email: otpChallenge.email,
                    })}
                  </Text>
                  {typeof __DEV__ !== 'undefined' && __DEV__ && otpChallenge.mockCode ? (
                    <Text style={styles.emailOtpMock}>
                      {t('farmer.auth.otp.devMockCode', { code: otpChallenge.mockCode })}
                    </Text>
                  ) : null}
                  <View style={styles.emailOtpInputRow}>
                    <TextInput
                      testID="personalDetails.email.otpInput"
                      style={styles.emailOtpInput}
                      value={otpCode}
                      onChangeText={(v) => {
                        setOtpCode(v.replace(/[^0-9]/g, ''));
                        if (otpError) setOtpError(null);
                      }}
                      placeholder={t('farmer.profile.personal.emailOtpPlaceholder')}
                      keyboardType="number-pad"
                      maxLength={otpChallenge.codeLength}
                      accessibilityLabel={t('farmer.profile.personal.a11yEmailCode')}
                    />
                    <TouchableOpacity
                      testID="personalDetails.email.confirmOtpBtn"
                      style={[
                        styles.emailOtpConfirmBtn,
                        (!otpCodeComplete || verifyingOtp) && styles.editBtnDisabled,
                      ]}
                      onPress={() => void handleVerifyEmailOtp()}
                      disabled={!otpCodeComplete || verifyingOtp}
                      hitSlop={EMAIL_CODE_CONFIRM_HIT_SLOP}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.profile.personal.a11yVerifyEmailCode')}
                      accessibilityState={{ disabled: !otpCodeComplete || verifyingOtp, busy: verifyingOtp }}
                    >
                      {verifyingOtp ? (
                        <ActivityIndicator size="small" color={P.white} />
                      ) : (
                        <Text style={styles.emailOtpConfirmText}>
                          {t('farmer.profile.personal.verifyCode')}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                  {otpErrorText ? (
                    <Text testID="personalDetails.email.otpError" style={styles.fieldErrorText}>
                      {otpErrorText}
                    </Text>
                  ) : null}
                  <View style={styles.emailOtpFooterRow}>
                    <TouchableOpacity
                      testID="personalDetails.email.resendBtn"
                      disabled={resendIn > 0 || sendingOtp}
                      onPress={() => void sendOtpForEmail(otpChallenge.email)}
                      hitSlop={EMAIL_CODE_LINK_HIT_SLOP}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={
                        resendIn > 0
                          ? t('farmer.profile.personal.a11yResendIn', { seconds: resendIn })
                          : t('farmer.profile.personal.a11yResendCode')
                      }
                      accessibilityState={{ disabled: resendIn > 0 || sendingOtp }}
                    >
                      <Text style={resendIn > 0 ? styles.emailOtpMutedLink : styles.emailOtpLink}>
                        {resendIn > 0
                          ? t('farmer.profile.personal.resendIn', { seconds: resendIn })
                          : t('farmer.profile.personal.resendOtp')}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID="personalDetails.email.cancelOtpBtn"
                      onPress={closeOtpBox}
                      hitSlop={EMAIL_CODE_LINK_HIT_SLOP}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.profile.personal.a11yCancelEmailCode')}
                    >
                      <Text style={styles.emailOtpMutedLink}>{t('farmer.common.cancel')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* Address */}
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.personal.addressLabel')}</Text>
              {field('address', t('farmer.profile.farmLocationPlaceholder'), { multiline: true, maxLength: ADDRESS_MAX_LENGTH })}
            </View>
          </View>
        </View>

        {/* ── FARMING BACKGROUND ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>{t('farmer.profile.personal.sectionFarmingBackground')}</Text>

          <View style={styles.detailRow}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.yearsInOrganicLabel')}</Text>
              {field('yearsInOrganic', t('farmer.profile.personal.yearsInOrganicPlaceholder'), { keyboardType: 'numeric', maxLength: 2 })}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* Type of Farming (fetched from farmers.farming_type & editable via PATCH /farmers/me) */}
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>{t('farmer.profile.personal.typeOfFarming')}</Text>
              {isEditing ? (
                <>
                  <View style={styles.farmingTypeChipsRow}>
                    {FARMING_TYPE_CODES.map((code) => {
                      const active = normalizeFarmingTypeCode(draft.farmingType) === code;
                      return (
                        <TouchableOpacity
                          key={code}
                          testID={`personalDetails.farmingType.${code}`}
                          style={[styles.farmingTypeChip, active && styles.farmingTypeChipActive]}
                          activeOpacity={0.8}
                          onPress={() => setDraft((d) => ({ ...d, farmingType: code }))}
                          hitSlop={FARMING_TYPE_CHIP_HIT_SLOP}
                          accessibilityRole="radio"
                          accessibilityLabel={farmingTypeLabel(code)}
                          accessibilityState={{ selected: active, checked: active }}
                        >
                          <Text
                            style={[
                              styles.farmingTypeChipText,
                              active && styles.farmingTypeChipTextActive,
                            ]}
                          >
                            {farmingTypeLabel(code)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {field('farmingType', t('farmer.profile.personal.farmingTypePlaceholder'), {
                    maxLength: 120,
                    testID: 'personalDetails.input.farmingType',
                  })}
                </>
              ) : (
                <Text style={styles.detailValue}>{data.farmingType || notProvidedText}</Text>
              )}
            </View>
          </View>
        </View>

        {isEditing && (
          <View style={styles.editActionsRow}>
            <Pressable style={styles.cancelBtn} onPress={cancelEdit} disabled={saving}>
              <Text style={styles.cancelBtnText}>{t('farmer.common.cancel')}</Text>
            </Pressable>
            <Pressable
              style={[styles.saveBtn, saving && styles.editBtnDisabled]}
              onPress={() => void saveEdit()}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color={P.white} />
              ) : (
                <Text style={styles.saveBtnText}>{t('farmer.profile.save')}</Text>
              )}
            </Pressable>
          </View>
        )}
      </ScrollView>
      )}
    </SafeAreaView>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Styles
// ──────────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.paleStoneBg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.surfaceMuted,
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center', justifyContent: 'center',
  },
  headerCenter: { flex: 1, paddingLeft: 12 },
  headerTitle: { fontSize: typography.title, fontWeight: '700', color: P.ink, lineHeight: 22 },
  headerSubtitle: { fontSize: typography.bodySmall, color: P.twGray500, marginTop: 1 },
  editBtn: {
    width: 40, height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: P.twEmerald100,
    backgroundColor: P.twGreen50,
    alignItems: 'center', justifyContent: 'center',
  },
  editBtnSavePill: {
    width: undefined,
    minWidth: 68,
    paddingHorizontal: 14,
    backgroundColor: P.primary,
    borderColor: P.primary,
  },
  editBtnDisabled: { opacity: 0.5 },
  editBtnSaveText: { fontSize: typography.bodySmall, fontWeight: '700', color: P.white },

  centerFill: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  loadingText: { marginTop: 12, fontSize: typography.body, color: P.twGray500 },
  loadErrorText: { fontSize: typography.body, color: P.red600, textAlign: 'center', marginBottom: 12 },
  retryBtn: {
    paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10,
    backgroundColor: P.twGreen50, borderWidth: 1, borderColor: P.twEmerald100,
  },
  retryBtnText: { fontSize: typography.body, fontWeight: '700', color: P.primary },
  saveErrorText: {
    fontSize: typography.body, color: P.red600, fontWeight: '600',
    marginHorizontal: 16, marginTop: 12,
  },

  scrollContent: { paddingBottom: 16 },

  profileHero: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 16,
    marginHorizontal: 12,
    marginTop: 12,
    padding: 14,
    gap: 14,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  avatarWrap: { position: 'relative' },
  avatar: {
    width: 74, height: 74, borderRadius: 37,
    borderWidth: 2.5, borderColor: P.white,
    backgroundColor: P.green100,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarInitials: { fontSize: typography.headline, fontWeight: '700', color: P.primary },
  avatarBusy: {
    ...StyleSheet.absoluteFill,
    borderRadius: 37,
    backgroundColor: P.green100,
    opacity: 0.85,
    alignItems: 'center', justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute', bottom: 0, right: -2,
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: P.primary,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: P.white,
  },
  heroTextWrap: { flex: 1 },
  heroName: { fontSize: typography.title, fontWeight: '700', color: P.twGray900 },
  heroSub: { fontSize: typography.bodySmall, color: P.twGray500, marginTop: 3 },

  sectionCard: {
    backgroundColor: P.white,
    borderRadius: 16,
    marginHorizontal: 12, marginTop: 12,
    paddingBottom: 2,
    overflow: 'hidden',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  sectionLabel: {
    fontSize: typography.caption, fontWeight: '700', color: P.stoneMuted,
    letterSpacing: 0.8,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6,
  },

  detailRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 10,
  },
  detailRowLast: { paddingBottom: 12 },
  detailRowSplit: { flexDirection: 'row', paddingVertical: 6, alignItems: 'flex-start' },
  splitCell: {
    flex: 1,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  detailContent: { flex: 1 },
  detailLabel: { fontSize: typography.caption, color: P.twGray500, fontWeight: '600', marginBottom: 2 },
  detailValue: { fontSize: typography.body, fontWeight: '600', color: P.twGray900, lineHeight: 21 },
  rowDivider: { height: 1, backgroundColor: P.twGray100, marginHorizontal: 14 },

  editInputError: { borderColor: P.red600, backgroundColor: P.red50 },
  fieldErrorText: { color: P.red600, fontSize: typography.bodySmall, fontWeight: '600', marginTop: 4 },
  editInput: {
    fontSize: typography.body, fontWeight: '600', color: P.twGray900,
    backgroundColor: P.twGray50,
    borderWidth: 1, borderColor: P.twGray200,
    borderRadius: 10,
    paddingVertical: 9, paddingHorizontal: 12,
    marginTop: 4,
    textAlignVertical: 'top',
  },

  lockedBadge: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: P.twGray100, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 4,
    gap: 4, marginLeft: 8,
  },
  lockedBadgeIcon: { fontSize: typography.caption },
  lockedBadgeText: { fontSize: typography.caption, fontWeight: '600', color: P.twGray500 },

  verifiedBadge: {
    backgroundColor: P.twGreen100, borderRadius: 10,
    paddingHorizontal: 10, paddingVertical: 4,
    marginLeft: 8,
  },
  verifiedBadgeText: { fontSize: typography.bodySmall, fontWeight: '700', color: P.twGreen600 },

  emailHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  verifyEmailBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: P.twGreen50,
    borderWidth: 1,
    borderColor: P.twEmerald100,
    marginLeft: 8,
  },
  verifyEmailBtnText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.primary,
  },
  emailOtpBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: P.paleStoneBg,
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  emailOtpPrompt: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.twGray700,
    marginBottom: 6,
  },
  emailOtpMock: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.primary,
    marginBottom: 6,
  },
  emailOtpInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emailOtpInput: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray900,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.twGray200,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  emailOtpConfirmBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: P.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emailOtpConfirmText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.white,
  },
  emailOtpFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  emailOtpLink: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.primary,
  },
  emailOtpMutedLink: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: P.twGray500,
  },

  editActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 14,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 13, borderRadius: 12,
    borderWidth: 1.5, borderColor: P.twGray200,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: P.white,
  },
  cancelBtnText: { fontSize: typography.body, fontWeight: '600', color: P.twGray600 },
  saveBtn: {
    flex: 1.4,
    paddingVertical: 13, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: P.primary,
  },
  saveBtnText: { fontSize: typography.body, fontWeight: '700', color: P.white },

  farmingTypeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
    marginBottom: 8,
  },
  farmingTypeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.paleStoneBg,
  },
  farmingTypeChipActive: {
    borderColor: P.primary,
    backgroundColor: P.twGreen50,
  },
  farmingTypeChipText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.twGray500,
  },
  farmingTypeChipTextActive: {
    color: P.primary,
    fontWeight: '700',
  },
});
