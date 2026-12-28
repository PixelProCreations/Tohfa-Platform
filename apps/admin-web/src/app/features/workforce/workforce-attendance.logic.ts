/**
 * Pure decisions of the attendance views, ported from the Super Admin mobile flow (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/: mappers.ts attendance part,
 * attendanceDashboard.ts, staffAbsentTotal.ts, accessMappers.ts correction part, types.ts).
 * No Angular, so `npm run test:unit` covers it.
 *
 * Gating is display only (CLAUDE.md 2.1); the server enforces each of these again:
 *   view    admin.staff.attendance.view      SA/TOHFA all, MAIN own, SUB own
 *   mark    admin.staff.attendance.mark      SA all, MAIN own, SUB own (today only), TOHFA none
 *   correct admin.staff.attendance.correct   SA all, MAIN own; a past day (BR-84q, 403
 *           ATTENDANCE_PAST_DAY_LOCKED) or a change to a recorded mark (BR-84t, 403
 *           ATTENDANCE_CORRECTION_LOCKED) needs it on top of mark.
 *
 * BR-84r: a caller without admin.staff.manage gets limited rows; a field the response did not carry
 * stays undefined and is never drawn.
 */
import { errorMessage } from '../customers/customers.logic';
import {
  MAX_BULK_ATTENDANCE,
  isFullAttendanceDto,
  isFullHistoryItem,
  isFullRollCallItem,
  type AttendanceHistoryDto,
  type AttendanceRowDto,
  type AttendanceStatusCode,
  type AttendanceSummaryDto,
  type BulkAttendanceEntry,
  type MarkAttendanceBody,
  type RollCallDto,
} from './workforce-attendance.api';
import { calendarMonthOf, clampToToday, formatAdminDate, formatIsoDate, istTimeToIso, monthOf, parseIsoDate } from './workforce-attendance.dates';
import { ATTENDANCE_STRINGS, at, type AttendanceStringKey } from './workforce-attendance.strings';
import { STAFF_CODES, canCorrectAttendance, type PermissionCheck, type WorkforceView } from './workforce.logic';

export { canCorrectAttendance, monthOf };

// ─── Types (mobile types.ts) ─────────────────────────────────────────────────

/** Filter chips. 'Not Marked' is the roll call's null mark. */
export type AttendanceFilter = 'All' | 'Present' | 'Absent' | 'On Leave' | 'Not Marked';

/** One roll-call row (status null = not marked). */
export interface RollCallRow {
  staffId: string;
  /** BR-84r: undefined in a limited roll call. */
  staffCode?: string | undefined;
  name: string;
  designation: string;
  warehouseId?: string | undefined;
  warehouseName?: string | undefined;
  status: AttendanceStatusCode | null;
  /** ISO instants, kept for a mark that must not drop them. */
  checkIn: string | null;
  checkOut: string | null;
  checkInText: string | null;
  checkOutText: string | null;
  note: string | null;
}

/** Whose day and which day (YYYY-MM-DD, IST), with the name to show while loading. */
export interface AttendanceRecordRef {
  staffId: string;
  date: string;
  name?: string | undefined;
  designation?: string | undefined;
}

export interface AttendanceHistoryEntry {
  /** The server's id, or `${staffId}:${date}` for a limited row (BR-84r). */
  id: string;
  staffId: string;
  date: string;
  dateText: string;
  name: string;
  designation: string;
  status: AttendanceStatusCode;
  timeRange: string | null;
}

export interface StaffAttendanceSummaryRow {
  staffId: string;
  name: string;
  designation: string;
  present: number;
  absent: number;
  leave: number;
  marked: number;
}

export interface AttendanceChange {
  id: string;
  action: 'CREATED' | 'UPDATED';
  fromStatus: AttendanceStatusCode | null;
  toStatus: AttendanceStatusCode;
  whenText: string;
}

// ─── Dashboard display (mobile attendanceDashboard.ts, staffAbsentTotal.ts) ──

/** The overview's chips: "On leave" is treated as Absent (owner decision), so no On leave / Not marked chip. */
export const DASHBOARD_FILTERS: readonly AttendanceFilter[] = ['All', 'Present', 'Absent'];

/** Statuses a user may choose when marking or correcting. */
export const SELECTABLE_ATTENDANCE_STATUSES: readonly AttendanceStatusCode[] = ['PRESENT', 'ABSENT'];

/** The status a dashboard row is shown as: LEAVE reads as ABSENT. */
export function dashboardStatusOf(status: AttendanceStatusCode | null): AttendanceStatusCode | null {
  return status === 'LEAVE' ? 'ABSENT' : status;
}

export function matchesDashboardFilter(filter: AttendanceFilter, status: AttendanceStatusCode | null): boolean {
  if (filter === 'All') return true;
  if (filter === 'Present') return status === 'PRESENT';
  if (filter === 'Absent') return status === 'ABSENT' || status === 'LEAVE';
  if (filter === 'On Leave') return status === 'LEAVE';
  return status === null;
}

/** The "Absent" tile: ABSENT + LEAVE; undefined when either is unknown (the tile shows its dash). */
export function absentTotal(summary: { absent?: number | undefined; leave?: number | undefined } | undefined): number | undefined {
  if (summary?.absent === undefined || summary.leave === undefined) return undefined;
  return summary.absent + summary.leave;
}

// ─── Gating ──────────────────────────────────────────────────────────────────

export function canViewAttendance(can: PermissionCheck): boolean {
  return can(STAFF_CODES.attendanceView);
}

export function canMarkAttendance(can: PermissionCheck): boolean {
  return can(STAFF_CODES.attendanceMark);
}

/** BR-84: may this caller mark or correct a day before today? Needs mark AND correct. */
export function canCorrectPastAttendance(can: PermissionCheck): boolean {
  return can(STAFF_CODES.attendanceMark) && can(STAFF_CODES.attendanceCorrect);
}

/** BR-84q: never a future day; today with mark; a past day only with correct as well. */
export function canMarkAttendanceOn(date: string, today: string, can: PermissionCheck): boolean {
  if (!canMarkAttendance(can)) return false;
  if (date > today) return false;
  if (date === today) return true;
  return can(STAFF_CODES.attendanceCorrect);
}

export type AttendanceHintKey =
  | 'staff.attendanceDetail.pastDayLocked'
  | 'staff.attendanceDetail.viewOnly'
  | 'staff.attendanceDetail.correctionLocked';

/** What Attendance Detail offers for one staff member's day. */
export interface AttendanceActions {
  statuses: readonly AttendanceStatusCode[];
  checkIn: boolean;
  checkOut: boolean;
  openCorrection: boolean;
  hint: AttendanceHintKey | null;
}

/**
 * BR-84q / BR-84t: the actions for `record` (null = not marked) on `date`. Without `correct` only
 * the day-flow is offered (first mark of an unmarked day, check in / out now to fill a missing
 * time) and a marked record shows the read-only hint. With `correct` (SA, MAIN) everything.
 */
export function attendanceActionsFor(
  record: Pick<RollCallRow, 'status' | 'checkIn' | 'checkOut'> | null,
  date: string,
  today: string,
  can: PermissionCheck,
): AttendanceActions {
  if (!canMarkAttendanceOn(date, today, can)) {
    const pastDayLocked = canMarkAttendance(can) && date < today;
    return { statuses: [], checkIn: false, checkOut: false, openCorrection: false, hint: pastDayLocked ? 'staff.attendanceDetail.pastDayLocked' : 'staff.attendanceDetail.viewOnly' };
  }
  const isToday = date === today;
  const present = record !== null && record.status === 'PRESENT';
  const checkIn = isToday && (record === null || (present && record.checkIn === null));
  const checkOut = isToday && present && record.checkIn !== null && record.checkOut === null;
  if (canCorrectAttendance(can)) {
    return { statuses: SELECTABLE_ATTENDANCE_STATUSES, checkIn, checkOut, openCorrection: true, hint: null };
  }
  if (record === null) return { statuses: SELECTABLE_ATTENDANCE_STATUSES, checkIn, checkOut, openCorrection: false, hint: null };
  return { statuses: [], checkIn, checkOut, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' };
}

/** The earliest day a marking date picker may offer: today without `correct`, else no lower bound. */
export function attendanceEarliestEditableDate(today: string, can: PermissionCheck): string | undefined {
  return canCorrectPastAttendance(can) ? undefined : today;
}

/**
 * A roll-call row's status button (mobile AttendanceScreen handleRowUpdate): StaffFlow passes the
 * caller's role, and a Super Admin goes straight to Attendance Correction; everyone else opens the
 * detail. Never to a Correction the caller could not open (BR-84t).
 */
export function rollCallRowTarget(isSuperAdmin: boolean, can: PermissionCheck): Extract<WorkforceView, 'correction' | 'attendance-detail'> {
  return isSuperAdmin && canCorrectAttendance(can) ? 'correction' : 'attendance-detail';
}

// ─── URL params ──────────────────────────────────────────────────────────────

export interface AttendanceQuery {
  staffId?: string | undefined;
  /** A real YYYY-MM-DD, clamped to today. */
  date?: string | undefined;
  name?: string | undefined;
  /** One of DASHBOARD_FILTERS; 'All' otherwise. */
  filter: AttendanceFilter;
}

/** Reads the attendance params of `/workforce?view=…` (`get` is ParamMap.get). */
export function parseAttendanceQuery(get: (key: string) => string | null, today: string): AttendanceQuery {
  const text = (key: string): string | undefined => {
    const value = get(key)?.trim() ?? '';
    return value === '' ? undefined : value;
  };
  const rawDate = text('date');
  const date = rawDate !== undefined && parseIsoDate(rawDate) !== null ? clampToToday(rawDate, today) : undefined;
  const rawFilter = text('filter');
  const filter = DASHBOARD_FILTERS.find((f) => f === rawFilter) ?? 'All';
  return { staffId: text('staffId'), date, name: text('name'), filter };
}

// ─── Status labels ───────────────────────────────────────────────────────────

const STATUS_LABEL: Readonly<Record<AttendanceStatusCode, AttendanceStringKey>> = {
  PRESENT: 'staff.attendance.status.PRESENT',
  ABSENT: 'staff.attendance.status.ABSENT',
  LEAVE: 'staff.attendance.status.LEAVE',
};

/** Mobile tones success / danger / warning / info as settings-shared.css badge classes. */
const STATUS_BADGE: Readonly<Record<AttendanceStatusCode, string>> = {
  PRESENT: 'badge-ok',
  ABSENT: 'badge-err',
  LEAVE: 'badge-warn',
};

/** null is the roll call's "not marked yet". */
export function attendanceStatusLabel(status: AttendanceStatusCode | null): string {
  return status === null ? at('staff.attendance.status.notMarked') : at(STATUS_LABEL[status]);
}

export function attendanceStatusBadge(status: AttendanceStatusCode | null): string {
  return status === null ? 'badge-info' : STATUS_BADGE[status];
}

/** Alias used by the staff views (workforce-staff-*.component.ts). */
export const attendanceBadgeClass = attendanceStatusBadge;

/** Today's mark of each staff id (from the roll call), for the roster badges (mobile attendanceByStaff). */
export function attendanceByStaff(rows: readonly RollCallRow[]): ReadonlyMap<string, AttendanceStatusCode | null> {
  return new Map(rows.map((row) => [row.staffId, row.status]));
}

export const ATTENDANCE_FILTERS: readonly AttendanceFilter[] = ['All', 'Present', 'Absent', 'On Leave', 'Not Marked'];

const FILTER_LABEL: Readonly<Record<AttendanceFilter, AttendanceStringKey>> = {
  All: 'staff.filter.all',
  Present: 'staff.attendance.status.PRESENT',
  Absent: 'staff.attendance.status.ABSENT',
  'On Leave': 'staff.attendance.status.LEAVE',
  'Not Marked': 'staff.attendance.status.notMarked',
};

export function attendanceFilterLabel(filter: AttendanceFilter): string {
  return at(FILTER_LABEL[filter]);
}

/** "All Warehouses · 24 Dec 2026"; the date alone when the scope's name is not known. */
export function scopeDateLabel(scope: string, date: string): string {
  return scope === '' ? formatIsoDate(date) : at('staff.attendance.dateLabel', { scope, date: formatIsoDate(date) });
}

/** Problem -> message: the two attendance locks have their own mobile texts, the rest the shared ones. */
export function attendanceErrorMessage(err: unknown): string {
  const code = (err as { problem?: { code?: unknown } } | null)?.problem?.code;
  if (code === 'ATTENDANCE_PAST_DAY_LOCKED') return ATTENDANCE_STRINGS['admin.error.ATTENDANCE_PAST_DAY_LOCKED'];
  if (code === 'ATTENDANCE_CORRECTION_LOCKED') return ATTENDANCE_STRINGS['admin.error.ATTENDANCE_CORRECTION_LOCKED'];
  return errorMessage(err);
}

// ─── Mapping ─────────────────────────────────────────────────────────────────

export type WarehouseNameOf = (warehouseId: string) => string;

/** Names from GET /warehouses (warehouse.all.view); an unknown id reads "Another warehouse". */
export function makeWarehouseNameOf(warehouses: readonly { id: string; name: string }[]): WarehouseNameOf {
  const byId = new Map(warehouses.map((w) => [w.id, w.name]));
  return (warehouseId) => byId.get(warehouseId) ?? at('staff.warehouse.other');
}

function timeText(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const text = formatAdminDate(iso, now);
  return text === '' ? null : text;
}

/** BR-84r: a limited roll-call row carries no staff code or warehouse, so they stay undefined. */
export function toRollCallRows(dto: RollCallDto, nameOf: WarehouseNameOf, now: Date): RollCallRow[] {
  return dto.items.map((item) => ({
    staffId: item.staffId,
    ...(isFullRollCallItem(item) ? { staffCode: item.staffCode, warehouseId: item.warehouseId, warehouseName: nameOf(item.warehouseId) } : {}),
    name: item.staffName,
    designation: item.designation,
    status: item.attendance?.status ?? null,
    checkIn: item.attendance?.checkIn ?? null,
    checkOut: item.attendance?.checkOut ?? null,
    checkInText: timeText(item.attendance?.checkIn ?? null, now),
    checkOutText: timeText(item.attendance?.checkOut ?? null, now),
    note: item.attendance?.note ?? null,
  }));
}

/** The rows a chip and the search box leave (search: name, staff code or designation). */
export function filterRollCall(rows: readonly RollCallRow[], filter: AttendanceFilter, query: string): RollCallRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (!matchesDashboardFilter(filter, row.status)) return false;
    if (q === '') return true;
    return row.name.toLowerCase().includes(q) || (row.staffCode?.toLowerCase().includes(q) ?? false) || row.designation.toLowerCase().includes(q);
  });
}

/** A key for a limited attendance row (no id): one row per staff member per day. */
export function attendanceRowKey(staffId: string, workDate: string): string {
  return `${staffId}:${workDate}`;
}

export function toHistoryEntry(dto: AttendanceRowDto, now: Date): AttendanceHistoryEntry {
  const checkIn = timeText(dto.checkIn, now);
  const checkOut = timeText(dto.checkOut, now);
  let timeRange: string | null = null;
  if (checkIn !== null && checkOut !== null) timeRange = at('staff.attendance.timeRange', { from: checkIn, to: checkOut });
  else if (checkIn !== null) timeRange = at('staff.attendance.checkedInAt', { time: checkIn });
  return {
    id: isFullAttendanceDto(dto) ? dto.id : attendanceRowKey(dto.staffId, dto.workDate),
    staffId: dto.staffId,
    date: dto.workDate,
    dateText: formatIsoDate(dto.workDate),
    name: dto.staffName,
    designation: dto.designation,
    status: dto.status,
    timeRange,
  };
}

export interface HistoryGroup {
  date: string;
  dateText: string;
  entries: AttendanceHistoryEntry[];
}

/** History rows grouped by day, in the server's order (newest day first). */
export function groupHistoryByDate(entries: readonly AttendanceHistoryEntry[]): HistoryGroup[] {
  const groups: HistoryGroup[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.date === entry.date) last.entries.push(entry);
    else groups.push({ date: entry.date, dateText: entry.dateText, entries: [entry] });
  }
  return groups;
}

export function toSummaryRows(dto: AttendanceSummaryDto): StaffAttendanceSummaryRow[] {
  return dto.byStaff.map((row) => ({
    staffId: row.staffId,
    name: row.staffName,
    designation: row.designation,
    present: row.present,
    absent: row.absent,
    leave: row.leave,
    marked: row.marked,
  }));
}

/** BR-84r: a limited change has no id; its key is its position, action and time. */
export function toAttendanceChanges(dto: AttendanceHistoryDto, now: Date): AttendanceChange[] {
  return dto.items.map((item, index) => ({
    id: isFullHistoryItem(item) ? item.id : `${index}:${item.action}:${item.createdAt}`,
    action: item.action,
    fromStatus: item.fromStatus,
    toStatus: item.toStatus,
    whenText: formatAdminDate(item.createdAt, now),
  }));
}

/** "Marked Present", "Present, times updated" or "Absent → Present". */
export function attendanceChangeTitle(change: AttendanceChange): string {
  if (change.action === 'CREATED' || change.fromStatus === null) {
    return at('staff.attendance.change.created', { status: attendanceStatusLabel(change.toStatus) });
  }
  if (change.fromStatus === change.toStatus) {
    return at('staff.attendance.change.timesUpdated', { status: attendanceStatusLabel(change.toStatus) });
  }
  return at('staff.attendance.change.updated', { from: attendanceStatusLabel(change.fromStatus), to: attendanceStatusLabel(change.toStatus) });
}

// ─── History (M14-05) ────────────────────────────────────────────────────────

/** A By Date row -> the Attendance Detail it opens. */
export function historyEntryRecord(entry: AttendanceHistoryEntry): AttendanceRecordRef {
  return { staffId: entry.staffId, date: entry.date, name: entry.name, designation: entry.designation };
}

/** The month sheet asks for one month of one member; never a from/to as well (BR-84b). */
export function monthSummaryParams(staffId: string, date: string): { staffId: string; month: string } {
  return { staffId, month: monthOf(date) };
}

/** The sheet's counts (BR-84h); undefined until loaded, never zeros. */
export function toMonthTotals(totals: AttendanceSummaryDto['totals'] | undefined): { present: number; absent: number; leave: number } | undefined {
  return totals === undefined ? undefined : { present: totals.present, absent: totals.absent, leave: totals.leave };
}

/** "Sep 2026 — Arun Kumar". */
export function monthSheetTitle(date: string, name: string): string {
  return at('staff.history.monthSheet.title', { month: calendarMonthOf(date).label, name });
}

// ─── Mark bodies ─────────────────────────────────────────────────────────────

/** A plain status mark; an existing check-in (and check-out) is kept only on a PRESENT day. */
export function markStatusBody(status: AttendanceStatusCode, row: Pick<RollCallRow, 'checkIn' | 'checkOut' | 'status'> | null): MarkAttendanceBody {
  if (status === 'PRESENT' && row !== null && row.status === 'PRESENT' && row.checkIn !== null) {
    return { status, checkIn: row.checkIn, ...(row.checkOut === null ? {} : { checkOut: row.checkOut }) };
  }
  return { status };
}

/** "Check in now": PRESENT at the real instant, keeping the day's note (BR-84t). */
export function checkInNowBody(now: Date, note?: string | null): MarkAttendanceBody {
  return { status: 'PRESENT', checkIn: now.toISOString(), ...(note == null ? {} : { note }) };
}

/** "Check out now": keeps the check-in and the note; null without a check-in or before it. */
export function checkOutNowBody(row: Pick<RollCallRow, 'checkIn'> & { note?: string | null }, now: Date): MarkAttendanceBody | null {
  if (row.checkIn === null) return null;
  const checkInMs = Date.parse(row.checkIn);
  if (!Number.isFinite(checkInMs) || now.getTime() < checkInMs) return null;
  return { status: 'PRESENT', checkIn: row.checkIn, checkOut: now.toISOString(), ...(row.note == null ? {} : { note: row.note }) };
}

/**
 * "Mark unmarked as present": one PRESENT entry per row with no mark, in requests of at most
 * MAX_BULK_ATTENDANCE (each all-or-nothing, BR-84j). Marked rows are never overwritten.
 */
export function bulkPresentChunks(rows: readonly RollCallRow[]): BulkAttendanceEntry[][] {
  const entries: BulkAttendanceEntry[] = rows.filter((row) => row.status === null).map((row) => ({ staffId: row.staffId, status: 'PRESENT' }));
  const chunks: BulkAttendanceEntry[][] = [];
  for (let i = 0; i < entries.length; i += MAX_BULK_ATTENDANCE) chunks.push(entries.slice(i, i + MAX_BULK_ATTENDANCE));
  return chunks;
}

// ─── Correction (mobile accessMappers.ts) ────────────────────────────────────

/** API validation limit of `note` (StaffAttendanceMark), not a business threshold. */
export const CORRECTION_NOTE_MAX = 500;

export interface CorrectionForm {
  status: AttendanceStatusCode | null;
  /** "HH:MM", '' = none. Only on a PRESENT day. */
  checkIn: string;
  checkOut: string;
  remarks: string;
}

export type CorrectionErrorKey =
  | 'staffAccess.correction.error.status'
  | 'staffAccess.correction.error.remarks'
  | 'staffAccess.correction.error.time'
  | 'staffAccess.correction.error.checkOut';

export type FormResult<B> = { ok: true; body: B } | { ok: false; errorKey: CorrectionErrorKey };

/** The PUT body of a correction: remarks are the note; times only for PRESENT; check-out after check-in. */
export function buildCorrectionBody(date: string, form: CorrectionForm): FormResult<MarkAttendanceBody> {
  if (form.status === null) return { ok: false, errorKey: 'staffAccess.correction.error.status' };
  const note = form.remarks.trim();
  if (note === '' || note.length > CORRECTION_NOTE_MAX) return { ok: false, errorKey: 'staffAccess.correction.error.remarks' };
  if (form.status !== 'PRESENT') return { ok: true, body: { status: form.status, note } };
  const inText = form.checkIn.trim();
  const outText = form.checkOut.trim();
  const checkIn = inText === '' ? null : istTimeToIso(date, inText);
  const checkOut = outText === '' ? null : istTimeToIso(date, outText);
  if ((inText !== '' && checkIn === null) || (outText !== '' && checkOut === null)) {
    return { ok: false, errorKey: 'staffAccess.correction.error.time' };
  }
  if (checkOut !== null && (checkIn === null || Date.parse(checkOut) < Date.parse(checkIn))) {
    return { ok: false, errorKey: 'staffAccess.correction.error.checkOut' };
  }
  return { ok: true, body: { status: 'PRESENT', note, ...(checkIn === null ? {} : { checkIn }), ...(checkOut === null ? {} : { checkOut }) } };
}
