/**
 * Draft model and per-step validation of the Add Warehouse wizard. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  capacityToGrams,
  emptyDraft,
  firstInvalidStep,
  nextStep,
  previousStep,
  storageStats,
  toOperatingHours,
  validateContact,
  validateDetails,
  validateImageFile,
  validateOperations,
  validateStorage,
  type WarehouseDraft,
} from '../src/app/features/warehouses/warehouse-draft';

function validDraft(): WarehouseDraft {
  const d = emptyDraft();
  d.details = {
    ...d.details,
    name: 'Kotagiri Warehouse',
    code: 'WH-KTG',
    addressLine1: '12 Market Road',
    state: 'Tamil Nadu',
    district: 'The Nilgiris',
    city: 'Kotagiri',
    pincode: '643217',
  };
  d.contact = { ...d.contact, contactName: 'R. Kumar', mobile: '9876543210' };
  d.storage = { ...d.storage, storageType: 'DRY', capacity: '5000', temperatureControlled: false, humidityMonitored: false };
  return d;
}

describe('step 1 — details', () => {
  it('requires name, code, address line 1, state, district, city and PIN code', () => {
    const errors = validateDetails(emptyDraft().details);
    for (const key of ['name', 'code', 'addressLine1', 'state', 'district', 'city', 'pincode'] as const) {
      assert.equal(errors[key], 'required', key);
    }
    assert.equal(errors.addressLine2, undefined);
    assert.equal(errors.description, undefined);
  });

  it('a PIN code is exactly six digits and does not start with 0', () => {
    const d = validDraft().details;
    assert.equal(validateDetails({ ...d, pincode: '64321' }).pincode, 'pincode');
    assert.equal(validateDetails({ ...d, pincode: '6432170' }).pincode, 'pincode');
    assert.equal(validateDetails({ ...d, pincode: '043217' }).pincode, 'pincode');
    assert.equal(validateDetails({ ...d, pincode: '64321a' }).pincode, 'pincode');
    assert.equal(validateDetails(d).pincode, undefined);
  });

  it('caps the description at 250 characters (the design counter reads 0 / 250)', () => {
    const d = validDraft().details;
    assert.equal(validateDetails({ ...d, description: 'x'.repeat(250) }).description, undefined);
    assert.equal(validateDetails({ ...d, description: 'x'.repeat(251) }).description, 'too_long');
  });

  it('accepts only JPG or PNG images up to the size limit', () => {
    const max = 5 * 1024 * 1024;
    assert.equal(validateImageFile({ type: 'image/png', size: max }, max), null);
    assert.equal(validateImageFile({ type: 'image/jpeg', size: 10 }, max), null);
    assert.equal(validateImageFile({ type: 'image/gif', size: 10 }, max), 'image_type');
    assert.equal(validateImageFile({ type: 'image/png', size: max + 1 }, max), 'image_size');
  });
});

describe('step 2 — contact', () => {
  it('requires the contact person and a valid +91 mobile', () => {
    const errors = validateContact(emptyDraft().contact);
    assert.equal(errors.contactName, 'required');
    assert.equal(errors.mobile, 'required');
  });

  it('a mobile is ten digits starting 6-9; optional numbers are checked only when given', () => {
    const c = validDraft().contact;
    assert.equal(validateContact({ ...c, mobile: '987654321' }).mobile, 'mobile');
    assert.equal(validateContact({ ...c, mobile: '5876543210' }).mobile, 'mobile');
    assert.equal(validateContact({ ...c, alternateMobile: '123' }).alternateMobile, 'mobile');
    assert.equal(validateContact({ ...c, emergencyMobile: '9123456789' }).emergencyMobile, undefined);
    assert.deepEqual(validateContact(c), {});
  });

  it('checks email format only when an email is given', () => {
    const c = validDraft().contact;
    assert.equal(validateContact({ ...c, email: 'ops@tohfa' }).email, 'email');
    assert.equal(validateContact({ ...c, alternateEmail: 'not an email' }).alternateEmail, 'email');
    assert.equal(validateContact({ ...c, email: 'ops@tohfa.org' }).email, undefined);
  });

  it('caps contact notes at 500 characters', () => {
    const c = validDraft().contact;
    assert.equal(validateContact({ ...c, notes: 'x'.repeat(501) }).notes, 'too_long');
  });
});

describe('step 3 — storage', () => {
  it('requires a storage type and a capacity above zero in the API capacity format', () => {
    const s = validDraft().storage;
    const empty = validateStorage(emptyDraft().storage);
    assert.equal(empty.storageType, 'required');
    assert.equal(empty.capacity, 'required');
    assert.equal(validateStorage({ ...s, capacity: '0' }).capacity, 'capacity');
    assert.equal(validateStorage({ ...s, capacity: '1.2345' }).capacity, 'capacity');
    assert.equal(validateStorage({ ...s, capacity: '1234567890' }).capacity, 'capacity');
    assert.equal(validateStorage({ ...s, capacity: '30000.5' }).capacity, undefined);
  });

  it('a temperature range needs both ends and min <= max', () => {
    const s = { ...validDraft().storage, temperatureControlled: true, temperatureCapacity: '100' };
    assert.equal(validateStorage({ ...s, minTemperature: '', maxTemperature: '8' }).minTemperature, 'required');
    assert.equal(validateStorage({ ...s, minTemperature: '9', maxTemperature: '2' }).maxTemperature, 'min_gt_max');
    assert.equal(validateStorage({ ...s, minTemperature: '-18', maxTemperature: '-18' }).maxTemperature, undefined);
  });

  it('humidity is a percentage between 0 and 100 with min <= max', () => {
    const s = { ...validDraft().storage, humidityMonitored: true, humidityCapacity: '100' };
    assert.equal(validateStorage({ ...s, minHumidity: '-1', maxHumidity: '50' }).minHumidity, 'percent');
    assert.equal(validateStorage({ ...s, minHumidity: '40', maxHumidity: '101' }).maxHumidity, 'percent');
    assert.equal(validateStorage({ ...s, minHumidity: '70', maxHumidity: '60' }).maxHumidity, 'min_gt_max');
    assert.deepEqual(validateStorage({ ...s, minHumidity: '60', maxHumidity: '70' }), {});
  });

  it('a controlled-area capacity is required when its toggle is on and cannot exceed the total', () => {
    const s = { ...validDraft().storage, temperatureControlled: true, minTemperature: '2', maxTemperature: '8' };
    assert.equal(validateStorage({ ...s, temperatureCapacity: '' }).temperatureCapacity, 'required');
    assert.equal(validateStorage({ ...s, temperatureCapacity: '6', temperatureUnit: 'TONNE' }).temperatureCapacity, 'exceeds_total');
    assert.equal(validateStorage({ ...s, temperatureCapacity: '5', temperatureUnit: 'TONNE' }).temperatureCapacity, undefined);
  });

  it('the number of storage locations is a whole number when given', () => {
    const s = validDraft().storage;
    assert.equal(validateStorage({ ...s, locationCount: '2.5' }).locationCount, 'whole_number');
    assert.equal(validateStorage({ ...s, locationCount: '4' }).locationCount, undefined);
  });

  it('BR-66: a new warehouse holds no stock, so used is 0 and available is the whole capacity', () => {
    const stats = storageStats({ ...validDraft().storage, capacity: '5', capacityUnit: 'TONNE', locationCount: '3' });
    // 5 tonnes = 5,000 kg = 5,000,000 g.
    assert.deepEqual(stats, { totalGrams: 5_000_000, usedGrams: 0, availableGrams: 5_000_000, utilizationPercent: 0, locations: 3 });
    assert.deepEqual(storageStats(emptyDraft().storage), { totalGrams: 0, usedGrams: 0, availableGrams: 0, utilizationPercent: null, locations: 0 });
  });

  it('converts capacity units exactly', () => {
    assert.equal(capacityToGrams('1.5', 'KG'), 1_500);
    assert.equal(capacityToGrams('1.5', 'TONNE'), 1_500_000);
    assert.equal(capacityToGrams('abc', 'KG'), null);
  });
});

describe('step 4 — operations', () => {
  it('needs at least one operating day and opening before closing', () => {
    const o = validDraft().operations;
    assert.equal(validateOperations({ ...o, days: [] }).days, 'required');
    assert.equal(validateOperations({ ...o, openingTime: '18:00', closingTime: '10:00' }).closingTime, 'time_order');
    assert.equal(validateOperations({ ...o, openingTime: '10:00', closingTime: '10:00' }).closingTime, 'time_order');
    assert.equal(validateOperations({ ...o, openingTime: '', closingTime: '10:00' }).openingTime, 'required');
  });

  it('receiving hours are checked only while receiving is enabled, start before end', () => {
    const o = validDraft().operations;
    assert.equal(validateOperations({ ...o, receivingEnabled: true, receivingStart: '16:00', receivingEnd: '09:00' }).receivingEnd, 'time_order');
    assert.deepEqual(validateOperations({ ...o, receivingEnabled: false, receivingStart: '16:00', receivingEnd: '09:00' }), {});
  });

  it('receiving may start before opening (the design itself shows 09:00 receiving with a 10:00 opening)', () => {
    const o = validDraft().operations;
    assert.deepEqual(validateOperations({ ...o, openingTime: '10:00', closingTime: '18:00', receivingStart: '09:00', receivingEnd: '16:00' }), {});
  });

  it('BR-80: operating hours map to all seven weekdays, closed or open/close in 24-hour HH:MM', () => {
    const hours = toOperatingHours({ ...validDraft().operations, days: ['mon', 'wed'], openingTime: '10:00', closingTime: '18:00' });
    assert.deepEqual(Object.keys(hours), ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    assert.deepEqual(hours.mon, { closed: false, open: '10:00', close: '18:00' });
    assert.deepEqual(hours.tue, { closed: true });
    assert.deepEqual(hours.wed, { closed: false, open: '10:00', close: '18:00' });
  });
});

describe('wizard gating', () => {
  it('reports the first step with an error, or null when the draft is complete', () => {
    assert.equal(firstInvalidStep(emptyDraft()), 'details');
    const d = validDraft();
    assert.equal(firstInvalidStep(d), null);
    assert.equal(firstInvalidStep({ ...d, contact: { ...d.contact, mobile: '' } }), 'contact');
  });

  it('steps move one at a time and stop at either end', () => {
    assert.equal(nextStep('details'), 'contact');
    assert.equal(nextStep('storage'), 'operations');
    assert.equal(nextStep('operations'), null);
    assert.equal(previousStep('contact'), 'details');
    assert.equal(previousStep('details'), null);
  });

  it('the capacity tiles follow the total as it is typed, in either unit', () => {
    const s = validDraft().storage;
    assert.equal(storageStats({ ...s, capacity: '' }).totalGrams, 0);
    assert.equal(storageStats({ ...s, capacity: '250.5' }).availableGrams, 250_500);
    assert.equal(storageStats({ ...s, capacity: '2', capacityUnit: 'TONNE' }).totalGrams, 2_000_000);
    assert.equal(storageStats({ ...s, capacity: '12abc' }).totalGrams, 0);
    assert.equal(storageStats({ ...s, locationCount: '2.5' }).locations, 0);
  });
});
