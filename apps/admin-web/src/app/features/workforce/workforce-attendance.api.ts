/**
 * Warehouse staff attendance requests, ported from the Super Admin mobile api/attendance.ts
 * (origin/Dev apps/mobile/src/roles/admin/api/attendance.ts; docs/openapi.yaml /admin/staff-attendance):
 *   GET /admin/staff-attendance/roll-call                        admin.staff.attendance.view
 *   GET /admin/staff-attendance/summary                          admin.staff.attendance.view
 *   GET /admin/staff-attendance                                  admin.staff.attendance.view
 *   GET /admin/staff-attendance/staff/{staffId}/{date}/history   admin.staff.attendance.view
 *   PUT /admin/staff-attendance/staff/{staffId}/{date}           admin.staff.attendance.mark
 *   PUT /admin/staff-attendance/dates/{date}                     admin.staff.attendance.mark
 * plus GET /admin/warehouse-staff/{id} (admin.staff.list_view) for the correction header.
 *
 * Pure: each request is built as data (method, path, query, body) and the Injectable
 * workforce-attendance.service.ts hands it to HttpClient, so node tests pin the wire format.
 *
 * BR-84r: a caller without admin.staff.manage (the Sub Warehouse Admin) gets the `...Limited` rows
 * (no ids, staff codes, warehouse or markers); every function returns the union and the is* guards
 * tell them apart. A day before today also needs admin.staff.attendance.correct (403
 * ATTENDANCE_PAST_DAY_LOCKED), and changing a recorded mark needs it on any day (403
 * ATTENDANCE_CORRECTION_LOCKED, BR-84t). Both marks are upserts keyed by (staff, day): the spec
 * declares no Idempotency-Key, so none is sent (BR-84d). Only three statuses exist; "not marked" is
 * the roll call's `attendance: null`.
 */

/** warehouse-staff.schema.ts attendanceStatuses. */
export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LEAVE'] as const;
export type AttendanceStatusCode = (typeof ATTENDANCE_STATUSES)[number];

/** One bulk request carries at most this many entries (schema MAX_BULK_ENTRIES, a payload guard). */
export const MAX_BULK_ATTENDANCE = 200;

export type StaffStatus = 'ACTIVE' | 'INACTIVE';

/** docs/openapi.yaml `StaffAttendance`. */
export interface AttendanceDto {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
  workDate: string;
  status: AttendanceStatusCode;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
  markedBy: string;
  createdAt: string;
  updatedAt: string | null;
}

/** docs/openapi.yaml `StaffAttendanceLimited` (BR-84r). */
export type AttendanceLimitedDto = Pick<
  AttendanceDto,
  'staffId' | 'staffName' | 'designation' | 'workDate' | 'status' | 'checkIn' | 'checkOut' | 'note'
>;

export type AttendanceRowDto = AttendanceDto | AttendanceLimitedDto;

export function isFullAttendanceDto(dto: AttendanceRowDto): dto is AttendanceDto {
  return 'id' in dto;
}

export interface RollCallMarkDto {
  id: string;
  status: AttendanceStatusCode;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
}

export interface RollCallItemDto {
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
  staffStatus: StaffStatus;
  /** null: not marked yet. */
  attendance: RollCallMarkDto | null;
}

export type RollCallMarkLimitedDto = Omit<RollCallMarkDto, 'id'>;

/** docs/openapi.yaml `StaffRollCallItemLimited` (BR-84r). */
export interface RollCallItemLimitedDto {
  staffId: string;
  staffName: string;
  designation: string;
  attendance: RollCallMarkLimitedDto | null;
}

export function isFullRollCallItem(item: RollCallItemDto | RollCallItemLimitedDto): item is RollCallItemDto {
  return 'staffCode' in item;
}

/** docs/openapi.yaml `StaffRollCall`. */
export interface RollCallDto {
  date: string;
  items: (RollCallItemDto | RollCallItemLimitedDto)[];
  summary: { present: number; absent: number; leave: number; notMarked: number; total: number };
}

export interface AttendanceCounts {
  present: number;
  absent: number;
  leave: number;
  /** present + absent + leave. */
  marked: number;
}

export interface StaffAttendanceCounts extends AttendanceCounts {
  staffId: string;
  staffCode: string;
  staffName: string;
  designation: string;
  warehouseId: string;
}

export interface StaffAttendanceCountsLimited extends AttendanceCounts {
  staffId: string;
  staffName: string;
  designation: string;
}

/** docs/openapi.yaml `StaffAttendanceSummary`. */
export interface AttendanceSummaryDto {
  from: string;
  to: string;
  totals: AttendanceCounts;
  byStaff: (StaffAttendanceCounts | StaffAttendanceCountsLimited)[];
}

/** GET /admin/staff-attendance: a page plus exact counts over every matching row. */
export interface AttendanceListDto {
  items: AttendanceRowDto[];
  summary: { present: number; absent: number; leave: number; total: number };
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface AttendanceHistoryItemDto {
  id: string;
  action: 'CREATED' | 'UPDATED';
  fromStatus: AttendanceStatusCode | null;
  fromCheckIn: string | null;
  fromCheckOut: string | null;
  fromNote: string | null;
  toStatus: AttendanceStatusCode;
  toCheckIn: string | null;
  toCheckOut: string | null;
  toNote: string | null;
  changedBy: string;
  createdAt: string;
}

export type AttendanceHistoryItemLimitedDto = Omit<AttendanceHistoryItemDto, 'id' | 'changedBy'>;

export function isFullHistoryItem(item: AttendanceHistoryItemDto | AttendanceHistoryItemLimitedDto): item is AttendanceHistoryItemDto {
  return 'id' in item;
}

export interface AttendanceHistoryDto {
  items: (AttendanceHistoryItemDto | AttendanceHistoryItemLimitedDto)[];
}

/** docs/openapi.yaml `StaffAttendanceMark`. Times only on a PRESENT day; checkOut needs checkIn. */
export interface MarkAttendanceBody {
  status: AttendanceStatusCode;
  checkIn?: string;
  checkOut?: string;
  /** 1-500 chars. */
  note?: string;
}

export interface BulkAttendanceEntry extends MarkAttendanceBody {
  staffId: string;
}

export interface BulkAttendanceBody {
  /** 1-200 entries, each staff member at most once. */
  entries: BulkAttendanceEntry[];
}

export interface BulkAttendanceResultDto {
  date: string;
  items: AttendanceRowDto[];
  created: number;
  updated: number;
  unchanged: number;
}

/** The two staff-record shapes (docs/openapi.yaml `WarehouseStaff` / `WarehouseStaffLimited`), only what the correction header reads. */
export interface StaffFullDto {
  id: string;
  staffCode: string;
  fullName: string;
  designation: string;
  status: StaffStatus;
}
export interface StaffLimitedDto {
  id: string;
  fullName: string;
  designation: string;
}
export type StaffReadDto = StaffFullDto | StaffLimitedDto;

export function isFullStaffDto(dto: StaffReadDto): dto is StaffFullDto {
  return 'staffCode' in dto;
}

export interface RollCallParams {
  /** Defaults to today (Asia/Kolkata) on the server. */
  date?: string | undefined;
  warehouseId?: string | undefined;
}

/** Either `month` (YYYY-MM), or both `from` and `to`. */
export interface AttendanceSummaryParams {
  staffId?: string | undefined;
  warehouseId?: string | undefined;
  month?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export interface ListAttendanceParams {
  staffId?: string | undefined;
  warehouseId?: string | undefined;
  status?: AttendanceStatusCode | undefined;
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** Problem codes these routes document: 409 is a deactivated staff member (BR-84g); 403 the two locks. */
export const ERROR_CODES: readonly string[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_FAILED',
  'INTERNAL',
  'ATTENDANCE_PAST_DAY_LOCKED',
  'ATTENDANCE_CORRECTION_LOCKED',
];

/** One HTTP call as data. No `headers`: nothing here sends an Idempotency-Key. */
export interface AttendanceRequest {
  method: 'GET' | 'PUT';
  path: string;
  query: Record<string, string>;
  body?: unknown;
}

const BASE = '/v1/admin/staff-attendance';

/** Drops undefined and blank values, so the server never sees an empty param. */
function cleanQuery(params: Record<string, string | number | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const text = String(value);
    if (text.trim() !== '') out[key] = text;
  }
  return out;
}

function staffDayPath(staffId: string, date: string): string {
  return `${BASE}/staff/${encodeURIComponent(staffId)}/${encodeURIComponent(date)}`;
}

/** Every active staff member with that day's mark or null. */
export function rollCallRequest(params: RollCallParams): AttendanceRequest {
  return { method: 'GET', path: `${BASE}/roll-call`, query: cleanQuery({ date: params.date, warehouseId: params.warehouseId }) };
}

/** Per-staff counts over a month or a from/to span; a month wins so both are never sent (422). */
export function attendanceSummaryRequest(params: AttendanceSummaryParams): AttendanceRequest {
  const byMonth = params.month !== undefined;
  return {
    method: 'GET',
    path: `${BASE}/summary`,
    query: cleanQuery({
      staffId: params.staffId,
      warehouseId: params.warehouseId,
      month: params.month,
      from: byMonth ? undefined : params.from,
      to: byMonth ? undefined : params.to,
    }),
  };
}

/** Attendance rows, newest day first, cursor paged. */
export function listAttendanceRequest(params: ListAttendanceParams): AttendanceRequest {
  return {
    method: 'GET',
    path: BASE,
    query: cleanQuery({
      staffId: params.staffId,
      warehouseId: params.warehouseId,
      status: params.status,
      from: params.from,
      to: params.to,
      cursor: params.cursor,
      limit: params.limit,
    }),
  };
}

/** The append-only change history of one staff member's day. */
export function attendanceHistoryRequest(staffId: string, date: string): AttendanceRequest {
  return { method: 'GET', path: `${staffDayPath(staffId, date)}/history`, query: {} };
}

/** Mark or correct one staff member's day. */
export function markAttendanceRequest(staffId: string, date: string, body: MarkAttendanceBody): AttendanceRequest {
  return { method: 'PUT', path: staffDayPath(staffId, date), query: {}, body };
}

/** Mark many staff members for one day, all or nothing. */
export function markAttendanceBulkRequest(date: string, body: BulkAttendanceBody): AttendanceRequest {
  return { method: 'PUT', path: `${BASE}/dates/${encodeURIComponent(date)}`, query: {}, body };
}

/** One staff record (the correction header's staff code and status, as mobile's StaffMember). */
export function staffDetailRequest(id: string): AttendanceRequest {
  return { method: 'GET', path: `/v1/admin/warehouse-staff/${encodeURIComponent(id)}`, query: {} };
}
