/**
 * Low Stock (mobile M3S09), drawn at the top of the Stock tab: the server's LOW_STOCK alerts
 * (`GET /admin/alerts?type=LOW_STOCK`, `alert.own.view`, BR-77). An alert the caller dismissed or
 * snoozed is not in this list, so it can be shorter than the Low Stock figure above it.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { errorMessage } from '../customers/customers.logic';
import { kgText } from './stock-tabs.format';
import { toLowStockRow, type AlertDto } from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

@Component({
  selector: 'tohfa-stock-low-stock-panel',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [STOCK_TABS_STYLES],
  template: `
    <section class="card" aria-labelledby="ls-title">
      <div class="card-head">
        <div class="grow">
          <h2 class="card-title" id="ls-title"><span class="material-symbols-outlined" aria-hidden="true">trending_down</span>{{ S.LOW_STOCK_TITLE }}</h2>
          <p class="card-sub">{{ S.LOW_STOCK_NOTE }}</p>
        </div>
        <a *ngIf="canTransfer && rows().length > 0" class="tohfa-btn btn-outline" routerLink="/transfers/new">{{ S.INITIATE_TRANSFER }}</a>
      </div>
      <p class="state" role="status" *ngIf="loading()">{{ S.LOADING }}</p>
      <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="error() as message">
        <span class="grow">{{ message }}</span>
        <button type="button" class="tohfa-btn btn-plain" (click)="load()">{{ S.RETRY }}</button>
      </div>
      <tohfa-data-table *ngIf="!loading() && error() === null" [embedded]="true" [columns]="columns" [rows]="pageOfRows()"
        [total]="rows().length" [page]="page()" [pageSize]="pageSize" [prevLabel]="S.PREV_PAGE" [nextLabel]="S.NEXT_PAGE"
        [iconPager]="true" [emptyMessage]="S.LOW_STOCK_EMPTY" (pageChange)="page.set($event)">
        <ng-template tohfaCell="cropName" let-row>
          <a class="product-name" [routerLink]="['/inventory/crops', row.cropId]" [queryParams]="{ grade: row.grade, warehouseId: row.warehouseId }">{{ S.crop(row.cropName) }}</a>
        </ng-template>
        <ng-template tohfaCell="grade" let-row><span class="muted">{{ S.grade(row.grade) }}</span></ng-template>
        <ng-template tohfaCell="warehouseId" let-row><span class="wh">{{ names().get(row.warehouseId) ?? S.NONE }}</span></ng-template>
        <ng-template tohfaCell="availableGrams" let-row><span class="strong neg">{{ kg(row.availableGrams) }}</span></ng-template>
        <ng-template tohfaCell="thresholdGrams" let-row><span class="strong">{{ kg(row.thresholdGrams) }}</span></ng-template>
      </tohfa-data-table>
    </section>
  `,
})
export class StockLowStockPanelComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  /** The alert carries only the crop and warehouse uuids; the Stock tab knows both names. */
  @Input() set cropNames(names: ReadonlyMap<string, string>) {
    this.crops.set(names);
  }
  @Input() set warehouseNames(names: ReadonlyMap<string, string>) {
    this.names.set(names);
  }

  readonly S = S;
  readonly kg = kgText;
  readonly pageSize = 5;
  readonly canTransfer = this.rbac.can('transfer.inter_warehouse.initiate');

  private readonly crops = signal<ReadonlyMap<string, string>>(new Map());
  readonly names = signal<ReadonlyMap<string, string>>(new Map());
  private readonly alerts = signal<readonly AlertDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly page = signal(1);

  readonly rows = computed(() => this.alerts().flatMap((a) => toLowStockRow(a, this.crops()) ?? []));
  readonly pageOfRows = computed<Row[]>(() =>
    this.rows()
      .slice((this.page() - 1) * this.pageSize, this.page() * this.pageSize)
      .map((r) => ({ ...r })),
  );

  readonly columns: readonly Column[] = [
    { key: 'cropName', header: S.COL_PRODUCT_CROP },
    { key: 'grade', header: S.COL_GRADE },
    { key: 'warehouseId', header: S.COL_WAREHOUSE },
    { key: 'availableGrams', header: S.COL_AVAILABLE },
    { key: 'thresholdGrams', header: S.COL_THRESHOLD },
  ];

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.service
      .walkLowStockAlerts()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (walked) => {
          this.alerts.set(walked.items);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }
}
