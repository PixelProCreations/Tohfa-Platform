/**
 * BR-250: active admin crops (crop_master) with no sellable ONLINE stock are listed as
 * RESTOCKING_SOON, after the in-stock items, with no price, grade or stock, and are never
 * purchasable. Unit tests over a fake catalog repo; the cart refusal over a fake cart repo.
 */
import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type * as PoolModule from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import type { CatalogRepo, RawCatalogProductRow, RawRestockingRow, RestockingFilters } from './catalog.repo.js';
import { CatalogService, serializeRestockingProduct } from './catalog.service.js';
import type { CategoryView, ListProductsQuery, SearchCatalogQuery } from './catalog.schema.js';
import { createCartService } from '../cart/cart.service.js';
import type { CartRepo } from '../cart/cart.repo.js';

// The cart add runs inside withTransaction; hand it a client that must never be queried directly
// (every read goes through the fake repo below).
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

const IDS = {
  carrot: '20000000-0000-4000-8000-000000000001',
  beans: '20000000-0000-4000-8000-000000000003',
  leek: '20000000-0000-4000-8000-000000000004',
  unknown: '20000000-0000-4000-8000-0000000000ff',
  veg: '30000000-0000-4000-8000-000000000001',
  ooty: '10000000-0000-4000-8000-000000000001',
  farmer: '50000000-0000-4000-8000-000000000001',
  customer: '70000000-0000-4000-8000-000000000001',
};

const FAKE_DB = {} as never;

function stockRow(cropId: string, name: string): RawCatalogProductRow {
  return {
    crop_id: cropId,
    name,
    category_id: IDS.veg,
    grade: 'GRADE_1',
    price_per_kg: '69.00',
    available_qty: '12.000',
    unit: 'kg',
    icon_key: 'carrot',
    photo_url: null,
    certification_badges: [],
    warehouse_ids: [IDS.ooty],
    created_at: new Date('2026-12-01T00:00:00Z'),
  };
}

function restockRow(cropId: string, name: string): RawRestockingRow {
  return {
    crop_id: cropId,
    name,
    category_id: IDS.veg,
    icon_key: 'beans',
    taste_notes: 'Crisp',
    shelf_life_days: 5,
    harvest_season: 'Oct-Mar',
    origin_region: 'Nilgiris',
    farming_type: 'ORGANIC',
    pack_size: '500',
    pack_unit: 'G',
    compare_at_price: '120.00',
    is_coming_soon: false,
    coming_tomorrow: false,
    is_unsalable: false,
    rating_average: '4.5',
    rating_count: 2,
  };
}

class FakeRepo implements CatalogRepo {
  inStock: RawCatalogProductRow[] = [stockRow(IDS.carrot, 'Carrot')];
  /** The admin crop master (active, sellable-flagged); carrot also has stock. */
  crops: RawRestockingRow[] = [restockRow(IDS.beans, 'Beans'), restockRow(IDS.carrot, 'Carrot'), restockRow(IDS.leek, 'Leek')];
  inStockHasMore = false;
  restockCalls: RestockingFilters[] = [];

  async listProducts(_db: unknown, f: ListProductsQuery) {
    const rows = this.inStock.filter((r) => !f.grade || r.grade === f.grade);
    return { items: rows.slice(0, f.limit), nextCursor: null, hasMore: this.inStockHasMore };
  }
  async getProductById(_db: unknown, cropId: string) {
    return this.inStock.find((r) => r.crop_id === cropId) ?? null;
  }
  async searchProducts(_db: unknown, f: SearchCatalogQuery) {
    const rows = this.inStock.filter((r) => r.name.toLowerCase().includes(f.q.toLowerCase()));
    return { items: rows.slice(0, f.limit), nextCursor: null, hasMore: this.inStockHasMore };
  }
  async listCategories(): Promise<CategoryView[]> {
    return [];
  }
  async getFeaturedProducts() {
    return this.inStock;
  }
  async listRestockingProducts(_db: unknown, f: RestockingFilters): Promise<RawRestockingRow[]> {
    this.restockCalls.push(f);
    return this.crops
      .filter((c) => !f.excludeCropIds.includes(c.crop_id))
      .filter((c) => f.cropId === undefined || c.crop_id === f.cropId)
      .filter((c) => f.q === undefined || c.name.toLowerCase().includes(f.q.toLowerCase()))
      .slice(0, f.limit);
  }
}

const ALLOW_LIST = [
  'availability',
  'availableQty',
  'categoryId',
  'certificationBadges',
  'comingTomorrow',
  'compareAtPrice',
  'discountPercent',
  'farmingType',
  'grade',
  'harvestSeason',
  'id',
  'isComingSoon',
  'isUnsalable',
  'name',
  'originRegion',
  'packSize',
  'packUnit',
  'photos',
  'pricePerKg',
  'ratingAverage',
  'ratingCount',
  'shelfLifeDays',
  'tasteNotes',
  'unit',
  'warehouseIds',
].sort();

describe('BR-250: admin crops with no stock are listed as RESTOCKING_SOON', () => {
  it('BR-250a: a short in-stock page is followed by restocking crops, in-stock first, no duplicate', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const res = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);

    expect(res.items.map((p) => [p.name, p.availability])).toEqual([
      ['Carrot', 'IN_STOCK'],
      ['Beans', 'RESTOCKING_SOON'],
      ['Leek', 'RESTOCKING_SOON'],
    ]);
    expect(repo.restockCalls[0]!.excludeCropIds).toEqual([IDS.carrot]);
    expect(repo.restockCalls[0]!.limit).toBe(19);
    expect(res.page.hasMore).toBe(false);
  });

  it('BR-250a: restocking items respect the page limit and the category filter is passed through', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const res = await service.listProducts({ limit: 2, sort: 'NAME_ASC', categoryId: IDS.veg }, FAKE_DB);

    expect(res.items.map((p) => p.name)).toEqual(['Carrot', 'Beans']);
    expect(repo.restockCalls[0]!.categoryId).toBe(IDS.veg);
  });

  it('BR-250b: a RESTOCKING_SOON product has no price, grade or stock and only allow-listed keys (BR-16)', () => {
    const leaky = {
      ...restockRow(IDS.beans, 'Beans'),
      farmer_id: IDS.farmer,
      farm_name: 'Green Valley',
      village: 'Ketti',
      gps: '11.39,76.71',
      fmb_number: 'FMB-1',
      listing_id: 'lst-1',
      batch_id: 'b-1',
    } as unknown as RawRestockingRow;
    const p = serializeRestockingProduct(leaky);

    expect(Object.keys(p).sort()).toEqual(ALLOW_LIST);
    expect(p).toMatchObject({
      id: IDS.beans,
      availability: 'RESTOCKING_SOON',
      grade: null,
      pricePerKg: null,
      availableQty: '0.000',
      compareAtPrice: null,
      discountPercent: null,
      warehouseIds: [],
      tasteNotes: 'Crisp',
      originRegion: 'Nilgiris',
      ratingAverage: 4.5,
    });
    const json = JSON.stringify(p);
    for (const leak of ['Green Valley', 'Ketti', '11.39', 'FMB-1', 'lst-1', IDS.farmer]) {
      expect(json).not.toContain(leak);
    }
  });

  it('BR-250b: an in-stock product is flagged IN_STOCK', async () => {
    const service = new CatalogService(new FakeRepo());
    const res = await service.listProducts({ limit: 1, sort: 'NAME_ASC' }, FAKE_DB);
    expect(res.items[0]!.availability).toBe('IN_STOCK');
  });

  it('BR-250c: the detail of a crop with no stock is RESTOCKING_SOON with no variants; an unknown crop stays 404', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);

    const detail = await service.getProductById(IDS.beans, FAKE_DB);
    expect(detail.availability).toBe('RESTOCKING_SOON');
    expect(detail.variants).toEqual([]);
    expect(detail.pricePerKg).toBeNull();
    expect(repo.restockCalls[0]).toMatchObject({ cropId: IDS.beans, limit: 1 });

    await expect(service.getProductById(IDS.unknown, FAKE_DB)).rejects.toBeInstanceOf(AppError);
  });

  it('BR-250d: search returns matching restocking crops after the in-stock matches', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const res = await service.searchCatalog({ q: 'e', limit: 20 }, FAKE_DB);

    expect(res.items.map((p) => [p.name, p.availability])).toEqual([
      ['Beans', 'RESTOCKING_SOON'],
      ['Leek', 'RESTOCKING_SOON'],
    ]);
    expect(repo.restockCalls[0]!.q).toBe('e');
  });

  it('BR-250d: a grade filter or a full in-stock page adds no restocking items', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const graded = await service.listProducts({ limit: 20, sort: 'NAME_ASC', grade: 'GRADE_1' }, FAKE_DB);
    expect(graded.items.every((p) => p.availability === 'IN_STOCK')).toBe(true);

    repo.inStockHasMore = true;
    const full = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(full.items.every((p) => p.availability === 'IN_STOCK')).toBe(true);
    expect(repo.restockCalls).toHaveLength(0);
  });

  it('BR-250d: featured on the home stays in-stock only', async () => {
    const repo = new FakeRepo();
    const home = await new CatalogService(repo).getCatalogHome(undefined, FAKE_DB);
    expect(home.featured.map((p) => p.availability)).toEqual(['IN_STOCK']);
  });
});

describe('BR-250e: a restocking-soon crop cannot be added to a cart', () => {
  it('BR-250e: a cart add for a crop with no ONLINE stock is 409 STOCK_UNAVAILABLE and reserves nothing', async () => {
    const reserve = vi.fn();
    const upsert = vi.fn();
    const repo = {
      findActiveCart: async () => ({
        id: 'c1',
        customer_id: IDS.customer,
        warehouse_id: IDS.ooty,
        status: 'ACTIVE',
        subtotal: '0.00',
        locked_at: null,
        locked_until: null,
        created_at: new Date(),
        updated_at: null,
      }),
      createActiveCart: vi.fn(),
      findActiveRetailPrice: async () => ({ price: '80.00', cropName: 'Beans' }),
      findAndLockOnlineAllocation: async () => null,
      getAvailableStockBreakdown: async () => ({
        totalAvailable: '0.000',
        onlineAvailable: '0.000',
        onlineAllocationAvailable: '0.000',
      }),
      reserveAllocation: reserve,
      upsertCartItem: upsert,
    } as unknown as CartRepo;
    const service = createCartService({ repo });
    const actor: Actor = { userId: 'u1', roles: [], farmerId: null, customerId: IDS.customer };

    const err = await service
      .addItem(actor, {} as ResolvedScope, { productId: IDS.beans, grade: 'GRADE_1', qtyKg: '1' } as never)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('STOCK_UNAVAILABLE');
    expect(reserve).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});
