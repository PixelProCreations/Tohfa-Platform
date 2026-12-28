/**
 * Workforce & Staff host decisions, mirrored from the Super Admin mobile StaffFlow
 * (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/StaffFlow.tsx and
 * mappers.ts canOpenStaffRoute). Pure: no Angular, so `npm run test:unit` covers it.
 *
 * Mobile keeps a stack of routes; the web keeps the route in the URL (`/workforce?view=…`), so a
 * reload or a second tab opens the same screen. Each view reads its own params (an id, a date) and
 * re-reads the API instead of receiving an object as mobile's route params do.
 *
 * Gate (docs/rbac.json; display only, the server enforces every one again, CLAUDE.md 2.1):
 *   hub, list, detail                     admin.staff.list_view
 *   edit                                  admin.staff.manage
 *   attendance, attendance-detail, history admin.staff.attendance.view
 *   correction                            admin.staff.attendance.mark AND .correct (BR-84t)
 *   roles, assign-access                  role.definition.view
 *   create                                admin.staff.manage or any admin.<role>.create
 * A view the caller cannot open renders the mobile "not available" note.
 *
 * The Admin Account route of mobile StaffFlow (an admin row of the merged list) is the separate
 * /admin-accounts module on the web (features/admin-accounts), opened at that account's detail.
 */

/** The route + sidebar permission: mobile's More > "Staff & Admin Accounts" row. */
export const WORKFORCE_ROUTE_PERMISSION = 'admin.staff.list_view';

/** docs/rbac.json codes the staff & attendance screens check (mobile mappers.ts STAFF_CODES). */
export const STAFF_CODES = {
  /** Roster list and detail. SA/TOHFA all, MAIN own, SUB own (its warehouse). */
  listView: 'admin.staff.list_view',
  /** Create, edit, deactivate. SA/TOHFA all, MAIN own, SUB none. */
  manage: 'admin.staff.manage',
  /** Roll call, history, summary. SA/TOHFA all, MAIN own, SUB own. */
  attendanceView: 'admin.staff.attendance.view',
  /** Mark one or many. SA all, MAIN own, SUB own (today only), TOHFA none. */
  attendanceMark: 'admin.staff.attendance.mark',
  /** A day before today, or changing a recorded mark (BR-84q, BR-84t). SA all, MAIN own. */
  attendanceCorrect: 'admin.staff.attendance.correct',
  /** The warehouse master list (pickers and names). SUB none. */
  warehouseList: 'warehouse.all.view',
  /** Role definitions (Roles, Assign Access). SA/TOHFA all; FA, MAIN, SUB view. */
  roleView: 'role.definition.view',
  /** BR-300: in-app grant edits. SUPER_ADMIN only. */
  roleEdit: 'role.permission.edit',
} as const;

/** One create code per admin role (POST /admin/accounts; Sub via POST /admin/sub-warehouse-admins). */
export const ACCOUNT_CREATE_CODES = {
  SUPER_ADMIN: 'admin.super_admin.create',
  TOHFA_ADMIN: 'admin.tohfa_admin.create',
  FARMER_ADMIN: 'admin.farmer_admin.create',
  MAIN_WH_ADMIN: 'admin.main_wh_admin.create',
  SUB_WH_ADMIN: 'admin.sub_wh_admin.create',
} as const;

export type PermissionCheck = (code: string) => boolean;

export const WORKFORCE_VIEWS = [
  'hub',
  'list',
  'detail',
  'edit',
  'create',
  'attendance',
  'attendance-detail',
  'correction',
  'history',
  'roles',
  'assign-access',
] as const;
export type WorkforceView = (typeof WORKFORCE_VIEWS)[number];

export function parseWorkforceView(raw: string | null | undefined): WorkforceView {
  return (WORKFORCE_VIEWS as readonly string[]).includes(raw ?? '') ? (raw as WorkforceView) : 'hub';
}

/** Create account opens with anything it can create: a staff record or a login of some role. */
export function canOpenCreateStaffAccount(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage) || Object.values(ACCOUNT_CREATE_CODES).some((code) => can(code));
}

/** BR-84t: a correction changes recorded marks, so it needs `correct` on top of `mark`. */
export function canCorrectAttendance(can: PermissionCheck): boolean {
  return can(STAFF_CODES.attendanceMark) && can(STAFF_CODES.attendanceCorrect);
}

const VIEW_CODE: Readonly<Record<Exclude<WorkforceView, 'create' | 'correction'>, string>> = {
  hub: STAFF_CODES.listView,
  list: STAFF_CODES.listView,
  detail: STAFF_CODES.listView,
  edit: STAFF_CODES.manage,
  attendance: STAFF_CODES.attendanceView,
  'attendance-detail': STAFF_CODES.attendanceView,
  history: STAFF_CODES.attendanceView,
  roles: STAFF_CODES.roleView,
  'assign-access': STAFF_CODES.roleView,
};

export function canOpenWorkforceView(view: WorkforceView, can: PermissionCheck): boolean {
  if (view === 'create') return canOpenCreateStaffAccount(can);
  if (view === 'correction') return canCorrectAttendance(can);
  return can(VIEW_CODE[view]);
}

/** Params a view may carry in the URL. */
export interface WorkforceParams {
  /** Staff record id (detail, edit). */
  id?: string | undefined;
  /** Attendance: the staff member and the day (YYYY-MM-DD, Asia/Kolkata). */
  staffId?: string | undefined;
  date?: string | undefined;
  /** A display name carried so the next screen can title itself before its read returns. */
  name?: string | undefined;
  /** Attendance overview filter chip. */
  filter?: string | undefined;
  /** Assign Access: the role code. */
  role?: string | undefined;
}

/** The query params of a navigation; the hub clears `view`. Blank params are not written. */
export function workforceQueryParams(view: WorkforceView, params: WorkforceParams = {}): Record<string, string | null> {
  const out: Record<string, string | null> = { view: view === 'hub' ? null : view };
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' && value.trim() !== '') out[key] = value;
  }
  return out;
}

/** IST is a fixed +05:30 (India has no daylight saving), as mobile utils/datetime.ts. */
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's Asia/Kolkata calendar date ("YYYY-MM-DD") from the real clock. */
export function istToday(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Two-letter monogram initials for avatar chips (`Arun Kumar` -> `AK`). */
export function workforceInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  const first = parts[0];
  if (first === undefined) return 'S';
  const last = parts[parts.length - 1];
  if (parts.length === 1 || last === undefined) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}
