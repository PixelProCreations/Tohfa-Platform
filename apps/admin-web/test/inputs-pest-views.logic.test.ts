/** Inputs & Pest Management: the URL's view, Back targets, permission gating, query strings and catalogue. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { inputsListParams, listParams } from '../src/app/features/inputs-pest/inputs-pest-api.logic';
import {
  INPUTS_PEST_VIEWS,
  PERM,
  deniedView,
  inputsPestQueryParams,
  isElevatedAdmin,
  parentView,
  parseInputsPestView,
} from '../src/app/features/inputs-pest/inputs-pest-views.logic';
import { INPUTS_PEST_STRINGS, ipt } from '../src/app/features/inputs-pest/inputs-pest.strings';

const can = (...codes: string[]) => (code: string): boolean => codes.includes(code);
const ALL = can(PERM.inputsManage, PERM.inputsView, PERM.pestView, PERM.pestManage, PERM.crops);

describe('views', () => {
  it('has the 15 mobile sub-screens and opens home for a removed or unknown view', () => {
    assert.equal(INPUTS_PEST_VIEWS.length, 15);
    for (const view of INPUTS_PEST_VIEWS) assert.equal(parseInputsPestView(view), view);
    for (const gone of ['report_incident', 'guides_library', '', undefined, null]) assert.equal(parseInputsPestView(gone), 'home');
  });
  it('Back goes where the mobile flow goes', () => {
    assert.equal(parentView('home'), null);
    for (const v of ['catalog', 'pest_library', 'application_guides', 'pest_incidents', 'weather_notes'] as const) assert.equal(parentView(v), 'home');
    for (const v of ['add_input', 'edit_input', 'input_detail'] as const) assert.equal(parentView(v), 'catalog');
    for (const v of ['add_pest', 'edit_pest'] as const) assert.equal(parentView(v), 'pest_library');
    for (const v of ['add_guide', 'edit_guide'] as const) assert.equal(parentView(v), 'application_guides');
    assert.equal(parentView('incident_detail'), 'pest_incidents');
    assert.equal(parentView('weather_note_form'), 'weather_notes');
  });
  it('keeps home clean and carries the id', () => {
    assert.deepEqual(inputsPestQueryParams({ view: 'home' }), {});
    assert.deepEqual(inputsPestQueryParams({ view: 'edit_pest', id: 'p1' }), { view: 'edit_pest', id: 'p1' });
  });
});

describe('permission gating', () => {
  it('uses the codes docs/rbac.json defines', () => {
    const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const codes = new Set(rbac.permissions.map((p) => p.code));
    for (const code of Object.values(PERM)) assert.equal(codes.has(code), true, code);
  });
  it('a holder of every code opens every view', () => {
    for (const view of INPUTS_PEST_VIEWS) assert.equal(deniedView(view, ALL), null, view);
  });
  it('without inputs.catalog.manage nothing opens (the mobile row is gated by it)', () => {
    for (const view of INPUTS_PEST_VIEWS) assert.notEqual(deniedView(view, can(PERM.inputsView, PERM.pestView, PERM.pestManage)), null, view);
  });
  it('BR-310: weather notes need pest.library.manage even to read', () => {
    const viewer = can(PERM.inputsManage, PERM.inputsView, PERM.pestView);
    assert.deepEqual(deniedView('weather_notes', viewer), { title: 'weatherNotes.noAccess.title', body: 'weatherNotes.noAccess.body' });
    assert.notEqual(deniedView('weather_note_form', viewer), null);
    assert.equal(deniedView('pest_library', viewer), null);
    assert.notEqual(deniedView('add_pest', viewer), null);
    assert.notEqual(deniedView('edit_guide', viewer), null);
  });
  it('each list says what is missing in the mobile words', () => {
    const bare = can(PERM.inputsManage);
    assert.equal(deniedView('home', bare), null);
    assert.equal(deniedView('catalog', bare)?.title, 'inputsCatalog.list.noAccess');
    assert.equal(deniedView('pest_library', bare)?.title, 'pestCatalog.list.noAccess.title');
    assert.equal(deniedView('application_guides', bare)?.title, 'pestCatalog.guides.noAccess.title');
  });
  it('the elevated detail layout follows the two mobile codes', () => {
    assert.equal(isElevatedAdmin(can('admin.decision.override')), true);
    assert.equal(isElevatedAdmin(can('system.config.manage')), true);
    assert.equal(isElevatedAdmin(ALL), false);
  });
});

describe('query strings', () => {
  it('BR-235: sends status and a trimmed search only when set, and the cursor of the next page', () => {
    assert.deepEqual(inputsListParams({}), {});
    assert.deepEqual(inputsListParams({ status: 'PENDING', search: 'neem' }), { status: 'PENDING', search: 'neem' });
    assert.deepEqual(inputsListParams({ search: 'neem' }, 'c2'), { search: 'neem', cursor: 'c2' });
  });
  it('BR-308 / BR-309: limit always, includeInactive only when asked for', () => {
    assert.deepEqual(listParams({ limit: 100 }), { limit: '100' });
    assert.deepEqual(listParams({ limit: 100, includeInactive: true }), { limit: '100', includeInactive: 'true' });
  });
});

describe('catalogue', () => {
  it('interpolates like the mobile t()', () => {
    assert.equal(ipt('inputsCatalog.list.requested', { date: '1 Oct 2026' }), 'Requested 1 Oct 2026');
    assert.equal(ipt('weatherNotes.form.error.noteTooLong', { max: 2000 }), 'Keep the note to 2000 characters or fewer.');
  });
  it('has no mojibake from a bad copy', () => {
    for (const [key, value] of Object.entries(INPUTS_PEST_STRINGS)) assert.equal(/\u00c3|\u00c2|\u00e2\u20ac|\ufffd/.test(value), false, key);
  });
});
