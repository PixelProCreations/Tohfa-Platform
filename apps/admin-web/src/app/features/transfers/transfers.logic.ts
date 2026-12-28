/**
 * Pure logic behind the Inter-Warehouse Transfer screens. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/transfers-live.logic.test.ts).
 *
 * Mirrors the Super Admin mobile mapping (apps/mobile roles/admin/screens/warehouse/transfers/mappers.ts)
 * against this branch's contract (docs/openapi.yaml /warehouse-transfers, BR-102, BR-126).
 *
 * Status vocabulary is the API's: PENDING_APPROVAL, IN_TRANSIT, RECEIVED, CANCELLED. The earlier mock
 * drew Created / Arrived, which the API never sends, so they are gone.
 *
 * Quantities are kg decimal strings on the wire and integer grams here; money is a decimal string
 * shown through integer paise. No float arithmetic on either.
 */
import { formatPaise, moneyToPaise } from '../customers/customers.logic';
import { parseKgToGrams } from '../inventory/inventory-dashboard.logic';

export type TransferStatus = 'PENDING_APPROVAL' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';
export type TransferDirection = 'INBOUND' | 'OUTBOUND';

/** docs/rbac.json codes the transfer screens check. */
export const TRANSFER_CODES = {
  view: 'transfer.inter_warehouse.view',
  /** Initiate and cancel (BR-26: Super Admin and Main Warehouse Admin). */
  initiate: 'transfer.inter_warehouse.initiate',
  receive: 'transfer.inter_warehouse.receive',
  /** Approve (which dispatches) a PENDING_APPROVAL transfer; Super Admin only. */
  approve: 'transfer.high_value.approve',
} as const;

// API validation limits (warehouse-transfers.schema.ts), not business thresholds.
export const VEHICLE_NUMBER_MAX = 20;
export const TRANSFER_NOTES_MAX = 1000;
export const RECEIPT_NOTE_MAX = 1000;
export const CANCEL_REASON_MAX = 500;

// ---------- Wire shapes (docs/openapi.yaml WarehouseTransfer*) ----------

export interface TransferLineDto {
  id: string;
  batchId: string;
  batchCode: string;
  cropId: string;
  grade: string;
  qtySentKg: string;
  qtyReceivedKg: string | null;
  varianceKg: string | null;
  costPerKg: string | null;
  lineValue: string | null;
  destBatchId: string | null;
}

export interface TransferSummaryDto {
  id: string;
  transferNumber: string;
  receiptNumber: string | null;
  fromWarehouseId: string;
  toWarehouseId: string;
  status: TransferStatus;
  totalValue: string;
  hasUnvaluedLines: boolean;
  requiresApproval: boolean;
  hasDiscrepancy: boolean;
  vehicleNumber: string | null;
  notes: string | null;
  receiptNote: string | null;
  cancelReason: string | null;
  initiatedBy: string;
  initiatedByName: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  dispatchedAt: string | null;
  receivedBy: string | null;
  receivedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface TransferDto extends TransferSummaryDto {
  lines: TransferLineDto[];
}

/** `WarehouseTransferList`: one page by number, plus the total. */
export interface TransferPageDto {
  items: TransferSummaryDto[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CreateBody {
  fromWarehouseId: string;
  toWarehouseId: string;
  lines: { batchId: string; qtyKg: string }[];
  vehicleNumber?: string;
  notes?: string;
}

export interface ReceiveBody {
  lines: { itemId: string; qtyReceivedKg: string }[];
  receiptNote?: string;
}

// ---------- Status ----------

/** The status pills of the list, in order ("All" is the empty filter). */
export const FILTER_STATUSES: readonly TransferStatus[] = ['PENDING_APPROVAL', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED'];

export const STATUS_BADGE: Readonly<Record<TransferStatus, string>> = {
  PENDING_APPROVAL: 'tohfa-badge-warning',
  IN_TRANSIT: 'tohfa-badge-info',
  RECEIVED: 'tohfa-badge-success',
  CANCELLED: 'tohfa-badge-neutral',
};

/** Material Symbols icon drawn inside each status badge. */
export const STATUS_ICON: Readonly<Record<TransferStatus, string>> = {
  PENDING_APPROVAL: 'description',
  IN_TRANSIT: 'local_shipping',
  RECEIVED: 'inventory_2',
  CANCELLED: 'cancel',
};

// ---------- Permission gating (display only; the server enforces every action) ----------

export interface TransferActions {
  /** `transfer.high_value.approve`, on PENDING_APPROVAL. */
  approve: boolean;
  /** `transfer.inter_warehouse.initiate`, on PENDING_APPROVAL (no stock has moved). */
  cancel: boolean;
  /** `transfer.inter_warehouse.receive`, on IN_TRANSIT. The server confines it to the destination. */
  receive: boolean;
}

export function transferActions(status: TransferStatus, can: (code: string) => boolean): TransferActions {
  const pending = status === 'PENDING_APPROVAL';
  return {
    approve: pending && can(TRANSFER_CODES.approve),
    cancel: pending && can(TRANSFER_CODES.initiate),
    receive: status === 'IN_TRANSIT' && can(TRANSFER_CODES.receive),
  };
}

// ---------- List ----------

export type TransferFilter = {
  /** '' for all statuses. */
  status: TransferStatus | '';
  /** '' for any warehouse. */
  warehouseId: string;
  /** Relative to `warehouseId`; '' for either side. */
  direction: TransferDirection | '';
};

export const EMPTY_FILTER: TransferFilter = { status: '', warehouseId: '', direction: '' };

/** The GET query. `direction` needs `warehouseId` (else 422), so it is dropped without one. */
export function listQueryParams(f: TransferFilter, page: number, pageSize: number): Record<string, string> {
  const q: Record<string, string> = {};
  if (f.status !== '') q['status'] = f.status;
  if (f.warehouseId !== '') {
    q['warehouseId'] = f.warehouseId;
    if (f.direction !== '') q['direction'] = f.direction;
  }
  q['page'] = String(page);
  q['pageSize'] = String(pageSize);
  return q;
}

export type WarehouseNameOf = (warehouseId: string) => string;

/** A Sub Warehouse Admin cannot read GET /warehouses, so an unknown id reads as `fallback`. */
export function makeWarehouseNameOf(
  options: readonly { id: string; name: string }[],
  fallback: string,
): WarehouseNameOf {
  const byId = new Map(options.map((o) => [o.id, o.name]));
  return (id) => byId.get(id) ?? fallback;
}

/** One row of the transfer list (a type alias, so it is a data-table `Row`). */
export type TransferRow = {
  id: string;
  transferNumber: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  status: TransferStatus;
  /** `₹60,000`, or '' when the API sent no usable amount. */
  totalValue: string;
  hasUnvaluedLines: boolean;
  hasDiscrepancy: boolean;
  vehicleNumber: string | null;
  initiatedByName: string | null;
  createdAt: string;
};

export function toTransferRow(dto: TransferSummaryDto, nameOf: WarehouseNameOf): TransferRow {
  const paise = moneyToPaise(dto.totalValue);
  return {
    id: dto.id,
    transferNumber: dto.transferNumber,
    fromWarehouseId: dto.fromWarehouseId,
    fromWarehouseName: nameOf(dto.fromWarehouseId),
    toWarehouseId: dto.toWarehouseId,
    toWarehouseName: nameOf(dto.toWarehouseId),
    status: dto.status,
    totalValue: paise === null ? '' : formatPaise(paise),
    hasUnvaluedLines: dto.hasUnvaluedLines,
    hasDiscrepancy: dto.hasDiscrepancy,
    vehicleNumber: dto.vehicleNumber,
    initiatedByName: dto.initiatedByName,
    createdAt: dto.createdAt,
  };
}

/** Next page number of an offset-paged list, or undefined after the last page. */
export function nextOffsetPage(last: { page: number; pageSize: number; total: number; items: readonly unknown[] }): number | undefined {
  if (last.items.length === 0) return undefined;
  return last.page * last.pageSize < last.total ? last.page + 1 : undefined;
}

// ---------- Detail ----------

export type TransferLineView = {
  id: string;
  batchCode: string;
  grade: string;
  sentGrams: number;
  /** Null until the transfer is received. */
  receivedGrams: number | null;
  /** Received minus sent (negative = short); null until received. */
  varianceGrams: number | null;
};

export type TimelineKind = 'CREATED' | 'APPROVED' | 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';

export type TimelineEvent = {
  kind: TimelineKind;
  at: string;
  /** Only the initiator's name is on the wire; other steps carry ids only. */
  actorName: string | null;
  qtyGrams?: number;
};

export type TransferDetail = TransferRow & {
  receiptNumber: string | null;
  notes: string | null;
  receiptNote: string | null;
  cancelReason: string | null;
  requiresApproval: boolean;
  lines: TransferLineView[];
  sentGrams: number;
  receivedGrams: number | null;
  /** Newest first. */
  timeline: TimelineEvent[];
};

function gramsOrNull(kg: string | null): number | null {
  return kg === null ? null : parseKgToGrams(kg);
}

export function toTransferLine(line: TransferLineDto): TransferLineView {
  return {
    id: line.id,
    batchCode: line.batchCode,
    grade: line.grade,
    sentGrams: parseKgToGrams(line.qtySentKg) ?? 0,
    receivedGrams: gramsOrNull(line.qtyReceivedKg),
    varianceGrams: gramsOrNull(line.varianceKg),
  };
}

/**
 * Only steps the API stamped (creation, approval, dispatch, receipt, cancellation). There is no
 * history endpoint, so nothing is invented between them.
 */
export function transferTimeline(dto: TransferSummaryDto & { lines?: TransferLineDto[] }): TimelineEvent[] {
  const lines = (dto.lines ?? []).map(toTransferLine);
  const sent = lines.reduce((s, l) => s + l.sentGrams, 0);
  const received = lines.reduce((s, l) => s + (l.receivedGrams ?? 0), 0);
  const events: TimelineEvent[] = [{ kind: 'CREATED', at: dto.createdAt, actorName: dto.initiatedByName }];
  if (dto.approvedAt !== null) events.push({ kind: 'APPROVED', at: dto.approvedAt, actorName: null });
  if (dto.dispatchedAt !== null) events.push({ kind: 'DISPATCHED', at: dto.dispatchedAt, actorName: null, qtyGrams: sent });
  if (dto.receivedAt !== null) events.push({ kind: 'RECEIVED', at: dto.receivedAt, actorName: null, qtyGrams: received });
  if (dto.cancelledAt !== null) events.push({ kind: 'CANCELLED', at: dto.cancelledAt, actorName: null });
  // Same-instant events (approve dispatches) keep insertion order after the reverse: the later step first.
  return events.reverse();
}

export function toTransferDetail(dto: TransferDto, nameOf: WarehouseNameOf): TransferDetail {
  const lines = dto.lines.map(toTransferLine);
  const received = dto.status === 'RECEIVED' ? lines.reduce((s, l) => s + (l.receivedGrams ?? 0), 0) : null;
  return {
    ...toTransferRow(dto, nameOf),
    receiptNumber: dto.receiptNumber,
    notes: dto.notes,
    receiptNote: dto.receiptNote,
    cancelReason: dto.cancelReason,
    requiresApproval: dto.requiresApproval,
    lines,
    sentGrams: lines.reduce((s, l) => s + l.sentGrams, 0),
    receivedGrams: received,
    timeline: transferTimeline(dto),
  };
}

// ---------- Quantities ----------

/** Integer grams as the API's kg string (3 decimals): 12500 -> "12.500". Integer maths only. */
export function gramsToKgString(grams: number): string {
  const whole = Math.trunc(grams / 1000);
  const frac = grams % 1000;
  return `${whole}.${String(frac).padStart(3, '0')}`;
}

// ---------- Initiate ----------

/** One source batch the initiator can pick. */
export interface BatchOption {
  batchId: string;
  batchCode: string;
  cropName: string | null;
  grade: string;
  availableGrams: number;
}

interface BatchLike {
  id: string;
  batchCode: string;
  cropName?: string | undefined;
  grade: string;
  status: string;
  qtyAvailableKg?: string | undefined;
}

/** ACTIVE batches with stock on the shelf; anything else cannot be transferred (BR-102). */
export function toBatchOptions(batches: readonly BatchLike[]): BatchOption[] {
  const out: BatchOption[] = [];
  for (const b of batches) {
    const availableGrams = parseKgToGrams(b.qtyAvailableKg) ?? 0;
    if (b.status !== 'ACTIVE' || availableGrams <= 0) continue;
    out.push({ batchId: b.id, batchCode: b.batchCode, cropName: b.cropName ?? null, grade: b.grade, availableGrams });
  }
  return out;
}

export type CreateDraft = {
  fromWarehouseId: string;
  toWarehouseId: string;
  batchId: string;
  /** What the user typed, kg. */
  qtyText: string;
  /** The picked batch's shelf, grams (0 when none picked). */
  availableGrams: number;
  vehicleNumber: string;
  notes: string;
};

export type CreateError =
  | 'SOURCE_REQUIRED'
  | 'DESTINATION_REQUIRED'
  | 'SAME_WAREHOUSE'
  | 'BATCH_REQUIRED'
  | 'QTY_INVALID'
  | 'QTY_ABOVE_AVAILABLE'
  | 'VEHICLE_TOO_LONG'
  | 'NOTES_TOO_LONG';

export type CreateResult = { ok: true; body: CreateBody } | { ok: false; error: CreateError };

/**
 * The POST body, or the first problem. The client checks only stop a form the server would refuse
 * (422); the server is the authority, and on free shelf (409 STOCK_UNAVAILABLE, BR-100).
 */
export function buildCreateBody(d: CreateDraft): CreateResult {
  if (d.fromWarehouseId === '') return { ok: false, error: 'SOURCE_REQUIRED' };
  if (d.toWarehouseId === '') return { ok: false, error: 'DESTINATION_REQUIRED' };
  if (d.fromWarehouseId === d.toWarehouseId) return { ok: false, error: 'SAME_WAREHOUSE' };
  if (d.batchId === '') return { ok: false, error: 'BATCH_REQUIRED' };
  const grams = parseKgToGrams(d.qtyText);
  if (grams === null || grams <= 0) return { ok: false, error: 'QTY_INVALID' };
  if (grams > d.availableGrams) return { ok: false, error: 'QTY_ABOVE_AVAILABLE' };
  const vehicleNumber = d.vehicleNumber.trim();
  const notes = d.notes.trim();
  if (vehicleNumber.length > VEHICLE_NUMBER_MAX) return { ok: false, error: 'VEHICLE_TOO_LONG' };
  if (notes.length > TRANSFER_NOTES_MAX) return { ok: false, error: 'NOTES_TOO_LONG' };
  return {
    ok: true,
    body: {
      fromWarehouseId: d.fromWarehouseId,
      toWarehouseId: d.toWarehouseId,
      lines: [{ batchId: d.batchId, qtyKg: gramsToKgString(grams) }],
      ...(vehicleNumber === '' ? {} : { vehicleNumber }),
      ...(notes === '' ? {} : { notes }),
    },
  };
}

// ---------- Receive ----------

export type ReceiveError = 'QTY_INVALID' | 'QTY_ABOVE_SENT' | 'NOTE_REQUIRED' | 'NOTE_TOO_LONG';

export type ReceiveResult =
  | { ok: true; body: ReceiveBody; shortGrams: number }
  | { ok: false; error: ReceiveError; lineId?: string };

/** The receive body: every line once, 0 to what was sent, and a note whenever any line is short. */
export function buildReceiveBody(
  lines: readonly TransferLineView[],
  entered: Readonly<Record<string, string>>,
  receiptNote: string,
): ReceiveResult {
  const out: ReceiveBody['lines'] = [];
  let shortGrams = 0;
  for (const line of lines) {
    const grams = parseKgToGrams(entered[line.id] ?? '');
    if (grams === null || grams < 0) return { ok: false, error: 'QTY_INVALID', lineId: line.id };
    if (grams > line.sentGrams) return { ok: false, error: 'QTY_ABOVE_SENT', lineId: line.id };
    shortGrams += line.sentGrams - grams;
    out.push({ itemId: line.id, qtyReceivedKg: gramsToKgString(grams) });
  }
  const note = receiptNote.trim();
  if (note.length > RECEIPT_NOTE_MAX) return { ok: false, error: 'NOTE_TOO_LONG' };
  if (shortGrams > 0 && note === '') return { ok: false, error: 'NOTE_REQUIRED' };
  return { ok: true, body: { lines: out, ...(note === '' ? {} : { receiptNote: note }) }, shortGrams };
}

/** A cancel reason the server accepts (1-500 characters after trimming), or null. */
export function cancelReasonOf(input: string): string | null {
  const reason = input.trim();
  return reason.length === 0 || reason.length > CANCEL_REASON_MAX ? null : reason;
}

// ---------- Idempotency and errors ----------

export type Attempt = { key: string; fingerprint: string };

/**
 * One Idempotency-Key per user attempt: a retry of the same request reuses the key (the server then
 * replays instead of moving stock twice); a changed request needs a fresh one (same key with another
 * body is 409 IDEMPOTENCY_KEY_REUSED).
 */
export function nextAttemptKey(prev: Attempt | null, fingerprint: string, mint: () => string): Attempt {
  return prev !== null && prev.fingerprint === fingerprint ? prev : { key: mint(), fingerprint };
}

/** The domain `code` of an `ApiError` (or any value shaped like one); null otherwise. */
export function problemCode(err: unknown): string | null {
  if (typeof err !== 'object' || err === null || !('problem' in err)) return null;
  const problem = (err as { problem?: unknown }).problem;
  if (typeof problem !== 'object' || problem === null || !('code' in problem)) return null;
  const code = (problem as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

// ---------- Formatting ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** IST is a fixed +05:30 (no daylight saving), so the offset is exact. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function istParts(value: string): { y: number; m: number; d: number; hh: number; mm: number } | null {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  const t = new Date(ms + IST_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes() };
}

/** An instant as IST: `2026-10-12T10:24:00Z` -> `12 Oct 2026, 03:54 PM`. */
export function formatDateTime12(value: string): string {
  const p = istParts(value);
  if (!p) return value;
  const suffix = p.hh < 12 ? 'AM' : 'PM';
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${String(p.d).padStart(2, '0')} ${MONTHS[p.m] ?? ''} ${p.y}, ${String(h12).padStart(2, '0')}:${String(p.mm).padStart(2, '0')} ${suffix}`;
}

/** An instant as IST, 24-hour (the timeline's style): `12 Oct 2026, 15:54`. */
export function formatDateTime24(value: string): string {
  const p = istParts(value);
  if (!p) return value;
  return `${String(p.d).padStart(2, '0')} ${MONTHS[p.m] ?? ''} ${p.y}, ${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
}
