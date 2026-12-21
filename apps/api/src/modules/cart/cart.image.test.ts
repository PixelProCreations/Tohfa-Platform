/**
 * BR-324 (unit, fake repo): a cart line shows the crop's own signed image or nothing (imageUrl null),
 * never a picture the API made up.
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createCartService } from './cart.service.js';
import type { CartRepo } from './cart.repo.js';

const CUSTOMER = '40000000-0000-4000-8000-000000000313';
const CROP = '20000000-0000-4000-8000-000000000313';

const actor: Actor = { userId: 'u1', roles: [], farmerId: null, customerId: CUSTOMER };

describe('BR-324: no invented or default pictures (cart lines)', () => {
  it('BR-324: a cart line whose crop has no uploaded image carries imageUrl null', async () => {
    const repo = {
      findActiveCart: async () => ({ id: 'c1', customer_id: CUSTOMER, warehouse_id: null, status: 'ACTIVE', subtotal: '40.00', locked_at: null, locked_until: null, created_at: new Date(), updated_at: null }),
      getCartItems: async () => [
        {
          id: 'i1', cart_id: 'c1', productId: CROP, name: 'Onion', grade: 'GRADE_1', qtyKg: '1.000', unitPrice: '40.00',
          lineTotal: '40.00', allocationId: null, status: 'HELD', reservedUntil: null, imageKey: null,
        },
      ],
      getHeldLineAvailability: async () => [{ itemId: 'i1', backedKg: '1.000', moreKg: '10.000' }],
      getLowStockThresholdRaw: async () => '2',
    } as unknown as CartRepo;
    const cart = await createCartService({ repo, db: {} as Executor }).getCart(actor, {} as ResolvedScope);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]!.imageUrl).toBeNull();
  });
});
