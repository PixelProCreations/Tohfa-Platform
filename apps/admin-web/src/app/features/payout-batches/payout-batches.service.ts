/**
 * Accounts & Finance dues, payout batches, payout list and transactions — currently served from
 * MOCK DATA (payout-batches.mock.ts). No HttpClient. The method shapes are those an HTTP client of
 * docs/openapi.yaml would have, so reconnecting is a change to this one file:
 * - `dues` / `duesSummary` → `GET /admin/payouts/dues` (`payout.dues.view`) + `GET /admin/payouts`
 *   (`payout.view`) for the requested payouts and their status.
 * - `eligible`            → `GET /admin/payouts/dues` filtered to verified bank destinations (BR-53).
 * - `submit`              → one `POST /admin/payouts` per selected payout (`payout.farmer.initiate`,
 *   `Idempotency-Key` required, BR-72); payouts above the threshold go `PENDING_APPROVAL` (BR-31).
 * - `process` / `complete` → `POST /admin/payouts/{id}/approve` and the gateway callbacks.
 * - `batches` / `batch`   → no endpoint (spec gap 1).
 * - `transactions`        → `GET /admin/payouts` (`payout.view`).
 *
 * SPEC GAPS between the designs and docs/openapi.yaml + docs/rbac.json:
 * 1. There is no payout BATCH resource (create, list, detail, report) and no rbac code to create
 *    one; the wizard is guarded with `payout.farmer.initiate`, the list/detail with `payout.view`.
 * 2. No dues summary endpoint for the four KPI tiles of design 57.
 * 3. No transaction/settlement reference (TXN…, SET-…) on the payout schema.
 * 4. No farmer bank-account verification state on the dues rows.
 */
import { Injectable, computed, signal } from '@angular/core';
import { of, type Observable } from 'rxjs';
import {
  batchSummary,
  selectedRows,
  type BatchDetail,
  type BatchFarmer,
  type BatchRow,
  type DueRow,
  type EligiblePayout,
  type FarmerPayoutStatus,
  type TxnRow,
} from './payout-batches.logic';
import {
  MOCK_BATCHES,
  MOCK_DRAFT_BATCH_NUMBER,
  MOCK_DRAFT_SELECTION,
  MOCK_DUES,
  MOCK_DUES_SUMMARY,
  MOCK_ELIGIBLE,
  MOCK_PAYOUT_ACCOUNT,
  MOCK_SUBMITTED_AT,
  MOCK_SUBMITTED_BY,
  MOCK_TXNS,
  mockBatchDetail,
} from './payout-batches.mock';

/** Where the draft batch is in the five-step wizard. */
export type WizardStage = 'DRAFT' | 'SUBMITTED' | 'PROCESSING' | 'COMPLETED';

@Injectable({ providedIn: 'root' })
export class PayoutBatchesService {
  // ------------------------------------------------------------------ reads

  dues(): Observable<readonly DueRow[]> {
    return of(MOCK_DUES);
  }

  duesSummary(): Observable<typeof MOCK_DUES_SUMMARY> {
    return of(MOCK_DUES_SUMMARY);
  }

  eligible(): Observable<readonly EligiblePayout[]> {
    return of(MOCK_ELIGIBLE);
  }

  batches(): Observable<readonly BatchRow[]> {
    return of(MOCK_BATCHES);
  }

  batch(id: string): Observable<BatchDetail | null> {
    return of(mockBatchDetail(id));
  }

  transactions(): Observable<readonly TxnRow[]> {
    return of(MOCK_TXNS);
  }

  readonly payoutAccount = MOCK_PAYOUT_ACCOUNT;

  // ------------------------------------------------------------------ wizard store
  // One in-memory draft shared by the five wizard screens, so the selection survives navigation.

  readonly batchNumber = MOCK_DRAFT_BATCH_NUMBER;
  readonly submittedBy = MOCK_SUBMITTED_BY;
  readonly selection = signal<readonly string[]>(MOCK_DRAFT_SELECTION);
  readonly reviewed = signal(false);
  readonly stage = signal<WizardStage>('DRAFT');
  readonly submittedAt = signal<string | null>(null);

  readonly selected = computed(() => selectedRows(MOCK_ELIGIBLE, this.selection()));
  readonly summary = computed(() => batchSummary(MOCK_ELIGIBLE, this.selection()));

  /** The draft's farmers as batch rows, with the payout status for the current stage. */
  readonly farmers = computed<BatchFarmer[]>(() => {
    const status: FarmerPayoutStatus = this.stage() === 'COMPLETED' ? 'COMPLETED' : 'PENDING';
    return this.selected().map((r) => ({
      payoutId: r.id,
      farmerName: r.farmerName,
      farmerCode: r.farmerCode,
      purchaseOrder: r.purchaseOrder,
      amount: r.amount,
      route: r.route,
      status,
    }));
  });

  setSelection(ids: readonly string[]): void {
    if (this.stage() !== 'DRAFT') return;
    this.selection.set(ids);
    this.reviewed.set(false);
  }

  submit(): void {
    if (this.stage() !== 'DRAFT' || this.selection().length === 0 || !this.reviewed()) return;
    this.submittedAt.set(MOCK_SUBMITTED_AT);
    this.stage.set('SUBMITTED');
  }

  process(): void {
    if (this.stage() === 'SUBMITTED') this.stage.set('PROCESSING');
  }

  complete(): void {
    if (this.stage() === 'PROCESSING') this.stage.set('COMPLETED');
  }

  /** Starts a fresh draft (Cancel, or leaving a finished batch for a new one). */
  reset(): void {
    this.selection.set(MOCK_DRAFT_SELECTION);
    this.reviewed.set(false);
    this.submittedAt.set(null);
    this.stage.set('DRAFT');
  }
}
