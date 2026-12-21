/**
 * Everything Zone Management decides about its data, kept pure so plain-Node
 * vitest covers it (hooks and components only pass values through).
 *
 * The rule is the one in api/pricingMappers.ts: what the API sends is shown as
 * sent, what it does not send is `null` here and the dash (ADMIN_NO_VALUE) on
 * screen, NEVER a guess. What the API sends today (BR-313 added the starred ones):
 *
 *   zone            GET /admin/zones[/{id}]: name, code, shortCode, description,
 *                   isActive, taluks, the ONE mapped warehouse, createdAt, *district,
 *                   *updatedAt, *farmAreaAcres (a 2-decimal STRING) and (detail only)
 *                   the manager.
 *   farmer count    GET /admin/farmers/summary: *`unassignedFarmers` and `zones[]`,
 *                   which now lists EVERY in-scope zone (active or not) with count,
 *                   *isActive, *verifiedCount, *pendingCount and *farmingTypes.
 *   farmer list     GET /admin/farmers?zoneId=: name, code, mobile, account and
 *                   KYC status, *village, *farmingType and *areaAcres (a string).
 *   warehouses      GET /warehouses: code, name, type, isActive.
 *
 * A field an older API does not send is undefined on the wire and null here, so
 * the screen draws the dash. What NO API sends, so these stay null / the dash:
 * locations (towns, villages as a resource), the zone polygon / boundary, a
 * zone-warehouse "since" date, transfer history, a change-history actor, a
 * farmer's registered district, and any figure built on those.
 *
 * Sub-counts derived from a paged list ("verified farmers of 92") are honest
 * only once every page is loaded: they go through countLoadedWhere, which is
 * null while pages remain.
 */
import type { AdminZoneDetailDto, AdminZoneListItemDto } from '../../api/zones';
import type { FarmerSummaryDto, FarmerSummaryFarmingTypeDto, FarmerSummaryZoneDto } from '../../api/farmers';
import type { FarmerRowView } from '../../api/farmerTypes';
import { countLoadedWhere } from '../../api/hookHelpers';
import type { WarehouseDto } from '../../api/warehouses';
import type { UpdateZoneBody } from '../../api/zoneWrites';
import { formatAdminDay } from '../../utils/datetime';

// ---------------------------------------------------------------------------
// View models (what the design's cards draw)
// ---------------------------------------------------------------------------

export interface ZoneData {
  id: string;
  code: string;
  shortCode: string;
  name: string;
  /** BR-313: the zone's district as sent; null when the zone has no taluk or the API omits it. */
  district: string | null;
  /** The mapped taluks joined, or null when the zone has none. */
  taluk: string | null;
  taluks: string[];
  /** No source: there is no location resource. */
  locationsCount: null;
  /** The summary's count for this zone (active or not, BR-313); null before it loads or for a zone the summary does not list. */
  farmersCount: number | null;
  /** 0 or 1: a zone maps to a single warehouse. */
  warehousesCount: number;
  /** BR-313: the zone's farm area as the 2-decimal STRING the API sent; null when no farm records an area. */
  farmAreaAcres: string | null;
  /** BR-313: the summary's verifiedCount for the zone; null when the summary does not carry it. */
  verifiedFarmers: number | null;
  /** BR-313: the summary's pendingCount (REJECTED is in neither bucket); null when absent. */
  pendingFarmers: number | null;
  /** From the zone's farmer list (the summary has no per-zone active count); null until every page is loaded. */
  activeFarmers: number | null;
  status: 'Active' | 'Inactive';
  /** ISO instant, for ordering. */
  createdAt: string;
  /** "25 Sep 2026", or null when the instant is unreadable. */
  createdDate: string | null;
  /** BR-313: ISO instant of the last edit, or null when the API omits it. Data only: the screen has no slot for it. */
  updatedAt: string | null;
  /** The detail's manager name; meaningful only when `managerLoaded`. */
  manager: string | null;
  /** True once the detail read answered, so `manager: null` then means "not assigned". */
  managerLoaded: boolean;
  description: string | null;
  /** The manager's masked mobile (BR-92) from the detail, or null. */
  contact: string | null;
  /** No source: no zone polygon in the API. */
  boundaryPoints: null;
  warehouseId: string | null;
  warehouses: string[];
}

export interface ZoneFarmerData {
  id: string;
  name: string;
  code: string;
  /** BR-313: the farmer's village as registered; null when not recorded. */
  location: string | null;
  zoneId: string;
  phone: string;
  /** BR-313: farming type as registered (free text); null when not recorded. */
  farmingType: string | null;
  /** BR-313: the farmer's farm area, the 2-decimal STRING the API sent; null when none is recorded. */
  acres: string | null;
  status: 'Active' | 'Inactive';
  verification: 'Verified' | 'Pending' | 'Rejected';
}

export interface UnassignedFarmerData {
  id: string;
  name: string;
  code: string;
  /** BR-313: the farmer's village as registered; null when not recorded. */
  registeredLocation: string | null;
  verification: 'Verified' | 'Pending' | 'Rejected';
}

export interface BulkFarmerItem {
  id: string;
  name: string;
  code: string;
  /** No source: the farmer list carries no district. */
  district: null;
  /** BR-313: the farmer's village as registered; null when not recorded. */
  registeredLocation: string | null;
  verification: 'Verified' | 'Pending' | 'Rejected';
  assignedZoneName?: string;
  disabled?: boolean;
}

/** A town / village / locality of a zone. The API has no such resource; the type survives for the drawn views. */
export interface LocationData {
  id: string;
  code: string;
  name: string;
  type: 'Town' | 'Village' | 'Locality';
  zoneId: string;
  zoneName: string;
  district: string;
  taluk: string;
  pinCode: string;
  farmersCount: number;
  status: 'Active' | 'Inactive';
  latitude?: string | undefined;
  longitude?: string | undefined;
  notes?: string | undefined;
}

export interface ZoneWarehouseMappingData {
  id: string;
  code: string;
  name: string;
  type: 'Main warehouse' | 'Sub warehouse';
  /** No source: the zone API does not say when the mapping began. */
  sinceDate: null;
  status: 'Active' | 'Inactive';
  isMapped: boolean;
}

/**
 * The placeholder the screen holds while nothing is selected. Not a zone: every
 * figure is null and the name is empty, so it can never read as data.
 */
export const NO_ZONE: ZoneData = {
  id: '',
  code: '',
  shortCode: '',
  name: '',
  district: null,
  taluk: null,
  taluks: [],
  locationsCount: null,
  farmersCount: null,
  warehousesCount: 0,
  farmAreaAcres: null,
  verifiedFarmers: null,
  pendingFarmers: null,
  activeFarmers: null,
  status: 'Inactive',
  createdAt: '',
  createdDate: null,
  updatedAt: null,
  manager: null,
  managerLoaded: false,
  description: null,
  contact: null,
  boundaryPoints: null,
  warehouseId: null,
  warehouses: [],
};

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

/** "Ooty Zone (OOT)": the label the design's pickers and breadcrumbs use. */
export function zoneLabel(zone: Pick<ZoneData, 'name' | 'shortCode'>): string {
  return `${zone.name} (${zone.shortCode})`;
}

/** The summary entry per zone id (BR-313: every in-scope zone, active or not). Empty before the summary loads. */
export function summaryZonesById(summary: FarmerSummaryDto | undefined): Map<string, FarmerSummaryZoneDto> {
  const out = new Map<string, FarmerSummaryZoneDto>();
  if (summary === undefined) return out;
  for (const zone of summary.zones) out.set(zone.id, zone);
  return out;
}

/** The farmer count per zone id, from the summary. Empty before the summary loads. */
export function farmerCountsByZone(summary: FarmerSummaryDto | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const [id, zone] of summaryZonesById(summary)) out.set(id, zone.count);
  return out;
}

export interface ToZoneViewOptions {
  farmersCount: number | null;
  /** The detail read, when it has loaded (adds the manager). */
  detail?: AdminZoneDetailDto | undefined;
  /** The zone's entry in the farmer summary (BR-313): the source of its verified / pending counts. */
  summaryZone?: FarmerSummaryZoneDto | undefined;
  /** A count over the zone's paged farmer list; used for "verified" only when the summary entry has none. */
  verifiedFarmers?: number | null | undefined;
  activeFarmers?: number | null | undefined;
}

export function toZoneView(dto: AdminZoneListItemDto, options: ToZoneViewOptions): ZoneData {
  const created = formatAdminDay(dto.createdAt);
  const detail = options.detail;
  return {
    id: dto.id,
    code: dto.code,
    shortCode: dto.shortCode,
    name: dto.name,
    district: dto.district ?? null,
    taluk: dto.taluks.length === 0 ? null : dto.taluks.join(', '),
    taluks: dto.taluks,
    locationsCount: null,
    farmersCount: options.farmersCount,
    warehousesCount: dto.warehouseId === null ? 0 : 1,
    farmAreaAcres: dto.farmAreaAcres ?? null,
    verifiedFarmers: options.summaryZone?.verifiedCount ?? options.verifiedFarmers ?? null,
    pendingFarmers: options.summaryZone?.pendingCount ?? null,
    activeFarmers: options.activeFarmers ?? null,
    status: dto.isActive ? 'Active' : 'Inactive',
    createdAt: dto.createdAt,
    createdDate: created === '' ? null : created,
    updatedAt: dto.updatedAt ?? null,
    manager: detail?.manager?.fullName ?? null,
    managerLoaded: detail !== undefined,
    description: dto.description,
    contact: detail?.manager?.mobile ?? null,
    boundaryPoints: null,
    warehouseId: dto.warehouseId,
    warehouses: dto.warehouseName === null ? [] : [dto.warehouseName],
  };
}

/** Every zone the API sent, newest registration order as the server gave it, with its summary count. */
export function toZoneViews(dtos: readonly AdminZoneListItemDto[] | undefined, summary: FarmerSummaryDto | undefined): ZoneData[] {
  if (dtos === undefined) return [];
  const byId = summaryZonesById(summary);
  return dtos.map((dto) => {
    const entry = byId.get(dto.id);
    return toZoneView(dto, { farmersCount: entry?.count ?? null, summaryZone: entry });
  });
}

export function findZone(zones: readonly ZoneData[], id: string | null | undefined): ZoneData | undefined {
  if (id === null || id === undefined || id === '') return undefined;
  return zones.find((zone) => zone.id === id);
}

/** Match a "Name (SHORT)" label, a name or an id back to a zone. */
export function findZoneByLabel(zones: readonly ZoneData[], label: string): ZoneData | undefined {
  return zones.find((zone) => zoneLabel(zone) === label || zone.name === label || zone.id === label);
}

/** Newest first (createdAt), `count` of them. */
export function recentZones(zones: readonly ZoneData[], count: number): ZoneData[] {
  return [...zones].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, count);
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export interface ZoneKpis {
  totalZones: number | null;
  activeZones: number | null;
  inactiveZones: number | null;
  /** No source (no location resource). */
  totalLocations: null;
  /** Every registered farmer, from the summary. */
  registeredFarmers: number | null;
  /** BR-313: the sum of the summary's per-zone counts (every zone, inactive ones too); null until the summary is in. */
  assignedFarmers: number | null;
  /** BR-313: the summary's `unassignedFarmers`; null until the summary is in, or from an API that does not send it. */
  unassignedFarmers: number | null;
  mainWarehouses: number | null;
  subWarehouses: number | null;
}

/**
 * `zones` is undefined until the list loads. Since BR-313 the summary lists every
 * in-scope zone, so the assigned total is the sum of ITS zone counts and the
 * unassigned total is the server's own `unassignedFarmers`: assigned + unassigned
 * = registered. Neither is derived from a paged farmer list, and neither is
 * guessed as "registered - assigned" (that was the bug: an inactive zone's
 * farmers landed in "unassigned"). They dash only while the summary is loading
 * or failed, or when an older API does not send `unassignedFarmers`.
 */
export function zoneKpis(
  zones: readonly ZoneData[] | undefined,
  summary: FarmerSummaryDto | undefined,
  warehouses: readonly WarehouseDto[] | undefined,
): ZoneKpis {
  const registered = summary?.totalFarmers ?? null;
  const split = summary !== undefined && typeof summary.unassignedFarmers === 'number';
  const assigned = split ? summary.zones.reduce((sum, zone) => sum + zone.count, 0) : null;
  const unassigned = split ? (summary.unassignedFarmers ?? null) : null;
  const active = warehouses?.filter((w) => w.isActive);
  return {
    totalZones: zones === undefined ? null : zones.length,
    activeZones: zones === undefined ? null : zones.filter((zone) => zone.status === 'Active').length,
    inactiveZones: zones === undefined ? null : zones.filter((zone) => zone.status === 'Inactive').length,
    totalLocations: null,
    registeredFarmers: registered,
    assignedFarmers: assigned,
    unassignedFarmers: unassigned,
    mainWarehouses: active === undefined ? null : active.filter((w) => w.type === 'MAIN').length,
    subWarehouses: active === undefined ? null : active.filter((w) => w.type === 'SUB').length,
  };
}

export interface DistributionRow {
  id: string;
  name: string;
  /** null: no count for this zone (the summary has not loaded, or does not list it). */
  count: number | null;
  /** The server's ratio of all farmers, 0-1, or null with the count. */
  ratio: number | null;
}

/** One row per zone, in the zones' order, with the summary's own count and ratio (BR-313: inactive zones included). */
export function farmerDistribution(zones: readonly ZoneData[], summary: FarmerSummaryDto | undefined): DistributionRow[] {
  const byId = new Map<string, { count: number; ratio: number }>();
  for (const zone of summary?.zones ?? []) byId.set(zone.id, { count: zone.count, ratio: zone.ratio });
  return zones.map((zone) => {
    const hit = byId.get(zone.id);
    return { id: zone.id, name: zone.name, count: hit?.count ?? null, ratio: hit?.ratio ?? null };
  });
}

/** A bar width: a 0-1 ratio as "NN%", an unknown one as an empty bar. */
export function percentWidth(ratio: number | null): `${number}%` {
  if (ratio === null || !Number.isFinite(ratio)) return '0%';
  return `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
}

/** Bar width of `count` against the largest count in `rows`. */
export function shareOfMax(count: number | null, max: number): `${number}%` {
  if (count === null || max <= 0) return '0%';
  return percentWidth(count / max);
}

export interface WarehouseDistributionRow {
  id: string;
  name: string;
  /** The mapped warehouse's name, or null for "none mapped". */
  warehouse: string | null;
}

export function warehouseDistribution(zones: readonly ZoneData[]): WarehouseDistributionRow[] {
  return zones.map((zone) => ({ id: zone.id, name: zone.name, warehouse: zone.warehouses[0] ?? null }));
}

export interface AttentionItem {
  /** Stable key. */
  key: string;
  kind: 'inactive' | 'noWarehouse';
  zoneId: string;
  zoneName: string;
}

/**
 * What the data can actually flag: an inactive zone, and an active zone with no
 * warehouse. The card has no slot for a farmer count, so none is added.
 */
export function attentionItems(zones: readonly ZoneData[]): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const zone of zones) {
    if (zone.status === 'Inactive') out.push({ key: `inactive-${zone.id}`, kind: 'inactive', zoneId: zone.id, zoneName: zone.name });
    else if (zone.warehouseId === null) out.push({ key: `nowh-${zone.id}`, kind: 'noWarehouse', zoneId: zone.id, zoneName: zone.name });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Farmers
// ---------------------------------------------------------------------------

function verification(status: FarmerRowView['kycStatus']): 'Verified' | 'Pending' | 'Rejected' {
  if (status === 'VERIFIED') return 'Verified';
  if (status === 'REJECTED') return 'Rejected';
  return 'Pending';
}

export function toZoneFarmerView(row: FarmerRowView): ZoneFarmerData {
  return {
    id: row.id,
    name: row.name,
    code: row.farmerCode,
    location: row.village ?? null,
    zoneId: row.zoneId ?? '',
    phone: row.mobile,
    farmingType: row.farmingType ?? null,
    acres: row.areaAcres ?? null,
    status: row.accountStatus === 'ACTIVE' ? 'Active' : 'Inactive',
    verification: verification(row.kycStatus),
  };
}

/** A farmer with no zone, for the Assign Farmers wizard. */
export function unassignedFarmers(rows: readonly FarmerRowView[]): UnassignedFarmerData[] {
  return rows
    .filter((row) => row.zoneId === null && row.accountStatus !== 'DISABLED')
    .map((row) => ({
      id: row.id,
      name: row.name,
      code: row.farmerCode,
      registeredLocation: row.village ?? null,
      verification: verification(row.kycStatus),
    }));
}

/** Farmers already in a zone (or disabled), shown greyed in the Bulk Assignment list. */
export function bulkExistingFarmers(rows: readonly FarmerRowView[], zones: readonly ZoneData[]): BulkFarmerItem[] {
  const out: BulkFarmerItem[] = [];
  for (const row of rows) {
    const zoneName = row.zoneId === null ? undefined : (findZone(zones, row.zoneId)?.name ?? row.zoneName ?? undefined);
    const disabled = row.accountStatus === 'DISABLED';
    if (zoneName === undefined && !disabled) continue;
    out.push({
      id: row.id,
      name: row.name,
      code: row.farmerCode,
      district: null,
      registeredLocation: row.village ?? null,
      verification: verification(row.kycStatus),
      ...(zoneName === undefined ? {} : { assignedZoneName: zoneName }),
      ...(disabled ? { disabled: true } : {}),
    });
  }
  return out;
}

export interface ZoneFarmerCounts {
  verified: number | null;
  active: number | null;
}

/** "Verified" and "Active" farmers of a zone: null until every page of its farmer list is in. */
export function zoneFarmerCounts(rows: readonly FarmerRowView[], allPagesLoaded: boolean): ZoneFarmerCounts {
  return {
    verified: countLoadedWhere(rows, (row) => row.kycStatus === 'VERIFIED', allPagesLoaded),
    active: countLoadedWhere(rows, (row) => row.accountStatus === 'ACTIVE', allPagesLoaded),
  };
}

// ---------------------------------------------------------------------------
// Warehouse mapping
// ---------------------------------------------------------------------------

/**
 * The warehouse(s) a zone is mapped to. The zone API names exactly one; the
 * warehouse list adds its code and type. With no list (not loaded, or the
 * caller lacks warehouse.all.view) the mapping still shows, by name, and the
 * code and type fall back to the dash on screen.
 */
export function warehouseMappingsFor(zone: ZoneData | undefined, warehouses: readonly WarehouseDto[] | undefined): ZoneWarehouseMappingData[] {
  if (zone === undefined || zone.warehouseId === null) return [];
  const hit = warehouses?.find((w) => w.id === zone.warehouseId);
  return [
    {
      id: zone.warehouseId,
      code: hit?.code ?? '',
      name: hit?.name ?? zone.warehouses[0] ?? '',
      type: hit?.type === 'MAIN' ? 'Main warehouse' : 'Sub warehouse',
      sinceDate: null,
      status: hit === undefined || hit.isActive ? 'Active' : 'Inactive',
      isMapped: true,
    },
  ];
}

// ---------------------------------------------------------------------------
// Map (schematic: the API has no zone geometry)
// ---------------------------------------------------------------------------

/**
 * The text for each of the schematic map's zone rectangles: the short code of
 * the n-th zone, or null (the dash) when there are fewer zones than rectangles.
 * The rectangles are the design's drawing, not geography.
 */
export function mapSlotLabels(zones: readonly ZoneData[], slots: number): Array<string | null> {
  return Array.from({ length: slots }, (_, i) => zones[i]?.shortCode ?? null);
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

/** One farming-type row of the report. `count` null is the dash (summary not loaded). */
export interface FarmingTypeRow {
  /** Stable key: the type text, or `__not_set__` for a farmer with no type. */
  key: string;
  /** The type as the summary sent it (trimmed, upper-cased free text); null = not set. */
  type: string | null;
  count: number | null;
}

export interface ReportMetrics {
  /** Per-zone rows, then "no zone" last when it can be stated. */
  farmersByZone: Array<{ key: string; name: string | null; count: number | null }>;
  active: number | null;
  inactive: number | null;
  /** BR-313: the summary's verifiedCount, summed over the scoped zones; null while the summary lacks it. */
  verified: number | null;
  /** BR-313: the summary's pendingCount, summed likewise (REJECTED is in neither, so verified + pending can be < the zone total). */
  pending: number | null;
  /** BR-313: the summary's farming types summed over the scoped zones, largest first (top rows only). */
  farmingTypes: FarmingTypeRow[];
  /** BR-313: the scoped zones' farm areas added exactly, as a 2-decimal string; null when no zone records an area. */
  totalFarmAreaAcres: string | null;
  mappedZones: number | null;
  activeZoneCount: number | null;
}

/** The three farming types the design always lists; they keep a row (0 when nobody has them) once the summary is in. */
const KNOWN_FARMING_TYPES = ['ORGANIC', 'NATURAL', 'BIODYNAMIC'] as const;

/** How many farming-type rows the report draws. */
const FARMING_TYPE_ROWS = 6;

const NOT_SET_KEY = '__not_set__';

/**
 * How to show a farming type. `known` is one of the design's three types (the
 * catalogue has its label); otherwise `label` is the free text with only its
 * first letter upper-case ("BIO-DYNAMIC" is known, "PERMACULTURE" is
 * "Permaculture"); `label` null is "not set" (the caller picks the wording).
 */
export function farmingTypeLabel(type: string | null): { known: 'organic' | 'natural' | 'biodynamic' | null; label: string | null } {
  if (type === null || type.trim() === '') return { known: null, label: null };
  const text = type.trim();
  const cased = `${text.charAt(0).toUpperCase()}${text.slice(1).toLowerCase()}`;
  const flat = text.toUpperCase().replace(/[^A-Z]/g, '');
  const known = flat === 'ORGANIC' ? 'organic' : flat === 'NATURAL' ? 'natural' : flat === 'BIODYNAMIC' ? 'biodynamic' : null;
  return { known, label: cased };
}

function hundredths(acres: string): number | null {
  const m = /^(\d+)\.(\d{2})$/.exec(acres);
  return m === null ? null : Number(m[1]) * 100 + Number(m[2]);
}

/**
 * Adds 2-decimal acre strings in whole hundredths (integer arithmetic, so no
 * 0.1 + 0.2 drift) and returns a 2-decimal string. null entries are skipped; null
 * when there is nothing to add.
 */
export function sumAcres(values: ReadonlyArray<string | null | undefined>): string | null {
  let total = 0;
  let any = false;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const h = hundredths(value);
    if (h === null) continue;
    total += h;
    any = true;
  }
  if (!any) return null;
  return `${Math.floor(total / 100)}.${String(total % 100).padStart(2, '0')}`;
}

/**
 * `zoneId` null is "all zones". A single zone has no active / inactive split
 * (the summary's status counts are platform-wide), so those two dash for it.
 * Verified, pending and farming type are the summary's per-zone figures summed
 * over the scoped zones, and dash when the summary has not loaded or an older
 * API lacks them.
 */
export function reportMetrics(zones: readonly ZoneData[] | undefined, summary: FarmerSummaryDto | undefined, zoneId: string | null): ReportMetrics {
  const kpis = zoneKpis(zones, summary, undefined);
  const scoped = zones === undefined ? [] : zones.filter((zone) => zoneId === null || zone.id === zoneId);
  const rows: ReportMetrics['farmersByZone'] = scoped.map((zone) => ({ key: zone.id, name: zone.name, count: zone.farmersCount }));
  if (zoneId === null) rows.push({ key: 'no-zone', name: null, count: kpis.unassignedFarmers });
  const activeZones = zones?.filter((zone) => zone.status === 'Active');

  const byId = summaryZonesById(summary);
  const entries = scoped.map((zone) => byId.get(zone.id));
  /** One value per scoped zone, or null when the summary is not in or any zone lacks it. */
  const perZone = <T>(pick: (e: FarmerSummaryZoneDto) => T | undefined): T[] | null => {
    if (summary === undefined) return null;
    const out: T[] = [];
    for (const entry of entries) {
      const v = entry === undefined ? undefined : pick(entry);
      if (v === undefined) return null;
      out.push(v);
    }
    return out;
  };
  const verifiedList = perZone((e) => e.verifiedCount);
  const pendingList = perZone((e) => e.pendingCount);
  const typeLists = perZone((e) => e.farmingTypes);

  let farmingTypes: FarmingTypeRow[];
  if (typeLists === null) {
    farmingTypes = KNOWN_FARMING_TYPES.map((type) => ({ key: type, type, count: null }));
  } else {
    const totals = new Map<string, number>();
    for (const list of typeLists) {
      for (const item of list as FarmerSummaryFarmingTypeDto[]) {
        const key = item.type === null ? NOT_SET_KEY : item.type;
        totals.set(key, (totals.get(key) ?? 0) + item.count);
      }
    }
    if (totals.size === 0) {
      farmingTypes = KNOWN_FARMING_TYPES.map((type) => ({ key: type, type, count: 0 }));
    } else {
      farmingTypes = [...totals.entries()]
        .map(([key, count]): FarmingTypeRow => ({ key, type: key === NOT_SET_KEY ? null : key, count }))
        // Largest first; ties by name, "not set" last.
        .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || (a.type === null ? 1 : b.type === null ? -1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .slice(0, FARMING_TYPE_ROWS);
    }
  }

  return {
    farmersByZone: rows,
    active: zoneId === null && summary !== undefined ? summary.activeFarmers : null,
    inactive: zoneId === null && summary !== undefined ? summary.totalFarmers - summary.activeFarmers : null,
    verified: verifiedList === null ? null : verifiedList.reduce((a, b) => a + b, 0),
    pending: pendingList === null ? null : pendingList.reduce((a, b) => a + b, 0),
    farmingTypes,
    totalFarmAreaAcres: scoped.length === 0 ? null : sumAcres(scoped.map((zone) => zone.farmAreaAcres)),
    mappedZones: activeZones === undefined ? null : activeZones.filter((zone) => zone.warehouseId !== null).length,
    activeZoneCount: activeZones === undefined ? null : activeZones.length,
  };
}

/** A number or an API-sent string (acres), or the caller's dash. */
export function countText(value: number | string | null, dash: string): string {
  return value === null ? dash : String(value);
}

/** What the Edit Zone form can change: the zone as it was opened, and the form now. */
export interface ZoneEditFields {
  name: string;
  description: string | null;
}

/**
 * The PATCH /admin/zones/{id} body for the Edit Zone form (BR-240): only the
 * name and description the admin actually changed, trimmed, or null when
 * nothing changed so the screen sends no request at all. A cleared description
 * is sent as null (the spec allows it) rather than an empty string. The code,
 * manager, status, taluks and warehouse are not editable on this form, so they
 * are never sent.
 */
export function zoneEditChanges(baseline: ZoneEditFields, form: ZoneEditFields): Pick<UpdateZoneBody, 'name' | 'description'> | null {
  const body: Pick<UpdateZoneBody, 'name' | 'description'> = {};
  const name = form.name.trim();
  if (name !== baseline.name.trim()) body.name = name;
  const description = (form.description ?? '').trim();
  if (description !== (baseline.description ?? '').trim()) body.description = description === '' ? null : description;
  return Object.keys(body).length === 0 ? null : body;
}
