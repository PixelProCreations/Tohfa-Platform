/**
 * The demo seed's own login identities. Raw SQL on purpose and only here: no service creates a
 * password login (farmer registration is OTP-only and staff accounts are provisioned by hand), so
 * these are inserted once, with deterministic ids, and never updated by a re-run.
 */
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { loadActor } from './context.js';
import { demoId } from './ids.js';
import { DEMO_PASSWORD_HASH } from './stageA.data.js';

export interface DemoUser {
  id: string;
  mobile: string;
  email: string;
  fullName: string;
  locale: 'en' | 'ta';
  userType: 'FARMER' | 'ADMIN' | 'CUSTOMER';
}

export async function ensureUser(db: Executor, user: DemoUser): Promise<void> {
  // The seed runs against databases that already hold real accounts (the owner's dev database).
  // A different user already holding a demo mobile or email is never adopted (that would hand a
  // real person demo roles and a public password); the seed stops and names the clash instead of
  // failing on a bare unique-constraint error.
  const clash = await db.query<{ id: string }>(
    `SELECT id FROM users
      WHERE id <> $1 AND deleted_at IS NULL AND (mobile = $2 OR lower(email) = lower($3))`,
    [user.id, user.mobile, user.email],
  );
  if ((clash.rowCount ?? 0) > 0) {
    throw new Error(
      `demo seed: ${user.mobile} / ${user.email} already belongs to another user (${clash.rows[0]!.id}); ` +
        'the seed does not take over existing accounts. Free that mobile/email or change the demo fixture.',
    );
  }
  await db.query(
    `INSERT INTO users (id, mobile, email, password_hash, full_name, preferred_locale, user_type, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
     ON CONFLICT (id) DO NOTHING`,
    [user.id, user.mobile, user.email, DEMO_PASSWORD_HASH, user.fullName, user.locale, user.userType],
  );
}

export interface DemoStaffSpec {
  key: string;
  fullName: string;
  email: string;
  mobile: string;
  roleCode: string;
  /** warehouses.code for a warehouse-scoped role (required for SUB_WH_ADMIN), else null. */
  warehouseCode: string | null;
}

/**
 * One staff account holding exactly one admin role (BR-135: the four admin roles never combine),
 * returned as the Actor a login would produce.
 */
export async function ensureStaff(db: Executor, staff: DemoStaffSpec): Promise<Actor> {
  const userId = demoId(`user:${staff.key}`);
  await ensureUser(db, {
    id: userId,
    mobile: staff.mobile,
    email: staff.email,
    fullName: staff.fullName,
    locale: 'en',
    userType: 'ADMIN',
  });
  await db.query(
    `INSERT INTO user_roles (id, user_id, role_id, role_code, warehouse_id)
     SELECT $1, $2, r.id, r.code,
            (SELECT w.id FROM warehouses w WHERE w.code = $4)
       FROM roles r WHERE r.code = $3
     ON CONFLICT (id) DO NOTHING`,
    [demoId(`user_role:${staff.key}`), userId, staff.roleCode, staff.warehouseCode],
  );
  const actor = await loadActor(db, userId);
  if (actor.roles.length !== 1 || actor.roles[0]!.code !== staff.roleCode) {
    throw new Error(`demo seed: ${staff.email} should hold exactly ${staff.roleCode}`);
  }
  return actor;
}
