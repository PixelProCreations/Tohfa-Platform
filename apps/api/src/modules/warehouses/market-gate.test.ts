/**
 * BR-296 (unit, fake repos): while a warehouse's market is closed, the cart and the checkout refuse
 * with 409 CONFLICT, meta.reason MARKET_CLOSED, before anything is reserved, debited or written.
 * The PostgreSQL + HTTP version is market-control.test.ts.
 */
import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../auth/requireAuth.js';
import type * as PoolModule from '../../db/pool.js';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import type { CartRepo } from '../cart/cart.repo.js';
import { createCartService } from '../cart/cart.service.js';
import type { OrdersRepo } from '../orders/orders.repo.js';
import { createOrdersService } from '../orders/orders.service.js';
import type { WalletService } from '../wallet/wallet.service.js';

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  return {
    ...actual,
    withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => fn({} as PoolClient),
  };
});

const USER = '10000000-0000-4000-8000-000000000296';
const CUSTOMER = '20000000-0000-4000-8000-000000000296';
const WAREHOUSE = '30000000-0000-4000-8000-000000000296';
const CROP = '40000000-0000-4000-8000-000000000296';
const actor: Actor = { userId: USER, roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: CUSTOMER };
const scope = { level: 'OWN', roleCode: 'CUSTOMER', userId: USER, customerId: CUSTOMER } as unknown as ResolvedScope;
const refusal = { status: 409, code: 'CONFLICT', meta: { reason: 'MARKET_CLOSED', warehouseId: WAREHOUSE } };

describe('BR-296: a closed market refuses the cart and the checkout', () => {
  it('BR-296: POST /cart/items to a closed warehouse is refused before any stock is looked up', async () => {
    const findAndLockOnlineAllocation = vi.fn();
    const repo = {
      findActiveCart: async () => ({ id: 'c1', customer_id: CUSTOMER, warehouse_id: null, status: 'ACTIVE' }),
      findActiveRetailPrice: async () => ({ price: '85.00', cropName: 'Carrot' }),
      isWarehouseMarketOpen: async () => false,
      findAndLockOnlineAllocation,
    } as unknown as CartRepo;
    await expect(
      createCartService({ repo }).addItem(actor, scope, { productId: CROP, qtyKg: '1.000', warehouseId: WAREHOUSE }),
    ).rejects.toMatchObject(refusal);
    expect(findAndLockOnlineAllocation).not.toHaveBeenCalled();
  });

  it('BR-296: checkout at a closed warehouse is refused before the wallet debit and the order row', async () => {
    const move = vi.fn();
    const createOrder = vi.fn();
    const repo = {
      findCartForCheckout: async () => ({
        id: 'c1',
        status: 'LOCKED',
        lockedUntil: new Date(Date.now() + 3_600_000),
        warehouseId: WAREHOUSE,
        items: [{ lineTotal: '85.00' }],
      }),
      getDeliveryConfig: async () => ({
        homeDeliveryEnabled: true,
        deliveryFee: '0.00',
        freeDeliveryThreshold: '0.00',
        handlingFee: '0.00',
      }),
      getRetailGstRateRaw: async () => 0,
      isWarehouseMarketOpen: async () => false,
      generateOrderNumber: async () => 'ORD-1',
      createOrder,
    } as unknown as OrdersRepo;
    const walletSvc = { getWalletForActor: async () => ({ id: 'w1', balance: '1000.00' }), move } as unknown as WalletService;
    const service = createOrdersService({ repo, walletSvc, db: {} as Executor, events: { publish: vi.fn() } });
    await expect(
      service.checkout(actor, scope, { fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: WAREHOUSE, paymentMethod: 'WALLET' }),
    ).rejects.toMatchObject(refusal);
    expect(move).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });
});
