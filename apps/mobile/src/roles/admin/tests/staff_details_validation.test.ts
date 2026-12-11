/**
 * BR-252 on the client: the Create account form's staff details
 * (screens/warehouse/staff-attendance/staffDetailsValidation.ts).
 *
 * The server (warehouse-staff.schema.ts) is the authority; these tests pin
 * that the form checks the same rules before sending, and that the payload
 * holds exactly what POST /admin/warehouse-staff accepts: trimmed values,
 * empty optional fields omitted (never ''), email lower-cased, IFSC
 * upper-cased, no confirm-account field, the ID proof number only once typed
 * (normalised, BR-263), and the bank / emergency objects only once started.
 * Middle name, marital status, guardian, nationality and the name on the ID
 * are no longer collected (BR-252).
 */
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import enCreate from '../i18n/staffAccountCreate.en.json';
import taCreate from '../i18n/staffAccountCreate.ta.json';
import {
  STAFF_BANK_ACCOUNT_TYPES,
  STAFF_BLOOD_GROUPS,
  STAFF_EMERGENCY_RELATIONSHIPS,
  STAFF_EMPLOYMENT_TYPES,
  STAFF_GENDERS,
  STAFF_ID_PROOF_TYPES,
  STAFF_LANGUAGES,
} from '../api/staff';
import {
  buildStaffDetailsPayload,
  emptyStaffDetails,
  formFieldOfApiPath,
  OPTION_LABEL_KEYS,
  serverFieldErrors,
  staffProfileRows,
  validateStaffDetails,
  type StaffDetailsForm,
} from '../screens/warehouse/staff-attendance/staffDetailsValidation';

const TODAY = '2026-12-09';

function details(patch: Partial<StaffDetailsForm> = {}): StaffDetailsForm {
  return { ...emptyStaffDetails(), ...patch };
}

const fullBank = {
  accountHolderName: ' Asha Devi ',
  bankName: 'State Bank of India',
  accountNumber: '123456789012',
  confirmAccountNumber: '123456789012',
  ifsc: ' sbin0001234 ',
  branchName: 'Ooty',
  accountType: 'SAVINGS' as const,
};

const fullEmergency = {
  name: ' Ravi ',
  relationship: 'SPOUSE' as const,
  phone: '98765 43210',
  altPhone: '',
  address: '',
};

describe('BR-252: an untouched form sends no detail at all', () => {
  it('BR-252: empty details validate and produce an empty payload (no "" values, no bank or emergency object)', () => {
    expect(validateStaffDetails(details(), TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(details())).toEqual({});
  });

  it('BR-252: whitespace-only text counts as empty and is omitted, never sent as ""', () => {
    const d = details({ addressLine: '   ', state: ' ', department: '\t', city: '  ', idProofNumber: ' - ' });
    expect(validateStaffDetails(d, TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(d)).toEqual({});
  });
});

describe('BR-252: scalar fields', () => {
  it('BR-252: every scalar is sent trimmed, email lower-cased, phone normalised like the primary mobile', () => {
    const d = details({
      dateOfBirth: '1990-05-17',
      gender: 'FEMALE',
      preferredLanguage: 'ta',
      bloodGroup: 'O_POS',
      altPhone: '98765-43210',
      email: '  Asha.Devi@Example.COM ',
      addressLine: ' 12 Main Road ',
      state: ' Tamil Nadu ',
      district: ' Nilgiris ',
      city: ' Ooty ',
      pinCode: ' 643001 ',
      idProofType: 'AADHAAR',
      idProofNumber: ' 2345 6789-0123 ',
      employeeId: ' EMP/001 ',
      employmentType: 'FULL_TIME',
      department: ' Packing ',
    });
    expect(validateStaffDetails(d, TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(d)).toEqual({
      dateOfBirth: '1990-05-17',
      gender: 'FEMALE',
      preferredLanguage: 'ta',
      bloodGroup: 'O_POS',
      altPhone: '9876543210',
      email: 'asha.devi@example.com',
      addressLine: '12 Main Road',
      state: 'Tamil Nadu',
      district: 'Nilgiris',
      city: 'Ooty',
      pinCode: '643001',
      idProofType: 'AADHAAR',
      idProofNumber: '234567890123',
      employeeId: 'EMP/001',
      employmentType: 'FULL_TIME',
      department: 'Packing',
    });
  });

  it('BR-252: the payload never carries a confirm-account field, nor an id proof number that was not typed', () => {
    const payload = buildStaffDetailsPayload(details({ idProofType: 'PAN', bank: { ...fullBank } }));
    expect(Object.keys(payload)).not.toContain('idProofNumber');
    expect(Object.keys(payload.bankAccount ?? {})).not.toContain('confirmAccountNumber');
    expect(Object.keys(payload.bankAccount ?? {}).sort()).toEqual(
      ['accountHolderName', 'accountNumber', 'accountType', 'bankName', 'branchName', 'ifsc'].sort(),
    );
  });

  it('BR-252: date of birth must be a real date, not before 1900-01-01 and not after today (IST)', () => {
    expect(validateStaffDetails(details({ dateOfBirth: '1899-12-31' }), TODAY)).toEqual({ dateOfBirth: 'staffAccountCreate.error.dobTooEarly' });
    expect(validateStaffDetails(details({ dateOfBirth: '2026-12-10' }), TODAY)).toEqual({ dateOfBirth: 'staffAccountCreate.error.dobFuture' });
    expect(validateStaffDetails(details({ dateOfBirth: '2026-02-30' }), TODAY)).toEqual({ dateOfBirth: 'staffAccountCreate.error.dobInvalid' });
    expect(validateStaffDetails(details({ dateOfBirth: '1900-01-01' }), TODAY)).toEqual({});
    expect(validateStaffDetails(details({ dateOfBirth: TODAY }), TODAY)).toEqual({});
  });

  it('BR-252: email, alternate mobile, PIN code and employee id follow the server patterns', () => {
    expect(validateStaffDetails(details({ email: 'not-an-email' }), TODAY)).toEqual({ email: 'staffAccountCreate.error.email' });
    expect(validateStaffDetails(details({ email: `${'a'.repeat(250)}@x.in` }), TODAY)).toEqual({ email: 'staffAccountCreate.error.email' });
    expect(validateStaffDetails(details({ altPhone: '12345' }), TODAY)).toEqual({ altPhone: 'staffAccountCreate.error.phone' });
    expect(validateStaffDetails(details({ altPhone: '+919876543210' }), TODAY)).toEqual({});
    expect(validateStaffDetails(details({ pinCode: '043001' }), TODAY)).toEqual({ pinCode: 'staffAccountCreate.error.pinCode' });
    expect(validateStaffDetails(details({ pinCode: '64300' }), TODAY)).toEqual({ pinCode: 'staffAccountCreate.error.pinCode' });
    expect(validateStaffDetails(details({ employeeId: '-EMP1' }), TODAY)).toEqual({ employeeId: 'staffAccountCreate.error.employeeId' });
    expect(validateStaffDetails(details({ employeeId: 'E'.repeat(31) }), TODAY)).toEqual({ employeeId: 'staffAccountCreate.error.employeeId' });
    expect(validateStaffDetails(details({ employeeId: 'EMP 1' }), TODAY)).toEqual({ employeeId: 'staffAccountCreate.error.employeeId' });
    expect(validateStaffDetails(details({ employeeId: 'a/b_c-1' }), TODAY)).toEqual({});
  });

  it('BR-252: text longer than the server limit is refused', () => {
    expect(validateStaffDetails(details({ addressLine: 'a'.repeat(301) }), TODAY)).toEqual({ addressLine: 'staffAccountCreate.error.tooLong' });
    expect(validateStaffDetails(details({ state: 's'.repeat(81) }), TODAY)).toEqual({ state: 'staffAccountCreate.error.tooLong' });
    expect(validateStaffDetails(details({ district: 'd'.repeat(81) }), TODAY)).toEqual({ district: 'staffAccountCreate.error.tooLong' });
    expect(validateStaffDetails(details({ city: 'c'.repeat(81) }), TODAY)).toEqual({ city: 'staffAccountCreate.error.tooLong' });
    expect(validateStaffDetails(details({ department: 'p'.repeat(81) }), TODAY)).toEqual({ department: 'staffAccountCreate.error.tooLong' });
    expect(validateStaffDetails(details({ department: 'p'.repeat(80) }), TODAY)).toEqual({});
  });
});

describe('BR-252: bank account is all-or-nothing', () => {
  it('BR-252: a complete bank section is sent with IFSC upper-cased and the account number only once', () => {
    const d = details({ bank: { ...fullBank } });
    expect(validateStaffDetails(d, TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(d).bankAccount).toEqual({
      accountHolderName: 'Asha Devi',
      bankName: 'State Bank of India',
      accountNumber: '123456789012',
      ifsc: 'SBIN0001234',
      branchName: 'Ooty',
      accountType: 'SAVINGS',
    });
  });

  it('BR-252: starting the bank section makes every bank field required', () => {
    const errors = validateStaffDetails(details({ bank: { ...emptyStaffDetails().bank, bankName: 'SBI' } }), TODAY);
    expect(errors).toEqual({
      'bank.accountHolderName': 'staffAccountCreate.error.required',
      'bank.accountNumber': 'staffAccountCreate.error.required',
      'bank.confirmAccountNumber': 'staffAccountCreate.error.required',
      'bank.ifsc': 'staffAccountCreate.error.required',
      'bank.branchName': 'staffAccountCreate.error.required',
      'bank.accountType': 'staffAccountCreate.error.required',
    });
  });

  it('BR-252: picking only an account type also starts the section', () => {
    const errors = validateStaffDetails(details({ bank: { ...emptyStaffDetails().bank, accountType: 'CURRENT' } }), TODAY);
    expect(errors['bank.bankName']).toBe('staffAccountCreate.error.required');
  });

  it('BR-252: account number must be 9-18 digits, the confirmation must match, IFSC must be valid', () => {
    expect(validateStaffDetails(details({ bank: { ...fullBank, accountNumber: '12345678', confirmAccountNumber: '12345678' } }), TODAY)).toEqual({
      'bank.accountNumber': 'staffAccountCreate.error.accountNumber',
    });
    expect(validateStaffDetails(details({ bank: { ...fullBank, confirmAccountNumber: '123456789013' } }), TODAY)).toEqual({
      'bank.confirmAccountNumber': 'staffAccountCreate.error.accountMismatch',
    });
    expect(validateStaffDetails(details({ bank: { ...fullBank, ifsc: 'SBIN1001234' } }), TODAY)).toEqual({ 'bank.ifsc': 'staffAccountCreate.error.ifsc' });
    expect(validateStaffDetails(details({ bank: { ...fullBank, bankName: 'b'.repeat(121) } }), TODAY)).toEqual({
      'bank.bankName': 'staffAccountCreate.error.tooLong',
    });
  });
});

describe('BR-252: emergency contact is all-or-nothing', () => {
  it('BR-252: name, relationship and phone are sent; empty optional alt phone and address are omitted', () => {
    const d = details({ emergency: { ...fullEmergency } });
    expect(validateStaffDetails(d, TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(d).emergencyContact).toEqual({ name: 'Ravi', relationship: 'SPOUSE', phone: '9876543210' });
  });

  it('BR-252: optional alt phone and address are sent when given', () => {
    const d = details({ emergency: { ...fullEmergency, altPhone: '+91 98765 00000', address: ' Coonoor ' } });
    expect(buildStaffDetailsPayload(d).emergencyContact).toEqual({
      name: 'Ravi',
      relationship: 'SPOUSE',
      phone: '9876543210',
      altPhone: '+919876500000',
      address: 'Coonoor',
    });
  });

  it('BR-252: once started, name, relationship and phone are required', () => {
    const errors = validateStaffDetails(details({ emergency: { ...emptyStaffDetails().emergency, address: 'Coonoor' } }), TODAY);
    expect(errors).toEqual({
      'emergency.name': 'staffAccountCreate.error.required',
      'emergency.relationship': 'staffAccountCreate.error.required',
      'emergency.phone': 'staffAccountCreate.error.required',
    });
  });

  it('BR-252: emergency phones follow the phone pattern and the address limit', () => {
    expect(validateStaffDetails(details({ emergency: { ...fullEmergency, phone: '123' } }), TODAY)).toEqual({
      'emergency.phone': 'staffAccountCreate.error.phone',
    });
    expect(validateStaffDetails(details({ emergency: { ...fullEmergency, altPhone: 'abc' } }), TODAY)).toEqual({
      'emergency.altPhone': 'staffAccountCreate.error.phone',
    });
    expect(validateStaffDetails(details({ emergency: { ...fullEmergency, address: 'x'.repeat(301) } }), TODAY)).toEqual({
      'emergency.address': 'staffAccountCreate.error.tooLong',
    });
  });
});

describe('BR-252: server errors land on the right field', () => {
  it('maps API field paths (with or without the body. prefix) to form fields', () => {
    expect(formFieldOfApiPath('body.bankAccount.ifsc')).toBe('bank.ifsc');
    expect(formFieldOfApiPath('bankAccount.accountNumber')).toBe('bank.accountNumber');
    expect(formFieldOfApiPath('emergencyContact.phone')).toBe('emergency.phone');
    expect(formFieldOfApiPath('body.dateOfBirth')).toBe('dateOfBirth');
    expect(formFieldOfApiPath('phone')).toBe('mobile');
    expect(formFieldOfApiPath('mobile')).toBe('mobile');
    expect(formFieldOfApiPath('zoneId')).toBe('zone');
    expect(formFieldOfApiPath('warehouseId')).toBe('warehouse');
    // BR-263: the staff record now has an ID number field.
    expect(formFieldOfApiPath('idProofNumber')).toBe('idProofNumber');
    expect(formFieldOfApiPath('idProofName')).toBeNull();
    expect(formFieldOfApiPath('(root)')).toBeNull();
  });

  it('BR-252: 422 VALIDATION_FAILED details become inline errors on the matching fields', () => {
    expect(
      serverFieldErrors('VALIDATION_FAILED', {
        'body.bankAccount.ifsc': ['Must be an 11-character IFSC'],
        'body.pinCode': ['Must be a 6-digit Indian PIN code'],
        'body.somethingUnknown': ['x'],
      }),
    ).toEqual({ 'bank.ifsc': 'staffAccountCreate.error.serverInvalid', pinCode: 'staffAccountCreate.error.serverInvalid' });
  });

  it('BR-252: 409 STAFF_EMPLOYEE_ID_TAKEN is shown on Employee ID', () => {
    expect(serverFieldErrors('STAFF_EMPLOYEE_ID_TAKEN', { 'body.employeeId': ['in use'] })).toEqual({
      employeeId: 'staffAccountCreate.error.employeeIdTaken',
    });
    expect(serverFieldErrors('STAFF_EMPLOYEE_ID_TAKEN', undefined)).toEqual({ employeeId: 'staffAccountCreate.error.employeeIdTaken' });
  });

  it('other problems carry no field errors', () => {
    expect(serverFieldErrors('FORBIDDEN', undefined)).toEqual({});
  });
});

describe('BR-252: option lists and labels', () => {
  const lists = {
    gender: STAFF_GENDERS,
    preferredLanguage: STAFF_LANGUAGES,
    bloodGroup: STAFF_BLOOD_GROUPS,
    idProofType: STAFF_ID_PROOF_TYPES,
    employmentType: STAFF_EMPLOYMENT_TYPES,
    accountType: STAFF_BANK_ACCOUNT_TYPES,
    relationship: STAFF_EMERGENCY_RELATIONSHIPS,
  } as const;

  it('every enum value the server accepts has a label key in English and a different Tamil string', () => {
    const enAll = { ...(en as Record<string, string>), ...(enCreate as Record<string, string>) };
    const taAll = taCreate as Record<string, string>;
    for (const [kind, values] of Object.entries(lists)) {
      const keys = OPTION_LABEL_KEYS[kind as keyof typeof lists] as Record<string, string>;
      expect(Object.keys(keys).sort(), kind).toEqual([...values].sort());
      for (const key of Object.values(keys)) {
        expect(enAll[key], key).toBeTypeOf('string');
        expect(taAll[key], key).toBeTypeOf('string');
        expect(taAll[key], key).not.toBe(enAll[key]);
      }
    }
  });
});

describe('BR-252: the detail screen rows', () => {
  it('shows each stored detail, the bank account with its last 4 digits only, and skips empty ones', () => {
    const rows = staffProfileRows({
      dateOfBirth: '1990-05-17',
      gender: 'FEMALE',
      preferredLanguage: null,
      bloodGroup: 'AB_NEG',
      altPhone: null,
      email: 'a@b.in',
      addressLine: null,
      state: null,
      district: null,
      city: null,
      pinCode: null,
      idProofType: null,
      idProofNumberLast4: null,
      photoUrl: null,
      documents: [],
      employeeId: 'EMP-1',
      employmentType: null,
      department: null,
      bankAccount: { accountHolderName: 'Asha', bankName: 'SBI', accountNumberLast4: '9012', ifsc: 'SBIN0001234', branchName: 'Ooty', accountType: 'SAVINGS' },
      emergencyContact: { name: 'Ravi', relationship: 'SPOUSE', phone: '9876543210', altPhone: null, address: null },
    });
    const labels = rows.map((r) => r.labelKey);
    expect(labels).toContain('staffAccess.create.dob');
    expect(labels).toContain('staffAccess.create.gender');
    expect(labels).not.toContain('staffAccountCreate.idProofNumber');
    expect(labels).toContain('staffAccess.create.employeeId');
    const accountRow = rows.find((r) => r.labelKey === 'staffAccess.create.accountNumber');
    expect(accountRow?.value).toContain('9012');
    expect(accountRow?.value).not.toContain('123');
    const relationshipRow = rows.find((r) => r.labelKey === 'staffAccess.create.relationship');
    expect(relationshipRow?.value).toBe(enCreate['staffAccountCreate.relationship.SPOUSE']);
  });
});
