/** Farm Data master lists (Plants, Livestock, Assets), BR-274 / BR-306. Run with `npm run test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ASSET_KINDS,
  PLANT_TAB_KINDS,
  buildCatalogCreateBody,
  buildCatalogPatchBody,
  catalogCodeNote,
  catalogErrorText,
  catalogFormValues,
  catalogKpis,
  catalogProblemText,
  catalogScopeFor,
  catalogUsageText,
  filterCatalogOptions,
  livestockKpis,
  validateCatalogForm,
} from '../src/app/features/produce/produce-catalog.logic';
import type { CatalogOptionDto } from '../src/app/features/produce/produce.types';

const opt = (over: Partial<CatalogOptionDto> = {}): CatalogOptionDto => ({
  id: 'o1', kind: 'TOOL', parentId: null, code: null, name: 'Hoe', nameTa: null, sortOrder: 10, isActive: true, usageCount: 0, ...over,
});

describe('BR-274: scopes', () => {
  it('maps each tab to its list', () => {
    assert.deepEqual(catalogScopeFor('plants', 'TOOL', null), { kind: 'PLANT_TYPE' });
    assert.deepEqual(catalogScopeFor('plants', 'TOOL', null, 'INPUT_PURPOSE'), { kind: 'INPUT_PURPOSE' });
    assert.deepEqual(catalogScopeFor('assets', 'FUEL_TYPE', null), { kind: 'FUEL_TYPE' });
    assert.deepEqual(catalogScopeFor('livestock', 'TOOL', null), { kind: 'LIVESTOCK_SPECIES' });
    assert.deepEqual(catalogScopeFor('livestock', 'TOOL', { id: 's', name: 'Cow' }), { kind: 'LIVESTOCK_BREED', parent: { id: 's', name: 'Cow' } });
    assert.deepEqual([...ASSET_KINDS], ['TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE']);
    assert.deepEqual([...PLANT_TAB_KINDS], ['PLANT_TYPE', 'APPLICATION_METHOD', 'INPUT_PURPOSE']);
  });
});

describe('BR-274: counts and list', () => {
  it('counts options and dashes before load', () => {
    assert.equal(catalogKpis(undefined), undefined);
    assert.deepEqual(catalogKpis([opt(), opt({ id: 'o2', isActive: false, usageCount: 3 })]), { total: 2, active: 1, retired: 1, inUse: 1 });
    assert.deepEqual(livestockKpis([opt({ isActive: false })], undefined), { species: 1, activeSpecies: 0, breeds: undefined, retired: undefined });
    assert.equal(livestockKpis([opt({ isActive: false })], [opt({ isActive: false })]).retired, 2);
  });
  it('words usage and filters by either name', () => {
    assert.equal(catalogUsageText(0), 'Not used by any farm record yet');
    assert.equal(catalogUsageText(1), 'Used by 1 farm record');
    assert.equal(catalogUsageText(4), 'Used by 4 farm records');
    assert.equal(filterCatalogOptions([opt(), opt({ id: 'b', name: 'Axe', nameTa: 'கோடரி' })], 'கோட').length, 1);
  });
});

describe('BR-274: form', () => {
  const v = (over = {}) => ({ name: 'Hoe', nameTa: '', sortOrder: '', ...over });
  it('needs a name of 1..120 and a whole sort order 0..100000', () => {
    assert.equal(validateCatalogForm(v()), null);
    assert.equal(validateCatalogForm(v({ name: '  ' })), 'produce.catalog.form.error.nameRequired');
    assert.equal(validateCatalogForm(v({ name: 'x'.repeat(121) })), 'produce.catalog.form.error.nameTooLong');
    assert.equal(validateCatalogForm(v({ nameTa: 'x'.repeat(121) })), 'produce.catalog.form.error.nameTaTooLong');
    for (const bad of ['1.5', '-1', '100001', 'a']) assert.equal(validateCatalogForm(v({ sortOrder: bad })), 'produce.catalog.form.error.sortOrder');
    assert.equal(validateCatalogForm(v({ sortOrder: '100000' })), null);
    assert.equal(catalogProblemText('produce.catalog.form.error.sortOrder'), 'Sort order must be a whole number from 0 to 100000.');
  });
  it('creates with the species of a breed and only what was typed', () => {
    assert.deepEqual(buildCatalogCreateBody({ kind: 'LIVESTOCK_BREED', parent: { id: 's', name: 'Cow' } }, v({ name: ' Gir ', sortOrder: '5' })), {
      kind: 'LIVESTOCK_BREED', name: 'Gir', parentId: 's', sortOrder: 5,
    });
  });
  it('patches only what changed; clearing the Tamil name sends null', () => {
    const item = opt({ nameTa: 'ம' });
    assert.deepEqual(buildCatalogPatchBody(item, catalogFormValues(item)), {});
    assert.deepEqual(buildCatalogPatchBody(item, v({ name: 'Spade', sortOrder: '' })), { name: 'Spade', nameTa: null });
  });
  it('BR-306: explains the code of an input purpose only', () => {
    assert.equal(catalogCodeNote('TOOL', undefined), null);
    assert.match(catalogCodeNote('INPUT_PURPOSE', undefined) ?? '', /^A code is made/);
    assert.match(catalogCodeNote('INPUT_PURPOSE', opt({ code: 'PEST' })) ?? '', /^Code: PEST\./);
  });
  it('words a 409 as a duplicate and a 422 as invalid', () => {
    assert.equal(catalogErrorText({ problem: { status: 409, code: 'CONFLICT' } }), 'This list already has an option with that name.');
    assert.equal(catalogErrorText({ problem: { status: 422, code: 'X' } }), 'Some details are missing or not valid. Check them and try again.');
  });
});
