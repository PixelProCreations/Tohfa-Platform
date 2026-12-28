/**
 * Workforce & Staff host decisions (features/workforce/workforce.logic.ts), mirrored from the Super
 * Admin mobile StaffFlow (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/
 * StaffFlow.tsx + mappers.ts canOpenStaffRoute): which URL view opens, which docs/rbac.json code each
 * view needs, and the query params a navigation writes. The route itself is guarded by
 * admin.staff.list_view, as the mobile "Staff & Admin Accounts" More-menu row is.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCOUNT_CREATE_CODES,
  STAFF_CODES,
  WORKFORCE_ROUTE_PERMISSION,
  WORKFORCE_VIEWS,
  canOpenWorkforceView,
  istToday,
  parseWorkforceView,
  workforceQueryParams,
} from '../src/app/features/workforce/workforce.logic';

const grants = (...codes: string[]) => (code: string) => codes.includes(code);

describe('workforce route + views', () => {
  it('the route and nav are gated on admin.staff.list_view (mobile More > Staff & Admin Accounts), not a wallet code', () => {
    assert.equal(WORKFORCE_ROUTE_PERMISSION, 'admin.staff.list_view');
    assert.equal(STAFF_CODES.listView, 'admin.staff.list_view');
  });

  it('every mobile StaffFlow route has a web view', () => {
    assert.deepEqual([...WORKFORCE_VIEWS].sort(), [
      'assign-access',
      'attendance',
      'attendance-detail',
      'correction',
      'create',
      'detail',
      'edit',
      'history',
      'hub',
      'list',
      'roles',
    ]);
  });

  it('parses the view param; anything unknown is the hub', () => {
    assert.equal(parseWorkforceView('list'), 'list');
    assert.equal(parseWorkforceView('attendance-detail'), 'attendance-detail');
    assert.equal(parseWorkforceView(undefined), 'hub');
    assert.equal(parseWorkforceView(null), 'hub');
    assert.equal(parseWorkforceView('staff_list'), 'hub');
    assert.equal(parseWorkforceView('driver'), 'hub');
  });
});

describe('canOpenWorkforceView (mobile canOpenStaffRoute)', () => {
  it('roster views need list_view; edit needs manage', () => {
    const can = grants(STAFF_CODES.listView);
    assert.equal(canOpenWorkforceView('hub', can), true);
    assert.equal(canOpenWorkforceView('list', can), true);
    assert.equal(canOpenWorkforceView('detail', can), true);
    assert.equal(canOpenWorkforceView('edit', can), false);
    assert.equal(canOpenWorkforceView('edit', grants(STAFF_CODES.listView, STAFF_CODES.manage)), true);
  });

  it('attendance views need attendance.view; correction needs mark AND correct (BR-84t)', () => {
    const view = grants(STAFF_CODES.attendanceView);
    assert.equal(canOpenWorkforceView('attendance', view), true);
    assert.equal(canOpenWorkforceView('attendance-detail', view), true);
    assert.equal(canOpenWorkforceView('history', view), true);
    assert.equal(canOpenWorkforceView('correction', grants(STAFF_CODES.attendanceMark)), false);
    assert.equal(canOpenWorkforceView('correction', grants(STAFF_CODES.attendanceMark, STAFF_CODES.attendanceCorrect)), true);
  });

  it('roles and assign access need role.definition.view', () => {
    assert.equal(canOpenWorkforceView('roles', grants(STAFF_CODES.listView)), false);
    assert.equal(canOpenWorkforceView('roles', grants(STAFF_CODES.roleView)), true);
    assert.equal(canOpenWorkforceView('assign-access', grants(STAFF_CODES.roleView)), true);
  });

  it('create opens with admin.staff.manage or any admin.<role>.create', () => {
    assert.equal(canOpenWorkforceView('create', grants(STAFF_CODES.listView)), false);
    assert.equal(canOpenWorkforceView('create', grants(STAFF_CODES.manage)), true);
    for (const code of Object.values(ACCOUNT_CREATE_CODES)) {
      assert.equal(canOpenWorkforceView('create', grants(code)), true, code);
    }
  });

  it('the five create codes are the rbac.json codes', () => {
    assert.deepEqual(ACCOUNT_CREATE_CODES, {
      SUPER_ADMIN: 'admin.super_admin.create',
      TOHFA_ADMIN: 'admin.tohfa_admin.create',
      FARMER_ADMIN: 'admin.farmer_admin.create',
      MAIN_WH_ADMIN: 'admin.main_wh_admin.create',
      SUB_WH_ADMIN: 'admin.sub_wh_admin.create',
    });
  });
});

describe('workforceQueryParams', () => {
  it('writes the view and only the params that are set', () => {
    assert.deepEqual(workforceQueryParams('hub'), { view: null });
    assert.deepEqual(workforceQueryParams('detail', { id: 's-1' }), { view: 'detail', id: 's-1' });
    assert.deepEqual(workforceQueryParams('attendance-detail', { staffId: 's-1', date: '2026-12-01', name: undefined }), {
      view: 'attendance-detail',
      staffId: 's-1',
      date: '2026-12-01',
    });
  });

  it('drops blank params', () => {
    assert.deepEqual(workforceQueryParams('history', { staffId: '', name: '  ' }), { view: 'history' });
  });
});

describe('istToday', () => {
  it('is the Asia/Kolkata calendar date (+05:30, no DST)', () => {
    assert.equal(istToday(new Date('2026-12-24T18:29:59Z')), '2026-12-24');
    assert.equal(istToday(new Date('2026-12-24T18:30:00Z')), '2026-12-25');
  });
});
