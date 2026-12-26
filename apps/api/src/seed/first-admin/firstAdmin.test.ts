/**
 * BR-28c: the one-time bootstrap of the first Super Admin. The database cases run inside a
 * transaction that is always rolled back, and only against a local `*_test` database.
 */
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFirstSuperAdmin, FirstAdminRefused, normaliseMobile, parseFirstAdminInput } from './firstAdmin.js';

const url = process.env['DATABASE_URL'] ?? '';
const usable = /@(localhost|127\.0\.0\.1):\d+\/\w+_test$/.test(url);
const input = { fullName: 'First Admin', mobile: '+919111100001', password: 'a-long-test-password' };

describe('BR-28c: first Super Admin input', () => {
  it('BR-28c: turns a 10-digit Indian number into E.164 and keeps a full one', () => {
    expect(normaliseMobile('98111 00001')).toBe('+919811100001');
    expect(normaliseMobile('+91 98111-00001')).toBe('+919811100001');
    expect(normaliseMobile('12345')).toBeNull();
  });

  it.each([
    ['an empty name', { ...input, fullName: '  ' }],
    ['a bad mobile', { ...input, mobile: '123' }],
    ['a short password', { ...input, password: 'short' }],
    ['the published seed password', { ...input, password: 'Password@123' }],
    ['a password longer than bcrypt reads (72 bytes)', { ...input, password: 'x'.repeat(73) }],
  ])('BR-28c: refuses %s', (_name, bad) => {
    expect(() => parseFirstAdminInput(bad)).toThrow(FirstAdminRefused);
  });
});

it('BR-28c: accepts the published seed password only when it is explicitly allowed', () => {
  const demo = { ...input, password: 'Password@123' };
  expect(() => parseFirstAdminInput(demo)).toThrow(FirstAdminRefused);
  expect(parseFirstAdminInput({ ...demo, allowPublishedPassword: true }).password).toBe(demo.password);
  expect(() => parseFirstAdminInput({ ...input, password: 'short', allowPublishedPassword: true })).toThrow(FirstAdminRefused);
});

describe.skipIf(!usable)('BR-28c: first Super Admin in the database', () => {
  let pool: pg.Pool;
  let tx: pg.PoolClient;
  beforeAll(() => {
    pool = new pg.Pool({ connectionString: url, max: 1 });
  });
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query('BEGIN');
    await tx.query(`DELETE FROM user_roles WHERE role_code = 'SUPER_ADMIN'`);
  });
  afterEach(async () => {
    await tx.query('ROLLBACK');
    tx.release();
  });

  it('BR-28c: creates one active admin holding only SUPER_ADMIN, with a hashed password and an audit row', async () => {
    const { userId, adminCode } = await createFirstSuperAdmin(tx, input);
    const user = (await tx.query('SELECT * FROM users WHERE id = $1', [userId])).rows[0];
    expect(user).toMatchObject({ mobile: input.mobile, full_name: 'First Admin', user_type: 'ADMIN', status: 'ACTIVE' });
    expect(await bcrypt.compare(input.password, user.password_hash)).toBe(true);
    expect(adminCode).toMatch(/^ADM-\d{3,}$/);

    const roles = await tx.query('SELECT role_code, assigned_by FROM user_roles WHERE user_id = $1', [userId]);
    expect(roles.rows).toEqual([{ role_code: 'SUPER_ADMIN', assigned_by: null }]);

    const audit = await tx.query('SELECT * FROM audit_log WHERE entity_id = $1', [userId]);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ actor_id: null, actor_type: 'SYSTEM', action_code: 'admin.super_admin.bootstrap' });
    expect(JSON.stringify(audit.rows[0])).not.toMatch(/9111100001|a-long-test-password|\$2[aby]\$/);
  });

  it('BR-28c: refuses when a Super Admin exists, even a disabled one with an ended role', async () => {
    const { userId } = await createFirstSuperAdmin(tx, input);
    await tx.query(`UPDATE users SET status = 'DISABLED' WHERE id = $1`, [userId]);
    await tx.query(
      `UPDATE user_roles SET valid_from = now() - interval '2 days', valid_to = now() - interval '1 day' WHERE user_id = $1`,
      [userId],
    );
    await expect(createFirstSuperAdmin(tx, { ...input, mobile: '+919111100002' })).rejects.toThrow(FirstAdminRefused);
  });

  it('BR-28c: refuses a mobile number that already has an account', async () => {
    await tx.query(`INSERT INTO users (mobile, full_name, user_type, status) VALUES ($1, 'Someone', 'CUSTOMER', 'ACTIVE')`, [
      input.mobile,
    ]);
    await expect(createFirstSuperAdmin(tx, input)).rejects.toThrow(FirstAdminRefused);
  });
});
