/**
 * Admin account creation and disabling (docs/openapi.yaml, BR-28, BR-110, BR-112, BR-35):
 *   POST /admin/accounts              x-permission-any-of: admin.super_admin.create, admin.tohfa_admin.create,
 *                          admin.farmer_admin.create, admin.main_wh_admin.create, admin.sub_wh_admin.create
 *   POST /admin/accounts/{id}/disable x-permission: admin.account.disable (BR-110)
 *
 *   GET  /admin/accounts              x-permission-any-of: admin.staff.list_view, role.definition.view
 *   GET  /admin/accounts/{id}         x-permission-any-of: admin.staff.list_view, role.definition.view
 *   PUT  /admin/accounts/{id}/zones   x-permission: admin.farmer_admin.assign_zones (BR-113)
 *
 * The list is a cursor-paged directory of live admin accounts. A list row has
 * NO mobile (the server never sends it) and no warehouse binding: only the
 * role codes and the Farmer Admin zone bindings.
 *
 * Disable: body is optional (`reason`, 1-500 chars). 403 for your own account
 * or an account not strictly below your highest role (LOWER_ROLES_ONLY), 404
 * for an unknown / non-admin id, 409 for the last ACTIVE Super Admin. Already
 * DISABLED is a 200 no-op, so a replay is safe and no Idempotency-Key is sent.
 * There is no route to re-enable an account.
 *
 * The code that applies is the one for the requested `role`; a caller without
 * it is 403 (and one DENIED audit row is written). SUB_WH_ADMIN is refused
 * here with 422: a Sub Warehouse Admin is created by POST
 * /admin/sub-warehouse-admins (api/subAdmins.ts). FARMER_ADMIN needs exactly
 * one `zoneId`; every other role must not send one.
 *
 * The body is strict: role, fullName, mobile (E.164), zoneId, plus the
 * optional login details of BR-253: email (login email, server trims and
 * lower-cases), altMobile (E.164, never equal to mobile), idProofType,
 * idProofNumber (needs idProofType; the server checks its shape for the type,
 * keeps only the last 4 characters and discards the rest, so the full number
 * is never returned) and emergencyContactPhone (E.164). There is no password,
 * status or admin code: the account starts ACTIVE with no password (set through
 * forgot-password) and the code is generated. A blank optional string is 422,
 * so an empty field is omitted, never sent as ''. A taken mobile is 409
 * CONFLICT (body.mobile), a taken email 409 ADMIN_EMAIL_TAKEN (body.email).
 * The write moves no money, so no Idempotency-Key is declared or sent.
 *
 * No UI imports, so any admin area can reuse it.
 */
import type { ErrorCode, GenericProblemCode } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPost, adminPut } from './http';

/** docs/openapi.yaml `AdminAccountCreate.role` minus SUB_WH_ADMIN (refused by this endpoint). */
export const ADMIN_ACCOUNT_ROLES = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN'] as const;
export type AdminAccountRole = (typeof ADMIN_ACCOUNT_ROLES)[number];

/** docs/openapi.yaml ID proof types a login account may record (BR-253; the same list as a staff record). */
export const ADMIN_ID_PROOF_TYPES = ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT'] as const;
export type AdminIdProofType = (typeof ADMIN_ID_PROOF_TYPES)[number];

/**
 * BR-253: the ID proof number formats the server accepts, per type, checked
 * AFTER normaliseIdProofNumber. Must match the server's validation exactly.
 */
export const ADMIN_ID_PROOF_NUMBER_PATTERNS: Readonly<Record<AdminIdProofType, RegExp>> = {
  AADHAAR: /^[2-9][0-9]{11}$/,
  PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
  DRIVING_LICENSE: /^[A-Z0-9]{10,20}$/,
  VOTER_ID: /^[A-Z]{3}[0-9]{7}$/,
  PASSPORT: /^[A-Z][0-9]{7}$/,
};

/** Input length cap for a typed ID number (room for spaces and hyphens); not a business threshold. */
export const ADMIN_ID_PROOF_NUMBER_INPUT_MAX = 24;

/** The server's normalisation of an ID number: spaces and hyphens removed, upper-cased. */
export function normaliseIdProofNumber(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

/** Shape of the stored tail the server returns (`idProofNumberLast4`). */
export const ADMIN_ID_PROOF_LAST4_PATTERN = /^[A-Z0-9]{4}$/;

/**
 * BR-253: the optional login details both login create bodies accept. Each key
 * is sent only when it has a value. idProofNumber is the full normalised
 * number; the server stores only its last 4 characters.
 */
export interface AdminLoginDetailsBody {
  /** <= 254 chars, a valid address; the server trims and lower-cases it. 409 ADMIN_EMAIL_TAKEN when in use. */
  email?: string;
  /** E.164; 422 at body.altMobile when equal to `mobile`. */
  altMobile?: string;
  idProofType?: AdminIdProofType;
  /**
   * Normalised (normaliseIdProofNumber) and matching ADMIN_ID_PROOF_NUMBER_PATTERNS
   * for idProofType; 422 at body.idProofType without one, at body.idProofNumber
   * for a wrong shape.
   */
  idProofNumber?: string;
  /** E.164. */
  emergencyContactPhone?: string;
}

/** The order the optional login detail keys are copied in (only keys with a value). */
export const ADMIN_LOGIN_DETAIL_KEYS = ['email', 'altMobile', 'idProofType', 'idProofNumber', 'emergencyContactPhone'] as const satisfies readonly (keyof AdminLoginDetailsBody)[];

/** Copies the login detail keys that are present onto `payload` (never undefined or ''). */
export function copyLoginDetails(source: AdminLoginDetailsBody, payload: AdminLoginDetailsBody): void {
  for (const key of ADMIN_LOGIN_DETAIL_KEYS) {
    const value = source[key];
    if (value !== undefined && value !== '') (payload as Record<string, string>)[key] = value;
  }
}

/**
 * The login details as stored, on a created account and the detail read (each
 * null when not given). Only the last 4 characters of the ID number are ever
 * returned; the full number is not stored.
 */
export interface AdminLoginDetailsDto {
  email: string | null;
  altMobile: string | null;
  idProofType: AdminIdProofType | null;
  /** Exactly 4 characters [A-Z0-9] (ADMIN_ID_PROOF_LAST4_PATTERN), or null. */
  idProofNumberLast4: string | null;
  emergencyContactPhone: string | null;
}

/** docs/openapi.yaml `AdminAccountCreate`. */
export interface CreateAdminAccountBody extends AdminLoginDetailsBody {
  role: AdminAccountRole;
  /** 1-120 chars. */
  fullName: string;
  /** E.164, e.g. +919876500001. */
  mobile: string;
  /** Required for FARMER_ADMIN, refused for every other role. */
  zoneId?: string;
}

/** docs/openapi.yaml `AdminAccountCreated`. Never carries the mobile or a credential. */
export interface AdminAccountCreatedDto extends Partial<AdminLoginDetailsDto> {
  userId: string;
  adminCode: string;
  fullName: string;
  role: AdminAccountRole;
  status: 'ACTIVE';
  zoneIds: string[];
  assignedAt: string;
}

/** Must match `AdminAccountCreate.mobile`. */
export const ADMIN_MOBILE_PATTERN = /^\+[1-9][0-9]{7,14}$/;
/** API validation limit, not a business threshold. */
export const ADMIN_NAME_MAX = 120;
/** API validation limits of the BR-253 login details, not business thresholds. */
export const ADMIN_EMAIL_MAX = 254;

/** 409 code of a login email already used by another account (BR-253). */
export const ADMIN_EMAIL_TAKEN = 'ADMIN_EMAIL_TAKEN';

/** 401, 403, 409 (mobile taken: CONFLICT; email taken: ADMIN_EMAIL_TAKEN), 422, 500. */
export const ERROR_CODES: readonly (GenericProblemCode | ErrorCode | typeof ADMIN_EMAIL_TAKEN)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CONFLICT',
  ADMIN_EMAIL_TAKEN,
  'VALIDATION_FAILED',
  'INTERNAL',
];

/** Only the documented fields are sent; zoneId and each login detail only when given. */
export function createAdminAccount(body: CreateAdminAccountBody, signal?: AbortSignal): Promise<AdminAccountCreatedDto> {
  const payload: CreateAdminAccountBody = { role: body.role, fullName: body.fullName, mobile: body.mobile };
  if (body.zoneId !== undefined) payload.zoneId = body.zoneId;
  copyLoginDetails(body, payload);
  return adminPost<AdminAccountCreatedDto>('/admin/accounts', payload, { signal });
}

/** docs/openapi.yaml `AdminAccountStatus`. Never carries the mobile, email or password hash. */
export interface AdminAccountStatusDto {
  id: string;
  fullName: string;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  roles: string[];
  disabledAt: string | null;
  disabledBy: string | null;
  disabledReason: string | null;
}

/** docs/openapi.yaml `DisableAdminAccountRequest`: `reason` is optional, 1-500 chars. */
export interface DisableAdminAccountBody {
  reason?: string;
}

/** 401, 403 (own account / not lower / no grant), 404, 409 (last Super Admin), 422, 500. */
export const DISABLE_ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_FAILED',
  'INTERNAL',
];

/** Disables the admin account `id` and revokes its sessions (admin.account.disable, BR-110). */
export function disableAdminAccount(
  id: string,
  body: DisableAdminAccountBody = {},
  signal?: AbortSignal,
): Promise<AdminAccountStatusDto> {
  const payload: DisableAdminAccountBody = {};
  if (body.reason !== undefined) payload.reason = body.reason;
  return adminPost<AdminAccountStatusDto>(`/admin/accounts/${encodeURIComponent(id)}/disable`, payload, { signal });
}

/** docs/openapi.yaml `AdminAccountZone`. */
export interface AdminAccountZoneDto {
  id: string;
  code: string;
  name: string;
}

/** docs/openapi.yaml `AdminAccountListItem`. No mobile, no admin code. */
export interface AdminAccountListItemDto {
  id: string;
  fullName: string;
  email: string | null;
  /** The account's highest role, e.g. SUPER_ADMIN. */
  roleCode: string;
  roles: string[];
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  zones: AdminAccountZoneDto[];
}

/** docs/openapi.yaml listAdminAccounts: `{ items, summary, page, nextCursor, hasMore }`. */
export interface AdminAccountListPage extends Page<AdminAccountListItemDto> {
  summary: { total: number };
}

export interface ListAdminAccountsParams {
  role?: string | undefined;
  status?: AdminAccountListItemDto['status'] | undefined;
  /** 1-100 chars; a blank search is not sent. */
  q?: string | undefined;
  cursor?: string | undefined;
  /** 1-100. */
  limit?: number | undefined;
}

/** 401, 403, 422, 500. */
export const LIST_ERROR_CODES: readonly (GenericProblemCode | ErrorCode)[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'VALIDATION_FAILED',
  'INTERNAL',
];

/** Admin directory, cursor paged (admin.staff.list_view or role.definition.view). */
export function listAdminAccounts(params: ListAdminAccountsParams = {}, signal?: AbortSignal): Promise<AdminAccountListPage> {
  const q = params.q?.trim();
  return adminGet<AdminAccountListPage>(
    '/admin/accounts',
    {
      role: params.role,
      status: params.status,
      q: q === undefined || q === '' ? undefined : q,
      cursor: params.cursor,
      limit: params.limit,
    },
    signal,
  );
}

/**
 * docs/openapi.yaml `AdminAccountDetail`. No mobile and no credential, ever.
 * The BR-253 login details (altMobile, idProofType, idProofNumberLast4,
 * emergencyContactPhone) are optional here only so an older server that
 * omits them still parses; the list rows never carry them.
 */
export interface AdminAccountDetailDto extends Partial<Omit<AdminLoginDetailsDto, 'email'>> {
  id: string;
  fullName: string;
  email: string | null;
  adminCode: string | null;
  /** The account's highest role. */
  roleCode: string;
  roles: string[];
  status: AdminAccountListItemDto['status'];
  zones: AdminAccountZoneDto[];
  createdAt: string;
  disabledAt: string | null;
  disabledBy: string | null;
  disabledReason: string | null;
}

/** One admin account (404 for an unknown or non-admin id). */
export function getAdminAccount(id: string, signal?: AbortSignal): Promise<AdminAccountDetailDto> {
  return adminGet<AdminAccountDetailDto>(`/admin/accounts/${encodeURIComponent(id)}`, undefined, signal);
}

/** docs/openapi.yaml `FarmerAdminZones`. */
export interface FarmerAdminZonesDto {
  userId: string;
  zoneIds: string[];
}

/**
 * BR-113: REPLACES the Farmer Admin's zone set (non-empty, distinct). An equal
 * set is a server no-op, so a replay is safe and no Idempotency-Key is sent.
 * An empty or duplicate list is refused here because the server would 422 it.
 */
export async function setFarmerAdminZones(id: string, zoneIds: readonly string[]): Promise<FarmerAdminZonesDto> {
  if (zoneIds.length === 0 || new Set(zoneIds).size !== zoneIds.length) {
    throw new Error('A Farmer Admin keeps at least one zone, each named once (BR-113).');
  }
  return adminPut<FarmerAdminZonesDto>(`/admin/accounts/${encodeURIComponent(id)}/zones`, { zoneIds: [...zoneIds] });
}
