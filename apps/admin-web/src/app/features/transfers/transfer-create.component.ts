/**
 * Inventory & Warehouse -> Create Inter-Warehouse Transfer.
 *
 * Wired to POST /warehouse-transfers (BR-102) through TransfersService. The API takes batch lines, so
 * the design's "Product" select is a source-batch select (ACTIVE batches with stock at the source),
 * and one batch per transfer. The mock's "Transfer Reason" select is gone: the API has only the
 * optional free-text `notes` and `vehicleNumber`, which replace it.
 *
 * The form mirrors BR-102 client-side (transfers.logic.ts `buildCreateBody`); the API repeats every
 * check under a row lock and answers 409 STOCK_UNAVAILABLE on the free shelf (BR-100). One
 * Idempotency-Key per user attempt: a retry of the same body reuses it (replay, not a second move).
 *
 * The route is guarded by `transfer.inter_warehouse.initiate` (BR-26: Super Admin and Main Warehouse
 * Admin only); the guard is a courtesy, the API refuses everyone else independently.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import {
  buildCreateBody,
  nextAttemptKey,
  problemCode,
  type Attempt,
  type BatchOption,
  type CreateDraft,
} from './transfers.logic';
import { TransfersService, type WarehouseOption } from './transfers.service';
import { TRANSFERS_STRINGS as S } from './transfers.strings';

/** Errors shown under the quantity input once something has been typed. */
const QUANTITY_ERRORS = ['QTY_INVALID', 'QTY_ABOVE_AVAILABLE'] as const;

@Component({
  selector: 'tohfa-transfer-create',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .page-head {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .back-tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border: var(--border-card);
        border-radius: 10px;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .head-chip {
        flex: none;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber-active);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .page-subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
      }
      .panel {
        padding: 0;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .panel-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        padding: var(--space-12) var(--space-16);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-body);
        font-weight: var(--fw-bold);
      }
      .panel-head .icon {
        font-size: var(--icon-row-action);
      }
      .panel-body {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        padding: var(--space-14) var(--space-16) var(--space-16);
      }
      .hint {
        margin: 0;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: none;
        min-width: 0;
      }
      .radios {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-8);
      }
      .radio-card {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--space-10);
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-12);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .radio-card:hover {
        background: var(--tohfa-page);
      }
      .radio-card.selected {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
      }
      .radio-card.disabled {
        color: var(--tohfa-muted);
        cursor: not-allowed;
      }
      .radio-card input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }
      .radio-card:focus-within {
        box-shadow: var(--tohfa-focus-ring);
      }
      .dot {
        flex: none;
        width: var(--space-16);
        height: var(--space-16);
        border: var(--border-card);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
      }
      .selected .dot {
        border-color: var(--tohfa-amber);
        box-shadow: inset 0 0 0 var(--space-4) var(--tohfa-amber);
      }
      .note {
        display: flex;
        align-items: center;
        gap: var(--space-6);
        margin: 0;
        padding: var(--space-8) var(--space-12);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .note .icon {
        font-size: var(--fs-dense);
      }
      .note.error {
        background: var(--err-bg);
        color: var(--err);
      }
      .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .tohfa-input:focus {
        border-color: var(--tohfa-amber);
        box-shadow: var(--tohfa-focus-ring);
        outline: none;
      }
      .filled {
        border-color: var(--tohfa-amber);
      }
      .tohfa-label {
        font-size: var(--fs-badge);
      }
      .req {
        color: var(--err);
      }
      .suffix-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }
      .suffix-wrap .tohfa-input {
        padding-right: var(--space-32);
      }
      .suffix {
        position: absolute;
        right: var(--space-10);
        padding: var(--space-4) var(--space-6);
        border-radius: var(--r-xs);
        background: var(--tohfa-page);
        color: var(--tohfa-slate);
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-bold);
        pointer-events: none;
      }
      .field-error {
        margin: 0;
        font-size: var(--fs-badge);
        color: var(--err);
      }
      .stock-box {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-12);
        border-radius: var(--r-md);
        background: var(--ok-bg);
      }
      .stock-box .tohfa-kpi-chip {
        flex: none;
        background: var(--tohfa-surface);
        color: var(--ok);
      }
      .stock-box .icon {
        font-size: var(--icon-row-action);
      }
      .stock-label {
        display: block;
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--ok);
      }
      .stock-value {
        display: block;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--ok);
      }
      .review {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12) var(--space-16);
        margin: 0;
      }
      .review dt {
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .review dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-xbold);
      }

      .footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-6) 0 0;
      }
      .confirm {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }
      .footer-actions {
        display: flex;
        gap: var(--space-10);
      }
      .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .tohfa-btn[disabled] {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .btn-outline {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: var(--border-card);
        padding: 0 var(--space-20);
        font-size: var(--fs-dense);
      }
      .btn-outline:hover {
        background: var(--tohfa-page);
        text-decoration: none;
      }

      @media (max-width: 1000px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <a routerLink="/transfers" class="back-tile" aria-label="Back to Transfers" title="Back to Transfers">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
      </a>
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">local_shipping</span>
      </span>
      <h1 class="page-title">{{ S.CREATE_TITLE }}</h1>
    </header>

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="failure() as f" role="alert">{{ f }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError() as e" role="alert">{{ e }}</p>

    <div class="grid">
      <section class="tohfa-card panel" aria-labelledby="trf-src-title">
        <h2 class="panel-head" id="trf-src-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.SOURCE_TITLE }}
        </h2>
        <fieldset class="panel-body">
          <legend class="hint">{{ S.SOURCE_HINT }}</legend>
          <div class="radios">
            <label class="radio-card" *ngFor="let w of activeWarehouses()" [class.selected]="draft().fromWarehouseId === w.id">
              <input type="radio" name="trf-source" [value]="w.id" [checked]="draft().fromWarehouseId === w.id" (change)="setSource(w.id)" />
              <span class="dot" aria-hidden="true"></span>{{ w.name }}
            </label>
          </div>
        </fieldset>
      </section>

      <section class="tohfa-card panel" aria-labelledby="trf-dst-title">
        <h2 class="panel-head" id="trf-dst-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.DESTINATION_TITLE }}
        </h2>
        <fieldset class="panel-body">
          <legend class="hint">{{ S.DESTINATION_HINT }}</legend>
          <div class="radios">
            <label
              class="radio-card"
              *ngFor="let w of activeWarehouses()"
              [class.selected]="draft().toWarehouseId === w.id"
              [class.disabled]="draft().fromWarehouseId === w.id && draft().toWarehouseId !== w.id"
            >
              <input
                type="radio"
                name="trf-destination"
                [value]="w.id"
                [checked]="draft().toWarehouseId === w.id"
                [disabled]="draft().fromWarehouseId === w.id && draft().toWarehouseId !== w.id"
                (change)="patch({ toWarehouseId: w.id })"
              />
              <span class="dot" aria-hidden="true"></span>{{ w.name }}
            </label>
          </div>
          <p class="note" [class.error]="sameWarehouse()" [attr.role]="sameWarehouse() ? 'alert' : null">
            <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.DESTINATION_NOTE }}
          </p>
        </fieldset>
      </section>

      <section class="tohfa-card panel" aria-labelledby="trf-prod-title">
        <h2 class="panel-head" id="trf-prod-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.PRODUCT_TITLE }}
        </h2>
        <div class="panel-body">
          <div>
            <label class="tohfa-label" for="trf-batch">{{ S.SELECT_PRODUCT }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span></label>
            <select id="trf-batch" class="tohfa-input" [ngModel]="draft().batchId" (ngModelChange)="setBatch($event)">
              <option value="">{{ S.PRODUCT_PLACEHOLDER }}</option>
              <option *ngFor="let b of batches()" [value]="b.batchId">{{ batchLabel(b) }}</option>
            </select>
            <p class="field-error" *ngIf="draft().fromWarehouseId !== '' && !batchesLoading() && batches().length === 0">{{ S.NO_BATCHES }}</p>
          </div>
          <div class="stock-box">
            <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">inventory_2</span></span>
            <span>
              <span class="stock-label">{{ S.AVAILABLE_AT_SOURCE }}</span>
              <span class="stock-value">{{ availableLabel() }}</span>
            </span>
          </div>
        </div>
      </section>

      <section class="tohfa-card panel" aria-labelledby="trf-qty-title">
        <h2 class="panel-head" id="trf-qty-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>{{ S.QUANTITY_TITLE }}
        </h2>
        <div class="panel-body">
          <div>
            <label class="tohfa-label" for="trf-qty">{{ S.TRANSFER_QUANTITY }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span></label>
            <div class="suffix-wrap">
              <input
                id="trf-qty"
                class="tohfa-input"
                inputmode="decimal"
                autocomplete="off"
                [ngModel]="draft().qtyText"
                (ngModelChange)="patch({ qtyText: $event ?? '' })"
                [attr.aria-invalid]="quantityError() !== null"
                [attr.aria-describedby]="quantityError() !== null ? 'trf-qty-error' : null"
              />
              <span class="suffix" aria-hidden="true">{{ S.QUANTITY_UNIT }}</span>
            </div>
            <p class="field-error" id="trf-qty-error" *ngIf="quantityError() as e">{{ e }}</p>
          </div>
          <div class="stock-box">
            <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">inventory_2</span></span>
            <span>
              <span class="stock-label">{{ S.AVAILABLE_QUANTITY }}</span>
              <span class="stock-value">{{ availableLabel() }}</span>
            </span>
          </div>
        </div>
      </section>

      <section class="tohfa-card panel" aria-labelledby="trf-notes-title">
        <h2 class="panel-head" id="trf-notes-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">sell</span>{{ S.DETAILS_FORM_TITLE }}
        </h2>
        <div class="panel-body">
          <div>
            <label class="tohfa-label" for="trf-vehicle">{{ S.VEHICLE_NUMBER }}</label>
            <input id="trf-vehicle" class="tohfa-input" autocomplete="off" [ngModel]="draft().vehicleNumber" (ngModelChange)="patch({ vehicleNumber: $event ?? '' })" />
          </div>
          <div>
            <label class="tohfa-label" for="trf-notes">{{ S.NOTES }}</label>
            <textarea id="trf-notes" class="tohfa-input" rows="3" [ngModel]="draft().notes" (ngModelChange)="patch({ notes: $event ?? '' })"></textarea>
          </div>
        </div>
      </section>

      <section class="tohfa-card panel" aria-labelledby="trf-review-title">
        <h2 class="panel-head" id="trf-review-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.REVIEW_TITLE }}
        </h2>
        <div class="panel-body">
          <dl class="review" aria-live="polite">
            <div><dt>{{ S.REVIEW_SOURCE }}</dt><dd>{{ review().source }}</dd></div>
            <div><dt>{{ S.REVIEW_DESTINATION }}</dt><dd>{{ review().destination }}</dd></div>
            <div><dt>{{ S.REVIEW_PRODUCT }}</dt><dd>{{ review().batch }}</dd></div>
            <div><dt>{{ S.REVIEW_QUANTITY }}</dt><dd>{{ review().quantity }}</dd></div>
          </dl>
        </div>
      </section>
    </div>

    <div class="footer">
      <label class="confirm">
        <input type="checkbox" class="tohfa-checkbox" [ngModel]="confirmed()" (ngModelChange)="confirmed.set($event)" />
        {{ S.CONFIRM }}
      </label>
      <div class="footer-actions">
        <a routerLink="/transfers" class="tohfa-btn btn-outline">{{ S.CANCEL }}</a>
        <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!ready() || saving()" [attr.title]="blocker()" (click)="submit()">
          <span class="material-symbols-outlined icon" aria-hidden="true">swap_horiz</span>{{ S.CREATE_TRANSFER }}
        </button>
      </div>
    </div>
  `,
})
export class TransferCreateComponent implements OnInit {
  private readonly transfers = inject(TransfersService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  /** The key of the current attempt: a retry of the same body reuses it, an edited body gets a new one. */
  private attempt: Attempt | null = null;

  readonly warehouses = signal<readonly WarehouseOption[]>([]);
  readonly batches = signal<readonly BatchOption[]>([]);
  readonly batchesLoading = signal(false);
  readonly draft = signal<CreateDraft>({
    fromWarehouseId: '',
    toWarehouseId: '',
    batchId: '',
    qtyText: '',
    availableGrams: 0,
    vehicleNumber: '',
    notes: '',
  });
  readonly confirmed = signal(false);
  readonly saving = signal(false);
  readonly failure = signal<string | null>(null);
  readonly loadError = signal<string | null>(null);

  /** BR-102: only active warehouses can send or receive. */
  readonly activeWarehouses = computed(() => this.warehouses().filter((w) => w.active));
  readonly result = computed(() => buildCreateBody(this.draft()));
  readonly ready = computed(() => this.confirmed() && this.result().ok);
  readonly sameWarehouse = computed(() => {
    const d = this.draft();
    return d.fromWarehouseId !== '' && d.fromWarehouseId === d.toWarehouseId;
  });

  readonly availableLabel = computed(() => {
    const d = this.draft();
    return d.batchId === '' ? S.NOT_AVAILABLE : S.kgUpper(formatKg(d.availableGrams));
  });

  readonly quantityError = computed(() => {
    if (this.draft().qtyText.trim() === '') return null;
    const r = this.result();
    return !r.ok && (QUANTITY_ERRORS as readonly string[]).includes(r.error) ? S.ERRORS[r.error] : null;
  });

  /** Why Create Transfer is disabled (its tooltip). */
  readonly blocker = computed(() => {
    const r = this.result();
    if (!r.ok) return S.ERRORS[r.error];
    return this.confirmed() ? null : S.CONFIRM;
  });

  readonly review = computed(() => {
    const d = this.draft();
    const dash = S.NOT_AVAILABLE;
    const batch = this.batches().find((b) => b.batchId === d.batchId);
    const r = this.result();
    return {
      source: this.warehouseName(d.fromWarehouseId) ?? dash,
      destination: this.warehouseName(d.toWarehouseId) ?? dash,
      batch: batch === undefined ? dash : `${batch.cropName ?? batch.batchCode} · ${S.grade(batch.grade)}`,
      quantity: r.ok ? S.kgUpper(formatKg(parseKgToGrams(r.body.lines[0]?.qtyKg) ?? 0)) : dash,
    };
  });

  ngOnInit(): void {
    this.transfers
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (w) => {
          this.warehouses.set(w);
          const [first, second] = w.filter((x) => x.active);
          this.patch({ fromWarehouseId: first?.id ?? '', toWarehouseId: second?.id ?? '' });
          this.loadBatches();
        },
        error: () => this.loadError.set(S.WAREHOUSES_FAILED),
      });
  }

  patch(change: Partial<CreateDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  setSource(id: string): void {
    this.patch({ fromWarehouseId: id, batchId: '', availableGrams: 0 });
    this.loadBatches();
  }

  setBatch(batchId: string): void {
    const batch = this.batches().find((b) => b.batchId === batchId);
    this.patch({ batchId, availableGrams: batch?.availableGrams ?? 0 });
  }

  batchLabel(b: BatchOption): string {
    return S.batchOption(b.cropName, S.grade(b.grade), b.batchCode, formatKg(b.availableGrams));
  }

  submit(): void {
    const result = this.result();
    if (!this.confirmed() || !result.ok || this.saving()) return;
    this.attempt = nextAttemptKey(this.attempt, JSON.stringify(result.body), () => crypto.randomUUID());
    this.saving.set(true);
    this.failure.set(null);
    this.transfers
      .create(result.body, this.attempt.key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.saving.set(false);
          this.attempt = null;
          void this.router.navigate(['/transfers'], {
            queryParams: { created: created.transferNumber, dispatched: created.status === 'PENDING_APPROVAL' ? '0' : '1' },
          });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.failure.set(S.problem(problemCode(err), S.CREATE_FAILED));
        },
      });
  }

  private warehouseName(id: string): string | undefined {
    return this.warehouses().find((w) => w.id === id)?.name;
  }

  private loadBatches(): void {
    const { fromWarehouseId } = this.draft();
    this.batches.set([]);
    if (fromWarehouseId === '') return;
    this.batchesLoading.set(true);
    this.transfers
      .sourceBatches(fromWarehouseId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (b) => {
          this.batchesLoading.set(false);
          // Ignore a late answer for a warehouse the user has since left.
          if (this.draft().fromWarehouseId !== fromWarehouseId) return;
          this.loadError.set(null);
          this.batches.set(b);
        },
        error: () => {
          this.batchesLoading.set(false);
          this.loadError.set(S.BATCHES_FAILED);
        },
      });
  }
}
