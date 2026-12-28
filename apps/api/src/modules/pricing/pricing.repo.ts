import type { Executor } from '../../db/pool.js';
import {
  CURSOR_TAGS,
  decodePricingHistoryCursor,
  decodePricingListCursor,
  encodePricingHistoryCursor,
  encodePricingListCursor,
} from '../../http/keysetCursor.js';
import { AppError } from '../../http/problem.js';
import type { GradeEnum, SellableGradeEnum } from './pricing.schema.js';

export interface FairPriceRow {
  id: string;
  crop_id: string;
  crop_name: string;
  category_id?: string | null;
  category_slug?: string | null;
  category_name?: string | null;
  crop_image_key?: string | null;
  crop_icon_key?: string | null;
  grade: GradeEnum;
  ceiling_price: string;
  frequency: 'DAILY' | 'WEEKLY';
  /** `date` column read ::text ('YYYY-MM-DD'), never a JS Date: pg builds a Date at LOCAL midnight, so toISOString() shifted it a day on a non-UTC host. */
  effective_from: string;
  effective_to: string | null;
  set_by: string | null;
  notes: string | null;
  created_at: Date;
}

export interface RetailPriceRow {
  id: string;
  crop_id: string;
  crop_name: string;
  category_id?: string | null;
  category_slug?: string | null;
  category_name?: string | null;
  grade: GradeEnum;
  price: string;
  ceiling_price: string;
  markup_pct: number | null;
  gst_inclusive: boolean;
  fair_price_id: string | null;
  /** `date` column read ::text ('YYYY-MM-DD'), never a JS Date: pg builds a Date at LOCAL midnight, so toISOString() shifted it a day on a non-UTC host. */
  effective_from: string;
  effective_to: string | null;
  set_by: string;
  created_at: Date;
}

export interface ListFairPricesOptions {
  cropId?: string | undefined;
  categoryId?: string | undefined;
  grade?: GradeEnum | undefined;
  effectiveOn: string;
  cursor?: string | undefined;
  limit: number;
}

export interface GetFairPriceHistoryOptions {
  cropId: string;
  grade?: GradeEnum | undefined;
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

export interface ListRetailPricesOptions {
  cropId?: string | undefined;
  categoryId?: string | undefined;
  grade?: GradeEnum | undefined;
  effectiveOn: string;
  cursor?: string | undefined;
  limit: number;
}

export interface BulkPricingConfig {
  roundingPaise: number;
  maxIncreasePct: number;
  maxDecreasePct: number;
}

export interface BulkPreviewCandidateRow {
  crop_id: string;
  crop_name: string;
  crop_name_ta: string | null;
  crop_image_key: string | null;
  crop_icon_key: string | null;
  category_id: string;
  category_slug: string;
  category_name: string;
  grade: SellableGradeEnum;
  current_fair_price_id: string | null;
  current_ceiling: string | null;
  current_effective_from: string | null;
  same_date_exists: boolean;
  scheduled_from: string | null;
  active_retails: Array<{
    id: string;
    price: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }>;
  active_listing_prices: string[];
}

export interface BulkApplyCropInfo {
  id: string;
  is_active: boolean;
  deleted_at: Date | null;
  supported_grades: string[];
}

export interface BulkApplyFairPriceLockRow {
  id: string;
  crop_id: string;
  grade: string;
  ceiling_price: string;
  effective_from: string;
  effective_to: string | null;
}

export const DEFAULT_BULK_PRICING_CONFIG: BulkPricingConfig = {
  roundingPaise: 100,
  maxIncreasePct: 100,
  maxDecreasePct: 50,
};

export interface PricingRepo {
  findEffectiveFairPrice(
    db: Executor,
    cropId: string,
    grade: GradeEnum,
    targetDate: string,
  ): Promise<FairPriceRow | null>;

  listFairPrices(
    db: Executor,
    options: ListFairPricesOptions,
  ): Promise<{ items: FairPriceRow[]; nextCursor: string | null; hasMore: boolean }>;

  createFairPrice(
    db: Executor,
    input: {
      cropId: string;
      grade: GradeEnum;
      ceilingPrice: string;
      frequency: 'DAILY' | 'WEEKLY';
      effectiveFrom: string;
      notes?: string | undefined;
    },
    setBy: string,
  ): Promise<{
    fairPrice: FairPriceRow;
    affectedRetailPrices: RetailPriceRow[];
  }>;

  getFairPriceHistory(
    db: Executor,
    options: GetFairPriceHistoryOptions,
  ): Promise<{ items: FairPriceRow[]; nextCursor: string | null; hasMore: boolean }>;

  listRetailPrices(
    db: Executor,
    options: ListRetailPricesOptions,
  ): Promise<{ items: RetailPriceRow[]; nextCursor: string | null; hasMore: boolean }>;

  createRetailPrice(
    db: Executor,
    input: {
      cropId: string;
      grade: GradeEnum;
      price: string;
      markupPct?: number | undefined;
      gstInclusive: boolean;
      effectiveFrom: string;
    },
    fairPriceId: string,
    setBy: string,
  ): Promise<RetailPriceRow>;

  getBulkConfig(db: Executor): Promise<BulkPricingConfig>;

  previewBulkCandidates(
    db: Executor,
    params: {
      effectiveFrom: string;
      categoryIds?: string[] | undefined;
      cropIds?: string[] | undefined;
      grades?: SellableGradeEnum[] | undefined;
    },
  ): Promise<BulkPreviewCandidateRow[]>;

  inspectBulkApplyTargets(
    db: Executor,
    cropIds: string[],
  ): Promise<{
    cropsById: Map<string, BulkApplyCropInfo>;
    fairPricesByCropGrade: Map<string, BulkApplyFairPriceLockRow[]>;
  }>;
}

function invalidCursorError(): AppError {
  return new AppError('VALIDATION_FAILED', {
    detail: 'cursor is not a value returned by this endpoint.',
    errors: { 'query.cursor': ['Invalid cursor.'] },
  });
}

export const pricingRepo: PricingRepo = {
  async findEffectiveFairPrice(db, cropId, grade, targetDate) {
    const result = await db.query<FairPriceRow>(
      `SELECT fp.id, fp.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              cm.image_key AS crop_image_key, cm.icon_key AS crop_icon_key,
              fp.grade, fp.ceiling_price::text AS ceiling_price, fp.frequency,
              fp.effective_from::text AS effective_from, fp.effective_to::text AS effective_to, fp.set_by, fp.notes, fp.created_at
         FROM fair_prices fp
         JOIN crop_master cm ON cm.id = fp.crop_id
         JOIN categories c ON c.id = cm.category_id
        WHERE fp.crop_id = $1
          AND fp.grade = $2
          AND fp.effective_from <= $3::date
          AND (fp.effective_to IS NULL OR fp.effective_to >= $3::date)
        ORDER BY fp.effective_from DESC
        LIMIT 1`,
      [cropId, grade, targetDate],
    );
    return result.rows[0] ?? null;
  },

  async listFairPrices(db, options) {
    const conditions: string[] = [
      `fp.effective_from <= $1::date`,
      `(fp.effective_to IS NULL OR fp.effective_to >= $1::date)`,
    ];
    const values: unknown[] = [options.effectiveOn];
    let paramIndex = 2;

    if (options.cropId !== undefined) {
      conditions.push(`fp.crop_id = $${paramIndex++}`);
      values.push(options.cropId);
    }
    if (options.categoryId !== undefined) {
      conditions.push(`cm.category_id = $${paramIndex++}`);
      values.push(options.categoryId);
    }
    if (options.grade !== undefined) {
      conditions.push(`fp.grade = $${paramIndex++}`);
      values.push(options.grade);
    }
    if (options.cursor !== undefined && options.cursor.length > 0) {
      const key = decodePricingListCursor(CURSOR_TAGS.pricingFair, options.cursor);
      if (key === null) throw invalidCursorError();
      const nameParam = paramIndex++;
      const gradeParam = paramIndex++;
      const idParam = paramIndex++;
      values.push(key.name, key.grade, key.id);
      conditions.push(
        `(cm.name > $${nameParam}
          OR (cm.name = $${nameParam} AND fp.grade > $${gradeParam}::produce_grade)
          OR (cm.name = $${nameParam} AND fp.grade = $${gradeParam}::produce_grade AND fp.id < $${idParam}::uuid))`,
      );
    }

    values.push(options.limit + 1);
    const limitParam = paramIndex;

    const result = await db.query<FairPriceRow>(
      `SELECT fp.id, fp.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              cm.image_key AS crop_image_key, cm.icon_key AS crop_icon_key,
              fp.grade, fp.ceiling_price::text AS ceiling_price, fp.frequency,
              fp.effective_from::text AS effective_from, fp.effective_to::text AS effective_to, fp.set_by, fp.notes, fp.created_at
         FROM fair_prices fp
         JOIN crop_master cm ON cm.id = fp.crop_id
         JOIN categories c ON c.id = cm.category_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY cm.name ASC, fp.grade ASC, fp.id DESC
        LIMIT $${limitParam}`,
      values,
    );

    const hasMore = result.rows.length > options.limit;
    const items = hasMore ? result.rows.slice(0, options.limit) : result.rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodePricingListCursor(CURSOR_TAGS.pricingFair, {
            name: last.crop_name,
            grade: last.grade,
            id: last.id,
          })
        : null;

    return { items, nextCursor, hasMore };
  },

  async createFairPrice(db, input, setBy) {
    // 1. Close any open window for (crop_id, grade) before effectiveFrom
    await db.query(
      `UPDATE fair_prices
          SET effective_to = ($3::date - interval '1 day')::date,
              updated_at = now()
        WHERE crop_id = $1
          AND grade = $2
          AND (effective_to IS NULL OR effective_to >= $3::date)
          AND effective_from < $3::date`,
      [input.cropId, input.grade, input.effectiveFrom],
    );

    // 2. Insert new fair price ceiling
    const insertRes = await db.query<FairPriceRow>(
      `WITH inserted AS (
         INSERT INTO fair_prices (
           crop_id, grade, ceiling_price, frequency, effective_from, set_by, notes
         )
         VALUES ($1, $2, $3, $4, $5::date, $6, $7)
         RETURNING id, crop_id, grade, ceiling_price, frequency, effective_from, effective_to, set_by, notes, created_at
       )
       SELECT i.id, i.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              cm.image_key AS crop_image_key, cm.icon_key AS crop_icon_key,
              i.grade, i.ceiling_price::text AS ceiling_price, i.frequency,
              i.effective_from::text AS effective_from, i.effective_to::text AS effective_to,
              i.set_by, i.notes, i.created_at
         FROM inserted i
         JOIN crop_master cm ON cm.id = i.crop_id
         JOIN categories c ON c.id = cm.category_id`,
      [
        input.cropId,
        input.grade,
        input.ceilingPrice,
        input.frequency,
        input.effectiveFrom,
        setBy,
        input.notes ?? null,
      ],
    );
    const fairPrice = insertRes.rows[0]!;

    // 3. Check for any active retail prices for this (crop_id, grade) that are now above the ceiling (BR-09b)
    const affectedRes = await db.query<RetailPriceRow>(
      `SELECT rp.id, rp.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              rp.grade,
              rp.price::text AS price, $4::text AS ceiling_price,
              rp.markup_pct::float AS markup_pct, rp.gst_inclusive,
              rp.fair_price_id, rp.effective_from::text AS effective_from,
              rp.effective_to::text AS effective_to,
              rp.set_by, rp.created_at
         FROM retail_prices rp
         JOIN crop_master cm ON cm.id = rp.crop_id
         JOIN categories c ON c.id = cm.category_id
        WHERE rp.crop_id = $1
          AND rp.grade = $2
          AND (rp.effective_to IS NULL OR rp.effective_to >= $3::date)
          AND rp.price > $4::numeric`,
      [input.cropId, input.grade, input.effectiveFrom, input.ceilingPrice],
    );

    return {
      fairPrice,
      affectedRetailPrices: affectedRes.rows,
    };
  },

  async getFairPriceHistory(db, options) {
    const conditions: string[] = [`fp.crop_id = $1`];
    const values: unknown[] = [options.cropId];
    let paramIndex = 2;

    if (options.grade !== undefined) {
      conditions.push(`fp.grade = $${paramIndex++}`);
      values.push(options.grade);
    }
    if (options.from !== undefined) {
      conditions.push(`fp.effective_from >= $${paramIndex++}::date`);
      values.push(options.from);
    }
    if (options.to !== undefined) {
      conditions.push(`fp.effective_from <= $${paramIndex++}::date`);
      values.push(options.to);
    }
    if (options.cursor !== undefined && options.cursor.length > 0) {
      const key = decodePricingHistoryCursor(CURSOR_TAGS.pricingHistory, options.cursor);
      if (key === null) throw invalidCursorError();
      const fromParam = paramIndex++;
      const idParam = paramIndex++;
      values.push(key.effectiveFrom, key.id);
      conditions.push(
        `(fp.effective_from < $${fromParam}::date
          OR (fp.effective_from = $${fromParam}::date AND fp.id < $${idParam}::uuid))`,
      );
    }

    values.push(options.limit + 1);
    const limitParam = paramIndex;

    const result = await db.query<FairPriceRow>(
      `SELECT fp.id, fp.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              cm.image_key AS crop_image_key, cm.icon_key AS crop_icon_key,
              fp.grade, fp.ceiling_price::text AS ceiling_price, fp.frequency,
              fp.effective_from::text AS effective_from, fp.effective_to::text AS effective_to, fp.set_by, fp.notes, fp.created_at
         FROM fair_prices fp
         JOIN crop_master cm ON cm.id = fp.crop_id
         JOIN categories c ON c.id = cm.category_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY fp.effective_from DESC, fp.id DESC
        LIMIT $${limitParam}`,
      values,
    );

    const hasMore = result.rows.length > options.limit;
    const items = hasMore ? result.rows.slice(0, options.limit) : result.rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodePricingHistoryCursor(CURSOR_TAGS.pricingHistory, {
            effectiveFrom: last.effective_from,
            id: last.id,
          })
        : null;

    return { items, nextCursor, hasMore };
  },

  async listRetailPrices(db, options) {
    const conditions: string[] = [
      `rp.effective_from <= $1::date`,
      `(rp.effective_to IS NULL OR rp.effective_to >= $1::date)`,
    ];
    const values: unknown[] = [options.effectiveOn];
    let paramIndex = 2;

    if (options.cropId !== undefined) {
      conditions.push(`rp.crop_id = $${paramIndex++}`);
      values.push(options.cropId);
    }
    if (options.categoryId !== undefined) {
      conditions.push(`cm.category_id = $${paramIndex++}`);
      values.push(options.categoryId);
    }
    if (options.grade !== undefined) {
      conditions.push(`rp.grade = $${paramIndex++}`);
      values.push(options.grade);
    }
    if (options.cursor !== undefined && options.cursor.length > 0) {
      const key = decodePricingListCursor(CURSOR_TAGS.pricingRetail, options.cursor);
      if (key === null) throw invalidCursorError();
      const nameParam = paramIndex++;
      const gradeParam = paramIndex++;
      const idParam = paramIndex++;
      values.push(key.name, key.grade, key.id);
      conditions.push(
        `(cm.name > $${nameParam}
          OR (cm.name = $${nameParam} AND rp.grade > $${gradeParam}::produce_grade)
          OR (cm.name = $${nameParam} AND rp.grade = $${gradeParam}::produce_grade AND rp.id < $${idParam}::uuid))`,
      );
    }

    values.push(options.limit + 1);
    const limitParam = paramIndex;

    const result = await db.query<RetailPriceRow>(
      `SELECT rp.id, rp.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              rp.grade,
              rp.price::text AS price, COALESCE(fp.ceiling_price::text, '0.00') AS ceiling_price,
              rp.markup_pct::float AS markup_pct, rp.gst_inclusive,
              rp.fair_price_id, rp.effective_from::text AS effective_from,
              rp.effective_to::text AS effective_to,
              rp.set_by, rp.created_at
         FROM retail_prices rp
         JOIN crop_master cm ON cm.id = rp.crop_id
         JOIN categories c ON c.id = cm.category_id
    LEFT JOIN fair_prices fp ON fp.id = rp.fair_price_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY cm.name ASC, rp.grade ASC, rp.id DESC
        LIMIT $${limitParam}`,
      values,
    );

    const hasMore = result.rows.length > options.limit;
    const items = hasMore ? result.rows.slice(0, options.limit) : result.rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodePricingListCursor(CURSOR_TAGS.pricingRetail, {
            name: last.crop_name,
            grade: last.grade,
            id: last.id,
          })
        : null;

    return { items, nextCursor, hasMore };
  },

  async createRetailPrice(db, input, fairPriceId, setBy) {
    // 1. Close open retail window before effectiveFrom
    await db.query(
      `UPDATE retail_prices
          SET effective_to = ($3::date - interval '1 day')::date,
              updated_at = now()
        WHERE crop_id = $1
          AND grade = $2
          AND (effective_to IS NULL OR effective_to >= $3::date)
          AND effective_from < $3::date`,
      [input.cropId, input.grade, input.effectiveFrom],
    );

    // 2. Insert new retail price
    const result = await db.query<RetailPriceRow>(
      `WITH inserted AS (
         INSERT INTO retail_prices (
           crop_id, grade, price, markup_pct, gst_inclusive, fair_price_id,
           effective_from, set_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8)
         RETURNING id, crop_id, grade, price, markup_pct, gst_inclusive, fair_price_id, effective_from, effective_to, set_by, created_at
       )
       SELECT i.id, i.crop_id, cm.name AS crop_name,
              cm.category_id, c.slug AS category_slug, c.name AS category_name,
              i.grade, i.price::text AS price,
              (SELECT ceiling_price::text FROM fair_prices WHERE id = $6) AS ceiling_price,
              i.markup_pct::float AS markup_pct, i.gst_inclusive, i.fair_price_id,
              i.effective_from::text AS effective_from, i.effective_to::text AS effective_to,
              i.set_by, i.created_at
         FROM inserted i
         JOIN crop_master cm ON cm.id = i.crop_id
         JOIN categories c ON c.id = cm.category_id`,
      [
        input.cropId,
        input.grade,
        input.price,
        input.markupPct ?? null,
        input.gstInclusive,
        fairPriceId,
        input.effectiveFrom,
        setBy,
      ],
    );

    return result.rows[0]!;
  },

  async getBulkConfig(db) {
    const res = await db.query<{ key: string; value: unknown }>(
      `SELECT key, value
         FROM system_config
        WHERE key IN ('pricing.bulk_rounding_paise', 'pricing.bulk_max_increase_pct', 'pricing.bulk_max_decrease_pct')`,
    );
    const out: BulkPricingConfig = { ...DEFAULT_BULK_PRICING_CONFIG };
    for (const row of res.rows) {
      const num = typeof row.value === 'number' ? row.value : Number(row.value);
      if (!Number.isFinite(num)) continue;
      if (row.key === 'pricing.bulk_rounding_paise' && [1, 50, 100].includes(num)) {
        out.roundingPaise = num;
      } else if (row.key === 'pricing.bulk_max_increase_pct' && Number.isInteger(num) && num >= 1 && num <= 100) {
        out.maxIncreasePct = num;
      } else if (row.key === 'pricing.bulk_max_decrease_pct' && Number.isInteger(num) && num >= 1 && num <= 100) {
        out.maxDecreasePct = num;
      }
    }
    return out;
  },

  async previewBulkCandidates(db, params) {
    const values: unknown[] = [params.effectiveFrom];
    const conditions: string[] = [
      'cm.is_active = true',
      'cm.deleted_at IS NULL',
      `g.grade IN ('GRADE_1', 'GRADE_2', 'GRADE_3')`,
    ];

    if (params.categoryIds && params.categoryIds.length > 0) {
      values.push(params.categoryIds);
      conditions.push(`cm.category_id = ANY($${values.length}::uuid[])`);
    }
    if (params.cropIds && params.cropIds.length > 0) {
      values.push(params.cropIds);
      conditions.push(`cm.id = ANY($${values.length}::uuid[])`);
    }
    if (params.grades && params.grades.length > 0) {
      values.push(params.grades);
      conditions.push(`g.grade = ANY($${values.length}::produce_grade[])`);
    }

    const baseRes = await db.query<{
      crop_id: string;
      crop_name: string;
      crop_name_ta: string | null;
      crop_image_key: string | null;
      crop_icon_key: string | null;
      category_id: string;
      category_slug: string;
      category_name: string;
      grade: SellableGradeEnum;
      current_fair_price_id: string | null;
      current_ceiling: string | null;
      current_effective_from: string | null;
      same_date_exists: boolean;
      scheduled_from: string | null;
    }>(
      `WITH active_fair AS (
         SELECT DISTINCT ON (crop_id, grade)
                id, crop_id, grade, ceiling_price::text AS ceiling_price, effective_from::text AS effective_from
           FROM fair_prices
          WHERE effective_from <= $1::date
            AND (effective_to IS NULL OR effective_to >= $1::date)
          ORDER BY crop_id, grade, effective_from DESC
       ),
       scheduled_future AS (
         SELECT crop_id, grade, MIN(effective_from)::text AS scheduled_from
           FROM fair_prices
          WHERE effective_from > $1::date
          GROUP BY crop_id, grade
       ),
       same_day AS (
         SELECT DISTINCT crop_id, grade
           FROM fair_prices
          WHERE effective_from = $1::date
       )
       SELECT cm.id AS crop_id,
              cm.name AS crop_name,
              cm.name_ta AS crop_name_ta,
              cm.image_key AS crop_image_key,
              cm.icon_key AS crop_icon_key,
              cm.category_id,
              c.slug AS category_slug,
              c.name AS category_name,
              g.grade::text AS grade,
              af.id AS current_fair_price_id,
              af.ceiling_price AS current_ceiling,
              af.effective_from AS current_effective_from,
              (sd.crop_id IS NOT NULL) AS same_date_exists,
              sf.scheduled_from AS scheduled_from
         FROM crop_master cm
         JOIN categories c ON c.id = cm.category_id
         CROSS JOIN LATERAL UNNEST(
           CASE
             WHEN COALESCE(cardinality(cm.supported_grades), 0) > 0
             THEN cm.supported_grades
             ELSE ARRAY['GRADE_1', 'GRADE_2', 'GRADE_3']::produce_grade[]
           END
         ) AS g(grade)
         LEFT JOIN active_fair af ON af.crop_id = cm.id AND af.grade = g.grade
         LEFT JOIN same_day sd ON sd.crop_id = cm.id AND sd.grade = g.grade
         LEFT JOIN scheduled_future sf ON sf.crop_id = cm.id AND sf.grade = g.grade
        WHERE ${conditions.join(' AND ')}
        ORDER BY c.sort_order ASC, cm.name ASC, g.grade ASC`,
      values,
    );

    if (baseRes.rows.length === 0) return [];

    const cropIds = [...new Set(baseRes.rows.map((r) => r.crop_id))];

    const [retailRes, listingRes] = await Promise.all([
      db.query<{
        id: string;
        crop_id: string;
        grade: string;
        price: string;
        effective_from: string;
        effective_to: string | null;
      }>(
        `SELECT id, crop_id, grade::text AS grade, price::text AS price,
                effective_from::text AS effective_from, effective_to::text AS effective_to
           FROM retail_prices
          WHERE crop_id = ANY($1::uuid[])
            AND effective_from <= $2::date
            AND (effective_to IS NULL OR effective_to >= $2::date)`,
        [cropIds, params.effectiveFrom],
      ),
      db.query<{ crop_id: string; grade: string; price_per_kg: string }>(
        `SELECT crop_id, grade::text AS grade, price_per_kg::text AS price_per_kg
           FROM produce_listings
          WHERE crop_id = ANY($1::uuid[])
            AND deleted_at IS NULL
            AND status IN ('PENDING_APPROVAL', 'COUNTER_OFFERED', 'ACCEPTED')`,
        [cropIds],
      ),
    ]);

    const retailsByKey = new Map<
      string,
      Array<{ id: string; price: string; effectiveFrom: string; effectiveTo: string | null }>
    >();
    for (const r of retailRes.rows) {
      const k = `${r.crop_id}:${r.grade}`;
      const list = retailsByKey.get(k) ?? [];
      list.push({
        id: r.id,
        price: r.price,
        effectiveFrom: r.effective_from,
        effectiveTo: r.effective_to,
      });
      retailsByKey.set(k, list);
    }

    const listingsByKey = new Map<string, string[]>();
    for (const l of listingRes.rows) {
      const k = `${l.crop_id}:${l.grade}`;
      const list = listingsByKey.get(k) ?? [];
      list.push(l.price_per_kg);
      listingsByKey.set(k, list);
    }

    return baseRes.rows.map((row) => {
      const k = `${row.crop_id}:${row.grade}`;
      return {
        ...row,
        active_retails: retailsByKey.get(k) ?? [],
        active_listing_prices: listingsByKey.get(k) ?? [],
      };
    });
  },

  async inspectBulkApplyTargets(db, cropIds) {
    const uniqueCropIds = [...new Set(cropIds)];
    const [cropRes, fpRes] = await Promise.all([
      db.query<{
        id: string;
        is_active: boolean;
        deleted_at: Date | null;
        supported_grades: string[];
      }>(
        `SELECT id, is_active, deleted_at, supported_grades::text[] AS supported_grades
           FROM crop_master
          WHERE id = ANY($1::uuid[])
            FOR SHARE`,
        [uniqueCropIds],
      ),
      db.query<BulkApplyFairPriceLockRow>(
        `SELECT id, crop_id, grade::text AS grade, ceiling_price::text AS ceiling_price,
                effective_from::text AS effective_from, effective_to::text AS effective_to
           FROM fair_prices
          WHERE crop_id = ANY($1::uuid[])
            FOR UPDATE`,
        [uniqueCropIds],
      ),
    ]);

    const cropsById = new Map<string, BulkApplyCropInfo>();
    for (const row of cropRes.rows) {
      cropsById.set(row.id, row);
    }

    const fairPricesByCropGrade = new Map<string, BulkApplyFairPriceLockRow[]>();
    for (const fp of fpRes.rows) {
      const k = `${fp.crop_id}:${fp.grade}`;
      const list = fairPricesByCropGrade.get(k) ?? [];
      list.push(fp);
      fairPricesByCropGrade.set(k, list);
    }

    return { cropsById, fairPricesByCropGrade };
  },
};
