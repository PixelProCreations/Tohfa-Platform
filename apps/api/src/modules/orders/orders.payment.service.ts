/**
 * Gateway-paid online orders: UPI / CARD / NETBANKING through Razorpay (owner decision
 * 2026-12-15, BR-17 as amended). WALLET checkout is untouched and lives in orders.service.ts.
 *
 *   BR-315  checkout opens a Razorpay order for the server total and stores the order
 *           PENDING_PAYMENT / PENDING. The cart's reservation becomes the order's hold; nothing
 *           is debited, ledgered or invoiced yet.
 *   BR-316  POST /orders/{id}/payment/verify and the payment.captured webhook BOTH go through
 *           `confirmCapture`, the one function that converts the hold to SALE ledger rows, marks
 *           the order CONFIRMED / PAID, issues the invoice (BR-251) and publishes order.confirmed.
 *           It locks the order row and is guarded on PENDING_PAYMENT, so verify + webhook + replays
 *           confirm exactly once.
 *   BR-317  an unpaid order is cancelled by the customer or expired by the sweep after
 *           system_config `checkout.gateway_payment_window_minutes`; its hold and slot are released.
 *           A capture that arrives after that marks the order REFUND_DUE (never re-confirms it).
 *   BR-330  the payment expires WITH the order: every transition that makes a PENDING_PAYMENT order
 *           unpayable (customer cancel, admin cancel, expiry sweep, warehouse reassignment) closes its
 *           open `payments` attempt (CREATED/AUTHORIZED -> EXPIRED) in the SAME transaction, so verify
 *           answers 409 ORDER_PAYMENT_EXPIRED and the order read reports `payment.status: EXPIRED`
 *           before the customer can pay. The REFUND_DUE path above remains only as the safety net for
 *           money already captured at the gateway. Razorpay has no "cancel order" API, so the gateway
 *           order itself stays open; it simply can no longer be verified here.
 *
 * Why the provider seam looks like this: the gateway abstraction (`src/payments`) is the one the
 * wallet top-up already uses. Under PAYMENT_PROVIDER=mock the gateway order id is synthetic, but the
 * checkout signature is still a real HMAC (mock secret), so the verify path a test drives is the
 * production path; only "ask Razorpay what was captured" is skipped, because there is no Razorpay.
 */
import { parseMoney, toPaise, RoleCode, type Money } from '@tohfa/shared-types';
import { config } from '../../config.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { logger } from '../../logger.js';
import {
  MOCK_CHECKOUT_SIGNATURE,
  MOCK_RAZORPAY_KEY_ID,
  MOCK_RAZORPAY_KEY_SECRET,
  paymentGateway,
  verifyCheckoutSignature,
  type PaymentCapturedPayload,
  type PaymentGateway,
  type WebhookEvent,
} from '../../payments/index.js';
import { invoicesService, type InvoicesService } from '../invoices/invoices.service.js';
import { parseRateBasisPoints } from '../sales/sales.math.js';
import { createOrderEventPublisher, type OrderEventPublisher } from './orders.events.js';
import { ordersRepo as defaultOrdersRepo, type OrdersRepo } from './orders.repo.js';
import { orderPaymentRepo, type LockedOrderRow, type OrderPaymentRepo } from './orders.payment.repo.js';
import type { OrderGatewayPaymentResponse } from './orders.schema.js';

export interface GatewayKeys {
  provider: 'mock' | 'razorpay';
  /** Public key id, returned to the app for the Razorpay sheet. */
  keyId: string;
  /** Key secret; signs/verifies the checkout signature. Never leaves the API. */
  keySecret: string;
}

/** The configured keys. Mock placeholders only under the mock provider (refused in production). */
export function gatewayKeysFromConfig(gateway: PaymentGateway): GatewayKeys {
  const mock = gateway.provider === 'mock';
  return {
    provider: gateway.provider,
    keyId: config.RAZORPAY_KEY_ID || (mock ? MOCK_RAZORPAY_KEY_ID : ''),
    keySecret: config.RAZORPAY_KEY_SECRET || (mock ? MOCK_RAZORPAY_KEY_SECRET : ''),
  };
}

export type ConfirmOutcome =
  | { kind: 'confirmed' }
  /** Already CONFIRMED (or further) and paid: a replayed verify or a redelivered webhook. */
  | { kind: 'already' }
  /** The order was cancelled before this capture (window passed, cancelled, or stock gone). */
  | { kind: 'refund_due' }
  | { kind: 'amount_mismatch' }
  | { kind: 'missing' };

export interface CaptureInput {
  orderId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: number;
  method: string | null;
  signature: string | null;
  rawPayload: Record<string, unknown> | null;
  source: 'VERIFY' | 'WEBHOOK';
  /** The verifying customer; null for the webhook (a SYSTEM actor in the audit row). */
  actorUserId: string | null;
}

export interface OrderPaymentService {
  /** The gateway keys in force (for the payment block). */
  keys(): GatewayKeys;

  /**
   * BR-317: the payment window from system_config. Throws 503 PAYMENT_GATEWAY_UNAVAILABLE when
   * it is missing or not a positive whole number: a gateway order must never hold stock unbounded.
   */
  paymentWindowMinutes(db: Executor): Promise<number>;

  /** BR-315: refuse before any write when the gateway cannot take a payment. */
  assertGatewayUsable(): void;

  /** BR-315: open the Razorpay order for `amount` (receipt = order number). 503 on failure. */
  openGatewayOrder(params: { amount: Money; orderNumber: string }): Promise<{ gatewayOrderId: string }>;

  /**
   * BR-330: closes the order's open payment attempt(s) on the caller's transaction (the order must
   * already be locked by it). Returns the closed attempt ids ([] when none was open: replay-safe).
   */
  closePaymentAttempts(tx: Executor, orderId: string): Promise<string[]>;

  /** The `payment` block of a PENDING_PAYMENT order (OPEN or EXPIRED, BR-330); null for anything else. */
  paymentBlock(db: Executor, orderId: string, status: string): Promise<OrderGatewayPaymentResponse | null>;

  /**
   * BR-316: verify the app's Razorpay handler response for the caller's own order. Returns
   * 'confirmed' (200 with the Order) or 'pending' (202, not captured yet). Throws 404 (not own),
   * 409 ORDER_NOT_AWAITING_PAYMENT, 422 PAYMENT_SIGNATURE_INVALID, 409 PAYMENT_AMOUNT_MISMATCH,
   * 409 ORDER_PAYMENT_EXPIRED.
   */
  verify(
    customerId: string,
    actorUserId: string,
    order: { id: string; status: string; paymentStatus: string; totalAmount: string },
    body: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string },
  ): Promise<'confirmed' | 'pending'>;

  /** BR-316: the ONE confirm function (verify + webhook). */
  confirmCapture(input: CaptureInput): Promise<ConfirmOutcome>;

  /** BR-316: webhook hook; `handled: false` when the gateway order is not an order's (a top-up). */
  handleWebhookEvent(event: WebhookEvent): Promise<{ handled: boolean; duplicate?: boolean }>;

  /**
   * BR-317: PENDING_PAYMENT -> CANCELLED on the caller's transaction (the order must already be
   * locked by it): releases the hold and the slot, writes history + audit. False when the order
   * was no longer PENDING_PAYMENT (nothing changed).
   */
  cancelPendingInTx(
    tx: Executor,
    order: LockedOrderRow,
    by: { userId: string | null; role: string; actionCode: string; reason: string; actorType?: 'USER' | 'SYSTEM' | 'JOB' },
  ): Promise<boolean>;

  /** BR-317: the expiry sweep. Idempotent: a second run finds nothing to expire. */
  expireUnpaidOrders(batchSize: number): Promise<{ scanned: number; expired: number }>;
}

const unavailable = (detail: string, cause?: unknown): AppError =>
  new AppError('PAYMENT_GATEWAY_UNAVAILABLE', { status: 503, detail, ...(cause === undefined ? {} : { cause }) });

export function createOrderPaymentService(opts: {
  repo?: OrderPaymentRepo;
  ordersRepo?: OrdersRepo;
  gateway?: PaymentGateway;
  keys?: () => GatewayKeys;
  db?: Executor;
  runTx?: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;
  invoices?: Pick<InvoicesService, 'issueForOnlineOrder'>;
  events?: OrderEventPublisher;
  now?: () => Date;
} = {}): OrderPaymentService {
  const repo = opts.repo ?? orderPaymentRepo;
  const ordersRepo = opts.ordersRepo ?? defaultOrdersRepo;
  const gateway = opts.gateway ?? paymentGateway;
  const keys = opts.keys ?? (() => gatewayKeysFromConfig(gateway));
  const db = opts.db ?? pool;
  const runTx = opts.runTx ?? withTransaction;
  const invoices = opts.invoices ?? invoicesService;
  const events = opts.events ?? createOrderEventPublisher({ db });
  const now = opts.now ?? (() => new Date());

  async function gstRateFor(tx: Executor, order: LockedOrderRow): Promise<number> {
    if (order.gstRateBasisPoints !== null) return order.gstRateBasisPoints;
    // Not expected (every gateway order stores its rate); fall back to the live rate, as checkout would.
    return parseRateBasisPoints(await ordersRepo.getRetailGstRateRaw(tx)) ?? 0;
  }

  async function auditRefundDue(tx: Executor, order: LockedOrderRow, input: CaptureInput, why: string): Promise<void> {
    await writeAuditLog(tx, {
      actorId: input.actorUserId,
      actorType: input.actorUserId === null ? 'SYSTEM' : 'USER',
      actorRole: input.actorUserId === null ? 'SYSTEM_BOT' : RoleCode.CUSTOMER,
      actionCode: 'order.payment.refund_due',
      entityType: 'order',
      entityId: order.id,
      warehouseId: order.warehouseId,
      before: { status: order.status, paymentStatus: order.paymentStatus },
      after: { status: 'CANCELLED', paymentStatus: 'REFUND_DUE', gatewayPaymentId: input.gatewayPaymentId, source: input.source, reason: why },
      changedFields: ['paymentStatus'],
    });
  }

  /**
   * BR-338: the order already has its one captured payment and the gateway reports ANOTHER one. The
   * order's payment row is never overwritten (that would lose the first charge); the second is written
   * to the audit log once, on the caller's order lock, so a person can refund it. A redelivery of the
   * first capture is an ordinary replay and records nothing.
   */
  async function recordSecondCapture(tx: Executor, order: LockedOrderRow, input: CaptureInput): Promise<void> {
    const first = await repo.findOrderPayment(tx, order.id);
    if (!first?.gatewayPaymentId || first.gatewayPaymentId === input.gatewayPaymentId) return;
    if (await repo.duplicateCaptureRecorded(tx, order.id, input.gatewayPaymentId)) return;
    logger.error(
      { orderId: order.id, gatewayPaymentId: input.gatewayPaymentId, capturedPaymentId: first.gatewayPaymentId },
      'gateway capture: a second payment was captured for an order already charged; refund it at the gateway',
    );
    await writeAuditLog(tx, {
      actorId: input.actorUserId,
      actorType: input.actorUserId === null ? 'SYSTEM' : 'USER',
      actorRole: input.actorUserId === null ? 'SYSTEM_BOT' : RoleCode.CUSTOMER,
      actionCode: 'order.payment.duplicate_capture',
      entityType: 'order',
      entityId: order.id,
      warehouseId: order.warehouseId,
      after: {
        gatewayPaymentId: input.gatewayPaymentId,
        capturedPaymentId: first.gatewayPaymentId,
        amountPaise: input.amountPaise,
        source: input.source,
      },
    });
  }

  const service: OrderPaymentService = {
    keys,

    async paymentWindowMinutes(executor) {
      const raw = await repo.getPaymentWindowMinutesRaw(executor);
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n <= 0) {
        logger.error({ key: 'checkout.gateway_payment_window_minutes', present: raw !== undefined }, 'gateway checkout refused: payment window not configured');
        throw unavailable('Online payment is not configured (checkout.gateway_payment_window_minutes is missing or invalid).');
      }
      return n;
    },

    assertGatewayUsable() {
      const k = keys();
      if (!k.keyId || !k.keySecret) {
        throw unavailable('Online payment is not configured (Razorpay keys are missing).');
      }
    },

    async openGatewayOrder({ amount, orderNumber }) {
      const amountPaise = toPaise(amount);
      let created: Awaited<ReturnType<PaymentGateway['createOrder']>>;
      try {
        // Notes carry the order number only: no name, mobile or address goes to the gateway.
        created = await gateway.createOrder({ amountPaise, currency: 'INR', receipt: orderNumber, notes: { orderNumber } });
      } catch (err) {
        logger.error({ err, orderNumber }, 'gateway checkout: createOrder failed');
        throw unavailable('The payment gateway did not accept the order. Try again or pay by wallet.', err);
      }
      if (created.amountPaise !== amountPaise) {
        throw unavailable(`The payment gateway opened ${created.amountPaise} paise for a ${amountPaise} paise order.`);
      }
      return { gatewayOrderId: created.gatewayOrderId };
    },

    async paymentBlock(executor, orderId, status) {
      if (status !== 'PENDING_PAYMENT') return null;
      const payment = await repo.findOrderPayment(executor, orderId);
      if (!payment || !payment.expiresAt) return null;
      return {
        gateway: 'RAZORPAY',
        gatewayOrderId: payment.gatewayOrderId,
        razorpayKeyId: keys().keyId,
        amount: parseMoney(payment.amount),
        currency: 'INR',
        expiresAt: payment.expiresAt.toISOString(),
        status: payment.status === 'EXPIRED' ? 'EXPIRED' : 'OPEN',
      };
    },

    closePaymentAttempts(tx, orderId) {
      return repo.closeOpenOrderPayments(tx, orderId);
    },

    async verify(_customerId, actorUserId, order, body) {
      const payment = await repo.findOrderPayment(db, order.id);
      if (!payment) {
        throw new AppError('ORDER_NOT_AWAITING_PAYMENT', {
          status: 409,
          detail: 'This order was not placed with an online payment method; there is nothing to verify.',
        });
      }
      const invalid = () =>
        new AppError('PAYMENT_SIGNATURE_INVALID', { status: 422, detail: 'The payment signature does not verify for this order.' });
      const expired = () =>
        new AppError('ORDER_PAYMENT_EXPIRED', {
          status: 409,
          detail: 'This payment has expired because the order was cancelled or changed. It can no longer be paid.',
        });
      const k = keys();
      // The mock provider has no Razorpay sheet to sign anything: it accepts its own stand-in token.
      const mockSigned = k.provider === 'mock' && config.NODE_ENV !== 'production' && body.razorpaySignature === MOCK_CHECKOUT_SIGNATURE;
      const signatureOk =
        body.razorpayOrderId === payment.gatewayOrderId &&
        k.keySecret !== '' &&
        (mockSigned || verifyCheckoutSignature(payment.gatewayOrderId, body.razorpayPaymentId, body.razorpaySignature, k.keySecret));
      // BR-330: the attempt was closed (or the order cancelled): there is nothing to pay any more. A
      // verify WITHOUT a genuine signature is simply refused. One WITH a genuine signature is a
      // customer who already paid at the gateway before the change: it still goes through
      // confirmCapture below, which records the money as REFUND_DUE (the safety net) and never confirms.
      const closed = payment.status === 'EXPIRED' || order.status === 'CANCELLED';
      if (closed && !signatureOk) throw expired();
      if (body.razorpayOrderId !== payment.gatewayOrderId) throw invalid();
      if (!k.keySecret) throw unavailable('Online payment is not configured (Razorpay key secret is missing).');
      if (!signatureOk) throw invalid();

      // Already confirmed by an earlier verify or by the webhook: idempotent success.
      if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CANCELLED' && order.paymentStatus === 'PAID') {
        return 'confirmed';
      }

      const totalPaise = toPaise(parseMoney(order.totalAmount));
      // What was actually captured. Under the mock provider there is no Razorpay to ask: the
      // verified signature stands for a capture of the gateway order, which was opened for the total.
      let captured: PaymentCapturedPayload | null;
      if (k.provider === 'mock') {
        captured = { paymentId: body.razorpayPaymentId, orderId: payment.gatewayOrderId, amountPaise: totalPaise, currency: 'INR', status: 'captured' };
      } else {
        try {
          captured = gateway.fetchPayment ? await gateway.fetchPayment(body.razorpayPaymentId) : null;
        } catch (err) {
          // The webhook still confirms; the app polls GET /orders/{id}.
          logger.warn({ err, orderId: order.id }, 'payment verify: gateway fetchPayment failed; answering pending');
          if (closed) throw expired();
          return 'pending';
        }
      }
      if (captured === null) {
        if (closed) throw expired();
        return 'pending';
      }
      if (captured.orderId && captured.orderId !== payment.gatewayOrderId) throw invalid();
      if (captured.amountPaise !== totalPaise) {
        throw new AppError('PAYMENT_AMOUNT_MISMATCH', {
          status: 409,
          detail: `The payment is for ${captured.amountPaise} paise; the order total is ${totalPaise} paise.`,
        });
      }
      if (captured.status !== 'captured') {
        if (closed) throw expired();
        return 'pending';
      }

      const outcome = await service.confirmCapture({
        orderId: order.id,
        gatewayOrderId: payment.gatewayOrderId,
        gatewayPaymentId: body.razorpayPaymentId,
        amountPaise: captured.amountPaise,
        method: captured.method ?? null,
        signature: body.razorpaySignature,
        rawPayload: null,
        source: 'VERIFY',
        actorUserId,
      });
      switch (outcome.kind) {
        case 'confirmed':
        case 'already':
          return 'confirmed';
        case 'refund_due':
          throw new AppError('ORDER_PAYMENT_EXPIRED', {
            status: 409,
            detail: 'This order was cancelled before the payment was confirmed. The payment is marked for refund.',
          });
        case 'amount_mismatch':
          throw new AppError('PAYMENT_AMOUNT_MISMATCH', { status: 409, detail: 'The payment amount does not match the order total.' });
        case 'missing':
          throw new AppError('NOT_FOUND', { status: 404, detail: 'Order not found.' });
      }
    },

    async confirmCapture(input) {
      let outcome: ConfirmOutcome;
      try {
        outcome = await runTx(async (tx): Promise<ConfirmOutcome> => {
          const order = await repo.lockOrder(tx, input.orderId);
          if (!order) return { kind: 'missing' };
          if (input.amountPaise !== toPaise(parseMoney(order.totalAmount))) {
            logger.error({ orderId: order.id, gatewayPaymentId: input.gatewayPaymentId, amountPaise: input.amountPaise }, 'gateway capture amount differs from the order total; not confirmed');
            return { kind: 'amount_mismatch' };
          }

          if (order.status === 'PENDING_PAYMENT') {
            // Past expiresAt but not swept yet: still confirmed, because the hold was never
            // released (the sweep and this function serialise on the row lock above).
            const issuedBy = input.actorUserId ?? order.customerUserId;
            if (issuedBy === null) throw new AppError('INTERNAL', { detail: `Order ${order.id} has no customer user to issue its invoice to.` });
            const items = await repo.findPendingOrderCheckoutItems(tx, order.id);
            // BR-317: no held line left means the hold was released (an admin reassigned the order
            // while it awaited payment). Confirming would take no stock at all, so it is the same
            // outcome as a hold whose batch lost its quantity: cancelled, payment REFUND_DUE.
            // BR-330: a closed attempt says the same thing from the payment side (the platform expired
            // this payment); never confirm against it even if a line were somehow still held.
            const attempt = await repo.findOrderPayment(tx, order.id);
            if (items.length === 0 || attempt?.status === 'EXPIRED') {
              throw new AppError('STOCK_UNAVAILABLE', {
                status: 409,
                detail: `Order ${order.id} has no held stock to confirm against (its hold was released or its payment expired).`,
              });
            }
            await ordersRepo.convertAllocationsAndAppendStockLedger(tx, items, order.id, order.warehouseId, issuedBy);
            if (!(await repo.markOrderConfirmedPaid(tx, order.id))) {
              throw new AppError('CONFLICT', { detail: `Order ${order.id} changed while its payment was being confirmed.` });
            }
            await repo.markPaymentCaptured(tx, {
              orderId: order.id,
              gatewayPaymentId: input.gatewayPaymentId,
              signature: input.signature,
              method: input.method,
              rawPayload: input.rawPayload,
            });
            await repo.insertStatusHistory(tx, {
              orderId: order.id,
              from: 'PENDING_PAYMENT',
              to: 'CONFIRMED',
              changedBy: input.actorUserId,
              note: `Online payment captured (${input.source.toLowerCase()})`,
            });
            // BR-251: the same invoice wallet checkout issues, on this transaction. Its payment
            // reference is the gateway payment (no wallet transaction exists).
            const invoice = await invoices.issueForOnlineOrder(tx, {
              orderId: order.id,
              gstRateBasisPoints: await gstRateFor(tx, order),
              paymentWalletTxnId: null,
              issuedBy,
            });
            await writeAuditLog(tx, {
              actorId: input.actorUserId,
              actorType: input.actorUserId === null ? 'SYSTEM' : 'USER',
              actorRole: input.actorUserId === null ? 'SYSTEM_BOT' : RoleCode.CUSTOMER,
              actionCode: 'order.payment.confirm',
              entityType: 'order',
              entityId: order.id,
              warehouseId: order.warehouseId,
              before: { status: 'PENDING_PAYMENT', paymentStatus: order.paymentStatus },
              after: {
                status: 'CONFIRMED',
                paymentStatus: 'PAID',
                gatewayOrderId: input.gatewayOrderId,
                gatewayPaymentId: input.gatewayPaymentId,
                source: input.source,
                invoiceId: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
              },
              changedFields: ['status', 'paymentStatus'],
            });
            return { kind: 'confirmed' };
          }

          if (order.status === 'CANCELLED') {
            if (order.paymentStatus === 'REFUND_DUE' || order.paymentStatus === 'REFUNDED') {
              await recordSecondCapture(tx, order, input);
              return { kind: 'refund_due' };
            }
            await repo.markPaymentCaptured(tx, {
              orderId: order.id,
              gatewayPaymentId: input.gatewayPaymentId,
              signature: input.signature,
              method: input.method,
              rawPayload: input.rawPayload,
            });
            await repo.markOrderRefundDue(tx, order.id);
            await auditRefundDue(tx, order, input, 'captured after the order was cancelled');
            return { kind: 'refund_due' };
          }

          await recordSecondCapture(tx, order, input);
          return { kind: 'already' };
        });
      } catch (err) {
        // The batch behind a held line no longer has the quantity (e.g. a counter sale drew it,
        // BR-95k). The customer has paid, so the order cannot silently stay pending: cancel it,
        // release what is left of the hold and mark the payment REFUND_DUE for a person.
        if (!(err instanceof AppError && err.code === 'STOCK_UNAVAILABLE')) throw err;
        logger.error({ orderId: input.orderId, gatewayPaymentId: input.gatewayPaymentId }, 'gateway capture: stock unavailable; order cancelled, payment REFUND_DUE');
        const cancelled = await runTx(async (tx) => {
          const order = await repo.lockOrder(tx, input.orderId);
          if (!order || order.status !== 'PENDING_PAYMENT') return false;
          if (!(await service.cancelPendingInTx(tx, order, {
            userId: input.actorUserId,
            role: input.actorUserId === null ? 'SYSTEM_BOT' : RoleCode.CUSTOMER,
            actionCode: 'order.payment.stock_unavailable',
            reason: 'Stock no longer available when the payment was captured',
          }))) return false;
          await repo.markPaymentCaptured(tx, {
            orderId: order.id,
            gatewayPaymentId: input.gatewayPaymentId,
            signature: input.signature,
            method: input.method,
            rawPayload: input.rawPayload,
          });
          await repo.markOrderRefundDue(tx, order.id);
          await auditRefundDue(tx, { ...order, status: 'CANCELLED' }, input, 'stock unavailable at capture');
          return true;
        });
        // Only a call that really cancelled the order may tell the customer so: a rival capture or
        // cancel can have won the lock, and "cancelled" after "confirmed" is a lie.
        if (!cancelled) return { kind: 'already' };
        await events.publish('order.cancelled', input.orderId, { cancelledBy: 'STOCK_UNAVAILABLE' });
        return { kind: 'refund_due' };
      }

      // BR-163: after commit, once, never on a replay.
      if (outcome.kind === 'confirmed') await events.publish('order.confirmed', input.orderId);
      return outcome;
    },

    async handleWebhookEvent(event) {
      const payment = event.payment;
      if (event.event !== 'payment.captured' || !payment?.orderId) {
        // payment.failed / authorized: the order stays PENDING_PAYMENT (the app may retry) until
        // a capture or the expiry sweep. Only an order's gateway id is "handled" here.
        if (payment?.orderId && (await repo.findOrderIdByGatewayOrderId(db, payment.orderId)) !== null) {
          return { handled: true };
        }
        return { handled: false };
      }
      const orderId = await repo.findOrderIdByGatewayOrderId(db, payment.orderId);
      if (orderId === null) return { handled: false };
      const outcome = await service.confirmCapture({
        orderId,
        gatewayOrderId: payment.orderId,
        gatewayPaymentId: payment.paymentId,
        amountPaise: payment.amountPaise,
        method: payment.method ?? null,
        signature: null,
        rawPayload: event.rawPayload,
        source: 'WEBHOOK',
        actorUserId: null,
      });
      if (outcome.kind === 'amount_mismatch') {
        // Acknowledged (a retry cannot fix it); logged for a person by confirmCapture.
        return { handled: true };
      }
      return { handled: true, duplicate: outcome.kind === 'already' };
    },

    async cancelPendingInTx(tx, order, by) {
      if (order.status !== 'PENDING_PAYMENT') return false;
      if (!(await repo.cancelPendingOrder(tx, order.id, by.reason))) return false;
      const released = await repo.releasePendingOrderHold(tx, order.id);
      if (order.fulfillmentType === 'DELIVERY' && order.deliveryDate && order.deliverySlot) {
        await repo.releaseDeliverySlot(tx, order.warehouseId, order.deliveryDate, order.deliverySlot);
      }
      // BR-330: the payment page expires with the order, in this same transaction.
      const closedPaymentIds = await repo.closeOpenOrderPayments(tx, order.id);
      await repo.insertStatusHistory(tx, {
        orderId: order.id,
        from: 'PENDING_PAYMENT',
        to: 'CANCELLED',
        changedBy: by.userId,
        note: by.reason,
      });
      await writeAuditLog(tx, {
        actorId: by.userId,
        actorType: by.actorType ?? (by.userId === null ? 'SYSTEM' : 'USER'),
        actorRole: by.role,
        actionCode: by.actionCode,
        entityType: 'order',
        entityId: order.id,
        warehouseId: order.warehouseId,
        before: { status: 'PENDING_PAYMENT', paymentStatus: order.paymentStatus },
        after: { status: 'CANCELLED', reason: by.reason, released, closedPaymentIds },
        changedFields: ['status', 'cancellationReason'],
      });
      return true;
    },

    async expireUnpaidOrders(batchSize) {
      const at = now();
      const ids = await repo.findExpiredPendingOrderIds(db, batchSize, at);
      let expired = 0;
      for (const id of ids) {
        const done = await runTx(async (tx) => {
          const order = await repo.lockOrder(tx, id);
          // Re-checked under the lock: a capture, a customer cancel or another sweep may have won.
          if (!order || order.status !== 'PENDING_PAYMENT' || order.channel !== 'ONLINE') return false;
          if (order.paymentExpiresAt === null || order.paymentExpiresAt > at) return false;
          return service.cancelPendingInTx(tx, order, {
            userId: null,
            role: 'SYSTEM_BOT',
            actorType: 'JOB',
            actionCode: 'order.payment.expire',
            reason: 'Payment window expired',
          });
        });
        if (done) {
          expired += 1;
          await events.publish('order.cancelled', id, { cancelledBy: 'PAYMENT_EXPIRED' });
        }
      }
      return { scanned: ids.length, expired };
    },
  };
  return service;
}

export const orderPaymentService = createOrderPaymentService();
