/**
 * Admin Accounts API contract, ported verbatim from the Super Admin mobile clients (origin/Dev:
 * apps/mobile/src/roles/admin/api/adminAccounts.ts, subAdmins.ts, promotions.ts, auditLog.ts,
 * roles.ts and createAdminModel.ts `toE164`). Pure: no Angular, so `npm run test:unit` covers it
 * (test/admin-accounts-api.test.ts). admin-accounts.service.ts sends what these builders return.
 *
 *   GET  /admin/accounts[/{id}]          admin.staff.list_view | role.definition.view
 *   POST /admin/accounts                 admin.<role>.create (SA, TA, FA, MW; BR-28, BR-112)
 *   POST /admin/accounts/{id}/disable    admin.account.disable (BR-110)
 *   PUT  /admin/accounts/{id}/zones      admin.farmer_admin.assign_zones (BR-113)
 *   GET/POST /admin/sub-warehouse-admins admin.sub_wh_admin.create (BR-25, BR-81)
 *   GET  /admin/promotions               admin.promotion.view (BR-114)
 *   POST /admin/promotions/{id}/approve  admin.promotion.approve (BR-114)
 *   POST /admin/promotions/{id}/reject   admin.promotion.reject (BR-117)
 *   GET  /admin/audit-log                auditlog.view (BR-35)
 *   GET  /roles[/{code}]                 role.definition.view (BR-109)
 *   GET  /auth/me                        auth.principal.view_own
 *   GET  /admin/zones?status=ALL         zone.view
 *
 * No write here moves money, so none sends an Idempotency-Key. A blank optional string is 422 on
 * the server, so an empty field is omitted, never sent as ''. Admin rows never carry a mobile.
 */

// ─── Paths (every web path carries /v1) ─────────────────────────────────────

export const ADMIN_ACCOUNTS_PATH = '/v1/admin/accounts';
export const SUB_ADMINS_PATH = '/v1/admin/sub-warehouse-admins';
export const PROMOTIONS_PATH = '/v1/admin/promotions';
export const AUDIT_LOG_PATH = '/v1/admin/audit-log';
export const ROLES_PATH = '/v1/roles';
export const AUTH_ME_PATH = '/v1/auth/me';
export const ADMIN_ZONES_PATH = '/v1/admin/zones';
export const WAREHOUSES_PATH = '/v1/warehouses';

export function adminAccountPath(id: string): string {
  return `${ADMIN_ACCOUNTS_PATH}/${encodeURIComponent(id)}`;
}

export function disableAccountPath(id: string): string {
  return `${adminAccountPath(id)}/disable`;
}

export function zonesPath(id: string): string {
  return `${adminAccountPath(id)}/zones`;
}

export function rolePath(code: string): string {
  return `${ROLES_PATH}/${encodeURIComponent(code)}`;
}

export function promotionDecisionPath(id: string, decision: 'approve' | 'reject'): string {
  return `${PROMOTIONS_PATH}/${encodeURIComponent(id)}/${decision}`;
}

/** Query params as strings; undefined and null values are not sent (mobile buildQueryString). */
function query(values: Record<string, string | number | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null) out[key] = String(value);
  }
  return out;
}

// ─── api/adminAccounts.ts ────────────────────────────────────────────────────

/** docs/openapi.yaml `AdminAccountCreate.role` minus SUB_WH_ADMIN (refused by this endpoint). */
export const ADMIN_ACCOUNT_ROLES = ['SUPER_ADMIN', 'TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN'] as const;
export type AdminAccountRole = (typeof ADMIN_ACCOUNT_ROLES)[number];

/** docs/openapi.yaml ID proof types a login account may record (BR-297; the same list as a staff record). */
export const ADMIN_ID_PROOF_TYPES = ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT'] as const;
export type AdminIdProofType = (typeof ADMIN_ID_PROOF_TYPES)[number];

/**
 * BR-297: the ID proof number formats the server accepts, per type, checked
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
 * BR-297: the optional login details both login create bodies accept. Each key
 * is sent only when it has a value. idProofNumber is the full normalised
 * number; the server stores only its last 4 characters.
 */
export interface AdminLoginDetailsBody {
  /** <= 254 chars, a valid address; the server trims and lower-cases it. 409 ADMIN_EMAIL_TAKEN when in use. */
  email?: string | undefined;
  /** E.164; 422 at body.altMobile when equal to `mobile`. */
  altMobile?: string | undefined;
  idProofType?: AdminIdProofType | undefined;
  /** Normalised and matching ADMIN_ID_PROOF_NUMBER_PATTERNS for idProofType. */
  idProofNumber?: string | undefined;
  /** E.164. */
  emergencyContactPhone?: string | undefined;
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

/** The login details as stored (each null when not given). Only the ID number's last 4 are returned. */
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
  zoneId?: string | undefined;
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
/** API validation limits of the BR-297 login details, not business thresholds. */
export const ADMIN_EMAIL_MAX = 254;

/** 409 code of a login email already used by another account (BR-297). */
export const ADMIN_EMAIL_TAKEN = 'ADMIN_EMAIL_TAKEN';

/** 401, 403, 409 (mobile taken: CONFLICT; email taken: ADMIN_EMAIL_TAKEN), 422, 500. */
export const ERROR_CODES: readonly string[] = ['UNAUTHENTICATED', 'FORBIDDEN', 'CONFLICT', ADMIN_EMAIL_TAKEN, 'VALIDATION_FAILED', 'INTERNAL'];

/** Only the documented fields are sent; zoneId and each login detail only when given. */
export function createAdminAccountPayload(body: CreateAdminAccountBody): CreateAdminAccountBody {
  const payload: CreateAdminAccountBody = { role: body.role, fullName: body.fullName, mobile: body.mobile };
  if (body.zoneId !== undefined) payload.zoneId = body.zoneId;
  copyLoginDetails(body, payload);
  return payload;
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
  reason?: string | undefined;
}

/** 401, 403 (own account / not lower / no grant), 404, 409 (last Super Admin), 422, 500. */
export const DISABLE_ERROR_CODES: readonly string[] = ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'VALIDATION_FAILED', 'INTERNAL'];

export function disableAccountPayload(body: DisableAdminAccountBody = {}): { reason?: string } {
  return body.reason === undefined ? {} : { reason: body.reason };
}

/** docs/openapi.yaml `AdminAccountZone`. */
export interface AdminAccountZoneDto {
  id: string;
  code: string;
  name: string;
}

export type AdminAccountStatus = 'PENDING' | 'ACTIVE' | 'DISABLED';

/** docs/openapi.yaml `AdminAccountListItem`. No mobile, no admin code. */
export interface AdminAccountListItemDto {
  id: string;
  fullName: string;
  email: string | null;
  /** The account's highest role, e.g. SUPER_ADMIN. */
  roleCode: string;
  roles: string[];
  status: AdminAccountStatus;
  zones: AdminAccountZoneDto[];
}

/** docs/openapi.yaml listAdminAccounts: `{ items, summary, page: { nextCursor, hasMore } }`. */
export interface AdminAccountListPage {
  items: AdminAccountListItemDto[];
  summary: { total: number };
  page: { nextCursor: string | null; hasMore: boolean; limit?: number };
}

export interface ListAdminAccountsParams {
  role?: string | undefined;
  status?: AdminAccountStatus | undefined;
  /** 1-100 chars; a blank search is not sent. */
  q?: string | undefined;
  cursor?: string | undefined;
  /** 1-100. */
  limit?: number | undefined;
}

export function listAdminAccountsQuery(params: ListAdminAccountsParams = {}): Record<string, string> {
  const q = params.q?.trim();
  return query({
    role: params.role,
    status: params.status,
    q: q === undefined || q === '' ? undefined : q,
    cursor: params.cursor,
    limit: params.limit,
  });
}

/** docs/openapi.yaml `AdminAccountDetail`. No mobile and no credential, ever. */
export interface AdminAccountDetailDto extends Partial<Omit<AdminLoginDetailsDto, 'email'>> {
  id: string;
  fullName: string;
  email: string | null;
  adminCode: string | null;
  /** The account's highest role. */
  roleCode: string;
  roles: string[];
  status: AdminAccountStatus;
  zones: AdminAccountZoneDto[];
  createdAt: string;
  disabledAt: string | null;
  disabledBy: string | null;
  disabledReason: string | null;
}

/** docs/openapi.yaml `FarmerAdminZones`. */
export interface FarmerAdminZonesDto {
  userId: string;
  zoneIds: string[];
}

/**
 * BR-113: the PUT REPLACES the Farmer Admin's zone set (non-empty, distinct). An empty or
 * duplicate list is refused here because the server would 422 it.
 */
export function zonesPayload(zoneIds: readonly string[]): { zoneIds: string[] } {
  if (zoneIds.length === 0 || new Set(zoneIds).size !== zoneIds.length) {
    throw new Error('A Farmer Admin keeps at least one zone, each named once (BR-113).');
  }
  return { zoneIds: [...zoneIds] };
}

// ─── createAdminModel.ts: the mobile number ─────────────────────────────────

const MOBILE_COUNTRY_CODE = '+91';
const MOBILE_DIGITS = 10;

/** The national number from what was typed or pasted ("+91 98765 43210" and "98765 43210" both work). */
export function nationalDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length === MOBILE_DIGITS + 2 && digits.startsWith('91') ? digits.slice(2) : digits;
}

export function toE164(raw: string): string | null {
  const digits = nationalDigits(raw);
  const e164 = `${MOBILE_COUNTRY_CODE}${digits}`;
  return digits.length === MOBILE_DIGITS && ADMIN_MOBILE_PATTERN.test(e164) ? e164 : null;
}

// ─── api/subAdmins.ts ────────────────────────────────────────────────────────

/** docs/openapi.yaml `SubWarehouseAdmin`: one live assignment. */
export interface SubAdminDto {
  userId: string;
  /** Null only for a legacy row; a created admin always has one. */
  adminCode: string | null;
  fullName: string;
  status: AdminAccountStatus;
  warehouseId: string;
  assignedAt: string;
}

/** The POST answer: the same row, with the generated admin code and the BR-297 login details. */
export interface CreatedSubAdminDto extends SubAdminDto, Partial<AdminLoginDetailsDto> {
  adminCode: string;
}

/** docs/openapi.yaml `SubWarehouseAdminCreate`. */
export interface CreateSubAdminBody extends AdminLoginDetailsBody {
  /** 1-120 chars after trim. */
  fullName: string;
  /** E.164, e.g. +919876543210. */
  mobile: string;
  /** Warehouse uuid. Required by BR-25; the server answers WAREHOUSE_REQUIRED without it. */
  warehouseId: string;
}

export interface ListSubAdminsParams {
  warehouseId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** 401, 403, 404 (warehouse outside scope), 409 (mobile taken / warehouse full / email taken), 422, 500. */
export const SUB_ADMIN_ERROR_CODES: readonly string[] = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  ADMIN_EMAIL_TAKEN,
  'VALIDATION_FAILED',
  'WAREHOUSE_REQUIRED',
  'INTERNAL',
];

/** The largest page the server accepts. */
export const SUB_ADMIN_LIST_MAX_PAGE_SIZE = 100;

export function subAdminsQuery(params: ListSubAdminsParams = {}): Record<string, string> {
  return query({ warehouseId: params.warehouseId, page: params.page, pageSize: params.pageSize });
}

/** listAllSubAdmins: the next page to read, or null once `total` is reached or a page is empty. */
export function subAdminsNextPage(input: { page: number; itemsLength: number; collected: number; total: number }): number | null {
  if (input.itemsLength === 0 || input.collected >= input.total) return null;
  return input.page + 1;
}

/** Only the documented fields: the three required ones and each BR-297 login detail that has a value. */
export function createSubAdminPayload(body: CreateSubAdminBody): CreateSubAdminBody {
  const payload: CreateSubAdminBody = { fullName: body.fullName, mobile: body.mobile, warehouseId: body.warehouseId };
  copyLoginDetails(body, payload);
  return payload;
}

// ─── api/promotions.ts ───────────────────────────────────────────────────────

export const PROMOTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

/** docs/openapi.yaml `PromotionRequest`. Carries ids only, never the target's name or contact. */
export interface PromotionRequestDto {
  id: string;
  targetUserId: string;
  fromRole: string;
  toRole: string;
  requestedBy: string;
  reason: string | null;
  status: PromotionStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface PromotionPage {
  items: PromotionRequestDto[];
  page: { nextCursor: string | null; hasMore: boolean; limit?: number };
}

export interface ListPromotionsParams {
  status?: PromotionStatus | undefined;
  targetUserId?: string | undefined;
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
}

export function promotionsQuery(params: ListPromotionsParams = {}): Record<string, string> {
  return query({ status: params.status, targetUserId: params.targetUserId, cursor: params.cursor, limit: params.limit });
}

/** docs/openapi.yaml `ApprovePromotionRequest` / `RejectPromotionRequest`. */
export interface PromotionDecisionBody {
  note?: string | undefined;
}

/** The optional note, trimmed; a blank one is not sent. */
export function promotionDecisionPayload(body: PromotionDecisionBody = {}): { note?: string } {
  const note = body.note?.trim();
  return note === undefined || note === '' ? {} : { note };
}

// ─── api/auditLog.ts ─────────────────────────────────────────────────────────

/** docs/openapi.yaml `AuditLogEntry`. */
export interface AuditLogEntryDto {
  id: string;
  actorId: string | null;
  actorType: 'USER' | 'SYSTEM' | 'JOB' | 'ANONYMOUS';
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  warehouseId: string | null;
  outcome: 'ALLOWED' | 'DENIED' | 'ERROR';
  before: unknown;
  after: unknown;
  changedFields: string[] | null;
  correlationId: string | null;
  ip: string | null;
  at: string;
}

export interface ListAuditLogParams {
  actorId?: string | undefined;
  action?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface ListAuditLogResponseDto {
  items: AuditLogEntryDto[];
  page: { nextCursor: string | null; hasMore: boolean; limit?: number };
}

export function auditLogQuery(params: ListAuditLogParams = {}): Record<string, string> {
  return query({
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    from: params.from,
    to: params.to,
    cursor: params.cursor,
    limit: params.limit,
  });
}

// ─── api/roles.ts (read side only: the matrix is read-only, as on mobile) ────

export type GrantScope = 'all' | 'own' | 'view' | 'conditional' | 'none';

/** docs/openapi.yaml `RolePermissionGrant`. A `none` grant is omitted by the server. */
export interface RolePermissionGrantDto {
  code: string;
  module: string;
  description: string;
  scope: Exclude<GrantScope, 'none'>;
  predicate: string | null;
  isOverride?: boolean;
  defaultScope?: GrantScope;
}

/** docs/openapi.yaml `RoleDefinition`. */
export interface RoleDefinitionDto {
  code: string;
  name: string;
  /** 1 is the highest authority. */
  level: number;
  scopeDimension: 'warehouse_id' | 'zone_id' | 'farmer_id' | 'customer_id' | null;
  summary: string | null;
  permissions: RolePermissionGrantDto[];
  editable?: boolean;
}

export interface RoleListDto {
  items: RoleDefinitionDto[];
}

// ─── GET /auth/me and GET /admin/zones (only the fields this module reads) ──

/** docs/openapi.yaml `CurrentUser`: the id and role codes the BR-110 decision needs. */
export interface CurrentUserDto {
  id: string;
  fullName: string;
  roles: { code: string }[];
  permissions?: string[];
}

/** docs/openapi.yaml `AdminZoneListItem` (the zone picker reads these four). */
export interface AdminZoneOptionDto {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

/** GET /warehouses row (the SW picker reads these). */
export interface WarehouseRowDto {
  id: string;
  name: string;
  code: string;
  type: 'MAIN' | 'SUB';
  city?: string | null;
  isActive: boolean;
}

export interface WarehousePage {
  items: WarehouseRowDto[];
  page: number;
  pageSize: number;
  total: number;
}
