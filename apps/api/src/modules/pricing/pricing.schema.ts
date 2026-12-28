import { z } from 'zod';
import {
  CURSOR_TAGS,
  decodePricingHistoryCursor,
  decodePricingListCursor,
} from '../../http/keysetCursor.js';

const moneyRegex = /^\d+(\.\d{1,2})?$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const gradeEnum = z.enum(['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT']);
export type GradeEnum = z.infer<typeof gradeEnum>;

export const sellableGradeEnum = z.enum(['GRADE_1', 'GRADE_2', 'GRADE_3']);
export type SellableGradeEnum = z.infer<typeof sellableGradeEnum>;

function opaqueCursorSchema(validate: (raw: string) => boolean) {
  return z
    .string()
    .min(1)
    .refine(validate, { message: 'Invalid cursor.' })
    .optional();
}

export const listFairPricesQuery = z.object({
  cropId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  grade: gradeEnum.optional(),
  effectiveOn: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }).optional(),
  cursor: opaqueCursorSchema((c) => decodePricingListCursor(CURSOR_TAGS.pricingFair, c) !== null),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListFairPricesQuery = z.infer<typeof listFairPricesQuery>;

export const fairPriceCreateSchema = z.object({
  cropId: z.string().uuid(),
  grade: gradeEnum,
  ceilingPrice: z.string().regex(moneyRegex, { message: 'Must be a valid decimal amount' }),
  frequency: z.enum(['DAILY', 'WEEKLY']).default('WEEKLY'),
  effectiveFrom: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }),
  notes: z.string().max(300).optional(),
});
export type FairPriceCreate = z.infer<typeof fairPriceCreateSchema>;

export const bulkPreviewFairPricesBody = z
  .object({
    effectiveFrom: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }),
    mode: z.enum(['PERCENT', 'MANUAL']),
    percentHundredths: z.number().int().optional(),
    filter: z
      .object({
        categoryIds: z.array(z.string().uuid()).max(20).optional(),
        cropIds: z.array(z.string().uuid()).max(500).optional(),
        grades: z.array(sellableGradeEnum).optional(),
      })
      .strict()
      .optional(),
    overrides: z
      .array(
        z
          .object({
            cropId: z.string().uuid(),
            grade: sellableGradeEnum,
            ceilingPrice: z.string().regex(moneyRegex, { message: 'Must be a valid decimal amount' }),
          })
          .strict(),
      )
      .max(500)
      .optional(),
  })
  .strict();
export type BulkPreviewFairPricesBody = z.infer<typeof bulkPreviewFairPricesBody>;

export const bulkFairPriceItemSchema = z.object({
  cropId: z.string().uuid(),
  grade: sellableGradeEnum,
  ceilingPrice: z.string().regex(moneyRegex, { message: 'Must be a valid decimal amount' }),
  frequency: z.enum(['DAILY', 'WEEKLY']).default('WEEKLY'),
  effectiveFrom: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }),
  notes: z.string().max(300).optional(),
  basisFairPriceId: z.string().uuid().nullable().optional(),
  source: z.enum(['PERCENT', 'MANUAL']).optional(),
});
export type BulkFairPriceItem = z.infer<typeof bulkFairPriceItemSchema>;

export const bulkUpsertFairPricesBody = z.object({
  mode: z.enum(['PERCENT', 'MANUAL']).default('MANUAL'),
  percentHundredths: z.number().int().optional(),
  note: z.string().max(300).optional(),
  items: z.array(bulkFairPriceItemSchema).min(1).max(500),
});
export type BulkUpsertFairPricesBody = z.infer<typeof bulkUpsertFairPricesBody>;

export const getFairPriceHistoryQuery = z.object({
  cropId: z.string().uuid(),
  grade: gradeEnum.optional(),
  from: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }).optional(),
  to: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }).optional(),
  cursor: opaqueCursorSchema((c) => decodePricingHistoryCursor(CURSOR_TAGS.pricingHistory, c) !== null),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type GetFairPriceHistoryQuery = z.infer<typeof getFairPriceHistoryQuery>;

export const listRetailPricesQuery = z.object({
  cropId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  grade: gradeEnum.optional(),
  cursor: opaqueCursorSchema((c) => decodePricingListCursor(CURSOR_TAGS.pricingRetail, c) !== null),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListRetailPricesQuery = z.infer<typeof listRetailPricesQuery>;

export const retailPriceCreateSchema = z.object({
  cropId: z.string().uuid(),
  grade: gradeEnum,
  price: z.string().regex(moneyRegex, { message: 'Must be a valid decimal amount' }),
  markupPct: z.number().min(0).max(200).optional(),
  gstInclusive: z.boolean().default(true),
  effectiveFrom: z.string().regex(dateRegex, { message: 'Must be YYYY-MM-DD' }),
});
export type RetailPriceCreate = z.infer<typeof retailPriceCreateSchema>;
