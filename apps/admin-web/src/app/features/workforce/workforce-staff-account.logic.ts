/**
 * The Create account view (mobile CreateStaffAccountScreen): its form model, the Application Role
 * options and the request it sends, plus the pure logic behind its pickers. Ported verbatim from the
 * Super Admin mobile accessMappers.ts (create-account parts) and createAccountFields.ts (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/).
 *
 * Codes (docs/rbac.json):
 *   admin.<role>.create   one per admin role; POST /v1/admin/accounts (four roles) and
 *                         POST /v1/admin/sub-warehouse-admins (SUB_WH_ADMIN)
 *   admin.staff.manage    a staff record without a login (POST /v1/admin/warehouse-staff)
 *   zone.view             the Farmer Admin zone picker (GET /v1/admin/zones)
 * Role codes below are API request values and display lookups; they never decide what the viewer
 * may do. DRIVER is listed (the design shows it) but is never selectable: the staff record has no type.
 *
 * No Angular import: the test/workforce-staff-*.test.ts suites run it in plain Node.
 */
import { ADMIN_NAME_MAX, type CreateAdminAccountBody, type CreateSubAdminBody } from '../admin-accounts/admin-accounts.api';
import { calendarMonthOf, formatIsoDate, monthOf, parseIsoDate, shiftIsoDate } from './workforce-attendance.dates';
import {
  buildStaffDetailsPayload,
  emptyStaffDetails,
  serverFieldErrors,
  validateStaffDetails,
  type FieldErrors,
  type StaffDetailsForm,
} from './workforce-staff-details.logic';
import { buildLoginDetailsPayload, emptyLoginDetails, loginServerFieldErrors, toE164, validateLoginDetails, type LoginDetailsForm } from './workforce-staff-login.logic';
import { buildStaffUploadsPayload, emptyStaffUploads, isAnyUploading, type StaffUploads } from './workforce-staff-uploads.logic';
import type { CreateStaffBody, StaffStatus } from './workforce-staff.api';
import { LOGIN_ROLES, buildCreateStaffBody, canCreateAdminLogin, creatableLoginRoles, type LoginRole, type StaffForm } from './workforce-staff.logic';
import type { StaffStringKey } from './workforce-staff.strings';
import { ACCOUNT_CREATE_CODES, STAFF_CODES, istToday, type PermissionCheck } from './workforce.logic';

export { LOGIN_ROLES, canCreateAdminLogin, creatableLoginRoles, toE164, type LoginRole };

/** The "Application Role" options of the design, in its order. */
export type ApplicationRole = LoginRole | 'WAREHOUSE_STAFF' | 'DRIVER';
export const APPLICATION_ROLES: readonly ApplicationRole[] = [...LOGIN_ROLES, 'WAREHOUSE_STAFF', 'DRIVER'];

export type AccountAccess = 'login' | 'no_login';

export const APPLICATION_ROLE_LABEL: Readonly<Record<ApplicationRole, StaffStringKey>> = {
  SUPER_ADMIN: 'staffAccess.role.SUPER_ADMIN',
  TOHFA_ADMIN: 'staffAccess.role.TOHFA_ADMIN',
  FARMER_ADMIN: 'staffAccess.role.FARMER_ADMIN',
  MAIN_WH_ADMIN: 'staffAccess.role.MAIN_WH_ADMIN',
  SUB_WH_ADMIN: 'staffAccess.role.SUB_WH_ADMIN',
  WAREHOUSE_STAFF: 'staffAccess.role.WAREHOUSE_STAFF',
  DRIVER: 'staffAccess.role.DRIVER',
};

/**
 * Whether an Application Role option can be chosen with the picked access. A login needs its create
 * code; a record without a login needs admin.staff.manage. DRIVER never.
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
  /** BR-295 details: sent only on a staff record (no login). */
  details: StaffDetailsForm;
  /** BR-297 details: sent only with an application login. */
  login: LoginDetailsForm;
  /** BR-299 photo / document uploads: sent only on a staff record (no login). */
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

/** First and last name; neither mode has a middle name (BR-295, BR-297). */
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

export type AccountRequestResult = { ok: true; body: AccountRequest } | { ok: false; errorKey: StaffStringKey; fieldErrors?: FieldErrors };

/**
 * The request the form sends. A login goes to POST /admin/accounts, or to
 * POST /admin/sub-warehouse-admins for a Sub Warehouse Admin (which needs a warehouse). A record
 * without a login goes to POST /admin/warehouse-staff through the Add Staff body builder, plus the
 * BR-295 details (validated first), the BR-298 ID proof number and the BR-299 upload ids (finished
 * uploads only; refused while one is still uploading). A login sends its BR-297 details instead.
 * FARMER_ADMIN needs its one zone (BR-112); no other role ever sends one.
 *
 * `today` is the Asia/Kolkata date a birth date may not be after.
 */
export function buildAccountRequest(form: AccountForm, warehouseId: string | undefined, today: string = istToday(new Date())): AccountRequestResult {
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
    // BR-299: never send while a file is still uploading (its id is not known yet).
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
  // Zone and warehouse first; then the login details, all at once with field errors.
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
 * Inline errors for a failed create, read with the paths of the endpoint the form sent to: a login's
 * body.email / body.altMobile are its BR-297 fields, a staff record's body.email / body.altPhone its
 * BR-295 ones.
 */
export function accountServerFieldErrors(access: AccountAccess, code: string, errors: Record<string, string[]> | undefined): FieldErrors {
  return access === 'login' ? loginServerFieldErrors(code, errors) : serverFieldErrors(code, errors);
}

// ─── Pickers (mobile createAccountFields.ts) ─────────────────────────────────

export interface OptionRow<T extends string> {
  value: T;
  label: string;
  selected: boolean;
  disabled: boolean;
}

/** The rows of a select, in the options' order. */
export function optionRows<T extends string>(
  options: readonly T[],
  selected: T | null | undefined,
  labelOf: (option: T) => string,
  enabled: (option: T) => boolean = () => true,
): OptionRow<T>[] {
  return options.map((value) => ({ value, label: labelOf(value), selected: value === selected, disabled: !enabled(value) }));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** The same month as `date`, on `day` (clamped to the month). */
function withDay(date: string, day: number): string {
  const cal = calendarMonthOf(date);
  return `${cal.year}-${pad2(cal.month)}-${pad2(Math.min(Math.max(1, day), cal.daysInMonth))}`;
}

function dayOf(date: string): number {
  return parseIsoDate(date)?.[2] ?? 1;
}

/** Where the calendar opens: the field's date, or today when it holds no valid date. */
export function pickerStartDate(value: string, today: string): string {
  return parseIsoDate(value) === null ? today : value;
}

/** The same day one month earlier (clamped to that month's length). */
export function previousMonthDate(date: string): string {
  return withDay(shiftIsoDate(withDay(date, 1), -1), dayOf(date));
}

/** The same day one month later (clamped to that month's length). */
export function nextMonthDate(date: string): string {
  return withDay(shiftIsoDate(withDay(date, calendarMonthOf(date).daysInMonth), 1), dayOf(date));
}

/** "25 Sep 2026" for the stored YYYY-MM-DD, '' when it is not a date. */
export function joiningDateText(value: string): string {
  return formatIsoDate(value);
}

function shiftYear(date: string, years: number): string {
  const parts = parseIsoDate(date);
  if (parts === null) return date;
  const firstOfMonth = `${String(parts[0] + years).padStart(4, '0')}-${pad2(parts[1])}-01`;
  return withDay(firstOfMonth, parts[2]);
}

/** The same day one year earlier (29 Feb becomes 28 Feb). */
export function previousYearDate(date: string): string {
  return shiftYear(date, -1);
}

/** The same day one year later (29 Feb becomes 28 Feb). */
export function nextYearDate(date: string): string {
  return shiftYear(date, 1);
}

/** A later month can be shown while the shown month is before the month of `max`. */
export function canGoNextMonth(date: string, max: string): boolean {
  return monthOf(date) < monthOf(max);
}

/** An earlier month can be shown while the shown month is after the month of `min`. */
export function canGoPrevMonth(date: string, min: string): boolean {
  return monthOf(date) > monthOf(min);
}

/** The last pickable day of the shown month when it is the month of `max`, else no limit. */
export function maxDayIn(date: string, max: string): number | undefined {
  return monthOf(date) === monthOf(max) ? dayOf(max) : undefined;
}

/** `date` moved inside [min, max]. */
export function clampDate(date: string, min: string, max: string): string {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}
