/**
 * Port of the Super Admin mobile tests/staff_login_account_details.test.ts (origin/Dev): BR-297, the
 * "Application login" mode of the Create account form (loginAccountDetails.ts, accessMappers.ts).
 * The login create clients and the admin account detail rows belong to features/admin-accounts and
 * are tested there (test/admin-accounts-*.test.ts); the mobile source and Tamil checks have no web
 * counterpart.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADMIN_ID_PROOF_NUMBER_PATTERNS, normaliseIdProofNumber } from '../src/app/features/admin-accounts/admin-accounts.api';
import { accountServerFieldErrors, buildAccountRequest, emptyAccountForm, type AccountForm } from '../src/app/features/workforce/workforce-staff-account.logic';
import { emptyStaffDetails } from '../src/app/features/workforce/workforce-staff-details.logic';
import {
  buildLoginDetailsPayload,
  emptyLoginDetails,
  loginFieldOfApiPath,
  loginServerFieldErrors,
  validateLoginDetails,
  type LoginDetailsForm,
} from '../src/app/features/workforce/workforce-staff-login.logic';
import { STAFF_STRINGS } from '../src/app/features/workforce/workforce-staff.strings';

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

const ADMIN_BODY_KEYS = ['role', 'fullName', 'mobile', 'zoneId', 'email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'];
const SUB_BODY_KEYS = ['fullName', 'mobile', 'warehouseId', 'email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'];

describe('BR-297: login details validation', () => {
  it('BR-297: the login email is required on this form', () => {
    assert.deepEqual(validateLoginDetails(login({ email: '' }), '9876543210'), { 'login.email': 'staffAccountCreate.error.loginEmailRequired' });
    assert.deepEqual(validateLoginDetails(login({ email: '   ' }), '9876543210'), { 'login.email': 'staffAccountCreate.error.loginEmailRequired' });
  });

  it('BR-297: the login email must look like an address and fit 254 characters', () => {
    assert.deepEqual(validateLoginDetails(login({ email: 'asha@tohfa' }), '9876543210'), { 'login.email': 'staffAccountCreate.error.email' });
    assert.deepEqual(validateLoginDetails(login({ email: 'asha tohfa.in' }), '9876543210'), { 'login.email': 'staffAccountCreate.error.email' });
    const long = `${'a'.repeat(245)}@tohfa.in`;
    assert.equal(long.length, 254);
    assert.deepEqual(validateLoginDetails(login({ email: long }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ email: `a${long}` }), '9876543210'), { 'login.email': 'staffAccountCreate.error.email' });
    assert.deepEqual(validateLoginDetails(login({ email: ' Asha@Tohfa.in ' }), '9876543210'), {});
  });

  it('BR-297: the alternate mobile is optional, accepts 10 digits or E.164, and nothing else', () => {
    assert.deepEqual(validateLoginDetails(login({ altMobile: '' }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ altMobile: '98765-11111' }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ altMobile: '+447700900123' }), '9876543210'), {});
    for (const bad of ['12345', '+0123456789', '98765111112222233', 'abcdefghij']) {
      assert.deepEqual(validateLoginDetails(login({ altMobile: bad }), '9876543210'), { 'login.altMobile': 'staffAccountCreate.error.loginPhone' }, bad);
    }
  });

  it("BR-297: the alternate mobile may not be the account's own mobile, compared after normalising both", () => {
    const same = { 'login.altMobile': 'staffAccountCreate.error.altMobileSame' };
    assert.deepEqual(validateLoginDetails(login({ altMobile: '9876543210' }), '9876543210'), same);
    assert.deepEqual(validateLoginDetails(login({ altMobile: '+919876543210' }), '98765 43210'), same);
    assert.deepEqual(validateLoginDetails(login({ altMobile: '98765-43210' }), '+919876543210'), same);
    assert.deepEqual(validateLoginDetails(login({ altMobile: '9876543210' }), '123'), {});
  });

  it('BR-297: the emergency number is optional, normalised like the mobile, and may equal it', () => {
    assert.deepEqual(validateLoginDetails(login({ emergencyPhone: '' }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ emergencyPhone: '9876543210' }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ emergencyPhone: '12345' }), '9876543210'), { 'login.emergencyPhone': 'staffAccountCreate.error.loginPhone' });
  });

  it('BR-297: an ID number needs an ID type; a type alone is fine', () => {
    assert.deepEqual(validateLoginDetails(login({ idProofNumber: '234567890123' }), '9876543210'), { 'login.idProofType': 'staffAccountCreate.error.idProofTypeNeeded' });
    assert.deepEqual(validateLoginDetails(login({ idProofType: 'PASSPORT' }), '9876543210'), {});
    assert.deepEqual(validateLoginDetails(login({ idProofNumber: ' - - ' }), '9876543210'), {});
  });

  it('BR-297: the ID number is normalised like the server: spaces and hyphens removed, upper-cased', () => {
    assert.equal(normaliseIdProofNumber(' 2345 6789-0123 '), '234567890123');
    assert.equal(normaliseIdProofNumber('abcde-1234 f'), 'ABCDE1234F');
    assert.equal(normaliseIdProofNumber(''), '');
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
        assert.deepEqual(validateLoginDetails(login({ idProofType: type as LoginDetailsForm['idProofType'], idProofNumber: n }), '9876543210'), {}, `${type} ${n}`);
      }
    }
  });

  it('BR-297: a malformed number is refused on the number field with the message for its type', () => {
    for (const [type, numbers] of Object.entries(INVALID)) {
      for (const n of numbers) {
        assert.deepEqual(
          validateLoginDetails(login({ idProofType: type as LoginDetailsForm['idProofType'], idProofNumber: n }), '9876543210'),
          { 'login.idProofNumber': `staffAccountCreate.error.idNumber.${type}` },
          `${type} ${n}`,
        );
      }
    }
  });

  it('BR-297: the number formats are exactly the server patterns', () => {
    assert.deepEqual(
      Object.fromEntries(Object.entries(ADMIN_ID_PROOF_NUMBER_PATTERNS).map(([k, v]) => [k, v.source])),
      {
        AADHAAR: '^[2-9][0-9]{11}$',
        PAN: '^[A-Z]{5}[0-9]{4}[A-Z]$',
        DRIVING_LICENSE: '^[A-Z0-9]{10,20}$',
        VOTER_ID: '^[A-Z]{3}[0-9]{7}$',
        PASSPORT: '^[A-Z][0-9]{7}$',
      },
    );
  });

  it('BR-297: a number valid for one type is refused under another', () => {
    assert.deepEqual(validateLoginDetails(login({ idProofType: 'AADHAAR', idProofNumber: 'ABCDE1234F' }), '9876543210'), {
      'login.idProofNumber': 'staffAccountCreate.error.idNumber.AADHAAR',
    });
    assert.deepEqual(validateLoginDetails(login({ idProofType: 'PASSPORT', idProofNumber: '234567890123' }), '9876543210'), {
      'login.idProofNumber': 'staffAccountCreate.error.idNumber.PASSPORT',
    });
  });

  it('BR-297: every problem is reported at once', () => {
    assert.deepEqual(validateLoginDetails({ email: '', altMobile: '1', idProofType: null, idProofNumber: 'A1234567', emergencyPhone: '2' }, '9876543210'), {
      'login.email': 'staffAccountCreate.error.loginEmailRequired',
      'login.altMobile': 'staffAccountCreate.error.loginPhone',
      'login.idProofType': 'staffAccountCreate.error.idProofTypeNeeded',
      'login.emergencyPhone': 'staffAccountCreate.error.loginPhone',
    });
  });
});

describe('BR-297: login details payload', () => {
  it('BR-297: trims, lower-cases the email and sends phones as E.164', () => {
    assert.deepEqual(buildLoginDetailsPayload(FULL_LOGIN), {
      email: 'asha.devi@tohfa.in',
      altMobile: '+919876511111',
      idProofType: 'PAN',
      idProofNumber: 'ABCDE1234F',
      emergencyContactPhone: '+447700900123',
    });
  });

  it('BR-297: sends the full normalised ID number (the server keeps the last 4), never a name on ID', () => {
    const body = buildLoginDetailsPayload(login({ idProofType: 'AADHAAR', idProofNumber: ' 2345-6789 0123 ' }));
    assert.deepEqual(body, { email: 'asha@tohfa.in', idProofType: 'AADHAAR', idProofNumber: '234567890123' });
    assert.equal(Object.keys(body).includes('idProofName'), false);
    assert.deepEqual(buildLoginDetailsPayload(login({ idProofType: 'PAN' })), { email: 'asha@tohfa.in', idProofType: 'PAN' });
  });

  it('BR-297: omits every empty optional field, never sending an empty string', () => {
    assert.deepEqual(buildLoginDetailsPayload(login()), { email: 'asha@tohfa.in' });
    assert.deepEqual(buildLoginDetailsPayload({ ...emptyLoginDetails(), altMobile: '  ', idProofNumber: ' - ', emergencyPhone: '' }), {});
  });
});

describe('BR-297: the login request the form sends', () => {
  it('BR-297: a Tohfa Admin login sends role, first + last name, mobile and every filled detail, and nothing else', () => {
    assert.deepEqual(buildAccountRequest(loginForm({ role: 'TOHFA_ADMIN', login: FULL_LOGIN }), undefined, '2026-12-09'), {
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
    assert.deepEqual(Object.keys(result.body.body).sort(), [...ADMIN_BODY_KEYS].sort());
    assert.equal(result.body.body.zoneId, ZONE);
  });

  it('BR-297: a Sub Warehouse Admin login sends its warehouse plus the details, to the sub-admin endpoint', () => {
    const result = buildAccountRequest(loginForm({ role: 'SUB_WH_ADMIN', login: FULL_LOGIN }), WH, '2026-12-09');
    if (!result.ok || result.body.kind !== 'subAdmin') throw new Error('expected a sub-admin request');
    assert.deepEqual(Object.keys(result.body.body).sort(), [...SUB_BODY_KEYS].sort());
    assert.equal(result.body.body.fullName, 'Asha Devi');
    assert.equal(result.body.body.warehouseId, WH);
    assert.equal(result.body.body.email, 'asha.devi@tohfa.in');
  });

  it('BR-297: a login name is first + last name', () => {
    const result = buildAccountRequest(loginForm({ role: 'MAIN_WH_ADMIN' }), undefined, '2026-12-09');
    if (!result.ok || result.body.kind !== 'admin') throw new Error('expected an admin request');
    assert.equal(result.body.body.fullName, 'Asha Devi');
  });

  it('BR-297: empty optional details are omitted, and no name-on-ID key is ever sent', () => {
    for (const role of ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN', 'FARMER_ADMIN', 'SUB_WH_ADMIN'] as const) {
      for (const details of [login(), FULL_LOGIN]) {
        const result = buildAccountRequest(loginForm({ role, zoneId: ZONE, login: details }), WH, '2026-12-09');
        if (!result.ok) throw new Error(`expected a request for ${role}`);
        const body = result.body.body as unknown as Record<string, unknown>;
        assert.equal(Object.keys(body).includes('idProofName'), false, role);
        for (const value of Object.values(body)) assert.notEqual(value, '', role);
        if (details === FULL_LOGIN) continue;
        for (const key of ['altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone']) assert.equal(Object.keys(body).includes(key), false, `${role} ${key}`);
      }
    }
  });

  it('BR-297: invalid details stop the request with field errors', () => {
    assert.deepEqual(buildAccountRequest(loginForm({ role: 'TOHFA_ADMIN', login: login({ email: '', altMobile: '9876543210' }) }), undefined, '2026-12-09'), {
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
    assert.deepEqual(buildAccountRequest(loginForm({ role: 'FARMER_ADMIN', login: noEmail }), undefined), { ok: false, errorKey: 'staffAccess.create.error.zone' });
    assert.deepEqual(buildAccountRequest(loginForm({ role: 'SUB_WH_ADMIN', login: noEmail }), undefined), { ok: false, errorKey: 'staff.form.error.warehouse' });
  });

  it('BR-295: the staff record (no application access) never gets the login details; its name is first + last', () => {
    assert.deepEqual(
      buildAccountRequest(loginForm({ access: 'no_login', role: 'WAREHOUSE_STAFF', designation: 'Picker', login: { ...FULL_LOGIN, email: '' } }), WH, '2026-12-09'),
      {
        ok: true,
        body: {
          kind: 'staff',
          body: { fullName: 'Asha Devi', designation: 'Picker', phone: '9876543210', joinedOn: '2026-12-09', warehouseId: WH, status: 'ACTIVE' },
        },
      },
    );
    const withDetails = buildAccountRequest(
      loginForm({ access: 'no_login', role: 'WAREHOUSE_STAFF', designation: 'Picker', details: { ...emptyStaffDetails(), email: 'A@B.in', altPhone: '9876500000' } }),
      WH,
      '2026-12-09',
    );
    if (!withDetails.ok || withDetails.body.kind !== 'staff') throw new Error('expected a staff request');
    assert.equal(withDetails.body.body.email, 'a@b.in');
    assert.equal(withDetails.body.body.altPhone, '9876500000');
    assert.equal(Object.keys(withDetails.body.body).includes('altMobile'), false);
  });
});

describe('BR-297: server errors on the login fields', () => {
  it('BR-297: 409 ADMIN_EMAIL_TAKEN is shown on the login email', () => {
    assert.deepEqual(loginServerFieldErrors('ADMIN_EMAIL_TAKEN', { 'body.email': ['Already in use.'] }), { 'login.email': 'staffAccountCreate.error.emailTaken' });
    assert.deepEqual(loginServerFieldErrors('ADMIN_EMAIL_TAKEN', undefined), { 'login.email': 'staffAccountCreate.error.emailTaken' });
  });

  it('BR-297: 409 CONFLICT at body.mobile is shown on the mobile; another CONFLICT names no field', () => {
    assert.deepEqual(loginServerFieldErrors('CONFLICT', { 'body.mobile': ['Already registered.'] }), { mobile: 'staffAccountCreate.error.mobileTaken' });
    assert.deepEqual(loginServerFieldErrors('CONFLICT', undefined), {});
  });

  it('BR-297: 422 paths land on their login fields', () => {
    assert.deepEqual(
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
      {
        'login.email': 'staffAccountCreate.error.serverInvalid',
        'login.altMobile': 'staffAccountCreate.error.serverInvalid',
        'login.idProofType': 'staffAccountCreate.error.serverInvalid',
        'login.idProofNumber': 'staffAccountCreate.error.serverInvalid',
        'login.emergencyPhone': 'staffAccountCreate.error.serverInvalid',
        zone: 'staffAccountCreate.error.serverInvalid',
        warehouse: 'staffAccountCreate.error.serverInvalid',
        firstName: 'staffAccountCreate.error.serverInvalid',
      },
    );
    assert.equal(loginFieldOfApiPath('body.altPhone'), null);
    assert.equal(loginFieldOfApiPath('body.idProofName'), null);
    assert.deepEqual(loginServerFieldErrors('WAREHOUSE_REQUIRED', undefined), { warehouse: 'staff.form.error.warehouse' });
    assert.deepEqual(loginServerFieldErrors('FORBIDDEN', undefined), {});
  });

  it('BR-297: paths are read for the mode the form sent (body.email is the staff email on a staff record)', () => {
    const errors = { 'body.email': ['bad'], 'body.altPhone': ['bad'], 'body.altMobile': ['bad'] };
    assert.deepEqual(accountServerFieldErrors('login', 'VALIDATION_FAILED', errors), {
      'login.email': 'staffAccountCreate.error.serverInvalid',
      'login.altMobile': 'staffAccountCreate.error.serverInvalid',
    });
    assert.deepEqual(accountServerFieldErrors('no_login', 'VALIDATION_FAILED', errors), {
      email: 'staffAccountCreate.error.serverInvalid',
      altPhone: 'staffAccountCreate.error.serverInvalid',
    });
    assert.deepEqual(accountServerFieldErrors('no_login', 'STAFF_EMPLOYEE_ID_TAKEN', undefined), { employeeId: 'staffAccountCreate.error.employeeIdTaken' });
  });

  it('every login error key has an English string', () => {
    for (const key of [
      'staffAccountCreate.loginEmail',
      'staffAccountCreate.emergencyPhone',
      'staffAccountCreate.emergencyLoginSub',
      'staffAccountCreate.error.loginEmailRequired',
      'staffAccountCreate.error.loginPhone',
      'staffAccountCreate.error.altMobileSame',
      'staffAccountCreate.error.idProofTypeNeeded',
      'staffAccountCreate.idProofNumber',
      'staffAccountCreate.idProofNumberLast4Note',
      'staffAccountCreate.error.emailTaken',
      'staffAccountCreate.error.mobileTaken',
    ]) {
      assert.equal(typeof (STAFF_STRINGS as Record<string, string>)[key], 'string', key);
    }
  });
});
