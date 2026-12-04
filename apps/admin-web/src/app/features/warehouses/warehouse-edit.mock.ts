/**
 * MOCK data behind the Edit Warehouse screens (designs 16–19). This is the only place the mock
 * lives; warehouse-edit.api.ts serves it through its usual method signatures, so reconnecting the
 * real HTTP calls is a change to that one file.
 *
 * Every id returns the same warehouse (the design's Coonoor Warehouse). A save replaces the record
 * for the rest of the browser session; nothing is sent anywhere. No Angular imports, so it is
 * unit-tested directly (test/warehouse-edit-draft.test.ts).
 */
import { parseKgToGrams, utilizationPercent } from '../inventory/inventory-dashboard.logic';
import {
  cloneEditDraft,
  draftFromWarehouse,
  gramsToKgString,
  localToE164,
  type WarehouseDetail,
  type WarehouseEditDraft,
} from './warehouse-edit-draft';
import { capacityToGrams, toOperatingHours } from './warehouse-draft';
import type { WarehouseCapacityItem } from './warehouses.service';

export interface WarehouseEditData {
  warehouse: WarehouseDetail;
  capacity: WarehouseCapacityItem;
  /** The design's "Storage Locations · Active locations" tile. */
  activeLocations: number;
  /** The design's display id ("WH-002"); the API has no such field. */
  displayId: string;
  /** Every designed field, including those with no API counterpart. */
  draft: WarehouseEditDraft;
}

const MOCK_DISPLAY_ID = 'WH-002';
const MOCK_USED_KG = '32450.000';
const MOCK_ACTIVE_LOCATIONS = 3;

const OPEN = { closed: false, open: '08:00', close: '18:00' } as const;
const CLOSED = { closed: true } as const;

const MOCK_WAREHOUSE: WarehouseDetail = {
  id: '00000000-0000-4000-8000-000000000002',
  code: 'CNR',
  name: 'Coonoor Warehouse',
  type: 'MAIN',
  address: 'Near Vegetable Market',
  city: 'Coonoor',
  pincode: '643101',
  latitude: null,
  longitude: null,
  capacityKg: '50000.000',
  contactPhone: '+919876543210',
  operatingHours: { mon: OPEN, tue: OPEN, wed: OPEN, thu: OPEN, fri: OPEN, sat: CLOSED, sun: CLOSED },
  isMarketDayVenue: false,
  marketDayOfWeek: null,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  staffCount: 3,
};

/** The API's fields via the real mapper, then the designed fields the API does not carry. */
function initialDraft(): WarehouseEditDraft {
  const { draft } = draftFromWarehouse(MOCK_WAREHOUSE, { storageLocationCount: MOCK_ACTIVE_LOCATIONS });
  draft.details = {
    ...draft.details,
    addressLine2: 'Mettupalayam Road',
    state: 'Tamil Nadu',
    district: 'Nilgiris',
    description: 'Main warehouse for collection, sorting and temporary storage of fresh produce from Nilgiris region.',
  };
  draft.contact = {
    ...draft.contact,
    contactName: 'Suresh Kumar',
    designation: 'Warehouse Manager',
    alternateMobile: '9123456789',
    email: 'coonoor.warehouse@tohfa.org',
    alternateEmail: 'suresh.kumar@tohfa.org',
    landline: '0423 223344',
    emergencyName: 'Kannan R',
    emergencyMobile: '8765432109',
    notes: 'Available for warehouse operations during working hours. For urgent support, contact emergency number.',
  };
  draft.storage = {
    ...draft.storage,
    storageType: 'GENERAL_COLD',
    temperatureControlled: true,
    minTemperature: '2',
    maxTemperature: '8',
    temperatureCapacity: '50000',
    temperatureUnit: 'KG',
    humidityMonitored: true,
    minHumidity: '60',
    maxHumidity: '90',
    humidityCapacity: '50000',
    humidityUnit: 'KG',
    specialHandling: 'Keep temperature between 2°C – 8°C for perishable items. Separate area for organic produce.',
  };
  draft.operations = {
    ...draft.operations,
    receivingEnabled: true,
    receivingStart: '08:00',
    receivingEnd: '16:00',
    qualityCheckArea: true,
    holidays: [],
  };
  return draft;
}

let record: WarehouseEditDraft = initialDraft();

/** BR-66's derivation for the mock: available = capacity − used, utilization rounded to 2 decimals. */
function capacityOf(draft: WarehouseEditDraft, warehouseId: string): WarehouseCapacityItem {
  const totalGrams = capacityToGrams(draft.storage.capacity, draft.storage.capacityUnit);
  const usedGrams = parseKgToGrams(MOCK_USED_KG) ?? 0;
  return {
    warehouseId,
    capacityKg: totalGrams === null ? null : gramsToKgString(totalGrams),
    usedKg: MOCK_USED_KG,
    availableKg: totalGrams === null ? null : gramsToKgString(totalGrams - usedGrams),
    utilizationPercent: utilizationPercent(usedGrams, totalGrams),
    thresholdPercent: null,
  };
}

/** Any id: the same mock warehouse, with the requested id. Returns copies, never the record itself. */
export function mockLoad(id: string): WarehouseEditData {
  const draft = cloneEditDraft(record);
  const d = draft.details;
  return {
    warehouse: {
      ...MOCK_WAREHOUSE,
      id,
      name: d.name,
      code: d.code,
      type: d.type,
      address: d.addressLine1,
      city: d.city,
      pincode: d.pincode,
      latitude: d.latitude,
      longitude: d.longitude,
      isActive: d.status === 'ACTIVE',
      contactPhone: draft.contact.mobile === '' ? null : localToE164(draft.contact.mobile),
      operatingHours: toOperatingHours(draft.operations),
      capacityKg: capacityOf(draft, id).capacityKg,
    },
    capacity: capacityOf(draft, id),
    activeLocations: MOCK_ACTIVE_LOCATIONS,
    displayId: MOCK_DISPLAY_ID,
    draft,
  };
}

/** Replaces the mock record with the saved draft and returns what a reload would show. */
export function mockSave(id: string, draft: WarehouseEditDraft): WarehouseEditData {
  record = cloneEditDraft(draft);
  return mockLoad(id);
}

/** Back to the design's values (tests). */
export function mockReset(): void {
  record = initialDraft();
}
