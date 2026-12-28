/** Addresses, query strings and the Idempotency-Key header of the Market & Pricing requests, kept pure for tests. */
import type { PricingGrade } from './pricing.types';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

export function idempotencyHeaders(key: string): Record<string, string> {
  return { [IDEMPOTENCY_HEADER]: key };
}

/** pricing.schema.ts / counter-offers.schema.ts page limit: a request-size limit, not a business threshold. */
export const LIST_LIMIT = 100;

export interface PriceListParams {
  cropId?: string | undefined;
  categoryId?: string | undefined;
  grade?: PricingGrade | undefined;
  /** YYYY-MM-DD; the server defaults to today (Asia/Kolkata). GET /fair-prices only. */
  effectiveOn?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** Only the filters that are set, as strings. */
export function fairPriceQuery(params: PriceListParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') out[key] = String(value);
  return out;
}

export function listingPath(listingId: string, verb: 'approve' | 'reject' | 'counter-offers'): string {
  return `/v1/admin/listings/${encodeURIComponent(listingId)}/${verb}`;
}
