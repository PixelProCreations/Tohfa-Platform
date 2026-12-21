/**
 * Customer-to-customer wallet transfers ("Send money", BR-150).
 *
 * ON since migration 0150 (product-owner decision). system_config `wallet_transfer.enabled` is kept
 * as an ops kill switch; every entry point checks it and fails closed when it is not `true`.
 *
 * Money moves only through the ledger: one TRANSFER_OUT debit of the amount on the sender, a
 * separate TRANSFER_FEE debit of the fee (only when the fee is above zero, BR-327) and one TRANSFER_IN
 * credit of the amount on the recipient, inserted by walletService.move in ONE transaction with the transfer
 * record and its audit_log row; the balance triggers (0007) do the rest and reject an overdraft
 * (WALLET_INSUFFICIENT). The Idempotency-Key is claimed first in that transaction, so a replay
 * returns the stored response and moves nothing; a failed attempt rolls the claim back.
 *
 * Both wallets are row-locked (id order) before the caps are read, so concurrent sends from one
 * wallet are serialised: they can neither overdraw nor both slip under a daily/monthly cap.
 *
 * BR-327 (owner Figma designs 2026-12-17): the recipient is named by mobile OR public wallet code;
 * while system_config `wallet.transfer_otp_required` is true the send needs an OTP that was sent
 * to the sender's own registered mobile, BOUND to this recipient identifier and amount, and used
 * once; the sender pays amount + the configured fee (integer paise) as two ledger rows, the credit is the amount.
 */
import { createHash } from 'node:crypto';
import {
  add,
  greaterThan,
  isMoney,
  isNegative,
  lessThan,
  parseMoney,
  toPaise,
  ZERO,
  type Money,
} from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import { writeAuditLog, type AuditEntry } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { eventBus, type EventBus } from '../../events/bus.js';
import { AppError } from '../../http/problem.js';
import {
  beginIdempotent,
  idempotencyStore,
  requireIdempotencyKey,
  type IdempotencyStore,
} from '../../http/idempotency.js';
import { logger } from '../../logger.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { authService } from '../auth/auth.service.js';
import { otpProvider, type OtpCheckInput } from '../auth/otp/index.js';
import { maskMobile } from '../sales/sales.math.js';
import { walletInsufficientError } from '../wallet/wallet.insufficient.js';
import { walletRepo, walletTxnCode, type WalletRepo } from '../wallet/wallet.repo.js';
import { walletService, type WalletService } from '../wallet/wallet.service.js';
import { walletTransfersRepo, type WalletTransfersRepo } from './wallet-transfers.repo.js';
import {
  TRANSFER_NOTE_MAX,
  type AdminListTransfersQuery,
  type AdminListTransfersResponse,
  type CreateTransferBody,
  type CreateTransferResponse,
  type ListTransfersQuery,
  type ListTransfersResponse,
  type RecentRecipientsQuery,
  type RecentRecipientsResponse,
  type TransferConfigResponse,
  type TransferLookupBody,
  type TransferOtpBody,
  type TransferOtpResponse,
  type TransferRecipient,
} from './wallet-transfers.schema.js';

const OPERATION = 'wallet.transfer.send';
const CURSOR_TAG = 'wtr';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MICRO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
/** Every recipient lookup takes at least this long, found or not (BR-150g timing). */
const DEFAULT_LOOKUP_FLOOR_MS = 150;
/** Same body for every "no eligible recipient" outcome: unknown, disabled, deleted or frozen. */
const RECIPIENT_NOT_FOUND_DETAIL = 'No customer account uses this mobile number.';
const RECIPIENT_CODE_NOT_FOUND_DETAIL = 'No customer wallet has this wallet ID.';
/** otp_verifications.purpose for a transfer confirmation (0266 widens the CHECK). */
export const TRANSFER_OTP_PURPOSE = 'WALLET_TRANSFER';
/** One body for "no such challenge", "not yours", "wrong purpose": nothing to tell them apart. */
const OTP_UNKNOWN_DETAIL = 'This OTP is not valid. Request a new one.';

/** A recipient named by exactly one identifier (the request schema guarantees it). */
interface RecipientSelector {
  recipientMobile?: string | undefined;
  recipientWalletCode?: string | undefined;
}

/**
 * BR-327: what an OTP is bound to. The identifier as typed (not the resolved customer), so a bound
 * OTP used against any other recipient is OTP_INVALID before the recipient is even looked up and a
 * stolen OTP cannot be used to probe numbers.
 */
export function transferOtpContextHash(userId: string, sel: RecipientSelector, amount: Money): string {
  const target = sel.recipientMobile !== undefined ? `M:${sel.recipientMobile}` : `W:${sel.recipientWalletCode ?? ''}`;
  return createHash('sha256').update(`wallet-transfer|${userId}|${target}|${toPaise(amount)}`).digest('hex');
}

/** The BR-32 issuer and the BR-225 provider check, injectable for tests. */
export interface TransferOtpGateway {
  /** Sends a code to this (the caller's own) mobile: cooldown, attempts and expiry as BR-32. */
  send(mobile: string): Promise<{
    challengeId: string;
    expiresAt: string;
    resendAvailableAt: string;
    attemptsRemaining: number;
    _mockCode?: string;
  }>;
  check(input: OtpCheckInput): Promise<boolean>;
}

const defaultOtpGateway: TransferOtpGateway = {
  send: async (mobile) =>
    (await authService.sendOtp({ mobile, purpose: TRANSFER_OTP_PURPOSE })) as Awaited<ReturnType<TransferOtpGateway['send']>>,
  check: (input) => otpProvider.check(input),
};

/** "Ravi Kumar" -> "R*** K***": enough to confirm a recipient, not enough to identify a stranger. */
export function maskName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '***';
  return parts.map((p) => `${p.charAt(0).toUpperCase()}***`).join(' ');
}

interface TransferConfig {
  minAmount: Money;
  maxPerTxn: Money;
  maxDaily: Money;
  maxMonthly: Money;
  maxDailyCount: number;
  /** BR-327: anything but boolean false means required (fail safe). */
  otpRequired: boolean;
  /** BR-327: >= 0.00; a missing key is 0.00, a malformed one fails closed. */
  fee: Money;
}

function configFee(v: unknown): Money {
  if (v === null || v === undefined) return ZERO;
  if (typeof v === 'string' && isMoney(v) && !isNegative(parseMoney(v))) return parseMoney(v);
  throw new AppError('INTERNAL', { detail: 'system_config.wallet_transfer.fee is not a money value >= 0 (BR-327).' });
}

function configMoney(key: string, v: unknown): Money {
  if (typeof v === 'string' && isMoney(v) && greaterThan(parseMoney(v), parseMoney('0'))) return parseMoney(v);
  throw new AppError('INTERNAL', { detail: `system_config.${key} is missing or is not a positive money value (BR-150).` });
}

function configCount(key: string, v: unknown): number {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
  throw new AppError('INTERNAL', { detail: `system_config.${key} is missing or is not a positive integer (BR-150).` });
}

export interface WalletTransfersService {
  lookup(actor: Actor, body: TransferLookupBody): Promise<TransferRecipient>;
  /** BR-327: limits, fee and the OTP switch for the "Send Money" screen. */
  config(actor: Actor): Promise<TransferConfigResponse>;
  /** BR-327: the caller's own recent recipients (sent transfers only). */
  recipients(actor: Actor, query: RecentRecipientsQuery): Promise<RecentRecipientsResponse>;
  /** BR-327: quote + OTP to the caller's own mobile, bound to this recipient and amount. */
  requestOtp(actor: Actor, body: TransferOtpBody): Promise<TransferOtpResponse>;
  send(actor: Actor, scope: ResolvedScope, body: CreateTransferBody, idempotencyKey: string | undefined): Promise<CreateTransferResponse>;
  list(actor: Actor, query: ListTransfersQuery): Promise<ListTransfersResponse>;
  adminList(query: AdminListTransfersQuery): Promise<AdminListTransfersResponse>;
}

export function createWalletTransfersService(
  deps: {
    repo?: WalletTransfersRepo;
    wallets?: WalletRepo;
    walletSvc?: WalletService;
    idempotency?: IdempotencyStore;
    db?: Executor;
    runTx?: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;
    bus?: Pick<EventBus, 'publish'>;
    audit?: (tx: Executor, entry: AuditEntry) => Promise<unknown>;
    lookupFloorMs?: number;
    otp?: TransferOtpGateway;
  } = {},
): WalletTransfersService {
  const repo = deps.repo ?? walletTransfersRepo;
  const wallets = deps.wallets ?? walletRepo;
  const walletSvc = deps.walletSvc ?? walletService;
  const idempotency = deps.idempotency ?? idempotencyStore;
  const db = deps.db ?? pool;
  const runTx = deps.runTx ?? withTransaction;
  const bus = deps.bus ?? eventBus;
  const audit = deps.audit ?? writeAuditLog;
  const lookupFloorMs = deps.lookupFloorMs ?? DEFAULT_LOOKUP_FLOOR_MS;
  const otp = deps.otp ?? defaultOtpGateway;

  /** Feature flag first (BR-150a), then the limits; anything malformed fails closed. */
  async function loadEnabledConfig(ex: Executor): Promise<TransferConfig> {
    const raw = await repo.getConfig(ex);
    if (raw.enabled !== true) {
      throw new AppError('WALLET_TRANSFER_DISABLED', { detail: 'Sending money to another customer is not available.' });
    }
    const cfg = {
      minAmount: configMoney('wallet_transfer.min_amount', raw.minAmount),
      maxPerTxn: configMoney('wallet_transfer.max_per_txn', raw.maxPerTxn),
      maxDaily: configMoney('wallet_transfer.max_daily', raw.maxDaily),
      maxMonthly: configMoney('wallet_transfer.max_per_month', raw.maxMonthly),
      maxDailyCount: configCount('wallet_transfer.max_daily_count', raw.maxDailyCount),
      otpRequired: raw.otpRequired !== false,
      fee: configFee(raw.fee),
    };
    if (greaterThan(cfg.minAmount, cfg.maxPerTxn)) {
      throw new AppError('INTERNAL', { detail: 'system_config wallet_transfer.min_amount exceeds max_per_txn (BR-150).' });
    }
    return cfg;
  }

  function requireCustomer(actor: Actor): string {
    if (actor.customerId === null) {
      throw new AppError('FORBIDDEN', { detail: 'Only a customer account can send wallet money.' });
    }
    return actor.customerId;
  }

  /**
   * BR-150j: the sender must be an ACTIVE (OTP-verified: PENDING becomes ACTIVE only on a verified
   * mobile OTP), non-deleted customer whose wallet, if it has one, is ACTIVE.
   */
  async function assertSenderEligible(ex: Executor, customerId: string): Promise<{ mobile: string }> {
    const me = await repo.findEligibility(ex, customerId);
    const ok = me !== null && me.user_status === 'ACTIVE' && !me.user_deleted && !me.customer_deleted
      && (me.wallet_status === null || me.wallet_status === 'ACTIVE');
    if (!ok) {
      throw new AppError('FORBIDDEN', {
        detail: 'Your account must be active with a verified mobile number and an active wallet to send money.',
      });
    }
    return { mobile: me.mobile };
  }

  function selectorOf(body: { recipientMobile?: string | undefined; recipientWalletCode?: string | undefined }): RecipientSelector {
    const n = (body.recipientMobile !== undefined ? 1 : 0) + (body.recipientWalletCode !== undefined ? 1 : 0);
    if (n !== 1) {
      throw new AppError('VALIDATION_FAILED', {
        detail: 'Send exactly one of recipientMobile or recipientWalletCode.',
        errors: { 'body.recipientMobile': ['Send exactly one of recipientMobile or recipientWalletCode.'] },
      });
    }
    return body.recipientMobile !== undefined
      ? { recipientMobile: body.recipientMobile }
      : { recipientWalletCode: body.recipientWalletCode };
  }

  function checkPerTransferLimits(cfg: TransferConfig, amount: Money): void {
    if (lessThan(amount, cfg.minAmount)) {
      throw new AppError('WALLET_TRANSFER_LIMIT_EXCEEDED', { detail: `The minimum transfer is INR ${cfg.minAmount}.` });
    }
    if (greaterThan(amount, cfg.maxPerTxn)) {
      throw new AppError('WALLET_TRANSFER_LIMIT_EXCEEDED', { detail: `The maximum per transfer is INR ${cfg.maxPerTxn}.` });
    }
  }

  function parseAmount(raw: string): Money {
    if (!isMoney(raw)) {
      throw new AppError('VALIDATION_FAILED', { detail: 'amount must be a money string.', errors: { 'body.amount': ['Invalid money value.'] } });
    }
    return parseMoney(raw);
  }

  /**
   * BR-327: the OTP must be this caller's WALLET_TRANSFER challenge, unused, unlocked, unexpired,
   * bound to this recipient identifier and amount, with the right code. A wrong code is counted on
   * the POOL (`db`), so the rollback of this failed send does not undo it; the claim is made on
   * `tx`, so a send that fails later (balance, caps) leaves the OTP usable for a retry.
   */
  async function verifyTransferOtp(
    tx: Executor,
    actor: Actor,
    senderMobile: string,
    sel: RecipientSelector,
    amount: Money,
    given: CreateTransferBody['otp'],
  ): Promise<void> {
    if (given === undefined) {
      throw new AppError('VALIDATION_FAILED', {
        detail: 'An OTP is required to send money. Request one and send it with the transfer.',
        errors: { 'body.otp': ['Required: { challengeId, code } from POST /wallets/me/transfers/otp.'] },
      });
    }
    const row = await repo.findOtpChallenge(tx, given.challengeId);
    if (row === null || row.purpose !== TRANSFER_OTP_PURPOSE || row.user_id !== actor.userId || row.mobile !== senderMobile) {
      throw new AppError('OTP_INVALID', { status: 422, detail: OTP_UNKNOWN_DETAIL });
    }
    if (row.consumed_at !== null) {
      throw new AppError('OTP_INVALID', { status: 422, detail: 'This OTP has already been used. Request a new one.' });
    }
    if (row.locked_at !== null || row.attempts >= row.max_attempts) {
      throw new AppError('OTP_LOCKED', { status: 429, detail: 'Too many wrong codes. Request a new OTP.' });
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      throw new AppError('OTP_EXPIRED', { detail: 'This OTP has expired. Request a new one.' });
    }
    if (row.context_hash !== transferOtpContextHash(actor.userId, sel, amount)) {
      throw new AppError('OTP_INVALID', { status: 422, detail: 'This OTP was requested for a different recipient or amount.' });
    }
    const ok = await otp.check({ mobile: row.mobile, code: given.code, codeHash: row.code_hash });
    if (!ok) {
      const attempts = row.attempts + 1;
      const lock = attempts >= row.max_attempts;
      await repo.countOtpFailure(db, row.id, lock);
      if (lock) {
        throw new AppError('OTP_LOCKED', { status: 429, detail: 'Too many wrong codes. Request a new OTP.' });
      }
      throw new AppError('OTP_INVALID', {
        status: 422,
        detail: 'Wrong OTP.',
        meta: { attemptsRemaining: row.max_attempts - attempts },
      });
    }
    if (!(await repo.consumeOtpChallenge(tx, row.id))) {
      throw new AppError('OTP_INVALID', { status: 422, detail: 'This OTP has already been used. Request a new one.' });
    }
  }

  async function resolveRecipient(ex: Executor, senderCustomerId: string, sel: RecipientSelector) {
    const recipient = sel.recipientMobile !== undefined
      ? await repo.findCustomerByMobile(ex, sel.recipientMobile)
      : await repo.findCustomerByWalletCode(ex, sel.recipientWalletCode ?? '');
    if (recipient === null) {
      throw new AppError('NOT_FOUND', {
        detail: sel.recipientMobile !== undefined ? RECIPIENT_NOT_FOUND_DETAIL : RECIPIENT_CODE_NOT_FOUND_DETAIL,
      });
    }
    if (recipient.customer_id === senderCustomerId) {
      throw new AppError('WALLET_TRANSFER_SELF', { detail: 'You cannot send money to your own wallet.' });
    }
    return recipient;
  }

  async function walletFor(ex: Executor, customerId: string) {
    return (await wallets.findWalletByOwner(ex, 'CUSTOMER', customerId)) ?? (await wallets.createWallet(ex, 'CUSTOMER', customerId));
  }

  async function publishSafely(name: 'wallet.credited' | 'wallet.debited', payload: { userId: string; amount: string; balance: string; reference: string }) {
    try {
      await bus.publish(name, payload);
    } catch (err) {
      logger.warn({ err, name, reference: payload.reference }, 'wallet transfer event not published (transfer unaffected)');
    }
  }

  return {
    async lookup(actor, body) {
      const me = requireCustomer(actor);
      const started = Date.now();
      try {
        await loadEnabledConfig(db);
        await assertSenderEligible(db, me);
        const r = await resolveRecipient(db, me, selectorOf({ recipientMobile: body.mobile, recipientWalletCode: body.walletCode }));
        // BR-150g: a customer never sees another customer's full name here, only the masked one.
        // (Admins read the full name through the admin transfer list, BR-150l.)
        return { displayName: maskName(r.full_name), mobileMasked: maskMobile(r.mobile) };
      } finally {
        // Pad found and not-found alike so response time does not tell them apart.
        const wait = lookupFloorMs - (Date.now() - started);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      }
    },

    async config(actor) {
      requireCustomer(actor);
      const cfg = await loadEnabledConfig(db);
      return {
        minAmount: cfg.minAmount,
        maxPerTxn: cfg.maxPerTxn,
        fee: cfg.fee,
        otpRequired: cfg.otpRequired,
        noteMaxLength: TRANSFER_NOTE_MAX,
      };
    },

    async recipients(actor, query) {
      // Own scope only: a caller with no customer profile has nobody, not a 403.
      if (actor.customerId === null) return { items: [] };
      const rows = await repo.listRecentRecipients(db, actor.customerId, query.limit);
      return {
        // Masked like the lookup (BR-150g): the list must not reveal a name the lookup withheld.
        items: rows.map((r) => ({ displayName: maskName(r.full_name), mobile: r.mobile, walletCode: r.wallet_code })),
      };
    },

    async requestOtp(actor, body) {
      const me = requireCustomer(actor);
      const amount = parseAmount(body.amount);
      const sel = selectorOf(body);
      const cfg = await loadEnabledConfig(db);
      checkPerTransferLimits(cfg, amount);
      const sender = await assertSenderEligible(db, me);
      await resolveRecipient(db, me, sel);
      const quote = { amount, fee: cfg.fee, total: add(amount, cfg.fee) };
      if (!cfg.otpRequired) {
        return { otpRequired: false, challengeId: null, expiresAt: null, resendAvailableAt: null, attemptsRemaining: null, ...quote };
      }
      // Always the caller's OWN registered mobile, never a number from the request.
      const sent = await otp.send(sender.mobile);
      await repo.bindOtpChallenge(db, sent.challengeId, transferOtpContextHash(actor.userId, sel, amount));
      return {
        otpRequired: true,
        challengeId: sent.challengeId,
        expiresAt: sent.expiresAt,
        resendAvailableAt: sent.resendAvailableAt,
        attemptsRemaining: sent.attemptsRemaining,
        ...quote,
        ...(sent._mockCode !== undefined ? { _mockCode: sent._mockCode } : {}),
      };
    },

    async send(actor, scope, body, idempotencyKey) {
      const key = requireIdempotencyKey(idempotencyKey);
      const me = requireCustomer(actor);
      const amount = parseAmount(body.amount);
      const sel = selectorOf(body);
      const note = body.note ?? null;

      const outcome = await runTx(async (tx) => {
        const idem = await beginIdempotent<CreateTransferResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: OPERATION,
          // The OTP is deliberately NOT part of the fingerprint: a replay of the same transfer needs
          // no fresh OTP (BR-327p), and the claim comes before any OTP check.
          request: sel.recipientMobile !== undefined
            ? { recipientMobile: sel.recipientMobile, amount, note }
            : { recipientWalletCode: sel.recipientWalletCode, amount, note },
        });
        if (idem.replay) return { replayed: true as const, response: idem.response };

        const cfg = await loadEnabledConfig(tx);
        checkPerTransferLimits(cfg, amount);

        const sender = await assertSenderEligible(tx, me);
        if (cfg.otpRequired) await verifyTransferOtp(tx, actor, sender.mobile, sel, amount, body.otp);
        const recipient = await resolveRecipient(tx, me, sel);
        // BR-327: integer paise. The sender pays amount + fee; the recipient receives the amount.
        const fee = cfg.fee;
        const total = add(amount, fee);
        const senderWallet = await walletFor(tx, me);
        const recipientWallet = await walletFor(tx, recipient.customer_id);
        // Serialises concurrent transfers touching either wallet, so the caps below cannot be
        // raced, the overdraft check sees committed balances, and opposite transfers lock in order.
        await repo.lockWallets(tx, [senderWallet.id, recipientWallet.id]);

        const stats = await repo.sentStats(tx, me);
        if (stats.day_count + 1 > cfg.maxDailyCount) {
          throw new AppError('WALLET_TRANSFER_LIMIT_EXCEEDED', {
            detail: `You can make at most ${cfg.maxDailyCount} transfers per day.`,
          });
        }
        if (greaterThan(add(parseMoney(stats.day_total), amount), cfg.maxDaily)) {
          throw new AppError('WALLET_TRANSFER_LIMIT_EXCEEDED', {
            detail: `This transfer would exceed the daily limit of INR ${cfg.maxDaily}.`,
          });
        }
        if (greaterThan(add(parseMoney(stats.month_total), amount), cfg.maxMonthly)) {
          throw new AppError('WALLET_TRANSFER_LIMIT_EXCEEDED', {
            detail: `This transfer would exceed the monthly limit of INR ${cfg.maxMonthly}.`,
          });
        }

        // BR-327: the sender must cover the amount AND the fee. Checked here, after the wallet lock, so the
        // refusal reports the real requirement; the 0007 trigger stays the final authority on each row.
        const senderBalance = await wallets.findWalletBalance(tx, senderWallet.id);
        if (senderBalance !== null && lessThan(parseMoney(senderBalance), total)) {
          throw walletInsufficientError({ balance: senderBalance, required: total, detail: 'Insufficient wallet balance.' });
        }

        const transferId = await repo.newId(tx);
        // Ledger (one transaction): sender TRANSFER_OUT amount, sender TRANSFER_FEE fee (only when the fee is
        // above zero), recipient TRANSFER_IN amount. Debits = credits + the fee row. There is no platform wallet:
        // the fee row is the sender's debit only (open owner decision where the fee is credited).
        const debit = await walletSvc.move(scope, {
          walletId: senderWallet.id,
          idempotencyKey: `wallet_transfer:${transferId}:out`,
          direction: 'DEBIT',
          type: 'TRANSFER_OUT',
          amount,
          refType: 'WALLET_TRANSFER',
          refId: transferId,
          remarks: note,
          createdBy: actor.userId,
        }, tx);
        const feeRow = greaterThan(fee, ZERO)
          ? await walletSvc.move(scope, {
            walletId: senderWallet.id,
            idempotencyKey: `wallet_transfer:${transferId}:fee`,
            direction: 'DEBIT',
            type: 'TRANSFER_FEE',
            amount: fee,
            refType: 'WALLET_TRANSFER',
            refId: transferId,
            remarks: null,
            createdBy: actor.userId,
          }, tx)
          : null;
        const credit = await walletSvc.move(scope, {
          walletId: recipientWallet.id,
          idempotencyKey: `wallet_transfer:${transferId}:in`,
          direction: 'CREDIT',
          type: 'TRANSFER_IN',
          amount,
          refType: 'WALLET_TRANSFER',
          refId: transferId,
          remarks: note,
          createdBy: actor.userId,
        }, tx);
        // The sender's balance after BOTH debits.
        const senderBalanceAfter = (feeRow ?? debit).balanceAfter;

        const row = await repo.insertTransfer(tx, {
          id: transferId,
          senderCustomerId: me,
          recipientCustomerId: recipient.customer_id,
          senderWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amount,
          note,
          debitTxnId: debit.id,
          creditTxnId: credit.id,
          feeTxnId: feeRow?.id ?? null,
          createdBy: actor.userId,
        });

        // BR-150m: same transaction, so a rolled-back transfer leaves no audit trail.
        await audit(tx, {
          actorId: actor.userId,
          actorRole: 'CUSTOMER',
          actionCode: OPERATION,
          entityType: 'wallet_transfer',
          entityId: transferId,
          after: {
            senderCustomerId: me,
            recipientCustomerId: recipient.customer_id,
            amount,
            fee,
            total,
            note,
            debitTxnId: debit.id,
            creditTxnId: credit.id,
            feeTxnId: feeRow?.id ?? null,
          },
        });

        const response: CreateTransferResponse = {
          id: transferId,
          direction: 'SENT',
          amount,
          counterparty: { displayName: maskName(recipient.full_name), mobileMasked: maskMobile(recipient.mobile) },
          note,
          status: 'COMPLETED',
          createdAt: row.created_at.toISOString(),
          balanceAfter: senderBalanceAfter,
          txnCode: walletTxnCode(debit.id),
          fee,
          total,
        };
        await idem.complete(response);
        return {
          replayed: false as const,
          response,
          credited: { userId: recipient.user_id, amount, balance: credit.balanceAfter, reference: transferId },
          debited: { userId: actor.userId, amount: total, balance: senderBalanceAfter, reference: transferId },
        };
      });

      // After commit, never on a replay. Delivery is best-effort and never fails the transfer.
      if (!outcome.replayed) {
        await publishSafely('wallet.credited', outcome.credited);
        await publishSafely('wallet.debited', outcome.debited);
      }
      return outcome.response;
    },

    async list(actor, query) {
      if (actor.customerId === null) return { items: [], page: { nextCursor: null, hasMore: false } };
      const after = cursorFrom(query.cursor);
      const rows = await repo.listForCustomer(db, actor.customerId, after, query.limit);
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const last = page[page.length - 1];
      return {
        items: page.map((r) => ({
          id: r.id,
          direction: r.sender_customer_id === actor.customerId ? ('SENT' as const) : ('RECEIVED' as const),
          amount: parseMoney(r.amount),
          counterparty: { displayName: maskName(r.counterparty_name), mobileMasked: maskMobile(r.counterparty_mobile) },
          note: r.note,
          status: 'COMPLETED' as const,
          createdAt: r.created_at.toISOString(),
        })),
        page: {
          nextCursor: hasMore && last !== undefined ? encodeCursor({ ts: last.cursor_ts, id: last.id }) : null,
          hasMore,
        },
      };
    },

    async adminList(query) {
      if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
        throw new AppError('VALIDATION_FAILED', { detail: 'from must not be after to.', errors: { 'query.from': ['from is after to.'] } });
      }
      if (query.minAmount !== undefined && query.maxAmount !== undefined
        && greaterThan(parseMoney(query.minAmount), parseMoney(query.maxAmount))) {
        throw new AppError('VALIDATION_FAILED', { detail: 'minAmount must not exceed maxAmount.', errors: { 'query.minAmount': ['minAmount exceeds maxAmount.'] } });
      }
      const after = cursorFrom(query.cursor);
      const rows = await repo.listAdmin(db, {
        customerId: query.customerId,
        from: query.from,
        to: query.to,
        minAmount: query.minAmount,
        maxAmount: query.maxAmount,
      }, after, query.limit);
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const last = page[page.length - 1];
      return {
        items: page.map((r) => ({
          id: r.id,
          amount: parseMoney(r.amount),
          note: r.note,
          status: 'COMPLETED' as const,
          createdAt: r.created_at.toISOString(),
          sender: { customerId: r.sender_customer_id, fullName: r.sender_name, mobile: r.sender_mobile },
          recipient: { customerId: r.recipient_customer_id, fullName: r.recipient_name, mobile: r.recipient_mobile },
          debitTxnId: r.debit_txn_id,
          creditTxnId: r.credit_txn_id,
        })),
        page: {
          nextCursor: hasMore && last !== undefined ? encodeCursor({ ts: last.cursor_ts, id: last.id }) : null,
          hasMore,
        },
      };
    },
  };
}

function cursorFrom(raw: string | undefined): { ts: string; id: string } | undefined {
  if (raw === undefined || raw.length === 0) return undefined;
  const after = decodeCursor(raw);
  if (after === null) {
    throw new AppError('VALIDATION_FAILED', {
      detail: 'cursor is not a value returned by this endpoint.',
      errors: { 'query.cursor': ['Invalid cursor.'] },
    });
  }
  return after;
}

export function encodeCursor(k: { ts: string; id: string }): string {
  return Buffer.from(JSON.stringify([CURSOR_TAG, k.ts, k.id]), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): { ts: string; id: string } | null {
  try {
    const p: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (Array.isArray(p) && p.length === 3 && p[0] === CURSOR_TAG && typeof p[1] === 'string' && typeof p[2] === 'string'
      && MICRO_TS_RE.test(p[1]) && UUID_RE.test(p[2])) {
      return { ts: p[1], id: p[2] };
    }
  } catch {
    // fall through
  }
  return null;
}

export const walletTransfersService: WalletTransfersService = createWalletTransfersService();
