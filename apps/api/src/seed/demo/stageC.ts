/**
 * Stage C: the customer side (fixtures in stageC.data.ts), driven through the same services
 * production uses, as the user who would act:
 *
 *   TOHFA_ADMIN    customersService.create (customer.record.create): CUSTOMER role, customers row,
 *                  wallet; attached to the seed's own login identity (see accounts.ts)
 *   CUSTOMER       customerAddressesService.create, cartService.replaceCart / addItem (BR-22 hold
 *                  against the ONLINE allocation), ordersService.quote then checkout (wallet debit,
 *                  SALE stock_ledger rows, history, audit; fixed Idempotency-Key per order),
 *                  ordersService.cancelOwnOrder (BR-247, wallet refund), returnRequestsService
 *                  .createReturnRequest (BR-155)
 *   WH admins      topupService.processCashTopup (BR-18/BR-19, cap from system_config), delivery
 *                  partners, fulfilmentService.packOrder / dispatchOrder / verifyOtp (BR-20/BR-21),
 *                  returnRequestsService.inspect / approve / refundWallet (BR-61)
 *
 * Nothing here writes SQL except the login identities (accounts.ts) and reads. No balance, stock,
 * allocation or status column is written, and no append-only table is touched.
 *
 * One injection, and why: checkout generates the 4-digit handover OTP (BR-20) and stores only its
 * hash; no response, notification or table carries the plaintext, so nothing in the application
 * can ever hand it to the customer. To take orders through the REAL verify-otp service, the seed
 * builds its orders service with `createOrdersService({ repo })` (the factory's own seam) around the
 * production repo, and keeps the plaintext the repo is given in memory for the verify call. The
 * hash, the comparison and the transition are untouched.
 *
 * What the application cannot do, and therefore this stage does not fake:
 *   - No service sets an order to DISPATCHED, RETURNED or (for an online order) PENDING_PAYMENT.
 *   - The customer cancel and a wallet-refunded return put stock back (BR-249, RETURN_IN rows), but
 *     a return line inspected DAMAGED or SPOILED is not restocked (open owner decision), and the
 *     admin cancel neither restocks nor refunds money.
 *   - The customer cancel and the wallet refund also credit the order's checkout invoice
 *     (BR-252: a CREDIT_NOTE in the same transaction, keyed per cancel / per return), so every
 *     cancelled or refunded seeded order carries a credit note equal to its wallet refund.
 *   - Every timestamp is the moment the seed ran: placed_at, history and ledger rows use the
 *     database's now(); no service takes a clock.
 *
 * Re-running is safe: each step reads the state it would produce first and skips when it is there.
 */
import { isMoney, parseMoney, greaterThan, type Money } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import type { Executor } from '../../db/pool.js';
import { cartService } from '../../modules/cart/cart.service.js';
import { customerAddressesService } from '../../modules/customer-addresses/customer-addresses.service.js';
import { customersService } from '../../modules/customers/customers.service.js';
import { deliveryPartnersService } from '../../modules/delivery-partners/delivery-partners.service.js';
import { fulfilmentService } from '../../modules/orders/fulfilment.service.js';
import { ordersRepo, type OrdersRepo } from '../../modules/orders/orders.repo.js';
import type { CheckoutRequest, DeliverySlot, OrderStatus } from '../../modules/orders/orders.schema.js';
import { createOrdersService } from '../../modules/orders/orders.service.js';
import { returnRequestsService } from '../../modules/returnRequests/returnRequests.service.js';
import type { CashTopupCreateInput } from '../../modules/topup/topup.schema.js';
import { topupRepo } from '../../modules/topup/topup.repo.js';
import { topupService } from '../../modules/topup/topup.service.js';
import { ensureStaff, ensureUser } from './accounts.js';
import { addDays, loadActor, scopeFor, todayKolkata, type DemoSeedContext, type DemoStage } from './context.js';
import { demoId, demoIdempotencyKey } from './ids.js';
import { ensureVerifier } from './stageA.js';
import { STAGE_B_STAFF } from './stageB.data.js';
import {
  STAGE_C_ACTIVE_CART,
  STAGE_C_CUSTOMERS,
  STAGE_C_DELIVERY_PARTNERS,
  STAGE_C_ORDERS,
  type DemoCustomerSpec,
  type DemoOrderLine,
  type DemoOrderSpec,
  type DemoTopupSpec,
  type WarehouseCode,
} from './stageC.data.js';

const STAGE = 'C';
const key = (entity: string) => demoIdempotencyKey(STAGE, entity);

// ------------------------------------------------------------------ shared helpers (also used by the tests)

export function topupIdempotencyKey(spec: DemoTopupSpec): string {
  return key(`topup:${spec.key}`);
}

export function orderIdempotencyKey(spec: DemoOrderSpec): string {
  return key(`order:${spec.key}`);
}

/** The body a counter admin submits for this top-up; a replay must send exactly this. */
export function cashTopupInput(spec: DemoTopupSpec, warehouseId: string): CashTopupCreateInput {
  return {
    amount: parseMoney(spec.amount),
    warehouseId,
    fiscalCashTag: spec.fiscalCashTag,
    remarks: 'Cash received at the counter',
  };
}

export async function warehouseIdFor(db: Executor, code: WarehouseCode): Promise<string> {
  const res = await db.query<{ id: string }>(`SELECT id FROM warehouses WHERE code = $1`, [code]);
  const id = res.rows[0]?.id;
  if (id === undefined) throw new Error(`demo seed: no warehouse ${code}`);
  return id;
}

/** The stage-B admin who runs the counter and the dispatch bay at this warehouse. */
export async function warehouseAdmin(db: Executor, code: WarehouseCode): Promise<Actor> {
  const staffKey = code === 'WH-KOTA' ? 'kotagiri-wh-admin' : 'main-wh-admin';
  const staff = STAGE_B_STAFF.find((s) => s.key === staffKey)!;
  return ensureStaff(db, staff);
}

export function customerUserId(customerKey: string): string {
  return demoId(`user:${customerKey}`);
}

export async function stageCCustomerRefs(
  db: Executor,
): Promise<Array<{ key: string; userId: string; customerId: string }>> {
  const refs: Array<{ key: string; userId: string; customerId: string }> = [];
  for (const spec of STAGE_C_CUSTOMERS) {
    const userId = customerUserId(spec.key);
    const res = await db.query<{ id: string }>(
      `SELECT id FROM customers WHERE user_id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error(`demo seed: stage C has not run (${spec.key} has no customer)`);
    refs.push({ key: spec.key, userId, customerId: row.id });
  }
  return refs;
}

export interface SeededOrder {
  id: string;
  status: OrderStatus;
  warehouseId: string;
}

/**
 * The order the seed placed for this spec, found through the wallet debit its Idempotency-Key
 * produced (checkout names the debit `order_debit_<key>` and points it at the cart). This is the
 * same lookup checkout itself uses to answer a replay.
 */
export async function findSeededOrder(db: Executor, spec: DemoOrderSpec): Promise<SeededOrder | null> {
  const res = await db.query<SeededOrder>(
    `SELECT o.id, o.status::text AS status, o.warehouse_id AS "warehouseId"
       FROM wallet_transactions t JOIN orders o ON o.cart_id = t.ref_id
      WHERE t.idempotency_key = $1`,
    [`order_debit_${orderIdempotencyKey(spec)}`],
  );
  return res.rows[0] ?? null;
}

/** The checkout body an already placed order was made with (for replay checks). */
export async function checkoutInputForSeededOrder(db: Executor, orderId: string): Promise<CheckoutRequest> {
  const o = (
    await db.query<{
      warehouse_id: string;
      fulfilment_type: 'PICKUP' | 'DELIVERY';
      delivery_address_id: string | null;
      delivery_date: string | null;
      delivery_slot: DeliverySlot | null;
    }>(
      `SELECT warehouse_id, fulfilment_type::text AS fulfilment_type, delivery_address_id,
              delivery_date::text AS delivery_date, delivery_slot::text AS delivery_slot
         FROM orders WHERE id = $1`,
      [orderId],
    )
  ).rows[0]!;
  return {
    fulfillmentType: o.fulfilment_type,
    warehouseId: o.warehouse_id,
    paymentMethod: 'WALLET',
    ...(o.fulfilment_type === 'DELIVERY'
      ? {
          deliveryAddressId: o.delivery_address_id,
          ...(o.delivery_date !== null ? { deliveryDate: o.delivery_date } : {}),
          ...(o.delivery_slot !== null ? { deliverySlot: o.delivery_slot } : {}),
        }
      : {}),
  };
}

// ------------------------------------------------------------------ configuration read up front

interface StageCConfig {
  cashTopupCap: Money;
  cartLockHours: unknown;
  slotCutoffMinutes: unknown;
  deliveryFee: unknown;
  freeDeliveryThreshold: unknown;
}

async function readConfig(ctx: DemoSeedContext): Promise<StageCConfig> {
  const rows = await ctx.db.query<{ key: string; value: unknown }>(
    `SELECT key, value FROM system_config
      WHERE key IN ('cart_lock_hours', 'delivery_slot_cutoff_minutes',
                    'delivery_fee', 'free_delivery_threshold')`,
  );
  const byKey = new Map(rows.rows.map((r) => [r.key, r.value]));
  // The same read and the same check the cash top-up service makes (BR-19d: missing or malformed
  // fails closed), so the fixtures are held to the configured cap before anything is written.
  const cap = await topupRepo.getCashTopupCap(ctx.db);
  if (cap === null || !isMoney(cap)) {
    throw new Error(`demo seed: system_config.cash_topup_cap is missing or not money (${JSON.stringify(cap)})`);
  }
  return {
    cashTopupCap: parseMoney(cap),
    cartLockHours: byKey.get('cart_lock_hours'),
    slotCutoffMinutes: byKey.get('delivery_slot_cutoff_minutes'),
    deliveryFee: byKey.get('delivery_fee'),
    freeDeliveryThreshold: byKey.get('free_delivery_threshold'),
  };
}

// ------------------------------------------------------------------ customers, addresses, top-ups

async function ensureCustomer(ctx: DemoSeedContext, verifier: Actor, spec: DemoCustomerSpec): Promise<Actor> {
  const userId = customerUserId(spec.key);
  await ensureUser(ctx.db, {
    id: userId,
    mobile: spec.mobile,
    email: spec.email,
    fullName: spec.fullName,
    locale: 'en',
    userType: 'CUSTOMER',
  });
  const existing = await ctx.db.query(`SELECT 1 FROM customers WHERE user_id = $1 AND deleted_at IS NULL`, [userId]);
  if (existing.rowCount === 0) {
    // The mobile already belongs to the seed's login identity, so the service attaches the
    // CUSTOMER role to it (assertMayGrantRole, BR-135) instead of creating a second user.
    await customersService.create(scopeFor(verifier, 'customer.record.create'), {
      name: spec.fullName,
      mobile: spec.mobile,
      email: spec.email,
      customerType: spec.customerType,
      ...(spec.businessName !== undefined ? { businessName: spec.businessName } : {}),
      ...(spec.businessType !== undefined ? { businessType: spec.businessType } : {}),
      preferredWarehouseId: await warehouseIdFor(ctx.db, spec.preferredWarehouseCode),
    });
  }
  const actor = await loadActor(ctx.db, userId);
  if (actor.customerId === null || !actor.roles.some((r) => r.code === 'CUSTOMER')) {
    throw new Error(`demo seed: ${spec.key} is not a customer after create`);
  }

  const scope = scopeFor(actor, 'customer.address.manage_own');
  const have = new Set((await customerAddressesService.list(scope)).items.map((a) => a.line1));
  for (const address of spec.addresses) {
    if (have.has(address.line1)) continue;
    await customerAddressesService.create(scope, {
      label: address.label,
      line1: address.line1,
      ...(address.line2 !== null ? { line2: address.line2 } : {}),
      city: address.city,
      district: address.district,
      state: 'Tamil Nadu',
      pincode: address.pincode,
      lat: address.lat,
      lng: address.lng,
      ...(address.landmark !== null ? { landmark: address.landmark } : {}),
      contactPhone: spec.mobile,
      isDefault: address.isDefault,
    });
  }
  return actor;
}

async function ensureTopups(
  ctx: DemoSeedContext,
  cfg: StageCConfig,
  customer: Actor,
  spec: DemoCustomerSpec,
): Promise<void> {
  for (const topup of spec.topups) {
    if (greaterThan(parseMoney(topup.amount), cfg.cashTopupCap)) {
      throw new Error(`demo seed: top-up ${topup.key} (${topup.amount}) is above cash_topup_cap ${cfg.cashTopupCap}`);
    }
    const done = await ctx.db.query(`SELECT 1 FROM topups WHERE fiscal_cash_tag = $1`, [topup.fiscalCashTag]);
    if ((done.rowCount ?? 0) > 0) continue;
    const admin = await warehouseAdmin(ctx.db, topup.warehouseCode);
    // The route gates on both codes (BR-18e); the process scope is the one the service receives.
    scopeFor(admin, 'wallet.cash_topup.fiscal_tag');
    await topupService.processCashTopup(
      admin,
      scopeFor(admin, 'wallet.cash_topup.process'),
      customer.customerId!,
      cashTopupInput(topup, await warehouseIdFor(ctx.db, topup.warehouseCode)),
      topupIdempotencyKey(topup),
    );
  }
}

interface PartnerRef {
  id: string;
  vehicleRef: string;
}

async function ensureDeliveryPartners(ctx: DemoSeedContext): Promise<Map<WarehouseCode, PartnerRef>> {
  const out = new Map<WarehouseCode, PartnerRef>();
  for (const partner of STAGE_C_DELIVERY_PARTNERS) {
    const found = await ctx.db.query<{ id: string }>(
      `SELECT id FROM delivery_partners WHERE phone = $1 AND deleted_at IS NULL`,
      [partner.phone],
    );
    let id = found.rows[0]?.id;
    if (id === undefined) {
      const admin = await warehouseAdmin(ctx.db, partner.warehouseCode);
      scopeFor(admin, 'delivery.partner.manage');
      id = (await deliveryPartnersService.create(admin, { name: partner.name, phone: partner.phone, vehicleRef: partner.vehicleRef })).id;
    }
    out.set(partner.warehouseCode, { id, vehicleRef: partner.vehicleRef });
  }
  return out;
}

// ------------------------------------------------------------------ orders

/** Handover OTPs of orders placed in THIS run, keyed by order id (see the header comment). */
const handoverOtps = new Map<string, string>();

let capturedOtp: string | null = null;
const otpCapturingRepo: OrdersRepo = {
  ...ordersRepo,
  async createOrder(db, params) {
    capturedOtp = params.deliveryOtpPlaintext;
    return ordersRepo.createOrder(db, params);
  },
};
const seedOrdersService = createOrdersService({ repo: otpCapturingRepo });

interface OrderContext {
  customer: Actor;
  addressIdByLabel: Map<string, string>;
  cropIdBySlug: Map<string, string>;
  partnerByWarehouse: Map<WarehouseCode, PartnerRef>;
  deliveryDate: string;
}

function cartItems(lines: readonly DemoOrderLine[], cropIdBySlug: Map<string, string>, warehouseId: string) {
  return lines.map((line) => {
    const productId = cropIdBySlug.get(line.cropSlug);
    if (productId === undefined) throw new Error(`demo seed: no crop "${line.cropSlug}"`);
    return { productId, grade: line.grade, qtyKg: line.qtyKg, warehouseId };
  });
}

async function placeOrder(ctx: DemoSeedContext, oc: OrderContext, spec: DemoOrderSpec): Promise<SeededOrder> {
  const existing = await findSeededOrder(ctx.db, spec);
  if (existing !== null) return existing;

  const warehouseId = await warehouseIdFor(ctx.db, spec.warehouseCode);
  // replaceCart (not addItem) so a run that died between cart and checkout does not double the hold.
  await cartService.replaceCart(oc.customer, scopeFor(oc.customer, 'cart.manage_own'), {
    warehouseId,
    items: cartItems(spec.lines, oc.cropIdBySlug, warehouseId),
  });

  let input: CheckoutRequest = { fulfillmentType: spec.fulfilment, warehouseId, paymentMethod: 'WALLET' };
  if (spec.fulfilment === 'DELIVERY') {
    const addressId = spec.addressLabel === undefined ? undefined : oc.addressIdByLabel.get(spec.addressLabel);
    if (addressId === undefined || spec.slot === undefined) {
      throw new Error(`demo seed: delivery order ${spec.key} needs an address of the customer and a slot`);
    }
    input = { ...input, deliveryAddressId: addressId, deliveryDate: oc.deliveryDate, deliverySlot: spec.slot };
  }

  const placeScope = scopeFor(oc.customer, 'order.place');
  // BR-200: the quote is what checkout will charge; it also says whether the wallet covers it.
  const quote = await seedOrdersService.quote(oc.customer, placeScope, input);
  if (!quote.walletSufficient) {
    throw new Error(`demo seed: ${spec.key} costs ${quote.totalAmount} but the wallet holds ${quote.walletBalance}`);
  }
  capturedOtp = null;
  const order = await seedOrdersService.checkout(oc.customer, placeScope, input, orderIdempotencyKey(spec));
  if (order.totalAmount !== quote.totalAmount) {
    throw new Error(`demo seed: ${spec.key} quoted ${quote.totalAmount} but checkout charged ${order.totalAmount}`);
  }
  if (capturedOtp !== null) handoverOtps.set(order.id, capturedOtp);
  return { id: order.id, status: order.status, warehouseId };
}

const AFTER_PACKED: ReadonlySet<OrderStatus> = new Set(['PACKED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP']);
const AFTER_DISPATCH: ReadonlySet<OrderStatus> = new Set(['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP']);

async function currentStatus(db: Executor, orderId: string): Promise<OrderStatus> {
  return (await db.query<{ status: OrderStatus }>(`SELECT status::text AS status FROM orders WHERE id = $1`, [orderId]))
    .rows[0]!.status;
}

/** Moves the order forward one real service call at a time until it reaches the spec's target. */
async function advanceOrder(ctx: DemoSeedContext, oc: OrderContext, spec: DemoOrderSpec, orderId: string): Promise<void> {
  const admin = await warehouseAdmin(ctx.db, spec.warehouseCode);
  const target = spec.target;

  if (target === 'CANCELLED') {
    if ((await currentStatus(ctx.db, orderId)) === 'CONFIRMED') {
      await seedOrdersService.cancelOwnOrder(
        oc.customer,
        scopeFor(oc.customer, 'order.cancel_own'),
        orderId,
        spec.cancelReason ?? 'Cancelled by customer',
      );
    }
    return;
  }

  if (AFTER_PACKED.has(target) && (await currentStatus(ctx.db, orderId)) === 'CONFIRMED') {
    await fulfilmentService.packOrder(admin, scopeFor(admin, 'order.mark_packed'), orderId, {}, key(`pack:${spec.key}`));
  }
  if (AFTER_DISPATCH.has(target) && (await currentStatus(ctx.db, orderId)) === 'PACKED') {
    const partner = oc.partnerByWarehouse.get(spec.warehouseCode)!;
    const body = spec.fulfilment === 'DELIVERY' ? { deliveryPartnerId: partner.id, vehicleNumber: partner.vehicleRef } : {};
    await fulfilmentService.dispatchOrder(admin, scopeFor(admin, 'order.dispatch'), orderId, body, key(`dispatch:${spec.key}`));
  }
  if (target === 'DELIVERED' || target === 'PICKED_UP') {
    const status = await currentStatus(ctx.db, orderId);
    if (status === 'READY_FOR_PICKUP' || status === 'OUT_FOR_DELIVERY') {
      const otp = handoverOtps.get(orderId);
      if (otp === undefined) {
        throw new Error(
          `demo seed: order ${spec.key} is ${status} but its handover OTP was generated in an earlier run and is ` +
            'not recoverable (only its hash is stored); re-seed from an empty database to complete it.',
        );
      }
      await fulfilmentService.verifyOtp(admin, scopeFor(admin, 'order.pickup_otp.verify'), orderId, { otp }, key(`handover:${spec.key}`));
    }
  }
  const reached = await currentStatus(ctx.db, orderId);
  if (reached !== target) throw new Error(`demo seed: order ${spec.key} is ${reached}, expected ${target}`);
}

async function ensureReturn(ctx: DemoSeedContext, oc: OrderContext, spec: DemoOrderSpec, orderId: string): Promise<void> {
  const ret = spec.return;
  if (ret === undefined) return;
  const item = (
    await ctx.db.query<{ id: string }>(
      `SELECT oi.id FROM order_items oi JOIN crop_master cm ON cm.id = oi.crop_id
        WHERE oi.order_id = $1 AND cm.slug = $2 AND oi.grade = $3::produce_grade`,
      [orderId, ret.cropSlug, ret.grade],
    )
  ).rows[0];
  if (item === undefined) throw new Error(`demo seed: order ${spec.key} has no ${ret.cropSlug} ${ret.grade} line`);

  const find = async () =>
    (
      await ctx.db.query<{ id: string; status: string }>(
        `SELECT id, status::text AS status FROM return_requests WHERE order_id = $1 ORDER BY created_at LIMIT 1`,
        [orderId],
      )
    ).rows[0];

  let row = await find();
  if (row === undefined) {
    await returnRequestsService.createReturnRequest(oc.customer, scopeFor(oc.customer, 'rma.request.create_own'), orderId, {
      reason: ret.reason,
      note: ret.note,
      items: [{ orderItemId: item.id, qty: ret.qtyKg }],
    });
    row = (await find())!;
  }
  if (ret.outcome === 'PENDING') return;

  const admin = await warehouseAdmin(ctx.db, spec.warehouseCode);
  if (row.status === 'PENDING') {
    const inspection = ret.inspection;
    if (inspection === undefined) throw new Error(`demo seed: refunded return on ${spec.key} needs an inspection`);
    await returnRequestsService.inspect(admin, scopeFor(admin, 'inventory.quality_check.perform'), row.id, {
      items: [
        {
          orderItemId: item.id,
          condition: inspection.condition,
          acceptedQty: inspection.acceptedQty,
          damagedQty: inspection.damagedQty,
        },
      ],
      inspectionNotes: inspection.notes,
    });
    row = (await find())!;
  }
  if (row.status === 'INSPECTED') {
    await returnRequestsService.approve(admin, scopeFor(admin, 'rma.refund.approve'), row.id);
    row = (await find())!;
  }
  if (row.status === 'APPROVED') {
    await returnRequestsService.refundWallet(admin, scopeFor(admin, 'rma.refund.wallet_process'), row.id, key(`refund:${spec.key}`));
  }
}

async function ensureActiveCart(ctx: DemoSeedContext, customer: Actor, cropIdBySlug: Map<string, string>): Promise<void> {
  const held = await ctx.db.query(
    `SELECT 1 FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
      WHERE c.customer_id = $1 AND ci.status <> 'CONVERTED'`,
    [customer.customerId],
  );
  if ((held.rowCount ?? 0) > 0) return;
  const warehouseId = await warehouseIdFor(ctx.db, STAGE_C_ACTIVE_CART.warehouseCode);
  const scope = scopeFor(customer, 'cart.manage_own');
  // One line at a time, the way the app adds to a cart (each add is its own BR-22 hold).
  for (const item of cartItems(STAGE_C_ACTIVE_CART.lines, cropIdBySlug, warehouseId)) {
    await cartService.addItem(customer, scope, item);
  }
}

// ------------------------------------------------------------------ the stage

export const stageC: DemoStage = {
  key: STAGE,
  title: 'Customers, wallets, orders, fulfilment and returns',
  async run(ctx) {
    const cfg = await readConfig(ctx);
    ctx.log(
      `  system_config: cash_topup_cap=${cfg.cashTopupCap}, cart_lock_hours=${JSON.stringify(cfg.cartLockHours)}, ` +
        `delivery_slot_cutoff_minutes=${JSON.stringify(cfg.slotCutoffMinutes)}, delivery_fee=${JSON.stringify(cfg.deliveryFee)}, ` +
        `free_delivery_threshold=${JSON.stringify(cfg.freeDeliveryThreshold)}`,
    );
    const verifier = await ensureVerifier(ctx);

    const customers = new Map<string, Actor>();
    for (const spec of STAGE_C_CUSTOMERS) {
      const actor = await ensureCustomer(ctx, verifier, spec);
      await ensureTopups(ctx, cfg, actor, spec);
      customers.set(spec.key, actor);
    }
    ctx.log(`  ${STAGE_C_CUSTOMERS.length} customers with addresses and cash top-ups`);

    const partnerByWarehouse = await ensureDeliveryPartners(ctx);
    const crops = await ctx.db.query<{ id: string; slug: string }>(`SELECT id, slug FROM crop_master WHERE deleted_at IS NULL`);
    const cropIdBySlug = new Map(crops.rows.map((r) => [r.slug, r.id]));
    // Tomorrow (Asia/Kolkata): every slot's cut-off (start minus delivery_slot_cutoff_minutes) is
    // still ahead whatever hour the seed runs.
    const deliveryDate = addDays(todayKolkata(), 1);

    for (const spec of STAGE_C_ORDERS) {
      const customer = customers.get(spec.customerKey);
      if (customer === undefined) throw new Error(`demo seed: order ${spec.key} names unknown customer ${spec.customerKey}`);
      const addresses = (await customerAddressesService.list(scopeFor(customer, 'customer.address.manage_own'))).items;
      const oc: OrderContext = {
        customer,
        addressIdByLabel: new Map(addresses.map((a) => [a.label, a.id])),
        cropIdBySlug,
        partnerByWarehouse,
        deliveryDate,
      };
      const order = await placeOrder(ctx, oc, spec);
      await advanceOrder(ctx, oc, spec, order.id);
      await ensureReturn(ctx, oc, spec, order.id);
    }
    ctx.log(`  ${STAGE_C_ORDERS.length} orders placed and advanced`);

    await ensureActiveCart(ctx, customers.get(STAGE_C_ACTIVE_CART.customerKey)!, cropIdBySlug);
    ctx.log('  one active cart left un-checked-out');
  },
};
