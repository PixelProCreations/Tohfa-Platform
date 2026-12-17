import { fromPaise, GenericProblemCode, parseMoney, toPaise } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import {
  catalogRepo,
  type CatalogRepo,
  type RawCatalogProductRow,
  type RawRestockingRow,
} from './catalog.repo.js';
import type {
  BannerView,
  CatalogHomeView,
  CategoryView,
  HeroBannerView,
  HomeSectionView,
  ListProductsQuery,
  ProductDetailView,
  ProductVariantView,
  ProductView,
  SearchCatalogQuery,
} from './catalog.schema.js';
import { signCropImage as defaultCropImageSigner, type CropImageSigner } from '../crops/cropImage.js';
import { homeContentRepo, type HomeContentSource } from '../home-content/home-content.repo.js';
import { bannerDeeplink } from '../home-content/home-content.service.js';

/**
 * BR-16: FARM-ANONYMOUS SERIALIZER (ALLOW-LIST).
 * Positively constructs every Product with exactly the permitted allow-list fields.
 * NO object spread (...row), NO key deletion (delete row.x).
 */
/** BR-311: how many products one category rail shows on Home (a layout size, not a business rule). */
const HOME_CATEGORY_RAIL_ITEMS = 10;

export function serializeProduct(row: RawCatalogProductRow, imageUrl: string | null = null): ProductView {
  // BR-263: the mobile app renders `photos`, so the admin-uploaded crop image (signed by the
  // service) leads when the product has no photo of its own.
  // BR-313: with neither there is NO picture (photos []): the app shows an empty tile. A URL built
  // from the icon key would be an invented picture that no admin ever uploaded.
  const photos = row.photo_url ? [row.photo_url] : imageUrl ? [imageUrl] : [];

  // Money stays exact: pg numeric(12,2) text -> Money -> integer paise. No Number() on money (CLAUDE.md §2.2).
  const price = parseMoney(row.price_per_kg);
  const priceP = toPaise(price);
  const mrp = row.compare_at_price == null ? null : toPaise(parseMoney(row.compare_at_price));

  return {
    id: row.crop_id,
    name: row.name,
    categoryId: row.category_id,
    grade: row.grade,
    pricePerKg: price,
    availability: 'IN_STOCK',
    availableQty: Number(row.available_qty).toFixed(3),
    unit: 'kg',
    photos,
    certificationBadges: row.certification_badges ?? [],
    warehouseIds: row.warehouse_ids ?? [],
    tasteNotes: row.taste_notes ?? null,
    shelfLifeDays: row.shelf_life_days ?? null,
    harvestSeason: row.harvest_season ?? null,
    originRegion: row.origin_region ?? null,
    farmingType: (row.farming_type as ProductView['farmingType']) ?? null,
    packSize: row.pack_size === null || row.pack_size === undefined ? null : Number(row.pack_size).toString(),
    packUnit: (row.pack_unit as ProductView['packUnit']) ?? null,
    compareAtPrice: mrp === null ? null : fromPaise(mrp),
    discountPercent: discountPercent(priceP, mrp),
    isComingSoon: row.is_coming_soon ?? false,
    comingTomorrow: row.coming_tomorrow ?? false,
    isUnsalable: row.is_unsalable ?? false,
    ratingAverage: row.rating_average == null ? null : Number(row.rating_average),
    ratingCount: row.rating_count ?? 0,
    // BR-263: the signed URL the service minted from crop_image_key; never the key itself.
    imageUrl,
  };
}

/**
 * BR-202 / BR-16: variants through the same allow-listed serializer as the product, keeping only
 * the per-grade fields. Sorted by grade (GRADE_1 first), one entry per grade.
 */
export function serializeVariants(rows: RawCatalogProductRow[]): ProductVariantView[] {
  const byGrade = new Map<string, ProductVariantView>();
  for (const row of rows) {
    const p = serializeProduct(row);
    if (byGrade.has(row.grade)) continue;
    byGrade.set(row.grade, {
      grade: row.grade,
      // Straight from the in-stock row: the Product type allows a null price only for BR-261 rows.
      pricePerKg: parseMoney(row.price_per_kg),
      availableKg: p.availableQty,
      compareAtPrice: p.compareAtPrice,
      discountPercent: p.discountPercent,
      flags: { isComingSoon: p.isComingSoon, comingTomorrow: p.comingTomorrow, isUnsalable: p.isUnsalable },
    });
  }
  return [...byGrade.values()].sort((a, b) => a.grade.localeCompare(b.grade));
}

/**
 * BR-261 / BR-16: the RESTOCKING_SOON product, positively constructed like serializeProduct (no
 * spread). No stock means no grade, no price and no warehouse to quote: those are null / empty
 * rather than a fallback figure, and the MRP is withheld so no strike-through shows without a price.
 */
export function serializeRestockingProduct(row: RawRestockingRow, imageUrl: string | null = null): ProductView {
  return {
    id: row.crop_id,
    name: row.name,
    categoryId: row.category_id,
    grade: null,
    pricePerKg: null,
    availability: 'RESTOCKING_SOON',
    availableQty: '0.000',
    unit: 'kg',
    // BR-313: the crop's own signed image, or no picture at all.
    photos: imageUrl ? [imageUrl] : [],
    certificationBadges: [],
    warehouseIds: [],
    tasteNotes: row.taste_notes ?? null,
    shelfLifeDays: row.shelf_life_days ?? null,
    harvestSeason: row.harvest_season ?? null,
    originRegion: row.origin_region ?? null,
    farmingType: (row.farming_type as ProductView['farmingType']) ?? null,
    packSize: row.pack_size === null || row.pack_size === undefined ? null : Number(row.pack_size).toString(),
    packUnit: (row.pack_unit as ProductView['packUnit']) ?? null,
    compareAtPrice: null,
    discountPercent: null,
    isComingSoon: row.is_coming_soon ?? false,
    comingTomorrow: row.coming_tomorrow ?? false,
    isUnsalable: row.is_unsalable ?? false,
    ratingAverage: row.rating_average == null ? null : Number(row.rating_average),
    ratingCount: row.rating_count ?? 0,
    // BR-263: same signed crop image as an in-stock product; the key itself is never copied.
    imageUrl,
  };
}

/** BR-181: floor((mrp - price) / mrp * 100) in integer paise; null unless MRP > price. */
export function discountPercent(pricePaise: number | null, mrpPaise: number | null): number | null {
  if (pricePaise === null || mrpPaise === null || mrpPaise <= pricePaise) return null;
  return Math.floor(((mrpPaise - pricePaise) * 100) / mrpPaise);
}

/** The placeholder banners served before any admin banner is live (pre-BR-152 behaviour). */
const STATIC_BANNERS: BannerView[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    imageUrl: 'https://cdn.tohfa.in/banners/fresh-nilgiris-harvest.jpg',
    deeplink: '/categories/vegetables',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    imageUrl: 'https://cdn.tohfa.in/banners/organic-carrots-special.jpg',
    deeplink: '/products',
  },
];

type CatalogCursorState = { phase: 'stock' | 'restock'; offset: number };

function encodeCatalogCursor(state: CatalogCursorState): string {
  return Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
}

function decodeCatalogCursor(raw: string | undefined): CatalogCursorState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const obj = parsed as { phase?: unknown; offset?: unknown };
    const offset = typeof obj.offset === 'number' && Number.isFinite(obj.offset) ? Math.max(0, Math.trunc(obj.offset)) : 0;
    if (obj.phase === 'restock') return { phase: 'restock', offset };
    if (obj.phase === 'stock' || typeof obj.offset === 'number') return { phase: 'stock', offset };
  } catch {
    // Non-JSON cursor falls back to page start cleanly.
  }
  return null;
}

function encodeRepoStockCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

export class CatalogService {
  /**
   * `homeContent` (BR-152) is optional so a service built with only a catalog repo (unit tests)
   * keeps the original home payload: static banners and no sections.
   */
  constructor(
    private readonly repo: CatalogRepo = catalogRepo,
    private readonly homeContent?: HomeContentSource,
    private readonly signCropImage: CropImageSigner = defaultCropImageSigner,
  ) {}

  /** BR-16 serializer + BR-263 signed crop image, for one row. */
  private async serialize(row: RawCatalogProductRow): Promise<ProductView> {
    return serializeProduct(row, await this.signCropImage(row.crop_image_key));
  }

  private serializeAll(rows: RawCatalogProductRow[]): Promise<ProductView[]> {
    return Promise.all(rows.map((row) => this.serialize(row)));
  }

  /**
   * BR-261 + BR-263: a RESTOCKING_SOON row with its signed crop image. The repo selects
   * crop_image_key for these rows too (PRODUCT_META_SELECT); a row without it gets null.
   */
  private async serializeRestocking(
    row: RawRestockingRow & { crop_image_key?: string | null | undefined },
  ): Promise<ProductView> {
    return serializeRestockingProduct(row, await this.signCropImage(row.crop_image_key));
  }

  /** BR-152: live admin banners, or the static placeholders when none is live. */
  private async heroBanners(db: Executor): Promise<HeroBannerView[]> {
    const rows = this.homeContent ? await this.homeContent.listActiveBanners(db) : [];
    if (rows.length === 0) {
      return STATIC_BANNERS.map((b) => ({ id: b.id, imageUrl: b.imageUrl, title: null, deeplink: b.deeplink ?? null }));
    }
    return rows.map((r) => ({ id: r.id, imageUrl: r.image_url, title: r.title, deeplink: bannerDeeplink(r) }));
  }

  /**
   * BR-261: fetch a restocking page slice starting at `offset` and determine whether additional
   * restocking items follow it, returning a restocking cursor when `hasMore` is true.
   */
  private async restockingSlice(
    db: Executor,
    scope: { categoryId?: string | undefined; q?: string | undefined; warehouseId?: string | undefined },
    limit: number,
    offset: number,
    excludeCropIds: string[],
  ): Promise<{ items: ProductView[]; nextCursor: string | null; hasMore: boolean }> {
    if (!this.repo.listRestockingProducts) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    const baseFilter = {
      excludeCropIds,
      categoryId: scope.categoryId,
      warehouseId: scope.warehouseId,
      q: scope.q,
    };
    if (limit <= 0) {
      const peek = await this.repo.listRestockingProducts(db, { ...baseFilter, limit: 1, offset });
      const hasMore = peek.length > 0;
      return {
        items: [],
        hasMore,
        nextCursor: hasMore ? encodeCatalogCursor({ phase: 'restock', offset }) : null,
      };
    }
    const tail = await this.repo.listRestockingProducts(db, { ...baseFilter, limit, offset });
    let hasMore = false;
    if (tail.length === limit) {
      const peek = await this.repo.listRestockingProducts(db, {
        ...baseFilter,
        limit: 1,
        offset: offset + tail.length,
      });
      hasMore = peek.length > 0;
    }
    return {
      items: await Promise.all(tail.map((row) => this.serializeRestocking(row))),
      hasMore,
      nextCursor: hasMore ? encodeCatalogCursor({ phase: 'restock', offset: offset + tail.length }) : null,
    };
  }

  /**
   * BR-261: serialize an in-stock page and, once the end of in-stock rows is reached
   * (`hasMore === false`), append active admin crops with no stock as RESTOCKING_SOON.
   * When the last in-stock page exactly fills `limit`, a cursor pointing to restocking offset 0
   * is emitted so restocking crops still appear on the next page.
   */
  private async withRestocking(
    db: Executor,
    page: { items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean },
    limit: number,
    scope: { categoryId?: string | undefined; q?: string | undefined; grade?: string | undefined; warehouseId?: string | undefined },
    stockOffset = 0,
  ): Promise<{ items: ProductView[]; page: { nextCursor: string | null; hasMore: boolean } }> {
    const items = await this.serializeAll(page.items);
    if (page.hasMore) {
      return {
        items,
        page: {
          nextCursor: encodeCatalogCursor({ phase: 'stock', offset: stockOffset + items.length }),
          hasMore: true,
        },
      };
    }
    if (scope.grade !== undefined || !this.repo.listRestockingProducts) {
      return { items, page: { nextCursor: null, hasMore: false } };
    }
    const excludeCropIds = [...new Set(page.items.map((r) => r.crop_id))];
    const tail = await this.restockingSlice(db, scope, limit - items.length, 0, excludeCropIds);
    return {
      items: [...items, ...tail.items],
      page: { nextCursor: tail.nextCursor, hasMore: tail.hasMore },
    };
  }

  /** BR-261: the RESTOCKING_SOON view of one crop with no stock, or null when it is not eligible. */
  private async restockingProduct(db: Executor, cropId: string): Promise<ProductView | null> {
    if (!this.repo.listRestockingProducts) return null;
    const rows = await this.repo.listRestockingProducts(db, { excludeCropIds: [], cropId, limit: 1 });
    return rows[0] ? this.serializeRestocking(rows[0]) : null;
  }

  /** BR-152: live curated rails, items through the BR-16 serializer; empty rails omitted. */
  private async homeSections(db: Executor, warehouseId?: string, coveredCategoryIds?: Set<string>): Promise<HomeSectionView[]> {
    if (!this.homeContent) return [];
    const rows = await this.homeContent.listActiveSections(db);
    const out: HomeSectionView[] = [];
    for (const s of rows) {
      let items: ProductView[] = [];
      if (s.target_type === 'CATEGORY' && s.target_category_id !== null) {
        coveredCategoryIds?.add(s.target_category_id);
        const res = await this.repo.listProducts(db, {
          categoryId: s.target_category_id,
          limit: s.max_items,
          sort: 'NAME_ASC',
          ...(warehouseId !== undefined ? { warehouseId } : {}),
        });
        const page = await this.withRestocking(db, res, s.max_items, { categoryId: s.target_category_id });
        items = page.items.slice(0, s.max_items);
      } else {
        for (const id of s.product_ids) {
          if (items.length >= s.max_items) break;
          const row = await this.repo.getProductById(db, id);
          const product = row !== null ? await this.serialize(row) : await this.restockingProduct(db, id);
          if (product !== null) items.push(product);
        }
      }
      if (items.length > 0) out.push({ id: s.id, title: s.title, subtitle: s.subtitle, items });
    }
    return out;
  }

  /**
   * BR-311: one rail per category that has products, after the curated rails (BR-152) and without
   * repeating a category a curated rail already shows. Items go through the same BR-16 serializer.
   */
  private async categoryRails(
    db: Executor,
    categories: readonly CategoryView[],
    skipCategoryIds: ReadonlySet<string>,
    warehouseId?: string,
  ): Promise<HomeSectionView[]> {
    const out: HomeSectionView[] = [];
    for (const c of categories) {
      if (skipCategoryIds.has(c.id)) continue;
      const res = await this.repo.listProducts(db, {
        categoryId: c.id,
        limit: HOME_CATEGORY_RAIL_ITEMS,
        sort: 'NAME_ASC',
        ...(warehouseId !== undefined ? { warehouseId } : {}),
      });
      const items = (await this.serializeAll(res.items)).slice(0, HOME_CATEGORY_RAIL_ITEMS);
      // The rail carries its category's id: already a UUID (the spec's rail id), and unique among the rails.
      if (items.length > 0) out.push({ id: c.id, title: c.name, subtitle: null, items });
    }
    return out;
  }

  async listProducts(
    filters: ListProductsQuery,
    db: Executor = pool,
  ): Promise<{ items: ProductView[]; page: { nextCursor: string | null; hasMore: boolean } }> {
    const cursorState = decodeCatalogCursor(filters.cursor);
    if (cursorState?.phase === 'restock') {
      if (filters.grade !== undefined) return { items: [], page: { nextCursor: null, hasMore: false } };
      const tail = await this.restockingSlice(
        db,
        { categoryId: filters.categoryId, warehouseId: filters.warehouseId },
        filters.limit,
        cursorState.offset,
        [],
      );
      return { items: tail.items, page: { nextCursor: tail.nextCursor, hasMore: tail.hasMore } };
    }
    const stockOffset = cursorState?.offset ?? 0;
    const repoFilters: ListProductsQuery =
      stockOffset > 0 ? { ...filters, cursor: encodeRepoStockCursor(stockOffset) } : filters;
    const page = await this.repo.listProducts(db, repoFilters);
    return this.withRestocking(
      db,
      page,
      filters.limit,
      { categoryId: filters.categoryId, grade: filters.grade, warehouseId: filters.warehouseId },
      stockOffset,
    );
  }

  async getProductById(id: string, db: Executor = pool): Promise<ProductDetailView> {
    const row = await this.repo.getProductById(db, id);
    if (row === null) {
      // BR-261: an eligible admin crop with no stock is shown as restocking, not 404.
      const restocking = await this.restockingProduct(db, id);
      if (restocking !== null) return { ...restocking, variants: [] };
      throw new AppError(GenericProblemCode.NOT_FOUND, {
        detail: 'Product not found or currently unavailable.',
      });
    }
    // BR-202: every sellable grade; a repo without the method (test fakes) yields the one row.
    const grades = this.repo.listProductGrades ? await this.repo.listProductGrades(db, id) : [row];
    return { ...(await this.serialize(row)), variants: serializeVariants(grades.length > 0 ? grades : [row]) };
  }

  async searchCatalog(
    filters: SearchCatalogQuery,
    db: Executor = pool,
  ): Promise<{ items: ProductView[]; page: { nextCursor: string | null; hasMore: boolean } }> {
    const cursorState = decodeCatalogCursor(filters.cursor);
    if (cursorState?.phase === 'restock') {
      const tail = await this.restockingSlice(
        db,
        { q: filters.q, warehouseId: filters.warehouseId },
        filters.limit,
        cursorState.offset,
        [],
      );
      return { items: tail.items, page: { nextCursor: tail.nextCursor, hasMore: tail.hasMore } };
    }
    const stockOffset = cursorState?.offset ?? 0;
    const repoFilters: SearchCatalogQuery =
      stockOffset > 0 ? { ...filters, cursor: encodeRepoStockCursor(stockOffset) } : filters;
    const page = await this.repo.searchProducts(db, repoFilters);
    return this.withRestocking(db, page, filters.limit, { q: filters.q, warehouseId: filters.warehouseId }, stockOffset);
  }

  async listCategories(db: Executor = pool): Promise<{ items: CategoryView[] }> {
    const categories = await this.repo.listCategories(db);
    return { items: categories };
  }

  async getCatalogHome(
    warehouseId?: string,
    db: Executor = pool,
  ): Promise<CatalogHomeView> {
    const coveredCategoryIds = new Set<string>();
    const [categories, featuredRows, heroBanners, curatedSections] = await Promise.all([
      this.repo.listCategories(db),
      this.repo.getFeaturedProducts(db, warehouseId),
      this.heroBanners(db),
      this.homeSections(db, warehouseId, coveredCategoryIds),
    ]);
    const sections = [...curatedSections, ...(await this.categoryRails(db, categories, coveredCategoryIds, warehouseId))];

    // `banners` keeps its original {id, imageUrl, deeplink} shape for existing clients.
    const banners: BannerView[] = heroBanners.map((b) => ({ id: b.id, imageUrl: b.imageUrl, deeplink: b.deeplink }));

    return {
      banners,
      heroBanners,
      sections,
      categories,
      featured: await this.serializeAll(featuredRows),
      nearestWarehouseId: warehouseId ?? null,
    };
  }
}

export const catalogService = new CatalogService(catalogRepo, homeContentRepo);
