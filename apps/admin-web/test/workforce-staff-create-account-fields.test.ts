/**
 * Port of the Super Admin mobile tests/staff_create_account_fields.test.ts (origin/Dev): the pure
 * logic behind the Create account pickers (createAccountFields.ts) and the guard that the form never
 * sends a field the create endpoints do not accept. The mobile source checks of
 * CreateStaffAccountScreen.tsx and the Tamil catalogue checks have no web counterpart; the web
 * component is pinned at the end instead.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import * as fieldsModule from '../src/app/features/workforce/workforce-staff-account.logic';
import {
  buildAccountRequest,
  canGoNextMonth,
  canGoPrevMonth,
  emptyAccountForm,
  joiningDateText,
  maxDayIn,
  nextMonthDate,
  nextYearDate,
  optionRows,
  pickerStartDate,
  previousMonthDate,
  previousYearDate,
  type AccountForm,
} from '../src/app/features/workforce/workforce-staff-account.logic';
import { emptyStaffDetails } from '../src/app/features/workforce/workforce-staff-details.logic';
import { emptyLoginDetails } from '../src/app/features/workforce/workforce-staff-login.logic';
import { STAFF_STRINGS } from '../src/app/features/workforce/workforce-staff.strings';

describe('optionRows: the option list of a select', () => {
  const options = ['ACTIVE', 'INACTIVE'] as const;
  const label = (o: string) => o.toLowerCase();

  it('marks exactly the current value as selected', () => {
    assert.deepEqual(optionRows(options, 'INACTIVE', label), [
      { value: 'ACTIVE', label: 'active', selected: false, disabled: false },
      { value: 'INACTIVE', label: 'inactive', selected: true, disabled: false },
    ]);
  });

  it('selects nothing when there is no value yet', () => {
    assert.equal(optionRows(options, null, label).some((r) => r.selected), false);
    assert.equal(optionRows(options, undefined, label).some((r) => r.selected), false);
  });

  it('disables the options the predicate refuses, keeping their order', () => {
    const rows = optionRows(options, null, label, (o) => o === 'ACTIVE');
    assert.deepEqual(rows.map((r) => [r.value, r.disabled]), [
      ['ACTIVE', false],
      ['INACTIVE', true],
    ]);
  });
});

describe('joining date picker', () => {
  it('opens on the field date, or today when the field holds no valid date', () => {
    assert.equal(pickerStartDate('2026-03-15', '2026-12-09'), '2026-03-15');
    assert.equal(pickerStartDate('', '2026-12-09'), '2026-12-09');
    assert.equal(pickerStartDate('2026-02-30', '2026-12-09'), '2026-12-09');
  });

  it('moves a month back and forward, keeping the day where the month has it', () => {
    assert.equal(previousMonthDate('2026-03-15'), '2026-02-15');
    assert.equal(nextMonthDate('2026-03-15'), '2026-04-15');
    assert.equal(previousMonthDate('2026-01-10'), '2025-12-10');
    assert.equal(nextMonthDate('2026-12-10'), '2027-01-10');
  });

  it('clamps the day to the shorter month', () => {
    assert.equal(previousMonthDate('2026-03-31'), '2026-02-28');
    assert.equal(nextMonthDate('2026-01-31'), '2026-02-28');
    assert.equal(nextMonthDate('2028-01-31'), '2028-02-29');
  });

  it('BR-295: the date-of-birth calendar jumps a year at a time, clamping 29 Feb', () => {
    assert.equal(previousYearDate('1990-05-17'), '1989-05-17');
    assert.equal(nextYearDate('1990-05-17'), '1991-05-17');
    assert.equal(nextYearDate('2028-02-29'), '2029-02-28');
    assert.equal(previousYearDate('2028-02-29'), '2027-02-28');
  });

  it('BR-295: the date-of-birth calendar stops at 1900-01 and at the month of today, and blocks days after today', () => {
    assert.equal(canGoPrevMonth('1900-01-15', '1900-01-01'), false);
    assert.equal(canGoPrevMonth('1900-02-15', '1900-01-01'), true);
    assert.equal(canGoNextMonth('2026-12-01', '2026-12-09'), false);
    assert.equal(canGoNextMonth('2026-11-30', '2026-12-09'), true);
    assert.equal(maxDayIn('2026-12-01', '2026-12-09'), 9);
    assert.equal(maxDayIn('2026-11-01', '2026-12-09'), undefined);
  });

  it('shows the stored ISO date as a readable date, and nothing for an invalid one', () => {
    assert.equal(joiningDateText('2026-09-25'), '25 Sep 2026');
    assert.equal(joiningDateText(''), '');
    assert.equal(joiningDateText('25/09/2026'), '');
  });
});

describe('BR-295: every input of the form is a real input', () => {
  it('BR-295: the module lists no unstored fields', () => {
    assert.equal(Object.keys(fieldsModule).includes('UNSTORED_FIELD_KEYS'), false);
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
      assert.equal(typeof (STAFF_STRINGS as Record<string, string>)[key], 'string', key);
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
    login: { ...emptyLoginDetails(), email: 'asha@tohfa.in' },
    ...patch,
  });

  it('POST /admin/accounts gets role, fullName, mobile and the login email only (createAdminAccountBody is strict)', () => {
    const result = buildAccountRequest(filled({ access: 'login', role: 'TOHFA_ADMIN' }), undefined);
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    assert.deepEqual(Object.keys(result.body.body).sort(), ['email', 'fullName', 'mobile', 'role']);
  });

  const WH = '11111111-1111-4111-8111-111111111111';
  const ZONE = '22222222-2222-4222-8222-222222222222';
  const STAFF_BODY_KEYS = [
    'fullName', 'designation', 'phone', 'joinedOn', 'warehouseId', 'status',
    'dateOfBirth', 'gender', 'preferredLanguage', 'bloodGroup',
    'altPhone', 'email', 'addressLine', 'state', 'district', 'city', 'pinCode',
    'idProofType', 'idProofNumber', 'employeeId', 'employmentType', 'department', 'bankAccount', 'emergencyContact',
  ];

  it('POST /admin/warehouse-staff with an untouched details section gets only the base keys', () => {
    const result = buildAccountRequest(filled({ access: 'no_login', role: 'WAREHOUSE_STAFF' }), WH, '2026-12-09');
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    assert.deepEqual(Object.keys(result.body.body).sort(), ['designation', 'fullName', 'joinedOn', 'phone', 'status', 'warehouseId']);
    assert.equal(result.body.body.joinedOn, '2026-12-09');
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
    if (!result.ok || result.body.kind !== 'staff') throw new Error('expected a staff request');
    const body = result.body.body;
    for (const key of Object.keys(body)) assert.ok(STAFF_BODY_KEYS.includes(key), key);
    assert.deepEqual(Object.keys(body).sort(), [...STAFF_BODY_KEYS].sort());
    assert.equal(body.email, 'asha@example.com');
    assert.equal(body.bankAccount?.ifsc, 'SBIN0001234');
    assert.equal(body.idProofNumber, 'ABC1234567');
    assert.deepEqual(body.emergencyContact, { name: 'Ravi', relationship: 'SIBLING', phone: '9876511111' });
    for (const value of Object.values(body)) assert.notEqual(value, '');
  });

  it('BR-295: an invalid detail stops the request with inline field errors', () => {
    assert.deepEqual(
      buildAccountRequest(
        filled({ access: 'no_login', role: 'WAREHOUSE_STAFF', details: { ...emptyStaffDetails(), pinCode: '12', dateOfBirth: '2027-01-01' } }),
        WH,
        '2026-12-09',
      ),
      {
        ok: false,
        errorKey: 'staffAccountCreate.error.fixFields',
        fieldErrors: { pinCode: 'staffAccountCreate.error.pinCode', dateOfBirth: 'staffAccountCreate.error.dobFuture' },
      },
    );
  });

  it('a login request never carries the staff details (the login path creates no staff record)', () => {
    const result = buildAccountRequest(
      filled({ access: 'login', role: 'TOHFA_ADMIN', details: { ...emptyStaffDetails(), email: 'a@b.in', employeeId: 'X1' } }),
      undefined,
      '2026-12-09',
    );
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    assert.deepEqual(Object.keys(result.body.body).sort(), ['email', 'fullName', 'mobile', 'role']);
    assert.equal(result.body.body.email, 'asha@tohfa.in');
  });

  it('a Farmer Admin login needs a zone, and sends exactly the one chosen', () => {
    assert.deepEqual(buildAccountRequest(filled({ access: 'login', role: 'FARMER_ADMIN' }), undefined, '2026-12-09'), {
      ok: false,
      errorKey: 'staffAccess.create.error.zone',
    });
    assert.deepEqual(buildAccountRequest(filled({ access: 'login', role: 'FARMER_ADMIN', zoneId: ZONE }), undefined, '2026-12-09'), {
      ok: true,
      body: { kind: 'admin', body: { role: 'FARMER_ADMIN', fullName: 'Asha Devi', mobile: '+919876543210', zoneId: ZONE, email: 'asha@tohfa.in' } },
    });
  });

  it('a zone picked earlier is never sent for another role', () => {
    const result = buildAccountRequest(filled({ access: 'login', role: 'MAIN_WH_ADMIN', zoneId: ZONE }), undefined, '2026-12-09');
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    assert.equal(Object.keys(result.body.body).includes('zoneId'), false);
  });
});

describe('web: the Create account view', () => {
  const source = readFileSync(new URL('../src/app/features/workforce/workforce-create-account.component.ts', import.meta.url), 'utf8');

  it('BR-299: Create is disabled while an upload is in progress', () => {
    assert.match(source, /\[disabled\]="[^"]*uploading\(\)/);
  });

  it('the account number and its confirmation are masked inputs, like the mobile secure fields', () => {
    const dir = new URL('../src/app/features/workforce/', import.meta.url);
    const parts = readdirSync(dir)
      .filter((f) => /^create-account.*\.component\.ts$/.test(f) || f === 'workforce-create-account.component.ts')
      .map((f) => readFileSync(new URL(f, dir), 'utf8'))
      .join('\n');
    assert.ok((parts.match(/type="password"/g) ?? []).length >= 2);
  });
});
