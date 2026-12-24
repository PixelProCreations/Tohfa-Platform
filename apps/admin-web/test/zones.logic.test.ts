/**
 * Zone Management logic (Super Admin > Zone Management). Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile tests (origin/Dev: apps/mobile/src/roles/admin/tests/
 * zones_logic.test.ts and zones_br313.test.ts) so the web module makes the same data decisions as
 * mobile's screens/zones/zonesLogic.ts: what is real, what is the dash, and when a count is honest.
 * The web-only parts (URL views and Back, the transfer body, the catalogue) are pinned below them.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NO_ZONE,
  TRANSFER_REASON_MIN,
  ZONE_MANAGE_PERMISSION,
  ZONE_VIEW_PERMISSION,
  ZONE_VIEWS,
  attentionItems,
  bulkExistingFarmers,
  bulkSelection,
  countLoadedWhere,
  countText,
  farmerDistribution,
  farmingTypeLabel,
  filterBulkFarmers,
  filterUnassigned,
  filterZoneFarmers,
  filterZones,
  mapSlotLabels,
  parseZoneView,
  percentWidth,
  queryViewState,
  recentZones,
  regLocationOptions,
  reportMetrics,
  shareOfMax,
  suggestZoneCode,
  sumAcres,
  toFarmerRow,
  toZoneFarmerView,
  toZoneView,
  toZoneViews,
  transferBody,
  transferTargets,
  unassignedFarmers,
  warehouseMappingsFor,
  zoneBackTarget,
  zoneEditChanges,
  zoneFarmerCounts,
  zoneKpis,
  zoneLabel,
  type AdminFarmerListItemDto,
  type AdminZoneDetailDto,
  type AdminZoneListItemDto,
  type FarmerRowView,
  type FarmerSummaryDto,
  type ZoneWarehouseDto,
} from '../src/app/features/zones/zones.logic';
import { DASH, ZONE_STRINGS, zt } from '../src/app/features/zones/zones.strings';

const Z1 = '11111111-1111-4111-8111-111111111111';
const Z2 = '22222222-2222-4222-8222-222222222222';
const Z3 = '33333333-3333-4333-8333-333333333333';
const W1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function zone(over: Partial<AdminZoneListItemDto> & { id: string }): AdminZoneListItemDto {
  return {
    code: 'ZONE-OOTY',
    shortCode: 'OOT',
    name: 'Ooty Zone',
    warehouseId: W1,
    warehouseName: 'Ooty Warehouse',
    description: null,
    taluks: ['Ooty', 'Udhagamandalam'],
    isActive: true,
    createdAt: '2026-03-10T05:30:00.000Z',
    ...over,
  };
}

/** The summary this branch's API sends: active zones only, no unassignedFarmers / per-zone splits. */
function summary(over: Partial<FarmerSummaryDto> = {}): FarmerSummaryDto {
  return {
    totalFarmers: 100,
    pendingApplications: 0,
    activeFarmers: 90,
    deactivatedFarmers: 5,
    inactiveFarmers: 5,
    expiredCertifications: 0,
    activeSubscriptions: 0,
    approvalInbox: 0,
    unassignedFarmers: 10,
    zones: [
      { id: Z1, code: 'ZONE-OOTY', name: 'Ooty Zone', count: 60, ratio: 0.6 },
      { id: Z2, code: 'ZONE-COONOOR', name: 'Coonoor Zone', count: 30, ratio: 0.3 },
    ],
    ...over,
  };
}

/** The BR-313 summary: Z3 is INACTIVE but still holds 5 farmers; 10 farmers have no zone. */
function summary313(over: Partial<FarmerSummaryDto> = {}): FarmerSummaryDto {
  return {
    ...summary(),
    zones: [
      {
        id: Z1, code: 'ZONE-OOTY', name: 'Ooty Zone', isActive: true, count: 60, ratio: 0.6, verifiedCount: 50, pendingCount: 8,
        farmingTypes: [{ type: 'ORGANIC', count: 40 }, { type: 'NATURAL', count: 15 }, { type: null, count: 5 }],
      },
      {
        id: Z2, code: 'ZONE-COONOOR', name: 'Coonoor Zone', isActive: true, count: 25, ratio: 0.25, verifiedCount: 20, pendingCount: 5,
        farmingTypes: [{ type: 'ORGANIC', count: 20 }, { type: 'BIO-DYNAMIC', count: 5 }],
      },
      {
        id: Z3, code: 'ZONE-OLD', name: 'Old Zone', isActive: false, count: 5, ratio: 0.05, verifiedCount: 5, pendingCount: 0,
        farmingTypes: [{ type: 'ORGANIC', count: 5 }],
      },
    ],
    ...over,
  };
}

function farmer(over: Partial<FarmerRowView> & { id: string }): FarmerRowView {
  return {
    farmerCode: 'TOHFA-F-2026-0001',
    name: 'Rajesh Kumar',
    mobile: '+91 98XXXXX210',
    zoneId: Z1,
    zoneName: 'Ooty Zone',
    accountStatus: 'ACTIVE',
    kycStatus: 'VERIFIED',
    farmingType: null,
    village: null,
    areaAcres: null,
    ...over,
  };
}

const WAREHOUSES: ZoneWarehouseDto[] = [
  { id: W1, code: 'WH-MAIN', name: 'Ooty Main', type: 'MAIN', isActive: true },
  { id: 'w2', code: 'WH-SUB1', name: 'Coonoor Sub', type: 'SUB', isActive: true },
  { id: 'w3', code: 'WH-SUB2', name: 'Old Sub', type: 'SUB', isActive: false },
];

describe('the zone list comes from the API, not a fixture', () => {
  it('maps exactly the zones the API sent, in the server order', () => {
    const views = toZoneViews([zone({ id: Z1 }), zone({ id: Z2, name: 'Coonoor Zone', shortCode: 'COO', code: 'ZONE-COONOOR' })], summary());
    assert.deepEqual(views.map((v) => v.id), [Z1, Z2]);
    assert.deepEqual(views.map((v) => v.name), ['Ooty Zone', 'Coonoor Zone']);
  });

  it('an empty list is empty: no zone is invented', () => {
    assert.deepEqual(toZoneViews([], summary()), []);
    assert.deepEqual(toZoneViews(undefined, undefined), []);
  });

  it('maps name, code, shortCode, description, status, taluks, warehouse and the created day', () => {
    const v = toZoneView(zone({ id: Z1, description: 'Ooty and around', isActive: false }), { farmersCount: null });
    assert.equal(v.name, 'Ooty Zone');
    assert.equal(v.code, 'ZONE-OOTY');
    assert.equal(v.shortCode, 'OOT');
    assert.equal(v.description, 'Ooty and around');
    assert.equal(v.status, 'Inactive');
    assert.equal(v.taluk, 'Ooty, Udhagamandalam');
    assert.equal(v.warehouseId, W1);
    assert.deepEqual(v.warehouses, ['Ooty Warehouse']);
    assert.equal(v.warehousesCount, 1);
    assert.equal(v.createdDate, '10 Mar 2026');
  });

  it('a zone with no warehouse has none: 0 warehouses, not a made-up one', () => {
    const v = toZoneView(zone({ id: Z1, warehouseId: null, warehouseName: null }), { farmersCount: null });
    assert.equal(v.warehousesCount, 0);
    assert.deepEqual(v.warehouses, []);
  });

  it('the manager comes from the detail only; before it loads it is unknown, after it null means not assigned', () => {
    const list = zone({ id: Z1 });
    assert.equal(toZoneView(list, { farmersCount: null }).managerLoaded, false);
    const detail: AdminZoneDetailDto = { ...list, manager: { userId: 'u1', fullName: 'Asha Menon', mobile: '+91 98XXXXX001' } };
    const after = toZoneView(list, { farmersCount: null, detail });
    assert.equal(after.manager, 'Asha Menon');
    assert.equal(after.contact, '+91 98XXXXX001');
    assert.equal(after.managerLoaded, true);
    const none = toZoneView(list, { farmersCount: null, detail: { ...list, manager: null } });
    assert.equal(none.manager, null);
    assert.equal(none.contact, null);
    assert.equal(none.managerLoaded, true);
  });

  it('orders recent zones newest first', () => {
    const views = toZoneViews(
      [zone({ id: Z1, createdAt: '2026-03-10T00:00:00Z' }), zone({ id: Z2, createdAt: '2026-04-02T00:00:00Z' }), zone({ id: Z3, createdAt: '2026-03-20T00:00:00Z' })],
      undefined,
    );
    assert.deepEqual(recentZones(views, 2).map((v) => v.id), [Z2, Z3]);
  });

  it('formats the picker label the design uses', () => {
    assert.equal(zoneLabel({ name: 'Ooty Zone', shortCode: 'OOT' }), 'Ooty Zone (OOT)');
  });
});

describe('per-zone farmer counts come from the farmers summary', () => {
  it('takes each zone count from summary.zones by id', () => {
    assert.deepEqual(toZoneViews([zone({ id: Z1 }), zone({ id: Z2 })], summary()).map((v) => v.farmersCount), [60, 30]);
  });

  it('a zone the summary does not list has NO count: null, never 0', () => {
    assert.equal(toZoneViews([zone({ id: Z3, isActive: false })], summary())[0]?.farmersCount, null);
  });

  it('before the summary loads every count is null', () => {
    assert.equal(toZoneViews([zone({ id: Z1 })], undefined)[0]?.farmersCount, null);
  });

  it('the distribution rows carry the server count and ratio, and null for an uncounted zone', () => {
    const views = toZoneViews([zone({ id: Z1 }), zone({ id: Z3, isActive: false })], summary());
    assert.deepEqual(farmerDistribution(views, summary()), [
      { id: Z1, name: 'Ooty Zone', count: 60, ratio: 0.6 },
      { id: Z3, name: 'Ooty Zone', count: null, ratio: null },
    ]);
  });

  it('bar widths: a 0-1 ratio is a percent, an unknown one is an empty bar', () => {
    assert.equal(percentWidth(0.6), '60%');
    assert.equal(percentWidth(null), '0%');
    assert.equal(percentWidth(7), '100%');
    assert.equal(shareOfMax(30, 60), '50%');
    assert.equal(shareOfMax(null, 60), '0%');
    assert.equal(shareOfMax(5, 0), '0%');
  });
});

describe('dashboard KPIs state only what the data supports', () => {
  const zones = toZoneViews([zone({ id: Z1 }), zone({ id: Z2 })], summary());

  it('counts zones, active and inactive from the list', () => {
    const k = zoneKpis([...zones, ...toZoneViews([zone({ id: Z3, isActive: false })], undefined)], summary(), WAREHOUSES);
    assert.equal(k.totalZones, 3);
    assert.equal(k.activeZones, 2);
    assert.equal(k.inactiveZones, 1);
  });

  it('BR-313: assigned = the sum of the summary zone counts, unassigned = the summary unassignedFarmers', () => {
    const k = zoneKpis(zones, summary(), WAREHOUSES);
    assert.equal(k.registeredFarmers, 100);
    assert.equal(k.assignedFarmers, 90);
    assert.equal(k.unassignedFarmers, 10);
  });

  it('BR-313: an API that does not send unassignedFarmers cannot be trusted for the split: both dash', () => {
    const older = summary();
    delete older.unassignedFarmers;
    const k = zoneKpis(zones, older, WAREHOUSES);
    assert.equal(k.assignedFarmers, null);
    assert.equal(k.unassignedFarmers, null);
    assert.equal(k.registeredFarmers, 100);
  });

  it('BR-313: zero is a real value (no unassigned farmers) and is not dashed', () => {
    const k = zoneKpis(zones, summary({ unassignedFarmers: 0 }), undefined);
    assert.equal(k.unassignedFarmers, 0);
    assert.equal(countText(k.unassignedFarmers, DASH), '0');
  });

  it('counts only ACTIVE warehouses as main and sub', () => {
    const k = zoneKpis(zones, summary(), WAREHOUSES);
    assert.equal(k.mainWarehouses, 1);
    assert.equal(k.subWarehouses, 1);
  });

  it('everything dashes before anything loads, and the location total never has a value', () => {
    assert.ok(Object.values(zoneKpis(undefined, undefined, undefined)).every((v) => v === null));
    assert.equal(zoneKpis(zones, summary(), WAREHOUSES).totalLocations, null);
  });

  it('flags an inactive zone and an active zone with no warehouse, and nothing it cannot know', () => {
    const items = attentionItems(
      toZoneViews([zone({ id: Z1 }), zone({ id: Z2, isActive: false }), zone({ id: Z3, warehouseId: null, warehouseName: null })], summary()),
    );
    assert.deepEqual(items.map((i) => [i.kind, i.zoneId]), [
      ['inactive', Z2],
      ['noWarehouse', Z3],
    ]);
  });
});

describe('BR-313: counts cover every zone when the summary carries them', () => {
  const ZONES = [zone({ id: Z1 }), zone({ id: Z2, name: 'Coonoor Zone' }), zone({ id: Z3, name: 'Old Zone', isActive: false })];
  const views = toZoneViews(ZONES, summary313());

  it('BR-313: an inactive zone that still holds farmers has its real count, not null', () => {
    assert.deepEqual(views.map((v) => v.farmersCount), [60, 25, 5]);
  });

  it('BR-313: a zone view carries verifiedCount / pendingCount from its summary entry, and it wins over a half-loaded page', () => {
    assert.equal(views[0]?.verifiedFarmers, 50);
    assert.equal(views[0]?.pendingFarmers, 8);
    const entry = summary313().zones[0];
    assert.equal(toZoneView(zone({ id: Z1 }), { farmersCount: 60, summaryZone: entry, verifiedFarmers: 3 }).verifiedFarmers, 50);
  });

  it('with no summary entry the verified figure is the paged count or the dash, never a guess', () => {
    assert.equal(toZoneView(zone({ id: Z1 }), { farmersCount: null }).verifiedFarmers, null);
    assert.equal(toZoneView(zone({ id: Z1 }), { farmersCount: null, verifiedFarmers: 2 }).verifiedFarmers, 2);
    assert.equal(toZoneView(zone({ id: Z1 }), { farmersCount: null }).pendingFarmers, null);
  });

  it('BR-313: the report states verified vs pending, summed for all zones or one zone', () => {
    const all = reportMetrics(views, summary313(), null);
    assert.equal(all.verified, 75);
    assert.equal(all.pending, 13);
    const one = reportMetrics(views, summary313(), Z2);
    assert.equal(one.verified, 20);
    assert.equal(one.pending, 5);
  });

  it('BR-313: farming types are summed per type, largest first, the not-set group kept', () => {
    assert.deepEqual(
      reportMetrics(views, summary313(), null).farmingTypes.map((r) => [r.type, r.count]),
      [['ORGANIC', 65], ['NATURAL', 15], ['BIO-DYNAMIC', 5], [null, 5]],
    );
    assert.deepEqual(reportMetrics(views, summary313(), Z2).farmingTypes.map((r) => [r.type, r.count]), [['ORGANIC', 20], ['BIO-DYNAMIC', 5]]);
  });

  it('the three known types map to catalogue labels; free text is shown cased; null is "not set"', () => {
    assert.deepEqual(farmingTypeLabel('ORGANIC'), { known: 'organic', label: 'Organic' });
    assert.deepEqual(farmingTypeLabel('BIO-DYNAMIC'), { known: 'biodynamic', label: 'Bio-dynamic' });
    assert.deepEqual(farmingTypeLabel('PERMACULTURE'), { known: null, label: 'Permaculture' });
    assert.deepEqual(farmingTypeLabel(null), { known: null, label: null });
  });

  it('BR-313: the report "no zone" row uses unassignedFarmers', () => {
    assert.deepEqual(reportMetrics(views, summary313(), null).farmersByZone.map((r) => r.count), [60, 25, 5, 10]);
  });
});

/**
 * The summary this branch's API sends since BR-313 was ported to apps/api (2026-12-23): every zone
 * with isActive / verifiedCount / pendingCount and `unassignedFarmers`, but NO per-zone farmingTypes
 * and no row farmingType (those need origin/Dev migration 0214_farmer_farming_type).
 */
function summaryBranch(): FarmerSummaryDto {
  const s = summary313();
  return { ...s, zones: s.zones.map(({ farmingTypes: _omit, ...rest }) => rest) };
}

describe('BR-313 as this branch serves it (counts real, farming type not yet)', () => {
  const views = toZoneViews([zone({ id: Z1 }), zone({ id: Z2 }), zone({ id: Z3, isActive: false })], summaryBranch());

  it('BR-313: dashboard assigned / unassigned are real, and the inactive zone counts toward assigned', () => {
    const k = zoneKpis(views, summaryBranch(), WAREHOUSES);
    assert.equal(k.assignedFarmers, 90);
    assert.equal(k.unassignedFarmers, 10);
    assert.equal(k.inactiveZones, 1);
  });

  it('BR-313: zone views and the report carry real verified / pending; farming types stay the dash', () => {
    assert.deepEqual(views.map((v) => [v.farmersCount, v.verifiedFarmers, v.pendingFarmers]), [[60, 50, 8], [25, 20, 5], [5, 5, 0]]);
    const r = reportMetrics(views, summaryBranch(), null);
    assert.equal(r.verified, 75);
    assert.equal(r.pending, 13);
    assert.deepEqual(r.farmersByZone.map((row) => row.count), [60, 25, 5, 10]);
    assert.ok(r.farmingTypes.every((t) => t.count === null));
  });

  it('BR-313: a farmer row carries village and the acres string; an absent farmingType is null, never guessed', () => {
    const dto: AdminFarmerListItemDto = {
      id: 'f1', tohfaFarmerId: 'TOHFA-F-2026-0001', fullName: 'Rajesh Kumar', mobile: '+919800000000', accountStatus: 'ACTIVE',
      applicationStatus: 'APPROVED', kycStatus: 'VERIFIED', zone: { id: Z1, code: 'ZONE-OOTY', name: 'Ooty Zone' }, overallRating: null,
      ratingTier: null, landLocationCount: 2, isMarketBlocked: false, createdAt: '2026-01-01T00:00:00.000Z', village: 'Ithalar', areaAcres: '3.75',
    };
    const view = toZoneFarmerView(toFarmerRow(dto));
    assert.equal(view.location, 'Ithalar');
    assert.equal(view.acres, '3.75');
    assert.equal(view.farmingType, null);
  });
});

describe('the report against this branch (no BR-313 per-zone splits)', () => {
  const zones = toZoneViews([zone({ id: Z1 }), zone({ id: Z2 })], summary());

  it('states only the summary figures; verified, pending, farming type and farm area dash', () => {
    const r = reportMetrics(zones, summary(), null);
    assert.equal(r.active, 90);
    assert.equal(r.inactive, 10);
    assert.equal(r.verified, null);
    assert.equal(r.pending, null);
    assert.equal(r.totalFarmAreaAcres, null);
    assert.ok(r.farmingTypes.every((t) => t.count === null));
    assert.deepEqual(r.farmingTypes.map((t) => t.type), ['ORGANIC', 'NATURAL', 'BIODYNAMIC']);
    assert.deepEqual(r.farmersByZone.map((row) => row.count), [60, 30, 10]);
    assert.equal(r.mappedZones, 2);
    assert.equal(r.activeZoneCount, 2);
  });

  it('a single-zone report has no active / inactive split and no "no zone" row', () => {
    const r = reportMetrics(zones, summary(), Z1);
    assert.equal(r.active, null);
    assert.equal(r.inactive, null);
    assert.equal(r.farmersByZone.length, 1);
  });

  it('BR-313: sumAcres adds 2-decimal strings exactly (no float drift) and ignores null', () => {
    assert.equal(sumAcres(['0.10', '0.20']), '0.30');
    assert.equal(sumAcres(['3.76', null, '10.10']), '13.86');
    assert.equal(sumAcres(['1000000.01', '0.99']), '1000001.00');
    assert.equal(sumAcres([null, null]), null);
    assert.equal(sumAcres([]), null);
  });

  it('BR-313: district and farm area come from the zone as sent (acres stay a string); absent is null', () => {
    const v = toZoneView(zone({ id: Z1, district: 'The Nilgiris', farmAreaAcres: '3.76', updatedAt: '2026-04-01T00:00:00.000Z' }), { farmersCount: 1 });
    assert.equal(v.district, 'The Nilgiris');
    assert.equal(v.farmAreaAcres, '3.76');
    assert.equal(v.updatedAt, '2026-04-01T00:00:00.000Z');
    const bare = toZoneView(zone({ id: Z1 }), { farmersCount: 1 });
    assert.equal(bare.district, null);
    assert.equal(bare.farmAreaAcres, null);
    assert.equal(countText(bare.farmAreaAcres, DASH), DASH);
  });
});

describe('sub-counts dash while pages remain', () => {
  const rows = [
    farmer({ id: 'f1', kycStatus: 'VERIFIED', accountStatus: 'ACTIVE' }),
    farmer({ id: 'f2', kycStatus: 'PENDING', accountStatus: 'ACTIVE' }),
    farmer({ id: 'f3', kycStatus: 'VERIFIED', accountStatus: 'DISABLED' }),
  ];

  it('is null (the dash) while another page is still to load', () => {
    assert.deepEqual(zoneFarmerCounts(rows, false), { verified: null, active: null });
    assert.equal(countLoadedWhere(rows, () => true, false), null);
  });

  it('is the real count once every page is in', () => {
    assert.deepEqual(zoneFarmerCounts(rows, true), { verified: 2, active: 2 });
  });
});

describe('loading, error and empty are distinct', () => {
  it('loading, error, empty and ready are four different states', () => {
    assert.equal(queryViewState({ isLoading: true, error: null, itemCount: 0 }), 'loading');
    assert.equal(queryViewState({ isLoading: false, error: new Error('x'), itemCount: 0 }), 'error');
    assert.equal(queryViewState({ isLoading: false, error: null, itemCount: 0 }), 'empty');
    assert.equal(queryViewState({ isLoading: false, error: null, itemCount: 4 }), 'ready');
  });

  it('a refresh that fails does not blank zones already on screen', () => {
    assert.equal(queryViewState({ isLoading: false, error: new Error('x'), itemCount: 4 }), 'ready');
  });
});

describe('what has no source is null, so the screen draws the dash', () => {
  it('locations and the boundary have no value; NO_ZONE holds no figure', () => {
    const v = toZoneView(zone({ id: Z1 }), { farmersCount: 60 });
    assert.equal(v.locationsCount, null);
    assert.equal(v.boundaryPoints, null);
    assert.equal(NO_ZONE.name, '');
    assert.ok([NO_ZONE.farmersCount, NO_ZONE.farmAreaAcres, NO_ZONE.locationsCount, NO_ZONE.verifiedFarmers].every((x) => x === null));
  });

  it('the schematic map labels come from the zones and dash when there are fewer zones than slots', () => {
    const zones = toZoneViews([zone({ id: Z1 }), zone({ id: Z2, shortCode: 'COO' })], undefined);
    assert.deepEqual(mapSlotLabels(zones, 5), ['OOT', 'COO', null, null, null]);
    assert.deepEqual(mapSlotLabels([], 5), [null, null, null, null, null]);
  });
});

describe('farmer rows are an allow-list of the admin farmer list item', () => {
  const dto: AdminFarmerListItemDto = {
    id: 'f1',
    tohfaFarmerId: 'TOHFA-F-2026-0001',
    fullName: 'Asha Menon',
    mobile: '+91 98XXXXX001',
    accountStatus: 'ACTIVE',
    applicationStatus: 'APPROVED',
    kycStatus: 'VERIFIED',
    zone: { id: Z1, code: 'ZONE-OOTY', name: 'Ooty Zone' },
    overallRating: null,
    ratingTier: null,
    landLocationCount: 1,
    isMarketBlocked: false,
    createdAt: '2026-03-10T05:30:00.000Z',
  };

  it('maps the fields the zone screens draw, and nothing else', () => {
    assert.deepEqual(toFarmerRow(dto), {
      id: 'f1',
      farmerCode: 'TOHFA-F-2026-0001',
      name: 'Asha Menon',
      mobile: '+91 98XXXXX001',
      zoneId: Z1,
      zoneName: 'Ooty Zone',
      accountStatus: 'ACTIVE',
      kycStatus: 'VERIFIED',
      farmingType: null,
      village: null,
      areaAcres: null,
    });
  });

  it('BR-313: village, farming type and acres are carried when the API sends them (acres a string)', () => {
    const row = toFarmerRow({ ...dto, village: 'Ithalar', farmingType: 'Organic', areaAcres: '3.75' });
    assert.equal(row.village, 'Ithalar');
    assert.equal(row.farmingType, 'Organic');
    assert.equal(row.areaAcres, '3.75');
  });

  it('a farmer with no zone has a null zone', () => {
    const row = toFarmerRow({ ...dto, zone: null });
    assert.equal(row.zoneId, null);
    assert.equal(row.zoneName, null);
  });

  it('the zone farmer card: no acreage, type or village when the list has none', () => {
    const f = toZoneFarmerView(farmer({ id: 'f1' }));
    assert.equal(f.acres, null);
    assert.equal(f.farmingType, null);
    assert.equal(f.location, null);
    assert.equal(f.code, 'TOHFA-F-2026-0001');
    assert.equal(f.status, 'Active');
    assert.equal(f.verification, 'Verified');
  });

  it('filters the zone farmer list by name, code or phone', () => {
    const list = [toZoneFarmerView(farmer({ id: 'a', name: 'Asha' })), toZoneFarmerView(farmer({ id: 'b', name: 'Babu', farmerCode: 'TOHFA-F-9' }))];
    assert.deepEqual(filterZoneFarmers(list, 'asha').map((f) => f.id), ['a']);
    assert.deepEqual(filterZoneFarmers(list, 'f-9').map((f) => f.id), ['b']);
    assert.deepEqual(filterZoneFarmers(list, '  ').map((f) => f.id), ['a', 'b']);
  });
});

describe('farmer pools for the assignment wizards', () => {
  const zones = toZoneViews([zone({ id: Z1 })], undefined);
  const rows = [
    farmer({ id: 'a', zoneId: null, zoneName: null, village: 'Ithalar' }),
    farmer({ id: 'b', zoneId: Z1 }),
    farmer({ id: 'c', zoneId: null, zoneName: null, accountStatus: 'DISABLED' }),
  ];

  it('unassigned = no zone and not disabled', () => {
    assert.deepEqual(unassignedFarmers(rows).map((f) => f.id), ['a']);
    assert.equal(unassignedFarmers(rows)[0]?.registeredLocation, 'Ithalar');
  });

  it('existing = already in a zone, or disabled; never the eligible ones', () => {
    const existing = bulkExistingFarmers(rows, zones);
    assert.deepEqual(existing.map((f) => f.id), ['b', 'c']);
    assert.equal(existing[0]?.assignedZoneName, 'Ooty Zone');
    assert.equal(existing[1]?.disabled, true);
    assert.equal(existing[0]?.district, null);
  });

  it('Assign step 3 search matches name or code', () => {
    const list = unassignedFarmers([...rows, farmer({ id: 'd', zoneId: null, zoneName: null, name: 'Devi', farmerCode: 'TOHFA-F-77' })]);
    assert.deepEqual(filterUnassigned(list, 'devi').map((f) => f.id), ['d']);
    assert.deepEqual(filterUnassigned(list, 'f-77').map((f) => f.id), ['d']);
  });

  it('Bulk: a chosen district matches nobody (no farmer carries one); location and verification filter; eligible / skipped split', () => {
    const catalog = [
      ...unassignedFarmers(rows).map((f) => ({ ...f, district: null })),
      ...bulkExistingFarmers(rows, zones),
    ];
    assert.equal(filterBulkFarmers(catalog, { query: '', district: 'Nilgiris', location: 'All', verification: 'All' }).length, 0);
    assert.deepEqual(filterBulkFarmers(catalog, { query: '', district: 'All', location: 'Ithalar', verification: 'All' }).map((f) => f.id), ['a']);
    assert.deepEqual(regLocationOptions(catalog), ['All', 'Ithalar']);
    const sel = bulkSelection(catalog, ['a', 'b', 'c']);
    assert.deepEqual(sel.eligible.map((f) => f.id), ['a']);
    assert.deepEqual(sel.skipped.map((f) => f.id), ['b', 'c']);
  });
});

describe('zone warehouse mapping', () => {
  const views = toZoneViews([zone({ id: Z1 })], undefined);

  it('maps the zone warehouse, adding code and type from the warehouse list; the since date has no source', () => {
    assert.deepEqual(warehouseMappingsFor(views[0], WAREHOUSES), [
      { id: W1, code: 'WH-MAIN', name: 'Ooty Main', type: 'Main warehouse', sinceDate: null, status: 'Active', isMapped: true },
    ]);
  });

  it('still shows the mapping by name when the warehouse list is unavailable, with no code', () => {
    const m = warehouseMappingsFor(views[0], undefined);
    assert.equal(m[0]?.code, '');
    assert.equal(m[0]?.name, 'Ooty Warehouse');
  });

  it('a zone with no warehouse has no mapping', () => {
    const none = toZoneViews([zone({ id: Z1, warehouseId: null, warehouseName: null })], undefined);
    assert.deepEqual(warehouseMappingsFor(none[0], WAREHOUSES), []);
    assert.deepEqual(warehouseMappingsFor(undefined, WAREHOUSES), []);
  });
});

describe('zoneEditChanges: the Edit Zone PATCH body (BR-240)', () => {
  const baseline = { name: 'Kotagiri', description: 'Upper slopes' };

  it('BR-240: sends only the name when only the name changed, trimmed', () => {
    assert.deepEqual(zoneEditChanges(baseline, { name: '  Kotagiri North ', description: 'Upper slopes' }), { name: 'Kotagiri North' });
  });

  it('BR-240: sends only the description when only the description changed, trimmed', () => {
    assert.deepEqual(zoneEditChanges(baseline, { name: 'Kotagiri', description: ' Lower slopes ' }), { description: 'Lower slopes' });
  });

  it('BR-240: sends both when both changed', () => {
    assert.deepEqual(zoneEditChanges(baseline, { name: 'Coonoor', description: 'Tea belt' }), { name: 'Coonoor', description: 'Tea belt' });
  });

  it('BR-240: nothing changed (or only whitespace) means no request at all', () => {
    assert.equal(zoneEditChanges(baseline, { name: 'Kotagiri', description: 'Upper slopes' }), null);
    assert.equal(zoneEditChanges(baseline, { name: ' Kotagiri ', description: 'Upper slopes  ' }), null);
    assert.equal(zoneEditChanges({ name: 'Kotagiri', description: null }, { name: 'Kotagiri', description: '   ' }), null);
  });

  it('BR-240: clearing the description sends null, never an empty string', () => {
    assert.deepEqual(zoneEditChanges(baseline, { name: 'Kotagiri', description: '  ' }), { description: null });
  });

  it('never sends a field the edit form cannot change (code, taluks, warehouse, status)', () => {
    assert.deepEqual(Object.keys(zoneEditChanges(baseline, { name: 'Coonoor', description: 'Tea belt' }) ?? {}).sort(), ['description', 'name']);
  });
});

describe('BR-240: the farmer zone transfer body', () => {
  const zones = toZoneViews([zone({ id: Z1 }), zone({ id: Z2, name: 'Coonoor Zone' }), zone({ id: Z3, name: 'Old Zone', isActive: false })], undefined);
  const f = toZoneFarmerView(farmer({ id: '44444444-4444-4444-8444-444444444444' }));

  it('BR-240: transfers the one farmer to the chosen zone with the trimmed reason', () => {
    assert.deepEqual(transferBody(f, Z2, '  Moved to Coonoor  '), {
      targetZoneId: Z2,
      farmerIds: ['44444444-4444-4444-8444-444444444444'],
      reason: 'Moved to Coonoor',
    });
  });

  it('BR-240: no request without a farmer, a target, or a reason of at least the mobile minimum', () => {
    assert.equal(TRANSFER_REASON_MIN, 5);
    assert.equal(transferBody(null, Z2, 'Moved to Coonoor'), null);
    assert.equal(transferBody(f, '', 'Moved to Coonoor'), null);
    assert.equal(transferBody(f, Z2, ' abcd '), null);
  });

  it('BR-240: the target is never the farmer current zone (the server refuses it)', () => {
    assert.equal(transferBody(f, Z1, 'Moved to the same zone'), null);
  });

  it('BR-240: only other ACTIVE zones are offered as a target', () => {
    assert.deepEqual(transferTargets(zones, Z1).map((z) => z.id), [Z2]);
  });
});

describe('Zone List search and status filter (mobile filteredZones)', () => {
  const zones = toZoneViews([zone({ id: Z1 }), zone({ id: Z2, name: 'Coonoor Zone', code: 'ZONE-COONOOR', shortCode: 'COO', isActive: false })], undefined);

  it('matches name, code or short code, case-insensitively', () => {
    assert.deepEqual(filterZones(zones, 'coo', 'All').map((z) => z.id), [Z2]);
    assert.deepEqual(filterZones(zones, 'zone-ooty', 'All').map((z) => z.id), [Z1]);
    assert.deepEqual(filterZones(zones, '', 'All').map((z) => z.id), [Z1, Z2]);
  });

  it('filters by status', () => {
    assert.deepEqual(filterZones(zones, '', 'Active').map((z) => z.id), [Z1]);
    assert.deepEqual(filterZones(zones, '', 'Inactive').map((z) => z.id), [Z2]);
  });
});

describe('Add Zone code suggestion (mobile "Suggest from the name")', () => {
  it('takes the initials, upper-cased, at most four', () => {
    assert.equal(suggestZoneCode('Ooty north hills zone extra'), 'ONHZ');
    assert.equal(suggestZoneCode('kotagiri'), 'K');
  });

  it('an empty name suggests nothing', () => {
    assert.equal(suggestZoneCode('   '), null);
  });
});

describe('views and Back follow the mobile screen (handleHeaderBack)', () => {
  it('has the sixteen mobile views', () => {
    assert.equal(ZONE_VIEWS.length, 16);
  });

  it('an unknown view is the dashboard', () => {
    assert.equal(parseZoneView('nope'), 'dashboard');
    assert.equal(parseZoneView(undefined), 'dashboard');
    assert.equal(parseZoneView('zone_reports'), 'zone_reports');
  });

  it('maps each view to its mobile Back target', () => {
    assert.equal(zoneBackTarget('list', null), 'dashboard');
    assert.equal(zoneBackTarget('details', null), 'list');
    assert.equal(zoneBackTarget('add_zone', null), 'list');
    assert.equal(zoneBackTarget('edit_zone', null), 'details');
    assert.equal(zoneBackTarget('location_management', null), 'details');
    assert.equal(zoneBackTarget('zone_map', null), 'details');
    assert.equal(zoneBackTarget('farmer_list', null), 'details');
    assert.equal(zoneBackTarget('warehouse_mapping', null), 'details');
    assert.equal(zoneBackTarget('farmer_transfer', null), 'farmer_list');
    assert.equal(zoneBackTarget('zone_reports', null), 'dashboard');
    assert.equal(zoneBackTarget('assigned_farmers', null), 'dashboard');
    assert.equal(zoneBackTarget('bulk_assign', null), 'assign_farmers');
  });

  it('views opened from somewhere return there (add location, assign, status)', () => {
    assert.equal(zoneBackTarget('add_location', 'edit_zone'), 'edit_zone');
    assert.equal(zoneBackTarget('add_location', null), 'location_management');
    assert.equal(zoneBackTarget('assign_farmers', 'list'), 'list');
    assert.equal(zoneBackTarget('assign_farmers', null), 'dashboard');
    assert.equal(zoneBackTarget('zone_status_deactivation', 'details'), 'details');
    assert.equal(zoneBackTarget('zone_status_deactivation', null), 'dashboard');
  });

  it('the dashboard has no in-module Back target (it leaves the module)', () => {
    assert.equal(zoneBackTarget('dashboard', null), null);
  });
});

describe('permissions and catalogue', () => {
  it('reads are zone.view, writes are zone.manage (docs/rbac.json)', () => {
    assert.equal(ZONE_VIEW_PERMISSION, 'zone.view');
    assert.equal(ZONE_MANAGE_PERMISSION, 'zone.manage');
  });

  it('carries the mobile "not available" texts verbatim', () => {
    assert.equal(ZONE_STRINGS['zones.unavailable.title'], 'Not available yet');
    assert.equal(ZONE_STRINGS['zones.unavailable.body'], 'The server has no endpoint for this change yet, so nothing was changed.');
  });

  it('interpolates {{placeholders}} like the mobile t()', () => {
    assert.equal(zt('zones.fmt.resultsCount', { shown: 2, total: 5 }), '2 of 5 zones');
    assert.equal(zt('zones.ui.title.list'), 'Zone List');
  });

  it('has the 304 mobile zones.en.json keys', () => {
    assert.equal(Object.keys(ZONE_STRINGS).length, 304);
  });

  it('every value is plain text: no mojibake from a bad copy', () => {
    for (const value of Object.values(ZONE_STRINGS)) assert.ok(!/Ã|â€|Â/.test(value), value);
  });
});
