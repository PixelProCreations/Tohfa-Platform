/**
 * Pure validation rules for the Profile screens' text inputs (personal details, the profile edit
 * modals, change password, FMB edit-farm area). Built on the shared validators in
 * utils/validation so a screen's submit check and its unit test run the same code.
 *
 * Limits are the API contract's field limits (docs/openapi.yaml `FarmerProfileUpdate`,
 * `FarmUpdate`, change-password body) mirrored only so the farmer sees the problem before a
 * round-trip 400 -- they are not business thresholds.
 */
import type { TranslationKey } from '../../../../i18n/farmer';
import {
  compareDecimal,
  decimal,
  email,
  indianMobile,
  integer,
  localIndianMobile,
  maxLength,
  name,
  required,
  toE164IndianMobile,
  todayInKolkata,
  type FieldRules,
  type FieldError,
  type Validator,
} from '../../utils/validation';

/** `FarmerProfileUpdate.farmingExperienceYears`: integer 0..90. */
export const FARMING_EXPERIENCE_MIN_YEARS = 0;
export const FARMING_EXPERIENCE_MAX_YEARS = 90;
/** `FarmerProfileUpdate.address` maxLength. */
export const ADDRESS_MAX_LENGTH = 300;
/** `FarmUpdate.name` / `village` / `taluk` / `district` maxLength. */
export const FARM_NAME_MAX_LENGTH = 120;
/** `FarmUpdate.waterSources[]` item maxLength. */
export const WATER_SOURCE_MAX_LENGTH = 60;
/** change-password `newPassword`: minLength 10, maxLength 128. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
/**
 * Generic upper bounds for fields the spec does not bound (SPEC GAP): acreage and the number of
 * zones a profile edit may state. Deliberately loose -- they only stop an obviously mistyped value.
 */
export const ACRES_MAX = '100000';
export const ZONES_MAX = '1000';

// Keys that are not in the farmer catalogue yet (added by the orchestrator from keys_B.json).
const KEY_MUST_BE_POSITIVE = 'farmer.validation.mustBePositive' as TranslationKey;
const KEY_PASSWORD_MISMATCH = 'farmer.validation.passwordMismatch' as TranslationKey;
const KEY_INVALID_FORMAT = 'farmer.profile.personal.invalidFormat' as TranslationKey;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(monthIdx: number): string | undefined {
  return MONTHS[monthIdx];
}

/**
 * "D Mon YYYY" (the profile's display format) to YYYY-MM-DD, or null when it does not round-trip
 * to a real calendar date. Stricter than a bare day <= 31 check: "31 Feb 1980" is rejected.
 */
export function parseDobInput(text: string): string | null {
  const m = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [, dStr, moStr, yStr] = m;
  if (!dStr || !moStr || !yStr) return null;
  const monthIdx = MONTHS.findIndex((mo) => mo.toLowerCase() === moStr.toLowerCase());
  if (monthIdx < 0) return null;
  const day = Number(dStr);
  const year = Number(yStr);
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return null;
  return `${yStr}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Optional "D Mon YYYY" date of birth that is a real date and not in the future. */
export function displayDob(today?: string): Validator {
  return (value) => {
    if (value.trim().length === 0) return null;
    const iso = parseDobInput(value);
    if (iso === null) return { key: KEY_INVALID_FORMAT };
    const limit = today ?? todayInKolkata();
    return iso > limit ? { key: 'farmer.validation.dateInFuture' as TranslationKey } : null;
  };
}

/** Optional gender text: MALE / FEMALE / OTHER or M / F / O (case-insensitive) -- the API enum. */
export function genderText(): Validator {
  return (value) => {
    const v = value.trim().toUpperCase();
    if (v.length === 0) return null;
    return ['MALE', 'M', 'FEMALE', 'F', 'OTHER', 'O'].includes(v) ? null : { key: KEY_INVALID_FORMAT };
  };
}

/** A decimal strictly greater than zero (blank passes; pair with `required()`). */
export function positiveDecimal(max: string): Validator {
  // No decimal-place cap: saved areas can carry map-measured fractions (e.g. 2.4691358) and the
  // API only requires areaAcres > 0.
  const base = decimal({ max });
  return (value) => {
    const text = value.trim();
    if (text.length === 0) return null;
    const error = base(text);
    if (error !== null) return error;
    return compareDecimal(text, '0') > 0 ? null : { key: KEY_MUST_BE_POSITIVE };
  };
}

/** Comma-separated list where every item is at most `max` characters. */
export function commaItemsMaxLength(max: number): Validator {
  return (value) => {
    const tooLong = value.split(',').some((item) => item.trim().length > max);
    return tooLong ? { key: 'farmer.validation.tooLong' as TranslationKey, params: { max } } : null;
  };
}

/** Passwords are never trimmed: a space is a legitimate character. */
export function passwordMinLength(min: number): Validator {
  return (value) =>
    value.length > 0 && value.length < min ? { key: 'farmer.validation.tooShort' as TranslationKey, params: { min } } : null;
}

export function passwordMaxLength(max: number): Validator {
  return (value) =>
    value.length > max ? { key: 'farmer.validation.tooLong' as TranslationKey, params: { max } } : null;
}

/** Fails unless the value equals `other()` (evaluated lazily so it sees the current form). */
export function matches(other: () => string): Validator {
  return (value): FieldError | null => (value === other() ? null : { key: KEY_PASSWORD_MISMATCH });
}

// ── Field rule sets ─────────────────────────────────────────────────────────

/** ProfileScreen's "edit personal details" modal and PersonalDetailsScreen's edit mode. */
export type PersonalField = 'fullName' | 'dob' | 'yearsInOrganic' | 'farmName' | 'location';

export const PERSONAL_RULES: FieldRules<PersonalField> = {
  fullName: [required(), name()],
  dob: [displayDob()],
  yearsInOrganic: [integer({ min: FARMING_EXPERIENCE_MIN_YEARS, max: FARMING_EXPERIENCE_MAX_YEARS })],
  farmName: [maxLength(FARM_NAME_MAX_LENGTH)],
  location: [maxLength(ADDRESS_MAX_LENGTH)],
};

/** PersonalDetailsScreen has `address`, `gender`, `altMobile`, `email`, and `farmingType`. */
export type PersonalDetailsField =
  | 'fullName'
  | 'dob'
  | 'gender'
  | 'altMobile'
  | 'email'
  | 'address'
  | 'yearsInOrganic'
  | 'farmingType';

export const PERSONAL_DETAILS_RULES: FieldRules<PersonalDetailsField> = {
  fullName: PERSONAL_RULES.fullName!,
  dob: PERSONAL_RULES.dob!,
  gender: [genderText()],
  altMobile: [indianMobile()],
  email: [email()],
  address: [maxLength(ADDRESS_MAX_LENGTH)],
  yearsInOrganic: PERSONAL_RULES.yearsInOrganic!,
  farmingType: [maxLength(FARM_NAME_MAX_LENGTH)],
};

// ── Alternate mobile ────────────────────────────────────────────────────────

/** Local digits in an Indian mobile; the API's `Mobile` is `+91` plus these. */
const LOCAL_MOBILE_DIGITS = 10;
/** A leading 0 (trunk prefix) or a 91 country code adds this many digits in front. */
const TRUNK_PREFIX_DIGITS = 1;
const COUNTRY_CODE_DIGITS = 2;

/**
 * Cleans what the farmer types or pastes into the alternate-mobile box. It replaces a fixed
 * `maxLength`, which used to cut the last digit off `+91 98765 43210` (15 characters against a
 * 14-character limit) and then reported a valid number as invalid. Instead the limit is counted in
 * digits: 10 local digits, plus a leading 0 or a `+91` / `91` country code when the farmer uses one.
 * Digits after a complete number are dropped -- never the ones before them -- and anything that is
 * not a digit, `+`, space or hyphen is ignored. Whether the result is a real mobile is still the
 * validator's job (`indianMobile`), so the farmer sees the problem instead of a silently changed number.
 */
export function limitAltMobileInput(text: string): string {
  const cleaned = text.replace(/[^\d+\s-]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  const hasCountryCode =
    cleaned.trimStart().startsWith('+') || (digits.length > LOCAL_MOBILE_DIGITS && digits.startsWith('91'));
  const maxDigits = hasCountryCode
    ? LOCAL_MOBILE_DIGITS + COUNTRY_CODE_DIGITS
    : digits.startsWith('0')
      ? LOCAL_MOBILE_DIGITS + TRUNK_PREFIX_DIGITS
      : LOCAL_MOBILE_DIGITS;
  let kept = 0;
  let out = '';
  for (const ch of cleaned) {
    if (/\d/.test(ch)) {
      if (kept >= maxDigits) continue;
      kept += 1;
    }
    out += ch;
  }
  return out;
}

/**
 * An Indian mobile in the same `+91 XXXXX XXXXX` shape as the alternate-mobile placeholder, so the
 * view row, the edit box and the hint all read alike. A value that is not an Indian mobile is shown
 * as stored (trimmed) rather than rewritten into something the farmer never entered.
 */
export function formatIndianMobile(raw: string | null | undefined): string {
  if (!raw) return '';
  const local = localIndianMobile(raw);
  if (local === null) return raw.trim();
  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
}

const KEY_ALT_MOBILE_SAME_AS_PRIMARY: TranslationKey = 'farmer.profile.personal.altMobileSameAsPrimary';

/**
 * The server rejects an alternate mobile equal to the primary with a 422; checking it here as
 * well lets the farmer see it under the field before a round trip. Compared as E.164 so
 * `98123 45678` and `+919812345678` count as the same number.
 */
export function altMobileDiffersFrom(primaryMobile: string | null | undefined): Validator {
  const primary = primaryMobile ? toE164IndianMobile(primaryMobile) : null;
  return (value) => {
    if (primary === null || value.trim().length === 0) return null;
    return toE164IndianMobile(value) === primary ? { key: KEY_ALT_MOBILE_SAME_AS_PRIMARY } : null;
  };
}

/** PERSONAL_DETAILS_RULES plus the rule that needs the farmer's own primary mobile. */
export function personalDetailsRules(primaryMobile: string | null | undefined): FieldRules<PersonalDetailsField> {
  return {
    ...PERSONAL_DETAILS_RULES,
    altMobile: [...(PERSONAL_DETAILS_RULES.altMobile ?? []), altMobileDiffersFrom(primaryMobile)],
  };
}

/** ProfileScreen's "edit farm" modal. */
export type FarmField = 'acres' | 'zones' | 'waterSource';

export const FARM_RULES: FieldRules<FarmField> = {
  acres: [positiveDecimal(ACRES_MAX)],
  zones: [integer({ min: 0, max: ZONES_MAX })],
  waterSource: [maxLength(WATER_SOURCE_MAX_LENGTH * 10), commaItemsMaxLength(WATER_SOURCE_MAX_LENGTH)],
};

/** Change-password screen / modal. */
export type PasswordField = 'currentPassword' | 'newPassword' | 'confirmPassword';

export function passwordRules(getNewPassword: () => string): FieldRules<PasswordField> {
  return {
    currentPassword: [required()],
    newPassword: [required(), passwordMinLength(PASSWORD_MIN_LENGTH), passwordMaxLength(PASSWORD_MAX_LENGTH)],
    confirmPassword: [required(), matches(getNewPassword)],
  };
}

/** ZoneDetailsModal: `PlotCreate.name` 1..120; `areaAcres` exclusiveMinimum 0. */
export type ZoneField = 'name' | 'areaText';
export const ZONE_NAME_MAX_LENGTH = 120;

export const ZONE_RULES: FieldRules<ZoneField> = {
  name: [required(), maxLength(ZONE_NAME_MAX_LENGTH)],
  areaText: [positiveDecimal(ACRES_MAX)],
};

/** ZonesScreen's edit-details modal. Crop is local-only (never sent), bounded generically (SPEC GAP). */
export type ZoneEditField = 'name' | 'cropName' | 'cropDay';
export const ZONE_CROP_NAME_MAX_LENGTH = 60;
/** SPEC GAP: no spec limit for "day of crop"; a generic ceiling stops a mistyped value. */
export const ZONE_CROP_DAY_MAX = '1000';

export const ZONE_EDIT_RULES: FieldRules<ZoneEditField> = {
  name: [maxLength(ZONE_NAME_MAX_LENGTH)],
  cropName: [maxLength(ZONE_CROP_NAME_MAX_LENGTH)],
  cropDay: [integer({ min: 0, max: ZONE_CROP_DAY_MAX })],
};
