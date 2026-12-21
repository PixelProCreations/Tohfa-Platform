/**
 * BR-313: Zone Management shows real figures. The API now lists EVERY in-scope
 * zone in GET /admin/farmers/summary (with isActive, verifiedCount,
 * pendingCount, farmingTypes) plus `unassignedFarmers`, gives the zone district
 * / updatedAt / farmAreaAcres, and gives each farmer row village / farmingType /
 * areaAcres. Everything here is pure (plain-Node vitest).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import type { AdminFarmerListItemDto, FarmerSummaryDto } from '../api/farmers';
import { toFarmerRow } from '../api/farmerMappers';
import type { FarmerRowView } from '../api/farmerTypes';
import type { AdminZoneListItemDto } from '../api/zones';
import {
  bulkExistingFarmers,
  countText,
  farmerDistribution,
  farmingTypeLabel,
  reportMetrics,
  sumAcres,
  toZoneFarmerView,
  toZoneView,
  toZoneViews,
  unassignedFarmers,
  zoneKpis,
} from '../screens/zones/zonesLogic';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import { en } from '../i18n';
import zonesEn from '../i18n/zones.en.json';
import zonesTa from '../i18n/zones.ta.json';

const Z1 = '11111111-1111-4111-8111-111111111111';
const Z2 = '22222222-2222-4222-8222-222222222222';
const Z3 = '33333333-3333-4333-8333-333333333333';

function zone(over: Partial<AdminZoneListItemDto> & { id: string }): AdminZoneListItemDto {
  return {
    code: 'ZONE-OOTY',
    shortCode: 'OOT',
    name: 'Ooty Zone',
    warehouseId: null,
    warehouseName: null,
    description: null,
    taluks: ['Ooty'],
    isActive: true,
    createdAt: '2026-03-10T05:30:00.000Z',
    ...over,
  };
}

/** The BR-313 summary: Z3 is INACTIVE but still holds 5 farmers; 10 farmers have no zone. */
function summary313(over: Partial<FarmerSummaryDto> = {}): FarmerSummaryDto {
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

const ZONES = [zone({ id: Z1 }), zone({ id: Z2, name: 'Coonoor Zone' }), zone({ id: Z3, name: 'Old Zone', isActive: false })];

function farmerRow(over: Partial<FarmerRowView> = {}): FarmerRowView {
  return {
    id: 'f1',
    farmerCode: 'TOHFA-F-2026-0001',
    name: 'Asha',
    initials: 'A',
    mobile: '+919800000001',
    zoneId: null,
    zoneName: null,
    status: 'active',
    accountStatus: 'ACTIVE',
    applicationStatus: 'APPROVED',
    kycStatus: 'VERIFIED',
    overallRating: null,
    ratingTierCode: null,
    ratingTierLabel: null,
    landLocationCount: 1,
    isMarketBlocked: false,
    registeredAt: '2026-03-10T05:30:00.000Z',
    farmingType: null,
    farmName: null,
    subscriptionLabel: null,
    hasExpiredCertification: null,
    ...over,
  };
}

describe('BR-313: farmer counts cover every zone, including an inactive one', () => {
  const views = toZoneViews(ZONES, summary313());

  it('BR-313: an inactive zone that still holds farmers has its real count, not null', () => {
    expect(views.map((v) => v.farmersCount)).toEqual([60, 25, 5]);
  });

  it('BR-313: KPIs are numeric with an inactive zone, and assigned + unassigned = total farmers', () => {
    const k = zoneKpis(views, summary313(), undefined);
    expect(k.assignedFarmers).toBe(90);
    expect(k.unassignedFarmers).toBe(10);
    expect(k.registeredFarmers).toBe(100);
    expect((k.assignedFarmers ?? 0) + (k.unassignedFarmers ?? 0)).toBe(k.registeredFarmers);
    expect(countText(k.assignedFarmers, ADMIN_NO_VALUE)).toBe('90');
    expect(countText(k.unassignedFarmers, ADMIN_NO_VALUE)).toBe('10');
  });

  it('BR-313: the unassigned count is the server unassignedFarmers, not registered minus the paged list', () => {
    const k = zoneKpis(views, summary313({ unassignedFarmers: 7 }), undefined);
    expect(k.unassignedFarmers).toBe(7);
    expect(k.assignedFarmers).toBe(90);
  });

  it('BR-313: zero is a real value (no unassigned farmers) and is not dashed', () => {
    const k = zoneKpis(views, summary313({ unassignedFarmers: 0 }), undefined);
    expect(k.unassignedFarmers).toBe(0);
    expect(countText(k.unassignedFarmers, ADMIN_NO_VALUE)).toBe('0');
  });

  it('BR-313: while the summary is loading or failed, assigned and unassigned stay the dash', () => {
    const k = zoneKpis(views, undefined, undefined);
    expect(k.assignedFarmers).toBeNull();
    expect(k.unassignedFarmers).toBeNull();
    expect(k.registeredFarmers).toBeNull();
    // The zone list still answers for the zone counts.
    expect(k.totalZones).toBe(3);
    expect(k.inactiveZones).toBe(1);
  });

  it('an older API with no unassignedFarmers cannot be trusted for the split: both dash', () => {
    const older = summary313();
    delete (older as Partial<FarmerSummaryDto>).unassignedFarmers;
    const k = zoneKpis(views, older, undefined);
    expect(k.assignedFarmers).toBeNull();
    expect(k.unassignedFarmers).toBeNull();
  });

  it('a zone the summary does not list has no count (null), never 0', () => {
    const only = toZoneViews([zone({ id: 'zz' })], summary313());
    expect(only[0]?.farmersCount).toBeNull();
  });

  it('BR-313: the distribution rows carry the inactive zone count and ratio too', () => {
    expect(farmerDistribution(views, summary313()).map((r) => [r.count, r.ratio])).toEqual([[60, 0.6], [25, 0.25], [5, 0.05]]);
  });

  it('BR-313: the report "no zone" row uses unassignedFarmers', () => {
    const r = reportMetrics(views, summary313(), null);
    expect(r.farmersByZone.map((row) => row.count)).toEqual([60, 25, 5, 10]);
  });
});

describe('BR-313: verified and pending come from the summary, not the paged list', () => {
  const views = toZoneViews(ZONES, summary313());

  it('BR-313: a zone view carries verifiedCount / pendingCount from its summary entry', () => {
    expect(views[0]).toMatchObject({ verifiedFarmers: 50, pendingFarmers: 8 });
    expect(views[2]).toMatchObject({ verifiedFarmers: 5, pendingFarmers: 0 });
  });

  it('BR-313: the summary wins over a half-loaded farmer page', () => {
    const entry = summary313().zones[0];
    const v = toZoneView(zone({ id: Z1 }), { farmersCount: 60, summaryZone: entry, verifiedFarmers: 3 });
    expect(v.verifiedFarmers).toBe(50);
  });

  it('with no summary entry the verified figure is the paged count or the dash, never a guess', () => {
    expect(toZoneView(zone({ id: Z1 }), { farmersCount: null }).verifiedFarmers).toBeNull();
    expect(toZoneView(zone({ id: Z1 }), { farmersCount: null, verifiedFarmers: 2 }).verifiedFarmers).toBe(2);
    expect(toZoneView(zone({ id: Z1 }), { farmersCount: null }).pendingFarmers).toBeNull();
  });

  it('BR-313: the report states verified vs pending: summed for all zones, one zone for a single pick (REJECTED is in neither)', () => {
    const all = reportMetrics(views, summary313(), null);
    expect(all.verified).toBe(75);
    expect(all.pending).toBe(13);
    const one = reportMetrics(views, summary313(), Z2);
    expect(one.verified).toBe(20);
    expect(one.pending).toBe(5);
  });

  it('the report dashes verified / pending before the summary loads or on an older API', () => {
    expect(reportMetrics(views, undefined, null)).toMatchObject({ verified: null, pending: null });
    const older = summary313();
    delete (older.zones[0] as { verifiedCount?: number }).verifiedCount;
    expect(reportMetrics(views, older, null).verified).toBeNull();
  });
});

describe('BR-313: farming type is the summary breakdown', () => {
  const views = toZoneViews(ZONES, summary313());

  it('BR-313: all zones: counts are summed per type, largest first, with the not-set group kept', () => {
    const rows = reportMetrics(views, summary313(), null).farmingTypes;
    expect(rows.map((r) => [r.type, r.count])).toEqual([
      ['ORGANIC', 65],
      ['NATURAL', 15],
      ['BIO-DYNAMIC', 5],
      [null, 5],
    ]);
  });

  it('BR-313: one zone shows only that zone', () => {
    expect(reportMetrics(views, summary313(), Z2).farmingTypes.map((r) => [r.type, r.count])).toEqual([['ORGANIC', 20], ['BIO-DYNAMIC', 5]]);
  });

  it('the three known types map to catalogue labels; free text is shown cased; null is "not set"', () => {
    expect(farmingTypeLabel('ORGANIC')).toEqual({ known: 'organic', label: 'Organic' });
    expect(farmingTypeLabel('BIO-DYNAMIC')).toEqual({ known: 'biodynamic', label: 'Bio-dynamic' });
    expect(farmingTypeLabel('BIODYNAMIC').known).toBe('biodynamic');
    expect(farmingTypeLabel('PERMACULTURE')).toEqual({ known: null, label: 'Permaculture' });
    expect(farmingTypeLabel(null)).toEqual({ known: null, label: null });
  });

  it('before the summary loads the three known rows stay with the dash (null count)', () => {
    const rows = reportMetrics(views, undefined, null).farmingTypes;
    expect(rows.map((r) => [r.type, r.count])).toEqual([['ORGANIC', null], ['NATURAL', null], ['BIODYNAMIC', null]]);
  });

  it('a loaded summary with no farmers shows the three known types as a real 0', () => {
    const empty = summary313({ unassignedFarmers: 0, totalFarmers: 0, zones: summary313().zones.map((z) => ({ ...z, count: 0, farmingTypes: [] })) });
    const rows = reportMetrics(toZoneViews(ZONES, empty), empty, null).farmingTypes;
    expect(rows.map((r) => r.count)).toEqual([0, 0, 0]);
  });
});

describe('BR-313: zone district and farm area', () => {
  it('BR-313: district and acres come from the zone DTO as sent (acres stay a string)', () => {
    const v = toZoneView(zone({ id: Z1, district: 'The Nilgiris', farmAreaAcres: '3.76', updatedAt: '2026-04-01T00:00:00.000Z' }), { farmersCount: 1 });
    expect(v.district).toBe('The Nilgiris');
    expect(v.farmAreaAcres).toBe('3.76');
    expect(typeof v.farmAreaAcres).toBe('string');
    expect(v.updatedAt).toBe('2026-04-01T00:00:00.000Z');
    expect(countText(v.farmAreaAcres, ADMIN_NO_VALUE)).toBe('3.76');
  });

  it('BR-313: null (no farm records an area, no taluk) stays the dash', () => {
    const v = toZoneView(zone({ id: Z1, district: null, farmAreaAcres: null }), { farmersCount: 1 });
    expect(v.district).toBeNull();
    expect(v.farmAreaAcres).toBeNull();
    expect(countText(v.farmAreaAcres, ADMIN_NO_VALUE)).toBe(ADMIN_NO_VALUE);
  });

  it('an older API that sends neither field is the dash, not undefined', () => {
    const v = toZoneView(zone({ id: Z1 }), { farmersCount: 1 });
    expect(v.district).toBeNull();
    expect(v.farmAreaAcres).toBeNull();
    expect(v.updatedAt).toBeNull();
  });

  it('BR-313: sumAcres adds 2-decimal strings exactly (no float drift) and ignores null', () => {
    expect(sumAcres(['0.10', '0.20'])).toBe('0.30');
    expect(sumAcres(['3.76', null, '10.10'])).toBe('13.86');
    expect(sumAcres(['1000000.01', '0.99'])).toBe('1000001.00');
    expect(sumAcres([null, null])).toBeNull();
    expect(sumAcres([])).toBeNull();
  });

  it('BR-313: the report total farm area sums the scoped zones; none recorded is the dash', () => {
    const sized = toZoneViews([zone({ id: Z1, farmAreaAcres: '3.76' }), zone({ id: Z2, farmAreaAcres: '10.10' }), zone({ id: Z3, farmAreaAcres: null })], summary313());
    expect(reportMetrics(sized, summary313(), null).totalFarmAreaAcres).toBe('13.86');
    expect(reportMetrics(sized, summary313(), Z1).totalFarmAreaAcres).toBe('3.76');
    expect(reportMetrics(sized, summary313(), Z3).totalFarmAreaAcres).toBeNull();
    expect(reportMetrics(toZoneViews(ZONES, summary313()), summary313(), null).totalFarmAreaAcres).toBeNull();
  });
});

describe('BR-313: farmer rows carry village, farming type and acres', () => {
  const dto: AdminFarmerListItemDto = {
    id: 'f1',
    tohfaFarmerId: 'TOHFA-F-2026-0001',
    fullName: 'Asha Menon',
    mobile: '+919800000001',
    accountStatus: 'ACTIVE',
    applicationStatus: 'APPROVED',
    kycStatus: 'VERIFIED',
    zone: null,
    overallRating: null,
    ratingTier: null,
    landLocationCount: 1,
    isMarketBlocked: false,
    createdAt: '2026-03-10T05:30:00.000Z',
    village: 'Ithalar',
    farmingType: 'Organic',
    areaAcres: '3.75',
  };

  it('BR-313: toFarmerRow maps village, farmingType (as stored) and areaAcres (a string)', () => {
    expect(toFarmerRow(dto)).toMatchObject({ village: 'Ithalar', farmingType: 'Organic', areaAcres: '3.75' });
  });

  it('BR-313: null and missing fields are null, never a demo value', () => {
    expect(toFarmerRow({ ...dto, village: null, farmingType: null, areaAcres: null })).toMatchObject({ village: null, farmingType: null, areaAcres: null });
    const old = { ...dto } as Partial<AdminFarmerListItemDto>;
    delete old.village;
    delete old.farmingType;
    delete old.areaAcres;
    expect(toFarmerRow(old as AdminFarmerListItemDto)).toMatchObject({ village: null, farmingType: null, areaAcres: null });
  });

  it('BR-313: the zone farmer card gets location / type / acres from the row', () => {
    const f = toZoneFarmerView(farmerRow({ zoneId: Z1, village: 'Ithalar', farmingType: 'Organic', areaAcres: '3.75' }));
    expect(f).toMatchObject({ location: 'Ithalar', farmingType: 'Organic', acres: '3.75' });
    const bare = toZoneFarmerView(farmerRow({ zoneId: Z1 }));
    expect(bare).toMatchObject({ location: null, farmingType: null, acres: null });
  });

  it('BR-313: the assignment wizards show the farmer village as the registered location', () => {
    expect(unassignedFarmers([farmerRow({ village: 'Ithalar' })])[0]?.registeredLocation).toBe('Ithalar');
    expect(unassignedFarmers([farmerRow()])[0]?.registeredLocation).toBeNull();
    const bulk = bulkExistingFarmers([farmerRow({ zoneId: Z1, zoneName: 'Ooty Zone', village: 'Ithalar' })], toZoneViews(ZONES, summary313()));
    expect(bulk[0]?.registeredLocation).toBe('Ithalar');
  });
});

describe('BR-313: Tamil and English zone catalogues have the same keys', () => {
  const enKeys = Object.keys(zonesEn).sort();
  const taKeys = Object.keys(zonesTa).sort();

  it('BR-313: zones.ta.json has exactly the keys of zones.en.json', () => {
    expect(taKeys).toEqual(enKeys);
  });

  it('every Tamil value keeps the {{placeholders}} of its English string and is not empty', () => {
    const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(',');
    for (const key of enKeys) {
      const tamil = (zonesTa as Record<string, string>)[key] ?? '';
      expect(tamil.trim().length, key).toBeGreaterThan(0);
      expect(placeholders(tamil), key).toBe(placeholders((zonesEn as Record<string, string>)[key] ?? ''));
    }
  });

  it('the English catalogue exposes every zones key', () => {
    for (const key of enKeys) expect(Object.prototype.hasOwnProperty.call(en, key), key).toBe(true);
  });

  it('zones.ta.json is registered in the admin Tamil catalogue', () => {
    const index = fs.readFileSync(path.join(__dirname, '../i18n/index.ts'), 'utf8');
    expect(index).toMatch(/import zonesTa from '\.\/zones\.ta\.json'/);
    expect(index).toMatch(/\.\.\.zonesTa,/);
  });
});

describe('BR-313: the types match docs/openapi.yaml', () => {
  const REPO_ROOT = path.join(__dirname, '..', '..', '..', '..', '..', '..');
  const spec = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'openapi.yaml'), 'utf8');
  const farmersSrc = fs.readFileSync(path.join(__dirname, '../api/farmers.ts'), 'utf8');
  const zonesSrc = fs.readFileSync(path.join(__dirname, '../api/zones.ts'), 'utf8');

  it('BR-313: the spec still carries the fields the screen reads', () => {
    for (const field of ['unassignedFarmers', 'isActive', 'verifiedCount', 'pendingCount', 'farmingTypes']) {
      expect(spec, field).toContain(`${field}:`);
    }
    for (const field of ['district', 'updatedAt', 'farmAreaAcres', 'village', 'areaAcres']) {
      expect(spec, field).toContain(`${field}: {`);
    }
  });

  it('BR-313: every new field is typed (optional, so an older API still maps)', () => {
    for (const field of ['unassignedFarmers?: number', 'isActive?: boolean', 'verifiedCount?: number', 'pendingCount?: number', 'farmingTypes?: FarmerSummaryFarmingTypeDto[]', 'village?: string | null', 'farmingType?: string | null', 'areaAcres?: string | null']) {
      expect(farmersSrc, field).toContain(field);
    }
    for (const field of ['district?: string | null', 'updatedAt?: string', 'farmAreaAcres?: string | null']) {
      expect(zonesSrc, field).toContain(field);
    }
  });

  it('the stale "no create/edit/deactivate route" header is gone from api/zones.ts', () => {
    expect(zonesSrc).not.toMatch(/Read-only: the spec has NO create/);
    expect(zonesSrc).toMatch(/Edit Zone/);
    expect(zonesSrc).toMatch(/transfer/);
  });
});

describe('BR-313: the zone screen has no hard-coded user-facing English', () => {
  const file = path.join(__dirname, '../screens/zones/AdminZoneManagementScreen.tsx');
  const source = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const textNodes: string[] = [];
  const attrs: string[] = [];
  const catalogueKeys = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && /[A-Za-z]/.test(node.text)) textNodes.push(node.text.trim());
    if (ts.isJsxAttribute(node) && node.initializer !== undefined && ts.isStringLiteral(node.initializer)) {
      const name = node.name.getText(sf);
      if (['title', 'placeholder', 'accessibilityLabel', 'subtitle', 'label'].includes(name) && /[A-Za-z]/.test(node.initializer.text)) attrs.push(`${name}=${node.initializer.text}`);
    }
    if (ts.isStringLiteral(node) && /^zones\.[A-Za-z0-9_.]+$/.test(node.text)) catalogueKeys.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);

  it('BR-313: no JSX text with letters (the Total Zones / Review transfer / Export Report class of string)', () => {
    expect(textNodes).toEqual([]);
  });

  it('BR-313: no title / placeholder / accessibilityLabel string literal', () => {
    expect(attrs).toEqual([]);
  });

  it('BR-313: every zones.* key the screen uses has a Tamil string too', () => {
    expect(catalogueKeys.size).toBeGreaterThan(100);
    for (const key of catalogueKeys) expect(Object.prototype.hasOwnProperty.call(zonesTa, key), key).toBe(true);
  });
});
