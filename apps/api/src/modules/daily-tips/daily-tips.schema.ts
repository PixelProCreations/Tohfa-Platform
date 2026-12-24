/**
 * daily-tips — Zod schemas (BR-355). Must match docs/openapi.yaml (`DailyTipAdmin`,
 * `DailyTipCreateRequest`, `DailyTipUpdateRequest`, `FarmerDailyTip`) exactly.
 */
import { z } from 'zod';

/** BR-355: the length caps of a card; the migration (0282) repeats them as CHECKs. */
export const DAILY_TIP_TITLE_MAX = 120;
export const DAILY_TIP_BODY_MAX = 600;

/**
 * BR-355b: the most tips a farmer is sent at once. A response-size guard of the same kind as the
 * learning-hub list limits, not a business threshold.
 */
export const FARMER_DAILY_TIPS_MAX = 10;

export const dailyTipIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();
export type DailyTipIdParams = z.infer<typeof dailyTipIdParams>;

const title = z.string().trim().min(1).max(DAILY_TIP_TITLE_MAX);
const body = z.string().trim().min(1).max(DAILY_TIP_BODY_MAX);
const sortOrder = z.number().int().min(0).max(1_000_000);

export const createDailyTipBody = z
  .object({
    title,
    body,
    titleTa: title.nullable().optional(),
    bodyTa: body.nullable().optional(),
    imageUploadId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    sortOrder: sortOrder.optional(),
  })
  .strict();
export type CreateDailyTipBody = z.infer<typeof createDailyTipBody>;

/** Partial of the create body; `null` clears an optional field (`imageUploadId: null` removes the photo). */
export const updateDailyTipBody = z
  .object({
    title: title.optional(),
    body: body.optional(),
    titleTa: title.nullable().optional(),
    bodyTa: body.nullable().optional(),
    imageUploadId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    sortOrder: sortOrder.optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field must be provided.',
  });
export type UpdateDailyTipBody = z.infer<typeof updateDailyTipBody>;

export const dailyTipAdmin = z
  .object({
    id: z.string().uuid(),
    title: z.string(),
    body: z.string(),
    titleTa: z.string().nullable(),
    bodyTa: z.string().nullable(),
    imageUrl: z.string().url().nullable(),
    imageUploadId: z.string().uuid().nullable(),
    isActive: z.boolean(),
    sortOrder: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type DailyTipAdmin = z.infer<typeof dailyTipAdmin>;

export const dailyTipAdminListResponse = z.object({ items: z.array(dailyTipAdmin) }).strict();
export type DailyTipAdminListResponse = z.infer<typeof dailyTipAdminListResponse>;

/**
 * BR-355: what a farmer is sent. An allow-list (CLAUDE.md 2.5): no upload id, no author, no
 * active flag, no timestamps.
 */
export const farmerDailyTip = z
  .object({
    id: z.string().uuid(),
    title: z.string(),
    body: z.string(),
    titleTa: z.string().nullable(),
    bodyTa: z.string().nullable(),
    imageUrl: z.string().url().nullable(),
  })
  .strict();
export type FarmerDailyTip = z.infer<typeof farmerDailyTip>;

export const farmerDailyTipListResponse = z.object({ items: z.array(farmerDailyTip) }).strict();
export type FarmerDailyTipListResponse = z.infer<typeof farmerDailyTipListResponse>;
