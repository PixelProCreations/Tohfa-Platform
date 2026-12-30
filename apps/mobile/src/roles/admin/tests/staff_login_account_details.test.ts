/**
 * BR-297: the "Application login" mode of the Create account form
 * (screens/warehouse/staff-attendance/loginAccountDetails.ts, accessMappers.ts,
 * CreateStaffAccountScreen.tsx), the login create clients (api/adminAccounts.ts,
 * api/subAdmins.ts) and the admin account detail rows.
 *
 * A login stores: first + last name, mobile, a login email (required on this
 * form), and optionally an alternate mobile, ID proof type, ID proof number
 * (sent normalised; the server keeps only its last 4 characters) and one
 * emergency number. There is no "name on ID" in this mode. The "No application
 * access" (staff record, BR-295) mode is unchanged and is pinned here too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return { ...actual, request: vi.fn() };
});

import { request } from '../../../shell/api/client';
import {
  ADMIN_ID_PROOF_NUMBER_PATTERNS,
  createAdminAccount,
  ERROR_CODES as ADMIN_ERROR_CODES,
  normaliseIdProofNumber,
  type AdminAccountDetailDto,
} from '../api/adminAccounts';
import { createSubAdmin, ERROR_CODES as SUB_ERROR_CODES } from '../api/subAdmins';
import enAccounts from '../i18n/adminAccounts.en.json';
import taAccounts from '../i18n/adminAccounts.ta.json';
import enAdmin from '../i18n/en.json';
import taAdmin from '../i18n/ta.json';
import enCreate from '../i18n/staffAccountCreate.en.json';
import taCreate from '../i18n/staffAccountCreate.ta.json';
import { accountLoginDetailRows, maskedIdNumber } from '../screens/dashboard/admin-accounts/adminAccountsFlowModel';
import {
  accountServerFieldErrors,
  buildAccountRequest,
  emptyAccountForm,
  type AccountForm,
} from '../screens/warehouse/staff-attendance/accessMappers';
import {
  buildLoginDetailsPayload,
  emptyLoginDetails,
  loginFieldOfApiPath,
  loginServerFieldErrors,
  validateLoginDetails,
  type LoginDetailsForm,
} from '../screens/warehouse/staff-attendance/loginAccountDetails';
import { emptyStaffDetails } from '../screens/warehouse/staff-attendance/staffDetailsValidation';

const requestMock = vi.mocked(request);

const WH = '11111111-1111-4111-8111-111111111111';
const ZONE = '22222222-2222-4222-8222-222222222222';

const login = (patch: Partial<LoginDetailsForm> = {}): LoginDetailsForm => ({ ...emptyLoginDetails(), email: 'asha@tohfa.in', ...patch });

const FULL_LOGIN: LoginDetailsForm = {
  email: '  Asha.Devi@Tohfa.IN ',
  altMobile: '98765 11111',
  idProofType: 'PAN',
  idProofNumber: ' abcde-1234 f ',
  emergencyPhone: '+447700900123',
};

const loginForm = (patch: Partial<AccountForm> = {}): AccountForm => ({
  ...emptyAccountForm('2026-12-09'),
  access: 'login',
  firstName: 'Asha',
  lastName: 'Devi',
  mobile: '9876543210',
  login: login(),
  ...patch,
});

/** Every key the two login create bodies accept (BR-112, BR-81, BR-297). */
const ADMIN_BODY_KEYS = ['role', 'fullName', 'mobile', 'zoneId', 'email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'];
const SUB_BODY_KEYS = ['fullName', 'mobile', 'warehouseId', 'email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'];

describe('BR-297: login details validation', () => {
  it('BR-297: the login email is required on this form', () => {
    expect(validateLoginDetails(login({ email: '' }), '9876543210')).toEqual({ 'login.email': 'staffAccountCreate.error.loginEmailRequired' });
    expect(validateLoginDetails(login({ email: '   ' }), '9876543210')).toEqual({ 'login.email': 'staffAccountCreate.error.loginEmailRequired' });
  });

  it('BR-297: the login email must look like an address and fit 254 characters', () => {
    expect(validateLoginDetails(login({ email: 'asha@tohfa' }), '9876543210')).toEqual({ 'login.email': 'staffAccountCreate.error.email' });
    expect(validateLoginDetails(login({ email: 'asha tohfa.in' }), '9876543210')).toEqual({ 'login.email': 'staffAccountCreate.error.email' });
    const long = `${'a'.repeat(245)}@tohfa.in`; // 254 characters
    expect(long).toHaveLength(254);
    expect(validateLoginDetails(login({ email: long }), '9876543210')).toEqual({});
    expect(validateLoginDetails(login({ email: `a${long}` }), '9876543210')).toEqual({ 'login.email': 'staffAccountCreate.error.email' });
    expect(validateLoginDetails(login({ email: ' Asha@Tohfa.in ' }), '9876543210')).toEqual({});
  });

  it('BR-297: the alternate mobile is optional, accepts 10 digits or E.164, and nothing else', () => {
    expect(validateLoginDetails(login({ altMobile: '' }), '9876543210')).toEqual({});
    expect(validateLoginDetails(login({ altMobile: '98765-11111' }), '9876543210')).toEqual({});
    expect(validateLoginDetails(login({ altMobile: '+447700900123' }), '9876543210')).toEqual({});
    for (const bad of ['12345', '+0123456789', '98765111112222233', 'abcdefghij']) {
      expect(validateLoginDetails(login({ altMobile: bad }), '9876543210'), bad).toEqual({ 'login.altMobile': 'staffAccountCreate.error.loginPhone' });
    }
  });

  it("BR-297: the alternate mobile may not be the account's own mobile, compared after normalising both", () => {
    const same = { 'login.altMobile': 'staffAccountCreate.error.altMobileSame' };
    expect(validateLoginDetails(login({ altMobile: '9876543210' }), '9876543210')).toEqual(same);
    expect(validateLoginDetails(login({ altMobile: '+919876543210' }), '98765 43210')).toEqual(same);
    expect(validateLoginDetails(login({ altMobile: '98765-43210' }), '+919876543210')).toEqual(same);
    // An invalid own mobile is reported on the mobile field, not here.
    expect(validateLoginDetails(login({ altMobile: '9876543210' }), '123')).toEqual({});
  });

  it('BR-297: the emergency number is optional, normalised like the mobile, and may equal it', () => {
    expect(validateLoginDetails(login({ emergencyPhone: '' }), '9876543210')).toEqual({});
    expect(validateLoginDetails(login({ emergencyPhone: '9876543210' }), '9876543210')).toEqual({});
    expect(validateLoginDetails(login({ emergencyPhone: '12345' }), '9876543210')).toEqual({
      'login.emergencyPhone': 'staffAccountCreate.error.loginPhone',
    });
  });

  it('BR-297: an ID number needs an ID type (the server answers 422 at body.idProofType); a type alone is fine', () => {
    expect(validateLoginDetails(login({ idProofNumber: '234567890123' }), '9876543210')).toEqual({
      'login.idProofType': 'staffAccountCreate.error.idProofTypeNeeded',
    });
    expect(validateLoginDetails(login({ idProofType: 'PASSPORT' }), '9876543210')).toEqual({});
    // Only spaces and hyphens is no number at all.
    expect(validateLoginDetails(login({ idProofNumber: ' - - ' }), '9876543210')).toEqual({});
  });

  it('BR-297: the ID number is normalised like the server: spaces and hyphens removed, upper-cased', () => {
    expect(normaliseIdProofNumber(' 2345 6789-0123 ')).toBe('234567890123');
    expect(normaliseIdProofNumber('abcde-1234 f')).toBe('ABCDE1234F');
    expect(normaliseIdProofNumber('')).toBe('');
  });

  const VALID: Record<string, string[]> = {
    AADHAAR: ['234567890123', '9999 8888 7777', '2345-6789-0123'],
    PAN: ['ABCDE1234F', 'abcde1234f', 'ABCDE 1234 F'],
    DRIVING_LICENSE: ['TN0120190001234', 'tn01-2019-0001234', 'A1B2C3D4E5', 'A'.repeat(20)],
    VOTER_ID: ['ABC1234567', 'abc 123 4567'],
    PASSPORT: ['A1234567', 'z 1234567'],
  };
  const INVALID: Record<string, string[]> = {
    AADHAAR: ['034567890123', '134567890123', '23456789012', '2345678901234', '23456789012A'],
    PAN: ['ABCD12345F', 'ABCDE12345', '1BCDE1234F', 'ABCDE1234', 'ABCDE1234FG'],
    DRIVING_LICENSE: ['A12345678', 'A'.repeat(21), 'TN01/2019/0001', 'TN01.20190001'],
    VOTER_ID: ['AB12345678', 'ABC123456', 'ABC12345678', 'ABCD123456'],
    PASSPORT: ['12345678', 'AB234567', 'A123456', 'A12345678'],
  };

  it('BR-297: a well-formed number for each ID type passes, after normalising', () => {
    for (const [type, numbers] of Object.entries(VALID)) {
      for (const n of numbers) {
        expect(validateLoginDetails(login({ idProofType: type as LoginDetailsForm['idProofType'], idProofNumber: n }), '9876543210'), `${type} ${n}`).toEqual({});
      }
    }
  });

  it('BR-297: a malformed number is refused on the number field with the message for its type', () => {
    for (const [type, numbers] of Object.entries(INVALID)) {
      for (const n of numbers) {
        expect(validateLoginDetails(login({ idProofType: type as LoginDetailsForm['idProofType'], idProofNumber: n }), '9876543210'), `${type} ${n}`).toEqual({
          'login.idProofNumber': `staffAccountCreate.error.idNumber.${type}`,
        });
      }
    }
  });

  it('BR-297: the number formats are exactly the server patterns', () => {
    expect(ADMIN_ID_PROOF_NUMBER_PATTERNS).toEqual({
      AADHAAR: /^[2-9][0-9]{11}$/,
      PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
      DRIVING_LICENSE: /^[A-Z0-9]{10,20}$/,
      VOTER_ID: /^[A-Z]{3}[0-9]{7}$/,
      PASSPORT: /^[A-Z][0-9]{7}$/,
    });
  });

  it('BR-297: a number valid for one type is refused under another', () => {
    expect(validateLoginDetails(login({ idProofType: 'AADHAAR', idProofNumber: 'ABCDE1234F' }), '9876543210')).toEqual({
      'login.idProofNumber': 'staffAccountCreate.error.idNumber.AADHAAR',
    });
    expect(validateLoginDetails(login({ idProofType: 'PASSPORT', idProofNumber: '234567890123' }), '9876543210')).toEqual({
      'login.idProofNumber': 'staffAccountCreate.error.idNumber.PASSPORT',
    });
  });

  it('BR-297: every problem is reported at once', () => {
    expect(
      validateLoginDetails({ email: '', altMobile: '1', idProofType: null, idProofNumber: 'A1234567', emergencyPhone: '2' }, '9876543210'),
    ).toEqual({
      'login.email': 'staffAccountCreate.error.loginEmailRequired',
      'login.altMobile': 'staffAccountCreate.error.loginPhone',
      'login.idProofType': 'staffAccountCreate.error.idProofTypeNeeded',
      'login.emergencyPhone': 'staffAccountCreate.error.loginPhone',
    });
  });
});

describe('BR-297: login details payload', () => {
  it('BR-297: trims, lower-cases the email and sends phones as E.164', () => {
    expect(buildLoginDetailsPayload(FULL_LOGIN)).toEqual({
      email: 'asha.devi@tohfa.in',
      altMobile: '+919876511111',
      idProofType: 'PAN',
      idProofNumber: 'ABCDE1234F',
      emergencyContactPhone: '+447700900123',
    });
  });

  it('BR-297: sends the full normalised ID number (the server keeps the last 4), never a name on ID', () => {
    const body = buildLoginDetailsPayload(login({ idProofType: 'AADHAAR', idProofNumber: ' 2345-6789 0123 ' }));
    expect(body).toEqual({ email: 'asha@tohfa.in', idProofType: 'AADHAAR', idProofNumber: '234567890123' });
    expect(Object.keys(body)).not.toContain('idProofName');
    // A type without a number sends the type only.
    expect(buildLoginDetailsPayload(login({ idProofType: 'PAN' }))).toEqual({ email: 'asha@tohfa.in', idProofType: 'PAN' });
  });

  it('BR-297: omits every empty optional field, never sending an empty string', () => {
    expect(buildLoginDetailsPayload(login())).toEqual({ email: 'asha@tohfa.in' });
    expect(buildLoginDetailsPayload({ ...emptyLoginDetails(), altMobile: '  ', idProofNumber: ' - ', emergencyPhone: '' })).toEqual({});
  });
});

describe('BR-297: the login request the form sends', () => {
  it('BR-297: a Tohfa Admin login sends role, first + last name, mobile and every filled detail, and nothing else', () => {
    const result = buildAccountRequest(loginForm({ role: 'TOHFA_ADMIN', login: FULL_LOGIN }), undefined, '2026-12-09');
    expect(result).toEqual({
      ok: true,
      body: {
        kind: 'admin',
        body: {
          role: 'TOHFA_ADMIN',
          fullName: 'Asha Devi',
          mobile: '+919876543210',
          email: 'asha.devi@tohfa.in',
          altMobile: '+919876511111',
          idProofType: 'PAN',
          idProofNumber: 'ABCDE1234F',
          emergencyContactPhone: '+447700900123',
        },
      },
    });
  });

  it('BR-297: a Farmer Admin login sends its one zone plus the details', () => {
    const result = buildAccountRequest(loginForm({ role: 'FARMER_ADMIN', zoneId: ZONE, login: FULL_LOGIN }), undefined, '2026-12-09');
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    expect(Object.keys(result.body.body).sort()).toEqual([...ADMIN_BODY_KEYS].sort());
    expect(result.body.body.zoneId).toBe(ZONE);
  });

  it('BR-297: a Sub Warehouse Admin login sends its warehouse plus the details, to the sub-admin endpoint', () => {
    const result = buildAccountRequest(loginForm({ role: 'SUB_WH_ADMIN', login: FULL_LOGIN }), WH, '2026-12-09');
    if (!result.ok || result.body.kind !== 'subAdmin') throw new Error('expected a sub-admin request');
    expect(Object.keys(result.body.body).sort()).toEqual([...SUB_BODY_KEYS].sort());
    expect(result.body.body).toMatchObject({ fullName: 'Asha Devi', warehouseId: WH, email: 'asha.devi@tohfa.in' });
  });

  // BR-295 removed the middle name from the form altogether; a login name stays first + last.
  it('BR-297: a login name is first + last name', () => {
    const result = buildAccountRequest(loginForm({ role: 'MAIN_WH_ADMIN' }), undefined, '2026-12-09');
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    expect(result.body.body.fullName).toBe('Asha Devi');
  });

  it('BR-297: empty optional details are omitted, and no name-on-ID key is ever sent', () => {
    for (const role of ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN', 'FARMER_ADMIN', 'SUB_WH_ADMIN'] as const) {
      for (const details of [login(), FULL_LOGIN]) {
        const result = buildAccountRequest(loginForm({ role, zoneId: ZONE, login: details }), WH, '2026-12-09');
        if (!result.ok) throw new Error(`expected a request for ${role}`);
        const body = result.body.body as unknown as Record<string, unknown>;
        expect(Object.keys(body), role).not.toContain('idProofName');
        for (const value of Object.values(body)) expect(value, role).not.toBe('');
        if (details === FULL_LOGIN) continue;
        for (const key of ['altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone']) expect(Object.keys(body), `${role} ${key}`).not.toContain(key);
      }
    }
  });

  it('BR-297: invalid details stop the request with field errors', () => {
    expect(
      buildAccountRequest(loginForm({ role: 'TOHFA_ADMIN', login: login({ email: '', altMobile: '9876543210' }) }), undefined, '2026-12-09'),
    ).toEqual({
      ok: false,
      errorKey: 'staffAccountCreate.error.fixFields',
      fieldErrors: {
        'login.email': 'staffAccountCreate.error.loginEmailRequired',
        'login.altMobile': 'staffAccountCreate.error.altMobileSame',
      },
    });
  });

  it('BR-297: the zone and warehouse checks still come first', () => {
    const noEmail = login({ email: '' });
    expect(buildAccountRequest(loginForm({ role: 'FARMER_ADMIN', login: noEmail }), undefined)).toEqual({
      ok: false,
      errorKey: 'staffAccess.create.error.zone',
    });
    expect(buildAccountRequest(loginForm({ role: 'SUB_WH_ADMIN', login: noEmail }), undefined)).toEqual({
      ok: false,
      errorKey: 'staff.form.error.warehouse',
    });
  });

  it('BR-295: the staff record (no application access) never gets the login details; its name is first + last', () => {
    const result = buildAccountRequest(
      loginForm({ access: 'no_login', role: 'WAREHOUSE_STAFF', designation: 'Picker', login: { ...FULL_LOGIN, email: '' } }),
      WH,
      '2026-12-09',
    );
    expect(result).toEqual({
      ok: true,
      body: {
        kind: 'staff',
        body: { fullName: 'Asha Devi', designation: 'Picker', phone: '9876543210', joinedOn: '2026-12-09', warehouseId: WH, status: 'ACTIVE' },
      },
    });
    const withDetails = buildAccountRequest(
      loginForm({ access: 'no_login', role: 'WAREHOUSE_STAFF', designation: 'Picker', details: { ...emptyStaffDetails(), email: 'A@B.in', altPhone: '9876500000' } }),
      WH,
      '2026-12-09',
    );
    if (!withDetails.ok || withDetails.body.kind !== 'staff') throw new Error('expected a staff request');
    expect(withDetails.body.body).toMatchObject({ email: 'a@b.in', altPhone: '9876500000' });
    expect(Object.keys(withDetails.body.body)).not.toContain('altMobile');
  });
});

describe('BR-297: server errors on the login fields', () => {
  it('BR-297: 409 ADMIN_EMAIL_TAKEN is shown on the login email', () => {
    expect(loginServerFieldErrors('ADMIN_EMAIL_TAKEN', { 'body.email': ['Already in use.'] })).toEqual({
      'login.email': 'staffAccountCreate.error.emailTaken',
    });
    expect(loginServerFieldErrors('ADMIN_EMAIL_TAKEN', undefined)).toEqual({ 'login.email': 'staffAccountCreate.error.emailTaken' });
  });

  it('BR-297: 409 CONFLICT at body.mobile is shown on the mobile; another CONFLICT names no field', () => {
    expect(loginServerFieldErrors('CONFLICT', { 'body.mobile': ['Already registered.'] })).toEqual({
      mobile: 'staffAccountCreate.error.mobileTaken',
    });
    expect(loginServerFieldErrors('CONFLICT', undefined)).toEqual({});
  });

  it('BR-297: 422 paths land on their login fields', () => {
    expect(
      loginServerFieldErrors('VALIDATION_FAILED', {
        'body.email': ['bad'],
        'body.altMobile': ['same as mobile'],
        'body.idProofType': ['required with idProofNumber'],
        'body.idProofNumber': ['wrong format for type'],
        'body.emergencyContactPhone': ['bad'],
        'body.zoneId': ['bad'],
        'body.warehouseId': ['bad'],
        'body.fullName': ['bad'],
        'body.idProofName': ['unknown key'],
      }),
    ).toEqual({
      'login.email': 'staffAccountCreate.error.serverInvalid',
      'login.altMobile': 'staffAccountCreate.error.serverInvalid',
      'login.idProofType': 'staffAccountCreate.error.serverInvalid',
      'login.idProofNumber': 'staffAccountCreate.error.serverInvalid',
      'login.emergencyPhone': 'staffAccountCreate.error.serverInvalid',
      zone: 'staffAccountCreate.error.serverInvalid',
      warehouse: 'staffAccountCreate.error.serverInvalid',
      firstName: 'staffAccountCreate.error.serverInvalid',
    });
    expect(loginFieldOfApiPath('body.altPhone')).toBeNull();
    expect(loginFieldOfApiPath('body.idProofName')).toBeNull();
    expect(loginServerFieldErrors('WAREHOUSE_REQUIRED', undefined)).toEqual({ warehouse: 'staff.form.error.warehouse' });
    expect(loginServerFieldErrors('FORBIDDEN', undefined)).toEqual({});
  });

  it('BR-297: paths are read for the mode the form sent (body.email is the staff email on a staff record)', () => {
    const errors = { 'body.email': ['bad'], 'body.altPhone': ['bad'], 'body.altMobile': ['bad'] };
    expect(accountServerFieldErrors('login', 'VALIDATION_FAILED', errors)).toEqual({
      'login.email': 'staffAccountCreate.error.serverInvalid',
      'login.altMobile': 'staffAccountCreate.error.serverInvalid',
    });
    expect(accountServerFieldErrors('no_login', 'VALIDATION_FAILED', errors)).toEqual({
      email: 'staffAccountCreate.error.serverInvalid',
      altPhone: 'staffAccountCreate.error.serverInvalid',
    });
    expect(accountServerFieldErrors('no_login', 'STAFF_EMPLOYEE_ID_TAKEN', undefined)).toEqual({
      employeeId: 'staffAccountCreate.error.employeeIdTaken',
    });
  });
});

describe('BR-297: login create clients', () => {
  beforeEach(() => requestMock.mockReset());

  it('BR-297: POST /admin/accounts sends each login detail that has a value, and never an empty one', async () => {
    requestMock.mockResolvedValue({});
    await createAdminAccount({
      role: 'TOHFA_ADMIN',
      fullName: 'Meena V',
      mobile: '+919876500001',
      email: 'meena@tohfa.in',
      altMobile: '+919876500002',
      idProofType: 'VOTER_ID',
      idProofNumber: 'ABC1234567',
      emergencyContactPhone: '',
    });
    expect(requestMock.mock.calls[0]![1]?.body).toEqual({
      role: 'TOHFA_ADMIN',
      fullName: 'Meena V',
      mobile: '+919876500001',
      email: 'meena@tohfa.in',
      altMobile: '+919876500002',
      idProofType: 'VOTER_ID',
      idProofNumber: 'ABC1234567',
    });
  });

  it('BR-297: POST /admin/sub-warehouse-admins sends the same details and drops unknown keys', async () => {
    requestMock.mockResolvedValue({});
    const extra = {
      fullName: 'Arun',
      mobile: '+919876543210',
      warehouseId: WH,
      email: 'arun@tohfa.in',
      emergencyContactPhone: '+919800000000',
      idProofName: 'Arun',
    };
    await createSubAdmin(extra);
    expect(requestMock.mock.calls[0]![1]?.body).toEqual({
      fullName: 'Arun',
      mobile: '+919876543210',
      warehouseId: WH,
      email: 'arun@tohfa.in',
      emergencyContactPhone: '+919800000000',
    });
  });

  it('BR-297: both endpoints document 409 ADMIN_EMAIL_TAKEN', () => {
    expect(ADMIN_ERROR_CODES).toContain('ADMIN_EMAIL_TAKEN');
    expect(SUB_ERROR_CODES).toContain('ADMIN_EMAIL_TAKEN');
  });
});

describe('BR-297: admin account detail rows', () => {
  const base: AdminAccountDetailDto = {
    id: 'u-1',
    fullName: 'Meena V',
    email: 'meena@tohfa.in',
    adminCode: 'ADM-001',
    roleCode: 'TOHFA_ADMIN',
    roles: ['TOHFA_ADMIN'],
    status: 'ACTIVE',
    zones: [],
    createdAt: '2026-11-01T00:00:00Z',
    disabledAt: null,
    disabledBy: null,
    disabledReason: null,
  };

  it('BR-297: shows the stored login details read-only, ID type by its label and the ID number masked to its last 4', () => {
    expect(
      accountLoginDetailRows({
        ...base,
        altMobile: '+919876500002',
        idProofType: 'DRIVING_LICENSE',
        idProofNumberLast4: '1234',
        emergencyContactPhone: '+919800000000',
      }),
    ).toEqual([
      { labelKey: 'adminAccounts.detail.altMobile', value: '+919876500002' },
      { labelKey: 'adminAccounts.detail.idProofType', value: 'Driving licence' },
      { labelKey: 'adminAccounts.detail.idProofNumber', value: 'XXXXXXXX1234' },
      { labelKey: 'adminAccounts.detail.emergencyPhone', value: '+919800000000' },
    ]);
  });

  it('BR-297: skips details the account does not have (null, missing or blank)', () => {
    expect(accountLoginDetailRows(base)).toEqual([]);
    expect(accountLoginDetailRows({ ...base, altMobile: null, idProofType: null, idProofNumberLast4: null, emergencyContactPhone: null })).toEqual([]);
  });

  it('BR-297: the masked ID number shows only the stored last 4, and nothing for a missing or malformed tail', () => {
    expect(maskedIdNumber('1234')).toBe('XXXXXXXX1234');
    expect(maskedIdNumber('234F')).toBe('XXXXXXXX234F');
    for (const bad of [null, undefined, '', '123', '12345', 'ab12']) expect(maskedIdNumber(bad), String(bad)).toBeNull();
    expect(accountLoginDetailRows({ ...base, idProofType: 'PAN', idProofNumberLast4: '234F' })).toEqual([
      { labelKey: 'adminAccounts.detail.idProofType', value: 'PAN card' },
      { labelKey: 'adminAccounts.detail.idProofNumber', value: 'XXXXXXXX234F' },
    ]);
  });
});

describe('BR-297: the Create account screen in login mode', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance', 'CreateStaffAccountScreen.tsx'),
    'utf8',
  );

  it('BR-297: the login email, alternate mobile, ID number and emergency number are real inputs; there is no name on ID', () => {
    expect(source).toMatch(/textField\('staffAccountCreate\.loginEmail', 'required', login\.email[\s\S]{0,200}keyboardType: 'email-address',\s*autoCapitalize: 'none'/);
    expect(source).toMatch(/'login\.altMobile', \{\s*keyboardType: 'phone-pad'/);
    expect(source).toMatch(/'login\.emergencyPhone', \{\s*keyboardType: 'phone-pad'/);
    expect(source).toMatch(
      /'staffAccountCreate\.idProofNumber',\s*'optional',\s*login\.idProofNumber,\s*\(v\) => setLogin\(\{ idProofNumber: v \}\),\s*'login\.idProofNumber',\s*\{ autoCapitalize: 'characters', maxLength: ADMIN_ID_PROOF_NUMBER_INPUT_MAX \},\s*'staffAccountCreate\.idProofNumberLast4Note'/,
    );
    expect(source).not.toContain('login.idProofName');
    expect(source).not.toContain('ADMIN_ID_PROOF_NAME_MAX');
    expect(source).toMatch(/detailSelect\(\s*'idProofType',[\s\S]{0,120}login\.idProofType/);
  });

  it('BR-297: photo, bank card and document uploads are drawn for a staff record only', () => {
    expect(source).toMatch(/\{isRecord\s*\? field\(\s*'staffAccess\.create\.photo'/);
    expect(source).toMatch(/\{isRecord\s*\? card\(\s*nextSection\(\),\s*'staffAccess\.create\.bank'/);
    expect(source).toMatch(/\{isRecord\s*\? card\(\s*nextSection\(\),\s*'staffAccess\.create\.documents'/);
  });

  it('BR-297: the obsolete "login saves nothing" notes and the blue info callouts are gone', () => {
    for (const key of [
      'staffAccountCreate.recordOnlyNote',
      'staffAccountCreate.loginHiddenNote',
      'staffAccountCreate.loginEmailNote',
      'staffAccountCreate.loginStoresNote',
      'staffAccountCreate.upload.documentsCallout',
    ]) {
      expect(source, key).not.toContain(key);
      expect(Object.keys(enCreate), key).not.toContain(key);
      expect(Object.keys(taCreate), key).not.toContain(key);
    }
    // No blue info box of the callout style is left on the form (error banners stay).
    expect(source).not.toMatch(/\bcallout\(/);
    expect(source).not.toContain('adminColors.info.');
    // BR-298: the staff record now collects the number too (staff_record_id_proof.test.ts); no "not stored" note is left.
    expect(source).not.toContain('staffAccountCreate.idProofNumberNote');
  });

  it('BR-297: the new strings exist in English and Tamil, and the Tamil is not a copy of the English', () => {
    const pairs: [Record<string, string>, Record<string, string>, string[]][] = [
      [
        enCreate,
        taCreate,
        [
          'staffAccountCreate.loginEmail',
          'staffAccountCreate.emergencyPhone',
          'staffAccountCreate.emergencyLoginSub',
          'staffAccountCreate.error.loginEmailRequired',
          'staffAccountCreate.error.loginPhone',
          'staffAccountCreate.error.altMobileSame',
          'staffAccountCreate.error.idProofTypeNeeded',
          'staffAccountCreate.idProofNumber',
          'staffAccountCreate.idProofNumberLast4Note',
          'staffAccountCreate.error.idNumber.AADHAAR',
          'staffAccountCreate.error.idNumber.PAN',
          'staffAccountCreate.error.idNumber.DRIVING_LICENSE',
          'staffAccountCreate.error.idNumber.VOTER_ID',
          'staffAccountCreate.error.idNumber.PASSPORT',
          'staffAccountCreate.error.emailTaken',
          'staffAccountCreate.error.mobileTaken',
        ],
      ],
      [
        enAccounts,
        taAccounts,
        ['adminAccounts.detail.altMobile', 'adminAccounts.detail.idProofType', 'adminAccounts.detail.idProofNumber', 'adminAccounts.detail.emergencyPhone'],
      ],
      [enAdmin as Record<string, string>, taAdmin as Record<string, string>, ['admin.error.ADMIN_EMAIL_TAKEN']],
    ];
    // The name-on-ID detail label is gone with the field.
    expect(Object.keys(enAccounts)).not.toContain('adminAccounts.detail.idProofName');
    expect(Object.keys(taAccounts)).not.toContain('adminAccounts.detail.idProofName');
    for (const [en, ta, keys] of pairs) {
      for (const key of keys) {
        expect(en[key], key).toBeTypeOf('string');
        expect(ta[key], key).toBeTypeOf('string');
        expect(ta[key], key).not.toBe(en[key]);
      }
    }
  });
});
