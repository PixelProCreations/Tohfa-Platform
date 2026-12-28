/**
 * BR-297 on the client: the details an "Application login" account carries on the Create account
 * form (login email, alternate mobile, ID proof type and number, one emergency number), for
 * POST /v1/admin/accounts and POST /v1/admin/sub-warehouse-admins. Ported verbatim from the Super
 * Admin mobile loginAccountDetails.ts (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/).
 *
 *   - the login email is REQUIRED here, although the API takes it as optional; sent trimmed and
 *     lower-cased;
 *   - phones accept what the primary mobile accepts (a 10-digit number gets the India prefix) and
 *     must be E.164 after that; the alternate mobile may not be the account's own mobile;
 *   - an ID number needs an ID type; a type without a number is fine; the number is normalised the
 *     way the server does it and must match the type's format. The full number is sent; the server
 *     keeps only the last 4 characters and never returns the rest;
 *   - an empty optional field is omitted, never sent as ''.
 *
 * `toE164` here is mobile loginAccountDetails.toE164 (a 10-digit number gets +91, any other E.164
 * number is kept), the one the Create account form uses for the primary mobile too. It is NOT
 * admin-accounts.api.ts toE164 (mobile createAdminModel.toE164, Indian numbers only, used by the
 * Admin Accounts create form): the two mobile screens accept different inputs, and so do these.
 *
 * No Angular import: the test/workforce-staff-*.test.ts suites run it in plain Node.
 */
import {
  ADMIN_EMAIL_MAX,
  ADMIN_EMAIL_TAKEN,
  ADMIN_MOBILE_PATTERN,
  normaliseIdProofNumber,
  type AdminLoginDetailsBody,
} from '../admin-accounts/admin-accounts.api';
import { EMAIL_PATTERN, ID_PROOF_NUMBER_ERROR, isValidIdProofNumber, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import type { StaffIdProofType } from './workforce-staff.api';

export { ID_PROOF_NUMBER_ERROR, isValidIdProofNumber };

// ─── Form model ──────────────────────────────────────────────────────────────

/** Text fields hold what was typed ('' = none); the ID type holds null until picked. */
export interface LoginDetailsForm {
  email: string;
  altMobile: string;
  idProofType: StaffIdProofType | null;
  /** As typed; normalised (normaliseIdProofNumber) for checking and sending. */
  idProofNumber: string;
  emergencyPhone: string;
}

export function emptyLoginDetails(): LoginDetailsForm {
  return { email: '', altMobile: '', idProofType: null, idProofNumber: '', emergencyPhone: '' };
}

// ─── Phones ──────────────────────────────────────────────────────────────────

/** The field helper: "10-digit Indian mobile number". */
const INDIA_PREFIX = '+91';
const TEN_DIGITS = /^[0-9]{10}$/;

/** E.164 for the login endpoints, or null when it cannot be one. */
export function toE164(mobile: string): string | null {
  const compact = mobile.replace(/[\s-]/g, '');
  const candidate = TEN_DIGITS.test(compact) ? `${INDIA_PREFIX}${compact}` : compact;
  return ADMIN_MOBILE_PATTERN.test(candidate) ? candidate : null;
}

// ─── Validation ──────────────────────────────────────────────────────────────

const E = {
  emailRequired: 'staffAccountCreate.error.loginEmailRequired',
  email: 'staffAccountCreate.error.email',
  phone: 'staffAccountCreate.error.loginPhone',
  altMobileSame: 'staffAccountCreate.error.altMobileSame',
  idProofTypeNeeded: 'staffAccountCreate.error.idProofTypeNeeded',
} as const;

/**
 * Field -> message key for every login detail that would be refused. `mobile` is the account's own
 * mobile as typed; the "same as own mobile" check runs only when it normalises to E.164.
 */
export function validateLoginDetails(login: LoginDetailsForm, mobile: string): FieldErrors {
  const errors: FieldErrors = {};

  const email = login.email.trim();
  if (email === '') errors['login.email'] = E.emailRequired;
  else if (email.length > ADMIN_EMAIL_MAX || !EMAIL_PATTERN.test(email)) errors['login.email'] = E.email;

  const altText = login.altMobile.trim();
  if (altText !== '') {
    const alt = toE164(altText);
    const own = toE164(mobile);
    if (alt === null) errors['login.altMobile'] = E.phone;
    else if (own !== null && alt === own) errors['login.altMobile'] = E.altMobileSame;
  }

  const idNumber = normaliseIdProofNumber(login.idProofNumber);
  if (idNumber !== '') {
    if (login.idProofType === null) errors['login.idProofType'] = E.idProofTypeNeeded;
    else if (!isValidIdProofNumber(login.idProofType, idNumber)) errors['login.idProofNumber'] = ID_PROOF_NUMBER_ERROR[login.idProofType];
  }

  const emergencyText = login.emergencyPhone.trim();
  if (emergencyText !== '' && toE164(emergencyText) === null) errors['login.emergencyPhone'] = E.phone;

  return errors;
}

// ─── Payload ─────────────────────────────────────────────────────────────────

/** The BR-297 part of a login create body, for details that passed validateLoginDetails. */
export function buildLoginDetailsPayload(login: LoginDetailsForm): AdminLoginDetailsBody {
  const out: AdminLoginDetailsBody = {};
  const email = login.email.trim().toLowerCase();
  if (email !== '') out.email = email;
  const altMobile = login.altMobile.trim() === '' ? null : toE164(login.altMobile);
  if (altMobile !== null) out.altMobile = altMobile;
  if (login.idProofType !== null) out.idProofType = login.idProofType;
  const idProofNumber = normaliseIdProofNumber(login.idProofNumber);
  if (idProofNumber !== '') out.idProofNumber = idProofNumber;
  const emergency = login.emergencyPhone.trim() === '' ? null : toE164(login.emergencyPhone);
  if (emergency !== null) out.emergencyContactPhone = emergency;
  return out;
}

// ─── Server errors ───────────────────────────────────────────────────────────

/** Login body path -> form field. Staff paths (body.phone, body.altPhone, ...) mean nothing here. */
const LOGIN_FIELD_OF_PATH: Readonly<Record<string, AccountFormField>> = {
  fullName: 'firstName',
  mobile: 'mobile',
  zoneId: 'zone',
  warehouseId: 'warehouse',
  email: 'login.email',
  altMobile: 'login.altMobile',
  idProofType: 'login.idProofType',
  idProofNumber: 'login.idProofNumber',
  emergencyContactPhone: 'login.emergencyPhone',
};

/** The form field a login endpoint's error path points at ("body.altMobile" -> "login.altMobile"), or null. */
export function loginFieldOfApiPath(path: string): AccountFormField | null {
  const clean = path.replace(/^(body|query|params)\./, '');
  return LOGIN_FIELD_OF_PATH[clean] ?? null;
}

/**
 * Inline errors for a failed login create: a taken email (409 ADMIN_EMAIL_TAKEN) or mobile (409
 * CONFLICT at body.mobile), a missing warehouse (WAREHOUSE_REQUIRED), and "check this value" for a
 * 422 field.
 */
export function loginServerFieldErrors(code: string, errors: Record<string, string[]> | undefined): FieldErrors {
  if (code === ADMIN_EMAIL_TAKEN) return { 'login.email': 'staffAccountCreate.error.emailTaken' };
  if (code === 'WAREHOUSE_REQUIRED') return { warehouse: 'staff.form.error.warehouse' };
  if (code === 'CONFLICT') {
    return errors !== undefined && Object.keys(errors).some((p) => loginFieldOfApiPath(p) === 'mobile') ? { mobile: 'staffAccountCreate.error.mobileTaken' } : {};
  }
  if (code !== 'VALIDATION_FAILED' || errors === undefined) return {};
  const out: FieldErrors = {};
  for (const path of Object.keys(errors)) {
    const field = loginFieldOfApiPath(path);
    if (field !== null) out[field] = 'staffAccountCreate.error.serverInvalid';
  }
  return out;
}
