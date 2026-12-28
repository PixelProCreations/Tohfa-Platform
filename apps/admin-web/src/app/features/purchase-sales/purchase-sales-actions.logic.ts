/**
 * Sales order pipeline actions (pack, mark ready, pickup OTP, cancel, issue, assign warehouse), no
 * Angular: test/purchase-sales-actions.logic.test.ts. The rules are the Super Admin mobile app's
 * (Dev: apps/mobile/src/roles/admin/screens/warehouse/orders/{mappers,orderActions}.ts).
 *
 * WHY a write is more than one call: a request that times out may still have been applied. After an
 * unknown outcome (no answer, 5xx) the order is re-read, and a status already past the action counts
 * as done; if the re-read fails too, the next attempt re-reads before it posts. A 409 on the status is
 * re-read as well, as it is what a repeat of a landed write can return. Every other refusal is shown
 * as it is: nothing is re-sent behind the admin's back, so a wrong OTP never costs two attempts.
 */
import { errorMessage } from '../customers/customers.logic';
import { UUID_RE, gradeLabel, produceLabel, qtyLabel, textOrDash, type OrderFulfilment } from './purchase-sales.logic';
import { PS_STRINGS } from './purchase-sales.strings';

const S = PS_STRINGS.ACT;

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

export const ORDER_PACK_PERMISSION = 'order.mark_packed';
export const ORDER_DISPATCH_PERMISSION = 'order.dispatch';
export const ORDER_OTP_PERMISSION = 'order.pickup_otp.verify';
export const ORDER_CANCEL_PERMISSION = 'order.cancel';
export const ORDER_ASSIGN_PERMISSION = 'order.warehouse.assign';
export const ORDER_ISSUE_PERMISSION = 'warehouse.issue.manage';

export type PermissionCheck = (code: string) => boolean;

// ─── Contract limits (docs/openapi.yaml) ─────────────────────────────────────

export const PICKUP_OTP_LENGTH = 4;
export const CANCEL_REASON_MAX = 500;
export const ISSUE_TYPE_MAX = 100;
export const ISSUE_DESCRIPTION_MAX = 4000;
export const ASSIGN_REASON_MAX = 300;

// ─── What the order offers ───────────────────────────────────────────────────

export type OrderAction = 'pack' | 'markReady' | 'verifyOtp' | 'assign' | 'cancel' | 'reportIssue';
export type NextOrderAction = 'pack' | 'markReady' | 'verifyOtp';

/** Delivery orders get nothing after packing: mobile offers pickup only (BR-21). */
export function nextOrderAction(order: { status: string; fulfilment: OrderFulfilment }, can: PermissionCheck): NextOrderAction | null {
  switch (order.status) {
    case 'CONFIRMED':
      return can(ORDER_PACK_PERMISSION) ? 'pack' : null;
    case 'PACKED':
      return order.fulfilment === 'pickup' && can(ORDER_DISPATCH_PERMISSION) ? 'markReady' : null;
    case 'READY_FOR_PICKUP':
      return can(ORDER_OTP_PERMISSION) ? 'verifyOtp' : null;
    default:
      return null;
  }
}

/** openapi assign-warehouse: CONFIRMED / PENDING_PAYMENT only (BR-27), never a counter sale (BR-85i). */
export function canAssignWarehouse(order: { status: string; channel: string }, can: PermissionCheck): boolean {
  return (
    can(ORDER_ASSIGN_PERMISSION) &&
    (order.status === 'CONFIRMED' || order.status === 'PENDING_PAYMENT') &&
    order.channel !== 'DIRECT' &&
    order.channel !== 'MARKET'
  );
}

// ─── Has it already happened? ────────────────────────────────────────────────

export interface OrderSnapshot {
  status: string;
  warehouseId: string;
}

/** The statuses an order can be in once each action has landed (it may have moved further since). */
const LANDED: Readonly<Record<OrderAction, readonly string[]>> = {
  pack: ['PACKED', 'READY_FOR_PICKUP', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP'],
  markReady: ['READY_FOR_PICKUP', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP'],
  verifyOtp: ['PICKED_UP', 'DELIVERED'],
  cancel: ['CANCELLED'],
  // Neither moves the status: an assignment shows in the warehouse, an issue nowhere on the order.
  assign: [],
  reportIssue: [],
};

export function actionLanded(action: OrderAction, order: OrderSnapshot, targetWarehouseId?: string): boolean {
  if (action === 'assign') return targetWarehouseId !== undefined && order.warehouseId === targetWarehouseId;
  return LANDED[action].includes(order.status);
}

// ─── Errors ──────────────────────────────────────────────────────────────────

function codeOf(err: unknown): string | undefined {
  const code = (err as { problem?: { code?: unknown } } | null)?.problem?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Anything but a 4xx answer: no answer at all, or a 5xx a gateway may send after the commit. */
export function isOutcomeUnknown(err: unknown): boolean {
  const e = err as { problem?: { status?: unknown }; status?: unknown } | null;
  const status = e?.problem?.status ?? e?.status;
  return !(typeof status === 'number' && status >= 400 && status < 500);
}

/** The server answers INVALID_STATE_TRANSITION (openapi); ORDER_NOT_CANCELLABLE is tolerated for an older server. */
function isStateConflict(err: unknown): boolean {
  const code = codeOf(err);
  return code === 'INVALID_STATE_TRANSITION' || code === 'ORDER_NOT_CANCELLABLE';
}

/** OTP_INVALID's `meta.remainingAttempts`, or null. */
export function otpAttemptsLeft(err: unknown): number | null {
  const left = (err as { problem?: { meta?: { remainingAttempts?: unknown } } } | null)?.problem?.meta?.remainingAttempts;
  return typeof left === 'number' && Number.isSafeInteger(left) && left >= 0 ? left : null;
}

// ─── Running a write ─────────────────────────────────────────────────────────

export interface ActionState {
  /** The last attempt failed in a way that may still have written it. */
  unknown: boolean;
}
export const INITIAL_ACTION_STATE: ActionState = { unknown: false };

export interface ActionDeps<T> {
  /** The write, carrying the attempt's Idempotency-Key. */
  post: () => Promise<T>;
  /** The order as stored now (GET /admin/orders/{id}). */
  current: () => Promise<OrderSnapshot>;
}

export interface ActionFailure {
  state: ActionState;
  stage: 'post' | 'verify';
  error: unknown;
}

export type ActionOutcome<T> =
  /** `response` is null when a re-read, not the write's own answer, showed it landed. */
  { kind: 'done'; response: T | null; state: ActionState } | ({ kind: 'failed' } & ActionFailure);

export async function performOrderAction<T>(
  initial: ActionState,
  action: OrderAction,
  deps: ActionDeps<T>,
  targetWarehouseId?: string,
): Promise<ActionOutcome<T>> {
  // Nothing on the order shows an issue; its Idempotency-Key alone makes the retry safe (BR-118).
  const readable = action !== 'reportIssue';

  if (initial.unknown && readable) {
    let order: OrderSnapshot;
    try {
      order = await deps.current();
    } catch (error) {
      return { kind: 'failed', state: initial, stage: 'verify', error };
    }
    if (actionLanded(action, order, targetWarehouseId)) return { kind: 'done', response: null, state: INITIAL_ACTION_STATE };
  }

  try {
    return { kind: 'done', response: await deps.post(), state: INITIAL_ACTION_STATE };
  } catch (error) {
    const unknown = isOutcomeUnknown(error);
    if (readable && (unknown || isStateConflict(error))) {
      try {
        if (actionLanded(action, await deps.current(), targetWarehouseId)) {
          return { kind: 'done', response: null, state: INITIAL_ACTION_STATE };
        }
      } catch {
        // The re-read failed as well; the outcome stays as unknown as the write's.
      }
    }
    return { kind: 'failed', state: { unknown }, stage: 'post', error };
  }
}

export function orderActionError(action: OrderAction, failure: ActionFailure): string {
  if (failure.state.unknown) return action === 'reportIssue' ? S.ERROR.UNKNOWN_ISSUE : S.ERROR.UNKNOWN;
  switch (codeOf(failure.error)) {
    case 'OTP_INVALID': {
      const left = otpAttemptsLeft(failure.error);
      if (left === null) return S.ERROR.OTP_INVALID;
      return left === 0 ? S.ERROR.OTP_LOCKED : S.ERROR.OTP_LEFT(left);
    }
    case 'OTP_LOCKED':
      return S.ERROR.OTP_LOCKED;
    case 'ORDER_NOT_CANCELLABLE':
      return S.ERROR.NOT_CANCELLABLE;
    case 'INVALID_STATE_TRANSITION':
      return action === 'cancel' ? S.ERROR.NOT_CANCELLABLE : S.ERROR.STATE;
    case 'COUNTER_SALE_NOT_REASSIGNABLE':
      return S.ERROR.COUNTER_SALE;
    default:
      return errorMessage(failure.error);
  }
}

// ─── Idempotency keys ────────────────────────────────────────────────────────

export interface ActionKeyRing {
  keyFor(orderId: string, action: OrderAction, body: unknown): string;
  /** After a success: the same body sent again is a new write. */
  reset(orderId: string, action: OrderAction): void;
}

/** One key per attempt (root CLAUDE.md 2.4): a retry of the same body reuses it, another body never does. */
export function createActionKeyRing(generate: () => string): ActionKeyRing {
  const slots = new Map<string, { fingerprint: string; key: string }>();
  return {
    keyFor(orderId, action, body) {
      const slot = `${orderId}:${action}`;
      const fingerprint = JSON.stringify(body);
      const held = slots.get(slot);
      if (held !== undefined && held.fingerprint === fingerprint) return held.key;
      const key = generate();
      slots.set(slot, { fingerprint, key });
      return key;
    },
    reset(orderId, action) {
      slots.delete(`${orderId}:${action}`);
    },
  };
}

// ─── Request bodies (null: not sendable) ─────────────────────────────────────

export interface PackedLine {
  orderItemId: string;
  fulfilledQtyKg: string;
}
export interface PackOrderBody {
  packedLines?: PackedLine[];
}
export interface VerifyOtpBody {
  otp: string;
  podPhotoUrl?: string;
}
export interface CancelOrderBody {
  reason: string;
}
export interface OrderIssueBody {
  issueType: string;
  description: string;
  lineItemIds?: string[];
}
export interface AssignWarehouseBody {
  warehouseId: string;
  reason?: string;
}
/** openapi requires only `issueNumber`; the server also sends the id and status. */
export interface OrderIssueResponse {
  id?: string;
  issueNumber: string;
  status?: string;
}

export function isPickupOtp(otp: string): boolean {
  return /^[0-9]{4}$/.test(otp);
}

export function packOrderBody(lines: readonly PackedLine[] = []): PackOrderBody {
  return lines.length === 0 ? {} : { packedLines: [...lines] };
}

export function verifyOtpBody(otp: string): VerifyOtpBody | null {
  return isPickupOtp(otp) ? { otp } : null;
}

export function cancelOrderBody(reason: string): CancelOrderBody | null {
  const text = reason.trim();
  return text === '' || text.length > CANCEL_REASON_MAX ? null : { reason: text };
}

/** The endpoint has no field for the item or quantity, so (as on mobile) they are lines of the description. */
export function issueBody(input: { issueType: string; description: string; item: string; qty: string }): OrderIssueBody | null {
  const text = input.description.trim();
  if (text === '' || input.issueType === '' || input.issueType.length > ISSUE_TYPE_MAX) return null;
  const lines = [text];
  if (input.item.trim() !== '') lines.push(S.ISSUE.SENT_ITEM(input.item.trim()));
  if (input.qty.trim() !== '') lines.push(S.ISSUE.SENT_QTY(input.qty.trim()));
  const description = lines.join('\n');
  return description.length > ISSUE_DESCRIPTION_MAX ? null : { issueType: input.issueType, description };
}

export function assignWarehouseBody(warehouseId: string, reason: string): AssignWarehouseBody | null {
  const text = reason.trim();
  if (!UUID_RE.test(warehouseId) || text.length > ASSIGN_REASON_MAX) return null;
  return text === '' ? { warehouseId } : { warehouseId, reason: text };
}

// ─── Stock check ─────────────────────────────────────────────────────────────

export interface StockLineView {
  key: string;
  name: string;
  ordered: string;
  onShelf: string;
  reserved: string;
  available: string;
  shortage: string;
  short: boolean;
}

export interface StockCheckView {
  insufficient: boolean;
  lines: StockLineView[];
}

/**
 * GET .../stock-check. The server decides every figure and status; nothing is recomputed here.
 * Shape: `{status, lines[]}` (openapi checkOrderStock, the server's stockCheckResponseSchema and mobile). Undefined for any other shape, so it can never read as "in stock".
 */
export function parseStockCheck(body: unknown): StockCheckView | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { status, lines } = body as { status?: unknown; lines?: unknown };
  if ((status !== 'AVAILABLE' && status !== 'INSUFFICIENT') || !Array.isArray(lines)) return undefined;
  const views = (lines as Record<string, unknown>[]).map((line, index): StockLineView => {
    const crop = typeof line['cropName'] === 'string' ? line['cropName'] : null;
    const grade = typeof line['grade'] === 'string' ? line['grade'] : null;
    return {
      key: typeof line['orderItemId'] === 'string' ? line['orderItemId'] : String(index),
      name: crop === null ? textOrDash(gradeLabel(grade)) : produceLabel(crop, grade),
      ordered: qtyLabel(line['orderedKg']),
      onShelf: qtyLabel(line['availableStockKg']),
      reserved: qtyLabel(line['reservedKg']),
      available: qtyLabel(line['availableKg']),
      shortage: qtyLabel(line['shortageKg']),
      short: line['status'] !== 'IN_STOCK',
    };
  });
  return { insufficient: status === 'INSUFFICIENT' || views.some((l) => l.short), lines: views };
}
