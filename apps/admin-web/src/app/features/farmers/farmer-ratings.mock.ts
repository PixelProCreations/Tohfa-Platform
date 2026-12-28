/**
 * View-model types and display constants for the Ratings tab. The data itself now comes from
 * GET /v1/admin/farmers/{id}/rating (see farm-rating.service.ts). The 70/50 score tiers below only
 * colour the overall figure; the saved tier is the server's (rating_tier_config, BR-04a).
 */

/** One of the ten assessment categories, scored 1–10. The overall rating is the sum (out of 100). */
export interface FarmerRatingCategory {
  readonly id: string;
  readonly name: string;
  readonly score: number;
  readonly remarks: string;
}

/** One row of the Rating History card, newest first. */
export interface FarmerRatingHistoryEntry {
  readonly id: string;
  /** Overall rating out of 100. */
  readonly score: number;
  /** ISO date (yyyy-MM-dd). */
  readonly ratedOn: string;
  /** Display text of the previous rating, or null for the first rating. */
  readonly previous: string | null;
  readonly source: string | null;
  readonly ratedBy: string;
}

/** The pre-filled "Rating Update Details" form. */
export interface FarmerRatingUpdateDefaults {
  /** ISO date (yyyy-MM-dd). */
  readonly ratedOn: string;
  readonly source: string;
  readonly ratedBy: string;
  readonly remarks: string;
}

/** Highest score a category can take. */
export const RATING_CATEGORY_MAX = 10;
/** Maximum length of every remarks field in the design. */
export const RATING_REMARKS_MAX = 250;
/** Score tiers for colouring an overall rating (placeholder thresholds, out of 100). */
export const RATING_TIER_GOOD = 70;
export const RATING_TIER_FAIR = 50;
