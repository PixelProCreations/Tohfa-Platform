import { z } from 'zod';
import { shortfallReasons } from '../purchase-orders/purchase-orders.schema.js';

export const gradeEnum = z.enum(['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT']);
export type Grade = z.infer<typeof gradeEnum>;

export const listingStatusEnum = z.enum([
  'DRAFT',
  'PENDING_APPROVAL',
  'COUNTER_OFFERED',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
  // BR-335: the delivery was checked and its purchase order raised.
  'FULFILLED',
]);
export type ListingStatus = z.infer<typeof listingStatusEnum>;

const quantityRegex = /^\d+(\.\d{1,3})?$/;
const moneyRegex = /^\d+(\.\d{1,2})?$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createListingBody = z.object({
  cropId: z.string().uuid(),
  grade: gradeEnum,
  quantityKg: z.string().regex(quantityRegex, 'Quantity must be a positive decimal up to 3 decimal places'),
  askingPricePerKg: z.string().regex(moneyRegex, 'Price must be a positive decimal up to 2 decimal places'),
  farmId: z.string().uuid().optional(),
  availableFrom: z.string().regex(dateRegex, 'Date must be in YYYY-MM-DD format').optional(),
  photos: z.array(z.string().url()).max(5).optional(),
});
export type CreateListingBody = z.infer<typeof createListingBody>;

export const updateListingBody = z.object({
  quantityKg: z.string().regex(quantityRegex).optional(),
  askingPricePerKg: z.string().regex(moneyRegex).optional(),
  availableFrom: z.string().regex(dateRegex).optional(),
  photos: z.array(z.string().url()).max(5).optional(),
  version: z.number().int().positive().optional(),
});
export type UpdateListingBody = z.infer<typeof updateListingBody>;

export const listListingsQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: listingStatusEnum.optional(),
});
export type ListListingsQuery = z.infer<typeof listListingsQuery>;

export const listingIdParam = z.object({
  id: z.string().uuid(),
});
export type ListingIdParam = z.infer<typeof listingIdParam>;

/**
 * GET /listings/{id} `delivery` (BR-335), for the owning farmer only. An allow-list: the reason CODE
 * of a rejection, never the admin's note. `token` is set only while it can be used.
 */
export const farmerDelivery = z.object({
  status: z.enum(['AWAITING_DELIVERY', 'EXPIRED', 'DELIVERED', 'CHECKED', 'RETURNED']),
  token: z.string().nullable(),
  expiresAt: z.string(),
  warehouseName: z.string(),
  agreedQuantityKg: z.string(),
  agreedPricePerKg: z.string(),
  receivedQtyKg: z.string().nullable(),
  shortfallQtyKg: z.string().nullable(),
  shortfallReason: z.enum(shortfallReasons).nullable(),
  passedQtyKg: z.string().nullable(),
  rejectedQtyKg: z.string().nullable(),
  rejectionReasonCode: z.string().nullable(),
  /** BR-335.13: why goods that passed were given back; set only while `status` is RETURNED. */
  returnReasonCode: z.string().nullable(),
});
export type FarmerDelivery = z.infer<typeof farmerDelivery>;

/**
 * GET /listings/growable-crops (BR-253): the crops the caller grows, for the Create Listing
 * picker. An allow-list: only what the picker renders, never the plot, farm or planting.
 */
export const growableCrop = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  nameTa: z.string().nullable(),
  /** BR-263: the crop type's image, a short-lived signed URL (never the storage key), or null. */
  imageUrl: z.string().url().nullable(),
  /** BR-263 item 10: the crop type's category (`categories.slug` / `.name`), null only if missing. */
  categorySlug: z.string().nullable(),
  categoryName: z.string().nullable(),
});
export type GrowableCrop = z.infer<typeof growableCrop>;

export const listGrowableCropsResponse = z.object({
  items: z.array(growableCrop),
});
export type ListGrowableCropsResponse = z.infer<typeof listGrowableCropsResponse>;
