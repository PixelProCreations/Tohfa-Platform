/**
 * The Listing Approval Queue (GET /admin/listings and its three decisions), ported from the Super Admin mobile app
 * (origin/Dev: api/listings.ts, screens/listings/listingsLogic.ts, listingsLabels.ts; BR-07, BR-10, BR-11, BR-29).
 *
 * Money arrives as a decimal string; one that is not well-formed becomes null so the screen shows the dash. A typed
 * price goes parseRupeesToPaise -> fromPaise, never through a float. The farmer name and code are admin-only (BR-16).
 */
import { fromPaise, isMoney, parseMoney, toPaise, type Money } from '@tohfa/shared-types';
import { bodyFingerprint } from './pricing-idempotency.logic';
import { compareToCeiling } from './pricing-mappers.logic';
import { formatPaise, parseRupeesToPaise } from './pricing-money.logic';
import { PERM, type Can } from './pricing-views.logic';
import { prt, type PricingStringKey } from './pricing.strings';
import type { CursorPage } from './pricing.types';

/** counter-offers.schema.ts / openapi `Grade`. */
export const LISTING_GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT'] as const;
export type ListingGrade = (typeof LISTING_GRADES)[number];

/** openapi `ListingStatus`. */
export type ListingStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'COUNTER_OFFERED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'EXPIRED'
  | 'FULFILLED';

/** The statuses GET /admin/listings accepts as a filter (counter-offers.schema.ts listAdminQueueQuery). */
export type ListingQueueStatus = 'PENDING_APPROVAL' | 'COUNTER_OFFERED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';

/** The approval queue shows listings awaiting an admin decision. */
export const QUEUE_STATUS: ListingQueueStatus = 'PENDING_APPROVAL';

/** POST /admin/listings/{id}/reject `reasonCode` enum. */
export const REJECT_REASON_CODES = ['QUALITY_CONCERN', 'PRICE_UNACCEPTABLE', 'NO_DEMAND', 'CERT_ISSUE', 'DUPLICATE', 'OTHER'] as const;
export type RejectReasonCode = (typeof REJECT_REASON_CODES)[number];

/** API validation limits of the reject `reason` (openapi minLength / maxLength), not business thresholds. */
export const REJECT_REASON_MIN = 5;
export const REJECT_REASON_MAX = 500;
/** API validation limit of a counter-offer `message` (openapi maxLength). */
export const COUNTER_MESSAGE_MAX = 500;

/** openapi `AdminListing` (Listing + farmer fields). Optional members are optional in the spec. */
export interface AdminListingDto {
  id: string;
  cropId: string;
  cropName?: string | undefined;
  grade: string;
  quantityKg: string;
  askingPricePerKg: string;
  ceilingPricePerKg?: string | null | undefined;
  finalPricePerKg?: string | null | undefined;
  status: string;
  counterRoundsUsed?: number | undefined;
  rejectionReason?: string | null | undefined;
  createdAt: string;
  farmerName?: string | null | undefined;
  tohfaFarmerId?: string | null | undefined;
  zoneId?: string | null | undefined;
  /** BR-29: the viewing Farmer Admin owns it; read-only for them. */
  routedAway?: boolean | undefined;
}

/**
 * openapi `AdminListingQueueSummary`: counts the server takes over the WHOLE
 * filter (status, crop, zone, caller's scope), not over the page it returned.
 */
export interface AdminListingQueueSummary {
  total: number;
  pending: number;
  counterOffered: number;
  approved: number;
  rejected: number;
  expired: number;
}

/** GET /admin/listings 200: `{ items, summary, page }`. `summary` is optional here so an older server cannot crash the read. */
export type AdminListingPage = CursorPage<AdminListingDto> & { summary?: AdminListingQueueSummary | undefined };

/**
 * How many listings await approval, read from the queue page's
 * `summary.pending`. The server counts it over the whole filter, so the first
 * page alone is enough: nothing is paged through just to count.
 *
 * null is the dash: no page yet, a failed request (even with an older page
 * still cached), or a count that is not a whole non-negative number. A real 0
 * from the server is 0.
 */
export function pendingListingCount(page: AdminListingPage | undefined, error: unknown): number | null {
  if (error) return null;
  const pending = page?.summary?.pending;
  return typeof pending === 'number' && Number.isInteger(pending) && pending >= 0 ? pending : null;
}

export interface ApproveListingBody {
  /** The warehouse the purchase order is raised to. Required by the spec. */
  warehouseId: string;
  /** YYYY-MM-DD. */
  expectedDeliveryDate?: string | undefined;
  note?: string | undefined;
}

export interface RejectListingBody {
  reasonCode: RejectReasonCode;
  /** 5-500 characters; the farmer sees it. */
  reason: string;
}

/** openapi `CounterOfferCreate`. */
export interface CounterOfferBody {
  pricePerKg: Money;
  /** Positive decimal, at most 3 dp (openapi `Quantity`). */
  quantityKg: string;
  message?: string | undefined;
}

/** The queue card's view of one listing. null = the API did not send it (render the dash). */
export interface ListingQueueRow {
  id: string;
  cropName: string | null;
  quantityKg: string | null;
  askingPrice: Money | null;
  ceilingPrice: Money | null;
  farmerName: string | null;
  farmerCode: string | null;
  grade: ListingGrade | null;
  status: string;
  routedAway: boolean;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function money(value: unknown): Money | null {
  return typeof value === 'string' && isMoney(value) ? parseMoney(value) : null;
}

function grade(value: unknown): ListingGrade | null {
  return (LISTING_GRADES as readonly unknown[]).includes(value) ? (value as ListingGrade) : null;
}

export function toListingQueueRow(dto: AdminListingDto): ListingQueueRow {
  return {
    id: dto.id,
    cropName: text(dto.cropName),
    quantityKg: text(dto.quantityKg),
    askingPrice: money(dto.askingPricePerKg),
    ceilingPrice: money(dto.ceilingPricePerKg),
    farmerName: text(dto.farmerName),
    farmerCode: text(dto.tohfaFarmerId),
    grade: grade(dto.grade),
    status: dto.status,
    routedAway: dto.routedAway === true,
  };
}

/**
 * What one Idempotency-Key stands for: the listing AND the body. Approving two
 * listings sends the same body ({ warehouseId }), so the body alone would
 * replay the first listing's key for the second.
 */
export function listingWriteFingerprint(listingId: string, body: unknown): string {
  return bodyFingerprint({ listingId, body });
}


// ─── Decisions ───────────────────────────────────────────────────────────────

export interface ListingAccess {
  view: boolean;
  approve: boolean;
  reject: boolean;
  counter: boolean;
}

export function listingAccess(can: Can): ListingAccess {
  return {
    view: can(PERM.listingView),
    approve: can(PERM.listingApprove),
    reject: can(PERM.listingReject),
    counter: can(PERM.listingCounter),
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

const GRADE_KEYS: Readonly<Record<ListingGrade | GradeTab, PricingStringKey>> = {
  ALL: 'listingsAdmin.grade.ALL',
  GRADE_1: 'listingsAdmin.grade.GRADE_1',
  GRADE_2: 'listingsAdmin.grade.GRADE_2',
  GRADE_3: 'listingsAdmin.grade.GRADE_3',
  REJECT: 'listingsAdmin.grade.REJECT',
};

const REJECT_CODE_KEYS: Readonly<Record<RejectReasonCode, PricingStringKey>> = {
  QUALITY_CONCERN: 'listingsAdmin.reject.code.QUALITY_CONCERN',
  PRICE_UNACCEPTABLE: 'listingsAdmin.reject.code.PRICE_UNACCEPTABLE',
  NO_DEMAND: 'listingsAdmin.reject.code.NO_DEMAND',
  CERT_ISSUE: 'listingsAdmin.reject.code.CERT_ISSUE',
  DUPLICATE: 'listingsAdmin.reject.code.DUPLICATE',
  OTHER: 'listingsAdmin.reject.code.OTHER',
};

export function listingGradeLabel(grade: ListingGrade | GradeTab): string {
  return prt(GRADE_KEYS[grade]);
}

export function rejectCodeLabel(code: RejectReasonCode): string {
  return prt(REJECT_CODE_KEYS[code]);
}


/** BR-07, display only: the asking price is above the ceiling the server reported. Nothing is claimed without one. */
export function isAboveCeiling(row: ListingQueueRow): boolean {
  return compareToCeiling(row.askingPrice, row.ceilingPrice)?.position === 'above';
}

/** One listing decision, for its success notice. */
export type ListingDecision = 'approved' | 'rejected' | 'counter';

export function decisionNotice(decision: ListingDecision, crop: string | null): { title: string; message: string } {
  const base = `listingsAdmin.toast.${decision}` as const;
  return {
    title: prt(`${base}.title`),
    message: crop === null ? prt(`${base}.messageNoName`) : prt(`${base}.message`, { crop }),
  };
}

/** "Okra — 80kg" */
export function listingTitle(row: ListingQueueRow): string {
  const dash = prt('listingsAdmin.noValue');
  return prt('listingsAdmin.card.cropQty', { crop: row.cropName ?? dash, qty: formatQuantityKg(row.quantityKg) ?? dash });
}

// ─── Delivery warehouse ──────────────────────────────────────────────────────

/** GET /warehouses row, the members the picker reads. */
export interface WarehouseLite {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  isActive: boolean;
}

/** Active warehouses first, MAIN before SUB, then by name. Nothing is preselected: a wrong default would misroute goods. */
export function toWarehouseOptions<T extends WarehouseLite>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.type !== b.type) return a.type === 'MAIN' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}
