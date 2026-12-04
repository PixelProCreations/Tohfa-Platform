/**
 * Edit Warehouse (designs 16–19): mapping a `Warehouse` into the edit draft, deciding what would be
 * sent to PATCH /warehouses/{id} (BR-80) and PATCH /warehouses/{id}/capacity (BR-66) once the
 * screens are reconnected, the edit-only field rules, and the mock that currently serves the
 * screens. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCapacityChange,
  buildProfilePatch,
  cloneEditDraft,
  draftFromWarehouse,
  e164ToLocal,
  editErrors,
  firstBlockingStep,
  gramsToKgString,
  isEditDirty,
  kgStringToInput,
  parseOperatingHours,
  EDIT_LIMITS,
  EDIT_STORAGE_TYPES,
  validateEditStep,
  type WarehouseDetail,
} from '../src/app/features/warehouses/warehouse-edit-draft';
import { mockLoad, mockReset, mockSave } from '../src/app/features/warehouses/warehouse-edit.mock';

const WEEKDAY = { closed: false, open: '08:00', close: '18:00' } as const;
const CLOSED = { closed: true } as const;

function warehouse(over: Partial<WarehouseDetail> = {}): WarehouseDetail {
  return {
    id: '3f1b7c2e-2a44-4f0e-9b1a-6b0d2f0f1a01',
    code: 'CNR',
    name: 'Coonoor Warehouse',
    type: 'MAIN',
    address: 'Near Vegetable Market',
    city: 'Coonoor',
    pincode: '643101',
    latitude: 11.353,
    longitude: 76.795,
    capacityKg: '50000.000',
    contactPhone: '+919876543210',
    operatingHours: { mon: WEEKDAY, tue: WEEKDAY, wed: WEEKDAY, thu: WEEKDAY, fri: WEEKDAY, sat: CLOSED, sun: CLOSED },
    isMarketDayVenue: false,
    marketDayOfWeek: null,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    staffCount: 3,
    ...over,
  };
}

describe('mapping a Warehouse into the edit draft', () => {
  it('prefills every field the API returns', () => {
    const { draft, hoursUniform } = draftFromWarehouse(warehouse(), { storageLocationCount: 3 });
    assert.equal(draft.details.name, 'Coonoor Warehouse');
    assert.equal(draft.details.code, 'CNR');
    assert.equal(draft.details.type, 'MAIN');
    assert.equal(draft.details.status, 'ACTIVE');
    assert.equal(draft.details.addressLine1, 'Near Vegetable Market');
    assert.equal(draft.details.city, 'Coonoor');
    assert.equal(draft.details.pincode, '643101');
    assert.equal(draft.details.latitude, 11.353);
    assert.equal(draft.contact.mobile, '9876543210');
    assert.equal(draft.storage.capacity, '50000');
    assert.equal(draft.storage.capacityUnit, 'KG');
    assert.equal(draft.storage.locationCount, '3');
    assert.deepEqual(draft.operations.days, ['mon', 'tue', 'wed', 'thu', 'fri']);
    assert.equal(draft.operations.openingTime, '08:00');
    assert.equal(draft.operations.closingTime, '18:00');
    assert.equal(hoursUniform, true);
  });

  it('leaves fields the API does not return empty rather than inventing them', () => {
    const { draft } = draftFromWarehouse(warehouse({ address: null, city: null, pincode: null, contactPhone: null, capacityKg: null }));
    assert.equal(draft.details.addressLine1, '');
    assert.equal(draft.details.state, '');
    assert.equal(draft.details.district, '');
    assert.equal(draft.contact.email, '');
    assert.equal(draft.contact.mobile, '');
    assert.equal(draft.storage.capacity, '');
    assert.equal(draft.storage.storageType, '');
    assert.equal(draft.storage.temperatureControlled, false);
    assert.equal(draft.storage.humidityMonitored, false);
  });

  it('maps an inactive warehouse and a SUB type', () => {
    const { draft } = draftFromWarehouse(warehouse({ isActive: false, type: 'SUB' }));
    assert.equal(draft.details.status, 'INACTIVE');
    assert.equal(draft.details.type, 'SUB');
  });

  it('reads +91 numbers as ten local digits and keeps any other number unchanged', () => {
    assert.equal(e164ToLocal('+919876543210'), '9876543210');
    assert.equal(e164ToLocal('+14155550100'), '+14155550100');
    assert.equal(e164ToLocal(null), '');
  });

  it('formats kg strings for the input and back', () => {
    assert.equal(kgStringToInput('50000.000'), '50000');
    assert.equal(kgStringToInput('12.500'), '12.5');
    assert.equal(kgStringToInput(null), '');
    assert.equal(gramsToKgString(50_000_000), '50000.000');
    assert.equal(gramsToKgString(12_345), '12.345');
  });
});

describe('BR-80b: reading operating hours', () => {
  it('BR-80b: reads a full week of open and closed days', () => {
    const parsed = parseOperatingHours(warehouse().operatingHours);
    assert.deepEqual(parsed, {
      days: ['mon', 'tue', 'wed', 'thu', 'fri'],
      openingTime: '08:00',
      closingTime: '18:00',
      uniform: true,
    });
  });

  it('BR-80b: reports days with different hours as not uniform', () => {
    const hours = { ...(warehouse().operatingHours as object), sat: { closed: false, open: '09:00', close: '13:00' } };
    assert.equal(parseOperatingHours(hours)?.uniform, false);
  });

  it('BR-80b: rejects a value that is not the OperatingHours shape', () => {
    assert.equal(parseOperatingHours(null), null);
    assert.equal(parseOperatingHours({ mon: WEEKDAY }), null);
    assert.equal(parseOperatingHours('Mon–Fri 9–6'), null);
  });
});

describe('BR-80: what PATCH /warehouses/{id} is sent', () => {
  it('BR-80e: sends nothing when nothing changed', () => {
    const { draft } = draftFromWarehouse(warehouse());
    assert.equal(buildProfilePatch(draft, cloneEditDraft(draft)), null);
  });

  it('BR-80a: sends only contactPhone and operatingHours, never local-only fields', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.details.name = 'Renamed';
    draft.details.description = 'New description';
    draft.contact.email = 'ops@tohfa.org';
    draft.contact.mobile = '9123456789';
    draft.operations.days = ['mon', 'tue'];
    const patch = buildProfilePatch(baseline, draft);
    assert.ok(patch);
    assert.deepEqual(Object.keys(patch).sort(), ['contactPhone', 'operatingHours']);
    assert.equal(patch.contactPhone, '+919123456789');
  });

  it('BR-80a: a changed phone alone sends only contactPhone', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.contact.mobile = '9123456789';
    assert.deepEqual(buildProfilePatch(baseline, draft), { contactPhone: '+919123456789' });
  });

  it('BR-80b: operating hours are sent as all seven weekdays, closed or open/close', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.operations.days = ['mon', 'sat'];
    draft.operations.openingTime = '07:30';
    const patch = buildProfilePatch(baseline, draft);
    assert.deepEqual(patch, {
      operatingHours: {
        mon: { closed: false, open: '07:30', close: '18:00' },
        tue: CLOSED,
        wed: CLOSED,
        thu: CLOSED,
        fri: CLOSED,
        sat: { closed: false, open: '07:30', close: '18:00' },
        sun: CLOSED,
      },
    });
  });

  it('BR-80a: receiving hours, quality check and holidays are not sent', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.operations.receivingEnabled = !draft.operations.receivingEnabled;
    draft.operations.qualityCheckArea = !draft.operations.qualityCheckArea;
    draft.operations.holidays = [{ id: 1, date: '2026-12-25', reason: 'Christmas' }];
    assert.equal(buildProfilePatch(baseline, draft), null);
  });
});

describe('BR-66: what PATCH /warehouses/{id}/capacity is sent', () => {
  it('BR-66: sends a changed capacity as a kg decimal string', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.storage.capacity = '60';
    draft.storage.capacityUnit = 'TONNE';
    const kg = buildCapacityChange(baseline, draft);
    assert.equal(kg, '60000.000');
    assert.match(kg ?? '', /^\d{1,9}(\.\d{1,3})?$/);
  });

  it('BR-66: the same capacity in another unit is not a change', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.storage.capacity = '50';
    draft.storage.capacityUnit = 'TONNE';
    assert.equal(buildCapacityChange(baseline, draft), null);
  });

  it('BR-66: an invalid capacity is never sent', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.storage.capacity = '0';
    assert.equal(buildCapacityChange(baseline, draft), null);
  });
});

describe('edit-only field rules', () => {
  it('allows a description up to the edit design’s 500 characters, and no more', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.details.description = 'x'.repeat(EDIT_LIMITS.descriptionMax);
    assert.equal(editErrors('details', draft, baseline)['description'], undefined);
    draft.details.description = 'x'.repeat(EDIT_LIMITS.descriptionMax + 1);
    assert.equal(editErrors('details', draft, baseline)['description'], 'too_long');
  });

  it('accepts General + Cold Storage as a storage type', () => {
    assert.ok(EDIT_STORAGE_TYPES.includes('GENERAL_COLD'));
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.storage.storageType = 'GENERAL_COLD';
    assert.equal(editErrors('storage', draft, baseline)['storageType'], undefined);
  });
});

describe('mock data (designs 16–19)', () => {
  it('prefills every tab with the design values, for any id', () => {
    const data = mockLoad('any-id');
    const d = data.draft;
    assert.equal(data.warehouse.id, 'any-id');
    assert.equal(data.displayId, 'WH-002');
    assert.equal(d.details.name, 'Coonoor Warehouse');
    assert.equal(d.details.code, 'CNR');
    assert.equal(d.details.type, 'MAIN');
    assert.equal(d.details.status, 'ACTIVE');
    assert.equal(d.details.addressLine2, 'Mettupalayam Road');
    assert.equal(d.details.state, 'Tamil Nadu');
    assert.equal(d.details.district, 'Nilgiris');
    assert.equal(d.contact.contactName, 'Suresh Kumar');
    assert.equal(d.contact.mobile, '9876543210');
    assert.equal(d.contact.alternateMobile, '9123456789');
    assert.equal(d.contact.emergencyMobile, '8765432109');
    assert.equal(d.storage.storageType, 'GENERAL_COLD');
    assert.equal(d.storage.capacity, '50000');
    assert.equal(d.storage.temperatureControlled, true);
    assert.equal(d.storage.humidityMonitored, true);
    assert.deepEqual(d.operations.days, ['mon', 'tue', 'wed', 'thu', 'fri']);
    assert.equal(d.operations.openingTime, '08:00');
    assert.equal(d.operations.closingTime, '18:00');
    assert.equal(d.operations.receivingEnd, '16:00');
    assert.deepEqual(d.operations.holidays, []);
    assert.equal(data.capacity.usedKg, '32450.000');
    assert.equal(data.capacity.utilizationPercent, 64.9);
    assert.equal(data.activeLocations, 3);
  });

  it('the mock draft passes every tab’s validation', () => {
    const { draft } = mockLoad('x');
    for (const step of ['details', 'contact', 'storage', 'operations'] as const) {
      assert.deepEqual(validateEditStep(step, draft), {}, step);
    }
  });

  it('saving replaces the mock record, and the next load returns it', () => {
    const { draft } = mockLoad('x');
    draft.contact.notes = 'Changed';
    draft.storage.capacity = '60000';
    mockSave('x', draft);
    const again = mockLoad('y');
    assert.equal(again.draft.contact.notes, 'Changed');
    assert.equal(again.capacity.capacityKg, '60000.000');
    mockReset();
    assert.equal(mockLoad('x').draft.contact.notes.startsWith('Available for warehouse operations'), true);
  });

  it('a loaded draft is a copy: editing it does not change the mock until saved', () => {
    const { draft } = mockLoad('x');
    draft.details.name = 'Edited';
    assert.equal(mockLoad('x').draft.details.name, 'Coonoor Warehouse');
  });
});

describe('dirty check and validation against the loaded values', () => {
  it('is clean right after loading and dirty after any edit', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    assert.equal(isEditDirty(baseline, draft), false);
    draft.contact.notes = 'x';
    assert.equal(isEditDirty(baseline, draft), true);
  });

  it('does not block on a required field that was already empty when loaded', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse({ contactPhone: null }));
    const draft = cloneEditDraft(baseline);
    assert.deepEqual(editErrors('details', draft, baseline), {});
    assert.deepEqual(editErrors('contact', draft, baseline), {});
    assert.equal(firstBlockingStep(draft, baseline), null);
  });

  it('blocks when a loaded required value is cleared or made invalid', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse());
    const draft = cloneEditDraft(baseline);
    draft.details.name = '';
    draft.contact.mobile = '12345';
    assert.equal(editErrors('details', draft, baseline)['name'], 'required');
    assert.equal(editErrors('contact', draft, baseline)['mobile'], 'mobile');
    assert.equal(firstBlockingStep(draft, baseline), 'details');
  });

  it('BR-80b: changing the days validates the whole schedule that would be sent', () => {
    const { draft: baseline } = draftFromWarehouse(warehouse({ operatingHours: null }));
    const draft = cloneEditDraft(baseline);
    draft.operations.days = ['mon'];
    const errors = editErrors('operations', draft, baseline);
    assert.equal(errors['openingTime'], 'required');
    assert.equal(errors['closingTime'], 'required');
    assert.equal(buildProfilePatch(baseline, draft)?.operatingHours?.mon.closed, false);
  });
});
