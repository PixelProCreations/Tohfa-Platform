/**
 * Everything Zone Management decides about its data, kept pure so `npm run test:unit` covers it
 * (the components only pass values through).
 *
 * Ported rule for rule from the Super Admin mobile module (origin/Dev:
 * apps/mobile/src/roles/admin/screens/zones/zonesLogic.ts, which is the source of truth): what the
 * API sends is shown as sent, what it does not send is `null` here and the dash on screen, NEVER a
 * guess. The reads:
 *
 *   zone            GET /admin/zones?status=ALL, GET /admin/zones/{id}      zone.view
 *   farmer counts   GET /admin/farmers/summary                             farmer.profile.view_all
 *   farmer list     GET /admin/farmers?zoneId=  (cursor, every page)       farmer.profile.view_all
 *   warehouses      GET /warehouses  (offset, every page)                   warehouse.all.view
 *
 * BR-313 fields (zone district / farm area, the summary's `unassignedFarmers`, per-zone
 * isActive / verifiedCount / pendingCount / farmingTypes, a farmer's village / farmingType /
 * areaAcres) are optional on every DTO here: an API that does not send one maps to null and the
 * dash. This branch's API (BR-313, apps/api admin-farmers) sends `unassignedFarmers`, every zone
 * with isActive / verifiedCount / pendingCount, and the row village / areaAcres; it does NOT yet send
 * `farmingTypes` or the row `farmingType` (they need origin/Dev migration 0214), so only those dash.
 *
 * What NO API sends, so it stays null / the dash: locations (no location resource), the zone
 * boundary, a zone-warehouse "since" date, transfer history and a change-history actor.
 */
import { formatAdminDay } from '../approvals/approvals.logic';

// ─── Permissions (docs/rbac.json) ───────────────────────────────────────────

export const ZONE_VIEW_PERMISSION = 'zone.view';
export const ZONE_MANAGE_PERMISSION = 'zone.manage';
export const FARMER_LIST_PERMISSION = 'farmer.profile.view_all';
export const WAREHOUSE_LIST_PERMISSION = 'warehouse.all.view';

// ─── DTOs (docs/openapi.yaml) ───────────────────────────────────────────────

export type AdminZoneStatusFilter = 'ACTIVE' | 'INACTIVE' | 'ALL';

/** `AdminZoneListItem`. */
export interface AdminZoneListItemDto {
  id: string;
  code: string;
  shortCode: string;
  name: string;
  warehouseId: string | null;
  warehouseName: string | null;
  description: string | null;
  taluks: string[];
  isActive: boolean;
  createdAt: string;
  /** BR-313, optional so an API without it still maps. */
  district?: string | null;
  updatedAt?: string;
  /** A 2-decimal STRING ("3.75"), never a float. */
  farmAreaAcres?: string | null;
}

/** `ZoneManager`. `mobile` is masked by the server (BR-92). */
export interface ZoneManagerDto {
  userId: string;
  fullName: string;
  mobile: string;
}

/** `AdminZoneDetail`. */
export interface AdminZoneDetailDto extends AdminZoneListItemDto {
  manager: ZoneManagerDto | null;
}

/** `AdminZoneUpdateRequest`: send only what changed. */
export interface UpdateZoneBody {
  name?: string;
  warehouseId?: string | null;
  description?: string | null;
  taluks?: string[];
  isActive?: boolean;
}

/** `TransferZoneFarmersRequest`. */
export interface TransferZoneFarmersBody {
  targetZoneId: string;
  farmerIds?: string[];
  reason: string;
}

export interface FarmerSummaryFarmingTypeDto {
  type: string | null;
  count: number;
}

export interface FarmerSummaryZoneDto {
  id: string;
  code: string;
  name: string;
  count: number;
  ratio: number;
  isActive?: boolean;
  verifiedCount?: number;
  pendingCount?: number;
  farmingTypes?: FarmerSummaryFarmingTypeDto[];
}

/** GET /admin/farmers/summary. */
export interface FarmerSummaryDto {
  totalFarmers: number;
  pendingApplications: number;
  activeFarmers: number;
  deactivatedFarmers: number;
  inactiveFarmers: number;
  expiredCertifications: number;
  activeSubscriptions: number;
  approvalInbox: number;
  /** BR-313; absent on this branch's API. */
  unassignedFarmers?: number;
  zones: FarmerSummaryZoneDto[];
}

export type FarmerAccountStatus = 'ACTIVE' | 'DEACTIVATED' | 'DISABLED' | string;
export type FarmerKycStatus = 'VERIFIED' | 'PENDING' | 'REJECTED' | string;

/** `AdminFarmerListItem` (GET /admin/farmers). */
export interface AdminFarmerListItemDto {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  mobile: string;
  accountStatus: FarmerAccountStatus;
  applicationStatus: string;
  kycStatus: FarmerKycStatus;
  zone: { id: string; code: string; name: string } | null;
  overallRating: number | null;
  ratingTier: { code: string; label: string } | null;
  landLocationCount: number;
  isMarketBlocked: boolean;
  createdAt: string;
  /** BR-313, optional. */
  village?: string | null;
  farmingType?: string | null;
  areaAcres?: string | null;
}

export interface FarmerListPage {
  items: AdminFarmerListItemDto[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/** The warehouse fields the zone screens read from GET /warehouses. */
export interface ZoneWarehouseDto {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB' | string;
  isActive: boolean;
}

// ─── View models ────────────────────────────────────────────────────────────

export interface ZoneData {
  id: string;
  code: string;
  shortCode: string;
  name: string;
  district: string | null;
  taluk: string | null;
  taluks: string[];
  /** No source: there is no location resource. */
  locationsCount: null;
  farmersCount: number | null;
  warehousesCount: number;
  farmAreaAcres: string | null;
  verifiedFarmers: number | null;
  pendingFarmers: number | null;
  activeFarmers: number | null;
  status: 'Active' | 'Inactive';
  createdAt: string;
  createdDate: string | null;
  updatedAt: string | null;
  manager: string | null;
  managerLoaded: boolean;
  description: string | null;
  contact: string | null;
  /** No source: no zone polygon in the API. */
  boundaryPoints: null;
  warehouseId: string | null;
  warehouses: string[];
}

/** The farmer row the zone screens use: an allow-list of the admin farmer list item. */
export interface FarmerRowView {
  id: string;
  farmerCode: string;
  name: string;
  mobile: string;
  zoneId: string | null;
  zoneName: string | null;
  accountStatus: FarmerAccountStatus;
  kycStatus: FarmerKycStatus;
  farmingType: string | null;
  village: string | null;
  areaAcres: string | null;
}

export type Verification = 'Verified' | 'Pending' | 'Rejected';

export interface ZoneFarmerData {
  id: string;
  name: string;
  code: string;
  location: string | null;
  zoneId: string;
  phone: string;
  farmingType: string | null;
  acres: string | null;
  status: 'Active' | 'Inactive';
  verification: Verification;
}

export interface UnassignedFarmerData {
  id: string;
  name: string;
  code: string;
  registeredLocation: string | null;
  verification: Verification;
}

export interface BulkFarmerItem {
  id: string;
  name: string;
  code: string;
  /** No source: the farmer list carries no district. */
  district: null;
  registeredLocation: string | null;
  verification: Verification;
  assignedZoneName?: string;
  disabled?: boolean;
}

/** A town / village / locality. The API has no such resource; the type survives for the drawn views. */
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
}

/** No location resource exists in the API: every zone has none, and none can be added. */
export const NO_LOCATIONS: readonly LocationData[] = [];

export interface ZoneWarehouseMappingData {
  id: string;
  code: string;
  name: string;
  type: 'Main warehouse' | 'Sub warehouse';
  sinceDate: null;
  status: 'Active' | 'Inactive';
  isMapped: boolean;
}

/** The placeholder held while nothing is selected. Not a zone: every figure is null. */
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

// ─── Generic read state (mobile queryViewState, countLoadedWhere) ───────────

export type QueryViewState = 'loading' | 'error' | 'empty' | 'ready';

/** Items already on screen win: a failed or in-flight refresh must not blank a list the admin is reading. */
export function queryViewState(input: { isLoading: boolean; error: unknown; itemCount: number }): QueryViewState {
  if (input.itemCount > 0) return 'ready';
  if (input.isLoading) return 'loading';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'empty';
}

/** A count over a paged list is honest only once every page is in; null before that. */
export function countLoadedWhere<T>(items: readonly T[], predicate: (item: T) => boolean, allPagesLoaded: boolean): number | null {
  if (!allPagesLoaded) return null;
  let count = 0;
  for (const item of items) if (predicate(item)) count += 1;
  return count;
}

/** A number or an API-sent string (acres), or the caller's dash. */
export function countText(value: number | string | null, dash: string): string {
  return value === null ? dash : String(value);
}

// ─── Zones ──────────────────────────────────────────────────────────────────

/** "Ooty Zone (OOT)". */
export function zoneLabel(zone: Pick<ZoneData, 'name' | 'shortCode'>): string {
  return `${zone.name} (${zone.shortCode})`;
}

export function summaryZonesById(summary: FarmerSummaryDto | undefined): Map<string, FarmerSummaryZoneDto> {
  const out = new Map<string, FarmerSummaryZoneDto>();
  if (summary === undefined) return out;
  for (const zone of summary.zones) out.set(zone.id, zone);
  return out;
}

export interface ToZoneViewOptions {
  farmersCount: number | null;
  detail?: AdminZoneDetailDto | undefined;
  summaryZone?: FarmerSummaryZoneDto | undefined;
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

/** Every zone the API sent, in the server's order, with its summary count. */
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

/** Newest first (createdAt), `count` of them. */
export function recentZones(zones: readonly ZoneData[], count: number): ZoneData[] {
  return [...zones].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, count);
}

/** Zone List: search on name, code or short code; status All / Active / Inactive (mobile filteredZones). */
export function filterZones(zones: readonly ZoneData[], query: string, status: 'All' | 'Active' | 'Inactive'): ZoneData[] {
  const q = query.toLowerCase();
  return zones.filter((z) => {
    const matches = z.name.toLowerCase().includes(q) || z.code.toLowerCase().includes(q) || z.shortCode.toLowerCase().includes(q);
    return matches && (status === 'All' || z.status === status);
  });
}

/** Add Zone "Suggest from the name": the initials, upper-cased, at most four; null for an empty name. */
export function suggestZoneCode(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === '') return null;
  const code = trimmed
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase())
    .join('')
    .slice(0, 4);
  return code === '' ? 'ZON' : code;
}

// ─── Dashboard ──────────────────────────────────────────────────────────────

export interface ZoneKpis {
  totalZones: number | null;
  activeZones: number | null;
  inactiveZones: number | null;
  totalLocations: null;
  registeredFarmers: number | null;
  assignedFarmers: number | null;
  unassignedFarmers: number | null;
  mainWarehouses: number | null;
  subWarehouses: number | null;
}

/**
 * Assigned is the sum of the summary's zone counts and unassigned the server's own
 * `unassignedFarmers`, and only when the server sends `unassignedFarmers` (BR-313): otherwise both
 * dash, never "registered - assigned".
 */
export function zoneKpis(
  zones: readonly ZoneData[] | undefined,
  summary: FarmerSummaryDto | undefined,
  warehouses: readonly ZoneWarehouseDto[] | undefined,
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
  count: number | null;
  ratio: number | null;
}

export function farmerDistribution(zones: readonly ZoneData[], summary: FarmerSummaryDto | undefined): DistributionRow[] {
  const byId = new Map<string, { count: number; ratio: number }>();
  for (const zone of summary?.zones ?? []) byId.set(zone.id, { count: zone.count, ratio: zone.ratio });
  return zones.map((zone) => {
    const hit = byId.get(zone.id);
    return { id: zone.id, name: zone.name, count: hit?.count ?? null, ratio: hit?.ratio ?? null };
  });
}

/** A bar width: a 0-1 ratio as "NN%", an unknown one as an empty bar. */
export function percentWidth(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '0%';
  return `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
}

export function shareOfMax(count: number | null, max: number): string {
  if (count === null || max <= 0) return '0%';
  return percentWidth(count / max);
}

export interface WarehouseDistributionRow {
  id: string;
  name: string;
  warehouse: string | null;
}

export function warehouseDistribution(zones: readonly ZoneData[]): WarehouseDistributionRow[] {
  return zones.map((zone) => ({ id: zone.id, name: zone.name, warehouse: zone.warehouses[0] ?? null }));
}

export interface AttentionItem {
  key: string;
  kind: 'inactive' | 'noWarehouse';
  zoneId: string;
  zoneName: string;
}

/** What the data can flag: an inactive zone, and an active zone with no warehouse. */
export function attentionItems(zones: readonly ZoneData[]): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const zone of zones) {
    if (zone.status === 'Inactive') out.push({ key: `inactive-${zone.id}`, kind: 'inactive', zoneId: zone.id, zoneName: zone.name });
    else if (zone.warehouseId === null) out.push({ key: `nowh-${zone.id}`, kind: 'noWarehouse', zoneId: zone.id, zoneName: zone.name });
  }
  return out;
}

// ─── Farmers ────────────────────────────────────────────────────────────────

/** Allow-list mapper: only named fields are copied, so a field the server adds never reaches a screen. */
export function toFarmerRow(dto: AdminFarmerListItemDto): FarmerRowView {
  return {
    id: dto.id,
    farmerCode: dto.tohfaFarmerId,
    name: dto.fullName,
    mobile: dto.mobile,
    zoneId: dto.zone?.id ?? null,
    zoneName: dto.zone?.name ?? null,
    accountStatus: dto.accountStatus,
    kycStatus: dto.kycStatus,
    farmingType: dto.farmingType ?? null,
    village: dto.village ?? null,
    areaAcres: dto.areaAcres ?? null,
  };
}

function verification(status: FarmerKycStatus): Verification {
  if (status === 'VERIFIED') return 'Verified';
  if (status === 'REJECTED') return 'Rejected';
  return 'Pending';
}

export function toZoneFarmerView(row: FarmerRowView): ZoneFarmerData {
  return {
    id: row.id,
    name: row.name,
    code: row.farmerCode,
    location: row.village,
    zoneId: row.zoneId ?? '',
    phone: row.mobile,
    farmingType: row.farmingType,
    acres: row.areaAcres,
    status: row.accountStatus === 'ACTIVE' ? 'Active' : 'Inactive',
    verification: verification(row.kycStatus),
  };
}

/** Zone Farmer List search: name, code or phone (mobile renderFarmerListContent). */
export function filterZoneFarmers(farmers: readonly ZoneFarmerData[], query: string): ZoneFarmerData[] {
  const q = query.trim().toLowerCase();
  return farmers.filter((f) => !q || f.name.toLowerCase().includes(q) || f.code.toLowerCase().includes(q) || f.phone.includes(q));
}

/** A farmer with no zone, for the Assign Farmers wizard. */
export function unassignedFarmers(rows: readonly FarmerRowView[]): UnassignedFarmerData[] {
  return rows
    .filter((row) => row.zoneId === null && row.accountStatus !== 'DISABLED')
    .map((row) => ({ id: row.id, name: row.name, code: row.farmerCode, registeredLocation: row.village, verification: verification(row.kycStatus) }));
}

/** Assign step 3 search: name or code. */
export function filterUnassigned(farmers: readonly UnassignedFarmerData[], query: string): UnassignedFarmerData[] {
  const q = query.trim().toLowerCase();
  return farmers.filter((f) => !q || f.name.toLowerCase().includes(q) || f.code.toLowerCase().includes(q));
}

/** Farmers already in a zone (or disabled), greyed in the Bulk Assignment list. */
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
      registeredLocation: row.village,
      verification: verification(row.kycStatus),
      ...(zoneName === undefined ? {} : { assignedZoneName: zoneName }),
      ...(disabled ? { disabled: true } : {}),
    });
  }
  return out;
}

/** The Bulk Assignment catalogue: the eligible (unassigned) first, then the existing ones. */
export function bulkCatalog(unassigned: readonly UnassignedFarmerData[], existing: readonly BulkFarmerItem[]): BulkFarmerItem[] {
  return [...unassigned.map((f): BulkFarmerItem => ({ ...f, district: null })), ...existing];
}

export interface BulkFilters {
  query: string;
  district: 'All' | 'Nilgiris';
  location: string;
  verification: 'All' | 'Verified' | 'Pending';
}

/** Mobile's bulk filter: the district is unknown for every farmer, so a chosen district matches none. */
export function filterBulkFarmers(farmers: readonly BulkFarmerItem[], filters: BulkFilters): BulkFarmerItem[] {
  const q = filters.query.trim().toLowerCase();
  return farmers.filter((f) => {
    if (q && !f.name.toLowerCase().includes(q) && !f.code.toLowerCase().includes(q)) return false;
    if (filters.district !== 'All' && f.district === null) return false;
    if (filters.location !== 'All' && f.registeredLocation !== filters.location) return false;
    if (filters.verification !== 'All' && f.verification !== filters.verification) return false;
    return true;
  });
}

/** "All" then the villages that exist, sorted. */
export function regLocationOptions(farmers: readonly BulkFarmerItem[]): string[] {
  return ['All', ...[...new Set(farmers.map((f) => f.registeredLocation).filter((v): v is string => v !== null))].sort()];
}

export function isEligible(f: BulkFarmerItem): boolean {
  return !f.assignedZoneName && !f.disabled;
}

export function bulkSelection(farmers: readonly BulkFarmerItem[], selectedIds: readonly string[]): { eligible: BulkFarmerItem[]; skipped: BulkFarmerItem[] } {
  const selected = farmers.filter((f) => selectedIds.includes(f.id));
  return { eligible: selected.filter(isEligible), skipped: selected.filter((f) => !isEligible(f)) };
}

export interface ZoneFarmerCounts {
  verified: number | null;
  active: number | null;
}

export function zoneFarmerCounts(rows: readonly FarmerRowView[], allPagesLoaded: boolean): ZoneFarmerCounts {
  return {
    verified: countLoadedWhere(rows, (row) => row.kycStatus === 'VERIFIED', allPagesLoaded),
    active: countLoadedWhere(rows, (row) => row.accountStatus === 'ACTIVE', allPagesLoaded),
  };
}

// ─── Warehouse mapping ──────────────────────────────────────────────────────

/** The zone's one mapped warehouse; the warehouse list adds code and type when it is available. */
export function warehouseMappingsFor(zone: ZoneData | undefined, warehouses: readonly ZoneWarehouseDto[] | undefined): ZoneWarehouseMappingData[] {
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

// ─── Map (schematic: the API has no zone geometry) ──────────────────────────

export function mapSlotLabels(zones: readonly ZoneData[], slots: number): Array<string | null> {
  return Array.from({ length: slots }, (_, i) => zones[i]?.shortCode ?? null);
}

// ─── Reports ────────────────────────────────────────────────────────────────

export interface FarmingTypeRow {
  key: string;
  type: string | null;
  count: number | null;
}

export interface ReportMetrics {
  farmersByZone: Array<{ key: string; name: string | null; count: number | null }>;
  active: number | null;
  inactive: number | null;
  verified: number | null;
  pending: number | null;
  farmingTypes: FarmingTypeRow[];
  totalFarmAreaAcres: string | null;
  mappedZones: number | null;
  activeZoneCount: number | null;
}

const KNOWN_FARMING_TYPES = ['ORGANIC', 'NATURAL', 'BIODYNAMIC'] as const;
const FARMING_TYPE_ROWS = 6;
const NOT_SET_KEY = '__not_set__';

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

/** Adds 2-decimal acre strings in whole hundredths (no float drift); null when there is nothing to add. */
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

/** `zoneId` null is "all zones". A single zone has no active / inactive split (those are platform-wide). */
export function reportMetrics(zones: readonly ZoneData[] | undefined, summary: FarmerSummaryDto | undefined, zoneId: string | null): ReportMetrics {
  const kpis = zoneKpis(zones, summary, undefined);
  const scoped = zones === undefined ? [] : zones.filter((zone) => zoneId === null || zone.id === zoneId);
  const rows: ReportMetrics['farmersByZone'] = scoped.map((zone) => ({ key: zone.id, name: zone.name, count: zone.farmersCount }));
  if (zoneId === null) rows.push({ key: 'no-zone', name: null, count: kpis.unassignedFarmers });
  const activeZones = zones?.filter((zone) => zone.status === 'Active');

  const byId = summaryZonesById(summary);
  const entries = scoped.map((zone) => byId.get(zone.id));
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
      for (const item of list) {
        const key = item.type === null ? NOT_SET_KEY : item.type;
        totals.set(key, (totals.get(key) ?? 0) + item.count);
      }
    }
    if (totals.size === 0) {
      farmingTypes = KNOWN_FARMING_TYPES.map((type) => ({ key: type, type, count: 0 }));
    } else {
      farmingTypes = [...totals.entries()]
        .map(([key, count]): FarmingTypeRow => ({ key, type: key === NOT_SET_KEY ? null : key, count }))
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

// ─── Writes ─────────────────────────────────────────────────────────────────

export interface ZoneEditFields {
  name: string;
  description: string | null;
}

/**
 * The PATCH /admin/zones/{id} body for Edit Zone (BR-240): only the name and description the admin
 * changed, trimmed; null when nothing changed so no request is sent. A cleared description is null.
 */
export function zoneEditChanges(baseline: ZoneEditFields, form: ZoneEditFields): Pick<UpdateZoneBody, 'name' | 'description'> | null {
  const body: Pick<UpdateZoneBody, 'name' | 'description'> = {};
  const name = form.name.trim();
  if (name !== baseline.name.trim()) body.name = name;
  const description = (form.description ?? '').trim();
  if (description !== (baseline.description ?? '').trim()) body.description = description === '' ? null : description;
  return Object.keys(body).length === 0 ? null : body;
}

/** Mobile's "At least 5 characters." on the transfer reason (the server's own floor is 3). */
export const TRANSFER_REASON_MIN = 5;

/** The zones a farmer may be moved to: active, and not the zone the farmer is in (the server refuses both). */
export function transferTargets(zones: readonly ZoneData[], sourceZoneId: string | null | undefined): ZoneData[] {
  return zones.filter((z) => z.status === 'Active' && z.id !== sourceZoneId);
}

/**
 * POST /admin/zones/{farmer.zoneId}/transfer-farmers for the one farmer (BR-240), or null when the
 * request must not be sent: no farmer, no target, the same zone, or a reason under the minimum.
 */
export function transferBody(farmer: ZoneFarmerData | null, targetZoneId: string, reason: string): TransferZoneFarmersBody | null {
  const trimmed = reason.trim();
  if (farmer === null || farmer.zoneId === '' || targetZoneId === '' || targetZoneId === farmer.zoneId) return null;
  if (trimmed.length < TRANSFER_REASON_MIN) return null;
  return { targetZoneId, farmerIds: [farmer.id], reason: trimmed };
}

// ─── Views and Back (mobile ZoneScreenView, handleHeaderBack) ───────────────

export const ZONE_VIEWS = [
  'dashboard',
  'list',
  'details',
  'add_zone',
  'edit_zone',
  'location_management',
  'add_location',
  'zone_map',
  'farmer_list',
  'assign_farmers',
  'bulk_assign',
  'assigned_farmers',
  'farmer_transfer',
  'warehouse_mapping',
  'zone_reports',
  'zone_status_deactivation',
] as const;

export type ZoneView = (typeof ZONE_VIEWS)[number];

export type DetailsTab = 'Overview' | 'Locations' | 'Farmers' | 'Warehouses';
export const DETAILS_TABS: readonly DetailsTab[] = ['Overview', 'Locations', 'Farmers', 'Warehouses'];

export function parseZoneView(value: unknown): ZoneView {
  return typeof value === 'string' && (ZONE_VIEWS as readonly string[]).includes(value) ? (value as ZoneView) : 'dashboard';
}

export function parseDetailsTab(value: unknown): DetailsTab {
  return typeof value === 'string' && (DETAILS_TABS as readonly string[]).includes(value) ? (value as DetailsTab) : 'Overview';
}

/**
 * Where the in-page Back arrow goes from `view` (mobile handleHeaderBack). `from` is the view a
 * screen was opened from, for the three screens mobile returns to their opener (Add Location,
 * Assign Farmers, Zone Status). null on the dashboard: Back leaves the module.
 */
export function zoneBackTarget(view: ZoneView, from: ZoneView | null): ZoneView | null {
  switch (view) {
    case 'dashboard':
      return null;
    case 'add_location':
      return from === 'edit_zone' ? 'edit_zone' : 'location_management';
    case 'location_management':
    case 'edit_zone':
    case 'zone_map':
    case 'farmer_list':
    case 'warehouse_mapping':
      return 'details';
    case 'assign_farmers':
      return from ?? 'dashboard';
    case 'bulk_assign':
      return 'assign_farmers';
    case 'assigned_farmers':
    case 'zone_reports':
      return 'dashboard';
    case 'farmer_transfer':
      return 'farmer_list';
    case 'zone_status_deactivation':
      return from ?? 'dashboard';
    case 'add_zone':
    case 'details':
      return 'list';
    case 'list':
      return 'dashboard';
  }
}

/** The header title of each view. */
export const VIEW_TITLE_KEYS = {
  dashboard: 'zones.ui.title.dashboard',
  list: 'zones.ui.title.list',
  details: 'zones.ui.title.details',
  add_zone: 'zones.ui.title.addZone',
  edit_zone: 'zones.ui.title.editZone',
  location_management: 'zones.ui.title.locationManagement',
  add_location: 'zones.ui.title.addLocation',
  zone_map: 'zones.ui.title.zoneMap',
  farmer_list: 'zones.ui.title.farmerList',
  assign_farmers: 'zones.ui.title.assignFarmers',
  bulk_assign: 'zones.ui.title.bulkAssign',
  assigned_farmers: 'zones.ui.title.assignedFarmers',
  farmer_transfer: 'zones.ui.title.farmerTransfer',
  warehouse_mapping: 'zones.ui.title.warehouseMapping',
  zone_reports: 'zones.ui.title.zoneReports',
  zone_status_deactivation: 'zones.ui.title.zoneStatus',
} as const satisfies Record<ZoneView, string>;

/** Enum values the screens keep in state, shown through the catalogue (mobile VALUE_LABEL_KEYS). */
export const VALUE_LABEL_KEYS = {
  All: 'zones.value.all',
  Active: 'zones.value.active',
  Inactive: 'zones.value.inactive',
  Verified: 'zones.value.verified',
  Pending: 'zones.value.pending',
  Rejected: 'zones.value.rejected',
  Overview: 'zones.value.overview',
  Locations: 'zones.value.locations',
  Farmers: 'zones.value.farmers',
  Warehouses: 'zones.value.warehouses',
  Town: 'zones.value.town',
  Village: 'zones.value.village',
  Locality: 'zones.value.locality',
  View: 'zones.value.view',
  'Add pin': 'zones.value.addPin',
  Select: 'zones.value.select',
  'Draw boundary': 'zones.value.drawBoundary',
  'Edit boundary': 'zones.value.editBoundary',
  Organic: 'zones.value.organic',
  Natural: 'zones.value.natural',
  Biodynamic: 'zones.value.biodynamic',
  Nilgiris: 'zones.value.nilgiris',
  'Assign Farmers': 'zones.value.assignFarmers',
  'Bulk Farmer Assignment': 'zones.value.bulkFarmerAssignment',
} as const;
