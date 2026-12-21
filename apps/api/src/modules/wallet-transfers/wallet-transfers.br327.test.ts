/**
 * BR-327 (owner Figma designs 2026-12-17, "Send Money"): wallet ID, recent recipients, OTP-confirmed
 * transfer, fee from config, full display name. Service against fake repos (no database), the same
 * pattern as wallet-transfers.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel, add, greaterThan, parseMoney, subtract, toPaise, type Money } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import type { AuditEntry } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import type { WalletRepo, WalletRow } from '../wallet/wallet.repo.js';
import type { WalletMoveInput, WalletService } from '../wallet/wallet.service.js';
import type { WalletTransactionResponse } from '../wallet/wallet.schema.js';
import type {
  InsertTransferData,
  OtpChallengeRow,
  RecentRecipientRow,
  TransferConfigRaw,
  WalletTransfersRepo,
} from './wallet-transfers.repo.js';
import { createWalletTransfersService, type TransferOtpGateway } from './wallet-transfers.service.js';
import {
  createTransferBody,
  createTransferResponse,
  isValidWalletCode,
  recentRecipientsResponse,
  transferConfigResponse,
  transferLookupBody,
  transferOtpBody,
  transferOtpResponse,
} from './wallet-transfers.schema.js';

const A = { customer_id: 'c0000000-0000-4000-8000-00000000000a', user_id: 'u0000000-0000-4000-8000-00000000000a', full_name: 'Asha Rao', mobile: '+919800000001', wallet_code: 'TOHFA123456782' };
const B = { customer_id: 'c0000000-0000-4000-8000-00000000000b', user_id: 'u0000000-0000-4000-8000-00000000000b', full_name: '  Bala  Kumar ', mobile: '+919800000002', wallet_code: 'TOHFA000000000' };
const C = { customer_id: 'c0000000-0000-4000-8000-00000000000c', user_id: 'u0000000-0000-4000-8000-00000000000c', full_name: 'Chitra Devi', mobile: '+919800000003', wallet_code: 'TOHFA111111118' };
const PEOPLE = [A, B, C];

const actorOf = (p: typeof A): Actor => ({ userId: p.user_id, roles: [], farmerId: null, customerId: p.customer_id });
const actorA = actorOf(A);
const scope: ResolvedScope = {
  level: ScopeLevel.OWN, permission: 'wallet.transfer.send', roleCode: RoleCode.CUSTOMER,
  warehouseIds: [], zoneIds: [], userId: A.user_id, customerId: A.customer_id,
};

interface Sent { id: string; sender: string; recipient: string; at: number }

class World {
  balances = new Map<string, Money>();
  ledger: { walletId: string; type: string; direction: string; amount: Money; id: string }[] = [];
  transfers: InsertTransferData[] = [];
  audits: AuditEntry[] = [];
  history: Sent[] = [];
  otps = new Map<string, OtpChallengeRow>();
  smsTo: string[] = [];
  config: TransferConfigRaw = {
    enabled: true, minAmount: '10.00', maxPerTxn: '2000.00', maxDaily: '5000.00', maxMonthly: '20000.00',
    maxDailyCount: 10, otpRequired: true, fee: '0.00',
  };
  private n = 0;

  wallets: WalletRepo = {
    findWalletByOwner: async (_db, _t, id) => this.wallet(id),
    createWallet: async (_db, _t, id) => { this.balances.set(`w-${id}`, parseMoney('0')); return this.wallet(id)!; },
    findWalletBalance: async (_db, id) => this.balances.get(id) ?? null,
    insertTransaction: async () => { throw new Error('unused'); },
    findTransactionByIdempotencyKey: async () => null,
    listTransactions: async () => ({ items: [], nextCursor: null, hasMore: false }),
  };

  private wallet(customerId: string): WalletRow | null {
    const id = `w-${customerId}`;
    if (!this.balances.has(id)) return null;
    return { id, owner_type: 'CUSTOMER', customer_id: customerId, farmer_id: null, balance: this.balances.get(id)!, currency: 'INR', status: 'ACTIVE', version: 1, created_at: new Date(), updated_at: null };
  }

  walletSvc: WalletService = {
    getWalletForActor: async () => { throw new Error('unused'); },
    getWalletWithLimits: async () => { throw new Error('unused'); },
    listTransactionsForActor: async () => { throw new Error('unused'); },
    move: async (_s, input: WalletMoveInput): Promise<WalletTransactionResponse> => {
      const cur = this.balances.get(input.walletId!)!;
      const next = input.direction === 'CREDIT' ? add(cur, input.amount) : subtract(cur, input.amount);
      if (greaterThan(parseMoney('0'), next)) throw new AppError('WALLET_INSUFFICIENT', { status: 402, detail: 'Insufficient wallet balance.' });
      this.balances.set(input.walletId!, next);
      const id = `e0000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
      this.ledger.push({ walletId: input.walletId!, type: input.type, direction: input.direction, amount: input.amount, id });
      return {
        id, walletId: input.walletId!, txnType: input.type, amount: input.amount, balanceAfter: next,
        refType: input.refType ?? null, refId: input.refId ?? null, fiscalCashTag: null, warehouseId: null,
        performedBy: null, performedAt: new Date().toISOString(), remarks: null, status: 'COMPLETED',
      };
    },
  };

  repo: WalletTransfersRepo = {
    getConfig: async () => this.config,
    getLookupLimits: async () => ({ perCustomerPerHour: 10, perIpPerHour: 30 }),
    findCustomerByMobile: async (_db, m) => PEOPLE.find((c) => c.mobile === m) ?? null,
    findCustomerByWalletCode: async (_db, code) => PEOPLE.find((c) => c.wallet_code === code) ?? null,
    findCustomerById: async (_db, id) => PEOPLE.find((c) => c.customer_id === id) ?? null,
    findEligibility: async (_db, id) => {
      const p = PEOPLE.find((c) => c.customer_id === id);
      return p === undefined ? null : { ...p, user_status: 'ACTIVE', user_deleted: false, customer_deleted: false, wallet_status: 'ACTIVE' };
    },
    lockWallets: async () => undefined,
    sentStats: async () => ({ day_total: '0.00', day_count: 0, month_total: '0.00' }),
    newId: async () => `f0000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`,
    insertTransfer: async (_db, d) => {
      this.transfers.push(d);
      this.history.push({ id: d.id, sender: d.senderCustomerId, recipient: d.recipientCustomerId, at: ++this.n });
      return { created_at: new Date('2026-12-17T04:11:00Z') };
    },
    listForCustomer: async () => [],
    listAdmin: async () => [],
    // Mirrors the SQL contract: the caller's own SENT transfers only, one row per recipient, newest first.
    listRecentRecipients: async (_db, senderId, limit): Promise<RecentRecipientRow[]> => {
      const seen = new Set<string>();
      const rows: RecentRecipientRow[] = [];
      for (const t of [...this.history].sort((x, y) => y.at - x.at)) {
        if (t.sender !== senderId || seen.has(t.recipient)) continue;
        seen.add(t.recipient);
        const p = PEOPLE.find((c) => c.customer_id === t.recipient)!;
        rows.push({ full_name: p.full_name, mobile: p.mobile, wallet_code: p.wallet_code });
      }
      return rows.slice(0, limit);
    },
    findOtpChallenge: async (_db, id) => this.otps.get(id) ?? null,
    bindOtpChallenge: async (_db, id, hash) => { this.otps.get(id)!.context_hash = hash; },
    countOtpFailure: async (_db, id, lock) => {
      const o = this.otps.get(id)!;
      o.attempts += 1;
      if (lock) o.locked_at = new Date();
    },
    consumeOtpChallenge: async (_db, id) => {
      const o = this.otps.get(id)!;
      if (o.consumed_at !== null) return false;
      o.consumed_at = new Date();
      return true;
    },
  };

  otp: TransferOtpGateway = {
    send: async (mobile) => {
      this.smsTo.push(mobile);
      const id = `d0000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
      const owner = PEOPLE.find((p) => p.mobile === mobile)!;
      const code = String(100000 + this.n);
      this.otps.set(id, {
        id, user_id: owner.user_id, mobile, purpose: 'WALLET_TRANSFER', code_hash: code, attempts: 0, max_attempts: 3,
        locked_at: null, expires_at: new Date(Date.now() + 300_000), consumed_at: null, context_hash: null,
      });
      return { challengeId: id, expiresAt: new Date(Date.now() + 300_000).toISOString(), resendAvailableAt: new Date(Date.now() + 60_000).toISOString(), attemptsRemaining: 3, _mockCode: code };
    },
    check: async ({ code, codeHash }) => code === codeHash,
  };

  service() {
    const db = {} as Executor;
    return createWalletTransfersService({
      repo: this.repo, wallets: this.wallets, walletSvc: this.walletSvc, idempotency: createInMemoryIdempotencyStore(), db,
      runTx: async (fn) => {
        const snap = { balances: new Map(this.balances), ledger: [...this.ledger], transfers: [...this.transfers], audits: [...this.audits] };
        const otpSnap = new Map([...this.otps].map(([k, v]) => [k, { ...v, consumed_at: v.consumed_at }]));
        try { return await fn(db); } catch (e) {
          Object.assign(this, snap);
          // A rolled-back transaction un-consumes the challenge but keeps a counted failure (that
          // write goes through the pool, outside the transaction).
          for (const [k, v] of otpSnap) { const cur = this.otps.get(k); if (cur) cur.consumed_at = v.consumed_at; }
          throw e;
        }
      },
      bus: { publish: async () => undefined },
      audit: async (_tx, entry) => { this.audits.push(entry); return 'a1'; },
      lookupFloorMs: 0,
      otp: this.otp,
    });
  }
}

function fund(w: World, c: { customer_id: string }, amt: string) { w.balances.set(`w-${c.customer_id}`, parseMoney(amt)); }

async function otpFor(svc: ReturnType<World['service']>, body: { recipientMobile?: string; recipientWalletCode?: string; amount: string }, actor = actorA) {
  const r = await svc.requestOtp(actor, body);
  return { challengeId: r.challengeId!, code: r._mockCode! };
}

describe('BR-327: wallet ID (public wallet code)', () => {
  it('BR-327a: a wallet code is TOHFA + 9 digits whose last digit is a Luhn check digit', () => {
    expect(isValidWalletCode('TOHFA123456782')).toBe(true);
    expect(isValidWalletCode('TOHFA000000000')).toBe(true);
    expect(isValidWalletCode('TOHFA123456781')).toBe(false); // wrong check digit (one typo)
    expect(isValidWalletCode('TOHFA213456782')).toBe(false); // transposed digits
    expect(isValidWalletCode('tohfa123456782')).toBe(false);
    expect(isValidWalletCode('TOHFA12345678')).toBe(false);
    expect(isValidWalletCode('TOHFA1234567820')).toBe(false);
  });

  it('BR-327b: lookup and create accept exactly one of mobile / wallet code (422 otherwise)', () => {
    expect(transferLookupBody.safeParse({ mobile: B.mobile }).success).toBe(true);
    expect(transferLookupBody.safeParse({ walletCode: B.wallet_code }).success).toBe(true);
    expect(transferLookupBody.safeParse({ mobile: B.mobile, walletCode: B.wallet_code }).success).toBe(false);
    expect(transferLookupBody.safeParse({}).success).toBe(false);
    expect(transferLookupBody.safeParse({ walletCode: 'TOHFA123456781' }).success).toBe(false);
    const base = { amount: '10.00' };
    expect(createTransferBody.safeParse({ ...base, recipientMobile: B.mobile }).success).toBe(true);
    expect(createTransferBody.safeParse({ ...base, recipientWalletCode: B.wallet_code }).success).toBe(true);
    expect(createTransferBody.safeParse({ ...base, recipientMobile: B.mobile, recipientWalletCode: B.wallet_code }).success).toBe(false);
    expect(createTransferBody.safeParse(base).success).toBe(false);
    expect(transferOtpBody.safeParse({ ...base, recipientMobile: B.mobile, recipientWalletCode: B.wallet_code }).success).toBe(false);
    expect(createTransferBody.safeParse({ ...base, recipientMobile: B.mobile, otp: { challengeId: 'x', code: '123456' } }).success).toBe(false);
  });

  it('BR-327c: lookup by wallet code returns the MASKED name (BR-150g) and the masked mobile, never ids', async () => {
    const r = await new World().service().lookup(actorA, { walletCode: B.wallet_code });
    expect(r).toEqual({ displayName: 'B*** K***', mobileMasked: '*********0002' });
    expect(JSON.stringify(r)).not.toContain('Bala');
    expect(JSON.stringify(r)).not.toContain(B.mobile);
    expect(JSON.stringify(r)).not.toContain(B.customer_id);
  });

  it('BR-327d: an unknown wallet code is the same 404 as an unknown mobile; own wallet code is WALLET_TRANSFER_SELF', async () => {
    const svc = new World().service();
    await expect(svc.lookup(actorA, { walletCode: 'TOHFA555555556' })).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(svc.lookup(actorA, { mobile: '+919899999999' })).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    await expect(svc.lookup(actorA, { walletCode: A.wallet_code })).rejects.toMatchObject({ code: 'WALLET_TRANSFER_SELF', status: 422 });
    await expect(svc.requestOtp(actorA, { recipientWalletCode: A.wallet_code, amount: '10.00' })).rejects.toMatchObject({ code: 'WALLET_TRANSFER_SELF' });
  });

  it('BR-327e: lookup by mobile keeps the masked name of BR-150g: a customer never sees another customer\'s full name', async () => {
    const r = await new World().service().lookup(actorA, { mobile: B.mobile });
    expect(r).toEqual({ displayName: 'B*** K***', mobileMasked: '*********0002' });
  });
});

describe('BR-327: OTP-confirmed transfer', () => {
  it('BR-327f: with OTP required, a create without otp is 422 and moves nothing', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const err = await w.service().send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'k1').catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'VALIDATION_FAILED', status: 422 });
    expect((err as AppError).errors).toHaveProperty(['body.otp']);
    expect(w.ledger).toHaveLength(0);
  });

  it('BR-327g: the OTP goes to the CALLER\'s registered mobile; the response carries the server quote', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const r = await w.service().requestOtp(actorA, { recipientMobile: B.mobile, amount: '500.00' });
    expect(w.smsTo).toEqual([A.mobile]);
    expect(r).toMatchObject({ otpRequired: true, amount: '500.00', fee: '0.00', total: '500.00', attemptsRemaining: 3 });
    expect(r.challengeId).toMatch(/^d0/);
    expect(() => transferOtpResponse.parse(r)).not.toThrow();
  });

  it('BR-327h: a valid OTP sends once; the same OTP cannot be used again', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '500.00' });
    const res = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '500.00', otp }, 'k1');
    expect(res).toMatchObject({ amount: '500.00', fee: '0.00', total: '500.00', balanceAfter: '500.00', status: 'COMPLETED' });
    expect(res.counterparty.displayName).toBe('B*** K***');
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '500.00', otp }, 'k2')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    expect(w.transfers).toHaveLength(1);
    expect(w.balances.get(`w-${A.customer_id}`)).toBe('500.00');
  });

  it('BR-327i: a wrong code counts an attempt and the third wrong code locks the challenge', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '50.00' });
    const bad = { ...otp, code: '000000' };
    const e1 = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp: bad }, 'k1').catch((e: unknown) => e);
    expect(e1).toMatchObject({ code: 'OTP_INVALID', meta: { attemptsRemaining: 2 } });
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp: bad }, 'k2')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp: bad }, 'k3')).rejects.toMatchObject({ code: 'OTP_LOCKED', status: 429 });
    expect(w.otps.get(otp.challengeId)!.attempts).toBe(3);
    // Locked: even the right code no longer works.
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp }, 'k4')).rejects.toMatchObject({ code: 'OTP_LOCKED' });
    expect(w.ledger).toHaveLength(0);
  });

  it('BR-327j: another customer\'s OTP is rejected exactly like an unknown challenge', async () => {
    const w = new World(); fund(w, A, '1000.00'); fund(w, C, '1000.00');
    const svc = w.service();
    const cOtp = await otpFor(svc, { recipientMobile: B.mobile, amount: '50.00' }, actorOf(C));
    const stolen = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp: cOtp }, 'k1').catch((e: unknown) => e) as AppError;
    const unknown = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp: { challengeId: 'd0000000-0000-4000-8000-000000009999', code: '123456' } }, 'k2').catch((e: unknown) => e) as AppError;
    expect({ code: stolen.code, status: stolen.status, detail: stolen.detail }).toEqual({ code: unknown.code, status: unknown.status, detail: unknown.detail });
    expect(stolen.code).toBe('OTP_INVALID');
    expect(w.otps.get(cOtp.challengeId)!.attempts).toBe(0);
    expect(w.ledger).toHaveLength(0);
  });

  it('BR-327k: the OTP is bound to the recipient and amount it was requested for', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '50.00' });
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '900.00', otp }, 'k1')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(svc.send(actorA, scope, { recipientMobile: C.mobile, amount: '50.00', otp }, 'k2')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    // A probe of an unknown number with a bound OTP learns nothing (OTP_INVALID, not NOT_FOUND).
    await expect(svc.send(actorA, scope, { recipientMobile: '+919899999999', amount: '50.00', otp }, 'k3')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    expect(w.ledger).toHaveLength(0);
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp }, 'k4')).resolves.toMatchObject({ status: 'COMPLETED' });
  });

  it('BR-327l: an expired OTP is OTP_EXPIRED', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '50.00' });
    w.otps.get(otp.challengeId)!.expires_at = new Date(Date.now() - 1000);
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp }, 'k1')).rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('BR-327m: a failed transfer (insufficient balance) does not burn the OTP', async () => {
    const w = new World(); fund(w, A, '40.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '50.00' });
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '50.00', otp }, 'k1')).rejects.toMatchObject({ code: 'WALLET_INSUFFICIENT' });
    expect(w.otps.get(otp.challengeId)!.consumed_at).toBeNull();
  });

  it('BR-327n: with wallet.transfer_otp_required = false no OTP is needed and none is sent', async () => {
    const w = new World(); fund(w, A, '1000.00'); w.config.otpRequired = false;
    const svc = w.service();
    const q = await svc.requestOtp(actorA, { recipientMobile: B.mobile, amount: '20.00' });
    expect(q).toEqual({ otpRequired: false, challengeId: null, expiresAt: null, resendAvailableAt: null, attemptsRemaining: null, amount: '20.00', fee: '0.00', total: '20.00' });
    expect(w.smsTo).toEqual([]);
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '20.00' }, 'k1')).resolves.toMatchObject({ status: 'COMPLETED' });
  });

  it('BR-327o: a missing or non-boolean otp_required setting fails safe (OTP required)', async () => {
    for (const v of [null, 'false', 0]) {
      const w = new World(); fund(w, A, '1000.00'); w.config.otpRequired = v;
      await expect(w.service().send(actorA, scope, { recipientMobile: B.mobile, amount: '20.00' }, 'k1')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });

  it('BR-327p: an idempotent replay returns the first result without a fresh OTP; a changed payload is 409', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '100.00' });
    const first = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00', otp }, 'same');
    const replayNoOtp = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'same');
    const replaySameOtp = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00', otp }, 'same');
    expect(replayNoOtp).toEqual(first);
    expect(replaySameOtp).toEqual(first);
    expect(w.ledger).toHaveLength(2);
    await expect(svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '200.00' }, 'same')).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED', status: 409 });
  });

  it('BR-327q: a transfer by wallet code moves money and returns txnCode of the debit row', async () => {
    const w = new World(); fund(w, A, '1000.00');
    const svc = w.service();
    const otp = await otpFor(svc, { recipientWalletCode: B.wallet_code, amount: '75.50' });
    const res = await svc.send(actorA, scope, { recipientWalletCode: B.wallet_code, amount: '75.50', otp }, 'k1');
    const debit = w.ledger.find((l) => l.direction === 'DEBIT')!;
    expect(res.txnCode).toBe(`TXN-${debit.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`);
    expect(w.transfers[0]!.recipientCustomerId).toBe(B.customer_id);
    expect(() => createTransferResponse.parse(res)).not.toThrow();
  });

  it('BR-327r: own wallet by code is refused on create too', async () => {
    const w = new World(); fund(w, A, '1000.00'); w.config.otpRequired = false;
    await expect(w.service().send(actorA, scope, { recipientWalletCode: A.wallet_code, amount: '20.00' }, 'k1')).rejects.toMatchObject({ code: 'WALLET_TRANSFER_SELF' });
  });
});

describe('BR-327: fee from config', () => {
  it('BR-327s: the ledger records amount and fee as separate rows: sender TRANSFER_OUT amount + TRANSFER_FEE fee, recipient TRANSFER_IN amount, all in paise', async () => {
    const w = new World(); fund(w, A, '1000.00'); w.config.fee = '2.35';
    const svc = w.service();
    const q = await svc.requestOtp(actorA, { recipientMobile: B.mobile, amount: '0.10' }).catch((e: unknown) => e);
    expect(q).toMatchObject({ code: 'WALLET_TRANSFER_LIMIT_EXCEEDED' }); // below the 10.00 minimum
    const otp = await otpFor(svc, { recipientMobile: B.mobile, amount: '100.20' });
    const res = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.20', otp }, 'k1');
    expect(res).toMatchObject({ amount: '100.20', fee: '2.35', total: '102.55', balanceAfter: '897.45' });
    expect(w.ledger.map((l) => [l.direction, l.type, l.amount])).toEqual([
      ['DEBIT', 'TRANSFER_OUT', '100.20'],
      ['DEBIT', 'TRANSFER_FEE', '2.35'],
      ['CREDIT', 'TRANSFER_IN', '100.20'],
    ]);
    // Conservation: what the sender lost = what the recipient gained + the fee row.
    const sum = (dir: string, wallet?: string) => w.ledger.filter((l) => l.direction === dir && (wallet === undefined || l.walletId === wallet)).reduce((t, l) => toPaise(l.amount) + t, 0);
    expect(sum('DEBIT')).toBe(sum('CREDIT') + toPaise('2.35' as Money));
    expect(w.ledger.every((l) => l.walletId === `w-${A.customer_id}` || l.type === 'TRANSFER_IN')).toBe(true);
    expect(w.transfers[0]!.amount).toBe('100.20');
    expect(w.transfers[0]!.feeTxnId).toBe(w.ledger[1]!.id);
    expect(w.audits[0]!.after).toMatchObject({ amount: '100.20', fee: '2.35', total: '102.55', feeTxnId: w.ledger[1]!.id });
  });

  it('BR-327s: a zero fee writes no fee row at all', async () => {
    const w = new World(); fund(w, A, '1000.00'); w.config.fee = '0.00'; w.config.otpRequired = false;
    const res = await w.service().send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'k1');
    expect(w.ledger.map((l) => [l.direction, l.type, l.amount])).toEqual([['DEBIT', 'TRANSFER_OUT', '100.00'], ['CREDIT', 'TRANSFER_IN', '100.00']]);
    expect(w.transfers[0]!.feeTxnId).toBeNull();
    expect(res).toMatchObject({ fee: '0.00', total: '100.00', balanceAfter: '900.00' });
  });

  it('BR-327s: replaying the Idempotency-Key returns the first answer and writes no second set of rows (fee included)', async () => {
    const w = new World(); fund(w, A, '1000.00'); w.config.fee = '2.35'; w.config.otpRequired = false;
    const svc = w.service();
    const first = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'kr');
    const again = await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'kr');
    expect(again).toEqual(first);
    expect(w.ledger).toHaveLength(3);
    expect(w.balances.get(`w-${A.customer_id}`)).toBe('897.65');
  });

  it('BR-327s: a balance that covers the amount but not amount + fee is 402 WALLET_INSUFFICIENT for the TOTAL, and nothing is written', async () => {
    const w = new World(); fund(w, A, '101.00'); w.config.fee = '2.35'; w.config.otpRequired = false;
    const err = await w.service().send(actorA, scope, { recipientMobile: B.mobile, amount: '100.00' }, 'k1').catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'WALLET_INSUFFICIENT', status: 402 });
    expect((err as AppError).extensions).toMatchObject({ required: '102.35', shortfall: '1.35', balance: '101.00' });
    expect(w.ledger).toHaveLength(0);
    expect(w.balances.get(`w-${A.customer_id}`)).toBe('101.00');
  });

  it('BR-327t: a malformed fee fails closed; a missing fee is 0.00', async () => {
    for (const bad of ['-1.00', 'free', 5]) {
      const w = new World(); fund(w, A, '1000.00'); w.config.fee = bad;
      await expect(w.service().requestOtp(actorA, { recipientMobile: B.mobile, amount: '20.00' })).rejects.toMatchObject({ code: 'INTERNAL' });
    }
    const w = new World(); w.config.fee = null;
    expect((await w.service().config(actorA)).fee).toBe('0.00');
  });

  it('BR-327u: GET config exposes the limits, fee and OTP switch from system_config', async () => {
    const w = new World(); w.config.fee = '1.00';
    const c = await w.service().config(actorA);
    expect(c).toEqual({ minAmount: '10.00', maxPerTxn: '2000.00', fee: '1.00', otpRequired: true, noteMaxLength: 100 });
    expect(() => transferConfigResponse.parse(c)).not.toThrow();
    w.config.enabled = false;
    await expect(w.service().config(actorA)).rejects.toMatchObject({ code: 'WALLET_TRANSFER_DISABLED' });
  });
});

describe('BR-327: recent recipients', () => {
  it('BR-327v: only the caller\'s own SENT transfers, distinct, newest first, name + mobile + wallet code only', async () => {
    const w = new World(); fund(w, A, '5000.00'); fund(w, C, '5000.00'); w.config.otpRequired = false;
    const svc = w.service();
    await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '10.00' }, 'k1');
    await svc.send(actorA, scope, { recipientMobile: C.mobile, amount: '10.00' }, 'k2');
    await svc.send(actorA, scope, { recipientMobile: B.mobile, amount: '10.00' }, 'k3');
    // C sends to A: A must NOT see C's full mobile because of that.
    await svc.send(actorOf(C), { ...scope, userId: C.user_id, customerId: C.customer_id }, { recipientMobile: A.mobile, amount: '10.00' }, 'k4');
    const list = await svc.recipients(actorA, { limit: 20 });
    expect(list.items).toEqual([
      { displayName: 'B*** K***', mobile: B.mobile, walletCode: B.wallet_code },
      { displayName: 'C*** D***', mobile: C.mobile, walletCode: C.wallet_code },
    ]);
    const cList = await svc.recipients(actorOf(C), { limit: 20 });
    expect(cList.items.map((i) => i.mobile)).toEqual([A.mobile]);
    expect(() => recentRecipientsResponse.parse(list)).not.toThrow();
    const json = JSON.stringify(list);
    for (const p of PEOPLE) { expect(json).not.toContain(p.customer_id); expect(json).not.toContain(p.user_id); }
    expect(json).not.toMatch(/@|"id"|customerId|userId|email/i);
    expect((await svc.recipients(actorA, { limit: 1 })).items).toHaveLength(1);
  });

  it('BR-327w: a non-customer caller gets an empty list, not 403', async () => {
    const list = await new World().service().recipients({ ...actorA, customerId: null }, { limit: 20 });
    expect(list).toEqual({ items: [] });
  });

  it('BR-327x: the recipient list response schema refuses any extra key (allow-list)', () => {
    expect(recentRecipientsResponse.safeParse({ items: [{ displayName: 'x', mobile: '+919800000002', walletCode: 'TOHFA000000000', customerId: 'c' }] }).success).toBe(false);
  });
});
