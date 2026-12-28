/**
 * Port of the Super Admin mobile tests/staff_record_id_proof.test.ts (origin/Dev): the "No
 * application access" (staff record) path of the Create account form. BR-295: middle name, marital
 * status, guardian, nationality and the name on the ID proof are never collected or sent. BR-298: the
 * ID proof number is collected as on the login path and only its last 4 characters are ever shown.
 * The mobile screen-source checks are replaced by checks of the web component sources.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildAccountRequest, emptyAccountForm, type AccountForm } from '../src/app/features/workforce/workforce-staff-account.logic';
import {
  buildStaffDetailsPayload,
  emptyStaffDetails,
  formFieldOfApiPath,
  serverFieldErrors,
  staffProfileRows,
  validateStaffDetails,
  type StaffDetailsForm,
  type StaffProfileDetails,
} from '../src/app/features/workforce/workforce-staff-details.logic';
import { emptyLoginDetails } from '../src/app/features/workforce/workforce-staff-login.logic';

const TODAY = '2026-12-09';
const WH = '11111111-1111-4111-8111-111111111111';

const details = (patch: Partial<StaffDetailsForm> = {}): StaffDetailsForm => ({ ...emptyStaffDetails(), ...patch });

const recordForm = (patch: Partial<AccountForm> = {}): AccountForm => ({
  ...emptyAccountForm(TODAY),
  access: 'no_login',
  role: 'WAREHOUSE_STAFF',
  firstName: 'Asha',
  lastName: 'Devi',
  mobile: '9876543210',
  designation: 'Picker',
  login: emptyLoginDetails(),
  ...patch,
});

function emptyProfile(): StaffProfileDetails {
  return {
    dateOfBirth: null,
    gender: null,
    preferredLanguage: null,
    bloodGroup: null,
    altPhone: null,
    email: null,
    addressLine: null,
    state: null,
    district: null,
    city: null,
    pinCode: null,
    idProofType: null,
    idProofNumberLast4: null,
    employeeId: null,
    employmentType: null,
    department: null,
    photoUrl: null,
    documents: [],
    bankAccount: null,
    emergencyContact: null,
  };
}

const webSources = (() => {
  const dir = new URL('../src/app/features/workforce/', import.meta.url);
  return readdirSync(dir)
    .filter((f) => /^(create-account.*|workforce-create-account|workforce-staff.*|staff-.*)\.component\.ts$/.test(f))
    .map((f) => readFileSync(new URL(f, dir), 'utf8'))
    .join('\n');
})();

describe('BR-295: removed staff record fields', () => {
  const REMOVED = ['middleName', 'maritalStatus', 'guardianName', 'nationality', 'idProofName'];

  it('BR-295: the form state no longer holds middle name, marital status, guardian, nationality or name on ID', () => {
    assert.equal(Object.keys(emptyAccountForm(TODAY)).includes('middleName'), false);
    const keys = Object.keys(emptyStaffDetails());
    for (const key of REMOVED) assert.equal(keys.includes(key), false, key);
  });

  it('BR-295: the POST /admin/warehouse-staff body never carries the removed fields', () => {
    const result = buildAccountRequest(
      recordForm({ details: details({ gender: 'FEMALE', idProofType: 'PAN', idProofNumber: 'ABCDE1234F', email: 'a@b.in' }) }),
      WH,
      TODAY,
    );
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    for (const key of REMOVED) assert.equal(Object.keys(result.body.body).includes(key), false, key);
    assert.equal(result.body.body.fullName, 'Asha Devi');
  });

  it('BR-295: the web views draw none of the removed inputs', () => {
    assert.ok(webSources.length > 0);
    for (const key of ['maritalStatus', 'guardianName', 'nationality', 'middleName', 'idProofName']) {
      assert.equal(webSources.includes(key), false, key);
    }
  });

  it('BR-295: the detail screen rows never show the removed fields', () => {
    const rows = staffProfileRows({
      ...emptyProfile(),
      maritalStatus: 'MARRIED',
      guardianName: 'Kumar',
      nationality: 'Indian',
      idProofName: 'Asha Devi',
    } as unknown as StaffProfileDetails);
    assert.deepEqual(rows, []);
  });
});

describe('BR-298: the staff record ID proof number', () => {
  it('BR-298: a number without an ID type is refused on the ID type field', () => {
    assert.deepEqual(validateStaffDetails(details({ idProofNumber: 'ABCDE1234F' }), TODAY), { idProofType: 'staffAccountCreate.error.idProofTypeNeeded' });
  });

  it('BR-298: a type without a number is fine and sends only the type', () => {
    const d = details({ idProofType: 'AADHAAR' });
    assert.deepEqual(validateStaffDetails(d, TODAY), {});
    assert.deepEqual(buildStaffDetailsPayload(d), { idProofType: 'AADHAAR' });
  });

  it('BR-298: each type checks its own shape after normalising', () => {
    const ok: [StaffDetailsForm['idProofType'], string][] = [
      ['AADHAAR', '2345 6789 0123'],
      ['PAN', 'abcde-1234-f'],
      ['DRIVING_LICENSE', 'tn01 2020 0001234'],
      ['VOTER_ID', 'abc1234567'],
      ['PASSPORT', 'k1234567'],
    ];
    for (const [type, number] of ok) assert.deepEqual(validateStaffDetails(details({ idProofType: type, idProofNumber: number }), TODAY), {}, String(type));
    const bad: [NonNullable<StaffDetailsForm['idProofType']>, string][] = [
      ['AADHAAR', '1234 5678 9012'],
      ['PAN', 'ABCD1234F'],
      ['DRIVING_LICENSE', 'TN01'],
      ['VOTER_ID', 'AB12345678'],
      ['PASSPORT', '12345678'],
    ];
    for (const [type, number] of bad) {
      assert.deepEqual(validateStaffDetails(details({ idProofType: type, idProofNumber: number }), TODAY), { idProofNumber: `staffAccountCreate.error.idNumber.${type}` }, type);
    }
  });

  it('BR-298: the full normalised number is sent with its type', () => {
    assert.deepEqual(buildStaffDetailsPayload(details({ idProofType: 'PAN', idProofNumber: ' abcde-1234 f ' })), { idProofType: 'PAN', idProofNumber: 'ABCDE1234F' });
    const result = buildAccountRequest(recordForm({ details: details({ idProofType: 'AADHAAR', idProofNumber: '2345-6789-0123' }) }), WH, TODAY);
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    assert.equal(result.body.body.idProofNumber, '234567890123');
  });

  it('BR-298: an invalid number stops the request with the field error', () => {
    assert.deepEqual(buildAccountRequest(recordForm({ details: details({ idProofType: 'PAN', idProofNumber: '123' }) }), WH, TODAY), {
      ok: false,
      errorKey: 'staffAccountCreate.error.fixFields',
      fieldErrors: { idProofNumber: 'staffAccountCreate.error.idNumber.PAN' },
    });
  });

  it('BR-298: a 422 on body.idProofNumber / body.idProofType is shown under the ID fields', () => {
    assert.equal(formFieldOfApiPath('body.idProofNumber'), 'idProofNumber');
    assert.deepEqual(serverFieldErrors('VALIDATION_FAILED', { 'body.idProofNumber': ['bad'], 'body.idProofType': ['needed'] }), {
      idProofNumber: 'staffAccountCreate.error.serverInvalid',
      idProofType: 'staffAccountCreate.error.serverInvalid',
    });
  });

  it('BR-298: Staff Detail shows only the masked last 4 characters', () => {
    const rows = staffProfileRows({ ...emptyProfile(), idProofType: 'PAN', idProofNumberLast4: '234F' });
    const row = rows.find((r) => r.labelKey === 'staffAccountCreate.idProofNumber');
    assert.ok(row?.value.includes('234F'));
    assert.notEqual(row?.value, '234F');
    assert.ok(rows.map((r) => r.labelKey).includes('staffAccess.create.idProofType'));
  });
});
