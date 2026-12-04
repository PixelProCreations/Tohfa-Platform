/**
 * Pure logic for the single-payout lifecycle screens (Accounts & Finance, designs 37, 38, 44–56, 64):
 * status transitions, form validation, money formatting in integer paise, and the in-memory store
 * the mock service wraps. No Angular here, so `node --test` can exercise it directly.
 *
 * Status vocabulary. The designs draw seven states; the API's `PayoutStatus` has REQUESTED,
 * PENDING_APPROVAL, APPROVED, PROCESSING, PAID, FAILED, REVERSED. AWAITING_APPROVAL maps to
 * PENDING_APPROVAL; SETTLED and REJECTED have no API value yet (spec gap, see the service header).
 */
import { format, fromPaise } from '@tohfa/shared-types';

export type PayoutRequestStatus =
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'PROCESSING'
  | 'PAID'
  | 'SETTLED'
  | 'FAILED'
  | 'REJECTED';

/** One screen of the lifecycle; also the last route segment (`details` is the bare `/:id`). */
export type PayoutStage =
  | 'review'
  | 'details'
  | 'pay'
  | 'failure'
  | 'processing'
  | 'settlement'
  | 'settled'
  | 'settlement-details';

export type PayoutAction = 'approve' | 'reject' | 'process' | 'retry' | 'markPaid' | 'settle';

/** The UI's paymentMethod select values (design 46 / 47). */
export type PaymentMethodId = 'BANK_TRANSFER' | 'UPI' | 'IMPS';

const TRANSITIONS: Readonly<Record<PayoutAction, { from: PayoutRequestStatus; to: PayoutRequestStatus }>> = {
  approve: { from: 'AWAITING_APPROVAL', to: 'APPROVED' },
  reject: { from: 'AWAITING_APPROVAL', to: 'REJECTED' },
  process: { from: 'APPROVED', to: 'PROCESSING' },
  retry: { from: 'FAILED', to: 'PROCESSING' },
  markPaid: { from: 'PROCESSING', to: 'PAID' },
  settle: { from: 'PAID', to: 'SETTLED' },
};

/** The status an action moves to, or null when the action is not allowed from `status`. */
export function nextStatus(status: PayoutRequestStatus, action: PayoutAction): PayoutRequestStatus | null {
  const t = TRANSITIONS[action];
  return t.from === status ? t.to : null;
}

const HOME: Readonly<Record<PayoutRequestStatus, PayoutStage>> = {
  AWAITING_APPROVAL: 'review',
  REJECTED: 'review',
  APPROVED: 'details',
  PROCESSING: 'processing',
  PAID: 'settlement',
  SETTLED: 'settled',
  FAILED: 'failure',
};

/** The screen a payout in `status` belongs on. */
export function homeStage(status: PayoutRequestStatus): PayoutStage {
  return HOME[status];
}

/** The statuses in which a screen's own action (or read-only content) applies. */
const STAGE_STATUS: Readonly<Record<PayoutStage, readonly PayoutRequestStatus[]>> = {
  review: ['AWAITING_APPROVAL'],
  details: ['APPROVED'],
  pay: ['APPROVED'],
  failure: ['FAILED'],
  processing: ['PROCESSING'],
  settlement: ['PAID'],
  settled: ['SETTLED'],
  'settlement-details': ['SETTLED'],
};

export function stageAllows(stage: PayoutStage, status: PayoutRequestStatus): boolean {
  return STAGE_STATUS[stage].includes(status);
}

/**
 * MOCK ONLY: an id the store has not seen opens in the status its first screen was drawn in, so
 * every route is reachable directly (from the dues list, a bookmark) and then continues the flow.
 */
export function seedStatusFor(stage: PayoutStage): PayoutRequestStatus {
  const first = STAGE_STATUS[stage][0];
  return first ?? 'AWAITING_APPROVAL';
}

/** Router commands for a stage of payout `id`. */
export function stagePath(id: string, stage: PayoutStage): string[] {
  return stage === 'details' ? ['/payouts/request', id] : ['/payouts/request', id, stage];
}

// ---------------------------------------------------------------------------------------------
// BR-31: approval authority
// ---------------------------------------------------------------------------------------------

export type ApprovalPermission = 'payout.approve_above_10k' | 'payout.farmer.initiate';

/**
 * BR-31 / BR-31c: above `system_config.payout_dual_approval_threshold` (strictly greater) the
 * payout needs the Super Admin's `payout.approve_above_10k`; at or below it the initiator's
 * `payout.farmer.initiate` is enough. The threshold is passed in, never a constant here.
 */
export function requiredApprovalPermission(amountPaise: number, thresholdPaise: number): ApprovalPermission {
  return amountPaise > thresholdPaise ? 'payout.approve_above_10k' : 'payout.farmer.initiate';
}

/** BR-31b: the initiator may never approve their own payout. */
export function isSameActor(initiatorId: string, approverId: string): boolean {
  return initiatorId === approverId;
}

// ---------------------------------------------------------------------------------------------
// Money (integer paise) and formatting
// ---------------------------------------------------------------------------------------------

/** Sum integer paise. Throws on a non-integer, so a float can never sneak into a total. */
export function sumPaise(amounts: readonly number[]): number {
  let total = 0;
  for (const a of amounts) {
    if (!Number.isInteger(a)) throw new RangeError(`paise must be an integer, received ${String(a)}`);
    total += a;
  }
  return total;
}

/**
 * ₹ with Indian grouping via the shared `Money` formatter. The designs print whole amounts both as
 * "₹18,500" and "₹12,600.00"; `withPaise` picks the second. Non-whole amounts always show paise.
 */
export function formatRupees(paise: number, withPaise = false): string {
  const text = format(fromPaise(paise));
  return withPaise || paise % 100 !== 0 ? text : text.slice(0, -3);
}

/** BR-53: only the last 4 digits ever reach the screen, whatever is passed in. */
export function maskAccount(digits: string, style: 'dots' | 'stars'): string {
  const last4 = digits.slice(-4);
  return style === 'dots' ? `•••• ${last4}` : `******${last4}`;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `YYYY-MM-DD` → "14 Oct 2026" (the designs' date style). Empty in, empty out. */
export function formatDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return DATE_FORMAT.format(new Date(`${iso}T00:00:00Z`));
}

/** Today as `YYYY-MM-DD` in IST (the platform's business timezone). */
export function todayIst(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
}

/** The "41 / 250" counter under remark fields. */
export const REMARKS_MAX = 250;
/** `approvePayout`'s `note` maxLength in docs/openapi.yaml. */
export const DECISION_NOTE_MAX = 500;

export function remarksCounter(text: string, max = REMARKS_MAX): string {
  return `${text.length} / ${max}`;
}

/** "TXN78543026" → "TXN78543027": a retry is sent under a new transaction reference (design 37). */
export function nextTxnReference(previous: string): string {
  const match = /^(.*?)(\d+)$/.exec(previous);
  if (!match) return `${previous}-1`;
  const prefix = match[1] ?? '';
  const digits = match[2] ?? '0';
  const next = String(Number(digits) + 1).padStart(digits.length, '0');
  return `${prefix}${next}`;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

export type FieldError = 'REQUIRED' | 'FORMAT' | 'FUTURE' | 'TOO_LONG' | 'BEFORE_PAYMENT' | 'INCOMPLETE';

/** Bank / provider references: letters, digits and hyphens, 6–30 characters. */
const REFERENCE_RE = /^[A-Za-z0-9-]{6,30}$/;

export type MarkPaidDraft = {
  method: string;
  reference: string;
  /** `YYYY-MM-DD` */
  paymentDate: string;
  remarks: string;
};

export type MarkPaidErrors = Partial<Record<keyof MarkPaidDraft, FieldError>>;

/** Process Payout form (design 47): method, reference and date are required; remarks optional. */
export function validateMarkPaid(draft: MarkPaidDraft, today: string): MarkPaidErrors {
  const errors: MarkPaidErrors = {};
  if (!draft.method) errors.method = 'REQUIRED';
  const ref = draft.reference.trim();
  if (!ref) errors.reference = 'REQUIRED';
  else if (!REFERENCE_RE.test(ref)) errors.reference = 'FORMAT';
  if (!draft.paymentDate) errors.paymentDate = 'REQUIRED';
  else if (draft.paymentDate > today) errors.paymentDate = 'FUTURE';
  if (draft.remarks.length > REMARKS_MAX) errors.remarks = 'TOO_LONG';
  return errors;
}

export type SettlementDraft = {
  /** The four Settlement Checklist ticks (design 49), in order. */
  checks: readonly boolean[];
  confirmationDate: string;
  utr: string;
  remarks: string;
};

export type SettlementErrors = Partial<Record<keyof SettlementDraft, FieldError>>;

/** Settlement Reconciliation (designs 49–50): every check ticked and every field filled. */
export function validateSettlement(draft: SettlementDraft, paymentDate: string, today: string): SettlementErrors {
  const errors: SettlementErrors = {};
  if (draft.checks.length === 0 || draft.checks.some((c) => !c)) errors.checks = 'INCOMPLETE';
  if (!draft.confirmationDate) errors.confirmationDate = 'REQUIRED';
  else if (draft.confirmationDate > today) errors.confirmationDate = 'FUTURE';
  else if (paymentDate && draft.confirmationDate < paymentDate) errors.confirmationDate = 'BEFORE_PAYMENT';
  const utr = draft.utr.trim();
  if (!utr) errors.utr = 'REQUIRED';
  else if (!REFERENCE_RE.test(utr)) errors.utr = 'FORMAT';
  if (!draft.remarks.trim()) errors.remarks = 'REQUIRED';
  else if (draft.remarks.length > REMARKS_MAX) errors.remarks = 'TOO_LONG';
  return errors;
}

export function canSettle(draft: SettlementDraft, paymentDate: string, today: string): boolean {
  return Object.keys(validateSettlement(draft, paymentDate, today)).length === 0;
}

/** A rejection must carry the review remarks the requester is notified with (design 56). */
export function validateRejection(remarks: string): 'REQUIRED' | 'TOO_LONG' | null {
  if (!remarks.trim()) return 'REQUIRED';
  if (remarks.length > DECISION_NOTE_MAX) return 'TOO_LONG';
  return null;
}

// ---------------------------------------------------------------------------------------------
// In-memory store (mock only; the service wraps it)
// ---------------------------------------------------------------------------------------------

export type PayoutCommand =
  | { action: 'approve'; note: string }
  | { action: 'reject'; note: string }
  | { action: 'process'; method: PaymentMethodId; remarks: string }
  | { action: 'retry' }
  | { action: 'markPaid'; paid: MarkPaidDraft }
  | { action: 'settle'; settlement: SettlementDraft };

export type PayoutState = {
  id: string;
  status: PayoutRequestStatus;
  decisionNote: string;
  /** Chosen on Individual Payment (design 46). */
  method: PaymentMethodId;
  paymentRemarks: string;
  /** Saved by "Save as Draft" on Payout Processing (design 47). */
  paidDraft: MarkPaidDraft | null;
  paid: MarkPaidDraft | null;
  settlement: SettlementDraft | null;
  /** The new transaction reference a retry is sent under (design 37). */
  retryReference: string | null;
};

export type TransitionRecord = { action: PayoutAction; from: PayoutRequestStatus; to: PayoutRequestStatus };

export type ApplyResult =
  | { ok: true; state: PayoutState }
  | { ok: false; error: 'INVALID_STATE_TRANSITION' | 'VALIDATION_FAILED' | 'IDEMPOTENCY_KEY_REUSED' | 'NOT_FOUND' };

export class PayoutRequestStore {
  /** @param failedReference the reference of the failed attempt a first retry follows (design 37). */
  constructor(private readonly failedReference = '') {}

  private readonly states = new Map<string, PayoutState>();
  private readonly log = new Map<string, TransitionRecord[]>();
  /** Idempotency-Key → (request fingerprint, original result): BR-72's replay contract. */
  private readonly replays = new Map<string, { fingerprint: string; result: ApplyResult }>();

  /** The payout's state; an unseen id is created in the status `stage` was designed for. */
  open(id: string, stage: PayoutStage): PayoutState {
    const existing = this.states.get(id);
    if (existing) return existing;
    const created: PayoutState = {
      id,
      status: seedStatusFor(stage),
      decisionNote: '',
      method: 'BANK_TRANSFER',
      paymentRemarks: '',
      paidDraft: null,
      paid: null,
      settlement: null,
      retryReference: null,
    };
    this.states.set(id, created);
    return created;
  }

  history(id: string): readonly TransitionRecord[] {
    return this.log.get(id) ?? [];
  }

  saveDraft(id: string, draft: MarkPaidDraft): PayoutState | null {
    const state = this.states.get(id);
    if (!state) return null;
    const next = { ...state, paidDraft: { ...draft } };
    this.states.set(id, next);
    return next;
  }

  apply(id: string, command: PayoutCommand, idempotencyKey: string, today: string = todayIst()): ApplyResult {
    const fingerprint = `${id}:${JSON.stringify(command)}`;
    const replay = this.replays.get(idempotencyKey);
    if (replay) {
      return replay.fingerprint === fingerprint ? replay.result : { ok: false, error: 'IDEMPOTENCY_KEY_REUSED' };
    }
    const result = this.transition(id, command, today);
    // A refused attempt leaves no claim (BR-72), so the user can fix the form and resubmit.
    if (result.ok) this.replays.set(idempotencyKey, { fingerprint, result });
    return result;
  }

  private transition(id: string, command: PayoutCommand, today: string): ApplyResult {
    const state = this.states.get(id);
    if (!state) return { ok: false, error: 'NOT_FOUND' };
    const to = nextStatus(state.status, command.action);
    if (to === null) return { ok: false, error: 'INVALID_STATE_TRANSITION' };

    let next: PayoutState = { ...state, status: to };
    switch (command.action) {
      case 'approve':
        next = { ...next, decisionNote: command.note };
        break;
      case 'reject':
        if (validateRejection(command.note) !== null) return { ok: false, error: 'VALIDATION_FAILED' };
        next = { ...next, decisionNote: command.note };
        break;
      case 'process':
        if (command.remarks.length > REMARKS_MAX) return { ok: false, error: 'VALIDATION_FAILED' };
        next = { ...next, method: command.method, paymentRemarks: command.remarks };
        break;
      case 'retry':
        next = {
          ...next,
          retryReference: nextTxnReference(state.retryReference ?? this.failedReference),
        };
        break;
      case 'markPaid':
        if (Object.keys(validateMarkPaid(command.paid, today)).length > 0) {
          return { ok: false, error: 'VALIDATION_FAILED' };
        }
        next = { ...next, paid: { ...command.paid }, paidDraft: null };
        break;
      case 'settle': {
        const paymentDate = state.paid?.paymentDate ?? '';
        if (!canSettle(command.settlement, paymentDate, today)) return { ok: false, error: 'VALIDATION_FAILED' };
        next = { ...next, settlement: { ...command.settlement, checks: [...command.settlement.checks] } };
        break;
      }
    }
    this.states.set(id, next);
    this.log.set(id, [...this.history(id), { action: command.action, from: state.status, to }]);
    return { ok: true, state: next };
  }
}
