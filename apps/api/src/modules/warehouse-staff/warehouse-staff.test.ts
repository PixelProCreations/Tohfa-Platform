/**
 * Module 14 (Warehouse Staff and Attendance).
 *
 * BR-83 = the staff roster: one warehouse each, not users, warehouse-scoped (another warehouse's
 *         id is 404), soft deactivation, masked audit rows, staff reads on admin.staff.list_view.
 *         Since the owner instruction of 2026-12-11 (overturning the 2026-10-11 decision; owner-approved,
 *         confirmed in review Dec 2026) a Sub Warehouse Admin lists, reads and takes attendance for its OWN warehouse
 *         (BR-84r) and only for today (BR-84q); it still gets 403 on every staff write and on the
 *         bank / document / emergency-contact reads.
 * BR-84 = daily attendance: one row per staff member per Asia/Kolkata day updated in place, every
 *         change kept (append-only history), future day 422, deactivated staff 409, bulk is
 *         all-or-nothing, exact summary counts, role matrix.
 *
 * Three layers, because mocked-repo tests alone once let SQL on nonexistent columns ship:
 *   1. schema tests (no I/O),
 *   2. service tests that run EVERY repo query against a migrated Postgres inside a transaction
 *      that is rolled back (the service's own transactions become SAVEPOINTs, so a failed bulk
 *      request really does roll its earlier entries back),
 *   3. real-HTTP tests through the real app router (role matrix, status codes, cross-scope 404).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Server } from 'node:http';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, insertUser, requireDatabaseTables } from '../../test/dbFixtures.js';
import { warehouseStaffRepo, type AttendanceRecord, type WarehouseStaffRepo } from './warehouse-staff.repo.js';
import {
  attendanceSummaryQuery,
  bulkAttendanceBody,
  createStaffBody,
  listAttendanceQuery,
  listStaffQuery,
  markAttendanceBody,
  attendanceLimitedResponse,
  staffDetailResponse,
  staffLimitedResponse,
  staffResponse,
  updateStaffBody,
  type StaffDetailResponse,
} from './warehouse-staff.schema.js';
import { createWarehouseStaffService, MANAGE_PERMISSION } from './warehouse-staff.service.js';
import { loadRbac } from '../../rbac/loadRbac.js';

const CORRECT = 'admin.staff.attendance.correct';

/**
 * BR-84q: the mark routes resolve `admin.staff.attendance.correct` for the same actor and hand it to
 * the service (null when the actor does not hold it). This resolves it from docs/rbac.json for the
 * scope's role exactly as the route does, so a Main or Super scope may change a past day and a Sub
 * scope may not, without every older test spelling the second scope out.
 */
function correctionScopeFor(scope: ResolvedScope): ResolvedScope | null {
  const level = loadRbac().grantFor(CORRECT, scope.roleCode);
  return level === ScopeLevel.NONE ? null : { ...scope, level, permission: CORRECT };
}

/**
 * BR-84r: the read and mark routes also resolve `admin.staff.manage` for the same actor (null when
 * not held), which decides full or limited responses. Resolved from docs/rbac.json as the route does.
 */
function manageScopeFor(scope: ResolvedScope): ResolvedScope | null {
  const level = loadRbac().grantFor(MANAGE_PERMISSION, scope.roleCode);
  return level === ScopeLevel.NONE ? null : { ...scope, level, permission: MANAGE_PERMISSION };
}

type StaffService = ReturnType<typeof createWarehouseStaffService>;
type Scoped = ResolvedScope | null;
type Res<K extends keyof StaffService> = Awaited<ReturnType<StaffService[K]>>;
/** The FULL variant of a union response (the one with the given key). */
type FullOf<T, K extends PropertyKey> = Extract<T, Record<K, unknown>>;
type FullAttendance = FullOf<Res<'markAttendance'>['attendance'], 'markedBy'>;
/**
 * Typed as the FULL shapes (what a holder of admin.staff.manage gets), because most of these older
 * tests run as Main or Super Admin. The BR-84r tests that run as a Sub assert the limited keys at run
 * time, so this cast hides nothing they check.
 */
type RouteLikeService = Omit<StaffService, 'markAttendance' | 'markAttendanceBulk' | 'listStaff' | 'getStaff' | 'rollCall' | 'listAttendance' | 'attendanceSummary' | 'attendanceHistory'> & {
  markAttendance(scope: ResolvedScope, staffId: string, date: string, body: Parameters<StaffService['markAttendance']>[3], correct?: Scoped, manage?: Scoped): Promise<{ attendance: FullAttendance; created: boolean }>;
  markAttendanceBulk(scope: ResolvedScope, date: string, body: Parameters<StaffService['markAttendanceBulk']>[2], correct?: Scoped, manage?: Scoped): Promise<Omit<Res<'markAttendanceBulk'>, 'items'> & { items: FullAttendance[] }>;
  listStaff(scope: ResolvedScope, query: Parameters<StaffService['listStaff']>[1], manage?: Scoped): Promise<Omit<Res<'listStaff'>, 'items'> & { items: FullOf<Res<'listStaff'>['items'][number], 'staffCode'>[] }>;
  getStaff(scope: ResolvedScope, id: string, manage?: Scoped): Promise<StaffDetailResponse>;
  rollCall(scope: ResolvedScope, query: Parameters<StaffService['rollCall']>[1], manage?: Scoped): Promise<Omit<Res<'rollCall'>, 'items'> & { items: FullOf<Res<'rollCall'>['items'][number], 'staffCode'>[] }>;
  listAttendance(scope: ResolvedScope, query: Parameters<StaffService['listAttendance']>[1], manage?: Scoped): Promise<Omit<Res<'listAttendance'>, 'items'> & { items: FullAttendance[] }>;
  attendanceSummary(scope: ResolvedScope, query: Parameters<StaffService['attendanceSummary']>[1], manage?: Scoped): Promise<Omit<Res<'attendanceSummary'>, 'byStaff'> & { byStaff: FullOf<Res<'attendanceSummary'>['byStaff'][number], 'staffCode'>[] }>;
  attendanceHistory(scope: ResolvedScope, staffId: string, date: string, manage?: Scoped): Promise<{ items: FullOf<Res<'attendanceHistory'>['items'][number], 'changedBy'>[] }>;
};

/** The service called as the routes call it: grants not passed are resolved from docs/rbac.json. */
function routeLike(svc: StaffService): RouteLikeService {
  return {
    ...svc,
    markAttendance: (scope, staffId, date, body, correct = correctionScopeFor(scope), manage = manageScopeFor(scope)) =>
      svc.markAttendance(scope, staffId, date, body, correct, manage) as ReturnType<RouteLikeService['markAttendance']>,
    markAttendanceBulk: (scope, date, body, correct = correctionScopeFor(scope), manage = manageScopeFor(scope)) =>
      svc.markAttendanceBulk(scope, date, body, correct, manage) as ReturnType<RouteLikeService['markAttendanceBulk']>,
    listStaff: (scope, query, manage = manageScopeFor(scope)) => svc.listStaff(scope, query, manage) as ReturnType<RouteLikeService['listStaff']>,
    getStaff: (scope, id, manage = manageScopeFor(scope)) => svc.getStaff(scope, id, manage) as Promise<StaffDetailResponse>,
    rollCall: (scope, query, manage = manageScopeFor(scope)) => svc.rollCall(scope, query, manage) as ReturnType<RouteLikeService['rollCall']>,
    listAttendance: (scope, query, manage = manageScopeFor(scope)) => svc.listAttendance(scope, query, manage) as ReturnType<RouteLikeService['listAttendance']>,
    attendanceSummary: (scope, query, manage = manageScopeFor(scope)) =>
      svc.attendanceSummary(scope, query, manage) as ReturnType<RouteLikeService['attendanceSummary']>,
    attendanceHistory: (scope, staffId, date, manage = manageScopeFor(scope)) =>
      svc.attendanceHistory(scope, staffId, date, manage) as ReturnType<RouteLikeService['attendanceHistory']>,
  };
}

// ===========================================================================
// 1. Schemas
// ===========================================================================
const validStaff = { fullName: 'Karthik R', designation: 'Loader', joinedOn: '2026-01-15' };

describe('warehouse staff schemas', () => {
  it('BR-83a: createStaffBody accepts a valid body (phone optional, status defaults to ACTIVE) and rejects blank or over-long names, a bad phone, an impossible date and unknown fields', () => {
    const ok = createStaffBody.parse(validStaff);
    expect(ok.status).toBe('ACTIVE');
    expect(createStaffBody.safeParse({ ...validStaff, phone: '+919876543210' }).success).toBe(true);
    expect(createStaffBody.safeParse({ ...validStaff, phone: '9876543210' }).success).toBe(true);
    for (const bad of [
      { fullName: '   ' },
      { fullName: 'n'.repeat(121) },
      { designation: '' },
      { designation: 'd'.repeat(81) },
      { phone: '12345' },
      { phone: '98765-43210' },
      { phone: '+1234567890123456' },
      { joinedOn: '2026-02-30' },
      { joinedOn: '15-01-2026' },
      { status: 'DELETED' },
      { warehouseId: 'not-a-uuid' },
      { password: 'x' },
      { userId: newId() },
    ]) {
      expect(createStaffBody.safeParse({ ...validStaff, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('BR-83b: updateStaffBody needs at least one field, allows phone: null to clear it, and is strict', () => {
    expect(updateStaffBody.safeParse({}).success).toBe(false);
    expect(updateStaffBody.safeParse({ phone: null }).success).toBe(true);
    expect(updateStaffBody.safeParse({ status: 'INACTIVE', designation: 'Packer' }).success).toBe(true);
    expect(updateStaffBody.safeParse({ warehouseId: newId() }).success).toBe(false);
    expect(updateStaffBody.safeParse({ staffCode: 'STF-0001' }).success).toBe(false);
  });

  it('BR-84a: markAttendanceBody takes exactly PRESENT, ABSENT and LEAVE; times only for a PRESENT day; check-out needs a check-in and cannot precede it', () => {
    for (const status of ['PRESENT', 'ABSENT', 'LEAVE']) {
      expect(markAttendanceBody.safeParse({ status }).success, status).toBe(true);
    }
    for (const status of ['HALF_DAY', 'present', 'LATE', '']) {
      expect(markAttendanceBody.safeParse({ status }).success, status).toBe(false);
    }
    const inAt = '2026-03-10T09:02:00+05:30';
    const outAt = '2026-03-10T18:10:00+05:30';
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', checkIn: inAt, checkOut: outAt, note: 'on time' }).success).toBe(true);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', checkIn: inAt, checkOut: inAt }).success).toBe(true);
    expect(markAttendanceBody.safeParse({ status: 'ABSENT', checkIn: inAt }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'LEAVE', checkOut: outAt }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', checkOut: outAt }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', checkIn: outAt, checkOut: inAt }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', checkIn: '09:02' }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', note: 'n'.repeat(501) }).success).toBe(false);
    expect(markAttendanceBody.safeParse({ status: 'PRESENT', markedBy: newId() }).success).toBe(false);
  });

  it('BR-84a: bulkAttendanceBody needs 1 to 200 entries and rejects the same staff member twice', () => {
    const a = newId();
    const b = newId();
    expect(bulkAttendanceBody.safeParse({ entries: [] }).success).toBe(false);
    expect(bulkAttendanceBody.safeParse({ entries: [{ staffId: a, status: 'PRESENT' }, { staffId: b, status: 'LEAVE' }] }).success).toBe(true);
    expect(bulkAttendanceBody.safeParse({ entries: [{ staffId: a, status: 'PRESENT' }, { staffId: a, status: 'ABSENT' }] }).success).toBe(false);
    expect(bulkAttendanceBody.safeParse({ entries: Array.from({ length: 200 }, () => ({ staffId: newId(), status: 'PRESENT' })) }).success).toBe(true);
    expect(bulkAttendanceBody.safeParse({ entries: Array.from({ length: 201 }, () => ({ staffId: newId(), status: 'PRESENT' })) }).success).toBe(false);
    expect(bulkAttendanceBody.safeParse({ entries: [{ staffId: 'x', status: 'PRESENT' }] }).success).toBe(false);
  });

  it('BR-84b: the summary query takes a month XOR a from/to pair, with real dates and from <= to; the list query is strict', () => {
    expect(attendanceSummaryQuery.safeParse({ month: '2026-02' }).success).toBe(true);
    expect(attendanceSummaryQuery.safeParse({ from: '2026-02-01', to: '2026-02-28' }).success).toBe(true);
    for (const bad of [
      {},
      { month: '2026-13' },
      { month: '2026-1' },
      { month: '2026-02', from: '2026-02-01', to: '2026-02-28' },
      { from: '2026-02-01' },
      { to: '2026-02-28' },
      { from: '2026-02-30', to: '2026-03-01' },
      { from: '2026-03-02', to: '2026-03-01' },
    ]) {
      expect(attendanceSummaryQuery.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(listAttendanceQuery.safeParse({ from: '2026-03-02', to: '2026-03-01' }).success).toBe(false);
    expect(listAttendanceQuery.safeParse({ status: 'HALF_DAY' }).success).toBe(false);
    expect(listAttendanceQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(listAttendanceQuery.safeParse({ bogus: 'x' }).success).toBe(false);
    expect(listAttendanceQuery.parse({}).limit).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// BR-295: personal, contact, employment, bank and emergency details
// ---------------------------------------------------------------------------
/** Every BR-295 scalar. The values carry "Secret"/digits the audit assertions look for. */
const FULL_PROFILE = {
  dateOfBirth: '1990-05-17',
  gender: 'FEMALE',
  maritalStatus: 'MARRIED',
  guardianName: 'Guardian Secretname',
  nationality: 'Indian',
  preferredLanguage: 'ta',
  bloodGroup: 'O_POS',
  altPhone: '+919811100022',
  email: 'Staff.Person@Example.COM',
  addressLine: '12 Secretlane, Fernhill',
  state: 'Tamil Nadu',
  district: 'Nilgiris',
  city: 'Ooty',
  pinCode: '643001',
  idProofType: 'AADHAAR',
  idProofName: 'Idname Secretperson',
  employeeId: 'EMP/01_a-B',
  employmentType: 'FULL_TIME',
  department: 'Dispatch',
} as const;
const FULL_BANK = {
  accountHolderName: 'Holder Secretname',
  bankName: 'State Bank of India',
  accountNumber: '123456789012',
  ifsc: 'sbin0001234',
  branchName: 'Ooty Main',
  accountType: 'SAVINGS',
} as const;
const FULL_EMERGENCY = {
  name: 'Contact Secretname',
  relationship: 'SPOUSE',
  phone: '+919822233344',
  altPhone: '+919822233355',
  address: '14 Hiddenroad, Coonoor',
} as const;
/** Values that must never appear in an audit row (BR-295: field names only). */
const PII_VALUES = [
  '1990-05-17', 'Guardian', 'Secretname', '9811100022', 'staff.person', 'Secretlane', '643001', 'Idname', 'Secretperson',
  'EMP/01', '123456789012', '9012', 'SBIN0001234', 'Holder', '9822233344', '9822233355', 'Hiddenroad', 'Dispatch',
];

describe('BR-295 warehouse staff details schemas', () => {
  it('BR-295a: createStaffBody accepts every personal, contact, employment, bank and emergency field, trims, lower-cases the email and upper-cases the IFSC, and accepts null for every optional', () => {
    const full = createStaffBody.parse({ ...validStaff, ...FULL_PROFILE, bankAccount: FULL_BANK, emergencyContact: FULL_EMERGENCY });
    expect(full.email).toBe('staff.person@example.com');
    expect(full.bankAccount?.ifsc).toBe('SBIN0001234');
    expect(full.emergencyContact).toEqual(FULL_EMERGENCY);
    expect(createStaffBody.parse({ ...validStaff, city: '  Ooty  ', employeeId: ' EMP-9 ' })).toMatchObject({ city: 'Ooty', employeeId: 'EMP-9' });

    const nulls = Object.fromEntries(Object.keys(FULL_PROFILE).map((key) => [key, null]));
    expect(createStaffBody.safeParse({ ...validStaff, ...nulls, bankAccount: null, emergencyContact: null }).success).toBe(true);
    const { altPhone: _alt, address: _addr, ...minimalContact } = FULL_EMERGENCY;
    expect(createStaffBody.safeParse({ ...validStaff, emergencyContact: minimalContact }).success).toBe(true);

    const enums: Record<string, string[]> = {
      gender: ['MALE', 'FEMALE', 'OTHER'],
      maritalStatus: ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'],
      preferredLanguage: ['en', 'ta'],
      bloodGroup: ['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG'],
      idProofType: ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT'],
      employmentType: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY'],
    };
    for (const [field, values] of Object.entries(enums)) {
      for (const value of values) expect(createStaffBody.safeParse({ ...validStaff, [field]: value }).success, `${field}=${value}`).toBe(true);
    }
    for (const relationship of ['SPOUSE', 'PARENT', 'SIBLING', 'CHILD', 'FRIEND', 'OTHER']) {
      expect(createStaffBody.safeParse({ ...validStaff, emergencyContact: { ...FULL_EMERGENCY, relationship } }).success, relationship).toBe(true);
    }
    for (const accountType of ['SAVINGS', 'CURRENT']) {
      expect(createStaffBody.safeParse({ ...validStaff, bankAccount: { ...FULL_BANK, accountType } }).success, accountType).toBe(true);
    }
    expect(createStaffBody.safeParse({ ...validStaff, dateOfBirth: '1900-01-01' }).success).toBe(true);
  });

  it('BR-295a: createStaffBody rejects bad enums, impossible or pre-1900 dates, a bad PIN, email, phone or employee id, blank or over-long text, a client-sent last 4, and unknown nested fields', () => {
    const bank = (patch: Record<string, unknown>) => ({ bankAccount: { ...FULL_BANK, ...patch } });
    const contact = (patch: Record<string, unknown>) => ({ emergencyContact: { ...FULL_EMERGENCY, ...patch } });
    for (const bad of [
      { gender: 'male' }, { gender: 'F' }, { maritalStatus: 'SEPARATED' }, { preferredLanguage: 'hi' }, { preferredLanguage: 'EN' },
      { bloodGroup: 'O+' }, { idProofType: 'RATION_CARD' }, { employmentType: 'INTERN' },
      { dateOfBirth: '1899-12-31' }, { dateOfBirth: '1990-02-30' }, { dateOfBirth: '17-05-1990' }, { dateOfBirth: '' },
      { pinCode: '043001' }, { pinCode: '64300' }, { pinCode: '6430011' }, { pinCode: '64300a' },
      { email: 'not-an-email' }, { email: `${'a'.repeat(250)}@x.in` }, { email: '  ' },
      { altPhone: '12345' }, { altPhone: '98765-43210' }, { altPhone: '' },
      { employeeId: '-EMP' }, { employeeId: 'EMP 01' }, { employeeId: 'E'.repeat(31) }, { employeeId: '' }, { employeeId: 'EMP#1' },
      { guardianName: '   ' }, { nationality: '' }, { addressLine: ' ' }, { state: '\t' }, { district: '' }, { city: '  ' },
      { idProofName: ' ' }, { department: '  ' },
      { guardianName: 'g'.repeat(121) }, { nationality: 'n'.repeat(61) }, { addressLine: 'a'.repeat(301) }, { state: 's'.repeat(81) },
      { district: 'd'.repeat(81) }, { city: 'c'.repeat(81) }, { idProofName: 'i'.repeat(121) }, { department: 'd'.repeat(81) },
      { idProofNumberLast4: '9012' }, { aadhaarNumber: '123456789012' },
      bank({ accountNumber: '12345678' }), bank({ accountNumber: '1234567890123456789' }), bank({ accountNumber: '12345678901a' }),
      bank({ ifsc: 'SBIN1001234' }), bank({ ifsc: 'SBI0001234' }), bank({ accountType: 'SALARY' }), bank({ accountHolderName: ' ' }),
      bank({ bankName: '' }), bank({ branchName: 'b'.repeat(121) }), bank({ upiId: 'x@upi' }), { bankAccount: { accountNumber: '123456789012' } },
      contact({ relationship: 'COUSIN' }), contact({ relationship: 'spouse' }), contact({ phone: '123' }), contact({ altPhone: '123' }),
      contact({ address: ' ' }), contact({ name: ' ' }), contact({ email: 'x@y.in' }), { emergencyContact: { name: 'A', relationship: 'SPOUSE' } },
    ]) {
      expect(createStaffBody.safeParse({ ...validStaff, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('BR-295b: updateStaffBody takes the same scalars, null clears each, and bank, emergency contact and a client-sent last 4 are not accepted on PATCH', () => {
    expect(updateStaffBody.safeParse(FULL_PROFILE).success).toBe(true);
    for (const key of Object.keys(FULL_PROFILE)) {
      expect(updateStaffBody.safeParse({ [key]: null }).success, key).toBe(true);
    }
    expect(updateStaffBody.parse({ email: 'A@B.IN' }).email).toBe('a@b.in');
    for (const bad of [{ bankAccount: FULL_BANK }, { emergencyContact: FULL_EMERGENCY }, { idProofNumberLast4: '9012' }, { pinCode: '000000' }, { gender: '' }, { city: ' ' }]) {
      expect(updateStaffBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// BR-295 service rules with a mocked repo (no database)
// ---------------------------------------------------------------------------
describe('BR-295 warehouse staff details service (mocked repo)', () => {
  /** A repo whose every method fails unless the test provides it: proves which SQL a path reaches. */
  const mockRepo = (impl: Partial<Record<string, (...args: unknown[]) => unknown>>) =>
    new Proxy({} as WarehouseStaffRepo, {
      get: (_target, prop: string) => impl[prop] ?? (() => { throw new Error(`repo.${prop} must not be called`); }),
    });
  const unitNow = new Date('2026-03-10T20:00:00Z'); // 2026-03-11 in Asia/Kolkata
  const unitSvc = (impl: Partial<Record<string, (...args: unknown[]) => unknown>>) =>
    createWarehouseStaffService({
      repo: mockRepo(impl),
      db: {} as Executor,
      runTx: async (fn) => fn({ query: async () => ({ rows: [{ id: newId() }], rowCount: 1 }) } as unknown as Executor),
      now: () => unitNow,
    });
  const unitScope = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.staff.manage' });
  const staffRecord = {
    id: newId(), staffCode: 'STF-0001', warehouseId: newId(), fullName: 'X', designation: 'Y', phone: null,
    joinedOn: '2026-01-15', status: 'INACTIVE' as const, createdAt: new Date().toISOString(), updatedAt: null,
  };

  it('BR-295c: a date of birth after today (Asia/Kolkata) is 422 on create and on PATCH and nothing is written; today itself is accepted', async () => {
    const svc = unitSvc({});
    const create = await rejects(svc.createStaff(unitScope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), dateOfBirth: '2026-03-12' })));
    expect(create.code).toBe('VALIDATION_FAILED');
    expect(create.errors).toHaveProperty(['body.dateOfBirth']);
    const patch = await rejects(svc.updateStaff(unitScope, newId(), updateStaffBody.parse({ dateOfBirth: '2026-03-12' })));
    expect(patch.code).toBe('VALIDATION_FAILED');
    expect(patch.errors).toHaveProperty(['body.dateOfBirth']);

    let inserted: Record<string, unknown> | undefined;
    const ok = unitSvc({
      activeWarehouseExists: async () => true,
      insertStaff: async (_db, input) => { inserted = input as Record<string, unknown>; return { ...staffRecord, status: 'ACTIVE' }; },
      findStaffDetail: async () => ({ ...staffRecord, photoKey: null, attachments: [] }),
    });
    await ok.createStaff(unitScope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), dateOfBirth: '2026-03-11' }));
    expect(inserted).toMatchObject({ dateOfBirth: '2026-03-11' });
  });

  it('BR-295d: the active employee-id unique index violation is 409 STAFF_EMPLOYEE_ID_TAKEN on create, on PATCH and on reactivation', async () => {
    const taken = Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'uq_warehouse_staff_employee_id_active' });
    const create = unitSvc({ activeWarehouseExists: async () => true, insertStaff: async () => { throw taken; } });
    const created = await rejects(create.createStaff(unitScope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), employeeId: 'EMP-1' })));
    expect(created.code).toBe('STAFF_EMPLOYEE_ID_TAKEN');
    expect(created.status).toBe(409);

    const update = unitSvc({
      findStaffById: async () => ({ ...staffRecord }),
      findStaffDetail: async () => ({ ...staffRecord, employeeId: null, photoKey: null, attachments: [] }),
      updateStaff: async () => { throw taken; },
    });
    expect((await rejects(update.updateStaff(unitScope, staffRecord.id, updateStaffBody.parse({ status: 'ACTIVE' })))).code).toBe('STAFF_EMPLOYEE_ID_TAKEN');
    expect((await rejects(update.updateStaff(unitScope, staffRecord.id, updateStaffBody.parse({ employeeId: 'EMP-1' })))).code).toBe('STAFF_EMPLOYEE_ID_TAKEN');

    // Any other unique violation is not relabelled.
    const other = Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'uq_warehouse_staff_code' });
    const otherSvc = unitSvc({ activeWarehouseExists: async () => true, insertStaff: async () => { throw other; } });
    await expect(otherSvc.createStaff(unitScope, createStaffBody.parse({ ...validStaff, warehouseId: newId() }))).rejects.toBe(other);
  });

  it('BR-295e: the bank account is handed to the repo as the last 4 digits only, never the full number', async () => {
    let bankInput: Record<string, unknown> | undefined;
    const svc = unitSvc({
      activeWarehouseExists: async () => true,
      insertStaff: async () => ({ ...staffRecord, status: 'ACTIVE' }),
      insertStaffBankAccount: async (_db, _id, input) => { bankInput = input as Record<string, unknown>; },
      findStaffDetail: async () => ({ ...staffRecord, photoKey: null, attachments: [] }),
    });
    await svc.createStaff(unitScope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), bankAccount: FULL_BANK }));
    expect(bankInput).toEqual({ accountHolderName: 'Holder Secretname', bankName: 'State Bank of India', accountNumberLast4: '9012', ifsc: 'SBIN0001234', branchName: 'Ooty Main', accountType: 'SAVINGS' });
    expect(JSON.stringify(bankInput)).not.toContain('123456789012');
  });
});

// ---------------------------------------------------------------------------
// BR-84q: a Sub Warehouse Admin marks TODAY only (no database: the refusal happens before any SQL)
// ---------------------------------------------------------------------------
describe('BR-84q today-only marking without admin.staff.attendance.correct (mocked repo)', () => {
  const noRepo = new Proxy({} as WarehouseStaffRepo, {
    get: (_target, prop: string) => () => { throw new Error(`repo.${prop} must not be called`); },
  });
  let transactions = 0;
  const svc = routeLike(createWarehouseStaffService({
    repo: noRepo,
    db: {} as Executor,
    runTx: async () => { transactions += 1; throw new Error('no transaction may open'); },
    now: () => NOW, // 2026-03-11 in Asia/Kolkata
  }));
  const sub = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [newId()], permission: 'admin.staff.attendance.mark' });

  it('BR-84q: a past day is 403 ATTENDANCE_PAST_DAY_LOCKED for a single mark and for a bulk mark, before any SQL and with no transaction', async () => {
    for (const day of ['2026-03-10', '2020-01-01']) {
      const one = await rejects(svc.markAttendance(sub, newId(), day, { status: 'PRESENT' }, null));
      expect(one.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
      expect(one.status).toBe(403);
      const bulk = await rejects(svc.markAttendanceBulk(sub, day, { entries: [{ staffId: newId(), status: 'ABSENT' }] }, null));
      expect(bulk.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
      expect(bulk.status).toBe(403);
    }
    expect(transactions).toBe(0);
  });

  it('BR-84q: a scope for any OTHER permission does not unlock a past day (only admin.staff.attendance.correct does)', async () => {
    const wrong = { ...sub, permission: 'admin.staff.attendance.mark' };
    expect((await rejects(svc.markAttendance(sub, newId(), '2026-03-10', { status: 'PRESENT' }, wrong))).code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
  });

  it('BR-84q: a future day stays 422 (validation first), and today is not refused by the past-day rule', async () => {
    expect((await rejects(svc.markAttendance(sub, newId(), '2026-03-12', { status: 'PRESENT' }, null))).code).toBe('VALIDATION_FAILED');
    // Today reaches the transaction (which this fake refuses): the past-day rule let it through.
    await expect(svc.markAttendance(sub, newId(), TODAY, { status: 'PRESENT' }, null)).rejects.toThrow('no transaction may open');
    await expect(svc.markAttendanceBulk(sub, TODAY, { entries: [{ staffId: newId(), status: 'PRESENT' }] }, null)).rejects.toThrow('no transaction may open');
  });

  it('BR-84q: the correction grant follows docs/rbac.json: Super and Main hold it, Sub and Tohfa do not', () => {
    const rbac = loadRbac();
    expect(rbac.grantFor(CORRECT, RoleCode.SUPER_ADMIN)).toBe(ScopeLevel.ALL);
    expect(rbac.grantFor(CORRECT, RoleCode.MAIN_WH_ADMIN)).toBe(ScopeLevel.OWN);
    expect(rbac.grantFor(CORRECT, RoleCode.SUB_WH_ADMIN)).toBe(ScopeLevel.NONE);
    expect(rbac.grantFor(CORRECT, RoleCode.TOHFA_ADMIN)).toBe(ScopeLevel.NONE);
    expect(rbac.grantFor('admin.staff.attendance.mark', RoleCode.SUB_WH_ADMIN)).toBe(ScopeLevel.OWN);
    expect(rbac.grantFor('admin.staff.manage', RoleCode.SUB_WH_ADMIN)).toBe(ScopeLevel.NONE);
  });
});

// ---------------------------------------------------------------------------
// BR-84t: without admin.staff.attendance.correct an already-recorded fact of TODAY cannot be changed
// (user instruction 2026-12-11: "for sub warehouse admin can't do attendance correction"). A first
// mark and filling in a missing check-in / check-out are day-flow, not corrections.
// ---------------------------------------------------------------------------
describe('BR-84t correction lock without admin.staff.attendance.correct (mocked repo)', () => {
  const W = newId();
  const T = (hhmm: string): string => new Date(`${TODAY}T${hhmm}:00+05:30`).toISOString();
  type Values = { status: 'PRESENT' | 'ABSENT' | 'LEAVE'; checkIn: string | null; checkOut: string | null; note: string | null };

  /** One staff member of warehouse W with an in-memory day row; counts every write. */
  function world(initial: Values | null) {
    const staffId = newId();
    let row: AttendanceRecord | null = null;
    const writes = { insert: 0, update: 0, audit: 0 };
    const record = (values: Values): AttendanceRecord => ({
      id: row?.id ?? newId(), staffId, staffCode: 'STF-0001', staffName: 'X', designation: 'Loader', warehouseId: W,
      workDate: TODAY, markedBy: newId(), createdAt: NOW.toISOString(), updatedAt: null, ...values,
    });
    if (initial !== null) row = record(initial);
    const repo = new Proxy({} as WarehouseStaffRepo, {
      get: (_target, prop: string) => {
        const impl: Record<string, (...args: never[]) => unknown> = {
          findStaffById: async (_db: unknown, _scope: unknown, id: string) =>
            id === staffId ? { id, staffCode: 'STF-0001', warehouseId: W, fullName: 'X', designation: 'Loader', phone: null, joinedOn: '2026-01-15', status: 'ACTIVE', createdAt: NOW.toISOString(), updatedAt: null } : null,
          findAttendanceForUpdate: async () => row,
          insertAttendance: async (_db: unknown, input: Values) => { writes.insert += 1; row = record(input); return row; },
          updateAttendance: async (_db: unknown, _id: string, values: Values) => { writes.update += 1; row = { ...record(values), updatedAt: NOW.toISOString() }; return row; },
        };
        const fn = impl[prop];
        if (fn === undefined) return () => { throw new Error(`repo.${prop} must not be called`); };
        return fn;
      },
    });
    const tx = { query: async () => { writes.audit += 1; return { rows: [{ id: newId() }], rowCount: 1 }; } } as unknown as Executor;
    const svc = routeLike(createWarehouseStaffService({ repo, db: tx, runTx: async (fn) => fn(tx), now: () => NOW }));
    return { svc, staffId, writes, row: () => row };
  }
  const sub = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [W], permission: 'admin.staff.attendance.mark' });
  const mainScope = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [W], permission: 'admin.staff.attendance.mark' });
  const mainCorrect = { ...mainScope, permission: CORRECT };
  const saScope = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.staff.attendance.mark' });
  const saCorrect = { ...saScope, permission: CORRECT };

  it('BR-84t: a Sub Warehouse Admin first-marks today (PRESENT or ABSENT, with or without a check-in): 201, one row, one audit row', async () => {
    for (const body of [{ status: 'PRESENT' as const }, { status: 'ABSENT' as const }, { status: 'PRESENT' as const, checkIn: T('09:00') }]) {
      const w = world(null);
      const res = await w.svc.markAttendance(sub, w.staffId, TODAY, body, null);
      expect(res.created).toBe(true);
      expect(w.writes).toEqual({ insert: 1, update: 0, audit: 1 });
    }
  });

  it('BR-84t: a Sub Warehouse Admin checks in on a PRESENT row with no times, then checks out (filling a missing time is day-flow, not a correction)', async () => {
    const w = world({ status: 'PRESENT', checkIn: null, checkOut: null, note: null });
    const inRes = await w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'PRESENT', checkIn: T('09:00') }, null);
    expect(inRes.attendance).toMatchObject({ status: 'PRESENT', checkIn: T('09:00'), checkOut: null });
    const outRes = await w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00') }, null);
    expect(outRes.attendance).toMatchObject({ checkIn: T('09:00'), checkOut: T('18:00') });
    expect(w.writes).toEqual({ insert: 0, update: 2, audit: 2 });
    // Adding a note to a row that has none is also allowed (nothing recorded is overwritten).
    await w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: 'Left early' }, null);
    expect(w.writes.update).toBe(3);
  });

  it('BR-84t: a Sub Warehouse Admin changing the status of a marked row is 403 ATTENDANCE_CORRECTION_LOCKED, with no update and no audit row', async () => {
    const cases: Array<[Values['status'], Values['status']]> = [['PRESENT', 'ABSENT'], ['ABSENT', 'PRESENT'], ['LEAVE', 'PRESENT'], ['LEAVE', 'ABSENT'], ['PRESENT', 'LEAVE'], ['ABSENT', 'LEAVE']];
    for (const [from, to] of cases) {
      const w = world({ status: from, checkIn: null, checkOut: null, note: null });
      const err = await rejects(w.svc.markAttendance(sub, w.staffId, TODAY, { status: to }, null));
      expect(err.code, `${from} -> ${to}`).toBe('ATTENDANCE_CORRECTION_LOCKED');
      expect(err.status).toBe(403);
      expect(w.writes).toEqual({ insert: 0, update: 0, audit: 0 });
      expect(w.row()?.status).toBe(from);
    }
  });

  it('BR-84t: a Sub Warehouse Admin overwriting or clearing an already-set check-in, check-out or note is 403 ATTENDANCE_CORRECTION_LOCKED and writes nothing', async () => {
    const set: Values = { status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: 'On time' };
    const attempts = [
      { status: 'PRESENT' as const, checkIn: T('08:00'), checkOut: T('18:00'), note: 'On time' }, // check-in overwritten
      { status: 'PRESENT' as const, checkIn: T('09:00'), checkOut: T('19:00'), note: 'On time' }, // check-out overwritten
      { status: 'PRESENT' as const, checkIn: T('09:00'), note: 'On time' }, // check-out cleared
      { status: 'PRESENT' as const, note: 'On time' }, // both times cleared
      { status: 'PRESENT' as const, checkIn: T('09:00'), checkOut: T('18:00'), note: 'Late' }, // note overwritten
      { status: 'PRESENT' as const, checkIn: T('09:00'), checkOut: T('18:00') }, // note cleared
    ];
    for (const body of attempts) {
      const w = world(set);
      const err = await rejects(w.svc.markAttendance(sub, w.staffId, TODAY, body, null));
      expect(err.code, JSON.stringify(body)).toBe('ATTENDANCE_CORRECTION_LOCKED');
      expect(w.writes).toEqual({ insert: 0, update: 0, audit: 0 });
    }
    // A check-in set without a check-out: replacing the check-in is still a correction.
    const w = world({ status: 'PRESENT', checkIn: T('09:00'), checkOut: null, note: null });
    expect((await rejects(w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'PRESENT', checkIn: T('09:30') }, null))).code).toBe('ATTENDANCE_CORRECTION_LOCKED');
  });

  it('BR-84t: an identical replay by a Sub Warehouse Admin is a 200 no-op (no update, no audit row), never a 403', async () => {
    const values: Values = { status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: 'On time' };
    const w = world(values);
    const res = await w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: 'On time' }, null);
    expect(res.created).toBe(false);
    expect(w.writes).toEqual({ insert: 0, update: 0, audit: 0 });
    const bulk = await w.svc.markAttendanceBulk(sub, TODAY, { entries: [{ staffId: w.staffId, status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: 'On time' }] }, null);
    expect(bulk).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
  });

  it('BR-84t: a Sub bulk mark that would change an already-marked row is refused with 403 ATTENDANCE_CORRECTION_LOCKED', async () => {
    const w = world({ status: 'ABSENT', checkIn: null, checkOut: null, note: null });
    const err = await rejects(w.svc.markAttendanceBulk(sub, TODAY, { entries: [{ staffId: w.staffId, status: 'PRESENT' }] }, null));
    expect(err.code).toBe('ATTENDANCE_CORRECTION_LOCKED');
    expect(w.writes.update).toBe(0);
  });

  it('BR-84t: Main and Super Admin (holding admin.staff.attendance.correct) still correct today; a scope for another permission or one not reaching the warehouse does not unlock it', async () => {
    for (const [scope, correct] of [[mainScope, mainCorrect], [saScope, saCorrect]] as const) {
      const w = world({ status: 'PRESENT', checkIn: T('09:00'), checkOut: T('18:00'), note: null });
      expect((await w.svc.markAttendance(scope, w.staffId, TODAY, { status: 'ABSENT' }, correct)).attendance.status).toBe('ABSENT');
      expect((await w.svc.markAttendanceBulk(scope, TODAY, { entries: [{ staffId: w.staffId, status: 'LEAVE' }] }, correct)).updated).toBe(1);
    }
    const w = world({ status: 'PRESENT', checkIn: null, checkOut: null, note: null });
    expect((await rejects(w.svc.markAttendance(sub, w.staffId, TODAY, { status: 'ABSENT' }, { ...sub }))).code).toBe('ATTENDANCE_CORRECTION_LOCKED');
    const elsewhere = { ...mainCorrect, warehouseIds: [newId()] };
    expect((await rejects(w.svc.markAttendance(mainScope, w.staffId, TODAY, { status: 'ABSENT' }, elsewhere))).code).toBe('ATTENDANCE_CORRECTION_LOCKED');
    expect(w.writes.update).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// BR-298 (staff ID proof number, last 4 kept) and BR-299 (photo and documents uploaded at create)
// with a mocked repo, a fake upload lookup and a fake blob storage (no database)
// ---------------------------------------------------------------------------
describe('BR-298 / BR-299 staff ID number, photo and documents (mocked repo)', () => {
  type Impl = Partial<Record<string, (...args: unknown[]) => unknown>>;
  const mockRepo = (impl: Impl) =>
    new Proxy({} as WarehouseStaffRepo, {
      get: (_target, prop: string) => impl[prop] ?? (() => { throw new Error(`repo.${prop} must not be called`); }),
    });
  const scope = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'admin.staff.manage' });
  const otherUser = newId();
  const staffRecord = {
    id: newId(), staffCode: 'STF-0001', warehouseId: newId(), fullName: 'X', designation: 'Y', phone: null,
    joinedOn: '2026-01-15', status: 'ACTIVE' as const, createdAt: new Date().toISOString(), updatedAt: null,
  };
  const AADHAAR = '2345 6789-0123';
  const AADHAAR_NORMALISED = '234567890123';

  // Upload fixtures: the storage key's first segment is the purpose it was signed for.
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const PDF = Buffer.from('%PDF-1.4 staff document');
  const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  interface FakeUpload { id: string; key: string; owner: string | null; bytes: Buffer | null }
  const upload = (purposePrefix: string, bytes: Buffer | null, owner: string | null = scope.userId): FakeUpload => ({
    id: newId(), key: `${purposePrefix}/${newId()}.bin`, owner, bytes,
  });

  interface World {
    svc: RouteLikeService;
    queries: unknown[][];
    sanitized: string[];
    signed: Array<{ key: string; minutes: number | undefined }>;
  }
  function world(impl: Impl, uploads: FakeUpload[] = []): World {
    const queries: unknown[][] = [];
    const sanitized: string[] = [];
    const signed: Array<{ key: string; minutes: number | undefined }> = [];
    const byId = new Map(uploads.map((u) => [u.id, u]));
    const byKey = new Map(uploads.map((u) => [u.key, u]));
    const svc = routeLike(createWarehouseStaffService({
      repo: mockRepo(impl),
      db: {} as Executor,
      runTx: async (fn) =>
        fn({ query: async (_sql: string, params: unknown[] = []) => { queries.push(params); return { rows: [{ id: newId() }], rowCount: 1 }; } } as unknown as Executor),
      now: () => new Date('2026-03-10T20:00:00Z'),
      uploads: {
        findById: async (_db, id) => {
          const u = byId.get(id);
          return u === undefined
            ? null
            : { id: u.id, storage_key: u.key, bucket: 'b', mime_type: 'image/jpeg', size_bytes: '1', checksum: null, entity_type: null, entity_id: null, is_public: false, uploaded_by: u.owner, created_at: new Date() };
        },
      },
      storage: {
        download: async (key) => byKey.get(key)?.bytes ?? null,
        generateReadUrl: async (key, minutes) => { signed.push({ key, minutes }); return `https://signed.example/${encodeURIComponent(key)}?sig=1`; },
      },
      sanitizeImage: async (key, buffer) => {
        if (buffer.includes('broken')) throw new AppError('VALIDATION_FAILED', { detail: 'The image could not be read.' });
        sanitized.push(key);
        return { sanitizedBuffer: buffer, mimeType: 'image/jpeg' };
      },
    }));
    return { svc, queries, sanitized, signed };
  }
  /** The `changedFields` param of the audit_log insert (see writeAuditLog's parameter order). */
  const auditFields = (w: World): unknown => w.queries.find((params) => params[3] === 'staff.create' || params[3] === 'staff.update')?.[10];

  /** A detail record as the repo returns it: keys, never URLs. */
  const detailRecord = (extra: Record<string, unknown> = {}) => ({
    ...staffRecord, idProofType: null, idProofNumberLast4: null, photoKey: null, attachments: [], ...extra,
  });

  // ---- BR-298 -------------------------------------------------------------
  it('BR-298a: create and PATCH bodies take idProofNumber (at most 40 characters, normalised: spaces and hyphens removed, upper case) or null; a client-sent idProofNumberLast4 is 422', () => {
    expect(createStaffBody.parse({ ...validStaff, idProofType: 'AADHAAR', idProofNumber: AADHAAR }).idProofNumber).toBe(AADHAAR_NORMALISED);
    expect(createStaffBody.parse({ ...validStaff, idProofType: 'PAN', idProofNumber: 'abcde 1234-f' }).idProofNumber).toBe('ABCDE1234F');
    expect(createStaffBody.parse({ ...validStaff, idProofNumber: null }).idProofNumber).toBeNull();
    expect(updateStaffBody.parse({ idProofNumber: AADHAAR }).idProofNumber).toBe(AADHAAR_NORMALISED);
    expect(updateStaffBody.parse({ idProofNumber: null }).idProofNumber).toBeNull();
    for (const bad of [{ idProofNumber: '1'.repeat(41) }, { idProofNumber: '1234@5678' }, { idProofNumber: '' }, { idProofNumber: 123456789012 }, { idProofNumberLast4: '0123' }]) {
      expect(createStaffBody.safeParse({ ...validStaff, ...bad }).success, JSON.stringify(bad)).toBe(false);
      expect(updateStaffBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('BR-298b: on create a number without its type is 422 on body.idProofType, a number of the wrong shape is 422 on body.idProofNumber, nothing is written and the number is never echoed', async () => {
    const { svc } = world({});
    const noType = await rejects(svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), idProofNumber: AADHAAR })));
    expect(noType.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(noType.errors ?? {})).toEqual(['body.idProofType']);
    const wrongShape = await rejects(svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), idProofType: 'PAN', idProofNumber: AADHAAR })));
    expect(wrongShape.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(wrongShape.errors ?? {})).toEqual(['body.idProofNumber']);
    expect(JSON.stringify({ detail: wrongShape.detail, errors: wrongShape.errors })).not.toContain(AADHAAR_NORMALISED);
  });

  it('BR-298c: on create only the last 4 characters reach the repo; the full number is in no query, audit row or response, and the audit row names idProofNumber only', async () => {
    let inserted: Record<string, unknown> | undefined;
    const w = world({
      activeWarehouseExists: async () => true,
      insertStaff: async (_db, input) => { inserted = input as Record<string, unknown>; return staffRecord; },
      findStaffDetail: async () => detailRecord({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }),
    });
    const res = await w.svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), idProofType: 'AADHAAR', idProofNumber: AADHAAR }));
    expect(inserted).toMatchObject({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' });
    expect(inserted).not.toHaveProperty('idProofNumber');
    expect(JSON.stringify(inserted)).not.toContain(AADHAAR_NORMALISED);
    expect(JSON.stringify(w.queries)).not.toContain(AADHAAR_NORMALISED);
    expect(auditFields(w)).toEqual(['idProofType', 'idProofNumber']);
    expect(res.idProofNumberLast4).toBe('0123');
    expect(JSON.stringify(res)).not.toContain(AADHAAR_NORMALISED);
  });

  it('BR-298d: PATCH validates a number against the body type or else the stored one, keeps the last 4 only, clears it on null or on a type change without a number, and a replay writes nothing', async () => {
    const run = async (stored: { idProofType: string | null; idProofNumberLast4: string | null }, body: Record<string, unknown>) => {
      let patch: Record<string, unknown> | undefined;
      const w = world({
        findStaffById: async () => staffRecord,
        findStaffDetail: async () => detailRecord(stored),
        updateStaff: async (_db, _id, p) => { patch = p as Record<string, unknown>; return staffRecord; },
      });
      const result = await w.svc.updateStaff(scope, staffRecord.id, updateStaffBody.parse(body)).then(() => null, (e: unknown) => e as AppError);
      return { patch, error: result, audit: auditFields(w), queries: w.queries };
    };

    // The stored type validates the number.
    const byStored = await run({ idProofType: 'AADHAAR', idProofNumberLast4: null }, { idProofNumber: AADHAAR });
    expect(byStored.patch).toEqual({ idProofNumberLast4: '0123' });
    expect(byStored.audit).toEqual(['idProofNumber']);
    expect(JSON.stringify(byStored.queries)).not.toContain(AADHAAR_NORMALISED);
    // No type anywhere: 422 on the type.
    const noType = await run({ idProofType: null, idProofNumberLast4: null }, { idProofNumber: AADHAAR });
    expect(noType.patch).toBeUndefined();
    expect(Object.keys(noType.error?.errors ?? {})).toEqual(['body.idProofType']);
    // Clearing the type while sending a number: 422 on the type.
    const clearedType = await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofType: null, idProofNumber: AADHAAR });
    expect(Object.keys(clearedType.error?.errors ?? {})).toEqual(['body.idProofType']);
    // The body type wins over the stored one.
    const wrongForBodyType = await run({ idProofType: 'AADHAAR', idProofNumberLast4: null }, { idProofType: 'PAN', idProofNumber: AADHAAR });
    expect(wrongForBodyType.patch).toBeUndefined();
    expect(Object.keys(wrongForBodyType.error?.errors ?? {})).toEqual(['body.idProofNumber']);
    const pan = await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofType: 'PAN', idProofNumber: 'ABCDE1234F' });
    expect(pan.patch).toEqual({ idProofType: 'PAN', idProofNumberLast4: '234F' });
    // A type change without a number clears the stored last 4.
    const typeOnly = await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofType: 'PAN' });
    expect(typeOnly.patch).toEqual({ idProofType: 'PAN', idProofNumberLast4: null });
    expect(typeOnly.audit).toEqual(['idProofType', 'idProofNumber']);
    const typeCleared = await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofType: null });
    expect(typeCleared.patch).toEqual({ idProofType: null, idProofNumberLast4: null });
    // null clears the number only.
    const cleared = await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofNumber: null });
    expect(cleared.patch).toEqual({ idProofNumberLast4: null });
    // The same number again, or the same type again, writes nothing.
    expect((await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofNumber: AADHAAR })).patch).toBeUndefined();
    expect((await run({ idProofType: 'AADHAAR', idProofNumberLast4: '0123' }, { idProofType: 'AADHAAR' })).patch).toBeUndefined();
  });

  it('BR-298e: the detail response carries idProofNumberLast4 and never the number; the list row gains no field', async () => {
    expect(Object.keys(staffDetailResponse.shape)).toContain('idProofNumberLast4');
    expect(Object.keys(staffDetailResponse.shape)).not.toContain('idProofNumber');
    expect(Object.keys(staffResponse.shape)).not.toContain('idProofNumberLast4');
    const { svc } = world({ findStaffDetail: async () => detailRecord({ idProofType: 'PAN', idProofNumberLast4: '234F' }) });
    const detail = await svc.getStaff(scope, staffRecord.id);
    expect(detail).toMatchObject({ idProofType: 'PAN', idProofNumberLast4: '234F' });
  });

  // ---- BR-299 -------------------------------------------------------------
  it('BR-299b: create takes photoUploadId (uuid or null) and up to 8 documents, each doc type and each upload at most once; PATCH takes photoUploadId but no documents', () => {
    const docTypes = ['ID_PROOF', 'ADDRESS_PROOF', 'BANK_PROOF', 'APPOINTMENT_LETTER', 'EMPLOYMENT_AGREEMENT', 'EDUCATION', 'EXPERIENCE', 'OTHER'];
    const all = docTypes.map((docType) => ({ docType, uploadId: newId() }));
    expect(createStaffBody.safeParse({ ...validStaff, photoUploadId: newId(), documents: all }).success).toBe(true);
    expect(createStaffBody.safeParse({ ...validStaff, photoUploadId: null, documents: [] }).success).toBe(true);
    expect(updateStaffBody.safeParse({ photoUploadId: newId() }).success).toBe(true);
    expect(updateStaffBody.safeParse({ photoUploadId: null }).success).toBe(true);

    const sameUpload = newId();
    const dupType = createStaffBody.safeParse({ ...validStaff, documents: [{ docType: 'OTHER', uploadId: newId() }, { docType: 'OTHER', uploadId: newId() }] });
    expect(dupType.success).toBe(false);
    if (!dupType.success) expect(dupType.error.issues[0]?.path).toEqual(['documents', 1, 'docType']);
    const dupUpload = createStaffBody.safeParse({ ...validStaff, documents: [{ docType: 'OTHER', uploadId: sameUpload }, { docType: 'EDUCATION', uploadId: sameUpload }] });
    expect(dupUpload.success).toBe(false);
    if (!dupUpload.success) expect(dupUpload.error.issues[0]?.path).toEqual(['documents', 1, 'uploadId']);
    for (const bad of [
      { photoUploadId: 'not-a-uuid' }, { photoKey: 'staff_photo/x.jpg' }, { photoUrl: 'https://x' },
      { documents: [...all, { docType: 'OTHER', uploadId: newId() }] },
      { documents: [{ docType: 'PAYSLIP', uploadId: newId() }] }, { documents: [{ docType: 'OTHER', uploadId: 'x' }] },
      { documents: [{ docType: 'OTHER', uploadId: newId(), fileUrl: 'https://x' }] }, { documents: [{ docType: 'OTHER' }] }, { documents: null },
    ]) {
      expect(createStaffBody.safeParse({ ...validStaff, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(updateStaffBody.safeParse({ documents: [{ docType: 'OTHER', uploadId: newId() }] }).success).toBe(false);
  });

  it('BR-299c: a photo upload that is unknown, someone else\'s, signed for another purpose, not yet uploaded, not an image or unreadable is 422 on body.photoUploadId before any database write', async () => {
    const cases: Array<[string, FakeUpload | null]> = [
      ['unknown', null],
      ['someone else', upload('staff_photo', JPEG, otherUser)],
      ['a system upload', upload('staff_photo', JPEG, null)],
      ['another purpose', upload('profile_photo', JPEG)],
      ['a staff document', upload('staff_document', JPEG)],
      ['not uploaded yet', upload('staff_photo', null)],
      ['a PDF', upload('staff_photo', PDF)],
      // Sniffs as a JPEG, but the sanitiser cannot decode it (a truncated or corrupt file).
      ['unreadable', upload('staff_photo', Buffer.concat([JPEG, Buffer.from('broken')]))],
    ];
    for (const [label, fixture] of cases) {
      const w = world({}, fixture === null ? [] : [fixture]);
      const error = await rejects(w.svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), photoUploadId: fixture?.id ?? newId() })));
      expect(error.code, label).toBe('VALIDATION_FAILED');
      expect(error.status, label).toBe(422);
      expect(Object.keys(error.errors ?? {}), label).toEqual(['body.photoUploadId']);
      expect(w.queries, label).toEqual([]);
    }
  });

  it('BR-299d: a valid photo is re-sanitised (EXIF/GPS stripped), its key reaches the repo, the response carries a 15-minute signed photoUrl and never the key, and the audit row says "photo" only', async () => {
    const photo = upload('staff_photo', JPEG);
    let inserted: Record<string, unknown> | undefined;
    const w = world({
      activeWarehouseExists: async () => true,
      insertStaff: async (_db, input) => { inserted = input as Record<string, unknown>; return staffRecord; },
      findStaffDetail: async () => detailRecord({ photoKey: photo.key }),
    }, [photo]);
    const res = await w.svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), photoUploadId: photo.id }));
    expect(w.sanitized).toEqual([photo.key]);
    expect(inserted).toMatchObject({ photoKey: photo.key });
    expect(w.signed).toEqual([{ key: photo.key, minutes: 15 }]);
    expect(res.photoUrl).toBe(`https://signed.example/${encodeURIComponent(photo.key)}?sig=1`);
    expect(res).not.toHaveProperty('photoKey');
    expect(res.documents).toEqual([]);
    expect(auditFields(w)).toEqual(['photo']);
    const auditParams = w.queries.find((params) => params[3] === 'staff.create');
    expect(JSON.stringify(auditParams)).not.toContain(photo.key);
    expect(JSON.stringify(auditParams)).not.toContain(photo.id);
  });

  it('BR-299e: each document must be the actor\'s own STAFF_DOCUMENT upload that arrived and is an image (re-sanitised) or a PDF (kept as is); a failure is 422 on body.documents.<index>.uploadId before any write', async () => {
    const good = upload('staff_document', PDF);
    for (const [label, bad] of [
      ['unknown', null],
      ['someone else', upload('staff_document', PDF, otherUser)],
      ['a staff photo', upload('staff_photo', JPEG)],
      ['not uploaded yet', upload('staff_document', null)],
      ['neither image nor PDF', upload('staff_document', ZIP)],
    ] as Array<[string, FakeUpload | null]>) {
      const w = world({}, bad === null ? [good] : [good, bad]);
      const body = createStaffBody.parse({
        ...validStaff, warehouseId: newId(),
        documents: [{ docType: 'ID_PROOF', uploadId: good.id }, { docType: 'EDUCATION', uploadId: bad?.id ?? newId() }],
      });
      const error = await rejects(w.svc.createStaff(scope, body));
      expect(error.status, label).toBe(422);
      expect(Object.keys(error.errors ?? {}), label).toEqual(['body.documents.1.uploadId']);
      expect(w.queries, label).toEqual([]);
    }
  });

  it('BR-299f: documents are attached in the create transaction with their sniffed type; the response lists them with signed 15-minute URLs and no key; the audit row says "documents" and carries no upload id or key', async () => {
    const pdf = upload('staff_document', PDF);
    const image = upload('staff_document', JPEG);
    const photo = upload('staff_photo', JPEG);
    const attached: Array<Record<string, unknown>> = [];
    const createdAt = new Date().toISOString();
    const w = world({
      activeWarehouseExists: async () => true,
      insertStaff: async () => staffRecord,
      insertStaffAttachment: async (_db, staffId, input) => { attached.push({ staffId, ...(input as object) }); },
      findStaffDetail: async () => detailRecord({
        photoKey: photo.key,
        attachments: [
          { id: 'a1', docType: 'ID_PROOF', mimeType: 'application/pdf', storageKey: pdf.key, createdAt },
          { id: 'a2', docType: 'OTHER', mimeType: 'image/jpeg', storageKey: image.key, createdAt },
        ],
      }),
    }, [pdf, image, photo]);
    const res = await w.svc.createStaff(scope, createStaffBody.parse({
      ...validStaff, warehouseId: newId(), photoUploadId: photo.id,
      documents: [{ docType: 'ID_PROOF', uploadId: pdf.id }, { docType: 'OTHER', uploadId: image.id }],
    }));
    expect(w.sanitized.sort()).toEqual([image.key, photo.key].sort()); // the PDF is kept as is
    expect(attached).toEqual([
      { staffId: staffRecord.id, docType: 'ID_PROOF', uploadId: pdf.id, mimeType: 'application/pdf', uploadedBy: scope.userId },
      { staffId: staffRecord.id, docType: 'OTHER', uploadId: image.id, mimeType: 'image/jpeg', uploadedBy: scope.userId },
    ]);
    expect(res.documents).toEqual([
      { id: 'a1', docType: 'ID_PROOF', mimeType: 'application/pdf', fileUrl: `https://signed.example/${encodeURIComponent(pdf.key)}?sig=1`, createdAt },
      { id: 'a2', docType: 'OTHER', mimeType: 'image/jpeg', fileUrl: `https://signed.example/${encodeURIComponent(image.key)}?sig=1`, createdAt },
    ]);
    expect(w.signed.every((s) => s.minutes === 15)).toBe(true);
    expect(auditFields(w)).toEqual(['photo', 'documents']);
    const auditParams = JSON.stringify(w.queries.find((params) => params[3] === 'staff.create'));
    for (const secret of [pdf.id, pdf.key, image.id, image.key, photo.id, photo.key]) expect(auditParams).not.toContain(secret);
  });

  it('BR-299g: an upload already attached to another staff record is 409 CONFLICT on its field (photo or document)', async () => {
    const taken = (constraint: string) => Object.assign(new Error('duplicate key'), { code: '23505', constraint });
    const doc = upload('staff_document', PDF);
    const docSvc = world({
      activeWarehouseExists: async () => true,
      insertStaff: async () => staffRecord,
      insertStaffAttachment: async () => { throw taken('uq_warehouse_staff_attachments_upload'); },
    }, [doc]);
    const docError = await rejects(docSvc.svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), documents: [{ docType: 'OTHER', uploadId: doc.id }] })));
    expect(docError.code).toBe('CONFLICT');
    expect(docError.status).toBe(409);
    expect(Object.keys(docError.errors ?? {})).toEqual(['body.documents.0.uploadId']);

    const photo = upload('staff_photo', JPEG);
    const photoSvc = world({ activeWarehouseExists: async () => true, insertStaff: async () => { throw taken('uq_warehouse_staff_photo_key'); } }, [photo]);
    const photoError = await rejects(photoSvc.svc.createStaff(scope, createStaffBody.parse({ ...validStaff, warehouseId: newId(), photoUploadId: photo.id })));
    expect(photoError.code).toBe('CONFLICT');
    expect(Object.keys(photoError.errors ?? {})).toEqual(['body.photoUploadId']);
  });

  it('BR-299h: PATCH photoUploadId sets or replaces the photo (validated as on create), null removes it, omitted leaves it, the same photo again writes nothing; the audit row says "photo" only', async () => {
    const oldPhoto = upload('staff_photo', JPEG);
    const newPhoto = upload('staff_photo', JPEG);
    const run = async (storedKey: string | null, body: Record<string, unknown>) => {
      let patch: Record<string, unknown> | undefined;
      const w = world({
        findStaffById: async () => staffRecord,
        findStaffDetail: async () => detailRecord({ photoKey: storedKey }),
        updateStaff: async (_db, _id, p) => { patch = p as Record<string, unknown>; return staffRecord; },
      }, [oldPhoto, newPhoto, upload('staff_document', JPEG)]);
      const error = await w.svc.updateStaff(scope, staffRecord.id, updateStaffBody.parse(body)).then(() => null, (e: unknown) => e as AppError);
      return { patch, error, w };
    };
    const replaced = await run(oldPhoto.key, { photoUploadId: newPhoto.id });
    expect(replaced.patch).toEqual({ photoKey: newPhoto.key });
    expect(replaced.w.sanitized).toEqual([newPhoto.key]);
    expect(auditFields(replaced.w)).toEqual(['photo']);
    expect(JSON.stringify(replaced.w.queries)).not.toContain(newPhoto.key);
    expect((await run(oldPhoto.key, { photoUploadId: null })).patch).toEqual({ photoKey: null });
    expect((await run(null, { photoUploadId: null })).patch).toBeUndefined();
    expect((await run(oldPhoto.key, { city: 'Ooty' })).patch).toEqual({ city: 'Ooty' });
    expect((await run(oldPhoto.key, { photoUploadId: oldPhoto.id })).patch).toBeUndefined();
    const notMine = await run(null, { photoUploadId: newId() });
    expect(notMine.patch).toBeUndefined();
    expect(Object.keys(notMine.error?.errors ?? {})).toEqual(['body.photoUploadId']);
  });
});

// ===========================================================================
// 2. Service, against a real database (rolled back)
// ===========================================================================
class RollbackFixture extends Error {}

/** Resolves true when the module-14 tables exist; throws loudly when a configured database lacks them. */
const dbReady = (): Promise<boolean> => requireDatabaseTables('warehouse_staff', 'staff_attendance', 'staff_attendance_history');

/** An `it` that runs only against a migrated database and says so visibly when it cannot. */
function dbIt(name: string, fn: () => Promise<void>): void {
  it(name, async (ctx) => {
    if (!(await dbReady())) return ctx.skip();
    await fn();
  });
}

// 2026-03-10 20:00 UTC is 2026-03-11 01:30 in Asia/Kolkata: "today" for the service is the 11th.
const NOW = new Date('2026-03-10T20:00:00Z');
const TODAY = '2026-03-11';

interface World {
  tx: Executor;
  whA: string;
  whB: string;
  adminId: string;
  svc: RouteLikeService;
  /**
   * Scopes: a Main admin confined to warehouse A (an assigned warehouse), a Main admin with no
   * warehouse (all four, confirmed by the owner 2026-10-11), the Super Admin, and (BR-84q, owner
   * instruction 2026-12-11) a Sub Warehouse Admin of warehouse A, which reads and marks its own
   * warehouse only and only today.
   */
  mainA: (permission?: string) => ResolvedScope;
  main: (permission?: string) => ResolvedScope;
  sa: (permission?: string) => ResolvedScope;
  subA: (permission?: string) => ResolvedScope;
}

async function inRolledBackTx(fn: (world: World) => Promise<void>): Promise<void> {
  const { withTransaction } = await import('../../db/pool.js');
  await withTransaction(async (tx) => {
    const adminId = await insertUser(tx, 'ADMIN', 'CI staff admin');
    const warehouse = async (): Promise<string> => {
      const id = newId();
      await tx.query(`INSERT INTO warehouses (id, code, name) VALUES ($1, $2, 'Fixture Warehouse')`, [id, `WH-G6-${id.slice(0, 8)}`]);
      return id;
    };
    const [whA, whB] = [await warehouse(), await warehouse()];

    // The service's own transaction becomes a savepoint: a throw rolls back only that unit of work.
    let savepoints = 0;
    const runTx = async <T>(work: (executor: Executor) => Promise<T>): Promise<T> => {
      const name = `sp_${(savepoints += 1)}`;
      await tx.query(`SAVEPOINT ${name}`);
      try {
        const result = await work(tx);
        await tx.query(`RELEASE SAVEPOINT ${name}`);
        return result;
      } catch (error) {
        await tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
        throw error;
      }
    };
    const svc = routeLike(createWarehouseStaffService({ repo: warehouseStaffRepo, db: tx, runTx, now: () => NOW }));
    await fn({
      tx,
      whA,
      whB,
      adminId,
      svc,
      mainA: (permission = 'admin.staff.attendance.mark') =>
        aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [whA], permission, userId: adminId }),
      main: (permission = 'admin.staff.manage') =>
        aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, permission, userId: adminId }),
      sa: (permission = 'admin.staff.manage') =>
        aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission, userId: adminId }),
      subA: (permission = 'admin.staff.attendance.mark') =>
        aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [whA], permission, userId: adminId }),
    });
    throw new RollbackFixture();
  }).catch((error: unknown) => {
    if (!(error instanceof RollbackFixture)) throw error;
  });
}

const addStaff = (w: World, warehouseId: string, fullName: string, extra: { phone?: string; designation?: string } = {}) =>
  w.svc.createStaff(w.main(), { fullName, designation: extra.designation ?? 'Loader', joinedOn: '2026-01-15', status: 'ACTIVE', warehouseId, ...(extra.phone === undefined ? {} : { phone: extra.phone }) });

const auditRows = async (tx: Executor, entityId: string) =>
  (
    await tx.query<{
      action_code: string;
      actor_id: string;
      actor_role: string;
      warehouse_id: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
      changed_fields: string[] | null;
    }>(
      `SELECT action_code, actor_id, actor_role, warehouse_id, before, after, changed_fields
         FROM audit_log WHERE entity_id = $1 ORDER BY created_at, (before IS NOT NULL), action_code`,
      [entityId],
    )
  ).rows;

const count = async (tx: Executor, sql: string, params: unknown[] = []): Promise<number> =>
  Number((await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM (${sql}) q`, params)).rows[0]!.n);

async function rejects(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('expected the call to be rejected, but it resolved');
}

describeIfDatabase('Warehouse staff and attendance service (PostgreSQL)', () => {
  // ---- BR-83 ---------------------------------------------------------------
  dbIt('BR-83c: creating staff returns a STF- code and ACTIVE status, makes NO user row, and writes one masked staff.create audit row naming actor, role and warehouse', async () => {
    await inRolledBackTx(async (w) => {
      const users = await count(w.tx, `SELECT 1 FROM users`);
      const staff = await addStaff(w, w.whA, 'Karthik Secret', { phone: '+919876543210', designation: 'Forklift Operator' });
      expect(staff).toMatchObject({ warehouseId: w.whA, fullName: 'Karthik Secret', designation: 'Forklift Operator', phone: '+919876543210', joinedOn: '2026-01-15', status: 'ACTIVE', updatedAt: null });
      expect(staff.staffCode).toMatch(/^STF-\d{4,}$/);
      // Floor staff are not users: no login, no password, no user row.
      expect(await count(w.tx, `SELECT 1 FROM users`)).toBe(users);

      const audits = await auditRows(w.tx, staff.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ action_code: 'staff.create', actor_id: w.adminId, actor_role: RoleCode.MAIN_WH_ADMIN, warehouse_id: w.whA, before: null });
      expect(audits[0]!.after).toEqual({ id: staff.id, staffCode: staff.staffCode, warehouseId: w.whA, status: 'ACTIVE' });
      const raw = JSON.stringify(audits);
      for (const secret of ['Karthik', 'Secret', '9876543210', 'Forklift']) expect(raw).not.toContain(secret);
    });
  });

  dbIt('BR-83d: an actor with no warehouse must name one (422), an unknown warehouse is 422, a confined actor naming another warehouse gets 404, and a confined actor defaults to its own', async () => {
    await inRolledBackTx(async (w) => {
      const noWarehouse = await rejects(w.svc.createStaff(w.main(), { ...validStaffInput(), }));
      expect(noWarehouse.code).toBe('VALIDATION_FAILED');
      const unknown = await rejects(w.svc.createStaff(w.main(), { ...validStaffInput(), warehouseId: newId() }));
      expect(unknown.code).toBe('VALIDATION_FAILED');
      const confinedMain = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [w.whA], permission: 'admin.staff.manage', userId: w.adminId });
      const other = await rejects(w.svc.createStaff(confinedMain, { ...validStaffInput(), warehouseId: w.whB }));
      expect(other.code).toBe('NOT_FOUND');
      const own = await w.svc.createStaff(confinedMain, validStaffInput());
      expect(own.warehouseId).toBe(w.whA);
      expect(await count(w.tx, `SELECT 1 FROM warehouse_staff WHERE warehouse_id = $1`, [w.whB])).toBe(0);
    });
  });

  dbIt('BR-83e: an admin confined to one warehouse (a Main admin with an assigned warehouse) lists and reads only that warehouse (another warehouse id is 404), an unconfined Main and the Super Admin see both, and the search escapes LIKE wildcards', async () => {
    await inRolledBackTx(async (w) => {
      const a1 = await addStaff(w, w.whA, 'Anil A');
      const b1 = await addStaff(w, w.whB, 'Bala B');
      await addStaff(w, w.whA, '100% Raju');
      const readA = w.mainA('admin.staff.list_view');

      const confinedList = await w.svc.listStaff(readA, { limit: 50 });
      expect(confinedList.items.map((s) => s.warehouseId)).toEqual([w.whA, w.whA]);
      expect(confinedList.items.map((s) => s.id)).toContain(a1.id);
      expect(confinedList.items.map((s) => s.id)).not.toContain(b1.id);

      expect((await rejects(w.svc.getStaff(readA, b1.id))).code).toBe('NOT_FOUND');
      expect((await w.svc.getStaff(readA, a1.id)).id).toBe(a1.id);
      expect((await rejects(w.svc.listStaff(readA, { limit: 50, warehouseId: w.whB }))).code).toBe('NOT_FOUND');

      for (const scope of [w.main('admin.staff.list_view'), w.sa('admin.staff.list_view')]) {
        const inA = await w.svc.listStaff(scope, { limit: 100, warehouseId: w.whA });
        const inB = await w.svc.listStaff(scope, { limit: 100, warehouseId: w.whB });
        expect(inA.items.map((s) => s.id)).toContain(a1.id);
        expect(inB.items.map((s) => s.id)).toEqual([b1.id]);
        expect((await w.svc.getStaff(scope, b1.id)).warehouseId).toBe(w.whB);
      }

      // "%" is a literal: "100%" must not match every name.
      const pct = await w.svc.listStaff(w.main('admin.staff.list_view'), { limit: 50, warehouseId: w.whA, q: '100%' });
      expect(pct.items.map((s) => s.fullName)).toEqual(['100% Raju']);
      const byCode = await w.svc.listStaff(w.main('admin.staff.list_view'), { limit: 50, q: a1.staffCode.toLowerCase() });
      expect(byCode.items.map((s) => s.id)).toEqual([a1.id]);
    });
  });

  dbIt('BR-84r: the `q` search of a Sub Warehouse Admin\'s limited roster matches the staff NAME only, never the staff code (no probing codes), while a caller with full access still finds staff by code', async () => {
    await inRolledBackTx(async (w) => {
      const mine = await addStaff(w, w.whA, 'Sub Findable');
      const other = await addStaff(w, w.whA, 'Zed Other');
      const sub = w.subA('admin.staff.list_view');

      // By name: found, and the row is the limited shape.
      expect((await w.svc.listStaff(sub, listStaffQuery.parse({ q: 'Findable' }))).items).toEqual([{ id: mine.id, fullName: 'Sub Findable', designation: expect.any(String) }]);
      // By the full code, a code fragment and the code in lower case: nothing, even though the row is in its own warehouse.
      for (const probe of [mine.staffCode, mine.staffCode.slice(0, 6), mine.staffCode.toLowerCase(), other.staffCode]) {
        expect((await w.svc.listStaff(sub, listStaffQuery.parse({ q: probe }))).items, probe).toEqual([]);
      }
      // Full access keeps today's behaviour: the same code finds the same person.
      const full = await w.svc.listStaff(w.main('admin.staff.list_view'), listStaffQuery.parse({ q: mine.staffCode.toLowerCase() }));
      expect(full.items.map((s) => s.id)).toEqual([mine.id]);
      const superFull = await w.svc.listStaff(w.sa('admin.staff.list_view'), listStaffQuery.parse({ q: mine.staffCode }));
      expect(superFull.items.map((s) => s.id)).toEqual([mine.id]);
    });
  });

  dbIt('BR-83f: the list pages in name order with a cursor, never repeating or skipping a row, and a forged cursor is 422', async () => {
    await inRolledBackTx(async (w) => {
      for (const name of ['Dev', 'Anil', 'Chandra', 'Bala', 'Esha']) await addStaff(w, w.whA, name);
      const scope = w.main('admin.staff.list_view');
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await w.svc.listStaff(scope, { limit: 2, warehouseId: w.whA, ...(cursor === undefined ? {} : { cursor }) });
        seen.push(...page.items.map((s) => s.fullName));
        cursor = page.page.nextCursor ?? undefined;
        pages += 1;
      } while (cursor !== undefined);
      expect(seen).toEqual(['Anil', 'Bala', 'Chandra', 'Dev', 'Esha']);
      expect(pages).toBe(3);
      expect((await rejects(w.svc.listStaff(scope, { limit: 2, cursor: 'garbage' }))).code).toBe('VALIDATION_FAILED');
      const forged = Buffer.from(JSON.stringify(['x', 'not-a-uuid']), 'utf8').toString('base64url');
      expect((await rejects(w.svc.listStaff(scope, { limit: 2, cursor: forged }))).code).toBe('VALIDATION_FAILED');
    });
  });

  dbIt('BR-83g: update changes only the given fields (phone null clears), audits field NAMES only with masked images, and replaying the same PATCH writes nothing', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Meena Private', { phone: '+919811122233' });
      const updated = await w.svc.updateStaff(w.main(), staff.id, { designation: 'Packer', phone: '+919899988877' });
      expect(updated).toMatchObject({ designation: 'Packer', phone: '+919899988877', fullName: 'Meena Private', status: 'ACTIVE' });
      expect(updated.updatedAt).not.toBeNull();

      const [, update] = await auditRows(w.tx, staff.id);
      expect(update).toMatchObject({ action_code: 'staff.update', before: { status: 'ACTIVE' }, after: { status: 'ACTIVE' } });
      expect([...update!.changed_fields!].sort()).toEqual(['designation', 'phone']);
      const raw = JSON.stringify(await auditRows(w.tx, staff.id));
      for (const secret of ['Meena', 'Private', '9811122233', '9899988877', 'Packer']) expect(raw).not.toContain(secret);

      // Same PATCH again: no change, no new audit row.
      const replay = await w.svc.updateStaff(w.main(), staff.id, { designation: 'Packer', phone: '+919899988877' });
      expect(replay.updatedAt).toBe(updated.updatedAt);
      expect(await auditRows(w.tx, staff.id)).toHaveLength(2);

      const cleared = await w.svc.updateStaff(w.main(), staff.id, { phone: null });
      expect(cleared.phone).toBeNull();
      expect((await rejects(w.svc.updateStaff(w.main(), newId(), { designation: 'X' }))).code).toBe('NOT_FOUND');
      const confinedB = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [w.whB], permission: 'admin.staff.manage', userId: w.adminId });
      expect((await rejects(w.svc.updateStaff(confinedB, staff.id, { designation: 'X' }))).code).toBe('NOT_FOUND');
    });
  });

  dbIt('BR-83h: deactivating is soft and idempotent (one audit row), the row stays readable and listed as INACTIVE, other warehouses see 404, and a PATCH can reactivate it', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Ravi Leaving');
      const confinedB = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [w.whB], permission: 'admin.staff.manage', userId: w.adminId });
      expect((await rejects(w.svc.deactivateStaff(confinedB, staff.id))).code).toBe('NOT_FOUND');
      expect((await w.svc.getStaff(w.main('admin.staff.list_view'), staff.id)).status).toBe('ACTIVE');

      const off = await w.svc.deactivateStaff(w.main(), staff.id);
      expect(off.status).toBe('INACTIVE');
      const again = await w.svc.deactivateStaff(w.main(), staff.id);
      expect(again.status).toBe('INACTIVE');
      const audits = await auditRows(w.tx, staff.id);
      expect(audits.map((a) => a.action_code)).toEqual(['staff.create', 'staff.deactivate']);
      expect(audits[1]).toMatchObject({ before: { status: 'ACTIVE' }, after: { status: 'INACTIVE' }, changed_fields: ['status'] });
      expect(JSON.stringify(audits)).not.toContain('Ravi');

      const read = w.main('admin.staff.list_view');
      expect((await w.svc.getStaff(read, staff.id)).status).toBe('INACTIVE');
      const inactive = await w.svc.listStaff(read, { limit: 50, warehouseId: w.whA, status: 'INACTIVE' });
      expect(inactive.items.map((s) => s.id)).toEqual([staff.id]);
      expect((await w.svc.listStaff(read, { limit: 50, warehouseId: w.whA, status: 'ACTIVE' })).items).toEqual([]);

      const back = await w.svc.updateStaff(w.main(), staff.id, { status: 'ACTIVE' });
      expect(back.status).toBe('ACTIVE');
      expect((await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), staff.id, TODAY, { status: 'PRESENT' })).created).toBe(true);
    });
  });

  dbIt('BR-83i: the database itself rejects a malformed phone, a blank name, an unknown status, an unknown warehouse and a duplicate staff code', async () => {
    await inRolledBackTx(async (w) => {
      const insert = (overrides: Record<string, unknown>) => {
        const row = { warehouse_id: w.whA, full_name: 'Direct', designation: 'Loader', phone: null, joined_on: '2026-01-01', status: 'ACTIVE', staff_code: `STF-X${newId().slice(0, 6)}`, ...overrides };
        return w.tx.query(
          `INSERT INTO warehouse_staff (warehouse_id, full_name, designation, phone, joined_on, status, staff_code) VALUES ($1,$2,$3,$4,$5::date,$6,$7)`,
          [row.warehouse_id, row.full_name, row.designation, row.phone, row.joined_on, row.status, row.staff_code],
        );
      };
      const refused = async (overrides: Record<string, unknown>): Promise<void> => {
        await w.tx.query('SAVEPOINT direct');
        await expect(insert(overrides)).rejects.toThrow();
        await w.tx.query('ROLLBACK TO SAVEPOINT direct');
      };
      await insert({});
      await refused({ phone: 'abc' });
      await refused({ phone: '12345' });
      await refused({ full_name: '  ' });
      await refused({ status: 'DELETED' });
      await refused({ warehouse_id: newId() });
      const existing = await addStaff(w, w.whA, 'Has Code');
      await refused({ staff_code: existing.staffCode });
    });
  });

  // ---- BR-84 ---------------------------------------------------------------
  dbIt('BR-84c: marking creates ONE row, a history CREATED row and one masked audit row; a re-mark updates that row in place (still one row), keeps both values in history and updates marked_by', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Priya Hidden');
      const other = await insertUser(w.tx, 'ADMIN', 'Second admin');
      const first = await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-09', { status: 'PRESENT', checkIn: '2026-03-09T09:02:00+05:30', note: 'secret note text' });
      expect(first.created).toBe(true);
      expect(first.attendance).toMatchObject({ staffId: staff.id, staffName: 'Priya Hidden', warehouseId: w.whA, workDate: '2026-03-09', status: 'PRESENT', checkIn: '2026-03-09T03:32:00.000Z', checkOut: null, note: 'secret note text', markedBy: w.adminId, updatedAt: null });

      const correction = await w.svc.markAttendance(
        { ...w.mainA(), userId: other },
        staff.id,
        '2026-03-09',
        { status: 'ABSENT' },
      );
      expect(correction.created).toBe(false);
      expect(correction.attendance).toMatchObject({ id: first.attendance.id, status: 'ABSENT', checkIn: null, note: null, markedBy: other });
      expect(correction.attendance.updatedAt).not.toBeNull();
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1 AND work_date = '2026-03-09'`, [staff.id])).toBe(1);

      const history = (await w.svc.attendanceHistory(w.mainA('admin.staff.attendance.view'), staff.id, '2026-03-09')).items;
      expect(history.map((h) => h.action)).toEqual(['CREATED', 'UPDATED']);
      expect(history[0]).toMatchObject({ fromStatus: null, toStatus: 'PRESENT', toCheckIn: '2026-03-09T03:32:00.000Z', toNote: 'secret note text', changedBy: w.adminId });
      expect(history[1]).toMatchObject({ fromStatus: 'PRESENT', fromCheckIn: '2026-03-09T03:32:00.000Z', fromNote: 'secret note text', toStatus: 'ABSENT', toCheckIn: null, toNote: null, changedBy: other });

      const audits = await auditRows(w.tx, first.attendance.id);
      expect(audits.map((a) => a.action_code)).toEqual(['staff.attendance.mark', 'staff.attendance.mark']);
      expect(audits[0]).toMatchObject({ actor_role: RoleCode.MAIN_WH_ADMIN, warehouse_id: w.whA, before: null });
      expect(audits[0]!.after).toEqual({ id: first.attendance.id, staffId: staff.id, warehouseId: w.whA, workDate: '2026-03-09', status: 'PRESENT' });
      expect(audits[1]).toMatchObject({ before: { status: 'PRESENT' }, after: { status: 'ABSENT' } });
      expect([...audits[1]!.changed_fields!].sort()).toEqual(['checkIn', 'note', 'status']);
      const raw = JSON.stringify(audits);
      for (const secret of ['Priya', 'Hidden', 'secret note text']) expect(raw).not.toContain(secret);
    });
  });

  dbIt('BR-84d: replaying the same mark is safe: no update, no new history row, no new audit row, updated_at stays null', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Replay Person');
      const body = { status: 'PRESENT' as const, checkIn: '2026-03-09T09:00:00+05:30', checkOut: '2026-03-09T18:00:00+05:30' };
      const first = await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-09', body);
      const replay = await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-09', body);
      expect(replay.created).toBe(false);
      expect(replay.attendance).toEqual(first.attendance);
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance_history WHERE attendance_id = $1`, [first.attendance.id])).toBe(1);
      expect(await auditRows(w.tx, first.attendance.id)).toHaveLength(1);
      // A different instant that is the same moment (UTC vs +05:30) is the same value.
      const sameMoment = await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-09', { ...body, checkIn: '2026-03-09T03:30:00Z' });
      expect(sameMoment.attendance.updatedAt).toBeNull();
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance_history WHERE attendance_id = $1`, [first.attendance.id])).toBe(1);
    });
  });

  dbIt('BR-84e: the history table is append-only (UPDATE, DELETE and TRUNCATE are refused by the database), and a direct UPDATE of an attendance row still leaves a history row', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Ledger Person');
      const marked = await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-09', { status: 'PRESENT' });
      for (const sql of [
        `UPDATE staff_attendance_history SET to_status = 'ABSENT'`,
        `DELETE FROM staff_attendance_history`,
        `TRUNCATE staff_attendance_history`,
      ]) {
        await w.tx.query('SAVEPOINT append_only');
        await expect(w.tx.query(sql), sql).rejects.toThrow();
        await w.tx.query('ROLLBACK TO SAVEPOINT append_only');
      }
      // A hand-written fix cannot skip the trail either.
      await w.tx.query(`UPDATE staff_attendance SET status = 'LEAVE' WHERE id = $1`, [marked.attendance.id]);
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance_history WHERE attendance_id = $1 AND to_status = 'LEAVE' AND from_status = 'PRESENT'`, [marked.attendance.id])).toBe(1);
    });
  });

  dbIt('BR-84f: a future day is 422 and writes nothing; "today" is the Asia/Kolkata date (01:30 on the 11th IST is still the 10th UTC)', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Clock Person');
      const err = await rejects(w.svc.markAttendance(w.mainA(), staff.id, '2026-03-12', { status: 'PRESENT' }));
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [staff.id])).toBe(0);
      // Today in Kolkata is accepted although the UTC date is still the 10th.
      expect((await w.svc.markAttendance(w.mainA(), staff.id, TODAY, { status: 'PRESENT' })).created).toBe(true);
      expect((await rejects(w.svc.markAttendanceBulk(w.mainA(), '2026-03-12', { entries: [{ staffId: staff.id, status: 'LEAVE' }] }))).code).toBe('VALIDATION_FAILED');
      // A date no later than today in the past is fine.
      expect((await w.svc.markAttendance(w.mainA(), staff.id, '2020-01-01', { status: 'LEAVE' })).created).toBe(true);
    });
  });

  // A Sub correcting TODAY (a status change) was allowed here until the user instruction of
  // 2026-12-11 ("sub warehouse admin can't do attendance correction"); that is now BR-84t below.
  dbIt('BR-84q: a Sub Warehouse Admin marks its own warehouse TODAY (create, replay) but a past day is 403 ATTENDANCE_PAST_DAY_LOCKED, single or bulk, with nothing written; Main and Super still correct past days', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Sub Today');
      const first = await w.svc.markAttendance(w.subA(), staff.id, TODAY, { status: 'PRESENT' });
      expect(first.created).toBe(true);
      // BR-84r: the Sub's mark response is the limited shape (no warehouse, row id or timestamps).
      expect(first.attendance).toEqual({ staffId: staff.id, staffName: 'Sub Today', designation: expect.any(String), workDate: TODAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null });
      const replay = await w.svc.markAttendance(w.subA(), staff.id, TODAY, { status: 'PRESENT' });
      expect(replay.created).toBe(false);
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1 AND updated_at IS NULL`, [staff.id])).toBe(1);
      const bulkToday = await w.svc.markAttendanceBulk(w.subA(), TODAY, { entries: [{ staffId: staff.id, status: 'PRESENT' }] });
      expect(bulkToday).toMatchObject({ updated: 0, created: 0, unchanged: 1 });

      const before = await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [staff.id]);
      const audits = (await auditRows(w.tx, first.attendance.id)).length;
      for (const day of ['2026-03-10', '2026-01-01']) {
        const one = await rejects(w.svc.markAttendance(w.subA(), staff.id, day, { status: 'PRESENT' }));
        expect(one.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
        expect(one.status).toBe(403);
        const bulk = await rejects(w.svc.markAttendanceBulk(w.subA(), day, { entries: [{ staffId: staff.id, status: 'PRESENT' }] }));
        expect(bulk.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
      }
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [staff.id])).toBe(before);
      expect(await auditRows(w.tx, first.attendance.id)).toHaveLength(audits);
      // A future day is still 422 for Sub.
      expect((await rejects(w.svc.markAttendance(w.subA(), staff.id, '2026-03-12', { status: 'PRESENT' }))).code).toBe('VALIDATION_FAILED');
      // Unchanged for the roles that hold admin.staff.attendance.correct.
      expect((await w.svc.markAttendance(w.mainA(), staff.id, '2026-03-10', { status: 'PRESENT' })).created).toBe(true);
      expect((await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), staff.id, '2026-03-09', { status: 'PRESENT' })).created).toBe(true);
      expect((await w.svc.markAttendance(w.sa('admin.staff.attendance.mark'), staff.id, '2026-03-10', { status: 'ABSENT' })).created).toBe(false);
    });
  });

  dbIt('BR-84t: a Sub Warehouse Admin first-marks, checks in and checks out TODAY, but changing a recorded status, time or note is 403 ATTENDANCE_CORRECTION_LOCKED with no row, history or audit change; an identical replay is a no-op; a bulk touching a marked row is refused whole; Main and Super still correct', async () => {
    await inRolledBackTx(async (w) => {
      const at = (hhmm: string): string => new Date(`${TODAY}T${hhmm}:00+05:30`).toISOString();
      const a = await addStaff(w, w.whA, 'Sub Flow A');
      const b = await addStaff(w, w.whA, 'Sub Flow B');
      const fresh = await addStaff(w, w.whA, 'Sub Flow Fresh');
      // Day-flow: first mark, then the missing check-in, then the missing check-out.
      const first = await w.svc.markAttendance(w.subA(), a.id, TODAY, { status: 'PRESENT' });
      expect(first.created).toBe(true);
      expect((await w.svc.markAttendance(w.subA(), a.id, TODAY, { status: 'PRESENT', checkIn: at('09:00') })).attendance.checkIn).toBe(at('09:00'));
      const out = await w.svc.markAttendance(w.subA(), a.id, TODAY, { status: 'PRESENT', checkIn: at('09:00'), checkOut: at('18:00') });
      expect(out.attendance).toMatchObject({ status: 'PRESENT', checkIn: at('09:00'), checkOut: at('18:00') });
      expect((await w.svc.markAttendance(w.subA(), b.id, TODAY, { status: 'ABSENT' })).created).toBe(true);

      const snapshot = async (): Promise<string> =>
        JSON.stringify({
          rows: (await w.tx.query(`SELECT staff_id, status, check_in, check_out, note, updated_at FROM staff_attendance WHERE staff_id = ANY($1::uuid[]) ORDER BY staff_id`, [[a.id, b.id, fresh.id]])).rows,
          history: await count(w.tx, `SELECT 1 FROM staff_attendance_history WHERE staff_id = ANY($1::uuid[])`, [[a.id, b.id, fresh.id]]),
          audit: await count(w.tx, `SELECT 1 FROM audit_log WHERE action_code = 'staff.attendance.mark' AND actor_id = $1`, [w.adminId]),
        });
      const before = await snapshot();
      for (const [staffId, body] of [
        [a.id, { status: 'ABSENT' }],
        [b.id, { status: 'PRESENT' }],
        [b.id, { status: 'LEAVE' }],
        [a.id, { status: 'PRESENT', checkIn: at('08:30'), checkOut: at('18:00') }],
        [a.id, { status: 'PRESENT', checkIn: at('09:00'), checkOut: at('19:00') }],
        [a.id, { status: 'PRESENT', checkIn: at('09:00') }],
        [a.id, { status: 'PRESENT' }],
      ] as const) {
        const err = await rejects(w.svc.markAttendance(w.subA(), staffId, TODAY, body));
        expect(err.code, JSON.stringify(body)).toBe('ATTENDANCE_CORRECTION_LOCKED');
        expect(err.status).toBe(403);
      }
      // Bulk: the unmarked entry first, then one that changes a marked row; neither is kept.
      const bulk = await rejects(w.svc.markAttendanceBulk(w.subA(), TODAY, { entries: [{ staffId: fresh.id, status: 'PRESENT' }, { staffId: b.id, status: 'PRESENT' }] }));
      expect(bulk.code).toBe('ATTENDANCE_CORRECTION_LOCKED');
      expect(await snapshot()).toBe(before);

      // An identical replay (single and bulk) is a no-op, never a 403.
      expect((await w.svc.markAttendance(w.subA(), a.id, TODAY, { status: 'PRESENT', checkIn: at('09:00'), checkOut: at('18:00') })).created).toBe(false);
      expect(await w.svc.markAttendanceBulk(w.subA(), TODAY, { entries: [{ staffId: b.id, status: 'ABSENT' }] })).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
      expect(await snapshot()).toBe(before);
      // "Mark unmarked as Present" touches only the unmarked member and is allowed.
      expect(await w.svc.markAttendanceBulk(w.subA(), TODAY, { entries: [{ staffId: fresh.id, status: 'PRESENT' }] })).toMatchObject({ created: 1 });

      // Main and Super Admin hold admin.staff.attendance.correct and still correct today.
      expect((await w.svc.markAttendance(w.mainA(), b.id, TODAY, { status: 'PRESENT' })).attendance.status).toBe('PRESENT');
      expect((await w.svc.markAttendance(w.sa('admin.staff.attendance.mark'), a.id, TODAY, { status: 'ABSENT' })).attendance).toMatchObject({ status: 'ABSENT', checkIn: null, checkOut: null });
      expect(await w.svc.markAttendanceBulk(w.main('admin.staff.attendance.mark'), TODAY, { entries: [{ staffId: fresh.id, status: 'LEAVE' }] })).toMatchObject({ updated: 1 });
    });
  });

  dbIt('BR-84r: a Sub Warehouse Admin sees nothing of another warehouse: the roster, roll call, attendance list and summary hold its own warehouse only, another warehouse\'s staff is 404 on detail, mark and history, another warehouse id as a filter is 404, and a bulk mark naming one foreign staff member writes nothing', async () => {
    await inRolledBackTx(async (w) => {
      const mine = await addStaff(w, w.whA, 'Sub Mine');
      const theirs = await addStaff(w, w.whB, 'Sub Theirs');
      await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), theirs.id, TODAY, { status: 'PRESENT' });
      await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), theirs.id, '2026-03-09', { status: 'PRESENT' });
      await w.svc.markAttendance(w.subA(), mine.id, TODAY, { status: 'ABSENT' });

      const roster = await w.svc.listStaff(w.subA('admin.staff.list_view'), listStaffQuery.parse({ limit: 100 }));
      expect(roster.items.map((s) => s.id)).toContain(mine.id);
      expect(roster.items.map((s) => s.id)).not.toContain(theirs.id);
      // BR-84r: a Sub roster row is id, name and designation only.
      expect(roster.items.every((s) => Object.keys(s).sort().join() === 'designation,fullName,id')).toBe(true);
      expect((await w.svc.listStaff(w.subA('admin.staff.list_view'), listStaffQuery.parse({ q: 'Sub Theirs' }))).items).toEqual([]);
      expect((await rejects(w.svc.listStaff(w.subA('admin.staff.list_view'), listStaffQuery.parse({ warehouseId: w.whB })))).code).toBe('NOT_FOUND');
      expect(await w.svc.getStaff(w.subA('admin.staff.list_view'), mine.id)).toEqual({ id: mine.id, fullName: 'Sub Mine', designation: expect.any(String) });
      expect((await rejects(w.svc.getStaff(w.subA('admin.staff.list_view'), theirs.id))).status).toBe(404);

      const view = w.subA('admin.staff.attendance.view');
      const roll = await w.svc.rollCall(view, { date: TODAY });
      expect(roll.items.every((r) => !('warehouseId' in r) && !('staffCode' in r))).toBe(true);
      expect(roll.items.map((r) => r.staffId)).toContain(mine.id);
      expect(roll.items.map((r) => r.staffId)).not.toContain(theirs.id);
      expect((await rejects(w.svc.rollCall(view, { date: TODAY, warehouseId: w.whB }))).code).toBe('NOT_FOUND');
      const list = await w.svc.listAttendance(view, listAttendanceQuery.parse({ limit: 100 }));
      expect(list.items.every((a) => !('warehouseId' in a) && !('markedBy' in a))).toBe(true);
      expect(list.items.map((a) => a.staffId)).toContain(mine.id);
      expect(list.items.map((a) => a.staffId)).not.toContain(theirs.id);
      expect((await rejects(w.svc.listAttendance(view, listAttendanceQuery.parse({ staffId: theirs.id })))).code).toBe('NOT_FOUND');
      const summary = await w.svc.attendanceSummary(view, attendanceSummaryQuery.parse({ month: '2026-03' }));
      expect(summary.byStaff.map((s) => s.staffId)).not.toContain(theirs.id);
      expect((await rejects(w.svc.attendanceHistory(view, theirs.id, TODAY))).code).toBe('NOT_FOUND');
      expect((await w.svc.attendanceHistory(view, mine.id, TODAY)).items).toHaveLength(1);

      const cross = await rejects(w.svc.markAttendance(w.subA(), theirs.id, TODAY, { status: 'ABSENT' }));
      expect(cross.code).toBe('NOT_FOUND');
      const marksBefore = await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = ANY($1::uuid[])`, [[mine.id, theirs.id]]);
      // `mine` repeats its recorded ABSENT: changing it would be a correction (403 first, BR-84t).
      const mixed = await rejects(w.svc.markAttendanceBulk(w.subA(), TODAY, { entries: [{ staffId: mine.id, status: 'ABSENT' }, { staffId: theirs.id, status: 'ABSENT' }] }));
      expect(mixed.code).toBe('NOT_FOUND');
      // All or nothing: the own-warehouse entry before the foreign one was rolled back too.
      expect((await w.svc.rollCall(view, { date: TODAY })).items.find((r) => r.staffId === mine.id)?.attendance?.status).toBe('ABSENT');
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = ANY($1::uuid[])`, [[mine.id, theirs.id]])).toBe(marksBefore);
      expect((await w.svc.rollCall(w.main('admin.staff.attendance.view'), { date: TODAY, warehouseId: w.whB })).items.find((r) => r.staffId === theirs.id)?.attendance?.status).toBe('PRESENT');
    });
  });

  dbIt('BR-84g: a deactivated staff member cannot be marked (409, nothing written); another warehouse\'s staff is 404 for an admin confined to one warehouse and markable by an unconfined Main', async () => {
    await inRolledBackTx(async (w) => {
      const mine = await addStaff(w, w.whA, 'Mine');
      const theirs = await addStaff(w, w.whB, 'Theirs');
      await w.svc.deactivateStaff(w.main(), mine.id);
      const inactive = await rejects(w.svc.markAttendance(w.mainA(), mine.id, '2026-03-09', { status: 'PRESENT' }));
      expect(inactive.code).toBe('CONFLICT');
      expect(inactive.status).toBe(409);
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [mine.id])).toBe(0);

      const cross = await rejects(w.svc.markAttendance(w.mainA(), theirs.id, '2026-03-09', { status: 'PRESENT' }));
      expect(cross.code).toBe('NOT_FOUND');
      expect((await rejects(w.svc.markAttendance(w.mainA(), newId(), '2026-03-09', { status: 'PRESENT' }))).code).toBe('NOT_FOUND');
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [theirs.id])).toBe(0);
      expect((await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), theirs.id, '2026-03-09', { status: 'ABSENT' })).attendance.warehouseId).toBe(w.whB);
      expect((await w.svc.markAttendance(w.sa('admin.staff.attendance.mark'), theirs.id, '2026-03-08', { status: 'LEAVE' })).created).toBe(true);
    });
  });

  dbIt('BR-84h: the summary arithmetic is exact: a month of marks gives the exact per-status counts, marked = sum, unmarked days are not counted, totals add up across staff', async () => {
    await inRolledBackTx(async (w) => {
      const a = await addStaff(w, w.whA, 'Alpha');
      const b = await addStaff(w, w.whA, 'Bravo');
      const idle = await addStaff(w, w.whA, 'Idle');
      const elsewhere = await addStaff(w, w.whB, 'Elsewhere');
      const day = (n: number): string => `2026-02-${String(n).padStart(2, '0')}`;
      const plan: Array<[string, number, 'PRESENT' | 'ABSENT' | 'LEAVE']> = [];
      for (let d = 1; d <= 17; d += 1) plan.push([a.id, d, 'PRESENT']);
      for (let d = 18; d <= 21; d += 1) plan.push([a.id, d, 'ABSENT']);
      for (let d = 22; d <= 24; d += 1) plan.push([a.id, d, 'LEAVE']);
      for (let d = 1; d <= 5; d += 1) plan.push([b.id, d, 'PRESENT']);
      plan.push([b.id, 6, 'LEAVE'], [b.id, 7, 'ABSENT']);
      plan.push([elsewhere.id, 3, 'PRESENT']);
      // 2026-01-31 and 2026-03-01 sit just outside February and must not be counted.
      plan.push([a.id, 0, 'PRESENT']);
      for (const [staffId, d, status] of plan) {
        const date = d === 0 ? '2026-01-31' : day(d);
        await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), staffId, date, { status });
      }
      await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), a.id, '2026-03-01', { status: 'ABSENT' });

      const view = w.mainA('admin.staff.attendance.view');
      const month = await w.svc.attendanceSummary(view, { month: '2026-02' });
      expect(month.from).toBe('2026-02-01');
      expect(month.to).toBe('2026-02-28');
      const by = new Map(month.byStaff.map((s) => [s.staffId, s]));
      expect(by.get(a.id)).toMatchObject({ present: 17, absent: 4, leave: 3, marked: 24 });
      expect(by.get(b.id)).toMatchObject({ present: 5, absent: 1, leave: 1, marked: 7 });
      expect(by.get(idle.id)).toMatchObject({ present: 0, absent: 0, leave: 0, marked: 0 });
      expect(by.has(elsewhere.id)).toBe(false);
      expect(month.totals).toEqual({ present: 22, absent: 5, leave: 4, marked: 31 });
      expect(month.byStaff.map((s) => s.staffName)).toEqual(['Alpha', 'Bravo', 'Idle']);

      const one = await w.svc.attendanceSummary(view, { month: '2026-02', staffId: a.id });
      expect(one.byStaff).toHaveLength(1);
      expect(one.totals).toEqual({ present: 17, absent: 4, leave: 3, marked: 24 });
      const range = await w.svc.attendanceSummary(view, { from: '2026-01-31', to: '2026-03-01', staffId: a.id });
      expect(range.totals).toEqual({ present: 18, absent: 5, leave: 3, marked: 26 });
      const leap = await w.svc.attendanceSummary(w.main('admin.staff.attendance.view'), { month: '2028-02', warehouseId: w.whA });
      expect(leap.to).toBe('2028-02-29');
      // Main sees the other warehouse too.
      const mainB = await w.svc.attendanceSummary(w.main('admin.staff.attendance.view'), { month: '2026-02', warehouseId: w.whB });
      expect(mainB.totals).toEqual({ present: 1, absent: 0, leave: 0, marked: 1 });
      expect(mainB.byStaff.map((s) => s.staffId)).toEqual([elsewhere.id]);

      expect((await rejects(w.svc.attendanceSummary(view, { month: '2026-02', staffId: elsewhere.id }))).code).toBe('NOT_FOUND');
      expect((await rejects(w.svc.attendanceSummary(view, { month: '2026-02', warehouseId: w.whB }))).code).toBe('NOT_FOUND');
    });
  });

  dbIt('BR-84i: the summary and list ranges are capped by system_config staff_attendance_max_range_days (read from the database, not a literal)', async () => {
    await inRolledBackTx(async (w) => {
      const view = w.main('admin.staff.attendance.view');
      const defaults = await w.tx.query<{ value: number }>(`SELECT value FROM system_config WHERE key = 'staff_attendance_max_range_days'`);
      expect(defaults.rows[0]!.value).toBe(366);
      await w.tx.query(`UPDATE system_config SET value = '10'::jsonb WHERE key = 'staff_attendance_max_range_days'`);
      await w.svc.attendanceSummary(view, { from: '2026-02-01', to: '2026-02-11' });
      expect((await rejects(w.svc.attendanceSummary(view, { from: '2026-02-01', to: '2026-02-12' }))).code).toBe('VALIDATION_FAILED');
      await w.svc.listAttendance(view, { from: '2026-02-01', to: '2026-02-11', limit: 20 });
      expect((await rejects(w.svc.listAttendance(view, { from: '2026-02-01', to: '2026-02-12', limit: 20 }))).code).toBe('VALIDATION_FAILED');
      // A month is never subject to the cap.
      await w.svc.attendanceSummary(view, { month: '2026-01' });
    });
  });

  dbIt('BR-84j: a bulk mark is all-or-nothing: a deactivated or unknown staff member in the batch rolls every earlier entry back (rows, history and audit), and a good batch reports created, updated and unchanged', async () => {
    await inRolledBackTx(async (w) => {
      const s1 = await addStaff(w, w.whA, 'Bulk One');
      const s2 = await addStaff(w, w.whA, 'Bulk Two');
      const gone = await addStaff(w, w.whA, 'Bulk Gone');
      const s4 = await addStaff(w, w.whA, 'Bulk Four');
      await w.svc.deactivateStaff(w.main(), gone.id);

      const bad409 = await rejects(
        w.svc.markAttendanceBulk(w.mainA(), '2026-03-09', { entries: [{ staffId: s1.id, status: 'PRESENT' }, { staffId: s2.id, status: 'ABSENT' }, { staffId: gone.id, status: 'PRESENT' }] }),
      );
      expect(bad409.code).toBe('CONFLICT');
      const bad404 = await rejects(
        w.svc.markAttendanceBulk(w.mainA(), '2026-03-09', { entries: [{ staffId: s1.id, status: 'PRESENT' }, { staffId: newId(), status: 'PRESENT' }] }),
      );
      expect(bad404.code).toBe('NOT_FOUND');
      for (const table of ['staff_attendance', 'staff_attendance_history']) {
        expect(await count(w.tx, `SELECT 1 FROM ${table} WHERE staff_id = ANY($1::uuid[])`, [[s1.id, s2.id]]), table).toBe(0);
      }
      expect(await count(w.tx, `SELECT 1 FROM audit_log WHERE action_code = 'staff.attendance.mark' AND warehouse_id = $1`, [w.whA])).toBe(0);

      await w.svc.markAttendance(w.mainA(), s4.id, '2026-03-09', { status: 'ABSENT' });
      const ok = await w.svc.markAttendanceBulk(w.mainA(), '2026-03-09', {
        entries: [{ staffId: s1.id, status: 'PRESENT' }, { staffId: s2.id, status: 'LEAVE' }, { staffId: s4.id, status: 'PRESENT' }],
      });
      expect(ok).toMatchObject({ date: '2026-03-09', created: 2, updated: 1, unchanged: 0 });
      expect(ok.items.map((i) => i.status)).toEqual(['PRESENT', 'LEAVE', 'PRESENT']);
      const replay = await w.svc.markAttendanceBulk(w.mainA(), '2026-03-09', {
        entries: [{ staffId: s1.id, status: 'PRESENT' }, { staffId: s2.id, status: 'LEAVE' }, { staffId: s4.id, status: 'PRESENT' }],
      });
      expect(replay).toMatchObject({ created: 0, updated: 0, unchanged: 3 });
      expect(await count(w.tx, `SELECT 1 FROM staff_attendance_history WHERE staff_id = ANY($1::uuid[])`, [[s1.id, s2.id, s4.id]])).toBe(4);
    });
  });

  dbIt('BR-84k: the roll call lists the active staff with their mark or null (not marked yet), counts every bucket, keeps a later-deactivated person on the days they have a record, and is confined to the warehouse of an admin assigned to one', async () => {
    await inRolledBackTx(async (w) => {
      const p = await addStaff(w, w.whA, 'Roll Present');
      const a = await addStaff(w, w.whA, 'Roll Absent');
      const l = await addStaff(w, w.whA, 'Roll Leave');
      await addStaff(w, w.whA, 'Roll Unmarked');
      const left = await addStaff(w, w.whA, 'Roll Left');
      const leftNever = await addStaff(w, w.whA, 'Roll Never');
      const other = await addStaff(w, w.whB, 'Roll Other');
      const mark = (staffId: string, status: 'PRESENT' | 'ABSENT' | 'LEAVE') => w.svc.markAttendance(w.main('admin.staff.attendance.mark'), staffId, '2026-03-09', { status });
      await mark(p.id, 'PRESENT');
      await mark(a.id, 'ABSENT');
      await mark(l.id, 'LEAVE');
      await mark(left.id, 'PRESENT');
      await w.svc.deactivateStaff(w.main(), left.id);
      await w.svc.deactivateStaff(w.main(), leftNever.id);
      await mark(other.id, 'PRESENT');

      const view = w.mainA('admin.staff.attendance.view');
      const roll = await w.svc.rollCall(view, { date: '2026-03-09' });
      expect(roll.date).toBe('2026-03-09');
      expect(roll.items.map((i) => i.staffName)).toEqual(['Roll Absent', 'Roll Leave', 'Roll Left', 'Roll Present', 'Roll Unmarked']);
      expect(roll.items.find((i) => i.staffName === 'Roll Unmarked')!.attendance).toBeNull();
      expect(roll.items.find((i) => i.staffName === 'Roll Present')!.attendance).toMatchObject({ status: 'PRESENT', checkIn: null });
      expect(roll.summary).toEqual({ present: 2, absent: 1, leave: 1, notMarked: 1, total: 5 });

      // The default date is today in Asia/Kolkata, and a day with no marks has everyone not marked.
      const today = await w.svc.rollCall(view, {});
      expect(today.date).toBe(TODAY);
      expect(today.summary).toEqual({ present: 0, absent: 0, leave: 0, notMarked: 4, total: 4 });
      expect((await rejects(w.svc.rollCall(view, { warehouseId: w.whB }))).code).toBe('NOT_FOUND');
      const main = await w.svc.rollCall(w.main('admin.staff.attendance.view'), { date: '2026-03-09', warehouseId: w.whB });
      expect(main.items.map((i) => i.staffName)).toEqual(['Roll Other']);
    });
  });

  dbIt('BR-84l: the attendance list filters by staff, status and date, counts EVERY matching row (not just the page), pages newest day first without repeats, and 404s on another warehouse\'s staff', async () => {
    await inRolledBackTx(async (w) => {
      const s = await addStaff(w, w.whA, 'List Person');
      const t = await addStaff(w, w.whA, 'List Other');
      const theirs = await addStaff(w, w.whB, 'List Elsewhere');
      for (let d = 1; d <= 5; d += 1) {
        await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), s.id, `2026-03-0${d}`, { status: d <= 3 ? 'PRESENT' : 'ABSENT' });
      }
      await w.svc.markAttendance(w.main('admin.staff.attendance.mark'), t.id, '2026-03-03', { status: 'LEAVE' });
      const view = w.mainA('admin.staff.attendance.view');

      const first = await w.svc.listAttendance(view, { staffId: s.id, limit: 2 });
      expect(first.items.map((i) => i.workDate)).toEqual(['2026-03-05', '2026-03-04']);
      expect(first.summary).toEqual({ present: 3, absent: 2, leave: 0, total: 5 });
      expect(first.page.hasMore).toBe(true);
      const dates = [...first.items.map((i) => i.workDate)];
      let cursor = first.page.nextCursor;
      while (cursor !== null) {
        const next = await w.svc.listAttendance(view, { staffId: s.id, limit: 2, cursor });
        dates.push(...next.items.map((i) => i.workDate));
        cursor = next.page.nextCursor;
      }
      expect(dates).toEqual(['2026-03-05', '2026-03-04', '2026-03-03', '2026-03-02', '2026-03-01']);

      const day = await w.svc.listAttendance(view, { from: '2026-03-03', to: '2026-03-03', limit: 20 });
      expect(day.items.map((i) => i.staffName).sort()).toEqual(['List Other', 'List Person']);
      expect(day.summary).toEqual({ present: 1, absent: 0, leave: 1, total: 2 });
      expect((await w.svc.listAttendance(view, { status: 'ABSENT', limit: 20 })).items.map((i) => i.workDate)).toEqual(['2026-03-05', '2026-03-04']);
      expect((await rejects(w.svc.listAttendance(view, { staffId: theirs.id, limit: 20 }))).code).toBe('NOT_FOUND');
      expect((await rejects(w.svc.listAttendance(view, { limit: 20, cursor: 'garbage' }))).code).toBe('VALIDATION_FAILED');
      expect((await rejects(w.svc.attendanceHistory(view, theirs.id, '2026-03-03'))).code).toBe('NOT_FOUND');
      expect((await rejects(w.svc.attendanceHistory(view, s.id, '2026-02-01'))).code).toBe('NOT_FOUND');
    });
  });

  dbIt('BR-84m: the database enforces the invariants too: one row per staff per day, times only for PRESENT, check-out after check-in, and an attendance warehouse that matches the staff member\'s', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Constraint Person');
      const insert = (overrides: Record<string, unknown>) => {
        const row = { staff_id: staff.id, warehouse_id: w.whA, work_date: '2026-03-01', status: 'PRESENT', check_in: null, check_out: null, ...overrides };
        return w.tx.query(
          `INSERT INTO staff_attendance (staff_id, warehouse_id, work_date, status, check_in, check_out, marked_by)
           VALUES ($1, $2, $3::date, $4, $5::timestamptz, $6::timestamptz, $7)`,
          [row.staff_id, row.warehouse_id, row.work_date, row.status, row.check_in, row.check_out, w.adminId],
        );
      };
      const refused = async (overrides: Record<string, unknown>): Promise<void> => {
        await w.tx.query('SAVEPOINT direct');
        await expect(insert(overrides), JSON.stringify(overrides)).rejects.toThrow();
        await w.tx.query('ROLLBACK TO SAVEPOINT direct');
      };
      await insert({});
      await refused({});
      await refused({ work_date: '2026-03-02', status: 'HALF_DAY' });
      await refused({ work_date: '2026-03-02', status: 'ABSENT', check_in: '2026-03-02T04:00:00Z' });
      await refused({ work_date: '2026-03-02', check_out: '2026-03-02T04:00:00Z' });
      await refused({ work_date: '2026-03-02', check_in: '2026-03-02T05:00:00Z', check_out: '2026-03-02T04:00:00Z' });
      await refused({ work_date: '2026-03-02', warehouse_id: w.whB });
    });
  });

  // ---- BR-295 --------------------------------------------------------------
  /** A run-unique employee id, so rows already in the database never collide with the test. */
  const empId = (): string => `T${newId().replace(/-/g, '').slice(0, 12)}`;
  const fullBody = (warehouseId: string, fullName: string, employeeId = empId()) =>
    createStaffBody.parse({ ...validStaff, fullName, warehouseId, ...FULL_PROFILE, employeeId, bankAccount: FULL_BANK, emergencyContact: FULL_EMERGENCY });

  dbIt('BR-295f: create stores every detail plus the bank account (last 4 only, number NULL) and the emergency contact in one transaction, the detail read returns them all, and the one audit row names the provided sections without any value', async () => {
    await inRolledBackTx(async (w) => {
      const employeeId = empId();
      const created = await w.svc.createStaff(w.main(), fullBody(w.whA, 'Lakshmi Secretname', employeeId));
      const expected = {
        ...FULL_PROFILE,
        employeeId,
        email: 'staff.person@example.com',
        bankAccount: { accountHolderName: 'Holder Secretname', bankName: 'State Bank of India', accountNumberLast4: '9012', ifsc: 'SBIN0001234', branchName: 'Ooty Main', accountType: 'SAVINGS' },
        emergencyContact: { name: 'Contact Secretname', relationship: 'SPOUSE', phone: '+919822233344', altPhone: '+919822233355', address: '14 Hiddenroad, Coonoor' },
      };
      expect(created).toMatchObject({ fullName: 'Lakshmi Secretname', warehouseId: w.whA, status: 'ACTIVE', ...expected });
      const read = await w.svc.getStaff(w.main('admin.staff.list_view'), created.id);
      expect(read).toEqual(created);
      expect(JSON.stringify(read)).not.toContain('123456789012');
      expect(read.bankAccount).not.toHaveProperty('accountNumber');

      const bankRow = (await w.tx.query(`SELECT account_number, account_number_last4, account_type FROM warehouse_staff_bank_accounts WHERE staff_id = $1`, [created.id])).rows;
      expect(bankRow).toEqual([{ account_number: null, account_number_last4: '9012', account_type: 'SAVINGS' }]);
      const contactRow = (await w.tx.query(`SELECT mobile, alt_mobile, address, relationship FROM warehouse_staff_emergency_contacts WHERE staff_id = $1`, [created.id])).rows;
      expect(contactRow).toEqual([{ mobile: '+919822233344', alt_mobile: '+919822233355', address: '14 Hiddenroad, Coonoor', relationship: 'SPOUSE' }]);

      const audits = await auditRows(w.tx, created.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]!.after).toEqual({ id: created.id, staffCode: created.staffCode, warehouseId: w.whA, status: 'ACTIVE' });
      expect(audits[0]!.changed_fields).toEqual(expect.arrayContaining(['dateOfBirth', 'email', 'employeeId', 'bankAccount', 'emergencyContact']));
      const raw = JSON.stringify(audits);
      for (const secret of [...PII_VALUES, employeeId, 'Lakshmi']) expect(raw, secret).not.toContain(secret);

      // A minimal create still reads back with every new field null.
      const bare = await addStaff(w, w.whA, 'Bare Person');
      const bareRead = await w.svc.getStaff(w.main('admin.staff.list_view'), bare.id);
      for (const key of Object.keys(FULL_PROFILE)) expect(bareRead, key).toHaveProperty(key, null);
      expect(bareRead).toMatchObject({ bankAccount: null, emergencyContact: null });
    });
  });

  dbIt('BR-295g: when the bank account or emergency contact insert fails, the staff row and its audit row roll back with it', async () => {
    await inRolledBackTx(async (w) => {
      for (const failing of ['insertStaffBankAccount', 'insertStaffEmergencyContact'] as const) {
        const repo = { ...warehouseStaffRepo, [failing]: async () => { throw new Error(`${failing} failed`); } };
        let savepoint = 0;
        const svc = createWarehouseStaffService({
          repo,
          db: w.tx,
          runTx: async (work) => {
            const name = `br252g_${(savepoint += 1)}`;
            await w.tx.query(`SAVEPOINT ${name}`);
            try {
              const result = await work(w.tx);
              await w.tx.query(`RELEASE SAVEPOINT ${name}`);
              return result;
            } catch (error) {
              await w.tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
              throw error;
            }
          },
          now: () => NOW,
        });
        const before = await count(w.tx, `SELECT 1 FROM warehouse_staff`);
        const auditsBefore = await count(w.tx, `SELECT 1 FROM audit_log WHERE action_code = 'staff.create'`);
        await expect(svc.createStaff(w.main(), fullBody(w.whA, `Rollback ${failing}`))).rejects.toThrow(`${failing} failed`);
        expect(await count(w.tx, `SELECT 1 FROM warehouse_staff`)).toBe(before);
        expect(await count(w.tx, `SELECT 1 FROM warehouse_staff WHERE full_name = $1`, [`Rollback ${failing}`])).toBe(0);
        expect(await count(w.tx, `SELECT 1 FROM audit_log WHERE action_code = 'staff.create'`)).toBe(auditsBefore);
      }
    });
  });

  dbIt('BR-295h: an employee id is unique case-insensitively across warehouses among ACTIVE staff: a duplicate is 409 on create and PATCH, it is free again after deactivation, and reactivating the old holder is 409', async () => {
    await inRolledBackTx(async (w) => {
      const id = empId();
      const first = await w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whA, employeeId: id }));
      const dup = await rejects(w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whB, employeeId: id.toLowerCase() })));
      expect(dup.code).toBe('STAFF_EMPLOYEE_ID_TAKEN');
      expect(dup.status).toBe(409);

      const other = await w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whB, employeeId: empId() }));
      expect((await rejects(w.svc.updateStaff(w.main(), other.id, { employeeId: id.toLowerCase() }))).code).toBe('STAFF_EMPLOYEE_ID_TAKEN');
      // An INACTIVE new row may carry a taken id: only ACTIVE rows are compared.
      const inactive = await w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whB, employeeId: id, status: 'INACTIVE' }));
      expect(inactive.employeeId).toBe(id);

      await w.svc.deactivateStaff(w.main(), first.id);
      const reuse = await w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whB, employeeId: id.toLowerCase() }));
      expect(reuse.employeeId).toBe(id.toLowerCase());
      const reactivate = await rejects(w.svc.updateStaff(w.main(), first.id, { status: 'ACTIVE' }));
      expect(reactivate.code).toBe('STAFF_EMPLOYEE_ID_TAKEN');
      expect((await w.svc.getStaff(w.main('admin.staff.list_view'), first.id)).status).toBe('INACTIVE');
    });
  });

  dbIt('BR-295i: PATCH sets, changes and clears the new scalars, audits changed field names only, a repeat is a no-op, and the list rows carry no new field', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Patch Person');
      const set = await w.svc.updateStaff(w.main(), staff.id, updateStaffBody.parse({ dateOfBirth: '1985-01-02', email: 'New.Mail@Example.com', pinCode: '643002', bloodGroup: 'AB_NEG' }));
      expect(set).toMatchObject({ dateOfBirth: '1985-01-02', email: 'new.mail@example.com', pinCode: '643002', bloodGroup: 'AB_NEG', bankAccount: null, emergencyContact: null });
      const [, update] = await auditRows(w.tx, staff.id);
      expect([...update!.changed_fields!].sort()).toEqual(['bloodGroup', 'dateOfBirth', 'email', 'pinCode']);
      expect(JSON.stringify(await auditRows(w.tx, staff.id))).not.toMatch(/1985|new\.mail|643002|AB_NEG/);

      const replay = await w.svc.updateStaff(w.main(), staff.id, updateStaffBody.parse({ email: 'new.mail@example.com', pinCode: '643002' }));
      expect(replay.updatedAt).toBe(set.updatedAt);
      expect(await auditRows(w.tx, staff.id)).toHaveLength(2);

      const cleared = await w.svc.updateStaff(w.main(), staff.id, { email: null, dateOfBirth: null });
      expect(cleared).toMatchObject({ email: null, dateOfBirth: null, pinCode: '643002' });
      const [, , clear] = await auditRows(w.tx, staff.id);
      expect([...clear!.changed_fields!].sort()).toEqual(['dateOfBirth', 'email']);

      const list = await w.svc.listStaff(w.main('admin.staff.list_view'), { limit: 50, warehouseId: w.whA });
      expect(Object.keys(list.items[0]!).sort()).toEqual(['createdAt', 'designation', 'fullName', 'id', 'joinedOn', 'phone', 'staffCode', 'status', 'updatedAt', 'warehouseId']);
    });
  });

  dbIt('BR-295j: the database itself rejects a pre-1900 date of birth, an unknown enum, a malformed PIN, email or employee id, a blank text and a non-4-digit last4', async () => {
    await inRolledBackTx(async (w) => {
      const staff = await addStaff(w, w.whA, 'Db Person');
      const refused = async (sql: string, params: unknown[]): Promise<void> => {
        await w.tx.query('SAVEPOINT direct');
        await expect(w.tx.query(sql, params), sql + JSON.stringify(params)).rejects.toThrow();
        await w.tx.query('ROLLBACK TO SAVEPOINT direct');
      };
      const setCol = (column: string, value: unknown) => refused(`UPDATE warehouse_staff SET ${column} = $2 WHERE id = $1`, [staff.id, value]);
      await setCol('date_of_birth', '1899-12-31');
      await setCol('gender', 'male');
      await setCol('marital_status', 'X');
      await setCol('preferred_language', 'hi');
      await setCol('blood_group', 'O+');
      await setCol('id_proof_type', 'RATION');
      await setCol('employment_type', 'INTERN');
      await setCol('pin_code', '043001');
      await setCol('email', 'Upper@Example.com');
      await setCol('email', 'no-at-sign');
      await setCol('alt_phone', '123');
      await setCol('employee_id', 'has space');
      await setCol('city', '  ');
      await setCol('address_line', 'a'.repeat(301));
      await refused(
        `INSERT INTO warehouse_staff_bank_accounts (staff_id, account_holder_name, ifsc, bank_name, branch_name, account_number_last4, account_type) VALUES ($1,'A','SBIN0001234','B','C',$2,$3)`,
        [staff.id, '12a4', 'SAVINGS'],
      );
      await refused(
        `INSERT INTO warehouse_staff_bank_accounts (staff_id, account_holder_name, ifsc, bank_name, branch_name, account_number_last4, account_type) VALUES ($1,'A','SBIN0001234','B','C',$2,$3)`,
        [staff.id, '1234', 'SALARY'],
      );
      await refused(`INSERT INTO warehouse_staff_emergency_contacts (staff_id, name, relationship, mobile, alt_mobile) VALUES ($1,'A','SPOUSE','+919800000000',$2)`, [staff.id, '12']);
    });
  });

  /** BR-299 against the real tables: real uploads rows and repo SQL, fake bytes and signer. */
  const filesSvc = (w: World, bytes: Map<string, Buffer>) => {
    let savepoints = 0;
    return routeLike(createWarehouseStaffService({
      repo: warehouseStaffRepo,
      db: w.tx,
      runTx: async (work) => {
        const name = `files_sp_${(savepoints += 1)}`;
        await w.tx.query(`SAVEPOINT ${name}`);
        try {
          const result = await work(w.tx);
          await w.tx.query(`RELEASE SAVEPOINT ${name}`);
          return result;
        } catch (error) {
          await w.tx.query(`ROLLBACK TO SAVEPOINT ${name}`);
          throw error;
        }
      },
      now: () => NOW,
      storage: {
        download: async (key) => bytes.get(key) ?? null,
        generateReadUrl: async (key, minutes) => `https://signed.example/${key}?ttl=${String(minutes)}`,
      },
      sanitizeImage: async (_key, buffer) => ({ sanitizedBuffer: buffer, mimeType: 'image/jpeg' }),
    }));
  };
  const insertUpload = async (w: World, prefix: string, bytes: Map<string, Buffer>, content: Buffer): Promise<{ id: string; key: string }> => {
    const key = `${prefix}/${newId()}.bin`;
    const id = (
      await w.tx.query<{ id: string }>(
        `INSERT INTO uploads (storage_key, bucket, mime_type, size_bytes, is_public, uploaded_by) VALUES ($1, 'test', 'image/jpeg', 10, false, $2) RETURNING id`,
        [key, w.adminId],
      )
    ).rows[0]!.id;
    bytes.set(key, content);
    return { id, key };
  };
  const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const PDF_BYTES = Buffer.from('%PDF-1.4 staff');

  dbIt('BR-298f: the ID number is stored as its last 4 only (no column holds the full number), PATCH keeps or clears it, and the database rejects a malformed last 4 or a last 4 without its type', async () => {
    await inRolledBackTx(async (w) => {
      const created = await w.svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whA, fullName: 'Id Person', idProofType: 'AADHAAR', idProofNumber: '2345 6789 0123' }));
      expect(created.idProofNumberLast4).toBe('0123');
      const row = (await w.tx.query(`SELECT * FROM warehouse_staff WHERE id = $1`, [created.id])).rows[0] as Record<string, unknown>;
      expect(row.id_proof_number_last4).toBe('0123');
      expect(JSON.stringify(row)).not.toContain('234567890123');
      expect(JSON.stringify((await auditRows(w.tx, created.id)))).not.toContain('234567890123');

      const typeChanged = await w.svc.updateStaff(w.main(), created.id, updateStaffBody.parse({ idProofType: 'PAN' }));
      expect(typeChanged).toMatchObject({ idProofType: 'PAN', idProofNumberLast4: null });
      const pan = await w.svc.updateStaff(w.main(), created.id, updateStaffBody.parse({ idProofNumber: 'abcde1234f' }));
      expect(pan.idProofNumberLast4).toBe('234F');
      expect((await w.svc.getStaff(w.main('admin.staff.list_view'), created.id)).idProofNumberLast4).toBe('234F');

      const refused = async (sql: string, params: unknown[]): Promise<void> => {
        await w.tx.query('SAVEPOINT direct');
        await expect(w.tx.query(sql, params), sql + JSON.stringify(params)).rejects.toThrow();
        await w.tx.query('ROLLBACK TO SAVEPOINT direct');
      };
      await refused(`UPDATE warehouse_staff SET id_proof_number_last4 = $2 WHERE id = $1`, [created.id, '23a4']);
      await refused(`UPDATE warehouse_staff SET id_proof_number_last4 = $2 WHERE id = $1`, [created.id, '12345']);
      await refused(`UPDATE warehouse_staff SET id_proof_type = NULL WHERE id = $1`, [created.id]);
    });
  });

  dbIt('BR-299i: photo and documents are stored in the create transaction (attachment rows with the sniffed type), read back as signed URLs, an upload attached twice is 409, a failure rolls everything back, and PATCH null removes the photo', async () => {
    await inRolledBackTx(async (w) => {
      const bytes = new Map<string, Buffer>();
      const svc = filesSvc(w, bytes);
      const photo = await insertUpload(w, 'staff_photo', bytes, JPEG_BYTES);
      const idDoc = await insertUpload(w, 'staff_document', bytes, PDF_BYTES);
      const otherDoc = await insertUpload(w, 'staff_document', bytes, JPEG_BYTES);

      const created = await svc.createStaff(w.main(), createStaffBody.parse({
        ...validStaff, warehouseId: w.whA, fullName: 'Files Person', photoUploadId: photo.id,
        documents: [{ docType: 'ID_PROOF', uploadId: idDoc.id }, { docType: 'OTHER', uploadId: otherDoc.id }],
      }));
      expect(created.photoUrl).toBe(`https://signed.example/${photo.key}?ttl=15`);
      expect(created.documents.map((d) => [d.docType, d.mimeType, d.fileUrl])).toEqual([
        ['ID_PROOF', 'application/pdf', `https://signed.example/${idDoc.key}?ttl=15`],
        ['OTHER', 'image/jpeg', `https://signed.example/${otherDoc.key}?ttl=15`],
      ]);
      expect((await w.tx.query(`SELECT photo_key FROM warehouse_staff WHERE id = $1`, [created.id])).rows[0]).toEqual({ photo_key: photo.key });
      expect(await count(w.tx, `SELECT 1 FROM warehouse_staff_attachments WHERE staff_id = $1 AND uploaded_by = $2`, [created.id, w.adminId])).toBe(2);
      const audits = await auditRows(w.tx, created.id);
      expect(audits).toHaveLength(1);
      for (const secret of [photo.key, photo.id, idDoc.key, idDoc.id]) expect(JSON.stringify(audits)).not.toContain(secret);

      // The same document on a second record: 409, and nothing of the second record is kept.
      const before = await count(w.tx, `SELECT 1 FROM warehouse_staff`);
      const reused = await rejects(svc.createStaff(w.main(), createStaffBody.parse({
        ...validStaff, warehouseId: w.whA, fullName: 'Second Person', documents: [{ docType: 'ID_PROOF', uploadId: idDoc.id }],
      })));
      expect(reused.code).toBe('CONFLICT');
      expect(Object.keys(reused.errors ?? {})).toEqual(['body.documents.0.uploadId']);
      expect(await count(w.tx, `SELECT 1 FROM warehouse_staff`)).toBe(before);
      const photoReused = await rejects(svc.createStaff(w.main(), createStaffBody.parse({ ...validStaff, warehouseId: w.whA, fullName: 'Third Person', photoUploadId: photo.id })));
      expect(photoReused.code).toBe('CONFLICT');
      expect(Object.keys(photoReused.errors ?? {})).toEqual(['body.photoUploadId']);

      const removed = await svc.updateStaff(w.main(), created.id, updateStaffBody.parse({ photoUploadId: null }));
      expect(removed.photoUrl).toBeNull();
      expect(removed.documents).toHaveLength(2);

      const list = await svc.listStaff(w.main('admin.staff.list_view'), listStaffQuery.parse({ q: 'Files Person' }));
      expect(Object.keys(list.items[0]!)).not.toContain('photoUrl');
      expect(Object.keys(list.items[0]!)).not.toContain('documents');
    });
  });
});

function validStaffInput(): Parameters<ReturnType<typeof createWarehouseStaffService>['createStaff']>[1] {
  return { fullName: 'Input Person', designation: 'Loader', joinedOn: '2026-01-15', status: 'ACTIVE' };
}

// ===========================================================================
// 3. Real app router
// ===========================================================================
describeIfDatabase('Warehouse staff routes (real app router, PostgreSQL)', () => {
  let ready = false;
  /** Skips visibly (never silently passes) when no migrated database is configured. */
  const httpIt = (name: string, fn: () => Promise<void>): void => {
    it(name, async (ctx) => {
      if (!ready) return ctx.skip();
      await fn();
    });
  };
  let app: Express;
  let server: Server;
  const tokens: Record<string, string> = {};
  // A designation no other run uses, so this suite can find and remove exactly its own rows.
  const tag = `ci-g6-${Date.now()}`;
  let coonoorId = '';
  let kotagiriId = '';
  let coonoorStaff = '';
  let kotagiriStaff = '';
  const DAY = '2025-03-10';

  beforeAll(async () => {
    ready = await dbReady();
    if (!ready) return;
    const [{ createApp }, { signAccessToken }, { pool }] = await Promise.all([
      import('../../app.js'),
      import('../../auth/jwt.js'),
      import('../../db/pool.js'),
    ]);
    await ensureStandardUsers(pool, 'userSuperAdmin', 'userSubWhAdmin', 'userTohfaAdmin');
    app = createApp();
    server = app.listen(0);
    const wh = await pool.query<{ id: string; code: string }>(`SELECT id, code FROM warehouses WHERE code IN ('WH-COON', 'WH-KOTA')`);
    coonoorId = wh.rows.find((w) => w.code === 'WH-COON')!.id;
    kotagiriId = wh.rows.find((w) => w.code === 'WH-KOTA')!.id;

    const base = { farmerId: null, customerId: null };
    tokens['subCoonoor'] = signAccessToken({ sub: IDS.userSubWhAdmin, roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: coonoorId }], ...base });
    tokens['subKotagiri'] = signAccessToken({ sub: IDS.userSubWhAdmin, roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: kotagiriId }], ...base });
    tokens['main'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN }], ...base });
    // A Main admin with an assigned warehouse is confined to it (warehouseScope.ts). Sub is confined
    // to its one warehouse by its role (BR-84r, owner instruction 2026-12-11).
    tokens['mainCoonoor'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: coonoorId }], ...base });
    tokens['mainKotagiri'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: kotagiriId }], ...base });
    tokens['superAdmin'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.SUPER_ADMIN }], ...base });
    tokens['tohfaAdmin'] = signAccessToken({ sub: IDS.userTohfaAdmin, roles: [{ code: RoleCode.TOHFA_ADMIN }], ...base });
    tokens['farmer'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.FARMER }], farmerId: newId(), customerId: null });
    tokens['customer'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId: newId() });
    tokens['farmerAdmin'] = signAccessToken({ sub: IDS.userSuperAdmin, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: newId() }], ...base });

    const create = async (warehouseId: string, name: string): Promise<string> => {
      const res = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId, fullName: name, designation: tag, joinedOn: '2026-01-15' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    coonoorStaff = await create(coonoorId, `${tag} Coonoor`);
    kotagiriStaff = await create(kotagiriId, `${tag} Kotagiri`);
    await request(server)
      .post(`/v1/admin/warehouse-staff/${coonoorStaff}/bank-account`)
      .set('Authorization', auth('main'))
      .send({ accountHolderName: 'Coonoor Staff', accountNumber: '12345678', ifsc: 'SBIN0001', bankName: 'SBI', branchName: 'Coonoor' });
    await request(server)
      .put(`/v1/admin/warehouse-staff/${coonoorStaff}/emergency-contact`)
      .set('Authorization', auth('main'))
      .send({ name: 'Emergency Contact', relationship: 'Family', mobile: '+919876543210' });
  }, 60_000); // importing the whole app (createApp) is slow on a cold transform cache

  afterAll(async () => {
    if (!ready) return;
    const { withTransaction } = await import('../../db/pool.js');
    // The append-only history cannot be deleted through the app role; replica mode lets this CI-only
    // cleanup (superuser test database) remove exactly the rows of this run. Audit rows stay.
    await withTransaction(async (tx) => {
      await tx.query(`SET LOCAL session_replication_role = replica`);
      await tx.query(`DELETE FROM staff_attendance_history WHERE staff_id IN (SELECT id FROM warehouse_staff WHERE designation LIKE $1)`, [`${tag}%`]);
      await tx.query(`DELETE FROM staff_attendance WHERE staff_id IN (SELECT id FROM warehouse_staff WHERE designation LIKE $1)`, [`${tag}%`]);
      await tx.query(`DELETE FROM warehouse_staff WHERE designation LIKE $1`, [`${tag}%`]);
    });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const auth = (name: string): string => `Bearer ${tokens[name]!}`;
  const NIL = '99999999-9999-4999-8999-999999999999';
  const markUrl = (staffId: string, date = DAY): string => `/v1/admin/staff-attendance/staff/${staffId}/${date}`;

  /** `route` is the Express route the call hits (mount prefix + router path), used to prove coverage. */
  type Call = { route: string; method: 'get' | 'post' | 'patch' | 'put'; path: () => string; body?: () => object };
  /** Roster reads on admin.staff.list_view (Sub = own since the owner instruction of 2026-12-11). */
  const ROSTER_READS: Call[] = [
    { route: 'GET /v1/admin/warehouse-staff', method: 'get', path: () => '/v1/admin/warehouse-staff' },
    { route: 'GET /v1/admin/warehouse-staff/:id', method: 'get', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}` },
  ];
  /**
   * The legacy bank, document and emergency-contact sub-resource reads are gated on
   * admin.staff.manage (same holders as list_view for every other role), so the Sub roster grant
   * does not reach a full bank account number or a family member's mobile.
   */
  const SENSITIVE_READS: Call[] = [
    { route: 'GET /v1/admin/warehouse-staff/:id/bank-account', method: 'get', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/bank-account` },
    { route: 'GET /v1/admin/warehouse-staff/:id/documents', method: 'get', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/documents` },
    { route: 'GET /v1/admin/warehouse-staff/:id/emergency-contact', method: 'get', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/emergency-contact` },
  ];
  const STAFF_READS: Call[] = [...ROSTER_READS, ...SENSITIVE_READS];
  const STAFF_WRITES: Call[] = [
    { route: 'POST /v1/admin/warehouse-staff', method: 'post', path: () => '/v1/admin/warehouse-staff', body: () => ({ warehouseId: coonoorId, fullName: `${tag} X`, designation: tag, joinedOn: '2026-01-15' }) },
    { route: 'PATCH /v1/admin/warehouse-staff/:id', method: 'patch', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}`, body: () => ({ designation: tag }) },
    { route: 'POST /v1/admin/warehouse-staff/:id/deactivate', method: 'post', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/deactivate` },
    { route: 'POST /v1/admin/warehouse-staff/:id/bank-account', method: 'post', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/bank-account`, body: () => ({ accountHolderName: 'X', accountNumber: '123', ifsc: 'SBI01', bankName: 'SBI', branchName: 'Ooty' }) },
    { route: 'PUT /v1/admin/warehouse-staff/:id/bank-account', method: 'put', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/bank-account`, body: () => ({ accountHolderName: 'X', accountNumber: '123', ifsc: 'SBI01', bankName: 'SBI', branchName: 'Ooty' }) },
    { route: 'POST /v1/admin/warehouse-staff/:id/documents', method: 'post', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/documents`, body: () => ({ type: 'PAN', documentNumber: 'ABCDE1234F', fileUrl: 'https://example.com/doc.pdf' }) },
    { route: 'PUT /v1/admin/warehouse-staff/:id/emergency-contact', method: 'put', path: () => `/v1/admin/warehouse-staff/${coonoorStaff}/emergency-contact`, body: () => ({ name: 'Jane', relationship: 'Spouse', mobile: '+919876543210' }) },
  ];
  const ATTENDANCE_READS: Call[] = [
    { route: 'GET /v1/admin/staff-attendance/roll-call', method: 'get', path: () => `/v1/admin/staff-attendance/roll-call?date=${DAY}` },
    { route: 'GET /v1/admin/staff-attendance', method: 'get', path: () => '/v1/admin/staff-attendance?limit=5' },
    { route: 'GET /v1/admin/staff-attendance/summary', method: 'get', path: () => `/v1/admin/staff-attendance/summary?month=2025-03&staffId=${coonoorStaff}` },
    { route: 'GET /v1/admin/staff-attendance/staff/:staffId/:date/history', method: 'get', path: () => `/v1/admin/staff-attendance/staff/${coonoorStaff}/2025-03-09/history` },
  ];
  const ATTENDANCE_MARKS: Call[] = [
    { route: 'PUT /v1/admin/staff-attendance/staff/:staffId/:date', method: 'put', path: () => markUrl(coonoorStaff, '2025-03-09'), body: () => ({ status: 'PRESENT' }) },
    { route: 'PUT /v1/admin/staff-attendance/dates/:date', method: 'put', path: () => '/v1/admin/staff-attendance/dates/2025-03-09', body: () => ({ entries: [{ staffId: coonoorStaff, status: 'PRESENT' }] }) },
  ];
  const ALL_CALLS: Call[] = [...STAFF_READS, ...STAFF_WRITES, ...ATTENDANCE_READS, ...ATTENDANCE_MARKS];
  /** Every route a Sub Warehouse Admin is still refused (403) after BR-84r: staff writes and the sensitive reads. */
  const SUB_FORBIDDEN: Call[] = [...STAFF_WRITES, ...SENSITIVE_READS];
  /** Every route a Sub Warehouse Admin may call for its own warehouse (BR-84r; past days BR-84q). */
  const SUB_ALLOWED: Call[] = [...ROSTER_READS, ...ATTENDANCE_READS, ...ATTENDANCE_MARKS];
  /** "Today" as the service computes it (Asia/Kolkata), for the real-clock HTTP tests. */
  const kolkataToday = (): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  const send = (call: Call, token: string | undefined) => {
    const req = request(server)[call.method](call.path());
    if (token !== undefined) req.set('Authorization', auth(token));
    return call.body === undefined ? req : req.send(call.body());
  };

  httpIt('BR-83j: every route is 401 without a token and 403 for FARMER, CUSTOMER and FARMER_ADMIN, with problem+json', async () => {
    for (const call of [...STAFF_READS, ...STAFF_WRITES, ...ATTENDANCE_READS, ...ATTENDANCE_MARKS]) {
      const anonymous = await send(call, undefined);
      expect(anonymous.status, `${call.method} ${call.path()} anonymous`).toBe(401);
      for (const role of ['farmer', 'customer', 'farmerAdmin']) {
        const res = await send(call, role);
        expect(res.status, `${call.method} ${call.path()} as ${role}: ${JSON.stringify(res.body)}`).toBe(403);
        expect(res.headers['content-type']).toContain('application/problem+json');
      }
    }
  });

  // ---- BR-83 / BR-84r: a Sub Warehouse Admin reads and marks its own warehouse only; it never
  // writes staff records (owner instruction 2026-12-11, which overturned the 2026-10-11 decision) --
  it('BR-84r: the Sub route lists (refused / allowed) together cover every route the two staff routers expose, each exactly once', async () => {
    const routes = await import('./warehouse-staff.routes.js');
    type Layer = { route?: { path: string; methods: Record<string, boolean> } };
    const exposed = (router: unknown, prefix: string): string[] =>
      (router as { stack: Layer[] }).stack.flatMap((layer) =>
        layer.route === undefined
          ? []
          : Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${prefix}${layer.route!.path === '/' ? '' : layer.route!.path}`),
      );
    const actual = [
      ...exposed(routes.adminWarehouseStaffRouter, '/v1/admin/warehouse-staff'),
      ...exposed(routes.adminStaffAttendanceRouter, '/v1/admin/staff-attendance'),
    ].sort();
    expect(actual).toHaveLength(18);
    expect(ALL_CALLS.map((c) => c.route).sort()).toEqual(actual);
    expect([...SUB_FORBIDDEN, ...SUB_ALLOWED].map((c) => c.route).sort()).toEqual(actual);
  });

  for (const call of SUB_FORBIDDEN) {
    httpIt(`BR-84r: a Sub Warehouse Admin still gets 403 on ${call.route} (staff writes and sensitive reads stay Main/Super/Tohfa), for its own warehouse's staff too, with no staff data in the body and nothing written`, async () => {
      const { pool } = await import('../../db/pool.js');
      const state = async (): Promise<string> =>
        JSON.stringify(
          (
            await pool.query(
              `SELECT (SELECT count(*) FROM warehouse_staff WHERE designation LIKE $1) AS staff,
                      (SELECT count(*) FROM warehouse_staff WHERE designation LIKE $1 AND status = 'INACTIVE') AS inactive,
                      (SELECT count(*) FROM staff_attendance WHERE staff_id = ANY($2::uuid[])) AS marks,
                      (SELECT count(*) FROM staff_attendance_history WHERE staff_id = ANY($2::uuid[])) AS history`,
              [`${tag}%`, [coonoorStaff, kotagiriStaff]],
            )
          ).rows,
        );
      const before = await state();
      for (const role of ['subCoonoor', 'subKotagiri']) {
        const res = await send(call, role);
        expect(res.status, `${call.route} as ${role}: ${JSON.stringify(res.body)}`).toBe(403);
        expect(res.headers['content-type']).toContain('application/problem+json');
        expect(res.body.code).toBe('FORBIDDEN');
        // `instance` echoes the request URL the caller sent (which may hold the id it asked for);
        // everything else in the problem document must carry no staff data.
        const rest: Record<string, unknown> = { ...(res.body as Record<string, unknown>) };
        expect(rest['instance']).toBe(call.path());
        delete rest['instance'];
        const raw = JSON.stringify(rest);
        for (const leak of [tag, coonoorStaff, kotagiriStaff, 'STF-']) expect(raw, `${call.route} as ${role}`).not.toContain(leak);
      }
      expect(await state()).toBe(before);
    });
  }

  httpIt('BR-84r: through the real router a Sub Warehouse Admin lists, reads and marks TODAY for its own warehouse only: the other warehouse is absent from lists, 404 by id, as a filter, on mark and history, and a bulk naming it writes nothing', async () => {
    const { pool } = await import('../../db/pool.js');
    const today = kolkataToday();
    // Own staff for this test (same designation tag, so afterAll removes them), so its today marks
    // never show up in the other tests' expectations.
    const staffIn = async (warehouseId: string, name: string): Promise<string> => {
      const res = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId, fullName: `${tag} ${name}`, designation: tag, joinedOn: '2026-01-15' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    const subC = await staffIn(coonoorId, 'Sub C');
    const subK = await staffIn(kotagiriId, 'Sub K');
    // The other warehouse has a mark today, so its absence below is the filter, not an empty table.
    expect((await request(server).put(markUrl(subK, today)).set('Authorization', auth('main')).send({ status: 'PRESENT' })).status).toBe(201);

    for (const [role, mine, theirs, theirWarehouse] of [
      ['subCoonoor', subC, subK, kotagiriId],
      ['subKotagiri', subK, subC, coonoorId],
    ] as const) {
      const list = await request(server).get('/v1/admin/warehouse-staff').query({ q: tag, limit: 100 }).set('Authorization', auth(role));
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.items.map((s: { id: string }) => s.id)).toContain(mine);
      expect(list.body.items.map((s: { id: string }) => s.id)).not.toContain(theirs);
      expect((await request(server).get('/v1/admin/warehouse-staff').query({ warehouseId: theirWarehouse }).set('Authorization', auth(role))).status).toBe(404);
      expect((await request(server).get(`/v1/admin/warehouse-staff/${mine}`).set('Authorization', auth(role))).status).toBe(200);
      const foreign = await request(server).get(`/v1/admin/warehouse-staff/${theirs}`).set('Authorization', auth(role));
      expect(foreign.status).toBe(404);
      expect(JSON.stringify(foreign.body)).not.toContain(tag);

      const roll = await request(server).get('/v1/admin/staff-attendance/roll-call').query({ date: today }).set('Authorization', auth(role));
      expect(roll.status).toBe(200);
      expect(roll.body.items.map((r: { staffId: string }) => r.staffId)).toContain(mine);
      expect(roll.body.items.map((r: { staffId: string }) => r.staffId)).not.toContain(theirs);
      const rows = await request(server).get('/v1/admin/staff-attendance').query({ limit: 100 }).set('Authorization', auth(role));
      expect(rows.status).toBe(200);
      expect(rows.body.items.map((a: { staffId: string }) => a.staffId)).not.toContain(theirs);
      expect((await request(server).get('/v1/admin/staff-attendance/summary').query({ month: today.slice(0, 7), staffId: theirs }).set('Authorization', auth(role))).status).toBe(404);

      const marked = await request(server).put(markUrl(mine, today)).set('Authorization', auth(role)).send({ status: 'PRESENT' });
      expect([200, 201], JSON.stringify(marked.body)).toContain(marked.status);
      expect((await request(server).get(`/v1/admin/staff-attendance/staff/${mine}/${today}/history`).set('Authorization', auth(role))).status).toBe(200);
      expect((await request(server).get(`/v1/admin/staff-attendance/staff/${theirs}/${today}/history`).set('Authorization', auth(role))).status).toBe(404);
      expect((await request(server).put(markUrl(theirs, today)).set('Authorization', auth(role)).send({ status: 'ABSENT' })).status).toBe(404);

      const before = JSON.stringify((await pool.query(`SELECT staff_id, status FROM staff_attendance WHERE staff_id = ANY($1::uuid[]) ORDER BY staff_id, work_date`, [[mine, theirs]])).rows);
      const mixed = await request(server)
        .put(`/v1/admin/staff-attendance/dates/${today}`)
        .set('Authorization', auth(role))
        // `mine` repeats its recorded PRESENT (an unchanged entry): changing it would now be a
        // correction (403, BR-84t) and the foreign entry would never be reached.
        .send({ entries: [{ staffId: mine, status: 'PRESENT' }, { staffId: theirs, status: 'LEAVE' }] });
      expect(mixed.status).toBe(404);
      const after = JSON.stringify((await pool.query(`SELECT staff_id, status FROM staff_attendance WHERE staff_id = ANY($1::uuid[]) ORDER BY staff_id, work_date`, [[mine, theirs]])).rows);
      expect(after).toBe(before);
    }
  });

  httpIt('BR-84q: through the real router a Sub Warehouse Admin gets name, designation and attendance only (detail, roster, roll call, attendance list, summary, history, single and bulk mark), no bank/emergency/documents/DOB/address/phone at any depth; Main still gets the full detail', async () => {
    const today = kolkataToday();
    const { employeeId: _unusedEmployeeId, ...profile } = FULL_PROFILE;
    const created = await request(server)
      .post('/v1/admin/warehouse-staff')
      .set('Authorization', auth('main'))
      .send({ warehouseId: coonoorId, fullName: `${tag} Limited`, designation: tag, joinedOn: '2026-01-15', phone: '+919876500011', ...profile, bankAccount: FULL_BANK, emergencyContact: FULL_EMERGENCY });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    const denied = /bank|ifsc|emergency|document|dateofbirth|address|phone/i;
    const deepKeys = (value: unknown, out: string[] = []): string[] => {
      if (Array.isArray(value)) value.forEach((v) => deepKeys(v, out));
      else if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.push(k); deepKeys(v, out); }
      return out;
    };
    const expectLimited = (body: unknown, what: string): void => {
      expect(deepKeys(body).filter((k) => denied.test(k)), what).toEqual([]);
      for (const secret of ['Secretname', 'Secretlane', '+919876500011', 'SBIN0001234', '1990-05-17', 'STF-', coonoorId]) expect(JSON.stringify(body), `${what}: ${secret}`).not.toContain(secret);
    };
    const sub = auth('subCoonoor');

    const detail = await request(server).get(`/v1/admin/warehouse-staff/${id}`).set('Authorization', sub);
    expect(detail.status).toBe(200);
    expect(detail.body).toEqual({ id, fullName: `${tag} Limited`, designation: tag });
    const roster = await request(server).get('/v1/admin/warehouse-staff').query({ q: `${tag} Limited` }).set('Authorization', sub);
    expect(roster.body.items).toEqual([{ id, fullName: `${tag} Limited`, designation: tag }]);
    expectLimited(roster.body, 'roster');

    const marked = await request(server).put(markUrl(id, today)).set('Authorization', sub).send({ status: 'PRESENT' });
    expect(marked.status, JSON.stringify(marked.body)).toBe(201);
    expect(Object.keys(marked.body).sort()).toEqual(['checkIn', 'checkOut', 'designation', 'note', 'staffId', 'staffName', 'status', 'workDate']);
    const bulk = await request(server).put(`/v1/admin/staff-attendance/dates/${today}`).set('Authorization', sub).send({ entries: [{ staffId: id, status: 'PRESENT' }] });
    expect(bulk.status).toBe(200);
    for (const [what, res] of [
      ['mark', marked],
      ['bulk', bulk],
      ['roll call', await request(server).get('/v1/admin/staff-attendance/roll-call').query({ date: today }).set('Authorization', sub)],
      ['attendance list', await request(server).get('/v1/admin/staff-attendance').query({ staffId: id }).set('Authorization', sub)],
      ['summary', await request(server).get('/v1/admin/staff-attendance/summary').query({ month: today.slice(0, 7), staffId: id }).set('Authorization', sub)],
      ['history', await request(server).get(`/v1/admin/staff-attendance/staff/${id}/${today}/history`).set('Authorization', sub)],
    ] as const) {
      // The single mark above CREATED the attendance row, so it answers 201; every other call is a read or an unchanged bulk entry (200).
      expect(res.status, what).toBe(what === 'mark' ? 201 : 200);
      expectLimited(res.body, what);
      expect(JSON.stringify(res.body), what).not.toContain('markedBy');
      expect(JSON.stringify(res.body), what).not.toContain('changedBy');
    }

    const full = await request(server).get(`/v1/admin/warehouse-staff/${id}`).set('Authorization', auth('main'));
    expect(full.status).toBe(200);
    expect(full.body).toMatchObject({ id, staffCode: expect.stringMatching(/^STF-/), warehouseId: coonoorId, phone: '+919876500011', dateOfBirth: '1990-05-17', bankAccount: { ifsc: 'SBIN0001234' }, emergencyContact: { name: 'Contact Secretname' } });
    expect(Array.isArray(full.body.documents)).toBe(true);
  });

  httpIt('BR-84q: through the real router a Sub Warehouse Admin gets 403 ATTENDANCE_PAST_DAY_LOCKED for a past day (single and bulk, nothing written) while Main and Super Admin still correct it', async () => {
    const { pool } = await import('../../db/pool.js');
    const past = '2025-03-08';
    const created = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId: coonoorId, fullName: `${tag} Past Day`, designation: tag, joinedOn: '2024-01-15' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const pastStaff = created.body.id as string;
    const marks = async (): Promise<number> =>
      Number((await pool.query<{ n: string }>(`SELECT count(*)::text AS n FROM staff_attendance WHERE staff_id = $1 AND work_date = $2::date`, [pastStaff, past])).rows[0]!.n);
    expect(await marks()).toBe(0);
    for (const call of [
      () => request(server).put(markUrl(pastStaff, past)).set('Authorization', auth('subCoonoor')).send({ status: 'PRESENT' }),
      () => request(server).put(`/v1/admin/staff-attendance/dates/${past}`).set('Authorization', auth('subCoonoor')).send({ entries: [{ staffId: pastStaff, status: 'PRESENT' }] }),
    ]) {
      const res = await call();
      expect(res.status, JSON.stringify(res.body)).toBe(403);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
    }
    expect(await marks()).toBe(0);
    expect((await request(server).put(markUrl(pastStaff, past)).set('Authorization', auth('mainCoonoor')).send({ status: 'PRESENT' })).status).toBe(201);
    expect((await request(server).put(markUrl(pastStaff, past)).set('Authorization', auth('superAdmin')).send({ status: 'ABSENT' })).status).toBe(200);
    // Sub cannot correct that past day either.
    expect((await request(server).put(markUrl(pastStaff, past)).set('Authorization', auth('subCoonoor')).send({ status: 'LEAVE' })).body.code).toBe('ATTENDANCE_PAST_DAY_LOCKED');
  });

  httpIt('BR-84t: through the real router a Sub Warehouse Admin first-marks, checks in and checks out today, but a status, time or bulk correction is 403 ATTENDANCE_CORRECTION_LOCKED with nothing written; an identical replay is 200; Main and Super Admin still correct', async () => {
    const { pool } = await import('../../db/pool.js');
    const today = kolkataToday();
    const at = (hhmm: string): string => new Date(`${today}T${hhmm}:00+05:30`).toISOString();
    const staffIn = async (name: string): Promise<string> => {
      const res = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId: coonoorId, fullName: `${tag} ${name}`, designation: tag, joinedOn: '2024-01-15' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    const x = await staffIn('Corr X');
    const y = await staffIn('Corr Y');
    const put = (staffId: string, token: string, body: object) => request(server).put(markUrl(staffId, today)).set('Authorization', auth(token)).send(body);
    const state = async (): Promise<string> =>
      JSON.stringify({
        rows: (await pool.query(`SELECT staff_id, status, check_in, check_out, note, updated_at FROM staff_attendance WHERE staff_id = ANY($1::uuid[]) ORDER BY staff_id`, [[x, y]])).rows,
        history: (await pool.query(`SELECT count(*)::int AS n FROM staff_attendance_history WHERE staff_id = ANY($1::uuid[])`, [[x, y]])).rows,
      });

    expect((await put(x, 'subCoonoor', { status: 'PRESENT' })).status).toBe(201);
    expect((await put(x, 'subCoonoor', { status: 'PRESENT', checkIn: at('00:01') })).status).toBe(200);
    // Times just after midnight IST, so they are never in the future for the real clock.
    expect((await put(x, 'subCoonoor', { status: 'PRESENT', checkIn: at('00:01'), checkOut: at('00:02') })).status).toBe(200);
    const before = await state();
    for (const body of [{ status: 'ABSENT' }, { status: 'PRESENT', checkIn: at('00:03'), checkOut: at('00:04') }, { status: 'PRESENT' }]) {
      const res = await put(x, 'subCoonoor', body);
      expect(res.status, JSON.stringify(res.body)).toBe(403);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body.code).toBe('ATTENDANCE_CORRECTION_LOCKED');
    }
    const bulk = await request(server)
      .put(`/v1/admin/staff-attendance/dates/${today}`)
      .set('Authorization', auth('subCoonoor'))
      .send({ entries: [{ staffId: y, status: 'PRESENT' }, { staffId: x, status: 'LEAVE' }] });
    expect(bulk.status, JSON.stringify(bulk.body)).toBe(403);
    expect(bulk.body.code).toBe('ATTENDANCE_CORRECTION_LOCKED');
    expect(await state()).toBe(before);
    // Identical replay: 200 and nothing written.
    expect((await put(x, 'subCoonoor', { status: 'PRESENT', checkIn: at('00:01'), checkOut: at('00:02') })).status).toBe(200);
    expect(await state()).toBe(before);
    // Main (confined to Coonoor) and Super Admin still correct today.
    expect((await put(x, 'mainCoonoor', { status: 'ABSENT' })).body.status).toBe('ABSENT');
    expect((await put(x, 'superAdmin', { status: 'LEAVE' })).body.status).toBe('LEAVE');
  });

  httpIt('BR-83k: the role matrix holds through the real router for every role that keeps staff access: Tohfa Admin reads but cannot mark; Main (confined or not) and Super Admin may do everything', async () => {
    // Marks first, so the history route below has a record to read.
    for (const call of ATTENDANCE_MARKS) {
      for (const role of ['mainCoonoor', 'main', 'superAdmin']) {
        const res = await send(call, role);
        expect([200, 201], `${call.method} ${call.path()} as ${role}: ${JSON.stringify(res.body)}`).toContain(res.status);
      }
      const ta = await send(call, 'tohfaAdmin');
      expect(ta.status, `${call.method} ${call.path()} as tohfaAdmin`).toBe(403);
    }
    for (const call of ATTENDANCE_READS) {
      for (const role of ['mainCoonoor', 'main', 'superAdmin', 'tohfaAdmin']) {
        const res = await send(call, role);
        expect(res.status, `${call.method} ${call.path()} as ${role}: ${JSON.stringify(res.body)}`).toBe(200);
      }
    }
    for (const call of [...STAFF_READS, STAFF_WRITES[1]!]) {
      for (const role of ['mainCoonoor', 'main', 'superAdmin', 'tohfaAdmin']) {
        const res = await send(call, role);
        expect(res.status, `${call.method} ${call.path()} as ${role}: ${JSON.stringify(res.body)}`).toBe(200);
      }
    }
  });

  httpIt('BR-83l: staff lifecycle over HTTP: create 201 with a code and ACTIVE, get, list with filters, patch, deactivate (idempotent), and bad input is 422 with nothing written', async () => {
    const created = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('superAdmin')).send({ warehouseId: kotagiriId, fullName: `${tag} Life`, designation: tag, phone: '+919800011122', joinedOn: '2026-02-01' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ warehouseId: kotagiriId, fullName: `${tag} Life`, phone: '+919800011122', joinedOn: '2026-02-01', status: 'ACTIVE' });
    expect(created.body.staffCode).toMatch(/^STF-\d{4,}$/);
    const id = created.body.id as string;

    const got = await request(server).get(`/v1/admin/warehouse-staff/${id}`).set('Authorization', auth('main'));
    expect(got.status).toBe(200);
    expect(got.body.id).toBe(id);
    const listed = await request(server).get('/v1/admin/warehouse-staff').query({ warehouseId: kotagiriId, q: `${tag} Life` }).set('Authorization', auth('main'));
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((s: { id: string }) => s.id)).toEqual([id]);
    expect(listed.body.page).toEqual({ nextCursor: null, hasMore: false });

    const patched = await request(server).patch(`/v1/admin/warehouse-staff/${id}`).set('Authorization', auth('main')).send({ designation: `${tag} Lead`, phone: null });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ designation: `${tag} Lead`, phone: null });
    const off = await request(server).post(`/v1/admin/warehouse-staff/${id}/deactivate`).set('Authorization', auth('main'));
    expect(off.status).toBe(200);
    expect(off.body.status).toBe('INACTIVE');
    expect((await request(server).post(`/v1/admin/warehouse-staff/${id}/deactivate`).set('Authorization', auth('main'))).status).toBe(200);
    const marked = await request(server).put(markUrl(id)).set('Authorization', auth('main')).send({ status: 'PRESENT' });
    expect(marked.status).toBe(409);
    expect(marked.body.code).toBe('CONFLICT');

    const { pool } = await import('../../db/pool.js');
    const before = await pool.query(`SELECT 1 FROM warehouse_staff WHERE designation LIKE $1`, [`${tag}%`]);
    for (const bad of [{ fullName: '' }, { phone: '12' }, { joinedOn: '2026-02-30' }, { status: 'GONE' }, { password: 'x' }, { warehouseId: undefined }]) {
      const res = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId: kotagiriId, fullName: `${tag} Bad`, designation: tag, joinedOn: '2026-02-01', ...bad });
      expect(res.status, JSON.stringify(bad)).toBe(422);
    }
    expect((await request(server).patch(`/v1/admin/warehouse-staff/${id}`).set('Authorization', auth('main')).send({})).status).toBe(422);
    expect((await request(server).get('/v1/admin/warehouse-staff/not-a-uuid').set('Authorization', auth('main'))).status).toBe(422);
    expect((await request(server).get(`/v1/admin/warehouse-staff/${NIL}`).set('Authorization', auth('main'))).status).toBe(404);
    expect((await request(server).patch(`/v1/admin/warehouse-staff/${NIL}`).set('Authorization', auth('main')).send({ designation: tag })).status).toBe(404);
    const after = await pool.query(`SELECT 1 FROM warehouse_staff WHERE designation LIKE $1`, [`${tag}%`]);
    expect(after.rowCount).toBe(before.rowCount);
  });

  httpIt('BR-84n: a Main admin confined to one warehouse marks its own warehouse (201, then 200 on replay and on correction), and another warehouse\'s staff is 404 on mark, bulk, history and the warehouse/staff filters, while an unconfined Main reaches both', async () => {
    const created = await request(server).put(markUrl(coonoorStaff)).set('Authorization', auth('mainCoonoor')).send({ status: 'PRESENT', checkIn: '2025-03-10T09:02:00+05:30', checkOut: '2025-03-10T18:10:00+05:30', note: 'ok' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ staffId: coonoorStaff, warehouseId: coonoorId, workDate: DAY, status: 'PRESENT', checkIn: '2025-03-10T03:32:00.000Z', checkOut: '2025-03-10T12:40:00.000Z', note: 'ok' });
    const replay = await request(server).put(markUrl(coonoorStaff)).set('Authorization', auth('mainCoonoor')).send({ status: 'PRESENT', checkIn: '2025-03-10T09:02:00+05:30', checkOut: '2025-03-10T18:10:00+05:30', note: 'ok' });
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(created.body.id);
    const fix = await request(server).put(markUrl(coonoorStaff)).set('Authorization', auth('mainCoonoor')).send({ status: 'LEAVE' });
    expect(fix.status).toBe(200);
    expect(fix.body).toMatchObject({ id: created.body.id, status: 'LEAVE', checkIn: null, note: null });
    const history = await request(server).get(`${markUrl(coonoorStaff)}/history`).set('Authorization', auth('mainCoonoor'));
    expect(history.status).toBe(200);
    expect(history.body.items.map((h: { action: string; toStatus: string }) => `${h.action}:${h.toStatus}`)).toEqual(['CREATED:PRESENT', 'UPDATED:LEAVE']);

    for (const other of [
      request(server).put(markUrl(kotagiriStaff)).set('Authorization', auth('mainCoonoor')).send({ status: 'PRESENT' }),
      request(server).put('/v1/admin/staff-attendance/dates/2025-03-10').set('Authorization', auth('mainCoonoor')).send({ entries: [{ staffId: coonoorStaff, status: 'PRESENT' }, { staffId: kotagiriStaff, status: 'PRESENT' }] }),
      request(server).get(`${markUrl(kotagiriStaff)}/history`).set('Authorization', auth('mainCoonoor')),
      request(server).get('/v1/admin/staff-attendance/roll-call').query({ warehouseId: kotagiriId }).set('Authorization', auth('mainCoonoor')),
      request(server).get('/v1/admin/staff-attendance').query({ staffId: kotagiriStaff }).set('Authorization', auth('mainCoonoor')),
      request(server).get('/v1/admin/staff-attendance').query({ warehouseId: kotagiriId }).set('Authorization', auth('mainCoonoor')),
      request(server).get('/v1/admin/staff-attendance/summary').query({ month: '2025-03', staffId: kotagiriStaff }).set('Authorization', auth('mainCoonoor')),
    ]) {
      const res = await other;
      expect(res.status, JSON.stringify(res.body)).toBe(404);
    }
    // The bulk request that named the other warehouse's staff changed nothing for the first entry either.
    const bulkAfter = await request(server).get('/v1/admin/staff-attendance').query({ staffId: coonoorStaff, from: DAY, to: DAY }).set('Authorization', auth('mainCoonoor'));
    expect(bulkAfter.body.items.map((i: { status: string }) => i.status)).toEqual(['LEAVE']);

    const mainBoth = await request(server).put(markUrl(kotagiriStaff)).set('Authorization', auth('main')).send({ status: 'ABSENT' });
    expect(mainBoth.status).toBe(201);
    const kotagiriSees = await request(server).get('/v1/admin/staff-attendance').query({ staffId: kotagiriStaff }).set('Authorization', auth('mainKotagiri'));
    expect(kotagiriSees.body.items.map((i: { workDate: string }) => i.workDate)).toEqual([DAY]);
  });

  httpIt('BR-84o: bad attendance input is 422 and writes nothing: HALF_DAY, times on an absent day, a future date, an impossible date, a duplicate in a bulk request, and an invalid cursor or range', async () => {
    const { pool } = await import('../../db/pool.js');
    const rows = async (): Promise<number> => (await pool.query(`SELECT 1 FROM staff_attendance WHERE staff_id = $1`, [coonoorStaff])).rowCount ?? -1;
    const before = await rows();
    const put = (date: string, body: object) => request(server).put(markUrl(coonoorStaff, date)).set('Authorization', auth('mainCoonoor')).send(body);
    expect((await put('2025-03-08', { status: 'HALF_DAY' })).status).toBe(422);
    expect((await put('2025-03-08', { status: 'ABSENT', checkIn: '2025-03-08T09:00:00+05:30' })).status).toBe(422);
    expect((await put('2099-01-01', { status: 'PRESENT' })).status).toBe(422);
    expect((await put('2025-02-30', { status: 'PRESENT' })).status).toBe(422);
    expect((await put('2025-03-08', { status: 'PRESENT', staffId: coonoorStaff })).status).toBe(422);
    const bulk = (date: string, entries: object[]) => request(server).put(`/v1/admin/staff-attendance/dates/${date}`).set('Authorization', auth('mainCoonoor')).send({ entries });
    expect((await bulk('2025-03-08', [{ staffId: coonoorStaff, status: 'PRESENT' }, { staffId: coonoorStaff, status: 'ABSENT' }])).status).toBe(422);
    expect((await bulk('2099-01-01', [{ staffId: coonoorStaff, status: 'PRESENT' }])).status).toBe(422);
    expect((await bulk('2025-03-08', [])).status).toBe(422);
    expect(await rows()).toBe(before);
    const get = (path: string) => request(server).get(path).set('Authorization', auth('mainCoonoor'));
    expect((await get('/v1/admin/staff-attendance?cursor=garbage')).status).toBe(422);
    expect((await get('/v1/admin/staff-attendance?from=2025-03-02&to=2025-03-01')).status).toBe(422);
    expect((await get('/v1/admin/staff-attendance/summary')).status).toBe(422);
    expect((await get('/v1/admin/staff-attendance/summary?month=2025-13')).status).toBe(422);
    expect((await get('/v1/admin/staff-attendance/roll-call?date=2025-02-30')).status).toBe(422);
    expect((await get('/v1/admin/staff-attendance?from=2000-01-01&to=2025-03-01')).status).toBe(422);
  });

  httpIt('BR-84p: bulk, roll call, summary and list answer with their documented shapes for a Main admin confined to one warehouse, and a bulk request is applied entirely or not at all', async () => {
    const make = async (warehouseId: string, name: string): Promise<string> => {
      const res = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ warehouseId, fullName: `${tag} ${name}`, designation: tag, joinedOn: '2026-01-15' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    const mine = await make(coonoorId, 'Shape Coonoor');
    const theirs = await make(kotagiriId, 'Shape Kotagiri');
    const day = '2025-04-04';
    const entries = [{ staffId: mine, status: 'PRESENT', checkIn: '2025-04-04T09:00:00+05:30' }, { staffId: theirs, status: 'LEAVE' }];

    const bulk = await request(server).put(`/v1/admin/staff-attendance/dates/${day}`).set('Authorization', auth('main')).send({ entries });
    expect(bulk.status, JSON.stringify(bulk.body)).toBe(200);
    expect(bulk.body).toMatchObject({ date: day, created: 2, updated: 0, unchanged: 0 });
    expect(bulk.body.items.map((i: { staffId: string }) => i.staffId)).toEqual([mine, theirs]);
    const replay = await request(server).put(`/v1/admin/staff-attendance/dates/${day}`).set('Authorization', auth('main')).send({ entries });
    expect(replay.body).toMatchObject({ created: 0, updated: 0, unchanged: 2 });

    const roll = await request(server).get('/v1/admin/staff-attendance/roll-call').query({ date: day }).set('Authorization', auth('mainCoonoor'));
    expect(roll.status).toBe(200);
    expect(roll.body.date).toBe(day);
    const row = roll.body.items.find((i: { staffId: string }) => i.staffId === mine);
    expect(row).toMatchObject({ staffName: `${tag} Shape Coonoor`, designation: tag, warehouseId: coonoorId, staffStatus: 'ACTIVE' });
    expect(row.attendance).toMatchObject({ status: 'PRESENT', checkIn: '2025-04-04T03:30:00.000Z' });
    expect(roll.body.items.some((i: { staffId: string }) => i.staffId === theirs)).toBe(false);
    expect(roll.body.items.every((i: { warehouseId: string }) => i.warehouseId === coonoorId)).toBe(true);
    const s = roll.body.summary;
    expect(s.present + s.absent + s.leave + s.notMarked).toBe(s.total);
    expect(s.total).toBe(roll.body.items.length);

    // Exact month arithmetic for this staff member: PRESENT, ABSENT, LEAVE and the bulk PRESENT above.
    for (const [date, status] of [['2025-04-01', 'PRESENT'], ['2025-04-02', 'ABSENT'], ['2025-04-03', 'LEAVE']]) {
      expect((await request(server).put(markUrl(mine, date!)).set('Authorization', auth('mainCoonoor')).send({ status })).status).toBe(201);
    }
    const summary = await request(server).get('/v1/admin/staff-attendance/summary').query({ month: '2025-04', staffId: mine }).set('Authorization', auth('mainCoonoor'));
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({ from: '2025-04-01', to: '2025-04-30', totals: { present: 2, absent: 1, leave: 1, marked: 4 } });
    expect(summary.body.byStaff).toHaveLength(1);
    expect(summary.body.byStaff[0]).toMatchObject({ staffId: mine, present: 2, absent: 1, leave: 1, marked: 4 });

    const list = await request(server).get('/v1/admin/staff-attendance').query({ staffId: mine, limit: 3 }).set('Authorization', auth('mainCoonoor'));
    expect(list.status).toBe(200);
    expect(list.body.items.map((i: { workDate: string }) => i.workDate)).toEqual(['2025-04-04', '2025-04-03', '2025-04-02']);
    expect(list.body.summary).toEqual({ present: 2, absent: 1, leave: 1, total: 4 });
    expect(list.body.page.hasMore).toBe(true);

    // One bad entry (an unknown staff id) sinks the whole request: the valid first entry changes nothing.
    const sunk = await request(server).put(`/v1/admin/staff-attendance/dates/${day}`).set('Authorization', auth('main')).send({ entries: [{ staffId: mine, status: 'ABSENT' }, { staffId: NIL, status: 'PRESENT' }] });
    expect(sunk.status).toBe(404);
    const unchanged = await request(server).get('/v1/admin/staff-attendance').query({ staffId: mine, from: day, to: day }).set('Authorization', auth('main'));
    expect(unchanged.body.items.map((i: { status: string }) => i.status)).toEqual(['PRESENT']);
  });

  httpIt('BR-83m: the audit rows of the HTTP writes carry ids and statuses only: no name, phone, designation or note anywhere in audit_log for this run\'s staff', async () => {
    const { pool } = await import('../../db/pool.js');
    const audit = await pool.query<{ n: string; leaked: string }>(
      `SELECT count(*)::text AS n,
              count(*) FILTER (WHERE (coalesce(before::text, '') || coalesce(after::text, '')) ~* '(ci-g6|9800011122|"ok")')::text AS leaked
         FROM audit_log
        WHERE entity_id = ANY($1::uuid[])
           OR entity_id IN (SELECT id FROM staff_attendance WHERE staff_id = ANY($1::uuid[]))`,
      [[coonoorStaff, kotagiriStaff]],
    );
    expect(Number(audit.rows[0]!.n)).toBeGreaterThanOrEqual(4);
    expect(audit.rows[0]!.leaked).toBe('0');
  });

  httpIt('BR-295k: through the real router, POST with every detail is 201 and the detail GET returns them all with the account number as last 4 only; the list row gains nothing; a future birth date or an id proof number is 422; a duplicate employee id (other case) is 409 problem+json', async () => {
    const employeeId = `E${Date.now()}`;
    const body = { ...FULL_PROFILE, employeeId, warehouseId: coonoorId, fullName: `${tag} Full`, designation: tag, joinedOn: '2026-01-15', bankAccount: FULL_BANK, emergencyContact: FULL_EMERGENCY };
    const created = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('superAdmin')).send(body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain('123456789012');

    const detail = await request(server).get(`/v1/admin/warehouse-staff/${created.body.id}`).set('Authorization', auth('tohfaAdmin'));
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      ...FULL_PROFILE,
      employeeId,
      email: 'staff.person@example.com',
      bankAccount: { accountHolderName: 'Holder Secretname', bankName: 'State Bank of India', accountNumberLast4: '9012', ifsc: 'SBIN0001234', branchName: 'Ooty Main', accountType: 'SAVINGS' },
      emergencyContact: { name: 'Contact Secretname', relationship: 'SPOUSE', phone: '+919822233344', altPhone: '+919822233355', address: '14 Hiddenroad, Coonoor' },
    });
    expect(JSON.stringify(detail.body)).not.toContain('123456789012');
    // The follow-up bank-account read never had the full number either: it was not stored.
    const followUp = await request(server).get(`/v1/admin/warehouse-staff/${created.body.id}/bank-account`).set('Authorization', auth('main'));
    expect(followUp.status).toBe(200);
    expect(followUp.body).toMatchObject({ accountNumber: null, accountNumberLast4: '9012', accountType: 'SAVINGS' });

    const list = await request(server).get('/v1/admin/warehouse-staff').query({ q: `${tag} Full` }).set('Authorization', auth('superAdmin'));
    expect(list.status).toBe(200);
    expect(Object.keys(list.body.items[0]).sort()).toEqual(['createdAt', 'designation', 'fullName', 'id', 'joinedOn', 'phone', 'staffCode', 'status', 'updatedAt', 'warehouseId']);

    const future = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('superAdmin')).send({ ...body, employeeId: undefined, dateOfBirth: '2999-01-01' });
    expect(future.status).toBe(422);
    expect(future.body.code).toBe('VALIDATION_FAILED');
    expect(future.body.errors).toHaveProperty(['body.dateOfBirth']);
    // BR-298: an Aadhaar number cannot start with 1, so this one is refused on its field, never echoed.
    const idNumber = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('superAdmin')).send({ ...body, employeeId: undefined, idProofNumber: '1234 5678 9012' });
    expect(idNumber.status).toBe(422);
    expect(idNumber.body.errors).toHaveProperty(['body.idProofNumber']);
    expect(JSON.stringify(idNumber.body)).not.toContain('123456789012');

    const dup = await request(server).post('/v1/admin/warehouse-staff').set('Authorization', auth('main')).send({ ...body, warehouseId: kotagiriId, employeeId: employeeId.toLowerCase() });
    expect(dup.status, JSON.stringify(dup.body)).toBe(409);
    expect(dup.headers['content-type']).toContain('application/problem+json');
    expect(dup.body.code).toBe('STAFF_EMPLOYEE_ID_TAKEN');

    const patched = await request(server).patch(`/v1/admin/warehouse-staff/${created.body.id}`).set('Authorization', auth('main')).send({ city: 'Coonoor', email: null });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ city: 'Coonoor', email: null, employeeId });
  });
});

// ---------------------------------------------------------------------------
// BR-84q / BR-84r / BR-84t (narrowed by the owner): a caller WITHOUT admin.staff.manage (a Sub
// Warehouse Admin) reads only name, designation and attendance of a staff member. Every staff and
// attendance read, and every mark response, is an ALLOW-LIST for it; a holder of admin.staff.manage
// reaching the staff member's warehouse (Super, TOHFA, Main) keeps the full shape exactly as before.
// ---------------------------------------------------------------------------
describe('BR-84r limited staff view without admin.staff.manage (mocked repo)', () => {
  const MANAGE = 'admin.staff.manage';
  const W = newId();
  const STAFF_ID = newId();
  const ATT_ID = newId();
  const ADMIN_ID = newId();
  const unitNow = new Date('2026-03-10T20:00:00Z'); // 2026-03-11 in Asia/Kolkata
  const DAY = '2026-03-11';

  const staffRow = {
    id: STAFF_ID, staffCode: 'STF-0042', warehouseId: W, fullName: 'Karthik R', designation: 'Loader', phone: '+919876543210',
    joinedOn: '2026-01-15', status: 'ACTIVE' as const, createdAt: unitNow.toISOString(), updatedAt: null,
  };
  const detailRow = {
    ...staffRow,
    ...FULL_PROFILE,
    email: 'staff.person@example.com',
    idProofNumberLast4: '9012',
    photoKey: 'staff-photo/key-1',
    attachments: [{ id: newId(), docType: 'ID_PROOF' as const, mimeType: 'application/pdf', storageKey: 'staff-document/key-2', createdAt: unitNow.toISOString() }],
    bankAccount: { accountHolderName: 'Holder Secretname', bankName: 'State Bank of India', accountNumberLast4: '9012', ifsc: 'SBIN0001234', branchName: 'Ooty Main', accountType: 'SAVINGS' as const },
    emergencyContact: { name: 'Contact Secretname', relationship: 'SPOUSE', phone: '+919811100099', altPhone: null, address: '12 Secretlane' },
  };
  const attendanceRow: AttendanceRecord = {
    id: ATT_ID, staffId: STAFF_ID, staffCode: 'STF-0042', staffName: 'Karthik R', designation: 'Loader', warehouseId: W,
    workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null, markedBy: ADMIN_ID,
    createdAt: unitNow.toISOString(), updatedAt: null,
  };
  const rollCallRow = {
    staffId: STAFF_ID, staffCode: 'STF-0042', staffName: 'Karthik R', designation: 'Loader', warehouseId: W, staffStatus: 'ACTIVE' as const,
    attendance: { id: ATT_ID, status: 'PRESENT' as const, checkIn: null, checkOut: null, note: 'On time' },
  };
  const summaryRow = { staffId: STAFF_ID, staffCode: 'STF-0042', staffName: 'Karthik R', designation: 'Loader', warehouseId: W, present: 3, absent: 1, leave: 0, marked: 4 };
  const historyRow = {
    id: newId(), action: 'CREATED' as const, fromStatus: null, fromCheckIn: null, fromCheckOut: null, fromNote: null,
    toStatus: 'PRESENT' as const, toCheckIn: null, toCheckOut: null, toNote: null, changedBy: ADMIN_ID, createdAt: unitNow.toISOString(),
  };

  function svcFor() {
    let row: AttendanceRecord | null = null;
    const impl: Record<string, (...args: never[]) => unknown> = {
      findStaffDetail: async () => structuredClone(detailRow),
      findStaffById: async () => ({ ...staffRow }),
      listStaff: async () => ({ items: [{ ...staffRow }], next: null }),
      rollCall: async () => [structuredClone(rollCallRow)],
      listAttendance: async () => ({ items: [{ ...attendanceRow }], next: null }),
      countAttendance: async () => ({ present: 1, absent: 0, leave: 0, total: 1 }),
      getMaxRangeDays: async () => 366,
      summaryByStaff: async () => [{ ...summaryRow }],
      findAttendanceByStaffDay: async () => ({ ...attendanceRow }),
      listHistory: async () => [{ ...historyRow }],
      findAttendanceForUpdate: async () => row,
      insertAttendance: async (_db: unknown, input: { status: AttendanceRecord['status']; checkIn: string | null; checkOut: string | null; note: string | null }) => {
        row = { ...attendanceRow, status: input.status, checkIn: input.checkIn, checkOut: input.checkOut, note: input.note };
        return row;
      },
    };
    const repo = new Proxy({} as WarehouseStaffRepo, {
      get: (_target, prop: string) => impl[prop] ?? (() => { throw new Error(`repo.${prop} must not be called`); }),
    });
    const tx = { query: async () => ({ rows: [{ id: newId() }], rowCount: 1 }) } as unknown as Executor;
    return createWarehouseStaffService({
      repo,
      db: tx,
      runTx: async (fn) => fn(tx),
      now: () => unitNow,
      storage: { download: async () => null, generateReadUrl: async (key: string) => `https://signed.example/${key}` },
    });
  }

  const sub = (permission: string) => aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [W], permission });
  const main = (permission: string) => aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [], permission });
  const sa = (permission: string) => aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission });

  /** Every key at every depth of a JSON value. */
  function deepKeys(value: unknown, out: string[] = []): string[] {
    if (Array.isArray(value)) value.forEach((v) => deepKeys(v, out));
    else if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) { out.push(k); deepKeys(v, out); }
    }
    return out;
  }
  const DENIED = /bank|ifsc|emergency|document|dateofbirth|address|phone/i;
  function expectNoPersonalKeys(value: unknown): void {
    const leaked = deepKeys(value).filter((k) => DENIED.test(k));
    expect(leaked, `denied keys present: ${leaked.join(', ')}`).toEqual([]);
    // And no personal VALUE either (a renamed key could still carry one).
    const text = JSON.stringify(value);
    for (const secret of ['Secretname', 'Secretlane', '+919876543210', '+919811100099', 'SBIN0001234', '9012', '1990-05-17', 'signed.example', 'STF-0042', ADMIN_ID, W]) {
      expect(text, secret).not.toContain(secret);
    }
  }

  it('BR-84q: Sub gets name, designation and attendance only, no bank/emergency/documents/DOB/address (GET /admin/warehouse-staff/{id})', async () => {
    const detail = await svcFor().getStaff(sub('admin.staff.list_view'), STAFF_ID, null);
    expect(detail).toEqual({ id: STAFF_ID, fullName: 'Karthik R', designation: 'Loader' });
    expectNoPersonalKeys(detail);
  });

  it('BR-84r: Sub roster list rows are the same allow-list (id, name, designation), the page meta is kept', async () => {
    const list = await svcFor().listStaff(sub('admin.staff.list_view'), listStaffQuery.parse({}), null);
    expect(list.items).toEqual([{ id: STAFF_ID, fullName: 'Karthik R', designation: 'Loader' }]);
    expect(list.page).toEqual({ nextCursor: null, hasMore: false });
    expectNoPersonalKeys(list);
  });

  it('BR-84r: Sub attendance reads (roll call, list, summary, per-staff history) carry staff id, name, designation and the attendance only', async () => {
    const svc = svcFor();
    const view = sub('admin.staff.attendance.view');
    const roll = await svc.rollCall(view, { date: DAY }, null);
    expect(roll.items).toEqual([
      { staffId: STAFF_ID, staffName: 'Karthik R', designation: 'Loader', attendance: { status: 'PRESENT', checkIn: null, checkOut: null, note: 'On time' } },
    ]);
    expect(roll.summary).toEqual({ present: 1, absent: 0, leave: 0, notMarked: 0, total: 1 });
    expectNoPersonalKeys(roll);

    const list = await svc.listAttendance(view, listAttendanceQuery.parse({ staffId: STAFF_ID }), null);
    expect(list.items).toEqual([
      { staffId: STAFF_ID, staffName: 'Karthik R', designation: 'Loader', workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null },
    ]);
    expectNoPersonalKeys(list);

    const summary = await svc.attendanceSummary(view, attendanceSummaryQuery.parse({ month: '2026-03' }), null);
    expect(summary.byStaff).toEqual([{ staffId: STAFF_ID, staffName: 'Karthik R', designation: 'Loader', present: 3, absent: 1, leave: 0, marked: 4 }]);
    expectNoPersonalKeys(summary);

    const history = await svc.attendanceHistory(view, STAFF_ID, DAY, null);
    expect(history.items).toEqual([
      { action: 'CREATED', fromStatus: null, fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: null, toCheckOut: null, toNote: null, createdAt: unitNow.toISOString() },
    ]);
    expectNoPersonalKeys(history);
  });

  it('BR-84t: a Sub mark response (single and bulk) is the limited attendance shape; marking itself is unchanged', async () => {
    const one = await svcFor().markAttendance(sub('admin.staff.attendance.mark'), STAFF_ID, DAY, { status: 'PRESENT' }, null, null);
    expect(one.created).toBe(true);
    expect(one.attendance).toEqual({ staffId: STAFF_ID, staffName: 'Karthik R', designation: 'Loader', workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null });
    expectNoPersonalKeys(one);
    const bulk = await svcFor().markAttendanceBulk(sub('admin.staff.attendance.mark'), DAY, { entries: [{ staffId: STAFF_ID, status: 'PRESENT' }] }, null, null);
    expect(bulk).toEqual({
      date: DAY,
      items: [{ staffId: STAFF_ID, staffName: 'Karthik R', designation: 'Loader', workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null }],
      created: 1, updated: 0, unchanged: 0,
    });
    expectNoPersonalKeys(bulk);
  });

  it('BR-84r: a scope for another permission, or a manage grant not reaching the staff member\'s warehouse, does not unlock the full shape', async () => {
    const wrong = sub('admin.staff.list_view'); // a scope, but not for admin.staff.manage
    expect(await svcFor().getStaff(sub('admin.staff.list_view'), STAFF_ID, wrong)).toEqual({ id: STAFF_ID, fullName: 'Karthik R', designation: 'Loader' });
    const elsewhere = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [newId()], permission: MANAGE });
    expectNoPersonalKeys(await svcFor().getStaff(main('admin.staff.list_view'), STAFF_ID, elsewhere));
  });

  it('BR-84r: Main and Super Admin (holding admin.staff.manage) still get the FULL detail, roster, attendance and mark shapes exactly as before', async () => {
    for (const make of [main, sa]) {
      const manage = make(MANAGE);
      const svc = svcFor();
      const detail = await svc.getStaff(make('admin.staff.list_view'), STAFF_ID, manage);
      expect(staffDetailResponse.strict().parse(detail)).toEqual(detail);
      expect(detail).toMatchObject({
        staffCode: 'STF-0042', warehouseId: W, phone: '+919876543210', dateOfBirth: '1990-05-17', addressLine: '12 Secretlane, Fernhill',
        bankAccount: { ifsc: 'SBIN0001234', accountNumberLast4: '9012' }, emergencyContact: { name: 'Contact Secretname' },
        photoUrl: 'https://signed.example/staff-photo/key-1',
      });
      expect((detail as { documents: unknown[] }).documents).toHaveLength(1);

      const list = await svc.listStaff(make('admin.staff.list_view'), listStaffQuery.parse({}), manage);
      expect(list.items).toEqual([staffRow]);
      const roll = await svc.rollCall(make('admin.staff.attendance.view'), { date: DAY }, manage);
      expect(roll.items).toEqual([rollCallRow]);
      const att = await svc.listAttendance(make('admin.staff.attendance.view'), listAttendanceQuery.parse({}), manage);
      expect(att.items).toEqual([attendanceRow]);
      const summary = await svc.attendanceSummary(make('admin.staff.attendance.view'), attendanceSummaryQuery.parse({ month: '2026-03' }), manage);
      expect(summary.byStaff).toEqual([summaryRow]);
      const history = await svc.attendanceHistory(make('admin.staff.attendance.view'), STAFF_ID, DAY, manage);
      expect(history.items).toEqual([historyRow]);
      const mark = await svcFor().markAttendance(make('admin.staff.attendance.mark'), STAFF_ID, DAY, { status: 'PRESENT' }, null, manage);
      expect(mark.attendance).toEqual(attendanceRow);
    }
  });

  it('BR-84r: the limited response schemas are strict allow-lists: an extra key (phone, bank account) fails them', () => {
    expect(staffLimitedResponse.safeParse({ id: STAFF_ID, fullName: 'K', designation: 'L' }).success).toBe(true);
    expect(staffLimitedResponse.safeParse({ id: STAFF_ID, fullName: 'K', designation: 'L', phone: null }).success).toBe(false);
    expect(attendanceLimitedResponse.safeParse({ staffId: STAFF_ID, staffName: 'K', designation: 'L', workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null }).success).toBe(true);
    expect(attendanceLimitedResponse.safeParse({ staffId: STAFF_ID, staffName: 'K', designation: 'L', workDate: DAY, status: 'PRESENT', checkIn: null, checkOut: null, note: null, markedBy: ADMIN_ID }).success).toBe(false);
  });
});
