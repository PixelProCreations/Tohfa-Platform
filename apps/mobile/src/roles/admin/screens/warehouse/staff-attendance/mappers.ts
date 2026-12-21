/**
 * Pure decisions behind the staff & attendance screens (no React, no
 * react-native), so plain-Node vitest covers them: permission gating, the
 * Asia/Kolkata calendar arithmetic the date pickers and ranges use, API -> view
 * mapping, and the request bodies (create / update staff, mark attendance,
 * bulk mark) with their client-side checks.
 *
 * The client checks only stop a form the server would refuse with 422; the
 * server (warehouse-staff.schema.ts / .service.ts) is the authority on every
 * one of them, and on scope (404 outside it) and deactivated staff (409).
 *
 * Dates: the API speaks Asia/Kolkata calendar dates ("YYYY-MM-DD"). "Today" is
 * computed from the real clock with the same fixed +05:30 shift as
 * utils/datetime.ts (India has no daylight saving), never from a fixed date.
 */
import {
  MAX_BULK_ATTENDANCE,
  isFullAttendanceDto,
  isFullHistoryItem,
  isFullRollCallItem,
  type AttendanceRowDto,
  type AttendanceHistoryDto,
  type AttendanceStatusCode,
  type AttendanceSummaryDto,
  type BulkAttendanceEntry,
  type MarkAttendanceBody,
  type RollCallDto,
} from '../../../api/attendance';
import {
  STAFF_DESIGNATION_MAX,
  STAFF_NAME_MAX,
  STAFF_PHONE_PATTERN,
  isFullStaffDto,
  type CreateStaffBody,
  type StaffDetailDto,
  type StaffReadDto,
  type StaffStatus,
  type UpdateStaffBody,
} from '../../../api/staff';
import { t, type TranslationKey } from '../../../i18n';
import type { AdminTone } from '../../../theme';
import { formatAdminDate, formatAdminDay } from '../../../utils/datetime';
import { canOpenAdminDirectory } from '../../dashboard/admin-accounts/adminAccountsModel';
import type {
  AttendanceChange,
  AttendanceFilter,
  AttendanceHistoryEntry,
  AttendanceRecordRef,
  PermissionCheck,
  RollCallRow,
  StaffAttendanceSummaryRow,
  StaffMember,
  StaffRoute,
  WarehouseScope,
} from './types';
import { matchesDashboardFilter, SELECTABLE_ATTENDANCE_STATUSES } from './attendanceDashboard';

/**
 * docs/rbac.json codes the staff & attendance screens check. BR-84 (owner
 * instruction 2026-12-11, owner-approved (confirmed by the owner in review, Dec 2026)): a Sub Warehouse Admin holds the
 * roster read, attendance view and mark at `own` (its one warehouse), but not
 * manage and not correct, so it marks TODAY only.
 */
export const STAFF_CODES = {
  /** Roster list and detail. SA/TOHFA all, MAIN own, SUB own (its warehouse). */
  listView: 'admin.staff.list_view',
  /** Create, edit, deactivate. SA/TOHFA all, MAIN own, SUB none. */
  manage: 'admin.staff.manage',
  /** Roll call, history, summary. SA/TOHFA all, MAIN own, SUB own. */
  attendanceView: 'admin.staff.attendance.view',
  /** Mark one or many. SA all, MAIN own, SUB own (today only), TOHFA none. */
  attendanceMark: 'admin.staff.attendance.mark',
  /**
   * Mark or correct a day BEFORE today (Asia/Kolkata), on top of attendanceMark,
   * and correct a recorded mark on any day (change its status, overwrite or clear
   * a time or note already set). SA all, MAIN own; TOHFA and SUB none. Without it
   * the server answers 403 ATTENDANCE_PAST_DAY_LOCKED for a past day (BR-84q) and
   * 403 ATTENDANCE_CORRECTION_LOCKED for a correction (BR-84t).
   */
  attendanceCorrect: 'admin.staff.attendance.correct',
  /** The warehouse master list (Main picker and names). SUB none. */
  warehouseList: 'warehouse.all.view',
  /** Role definitions (Roles, Assign Access). SA/TOHFA all; FA, MAIN, SUB view. */
  roleView: 'role.definition.view',
} as const;

/** One create code per admin role (POST /admin/accounts; Sub via POST /admin/sub-warehouse-admins). */
export const ACCOUNT_CREATE_CODES = {
  SUPER_ADMIN: 'admin.super_admin.create',
  TOHFA_ADMIN: 'admin.tohfa_admin.create',
  FARMER_ADMIN: 'admin.farmer_admin.create',
  MAIN_WH_ADMIN: 'admin.main_wh_admin.create',
  SUB_WH_ADMIN: 'admin.sub_wh_admin.create',
} as const;

/** The module's one "no value" text (an em-dash), for every field the API does not carry. */
export const STAFF_NONE_KEY: TranslationKey = 'staff.common.none';

// ─── Permission gating (display only; the server enforces every action) ──────

type SingleCodeRoute = Exclude<StaffRoute, 'CreateStaffAccount' | 'AdminAccount'>;

const ROUTE_CODE: Record<SingleCodeRoute, string> = {
  Staff: STAFF_CODES.listView,
  StaffList: STAFF_CODES.listView,
  StaffDetail: STAFF_CODES.listView,
  EditStaffProfile: STAFF_CODES.manage,
  Attendance: STAFF_CODES.attendanceView,
  AttendanceDetail: STAFF_CODES.attendanceView,
  AttendanceHistory: STAFF_CODES.attendanceView,
  AttendanceCorrection: STAFF_CODES.attendanceMark,
  Roles: STAFF_CODES.roleView,
  AssignAccess: STAFF_CODES.roleView,
};

/** The code a route needs. Every staff and attendance route needs one (BR-83, BR-84). */
export function staffRouteCode(route: SingleCodeRoute): string {
  return ROUTE_CODE[route];
}

/** Create account opens with anything it can create: a staff record or a login of some role. */
export function canOpenCreateStaffAccount(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage) || Object.values(ACCOUNT_CREATE_CODES).some((code) => can(code));
}

export function canOpenStaffRoute(route: StaffRoute, can: PermissionCheck): boolean {
  if (route === 'CreateStaffAccount') return canOpenCreateStaffAccount(can);
  // BR-84t: the correction screen changes recorded marks, so it needs `correct` on top of `mark`.
  if (route === 'AttendanceCorrection') return canCorrectAttendance(can);
  // GET /admin/accounts/{id}: admin.staff.list_view | role.definition.view.
  if (route === 'AdminAccount') return canOpenAdminDirectory(can);
  return can(ROUTE_CODE[route]);
}

export function canManageStaff(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage);
}

/** Deactivate is offered only for an ACTIVE member (a repeat is a server no-op anyway); an unknown status (BR-84r) never. */
export function canDeactivateStaff(can: PermissionCheck, member: Pick<StaffMember, 'status'>): boolean {
  return can(STAFF_CODES.manage) && member.status === 'ACTIVE';
}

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

/**
 * BR-84: may this caller mark or correct attendance for `date` ("YYYY-MM-DD",
 * Asia/Kolkata) given `today`? Never a future day; today with
 * admin.staff.attendance.mark; a past day only with admin.staff.attendance.correct
 * as well (so a Sub Warehouse Admin marks today only). Display only: the server
 * refuses a past day with 403 ATTENDANCE_PAST_DAY_LOCKED.
 */
export function canMarkAttendanceOn(date: string, today: string, can: PermissionCheck): boolean {
  if (!canMarkAttendance(can)) return false;
  if (date > today) return false;
  if (date === today) return true;
  return can(STAFF_CODES.attendanceCorrect);
}

/**
 * BR-84t: may this caller CORRECT attendance, i.e. change a recorded status, or
 * overwrite or clear a check-in, check-out or note already set? Needs mark AND
 * correct (SA, MAIN; a Sub Warehouse Admin cannot). Display only: the server
 * refuses a correction with 403 ATTENDANCE_CORRECTION_LOCKED.
 */
export function canCorrectAttendance(can: PermissionCheck): boolean {
  return can(STAFF_CODES.attendanceMark) && can(STAFF_CODES.attendanceCorrect);
}

/** What the Attendance Detail screen offers for one staff member's day. */
export interface AttendanceActions {
  /** Status buttons to draw (empty: none). */
  statuses: readonly AttendanceStatusCode[];
  /** "Check in now" (today, unmarked or PRESENT without a check-in). */
  checkIn: boolean;
  /** "Check out now" (today, PRESENT with a check-in and no check-out). */
  checkOut: boolean;
  /** The entry to Attendance Correction. */
  openCorrection: boolean;
  /** A read-only note shown instead of the missing actions, or null. */
  hint: TranslationKey | null;
}

/**
 * BR-84q / BR-84t: the actions for `record` (null = not marked yet) on `date`
 * given `today` ("YYYY-MM-DD", Asia/Kolkata). Without `correct` (a Sub
 * Warehouse Admin) only the day-flow is offered: the first Present / Absent of
 * an unmarked day, "Check in now" and "Check out now" to fill a missing time;
 * a marked record shows the read-only hint instead of any status change or
 * correction. With `correct` (SA, MAIN) nothing changes. Display only.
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

/** The earliest day a date picker for marking may offer: today without `correct`, else no lower bound. */
export function attendanceEarliestEditableDate(today: string, can: PermissionCheck): string | undefined {
  return canCorrectPastAttendance(can) ? undefined : today;
}

/**
 * Roles / Assign Access shortcuts on the Staff hub, and admin-account rows in the
 * staff list (see staffAccountSources), are offered only to roster maintainers
 * (admin.staff.manage: SA, TOHFA, MAIN). A Sub Warehouse Admin opens the module to
 * run its own warehouse's floor staff (BR-84), not to browse admin accounts or roles.
 */
export function staffHubShowsRoles(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage) && can(STAFF_CODES.roleView);
}

/** A scope bound to one warehouse (a Sub, or a Main with an assigned warehouse) gets no warehouse picker. */
export function isStaffWarehouseLocked(scope: Pick<WarehouseScope, 'warehouseId'>): boolean {
  return scope.warehouseId !== undefined;
}

/**
 * The warehouse a read or write is narrowed to: the one picked in Main's
 * selector, else the scope's own (undefined = all the caller may see).
 */
export function staffWarehouseFilter(scope: Pick<WarehouseScope, 'warehouseId'>, selectedWarehouseId: string | undefined): string | undefined {
  return scope.warehouseId ?? selectedWarehouseId;
}

// ─── Calendar dates (Asia/Kolkata) ───────────────────────────────────────────

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** [year, month 1-12, day] of a YYYY-MM-DD, or null when it is not one. */
export function parseIsoDate(date: string): [number, number, number] | null {
  const m = ISO_DATE.exec(date);
  if (m === null) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return [year, month, day];
}

/** Today's Asia/Kolkata calendar date for the instant `now`. */
export function istToday(now: Date): string {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return toIso(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** `date` moved by `days` calendar days. */
export function shiftIsoDate(date: string, days: number): string {
  const parts = parseIsoDate(date);
  if (parts === null) return date;
  const ms = Date.UTC(parts[0], parts[1] - 1, parts[2]) + days * DAY_MS;
  const d = new Date(ms);
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** YYYY-MM-DD strings compare in calendar order. */
export function isAfterDate(date: string, other: string): boolean {
  return date > other;
}

/** A day after today cannot be marked or viewed (the server answers 422, BR-84f). */
export function clampToToday(date: string, today: string): string {
  return isAfterDate(date, today) ? today : date;
}

/** "25 Sep 2026" for a calendar date ('' when it is not one). */
export function formatIsoDate(date: string): string {
  const parts = parseIsoDate(date);
  if (parts === null) return '';
  return t('datetime.day', { day: parts[2], month: t(`datetime.month.${parts[1]}` as TranslationKey), year: parts[0] });
}

/** The month a date falls in, for the date picker sheet. */
export interface CalendarMonth {
  year: number;
  month: number;
  daysInMonth: number;
  /** 0 = Sunday. */
  firstWeekday: number;
  /** "Sep 2026". */
  label: string;
}

export function calendarMonthOf(date: string): CalendarMonth {
  const parts = parseIsoDate(date) ?? [1970, 1, 1];
  const [year, month] = parts;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return { year, month, daysInMonth, firstWeekday, label: t('staff.date.month', { month: t(`datetime.month.${month}` as TranslationKey), year }) };
}

/** The same month as `date`, on `day` (clamped to the month). */
export function withDay(date: string, day: number): string {
  const cal = calendarMonthOf(date);
  return toIso(cal.year, cal.month, Math.min(Math.max(1, day), cal.daysInMonth));
}

export function dayOf(date: string): number {
  return parseIsoDate(date)?.[2] ?? 1;
}

/** YYYY-MM of a date (the summary's `month` query). */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export type HistoryRange = 'Today' | '7 Days' | '30 Days' | 'This Month';
export const HISTORY_RANGES: readonly HistoryRange[] = ['Today', '7 Days', '30 Days', 'This Month'];

/** The inclusive from/to of a history range ending today. */
export function historyRangeDates(range: HistoryRange, today: string): { from: string; to: string } {
  switch (range) {
    case 'Today':
      return { from: today, to: today };
    case '7 Days':
      return { from: shiftIsoDate(today, -6), to: today };
    case '30 Days':
      return { from: shiftIsoDate(today, -29), to: today };
    case 'This Month':
    default:
      return { from: `${monthOf(today)}-01`, to: today };
  }
}

const RANGE_LABEL: Record<HistoryRange, TranslationKey> = {
  Today: 'staff.history.range.today',
  '7 Days': 'staff.history.range.week',
  '30 Days': 'staff.history.range.month30',
  'This Month': 'staff.history.range.thisMonth',
};

export function historyRangeLabel(range: HistoryRange): string {
  return t(RANGE_LABEL[range]);
}

/** What the history shows: a preset ending today, or the From / To the admin picked. */
export type HistorySelection = HistoryRange | 'Custom';

export interface DateSpan {
  from: string;
  to: string;
}

export function historySelectionDates(selection: HistorySelection, custom: DateSpan, today: string): DateSpan {
  return selection === 'Custom' ? custom : historyRangeDates(selection, today);
}

/**
 * The span after picking one edge. The other edge follows when needed so the
 * request always has from <= to (the server answers 422 otherwise, BR-84b), and
 * a day after today is clamped to today (BR-84f). The longest span is the
 * server's (staff_attendance_max_range_days, BR-84i): a span over it comes back
 * as a 422 the screen shows, so no limit is copied here.
 */
export function withRangeEdge(span: DateSpan, edge: 'from' | 'to', date: string, today: string): DateSpan {
  const day = clampToToday(date, today);
  if (edge === 'from') return { from: day, to: isAfterDate(day, span.to) ? day : span.to };
  return { from: isAfterDate(span.from, day) ? day : span.from, to: day };
}

/** A By Date row -> the Attendance Detail it opens (that member, that day). */
export function historyEntryRecord(entry: AttendanceHistoryEntry): AttendanceRecordRef {
  return { staffId: entry.staffId, date: entry.date, name: entry.name, designation: entry.designation };
}

/**
 * The monthly-totals sheet asks GET /summary for one month of one member. The
 * month is the one the shown range ends in. A month and a from/to pair are
 * never sent together (the server refuses both, BR-84b).
 */
export function monthSummaryParams(staffId: string, date: string): { staffId: string; month: string } {
  return { staffId, month: monthOf(date) };
}

/**
 * The sheet's counts: the summary totals, which with `staffId` are that
 * member's exact counts (BR-84h). Undefined until loaded, never zeros.
 */
export function toMonthTotals(totals: AttendanceSummaryDto['totals'] | undefined): { present: number; absent: number; leave: number } | undefined {
  return totals === undefined ? undefined : { present: totals.present, absent: totals.absent, leave: totals.leave };
}

/** "Sep 2026 — Arun Kumar". */
export function monthSheetTitle(date: string, name: string): string {
  return t('staff.history.monthSheet.title', { month: calendarMonthOf(date).label, name });
}

// ─── Status ──────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<AttendanceStatusCode, TranslationKey> = {
  PRESENT: 'staff.attendance.status.PRESENT',
  ABSENT: 'staff.attendance.status.ABSENT',
  LEAVE: 'staff.attendance.status.LEAVE',
};

const STATUS_TONE: Record<AttendanceStatusCode, AdminTone> = {
  PRESENT: 'success',
  ABSENT: 'danger',
  LEAVE: 'warning',
};

/** null is the roll call's "not marked yet". */
export function attendanceStatusLabel(status: AttendanceStatusCode | null): string {
  return status === null ? t('staff.attendance.status.notMarked') : t(STATUS_LABEL[status]);
}

export function attendanceStatusTone(status: AttendanceStatusCode | null): AdminTone {
  return status === null ? 'info' : STATUS_TONE[status];
}

export function staffStatusLabel(status: StaffStatus): string {
  return status === 'ACTIVE' ? t('staff.status.ACTIVE') : t('staff.status.INACTIVE');
}

export function staffStatusTone(status: StaffStatus): AdminTone {
  return status === 'ACTIVE' ? 'success' : 'danger';
}

export const ATTENDANCE_FILTERS: readonly AttendanceFilter[] = ['All', 'Present', 'Absent', 'On Leave', 'Not Marked'];

const FILTER_LABEL: Record<AttendanceFilter, TranslationKey> = {
  All: 'staff.filter.all',
  Present: 'staff.attendance.status.PRESENT',
  Absent: 'staff.attendance.status.ABSENT',
  'On Leave': 'staff.attendance.status.LEAVE',
  'Not Marked': 'staff.attendance.status.notMarked',
};

export function attendanceFilterLabel(filter: AttendanceFilter): string {
  return t(FILTER_LABEL[filter]);
}

// ─── Mapping ─────────────────────────────────────────────────────────────────

export type WarehouseNameOf = (warehouseId: string) => string;

/**
 * Main reads every warehouse's name from GET /warehouses; a confined admin
 * knows only its own. An unknown id reads "Another warehouse", never a fixture name.
 */
export function makeWarehouseNameOf(
  scope: WarehouseScope,
  options: readonly { warehouseId: string; warehouseName: string }[],
): WarehouseNameOf {
  const byId = new Map(options.map((o) => [o.warehouseId, o.warehouseName]));
  return (warehouseId) => {
    const known = byId.get(warehouseId);
    if (known !== undefined) return known;
    if (scope.warehouseId !== undefined && warehouseId === scope.warehouseId && scope.warehouseName) return scope.warehouseName;
    return t('staff.warehouse.other');
  };
}

/**
 * BR-84r: a limited DTO (no admin.staff.manage) maps to id, name and
 * designation only; every other field stays undefined, never '' or a
 * placeholder, so a screen cannot draw a value the server did not send.
 */
export function toStaffMember(dto: StaffReadDto, nameOf: WarehouseNameOf): StaffMember {
  if (!isFullStaffDto(dto)) return { id: dto.id, name: dto.fullName, designation: dto.designation };
  return {
    id: dto.id,
    staffCode: dto.staffCode,
    name: dto.fullName,
    designation: dto.designation,
    phone: dto.phone,
    joinedOn: dto.joinedOn,
    joinedOnText: formatIsoDate(dto.joinedOn),
    status: dto.status,
    warehouseId: dto.warehouseId,
    warehouseName: nameOf(dto.warehouseId),
    createdAtText: formatAdminDay(dto.createdAt),
    updatedAtText: dto.updatedAt === null ? null : formatAdminDay(dto.updatedAt),
  };
}

// ─── BR-84r: what Staff Detail and the roster rows may draw ──────────────────

/** Which Staff Detail sections and lines to draw. Each needs admin.staff.manage AND its data in the response. */
export interface StaffDetailSections {
  /** The staff code line and the code in the header. */
  staffCode: boolean;
  /** The status line and the header's status badge. */
  status: boolean;
  warehouse: boolean;
  joinedOn: boolean;
  phone: boolean;
  /** The "only these fields are held" note (it speaks about the bank account, so only with the full record). */
  hrNote: boolean;
  /** BR-295 personal, contact, employment, bank and emergency details. */
  profileDetails: boolean;
  /** BR-299 photo. */
  photo: boolean;
  /** BR-299 documents. */
  documents: boolean;
  /** The created / joined / updated timeline. */
  activity: boolean;
}

/** The detail read with the BR-295 / BR-299 fields (the full detail shape, not a list row or a limited read). */
function isProfileRead(dto: StaffReadDto | StaffDetailDto | undefined): dto is StaffDetailDto {
  return dto !== undefined && isFullStaffDto(dto) && 'employeeId' in dto;
}

/**
 * BR-84r: the Staff Detail sections to draw for `member` (the mapped list row or
 * detail read) and `detailDto` (the detail read, undefined until loaded). A Sub
 * Warehouse Admin (no admin.staff.manage) gets none of them: the server sends it
 * name, designation and attendance only, and no empty bank / contact / document
 * card or blank line is drawn in their place. With manage, each section still
 * needs its data: a section the response did not carry is not drawn.
 */
export function staffDetailSections(
  member: StaffMember,
  detailDto: StaffReadDto | StaffDetailDto | undefined,
  can: PermissionCheck,
): StaffDetailSections {
  const manage = can(STAFF_CODES.manage);
  const full = manage && member.staffCode !== undefined;
  const profile = manage && isProfileRead(detailDto);
  return {
    staffCode: full,
    status: manage && member.status !== undefined,
    warehouse: manage && member.warehouseName !== undefined,
    joinedOn: manage && member.joinedOnText !== undefined,
    phone: manage && member.phone !== undefined,
    hrNote: full,
    profileDetails: profile,
    photo: profile,
    documents: profile,
    activity: manage && member.createdAtText !== undefined,
  };
}

export interface StaffInfoRow {
  labelKey: TranslationKey;
  value: string;
}

/** The Basic Information lines `sections` allows, in the screen's order. Name and designation always. */
export function staffBasicInfoRows(member: StaffMember, sections: StaffDetailSections): StaffInfoRow[] {
  const rows: StaffInfoRow[] = [{ labelKey: 'staff.field.name', value: member.name }];
  if (sections.staffCode && member.staffCode !== undefined) rows.push({ labelKey: 'staff.field.staffCode', value: member.staffCode });
  rows.push({ labelKey: 'staff.field.designation', value: member.designation });
  if (sections.status && member.status !== undefined) rows.push({ labelKey: 'staff.field.status', value: staffStatusLabel(member.status) });
  if (sections.warehouse && member.warehouseName !== undefined) rows.push({ labelKey: 'staff.field.warehouse', value: member.warehouseName });
  if (sections.joinedOn && member.joinedOnText !== undefined) rows.push({ labelKey: 'staff.field.joinedOn', value: member.joinedOnText });
  if (sections.phone && member.phone !== undefined) rows.push({ labelKey: 'staff.field.phone', value: member.phone ?? t(STAFF_NONE_KEY) });
  return rows;
}

/**
 * A roster row's meta line: "STF-0001 · Loader" (plus the warehouse when asked
 * and known); a limited member (BR-84r) reads its designation alone.
 */
export function staffRowMeta(member: StaffMember, withWarehouse: boolean): string {
  if (member.staffCode === undefined) return member.designation;
  if (withWarehouse && member.warehouseName !== undefined) {
    return t('staff.list.metaWithWarehouse', { code: member.staffCode, designation: member.designation, warehouse: member.warehouseName });
  }
  return t('staff.list.meta', { code: member.staffCode, designation: member.designation });
}

/** A roster row's accessibility label: name and staff code, or the name alone for a limited member (BR-84r). */
export function staffRowA11yLabel(member: StaffMember): string {
  return member.staffCode === undefined ? member.name : t('staff.list.rowA11y', { name: member.name, code: member.staffCode });
}

function timeText(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const text = formatAdminDate(iso, now);
  return text === '' ? null : text;
}

/** BR-84r: a limited roll-call row carries no staff code or warehouse, so the row leaves them undefined. */
export function toRollCallRows(dto: RollCallDto, nameOf: WarehouseNameOf, now: Date): RollCallRow[] {
  return dto.items.map((item) => ({
    staffId: item.staffId,
    ...(isFullRollCallItem(item)
      ? { staffCode: item.staffCode, warehouseId: item.warehouseId, warehouseName: nameOf(item.warehouseId) }
      : {}),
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

/** The roll-call rows a chip and a search box leave (search: name, staff code or designation). */
export function filterRollCall(rows: readonly RollCallRow[], filter: AttendanceFilter, query: string): RollCallRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (!matchesDashboardFilter(filter, row.status)) return false;
    if (q === '') return true;
    return (
      row.name.toLowerCase().includes(q) ||
      (row.staffCode?.toLowerCase().includes(q) ?? false) ||
      row.designation.toLowerCase().includes(q)
    );
  });
}

/** Today's mark of each staff id (from the roll call), for the roster badges. */
export function attendanceByStaff(rows: readonly RollCallRow[]): ReadonlyMap<string, AttendanceStatusCode | null> {
  return new Map(rows.map((row) => [row.staffId, row.status]));
}

/** A key for a limited attendance row (BR-84r: no id): one row per staff member per day, so staff + day is unique. */
export function attendanceRowKey(staffId: string, workDate: string): string {
  return `${staffId}:${workDate}`;
}

export function toHistoryEntry(dto: AttendanceRowDto, now: Date): AttendanceHistoryEntry {
  const checkIn = timeText(dto.checkIn, now);
  const checkOut = timeText(dto.checkOut, now);
  let timeRange: string | null = null;
  if (checkIn !== null && checkOut !== null) timeRange = t('staff.attendance.timeRange', { from: checkIn, to: checkOut });
  else if (checkIn !== null) timeRange = t('staff.attendance.checkedInAt', { time: checkIn });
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

/** History rows grouped by day, in the order the server sent them (newest day first). */
export function groupHistoryByDate(entries: readonly AttendanceHistoryEntry[]): { date: string; dateText: string; entries: AttendanceHistoryEntry[] }[] {
  const groups: { date: string; dateText: string; entries: AttendanceHistoryEntry[] }[] = [];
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

/**
 * BR-84r: a limited change has no id; its key is its position in the server's
 * (append-only, oldest-first) list plus its action and time, stable across reads.
 */
export function toAttendanceChanges(dto: AttendanceHistoryDto, now: Date): AttendanceChange[] {
  return dto.items.map((item, index) => ({
    id: isFullHistoryItem(item) ? item.id : `${index}:${item.action}:${item.createdAt}`,
    action: item.action,
    fromStatus: item.fromStatus,
    toStatus: item.toStatus,
    whenText: formatAdminDate(item.createdAt, now),
  }));
}

/** One line of a change: "Marked Present" or "Absent → Present". */
export function attendanceChangeTitle(change: AttendanceChange): string {
  if (change.action === 'CREATED' || change.fromStatus === null) {
    return t('staff.attendance.change.created', { status: attendanceStatusLabel(change.toStatus) });
  }
  if (change.fromStatus === change.toStatus) {
    return t('staff.attendance.change.timesUpdated', { status: attendanceStatusLabel(change.toStatus) });
  }
  return t('staff.attendance.change.updated', {
    from: attendanceStatusLabel(change.fromStatus),
    to: attendanceStatusLabel(change.toStatus),
  });
}

// ─── Staff form ──────────────────────────────────────────────────────────────

export interface StaffForm {
  fullName: string;
  designation: string;
  /** '' = none. */
  phone: string;
  /** YYYY-MM-DD. */
  joinedOn: string;
  status: StaffStatus;
}

export type FormResult<B> = { ok: true; body: B } | { ok: false; errorKey: TranslationKey };

export function emptyStaffForm(today: string): StaffForm {
  return { fullName: '', designation: '', phone: '', joinedOn: today, status: 'ACTIVE' };
}

export function staffFormOf(member: StaffMember): StaffForm {
  return {
    fullName: member.name,
    designation: member.designation,
    phone: member.phone ?? '',
    // Edit needs admin.staff.manage, whose reads are always full (BR-84r); a missing date fails checkForm, never a guess.
    joinedOn: member.joinedOn ?? '',
    status: member.status ?? 'ACTIVE',
  };
}

function checkForm(form: StaffForm): TranslationKey | null {
  const name = form.fullName.trim();
  if (name === '' || name.length > STAFF_NAME_MAX) return 'staff.form.error.name';
  const designation = form.designation.trim();
  if (designation === '' || designation.length > STAFF_DESIGNATION_MAX) return 'staff.form.error.designation';
  const phone = form.phone.trim();
  if (phone !== '' && !STAFF_PHONE_PATTERN.test(phone)) return 'staff.form.error.phone';
  if (parseIsoDate(form.joinedOn) === null) return 'staff.form.error.joinedOn';
  return null;
}

/**
 * The POST body. `warehouseId` is the one picked (or the scope's own); an
 * unconfined caller (Main, Super Admin) must name one or the server answers
 * 422 (BR-83d), so the form refuses without it.
 */
export function buildCreateStaffBody(form: StaffForm, warehouseId: string | undefined): FormResult<CreateStaffBody> {
  const error = checkForm(form);
  if (error !== null) return { ok: false, errorKey: error };
  if (warehouseId === undefined) return { ok: false, errorKey: 'staff.form.error.warehouse' };
  const phone = form.phone.trim();
  return {
    ok: true,
    body: {
      fullName: form.fullName.trim(),
      designation: form.designation.trim(),
      ...(phone === '' ? {} : { phone }),
      joinedOn: form.joinedOn,
      warehouseId,
      status: form.status,
    },
  };
}

/**
 * The PATCH body: only the fields that changed (the server needs at least one
 * and audits field names, BR-83g). A cleared phone is sent as null. Nothing
 * changed -> 'staff.form.error.noChanges'.
 */
export function buildUpdateStaffBody(member: StaffMember, form: StaffForm): FormResult<UpdateStaffBody> {
  const error = checkForm(form);
  if (error !== null) return { ok: false, errorKey: error };
  const body: UpdateStaffBody = {};
  const name = form.fullName.trim();
  const designation = form.designation.trim();
  const phone = form.phone.trim();
  if (name !== member.name) body.fullName = name;
  if (designation !== member.designation) body.designation = designation;
  if (phone !== (member.phone ?? '')) body.phone = phone === '' ? null : phone;
  if (form.joinedOn !== member.joinedOn) body.joinedOn = form.joinedOn;
  if (form.status !== member.status) body.status = form.status;
  if (Object.keys(body).length === 0) return { ok: false, errorKey: 'staff.form.error.noChanges' };
  return { ok: true, body };
}

// ─── Attendance bodies ───────────────────────────────────────────────────────

/** A plain status mark. Times are only allowed on a PRESENT day, so an existing check-in is kept only then. */
export function markStatusBody(status: AttendanceStatusCode, row: Pick<RollCallRow, 'checkIn' | 'checkOut' | 'status'> | null): MarkAttendanceBody {
  if (status === 'PRESENT' && row !== null && row.status === 'PRESENT' && row.checkIn !== null) {
    return { status, checkIn: row.checkIn, ...(row.checkOut === null ? {} : { checkOut: row.checkOut }) };
  }
  return { status };
}

/**
 * "Check in now": PRESENT with the real current instant. Keeps the day's note:
 * dropping it would clear a recorded fact, which the server treats as a
 * correction (BR-84t).
 */
export function checkInNowBody(now: Date, note?: string | null): MarkAttendanceBody {
  return { status: 'PRESENT', checkIn: now.toISOString(), ...(note == null ? {} : { note }) };
}

/**
 * "Check out now": keeps the check-in (a check-out needs one and cannot precede it)
 * and the note (BR-84t: clearing it would be a correction). Null when there is no check-in.
 */
export function checkOutNowBody(row: Pick<RollCallRow, 'checkIn'> & { note?: string | null }, now: Date): MarkAttendanceBody | null {
  if (row.checkIn === null) return null;
  const checkInMs = Date.parse(row.checkIn);
  if (!Number.isFinite(checkInMs) || now.getTime() < checkInMs) return null;
  return { status: 'PRESENT', checkIn: row.checkIn, checkOut: now.toISOString(), ...(row.note == null ? {} : { note: row.note }) };
}

/**
 * "Mark unmarked as present": one PRESENT entry for every roll-call row with
 * no mark, split into requests of at most MAX_BULK_ATTENDANCE (each request is
 * all-or-nothing on the server, BR-84j). Rows already marked are left alone so
 * a bulk never overwrites someone's Absent or Leave.
 */
export function bulkPresentChunks(rows: readonly RollCallRow[]): BulkAttendanceEntry[][] {
  const entries: BulkAttendanceEntry[] = rows.filter((row) => row.status === null).map((row) => ({ staffId: row.staffId, status: 'PRESENT' }));
  const chunks: BulkAttendanceEntry[][] = [];
  for (let i = 0; i < entries.length; i += MAX_BULK_ATTENDANCE) chunks.push(entries.slice(i, i + MAX_BULK_ATTENDANCE));
  return chunks;
}
