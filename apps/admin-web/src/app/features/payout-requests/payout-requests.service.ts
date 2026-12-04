/**
 * Single-payout lifecycle (Accounts & Finance designs 37, 38, 44–56, 64) — currently served from
 * MOCK DATA (payout-requests.mock.ts) through an in-memory store (payout-requests.logic.ts
 * `PayoutRequestStore`). No HttpClient call is made.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `get`         → `GET  /admin/payouts/{id}`            (getPayoutDetail, `payout.view`, BR-63)
 * - `approve`     → `POST /admin/payouts/{id}/approve`    (approvePayout, `payout.approve_above_10k`,
 *                   `Idempotency-Key` required, body `{ note }`, BR-31 / BR-72)
 * - `config`      → `system_config.payout_dual_approval_threshold` (BR-31c; no read endpoint yet)
 *
 * SPEC GAPS between the designs and the API — the mock fills them, the API cannot yet:
 * 1. Reject: no `POST /admin/payouts/{id}/reject`, and no REJECTED value in `PayoutStatus`.
 * 2. Process / Mark as Paid / Settle / Retry: no endpoints. `PayoutStatus` has PROCESSING, PAID,
 *    FAILED but no SETTLED; no settlement reference, bank-confirmation date or reconciliation
 *    remarks fields; no "draft" save of the Process Payout form.
 * 3. Permissions: rbac.json has no payout reject / process / mark-paid / settle / retry codes. The
 *    screens use `payout.farmer.initiate` (closest: the finance-side initiation code) for them.
 * 4. Documents (supporting docs, payment proof, settlement confirmation), the payment receipt
 *    (RCPT-…), payout timeline / audit events beyond BR-63's, failure attempts and batch references
 *    have no endpoints.
 * 5. Two sample payouts: the designs show PY-0002 (Kumar, Rs 12,600) on the approval-side screens
 *    and PAY-2026-00128 (Ramesh Kumar, Rs 18,500) on the finance-side ones; one `PayoutDetail`
 *    replaces both. Bank account digits also differ between designs; only last-4 is kept (BR-53).
 */
import { Injectable } from '@angular/core';
import { of, throwError, type Observable } from 'rxjs';
import {
  PayoutRequestStore,
  type MarkPaidDraft,
  type PayoutCommand,
  type PayoutStage,
  type PayoutState,
} from './payout-requests.logic';
import { MOCK_FARMER_PAYOUT, MOCK_PAYOUT_REQUEST, MOCK_SYSTEM_CONFIG } from './payout-requests.mock';

export type PayoutRequestView = {
  state: PayoutState;
  request: typeof MOCK_PAYOUT_REQUEST;
  payout: typeof MOCK_FARMER_PAYOUT;
};

export type PayoutConfig = { payoutDualApprovalThresholdPaise: number };

@Injectable({ providedIn: 'root' })
export class PayoutRequestsService {
  private readonly store = new PayoutRequestStore(MOCK_PAYOUT_REQUEST.failure.originalReference);

  /** Any id returns the design's payout; an unseen id starts in the status `stage` was drawn in. */
  get(id: string, stage: PayoutStage): Observable<PayoutRequestView> {
    return of(this.view(this.store.open(id, stage)));
  }

  config(): Observable<PayoutConfig> {
    return of({ ...MOCK_SYSTEM_CONFIG });
  }

  approve(id: string, note: string, idempotencyKey: string): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'approve', note }, idempotencyKey);
  }

  reject(id: string, note: string, idempotencyKey: string): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'reject', note }, idempotencyKey);
  }

  process(
    id: string,
    body: { method: PayoutState['method']; remarks: string },
    idempotencyKey: string,
  ): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'process', ...body }, idempotencyKey);
  }

  retry(id: string, idempotencyKey: string): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'retry' }, idempotencyKey);
  }

  markPaid(id: string, paid: MarkPaidDraft, idempotencyKey: string): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'markPaid', paid }, idempotencyKey);
  }

  settle(
    id: string,
    settlement: Extract<PayoutCommand, { action: 'settle' }>['settlement'],
    idempotencyKey: string,
  ): Observable<PayoutRequestView> {
    return this.apply(id, { action: 'settle', settlement }, idempotencyKey);
  }

  saveDraft(id: string, draft: MarkPaidDraft): Observable<PayoutRequestView> {
    const state = this.store.saveDraft(id, draft);
    return state ? of(this.view(state)) : throwError(() => new Error('NOT_FOUND'));
  }

  private apply(id: string, command: PayoutCommand, key: string): Observable<PayoutRequestView> {
    const result = this.store.apply(id, command, key);
    return result.ok ? of(this.view(result.state)) : throwError(() => new Error(result.error));
  }

  private view(state: PayoutState): PayoutRequestView {
    return { state, request: MOCK_PAYOUT_REQUEST, payout: MOCK_FARMER_PAYOUT };
  }
}

/** A fresh Idempotency-Key per user action (BR-72); a double click reuses the one in flight. */
export function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
