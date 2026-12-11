/**
 * The Staff screen's "Active staff" tile counts every ACTIVE row of the merged
 * list (floor staff + admin accounts), not just the attendance roll-call
 * headcount (floor staff only). Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';

import type { AdminAccountListItemDto } from '../api/adminAccounts';
import { activeAccountCount } from '../screens/warehouse/staff-attendance/staffAccountsMerge';

function admin(id: string, status: AdminAccountListItemDto['status']): AdminAccountListItemDto {
  return { id, fullName: `Admin ${id}`, roleCode: 'MAIN_WH_ADMIN', email: null, roles: ['MAIN_WH_ADMIN'], status, zones: [] };
}

const ADMINS = [
  admin('a1', 'ACTIVE'),
  admin('a2', 'ACTIVE'),
  admin('a3', 'ACTIVE'),
  ...['d1', 'd2', 'd3', 'd4'].map((id) => admin(id, 'DISABLED')),
  admin('p1', 'PENDING'),
];

const base = {
  floorActive: 1 as number | undefined,
  admins: ADMINS,
  adminsEnabled: true,
  adminsLoading: false,
  adminsFailed: false,
  adminsHasMore: false,
  warehousePicked: false,
};

describe('activeAccountCount', () => {
  it('counts floor active plus ACTIVE admins only (1 + 3 active, 5 not active => 4)', () => {
    expect(activeAccountCount(base)).toBe(4);
  });

  it('drops admin rows when a warehouse was picked', () => {
    expect(activeAccountCount({ ...base, warehousePicked: true })).toBe(1);
  });

  it('is undefined while the admin source loads, after it failed, or with more pages unloaded', () => {
    expect(activeAccountCount({ ...base, adminsLoading: true })).toBeUndefined();
    expect(activeAccountCount({ ...base, adminsFailed: true })).toBeUndefined();
    expect(activeAccountCount({ ...base, adminsHasMore: true })).toBeUndefined();
  });

  it('counts floor staff only when the admin source is not enabled', () => {
    expect(activeAccountCount({ ...base, adminsEnabled: false, adminsLoading: true, adminsHasMore: true })).toBe(1);
  });

  it('is undefined when the floor count is unknown', () => {
    expect(activeAccountCount({ ...base, floorActive: undefined })).toBeUndefined();
  });
});
