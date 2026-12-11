/**
 * BR-253: the extra details of an admin LOGIN account (login email, alternate mobile, ID proof type
 * and ID proof NUMBER, one emergency contact number) on both create paths, POST /admin/accounts and
 * POST /admin/sub-warehouse-admins, and in the detail read GET /admin/accounts/{id}.
 * The ID number is accepted in full, validated by type, and only its LAST 4 characters are kept
 * (as BR-33 / BR-53): it never reaches the repo, the database, an audit row or a response.
 *
 *  BR-253a  both strict create bodies accept the five fields (email trimmed + lower-cased, the ID
 *           number normalised, null accepted) and refuse malformed ones, blanks, unknown ID types, a
 *           name on the ID and a client-sent last 4
 *  BR-253b  an alternate mobile equal to the account mobile, an ID number without its type, or an ID
 *           number of the wrong shape for its type is 422 on the field before any write
 *  BR-253h  the ID number rules per type (normalising, valid and invalid shapes)
 *  BR-253c  the email unique violation is 409 `ADMIN_EMAIL_TAKEN` on `body.email`; the mobile one
 *           stays 409 `CONFLICT` (mocked repo)
 *  BR-253d  the details reach the repo inside the create transaction with the ID number as its last
 *           4 only, the response echoes them (last 4 only), the audit row names the fields and
 *           carries no value; nothing is written when none is sent
 *  BR-253e  PostgreSQL: both paths store the email lower-cased on users and the rest on
 *           admin_profiles; the detail read returns them; a taken email (other case) is 409 and
 *           leaves nothing; a soft-deleted holder does not block it
 *  BR-253f  the database rejects a malformed alt mobile / emergency phone, an unknown ID type, a
 *           last 4 that is not 4 upper-case letters or digits, and a last 4 without its type; the
 *           name-on-ID column is gone
 *  BR-253g  through the real router: 201 with every detail, the detail GET returns them, list rows
 *           gain no new field, a bad PAN, a name on the ID and an alt mobile equal to the mobile are
 *           422, the full ID number is never answered, a taken
 *           email is 409 problem+json
 */
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { resolveScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import { randomMobile, requireDatabaseTables } from '../../test/dbFixtures.js';
import { aRole, anActor, aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { createSubAdminBody } from '../warehouse-ops/sub-admins.schema.js';
import { createSubAdminsService } from '../warehouse-ops/sub-admins.service.js';
import { subAdminsRepo, type SubAdminsRepo } from '../warehouse-ops/sub-admins.repo.js';
import { inRolledBackTx, loadWarehouseIds, startHttpHarness, type HttpHarness } from '../warehouse-ops/testkit.js';
import { adminAccountsRepo, type AdminAccountsRepo } from './admin-accounts.repo.js';
import { adminAccountCreated, adminAccountDetail, createAdminAccountBody, CREATE_PERMISSION_BY_ROLE } from './admin-accounts.schema.js';
import { createAdminAccountsService } from './admin-accounts.service.js';
import {
  adminLoginDetailsRepo,
  idProofNumberValid,
  normaliseIdProofNumber,
  type AdminLoginDetails,
  type AdminLoginDetailsRepo,
} from './admin-login-details.js';

const NEW_USER = '50000000-0000-4000-8000-000000000253';
const MOBILE = '+919899970101';

const FULL = {
  email: '  Asha.K@Example.IN ',
  altMobile: '+919899970102',
  idProofType: 'PAN',
  idProofNumber: ' abcde 1234-f ',
  emergencyContactPhone: '+919899970103',
} as const;
const STORED: AdminLoginDetails = {
  email: 'asha.k@example.in',
  altMobile: '+919899970102',
  idProofType: 'PAN',
  idProofNumberLast4: '234F',
  emergencyContactPhone: '+919899970103',
};
/** The full number of FULL after normalising: it must never be stored, logged or answered. */
const FULL_NUMBER = 'ABCDE1234F';
const NONE: AdminLoginDetails = { email: null, altMobile: null, idProofType: null, idProofNumberLast4: null, emergencyContactPhone: null };
/** The stored / answered detail names (and the audit changedFields). */
const DETAIL_NAMES = ['email', 'altMobile', 'idProofType', 'idProofNumberLast4', 'emergencyContactPhone'];
/** The request detail names. */
const INPUT_NAMES = ['email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'];

const adminBody = (extra: Record<string, unknown> = {}) => ({ role: 'TOHFA_ADMIN', fullName: 'Asha K', mobile: MOBILE, ...extra });
const subBody = (extra: Record<string, unknown> = {}) => ({ fullName: 'Asha K', mobile: MOBILE, warehouseId: IDS.warehouseOoty, ...extra });

async function caught(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

const emailTaken = () => Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_users_email_live' });

/** Records every save; optionally throws the given error. */
function fakeLoginDetails(throwOnSave?: Error): { repo: AdminLoginDetailsRepo; saved: Array<{ userId: string; details: AdminLoginDetails }> } {
  const saved: Array<{ userId: string; details: AdminLoginDetails }> = [];
  return {
    saved,
    repo: {
      async save(_db, userId, details) {
        if (throwOnSave !== undefined) throw throwOnSave;
        saved.push({ userId, details });
      },
    },
  };
}

interface RecordedQuery {
  sql: string;
  params: unknown[];
}
const auditInserts = (log: RecordedQuery[]) => log.filter((q) => /INSERT INTO audit_log/.test(q.sql));
const recordingTx = (log: RecordedQuery[]): Executor =>
  ({
    async query(sql: string, params: unknown[] = []) {
      log.push({ sql, params });
      return { rows: [{ id: newId() }], rowCount: 1 } as never;
    },
  }) as Executor;

// ---------------------------------------------------------------------------
// 1. Request schemas
// ---------------------------------------------------------------------------
describe('admin login details: request schemas (BR-253a)', () => {
  const schemas = [
    ['POST /admin/accounts', createAdminAccountBody, adminBody],
    ['POST /admin/sub-warehouse-admins', createSubAdminBody, subBody],
  ] as const;

  for (const [name, schema, base] of schemas) {
    it(`BR-253a: ${name} accepts every detail, trims, lower-cases the email and accepts null`, () => {
      const parsed = schema.parse(base(FULL)) as Record<string, unknown>;
      expect(parsed).toMatchObject({
        email: STORED.email,
        altMobile: STORED.altMobile,
        idProofType: 'PAN',
        idProofNumber: FULL_NUMBER,
        emergencyContactPhone: STORED.emergencyContactPhone,
      });
      for (const type of ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT']) {
        expect(schema.safeParse(base({ idProofType: type })).success, type).toBe(true);
      }
      const nulls = schema.parse(base(Object.fromEntries(INPUT_NAMES.map((k) => [k, null])))) as Record<string, unknown>;
      for (const key of INPUT_NAMES) expect(nulls[key], key).toBeNull();
      // Omitted is fine too: every existing caller sends none of them.
      expect(schema.safeParse(base()).success).toBe(true);
    });

    it(`BR-253a: ${name} refuses malformed, blank and over-long details, unknown ID types, a name on the ID and a client-sent last 4`, () => {
      for (const bad of [
        { email: '' },
        { email: '   ' },
        { email: 'not-an-email' },
        { email: `${'a'.repeat(250)}@x.in` },
        { altMobile: '9899970102' },
        { altMobile: '+91 98999 70102' },
        { altMobile: '' },
        { emergencyContactPhone: '09899970103' },
        { emergencyContactPhone: '' },
        { idProofType: 'RATION_CARD' },
        { idProofType: 'pan' },
        { idProofType: 'PAN', idProofNumber: '' },
        { idProofType: 'PAN', idProofNumber: ' - - ' },
        { idProofType: 'PAN', idProofNumber: 'ABCDE.1234F' },
        { idProofType: 'DRIVING_LICENSE', idProofNumber: 'A'.repeat(41) },
        { idProofType: 'PAN', idProofNumber: 12345 },
        { idProofName: 'Asha K' },
        { idProofType: 'PAN', idProofNumberLast4: '234F' },
        { aadhaarLast4: '1234' },
        { emergencyContact: { phone: '+919899970103' } },
        { emergencyContactName: 'Ravi' },
        { middleName: 'K' },
      ]) {
        expect(schema.safeParse(base(bad)).success, JSON.stringify(bad)).toBe(false);
      }
    });
  }

  it('BR-253a: the create responses and the detail carry the five details (nullable)', () => {
    const created = { userId: NEW_USER, adminCode: 'ADM-007', fullName: 'A', role: 'TOHFA_ADMIN', status: 'ACTIVE', zoneIds: [], assignedAt: '2026-12-09T10:00:00.000Z' };
    expect(adminAccountCreated.safeParse({ ...created, ...STORED }).success).toBe(true);
    expect(adminAccountCreated.safeParse({ ...created, ...NONE }).success).toBe(true);
    expect(adminAccountCreated.safeParse(created).success).toBe(false);
    const detail = {
      id: NEW_USER, fullName: 'A', adminCode: 'ADM-007', roleCode: 'TOHFA_ADMIN', roles: ['TOHFA_ADMIN'], status: 'ACTIVE', zones: [],
      createdAt: '2026-12-09T10:00:00.000Z', disabledAt: null, disabledBy: null, disabledReason: null,
    };
    expect(adminAccountDetail.safeParse({ ...detail, ...STORED }).success).toBe(true);
    expect(adminAccountDetail.safeParse(detail).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 1b. The ID number rules (pure)
// ---------------------------------------------------------------------------
describe('admin login details: ID proof number rules (BR-253h)', () => {
  it('BR-253h: the number is normalised by removing spaces and hyphens and upper-casing', () => {
    expect(normaliseIdProofNumber(' abcde 1234-f ')).toBe('ABCDE1234F');
    expect(normaliseIdProofNumber('2345-6789 0123')).toBe('234567890123');
  });

  it('BR-253h: each type accepts exactly its own shape', () => {
    const valid: Array<[string, string]> = [
      ['AADHAAR', '234567890123'],
      ['AADHAAR', '999999999999'],
      ['PAN', 'ABCDE1234F'],
      ['DRIVING_LICENSE', 'TN0120200012345'],
      ['DRIVING_LICENSE', 'A1B2C3D4E5'],
      ['DRIVING_LICENSE', 'A'.repeat(20)],
      ['VOTER_ID', 'ABC1234567'],
      ['PASSPORT', 'Z1234567'],
    ];
    const invalid: Array<[string, string]> = [
      ['AADHAAR', '034567890123'],
      ['AADHAAR', '134567890123'],
      ['AADHAAR', '23456789012'],
      ['AADHAAR', '2345678901234'],
      ['AADHAAR', '23456789012A'],
      ['PAN', 'ABCD1234F'],
      ['PAN', 'ABCDE12345'],
      ['PAN', '1BCDE1234F'],
      ['DRIVING_LICENSE', 'A'.repeat(9)],
      ['DRIVING_LICENSE', 'A'.repeat(21)],
      ['VOTER_ID', 'AB12345678'],
      ['VOTER_ID', 'ABC123456'],
      ['PASSPORT', 'AB123456'],
      ['PASSPORT', 'Z123456'],
      ['PASSPORT', 'Z12345678'],
    ];
    for (const [type, number] of valid) expect(idProofNumberValid(type as never, number), `${type} ${number}`).toBe(true);
    for (const [type, number] of invalid) expect(idProofNumberValid(type as never, number), `${type} ${number}`).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Services against fake repos
// ---------------------------------------------------------------------------
const superActor = anActor({ userId: IDS.userSuperAdmin, roles: [aRole(RoleCode.SUPER_ADMIN)] });
const gateScope = (): ResolvedScope => resolveScope(superActor, CREATE_PERMISSION_BY_ROLE.TOHFA_ADMIN)!;

function fakeAdminRepo(events: string[], opts: { mobileTaken?: boolean } = {}): AdminAccountsRepo {
  const unexpected = async (): Promise<never> => {
    throw new Error('unexpected repo call');
  };
  return {
    findAdminForUpdate: unexpected,
    countOtherActiveSuperAdmins: unexpected,
    markDisabled: unexpected,
    revokeSessions: unexpected,
    revokeRefreshTokens: unexpected,
    async findZone() {
      events.push('findZone');
      return { isActive: true };
    },
    async insertAdminUser() {
      events.push('insertUser');
      if (opts.mobileTaken === true) throw Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_users_mobile_live' });
      return NEW_USER;
    },
    async insertAdminProfile() {
      events.push('insertProfile');
      return 'ADM-007';
    },
    async insertRoleAssignment() {
      events.push('insertAssignment');
      return new Date('2026-12-09T10:00:00Z');
    },
    findFarmerAdminForUpdate: unexpected,
    findZones: unexpected,
    endZoneAssignments: unexpected,
    listAdminAccounts: unexpected,
    getAdminAccountById: unexpected,
  };
}

function fakeSubRepo(events: string[], opts: { mobileTaken?: boolean } = {}): SubAdminsRepo {
  return {
    async lockWarehouse() {
      events.push('lockWarehouse');
      return { isActive: true };
    },
    async maxPerWarehouse() {
      return 5;
    },
    async countLive() {
      return 0;
    },
    async insertUser() {
      events.push('insertUser');
      if (opts.mobileTaken === true) throw Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_users_mobile_live' });
      return NEW_USER;
    },
    async insertProfile() {
      events.push('insertProfile');
      return 'SWA-007';
    },
    async insertAssignment() {
      events.push('insertAssignment');
      return new Date('2026-12-09T10:00:00Z');
    },
    async list() {
      throw new Error('unexpected');
    },
  } as unknown as SubAdminsRepo;
}

const subScope = () => aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.sub_wh_admin.create', userId: IDS.userSuperAdmin });

/** One runner per create path, so every service rule is asserted on both. */
const paths = [
  {
    name: 'POST /admin/accounts',
    run(extra: Record<string, unknown>, login: AdminLoginDetailsRepo, opts: { mobileTaken?: boolean } = {}) {
      const events: string[] = [];
      const log: RecordedQuery[] = [];
      const service = createAdminAccountsService({
        repo: fakeAdminRepo(events, opts),
        loginDetailsRepo: login,
        transaction: async (fn) => fn(recordingTx(log)),
        invalidateAccessTokens: async () => undefined,
      });
      const promise = service.create(gateScope(), gateScope(), createAdminAccountBody.parse(adminBody(extra))) as Promise<Record<string, unknown>>;
      return { promise, events, log };
    },
  },
  {
    name: 'POST /admin/sub-warehouse-admins',
    run(extra: Record<string, unknown>, login: AdminLoginDetailsRepo, opts: { mobileTaken?: boolean } = {}) {
      const events: string[] = [];
      const log: RecordedQuery[] = [];
      const tx = recordingTx(log);
      const service = createSubAdminsService({ repo: fakeSubRepo(events, opts), loginDetailsRepo: login, db: tx, runTx: async (fn) => fn(tx) });
      const promise = service.create(subScope(), createSubAdminBody.parse(subBody(extra))) as unknown as Promise<Record<string, unknown>>;
      return { promise, events, log };
    },
  },
];

describe('admin login details: services (BR-253b, BR-253c, BR-253d)', () => {
  for (const path of paths) {
    it(`BR-253b: ${path.name}: an alternate mobile equal to the account mobile is 422 on body.altMobile before any write`, async () => {
      const login = fakeLoginDetails();
      const { promise, events, log } = path.run({ altMobile: MOBILE }, login.repo);
      const error = await caught(promise);
      expect(error.status).toBe(422);
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(error.errors ?? {})).toEqual(['body.altMobile']);
      expect(events).toEqual([]);
      expect(login.saved).toEqual([]);
      expect(auditInserts(log)).toEqual([]);
    });

    it(`BR-253b: ${path.name}: an ID number without its type is 422 on body.idProofType before any write; a type alone is fine`, async () => {
      const login = fakeLoginDetails();
      const { promise, events } = path.run({ idProofNumber: FULL_NUMBER }, login.repo);
      const error = await caught(promise);
      expect(error.status).toBe(422);
      expect(Object.keys(error.errors ?? {})).toEqual(['body.idProofType']);
      expect(events).toEqual([]);
      expect(login.saved).toEqual([]);

      const typeOnly = path.run({ idProofType: 'PASSPORT' }, login.repo);
      expect(await typeOnly.promise).toMatchObject({ idProofType: 'PASSPORT', idProofNumberLast4: null });
    });

    it(`BR-253b: ${path.name}: an ID number of the wrong shape for its type is 422 on body.idProofNumber, never echoing it`, async () => {
      for (const [type, number] of [
        ['AADHAAR', '123412341234'],
        ['PAN', 'ABCD1234F'],
        ['DRIVING_LICENSE', 'TN0120'],
        ['VOTER_ID', 'AB12345678'],
        ['PASSPORT', 'AB123456'],
        ['AADHAAR', 'ABCDE1234F'],
      ]) {
        const login = fakeLoginDetails();
        const { promise, events } = path.run({ idProofType: type, idProofNumber: number }, login.repo);
        const error = await caught(promise);
        expect(error.status, `${type} ${number}`).toBe(422);
        expect(Object.keys(error.errors ?? {})).toEqual(['body.idProofNumber']);
        expect(JSON.stringify({ detail: error.detail, errors: error.errors })).not.toContain(number);
        expect(events).toEqual([]);
        expect(login.saved).toEqual([]);
      }
    });

    it(`BR-253c: ${path.name}: a taken email is 409 ADMIN_EMAIL_TAKEN on body.email, never echoing it; a taken mobile stays CONFLICT`, async () => {
      const taken = path.run(FULL, fakeLoginDetails(emailTaken()).repo);
      const error = await caught(taken.promise);
      expect(error.status).toBe(409);
      expect(error.code).toBe('ADMIN_EMAIL_TAKEN');
      expect(Object.keys(error.errors ?? {})).toEqual(['body.email']);
      expect(JSON.stringify({ detail: error.detail, errors: error.errors })).not.toContain('example.in');
      expect(auditInserts(taken.log)).toEqual([]);

      const mobile = path.run(FULL, fakeLoginDetails().repo, { mobileTaken: true });
      const mobileError = await caught(mobile.promise);
      expect(mobileError.code).toBe('CONFLICT');
      expect(Object.keys(mobileError.errors ?? {})).toEqual(['body.mobile']);
    });

    it(`BR-253c: ${path.name}: any other database error is not relabelled`, async () => {
      const other = Object.assign(new Error('boom'), { code: '23514', constraint: 'admin_profiles_alt_mobile_check' });
      const { promise } = path.run(FULL, fakeLoginDetails(other).repo);
      expect(await promise.then(() => null, (e: unknown) => e)).toBe(other);
    });

    it(`BR-253d: ${path.name}: the details are saved after the profile with the ID number as its last 4 only, echoed, and audited by NAME only`, async () => {
      const login = fakeLoginDetails();
      const { promise, events, log } = path.run(FULL, login.repo);
      const created = await promise;
      expect(login.saved).toEqual([{ userId: NEW_USER, details: STORED }]);
      expect(JSON.stringify(login.saved)).not.toContain(FULL_NUMBER);
      expect(JSON.stringify(created)).not.toContain(FULL_NUMBER);
      expect(created).not.toHaveProperty('idProofNumber');
      expect(JSON.stringify(log)).not.toContain(FULL_NUMBER);
      expect(events.indexOf('insertProfile')).toBeGreaterThanOrEqual(0);
      for (const key of DETAIL_NAMES) expect(created[key], key).toBe(STORED[key as keyof AdminLoginDetails]);
      const audits = auditInserts(log);
      expect(audits).toHaveLength(1);
      const params = JSON.stringify(audits[0]!.params);
      for (const value of Object.values(STORED)) expect(params).not.toContain(String(value));
      expect(params).not.toContain(MOBILE);
      expect(audits[0]!.params).toContainEqual(DETAIL_NAMES);
    });

    it(`BR-253d: ${path.name}: no detail sent -> nothing saved, the response carries nulls`, async () => {
      const login = fakeLoginDetails();
      const { promise } = path.run({}, login.repo);
      const created = await promise;
      expect(login.saved).toEqual([]);
      for (const key of DETAIL_NAMES) expect(created[key], key).toBeNull();
    });
  }
});

// ---------------------------------------------------------------------------
// 3. PostgreSQL (rolled back)
// ---------------------------------------------------------------------------
describeIfDatabase('admin login details (PostgreSQL, rolled back)', () => {
  let ready = false;
  let warehouseId: string;

  beforeAll(async () => {
    ready = await requireDatabaseTables('users', 'admin_profiles', 'user_roles', 'audit_log');
    if (ready) {
      const { pool } = await import('../../db/pool.js');
      warehouseId = (await loadWarehouseIds(pool)).ooty;
    }
  });

  const dbTest = (name: string, fn: () => Promise<void>) =>
    it(name, async (context) => {
      if (!ready) context.skip();
      await fn();
    });

  const uniqueEmail = () => `br253.${newId().slice(0, 8)}@Example.IN`;

  async function aSuperAdmin(tx: Executor): Promise<string> {
    const id = newId();
    await tx.query(`INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'Creator', 'ADMIN', 'ACTIVE')`, [id, randomMobile()]);
    await tx.query(`INSERT INTO user_roles (user_id, role_id, valid_from) SELECT $1, r.id, now() - interval '1 day' FROM roles r WHERE r.code = 'SUPER_ADMIN'`, [id]);
    return id;
  }

  const adminService = (tx: Executor) =>
    createAdminAccountsService({ repo: adminAccountsRepo, loginDetailsRepo: adminLoginDetailsRepo, transaction: async (fn) => fn(tx), invalidateAccessTokens: async () => undefined, db: tx });
  const subService = (tx: Executor) => createSubAdminsService({ repo: subAdminsRepo, loginDetailsRepo: adminLoginDetailsRepo, db: tx, runTx: async (fn) => fn(tx) });
  const scopesFor = (userId: string) => {
    const actor = anActor({ userId, roles: [aRole(RoleCode.SUPER_ADMIN)] });
    return resolveScope(actor, CREATE_PERMISSION_BY_ROLE.TOHFA_ADMIN)!;
  };

  dbTest('BR-253e: POST /admin/accounts stores the email lower-cased on users, the rest on admin_profiles; the detail read returns them; the audit row names fields only', async () => {
    await inRolledBackTx(async (tx) => {
      const actor = await aSuperAdmin(tx);
      const email = uniqueEmail();
      const mobile = randomMobile();
      const altMobile = randomMobile();
      const created = await adminService(tx).create(
        scopesFor(actor),
        scopesFor(actor),
        createAdminAccountBody.parse({ role: 'TOHFA_ADMIN', fullName: 'Asha K', mobile, email, altMobile, idProofType: 'VOTER_ID', idProofNumber: 'abc-123 4567', emergencyContactPhone: '+919899970103' }),
      );
      const user = (await tx.query(`SELECT email FROM users WHERE id = $1`, [created.userId])).rows[0];
      expect(user).toEqual({ email: email.toLowerCase() });
      const profile = (await tx.query(`SELECT alt_mobile, id_proof_type, id_proof_number_last4, emergency_contact_phone FROM admin_profiles WHERE user_id = $1`, [created.userId])).rows[0];
      expect(profile).toEqual({ alt_mobile: altMobile, id_proof_type: 'VOTER_ID', id_proof_number_last4: '4567', emergency_contact_phone: '+919899970103' });
      // The full number is nowhere on the account's rows.
      const rows = (await tx.query<{ t: string }>(
        `SELECT row_to_json(ap)::text || row_to_json(u)::text AS t FROM admin_profiles ap JOIN users u ON u.id = ap.user_id WHERE ap.user_id = $1`,
        [created.userId],
      )).rows[0]!.t;
      expect(rows).not.toContain('ABC1234567');

      const detail = await adminService(tx).getById(scopesFor(actor), created.userId);
      expect(adminAccountDetail.parse(detail)).toMatchObject({
        email: email.toLowerCase(), altMobile, idProofType: 'VOTER_ID', idProofNumberLast4: '4567', emergencyContactPhone: '+919899970103',
      });
      expect(JSON.stringify(detail)).not.toContain('ABC1234567');

      const audit = (await tx.query<{ after: unknown; changed_fields: string[] }>(`SELECT after, changed_fields FROM audit_log WHERE entity_id = $1`, [created.userId])).rows;
      expect(audit).toHaveLength(1);
      expect(audit[0]!.changed_fields).toEqual(DETAIL_NAMES);
      const text = JSON.stringify(audit[0]!.after);
      for (const value of [email.toLowerCase(), altMobile, 'ABC1234567', '4567', '+919899970103', mobile]) expect(text).not.toContain(value);
    });
  });

  dbTest('BR-253e: an account created without details reads back nulls', async () => {
    await inRolledBackTx(async (tx) => {
      const actor = await aSuperAdmin(tx);
      const created = await adminService(tx).create(scopesFor(actor), scopesFor(actor), createAdminAccountBody.parse({ role: 'TOHFA_ADMIN', fullName: 'Plain', mobile: randomMobile() }));
      expect(await adminService(tx).getById(scopesFor(actor), created.userId)).toMatchObject(NONE);
    });
  });

  dbTest('BR-253e: POST /admin/sub-warehouse-admins stores and returns the same details', async () => {
    await inRolledBackTx(async (tx) => {
      const actor = await aSuperAdmin(tx);
      const email = uniqueEmail();
      const created = (await subService(tx).create(
        aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.sub_wh_admin.create', userId: actor }),
        createSubAdminBody.parse({ fullName: 'Sub K', mobile: randomMobile(), warehouseId, email, idProofType: 'AADHAAR', idProofNumber: '2345 6789 0123' }),
      )) as unknown as Record<string, unknown>;
      expect(created).toMatchObject({ email: email.toLowerCase(), altMobile: null, idProofType: 'AADHAAR', idProofNumberLast4: '0123', emergencyContactPhone: null });
      expect(JSON.stringify(created)).not.toContain('234567890123');
      const detail = await adminService(tx).getById(scopesFor(actor), created['userId'] as string);
      expect(detail).toMatchObject({ email: email.toLowerCase(), idProofType: 'AADHAAR', idProofNumberLast4: '0123', altMobile: null, emergencyContactPhone: null });
    });
  });

  dbTest('BR-253e: an email held by another live user (other case) is 409 ADMIN_EMAIL_TAKEN and nothing is kept; a soft-deleted holder does not block it', async () => {
    await inRolledBackTx(async (tx) => {
      const actor = await aSuperAdmin(tx);
      const email = uniqueEmail();
      await tx.query(`INSERT INTO users (mobile, full_name, email, user_type, status) VALUES ($1, 'Holder', $2, 'CUSTOMER', 'ACTIVE')`, [randomMobile(), email.toUpperCase()]);
      const mobile = randomMobile();
      await tx.query('SAVEPOINT dup');
      const error = await caught(
        adminService(tx).create(scopesFor(actor), scopesFor(actor), createAdminAccountBody.parse({ role: 'TOHFA_ADMIN', fullName: 'Dup', mobile, email })),
      );
      await tx.query('ROLLBACK TO SAVEPOINT dup');
      expect(error.status).toBe(409);
      expect(error.code).toBe('ADMIN_EMAIL_TAKEN');
      expect((await tx.query(`SELECT count(*)::int AS n FROM users WHERE mobile = $1`, [mobile])).rows[0]).toEqual({ n: 0 });

      await tx.query(`UPDATE users SET deleted_at = now() WHERE lower(email) = lower($1)`, [email]);
      const created = await adminService(tx).create(scopesFor(actor), scopesFor(actor), createAdminAccountBody.parse({ role: 'TOHFA_ADMIN', fullName: 'Reuse', mobile, email }));
      expect(created.email).toBe(email.toLowerCase());
    });
  });

  dbTest('BR-253f: the database rejects malformed phones, an unknown ID type, a malformed last 4 and a last 4 without its type; there is no name-on-ID column', async () => {
    await inRolledBackTx(async (tx) => {
      const actor = await aSuperAdmin(tx);
      const created = await adminService(tx).create(scopesFor(actor), scopesFor(actor), createAdminAccountBody.parse({ role: 'TOHFA_ADMIN', fullName: 'Db', mobile: randomMobile() }));
      for (const [column, value, type] of [
        ['alt_mobile', '9899970102', null],
        ['emergency_contact_phone', '+0123', null],
        ['id_proof_type', 'RATION_CARD', undefined],
        ['id_proof_number_last4', '12345', 'PAN'],
        ['id_proof_number_last4', '234', 'PAN'],
        ['id_proof_number_last4', '234f', 'PAN'],
        ['id_proof_number_last4', '23-4', 'PAN'],
        ['id_proof_number_last4', '1234', null],
      ] as Array<[string, string, string | null | undefined]>) {
        await tx.query('SAVEPOINT bad');
        const setType = type === undefined ? '' : `, id_proof_type = ${type === null ? 'NULL' : `'${type}'`}`;
        const error = await tx.query(`UPDATE admin_profiles SET ${column} = $2${setType} WHERE user_id = $1`, [created.userId, value]).then(
          () => null,
          (e: unknown) => e as { code?: string },
        );
        await tx.query('ROLLBACK TO SAVEPOINT bad');
        expect(error?.code, `${column}=${value}`).toBe('23514');
      }
      const nameColumn = await tx.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'admin_profiles' AND column_name = 'id_proof_name'`,
      );
      expect(nameColumn.rows).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Through the real router
// ---------------------------------------------------------------------------
describeIfDatabase('admin login details routes (real app router, PostgreSQL)', () => {
  let harness: HttpHarness | null = null;
  let pool: pg.Pool;

  beforeAll(async () => {
    if (await requireDatabaseTables('users', 'admin_profiles', 'user_roles', 'audit_log')) {
      harness = await startHttpHarness();
      ({ pool } = await import('../../db/pool.js'));
    }
  }, 60_000);
  afterAll(async () => {
    await harness?.stop();
  });

  const dbTest = (name: string, fn: (h: HttpHarness) => Promise<void>) =>
    it(name, async (context) => {
      if (harness === null) context.skip();
      await fn(harness!);
    });

  /** The router commits: the account this suite created goes (as sub-admins.test.ts does); audit rows stay. */
  async function retire(userId: string): Promise<void> {
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
  }

  dbTest('BR-253g: 201 with every detail; the detail GET returns them with the ID number as its last 4 only; the list row gains no new field; a bad PAN, a name on the ID, equal alt mobile and a taken email are refused', async (h) => {
    const email = `br253.route.${newId().slice(0, 8)}@example.in`;
    const mobile = randomMobile();
    const body = { role: 'TOHFA_ADMIN', fullName: 'Route K', mobile, email: email.toUpperCase(), altMobile: randomMobile(), idProofType: 'PASSPORT', idProofNumber: 'z 1234-567', emergencyContactPhone: randomMobile() };

    const bad1 = await request(h.server).post('/v1/admin/accounts').set('Authorization', h.auth('superAdmin')).send({ ...body, idProofName: 'Route K' });
    expect(bad1.status).toBe(422);
    const badPan = await request(h.server).post('/v1/admin/accounts').set('Authorization', h.auth('superAdmin')).send({ ...body, idProofType: 'PAN', idProofNumber: 'ABCD1234F' });
    expect(badPan.status).toBe(422);
    expect(Object.keys(badPan.body.errors ?? {})).toEqual(['body.idProofNumber']);
    expect(JSON.stringify(badPan.body)).not.toContain('ABCD1234F');
    const bad2 = await request(h.server).post('/v1/admin/accounts').set('Authorization', h.auth('superAdmin')).send({ ...body, altMobile: mobile });
    expect(bad2.status).toBe(422);
    expect(Object.keys(bad2.body.errors ?? {})).toContain('body.altMobile');

    const res = await request(h.server).post('/v1/admin/accounts').set('Authorization', h.auth('superAdmin')).send(body);
    expect(res.status).toBe(201);
    const userId = res.body.userId as string;
    try {
      expect(res.body).toMatchObject({ email, altMobile: body.altMobile, idProofType: 'PASSPORT', idProofNumberLast4: '4567', emergencyContactPhone: body.emergencyContactPhone });
      expect(JSON.stringify(res.body)).not.toContain('Z1234567');
      const detail = await request(h.server).get(`/v1/admin/accounts/${userId}`).set('Authorization', h.auth('superAdmin'));
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({ email, altMobile: body.altMobile, idProofType: 'PASSPORT', idProofNumberLast4: '4567', emergencyContactPhone: body.emergencyContactPhone });
      expect(JSON.stringify(detail.body)).not.toContain('Z1234567');
      expect(JSON.stringify(detail.body)).not.toContain(mobile);

      const list = await request(h.server).get('/v1/admin/accounts').query({ q: 'Route K', limit: 100 }).set('Authorization', h.auth('superAdmin'));
      const row = (list.body.items as Array<Record<string, unknown>>).find((item) => item['id'] === userId);
      expect(row).toBeDefined();
      expect(Object.keys(row!).sort()).toEqual(['email', 'fullName', 'id', 'roleCode', 'roles', 'status', 'zones']);

      const dup = await request(h.server).post('/v1/admin/accounts').set('Authorization', h.auth('superAdmin')).send({ ...body, mobile: randomMobile(), altMobile: undefined });
      expect(dup.status).toBe(409);
      expect(dup.headers['content-type']).toContain('application/problem+json');
      expect(dup.body.code).toBe('ADMIN_EMAIL_TAKEN');
      expect(JSON.stringify(dup.body)).not.toContain(email);

      const sub = await request(h.server).post('/v1/admin/sub-warehouse-admins').set('Authorization', h.auth('superAdmin')).send({ fullName: 'Sub Route', mobile: randomMobile(), warehouseId: h.warehouse.ooty, email });
      expect(sub.status).toBe(409);
      expect(sub.body.code).toBe('ADMIN_EMAIL_TAKEN');
    } finally {
      await retire(userId);
    }
  });
});
