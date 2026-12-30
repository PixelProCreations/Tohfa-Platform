import type { Step1PersonalData } from '../../../storage/registrationDraft';

export interface Step1State {
  fullName: string;
  dob: string;
  gender: string;
  mobileNumber: string;
  aadhaarNumber: string;
  /**
   * BR-33b: the last 4 digits already saved for this application (the draft never holds more).
   * When the farmer reopens step 1 (Edit from review, Back) and leaves the Aadhaar field empty,
   * these are kept; typing a full 12-digit number replaces them. They used to be put INTO the
   * 12-digit field, which showed a bare "9012" and then failed the 12-digit check, forcing a
   * full re-entry.
   */
  savedAadhaarLast4: string;
  addressLine1: string;
  village: string;
  taluk: string;
  district: string;
  pincode: string;
  zoneId: string;
  zoneUserOverridden: boolean;
  showZoneMenu: boolean;
  availableZones: Array<{ id: string; name: string; warehouseTown: string }>;
  otp: string;
  showDatePicker: boolean;
  showGenderMenu: boolean;
  showDistrictMenu: boolean;
  // BR-32 mobile verification, inline on this step per product decision:
  // the farmer must prove ownership of the number before Step 1 can
  // complete, not just type something into the OTP box. `verifiedMobile`
  // tracks exactly which number the current `challengeId` was issued for --
  // editing the mobile field after a successful verify must re-arm this,
  // otherwise a farmer could verify one number then swap in a different one
  // before continuing.
  challengeId: string | null;
  resendAvailableAt: string | undefined;
  attemptsRemaining: number;
  verifiedMobile: string | null;
  sendingOtp: boolean;
  verifying: boolean;
  now: number;
  fieldErrors: Record<string, string>;
}

export type Step1Action =
  | { type: 'patch'; patch: Partial<Step1State> }
  | { type: 'clearError'; field: string }
  | { type: 'mergeErrors'; errors: Record<string, string> };

export function step1Reducer(state: Step1State, action: Step1Action): Step1State {
  switch (action.type) {
    case 'patch':
      return { ...state, ...action.patch };
    case 'clearError': {
      if (!state.fieldErrors[action.field]) return state;
      const next = { ...state.fieldErrors };
      delete next[action.field];
      return { ...state, fieldErrors: next };
    }
    case 'mergeErrors':
      return { ...state, fieldErrors: { ...state.fieldErrors, ...action.errors } };
  }
}

/**
 * `sessionVerifiedMobile` (BUG-07): the number already proved by OTP earlier in this session.
 * When step 1 reopens (Back from step 2) with that same saved number it starts verified, so the
 * farmer is not asked for a second OTP. Changing the number still re-arms verification, because
 * `useStep1Form` compares `verifiedMobile` with the number currently typed.
 */
export function initStep1State(
  initialData: Step1PersonalData | undefined,
  sessionVerifiedMobile: string | null = null,
  savedApplicationMobile: string | null = null,
): Step1State {
  // Clean initial mobile number (strip +91 prefix if already saved)
  const rawMobile = initialData?.mobile ?? '';
  const formatted = rawMobile !== '' ? formatMobile(rawMobile) : null;
  // BR-32: a number counts as proved when it was OTP-verified this session, or when it is the
  // number step 1 was already completed with for a server application -- step 1 cannot complete
  // without the OTP (useStep1Form.handleContinue), so reopening it from the review screen must
  // not ask again. A different number is never covered by either.
  const provedNumbers = [sessionVerifiedMobile, savedApplicationMobile]
    .filter((m): m is string => m !== null && m !== '')
    .map(formatMobile);
  const verifiedMobile = formatted !== null && provedNumbers.includes(formatted) ? formatted : null;
  const savedLast4 = (initialData?.aadhaarLast4 ?? '').replace(/\D/g, '');
  return {
    fullName: initialData?.fullName ?? '',
    dob: initialData?.dob ?? '',
    gender: initialData?.gender ?? '',
    mobileNumber: rawMobile.replace(/^\+91\s?/, ''),
    aadhaarNumber: (initialData?.aadhaarNumber ?? '').replace(/\D/g, ''),
    savedAadhaarLast4: /^\d{4}$/.test(savedLast4) ? savedLast4 : '',
    addressLine1: initialData?.addressLine1 ?? '',
    village: initialData?.village ?? '',
    taluk: initialData?.taluk ?? '',
    district: initialData?.district ?? 'The Nilgiris',
    pincode: initialData?.pincode ?? '643217',
    zoneId: initialData?.zoneId ?? '',
    zoneUserOverridden: Boolean(initialData?.zoneId),
    showZoneMenu: false,
    availableZones: [],
    otp: '',
    showDatePicker: false,
    showGenderMenu: false,
    showDistrictMenu: false,
    challengeId: null,
    resendAvailableAt: undefined,
    attemptsRemaining: 3,
    verifiedMobile,
    sendingOtp: false,
    verifying: false,
    now: Date.now(),
    fieldErrors: {},
  };
}

export function formatMobile(raw: string): string {
  return raw.startsWith('+') ? raw.trim() : `+91${raw.replace(/\s+/g, '').trim()}`;
}
