/**
 * Inventory & Warehouse -> Stock Adjustment Request (mobile M3S13).
 *
 * POST /admin/stock-adjustments (BR-37): one ACTIVE batch, a type, a direction, an unsigned quantity
 * and a reason. The quantity is signed in stock-adjustments.logic.ts. Nothing moves on submit; the
 * adjustment is PENDING until another admin approves it (BR-37a, BR-37b). No evidence upload, as on
 * mobile.
 *
 * `?batchId=` (the batch detail's "Adjust Stock") preselects that batch; another can still be chosen.
 *
 * One Idempotency-Key per attempt: a retry of the same body reuses it, so after an unknown outcome
 * submitting again replays the first request instead of recording a second one.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { isOutcomeUnknown } from '../purchase-sales/purchase-sales-actions.logic';
import { nextAttemptKey, problemCode, type Attempt } from '../transfers/transfers.logic';
import { formatKg } from './inventory-dashboard.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';
import {
  ADJUSTMENT_REASON_MAX,
  STOCK_ADJUSTMENT_TYPES,
  appendPage,
  buildCreateAdjustmentBody,
  directionsFor,
  presetBatchId,
  presetBatchStep,
  type AdjustmentBatchOption,
  type AdjustmentDirection,
  type StockAdjustmentType,
} from './stock-adjustments.logic';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { STOCK_ADJUSTMENTS_STRINGS as S } from './stock-adjustments.strings';
import { STOCK_ADJUSTMENTS_STYLES } from './stock-adjustments.styles';

@Component({
  selector: 'tohfa-stock-adjustment-create',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_ADJUSTMENTS_STYLES,
    `
      .footer {
        position: sticky;
        bottom: 0;
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
        padding: var(--space-12) 0;
        background: var(--tohfa-page);
      }
    `,
  ],
  template: `
    <header class="head-left">
      <a routerLink="/inventory/adjustments" class="back-tile" [attr.aria-label]="S.BACK_TO_LIST" [title]="S.BACK_TO_LIST">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
      </a>
      <h1 class="page-title">{{ S.REQUEST_TITLE }}</h1>
    </header>

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="failure() as f" role="alert">{{ f }}</p>

    <section class="tohfa-card panel" aria-labelledby="adj-batch-title">
      <h2 class="panel-title" id="adj-batch-title">{{ S.BATCH }}</h2>
      <div class="field" *ngIf="canViewWarehouses">
        <label class="tohfa-label" for="adj-new-wh">{{ S.WAREHOUSE }}</label>
        <select id="adj-new-wh" class="tohfa-input" [disabled]="saving()" [ngModel]="warehouseId()" (ngModelChange)="setWarehouse($event)">
          <option *ngIf="selection.showAll" value="">{{ S.ALL_WAREHOUSES }}</option>
          <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="field">
        <label class="tohfa-label" for="adj-batch">{{ S.BATCH }} <span aria-hidden="true">*</span></label>
        <select id="adj-batch" class="tohfa-input" required [disabled]="saving()" [ngModel]="batchId()" (ngModelChange)="pickBatch($event)">
          <option value="">{{ batchesLoading() || presetLoading() ? S.BATCHES_LOADING : S.BATCH_PLACEHOLDER }}</option>
          <option *ngFor="let b of batches()" [value]="b.id">{{ S.batchOption(b.batchCode, b.productLabel, available(b)) }}</option>
        </select>
        <p class="tohfa-banner tohfa-banner-warning" *ngIf="presetFailed()" role="alert">{{ S.PRESET_BATCH_FAILED }}</p>
        <p class="muted" *ngIf="!batchesLoading() && !batchesFailed() && batches().length === 0">{{ S.NO_BATCHES }}</p>
        <p class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="batchesFailed()" role="alert">
          <span>{{ S.BATCHES_FAILED }}</span>
          <button type="button" class="tohfa-btn btn-outline" (click)="loadBatches()">{{ S.RETRY }}</button>
        </p>
        <div class="actions" *ngIf="nextCursor() !== null && !batchesFailed()">
          <button type="button" class="tohfa-btn btn-outline" [disabled]="batchesLoading()" (click)="loadBatches()">{{ S.LOAD_MORE_BATCHES }}</button>
        </div>
      </div>
      <dl class="facts" *ngIf="batch() as b">
        <div><dt>{{ S.STORAGE_LOCATION }}</dt><dd>{{ b.storageLocation ?? S.NOT_AVAILABLE }}</dd></div>
        <div><dt>{{ S.ON_SHELF }}</dt><dd>{{ available(b) }}</dd></div>
      </dl>
    </section>

    <section class="tohfa-card panel">
      <fieldset class="field" [disabled]="saving()">
        <legend class="tohfa-label">{{ S.TYPE_LABEL }}</legend>
        <div class="pills">
          <button type="button" class="pill" *ngFor="let t of types" [class.active]="type() === t" [attr.aria-pressed]="type() === t" (click)="setType(t)">{{ S.TYPE[t] }}</button>
        </div>
      </fieldset>
      <fieldset class="field" [disabled]="saving()">
        <legend class="tohfa-label">{{ S.DIRECTION_LABEL }}</legend>
        <div class="pills">
          <button type="button" class="pill" *ngFor="let d of directions()" [class.active]="direction() === d" [attr.aria-pressed]="direction() === d" (click)="direction.set(d)">{{ S.DIRECTION[d] }}</button>
        </div>
      </fieldset>
      <div class="field">
        <label class="tohfa-label" for="adj-qty">{{ S.QTY_LABEL }} <span aria-hidden="true">*</span></label>
        <input id="adj-qty" class="tohfa-input" inputmode="decimal" autocomplete="off" required [disabled]="saving()" [placeholder]="S.QTY_PLACEHOLDER" [ngModel]="qtyText()" (ngModelChange)="qtyText.set($event ?? '')" />
      </div>
      <div class="field">
        <label class="tohfa-label" for="adj-reason">{{ S.REASON_LABEL }} <span aria-hidden="true">*</span></label>
        <textarea id="adj-reason" class="tohfa-input" rows="3" required [disabled]="saving()" [attr.maxlength]="reasonMax" [placeholder]="S.REASON_PLACEHOLDER" [ngModel]="reason()" (ngModelChange)="reason.set($event ?? '')"></textarea>
      </div>
      <p class="field-error" *ngIf="draftError() as e" role="alert">{{ e }}</p>
      <p class="tohfa-banner tohfa-banner-info">{{ S.REQUEST_NOTE }}</p>
    </section>

    <div class="footer">
      <a routerLink="/inventory/adjustments" class="tohfa-btn btn-outline">{{ S.CANCEL }}</a>
      <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="saving()" (click)="submit()">{{ saving() ? S.SUBMITTING : S.SUBMIT }}</button>
    </div>
  `,
})
export class StockAdjustmentCreateComponent implements OnInit {
  private readonly adjustments = inject(StockAdjustmentsService);
  private readonly readable = inject(ReadableWarehousesService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly types = STOCK_ADJUSTMENT_TYPES;
  readonly reasonMax = ADJUSTMENT_REASON_MAX;
  readonly canViewWarehouses = this.readable.canReadAny();
  readonly selection = this.readable.selection();

  readonly warehouses = signal<readonly { id: string; name: string }[]>([]);
  readonly warehouseId = signal(this.selection.initialId);
  readonly batches = signal<readonly AdjustmentBatchOption[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly batchesLoading = signal(false);
  readonly batchesFailed = signal(false);
  private batchRequest: Subscription | null = null;
  /** The batch named in the URL until it is selected, or the admin picks for themselves. */
  private presetId = presetBatchId(this.route.snapshot.queryParamMap.get('batchId'));
  private presetRequest: Subscription | null = null;
  readonly presetLoading = signal(false);
  readonly presetFailed = signal(false);

  readonly batchId = signal('');
  readonly type = signal<StockAdjustmentType>('DAMAGE');
  readonly direction = signal<AdjustmentDirection>('remove');
  readonly qtyText = signal('');
  readonly reason = signal('');
  /** Problems with the draft show only after the first submit, as on mobile. */
  private readonly submitted = signal(false);
  readonly saving = signal(false);
  readonly failure = signal<string | null>(null);
  private attempt: Attempt | null = null;

  readonly directions = computed(() => directionsFor(this.type()));
  readonly batch = computed(() => this.batches().find((b) => b.id === this.batchId()));
  private readonly result = computed(() =>
    buildCreateAdjustmentBody({
      batchId: this.batchId(),
      type: this.type(),
      direction: this.direction(),
      qtyText: this.qtyText(),
      reason: this.reason(),
      availableGrams: this.batch()?.availableGrams ?? null,
    }),
  );
  readonly draftError = computed(() => {
    const r = this.result();
    return this.submitted() && !r.ok ? S.DRAFT_ERRORS[r.error] : null;
  });

  ngOnInit(): void {
    this.loadBatches();
    if (!this.canViewWarehouses) return;
    this.adjustments
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      // Without the names the picker still lists every batch in scope.
      .subscribe({ next: (w) => this.warehouses.set(w), error: () => undefined });
  }

  setWarehouse(id: string): void {
    this.warehouseId.set(id);
    this.pickBatch('');
    this.batches.set([]);
    this.nextCursor.set(null);
    this.loadBatches();
  }

  /** A choice made here wins over the batch named in the URL. */
  pickBatch(id: string): void {
    this.presetRequest?.unsubscribe();
    this.presetId = '';
    this.presetLoading.set(false);
    this.presetFailed.set(false);
    this.batchId.set(id);
  }

  setType(type: StockAdjustmentType): void {
    this.type.set(type);
    if (!directionsFor(type).includes(this.direction())) this.direction.set('remove');
  }

  available(b: AdjustmentBatchOption): string {
    return b.availableGrams === null ? S.NOT_AVAILABLE : S.kg(formatKg(b.availableGrams));
  }

  /** The first page, or the page after what is loaded. */
  loadBatches(): void {
    this.batchRequest?.unsubscribe();
    this.batchesLoading.set(true);
    this.batchesFailed.set(false);
    this.batchRequest = this.adjustments
      .activeBatches(this.warehouseId(), this.nextCursor())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.batchesLoading.set(false);
          this.batches.update((loaded) => appendPage(loaded, page.items));
          this.nextCursor.set(page.nextCursor);
          this.applyPreset();
        },
        error: () => {
          this.batchesLoading.set(false);
          this.batchesFailed.set(true);
          this.applyPreset();
        },
      });
  }

  /** Selects the batch named in the URL, reading it by id when it is not among the options. */
  private applyPreset(): void {
    const id = this.presetId;
    const step = presetBatchStep(id, this.batches());
    if (step === 'none') return;
    this.presetRequest?.unsubscribe();
    if (step === 'select') {
      this.pickBatch(id);
      return;
    }
    this.presetLoading.set(true);
    this.presetFailed.set(false);
    this.presetRequest = this.adjustments
      .batchOption(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (b) => {
          this.batches.update((loaded) => appendPage([b], loaded));
          this.pickBatch(b.id);
        },
        error: () => {
          this.presetLoading.set(false);
          this.presetFailed.set(true);
        },
      });
  }

  submit(): void {
    this.submitted.set(true);
    const result = this.result();
    if (!result.ok || this.saving()) return;
    this.attempt = nextAttemptKey(this.attempt, JSON.stringify(result.body), () => crypto.randomUUID());
    this.saving.set(true);
    this.failure.set(null);
    this.adjustments
      .create(result.body, this.attempt.key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.attempt = null;
          void this.router.navigate(['/inventory/adjustments', created.id]);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.failure.set(isOutcomeUnknown(err) ? S.CREATE_UNKNOWN : S.problem(problemCode(err), S.CREATE_FAILED));
        },
      });
  }
}
