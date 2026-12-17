/**
 * BR-313 (unit, fake repo): an order-list thumbnail carries the crop's own signed image or null.
 * It never carries a picture the API made up (the old cdn.tohfa.in/products/<icon>.jpg placeholder).
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { createOrdersService } from './orders.service.js';
import type { OrdersRepo } from './orders.repo.js';
import { orderSummaryResponseSchema } from './orders.schema.js';

const CUSTOMER = '40000000-0000-4000-8000-000000000313';
const ORDER = '70000000-0000-4000-8000-000000000313';
const WAREHOUSE = '10000000-0000-4000-8000-000000000313';
const CROP = '20000000-0000-4000-8000-000000000313';

const actor: Actor = { userId: 'u1', roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: CUSTOMER };

function serviceWithOneOrder() {
  const repo = {
    listOrders: async () => ({
      orders: [
        {
          id: ORDER,
          orderNumber: 'ORD-313',
          status: 'CONFIRMED',
          channel: 'ONLINE',
          fulfillmentType: 'PICKUP',
          warehouseId: WAREHOUSE,
          itemCount: 1,
          totalAmount: '40.00',
          paymentStatus: 'PAID',
          deliveryDate: null,
          placedAt: new Date('2026-12-16T00:00:00Z'),
          // An icon key IS set: it must not turn into a made-up picture URL.
          thumbs: [{ productName: 'Onion', iconKey: 'onion', cropId: CROP, imageKey: null }],
        },
      ],
      nextCursor: null,
      hasMore: false,
    }),
  } as unknown as OrdersRepo;
  return createOrdersService({ repo, db: {} as Executor });
}

describe('BR-313: no invented or default pictures (order thumbnails)', () => {
  it('BR-313: an order thumbnail whose crop has no uploaded image carries imageUrl null', async () => {
    const res = await serviceWithOneOrder().listOrders(actor, {} as ResolvedScope, { limit: 20 } as never);
    expect(res.items[0]!.thumbnails).toEqual([{ productName: 'Onion', imageUrl: null }]);
  });

  it('BR-313: the order summary schema accepts a thumbnail with imageUrl null', async () => {
    const res = await serviceWithOneOrder().listOrders(actor, {} as ResolvedScope, { limit: 20 } as never);
    expect(orderSummaryResponseSchema.safeParse(res.items[0]).success).toBe(true);
  });
});
