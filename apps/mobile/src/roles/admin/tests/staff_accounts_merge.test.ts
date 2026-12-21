/**
 * Staff list = floor staff (GET /admin/warehouse-staff) + admin accounts
 * (GET /admin/accounts) in one list (staff-attendance/staffAccountsMerge.ts).
 *
 * Pinned here:
 *   - which source each admin login may request, from the docs/rbac.json codes
 *     (admin.staff.list_view for floor staff; admin.staff.manage AND
 *     (admin.staff.list_view OR role.definition.view) for the admin directory,
 *     BR-84), never a role name;
 *   - one row per record, tagged with its type (Floor staff / the admin role)
 *     and its status, DISABLED admins included and visibly marked;
 *   - search on name, staff code, designation and the type / role label;
 *   - the Active / Inactive filter applied to both kinds;
 *   - a stable name order whatever order the sources arrive in;
 *   - no mobile number on an admin row (the API never sends one);
 *   - honest counts (a paged source with more to load has no count);
 *   - the per-source notices and the merged view state;
 *   - the admin directory auto-fetch cap.
 *
 * Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { AdminAccountListItemDto } from '../api/adminAccounts';
import { makeCan } from '../permissions/can';
import type { StaffMember } from '../screens/warehouse/staff-attendance/types';
import {
  ADMIN_DIRECTORY_MAX_PAGES,
  ADMIN_DIRECTORY_PAGE_LIMIT,
  STAFF_ACCOUNT_TYPE_FILTERS,
  adminAutoFetchAllowed,
  mergeStaffAccounts,
  mergedViewState,
  sourceCount,
  sourceNotices,
  staffAccountSources,
  staffAccountTypeLabelKey,
  type StaffAccountRow,
} from '../screens/warehouse/staff-attendance/staffAccountsMerge';
import en from '../i18n/staffAccounts.en.json';
import ta from '../i18n/staffAccounts.ta.json';
import createEn from '../i18n/adminAccountCreate.en.json';
import accountsEn from '../i18n/adminAccounts.en.json';
import adminEn from '../i18n/en.json';

const REPO_ROOT = path.join(__dirname, '..', '..', '..', '..', '..', '..');
const rbac = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'rbac.json'), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const ADMIN_ROLES = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN'] as const;
const canOf = (role: string) => makeCan(rbac.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));

/** The test's t(): English catalogue lookups, so search runs against real labels. */
const labels: Record<string, string> = { ...adminEn, ...accountsEn, ...createEn, ...en };
const labelOf = (key: string) => labels[key] ?? key;

const WH_A = '11111111-1111-4111-8111-111111111111';
const WH_B = '22222222-2222-4222-8222-222222222222';

function staff(over: Partial<StaffMember> & Pick<StaffMember, 'id' | 'name'>): StaffMember {
  return {
    staffCode: `STF-${over.id}`,
    designation: 'Picker',
    phone: '+919811111111',
    joinedOn: '2026-01-01',
    joinedOnText: '1 Jan 2026',
    status: 'ACTIVE',
    warehouseId: WH_A,
    warehouseName: 'Ooty',
    createdAtText: '1 Jan 2026',
    updatedAtText: null,
    ...over,
  };
}

function admin(over: Partial<AdminAccountListItemDto> & Pick<AdminAccountListItemDto, 'id' | 'fullName' | 'roleCode'>): AdminAccountListItemDto {
  return { email: null, roles: [over.roleCode], status: 'ACTIVE', zones: [], ...over };
}

// The live dev directory as GET /admin/accounts returned it (server order, not by name).
const LIVE_ADMINS: AdminAccountListItemDto[] = [
  admin({ id: 'a6', fullName: 'Throwaway Live Check', roleCode: 'FARMER_ADMIN', status: 'DISABLED' }),
  admin({ id: 'a5', fullName: 'Sub Warehouse Admin (Coonoor)', roleCode: 'SUB_WH_ADMIN' }),
  admin({ id: 'a4', fullName: 'Main Warehouse Admin', roleCode: 'MAIN_WH_ADMIN' }),
  admin({ id: 'a3', fullName: 'Farmer Desk Admin', roleCode: 'FARMER_ADMIN' }),
  admin({ id: 'a2', fullName: 'Tohfa Platform Admin', roleCode: 'TOHFA_ADMIN' }),
  admin({ id: 'a1', fullName: 'Super Administrator', roleCode: 'SUPER_ADMIN' }),
];

const STAFF = [
  staff({ id: 's2', name: 'Meena', designation: 'Loader', warehouseId: WH_B, warehouseName: 'Coonoor' }),
  staff({ id: 's1', name: 'Arun', designation: 'Picker' }),
  staff({ id: 's3', name: 'Zara', designation: 'Driver', status: 'INACTIVE' }),
];

const NO_FILTERS = { q: '', status: 'All', type: 'ALL', warehouseId: undefined } as const;

const names = (rows: readonly StaffAccountRow[]) => rows.map((r) => r.name);

describe('which source each admin login requests (docs/rbac.json codes, not role names)', () => {
  it('BR-84s: floor staff needs admin.staff.list_view; the directory needs admin.staff.manage and list_view or role.definition.view', () => {
    const expected: Record<(typeof ADMIN_ROLES)[number], { staff: boolean; admins: boolean }> = {
      SUPER_ADMIN: { staff: true, admins: true },
      TOHFA_ADMIN: { staff: true, admins: true },
      FARMER_ADMIN: { staff: false, admins: false },
      MAIN_WH_ADMIN: { staff: true, admins: true },
      SUB_WH_ADMIN: { staff: true, admins: false },
    };
    for (const role of ADMIN_ROLES) expect(staffAccountSources(canOf(role)), role).toEqual(expected[role]);
  });

  it('nothing is requested without a code', () => {
    expect(staffAccountSources(makeCan([]))).toEqual({ staff: false, admins: false });
    expect(staffAccountSources(makeCan(['role.definition.view']))).toEqual({ staff: false, admins: false });
    expect(staffAccountSources(makeCan(['admin.staff.manage', 'role.definition.view']))).toEqual({ staff: false, admins: true });
  });
});

describe('mergeStaffAccounts', () => {
  it('both sources: one row per record, sorted by name, each tagged with its type', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf });
    expect(rows).toHaveLength(9);
    expect(names(rows)).toEqual([
      'Arun',
      'Farmer Desk Admin',
      'Main Warehouse Admin',
      'Meena',
      'Sub Warehouse Admin (Coonoor)',
      'Super Administrator',
      'Throwaway Live Check',
      'Tohfa Platform Admin',
      'Zara',
    ]);
    const byName = new Map(rows.map((r) => [r.name, r]));
    expect(byName.get('Arun')?.kind).toBe('staff');
    expect(labelOf(byName.get('Arun')!.typeKey)).toBe('Floor staff');
    expect(labelOf(byName.get('Super Administrator')!.typeKey)).toBe('Super Admin');
    expect(labelOf(byName.get('Tohfa Platform Admin')!.typeKey)).toBe('TOHFA Admin');
    expect(labelOf(byName.get('Farmer Desk Admin')!.typeKey)).toBe('Farmer Admin');
    expect(labelOf(byName.get('Main Warehouse Admin')!.typeKey)).toBe('Main Warehouse Admin');
    expect(labelOf(byName.get('Sub Warehouse Admin (Coonoor)')!.typeKey)).toBe('Sub Warehouse Admin');
  });

  it('the live Super Admin case: 0 floor staff + 6 admins = 6 rows, the DISABLED one included', () => {
    const rows = mergeStaffAccounts({ staff: [], admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf });
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.kind === 'admin')).toBe(true);
  });

  it('a DISABLED admin is visible, marked inactive with the Disabled label and a danger tone', () => {
    const rows = mergeStaffAccounts({ staff: [], admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf });
    const disabled = rows.find((r) => r.id === 'a6');
    expect(disabled).toBeDefined();
    expect(disabled?.active).toBe(false);
    // statusKey is nullable on the union since BR-84r (a limited floor staff row has none); an admin row always has one.
    expect(labelOf(disabled!.statusKey!)).toBe('Disabled');
    expect(disabled?.tone).toBe('danger');
    const active = rows.find((r) => r.id === 'a1');
    expect(active?.active).toBe(true);
    expect(active?.tone).toBe('success');
  });

  it('an INACTIVE floor staff member is marked inactive', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: [], filters: NO_FILTERS, labelOf });
    const zara = rows.find((r) => r.id === 's3');
    expect(zara?.active).toBe(false);
    expect(zara?.tone).toBe('danger');
    expect(labelOf(zara!.statusKey!)).toBe(labels['staffList.statusInactive']);
  });

  it('one source forbidden or failed (empty): the other is still listed', () => {
    expect(names(mergeStaffAccounts({ staff: [], admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf }))).toHaveLength(6);
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: [], filters: NO_FILTERS, labelOf }))).toEqual(['Arun', 'Meena', 'Zara']);
  });

  it('an admin row never carries a mobile number (the API sends none; nothing is invented)', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf });
    for (const row of rows.filter((r) => r.kind === 'admin')) {
      expect(row.phone).toBeNull();
      expect(JSON.stringify(row)).not.toMatch(/\+91/);
    }
    // A floor staff member keeps the phone the roster returns.
    expect(rows.find((r) => r.id === 's1')?.phone).toBe('+919811111111');
  });

  it('search matches the name, case-insensitively', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, q: '  meeNA ' }, labelOf });
    expect(names(rows)).toEqual(['Meena']);
  });

  it('search matches a designation, a staff code and an admin role label', () => {
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, q: 'loader' }, labelOf }))).toEqual(['Meena']);
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, q: 'STF-s1' }, labelOf }))).toEqual(['Arun']);
    // "Farmer Admin" is the role label of two accounts, one of them disabled; neither name holds the phrase.
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, q: 'farmer admin' }, labelOf }))).toEqual([
      'Farmer Desk Admin',
      'Throwaway Live Check',
    ]);
    // The type label of floor staff matches every floor staff row.
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, q: 'floor staff' }, labelOf }))).toEqual(['Arun', 'Meena', 'Zara']);
  });

  it('status filter: Active keeps ACTIVE staff and ACTIVE admins; Inactive keeps INACTIVE staff and DISABLED / PENDING admins', () => {
    const admins = [...LIVE_ADMINS, admin({ id: 'a7', fullName: 'New Pending', roleCode: 'MAIN_WH_ADMIN', status: 'PENDING' })];
    const active = mergeStaffAccounts({ staff: STAFF, admins, filters: { ...NO_FILTERS, status: 'ACTIVE' }, labelOf });
    expect(active.every((r) => r.active)).toBe(true);
    expect(active.map((r) => r.id).sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 's1', 's2']);
    const inactive = mergeStaffAccounts({ staff: STAFF, admins, filters: { ...NO_FILTERS, status: 'INACTIVE' }, labelOf });
    expect(inactive.map((r) => r.id).sort()).toEqual(['a6', 'a7', 's3']);
    expect(inactive.find((r) => r.id === 'a7')?.tone).toBe('warning');
  });

  it('the default filters (All) hide nothing, DISABLED included', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: NO_FILTERS, labelOf });
    expect(rows).toHaveLength(STAFF.length + LIVE_ADMINS.length);
  });

  it('type filter: Floor staff only, or one admin role only', () => {
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, type: 'FLOOR_STAFF' }, labelOf }))).toEqual(['Arun', 'Meena', 'Zara']);
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, type: 'FA' }, labelOf }))).toEqual(['Farmer Desk Admin', 'Throwaway Live Check']);
    expect(names(mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, type: 'SA' }, labelOf }))).toEqual(['Super Administrator']);
  });

  it('every type filter option has an English and a different Tamil label', () => {
    expect(STAFF_ACCOUNT_TYPE_FILTERS[0]).toBe('ALL');
    for (const option of STAFF_ACCOUNT_TYPE_FILTERS) {
      const key = staffAccountTypeLabelKey(option);
      expect(labels[key], option).toBeTruthy();
    }
  });

  it('a picked warehouse narrows floor staff and drops admin rows (an admin account has no warehouse binding)', () => {
    const rows = mergeStaffAccounts({ staff: STAFF, admins: LIVE_ADMINS, filters: { ...NO_FILTERS, warehouseId: WH_B }, labelOf });
    expect(names(rows)).toEqual(['Meena']);
  });

  it('an admin role the module has no badge for is skipped rather than mislabelled', () => {
    const rows = mergeStaffAccounts({
      staff: [],
      admins: [admin({ id: 'x', fullName: 'Odd', roleCode: 'SOMETHING_NEW' })],
      filters: NO_FILTERS,
      labelOf,
    });
    expect(rows).toEqual([]);
  });

  it('ordering is stable: any arrival order gives the same list; equal names fall back to kind then id', () => {
    const twins = [staff({ id: 's9', name: 'Kavya' }), staff({ id: 's8', name: 'kavya' })];
    const twinAdmin = admin({ id: 'a9', fullName: 'Kavya', roleCode: 'TOHFA_ADMIN' });
    const a = mergeStaffAccounts({ staff: [...STAFF, ...twins], admins: [...LIVE_ADMINS, twinAdmin], filters: NO_FILTERS, labelOf });
    const b = mergeStaffAccounts({
      staff: [...twins, ...STAFF].reverse(),
      admins: [twinAdmin, ...LIVE_ADMINS].reverse(),
      filters: NO_FILTERS,
      labelOf,
    });
    expect(a.map((r) => r.key)).toEqual(b.map((r) => r.key));
    const kavyas = a.filter((r) => r.name.toLowerCase() === 'kavya').map((r) => r.key);
    expect(kavyas).toEqual(['staff:s8', 'staff:s9', 'admin:a9']);
  });

  it('row keys are unique across the two sources even if ids collide', () => {
    const rows = mergeStaffAccounts({
      staff: [staff({ id: 'same', name: 'A' })],
      admins: [admin({ id: 'same', fullName: 'B', roleCode: 'SUPER_ADMIN' })],
      filters: NO_FILTERS,
      labelOf,
    });
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });
});

describe('counts', () => {
  it('a server total wins; a fully loaded list counts itself; a list with more pages has no honest count', () => {
    expect(sourceCount({ loaded: 6, hasMore: false, serverTotal: 6 })).toBe(6);
    expect(sourceCount({ loaded: 100, hasMore: true, serverTotal: 240 })).toBe(240);
    expect(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined })).toBe(0);
    expect(sourceCount({ loaded: 20, hasMore: true, serverTotal: undefined })).toBeUndefined();
  });

  it('a source not requested, still loading or failed has no count', () => {
    expect(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, enabled: false })).toBeUndefined();
    expect(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, isLoading: true })).toBeUndefined();
    expect(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, failed: true })).toBeUndefined();
  });
});

describe('source notices and the merged view state', () => {
  it('a forbidden source gets a not-listed notice; a failed one a could-not-load notice', () => {
    expect(sourceNotices({ staff: { enabled: false, failed: false }, admins: { enabled: true, failed: false } })).toEqual([
      { source: 'staff', reason: 'forbidden', key: 'staffAccounts.notice.staffForbidden' },
    ]);
    expect(sourceNotices({ staff: { enabled: true, failed: false }, admins: { enabled: true, failed: true } })).toEqual([
      { source: 'admins', reason: 'failed', key: 'staffAccounts.notice.adminsFailed' },
    ]);
    expect(sourceNotices({ staff: { enabled: true, failed: false }, admins: { enabled: true, failed: false } })).toEqual([]);
  });

  it('every notice key exists in English and in a different Tamil string', () => {
    const all = sourceNotices({ staff: { enabled: false, failed: false }, admins: { enabled: false, failed: false } }).concat(
      sourceNotices({ staff: { enabled: true, failed: true }, admins: { enabled: true, failed: true } }),
    );
    expect(all).toHaveLength(4);
    for (const n of all) {
      expect((en as Record<string, string>)[n.key], n.key).toBeTruthy();
      expect((ta as Record<string, string>)[n.key], n.key).toBeTruthy();
      expect((ta as Record<string, string>)[n.key]).not.toBe((en as Record<string, string>)[n.key]);
    }
  });

  it('view state: denied with no source, ready with rows, loading while a source loads, error only when every requested source failed', () => {
    const ok = { enabled: true, isLoading: false, failed: false };
    expect(mergedViewState({ rowCount: 0, staff: { ...ok, enabled: false }, admins: { ...ok, enabled: false } })).toBe('denied');
    expect(mergedViewState({ rowCount: 3, staff: { ...ok, isLoading: true }, admins: ok })).toBe('ready');
    expect(mergedViewState({ rowCount: 0, staff: { ...ok, isLoading: true }, admins: ok })).toBe('loading');
    expect(mergedViewState({ rowCount: 0, staff: { ...ok, failed: true }, admins: { ...ok, failed: true } })).toBe('error');
    expect(mergedViewState({ rowCount: 0, staff: { ...ok, failed: true }, admins: ok })).toBe('empty');
    expect(mergedViewState({ rowCount: 0, staff: { ...ok, enabled: false }, admins: { ...ok, failed: true } })).toBe('error');
    expect(mergedViewState({ rowCount: 0, staff: ok, admins: ok })).toBe('empty');
  });
});

describe('admin directory auto-fetch', () => {
  it('keeps fetching while the server has more, up to the page cap', () => {
    expect(ADMIN_DIRECTORY_PAGE_LIMIT).toBeLessThanOrEqual(100);
    expect(adminAutoFetchAllowed({ loaded: 6, hasMore: false })).toBe(false);
    expect(adminAutoFetchAllowed({ loaded: ADMIN_DIRECTORY_PAGE_LIMIT, hasMore: true })).toBe(true);
    expect(adminAutoFetchAllowed({ loaded: ADMIN_DIRECTORY_PAGE_LIMIT * ADMIN_DIRECTORY_MAX_PAGES, hasMore: true })).toBe(false);
  });
});

describe('catalogue', () => {
  it('every staffAccounts key has a Tamil string that differs from the English', () => {
    for (const [key, value] of Object.entries(en)) {
      const tamil = (ta as Record<string, string>)[key];
      expect(tamil, key).toBeTruthy();
      expect(tamil, key).not.toBe(value);
    }
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
  });
});
