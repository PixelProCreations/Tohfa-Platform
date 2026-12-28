/**
 * Pure decisions behind the staff views of Workforce & Staff (hub, list, detail, edit), ported
 * verbatim from the Super Admin mobile StaffFlow (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/mappers.ts staff parts, types.ts
 * StaffMember, accessMappers.ts LOGIN_ROLES / creatableLoginRoles / canCreateAdminLogin) plus the
 * web-only decisions (the scope of the signed-in role assignment, the Add Staff target).
 *
 * Every grant decision reads a docs/rbac.json code through `can(code)`; no role name is compared
 * to grant or refuse anything (root CLAUDE.md 2.1). Display only: the server enforces every one
 * again (404 outside scope, the limited shape without admin.staff.manage, BR-84r).
 *
 * No Angular import: test/workforce-staff.logic.test.ts runs it in plain Node.
 */
import { formatAdminDay } from '../approvals/approvals.logic';
import { absentTotal } from './workforce-attendance.logic';
import { formatIsoDate, parseIsoDate } from './workforce-attendance.dates';
import {
  STAFF_DESIGNATION_MAX,
  STAFF_NAME_MAX,
  STAFF_PHONE_PATTERN,
  isFullStaffDto,
  type CreateStaffBody,
  type StaffDetailDto,
  type StaffReadDto,
  type StaffStatus,
  type UpdateStaffBody,
} from './workforce-staff.api';
import { st, type StaffStringKey } from './workforce-staff.strings';
import { WORKFORCE_STRINGS } from './workforce.strings';
import { ACCOUNT_CREATE_CODES, STAFF_CODES, type PermissionCheck } from './workforce.logic';

export { absentTotal, formatIsoDate, parseIsoDate };

// ─── View model (mobile types.ts) ────────────────────────────────────────────

/**
 * One roster member, ready to render. BR-84r: id, name and designation are always present; every
 * other field is undefined when the server answered with the limited shape (a caller without
 * admin.staff.manage). Never fill them in.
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

/** The warehouse the signed-in role assignment is bound to (a Sub, an assigned Main); {} = all it may see. */
export interface WarehouseScope {
  warehouseId?: string | undefined;
  warehouseName?: string | undefined;
}

export type Tone = 'success' | 'danger' | 'warning';

// ─── Gating (display only) ───────────────────────────────────────────────────

export function canManageStaff(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage);
}

/** Deactivate is offered only for an ACTIVE member (a repeat is a server no-op anyway); an unknown status (BR-84r) never. */
export function canDeactivateStaff(can: PermissionCheck, member: Pick<StaffMember, 'status'>): boolean {
  return can(STAFF_CODES.manage) && member.status === 'ACTIVE';
}

/**
 * Roles / Assign Access shortcuts on the Staff hub are offered only to roster maintainers
 * (admin.staff.manage: SA, TOHFA, MAIN) who can read role definitions.
 */
export function staffHubShowsRoles(can: PermissionCheck): boolean {
  return can(STAFF_CODES.manage) && can(STAFF_CODES.roleView);
}

/** A scope bound to one warehouse gets no warehouse picker. */
export function isStaffWarehouseLocked(scope: Pick<WarehouseScope, 'warehouseId'>): boolean {
  return scope.warehouseId !== undefined;
}

/** The warehouse a read or write is narrowed to: the scope's own, else the one picked (undefined = all). */
export function staffWarehouseFilter(scope: Pick<WarehouseScope, 'warehouseId'>, selectedWarehouseId: string | undefined): string | undefined {
  return scope.warehouseId ?? selectedWarehouseId;
}

/**
 * Web: the scope of the active role assignment. Mobile receives `scope` from its warehouse shell;
 * the web reads it from the signed-in profile: the assignment of the active role, when it carries a
 * warehouse, confines the views to it. This picks an assignment, it grants nothing.
 */
export function staffScopeOf(
  roles: readonly { code: string; warehouseId?: string | null | undefined }[],
  activeRole: string | null | undefined,
): WarehouseScope {
  if (activeRole === null || activeRole === undefined) return {};
  const assignment = roles.find((r) => r.code === activeRole);
  const warehouseId = assignment?.warehouseId;
  return typeof warehouseId === 'string' && warehouseId !== '' ? { warehouseId } : {};
}

/** Every role a login can be created for (keys of ACCOUNT_CREATE_CODES), mobile accessMappers.ts. */
export type LoginRole = keyof typeof ACCOUNT_CREATE_CODES;
export const LOGIN_ROLES: readonly LoginRole[] = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN'];

/** Roles the viewer may create a login for (the server checks again, BR-28). */
export function creatableLoginRoles(can: PermissionCheck): LoginRole[] {
  return LOGIN_ROLES.filter((role) => can(ACCOUNT_CREATE_CODES[role]));
}

/**
 * True when the viewer may create a login through POST /admin/accounts (any of its four roles).
 * That is what the full "Create account" form adds over the plain Add Staff form.
 */
export function canCreateAdminLogin(can: PermissionCheck): boolean {
  return creatableLoginRoles(can).some((role) => role !== 'SUB_WH_ADMIN');
}

/** Mobile StaffScreen onAddStaff: Create account when a login may be created, else the Add Staff form. */
export function addStaffTarget(can: PermissionCheck): 'create' | 'edit' {
  return canCreateAdminLogin(can) ? 'create' : 'edit';
}

// ─── Labels ──────────────────────────────────────────────────────────────────

export function staffStatusLabel(status: StaffStatus): string {
  return status === 'ACTIVE' ? st('staff.status.ACTIVE') : st('staff.status.INACTIVE');
}

export function staffStatusTone(status: StaffStatus): Tone {
  return status === 'ACTIVE' ? 'success' : 'danger';
}

/** The settings-shared badge class of a tone (web only; colours come from the tokens). */
export function toneBadgeClass(tone: Tone | null): string {
  if (tone === null) return 'badge-muted';
  return tone === 'success' ? 'badge-ok' : tone === 'warning' ? 'badge-warn' : 'badge-err';
}

// ─── Mapping ─────────────────────────────────────────────────────────────────

export type WarehouseNameOf = (warehouseId: string) => string;

/**
 * Names from GET /warehouses (warehouse.all.view); a confined admin knows only its own. An unknown
 * id reads "Another warehouse", never a fixture name.
 */
export function makeWarehouseNameOf(scope: WarehouseScope, warehouses: readonly { id: string; name: string }[]): WarehouseNameOf {
  const byId = new Map(warehouses.map((w) => [w.id, w.name]));
  return (warehouseId) => {
    const known = byId.get(warehouseId);
    if (known !== undefined) return known;
    if (scope.warehouseId !== undefined && warehouseId === scope.warehouseId && scope.warehouseName) return scope.warehouseName;
    return st('staff.warehouse.other');
  };
}

/**
 * BR-84r: a limited DTO (no admin.staff.manage) maps to id, name and designation only; every other
 * field stays undefined, never '' or a placeholder.
 */
export function toStaffMember(dto: StaffReadDto, nameOf: WarehouseNameOf): StaffMember {
  if (!isFullStaffDto(dto)) return { id: dto.id, name: dto.fullName, designation: dto.designation };
  return {
    id: dto.id,
    staffCode: dto.staffCode,
    name: dto.fullName,
    designation: dto.designation,
    phone: dto.phone,
    joinedOn: dto.joinedOn,
    joinedOnText: formatIsoDate(dto.joinedOn),
    status: dto.status,
    warehouseId: dto.warehouseId,
    warehouseName: nameOf(dto.warehouseId),
    createdAtText: formatAdminDay(dto.createdAt),
    updatedAtText: dto.updatedAt === null ? null : formatAdminDay(dto.updatedAt),
  };
}

/** Today's mark per staff id from the roll call (null = not marked), for the roster badges. */
export function attendanceByStaff(dto: {
  items: readonly { staffId: string; attendance: { status: 'PRESENT' | 'ABSENT' | 'LEAVE' } | null }[];
}): ReadonlyMap<string, 'PRESENT' | 'ABSENT' | 'LEAVE' | null> {
  return new Map(dto.items.map((item) => [item.staffId, item.attendance?.status ?? null]));
}

// ─── BR-84r: what Staff Detail and the roster rows may draw ──────────────────

/** Which Staff Detail sections and lines to draw. Each needs admin.staff.manage AND its data in the response. */
export interface StaffDetailSections {
  staffCode: boolean;
  status: boolean;
  warehouse: boolean;
  joinedOn: boolean;
  phone: boolean;
  /** The "only these fields are held" note (it speaks about the bank account, so only with the full record). */
  hrNote: boolean;
  /** BR-295 personal, contact, employment, bank and emergency details. */
  profileDetails: boolean;
  /** BR-299 photo. */
  photo: boolean;
  /** BR-299 documents. */
  documents: boolean;
  /** The created / joined / updated timeline. */
  activity: boolean;
}

function isProfileRead(dto: StaffReadDto | StaffDetailDto | undefined): dto is StaffDetailDto {
  return dto !== undefined && isFullStaffDto(dto) && 'employeeId' in dto;
}

/**
 * BR-84r: the Staff Detail sections to draw for `member` and `detailDto` (undefined until loaded).
 * A Sub Warehouse Admin (no admin.staff.manage) gets none of them; with manage, each section still
 * needs its data.
 */
export function staffDetailSections(member: StaffMember, detailDto: StaffReadDto | StaffDetailDto | undefined, can: PermissionCheck): StaffDetailSections {
  const manage = can(STAFF_CODES.manage);
  const full = manage && member.staffCode !== undefined;
  const profile = manage && isProfileRead(detailDto);
  return {
    staffCode: full,
    status: manage && member.status !== undefined,
    warehouse: manage && member.warehouseName !== undefined,
    joinedOn: manage && member.joinedOnText !== undefined,
    phone: manage && member.phone !== undefined,
    hrNote: full,
    profileDetails: profile,
    photo: profile,
    documents: profile,
    activity: manage && member.createdAtText !== undefined,
  };
}

export interface StaffInfoRow {
  labelKey: StaffStringKey;
  value: string;
}

/** The Basic Information lines `sections` allows, in the screen's order. Name and designation always. */
export function staffBasicInfoRows(member: StaffMember, sections: StaffDetailSections): StaffInfoRow[] {
  const rows: StaffInfoRow[] = [{ labelKey: 'staff.field.name', value: member.name }];
  if (sections.staffCode && member.staffCode !== undefined) rows.push({ labelKey: 'staff.field.staffCode', value: member.staffCode });
  rows.push({ labelKey: 'staff.field.designation', value: member.designation });
  if (sections.status && member.status !== undefined) rows.push({ labelKey: 'staff.field.status', value: staffStatusLabel(member.status) });
  if (sections.warehouse && member.warehouseName !== undefined) rows.push({ labelKey: 'staff.field.warehouse', value: member.warehouseName });
  if (sections.joinedOn && member.joinedOnText !== undefined) rows.push({ labelKey: 'staff.field.joinedOn', value: member.joinedOnText });
  if (sections.phone && member.phone !== undefined) {
    rows.push({ labelKey: 'staff.field.phone', value: member.phone ?? WORKFORCE_STRINGS['staff.common.none'] });
  }
  return rows;
}

/** A roster row's meta line: "STF-0001 · Loader" (plus the warehouse when asked); a limited member its designation alone. */
export function staffRowMeta(member: StaffMember, withWarehouse: boolean): string {
  if (member.staffCode === undefined) return member.designation;
  if (withWarehouse && member.warehouseName !== undefined) {
    return st('staff.list.metaWithWarehouse', { code: member.staffCode, designation: member.designation, warehouse: member.warehouseName });
  }
  return st('staff.list.meta', { code: member.staffCode, designation: member.designation });
}

/** A roster row's accessible label: name and staff code, or the name alone for a limited member (BR-84r). */
export function staffRowA11yLabel(member: StaffMember): string {
  return member.staffCode === undefined ? member.name : st('staff.list.rowA11y', { name: member.name, code: member.staffCode });
}

// ─── Staff form (Add Staff / Edit Staff Profile) ─────────────────────────────

export interface StaffForm {
  fullName: string;
  designation: string;
  /** '' = none. */
  phone: string;
  /** YYYY-MM-DD. */
  joinedOn: string;
  status: StaffStatus;
}

export type StaffFormErrorKey = Extract<StaffStringKey, `staff.form.error.${string}`>;
export type FormResult<B> = { ok: true; body: B } | { ok: false; errorKey: StaffFormErrorKey };

export function emptyStaffForm(today: string): StaffForm {
  return { fullName: '', designation: '', phone: '', joinedOn: today, status: 'ACTIVE' };
}

export function staffFormOf(member: StaffMember): StaffForm {
  return {
    fullName: member.name,
    designation: member.designation,
    phone: member.phone ?? '',
    // Edit needs admin.staff.manage, whose reads are always full (BR-84r); a missing date fails checkForm, never a guess.
    joinedOn: member.joinedOn ?? '',
    status: member.status ?? 'ACTIVE',
  };
}

function checkForm(form: StaffForm): StaffFormErrorKey | null {
  const name = form.fullName.trim();
  if (name === '' || name.length > STAFF_NAME_MAX) return 'staff.form.error.name';
  const designation = form.designation.trim();
  if (designation === '' || designation.length > STAFF_DESIGNATION_MAX) return 'staff.form.error.designation';
  const phone = form.phone.trim();
  if (phone !== '' && !STAFF_PHONE_PATTERN.test(phone)) return 'staff.form.error.phone';
  if (parseIsoDate(form.joinedOn) === null) return 'staff.form.error.joinedOn';
  return null;
}

/**
 * The POST body. `warehouseId` is the one picked (or the scope's own); an unconfined caller must
 * name one or the server answers 422 (BR-83d), so the form refuses without it.
 */
export function buildCreateStaffBody(form: StaffForm, warehouseId: string | undefined): FormResult<CreateStaffBody> {
  const error = checkForm(form);
  if (error !== null) return { ok: false, errorKey: error };
  if (warehouseId === undefined) return { ok: false, errorKey: 'staff.form.error.warehouse' };
  const phone = form.phone.trim();
  return {
    ok: true,
    body: {
      fullName: form.fullName.trim(),
      designation: form.designation.trim(),
      ...(phone === '' ? {} : { phone }),
      joinedOn: form.joinedOn,
      warehouseId,
      status: form.status,
    },
  };
}

/** The PATCH body: only the fields that changed (BR-83g); a cleared phone is null. Nothing changed -> noChanges. */
export function buildUpdateStaffBody(member: StaffMember, form: StaffForm): FormResult<UpdateStaffBody> {
  const error = checkForm(form);
  if (error !== null) return { ok: false, errorKey: error };
  const body: UpdateStaffBody = {};
  const name = form.fullName.trim();
  const designation = form.designation.trim();
  const phone = form.phone.trim();
  if (name !== member.name) body.fullName = name;
  if (designation !== member.designation) body.designation = designation;
  if (phone !== (member.phone ?? '')) body.phone = phone === '' ? null : phone;
  if (form.joinedOn !== member.joinedOn) body.joinedOn = form.joinedOn;
  if (form.status !== member.status) body.status = form.status;
  if (Object.keys(body).length === 0) return { ok: false, errorKey: 'staff.form.error.noChanges' };
  return { ok: true, body };
}
