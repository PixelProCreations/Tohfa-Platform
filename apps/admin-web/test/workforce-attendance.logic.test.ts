/**
 * features/workforce/workforce-attendance.logic.ts + .dates.ts: the pure attendance decisions of the
 * Super Admin mobile StaffFlow, ported from the mobile tests (origin/Dev apps/mobile/src/roles/admin/
 * tests/): attendance_dashboard_display, staff_absent_total, mappers_staffAttendance (attendance and
 * date parts), attendance_history_m14_05 (pure parts), staff_sub_warehouse_br84 (attendance parts),
 * staff_sub_limited_view (attendance parts) and staffAccess_mappers (correction body).
 * Grants come from the real docs/rbac.json.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { AttendanceHistoryDto, AttendanceLimitedDto, AttendanceSummaryDto, RollCallDto } from '../src/app/features/workforce/workforce-attendance.api';
import {
  calendarMonthOf,
  clampToToday,
  formatIsoDate,
  historyRangeDates,
  historySelectionDates,
  isoToIstHhMm,
  istTimeToIso,
  parseIsoDate,
  shiftIsoDate,
  withRangeEdge,
} from '../src/app/features/workforce/workforce-attendance.dates';
import {
  DASHBOARD_FILTERS,
  SELECTABLE_ATTENDANCE_STATUSES,
  absentTotal,
  attendanceActionsFor,
  attendanceEarliestEditableDate,
  attendanceChangeTitle,
  buildCorrectionBody,
  bulkPresentChunks,
  canCorrectAttendance,
  canCorrectPastAttendance,
  canMarkAttendance,
  canMarkAttendanceOn,
  checkInNowBody,
  checkOutNowBody,
  dashboardStatusOf,
  filterRollCall,
  groupHistoryByDate,
  historyEntryRecord,
  makeWarehouseNameOf,
  markStatusBody,
  matchesDashboardFilter,
  monthSheetTitle,
  monthSummaryParams,
  toAttendanceChanges,
  toHistoryEntry,
  toMonthTotals,
  toRollCallRows,
  toSummaryRows,
  type AttendanceHistoryEntry,
  type RollCallRow,
} from '../src/app/features/workforce/workforce-attendance.logic';
import { ATTENDANCE_STRINGS } from '../src/app/features/workforce/workforce-attendance.strings';
import { STAFF_CODES, istToday } from '../src/app/features/workforce/workforce.logic';

const rbac = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'rbac.json'), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const canFor = (role: string) => {
  const codes = new Set(rbac.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));
  return (code: string) => codes.has(code);
};
const subCan = canFor('SUB_WH_ADMIN');
const mainCan = canFor('MAIN_WH_ADMIN');
const superCan = canFor('SUPER_ADMIN');
const tohfaCan = canFor('TOHFA_ADMIN');
const only = (...codes: string[]) => (code: string) => codes.includes(code);

const WH_A = '11111111-1111-4111-8111-111111111111';
const WH_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-10-14T20:00:00.000Z'); // 15 Oct 2026, 01:30 IST
const nameOf = makeWarehouseNameOf([{ id: WH_A, name: 'Coonoor' }]);

function row(staffId: string, status: RollCallRow['status'], checkIn: string | null = null): RollCallRow {
  return {
    staffId,
    staffCode: `STF-${staffId}`,
    name: `Person ${staffId}`,
    designation: 'Loader',
    warehouseId: WH_A,
    warehouseName: 'Coonoor',
    status,
    checkIn,
    checkOut: null,
    checkInText: null,
    checkOutText: null,
    note: null,
  };
}

describe('attendance dashboard display (mobile attendance_dashboard_display)', () => {
  it('maps LEAVE to ABSENT and leaves the rest alone', () => {
    assert.equal(dashboardStatusOf('LEAVE'), 'ABSENT');
    assert.equal(dashboardStatusOf('PRESENT'), 'PRESENT');
    assert.equal(dashboardStatusOf('ABSENT'), 'ABSENT');
    assert.equal(dashboardStatusOf(null), null);
  });
  it('offers only All, Present and Absent chips', () => {
    assert.deepEqual(DASHBOARD_FILTERS, ['All', 'Present', 'Absent']);
  });
  it('Absent matches stored ABSENT and LEAVE, not PRESENT or unmarked; Present only PRESENT; All everything', () => {
    assert.equal(matchesDashboardFilter('Absent', 'ABSENT'), true);
    assert.equal(matchesDashboardFilter('Absent', 'LEAVE'), true);
    assert.equal(matchesDashboardFilter('Absent', 'PRESENT'), false);
    assert.equal(matchesDashboardFilter('Absent', null), false);
    assert.equal(matchesDashboardFilter('Present', 'PRESENT'), true);
    assert.equal(matchesDashboardFilter('Present', 'LEAVE'), false);
    assert.equal(matchesDashboardFilter('All', null), true);
  });
  it('offers exactly PRESENT and ABSENT when marking or correcting', () => {
    assert.deepEqual(SELECTABLE_ATTENDANCE_STATUSES, ['PRESENT', 'ABSENT']);
    assert.ok(SELECTABLE_ATTENDANCE_STATUSES.includes(dashboardStatusOf('LEAVE')!));
  });
});

describe('absentTotal (mobile staff_absent_total)', () => {
  it('adds absent and leave; undefined when either is unknown', () => {
    assert.equal(absentTotal({ absent: 2, leave: 3 }), 5);
    assert.equal(absentTotal({ absent: 0, leave: 0 }), 0);
    assert.equal(absentTotal({ absent: undefined, leave: 3 }), undefined);
    assert.equal(absentTotal({ absent: 2, leave: undefined }), undefined);
    assert.equal(absentTotal(undefined), undefined);
  });
});

describe('permission gating (docs/rbac.json grants)', () => {
  it('every code the attendance screens check exists in docs/rbac.json', () => {
    for (const code of [STAFF_CODES.attendanceView, STAFF_CODES.attendanceMark, STAFF_CODES.attendanceCorrect, STAFF_CODES.warehouseList]) {
      assert.ok(rbac.permissions.some((p) => p.code === code), code);
    }
  });

  it('BR-83k: Tohfa Admin reads attendance but cannot mark it; Main can', () => {
    assert.equal(canMarkAttendance(tohfaCan), false);
    assert.equal(canMarkAttendance(mainCan), true);
  });

  it('BR-84q: a Sub Warehouse Admin marks today only: a past day is locked, a future day is never markable', () => {
    const TODAY = '2026-12-11';
    assert.equal(canCorrectPastAttendance(subCan), false);
    assert.equal(canMarkAttendanceOn(TODAY, TODAY, subCan), true);
    assert.equal(canMarkAttendanceOn('2026-12-10', TODAY, subCan), false);
    assert.equal(canMarkAttendanceOn('2026-12-12', TODAY, subCan), false);
    assert.equal(attendanceEarliestEditableDate(TODAY, subCan), TODAY);
    for (const can of [mainCan, superCan]) {
      assert.equal(canCorrectPastAttendance(can), true);
      assert.equal(canMarkAttendanceOn('2026-12-10', TODAY, can), true);
      assert.equal(canMarkAttendanceOn('2026-12-12', TODAY, can), false);
      assert.equal(attendanceEarliestEditableDate(TODAY, can), undefined);
    }
    assert.equal(canMarkAttendanceOn(TODAY, TODAY, tohfaCan), false);
    assert.equal(canMarkAttendanceOn('2026-12-10', TODAY, only(STAFF_CODES.attendanceCorrect)), false);
  });

  it('BR-84t: canCorrectAttendance needs mark AND correct', () => {
    assert.equal(canCorrectAttendance(subCan), false);
    assert.equal(canCorrectAttendance(tohfaCan), false);
    assert.equal(canCorrectAttendance(only(STAFF_CODES.attendanceCorrect)), false);
    assert.equal(canCorrectAttendance(mainCan), true);
    assert.equal(canCorrectAttendance(superCan), true);
  });
});

describe('BR-84t attendanceActionsFor (mobile staff_sub_warehouse_br84)', () => {
  const TODAY = '2026-12-11';
  const YESTERDAY = '2026-12-10';
  const IN = '2026-12-11T03:30:00.000Z';
  const OUT = '2026-12-11T12:30:00.000Z';
  const r = (status: 'PRESENT' | 'ABSENT' | 'LEAVE', checkIn: string | null = null, checkOut: string | null = null) => ({ status, checkIn, checkOut });

  it('a Sub on an unmarked day today gets the first mark and Check in now, no correction', () => {
    assert.deepEqual(attendanceActionsFor(null, TODAY, TODAY, subCan), { statuses: ['PRESENT', 'ABSENT'], checkIn: true, checkOut: false, openCorrection: false, hint: null });
  });

  it('a Sub on a marked record gets only the missing time and the read-only hint', () => {
    assert.deepEqual(attendanceActionsFor(r('PRESENT'), TODAY, TODAY, subCan), { statuses: [], checkIn: true, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    assert.deepEqual(attendanceActionsFor(r('PRESENT', IN), TODAY, TODAY, subCan), { statuses: [], checkIn: false, checkOut: true, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    for (const done of [r('PRESENT', IN, OUT), r('ABSENT'), r('LEAVE')]) {
      assert.deepEqual(attendanceActionsFor(done, TODAY, TODAY, subCan), { statuses: [], checkIn: false, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.correctionLocked' });
    }
  });

  it('a past day stays locked for a Sub; Tohfa sees view-only', () => {
    assert.deepEqual(attendanceActionsFor(r('PRESENT'), YESTERDAY, TODAY, subCan), { statuses: [], checkIn: false, checkOut: false, openCorrection: false, hint: 'staff.attendanceDetail.pastDayLocked' });
    assert.equal(attendanceActionsFor(null, TODAY, TODAY, tohfaCan).hint, 'staff.attendanceDetail.viewOnly');
    assert.deepEqual(attendanceActionsFor(null, TODAY, TODAY, tohfaCan).statuses, []);
  });

  it('Main and Super keep every action, today and past days', () => {
    for (const can of [mainCan, superCan]) {
      assert.deepEqual(attendanceActionsFor(r('ABSENT'), TODAY, TODAY, can), { statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: false, openCorrection: true, hint: null });
      assert.deepEqual(attendanceActionsFor(r('PRESENT', IN), TODAY, TODAY, can), { statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: true, openCorrection: true, hint: null });
      assert.deepEqual(attendanceActionsFor(null, TODAY, TODAY, can), { statuses: ['PRESENT', 'ABSENT'], checkIn: true, checkOut: false, openCorrection: true, hint: null });
      assert.deepEqual(attendanceActionsFor(r('PRESENT'), YESTERDAY, TODAY, can), { statuses: ['PRESENT', 'ABSENT'], checkIn: false, checkOut: false, openCorrection: true, hint: null });
    }
  });

  it('every hint key has a string', () => {
    for (const key of ['staff.attendanceDetail.correctionLocked', 'staff.attendanceDetail.pastDayLocked', 'staff.attendanceDetail.viewOnly'] as const) {
      assert.ok(ATTENDANCE_STRINGS[key].length > 0);
    }
  });
});

describe('Asia/Kolkata dates (mobile mappers_staffAttendance)', () => {
  it('BR-84f: today is the IST calendar date of the real instant', () => {
    assert.equal(istToday(NOW), '2026-10-15');
    assert.equal(istToday(new Date('2026-10-14T18:29:00.000Z')), '2026-10-14');
  });
  it('BR-84f: a day after today is clamped to today', () => {
    assert.equal(clampToToday('2026-10-16', '2026-10-15'), '2026-10-15');
    assert.equal(clampToToday('2026-10-01', '2026-10-15'), '2026-10-01');
  });
  it('shifts across month and year ends and rejects impossible dates', () => {
    assert.equal(shiftIsoDate('2026-03-01', -1), '2026-02-28');
    assert.equal(shiftIsoDate('2026-12-31', 1), '2027-01-01');
    assert.equal(parseIsoDate('2026-02-30'), null);
  });
  it('the history ranges end today', () => {
    assert.deepEqual(historyRangeDates('Today', '2026-10-15'), { from: '2026-10-15', to: '2026-10-15' });
    assert.deepEqual(historyRangeDates('7 Days', '2026-10-15'), { from: '2026-10-09', to: '2026-10-15' });
    assert.deepEqual(historyRangeDates('30 Days', '2026-10-15'), { from: '2026-09-16', to: '2026-10-15' });
    assert.deepEqual(historyRangeDates('This Month', '2026-10-15'), { from: '2026-10-01', to: '2026-10-15' });
  });
  it('builds the month from the date', () => {
    const cal = calendarMonthOf('2026-02-10');
    assert.equal(cal.daysInMonth, 28);
    assert.equal(cal.firstWeekday, 0);
    assert.equal(cal.label, 'Feb 2026');
    assert.equal(formatIsoDate('2026-10-15'), '15 Oct 2026');
  });
});

describe('mapping (mobile mappers_staffAttendance + staff_sub_limited_view)', () => {
  it('an unknown warehouse is "Another warehouse"', () => {
    assert.equal(nameOf(WH_B), 'Another warehouse');
    assert.equal(nameOf(WH_A), 'Coonoor');
  });

  it('BR-84k: the roll call keeps a null mark as "not marked" and filters by chip and search', () => {
    const dto: RollCallDto = {
      date: '2026-10-15',
      items: [
        { staffId: 'a', staffCode: 'STF-1', staffName: 'Asha', designation: 'Loader', warehouseId: WH_A, staffStatus: 'ACTIVE', attendance: null },
        {
          staffId: 'b',
          staffCode: 'STF-2',
          staffName: 'Bala',
          designation: 'Driver',
          warehouseId: WH_A,
          staffStatus: 'ACTIVE',
          attendance: { id: 'x', status: 'PRESENT', checkIn: '2026-10-15T03:30:00.000Z', checkOut: null, note: null },
        },
      ],
      summary: { present: 1, absent: 0, leave: 0, notMarked: 1, total: 2 },
    };
    const rows = toRollCallRows(dto, nameOf, NOW);
    assert.deepEqual(rows.map((r) => r.status), [null, 'PRESENT']);
    assert.match(rows[1]?.checkInText ?? '', /09:00 AM/);
    assert.equal(rows[0]?.warehouseName, 'Coonoor');
    assert.deepEqual(filterRollCall(rows, 'Not Marked', '').map((r) => r.staffId), ['a']);
    assert.deepEqual(filterRollCall(rows, 'All', 'driver').map((r) => r.staffId), ['b']);
    assert.deepEqual(filterRollCall(rows, 'All', 'stf-1').map((r) => r.staffId), ['a']);
  });

  it('BR-84r: a limited roll call maps with no staff code or warehouse, and search does not crash', () => {
    const limited: RollCallDto = {
      date: '2026-10-14',
      items: [
        { staffId: 'a', staffName: 'Arun', designation: 'Picker', attendance: { status: 'PRESENT', checkIn: '2026-10-14T03:30:00.000Z', checkOut: null, note: null } },
        { staffId: 'b', staffName: 'Bala', designation: 'Loader', attendance: null },
      ],
      summary: { present: 1, absent: 0, leave: 0, notMarked: 1, total: 2 },
    };
    const rows = toRollCallRows(limited, nameOf, NOW);
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.equal(r.staffCode, undefined);
      assert.equal(r.warehouseId, undefined);
      assert.equal(r.warehouseName, undefined);
    }
    assert.equal(rows[0]?.checkIn, '2026-10-14T03:30:00.000Z');
    assert.equal(rows[1]?.status, null);
    assert.deepEqual(filterRollCall(rows, 'All', 'loader').map((r) => r.staffId), ['b']);
    assert.deepEqual(filterRollCall(rows, 'All', 'arun').map((r) => r.staffId), ['a']);
    assert.deepEqual(filterRollCall(rows, 'All', 'STF'), []);
  });

  it('BR-84h: summary rows carry the server counts as they are (full and limited)', () => {
    const dto: AttendanceSummaryDto = {
      from: '2026-10-01',
      to: '2026-10-15',
      totals: { present: 3, absent: 1, leave: 1, marked: 5 },
      byStaff: [
        { staffId: 'a', staffCode: 'STF-1', staffName: 'Asha', designation: 'Loader', warehouseId: WH_A, present: 3, absent: 1, leave: 1, marked: 5 },
        { staffId: 'b', staffName: 'Arun', designation: 'Picker', present: 3, absent: 1, leave: 0, marked: 4 },
      ],
    };
    assert.deepEqual(toSummaryRows(dto), [
      { staffId: 'a', name: 'Asha', designation: 'Loader', present: 3, absent: 1, leave: 1, marked: 5 },
      { staffId: 'b', name: 'Arun', designation: 'Picker', present: 3, absent: 1, leave: 0, marked: 4 },
    ]);
  });

  it('BR-84l: history rows group by day in server order', () => {
    const base = { staffId: 'a', staffCode: 'STF-1', staffName: 'Asha', designation: 'Loader', warehouseId: WH_A, checkIn: null, checkOut: null, note: null, markedBy: 'u', createdAt: '2026-10-15T00:00:00.000Z', updatedAt: null };
    const entries = [
      toHistoryEntry({ ...base, id: '1', workDate: '2026-10-15', status: 'PRESENT' }, NOW),
      toHistoryEntry({ ...base, id: '2', workDate: '2026-10-15', status: 'ABSENT' }, NOW),
      toHistoryEntry({ ...base, id: '3', workDate: '2026-10-14', status: 'LEAVE' }, NOW),
    ];
    assert.deepEqual(groupHistoryByDate(entries).map((g) => [g.date, g.entries.length]), [
      ['2026-10-15', 2],
      ['2026-10-14', 1],
    ]);
    assert.equal(entries[0]?.id, '1');
    assert.equal(entries[0]?.dateText, '15 Oct 2026');
  });

  it('BR-84r: a limited attendance row gets a stable key from staff and day', () => {
    const a: AttendanceLimitedDto = { staffId: 'a', staffName: 'Arun', designation: 'Picker', workDate: '2026-10-14', status: 'ABSENT', checkIn: null, checkOut: null, note: null };
    const ea = toHistoryEntry(a, NOW);
    assert.equal(ea.id, 'a:2026-10-14');
    assert.notEqual(toHistoryEntry({ ...a, workDate: '2026-10-13' }, NOW).id, ea.id);
    assert.equal(ea.name, 'Arun');
  });

  it('history entry time range: "from — to" or "In time"', () => {
    const a: AttendanceLimitedDto = { staffId: 'a', staffName: 'A', designation: 'P', workDate: '2026-10-15', status: 'PRESENT', checkIn: '2026-10-15T03:30:00.000Z', checkOut: '2026-10-15T12:30:00.000Z', note: null };
    assert.equal(toHistoryEntry(a, NOW).timeRange, 'Today · 09:00 AM — Today · 06:00 PM');
    assert.equal(toHistoryEntry({ ...a, checkOut: null }, NOW).timeRange, 'In Today · 09:00 AM');
    assert.equal(toHistoryEntry({ ...a, checkIn: null, checkOut: null }, NOW).timeRange, null);
  });

  it('BR-84r: limited history changes get distinct, defined keys, and read as titles', () => {
    const dto: AttendanceHistoryDto = {
      items: [
        { action: 'CREATED', fromStatus: null, fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: null, toCheckOut: null, toNote: null, createdAt: '2026-10-14T04:00:00.000Z' },
        { action: 'UPDATED', fromStatus: 'PRESENT', fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: '2026-10-14T04:00:00.000Z', toCheckOut: null, toNote: null, createdAt: '2026-10-14T04:00:00.000Z' },
        { id: 'h3', changedBy: 'u', action: 'UPDATED', fromStatus: 'PRESENT', fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'ABSENT', toCheckIn: null, toCheckOut: null, toNote: null, createdAt: '2026-10-14T05:00:00.000Z' },
      ],
    };
    const changes = toAttendanceChanges(dto, NOW);
    assert.equal(new Set(changes.map((c) => c.id)).size, 3);
    assert.equal(changes[2]?.id, 'h3');
    assert.deepEqual(changes.map(attendanceChangeTitle), ['Marked Present', 'Present, times updated', 'Present → Absent']);
  });
});

describe('attendance bodies (mobile mappers_staffAttendance + br84)', () => {
  it('BR-84a: times are sent only for a PRESENT day', () => {
    const present = row('a', 'PRESENT', '2026-10-15T03:30:00.000Z');
    assert.deepEqual(markStatusBody('ABSENT', present), { status: 'ABSENT' });
    assert.deepEqual(markStatusBody('PRESENT', present), { status: 'PRESENT', checkIn: '2026-10-15T03:30:00.000Z' });
    assert.deepEqual(markStatusBody('LEAVE', null), { status: 'LEAVE' });
  });

  it('BR-84a / BR-84t: check-in now uses the real instant; check-out keeps the check-in and the note', () => {
    const at = new Date('2026-10-15T12:00:00.000Z');
    assert.deepEqual(checkInNowBody(at), { status: 'PRESENT', checkIn: '2026-10-15T12:00:00.000Z' });
    assert.deepEqual(checkInNowBody(at, 'Came by bus'), { status: 'PRESENT', checkIn: '2026-10-15T12:00:00.000Z', note: 'Came by bus' });
    assert.equal(checkOutNowBody({ checkIn: null }, at), null);
    assert.equal(checkOutNowBody({ checkIn: '2026-10-15T13:00:00.000Z' }, at), null);
    assert.deepEqual(checkOutNowBody({ checkIn: '2026-10-15T03:30:00.000Z', note: 'x' }, at), {
      status: 'PRESENT',
      checkIn: '2026-10-15T03:30:00.000Z',
      checkOut: '2026-10-15T12:00:00.000Z',
      note: 'x',
    });
  });

  it('BR-84j: bulk marks only the unmarked, at most 200 per request, each staff once', () => {
    const rows = [row('marked', 'ABSENT'), ...Array.from({ length: 201 }, (_, i) => row(`s${i}`, null))];
    const chunks = bulkPresentChunks(rows);
    assert.deepEqual(chunks.map((c) => c.length), [200, 1]);
    const ids = chunks.flat().map((e) => e.staffId);
    assert.ok(!ids.includes('marked'));
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(chunks.flat().every((e) => e.status === 'PRESENT'));
    assert.deepEqual(bulkPresentChunks([row('x', 'LEAVE')]), []);
  });
});

describe('BR-84 attendance correction body (mobile staffAccess_mappers)', () => {
  it('converts an IST HH:MM to an instant and back', () => {
    assert.equal(istTimeToIso('2026-11-04', '09:15'), '2026-11-04T03:45:00.000Z');
    assert.equal(isoToIstHhMm('2026-11-04T03:45:00.000Z'), '09:15');
    assert.equal(istTimeToIso('2026-11-04', '9.15'), null);
    assert.equal(isoToIstHhMm(null), '');
  });

  it('needs a status and remarks; remarks become the note', () => {
    assert.equal(buildCorrectionBody('2026-11-04', { status: null, checkIn: '', checkOut: '', remarks: 'x' }).ok, false);
    assert.equal(buildCorrectionBody('2026-11-04', { status: 'ABSENT', checkIn: '', checkOut: '', remarks: ' ' }).ok, false);
    assert.equal(buildCorrectionBody('2026-11-04', { status: 'ABSENT', checkIn: '', checkOut: '', remarks: 'x'.repeat(501) }).ok, false);
    assert.deepEqual(buildCorrectionBody('2026-11-04', { status: 'ABSENT', checkIn: '09:00', checkOut: '', remarks: 'Sick' }), { ok: true, body: { status: 'ABSENT', note: 'Sick' } });
  });

  it('sends times only for Present, and a check-out needs an earlier check-in', () => {
    assert.deepEqual(buildCorrectionBody('2026-11-04', { status: 'PRESENT', checkIn: '09:15', checkOut: '18:05', remarks: 'Missed punch' }), {
      ok: true,
      body: { status: 'PRESENT', note: 'Missed punch', checkIn: '2026-11-04T03:45:00.000Z', checkOut: '2026-11-04T12:35:00.000Z' },
    });
    assert.deepEqual(buildCorrectionBody('2026-11-04', { status: 'PRESENT', checkIn: '', checkOut: '18:05', remarks: 'x' }), { ok: false, errorKey: 'staffAccess.correction.error.checkOut' });
    assert.equal(buildCorrectionBody('2026-11-04', { status: 'PRESENT', checkIn: '18:00', checkOut: '09:00', remarks: 'x' }).ok, false);
    assert.deepEqual(buildCorrectionBody('2026-11-04', { status: 'PRESENT', checkIn: '9am', checkOut: '', remarks: 'x' }), { ok: false, errorKey: 'staffAccess.correction.error.time' });
  });
});

describe('Attendance History M14-05 (mobile attendance_history_m14_05)', () => {
  const STAFF = '44444444-4444-4444-8444-444444444444';
  const TODAY = '2026-09-25';
  const entry: AttendanceHistoryEntry = { id: 'att-1', staffId: STAFF, date: '2026-09-24', dateText: '24 Sep 2026', name: 'Arun Kumar', designation: 'Driver', status: 'PRESENT', timeRange: null };

  it('BR-84: a By Date row opens that member\'s day', () => {
    assert.deepEqual(historyEntryRecord(entry), { staffId: STAFF, date: '2026-09-24', name: 'Arun Kumar', designation: 'Driver' });
  });

  it('a preset is computed from today; Custom is the picked range as is', () => {
    assert.deepEqual(historySelectionDates('7 Days', { from: '2026-09-01', to: '2026-09-02' }, TODAY), { from: '2026-09-19', to: TODAY });
    assert.deepEqual(historySelectionDates('Custom', { from: '2026-08-01', to: '2026-08-31' }, TODAY), { from: '2026-08-01', to: '2026-08-31' });
  });

  it('withRangeEdge keeps from <= to (BR-84b) and clamps to today (BR-84f)', () => {
    const range = { from: '2026-09-01', to: '2026-09-25' };
    assert.deepEqual(withRangeEdge(range, 'from', '2026-08-15', TODAY), { from: '2026-08-15', to: '2026-09-25' });
    assert.deepEqual(withRangeEdge(range, 'to', '2026-09-10', TODAY), { from: '2026-09-01', to: '2026-09-10' });
    assert.deepEqual(withRangeEdge({ from: '2026-09-01', to: '2026-09-10' }, 'from', '2026-09-20', TODAY), { from: '2026-09-20', to: '2026-09-20' });
    assert.deepEqual(withRangeEdge(range, 'to', '2026-08-20', TODAY), { from: '2026-08-20', to: '2026-08-20' });
    assert.deepEqual(withRangeEdge(range, 'to', '2026-10-03', TODAY), { from: '2026-09-01', to: TODAY });
    assert.deepEqual(withRangeEdge(range, 'from', '2026-10-03', TODAY), { from: TODAY, to: TODAY });
  });

  it('BR-84b / BR-84h: the month sheet asks for one month of one member and shows exact counts', () => {
    assert.deepEqual(monthSummaryParams(STAFF, '2026-09-25'), { staffId: STAFF, month: '2026-09' });
    assert.deepEqual(toMonthTotals({ present: 22, absent: 2, leave: 1, marked: 25 }), { present: 22, absent: 2, leave: 1 });
    assert.equal(toMonthTotals(undefined), undefined);
    assert.equal(monthSheetTitle('2026-09-25', 'Arun Kumar'), 'Sep 2026 — Arun Kumar');
  });
});
