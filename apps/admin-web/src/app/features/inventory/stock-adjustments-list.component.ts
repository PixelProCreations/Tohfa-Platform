/**
 * Inventory & Warehouse -> Stock Adjustments (mobile M3S14 "Adjustment History").
 *
 * GET /admin/stock-adjustments, newest first, filtered by status and warehouse, paged by number with
 * "Load more" (the endpoint has no cursor). Rows open the adjustment; "New Adjustment" opens the
 * request form. Rows carry no crop name, so names come from the batches once they load; until then,
 * or without `inventory.batch.view`, a row shows its grade only. Scope is the server's (BR-30).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { makeWarehouseNameOf, nextOffsetPage } from '../transfers/transfers.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';
import {
  ADJUSTMENT_CODES,
  STOCK_ADJUSTMENT_STATUSES,
  appendPage,
  toAdjustmentView,
  type AdjustmentFilter,
  type StockAdjustmentDto,
} from './stock-adjustments.logic';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { STOCK_ADJUSTMENTS_STRINGS as S } from './stock-adjustments.strings';
import { STOCK_ADJUSTMENTS_STYLES } from './stock-adjustments.styles';

const PAGE_SIZE = 20;

@Component({
  selector: 'tohfa-stock-adjustments-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [STOCK_ADJUSTMENTS_STYLES],
  template: `
    <header class="page-head">
      <div class="head-left">
        <a routerLink="/inventory" class="back-tile" [attr.aria-label]="S.BACK_TO_INVENTORY" [title]="S.BACK_TO_INVENTORY">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <h1 class="page-title">{{ S.LIST_TITLE }}</h1>
      </div>
      <a *ngIf="canCreate" routerLink="/inventory/adjustments/new" class="tohfa-btn tohfa-btn-primary">
        <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.NEW }}
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="!canView" role="alert">{{ S.NO_PERMISSION }}</p>

    <ng-container *ngIf="canView">
      <div class="bar">
        <div class="pills" role="group" [attr.aria-label]="S.FILTER_STATUS">
          <button type="button" class="pill" [class.active]="filter().status === ''" [attr.aria-pressed]="filter().status === ''" (click)="setFilter({ status: '' })">{{ S.ALL }}</button>
          <button
            type="button"
            class="pill"
            *ngFor="let s of statuses"
            [class.active]="filter().status === s"
            [attr.aria-pressed]="filter().status === s"
            (click)="setFilter({ status: s })"
          >{{ S.STATUS[s] }}</button>
        </div>
        <ng-container *ngIf="canViewWarehouses">
          <label class="visually-hidden" for="adj-wh">{{ S.WAREHOUSE }}</label>
          <select id="adj-wh" class="tohfa-input" [ngModel]="filter().warehouseId" (ngModelChange)="setFilter({ warehouseId: $event })">
            <option *ngIf="selection.showAll" value="">{{ S.ALL_WAREHOUSES }}</option>
            <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
          </select>
        </ng-container>
      </div>

      <p class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="failed()" role="alert">
        <span>{{ S.LOAD_FAILED }}</span>
        <button type="button" class="tohfa-btn btn-outline" (click)="retry()">{{ S.RETRY }}</button>
      </p>

      <tohfa-data-table
        *ngIf="!failed() || rows().length > 0"
        [columns]="columns"
        [headerTint]="true"
        [rows]="rows()"
        [total]="rows().length"
        [page]="1"
        [pageSize]="rows().length || pageSize"
        [footerLabel]="footer()"
        [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      >
        <ng-template tohfaCell="ref" let-row>
          <a class="ref" [routerLink]="['/inventory/adjustments', row.id]" [attr.aria-label]="S.open(text(row.ref))">{{ row.ref }}</a>
        </ng-template>
        <ng-template tohfaCell="deltaText" let-row><span class="qty">{{ row.deltaText }}</span></ng-template>
        <ng-template tohfaCell="createdByName" let-row>{{ text(row.createdByName) || S.NOT_AVAILABLE }}</ng-template>
        <ng-template tohfaCell="statusLabel" let-row>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="text(row.statusBadge)">{{ row.statusLabel }}</span>
        </ng-template>
      </tohfa-data-table>

      <div class="bar" *ngIf="rows().length > 0 && nextPage() !== undefined && !failed()">
        <button type="button" class="tohfa-btn btn-outline" [disabled]="loading()" (click)="loadMore()">{{ S.LOAD_MORE }}</button>
      </div>
    </ng-container>
  `,
})
export class StockAdjustmentsListComponent implements OnInit {
  private readonly adjustments = inject(StockAdjustmentsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly readable = inject(ReadableWarehousesService);

  readonly S = S;
  readonly statuses = STOCK_ADJUSTMENT_STATUSES;
  readonly pageSize = PAGE_SIZE;

  // UI gating only; the API re-checks every code.
  readonly canView = this.rbac.can(ADJUSTMENT_CODES.create);
  readonly canCreate = this.rbac.canMutate(ADJUSTMENT_CODES.create);
  readonly canViewWarehouses = this.readable.canReadAny();
  readonly selection = this.readable.selection();

  readonly filter = signal<AdjustmentFilter>({ status: '', warehouseId: this.selection.initialId });
  private readonly dtos = signal<readonly StockAdjustmentDto[]>([]);
  readonly total = signal(0);
  /** The next page to ask for; undefined once the last one is loaded. */
  readonly nextPage = signal<number | undefined>(1);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly warehouses = signal<readonly { id: string; name: string }[]>([]);
  private readonly cropNames = signal<ReadonlyMap<string, string>>(new Map());
  private request: Subscription | null = null;

  readonly rows = computed<Row[]>(() => {
    const nameOf = makeWarehouseNameOf(this.warehouses(), S.NOT_AVAILABLE);
    return this.dtos().map((dto) => toAdjustmentView(dto, this.cropNames(), nameOf));
  });

  readonly footer = computed(() => (this.rows().length === 0 ? '' : S.showing(this.rows().length, this.total())));

  readonly columns: readonly Column[] = [
    { key: 'ref', header: S.COL_REFERENCE },
    { key: 'batchCode', header: S.COL_BATCH },
    { key: 'productLabel', header: S.COL_PRODUCT },
    ...(this.canViewWarehouses ? [{ key: 'warehouseName', header: S.WAREHOUSE }] : []),
    { key: 'typeLabel', header: S.COL_TYPE },
    { key: 'deltaText', header: S.COL_QUANTITY },
    { key: 'createdAt', header: S.COL_RAISED },
    { key: 'createdByName', header: S.COL_RAISED_BY },
    { key: 'statusLabel', header: S.COL_STATUS },
  ];

  ngOnInit(): void {
    if (!this.canView) return;
    this.load(1);
    // Names only decorate the rows, so a failure leaves the fallbacks in place.
    if (this.canViewWarehouses) {
      this.adjustments
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (w) => this.warehouses.set(w), error: () => undefined });
    }
    if (this.rbac.can('inventory.batch.view')) {
      this.adjustments
        .cropNames()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (names) => this.cropNames.set(names), error: () => undefined });
    }
  }

  setFilter(patch: Partial<AdjustmentFilter>): void {
    this.filter.update((f) => ({ ...f, ...patch }));
    this.dtos.set([]);
    this.total.set(0);
    this.load(1);
  }

  loadMore(): void {
    const page = this.nextPage();
    if (page !== undefined && !this.loading()) this.load(page);
  }

  /** Repeats the page that failed, keeping what is already loaded. */
  retry(): void {
    this.load(this.nextPage() ?? 1);
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private load(page: number): void {
    // A filter change drops the request in flight, so a late answer never lands under the new filter.
    this.request?.unsubscribe();
    this.nextPage.set(page);
    this.loading.set(true);
    this.failed.set(false);
    this.request = this.adjustments
      .list(this.filter(), page, PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.dtos.update((loaded) => appendPage(page === 1 ? [] : loaded, res.items));
          this.total.set(res.total);
          this.nextPage.set(nextOffsetPage(res));
        },
        error: () => {
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }
}
