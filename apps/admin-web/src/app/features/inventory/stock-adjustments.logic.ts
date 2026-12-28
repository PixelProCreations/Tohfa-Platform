/**
 * Pure logic behind the Stock Adjustment screens (BR-37). No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/stock-adjustments.logic.test.ts).
 *
 * Mirrors the Super Admin mobile mapping (Dev: apps/mobile roles/admin/screens/warehouse/inventory/
 * adjustmentMappers.ts, screens M3S13, M3S14, M3S17) against docs/openapi.yaml
 * /admin/stock-adjustments on this branch.
 *
 * Quantities are signed kg decimal strings on the wire and integer grams here, never floats.
 */
import { isOutcomeUnknown } from '../purchase-sales/purchase-sales-actions.logic';
import { UUID_RE } from '../purchase-sales/purchase-sales.logic';
import { formatDateTime12, gramsToKgString, problemCode, type WarehouseNameOf } from '../transfers/transfers.logic';
import { formatKg, parseKgToGrams } from './inventory-dashboard.logic';
import { STOCK_ADJUSTMENTS_STRINGS as S } from './stock-adjustments.strings';

export const STOCK_ADJUSTMENT_TYPES = ['DAMAGE', 'SHRINKAGE', 'COUNT_CORRECTION', 'EXPIRY'] as const;
export type StockAdjustmentType = (typeof STOCK_ADJUSTMENT_TYPES)[number];

export const STOCK_ADJUSTMENT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type StockAdjustmentStatus = (typeof STOCK_ADJUSTMENT_STATUSES)[number];

/** docs/rbac.json codes the adjustment screens check. */
export const ADJUSTMENT_CODES = {
  /** Raise an adjustment, and read the list and detail (rbac.json has no separate view code). */
  create: 'inventory.stock_adjustment.create',
  /** Approve or reject; a Sub Warehouse Admin holds none (BR-37a). */
  approve: 'inventory.stock_adjustment.approve',
} as const;

// API validation limits (StockAdjustmentCreate / StockAdjustmentReject), not business thresholds.
export const ADJUSTMENT_REASON_MIN = 5;
export const ADJUSTMENT_REASON_MAX = 500;
export const REJECT_REASON_MAX = 500;

// ---------- Wire shapes (docs/openapi.yaml StockAdjustment*) ----------

/** The fields these screens read; `evidence` is on the wire too, but mobile shows none either. */
export interface StockAdjustmentDto {
  id: string;
  adjustmentCode?: string | null;
  batchId: string;
  batchCode: string;
  warehouseId: string;
  cropId: string;
  grade: string;
  adjustmentType: StockAdjustmentType;
  /** Signed: negative removes stock. */
  qtyDeltaKg: string;
  reason: string;
  status: StockAdjustmentStatus;
  createdByName?: string | null;
  createdAt: string;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  /** The BR-107 count this adjustment was raised from, if any. */
  verificationId: string | null;
}

/** `StockAdjustmentList`: pages by number, not by cursor. */
export interface StockAdjustmentPageDto {
  items: StockAdjustmentDto[];
  page: number;
  pageSize: number;
  total: number;
}

export interface StockAdjustmentCreateBody {
  batchId: string;
  adjustmentType: StockAdjustmentType;
  /** Signed, never zero; negative for every type but COUNT_CORRECTION. */
  qtyDeltaKg: string;
  reason: string;
}

// ---------- List ----------

export type AdjustmentFilter = {
  /** '' for all statuses. */
  status: StockAdjustmentStatus | '';
  /** '' for every warehouse in scope. */
  warehouseId: string;
};

/** The GET query. The server's query is strict, so an unset filter is left out. */
export function adjustmentListParams(f: AdjustmentFilter, page: number, pageSize: number): Record<string, string> {
  const q: Record<string, string> = {};
  if (f.status !== '') q['status'] = f.status;
  if (f.warehouseId !== '') q['warehouseId'] = f.warehouseId;
  q['page'] = String(page);
  q['pageSize'] = String(pageSize);
  return q;
}

/** Adds a page to the loaded rows. Rows raised meanwhile shift the offsets, so repeats are dropped. */
export function appendPage<T extends { id: string }>(loaded: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(loaded.map((row) => row.id));
  return [...loaded, ...next.filter((row) => !seen.has(row.id))];
}

// ---------- View ----------

export type AdjustmentView = {
  id: string;
  ref: string;
  batchId: string;
  batchCode: string;
  warehouseName: string;
  /** "Carrot · Grade 1", or just the grade while the crop's name is unknown. */
  productLabel: string;
  typeLabel: string;
  /** "+5 kg" / "-5 kg"; the dash when unreadable. */
  deltaText: string;
  status: StockAdjustmentStatus;
  statusLabel: string;
  statusBadge: string;
  reason: string;
  createdByName: string | null;
  approvedByName: string | null;
  createdAt: string;
  decidedAt: string | null;
  rejectionReason: string | null;
  verificationId: string | null;
};

const STATUS_BADGE: Readonly<Record<StockAdjustmentStatus, string>> = {
  PENDING: 'tohfa-badge-warning',
  APPROVED: 'tohfa-badge-success',
  REJECTED: 'tohfa-badge-danger',
};

export function signedKgLabel(grams: number | null): string {
  if (grams === null) return S.NOT_AVAILABLE;
  return S.kg(`${grams > 0 ? '+' : ''}${formatKg(grams)}`);
}

function productLabel(cropName: string | undefined, grade: string): string {
  return cropName === undefined ? S.grade(grade) : S.product(cropName, S.grade(grade));
}

function nonBlank(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The human code (BR-164), or mobile's short form of the uuid when the server sent none. */
function referenceOf(dto: Pick<StockAdjustmentDto, 'id' | 'adjustmentCode'>): string {
  return nonBlank(dto.adjustmentCode) ?? dto.id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

export function toAdjustmentView(
  dto: StockAdjustmentDto,
  cropNames: ReadonlyMap<string, string>,
  warehouseNameOf: WarehouseNameOf,
): AdjustmentView {
  const decided = dto.approvedAt ?? dto.rejectedAt;
  return {
    id: dto.id,
    ref: referenceOf(dto),
    batchId: dto.batchId,
    batchCode: dto.batchCode,
    warehouseName: warehouseNameOf(dto.warehouseId),
    productLabel: productLabel(cropNames.get(dto.cropId), dto.grade),
    typeLabel: S.TYPE[dto.adjustmentType] ?? S.TYPE_UNKNOWN,
    deltaText: signedKgLabel(parseKgToGrams(dto.qtyDeltaKg)),
    status: dto.status,
    statusLabel: S.STATUS[dto.status] ?? S.STATUS_UNKNOWN,
    statusBadge: STATUS_BADGE[dto.status] ?? 'tohfa-badge-neutral',
    reason: dto.reason,
    createdByName: nonBlank(dto.createdByName),
    approvedByName: nonBlank(dto.approvedByName),
    createdAt: formatDateTime12(dto.createdAt),
    decidedAt: decided === null ? null : formatDateTime12(decided),
    rejectionReason: dto.rejectionReason,
    verificationId: dto.verificationId,
  };
}

/** cropId -> name, from batches (an adjustment carries no crop name). */
export function cropNamesOf(batches: readonly { cropId: string; cropName?: string | undefined }[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const b of batches) {
    const name = nonBlank(b.cropName);
    if (name !== null) names.set(b.cropId, name);
  }
  return names;
}

// ---------- Permission gating (display only; the server enforces every action) ----------

/**
 * Approve and Reject show only on a PENDING adjustment and only with the approve code. Whether the
 * viewer raised it is the server's call (403 SELF_APPROVAL_FORBIDDEN, BR-37a).
 */
export function adjustmentActions(
  status: StockAdjustmentStatus,
  can: (code: string) => boolean,
): { approve: boolean; reject: boolean } {
  const decide = status === 'PENDING' && can(ADJUSTMENT_CODES.approve);
  return { approve: decide, reject: decide };
}

// ---------- Request ----------

export type AdjustmentDirection = 'remove' | 'add';

/** Losses only remove stock; only a count can find stock the ledger does not know about. */
export function directionsFor(type: StockAdjustmentType): readonly AdjustmentDirection[] {
  return type === 'COUNT_CORRECTION' ? ['remove', 'add'] : ['remove'];
}

export type AdjustmentBatchOption = {
  id: string;
  batchCode: string;
  productLabel: string;
  storageLocation: string | null;
  /** Null when the server sent no readable figure; the server then checks the balance alone. */
  availableGrams: number | null;
};

export function toAdjustmentBatchOption(batch: {
  id: string;
  batchCode: string;
  cropName?: string | undefined;
  grade: string;
  storageLocation?: string | null | undefined;
  qtyAvailableKg?: string | undefined;
}): AdjustmentBatchOption {
  return {
    id: batch.id,
    batchCode: batch.batchCode,
    productLabel: productLabel(nonBlank(batch.cropName) ?? undefined, batch.grade),
    storageLocation: nonBlank(batch.storageLocation),
    availableGrams: parseKgToGrams(batch.qtyAvailableKg),
  };
}

/** The batch id in `?batchId=` ("Adjust Stock" on a batch), or '' for anything but a uuid. */
export function presetBatchId(param: string | null): string {
  const id = param?.trim() ?? '';
  return UUID_RE.test(id) ? id : '';
}

/** What to do with a preset batch once a page of options is in: it may be on a later page, or not ACTIVE. */
export function presetBatchStep(presetId: string, loaded: readonly { id: string }[]): 'none' | 'select' | 'fetch' {
  if (presetId === '') return 'none';
  return loaded.some((b) => b.id === presetId) ? 'select' : 'fetch';
}

export type AdjustmentDraft = {
  batchId: string;
  type: StockAdjustmentType;
  direction: AdjustmentDirection;
  /** What the admin typed: kg, unsigned. */
  qtyText: string;
  reason: string;
  availableGrams: number | null;
};

export type AdjustmentDraftError =
  | 'BATCH_REQUIRED'
  | 'QTY_INVALID'
  | 'QTY_ABOVE_AVAILABLE'
  | 'DIRECTION_NOT_ALLOWED'
  | 'REASON_TOO_SHORT'
  | 'REASON_TOO_LONG';

export type AdjustmentDraftResult =
  | { ok: true; body: StockAdjustmentCreateBody }
  | { ok: false; error: AdjustmentDraftError };

/** The POST body, or the first problem. The quantity is typed unsigned and signed here in grams. */
export function buildCreateAdjustmentBody(d: AdjustmentDraft): AdjustmentDraftResult {
  if (d.batchId === '') return { ok: false, error: 'BATCH_REQUIRED' };
  const grams = parseKgToGrams(d.qtyText);
  if (grams === null || grams <= 0) return { ok: false, error: 'QTY_INVALID' };
  if (!directionsFor(d.type).includes(d.direction)) return { ok: false, error: 'DIRECTION_NOT_ALLOWED' };
  if (d.direction === 'remove' && d.availableGrams !== null && grams > d.availableGrams) {
    return { ok: false, error: 'QTY_ABOVE_AVAILABLE' };
  }
  const reason = d.reason.trim();
  if (reason.length < ADJUSTMENT_REASON_MIN) return { ok: false, error: 'REASON_TOO_SHORT' };
  if (reason.length > ADJUSTMENT_REASON_MAX) return { ok: false, error: 'REASON_TOO_LONG' };
  // The sign is prefixed here because gramsToKgString formats unsigned quantities only.
  const qtyDeltaKg = `${d.direction === 'remove' ? '-' : ''}${gramsToKgString(grams)}`;
  return { ok: true, body: { batchId: d.batchId, adjustmentType: d.type, qtyDeltaKg, reason } };
}

/** A reject reason the server accepts (1-500 characters after trimming), or null. */
export function rejectReasonOf(input: string): string | null {
  const reason = input.trim();
  return reason.length === 0 || reason.length > REJECT_REASON_MAX ? null : reason;
}

// ---------- Deciding ----------

export type DecisionOutcome =
  | { kind: 'done'; dto: StockAdjustmentDto }
  /** `current` is the adjustment as re-read after the failure, when it could be read. */
  | { kind: 'failed'; error: unknown; unknown: boolean; current: StockAdjustmentDto | null };

/**
 * Runs an approve or reject. With no clear answer (no response, or a 5xx a gateway may send after
 * the commit) the adjustment is re-read, and the wanted status counts as done. An "already decided"
 * refusal is re-read too, so the screen shows what was decided.
 */
export async function performDecision(
  wanted: 'APPROVED' | 'REJECTED',
  deps: { post: () => Promise<StockAdjustmentDto>; current: () => Promise<StockAdjustmentDto> },
): Promise<DecisionOutcome> {
  try {
    return { kind: 'done', dto: await deps.post() };
  } catch (error) {
    const unknown = isOutcomeUnknown(error);
    let current: StockAdjustmentDto | null = null;
    if (unknown || problemCode(error) === 'INVALID_STATE_TRANSITION') {
      try {
        current = await deps.current();
      } catch {
        // The re-read failed as well; the outcome stays as unknown as the write's.
      }
    }
    if (unknown && current?.status === wanted) return { kind: 'done', dto: current };
    return { kind: 'failed', error, unknown, current };
  }
}
