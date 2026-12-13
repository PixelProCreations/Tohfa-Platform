import { evalCertificateWarning, type Certification } from '../../../api/farmer';
import { shortMonthKey, type AuditTier, type AuditType } from '../../../api/audits';
import type { AuditCountdown } from '../../dashboard/dashboardWidgets';
import { t, type TranslationKey } from '../../../../../i18n/farmer';
import { colors, authPalette as P, MIN_TOUCH_TARGET } from '../../../theme';

export interface PersonalDetailsData {
  fullName: string;
  dob: string;
  mobile: string;
  aadhaar: string;
  yearsInOrganic: string;
  farmingType: string;
  farmName: string;
  location: string;
  /** BR-259: the farmer's own photo (short-lived signed URL from GET /farmers/me), or null. */
  photoUrl?: string | null;
}

export interface FarmDetailsData {
  acres: string;
  zones: string;
  farms: string;
  fmbPts: string;
  waterSource: string;
  tags: string[];
}

/**
 * Mirrors `displayStatus` in CertificationsScreen deliberately: both screens must
 * agree on what "expiring" means, and both derive it from the server-computed
 * `daysToExpiry` plus the `certExpiryWarningDays` threshold from system config --
 * never a hardcoded window (root CLAUDE.md §2.7).
 */
export type CertDisplayStatus = 'active' | 'expiring' | 'expired';

export function certDisplayStatus(
  cert: Certification,
  warningThreshold: number,
): CertDisplayStatus {
  const warning = evalCertificateWarning(cert.daysToExpiry, warningThreshold);
  if (warning.isExpired) return 'expired';
  if (warning.isWarning) return 'expiring';
  return 'active';
}

export const CERT_TONE: Record<
  CertDisplayStatus,
  { bg: string; border: string; fg: string; labelKey: TranslationKey }
> = {
  active: {
    bg: P.certCardBg,
    border: P.sageTintBg,
    fg: colors.brandGreen,
    labelKey: 'farmer.profile.stats.certValid',
  },
  expiring: {
    bg: P.warnCardBg,
    border: P.warnCardBorder,
    fg: P.orange900,
    labelKey: 'farmer.profile.cert.expiring',
  },
  expired: {
    bg: P.red50,
    border: P.orange400,
    fg: P.red800,
    labelKey: 'farmer.certifications.expired',
  },
};

/** The 3 fixed farming-type codes this screen's chip picker offers. */
export const FARMING_TYPE_CODES = ['ORGANIC', 'NATURAL', 'BIODYNAMIC'] as const;
export type FarmingTypeCode = (typeof FARMING_TYPE_CODES)[number];

export function isFarmingTypeCode(value: string): value is FarmingTypeCode {
  return (FARMING_TYPE_CODES as readonly string[]).includes(value);
}

/**
 * Registration stores display strings like "Organic", "Natural", or "Bio-dynamic",
 * while profile chips use `ORGANIC` / `NATURAL` / `BIODYNAMIC`. Normalizes any known
 * spelling to its canonical code so fetched farmer profiles display and edit consistently.
 */
export function normalizeFarmingTypeCode(raw: string | null | undefined): FarmingTypeCode | null {
  if (!raw) return null;
  const compact = raw.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (compact === 'ORGANIC') return 'ORGANIC';
  if (compact === 'NATURAL') return 'NATURAL';
  if (compact === 'BIODYNAMIC') return 'BIODYNAMIC';
  return null;
}

/**
 * Translated label for a farming-type value (`ORGANIC`, `Organic`, `Bio-dynamic`, etc.),
 * falling back to the trimmed raw string when the farmer registered with another option
 * (e.g. "Mixed"), and blank only when nothing is stored.
 */
export function farmingTypeLabel(code: string): string {
  const canonical = normalizeFarmingTypeCode(code);
  if (canonical !== null) {
    return t(`farmer.profile.farmingType.${canonical}` as TranslationKey);
  }
  return code.trim();
}

/** Translated label for a farm's `landBoundaryContext` tag code, falling back to the raw
 * code (humanised) for anything outside the 7 known values -- see `loadFarms` below. */
export function farmTagLabel(code: string): string {
  switch (code) {
    case 'stand_alone':
      return t('farmer.profile.farm.tag.standAlone');
    case 'lower_hill':
      return t('farmer.profile.farm.tag.lowerHill');
    case 'forest_boundaries':
      return t('farmer.profile.farm.tag.forest');
    case 'upper_hill':
      return t('farmer.profile.farm.tag.upperHill');
    case 'forest_fire':
      return t('farmer.profile.farm.tag.forestFire');
    case 'wildlife_zone':
      return t('farmer.profile.farm.tag.wildlife');
    case 'chemical_sprayed':
      return t('farmer.profile.farm.tag.chemicalSprayed');
    default:
      return code.replace(/_/g, ' ');
  }
}

/** 'en-GB' short date (e.g. "20 Apr 2026") for a real server date -- never a
 *  hardcoded sample date. Shared by the Audits and Soil Test cards below. */
export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function auditTypeKey(auditType: AuditType): TranslationKey {
  return auditType === 'EXTERNAL'
    ? 'farmer.profile.audits.external'
    : 'farmer.profile.audits.internal';
}

/** Dot/score colour from the audit's real tier (BR-04a) -- never a guessed pass/fail. */
export function auditToneColor(tier: AuditTier | null): string {
  if (tier === 'POOR') return P.red800;
  if (tier === 'MODERATE') return P.orange800;
  if (tier === 'GOOD' || tier === 'EXCELLENT') return colors.brandGreen;
  return P.slate400;
}

/**
 * Same countdown wording DashboardScreen's mini audit card uses (its own
 * `auditMiniValue`, not exported) -- reimplemented here against the same
 * i18n keys so the two surfaces agree, rather than inventing new copy.
 */
export function auditPillValue(countdown: AuditCountdown): string {
  switch (countdown.kind) {
    case 'none':
      return t('farmer.dashboard.header.auditNone');
    case 'inProgress':
      return t('farmer.audits.status.inProgress');
    case 'today':
      return t('farmer.dashboard.header.auditToday');
    case 'tomorrow':
      return t('farmer.dashboard.header.auditTomorrow');
    case 'inDays':
      return t('farmer.profile.daysShort', { days: countdown.days });
    case 'past':
      return t('farmer.dashboard.header.auditDate', {
        day: countdown.day,
        month: t(shortMonthKey(countdown.monthIndex) as TranslationKey),
      });
    case 'unknown':
      return '—';
  }
}

/** Bar/score colour for one farm-rating category, from its 0-10 score (null = not yet rated). */
export function ratingBarColor(score: number | null): string {
  return score === null
    ? P.slate300
    : score >= 8
      ? colors.brandGreen
      : score >= 6
        ? P.green700
        : score >= 4
          ? P.orange700
          : P.red600;
}

/** Extra touch area around the small text-link action on each Profile card header. */
export const CARD_ACTION_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

export interface TouchSlop {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * hitSlop that grows a control drawn `visualSize` dp tall (and wide) to MIN_TOUCH_TARGET. The
 * profile's small badges and pills are the owner's design and must keep their drawn size; the
 * extra tap area is invisible, so farmers with wet or gloved hands still hit them.
 */
export function hitSlopToMinTouch(visualSize: number): TouchSlop {
  const extra = Math.max(0, Math.ceil((MIN_TOUCH_TARGET - visualSize) / 2));
  return { top: extra, bottom: extra, left: extra, right: extra };
}

/**
 * Drawn sizes of the profile's small controls, as styled in profileStyles.ts and
 * PersonalDetailsScreen.tsx. They only feed the hitSlop below; change them with the style.
 */
const AVATAR_BADGE_SIZE = 26; // avatarEditBadge / cameraBadge
const EMAIL_VERIFY_PILL_HEIGHT = 28; // verifyEmailBtn: caption text + paddingVertical 6 + border
const FARMING_TYPE_CHIP_HEIGHT = 30; // farmingTypeChip: bodySmall text + paddingVertical 6 + border
const EMAIL_CODE_CONFIRM_HEIGHT = 36; // emailOtpConfirmBtn: bodySmall text + paddingVertical 10
const EMAIL_CODE_LINK_HEIGHT = 15; // Resend / Cancel: bare caption text
/** Gap above the Resend / Cancel row (emailOtpFooterRow marginTop). */
const EMAIL_CODE_LINK_GAP = 8;

/** Avatar pencil (Profile header) and camera badge (Personal Details). */
export const AVATAR_BADGE_HIT_SLOP = hitSlopToMinTouch(AVATAR_BADGE_SIZE);
/** "Verify OTP" pill beside the email. Width is already over 44, so only the height grows. */
export const EMAIL_VERIFY_HIT_SLOP = { ...hitSlopToMinTouch(EMAIL_VERIFY_PILL_HEIGHT), left: 0, right: 0 };
/** Farming-type chips; they sit in a wrapped row, so only the height grows. */
export const FARMING_TYPE_CHIP_HIT_SLOP = { ...hitSlopToMinTouch(FARMING_TYPE_CHIP_HEIGHT), left: 0, right: 0 };
/** The code box's Verify button, beside the code input. */
export const EMAIL_CODE_CONFIRM_HIT_SLOP = { ...hitSlopToMinTouch(EMAIL_CODE_CONFIRM_HEIGHT), left: 0, right: 0 };
/**
 * Resend / Cancel text links. The top grows only by the gap above the row so it never takes taps
 * meant for the Verify button just above it; the rest of the missing height goes below.
 */
export const EMAIL_CODE_LINK_HIT_SLOP: TouchSlop = {
  ...hitSlopToMinTouch(EMAIL_CODE_LINK_HEIGHT),
  top: EMAIL_CODE_LINK_GAP,
  bottom: Math.max(0, MIN_TOUCH_TARGET - EMAIL_CODE_LINK_HEIGHT - EMAIL_CODE_LINK_GAP),
};

/**
 * The Soil Test card's History and Upload actions. Both open the farm the card's
 * latest-test summary reads (useProfileData's fetchSoilTest uses farms[0]): History
 * used to navigate with no farm at all, so its own "Upload New Report" then opened
 * the upload form with an empty farm id. A farmer with no farm still gets '' --
 * UploadNewSoilTest's "no farm" error explains that, a missing button would not.
 */
export function soilCardActions({
  farms,
  onNavigateToSoilTest,
  onNavigateToUploadSoilTest,
  showSoilModal,
}: {
  farms: readonly { id: string }[];
  onNavigateToSoilTest?: ((farmId: string) => void) | undefined;
  onNavigateToUploadSoilTest?: ((farmId: string) => void) | undefined;
  showSoilModal: () => void;
}): { onHistory: () => void; onUploadSoilTest: (() => void) | undefined } {
  const farmId = farms[0]?.id ?? '';
  return {
    onHistory: () => (onNavigateToSoilTest ? onNavigateToSoilTest(farmId) : showSoilModal()),
    onUploadSoilTest: onNavigateToUploadSoilTest
      ? () => onNavigateToUploadSoilTest(farmId)
      : undefined,
  };
}
