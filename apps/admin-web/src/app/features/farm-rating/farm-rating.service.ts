/**
 * Farmer rating API, wired exactly as the Super Admin mobile module does (see farm-rating.logic.ts):
 *
 *   GET /v1/admin/farmers/{id}/rating   farmer.rating.view
 *   PUT /v1/admin/farmers/{id}/rating   farmer.rating.edit   (no Idempotency-Key: it moves no money)
 *
 * The mobile PUT answers `{farmerId, totalScore, tier, updatedAt}`, not the GET shape, so a save
 * re-reads the GET and the screens always render the server's own rating.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, switchMap, type Observable } from 'rxjs';
import { buildEditRatingBody, toFarmRating, type FarmRating, type FarmRatingDto, type FarmRatingUpdateRequest } from './farm-rating.logic';

export type { FarmRating, FarmRatingModule, FarmRatingModuleInput, FarmRatingUpdateRequest, RatingTier } from './farm-rating.logic';

const BASE = '/v1/admin/farmers';

function path(farmerId: string): string {
  return `${BASE}/${encodeURIComponent(farmerId)}/rating`;
}

@Injectable({ providedIn: 'root' })
export class FarmRatingService {
  private readonly http = inject(HttpClient);

  /** A never-rated farmer is an all-null DRAFT shell, not a 404; 404 means missing or out of scope. */
  getFarmerRating(farmerId: string): Observable<FarmRating> {
    return this.http.get<FarmRatingDto>(path(farmerId)).pipe(map(toFarmRating));
  }

  submitFarmerRating(farmerId: string, payload: FarmRatingUpdateRequest): Observable<FarmRating> {
    return this.http.put<unknown>(path(farmerId), buildEditRatingBody(payload)).pipe(switchMap(() => this.getFarmerRating(farmerId)));
  }
}
