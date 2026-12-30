/**
 * BR-153k against PostgreSQL: the customer side added to a farmer account at customer sign-in.
 * Runs in one transaction that is rolled back.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { Executor } from '../../db/pool.js';
import { customerProfileRepo } from '../customer-profile/customer-profile.repo.js';
import { createCustomerOtpService } from './customerOtp.service.js';

const url = process.env['DATABASE_URL'];
const CODE = '482915';

describe.skipIf(!url)('BR-153k customer side of a farmer account (PostgreSQL, rolled back)', () => {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  let client: pg.PoolClient;
  let db: Executor;

  beforeAll(async () => {
    client = await pool.connect();
    await client.query('BEGIN');
    db = client as unknown as Executor;
  });
  afterAll(async () => {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  });

  async function farmerAccount(mobile: string): Promise<string> {
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (mobile, full_name, user_type, status) VALUES ($1, 'BR-153k farmer', 'FARMER', 'ACTIVE') RETURNING id`,
      [mobile],
    );
    const id = user.rows[0]!.id;
    await client.query(
      `INSERT INTO user_roles (user_id, role_id, role_code) SELECT $1, id, code FROM roles WHERE code = 'FARMER'`,
      [id],
    );
    return id;
  }
  async function signIn(mobile: string) {
    const otp = await client.query<{ id: string }>(
      `INSERT INTO otp_verifications (mobile, purpose, code_hash, expires_at) VALUES ($1, 'LOGIN', $2, now() + interval '5 minutes') RETURNING id`,
      [mobile, crypto.createHash('sha256').update(CODE).digest('hex')],
    );
    const service = createCustomerOtpService({ db, transaction: (fn) => fn(db) });
    return service.verify({ mobile, challengeId: otp.rows[0]!.id, otp: CODE });
  }
  const count = async (sql: string, id: string) => Number((await client.query<{ n: string }>(sql, [id])).rows[0]!.n);

  it('BR-153k (PostgreSQL): adds one CUSTOMER role, wallet and audit row, keeps FARMER; a second sign-in adds nothing', async () => {
    const id = await farmerAccount('+919000015301');
    const first = await signIn('+919000015301');
    const second = await signIn('+919000015301');

    expect(first.user.id).toBe(id);
    expect(second.user.customerId).toBe(first.user.customerId);
    // BR-160a: this login is also a farmer, so deleting the customer side is blocked.
    expect((await customerProfileRepo.deletionBlockers(db, first.user.customerId)).hasOtherRole).toBe(true);
    const roles = await client.query<{ role_code: string }>(
      `SELECT role_code FROM user_roles WHERE user_id = $1 AND valid_to IS NULL ORDER BY role_code`,
      [id],
    );
    expect(roles.rows.map((r) => r.role_code)).toEqual(['CUSTOMER', 'FARMER']);
    expect(await count(`SELECT count(*) AS n FROM wallets w JOIN customers c ON c.id = w.customer_id WHERE c.user_id = $1`, id)).toBe(1);
    expect(await count(`SELECT count(*) AS n FROM audit_log WHERE entity_id = $1 AND action_code = 'auth.customer.role_added'`, id)).toBe(1);
  });

  it('BR-153k (PostgreSQL): a CUSTOMER role an admin ended stays ended', async () => {
    const id = await farmerAccount('+919000015302');
    await client.query(
      `INSERT INTO user_roles (user_id, role_id, role_code, valid_from, valid_to)
       SELECT $1, id, code, now() - interval '2 days', now() - interval '1 day' FROM roles WHERE code = 'CUSTOMER'`,
      [id],
    );
    await expect(signIn('+919000015302')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await count(`SELECT count(*) AS n FROM customers WHERE user_id = $1`, id)).toBe(0);
  });
});
