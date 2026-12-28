/**
 * The warehouses the signed-in admin may read, for every inventory screen that names or picks one
 * (see readable-warehouses.logic.ts for which endpoint is called and why).
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import { readWarehouses, warehouseReadPlan, warehouseSelection, type WarehouseReadPlan, type WarehouseSelection } from './readable-warehouses.logic';

@Injectable({ providedIn: 'root' })
export class ReadableWarehousesService {
  private readonly http = inject(HttpClient);
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);

  /** UI gating only: whether the caller may read any warehouse at all. */
  canReadAny(): boolean {
    return this.rbac.can('warehouse.all.view') || this.rbac.can('warehouse.own.view');
  }

  /** How a warehouse picker opens for this caller. */
  selection(): WarehouseSelection {
    return warehouseSelection(this.plan());
  }

  /** `listAll` runs only for a holder of `warehouse.all.view`. */
  read<T>(listAll: () => Observable<T[]>): Observable<T[]> {
    return readWarehouses(this.plan(), listAll, (id) => this.http.get<T>(`/v1/warehouses/${encodeURIComponent(id)}`));
  }

  private plan(): WarehouseReadPlan {
    return warehouseReadPlan((code) => this.rbac.can(code), this.auth.user()?.roles ?? []);
  }
}
