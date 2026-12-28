/**
 * Port of the Super Admin mobile tests/staffAccess_mappers.test.ts (origin/Dev), create-account
 * parts: the creatable login roles, the Application Role options and the request the Create account
 * form sends (BR-28, BR-81, BR-83, BR-112). The Roles / Assign Access / Correction parts belong to
 * the roles and attendance views and are tested there. Grants are read from the real docs/rbac.json.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  APPLICATION_ROLE_LABEL,
  applicationRoleSelectable,
  buildAccountRequest,
  canCreateAdminLogin,
  creatableLoginRoles,
  emptyAccountForm,
  fullNameOf,
  toE164,
  type AccountForm,
} from '../src/app/features/workforce/workforce-staff-account.logic';
import { emptyLoginDetails } from '../src/app/features/workforce/workforce-staff-login.logic';
import { STAFF_STRINGS } from '../src/app/features/workforce/workforce-staff.strings';
import { ACCOUNT_CREATE_CODES, STAFF_CODES, canOpenWorkforceView } from '../src/app/features/workforce/workforce.logic';

const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const canOf = (role: string) => {
  const codes = new Set(rbac.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));
  return (code: string) => codes.has(code);
};
const saCan = canOf('SUPER_ADMIN');
const tohfaCan = canOf('TOHFA_ADMIN');
const mainCan = canOf('MAIN_WH_ADMIN');
const subCan = canOf('SUB_WH_ADMIN');
const WH = '11111111-1111-4111-8111-111111111111';

/** A login's required email (BR-297), typed with capitals: it is sent lower-cased. */
const LOGIN = { ...emptyLoginDetails(), email: 'Meena@Tohfa.in' };

function form(over: Partial<AccountForm> = {}): AccountForm {
  return { ...emptyAccountForm('2026-11-11'), firstName: 'Meena', lastName: 'V', mobile: '9876500001', ...over };
}

describe('codes and routes', () => {
  it('every account create code and the role view code exist in docs/rbac.json', () => {
    for (const code of [...Object.values(ACCOUNT_CREATE_CODES), STAFF_CODES.roleView]) {
      assert.equal(rbac.permissions.some((p) => p.code === code), true, code);
    }
  });

  it('BR-28: Create account opens for SA, Tohfa and Main, not for Sub', () => {
    assert.equal(canOpenWorkforceView('create', saCan), true);
    assert.equal(canOpenWorkforceView('create', tohfaCan), true);
    assert.equal(canOpenWorkforceView('create', mainCan), true);
    assert.equal(canOpenWorkforceView('create', subCan), false);
  });

  it('every application role has an English label', () => {
    for (const key of Object.values(APPLICATION_ROLE_LABEL)) assert.ok(key in STAFF_STRINGS, key);
  });
});

describe('BR-28 creatable roles', () => {
  it('Super Admin may create every login role', () => {
    assert.deepEqual(creatableLoginRoles(saCan), ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN']);
    assert.equal(canCreateAdminLogin(saCan), true);
  });

  it('Main may create only a Sub login, so Add Staff keeps the plain form', () => {
    assert.deepEqual(creatableLoginRoles(mainCan), ['SUB_WH_ADMIN']);
    assert.equal(canCreateAdminLogin(mainCan), false);
  });

  it('a login role is selectable only with a login and its code; Warehouse Staff only without; Driver never', () => {
    assert.equal(applicationRoleSelectable('SUPER_ADMIN', 'login', saCan), true);
    assert.equal(applicationRoleSelectable('SUPER_ADMIN', 'login', tohfaCan), false);
    assert.equal(applicationRoleSelectable('SUPER_ADMIN', 'no_login', saCan), false);
    assert.equal(applicationRoleSelectable('WAREHOUSE_STAFF', 'no_login', mainCan), true);
    assert.equal(applicationRoleSelectable('WAREHOUSE_STAFF', 'login', mainCan), false);
    assert.equal(applicationRoleSelectable('DRIVER', 'no_login', saCan), false);
    assert.equal(applicationRoleSelectable('DRIVER', 'login', saCan), false);
  });
});

describe('BR-112 account request', () => {
  it('joins the name parts and adds the India prefix to a 10-digit mobile', () => {
    assert.equal(fullNameOf({ firstName: ' Meena ', lastName: 'V' }), 'Meena V');
    assert.equal(toE164('98765 00001'), '+919876500001');
    assert.equal(toE164('+447700900123'), '+447700900123');
    assert.equal(toE164('12345'), null);
  });

  it('a Main Warehouse Admin login goes to POST /admin/accounts with role, name, mobile and login email only', () => {
    assert.deepEqual(buildAccountRequest(form({ role: 'MAIN_WH_ADMIN', login: LOGIN }), WH), {
      ok: true,
      body: { kind: 'admin', body: { role: 'MAIN_WH_ADMIN', fullName: 'Meena V', mobile: '+919876500001', email: 'meena@tohfa.in' } },
    });
  });

  it('BR-81: a Sub login goes to the sub-admin endpoint and needs a warehouse', () => {
    assert.deepEqual(buildAccountRequest(form({ role: 'SUB_WH_ADMIN', login: LOGIN }), undefined), { ok: false, errorKey: 'staff.form.error.warehouse' });
    assert.deepEqual(buildAccountRequest(form({ role: 'SUB_WH_ADMIN', login: LOGIN }), WH), {
      ok: true,
      body: { kind: 'subAdmin', body: { fullName: 'Meena V', mobile: '+919876500001', warehouseId: WH, email: 'meena@tohfa.in' } },
    });
  });

  it('a Farmer Admin without a zone is refused client-side', () => {
    assert.deepEqual(buildAccountRequest(form({ role: 'FARMER_ADMIN' }), WH), { ok: false, errorKey: 'staffAccess.create.error.zone' });
  });

  it('BR-83: a record without a login goes to POST /admin/warehouse-staff with its designation', () => {
    assert.deepEqual(buildAccountRequest(form({ access: 'no_login', role: 'WAREHOUSE_STAFF', designation: 'Loader' }), WH), {
      ok: true,
      body: {
        kind: 'staff',
        body: { fullName: 'Meena V', designation: 'Loader', phone: '9876500001', joinedOn: '2026-11-11', warehouseId: WH, status: 'ACTIVE' },
      },
    });
  });

  it('refuses a missing first name, last name or role', () => {
    const errorKeyOf = (r: ReturnType<typeof buildAccountRequest>) => (r.ok ? null : r.errorKey);
    assert.equal(errorKeyOf(buildAccountRequest(form({ firstName: ' ' }), WH)), 'staffAccess.create.error.firstName');
    assert.equal(errorKeyOf(buildAccountRequest(form({ lastName: '' }), WH)), 'staffAccess.create.error.lastName');
    assert.equal(errorKeyOf(buildAccountRequest(form(), WH)), 'staffAccess.create.error.role');
  });
});
