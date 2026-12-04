/**
 * The warehouse view screens currently run on mock data (warehouse-view.mock.ts). These tests pin
 * the mock to the approved designs (13, 14, 15) and check it goes through the same logic and
 * API-shaped contracts as real data would. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MOCK_STORAGE_SUMMARY,
  mockCapacity,
  mockContact,
  mockDocumentDetail,
  mockDocumentPage,
  mockDocuments,
  mockOperating,
  mockProfile,
  mockStorageLocations,
  mockSubWarehouseAdmins,
  mockWarehouse,
} from '../src/app/features/warehouses/warehouse-view.mock';
import {
  WEEKDAYS,
  parseOperatingHours,
  pickAssignedAdmin,
  storageSummary,
  toStorageRows,
} from '../src/app/features/warehouses/warehouse-view.logic';
import { formatKg, parseKgToGrams } from '../src/app/features/warehouses/warehouses-list.logic';

const ID = 'any-id';

describe('warehouse view mock data', () => {
  it('echoes the requested id, so every :id shows the Coonoor mock', () => {
    assert.equal(mockWarehouse('x1').id, 'x1');
    assert.equal(mockProfile('x2').warehouseId, 'x2');
    assert.equal(mockCapacity('x3').warehouseId, 'x3');
    assert.ok(mockStorageLocations('x4').items.every((l) => l.warehouseId === 'x4'));
    assert.ok(mockDocuments('x5').every((d) => d.warehouseId === 'x5'));
  });

  it('profile matches design 13', () => {
    const w = mockWarehouse(ID);
    const p = mockProfile(ID);
    assert.equal(w.name, 'Coonoor Warehouse');
    assert.equal(w.code, 'WH-COO-001');
    assert.equal(w.type, 'SUB');
    assert.equal(w.isActive, true);
    assert.equal(p.region, 'Nilgiris');
    assert.equal(p.locationLine, 'Coonoor, Nilgiris, Tamil Nadu, India');
    assert.equal(p.storageLocationCount, 8);
    assert.ok(Number.isInteger(p.currentStockGrams));
    assert.equal(formatKg(p.currentStockGrams), '12,480');
    const admin = pickAssignedAdmin(mockSubWarehouseAdmins(ID).items);
    assert.equal(admin?.adminCode, 'SWA – Coonoor');
    assert.equal(admin?.fullName, 'Suresh');
  });

  it('BR-80b: the mock operating hours are in the one accepted shape and match design 14', () => {
    const week = parseOperatingHours(mockWarehouse(ID).operatingHours);
    assert.ok(week);
    for (const d of WEEKDAYS.slice(0, 5)) assert.deepEqual(week[d], { closed: false, open: '09:00', close: '18:00' });
    assert.deepEqual(week.sat, { closed: false, open: '09:00', close: '17:00' });
    assert.deepEqual(week.sun, { closed: true });
    const ops = mockOperating(ID);
    assert.equal(ops.today, 'thu');
    assert.deepEqual(ops.services, ['Customer Pickup', 'Market Sales', 'Cash Top-Up', 'Goods Receiving', 'Order Fulfillment']);
    assert.deepEqual(ops.specialDays.map((d) => d.date), ['2026-12-25', '2027-01-01']);
  });

  it('BR-66: the mock capacity is internally consistent in grams and matches design 15', () => {
    const c = mockCapacity(ID);
    const cap = parseKgToGrams(c.capacityKg);
    const used = parseKgToGrams(c.usedKg);
    const avail = parseKgToGrams(c.availableKg);
    assert.equal(cap, 10_000_000);
    assert.equal(used, 7_420_000);
    assert.equal(avail, 2_580_000);
    assert.equal((cap ?? 0) - (used ?? 0), avail);
    assert.equal(c.utilizationPercent, 74.2);
    assert.deepEqual(MOCK_STORAGE_SUMMARY, { total: 8, active: 7, occupied: 6, available: 2 });
  });

  it('BR-125: the two mock storage rows derive the design\'s figures through the real logic', () => {
    const rows = toStorageRows(mockStorageLocations(ID).items);
    assert.deepEqual(
      rows.map((r) => [r.name, r.code, r.capacityGrams, r.usedGrams, r.availableGrams, r.utilization]),
      [
        ['Cold Storage A', 'CS-A01', 2_000_000, 1_650_000, 350_000, 82.5],
        ['Dry Storage B', 'DS-B01', 1_500_000, 920_000, 580_000, 61.3],
      ],
    );
    // The listed rows are a subset of the eight summarised; the summary never undercounts them.
    const listed = storageSummary(rows);
    assert.ok(listed.total <= MOCK_STORAGE_SUMMARY.total);
    assert.ok(listed.occupied <= MOCK_STORAGE_SUMMARY.occupied);
  });

  it('BR-105: the mock document list follows the endpoint\'s filter semantics', () => {
    const all = mockDocumentPage(ID);
    assert.ok(all.items.every((d) => d.status !== 'ARCHIVED'), 'archived excluded by default');
    assert.equal(all.total, mockDocuments(ID).length - 1);
    const archived = mockDocumentPage(ID, { status: 'ARCHIVED' });
    assert.ok(archived.total >= 1);
    assert.ok(archived.items.every((d) => d.status === 'ARCHIVED'));
    assert.ok(mockDocumentPage(ID, { docType: 'FSSAI' }).items.every((d) => d.docType === 'FSSAI'));
    assert.deepEqual(mockDocumentPage(ID, { q: 'tntfrs' }).items, []);
    assert.equal(mockDocumentPage(ID, { q: 'fire' }).total, 1);
    const paged = mockDocumentPage(ID, { page: 2, pageSize: 2 });
    assert.equal(paged.items.length, 2);
    assert.equal(paged.total, all.total);
    assert.equal(mockDocumentPage(ID).expiryWarningDays, 30);
  });

  it('BR-105: a mock document detail has no file behind it; an unknown id has no detail', () => {
    const first = mockDocuments(ID)[0];
    assert.equal(mockDocumentDetail(ID, first.id)?.fileUrl, null);
    assert.equal(mockDocumentDetail(ID, 'missing'), null);
  });

  it('contact matches the requested values', () => {
    const c = mockContact(ID);
    assert.equal(c.primary.name, 'Suresh Kumar');
    assert.equal(c.primary.designation, 'Warehouse Manager');
    assert.equal(c.primary.phone, '+91 98765 43210');
    assert.equal(c.primary.alternatePhone, '+91 91234 56789');
    assert.equal(c.primary.warehouseEmail, 'coonoor.warehouse@tohfa.org');
    assert.equal(c.primary.personalEmail, 'suresh.kumar@tohfa.org');
    assert.equal(c.primary.landline, '0423 223344');
    assert.deepEqual(c.emergency, { name: 'Kannan R', phone: '+91 87654 32109' });
  });
});
