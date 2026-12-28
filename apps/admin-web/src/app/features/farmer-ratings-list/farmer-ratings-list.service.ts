/**
 * Farmer Ratings list: GET /v1/admin/farmers (cursor paged), read exactly as the Super Admin mobile
 * directory does. Every page is followed so the table shows the full in-scope directory; scope is the
 * server's (BR-108a), the client sends none.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, map, reduce, type Observable } from 'rxjs';
import {
  RATINGS_MAX_PAGES,
  RATINGS_PAGE_LIMIT,
  toFarmerRatingRow,
  type FarmerRatingRow,
  type FarmerRatingsPageDto,
} from './farmer-ratings-list.logic';

const BASE = '/v1/admin/farmers';

@Injectable({ providedIn: 'root' })
export class FarmerRatingsListService {
  private readonly http = inject(HttpClient);

  list(): Observable<FarmerRatingRow[]> {
    let pages = 0;
    const fetchPage = (cursor: string | null): Observable<FarmerRatingsPageDto> => {
      let params = new HttpParams().set('limit', String(RATINGS_PAGE_LIMIT));
      if (cursor !== null) params = params.set('cursor', cursor);
      return this.http.get<FarmerRatingsPageDto>(BASE, { params });
    };
    return fetchPage(null).pipe(
      expand((p) => {
        pages += 1;
        return p.page.hasMore && p.page.nextCursor !== null && pages < RATINGS_MAX_PAGES ? fetchPage(p.page.nextCursor) : EMPTY;
      }),
      map((p) => p.items.map(toFarmerRatingRow)),
      reduce((all, rows) => all.concat(rows), [] as FarmerRatingRow[]),
    );
  }
}
