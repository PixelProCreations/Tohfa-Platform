import crypto from 'node:crypto';
import {
  applyPercentChange,
  compare,
  greaterThan,
  isMoney,
  parseMoney,
  toPaise,
  ZERO,
  type Paise,
} from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import {
  beginIdempotent,
  idempotencyStore,
  requireIdempotencyKey,
  type IdempotencyStore,
} from '../../http/idempotency.js';
import { AppError } from '../../http/problem.js';
import { signCropImage as defaultCropImageSigner, type CropImageSigner } from '../crops/cropImage.js';
import {
  pricingRepo,
  type BulkApplyFairPriceLockRow,
  type FairPriceRow,
  type PricingRepo,
  type RetailPriceRow,
} from './pricing.repo.js';
import type {
  BulkPreviewFairPricesBody,
  BulkUpsertFairPricesBody,
  FairPriceCreate,
  GetFairPriceHistoryQuery,
  ListFairPricesQuery,
  ListRetailPricesQuery,
  RetailPriceCreate,
} from './pricing.schema.js';

/**
 * D6: Past effective dates are refused by default on both single POST /fair-prices
 * and POST /fair-prices/bulk (+ bulk/preview). Flip to true if backdating is ever approved.
 */
export const PRICING_ALLOW_PAST_EFFECTIVE_DATE = false;

/**
 * Exact integer paise via @tohfa/shared-types — never `Number(x) * 100`, which
 * turned "1.005" into 100 paise (NUMERIC(12,2) would store 1.01). A malformed
 * or sub-paise value throws MoneyError rather than being silently rounded.
 */
export function parseMoneyToPaise(money: string): Paise {
  return toPaise(parseMoney(money));
}

export function compareMoney(a: string, b: string): -1 | 0 | 1 {
  return compare(parseMoney(a), parseMoney(b));
}

/** True for a well-formed money string (≤ 2 decimals) strictly above zero. */
function isPositiveMoney(value: string): boolean {
  return isMoney(value) && greaterThan(parseMoney(value), ZERO);
}

export function getTodayKolkata(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function mapFairPriceResponse(row: FairPriceRow, imageUrl: string | null = null) {
  return {
    id: row.id,
    cropId: row.crop_id,
    cropName: row.crop_name,
    categoryId: row.category_id ?? null,
    categorySlug: row.category_slug ?? null,
    categoryName: row.category_name ?? null,
    iconKey: row.crop_icon_key ?? null,
    imageUrl,
    grade: row.grade,
    ceilingPrice: parseMoney(row.ceiling_price),
    frequency: row.frequency,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    setBy: row.set_by,
    notes: row.notes,
  };
}

function mapRetailPriceResponse(row: RetailPriceRow) {
  return {
    id: row.id,
    cropId: row.crop_id,
    cropName: row.crop_name,
    categoryId: row.category_id ?? null,
    categorySlug: row.category_slug ?? null,
    categoryName: row.category_name ?? null,
    grade: row.grade,
    price: parseMoney(row.price),
    ceilingPrice: parseMoney(row.ceiling_price),
    markupPct: row.markup_pct,
    gstInclusive: row.gst_inclusive,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
  };
}

function findActiveInWindow(
  rows: BulkApplyFairPriceLockRow[],
  targetDate: string,
): BulkApplyFairPriceLockRow | null {
  const matches = rows
    .filter(
      (fp) =>
        fp.effective_from <= targetDate &&
        (fp.effective_to === null || fp.effective_to >= targetDate),
    )
    .sort((a, b) => (a.effective_from > b.effective_from ? -1 : a.effective_from < b.effective_from ? 1 : 0));
  return matches[0] ?? null;
}

export interface PricingService {
  listFairPrices(query: ListFairPricesQuery): Promise<unknown>;
  createFairPrice(
    actor: Actor,
    body: FairPriceCreate,
    idempotencyKey?: string,
    options?: { allowPastEffectiveDate?: boolean },
  ): Promise<unknown>;
  previewBulkFairPrices(body: BulkPreviewFairPricesBody): Promise<unknown>;
  bulkUpsertFairPrices(actor: Actor, body: BulkUpsertFairPricesBody, idempotencyKey?: string): Promise<unknown>;
  getFairPriceHistory(query: GetFairPriceHistoryQuery): Promise<unknown>;
  listRetailPrices(query: ListRetailPricesQuery): Promise<unknown>;
  createRetailPrice(actor: Actor, body: RetailPriceCreate, idempotencyKey?: string): Promise<unknown>;
}

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export function createPricingService(
  repo: PricingRepo = pricingRepo,
  runTx: TransactionRunner = withTransaction,
  idempotency: IdempotencyStore = idempotencyStore,
  signCropImage: CropImageSigner = defaultCropImageSigner,
): PricingService {
  async function signImageMap(keys: Array<string | null | undefined>): Promise<Map<string, string | null>> {
    const unique = [...new Set(keys.filter((k): k is string => typeof k === 'string' && k.length > 0))];
    const entries = await Promise.all(
      unique.map(async (k) => [k, await signCropImage(k)] as const),
    );
    return new Map(entries);
  }

  function validatePercentBounds(
    percentHundredths: number | undefined,
    maxIncreasePct: number,
    maxDecreasePct: number,
    fieldPath: string,
  ): number {
    if (
      percentHundredths === undefined ||
      !Number.isSafeInteger(percentHundredths) ||
      percentHundredths === 0 ||
      percentHundredths > maxIncreasePct * 100 ||
      percentHundredths < -maxDecreasePct * 100
    ) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: `Percentage adjustment must be a non-zero integer basis between -${maxDecreasePct}% and +${maxIncreasePct}%.`,
        errors: {
          [fieldPath]: [
            `Must be non-zero integer hundredths between ${-maxDecreasePct * 100} and ${maxIncreasePct * 100}.`,
          ],
        },
      });
    }
    return percentHundredths;
  }

  return {
    async listFairPrices(query) {
      const effectiveOn = query.effectiveOn ?? getTodayKolkata();
      const { items, nextCursor, hasMore } = await repo.listFairPrices(pool, {
        ...(query.cropId !== undefined ? { cropId: query.cropId } : {}),
        ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}),
        ...(query.grade !== undefined ? { grade: query.grade } : {}),
        effectiveOn,
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        limit: query.limit,
      });

      const signed = await signImageMap(items.map((r) => r.crop_image_key));
      return {
        items: items.map((row) =>
          mapFairPriceResponse(row, row.crop_image_key ? (signed.get(row.crop_image_key) ?? null) : null),
        ),
        page: { nextCursor, hasMore },
      };
    },

    async createFairPrice(actor, body, idempotencyKey, options) {
      const key = requireIdempotencyKey(idempotencyKey);

      if (!isPositiveMoney(body.ceilingPrice)) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Ceiling price must be greater than 0 with at most 2 decimal places.',
          errors: { 'body.ceilingPrice': ['Must be greater than 0 with at most 2 decimal places.'] },
        });
      }

      const allowPast = options?.allowPastEffectiveDate ?? PRICING_ALLOW_PAST_EFFECTIVE_DATE;
      if (!allowPast && body.effectiveFrom < getTodayKolkata()) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Effective date cannot be in the past.',
          errors: { 'body.effectiveFrom': ['Effective date cannot be in the past.'] },
        });
      }

      return runTx(async (tx) => {
        const idem = await beginIdempotent<any>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: 'pricing.fair_price.set',
          request: body,
        });
        if (idem.replay) return idem.response;

        try {
          const { fairPrice, affectedRetailPrices } = await repo.createFairPrice(
            tx,
            {
              cropId: body.cropId,
              grade: body.grade,
              ceilingPrice: body.ceilingPrice,
              frequency: body.frequency,
              effectiveFrom: body.effectiveFrom,
              ...(body.notes !== undefined ? { notes: body.notes } : {}),
            },
            actor.userId,
          );

          await writeAuditLog(tx, {
            actorId: actor.userId,
            ...(actor.roles[0]?.code ? { actorRole: actor.roles[0].code } : {}),
            actionCode: 'pricing.fair_price.set',
            entityType: 'fair_price',
            entityId: fairPrice.id,
            after: {
              cropId: fairPrice.crop_id,
              grade: fairPrice.grade,
              ceilingPrice: fairPrice.ceiling_price,
              effectiveFrom: fairPrice.effective_from,
            },
            changedFields: ['ceiling_price', 'effective_from'],
          });

          const mapped = mapFairPriceResponse(fairPrice, null);
          const response =
            affectedRetailPrices.length > 0
              ? {
                  ...mapped,
                  affectedRetailPrices: affectedRetailPrices.map(mapRetailPriceResponse),
                }
              : mapped;

          await idem.complete(response);
          return response;
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          // Races and check/exclusion violations must surface as 409 CONFLICT, never 500.
          if (pgErr.code === '23505' || pgErr.code === '23P01' || pgErr.code === '23514') {
            throw new AppError('CONFLICT', {
              status: 409,
              detail: 'A fair price ceiling for this crop, grade, and effective window already exists.',
              cause: err,
            });
          }
          if (pgErr.code === '23503') {
            throw new AppError('VALIDATION_FAILED', {
              status: 422,
              detail: 'Referenced crop does not exist.',
              cause: err,
            });
          }
          throw err;
        }
      });
    },

    async previewBulkFairPrices(body) {
      if (!PRICING_ALLOW_PAST_EFFECTIVE_DATE && body.effectiveFrom < getTodayKolkata()) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Effective date cannot be in the past.',
          errors: { 'body.effectiveFrom': ['Effective date cannot be in the past.'] },
        });
      }

      const cfg = await repo.getBulkConfig(pool);

      const pct =
        body.mode === 'PERCENT'
          ? validatePercentBounds(
              body.percentHundredths,
              cfg.maxIncreasePct,
              cfg.maxDecreasePct,
              'body.percentHundredths',
            )
          : null;

      const overrideMap = new Map<string, { index: number; price: string }>();
      if (body.overrides) {
        const overrideErrors: Array<{ index: number; field: string; message: string }> = [];
        body.overrides.forEach((ov, idx) => {
          const k = `${ov.cropId}:${ov.grade}`;
          if (overrideMap.has(k)) {
            overrideErrors.push({ index: idx, field: 'cropId', message: 'Duplicate override entry.' });
          }
          if (!isPositiveMoney(ov.ceilingPrice)) {
            overrideErrors.push({
              index: idx,
              field: 'ceilingPrice',
              message: 'Override price must be greater than 0 with at most 2 decimal places.',
            });
          }
          overrideMap.set(k, { index: idx, price: ov.ceilingPrice });
        });
        if (overrideErrors.length > 0) {
          const fieldErrors: Record<string, string[]> = {};
          for (const e of overrideErrors) {
            const p = `body.overrides.${e.index}.${e.field}`;
            fieldErrors[p] = [...(fieldErrors[p] ?? []), e.message];
          }
          throw new AppError('VALIDATION_FAILED', {
            status: 422,
            detail: 'Invalid override entries.',
            errors: fieldErrors,
            meta: { errors: overrideErrors },
          });
        }
      }

      const candidates = await repo.previewBulkCandidates(pool, {
        effectiveFrom: body.effectiveFrom,
        categoryIds: body.filter?.categoryIds,
        cropIds: body.filter?.cropIds,
        grades: body.filter?.grades,
      });

      if (body.overrides && body.overrides.length > 0) {
        const candidateKeys = new Set(candidates.map((c) => `${c.crop_id}:${c.grade}`));
        const unmatchedErrors: Array<{ index: number; field: string; message: string }> = [];
        body.overrides.forEach((ov, idx) => {
          if (!candidateKeys.has(`${ov.cropId}:${ov.grade}`)) {
            unmatchedErrors.push({
              index: idx,
              field: 'cropId',
              message: `Override target (${ov.cropId}, ${ov.grade}) is inactive, does not sell this grade, or is outside the active filter.`,
            });
          }
        });
        if (unmatchedErrors.length > 0) {
          const fieldErrors: Record<string, string[]> = {};
          for (const e of unmatchedErrors) {
            const p = `body.overrides.${e.index}.${e.field}`;
            fieldErrors[p] = [...(fieldErrors[p] ?? []), e.message];
          }
          throw new AppError('VALIDATION_FAILED', {
            status: 422,
            detail: 'Invalid override entries.',
            errors: fieldErrors,
            meta: { errors: unmatchedErrors },
          });
        }
      }

      const signed = await signImageMap(candidates.map((c) => c.crop_image_key));

      let ready = 0;
      let unchanged = 0;
      let blocked = 0;
      let noBasis = 0;

      const rows = candidates.map((c) => {
        const k = `${c.crop_id}:${c.grade}`;
        const overrideEntry = overrideMap.get(k);
        const overridePrice = overrideEntry?.price;

        let proposedCeiling: string | null = null;
        let source: 'PERCENT' | 'MANUAL' | null = null;

        if (overridePrice !== undefined) {
          proposedCeiling = parseMoney(overridePrice);
          source = 'MANUAL';
        } else if (body.mode === 'PERCENT' && pct !== null) {
          if (c.current_ceiling !== null) {
            proposedCeiling = applyPercentChange(parseMoney(c.current_ceiling), pct, cfg.roundingPaise);
            source = 'PERCENT';
          }
        }

        const changeHundredths =
          proposedCeiling !== null && c.current_ceiling !== null
            ? Math.trunc(
                ((toPaise(parseMoney(proposedCeiling)) - toPaise(parseMoney(c.current_ceiling))) * 10000) /
                  toPaise(parseMoney(c.current_ceiling)),
              )
            : null;

        let status:
          | 'READY'
          | 'UNCHANGED'
          | 'NO_BASIS'
          | 'SAME_DATE_EXISTS'
          | 'SCHEDULED_CONFLICT'
          | 'NOT_CHANGED_IN_MANUAL' = 'READY';
        if (c.same_date_exists) {
          status = 'SAME_DATE_EXISTS';
          blocked += 1;
        } else if (c.scheduled_from !== null) {
          status = 'SCHEDULED_CONFLICT';
          blocked += 1;
        } else if (body.mode === 'PERCENT' && overridePrice === undefined && c.current_ceiling === null) {
          status = 'NO_BASIS';
          noBasis += 1;
        } else if (
          proposedCeiling !== null &&
          c.current_ceiling !== null &&
          compareMoney(proposedCeiling, c.current_ceiling) === 0
        ) {
          status = 'UNCHANGED';
          unchanged += 1;
        } else if (body.mode === 'MANUAL' && overridePrice === undefined) {
          status = 'NOT_CHANGED_IN_MANUAL';
        } else {
          ready += 1;
        }

        const retailAbove =
          proposedCeiling !== null
            ? c.active_retails
                .filter((r) => compareMoney(r.price, proposedCeiling!) > 0)
                .map((r) => ({
                  retailPriceId: r.id,
                  price: parseMoney(r.price),
                  effectiveFrom: r.effectiveFrom,
                  effectiveTo: r.effectiveTo,
                }))
            : [];

        const listingsAbove =
          proposedCeiling !== null
            ? c.active_listing_prices.filter((p) => compareMoney(p, proposedCeiling!) > 0).length
            : 0;

        return {
          cropId: c.crop_id,
          cropName: c.crop_name,
          cropNameTa: c.crop_name_ta,
          iconKey: c.crop_icon_key,
          imageUrl: c.crop_image_key ? (signed.get(c.crop_image_key) ?? null) : null,
          categoryId: c.category_id,
          categorySlug: c.category_slug,
          categoryName: c.category_name,
          grade: c.grade,
          basisFairPriceId: c.current_fair_price_id,
          currentCeiling: c.current_ceiling ? parseMoney(c.current_ceiling) : null,
          currentEffectiveFrom: c.current_effective_from,
          proposedCeiling,
          changeHundredths,
          source,
          status,
          scheduledFrom: c.scheduled_from,
          warnings: {
            retailAbove,
            listingsAbove,
            customerPriceFollows: c.active_retails.length === 0,
          },
        };
      });

      return {
        effectiveFrom: body.effectiveFrom,
        mode: body.mode,
        percentHundredths: pct,
        config: cfg,
        rows,
        summary: {
          ready,
          unchanged,
          blocked,
          noBasis,
        },
      };
    },

    async bulkUpsertFairPrices(actor, body, idempotencyKey) {
      const key = requireIdempotencyKey(idempotencyKey);
      const today = getTodayKolkata();

      type BulkValError = { index: number; path: string; field: string; message: string };
      type BulkConflictError = {
        index: number;
        path: string;
        field: string;
        reason: 'SAME_DATE_EXISTS' | 'SCHEDULED_CONFLICT' | 'STALE_BASIS';
        message: string;
        cropId: string;
        grade: string;
        effectiveFrom?: string;
        scheduledFrom?: string;
        expectedBasisFairPriceId?: string | null;
        actualBasisFairPriceId?: string | null;
      };

      const itemSourceOf = (item: BulkUpsertFairPricesBody['items'][number]): 'PERCENT' | 'MANUAL' =>
        item.source ?? (body.mode === 'PERCENT' ? 'PERCENT' : 'MANUAL');

      const preErrors: BulkValError[] = [];
      const seen = new Set<string>();

      body.items.forEach((item, idx) => {
        const itemKey = `${item.cropId}:${item.grade}:${item.effectiveFrom}`;
        if (seen.has(itemKey)) {
          preErrors.push({
            index: idx,
            path: `body.items.${idx}.cropId`,
            field: 'cropId',
            message: `Duplicate entry for crop ${item.cropId} grade ${item.grade} on ${item.effectiveFrom}`,
          });
        }
        seen.add(itemKey);

        if (!isPositiveMoney(item.ceilingPrice)) {
          preErrors.push({
            index: idx,
            path: `body.items.${idx}.ceilingPrice`,
            field: 'ceilingPrice',
            message: 'Ceiling price must be greater than 0 with at most 2 decimal places',
          });
        }

        if (!PRICING_ALLOW_PAST_EFFECTIVE_DATE && item.effectiveFrom < today) {
          preErrors.push({
            index: idx,
            path: `body.items.${idx}.effectiveFrom`,
            field: 'effectiveFrom',
            message: 'Effective date cannot be in the past',
          });
        }
      });

      if (preErrors.length > 0) {
        const fieldErrors: Record<string, string[]> = {};
        for (const e of preErrors) {
          fieldErrors[e.path] = [...(fieldErrors[e.path] ?? []), e.message];
        }
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Bulk fair price validation failed.',
          errors: fieldErrors,
          meta: { errors: preErrors.map(({ index, field, message }) => ({ index, field, message })) },
        });
      }

      return runTx(async (tx) => {
        const idem = await beginIdempotent<any>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: 'pricing.fair_price.bulk_update',
          request: body,
        });
        if (idem.replay) return idem.response;

        const cfg = await repo.getBulkConfig(tx);

        const needsPercentCheck = body.items.some((i) => itemSourceOf(i) === 'PERCENT');
        let pct: number | null = null;
        const valErrors: BulkValError[] = [];
        if (needsPercentCheck) {
          const p = body.percentHundredths;
          if (
            p === undefined ||
            !Number.isSafeInteger(p) ||
            p === 0 ||
            p > cfg.maxIncreasePct * 100 ||
            p < -cfg.maxDecreasePct * 100
          ) {
            valErrors.push({
              index: 0,
              path: 'body.percentHundredths',
              field: 'percentHundredths',
              message: `Must be non-zero integer hundredths between ${-cfg.maxDecreasePct * 100} and ${cfg.maxIncreasePct * 100}.`,
            });
          } else {
            pct = p;
          }
        }

        const previousByKey = new Map<string, BulkApplyFairPriceLockRow | null>();
        const conflictErrors: BulkConflictError[] = [];

        const { cropsById, fairPricesByCropGrade } = await repo.inspectBulkApplyTargets(
          tx,
          body.items.map((i) => i.cropId),
        );

        for (let idx = 0; idx < body.items.length; idx += 1) {
          const item = body.items[idx]!;
          const crop = cropsById.get(item.cropId);
          let cropValid = true;
          if (!crop || !crop.is_active || crop.deleted_at !== null) {
            cropValid = false;
            valErrors.push({
              index: idx,
              path: `body.items.${idx}.cropId`,
              field: 'cropId',
              message: 'Crop does not exist or is inactive.',
            });
          } else if (crop.supported_grades.length > 0 && !crop.supported_grades.includes(item.grade)) {
            cropValid = false;
            valErrors.push({
              index: idx,
              path: `body.items.${idx}.grade`,
              field: 'grade',
              message: `Unsupported grade ${item.grade} for crop.`,
            });
          }

          const existing = fairPricesByCropGrade.get(`${item.cropId}:${item.grade}`) ?? [];

          const sameDate = existing.find((fp) => fp.effective_from === item.effectiveFrom);
          if (sameDate) {
            conflictErrors.push({
              index: idx,
              path: `body.items.${idx}.effectiveFrom`,
              field: 'effectiveFrom',
              reason: 'SAME_DATE_EXISTS',
              message: `A fair price ceiling already starts on ${item.effectiveFrom} for crop ${item.cropId} grade ${item.grade}.`,
              cropId: item.cropId,
              grade: item.grade,
              effectiveFrom: item.effectiveFrom,
            });
          } else {
            const futureRows = existing
              .filter((fp) => fp.effective_from > item.effectiveFrom)
              .sort((a, b) => (a.effective_from < b.effective_from ? -1 : 1));
            if (futureRows.length > 0) {
              conflictErrors.push({
                index: idx,
                path: `body.items.${idx}.effectiveFrom`,
                field: 'effectiveFrom',
                reason: 'SCHEDULED_CONFLICT',
                scheduledFrom: futureRows[0]!.effective_from,
                message: `A scheduled ceiling starts later on ${futureRows[0]!.effective_from}; pick a date on or after it.`,
                cropId: item.cropId,
                grade: item.grade,
              });
            }
          }

          const current = findActiveInWindow(existing, item.effectiveFrom);
          previousByKey.set(`${item.cropId}:${item.grade}:${item.effectiveFrom}`, current);

          if (item.basisFairPriceId !== undefined) {
            const actualBasisId = current?.id ?? null;
            if (actualBasisId !== item.basisFairPriceId) {
              conflictErrors.push({
                index: idx,
                path: `body.items.${idx}.basisFairPriceId`,
                field: 'basisFairPriceId',
                reason: 'STALE_BASIS',
                message: 'Stale basis: the active ceiling changed before you applied.',
                cropId: item.cropId,
                grade: item.grade,
                expectedBasisFairPriceId: item.basisFairPriceId,
                actualBasisFairPriceId: actualBasisId,
              });
            }
          }

          const effectiveSource = itemSourceOf(item);
          if (effectiveSource === 'PERCENT' && cropValid) {
            if (!current) {
              valErrors.push({
                index: idx,
                path: `body.items.${idx}.ceilingPrice`,
                field: 'ceilingPrice',
                message: 'No baseline ceiling exists for percentage mode.',
              });
            } else if (pct !== null) {
              const expected = applyPercentChange(parseMoney(current.ceiling_price), pct, cfg.roundingPaise);
              if (parseMoney(item.ceilingPrice) !== expected) {
                valErrors.push({
                  index: idx,
                  path: `body.items.${idx}.ceilingPrice`,
                  field: 'ceilingPrice',
                  message: `Expected ${expected} from ${pct} bps.`,
                });
              }
            }
          }
        }

        if (valErrors.length > 0) {
          const fieldErrors: Record<string, string[]> = {};
          for (const e of valErrors) {
            fieldErrors[e.path] = [...(fieldErrors[e.path] ?? []), e.message];
          }
          throw new AppError('VALIDATION_FAILED', {
            status: 422,
            detail: valErrors.some((e) => e.field === 'percentHundredths')
              ? `Percentage adjustment must be a non-zero integer basis between -${cfg.maxDecreasePct}% and +${cfg.maxIncreasePct}%.`
              : 'Bulk fair price validation failed.',
            errors: fieldErrors,
            meta: { errors: valErrors.map(({ index, field, message }) => ({ index, field, message })) },
          });
        }

        if (conflictErrors.length > 0) {
          const fieldErrors: Record<string, string[]> = {};
          for (const e of conflictErrors) {
            fieldErrors[e.path] = [...(fieldErrors[e.path] ?? []), e.message];
          }
          const first = conflictErrors[0]!;
          throw new AppError('CONFLICT', {
            status: 409,
            detail: first.message,
            errors: fieldErrors,
            meta: {
              reason: first.reason,
              cropId: first.cropId,
              grade: first.grade,
              ...(first.effectiveFrom !== undefined ? { effectiveFrom: first.effectiveFrom } : {}),
              ...(first.scheduledFrom !== undefined ? { scheduledFrom: first.scheduledFrom } : {}),
              errors: conflictErrors.map((c) => ({
                index: c.index,
                field: c.field,
                reason: c.reason,
                message: c.message,
                cropId: c.cropId,
                grade: c.grade,
                ...(c.effectiveFrom !== undefined ? { effectiveFrom: c.effectiveFrom } : {}),
                ...(c.scheduledFrom !== undefined ? { scheduledFrom: c.scheduledFrom } : {}),
              })),
            },
          });
        }

        const batchId = crypto.randomUUID();
        const createdItems: FairPriceRow[] = [];
        const allAffectedRetail = new Map<string, RetailPriceRow>();

        try {
          for (const item of body.items) {
            const note = item.notes ?? body.note;
            const prev =
              previousByKey.get(`${item.cropId}:${item.grade}:${item.effectiveFrom}`) ?? null;
            const itemSource = itemSourceOf(item);

            const { fairPrice, affectedRetailPrices } = await repo.createFairPrice(
              tx,
              {
                cropId: item.cropId,
                grade: item.grade,
                ceilingPrice: item.ceilingPrice,
                frequency: item.frequency,
                effectiveFrom: item.effectiveFrom,
                ...(note !== undefined ? { notes: note } : {}),
              },
              actor.userId,
            );

            for (const rp of affectedRetailPrices) {
              allAffectedRetail.set(rp.id, rp);
            }

            await writeAuditLog(tx, {
              actorId: actor.userId,
              ...(actor.roles[0]?.code ? { actorRole: actor.roles[0].code } : {}),
              actionCode: 'pricing.fair_price.bulk_update',
              entityType: 'fair_price',
              entityId: fairPrice.id,
              ...(prev
                ? {
                    before: {
                      fairPriceId: prev.id,
                      ceilingPrice: prev.ceiling_price,
                      effectiveFrom: prev.effective_from,
                    },
                  }
                : {}),
              after: {
                batchId,
                cropId: fairPrice.crop_id,
                grade: fairPrice.grade,
                ceilingPrice: fairPrice.ceiling_price,
                effectiveFrom: fairPrice.effective_from,
                source: itemSource,
                ...(pct !== null ? { percentHundredths: pct } : {}),
                ...(note !== undefined ? { note } : {}),
              },
              changedFields: ['ceiling_price', 'effective_from'],
            });

            createdItems.push(fairPrice);
          }

          await writeAuditLog(tx, {
            actorId: actor.userId,
            ...(actor.roles[0]?.code ? { actorRole: actor.roles[0].code } : {}),
            actionCode: 'pricing.fair_price.bulk_update',
            entityType: 'fair_price_batch',
            entityId: batchId,
            after: {
              batchId,
              count: createdItems.length,
              mode: body.mode,
              ...(pct !== null ? { percentHundredths: pct } : {}),
              effectiveFrom: body.items[0]!.effectiveFrom,
              ...(body.note !== undefined ? { note: body.note } : {}),
            },
            changedFields: ['ceiling_price', 'effective_from'],
          });
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          // Races and check/exclusion violations must surface as 409 CONFLICT, never 500.
          if (pgErr.code === '23505' || pgErr.code === '23P01' || pgErr.code === '23514') {
            throw new AppError('CONFLICT', {
              status: 409,
              detail: 'A fair price ceiling for one of the items already conflicts with an existing window.',
              cause: err,
            });
          }
          if (pgErr.code === '23503') {
            throw new AppError('VALIDATION_FAILED', {
              status: 422,
              detail: 'One or more referenced crops do not exist.',
              cause: err,
            });
          }
          throw err;
        }

        const affectedList = [...allAffectedRetail.values()].map(mapRetailPriceResponse);

        const response = {
          batchId,
          applied: createdItems.length,
          items: createdItems.map((row) => mapFairPriceResponse(row, null)),
          affectedRetailPrices: affectedList,
        };
        await idem.complete(response);
        return response;
      });
    },

    async getFairPriceHistory(query) {
      const { items, nextCursor, hasMore } = await repo.getFairPriceHistory(pool, {
        cropId: query.cropId,
        ...(query.grade !== undefined ? { grade: query.grade } : {}),
        ...(query.from !== undefined ? { from: query.from } : {}),
        ...(query.to !== undefined ? { to: query.to } : {}),
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        limit: query.limit,
      });

      const signed = await signImageMap(items.map((r) => r.crop_image_key));
      return {
        items: items.map((row) =>
          mapFairPriceResponse(row, row.crop_image_key ? (signed.get(row.crop_image_key) ?? null) : null),
        ),
        page: { nextCursor, hasMore },
      };
    },

    async listRetailPrices(query) {
      const effectiveOn = getTodayKolkata();
      const { items, nextCursor, hasMore } = await repo.listRetailPrices(pool, {
        ...(query.cropId !== undefined ? { cropId: query.cropId } : {}),
        ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}),
        ...(query.grade !== undefined ? { grade: query.grade } : {}),
        effectiveOn,
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        limit: query.limit,
      });

      return {
        items: items.map(mapRetailPriceResponse),
        page: { nextCursor, hasMore },
      };
    },

    async createRetailPrice(actor, body, idempotencyKey) {
      const key = requireIdempotencyKey(idempotencyKey);

      // Refuse, never round, a sub-paise price: "100.005" compared equal to a
      // 100.00 ceiling through a float and NUMERIC(12,2) then stored 100.01.
      if (!isPositiveMoney(body.price)) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'Retail price must be greater than 0 with at most 2 decimal places.',
          errors: { 'body.price': ['Must be greater than 0 with at most 2 decimal places.'] },
        });
      }

      return runTx(async (tx) => {
        const idem = await beginIdempotent<any>(idempotency, tx, {
          actorUserId: actor.userId,
          key,
          operation: 'pricing.retail_price.set',
          request: body,
        });
        if (idem.replay) return idem.response;

        const ceiling = await repo.findEffectiveFairPrice(
          tx,
          body.cropId,
          body.grade,
          body.effectiveFrom,
        );

        if (ceiling === null) {
          throw new AppError('NOT_FOUND', {
            detail: `No fair price ceiling in effect for this crop and grade on ${body.effectiveFrom}.`,
          });
        }

        // BR-09a: Retail price must not exceed fair price ceiling
        if (compareMoney(body.price, ceiling.ceiling_price) > 0) {
          throw new AppError('PRICE_ABOVE_CEILING', {
            status: 422,
            detail: `Retail price (${body.price}) cannot exceed the fair price ceiling (${ceiling.ceiling_price}).`,
            meta: {
              ceilingPrice: parseMoney(ceiling.ceiling_price),
              attemptedPrice: parseMoney(body.price),
            },
          });
        }

        try {
          const row = await repo.createRetailPrice(
            tx,
            {
              cropId: body.cropId,
              grade: body.grade,
              price: body.price,
              ...(body.markupPct !== undefined ? { markupPct: body.markupPct } : {}),
              gstInclusive: body.gstInclusive,
              effectiveFrom: body.effectiveFrom,
            },
            ceiling.id,
            actor.userId,
          );

          await writeAuditLog(tx, {
            actorId: actor.userId,
            ...(actor.roles[0]?.code ? { actorRole: actor.roles[0].code } : {}),
            actionCode: 'pricing.retail_price.set',
            entityType: 'retail_price',
            entityId: row.id,
            after: {
              cropId: row.crop_id,
              grade: row.grade,
              price: row.price,
              fairPriceId: ceiling.id,
              effectiveFrom: row.effective_from,
            },
            changedFields: ['price', 'effective_from'],
          });

          const response = mapRetailPriceResponse(row);
          await idem.complete(response);
          return response;
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          // Races and check/exclusion violations must surface as 409 CONFLICT, never 500.
          if (pgErr.code === '23505' || pgErr.code === '23P01' || pgErr.code === '23514') {
            throw new AppError('CONFLICT', {
              status: 409,
              detail: 'A retail price for this crop, grade, and effective window already exists.',
              cause: err,
            });
          }
          if (pgErr.code === '23503') {
            throw new AppError('VALIDATION_FAILED', {
              status: 422,
              detail: 'Referenced crop does not exist.',
              cause: err,
            });
          }
          throw err;
        }
      });
    },
  };
}

export const pricingService = createPricingService();
