/**
 * MOCK DATA for the warehouse view screens (Profile, Operating Information, Storage Information,
 * Warehouse Contact, Warehouse Documents). This is the ONLY place the mock lives: it is served by
 * `WarehouseViewService`, whose method signatures match the real HTTP calls, so going back to the
 * API is a change to that one service file.
 *
 * Values are taken from the approved designs (13 Warehouse Profile, 14 Operating Information,
 * 15 Storage Information). Contact and Documents have no design; their values are illustrative.
 *
 * API-shaped records (`Warehouse`, `WarehouseCapacity`, `StorageLocation`, `WarehouseDocument`)
 * keep the API's decimal-kg strings so the same parsing runs on mock and real data; figures with no
 * API source are integer grams.
 *
 * Every id shows the same Coonoor warehouse: the requested id is echoed back.
 */
import type {
  DocumentFilters,
  StorageLocation,
  StorageLocationList,
  SubWarehouseAdminList,
  WarehouseContactView,
  WarehouseDetail,
  WarehouseDocument,
  WarehouseDocumentDetail,
  WarehouseDocumentList,
  WarehouseOperatingView,
  WarehouseProfileView,
} from './warehouse-view.service';
import type { StorageSummary } from './warehouse-view.logic';
import type { WarehouseCapacityItem } from './warehouses.service';

const CREATED = '2026-01-15T04:30:00.000Z';

export function mockWarehouse(id: string): WarehouseDetail {
  return {
    id,
    code: 'WH-COO-001',
    name: 'Coonoor Warehouse',
    type: 'SUB',
    address: null,
    city: 'Coonoor',
    pincode: null,
    latitude: 11.353,
    longitude: 76.795,
    capacityKg: '10000.000',
    contactPhone: '+919876543210',
    operatingHours: {
      mon: { closed: false, open: '09:00', close: '18:00' },
      tue: { closed: false, open: '09:00', close: '18:00' },
      wed: { closed: false, open: '09:00', close: '18:00' },
      thu: { closed: false, open: '09:00', close: '18:00' },
      fri: { closed: false, open: '09:00', close: '18:00' },
      sat: { closed: false, open: '09:00', close: '17:00' },
      sun: { closed: true },
    },
    isMarketDayVenue: true,
    marketDayOfWeek: null,
    isActive: true,
    createdAt: CREATED,
    staffCount: 3,
  };
}

export function mockProfile(id: string): WarehouseProfileView {
  return {
    warehouseId: id,
    region: 'Nilgiris',
    locationLine: 'Coonoor, Nilgiris, Tamil Nadu, India',
    storageLocationCount: 8,
    currentStockGrams: 12_480_000,
  };
}

export function mockCapacity(id: string): WarehouseCapacityItem {
  return {
    warehouseId: id,
    capacityKg: '10000.000',
    usedKg: '7420.000',
    availableKg: '2580.000',
    utilizationPercent: 74.2,
    thresholdPercent: 90,
  };
}

export function mockSubWarehouseAdmins(id: string): SubWarehouseAdminList {
  return {
    items: [
      {
        userId: 'b0c4a1e2-0000-4000-8000-000000000001',
        adminCode: 'SWA – Coonoor',
        fullName: 'Suresh',
        status: 'ACTIVE',
        warehouseId: id,
        assignedAt: CREATED,
      },
    ],
    page: 1,
    pageSize: 20,
    total: 1,
  };
}

function location(id: string, over: Partial<StorageLocation>): StorageLocation {
  return {
    id: '',
    warehouseId: id,
    parentId: null,
    level: 0,
    code: '',
    name: '',
    locationType: null,
    capacityKg: null,
    isActive: true,
    usedKg: '0.000',
    batchCount: 0,
    subtreeUsedKg: '0.000',
    subtreeBatchCount: 0,
    createdAt: CREATED,
    updatedAt: null,
    ...over,
  };
}

/** The two rows the Storage Information design lists. */
export function mockStorageLocations(id: string, page = 1, pageSize = 100): StorageLocationList {
  const items = [
    location(id, {
      id: 'c5a1d2e3-0000-4000-8000-0000000000a1',
      code: 'CS-A01',
      name: 'Cold Storage A',
      locationType: 'Cold Storage',
      capacityKg: '2000.000',
      usedKg: '1650.000',
      batchCount: 4,
      subtreeUsedKg: '1650.000',
      subtreeBatchCount: 4,
    }),
    location(id, {
      id: 'c5a1d2e3-0000-4000-8000-0000000000b1',
      code: 'DS-B01',
      name: 'Dry Storage B',
      locationType: 'Dry Storage',
      capacityKg: '1500.000',
      usedKg: '920.000',
      batchCount: 2,
      subtreeUsedKg: '920.000',
      subtreeBatchCount: 2,
    }),
  ];
  return { items, page, pageSize, total: items.length };
}

/** The design's KPI tiles (8 locations, 7 active, 6 occupied, 2 available). */
export const MOCK_STORAGE_SUMMARY: StorageSummary = { total: 8, active: 7, occupied: 6, available: 2 };

export function mockOperating(id: string): WarehouseOperatingView {
  return {
    warehouseId: id,
    // The design highlights Thursday; the API-backed screen uses `weekdayInKolkata(new Date())`.
    today: 'thu',
    notes: 'Warehouse-specific operational information configured by authorized administration.',
    services: ['Customer Pickup', 'Market Sales', 'Cash Top-Up', 'Goods Receiving', 'Order Fulfillment'],
    fulfillment: [
      { label: 'Customer Pickup', available: true },
      { label: 'Home Delivery', available: true },
      { label: 'Market Sales', available: true },
    ],
    dailyCapacity: [
      { label: 'Orders', value: '320' },
      { label: 'Receiving', value: '50 receipts' },
      { label: 'Market Sales', value: '180' },
    ],
    specialDays: [
      { date: '2026-12-25', closed: true },
      { date: '2027-01-01', closed: true },
    ],
  };
}

export function mockContact(id: string): WarehouseContactView {
  return {
    warehouseId: id,
    primary: {
      name: 'Suresh Kumar',
      designation: 'Warehouse Manager',
      phone: '+91 98765 43210',
      alternatePhone: '+91 91234 56789',
      warehouseEmail: 'coonoor.warehouse@tohfa.org',
      personalEmail: 'suresh.kumar@tohfa.org',
      landline: '0423 223344',
    },
    emergency: { name: 'Kannan R', phone: '+91 87654 32109' },
    notes: 'Available for warehouse operations during working hours. For urgent support, contact emergency number.',
  };
}

function doc(id: string, over: Partial<WarehouseDocument>): WarehouseDocument {
  return {
    id: '',
    warehouseId: id,
    docType: 'OTHER',
    title: '',
    documentNumber: null,
    issueDate: null,
    expiryDate: null,
    status: 'ACTIVE',
    uploadId: 'd0c00000-0000-4000-8000-000000000000',
    uploadedBy: 'b0c4a1e2-0000-4000-8000-000000000001',
    archivedAt: null,
    archivedBy: null,
    createdAt: CREATED,
    updatedAt: null,
    ...over,
  };
}

/** Illustrative documents (no design exists). Ordered as the API orders: soonest expiry first. */
export function mockDocuments(id: string): WarehouseDocument[] {
  return [
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000005',
      docType: 'INSURANCE',
      title: 'Stock Insurance Policy 2025',
      documentNumber: 'INS-NLG-55210',
      issueDate: '2025-11-01',
      expiryDate: '2026-10-31',
      status: 'EXPIRED',
      createdAt: '2025-11-03T05:00:00.000Z',
    }),
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000002',
      docType: 'FIRE_SAFETY',
      title: 'Fire Safety Certificate',
      documentNumber: 'TNFRS/CNR/2025/118',
      issueDate: '2025-12-20',
      expiryDate: '2026-12-19',
      status: 'EXPIRING_SOON',
      createdAt: '2025-12-22T06:15:00.000Z',
    }),
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000001',
      docType: 'FSSAI',
      title: 'FSSAI Licence 2026',
      documentNumber: '12426008000123',
      issueDate: '2026-01-10',
      expiryDate: '2027-01-09',
      status: 'ACTIVE',
      createdAt: '2026-01-12T04:30:00.000Z',
    }),
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000003',
      docType: 'LICENSE',
      title: 'Trade Licence – Coonoor Municipality',
      documentNumber: 'CNR-TL-2026-0442',
      issueDate: '2026-04-01',
      expiryDate: '2027-03-31',
      status: 'ACTIVE',
      createdAt: '2026-04-02T07:45:00.000Z',
    }),
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000004',
      docType: 'LEASE',
      title: 'Warehouse Lease Agreement',
      documentNumber: 'LEASE-COO-2024',
      issueDate: '2024-06-01',
      expiryDate: '2029-05-31',
      status: 'ACTIVE',
      createdAt: '2024-06-05T09:00:00.000Z',
    }),
    doc(id, {
      id: 'd0c00000-0000-4000-8000-000000000006',
      docType: 'LICENSE',
      title: 'Trade Licence 2025 (superseded)',
      documentNumber: 'CNR-TL-2025-0391',
      issueDate: '2025-04-01',
      expiryDate: '2026-03-31',
      status: 'ARCHIVED',
      archivedAt: '2026-04-02T07:50:00.000Z',
      archivedBy: 'b0c4a1e2-0000-4000-8000-000000000001',
      createdAt: '2025-04-03T08:00:00.000Z',
    }),
  ];
}

/** The `EXPIRING_SOON` window the mock statuses assume (the API's seeded default). */
export const MOCK_EXPIRY_WARNING_DAYS = 30;

/**
 * One page of mock documents with the list endpoint's filter semantics (BR-105): archived documents
 * only when `status=ARCHIVED` is asked for; `q` matches title or document number.
 */
export function mockDocumentPage(id: string, f: DocumentFilters = {}): WarehouseDocumentList {
  const q = f.q?.trim().toLowerCase() ?? '';
  const matching = mockDocuments(id).filter((d) => {
    if (f.status ? d.status !== f.status : d.status === 'ARCHIVED') return false;
    if (f.docType && d.docType !== f.docType) return false;
    if (q && ![d.title, d.documentNumber ?? ''].some((s) => s.toLowerCase().includes(q))) return false;
    return true;
  });
  const page = f.page ?? 1;
  const pageSize = f.pageSize ?? 20;
  const start = (page - 1) * pageSize;
  return {
    items: matching.slice(start, start + pageSize),
    page,
    pageSize,
    total: matching.length,
    expiryWarningDays: MOCK_EXPIRY_WARNING_DAYS,
  };
}

/** A mock document detail. There is no stored file behind the mock, so `fileUrl` is null. */
export function mockDocumentDetail(id: string, documentId: string): WarehouseDocumentDetail | null {
  const found = mockDocuments(id).find((d) => d.id === documentId);
  return found ? { ...found, fileUrl: null, mimeType: null } : null;
}
