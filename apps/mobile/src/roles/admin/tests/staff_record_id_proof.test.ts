/**
 * The "No application access" (staff record) path of the Create account form:
 *
 *   BR-252  middle name, marital status, father's / guardian's name,
 *           nationality and the name on the ID proof are no longer collected,
 *           so they are never sent to POST /admin/warehouse-staff (the API
 *           still accepts them for other callers).
 *   BR-263  the ID proof NUMBER is collected as on the login path: normalised
 *           (spaces / hyphens removed, upper-cased), needs an ID type, checked
 *           against the type's shape, sent in full; the server keeps the last
 *           4 characters, which is all Staff Detail ever shows.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import enCreate from '../i18n/staffAccountCreate.en.json';
import taCreate from '../i18n/staffAccountCreate.ta.json';
import { buildAccountRequest, emptyAccountForm, type AccountForm } from '../screens/warehouse/staff-attendance/accessMappers';
import { emptyLoginDetails } from '../screens/warehouse/staff-attendance/loginAccountDetails';
import {
  buildStaffDetailsPayload,
  emptyStaffDetails,
  formFieldOfApiPath,
  serverFieldErrors,
  staffProfileRows,
  validateStaffDetails,
  type StaffDetailsForm,
  type StaffProfileDetails,
} from '../screens/warehouse/staff-attendance/staffDetailsValidation';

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

const screenSource = fs.readFileSync(
  path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'CreateStaffAccountScreen.tsx'),
  'utf8',
);

describe('BR-252: removed staff record fields', () => {
  const REMOVED = ['middleName', 'maritalStatus', 'guardianName', 'nationality', 'idProofName'];

  it('BR-252: the form state no longer holds middle name, marital status, guardian, nationality or name on ID', () => {
    const form = emptyAccountForm(TODAY) as unknown as Record<string, unknown>;
    expect(Object.keys(form)).not.toContain('middleName');
    const d = emptyStaffDetails() as unknown as Record<string, unknown>;
    for (const key of REMOVED) expect(Object.keys(d), key).not.toContain(key);
  });

  it('BR-252: the POST /admin/warehouse-staff body never carries the removed fields', () => {
    const result = buildAccountRequest(
      recordForm({ details: details({ gender: 'FEMALE', idProofType: 'PAN', idProofNumber: 'ABCDE1234F', email: 'a@b.in' }) }),
      WH,
      TODAY,
    );
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    for (const key of REMOVED) expect(Object.keys(result.body.body), key).not.toContain(key);
    expect(result.body.body.fullName).toBe('Asha Devi');
  });

  it('BR-252: the screen draws none of the removed inputs and the marital select is gone', () => {
    for (const key of [
      'staffAccess.create.middleName',
      'staffAccess.create.marital',
      'staffAccess.create.guardian',
      'staffAccess.create.nationality',
      'staffAccess.create.idProofName',
      'STAFF_MARITAL_STATUSES',
      'maritalStatus',
      'guardianName',
      'nationality',
      'middleName',
      'idProofName',
    ]) {
      expect(screenSource, key).not.toContain(key);
    }
  });

  it('BR-252: the detail screen rows never show the removed fields', () => {
    const rows = staffProfileRows({
      ...emptyProfile(),
      maritalStatus: 'MARRIED',
      guardianName: 'Kumar',
      nationality: 'Indian',
      idProofName: 'Asha Devi',
    } as unknown as StaffProfileDetails);
    expect(rows).toEqual([]);
  });

  it('BR-252: the marital-status option labels are removed from both catalogues', () => {
    for (const key of Object.keys(enCreate)) expect(key.startsWith('staffAccountCreate.marital.'), key).toBe(false);
    for (const key of Object.keys(taCreate)) expect(key.startsWith('staffAccountCreate.marital.'), key).toBe(false);
  });
});

describe('BR-263: the staff record ID proof number', () => {
  it('BR-263: a number without an ID type is refused on the ID type field', () => {
    expect(validateStaffDetails(details({ idProofNumber: 'ABCDE1234F' }), TODAY)).toEqual({
      idProofType: 'staffAccountCreate.error.idProofTypeNeeded',
    });
  });

  it('BR-263: a type without a number is fine and sends only the type', () => {
    const d = details({ idProofType: 'AADHAAR' });
    expect(validateStaffDetails(d, TODAY)).toEqual({});
    expect(buildStaffDetailsPayload(d)).toEqual({ idProofType: 'AADHAAR' });
  });

  it('BR-263: each type checks its own shape after normalising', () => {
    const ok: [StaffDetailsForm['idProofType'], string][] = [
      ['AADHAAR', '2345 6789 0123'],
      ['PAN', 'abcde-1234-f'],
      ['DRIVING_LICENSE', 'tn01 2020 0001234'],
      ['VOTER_ID', 'abc1234567'],
      ['PASSPORT', 'k1234567'],
    ];
    for (const [type, number] of ok) expect(validateStaffDetails(details({ idProofType: type, idProofNumber: number }), TODAY), `${type}`).toEqual({});
    const bad: [NonNullable<StaffDetailsForm['idProofType']>, string][] = [
      ['AADHAAR', '1234 5678 9012'],
      ['PAN', 'ABCD1234F'],
      ['DRIVING_LICENSE', 'TN01'],
      ['VOTER_ID', 'AB12345678'],
      ['PASSPORT', '12345678'],
    ];
    for (const [type, number] of bad) {
      expect(validateStaffDetails(details({ idProofType: type, idProofNumber: number }), TODAY), type).toEqual({
        idProofNumber: `staffAccountCreate.error.idNumber.${type}`,
      });
    }
  });

  it('BR-263: the full normalised number is sent with its type', () => {
    expect(buildStaffDetailsPayload(details({ idProofType: 'PAN', idProofNumber: ' abcde-1234 f ' }))).toEqual({
      idProofType: 'PAN',
      idProofNumber: 'ABCDE1234F',
    });
    const result = buildAccountRequest(recordForm({ details: details({ idProofType: 'AADHAAR', idProofNumber: '2345-6789-0123' }) }), WH, TODAY);
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    expect(result.body.body.idProofNumber).toBe('234567890123');
  });

  it('BR-263: an invalid number stops the request with the field error', () => {
    const result = buildAccountRequest(recordForm({ details: details({ idProofType: 'PAN', idProofNumber: '123' }) }), WH, TODAY);
    expect(result).toEqual({
      ok: false,
      errorKey: 'staffAccountCreate.error.fixFields',
      fieldErrors: { idProofNumber: 'staffAccountCreate.error.idNumber.PAN' },
    });
  });

  it('BR-263: a 422 on body.idProofNumber / body.idProofType is shown under the ID fields', () => {
    expect(formFieldOfApiPath('body.idProofNumber')).toBe('idProofNumber');
    expect(
      serverFieldErrors('VALIDATION_FAILED', { 'body.idProofNumber': ['bad'], 'body.idProofType': ['needed'] }),
    ).toEqual({ idProofNumber: 'staffAccountCreate.error.serverInvalid', idProofType: 'staffAccountCreate.error.serverInvalid' });
  });

  it('BR-263: Staff Detail shows only the masked last 4 characters', () => {
    const rows = staffProfileRows({ ...emptyProfile(), idProofType: 'PAN', idProofNumberLast4: '234F' });
    const row = rows.find((r) => r.labelKey === 'staffAccountCreate.idProofNumber');
    expect(row?.value).toContain('234F');
    expect(row?.value).not.toBe('234F');
    expect(rows.map((r) => r.labelKey)).toContain('staffAccess.create.idProofType');
  });

  it('BR-263: the screen collects the number on the staff record exactly as on the login path', () => {
    expect(screenSource).not.toContain('staffAccountCreate.idProofNumberNote');
    expect(screenSource).toMatch(
      /'staffAccountCreate\.idProofNumber',\s*'optional',\s*details\.idProofNumber,\s*\(v\) => setDetails\(\{ idProofNumber: v \}\),\s*'idProofNumber',\s*\{ autoCapitalize: 'characters', maxLength: ADMIN_ID_PROOF_NUMBER_INPUT_MAX \},\s*'staffAccountCreate\.idProofNumberLast4Note'/,
    );
    expect(Object.keys(enCreate)).not.toContain('staffAccountCreate.idProofNumberNote');
    expect(Object.keys(taCreate)).not.toContain('staffAccountCreate.idProofNumberNote');
  });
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
