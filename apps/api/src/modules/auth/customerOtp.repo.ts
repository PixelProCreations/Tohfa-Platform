import type { Executor } from '../../db/pool.js';
import { walletRepo } from '../wallet/wallet.repo.js';

/**
 * BR-153: the SQL the passwordless customer sign-in needs beyond `AuthRepo`.
 * Kept separate so `AuthRepo` (and every mock of it) is unchanged.
 */
export interface CustomerOtpRepo {
  /**
   * Marks the challenge consumed only if nobody has yet. Returns false when a
   * concurrent verify already claimed it, so one OTP can sign in only once.
   */
  consumeOtpIfUnconsumed(db: Executor, challengeId: string): Promise<boolean>;
  /**
   * Ensures the user has a `customers` row and a CUSTOMER wallet. Idempotent
   * (UNIQUE customers.user_id, UNIQUE wallets.customer_id); a farmer's wallet is shared (BR-339).
   * Returns the customer id.
   */
  ensureCustomerAndWallet(db: Executor, userId: string): Promise<string>;
  /** BR-153k: locks the user row, so two sign-ins cannot both add the customer side. Null when gone. */
  lockUserStatus(db: Executor, userId: string): Promise<string | null>;
  /**
   * BR-153k: gives the account the CUSTOMER role. False (nothing written) when it had one that was
   * ended: an admin's decision is not undone by a sign-in.
   */
  grantCustomerRole(db: Executor, userId: string): Promise<boolean>;
  /** BR-190: the onboarding fields that decide `profileComplete`. */
  onboardingFields(
    db: Executor,
    customerId: string,
  ): Promise<{ age: number | null; gender: string | null; harvestPreferences: string[] }>;
}

export const customerOtpRepo: CustomerOtpRepo = {
  async consumeOtpIfUnconsumed(db, challengeId) {
    const result = await db.query<{ id: string }>(
      `UPDATE otp_verifications
          SET consumed_at = now(),
              updated_at = now()
        WHERE id = $1 AND consumed_at IS NULL
        RETURNING id`,
      [challengeId],
    );
    return result.rows.length === 1;
  },

  async ensureCustomerAndWallet(db, userId) {
    await db.query(
      `INSERT INTO customers (user_id, customer_code)
       VALUES ($1, 'CUST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)))
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    const customer = await db.query<{ id: string }>(
      `SELECT id FROM customers WHERE user_id = $1 LIMIT 1`,
      [userId],
    );
    const customerId = customer.rows[0]!.id;
    const wallet = await walletRepo.findWalletByOwner(db, 'CUSTOMER', customerId);
    if (wallet === null) await walletRepo.createWallet(db, 'CUSTOMER', customerId);
    return customerId;
  },

  async lockUserStatus(db, userId) {
    const result = await db.query<{ status: string }>(
      `SELECT status FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [userId],
    );
    return result.rows[0]?.status ?? null;
  },

  async grantCustomerRole(db, userId) {
    const result = await db.query<{ id: string }>(
      `INSERT INTO user_roles (user_id, role_id, role_code)
       SELECT $1, r.id, r.code
         FROM roles r
        WHERE r.code = 'CUSTOMER'
          AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = $1 AND ur.role_code = 'CUSTOMER')
       RETURNING id`,
      [userId],
    );
    return result.rows.length === 1;
  },

  async onboardingFields(db, customerId) {
    const res = await db.query<{ age: number | null; gender: string | null; harvestPreferences: string[] | null }>(
      `SELECT age::int AS age, gender, harvest_preferences AS "harvestPreferences"
         FROM customers WHERE id = $1`,
      [customerId],
    );
    const row = res.rows[0];
    return { age: row?.age ?? null, gender: row?.gender ?? null, harvestPreferences: row?.harvestPreferences ?? [] };
  },
};

/**
 * BR-205: the same onboarding fields keyed by user id, for `GET /auth/me`. Null when the user
 * has no `customers` row yet (a CUSTOMER account that never signed in by OTP).
 */
export async function onboardingFieldsByUserId(
  db: Executor,
  userId: string,
): Promise<{ age: number | null; gender: string | null; harvestPreferences: string[] } | null> {
  const res = await db.query<{ age: number | null; gender: string | null; harvestPreferences: string[] | null }>(
    `SELECT age::int AS age, gender, harvest_preferences AS "harvestPreferences"
       FROM customers WHERE user_id = $1`,
    [userId],
  );
  const row = res.rows[0];
  if (row === undefined) return null;
  return { age: row.age ?? null, gender: row.gender ?? null, harvestPreferences: row.harvestPreferences ?? [] };
}
