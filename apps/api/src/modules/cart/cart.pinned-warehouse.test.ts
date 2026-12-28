/**
 * BR-22 (unit, fake repo): a cart is pinned to a warehouse only while it holds a line. An emptied cart
 * still carries its old warehouse_id; it must not stop the customer buying stock that sits elsewhere.
 */
import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type * as PoolModule from '../../db/pool.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createCartService } from './cart.service.js';
import type { CartRepo } from './cart.repo.js';

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  return { ...actual, withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => fn({} as PoolClient) };
});

const CROP = '20000000-0000-4000-8000-000000000022';
const CUSTOMER = '40000000-0000-4000-8000-000000000022';
const OLD_WAREHOUSE = '10000000-0000-4000-8000-000000000022';

function setup(held: unknown[]) {
  const findAndLockOnlineAllocation = vi.fn(async () => null);
  const repo = {
    findActiveCart: async () => ({ id: 'c1', customer_id: CUSTOMER, warehouse_id: OLD_WAREHOUSE, status: 'ACTIVE', subtotal: '0.00', locked_at: null, locked_until: null, created_at: new Date(), updated_at: null }),
    getCartItems: async () => held,
    getCartLockHours: async () => 24,
    isWarehouseMarketOpen: async () => true,
    findActiveRetailPrice: async () => ({ price: '64.00', cropName: 'Beetroot' }),
    getAvailableStockBreakdown: async () => ({ totalAvailable: '0.000', onlineAvailable: '0.000', onlineAllocationAvailable: '0.000' }),
    findAndLockOnlineAllocation,
  } as unknown as CartRepo;
  return { repo, findAndLockOnlineAllocation };
}

const actor: Actor = { userId: 'u1', roles: [], farmerId: null, customerId: CUSTOMER };
const add = (repo: CartRepo) =>
  createCartService({ repo }).addItem(actor, {} as ResolvedScope, { productId: CROP, grade: 'GRADE_1', qtyKg: '1.000' } as never).catch(() => undefined);

describe('BR-22: the cart warehouse pin', () => {
  it('BR-22: an empty cart does not restrict the stock search to its old warehouse', async () => {
    const { repo, findAndLockOnlineAllocation } = setup([]);
    await add(repo);
    expect(findAndLockOnlineAllocation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ warehouseId: null }));
  });

  it('BR-22: a cart that holds a line stays pinned to its warehouse', async () => {
    const { repo, findAndLockOnlineAllocation } = setup([{ id: 'i1' }]);
    await add(repo);
    expect(findAndLockOnlineAllocation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ warehouseId: OLD_WAREHOUSE }));
  });
});
