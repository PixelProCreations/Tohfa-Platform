/**
 * INTENTIONALLY STATIC (demo data, no API) per product request.
 *
 * FarmRatingService keeps its public methods and types but answers from an in-memory copy of sample
 * ratings via RxJS `of(...)`: no HTTP client, no network. Sample farmers come from
 * ../farmers/farmers.static-data.ts, so every farmer in Farmers Management has a rating screen.
 * Saving updates the session copy only; a page reload restores the sample data. To restore the real
 * API (GET/PUT /v1/admin/farmers/{id}/rating), revert this file from git.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import { STATIC_STORE } from '../farmers/farmers.static-data';

/**
 * Mirrors docs/openapi.yaml `FarmRatingModule`. `categoryCode` is not a closed
 * enum on the wire — which modules are active is data (`rating_categories.is_active`),
 * so this client never hardcodes the 5 names; it always renders what the API returns.
 */
export interface FarmRatingModule {
  categoryCode: string;
  name: string;
  score: number | null;
  maxScore: number;
}

export type RatingTier = 'POOR' | 'MODERATE' | 'GOOD' | 'EXCELLENT';

/** Mirrors docs/openapi.yaml `FarmRating` — the response shape shared by all 3 endpoints. */
export interface FarmRating {
  farmerId: string;
  modules: FarmRatingModule[];
  overallRating: number | null;
  ratingTier: RatingTier | null;
  ratedBy: string | null;
  ratedAt: string | null;
  notes: string | null;
}

export interface FarmRatingModuleInput {
  categoryCode: string;
  score: number;
}

/** Mirrors docs/openapi.yaml `FarmRatingUpdateRequest`. */
export interface FarmRatingUpdateRequest {
  modules: FarmRatingModuleInput[];
  notes?: string | undefined;
}

/** The 5 active rating modules (0-10 each); the overall is their sum doubled, as BR-06 states. */
const STATIC_MODULES: ReadonlyArray<{ categoryCode: string; name: string }> = [
  { categoryCode: 'ORGANIC_COMPLIANCE', name: 'Organic Compliance' },
  { categoryCode: 'SOIL_LAND', name: 'Soil & Land Management' },
  { categoryCode: 'PRODUCE_QUALITY', name: 'Produce Quality' },
  { categoryCode: 'TRACEABILITY', name: 'Traceability & Records' },
  { categoryCode: 'SUSTAINABILITY', name: 'Environmental Sustainability' },
];

const MAX_SCORE = 10;

function tierOf(overall: number | null): RatingTier | null {
  if (overall === null) return null;
  if (overall >= 85) return 'EXCELLENT';
  if (overall >= 70) return 'GOOD';
  if (overall >= 50) return 'MODERATE';
  return 'POOR';
}

function buildRating(
  farmerId: string,
  scores: Array<number | null>,
  notes: string | null,
  ratedBy: string | null,
  ratedAt: string | null,
): FarmRating {
  const rated = scores.every((s) => s !== null);
  const overall = rated ? (scores as number[]).reduce((t, s) => t + s, 0) * 2 : null;
  return {
    farmerId,
    modules: STATIC_MODULES.map((m, i) => ({ ...m, score: scores[i] ?? null, maxScore: MAX_SCORE })),
    overallRating: overall,
    ratingTier: tierOf(overall),
    ratedBy,
    ratedAt,
    notes,
  };
}

/** Spreads a farmer's overall rating (out of 100) over the 5 modules, with a little variety. */
function seedRating(farmerId: string, overall: number | null, createdAt: string): FarmRating {
  if (overall === null) return buildRating(farmerId, STATIC_MODULES.map(() => null), null, null, null);
  const total = Math.round(overall / 2);
  const base = Math.floor(total / STATIC_MODULES.length);
  let remainder = total - base * STATIC_MODULES.length;
  const scores = STATIC_MODULES.map(() => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return Math.min(MAX_SCORE, base + extra);
  });
  const ratedAt = new Date(Date.parse(createdAt) + 30 * 86_400_000).toISOString();
  return buildRating(farmerId, scores, 'Sample rating from the periodic field review.', 'Field Officer (Nilgiris)', ratedAt);
}

/** Session copy, built lazily per farmer so it follows farmers added during the session. */
const STATIC_RATINGS = new Map<string, FarmRating>();

/** Same Gold/Silver/Bronze bands the sample farmers use in farmers.static-data.ts. */
function storeTier(overall: number | null): { code: string; label: string } | null {
  if (overall === null) return null;
  if (overall >= 85) return { code: 'GOLD', label: 'Gold' };
  if (overall >= 70) return { code: 'SILVER', label: 'Silver' };
  return { code: 'BRONZE', label: 'Bronze' };
}

function notFound(): Observable<never> {
  return throwError(() => ({ status: 404 }));
}

@Injectable({ providedIn: 'root' })
export class FarmRatingService {
  /** GET /v1/admin/farmers/{id}/rating — static; an unknown id errors with status 404, like the API. */
  getFarmerRating(farmerId: string): Observable<FarmRating> {
    const existing = STATIC_RATINGS.get(farmerId);
    if (existing) return of(existing);
    const farmer = STATIC_STORE.farmers.find((f) => f.id === farmerId);
    if (!farmer) return notFound();
    const seeded = seedRating(farmerId, farmer.rating.overallRating, farmer.createdAt);
    STATIC_RATINGS.set(farmerId, seeded);
    return of(seeded);
  }

  /** PUT /v1/admin/farmers/{id}/rating — static: updates the session copy and returns it. */
  submitFarmerRating(farmerId: string, payload: FarmRatingUpdateRequest): Observable<FarmRating> {
    const farmer = STATIC_STORE.farmers.find((f) => f.id === farmerId);
    if (!farmer) return notFound();
    const scores = STATIC_MODULES.map((m) => {
      const input = payload.modules.find((x) => x.categoryCode === m.categoryCode);
      return input ? Math.min(MAX_SCORE, Math.max(0, Math.round(input.score))) : null;
    });
    const updated = buildRating(farmerId, scores, payload.notes ?? null, 'Super Admin', new Date().toISOString());
    STATIC_RATINGS.set(farmerId, updated);
    // Keep the farmer record (directory/detail header) in step with the new overall for this session.
    farmer.rating = { overallRating: updated.overallRating, ratingTier: storeTier(updated.overallRating) };
    return of(updated);
  }
}
