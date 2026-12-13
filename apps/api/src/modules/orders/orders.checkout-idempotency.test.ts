/**
 * BR-17b: checkout is money-moving, so `POST /orders` REQUIRES an Idempotency-Key (root CLAUDE.md
 * §2.4; docs/openapi.yaml `IdempotencyKeyHeader`, `required: true`). A missing, empty or blank key
 * is 422 VALIDATION_FAILED naming `header.Idempotency-Key`, exactly as the shared helper
 * (apps/api/src/http/idempotency.ts) answers for wallet top-ups, payouts and reorder. Nothing is
 * read or written: no cart lookup, no slot booking, no wallet debit, no order.
 *
 * Before this test the service fell back to a cart-derived debit key when the header was absent,
 * so a client that forgot the header could still move money with no replay protection it controls.
 *
 * Pure unit test: every repo method and the wallet service are fakes that record calls.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/pool.js', () => ({
  pool: {},
  withTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn({}),
}));
vi.mock('../../audit/auditLog.js', () => ({ writeAuditLog: async () => undefined }));

import type { Money } from '@tohfa/shared-types';
import { AppError } from '../../http/problem.js';
import { aScope, newId } from '../../test/factories.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { WalletService } from '../wallet/wallet.service.js';
import type { InvoicesService } from '../invoices/invoices.service.js';
import { createOrdersService } from './orders.service.js';
import type { OrderRecord, OrdersRepo } from './orders.repo.js';
import type { CheckoutRequest } from './orders.schema.js';

const actor: Actor = { userId: newId(), roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: newId() };
const input: CheckoutRequest = { fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: newId(), paymentMethod: 'WALLET' };

function placedOrder(): OrderRecord {
  return {
    id: newId(), orderNumber: 'TOH-2026-000042', customerId: actor.customerId, warehouseId: input.warehouseId,
    cartId: newId(), channel: 'ONLINE', fulfillmentType: 'PICKUP', deliveryAddressId: null, deliverySlot: null,
    deliveryDate: null, subtotal: '100.00', deliveryFee: '0.00', handlingFee: '0.00', discount: '0.00',
    gstAmount: '0.00', totalAmount: '100.00', paymentMethod: 'WALLET', paymentStatus: 'PAID', status: 'CONFIRMED',
    deliveryOtpHash: null, itemCount: 1, placedAt: new Date(), createdAt: new Date(), updatedAt: null,
  } as unknown as OrderRecord;
}

function harness(existing: OrderRecord | null = null) {
  const calls: string[] = [];
  const record = (name: string) => async () => {
    calls.push(name);
    return null as never;
  };
  const repo = {
    findOrderByCartOrIdempotencyKey: vi.fn(async () => {
      calls.push('findOrderByCartOrIdempotencyKey');
      return existing ? { order: existing, items: [] } : null;
    }),
    findCartForCheckout: record('findCartForCheckout'),
    checkAndBookDeliverySlot: record('checkAndBookDeliverySlot'),
    generateOrderNumber: record('generateOrderNumber'),
    createOrder: record('createOrder'),
    convertAllocationsAndAppendStockLedger: record('convertAllocationsAndAppendStockLedger'),
  } as unknown as OrdersRepo;
  const walletSvc = {
    async getWalletForActor() { calls.push('wallet.get'); return { id: newId(), balance: '100000.00' as Money } as never; },
    async move() { calls.push('wallet.move'); return { id: newId() } as never; },
  } as unknown as WalletService;
  const invoices: Pick<InvoicesService, 'issueForOnlineOrder'> = {
    async issueForOnlineOrder() { calls.push('invoice.issue'); return { id: newId(), invoiceNumber: 'X' } as never; },
  };
  const published: string[] = [];
  const service = createOrdersService({
    repo, walletSvc, invoices, events: { publish: async (_e: string, id: string) => { published.push(id); } },
  });
  return { service, calls, published };
}

describe('BR-17b: POST /orders requires an Idempotency-Key (money-moving)', () => {
  it('BR-17b: a missing, empty or blank Idempotency-Key is 422 VALIDATION_FAILED naming the header, and nothing is read or written', async () => {
    for (const key of [undefined, '', '   ']) {
      const h = harness();
      const err = await h.service.checkout(actor, aScope(), input, key).then(
        () => { throw new Error(`checkout with key ${JSON.stringify(key)} was accepted`); },
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: 'VALIDATION_FAILED', status: 422 });
      expect(Object.keys((err as AppError).errors ?? {})).toContain('header.Idempotency-Key');
      expect(h.calls).toEqual([]);
      expect(h.published).toEqual([]);
    }
  });

  it('BR-17b: a replayed key returns the original order and writes nothing (no second debit, order or invoice)', async () => {
    const original = placedOrder();
    const h = harness(original);
    const replay = await h.service.checkout(actor, aScope(), input, 'key-1');
    expect(replay.id).toBe(original.id);
    expect(replay.orderNumber).toBe(original.orderNumber);
    expect(h.calls).toEqual(['findOrderByCartOrIdempotencyKey']);
    expect(h.published).toEqual([]);
  });
});
