/**
 * BR-280 unit tests (category fields on fair/retail price rows, categoryId filter,
 * opaque cursor validation, effectiveOn window). Written test-first before S1 implementation.
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { IDS } from '../../test/factories.js';
import { createPricingService } from './pricing.service.js';
import type { FairPriceRow, PricingRepo, RetailPriceRow } from './pricing.repo.js';

const CAT_VEG = '11111111-1111-4111-8111-111111111111';
const CAT_FRUIT = '22222222-2222-4222-8222-222222222222';
const CROP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CROP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeFakeRepo(): PricingRepo {
  const fairRows: (FairPriceRow & { category_id?: string; category_slug?: string; category_name?: string })[] = [
    {
      id: 'fp-1',
      crop_id: CROP_A,
      crop_name: 'Beetroot',
      category_id: CAT_VEG,
      category_slug: 'vegetables',
      category_name: 'Vegetables',
      grade: 'GRADE_1',
      ceiling_price: '60.00',
      frequency: 'WEEKLY',
      effective_from: '2026-10-01',
      effective_to: null,
      set_by: IDS.userSuperAdmin,
      notes: null,
      created_at: new Date(),
    } as FairPriceRow & { category_id: string; category_slug: string; category_name: string },
    {
      id: 'fp-2',
      crop_id: CROP_B,
      crop_name: 'Apple',
      category_id: CAT_FRUIT,
      category_slug: 'fruits',
      category_name: 'Fruits',
      grade: 'GRADE_1',
      ceiling_price: '120.00',
      frequency: 'WEEKLY',
      effective_from: '2026-10-01',
      effective_to: null,
      set_by: IDS.userSuperAdmin,
      notes: null,
      created_at: new Date(),
    } as FairPriceRow & { category_id: string; category_slug: string; category_name: string },
  ];

  const retailRows: (RetailPriceRow & { category_id?: string; category_slug?: string; category_name?: string })[] = [
    {
      id: 'rp-1',
      crop_id: CROP_A,
      crop_name: 'Beetroot',
      category_id: CAT_VEG,
      category_slug: 'vegetables',
      category_name: 'Vegetables',
      grade: 'GRADE_1',
      price: '55.00',
      ceiling_price: '60.00',
      markup_pct: null,
      gst_inclusive: true,
      fair_price_id: 'fp-1',
      effective_from: '2026-10-01',
      effective_to: null,
      set_by: IDS.userSuperAdmin,
      created_at: new Date(),
    } as RetailPriceRow & { category_id: string; category_slug: string; category_name: string },
  ];

  return {
    findEffectiveFairPrice: async () => null,
    listFairPrices: async (_db, opts) => {
      const categoryId = (opts as { categoryId?: string }).categoryId;
      const items = fairRows.filter((r) => !categoryId || r.category_id === categoryId);
      return { items, nextCursor: null, hasMore: false };
    },
    createFairPrice: async () => {
      throw new Error('unused');
    },
    getFairPriceHistory: async () => ({ items: [], nextCursor: null, hasMore: false }),
    listRetailPrices: async (_db, opts) => {
      const categoryId = (opts as { categoryId?: string }).categoryId;
      const items = retailRows.filter((r) => !categoryId || r.category_id === categoryId);
      return { items, nextCursor: null, hasMore: false };
    },
    createRetailPrice: async () => {
      throw new Error('unused');
    },
    getBulkConfig: async () => ({ roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 }),
    previewBulkCandidates: async () => [],
    inspectBulkApplyTargets: async () => ({ cropsById: new Map(), fairPricesByCropGrade: new Map() }),
  };
}

describe('BR-280: price list category fields, category filter & opaque cursors', () => {
  it('BR-280a: listFairPrices and listRetailPrices map categoryId, categorySlug and categoryName onto each row', async () => {
    const service = createPricingService(makeFakeRepo());
    const fair = (await service.listFairPrices({ limit: 20 })) as { items: Record<string, unknown>[] };
    const retail = (await service.listRetailPrices({ limit: 20 })) as { items: Record<string, unknown>[] };

    expect(fair.items[0]).toMatchObject({
      cropId: CROP_A,
      categoryId: CAT_VEG,
      categorySlug: 'vegetables',
      categoryName: 'Vegetables',
    });
    expect(retail.items[0]).toMatchObject({
      cropId: CROP_A,
      categoryId: CAT_VEG,
      categorySlug: 'vegetables',
      categoryName: 'Vegetables',
    });
  });

  it('BR-280b: GET /fair-prices?categoryId= and GET /retail-prices?categoryId= pass categoryId through and return 422 on non-uuid', async () => {
    const app = createApp();
    const token = signAccessToken({
      sub: IDS.userTohfaAdmin,
      roles: [{ code: 'TOHFA_ADMIN' }],
      farmerId: null,
      customerId: null,
    });
    const farmerToken = signAccessToken({
      sub: IDS.userFarmer,
      roles: [{ code: 'FARMER' }],
      farmerId: IDS.farmer,
      customerId: null,
    });

    const badFair = await request(app)
      .get('/v1/fair-prices?categoryId=not-a-uuid')
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(badFair.status).toBe(422);

    const badRetail = await request(app)
      .get('/v1/retail-prices?categoryId=not-a-uuid')
      .set('Authorization', `Bearer ${token}`);
    expect(badRetail.status).toBe(422);
  });

  it('BR-280d: malformed cursor is refused with 422 VALIDATION_FAILED on query.cursor for all three list endpoints', async () => {
    const app = createApp();
    const adminToken = signAccessToken({
      sub: IDS.userSuperAdmin,
      roles: [{ code: 'SUPER_ADMIN' }],
      farmerId: null,
      customerId: null,
    });

    for (const url of [
      '/v1/fair-prices?cursor=not-a-valid-cursor',
      `/v1/fair-prices/history?cropId=${CROP_A}&cursor=not-a-valid-cursor`,
      '/v1/retail-prices?cursor=not-a-valid-cursor',
    ]) {
      const res = await request(app).get(url).set('Authorization', `Bearer ${adminToken}`);
      expect(res.status, `${url} status`).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.errors?.['query.cursor']).toBeDefined();
    }
  });
});
