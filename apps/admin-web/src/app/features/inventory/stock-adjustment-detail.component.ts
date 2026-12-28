/**
 * Inventory & Warehouse -> Stock Adjustment detail (mobile M3S17), with Approve and Reject.
 *
 * Both actions show only on a PENDING adjustment and only with `inventory.stock_adjustment.approve`,
 * which a Sub Warehouse Admin never holds (BR-37a). The server also refuses the adjustment's own
 * creator (403 SELF_APPROVAL_FORBIDDEN); the page says so and the adjustment stays PENDING. Approve
 * carries an Idempotency-Key and writes the ledger row (BR-37b); reject needs a reason, moves no
 * stock and takes no key. After an unknown outcome the adjustment is re-read (`performDecision`).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, type Observable, type Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { makeWarehouseNameOf, nextAttemptKey, problemCode, type Attempt } from '../transfers/transfers.logic';
import {
  REJECT_REASON_MAX,
  adjustmentActions,
  performDecision,
  rejectReasonOf,
  toAdjustmentView,
  type StockAdjustmentDto,
} from './stock-adjustments.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { STOCK_ADJUSTMENTS_STRINGS as S } from './stock-adjustments.strings';
import { STOCK_ADJUSTMENTS_STYLES } from './stock-adjustments.styles';

@Component({
  selector: 'tohfa-stock-adjustment-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [STOCK_ADJUSTMENTS_STYLES],
  template: `
    <header class="page-head">
      <div class="head-left">
        <a routerLink="/inventory/adjustments" class="back-tile" [attr.aria-label]="S.BACK_TO_LIST" [title]="S.BACK_TO_LIST">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <h1 class="page-title">{{ S.DETAIL_TITLE }}</h1>
      </div>
      <span class="tohfa-badge" *ngIf="view() as v" [ngClass]="v.statusBadge" role="status">{{ v.statusLabel }}</span>
    </header>

    <p class="muted" *ngIf="loading()" role="status">{{ S.DETAIL_LOADING }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="notFound()" role="alert">{{ S.DETAIL_NOT_FOUND }}</p>
    <p class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="failed()" role="alert">
      <span>{{ S.DETAIL_FAILED }}</span>
      <button type="button" class="tohfa-btn btn-outline" (click)="load()">{{ S.RETRY }}</button>
    </p>

    <ng-container *ngIf="view() as v">
      <p class="tohfa-banner tohfa-banner-success" *ngIf="notice() as n" role="status">{{ n }}</p>
      <p class="tohfa-banner tohfa-banner-danger" *ngIf="actionError() as e" role="alert">{{ e }}</p>

      <section class="tohfa-card panel" aria-labelledby="adj-summary-title">
        <h2 class="panel-title" id="adj-summary-title">{{ S.SUMMARY }}</h2>
        <dl class="facts">
          <div><dt>{{ S.COL_REFERENCE }}</dt><dd>{{ v.ref }}</dd></div>
          <div><dt>{{ S.COL_TYPE }}</dt><dd>{{ v.typeLabel }}</dd></div>
          <div *ngIf="canViewWarehouses"><dt>{{ S.WAREHOUSE }}</dt><dd>{{ v.warehouseName }}</dd></div>
          <div>
            <dt>{{ S.COL_BATCH }}</dt>
            <dd>
              <a *ngIf="canViewBatches; else plainBatch" [routerLink]="['/inventory/batches', v.batchId]">{{ v.batchCode }}</a>
              <ng-template #plainBatch>{{ v.batchCode }}</ng-template>
            </dd>
          </div>
          <div><dt>{{ S.COL_PRODUCT }}</dt><dd>{{ v.productLabel }}</dd></div>
          <div><dt>{{ S.COL_QUANTITY }}</dt><dd>{{ v.deltaText }}</dd></div>
          <div><dt>{{ S.COL_RAISED }}</dt><dd>{{ v.createdAt }}</dd></div>
          <div><dt>{{ S.DECIDED }}</dt><dd>{{ v.decidedAt ?? S.NOT_AVAILABLE }}</dd></div>
          <div *ngIf="v.createdByName"><dt>{{ S.COL_RAISED_BY }}</dt><dd>{{ v.createdByName }}</dd></div>
          <div *ngIf="v.approvedByName"><dt>{{ S.APPROVED_BY }}</dt><dd>{{ v.approvedByName }}</dd></div>
        </dl>
      </section>

      <section class="tohfa-card panel" aria-labelledby="adj-reason-title">
        <h2 class="panel-title" id="adj-reason-title">{{ S.REASON_LABEL }}</h2>
        <p class="reason">{{ v.reason }}</p>
        <p class="tohfa-banner tohfa-banner-danger reason" *ngIf="v.rejectionReason as r">{{ S.rejectionReason(r) }}</p>
        <p class="tohfa-banner tohfa-banner-warning" *ngIf="v.status === 'PENDING'">{{ S.PENDING_NOTE }}</p>
        <p class="tohfa-banner tohfa-banner-success" *ngIf="v.status === 'APPROVED'">{{ S.APPROVED_NOTE }}</p>
        <p class="muted" *ngIf="v.status === 'PENDING' && !actions().approve">{{ S.NO_APPROVE_PERMISSION }}</p>
      </section>

      <section class="tohfa-card panel" *ngIf="actions().reject && open() === 'reject'" aria-labelledby="adj-reject-title">
        <h2 class="panel-title" id="adj-reject-title">{{ S.REJECT }}</h2>
        <div class="field">
          <label class="tohfa-label" for="adj-reject-reason">{{ S.REJECT_REASON_LABEL }} <span aria-hidden="true">*</span></label>
          <textarea id="adj-reject-reason" class="tohfa-input" rows="3" required [disabled]="busy()" [attr.maxlength]="rejectMax" [placeholder]="S.REJECT_REASON_PLACEHOLDER" [ngModel]="rejectText()" (ngModelChange)="rejectText.set($event ?? '')"></textarea>
        </div>
        <div class="actions">
          <button type="button" class="tohfa-btn btn-outline" [disabled]="busy()" (click)="open.set(null)">{{ S.KEEP }}</button>
          <button type="button" class="tohfa-btn btn-outline btn-danger" [disabled]="busy() || rejectReason() === null" (click)="reject(v.id)">{{ S.CONFIRM_REJECT }}</button>
        </div>
      </section>

      <section class="tohfa-card panel" *ngIf="actions().approve && open() === 'approve'" aria-labelledby="adj-approve-title">
        <h2 class="panel-title" id="adj-approve-title">{{ S.APPROVE_CONFIRM_TITLE }}</h2>
        <p class="reason">{{ S.approveConfirmBody(v.deltaText, v.batchCode) }}</p>
        <div class="actions">
          <button type="button" class="tohfa-btn btn-outline" [disabled]="busy()" (click)="open.set(null)">{{ S.KEEP }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="busy()" (click)="approve(v.id)">{{ S.APPROVE }}</button>
        </div>
      </section>

      <div class="actions">
        <ng-container *ngIf="open() === null">
          <button *ngIf="actions().approve" type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="busy()" (click)="open.set('approve')">{{ S.APPROVE }}</button>
          <button *ngIf="actions().reject" type="button" class="tohfa-btn btn-outline btn-danger" [disabled]="busy()" (click)="open.set('reject')">{{ S.REJECT }}</button>
        </ng-container>
        <a *ngIf="v.verificationId !== null && canViewCounts" class="tohfa-btn btn-outline" routerLink="/inventory/stock" [queryParams]="{ tab: 'verify', verificationId: v.verificationId }">{{ S.VIEW_COUNT }}</a>
        <a *ngIf="v.status === 'APPROVED' && canViewLedger" class="tohfa-btn btn-outline" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger', batchId: v.batchId }">{{ S.VIEW_LEDGER }}</a>
      </div>
    </ng-container>
  `,
})
export class StockAdjustmentDetailComponent implements OnInit {
  private readonly adjustments = inject(StockAdjustmentsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly rejectMax = REJECT_REASON_MAX;
  // UI gating only; the API re-checks every code and self-approval.
  readonly canViewWarehouses = inject(ReadableWarehousesService).canReadAny();
  readonly canViewBatches = this.rbac.can('inventory.batch.view');
  readonly canViewCounts = this.rbac.can('inventory.stock_verification.perform');
  readonly canViewLedger = this.rbac.can('inventory.stock_ledger.view_own');

  private readonly dto = signal<StockAdjustmentDto | null>(null);
  private readonly warehouses = signal<readonly { id: string; name: string }[]>([]);
  private readonly cropNames = signal<ReadonlyMap<string, string>>(new Map());
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly notFound = signal(false);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly busy = signal(false);
  /** Which confirmation panel is open. */
  readonly open = signal<'approve' | 'reject' | null>(null);
  readonly rejectText = signal('');
  private id = '';
  private request: Subscription | null = null;
  /** The key of the current approve attempt, kept across a retry so it replays. */
  private attempt: Attempt | null = null;

  readonly view = computed(() => {
    const dto = this.dto();
    return dto === null ? null : toAdjustmentView(dto, this.cropNames(), makeWarehouseNameOf(this.warehouses(), S.NOT_AVAILABLE));
  });
  readonly actions = computed(() => {
    const dto = this.dto();
    return dto === null ? { approve: false, reject: false } : adjustmentActions(dto.status, (code) => this.rbac.canMutate(code));
  });
  readonly rejectReason = computed(() => rejectReasonOf(this.rejectText()));

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.id = params.get('id') ?? '';
      this.dto.set(null);
      this.notice.set(null);
      this.actionError.set(null);
      this.open.set(null);
      this.rejectText.set('');
      this.load();
    });
    if (this.canViewWarehouses) {
      this.adjustments
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (w) => this.warehouses.set(w), error: () => undefined });
    }
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.failed.set(false);
    this.notFound.set(false);
    this.request = this.adjustments
      .get(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.loading.set(false);
          this.dto.set(dto);
          this.loadCropName(dto.batchId);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          const missing = problemCode(err) === 'NOT_FOUND';
          this.notFound.set(missing);
          this.failed.set(!missing);
        },
      });
  }

  approve(id: string): void {
    this.attempt = nextAttemptKey(this.attempt, id, () => crypto.randomUUID());
    void this.decide('APPROVED', id, this.adjustments.approve(id, this.attempt.key), S.APPROVED_NOTICE);
  }

  reject(id: string): void {
    const reason = this.rejectReason();
    if (reason === null) return;
    void this.decide('REJECTED', id, this.adjustments.reject(id, reason), S.REJECTED_NOTICE);
  }

  private async decide(wanted: 'APPROVED' | 'REJECTED', id: string, call: Observable<StockAdjustmentDto>, success: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    const outcome = await performDecision(wanted, {
      post: () => firstValueFrom(call),
      current: () => firstValueFrom(this.adjustments.get(id)),
    });
    this.busy.set(false);
    // The page may have moved to another adjustment while the answer was on its way.
    if (this.id !== id) return;
    if (outcome.kind === 'done') {
      this.attempt = null;
      this.open.set(null);
      this.rejectText.set('');
      this.dto.set(outcome.dto);
      this.notice.set(success);
      return;
    }
    if (outcome.current !== null) this.dto.set(outcome.current);
    const decidedByAnother = outcome.current !== null && outcome.current.status !== 'PENDING';
    if (decidedByAnother) this.open.set(null);
    this.actionError.set(
      decidedByAnother
        ? S.problem('INVALID_STATE_TRANSITION', S.ACTION_FAILED)
        : outcome.unknown
          ? S.ACTION_UNKNOWN
          : S.problem(problemCode(outcome.error), S.ACTION_FAILED),
    );
  }

  /** The adjustment carries no crop name; without it the page shows the grade only. */
  private loadCropName(batchId: string): void {
    if (!this.canViewBatches) return;
    this.adjustments
      .cropNamesOfBatch(batchId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (names) => this.cropNames.set(names), error: () => undefined });
  }
}
