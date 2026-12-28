/** Produce & Crop: URL state, permission gating, farm-record form fields and the string catalogue. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  PERM,
  FARM_DATA_TABS,
  canOpenProduceView,
  canOpenFarmData,
  farmDataCtas,
  findCrop,
  parentTarget,
  parseFarmDataTab,
  parseProduceView,
  parseRecordTab,
  produceQueryParams,
} from '../src/app/features/produce/produce-views.logic';
import { DEFAULT_FIELD_OPTIONS, LIVESTOCK_STEPS, RECORD_SECTIONS, RECORD_TABS } from '../src/app/features/produce/produce-farm-record.logic';
import { PRODUCE_STRINGS, pt } from '../src/app/features/produce/produce.strings';

const can = (...codes: string[]) => (code: string) => codes.includes(code);

describe('URL state', () => {
  it('falls back to the calendar and the Crops tab', () => {
    assert.equal(parseProduceView(null), 'calendar');
    assert.equal(parseProduceView('crop_compare'), 'calendar');
    assert.equal(parseProduceView('product_listings'), 'calendar');
    assert.equal(parseProduceView('farm_data'), 'farm_data');
    assert.equal(parseFarmDataTab('x'), 'crop_types');
    assert.equal(parseRecordTab('Assets'), 'Assets');
    assert.equal(parseRecordTab(null), 'Diary');
  });
  it('writes only the params a view reads', () => {
    assert.deepEqual(produceQueryParams({ view: 'calendar' }), {});
    assert.deepEqual(produceQueryParams({ view: 'crop_form', id: 'c1', mode: 'view' }), { view: 'crop_form', id: 'c1', mode: 'view' });
    assert.deepEqual(produceQueryParams({ view: 'farm_data', tab: 'assets', id: undefined }), { view: 'farm_data', tab: 'assets' });
  });
  it('goes back like the mobile flow', () => {
    assert.equal(parentTarget({ view: 'calendar' }), null);
    assert.deepEqual(parentTarget({ view: 'farm_data' }), { view: 'calendar' });
    assert.deepEqual(parentTarget({ view: 'crop_form' }), { view: 'farm_data', tab: 'crop_types' });
    assert.deepEqual(parentTarget({ view: 'event_form' }), { view: 'farm_data', tab: 'platform_events' });
    assert.deepEqual(parentTarget({ view: 'record_form', tab: 'Livestock' }), { view: 'farm_data', tab: 'livestock' });
    assert.deepEqual(parentTarget({ view: 'record', from: 'history' }), { view: 'history' });
    assert.deepEqual(parentTarget({ view: 'record' }), { view: 'breakdown' });
  });
  it('finds a crop by id, code or slug (the inventory link carries a code)', () => {
    const crops = [{ id: 'u1', code: 'CRP-001', slug: 'carrot' }];
    for (const key of ['u1', 'CRP-001', 'carrot']) assert.equal(findCrop(crops, key)?.id, 'u1');
    assert.equal(findCrop(crops, 'x'), undefined);
  });
});

describe('permission gating', () => {
  it('needs the calendar code everywhere', () => {
    assert.equal(canOpenProduceView('calendar', can()), false);
    assert.equal(canOpenProduceView('calendar', can(PERM.calendar)), true);
    assert.equal(canOpenProduceView('crop_form', can(PERM.crops)), false);
  });
  it('opens each form only with its own endpoint code', () => {
    assert.equal(canOpenProduceView('crop_form', can(PERM.calendar)), false);
    assert.equal(canOpenProduceView('crop_form', can(PERM.calendar, PERM.crops)), true);
    assert.equal(canOpenProduceView('event_form', can(PERM.calendar, PERM.crops)), false);
    assert.equal(canOpenProduceView('event_form', can(PERM.calendar, PERM.events)), true);
  });
  it('opens Farm Data with any of the three manage codes, like the mobile tile', () => {
    assert.equal(canOpenFarmData(can(PERM.calendar)), false);
    for (const code of [PERM.crops, PERM.diary, PERM.events]) assert.equal(canOpenFarmData(can(code)), true);
    assert.equal(canOpenFarmData(can(PERM.catalog)), false);
  });
  it('shows each tab its CTAs by permission', () => {
    const all = can(PERM.crops, PERM.diary, PERM.events, PERM.catalog);
    assert.deepEqual(farmDataCtas('crop_types', all), ['addCropType']);
    assert.deepEqual(farmDataCtas('plants', all), ['addCatalogOption', 'plantCrop']);
    assert.deepEqual(farmDataCtas('livestock', all), ['addCatalogOption', 'registerAnimal']);
    assert.deepEqual(farmDataCtas('assets', can()), ['registerAsset']);
    assert.deepEqual(farmDataCtas('diary_activity', all), ['addDiaryEntry']);
    assert.deepEqual(farmDataCtas('platform_events', can(PERM.crops)), []);
  });
  it('uses only codes docs/rbac.json defines', () => {
    const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const known = new Set(rbac.permissions.map((p) => p.code));
    for (const code of Object.values(PERM)) assert.ok(known.has(code), code);
  });
  it('keeps the mobile tab order', () => {
    assert.deepEqual(FARM_DATA_TABS.map((t) => t.tab), ['diary_activity', 'plants', 'crop_types', 'livestock', 'assets', 'platform_events']);
  });
});

describe('farm record form', () => {
  it('has the five tabs and five livestock steps', () => {
    assert.deepEqual([...RECORD_TABS], ['Diary', 'Plant', 'Crops', 'Livestock', 'Assets']);
    assert.deepEqual(LIVESTOCK_STEPS.map((s) => s.title), [
      'Step 1: Basic Information', 'Step 2: Feed Record', 'Step 3: Production Record', 'Step 4: Breeding Record', 'Step 5: Health Record',
    ]);
  });
  it('gives every select a known option list and every field a unique key per tab', () => {
    const groups = [...Object.values(RECORD_SECTIONS), LIVESTOCK_STEPS];
    for (const sections of groups) {
      const keys = sections.flatMap((s) => s.fields.map((f) => f.key));
      assert.equal(new Set(keys).size, keys.length);
      for (const f of sections.flatMap((s) => s.fields)) if (f.kind === 'select') assert.ok(f.key in DEFAULT_FIELD_OPTIONS, f.key);
    }
  });
});

describe('strings', () => {
  it('fills placeholders like the mobile t()', () => {
    assert.equal(pt('produce.calendar.subtitle', { month: 'December 2026', count: 3 }), 'December 2026 · 3 crop records');
  });
  it('has no mojibake and no blanks', () => {
    for (const [k, v] of Object.entries(PRODUCE_STRINGS)) {
      assert.ok(v.trim() !== '', k);
      assert.ok(!/Ã|â€|Â·|\uFFFD/.test(v), k);
    }
  });
});
