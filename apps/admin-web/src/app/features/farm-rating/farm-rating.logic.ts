/**
 * Pure logic for the farmer rating screens (Farm Rating detail and the Farmer Details -> Ratings
 * tab). No Angular, so plain-Node tests cover it (test/farm-rating.logic.test.ts).
 *
 * Wired as the Super Admin mobile module does (Dev: roles/admin/api/farmers.ts getFarmerRating,
 * api/farmRatings.ts editFarmerRating, api/farmerMappers.ts toFarmerRating):
 *   GET /v1/admin/farmers/{id}/rating   farmer.rating.view   (docs/openapi.yaml `FarmRating`)
 *   PUT /v1/admin/farmers/{id}/rating   farmer.rating.edit   {reason, scores[{categoryCode, score, remarks?}], periodLabel?}
 *
 * The server sends category CODES only; the labels are the client's catalogue
 * (farm-rating.strings.ts CATEGORY_LABEL), as on mobile. The overall rating is the direct sum of the
 * category scores (BR-06) and is always the server's number, never re-derived for a saved rating.
 */
import { FARM_RATING_STRINGS as S } from './farm-rating.strings';

export type RatingTier = 'POOR' | 'MODERATE' | 'GOOD' | 'EXCELLENT';

/** docs/openapi.yaml `FarmRatingModule`. */
export interface FarmRatingModuleDto {
  categoryCode: string;
  score: number | null;
  maxScore: number;
}

/** docs/openapi.yaml `FarmRating`. */
export interface FarmRatingDto {
  farmerId: string;
  periodLabel?: string;
  status?: 'DRAFT' | 'COMPLETE';
  modules: FarmRatingModuleDto[];
  overallRating: number | null;
  ratingTier: RatingTier | null;
  ratedAt: string | null;
  source?: 'AUDIT' | 'MANUAL' | null;
  sourceAuditId?: string | null;
}

export interface FarmRatingModule {
  categoryCode: string;
  name: string;
  score: number | null;
  maxScore: number;
}

/** Component-facing view model. */
export interface FarmRating {
  farmerId: string;
  modules: FarmRatingModule[];
  overallRating: number | null;
  ratingTier: RatingTier | null;
  ratedAt: string | null;
  periodLabel: string | null;
  source: 'AUDIT' | 'MANUAL' | null;
}

export interface FarmRatingModuleInput {
  categoryCode: string;
  score: number;
  remarks?: string | undefined;
}

export interface FarmRatingUpdateRequest {
  modules: FarmRatingModuleInput[];
  /** The audit reason (mobile sends a fixed default); blank falls back to it. */
  reason?: string | undefined;
}

/** Mobile api/farmRatings.ts `EditFarmerRatingBody`. */
export interface EditFarmerRatingBody {
  reason: string;
  scores: Array<{ categoryCode: string; score: number; remarks?: string }>;
  periodLabel?: string;
}

export const RATING_VIEW_PERMISSION = 'farmer.rating.view';
export const RATING_EDIT_PERMISSION = 'farmer.rating.edit';

/** "SOIL_LAND" -> "Soil Land" for a code the catalogue does not know. */
function prettifyCode(code: string): string {
  return code
    .toLowerCase()
    .split('_')
    .filter((w) => w !== '')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function categoryLabel(code: string): string {
  return (S.CATEGORY_LABEL as Record<string, string | undefined>)[code] ?? prettifyCode(code);
}

export function toFarmRating(dto: FarmRatingDto): FarmRating {
  return {
    farmerId: dto.farmerId,
    modules: dto.modules.map((m) => ({
      categoryCode: m.categoryCode,
      name: categoryLabel(m.categoryCode),
      score: m.score,
      maxScore: m.maxScore,
    })),
    overallRating: dto.overallRating,
    ratingTier: dto.ratingTier,
    ratedAt: dto.ratedAt,
    periodLabel: dto.periodLabel ?? null,
    source: dto.source ?? null,
  };
}

/** The PUT body. Blank remarks are not sent; a blank reason becomes the mobile default. */
export function buildEditRatingBody(payload: FarmRatingUpdateRequest): EditFarmerRatingBody {
  const reason = payload.reason?.trim() ?? '';
  return {
    reason: reason === '' ? S.defaultReason : reason,
    scores: payload.modules.map((m) => {
      const remarks = m.remarks?.trim() ?? '';
      return remarks === ''
        ? { categoryCode: m.categoryCode, score: m.score }
        : { categoryCode: m.categoryCode, score: m.score, remarks };
    }),
  };
}
