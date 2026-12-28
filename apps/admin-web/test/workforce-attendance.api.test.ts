/**
 * features/workforce/workforce-attendance.api.ts: the /admin/staff-attendance requests, ported from
 * the Super Admin mobile tests/api_staffAttendance.test.ts (attendance part). The web builds each
 * request as data (method, path, query, body) and the Injectable service hands it to HttpClient, so
 * these tests pin exactly what goes on the wire: paths (with /v1), query strings and bodies, and that
 * no Idempotency-Key is sent (the spec declares none: the marks are upserts, BR-84d).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ERROR_CODES,
  MAX_BULK_ATTENDANCE,
  attendanceHistoryRequest,
  attendanceSummaryRequest,
  isFullAttendanceDto,
  isFullHistoryItem,
  isFullRollCallItem,
  listAttendanceRequest,
  markAttendanceBulkRequest,
  markAttendanceRequest,
  rollCallRequest,
  staffDetailRequest,
  type AttendanceLimitedDto,
} from '../src/app/features/workforce/workforce-attendance.api';
import { attendanceErrorMessage } from '../src/app/features/workforce/workforce-attendance.logic';
import { ATTENDANCE_STRINGS } from '../src/app/features/workforce/workforce-attendance.strings';

const WH = '11111111-1111-4111-8111-111111111111';
const STAFF = '22222222-2222-4222-8222-222222222222';

describe('attendance client (mobile api_staffAttendance)', () => {
  it('BR-84k: roll call GETs /roll-call with the date and warehouse', () => {
    const r = rollCallRequest({ date: '2026-10-14', warehouseId: WH });
    assert.equal(r.method, 'GET');
    assert.equal(r.path, '/v1/admin/staff-attendance/roll-call');
    assert.deepEqual(r.query, { date: '2026-10-14', warehouseId: WH });
  });

  it('roll call sends no blank params', () => {
    assert.deepEqual(rollCallRequest({ date: '2026-10-14' }).query, { date: '2026-10-14' });
    assert.deepEqual(rollCallRequest({}).query, {});
  });

  it('BR-84b: summary sends a month, or a from/to pair, never both', () => {
    assert.deepEqual(attendanceSummaryRequest({ staffId: STAFF, month: '2026-10', from: '2026-10-01', to: '2026-10-14' }), {
      method: 'GET',
      path: '/v1/admin/staff-attendance/summary',
      query: { staffId: STAFF, month: '2026-10' },
    });
    assert.deepEqual(attendanceSummaryRequest({ warehouseId: WH, from: '2026-10-01', to: '2026-10-14' }).query, {
      warehouseId: WH,
      from: '2026-10-01',
      to: '2026-10-14',
    });
  });

  it('BR-84l: list sends staff, warehouse, status, range, cursor and limit', () => {
    const r = listAttendanceRequest({ staffId: STAFF, warehouseId: WH, status: 'ABSENT', from: '2026-10-01', to: '2026-10-14', cursor: 'c', limit: 20 });
    assert.equal(r.method, 'GET');
    assert.equal(r.path, '/v1/admin/staff-attendance');
    assert.deepEqual(r.query, { staffId: STAFF, warehouseId: WH, status: 'ABSENT', from: '2026-10-01', to: '2026-10-14', cursor: 'c', limit: '20' });
  });

  it('BR-84e: history GETs the day history path', () => {
    const r = attendanceHistoryRequest(STAFF, '2026-10-14');
    assert.equal(r.method, 'GET');
    assert.equal(r.path, `/v1/admin/staff-attendance/staff/${STAFF}/2026-10-14/history`);
  });

  it('BR-84d: mark PUTs the upsert with no Idempotency-Key (a replay is safe by itself)', () => {
    const body = { status: 'PRESENT' as const, checkIn: '2026-10-14T03:30:00.000Z' };
    const r = markAttendanceRequest(STAFF, '2026-10-14', body);
    assert.equal(r.method, 'PUT');
    assert.equal(r.path, `/v1/admin/staff-attendance/staff/${STAFF}/2026-10-14`);
    assert.deepEqual(r.body, body);
    assert.equal('headers' in r, false);
  });

  it('BR-84j: bulk PUTs every entry for one date', () => {
    const body = { entries: [{ staffId: STAFF, status: 'LEAVE' as const }] };
    const r = markAttendanceBulkRequest('2026-10-14', body);
    assert.equal(r.method, 'PUT');
    assert.equal(r.path, '/v1/admin/staff-attendance/dates/2026-10-14');
    assert.deepEqual(r.body, body);
    assert.equal('headers' in r, false);
  });

  it('encodes path segments', () => {
    assert.equal(markAttendanceRequest('a/b', '2026-10-14', { status: 'ABSENT' }).path, '/v1/admin/staff-attendance/staff/a%2Fb/2026-10-14');
  });

  it('the correction header reads one staff record (GET /admin/warehouse-staff/{id})', () => {
    assert.deepEqual(staffDetailRequest(STAFF), { method: 'GET', path: `/v1/admin/warehouse-staff/${STAFF}`, query: {} });
  });

  it('one bulk request carries at most 200 entries (schema MAX_BULK_ENTRIES)', () => {
    assert.equal(MAX_BULK_ATTENDANCE, 200);
  });
});

describe('BR-84r: the API layer tells a limited row from a full one', () => {
  it('isFullAttendanceDto / isFullRollCallItem / isFullHistoryItem', () => {
    const limited: AttendanceLimitedDto = { staffId: STAFF, staffName: 'Ravi', designation: 'Loader', workDate: '2026-10-14', status: 'PRESENT', checkIn: null, checkOut: null, note: null };
    assert.equal(isFullAttendanceDto(limited), false);
    assert.equal(isFullRollCallItem({ staffId: STAFF, staffName: 'Ravi', designation: 'Loader', attendance: null }), false);
    assert.equal(
      isFullRollCallItem({ staffId: STAFF, staffCode: 'STF-1', staffName: 'Ravi', designation: 'Loader', warehouseId: WH, staffStatus: 'ACTIVE', attendance: null }),
      true,
    );
    assert.equal(
      isFullHistoryItem({ action: 'CREATED', fromStatus: null, fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: null, toCheckOut: null, toNote: null, createdAt: 'x' }),
      false,
    );
  });
});

describe('ERROR_CODES', () => {
  it('every documented problem code has an admin-facing string', () => {
    for (const code of ERROR_CODES) {
      const msg = attendanceErrorMessage({ problem: { code }, status: 400 });
      assert.ok(msg.length > 0, code);
    }
  });

  it('BR-84q / BR-84t: the two attendance lock codes have their own mobile messages', () => {
    assert.equal(
      attendanceErrorMessage({ problem: { code: 'ATTENDANCE_PAST_DAY_LOCKED' }, status: 403 }),
      ATTENDANCE_STRINGS['admin.error.ATTENDANCE_PAST_DAY_LOCKED'],
    );
    assert.equal(
      attendanceErrorMessage({ problem: { code: 'ATTENDANCE_CORRECTION_LOCKED' }, status: 403 }),
      ATTENDANCE_STRINGS['admin.error.ATTENDANCE_CORRECTION_LOCKED'],
    );
    assert.match(ATTENDANCE_STRINGS['admin.error.ATTENDANCE_PAST_DAY_LOCKED'], /only today's attendance/);
  });
});
