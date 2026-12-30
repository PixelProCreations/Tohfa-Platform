import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { type RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { loadRbac } from '../../rbac/loadRbac.js';
import { effectiveGrant } from '../../rbac/grantOverrides.js';
import {
  roleAssignmentSchema,
  signOAuthLinkToken,
  signTokenPair,
  verifyOAuthLinkToken,
  verifyRefreshToken,
} from '../../auth/jwt.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { markTokensInvalidBefore } from '../../auth/tokenInvalidation.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { config } from '../../config.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { authProfileRepo, authRepo, type AuthRepo, type OAuthIdentityRow, type UserRow } from './auth.repo.js';
import { oauthProviderClient, type OAuthProfile, type OAuthProviderClient } from './oauth.providers.js';
import { onboardingFieldsByUserId } from './customerOtp.repo.js';
import { profileCompleteness } from '../customer-profile/customer-profile.completeness.js';
import { otpProvider, type OtpProvider } from './otp/index.js';
import { farmerApplicationsRepo } from '../farmer-applications/farmer-applications.repo.js';
import type {
  ChangePasswordBody,
  ForgotPasswordBody,
  LoginBody,
  OAuthLinkBody,
  OAuthLoginBody,
  OAuthProviderCode,
  RegisterCustomerBody,
  ResetPasswordBody,
  OtpIssueInput,
  SetPasswordBody,
  SwitchRoleBody,
  UpdateMeBody,
  VerifyOtpBody,
} from './auth.schema.js';

/**
 * BR-142.3 (no enumeration): login for an unknown mobile, or for an account without a password,
 * must cost the same bcrypt work as a wrong password. Without this, those 401s answered ~250 ms
 * faster, which reveals which numbers hold a password-bearing account despite the identical body.
 * Hashed once, lazily, at the same cost as real passwords so the compare takes the same time.
 */
let timingEqualizerHash: Promise<string> | undefined;
function timingEqualizer(): Promise<string> {
  timingEqualizerHash ??= bcrypt.hash(crypto.randomUUID(), 12);
  return timingEqualizerHash;
}

function hashValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function toProviderCode(provider: OAuthProviderCode): 'GOOGLE' | 'FACEBOOK' {
  return provider === 'google' ? 'GOOGLE' : 'FACEBOOK';
}

/**
 * Translate the UNIQUE(provider, provider_subject_id) / UNIQUE(user_id,
 * provider) violation into a domain error. Mirrors the same pattern in
 * counter-offers.service.ts: the database is the backstop against a
 * concurrent double-link, the service turns its 23505 into a 409 instead of
 * a 500.
 */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

/**
 * BR-67: allow-list of what a user may see about their own session. `isCurrent`
 * is intentionally absent: the access token carries no session id, so there is
 * no honest way to say which session the caller is on.
 */
export interface MySessionResponse {
  id: string;
  platform: 'ios' | 'android' | 'web' | null;
  userAgent: string | null;
  issuedAt: string;
  lastSeenAt: string | null;
  lastSeenIp: string | null;
  expiresAt: string;
  isCurrent: boolean;
}

/** A user has a handful of sessions; this only bounds a pathological account. */
const MY_SESSIONS_LIMIT = 50;

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface IssuedRole {
  code: RoleCode;
  warehouseId?: string | undefined;
  zoneId?: string | undefined;
}

/** A role code the access token schema accepts, or undefined for anything else. */
function asRoleCode(value: string | undefined): RoleCode | undefined {
  const parsed = roleAssignmentSchema.shape.code.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The assignments a session narrowed to `roleCode` may carry, or null when the
 * account does not hold it. Held means a live `user_roles` row (BR-135); an
 * account with no role rows at all falls back to its `user_type`, exactly as
 * it always signed in. A role row set that lacks the role is NOT rescued by
 * `user_type` any more: that issued a session for a role the account no longer
 * holds (BR-262).
 */
function heldAssignments(user: UserRow, assignments: IssuedRole[], roleCode: string): IssuedRole[] | null {
  const held = assignments.filter((r) => r.code === roleCode);
  if (held.length > 0) return held;
  const legacy = asRoleCode(roleCode);
  if (assignments.length === 0 && legacy !== undefined && user.user_type === roleCode) {
    return [{ code: legacy, warehouseId: undefined, zoneId: undefined }];
  }
  return null;
}

async function liveFarmerId(db: Executor, userId: string): Promise<string | null> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM farmers WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1`,
    [userId],
  );
  return res.rows[0]?.id ?? null;
}

async function customerIdOf(db: Executor, userId: string): Promise<string | null> {
  const res = await db.query<{ id: string }>(`SELECT id FROM customers WHERE user_id = $1 LIMIT 1`, [userId]);
  return res.rows[0]?.id ?? null;
}

/**
 * The farmerId / customerId an access token carries. Unchanged for a session
 * that holds every role. A session bound to CUSTOMER never carries a farmerId
 * (BR-16: the customer side is farm-anonymous) and one bound to FARMER never
 * carries a customerId (BR-262), whatever the account's `user_type` says.
 */
async function sessionIdentityIds(
  db: Executor,
  user: UserRow,
  roles: IssuedRole[],
  boundRole: RoleCode | undefined,
): Promise<{ farmerId: string | null; customerId: string | null }> {
  const wantsFarmer =
    boundRole !== 'CUSTOMER' && (user.user_type === 'FARMER' || roles.some((r) => r.code === 'FARMER'));
  const wantsCustomer =
    boundRole !== 'FARMER' && (user.user_type === 'CUSTOMER' || roles.some((r) => r.code === 'CUSTOMER'));
  return {
    farmerId: wantsFarmer ? await liveFarmerId(db, user.id) : null,
    customerId: wantsCustomer ? await customerIdOf(db, user.id) : null,
  };
}

export interface SendOtpOptions {
  /**
   * When true and purpose === 'LOGIN', rejects with 404 NOT_FOUND before issuing
   * or delivering an OTP if no user account or live farmer application exists for
   * the mobile number. Used by the public POST /auth/otp/send login flow so users
   * learn at login time rather than after entering an OTP.
   */
  requireAccountForLogin?: boolean;
}

export interface AuthService {
  registerCustomer(input: RegisterCustomerBody): Promise<unknown>;
  sendOtp(input: OtpIssueInput, options?: SendOtpOptions): Promise<unknown>;
  verifyOtp(input: VerifyOtpBody, ip?: string, userAgent?: string): Promise<unknown>;
  login(input: LoginBody, ip?: string, userAgent?: string): Promise<unknown>;
  refreshToken(refreshTokenString: string): Promise<unknown>;
  /**
   * BR-262: re-issue the caller's session for another role the account holds
   * (FARMER <-> CUSTOMER). New session and token pair; the calling session is
   * revoked. 403 ROLE_NOT_HELD when the account does not hold the role.
   */
  switchRole(actor: Actor, input: SwitchRoleBody, ip?: string, userAgent?: string): Promise<unknown>;
  logout(actor: Actor): Promise<void>;
  forgotPassword(input: ForgotPasswordBody): Promise<unknown>;
  resetPassword(input: ResetPasswordBody): Promise<void>;
  changePassword(actor: Actor, input: ChangePasswordBody): Promise<void>;
  /** BR-142: set the FIRST password of an account that has none; 409 PASSWORD_ALREADY_SET otherwise. */
  setInitialPassword(scope: ResolvedScope, input: SetPasswordBody): Promise<void>;
  terminateSession(actor: Actor, sessionId: string): Promise<void>;
  getMe(actor: Actor): Promise<unknown>;
  /** BR-82: edit own fullName / preferredLocale. Returns the GET /auth/me shape. */
  updateMyProfile(scope: ResolvedScope, input: UpdateMeBody): Promise<unknown>;
  listMySessions(actor: Actor): Promise<MySessionResponse[]>;
  loginWithOAuth(
    provider: OAuthProviderCode,
    input: OAuthLoginBody,
    ip?: string,
    userAgent?: string,
  ): Promise<unknown>;
  linkOAuthIdentity(actor: Actor, input: OAuthLinkBody): Promise<unknown>;
  unlinkOAuthIdentity(actor: Actor, provider: OAuthProviderCode): Promise<void>;
}

/** The GET /auth/me response; PATCH /auth/me answers with the same shape. */
async function buildMe(repo: AuthRepo, db: Executor, userId: string, actor?: Actor): Promise<unknown> {
  const user = await repo.findUserById(db, userId);
  if (user === null) {
    throw new AppError('UNAUTHENTICATED', { detail: 'User not found.' });
  }

  const roles = await repo.getUserRoles(db, user.id);
  const dbPermissions = await repo.getUserPermissions(db, user.id);

  const roleCodes = new Set<string>();
  for (const r of roles) {
    roleCodes.add(r.role_code);
  }
  if (actor?.roles) {
    for (const r of actor.roles) {
      roleCodes.add(r.code);
    }
  }

  // BR-auth: flat permission codes the user's roles are granted. BR-300: the EFFECTIVE grant
  // (an in-app override when one is loaded, else docs/rbac.json), so a removed grant disappears
  // from the client's permission list exactly when the server starts refusing it.
  const rbac = loadRbac();
  const knownRoles = new Set<string>(rbac.rolesByCode.keys());
  const permissionsSet = new Set<string>(dbPermissions.filter((code) => rbac.byCode.has(code)));
  for (const roleCode of roleCodes) {
    if (!knownRoles.has(roleCode)) continue;
    for (const perm of rbac.document.permissions) {
      const grant = effectiveGrant(perm.code, roleCode as RoleCode);
      if (grant !== ScopeLevel.NONE) {
        permissionsSet.add(perm.code);
      }
    }
  }

  const permissions = Array.from(permissionsSet).sort();

  const effectiveRoles = roles.length > 0
    ? roles.map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        warehouseName: r.warehouse_name ?? undefined,
        zoneId: r.zone_id ?? undefined,
        zoneName: r.zone_name ?? undefined,
      }))
    : (actor?.roles ?? []).map((r) => ({
        code: r.code,
        warehouseId: r.warehouseId ?? undefined,
        warehouseName: undefined,
        zoneId: r.zoneId ?? undefined,
        zoneName: undefined,
      }));

  // BR-205: customers also learn whether onboarding is done; other user types are unchanged.
  const completeness =
    user.user_type === 'CUSTOMER'
      ? profileCompleteness({
          fullName: user.full_name,
          ...((await onboardingFieldsByUserId(db, user.id)) ?? { age: null, gender: null, harvestPreferences: [] }),
        })
      : undefined;

  return {
    id: user.id,
    sessionId: actor?.sessionId ?? null,
    fullName: user.full_name,
    mobile: user.mobile,
    email: user.email,
    userType: user.user_type,
    preferredLocale: user.preferred_locale,
    status: user.status,
    createdAt: user.created_at.toISOString(),
    lastLoginAt: user.last_login_at === null ? null : user.last_login_at.toISOString(),
    // BR-142: derived from the existing column, never the hash itself. The
    // mobile app routes an account without a password to Create Password.
    hasPassword: user.password_hash !== null,
    ...completeness,
    // HEAD's effectiveRoles maps the same DB rows Dev mapped inline, and falls
    // back to the token's roles when the user has no persisted role rows.
    roles: effectiveRoles,
    permissions,
  };
}

export function createAuthService(
  repo: AuthRepo = authRepo,
  oauthClient: OAuthProviderClient = oauthProviderClient,
  otp: OtpProvider = otpProvider,
  findLiveApplicationByMobile: (mobile: string) => Promise<{ id: string } | null> = (mobile) =>
    farmerApplicationsRepo.findLiveByMobile(pool, mobile),
): AuthService {
  return {
    async registerCustomer(input) {
      const existingMobile = await repo.findUserByMobile(pool, input.mobile);
      if (existingMobile !== null) {
        throw new AppError('CONFLICT', {
          detail: 'Mobile number is already registered.',
        });
      }

      if (input.email !== undefined) {
        const existingEmail = await repo.findUserByEmail(pool, input.email);
        if (existingEmail !== null) {
          throw new AppError('CONFLICT', {
            detail: 'Email address is already in use.',
          });
        }
      }

      const passwordHash = await bcrypt.hash(input.password, 12);

      const user = await repo.createCustomerUser(pool, {
        mobile: input.mobile,
        fullName: input.fullName,
        email: input.email,
        passwordHash,
        preferredLocale: input.preferredLocale,
        status: 'ACTIVE',
      });

      // Generate initial verification OTP
      const otpRes = (await this.sendOtp({
        mobile: input.mobile,
        purpose: 'REGISTRATION',
      })) as {
        challengeId: string;
        expiresAt: string;
        resendAvailableAt: string;
        attemptsRemaining?: number;
        _mockCode?: string;
      };

      return {
        userId: user.id,
        status: 'PENDING_OTP',
        challengeId: otpRes.challengeId,
        otpExpiresAt: otpRes.expiresAt,
        resendAvailableAt: otpRes.resendAvailableAt,
        attemptsRemaining: otpRes.attemptsRemaining ?? config.OTP_MAX_ATTEMPTS,
        ...(otpRes._mockCode !== undefined ? { _mockCode: otpRes._mockCode } : {}),
      };
    },

    async sendOtp(input, options) {
      const user = await repo.findUserByMobile(pool, input.mobile);

      if (options?.requireAccountForLogin && input.purpose === 'LOGIN' && user === null) {
        const liveApp = await findLiveApplicationByMobile(input.mobile);
        if (liveApp === null) {
          // BR-142 item 6 (owner decision 2026-12-11): this farmer/admin login send deliberately
          // tells the user to check the number. The customer send (BR-153g) stays uniform.
          throw new AppError('NOT_FOUND', {
            detail: 'Please check the mobile number. No TOHFA account was found for it.',
          });
        }
      }

      const latest = await repo.findLatestOtp(pool, input.mobile, input.purpose);
      const now = Date.now();

      if (latest !== null) {
        const lastSentTime = new Date(latest.last_sent_at).getTime();
        const elapsedSeconds = Math.floor((now - lastSentTime) / 1000);
        const cooldownSeconds = config.OTP_RESEND_SECONDS; // 60s per BR-32

        if (elapsedSeconds < cooldownSeconds) {
          throw new AppError('OTP_RESEND_TOO_SOON', {
            status: 429,
            detail: `Please wait ${cooldownSeconds - elapsedSeconds}s before requesting a new OTP.`,
            meta: {
              secondsRemaining: cooldownSeconds - elapsedSeconds,
              resendAvailableAt: new Date(lastSentTime + cooldownSeconds * 1000).toISOString(),
            },
          });
        }
      }

      // BR-225: the configured provider makes the code (local) or owns it
      // (Twilio Verify). Either way only a hash reaches the challenge row.
      const issued = otp.issue(input.mobile);

      const expiresAt = new Date(now + config.OTP_TTL_SECONDS * 1000);
      const resendAvailableAt = new Date(now + config.OTP_RESEND_SECONDS * 1000);

      const challenge = await repo.createOtpVerification(pool, {
        userId: user?.id,
        mobile: input.mobile,
        purpose: input.purpose,
        codeHash: issued.codeHash,
        maxAttempts: config.OTP_MAX_ATTEMPTS, // 3 per BR-32
        expiresAt,
      });

      // The challenge is already persisted at this point, so the BR-32 resend
      // cooldown applies even when delivery fails. But the caller must be told
      // delivery failed (the provider throws an AppError) rather than being
      // left thinking a text is on its way when none was ever sent.
      await issued.deliver();

      return {
        challengeId: challenge.id,
        expiresAt: expiresAt.toISOString(),
        resendAvailableAt: resendAvailableAt.toISOString(),
        attemptsRemaining: challenge.max_attempts,
        // Only the local provider over the mock SMS transport (or tests) sets this.
        ...(issued.mockCode !== undefined ? { _mockCode: issued.mockCode } : {}),
      };
    },

    async verifyOtp(input, ip, userAgent) {
      const challenge = await repo.findOtpById(pool, input.challengeId);
      if (challenge === null) {
        throw new AppError('NOT_FOUND', { detail: 'OTP challenge not found.' });
      }

      const now = new Date();
      if (challenge.consumed_at !== null) {
        throw new AppError('OTP_INVALID', { status: 400, detail: 'OTP challenge has already been used.' });
      }

      if (challenge.locked_at !== null || challenge.attempts >= challenge.max_attempts) {
        throw new AppError('OTP_LOCKED', {
          status: 429,
          detail: 'OTP challenge is locked due to too many failed attempts.',
        });
      }

      if (new Date(challenge.expires_at).getTime() < now.getTime()) {
        throw new AppError('OTP_EXPIRED', { status: 400, detail: 'OTP challenge has expired.' });
      }

      // BR-225: the provider decides correctness; BR-32 counting stays here.
      const codeOk = await otp.check({ mobile: challenge.mobile, code: input.code, codeHash: challenge.code_hash });
      if (!codeOk) {
        const newAttempts = challenge.attempts + 1;
        const shouldLock = newAttempts >= challenge.max_attempts;
        await repo.incrementOtpAttempts(pool, challenge.id, shouldLock);

        if (shouldLock) {
          throw new AppError('OTP_LOCKED', {
            status: 429,
            detail: 'OTP challenge is locked due to 3 failed attempts (BR-32).',
          });
        }

        throw new AppError('OTP_INVALID', {
          status: 401,
          detail: 'Invalid OTP code.',
          meta: {
            attemptsRemaining: challenge.max_attempts - newAttempts,
          },
        });
      }

      // Mark challenge consumed
      await repo.consumeOtp(pool, challenge.id);

      // BR-39: verify the linkToken (if any) up front — a bad/expired/tampered
      // token must fail loudly (OAUTH_LINK_TOKEN_INVALID) rather than silently
      // skipping the link the client asked for.
      const linkedIdentity = input.linkToken !== undefined ? verifyOAuthLinkToken(input.linkToken) : null;

      // Find or activate user
      let user = challenge.user_id !== null ? await repo.findUserById(pool, challenge.user_id) : null;
      if (user === null) {
        user = await repo.findUserByMobile(pool, challenge.mobile);
      }

      let oauthProfile: Omit<OAuthProfile, 'subjectId'> | undefined;

      if (user === null) {
        if (linkedIdentity === null) {
          const liveApp = await findLiveApplicationByMobile(challenge.mobile);
          return {
            verified: true,
            mobile: challenge.mobile,
            purpose: challenge.purpose,
            ...(liveApp !== null ? { applicationId: liveApp.id } : {}),
          };
        }

        // BR-39: brand-new mobile number + a verified OAuth profile — create
        // the account and link the identity atomically (same transaction),
        // so a crash between the two steps can never leave an unlinked
        // orphan account or a linked identity with no user behind it. The
        // account goes straight to ACTIVE: the OTP that proves the phone
        // number just succeeded in this very call, so there is no separate
        // activation step left to run.
        const created = linkedIdentity;
        user = await withTransaction(async (tx) => {
          const newUser = await repo.createCustomerUser(tx, {
            mobile: challenge.mobile,
            // Whatever of these Google/Facebook actually gave us. Falling
            // back to the email (then a generic label) rather than leaving
            // full_name blank keeps the NOT NULL column happy; the client
            // still collects/edits the real name on Step 1 of registration.
            fullName: created.fullName ?? created.email ?? 'TOHFA User',
            email: created.email,
            passwordHash: null,
            preferredLocale: 'en',
            status: 'ACTIVE',
          });

          try {
            await repo.createOAuthIdentity(tx, {
              userId: newUser.id,
              provider: created.provider,
              providerSubjectId: created.providerSubjectId,
              email: created.email,
            });
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new AppError('OAUTH_IDENTITY_ALREADY_LINKED', {
                detail: 'This social account is already linked to a different TOHFA account.',
              });
            }
            throw error;
          }

          await writeAuditLog(tx, {
            actorId: newUser.id,
            actionCode: 'auth.oauth.link',
            entityType: 'oauth_identity',
            entityId: null,
            after: { provider: created.provider, viaOtpVerify: true, newAccount: true },
          });

          return newUser;
        });

        oauthProfile = {
          fullName: linkedIdentity.fullName,
          email: linkedIdentity.email,
          photoUrl: linkedIdentity.photoUrl,
        };
      } else if (linkedIdentity !== null) {
        // BR-39: an existing account — link the identity to IT rather than
        // creating a duplicate account.
        const existingLink = await repo.findOAuthIdentity(
          pool,
          linkedIdentity.provider,
          linkedIdentity.providerSubjectId,
        );

        if (existingLink !== null && existingLink.user_id !== user.id) {
          throw new AppError('OAUTH_IDENTITY_ALREADY_LINKED', {
            detail: 'This social account is already linked to a different TOHFA account.',
          });
        }

        if (existingLink === null) {
          const targetUserId = user.id;
          await withTransaction(async (tx) => {
            let row: OAuthIdentityRow;
            try {
              row = await repo.createOAuthIdentity(tx, {
                userId: targetUserId,
                provider: linkedIdentity.provider,
                providerSubjectId: linkedIdentity.providerSubjectId,
                email: linkedIdentity.email,
              });
            } catch (error) {
              if (isUniqueViolation(error)) {
                throw new AppError('OAUTH_IDENTITY_ALREADY_LINKED', {
                  detail: 'This social account is already linked to a different TOHFA account.',
                });
              }
              throw error;
            }

            await writeAuditLog(tx, {
              actorId: targetUserId,
              actionCode: 'auth.oauth.link',
              entityType: 'oauth_identity',
              entityId: row.id,
              after: { provider: linkedIdentity.provider, viaOtpVerify: true, newAccount: false },
            });
          });
        }

        oauthProfile = {
          fullName: linkedIdentity.fullName,
          email: linkedIdentity.email,
          photoUrl: linkedIdentity.photoUrl,
        };
      }

      if (user.status === 'PENDING') {
        await repo.updateUserStatus(pool, user.id, 'ACTIVE');
        user.status = 'ACTIVE';
      }

      // Create session and JWT pair
      const roles = await repo.getUserRoles(pool, user.id);
      const roleAssignments = roles.map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        zoneId: r.zone_id ?? undefined,
      }));

      let effectiveRoles = roleAssignments;
      if (effectiveRoles.length === 0) {
        if (user.user_type === 'FARMER') {
          effectiveRoles = [
            {
              code: 'FARMER' as RoleCode,
              warehouseId: undefined,
              zoneId: undefined,
            },
          ];
        } else {
          effectiveRoles = [
            {
              code: 'CUSTOMER' as RoleCode,
              warehouseId: undefined,
              zoneId: undefined,
            },
          ];
        }
      }


      let farmerId: string | null = null;
      let customerId: string | null = null;
      if (user.user_type === 'FARMER' || effectiveRoles.some((r) => r.code === 'FARMER')) {
        const farmerRes = await pool.query<{ id: string }>(
          `SELECT id FROM farmers WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1`,
          [user.id],
        );
        farmerId = farmerRes.rows[0]?.id ?? null;
      }
      if (user.user_type === 'CUSTOMER' || effectiveRoles.some((r) => r.code === 'CUSTOMER')) {
        const customerRes = await pool.query<{ id: string }>(
          `SELECT id FROM customers WHERE user_id = $1 LIMIT 1`,
          [user.id],
        );
        customerId = customerRes.rows[0]?.id ?? null;
      }

      const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const session = await repo.createSession(pool, {
        userId: user.id,
        expiresAt: sessionExpiresAt,
        ip,
        userAgent,
      });

      const tokenPair = signTokenPair(
        {
          sub: user.id,
          roles: effectiveRoles,
          farmerId,
          customerId,
        },
        {
          sub: user.id,
          jti: session.id,
        },
      );


      const refreshTokenHash = hashValue(tokenPair.refreshToken);
      await repo.createRefreshToken(pool, {
        sessionId: session.id,
        userId: user.id,
        tokenHash: refreshTokenHash,
        expiresAt: sessionExpiresAt,
      });

      await repo.updateUserLastLogin(pool, user.id);

      return {
        accessToken: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        tokenType: 'Bearer',
        expiresIn: 900,
        requiresRoleSelection: false,
        user: {
          id: user.id,
          fullName: user.full_name,
          userType: user.user_type,
          roles: roleAssignments,
          preferredLocale: user.preferred_locale,
        },
        // BR-39: additive/optional — lets the mobile client prefill Step 1 of
        // its registration stepper without a second API call. Absent on a
        // plain mobile+OTP verify (no linkToken was presented).
        ...(oauthProfile !== undefined ? { oauthProfile } : {}),
      };
    },

    async login(input, ip, userAgent) {
      const user = await repo.findUserByMobile(pool, input.mobile);
      if (user === null || user.password_hash === null) {
        await bcrypt.compare(input.password, await timingEqualizer());
        throw new AppError('UNAUTHENTICATED', { detail: 'Invalid mobile or password. An account without a password signs in with OTP.' });
      }

      if (user.status === 'DISABLED') {
        throw new AppError('FORBIDDEN', { detail: 'Account has been disabled.' });
      }

      const passwordValid = await bcrypt.compare(input.password, user.password_hash);
      if (!passwordValid) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Invalid mobile or password. An account without a password signs in with OTP.' });
      }

      const roles = await repo.getUserRoles(pool, user.id);
      const roleAssignments = roles.map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        zoneId: r.zone_id ?? undefined,
      }));

      // If user has multiple roles and didn't specify one, ask client to select
      if (roleAssignments.length > 1 && input.roleCode === undefined) {
        return {
          requiresRoleSelection: true,
          availableRoles: roleAssignments,
        };
      }

      let effectiveRoles: IssuedRole[] = roleAssignments;
      // BR-262: a login completed with roleCode is bound to that role, so a
      // refresh cannot widen it back to every role the account holds.
      let boundRole: RoleCode | undefined;
      if (input.roleCode !== undefined) {
        const held = heldAssignments(user, roleAssignments, input.roleCode);
        if (held === null) {
          throw new AppError('UNAUTHENTICATED', {
            detail: `User does not hold the ${input.roleCode} role.`,
          });
        }
        effectiveRoles = held;
        boundRole = asRoleCode(input.roleCode);
      } else if (effectiveRoles.length === 0) {
        effectiveRoles = [
          {
            code: (user.user_type === 'FARMER' ? 'FARMER' : 'CUSTOMER') as RoleCode,
            warehouseId: undefined,
            zoneId: undefined,
          },
        ];
      }

      const { farmerId, customerId } = await sessionIdentityIds(pool, user, effectiveRoles, boundRole);

      const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS);
      const session = await repo.createSession(pool, {
        userId: user.id,
        deviceId: input.deviceId,
        platform: input.platform,
        ip,
        userAgent,
        expiresAt: sessionExpiresAt,
      });

      const tokenPair = signTokenPair(
        {
          sub: user.id,
          roles: effectiveRoles,
          farmerId,
          customerId,
        },
        {
          sub: user.id,
          jti: session.id,
          ...(boundRole === undefined ? {} : { roleCode: boundRole }),
        },
      );

      const refreshTokenHash = hashValue(tokenPair.refreshToken);
      await repo.createRefreshToken(pool, {
        sessionId: session.id,
        userId: user.id,
        tokenHash: refreshTokenHash,
        expiresAt: sessionExpiresAt,
      });

      await repo.updateUserLastLogin(pool, user.id);

      return {
        accessToken: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        tokenType: 'Bearer',
        expiresIn: 900,
        requiresRoleSelection: false,
        user: {
          id: user.id,
          fullName: user.full_name,
          userType: user.user_type,
          roles: effectiveRoles,
          preferredLocale: user.preferred_locale,
        },
      };
    },

    async refreshToken(refreshTokenString) {
      const payload = verifyRefreshToken(refreshTokenString);
      const tokenHash = hashValue(refreshTokenString);

      const storedToken = await repo.findRefreshTokenByHash(pool, tokenHash);
      if (storedToken === null || storedToken.revoked_at !== null) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Refresh token is invalid or has been revoked.' });
      }

      // Replay / theft detection: if token was already used, revoke the entire session family!
      if (storedToken.used_at !== null) {
        await repo.revokeSessionTokenFamily(pool, storedToken.session_id, 'TOKEN_REUSE_DETECTED');
        throw new AppError('UNAUTHENTICATED', {
          detail: 'Token reuse detected. All sessions in this family have been terminated.',
        });
      }

      if (new Date(storedToken.expires_at).getTime() < Date.now()) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Refresh token has expired.' });
      }

      const session = await repo.findSessionById(pool, storedToken.session_id);
      if (session === null || session.revoked_at !== null) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Session has been revoked.' });
      }

      const user = await repo.findUserById(pool, payload.sub);
      if (user === null || user.status === 'DISABLED') {
        throw new AppError('UNAUTHENTICATED', { detail: 'User is inactive or disabled.' });
      }

      const roles = await repo.getUserRoles(pool, user.id);
      const roleAssignments = roles.map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        zoneId: r.zone_id ?? undefined,
      }));

      // BR-262: a session narrowed to one role (login with roleCode, customer
      // OTP sign-in, a role switch) stays that role. The roles are still re-read
      // from the database, so a role the account has lost ends the session here
      // instead of being re-issued.
      const boundRole = payload.roleCode;
      let issuedRoles: IssuedRole[] =
        roleAssignments.length > 0 ? roleAssignments : [{ code: 'CUSTOMER' as RoleCode }];
      if (boundRole !== undefined) {
        const held = heldAssignments(user, roleAssignments, boundRole);
        if (held === null) {
          throw new AppError('UNAUTHENTICATED', {
            detail: 'The role this session was issued for is no longer held. Please sign in again.',
          });
        }
        issuedRoles = held;
      }

      // An unbound session looks its ids up from the role rows, as it always did
      // (not from the CUSTOMER placeholder above).
      const { farmerId, customerId } = await sessionIdentityIds(
        pool,
        user,
        boundRole === undefined ? roleAssignments : issuedRoles,
        boundRole,
      );

      const newPair = signTokenPair(
        {
          sub: user.id,
          roles: issuedRoles,
          farmerId,
          customerId,
        },
        {
          sub: user.id,
          jti: session.id,
          ...(boundRole === undefined ? {} : { roleCode: boundRole }),
        },
      );

      const newTokenHash = hashValue(newPair.refreshToken);
      const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      const rotated = await withTransaction((tx) =>
        repo.rotateRefreshToken(tx, storedToken.id, {
          sessionId: session.id,
          userId: user.id,
          tokenHash: newTokenHash,
          expiresAt: sessionExpiresAt,
        }),
      );
      if (rotated === null) {
        // A concurrent request consumed this token between our read and our claim: that
        // is reuse, treated exactly like the sequential case above.
        await repo.revokeSessionTokenFamily(pool, storedToken.session_id, 'TOKEN_REUSE_DETECTED');
        throw new AppError('UNAUTHENTICATED', {
          detail: 'Token reuse detected. All sessions in this family have been terminated.',
        });
      }

      return {
        accessToken: newPair.accessToken,
        refreshToken: newPair.refreshToken,
        tokenType: 'Bearer',
        expiresIn: 900,
      };
    },

    async switchRole(actor, input, ip, userAgent) {
      // The session being switched must still be live: a revoked session's
      // access token (valid until it expires) must not mint a fresh session.
      const current = actor.sessionId === undefined ? null : await repo.findSessionById(pool, actor.sessionId);
      if (
        current === null ||
        current.user_id !== actor.userId ||
        current.revoked_at !== null ||
        new Date(current.expires_at).getTime() < Date.now()
      ) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Session has been revoked. Please sign in again.' });
      }

      const user = await repo.findUserById(pool, actor.userId);
      if (user === null || user.status === 'DISABLED') {
        throw new AppError('UNAUTHENTICATED', { detail: 'User is inactive or disabled.' });
      }

      // BR-262 / BR-135: held means a live role row, never the client's say-so.
      // FARMER additionally needs a live farmers row, the same row the token's
      // farmerId comes from; without it the farmer app has nothing to act on.
      const roleAssignments: IssuedRole[] = (await repo.getUserRoles(pool, user.id)).map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        zoneId: r.zone_id ?? undefined,
      }));
      const held = heldAssignments(user, roleAssignments, input.roleCode);
      const roleCode = input.roleCode as RoleCode;
      const ids = held === null ? null : await sessionIdentityIds(pool, user, held, roleCode);
      if (held === null || ids === null || (roleCode === 'FARMER' && ids.farmerId === null)) {
        throw new AppError('ROLE_NOT_HELD', {
          detail: `This account does not hold the ${input.roleCode} role.`,
        });
      }

      const fromRoles = actor.roles.map((r) => r.code);
      const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS);

      // One transaction: atomically verify the old session is still live and
      // revoke its token family BEFORE creating the new session, so two concurrent
      // switches with the same access token cannot both mint sessions. The new
      // session, its refresh token, the old session's revocation and the audit
      // row commit together or not at all.
      const tokenPair = await withTransaction(async (tx) => {
        if (repo.revokeLiveSessionTokenFamily) {
          const claimed = await repo.revokeLiveSessionTokenFamily(tx, current.id, 'ROLE_SWITCHED');
          if (!claimed) {
            throw new AppError('UNAUTHENTICATED', { detail: 'Session has been revoked. Please sign in again.' });
          }
        } else {
          await repo.revokeSessionTokenFamily(tx, current.id, 'ROLE_SWITCHED');
        }
        const session = await repo.createSession(tx, {
          userId: user.id,
          deviceId: current.device_id ?? undefined,
          platform: current.platform ?? undefined,
          ip,
          userAgent,
          expiresAt: sessionExpiresAt,
        });
        const pair = signTokenPair(
          { sub: user.id, roles: held, farmerId: ids.farmerId, customerId: ids.customerId },
          { sub: user.id, jti: session.id, roleCode },
        );
        await repo.createRefreshToken(tx, {
          sessionId: session.id,
          userId: user.id,
          tokenHash: hashValue(pair.refreshToken),
          expiresAt: sessionExpiresAt,
        });
        await writeAuditLog(tx, {
          actorId: user.id,
          ...(fromRoles[0] === undefined ? {} : { actorRole: fromRoles[0] }),
          actionCode: 'auth.session.switch_role',
          entityType: 'session',
          entityId: session.id,
          before: { sessionId: current.id, roles: fromRoles },
          after: { sessionId: session.id, roleCode, fromRoles },
          ...(ip === undefined ? {} : { ip }),
          ...(userAgent === undefined ? {} : { userAgent }),
        });
        return pair;
      });

      return {
        accessToken: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        tokenType: 'Bearer',
        expiresIn: 900,
        requiresRoleSelection: false,
        user: {
          id: user.id,
          fullName: user.full_name,
          userType: user.user_type,
          roles: held,
          preferredLocale: user.preferred_locale,
        },
      };
    },

    async logout(actor) {
      // openapi /auth/logout: "Revoke the current session". Signing out on one device must not
      // end the user's other sessions; all-session revocation belongs to password change/reset.
      // A token without a session id predates session-bound JWTs, so fall back to the old
      // all-sessions behaviour rather than leaving that token's session alive.
      if (actor.sessionId) {
        await repo.revokeSession(pool, actor.sessionId, actor.userId, 'USER_LOGOUT');
        return;
      }
      await repo.revokeAllUserSessions(pool, actor.userId, actor.userId, 'USER_LOGOUT');
    },

    async forgotPassword(input) {
      return this.sendOtp({
        mobile: input.mobile,
        purpose: 'PASSWORD_RESET',
      });
    },

    async resetPassword(input) {
      const challenge = await repo.findOtpById(pool, input.challengeId);
      if (challenge === null) {
        throw new AppError('NOT_FOUND', { detail: 'OTP challenge not found.' });
      }

      if (challenge.locked_at !== null || challenge.attempts >= challenge.max_attempts) {
        throw new AppError('OTP_LOCKED', { status: 429, detail: 'OTP challenge is locked.' });
      }

      if (challenge.consumed_at !== null) {
        throw new AppError('OTP_INVALID', { status: 400, detail: 'OTP challenge already consumed.' });
      }

      // BR-225: same provider check as /auth/otp/verify.
      const codeOk = await otp.check({ mobile: challenge.mobile, code: input.code, codeHash: challenge.code_hash });
      if (!codeOk) {
        const newAttempts = challenge.attempts + 1;
        const shouldLock = newAttempts >= challenge.max_attempts;
        await repo.incrementOtpAttempts(pool, challenge.id, shouldLock);
        if (shouldLock) {
          throw new AppError('OTP_LOCKED', { status: 429, detail: 'OTP challenge locked after 3 attempts.' });
        }
        throw new AppError('OTP_INVALID', { status: 401, detail: 'Invalid OTP code.' });
      }

      await repo.consumeOtp(pool, challenge.id);

      const user = await repo.findUserByMobile(pool, challenge.mobile);
      if (user !== null) {
        const passwordHash = await bcrypt.hash(input.newPassword, 12);
        await withTransaction(async (tx) => {
          await repo.updateUserPassword(tx, user.id, passwordHash);
          await repo.revokeAllUserSessions(tx, user.id, user.id, 'PASSWORD_RESET_ALL_SESSIONS');
        });
        // Redis isn't part of the Postgres transaction above -- only stamp
        // the invalidation once the password change has actually committed.
        // Closes the gap where an access token issued before the reset would
        // otherwise keep working until it naturally expired (see
        // auth/tokenInvalidation.ts).
        await markTokensInvalidBefore(user.id);
      }
    },

    async changePassword(actor, input) {
      const user = await repo.findUserById(pool, actor.userId);
      if (user === null) {
        // Defensive: an authenticated actor's user row should always exist.
        throw new AppError('NOT_FOUND', { detail: 'User not found.' });
      }

      if (user.password_hash === null) {
        throw new AppError('UNAUTHENTICATED', {
          detail: "This account doesn't have a password set yet. Use 'Forgot password' instead.",
        });
      }

      const valid = await bcrypt.compare(input.currentPassword, user.password_hash);
      if (!valid) {
        throw new AppError('UNAUTHENTICATED', { detail: 'Current password is incorrect.' });
      }

      const passwordHash = await bcrypt.hash(input.newPassword, 12);
      await withTransaction(async (tx) => {
        await repo.updateUserPassword(tx, user.id, passwordHash);
        // Same all-sessions revocation as resetPassword, including the
        // caller's own current session -- a password change is exactly the
        // kind of event that should force every device to re-authenticate.
        await repo.revokeAllUserSessions(tx, user.id, user.id, 'PASSWORD_CHANGED_ALL_SESSIONS');
      });
      // Same reasoning as resetPassword above: stamp AFTER the commit, so an
      // already-issued access token stops working immediately instead of
      // riding out its remaining TTL.
      await markTokensInvalidBefore(user.id);
    },

    async setInitialPassword(scope, input) {
      const user = await repo.findUserById(pool, scope.userId);
      if (user === null) {
        throw new AppError('UNAUTHENTICATED', { detail: 'User not found.' });
      }

      // BR-142: this endpoint only ever sets a FIRST password. Replacing an
      // existing one without proving the old one (or an OTP) would let a stolen
      // access token take the account over, so that stays with
      // /auth/me/change-password and /auth/reset-password.
      if (user.password_hash !== null) {
        throw new AppError('PASSWORD_ALREADY_SET', {
          detail: 'This account already has a password. Use change password or forgot password instead.',
        });
      }

      const passwordHash = await bcrypt.hash(input.newPassword, 12);
      await withTransaction(async (tx) => {
        // The check above is a fast path; this conditional UPDATE is the real
        // guard, so two concurrent requests set the password once.
        const written = await repo.setInitialPassword(tx, user.id, passwordHash);
        if (!written) {
          throw new AppError('PASSWORD_ALREADY_SET', {
            detail: 'This account already has a password. Use change password or forgot password instead.',
          });
        }
        // No session is revoked: the caller has just proved the mobile number
        // by OTP and there was no earlier credential that could have leaked.
        // The audit row names the event only, never password material.
        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: scope.roleCode,
          actionCode: 'auth.password.set_initial',
          entityType: 'user',
          entityId: user.id,
        });
      });
    },

    async terminateSession(actor, sessionId) {
      const session = await repo.findSessionById(pool, sessionId);
      if (session === null) {
        throw new AppError('NOT_FOUND', { detail: 'Session not found.' });
      }

      await repo.revokeSession(pool, sessionId, actor.userId, 'TERMINATED_BY_SUPER_ADMIN');
    },

    async getMe(actor) {
      return buildMe(repo, pool, actor.userId, actor);
    },

    async updateMyProfile(scope, input) {
      // BR-33 / BR-82: mobile and email are locked identity fields. Refused
      // before anything is read or written, so the other fields of the same
      // request are not applied either.
      if ('mobile' in input || 'email' in input) {
        throw new AppError('FIELD_LOCKED', {
          status: 403,
          detail: 'Mobile number and e-mail are locked fields and cannot be modified here (BR-33).',
        });
      }

      await withTransaction(async (tx) => {
        const user = await repo.findUserById(tx, scope.userId);
        if (user === null) {
          throw new AppError('UNAUTHENTICATED', { detail: 'User not found.' });
        }

        // Only what really changes is written and audited; a repeat of the
        // current values is a successful no-op.
        const changed: string[] = [];
        const changes: { fullName?: string; preferredLocale?: 'en' | 'ta' } = {};
        if (input.fullName !== undefined && input.fullName !== user.full_name) {
          changes.fullName = input.fullName;
          changed.push('fullName');
        }
        if (input.preferredLocale !== undefined && input.preferredLocale !== user.preferred_locale) {
          changes.preferredLocale = input.preferredLocale;
          changed.push('preferredLocale');
        }
        if (changed.length === 0) return;

        await authProfileRepo.updateUserProfile(tx, scope.userId, changes);
        // Masked image: field NAMES only. The name itself is personal data and
        // never goes into the audit log.
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'auth.profile.update_own',
          entityType: 'user',
          entityId: scope.userId,
          changedFields: changed,
        });
      });

      return buildMe(repo, pool, scope.userId, {
        userId: scope.userId,
        roles: [{ code: scope.roleCode }],
        farmerId: scope.farmerId ?? null,
        customerId: scope.customerId ?? null,
      });
    },

    async listMySessions(actor) {
      // BR-67: the owner id comes only from the verified token (actor.userId),
      // never from the request, so there is no way to ask for another user's.
      const rows = await repo.listLiveSessionsForUser(pool, actor.userId, MY_SESSIONS_LIMIT);
      return rows.map((row) => ({
        id: row.id,
        platform: row.platform,
        userAgent: row.user_agent,
        issuedAt: row.issued_at.toISOString(),
        lastSeenAt: row.last_seen_at === null ? null : row.last_seen_at.toISOString(),
        lastSeenIp: row.last_seen_ip,
        expiresAt: row.expires_at.toISOString(),
        isCurrent: actor.sessionId !== undefined && row.id === actor.sessionId,
      }));
    },

    async loginWithOAuth(provider, input, ip, userAgent) {
      const providerCode = toProviderCode(provider);
      const profile =
        provider === 'google'
          ? await oauthClient.verifyGoogleToken(input.token)
          : await oauthClient.verifyFacebookToken(input.token);

      const identity = await repo.findOAuthIdentity(pool, providerCode, profile.subjectId);

      if (identity === null) {
        // BR-39: never create or activate an account from an OAuth token
        // alone. Mint a linkToken and hand back the verified profile; the
        // client runs the normal mobile+OTP flow and passes the linkToken to
        // `/auth/otp/verify` to complete the link.
        const linkToken = signOAuthLinkToken({
          provider: providerCode,
          providerSubjectId: profile.subjectId,
          email: profile.email,
          fullName: profile.fullName,
          photoUrl: profile.photoUrl,
        });

        return {
          status: 'NOT_LINKED' as const,
          profile: {
            fullName: profile.fullName,
            email: profile.email,
            photoUrl: profile.photoUrl,
          },
          linkToken,
        };
      }

      const user = await repo.findUserById(pool, identity.user_id);
      if (user === null || user.status === 'DISABLED') {
        throw new AppError('UNAUTHENTICATED', { detail: 'Account is inactive or disabled.' });
      }

      // From here down this mirrors `login`'s role-resolution and
      // session-issuance exactly (same multi-role-selection behaviour,
      // same token pair), just entered via a verified OAuth identity instead
      // of a password.
      const roles = await repo.getUserRoles(pool, user.id);
      const roleAssignments = roles.map((r) => ({
        code: r.role_code,
        warehouseId: r.warehouse_id ?? undefined,
        zoneId: r.zone_id ?? undefined,
      }));

      if (roleAssignments.length > 1 && input.roleCode === undefined) {
        return {
          requiresRoleSelection: true,
          availableRoles: roleAssignments,
        };
      }

      let effectiveRoles: IssuedRole[] = roleAssignments;
      // BR-262: bound to the chosen role across refresh, as in `login`.
      let boundRole: RoleCode | undefined;
      if (input.roleCode !== undefined) {
        const held = heldAssignments(user, roleAssignments, input.roleCode);
        if (held === null) {
          throw new AppError('UNAUTHENTICATED', {
            detail: `User does not hold the ${input.roleCode} role.`,
          });
        }
        effectiveRoles = held;
        boundRole = asRoleCode(input.roleCode);
      } else if (effectiveRoles.length === 0) {
        effectiveRoles = [
          {
            code: (user.user_type === 'FARMER' ? 'FARMER' : 'CUSTOMER') as RoleCode,
            warehouseId: undefined,
            zoneId: undefined,
          },
        ];
      }

      const { farmerId, customerId } = await sessionIdentityIds(pool, user, effectiveRoles, boundRole);

      const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS);
      const session = await repo.createSession(pool, {
        userId: user.id,
        deviceId: input.deviceId,
        platform: input.platform,
        ip,
        userAgent,
        expiresAt: sessionExpiresAt,
      });

      const tokenPair = signTokenPair(
        {
          sub: user.id,
          roles: effectiveRoles,
          farmerId,
          customerId,
        },
        {
          sub: user.id,
          jti: session.id,
          ...(boundRole === undefined ? {} : { roleCode: boundRole }),
        },
      );

      const refreshTokenHash = hashValue(tokenPair.refreshToken);
      await repo.createRefreshToken(pool, {
        sessionId: session.id,
        userId: user.id,
        tokenHash: refreshTokenHash,
        expiresAt: sessionExpiresAt,
      });

      await repo.updateUserLastLogin(pool, user.id);

      return {
        accessToken: tokenPair.accessToken,
        refreshToken: tokenPair.refreshToken,
        tokenType: 'Bearer',
        expiresIn: 900,
        requiresRoleSelection: false,
        user: {
          id: user.id,
          fullName: user.full_name,
          userType: user.user_type,
          roles: effectiveRoles,
          preferredLocale: user.preferred_locale,
        },
      };
    },

    async linkOAuthIdentity(actor, input) {
      const providerCode = toProviderCode(input.provider);
      const profile =
        input.provider === 'google'
          ? await oauthClient.verifyGoogleToken(input.token)
          : await oauthClient.verifyFacebookToken(input.token);

      const existing = await repo.findOAuthIdentity(pool, providerCode, profile.subjectId);
      if (existing !== null && existing.user_id !== actor.userId) {
        throw new AppError('OAUTH_IDENTITY_ALREADY_LINKED', {
          detail: `This ${input.provider} account is already linked to a different TOHFA account.`,
        });
      }
      if (existing !== null) {
        // Idempotent: already linked to this same account, nothing to do.
        return {
          provider: input.provider,
          email: existing.email ?? undefined,
          linkedAt: existing.linked_at.toISOString(),
        };
      }

      const created = await withTransaction(async (tx) => {
        let row: OAuthIdentityRow;
        try {
          row = await repo.createOAuthIdentity(tx, {
            userId: actor.userId,
            provider: providerCode,
            providerSubjectId: profile.subjectId,
            email: profile.email,
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new AppError('OAUTH_IDENTITY_ALREADY_LINKED', {
              detail: `This ${input.provider} account is already linked to a different TOHFA account.`,
            });
          }
          throw error;
        }

        await writeAuditLog(tx, {
          actorId: actor.userId,
          actionCode: 'auth.oauth.link',
          entityType: 'oauth_identity',
          entityId: row.id,
          after: { provider: providerCode, email: profile.email },
        });

        return row;
      });

      return {
        provider: input.provider,
        email: created.email ?? undefined,
        linkedAt: created.linked_at.toISOString(),
      };
    },

    async unlinkOAuthIdentity(actor, provider) {
      const providerCode = toProviderCode(provider);
      await withTransaction(async (tx) => {
        const deleted = await repo.deleteOAuthIdentity(tx, actor.userId, providerCode);
        if (deleted === null) {
          throw new AppError('NOT_FOUND', { detail: 'No linked identity for that provider.' });
        }

        await writeAuditLog(tx, {
          actorId: actor.userId,
          actionCode: 'auth.oauth.unlink',
          entityType: 'oauth_identity',
          entityId: deleted.id,
          before: { provider: providerCode },
        });
      });
    },
  };
}

export const authService = createAuthService();
