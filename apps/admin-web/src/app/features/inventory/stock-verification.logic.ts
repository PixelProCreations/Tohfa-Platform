/**
 * Pure decisions behind physical counts and the variance review (BR-107), as the Super Admin mobile
 * app makes them (Dev: roles/admin/screens/warehouse/inventory/adjustmentMappers.ts). No Angular
 * imports, so it is unit-tested directly (apps/admin-web/test/stock-verification.logic.test.ts).
 *
 * The server snapshots the system quantity and derives the variance; nothing here recomputes them.
 */
import { errorMessage } from '../customers/customers.logic';
import { isOutcomeUnknown } from '../purchase-sales/purchase-sales-actions.logic';
import { parseKgToGrams } from './inventory-dashboard.logic';
import { formatCountInput, parseCountInput } from './stock-tabs.logic';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';

/** The docs/rbac.json codes these screens check. The API checks each again. */
export const STOCK_CODES = {
  /** Record a count, and read counts (the spec has no separate view code). */
  verificationPerform: 'inventory.stock_verification.perform',
  /** Raise the variance: what it creates is a stock adjustment. */
  adjustmentCreate: 'inventory.stock_adjustment.create',
} as const;

/** docs/openapi.yaml StockVerificationCreate.notes maxLength. */
export const COUNT_NOTES_MAX = 1000;

/** `StockVerification` (docs/openapi.yaml): the fields read here. */
export interface VerificationDto {
  id: string;
  warehouseId: string;
  batchId: string;
  batchCode: string;
  cropId: string;
  grade: string;
  systemQtyKg: string;
  countedQtyKg: string;
  /** counted - system, signed. */
  varianceKg: string;
  status: string;
  notes: string | null;
  verifiedAt: string;
  adjustmentId: string | null;
  adjustmentStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
}

export type VerificationDisplay = 'PENDING_REVIEW' | 'MATCHED' | 'COMPLETED' | 'REJECTED' | 'DISPUTED';

export interface VerificationRow extends VerificationDto {
  cropName: string | null;
  systemGrams: number | null;
  countedGrams: number | null;
  varianceGrams: number | null;
  display: VerificationDisplay;
}

/**
 * BR-107 "RECONCILED" only means the variance is in the adjustment workflow, so a pending
 * adjustment (BR-37: someone else must approve) is still Pending Review.
 */
export function verificationDisplay(
  r: Pick<VerificationRow, 'status' | 'varianceGrams' | 'adjustmentStatus'>,
): VerificationDisplay {
  if (r.status === 'DISPUTED') return 'DISPUTED';
  if (r.varianceGrams === 0) return 'MATCHED';
  if (r.adjustmentStatus === 'APPROVED') return 'COMPLETED';
  if (r.adjustmentStatus === 'REJECTED') return 'REJECTED';
  return 'PENDING_REVIEW';
}

export function toVerificationRow(dto: VerificationDto, cropNames: ReadonlyMap<string, string>): VerificationRow {
  const varianceGrams = parseKgToGrams(dto.varianceKg);
  return {
    ...dto,
    cropName: cropNames.get(dto.cropId) ?? null,
    systemGrams: parseKgToGrams(dto.systemQtyKg),
    countedGrams: parseKgToGrams(dto.countedQtyKg),
    varianceGrams,
    display: verificationDisplay({ status: dto.status, varianceGrams, adjustmentStatus: dto.adjustmentStatus }),
  };
}

// ─── List ────────────────────────────────────────────────────────────────────

export interface VerificationListRequest {
  warehouseId?: string | undefined;
  hasVariance?: boolean | undefined;
  page: number;
  pageSize: number;
}

export function verificationListParams(r: VerificationListRequest): Record<string, string> {
  const out: Record<string, string> = {};
  if (r.warehouseId) out['warehouseId'] = r.warehouseId;
  if (r.hasVariance !== undefined) out['hasVariance'] = String(r.hasVariance);
  out['page'] = String(r.page);
  out['pageSize'] = String(r.pageSize);
  return out;
}

/** The next page of an offset list, or null when the last one is loaded. */
export function nextPageNumber(last: { page: number; pageSize: number; total: number; items: readonly unknown[] }): number | null {
  return last.items.length > 0 && last.page * last.pageSize < last.total ? last.page + 1 : null;
}

/** Offset pages shift when a count is recorded meanwhile, so a row can come twice. */
export function mergeById<T extends { id: string }>(loaded: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(loaded.map((i) => i.id));
  return [...loaded, ...next.filter((i) => !seen.has(i.id))];
}

// ─── Recording a count ───────────────────────────────────────────────────────

export interface CountBody {
  batchId: string;
  countedQtyKg: string;
  notes?: string;
}

export type CountDraftError = 'BATCH_REQUIRED' | 'COUNT_INVALID' | 'NOTES_TOO_LONG';
export type CountDraftResult = { ok: true; body: CountBody } | { ok: false; error: CountDraftError };

export function buildCountBody(d: { batchId: string; countedText: string; notes: string }): CountDraftResult {
  if (d.batchId === '') return { ok: false, error: 'BATCH_REQUIRED' };
  const counted = parseCountInput(d.countedText);
  if (counted === null) return { ok: false, error: 'COUNT_INVALID' };
  const notes = d.notes.trim();
  if (notes.length > COUNT_NOTES_MAX) return { ok: false, error: 'NOTES_TOO_LONG' };
  return { ok: true, body: { batchId: d.batchId, countedQtyKg: formatCountInput(counted), ...(notes === '' ? {} : { notes }) } };
}

export interface AttemptKeys {
  keyFor(slot: string, body: unknown): string;
  /** After a success: the same body sent again is a new write. */
  reset(slot: string): void;
}

/** One key per attempt (root CLAUDE.md 2.4): a retry of the same body reuses it, another body never does. */
export function createAttemptKeys(generate: () => string): AttemptKeys {
  const slots = new Map<string, { fingerprint: string; key: string }>();
  return {
    keyFor(slot, body) {
      const fingerprint = JSON.stringify(body);
      const held = slots.get(slot);
      if (held !== undefined && held.fingerprint === fingerprint) return held.key;
      const key = generate();
      slots.set(slot, { fingerprint, key });
      return key;
    },
    reset(slot) {
      slots.delete(slot);
    },
  };
}

function codeOf(err: unknown): string | undefined {
  const code = (err as { problem?: { code?: unknown } } | null)?.problem?.code;
  return typeof code === 'string' ? code : undefined;
}

export function isNotFound(err: unknown): boolean {
  return codeOf(err) === 'NOT_FOUND';
}

function actionMessage(err: unknown): string {
  switch (codeOf(err)) {
    case 'FORBIDDEN':
      return S.ERROR_FORBIDDEN;
    case 'STOCK_UNAVAILABLE':
      return S.ERROR_STOCK_UNAVAILABLE;
    case 'INVALID_STATE_TRANSITION':
      return S.ERROR_STATE;
    default:
      return errorMessage(err);
  }
}

/**
 * A count that got no answer cannot be told apart from another count of the same batch by reading
 * the list, so the held Idempotency-Key is what makes the retry record it once.
 */
export function recordCountError(err: unknown): { unknown: boolean; message: string } {
  const unknown = isOutcomeUnknown(err);
  return { unknown, message: unknown ? S.ERROR_COUNT_UNKNOWN : actionMessage(err) };
}

// ─── Raising the variance (BR-107 step 3) ────────────────────────────────────

/** Anything else the server answers 409 INVALID_STATE_TRANSITION. */
export function canRaiseAdjustment(
  can: (code: string) => boolean,
  r: Pick<VerificationRow, 'status' | 'varianceGrams' | 'adjustmentId'>,
): boolean {
  return (
    can(STOCK_CODES.adjustmentCreate) &&
    r.status === 'RECORDED' &&
    r.varianceGrams !== null &&
    r.varianceGrams !== 0 &&
    r.adjustmentId === null
  );
}

export interface RaiseDeps {
  post: () => Promise<unknown>;
  /** The count as stored now. */
  current: () => Promise<VerificationDto>;
}

export type RaiseOutcome =
  /** `count` is null when the write succeeded but the count could not be read again. */
  | { kind: 'done'; count: VerificationDto | null }
  | { kind: 'failed'; unknown: boolean; message: string };

/** The count's `adjustmentId` says whether the raise landed, so it is read before any second post. */
export async function performRaise(state: { unknown: boolean }, deps: RaiseDeps): Promise<RaiseOutcome> {
  if (state.unknown) {
    try {
      const count = await deps.current();
      if (count.adjustmentId !== null) return { kind: 'done', count };
    } catch {
      return { kind: 'failed', unknown: true, message: S.ERROR_RAISE_UNKNOWN };
    }
  }
  try {
    await deps.post();
  } catch (err) {
    const unknown = isOutcomeUnknown(err);
    if (unknown || codeOf(err) === 'INVALID_STATE_TRANSITION') {
      const count = await deps.current().catch(() => null);
      if (count !== null && count.adjustmentId !== null) return { kind: 'done', count };
    }
    return { kind: 'failed', unknown, message: unknown ? S.ERROR_RAISE_UNKNOWN : actionMessage(err) };
  }
  return { kind: 'done', count: await deps.current().catch(() => null) };
}
