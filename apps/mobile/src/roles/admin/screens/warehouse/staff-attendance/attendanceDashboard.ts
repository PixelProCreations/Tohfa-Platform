/**
 * Attendance Dashboard display rules. The owner treats "On leave" as Absent,
 * so the dashboard shows and filters it as Absent and offers no On leave or
 * Not marked chip. Display only: LEAVE stays a valid stored status, and the
 * correction, detail and history screens are unchanged. Pure: no React.
 */
import type { AttendanceStatusCode } from '../../../api/attendance';
import type { AttendanceFilter } from './types';

/** The dashboard's chips. */
export const DASHBOARD_FILTERS: readonly AttendanceFilter[] = ['All', 'Present', 'Absent'];

/** Statuses a user may choose when marking or correcting: On leave is treated as Absent. */
export const SELECTABLE_ATTENDANCE_STATUSES: readonly AttendanceStatusCode[] = ['PRESENT', 'ABSENT'];

/** The status a dashboard row is shown as (label and tone): LEAVE reads as ABSENT. */
export function dashboardStatusOf(status: AttendanceStatusCode | null): AttendanceStatusCode | null {
  return status === 'LEAVE' ? 'ABSENT' : status;
}

/** Whether a row's stored status falls under a dashboard chip. */
export function matchesDashboardFilter(filter: AttendanceFilter, status: AttendanceStatusCode | null): boolean {
  if (filter === 'All') return true;
  if (filter === 'Present') return status === 'PRESENT';
  if (filter === 'Absent') return status === 'ABSENT' || status === 'LEAVE';
  if (filter === 'On Leave') return status === 'LEAVE';
  return status === null;
}
