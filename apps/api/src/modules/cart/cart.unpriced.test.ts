/**
 * BR-283 (unit, fake repo): a crop+grade with neither a live retail price nor a live fair-price
 * ceiling is not sold. The cart refuses it with 404 NOT_FOUND, meta.reason PRICE_NOT_SET, before it
 * looks for stock, reserves an allocation or writes a line. The PostgreSQL end-to-end version is
 * catalog/catalog.unpriced.db.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type * as PoolModule from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createCartService } from './cart.service.js';
import type { CartRepo } from './cart.repo.js';

// The cart runs inside withTransaction; every read goes through the fake repo below.
vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  const tx = {
    query: async () => {
      throw new Error('unexpected direct query in a unit test');
    },
  };
  return {
    ...actual,
    withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => fn(tx as unknown as PoolClient),
  };
});

const CROP = '20000000-0000-4000-8000-000000000283';
const CUSTOMER = '40000000-0000-4000-8000-000000000283';
const WAREHOUSE = '10000000-0000-4000-8000-000000000283';

function fakeRepo(price: string | null) {
  const spies = {
    findAndLockOnlineAllocation: vi.fn(async () => null),
    reserveAllocation: vi.fn(),
    upsertCartItem: vi.fn(),
  };
  const repo = {
    findActiveCart: async () => ({
      id: 'c1',
      customer_id: CUSTOMER,
      warehouse_id: WAREHOUSE,
      status: 'ACTIVE',
      subtotal: '0.00',
      locked_at: null,
      locked_until: null,
      created_at: new Date(),
      updated_at: null,
    }),
    createActiveCart: vi.fn(),
    clearCart: vi.fn(),
    getCartLockHours: async () => 24,
    isWarehouseMarketOpen: async () => true,
    findActiveRetailPrice: async () => ({ price, cropName: 'Leek' }),
    ...spies,
  } as unknown as CartRepo;
  return { repo, spies };
}

const actor: Actor = { userId: 'u1', roles: [], farmerId: null, customerId: CUSTOMER };

describe('BR-283: the cart never invents a price', () => {
  it('BR-283h: POST /cart/items for an unpriced product is 404 NOT_FOUND (PRICE_NOT_SET) and reserves nothing', async () => {
    const { repo, spies } = fakeRepo(null);
    const err = await createCartService({ repo })
      .addItem(actor, {} as ResolvedScope, { productId: CROP, grade: 'GRADE_1', qtyKg: '1.000' } as never)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('NOT_FOUND');
    expect((err as AppError).status).toBe(404);
    expect((err as AppError).meta).toMatchObject({ reason: 'PRICE_NOT_SET', productId: CROP, grade: 'GRADE_1' });
    expect(spies.findAndLockOnlineAllocation).not.toHaveBeenCalled();
    expect(spies.reserveAllocation).not.toHaveBeenCalled();
    expect(spies.upsertCartItem).not.toHaveBeenCalled();
  });

  it('BR-283h: PUT /cart with an unpriced product is refused the same way and reserves nothing', async () => {
    const { repo, spies } = fakeRepo(null);
    const err = await createCartService({ repo })
      .replaceCart(actor, {} as ResolvedScope, {
        warehouseId: WAREHOUSE,
        items: [{ productId: CROP, grade: 'GRADE_1', qtyKg: '1.000' }],
      } as never)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('NOT_FOUND');
    expect((err as AppError).meta).toMatchObject({ reason: 'PRICE_NOT_SET' });
    expect(spies.reserveAllocation).not.toHaveBeenCalled();
    expect(spies.upsertCartItem).not.toHaveBeenCalled();
  });
});
