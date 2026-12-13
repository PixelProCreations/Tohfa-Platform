/**
 * The pure decisions behind CreateAdminAccountScreen: which roles to offer,
 * the exact request body each create endpoint accepts, what a zone edit sends,
 * and whether to offer Disable.
 *
 *   POST /admin/accounts               SA / TA / FA / MW, each by its own
 *                                      `admin.*.create` code (BR-28, BR-112)
 *   POST /admin/sub-warehouse-admins   SW, admin.sub_wh_admin.create (BR-81)
 *   PUT  /admin/accounts/{id}/zones    a Farmer Admin's zone set (BR-113)
 *
 * Every gate is a permission code from docs/rbac.json, never a role name. This
 * only decides what is worth rendering; the server checks each one again.
 *
 * No React and no react-native import: tests/create_admin_model.test.ts runs it
 * in plain Node.
 */
import {
  ADMIN_MOBILE_PATTERN,
  type AdminAccountRole,
  type CreateAdminAccountBody,
} from '../../../api/adminAccounts';
import type { CreateSubAdminBody } from '../../../api/subAdmins';
import type { TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { ADMIN_ACCOUNT_CODES } from './adminAccountsModel';

export type CreateRoleKey = 'SA' | 'TA' | 'FA' | 'MW' | 'SW';

export interface RoleOption {
  key: CreateRoleKey;
  apiRole: AdminAccountRole | 'SUB_WH_ADMIN';
  /** The code the server checks for this role (docs/rbac.json). */
  createCode: string;
  /** Which create route takes it: SW has its own (BR-112 rule 2). */
  endpoint: 'account' | 'subAdmin';
  allowed: boolean;
  /**
   * Allowed but not sendable from here: a Farmer Admin needs exactly one zone
   * (BR-112 rule 3) and without zone.view the zone list cannot be read.
   */
  blocked: 'noZoneView' | null;
  needsZone: boolean;
  needsWarehouse: boolean;
  labelKey: TranslationKey;
}

interface RoleSpec {
  key: CreateRoleKey;
  apiRole: RoleOption['apiRole'];
  createCode: string;
  endpoint: RoleOption['endpoint'];
  needsZone: boolean;
  needsWarehouse: boolean;
}

/** Highest authority first; the default walks it from the end (least privilege). */
const ROLE_SPECS: readonly RoleSpec[] = [
  { key: 'SA', apiRole: 'SUPER_ADMIN', createCode: 'admin.super_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'TA', apiRole: 'TOHFA_ADMIN', createCode: 'admin.tohfa_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'FA', apiRole: 'FARMER_ADMIN', createCode: 'admin.farmer_admin.create', endpoint: 'account', needsZone: true, needsWarehouse: false },
  // AdminAccountCreate is strict (role, fullName, mobile, zoneId): no warehouse binding can be sent for MW.
  { key: 'MW', apiRole: 'MAIN_WH_ADMIN', createCode: 'admin.main_wh_admin.create', endpoint: 'account', needsZone: false, needsWarehouse: false },
  { key: 'SW', apiRole: 'SUB_WH_ADMIN', createCode: 'admin.sub_wh_admin.create', endpoint: 'subAdmin', needsZone: false, needsWarehouse: true },
];

const ROLE_LABEL_KEY: Record<CreateRoleKey, TranslationKey> = {
  SA: 'adminAccountCreate.role.SA',
  TA: 'adminAccountCreate.role.TA',
  FA: 'adminAccountCreate.role.FA',
  MW: 'adminAccountCreate.role.MW',
  SW: 'adminAccountCreate.role.SW',
};

export function roleLabelKey(key: CreateRoleKey): TranslationKey {
  return ROLE_LABEL_KEY[key];
}

/** BR-28: one option per creatable role, each gated on its own create code. */
export function roleOptions(can: Can): RoleOption[] {
  const zoneView = can(ADMIN_ACCOUNT_CODES.zoneView);
  return ROLE_SPECS.map((spec) => ({
    ...spec,
    allowed: can(spec.createCode),
    blocked: spec.needsZone && !zoneView ? 'noZoneView' : null,
    labelKey: ROLE_LABEL_KEY[spec.key],
  }));
}

/** The lowest-authority role the caller may create and actually send; null when none. */
export function defaultRoleKey(options: readonly RoleOption[]): CreateRoleKey | null {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    const o = options[i]!;
    if (o.allowed && o.blocked === null) return o.key;
  }
  return options.find((o) => o.allowed)?.key ?? null;
}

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

export interface CreateInput {
  role: CreateRoleKey;
  fullName: string;
  mobile: string;
  zoneId?: string | undefined;
  warehouseId?: string | undefined;
}

export type CreateRequest =
  | { kind: 'account'; body: CreateAdminAccountBody }
  | { kind: 'subAdmin'; body: CreateSubAdminBody }
  | { kind: 'invalid'; reason: 'name' | 'mobile' | 'zone' | 'warehouse' };

/**
 * The exact body for the role's create route, or why it cannot be sent.
 * BR-112 rule 3: FA names exactly one zone, every other role names none.
 * BR-81: SW names exactly one warehouse.
 */
export function buildCreateRequest(input: CreateInput): CreateRequest {
  const fullName = input.fullName.trim();
  if (fullName === '') return { kind: 'invalid', reason: 'name' };
  const mobile = toE164(input.mobile);
  if (mobile === null) return { kind: 'invalid', reason: 'mobile' };
  const spec = ROLE_SPECS.find((s) => s.key === input.role)!;
  if (spec.endpoint === 'subAdmin') {
    if (input.warehouseId === undefined || input.warehouseId === '') return { kind: 'invalid', reason: 'warehouse' };
    return { kind: 'subAdmin', body: { fullName, mobile, warehouseId: input.warehouseId } };
  }
  const body: CreateAdminAccountBody = { role: spec.apiRole as AdminAccountRole, fullName, mobile };
  if (spec.needsZone) {
    if (input.zoneId === undefined || input.zoneId === '') return { kind: 'invalid', reason: 'zone' };
    body.zoneId = input.zoneId;
  }
  return { kind: 'account', body };
}

export type ZoneEditPlan = 'unchanged' | 'empty' | { zoneIds: string[] };

/** BR-113: the PUT replaces the set; empty is refused, an equal set is not sent. */
export function zoneEditPlan(current: readonly string[], selected: readonly string[]): ZoneEditPlan {
  const next = [...new Set(selected)];
  if (next.length === 0) return 'empty';
  const now = new Set(current);
  if (now.size === next.length && next.every((id) => now.has(id))) return 'unchanged';
  return { zoneIds: next };
}

export interface ZoneLike {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

/**
 * Active zones (the only ones the server accepts), plus any zone already in
 * `selectedIds` that is not active, so a bound inactive zone can be removed.
 */
export function zonePickerRows<Z extends ZoneLike>(zones: readonly Z[], selectedIds: readonly string[]): Z[] {
  const selected = new Set(selectedIds);
  return zones.filter((z) => z.isActive || selected.has(z.id));
}

export type DisableOffer = 'offer' | 'alreadyDisabled' | 'notAllowed' | 'hidden';

/**
 * BR-110: the hierarchy decision (self, LOWER_ROLES_ONLY) needs actor data this
 * screen does not have, so the caller computes `canDisableTarget` with
 * adminAccountsModel.disableDecision. Undefined fails closed. A DISABLED
 * account has no re-enable route: never an action.
 */
export function disableOffer(input: {
  can: Can;
  canDisableTarget: boolean | undefined;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
}): DisableOffer {
  if (input.status === 'DISABLED') return 'alreadyDisabled';
  if (input.canDisableTarget === undefined) return 'hidden';
  if (!input.canDisableTarget || !input.can(ADMIN_ACCOUNT_CODES.disable)) return 'notAllowed';
  return 'offer';
}
