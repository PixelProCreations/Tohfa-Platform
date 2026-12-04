/**
 * Edit Warehouse (designs 16–19): the pure logic behind the four edit tabs. No Angular imports, so
 * it is unit-tested directly (apps/admin-web/test/warehouse-edit-draft.test.ts).
 *
 * The edit screens reuse the Add wizard's draft shape and validators (warehouse-draft.ts) so both
 * flows agree on formats. The screens are currently served by a mock (warehouse-edit.mock.ts through
 * warehouse-edit.api.ts). When they are reconnected, an existing warehouse can only be changed
 * through two endpoints, and only for three things:
 *
 *   - PATCH /warehouses/{id}           `contactPhone` and `operatingHours`, nothing else (BR-80a)
 *   - PATCH /warehouses/{id}/capacity  `capacityKg` (BR-66), behind `warehouse.capacity.set`
 *
 * `buildProfilePatch` / `buildCapacityChange` already compute those bodies. Every other designed
 * field (image, description, address, emails, emergency contact, storage type, temperature /
 * humidity, receiving, holidays, notes…) has no API field: a spec gap to close before reconnecting.
 */
import {
  DAY_KEYS,
  LIMITS,
  STORAGE_TYPES,
  WIZARD_STEPS,
  capacityToGrams,
  emptyDraft,
  toOperatingHours,
  validateStep,
  type DayKey,
  type DetailsDraft,
  type ErrorKey,
  type OperatingHours,
  type StorageDraft,
  type WarehouseDraft,
  type WizardStep,
} from './warehouse-draft';

export type WarehouseType = 'MAIN' | 'SUB';
export const WAREHOUSE_TYPES: readonly WarehouseType[] = ['MAIN', 'SUB'];

/** `Warehouse` as docs/openapi.yaml defines it (GET /warehouses/{id}, PATCH response). */
export interface WarehouseDetail {
  id: string;
  code: string;
  name: string;
  type: WarehouseType;
  address?: string | null;
  city?: string | null;
  pincode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Decimal kg string with 3 decimals (BR-66). */
  capacityKg?: string | null;
  /** E.164. */
  contactPhone?: string | null;
  /** The stored JSON, passed through unchanged (BR-80's shape when written by PATCH). */
  operatingHours?: unknown;
  isMarketDayVenue?: boolean;
  marketDayOfWeek?: number | null;
  isActive: boolean;
  createdAt: string;
  staffCount: number;
}

/** `WarehouseProfileUpdate` (BR-80a): strict, at least one key. */
export interface WarehouseProfileUpdate {
  contactPhone?: string | null;
  operatingHours?: OperatingHours | null;
}

/** The Add wizard's details plus the warehouse type the edit design shows (not editable by the API). */
export interface EditDetailsDraft extends DetailsDraft {
  type: WarehouseType;
}

/**
 * The edit design's storage types: the Add wizard's four plus "General + Cold Storage" (design 18).
 * Kept here, not in warehouse-draft.ts, so the Add wizard's options are unchanged.
 */
export const EDIT_STORAGE_TYPES = ['GENERAL_COLD', ...STORAGE_TYPES] as const;
export type EditStorageType = (typeof EDIT_STORAGE_TYPES)[number];

export interface EditStorageDraft extends Omit<StorageDraft, 'storageType'> {
  storageType: EditStorageType | '';
}

export interface WarehouseEditDraft extends Omit<WarehouseDraft, 'details' | 'storage'> {
  details: EditDetailsDraft;
  storage: EditStorageDraft;
}

/** Edit-design limits that differ from the Add wizard's: the description counter reads "/ 500". */
export const EDIT_LIMITS = {
  descriptionMax: 500,
} as const;

/** `step.field`, e.g. `contact.emergencyName`. */
export type FieldRef = `${WizardStep}.${string}`;

const INDIA_PREFIX = '+91';
const INDIA_LOCAL = /^\+91(\d{10})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const GRAMS_PER_KG = 1000;
const KG_DECIMALS = 3;

/** `+91` + ten digits → the ten digits the +91-prefixed input holds; any other number is kept whole. */
export function e164ToLocal(phone: string | null | undefined): string {
  if (phone === null || phone === undefined) return '';
  return INDIA_LOCAL.exec(phone)?.[1] ?? phone;
}

/** The inverse of `e164ToLocal` for what the input holds. */
export function localToE164(local: string): string {
  const v = local.trim();
  return v.startsWith('+') ? v : `${INDIA_PREFIX}${v}`;
}

/** '50000.000' → '50000', '12.500' → '12.5'; null → ''. */
export function kgStringToInput(capacityKg: string | null | undefined): string {
  if (capacityKg === null || capacityKg === undefined) return '';
  const v = capacityKg.trim();
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v;
}

/** Integer grams → the API's 3-decimal kg string. */
export function gramsToKgString(grams: number): string {
  const whole = Math.trunc(grams / GRAMS_PER_KG);
  const frac = String(grams % GRAMS_PER_KG).padStart(KG_DECIMALS, '0');
  return `${whole}.${frac}`;
}

export interface ParsedHours {
  days: DayKey[];
  openingTime: string;
  closingTime: string;
  /** False when open days have different hours: the design's single opening/closing pair cannot show them. */
  uniform: boolean;
}

/** BR-80b: the strict `OperatingHours` shape, or null when the stored JSON is anything else. */
export function parseOperatingHours(value: unknown): ParsedHours | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== DAY_KEYS.length) return null;
  const days: DayKey[] = [];
  const pairs = new Set<string>();
  let first: { open: string; close: string } | null = null;
  for (const day of DAY_KEYS) {
    const entry = record[day];
    if (typeof entry !== 'object' || entry === null) return null;
    const e = entry as Record<string, unknown>;
    if (e['closed'] === true) continue;
    if (e['closed'] !== false) return null;
    const open = e['open'];
    const close = e['close'];
    if (typeof open !== 'string' || typeof close !== 'string' || !TIME.test(open) || !TIME.test(close)) return null;
    days.push(day);
    pairs.add(`${open}-${close}`);
    first ??= { open, close };
  }
  return {
    days,
    openingTime: first?.open ?? '',
    closingTime: first?.close ?? '',
    uniform: pairs.size <= 1,
  };
}

/** A fresh edit draft with nothing prefilled (the base for `draftFromWarehouse`). */
function blankEditDraft(): WarehouseEditDraft {
  const d = emptyDraft();
  return {
    ...d,
    details: { ...d.details, type: 'MAIN' },
    // Unknown on an existing warehouse: the API stores none of these, so nothing is assumed.
    storage: { ...d.storage, temperatureControlled: false, humidityMonitored: false },
    operations: {
      ...d.operations,
      days: [],
      openingTime: '',
      closingTime: '',
      receivingEnabled: false,
      receivingStart: '',
      receivingEnd: '',
      qualityCheckArea: false,
    },
  };
}

/**
 * Prefills the edit draft from what GET /warehouses/{id} returns. Fields the API does not return
 * stay empty (or off) rather than being invented.
 */
export function draftFromWarehouse(
  w: WarehouseDetail,
  opts: { storageLocationCount?: number | null } = {},
): { draft: WarehouseEditDraft; hoursUniform: boolean } {
  const draft = blankEditDraft();
  draft.details = {
    ...draft.details,
    name: w.name,
    code: w.code,
    type: w.type,
    status: w.isActive ? 'ACTIVE' : 'INACTIVE',
    addressLine1: w.address ?? '',
    city: w.city ?? '',
    pincode: w.pincode ?? '',
    latitude: w.latitude ?? null,
    longitude: w.longitude ?? null,
  };
  draft.contact = { ...draft.contact, mobile: e164ToLocal(w.contactPhone) };
  draft.storage = {
    ...draft.storage,
    capacity: kgStringToInput(w.capacityKg),
    capacityUnit: 'KG',
    locationCount:
      opts.storageLocationCount === null || opts.storageLocationCount === undefined ? '' : String(opts.storageLocationCount),
  };
  const hours = parseOperatingHours(w.operatingHours);
  if (hours !== null) {
    draft.operations = {
      ...draft.operations,
      days: hours.days,
      openingTime: hours.openingTime,
      closingTime: hours.closingTime,
    };
  }
  return { draft, hoursUniform: hours?.uniform ?? true };
}

/** Deep copy; the image `File` is shared by reference (it is never mutated). */
export function cloneEditDraft(d: WarehouseEditDraft): WarehouseEditDraft {
  const image = d.details.image;
  const copy = JSON.parse(JSON.stringify({ ...d, details: { ...d.details, image: null } })) as WarehouseEditDraft;
  copy.details.image = image;
  return copy;
}

function changed(baseline: WarehouseEditDraft, draft: WarehouseEditDraft, step: WizardStep, key: string): boolean {
  const b = (baseline[step] as unknown as Record<string, unknown>)[key];
  const d = (draft[step] as unknown as Record<string, unknown>)[key];
  // The image is a File: compare identity, JSON would read every File as `{}`.
  if (step === 'details' && key === 'image') return b !== d;
  return JSON.stringify(b) !== JSON.stringify(d);
}

/** The operating-hours fields that become `operatingHours`; the rest of Operations is local-only. */
const HOURS_KEYS = ['days', 'openingTime', 'closingTime'] as const;

/**
 * BR-80a: the PATCH /warehouses/{id} body: only `contactPhone` and `operatingHours`, and only when
 * changed. Null when there is nothing to send (BR-80e: a no-op is never sent).
 */
export function buildProfilePatch(baseline: WarehouseEditDraft, draft: WarehouseEditDraft): WarehouseProfileUpdate | null {
  const patch: WarehouseProfileUpdate = {};
  if (changed(baseline, draft, 'contact', 'mobile')) {
    patch.contactPhone = draft.contact.mobile.trim() === '' ? null : localToE164(draft.contact.mobile);
  }
  if (HOURS_KEYS.some((k) => changed(baseline, draft, 'operations', k))) {
    patch.operatingHours = toOperatingHours(draft.operations);
  }
  return Object.keys(patch).length === 0 ? null : patch;
}

/** BR-66: the new `capacityKg` for PATCH /warehouses/{id}/capacity, or null if unchanged or invalid. */
export function buildCapacityChange(baseline: WarehouseEditDraft, draft: WarehouseEditDraft): string | null {
  const grams = capacityToGrams(draft.storage.capacity, draft.storage.capacityUnit);
  if (grams === null || grams <= 0) return null;
  const before = capacityToGrams(baseline.storage.capacity, baseline.storage.capacityUnit);
  if (before === grams) return null;
  return gramsToKgString(grams);
}

function changedFields(baseline: WarehouseEditDraft, draft: WarehouseEditDraft): FieldRef[] {
  const out: FieldRef[] = [];
  for (const step of WIZARD_STEPS) {
    for (const key of Object.keys(draft[step])) {
      if (changed(baseline, draft, step, key)) out.push(`${step}.${key}`);
    }
  }
  return out;
}

export function isEditDirty(baseline: WarehouseEditDraft, draft: WarehouseEditDraft): boolean {
  return changedFields(baseline, draft).length > 0;
}

/**
 * Fields validated together: an error on one is shown when any of them changed. This keeps a
 * schedule that will be sent whole (BR-80b) fully validated, and a min/max or area-vs-total pair
 * checked when either side moves.
 */
const GROUPS: Partial<Record<WizardStep, readonly (readonly string[])[]>> = {
  operations: [HOURS_KEYS, ['receivingEnabled', 'receivingStart', 'receivingEnd']],
  storage: [
    ['capacity', 'capacityUnit'],
    ['temperatureControlled', 'minTemperature', 'maxTemperature', 'temperatureCapacity', 'temperatureUnit', 'capacity', 'capacityUnit'],
    ['humidityMonitored', 'minHumidity', 'maxHumidity', 'humidityCapacity', 'humidityUnit', 'capacity', 'capacityUnit'],
  ],
};

/**
 * The Add wizard's validators with the edit design's differences: "General + Cold Storage" is a
 * valid storage type (the Add validator only checks one is chosen, so the wider type is safe to pass)
 * and the description may be up to EDIT_LIMITS.descriptionMax.
 */
export function validateEditStep(step: WizardStep, draft: WarehouseEditDraft): Record<string, ErrorKey> {
  const errors = validateStep(step, draft as unknown as WarehouseDraft);
  if (step === 'details') {
    const length = draft.details.description.length;
    if (length > LIMITS.descriptionMax && length <= EDIT_LIMITS.descriptionMax) delete errors['description'];
  }
  return errors;
}

/**
 * The Add wizard's validation, applied to an existing record: an error counts only when the user
 * touched the field (or its group). A value the warehouse already had, valid or not, never blocks
 * a save of something else; a required field may still not be cleared.
 */
export function editErrors(
  step: WizardStep,
  draft: WarehouseEditDraft,
  baseline: WarehouseEditDraft,
): Record<string, ErrorKey> {
  const all = validateEditStep(step, draft);
  const out: Record<string, ErrorKey> = {};
  for (const [key, error] of Object.entries(all)) {
    const groups = (GROUPS[step] ?? []).filter((g) => g.includes(key));
    const keys = groups.length === 0 ? [key] : groups.flat();
    if (keys.some((k) => changed(baseline, draft, step, k))) out[key] = error;
  }
  return out;
}

export function firstBlockingStep(draft: WarehouseEditDraft, baseline: WarehouseEditDraft): WizardStep | null {
  return WIZARD_STEPS.find((step) => Object.keys(editErrors(step, draft, baseline)).length > 0) ?? null;
}
