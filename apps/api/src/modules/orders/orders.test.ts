import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { deleteTestWarehouseAndFixtures } from '../../test/committedFixtureCleanup.js';
import {
  aScope,
  databaseReady,
  describeIfDatabase,
  newId,
  setHomeDeliveryForTests,
} from '../../test/factories.js';
import { createOrdersService } from './orders.service.js';

describe('OrdersService Unit Tests', () => {
  it('rejects order placement for non-customer actor (403)', async () => {
    const service = createOrdersService();
    const actor = {
      userId: newId(),
      roles: [{ code: 'SUPER_ADMIN' as const }],
      farmerId: null,
      customerId: null,
    };

    await expect(
      service.checkout(actor, aScope(), {
        fulfillmentType: 'PICKUP',
        warehouseId: newId(),
        paymentMethod: 'WALLET',
      }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
  });

  // Was "BR-15: rejects CASH payment method with 501 Not Implemented" (Track 1, wallet only). The
  // owner decision of 2026-12-15 (all payment methods wanted) keeps CASH refused but as a domain
  // error the app can branch on: 422 PAYMENT_METHOD_DISABLED (BR-318), not a 501.
  it('BR-318: rejects CASH payment method with 422 PAYMENT_METHOD_DISABLED', async () => {
    const service = createOrdersService();
    const actor = {
      userId: newId(),
      roles: [{ code: 'CUSTOMER' as const }],
      farmerId: null,
      customerId: newId(),
    };

    await expect(
      service.checkout(actor, aScope(), {
        fulfillmentType: 'PICKUP',
        warehouseId: newId(),
        paymentMethod: 'CASH',
      }),
    ).rejects.toMatchObject({
      code: 'PAYMENT_METHOD_DISABLED',
      status: 422,
    });
  });
});

describeIfDatabase('Orders Integration Tests (BR-17, BR-21, BR-15, BR-22)', () => {
  let ready = false;
  const app = createApp();

  let customerUserId1: string;
  let customerId1: string;
  let customerToken1: string;

  let customerUserId2: string;
  let customerId2: string;
  let customerToken2: string;

  let adminUserId: string;
  let adminToken: string;

  let warehouseId: string;
  let cropId: string;
  let batchId: string;
  let allocationId: string;
  let addressId: string;
  // BR-16 / BR-251: the farm identity the invoice must never show, hoisted for the invoice tests.
  let farmerUserId: string;
  let farmerId: string;
  let rand: number;

  beforeAll(async () => {
    ready = await databaseReady('orders');
    if (!ready) return;

    customerUserId1 = newId();
    customerId1 = newId();
    customerUserId2 = newId();
    customerId2 = newId();
    adminUserId = newId();
    warehouseId = newId();
    addressId = newId();
    farmerUserId = newId();
    farmerId = newId();

    rand = Math.floor(100000 + Math.random() * 900000);
    const m1 = `+919811${rand}`;
    const m2 = `+919822${rand}`;
    const m3 = `+919833${rand}`;
    const m4 = `+919844${rand}`;

    // 1. Seed warehouse, users, customers, farmer
    await pool.query(`
      INSERT INTO warehouses (id, code, name, type, address, city, pincode)
      VALUES ('${warehouseId}', 'WH-ORD-${rand}', 'Ooty Order WH', 'MAIN', '12 Commercial Rd', 'Ooty', '643001');

      INSERT INTO users (id, mobile, full_name, user_type, status)
      VALUES
        ('${customerUserId1}', '${m1}', 'Customer Order One', 'CUSTOMER', 'ACTIVE'),
        ('${customerUserId2}', '${m2}', 'Customer Order Two', 'CUSTOMER', 'ACTIVE'),
        ('${adminUserId}', '${m3}', 'Admin Order User', 'ADMIN', 'ACTIVE'),
        ('${farmerUserId}', '${m4}', 'Farmer Order User', 'FARMER', 'ACTIVE');

      INSERT INTO customers (id, user_id, customer_code)
      VALUES
        ('${customerId1}', '${customerUserId1}', 'CUST-ORD1-${rand}'),
        ('${customerId2}', '${customerUserId2}', 'CUST-ORD2-${rand}');

      INSERT INTO customer_addresses (id, customer_id, label, line1, city, pincode, is_default)
      VALUES ('${addressId}', '${customerId2}', 'HOME', '10 Fernhill Road', 'Ooty', '643004', true);

      INSERT INTO farmers (id, user_id, tohfa_farmer_id, application_status)
      VALUES ('${farmerId}', '${farmerUserId}', 'FARM-ORD-${rand}', 'APPROVED');
    `);

    // 2. Create customer wallets: customer 1 gets Rs 200, customer 2 gets Rs 1000
    const w1 = newId();
    const w2 = newId();
    await pool.query(`
      INSERT INTO wallets (id, owner_type, customer_id, balance, currency, status)
      VALUES
        ('${w1}', 'CUSTOMER', '${customerId1}', 0, 'INR', 'ACTIVE'),
        ('${w2}', 'CUSTOMER', '${customerId2}', 0, 'INR', 'ACTIVE');

      INSERT INTO wallet_transactions (
        wallet_id, idempotency_key, direction, type, amount, balance_after,
        ref_type, ref_id, remarks
      )
      VALUES
        ('${w1}', 'seed-${w1}', 'CREDIT', 'TOPUP_DIGITAL', 200.00, 200.00, 'TOPUP', gen_random_uuid(), 'Seed 200'),
        ('${w2}', 'seed-${w2}', 'CREDIT', 'TOPUP_DIGITAL', 1000.00, 1000.00, 'TOPUP', gen_random_uuid(), 'Seed 1000');
    `);

    // 3. Create crop, retail price, batch, and online allocation
    const catRes = await pool.query<{ id: string }>(`SELECT id FROM categories LIMIT 1`);
    cropId = newId();
    await pool.query(
      `INSERT INTO crop_master (id, category_id, slug, name) VALUES ($1, $2, $3, $4)`,
      [cropId, catRes.rows[0]!.id, `crop-order-${rand}`, `Order Potato ${rand}`],
    );

    await pool.query(
      `INSERT INTO retail_prices (crop_id, grade, price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 100.00, CURRENT_DATE - interval '1 day', $2)
       ON CONFLICT (crop_id, grade, effective_from)
       DO UPDATE SET price = 100.00`,
      [cropId, adminUserId],
    );

    batchId = newId();
    allocationId = newId();

    await pool.query(
      `INSERT INTO inventory_batches (
         id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received, qty_available, status
       )
       VALUES ($1, $2, $3, $4, 'GRADE_1', $5, 200.000, 200.000, 'ACTIVE')`,
      [batchId, `BATCH-ORD-${rand}`, warehouseId, cropId, farmerId],
    );

    await pool.query(
      `INSERT INTO allocations (
         id, batch_id, warehouse_id, channel, allocated_qty, consumed_qty, reserved_qty
       )
       VALUES ($1, $2, $3, 'ONLINE', 100.000, 0, 0)`,
      [allocationId, batchId, warehouseId],
    );

    customerToken1 = signAccessToken({
      sub: customerUserId1,
      roles: [{ code: 'CUSTOMER' }],
      farmerId: null,
      customerId: customerId1,
    });

    customerToken2 = signAccessToken({
      sub: customerUserId2,
      roles: [{ code: 'CUSTOMER' }],
      farmerId: null,
      customerId: customerId2,
    });

    adminToken = signAccessToken({
      sub: adminUserId,
      roles: [{ code: 'SUPER_ADMIN' }],
      farmerId: null,
      customerId: null,
    });
  });

  it('BR-17a: Wallet balance Rs 200 / Cart Rs 500 returns 402 WALLET_INSUFFICIENT with exact shortfall and creates no order row', async () => {
    if (!ready) return;

    // 1. Add 5 kg (@ Rs 100 = Rs 500) to Customer 1's cart
    const addRes = await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken1}`)
      .send({
        productId: cropId,
        grade: 'GRADE_1',
        qtyKg: '5.000',
        warehouseId,
      });

    expect(addRes.status).toBe(201);
    expect(addRes.body.subtotal).toBe('500.00');

    // 2. Customer 1 attempts checkout with wallet holding Rs 200
    const checkoutRes = await request(app)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${customerToken1}`)
      .set('idempotency-key', `chk-insufficient-${newId()}`)
      .send({
        fulfillmentType: 'PICKUP',
        warehouseId,
        paymentMethod: 'WALLET',
      });

    expect(checkoutRes.status).toBe(402);
    expect(checkoutRes.body.code).toBe('WALLET_INSUFFICIENT');
    expect(checkoutRes.body.meta?.shortfall).toBe('300.00'); // 500 - 200 = 300
    expect(checkoutRes.body).toMatchObject({ shortfall: '300.00', balance: '200.00', required: '500.00' }); // BR-192

    // 3. Assert NO order row exists for customer 1
    const orderCountRes = await pool.query<{ count: string }>(
      `SELECT count(*)::text FROM orders WHERE customer_id = $1`,
      [customerId1],
    );
    expect(Number(orderCountRes.rows[0]!.count)).toBe(0);

    // 4. Wallet balance remains Rs 200.00
    const walletRes = await pool.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE customer_id = $1`,
      [customerId1],
    );
    expect(Number(walletRes.rows[0]!.balance)).toBe(200.0);

    // 5. Cart and stock reservation remain intact for top-up
    const cartRes = await pool.query<{ status: string }>(
      `SELECT status FROM carts WHERE customer_id = $1`,
      [customerId1],
    );
    expect(cartRes.rows[0]!.status).toBe('LOCKED');
  });

  it('BR-17b: Successful checkout creates exactly one order and one ORDER_DEBIT ledger row; replay is idempotent', async () => {
    if (!ready) return;

    // 1. Add 4 kg (@ Rs 100 = Rs 400) to Customer 2's cart (Wallet holds Rs 1000)
    await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken2}`)
      .send({
        productId: cropId,
        grade: 'GRADE_1',
        qtyKg: '4.000',
        warehouseId,
      });

    const allocBefore = await pool.query<{ reserved_qty: string; consumed_qty: string }>(
      `SELECT reserved_qty::text, consumed_qty::text FROM allocations WHERE id = $1`,
      [allocationId],
    );
    const reservedBefore = Number(allocBefore.rows[0]!.reserved_qty); // 5 (cust1) + 4 (cust2) = 9
    const consumedBefore = Number(allocBefore.rows[0]!.consumed_qty); // 0

    const idempotencyKey = `chk-success-${newId()}`;

    // 2. Checkout
    const checkoutRes = await request(app)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${customerToken2}`)
      .set('idempotency-key', idempotencyKey)
      .send({
        fulfillmentType: 'PICKUP',
        warehouseId,
        paymentMethod: 'WALLET',
      });

    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body).toMatchObject({
      orderNumber: expect.stringMatching(/^TOH-\d{4}-\d{6}$/),
      status: 'CONFIRMED',
      channel: 'ONLINE',
      fulfillmentType: 'PICKUP',
      warehouseId,
      paymentStatus: 'PAID',
      subtotal: '400.00',
      totalAmount: '400.00',
    });
    expect(checkoutRes.body.items).toHaveLength(1);
    expect(checkoutRes.body.items[0]).toMatchObject({
      productId: cropId,
      grade: 'GRADE_1',
      qtyKg: '4.000',
      unitPrice: '100.00',
      lineTotal: '400.00',
    });

    const orderId = checkoutRes.body.id;

    // 3. Wallet balance is now Rs 600 (1000 - 400)
    const walletRes = await pool.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE customer_id = $1`,
      [customerId2],
    );
    expect(Number(walletRes.rows[0]!.balance)).toBe(600.0);

    // 4. Exactly one ORDER_DEBIT ledger transaction row exists
    const txRes = await pool.query<{ count: string }>(
      `SELECT count(*)::text FROM wallet_transactions wt
         JOIN wallets w ON w.id = wt.wallet_id
        WHERE w.customer_id = $1
          AND wt.type = 'ORDER_DEBIT' AND wt.direction = 'DEBIT' AND wt.amount = 400.00`,
      [customerId2],
    );
    expect(Number(txRes.rows[0]!.count)).toBe(1);

    // 5. Allocation: reserved_qty decremented by 4 kg, consumed_qty incremented by 4 kg
    const allocAfter = await pool.query<{ reserved_qty: string; consumed_qty: string }>(
      `SELECT reserved_qty::text, consumed_qty::text FROM allocations WHERE id = $1`,
      [allocationId],
    );
    expect(Number(allocAfter.rows[0]!.reserved_qty)).toBe(reservedBefore - 4);
    expect(Number(allocAfter.rows[0]!.consumed_qty)).toBe(consumedBefore + 4);

    // 6. Stock ledger has a SALE entry
    const stockLedgerRes = await pool.query<{ movement_type: string; qty_delta: string }>(
      `SELECT movement_type, qty_delta::text FROM stock_ledger
        WHERE ref_type = 'ORDER' AND ref_id = $1`,
      [orderId],
    );
    expect(stockLedgerRes.rows).toHaveLength(1);
    expect(stockLedgerRes.rows[0]!.movement_type).toBe('SALE');
    expect(Number(stockLedgerRes.rows[0]!.qty_delta)).toBe(-4);

    // 7. Order status history row exists
    const historyRes = await pool.query<{ to_status: string }>(
      `SELECT to_status FROM order_status_history WHERE order_id = $1`,
      [orderId],
    );
    expect(historyRes.rows[0]!.to_status).toBe('CONFIRMED');

    // 8. Replay with exact same idempotency-key -> returns identical order and NO duplicate rows
    const replayRes = await request(app)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${customerToken2}`)
      .set('idempotency-key', idempotencyKey)
      .send({
        fulfillmentType: 'PICKUP',
        warehouseId,
        paymentMethod: 'WALLET',
      });

    expect(replayRes.status).toBe(201);
    expect(replayRes.body.id).toBe(orderId);

    // Wallet balance still 600
    const walletReplay = await pool.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE customer_id = $1`,
      [customerId2],
    );
    expect(Number(walletReplay.rows[0]!.balance)).toBe(600.0);

    // Still only 1 transaction
    const txReplay = await pool.query<{ count: string }>(
      `SELECT count(*)::text FROM wallet_transactions wt
         JOIN wallets w ON w.id = wt.wallet_id
        WHERE w.customer_id = $1
          AND wt.type = 'ORDER_DEBIT' AND wt.direction = 'DEBIT' AND wt.amount = 400.00`,
      [customerId2],
    );
    expect(Number(txReplay.rows[0]!.count)).toBe(1);
  });

  it('Fault-injection test: mid-transaction failure rolls back wallet debit, stock consumption, and order creation', async () => {
    if (!ready) return;

    // 1. Add 2 kg (@ Rs 100 = Rs 200) to Customer 2's cart (Wallet holds Rs 600)
    await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken2}`)
      .send({
        productId: cropId,
        grade: 'GRADE_1',
        qtyKg: '2.000',
        warehouseId,
      });

    const walletBefore = await pool.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE customer_id = $1`,
      [customerId2],
    );
    const balanceBefore = Number(walletBefore.rows[0]!.balance);

    const allocBefore = await pool.query<{ reserved_qty: string; consumed_qty: string }>(
      `SELECT reserved_qty::text, consumed_qty::text FROM allocations WHERE id = $1`,
      [allocationId],
    );
    const reservedBefore = Number(allocBefore.rows[0]!.reserved_qty);
    const consumedBefore = Number(allocBefore.rows[0]!.consumed_qty);

    const ledgerBefore = await pool.query<{ count: string }>(
      `SELECT count(*)::text FROM stock_ledger WHERE remarks = 'Customer order checkout' AND qty_delta = -2.000`,
    );
    const ledgerCountBefore = Number(ledgerBefore.rows[0]!.count);

    // Create a mock repo that fails during createOrder (after wallet debit)
    const { ordersRepo: realRepo } = await import('./orders.repo.js');
    const { createOrdersService } = await import('./orders.service.js');

    const failingRepo = {
      ...realRepo,
      async createOrder(): Promise<never> {
        throw new Error('FAULT_INJECTION_MID_TRANSACTION_FAILURE');
      },
    };

    const service = createOrdersService({ repo: failingRepo as typeof realRepo });
    const actor = {
      userId: customerUserId2,
      roles: [{ code: 'CUSTOMER' as const }],
      farmerId: null,
      customerId: customerId2,
    };

    await expect(
      service.checkout(actor, aScope(), {
        fulfillmentType: 'PICKUP',
        warehouseId,
        paymentMethod: 'WALLET',
      }, `chk-fault-${newId()}`),
    ).rejects.toThrow('FAULT_INJECTION_MID_TRANSACTION_FAILURE');

    // Assert: wallet balance is unchanged
    const walletAfter = await pool.query<{ balance: string }>(
      `SELECT balance::text FROM wallets WHERE customer_id = $1`,
      [customerId2],
    );
    expect(Number(walletAfter.rows[0]!.balance)).toBe(balanceBefore);

    // Assert: allocations reserved_qty and consumed_qty are unchanged
    const allocAfter = await pool.query<{ reserved_qty: string; consumed_qty: string }>(
      `SELECT reserved_qty::text, consumed_qty::text FROM allocations WHERE id = $1`,
      [allocationId],
    );
    expect(Number(allocAfter.rows[0]!.reserved_qty)).toBe(reservedBefore);
    expect(Number(allocAfter.rows[0]!.consumed_qty)).toBe(consumedBefore);

    // Assert: no stock ledger row added for this attempt
    const ledgerAfter = await pool.query<{ count: string }>(
      `SELECT count(*)::text FROM stock_ledger WHERE remarks = 'Customer order checkout' AND qty_delta = -2.000`,
    );
    expect(Number(ledgerAfter.rows[0]!.count)).toBe(ledgerCountBefore);
  });

  it('BR-21a: Home delivery enforces address, date, slot capacity, and dynamic fee calculation', async () => {
    if (!ready) return;
    await setHomeDeliveryForTests(true);

    // Ensure delivery slot exists with capacity 1
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0]!;
    await pool.query(
      `INSERT INTO delivery_slots (warehouse_id, slot_date, slot, capacity_orders, booked_orders)
       VALUES ($1, $2, 'MORNING_8_12', 1, 0)
       ON CONFLICT (warehouse_id, slot_date, slot)
       DO UPDATE SET capacity_orders = 1, booked_orders = 0`,
      [warehouseId, tomorrow],
    );

    // Customer 2's cart has 2 kg (Rs 200). Subtotal Rs 200 < Free Delivery Threshold Rs 500 -> Delivery fee Rs 40 added
    const deliveryCheckoutRes = await request(app)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${customerToken2}`)
      .set('idempotency-key', `chk-delivery-${newId()}`)
      .send({
        fulfillmentType: 'HOME_DELIVERY',
        warehouseId,
        deliveryAddressId: addressId,
        deliveryDate: tomorrow,
        deliverySlot: 'MORNING_8_12',
        paymentMethod: 'WALLET',
      });

    expect(deliveryCheckoutRes.status).toBe(201);
    expect(deliveryCheckoutRes.body).toMatchObject({
      fulfillmentType: 'DELIVERY',
      subtotal: '200.00',
      deliveryFee: '40.00',
      totalAmount: '240.00',
      deliverySlot: 'MORNING_8_12',
      deliveryDate: tomorrow,
    });

    // Slot booked_orders is now 1 (capacity reached)
    const slotRes = await pool.query<{ booked_orders: number }>(
      `SELECT booked_orders FROM delivery_slots WHERE warehouse_id = $1 AND slot_date = $2 AND slot = 'MORNING_8_12'`,
      [warehouseId, tomorrow],
    );
    expect(slotRes.rows[0]!.booked_orders).toBe(1);
  });

  it('GET /v1/orders/:id returns order detail for owner and 404 for another customer (BR-36)', async () => {
    if (!ready) return;

    // List customer 2 orders to get an ID
    const listRes = await request(app)
      .get('/v1/orders')
      .set('Authorization', `Bearer ${customerToken2}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.items.length).toBeGreaterThan(0);
    const orderId = listRes.body.items[0]!.id;

    // Customer 2 fetches own order
    const getRes = await request(app)
      .get(`/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken2}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.id).toBe(orderId);
    expect(getRes.body.items.length).toBeGreaterThan(0);
    // BR-182: display extras; the handover OTP is never part of a read (BR-20).
    expect(getRes.body.paymentMethodLabel).toBe('Wallet');
    if (getRes.body.fulfillmentType === 'PICKUP') expect(getRes.body.pickupCode).toMatch(/^PICKUP-\d{4}$/);
    else expect(getRes.body.pickupCode).toBeNull();
    expect(JSON.stringify(getRes.body)).not.toMatch(/otp/i);

    // Customer 1 tries to fetch Customer 2's order -> 404 (BR-36 customer isolation)
    const forbiddenRes = await request(app)
      .get(`/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${customerToken1}`);

    expect(forbiddenRes.status).toBe(404);
  });

  it('SUPER_ADMIN is forbidden from placing orders (403)', async () => {
    if (!ready) return;

    const res = await request(app)
      .post('/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fulfillmentType: 'PICKUP',
        warehouseId,
        paymentMethod: 'WALLET',
      });

    expect(res.status).toBe(403);
  });

  it('BR-251: online checkout issues exactly one SALE_RETAIL invoice (R series) in the same transaction; its total is the order total and a replay issues no second invoice', async () => {
    if (!ready) return;
    await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${customerToken2}`)
      .send({ productId: cropId, grade: 'GRADE_1', qtyKg: '1.000', warehouseId });
    const key = `chk-invoice-${newId()}`;
    const body = { fulfillmentType: 'PICKUP', warehouseId, paymentMethod: 'WALLET' };
    const placed = await request(app).post('/v1/orders').set('Authorization', `Bearer ${customerToken2}`).set('idempotency-key', key).send(body);
    expect(placed.status).toBe(201);
    const replay = await request(app).post('/v1/orders').set('Authorization', `Bearer ${customerToken2}`).set('idempotency-key', key).send(body);
    expect(replay.body.id).toBe(placed.body.id);

    const invoices = await pool.query<{
      id: string; invoice_number: string; invoice_type: string; status: string; total_amount: string;
      customer_id: string; farmer_id: string | null; payment_wallet_txn_id: string | null; idempotency_key: string;
    }>(
      `SELECT id, invoice_number, invoice_type::text AS invoice_type, status, total_amount::text AS total_amount,
              customer_id, farmer_id, payment_wallet_txn_id, idempotency_key
         FROM invoices WHERE order_id = $1`,
      [placed.body.id],
    );
    expect(invoices.rows).toHaveLength(1);
    const inv = invoices.rows[0]!;
    expect(inv).toMatchObject({
      invoice_type: 'SALE_RETAIL',
      status: 'ISSUED',
      total_amount: placed.body.totalAmount,
      customer_id: customerId2,
      farmer_id: null,
      idempotency_key: `order-invoice:${placed.body.id}`,
    });
    expect(inv.invoice_number).toMatch(/^TOH\/\d{4}-\d{2}\/R\/\d{6,}$/);
    // Payment reference: the wallet debit this checkout wrote.
    const debit = await pool.query<{ id: string }>(`SELECT id FROM wallet_transactions WHERE idempotency_key = $1`, [`order_debit_${key}`]);
    expect(inv.payment_wallet_txn_id).toBe(debit.rows[0]!.id);
    const lines = await pool.query<{ description: string; qty: string; total: string }>(
      `SELECT description, qty::text AS qty, total::text AS total FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no`,
      [inv.id],
    );
    expect(lines.rows).toEqual([{ description: `Order Potato ${rand} - Grade 1`, qty: '1.000', total: '100.00' }]);
  });

  it('BR-251: a home-delivery order invoices the delivery fee as its own line and bills the customer at their own delivery address', async () => {
    if (!ready) return;
    const order = await pool.query<{ id: string; total_amount: string; delivery_fee: string }>(
      `SELECT id, total_amount::text AS total_amount, delivery_fee::text AS delivery_fee FROM orders
        WHERE customer_id = $1 AND fulfilment_type = 'DELIVERY' ORDER BY placed_at DESC LIMIT 1`,
      [customerId2],
    );
    const o = order.rows[0]!;
    expect(o.delivery_fee).toBe('40.00');
    const inv = await pool.query<{ id: string; total_amount: string; bill_to: string }>(
      `SELECT id, total_amount::text AS total_amount, bill_to FROM invoices WHERE order_id = $1`,
      [o.id],
    );
    expect(inv.rows).toHaveLength(1);
    expect(inv.rows[0]!.total_amount).toBe(o.total_amount);
    // customer_addresses.state defaults to 'Tamil Nadu'.
    expect(inv.rows[0]!.bill_to).toBe('Customer Order Two, 10 Fernhill Road, Ooty, Tamil Nadu 643004');
    const lines = await pool.query<{ description: string; total: string }>(
      `SELECT description, total::text AS total FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no`,
      [inv.rows[0]!.id],
    );
    expect(lines.rows.map((l) => l.description)).toEqual([`Order Potato ${rand} - Grade 1`, 'Delivery fee']);
    expect(lines.rows[1]!.total).toBe('40.00');
  });

  it('BR-16: the customer reads their checkout invoice (detail, lines and PDF) with TOHFA as seller and no farm identity; another customer gets 404', async () => {
    if (!ready) return;
    const { pdfText } = await import('../../test/pdfText.js');
    const ids = await pool.query<{ id: string; invoice_number: string }>(
      `SELECT i.id, i.invoice_number FROM invoices i JOIN orders o ON o.id = i.order_id WHERE o.customer_id = $1`,
      [customerId2],
    );
    expect(ids.rows.length).toBeGreaterThanOrEqual(2);
    // Everything that identifies the farm behind the stock (the batch's source farmer).
    const forbidden = [farmerId, farmerUserId, 'Farmer Order User', `FARM-ORD-${rand}`, `BATCH-ORD-${rand}`, batchId, `+919844${rand}`];
    for (const row of ids.rows) {
      const detail = await request(app).get(`/v1/invoices/${row.id}`).set('Authorization', `Bearer ${customerToken2}`);
      expect(detail.status).toBe(200);
      const json = JSON.stringify(detail.body);
      for (const needle of forbidden) expect(json, `detail of ${row.invoice_number} leaks ${needle}`).not.toContain(needle);
      expect(json).not.toMatch(/farm|village|gps|fmb|latitude|longitude|batch/i);
      expect(detail.body.buyerName).toBe('Customer Order Two');
      expect(Object.keys(detail.body.seller).sort()).toEqual(['address', 'gstin', 'legalName', 'stateCode']);

      const pdf = await request(app)
        .get(`/v1/invoices/${row.id}/download`)
        .set('Authorization', `Bearer ${customerToken2}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(pdf.status).toBe(200);
      const text = pdfText(pdf.body as Buffer);
      // Positive control: the decoder sees the PDF's text.
      expect(text).toContain(row.invoice_number);
      expect(text).toContain(`Order Potato ${rand}`);
      expect(text).toContain('TOHFA');
      for (const needle of forbidden) expect(text, `PDF of ${row.invoice_number} leaks ${needle}`).not.toContain(needle);
      // No invented seller identity: the old template printed a made-up company and GSTIN.
      expect(text).not.toContain('33AAAAA0000A1Z5');
      expect(text).not.toContain('Tohfa Organics Pvt. Ltd.');

      const other = await request(app).get(`/v1/invoices/${row.id}`).set('Authorization', `Bearer ${customerToken1}`);
      expect(other.status).toBe(404);
    }
  });

  afterAll(async () => {
    if (ready) await setHomeDeliveryForTests(false);
    if (!ready || !warehouseId) return;
    await deleteTestWarehouseAndFixtures(pool, warehouseId);
  });
});
