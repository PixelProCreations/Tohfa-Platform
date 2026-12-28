/**
 * Port of the Super Admin mobile tests/staff_details_validation.test.ts (origin/Dev): BR-295 on the
 * client, the Create account form's staff details (staffDetailsValidation.ts). The Tamil catalogue
 * checks have no web counterpart (the web catalogue is English only).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  STAFF_BANK_ACCOUNT_TYPES,
  STAFF_BLOOD_GROUPS,
  STAFF_EMERGENCY_RELATIONSHIPS,
  STAFF_EMPLOYMENT_TYPES,
  STAFF_GENDERS,
  STAFF_ID_PROOF_TYPES,
  STAFF_LANGUAGES,
} from '../src/app/features/workforce/workforce-staff.api';
import {
  OPTION_LABEL_KEYS,
  buildStaffDetailsPayload,
  emptyStaffDetails,
  formFieldOfApiPath,
  serverFieldErrors,
  staffProfileRows,
  validateStaffDetails,
  type StaffDetailsForm,
} from '../src/app/features/workforce/workforce-staff-details.logic';
import { STAFF_STRINGS } from '../src/app/features/workforce/workforce-staff.strings';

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

describe('BR-295: an untouched form sends no detail at all', () => {
  it('BR-295: empty details validate and produce an empty payload (no "" values, no bank or emergency object)', () => {
    assert.deepEqual(validateStaffDetails(details(), TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(details()), {});
  });

  it('BR-295: whitespace-only text counts as empty and is omitted, never sent as ""', () => {
    const d = details({ addressLine: '   ', state: ' ', department: '\t', city: '  ', idProofNumber: ' - ' });
    assert.deepEqual(validateStaffDetails(d, TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(d), {});
  });
});

describe('BR-295: scalar fields', () => {
  it('BR-295: every scalar is sent trimmed, email lower-cased, phone normalised like the primary mobile', () => {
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
    assert.deepEqual(validateStaffDetails(d, TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(d), {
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

  it('BR-295: the payload never carries a confirm-account field, nor an id proof number that was not typed', () => {
    const payload = buildStaffDetailsPayload(details({ idProofType: 'PAN', bank: { ...fullBank } }));
    assert.equal(Object.keys(payload).includes('idProofNumber'), false);
    assert.equal(Object.keys(payload.bankAccount ?? {}).includes('confirmAccountNumber'), false);
    assert.deepEqual(Object.keys(payload.bankAccount ?? {}).sort(), ['accountHolderName', 'accountNumber', 'accountType', 'bankName', 'branchName', 'ifsc'].sort());
  });

  it('BR-295: date of birth must be a real date, not before 1900-01-01 and not after today (IST)', () => {
    assert.deepEqual(validateStaffDetails(details({ dateOfBirth: '1899-12-31' }), TODAY), { dateOfBirth: 'staffAccountCreate.error.dobTooEarly' });
    assert.deepEqual(validateStaffDetails(details({ dateOfBirth: '2026-12-10' }), TODAY), { dateOfBirth: 'staffAccountCreate.error.dobFuture' });
    assert.deepEqual(validateStaffDetails(details({ dateOfBirth: '2026-02-30' }), TODAY), { dateOfBirth: 'staffAccountCreate.error.dobInvalid' });
    assert.deepEqual(validateStaffDetails(details({ dateOfBirth: '1900-01-01' }), TODAY), {});
    assert.deepEqual(validateStaffDetails(details({ dateOfBirth: TODAY }), TODAY), {});
  });

  it('BR-295: email, alternate mobile, PIN code and employee id follow the server patterns', () => {
    assert.deepEqual(validateStaffDetails(details({ email: 'not-an-email' }), TODAY), { email: 'staffAccountCreate.error.email' });
    assert.deepEqual(validateStaffDetails(details({ email: `${'a'.repeat(250)}@x.in` }), TODAY), { email: 'staffAccountCreate.error.email' });
    assert.deepEqual(validateStaffDetails(details({ altPhone: '12345' }), TODAY), { altPhone: 'staffAccountCreate.error.phone' });
    assert.deepEqual(validateStaffDetails(details({ altPhone: '+919876543210' }), TODAY), {});
    assert.deepEqual(validateStaffDetails(details({ pinCode: '043001' }), TODAY), { pinCode: 'staffAccountCreate.error.pinCode' });
    assert.deepEqual(validateStaffDetails(details({ pinCode: '64300' }), TODAY), { pinCode: 'staffAccountCreate.error.pinCode' });
    assert.deepEqual(validateStaffDetails(details({ employeeId: '-EMP1' }), TODAY), { employeeId: 'staffAccountCreate.error.employeeId' });
    assert.deepEqual(validateStaffDetails(details({ employeeId: 'E'.repeat(31) }), TODAY), { employeeId: 'staffAccountCreate.error.employeeId' });
    assert.deepEqual(validateStaffDetails(details({ employeeId: 'EMP 1' }), TODAY), { employeeId: 'staffAccountCreate.error.employeeId' });
    assert.deepEqual(validateStaffDetails(details({ employeeId: 'a/b_c-1' }), TODAY), {});
  });

  it('BR-295: text longer than the server limit is refused', () => {
    assert.deepEqual(validateStaffDetails(details({ addressLine: 'a'.repeat(301) }), TODAY), { addressLine: 'staffAccountCreate.error.tooLong' });
    assert.deepEqual(validateStaffDetails(details({ state: 's'.repeat(81) }), TODAY), { state: 'staffAccountCreate.error.tooLong' });
    assert.deepEqual(validateStaffDetails(details({ district: 'd'.repeat(81) }), TODAY), { district: 'staffAccountCreate.error.tooLong' });
    assert.deepEqual(validateStaffDetails(details({ city: 'c'.repeat(81) }), TODAY), { city: 'staffAccountCreate.error.tooLong' });
    assert.deepEqual(validateStaffDetails(details({ department: 'p'.repeat(81) }), TODAY), { department: 'staffAccountCreate.error.tooLong' });
    assert.deepEqual(validateStaffDetails(details({ department: 'p'.repeat(80) }), TODAY), {});
  });
});

describe('BR-295: bank account is all-or-nothing', () => {
  it('BR-295: a complete bank section is sent with IFSC upper-cased and the account number only once', () => {
    const d = details({ bank: { ...fullBank } });
    assert.deepEqual(validateStaffDetails(d, TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(d).bankAccount, {
      accountHolderName: 'Asha Devi',
      bankName: 'State Bank of India',
      accountNumber: '123456789012',
      ifsc: 'SBIN0001234',
      branchName: 'Ooty',
      accountType: 'SAVINGS',
    });
  });

  it('BR-295: starting the bank section makes every bank field required', () => {
    assert.deepEqual(validateStaffDetails(details({ bank: { ...emptyStaffDetails().bank, bankName: 'SBI' } }), TODAY), {
      'bank.accountHolderName': 'staffAccountCreate.error.required',
      'bank.accountNumber': 'staffAccountCreate.error.required',
      'bank.confirmAccountNumber': 'staffAccountCreate.error.required',
      'bank.ifsc': 'staffAccountCreate.error.required',
      'bank.branchName': 'staffAccountCreate.error.required',
      'bank.accountType': 'staffAccountCreate.error.required',
    });
  });

  it('BR-295: picking only an account type also starts the section', () => {
    const errors = validateStaffDetails(details({ bank: { ...emptyStaffDetails().bank, accountType: 'CURRENT' } }), TODAY);
    assert.equal(errors['bank.bankName'], 'staffAccountCreate.error.required');
  });

  it('BR-295: account number must be 9-18 digits, the confirmation must match, IFSC must be valid', () => {
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, accountNumber: '12345678', confirmAccountNumber: '12345678' } }), TODAY), {
      'bank.accountNumber': 'staffAccountCreate.error.accountNumber',
    });
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, accountNumber: '1'.repeat(19), confirmAccountNumber: '1'.repeat(19) } }), TODAY), {
      'bank.accountNumber': 'staffAccountCreate.error.accountNumber',
    });
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, accountNumber: '1'.repeat(18), confirmAccountNumber: '1'.repeat(18) } }), TODAY), {});
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, confirmAccountNumber: '123456789013' } }), TODAY), {
      'bank.confirmAccountNumber': 'staffAccountCreate.error.accountMismatch',
    });
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, ifsc: 'SBIN1001234' } }), TODAY), { 'bank.ifsc': 'staffAccountCreate.error.ifsc' });
    assert.deepEqual(validateStaffDetails(details({ bank: { ...fullBank, bankName: 'b'.repeat(121) } }), TODAY), {
      'bank.bankName': 'staffAccountCreate.error.tooLong',
    });
  });
});

describe('BR-295: emergency contact is all-or-nothing', () => {
  it('BR-295: name, relationship and phone are sent; empty optional alt phone and address are omitted', () => {
    const d = details({ emergency: { ...fullEmergency } });
    assert.deepEqual(validateStaffDetails(d, TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(d).emergencyContact, { name: 'Ravi', relationship: 'SPOUSE', phone: '9876543210' });
  });

  it('BR-295: optional alt phone and address are sent when given', () => {
    const d = details({ emergency: { ...fullEmergency, altPhone: '+91 98765 00000', address: ' Coonoor ' } });
    assert.deepEqual(buildStaffDetailsPayload(d).emergencyContact, {
      name: 'Ravi',
      relationship: 'SPOUSE',
      phone: '9876543210',
      altPhone: '+919876500000',
      address: 'Coonoor',
    });
  });

  it('BR-295: once started, name, relationship and phone are required', () => {
    assert.deepEqual(validateStaffDetails(details({ emergency: { ...emptyStaffDetails().emergency, address: 'Coonoor' } }), TODAY), {
      'emergency.name': 'staffAccountCreate.error.required',
      'emergency.relationship': 'staffAccountCreate.error.required',
      'emergency.phone': 'staffAccountCreate.error.required',
    });
  });

  it('BR-295: emergency phones follow the phone pattern and the address limit', () => {
    assert.deepEqual(validateStaffDetails(details({ emergency: { ...fullEmergency, phone: '123' } }), TODAY), { 'emergency.phone': 'staffAccountCreate.error.phone' });
    assert.deepEqual(validateStaffDetails(details({ emergency: { ...fullEmergency, altPhone: 'abc' } }), TODAY), {
      'emergency.altPhone': 'staffAccountCreate.error.phone',
    });
    assert.deepEqual(validateStaffDetails(details({ emergency: { ...fullEmergency, address: 'x'.repeat(301) } }), TODAY), {
      'emergency.address': 'staffAccountCreate.error.tooLong',
    });
  });
});

describe('BR-295: server errors land on the right field', () => {
  it('maps API field paths (with or without the body. prefix) to form fields', () => {
    assert.equal(formFieldOfApiPath('body.bankAccount.ifsc'), 'bank.ifsc');
    assert.equal(formFieldOfApiPath('bankAccount.accountNumber'), 'bank.accountNumber');
    assert.equal(formFieldOfApiPath('emergencyContact.phone'), 'emergency.phone');
    assert.equal(formFieldOfApiPath('body.dateOfBirth'), 'dateOfBirth');
    assert.equal(formFieldOfApiPath('phone'), 'mobile');
    assert.equal(formFieldOfApiPath('mobile'), 'mobile');
    assert.equal(formFieldOfApiPath('zoneId'), 'zone');
    assert.equal(formFieldOfApiPath('warehouseId'), 'warehouse');
    assert.equal(formFieldOfApiPath('idProofNumber'), 'idProofNumber');
    assert.equal(formFieldOfApiPath('idProofName'), null);
    assert.equal(formFieldOfApiPath('(root)'), null);
  });

  it('BR-295: 422 VALIDATION_FAILED details become inline errors on the matching fields', () => {
    assert.deepEqual(
      serverFieldErrors('VALIDATION_FAILED', {
        'body.bankAccount.ifsc': ['Must be an 11-character IFSC'],
        'body.pinCode': ['Must be a 6-digit Indian PIN code'],
        'body.somethingUnknown': ['x'],
      }),
      { 'bank.ifsc': 'staffAccountCreate.error.serverInvalid', pinCode: 'staffAccountCreate.error.serverInvalid' },
    );
  });

  it('BR-295: 409 STAFF_EMPLOYEE_ID_TAKEN is shown on Employee ID', () => {
    assert.deepEqual(serverFieldErrors('STAFF_EMPLOYEE_ID_TAKEN', { 'body.employeeId': ['in use'] }), { employeeId: 'staffAccountCreate.error.employeeIdTaken' });
    assert.deepEqual(serverFieldErrors('STAFF_EMPLOYEE_ID_TAKEN', undefined), { employeeId: 'staffAccountCreate.error.employeeIdTaken' });
  });

  it('other problems carry no field errors', () => {
    assert.deepEqual(serverFieldErrors('FORBIDDEN', undefined), {});
  });
});

describe('BR-295: option lists and labels', () => {
  const lists = {
    gender: STAFF_GENDERS,
    preferredLanguage: STAFF_LANGUAGES,
    bloodGroup: STAFF_BLOOD_GROUPS,
    idProofType: STAFF_ID_PROOF_TYPES,
    employmentType: STAFF_EMPLOYMENT_TYPES,
    accountType: STAFF_BANK_ACCOUNT_TYPES,
    relationship: STAFF_EMERGENCY_RELATIONSHIPS,
  } as const;

  it('every enum value the server accepts has a label key with an English string', () => {
    for (const [kind, values] of Object.entries(lists)) {
      const keys = OPTION_LABEL_KEYS[kind as keyof typeof lists] as Record<string, string>;
      assert.deepEqual(Object.keys(keys).sort(), [...values].sort(), kind);
      for (const key of Object.values(keys)) assert.equal(typeof (STAFF_STRINGS as Record<string, string>)[key], 'string', key);
    }
  });
});

describe('BR-295: the detail screen rows', () => {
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
    assert.ok(labels.includes('staffAccess.create.dob'));
    assert.ok(labels.includes('staffAccess.create.gender'));
    assert.equal(labels.includes('staffAccountCreate.idProofNumber'), false);
    assert.ok(labels.includes('staffAccess.create.employeeId'));
    const accountRow = rows.find((r) => r.labelKey === 'staffAccess.create.accountNumber');
    assert.ok(accountRow?.value.includes('9012'));
    assert.equal(accountRow?.value.includes('123'), false);
    assert.equal(rows.find((r) => r.labelKey === 'staffAccess.create.relationship')?.value, STAFF_STRINGS['staffAccountCreate.relationship.SPOUSE']);
  });
});
