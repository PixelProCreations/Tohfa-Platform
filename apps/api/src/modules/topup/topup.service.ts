import { compare, fromPaise, greaterThan, isMoney, parseMoney, toPaise, RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { readTopupLimits } from '../wallet/topupLimits.js';
import { config } from '../../config.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import {
  beginIdempotent,
  idempotencyStore,
  requireIdempotencyKey,
  type IdempotencyStore,
} from '../../http/idempotency.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { paymentGateway, type PaymentGateway } from '../../payments/index.js';
import { walletService, type WalletService } from '../wallet/wallet.service.js';
import { createWalletCreditedPublisher, type WalletCreditedPublisher } from './topup.events.js';
import { orderPaymentService, type OrderPaymentService } from '../orders/orders.payment.service.js';
import {
  topupRepo,
  type TopupRecord,
  type TopupRepo,
  type TopupWithPayment,
} from './topup.repo.js';
import type {
  CashTopupCreateInput,
  CashTopupCustomerLookupQuery,
  CashTopupCustomerLookupResponse,
  CreateTopupInput,
  TopupIntentResponse,
  WebhookResponse,
} from './topup.schema.js';
import { maskMobile } from '../sales/sales.math.js';
import type { TopupReceiptResponse } from './topup.schema.js';
import type { WalletTransactionResponse } from '../wallet/wallet.schema.js';

export interface TopupService {
  /** BR-183: own top-up receipt (transaction id, balanceAfter, status). Foreign or unknown id is 404. */
  getTopupReceipt(actor: Actor, topupId: string): Promise<TopupReceiptResponse>;

  createTopup(
    actor: Actor,
    scope: ResolvedScope,
    input: CreateTopupInput,
    idempotencyKey?: string,
  ): Promise<TopupIntentResponse>;

  processCashTopup(
    actor: Actor,
    scope: ResolvedScope,
    customerId: string,
    input: CashTopupCreateInput,
    idempotencyKey?: string,
  ): Promise<WalletTransactionResponse>;

  processRazorpayWebhook(
    rawBody: Buffer | string,
    signature: string | undefined,
    eventId: string | undefined,
  ): Promise<WebhookResponse>;

  reconcilePendingTopups(olderThanMinutes?: number): Promise<{ reconciledCount: number }>;

  /**
   * BR-91i: find the customer standing at the counter for a cash top-up, by exact mobile or code.
   *
   * WHY no BR-91 visibility predicate here: BR-91 makes a customer visible to a Sub admin once
   * they have a SUCCESS top-up at the warehouse. Gating THIS lookup on that predicate meant a
   * customer's first top-up at a warehouse could never be started, because the action that grants
   * visibility was blocked by the visibility check. The exposure stays narrow: exact match only
   * (no browsing), the mobile is masked, and the shape is the sales counter's allow-list.
   * Customer list/detail and the sales counter lookup keep BR-91 unchanged.
   */
  lookupCashTopupCustomers(scope: ResolvedScope, query: CashTopupCustomerLookupQuery): Promise<CashTopupCustomerLookupResponse>;
}

const systemScope: ResolvedScope = {
  level: ScopeLevel.ALL,
  permission: 'wallet.topup.digital',
  roleCode: RoleCode.SUPER_ADMIN,
  warehouseIds: [],
  zoneIds: [],
  userId: '00000000-0000-0000-0000-000000000000',
};

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

/** The `operation` recorded on an idempotency_keys claim for a cash top-up (BR-18d). */
const CASH_TOPUP_OPERATION = 'wallet.cash_topup.process';

export function createTopupService(opts: {
  repo?: TopupRepo;
  gateway?: PaymentGateway;
  walletSvc?: WalletService;
  db?: Executor;
  runTx?: TransactionRunner;
  idempotency?: IdempotencyStore;
  publishWalletCredited?: WalletCreditedPublisher;
  /**
   * BR-305: Razorpay has ONE webhook URL per account, so captures for gateway-paid orders arrive
   * here too. An event whose gateway order is not a top-up's is handed to the order payment
   * service (the same confirm function POST /orders/{id}/payment/verify uses).
   */
  orderPayments?: Pick<OrderPaymentService, 'handleWebhookEvent'>;
} = {}): TopupService {
  const repo = opts.repo ?? topupRepo;
  const gateway = opts.gateway ?? paymentGateway;
  const walletSvc = opts.walletSvc ?? walletService;
  const db = opts.db ?? pool;
  const runTx: TransactionRunner = opts.runTx ?? ((fn) => withTransaction(fn));
  const idempotency = opts.idempotency ?? idempotencyStore;
  // BR-163: wallet.credited after commit, best-effort; never on a replay.
  const publishWalletCredited =
    opts.publishWalletCredited ?? createWalletCreditedPublisher({ db });
  const orderPayments = opts.orderPayments ?? orderPaymentService;

  /** Not a top-up's gateway order: an online order's capture/failure (BR-305), or not ours. */
  async function delegateToOrders(event: ReturnType<PaymentGateway['parseEvent']>): Promise<WebhookResponse> {
    const handled = await orderPayments.handleWebhookEvent(event);
    return handled.duplicate === undefined ? { received: true } : { received: true, duplicate: handled.duplicate };
  }

  return {
    async getTopupReceipt(actor, topupId) {
      const row = actor.customerId ? await repo.findOwnTopupReceipt(db, actor.customerId, topupId) : null;
      if (row === null) throw new AppError('NOT_FOUND', { detail: `No top-up with id ${topupId} is visible to you.` });
      const done = row.status === 'SUCCESS';
      return {
        topupId: row.id,
        status: row.status,
        amount: row.amount as TopupReceiptResponse['amount'],
        currency: 'INR',
        mode: row.channel,
        transactionId: done ? row.wallet_txn_id : null,
        balanceAfter: done && row.balance_after !== null ? (row.balance_after as TopupReceiptResponse['balanceAfter']) : null,
        createdAt: row.created_at.toISOString(),
        completedAt: done ? (row.txn_at ?? row.updated_at ?? row.created_at).toISOString() : null,
      };
    },

    async createTopup(actor, _scope, input, idempotencyKey) {
      if (!actor.customerId && !actor.roles.some((r) => r.code === RoleCode.CUSTOMER)) {
        throw new AppError('FORBIDDEN', {
          status: 403,
          detail: 'Only customer accounts can initiate digital top-ups.',
        });
      }

      const wallet = await walletSvc.getWalletForActor(actor);
      const amountPaise = toPaise(input.amount);
      if (amountPaise <= 0) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Top-up amount must be positive.',
        });
      }

      // BR-193: per-top-up limits from system_config (defaults when unset).
      const limits = await readTopupLimits(db);
      if (compare(input.amount, limits.min) < 0 || compare(input.amount, limits.max) > 0) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: `Top-up amount must be between INR ${limits.min} and INR ${limits.max}.`,
          errors: { 'body.amount': [`Must be between ${limits.min} and ${limits.max}`] },
          meta: { topupLimits: limits },
        });
      }

      const receipt = `topup_${wallet.id.slice(0, 8)}_${Date.now()}`;
      const gatewayOrder = await gateway.createOrder({
        amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          walletId: wallet.id,
          customerId: actor.customerId ?? '',
          ...(idempotencyKey ? { idempotencyKey } : {}),
        },
      });

      const { topup } = await repo.createTopupIntent(db, {
        walletId: wallet.id,
        customerId: actor.customerId,
        channel: input.mode,
        amount: input.amount,
        gatewayOrderId: gatewayOrder.gatewayOrderId,
      });

      const presetAmounts = await repo.getPresetAmounts(db);

      const razorpayKeyId =
        gateway.provider === 'razorpay'
          ? config.RAZORPAY_KEY_ID
          : 'rzp_test_mock_publishable_key';

      return {
        topupId: topup.id,
        gateway: 'RAZORPAY',
        gatewayOrderId: gatewayOrder.gatewayOrderId,
        amount: input.amount,
        currency: 'INR',
        status: 'PENDING',
        razorpayKeyId,
        presetAmounts,
      };
    },

    async processCashTopup(actor, scope, customerId, input, idempotencyKey) {
      // docs/openapi.yaml IdempotencyKeyHeader is `required: true` on this money-moving POST
      // (CLAUDE.md 2.4); without a key a retry cannot be told from a second top-up.
      const key = requireIdempotencyKey(idempotencyKey);
      const fiscalCashTag = input.fiscalCashTag?.trim();
      if (!fiscalCashTag) {
        throw new AppError('FISCAL_TAG_REQUIRED', {
          status: 422,
          detail: 'Fiscal cash tag is mandatory for cash top-up.',
        });
      }

      if (scope.warehouseIds && scope.warehouseIds.length > 0 && !scope.warehouseIds.includes(input.warehouseId)) {
        throw new AppError('WAREHOUSE_SCOPE_VIOLATION', {
          status: 403,
          detail: 'Actor cannot process cash top-ups for other warehouses.',
        });
      }

      // BR-19: the cap is system_config `cash_topup_cap` and nothing else. The comparison is exact,
      // in integer paise through the Money helpers (CLAUDE.md 2.2); it used to be
      // `Number(amount) > Number(cap)`, which rounds both to binary floats and, for a cap that is
      // not a number (e.g. "10,000.00"), compared against NaN and let every amount through. A
      // missing or malformed cap therefore fails closed instead of leaving the top-up unbounded.
      const configuredCap = await repo.getCashTopupCap(db);
      if (configuredCap === null || !isMoney(configuredCap)) {
        throw new AppError('INTERNAL', {
          detail: 'system_config.cash_topup_cap is missing or is not a money value.',
        });
      }
      const cap = parseMoney(configuredCap);
      if (greaterThan(input.amount, cap)) {
        throw new AppError('CASH_LIMIT_EXCEEDED', {
          status: 422,
          detail: `Cash top-up is capped at INR ${cap} per transaction.`,
        });
      }

      const wallet = await repo.findCustomerWallet(db, customerId);
      if (!wallet) {
        throw new AppError('NOT_FOUND', {
          status: 404,
          detail: 'Customer wallet not found.',
        });
      }

      const outcome = await runTx(async (tx) => {
        // BR-18d: claim the Idempotency-Key BEFORE inserting the top-up. The insert used to run
        // first, so a replay collided on uq_topups_fiscal_cash_tag and the client got 409
        // CONFLICT for a top-up that had in fact succeeded. Now a replay (same key, same body)
        // returns the stored original response and writes nothing; the same key with a different
        // body is 409 IDEMPOTENCY_KEY_REUSED. The claim shares this transaction, so a top-up that
        // fails leaves the key unclaimed (http/idempotency.ts).
        const idem = await beginIdempotent<WalletTransactionResponse>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: CASH_TOPUP_OPERATION,
          request: { customerId, body: input },
        });
        if (idem.replay) return { replayed: true as const, walletTxn: idem.response };

        let createdTopup: TopupRecord;
        try {
          createdTopup = await repo.createCashTopup(tx, {
            walletId: wallet.id,
            customerId,
            warehouseId: input.warehouseId,
            processedBy: actor.userId,
            amount: input.amount,
            fiscalCashTag,
          });
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          if (pgErr.code === '23505') {
            throw new AppError('CONFLICT', {
              status: 409,
              detail: `Fiscal cash tag ${fiscalCashTag} has already been used.`,
            });
          }
          if (pgErr.code === '23514') {
            throw new AppError('CASH_LIMIT_EXCEEDED', {
              status: 422,
              detail: 'Cash top-up amount exceeds allowable ceiling.',
            });
          }
          throw err;
        }

        const txn = await walletSvc.move(
          scope,
          {
            walletId: wallet.id,
            direction: 'CREDIT',
            type: 'TOPUP_CASH',
            amount: input.amount,
            refType: 'TOPUP',
            refId: createdTopup.id,
            // Scoped to the acting user like the claim, so two admins' keys cannot collide on the
            // ledger's UNIQUE idempotency_key (same shape as sales.service.ts `sale:<user>:<key>`).
            idempotencyKey: `cash_topup:${actor.userId}:${key}`,
            remarks: input.remarks ?? `Cash Top-up via tag ${input.fiscalCashTag}`,
            createdBy: actor.userId,
          },
          tx,
        );

        await repo.updateTopupWalletTxn(tx, createdTopup.id, txn.id);

        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'wallet.cash_topup.process',
          entityType: 'topup',
          entityId: createdTopup.id,
          warehouseId: input.warehouseId,
          after: {
            status: 'SUCCESS',
            channel: 'CASH',
            amount: input.amount,
            fiscalCashTag: input.fiscalCashTag,
            warehouseId: input.warehouseId,
            walletTxnId: txn.id,
          },
        });

        await idem.complete(txn);
        return { replayed: false as const, topupId: createdTopup.id, walletTxn: txn };
      });

      if (outcome.replayed) return outcome.walletTxn;

      await publishWalletCredited({
        walletId: outcome.walletTxn.walletId,
        amount: input.amount,
        balanceAfter: outcome.walletTxn.balanceAfter,
        // The validated, trimmed tag (guarded above), not the raw optional input: BR-18a
        // guarantees a cash top-up has one, and this is the value the ledger row carries.
        reference: fiscalCashTag,
      });

      // BR-18c: SMS dispatch outcome outside credit transaction (never re-sent on a replay)
      try {
        await repo.updateTopupSmsStatus(db, outcome.topupId, { sentAt: new Date() });
      } catch (smsErr: unknown) {
        const errorMsg = smsErr instanceof Error ? smsErr.message : 'SMS dispatch error';
        await repo.updateTopupSmsStatus(db, outcome.topupId, { error: errorMsg });
      }

      return outcome.walletTxn;
    },

    async processRazorpayWebhook(rawBody, signature, _eventId) {
      if (!signature) {
        throw new AppError('UNAUTHENTICATED', {
          status: 401,
          detail: 'Missing X-Razorpay-Signature header.',
        });
      }

      const secret = config.RAZORPAY_WEBHOOK_SECRET || 'mock_webhook_secret';
      const isValid = gateway.verifyWebhookSignature(rawBody, signature, secret);

      if (!isValid) {
        throw new AppError('UNAUTHENTICATED', {
          status: 401,
          detail: 'Invalid or forged webhook signature.',
        });
      }

      const event = gateway.parseEvent(rawBody);

      if (event.event === 'payment.captured' && event.payment) {
        const payment = event.payment;
        const gatewayOrderId = payment.orderId;

        if (!gatewayOrderId) {
          return { received: true };
        }

        let topup: TopupWithPayment | null = null;
        if (gatewayOrderId) {
          topup = await repo.findTopupByGatewayOrderId(db, gatewayOrderId);
        }

        if (!topup) {
          return delegateToOrders(event);
        }

        // Duplicate delivery check: already succeeded or payment captured
        if (topup.status === 'SUCCESS' || topup.gateway_payment_id === payment.paymentId) {
          return { received: true, duplicate: true };
        }

        const creditAmount = parseMoney(fromPaise(payment.amountPaise));
        const idempotencyKey = `rzp_pay_${payment.paymentId}`;

        const credited = await withTransaction(async (tx) => {
          // Double check within transaction
          const existingPayment = await repo.findPaymentByGatewayPaymentId(tx, payment.paymentId);
          if (existingPayment && existingPayment.status === 'CAPTURED') {
            return null;
          }

          // Credit wallet
          const walletTxn = await walletSvc.move(
            systemScope,
            {
              walletId: topup!.wallet_id,
              direction: 'CREDIT',
              type: 'TOPUP_DIGITAL',
              amount: creditAmount,
              refType: 'TOPUP',
              refId: topup!.id,
              idempotencyKey,
              remarks: `Digital Top-up via Razorpay ${payment.paymentId}`,
              createdBy: null,
            },
            tx,
          );

          await repo.markTopupSuccess(tx, {
            topupId: topup!.id,
            paymentId: topup!.payment_id!,
            gatewayPaymentId: payment.paymentId,
            walletTxnId: walletTxn.id,
            capturedAt: new Date(event.createdAt * 1000),
            rawPayload: event.rawPayload,
          });

          await writeAuditLog(tx, {
            actorId: null,
            actorType: 'SYSTEM',
            actorRole: 'SYSTEM_BOT',
            actionCode: 'wallet.topup.digital',
            entityType: 'topup',
            entityId: topup!.id,
            after: {
              status: 'SUCCESS',
              gatewayPaymentId: payment.paymentId,
              amount: creditAmount,
            },
            changedFields: ['status', 'gateway_payment_id', 'wallet_txn_id'],
          });
          return walletTxn;
        });

        if (credited !== null) {
          await publishWalletCredited({
            walletId: credited.walletId,
            amount: creditAmount,
            balanceAfter: credited.balanceAfter,
            reference: payment.paymentId,
          });
        }

        return { received: true, duplicate: false };
      }

      if (event.event === 'payment.failed' && event.payment?.orderId) {
        const topup = await repo.findTopupByGatewayOrderId(db, event.payment.orderId);
        if (!topup) return delegateToOrders(event);
        if (topup.status === 'PENDING') {
          await repo.markTopupFailed(db, {
            topupId: topup.id,
            paymentId: topup.payment_id!,
            rawPayload: event.rawPayload,
          });
        }
        return { received: true };
      }

      return { received: true };
    },

    async reconcilePendingTopups(olderThanMinutes = 15) {
      const pendingTopups = await repo.findPendingTopupsOlderThan(db, olderThanMinutes);
      let reconciledCount = 0;

      for (const topup of pendingTopups) {
        if (!topup.gateway_order_id) continue;

        // If gateway supports fetchPayment and payment is captured
        if (gateway.fetchPayment && topup.gateway_payment_id) {
          const payment = await gateway.fetchPayment(topup.gateway_payment_id);
          if (payment && payment.status === 'captured') {
            const creditAmount = parseMoney(fromPaise(payment.amountPaise));
            const idempotencyKey = `rzp_pay_${payment.paymentId}`;

            const credited = await withTransaction(async (tx) => {
              const walletTxn = await walletSvc.move(
                systemScope,
                {
                  walletId: topup.wallet_id,
                  direction: 'CREDIT',
                  type: 'TOPUP_DIGITAL',
                  amount: creditAmount,
                  refType: 'TOPUP',
                  refId: topup.id,
                  idempotencyKey,
                  remarks: `Reconciled Top-up ${payment.paymentId}`,
                  createdBy: null,
                },
                tx,
              );

              await repo.markTopupSuccess(tx, {
                topupId: topup.id,
                paymentId: topup.payment_id!,
                gatewayPaymentId: payment.paymentId,
                walletTxnId: walletTxn.id,
              });
              return walletTxn;
            });
            await publishWalletCredited({
              walletId: credited.walletId,
              amount: creditAmount,
              balanceAfter: credited.balanceAfter,
              reference: payment.paymentId,
            });
            reconciledCount++;
          }
        }
      }

      return { reconciledCount };
    },

    async lookupCashTopupCustomers(_scope, query) {
      // The scope is deliberately unused for filtering (BR-91i, see the interface comment); the
      // route's wallet.cash_topup.process gate is what decides who may ask.
      const rows = await repo.lookupCashTopupCustomers(
        db,
        query.mobile !== undefined
          ? { kind: 'mobile', digits: query.mobile.replace(/[^0-9]/g, '') }
          : { kind: 'code', code: (query.code ?? '').trim() },
      );
      return {
        // BR-92g: always masked, for every scope; the caller already typed the number.
        items: rows.map((row) => ({
          customerId: row.customerId,
          customerCode: row.customerCode,
          name: row.name,
          mobileMasked: maskMobile(row.mobile),
          walletBalance: row.walletBalance,
        })),
      };
    },
  };
}

export const topupService = createTopupService();
