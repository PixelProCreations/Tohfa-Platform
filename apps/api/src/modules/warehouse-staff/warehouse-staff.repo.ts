/**
 * Module 14 (Warehouse Staff and Attendance): SQL only.
 *
 * Warehouse scoping uses `warehouseScopeFilter` (src/rbac/warehouseScope.ts), never `scopedWhere`:
 * `scopedWhere` fails closed for a Main Warehouse Admin, who has no warehouse dimension, and this
 * module's `own` grants include that role. The filter is applied inside every query that reads or
 * locks a staff row, so a row outside the caller's scope is simply absent (CLAUDE.md 2.1).
 *
 * `work_date` is a `date` column read back as `YYYY-MM-DD` text (never a JS Date, which would
 * shift it by the server's time zone). The history rows are written by the trigger in
 * db/migrations/0057_staff_attendance_history.sql, not by this file.
 */
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseScopeFilter } from '../../rbac/warehouseScope.js';
import type {
  AttendanceStatus,
  StaffStatus,
  StaffBankAccountBody,
  StaffBankAccountResponse,
  StaffDocumentBody,
  StaffDocumentResponse,
  StaffDocumentType,
  StaffEmergencyContactBody,
  StaffEmergencyContactResponse,
  StaffAttachmentDocType,
  StaffDetailResponse,
  StaffProfileField,
} from './warehouse-staff.schema.js';

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
export interface StaffRecord {
  id: string;
  staffCode: string;
  warehouseId: string;
  fullName: string;
  designation: string;
  phone: string | null;
  joinedOn: string;
  status: StaffStatus;
  createdAt: string;
  updatedAt: string | null;
}

/** BR-295 scalars, every one nullable. */
export type StaffProfile = Pick<StaffDetailResponse, StaffProfileField>;

/** BR-299: one uploaded file of a staff record, with its storage KEY (the service signs it; never answered). */
export interface StaffAttachmentRecord {
  id: string;
  docType: StaffAttachmentDocType;
  mimeType: string;
  storageKey: string;
  createdAt: string;
}

/**
 * The detail read as stored: the photo and the documents as storage KEYS. The service turns them
 * into short-lived signed URLs (BR-299), so a key never reaches a response.
 */
export type StaffDetailRecord = Omit<StaffDetailResponse, 'photoUrl' | 'documents'> & {
  photoKey: string | null;
  attachments: StaffAttachmentRecord[];
};

export interface NewStaffInput extends StaffProfile {
  warehouseId: string;
  fullName: string;
  designation: string;
  phone: string | null;
  joinedOn: string;
  status: StaffStatus;
  /** BR-298: the last 4 characters only; the repo never receives the full number. */
  idProofNumberLast4: string | null;
  /** BR-299: the storage key of the sanitised STAFF_PHOTO upload. */
  photoKey: string | null;
}

export interface StaffPatch extends Partial<StaffProfile> {
  fullName?: string;
  designation?: string;
  phone?: string | null;
  joinedOn?: string;
  status?: StaffStatus;
  idProofNumberLast4?: string | null;
  photoKey?: string | null;
}

/** BR-299: a STAFF_DOCUMENT upload attached to a staff record. */
export interface NewStaffAttachment {
  docType: StaffAttachmentDocType;
  uploadId: string;
  /** The type sniffed from the bytes (after re-encoding for an image), never the client's claim. */
  mimeType: string;
  uploadedBy: string;
}

/** Create-time bank account: the repo never receives the full account number (BR-295). */
export interface NewStaffBankAccount {
  accountHolderName: string;
  bankName: string;
  accountNumberLast4: string;
  ifsc: string;
  branchName: string;
  accountType: 'SAVINGS' | 'CURRENT';
}

export interface NewStaffEmergencyContact {
  name: string;
  relationship: string;
  mobile: string;
  altMobile: string | null;
  address: string | null;
}

export interface StaffFilters {
  warehouseId?: string | undefined;
  status?: StaffStatus | undefined;
  q?: string | undefined;
  /**
   * BR-84r: the caller's `admin.staff.manage` scope, or null/absent for none. `q` matches the staff
   * CODE only on rows in a warehouse this scope reaches (the rows the caller sees in full); on every
   * other row it matches the name alone, so a limited caller cannot probe staff codes by searching.
   */
  codeSearchScope?: ResolvedScope | null | undefined;
}

export interface StaffCursor {
  fullName: string;
  id: string;
}

export interface AttendanceRecord {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
  workDate: string;
  status: AttendanceStatus;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
  markedBy: string;
  createdAt: string;
  updatedAt: string | null;
}

/** The mutable part of an attendance row; the same shape is compared to decide "no change". */
export interface AttendanceValues {
  status: AttendanceStatus;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
}

export interface NewAttendanceInput extends AttendanceValues {
  staffId: string;
  warehouseId: string;
  workDate: string;
  markedBy: string;
}

export interface AttendanceFilters {
  staffId?: string | undefined;
  warehouseId?: string | undefined;
  status?: AttendanceStatus | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export interface AttendanceCursor {
  workDate: string;
  id: string;
}

export interface StatusCounts {
  present: number;
  absent: number;
  leave: number;
  total: number;
}

export interface RollCallRecord {
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
  staffStatus: StaffStatus;
  attendance: { id: string; status: AttendanceStatus; checkIn: string | null; checkOut: string | null; note: string | null } | null;
}

export interface StaffSummaryRecord {
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
  present: number;
  absent: number;
  leave: number;
  marked: number;
}

export interface HistoryRecord {
  id: string;
  action: 'CREATED' | 'UPDATED';
  fromStatus: AttendanceStatus | null;
  fromCheckIn: string | null;
  fromCheckOut: string | null;
  fromNote: string | null;
  toStatus: AttendanceStatus;
  toCheckIn: string | null;
  toCheckOut: string | null;
  toNote: string | null;
  changedBy: string;
  createdAt: string;
}

export interface Page<T, C> {
  items: T[];
  next: C | null;
}

/** 366 is the one-year bound; it matches the row seeded by migration 0056. */
const DEFAULT_MAX_RANGE_DAYS = 366;

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
interface StaffRow {
  id: string;
  staff_code: string;
  warehouse_id: string;
  full_name: string;
  designation: string;
  phone: string | null;
  joined_on: string;
  status: StaffStatus;
  created_at: Date;
  updated_at: Date | null;
}

interface AttendanceRow {
  id: string;
  staff_id: string;
  staff_code: string;
  staff_name: string;
  designation: string;
  warehouse_id: string;
  work_date: string;
  status: AttendanceStatus;
  check_in: Date | null;
  check_out: Date | null;
  note: string | null;
  marked_by: string;
  created_at: Date;
  updated_at: Date | null;
}

const STAFF_COLUMNS = `s.id, s.staff_code, s.warehouse_id, s.full_name, s.designation, s.phone,
       to_char(s.joined_on, 'YYYY-MM-DD') AS joined_on, s.status, s.created_at, s.updated_at`;

/**
 * BR-295 field -> column. The single map used by insert, update and the detail read, so a field
 * cannot be written under one name and read under another. `date` columns are cast on the way in
 * and read back as YYYY-MM-DD text (never a JS Date, which would shift with the server time zone).
 */
const PROFILE_COLUMNS: Record<StaffProfileField, { column: string; date?: true }> = {
  dateOfBirth: { column: 'date_of_birth', date: true },
  gender: { column: 'gender' },
  maritalStatus: { column: 'marital_status' },
  guardianName: { column: 'guardian_name' },
  nationality: { column: 'nationality' },
  preferredLanguage: { column: 'preferred_language' },
  bloodGroup: { column: 'blood_group' },
  altPhone: { column: 'alt_phone' },
  email: { column: 'email' },
  addressLine: { column: 'address_line' },
  state: { column: 'state' },
  district: { column: 'district' },
  city: { column: 'city' },
  pinCode: { column: 'pin_code' },
  idProofType: { column: 'id_proof_type' },
  idProofName: { column: 'id_proof_name' },
  employeeId: { column: 'employee_id' },
  employmentType: { column: 'employment_type' },
  department: { column: 'department' },
};
const PROFILE_FIELDS = Object.keys(PROFILE_COLUMNS) as StaffProfileField[];

/** Placeholder for one profile value: `$n::date` for a date column. */
const profileParam = (field: StaffProfileField, placeholder: string): string =>
  PROFILE_COLUMNS[field].date === true ? `${placeholder}::date` : placeholder;

/** Selects every profile column aliased to its camelCase field name. */
const PROFILE_SELECT = PROFILE_FIELDS.map((field) => {
  const { column, date } = PROFILE_COLUMNS[field];
  return date === true ? `to_char(s.${column}, 'YYYY-MM-DD') AS "${field}"` : `s.${column} AS "${field}"`;
}).join(',\n       ');

const ATTENDANCE_SELECT = `
  SELECT a.id, a.staff_id, s.staff_code, s.full_name AS staff_name, s.designation, a.warehouse_id,
         to_char(a.work_date, 'YYYY-MM-DD') AS work_date, a.status, a.check_in, a.check_out, a.note,
         a.marked_by, a.created_at, a.updated_at
    FROM staff_attendance a
    JOIN warehouse_staff s ON s.id = a.staff_id`;

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

function mapStaff(row: StaffRow): StaffRecord {
  return {
    id: row.id,
    staffCode: row.staff_code,
    warehouseId: row.warehouse_id,
    fullName: row.full_name,
    designation: row.designation,
    phone: row.phone,
    joinedOn: row.joined_on,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: iso(row.updated_at),
  };
}

function mapAttendance(row: AttendanceRow): AttendanceRecord {
  return {
    id: row.id,
    staffId: row.staff_id,
    staffCode: row.staff_code,
    staffName: row.staff_name,
    designation: row.designation,
    warehouseId: row.warehouse_id,
    workDate: row.work_date,
    status: row.status,
    checkIn: iso(row.check_in),
    checkOut: iso(row.check_out),
    note: row.note,
    markedBy: row.marked_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: iso(row.updated_at),
  };
}

/** Escapes LIKE metacharacters so a search for "50%" finds "50%" and not everything. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Tiny positional-parameter builder: `add(value)` returns the `$n` placeholder. */
class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

function staffWhere(scope: ResolvedScope, filters: StaffFilters, params: Params): string[] {
  const filter = warehouseScopeFilter(scope, 's.warehouse_id', params.values.length + 1);
  params.values.push(...filter.params);
  const clauses = [filter.sql];
  if (filters.warehouseId !== undefined) clauses.push(`s.warehouse_id = ${params.add(filters.warehouseId)}::uuid`);
  if (filters.status !== undefined) clauses.push(`s.status = ${params.add(filters.status)}`);
  if (filters.q !== undefined) {
    const pattern = params.add(likePattern(filters.q));
    let codeMatch = 'FALSE';
    if (filters.codeSearchScope !== undefined && filters.codeSearchScope !== null) {
      const reach = warehouseScopeFilter(filters.codeSearchScope, 's.warehouse_id', params.values.length + 1);
      params.values.push(...reach.params);
      codeMatch = `(${reach.sql} AND s.staff_code ILIKE ${pattern})`;
    }
    clauses.push(`(s.full_name ILIKE ${pattern} OR ${codeMatch})`);
  }
  return clauses;
}

function attendanceWhere(scope: ResolvedScope, filters: AttendanceFilters, params: Params): string[] {
  const filter = warehouseScopeFilter(scope, 'a.warehouse_id', params.values.length + 1);
  params.values.push(...filter.params);
  const clauses = [filter.sql];
  if (filters.staffId !== undefined) clauses.push(`a.staff_id = ${params.add(filters.staffId)}::uuid`);
  if (filters.warehouseId !== undefined) clauses.push(`a.warehouse_id = ${params.add(filters.warehouseId)}::uuid`);
  if (filters.status !== undefined) clauses.push(`a.status = ${params.add(filters.status)}`);
  if (filters.from !== undefined) clauses.push(`a.work_date >= ${params.add(filters.from)}::date`);
  if (filters.to !== undefined) clauses.push(`a.work_date <= ${params.add(filters.to)}::date`);
  return clauses;
}

// ---------------------------------------------------------------------------
// Repo
// ---------------------------------------------------------------------------
export interface WarehouseStaffRepo {
  activeWarehouseExists(db: Executor, id: string): Promise<boolean>;
  insertStaff(db: Executor, input: NewStaffInput): Promise<StaffRecord>;
  /** BR-295: the staff row with every detail, its bank account (last 4 only) and emergency contact. */
  findStaffDetail(db: Executor, scope: ResolvedScope, id: string): Promise<StaffDetailRecord | null>;
  insertStaffBankAccount(db: Executor, staffId: string, input: NewStaffBankAccount): Promise<void>;
  insertStaffEmergencyContact(db: Executor, staffId: string, input: NewStaffEmergencyContact): Promise<void>;
  /** BR-299. Throws the raw pg 23505 on `uq_warehouse_staff_attachments_upload` when the upload backs another record. */
  insertStaffAttachment(db: Executor, staffId: string, input: NewStaffAttachment): Promise<void>;
  /** `lock` takes a row lock inside the caller's transaction: SHARE to mark, UPDATE to change the staff row. */
  findStaffById(db: Executor, scope: ResolvedScope, id: string, lock?: 'SHARE' | 'UPDATE'): Promise<StaffRecord | null>;
  listStaff(
    db: Executor,
    scope: ResolvedScope,
    filters: StaffFilters,
    limit: number,
    cursor?: StaffCursor,
  ): Promise<Page<StaffRecord, StaffCursor>>;
  updateStaff(db: Executor, id: string, patch: StaffPatch): Promise<StaffRecord>;
  findAttendanceForUpdate(db: Executor, staffId: string, workDate: string): Promise<AttendanceRecord | null>;
  /** Null when a concurrent request inserted the same (staff, day) first. */
  insertAttendance(db: Executor, input: NewAttendanceInput): Promise<AttendanceRecord | null>;
  updateAttendance(db: Executor, id: string, values: AttendanceValues, markedBy: string): Promise<AttendanceRecord>;
  listAttendance(
    db: Executor,
    scope: ResolvedScope,
    filters: AttendanceFilters,
    limit: number,
    cursor?: AttendanceCursor,
  ): Promise<Page<AttendanceRecord, AttendanceCursor>>;
  countAttendance(db: Executor, scope: ResolvedScope, filters: AttendanceFilters): Promise<StatusCounts>;
  rollCall(db: Executor, scope: ResolvedScope, workDate: string, warehouseId?: string): Promise<RollCallRecord[]>;
  summaryByStaff(
    db: Executor,
    scope: ResolvedScope,
    from: string,
    to: string,
    filters: { staffId?: string | undefined; warehouseId?: string | undefined },
  ): Promise<StaffSummaryRecord[]>;
  listHistory(db: Executor, attendanceId: string): Promise<HistoryRecord[]>;
  findAttendanceByStaffDay(db: Executor, scope: ResolvedScope, staffId: string, workDate: string): Promise<AttendanceRecord | null>;
  getMaxRangeDays(db: Executor): Promise<number>;
  getBankAccount(db: Executor, staffId: string): Promise<StaffBankAccountResponse | null>;
  upsertBankAccount(db: Executor, staffId: string, input: StaffBankAccountBody): Promise<StaffBankAccountResponse>;
  listDocuments(db: Executor, staffId: string): Promise<StaffDocumentResponse[]>;
  createDocument(db: Executor, staffId: string, input: StaffDocumentBody): Promise<StaffDocumentResponse>;
  getEmergencyContact(db: Executor, staffId: string): Promise<StaffEmergencyContactResponse | null>;
  upsertEmergencyContact(db: Executor, staffId: string, input: StaffEmergencyContactBody): Promise<StaffEmergencyContactResponse>;
}

export const warehouseStaffRepo: WarehouseStaffRepo = {
  async activeWarehouseExists(db, id) {
    const result = await db.query(`SELECT 1 FROM warehouses WHERE id = $1 AND is_active AND deleted_at IS NULL`, [id]);
    return result.rowCount === 1;
  },

  async insertStaff(db, input) {
    const params = new Params();
    const columns = ['warehouse_id', 'full_name', 'designation', 'phone', 'joined_on', 'status', 'id_proof_number_last4', 'photo_key'];
    const values = [
      params.add(input.warehouseId),
      params.add(input.fullName),
      params.add(input.designation),
      params.add(input.phone),
      `${params.add(input.joinedOn)}::date`,
      params.add(input.status),
      params.add(input.idProofNumberLast4),
      params.add(input.photoKey),
    ];
    for (const field of PROFILE_FIELDS) {
      columns.push(PROFILE_COLUMNS[field].column);
      values.push(profileParam(field, params.add(input[field])));
    }
    const result = await db.query<StaffRow>(
      `INSERT INTO warehouse_staff AS s (${columns.join(', ')})
       VALUES (${values.join(', ')})
    RETURNING ${STAFF_COLUMNS}`,
      params.values,
    );
    return mapStaff(result.rows[0]!);
  },

  async findStaffDetail(db, scope, id) {
    const params = new Params();
    const idParam = params.add(id);
    const where = staffWhere(scope, {}, params);
    const result = await db.query<
      StaffRow &
        StaffProfile & {
          id_proof_number_last4: string | null;
          photo_key: string | null;
          bank_holder: string | null;
          bank_name: string | null;
          bank_last4: string | null;
          bank_ifsc: string | null;
          bank_branch: string | null;
          bank_type: 'SAVINGS' | 'CURRENT' | null;
          bank_id: string | null;
          ec_id: string | null;
          ec_name: string | null;
          ec_relationship: string | null;
          ec_mobile: string | null;
          ec_alt_mobile: string | null;
          ec_address: string | null;
        }
    >(
      // The full account number is never selected: only account_number_last4 (BR-295).
      `SELECT ${STAFF_COLUMNS},
              ${PROFILE_SELECT},
              s.id_proof_number_last4, s.photo_key,
              b.id AS bank_id, b.account_holder_name AS bank_holder, b.bank_name, b.account_number_last4 AS bank_last4,
              b.ifsc AS bank_ifsc, b.branch_name AS bank_branch, b.account_type AS bank_type,
              e.id AS ec_id, e.name AS ec_name, e.relationship AS ec_relationship, e.mobile AS ec_mobile,
              e.alt_mobile AS ec_alt_mobile, e.address AS ec_address
         FROM warehouse_staff s
    LEFT JOIN warehouse_staff_bank_accounts b ON b.staff_id = s.id
    LEFT JOIN warehouse_staff_emergency_contacts e ON e.staff_id = s.id
        WHERE s.id = ${idParam}::uuid AND ${where.join(' AND ')}`,
      params.values,
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    const profile = Object.fromEntries(PROFILE_FIELDS.map((field) => [field, row[field] ?? null])) as StaffProfile;
    // BR-299: the storage keys come from `uploads`, the one place a key is recorded.
    const attachments = await db.query<{ id: string; doc_type: StaffAttachmentDocType; mime_type: string; storage_key: string; created_at: Date }>(
      `SELECT a.id, a.doc_type, a.mime_type, u.storage_key, a.created_at
         FROM warehouse_staff_attachments a
         JOIN uploads u ON u.id = a.upload_id
        WHERE a.staff_id = $1
     ORDER BY a.created_at, a.doc_type`,
      [row.id],
    );
    return {
      ...mapStaff(row),
      ...profile,
      idProofNumberLast4: row.id_proof_number_last4,
      photoKey: row.photo_key,
      attachments: attachments.rows.map((a) => ({
        id: a.id,
        docType: a.doc_type,
        mimeType: a.mime_type,
        storageKey: a.storage_key,
        createdAt: a.created_at.toISOString(),
      })),
      bankAccount:
        row.bank_id === null
          ? null
          : {
              accountHolderName: row.bank_holder!,
              bankName: row.bank_name!,
              accountNumberLast4: row.bank_last4,
              ifsc: row.bank_ifsc!,
              branchName: row.bank_branch!,
              accountType: row.bank_type,
            },
      emergencyContact:
        row.ec_id === null
          ? null
          : {
              name: row.ec_name!,
              relationship: row.ec_relationship!,
              phone: row.ec_mobile!,
              altPhone: row.ec_alt_mobile,
              address: row.ec_address,
            },
    };
  },

  async insertStaffBankAccount(db, staffId, input) {
    // account_number is written NULL: only the last 4 digits are kept (BR-295, as BR-53).
    await db.query(
      `INSERT INTO warehouse_staff_bank_accounts
              (staff_id, account_holder_name, account_number, account_number_last4, ifsc, bank_name, branch_name, account_type)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
      [staffId, input.accountHolderName, input.accountNumberLast4, input.ifsc, input.bankName, input.branchName, input.accountType],
    );
  },

  async insertStaffEmergencyContact(db, staffId, input) {
    await db.query(
      `INSERT INTO warehouse_staff_emergency_contacts (staff_id, name, relationship, mobile, alt_mobile, address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [staffId, input.name, input.relationship, input.mobile, input.altMobile, input.address],
    );
  },

  async insertStaffAttachment(db, staffId, input) {
    await db.query(
      `INSERT INTO warehouse_staff_attachments (staff_id, doc_type, upload_id, mime_type, uploaded_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [staffId, input.docType, input.uploadId, input.mimeType, input.uploadedBy],
    );
  },

  async findStaffById(db, scope, id, lock) {
    const params = new Params();
    const idParam = params.add(id);
    const where = staffWhere(scope, {}, params);
    const result = await db.query<StaffRow>(
      `SELECT ${STAFF_COLUMNS}
         FROM warehouse_staff s
        WHERE s.id = ${idParam}::uuid AND ${where.join(' AND ')}
        ${lock === undefined ? '' : `FOR ${lock} OF s`}`,
      params.values,
    );
    const row = result.rows[0];
    return row === undefined ? null : mapStaff(row);
  },

  async listStaff(db, scope, filters, limit, cursor) {
    const params = new Params();
    const clauses = staffWhere(scope, filters, params);
    if (cursor !== undefined) {
      clauses.push(`(s.full_name, s.id) > (${params.add(cursor.fullName)}, ${params.add(cursor.id)}::uuid)`);
    }
    const result = await db.query<StaffRow>(
      `SELECT ${STAFF_COLUMNS}
         FROM warehouse_staff s
        WHERE ${clauses.join(' AND ')}
     ORDER BY s.full_name, s.id
        LIMIT ${params.add(limit + 1)}`,
      params.values,
    );
    const rows = result.rows.slice(0, limit).map(mapStaff);
    const last = rows[rows.length - 1];
    const next = result.rows.length > limit && last !== undefined ? { fullName: last.fullName, id: last.id } : null;
    return { items: rows, next };
  },

  async updateStaff(db, id, patch) {
    const params = new Params();
    const sets: string[] = [];
    if (patch.fullName !== undefined) sets.push(`full_name = ${params.add(patch.fullName)}`);
    if (patch.designation !== undefined) sets.push(`designation = ${params.add(patch.designation)}`);
    if (patch.phone !== undefined) sets.push(`phone = ${params.add(patch.phone)}`);
    if (patch.joinedOn !== undefined) sets.push(`joined_on = ${params.add(patch.joinedOn)}::date`);
    if (patch.status !== undefined) sets.push(`status = ${params.add(patch.status)}`);
    if (patch.idProofNumberLast4 !== undefined) sets.push(`id_proof_number_last4 = ${params.add(patch.idProofNumberLast4)}`);
    if (patch.photoKey !== undefined) sets.push(`photo_key = ${params.add(patch.photoKey)}`);
    for (const field of PROFILE_FIELDS) {
      const value = patch[field];
      if (value !== undefined) sets.push(`${PROFILE_COLUMNS[field].column} = ${profileParam(field, params.add(value))}`);
    }
    if (sets.length === 0) throw new Error('updateStaff called with an empty patch');
    const result = await db.query<StaffRow>(
      `UPDATE warehouse_staff s
          SET ${sets.join(', ')}
        WHERE s.id = ${params.add(id)}::uuid
    RETURNING ${STAFF_COLUMNS}`,
      params.values,
    );
    return mapStaff(result.rows[0]!);
  },

  async findAttendanceForUpdate(db, staffId, workDate) {
    const result = await db.query<{ id: string }>(
      `SELECT id FROM staff_attendance WHERE staff_id = $1 AND work_date = $2::date FOR UPDATE`,
      [staffId, workDate],
    );
    const found = result.rows[0];
    if (found === undefined) return null;
    const row = await db.query<AttendanceRow>(`${ATTENDANCE_SELECT} WHERE a.id = $1`, [found.id]);
    return mapAttendance(row.rows[0]!);
  },

  async insertAttendance(db, input) {
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO staff_attendance (staff_id, warehouse_id, work_date, status, check_in, check_out, note, marked_by)
       VALUES ($1, $2, $3::date, $4, $5::timestamptz, $6::timestamptz, $7, $8)
       ON CONFLICT (staff_id, work_date) DO NOTHING
    RETURNING id`,
      [input.staffId, input.warehouseId, input.workDate, input.status, input.checkIn, input.checkOut, input.note, input.markedBy],
    );
    const id = inserted.rows[0]?.id;
    if (id === undefined) return null;
    const row = await db.query<AttendanceRow>(`${ATTENDANCE_SELECT} WHERE a.id = $1`, [id]);
    return mapAttendance(row.rows[0]!);
  },

  async updateAttendance(db, id, values, markedBy) {
    await db.query(
      `UPDATE staff_attendance
          SET status = $2, check_in = $3::timestamptz, check_out = $4::timestamptz, note = $5, marked_by = $6
        WHERE id = $1`,
      [id, values.status, values.checkIn, values.checkOut, values.note, markedBy],
    );
    const row = await db.query<AttendanceRow>(`${ATTENDANCE_SELECT} WHERE a.id = $1`, [id]);
    return mapAttendance(row.rows[0]!);
  },

  async listAttendance(db, scope, filters, limit, cursor) {
    const params = new Params();
    const clauses = attendanceWhere(scope, filters, params);
    if (cursor !== undefined) {
      // work_date DESC, id ASC: the next page is "earlier day, or the same day with a later id".
      const date = params.add(cursor.workDate);
      const id = params.add(cursor.id);
      clauses.push(`(a.work_date < ${date}::date OR (a.work_date = ${date}::date AND a.id > ${id}::uuid))`);
    }
    const result = await db.query<AttendanceRow>(
      `${ATTENDANCE_SELECT}
        WHERE ${clauses.join(' AND ')}
     ORDER BY a.work_date DESC, a.id
        LIMIT ${params.add(limit + 1)}`,
      params.values,
    );
    const items = result.rows.slice(0, limit).map(mapAttendance);
    const last = items[items.length - 1];
    const next = result.rows.length > limit && last !== undefined ? { workDate: last.workDate, id: last.id } : null;
    return { items, next };
  },

  async countAttendance(db, scope, filters) {
    const params = new Params();
    const clauses = attendanceWhere(scope, filters, params);
    const result = await db.query<{ present: number; absent: number; leave: number; total: number }>(
      `SELECT count(*) FILTER (WHERE a.status = 'PRESENT')::int AS present,
              count(*) FILTER (WHERE a.status = 'ABSENT')::int AS absent,
              count(*) FILTER (WHERE a.status = 'LEAVE')::int AS leave,
              count(*)::int AS total
         FROM staff_attendance a
        WHERE ${clauses.join(' AND ')}`,
      params.values,
    );
    return result.rows[0]!;
  },

  async rollCall(db, scope, workDate, warehouseId) {
    const params = new Params();
    const date = params.add(workDate);
    const filter = warehouseScopeFilter(scope, 's.warehouse_id', params.values.length + 1);
    params.values.push(...filter.params);
    const clauses = [filter.sql];
    if (warehouseId !== undefined) clauses.push(`s.warehouse_id = ${params.add(warehouseId)}::uuid`);
    // A staff member deactivated later still appears on a day they have a record for.
    clauses.push(`(s.status = 'ACTIVE' OR a.id IS NOT NULL)`);
    const result = await db.query<{
      staff_id: string;
      staff_code: string;
      staff_name: string;
      designation: string;
      warehouse_id: string;
      staff_status: StaffStatus;
      a_id: string | null;
      a_status: AttendanceStatus | null;
      check_in: Date | null;
      check_out: Date | null;
      note: string | null;
    }>(
      `SELECT s.id AS staff_id, s.staff_code, s.full_name AS staff_name, s.designation, s.warehouse_id,
              s.status AS staff_status, a.id AS a_id, a.status AS a_status, a.check_in, a.check_out, a.note
         FROM warehouse_staff s
    LEFT JOIN staff_attendance a ON a.staff_id = s.id AND a.work_date = ${date}::date
        WHERE ${clauses.join(' AND ')}
     ORDER BY s.full_name, s.id`,
      params.values,
    );
    return result.rows.map((row) => ({
      staffId: row.staff_id,
      staffCode: row.staff_code,
      staffName: row.staff_name,
      designation: row.designation,
      warehouseId: row.warehouse_id,
      staffStatus: row.staff_status,
      attendance:
        row.a_id === null || row.a_status === null
          ? null
          : { id: row.a_id, status: row.a_status, checkIn: iso(row.check_in), checkOut: iso(row.check_out), note: row.note },
    }));
  },

  async summaryByStaff(db, scope, from, to, filters) {
    const params = new Params();
    const fromParam = params.add(from);
    const toParam = params.add(to);
    const filter = warehouseScopeFilter(scope, 's.warehouse_id', params.values.length + 1);
    params.values.push(...filter.params);
    const clauses = [filter.sql];
    if (filters.staffId !== undefined) clauses.push(`s.id = ${params.add(filters.staffId)}::uuid`);
    if (filters.warehouseId !== undefined) clauses.push(`s.warehouse_id = ${params.add(filters.warehouseId)}::uuid`);
    const result = await db.query<{
      staff_id: string;
      staff_code: string;
      staff_name: string;
      designation: string;
      warehouse_id: string;
      present: number;
      absent: number;
      leave: number;
      marked: number;
    }>(
      `SELECT s.id AS staff_id, s.staff_code, s.full_name AS staff_name, s.designation, s.warehouse_id,
              count(a.id) FILTER (WHERE a.status = 'PRESENT')::int AS present,
              count(a.id) FILTER (WHERE a.status = 'ABSENT')::int AS absent,
              count(a.id) FILTER (WHERE a.status = 'LEAVE')::int AS leave,
              count(a.id)::int AS marked
         FROM warehouse_staff s
    LEFT JOIN staff_attendance a
           ON a.staff_id = s.id AND a.work_date >= ${fromParam}::date AND a.work_date <= ${toParam}::date
        WHERE ${clauses.join(' AND ')}
     GROUP BY s.id
       HAVING s.status = 'ACTIVE' OR count(a.id) > 0
     ORDER BY s.full_name, s.id`,
      params.values,
    );
    return result.rows.map((row) => ({
      staffId: row.staff_id,
      staffCode: row.staff_code,
      staffName: row.staff_name,
      designation: row.designation,
      warehouseId: row.warehouse_id,
      present: row.present,
      absent: row.absent,
      leave: row.leave,
      marked: row.marked,
    }));
  },

  async listHistory(db, attendanceId) {
    const result = await db.query<{
      id: string;
      action: 'CREATED' | 'UPDATED';
      from_status: AttendanceStatus | null;
      from_check_in: Date | null;
      from_check_out: Date | null;
      from_note: string | null;
      to_status: AttendanceStatus;
      to_check_in: Date | null;
      to_check_out: Date | null;
      to_note: string | null;
      changed_by: string;
      created_at: Date;
    }>(
      `SELECT id, action, from_status, from_check_in, from_check_out, from_note,
              to_status, to_check_in, to_check_out, to_note, changed_by, created_at
         FROM staff_attendance_history
        WHERE attendance_id = $1
     ORDER BY created_at, id`,
      [attendanceId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      action: row.action,
      fromStatus: row.from_status,
      fromCheckIn: iso(row.from_check_in),
      fromCheckOut: iso(row.from_check_out),
      fromNote: row.from_note,
      toStatus: row.to_status,
      toCheckIn: iso(row.to_check_in),
      toCheckOut: iso(row.to_check_out),
      toNote: row.to_note,
      changedBy: row.changed_by,
      createdAt: row.created_at.toISOString(),
    }));
  },

  async findAttendanceByStaffDay(db, scope, staffId, workDate) {
    const params = new Params();
    const staff = params.add(staffId);
    const date = params.add(workDate);
    const filter = warehouseScopeFilter(scope, 'a.warehouse_id', params.values.length + 1);
    params.values.push(...filter.params);
    const result = await db.query<AttendanceRow>(
      `${ATTENDANCE_SELECT}
        WHERE a.staff_id = ${staff}::uuid AND a.work_date = ${date}::date AND ${filter.sql}`,
      params.values,
    );
    const row = result.rows[0];
    return row === undefined ? null : mapAttendance(row);
  },

  async getMaxRangeDays(db) {
    const result = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'staff_attendance_max_range_days' LIMIT 1`,
    );
    const value = result.rows[0]?.value;
    const parsed =
      typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_MAX_RANGE_DAYS;
  },

  async getBankAccount(db, staffId) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      account_holder_name: string;
      account_number: string | null;
      account_number_last4: string | null;
      account_type: 'SAVINGS' | 'CURRENT' | null;
      ifsc: string;
      bank_name: string;
      branch_name: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM warehouse_staff_bank_accounts WHERE staff_id = $1`,
      [staffId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      staffId: row.staff_id,
      accountHolderName: row.account_holder_name,
      accountNumber: row.account_number,
      accountNumberLast4: row.account_number_last4,
      accountType: row.account_type,
      ifsc: row.ifsc,
      bankName: row.bank_name,
      branchName: row.branch_name,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  },

  async upsertBankAccount(db, staffId, input) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      account_holder_name: string;
      account_number: string | null;
      account_number_last4: string | null;
      account_type: 'SAVINGS' | 'CURRENT' | null;
      ifsc: string;
      bank_name: string;
      branch_name: string;
      created_at: Date;
      updated_at: Date;
    }>(
      // account_number_last4 is kept in step with the number this older route still stores, so the
      // BR-295 detail read (last 4 only) is right whichever route wrote the account.
      `INSERT INTO warehouse_staff_bank_accounts (staff_id, account_holder_name, account_number, ifsc, bank_name, branch_name, account_number_last4)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $3 ~ '[0-9]{4}$' THEN right($3, 4) END)
       ON CONFLICT (staff_id) DO UPDATE SET
         account_holder_name = EXCLUDED.account_holder_name,
         account_number = EXCLUDED.account_number,
         account_number_last4 = EXCLUDED.account_number_last4,
         ifsc = EXCLUDED.ifsc,
         bank_name = EXCLUDED.bank_name,
         branch_name = EXCLUDED.branch_name,
         updated_at = now()
       RETURNING *`,
      [staffId, input.accountHolderName, input.accountNumber, input.ifsc, input.bankName, input.branchName],
    );
    const row = res.rows[0]!;
    return {
      id: row.id,
      staffId: row.staff_id,
      accountHolderName: row.account_holder_name,
      accountNumber: row.account_number,
      accountNumberLast4: row.account_number_last4,
      accountType: row.account_type,
      ifsc: row.ifsc,
      bankName: row.bank_name,
      branchName: row.branch_name,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  },

  async listDocuments(db, staffId) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      document_type: StaffDocumentType;
      document_number: string;
      file_url: string;
      created_at: Date;
    }>(
      `SELECT * FROM warehouse_staff_documents WHERE staff_id = $1 ORDER BY created_at ASC`,
      [staffId],
    );
    return res.rows.map((row) => ({
      id: row.id,
      staffId: row.staff_id,
      type: row.document_type,
      documentNumber: row.document_number,
      fileUrl: row.file_url,
      createdAt: row.created_at.toISOString(),
    }));
  },

  async createDocument(db, staffId, input) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      document_type: StaffDocumentType;
      document_number: string;
      file_url: string;
      created_at: Date;
    }>(
      `INSERT INTO warehouse_staff_documents (staff_id, document_type, document_number, file_url)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [staffId, input.type, input.documentNumber, input.fileUrl],
    );
    const row = res.rows[0]!;
    return {
      id: row.id,
      staffId: row.staff_id,
      type: row.document_type,
      documentNumber: row.document_number,
      fileUrl: row.file_url,
      createdAt: row.created_at.toISOString(),
    };
  },

  async getEmergencyContact(db, staffId) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      name: string;
      relationship: string;
      mobile: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM warehouse_staff_emergency_contacts WHERE staff_id = $1`,
      [staffId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      staffId: row.staff_id,
      name: row.name,
      relationship: row.relationship,
      mobile: row.mobile,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  },

  async upsertEmergencyContact(db, staffId, input) {
    const res = await db.query<{
      id: string;
      staff_id: string;
      name: string;
      relationship: string;
      mobile: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `INSERT INTO warehouse_staff_emergency_contacts (staff_id, name, relationship, mobile)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (staff_id) DO UPDATE SET
         name = EXCLUDED.name,
         relationship = EXCLUDED.relationship,
         mobile = EXCLUDED.mobile,
         updated_at = now()
       RETURNING *`,
      [staffId, input.name, input.relationship, input.mobile],
    );
    const row = res.rows[0]!;
    return {
      id: row.id,
      staffId: row.staff_id,
      name: row.name,
      relationship: row.relationship,
      mobile: row.mobile,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  },
};
