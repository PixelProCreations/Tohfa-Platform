/**
 * Produce & Crop: what the calendar overview, breakdown, forecast, history and detail views compute
 * from loaded crop records, exactly as the mobile screens do. Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_FILTERS,
  breakdownKpis,
  calendarOverview,
  dayEventRows,
  firstZonePanel,
  forecastProjection,
  historyCard,
  nextFilters,
  recordDetailView,
  recordFiltersOf,
  toggleId,
} from '../src/app/features/produce/produce-records.logic';
import type { ProduceCalendarEventDto, ProduceRecordSummaryDto } from '../src/app/features/produce/produce.types';

const TODAY = '2026-12-27';
const rec = (over: Partial<ProduceRecordSummaryDto> = {}): ProduceRecordSummaryDto => ({
  id: 'r1', crop: { id: 'c1', name: 'Carrot', botanicalName: 'Daucus carota' }, variety: null,
  farmer: { id: 'f1', tohfaFarmerId: 'TF-001', name: 'Asha' }, farm: { id: 'fm1', name: 'Hill Farm' },
  zone: { id: 'z1', code: 'Z1', name: 'Ooty' }, plot: { id: 'p1', name: 'Plot A', areaAcres: 1.5 }, status: 'GROWING',
  plantedOn: '2026-10-01', expectedHarvestOn: '2027-01-10', actualHarvestOn: null, expectedYieldKg: 100.4, actualYieldKg: null,
  createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-01T05:00:00Z', ...over,
});

describe('calendar overview', () => {
  it('counts loaded records only and is null (dash) with none', () => {
    assert.deepEqual(calendarOverview([], '2026-12'), { expectedHarvests: null, missingPlanting: null });
    assert.deepEqual(calendarOverview([rec({ expectedHarvestOn: '2026-12-30' }), rec({ plantedOn: null })], '2026-12'), {
      expectedHarvests: 1, missingPlanting: 1,
    });
  });
});

describe('zone & crop breakdown', () => {
  it('counts farms, zones, growing crops and harvests inside today..+30 days', () => {
    const items = [
      rec({ expectedHarvestOn: TODAY }),
      rec({ id: 'r2', expectedHarvestOn: '2027-01-26' }),
      rec({ id: 'r3', expectedHarvestOn: '2027-01-27', status: 'PLANNED', crop: { id: 'c2', name: 'Beans', botanicalName: null } }),
      rec({ id: 'r4', expectedHarvestOn: '2026-12-26', zone: null, farm: { id: 'fm2', name: 'B' } }),
    ];
    assert.deepEqual(breakdownKpis(items, TODAY), { farms: 2, zones: 1, growingCrops: 1, harvestIn30: 2 });
    assert.equal(breakdownKpis([], TODAY), null);
  });
  it('lists the distinct farms of the first zone', () => {
    assert.deepEqual(firstZonePanel([rec({ zone: null }), rec({ id: 'r2' }), rec({ id: 'r3' })]), { zone: 'Ooty', farms: [{ id: 'fm1', name: 'Hill Farm' }] });
    assert.deepEqual(firstZonePanel([rec({ zone: null })]), { zone: '—', farms: [] });
  });
});

describe('harvest forecast', () => {
  const items = [
    rec({ expectedHarvestOn: '2027-01-26', expectedYieldKg: 100.4 }), // day 30
    rec({ id: 'r2', expectedHarvestOn: '2027-01-27', expectedYieldKg: 50.2 }), // day 31
    rec({ id: 'r3', expectedHarvestOn: '2026-12-26', expectedYieldKg: 999 }), // past
    rec({ id: 'r4', expectedHarvestOn: null, expectedYieldKg: 999 }),
    rec({ id: 'r5', expectedHarvestOn: '2028-01-01', expectedYieldKg: null, status: 'HARVESTED', crop: { id: 'c9', name: 'X', botanicalName: null } }),
  ];
  it('sums the expected yield inside the window and rounds it', () => {
    assert.equal(forecastProjection(items, 30, TODAY)?.expectedVolume, '100 kg');
    assert.equal(forecastProjection(items, 60, TODAY)?.expectedVolume, '151 kg');
    assert.equal(forecastProjection(items, null, TODAY)?.expectedVolume, '151 kg');
  });
  it('shows a dash for a zero volume, and counts growing crops over every loaded record', () => {
    assert.deepEqual(forecastProjection([rec({ expectedYieldKg: null })], 30, TODAY), { expectedVolume: '—', activeCropTypes: 1 });
    assert.equal(forecastProjection(items, 30, TODAY)?.activeCropTypes, 1);
    assert.equal(forecastProjection([], null, TODAY), null);
  });
});

describe('crop history and detail', () => {
  it('words a card from the record, dashing what the server does not send', () => {
    const c = historyCard(rec({ status: 'HARVESTED', actualHarvestOn: '2026-12-20', actualYieldKg: 80 }));
    assert.equal(c.title, 'Carrot · —');
    assert.equal(c.badge, 'Harvested');
    assert.deepEqual(c.lines, ['— · TF-001 · Asha', 'Ooty · Plot A', 'Planted 1 Oct 2026 · Harvested 20 Dec 2026', 'Quantity 80 KG · Source —']);
  });
  it('toggles a compare pick', () => {
    assert.deepEqual(toggleId(['a'], 'b'), ['a', 'b']);
    assert.deepEqual(toggleId(['a', 'b'], 'a'), ['b']);
  });
  it('shows the raw record values on the detail, category and stage dashed', () => {
    const v = recordDetailView(rec());
    assert.equal(v.title, 'Carrot · r1');
    assert.equal(v.subtitle, 'Asha · Ooty · Plot A');
    assert.deepEqual(v.rows.map((r) => r.value), ['r1', 'TF-001 · Asha', '—', 'Ooty · Plot A', '2026-10-01', '2027-01-10', '—', '2026-12-01T05:00:00Z']);
    assert.equal(recordDetailView(rec({ zone: null })).rows[3]?.value, 'Plot A');
  });
});

describe('shared filters', () => {
  it('drops All and keeps ids', () => {
    assert.deepEqual(recordFiltersOf(ALL_FILTERS), {});
    assert.deepEqual(recordFiltersOf({ farmerId: 'f', zoneId: '', cropId: 'c' }), { farmerId: 'f', cropId: 'c' });
    assert.deepEqual(nextFilters(ALL_FILTERS, 'zoneId', 'z'), { farmerId: '', zoneId: 'z', cropId: '' });
  });
});

describe('day popup rows', () => {
  const ev: ProduceCalendarEventDto = {
    eventType: 'PLANTING', date: '2026-12-05', stage: { code: 'veg', name: 'Vegetative' },
    record: { id: 'r1', crop: { id: 'c1', name: 'Carrot' }, farmer: { id: 'f1', name: 'Asha' }, zone: { id: 'z1', name: 'Ooty' }, plot: { id: 'p1', name: 'Plot A' } },
    activity: null,
  };
  it('uses only the event when no record is known', () => {
    assert.deepEqual(dayEventRows(ev, undefined, undefined, undefined), [
      { label: 'Crop', value: 'Carrot' }, { label: 'Stage', value: 'Vegetative (veg)' }, { label: 'Farmer', value: 'Asha' },
      { label: 'Farm & field', value: 'Plot A' }, { label: 'Zone', value: 'Ooty' },
    ]);
  });
  it('adds the loaded record values', () => {
    const rows = Object.fromEntries(dayEventRows(ev, rec({ variety: 'Nantes' }), undefined, undefined).map((r) => [r.label, r.value]));
    assert.equal(rows['Crop'], 'Carrot · Nantes · Daucus carota');
    assert.equal(rows['Farmer'], 'Asha (TF-001)');
    assert.equal(rows['Farm & field'], 'Hill Farm · Plot A (1.5 ac)');
    assert.equal(rows['Zone'], 'Ooty (Z1)');
    assert.equal(rows['Expected yield'], '100.4 kg');
  });
  it('words a FARM diary entry as Farm / Whole farm', () => {
    const rows = dayEventRows({ ...ev, stage: null, record: { ...ev.record, crop: null, plot: null, zone: null } }, undefined, undefined, undefined);
    assert.deepEqual(rows.map((r) => r.value), ['Farm', 'Asha', 'Whole farm']);
  });
});
