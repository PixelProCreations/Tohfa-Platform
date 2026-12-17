import { describe, expect, it } from 'vitest';
import { AppError } from '../../http/problem.js';
import type {
  CatalogRepo,
  RawCatalogProductRow,
} from './catalog.repo.js';
import { CatalogService, serializeProduct, serializeRestockingProduct } from './catalog.service.js';
import { listProductsQuery, productSchema } from './catalog.schema.js';
import type {
  CategoryView,
  ListProductsQuery,
  ProductGrade,
  SearchCatalogQuery,
} from './catalog.schema.js';

// ---------------------------------------------------------------------------
// Fixed Identities
// ---------------------------------------------------------------------------
const IDS = {
  cropCarrot: '20000000-0000-4000-8000-000000000001',
  cropPotato: '20000000-0000-4000-8000-000000000002',
  categoryVeg: '30000000-0000-4000-8000-000000000001',
  categoryFruits: '30000000-0000-4000-8000-000000000002',
  warehouseOoty: '10000000-0000-4000-8000-000000000001',
  warehouseCoonoor: '10000000-0000-4000-8000-000000000002',
  farmer1: '50000000-0000-4000-8000-000000000001',
  farmer2: '50000000-0000-4000-8000-000000000002',
  batch1: '60000000-0000-4000-8000-000000000001',
  batch2: '60000000-0000-4000-8000-000000000002',
};

// ---------------------------------------------------------------------------
// Denylist of Farm Identity & Internal Provenance Keys (BR-16a)
// ---------------------------------------------------------------------------
const DENYLIST_KEYS = [
  'farmerId',
  'farmer_id',
  'sourceFarmerId',
  'source_farmer_id',
  'farmName',
  'farm_name',
  'farmId',
  'farm_id',
  'village',
  'zoneId',
  'zone_id',
  'gps',
  'latitude',
  'longitude',
  'fmb',
  'listingId',
  'listing_id',
  'batchId',
  'batch_id',
  'batchCode',
  'batch_code',
];

function assertNoDenylistKeys(obj: unknown, path = ''): void {
  if (obj === null || obj === undefined) return;

  if (Array.isArray(obj)) {
    obj.forEach((item, index) => assertNoDenylistKeys(item, `${path}[${index}]`));
    return;
  }

  if (typeof obj === 'object') {
    for (const key of Object.keys(obj as Record<string, unknown>)) {
      const lowerKey = key.toLowerCase();
      for (const deny of DENYLIST_KEYS) {
        expect(
          lowerKey,
          `Forbidden farm identity key "${key}" found at path "${path}.${key}"`,
        ).not.toBe(deny.toLowerCase());
      }
      assertNoDenylistKeys((obj as Record<string, unknown>)[key], `${path}.${key}`);
    }
  }
}

// ---------------------------------------------------------------------------
// In-Memory Mock Repo
// ---------------------------------------------------------------------------
class MockCatalogRepo implements CatalogRepo {
  public products: RawCatalogProductRow[] = [
    {
      crop_id: IDS.cropCarrot,
      name: 'Nilgiris Carrot',
      category_id: IDS.categoryVeg,
      grade: 'GRADE_1',
      price_per_kg: '69.00',
      available_qty: '154.000',
      unit: 'kg',
      icon_key: 'carrot',
      photo_url: 'https://cdn.tohfa.in/products/carrot-g1.jpg',
      certification_badges: ['PGS', 'NPOP'],
      warehouse_ids: [IDS.warehouseOoty],
      created_at: new Date('2026-08-20T10:00:00Z'),
    },
    {
      crop_id: IDS.cropPotato,
      name: 'Ooty Potato',
      category_id: IDS.categoryVeg,
      grade: 'GRADE_2',
      price_per_kg: '45.00',
      available_qty: '200.000',
      unit: 'kg',
      icon_key: 'potato',
      photo_url: 'https://cdn.tohfa.in/products/potato-g2.jpg',
      certification_badges: ['PGS'],
      warehouse_ids: [IDS.warehouseOoty, IDS.warehouseCoonoor],
      created_at: new Date('2026-08-22T10:00:00Z'),
    },
  ];

  public categories: CategoryView[] = [
    {
      id: IDS.categoryVeg,
      name: 'Vegetables',
      slug: 'vegetables',
      imageUrl: 'https://cdn.tohfa.in/cat/veg.jpg',
      sortOrder: 1,
      productCount: 2,
    },
    {
      id: IDS.categoryFruits,
      name: 'Fruits',
      slug: 'fruits',
      imageUrl: 'https://cdn.tohfa.in/cat/fruits.jpg',
      sortOrder: 2,
      productCount: 0,
    },
  ];

  async listProducts(
    _db: unknown,
    filters: ListProductsQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }> {
    let rows = this.products.filter((r) => (r.grade as string) !== 'REJECT');

    if (filters.categoryId) {
      rows = rows.filter((r) => r.category_id === filters.categoryId);
    }
    if (filters.grade) {
      rows = rows.filter((r) => r.grade === filters.grade);
    }
    if (filters.warehouseId) {
      rows = rows.filter((r) => r.warehouse_ids.includes(filters.warehouseId!));
    }

    if (filters.sort === 'PRICE_ASC') {
      rows.sort((a, b) => Number(a.price_per_kg) - Number(b.price_per_kg));
    } else if (filters.sort === 'PRICE_DESC') {
      rows.sort((a, b) => Number(b.price_per_kg) - Number(a.price_per_kg));
    } else if (filters.sort === 'NEWEST') {
      rows.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    } else {
      rows.sort((a, b) => a.name.localeCompare(b.name));
    }

    return {
      items: rows.slice(0, filters.limit),
      nextCursor: null,
      hasMore: false,
    };
  }

  async getProductById(
    _db: unknown,
    cropId: string,
    _grade?: ProductGrade,
  ): Promise<RawCatalogProductRow | null> {
    const found = this.products.find((r) => r.crop_id === cropId);
    return found ?? null;
  }

  async searchProducts(
    _db: unknown,
    filters: SearchCatalogQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }> {
    const q = filters.q.toLowerCase();
    const rows = this.products.filter((r) => r.name.toLowerCase().includes(q));
    return {
      items: rows.slice(0, filters.limit),
      nextCursor: null,
      hasMore: false,
    };
  }

  async listCategories(_db: unknown): Promise<CategoryView[]> {
    return this.categories;
  }

  async getFeaturedProducts(_db: unknown, _warehouseId?: string): Promise<RawCatalogProductRow[]> {
    return this.products.filter((r) => r.grade === 'GRADE_1');
  }
}

function createTestService(repo = new MockCatalogRepo()) {
  return {
    service: new CatalogService(repo),
    repo,
  };
}

// ---------------------------------------------------------------------------
// Test Suite: S-29 Catalog API & Business Rules BR-16, BR-24
// ---------------------------------------------------------------------------
describe('CatalogService (Unit & Business Rules S-29)', () => {
  describe('BR-16: Farm-Anonymity & Recursive Denylist Validation', () => {
    it('BR-16a: listProducts response never contains farm-identity or internal provenance keys', async () => {
      const { service } = createTestService();
      const res = await service.listProducts({ limit: 20, sort: 'NAME_ASC' });

      expect(res.items.length).toBeGreaterThan(0);
      assertNoDenylistKeys(res);
    });

    it('BR-16a: getProductById response never contains farm-identity keys', async () => {
      const { service } = createTestService();
      const res = await service.getProductById(IDS.cropCarrot);

      expect(res.id).toBe(IDS.cropCarrot);
      assertNoDenylistKeys(res);
    });

    it('BR-16a: searchCatalog response never contains farm-identity keys', async () => {
      const { service } = createTestService();
      const res = await service.searchCatalog({ q: 'Carrot', limit: 20 });

      expect(res.items.length).toBeGreaterThan(0);
      assertNoDenylistKeys(res);
    });

    it('BR-16a: getCatalogHome response never contains farm-identity keys', async () => {
      const { service } = createTestService();
      const res = await service.getCatalogHome();

      expect(res.categories.length).toBeGreaterThan(0);
      expect(res.featured.length).toBeGreaterThan(0);
      assertNoDenylistKeys(res);
    });

    it('BR-16b: Adding extra internal columns to repo row does not leak into the serializer output', () => {
      const rawRowWithSensitiveFields = {
        crop_id: IDS.cropCarrot,
        name: 'Nilgiris Carrot',
        category_id: IDS.categoryVeg,
        grade: 'GRADE_1' as ProductGrade,
        price_per_kg: '69.00',
        available_qty: '154.000',
        unit: 'kg' as const,
        icon_key: 'carrot',
        photo_url: 'https://cdn.tohfa.in/products/carrot.jpg',
        certification_badges: ['PGS'],
        warehouse_ids: [IDS.warehouseOoty],
        created_at: new Date(),
        // Extra sensitive / internal fields:
        farmer_id: IDS.farmer1,
        source_farmer_id: IDS.farmer1,
        farm_id: 'farm-123',
        farm_name: 'Green Valley Organic Farm',
        village: 'Ketti Valley',
        gps: '11.3995,76.7118',
        batch_id: IDS.batch1,
        batch_code: 'BAT-2026-001',
        listing_id: 'lst-123',
        // BR-263: the crop image's storage key is internal too; only the signed URL may leave.
        crop_image_key: 'crop_image/secret-key.jpg',
      };

      const serialized = serializeProduct(rawRowWithSensitiveFields as unknown as RawCatalogProductRow);
      expect(JSON.stringify(serialized)).not.toContain('crop_image/secret-key.jpg');

      // Exactly the permitted allow-list keys (original 10 + BR-181 display metadata + BR-263 imageUrl)
      const keys = Object.keys(serialized).sort();
      expect(keys).toEqual(
        [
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
        ].sort(),
      );

      assertNoDenylistKeys(serialized);
    });

    it('BR-259g / BR-16: a farmer profile photo on a catalog row never reaches the customer serializer', () => {
      // Regression guard for BR-259: farmers.photo_key exists now. Even if a future catalog query
      // joins it in, the allow-list serializer must drop it (and any signed URL built from it).
      const farmerPhotoKey = 'profile_photo/5f0c2a8e-0000-4000-8000-000000000001.jpg';
      const row = {
        crop_id: IDS.cropCarrot,
        name: 'Nilgiris Carrot',
        category_id: IDS.categoryVeg,
        grade: 'GRADE_1' as ProductGrade,
        price_per_kg: '69.00',
        available_qty: '154.000',
        unit: 'kg' as const,
        icon_key: 'carrot',
        photo_url: 'https://cdn.tohfa.in/products/carrot.jpg',
        certification_badges: ['PGS'],
        warehouse_ids: [IDS.warehouseOoty],
        created_at: new Date(),
        photo_key: farmerPhotoKey,
        farmer_photo_key: farmerPhotoKey,
        farmer_photo_url: `https://blob.test/${farmerPhotoKey}?sig=x`,
        photoUrl: `https://blob.test/${farmerPhotoKey}?sig=x`,
      };

      const serialized = serializeProduct(row as unknown as RawCatalogProductRow);

      for (const key of ['photoKey', 'photo_key', 'farmerPhotoKey', 'farmer_photo_key', 'farmerPhotoUrl', 'photoUrl']) {
        expect(serialized).not.toHaveProperty(key);
      }
      expect(JSON.stringify(serialized)).not.toContain('profile_photo/');
      assertNoDenylistKeys(serialized);
    });

    it('BR-181: display metadata is serialized; discountPercent is integer paise math; BR-16 holds', () => {
      const row = {
        crop_id: IDS.cropCarrot,
        name: 'Nilgiris Carrot',
        category_id: IDS.categoryVeg,
        grade: 'GRADE_1' as ProductGrade,
        price_per_kg: '69.00',
        available_qty: '10.000',
        unit: 'kg' as const,
        icon_key: null,
        photo_url: null,
        certification_badges: [],
        warehouse_ids: [],
        created_at: new Date(),
        taste_notes: 'Sweet and crunchy',
        shelf_life_days: 7,
        harvest_season: 'Oct-Mar',
        origin_region: 'Nilgiris',
        farming_type: 'ORGANIC',
        pack_size: '500.000',
        pack_unit: 'G',
        compare_at_price: '80.00',
        is_coming_soon: false,
        coming_tomorrow: true,
        is_unsalable: false,
        rating_average: '4.3',
        rating_count: 12,
      };
      const v = serializeProduct(row as unknown as RawCatalogProductRow);
      expect(v).toMatchObject({
        tasteNotes: 'Sweet and crunchy',
        shelfLifeDays: 7,
        harvestSeason: 'Oct-Mar',
        originRegion: 'Nilgiris',
        farmingType: 'ORGANIC',
        packSize: '500',
        packUnit: 'G',
        compareAtPrice: '80.00',
        discountPercent: 13, // floor((8000-6900)*100/8000) = 13
        comingTomorrow: true,
        ratingAverage: 4.3,
        ratingCount: 12,
        unit: 'kg',
      });
      assertNoDenylistKeys(v);
      // No MRP, or MRP not above the price: no discount shown.
      expect(serializeProduct({ ...row, compare_at_price: null } as unknown as RawCatalogProductRow))
        .toMatchObject({ compareAtPrice: null, discountPercent: null });
      expect(serializeProduct({ ...row, compare_at_price: '69.00' } as unknown as RawCatalogProductRow).discountPercent)
        .toBeNull();
    });

    it('BR-181: a row without metadata serializes to nulls / false / zero', () => {
      const v = serializeProduct({
        crop_id: IDS.cropCarrot, name: 'x', category_id: IDS.categoryVeg, grade: 'GRADE_1',
        price_per_kg: '10', available_qty: '1', unit: 'kg', icon_key: null, photo_url: null,
        certification_badges: [], warehouse_ids: [], created_at: new Date(),
      } as unknown as RawCatalogProductRow);
      expect(v).toMatchObject({ tasteNotes: null, originRegion: null, compareAtPrice: null, discountPercent: null,
        isComingSoon: false, isUnsalable: false, ratingAverage: null, ratingCount: 0 });
    });

    it('BR-181: sort=just_arrived is an accepted query value', () => {
      expect(listProductsQuery.parse({ sort: 'just_arrived' }).sort).toBe('just_arrived');
    });

    it('BR-16c: Querying non-existent product or internal listing ID throws 404', async () => {
      const { service } = createTestService();
      await expect(service.getProductById('00000000-0000-0000-0000-999999999999')).rejects.toThrowError(
        AppError,
      );
    });
  });

  describe('BR-24: Consolidated Inventory & Product Pooling', () => {
    it('BR-24a: Multiple batches of same crop/grade are presented as one pooled product with combined quantity', async () => {
      const customRepo = new MockCatalogRepo();
      // Suppose two batches from two different farmers in Ooty have 100 kg + 54 kg Grade 1 Carrots
      customRepo.products = [
        {
          crop_id: IDS.cropCarrot,
          name: 'Nilgiris Carrot',
          category_id: IDS.categoryVeg,
          grade: 'GRADE_1',
          price_per_kg: '69.00',
          available_qty: '154.000', // 100 + 54 pooled
          unit: 'kg',
          icon_key: 'carrot',
          photo_url: 'https://cdn.tohfa.in/products/carrot-g1.jpg',
          certification_badges: ['PGS'],
          warehouse_ids: [IDS.warehouseOoty],
          created_at: new Date(),
        },
      ];

      const { service } = createTestService(customRepo);
      const res = await service.listProducts({ limit: 10, sort: 'NAME_ASC' });

      expect(res.items).toHaveLength(1);
      expect(res.items[0]!.name).toBe('Nilgiris Carrot');
      expect(res.items[0]!.availableQty).toBe('154.000');
    });

    it('REJECT-grade stock is never sellable and never appears in catalog', async () => {
      const { service, repo } = createTestService();
      // Add a REJECT item
      (repo.products as RawCatalogProductRow[]).push({
        crop_id: '99999999-0000-4000-8000-000000000001',
        name: 'Damaged Cabbage',
        category_id: IDS.categoryVeg,
        grade: 'REJECT' as unknown as ProductGrade,
        price_per_kg: '10.00',
        available_qty: '50.000',
        unit: 'kg',
        icon_key: null,
        photo_url: null,
        certification_badges: [],
        warehouse_ids: [IDS.warehouseOoty],
        created_at: new Date(),
      });

      const res = await service.listProducts({ limit: 20, sort: 'NAME_ASC' });
      const grades = res.items.map((i) => i.grade);
      expect(grades).not.toContain('REJECT');
    });
  });

  describe('Catalog Browsing, Categories, & Search', () => {
    it('listCategories returns categories with image URLs', async () => {
      const { service } = createTestService();
      const res = await service.listCategories();
      expect(res.items).toHaveLength(2);
      expect(res.items[0]!.name).toBe('Vegetables');
      expect(res.items[0]!.slug).toBe('vegetables');
      expect(res.items[0]!.imageUrl).toContain('veg.jpg');
    });

    it('searchCatalog filters products by name query', async () => {
      const { service } = createTestService();
      const res = await service.searchCatalog({ q: 'Potato', limit: 10 });
      expect(res.items).toHaveLength(1);
      expect(res.items[0]!.name).toBe('Ooty Potato');
    });

    it('getCatalogHome returns banners, categories, and featured products', async () => {
      const { service } = createTestService();
      const res = await service.getCatalogHome(IDS.warehouseOoty);
      expect(res.banners).toBeDefined();
      expect(res.banners!.length).toBeGreaterThan(0);
      expect(res.categories).toHaveLength(2);
      expect(res.featured).toHaveLength(1);
      expect(res.nearestWarehouseId).toBe(IDS.warehouseOoty);
    });
  });
});

describe('BR-263: the crop image reaches the app through photos', () => {
  const base = { crop_id: 'c1', name: 'Onion', category_id: 'k1', grade: 'GRADE_1', price_per_kg: '40.00', available_qty: '10', photo_url: null, icon_key: null } as unknown as Parameters<typeof serializeProduct>[0];
  it('BR-263: leads photos with the signed crop image when the product has no photo of its own', () => {
    expect(serializeProduct(base, 'https://signed.example/onion.jpg').photos).toEqual(['https://signed.example/onion.jpg']);
  });
  it('BR-263: keeps the product photo when there is one', () => {
    expect(serializeProduct({ ...base, photo_url: 'https://p.example/x.jpg' } as typeof base, 'https://signed.example/onion.jpg').photos).toEqual(['https://p.example/x.jpg']);
  });
});

describe('BR-313: no invented or default pictures', () => {
  // An icon key IS set: the old serializer turned it into a made-up cdn.tohfa.in/products/<key>.jpg.
  const inStock = { crop_id: '20000000-0000-4000-8000-000000000313', name: 'Onion', category_id: '30000000-0000-4000-8000-000000000313', grade: 'GRADE_1', price_per_kg: '40.00', available_qty: '10', photo_url: null, icon_key: 'onion' } as unknown as Parameters<typeof serializeProduct>[0];
  const restocking = {
    crop_id: '20000000-0000-4000-8000-000000000314', name: 'Leek', category_id: '30000000-0000-4000-8000-000000000313', icon_key: 'leek', taste_notes: null, shelf_life_days: null,
    harvest_season: null, origin_region: null, farming_type: null, pack_size: null, pack_unit: null,
    compare_at_price: null, is_coming_soon: false, coming_tomorrow: false, is_unsalable: false,
    rating_average: null, rating_count: 0,
  } as Parameters<typeof serializeRestockingProduct>[0];

  it('BR-313: an in-stock product with no photo and no crop image has no photos at all', () => {
    const p = serializeProduct(inStock, null);
    expect(p.photos).toEqual([]);
    expect(p.imageUrl).toBeNull();
  });

  it('BR-313: a restocking-soon product with no crop image has no photos at all', () => {
    const p = serializeRestockingProduct(restocking, null);
    expect(p.photos).toEqual([]);
    expect(p.imageUrl).toBeNull();
  });

  it('BR-313: a restocking-soon product shows its own signed crop image, and only that', () => {
    expect(serializeRestockingProduct(restocking, 'https://signed.example/leek.jpg').photos).toEqual(['https://signed.example/leek.jpg']);
  });

  it('BR-313: the in-stock and restocking photos pass the response schema when empty', () => {
    expect(productSchema.safeParse(serializeProduct(inStock, null)).success).toBe(true);
    expect(productSchema.safeParse(serializeRestockingProduct(restocking, null)).success).toBe(true);
  });
});

describe('BR-311: Home shows one rail per category that has products', () => {
  it('BR-311: every category with products gets a rail titled by the category, and a category with none is left out', async () => {
    const { service, repo } = createTestService();
    const res = await service.getCatalogHome();
    const withProducts = repo.categories.filter((c) => repo.products.some((p) => p.category_id === c.id && (p.grade as string) !== 'REJECT'));
    expect(res.sections!.map((s) => s.title)).toEqual(withProducts.map((c) => c.name));
    for (const rail of res.sections!) {
      const cat = repo.categories.find((c) => c.name === rail.title)!;
      expect(rail.id).toBe(cat.id);
      expect(rail.items.length).toBeGreaterThan(0);
      expect(rail.items.length).toBeLessThanOrEqual(10);
      expect(rail.items.every((i) => i.categoryId === cat.id)).toBe(true);
    }
    assertNoDenylistKeys(res);
  });

  it('BR-311: a category a curated BR-152 rail already shows is not repeated', async () => {
    const repo = new MockCatalogRepo();
    const home = {
      listActiveSections: async () => [
        { id: 'curated-1', title: 'Green picks', subtitle: null, target_type: 'CATEGORY', target_category_id: IDS.categoryVeg, product_ids: [], max_items: 5 },
      ],
      listActiveBanners: async () => [],
    };
    const service = new CatalogService(repo, home as never);
    const res = await service.getCatalogHome();
    expect(res.sections![0]!.id).toBe('curated-1');
    expect(res.sections!.some((s) => s.id === IDS.categoryVeg)).toBe(false);
  });
});
