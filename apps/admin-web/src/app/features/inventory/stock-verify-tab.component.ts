/**
 * Inventory shell → Verify tab body (design 27, mobile M3S10): pick an ACTIVE batch at the warehouse
 * chosen in the shell's chip, see its system quantity, and the counts already recorded
 * (`GET /admin/stock-verifications`). "Only counts with a variance" is the mobile review queue
 * (M3S12). "Start Physical Count" opens `/inventory/stock/count`; a row opens its Variance Review.
 *
 * A count never edits the ledger; its variance becomes a stock adjustment someone else approves
 * (BR-107, BR-37).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { errorMessage } from '../customers/customers.logic';
import { parseKgToGrams } from './inventory-dashboard.logic';
import { kgText, signedKgText } from './stock-tabs.format';
import { cropNamesOf, formatDateTime, type BatchDto } from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';
import { VERIFICATION_TONE } from './stock-variance-review.component';
import {
  STOCK_CODES,
  mergeById,
  nextPageNumber,
  toVerificationRow,
  type VerificationDisplay,
  type VerificationDto,
} from './stock-verification.logic';
import { StockVerificationService } from './stock-verification.service';

/** Counts per request; the server allows up to 100. */
const LIST_PAGE_SIZE = 20;

@Component({
  selector: 'tohfa-stock-verify-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      :host { display: flex; flex-direction: column; gap: var(--space-16); }
      .top { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: var(--space-16); }
      .field-label { display: block; margin: 0 0 var(--space-10); font-size: var(--fs-cell); font-weight: var(--fw-bold); }
      .product-select { min-height: var(--tohfa-min-touch-target); font-weight: var(--fw-bold); }
      .sysq { background: var(--tohfa-surface); border: var(--border-card); }
      .sysq .field-label { color: var(--tohfa-brown); }
      .sysq-box {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-6);
        padding: var(--space-18); border-radius: var(--r-md);
        background: var(--tohfa-amber-tint); border: 1px solid var(--tohfa-amber-border);
      }
      .sysq-val { font-size: var(--fs-title); font-weight: var(--fw-xbold); }
      .sysq-cap { font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-brown); letter-spacing: 0.3px; }
      .date { display: inline-flex; align-items: center; gap: var(--space-6); font-weight: var(--fw-bold); }
      .date .icon { font-size: var(--icon-row-action); color: var(--tohfa-slate); }
      .only { display: inline-flex; align-items: center; gap: var(--space-8); min-height: var(--tohfa-min-touch-target); font-size: var(--fs-dense); cursor: pointer; }
      @media (max-width: 1000px) { .top { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <p class="tohfa-banner tohfa-banner-info">{{ S.VERIFY_NOTE }}</p>
    <div class="top" *ngIf="canBatches">
      <section class="card">
        <label class="field-label" for="vf-batch">{{ S.BATCH_TO_COUNT }}</label>
        <select id="vf-batch" class="tohfa-input product-select" [ngModel]="selectedId()" (ngModelChange)="selectedId.set($event)" [disabled]="options().length === 0">
          <option value="">{{ batchPlaceholder() }}</option>
          <option *ngFor="let b of options()" [value]="b.id">{{ S.batchOption(S.crop(b.cropName ?? null), b.grade, b.batchCode) }}</option>
        </select>
        <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="batchError() as message">
          <span class="grow">{{ message }}</span>
          <button type="button" class="tohfa-btn btn-plain" (click)="loadBatches()">{{ S.RETRY }}</button>
        </div>
      </section>
      <section class="card sysq">
        <h2 class="field-label">{{ S.SYSTEM_QUANTITY }}</h2>
        <div class="sysq-box">
          <span class="sysq-val">{{ systemQty() }}</span>
          <span class="sysq-cap">{{ S.SYSTEM_QUANTITY_CAPTION }}</span>
        </div>
      </section>
    </div>

    <section class="card">
      <div class="card-head">
        <h2 class="card-title grow"><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ S.HISTORY_TITLE }}</h2>
        <label class="only"><input type="checkbox" class="tohfa-checkbox" [checked]="onlyVariance()" (change)="toggleVariance()" />{{ S.ONLY_VARIANCE }}</label>
        <a *ngIf="canCount" class="tohfa-btn tohfa-btn-primary" routerLink="/inventory/stock/count" [queryParams]="countQuery()">
          <span class="material-symbols-outlined icon" aria-hidden="true">hourglass_top</span>{{ S.START_COUNT }}
        </a>
      </div>

      <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="error() as message">
        <span class="grow">{{ message }}</span>
        <button type="button" class="tohfa-btn btn-plain" (click)="retry()">{{ S.RETRY }}</button>
      </div>
      <p class="state" role="status" *ngIf="loading() && records().length === 0">{{ S.LOADING }}</p>

      <tohfa-data-table *ngIf="records().length > 0 || (!loading() && error() === null)" [embedded]="true" [columns]="columns" [rows]="rows()"
        [total]="rows().length" [pageSize]="rows().length || 1" [footerLabel]="S.showingCounts(rows().length, total())"
        [emptyMessage]="onlyVariance() ? S.NO_VARIANCES : S.NO_VERIFICATIONS">
        <ng-template tohfaCell="verifiedAt" let-row>
          <span class="date"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ when(row.verifiedAt) }}</span>
        </ng-template>
        <ng-template tohfaCell="cropName" let-row>
          <span class="product">
            <span class="thumb" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
            </span>
            <span class="product-name">{{ row.cropName ?? S.NONE }}</span>
            <span class="muted">{{ S.grade(row.grade) }}</span>
          </span>
        </ng-template>
        <ng-template tohfaCell="systemGrams" let-row><span class="strong">{{ kg(row.systemGrams) }}</span></ng-template>
        <ng-template tohfaCell="countedGrams" let-row><span class="strong">{{ kg(row.countedGrams) }}</span></ng-template>
        <ng-template tohfaCell="varianceGrams" let-row>
          <span class="strong" [class.neg]="row.varianceGrams < 0">{{ signed(row.varianceGrams) }}</span>
        </ng-template>
        <ng-template tohfaCell="display" let-row>
          <span class="pill" [ngClass]="tone(row.display)">{{ S.verification(row.display) }}</span>
        </ng-template>
        <ng-template tohfaCell="id" let-row>
          <span class="actions">
            <a class="row-icon" routerLink="/inventory/stock" [queryParams]="{ tab: 'verify', verificationId: row.id }" [attr.aria-label]="S.VIEW_COUNT" [attr.title]="S.VIEW_COUNT">
              <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
            </a>
            <a *ngIf="canLedger" class="row-icon" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger', batchId: row.batchId }" [attr.aria-label]="S.VIEW_BATCH_LEDGER" [attr.title]="S.VIEW_BATCH_LEDGER">
              <span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span>
            </a>
          </span>
        </ng-template>
        <button *ngIf="nextPage() !== null" tohfaTableFooter type="button" class="tohfa-btn btn-outline" [disabled]="loading()" (click)="loadMore()">
          {{ loading() ? S.LOADING : S.LOAD_MORE }}
        </button>
      </tohfa-data-table>
    </section>
  `,
})
export class StockVerifyTabComponent implements OnInit {
  private readonly stock = inject(StockTabsService);
  private readonly api = inject(StockVerificationService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  /** The warehouse chosen in the shell's chip select; empty means every warehouse in scope. */
  @Input() set warehouseId(id: string) {
    if (id === this.warehouse()) return;
    this.warehouse.set(id);
    this.selectedId.set('');
    this.reload();
  }

  readonly S = S;
  readonly kg = kgText;
  readonly signed = signedKgText;
  readonly when = formatDateTime;
  // UI gating only; the count route and the API check the same codes.
  readonly canCount = this.rbac.can(STOCK_CODES.verificationPerform);
  readonly canBatches = this.rbac.can('inventory.batch.view');
  readonly canLedger = this.rbac.can('inventory.stock_ledger.view_own') || this.rbac.can('inventory.stock_ledger.view_all');

  readonly warehouse = signal('');
  readonly batches = signal<readonly BatchDto[]>([]);
  readonly batchesLoading = signal(false);
  readonly batchError = signal<string | null>(null);
  readonly selectedId = signal('');

  readonly records = signal<readonly VerificationDto[]>([]);
  readonly total = signal(0);
  readonly nextPage = signal<number | null>(null);
  readonly onlyVariance = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  private started = false;
  private request: Subscription | null = null;

  readonly options = computed(() =>
    this.batches().filter((b) => b.status === 'ACTIVE' && (this.warehouse() === '' || b.warehouseId === this.warehouse())),
  );
  readonly batchPlaceholder = computed(() =>
    this.batchesLoading() ? S.LOADING : this.options().length === 0 && this.batchError() === null ? S.NO_BATCHES : S.CHOOSE_BATCH,
  );
  readonly systemQty = computed(() => kgText(parseKgToGrams(this.options().find((b) => b.id === this.selectedId())?.qtyAvailableKg)));
  readonly countQuery = computed<Record<string, string>>(() => {
    if (this.selectedId() !== '') return { batchId: this.selectedId() };
    return this.warehouse() === '' ? {} : { warehouseId: this.warehouse() };
  });
  private readonly cropNames = computed(() => cropNamesOf(this.batches()));
  readonly rows = computed<Row[]>(() => this.records().map((r) => ({ ...toVerificationRow(r, this.cropNames()) })));

  readonly columns: readonly Column[] = [
    { key: 'verifiedAt', header: S.COL_DATE },
    { key: 'cropName', header: S.COL_PRODUCT },
    { key: 'batchCode', header: S.COL_BATCH },
    { key: 'systemGrams', header: S.COL_SYSTEM_QTY },
    { key: 'countedGrams', header: S.COL_PHYSICAL_QTY },
    { key: 'varianceGrams', header: S.COL_VARIANCE },
    { key: 'display', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.started = true;
    this.reload();
    this.loadBatches();
  }

  /** Every batch, not only ACTIVE ones: older counts are named from them too. */
  loadBatches(): void {
    if (!this.canBatches) return;
    this.batchesLoading.set(true);
    this.batchError.set(null);
    this.stock
      .walkBatches()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (w) => {
          this.batches.set(w.items);
          this.batchesLoading.set(false);
        },
        error: (err: unknown) => {
          this.batchError.set(errorMessage(err));
          this.batchesLoading.set(false);
        },
      });
  }

  toggleVariance(): void {
    this.onlyVariance.update((v) => !v);
    this.reload();
  }

  reload(): void {
    if (!this.started) return;
    this.records.set([]);
    this.total.set(0);
    this.nextPage.set(null);
    this.fetch(1);
  }

  loadMore(): void {
    const page = this.nextPage();
    if (page !== null) this.fetch(page);
  }

  retry(): void {
    this.fetch(this.nextPage() ?? 1);
  }

  private fetch(page: number): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.api
      .list({ warehouseId: this.warehouse(), hasVariance: this.onlyVariance() ? true : undefined, page, pageSize: LIST_PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.records.update((r) => mergeById(r, res.items));
          this.total.set(res.total);
          this.nextPage.set(nextPageNumber(res));
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  tone(d: VerificationDisplay): string {
    return VERIFICATION_TONE[d];
  }
}
