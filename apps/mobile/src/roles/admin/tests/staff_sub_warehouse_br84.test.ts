/**
 * BR-84 (owner instruction 2026-12-11, owner-approved (confirmed by the owner in review, Dec 2026)): the warehouse Staff
 * module is opened to the Sub Warehouse Admin, confined to its own warehouse,
 * mainly so it can mark today's attendance of its floor staff.
 *
 * The grants are written out here as the contract (docs/rbac.json):
 *   SUB   admin.staff.list_view / attendance.view / attendance.mark = own;
 *         admin.staff.manage and admin.staff.attendance.correct = none
 *   MAIN  all five (own), SUPER all five (all),
 *   TOHFA list_view, manage, attendance.view (all); mark and correct none
 * plus role.definition.view, which every admin role holds. The server is the
 * authority on all of it (403 ATTENDANCE_PAST_DAY_LOCKED, 404 outside the
 * warehouse); these pure helpers only decide what is worth drawing.
 *
 * Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';

import { makeCan } from '../permissions/can';
import { isAreaAvailable } from '../screens/warehouse/availability';
import { visibleMoreRows } from '../screens/more/moreMenuRows';
import {
  attendanceActionsFor,
  attendanceEarliestEditableDate,
  canCorrectAttendance,
  canCorrectPastAttendance,
  canDeactivateStaff,
  canManageStaff,
  canMarkAttendanceOn,
  canOpenCreateStaffAccount,
  canOpenStaffRoute,
  checkInNowBody,
  checkOutNowBody,
  isStaffWarehouseLocked,
  staffHubShowsRoles,
  staffWarehouseFilter,
  STAFF_CODES,
} from '../screens/warehouse/staff-attendance/mappers';
import { isFloorStaffOnly, sourceNotices, staffAccountSources, staffCountsKey } from '../screens/warehouse/staff-attendance/staffAccountsMerge';
import staffAccountsEn from '../i18n/staffAccounts.en.json';
import staffAccountsTa from '../i18n/staffAccounts.ta.json';
import { adminErrorKey } from '../api/errors';
import type { Problem } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';

const ROLE_VIEW = 'role.definition.view';
const subCan = makeCan([STAFF_CODES.listView, STAFF_CODES.attendanceView, STAFF_CODES.attendanceMark, ROLE_VIEW]);
const mainCan = makeCan([
  STAFF_CODES.listView,
  STAFF_CODES.manage,
  STAFF_CODES.attendanceView,
  STAFF_CODES.attendanceMark,
  STAFF_CODES.attendanceCorrect,
  STAFF_CODES.warehouseList,
  ROLE_VIEW,
  'admin.sub_wh_admin.create',
]);
const superCan = mainCan;
const tohfaCan = makeCan([STAFF_CODES.listView, STAFF_CODES.manage, STAFF_CODES.attendanceView, ROLE_VIEW]);

const TODAY = '2026-12-11';
const YESTERDAY = '2026-12-10';
const TOMORROW = '2026-12-12';

describe('BR-84 Sub Warehouse Admin staff module (mobile gating)', () => {
  it('BR-84r: a Sub Warehouse Admin sees the Staff area and the More-menu Staff row', () => {
    expect(isAreaAvailable('staff', subCan)).toBe(true);
    expect(visibleMoreRows({ can: subCan, handlers: { staff: () => undefined } })).toContain('staff');
    for (const route of ['Staff', 'StaffList', 'StaffDetail', 'Attendance', 'AttendanceDetail', 'AttendanceHistory'] as const) {
      expect(canOpenStaffRoute(route, subCan), route).toBe(true);
    }
    // Attendance Correction is closed to it since BR-84t (user instruction 2026-12-11).
    expect(canOpenStaffRoute('AttendanceCorrection', subCan)).toBe(false);
  });

  it('BR-84s: a Sub Warehouse Admin gets its floor staff but no admin-account rows; Main, Super and Tohfa keep both', () => {
    expect(staffAccountSources(subCan)).toEqual({ staff: true, admins: false });
    for (const can of [mainCan, superCan, tohfaCan]) expect(staffAccountSources(can)).toEqual({ staff: true, admins: true });
  });

  it('BR-84s: a floor-staff-only list shows no "admin accounts not listed" notice and counts floor staff alone', () => {
    const sub = staffAccountSources(subCan);
    expect(isFloorStaffOnly(sub)).toBe(true);
    expect(staffCountsKey(sub)).toBe('staffAccounts.countsStaffOnly');
    expect(staffCountsKey(staffAccountSources(mainCan))).toBe('staffAccounts.counts');
    const notices = sourceNotices({ staff: { enabled: true, failed: false }, admins: { enabled: false, failed: false, quiet: isFloorStaffOnly(sub) } });
    expect(notices).toEqual([]);
    expect((staffAccountsEn as Record<string, string>)['staffAccounts.countsStaffOnly']).toBeTruthy();
    expect((staffAccountsTa as Record<string, string>)['staffAccounts.countsStaffOnly']).toBeTruthy();
  });

  it('BR-84s: a Sub Warehouse Admin cannot add, edit or deactivate staff, nor open Roles / Assign Access from the Staff hub', () => {
    expect(canManageStaff(subCan)).toBe(false);
    expect(canDeactivateStaff(subCan, { status: 'ACTIVE' })).toBe(false);
    expect(canOpenCreateStaffAccount(subCan)).toBe(false);
    expect(canOpenStaffRoute('EditStaffProfile', subCan)).toBe(false);
    expect(canOpenStaffRoute('CreateStaffAccount', subCan)).toBe(false);
    expect(staffHubShowsRoles(subCan)).toBe(false);
    for (const can of [mainCan, superCan, tohfaCan]) {
      expect(canManageStaff(can)).toBe(true);
      expect(staffHubShowsRoles(can)).toBe(true);
    }
  });

  it('BR-84q: a Sub Warehouse Admin marks today only: a past day is locked, a future day is never markable', () => {
    expect(canCorrectPastAttendance(subCan)).toBe(false);
    expect(canMarkAttendanceOn(TODAY, TODAY, subCan)).toBe(true);
    expect(canMarkAttendanceOn(YESTERDAY, TODAY, subCan)).toBe(false);
    expect(canMarkAttendanceOn('2020-01-01', TODAY, subCan)).toBe(false);
    expect(canMarkAttendanceOn(TOMORROW, TODAY, subCan)).toBe(false);
    expect(attendanceEarliestEditableDate(TODAY, subCan)).toBe(TODAY);
  });

  it('BR-84q: Main and Super Admin still correct past days; Tohfa Admin (no mark) marks nothing', () => {
    for (const can of [mainCan, superCan]) {
      expect(canCorrectPastAttendance(can)).toBe(true);
      expect(canMarkAttendanceOn(YESTERDAY, TODAY, can)).toBe(true);
      expect(canMarkAttendanceOn(TODAY, TODAY, can)).toBe(true);
      expect(canMarkAttendanceOn(TOMORROW, TODAY, can)).toBe(false);
      expect(attendanceEarliestEditableDate(TODAY, can)).toBeUndefined();
    }
    expect(canMarkAttendanceOn(TODAY, TODAY, tohfaCan)).toBe(false);
    expect(canCorrectPastAttendance(tohfaCan)).toBe(false);
    // `correct` alone (a stray in-app override) never marks without `mark`.
    expect(canMarkAttendanceOn(YESTERDAY, TODAY, makeCan([STAFF_CODES.attendanceCorrect]))).toBe(false);
  });

  it('BR-84r: a warehouse-confined scope is locked to its own warehouse whatever is picked', () => {
    const sub = { warehouseId: 'wh-coonoor', warehouseName: 'Coonoor' };
    expect(isStaffWarehouseLocked(sub)).toBe(true);
    expect(staffWarehouseFilter(sub, 'wh-ooty')).toBe('wh-coonoor');
    expect(isStaffWarehouseLocked({ warehouseId: undefined })).toBe(false);
    expect(staffWarehouseFilter({ warehouseId: undefined }, 'wh-ooty')).toBe('wh-ooty');
  });

  it('BR-84q: ATTENDANCE_PAST_DAY_LOCKED has its own message in English and Tamil', () => {
    const err = new ApiError({ type: 'about:blank', title: 'Forbidden', status: 403, code: 'ATTENDANCE_PAST_DAY_LOCKED' } as Problem);
    expect(adminErrorKey(err)).toBe('admin.error.ATTENDANCE_PAST_DAY_LOCKED');
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    for (const key of ['admin.error.ATTENDANCE_PAST_DAY_LOCKED', 'staff.attendanceDetail.pastDayLocked', 'staffAccess.correction.todayOnly']) {
      expect(enMap[key], key).toBeTruthy();
      expect(taMap[key], key).toBeTruthy();
      expect(taMap[key], key).not.toBe(enMap[key]);
    }
  });
});

describe('BR-84t a Sub Warehouse Admin cannot correct attendance (mobile gating; the server answers 403 ATTENDANCE_CORRECTION_LOCKED)', () => {
  const IN = '2026-12-11T03:30:00.000Z';
  const OUT = '2026-12-11T12:30:00.000Z';
  const row = (status: 'PRESENT' | 'ABSENT' | 'LEAVE', checkIn: string | null = null, checkOut: string | null = null) => ({ status, checkIn, checkOut, note: null });

  it('BR-84t: canCorrectAttendance needs mark AND correct: Main and Super yes, Sub and Tohfa no', () => {
    expect(canCorrectAttendance(subCan)).toBe(false);
    expect(canCorrectAttendance(tohfaCan)).toBe(false);
    expect(canCorrectAttendance(makeCan([STAFF_CODES.attendanceCorrect]))).toBe(false);
    for (const can of [mainCan, superCan]) expect(canCorrectAttendance(can)).toBe(true);
  });

  it('BR-84t: on an unmarked day today a Sub gets the first Present / Absent mark and Check in now, but no Correction entry', () => {
    const a = attendanceActionsFor(null, TODAY, TODAY, subCan);
    expect(a.statuses).toEqual(['PRESENT', 'ABSENT']);
    expect(a.checkIn).toBe(true);
    expect(a.checkOut).toBe(false);
    expect(a.openCorrection).toBe(false);
    expect(a.hint).toBeNull();
  });

  it('BR-84t: on a marked record a Sub gets no status change and no Correction entry, only the missing check-in / check-out and the read-only hint', () => {
    const noTimes = attendanceActionsFor(row('PRESENT'), TODAY, TODAY, subCan);
    expect(noTimes).toEqual({ statuses: [], checkIn: true, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    const checkedIn = attendanceActionsFor(row('PRESENT', IN), TODAY, TODAY, subCan);
    expect(checkedIn).toEqual({ statuses: [], checkIn: false, checkOut: true, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    for (const done of [row('PRESENT', IN, OUT), row('ABSENT'), row('LEAVE')]) {
      expect(attendanceActionsFor(done, TODAY, TODAY, subCan), done.status).toEqual({ statuses: [], checkIn: false, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    }
  });

  it('BR-84t: a past day stays locked for a Sub (BR-84q) and Tohfa sees view-only', () => {
    expect(attendanceActionsFor(row('PRESENT'), YESTERDAY, TODAY, subCan)).toEqual({ statuses: [], checkIn: false, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.pastDayLocked' });
    expect(attendanceActionsFor(null, TODAY, TODAY, tohfaCan).hint).toBe('staff.attendanceDetail.viewOnly');
    expect(attendanceActionsFor(null, TODAY, TODAY, tohfaCan).statuses).toEqual([]);
  });

  it('BR-84t: Main and Super keep every action: status change, check-in / check-out today and the Correction entry, on today and past days', () => {
    for (const can of [mainCan, superCan]) {
      expect(attendanceActionsFor(row('ABSENT'), TODAY, TODAY, can)).toEqual({ statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: false, openCorrection: true, hint: null });
      expect(attendanceActionsFor(row('PRESENT', IN), TODAY, TODAY, can)).toEqual({ statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: true, openCorrection: true, hint: null });
      expect(attendanceActionsFor(null, TODAY, TODAY, can)).toEqual({ statuses: ['PRESENT', 'ABSENT'], checkIn: true, checkOut: false, openCorrection: true, hint: null });
      // A past day: no "now" buttons (they use the real clock), everything else.
      expect(attendanceActionsFor(row('PRESENT'), YESTERDAY, TODAY, can)).toEqual({ statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: false, openCorrection: true, hint: null });
      expect(canOpenStaffRoute('AttendanceCorrection', can)).toBe(true);
    }
  });

  it('BR-84t: Check in now / Check out now keep the recorded note, so filling in a time never clears it (the server counts that as a correction)', () => {
    const now = new Date('2026-12-11T13:00:00.000Z');
    expect(checkInNowBody(now, 'Came by bus')).toEqual({ status: 'PRESENT', checkIn: now.toISOString(), note: 'Came by bus' });
    expect(checkInNowBody(now)).toEqual({ status: 'PRESENT', checkIn: now.toISOString() });
    expect(checkOutNowBody({ checkIn: IN, note: 'Came by bus' }, now)).toEqual({ status: 'PRESENT', checkIn: IN, checkOut: now.toISOString(), note: 'Came by bus' });
    expect(checkOutNowBody({ checkIn: IN, note: null }, now)).toEqual({ status: 'PRESENT', checkIn: IN, checkOut: now.toISOString() });
  });

  it('BR-84t: ATTENDANCE_CORRECTION_LOCKED and the read-only hint have their own English and Tamil messages', () => {
    const err = new ApiError({ type: 'about:blank', title: 'Forbidden', status: 403, code: 'ATTENDANCE_CORRECTION_LOCKED' } as Problem);
    expect(adminErrorKey(err)).toBe('admin.error.ATTENDANCE_CORRECTION_LOCKED');
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    for (const key of ['admin.error.ATTENDANCE_CORRECTION_LOCKED', 'staff.attendanceDetail.correctionLocked']) {
      expect(enMap[key], key).toBeTruthy();
      expect(taMap[key], key).toBeTruthy();
      expect(taMap[key], key).not.toBe(enMap[key]);
    }
  });
});
