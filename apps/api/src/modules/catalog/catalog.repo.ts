import type { Executor } from '../../db/pool.js';
import { effectiveAvailableSql, notExpiredSql } from '../../db/shelfAvailability.js';
import { getTodayKolkata } from '../pricing/pricing.service.js';
import type {
  CategoryView,
  ListProductsQuery,
  ProductGrade,
  ProductSort,
  SearchCatalogQuery,
} from './catalog.schema.js';

export interface RawCatalogProductRow {
  crop_id: string;
  name: string;
  category_id: string;
  grade: ProductGrade;
  price_per_kg: string;
  available_qty: string;
  unit: 'kg';
  icon_key: string | null;
  photo_url: string | null;
  certification_badges: string[] | null;
  warehouse_ids: string[];
  created_at: Date;
  /** BR-181 metadata: optional so hand-built rows (tests, other modules' fakes) stay valid. */
  taste_notes?: string | null | undefined;
  shelf_life_days?: number | null | undefined;
  harvest_season?: string | null | undefined;
  origin_region?: string | null | undefined;
  farming_type?: string | null | undefined;
  pack_size?: string | null | undefined;
  pack_unit?: string | null | undefined;
  compare_at_price?: string | null | undefined;
  is_coming_soon?: boolean | undefined;
  coming_tomorrow?: boolean | undefined;
  is_unsalable?: boolean | undefined;
  rating_average?: string | null | undefined;
  rating_count?: number | undefined;
  /**
   * BR-263: the crop type's image storage key. Read only by the service, which signs it into
   * `imageUrl`; the serializer's allow-list never copies it.
   */
  crop_image_key?: string | null | undefined;
}

/**
 * BR-261: an active admin crop with no sellable ONLINE stock. Built from crop_master + categories
 * only (never a listing, batch, farm or farmer table, BR-16), so it carries no grade, price or stock.
 */
export interface RawRestockingRow {
  crop_id: string;
  name: string;
  category_id: string;
  icon_key: string | null;
  taste_notes: string | null;
  shelf_life_days: number | null;
  harvest_season: string | null;
  origin_region: string | null;
  farming_type: string | null;
  pack_size: string | null;
  pack_unit: string | null;
  compare_at_price: string | null;
  is_coming_soon: boolean;
  coming_tomorrow: boolean;
  is_unsalable: boolean;
  rating_average: string | null;
  rating_count: number;
}

export interface RestockingFilters {
  /** Crops already returned as IN_STOCK; a crop is never both. */
  excludeCropIds: string[];
  categoryId?: string | undefined;
  warehouseId?: string | undefined;
  /** Search term (name / slug, the same match as searchProducts). */
  q?: string | undefined;
  /** One crop (product detail). */
  cropId?: string | undefined;
  limit: number;
  offset?: number | undefined;
}

export interface CatalogRepo {
  listProducts(
    db: Executor,
    filters: ListProductsQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }>;
  getProductById(
    db: Executor,
    cropId: string,
    grade?: ProductGrade,
  ): Promise<RawCatalogProductRow | null>;
  /**
   * BR-202: every sellable grade of one crop, sorted by grade (same aggregate as getProductById).
   * Optional so hand-built fakes stay valid; the service falls back to the single detail row.
   */
  listProductGrades?(db: Executor, cropId: string): Promise<RawCatalogProductRow[]>;
  searchProducts(
    db: Executor,
    filters: SearchCatalogQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }>;
  listCategories(db: Executor): Promise<CategoryView[]>;
  getFeaturedProducts(db: Executor, warehouseId?: string): Promise<RawCatalogProductRow[]>;
  /**
   * BR-261: eligible admin crops (active, not deleted, category active, not isUnsalable) for the
   * RESTOCKING_SOON tail, by name. Optional so hand-built fakes stay valid (no restocking items).
   */
  listRestockingProducts?(db: Executor, filters: RestockingFilters): Promise<RawRestockingRow[]>;
}

/**
 * BR-100: the ONLINE row's availability capped by the batch's unclaimed shelf. A DIRECT counter sale
 * draws batch stock without decrementing the allocation (BR-95), so the stored available_qty alone
 * would offer customers stock that is no longer there. `a.available_qty > 0` stays in the WHERE
 * clauses as a cheap pre-filter (an effective figure is never above it); the HAVING clauses use the
 * effective sum, so a product whose shelf is fully claimed is not listed.
 */
const ONLINE_EFFECTIVE = effectiveAvailableSql('a', 'b');
/** BR-337: an expired batch is no product's stock, and lends a product neither a warehouse nor a date. */
const NOT_EXPIRED = notExpiredSql('b');

/**
 * BR-181: admin-managed display metadata (crop_master) + the BR-06-safe product rating aggregate
 * (order_review_items only; farm ratings are a different table and untouched). cm.id is in every
 * GROUP BY, so the cm.* columns are functionally dependent on it.
 */
const PRODUCT_META_SELECT = `cm.image_key AS crop_image_key,
             cm.taste_notes AS taste_notes,
             cm.shelf_life_days AS shelf_life_days,
             cm.harvest_season AS harvest_season,
             cm.origin_region AS origin_region,
             cm.farming_type AS farming_type,
             cm.pack_size::text AS pack_size,
             cm.pack_unit AS pack_unit,
             cm.compare_at_price::text AS compare_at_price,
             cm.is_coming_soon AS is_coming_soon,
             cm.coming_tomorrow AS coming_tomorrow,
             cm.is_unsalable AS is_unsalable,
             (SELECT ROUND(AVG(ri.rating)::numeric, 1)::text
                FROM order_review_items ri JOIN order_items oi ON oi.id = ri.order_item_id
               WHERE oi.crop_id = cm.id) AS rating_average,
             (SELECT COUNT(*)::int
                FROM order_review_items ri JOIN order_items oi ON oi.id = ri.order_item_id
               WHERE oi.crop_id = cm.id) AS rating_count`;

/**
 * BR-283 (owner decision 2026-12-11): the customer price is the live retail price, else the live
 * fair-price ceiling for that crop and grade. There is no third fallback: the API never invents a
 * price (it used to fall back to a hard-coded '50.00', root CLAUDE.md 2.2 / 2.7). A crop+grade with
 * neither is not sold, so every catalog query filters it out with PRICED_CONDITION, and the
 * detail of such a product is the ordinary 404. `rp` / `fp` are the active_retail_prices /
 * active_fair_prices joins below; both columns are in each query's GROUP BY.
 */
const CUSTOMER_PRICE_SELECT = 'COALESCE(rp.price::text, fp.ceiling_price::text)';
const PRICED_CONDITION = '(rp.price IS NOT NULL OR fp.ceiling_price IS NOT NULL)';
/**
 * BR-283i: the same price as CUSTOMER_PRICE_SELECT, kept numeric for ORDER BY. Sorting on the
 * `price_per_kg` alias sorted the text, so '100.00' came before '50.00' before '9.50'. Both
 * columns are numeric(12,2) and in every GROUP BY; nothing is parsed as a float in JS. The
 * tie-breakers after it make the order total, which the offset cursor relies on.
 */
const CUSTOMER_PRICE_SORT = 'COALESCE(rp.price, fp.ceiling_price)';

function buildSortClause(sort: ProductSort): string {
  switch (sort) {
    case 'PRICE_ASC':
      return `ORDER BY ${CUSTOMER_PRICE_SORT} ASC, cm.name ASC, cm.id ASC, b.grade ASC`;
    case 'PRICE_DESC':
      return `ORDER BY ${CUSTOMER_PRICE_SORT} DESC, cm.name ASC, cm.id ASC, b.grade ASC`;
    case 'just_arrived':
      return 'ORDER BY MAX(a.created_at) DESC, cm.name ASC, cm.id ASC, b.grade ASC';
    case 'NEWEST':
      return 'ORDER BY MIN(b.created_at) DESC, cm.name ASC, cm.id ASC, b.grade ASC';
    case 'NAME_ASC':
    default:
      return 'ORDER BY cm.name ASC, b.grade ASC, cm.id ASC';
  }
}

function encodeOffsetCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

function decodeOffsetCursor(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof parsed === 'object' && parsed !== null && typeof (parsed as { offset?: unknown }).offset === 'number') {
      const offset = Math.trunc((parsed as { offset: number }).offset);
      return Number.isFinite(offset) && offset >= 0 ? offset : 0;
    }
  } catch {
    // Non-JSON cursor strings (legacy or malformed) safely fall back to page start.
  }
  return 0;
}

/**
 * BR-202: the product-detail aggregate, one row per sellable grade of the crop (pooled across
 * batches and warehouses, BR-24; never a farmer column, BR-16). getProductById takes the first grade,
 * listProductGrades every grade, so the detail and its variants cannot disagree.
 *
 * BR-282g: `todayParam` is the placeholder number of the Asia/Kolkata day (getTodayKolkata), bound
 * by the caller. Never CURRENT_DATE: that is the database session's UTC day, which between 00:00
 * and 05:30 IST is still yesterday, so a price starting today would not show here while sales and
 * the pricing writers already use it.
 */
function productGradesSql(whereClause: string, limitClause: string, todayParam: number): string {
  return `
      WITH active_retail_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, price
          FROM retail_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      ),
      active_fair_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, ceiling_price
          FROM fair_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      )
      SELECT cm.id                                                AS crop_id,
             cm.name                                              AS name,
             cm.category_id                                       AS category_id,
             b.grade                                              AS grade,
             ${CUSTOMER_PRICE_SELECT}                         AS price_per_kg,
             SUM(${ONLINE_EFFECTIVE})::text                           AS available_qty,
             'kg'::text                                           AS unit,
             cm.icon_key                                          AS icon_key,
             NULL::text                                           AS photo_url,
             ARRAY[]::text[]                                      AS certification_badges,
             ${PRODUCT_META_SELECT},
             ARRAY_AGG(DISTINCT a.warehouse_id::text)             AS warehouse_ids,
             MIN(b.created_at)                                    AS created_at
        FROM allocations a
        JOIN inventory_batches b ON b.id = a.batch_id
        JOIN crop_master cm ON cm.id = b.crop_id
   LEFT JOIN active_retail_prices rp ON rp.crop_id = b.crop_id AND rp.grade = b.grade
   LEFT JOIN active_fair_prices fp ON fp.crop_id = b.crop_id AND fp.grade = b.grade
       WHERE ${whereClause}
         AND ${PRICED_CONDITION}
       GROUP BY cm.id, cm.name, cm.category_id, b.grade, rp.price, fp.ceiling_price, cm.icon_key
       HAVING SUM(${ONLINE_EFFECTIVE}) > 0
       ORDER BY b.grade ASC
       ${limitClause}
    `;
}

export const catalogRepo: CatalogRepo = {
  async listProducts(
    db: Executor,
    filters: ListProductsQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }> {
    const conditions: string[] = [
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')",
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'a.available_qty > 0',
    ];
    const params: unknown[] = [];

    if (filters.categoryId) {
      params.push(filters.categoryId);
      conditions.push(`cm.category_id = $${params.length}`);
    }

    if (filters.grade) {
      params.push(filters.grade);
      conditions.push(`b.grade = $${params.length}::produce_grade`);
    }

    if (filters.warehouseId) {
      params.push(filters.warehouseId);
      conditions.push(`a.warehouse_id = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const sortClause = buildSortClause(filters.sort);
    const limit = filters.limit;
    const offset = decodeOffsetCursor(filters.cursor);

    params.push(limit + 1);
    const limitParam = params.length;
    params.push(offset);
    const offsetParam = params.length;
    // BR-282g: the Asia/Kolkata day, see productGradesSql.
    params.push(getTodayKolkata());
    const todayParam = params.length;

    // BR-24: Stock is consolidated and pooled across batches and farmers.
    // Farmer identity is NEVER joined (BR-16).
    const sql = `
      WITH active_retail_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, price
          FROM retail_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      ),
      active_fair_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, ceiling_price
          FROM fair_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      )
      SELECT cm.id                                                AS crop_id,
             cm.name                                              AS name,
             cm.category_id                                       AS category_id,
             b.grade                                              AS grade,
             ${CUSTOMER_PRICE_SELECT}                         AS price_per_kg,
             SUM(${ONLINE_EFFECTIVE})::text                           AS available_qty,
             'kg'::text                                           AS unit,
             cm.icon_key                                          AS icon_key,
             NULL::text                                           AS photo_url,
             ARRAY[]::text[]                                      AS certification_badges,
             ${PRODUCT_META_SELECT},
             ARRAY_AGG(DISTINCT a.warehouse_id::text)             AS warehouse_ids,
             MIN(b.created_at)                                    AS created_at
        FROM allocations a
        JOIN inventory_batches b ON b.id = a.batch_id
        JOIN crop_master cm ON cm.id = b.crop_id
   LEFT JOIN active_retail_prices rp ON rp.crop_id = b.crop_id AND rp.grade = b.grade
   LEFT JOIN active_fair_prices fp ON fp.crop_id = b.crop_id AND fp.grade = b.grade
       WHERE ${whereClause}
         AND ${PRICED_CONDITION}
       GROUP BY cm.id, cm.name, cm.category_id, b.grade, rp.price, fp.ceiling_price, cm.icon_key
       HAVING SUM(${ONLINE_EFFECTIVE}) > 0
       ${sortClause}
       LIMIT $${limitParam} OFFSET $${offsetParam}
    `;

    const res = await db.query<RawCatalogProductRow>(sql, params);
    const rows = res.rows;
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore && items.length > 0 ? encodeOffsetCursor(offset + items.length) : null;

    return { items, nextCursor, hasMore };
  },

  async getProductById(
    db: Executor,
    cropId: string,
    grade?: ProductGrade,
  ): Promise<RawCatalogProductRow | null> {
    const conditions: string[] = [
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')",
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'cm.id = $1',
      'a.available_qty > 0',
    ];
    const params: unknown[] = [cropId];

    if (grade) {
      params.push(grade);
      conditions.push(`b.grade = $${params.length}::produce_grade`);
    }

    const whereClause = conditions.join(' AND ');
    params.push(getTodayKolkata());

    const sql = productGradesSql(whereClause, 'LIMIT 1', params.length);

    const res = await db.query<RawCatalogProductRow>(sql, params);
    return res.rows[0] ?? null;
  },

  async listProductGrades(db: Executor, cropId: string): Promise<RawCatalogProductRow[]> {
    const whereClause = [
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')",
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'cm.id = $1',
      'a.available_qty > 0',
    ].join(' AND ');
    const res = await db.query<RawCatalogProductRow>(productGradesSql(whereClause, '', 2), [cropId, getTodayKolkata()]);
    return res.rows;
  },

  async searchProducts(
    db: Executor,
    filters: SearchCatalogQuery,
  ): Promise<{ items: RawCatalogProductRow[]; nextCursor: string | null; hasMore: boolean }> {
    const conditions: string[] = [
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')",
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'a.available_qty > 0',
    ];
    const params: unknown[] = [];

    params.push(`%${filters.q}%`);
    conditions.push(`(cm.name ILIKE $${params.length} OR cm.slug ILIKE $${params.length})`);

    if (filters.warehouseId) {
      params.push(filters.warehouseId);
      conditions.push(`a.warehouse_id = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const limit = filters.limit;
    const offset = decodeOffsetCursor(filters.cursor);

    params.push(limit + 1);
    const limitParam = params.length;
    params.push(offset);
    const offsetParam = params.length;
    // BR-282g: the Asia/Kolkata day, see productGradesSql.
    params.push(getTodayKolkata());
    const todayParam = params.length;

    const sql = `
      WITH active_retail_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, price
          FROM retail_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      ),
      active_fair_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, ceiling_price
          FROM fair_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      )
      SELECT cm.id                                                AS crop_id,
             cm.name                                              AS name,
             cm.category_id                                       AS category_id,
             b.grade                                              AS grade,
             ${CUSTOMER_PRICE_SELECT}                         AS price_per_kg,
             SUM(${ONLINE_EFFECTIVE})::text                           AS available_qty,
             'kg'::text                                           AS unit,
             cm.icon_key                                          AS icon_key,
             NULL::text                                           AS photo_url,
             ARRAY[]::text[]                                      AS certification_badges,
             ${PRODUCT_META_SELECT},
             ARRAY_AGG(DISTINCT a.warehouse_id::text)             AS warehouse_ids,
             MIN(b.created_at)                                    AS created_at
        FROM allocations a
        JOIN inventory_batches b ON b.id = a.batch_id
        JOIN crop_master cm ON cm.id = b.crop_id
   LEFT JOIN active_retail_prices rp ON rp.crop_id = b.crop_id AND rp.grade = b.grade
   LEFT JOIN active_fair_prices fp ON fp.crop_id = b.crop_id AND fp.grade = b.grade
       WHERE ${whereClause}
         AND ${PRICED_CONDITION}
       GROUP BY cm.id, cm.name, cm.category_id, b.grade, rp.price, fp.ceiling_price, cm.icon_key
       HAVING SUM(${ONLINE_EFFECTIVE}) > 0
       ORDER BY cm.name ASC, b.grade ASC, cm.id ASC
       LIMIT $${limitParam} OFFSET $${offsetParam}
    `;

    const res = await db.query<RawCatalogProductRow>(sql, params);
    const rows = res.rows;
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore && items.length > 0 ? encodeOffsetCursor(offset + items.length) : null;

    return { items, nextCursor, hasMore };
  },

  async listCategories(db: Executor): Promise<CategoryView[]> {
    const res = await db.query<{
      id: string;
      name: string;
      slug: string;
      image_key: string | null;
      sort_order: number;
      product_count: string;
    }>(
      `SELECT c.id,
              c.name,
              c.slug,
              c.image_key,
              c.sort_order,
              COUNT(DISTINCT cm.id)::text AS product_count
         FROM categories c
    LEFT JOIN crop_master cm ON cm.category_id = c.id AND cm.is_active = true AND cm.deleted_at IS NULL
        WHERE c.is_active = true
        GROUP BY c.id, c.name, c.slug, c.image_key, c.sort_order
        ORDER BY c.sort_order ASC, c.name ASC`,
    );

    return res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      imageUrl: r.image_key ? `https://cdn.tohfa.in/cat/${r.image_key}` : null,
      sortOrder: r.sort_order,
      productCount: Number(r.product_count || 0),
    }));
  },

  async getFeaturedProducts(db: Executor, warehouseId?: string): Promise<RawCatalogProductRow[]> {
    const conditions: string[] = [
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade = 'GRADE_1'",
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'a.available_qty > 0',
    ];
    const params: unknown[] = [];

    if (warehouseId) {
      params.push(warehouseId);
      conditions.push(`a.warehouse_id = $${params.length}`);
    }
    // BR-282g: the Asia/Kolkata day, see productGradesSql.
    params.push(getTodayKolkata());
    const todayParam = params.length;

    const whereClause = conditions.join(' AND ');

    const sql = `
      WITH active_retail_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, price
          FROM retail_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      ),
      active_fair_prices AS (
        SELECT DISTINCT ON (crop_id, grade)
               crop_id, grade, ceiling_price
          FROM fair_prices
         WHERE effective_from <= $${todayParam}::date
           AND (effective_to IS NULL OR effective_to >= $${todayParam}::date)
         ORDER BY crop_id, grade, effective_from DESC
      )
      SELECT cm.id                                                AS crop_id,
             cm.name                                              AS name,
             cm.category_id                                       AS category_id,
             b.grade                                              AS grade,
             ${CUSTOMER_PRICE_SELECT}                         AS price_per_kg,
             SUM(${ONLINE_EFFECTIVE})::text                           AS available_qty,
             'kg'::text                                           AS unit,
             cm.icon_key                                          AS icon_key,
             NULL::text                                           AS photo_url,
             ARRAY[]::text[]                                      AS certification_badges,
             ${PRODUCT_META_SELECT},
             ARRAY_AGG(DISTINCT a.warehouse_id::text)             AS warehouse_ids,
             MIN(b.created_at)                                    AS created_at
        FROM allocations a
        JOIN inventory_batches b ON b.id = a.batch_id
        JOIN crop_master cm ON cm.id = b.crop_id
   LEFT JOIN active_retail_prices rp ON rp.crop_id = b.crop_id AND rp.grade = b.grade
   LEFT JOIN active_fair_prices fp ON fp.crop_id = b.crop_id AND fp.grade = b.grade
       WHERE ${whereClause}
         AND ${PRICED_CONDITION}
       GROUP BY cm.id, cm.name, cm.category_id, b.grade, rp.price, fp.ceiling_price, cm.icon_key
       HAVING SUM(${ONLINE_EFFECTIVE}) > 0
       ORDER BY SUM(${ONLINE_EFFECTIVE}) DESC, cm.name ASC
       LIMIT 6
    `;

    const res = await db.query<RawCatalogProductRow>(sql, params);
    return res.rows;
  },

  async listRestockingProducts(db: Executor, filters: RestockingFilters): Promise<RawRestockingRow[]> {
    // BR-261 / BR-16: crop_master and categories only for output; exclude any crop that currently
    // has sellable ONLINE stock across the full scope (not just the last in-stock page) so crops
    // from earlier pages never reappear as RESTOCKING_SOON.
    const params: unknown[] = [filters.excludeCropIds];
    const stockConditions: string[] = [
      'b.crop_id = cm.id',
      "a.channel = 'ONLINE'",
      "b.status = 'ACTIVE'",
      NOT_EXPIRED,
      "b.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')",
      'a.available_qty > 0',
    ];
    if (filters.warehouseId !== undefined) {
      params.push(filters.warehouseId);
      stockConditions.push(`a.warehouse_id = $${params.length}`);
    }
    const conditions: string[] = [
      'cm.deleted_at IS NULL',
      'cm.is_active = true',
      'cm.is_unsalable = false',
      'c.is_active = true',
      'NOT (cm.id = ANY($1::uuid[]))',
      `NOT EXISTS (
        SELECT 1
          FROM allocations a
          JOIN inventory_batches b ON b.id = a.batch_id
         WHERE ${stockConditions.join(' AND ')}
         GROUP BY b.crop_id, b.grade
        HAVING SUM(${ONLINE_EFFECTIVE}) > 0
      )`,
    ];
    if (filters.categoryId !== undefined) {
      params.push(filters.categoryId);
      conditions.push(`cm.category_id = $${params.length}`);
    }
    if (filters.cropId !== undefined) {
      params.push(filters.cropId);
      conditions.push(`cm.id = $${params.length}`);
    }
    if (filters.q !== undefined) {
      params.push(`%${filters.q}%`);
      conditions.push(`(cm.name ILIKE $${params.length} OR cm.slug ILIKE $${params.length})`);
    }
    const offset = Math.max(0, Math.trunc(filters.offset ?? 0));
    params.push(filters.limit);
    const limitParam = params.length;
    params.push(offset);
    const offsetParam = params.length;
    const sql = `
      SELECT cm.id          AS crop_id,
             cm.name        AS name,
             cm.category_id AS category_id,
             cm.icon_key    AS icon_key,
             ${PRODUCT_META_SELECT}
        FROM crop_master cm
        JOIN categories c ON c.id = cm.category_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY cm.name ASC, cm.id ASC
       LIMIT $${limitParam} OFFSET $${offsetParam}
    `;
    const res = await db.query<RawRestockingRow>(sql, params);
    return res.rows;
  },
};
