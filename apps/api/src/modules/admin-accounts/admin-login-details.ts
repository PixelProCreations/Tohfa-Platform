/**
 * BR-253: the extra details of an admin LOGIN account (login email, alternate mobile, ID proof type
 * and ID proof number, one emergency contact number), shared by both create paths:
 * `POST /admin/accounts` (admin-accounts module) and `POST /admin/sub-warehouse-admins`
 * (warehouse-ops sub-admins module).
 *
 * Kept in one place so the two endpoints cannot drift: the Zod fields, the cross-field checks the
 * schema cannot express (alt mobile vs mobile, the ID number's shape for its type, a number without
 * its type), the SQL and the mapping of the email unique violation to 409 `ADMIN_EMAIL_TAKEN`.
 *
 * Storage:
 *   - the email lives on `users.email`, stored lower-cased. `uq_users_email_live` (0002) already
 *     makes it unique case-insensitively among live (not soft-deleted) users of ANY type, so a
 *     customer's email cannot be reused for an admin either. A DISABLED account keeps its email.
 *   - the other four live on `admin_profiles` (0216, 0217), which every admin login already has.
 *
 * The ID number (user decision 2026-12-09) is accepted IN FULL, normalised (spaces and hyphens
 * removed, upper case), validated against its type, and then reduced to its LAST 4 characters
 * here, in `loginDetailsOf`: the full number never reaches the repo, the database, an audit row or
 * a response. That is the BR-33 (Aadhaar) / BR-53 (bank account) pattern: last 4 kept, no token,
 * no encrypted copy. Full or encrypted storage is an open owner decision.
 *
 * None of these values is logged or copied into an audit image: the create audit row names the
 * provided fields in `changedFields`, never a value.
 */
import { z } from 'zod';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';

export const ADMIN_ID_PROOF_TYPES = ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT'] as const;
export type AdminIdProofType = (typeof ADMIN_ID_PROOF_TYPES)[number];

/**
 * The shape of each ID number after normalising (BR-253). Format checks only: no checksum (the
 * Aadhaar Verhoeff digit is not verified) and no lookup against the issuer.
 */
export const ID_PROOF_NUMBER_PATTERNS: Readonly<Record<AdminIdProofType, RegExp>> = {
  AADHAAR: /^[2-9][0-9]{11}$/,
  PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
  DRIVING_LICENSE: /^[A-Z0-9]{10,20}$/,
  VOTER_ID: /^[A-Z]{3}[0-9]{7}$/,
  PASSPORT: /^[A-Z][0-9]{7}$/,
};

/** Spaces and hyphens removed, upper case: how an ID number is typed is not part of it. */
export function normaliseIdProofNumber(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export function idProofNumberValid(type: AdminIdProofType, normalised: string): boolean {
  return ID_PROOF_NUMBER_PATTERNS[type].test(normalised);
}

/** The only part of an ID number that is ever kept (BR-33 / BR-53 pattern). */
const lastFour = (normalised: string): string => normalised.slice(-4);

/** E.164, the same pattern as the account's own mobile. */
const e164 = z.string().regex(/^\+[1-9][0-9]{7,14}$/, 'Must be a valid E.164 mobile number (+91...)');

/**
 * Spread into both strict create bodies. Every field is optional and nullable (omitted or null is
 * stored NULL); a blank string is 422, never stored as ''.
 */
export const adminLoginDetailsFields = {
  email: z.string().trim().toLowerCase().max(254).email('Must be a valid email address').nullable().optional(),
  altMobile: e164.nullable().optional(),
  idProofType: z.enum(ADMIN_ID_PROOF_TYPES).nullable().optional(),
  /**
   * The FULL number as typed (at most 40 characters); normalised here, checked against its type by
   * the service (`assertLoginDetails`), and reduced to its last 4 by `loginDetailsOf`. The messages
   * never echo it.
   */
  idProofNumber: z
    .string()
    .max(40)
    .transform(normaliseIdProofNumber)
    .pipe(z.string().regex(/^[A-Z0-9]{1,20}$/, 'Must be letters and digits only (spaces and hyphens are ignored).'))
    .nullable()
    .optional(),
  emergencyContactPhone: e164.nullable().optional(),
};

/** Spread into both create responses and the admin account detail. */
export const adminLoginDetailsResponseFields = {
  email: z.string().nullable(),
  altMobile: z.string().nullable(),
  idProofType: z.enum(ADMIN_ID_PROOF_TYPES).nullable(),
  /** The last 4 characters only; the full number is never answered. */
  idProofNumberLast4: z.string().regex(/^[A-Z0-9]{4}$/).nullable(),
  emergencyContactPhone: z.string().nullable(),
};

/** What is stored and answered: the ID number as its last 4 only. */
export interface AdminLoginDetails {
  email: string | null;
  altMobile: string | null;
  idProofType: AdminIdProofType | null;
  idProofNumberLast4: string | null;
  emergencyContactPhone: string | null;
}

/** The parsed request: `idProofNumber` is the full, normalised number. */
export interface AdminLoginDetailsInput {
  email?: string | null | undefined;
  altMobile?: string | null | undefined;
  idProofType?: AdminIdProofType | null | undefined;
  idProofNumber?: string | null | undefined;
  emergencyContactPhone?: string | null | undefined;
}

/**
 * The parsed body's details with every absent one as null, and the ID number reduced to its last 4.
 * Call after `assertLoginDetails`. The full number goes no further than this function.
 */
export function loginDetailsOf(body: AdminLoginDetailsInput): AdminLoginDetails {
  const number = body.idProofNumber ?? null;
  return {
    email: body.email ?? null,
    altMobile: body.altMobile ?? null,
    idProofType: body.idProofType ?? null,
    idProofNumberLast4: number === null ? null : lastFour(number),
    emergencyContactPhone: body.emergencyContactPhone ?? null,
  };
}

/** The NAMES of the details provided, for the audit row's `changedFields`. Never a value. */
export function providedLoginDetailFields(details: AdminLoginDetails): string[] {
  return (Object.keys(details) as Array<keyof AdminLoginDetails>).filter((key) => details[key] !== null);
}

const invalidField = (field: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', { detail: 'One or more fields are invalid.', errors: { [field]: [message] } });

/**
 * The checks a field-by-field schema cannot make (BR-253). Runs before any write.
 *   - the alternate mobile must differ from the account's own mobile;
 *   - an ID number needs its type (a type alone is fine), and must have that type's shape.
 * The messages never echo the number.
 */
export function assertLoginDetails(mobile: string, body: AdminLoginDetailsInput): void {
  const altMobile = body.altMobile ?? null;
  if (altMobile !== null && altMobile === mobile) {
    throw invalidField('body.altMobile', 'Must differ from the account mobile.');
  }
  const number = body.idProofNumber ?? null;
  const type = body.idProofType ?? null;
  if (number !== null && type === null) {
    throw invalidField('body.idProofType', 'Required when idProofNumber is given.');
  }
  if (number !== null && type !== null && !idProofNumberValid(type, number)) {
    throw invalidField('body.idProofNumber', `Not a valid ${type} number.`);
  }
}

export interface AdminLoginDetailsRepo {
  /**
   * Store the details of a just-created admin login (its `admin_profiles` row must exist). Throws
   * the raw pg 23505 (`uq_users_email_live`) when another live user holds the email.
   */
  save(db: Executor, userId: string, details: AdminLoginDetails): Promise<void>;
}

export const adminLoginDetailsRepo: AdminLoginDetailsRepo = {
  async save(db, userId, details) {
    if (details.email !== null) {
      await db.query(`UPDATE users SET email = $2, updated_at = now() WHERE id = $1`, [userId, details.email]);
    }
    const { altMobile, idProofType, idProofNumberLast4, emergencyContactPhone } = details;
    if (altMobile !== null || idProofType !== null || idProofNumberLast4 !== null || emergencyContactPhone !== null) {
      await db.query(
        `UPDATE admin_profiles
            SET alt_mobile = $2, id_proof_type = $3, id_proof_number_last4 = $4, emergency_contact_phone = $5, updated_at = now()
          WHERE user_id = $1`,
        [userId, altMobile, idProofType, idProofNumberLast4, emergencyContactPhone],
      );
    }
  },
};

function isEmailTaken(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505' &&
    (error as { constraint?: unknown }).constraint === 'uq_users_email_live'
  );
}

/**
 * Store the details inside the caller's create transaction; nothing is called when none was sent.
 * A taken email is 409 `ADMIN_EMAIL_TAKEN` on `body.email`, never echoing the address: the
 * transaction then rolls back, so no half-created account is left.
 */
export async function saveLoginDetails(
  repo: AdminLoginDetailsRepo,
  tx: Executor,
  userId: string,
  details: AdminLoginDetails,
): Promise<void> {
  if (providedLoginDetailFields(details).length === 0) return;
  try {
    await repo.save(tx, userId, details);
  } catch (error) {
    if (isEmailTaken(error)) {
      throw new AppError('ADMIN_EMAIL_TAKEN', {
        detail: 'That email address is already used by another account.',
        errors: { 'body.email': ['Already in use.'] },
      });
    }
    throw error;
  }
}
