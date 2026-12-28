/**
 * Farm Records data: the same reads the Super Admin mobile app makes (origin/Dev
 * apps/mobile/src/roles/admin/api/farmers.ts, w5ProduceRecords.ts, w5FarmRecords.ts). All read-only,
 * so no Idempotency-Key. The mobile app's farm-records writes are not wired: docs/openapi.yaml has no
 * admin diary / animal / lifecycle write routes and the mobile screens that called them were removed.
 *
 *   GET /v1/admin/farmers                              farmer.profile.view_all   (the Farm Records list)
 *   GET /v1/admin/produce/records?farmerId=            produce.calendar.view_consolidated
 *   GET /v1/admin/farmers/{id}/livestock/animals       admin.livestock.view_all
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { expand, map, reduce } from 'rxjs';
import type { FarmerCropRecordMock } from '../farmers/farmer-crops.mock';
import type { LivestockAnimal } from '../farmers/farmer-livestock.mock';
import type { FarmRecordRow } from './farm-records.mock';
import {
  MAX_PAGES_FOLLOWED,
  nextCursor,
  toCropRecord,
  toFarmRecordRow,
  toLivestockAnimal,
  type AdminFarmerRecordListItemDto,
  type AnimalDto,
  type FarmRecordsPage,
  type ProduceRecordSummaryDto,
} from './farm-records.logic';

/** docs/openapi.yaml LimitParam maximum. */
const PAGE_LIMIT = 100;

@Injectable({ providedIn: 'root' })
export class FarmRecordsService {
  private readonly http = inject(HttpClient);

  /** Every farmer, following the cursor (mobile loads the whole directory for this screen). */
  listFarmRecordRows(): Observable<readonly FarmRecordRow[]> {
    return this.allPages<AdminFarmerRecordListItemDto>('/v1/admin/farmers', new HttpParams()).pipe(map((items) => items.map(toFarmRecordRow)));
  }

  /** A farmer's crop plantings (`GET /admin/produce/records?farmerId=`). */
  listCrops(farmerId: string): Observable<readonly FarmerCropRecordMock[]> {
    return this.allPages<ProduceRecordSummaryDto>('/v1/admin/produce/records', new HttpParams().set('farmerId', farmerId)).pipe(
      map((items) => items.map(toCropRecord)),
    );
  }

  /** A farmer's herd; one response with every animal (not paged). */
  listAnimals(farmerId: string): Observable<readonly LivestockAnimal[]> {
    return this.http
      .get<{ items: AnimalDto[] }>(`/v1/admin/farmers/${encodeURIComponent(farmerId)}/livestock/animals`)
      .pipe(map((body) => body.items.map(toLivestockAnimal)));
  }

  private allPages<T>(url: string, base: HttpParams): Observable<T[]> {
    const fetch = (cursor: string | undefined): Observable<FarmRecordsPage<T>> => {
      let params = base.set('limit', String(PAGE_LIMIT));
      if (cursor !== undefined) params = params.set('cursor', cursor);
      return this.http.get<FarmRecordsPage<T>>(url, { params });
    };
    let followed = 1;
    return fetch(undefined).pipe(
      expand((page) => {
        const cursor = followed < MAX_PAGES_FOLLOWED ? nextCursor(page.page) : undefined;
        if (cursor === undefined) return [];
        followed += 1;
        return fetch(cursor);
      }),
      reduce<FarmRecordsPage<T>, T[]>((all, page) => all.concat(page.items), []),
    );
  }
}
