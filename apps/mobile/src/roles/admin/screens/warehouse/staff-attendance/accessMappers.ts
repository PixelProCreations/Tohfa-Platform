/**
 * Pure logic for the access screens of the staff module (Roles, Assign
 * Access, Create Staff Account, Attendance Correction). Kept out of the
 * screens so it can be tested in plain Node, as ./mappers.ts is.
 *
 * Codes (docs/rbac.json):
 *   role.definition.view       Roles and Assign Access read GET /roles
 *   admin.<role>.create       one per admin role; POST /admin/accounts (four roles)
 *                              and POST /admin/sub-warehouse-admins (SUB_WH_ADMIN)
 *   admin.staff.manage         a staff record without a login (POST /admin/warehouse-staff)
 *   admin.staff.attendance.mark  the correction write (PUT .../staff/{id}/{date})
 *
 * Role codes below are API request values and display lookups for role
 * definitions returned by the server; they never decide what the viewer may do.
 */
import type { AdminAccountListItemDto, AdminAccountRole, CreateAdminAccountBody } from '../../../api/adminAccounts';
import { ADMIN_NAME_MAX } from '../../../api/adminAccounts';
import type { AttendanceStatusCode, MarkAttendanceBody } from '../../../api/attendance';
import type { RoleDefinitionDto, RolePermissionGrantDto } from '../../../api/roles';
import type { CreateSubAdminBody } from '../../../api/subAdmins';
import type { CreateStaffBody, StaffStatus } from '../../../api/staff';
import type { TranslationKey } from '../../../i18n';
import { ACCOUNT_CREATE_CODES, buildCreateStaffBody, istToday, STAFF_CODES, type FormResult, type StaffForm } from './mappers';
import {
  buildStaffDetailsPayload,
  emptyStaffDetails,
  serverFieldErrors,
  validateStaffDetails,
  type FieldErrors,
  type StaffDetailsForm,
} from './staffDetailsValidation';
import {
  buildLoginDetailsPayload,
  emptyLoginDetails,
  loginServerFieldErrors,
  toE164,
  validateLoginDetails,
  type LoginDetailsForm,
} from './loginAccountDetails';
import { buildStaffUploadsPayload, emptyStaffUploads, isAnyUploading, type StaffUploads } from './staffUploads';
// Type-only: erased at runtime, so this file stays free of react-native in tests.
import type { OptionSheetRow } from './StaffParts';
import type { PermissionCheck } from './types';

export { toE164 };

/** Every role a login can be created for (keys of ACCOUNT_CREATE_CODES). */
export type LoginRole = AdminAccountRole | 'SUB_WH_ADMIN';

export const LOGIN_ROLES: readonly LoginRole[] = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN'];

/** The "Application Role" options of the design, in its order. */
export type ApplicationRole = LoginRole | 'WAREHOUSE_STAFF' | 'DRIVER';
export const APPLICATION_ROLES: readonly ApplicationRole[] = [...LOGIN_ROLES, 'WAREHOUSE_STAFF', 'DRIVER'];

export type AccountAccess = 'login' | 'no_login';

export const APPLICATION_ROLE_LABEL: Readonly<Record<ApplicationRole, TranslationKey>> = {
  SUPER_ADMIN: 'staffAccess.role.SUPER_ADMIN',
  TOHFA_ADMIN: 'staffAccess.role.TOHFA_ADMIN',
  FARMER_ADMIN: 'staffAccess.role.FARMER_ADMIN',
  MAIN_WH_ADMIN: 'staffAccess.role.MAIN_WH_ADMIN',
  SUB_WH_ADMIN: 'staffAccess.role.SUB_WH_ADMIN',
  WAREHOUSE_STAFF: 'staffAccess.role.WAREHOUSE_STAFF',
  DRIVER: 'staffAccess.role.DRIVER',
};

export function canViewRoles(can: PermissionCheck): boolean {
  return can(STAFF_CODES.roleView);
}

/** Roles the viewer may create a login for (the server checks again, BR-28). */
export function creatableLoginRoles(can: PermissionCheck): LoginRole[] {
  return LOGIN_ROLES.filter((role) => can(ACCOUNT_CREATE_CODES[role]));
}

/**
 * True when the viewer may create a login through POST /admin/accounts (any
 * of its four roles). That is what the full "Create account" form adds over
 * the plain Add Staff form, so the Add Staff action opens it only then.
 */
export function canCreateAdminLogin(can: PermissionCheck): boolean {
  return creatableLoginRoles(can).some((role) => role !== 'SUB_WH_ADMIN');
}

/**
 * Whether an Application Role option can be chosen with the picked access.
 * A login needs its create code; a record without a login needs
 * admin.staff.manage. DRIVER never: the staff record has no type.
 */
export function applicationRoleSelectable(role: ApplicationRole, access: AccountAccess, can: PermissionCheck): boolean {
  if (role === 'DRIVER') return false;
  if (role === 'WAREHOUSE_STAFF') return access === 'no_login' && can(STAFF_CODES.manage);
  return access === 'login' && can(ACCOUNT_CREATE_CODES[role]);
}

// ─── Create account form ─────────────────────────────────────────────────────

export interface AccountForm {
  firstName: string;
  lastName: string;
  /** Digits as typed; a 10-digit number gets the India prefix. */
  mobile: string;
  designation: string;
  /** YYYY-MM-DD. */
  joinedOn: string;
  status: StaffStatus;
  access: AccountAccess;
  role: ApplicationRole | null;
  /** A Farmer Admin's one zone (GET /admin/zones), sent only for that role (BR-112). */
  zoneId: string | null;
  /** BR-252 details: sent only on a staff record (no login). */
  details: StaffDetailsForm;
  /** BR-253 details: sent only with an application login. */
  login: LoginDetailsForm;
  /** BR-264 photo / document uploads: sent only on a staff record (no login). */
  uploads: StaffUploads;
}

export function emptyAccountForm(today: string): AccountForm {
  return {
    firstName: '',
    lastName: '',
    mobile: '',
    designation: '',
    joinedOn: today,
    status: 'ACTIVE',
    access: 'login',
    role: null,
    zoneId: null,
    details: emptyStaffDetails(),
    login: emptyLoginDetails(),
    uploads: emptyStaffUploads(),
  };
}

/** First and last name; neither mode has a middle name (BR-252, BR-253). */
export function fullNameOf(form: Pick<AccountForm, 'firstName' | 'lastName'>): string {
  return [form.firstName, form.lastName]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' ');
}

export type AccountRequest =
  | { kind: 'admin'; body: CreateAdminAccountBody }
  | { kind: 'subAdmin'; body: CreateSubAdminBody }
  | { kind: 'staff'; body: CreateStaffBody };

/** As FormResult, plus the per-field errors of the staff details when those are what failed. */
export type AccountRequestResult =
  | { ok: true; body: AccountRequest }
  | { ok: false; errorKey: TranslationKey; fieldErrors?: FieldErrors };

/**
 * The request the form sends. A login goes to POST /admin/accounts, or to
 * POST /admin/sub-warehouse-admins for a Sub Warehouse Admin (which needs a
 * warehouse). A record without a login goes to POST /admin/warehouse-staff
 * through the same body builder as the Add Staff form, plus the BR-252 details
 * (validated first; any invalid one stops the request with field errors), the
 * BR-263 ID proof number, and the BR-264 photo / document upload ids (only
 * finished uploads; the request is refused while one is still uploading).
 *
 * The login endpoints create no warehouse_staff record, so the BR-252 details
 * are never sent with a login (the screen hides them). A login sends instead
 * its BR-253 details (loginAccountDetails.ts): the required login email and
 * the optional alternate mobile, ID proof type, name on ID and emergency
 * number, each validated first and omitted when empty. Both modes' fullName is
 * first + last name (no middle name, BR-252 / BR-253). FARMER_ADMIN needs its one zone (BR-112), picked from
 * GET /admin/zones; no other role ever sends one.
 *
 * `today` is the Asia/Kolkata date a birth date may not be after.
 */
export function buildAccountRequest(
  form: AccountForm,
  warehouseId: string | undefined,
  today: string = istToday(new Date()),
): AccountRequestResult {
  if (form.firstName.trim() === '') return { ok: false, errorKey: 'staffAccess.create.error.firstName' };
  if (form.lastName.trim() === '') return { ok: false, errorKey: 'staffAccess.create.error.lastName' };
  const fullName = fullNameOf(form);
  if (fullName.length > ADMIN_NAME_MAX) return { ok: false, errorKey: 'staff.form.error.name' };
  if (form.role === null) return { ok: false, errorKey: 'staffAccess.create.error.role' };

  if (form.access === 'no_login') {
    if (form.role !== 'WAREHOUSE_STAFF') return { ok: false, errorKey: 'staffAccess.create.error.role' };
    const staffForm: StaffForm = {
      fullName,
      designation: form.designation,
      phone: form.mobile.replace(/[\s-]/g, ''),
      joinedOn: form.joinedOn,
      status: form.status,
    };
    const result = buildCreateStaffBody(staffForm, warehouseId);
    if (!result.ok) return result;
    const fieldErrors = validateStaffDetails(form.details, today);
    if (Object.keys(fieldErrors).length > 0) return { ok: false, errorKey: 'staffAccountCreate.error.fixFields', fieldErrors };
    // BR-264: never send while a file is still uploading (its id is not known yet).
    if (isAnyUploading(form.uploads)) return { ok: false, errorKey: 'staffAccountCreate.upload.error.pending' };
    return {
      ok: true,
      body: { kind: 'staff', body: { ...result.body, ...buildStaffDetailsPayload(form.details), ...buildStaffUploadsPayload(form.uploads) } },
    };
  }

  if (form.role === 'WAREHOUSE_STAFF' || form.role === 'DRIVER') return { ok: false, errorKey: 'staffAccess.create.error.role' };
  const mobile = toE164(form.mobile);
  if (mobile === null) return { ok: false, errorKey: 'staffAccess.create.error.mobile' };
  const role = form.role;
  const zoneId = form.zoneId ?? '';
  // Zone and warehouse first, as before BR-253; then the login details, all at once with field errors.
  if (role === 'FARMER_ADMIN' && zoneId === '') return { ok: false, errorKey: 'staffAccess.create.error.zone' };
  if (role === 'SUB_WH_ADMIN' && warehouseId === undefined) return { ok: false, errorKey: 'staff.form.error.warehouse' };
  const fieldErrors = validateLoginDetails(form.login, form.mobile);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, errorKey: 'staffAccountCreate.error.fixFields', fieldErrors };
  const details = buildLoginDetailsPayload(form.login);
  if (role === 'SUB_WH_ADMIN') {
    if (warehouseId === undefined) return { ok: false, errorKey: 'staff.form.error.warehouse' };
    return { ok: true, body: { kind: 'subAdmin', body: { fullName, mobile, warehouseId, ...details } } };
  }
  if (role === 'FARMER_ADMIN') return { ok: true, body: { kind: 'admin', body: { role, fullName, mobile, zoneId, ...details } } };
  return { ok: true, body: { kind: 'admin', body: { role, fullName, mobile, ...details } } };
}

/**
 * Inline errors for a failed create, read with the paths of the endpoint the
 * form sent to: a login's body.email / body.altMobile are its BR-253 fields,
 * a staff record's body.email / body.altPhone are its BR-252 ones.
 */
export function accountServerFieldErrors(
  access: AccountAccess,
  code: string,
  errors: Record<string, string[]> | undefined,
): FieldErrors {
  return access === 'login' ? loginServerFieldErrors(code, errors) : serverFieldErrors(code, errors);
}

// ─── Roles and module permissions ────────────────────────────────────────────

export type RoleIconKind = 'crown' | 'bank' | 'shield' | 'mainWarehouse' | 'subWarehouse' | 'farmer' | 'customer' | 'generic';

const ROLE_ICON: Readonly<Record<string, RoleIconKind>> = {
  SUPER_ADMIN: 'crown',
  TOHFA_ADMIN: 'bank',
  FARMER_ADMIN: 'shield',
  MAIN_WH_ADMIN: 'mainWarehouse',
  SUB_WH_ADMIN: 'subWarehouse',
  FARMER: 'farmer',
  CUSTOMER: 'customer',
};

/** Which design icon a role definition from the server gets (unknown codes get a plain one). */
export function roleIconKind(code: string): RoleIconKind {
  return ROLE_ICON[code] ?? 'generic';
}

/** Search over name and summary, as the design's search bar. */
export function filterRoles(roles: readonly RoleDefinitionDto[], query: string): RoleDefinitionDto[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...roles];
  return roles.filter((r) => r.name.toLowerCase().includes(q) || (r.summary ?? '').toLowerCase().includes(q));
}

export interface ModuleRow {
  /** 1-based, the table's # column. */
  index: number;
  module: string;
  grants: RolePermissionGrantDto[];
}

/**
 * The Assign Access table: one row per module any role is granted something
 * in (first-seen order over the role list), each with the selected role's
 * grants in it. A module the role holds nothing in has no grants (access off).
 */
export function accessModuleRows(roles: readonly RoleDefinitionDto[], roleCode: string | undefined): ModuleRow[] {
  const selected = roles.find((r) => r.code === roleCode);
  const byModule = new Map<string, RolePermissionGrantDto[]>();
  for (const role of roles) {
    for (const grant of role.permissions) {
      if (!byModule.has(grant.module)) byModule.set(grant.module, []);
    }
  }
  for (const grant of selected?.permissions ?? []) byModule.get(grant.module)?.push(grant);
  return [...byModule.entries()].map(([module, grants], i) => ({ index: i + 1, module, grants }));
}

// ─── Assign Access selectors ─────────────────────────────────────────────────

/**
 * The role an admin user is shown with: their highest role (`roleCode`) when
 * the server has its definition, else the highest-authority (lowest level)
 * of their other roles that has one, else none.
 */
export function roleCodeForAdminUser(
  user: Pick<AdminAccountListItemDto, 'roleCode' | 'roles'>,
  roles: readonly RoleDefinitionDto[],
): string | undefined {
  if (roles.some((r) => r.code === user.roleCode)) return user.roleCode;
  const held = roles.filter((r) => user.roles.includes(r.code)).sort((a, b) => a.level - b.level);
  return held[0]?.code;
}

/** The Assign Role select: every role definition, in the server's order. */
export function assignRoleOptions(roles: readonly RoleDefinitionDto[], selectedCode: string | undefined): OptionSheetRow[] {
  return roles.map((r) => ({ value: r.code, label: r.name, selected: r.code === selectedCode, disabled: false }));
}

export interface AssignUserOption {
  value: string;
  name: string;
  /** The role definition's name, or the raw code when the server has no definition for it. */
  roleName: string;
  selected: boolean;
}

/** The Select Admin User select: the admin directory (GET /admin/accounts). */
export function assignUserOptions(
  admins: readonly AdminAccountListItemDto[],
  roles: readonly RoleDefinitionDto[],
  selectedId: string | undefined,
): AssignUserOption[] {
  return admins.map((a) => {
    const code = roleCodeForAdminUser(a, roles);
    const roleName = roles.find((r) => r.code === code)?.name ?? a.roleCode;
    return { value: a.id, name: a.fullName, roleName, selected: a.id === selectedId };
  });
}

export type AssignPickerState = 'loading' | 'failed' | 'empty' | 'ready';

/**
 * Whether a select can open. Options already loaded stay pickable even while
 * a later page loads or a refresh fails; otherwise the select says why it is
 * closed instead of silently ignoring the tap.
 */
export function assignPickerState(input: { loading: boolean; failed: boolean; count: number }): AssignPickerState {
  if (input.count > 0) return 'ready';
  if (input.loading) return 'loading';
  if (input.failed) return 'failed';
  return 'empty';
}

export type ModuleIconKind =
  | 'grid'
  | 'users'
  | 'produce'
  | 'audit'
  | 'leaf'
  | 'rupee'
  | 'cart'
  | 'sales'
  | 'warehouse'
  | 'finance'
  | 'bell'
  | 'idCard'
  | 'gear'
  | 'generic';

const MODULE_ICON: Readonly<Record<string, ModuleIconKind>> = {
  'Farmers Management': 'users',
  'Produce Control': 'produce',
  'Audit Management': 'audit',
  'Inputs & Pest Management': 'leaf',
  'Pest Management': 'leaf',
  'Market & Pricing': 'rupee',
  'Purchase Management': 'cart',
  'Sales Management': 'sales',
  'Customers Management': 'users',
  'Inventory & Warehouse': 'warehouse',
  'Reserve & Allocation': 'warehouse',
  'Accounts & Finance': 'finance',
  'Notifications & Reports': 'bell',
  'Workforce & Staff': 'idCard',
  'Settings & Profile': 'gear',
  'Authentication & Onboarding': 'grid',
};

export function moduleIconKind(module: string): ModuleIconKind {
  return MODULE_ICON[module] ?? 'generic';
}

// ─── Attendance correction ───────────────────────────────────────────────────

const HH_MM = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
/** Asia/Kolkata, the zone attendance dates are kept in (see ./mappers.ts). */
const IST_OFFSET = '+05:30';
/** API validation limit of `note` (StaffAttendanceMark), not a business threshold. */
export const CORRECTION_NOTE_MAX = 500;

/** An "HH:MM" on an IST calendar date as an ISO instant, or null. */
export function istTimeToIso(date: string, hhmm: string): string | null {
  const match = HH_MM.exec(hhmm.trim());
  if (match === null) return null;
  const ms = Date.parse(`${date}T${match[1]}:${match[2]}:00${IST_OFFSET}`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export interface CorrectionForm {
  status: AttendanceStatusCode | null;
  /** "HH:MM", '' = none. Only on a PRESENT day. */
  checkIn: string;
  checkOut: string;
  remarks: string;
}

/**
 * The PUT body of a correction. Remarks are required by the design and are
 * the record's `note`; times are sent only for PRESENT, a check-out needs a
 * check-in and cannot precede it (the server enforces the same).
 */
export function buildCorrectionBody(date: string, form: CorrectionForm): FormResult<MarkAttendanceBody> {
  if (form.status === null) return { ok: false, errorKey: 'staffAccess.correction.error.status' };
  const note = form.remarks.trim();
  if (note === '' || note.length > CORRECTION_NOTE_MAX) return { ok: false, errorKey: 'staffAccess.correction.error.remarks' };
  if (form.status !== 'PRESENT') return { ok: true, body: { status: form.status, note } };
  const inText = form.checkIn.trim();
  const outText = form.checkOut.trim();
  const checkIn = inText === '' ? null : istTimeToIso(date, inText);
  const checkOut = outText === '' ? null : istTimeToIso(date, outText);
  if ((inText !== '' && checkIn === null) || (outText !== '' && checkOut === null)) {
    return { ok: false, errorKey: 'staffAccess.correction.error.time' };
  }
  if (checkOut !== null && (checkIn === null || Date.parse(checkOut) < Date.parse(checkIn))) {
    return { ok: false, errorKey: 'staffAccess.correction.error.checkOut' };
  }
  return {
    ok: true,
    body: { status: 'PRESENT', note, ...(checkIn === null ? {} : { checkIn }), ...(checkOut === null ? {} : { checkOut }) },
  };
}

/** "HH:MM" (IST) of an ISO instant, for prefilling a correction. */
export function isoToIstHhMm(iso: string | null): string {
  if (iso === null) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const ist = new Date(ms + (5 * 60 + 30) * 60 * 1000);
  return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
}
