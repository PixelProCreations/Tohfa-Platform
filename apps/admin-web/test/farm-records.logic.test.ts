/**
 * Farm Records mappers (farm-records.logic.ts). Each case mirrors the Super Admin mobile mapping
 * (origin/Dev: screens/farmers/FarmRecordsSection.tsx toCropItem / toLivestockItem and
 * SuperAdminFarmRecordsListScreen.tsx). Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NO_VALUE,
  farmingTypeOptions,
  nextCursor,
  toCropRecord,
  toFarmRecordRow,
  toLivestockAnimal,
  zoneOptions,
  type AdminFarmerRecordListItemDto,
  type AnimalDto,
  type ProduceRecordSummaryDto,
} from '../src/app/features/farm-records/farm-records.logic';

const farmer = (over: Partial<AdminFarmerRecordListItemDto> = {}): AdminFarmerRecordListItemDto => ({
  id: 'f-1',
  tohfaFarmerId: 'TOHFA-F-2026-0001',
  fullName: 'Ramesh Kumar',
  mobile: '+919000020000',
  accountStatus: 'ACTIVE',
  zone: { id: 'z', code: 'COO', name: 'Coonoor' },
  farmingType: 'Organic',
  areaAcres: '3.75',
  ...over,
});

describe('toFarmRecordRow', () => {
  it('shows the server values as sent and the farmer name as the title', () => {
    const row = toFarmRecordRow(farmer());
    assert.equal(row.farmName, 'Ramesh Kumar');
    assert.equal(row.farmerCode, 'TOHFA-F-2026-0001');
    assert.equal(row.location, 'Coonoor');
    assert.equal(row.landAreaAcres, '3.75');
    assert.equal(row.status, 'ACTIVE');
  });
  it('uses the dash for missing zone, farming type and area, never a guess', () => {
    const row = toFarmRecordRow(farmer({ zone: null, farmingType: null, areaAcres: undefined }));
    assert.deepEqual([row.location, row.farmingType, row.landAreaAcres], [NO_VALUE, NO_VALUE, NO_VALUE]);
  });
  it('maps PENDING and DISABLED accounts to the inactive pill', () => {
    assert.equal(toFarmRecordRow(farmer({ accountStatus: 'PENDING' })).status, 'INACTIVE');
    assert.equal(toFarmRecordRow(farmer({ accountStatus: 'DISABLED' })).status, 'INACTIVE');
  });
  it('offers only zones and farming types that exist in the loaded rows', () => {
    const rows = [toFarmRecordRow(farmer()), toFarmRecordRow(farmer({ id: 'f-2', zone: null, farmingType: 'Biodynamic' }))];
    assert.deepEqual(zoneOptions(rows), ['Coonoor']);
    assert.deepEqual(farmingTypeOptions(rows), ['Biodynamic', 'Organic']);
  });
});

describe('toCropRecord', () => {
  const dto: ProduceRecordSummaryDto = {
    id: 'c-1',
    crop: { id: 'k', name: 'Carrot', botanicalName: 'Daucus carota' },
    variety: 'Nantes',
    farmer: { id: 'f-1', tohfaFarmerId: 'TOHFA-F-2026-0001', name: 'Ramesh Kumar' },
    farm: { id: 'fm', name: 'Farm' },
    zone: null,
    plot: { id: 'p', name: 'Plot A', areaAcres: 1 },
    status: 'HARVESTED',
    plantedOn: '2026-09-18',
    expectedHarvestOn: '2026-11-27',
    actualHarvestOn: '2026-11-25',
    expectedYieldKg: null,
    actualYieldKg: 120,
    createdAt: '2026-09-18T00:00:00Z',
    updatedAt: null,
  };
  it('maps the planting and leaves stage, grade and seed source empty', () => {
    const c = toCropRecord(dto);
    assert.equal(c.name, 'Carrot - Nantes');
    assert.equal(c.zone, NO_VALUE);
    assert.equal(c.yieldKg, 120);
    assert.equal(c.harvestedOn, '2026-11-25');
    assert.equal(c.stageIndex, null);
    assert.equal(c.grade, null);
    assert.equal(c.master.scientificName, 'Daucus carota');
  });
  it('uses the crop name alone when there is no variety', () => {
    assert.equal(toCropRecord({ ...dto, variety: null }).name, 'Carrot');
  });
});

describe('toLivestockAnimal', () => {
  const dto: AnimalDto = {
    id: 'a-1',
    tag: 'COW-01',
    name: 'Lakshmi',
    species: 'CATTLE',
    breed: 'Jersey',
    gender: 'FEMALE',
    dateOfBirth: '2024-01-01',
    source: 'PURCHASED',
    purchasedOn: '2025-09-23',
    sourceFarm: null,
    organicStatus: 'ORGANIC',
    lifecycleStatus: 'ACTIVE',
    withdrawalUntil: null,
    notes: null,
    createdAt: '2025-09-23T00:00:00Z',
    updatedAt: null,
  };
  it('prefers purchasedOn over dateOfBirth for the acquisition date', () => {
    assert.equal(toLivestockAnimal(dto).record.acquiredOn, '2025-09-23');
    assert.equal(toLivestockAnimal({ ...dto, purchasedOn: null }).record.acquiredOn, '2024-01-01');
  });
  it('is ACTIVE with no end event while the lifecycle status is ACTIVE', () => {
    const a = toLivestockAnimal(dto);
    assert.equal(a.status, 'ACTIVE');
    assert.equal(a.ended, null);
  });
  it('is ENDED with the server outcome for any other lifecycle status', () => {
    const a = toLivestockAnimal({ ...dto, lifecycleStatus: 'SOLD' });
    assert.equal(a.status, 'ENDED');
    assert.equal(a.ended?.eventType, 'SOLD');
  });
});

describe('nextCursor', () => {
  it('follows only a page that has more and a cursor', () => {
    assert.equal(nextCursor({ hasMore: true, nextCursor: 'abc' }), 'abc');
    assert.equal(nextCursor({ hasMore: false, nextCursor: 'abc' }), undefined);
    assert.equal(nextCursor({ hasMore: true, nextCursor: null }), undefined);
  });
});
