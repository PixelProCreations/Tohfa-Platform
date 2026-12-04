/**
 * Draft model and per-step validation of the Add Warehouse wizard. No Angular imports, so it is
 * unit-tested directly (apps/admin-web/test/warehouse-draft.test.ts).
 *
 * Validators return stable error KEYS, not English: the component maps them through
 * warehouse-add.strings.ts (root CLAUDE.md §2.7).
 *
 * SPEC GAP: nothing here is sent anywhere. BR-23 (LOCKED) fixes the warehouses at four and
 * BR-23b says no endpoint creates one, so docs/openapi.yaml has no create-warehouse operation.
 * Where a field has an API counterpart the draft already uses its format (capacity as the
 * `capacityKg` pattern, operating hours as `OperatingHours`, mobile as `Mobile`), so a future
 * endpoint can take the draft without reshaping it.
 */
import { parseKgToGrams, utilizationPercent } from '../inventory/inventory-dashboard.logic';

export const WIZARD_STEPS = ['details', 'contact', 'storage', 'operations'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** The step after `step`, or null on the last one (Operations, whose action is Save & Review). */
export function nextStep(step: WizardStep): WizardStep | null {
  return WIZARD_STEPS[WIZARD_STEPS.indexOf(step) + 1] ?? null;
}

/** The step before `step`, or null on the first one (Details, whose action is Cancel). */
export function previousStep(step: WizardStep): WizardStep | null {
  const i = WIZARD_STEPS.indexOf(step);
  return i > 0 ? (WIZARD_STEPS[i - 1] ?? null) : null;
}

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export type CapacityUnit = 'KG' | 'TONNE';
export const CAPACITY_UNITS: readonly CapacityUnit[] = ['KG', 'TONNE'];

/** The storage location types named by rbac.json `warehouse.storage_location.manage`. */
export const STORAGE_TYPES = ['COLD', 'DRY', 'BULK', 'STAGING'] as const;
export type StorageType = (typeof STORAGE_TYPES)[number];

export type ErrorKey =
  | 'required'
  | 'too_long'
  | 'code'
  | 'pincode'
  | 'mobile'
  | 'email'
  | 'landline'
  | 'capacity'
  | 'number'
  | 'percent'
  | 'min_gt_max'
  | 'exceeds_total'
  | 'whole_number'
  | 'time_order'
  | 'image_type'
  | 'image_size';

export type Errors<T> = Partial<Record<keyof T, ErrorKey>>;

/** Character limits shown as counters in the design, and the API's text limits. */
export const LIMITS = {
  nameMax: 120,
  codeMax: 20,
  addressMax: 200,
  placeMax: 120,
  landmarkMax: 200,
  /** The design's counter reads "0 / 250". */
  descriptionMax: 250,
  notesMax: 500,
  /** "JPG, PNG up to 5 MB" — the design's upload limit for the warehouse image. */
  imageMaxBytes: 5 * 1024 * 1024,
} as const;

export interface DetailsDraft {
  name: string;
  /** Upper-case letters, digits and hyphens, like the seeded `WH-…` codes. */
  code: string;
  location: string;
  status: 'ACTIVE' | 'INACTIVE';
  addressLine1: string;
  addressLine2: string;
  state: string;
  district: string;
  city: string;
  pincode: string;
  landmark: string;
  /** Decimal degrees, 6 decimals (the `Warehouse.latitude/longitude` precision). */
  latitude: number | null;
  longitude: number | null;
  description: string;
  image: File | null;
}

export interface ContactDraft {
  contactName: string;
  designation: string;
  /** Ten local digits; the API's `Mobile` is `+91` + these. */
  mobile: string;
  alternateMobile: string;
  email: string;
  alternateEmail: string;
  landline: string;
  emergencyName: string;
  emergencyMobile: string;
  notes: string;
}

export interface StorageDraft {
  storageType: StorageType | '';
  capacity: string;
  capacityUnit: CapacityUnit;
  locationCount: string;
  temperatureControlled: boolean;
  minTemperature: string;
  maxTemperature: string;
  /** Capacity of the temperature-controlled area (design label was a copy of "Total Storage Capacity"). */
  temperatureCapacity: string;
  temperatureUnit: CapacityUnit;
  humidityMonitored: boolean;
  minHumidity: string;
  maxHumidity: string;
  /** Capacity of the humidity-monitored area (design label was a copy of "Total Storage Capacity"). */
  humidityCapacity: string;
  humidityUnit: CapacityUnit;
  specialHandling: string;
}

export interface HolidayDraft {
  id: number;
  /** YYYY-MM-DD. */
  date: string;
  reason: string;
}

export interface OperationsDraft {
  days: DayKey[];
  /** 24-hour HH:MM, as `<input type="time">` and `OperatingHoursDay` both use. */
  openingTime: string;
  closingTime: string;
  receivingEnabled: boolean;
  receivingStart: string;
  receivingEnd: string;
  qualityCheckArea: boolean;
  holidays: HolidayDraft[];
  notes: string;
}

export interface WarehouseDraft {
  details: DetailsDraft;
  contact: ContactDraft;
  storage: StorageDraft;
  operations: OperationsDraft;
}

/** The design's pre-filled values (Mon–Fri, 10:00–18:00, receiving 09:00–16:00, toggles on). */
export function emptyDraft(): WarehouseDraft {
  return {
    details: {
      name: '',
      code: '',
      location: '',
      status: 'ACTIVE',
      addressLine1: '',
      addressLine2: '',
      state: '',
      district: '',
      city: '',
      pincode: '',
      landmark: '',
      latitude: null,
      longitude: null,
      description: '',
      image: null,
    },
    contact: {
      contactName: '',
      designation: '',
      mobile: '',
      alternateMobile: '',
      email: '',
      alternateEmail: '',
      landline: '',
      emergencyName: '',
      emergencyMobile: '',
      notes: '',
    },
    storage: {
      storageType: '',
      capacity: '',
      capacityUnit: 'KG',
      locationCount: '',
      temperatureControlled: true,
      minTemperature: '',
      maxTemperature: '',
      temperatureCapacity: '',
      temperatureUnit: 'KG',
      humidityMonitored: true,
      minHumidity: '',
      maxHumidity: '',
      humidityCapacity: '',
      humidityUnit: 'KG',
      specialHandling: '',
    },
    operations: {
      days: ['mon', 'tue', 'wed', 'thu', 'fri'],
      openingTime: '10:00',
      closingTime: '18:00',
      receivingEnabled: true,
      receivingStart: '09:00',
      receivingEnd: '16:00',
      qualityCheckArea: true,
      holidays: [],
      notes: '',
    },
  };
}

const CODE = /^[A-Z0-9][A-Z0-9-]*$/;
const PINCODE = /^[1-9]\d{5}$/;
const MOBILE_LOCAL = /^[6-9]\d{9}$/;
/** Deliberately loose; a future API's Zod `.email()` would be the authority. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** STD code + number, 8 to 12 digits once spaces and hyphens are removed. */
const LANDLINE = /^\d{8,12}$/;
/** `capacityKg` in setWarehouseCapacity: at most 9 integer digits and 3 decimals. */
const CAPACITY = /^\d{1,9}(\.\d{1,3})?$/;
const DECIMAL = /^-?\d{1,3}(\.\d{1,2})?$/;
const WHOLE = /^\d{1,6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** numeric(12,3) holds at most 999,999,999.999 kg. */
const MAX_CAPACITY_GRAMS = 999_999_999_999;
const GRAMS_PER_TONNE_KG = 1000;
const PERCENT_MAX = 100;

const blank = (v: string): boolean => v.trim() === '';

/** Capacity in grams, or null when it is not in the `capacityKg` format. */
export function capacityToGrams(value: string, unit: CapacityUnit): number | null {
  const v = value.trim();
  if (!CAPACITY.test(v)) return null;
  const grams = parseKgToGrams(v);
  if (grams === null) return null;
  return unit === 'TONNE' ? grams * GRAMS_PER_TONNE_KG : grams;
}

export function validateImageFile(
  file: { type: string; size: number },
  maxBytes: number,
): 'image_type' | 'image_size' | null {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return 'image_type';
  if (file.size > maxBytes) return 'image_size';
  return null;
}

export function validateDetails(d: DetailsDraft): Errors<DetailsDraft> {
  const e: Errors<DetailsDraft> = {};
  for (const key of ['name', 'code', 'addressLine1', 'state', 'district', 'city', 'pincode'] as const) {
    if (blank(d[key])) e[key] = 'required';
  }
  if (!e.name && d.name.trim().length > LIMITS.nameMax) e.name = 'too_long';
  if (!e.code && (d.code.trim().length > LIMITS.codeMax || !CODE.test(d.code.trim()))) e.code = 'code';
  for (const key of ['addressLine1', 'addressLine2'] as const) {
    if (!e[key] && d[key].trim().length > LIMITS.addressMax) e[key] = 'too_long';
  }
  for (const key of ['location', 'city'] as const) {
    if (!e[key] && d[key].trim().length > LIMITS.placeMax) e[key] = 'too_long';
  }
  if (d.landmark.trim().length > LIMITS.landmarkMax) e.landmark = 'too_long';
  if (!e.pincode && !PINCODE.test(d.pincode)) e.pincode = 'pincode';
  if (d.description.length > LIMITS.descriptionMax) e.description = 'too_long';
  if (d.image !== null) {
    const imageError = validateImageFile(d.image, LIMITS.imageMaxBytes);
    if (imageError !== null) e.image = imageError;
  }
  return e;
}

export function validateContact(c: ContactDraft): Errors<ContactDraft> {
  const e: Errors<ContactDraft> = {};
  if (blank(c.contactName)) e.contactName = 'required';
  else if (c.contactName.trim().length > LIMITS.nameMax) e.contactName = 'too_long';
  if (blank(c.mobile)) e.mobile = 'required';
  else if (!MOBILE_LOCAL.test(c.mobile)) e.mobile = 'mobile';
  for (const key of ['alternateMobile', 'emergencyMobile'] as const) {
    if (!blank(c[key]) && !MOBILE_LOCAL.test(c[key])) e[key] = 'mobile';
  }
  for (const key of ['email', 'alternateEmail'] as const) {
    if (!blank(c[key]) && !EMAIL.test(c[key].trim())) e[key] = 'email';
  }
  if (!blank(c.landline) && !LANDLINE.test(c.landline.replace(/[\s-]/g, ''))) e.landline = 'landline';
  for (const key of ['designation', 'emergencyName'] as const) {
    if (c[key].trim().length > LIMITS.nameMax) e[key] = 'too_long';
  }
  if (c.notes.length > LIMITS.notesMax) e.notes = 'too_long';
  return e;
}

/** Checks one min/max pair: both required, numeric, optionally within 0–100, and min <= max. */
function validateRange<K extends keyof StorageDraft>(
  s: StorageDraft,
  minKey: K,
  maxKey: K,
  percent: boolean,
  e: Errors<StorageDraft>,
): void {
  const min = String(s[minKey]).trim();
  const max = String(s[maxKey]).trim();
  const check = (key: K, v: string): number | null => {
    if (v === '') {
      e[key] = 'required';
      return null;
    }
    if (!DECIMAL.test(v)) {
      e[key] = 'number';
      return null;
    }
    const n = Number(v);
    if (percent && (n < 0 || n > PERCENT_MAX)) {
      e[key] = 'percent';
      return null;
    }
    return n;
  };
  const lo = check(minKey, min);
  const hi = check(maxKey, max);
  if (lo !== null && hi !== null && lo > hi) e[maxKey] = 'min_gt_max';
}

function validateAreaCapacity(
  value: string,
  unit: CapacityUnit,
  totalGrams: number | null,
): ErrorKey | null {
  if (blank(value)) return 'required';
  const grams = capacityToGrams(value, unit);
  if (grams === null || grams <= 0 || grams > MAX_CAPACITY_GRAMS) return 'capacity';
  if (totalGrams !== null && grams > totalGrams) return 'exceeds_total';
  return null;
}

export function validateStorage(s: StorageDraft): Errors<StorageDraft> {
  const e: Errors<StorageDraft> = {};
  if (s.storageType === '') e.storageType = 'required';

  let totalGrams: number | null = null;
  if (blank(s.capacity)) e.capacity = 'required';
  else {
    totalGrams = capacityToGrams(s.capacity, s.capacityUnit);
    if (totalGrams === null || totalGrams <= 0 || totalGrams > MAX_CAPACITY_GRAMS) {
      e.capacity = 'capacity';
      totalGrams = null;
    }
  }

  if (!blank(s.locationCount) && !WHOLE.test(s.locationCount.trim())) e.locationCount = 'whole_number';

  if (s.temperatureControlled) {
    validateRange(s, 'minTemperature', 'maxTemperature', false, e);
    const err = validateAreaCapacity(s.temperatureCapacity, s.temperatureUnit, totalGrams);
    if (err !== null) e.temperatureCapacity = err;
  }
  if (s.humidityMonitored) {
    validateRange(s, 'minHumidity', 'maxHumidity', true, e);
    const err = validateAreaCapacity(s.humidityCapacity, s.humidityUnit, totalGrams);
    if (err !== null) e.humidityCapacity = err;
  }
  if (s.specialHandling.length > LIMITS.notesMax) e.specialHandling = 'too_long';
  return e;
}

/**
 * Receiving hours are NOT required to sit inside opening hours: the design's own example receives
 * from 09:00 while the warehouse opens at 10:00, so that is treated as normal practice.
 */
export function validateOperations(o: OperationsDraft): Errors<OperationsDraft> {
  const e: Errors<OperationsDraft> = {};
  if (o.days.length === 0) e.days = 'required';
  const pair = (startKey: 'openingTime' | 'receivingStart', endKey: 'closingTime' | 'receivingEnd'): void => {
    if (!TIME.test(o[startKey])) e[startKey] = 'required';
    if (!TIME.test(o[endKey])) e[endKey] = 'required';
    if (!e[startKey] && !e[endKey] && o[startKey] >= o[endKey]) e[endKey] = 'time_order';
  };
  pair('openingTime', 'closingTime');
  if (o.receivingEnabled) pair('receivingStart', 'receivingEnd');
  if (o.notes.length > LIMITS.notesMax) e.notes = 'too_long';
  return e;
}

export function validateStep(step: WizardStep, d: WarehouseDraft): Record<string, ErrorKey> {
  switch (step) {
    case 'details':
      return validateDetails(d.details) as Record<string, ErrorKey>;
    case 'contact':
      return validateContact(d.contact) as Record<string, ErrorKey>;
    case 'storage':
      return validateStorage(d.storage) as Record<string, ErrorKey>;
    case 'operations':
      return validateOperations(d.operations) as Record<string, ErrorKey>;
  }
}

export function firstInvalidStep(d: WarehouseDraft): WizardStep | null {
  return WIZARD_STEPS.find((step) => Object.keys(validateStep(step, d)).length > 0) ?? null;
}

export interface StorageStats {
  totalGrams: number;
  /** A warehouse that does not exist yet holds no ACTIVE batches (BR-66 `used`). */
  usedGrams: number;
  availableGrams: number;
  utilizationPercent: number | null;
  locations: number;
}

export function storageStats(s: StorageDraft): StorageStats {
  const total = capacityToGrams(s.capacity, s.capacityUnit) ?? 0;
  const used = 0;
  const locations = WHOLE.test(s.locationCount.trim()) ? Number(s.locationCount.trim()) : 0;
  return {
    totalGrams: total,
    usedGrams: used,
    availableGrams: total - used,
    utilizationPercent: utilizationPercent(used, total),
    locations,
  };
}

export type OperatingHoursDay = { closed: true } | { closed: false; open: string; close: string };
export type OperatingHours = Record<DayKey, OperatingHoursDay>;

/** BR-80 `OperatingHours`: all seven weekdays, each closed or open/close in 24-hour HH:MM. */
export function toOperatingHours(o: OperationsDraft): OperatingHours {
  const entries = DAY_KEYS.map((day): [DayKey, OperatingHoursDay] => [
    day,
    o.days.includes(day) ? { closed: false, open: o.openingTime, close: o.closingTime } : { closed: true },
  ]);
  return Object.fromEntries(entries) as OperatingHours;
}
