import { describe, expect, it } from 'vitest';
import { saHomeKpiValues } from '../screens/dashboard/superAdminHomeFigures';
import { ADMIN_NO_VALUE } from '../utils/noValue';

const base = { farmerSummary: undefined, customerTotal: undefined, pendingListings: null } as const;

describe('Super Admin home: Staff & Admins', () => {
  it('adds the active admin accounts and the active staff roster', () => {
    expect(saHomeKpiValues({ ...base, adminTotal: 10, staffTotal: 2 }).staffAndAdmins).toBe('12');
    expect(saHomeKpiValues({ ...base, adminTotal: 0, staffTotal: 0 }).staffAndAdmins).toBe('0');
  });
  it('is the dash until BOTH are known, never half of the sum', () => {
    expect(saHomeKpiValues({ ...base }).staffAndAdmins).toBe(ADMIN_NO_VALUE);
    expect(saHomeKpiValues({ ...base, adminTotal: 10 }).staffAndAdmins).toBe(ADMIN_NO_VALUE);
    expect(saHomeKpiValues({ ...base, staffTotal: 2 }).staffAndAdmins).toBe(ADMIN_NO_VALUE);
  });
});
