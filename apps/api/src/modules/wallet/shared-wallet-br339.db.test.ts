/**
 * BR-339 against PostgreSQL: a farmer who is also a customer has one wallet.
 * Each test runs in a transaction that is rolled back.
 */
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import type { Money } from '@tohfa/shared-types';
import { customerOtpRepo } from '../auth/customerOtp.repo.js';
import { customersRepo } from '../customers/customers.repo.js';
import { createWalletService } from './wallet.service.js';
import { walletRepo } from './wallet.repo.js';

const url = process.env['DATABASE_URL'];

describe.skipIf(!url)('BR-339 one wallet per person (PostgreSQL, rolled back)', () => {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  let client: pg.PoolClient;
  let db: Executor;

  beforeEach(async () => {
    client = await pool.connect();
    await client.query('BEGIN');
    db = client as unknown as Executor;
  });
  afterEach(async () => {
    await client.query('ROLLBACK');
    client.release();
  });
  afterAll(() => pool.end());

  const one = async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows[0] as T;
  async function person(sides: { farmer?: boolean; customer?: boolean }) {
    const mobile = `+9190${String(crypto.randomInt(1e8)).padStart(8, '0')}`;
    const { id: userId } = await one<{ id: string }>(
      `INSERT INTO users (mobile, full_name, user_type, status) VALUES ($1, 'BR-339', 'FARMER', 'ACTIVE') RETURNING id`,
      [mobile],
    );
    return {
      userId,
      farmerId: sides.farmer ? await addFarmer(userId) : null,
      customerId: sides.customer ? await addCustomer(userId) : null,
    };
  }
  const addFarmer = async (userId: string) =>
    (
      await one<{ id: string }>(
        `INSERT INTO farmers (user_id, tohfa_farmer_id, application_status) VALUES ($1, $2, 'APPROVED') RETURNING id`,
        [userId, `BR339-${crypto.randomUUID().slice(0, 8)}`],
      )
    ).id;
  const addCustomer = async (userId: string) =>
    (
      await one<{ id: string }>(`INSERT INTO customers (user_id, customer_code) VALUES ($1, $2) RETURNING id`, [
        userId,
        `BR339-${crypto.randomUUID().slice(0, 8)}`,
      ])
    ).id;
  const scope = { userId: null } as unknown as ResolvedScope;
  const service = () => createWalletService({ db, runTx: (fn) => fn(db) });
  const move = (o: { farmerId?: string; customerId?: string }, direction: 'CREDIT' | 'DEBIT', amount: string) =>
    service().move(
      scope,
      { ...o, direction, amount: amount as Money, type: 'ADJUSTMENT', idempotencyKey: crypto.randomUUID(), createdBy: null },
      db,
    );
  const actor = (a: { farmerId?: string | null; customerId?: string | null }) => a as unknown as Actor;
  const walletsOf = async (userId: string) =>
    (
      await client.query<{ id: string; balance: string; status: string; merged: string | null }>(
        `SELECT DISTINCT w.id, w.balance::text, w.status, w.merged_into_wallet_id AS merged FROM wallets w
           LEFT JOIN customers c ON c.id = w.customer_id LEFT JOIN farmers f ON f.id = w.farmer_id
          WHERE c.user_id = $1 OR f.user_id = $1`,
        [userId],
      )
    ).rows;

  it('BR-339a: a farmer who becomes a customer keeps the same wallet, balance and history', async () => {
    const p = await person({ farmer: true });
    await move({ farmerId: p.farmerId! }, 'CREDIT', '500.00');
    const before = await service().getWalletForActor(actor({ farmerId: p.farmerId }));
    const customerId = await customerOtpRepo.ensureCustomerAndWallet(db, p.userId);

    const asCustomer = await service().getWalletForActor(actor({ customerId }));
    expect(asCustomer).toMatchObject({ id: before.id, balance: '500.00', ownerType: 'CUSTOMER' });
    expect(await walletsOf(p.userId)).toHaveLength(1);
    expect((await service().listTransactionsForActor(actor({ customerId }), { limit: 10 } as never)).items).toHaveLength(1);
  });

  it('BR-339b: a customer who becomes a farmer keeps the same wallet; each side is shown as its own', async () => {
    const p = await person({ customer: true });
    await move({ customerId: p.customerId! }, 'CREDIT', '80.00');
    const farmerId = await addFarmer(p.userId);

    const asFarmer = await service().getWalletForActor(actor({ farmerId }));
    const asCustomer = await service().getWalletForActor(actor({ customerId: p.customerId }));
    expect(asFarmer).toMatchObject({ id: asCustomer.id, balance: '80.00', ownerType: 'FARMER' });
    expect(asCustomer.ownerType).toBe('CUSTOMER');
    expect(await walletsOf(p.userId)).toHaveLength(1);
  });

  it('BR-339c: money credited to the farmer is spent by the customer, never twice', async () => {
    const p = await person({ farmer: true, customer: true });
    await move({ farmerId: p.farmerId! }, 'CREDIT', '100.00');
    await move({ customerId: p.customerId! }, 'DEBIT', '70.00');
    expect((await service().getWalletForActor(actor({ farmerId: p.farmerId }))).balance).toBe('30.00');
    await expect(move({ farmerId: p.farmerId! }, 'DEBIT', '30.01')).rejects.toMatchObject({ code: 'WALLET_INSUFFICIENT' });
  });

  it('BR-339d: an admin-created customer for an existing farmer shares the wallet, and a frozen one stays frozen', async () => {
    const p = await person({ farmer: true });
    const { id } = await service().getWalletForActor(actor({ farmerId: p.farmerId }));
    await client.query(`UPDATE wallets SET status = 'FROZEN' WHERE id = $1`, [id]);
    const customerId = await addCustomer(p.userId);
    expect(await customersRepo.createWallet(db, customerId)).toBe(id);
    expect(await walletsOf(p.userId)).toEqual([expect.objectContaining({ id, status: 'FROZEN' })]);
  });

  it('BR-339e: people with one side are unaffected and never see each other', async () => {
    const f = await person({ farmer: true });
    const c = await person({ customer: true });
    const fw = await service().getWalletForActor(actor({ farmerId: f.farmerId }));
    const cw = await service().getWalletForActor(actor({ customerId: c.customerId }));
    expect(fw.id).not.toBe(cw.id);
    expect([fw.ownerType, cw.ownerType]).toEqual(['FARMER', 'CUSTOMER']);
  });

  it('BR-339f: the database refuses a second wallet for one person', async () => {
    const p = await person({ farmer: true, customer: true });
    await walletRepo.createWallet(db, 'CUSTOMER', p.customerId!);
    await expect(
      client.query(`INSERT INTO wallets (owner_type, farmer_id) VALUES ('FARMER', $1)`, [p.farmerId]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('BR-339i: both sides opened at the same moment still end with one wallet', async () => {
    // Real parallel connections, so these rows are committed and removed again below.
    const many = new pg.Pool({ connectionString: url, max: 6 });
    const p = await person({ farmer: true, customer: true });
    await client.query('COMMIT');
    try {
      const open = (type: 'CUSTOMER' | 'FARMER', id: string) => async () => {
        const c = await many.connect();
        try {
          await c.query('BEGIN');
          const w = await walletRepo.createWallet(c as unknown as Executor, type, id);
          await c.query('COMMIT');
          return w.id;
        } catch (err) {
          await c.query('ROLLBACK');
          throw err;
        } finally {
          c.release();
        }
      };
      const jobs = [1, 2, 3].flatMap(() => [open('CUSTOMER', p.customerId!), open('FARMER', p.farmerId!)]);
      const ids = await Promise.all(jobs.map((job) => job()));
      expect(new Set(ids).size).toBe(1);
      expect(await walletsOf(p.userId)).toHaveLength(1);
    } finally {
      await many.query('DELETE FROM wallets WHERE customer_id = $1 OR farmer_id = $2', [p.customerId, p.farmerId]);
      await many.query('DELETE FROM customers WHERE id = $1', [p.customerId]);
      await many.query('DELETE FROM farmers WHERE id = $1', [p.farmerId]);
      await many.query('DELETE FROM users WHERE id = $1', [p.userId]);
      await many.end();
      await client.query('BEGIN');
    }
  });

  describe('migration 0275 joins wallets that already exist', () => {
    const sql = () => /DO \$share\$[\s\S]*?\$share\$;/.exec(readFileSync(join(MIGRATIONS_DIR, '0275_one_wallet_per_person.sql'), 'utf8'))![0];
    async function twoWallets(farmerStatus = 'ACTIVE') {
      const p = await person({ farmer: true, customer: true });
      await client.query('ALTER TABLE wallets DISABLE TRIGGER trg_wallets_one_per_person');
      const ids: string[] = [];
      for (const [type, col, id] of [['CUSTOMER', 'customer_id', p.customerId], ['FARMER', 'farmer_id', p.farmerId]] as const) {
        const w = await one<{ id: string }>(`INSERT INTO wallets (owner_type, ${col}) VALUES ($1, $2) RETURNING id`, [type, id]);
        ids.push(w.id);
      }
      await client.query('ALTER TABLE wallets ENABLE TRIGGER trg_wallets_one_per_person');
      const [cw, fw] = ids as [string, string];
      const credit = `INSERT INTO wallet_transactions (wallet_id, idempotency_key, direction, type, amount, balance_after) VALUES ($1, $2, 'CREDIT', 'ADJUSTMENT', $3, 0)`;
      await client.query(credit, [cw, crypto.randomUUID(), '20.00']);
      await client.query(credit, [fw, crypto.randomUUID(), '55.50']);
      await client.query(`UPDATE wallets SET status = $2 WHERE id = $1`, [fw, farmerStatus]);
      return { ...p, cw, fw };
    }

    it('BR-339g: the farmer balance moves once as a paired entry; the old wallet is closed and its ledger kept', async () => {
      const p = await twoWallets();
      await client.query(sql());
      await client.query(sql()); // a re-run moves nothing
      const all = await walletsOf(p.userId);
      expect(all.find((w) => w.id === p.cw)).toMatchObject({ balance: '75.50', status: 'ACTIVE' });
      expect(all.find((w) => w.id === p.fw)).toMatchObject({ balance: '0.00', status: 'CLOSED', merged: p.cw });
      const { n } = await one<{ n: number }>(`SELECT count(*)::int AS n FROM wallet_transactions WHERE wallet_id = ANY($1::uuid[])`, [[p.cw, p.fw]]);
      expect(n).toBe(4);
      expect((await service().getWalletForActor(actor({ farmerId: p.farmerId }))).id).toBe(p.cw);
    });

    it('BR-339h: a frozen wallet is not joined', async () => {
      const p = await twoWallets('FROZEN');
      await client.query(sql());
      const all = await walletsOf(p.userId);
      expect(all.find((w) => w.id === p.fw)).toMatchObject({ balance: '55.50', status: 'FROZEN', merged: null });
      expect(all.find((w) => w.id === p.cw)).toMatchObject({ balance: '20.00' });
    });
  });
});
