/**
 * Decisions behind the admin "My profile" screen (AdminProfileScreen) and the
 * hosts that open it, kept pure (no React) so plain-Node vitest covers them
 * (../../tests/admin_profile_wiring.test.ts).
 *
 * Nothing here invents account data: roles and zones come from GET /auth/me
 * (BR-67), and the password bounds are docs/openapi.yaml changeOwnPassword's
 * 10..128 (NEW_PASSWORD_MIN_LENGTH / NEW_PASSWORD_MAX_LENGTH), with no extra
 * character-class rule the server does not apply.
 */
import { NEW_PASSWORD_MAX_LENGTH, NEW_PASSWORD_MIN_LENGTH } from '../../api/profile';
import { t, type TranslationKey } from '../../i18n';
import type { WarehouseScope } from '../warehouse/finance-expenses/types';
import { passwordChangeErrorKey, passwordFormErrorKey, type PasswordForm } from '../warehouse/profile-settings/mappers';

export type AdminRoleCode = 'SUPER_ADMIN' | 'TOHFA_ADMIN' | 'FARMER_ADMIN' | 'MAIN_WH_ADMIN' | 'SUB_WH_ADMIN';

export const ADMIN_ROLE_LABEL: Readonly<Record<AdminRoleCode, TranslationKey>> = {
  SUPER_ADMIN: 'adminProfile.role.SUPER_ADMIN',
  TOHFA_ADMIN: 'adminProfile.role.TOHFA_ADMIN',
  FARMER_ADMIN: 'adminProfile.role.FARMER_ADMIN',
  MAIN_WH_ADMIN: 'adminProfile.role.MAIN_WH_ADMIN',
  SUB_WH_ADMIN: 'adminProfile.role.SUB_WH_ADMIN',
};

function isAdminRoleCode(code: unknown): code is AdminRoleCode {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(ADMIN_ROLE_LABEL, code);
}

// ─── Account status (GET /auth/me status) ───────────────────────────────────

export type AccountStatusDotTone = 'success' | 'warning' | 'danger' | 'neutral';

/** The status dot's tone: green only for an ACTIVE account, never assumed. */
export function accountStatusDotTone(status: 'PENDING' | 'ACTIVE' | 'DISABLED' | undefined): AccountStatusDotTone {
  if (status === 'ACTIVE') return 'success';
  if (status === 'PENDING') return 'warning';
  if (status === 'DISABLED') return 'danger';
  return 'neutral';
}

// ─── Password (POST /auth/me/change-password) ───────────────────────────────

/** The one rule the server applies to the new password: its length. */
export function newPasswordLengthOk(next: string): boolean {
  return next.length >= NEW_PASSWORD_MIN_LENGTH && next.length <= NEW_PASSWORD_MAX_LENGTH;
}

/**
 * The shared password keys (profile.password.error.*) have no Tamil string in
 * ta.json yet; this screen draws its own adminProfile.* copies, which do. Same
 * English wording, so the two never disagree on what the rule is.
 */
const PASSWORD_KEY: Partial<Record<TranslationKey, TranslationKey>> = {
  'profile.password.error.required': 'adminProfile.password.error.required',
  'profile.password.error.tooShort': 'adminProfile.password.error.tooShort',
  'profile.password.error.tooLong': 'adminProfile.password.error.tooLong',
  'profile.password.error.mismatch': 'adminProfile.password.error.mismatch',
  'profile.password.error.same': 'adminProfile.password.error.same',
  'profile.password.error.currentIncorrect': 'adminProfile.password.error.currentIncorrect',
};

function passwordText(key: TranslationKey): string {
  return t(PASSWORD_KEY[key] ?? key, { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_LENGTH });
}

/** The translated reason the form may not be sent yet, or null when it may. */
export function adminPasswordFormMessage(form: PasswordForm): string | null {
  const key = passwordFormErrorKey(form);
  return key === null ? null : passwordText(key);
}

/** The translated reason the server refused the change (a wrong current password is its own message). */
export function adminPasswordChangeMessage(err: unknown): string {
  return passwordText(passwordChangeErrorKey(err));
}

// ─── Views ───────────────────────────────────────────────────────────────────

export type AdminProfileView = 'main' | 'edit' | 'success' | 'security' | 'change_password';
export type AdminProfileInitialView = 'main' | 'security' | 'change_password';

/**
 * Where back goes. The view the host opened the screen on hands back to the
 * host ('exit'); any other view walks up one level.
 */
export function adminProfileBackTarget(view: AdminProfileView, initialView: AdminProfileInitialView): AdminProfileView | 'exit' {
  if (view === initialView) return 'exit';
  if (view === 'change_password') return 'security';
  if (view === 'main') return 'exit';
  return 'main';
}

/**
 * Which roles ProfileFlow's 'UserProfile' route draws with AdminProfileScreen.
 * The warehouse UserProfileScreen labels its account from the warehouse scope
 * ("Main Warehouse Admin · All Warehouses" when no warehouse is set), which is
 * wrong for an admin that is not a warehouse admin; warehouse admins keep it.
 * This picks a screen, it grants nothing: every read is authorised server-side.
 */
export function adminProfileRoleFor(role: string | undefined): AdminRoleCode | null {
  return role === 'SUPER_ADMIN' || role === 'TOHFA_ADMIN' || role === 'FARMER_ADMIN' ? role : null;
}

// ─── Roles and zones (GET /auth/me, BR-67) ───────────────────────────────────

interface RoleLike {
  code: string;
  zoneName?: string | null | undefined;
}

interface AccountLike {
  roles?: readonly RoleLike[] | null | undefined;
}

/**
 * The role the profile describes: the one the host opened it for, else the
 * account's own admin role from /auth/me (a staff admin holds one, BR-135),
 * else null (nothing known yet; the screen shows the dash).
 */
export function resolveProfileRole(explicit: AdminRoleCode | undefined, me: AccountLike | null | undefined): AdminRoleCode | null {
  if (explicit !== undefined) return explicit;
  const held = (me?.roles ?? []).find((r) => isAdminRoleCode(r.code));
  return held !== undefined && isAdminRoleCode(held.code) ? held.code : null;
}

/** The roles the account holds, translated and de-duplicated; the opened role until /auth/me answers. */
export function assignedRolesText(me: AccountLike | null | undefined, fallbackRole: AdminRoleCode | null): string {
  const codes = [...new Set((me?.roles ?? []).map((r) => r.code))];
  if (codes.length === 0) return fallbackRole === null ? '' : t(ADMIN_ROLE_LABEL[fallbackRole]);
  return codes.map((code) => (isAdminRoleCode(code) ? t(ADMIN_ROLE_LABEL[code]) : code)).join(', ');
}

/**
 * The scope a Farmer Admin's account flows run in. A Farmer Admin is bound to
 * one or more zones, never to a warehouse, so there is no warehouse id (no
 * warehouse filter is sent; the server scopes by the token). The name is the
 * zones of the account's FARMER_ADMIN assignments, or "Your zone" until /auth/me
 * answers.
 */
export function farmerAdminScope(me: AccountLike | null | undefined): WarehouseScope & { warehouseName: string } {
  const zones = [
    ...new Set(
      (me?.roles ?? [])
        .filter((r) => r.code === 'FARMER_ADMIN')
        .map((r) => (typeof r.zoneName === 'string' ? r.zoneName.trim() : ''))
        .filter((name) => name !== ''),
    ),
  ];
  return { warehouseId: undefined, warehouseName: zones.length > 0 ? zones.join(', ') : t('adminProfile.scope.yourZone') };
}

/** "Farmer Admin · <zones>": the Settings header for a Farmer Admin. */
export function farmerAdminSubtitle(scope: { warehouseName?: string | undefined }): string {
  return t('adminProfile.farmerAdmin.subtitle', { zone: scope.warehouseName ?? t('adminProfile.scope.yourZone') });
}
