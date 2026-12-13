/**
 * screens/warehouse/staff-attendance/createAccountFields.ts: the pure logic
 * behind the Create account (SA-M14) pickers, plus the guard that the form
 * never sends a field the create endpoints do not accept.
 *
 * Why these exist: on that screen the dropdowns and the date fields could not
 * be tapped. Date of Birth, Gender, Marital Status, Language, Blood Group and
 * the rest were inert placeholder rows drawn like inputs (no endpoint stores
 * them), and Date of Joining was a raw text box with a decorative calendar
 * icon. The selects that do map to the API now open one option sheet, and the
 * joining date opens the module's calendar sheet.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import en from '../i18n/en.json';
import enCreate from '../i18n/staffAccountCreate.en.json';
import taCreate from '../i18n/staffAccountCreate.ta.json';
import { buildAccountRequest, emptyAccountForm, type AccountForm } from '../screens/warehouse/staff-attendance/accessMappers';
import * as fieldsModule from '../screens/warehouse/staff-attendance/createAccountFields';
import {
  canGoNextMonth,
  canGoPrevMonth,
  joiningDateText,
  maxDayIn,
  nextMonthDate,
  nextYearDate,
  optionRows,
  pickerStartDate,
  previousMonthDate,
  previousYearDate,
} from '../screens/warehouse/staff-attendance/createAccountFields';
import { emptyLoginDetails } from '../screens/warehouse/staff-attendance/loginAccountDetails';
import { emptyStaffDetails } from '../screens/warehouse/staff-attendance/staffDetailsValidation';

describe('optionRows: the option sheet of a select', () => {
  const options = ['ACTIVE', 'INACTIVE'] as const;
  const label = (o: string) => o.toLowerCase();

  it('marks exactly the current value as selected', () => {
    const rows = optionRows(options, 'INACTIVE', label);
    expect(rows).toEqual([
      { value: 'ACTIVE', label: 'active', selected: false, disabled: false },
      { value: 'INACTIVE', label: 'inactive', selected: true, disabled: false },
    ]);
  });

  it('selects nothing when there is no value yet', () => {
    expect(optionRows(options, null, label).some((r) => r.selected)).toBe(false);
    expect(optionRows(options, undefined, label).some((r) => r.selected)).toBe(false);
  });

  it('disables the options the predicate refuses, keeping their order', () => {
    const rows = optionRows(options, null, label, (o) => o === 'ACTIVE');
    expect(rows.map((r) => [r.value, r.disabled])).toEqual([
      ['ACTIVE', false],
      ['INACTIVE', true],
    ]);
  });
});

describe('joining date picker', () => {
  it('opens on the field date, or today when the field holds no valid date', () => {
    expect(pickerStartDate('2026-03-15', '2026-12-09')).toBe('2026-03-15');
    expect(pickerStartDate('', '2026-12-09')).toBe('2026-12-09');
    expect(pickerStartDate('2026-02-30', '2026-12-09')).toBe('2026-12-09');
  });

  it('moves a month back and forward, keeping the day where the month has it', () => {
    expect(previousMonthDate('2026-03-15')).toBe('2026-02-15');
    expect(nextMonthDate('2026-03-15')).toBe('2026-04-15');
    expect(previousMonthDate('2026-01-10')).toBe('2025-12-10');
    expect(nextMonthDate('2026-12-10')).toBe('2027-01-10');
  });

  it('clamps the day to the shorter month', () => {
    expect(previousMonthDate('2026-03-31')).toBe('2026-02-28');
    expect(nextMonthDate('2026-01-31')).toBe('2026-02-28');
    expect(nextMonthDate('2028-01-31')).toBe('2028-02-29');
  });

  it('BR-295: the date-of-birth calendar jumps a year at a time, clamping 29 Feb', () => {
    expect(previousYearDate('1990-05-17')).toBe('1989-05-17');
    expect(nextYearDate('1990-05-17')).toBe('1991-05-17');
    expect(nextYearDate('2028-02-29')).toBe('2029-02-28');
    expect(previousYearDate('2028-02-29')).toBe('2027-02-28');
  });

  it('BR-295: the date-of-birth calendar stops at 1900-01 and at the month of today, and blocks days after today', () => {
    expect(canGoPrevMonth('1900-01-15', '1900-01-01')).toBe(false);
    expect(canGoPrevMonth('1900-02-15', '1900-01-01')).toBe(true);
    expect(canGoNextMonth('2026-12-01', '2026-12-09')).toBe(false);
    expect(canGoNextMonth('2026-11-30', '2026-12-09')).toBe(true);
    expect(maxDayIn('2026-12-01', '2026-12-09')).toBe(9);
    expect(maxDayIn('2026-11-01', '2026-12-09')).toBeUndefined();
  });

  it('shows the stored ISO date as a readable date, and nothing for an invalid one', () => {
    expect(joiningDateText('2026-09-25')).toBe('25 Sep 2026');
    expect(joiningDateText('')).toBe('');
    expect(joiningDateText('25/09/2026')).toBe('');
  });
});

describe('BR-295: every input of the form is a real input (no "Not saved yet" rows)', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'CreateStaffAccountScreen.tsx'),
    'utf8',
  );

  it('BR-295: the screen has no "not saved yet" rows and the createAccountFields module no longer lists unstored fields', () => {
    expect(source).not.toMatch(/notStored\(/);
    expect(source).not.toContain('staffAccountCreate.notStored');
    expect(Object.keys(fieldsModule)).not.toContain('UNSTORED_FIELD_KEYS');
  });

  it('BR-295: the formerly unstored selects open the option sheet and the date of birth opens the calendar', () => {
    for (const key of [
      "select('status'",
      "select('warehouse'",
      "select('role'",
      "select('gender'",
      "select('preferredLanguage'",
      "select('bloodGroup'",
      "select('idProofType'",
      "select('employmentType'",
      "select('accountType'",
      "select('relationship'",
      "select('zone'",
    ]) {
      // Enum details go through detailSelect, which opens the same option sheet via select().
      const detailCall = new RegExp(String.raw`detailSelect\(\s*` + key.slice('select('.length));
      expect(source.includes(key) || detailCall.test(source), key).toBe(true);
    }
    expect(source).toContain('onPress={openJoiningDate}');
    expect(source).toContain('onPress={openDateOfBirth}');
    expect(source).not.toMatch(/onChangeText=\{\(v\) => set\(\{ joinedOn/);
  });

  // BR-298 replaced the old "not stored" note: the staff record now collects the number
  // (pinned in staff_record_id_proof.test.ts), as the login mode does.
  it('BR-298: the staff record ID proof number is a real input, not a note', () => {
    expect(source).not.toContain('staffAccountCreate.idProofNumberNote');
    expect(source).toMatch(/setDetails\(\{ idProofNumber: v \}\)/);
  });

  it('BR-295: the bank "confirm account number" field is masked like the account number above it', () => {
    const field = (key: string) => {
      const start = source.indexOf(`'staffAccess.create.${key}'`);
      expect(start, key).toBeGreaterThan(-1);
      return source.slice(start, source.indexOf('})}', start));
    };
    expect(field('accountNumber')).toMatch(/secure: true/);
    expect(field('confirmAccount')).toMatch(/secure: true/);
  });

  it('every label used by the form has an English string', () => {
    for (const key of [
      'staffAccess.create.dob',
      'staffAccess.create.gender',
      'staffAccess.create.language',
      'staffAccess.create.bloodGroup',
      'staffAccess.create.employeeId',
      'staffAccess.create.ifsc',
      'staffAccess.create.relationship',
    ]) {
      expect((en as Record<string, string>)[key], key).toBeTypeOf('string');
    }
  });

  it('the new strings exist in English and Tamil, and the Tamil is not a copy of the English', () => {
    expect(Object.keys(taCreate).sort()).toEqual(Object.keys(enCreate).sort());
    const enMap = enCreate as Record<string, string>;
    for (const [key, value] of Object.entries(taCreate as Record<string, string>)) {
      expect(value.trim(), key).not.toBe('');
      // Placeholder-only strings ("{{field}}") may legitimately match; real text must be translated.
      if (/[A-Za-z]{3,}/.test(enMap[key]?.replace(/\{\{[^}]+\}\}/g, '') ?? '')) expect(value, key).not.toBe(enMap[key]);
    }
  });
});

describe('Create account sends only what the create endpoints accept', () => {
  const filled = (patch: Partial<AccountForm>): AccountForm => ({
    ...emptyAccountForm('2026-12-09'),
    firstName: 'Asha',
    lastName: 'Devi',
    mobile: '9876543210',
    designation: 'Picker',
    // BR-297: a login requires its login email; a staff record ignores it.
    login: { ...emptyLoginDetails(), email: 'asha@tohfa.in' },
    ...patch,
  });

  // BR-297 changed this deliberately: the login email (required on this form) is now part of the body.
  it('POST /admin/accounts gets role, fullName, mobile and the login email only (createAdminAccountBody is strict)', () => {
    const result = buildAccountRequest(filled({ access: 'login', role: 'TOHFA_ADMIN' }), undefined);
    expect(result.ok).toBe(true);
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    expect(Object.keys(result.body.body).sort()).toEqual(['email', 'fullName', 'mobile', 'role']);
  });

  const WH = '11111111-1111-4111-8111-111111111111';
  const ZONE = '22222222-2222-4222-8222-222222222222';
  /**
   * Every detail key the form sends to createStaffBody (warehouse-staff.schema.ts). The API also
   * accepts maritalStatus, guardianName, nationality and idProofName, which the form no longer
   * collects (BR-295); photoUploadId / documents (BR-299) are pinned in staff_record_uploads.test.ts.
   */
  const STAFF_BODY_KEYS = [
    'fullName', 'designation', 'phone', 'joinedOn', 'warehouseId', 'status',
    'dateOfBirth', 'gender', 'preferredLanguage', 'bloodGroup',
    'altPhone', 'email', 'addressLine', 'state', 'district', 'city', 'pinCode',
    'idProofType', 'idProofNumber', 'employeeId', 'employmentType', 'department', 'bankAccount', 'emergencyContact',
  ];

  it('POST /admin/warehouse-staff with an untouched details section gets only the base keys', () => {
    const result = buildAccountRequest(filled({ access: 'no_login', role: 'WAREHOUSE_STAFF' }), WH, '2026-12-09');
    expect(result.ok).toBe(true);
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    expect(Object.keys(result.body.body).sort()).toEqual(['designation', 'fullName', 'joinedOn', 'phone', 'status', 'warehouseId']);
    expect(result.body.body.joinedOn).toBe('2026-12-09');
  });

  it('BR-295: POST /admin/warehouse-staff carries every filled detail, and only keys createStaffBody accepts', () => {
    const result = buildAccountRequest(
      filled({
        access: 'no_login',
        role: 'WAREHOUSE_STAFF',
        details: {
          ...emptyStaffDetails(),
          dateOfBirth: '1990-05-17',
          gender: 'FEMALE',
          preferredLanguage: 'en',
          bloodGroup: 'B_POS',
          altPhone: '9876500000',
          email: 'ASHA@EXAMPLE.COM',
          addressLine: '12 Main Road',
          state: 'Tamil Nadu',
          district: 'Nilgiris',
          city: 'Ooty',
          pinCode: '643001',
          idProofType: 'VOTER_ID',
          idProofNumber: 'abc 1234567',
          employeeId: 'EMP-7',
          employmentType: 'CONTRACT',
          department: 'Packing',
          bank: {
            accountHolderName: 'Asha Devi',
            bankName: 'SBI',
            accountNumber: '123456789',
            confirmAccountNumber: '123456789',
            ifsc: 'sbin0001234',
            branchName: 'Ooty',
            accountType: 'SAVINGS',
          },
          emergency: { name: 'Ravi', relationship: 'SIBLING', phone: '9876511111', altPhone: '', address: '' },
        },
      }),
      WH,
      '2026-12-09',
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    const body = result.body.body;
    for (const key of Object.keys(body)) expect(STAFF_BODY_KEYS, key).toContain(key);
    expect(Object.keys(body).sort()).toEqual([...STAFF_BODY_KEYS].sort());
    expect(body.email).toBe('asha@example.com');
    expect(body.bankAccount?.ifsc).toBe('SBIN0001234');
    expect(body.idProofNumber).toBe('ABC1234567');
    expect(body.emergencyContact).toEqual({ name: 'Ravi', relationship: 'SIBLING', phone: '9876511111' });
    for (const value of Object.values(body)) expect(value).not.toBe('');
  });

  it('BR-295: an invalid detail stops the request with inline field errors', () => {
    const result = buildAccountRequest(
      filled({ access: 'no_login', role: 'WAREHOUSE_STAFF', details: { ...emptyStaffDetails(), pinCode: '12', dateOfBirth: '2027-01-01' } }),
      WH,
      '2026-12-09',
    );
    expect(result).toEqual({
      ok: false,
      errorKey: 'staffAccountCreate.error.fixFields',
      fieldErrors: { pinCode: 'staffAccountCreate.error.pinCode', dateOfBirth: 'staffAccountCreate.error.dobFuture' },
    });
  });

  it('a login request never carries the staff details (the login path creates no staff record)', () => {
    const result = buildAccountRequest(
      filled({ access: 'login', role: 'TOHFA_ADMIN', details: { ...emptyStaffDetails(), email: 'a@b.in', employeeId: 'X1' } }),
      undefined,
      '2026-12-09',
    );
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    // Only the login's own email (BR-297) is sent, never the staff details' one (BR-295).
    expect(Object.keys(result.body.body).sort()).toEqual(['email', 'fullName', 'mobile', 'role']);
    expect(result.body.body.email).toBe('asha@tohfa.in');
  });

  it('a Farmer Admin login needs a zone, and sends exactly the one chosen', () => {
    expect(buildAccountRequest(filled({ access: 'login', role: 'FARMER_ADMIN' }), undefined, '2026-12-09')).toEqual({
      ok: false,
      errorKey: 'staffAccess.create.error.zone',
    });
    const result = buildAccountRequest(filled({ access: 'login', role: 'FARMER_ADMIN', zoneId: ZONE }), undefined, '2026-12-09');
    expect(result).toEqual({
      ok: true,
      body: { kind: 'admin', body: { role: 'FARMER_ADMIN', fullName: 'Asha Devi', mobile: '+919876543210', zoneId: ZONE, email: 'asha@tohfa.in' } },
    });
  });

  it('a zone picked earlier is never sent for another role', () => {
    const result = buildAccountRequest(filled({ access: 'login', role: 'MAIN_WH_ADMIN', zoneId: ZONE }), undefined, '2026-12-09');
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    expect(Object.keys(result.body.body)).not.toContain('zoneId');
  });
});
