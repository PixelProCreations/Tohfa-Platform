/**
 * Attendance Dashboard display rules: "On leave" is shown as Absent and the
 * dashboard offers only All / Present / Absent chips. Display only: stored
 * LEAVE stays valid in data. Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';

import {
  DASHBOARD_FILTERS,
  dashboardStatusOf,
  matchesDashboardFilter,
  SELECTABLE_ATTENDANCE_STATUSES,
} from '../screens/warehouse/staff-attendance/attendanceDashboard';

describe('dashboardStatusOf', () => {
  it('maps LEAVE to ABSENT', () => {
    expect(dashboardStatusOf('LEAVE')).toBe('ABSENT');
  });
  it('leaves PRESENT, ABSENT and not-marked alone', () => {
    expect(dashboardStatusOf('PRESENT')).toBe('PRESENT');
    expect(dashboardStatusOf('ABSENT')).toBe('ABSENT');
    expect(dashboardStatusOf(null)).toBeNull();
  });
});

describe('dashboard filters', () => {
  it('offers only All, Present and Absent', () => {
    expect(DASHBOARD_FILTERS).toEqual(['All', 'Present', 'Absent']);
  });
  it('Absent matches stored ABSENT and LEAVE, not PRESENT or unmarked', () => {
    expect(matchesDashboardFilter('Absent', 'ABSENT')).toBe(true);
    expect(matchesDashboardFilter('Absent', 'LEAVE')).toBe(true);
    expect(matchesDashboardFilter('Absent', 'PRESENT')).toBe(false);
    expect(matchesDashboardFilter('Absent', null)).toBe(false);
  });
  it('Present matches only PRESENT; All matches everything', () => {
    expect(matchesDashboardFilter('Present', 'PRESENT')).toBe(true);
    expect(matchesDashboardFilter('Present', 'LEAVE')).toBe(false);
    expect(matchesDashboardFilter('All', null)).toBe(true);
  });
});

describe('selectable attendance statuses', () => {
  it('offers exactly PRESENT and ABSENT when marking or correcting', () => {
    expect(SELECTABLE_ATTENDANCE_STATUSES).toEqual(['PRESENT', 'ABSENT']);
    expect(SELECTABLE_ATTENDANCE_STATUSES).not.toContain('LEAVE');
  });
  it('a stored LEAVE displays as ABSENT, which is selectable', () => {
    const shown = dashboardStatusOf('LEAVE');
    expect(shown).toBe('ABSENT');
    expect(SELECTABLE_ATTENDANCE_STATUSES).toContain(shown);
  });
});
