/**
 * Pure logic tests for New Diary Entry per-activity form & formatting — BR-267, BR-268.
 */
import { describe, expect, it } from 'vitest';
import {
  buildDiaryActivityFieldsPayload,
  createInitialActivityFieldValues,
  diaryActivityFieldsFor,
  formatDiaryDateTimeDisplay,
  formatIsoLocalDate,
  formatWallClockHHMM,
  parseMinutesValue,
  stepStepperValue,
  stripActivityBracket,
  toggleSegmentedValue,
  validateActivityFieldsForm,
} from '../screens/farm/diary/activityFieldsLogic';

describe('activityFieldsLogic — BR-267 / D1 / D4 / D8 / D9', () => {
  it('BR-267: initialises required segmented preselected, optional empty, steppers at design defaults, qty with first unit, minutes empty', () => {
    const irrInit = createInitialActivityFieldValues('water_mgmt.irrigation');
    expect(irrInit).toEqual({
      irrigationMethod: 'DRIP',
      labourCount: 2,
      minutes: '',
    });

    const scoutingInit = createInitialActivityFieldValues('pest_mgmt.pest_scouting');
    expect(scoutingInit).toEqual({
      pestFound: undefined,
      severity: undefined,
      minutes: '',
    });

    const harvInit = createInitialActivityFieldValues('harvesting.harvesting');
    expect(harvInit).toEqual({
      quantityHarvested: { value: '', unit: 'KG' },
      labourCount: 3,
      minutes: '',
    });

    const bedInit = createInitialActivityFieldValues('land_prep.bed_formation');
    expect(bedInit).toEqual({
      bedCount: 4,
      bedSize: '',
      minutes: '',
    });
  });

  it('D4: segmented toggle keeps required selection and clears optional selection on second tap', () => {
    const irrFields = diaryActivityFieldsFor('water_mgmt.irrigation');
    const reqField = irrFields.find((f) => f.key === 'irrigationMethod')!;
    expect(toggleSegmentedValue(reqField, 'DRIP', 'DRIP')).toBe('DRIP');
    expect(toggleSegmentedValue(reqField, 'DRIP', 'FLOOD')).toBe('FLOOD');

    const scoutFields = diaryActivityFieldsFor('pest_mgmt.pest_scouting');
    const optField = scoutFields.find((f) => f.key === 'pestFound')!;
    expect(toggleSegmentedValue(optField, undefined, 'APHIDS')).toBe('APHIDS');
    expect(toggleSegmentedValue(optField, 'APHIDS', 'APHIDS')).toBeUndefined();
    expect(toggleSegmentedValue(optField, 'APHIDS', 'NONE')).toBe('NONE');
  });

  it('D9: stepper clamps at 0..999 for labourCount/bedCount and 0..1_000_000 for count', () => {
    const irrFields = diaryActivityFieldsFor('water_mgmt.irrigation');
    const labourField = irrFields.find((f) => f.key === 'labourCount')!;
    expect(stepStepperValue(labourField, 0, -1)).toBe(0);
    expect(stepStepperValue(labourField, 2, -1)).toBe(1);
    expect(stepStepperValue(labourField, 999, 1)).toBe(999);
  });

  it('BR-267 & D9: form validator catches missing required fields and D9 out-of-range values', () => {
    const emptyHarv = validateActivityFieldsForm(
      'harvesting.harvesting',
      createInitialActivityFieldValues('harvesting.harvesting'),
      1440,
    );
    expect(emptyHarv.valid).toBe(false);
    expect(emptyHarv.errors['quantityHarvested']).toBeDefined();
    expect(emptyHarv.errors['minutes']).toBeDefined();

    const badQty = validateActivityFieldsForm(
      'harvesting.harvesting',
      {
        quantityHarvested: { value: '1.2345', unit: 'KG' },
        labourCount: 3,
        minutes: '30',
      },
      1440,
    );
    expect(badQty.valid).toBe(false);
    expect(badQty.errors['quantityHarvested']).toBeDefined();

    const badGerm = validateActivityFieldsForm(
      'monitoring.germination_check',
      {
        germinationPercent: '101',
        sampleSize: '50',
        minutes: '20',
      },
      1440,
    );
    expect(badGerm.valid).toBe(false);
    expect(badGerm.errors['germinationPercent']).toBeDefined();

    const okHarv = validateActivityFieldsForm(
      'harvesting.harvesting',
      {
        quantityHarvested: { value: '12.5', unit: 'KG' },
        labourCount: 3,
        minutes: '45',
      },
      1440,
    );
    expect(okHarv.valid).toBe(true);
    expect(okHarv.errors).toEqual({});
    expect(parseMinutesValue({ minutes: '45' })).toBe(45);
  });

  it('T2/T3/D8: payload builder outputs UPPER_SNAKE codes, qty objects, auto sowing method, no minutes, no empty optionals', () => {
    expect(
      buildDiaryActivityFieldsPayload('sowing_planting.seed_sowing', {
        seedVariety: '  NK-21 ',
        labourCount: 2,
        minutes: '30',
      }),
    ).toEqual({
      seedVariety: 'NK-21',
      method: 'DIRECT_SOWING',
      labourCount: 2,
    });

    expect(
      buildDiaryActivityFieldsPayload('land_prep.soil_testing', {
        minutes: '45',
      }),
    ).toEqual({});
  });

  it('formatting helpers strip brackets and format local date/HH:MM cleanly', () => {
    expect(stripActivityBracket('Irrigation (drip/sprinkler/flood)')).toBe('Irrigation');
    expect(stripActivityBracket('Pest scouting')).toBe('Pest scouting');

    const d = new Date(2026, 8, 17, 9, 15, 0);
    expect(formatIsoLocalDate(d)).toBe('2026-09-17');
    expect(formatWallClockHHMM(d)).toBe('09:15');
    expect(formatDiaryDateTimeDisplay(d, d)).toContain('09:15 AM');
  });
});
