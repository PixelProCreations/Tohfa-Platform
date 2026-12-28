/**
 * Farmer soil tests, read as the Super Admin mobile module does (Dev: api/farmers.ts getFarmerSoil):
 *
 *   GET /v1/admin/farmers/{id}/soil-tests   farmer.soil.view (read-only, BR-248)
 *
 * A farmer outside the caller's scope is a 404, never an empty 200 (root CLAUDE.md 2.1). Mapping is
 * in farmer-soil.logic.ts.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { toFarmerSoilView, type AdminFarmerSoilListDto, type FarmerSoilView } from './farmer-soil.logic';

const BASE = '/v1/admin/farmers';

@Injectable({ providedIn: 'root' })
export class FarmerSoilService {
  private readonly http = inject(HttpClient);

  get(farmerId: string): Observable<FarmerSoilView> {
    return this.http.get<AdminFarmerSoilListDto>(`${BASE}/${encodeURIComponent(farmerId)}/soil-tests`).pipe(map(toFarmerSoilView));
  }
}
