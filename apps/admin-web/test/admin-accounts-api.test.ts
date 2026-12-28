/**
 * Admin Accounts API layer (features/admin-accounts/admin-accounts.api.ts). Run with
 * `npm run test:unit`.
 *
 * Ported from the Super Admin mobile tests (origin/Dev: apps/mobile/src/roles/admin/tests/
 * api_adminAccountsModule.test.ts and api_subAdmins.test.ts). Mobile mocks its shell `request`;
 * the web's HttpClient calls are thin, so the decisions (path, method, exact body, query) live in
 * pure builders that are pinned here instead. Every web path carries the `/v1` prefix.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADMIN_ACCOUNT_ROLES,
  ADMIN_EMAIL_MAX,
  ADMIN_EMAIL_TAKEN,
  ADMIN_ID_PROOF_LAST4_PATTERN,
  ADMIN_ID_PROOF_NUMBER_INPUT_MAX,
  ADMIN_ID_PROOF_NUMBER_PATTERNS,
  ADMIN_ID_PROOF_TYPES,
  ADMIN_LOGIN_DETAIL_KEYS,
  ADMIN_MOBILE_PATTERN,
  ADMIN_NAME_MAX,
  ERROR_CODES,
  SUB_ADMIN_ERROR_CODES,
  SUB_ADMIN_LIST_MAX_PAGE_SIZE,
  adminAccountPath,
  auditLogQuery,
  copyLoginDetails,
  createAdminAccountPayload,
  createSubAdminPayload,
  disableAccountPath,
  disableAccountPayload,
  listAdminAccountsQuery,
  nationalDigits,
  normaliseIdProofNumber,
  promotionDecisionPath,
  promotionDecisionPayload,
  promotionsQuery,
  rolePath,
  subAdminsQuery,
  subAdminsNextPage,
  toE164,
  zonesPath,
  zonesPayload,
  ADMIN_ACCOUNTS_PATH,
  SUB_ADMINS_PATH,
  AUDIT_LOG_PATH,
  PROMOTIONS_PATH,
  ROLES_PATH,
  AUTH_ME_PATH,
  ADMIN_ZONES_PATH,
} from '../src/app/features/admin-accounts/admin-accounts.api';

const ID = '11111111-1111-4111-8111-111111111111';
const WH = '11111111-1111-4111-8111-111111111111';

describe('api/adminAccounts.ts detail and zones', () => {
  it('GET /admin/accounts/{id} encodes the id', () => {
    assert.equal(adminAccountPath('a b'), '/v1/admin/accounts/a%20b');
  });

  it('BR-113: PUT /admin/accounts/{id}/zones sends exactly the zoneIds list', () => {
    assert.equal(zonesPath(ID), `/v1/admin/accounts/${ID}/zones`);
    assert.deepEqual(zonesPayload(['z1', 'z2']), { zoneIds: ['z1', 'z2'] });
  });

  it('BR-113: refuses an empty or duplicate zone list without calling the server', () => {
    assert.throws(() => zonesPayload([]));
    assert.throws(() => zonesPayload(['z1', 'z1']));
  });

  it('BR-110: disable POSTs to /admin/accounts/{id}/disable, the reason only when given', () => {
    assert.equal(disableAccountPath('a/b'), '/v1/admin/accounts/a%2Fb/disable');
    assert.deepEqual(disableAccountPayload({}), {});
    assert.deepEqual(disableAccountPayload({ reason: 'left' }), { reason: 'left' });
    assert.deepEqual(disableAccountPayload(), {});
  });

  it('list: a blank search is not sent, undefined params are dropped, the rest are strings', () => {
    assert.deepEqual(listAdminAccountsQuery({}), {});
    assert.deepEqual(listAdminAccountsQuery({ q: '   ', limit: 100 }), { limit: '100' });
    assert.deepEqual(listAdminAccountsQuery({ q: ' Meena ', role: 'FARMER_ADMIN', status: 'ACTIVE', cursor: 'c1' }), {
      role: 'FARMER_ADMIN',
      status: 'ACTIVE',
      q: 'Meena',
      cursor: 'c1',
    });
  });
});

describe('api/adminAccounts.ts create', () => {
  it('BR-112: only the documented fields are sent; zoneId and each login detail only when given', () => {
    const extra = { role: 'TOHFA_ADMIN', fullName: 'A', mobile: '+919876543210', status: 'ACTIVE', password: 'x' } as never;
    assert.deepEqual(createAdminAccountPayload(extra), { role: 'TOHFA_ADMIN', fullName: 'A', mobile: '+919876543210' });
    assert.deepEqual(
      createAdminAccountPayload({
        role: 'FARMER_ADMIN',
        fullName: 'A',
        mobile: '+919876543210',
        zoneId: 'z1',
        email: 'a@b.in',
        altMobile: '',
        idProofType: 'PAN',
        idProofNumber: 'ABCDE1234F',
        emergencyContactPhone: undefined,
      }),
      { role: 'FARMER_ADMIN', fullName: 'A', mobile: '+919876543210', zoneId: 'z1', email: 'a@b.in', idProofType: 'PAN', idProofNumber: 'ABCDE1234F' },
    );
  });

  it('BR-297: copyLoginDetails copies present keys in the documented order, never undefined or empty', () => {
    const out: Record<string, string> = {};
    copyLoginDetails({ emergencyContactPhone: '+919876500002', email: '', altMobile: '+919876500001' }, out);
    assert.deepEqual(Object.keys(out), ['altMobile', 'emergencyContactPhone']);
    assert.deepEqual([...ADMIN_LOGIN_DETAIL_KEYS], ['email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone']);
  });

  it('BR-297: the ID number is normalised the way the server does and checked per type', () => {
    assert.equal(normaliseIdProofNumber(' abcde-1234 f '), 'ABCDE1234F');
    assert.ok(ADMIN_ID_PROOF_NUMBER_PATTERNS.PAN.test('ABCDE1234F'));
    assert.ok(ADMIN_ID_PROOF_NUMBER_PATTERNS.AADHAAR.test('234567890123'));
    assert.ok(!ADMIN_ID_PROOF_NUMBER_PATTERNS.AADHAAR.test('123456789012'));
    assert.ok(ADMIN_ID_PROOF_NUMBER_PATTERNS.VOTER_ID.test('ABC1234567'));
    assert.ok(ADMIN_ID_PROOF_NUMBER_PATTERNS.PASSPORT.test('A1234567'));
    assert.ok(ADMIN_ID_PROOF_NUMBER_PATTERNS.DRIVING_LICENSE.test('TN0120201234567'));
    assert.ok(ADMIN_ID_PROOF_LAST4_PATTERN.test('234F'));
    assert.ok(!ADMIN_ID_PROOF_LAST4_PATTERN.test('23'));
    assert.deepEqual([...ADMIN_ID_PROOF_TYPES], ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT']);
  });

  it('API limits and codes are the contract values', () => {
    assert.equal(ADMIN_NAME_MAX, 120);
    assert.equal(ADMIN_EMAIL_MAX, 254);
    assert.equal(ADMIN_ID_PROOF_NUMBER_INPUT_MAX, 24);
    assert.equal(ADMIN_EMAIL_TAKEN, 'ADMIN_EMAIL_TAKEN');
    assert.ok(ERROR_CODES.includes('CONFLICT'));
    assert.ok(ERROR_CODES.includes(ADMIN_EMAIL_TAKEN));
    assert.deepEqual([...ADMIN_ACCOUNT_ROLES], ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN']);
    assert.ok(ADMIN_MOBILE_PATTERN.test('+919876543210'));
    assert.ok(!ADMIN_MOBILE_PATTERN.test('9876543210'));
  });

  it('a typed or pasted Indian mobile becomes +91 E.164; anything else is null', () => {
    assert.equal(nationalDigits('+91 98765 43210'), '9876543210');
    assert.equal(nationalDigits('98765 43210'), '9876543210');
    assert.equal(toE164('98765 43210'), '+919876543210');
    assert.equal(toE164('+91 98765 43210'), '+919876543210');
    assert.equal(toE164('12345'), null);
  });
});

describe('api/promotions.ts decisions', () => {
  it('BR-114: approve POSTs to /admin/promotions/{id}/approve with no note by default', () => {
    assert.equal(promotionDecisionPath(ID, 'approve'), `/v1/admin/promotions/${ID}/approve`);
    assert.deepEqual(promotionDecisionPayload({}), {});
    assert.deepEqual(promotionDecisionPayload(), {});
  });

  it('BR-117: reject POSTs the trimmed note only when one is given', () => {
    assert.equal(promotionDecisionPath(ID, 'reject'), `/v1/admin/promotions/${ID}/reject`);
    assert.deepEqual(promotionDecisionPayload({ note: '  not needed  ' }), { note: 'not needed' });
    assert.deepEqual(promotionDecisionPayload({ note: '   ' }), {});
  });

  it('list query sends only the given params', () => {
    assert.deepEqual(promotionsQuery({ status: 'PENDING', limit: 100 }), { status: 'PENDING', limit: '100' });
    assert.deepEqual(promotionsQuery({ status: 'PENDING', cursor: 'c2' }), { status: 'PENDING', cursor: 'c2' });
  });
});

describe('roles/admin/api/subAdmins.ts', () => {
  it('BR-81: GET /admin/sub-warehouse-admins sends warehouseId, page and pageSize', () => {
    assert.equal(SUB_ADMINS_PATH, '/v1/admin/sub-warehouse-admins');
    assert.deepEqual(subAdminsQuery({ warehouseId: WH, page: 2, pageSize: 10 }), { warehouseId: WH, page: '2', pageSize: '10' });
  });

  it('sends no query string for no params', () => {
    assert.deepEqual(subAdminsQuery(), {});
  });

  it('listAllSubAdmins follows total across pages at the max page size, and stops on an empty page', () => {
    assert.equal(SUB_ADMIN_LIST_MAX_PAGE_SIZE, 100);
    assert.equal(subAdminsNextPage({ page: 1, itemsLength: 1, collected: 1, total: 2 }), 2);
    assert.equal(subAdminsNextPage({ page: 2, itemsLength: 1, collected: 2, total: 2 }), null);
    assert.equal(subAdminsNextPage({ page: 1, itemsLength: 0, collected: 0, total: 5 }), null);
  });

  it('BR-25: POST sends exactly fullName, mobile and warehouseId (+ present login details)', () => {
    const extra = { fullName: 'Arun', mobile: '+919876543210', warehouseId: WH, role: 'MAIN_WH_ADMIN' } as never;
    assert.deepEqual(createSubAdminPayload(extra), { fullName: 'Arun', mobile: '+919876543210', warehouseId: WH });
    assert.deepEqual(createSubAdminPayload({ fullName: 'Arun', mobile: '+919876543210', warehouseId: WH, email: 'a@b.in', idProofNumber: '' }), {
      fullName: 'Arun',
      mobile: '+919876543210',
      warehouseId: WH,
      email: 'a@b.in',
    });
  });

  it('documents WAREHOUSE_REQUIRED and CONFLICT among its error codes', () => {
    assert.ok(SUB_ADMIN_ERROR_CODES.includes('WAREHOUSE_REQUIRED'));
    assert.ok(SUB_ADMIN_ERROR_CODES.includes('CONFLICT'));
  });
});

describe('the other reads this module makes', () => {
  it('every path carries /v1 and matches docs/openapi.yaml', () => {
    assert.equal(ADMIN_ACCOUNTS_PATH, '/v1/admin/accounts');
    assert.equal(AUDIT_LOG_PATH, '/v1/admin/audit-log');
    assert.equal(PROMOTIONS_PATH, '/v1/admin/promotions');
    assert.equal(ROLES_PATH, '/v1/roles');
    assert.equal(rolePath('SUB_WH_ADMIN'), '/v1/roles/SUB_WH_ADMIN');
    assert.equal(AUTH_ME_PATH, '/v1/auth/me');
    assert.equal(ADMIN_ZONES_PATH, '/v1/admin/zones');
  });

  it('BR-35: the audit-log query sends actorId only when filtered to one admin', () => {
    assert.deepEqual(auditLogQuery({ limit: 100 }), { limit: '100' });
    assert.deepEqual(auditLogQuery({ limit: 100, actorId: 'u-9' }), { actorId: 'u-9', limit: '100' });
  });
});
