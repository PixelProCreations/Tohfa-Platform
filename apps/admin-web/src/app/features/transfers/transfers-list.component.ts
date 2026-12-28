/**
 * Inventory & Warehouse -> Inter-Warehouse Transfer list.
 *
 * Wired to the real API through TransfersService (GET /warehouse-transfers, offset-paged by `page`).
 * Filters are the ones the API has: status, warehouse and direction (relative to that warehouse).
 * Dropped from the earlier mock because the API cannot supply them: free-text search, created-date
 * range, separate from/to warehouse pair, product names, quantity and expected arrival (list items
 * are headers only). What a role may see is decided server-side (BR-30, BR-102).
 *
 * Cancel is shown only for a PENDING_APPROVAL transfer and `transfer.inter_warehouse.initiate`
 * (BR-26). Approve and receive live on the detail page, each behind its own permission.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import {
  EMPTY_FILTER,
  FILTER_STATUSES,
  STATUS_BADGE,
  STATUS_ICON,
  TRANSFER_CODES,
  cancelReasonOf,
  formatDateTime12,
  makeWarehouseNameOf,
  problemCode,
  toTransferRow,
  transferActions,
  type TransferFilter,
  type TransferStatus,
  type TransferSummaryDto,
  type WarehouseNameOf,
} from './transfers.logic';
import { TransfersService, type WarehouseOption } from './transfers.service';
import { TRANSFERS_STRINGS as S } from './transfers.strings';

/** Rows per page (the design shows ten). */
const PAGE_SIZE = 10;
/** Page buttons in the pager (the design shows five). */
const PAGE_WINDOW = 5;

interface Kpi {
  icon: string;
  label: string;
  value: number | null;
  tone: 'amber' | 'info' | 'ok';
}

type KpiCounts = { total: number; pending: number; inTransit: number; received: number };

@Component({
  selector: 'tohfa-transfers-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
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

      /* ---------- Header ---------- */
      .page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .head-left {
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
      .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }

      /* ---------- KPI tiles ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .kpi {
        flex-direction: row;
        align-items: center;
        gap: var(--space-12);
      }
      .kpi .tohfa-kpi-chip {
        flex: none;
        width: auto;
        height: auto;
        padding: var(--space-10);
        border-radius: var(--r-md);
      }
      .kpi .tohfa-kpi-chip .icon {
        font-size: var(--icon-kpi-chip);
      }
      .tone-amber {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .tone-info {
        background: var(--info-bg);
        color: var(--info);
      }
      .tone-ok {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
      }
      .kpi-value {
        display: block;
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }

      /* ---------- Filters ---------- */
      .filters {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }
      .filter-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
      }
      .filters .tohfa-input {
        width: auto;
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
        flex: 1 1 auto;
        max-width: calc(var(--space-32) * 9);
      }
      .search .icon {
        position: absolute;
        left: var(--space-10);
        color: var(--tohfa-muted);
        pointer-events: none;
      }
      .search .tohfa-input {
        width: 100%;
        padding-left: var(--space-32);
      }
      .pills {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-6);
      }
      .pill,
      .chip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-14);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .pill:hover,
      .chip:hover {
        background: var(--tohfa-page);
      }
      .pill.active {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .pill:focus-visible,
      .chip:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .chip .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-slate);
      }
      .date-wrap {
        position: relative;
      }
      .date-panel {
        position: absolute;
        top: calc(100% + var(--space-6));
        left: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        padding: var(--space-12);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        box-shadow: var(--shadow-card);
      }
      .date-panel label {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-slate);
      }
      .date-actions {
        display: flex;
        justify-content: space-between;
        gap: var(--space-8);
      }
      .btn-outline {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: var(--border-card);
        padding: 0 var(--space-14);
        font-size: var(--fs-dense);
      }
      .btn-outline:hover {
        background: var(--tohfa-page);
      }
      .btn-small {
        min-height: auto;
        padding: var(--space-6) var(--space-12);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      /* ---------- Table ---------- */
      .tid {
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }
      .tid:hover {
        color: var(--tohfa-brown);
      }
      .wh {
        font-weight: var(--fw-semi);
        color: var(--tohfa-brown);
      }
      .qty {
        font-weight: var(--fw-xbold);
      }
      .muted {
        color: var(--tohfa-slate);
      }
      .status-badge {
        gap: var(--space-4);
      }
      .status-badge .icon {
        font-size: var(--fs-badge);
      }
      .actions {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
      }
      .view-btn {
        padding: var(--space-4) var(--space-10);
        min-height: auto;
        font-size: var(--fs-badge);
      }
      .view-btn .icon {
        font-size: var(--fs-dense);
      }
      .kebab {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .kebab:hover {
        background: var(--tohfa-page);
      }
      .kebab .icon {
        font-size: var(--icon-row-action);
      }
      .menu {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        min-width: calc(var(--space-32) * 5);
        padding: var(--space-4) 0;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-md);
        box-shadow: var(--shadow-card);
      }
      .menu a,
      .menu button {
        padding: var(--space-8) var(--space-12);
        border: none;
        background: transparent;
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        text-align: left;
        cursor: pointer;
      }
      .menu a:hover,
      .menu button:hover {
        background: var(--tohfa-page);
        text-decoration: none;
      }
      .menu .danger {
        color: var(--err);
      }
      .history-btn {
        margin-left: auto;
        margin-right: var(--space-12);
        color: var(--tohfa-brown);
        border-color: var(--tohfa-amber);
      }
      .banner-row {
        justify-content: space-between;
      }
      .banner-close {
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }

      @media (max-width: 1100px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-left">
        <a
          [routerLink]="fromDashboard ? '/dashboard' : '/inventory'"
          class="back-tile"
          [attr.aria-label]="fromDashboard ? 'Back to Dashboard' : 'Back to Inventory'"
          [attr.title]="fromDashboard ? 'Back to Dashboard' : 'Back to Inventory'"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">local_shipping</span>
        </span>
        <h1 class="page-title">{{ S.LIST_TITLE }}</h1>
      </div>
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
        <a *ngIf="canCreate" routerLink="/transfers/new" class="tohfa-btn tohfa-btn-primary">
          <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.CREATE_TRANSFER }}
        </a>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="!canView" role="alert">{{ S.NO_PERMISSION }}</p>

    <ng-container *ngIf="canView">
      <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
        <span>{{ n }}</span>
        <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)">
          <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
        </button>
      </p>
      <p class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="error() as e" role="alert">
        <span>{{ e }}</span>
        <button type="button" class="tohfa-btn btn-outline btn-small" (click)="retry()">{{ S.RETRY }}</button>
      </p>

      <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
        <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
          <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
            <span class="material-symbols-outlined icon">{{ k.icon }}</span>
          </span>
          <span>
            <span class="kpi-label">{{ k.label }}</span>
            <span class="kpi-value">{{ k.value ?? S.NOT_AVAILABLE }}</span>
          </span>
        </li>
      </ul>

      <section class="filters" [attr.aria-label]="S.FILTERS_REGION">
        <div class="filter-row">
          <div class="pills" role="group" [attr.aria-label]="S.STATUS_FILTER">
            <button type="button" class="pill" [class.active]="applied().status === ''" [attr.aria-pressed]="applied().status === ''" (click)="setStatus('')">
              {{ S.ALL }}
            </button>
            <button
              type="button"
              class="pill"
              *ngFor="let s of statuses"
              [class.active]="applied().status === s"
              [attr.aria-pressed]="applied().status === s"
              (click)="setStatus(s)"
            >
              {{ S.STATUS[s] }}
            </button>
          </div>

          <label class="visually-hidden" for="trf-wh">{{ S.WAREHOUSE }}</label>
          <select id="trf-wh" class="tohfa-input" [ngModel]="draft().warehouseId" (ngModelChange)="setWarehouse($event)">
            <option value="">{{ S.WAREHOUSE }}</option>
            <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
          </select>
          <label class="visually-hidden" for="trf-dir">{{ S.ANY_DIRECTION }}</label>
          <select
            id="trf-dir"
            class="tohfa-input"
            [disabled]="draft().warehouseId === ''"
            [ngModel]="draft().direction"
            (ngModelChange)="patchDraft({ direction: $event })"
          >
            <option value="">{{ S.ANY_DIRECTION }}</option>
            <option value="INBOUND">{{ S.INBOUND }}</option>
            <option value="OUTBOUND">{{ S.OUTBOUND }}</option>
          </select>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="apply()">
            <span class="material-symbols-outlined icon" aria-hidden="true">filter_alt</span>{{ S.APPLY_FILTERS }}
          </button>
          <button type="button" class="tohfa-btn btn-outline" (click)="reset()">
            <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.RESET }}
          </button>
        </div>
      </section>

      <p class="muted" *ngIf="loading()" role="status">{{ S.LOADING }}</p>

      <tohfa-data-table
        [columns]="columns"
        [headerTint]="true"
        [iconPager]="true"
        [alwaysShowPager]="true"
        [pageWindowSize]="pageWindow"
        [rows]="rows()"
        [total]="total()"
        [page]="page()"
        [pageSize]="pageSize"
        [footerLabel]="footer()"
        [prevLabel]="S.PREV_PAGE"
        [nextLabel]="S.NEXT_PAGE"
        [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
        (pageChange)="goToPage($event)"
      >
        <ng-template tohfaCell="transferNumber" let-row>
          <a class="tid" [routerLink]="['/transfers', row.id]" [attr.aria-label]="S.viewTransfer(text(row.transferNumber))">{{ row.transferNumber }}</a>
        </ng-template>
        <ng-template tohfaCell="fromWarehouseName" let-row><span class="wh">{{ row.fromWarehouseName }}</span></ng-template>
        <ng-template tohfaCell="toWarehouseName" let-row><span class="wh">{{ row.toWarehouseName }}</span></ng-template>
        <ng-template tohfaCell="totalValue" let-row><span class="qty">{{ text(row.totalValue) || S.NOT_AVAILABLE }}</span></ng-template>
        <ng-template tohfaCell="initiatedByName" let-row><span class="muted">{{ text(row.initiatedByName) || S.NOT_AVAILABLE }}</span></ng-template>
        <ng-template tohfaCell="createdAt" let-row><span class="muted">{{ dateTime(row.createdAt) }}</span></ng-template>
        <ng-template tohfaCell="status" let-row>
          <span class="tohfa-badge tohfa-badge-sm status-badge" [ngClass]="badge(row.status)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ icon(row.status) }}</span>{{ label(row.status) }}
          </span>
        </ng-template>
        <ng-template tohfaCell="id" let-row>
          <span class="actions">
            <a class="tohfa-btn tohfa-btn-outline-amber view-btn" [routerLink]="['/transfers', row.id]" [attr.aria-label]="S.viewTransfer(text(row.transferNumber))">
              <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW }}
            </a>
            <button
              type="button"
              class="kebab"
              [attr.aria-label]="S.moreActions(text(row.transferNumber))"
              [attr.aria-expanded]="menuFor() === row.id"
              (click)="toggleMenu(text(row.id), $event)"
            >
              <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
            </button>
            <span class="menu" role="menu" *ngIf="menuFor() === row.id" (click)="$event.stopPropagation()">
              <a role="menuitem" [routerLink]="['/transfers', row.id]">{{ S.MENU_VIEW }}</a>
              <button *ngIf="canCancel(row.status)" type="button" role="menuitem" class="danger" (click)="cancelTransfer(row)">
                {{ S.MENU_CANCEL }}
              </button>
            </span>
          </span>
        </ng-template>

        <button tohfaTableFooter type="button" class="tohfa-btn btn-outline history-btn" [title]="S.HISTORY_HINT" (click)="showHistory()">
          <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ S.VIEW_HISTORY }}
        </button>
      </tohfa-data-table>
    </ng-container>
  `,
})
export class TransfersListComponent implements OnInit {
  private readonly transfers = inject(TransfersService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statuses = FILTER_STATUSES;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;

  // UI gating only; the API re-checks every code (BR-26, BR-30).
  readonly canView = this.rbac.can(TRANSFER_CODES.view);
  readonly canCreate = this.rbac.canMutate(TRANSFER_CODES.initiate);

  /** What the controls show; warehouse and direction take effect on Apply, status at once. */
  readonly draft = signal<TransferFilter>(EMPTY_FILTER);
  /** What the table is filtered by. */
  readonly applied = signal<TransferFilter>(EMPTY_FILTER);
  readonly page = signal(1);
  private readonly dtos = signal<readonly TransferSummaryDto[]>([]);
  readonly rows = computed<Row[]>(() => this.dtos().map((dto) => toTransferRow(dto, this.nameOf())));
  readonly total = signal(0);
  readonly counts = signal<KpiCounts | null>(null);
  readonly warehouses = signal<readonly WarehouseOption[]>([]);
  readonly menuFor = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);

  private readonly nameOf = computed<WarehouseNameOf>(() => makeWarehouseNameOf(this.warehouses(), S.OTHER_WAREHOUSE));

  readonly footer = computed(() => {
    const total = this.total();
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });

  fromDashboard = false;

  readonly kpis = computed<Kpi[]>(() => {
    const c = this.counts();
    return [
      { icon: 'inventory_2', label: S.KPI_TOTAL, value: c?.total ?? null, tone: 'amber' },
      { icon: 'description', label: S.KPI_PENDING, value: c?.pending ?? null, tone: 'amber' },
      { icon: 'local_shipping', label: S.KPI_IN_TRANSIT, value: c?.inTransit ?? null, tone: 'info' },
      { icon: 'check_circle', label: S.KPI_RECEIVED, value: c?.received ?? null, tone: 'ok' },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'transferNumber', header: S.COL_ID },
    { key: 'fromWarehouseName', header: S.COL_FROM },
    { key: 'toWarehouseName', header: S.COL_TO },
    { key: 'totalValue', header: S.COL_VALUE },
    { key: 'initiatedByName', header: S.COL_INITIATED_BY },
    { key: 'createdAt', header: S.COL_CREATED },
    { key: 'status', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    if (!this.canView) return;
    this.fromDashboard = this.route.snapshot.queryParamMap.get('from') === 'dashboard';
    // Warehouse names: `warehouse.all.view` is not held by a Sub Warehouse Admin, who then sees
    // a generic name for the other side. Rows are rebuilt from the headers once the names arrive.
    this.transfers
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (w) => this.warehouses.set(w),
        error: () => undefined,
      });

    const created = this.route.snapshot.queryParamMap.get('created');
    if (created !== null) {
      this.notice.set(S.created(created, this.route.snapshot.queryParamMap.get('dispatched') === '1'));
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
    this.load();
    this.loadSummary();
  }

  /** Closes the row menu on any click outside it. */
  @HostListener('document:click')
  closePopovers(): void {
    this.menuFor.set(null);
  }

  patchDraft(patch: Partial<TransferFilter>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  setWarehouse(warehouseId: string): void {
    // A direction means nothing without a warehouse (the API answers 422), so it resets with it.
    this.patchDraft(warehouseId === '' ? { warehouseId, direction: '' } : { warehouseId });
  }

  setStatus(status: TransferStatus | ''): void {
    this.patchDraft({ status });
    this.applied.update((a) => ({ ...a, status }));
    this.page.set(1);
    this.load();
  }

  apply(): void {
    this.applied.set({ ...this.draft() });
    this.page.set(1);
    this.load();
  }

  reset(): void {
    this.draft.set(EMPTY_FILTER);
    this.applied.set(EMPTY_FILTER);
    this.page.set(1);
    this.load();
  }

  retry(): void {
    this.load();
    this.loadSummary();
  }

  showHistory(): void {
    const history: TransferFilter = { ...EMPTY_FILTER, status: 'RECEIVED' };
    this.draft.set(history);
    this.applied.set(history);
    this.page.set(1);
    this.load();
  }

  goToPage(page: number): void {
    this.page.set(page);
    this.load();
  }

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.menuFor.update((current) => (current === id ? null : id));
  }

  canCancel(status: unknown): boolean {
    return transferActions(status as TransferStatus, (code) => this.rbac.canMutate(code)).cancel;
  }

  cancelTransfer(row: Row): void {
    this.menuFor.set(null);
    const id = this.text(row['id']);
    const number = this.text(row['transferNumber']);
    const typed = window.prompt(S.cancelPrompt(number));
    if (typed === null) return;
    const reason = cancelReasonOf(typed);
    if (reason === null) {
      this.error.set(S.CANCEL_REASON_INVALID);
      return;
    }
    this.transfers
      .cancel(id, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.error.set(null);
          this.notice.set(S.cancelled(number));
          this.load();
          this.loadSummary();
        },
        error: (err: unknown) => this.error.set(S.problem(problemCode(err), S.ACTION_FAILED)),
      });
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  dateTime(value: unknown): string {
    return formatDateTime12(this.text(value));
  }

  badge(status: unknown): string {
    return STATUS_BADGE[status as TransferStatus] ?? STATUS_BADGE.CANCELLED;
  }

  icon(status: unknown): string {
    return STATUS_ICON[status as TransferStatus] ?? STATUS_ICON.CANCELLED;
  }

  label(status: unknown): string {
    return S.STATUS[status as TransferStatus] ?? this.text(status);
  }

  private load(): void {
    this.loading.set(true);
    this.transfers
      .list(this.applied(), this.page(), PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.error.set(null);
          this.loading.set(false);
          this.dtos.set(res.items);
          this.total.set(res.total);
          this.page.set(res.page);
        },
        error: () => {
          this.loading.set(false);
          this.dtos.set([]);
          this.total.set(0);
          this.error.set(S.LOAD_FAILED);
        },
      });
  }

  private loadSummary(): void {
    forkJoin([
      this.transfers.countByStatus(''),
      this.transfers.countByStatus('PENDING_APPROVAL'),
      this.transfers.countByStatus('IN_TRANSIT'),
      this.transfers.countByStatus('RECEIVED'),
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([total, pending, inTransit, received]) => this.counts.set({ total, pending, inTransit, received }),
        error: () => this.counts.set(null),
      });
  }
}
