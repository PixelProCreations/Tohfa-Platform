/**
 * Farmer subscription API, wired exactly as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/farmerSubscription.ts):
 *
 *   GET  /v1/admin/farmers/{id}/subscription          farmer.subscription.view_tier_limits
 *   POST /v1/admin/farmers/{id}/subscription/extend   {days, reason}   farmer.subscription.extend_waive
 *   POST /v1/admin/farmers/{id}/subscription/waive    {reason}         farmer.subscription.extend_waive
 *
 * Mobile sends no Idempotency-Key on either write and neither moves money here (the server records
 * the extension or waiver), so none is sent; the tab disables its buttons while a write is in flight.
 * The mobile write response (`validUntil`) is not the GET shape, so a write re-reads the GET.
 * Mapping lives in farmer-subscription.logic.ts.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, switchMap, type Observable } from 'rxjs';
import {
  buildExtendBody,
  buildWaiveBody,
  toFarmerSubscriptionView,
  type AdminFarmerSubscriptionDto,
  type FarmerSubscriptionView,
} from './farmer-subscription.logic';

const BASE = '/v1/admin/farmers';

function path(farmerId: string): string {
  return `${BASE}/${encodeURIComponent(farmerId)}/subscription`;
}

@Injectable({ providedIn: 'root' })
export class FarmerSubscriptionService {
  private readonly http = inject(HttpClient);

  get(farmerId: string): Observable<FarmerSubscriptionView> {
    return this.http.get<AdminFarmerSubscriptionDto>(path(farmerId)).pipe(map(toFarmerSubscriptionView));
  }

  extend(farmerId: string, periodEnd: string, newExpiry: string, reason: string): Observable<FarmerSubscriptionView> {
    return this.http
      .post<unknown>(`${path(farmerId)}/extend`, buildExtendBody(periodEnd, newExpiry, reason))
      .pipe(switchMap(() => this.get(farmerId)));
  }

  waive(farmerId: string, reason: string): Observable<FarmerSubscriptionView> {
    return this.http.post<unknown>(`${path(farmerId)}/waive`, buildWaiveBody(reason)).pipe(switchMap(() => this.get(farmerId)));
  }
}
