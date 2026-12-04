/**
 * Pure logic of the warehouse view screens (profile, operating, storage, documents).
 * Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  documentStatusTone,
  filterStorageRows,
  formatAddress,
  formatClock,
  formatDateOnly,
  formatDayMonth,
  formatPercentOne,
  mapLink,
  parseOperatingHours,
  pickAssignedAdmin,
  storageSummary,
  toStorageRows,
  utilizationPercent,
  weekdayInKolkata,
  type StorageLocationLike,
} from '../src/app/features/warehouses/warehouse-view.logic';

const OPEN = { closed: false, open: '09:00', close: '18:00' } as const;
const WEEK = { mon: OPEN, tue: OPEN, wed: OPEN, thu: OPEN, fri: OPEN, sat: OPEN, sun: { closed: true } };

function loc(over: Partial<StorageLocationLike>): StorageLocationLike {
  return {
    id: 'x',
    code: 'CS-A01',
    name: 'Cold Storage A',
    locationType: 'Cold Storage',
    capacityKg: '2000.000',
    isActive: true,
    usedKg: '0.000',
    batchCount: 0,
    subtreeUsedKg: '0.000',
    subtreeBatchCount: 0,
    level: 0,
    parentId: null,
    ...over,
  };
}

describe('warehouse view logic', () => {
  it('BR-80b: reads a full week of closed or open/close days and rejects any other shape', () => {
    const parsed = parseOperatingHours(WEEK);
    assert.ok(parsed);
    assert.deepEqual(parsed.thu, OPEN);
    assert.deepEqual(parsed.sun, { closed: true });
    // Missing weekday, unknown key, malformed time, open not before close, contradictory flags.
    const { sun: _sun, ...sixDays } = WEEK;
    assert.equal(parseOperatingHours(sixDays), null);
    assert.equal(parseOperatingHours({ ...WEEK, hol: { closed: true } }), null);
    assert.equal(parseOperatingHours({ ...WEEK, mon: { closed: false, open: '9:00', close: '18:00' } }), null);
    assert.equal(parseOperatingHours({ ...WEEK, mon: { closed: false, open: '18:00', close: '09:00' } }), null);
    assert.equal(parseOperatingHours({ ...WEEK, mon: { closed: true, open: '09:00', close: '18:00' } }), null);
    assert.equal(parseOperatingHours(null), null);
    assert.equal(parseOperatingHours('9-6'), null);
  });

  it('BR-80: "today" is the Asia/Kolkata weekday, not the browser\'s', () => {
    // 2026-12-02 (Wednesday) 20:00 UTC is Thursday 01:30 in Kolkata.
    assert.equal(weekdayInKolkata(new Date('2026-12-02T20:00:00Z')), 'thu');
    assert.equal(weekdayInKolkata(new Date('2026-12-02T06:00:00Z')), 'wed');
  });

  it('formats 24-hour HH:MM as a 12-hour clock', () => {
    const labels = { am: 'AM', pm: 'PM' };
    assert.equal(formatClock('09:00', labels), '09:00 AM');
    assert.equal(formatClock('18:00', labels), '06:00 PM');
    assert.equal(formatClock('00:30', labels), '12:30 AM');
    assert.equal(formatClock('12:00', labels), '12:00 PM');
  });

  it('BR-66: utilization is computed in integer grams and never clamped', () => {
    assert.equal(utilizationPercent(1_650_000, 2_000_000), 82.5);
    assert.equal(utilizationPercent(920_000, 1_500_000), 61.3);
    assert.equal(utilizationPercent(2_500_000, 2_000_000), 125);
    assert.equal(utilizationPercent(10, null), null);
    assert.equal(utilizationPercent(10, 0), null);
    assert.equal(formatPercentOne(74.2), '74.2');
    assert.equal(formatPercentOne(61), '61.0');
  });

  it('BR-125: occupancy is read from the batches linked to the location and its sub-tree', () => {
    const rows = toStorageRows([
      loc({ id: 'a', subtreeUsedKg: '1650.000', subtreeBatchCount: 3 }),
      loc({ id: 'b', code: 'DS-B01', capacityKg: null, subtreeUsedKg: '920.000', subtreeBatchCount: 1 }),
      loc({ id: 'c', code: 'BK-C01', isActive: false }),
      loc({ id: 'd', code: 'ST-D01' }),
    ]);
    assert.equal(rows[0].usedGrams, 1_650_000);
    assert.equal(rows[0].availableGrams, 350_000);
    assert.equal(rows[0].utilization, 82.5);
    assert.equal(rows[1].capacityGrams, null);
    assert.equal(rows[1].availableGrams, null);
    assert.equal(rows[1].utilization, null);
    assert.deepEqual(storageSummary(rows), { total: 4, active: 3, occupied: 2, available: 1 });
  });

  it('BR-125: a location over its display-only capacity reports negative availability', () => {
    const [row] = toStorageRows([loc({ subtreeUsedKg: '2100.500', subtreeBatchCount: 1 })]);
    assert.equal(row.availableGrams, -100_500);
  });

  it('filters storage rows by status and by name, code or type', () => {
    const rows = toStorageRows([
      loc({ id: 'a', name: 'Cold Storage A', code: 'CS-A01', locationType: 'Cold Storage' }),
      loc({ id: 'b', name: 'Dry Storage B', code: 'DS-B01', locationType: 'Dry', isActive: false }),
    ]);
    assert.deepEqual(filterStorageRows(rows, { status: 'ALL', query: '' }).map((r) => r.id), ['a', 'b']);
    assert.deepEqual(filterStorageRows(rows, { status: 'ACTIVE', query: '' }).map((r) => r.id), ['a']);
    assert.deepEqual(filterStorageRows(rows, { status: 'INACTIVE', query: '' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterStorageRows(rows, { status: 'ALL', query: 'ds-b' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterStorageRows(rows, { status: 'ALL', query: 'cold' }).map((r) => r.id), ['a']);
  });

  it('BR-105: the document status is the server\'s derivation, only mapped to a tone', () => {
    assert.equal(documentStatusTone('ACTIVE'), 'success');
    assert.equal(documentStatusTone('EXPIRING_SOON'), 'warning');
    assert.equal(documentStatusTone('EXPIRED'), 'danger');
    assert.equal(documentStatusTone('ARCHIVED'), 'neutral');
  });

  it('formats date-only values without shifting the day', () => {
    assert.equal(formatDateOnly('2026-10-12'), '12 Oct 2026');
    assert.equal(formatDateOnly(null), null);
    assert.equal(formatDateOnly('not a date'), null);
    assert.equal(formatDayMonth('2026-12-25'), '25 Dec');
    assert.equal(formatDayMonth('2027-01-01'), '01 Jan');
    assert.equal(formatDayMonth('25/12'), null);
  });

  it('joins the address parts that exist, and links a map only with coordinates', () => {
    assert.equal(formatAddress('12 Main Rd', 'Coonoor', '643101'), '12 Main Rd, Coonoor, 643101');
    assert.equal(formatAddress(null, 'Coonoor', null), 'Coonoor');
    assert.equal(formatAddress(null, ' ', null), null);
    assert.equal(mapLink(null, 76.8), null);
    assert.match(mapLink(11.353, 76.795) ?? '', /mlat=11\.353&mlon=76\.795/);
  });

  it('BR-81: picks the live, active Sub Warehouse Admin assignment of the warehouse', () => {
    const pending = { adminCode: 'SWA-002', fullName: 'Ravi', status: 'PENDING' as const };
    const active = { adminCode: 'SWA-001', fullName: 'Suresh', status: 'ACTIVE' as const };
    assert.equal(pickAssignedAdmin([pending, active]), active);
    assert.equal(pickAssignedAdmin([pending]), pending);
    assert.equal(pickAssignedAdmin([]), null);
  });
});
