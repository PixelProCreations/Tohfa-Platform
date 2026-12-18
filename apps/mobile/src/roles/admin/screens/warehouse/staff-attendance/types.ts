/**
 * Shared types for the warehouse staff & attendance screens (design module M14),
 * backed by /admin/warehouse-staff and /admin/staff-attendance (BR-83, BR-84).
 *
 * One set of screens serves every warehouse admin. The role difference is
 * carried by `scope` (warehouseId undefined = all warehouses, the Main view)
 * and `can` (a docs/rbac.json code check that only decides what to render; the
 * server enforces every action again, CLAUDE.md 2.1).
 *
 * Permissions (docs/rbac.json, owner decision 2026-10-11):
 *   - admin.staff.list_view       roster list and detail   (SA/TOHFA all, MAIN own, SUB own)
 *   - admin.staff.manage          create, edit, deactivate (SA/TOHFA all, MAIN own, SUB none)
 *   - admin.staff.attendance.view roll call, history, summary (SA/TOHFA all, MAIN own, SUB own)
 *   - admin.staff.attendance.mark mark one / bulk          (SA all, MAIN own, SUB own today only, TOHFA none)
 *   - admin.staff.attendance.correct a day before today (SA all, MAIN own; TOHFA, SUB none; BR-84)
 * A Sub Warehouse Admin holds list_view, attendance.view and attendance.mark at
 * `own` (BR-84) but not manage, so the server answers it with the limited
 * shapes (BR-84r: name, designation and attendance only). The view models below
 * therefore leave every other field optional: undefined means "the response did
 * not carry it", never a value to draw.
 *
 * The staff record has no type (driver / warehouse staff), email, vehicle or
 * delivery figures, so none of those exist here; `designation` is the free-text
 * role the server stores.
 */
import type { AttendanceStatusCode } from '../../../api/attendance';
import type { StaffStatus } from '../../../api/staff';
import type { AdminAccountData } from '../../dashboard/CreateAdminAccountScreen';

export type {
  PermissionCheck,
  WarehouseNavigate,
  WarehouseScope,
  WarehouseScreenBaseProps,
  WarehouseTab,
} from '../finance-expenses/types';
export type { AttendanceStatusCode, StaffStatus };

/**
 * One roster member, ready to render. BR-84r: id, name and designation are
 * always present; every other field is undefined when the server answered with
 * the limited shape (a caller without admin.staff.manage). Never fill them in.
 */
export interface StaffMember {
  id: string;
  /** STF-nnnn. */
  staffCode?: string | undefined;
  name: string;
  designation: string;
  /** null: the full record has no phone; undefined: not in the response. */
  phone?: string | null | undefined;
  /** YYYY-MM-DD, for the edit form. */
  joinedOn?: string | undefined;
  /** "12 Aug 2026". */
  joinedOnText?: string | undefined;
  status?: StaffStatus | undefined;
  warehouseId?: string | undefined;
  warehouseName?: string | undefined;
  createdAtText?: string | undefined;
  updatedAtText?: string | null | undefined;
}

/** Filter chips of the Attendance overview. 'NotMarked' is the roll call's null mark. */
export type AttendanceFilter = 'All' | 'Present' | 'Absent' | 'On Leave' | 'Not Marked';

/** One roll-call row: an active staff member and their mark for the day (null = not marked). */
export interface RollCallRow {
  staffId: string;
  /** BR-84r: undefined in a limited roll call (no admin.staff.manage). */
  staffCode?: string | undefined;
  name: string;
  designation: string;
  warehouseId?: string | undefined;
  warehouseName?: string | undefined;
  status: AttendanceStatusCode | null;
  /** ISO instants, kept for a correction that must not drop them. */
  checkIn: string | null;
  checkOut: string | null;
  checkInText: string | null;
  checkOutText: string | null;
  note: string | null;
}

/** What Attendance Detail needs: whose day, which day, and the name to show while loading. */
export interface AttendanceRecordRef {
  staffId: string;
  /** YYYY-MM-DD (Asia/Kolkata). */
  date: string;
  name?: string | undefined;
  designation?: string | undefined;
}

/** One attendance row of the history list. */
export interface AttendanceHistoryEntry {
  /** The server's row id, or `${staffId}:${date}` for a limited row (BR-84r); a React key. */
  id: string;
  staffId: string;
  /** YYYY-MM-DD. */
  date: string;
  /** "25 Sep 2026", the group header. */
  dateText: string;
  name: string;
  designation: string;
  status: AttendanceStatusCode;
  timeRange: string | null;
}

/** One staff member's counts over the history range (GET /summary byStaff). */
export interface StaffAttendanceSummaryRow {
  staffId: string;
  name: string;
  designation: string;
  present: number;
  absent: number;
  leave: number;
  marked: number;
}

/** One change of a day's attendance (GET .../history). */
export interface AttendanceChange {
  /** The server's change id, or a key from its position, action and time for a limited change (BR-84r). */
  id: string;
  action: 'CREATED' | 'UPDATED';
  fromStatus: AttendanceStatusCode | null;
  toStatus: AttendanceStatusCode;
  whenText: string;
}

/** Screens of the staff & attendance flow (old App.tsx keys without the 'SubWarehouse' prefix). */
export type StaffRoute =
  | 'Staff'
  | 'StaffList'
  | 'StaffDetail'
  | 'EditStaffProfile'
  | 'Attendance'
  | 'AttendanceDetail'
  | 'AttendanceHistory'
  | 'AttendanceCorrection'
  | 'Roles'
  | 'AssignAccess'
  | 'CreateStaffAccount'
  /** An admin account row of the merged Staff list: the Admin Accounts module's detail, mounted here. */
  | 'AdminAccount';

export interface StaffRouteParams {
  /** Staff Detail / Edit: the member tapped (Edit without one is "Add staff"). */
  staff?: StaffMember | undefined;
  /** Attendance Detail: whose day. */
  record?: AttendanceRecordRef | undefined;
  /** Attendance opened on a filter chip (the old Today's Attendance key opens 'All'). */
  attendanceFilter?: AttendanceFilter | undefined;
  /** Attendance History narrowed to one staff member (from Staff Detail). */
  historyStaffId?: string | undefined;
  historyStaffName?: string | undefined;
  /** Assign Access opened on a role (a role code from GET /roles). */
  roleCode?: string | undefined;
  /** Admin Account: the admin row tapped in the merged Staff list. */
  admin?: AdminAccountData | undefined;
}
