/**
 * Shared Farm Diary per-activity field definitions and validator (BR-267).
 *
 * Zero-runtime-dependency contract shared by the API and the Farmer mobile app:
 * - T1: keyed by real database sub-activity key (`diary_sub_activities.key`); no UI labels here.
 * - T2: option & unit values are stable UPPER_SNAKE codes; irrigation keeps `irrigationMethod`.
 * - T3: `minutes` is ALWAYS top-level on diary entries, never inside `activityFields`.
 * - T8: sub-activities missing from `DIARY_ACTIVITY_FIELDS` fall back to Time Spent only (`{}`).
 * - D1/D3/D4/D8/D9 defaults live in `DIARY_ENTRY_DESIGN_DEFAULTS` & `DIARY_FIELD_LIMITS`.
 */

export type DiaryFieldType = 'segmented' | 'stepper' | 'number' | 'text' | 'qty' | 'minutes';

export interface DiaryNumericLimits {
  readonly min: number;
  readonly max: number;
  readonly integer: boolean;
  readonly minExclusive?: boolean;
  readonly maxDecimals?: number;
}

export interface DiaryTextLimits {
  readonly minLength: number;
  readonly maxLength: number;
}

export type DiaryFieldLimits = DiaryNumericLimits | DiaryTextLimits;

export interface DiaryFieldDef {
  readonly key: string;
  readonly type: DiaryFieldType;
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly units?: readonly string[];
  readonly default?: number;
  readonly limits?: DiaryFieldLimits;
}

/**
 * Owner pending design switches (D1, D3, D4, D8) — single place to flip.
 * Server-side D5 (`allowFutureActivityDate`) lives in `farm-diary.service.ts`;
 * Mobile-side D11 (`diaryPhotoCamera`) lives in Step 3 mobile logic.
 */
export const DIARY_ENTRY_DESIGN_DEFAULTS = {
  /** D1: Keep BR-42c — Time Spent (minutes) required on every activity. */
  timeSpentOnEveryActivity: true,
  /** D3: Server validates shape/types/codes/ranges only; requiredness is enforced in mobile form. */
  enforceRequiredOnServer: false,
  /** D4: Required choice rows preselect their first option; optional choice rows start empty. */
  preselectOptionalChoices: false,
  /** D8: Both real sowing/transplanting keys auto-set and hide the `method` choice. */
  hideSowingMethodChoice: true,
} as const;

export const DIARY_FIELD_LIMITS = {
  qty: {
    min: 0,
    minExclusive: true,
    max: 1_000_000,
    integer: false,
    maxDecimals: 3,
  } satisfies DiaryNumericLimits,
  labourCount: {
    min: 0,
    max: 999,
    integer: true,
  } satisfies DiaryNumericLimits,
  bedCount: {
    min: 0,
    max: 999,
    integer: true,
  } satisfies DiaryNumericLimits,
  count: {
    min: 0,
    max: 1_000_000,
    integer: true,
  } satisfies DiaryNumericLimits,
  germinationPercent: {
    min: 0,
    max: 100,
    integer: true,
  } satisfies DiaryNumericLimits,
  text: {
    minLength: 1,
    maxLength: 120,
  } satisfies DiaryTextLimits,
  minutes: {
    min: 1,
    max: 1440,
    integer: true,
  } satisfies DiaryNumericLimits,
} as const;

const SOWING_AUTO_METHOD: Readonly<Record<string, string>> = {
  'sowing_planting.seed_sowing': 'DIRECT_SOWING',
  'sowing_planting.transplanting': 'TRANSPLANTING',
};

const MINUTES_FIELD_REQ: DiaryFieldDef = {
  key: 'minutes',
  type: 'minutes',
  required: true,
  limits: DIARY_FIELD_LIMITS.minutes,
};

const MINUTES_FIELD_OPT: DiaryFieldDef = {
  key: 'minutes',
  type: 'minutes',
  required: false,
  limits: DIARY_FIELD_LIMITS.minutes,
};

/**
 * Raw owner-design table keyed by real `diary_sub_activities.key` (34 mapped + 2 D6 = 36 keys).
 * Field order matches the HTML prototype verbatim.
 */
export const DIARY_ACTIVITY_FIELDS: Readonly<Record<string, readonly DiaryFieldDef[]>> = {
  // Land Prep
  'land_prep.ploughing_tilling': [
    { key: 'method', type: 'segmented', required: false, options: ['TRACTOR', 'BULLOCK', 'MANUAL'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2, limits: DIARY_FIELD_LIMITS.labourCount },
    MINUTES_FIELD_REQ,
  ],
  'land_prep.bed_formation': [
    { key: 'bedCount', type: 'stepper', required: false, default: 4, limits: DIARY_FIELD_LIMITS.bedCount },
    { key: 'bedSize', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    MINUTES_FIELD_REQ,
  ],
  'land_prep.bunding_leveling': [
    { key: 'method', type: 'segmented', required: false, options: ['TRACTOR', 'MANUAL'] },
    MINUTES_FIELD_REQ,
  ],
  // D6: planned future taxonomy key
  'land_prep.base_manure_application': [
    { key: 'manureType', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'BAGS'], limits: DIARY_FIELD_LIMITS.qty },
  ],

  // Sowing
  'sowing_planting.seed_sowing': [
    { key: 'seedVariety', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'method', type: 'segmented', required: false, options: ['DIRECT_SOWING', 'TRANSPLANTING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2, limits: DIARY_FIELD_LIMITS.labourCount },
  ],
  'sowing_planting.transplanting': [
    { key: 'seedVariety', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'method', type: 'segmented', required: false, options: ['DIRECT_SOWING', 'TRANSPLANTING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2, limits: DIARY_FIELD_LIMITS.labourCount },
  ],
  'sowing_planting.seed_treatment': [
    { key: 'treatmentType', type: 'segmented', required: false, options: ['FUNGICIDE', 'BIO_AGENT', 'NONE'] },
    MINUTES_FIELD_OPT,
  ],
  'monitoring.germination_check': [
    { key: 'germinationPercent', type: 'number', required: true, limits: DIARY_FIELD_LIMITS.germinationPercent },
    { key: 'sampleSize', type: 'number', required: false, limits: DIARY_FIELD_LIMITS.count },
  ],

  // Nutrients
  'nutrient_mgmt.chemical_fertilizer_application': [
    { key: 'fertilizerName', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'L'], limits: DIARY_FIELD_LIMITS.qty },
    { key: 'method', type: 'segmented', required: false, options: ['BROADCAST', 'FERTIGATION', 'FOLIAR'] },
  ],
  'nutrient_mgmt.manure_application': [
    { key: 'manureType', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'BAGS'], limits: DIARY_FIELD_LIMITS.qty },
  ],
  'nutrient_mgmt.foliar_spray': [
    { key: 'sprayName', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'concentration', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML'], limits: DIARY_FIELD_LIMITS.qty },
  ],

  // Water Mgmt
  'water_mgmt.irrigation': [
    { key: 'irrigationMethod', type: 'segmented', required: true, options: ['DRIP', 'SPRINKLER', 'FLOOD'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2, limits: DIARY_FIELD_LIMITS.labourCount },
    MINUTES_FIELD_REQ,
  ],
  'water_mgmt.water_source_check': [
    { key: 'waterSource', type: 'segmented', required: false, options: ['BOREWELL', 'CANAL', 'POND', 'TANK'] },
    { key: 'waterStatus', type: 'segmented', required: false, options: ['OK', 'LOW', 'DRY'] },
  ],
  'water_mgmt.rainwater_harvesting': [
    { key: 'rainwaterActivity', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantityCollected', type: 'qty', required: false, units: ['L'], limits: DIARY_FIELD_LIMITS.qty },
  ],

  // Weed Mgmt
  'weed_mgmt.weeding': [
    { key: 'areaCleared', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'labourCount', type: 'stepper', required: false, default: 2, limits: DIARY_FIELD_LIMITS.labourCount },
    MINUTES_FIELD_REQ,
  ],
  'weed_mgmt.herbicide_application': [
    { key: 'herbicideName', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML'], limits: DIARY_FIELD_LIMITS.qty },
  ],
  'weed_mgmt.mulching': [
    { key: 'mulchMaterial', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'areaCovered', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
  ],

  // Pest Mgmt
  'pest_mgmt.pest_scouting': [
    { key: 'pestFound', type: 'segmented', required: false, options: ['NONE', 'APHIDS', 'CATERPILLAR', 'OTHER'] },
    { key: 'severity', type: 'segmented', required: false, options: ['LOW', 'MEDIUM', 'HIGH'] },
  ],
  'pest_mgmt.biopesticide_application': [
    { key: 'productName', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML', 'KG'], limits: DIARY_FIELD_LIMITS.qty },
  ],
  'pest_mgmt.trap_installation': [
    { key: 'trapType', type: 'segmented', required: false, options: ['PHEROMONE', 'STICKY', 'LIGHT'] },
    { key: 'countObserved', type: 'number', required: false, limits: DIARY_FIELD_LIMITS.count },
  ],

  // Crop Care
  'crop_care.staking_trellising': [
    { key: 'method', type: 'segmented', required: false, options: ['STAKE', 'TRELLIS', 'STRING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 1, limits: DIARY_FIELD_LIMITS.labourCount },
  ],
  'crop_care.pruning': [
    { key: 'partsPruned', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    MINUTES_FIELD_OPT,
  ],
  'crop_care.thinning': [
    { key: 'plantsRemoved', type: 'number', required: false, limits: DIARY_FIELD_LIMITS.count },
  ],

  // Monitoring
  'monitoring.growth_stage_check': [
    {
      key: 'growthStage',
      type: 'segmented',
      required: true,
      options: ['SEEDLING', 'VEGETATIVE', 'FLOWERING', 'FRUITING', 'MATURITY'],
    },
  ],
  'monitoring.disease_pest_inspection': [
    {
      key: 'diseaseFound',
      type: 'segmented',
      required: false,
      options: ['NONE', 'BLIGHT', 'WILT', 'ROT', 'OTHER'],
    },
    { key: 'severity', type: 'segmented', required: false, options: ['LOW', 'MEDIUM', 'HIGH'] },
  ],
  'monitoring.soil_moisture_check': [
    { key: 'moistureLevel', type: 'segmented', required: false, options: ['DRY', 'MOIST', 'WET'] },
  ],

  // Harvesting
  'harvesting.harvesting': [
    { key: 'quantityHarvested', type: 'qty', required: true, units: ['KG', 'UNITS', 'BAGS'], limits: DIARY_FIELD_LIMITS.qty },
    { key: 'labourCount', type: 'stepper', required: false, default: 3, limits: DIARY_FIELD_LIMITS.labourCount },
  ],
  'harvesting.sorting_grading': [
    { key: 'gradeCategories', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantityGraded', type: 'qty', required: false, units: ['KG', 'UNITS'], limits: DIARY_FIELD_LIMITS.qty },
  ],

  // Post-Harvest
  'post_harvest.cleaning_washing': [
    { key: 'quantityProcessed', type: 'qty', required: false, units: ['KG', 'UNITS'], limits: DIARY_FIELD_LIMITS.qty },
  ],
  'post_harvest.packing': [
    { key: 'packType', type: 'segmented', required: false, options: ['CRATE', 'BAG', 'BOX'] },
    { key: 'unitsPacked', type: 'number', required: false, limits: DIARY_FIELD_LIMITS.count },
  ],
  'post_harvest.storage_transfer': [
    { key: 'storageLocation', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: false, units: ['KG', 'UNITS'], limits: DIARY_FIELD_LIMITS.qty },
  ],

  // Maintenance
  'farm_maintenance.equipment_maintenance': [
    { key: 'equipmentName', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    {
      key: 'maintenanceType',
      type: 'segmented',
      required: false,
      options: ['CLEANING', 'REPAIR', 'SERVICING', 'SHARPENING'],
    },
  ],
  'farm_maintenance.irrigation_system_check': [
    {
      key: 'component',
      type: 'segmented',
      required: false,
      options: ['PUMP', 'PIPELINE', 'DRIP_LINE', 'FILTER', 'VALVE'],
    },
    { key: 'issueFound', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
  ],

  // Livestock
  'livestock.feeding': [
    { key: 'feedType', type: 'text', required: true, limits: DIARY_FIELD_LIMITS.text },
    { key: 'quantity', type: 'qty', required: false, units: ['KG'], limits: DIARY_FIELD_LIMITS.qty },
  ],
  'livestock.health_check_vaccination': [
    { key: 'observation', type: 'text', required: false, limits: DIARY_FIELD_LIMITS.text },
    { key: 'healthStatus', type: 'segmented', required: false, options: ['HEALTHY', 'UNDER_WATCH', 'SICK'] },
  ],
  // D6: planned future taxonomy key
  'livestock.produce_collection_milk_eggs': [
    { key: 'produceType', type: 'segmented', required: false, options: ['MILK', 'EGGS', 'OTHER'] },
    { key: 'quantity', type: 'qty', required: false, units: ['L', 'UNITS'], limits: DIARY_FIELD_LIMITS.qty },
  ],
};

export interface DiaryFieldsForOptions {
  readonly timeSpentOnEveryActivity?: boolean;
  readonly hideSowingMethodChoice?: boolean;
}

/**
 * Runtime field list for a sub-activity with D1 (`minutes`) and D8 (hidden sowing `method`) applied.
 * Unknown or uncovered sub-activities fall back to Time Spent only (T8).
 */
export function diaryActivityFieldsFor(
  subActivityKey: string,
  opts?: DiaryFieldsForOptions,
): readonly DiaryFieldDef[] {
  const timeSpentOnEvery = opts?.timeSpentOnEveryActivity ?? DIARY_ENTRY_DESIGN_DEFAULTS.timeSpentOnEveryActivity;
  const hideSowing = opts?.hideSowingMethodChoice ?? DIARY_ENTRY_DESIGN_DEFAULTS.hideSowingMethodChoice;

  const base = DIARY_ACTIVITY_FIELDS[subActivityKey];
  if (base === undefined) {
    return [MINUTES_FIELD_REQ];
  }

  let list = base.map((field) => {
    if (timeSpentOnEvery && field.type === 'minutes' && !field.required) {
      return { ...field, required: true };
    }
    return field;
  });

  if (hideSowing && subActivityKey in SOWING_AUTO_METHOD) {
    list = list.filter((field) => field.key !== 'method');
  }

  if (timeSpentOnEvery && !list.some((field) => field.type === 'minutes')) {
    list = [...list, MINUTES_FIELD_REQ];
  }

  return list;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasAtMostDecimals(value: number, maxDecimals: number): boolean {
  const factor = 10 ** maxDecimals;
  return Math.abs(value * factor - Math.round(value * factor)) < 1e-9;
}

function addFieldError(errors: Record<string, string[]>, pathKey: string, message: string): void {
  const list = errors[pathKey];
  if (list) {
    list.push(message);
  } else {
    errors[pathKey] = [message];
  }
}

function isNumericLimits(limits: DiaryFieldLimits | undefined): limits is DiaryNumericLimits {
  return limits !== undefined && 'max' in limits;
}

function validateSingleField(def: DiaryFieldDef, value: unknown): string | null {
  switch (def.type) {
    case 'segmented': {
      const allowed = def.options ?? [];
      if (typeof value !== 'string' || !allowed.includes(value)) {
        return `must be one of: ${allowed.join(', ')}`;
      }
      return null;
    }
    case 'stepper':
    case 'number': {
      const limits = isNumericLimits(def.limits) ? def.limits : DIARY_FIELD_LIMITS.count;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'must be a finite number';
      }
      if (limits.integer && !Number.isInteger(value)) {
        return 'must be a whole number';
      }
      if (value < limits.min || value > limits.max) {
        return `must be between ${limits.min} and ${limits.max}`;
      }
      return null;
    }
    case 'text': {
      if (typeof value !== 'string') {
        return 'must be text';
      }
      const trimmedLen = value.trim().length;
      const limits = def.limits && !isNumericLimits(def.limits) ? def.limits : DIARY_FIELD_LIMITS.text;
      if (trimmedLen < limits.minLength || trimmedLen > limits.maxLength) {
        return `must be ${limits.minLength}-${limits.maxLength} characters`;
      }
      return null;
    }
    case 'qty': {
      if (!isPlainObject(value)) {
        return 'must be an object with value and unit';
      }
      const keys = Object.keys(value);
      if (keys.some((k) => k !== 'value' && k !== 'unit')) {
        return 'may only contain value and unit';
      }
      const qtyLimits = isNumericLimits(def.limits) ? def.limits : DIARY_FIELD_LIMITS.qty;
      const num = value['value'];
      if (typeof num !== 'number' || !Number.isFinite(num)) {
        return 'quantity value must be a finite number';
      }
      const tooSmall = qtyLimits.minExclusive ? num <= qtyLimits.min : num < qtyLimits.min;
      if (tooSmall || num > qtyLimits.max) {
        return qtyLimits.minExclusive
          ? `quantity value must be greater than ${qtyLimits.min} and at most ${qtyLimits.max}`
          : `quantity value must be between ${qtyLimits.min} and ${qtyLimits.max}`;
      }
      if (qtyLimits.maxDecimals !== undefined && !hasAtMostDecimals(num, qtyLimits.maxDecimals)) {
        return `quantity value may have at most ${qtyLimits.maxDecimals} decimal places`;
      }
      const allowedUnits = def.units ?? [];
      const unit = value['unit'];
      if (typeof unit !== 'string' || !allowedUnits.includes(unit)) {
        return `quantity unit must be one of: ${allowedUnits.join(', ')}`;
      }
      return null;
    }
    case 'minutes':
      return 'must be sent as top-level minutes, not inside activityFields';
  }
}

export interface CheckDiaryActivityFieldsOptions {
  readonly enforceRequiredOnServer?: boolean;
}

/**
 * Pure shape & range checker for `activityFields` (T2, T3, T8, D3, D9).
 * Returns errors keyed `activityFields.<fieldKey>` (empty object = valid).
 */
export function checkDiaryActivityFields(
  subActivityKey: string,
  activityFields: unknown,
  opts?: CheckDiaryActivityFieldsOptions,
): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  if (!isPlainObject(activityFields)) {
    addFieldError(errors, 'activityFields', 'must be a JSON object');
    return errors;
  }

  const rawFields = DIARY_ACTIVITY_FIELDS[subActivityKey] ?? [];
  const fieldByKey = new Map<string, DiaryFieldDef>();
  for (const def of rawFields) {
    if (def.key !== 'minutes' && def.type !== 'minutes') {
      fieldByKey.set(def.key, def);
    }
  }

  for (const [key, val] of Object.entries(activityFields)) {
    if (key === 'minutes') {
      addFieldError(errors, 'activityFields.minutes', 'must be sent as top-level minutes, not inside activityFields');
      continue;
    }
    const def = fieldByKey.get(key);
    if (def === undefined) {
      addFieldError(errors, `activityFields.${key}`, 'is not valid for this activity');
      continue;
    }
    const err = validateSingleField(def, val);
    if (err !== null) {
      addFieldError(errors, `activityFields.${key}`, err);
    }
  }

  const enforceRequired = opts?.enforceRequiredOnServer ?? DIARY_ENTRY_DESIGN_DEFAULTS.enforceRequiredOnServer;
  if (enforceRequired) {
    for (const def of fieldByKey.values()) {
      if (def.required && activityFields[def.key] === undefined) {
        addFieldError(errors, `activityFields.${def.key}`, 'is required');
      }
    }
  }

  return errors;
}

function isEmptyInput(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  if (typeof raw === 'string') return raw.trim().length === 0;
  return false;
}

function parseNumberInput(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Converts mobile form values into the canonical `activityFields` wire object (T2, T3, T8, D8).
 * - Omits empty optional values (never sends `""` or `null`).
 * - Excludes `minutes` (sent top-level per T3).
 * - Auto-populates sowing `method` when `hideSowingMethodChoice` is active (D8).
 */
export function buildDiaryActivityFieldsPayload(
  subActivityKey: string,
  values: Readonly<Record<string, unknown>>,
  opts?: DiaryFieldsForOptions,
): Record<string, unknown> {
  const hideSowing = opts?.hideSowingMethodChoice ?? DIARY_ENTRY_DESIGN_DEFAULTS.hideSowingMethodChoice;
  const rawDefs = DIARY_ACTIVITY_FIELDS[subActivityKey];
  if (rawDefs === undefined) {
    return {};
  }

  const payload: Record<string, unknown> = {};
  const autoMethod = hideSowing ? SOWING_AUTO_METHOD[subActivityKey] : undefined;

  for (const def of rawDefs) {
    if (def.key === 'minutes' || def.type === 'minutes') continue;
    if (def.key === 'method' && autoMethod !== undefined) {
      payload['method'] = autoMethod;
      continue;
    }

    const raw = values[def.key];
    if (raw === undefined || raw === null) continue;

    switch (def.type) {
      case 'segmented': {
        if (typeof raw === 'string' && raw.trim().length > 0) {
          payload[def.key] = raw.trim();
        }
        break;
      }
      case 'stepper':
      case 'number': {
        const parsed = parseNumberInput(raw);
        if (parsed !== null) {
          payload[def.key] = parsed;
        }
        break;
      }
      case 'text': {
        if (typeof raw === 'string' && raw.trim().length > 0) {
          payload[def.key] = raw.trim();
        }
        break;
      }
      case 'qty': {
        if (!isPlainObject(raw)) break;
        const valRaw = raw['value'];
        const unitRaw = raw['unit'];
        if (isEmptyInput(valRaw)) break;
        const num = parseNumberInput(valRaw);
        if (num !== null && typeof unitRaw === 'string' && unitRaw.trim().length > 0) {
          payload[def.key] = { value: num, unit: unitRaw.trim() };
        }
        break;
      }
    }
  }

  return payload;
}

/**
 * Returns required field keys (including `'minutes'` when D1 applies) whose current form values are empty.
 */
export function missingRequiredDiaryFields(
  subActivityKey: string,
  values: Readonly<Record<string, unknown>>,
  opts?: DiaryFieldsForOptions,
): string[] {
  const fields = diaryActivityFieldsFor(subActivityKey, opts);
  const missing: string[] = [];

  for (const def of fields) {
    if (!def.required) continue;
    const raw = values[def.key];

    if (def.type === 'qty') {
      if (!isPlainObject(raw)) {
        missing.push(def.key);
        continue;
      }
      if (isEmptyInput(raw['value']) || isEmptyInput(raw['unit'])) {
        missing.push(def.key);
      }
      continue;
    }

    if (isEmptyInput(raw)) {
      missing.push(def.key);
    }
  }

  return missing;
}
