/**
 * The data calls of the Edit Warehouse screens. CURRENTLY MOCKED: every method returns data from
 * warehouse-edit.mock.ts via `of(...)`; nothing goes over HTTP. The signatures are the real ones,
 * so reconnecting is a change to this file only:
 *
 *   get            → GET   /v1/warehouses/{id}                            (getWarehouse, warehouse.own.view)
 *   capacity       → GET   /v1/warehouses/{id}/capacity                   (getWarehouseCapacity)
 *   activeLocationCount → GET /v1/warehouses/{id}/storage-locations?isActive=true → `total` (inventory.batch.view)
 *   updateProfile  → PATCH /v1/warehouses/{id}  body from buildProfilePatch (BR-80, warehouse.profile.edit)
 *   setCapacity    → PATCH /v1/warehouses/{id}/capacity  from buildCapacityChange (BR-66, warehouse.capacity.set)
 *   load / saveDraft  compose the above; the designed fields with no API field are a spec gap.
 */
import { Injectable } from '@angular/core';
import { map, of, type Observable } from 'rxjs';
import {
  e164ToLocal,
  parseOperatingHours,
  type WarehouseDetail,
  type WarehouseEditDraft,
  type WarehouseProfileUpdate,
} from './warehouse-edit-draft';
import { mockLoad, mockSave, type WarehouseEditData } from './warehouse-edit.mock';
import type { WarehouseCapacityItem } from './warehouses.service';

export type { WarehouseEditData } from './warehouse-edit.mock';

@Injectable({ providedIn: 'root' })
export class WarehouseEditApi {
  /** Everything one edit session needs: the warehouse, its capacity, the location count and the draft. */
  load(id: string): Observable<WarehouseEditData> {
    return of(mockLoad(id));
  }

  /** Saves every tab of the draft; returns what a reload would show. */
  saveDraft(id: string, draft: WarehouseEditDraft): Observable<WarehouseEditData> {
    return of(mockSave(id, draft));
  }

  get(id: string): Observable<WarehouseDetail> {
    return this.load(id).pipe(map((data) => data.warehouse));
  }

  capacity(id: string): Observable<WarehouseCapacityItem> {
    return this.load(id).pipe(map((data) => data.capacity));
  }

  activeLocationCount(id: string): Observable<number> {
    return this.load(id).pipe(map((data) => data.activeLocations));
  }

  /** Mock: applies the two BR-80 fields to the mock record (operating hours as one daily pair). */
  updateProfile(id: string, body: WarehouseProfileUpdate): Observable<WarehouseDetail> {
    const { draft } = mockLoad(id);
    if (body.contactPhone !== undefined) draft.contact.mobile = e164ToLocal(body.contactPhone);
    if (body.operatingHours !== undefined) {
      const hours = parseOperatingHours(body.operatingHours);
      draft.operations = {
        ...draft.operations,
        days: hours?.days ?? [],
        openingTime: hours?.openingTime ?? '',
        closingTime: hours?.closingTime ?? '',
      };
    }
    return of(mockSave(id, draft).warehouse);
  }

  /** Mock: applies `capacityKg` to the mock record. */
  setCapacity(id: string, capacityKg: string): Observable<WarehouseCapacityItem> {
    const { draft } = mockLoad(id);
    draft.storage.capacity = capacityKg;
    draft.storage.capacityUnit = 'KG';
    return of(mockSave(id, draft).capacity);
  }
}
