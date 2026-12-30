import { fromPaise, lessThan, parseMoney, toPaise, ZERO, type Money } from '@tohfa/shared-types';
import { logger } from '../../logger.js';
import { parseRateBasisPoints } from '../sales/sales.math.js';
import {
  computeCheckoutTotals,
  toDbFulfilmentType,
  todayInKolkata,
  walletCoverage,
  type CheckoutTotals,
  type DbFulfilmentType,
} from './orders.pricing.js';
import { deliverySlotsService, type DeliverySlotsService } from '../delivery-slots/delivery-slots.service.js';
import type { CartCheckoutRecord } from './orders.repo.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { config } from '../../config.js';
import { signCropImage } from '../crops/cropImage.js';
import { walletInsufficientError } from '../wallet/wallet.insufficient.js';
import { AppError } from '../../http/problem.js';
import { requireIdempotencyKey } from '../../http/idempotency.js';
import { writeAuditLog } from '../../audit/auditLog.js';
import { walletService, type WalletService } from '../wallet/wallet.service.js';
import { cartService, type CartService } from '../cart/cart.service.js';
import { gramsToKg, kgToGrams } from '../sales/sales.math.js';
import { createOrderEventPublisher, type OrderEventPublisher } from './orders.events.js';
import { createWalletCreditedPublisher, type WalletCredit, type WalletCreditedPublisher } from '../topup/topup.events.js';
import { marketClosedError } from '../warehouses/market-control.js';
import { cancelCreditNoteKey, invoicesService, type InvoicesService } from '../invoices/invoices.service.js';
import {
  ordersRepo,
  type OrdersRepo,
  type OrderRecord,
  type OrderItemRecord,
} from './orders.repo.js';
import { paymentMethodLabel, pickupCode, pickupQr } from './orders.display.js';
import { orderPaymentRepo, type OrderPaymentRepo } from './orders.payment.repo.js';
import {
  createOrderPaymentService,
  gatewayKeysFromConfig,
  type GatewayKeys,
  type OrderPaymentService,
} from './orders.payment.service.js';
import { paymentGateway, type PaymentGateway } from '../../payments/index.js';
import { isGatewayPaymentMethod, type OrderGatewayPaymentResponse, type VerifyOrderPaymentRequest } from './orders.schema.js';
import type {
  CheckoutRequest,
  ListOrdersQuery,
  OrderResponse,
  OrderSummaryResponse,
  OrderThumbnail,
  QuoteRequest,
  QuoteResponse,
  ReorderResponse,
  ReorderUnavailableItem,
  ReorderUnavailableReason,
} from './orders.schema.js';

export interface OrdersService {
  checkout(
    actor: Actor,
    scope: ResolvedScope,
    input: CheckoutRequest,
    idempotencyKey?: string,
  ): Promise<OrderResponse>;

  /**
   * BR-200: what checkout would charge for the caller's cart right now. Read-only: reserves,
   * debits, books and creates nothing. Uses the same pricing path as checkout.
   */
  quote(actor: Actor, scope: ResolvedScope, input: QuoteRequest): Promise<QuoteResponse>;

  getOrder(
    actor: Actor,
    scope: ResolvedScope,
    orderId: string,
  ): Promise<OrderResponse>;

  listOrders(
    actor: Actor,
    scope: ResolvedScope,
    query: ListOrdersQuery,
  ): Promise<{ items: OrderSummaryResponse[]; page: { nextCursor: string | null; hasMore: boolean } }>;

  /** BR-162: put a past order's lines back in the active cart, as far as stock allows today. */
  reorder(
    actor: Actor,
    scope: ResolvedScope,
    orderId: string,
    idempotencyKey: string | undefined,
  ): Promise<ReorderResponse>;

  /**
   * BR-247: customer-initiated cancellation while a WALLET order is CONFIRMED.
   * BR-317: a gateway (UPI/CARD/NETBANKING) order is cancellable only while PENDING_PAYMENT; the
   * full Order is returned for it. Any other gateway-order status is 409 ORDER_NOT_AWAITING_PAYMENT.
   */
  cancelOwnOrder(
    actor: Actor,
    scope: ResolvedScope,
    orderId: string,
    reason?: string,
  ): Promise<{ id: string; orderNumber: string; status: string }>;

  /**
   * BR-316: verify the Razorpay handler response for the caller's own gateway order. `order` when
   * the server confirmed it (200), `pending` when the payment is not captured yet (202).
   */
  verifyPayment(
    actor: Actor,
    scope: ResolvedScope,
    orderId: string,
    body: VerifyOrderPaymentRequest,
  ): Promise<{ kind: 'order'; order: OrderResponse } | { kind: 'pending'; orderId: string }>;
}

/**
 * BR-162: cart refusals that mean "not available today" rather than a fault. Anything else (a
 * database error, a 403) propagates, so a broken cart is never reported as "out of stock".
 */
function reorderReason(err: unknown): ReorderUnavailableReason | null {
  if (!(err instanceof AppError)) return null;
  if (err.code === 'STOCK_UNAVAILABLE') return 'OUT_OF_STOCK';
  if (err.code === 'INSUFFICIENT_ALLOCATION') return 'INSUFFICIENT_ALLOCATION';
  // No active retail price for the product/grade any more.
  if (err.code === 'NOT_FOUND') return 'DELISTED';
  return null;
}

/** BR-20: the handover OTP is logged only for a mock-SMS, non-production API. */
export function shouldLogDevHandoverOtp(cfg: { NODE_ENV?: string; SMS_PROVIDER?: string }): boolean {
  return cfg.NODE_ENV !== 'production' && cfg.SMS_PROVIDER === 'mock';
}

/**
 * BR-263: the thumbnail picture is the crop's signed admin-uploaded image.
 * BR-324: a crop with none gets `imageUrl: null` (the app shows an empty tile), never a URL made up
 * from the icon key or crop id.
 */
async function thumbnail(productName: string, imageKey?: string | null): Promise<OrderThumbnail> {
  return { productName, imageUrl: await signCropImage(imageKey) };
}

async function mapOrderResponse(
  order: OrderRecord,
  items: OrderItemRecord[],
  /** BR-315: only a PENDING_PAYMENT gateway order has one; omitted otherwise. */
  payment: OrderGatewayPaymentResponse | null = null,
): Promise<OrderResponse> {
  const thumbnails = await Promise.all(items.slice(0, 3).map((it) => thumbnail(it.name, it.imageKey)));
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    channel: order.channel,
    fulfillmentType: order.fulfillmentType,
    warehouseId: order.warehouseId,
    itemCount: items.length,
    thumbnails,
    totalAmount: order.totalAmount as Money,
    paymentStatus: order.paymentStatus,
    deliveryDate: order.deliveryDate,
    placedAt: order.placedAt.toISOString(),
    invoiceId: order.invoiceId ?? null,
    subtotal: order.subtotal as Money,
    deliveryFee: order.deliveryFee as Money,
    handlingFee: order.handlingFee as Money,
    discount: order.discount as Money,
    gstAmount: order.gstAmount as Money,
    deliveryAddressId: order.deliveryAddressId,
    deliverySlot: order.deliverySlot,
    paymentMethod: order.paymentMethod,
    paymentMethodLabel: paymentMethodLabel(order.paymentMethod),
    pickupCode: pickupCode(order.orderNumber, order.fulfillmentType),
    pickupQr: pickupQr(order.orderNumber, order.fulfillmentType, config.JWT_SECRET),
    items: items.map((it) => ({
      id: it.id,
      productId: it.productId,
      name: it.name,
      grade: it.grade,
      qtyKg: it.qtyKg,
      unitPrice: it.unitPrice as Money,
      lineTotal: it.lineTotal as Money,
    })),
    ...(payment === null ? {} : { payment }),
  };
}

export function createOrdersService(opts: {
  repo?: OrdersRepo;
  walletSvc?: WalletService;
  db?: Executor;
  events?: OrderEventPublisher;
  /** BR-163: wallet.credited for a cancel's wallet refund, after commit (tests inject a fake). */
  walletCredited?: WalletCreditedPublisher;
  cartSvc?: CartService;
  slotsSvc?: DeliverySlotsService;
  /** BR-251: issues the checkout invoice on the order transaction. */
  invoices?: Pick<InvoicesService, 'issueForOnlineOrder'>;
  /** Transaction seam for cancelOwnOrder (BR-249 tests run it on a rolled-back client). */
  runTx?: <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;
  /** BR-252: credits the order's checkout invoice on the cancel's transaction. */
  creditNotes?: Pick<InvoicesService, 'creditOrderRefund'>;
  /** BR-315..BR-317: gateway checkout seams (unit tests inject fakes). */
  paymentRepo?: OrderPaymentRepo;
  gateway?: PaymentGateway;
  gatewayKeys?: () => GatewayKeys;
  now?: () => Date;
  paymentSvc?: OrderPaymentService;
} = {}): OrdersService {
  const repo = opts.repo ?? ordersRepo;
  const walletSvc = opts.walletSvc ?? walletService;
  const db = opts.db ?? pool;
  // BR-163: order.confirmed after commit, best-effort, never on an idempotent replay.
  const events = opts.events ?? createOrderEventPublisher({ db });
  const walletCredited = opts.walletCredited ?? createWalletCreditedPublisher({ db });
  const cartSvc = opts.cartSvc ?? cartService;
  const slotsSvc = opts.slotsSvc ?? deliverySlotsService;
  const invoices = opts.invoices ?? invoicesService;
  const runTx = opts.runTx ?? withTransaction;
  const creditNotes = opts.creditNotes ?? invoicesService;
  const paymentRepo = opts.paymentRepo ?? orderPaymentRepo;
  const now = opts.now ?? (() => new Date());
  const gateway = opts.gateway ?? paymentGateway;
  const paymentSvc =
    opts.paymentSvc ??
    createOrderPaymentService({
      repo: paymentRepo,
      ordersRepo: repo,
      gateway,
      keys: opts.gatewayKeys ?? (() => gatewayKeysFromConfig(gateway)),
      db,
      invoices,
      events,
      now,
    });

  /**
   * BR-17 as amended + BR-318 (owner decision 2026-12-15): WALLET, UPI, CARD and NETBANKING are
   * accepted; CASH is switched off for customer checkout. Shared by checkout and quote, and checked
   * before anything is read, so a refused method reads and writes nothing.
   */
  function assertPaymentMethod(input: CheckoutRequest): void {
    if (input.paymentMethod === 'CASH') {
      throw new AppError('PAYMENT_METHOD_DISABLED', {
        status: 422,
        detail: 'Cash payment is not available for online orders (BR-318). Pay by wallet, UPI, card or net banking.',
      });
    }
  }

  /** The customer-facing Order, with the Razorpay block while it awaits payment (BR-315). */
  async function respond(order: OrderRecord, items: OrderItemRecord[]): Promise<OrderResponse> {
    return mapOrderResponse(order, items, await paymentSvc.paymentBlock(db, order.id, order.status));
  }

  /**
   * The checkout writes both payment paths share, on the order transaction: the BR-296 market gate
   * and the BR-201 slot booking.
   */
  async function gateAndBookSlot(tx: Executor, input: CheckoutRequest, fulfilment: DbFulfilmentType): Promise<void> {
    if (repo.isWarehouseMarketOpen) {
      const open = await repo.isWarehouseMarketOpen(tx, input.warehouseId);
      if (!open) throw marketClosedError(input.warehouseId);
    }

    if (fulfilment === 'DELIVERY' && input.deliveryDate && input.deliverySlot) {
      try {
        await repo.checkAndBookDeliverySlot(
          tx,
          input.warehouseId,
          input.deliveryDate,
          input.deliverySlot,
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'SLOT_CAPACITY_EXCEEDED') {
          // BR-201: a specific code so the client can reopen the slot picker.
          throw slotFull();
        }
        throw err;
      }
    }
  }

  /**
   * BR-338: the first statement of every order transaction. Locks the cart and proves it is still the
   * cart that was read and priced: one cart makes one order, at the lines it was priced on. A cart
   * another checkout already took is CONFLICT, NOT the CART_LOCK_EXPIRED an expired hold gets: the app
   * answers that code by reserving the same lines again, which would invite a second order.
   */
  async function claimCart(tx: Executor, priced: CartCheckoutRecord): Promise<void> {
    const held = await repo.lockCartForCheckout(tx, priced.id);
    if (held === null || held.status === 'CONVERTED') {
      throw new AppError('CONFLICT', {
        status: 409,
        detail: 'An order has already been placed from this cart. Check your orders before trying again.',
      });
    }
    if (held.status === 'EXPIRED' || (held.status === 'LOCKED' && !lockIsLive(held))) throw cartLockExpired();
    if (held.status !== 'LOCKED' || lineFingerprint(held) !== lineFingerprint(priced)) {
      throw new AppError('CONFLICT', {
        status: 409,
        detail: 'Your cart changed while the order was being placed. Check it and try again.',
      });
    }
    assertNothingExpired(held);
  }

  /** The order this customer already placed with this Idempotency-Key, if any. */
  async function replayedOrder(customerId: string, key: string, viaGateway: boolean): Promise<OrderResponse | null> {
    // A gateway order is found by the key stored on it (BR-315: same order, same gatewayOrderId); a
    // wallet order by its debit row.
    if (viaGateway) {
      const existingId = await paymentRepo.findOrderIdByCheckoutKey(db, customerId, key);
      const existing = existingId ? await repo.findOrderById(db, existingId, customerId) : null;
      return existing ? respond(existing.order, existing.items) : null;
    }
    const existing = await repo.findOrderByCartOrIdempotencyKey(db, customerId, key);
    return existing ? mapOrderResponse(existing.order, existing.items) : null;
  }

  /**
   * BR-338: the same key sent twice at once. The loser finds the cart taken, but by its own twin:
   * answer it with that order, exactly like a sequential replay. Any other refusal stands.
   */
  async function replayOrThrow(err: unknown, customerId: string, key: string, viaGateway: boolean): Promise<OrderResponse> {
    const taken = (err instanceof AppError && err.code === 'CONFLICT') || (err as { code?: string }).code === '23505';
    const winner = taken ? await replayedOrder(customerId, key, viaGateway) : null;
    if (winner === null) throw err;
    return winner;
  }

  /** BR-20: the 4-digit handover OTP; only its hash is stored, it is never in a response. */
  function newHandoverOtp(orderNumber: string): string {
    const deliveryOtp = String(Math.floor(1000 + Math.random() * 9000));
    // Dev/test convenience only: no SMS is sent under the mock provider, so without this a tester
    // can never learn the code to finish a pickup. Console only: never in a response, a row or an
    // audit entry (BR-20b), and config.ts already refuses SMS_PROVIDER=mock in production.
    if (shouldLogDevHandoverOtp(config)) {
      logger.info({ orderNumber, handoverOtp: deliveryOtp }, 'DEV ONLY: handover OTP (SMS_PROVIDER=mock)');
    }
    return deliveryOtp;
  }

  /**
   * BR-315: UPI / CARD / NETBANKING. Opens the Razorpay order for the server total, then stores the
   * order PENDING_PAYMENT with its gateway payment row in one transaction. The cart's reservation
   * becomes the order's hold (orders.repo createOrder); no wallet debit, no stock ledger row and no
   * invoice until the capture is confirmed (BR-316), and no order.confirmed event now.
   *
   * The gateway call happens BEFORE the transaction so no database lock is held across a network
   * call. If the transaction then fails, the Razorpay order is simply never paid and lapses on the
   * gateway; nothing local refers to it.
   */
  async function placeGatewayOrder(
    actor: Actor,
    scope: ResolvedScope,
    input: CheckoutRequest,
    key: string,
    cart: CartCheckoutRecord,
    fulfilment: DbFulfilmentType,
    totals: CheckoutTotals,
    gstRateBasisPoints: number,
  ): Promise<OrderResponse> {
    const customerId = actor.customerId!;
    paymentSvc.assertGatewayUsable();
    const windowMinutes = await paymentSvc.paymentWindowMinutes(db);
    const orderNumber = await repo.generateOrderNumber(db);
    const { gatewayOrderId } = await paymentSvc.openGatewayOrder({ amount: totals.totalAmount, orderNumber });
    const paymentExpiresAt = new Date(now().getTime() + windowMinutes * 60_000);

    let placed: { order: OrderRecord; items: OrderItemRecord[] };
    try {
      placed = await runTx(async (tx) => {
        await claimCart(tx, cart);
        await gateAndBookSlot(tx, input, fulfilment);
        const created = await repo.createOrder(tx, {
          orderNumber,
          customerId,
          warehouseId: input.warehouseId,
          cartId: cart.id,
          channel: 'ONLINE',
          fulfillmentType: fulfilment,
          deliveryAddressId: fulfilment === 'DELIVERY' ? input.deliveryAddressId : null,
          deliveryDate: fulfilment === 'DELIVERY' ? input.deliveryDate : null,
          deliverySlot: fulfilment === 'DELIVERY' ? input.deliverySlot : null,
          subtotal: totals.subtotal,
          deliveryFee: totals.deliveryFee,
          handlingFee: totals.handlingFee,
          discount: totals.discount,
          gstAmount: totals.gstAmount,
          totalAmount: totals.totalAmount,
          paymentMethod: input.paymentMethod,
          deliveryOtpPlaintext: newHandoverOtp(orderNumber),
          items: cart.items,
          actorUserId: actor.userId,
          pending: { checkoutIdempotencyKey: key, paymentExpiresAt, gstRateBasisPoints },
        });
        await paymentRepo.insertOrderPayment(tx, {
          orderId: created.order.id,
          gatewayOrderId,
          amount: totals.totalAmount,
          method: input.paymentMethod,
        });
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'order.place',
          entityType: 'order',
          entityId: created.order.id,
          warehouseId: input.warehouseId,
          after: {
            orderNumber: created.order.orderNumber,
            totalAmount: created.order.totalAmount,
            status: created.order.status,
            paymentStatus: created.order.paymentStatus,
            paymentMethod: input.paymentMethod,
            gatewayOrderId,
            paymentExpiresAt: paymentExpiresAt.toISOString(),
          },
        });
        return created;
      });
    } catch (err) {
      // Two concurrent requests with the same key: the loser finds the cart taken (BR-338), or hits
      // the unique (customer, key) index.
      return replayOrThrow(err, customerId, key, true);
    }
    return respond(placed.order, placed.items);
  }

  /**
   * BR-200: THE pricing path. Checkout and quote both call this with the same cart and body, so
   * the quoted total is the order total by construction. Validates the fulfilment inputs
   * (BR-161), reads the fees and GST rate from system_config (BR-98) and calls the one pure
   * pricing function (orders.pricing computeCheckoutTotals). Read-only.
   */
  async function priceCart(
    executor: Executor,
    customerId: string,
    cart: CartCheckoutRecord,
    input: CheckoutRequest,
  ): Promise<{ fulfilment: DbFulfilmentType; totals: CheckoutTotals; gstRateBasisPoints: number; freeDeliveryThreshold: Money }> {
    const deliveryConfig = await repo.getDeliveryConfig(executor);
    // BR-161: HOME_DELIVERY / DELIVERY and PICKUP / WAREHOUSE_PICKUP are client aliases of the
    // two DB enum values; everything below works on the DB value.
    const fulfilment = toDbFulfilmentType(input.fulfillmentType);

    if (fulfilment === 'DELIVERY') {
      if (!deliveryConfig.homeDeliveryEnabled) {
        throw new AppError('INTERNAL', {
          status: 501,
          detail: 'Home delivery is currently disabled.',
        });
      }
      if (!input.deliveryAddressId) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Delivery address is required for home delivery.',
        });
      }
      if (!input.deliveryDate || !input.deliverySlot) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Delivery date and slot are required for home delivery.',
        });
      }
      // BR-161 / BR-36: the address must be the caller's own live address. Unknown, deleted
      // and another customer's address are the same 404.
      if (!(await repo.isOwnLiveAddress(executor, customerId, input.deliveryAddressId))) {
        throw new AppError('NOT_FOUND', {
          status: 404,
          detail: `No address with id ${input.deliveryAddressId} is visible to you.`,
        });
      }
      if (input.deliveryDate < todayInKolkata()) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Delivery date cannot be in the past.',
          errors: { deliveryDate: ['must be today or later (Asia/Kolkata)'] },
        });
      }
    }

    // BR-161 / BR-98: integer paise throughout; GST rate from system_config, half-up, per order.
    const rawRate = await repo.getRetailGstRateRaw(executor);
    let gstRateBasisPoints = parseRateBasisPoints(rawRate);
    if (gstRateBasisPoints === null) {
      logger.warn(
        { key: 'retail_gst_rate_percent', present: rawRate !== undefined },
        'checkout: GST rate missing or invalid in system_config; using the documented default 0 (BR-98i)',
      );
      gstRateBasisPoints = 0;
    }
    const totals = computeCheckoutTotals({
      lineTotals: cart.items.map((it) => it.lineTotal),
      fulfilment,
      deliveryFee: deliveryConfig.deliveryFee,
      freeDeliveryThreshold: deliveryConfig.freeDeliveryThreshold,
      handlingFee: deliveryConfig.handlingFee,
      gstRateBasisPoints,
    });
    return { fulfilment, totals, gstRateBasisPoints, freeDeliveryThreshold: deliveryConfig.freeDeliveryThreshold };
  }

  /**
   * BR-337: a line whose batch passed its expiry date while the cart held it is not sold. The same
   * 409 as a batch a counter sale emptied: the app sends the customer back to the cart, where the
   * line reads UNAVAILABLE (BR-203) and adding it again reserves a good batch if there is one.
   */
  function assertNothingExpired(cart: CartCheckoutRecord): void {
    const line = cart.items.find((it) => it.batchExpired === true);
    if (line === undefined) return;
    throw new AppError('STOCK_UNAVAILABLE', {
      status: 409,
      detail: `${line.name} (${line.grade}) in your cart is no longer available. Please add it again.`,
    });
  }

  const lockIsLive = (cart: CartCheckoutRecord): boolean =>
    cart.lockedUntil !== null && new Date(cart.lockedUntil) > new Date();

  const cartLockExpired = (): AppError =>
    new AppError('CART_LOCK_EXPIRED', {
      status: 409,
      detail: 'Cart reservation lock has expired (BR-22). Please re-add items.',
    });

  /** What the customer was priced on: any difference means the total no longer describes the cart. */
  const lineFingerprint = (cart: CartCheckoutRecord): string =>
    JSON.stringify(cart.items.map((it) => [it.id, it.allocationId, it.qtyKg, it.unitPrice, it.lineTotal]));

  const slotFull = (): AppError =>
    new AppError('SLOT_FULL', {
      status: 409,
      detail: 'Selected delivery slot is fully booked or closed (BR-201).',
    });

  const slotCutoffPassed = (): AppError =>
    new AppError('SLOT_CUTOFF_PASSED', {
      status: 409,
      detail: 'The ordering cutoff for the selected delivery slot has passed (BR-210). Pick a later slot.',
    });

  return {
    async checkout(actor, scope, input, idempotencyKey) {
      if (!actor.customerId) {
        throw new AppError('FORBIDDEN', {
          status: 403,
          detail: 'Orders can only be placed by customers.',
        });
      }

      assertPaymentMethod(input);

      // BR-17b / CLAUDE.md 2.4: checkout moves money, so the key is REQUIRED (422 without one,
      // the shared helper's contract). It used to be optional with a cart-derived fallback, which
      // let a client that forgot the header debit a wallet with no retry key it controls.
      const key = requireIdempotencyKey(idempotencyKey);
      const viaGateway = isGatewayPaymentMethod(input.paymentMethod);

      const customerId = actor.customerId;

      // Replay check before the cart lookup: a replay returns the original order and writes nothing.
      const replayed = await replayedOrder(customerId, key, viaGateway);
      if (replayed) return replayed;

      const cart = await repo.findCartForCheckout(db, actor.customerId);
      if (!cart || cart.items.length === 0) {
        // BR-338: this request's twin may have placed the order between the two reads above.
        const twin = await replayedOrder(customerId, key, viaGateway);
        if (twin) return twin;
        throw new AppError('NOT_FOUND', {
          status: 404,
          detail: 'No active cart found for checkout.',
        });
      }

      if (cart.status !== 'LOCKED' || !lockIsLive(cart)) throw cartLockExpired();

      assertNothingExpired(cart);

      // BR-200: the one pricing path shared with POST /orders/quote.
      const { fulfilment, totals, gstRateBasisPoints } = await priceCart(db, actor.customerId, cart, input);
      const { subtotal, deliveryFee, handlingFee, discount, gstAmount, totalAmount } = totals;

      // BR-210: refuse a slot whose ordering cutoff (start - delivery_slot_cutoff_minutes) passed.
      if (fulfilment === 'DELIVERY' && input.deliveryDate && input.deliverySlot) {
        const view = await slotsSvc.describeOne(db, input.warehouseId, input.deliveryDate, input.deliverySlot);
        if (view.cutoffPassed) throw slotCutoffPassed();
      }

      if (viaGateway) {
        return placeGatewayOrder(actor, scope, input, key, cart, fulfilment, totals, gstRateBasisPoints);
      }

      // Check wallet balance (BR-17): compared in paise, never as floats.
      const wallet = await walletSvc.getWalletForActor(actor);
      if (lessThan(wallet.balance as Money, totalAmount)) {
        throw walletInsufficientError({
          balance: wallet.balance,
          required: totalAmount,
          detail: `Wallet balance INR ${wallet.balance} is insufficient for order total INR ${totalAmount}.`,
        });
      }

      const placeWalletOrder = () => withTransaction(async (tx) => {
        await claimCart(tx, cart);
        await gateAndBookSlot(tx, input, fulfilment);

        const orderNumber = await repo.generateOrderNumber(tx);
        const deliveryOtp = newHandoverOtp(orderNumber);

        // Debit wallet via walletService (its row is the invoice's payment reference, BR-251)
        const debit = await walletSvc.move(
          scope,
          {
            walletId: wallet.id,
            direction: 'DEBIT',
            type: 'ORDER_DEBIT',
            amount: totalAmount,
            refType: 'ORDER',
            refId: cart.id,
            idempotencyKey: `order_debit_${key}`,
            remarks: `Payment for order ${orderNumber}`,
            createdBy: actor.userId,
          },
          tx,
        );

        // Create order
        const { order, items } = await repo.createOrder(tx, {
          orderNumber,
          customerId: actor.customerId!,
          warehouseId: input.warehouseId,
          cartId: cart.id,
          channel: 'ONLINE',
          fulfillmentType: fulfilment,
          // A pickup order carries no address or slot (orders_pickup_has_no_address_chk).
          deliveryAddressId: fulfilment === 'DELIVERY' ? input.deliveryAddressId : null,
          deliveryDate: fulfilment === 'DELIVERY' ? input.deliveryDate : null,
          deliverySlot: fulfilment === 'DELIVERY' ? input.deliverySlot : null,
          subtotal,
          deliveryFee,
          handlingFee,
          discount,
          gstAmount,
          totalAmount,
          paymentMethod: input.paymentMethod,
          deliveryOtpPlaintext: deliveryOtp,
          items: cart.items,
          actorUserId: actor.userId,
        });

        // Convert allocations & append stock ledger SALE rows
        await repo.convertAllocationsAndAppendStockLedger(
          tx,
          cart.items,
          order.id,
          input.warehouseId,
          actor.userId,
        );

        // BR-251: the customer's invoice, on THIS transaction: an order is never placed without
        // its invoice, and a failed invoice rolls the debit, the order and the stock back with it.
        // Built from the stored order, so its total is the debit above, paisa for paisa.
        const invoice = await invoices.issueForOnlineOrder(tx, {
          orderId: order.id,
          gstRateBasisPoints,
          paymentWalletTxnId: debit.id ?? null,
          issuedBy: actor.userId,
        });

        // Write audit log
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'order.place',
          entityType: 'order',
          entityId: order.id,
          warehouseId: input.warehouseId,
          after: {
            orderNumber: order.orderNumber,
            totalAmount: order.totalAmount,
            status: order.status,
            paymentStatus: order.paymentStatus,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
          },
        });

        return await mapOrderResponse(order, items);
      });

      let placed: OrderResponse;
      try {
        placed = await placeWalletOrder();
      } catch (err) {
        // A replay: the twin that placed the order publishes its event.
        return replayOrThrow(err, customerId, key, false);
      }
      await events.publish('order.confirmed', placed.id);
      return placed;
    },

    async quote(actor, _scope, input) {
      // BR-187: an own scope with no customer id narrows to nothing; same refusal as checkout.
      if (!actor.customerId) {
        throw new AppError('FORBIDDEN', {
          status: 403,
          detail: 'Orders can only be quoted for customers.',
        });
      }
      assertPaymentMethod(input);

      const cart = await repo.findCartForCheckout(db, actor.customerId);
      if (!cart || cart.items.length === 0) {
        throw new AppError('NOT_FOUND', {
          status: 404,
          detail: 'No active cart found for checkout.',
        });
      }

      assertNothingExpired(cart);

      // BR-200: the same pricing path checkout runs, on the same cart rows.
      const { fulfilment, totals, gstRateBasisPoints, freeDeliveryThreshold } = await priceCart(
        db,
        actor.customerId,
        cart,
        input,
      );

      // BR-201: checkout refuses a full or switched-off slot; the quote says so first, read-only.
      let slot: QuoteResponse['slot'] = null;
      if (fulfilment === 'DELIVERY' && input.deliveryDate && input.deliverySlot) {
        const view = await slotsSvc.describeOne(db, input.warehouseId, input.deliveryDate, input.deliverySlot);
        if (view.cutoffPassed) throw slotCutoffPassed();
        if (!view.bookable) throw slotFull();
        slot = {
          date: view.date,
          slot: view.slot,
          label: view.label,
          startsAt: view.startsAt,
          cutoff: view.cutoff,
          cutoffPassed: view.cutoffPassed,
          capacity: view.capacity,
          booked: view.booked,
          available: view.available,
          bookable: view.bookable,
        };
      }

      // Read-only balance: no wallet is created by a quote (checkout creates one if missing).
      const walletBalance = parseMoney((await repo.getCustomerWalletBalance(db, actor.customerId)) ?? '0.00');
      const coverage = walletCoverage(walletBalance, totals.totalAmount);
      const lockExpired =
        cart.status !== 'LOCKED' || !cart.lockedUntil || new Date(cart.lockedUntil) <= new Date();

      return {
        fulfillmentType: input.fulfillmentType,
        warehouseId: input.warehouseId,
        cartId: cart.id,
        cartStatus: cart.status,
        lockExpiresAt: cart.lockedUntil ? new Date(cart.lockedUntil).toISOString() : null,
        lockExpired,
        lines: cart.items.map((it) => ({
          id: it.id,
          productId: it.productId,
          name: it.name,
          grade: it.grade,
          qtyKg: it.qtyKg,
          unitPrice: parseMoney(it.unitPrice),
          lineTotal: parseMoney(it.lineTotal),
        })),
        itemCount: cart.items.length,
        subtotal: totals.subtotal,
        deliveryFee: totals.deliveryFee,
        handlingFee: totals.handlingFee,
        gstRateBasisPoints,
        gstAmount: totals.gstAmount,
        discount: totals.discount,
        totalAmount: totals.totalAmount,
        freeDeliveryThreshold: parseMoney(freeDeliveryThreshold),
        walletBalance,
        walletSufficient: coverage.sufficient,
        shortfall: coverage.shortfall,
        slot,
      };
    },

    async reorder(actor, scope, orderId, idempotencyKey) {
      // docs/openapi.yaml requires the header. The operation is idempotent by STATE rather than
      // by a stored response: a line already in the cart at the ordered quantity is not added
      // again, so a replay (same key or not) never doubles a reservation.
      requireIdempotencyKey(idempotencyKey);
      // Own orders only: another customer's order is the same 404 as an unknown id (BR-36).
      const customerId = actor.customerId;
      const past = customerId ? await repo.findOrderById(db, orderId, customerId) : null;
      if (!past) {
        throw new AppError('NOT_FOUND', { status: 404, detail: 'Order not found.' });
      }

      // Each line is reserved on its own (the cart's own transaction and BR-22 lock), so one
      // sold-out line does not stop the others. Today's retail price applies, never the old one.
      const current = await cartSvc.getCart(actor, scope);
      const heldGrams = new Map<string, number>();
      for (const line of current.items) {
        heldGrams.set(`${line.productId}:${line.grade}`, kgToGrams(line.qtyKg));
      }

      const unavailable: ReorderUnavailableItem[] = [];
      let addedCount = 0;
      for (const item of past.items) {
        const missingGrams = kgToGrams(item.qtyKg) - (heldGrams.get(`${item.productId}:${item.grade}`) ?? 0);
        if (missingGrams <= 0) {
          addedCount += 1;
          continue;
        }
        try {
          await cartSvc.addItem(actor, scope, {
            productId: item.productId,
            grade: item.grade,
            qtyKg: gramsToKg(missingGrams),
            warehouseId: past.order.warehouseId,
          });
          addedCount += 1;
        } catch (err) {
          const reason = reorderReason(err);
          if (reason === null) throw err;
          unavailable.push({
            productId: item.productId,
            name: item.name,
            grade: item.grade,
            qtyKg: item.qtyKg,
            reason,
          });
        }
      }

      return { cart: await cartSvc.getCart(actor, scope), addedCount, unavailable };
    },

    async getOrder(actor, _scope, orderId) {
      // BR-187: `own` scope with no resolvable customer id narrows to nothing (404), never to
      // every order. Staff read orders through /admin/orders with order.list.view_all.
      const customerId = actor.customerId;
      const res = customerId ? await repo.findOrderById(db, orderId, customerId) : null;

      if (!res) {
        throw new AppError('NOT_FOUND', {
          status: 404,
          detail: 'Order not found.',
        });
      }

      return await respond(res.order, res.items);
    },

    async verifyPayment(actor, _scope, orderId, body) {
      // BR-36: own orders only; another customer's order is the same 404 as an unknown id.
      const customerId = actor.customerId;
      const res = customerId ? await repo.findOrderById(db, orderId, customerId) : null;
      if (!res || !customerId) {
        throw new AppError('NOT_FOUND', { status: 404, detail: 'Order not found.' });
      }
      const outcome = await paymentSvc.verify(customerId, actor.userId, res.order, body);
      if (outcome === 'pending') return { kind: 'pending', orderId };
      const fresh = await repo.findOrderById(db, orderId, customerId);
      if (!fresh) throw new AppError('NOT_FOUND', { status: 404, detail: 'Order not found.' });
      return { kind: 'order', order: await respond(fresh.order, fresh.items) };
    },

    async listOrders(actor, _scope, query) {
      if (!actor.customerId) {
        throw new AppError('FORBIDDEN', {
          status: 403,
          detail: 'Orders can only be listed by customers.',
        });
      }

      const { orders, nextCursor, hasMore } = await repo.listOrders(
        db,
        actor.customerId,
        query,
      );

      const items: OrderSummaryResponse[] = await Promise.all(orders.map(async (o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        channel: o.channel,
        fulfillmentType: o.fulfillmentType,
        warehouseId: o.warehouseId,
        itemCount: o.itemCount,
        thumbnails: await Promise.all((o.thumbs ?? []).map((t) => thumbnail(t.productName, t.imageKey))),
        totalAmount: o.totalAmount as Money,
        paymentStatus: o.paymentStatus,
        deliveryDate: o.deliveryDate,
        placedAt: o.placedAt.toISOString(),
      })));

      return {
        items,
        page: {
          nextCursor,
          hasMore,
        },
      };
    },

    async cancelOwnOrder(
      actor: Actor,
      _scope: ResolvedScope,
      orderId: string,
      reason: string,
    ): Promise<{ id: string; orderNumber: string; status: string }> {
      if (!actor.customerId) {
        throw new AppError('FORBIDDEN', { detail: 'Only customers can cancel their own orders.' });
      }
      const cleanReason = reason.trim() || 'Cancelled by customer';
      // BR-163: the wallet refund this cancel committed, announced after commit (set inside the
      // transaction, reset on every attempt so a retried transaction never announces a rolled-back credit).
      let refundCredit: WalletCredit | null = null;

      const outcome = await runTx(async (tx) => {
        refundCredit = null;
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          customer_id: string;
          status: string;
          payment_status: string;
          payment_method: string | null;
          total_amount: string;
        }>(
          `SELECT id, order_number, customer_id, status, payment_status, payment_method, total_amount::text AS total_amount
             FROM orders
            WHERE id = $1
            FOR UPDATE`,
          [orderId],
        );
        const order = orderRes.rows[0];
        if (!order || order.customer_id !== actor.customerId) {
          throw new AppError('NOT_FOUND', { detail: `Order ${orderId} not found.` });
        }

        // BR-317: a gateway-paid order is cancelled here only while it awaits payment; that releases
        // its hold and slot and moves no money. Once paid, its money is at the gateway, not in the
        // wallet, so the BR-247 wallet-refund path below must not run for it (it would cancel a paid
        // order without a refund): 409 ORDER_NOT_AWAITING_PAYMENT, and the app re-reads the order.
        if (isGatewayPaymentMethod(order.payment_method)) {
          const notAwaiting = () =>
            new AppError('ORDER_NOT_AWAITING_PAYMENT', {
              status: 409,
              detail: `Order ${order.order_number} is ${order.status}; only an order awaiting payment can be cancelled here.`,
            });
          if (order.status !== 'PENDING_PAYMENT') throw notAwaiting();
          const locked = await paymentRepo.lockOrder(tx, orderId);
          const cancelled =
            locked !== null &&
            (await paymentSvc.cancelPendingInTx(tx, locked, {
              userId: actor.userId,
              role: 'CUSTOMER',
              actionCode: 'order.cancel_own',
              reason: cleanReason,
            }));
          if (!cancelled) throw notAwaiting();
          return { id: order.id, orderNumber: order.order_number, status: 'CANCELLED', pendingPayment: true as const };
        }

        if (order.status !== 'CONFIRMED') {
          throw new AppError('CONFLICT', {
            status: 409,
            detail: `Order ${order.order_number} cannot be cancelled in status ${order.status}.`,
          });
        }

        await tx.query(
          `UPDATE orders
              SET status = 'CANCELLED',
                  cancelled_at = now(),
                  cancellation_reason = $2,
                  updated_at = now()
            WHERE id = $1`,
          [orderId, cleanReason],
        );

        // BR-249: the goods never left the warehouse (only CONFIRMED is cancellable here), so the
        // stock the checkout's SALE rows took goes back to the same batches, through the ledger,
        // in this transaction. It runs BEFORE the wallet credit on purpose: a credit that fails
        // must take the restock down with it, and the CONFIRMED guard above (row locked FOR
        // UPDATE) is what makes a replayed cancel a 409 instead of a second restock.
        const restocked = await repo.restockCancelledOrder(tx, orderId, actor.userId);

        const refundMoney =
          order.payment_method === 'WALLET' && order.payment_status === 'PAID' && order.total_amount !== null
            ? parseMoney(order.total_amount)
            : ZERO;
        const refundPaise = toPaise(refundMoney);
        let refundTxnId: string | null = null;
        if (refundPaise > 0 && order.payment_status === 'PAID') {
          const walletRes = await tx.query<{ id: string; balance: string }>(
            `SELECT id, balance::text AS balance
               FROM wallets
              WHERE customer_id = $1
              LIMIT 1
                FOR UPDATE`,
            [actor.customerId],
          );
          if (walletRes.rows[0]) {
            const balanceAfter = fromPaise(toPaise(parseMoney(walletRes.rows[0].balance)) + refundPaise);
            const refundRes = await tx.query<{ id: string }>(
              `INSERT INTO wallet_transactions (wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, remarks)
               VALUES ($1, $2, 'CREDIT', 'ORDER_REFUND', $3::numeric, $4::numeric, 'ORDER_CANCEL', $5, $6)
               RETURNING id`,
              [
                walletRes.rows[0].id,
                `order-cancel-${orderId}`,
                refundMoney,
                balanceAfter,
                orderId,
                `Refund for cancelled order ${order.order_number}`,
              ],
            );
            refundTxnId = refundRes.rows[0]?.id ?? null;
            refundCredit = {
              walletId: walletRes.rows[0].id,
              amount: refundMoney,
              balanceAfter,
              // The order number: what the customer recognises, and unique per refunded cancel.
              reference: order.order_number,
            };
          }
        }

        // BR-252: the cancelled sale's tax invoice is credited in full, in this transaction, so a
        // refused credit note also undoes the restock and the wallet credit above. The key is fixed
        // per order and the CONFIRMED guard makes a replayed cancel a 409, so it is issued once.
        // An order placed before checkout invoices existed has none: skipped, the refund stands.
        const creditNote = await creditNotes.creditOrderRefund(tx, {
          orderId,
          reason: 'ORDER_CANCELLED',
          idempotencyKey: cancelCreditNoteKey(orderId),
          paymentWalletTxnId: refundTxnId,
          actor: { userId: actor.userId, roleCode: 'CUSTOMER' },
        });

        await tx.query(
          `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
           VALUES ($1, 'CONFIRMED', 'CANCELLED', $2, $3)`,
          [orderId, actor.userId, cleanReason],
        );

        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: 'CUSTOMER',
          actionCode: 'order.cancel_own',
          entityType: 'orders',
          entityId: orderId,
          before: { status: 'CONFIRMED' },
          after: { status: 'CANCELLED', reason: cleanReason, restocked, creditNote },
          changedFields: ['status', 'cancellationReason'],
        });

        return { id: order.id, orderNumber: order.order_number, status: 'CANCELLED' };
      });

      await events.publish('order.cancelled', outcome.id, { cancelledBy: 'CUSTOMER' });
      // `as`: the assignment happens inside the transaction callback, which narrowing cannot see.
      const committedRefund = refundCredit as WalletCredit | null;
      if (committedRefund !== null) await walletCredited(committedRefund);

      if ('pendingPayment' in outcome) {
        // BR-317: the app expects the Order back (it reads `status` to decide what to show).
        const fresh = await repo.findOrderById(db, outcome.id, actor.customerId);
        if (fresh) return await respond(fresh.order, fresh.items);
        return { id: outcome.id, orderNumber: outcome.orderNumber, status: outcome.status };
      }
      return outcome;
    },
  };
}

export const ordersService = createOrdersService();
