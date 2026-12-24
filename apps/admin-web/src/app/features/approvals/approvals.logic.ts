/**
 * Pure logic behind the Approvals Inbox (SA-M2-S04). No Angular imports, so it is unit-tested
 * directly (test/approvals.logic.test.ts, `pnpm test:unit`).
 *
 * Mirrors the Super Admin mobile screen, which is the source of truth for this module
 * (Dev: apps/mobile/src/roles/admin/screens/dashboard/ApprovalsInboxScreen.tsx and its helpers
 * saOverviewFormat.ts, money/quantity.ts, utils/datetime.ts, i18n/saApprovals.en.json).
 * Labels, titles, meta lines, ordering and the per-source gating are copied from there.
 *
 * WHY each kind is gated by TWO codes (the route's read code AND the code that decides the row):
 * a caller who could not act on a row should not see it. This is UI convenience only; the API
 * re-checks every read with `requirePermission`.
 *
 * WHY sources fail independently: one kind's read failing must not hide the rows the other kinds
 * returned. A failed or not-permitted kind contributes no rows; any failure raises `hasError`.
 *
 * Money never passes through a float (root CLAUDE.md 2.2): the transfer value goes Money string →
 * integer paise → `format`. Quantities are parsed as text into integer grams.
 */
import { catchError, forkJoin, map, of, switchMap, type Observable } from 'rxjs';
import { format, fromPaise, isMoney, parseMoney, toPaise } from '@tohfa/shared-types';

export type ApprovalType = 'transfer' | 'promotion' | 'stock' | 'farmer_application' | 'listing';
export type ApprovalTone = 'warning' | 'info' | 'danger' | 'success';

/** Mirrors mobile's `ApprovalItem` (minus the 'payout' kind, which has no list API). */
export interface ApprovalItem {
  id: string;
  type: ApprovalType;
  category: string;
  statusText: string;
  statusTone?: ApprovalTone;
  title: string;
  meta: string;
}

/** What a figure shows when the API has no value for it (mobile ADMIN_NO_VALUE). */
export const NO_VALUE = '—';

export const TYPE_LABEL: Record<ApprovalType, string> = {
  transfer: 'Inter-Warehouse Transfer',
  promotion: 'Warehouse Admin Promotion',
  stock: 'Stock Adjustment',
  farmer_application: 'Farmer Application',
  listing: 'Produce Listing',
};

/** API page-size limits (openapi `pageSize`/`limit` maximum 100), the same values mobile sends. */
export const PAGE_SIZE = 100;
export const TRANSFER_LIST_MAX_PAGE_SIZE = 100;
export const WAREHOUSE_LIST_MAX_PAGE_SIZE = 100;

// ─── API shapes (docs/openapi.yaml), only the fields the inbox reads ─────────

/** `WarehouseTransferSummary`. */
export interface TransferSummaryDto {
  id: string;
  transferNumber: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  totalValue: string;
  createdAt: string;
}

/** `PromotionRequest`. */
export interface PromotionRequestDto {
  id: string;
  toRole: string;
  createdAt: string;
}

/** `StockAdjustment`. */
export interface StockAdjustmentDto {
  id: string;
  batchCode: string;
  warehouseId: string;
  qtyDeltaKg: string;
  createdAt: string;
}

/** `FarmerApplicationSummary`. `createdAt` is not declared in the spec; mobile falls back to it. */
export interface FarmerApplicationDto {
  id: string;
  fullName: string | null;
  submittedAt: string | null;
  createdAt?: string | null;
}

/** `AdminListing` (Listing + farmer fields). */
export interface AdminListingDto {
  id: string;
  cropName?: string | null;
  grade: string;
  farmerName?: string | null;
  createdAt: string;
  routedAway?: boolean;
}

/** `Warehouse`. */
export interface WarehouseDto {
  id: string;
  name: string;
}

export interface OffsetPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

// ─── Formatting ─────────────────────────────────────────────────────────────

const HOUR_MS = 60 * 60 * 1000;
const HOURS_PER_DAY = 24;
/** India has had one offset (+05:30) with no daylight saving since 1945; see mobile utils/datetime.ts. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "Waiting 3 days": hours below a day, whole days after; the dash for an unreadable instant. */
export function waitingText(createdAt: string | null | undefined, now: Date): string {
  const at = typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
  if (!Number.isFinite(at)) return NO_VALUE;
  const hours = Math.floor(Math.max(0, now.getTime() - at) / HOUR_MS);
  if (hours < 1) return 'under 1 hour';
  if (hours < HOURS_PER_DAY) return hours === 1 ? '1 hour' : `${hours} hours`;
  const days = Math.floor(hours / HOURS_PER_DAY);
  return days === 1 ? '1 day' : `${days} days`;
}

/** "25 Sep 2026" in IST, or '' when `iso` is not a date (mobile formatAdminDay). */
export function formatAdminDay(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + IST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "₹18,000" from an API Money string; the dash for anything that is not one (mobile moneyText). */
export function moneyText(value: unknown): string {
  if (typeof value !== 'string' || !isMoney(value)) return NO_VALUE;
  try {
    return format(fromPaise(toPaise(parseMoney(value)))).replace(/\.00$/, '');
  } catch {
    return NO_VALUE;
  }
}

const KG_RE = /^(-?)(\d{1,9})(?:\.(\d{1,3}))?$/;

/** "12.345" -> 12345 grams, parsed as text; null for anything that is not a Quantity. */
export function parseKgToGrams(input: string): number | null {
  const match = KG_RE.exec(input.trim().replace(/,/g, ''));
  if (match === null) return null;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const grams = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  if (!Number.isSafeInteger(grams)) return null;
  return sign === '-' && grams !== 0 ? -grams : grams;
}

function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`;
}

/** 1250000 -> "1,250 kg", -42000 -> "-42 kg" (Indian grouping, trailing zeros dropped). */
export function formatKg(grams: number): string {
  const abs = Math.abs(grams);
  const kg = String(Math.floor(abs / 1000));
  const fraction = String(abs % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${grams < 0 ? '-' : ''}${groupIndian(kg)}${fraction ? `.${fraction}` : ''} kg`;
}

function signedKg(qty: string): string {
  const grams = parseKgToGrams(qty);
  return grams === null ? NO_VALUE : `${grams > 0 ? '+' : ''}${formatKg(grams)}`;
}

function gradeText(grade: string): string {
  const digits = grade.replace(/\D/g, '');
  return digits === '' ? NO_VALUE : `Grade ${digits}`;
}

function titleCaseRole(role: string): string {
  return role
    .toLowerCase()
    .split('_')
    .map((w) => (w.length > 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function requestedMeta(createdAt: string, now: Date): string {
  // The API sends the requester as an id only, so the name is the dash (as on mobile).
  return `Requested by ${NO_VALUE} · Waiting ${waitingText(createdAt, now)}`;
}

function submittedMeta(at: string | null | undefined, now: Date): string {
  const day = typeof at === 'string' ? formatAdminDay(at) : '';
  return `Submitted ${day === '' ? NO_VALUE : day} · Waiting ${waitingText(at, now)}`;
}

// ─── Row mappers ────────────────────────────────────────────────────────────

export function transferItem(dto: TransferSummaryDto, names: ReadonlyMap<string, string>, now: Date): ApprovalItem {
  const from = names.get(dto.fromWarehouseId) ?? NO_VALUE;
  const to = names.get(dto.toWarehouseId) ?? NO_VALUE;
  return {
    id: dto.id,
    type: 'transfer',
    category: TYPE_LABEL.transfer,
    statusText: 'High value',
    statusTone: 'info',
    title: `${dto.transferNumber} · ${from} → ${to} · ${moneyText(dto.totalValue)}`,
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function promotionItem(dto: PromotionRequestDto, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'promotion',
    category: TYPE_LABEL.promotion,
    statusText: 'Pending',
    statusTone: 'warning',
    // The request carries ids only, so the person's name is the dash.
    title: `${NO_VALUE} → ${titleCaseRole(dto.toRole)}`,
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function adjustmentItem(dto: StockAdjustmentDto, names: ReadonlyMap<string, string>, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'stock',
    category: TYPE_LABEL.stock,
    statusText: 'Pending',
    statusTone: 'warning',
    title: `${dto.batchCode} · ${signedKg(dto.qtyDeltaKg)} (${names.get(dto.warehouseId) ?? NO_VALUE})`,
    meta: requestedMeta(dto.createdAt, now),
  };
}

export function applicationItem(dto: FarmerApplicationDto, now: Date): ApprovalItem {
  return {
    id: dto.id,
    type: 'farmer_application',
    category: TYPE_LABEL.farmer_application,
    statusText: 'Pending Review',
    statusTone: 'warning',
    title: dto.fullName ?? NO_VALUE,
    meta: submittedMeta(dto.submittedAt ?? dto.createdAt, now),
  };
}

export function listingItem(dto: AdminListingDto, now: Date): ApprovalItem {
  const routed = dto.routedAway === true;
  return {
    id: dto.id,
    type: 'listing',
    category: TYPE_LABEL.listing,
    statusText: routed ? 'Routed — own listing' : 'Pending Review',
    statusTone: 'warning',
    title: `${dto.cropName ?? NO_VALUE} ${gradeText(dto.grade)} · ${dto.farmerName ?? NO_VALUE}`,
    meta: routed
      ? `Auto-routed away from the Farmer Admin who owns it · Waiting ${waitingText(dto.createdAt, now)}`
      : submittedMeta(dto.createdAt, now),
  };
}

/** Same rule as mobile `matchesSearch`: substring over title, category and meta. */
export function matchesSearch(item: ApprovalItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [item.title, item.category, item.meta].some((s) => s.toLowerCase().includes(q));
}

// ─── Permission gating and the fan-out ──────────────────────────────────────

export interface InboxPlan {
  transfersOn: boolean;
  promotionsOn: boolean;
  stockOn: boolean;
  applicationsOn: boolean;
  listingsOn: boolean;
  namesOn: boolean;
}

/** Which reads run, exactly as mobile `useInboxData` decides it. */
export function inboxPlan(can: (code: string) => boolean): InboxPlan {
  const transfersOn = can('transfer.inter_warehouse.view') && can('transfer.high_value.approve');
  const promotionsOn = can('admin.promotion.view') && can('admin.promotion.approve');
  const stockOn = can('inventory.stock_adjustment.create') && can('inventory.stock_adjustment.approve');
  const applicationsOn = can('farmer.application.list_pending') && can('farmer.application.approve');
  const listingsOn = can('listing.queue.view_pending') && can('listing.approve');
  const namesOn = can('warehouse.all.view') && (transfersOn || stockOn);
  return { transfersOn, promotionsOn, stockOn, applicationsOn, listingsOn, namesOn };
}

/** The six reads, each returning the API's response. The service binds them to HttpClient. */
export interface InboxSources {
  transfers(): Observable<OffsetPage<TransferSummaryDto>>;
  promotions(): Observable<CursorPage<PromotionRequestDto>>;
  adjustments(): Observable<OffsetPage<StockAdjustmentDto>>;
  applications(): Observable<CursorPage<FarmerApplicationDto>>;
  listings(): Observable<CursorPage<AdminListingDto>>;
  warehouses(): Observable<WarehouseDto[]>;
}

export interface InboxResult {
  items: ApprovalItem[];
  /** True when any permitted kind failed to load (mobile `hasError`). */
  hasError: boolean;
}

type Outcome<T> = { ok: true; items: T[] } | { ok: false };

function settle<T>(on: boolean, read: () => Observable<{ items: T[] } | T[]>): Observable<Outcome<T>> {
  if (!on) return of({ ok: true, items: [] });
  return read().pipe(
    map((res): Outcome<T> => ({ ok: true, items: Array.isArray(res) ? res : (res.items ?? []) })),
    catchError(() => of<Outcome<T>>({ ok: false })),
  );
}

/**
 * Runs every permitted read in parallel and merges the rows in mobile's order
 * (transfers → promotions → stock → applications → listings). A failed read contributes no rows
 * and sets `hasError`; the warehouse-name lookup failing only leaves names as the dash, as on mobile.
 */
export function loadInbox(
  can: (code: string) => boolean,
  sources: InboxSources,
  now: () => Date = () => new Date(),
): Observable<InboxResult> {
  const plan = inboxPlan(can);
  return forkJoin({
    transfers: settle(plan.transfersOn, () => sources.transfers()),
    promotions: settle(plan.promotionsOn, () => sources.promotions()),
    adjustments: settle(plan.stockOn, () => sources.adjustments()),
    applications: settle(plan.applicationsOn, () => sources.applications()),
    listings: settle(plan.listingsOn, () => sources.listings()),
    warehouses: settle(plan.namesOn, () => sources.warehouses()),
  }).pipe(
    map((r) => {
      const at = now();
      const names = new Map<string, string>(r.warehouses.ok ? r.warehouses.items.map((w) => [w.id, w.name]) : []);
      const rows = <T>(o: Outcome<T>): T[] => (o.ok ? o.items : []);
      const items: ApprovalItem[] = [
        ...rows(r.transfers).map((d) => transferItem(d, names, at)),
        ...rows(r.promotions).map((d) => promotionItem(d, at)),
        ...rows(r.adjustments).map((d) => adjustmentItem(d, names, at)),
        ...rows(r.applications).map((d) => applicationItem(d, at)),
        ...rows(r.listings).map((d) => listingItem(d, at)),
      ];
      const hasError = [r.transfers, r.promotions, r.adjustments, r.applications, r.listings].some((o) => !o.ok);
      return { items, hasError };
    }),
  );
}

/**
 * Every warehouse, following `total` page by page (normally one request), as mobile
 * `listAllWarehouses` does so a fifth warehouse cannot silently drop out.
 */
export function listAllWarehouses(
  fetchPage: (page: number) => Observable<OffsetPage<WarehouseDto>>,
  page = 1,
  acc: readonly WarehouseDto[] = [],
): Observable<WarehouseDto[]> {
  return fetchPage(page).pipe(
    switchMap((res) => {
      const all = [...acc, ...res.items];
      return res.items.length === 0 || all.length >= res.total ? of(all) : listAllWarehouses(fetchPage, page + 1, all);
    }),
  );
}
