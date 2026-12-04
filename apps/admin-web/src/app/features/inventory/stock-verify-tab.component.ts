/**
 * Inventory shell → Verify tab body (design 27 "Stock Verification"): pick a product at the
 * warehouse chosen in the shell's chip, see its system quantity, and the warehouse's verification
 * history. "Start Physical Count" and a history row's eye open the Stock Physical Count &
 * Adjustment screen (`/inventory/stock/count`).
 *
 * DATA IS MOCK, served by StockTabsService. A count never edits the ledger; its variance becomes a
 * stock adjustment someone else approves (BR-107, BR-37).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { formatKg, parseKgToGrams } from './inventory-dashboard.logic';
import {
  formatDayMonth,
  toVerificationRows,
  type VerificationDisplay,
  type VerificationRecord,
  type VerifyProduct,
} from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const DISPLAY_TONE: Readonly<Record<VerificationDisplay, string>> = {
  PENDING_REVIEW: 'warn',
  MATCHED: 'ok',
  COMPLETED: 'ok',
  REJECTED: 'err',
  DISPUTED: 'err',
};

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
      .sysq { background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber-border); }
      .sysq .field-label { color: var(--tohfa-brown); }
      .sysq-box {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-6);
        padding: var(--space-18); border-radius: var(--r-md);
        background: var(--tohfa-amber-border);
      }
      .sysq-val { font-size: var(--fs-title); font-weight: var(--fw-xbold); }
      .sysq-cap { font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-brown); letter-spacing: 0.3px; }
      .date { display: inline-flex; align-items: center; gap: var(--space-6); font-weight: var(--fw-bold); }
      .date .icon { font-size: var(--icon-row-action); color: var(--tohfa-slate); }
      @media (max-width: 1000px) { .top { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <div class="top">
      <section class="card">
        <label class="field-label" for="vf-product">{{ S.PRODUCT }}</label>
        <select id="vf-product" class="tohfa-input product-select" [ngModel]="selectedId()" (ngModelChange)="selectedId.set($event)" [disabled]="products().length === 0">
          <option *ngIf="products().length === 0" value="">{{ S.NO_PRODUCTS }}</option>
          <option *ngFor="let p of products()" [value]="p.id">{{ S.PRODUCT_LABEL(p.cropName, p.grade) }}</option>
        </select>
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
        <a *ngIf="canCount" class="tohfa-btn tohfa-btn-primary" routerLink="/inventory/stock/count"
          [queryParams]="{ warehouseId: warehouse(), productId: selectedId() || null }">
          <span class="material-symbols-outlined icon" aria-hidden="true">hourglass_top</span>{{ S.START_COUNT }}
        </a>
      </div>

      <tohfa-data-table [embedded]="true" [columns]="columns" [rows]="rows()" [total]="rows().length" [pageSize]="rows().length || 1"
        [emptyMessage]="S.NO_VERIFICATIONS">
        <ng-template tohfaCell="countedAt" let-row>
          <span class="date"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ day(row.countedAt) }}</span>
        </ng-template>
        <ng-template tohfaCell="cropName" let-row>
          <span class="product">
            <span class="thumb" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
            </span>
            <span class="product-name">{{ row.cropName }}</span>
          </span>
        </ng-template>
        <ng-template tohfaCell="systemGrams" let-row><span class="strong">{{ kg(row.systemGrams) }}</span></ng-template>
        <ng-template tohfaCell="countedGrams" let-row><span class="strong">{{ kg(row.countedGrams) }}</span></ng-template>
        <ng-template tohfaCell="varianceGrams" let-row>
          <span class="strong" [class.neg]="row.varianceGrams < 0">{{ variance(row.varianceGrams) }}</span>
        </ng-template>
        <ng-template tohfaCell="display" let-row>
          <span class="pill" [ngClass]="tone(row.display)">{{ S.verification(row.display) }}</span>
        </ng-template>
        <ng-template tohfaCell="id" let-row>
          <span class="actions">
            <a class="row-icon" routerLink="/inventory/stock/count" [queryParams]="{ warehouseId: row.warehouseId, productId: row.productId }"
              [attr.aria-label]="S.VIEW_COUNT" [attr.title]="S.VIEW_COUNT">
              <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
            </a>
            <button type="button" class="row-icon" [attr.aria-label]="S.MORE" [attr.aria-expanded]="openMenu() === row.id" (click)="toggleMenu(row.id)">
              <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
            </button>
            <span class="menu" *ngIf="openMenu() === row.id" role="menu">
              <a role="menuitem" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger' }">{{ S.VIEW_LEDGER }}</a>
            </span>
          </span>
        </ng-template>
      </tohfa-data-table>
    </section>
  `,
})
export class StockVerifyTabComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  /** The warehouse chosen in the shell's chip select. */
  @Input() set warehouseId(id: string) {
    this.warehouse.set(id);
    this.pickFirstProduct();
  }

  readonly S = S;
  // UI gating only; the count route and the API check the same code.
  readonly canCount = this.rbac.can('inventory.stock_verification.perform');

  readonly warehouse = signal('');
  readonly allProducts = signal<readonly VerifyProduct[]>([]);
  readonly records = signal<readonly VerificationRecord[]>([]);
  readonly selectedId = signal('');
  readonly openMenu = signal<string | null>(null);

  readonly products = computed(() => this.allProducts().filter((p) => p.warehouseId === this.warehouse()));
  readonly selected = computed(() => this.products().find((p) => p.id === this.selectedId()) ?? null);
  readonly systemQty = computed(() => {
    const g = parseKgToGrams(this.selected()?.systemQtyKg);
    return g === null ? S.NONE : S.kg(formatKg(g));
  });
  readonly rows = computed<Row[]>(() =>
    toVerificationRows(this.records().filter((r) => r.warehouseId === this.warehouse())).map((r) => ({ ...r })),
  );

  readonly columns: readonly Column[] = [
    { key: 'countedAt', header: S.COL_DATE },
    { key: 'cropName', header: S.COL_PRODUCT },
    { key: 'systemGrams', header: S.COL_SYSTEM_QTY },
    { key: 'countedGrams', header: S.COL_PHYSICAL_QTY },
    { key: 'varianceGrams', header: S.COL_VARIANCE },
    { key: 'display', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    forkJoin({ products: this.service.listVerifyProducts(), records: this.service.listVerifications() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((d) => {
        this.allProducts.set(d.products);
        this.records.set(d.records);
        this.pickFirstProduct();
      });
  }

  private pickFirstProduct(): void {
    if (this.selected() === null) this.selectedId.set(this.products()[0]?.id ?? '');
  }

  toggleMenu(id: string): void {
    this.openMenu.update((cur) => (cur === id ? null : id));
  }

  tone(d: VerificationDisplay): string {
    return DISPLAY_TONE[d];
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NONE;
  }

  variance(grams: number): string {
    const abs = formatKg(Math.abs(grams));
    return S.signedKg(abs, grams < 0 ? 'minus' : grams > 0 ? 'plus' : 'none');
  }

  day(iso: unknown): string {
    return typeof iso === 'string' ? formatDayMonth(iso) : S.NONE;
  }
}
