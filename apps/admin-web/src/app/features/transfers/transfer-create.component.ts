/**
 * Inventory & Warehouse → Create Inter-Warehouse Transfer (design 23.png).
 *
 * The form mirrors BR-102 §1 client-side (transfers.logic.ts `validateDraft`): distinct warehouses, a
 * positive quantity of at most three decimals that does not exceed the stock at the source (integer
 * grams), and a reason. The API repeats every check under a row lock; this only keeps the button
 * honest. Data is MOCK today (transfers.service.ts names the real endpoint and the spec gaps — the
 * API takes batch lines and free-text `notes`, so the reason is sent as `notes`).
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
import { canSubmit, validateDraft, type DraftError, type TransferDraft } from './transfers.logic';
import type { MockProduct, MockWarehouse } from './transfers.mock';
import { TransfersService } from './transfers.service';
import { TRANSFERS_STRINGS as S, type ReasonId } from './transfers.strings';

/** Errors shown under the quantity input once something has been typed. */
const QUANTITY_ERRORS: readonly DraftError[] = [
  'QUANTITY_INVALID',
  'QUANTITY_NOT_POSITIVE',
  'QUANTITY_EXCEEDS_AVAILABLE',
];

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

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="failed()" role="alert">{{ S.CREATE_FAILED }}</p>

    <div class="grid">
      <section class="tohfa-card panel" aria-labelledby="trf-src-title">
        <h2 class="panel-head" id="trf-src-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.SOURCE_TITLE }}
        </h2>
        <fieldset class="panel-body">
          <legend class="hint">{{ S.SOURCE_HINT }}</legend>
          <div class="radios">
            <label class="radio-card" *ngFor="let w of activeWarehouses()" [class.selected]="draft().sourceId === w.id">
              <input type="radio" name="trf-source" [value]="w.id" [checked]="draft().sourceId === w.id" (change)="setSource(w.id)" />
              <span class="dot" aria-hidden="true"></span>{{ w.shortName }}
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
              [class.selected]="draft().destinationId === w.id"
              [class.disabled]="draft().sourceId === w.id && draft().destinationId !== w.id"
            >
              <input
                type="radio"
                name="trf-destination"
                [value]="w.id"
                [checked]="draft().destinationId === w.id"
                [disabled]="draft().sourceId === w.id && draft().destinationId !== w.id"
                (change)="patch({ destinationId: w.id })"
              />
              <span class="dot" aria-hidden="true"></span>{{ w.shortName }}
            </label>
          </div>
          <p class="note" [class.error]="has('SAME_WAREHOUSE')" [attr.role]="has('SAME_WAREHOUSE') ? 'alert' : null">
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
            <label class="tohfa-label" for="trf-product">{{ S.SELECT_PRODUCT }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span></label>
            <select id="trf-product" class="tohfa-input" [ngModel]="draft().productId" (ngModelChange)="setProduct($event)">
              <option value="">{{ S.PRODUCT_PLACEHOLDER }}</option>
              <option *ngFor="let p of products()" [value]="p.id">{{ p.label }}</option>
            </select>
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
                [ngModel]="draft().quantity"
                (ngModelChange)="patch({ quantity: $event ?? '' })"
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

      <section class="tohfa-card panel" aria-labelledby="trf-reason-title">
        <h2 class="panel-head" id="trf-reason-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">sell</span>{{ S.REASON_TITLE }}
        </h2>
        <div class="panel-body">
          <div>
            <label class="tohfa-label" for="trf-reason">{{ S.TRANSFER_REASON }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span></label>
            <select id="trf-reason" class="tohfa-input" [class.filled]="draft().reason !== ''" [ngModel]="draft().reason" (ngModelChange)="patch({ reason: $event })">
              <option value="">{{ S.REASON_PLACEHOLDER }}</option>
              <option *ngFor="let r of reasons" [value]="r">{{ S.REASONS[r] }}</option>
            </select>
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
            <div><dt>{{ S.REVIEW_PRODUCT }}</dt><dd>{{ review().product }}</dd></div>
            <div><dt>{{ S.REVIEW_QUANTITY }}</dt><dd>{{ review().quantity }}</dd></div>
            <div><dt>{{ S.REVIEW_REASON }}</dt><dd>{{ review().reason }}</dd></div>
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
  readonly reasons = Object.keys(S.REASONS) as ReasonId[];
  /** One key per form, so a double click or a retry creates the transfer once (BR-102 §1). */
  private readonly idempotencyKey = crypto.randomUUID();

  readonly warehouses = signal<readonly MockWarehouse[]>([]);
  readonly products = signal<readonly MockProduct[]>([]);
  readonly draft = signal<TransferDraft>({ sourceId: '', destinationId: '', productId: '', quantity: '', reason: '' });
  /** Stock free to transfer at the source for the chosen product, a `Quantity` string; null until known. */
  readonly availableKg = signal<string | null>(null);
  readonly confirmed = signal(false);
  readonly saving = signal(false);
  readonly failed = signal(false);

  /** BR-102: only active warehouses can send or receive. */
  readonly activeWarehouses = computed(() => this.warehouses().filter((w) => w.active));
  readonly availableGrams = computed(() => parseKgToGrams(this.availableKg()));
  readonly errors = computed(() => validateDraft(this.draft(), this.availableGrams()));
  readonly ready = computed(() => canSubmit(this.draft(), this.availableGrams(), this.confirmed()));

  readonly availableLabel = computed(() => {
    const grams = this.availableGrams();
    return grams === null ? S.NOT_AVAILABLE : S.kgUpper(formatKg(grams));
  });

  readonly quantityError = computed(() => {
    if (this.draft().quantity.trim() === '') return null;
    const e = this.errors().find((x) => QUANTITY_ERRORS.includes(x));
    return e === undefined ? null : S.ERRORS[e];
  });

  /** Why Create Transfer is disabled (its tooltip). */
  readonly blocker = computed(() => {
    const first = this.errors()[0];
    if (first !== undefined) return S.ERRORS[first];
    return this.confirmed() ? null : S.CONFIRM;
  });

  readonly review = computed(() => {
    const d = this.draft();
    const dash = S.NOT_AVAILABLE;
    const grams = parseKgToGrams(d.quantity.trim());
    return {
      source: this.shortName(d.sourceId) ?? dash,
      destination: this.shortName(d.destinationId) ?? dash,
      product: this.products().find((p) => p.id === d.productId)?.shortLabel ?? dash,
      quantity: grams !== null && grams > 0 ? S.kgUpper(formatKg(grams)) : dash,
      reason: d.reason === '' ? dash : S.REASONS[d.reason as ReasonId],
    };
  });

  ngOnInit(): void {
    this.transfers
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((w) => {
        this.warehouses.set(w);
        // Start on the first two active warehouses, as the design does (Ooty → Coonoor).
        const [first, second] = w.filter((x) => x.active);
        this.patch({ sourceId: first?.id ?? '', destinationId: second?.id ?? '' });
      });
    this.transfers
      .products()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((p) => {
        this.products.set(p);
        this.patch({ productId: p[0]?.id ?? '' });
        this.refreshAvailable();
      });
  }

  has(error: DraftError): boolean {
    return this.errors().includes(error);
  }

  patch(change: Partial<TransferDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  setSource(id: string): void {
    this.patch({ sourceId: id });
    this.refreshAvailable();
  }

  setProduct(id: string): void {
    this.patch({ productId: id });
    this.refreshAvailable();
  }

  submit(): void {
    if (!this.ready() || this.saving()) return;
    const d = this.draft();
    this.saving.set(true);
    this.failed.set(false);
    this.transfers
      .create(
        {
          fromWarehouseId: d.sourceId,
          toWarehouseId: d.destinationId,
          productId: d.productId,
          qtyKg: d.quantity.trim(),
          notes: S.REASONS[d.reason as ReasonId],
        },
        this.idempotencyKey,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.saving.set(false);
          void this.router.navigate(['/transfers'], { queryParams: { created: created.transferNumber } });
        },
        error: () => {
          this.saving.set(false);
          this.failed.set(true);
        },
      });
  }

  private shortName(id: string): string | undefined {
    return this.warehouses().find((w) => w.id === id)?.shortName;
  }

  private refreshAvailable(): void {
    const { sourceId, productId } = this.draft();
    if (sourceId === '' || productId === '') {
      this.availableKg.set(null);
      return;
    }
    this.transfers
      .availableKg(sourceId, productId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((kg) => this.availableKg.set(kg));
  }
}
