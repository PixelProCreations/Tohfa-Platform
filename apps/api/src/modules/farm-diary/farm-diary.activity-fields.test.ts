/**
 * Farm Diary activity field definition & checker tests — BR-267a..c.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildDiaryActivityFieldsPayload,
  checkDiaryActivityFields,
  DIARY_ACTIVITY_FIELDS,
  DIARY_ENTRY_DESIGN_DEFAULTS,
  DIARY_FIELD_LIMITS,
  diaryActivityFieldsFor,
  missingRequiredDiaryFields,
  type DiaryFieldType,
} from '@tohfa/shared-types';
import { REPO_ROOT } from '../../paths.js';

interface ExpectedFieldSpec {
  key: string;
  type: DiaryFieldType;
  required: boolean;
  options?: readonly string[];
  units?: readonly string[];
  default?: number;
}

const EXPECTED_TABLE: Record<string, readonly ExpectedFieldSpec[]> = {
  // Land Prep
  'land_prep.ploughing_tilling': [
    { key: 'method', type: 'segmented', required: false, options: ['TRACTOR', 'BULLOCK', 'MANUAL'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2 },
    { key: 'minutes', type: 'minutes', required: true },
  ],
  'land_prep.bed_formation': [
    { key: 'bedCount', type: 'stepper', required: false, default: 4 },
    { key: 'bedSize', type: 'text', required: false },
    { key: 'minutes', type: 'minutes', required: true },
  ],
  'land_prep.bunding_leveling': [
    { key: 'method', type: 'segmented', required: false, options: ['TRACTOR', 'MANUAL'] },
    { key: 'minutes', type: 'minutes', required: true },
  ],
  'land_prep.base_manure_application': [
    { key: 'manureType', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'BAGS'] },
  ],

  // Sowing
  'sowing_planting.seed_sowing': [
    { key: 'seedVariety', type: 'text', required: true },
    { key: 'method', type: 'segmented', required: false, options: ['DIRECT_SOWING', 'TRANSPLANTING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2 },
  ],
  'sowing_planting.transplanting': [
    { key: 'seedVariety', type: 'text', required: true },
    { key: 'method', type: 'segmented', required: false, options: ['DIRECT_SOWING', 'TRANSPLANTING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2 },
  ],
  'sowing_planting.seed_treatment': [
    { key: 'treatmentType', type: 'segmented', required: false, options: ['FUNGICIDE', 'BIO_AGENT', 'NONE'] },
    { key: 'minutes', type: 'minutes', required: false },
  ],
  'monitoring.germination_check': [
    { key: 'germinationPercent', type: 'number', required: true },
    { key: 'sampleSize', type: 'number', required: false },
  ],

  // Nutrients
  'nutrient_mgmt.chemical_fertilizer_application': [
    { key: 'fertilizerName', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'L'] },
    { key: 'method', type: 'segmented', required: false, options: ['BROADCAST', 'FERTIGATION', 'FOLIAR'] },
  ],
  'nutrient_mgmt.manure_application': [
    { key: 'manureType', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: true, units: ['KG', 'BAGS'] },
  ],
  'nutrient_mgmt.foliar_spray': [
    { key: 'sprayName', type: 'text', required: true },
    { key: 'concentration', type: 'text', required: false },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML'] },
  ],

  // Water Mgmt
  'water_mgmt.irrigation': [
    { key: 'irrigationMethod', type: 'segmented', required: true, options: ['DRIP', 'SPRINKLER', 'FLOOD'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 2 },
    { key: 'minutes', type: 'minutes', required: true },
  ],
  'water_mgmt.water_source_check': [
    { key: 'waterSource', type: 'segmented', required: false, options: ['BOREWELL', 'CANAL', 'POND', 'TANK'] },
    { key: 'waterStatus', type: 'segmented', required: false, options: ['OK', 'LOW', 'DRY'] },
  ],
  'water_mgmt.rainwater_harvesting': [
    { key: 'rainwaterActivity', type: 'text', required: false },
    { key: 'quantityCollected', type: 'qty', required: false, units: ['L'] },
  ],

  // Weed Mgmt
  'weed_mgmt.weeding': [
    { key: 'areaCleared', type: 'text', required: false },
    { key: 'labourCount', type: 'stepper', required: false, default: 2 },
    { key: 'minutes', type: 'minutes', required: true },
  ],
  'weed_mgmt.herbicide_application': [
    { key: 'herbicideName', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML'] },
  ],
  'weed_mgmt.mulching': [
    { key: 'mulchMaterial', type: 'text', required: true },
    { key: 'areaCovered', type: 'text', required: false },
  ],

  // Pest Mgmt
  'pest_mgmt.pest_scouting': [
    { key: 'pestFound', type: 'segmented', required: false, options: ['NONE', 'APHIDS', 'CATERPILLAR', 'OTHER'] },
    { key: 'severity', type: 'segmented', required: false, options: ['LOW', 'MEDIUM', 'HIGH'] },
  ],
  'pest_mgmt.biopesticide_application': [
    { key: 'productName', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: true, units: ['L', 'ML', 'KG'] },
  ],
  'pest_mgmt.trap_installation': [
    { key: 'trapType', type: 'segmented', required: false, options: ['PHEROMONE', 'STICKY', 'LIGHT'] },
    { key: 'countObserved', type: 'number', required: false },
  ],

  // Crop Care
  'crop_care.staking_trellising': [
    { key: 'method', type: 'segmented', required: false, options: ['STAKE', 'TRELLIS', 'STRING'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 1 },
  ],
  'crop_care.pruning': [
    { key: 'partsPruned', type: 'text', required: false },
    { key: 'minutes', type: 'minutes', required: false },
  ],
  'crop_care.thinning': [
    { key: 'plantsRemoved', type: 'number', required: false },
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
    { key: 'quantityHarvested', type: 'qty', required: true, units: ['KG', 'UNITS', 'BAGS'] },
    { key: 'labourCount', type: 'stepper', required: false, default: 3 },
  ],
  'harvesting.sorting_grading': [
    { key: 'gradeCategories', type: 'text', required: false },
    { key: 'quantityGraded', type: 'qty', required: false, units: ['KG', 'UNITS'] },
  ],

  // Post-Harvest
  'post_harvest.cleaning_washing': [
    { key: 'quantityProcessed', type: 'qty', required: false, units: ['KG', 'UNITS'] },
  ],
  'post_harvest.packing': [
    { key: 'packType', type: 'segmented', required: false, options: ['CRATE', 'BAG', 'BOX'] },
    { key: 'unitsPacked', type: 'number', required: false },
  ],
  'post_harvest.storage_transfer': [
    { key: 'storageLocation', type: 'text', required: false },
    { key: 'quantity', type: 'qty', required: false, units: ['KG', 'UNITS'] },
  ],

  // Maintenance
  'farm_maintenance.equipment_maintenance': [
    { key: 'equipmentName', type: 'text', required: true },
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
    { key: 'issueFound', type: 'text', required: false },
  ],

  // Livestock
  'livestock.feeding': [
    { key: 'feedType', type: 'text', required: true },
    { key: 'quantity', type: 'qty', required: false, units: ['KG'] },
  ],
  'livestock.health_check_vaccination': [
    { key: 'observation', type: 'text', required: false },
    { key: 'healthStatus', type: 'segmented', required: false, options: ['HEALTHY', 'UNDER_WATCH', 'SICK'] },
  ],
  'livestock.produce_collection_milk_eggs': [
    { key: 'produceType', type: 'segmented', required: false, options: ['MILK', 'EGGS', 'OTHER'] },
    { key: 'quantity', type: 'qty', required: false, units: ['L', 'UNITS'] },
  ],
};

const D6_KEYS = new Set(['land_prep.base_manure_application', 'livestock.produce_collection_milk_eggs']);

const UNCOVERED_KEYS = [
  'land_prep.soil_testing',
  'nutrient_mgmt.composting',
  'nutrient_mgmt.biofertilizer_application',
  'nutrient_mgmt.green_manuring',
  'crop_care.intercultural_operations',
  'post_harvest.drying',
  'farm_maintenance.fencing_boundary_work',
  'farm_maintenance.compost_pit_maintenance',
  'livestock.manure_collection',
];

function extractSeededSubActivityKeys(): Set<string> {
  const sql = readFileSync(join(REPO_ROOT, 'db/seed/001_reference.sql'), 'utf8');
  const start = sql.indexOf('INSERT INTO diary_sub_activities');
  const end = sql.indexOf('ON CONFLICT (key) DO UPDATE', start);
  const block = sql.slice(start, end);
  const keys = new Set<string>();
  const re = /\(\s*'([a-z0-9_]+\.[a-z0-9_]+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    if (m[1]) keys.add(m[1]);
  }
  return keys;
}

describe('farm diary activity field definitions and checker — BR-267', () => {
  it('BR-267a: every key in DIARY_ACTIVITY_FIELDS is a seeded sub-activity key or one of the 2 D6 keys; all 34 mapped keys exist and all 9 uncovered keys use fallback', () => {
    const seededKeys = extractSeededSubActivityKeys();
    expect(seededKeys.size).toBe(43);

    const definedKeys = Object.keys(DIARY_ACTIVITY_FIELDS);
    expect(definedKeys).toHaveLength(36);

    for (const key of definedKeys) {
      expect(seededKeys.has(key) || D6_KEYS.has(key), `${key} must be seeded or D6`).toBe(true);
    }

    for (const d6 of D6_KEYS) {
      expect(definedKeys).toContain(d6);
      expect(seededKeys.has(d6)).toBe(false);
    }

    for (const key of UNCOVERED_KEYS) {
      expect(seededKeys.has(key)).toBe(true);
      expect(definedKeys).not.toContain(key);
      const fallbackFields = diaryActivityFieldsFor(key);
      expect(fallbackFields.map((f) => ({ key: f.key, type: f.type, required: f.required }))).toEqual([
        { key: 'minutes', type: 'minutes', required: true },
      ]);
    }
  });

  it('BR-267b: the field table matches the owner design exactly (keys, order, types, options, units, required, defaults)', () => {
    expect(Object.keys(DIARY_ACTIVITY_FIELDS).sort()).toEqual(Object.keys(EXPECTED_TABLE).sort());

    let totalFields = 0;
    for (const [subKey, expectedFields] of Object.entries(EXPECTED_TABLE)) {
      const actualFields = DIARY_ACTIVITY_FIELDS[subKey];
      expect(actualFields, `missing fields for ${subKey}`).toBeDefined();
      totalFields += actualFields!.length;
      const comparable = actualFields!.map((f) => ({
        key: f.key,
        type: f.type,
        required: f.required,
        ...(f.options !== undefined ? { options: f.options } : {}),
        ...(f.units !== undefined ? { units: f.units } : {}),
        ...(f.default !== undefined ? { default: f.default } : {}),
      }));
      expect(comparable, `mismatch on ${subKey}`).toEqual(expectedFields);

      // Verify runtime view respects D1 & D8 defaults
      const effective = diaryActivityFieldsFor(subKey);
      const minutesField = effective.find((f) => f.key === 'minutes');
      expect(minutesField, `minutes present per D1 on ${subKey}`).toBeDefined();
      expect(minutesField?.required).toBe(DIARY_ENTRY_DESIGN_DEFAULTS.timeSpentOnEveryActivity);

      if (subKey === 'sowing_planting.seed_sowing' || subKey === 'sowing_planting.transplanting') {
        expect(effective.some((f) => f.key === 'method')).toBe(false);
      }
    }
    // 73 fields total across 35 design activities; +3 duplicated for second sowing key = 76
    expect(totalFields).toBe(76);
    expect(DIARY_ENTRY_DESIGN_DEFAULTS).toEqual({
      timeSpentOnEveryActivity: true,
      enforceRequiredOnServer: false,
      preselectOptionalChoices: false,
      hideSowingMethodChoice: true,
    });
    expect(DIARY_FIELD_LIMITS.germinationPercent.max).toBe(100);
    expect(DIARY_FIELD_LIMITS.labourCount.max).toBe(999);
    expect(DIARY_FIELD_LIMITS.bedCount.max).toBe(999);
  });

  it('BR-267c: checker enforces shape, options, units, numeric ranges, text length, minutes rejection, fallback {}, and optional enforceRequiredOnServer', () => {
    // {} is valid for every activity under D3 default
    for (const key of [...Object.keys(EXPECTED_TABLE), ...UNCOVERED_KEYS, 'custom.admin_added']) {
      expect(checkDiaryActivityFields(key, {}), `{} valid for ${key}`).toEqual({});
    }

    // Valid samples
    expect(
      checkDiaryActivityFields('water_mgmt.irrigation', { irrigationMethod: 'DRIP', labourCount: 2 }),
    ).toEqual({});
    expect(
      checkDiaryActivityFields('harvesting.harvesting', {
        quantityHarvested: { value: 12.345, unit: 'KG' },
        labourCount: 3,
      }),
    ).toEqual({});
    expect(
      checkDiaryActivityFields('post_harvest.packing', { packType: 'CRATE', unitsPacked: 1000 }),
    ).toEqual({});

    // Unknown key
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { bogus: 1 })).toHaveProperty('activityFields.bogus');

    // Wrong types
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { irrigationMethod: 123 })).toHaveProperty(
      'activityFields.irrigationMethod',
    );
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { labourCount: '2' })).toHaveProperty(
      'activityFields.labourCount',
    );
    expect(checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: '12kg' })).toHaveProperty(
      'activityFields.quantityHarvested',
    );
    expect(checkDiaryActivityFields('land_prep.bed_formation', { bedSize: 123 })).toHaveProperty(
      'activityFields.bedSize',
    );

    // Disallowed option & unit
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { irrigationMethod: 'Drip' })).toHaveProperty(
      'activityFields.irrigationMethod',
    );
    expect(
      checkDiaryActivityFields('harvesting.harvesting', {
        quantityHarvested: { value: 5, unit: 'L' },
      }),
    ).toHaveProperty('activityFields.quantityHarvested');

    // Quantity bounds, decimals, missing unit
    expect(
      checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: { value: 0, unit: 'KG' } }),
    ).toHaveProperty('activityFields.quantityHarvested');
    expect(
      checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: { value: -2, unit: 'KG' } }),
    ).toHaveProperty('activityFields.quantityHarvested');
    expect(
      checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: { value: 1_000_001, unit: 'KG' } }),
    ).toHaveProperty('activityFields.quantityHarvested');
    expect(
      checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: { value: 1.2345, unit: 'KG' } }),
    ).toHaveProperty('activityFields.quantityHarvested');
    expect(
      checkDiaryActivityFields('harvesting.harvesting', { quantityHarvested: { value: 10 } }),
    ).toHaveProperty('activityFields.quantityHarvested');

    // Non-integer or out-of-range counts
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { labourCount: 1.5 })).toHaveProperty(
      'activityFields.labourCount',
    );
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { labourCount: -1 })).toHaveProperty(
      'activityFields.labourCount',
    );
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { labourCount: 1000 })).toHaveProperty(
      'activityFields.labourCount',
    );
    expect(checkDiaryActivityFields('land_prep.bed_formation', { bedCount: 1000 })).toHaveProperty(
      'activityFields.bedCount',
    );
    expect(checkDiaryActivityFields('post_harvest.packing', { unitsPacked: 1_000_001 })).toHaveProperty(
      'activityFields.unitsPacked',
    );

    // Germination percent 0..100 integer
    expect(checkDiaryActivityFields('monitoring.germination_check', { germinationPercent: 0 })).toEqual({});
    expect(checkDiaryActivityFields('monitoring.germination_check', { germinationPercent: 100 })).toEqual({});
    expect(checkDiaryActivityFields('monitoring.germination_check', { germinationPercent: 101 })).toHaveProperty(
      'activityFields.germinationPercent',
    );
    expect(checkDiaryActivityFields('monitoring.germination_check', { germinationPercent: 85.5 })).toHaveProperty(
      'activityFields.germinationPercent',
    );

    // Text blank after trim or > 120
    expect(checkDiaryActivityFields('nutrient_mgmt.manure_application', { manureType: '   ' })).toHaveProperty(
      'activityFields.manureType',
    );
    expect(
      checkDiaryActivityFields('nutrient_mgmt.manure_application', { manureType: 'a'.repeat(121) }),
    ).toHaveProperty('activityFields.manureType');
    expect(
      checkDiaryActivityFields('nutrient_mgmt.manure_application', { manureType: ` ${'a'.repeat(120)} ` }),
    ).toEqual({});

    // minutes inside activityFields is always rejected (T3)
    expect(checkDiaryActivityFields('water_mgmt.irrigation', { minutes: 45 })).toHaveProperty(
      'activityFields.minutes',
    );
    expect(checkDiaryActivityFields('land_prep.soil_testing', { minutes: 45 })).toHaveProperty(
      'activityFields.minutes',
    );

    // Fallback accepts {} only
    expect(checkDiaryActivityFields('land_prep.soil_testing', {})).toEqual({});
    expect(checkDiaryActivityFields('land_prep.soil_testing', { ph: 6.5 })).toHaveProperty('activityFields.ph');

    // enforceRequiredOnServer flag
    const reqErrs = checkDiaryActivityFields('harvesting.harvesting', {}, { enforceRequiredOnServer: true });
    expect(reqErrs).toHaveProperty('activityFields.quantityHarvested');
    expect(reqErrs).not.toHaveProperty('activityFields.labourCount');

    // App helper: buildDiaryActivityFieldsPayload & missingRequiredDiaryFields
    expect(
      buildDiaryActivityFieldsPayload('sowing_planting.seed_sowing', {
        seedVariety: '  CO-4  ',
        labourCount: 2,
        minutes: '45',
      }),
    ).toEqual({
      seedVariety: 'CO-4',
      method: 'DIRECT_SOWING',
      labourCount: 2,
    });
    expect(
      buildDiaryActivityFieldsPayload('sowing_planting.transplanting', {
        seedVariety: 'BPT-5204',
      }),
    ).toEqual({
      seedVariety: 'BPT-5204',
      method: 'TRANSPLANTING',
    });
    expect(
      buildDiaryActivityFieldsPayload('land_prep.bed_formation', {
        bedCount: 4,
        bedSize: '   ',
      }),
    ).toEqual({
      bedCount: 4,
    });
    expect(missingRequiredDiaryFields('harvesting.harvesting', { quantityHarvested: { value: '', unit: 'KG' } })).toEqual([
      'quantityHarvested',
      'minutes',
    ]);
  });
});
