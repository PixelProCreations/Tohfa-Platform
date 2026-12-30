/**
 * The farmer role's auth boundary.
 *
 * Every HTTP round-trip below is delegated to `src/shell/auth/api.ts`, which is
 * the one place that knows the `/v1/auth/*` paths and wire shapes. What stays
 * here is what is genuinely farmer-specific and must not be shared: this role's
 * own response types (a deliberate divergence from @tohfa/shared-types — see
 * `UserMe` below), the routing decisions built on them, and the token
 * persistence side effects against this role's Keychain-backed store.
 *
 * The `as unknown as` casts at each call site are that divergence made
 * explicit. They are not laziness: the shared module returns the canonical
 * shape and this file re-declares a different one, so the adaptation has to
 * happen somewhere and the boundary is the honest place for it. Unifying the
 * two shapes is a separate, reviewed change — see the plan's "no type
 * unification" note.
 */
import type { RoleCodeWithColor } from '@tohfa/design-tokens';
import type { LoginRequest } from '@tohfa/shared-types';
import { getAccessToken, request, setAccessToken } from '../../../shell/api/client';
import {
  fetchCurrentUser as apiFetchCurrentUser,
  forgotPassword as apiForgotPassword,
  login as apiLogin,
  loginWithOAuth as apiLoginWithOAuth,
  logout as apiLogout,
  resetPassword as apiResetPassword,
  sendOtp as apiSendOtp,
  switchRole as apiSwitchRole,
  verifyOtp as apiVerifyOtp,
} from '../../../shell/auth/api';
import { needsCustomerOnboarding } from '../../../shell/auth/customerOnboarding';
import { forgetEntryRole, rememberEntryRole } from '../../../shell/auth/entryRole';
import { performAccountSwitch, type SwitchSide } from '../../../shell/auth/switchAccount';
import { queryClient as sharedQueryClient } from '../../../shell/api/queryClient';
import { unregisterPushForSession } from '../../../shell/notifications/push';
import { saveTokens, clearTokens, getAccessToken as getStoredAccessToken, tokenStorage } from '../storage/tokenStorage';
import { ADMIN_SHELL_ROLES, adminShellForRoles, type AdminShellRole } from '../utils/adminShell';
import { clearCertificationsCache } from './farmer';

/**
 * One role assignment. GET /auth/me also resolves the warehouse and zone the
 * role is held at (@tohfa/shared-types `CurrentUserRoleAssignment`); the login
 * responses carry only the ids. All optional, and null is accepted because
 * the server sends null for a role with no warehouse or zone.
 */
export interface UserRole {
  code: RoleCodeWithColor;
  warehouseId?: string | null | undefined;
  warehouseName?: string | null | undefined;
  zoneId?: string | null | undefined;
  zoneName?: string | null | undefined;
}

/**
 * `GET /v1/auth/me`, as the server actually answers it today (see
 * apps/api/src/modules/auth/auth.service.ts `getMe`): `id`, `fullName`,
 * `mobile`, `email`, `userType`, `preferredLocale`, `roles`, `permissions`.
 *
 * `status`, `farmerId` and `applicationId` are declared optional on purpose:
 * this app routes on them (see `resolveRouteAfterAuth`) but `/auth/me` does
 * NOT return them, so they are always `undefined` in practice. That is a
 * specification gap — the application-pending gate below can therefore never
 * fire, and a farmer whose application is still under review lands on
 * MainTabs. Fixing it needs `/v1/auth/me` (and `docs/openapi.yaml`) to carry
 * the farmer's application status; do not "fix" it by guessing a field name
 * here. Typing them as required was the trap: it told TypeScript a field
 * exists that the wire never carries.
 */
export interface UserMe {
  id: string;
  mobile?: string;
  fullName?: string;
  email?: string | null;
  userType?: string;
  preferredLocale?: string;
  status?: string;
  farmerId?: string | null;
  applicationId?: string | null;
  /**
   * BR-142: false when the account has no password yet (it signed in by OTP).
   * Optional because an older server does not send it; only an explicit
   * `false` routes to Create Password (see `resolveRouteAfterAuth`).
   */
  hasPassword?: boolean;
  /**
   * BR-190, customers only: false while the customer profile still needs
   * onboarding. Optional (older servers / non-customers); only an explicit
   * `false` routes to customer onboarding (see `needsCustomerOnboarding`).
   */
  profileComplete?: boolean;
  roles: UserRole[];
  permissions?: string[];
}

/**
 * Role families this single app knows how to route to. FARMER/FARMER_ADMIN
 * both land in the farmer MainTabs (an elected farmer-admin still farms);
 * CUSTOMER lands in the customer screens. Anything else (warehouse/super/
 * tohfa admin roles) has no screens in this app yet.
 */
export type ResolvedAppRole = 'FARMER' | 'CUSTOMER' | 'ADMIN' | 'UNSUPPORTED';

/** Admin role codes that get their own admin dashboard on mobile (docs/rbac.json). */
export const ADMIN_ROLE_CODES = ADMIN_SHELL_ROLES;

export type AdminRoleCode = AdminShellRole;

/**
 * The first admin role in a server role list, by exact code only. It used to
 * accept aliases ('SA', 'MW', 'MAIN_WAREHOUSE_ADMIN', ...) the server never
 * sends; see ../utils/adminShell.ts for why it is fail-closed.
 */
export function getPrimaryAdminRole(roles: UserRole[]): AdminRoleCode | null {
  return adminShellForRoles(roles);
}

export function resolveAppRole(roles: UserRole[]): ResolvedAppRole {
  // Admin roles take highest priority so an account that has both SUPER_ADMIN
  // and a secondary FARMER role still lands on the admin dashboard.
  if (getPrimaryAdminRole(roles)) {
    return 'ADMIN';
  }
  for (const r of roles ?? []) {
    const raw = String(r?.code ?? '').toUpperCase().replace(/[-\s]/g, '_');
    if (raw === 'FARMER') return 'FARMER';
    if (raw === 'CUSTOMER') return 'CUSTOMER';
  }
  return 'UNSUPPORTED';
}

export interface OtpResponse {
  challengeId: string;
  status: string;
  resendAvailableAt: string;
  otpExpiresAt: string;
  attemptsRemaining: number;
  _mockCode?: string;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  /**
   * The server sends `requiresRoleSelection: false` as a LITERAL on every
   * successful login and OTP verify (apps/api/src/modules/auth/auth.service.ts
   * returns it in both token branches). It is declared here — even though it
   * carries no information — because omitting it made
   * `'requiresRoleSelection' in outcome` look to TypeScript like a safe
   * discriminant for the role-selection branch, when at runtime that `in`
   * test is true for a perfectly successful login too. Declaring it means the
   * `in` form no longer narrows, so the mistake is a compile error rather
   * than a crash after a real login. Branch on `isRoleSelectionRequired()`.
   */
  requiresRoleSelection?: false;
  tokenType?: string;
  expiresIn?: number;
  user: UserMe;
  /**
   * BR-39, additive/optional. Only ever present on a `POST /auth/otp/verify`
   * response when the request carried a `linkToken` — i.e. an OAuth identity
   * was just linked (to a new or existing account) as part of this OTP
   * verification. Absent on every other success response (plain OTP verify,
   * password login, OAuth login of an already-linked identity).
   */
  oauthProfile?: OAuthProfile;
}

/**
 * Whatever of these the provider actually returned (BR-39). None are
 * guaranteed — mirrors `docs/openapi.yaml`'s `OAuthProfile` schema.
 */
export interface OAuthProfile {
  fullName?: string | null;
  email?: string | null;
  photoUrl?: string | null;
}

/**
 * `POST /auth/oauth/{provider}` when the verified provider identity has no
 * linked TOHFA account yet (BR-39). No account is created and no tokens are
 * issued — the client must run the normal mobile+OTP challenge and pass
 * `linkToken` to `verifyOtp()` to complete the link.
 */
export interface OAuthNotLinked {
  status: 'NOT_LINKED';
  profile: OAuthProfile;
  linkToken: string;
}

export type OAuthProviderCode = 'GOOGLE' | 'FACEBOOK';

/** `POST /auth/oauth/{provider}`'s three possible outcomes (BR-39). */
export type OAuthLoginOutcome = LoginOutcome | OAuthNotLinked;

/**
 * The safe way to detect the NOT_LINKED outcome. Mirrors
 * `isRoleSelectionRequired`'s reasoning: check the literal discriminant
 * rather than `'status' in outcome`, since a future success response could
 * gain an unrelated `status` field.
 */
export function isOAuthNotLinked(res: OAuthLoginOutcome): res is OAuthNotLinked {
  return (res as Partial<OAuthNotLinked>).status === 'NOT_LINKED';
}

/**
 * The real server response shape when a login request omits `roleCode` and
 * the account holds more than one role (mirrors
 * apps/api/src/modules/auth/auth.service.ts's `requiresRoleSelection` branch:
 * `roleAssignments.length > 1 && input.roleCode === undefined`). No tokens
 * are issued yet in this case.
 */
export interface RoleSelectionRequired {
  requiresRoleSelection: true;
  availableRoles: UserRole[];
}

export type LoginOutcome = TokenResponse | RoleSelectionRequired;

/**
 * `POST /auth/otp/verify` for a correct code on a mobile number with no
 * account (and no BR-39 linkToken): verified, but no account is created and no
 * tokens are issued (openapi `OtpVerifiedNoAccount`, BR-142).
 */
export interface OtpVerifiedNoAccount {
  verified: true;
  mobile: string;
  purpose: string;
  applicationId?: string | undefined;
}

/** True for the no-account verify answer: it carries no access token. */
export function isOtpVerifiedNoAccount(res: LoginOutcome | OtpVerifiedNoAccount): boolean {
  return (res as Partial<OtpVerifiedNoAccount>).verified === true && !(res as Partial<TokenResponse>).accessToken;
}

/**
 * The ONLY safe way to tell the two login outcomes apart. Never use
 * `'requiresRoleSelection' in outcome`: the success response carries that key
 * with the value `false`, so the `in` test is true for both outcomes and the
 * role-selection branch then dereferences an `availableRoles` that isn't
 * there.
 */
export function isRoleSelectionRequired(res: OAuthLoginOutcome): res is RoleSelectionRequired {
  return (res as Partial<RoleSelectionRequired>).requiresRoleSelection === true;
}

export type FarmerInfoRequestItem =
  | 'AADHAAR'
  | 'FMB_SKETCH'
  | 'PATTA_CHITTA'
  | 'BANK_DETAILS'
  | 'CERTIFICATE'
  | 'OTHER';

export interface FarmerInfoRequestDetail {
  items: FarmerInfoRequestItem[];
  message: string | null;
  requestedAt: string;
}

export interface FarmerStatusStep {
  status: string;
  reachedAt: string;
  note: string | null;
}

export interface ApplicationStatusResponse {
  id?: string;
  applicationId?: string;
  /**
   * `DRAFT` (BR-214g) means nothing has been submitted yet: the client resumes registration
   * instead of showing a review timeline. A draft's stored status is SUBMITTED server-side, so
   * before BR-214g this endpoint reported drafts as SUBMITTED.
   */
  status:
    | 'DRAFT'
    | 'SUBMITTED'
    | 'DOCS_REVIEW'
    | 'INFO_REQUESTED'
    | 'FARM_VERIFICATION'
    | 'AUDIT'
    | 'APPROVED'
    | 'REJECTED';
  step?: number;
  submittedAt: string | null;
  expectedDecisionBy?: string | null;
  infoRequest?: FarmerInfoRequestDetail | null;
  steps?: FarmerStatusStep[];
  notes?: string;
  reviewerName?: string;
}

export interface RenderOtpStateInput {
  resendAvailableAt?: string | null | undefined;
  attemptsRemaining?: number | null | undefined;
  now?: number | undefined;
}

export interface RenderOtpStateResult {
  canResend: boolean;
  secondsUntilResend: number;
  attemptsRemaining: number;
  isLocked: boolean;
}

export function renderOtpState(input: RenderOtpStateInput): RenderOtpStateResult {
  const now = input.now ?? Date.now();
  const attemptsRemaining = input.attemptsRemaining ?? 3;
  const isLocked = attemptsRemaining <= 0;

  let secondsUntilResend = 0;
  if (input.resendAvailableAt) {
    const targetMs = new Date(input.resendAvailableAt).getTime();
    const diffMs = targetMs - now;
    if (diffMs > 0) {
      secondsUntilResend = Math.ceil(diffMs / 1000);
    }
  }

  // If locked, we must allow the farmer to request a new challenge
  const canResend = isLocked || secondsUntilResend === 0;

  return {
    canResend,
    secondsUntilResend,
    attemptsRemaining,
    isLocked,
  };
}

export function resolveRouteAfterAuth(
  me: UserMe,
  options: { isNewUser?: boolean | undefined } = {},
): {
  name:
    | 'CreatePassword'
    | 'ApplicationStatus'
    | 'MainTabs'
    | 'CustomerMain'
    | 'CustomerProfileName'
    | 'AdminMain'
    | 'Unsupported';
  params?: { applicationId?: string; adminRole?: AdminRoleCode };
} {
  // Customers are passwordless (BR-153): `hasPassword: false` is their normal
  // state, so the BR-142 Create Password gate below must never catch a
  // customer-only account. A customer still onboarding (new account, or
  // BR-190 `profileComplete: false`) goes to the first onboarding screen.
  const isCustomerOnly = getPrimaryAdminRole(me.roles) === null && resolveAppRole(me.roles) === 'CUSTOMER';
  if (isCustomerOnly) {
    return needsCustomerOnboarding({ isNewUser: options.isNewUser, profileComplete: me.profileComplete })
      ? { name: 'CustomerProfileName' }
      : { name: 'CustomerMain' };
  }
  // BR-142: an account with no password (a first sign-in by OTP) sets one
  // before reaching any role shell. Checked here, not only on the OTP screen,
  // because every sign-in path and the Splash session restore route through
  // this function: killing the app on Create Password lands on it again.
  if (me.hasPassword === false) {
    return { name: 'CreatePassword' };
  }
  // No default admin role: a role this app does not recognise is
  // 'Unsupported' below, never the Super Admin shell.
  const adminRole = getPrimaryAdminRole(me.roles);
  if (adminRole !== null) {
    return { name: 'AdminMain', params: { adminRole } };
  }
  const role = resolveAppRole(me.roles);
  if (role === 'CUSTOMER') {
    return { name: 'CustomerMain' };
  }
  if (role === 'UNSUPPORTED') {
    return { name: 'Unsupported' };
  }
  // FARMER: same application-pending gate as before.
  const isApproved = me.status === 'ACTIVE' || me.status === 'APPROVED';
  if (!isApproved && me.applicationId) {
    return {
      name: 'ApplicationStatus',
      params: { applicationId: me.applicationId },
    };
  }
  return { name: 'MainTabs' };
}

/**
 * Where a completed login goes. Routes on the roles the LOGIN RESPONSE carried
 * (the roles the token was signed for), not on `/auth/me`'s `roles`, which
 * lists every role the account holds: after a role selection the session is
 * one of them, and the shell must match the session or every call it makes is
 * refused. `me` still supplies the farmer application fields.
 */
export function resolveRouteAfterLogin(
  outcome: TokenResponse,
  me: UserMe,
): ReturnType<typeof resolveRouteAfterAuth> {
  return resolveRouteAfterAuth({ ...me, roles: outcome.user.roles });
}

/**
 * This is now the ONE shared login for every role in this single app --
 * `roleCode` is deliberately omitted (not hardcoded to 'FARMER' any more) so
 * the server decides based on the account's real role assignments, exactly
 * like apps/admin-web's login already does for its 5 roles. Pass `roleCode`
 * only when completing a role selection the server already asked for.
 */
export async function loginWithPassword(body: {
  mobile: string;
  password?: string;
  roleCode?: string;
}): Promise<LoginOutcome> {
  // `password` is optional here but required on `LoginRequest`, and `roleCode`
  // is a plain string here but a `RoleCode` there — this role's looser shape,
  // adapted at the boundary rather than tightened in place.
  const res = (await apiLogin(body as unknown as LoginRequest)) as unknown as LoginOutcome;
  if (!isRoleSelectionRequired(res) && res.accessToken && res.refreshToken) {
    setAccessToken(res.accessToken);
    await saveTokens(res.accessToken, res.refreshToken);
  }
  return res;
}

/**
 * BR-39: log in with a verified Google/Facebook token. `provider` is
 * uppercase here (matching this file's other provider-ish conventions) but
 * sent lowercase in the URL, matching `docs/openapi.yaml`'s
 * `OAuthProvider` enum (`google` | `facebook`) and
 * apps/api/src/modules/auth/auth.schema.ts's `oauthProviders`.
 *
 * `roleCode` is only for completing a role selection the server already
 * asked for (an OAuth-linked account with more than one admin role) — same
 * convention as `loginWithPassword`.
 */
export async function loginWithOAuth(
  provider: OAuthProviderCode,
  token: string,
  opts?: { deviceId?: string; platform?: 'ios' | 'android' | 'web'; roleCode?: string },
): Promise<OAuthLoginOutcome> {
  const providerPath = provider === 'GOOGLE' ? 'google' : 'facebook';
  const res = (await apiLoginWithOAuth(providerPath, {
    token,
    ...opts,
  })) as unknown as OAuthLoginOutcome;
  if (
    !isOAuthNotLinked(res) &&
    !isRoleSelectionRequired(res) &&
    res.accessToken &&
    res.refreshToken
  ) {
    setAccessToken(res.accessToken);
    await saveTokens(res.accessToken, res.refreshToken);
  }
  return res;
}

export async function requestOtp(body: {
  mobile: string;
  purpose: 'LOGIN' | 'REGISTRATION' | 'PASSWORD_RESET';
}): Promise<OtpResponse> {
  return (await apiSendOtp(body)) as unknown as OtpResponse;
}

export async function verifyOtp(body: {
  challengeId: string;
  code: string;
  /**
   * BR-39, optional. The `linkToken` returned by `loginWithOAuth()`'s
   * NOT_LINKED outcome — carries it through so the server links (or creates
   * and links) the account atomically. Omitted on a plain mobile+OTP verify.
   */
  linkToken?: string;
}): Promise<LoginOutcome> {
  // `body` is forwarded by reference, not rebuilt, so an absent `linkToken`
  // stays absent from the JSON rather than becoming an explicit null.
  //
  // The declared type omits the third 200 shape, `OtpVerifiedNoAccount` (no
  // account for this number, no tokens): widening it here would ripple into
  // every caller's narrowing. Nothing is stored in that case (the token check
  // below fails), and callers that must tell it apart use
  // `isOtpVerifiedNoAccount` (BR-142).
  const res = (await apiVerifyOtp(body)) as unknown as LoginOutcome;
  if (!isRoleSelectionRequired(res) && res.accessToken && res.refreshToken) {
    setAccessToken(res.accessToken);
    await saveTokens(res.accessToken, res.refreshToken);
  }
  return res;
}

/**
 * Declared `{ message: string }`, but the server answers 202 with an OTP
 * challenge (`challengeId`/`expiresAt`/`resendAvailableAt`/`attemptsRemaining`)
 * and no `message` at all. Pre-existing drift, preserved verbatim here rather
 * than corrected, because correcting it changes what the screens see and
 * belongs with the type-unification change, not with this one.
 */
export async function forgotPassword(body: { mobile: string }): Promise<{ message: string }> {
  return (await apiForgotPassword(body)) as unknown as { message: string };
}

/**
 * Same drift as `forgotPassword`, one step further: the server answers 204 with
 * no body at all, so this has always resolved to `undefined` despite its
 * declared type. Preserved as-is for the same reason.
 */
export async function resetPassword(body: {
  challengeId: string;
  code: string;
  newPassword: string;
}): Promise<{ message: string }> {
  await apiResetPassword(body);
  return undefined as unknown as { message: string };
}

/**
 * `POST /auth/me/change-password`. Requires the caller to already be authenticated -- the
 * bearer token is attached automatically by `request()`, same as every other authenticated
 * call in this file.
 *
 * Unlike `resetPassword` above, a successful call here does not just rotate the password: the
 * server revokes every session belonging to this user, including the one making this very
 * request. The access token this app is holding in memory is therefore already invalid the
 * instant the request resolves, so clearing it locally isn't optional cleanup -- it's this
 * client catching up with what the server already did. Mirrors `logout()`'s `finally` block
 * (`setAccessToken(null)` + `clearTokens()`) exactly, minus the `apiLogout()` call: this request
 * IS the action that ends the session, there is nothing left to notify the server of.
 */
export async function changePassword(body: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await request<void>('/auth/me/change-password', {
    method: 'POST',
    body,
  });
  setAccessToken(null);
  await clearTokens();
}

/**
 * BR-142: `POST /auth/me/set-password`, the FIRST password of an account that
 * signed in by OTP and has none. Unlike `changePassword` the server revokes no
 * session here, so the tokens this app holds stay valid and nothing is cleared.
 * 409 `PASSWORD_ALREADY_SET` once a password exists.
 */
export async function setInitialPassword(body: { newPassword: string }): Promise<void> {
  await request<void>('/auth/me/set-password', {
    method: 'POST',
    body,
  });
}

/**
 * BR-262: Switch account. The server re-issues the session for `target` (the
 * account's other role) and revokes this one; the new pair is stored, the
 * side is remembered for a cold start (entryRole.ts), and every cache of the
 * side being left is dropped -- the customer app's shared TanStack client and
 * this role's certificate cache -- so farmer data never renders in the customer
 * app or the other way round. App.tsx also bumps its session epoch, which
 * replaces the farmer side's per-session query client. Nothing changes locally
 * when the server refuses (ROLE_NOT_HELD).
 */
export interface SwitchedAccountWithProfile {
  session: TokenResponse;
  me: UserMe;
}

/**
 * BR-262: Switch account and verify the switched session via `GET /auth/me`
 * BEFORE persisting the new tokens or clearing caches. If `/auth/me` fails, the
 * previous tokens are restored and the error is rethrown so the caller shows
 * the "could not switch" message without corrupting the current session.
 */
export async function switchAccountWithProfile(target: SwitchSide): Promise<SwitchedAccountWithProfile> {
  const previousAccessToken = getAccessToken();
  const previousStored = await tokenStorage.getTokens();
  let me: UserMe | null = null;
  const session = await performAccountSwitch(target, {
    callSwitch: (roleCode) => apiSwitchRole({ roleCode }),
    activateSession: (next) => {
      setAccessToken(next.accessToken);
    },
    verifySession: async () => {
      me = await fetchMe();
    },
    restoreTokens: async () => {
      setAccessToken(previousAccessToken);
      if (previousStored !== null) {
        await saveTokens(previousStored.accessToken, previousStored.refreshToken);
      }
    },
    storeTokens: async (accessToken, refreshToken) => {
      setAccessToken(accessToken);
      await saveTokens(accessToken, refreshToken);
    },
    rememberEntry: rememberEntryRole,
    clearCaches: () => {
      sharedQueryClient.clear();
      clearCertificationsCache();
    },
  });
  return { session: session as unknown as TokenResponse, me: me! };
}

export async function switchAccount(target: SwitchSide): Promise<TokenResponse> {
  return (await switchAccountWithProfile(target)).session;
}

export async function fetchMe(): Promise<UserMe> {
  // No fallback identity: a failed /me must surface as an error. A fabricated
  // SUPER_ADMIN with ['*'] here would hand every permission to an unauthenticated
  // client; the server is the only source of roles and permissions.
  return (await apiFetchCurrentUser()) as unknown as UserMe;
}

/**
 * True when a token exists to authenticate a call: the API client's in-memory
 * access token, or a stored session the client can refresh from. Used to hold
 * the warehouse permission fetch until a token exists (see
 * roles/admin/permissions/useWarehousePermissions) and by `logout` below.
 */
export async function hasSessionCredentials(): Promise<boolean> {
  if (getAccessToken() !== null) return true;
  return (await getStoredAccessToken()) !== null;
}

export async function fetchApplicationStatus(
  applicationId: string,
): Promise<ApplicationStatusResponse> {
  return await request<ApplicationStatusResponse>(`/farmers/applications/${applicationId}/status`);
}

export async function logout(): Promise<void> {
  try {
    // Nothing left to revoke (a second sign-out, or one after a failed
    // refresh already cleared the session): a tokenless POST /auth/logout
    // would only 401 into the refresh path and fire the auth-failure handler.
    if (await hasSessionCredentials()) {
      // Revoke this device's push token while the access token is still
      // valid (no-op when push was never registered / Firebase unconfigured).
      await unregisterPushForSession();
      await apiLogout();
    }
  } catch {
    // Ignore network error on logout — the user must always be able to log
    // out locally even if the server call fails (see customer role's logout
    // for the same pattern).
  } finally {
    setAccessToken(null);
    // The next account on this device must not see this farmer's certificates.
    clearCertificationsCache();
    // BR-135: the next sign-in on this device chooses its own entry.
    await forgetEntryRole();
    await clearTokens();
  }
}
