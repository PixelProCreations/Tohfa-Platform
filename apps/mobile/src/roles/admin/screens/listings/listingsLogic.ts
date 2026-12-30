/**
 * Pure decisions behind the listing approval queue (no react-native import,
 * so plain-Node vitest covers them: tests/listings_admin_logic.test.ts).
 *
 * Access is by rbac.json code only (root CLAUDE.md 2.1); a missing `can`
 * denies everything. Money is Money from integer paise (root CLAUDE.md 2.2):
 * a typed price goes through parseRupeesToPaise -> fromPaise, never a float.
 */
import { fromPaise, toPaise, type Money } from '@tohfa/shared-types';
import {
  COUNTER_MESSAGE_MAX,
  REJECT_REASON_MAX,
  REJECT_REASON_MIN,
  type AdminListingDto,
  type ApproveListingBody,
  type CounterOfferBody,
  type ListingGrade,
  type ListingOfferView,
  type ListingQueueRow,
  type ListingQueueStatus,
  type RejectListingBody,
  type RejectReasonCode,
} from '../../api/listings';
import { formatPaise, parseRupeesToPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import { hasKey, t, type TranslationKey } from '../../i18n';
import { formatAdminDate } from '../../utils/datetime';

export const LISTING_CODES = {
  view: 'listing.queue.view_pending',
  approve: 'listing.approve',
  reject: 'listing.reject',
  counter: 'listing.counter_offer.send',
} as const;

export interface ListingAccess {
  view: boolean;
  approve: boolean;
  reject: boolean;
  counter: boolean;
}

export function listingAccess(can: Can | undefined): ListingAccess {
  const has = (code: string) => typeof can === 'function' && can(code);
  return {
    view: has(LISTING_CODES.view),
    approve: has(LISTING_CODES.approve),
    reject: has(LISTING_CODES.reject),
    counter: has(LISTING_CODES.counter),
  };
}

/** The design's grade tabs: All, Grade 1, Grade 2, Grade 3. */
export const GRADE_TABS = ['ALL', 'GRADE_1', 'GRADE_2', 'GRADE_3'] as const;
export type GradeTab = (typeof GRADE_TABS)[number];

/**
 * The API has no grade filter on GET /admin/listings, so the tabs filter the
 * rows loaded so far (as the design's tabs filtered its list).
 */
export function filterByGrade(rows: readonly ListingQueueRow[], tab: GradeTab): ListingQueueRow[] {
  return tab === 'ALL' ? [...rows] : rows.filter((r) => r.grade === tab);
}

/** Rows per grade tab over the rows loaded so far ("ALL" is every row), for the tab counts. */
export function countByGrade(rows: readonly ListingQueueRow[]): Record<GradeTab, number> {
  const counts: Record<GradeTab, number> = { ALL: rows.length, GRADE_1: 0, GRADE_2: 0, GRADE_3: 0 };
  for (const r of rows) {
    if (r.grade === 'GRADE_1' || r.grade === 'GRADE_2' || r.grade === 'GRADE_3') counts[r.grade] += 1;
  }
  return counts;
}

export type ListingStatusTone = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

/** The badge tone of a listing status: decided-good green, waiting amber, countered blue, ended red, else neutral. */
export function listingStatusTone(status: string): ListingStatusTone {
  switch (status) {
    case 'ACCEPTED':
    case 'FULFILLED':
      return 'success';
    case 'PENDING_APPROVAL':
      return 'warning';
    case 'COUNTER_OFFERED':
      return 'info';
    case 'REJECTED':
    case 'WITHDRAWN':
    case 'EXPIRED':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** "80.000" -> "80", "12.500" -> "12.5": trims zeros as text. */
export function formatQuantityKg(quantity: string | null): string | null {
  if (quantity === null) return null;
  if (!/^\d+(\.\d+)?$/.test(quantity)) return quantity;
  return quantity.includes('.') ? quantity.replace(/0+$/, '').replace(/\.$/, '') : quantity;
}

/** "₹41.50" / "₹40" (whole rupees drop .00, the admin money format); null stays null. */
export function formatPerKg(money: Money | null): string | null {
  return money === null ? null : formatPaise(toPaise(money));
}

/** The spec requires a destination warehouse; without one there is nothing to send. */
export function approveBody(warehouseId: string | undefined): ApproveListingBody | null {
  return typeof warehouseId === 'string' && warehouseId.trim() !== '' ? { warehouseId: warehouseId.trim() } : null;
}

/**
 * Who decides where an approved listing goes (BR-332):
 *   - fixed:  the host passed its own warehouse (a warehouse-bound admin);
 *   - picker: the caller may list every warehouse (`warehouse.all.view`:
 *             Super / TOHFA Admin), so they choose one;
 *   - zone:   the caller cannot list warehouses, so it cannot choose: the
 *             server uses the warehouse of the listing's zone (Farmer Admin).
 * Decided by the code, never by a role name. The server applies the same split
 * (a zone-confined role may not name another warehouse).
 */
export type ApproveDestinationMode = 'fixed' | 'picker' | 'zone';

export const CHOOSE_WAREHOUSE_CODE = 'warehouse.all.view';
/** GET /admin/zones, which carries each zone's warehouse name. */
export const ZONE_VIEW_CODE = 'zone.view';

export function approveDestinationMode(can: Can | undefined, warehouseId: string | undefined): ApproveDestinationMode {
  if (typeof warehouseId === 'string' && warehouseId.trim() !== '') return 'fixed';
  return typeof can === 'function' && can(CHOOSE_WAREHOUSE_CODE) ? 'picker' : 'zone';
}

/** The approve body: no warehouseId at all in zone mode; otherwise the chosen one, or null (nothing to send yet). */
export function approveBodyFor(mode: ApproveDestinationMode, warehouseId: string | undefined): ApproveListingBody | null {
  return mode === 'zone' ? {} : approveBody(warehouseId);
}

/** The destination warehouse's name from the zones the caller may read, matched on the listing's zone; null when unknown. */
export function zoneWarehouseName(
  zones: readonly { id: string; warehouseName: string | null }[] | undefined,
  zoneId: string | null | undefined,
): string | null {
  if (zones === undefined || zoneId === null || zoneId === undefined) return null;
  const name = zones.find((z) => z.id === zoneId)?.warehouseName;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
}

/** The queue's two views: awaiting a first decision, and under negotiation (offer embedded). */
export type ListingView = 'pending' | 'countered';
export const LISTING_VIEWS: readonly ListingView[] = ['pending', 'countered'];
export const VIEW_STATUS: Readonly<Record<ListingView, ListingQueueStatus>> = {
  pending: 'PENDING_APPROVAL',
  countered: 'COUNTER_OFFERED',
};

/** Only these can still be approved, rejected or countered. */
export function isActionable(row: ListingQueueRow): boolean {
  return row.status === 'PENDING_APPROVAL' || row.status === 'COUNTER_OFFERED';
}

/** Whose move it is: the farmer countered (the admin answers), or the admin's offer waits for the farmer. */
export type OfferTurn = 'adminToAnswer' | 'waitingForFarmer';

export function offerTurn(row: ListingQueueRow): OfferTurn | null {
  const offer = row.offer;
  if (offer === null || offer === undefined) return null;
  return offer.offeredBy === 'FARMER' ? 'adminToAnswer' : 'waitingForFarmer';
}

function isLive(offer: ListingOfferView, now: Date): boolean {
  if (offer.expiresAt === null) return false;
  const ms = Date.parse(offer.expiresAt);
  return !Number.isNaN(ms) && ms > now.getTime();
}

export interface ApprovalTerms {
  /** What the approval closes at. */
  price: Money | null;
  quantityKg: string | null;
  source: 'farmerCounter' | 'asking';
  /** The admin's own offer still waiting for the farmer: NOT the price, shown so the admin knows. */
  waitingAdminOffer: ListingOfferView | null;
}

/**
 * BR-332, as the server applies it: the farmer's own live counter closes the
 * deal at its price AND quantity; anything else (no offer, an admin offer the
 * farmer has not answered, an expired offer) closes at the asking terms.
 */
export function approvalTerms(row: ListingQueueRow, now: Date): ApprovalTerms {
  const offer = row.offer ?? null;
  if (offer !== null && offer.offeredBy === 'FARMER' && isLive(offer, now)) {
    return { price: offer.price, quantityKg: offer.quantityKg, source: 'farmerCounter', waitingAdminOffer: null };
  }
  const waiting = offer !== null && offer.offeredBy === 'ADMIN' && isLive(offer, now) ? offer : null;
  return { price: row.askingPrice, quantityKg: row.quantityKg, source: 'asking', waitingAdminOffer: waiting };
}

/** An approval over a live negotiation is confirmed first, so the admin sees the terms it closes at. */
export function needsApproveConfirm(row: ListingQueueRow): boolean {
  return row.offer !== null && row.offer !== undefined;
}

/** The listing whose farmer countered most recently (latest offer expiry: the window is the same for every offer). */
export function newestFarmerCounter(rows: readonly ListingQueueRow[]): ListingQueueRow | undefined {
  let best: { row: ListingQueueRow; at: number } | undefined;
  for (const row of rows) {
    if (row.offer?.offeredBy !== 'FARMER') continue;
    const parsed = row.offer.expiresAt === null ? Number.NaN : Date.parse(row.offer.expiresAt);
    const at = Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
    if (best === undefined || at > best.at) best = { row, at };
  }
  return best?.row;
}

export interface RejectDraft {
  reasonCode: RejectReasonCode | null;
  reason: string;
}

export type RejectCheck =
  | { ok: true; body: RejectListingBody }
  | { ok: false; errors: { reasonCode?: true; reason?: true } };

export function validateRejectDraft(draft: RejectDraft): RejectCheck {
  const reason = draft.reason.trim();
  const errors: { reasonCode?: true; reason?: true } = {};
  if (draft.reasonCode === null) errors.reasonCode = true;
  if (reason.length < REJECT_REASON_MIN || reason.length > REJECT_REASON_MAX) errors.reason = true;
  if (draft.reasonCode === null || errors.reason) return { ok: false, errors };
  return { ok: true, body: { reasonCode: draft.reasonCode, reason } };
}

export interface CounterDraft {
  price: string;
  quantity: string;
  message: string;
}

export type CounterCheck =
  | { ok: true; body: CounterOfferBody }
  | { ok: false; errors: { price?: true; quantity?: true; message?: true } };

const QUANTITY_RE = /^\d+(\.\d{1,3})?$/;

export function validateCounterDraft(draft: CounterDraft): CounterCheck {
  const paise = parseRupeesToPaise(draft.price);
  const quantity = draft.quantity.trim();
  const message = draft.message.trim();
  const errors: { price?: true; quantity?: true; message?: true } = {};
  if (paise === null || paise <= 0) errors.price = true;
  if (!QUANTITY_RE.test(quantity) || !/[1-9]/.test(quantity)) errors.quantity = true;
  if (message.length > COUNTER_MESSAGE_MAX) errors.message = true;
  if (paise === null || paise <= 0 || errors.quantity || errors.message) return { ok: false, errors };
  const body: CounterOfferBody = { pricePerKg: fromPaise(paise), quantityKg: quantity };
  if (message !== '') body.message = message;
  return { ok: true, body };
}

export interface ListingDetailLine {
  id: 'status' | 'submitted' | 'counterRounds' | 'rejection';
  label: TranslationKey;
  value: string;
}

/** The listing's status as words; a status the app does not know is shown as sent. */
export function listingStatusText(status: string): string {
  const key = `listingsAdmin.detail.status.${status}`;
  return hasKey(key) ? t(key) : status;
}

/**
 * The single-listing view's lines under the card (opened by id from the Super
 * Admin Approvals Inbox): status, submitted date, counter rounds used, and the
 * rejection reason when there is one. A value the API did not send is the dash.
 */
export function listingDetailLines(dto: AdminListingDto, now: Date): ListingDetailLine[] {
  const dash = t('listingsAdmin.noValue');
  const submitted = formatAdminDate(dto.createdAt, now);
  const lines: ListingDetailLine[] = [
    { id: 'status', label: 'listingsAdmin.detail.statusLabel', value: dto.status === '' ? dash : listingStatusText(dto.status) },
    { id: 'submitted', label: 'listingsAdmin.detail.submitted', value: submitted === '' ? dash : submitted },
    {
      id: 'counterRounds',
      label: 'listingsAdmin.detail.counterRounds',
      value: typeof dto.counterRoundsUsed === 'number' ? String(dto.counterRoundsUsed) : dash,
    },
  ];
  const reason = typeof dto.rejectionReason === 'string' ? dto.rejectionReason.trim() : '';
  if (reason !== '') lines.push({ id: 'rejection', label: 'listingsAdmin.detail.rejection', value: reason });
  return lines;
}

export type { ListingGrade };
