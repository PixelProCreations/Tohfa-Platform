/**
 * BR-327: GET /wallets/me carries the caller's own public wallet ID (`walletCode`), read from the
 * wallet row (migration 0266). The wallet is read with `SELECT *`, so before 0266 is applied the
 * key is simply absent from the row and the field is null instead of the endpoint failing.
 */
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import type { WalletRepo, WalletRow } from './wallet.repo.js';
import { walletResponse } from './wallet.schema.js';
import { createWalletService } from './wallet.service.js';

const actor: Actor = { userId: 'u1', roles: [], farmerId: null, customerId: 'c0000000-0000-4000-8000-00000000000a' };

function row(extra: Partial<WalletRow> = {}): WalletRow {
  return {
    id: 'a0000000-0000-4000-8000-00000000000a', owner_type: 'CUSTOMER', customer_id: actor.customerId, farmer_id: null,
    balance: '1280.00', currency: 'INR', status: 'ACTIVE', version: 1, created_at: new Date(), updated_at: null, ...extra,
  };
}

function svc(r: WalletRow) {
  const repo = { findWalletByOwner: async () => r, createWallet: async () => r } as unknown as WalletRepo;
  const db = { query: async () => ({ rows: [] }) } as unknown as Executor;
  return createWalletService({ repo, db, runTx: async (fn) => fn(db) });
}

describe('BR-327: own wallet ID on GET /wallets/me', () => {
  it('BR-327y: walletCode is the row\'s wallet_code and the response passes the strict schema', async () => {
    const res = await svc(row({ wallet_code: 'TOHFA123456782' })).getWalletWithLimits(actor);
    expect(res.walletCode).toBe('TOHFA123456782');
    expect(res.balance).toBe('1280.00');
    expect(() => walletResponse.parse(res)).not.toThrow();
  });

  it('BR-327z: before migration 0266 (no wallet_code key on the row) walletCode is null, not an error', async () => {
    const res = await svc(row()).getWalletWithLimits(actor);
    expect(res.walletCode).toBeNull();
    expect(() => walletResponse.parse(res)).not.toThrow();
  });
});
