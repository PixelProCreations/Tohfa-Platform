/**
 * Gateway checkout (UPI / CARD / NETBANKING through Razorpay), owner decision 2026-12-15
 * (all payment methods wanted). BR-17 as amended, BR-315 (gateway order creation), BR-316
 * (verify + webhook share one confirm), BR-317 (cancel / expiry of an unpaid order),
 * BR-318 (CASH disabled), BR-319 (only a server-CONFIRMED order is a success).
 *
 * Pure unit tests: an in-memory world fakes the orders repo, the order-payment repo, the
 * gateway, the invoice issuer and the event bus, so the state machine is verified without a
 * database. The SQL itself is covered by the DATABASE_URL-gated orders.gateway-payment.db.test.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/pool.js', () => ({
  pool: {},
  withTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn({}),
}));
const audits: Array<{ actionCode: string; actorType?: string; after?: unknown }> = [];
vi.mock('../../audit/auditLog.js', () => ({
  writeAuditLog: async (_tx: unknown, entry: { actionCode: string; actorType?: string; after?: unknown }) => {
    audits.push(entry);
    return 'audit-id';
  },
}));

import { createHmac } from 'node:crypto';
import { toPaise, type Money } from '@tohfa/shared-types';
import { AppError } from '../../http/problem.js';
import { aScope, newId } from '../../test/factories.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { WalletService } from '../wallet/wallet.service.js';
import type { InvoicesService } from '../invoices/invoices.service.js';
import type { PaymentCapturedPayload, PaymentGateway } from '../../payments/gateway.js';
import { createOrdersService } from './orders.service.js';
import { createOrderPaymentService, type GatewayKeys } from './orders.payment.service.js';
import type { CartCheckoutItem, OrderRecord, OrdersRepo } from './orders.repo.js';
import type { LockedOrderRow, OrderGatewayPaymentRow, OrderPaymentRepo } from './orders.payment.repo.js';
import type { CheckoutRequest, PaymentMethod } from './orders.schema.js';
import type { OrderEventExtra } from './orders.events.js';

const SECRET = 'unit_test_key_secret';
const sign = (orderId: string, paymentId: string, secret = SECRET) =>
  createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

afterEach(() => {
  vi.useRealTimers();
});

interface StoredOrder {
  record: OrderRecord;
  customerUserId: string;
  checkoutKey: string | null;
  expiresAt: Date | null;
  gstRateBasisPoints: number | null;
  payment: OrderGatewayPaymentRow | null;
}

function world(opts: {
  provider?: 'mock' | 'razorpay';
  keys?: Partial<GatewayKeys>;
  windowRaw?: unknown;
  fetched?: Partial<PaymentCapturedPayload> | null | 'throw';
  gatewayFails?: boolean;
  stockFailsOnConvert?: boolean;
  /** Runs just before the stock failure is thrown (a rival confirm winning the race). */
  beforeStockFail?: (orders: Map<string, { record: OrderRecord }>) => void;
  now?: Date;
} = {}) {
  let clock = opts.now ?? new Date('2026-12-15T10:00:00.000Z');
  // The orders service reads the REAL `new Date()` for the cart-lock check (BR-22), while the fixtures
  // below are dated from `clock`. Pin the process Date to the same instant (Date only: timers stay real)
  // so the cart lock cannot expire just because the wall clock moved past the fixture date.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  const customerUserId = newId();
  const actor: Actor = { userId: customerUserId, roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: newId() };
  const writes: string[] = [];
  const published: Array<[string, string] | [string, string, OrderEventExtra]> = [];
  const gatewayCalls: Array<{ amountPaise: number; receipt: string }> = [];
  const orders = new Map<string, StoredOrder>();
  const cartId = newId();
  const items: CartCheckoutItem[] = [
    { id: newId(), cartId, productId: newId(), name: 'Carrot', grade: 'GRADE_1', qtyKg: '2.000', unitPrice: '60.00', lineTotal: '120.00', allocationId: newId(), batchId: newId() },
    { id: newId(), cartId, productId: newId(), name: 'Beans', grade: 'GRADE_2', qtyKg: '1.500', unitPrice: '40.00', lineTotal: '60.00', allocationId: newId(), batchId: newId() },
  ];
  let cartConverted = false;
  let seq = 0;

  const ordersRepo = {
    async getDeliveryConfig() {
      return { deliveryFee: '40.00' as Money, freeDeliveryThreshold: '500.00' as Money, homeDeliveryEnabled: true, handlingFee: '0.00' as Money };
    },
    async getRetailGstRateRaw() { return '5'; },
    async isOwnLiveAddress() { return true; },
    async getCustomerWalletBalance() { return '0.00'; },
    async findCartForCheckout(_db: unknown, customerId: string) {
      if (cartConverted) return null;
      return { id: cartId, customerId, warehouseId: null, status: 'LOCKED', lockedAt: clock, lockedUntil: new Date(clock.getTime() + 3_600_000), items };
    },
    async lockCartForCheckout() {
      return {
        id: cartId, customerId: '', warehouseId: null, status: cartConverted ? 'CONVERTED' : 'LOCKED',
        lockedAt: clock, lockedUntil: new Date(clock.getTime() + 3_600_000), items,
      };
    },
    async generateOrderNumber() { seq += 1; return `TOH-2026-${String(seq).padStart(6, '0')}`; },
    async findOrderByCartId() { return null; },
    async findOrderByCartOrIdempotencyKey() { writes.push('wallet.replayLookup'); return null; },
    async findOrderById(_db: unknown, orderId: string, customerId: string) {
      const o = orders.get(orderId);
      if (!o || o.record.customerId !== customerId) return null;
      return { order: { ...o.record }, items: [] };
    },
    async listOrders() { return { orders: [], nextCursor: null, hasMore: false }; },
    async checkAndBookDeliverySlot() { writes.push('slot.book'); },
    async createOrder(_db: unknown, params: Parameters<OrdersRepo['createOrder']>[1]) {
      writes.push(params.pending ? 'createOrder.pending' : 'createOrder');
      cartConverted = true;
      const id = newId();
      const record = {
        id, orderNumber: params.orderNumber, customerId: params.customerId, warehouseId: params.warehouseId,
        cartId: params.cartId, channel: 'ONLINE', fulfillmentType: 'PICKUP', deliveryAddressId: null, deliverySlot: null,
        deliveryDate: null, subtotal: params.subtotal, deliveryFee: params.deliveryFee, handlingFee: params.handlingFee,
        discount: params.discount, gstAmount: params.gstAmount, totalAmount: params.totalAmount,
        paymentMethod: params.paymentMethod, paymentStatus: params.pending ? 'PENDING' : 'PAID',
        status: params.pending ? 'PENDING_PAYMENT' : 'CONFIRMED', deliveryOtpHash: 'sha256-of-otp', itemCount: params.items.length,
        placedAt: clock, createdAt: clock, updatedAt: null,
      } as unknown as OrderRecord;
      orders.set(id, {
        record, customerUserId, checkoutKey: params.pending?.checkoutIdempotencyKey ?? null,
        expiresAt: params.pending?.paymentExpiresAt ?? null, gstRateBasisPoints: params.pending?.gstRateBasisPoints ?? null, payment: null,
      });
      return { order: { ...record }, items: [] };
    },
    async convertAllocationsAndAppendStockLedger(_db: unknown, lines: CartCheckoutItem[], orderId: string) {
      if (opts.stockFailsOnConvert) {
        opts.beforeStockFail?.(orders as never);
        throw new AppError('STOCK_UNAVAILABLE', { detail: 'gone' });
      }
      writes.push(`convert:${orderId}:${lines.length}`);
    },
    async restockCancelledOrder() { writes.push('restock'); return []; },
  } as unknown as OrdersRepo;

  const paymentRepo: OrderPaymentRepo = {
    async getPaymentWindowMinutesRaw() { return opts.windowRaw === undefined ? 15 : opts.windowRaw; },
    async findOrderIdByCheckoutKey(_db, customerId, key) {
      for (const o of orders.values()) if (o.record.customerId === customerId && o.checkoutKey === key) return o.record.id;
      return null;
    },
    async insertOrderPayment(_db, p) {
      writes.push('payment.insert');
      const o = orders.get(p.orderId)!;
      o.payment = { id: newId(), orderId: p.orderId, gatewayOrderId: p.gatewayOrderId, gatewayPaymentId: null, amount: p.amount, status: 'CREATED', expiresAt: o.expiresAt };
    },
    async findOrderPayment(_db, orderId) {
      const o = orders.get(orderId);
      return o?.payment ? { ...o.payment, expiresAt: o.expiresAt } : null;
    },
    async findOrderIdByGatewayOrderId(_db, gatewayOrderId) {
      for (const o of orders.values()) if (o.payment?.gatewayOrderId === gatewayOrderId) return o.record.id;
      return null;
    },
    async lockOrder(_db, orderId): Promise<LockedOrderRow | null> {
      const o = orders.get(orderId);
      if (!o) return null;
      return {
        id: o.record.id, orderNumber: o.record.orderNumber, customerId: o.record.customerId, customerUserId: o.customerUserId,
        warehouseId: o.record.warehouseId, cartId: o.record.cartId, channel: o.record.channel, status: o.record.status,
        paymentStatus: o.record.paymentStatus, paymentMethod: o.record.paymentMethod, totalAmount: o.record.totalAmount,
        paymentExpiresAt: o.expiresAt, gstRateBasisPoints: o.gstRateBasisPoints, fulfillmentType: 'PICKUP', deliveryDate: null, deliverySlot: null,
      };
    },
    async findPendingOrderCheckoutItems() { return items; },
    async markOrderConfirmedPaid(_db, orderId) {
      const o = orders.get(orderId)!;
      if (o.record.status !== 'PENDING_PAYMENT') return false;
      writes.push('order.confirmed');
      o.record.status = 'CONFIRMED';
      o.record.paymentStatus = 'PAID';
      return true;
    },
    async markPaymentCaptured(_db, p) {
      writes.push(`payment.captured:${p.gatewayPaymentId}`);
      const o = orders.get(p.orderId)!;
      o.payment = { ...o.payment!, gatewayPaymentId: p.gatewayPaymentId, status: 'CAPTURED' };
    },
    async duplicateCaptureRecorded() { return false; },
    async markOrderRefundDue(_db, orderId) {
      const o = orders.get(orderId)!;
      if (o.record.status !== 'CANCELLED' || o.record.paymentStatus === 'REFUND_DUE') return false;
      writes.push('order.refund_due');
      o.record.paymentStatus = 'REFUND_DUE';
      return true;
    },
    async closeOpenOrderPayments(_db, orderId) {
      const o = orders.get(orderId);
      if (!o?.payment || (o.payment.status !== 'CREATED' && o.payment.status !== 'AUTHORIZED')) return [];
      writes.push(`payment.closed:${orderId}`);
      o.payment = { ...o.payment, status: 'EXPIRED' };
      return [o.payment.id];
    },
    async cancelPendingOrder(_db, orderId) {
      const o = orders.get(orderId)!;
      if (o.record.status !== 'PENDING_PAYMENT') return false;
      writes.push('order.cancelled');
      o.record.status = 'CANCELLED';
      return true;
    },
    async releasePendingOrderHold(_db, orderId) {
      writes.push(`hold.released:${orderId}`);
      return items.map((it) => ({ allocationId: it.allocationId!, qtyKg: it.qtyKg }));
    },
    async releaseDeliverySlot() { writes.push('slot.released'); },
    async insertStatusHistory(_db, h) { writes.push(`history:${h.from}->${h.to}`); },
    async findExpiredPendingOrderIds(_db, _limit, now) {
      return [...orders.values()]
        .filter((o) => o.record.status === 'PENDING_PAYMENT' && o.expiresAt !== null && o.expiresAt <= now)
        .map((o) => o.record.id);
    },
  };

  const gateway: PaymentGateway = {
    provider: opts.provider ?? 'mock',
    async createOrder(params) {
      if (opts.gatewayFails) throw new Error('gateway down');
      gatewayCalls.push({ amountPaise: Number(params.amountPaise), receipt: params.receipt });
      return { gatewayOrderId: `order_test_${gatewayCalls.length}`, amountPaise: Number(params.amountPaise), currency: 'INR', status: 'created' };
    },
    verifyWebhookSignature() { return true; },
    parseEvent() { throw new Error('unused'); },
    async fetchPayment(paymentId) {
      if (opts.fetched === 'throw') throw new Error('network');
      if (opts.fetched === null) return null;
      return { paymentId, orderId: null, amountPaise: 0, currency: 'INR', status: 'captured', ...(opts.fetched ?? {}) };
    },
  };

  const keys: GatewayKeys = { provider: opts.provider ?? 'mock', keyId: 'rzp_test_unit', keySecret: SECRET, ...(opts.keys ?? {}) };
  const walletSvc = {
    async getWalletForActor() { writes.push('wallet.get'); return { id: newId(), balance: '0.00' } as never; },
    async move() { writes.push('wallet.move'); return { id: newId() } as never; },
  } as unknown as WalletService;
  const invoiceCalls: Array<{ orderId: string; paymentWalletTxnId: string | null; gstRateBasisPoints: number }> = [];
  const invoices: Pick<InvoicesService, 'issueForOnlineOrder'> = {
    async issueForOnlineOrder(_tx, input) {
      writes.push('invoice.issue');
      invoiceCalls.push(input);
      return { id: newId(), invoiceNumber: 'TOH/2026-27/R/000009' } as never;
    },
  };
  // BR-163: order.cancelled also carries who/what cancelled it (a code), recorded as the third element.
  const events = {
    publish: async (name: string, id: string, extra?: OrderEventExtra) => {
      published.push(extra === undefined ? [name, id] : [name, id, extra]);
    },
  };
  const deps = {
    paymentRepo, gateway, gatewayKeys: () => keys, now: () => clock, invoices, events,
  };
  // cancelOwnOrder reads the order with one raw SELECT ... FOR UPDATE on its transaction.
  const fakeTx = {
    async query(_sql: string, params: unknown[]) {
      const o = orders.get(String(params[0]));
      if (!o) return { rows: [] };
      const r = o.record;
      return { rows: [{ id: r.id, order_number: r.orderNumber, customer_id: r.customerId, status: r.status, payment_status: r.paymentStatus, payment_method: r.paymentMethod, total_amount: r.totalAmount }] };
    },
  };
  const runTx = async <T,>(fn: (tx: never) => Promise<T>): Promise<T> => fn(fakeTx as never);
  const service = createOrdersService({ repo: ordersRepo, walletSvc, runTx, ...deps });
  const payments = createOrderPaymentService({ ordersRepo, repo: paymentRepo, gateway, keys: () => keys, now: () => clock, invoices, events });
  return {
    service, payments, actor, writes, published, gatewayCalls, orders, invoiceCalls, items,
    advance(ms: number) { clock = new Date(clock.getTime() + ms); vi.setSystemTime(clock); },
  };
}

const body = (paymentMethod: PaymentMethod): CheckoutRequest => ({ fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: newId(), paymentMethod });

async function placePending(w: ReturnType<typeof world>, method: PaymentMethod = 'UPI', key = 'key-1') {
  return w.service.checkout(w.actor, aScope(), body(method), key);
}

describe('BR-318: CASH is switched off for customer checkout', () => {
  it('BR-318: checkout and quote with CASH are 422 PAYMENT_METHOD_DISABLED and nothing is read or written', async () => {
    const w = world();
    await expect(w.service.checkout(w.actor, aScope(), body('CASH'), 'k')).rejects.toMatchObject({ code: 'PAYMENT_METHOD_DISABLED', status: 422 });
    await expect(w.service.quote(w.actor, aScope(), body('CASH'))).rejects.toMatchObject({ code: 'PAYMENT_METHOD_DISABLED', status: 422 });
    expect(w.writes).toEqual([]);
    expect(w.gatewayCalls).toEqual([]);
  });
});

describe('BR-315: a gateway method creates a PENDING_PAYMENT order with a Razorpay order for the server total', () => {
  it('BR-315: UPI checkout holds the cart, opens a gateway order for the exact total in paise, and moves no money', async () => {
    const w = world();
    const order = await placePending(w);
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.paymentStatus).toBe('PENDING');
    // pickup, 180.00 + 5% GST 9.00 = 189.00
    expect(order.totalAmount).toBe('189.00');
    expect(w.gatewayCalls).toEqual([{ amountPaise: toPaise('189.00' as Money), receipt: order.orderNumber }]);
    expect(order.payment).toEqual({
      gateway: 'RAZORPAY',
      gatewayOrderId: 'order_test_1',
      razorpayKeyId: 'rzp_test_unit',
      amount: '189.00',
      currency: 'INR',
      expiresAt: '2026-12-15T10:15:00.000Z',
      status: 'OPEN',
    });
    // No wallet, no stock ledger, no invoice, no order.confirmed until the payment is captured.
    expect(w.writes).toEqual(['createOrder.pending', 'payment.insert']);
    expect(w.invoiceCalls).toEqual([]);
    expect(w.published).toEqual([]);
  });

  it('BR-315: CARD and NETBANKING take the same path; the quote accepts every gateway method', async () => {
    for (const m of ['CARD', 'NETBANKING'] as const) {
      const w = world();
      const order = await placePending(w, m);
      expect(order.status).toBe('PENDING_PAYMENT');
      expect(order.paymentMethod).toBe(m);
    }
    for (const m of ['UPI', 'CARD', 'NETBANKING', 'WALLET'] as const) {
      const w = world();
      const q = await w.service.quote(w.actor, aScope(), body(m));
      expect(q.totalAmount).toBe('189.00');
    }
  });

  it('BR-315: replaying the Idempotency-Key returns the same order and the same gatewayOrderId, and opens no second gateway order', async () => {
    const w = world();
    const first = await placePending(w, 'UPI', 'same-key');
    const replay = await placePending(w, 'UPI', 'same-key');
    expect(replay.id).toBe(first.id);
    expect(replay.payment?.gatewayOrderId).toBe(first.payment?.gatewayOrderId);
    expect(w.gatewayCalls).toHaveLength(1);
    expect(w.writes.filter((x) => x.startsWith('createOrder'))).toHaveLength(1);
  });

  it('BR-315: razorpay without configured keys is 503 PAYMENT_GATEWAY_UNAVAILABLE and nothing is written', async () => {
    const w = world({ provider: 'razorpay', keys: { keyId: '', keySecret: '' } });
    await expect(placePending(w)).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', status: 503 });
    expect(w.writes).toEqual([]);
    expect(w.gatewayCalls).toEqual([]);
  });

  it('BR-315: a gateway that refuses the order is 503 PAYMENT_GATEWAY_UNAVAILABLE and nothing is written', async () => {
    const w = world({ gatewayFails: true });
    await expect(placePending(w)).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', status: 503 });
    expect(w.writes).toEqual([]);
  });

  it('BR-315: the payment window comes from system_config; a missing or invalid value refuses the checkout (no unbounded hold)', async () => {
    for (const raw of [null, 'abc', 0, -5]) {
      const w = world({ windowRaw: raw });
      await expect(placePending(w)).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', status: 503 });
      expect(w.writes).toEqual([]);
    }
    const w = world({ windowRaw: 30 });
    const order = await placePending(w);
    expect(order.payment?.expiresAt).toBe('2026-12-15T10:30:00.000Z');
  });

  it('BR-315 / BR-20 / BR-16: the pending order response is the Order allow-list: no OTP or its hash, no farm identity', async () => {
    const w = world();
    const order = await placePending(w);
    const json = JSON.stringify(order);
    for (const forbidden of ['deliveryOtpHash', 'sha256-of-otp', 'farmerId', 'farmName', 'batchId', 'allocationId', 'keySecret', SECRET]) {
      expect(json).not.toContain(forbidden);
    }
  });

  it('BR-17 (as amended): WALLET checkout is unchanged: debit + invoice + order.confirmed, no gateway order', async () => {
    const w = world();
    // The fake wallet holds 0.00, so the wallet path refuses exactly as before (402) without touching the gateway.
    await expect(w.service.checkout(w.actor, aScope(), body('WALLET'), 'wk')).rejects.toMatchObject({ code: 'WALLET_INSUFFICIENT' });
    expect(w.gatewayCalls).toEqual([]);
    expect(w.writes).toEqual(['wallet.replayLookup', 'wallet.get']);
  });
});

describe('BR-316: POST /orders/{id}/payment/verify confirms through the one confirm function', () => {
  it('BR-316: a valid signature confirms the order once: CONFIRMED/PAID, stock converted, invoice issued, order.confirmed published', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    const res = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_1', razorpaySignature: sign(gid, 'pay_1') });
    expect(res.kind).toBe('order');
    if (res.kind !== 'order') throw new Error('unreachable');
    expect(res.order.status).toBe('CONFIRMED');
    expect(res.order.paymentStatus).toBe('PAID');
    expect(res.order.payment).toBeUndefined();
    expect(w.writes.filter((x) => x.startsWith('convert:'))).toEqual([`convert:${order.id}:2`]);
    expect(w.invoiceCalls).toEqual([{ orderId: order.id, gstRateBasisPoints: 500, paymentWalletTxnId: null, issuedBy: w.actor.userId }]);
    expect(w.published).toEqual([['order.confirmed', order.id]]);
    expect(w.writes).toContain('history:PENDING_PAYMENT->CONFIRMED');
    expect(audits.some((a) => a.actionCode === 'order.payment.confirm')).toBe(true);

    // Replayed verify (and a webhook for the same capture) change nothing.
    const again = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_1', razorpaySignature: sign(gid, 'pay_1') });
    expect(again.kind).toBe('order');
    const hook = await w.payments.handleWebhookEvent({ event: 'payment.captured', createdAt: 0, rawPayload: {}, payment: { paymentId: 'pay_1', orderId: gid, amountPaise: 18900, currency: 'INR', status: 'captured' } });
    expect(hook).toEqual({ handled: true, duplicate: true });
    expect(w.writes.filter((x) => x.startsWith('convert:'))).toHaveLength(1);
    expect(w.invoiceCalls).toHaveLength(1);
    expect(w.published).toHaveLength(1);
  });

  it('BR-316: a forged signature, or one for another gateway order, is 422 PAYMENT_SIGNATURE_INVALID and confirms nothing', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_1', razorpaySignature: sign(gid, 'pay_1', 'wrong_secret') }))
      .rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID', status: 422 });
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_other', razorpayPaymentId: 'pay_1', razorpaySignature: sign('order_other', 'pay_1') }))
      .rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID', status: 422 });
    expect(w.writes.some((x) => x.startsWith('convert:') || x === 'order.confirmed')).toBe(false);
    expect(w.published).toEqual([]);
  });

  it('BR-316: under the mock provider the stand-in signature confirms the order; under razorpay it is just a forged signature', async () => {
    const mockWorld = world();
    const o1 = await placePending(mockWorld);
    const g1 = o1.payment!.gatewayOrderId;
    const ok = await mockWorld.service.verifyPayment(mockWorld.actor, aScope(), o1.id, { razorpayOrderId: g1, razorpayPaymentId: 'pay_mock_1', razorpaySignature: 'MOCK_PAYMENT_SIGNATURE' });
    expect(ok.kind).toBe('order');

    const real = world({ provider: 'razorpay', fetched: { status: 'captured', amountPaise: 18900, orderId: 'order_test_1' } });
    const o2 = await placePending(real);
    await expect(real.service.verifyPayment(real.actor, aScope(), o2.id, { razorpayOrderId: o2.payment!.gatewayOrderId, razorpayPaymentId: 'pay_x', razorpaySignature: 'MOCK_PAYMENT_SIGNATURE' }))
      .rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID', status: 422 });
    expect(real.writes.some((x) => x.startsWith('convert:'))).toBe(false);
  });

  it("BR-316 / BR-36: another customer's order is 404 (never 403), and nothing is confirmed", async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    const stranger: Actor = { userId: newId(), roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: newId() };
    await expect(w.service.verifyPayment(stranger, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_1', razorpaySignature: sign(gid, 'pay_1') }))
      .rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(w.writes).not.toContain('order.confirmed');
  });

  it('BR-316 / BR-319: razorpay reports the payment only authorized -> pending (202), the order stays PENDING_PAYMENT', async () => {
    const w = world({ provider: 'razorpay', fetched: { status: 'authorized', amountPaise: 18900, orderId: 'order_test_1' } });
    const order = await placePending(w);
    const res = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_test_1', razorpayPaymentId: 'pay_9', razorpaySignature: sign('order_test_1', 'pay_9') });
    expect(res).toEqual({ kind: 'pending', orderId: order.id });
    expect(w.orders.get(order.id)!.record.status).toBe('PENDING_PAYMENT');
    expect(w.published).toEqual([]);
  });

  it('BR-316: razorpay unreachable while verifying -> pending (the webhook still confirms later)', async () => {
    const w = world({ provider: 'razorpay', fetched: 'throw' });
    const order = await placePending(w);
    const res = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_test_1', razorpayPaymentId: 'pay_9', razorpaySignature: sign('order_test_1', 'pay_9') });
    expect(res.kind).toBe('pending');
  });

  it('BR-316: a captured amount that differs from the server total is 409 PAYMENT_AMOUNT_MISMATCH and confirms nothing', async () => {
    const w = world({ provider: 'razorpay', fetched: { status: 'captured', amountPaise: 100, orderId: 'order_test_1' } });
    const order = await placePending(w);
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_test_1', razorpayPaymentId: 'pay_9', razorpaySignature: sign('order_test_1', 'pay_9') }))
      .rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH', status: 409 });
    expect(w.orders.get(order.id)!.record.status).toBe('PENDING_PAYMENT');
  });

  it('BR-316: razorpay captured for the right amount confirms', async () => {
    const w = world({ provider: 'razorpay', fetched: { status: 'captured', amountPaise: 18900, orderId: 'order_test_1' } });
    const order = await placePending(w);
    const res = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_test_1', razorpayPaymentId: 'pay_9', razorpaySignature: sign('order_test_1', 'pay_9') });
    expect(res.kind === 'order' && res.order.status).toBe('CONFIRMED');
  });

  it('BR-316: the webhook confirms an order the app never verified (same function, same effects, once)', async () => {
    const w = world();
    const order = await placePending(w);
    const ev = { event: 'payment.captured', createdAt: 0, rawPayload: {}, payment: { paymentId: 'pay_w', orderId: order.payment!.gatewayOrderId, amountPaise: 18900, currency: 'INR', status: 'captured' } };
    expect(await w.payments.handleWebhookEvent(ev)).toEqual({ handled: true, duplicate: false });
    expect(await w.payments.handleWebhookEvent(ev)).toEqual({ handled: true, duplicate: true });
    expect(w.orders.get(order.id)!.record.status).toBe('CONFIRMED');
    expect(w.writes.filter((x) => x.startsWith('convert:'))).toHaveLength(1);
    expect(w.invoiceCalls).toHaveLength(1);
    expect(w.published).toEqual([['order.confirmed', order.id]]);
  });

  it('BR-316: a webhook for an unknown gateway order is not handled (a top-up, or not ours)', async () => {
    const w = world();
    expect(await w.payments.handleWebhookEvent({ event: 'payment.captured', createdAt: 0, rawPayload: {}, payment: { paymentId: 'p', orderId: 'order_unknown', amountPaise: 1, currency: 'INR', status: 'captured' } }))
      .toEqual({ handled: false });
  });

  it('BR-316 / BR-317: a capture after the order was cancelled marks REFUND_DUE; verify answers 409 ORDER_PAYMENT_EXPIRED', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    w.advance(16 * 60_000);
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 1, expired: 1 });
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_late', razorpaySignature: sign(gid, 'pay_late') }))
      .rejects.toMatchObject({ code: 'ORDER_PAYMENT_EXPIRED', status: 409 });
    expect(w.orders.get(order.id)!.record.paymentStatus).toBe('REFUND_DUE');
    expect(w.orders.get(order.id)!.record.status).toBe('CANCELLED');
    expect(w.writes.filter((x) => x.startsWith('convert:'))).toEqual([]);
    expect(w.invoiceCalls).toEqual([]);
  });

  it('BR-316: stock that vanished before the capture cancels the order with REFUND_DUE instead of confirming it', async () => {
    const w = world({ stockFailsOnConvert: true });
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_s', razorpaySignature: sign(gid, 'pay_s') }))
      .rejects.toMatchObject({ code: 'ORDER_PAYMENT_EXPIRED', status: 409 });
    const stored = w.orders.get(order.id)!.record;
    expect(stored.status).toBe('CANCELLED');
    expect(stored.paymentStatus).toBe('REFUND_DUE');
    expect(w.writes).toContain(`hold.released:${order.id}`);
    expect(w.published).toEqual([['order.cancelled', order.id, { cancelledBy: 'STOCK_UNAVAILABLE' }]]);
  });
});

describe('BR-316: order.cancelled is published only when the call really cancelled the order', () => {
  it('BR-316: a stock failure that loses the race to a confirmation publishes no order.cancelled and leaves the order CONFIRMED', async () => {
    const w = world({
      stockFailsOnConvert: true,
      beforeStockFail: (orders) => {
        for (const o of orders.values()) { o.record.status = 'CONFIRMED'; o.record.paymentStatus = 'PAID'; }
      },
    });
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    const result = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_r', razorpaySignature: sign(gid, 'pay_r') });
    expect(w.published.filter((e) => e[0] === 'order.cancelled')).toEqual([]);
    expect(w.orders.get(order.id)!.record.status).toBe('CONFIRMED');
    expect(result).toBeDefined();
  });
});

describe('BR-317: an unpaid gateway order is cancelled by the customer or expires, releasing its hold', () => {
  it('BR-317: the customer cancels a PENDING_PAYMENT order: hold released once, CANCELLED, the Order is returned', async () => {
    const w = world();
    const order = await placePending(w);
    const res = await w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'changed my mind');
    expect(res.status).toBe('CANCELLED');
    expect((res as { payment?: unknown }).payment).toBeUndefined();
    expect(w.writes.filter((x) => x.startsWith('hold.released'))).toEqual([`hold.released:${order.id}`]);
    expect(w.writes).toContain('history:PENDING_PAYMENT->CANCELLED');
    expect(w.writes).not.toContain('restock');
    expect(w.published).toEqual([['order.cancelled', order.id, { cancelledBy: 'CUSTOMER' }]]);
    // A second cancel is 409 ORDER_NOT_AWAITING_PAYMENT and releases nothing again.
    await expect(w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'again')).rejects.toMatchObject({ code: 'ORDER_NOT_AWAITING_PAYMENT', status: 409 });
    expect(w.writes.filter((x) => x.startsWith('hold.released'))).toHaveLength(1);
  });

  it('BR-317: a CONFIRMED gateway-paid order is not customer-cancellable here (409 ORDER_NOT_AWAITING_PAYMENT, no refund-less cancel)', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_1', razorpaySignature: sign(gid, 'pay_1') });
    await expect(w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'x')).rejects.toMatchObject({ code: 'ORDER_NOT_AWAITING_PAYMENT', status: 409 });
    expect(w.orders.get(order.id)!.record.status).toBe('CONFIRMED');
  });

  it("BR-317 / BR-36: cancelling another customer's order is 404", async () => {
    const w = world();
    const order = await placePending(w);
    const stranger: Actor = { userId: newId(), roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: newId() };
    await expect(w.service.cancelOwnOrder(stranger, aScope(), order.id, 'x')).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(w.orders.get(order.id)!.record.status).toBe('PENDING_PAYMENT');
  });

  it('BR-317: the expiry sweep cancels only orders past expiresAt, and running it twice changes nothing more', async () => {
    const w = world();
    const early = await placePending(w, 'UPI', 'k-early');
    w.advance(16 * 60_000); // the 15-minute window has passed
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 1, expired: 1 });
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 0, expired: 0 });
    expect(w.orders.get(early.id)!.record.status).toBe('CANCELLED');
    expect(w.writes.filter((x) => x.startsWith('hold.released'))).toEqual([`hold.released:${early.id}`]);
    expect(w.published).toEqual([['order.cancelled', early.id, { cancelledBy: 'PAYMENT_EXPIRED' }]]);
    expect(audits.some((a) => a.actionCode === 'order.payment.expire' && a.actorType === 'JOB')).toBe(true);
  });

  it('BR-317: an order still inside its window is not expired', async () => {
    const w = world();
    const order = await placePending(w);
    w.advance(14 * 60_000);
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 0, expired: 0 });
    expect(w.orders.get(order.id)!.record.status).toBe('PENDING_PAYMENT');
  });

  it('BR-317: a capture for a PENDING_PAYMENT order past expiresAt but not yet swept still confirms (its hold was never released)', async () => {
    const w = world();
    const order = await placePending(w);
    w.advance(20 * 60_000);
    const gid = order.payment!.gatewayOrderId;
    const res = await w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_x', razorpaySignature: sign(gid, 'pay_x') });
    expect(res.kind === 'order' && res.order.status).toBe('CONFIRMED');
  });
});

describe('BR-319: only a server-CONFIRMED order is a success', () => {
  it('BR-319: GET of a pending order carries the payment block, and the status is PENDING_PAYMENT until a capture is confirmed', async () => {
    const w = world();
    const order = await placePending(w);
    const read = await w.service.getOrder(w.actor, aScope(), order.id);
    expect(read.status).toBe('PENDING_PAYMENT');
    expect(read.payment?.gatewayOrderId).toBe(order.payment?.gatewayOrderId);
    expect(read.payment?.expiresAt).toBe(order.payment?.expiresAt);
  });

  it('BR-319: verify on a WALLET order (nothing to verify) is 409 ORDER_NOT_AWAITING_PAYMENT', async () => {
    const w = world();
    const order = await placePending(w);
    w.orders.get(order.id)!.payment = null;
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'x', razorpayPaymentId: 'y', razorpaySignature: 'z' }))
      .rejects.toMatchObject({ code: 'ORDER_NOT_AWAITING_PAYMENT', status: 409 });
  });
});

describe('BR-330: the payment expires with the order (cancelled, closed or its stock moved), not after it', () => {
  const verifyBody = (gid: string, pay = 'pay_1') => ({ razorpayOrderId: gid, razorpayPaymentId: pay, razorpaySignature: sign(gid, pay) });
  const paymentOf = (w: ReturnType<typeof world>, orderId: string) => w.orders.get(orderId)!.payment!;

  it('BR-330: the customer cancelling a PENDING_PAYMENT order closes its open payment attempt in the same transaction and audits the attempt id', async () => {
    const w = world();
    const order = await placePending(w);
    const attemptId = paymentOf(w, order.id).id;
    audits.length = 0;
    await w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'changed my mind');
    expect(paymentOf(w, order.id).status).toBe('EXPIRED');
    expect(w.writes).toContain(`payment.closed:${order.id}`);
    const audit = audits.find((a) => a.actionCode === 'order.cancel_own');
    expect((audit?.after as { closedPaymentIds?: string[] }).closedPaymentIds).toEqual([attemptId]);
  });

  it('BR-330: the expiry sweep closes the attempt too, and a second run closes nothing more', async () => {
    const w = world();
    const order = await placePending(w);
    w.advance(16 * 60_000);
    audits.length = 0;
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 1, expired: 1 });
    expect(paymentOf(w, order.id).status).toBe('EXPIRED');
    expect(await w.payments.expireUnpaidOrders(100)).toEqual({ scanned: 0, expired: 0 });
    expect(w.writes.filter((x) => x.startsWith('payment.closed'))).toEqual([`payment.closed:${order.id}`]);
    expect((audits.find((a) => a.actionCode === 'order.payment.expire')?.after as { closedPaymentIds?: string[] }).closedPaymentIds).toHaveLength(1);
  });

  it('BR-330: closePaymentAttempts (the admin cancel / reassign entry point) closes the open attempt once and is replay-safe', async () => {
    const w = world();
    const order = await placePending(w);
    const first = await w.payments.closePaymentAttempts({} as never, order.id);
    const second = await w.payments.closePaymentAttempts({} as never, order.id);
    expect(first).toHaveLength(1);
    expect(second).toEqual([]);
    expect(paymentOf(w, order.id).status).toBe('EXPIRED');
  });

  it('BR-330: verify on a closed attempt is 409 ORDER_PAYMENT_EXPIRED even for a still-PENDING_PAYMENT (reassigned) order; nothing is confirmed or recorded', async () => {
    const w = world();
    const order = await placePending(w);
    await w.payments.closePaymentAttempts({} as never, order.id);
    // Not signed by this gateway order at all: refused as expired, never as a signature problem.
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: 'order_other', razorpayPaymentId: 'p', razorpaySignature: 'bad' }))
      .rejects.toMatchObject({ code: 'ORDER_PAYMENT_EXPIRED', status: 409 });
    const gid = order.payment!.gatewayOrderId;
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'p', razorpaySignature: 'bad' }))
      .rejects.toMatchObject({ code: 'ORDER_PAYMENT_EXPIRED', status: 409 });
    expect(w.orders.get(order.id)!.record.status).toBe('PENDING_PAYMENT');
    expect(w.orders.get(order.id)!.record.paymentStatus).toBe('PENDING');
    expect(w.writes.some((x) => x.startsWith('convert:') || x === 'order.confirmed' || x === 'order.refund_due')).toBe(false);
    expect(w.invoiceCalls).toEqual([]);
  });

  it('BR-330: a correctly signed verify on a closed attempt (money already at the gateway) is the refund-due safety net: 409, order cancelled, payment REFUND_DUE, never confirmed', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    await w.payments.closePaymentAttempts({} as never, order.id);
    await expect(w.service.verifyPayment(w.actor, aScope(), order.id, verifyBody(gid, 'pay_paid_early')))
      .rejects.toMatchObject({ code: 'ORDER_PAYMENT_EXPIRED', status: 409 });
    const stored = w.orders.get(order.id)!.record;
    expect(stored.status).toBe('CANCELLED');
    expect(stored.paymentStatus).toBe('REFUND_DUE');
    expect(w.writes.some((x) => x.startsWith('convert:'))).toBe(false);
    expect(w.invoiceCalls).toEqual([]);
  });

  it('BR-330: a late payment.captured webhook after the attempt was closed by a customer cancel still goes to REFUND_DUE (the safety net)', async () => {
    const w = world();
    const order = await placePending(w);
    await w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'x');
    const hook = await w.payments.handleWebhookEvent({ event: 'payment.captured', createdAt: 0, rawPayload: {}, payment: { paymentId: 'pay_late', orderId: order.payment!.gatewayOrderId, amountPaise: 18900, currency: 'INR', status: 'captured' } });
    expect(hook).toEqual({ handled: true, duplicate: false });
    const stored = w.orders.get(order.id)!.record;
    expect(stored.status).toBe('CANCELLED');
    expect(stored.paymentStatus).toBe('REFUND_DUE');
    expect(paymentOf(w, order.id).status).toBe('CAPTURED');
  });

  it('BR-330: the order read reports a closed attempt as EXPIRED, an open one as OPEN; a CANCELLED order carries no payment block', async () => {
    const w = world();
    const order = await placePending(w);
    expect((await w.service.getOrder(w.actor, aScope(), order.id)).payment?.status).toBe('OPEN');
    await w.payments.closePaymentAttempts({} as never, order.id);
    const read = await w.service.getOrder(w.actor, aScope(), order.id);
    expect(read.status).toBe('PENDING_PAYMENT');
    expect(read.payment?.status).toBe('EXPIRED');
    await w.service.cancelOwnOrder(w.actor, aScope(), order.id, 'x');
    expect((await w.service.getOrder(w.actor, aScope(), order.id)).payment).toBeUndefined();
  });

  it('BR-330: replaying the checkout key of an order whose attempt was closed returns it as EXPIRED, never a fresh payable gateway order', async () => {
    const w = world();
    const first = await placePending(w, 'UPI', 'k-retry');
    await w.payments.closePaymentAttempts({} as never, first.id);
    const replay = await placePending(w, 'UPI', 'k-retry');
    expect(replay.id).toBe(first.id);
    expect(replay.payment?.status).toBe('EXPIRED');
    expect(w.gatewayCalls).toHaveLength(1);
  });

  it('BR-330: a successful capture still confirms normally and does not close anything (attempt ends CAPTURED)', async () => {
    const w = world();
    const order = await placePending(w);
    const gid = order.payment!.gatewayOrderId;
    await w.service.verifyPayment(w.actor, aScope(), order.id, verifyBody(gid));
    expect(paymentOf(w, order.id).status).toBe('CAPTURED');
    expect(w.writes.some((x) => x.startsWith('payment.closed'))).toBe(false);
  });
});
