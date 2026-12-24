/**
 * Approval Detail, Farmer Payout (SA-M2-S06), aligned with the Super Admin mobile
 * screen (Dev: apps/mobile/src/roles/admin/screens/dashboard/ApprovalDetailPayoutScreen.tsx),
 * which is the source of truth for this module.
 *
 * Every section and row is drawn, but the API has no payout read endpoint
 * (docs/openapi.yaml has only create, approve and a CSV export), so every value is
 * the dash. `PayoutDetail` has all-optional fields so a later read can be bound in
 * without changing the template.
 *
 * No inbox row links here (same as mobile, where this screen is reached from
 * Finance Overview); the route is kept for that entry point.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { RbacService } from '../../core/rbac.service';

/** docs/rbac.json: the second (Super Admin) approval of a payout above the high-value threshold (BR-31). */
const APPROVE_CODE = 'payout.approve_above_10k';
const NO_VALUE = '—';

export interface PayoutDetail {
  farmerId?: string;
  farmerName?: string;
  account?: string;
  po?: string;
  poDate?: string;
  gr?: string;
  produce?: string;
  qty?: string;
  grade?: string;
  unitPrice?: string;
  purchaseValue?: string;
  produceValue?: string;
  adjustments?: string;
  net?: string;
  currency?: string;
  calcRef?: string;
  requestedBy?: string;
  approval?: string;
  approver?: string;
  rejection?: string;
  processingRef?: string;
  method?: string;
  providerRef?: string;
  initiated?: string;
  processed?: string;
  failure?: string;
  reconciliation?: string;
  /** Latest approval-history event, for the caption under section 4. */
  history?: { when?: string; who?: string; event?: string };
}

interface RowDef {
  key: keyof Omit<PayoutDetail, 'history'> | 'contact';
  label: string;
  /** Static text the design itself shows, not a payout value. */
  fixed?: string;
}

interface SectionDef {
  id: string;
  title: string;
  rows: readonly RowDef[];
  caption?: boolean;
}

const SECTIONS: readonly SectionDef[] = [
  {
    id: 'farmer',
    title: '1 · Farmer details',
    rows: [
      { key: 'farmerId', label: 'Farmer ID' },
      { key: 'farmerName', label: 'Farmer name' },
      // The contact is never shown on this screen (mobile parity), whatever the data holds.
      { key: 'contact', label: 'Registered contact', fixed: 'Not shown here' },
      { key: 'account', label: 'Verified payout account' },
    ],
  },
  {
    id: 'purchase',
    title: '2 · Purchase details',
    rows: [
      { key: 'po', label: 'Purchase order' },
      { key: 'poDate', label: 'Purchase date' },
      { key: 'gr', label: 'Goods receipt' },
      { key: 'produce', label: 'Produce' },
      { key: 'qty', label: 'Accepted quantity' },
      { key: 'grade', label: 'Accepted grade' },
      { key: 'unitPrice', label: 'Unit price' },
      { key: 'purchaseValue', label: 'Purchase value' },
    ],
  },
  {
    id: 'calc',
    title: '3 · Payout calculation',
    rows: [
      { key: 'produceValue', label: 'Accepted produce value' },
      { key: 'adjustments', label: 'Approved adjustments' },
      { key: 'net', label: 'Net payable amount' },
      { key: 'currency', label: 'Currency' },
      { key: 'calcRef', label: 'Calculation reference' },
    ],
  },
  {
    id: 'history',
    title: '4 · Approval history',
    caption: true,
    rows: [
      { key: 'requestedBy', label: 'Requested by' },
      { key: 'approval', label: 'Approval' },
      { key: 'approver', label: 'Approver' },
      { key: 'rejection', label: 'Rejection reason' },
      { key: 'processingRef', label: 'Processing reference' },
    ],
  },
  {
    id: 'payment',
    title: '5 · Payment information',
    rows: [
      { key: 'method', label: 'Payment method' },
      { key: 'providerRef', label: 'Provider reference' },
      { key: 'initiated', label: 'Initiated' },
      { key: 'processed', label: 'Processed' },
      { key: 'failure', label: 'Failure reason' },
      { key: 'reconciliation', label: 'Reconciliation status' },
    ],
  },
];

type ConfirmKind = 'approve' | 'reject';

const CONFIRM_COPY: Record<ConfirmKind, { title: string; body: string; action: string }> = {
  approve: {
    title: 'Approve payout',
    body: 'Approve this payout? The payment is released once both approvals are in.',
    action: 'Approve',
  },
  reject: {
    title: 'Reject payout',
    body: 'Reject this payout? The requester is notified.',
    action: 'Reject',
  },
};

@Component({
  selector: 'tohfa-approval-payout-detail',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink);
        padding-bottom: 96px;
      }

      * {
        box-sizing: border-box;
      }

      .page-header {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 18px;
      }

      .back-btn {
        width: 36px;
        height: 36px;
        border-radius: 9px;
        border: 1px solid var(--tohfa-border);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .back-btn:hover {
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }

      .page-title {
        font-size: 21px;
        font-weight: var(--fw-xbold, 800);
        margin: 0;
      }

      .section-head {
        font-size: 13px;
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-brown-deep);
        margin: 14px 0 6px;
      }

      .card {
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        border-radius: 13px;
        padding: 6px 18px;
      }

      .kv-row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 9px 0;
        font-size: 12.5px;
      }

      .kv-row + .kv-row {
        border-top: 1px solid var(--tohfa-divider);
      }

      .kv-label {
        color: var(--tohfa-slate);
      }

      .kv-value {
        font-weight: var(--fw-semi, 600);
        text-align: right;
      }

      .caption {
        font-size: 11px;
        color: var(--tohfa-slate);
        margin: 6px 4px 0;
      }

      .notice {
        border-radius: 11px;
        padding: 14px 16px;
        margin-top: 16px;
        font-size: 12.5px;
        font-weight: var(--fw-semi, 600);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
      }

      .notice.denied {
        background: var(--tohfa-error-light);
        border-color: var(--tohfa-error);
        color: var(--tohfa-error);
      }

      .notice-title {
        font-weight: var(--fw-bold, 700);
        margin-bottom: 2px;
      }

      .note-input {
        width: 100%;
        min-height: 96px;
        resize: vertical;
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--tohfa-radius-input);
        padding: 12px 14px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12.5px;
        color: var(--tohfa-ink);
        outline: none;
      }

      .note-input:focus {
        border-color: var(--tohfa-amber);
      }

      .bottom-bar {
        position: sticky;
        bottom: 0;
        display: flex;
        gap: 12px;
        margin-top: 18px;
        padding: 12px 0;
        background: var(--tohfa-page);
        border-top: 1px solid var(--tohfa-border);
      }

      .btn {
        flex: 1;
        min-height: var(--tohfa-min-touch-target, 44px);
        border-radius: var(--tohfa-radius-button);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 13px;
        font-weight: var(--fw-bold, 700);
        cursor: pointer;
      }

      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .btn-approve {
        background: var(--tohfa-success);
        border: 1px solid var(--tohfa-success);
        color: var(--tohfa-neutral-white);
      }

      .btn-reject {
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-error);
        color: var(--tohfa-error);
      }

      .btn-cancel {
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        color: var(--tohfa-ink);
      }

      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(29, 36, 32, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
      }

      .modal {
        background: var(--tohfa-surface);
        border-radius: 14px;
        padding: 20px;
        width: min(420px, 92vw);
      }

      .modal h2 {
        font-size: 16px;
        margin: 0 0 8px;
      }

      .modal p {
        font-size: 12.5px;
        color: var(--tohfa-slate);
        margin: 0 0 18px;
      }

      .modal-actions {
        display: flex;
        gap: 10px;
      }
    `,
  ],
  template: `
    <div class="page-header">
      <button type="button" class="back-btn" (click)="goBack()" aria-label="Back to Approvals Inbox">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 18-6-6 6-6"></path>
        </svg>
      </button>
      <h1 class="page-title">Payout {{ payoutId() }}</h1>
    </div>

    <ng-container *ngFor="let section of sections">
      <div class="section-head">{{ section.title }}</div>
      <div class="card">
        <div class="kv-row" *ngFor="let row of section.rows">
          <span class="kv-label">{{ row.label }}</span>
          <span class="kv-value">{{ valueFor(row) }}</span>
        </div>
      </div>
      <div class="caption" *ngIf="section.caption">{{ historyCaption() }}</div>
    </ng-container>

    <!-- BR-31: payouts above the high-value limit need a second, different approver. -->
    <div class="notice">This amount is above the high-value payout limit, so it needs a Super Admin who is not the requester.</div>

    <!-- UI courtesy only; the API re-checks payout.approve_above_10k on approve. -->
    <div class="notice denied" *ngIf="!canApprove()">
      <div class="notice-title">Permission denied</div>
      <div>Payouts above the high-value limit require Super Admin dual approval.</div>
    </div>

    <div class="section-head">Approval reason</div>
    <textarea
      class="note-input"
      placeholder="Optional note for the audit trail"
      [ngModel]="note()"
      (ngModelChange)="note.set($event)"
    ></textarea>

    <div class="bottom-bar">
      <button type="button" class="btn btn-approve" [disabled]="!canApprove()" (click)="confirm.set('approve')">Approve</button>
      <button type="button" class="btn btn-reject" [disabled]="!canApprove()" (click)="confirm.set('reject')">Reject</button>
    </div>

    <div class="modal-backdrop" *ngIf="confirmCopy() as copy" (click)="confirm.set(null)">
      <div class="modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <h2>{{ copy.title }}</h2>
        <p>{{ copy.body }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-cancel" (click)="confirm.set(null)">Cancel</button>
          <button
            type="button"
            class="btn"
            [class.btn-approve]="confirm() === 'approve'"
            [class.btn-reject]="confirm() === 'reject'"
            (click)="onConfirm()"
          >
            {{ copy.action }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class ApprovalPayoutDetailComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly rbac = inject(RbacService);

  readonly sections = SECTIONS;
  readonly payoutId = signal(this.route.snapshot.paramMap.get('id') ?? NO_VALUE);

  /** Empty until a payout read API exists; every row then renders the dash. */
  readonly detail = signal<PayoutDetail>({});
  readonly note = signal('');
  readonly confirm = signal<ConfirmKind | null>(null);

  readonly canApprove = computed(() => this.rbac.can(APPROVE_CODE));
  readonly confirmCopy = computed(() => {
    const kind = this.confirm();
    return kind === null ? null : CONFIRM_COPY[kind];
  });

  readonly historyCaption = computed(() => {
    const h = this.detail().history;
    if (h === undefined) return `${NO_VALUE} · ${NO_VALUE}`;
    if (h.event !== undefined) return h.event;
    return `${h.when ?? NO_VALUE} · ${h.who ?? NO_VALUE}`;
  });

  valueFor(row: RowDef): string {
    if (row.fixed !== undefined) return row.fixed;
    if (row.key === 'contact') return NO_VALUE;
    return this.detail()[row.key] ?? NO_VALUE;
  }

  goBack(): void {
    void this.router.navigate(['/approvals']);
  }

  onConfirm(): void {
    const kind = this.confirm();
    this.confirm.set(null);
    if (kind === 'approve') this.onApprove(this.note());
    if (kind === 'reject') this.onReject(this.note());
  }

  onApprove(_note: string): void {
    // TODO(api): POST the second approval with an Idempotency-Key (money-moving, BR-31).
    void this.router.navigate(['/approvals']);
  }

  onReject(_note: string): void {
    // TODO(api): reject the payout with the optional note.
    void this.router.navigate(['/approvals']);
  }
}
