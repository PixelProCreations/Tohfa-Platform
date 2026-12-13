/**
 * The crop-detail seed's data and its pure planning logic, without a database.
 *
 * The data is checked against the same request schema the admin crop form goes through
 * (updateCropMasterBody), so the seed can never store a value the form could not have saved.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SEED_DIR } from '../../paths.js';
import { updateCropMasterBody } from '../../modules/crops/crops.schema.js';
import { BOTANICAL_NAME_CORRECTIONS, CROP_DETAILS, type CropDetailSpec } from './cropDetails.data.js';
import { durationDaysText, planCropDetailsPatch, type CropDetailsCurrent } from './cropDetailsSeed.js';
import { cropDetailsSeedRefusal } from './guard.js';

/** The slugs db/seed/001_reference.sql inserts into crop_master. */
function referenceCropSlugs(): string[] {
  const sql = readFileSync(join(SEED_DIR, '001_reference.sql'), 'utf8');
  const block = sql.slice(sql.indexOf('INSERT INTO crop_master'));
  const end = block.indexOf(') AS ');
  return [...block.slice(0, end).matchAll(/^\s*\('([a-z0-9-]+)',/gm)].map((m) => m[1]!);
}

/** The zone names db/seed/005_zones.sql creates (what `zones.name` holds). */
function seededZoneNames(): string[] {
  const sql = readFileSync(join(SEED_DIR, '005_zones.sql'), 'utf8');
  return [...sql.matchAll(/SELECT 'ZONE-[A-Z]+', '([^']+)'/g)].map((m) => m[1]!);
}

const EMPTY: CropDetailsCurrent = {
  nameTa: null,
  family: null,
  classification: null,
  variety: null,
  suitableZones: null,
  suitableSoils: null,
  durationDays: null,
  description: null,
  storageTemp: null,
  supportedGrades: [],
  growthPatternKey: null,
  botanicalName: null,
};

const spec = (slug: string): CropDetailSpec => {
  const found = CROP_DETAILS.find((c) => c.slug === slug);
  if (found === undefined) throw new Error(`no data for ${slug}`);
  return found;
};

describe('crop-detail seed data', () => {
  it('covers exactly the 30 reference crops of db/seed/001_reference.sql, once each', () => {
    const slugs = CROP_DETAILS.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect([...slugs].sort()).toEqual(referenceCropSlugs().sort());
    expect(slugs).toHaveLength(30);
  });

  it('BR-265: every crop declares only the sellable grades GRADE_1..GRADE_3, at least one, no repeats', () => {
    for (const c of CROP_DETAILS) {
      expect(c.supportedGrades.length, c.slug).toBeGreaterThan(0);
      expect(new Set(c.supportedGrades).size, c.slug).toBe(c.supportedGrades.length);
      for (const g of c.supportedGrades) expect(['GRADE_1', 'GRADE_2', 'GRADE_3'], c.slug).toContain(g);
    }
  });

  it('BR-264: stage days are whole numbers of at least 1 (none dropped as a 0-day stage) and sum to the harvest days', () => {
    for (const c of CROP_DETAILS) {
      expect(c.stageDays.length, c.slug).toBeGreaterThanOrEqual(5);
      for (const d of c.stageDays) {
        expect(Number.isInteger(d) && d >= 1 && d <= 3650, `${c.slug} ${d}`).toBe(true);
      }
      expect(c.stageDays.reduce((a, b) => a + b, 0), c.slug).toBe(c.expectedHarvestDays);
    }
  });

  it('every crop is a valid admin PATCH body: the seed writes nothing the crop form could not save', () => {
    for (const c of CROP_DETAILS) {
      const patch = planCropDetailsPatch(EMPTY, c);
      const growthStages = c.stageDays.map((days, i) => ({ name: `Stage ${i + 1}`, days }));
      const parsed = updateCropMasterBody.safeParse({ ...patch, growthStages });
      expect(parsed.success ? 'ok' : JSON.stringify(parsed.error.issues), c.slug).toBe('ok');
    }
  });

  it('suitable zones are zone names as db/seed/005_zones.sql stores them (zones.name)', () => {
    const zones = seededZoneNames();
    expect(zones).toEqual(['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone', 'Gudalur Zone']);
    for (const c of CROP_DETAILS) {
      expect(c.suitableZones.length, c.slug).toBeGreaterThan(0);
      for (const z of c.suitableZones) expect(zones, c.slug).toContain(z);
      expect(c.suitableSoils.length, c.slug).toBeGreaterThan(0);
    }
  });

  it('the only botanical-name corrections are the three owner-approved ones', () => {
    expect(BOTANICAL_NAME_CORRECTIONS).toEqual({
      orange: 'Citrus reticulata',
      plum: 'Prunus salicina',
      spinach: 'Beta vulgaris var. bengalensis',
    });
  });
});

describe('planCropDetailsPatch (fill only what is empty)', () => {
  it('fills every field of an empty crop, with harvest days as "<n> days" (the form reads only that shape)', () => {
    const carrot = spec('carrot');
    expect(durationDaysText(110)).toBe('110 days');
    expect(planCropDetailsPatch(EMPTY, carrot)).toEqual({
      nameTa: carrot.nameTa,
      family: carrot.family,
      classification: carrot.classification,
      variety: carrot.variety,
      suitableZones: [...carrot.suitableZones],
      suitableSoils: [...carrot.suitableSoils],
      durationDays: '110 days',
      storageTemp: carrot.storageTemp,
      description: carrot.description,
      supportedGrades: [...carrot.supportedGrades],
      growthPatternKey: carrot.growthPatternKey,
    });
  });

  it('never overwrites a value that is already set, and treats blank text and empty lists as empty', () => {
    const current: CropDetailsCurrent = {
      ...EMPTY,
      nameTa: 'existing',
      family: '   ',
      description: 'Admin wrote this',
      suitableZones: [],
      suitableSoils: ['Black Clay'],
      supportedGrades: ['GRADE_1'],
      growthPatternKey: 'standard',
      durationDays: '90 - 120 days',
      botanicalName: 'Daucus carota',
    };
    const patch = planCropDetailsPatch(current, spec('carrot'));
    expect(patch).not.toHaveProperty('nameTa');
    expect(patch).not.toHaveProperty('description');
    expect(patch).not.toHaveProperty('suitableSoils');
    expect(patch).not.toHaveProperty('supportedGrades');
    expect(patch).not.toHaveProperty('growthPatternKey');
    expect(patch).not.toHaveProperty('durationDays');
    expect(patch).not.toHaveProperty('botanicalName');
    expect(patch.family).toBe('Apiaceae');
    expect(patch.suitableZones).toEqual(['Ooty Zone', 'Coonoor Zone', 'Kotagiri Zone']);
  });

  it('overwrites botanical_name only for orange, plum and spinach, and only when it differs', () => {
    expect(planCropDetailsPatch({ ...EMPTY, botanicalName: 'Citrus sinensis' }, spec('orange')).botanicalName).toBe('Citrus reticulata');
    expect(planCropDetailsPatch({ ...EMPTY, botanicalName: 'Prunus domestica' }, spec('plum')).botanicalName).toBe('Prunus salicina');
    expect(planCropDetailsPatch({ ...EMPTY, botanicalName: 'Spinacia oleracea' }, spec('spinach')).botanicalName).toBe(
      'Beta vulgaris var. bengalensis',
    );
    expect(planCropDetailsPatch({ ...EMPTY, botanicalName: 'Citrus reticulata' }, spec('orange'))).not.toHaveProperty('botanicalName');
    // Any other crop: neither corrected nor filled, even when empty.
    expect(planCropDetailsPatch({ ...EMPTY, botanicalName: 'Musa acuminata' }, spec('banana'))).not.toHaveProperty('botanicalName');
    expect(planCropDetailsPatch(EMPTY, spec('banana'))).not.toHaveProperty('botanicalName');
  });

  it('plans nothing for a crop that already has every field', () => {
    const carrot = spec('carrot');
    const full: CropDetailsCurrent = {
      ...EMPTY,
      ...planCropDetailsPatch(EMPTY, carrot),
      botanicalName: 'Daucus carota',
    } as CropDetailsCurrent;
    expect(planCropDetailsPatch(full, carrot)).toEqual({});
  });
});

describe('crop-detail seed guard', () => {
  const url = 'postgres://u:p@localhost:5432/tohfa_cropseed_scratch';

  it('is opt-in: refuses without SEED_CROP_DETAILS=true', () => {
    expect(cropDetailsSeedRefusal({ DATABASE_URL: url })).toMatch(/SEED_CROP_DETAILS=true/);
    expect(cropDetailsSeedRefusal({ DATABASE_URL: url, SEED_CROP_DETAILS: '1' })).toMatch(/SEED_CROP_DETAILS=true/);
  });

  it('refuses NODE_ENV=production and a missing DATABASE_URL', () => {
    expect(cropDetailsSeedRefusal({ DATABASE_URL: url, SEED_CROP_DETAILS: 'true', NODE_ENV: 'production' })).toMatch(/production/);
    expect(cropDetailsSeedRefusal({ SEED_CROP_DETAILS: 'true' })).toMatch(/DATABASE_URL/);
  });

  it('allows an explicit opt-in with a DATABASE_URL', () => {
    expect(cropDetailsSeedRefusal({ DATABASE_URL: url, SEED_CROP_DETAILS: 'true' })).toBeNull();
  });
});
