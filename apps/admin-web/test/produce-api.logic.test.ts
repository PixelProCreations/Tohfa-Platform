/** Produce & Crop: exact query strings, write bodies, upload rules. Run with `npm run test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calendarEventsQuery,
  calendarQuery,
  catalogOptionsQuery,
  createCatalogOptionPayload,
  createCropPayload,
  cropImageSignBody,
  farmersQuery,
  isCropImageUploadIdRejected,
  platformEventsQuery,
  recordCountQuery,
  recordListQuery,
  referenceValuesPayload,
} from '../src/app/features/produce/produce-api.logic';

describe('queries', () => {
  it('BR-142: asks for records with the total, a comma-joined status and no blank q', () => {
    assert.deepEqual(recordListQuery({ statuses: ['GROWING', 'PLANNED'], zoneId: 'z', q: '  ' }), { zoneId: 'z', status: 'GROWING,PLANNED', includeTotal: 'true' });
    assert.deepEqual(recordListQuery({ q: ' carrot ', statuses: [] }, 'cur'), { q: 'carrot', includeTotal: 'true', cursor: 'cur' });
    assert.deepEqual(recordCountQuery({ cropId: 'c' }), { cropId: 'c', limit: '1', includeTotal: 'true' });
  });
  it('asks the calendar by month and the events by day', () => {
    assert.deepEqual(calendarQuery('2026-12', { farmerId: 'f', q: '' }), { farmerId: 'f', month: '2026-12' });
    assert.deepEqual(calendarEventsQuery('2026-12-05', {}), { date: '2026-12-05' });
    assert.deepEqual(calendarEventsQuery('2026-12-05', { q: 'x' }, 'c2'), { q: 'x', date: '2026-12-05', cursor: 'c2' });
  });
  it('BR-274: always asks for retired options; parentId only when given', () => {
    assert.deepEqual(catalogOptionsQuery({ kind: 'TOOL' }), { kind: 'TOOL', includeInactive: 'true' });
    assert.deepEqual(catalogOptionsQuery({ kind: 'LIVESTOCK_BREED', parentId: 's' }), { kind: 'LIVESTOCK_BREED', parentId: 's', includeInactive: 'true' });
  });
  it('asks for one page of 100 events and searches farmers only when typed', () => {
    assert.deepEqual(platformEventsQuery(), { page: '1', limit: '100' });
    assert.deepEqual(farmersQuery(' '), {});
    assert.deepEqual(farmersQuery(' ash '), { q: 'ash' });
  });
});

describe('write bodies are allow-lists', () => {
  it('BR-257: a crop create drops blanks, empty lists and unknown keys', () => {
    const body = createCropPayload({ name: 'Beet', categoryId: 'k', nameTa: '', family: 'F', suitableZones: [], growthStages: [{ name: 'A', days: 3 }], rogue: 1 } as never);
    assert.deepEqual(body, { name: 'Beet', categoryId: 'k', family: 'F', growthStages: [{ name: 'A', days: 3 }] });
  });
  it('BR-307: reference values always carry exactly the six keys', () => {
    const body = referenceValuesPayload({ soilPhMin: 5.5, soilPhMax: 7, nKgPerHa: null, pKgPerHa: null, kKgPerHa: null, note: null, cropId: 'x' } as never);
    assert.deepEqual(Object.keys(body), ['soilPhMin', 'soilPhMax', 'nKgPerHa', 'pKgPerHa', 'kKgPerHa', 'note']);
  });
  it('BR-274: an option create keeps sortOrder 0 and drops blanks', () => {
    assert.deepEqual(createCatalogOptionPayload({ kind: 'TOOL', name: 'Hoe', nameTa: '', parentId: '', sortOrder: 0 }), { kind: 'TOOL', name: 'Hoe', sortOrder: 0 });
  });
});

describe('BR-263: crop image upload', () => {
  const file = (name: string, type: string, size: number) => ({ name, type, size });
  it('signs JPEG, PNG and WebP as CROP_IMAGE only', () => {
    assert.deepEqual(cropImageSignBody(file('a.jpg', 'image/jpeg', 10)), { purpose: 'CROP_IMAGE', contentType: 'image/jpeg', sizeBytes: 10, fileName: 'a.jpg' });
    assert.equal(cropImageSignBody(file('a.webp', '', 10))?.contentType, 'image/webp');
    assert.equal(cropImageSignBody(file('a.pdf', 'application/pdf', 10)), null);
    assert.equal(cropImageSignBody(file('a.jpg', 'image/heic', 10)), null);
  });
  it('refuses a file over the signing limit', () => {
    assert.notEqual(cropImageSignBody(file('a.png', 'image/png', 26_214_400)), null);
    assert.equal(cropImageSignBody(file('a.png', 'image/png', 26_214_401)), null);
  });
  it('recognises a refused imageUploadId', () => {
    const err = (field: string, code = 'VALIDATION_FAILED') => ({ problem: { code, status: 422, errors: { [field]: ['no'] } } });
    assert.equal(isCropImageUploadIdRejected(err('body.imageUploadId')), true);
    assert.equal(isCropImageUploadIdRejected(err('body.name')), false);
    assert.equal(isCropImageUploadIdRejected(err('body.imageUploadId', 'CONFLICT')), false);
  });
});
