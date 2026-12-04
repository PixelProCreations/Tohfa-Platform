/**
 * Reads behind the warehouse view screens (profile, operating, storage, contact, documents).
 *
 * CURRENTLY SERVES MOCK DATA (warehouse-view.mock.ts), by request: no HTTP call is made. Every
 * method keeps the signature of its real call, so switching back is a change to this file only.
 * The real endpoint and its `x-permission` are named on each method; the ones marked
 * "NO ENDPOINT" have no source in docs/openapi.yaml and must be specified before going live.
 *
 * Kept apart from `WarehousesService` (the list) so the edit screens can grow that one without
 * colliding with these read models.
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import type { DocumentStatus, StorageLocationLike, StorageSummary, WeekdayKey } from './warehouse-view.logic';
import {
  MOCK_STORAGE_SUMMARY,
  mockCapacity,
  mockContact,
  mockDocumentDetail,
  mockDocumentPage,
  mockOperating,
  mockProfile,
  mockStorageLocations,
  mockSubWarehouseAdmins,
  mockWarehouse,
} from './warehouse-view.mock';
import type { WarehouseCapacityItem } from './warehouses.service';

/** `Warehouse` (GET /warehouses/{id}), every field the view screens read. */
export interface WarehouseDetail {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  address?: string | null;
  city: string | null;
  pincode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  capacityKg: string | null;
  contactPhone?: string | null;
  /** Stored JSON passed through unchanged; read with `parseOperatingHours`. */
  operatingHours?: unknown;
  isMarketDayVenue?: boolean;
  marketDayOfWeek?: number | null;
  isActive: boolean;
  createdAt: string;
  staffCount: number;
}

/** Profile figures with no single API field (region, location line, stock total). */
export interface WarehouseProfileView {
  warehouseId: string;
  region: string;
  locationLine: string;
  storageLocationCount: number;
  /** Integer grams. */
  currentStockGrams: number;
}

export interface WarehouseOperatingView {
  warehouseId: string;
  /** The weekday highlighted as today. */
  today: WeekdayKey;
  notes: string;
  services: string[];
  fulfillment: { label: string; available: boolean }[];
  dailyCapacity: { label: string; value: string }[];
  /** `YYYY-MM-DD` days. */
  specialDays: { date: string; closed: boolean }[];
}

export interface WarehouseContactView {
  warehouseId: string;
  primary: {
    name: string;
    designation: string;
    phone: string;
    alternatePhone: string;
    warehouseEmail: string;
    personalEmail: string;
    landline: string;
  };
  emergency: { name: string; phone: string };
  notes: string;
}

export interface StorageLocation extends StorageLocationLike {
  warehouseId: string;
  createdAt: string;
  updatedAt: string | null;
}

export interface StorageLocationList {
  items: StorageLocation[];
  page: number;
  pageSize: number;
  total: number;
}

export type WarehouseDocType = 'LICENSE' | 'FSSAI' | 'FIRE_SAFETY' | 'LEASE' | 'INSURANCE' | 'OTHER';

export interface WarehouseDocument {
  id: string;
  warehouseId: string;
  docType: WarehouseDocType;
  title: string;
  documentNumber: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  status: DocumentStatus;
  uploadId: string;
  uploadedBy: string;
  archivedAt: string | null;
  archivedBy: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface WarehouseDocumentDetail extends WarehouseDocument {
  /** Signed read URL valid for 15 minutes; null when the upload was deleted. */
  fileUrl: string | null;
  mimeType: string | null;
}

export interface WarehouseDocumentList {
  items: WarehouseDocument[];
  page: number;
  pageSize: number;
  total: number;
  expiryWarningDays: number;
}

export interface DocumentFilters {
  docType?: WarehouseDocType | undefined;
  status?: DocumentStatus | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface SubWarehouseAdmin {
  userId: string;
  adminCode: string | null;
  fullName: string;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
  warehouseId: string;
  assignedAt: string;
}

export interface SubWarehouseAdminList {
  items: SubWarehouseAdmin[];
  page: number;
  pageSize: number;
  total: number;
}

/** openapi maximum `pageSize` on the paged lists read here. */
export const MAX_PAGE_SIZE = 100;

@Injectable({ providedIn: 'root' })
export class WarehouseViewService {
  /** Real: GET /warehouses/{id} — `warehouse.own.view`. */
  warehouse(id: string): Observable<WarehouseDetail> {
    return of(mockWarehouse(id));
  }

  /** NO ENDPOINT: region and the full location line are not on `Warehouse`. */
  profile(id: string): Observable<WarehouseProfileView> {
    return of(mockProfile(id));
  }

  /** Real: GET /warehouses/{id}/capacity — `warehouse.own.view` (BR-66, BR-131). */
  capacity(id: string): Observable<WarehouseCapacityItem> {
    return of(mockCapacity(id));
  }

  /** Real: GET /warehouses/{id}/storage-locations — `inventory.batch.view` (BR-79, BR-125). */
  storageLocations(id: string, page = 1, pageSize = MAX_PAGE_SIZE): Observable<StorageLocationList> {
    return of(mockStorageLocations(id, page, pageSize));
  }

  /**
   * Real: derived client-side as `storageSummary(toStorageRows(<every location>))`; mocked to the
   * design's tiles because the design's table lists only two of its eight locations.
   */
  storageSummary(_id: string): Observable<StorageSummary> {
    return of(MOCK_STORAGE_SUMMARY);
  }

  /** NO ENDPOINT: notes, services, fulfilment, daily capacity and special days. */
  operating(id: string): Observable<WarehouseOperatingView> {
    return of(mockOperating(id));
  }

  /** NO ENDPOINT: `Warehouse` carries only `contactPhone`. */
  contact(id: string): Observable<WarehouseContactView> {
    return of(mockContact(id));
  }

  /** Real: GET /warehouses/{id}/documents — `warehouse.document.view` (BR-105). */
  documents(id: string, f: DocumentFilters = {}): Observable<WarehouseDocumentList> {
    return of(mockDocumentPage(id, f));
  }

  /** Real: GET /warehouses/{id}/documents/{documentId} — `warehouse.document.view`; carries `fileUrl`. */
  document(id: string, documentId: string): Observable<WarehouseDocumentDetail> {
    const found = mockDocumentDetail(id, documentId);
    // An unknown id fails as the API's 404 would.
    return found ? of(found) : throwError(() => new Error('NOT_FOUND'));
  }

  /** Real: GET /admin/sub-warehouse-admins?warehouseId= — `admin.sub_wh_admin.create` (BR-81). */
  subWarehouseAdmins(warehouseId: string): Observable<SubWarehouseAdminList> {
    return of(mockSubWarehouseAdmins(warehouseId));
  }
}
