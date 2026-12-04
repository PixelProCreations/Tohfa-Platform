import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

/** `Warehouse` as docs/openapi.yaml defines it (the fields the admin screens read). */
export interface WarehouseItem {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  /** Decimal kg string with 3 decimals (BR-66), not a number. */
  capacityKg: string | null;
  isActive: boolean;
  createdAt: string;
  /** Live admin users bound to the warehouse (BR-132). */
  staffCount: number;
}

export interface ListWarehousesResponse {
  items: WarehouseItem[];
  page: number;
  pageSize: number;
  total: number;
}

/** `WarehouseCapacity` (GET /warehouses/{id}/capacity, BR-66 / BR-131). */
export interface WarehouseCapacityItem {
  warehouseId: string;
  capacityKg: string | null;
  usedKg: string;
  availableKg: string | null;
  utilizationPercent: number | null;
  thresholdPercent: number | null;
}

export interface ListWarehousesFilters {
  q?: string;
  type?: 'MAIN' | 'SUB';
  isActive?: 'true' | 'false';
  page?: number;
  /** 1..100 (openapi `pageSize`). */
  pageSize?: number;
}

@Injectable({ providedIn: 'root' })
export class WarehousesService {
  private readonly http = inject(HttpClient);

  /** GET /warehouses — `warehouse.all.view`. */
  list(filters: ListWarehousesFilters = {}): Observable<ListWarehousesResponse> {
    let params = new HttpParams();
    if (filters.q) params = params.set('q', filters.q);
    if (filters.type) params = params.set('type', filters.type);
    if (filters.isActive) params = params.set('isActive', filters.isActive);
    if (filters.page) params = params.set('page', filters.page);
    if (filters.pageSize) params = params.set('pageSize', filters.pageSize);
    return this.http.get<ListWarehousesResponse>('/v1/warehouses', { params });
  }

  /** GET /warehouses/{id} — `warehouse.own.view`. */
  getById(id: string): Observable<WarehouseItem> {
    return this.http.get<WarehouseItem>(`/v1/warehouses/${id}`);
  }

  /** GET /warehouses/{id}/capacity — `warehouse.own.view`. */
  capacity(id: string): Observable<WarehouseCapacityItem> {
    return this.http.get<WarehouseCapacityItem>(`/v1/warehouses/${id}/capacity`);
  }
}
