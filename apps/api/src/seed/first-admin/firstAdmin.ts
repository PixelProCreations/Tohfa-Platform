/**
 * BR-28c: create the FIRST Super Admin of an empty database.
 *
 * BR-28 lets only a Super Admin create a Super Admin, so a new database can never get one through
 * the app. This is the single exception, and it closes itself: it refuses as soon as any
 * SUPER_ADMIN assignment exists, ended or not, so it can never be used to regain or add access.
 */
import bcrypt from 'bcryptjs';
import { RoleCode } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { adminAccountsRepo } from '../../modules/admin-accounts/admin-accounts.repo.js';

/** An expected refusal: its message is written for the operator and never holds the password. */
export class FirstAdminRefused extends Error {}

export interface FirstAdminInput {
  fullName: string;
  mobile: string;
  password: string;
  /** Owner's explicit choice for a development database only (`--allow-demo-password`). */
  allowPublishedPassword?: boolean;
}

/** The password of db/seed/003_dev_users.sql. It is public, so it must never open a real account. */
const PUBLISHED_SEED_PASSWORD = 'Password@123';
/** Same minimum as `newPassword` in auth.schema.ts. */
const PASSWORD_MIN_LENGTH = 10;
/** bcrypt ignores everything after 72 bytes, which would silently weaken a longer password. */
const BCRYPT_MAX_BYTES = 72;

export function normaliseMobile(raw: string): string | null {
  const compact = raw.replace(/[\s()-]/g, '');
  const e164 = /^[6-9][0-9]{9}$/.test(compact) ? `+91${compact}` : compact;
  return /^\+[1-9][0-9]{7,14}$/.test(e164) ? e164 : null;
}

export function checkPassword(password: string, allowPublishedPassword = false): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `The password needs at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES) return `The password is too long (at most ${BCRYPT_MAX_BYTES} characters).`;
  if (password === PUBLISHED_SEED_PASSWORD && !allowPublishedPassword) return 'That is the published test password. Choose another one.';
  return null;
}

export function parseFirstAdminInput(raw: FirstAdminInput): FirstAdminInput {
  const fullName = raw.fullName.trim();
  if (fullName.length < 2) throw new FirstAdminRefused('Enter the full name.');
  const mobile = normaliseMobile(raw.mobile);
  if (mobile === null) throw new FirstAdminRefused('That mobile number is not valid.');
  const problem = checkPassword(raw.password, raw.allowPublishedPassword);
  if (problem !== null) throw new FirstAdminRefused(problem);
  return { fullName, mobile, password: raw.password };
}

export async function superAdminEverExisted(db: Executor): Promise<boolean> {
  const result = await db.query(`SELECT 1 FROM user_roles WHERE role_code = $1 LIMIT 1`, [RoleCode.SUPER_ADMIN]);
  return result.rows.length > 0;
}

/** Must run inside a transaction: the lock makes two simultaneous runs take turns. */
export async function createFirstSuperAdmin(
  tx: Executor,
  raw: FirstAdminInput,
): Promise<{ userId: string; adminCode: string }> {
  const input = parseFirstAdminInput(raw);
  const passwordHash = await bcrypt.hash(input.password, 12);

  await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended('first_super_admin', 0))`);
  if (await superAdminEverExisted(tx)) {
    throw new FirstAdminRefused('This database already has (or had) a Super Admin. Create other admins in the app.');
  }
  const taken = await tx.query(`SELECT 1 FROM users WHERE mobile = $1 AND deleted_at IS NULL`, [input.mobile]);
  if (taken.rows.length > 0) throw new FirstAdminRefused('That mobile number already has an account.');

  const userId = await adminAccountsRepo.insertAdminUser(tx, input);
  await tx.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, passwordHash]);
  const adminCode = await adminAccountsRepo.insertAdminProfile(tx, { userId, createdBy: null });
  await adminAccountsRepo.insertRoleAssignment(tx, {
    userId,
    roleCode: RoleCode.SUPER_ADMIN,
    zoneId: null,
    assignedBy: null,
  });
  await writeAuditLog(tx, {
    actorId: null,
    actorType: 'SYSTEM',
    actionCode: 'admin.super_admin.bootstrap',
    entityType: 'user',
    entityId: userId,
    after: { status: 'ACTIVE', roles: [RoleCode.SUPER_ADMIN], adminCode },
  });
  return { userId, adminCode };
}
