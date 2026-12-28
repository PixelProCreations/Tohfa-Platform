/**
 * Web-only decisions of the attendance views (features/workforce/workforce-attendance.logic.ts):
 * reading the URL params a view opens with, the status label / badge mapping, where a roll-call row's
 * status button leads (mobile StaffFlow passes role so a Super Admin goes straight to Correction),
 * and the gating of mark / correct / past days the views draw from.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ATTENDANCE_FILTERS,
  attendanceFilterLabel,
  attendanceStatusBadge,
  attendanceStatusLabel,
  bulkPresentChunks,
  canMarkAttendanceOn,
  parseAttendanceQuery,
  rollCallRowTarget,
  scopeDateLabel,
  type RollCallRow,
} from '../src/app/features/workforce/workforce-attendance.logic';
import { STAFF_CODES, canOpenWorkforceView } from '../src/app/features/workforce/workforce.logic';

const only = (...codes: string[]) => (code: string) => codes.includes(code);
const TODAY = '2026-12-24';

function query(params: Record<string, string>) {
  return (key: string) => params[key] ?? null;
}

describe('URL params of the attendance views', () => {
  it('reads staffId, date, name and filter', () => {
    assert.deepEqual(parseAttendanceQuery(query({ staffId: 's1', date: '2026-12-20', name: 'Asha', filter: 'Absent' }), TODAY), {
      staffId: 's1',
      date: '2026-12-20',
      name: 'Asha',
      filter: 'Absent',
    });
  });

  it('a missing or blank staffId is undefined (the view shows "No attendance selected")', () => {
    assert.equal(parseAttendanceQuery(query({ staffId: '  ' }), TODAY).staffId, undefined);
    assert.equal(parseAttendanceQuery(query({}), TODAY).staffId, undefined);
  });

  it('an impossible or malformed date is undefined; a future date is clamped to today (BR-84f)', () => {
    assert.equal(parseAttendanceQuery(query({ date: '2026-02-30' }), TODAY).date, undefined);
    assert.equal(parseAttendanceQuery(query({ date: '24-12-2026' }), TODAY).date, undefined);
    assert.equal(parseAttendanceQuery(query({ date: '2027-01-02' }), TODAY).date, TODAY);
  });

  it('an unknown filter falls back to All; only the dashboard chips are accepted', () => {
    assert.equal(parseAttendanceQuery(query({ filter: 'On Leave' }), TODAY).filter, 'All');
    assert.equal(parseAttendanceQuery(query({ filter: 'bogus' }), TODAY).filter, 'All');
    assert.equal(parseAttendanceQuery(query({}), TODAY).filter, 'All');
    assert.equal(parseAttendanceQuery(query({ filter: 'Present' }), TODAY).filter, 'Present');
  });
});

describe('status mapping (mobile labels; PRESENT / ABSENT / LEAVE + null)', () => {
  it('labels', () => {
    assert.equal(attendanceStatusLabel('PRESENT'), 'Present');
    assert.equal(attendanceStatusLabel('ABSENT'), 'Absent');
    assert.equal(attendanceStatusLabel('LEAVE'), 'On Leave');
    assert.equal(attendanceStatusLabel(null), 'Not Marked');
  });

  it('badge classes follow mobile tones (success / danger / warning / info)', () => {
    assert.equal(attendanceStatusBadge('PRESENT'), 'badge-ok');
    assert.equal(attendanceStatusBadge('ABSENT'), 'badge-err');
    assert.equal(attendanceStatusBadge('LEAVE'), 'badge-warn');
    assert.equal(attendanceStatusBadge(null), 'badge-info');
  });

  it('filter chip labels', () => {
    assert.deepEqual(ATTENDANCE_FILTERS.map(attendanceFilterLabel), ['All', 'Present', 'Absent', 'On Leave', 'Not Marked']);
  });

  it('the date label drops an unknown scope instead of a leading separator', () => {
    assert.equal(scopeDateLabel('All Warehouses', '2026-12-24'), 'All Warehouses · 24 Dec 2026');
    assert.equal(scopeDateLabel('', '2026-12-24'), '24 Dec 2026');
  });
});

describe('roll-call row status button (mobile AttendanceScreen handleRowUpdate)', () => {
  const full = only(STAFF_CODES.attendanceView, STAFF_CODES.attendanceMark, STAFF_CODES.attendanceCorrect);
  it('Super Admin goes straight to Attendance Correction', () => {
    assert.equal(rollCallRowTarget(true, full), 'correction');
  });
  it('everyone else opens Attendance Detail', () => {
    assert.equal(rollCallRowTarget(false, full), 'attendance-detail');
  });
  it('never to a Correction the caller could not open (BR-84t)', () => {
    assert.equal(rollCallRowTarget(true, only(STAFF_CODES.attendanceView, STAFF_CODES.attendanceMark)), 'attendance-detail');
  });
});

describe('gating the views draw from', () => {
  it('correction view needs mark AND correct; detail and history need view', () => {
    assert.equal(canOpenWorkforceView('correction', only(STAFF_CODES.attendanceMark)), false);
    assert.equal(canOpenWorkforceView('correction', only(STAFF_CODES.attendanceMark, STAFF_CODES.attendanceCorrect)), true);
    assert.equal(canOpenWorkforceView('attendance-detail', only(STAFF_CODES.attendanceView)), true);
    assert.equal(canOpenWorkforceView('history', only()), false);
  });

  it('bulk "Mark unmarked as Present" is offered on a past day only with correct (BR-84q)', () => {
    const markOnly = only(STAFF_CODES.attendanceMark);
    const both = only(STAFF_CODES.attendanceMark, STAFF_CODES.attendanceCorrect);
    assert.equal(canMarkAttendanceOn('2026-12-23', TODAY, markOnly), false);
    assert.equal(canMarkAttendanceOn(TODAY, TODAY, markOnly), true);
    assert.equal(canMarkAttendanceOn('2026-12-23', TODAY, both), true);
    assert.equal(canMarkAttendanceOn('2026-12-25', TODAY, both), false);
  });
});

describe('bulk chunking for a large roll call', () => {
  const r = (i: number, status: RollCallRow['status']): RollCallRow => ({
    staffId: `s${i}`,
    name: `S${i}`,
    designation: 'Loader',
    status,
    checkIn: null,
    checkOut: null,
    checkInText: null,
    checkOutText: null,
    note: null,
  });

  it('450 unmarked rows go out as 200 + 200 + 50, in roll-call order, none dropped', () => {
    const rows = Array.from({ length: 450 }, (_, i) => r(i, null));
    const chunks = bulkPresentChunks(rows);
    assert.deepEqual(chunks.map((c) => c.length), [200, 200, 50]);
    assert.deepEqual(chunks.flat().map((e) => e.staffId), rows.map((x) => x.staffId));
  });

  it('exactly 200 is one request; none unmarked is no request', () => {
    assert.equal(bulkPresentChunks(Array.from({ length: 200 }, (_, i) => r(i, null))).length, 1);
    assert.deepEqual(bulkPresentChunks([r(1, 'PRESENT'), r(2, 'ABSENT')]), []);
  });
});
