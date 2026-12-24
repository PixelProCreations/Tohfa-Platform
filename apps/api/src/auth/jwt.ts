/**
 * JWT issue + verify.
 *
 * Access tokens are short-lived and carry the actor's role assignments so that
 * `requirePermission` can resolve scope without a DB round-trip on every
 * request. Refresh tokens carry nothing but the subject and a token id — the
 * roles are re-read from the database at refresh time, so a revoked role stops
 * working within one access-token lifetime (default 15 minutes). A refresh
 * token may also carry the one role its session was bound to (BR-262).
 */
import { randomUUID } from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { RoleCode } from '@tohfa/shared-types';
import { config } from '../config.js';
import { AppError } from '../http/problem.js';

export const ISSUER = 'tohfa-api';
export const AUDIENCE = 'tohfa-clients';

/** One role assignment. Warehouse/zone are present only for scoped roles. */
export const roleAssignmentSchema = z.object({
  code: z.enum([
    RoleCode.SUPER_ADMIN,
    RoleCode.TOHFA_ADMIN,
    RoleCode.FARMER_ADMIN,
    RoleCode.MAIN_WH_ADMIN,
    RoleCode.SUB_WH_ADMIN,
    RoleCode.FARMER,
    RoleCode.CUSTOMER,
  ]),
  warehouseId: z.string().uuid().optional(),
  zoneId: z.string().uuid().optional(),
});
export type RoleAssignment = z.infer<typeof roleAssignmentSchema>;

const accessPayloadSchema = z.object({
  sub: z.string().min(1),
  typ: z.literal('access'),
  roles: z.array(roleAssignmentSchema).min(1),
  /** Denormalised for convenience; `null` for admin users with no farmer row. */
  farmerId: z.string().uuid().nullable().default(null),
  customerId: z.string().uuid().nullable().default(null),
  sessionId: z.string().uuid().optional(),
  /**
   * Seconds-since-epoch this token was minted, set automatically by
   * `jsonwebtoken` on every `sign()` call. Previously dropped by this schema;
   * kept now so `requireAuth` can ask `tokenInvalidation.ts` whether the
   * token predates a password change/reset for its subject. Never supplied by
   * a caller of `signAccessToken` — see the `Omit<..., 'iat'>` on that
   * function below.
   */
  iat: z.number(),
});
export type AccessPayload = z.infer<typeof accessPayloadSchema>;

const refreshPayloadSchema = z.object({
  sub: z.string().min(1),
  typ: z.literal('refresh'),
  /** Opaque id of the stored refresh-token row, so it can be revoked. */
  jti: z.string().min(1),
  /**
   * Per-issue random id. Optional on verify so refresh tokens minted before it
   * existed stay valid until they expire. See `signRefreshToken`.
   */
  nonce: z.string().min(1).optional(),
  /**
   * BR-262: the one role this session was issued for, when it was narrowed to
   * one (a login completed with `roleCode`, a login of a single-role account,
   * the customer OTP sign-in). Refresh re-reads the roles from the database as
   * before, then keeps only this one, so a session never widens back to every
   * role the account holds. Signed, so the client cannot change it; absent on
   * sessions that were never narrowed (and on tokens minted before it existed),
   * which refresh as they always did.
   */
  roleCode: roleAssignmentSchema.shape.code.optional(),
});
export type RefreshPayload = z.infer<typeof refreshPayloadSchema>;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

function sign(payload: object, ttl: string): string {
  const options: SignOptions = {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: ttl,
  };
  return jwt.sign(payload, config.JWT_SECRET, options);
}

export function signAccessToken(payload: Omit<AccessPayload, 'typ' | 'iat'>): string {
  return sign({ ...payload, typ: 'access' }, config.JWT_ACCESS_TTL);
}

export function signRefreshToken(payload: Omit<RefreshPayload, 'typ' | 'nonce'>): string {
  // `sub`, `jti` (the session id) and `iat` (whole seconds) are the same for every
  // token of a session minted in one second, so without a random `nonce` a refresh
  // in the same second as login (or as the previous refresh) would be byte-identical
  // to the token it replaces and collide on `refresh_tokens.token_hash` (UNIQUE).
  // The nonce makes every issued token, and therefore every stored hash, unique.
  // `roleCode: undefined` is dropped rather than signed as an explicit null.
  const { roleCode, ...rest } = payload;
  return sign(
    { ...rest, ...(roleCode === undefined ? {} : { roleCode }), typ: 'refresh', nonce: randomUUID() },
    config.JWT_REFRESH_TTL,
  );
}

export function signTokenPair(
  access: Omit<AccessPayload, 'typ' | 'iat'>,
  refresh: Omit<RefreshPayload, 'typ' | 'nonce'>,
): TokenPair {
  return {
    accessToken: signAccessToken({
      sessionId: refresh.jti,
      ...access,
    }),
    refreshToken: signRefreshToken(refresh),
  };
}

function verifyRaw(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof decoded === 'string') {
      throw new AppError('UNAUTHENTICATED', { detail: 'Token payload is not an object.' });
    }
    return decoded;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('UNAUTHENTICATED', {
      detail: 'Token is invalid or has expired.',
      cause: error,
    });
  }
}

export function verifyAccessToken(token: string): AccessPayload {
  const parsed = accessPayloadSchema.safeParse(verifyRaw(token));
  if (!parsed.success) {
    throw new AppError('UNAUTHENTICATED', { detail: 'Access token payload is malformed.' });
  }
  return parsed.data;
}

export function verifyRefreshToken(token: string): RefreshPayload {
  const parsed = refreshPayloadSchema.safeParse(verifyRaw(token));
  if (!parsed.success) {
    throw new AppError('UNAUTHENTICATED', { detail: 'Refresh token payload is malformed.' });
  }
  return parsed.data;
}

/**
 * BR-39: a short-lived, single-use, server-signed token identifying which
 * VERIFIED (provider, subject, email, fullName, photoUrl) tuple to link. It
 * carries the caller from `POST /auth/oauth/{provider}`'s `NOT_LINKED`
 * response through the mobile+OTP flow to `POST /auth/otp/verify`, so the
 * client never has to resend the raw Google/Facebook token, and the server
 * never has to trust an unsigned client-supplied provider/subject pair at
 * OTP-verify time. Reuses `JWT_SECRET` rather than provisioning a separate
 * one — it is a JWT like any other token this module issues, just with its
 * own `typ` and a much shorter TTL.
 */
const OAUTH_LINK_TTL = '10m';

const oauthLinkPayloadSchema = z.object({
  typ: z.literal('oauth_link'),
  provider: z.enum(['GOOGLE', 'FACEBOOK']),
  providerSubjectId: z.string().min(1),
  email: z.string().optional(),
  fullName: z.string().optional(),
  photoUrl: z.string().optional(),
});
export type OAuthLinkPayload = z.infer<typeof oauthLinkPayloadSchema>;

export function signOAuthLinkToken(payload: Omit<OAuthLinkPayload, 'typ'>): string {
  return sign({ ...payload, typ: 'oauth_link' }, OAUTH_LINK_TTL);
}

/**
 * Verifies signature, issuer, audience and expiry, all separately from
 * `verifyRaw` — an expired/tampered `linkToken` must surface as
 * `OAUTH_LINK_TOKEN_INVALID`, not the generic `UNAUTHENTICATED` `verifyRaw`
 * throws for access/refresh tokens.
 */
export function verifyOAuthLinkToken(token: string): OAuthLinkPayload {
  let decoded: JwtPayload | string;
  try {
    decoded = jwt.verify(token, config.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
  } catch (error) {
    throw new AppError('OAUTH_LINK_TOKEN_INVALID', {
      detail: 'Link token is invalid, expired, or has been tampered with.',
      cause: error,
    });
  }

  if (typeof decoded === 'string') {
    throw new AppError('OAUTH_LINK_TOKEN_INVALID', { detail: 'Link token payload is not an object.' });
  }

  const parsed = oauthLinkPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new AppError('OAUTH_LINK_TOKEN_INVALID', { detail: 'Link token payload is malformed.' });
  }
  return parsed.data;
}
