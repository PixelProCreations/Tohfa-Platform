/**
 * Module 14 (Warehouse Staff and Attendance): all business logic.
 *
 * Takes a `ResolvedScope`, never a `Request`. Throws `AppError` with a domain `ErrorCode`.
 *
 * BR-83 (staff roster): a staff member belongs to exactly one warehouse; a row outside the
 *   caller's warehouse scope is absent, so a by-id access is 404, never 403. Staff are not
 *   users (no login). Deactivation is the soft state: the row and its attendance stay.
 * BR-84 (attendance): one row per staff member per Asia/Kolkata calendar day, updated in place by
 *   a re-mark (every change is kept by the trigger in migration 0057); a future day is 422; a
 *   deactivated staff member cannot be marked (409); a bulk mark is all-or-nothing.
 *
 * BR-295 (staff details): personal, contact, employment, bank and emergency details are written
 *   with the staff row in ONE transaction and read back only by the detail read. The bank account
 *   reaches the repo as its last 4 digits only. A date of birth after today (Asia/Kolkata) is 422.
 *   An employee id held by another ACTIVE row is 409 STAFF_EMPLOYEE_ID_TAKEN (partial unique index).
 * BR-298 (ID proof number): accepted in full, checked against its type (the body's, else the stored
 *   one), reduced to its last 4 characters HERE before any repo call. A type change without a new
 *   number clears the stored last 4 (a last 4 of another kind of document is meaningless).
 * BR-299 (photo and documents): each upload must be the actor's own, signed for STAFF_PHOTO /
 *   STAFF_DOCUMENT, and present in storage; an image is re-encoded without EXIF/GPS, a document may
 *   also be a PDF (kept as is). Every check runs before the transaction opens, so a bad upload is a
 *   422 with nothing written. Keys never leave the service: responses carry 15-minute signed URLs.
 *
 * BR-84r (owner decision 2026-12-16): a caller WITHOUT admin.staff.manage reaching the staff member's
 *   warehouse (a Sub Warehouse Admin) reads only WHO (staff id, name, designation) and the attendance.
 *   Every read and mark response is cut down by an explicit pick() allow-list below, never by
 *   deleting keys, so a field added to a repo record can never leak to it. The full shapes are
 *   unchanged for Super Admin, TOHFA Admin and Main. The grant arrives as `manageScope`, resolved by
 *   the route for the same actor (null when not held); no role name is checked here.
 *
 * Audit images are MASKED: ids, staff code, warehouse id, work date and statuses only. Never the
 * name, phone, designation or a note, which are free text or personal data, and never a BR-295
 * value: only the NAMES of the fields that were set or changed (`idProofNumber`, `photo`,
 * `documents` included: never a number, a storage key or an upload id).
 */
import { ScopeLevel } from '@tohfa/shared-types';
import { changedFields as diffFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseVisible } from '../../rbac/warehouseScope.js';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { sniffMimeType } from '../../storage/imageProcessor.js';
import { idProofNumberValid } from '../admin-accounts/admin-login-details.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';
import { uploadsService, type UploadsService } from '../uploads/uploads.service.js';
import {
  warehouseStaffRepo,
  type AttendanceCursor,
  type AttendanceRecord,
  type AttendanceValues,
  type HistoryRecord,
  type RollCallRecord,
  type StaffCursor,
  type StaffDetailRecord,
  type StaffPatch,
  type StaffProfile,
  type StaffRecord,
  type StaffSummaryRecord,
  type StatusCounts,
  type WarehouseStaffRepo,
} from './warehouse-staff.repo.js';
import type {
  AttendanceHistoryResponse,
  AttendanceLimitedResponse,
  AttendanceReadResponse,
  AttendanceSummaryQuery,
  AttendanceSummaryResponse,
  BulkAttendanceBody,
  BulkAttendanceResponse,
  CreateStaffBody,
  ListAttendanceQuery,
  ListAttendanceResponse,
  ListStaffQuery,
  ListStaffResponse,
  MarkAttendanceBody,
  RollCallQuery,
  RollCallResponse,
  StaffBankAccountBody,
  StaffBankAccountResponse,
  StaffDocumentBody,
  StaffDocumentResponse,
  ListStaffDocumentsResponse,
  StaffEmergencyContactBody,
  StaffEmergencyContactResponse,
  StaffDetailReadResponse,
  StaffDetailResponse,
  StaffLimitedResponse,
  StaffResponse,
  UpdateStaffBody,
} from './warehouse-staff.schema.js';
import { staffProfileFieldNames, type StaffAttachmentDocType } from './warehouse-staff.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface WarehouseStaffServiceDeps {
  repo: WarehouseStaffRepo;
  db: Executor;
  runTx: TransactionRunner;
  /** The clock; injected so "today" and "future" are testable. */
  now: () => Date;
  /** BR-299: the upload lookup (ownership and purpose of a photo or document). */
  uploads?: Pick<UploadsRepo, 'findById'>;
  /** BR-299: reads the uploaded bytes and signs the short-lived read URLs. */
  storage?: Pick<BlobStorage, 'download' | 'generateReadUrl'>;
  /** BR-299 / BR-16: re-encodes an image without EXIF/GPS and writes it back under the same key. */
  sanitizeImage?: UploadsService['processAndSanitizeImage'];
}

/**
 * BR-299: lifetime of a staff photo or document read URL. The same 15 minutes every other private
 * file read in this API uses (farmer photo BR-259, warehouse documents BR-105); the app re-reads the
 * detail whenever it shows it, so a short URL never strands it.
 */
const STAFF_FILE_READ_URL_TTL_MINUTES = 15;

/** BR-299: a resolved upload, ready to attach. */
interface ResolvedUpload {
  uploadId: string;
  storageKey: string;
  mimeType: string;
}

/** BR-299 unique indexes (migration 0250): one file can back one staff photo / one attachment. */
const PHOTO_KEY_INDEX = 'uq_warehouse_staff_photo_key';
const ATTACHMENT_UPLOAD_INDEX = 'uq_warehouse_staff_attachments_upload';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pg = error as { code?: unknown; constraint?: unknown } | null;
  return pg !== null && typeof pg === 'object' && pg.code === '23505' && pg.constraint === constraint;
}

function uploadInUse(field: string): AppError {
  return new AppError('CONFLICT', {
    detail: 'This file is already attached to another staff record.',
    errors: { [field]: ['Already attached to another staff record.'] },
  });
}

/** Re-throws the photo-key unique violation as a 409 on body.photoUploadId. */
async function mapPhotoTaken<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (isUniqueViolation(error, PHOTO_KEY_INDEX)) throw uploadInUse('body.photoUploadId');
    throw error;
  }
}

/** BR-298: audit and change names use the request's field names, never the storage ones. */
const AUDIT_FIELD_NAMES: Readonly<Record<string, string>> = { idProofNumberLast4: 'idProofNumber', photoKey: 'photo' };
const auditName = (field: string): string => AUDIT_FIELD_NAMES[field] ?? field;

export interface MarkResult {
  /** Full with admin.staff.manage reaching the warehouse, else the BR-84r limited shape. */
  attendance: AttendanceReadResponse;
  /** True when this request created the day's row (HTTP 201); false for an update or a no-op replay. */
  created: boolean;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** BR-84q: the permission that unlocks a day before today (docs/rbac.json). */
export const CORRECT_PERMISSION = 'admin.staff.attendance.correct';
/** BR-84r: the permission whose holders get the full staff and attendance shapes (docs/rbac.json). */
export const MANAGE_PERMISSION = 'admin.staff.manage';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Asia/Kolkata calendar date of an instant, as YYYY-MM-DD (en-CA formats dates that way). */
function kolkataDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

function failValidation(errors: Record<string, string[]>): never {
  throw new AppError('VALIDATION_FAILED', { detail: 'One or more fields are invalid.', errors });
}

/** The partial unique index of migration 0246: one ACTIVE holder per employee id, case-insensitively. */
const EMPLOYEE_ID_INDEX = 'uq_warehouse_staff_employee_id_active';

/** Re-throws the employee-id unique violation as a 409; every other error passes through untouched. */
async function mapEmployeeIdTaken<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const pg = error as { code?: unknown; constraint?: unknown } | null;
    if (pg !== null && typeof pg === 'object' && pg.code === '23505' && pg.constraint === EMPLOYEE_ID_INDEX) {
      throw new AppError('STAFF_EMPLOYEE_ID_TAKEN', {
        detail: 'Another active staff member already has this employee id.',
        errors: { 'body.employeeId': ['This employee id is already in use by an active staff member.'] },
      });
    }
    throw error;
  }
}

function notFound(what: string, id: string): AppError {
  return new AppError('NOT_FOUND', { detail: `${what} "${id}" not found.` });
}

/**
 * The warehouses the actor is confined to, or null when the scope is not confined to any (an
 * `all` grant, or an `own` grant on a role with no warehouse dimension: a Main Warehouse Admin
 * sees all four warehouses, confirmed by the owner 2026-10-11).
 */
function confinedWarehouses(scope: ResolvedScope): { first: string; all: string[] } | null {
  if (scope.level === ScopeLevel.ALL || scope.level === ScopeLevel.CONDITIONAL) return null;
  const [first] = scope.warehouseIds;
  return first === undefined ? null : { first, all: scope.warehouseIds };
}

function encodeCursor(parts: string[]): string {
  return Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
}

function decodeCursorParts(raw: string, length: number): string[] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === length && parsed.every((part) => typeof part === 'string')) {
      return parsed as string[];
    }
  } catch {
    // fall through to the 422 below
  }
  return invalidCursor();
}

function invalidCursor(): never {
  throw new AppError('VALIDATION_FAILED', { detail: 'cursor is not a value returned by this endpoint.' });
}

function decodeStaffCursor(raw: string): StaffCursor {
  const [fullName, id] = decodeCursorParts(raw, 2);
  // A forged cursor is a 422 here, not a failed ::uuid cast (500) in SQL.
  if (fullName === undefined || !UUID.test(id ?? '')) return invalidCursor();
  return { fullName, id: id as string };
}

function decodeAttendanceCursor(raw: string): AttendanceCursor {
  const [workDate, id] = decodeCursorParts(raw, 2);
  if (!isCalendarDate(workDate ?? '') || !UUID.test(id ?? '')) return invalidCursor();
  return { workDate: workDate as string, id: id as string };
}

function pageOf<C>(next: C | null, encode: (cursor: C) => string): { nextCursor: string | null; hasMore: boolean } {
  return { nextCursor: next === null ? null : encode(next), hasMore: next !== null };
}

/** The masked audit image of a staff row: no name, phone or designation. */
function staffImage(staff: StaffRecord): Record<string, string> {
  return { id: staff.id, staffCode: staff.staffCode, warehouseId: staff.warehouseId, status: staff.status };
}

/** The masked audit image of an attendance row: no staff name and no note text. */
function attendanceImage(row: AttendanceRecord): Record<string, string> {
  return { id: row.id, staffId: row.staffId, warehouseId: row.warehouseId, workDate: row.workDate, status: row.status };
}

/**
 * BR-84r: does `manageScope` (the actor's admin.staff.manage grant, or null) reach this warehouse?
 * A scope resolved for any other permission unlocks nothing, like `correctionGrant`.
 */
export function fullStaffView(manageScope: ResolvedScope | null, warehouseId: string): boolean {
  return manageScope !== null && manageScope.permission === MANAGE_PERMISSION && warehouseVisible(manageScope, warehouseId);
}

// BR-84r allow-lists. Each names every key it returns; nothing is spread from a record.
function limitedStaff(row: { id: string; fullName: string; designation: string }): StaffLimitedResponse {
  return { id: row.id, fullName: row.fullName, designation: row.designation };
}

function limitedAttendance(row: AttendanceRecord): AttendanceLimitedResponse {
  return {
    staffId: row.staffId,
    staffName: row.staffName,
    designation: row.designation,
    workDate: row.workDate,
    status: row.status,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    note: row.note,
  };
}

function limitedRollCallItem(row: RollCallRecord): RollCallResponse['items'][number] {
  return {
    staffId: row.staffId,
    staffName: row.staffName,
    designation: row.designation,
    attendance:
      row.attendance === null
        ? null
        : { status: row.attendance.status, checkIn: row.attendance.checkIn, checkOut: row.attendance.checkOut, note: row.attendance.note },
  };
}

function limitedSummaryRow(row: StaffSummaryRecord): AttendanceSummaryResponse['byStaff'][number] {
  return {
    staffId: row.staffId,
    staffName: row.staffName,
    designation: row.designation,
    present: row.present,
    absent: row.absent,
    leave: row.leave,
    marked: row.marked,
  };
}

function limitedHistoryItem(row: HistoryRecord): AttendanceHistoryResponse['items'][number] {
  return {
    action: row.action,
    fromStatus: row.fromStatus,
    fromCheckIn: row.fromCheckIn,
    fromCheckOut: row.fromCheckOut,
    fromNote: row.fromNote,
    toStatus: row.toStatus,
    toCheckIn: row.toCheckIn,
    toCheckOut: row.toCheckOut,
    toNote: row.toNote,
    createdAt: row.createdAt,
  };
}

function attendanceView(manageScope: ResolvedScope | null, row: AttendanceRecord): AttendanceReadResponse {
  return fullStaffView(manageScope, row.warehouseId) ? row : limitedAttendance(row);
}

function valuesOf(body: { status: AttendanceValues['status']; checkIn?: string | undefined; checkOut?: string | undefined; note?: string | undefined }): AttendanceValues {
  return {
    status: body.status,
    checkIn: body.checkIn === undefined ? null : new Date(body.checkIn).toISOString(),
    checkOut: body.checkOut === undefined ? null : new Date(body.checkOut).toISOString(),
    note: body.note ?? null,
  };
}

/**
 * BR-84t: would writing `values` over `row` change an already-recorded fact of the day? A changed
 * status, or a check-in, check-out or note that is already set and would be overwritten or cleared.
 * Filling in a value that is still null (the first check-in, the check-out, a first note) is the
 * normal flow of the day and is not a correction.
 */
export function isAttendanceCorrection(row: AttendanceValues, values: AttendanceValues): boolean {
  if (row.status !== values.status) return true;
  return (
    (row.checkIn !== null && row.checkIn !== values.checkIn) ||
    (row.checkOut !== null && row.checkOut !== values.checkOut) ||
    (row.note !== null && row.note !== values.note)
  );
}

function sameValues(row: AttendanceRecord, values: AttendanceValues): boolean {
  return (
    row.status === values.status &&
    row.checkIn === values.checkIn &&
    row.checkOut === values.checkOut &&
    row.note === values.note
  );
}

export interface WarehouseStaffService {
  createStaff(scope: ResolvedScope, body: CreateStaffBody): Promise<StaffDetailResponse>;
  /**
   * The reads and marks below take `manageScope`: the actor's scope for admin.staff.manage, or null
   * when it does not hold it. Required, so a caller cannot forget it; without it (or for a staff
   * member its grant does not reach) every staff row is the BR-84r limited shape.
   */
  listStaff(scope: ResolvedScope, query: ListStaffQuery, manageScope: ResolvedScope | null): Promise<ListStaffResponse>;
  getStaff(scope: ResolvedScope, id: string, manageScope: ResolvedScope | null): Promise<StaffDetailReadResponse>;
  updateStaff(scope: ResolvedScope, id: string, body: UpdateStaffBody): Promise<StaffDetailResponse>;
  deactivateStaff(scope: ResolvedScope, id: string): Promise<StaffResponse>;
  /**
   * `correctScope` is the actor's scope for admin.staff.attendance.correct, or null when it does not
   * hold it (BR-84q past days, BR-84t corrections). Required, so a caller cannot forget it and
   * silently allow past days or corrections.
   */
  markAttendance(scope: ResolvedScope, staffId: string, date: string, body: MarkAttendanceBody, correctScope: ResolvedScope | null, manageScope: ResolvedScope | null): Promise<MarkResult>;
  markAttendanceBulk(scope: ResolvedScope, date: string, body: BulkAttendanceBody, correctScope: ResolvedScope | null, manageScope: ResolvedScope | null): Promise<BulkAttendanceResponse>;
  rollCall(scope: ResolvedScope, query: RollCallQuery, manageScope: ResolvedScope | null): Promise<RollCallResponse>;
  listAttendance(scope: ResolvedScope, query: ListAttendanceQuery, manageScope: ResolvedScope | null): Promise<ListAttendanceResponse>;
  attendanceSummary(scope: ResolvedScope, query: AttendanceSummaryQuery, manageScope: ResolvedScope | null): Promise<AttendanceSummaryResponse>;
  attendanceHistory(scope: ResolvedScope, staffId: string, date: string, manageScope: ResolvedScope | null): Promise<AttendanceHistoryResponse>;
  getBankAccount(scope: ResolvedScope, staffId: string): Promise<StaffBankAccountResponse>;
  upsertBankAccount(scope: ResolvedScope, staffId: string, body: StaffBankAccountBody): Promise<StaffBankAccountResponse>;
  listDocuments(scope: ResolvedScope, staffId: string): Promise<ListStaffDocumentsResponse>;
  createDocument(scope: ResolvedScope, staffId: string, body: StaffDocumentBody): Promise<StaffDocumentResponse>;
  getEmergencyContact(scope: ResolvedScope, staffId: string): Promise<StaffEmergencyContactResponse>;
  upsertEmergencyContact(scope: ResolvedScope, staffId: string, body: StaffEmergencyContactBody): Promise<StaffEmergencyContactResponse>;
}

export function createWarehouseStaffService(
  deps: WarehouseStaffServiceDeps = { repo: warehouseStaffRepo, db: pool, runTx: withTransaction, now: () => new Date() },
): WarehouseStaffService {
  const { repo, db, runTx, now } = deps;
  const uploads = deps.uploads ?? uploadsRepo;
  const storage = deps.storage ?? defaultBlobStorage;
  const sanitizeImage = deps.sanitizeImage ?? uploadsService.processAndSanitizeImage;

  /** A Sub admin works in their own warehouse; an unconfined actor must say which. */
  function targetWarehouse(scope: ResolvedScope, requested: string | undefined): string {
    const confined = confinedWarehouses(scope);
    if (confined !== null) {
      if (requested === undefined) return confined.first;
      // 404, not 403: a 403 would confirm the other warehouse exists.
      if (!confined.all.includes(requested)) throw notFound('Warehouse', requested);
      return requested;
    }
    if (requested === undefined) {
      return failValidation({ 'body.warehouseId': ['warehouseId is required for an actor not assigned to a warehouse.'] });
    }
    return requested;
  }

  /** A warehouse id used as a read filter: another warehouse's id is 404 for a confined actor. */
  function assertWarehouseVisible(scope: ResolvedScope, warehouseId: string | undefined): void {
    if (warehouseId !== undefined && !warehouseVisible(scope, warehouseId)) throw notFound('Warehouse', warehouseId);
  }

  /** A staff id used as a read filter names one row, so an unseen one is 404 like a by-id read. */
  async function assertStaffVisible(scope: ResolvedScope, staffId: string | undefined): Promise<void> {
    if (staffId !== undefined && (await repo.findStaffById(db, scope, staffId)) === null) {
      throw notFound('Staff member', staffId);
    }
  }

  function today(): string {
    return kolkataDate(now());
  }

  /** Whole days between two real calendar dates (exact: both are UTC midnights). */
  async function assertRangeWithinCap(from: string, to: string): Promise<void> {
    const maxDays = await repo.getMaxRangeDays(db);
    const spanDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY;
    if (spanDays > maxDays) failValidation({ 'query.to': [`Date range cannot exceed ${maxDays} days.`] });
  }

  function assertNotFuture(date: string, path: string): void {
    if (date > today()) failValidation({ [path]: ['Attendance cannot be marked for a future date.'] });
  }

  /** The passed scope only when it really is for admin.staff.attendance.correct (any other scope unlocks nothing). */
  function correctionGrant(correctScope: ResolvedScope | null): ResolvedScope | null {
    return correctScope !== null && correctScope.permission === CORRECT_PERMISSION ? correctScope : null;
  }

  /**
   * BR-84q: marking or correcting a day before today (Asia/Kolkata) needs admin.staff.attendance.correct.
   * Checked before any SQL, so a refused request reads and writes nothing. The refusal depends only
   * on the date and the actor's grants, never on the staff row, so it reveals nothing about another
   * warehouse. Returns the scope that must also see the staff row on a past day (null for today).
   */
  function pastDayScope(date: string, correctScope: ResolvedScope | null): ResolvedScope | null {
    if (date >= today()) return null;
    if (correctionGrant(correctScope) === null) {
      throw new AppError('ATTENDANCE_PAST_DAY_LOCKED', {
        detail: 'Attendance for a day before today can be marked or corrected only by an admin allowed to correct past days.',
        meta: { permission: CORRECT_PERMISSION, date, today: today() },
      });
    }
    return correctScope;
  }

  /** BR-295: a birth date after today (Asia/Kolkata). Input validation, checked before any write. */
  function assertBirthDateNotFuture(dateOfBirth: string | null | undefined): void {
    if (typeof dateOfBirth === 'string' && dateOfBirth > today()) {
      failValidation({ 'body.dateOfBirth': ['Date of birth cannot be in the future.'] });
    }
  }

  /** The stored detail inside the caller's transaction; the row was just written or locked, so it exists. */
  async function recordOf(tx: Executor, scope: ResolvedScope, id: string): Promise<StaffDetailRecord> {
    const detail = await repo.findStaffDetail(tx, scope, id);
    if (detail === null) throw notFound('Staff member', id);
    return detail;
  }

  /** BR-299: storage keys become 15-minute signed URLs; a key never reaches a response. */
  async function toDetailResponse(record: StaffDetailRecord): Promise<StaffDetailResponse> {
    const { photoKey, attachments, ...rest } = record;
    const sign = (key: string): Promise<string> => storage.generateReadUrl(key, STAFF_FILE_READ_URL_TTL_MINUTES);
    return {
      ...rest,
      photoUrl: photoKey === null ? null : await sign(photoKey),
      documents: await Promise.all(
        attachments.map(async (a) => ({ id: a.id, docType: a.docType, mimeType: a.mimeType, fileUrl: await sign(a.storageKey), createdAt: a.createdAt })),
      ),
    };
  }

  async function detailOf(tx: Executor, scope: ResolvedScope, id: string): Promise<StaffDetailResponse> {
    return toDetailResponse(await recordOf(tx, scope, id));
  }

  /**
   * BR-298: an ID number needs a type and must have that type's shape. Messages never echo the number.
   * Returns the last 4 characters: the only part that goes any further.
   */
  function idProofLast4(type: StaffDetailRecord['idProofType'], number: string): string {
    if (type === null) failValidation({ 'body.idProofType': ['Required when idProofNumber is given.'] });
    if (!idProofNumberValid(type, number)) failValidation({ 'body.idProofNumber': [`Not a valid ${type} number.`] });
    return number.slice(-4);
  }

  /**
   * BR-299: one upload checked for use as a staff photo (images only) or document (image or PDF).
   * Every failure is a 422 on `field`. An image is re-encoded without EXIF/GPS and written back.
   */
  async function resolveUpload(
    scope: ResolvedScope,
    uploadId: string,
    purpose: typeof UploadPurpose.STAFF_PHOTO | typeof UploadPurpose.STAFF_DOCUMENT,
    field: string,
  ): Promise<ResolvedUpload> {
    const invalid = (message: string): never => failValidation({ [field]: [message] });
    const upload = await uploads.findById(db, uploadId);
    if (upload === null || upload.uploaded_by !== scope.userId) return invalid('Must be a file you uploaded.');
    if (uploadPurposeOfStorageKey(upload.storage_key) !== purpose) return invalid(`Must be an upload signed with purpose ${purpose}.`);
    const bytes = await storage.download(upload.storage_key);
    if (bytes === null) return invalid('Upload the file before attaching it.');
    const sniffed = sniffMimeType(bytes);
    if (sniffed === 'application/pdf' && purpose === UploadPurpose.STAFF_DOCUMENT) {
      return { uploadId, storageKey: upload.storage_key, mimeType: sniffed };
    }
    if (sniffed === null || !sniffed.startsWith('image/')) {
      return invalid(purpose === UploadPurpose.STAFF_PHOTO ? 'Must be a JPEG, PNG or WebP image.' : 'Must be a JPEG, PNG or WebP image, or a PDF.');
    }
    try {
      const { mimeType } = await sanitizeImage(upload.storage_key, bytes);
      return { uploadId, storageKey: upload.storage_key, mimeType };
    } catch (error) {
      if (error instanceof AppError && error.code === 'VALIDATION_FAILED') return invalid('The image could not be read: upload it again.');
      throw error;
    }
  }

  /**
   * Upserts one staff member's attendance for one day, inside the caller's transaction.
   * Returns the row and whether anything was written: a replay of the same values writes nothing
   * (no update, no history row, no audit row).
   *
   * `pastScope` is the correction grant on a past day (null today); `correctScope` is the actor's
   * correction grant whatever the day (null when not held), used by BR-84t.
   */
  async function upsert(
    tx: Executor,
    scope: ResolvedScope,
    staffId: string,
    date: string,
    body: Pick<MarkAttendanceBody, 'status' | 'checkIn' | 'checkOut' | 'note'>,
    pastScope: ResolvedScope | null,
    correctScope: ResolvedScope | null,
  ): Promise<{ row: AttendanceRecord; outcome: 'created' | 'updated' | 'unchanged' }> {
    // SHARE lock: a concurrent deactivation cannot commit between this check and the write.
    const staff = await repo.findStaffById(tx, scope, staffId, 'SHARE');
    if (staff === null) throw notFound('Staff member', staffId);
    // BR-84q: on a past day the correction grant must reach this warehouse too (404, as out of scope).
    if (pastScope !== null && !warehouseVisible(pastScope, staff.warehouseId)) throw notFound('Staff member', staffId);
    if (staff.status !== 'ACTIVE') {
      throw new AppError('CONFLICT', { detail: 'This staff member is deactivated; attendance cannot be marked.' });
    }
    const values = valuesOf(body);

    let existing = await repo.findAttendanceForUpdate(tx, staffId, date);
    if (existing === null) {
      const inserted = await repo.insertAttendance(tx, {
        staffId,
        warehouseId: staff.warehouseId,
        workDate: date,
        markedBy: scope.userId,
        ...values,
      });
      if (inserted !== null) {
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.attendance.mark',
          entityType: 'staff_attendance',
          entityId: inserted.id,
          warehouseId: staff.warehouseId,
          after: attendanceImage(inserted),
        });
        return { row: inserted, outcome: 'created' };
      }
      // A concurrent request created the day's row between the lookup and the insert: treat as a re-mark.
      existing = await repo.findAttendanceForUpdate(tx, staffId, date);
      if (existing === null) throw new Error('attendance insert reported a conflict but no row holds the day');
    }

    if (sameValues(existing, values)) return { row: existing, outcome: 'unchanged' };
    // BR-84t: changing a recorded fact needs the correction grant, reaching this warehouse. Checked
    // on the row locked FOR UPDATE and before the update, so a refusal writes nothing; inside a bulk
    // the throw rolls every earlier entry back with the transaction. 403, not 404: the staff member
    // is already visible to this actor through admin.staff.attendance.mark.
    if (isAttendanceCorrection(existing, values)) {
      if (correctScope === null || !warehouseVisible(correctScope, staff.warehouseId)) {
        throw new AppError('ATTENDANCE_CORRECTION_LOCKED', {
          detail: 'This attendance is already recorded; only an admin allowed to correct attendance can change it.',
          meta: { permission: CORRECT_PERMISSION, date },
        });
      }
    }
    const updated = await repo.updateAttendance(tx, existing.id, values, scope.userId);
    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'staff.attendance.mark',
      entityType: 'staff_attendance',
      entityId: updated.id,
      warehouseId: staff.warehouseId,
      before: attendanceImage(existing),
      after: attendanceImage(updated),
      changedFields: diffFields(
        { status: existing.status, checkIn: existing.checkIn, checkOut: existing.checkOut, note: existing.note },
        { status: updated.status, checkIn: updated.checkIn, checkOut: updated.checkOut, note: updated.note },
      ),
    });
    return { row: updated, outcome: 'updated' };
  }

  function summaryOf(rows: ReadonlyArray<{ present: number; absent: number; leave: number }>): StatusCounts {
    const present = rows.reduce((sum, row) => sum + row.present, 0);
    const absent = rows.reduce((sum, row) => sum + row.absent, 0);
    const leave = rows.reduce((sum, row) => sum + row.leave, 0);
    return { present, absent, leave, total: present + absent + leave };
  }

  return {
    async createStaff(scope, body) {
      const warehouseId = targetWarehouse(scope, body.warehouseId);
      assertBirthDateNotFuture(body.dateOfBirth);
      const profile = Object.fromEntries(staffProfileFieldNames.map((field) => [field, body[field] ?? null])) as StaffProfile;
      // BR-298: the full number goes no further than this line.
      const idProofNumberLast4 = body.idProofNumber == null ? null : idProofLast4(profile.idProofType, body.idProofNumber);
      // BR-299: every upload is checked (and an image sanitised) before the transaction opens.
      const photo = body.photoUploadId == null ? null : await resolveUpload(scope, body.photoUploadId, UploadPurpose.STAFF_PHOTO, 'body.photoUploadId');
      const documents: Array<ResolvedUpload & { docType: StaffAttachmentDocType }> = [];
      for (const [index, document] of (body.documents ?? []).entries()) {
        const resolved = await resolveUpload(scope, document.uploadId, UploadPurpose.STAFF_DOCUMENT, `body.documents.${index}.uploadId`);
        documents.push({ ...resolved, docType: document.docType });
      }
      return runTx(async (tx) => {
        if (!(await repo.activeWarehouseExists(tx, warehouseId))) {
          failValidation({ 'body.warehouseId': ['warehouseId is not an existing active warehouse.'] });
        }
        const created = await mapPhotoTaken(
          mapEmployeeIdTaken(
            repo.insertStaff(tx, {
              warehouseId,
              fullName: body.fullName,
              designation: body.designation,
              phone: body.phone ?? null,
              joinedOn: body.joinedOn,
              status: body.status,
              ...profile,
              idProofNumberLast4,
              photoKey: photo?.storageKey ?? null,
            }),
          ),
        );
        for (const [index, document] of documents.entries()) {
          try {
            await repo.insertStaffAttachment(tx, created.id, {
              docType: document.docType,
              uploadId: document.uploadId,
              mimeType: document.mimeType,
              uploadedBy: scope.userId,
            });
          } catch (error) {
            if (isUniqueViolation(error, ATTACHMENT_UPLOAD_INDEX)) throw uploadInUse(`body.documents.${index}.uploadId`);
            throw error;
          }
        }
        const { bankAccount, emergencyContact } = body;
        if (bankAccount !== undefined && bankAccount !== null) {
          // Only the last 4 digits ever leave this function (BR-295, as BR-53 for farmers).
          await repo.insertStaffBankAccount(tx, created.id, {
            accountHolderName: bankAccount.accountHolderName,
            bankName: bankAccount.bankName,
            accountNumberLast4: bankAccount.accountNumber.slice(-4),
            ifsc: bankAccount.ifsc,
            branchName: bankAccount.branchName,
            accountType: bankAccount.accountType,
          });
        }
        if (emergencyContact !== undefined && emergencyContact !== null) {
          await repo.insertStaffEmergencyContact(tx, created.id, {
            name: emergencyContact.name,
            relationship: emergencyContact.relationship,
            mobile: emergencyContact.phone,
            altMobile: emergencyContact.altPhone ?? null,
            address: emergencyContact.address ?? null,
          });
        }
        // Field NAMES of the details that were provided, never their values.
        const provided = [
          ...staffProfileFieldNames.filter((field) => profile[field] !== null),
          ...(idProofNumberLast4 !== null ? ['idProofNumber'] : []),
          ...(photo !== null ? ['photo'] : []),
          ...(documents.length > 0 ? ['documents'] : []),
          ...(bankAccount ? ['bankAccount'] : []),
          ...(emergencyContact ? ['emergencyContact'] : []),
        ];
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.create',
          entityType: 'warehouse_staff',
          entityId: created.id,
          warehouseId,
          after: staffImage(created),
          ...(provided.length > 0 ? { changedFields: provided } : {}),
        });
        return detailOf(tx, scope, created.id);
      });
    },

    async listStaff(scope, query, manageScope) {
      assertWarehouseVisible(scope, query.warehouseId);
      const cursor = query.cursor === undefined ? undefined : decodeStaffCursor(query.cursor);
      const { items, next } = await repo.listStaff(
        db,
        scope,
        {
          warehouseId: query.warehouseId,
          status: query.status,
          q: query.q,
          // BR-84r: only a real admin.staff.manage grant may match on the staff code.
          codeSearchScope: manageScope !== null && manageScope.permission === MANAGE_PERMISSION ? manageScope : null,
        },
        query.limit,
        cursor,
      );
      return {
        items: items.map((row) => (fullStaffView(manageScope, row.warehouseId) ? row : limitedStaff(row))),
        page: pageOf(next, (c) => encodeCursor([c.fullName, c.id])),
      };
    },

    async getStaff(scope, id, manageScope) {
      const staff = await repo.findStaffDetail(db, scope, id);
      if (staff === null) throw notFound('Staff member', id);
      // BR-84r: decided before any URL is signed, so a limited caller never causes a signing call.
      return fullStaffView(manageScope, staff.warehouseId) ? toDetailResponse(staff) : limitedStaff(staff);
    },

    async updateStaff(scope, id, body) {
      assertBirthDateNotFuture(body.dateOfBirth);
      // BR-299: checked (and sanitised) before the transaction, as on create.
      const photo =
        body.photoUploadId == null ? body.photoUploadId : await resolveUpload(scope, body.photoUploadId, UploadPurpose.STAFF_PHOTO, 'body.photoUploadId');
      return runTx(async (tx) => {
        const locked = await repo.findStaffById(tx, scope, id, 'UPDATE');
        if (locked === null) throw notFound('Staff member', id);
        const current = await recordOf(tx, scope, id);

        // Only the fields that really differ: replaying the same PATCH is a no-op with no audit row.
        const patch: StaffPatch = {};
        if (body.fullName !== undefined && body.fullName !== current.fullName) patch.fullName = body.fullName;
        if (body.designation !== undefined && body.designation !== current.designation) patch.designation = body.designation;
        if (body.phone !== undefined && body.phone !== current.phone) patch.phone = body.phone;
        if (body.joinedOn !== undefined && body.joinedOn !== current.joinedOn) patch.joinedOn = body.joinedOn;
        if (body.status !== undefined && body.status !== current.status) patch.status = body.status;
        for (const field of staffProfileFieldNames) {
          const value = body[field];
          if (value !== undefined && value !== current[field]) Object.assign(patch, { [field]: value });
        }
        // BR-298: a new number is checked against the body's type, else the stored one.
        const idProofType = body.idProofType !== undefined ? body.idProofType : current.idProofType;
        let last4: string | null | undefined;
        if (body.idProofNumber !== undefined) {
          last4 = body.idProofNumber === null ? null : idProofLast4(idProofType, body.idProofNumber);
        } else if (idProofType !== current.idProofType) {
          // A last 4 of another kind of document (or of none) is meaningless: it goes with the type.
          last4 = null;
        }
        if (last4 !== undefined && last4 !== current.idProofNumberLast4) patch.idProofNumberLast4 = last4;
        // BR-299: undefined leaves the photo, null removes it, an upload sets or replaces it.
        if (photo !== undefined) {
          const photoKey = photo === null ? null : photo.storageKey;
          if (photoKey !== current.photoKey) patch.photoKey = photoKey;
        }
        if (Object.keys(patch).length === 0) return toDetailResponse(current);

        // Reactivating, or giving a new employee id, can collide with another ACTIVE holder: 409.
        const updated = await mapPhotoTaken(mapEmployeeIdTaken(repo.updateStaff(tx, id, patch)));
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.update',
          entityType: 'warehouse_staff',
          entityId: id,
          warehouseId: updated.warehouseId,
          before: staffImage(current),
          after: staffImage(updated),
          // Field NAMES only: they say what changed, not the personal data it changed to.
          changedFields: Object.keys(patch).map(auditName),
        });
        return detailOf(tx, scope, id);
      });
    },

    async deactivateStaff(scope, id) {
      return runTx(async (tx) => {
        const current = await repo.findStaffById(tx, scope, id, 'UPDATE');
        if (current === null) throw notFound('Staff member', id);
        if (current.status === 'INACTIVE') return current;
        const updated = await repo.updateStaff(tx, id, { status: 'INACTIVE' });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.deactivate',
          entityType: 'warehouse_staff',
          entityId: id,
          warehouseId: updated.warehouseId,
          before: staffImage(current),
          after: staffImage(updated),
          changedFields: ['status'],
        });
        return updated;
      });
    },

    async markAttendance(scope, staffId, date, body, correctScope, manageScope) {
      assertNotFuture(date, 'params.date');
      const pastScope = pastDayScope(date, correctScope);
      const grant = correctionGrant(correctScope);
      return runTx(async (tx) => {
        const { row, outcome } = await upsert(tx, scope, staffId, date, body, pastScope, grant);
        return { attendance: attendanceView(manageScope, row), created: outcome === 'created' };
      });
    },

    async markAttendanceBulk(scope, date, body, correctScope, manageScope) {
      assertNotFuture(date, 'params.date');
      const pastScope = pastDayScope(date, correctScope);
      const grant = correctionGrant(correctScope);
      // One transaction: the first entry that fails (unknown staff 404, deactivated staff 409, a
      // correction without the grant 403 BR-84t)
      // rolls every earlier entry back, so a request is applied entirely or not at all.
      return runTx(async (tx) => {
        const items: AttendanceReadResponse[] = [];
        const counts = { created: 0, updated: 0, unchanged: 0 };
        for (const entry of body.entries) {
          const { row, outcome } = await upsert(tx, scope, entry.staffId, date, entry, pastScope, grant);
          items.push(attendanceView(manageScope, row));
          counts[outcome] += 1;
        }
        return { date, items, ...counts };
      });
    },

    async rollCall(scope, query, manageScope) {
      assertWarehouseVisible(scope, query.warehouseId);
      const date = query.date ?? today();
      const rows = await repo.rollCall(db, scope, date, query.warehouseId);
      const count = (status: 'PRESENT' | 'ABSENT' | 'LEAVE'): number =>
        rows.filter((row) => row.attendance?.status === status).length;
      const present = count('PRESENT');
      const absent = count('ABSENT');
      const leave = count('LEAVE');
      return {
        date,
        items: rows.map((row) => (fullStaffView(manageScope, row.warehouseId) ? row : limitedRollCallItem(row))),
        summary: { present, absent, leave, notMarked: rows.length - present - absent - leave, total: rows.length },
      };
    },

    async listAttendance(scope, query, manageScope) {
      assertWarehouseVisible(scope, query.warehouseId);
      await assertStaffVisible(scope, query.staffId);
      if (query.from !== undefined && query.to !== undefined) await assertRangeWithinCap(query.from, query.to);
      const filters = {
        staffId: query.staffId,
        warehouseId: query.warehouseId,
        status: query.status,
        from: query.from,
        to: query.to,
      };
      const cursor = query.cursor === undefined ? undefined : decodeAttendanceCursor(query.cursor);
      const { items, next } = await repo.listAttendance(db, scope, filters, query.limit, cursor);
      const summary = await repo.countAttendance(db, scope, filters);
      return {
        items: items.map((row) => attendanceView(manageScope, row)),
        summary,
        page: pageOf(next, (c) => encodeCursor([c.workDate, c.id])),
      };
    },

    async attendanceSummary(scope, query, manageScope) {
      assertWarehouseVisible(scope, query.warehouseId);
      await assertStaffVisible(scope, query.staffId);
      let from: string;
      let to: string;
      if (query.month !== undefined) {
        const [year, month] = query.month.split('-').map(Number) as [number, number];
        from = `${query.month}-01`;
        // Day 0 of the next month is the last day of this one.
        to = `${query.month}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
      } else {
        from = query.from as string;
        to = query.to as string;
        await assertRangeWithinCap(from, to);
      }
      const byStaff = await repo.summaryByStaff(db, scope, from, to, {
        staffId: query.staffId,
        warehouseId: query.warehouseId,
      });
      const totals = summaryOf(byStaff);
      return {
        from,
        to,
        totals: { present: totals.present, absent: totals.absent, leave: totals.leave, marked: totals.total },
        byStaff: byStaff.map((row) => (fullStaffView(manageScope, row.warehouseId) ? row : limitedSummaryRow(row))),
      };
    },

    async attendanceHistory(scope, staffId, date, manageScope) {
      const attendance = await repo.findAttendanceByStaffDay(db, scope, staffId, date);
      if (attendance === null) throw notFound('Attendance record', `${staffId}/${date}`);
      const items = await repo.listHistory(db, attendance.id);
      return fullStaffView(manageScope, attendance.warehouseId) ? { items } : { items: items.map(limitedHistoryItem) };
    },

    async getBankAccount(scope, staffId) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      const bank = await repo.getBankAccount(db, staffId);
      if (!bank) throw notFound('Bank account', staffId);
      return bank;
    },

    async upsertBankAccount(scope, staffId, body) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      return runTx(async (tx) => {
        const res = await repo.upsertBankAccount(tx, staffId, body);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.bank_account.update',
          entityType: 'warehouse_staff',
          entityId: staffId,
          warehouseId: staff.warehouseId,
        });
        return res;
      });
    },

    async listDocuments(scope, staffId) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      const items = await repo.listDocuments(db, staffId);
      return { items };
    },

    async createDocument(scope, staffId, body) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      return runTx(async (tx) => {
        const res = await repo.createDocument(tx, staffId, body);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.document.create',
          entityType: 'warehouse_staff',
          entityId: staffId,
          warehouseId: staff.warehouseId,
        });
        return res;
      });
    },

    async getEmergencyContact(scope, staffId) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      const contact = await repo.getEmergencyContact(db, staffId);
      if (!contact) throw notFound('Emergency contact', staffId);
      return contact;
    },

    async upsertEmergencyContact(scope, staffId, body) {
      const staff = await repo.findStaffById(db, scope, staffId);
      if (!staff) throw notFound('Warehouse staff', staffId);
      return runTx(async (tx) => {
        const res = await repo.upsertEmergencyContact(tx, staffId, body);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'staff.emergency_contact.update',
          entityType: 'warehouse_staff',
          entityId: staffId,
          warehouseId: staff.warehouseId,
        });
        return res;
      });
    },
  };
}

export const warehouseStaffService: WarehouseStaffService = createWarehouseStaffService();
