/**
 * Pure logic for Farmers Management -> Farmer Ratings (list). No Angular, so plain-Node tests cover
 * it (test/farmer-ratings-list.logic.test.ts).
 *
 * The list is GET /v1/admin/farmers (docs/openapi.yaml `AdminFarmerListItem`, permission
 * farmer.profile.view_all), the same directory the Super Admin mobile app reads: each item already
 * carries `overallRating` (0-100, the sum of the 10 category scores, BR-06) and `ratingTier`, whose
 * label the server resolves from rating_tier_config (BR-04a). Nothing here derives a tier.
 */

export interface AdminFarmerRatingListItemDto {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  zone: { id: string; code: string; name: string } | null;
  overallRating: number | null;
  ratingTier: { code: string; label: string } | null;
}

export interface FarmerRatingsPageDto {
  items: AdminFarmerRatingListItemDto[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface FarmerRatingRow {
  readonly id: string;
  readonly farmerCode: string;
  readonly name: string;
  readonly zone: string;
  /** 0-100 as the API gives it, null if never rated. */
  readonly rating: number | null;
  readonly tier: string | null;
}

/** API limits (admin-farmers.schema.ts): a page size and a runaway guard, not business thresholds. */
export const RATINGS_PAGE_LIMIT = 100;
export const RATINGS_MAX_PAGES = 50;

export const RATINGS_LIST_PERMISSION = 'farmer.profile.view_all';

export function toFarmerRatingRow(dto: AdminFarmerRatingListItemDto): FarmerRatingRow {
  return {
    id: dto.id,
    farmerCode: dto.tohfaFarmerId,
    name: dto.fullName,
    zone: dto.zone?.name ?? '',
    rating: dto.overallRating,
    tier: dto.ratingTier?.label ?? null,
  };
}
