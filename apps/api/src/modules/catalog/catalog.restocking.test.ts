/**
 * BR-261: active admin crops (crop_master) with no sellable ONLINE stock are listed as
 * RESTOCKING_SOON, after the in-stock items, with no price, grade or stock, and are never
 * purchasable. Unit tests over a fake catalog repo; the cart refusal over a fake cart repo.
 */
import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type * as PoolModule from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { Actor } from '../../auth/requireAuth.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { catalogRepo, type CatalogRepo, type RawCatalogProductRow, type RawRestockingRow, type RestockingFilters } from './catalog.repo.js';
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

function fakeDecodeOffset(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { offset?: number };
    return typeof parsed.offset === 'number' ? parsed.offset : 0;
  } catch {
    return 0;
  }
}

class FakeRepo implements CatalogRepo {
  inStock: RawCatalogProductRow[] = [stockRow(IDS.carrot, 'Carrot')];
  /** The admin crop master (active, sellable-flagged); carrot also has stock. */
  crops: RawRestockingRow[] = [restockRow(IDS.beans, 'Beans'), restockRow(IDS.carrot, 'Carrot'), restockRow(IDS.leek, 'Leek')];
  inStockHasMore = false;
  restockCalls: RestockingFilters[] = [];

  async listProducts(_db: unknown, f: ListProductsQuery) {
    const rows = this.inStock.filter((r) => !f.grade || r.grade === f.grade);
    const offset = fakeDecodeOffset(f.cursor);
    const slice = rows.slice(offset, offset + f.limit);
    const hasMore = this.inStockHasMore || offset + slice.length < rows.length;
    const nextCursor = hasMore ? Buffer.from(JSON.stringify({ offset: offset + slice.length }), 'utf8').toString('base64url') : null;
    return { items: slice, nextCursor, hasMore };
  }
  async getProductById(_db: unknown, cropId: string) {
    return this.inStock.find((r) => r.crop_id === cropId) ?? null;
  }
  async searchProducts(_db: unknown, f: SearchCatalogQuery) {
    const rows = this.inStock.filter((r) => r.name.toLowerCase().includes(f.q.toLowerCase()));
    const offset = fakeDecodeOffset(f.cursor);
    const slice = rows.slice(offset, offset + f.limit);
    const hasMore = this.inStockHasMore || offset + slice.length < rows.length;
    const nextCursor = hasMore ? Buffer.from(JSON.stringify({ offset: offset + slice.length }), 'utf8').toString('base64url') : null;
    return { items: slice, nextCursor, hasMore };
  }
  async listCategories(): Promise<CategoryView[]> {
    return [];
  }
  async getFeaturedProducts() {
    return this.inStock;
  }
  async listRestockingProducts(_db: unknown, f: RestockingFilters): Promise<RawRestockingRow[]> {
    this.restockCalls.push(f);
    const inStockIds = new Set(this.inStock.map((r) => r.crop_id));
    const offset = f.offset ?? 0;
    return this.crops
      .filter((c) => !inStockIds.has(c.crop_id) && !f.excludeCropIds.includes(c.crop_id))
      .filter((c) => f.cropId === undefined || c.crop_id === f.cropId)
      .filter((c) => f.q === undefined || c.name.toLowerCase().includes(f.q.toLowerCase()))
      .slice(offset, offset + f.limit);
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
  'imageUrl',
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

describe('BR-261: admin crops with no stock are listed as RESTOCKING_SOON', () => {
  it('BR-261a: a short in-stock page is followed by restocking crops, in-stock first, no duplicate', async () => {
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

  it('BR-261a: restocking items respect the page limit and the category filter is passed through', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const res = await service.listProducts({ limit: 2, sort: 'NAME_ASC', categoryId: IDS.veg }, FAKE_DB);

    expect(res.items.map((p) => p.name)).toEqual(['Carrot', 'Beans']);
    expect(repo.restockCalls[0]!.categoryId).toBe(IDS.veg);
  });

  it('BR-261b: a RESTOCKING_SOON product has no price, grade or stock and only allow-listed keys (BR-16)', () => {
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

  it('BR-261b: an in-stock product is flagged IN_STOCK', async () => {
    const service = new CatalogService(new FakeRepo());
    const res = await service.listProducts({ limit: 1, sort: 'NAME_ASC' }, FAKE_DB);
    expect(res.items[0]!.availability).toBe('IN_STOCK');
  });

  it('BR-261c: the detail of a crop with no stock is RESTOCKING_SOON with no variants; an unknown crop stays 404', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);

    const detail = await service.getProductById(IDS.beans, FAKE_DB);
    expect(detail.availability).toBe('RESTOCKING_SOON');
    expect(detail.variants).toEqual([]);
    expect(detail.pricePerKg).toBeNull();
    expect(repo.restockCalls[0]).toMatchObject({ cropId: IDS.beans, limit: 1 });

    await expect(service.getProductById(IDS.unknown, FAKE_DB)).rejects.toBeInstanceOf(AppError);
  });

  it('BR-261d: search returns matching restocking crops after the in-stock matches', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const res = await service.searchCatalog({ q: 'e', limit: 20 }, FAKE_DB);

    expect(res.items.map((p) => [p.name, p.availability])).toEqual([
      ['Beans', 'RESTOCKING_SOON'],
      ['Leek', 'RESTOCKING_SOON'],
    ]);
    expect(repo.restockCalls[0]!.q).toBe('e');
  });

  it('BR-261d: a grade filter or a full in-stock page adds no restocking items', async () => {
    const repo = new FakeRepo();
    const service = new CatalogService(repo);
    const graded = await service.listProducts({ limit: 20, sort: 'NAME_ASC', grade: 'GRADE_1' }, FAKE_DB);
    expect(graded.items.every((p) => p.availability === 'IN_STOCK')).toBe(true);

    repo.inStockHasMore = true;
    const full = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(full.items.every((p) => p.availability === 'IN_STOCK')).toBe(true);
    expect(repo.restockCalls).toHaveLength(0);
  });

  it('BR-261d: featured on the home stays in-stock only', async () => {
    const repo = new FakeRepo();
    const home = await new CatalogService(repo).getCatalogHome(undefined, FAKE_DB);
    expect(home.featured.map((p) => p.availability)).toEqual(['IN_STOCK']);
  });

  it('BR-261a: cursor paging with 21+ in-stock rows shows restocking items after the last in-stock item', async () => {
    const repo = new FakeRepo();
    repo.inStock = Array.from({ length: 21 }, (_, i) =>
      stockRow(`20000000-0000-4000-8100-${String(i + 1).padStart(12, '0')}`, `Crop ${String(i + 1).padStart(2, '0')}`),
    );
    repo.crops = [
      ...repo.inStock.map((r) => restockRow(r.crop_id, r.name)),
      restockRow(IDS.beans, 'Beans'),
      restockRow(IDS.leek, 'Leek'),
    ];
    const service = new CatalogService(repo);

    const page1 = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page1.items).toHaveLength(20);
    expect(page1.items.every((p) => p.availability === 'IN_STOCK')).toBe(true);
    expect(page1.page.hasMore).toBe(true);
    expect(page1.page.nextCursor).toBeTruthy();

    const page2 = await service.listProducts({ cursor: page1.page.nextCursor!, limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page2.items.map((p) => [p.name, p.availability])).toEqual([
      ['Crop 21', 'IN_STOCK'],
      ['Beans', 'RESTOCKING_SOON'],
      ['Leek', 'RESTOCKING_SOON'],
    ]);
    expect(page2.page.hasMore).toBe(false);
    expect(page2.page.nextCursor).toBeNull();
  });

  it('BR-261a: exact multiple of page limit of in-stock items (20 in-stock, 2 restocking) continues to restocking items on page 2', async () => {
    const repo = new FakeRepo();
    repo.inStock = Array.from({ length: 20 }, (_, i) =>
      stockRow(`20000000-0000-4000-8100-${String(i + 1).padStart(12, '0')}`, `Crop ${String(i + 1).padStart(2, '0')}`),
    );
    repo.crops = [restockRow(IDS.beans, 'Beans'), restockRow(IDS.leek, 'Leek')];
    const service = new CatalogService(repo);

    const page1 = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page1.items).toHaveLength(20);
    expect(page1.page.hasMore).toBe(true);
    expect(page1.page.nextCursor).toBeTruthy();

    const page2 = await service.listProducts({ cursor: page1.page.nextCursor!, limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page2.items.map((p) => [p.name, p.availability])).toEqual([
      ['Beans', 'RESTOCKING_SOON'],
      ['Leek', 'RESTOCKING_SOON'],
    ]);
    expect(page2.page.hasMore).toBe(false);
    expect(page2.page.nextCursor).toBeNull();
  });

  it('BR-261a: empty shop with 25 restocking rows pages across cursors until all items are loaded', async () => {
    const repo = new FakeRepo();
    repo.inStock = [];
    repo.crops = Array.from({ length: 25 }, (_, i) =>
      restockRow(`20000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`, `Restock ${String(i + 1).padStart(2, '0')}`),
    );
    const service = new CatalogService(repo);

    const page1 = await service.listProducts({ limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page1.items).toHaveLength(20);
    expect(page1.page.hasMore).toBe(true);
    expect(page1.page.nextCursor).toBeTruthy();

    const page2 = await service.listProducts({ cursor: page1.page.nextCursor!, limit: 20, sort: 'NAME_ASC' }, FAKE_DB);
    expect(page2.items).toHaveLength(5);
    expect(page2.items.map((p) => p.name)).toEqual(['Restock 21', 'Restock 22', 'Restock 23', 'Restock 24', 'Restock 25']);
    expect(page2.page.hasMore).toBe(false);
    expect(page2.page.nextCursor).toBeNull();
  });

  it('BR-261d: searchCatalog honours cursor pagination across in-stock and restocking results', async () => {
    const repo = new FakeRepo();
    repo.inStock = [];
    repo.crops = Array.from({ length: 4 }, (_, i) =>
      restockRow(`20000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`, `Organic Crop ${i + 1}`),
    );
    const service = new CatalogService(repo);

    const page1 = await service.searchCatalog({ q: 'Organic', limit: 2 }, FAKE_DB);
    expect(page1.items.map((p) => p.name)).toEqual(['Organic Crop 1', 'Organic Crop 2']);
    expect(page1.page.hasMore).toBe(true);

    const page2 = await service.searchCatalog({ q: 'Organic', cursor: page1.page.nextCursor!, limit: 2 }, FAKE_DB);
    expect(page2.items.map((p) => p.name)).toEqual(['Organic Crop 3', 'Organic Crop 4']);
    expect(page2.page.hasMore).toBe(false);
  });

  it('BR-261a: catalogRepo honours cursor OFFSET on listProducts/searchProducts and excludes in-stock crops in SQL', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        return { rows: Array.from({ length: 21 }, (_, i) => stockRow(`20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, `Item ${i + 1}`)) };
      }),
    } as unknown as Parameters<CatalogRepo['listProducts']>[0];

    const first = await catalogRepo.listProducts(fakeDb, { limit: 20, sort: 'NAME_ASC' });
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toBeTruthy();

    await catalogRepo.listProducts(fakeDb, { cursor: first.nextCursor!, limit: 20, sort: 'NAME_ASC' });
    expect(calls[1]!.sql).toMatch(/OFFSET \$\d+/i);
    expect(calls[1]!.params).toContain(20);

    const searchFirst = await catalogRepo.searchProducts(fakeDb, { q: 'Item', limit: 20 });
    expect(searchFirst.nextCursor).toBeTruthy();
    await catalogRepo.searchProducts(fakeDb, { q: 'Item', cursor: searchFirst.nextCursor!, limit: 20 });
    expect(calls[3]!.sql).toMatch(/OFFSET \$\d+/i);
    expect(calls[3]!.params).toContain(20);

    await catalogRepo.listRestockingProducts!(fakeDb, { excludeCropIds: [IDS.carrot], limit: 20, offset: 40 });
    expect(calls[4]!.sql).toMatch(/NOT EXISTS/i);
    expect(calls[4]!.sql).toMatch(/OFFSET \$\d+/i);
    expect(calls[4]!.params).toContain(40);
  });
});

describe('BR-261e: a restocking-soon crop cannot be added to a cart', () => {
  it('BR-261e: a cart add for a crop with no ONLINE stock is 409 STOCK_UNAVAILABLE and reserves nothing', async () => {
    const reserve = vi.fn();
    const upsert = vi.fn();
    const repo = {
      // BR-22: an empty cart (no held lines) is not pinned to its old warehouse.
      getCartItems: async () => [],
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
