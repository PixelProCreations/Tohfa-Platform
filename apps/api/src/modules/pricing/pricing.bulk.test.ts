/**
 * BR-281 / BR-282 unit tests using createPricingService with a mocked PricingRepo
 * (no database pool or Express app). Route-level RBAC 403 tests live in pricing.test.ts.
 */
import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { anActor } from '../../test/factories.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import type {
  BulkApplyCropInfo,
  BulkApplyFairPriceLockRow,
  BulkPreviewCandidateRow,
  FairPriceRow,
  PricingRepo,
  RetailPriceRow,
} from './pricing.repo.js';
import { bulkPreviewFairPricesBody } from './pricing.schema.js';
import { createPricingService, getTodayKolkata } from './pricing.service.js';

const CROP_A = '11111111-1111-4111-8111-111111111111';
const CROP_B = '22222222-2222-4222-8222-222222222222';
const CROP_MISSING = '33333333-3333-4333-8333-333333333333';
const FP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

function makeFakeRepo(overrides: {
  candidates?: BulkPreviewCandidateRow[];
  cropsById?: Map<string, BulkApplyCropInfo>;
  fairPricesByCropGrade?: Map<string, BulkApplyFairPriceLockRow[]>;
  createFairPrice?: PricingRepo['createFairPrice'];
} = {}) {
  const createSpy = vi.fn<PricingRepo['createFairPrice']>(async (_db, input, setBy) => {
    const fp: FairPriceRow = {
      id: crypto.randomUUID(),
      crop_id: input.cropId,
      crop_name: 'Carrot',
      crop_image_key: 'crops/carrot.png',
      grade: input.grade,
      ceiling_price: input.ceilingPrice,
      frequency: input.frequency,
      effective_from: input.effectiveFrom,
      effective_to: null,
      set_by: setBy,
      notes: input.notes ?? null,
      created_at: new Date(),
    };
    return { fairPrice: fp, affectedRetailPrices: [] as RetailPriceRow[] };
  });

  const repo: PricingRepo = {
    findEffectiveFairPrice: async () => null,
    listFairPrices: async () => ({ items: [], nextCursor: null, hasMore: false }),
    createFairPrice: overrides.createFairPrice ?? createSpy,
    getFairPriceHistory: async () => ({ items: [], nextCursor: null, hasMore: false }),
    listRetailPrices: async () => ({ items: [], nextCursor: null, hasMore: false }),
    createRetailPrice: async () => {
      throw new Error('unused');
    },
    getBulkConfig: async () => ({ roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 }),
    previewBulkCandidates: async () => overrides.candidates ?? [],
    inspectBulkApplyTargets: async () => ({
      cropsById: overrides.cropsById ?? new Map(),
      fairPricesByCropGrade: overrides.fairPricesByCropGrade ?? new Map(),
    }),
  };

  return { repo, createSpy };
}

describe('BR-281: bulk preview & apply unit tests (mocked repo)', () => {
  const today = getTodayKolkata();
  const yesterday = addDays(today, -1);
  const fakeTx = async <T>(fn: (tx: Executor) => Promise<T>) =>
    fn({ query: async () => ({ rows: [{ id: 'audit-1' }] }) } as unknown as Executor);
  const actor = anActor({ roles: [{ code: 'SUPER_ADMIN' }] });

  it('BR-281e: single createFairPrice refuses 0.00 and 1.005 with 422 without hitting repo', async () => {
    const { repo, createSpy } = makeFakeRepo();
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    for (const bad of ['0.00', '1.005']) {
      await expect(
        service.createFairPrice(
          actor,
          { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: bad, frequency: 'WEEKLY', effectiveFrom: today },
          crypto.randomUUID(),
        ),
      ).rejects.toThrow(expect.objectContaining({ status: 422, code: 'VALIDATION_FAILED' }));
    }
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('BR-281i (F2): item with source=PERCENT, wrong ceilingPrice and no mode -> 422 on body.items.<i>.ceilingPrice', async () => {
    const cropsById = new Map<string, BulkApplyCropInfo>([
      [CROP_A, { id: CROP_A, is_active: true, deleted_at: null, supported_grades: ['GRADE_1'] }],
    ]);
    const fairPricesByCropGrade = new Map<string, BulkApplyFairPriceLockRow[]>([
      [
        `${CROP_A}:GRADE_1`,
        [{ id: FP_A, crop_id: CROP_A, grade: 'GRADE_1', ceiling_price: '100.00', effective_from: yesterday, effective_to: null }],
      ],
    ]);
    const { repo } = makeFakeRepo({ cropsById, fairPricesByCropGrade });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    await expect(
      service.bulkUpsertFairPrices(
        actor,
        {
          mode: 'MANUAL', // schema default when client omits mode
          percentHundredths: 500,
          items: [
            {
              cropId: CROP_A,
              grade: 'GRADE_1',
              ceilingPrice: '999.00',
              frequency: 'WEEKLY',
              effectiveFrom: today,
              basisFairPriceId: FP_A,
              source: 'PERCENT',
            },
          ],
        },
        crypto.randomUUID(),
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        code: 'VALIDATION_FAILED',
        errors: expect.objectContaining({ 'body.items.0.ceilingPrice': expect.any(Array) }),
      }),
    );
  });

  it('BR-281i (F2): item with source=PERCENT and no percentHundredths -> 422 on body.percentHundredths', async () => {
    const cropsById = new Map<string, BulkApplyCropInfo>([
      [CROP_A, { id: CROP_A, is_active: true, deleted_at: null, supported_grades: ['GRADE_1'] }],
    ]);
    const { repo } = makeFakeRepo({ cropsById });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    await expect(
      service.bulkUpsertFairPrices(
        actor,
        {
          mode: 'MANUAL',
          items: [
            {
              cropId: CROP_A,
              grade: 'GRADE_1',
              ceilingPrice: '105.00',
              frequency: 'WEEKLY',
              effectiveFrom: today,
              source: 'PERCENT',
            },
          ],
        },
        crypto.randomUUID(),
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        code: 'VALIDATION_FAILED',
        errors: expect.objectContaining({ 'body.percentHundredths': expect.any(Array) }),
      }),
    );
  });

  it('BR-281i (F2): mode=MANUAL with one source=PERCENT item still rechecks that item against baseline', async () => {
    const cropsById = new Map<string, BulkApplyCropInfo>([
      [CROP_A, { id: CROP_A, is_active: true, deleted_at: null, supported_grades: ['GRADE_1', 'GRADE_2'] }],
    ]);
    const fairPricesByCropGrade = new Map<string, BulkApplyFairPriceLockRow[]>([
      [
        `${CROP_A}:GRADE_1`,
        [{ id: FP_A, crop_id: CROP_A, grade: 'GRADE_1', ceiling_price: '100.00', effective_from: yesterday, effective_to: null }],
      ],
      [
        `${CROP_A}:GRADE_2`,
        [{ id: FP_B, crop_id: CROP_A, grade: 'GRADE_2', ceiling_price: '80.00', effective_from: yesterday, effective_to: null }],
      ],
    ]);
    const { repo, createSpy } = makeFakeRepo({ cropsById, fairPricesByCropGrade });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    await expect(
      service.bulkUpsertFairPrices(
        actor,
        {
          mode: 'MANUAL',
          percentHundredths: 1000,
          items: [
            {
              cropId: CROP_A,
              grade: 'GRADE_1',
              ceilingPrice: '112.00',
              frequency: 'WEEKLY',
              effectiveFrom: today,
              source: 'MANUAL',
            },
            {
              cropId: CROP_A,
              grade: 'GRADE_2',
              ceilingPrice: '99.00', // expected 88.00 (+10%)
              frequency: 'WEEKLY',
              effectiveFrom: today,
              source: 'PERCENT',
            },
          ],
        },
        crypto.randomUUID(),
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        errors: expect.objectContaining({ 'body.items.1.ceilingPrice': expect.any(Array) }),
      }),
    );
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('BR-281j (F3): validation errors return 422 first across rows; when only 409 conflicts remain, one 409 carries errors & meta.errors for all bad rows and createFairPrice is never called', async () => {
    const cropsById = new Map<string, BulkApplyCropInfo>([
      [CROP_A, { id: CROP_A, is_active: true, deleted_at: null, supported_grades: ['GRADE_1', 'GRADE_2'] }],
      [CROP_B, { id: CROP_B, is_active: true, deleted_at: null, supported_grades: ['GRADE_1'] }],
    ]);
    const fairPricesByCropGrade = new Map<string, BulkApplyFairPriceLockRow[]>([
      // CROP_A GRADE_1 -> valid replacement on today (started yesterday)
      [
        `${CROP_A}:GRADE_1`,
        [{ id: FP_A, crop_id: CROP_A, grade: 'GRADE_1', ceiling_price: '100.00', effective_from: yesterday, effective_to: null }],
      ],
      // CROP_A GRADE_2 -> already starts today (SAME_DATE_EXISTS)
      [
        `${CROP_A}:GRADE_2`,
        [{ id: FP_B, crop_id: CROP_A, grade: 'GRADE_2', ceiling_price: '90.00', effective_from: today, effective_to: null }],
      ],
      // CROP_B GRADE_1 -> active ceiling id differs from expected stale basis
      [
        `${CROP_B}:GRADE_1`,
        [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', crop_id: CROP_B, grade: 'GRADE_1', ceiling_price: '80.00', effective_from: yesterday, effective_to: null }],
      ],
    ]);
    const { repo, createSpy } = makeFakeRepo({ cropsById, fairPricesByCropGrade });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    // Step 1: 4 items with row 1 unknown crop + rows 2 & 3 failing 409 -> 422 first
    await expect(
      service.bulkUpsertFairPrices(
        actor,
        {
          mode: 'MANUAL',
          items: [
            { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_A, source: 'MANUAL' },
            { cropId: CROP_MISSING, grade: 'GRADE_1', ceilingPrice: '50.00', frequency: 'WEEKLY', effectiveFrom: today, source: 'MANUAL' },
            { cropId: CROP_A, grade: 'GRADE_2', ceilingPrice: '95.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_B, source: 'MANUAL' },
            { cropId: CROP_B, grade: 'GRADE_1', ceilingPrice: '85.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_B, source: 'MANUAL' },
          ],
        },
        crypto.randomUUID(),
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        errors: expect.objectContaining({ 'body.items.1.cropId': expect.any(Array) }),
      }),
    );
    expect(createSpy).not.toHaveBeenCalled();

    // Step 2: fix row 1 -> one 409 with BOTH row 2 (SAME_DATE_EXISTS) and row 3 (STALE_BASIS) in errors and meta.errors
    await expect(
      service.bulkUpsertFairPrices(
        actor,
        {
          mode: 'MANUAL',
          items: [
            { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_A, source: 'MANUAL' },
            { cropId: CROP_A, grade: 'GRADE_2', ceilingPrice: '95.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_B, source: 'MANUAL' },
            { cropId: CROP_B, grade: 'GRADE_1', ceilingPrice: '85.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_B, source: 'MANUAL' },
          ],
        },
        crypto.randomUUID(),
      ),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 409,
        code: 'CONFLICT',
        errors: expect.objectContaining({
          'body.items.1.effectiveFrom': expect.any(Array),
          'body.items.2.basisFairPriceId': expect.any(Array),
        }),
        meta: expect.objectContaining({
          reason: 'SAME_DATE_EXISTS',
          errors: expect.arrayContaining([
            expect.objectContaining({ index: 1, reason: 'SAME_DATE_EXISTS' }),
            expect.objectContaining({ index: 2, reason: 'STALE_BASIS' }),
          ]),
        }),
      }),
    );
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('BR-281k (F4): strict preview schema rejects unknown keys, array overflow, non-int percent, and unknown/duplicate overrides with errors map', async () => {
    expect(
      bulkPreviewFairPricesBody.safeParse({ effectiveFrom: today, mode: 'MANUAL', extraKey: 1 }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'MANUAL',
        filter: { categoryIds: [CROP_A], unknownFilterKey: true },
      }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'MANUAL',
        overrides: [{ cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '50.00', bogus: 'x' }],
      }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'PERCENT',
        percentHundredths: 125.5,
      }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'MANUAL',
        filter: { categoryIds: Array.from({ length: 21 }, () => CROP_A) },
      }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'MANUAL',
        filter: { cropIds: Array.from({ length: 501 }, () => CROP_A) },
      }).success,
    ).toBe(false);
    expect(
      bulkPreviewFairPricesBody.safeParse({
        effectiveFrom: today,
        mode: 'MANUAL',
        overrides: Array.from({ length: 501 }, () => ({ cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '10.00' })),
      }).success,
    ).toBe(false);

    const candidates: BulkPreviewCandidateRow[] = [
      {
        crop_id: CROP_A,
        crop_name: 'Carrot',
        crop_name_ta: null,
        crop_image_key: null,
        crop_icon_key: null,
        category_id: CROP_B,
        category_slug: 'roots',
        category_name: 'Roots',
        grade: 'GRADE_1',
        current_fair_price_id: FP_A,
        current_ceiling: '100.00',
        current_effective_from: yesterday,
        same_date_exists: false,
        scheduled_from: null,
        active_retails: [],
        active_listing_prices: [],
      },
    ];
    const { repo } = makeFakeRepo({ candidates });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    // Duplicate override returns 422 with errors map
    await expect(
      service.previewBulkFairPrices({
        effectiveFrom: today,
        mode: 'MANUAL',
        overrides: [
          { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '110.00' },
          { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '115.00' },
        ],
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        errors: expect.objectContaining({ 'body.overrides.1.cropId': expect.any(Array) }),
      }),
    );

    // Override not matching any active/filtered candidate row fails 422 with errors map (never silently ignored)
    await expect(
      service.previewBulkFairPrices({
        effectiveFrom: today,
        mode: 'MANUAL',
        overrides: [{ cropId: CROP_MISSING, grade: 'GRADE_2', ceilingPrice: '110.00' }],
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        status: 422,
        errors: expect.objectContaining({ 'body.overrides.0.cropId': expect.any(Array) }),
      }),
    );
  });

  it('BR-281l (F5.2): single createFairPrice & bulkUpsertFairPrices return imageUrl: null (including on replay) and never invoke signer on writes', async () => {
    const cropsById = new Map<string, BulkApplyCropInfo>([
      [CROP_A, { id: CROP_A, is_active: true, deleted_at: null, supported_grades: ['GRADE_1'] }],
    ]);
    const fairPricesByCropGrade = new Map<string, BulkApplyFairPriceLockRow[]>([
      [
        `${CROP_A}:GRADE_1`,
        [{ id: FP_A, crop_id: CROP_A, grade: 'GRADE_1', ceiling_price: '100.00', effective_from: yesterday, effective_to: null }],
      ],
    ]);
    const { repo } = makeFakeRepo({ cropsById, fairPricesByCropGrade });
    const signer = vi.fn(async () => 'https://signed.example/carrot.png');
    const idem = createInMemoryIdempotencyStore();
    const service = createPricingService(repo, fakeTx, idem, signer);

    const k1 = crypto.randomUUID();
    const single1 = (await service.createFairPrice(
      actor,
      { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today },
      k1,
    )) as { imageUrl: string | null };
    const singleReplay = (await service.createFairPrice(
      actor,
      { cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today },
      k1,
    )) as { imageUrl: string | null };
    expect(single1.imageUrl).toBeNull();
    expect(singleReplay.imageUrl).toBeNull();

    const k2 = crypto.randomUUID();
    const bulk1 = (await service.bulkUpsertFairPrices(
      actor,
      {
        mode: 'MANUAL',
        items: [{ cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '108.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_A, source: 'MANUAL' }],
      },
      k2,
    )) as { items: Array<{ imageUrl: string | null }> };
    const bulkReplay = (await service.bulkUpsertFairPrices(
      actor,
      {
        mode: 'MANUAL',
        items: [{ cropId: CROP_A, grade: 'GRADE_1', ceilingPrice: '108.00', frequency: 'WEEKLY', effectiveFrom: today, basisFairPriceId: FP_A, source: 'MANUAL' }],
      },
      k2,
    )) as { items: Array<{ imageUrl: string | null }> };
    expect(bulk1.items[0]!.imageUrl).toBeNull();
    expect(bulkReplay.items[0]!.imageUrl).toBeNull();
    expect(signer).not.toHaveBeenCalled();
  });

  it('BR-281c (F6.2): preview marks UNCHANGED when rounding matches current ceiling and does not count it as ready', async () => {
    const candidates: BulkPreviewCandidateRow[] = [
      {
        crop_id: CROP_A,
        crop_name: 'Carrot',
        crop_name_ta: null,
        crop_image_key: null,
        crop_icon_key: null,
        category_id: CROP_B,
        category_slug: 'roots',
        category_name: 'Roots',
        grade: 'GRADE_1',
        current_fair_price_id: FP_A,
        current_ceiling: '10.00',
        current_effective_from: yesterday,
        same_date_exists: false,
        scheduled_from: null,
        active_retails: [],
        active_listing_prices: [],
      },
    ];
    const { repo } = makeFakeRepo({ candidates });
    const service = createPricingService(repo, fakeTx, createInMemoryIdempotencyStore());

    // +1% of 10.00 -> 10.10 -> rounded to nearest rupee (100 paise) -> 10.00 === current -> UNCHANGED
    const res = (await service.previewBulkFairPrices({
      effectiveFrom: today,
      mode: 'PERCENT',
      percentHundredths: 100,
    })) as { rows: Array<{ status: string }>; summary: { ready: number; unchanged: number } };

    expect(res.rows[0]!.status).toBe('UNCHANGED');
    expect(res.summary.unchanged).toBe(1);
    expect(res.summary.ready).toBe(0);
  });
});
