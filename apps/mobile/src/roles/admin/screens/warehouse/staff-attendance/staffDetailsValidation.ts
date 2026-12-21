/**
 * BR-295 on the client: the staff details of the Create account form
 * (personal, contact, ID proof, employment, bank account, emergency contact).
 *
 * Pure and React-free so it runs in plain Node tests. It mirrors the server
 * rules of POST /admin/warehouse-staff (warehouse-staff.schema.ts) so the
 * admin sees a mistake next to the field before sending; the server checks
 * everything again and its 422 / 409 answers are mapped back onto the same
 * fields (serverFieldErrors).
 *
 * The payload carries exactly what the server accepts, because the body is
 * strict (an unknown key is 422):
 *   - text is trimmed, and an empty optional field is omitted, never sent as ''
 *     (the server answers 422 to a blank string, BR-295 item 1);
 *   - email is lower-cased, IFSC upper-cased, phones compacted like the
 *     primary mobile (spaces and dashes removed);
 *   - the confirm-account field is a client check only and is never sent;
 *   - the bank account and the emergency contact are each all-or-nothing:
 *     omitted while untouched, every required field once started;
 *   - the ID proof number (BR-298) is checked and sent as on the login path
 *     (loginAccountDetails.ts): normalised (spaces and hyphens removed,
 *     upper-cased), it needs an ID type and must match that type's format; the
 *     full number is sent and the server keeps only its last 4 characters;
 *   - middle name, marital status, guardian name, nationality and a name on
 *     the ID proof are not collected (BR-295), so they are never sent.
 */
import {
  ADMIN_ID_PROOF_NUMBER_PATTERNS,
  normaliseIdProofNumber,
  type AdminIdProofType,
} from '../../../api/adminAccounts';
import {
  STAFF_ACCOUNT_NUMBER_PATTERN,
  STAFF_EMPLOYEE_ID_PATTERN,
  STAFF_IFSC_PATTERN,
  STAFF_MIN_DATE_OF_BIRTH,
  STAFF_PHONE_PATTERN,
  STAFF_PIN_CODE_PATTERN,
  STAFF_PROFILE_LIMITS,
  type CreateStaffBankAccount,
  type CreateStaffEmergencyContact,
  type StaffBankAccountType,
  type StaffBloodGroup,
  type StaffDetailDto,
  type StaffDto,
  type StaffLimitedDto,
  type StaffEmergencyRelationship,
  type StaffEmploymentType,
  type StaffGender,
  type StaffIdProofType,
  type StaffLanguage,
  type StaffProfileFields,
} from '../../../api/staff';
import { t, type TranslationKey } from '../../../i18n';
import type { LoginField } from './loginAccountDetails';
import { formatIsoDate, parseIsoDate } from './mappers';

// ─── Form model ──────────────────────────────────────────────────────────────

export interface StaffBankForm {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  /** Client check only: never sent. */
  confirmAccountNumber: string;
  ifsc: string;
  branchName: string;
  accountType: StaffBankAccountType | null;
}

export interface StaffEmergencyForm {
  name: string;
  relationship: StaffEmergencyRelationship | null;
  phone: string;
  altPhone: string;
  address: string;
}

/** Text fields hold what was typed ('' = none); selects hold null until picked. */
export interface StaffDetailsForm {
  /** YYYY-MM-DD, '' = none. */
  dateOfBirth: string;
  gender: StaffGender | null;
  preferredLanguage: StaffLanguage | null;
  bloodGroup: StaffBloodGroup | null;
  altPhone: string;
  email: string;
  addressLine: string;
  state: string;
  district: string;
  city: string;
  pinCode: string;
  idProofType: StaffIdProofType | null;
  /** BR-298: as typed; normalised (normaliseIdProofNumber) for checking and sending. */
  idProofNumber: string;
  employeeId: string;
  employmentType: StaffEmploymentType | null;
  department: string;
  bank: StaffBankForm;
  emergency: StaffEmergencyForm;
}

export function emptyStaffDetails(): StaffDetailsForm {
  return {
    dateOfBirth: '',
    gender: null,
    preferredLanguage: null,
    bloodGroup: null,
    altPhone: '',
    email: '',
    addressLine: '',
    state: '',
    district: '',
    city: '',
    pinCode: '',
    idProofType: null,
    idProofNumber: '',
    employeeId: '',
    employmentType: null,
    department: '',
    bank: { accountHolderName: '', bankName: '', accountNumber: '', confirmAccountNumber: '', ifsc: '', branchName: '', accountType: null },
    emergency: { name: '', relationship: null, phone: '', altPhone: '', address: '' },
  };
}

type ScalarField = Exclude<keyof StaffDetailsForm, 'bank' | 'emergency'>;
export type DetailField = ScalarField | `bank.${keyof StaffBankForm}` | `emergency.${keyof StaffEmergencyForm}`;

/** Every field of the Create account form an error can be shown on (LoginField: the BR-297 login details). */
export type AccountFormField = DetailField | LoginField | 'firstName' | 'lastName' | 'mobile' | 'designation' | 'joinedOn' | 'warehouse' | 'zone';

export type FieldErrors = Partial<Record<AccountFormField, TranslationKey>>;

// ─── Normalising ─────────────────────────────────────────────────────────────

/** The same normalisation the primary mobile gets on the staff path: spaces and dashes removed. */
export function compactPhone(value: string): string {
  return value.trim().replace(/[\s-]/g, '');
}

/** Account numbers are often typed in groups; only the digits are kept. */
function compactAccountNumber(value: string): string {
  return value.replace(/\s/g, '');
}

/** zod's email check is stricter; this catches the typing mistakes, the server has the final word. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function bankStarted(bank: StaffBankForm): boolean {
  return (
    bank.accountType !== null ||
    [bank.accountHolderName, bank.bankName, bank.accountNumber, bank.confirmAccountNumber, bank.ifsc, bank.branchName].some((v) => v.trim() !== '')
  );
}

function emergencyStarted(contact: StaffEmergencyForm): boolean {
  return contact.relationship !== null || [contact.name, contact.phone, contact.altPhone, contact.address].some((v) => v.trim() !== '');
}

// ─── Validation ──────────────────────────────────────────────────────────────

const E = {
  required: 'staffAccountCreate.error.required',
  tooLong: 'staffAccountCreate.error.tooLong',
  dobInvalid: 'staffAccountCreate.error.dobInvalid',
  dobTooEarly: 'staffAccountCreate.error.dobTooEarly',
  dobFuture: 'staffAccountCreate.error.dobFuture',
  phone: 'staffAccountCreate.error.phone',
  email: 'staffAccountCreate.error.email',
  pinCode: 'staffAccountCreate.error.pinCode',
  employeeId: 'staffAccountCreate.error.employeeId',
  accountNumber: 'staffAccountCreate.error.accountNumber',
  accountMismatch: 'staffAccountCreate.error.accountMismatch',
  ifsc: 'staffAccountCreate.error.ifsc',
  idProofTypeNeeded: 'staffAccountCreate.error.idProofTypeNeeded',
} as const satisfies Record<string, TranslationKey>;

/** The wrong-format message for each ID type's number (shared with the login path, BR-297 / BR-298). */
export const ID_PROOF_NUMBER_ERROR = {
  AADHAAR: 'staffAccountCreate.error.idNumber.AADHAAR',
  PAN: 'staffAccountCreate.error.idNumber.PAN',
  DRIVING_LICENSE: 'staffAccountCreate.error.idNumber.DRIVING_LICENSE',
  VOTER_ID: 'staffAccountCreate.error.idNumber.VOTER_ID',
  PASSPORT: 'staffAccountCreate.error.idNumber.PASSPORT',
} as const satisfies Record<AdminIdProofType, TranslationKey>;

/** True when `raw`, once normalised, is a valid number for `type` (the server's patterns). */
export function isValidIdProofNumber(type: AdminIdProofType, raw: string): boolean {
  return ADMIN_ID_PROOF_NUMBER_PATTERNS[type].test(normaliseIdProofNumber(raw));
}

/**
 * Field -> message key for every detail that would be refused. `today` is the
 * Asia/Kolkata calendar date (mappers.istToday): a birth date after it is
 * refused, as the server does.
 */
export function validateStaffDetails(details: StaffDetailsForm, today: string): FieldErrors {
  const errors: FieldErrors = {};
  const optionalText = (field: DetailField, value: string, max: number) => {
    if (value.trim().length > max) errors[field] = E.tooLong;
  };
  const requiredText = (field: DetailField, value: string, max: number) => {
    const v = value.trim();
    if (v === '') errors[field] = E.required;
    else if (v.length > max) errors[field] = E.tooLong;
  };
  const optionalPhone = (field: DetailField, value: string) => {
    const v = compactPhone(value);
    if (v !== '' && !STAFF_PHONE_PATTERN.test(v)) errors[field] = E.phone;
  };

  const dob = details.dateOfBirth.trim();
  if (dob !== '') {
    if (parseIsoDate(dob) === null) errors.dateOfBirth = E.dobInvalid;
    else if (dob < STAFF_MIN_DATE_OF_BIRTH) errors.dateOfBirth = E.dobTooEarly;
    else if (dob > today) errors.dateOfBirth = E.dobFuture;
  }

  optionalPhone('altPhone', details.altPhone);
  const email = details.email.trim();
  if (email !== '' && (email.length > STAFF_PROFILE_LIMITS.email || !EMAIL_PATTERN.test(email))) errors.email = E.email;
  optionalText('addressLine', details.addressLine, STAFF_PROFILE_LIMITS.addressLine);
  optionalText('state', details.state, STAFF_PROFILE_LIMITS.state);
  optionalText('district', details.district, STAFF_PROFILE_LIMITS.district);
  optionalText('city', details.city, STAFF_PROFILE_LIMITS.city);
  const pin = details.pinCode.trim();
  if (pin !== '' && !STAFF_PIN_CODE_PATTERN.test(pin)) errors.pinCode = E.pinCode;
  // BR-298: a number needs its type (the server answers 422 at body.idProofType); a type alone is fine.
  const idNumber = normaliseIdProofNumber(details.idProofNumber);
  if (idNumber !== '') {
    if (details.idProofType === null) errors.idProofType = E.idProofTypeNeeded;
    else if (!isValidIdProofNumber(details.idProofType, idNumber)) errors.idProofNumber = ID_PROOF_NUMBER_ERROR[details.idProofType];
  }
  const employeeId = details.employeeId.trim();
  if (employeeId !== '' && !STAFF_EMPLOYEE_ID_PATTERN.test(employeeId)) errors.employeeId = E.employeeId;
  optionalText('department', details.department, STAFF_PROFILE_LIMITS.department);

  const bank = details.bank;
  if (bankStarted(bank)) {
    requiredText('bank.accountHolderName', bank.accountHolderName, STAFF_PROFILE_LIMITS.bankText);
    requiredText('bank.bankName', bank.bankName, STAFF_PROFILE_LIMITS.bankText);
    const number = compactAccountNumber(bank.accountNumber);
    const confirm = compactAccountNumber(bank.confirmAccountNumber);
    if (number === '') errors['bank.accountNumber'] = E.required;
    else if (!STAFF_ACCOUNT_NUMBER_PATTERN.test(number)) errors['bank.accountNumber'] = E.accountNumber;
    if (confirm === '') errors['bank.confirmAccountNumber'] = E.required;
    else if (number !== '' && confirm !== number) errors['bank.confirmAccountNumber'] = E.accountMismatch;
    const ifsc = bank.ifsc.trim().toUpperCase();
    if (ifsc === '') errors['bank.ifsc'] = E.required;
    else if (!STAFF_IFSC_PATTERN.test(ifsc)) errors['bank.ifsc'] = E.ifsc;
    requiredText('bank.branchName', bank.branchName, STAFF_PROFILE_LIMITS.bankText);
    if (bank.accountType === null) errors['bank.accountType'] = E.required;
  }

  const contact = details.emergency;
  if (emergencyStarted(contact)) {
    requiredText('emergency.name', contact.name, STAFF_PROFILE_LIMITS.emergencyName);
    if (contact.relationship === null) errors['emergency.relationship'] = E.required;
    const phone = compactPhone(contact.phone);
    if (phone === '') errors['emergency.phone'] = E.required;
    else if (!STAFF_PHONE_PATTERN.test(phone)) errors['emergency.phone'] = E.phone;
    optionalPhone('emergency.altPhone', contact.altPhone);
    optionalText('emergency.address', contact.address, STAFF_PROFILE_LIMITS.emergencyAddress);
  }

  return errors;
}

// ─── Payload ─────────────────────────────────────────────────────────────────

export interface StaffDetailsPayload extends StaffProfileFields {
  bankAccount?: CreateStaffBankAccount;
  emergencyContact?: CreateStaffEmergencyContact;
}

/**
 * The BR-295 part of the create body, for details that passed
 * validateStaffDetails. Untouched fields and sections are absent.
 */
export function buildStaffDetailsPayload(details: StaffDetailsForm): StaffDetailsPayload {
  const out: StaffDetailsPayload = {};
  const put = <K extends keyof StaffProfileFields>(key: K, value: StaffProfileFields[K] | null | '') => {
    if (value !== null && value !== '' && value !== undefined) out[key] = value;
  };
  put('dateOfBirth', details.dateOfBirth.trim());
  put('gender', details.gender);
  put('preferredLanguage', details.preferredLanguage);
  put('bloodGroup', details.bloodGroup);
  put('altPhone', compactPhone(details.altPhone));
  put('email', details.email.trim().toLowerCase());
  put('addressLine', details.addressLine.trim());
  put('state', details.state.trim());
  put('district', details.district.trim());
  put('city', details.city.trim());
  put('pinCode', details.pinCode.trim());
  put('idProofType', details.idProofType);
  put('idProofNumber', normaliseIdProofNumber(details.idProofNumber));
  put('employeeId', details.employeeId.trim());
  put('employmentType', details.employmentType);
  put('department', details.department.trim());

  const bank = details.bank;
  if (bankStarted(bank) && bank.accountType !== null) {
    out.bankAccount = {
      accountHolderName: bank.accountHolderName.trim(),
      bankName: bank.bankName.trim(),
      accountNumber: compactAccountNumber(bank.accountNumber),
      ifsc: bank.ifsc.trim().toUpperCase(),
      branchName: bank.branchName.trim(),
      accountType: bank.accountType,
    };
  }

  const contact = details.emergency;
  if (emergencyStarted(contact) && contact.relationship !== null) {
    const altPhone = compactPhone(contact.altPhone);
    const address = contact.address.trim();
    out.emergencyContact = {
      name: contact.name.trim(),
      relationship: contact.relationship,
      phone: compactPhone(contact.phone),
      ...(altPhone === '' ? {} : { altPhone }),
      ...(address === '' ? {} : { address }),
    };
  }
  return out;
}

// ─── Server errors ───────────────────────────────────────────────────────────

const BASE_FIELD_OF_PATH: Readonly<Record<string, AccountFormField>> = {
  fullName: 'firstName',
  phone: 'mobile',
  mobile: 'mobile',
  designation: 'designation',
  joinedOn: 'joinedOn',
  warehouseId: 'warehouse',
  zoneId: 'zone',
};

const SCALAR_FIELDS: readonly ScalarField[] = Object.keys(emptyStaffDetails()).filter(
  (k): k is ScalarField => k !== 'bank' && k !== 'emergency',
);
const BANK_FIELDS = Object.keys(emptyStaffDetails().bank) as (keyof StaffBankForm)[];
const EMERGENCY_FIELDS = Object.keys(emptyStaffDetails().emergency) as (keyof StaffEmergencyForm)[];

/**
 * The form field an API error path points at ("body.bankAccount.ifsc" ->
 * "bank.ifsc"), or null when the form has no such field.
 */
export function formFieldOfApiPath(path: string): AccountFormField | null {
  const clean = path.replace(/^(body|query|params)\./, '');
  const base = BASE_FIELD_OF_PATH[clean];
  if (base !== undefined) return base;
  if ((SCALAR_FIELDS as readonly string[]).includes(clean)) return clean as ScalarField;
  const [head, tail] = clean.split('.', 2);
  if (head === 'bankAccount' && tail !== undefined && (BANK_FIELDS as string[]).includes(tail)) return `bank.${tail as keyof StaffBankForm}`;
  if (head === 'emergencyContact' && tail !== undefined && (EMERGENCY_FIELDS as string[]).includes(tail)) {
    return `emergency.${tail as keyof StaffEmergencyForm}`;
  }
  return null;
}

/**
 * Inline errors for a failed create. The server's own wording is written for
 * developers, so each field gets an i18n message instead: the specific one
 * for a taken employee id (409), a "check this value" one for a 422 field.
 */
export function serverFieldErrors(code: string, errors: Record<string, string[]> | undefined): FieldErrors {
  if (code === 'STAFF_EMPLOYEE_ID_TAKEN') return { employeeId: 'staffAccountCreate.error.employeeIdTaken' };
  if (code !== 'VALIDATION_FAILED' || errors === undefined) return {};
  const out: FieldErrors = {};
  for (const path of Object.keys(errors)) {
    const field = formFieldOfApiPath(path);
    if (field !== null) out[field] = 'staffAccountCreate.error.serverInvalid';
  }
  return out;
}

// ─── Option labels ───────────────────────────────────────────────────────────

export const OPTION_LABEL_KEYS = {
  gender: {
    MALE: 'staffAccountCreate.gender.MALE',
    FEMALE: 'staffAccountCreate.gender.FEMALE',
    OTHER: 'staffAccountCreate.gender.OTHER',
  },
  preferredLanguage: {
    en: 'staffAccountCreate.language.en',
    ta: 'staffAccountCreate.language.ta',
  },
  bloodGroup: {
    A_POS: 'staffAccountCreate.bloodGroup.A_POS',
    A_NEG: 'staffAccountCreate.bloodGroup.A_NEG',
    B_POS: 'staffAccountCreate.bloodGroup.B_POS',
    B_NEG: 'staffAccountCreate.bloodGroup.B_NEG',
    AB_POS: 'staffAccountCreate.bloodGroup.AB_POS',
    AB_NEG: 'staffAccountCreate.bloodGroup.AB_NEG',
    O_POS: 'staffAccountCreate.bloodGroup.O_POS',
    O_NEG: 'staffAccountCreate.bloodGroup.O_NEG',
  },
  idProofType: {
    AADHAAR: 'staffAccountCreate.idProofType.AADHAAR',
    PAN: 'staffAccountCreate.idProofType.PAN',
    DRIVING_LICENSE: 'staffAccountCreate.idProofType.DRIVING_LICENSE',
    VOTER_ID: 'staffAccountCreate.idProofType.VOTER_ID',
    PASSPORT: 'staffAccountCreate.idProofType.PASSPORT',
  },
  employmentType: {
    FULL_TIME: 'staffAccountCreate.employmentType.FULL_TIME',
    PART_TIME: 'staffAccountCreate.employmentType.PART_TIME',
    CONTRACT: 'staffAccountCreate.employmentType.CONTRACT',
    TEMPORARY: 'staffAccountCreate.employmentType.TEMPORARY',
  },
  accountType: {
    SAVINGS: 'staffAccountCreate.accountType.SAVINGS',
    CURRENT: 'staffAccountCreate.accountType.CURRENT',
  },
  relationship: {
    SPOUSE: 'staffAccountCreate.relationship.SPOUSE',
    PARENT: 'staffAccountCreate.relationship.PARENT',
    SIBLING: 'staffAccountCreate.relationship.SIBLING',
    CHILD: 'staffAccountCreate.relationship.CHILD',
    FRIEND: 'staffAccountCreate.relationship.FRIEND',
    OTHER: 'staffAccountCreate.relationship.OTHER',
  },
} as const satisfies {
  gender: Record<StaffGender, TranslationKey>;
  preferredLanguage: Record<StaffLanguage, TranslationKey>;
  bloodGroup: Record<StaffBloodGroup, TranslationKey>;
  idProofType: Record<StaffIdProofType, TranslationKey>;
  employmentType: Record<StaffEmploymentType, TranslationKey>;
  accountType: Record<StaffBankAccountType, TranslationKey>;
  relationship: Record<StaffEmergencyRelationship, TranslationKey>;
};

export type OptionKind = keyof typeof OPTION_LABEL_KEYS;

/** The display label of an enum value (an unknown value, e.g. a legacy free-text relationship, as is). */
export function optionLabel(kind: OptionKind, value: string): string {
  const keys = OPTION_LABEL_KEYS[kind] as Readonly<Record<string, TranslationKey>>;
  const key = keys[value];
  return key === undefined ? value : t(key);
}

// ─── Detail screen ───────────────────────────────────────────────────────────

export type StaffProfileDetails = Omit<StaffDetailDto, keyof StaffDto>;

export interface StaffProfileRow {
  labelKey: TranslationKey;
  value: string;
}

/**
 * The stored details as label/value rows for Staff Detail, empty ones
 * skipped. The bank account shows its last 4 digits only: the server never
 * returns more (BR-295 item 3); the ID proof number likewise shows only its
 * last 4 characters, masked (BR-298). The photo and documents (BR-299) are
 * drawn by the screen itself, not as rows.
 */
export function staffProfileRows(d: StaffProfileDetails): StaffProfileRow[] {
  const rows: StaffProfileRow[] = [];
  const add = (labelKey: TranslationKey, value: string | null | undefined) => {
    if (value !== null && value !== undefined && value !== '') rows.push({ labelKey, value });
  };
  add('staffAccess.create.dob', d.dateOfBirth === null ? null : formatIsoDate(d.dateOfBirth) || d.dateOfBirth);
  add('staffAccess.create.gender', d.gender === null ? null : optionLabel('gender', d.gender));
  add('staffAccess.create.language', d.preferredLanguage === null ? null : optionLabel('preferredLanguage', d.preferredLanguage));
  add('staffAccess.create.bloodGroup', d.bloodGroup === null ? null : optionLabel('bloodGroup', d.bloodGroup));
  add('staffAccess.create.altMobile', d.altPhone);
  add('staffAccess.create.email', d.email);
  add('staffAccess.create.address', d.addressLine);
  add('staffAccess.create.city', d.city);
  add('staffAccess.create.district', d.district);
  add('staffAccess.create.state', d.state);
  add('staffAccess.create.pin', d.pinCode);
  add('staffAccess.create.idProofType', d.idProofType === null ? null : optionLabel('idProofType', d.idProofType));
  add('staffAccountCreate.idProofNumber', d.idProofNumberLast4 === null ? null : t('staffAccountCreate.idProofLast4', { last4: d.idProofNumberLast4 }));
  add('staffAccess.create.employeeId', d.employeeId);
  add('staffAccess.create.employmentType', d.employmentType === null ? null : optionLabel('employmentType', d.employmentType));
  add('staffAccess.create.department', d.department);
  const bank = d.bankAccount;
  if (bank !== null && bank !== undefined) {
    add('staffAccess.create.accountHolder', bank.accountHolderName);
    add('staffAccess.create.bankName', bank.bankName);
    add(
      'staffAccess.create.accountNumber',
      bank.accountNumberLast4 === null ? null : t('staffAccountCreate.accountLast4', { last4: bank.accountNumberLast4 }),
    );
    add('staffAccess.create.ifsc', bank.ifsc);
    add('staffAccess.create.branch', bank.branchName);
    add('staffAccess.create.accountType', bank.accountType === null ? null : optionLabel('accountType', bank.accountType));
  }
  const contact = d.emergencyContact;
  if (contact !== null && contact !== undefined) {
    add('staffAccess.create.contactName', contact.name);
    add('staffAccess.create.relationship', optionLabel('relationship', contact.relationship));
    add('staffAccess.create.contactPhone', contact.phone);
    add('staffAccess.create.contactAltPhone', contact.altPhone);
    add('staffAccess.create.contactAddress', contact.address);
  }
  return rows;
}

/** True when a detail read carries the BR-295 fields (the list rows and a limited read, BR-84r, do not). */
export function hasProfileDetails(dto: StaffDto | StaffDetailDto | StaffLimitedDto): dto is StaffDetailDto {
  return 'employeeId' in dto;
}
