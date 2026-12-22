/**
 * Inventory & Warehouse → Inter-Warehouse Transfer list (design 22.png).
 *
 * Data comes from TransfersService, which serves MOCK DATA today (see its header for the real
 * endpoints and the spec gaps). Filtering here is convenience only: what a role may see is decided
 * server-side (BR-30, BR-102 §7).
 *
 * Filter behaviour: the status pills apply at once (they read as tabs); search, date range and the
 * two warehouse selects apply on "Apply Filters" (or Enter in the search box); "Reset" restores the
 * defaults. "View Transfer History" shows every received transfer across all dates (no separate
 * history screen exists).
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
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import {
  EMPTY_FILTER,
  FILTER_STATUSES,
  STATUS_BADGE,
  STATUS_ICON,
  formatDate,
  formatDateRange,
  formatDateTime12,
  type TransferCounts,
  type TransferFilter,
  type TransferRow,
  type TransferStatus,
} from './transfers.logic';
import type { MockWarehouse } from './transfers.mock';
import { TransfersService } from './transfers.service';
import { TRANSFERS_STRINGS as S } from './transfers.strings';

/** Rows per page (the design shows ten). */
const PAGE_SIZE = 10;
/** Page buttons in the pager (the design shows five). */
const PAGE_WINDOW = 5;

interface Kpi {
  icon: string;
  label: string;
  value: number;
  tone: 'amber' | 'info' | 'ok';
}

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

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="error() as e" role="alert">{{ e }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
        </span>
      </li>
    </ul>

    <section class="filters" [attr.aria-label]="S.FILTERS_REGION">
      <div class="filter-row">
        <div class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <label class="visually-hidden" for="trf-search">{{ S.SEARCH_LABEL }}</label>
          <input
            id="trf-search"
            type="search"
            class="tohfa-input"
            [placeholder]="S.SEARCH_PLACEHOLDER"
            [ngModel]="draft().query"
            (ngModelChange)="patchDraft({ query: $event })"
            (keydown.enter)="apply()"
          />
        </div>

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

        <div class="date-wrap">
          <button type="button" class="chip" [attr.aria-expanded]="dateOpen()" [attr.aria-label]="S.DATE_RANGE" (click)="toggleDates($event)">
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ rangeLabel() }}
          </button>
          <div class="date-panel" *ngIf="dateOpen()" (click)="$event.stopPropagation()">
            <label>
              {{ S.DATE_FROM }}
              <input type="date" class="tohfa-input" [ngModel]="draft().dateFrom" (ngModelChange)="patchDraft({ dateFrom: $event ?? '' })" />
            </label>
            <label>
              {{ S.DATE_TO }}
              <input type="date" class="tohfa-input" [ngModel]="draft().dateTo" (ngModelChange)="patchDraft({ dateTo: $event ?? '' })" />
            </label>
            <div class="date-actions">
              <button type="button" class="tohfa-btn btn-outline btn-small" (click)="patchDraft({ dateFrom: '', dateTo: '' })">{{ S.CLEAR_DATES }}</button>
              <button type="button" class="tohfa-btn tohfa-btn-primary btn-small" (click)="dateOpen.set(false)">{{ S.DONE }}</button>
            </div>
          </div>
        </div>

        <label class="visually-hidden" for="trf-from">{{ S.FROM_WAREHOUSE }}</label>
        <select id="trf-from" class="tohfa-input" [ngModel]="draft().fromWarehouseId" (ngModelChange)="patchDraft({ fromWarehouseId: $event })">
          <option value="">{{ S.FROM_WAREHOUSE }}</option>
          <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
        </select>
        <label class="visually-hidden" for="trf-to">{{ S.TO_WAREHOUSE }}</label>
        <select id="trf-to" class="tohfa-input" [ngModel]="draft().toWarehouseId" (ngModelChange)="patchDraft({ toWarehouseId: $event })">
          <option value="">{{ S.TO_WAREHOUSE }}</option>
          <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="filter-row">
        <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="apply()">
          <span class="material-symbols-outlined icon" aria-hidden="true">filter_alt</span>{{ S.APPLY_FILTERS }}
        </button>
        <button type="button" class="tohfa-btn btn-outline" (click)="reset()">
          <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.RESET }}
        </button>
      </div>
    </section>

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
      [emptyMessage]="S.EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="transferNumber" let-row>
        <a class="tid" [routerLink]="['/transfers', row.id]" [attr.aria-label]="S.viewTransfer(text(row.transferNumber))">{{ row.transferNumber }}</a>
      </ng-template>
      <ng-template tohfaCell="fromWarehouseName" let-row><span class="wh">{{ row.fromWarehouseName }}</span></ng-template>
      <ng-template tohfaCell="toWarehouseName" let-row><span class="wh">{{ row.toWarehouseName }}</span></ng-template>
      <ng-template tohfaCell="qtyKg" let-row><span class="qty">{{ qty(row.qtyKg) }}</span></ng-template>
      <ng-template tohfaCell="createdAt" let-row><span class="muted">{{ dateTime(row.createdAt) }}</span></ng-template>
      <ng-template tohfaCell="expectedArrival" let-row><span class="muted">{{ date(row.expectedArrival) }}</span></ng-template>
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
            <button *ngIf="canCreate && row.status === 'CREATED'" type="button" role="menuitem" class="danger" (click)="cancelTransfer(text(row.id))">
              {{ S.MENU_CANCEL }}
            </button>
          </span>
        </span>
      </ng-template>

      <button tohfaTableFooter type="button" class="tohfa-btn btn-outline history-btn" [title]="S.HISTORY_HINT" (click)="showHistory()">
        <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ S.VIEW_HISTORY }}
      </button>
    </tohfa-data-table>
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

  // UI gating only; the API re-checks `transfer.inter_warehouse.initiate` (BR-26).
  readonly canCreate = this.rbac.canMutate('transfer.inter_warehouse.initiate');

  private readonly defaults: TransferFilter = { ...EMPTY_FILTER, ...this.transfers.defaultRange() };

  /** What the controls show; search, dates and warehouses take effect on Apply. */
  readonly draft = signal<TransferFilter>(this.defaults);
  /** What the table is filtered by. */
  readonly applied = signal<TransferFilter>(this.defaults);
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly counts = signal<TransferCounts | null>(null);
  readonly warehouses = signal<readonly MockWarehouse[]>([]);
  readonly dateOpen = signal(false);
  readonly menuFor = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  readonly rangeLabel = computed(() => formatDateRange(this.draft().dateFrom, this.draft().dateTo) || S.ALL_DATES);

  readonly footer = computed(() => {
    const total = this.total();
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });

  fromDashboard = false;

  readonly kpis = computed<Kpi[]>(() => {
    const c = this.counts();
    return [
      { icon: 'inventory_2', label: S.KPI_TOTAL, value: c?.total ?? 0, tone: 'amber' },
      { icon: 'description', label: S.KPI_CREATED, value: c?.created ?? 0, tone: 'amber' },
      { icon: 'local_shipping', label: S.KPI_IN_TRANSIT, value: c?.inTransit ?? 0, tone: 'info' },
      { icon: 'check_circle', label: S.KPI_ARRIVED, value: c?.arrived ?? 0, tone: 'ok' },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'transferNumber', header: S.COL_ID },
    { key: 'fromWarehouseName', header: S.COL_FROM },
    { key: 'toWarehouseName', header: S.COL_TO },
    { key: 'items', header: S.COL_ITEMS },
    { key: 'qtyKg', header: S.COL_QTY },
    { key: 'createdAt', header: S.COL_CREATED },
    { key: 'expectedArrival', header: S.COL_ARRIVAL },
    { key: 'status', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.fromDashboard = this.route.snapshot.queryParamMap.get('from') === 'dashboard';
    this.transfers
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((w) => this.warehouses.set(w));

    // Arriving from the create form: confirm it, and open the date range so the new row is visible
    // (it is stamped today, outside the default range).
    const created = this.route.snapshot.queryParamMap.get('created');
    if (created !== null) {
      this.notice.set(S.created(created));
      const withoutDates = { ...this.defaults, dateFrom: '', dateTo: '' };
      this.draft.set(withoutDates);
      this.applied.set(withoutDates);
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
    this.load();
    this.loadSummary();
  }

  /** Closes the date panel and row menu on any click outside them. */
  @HostListener('document:click')
  closePopovers(): void {
    this.dateOpen.set(false);
    this.menuFor.set(null);
  }

  patchDraft(patch: Partial<TransferFilter>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  setStatus(status: TransferStatus | ''): void {
    this.patchDraft({ status });
    this.applied.update((a) => ({ ...a, status }));
    this.page.set(1);
    this.load();
  }

  apply(): void {
    this.dateOpen.set(false);
    this.applied.set({ ...this.draft() });
    this.page.set(1);
    this.load();
  }

  reset(): void {
    this.dateOpen.set(false);
    this.draft.set(this.defaults);
    this.applied.set(this.defaults);
    this.page.set(1);
    this.load();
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

  toggleDates(event: Event): void {
    event.stopPropagation();
    this.menuFor.set(null);
    this.dateOpen.update((open) => !open);
  }

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.dateOpen.set(false);
    this.menuFor.update((current) => (current === id ? null : id));
  }

  cancelTransfer(id: string): void {
    this.menuFor.set(null);
    if (!window.confirm(S.confirmCancel(id))) return;
    this.transfers
      .cancel(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.error.set(null);
          this.notice.set(S.cancelled(id));
          this.load();
          this.loadSummary();
        },
        error: () => this.error.set(S.CANCEL_FAILED),
      });
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  qty(value: unknown): string {
    const grams = parseKgToGrams(this.text(value));
    return grams === null ? S.NOT_AVAILABLE : S.kgUpper(formatKg(grams));
  }

  dateTime(value: unknown): string {
    return formatDateTime12(this.text(value));
  }

  date(value: unknown): string {
    return formatDate(this.text(value));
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
    this.transfers
      .list({ ...this.applied(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items satisfies TransferRow[]);
        this.total.set(res.total);
        this.page.set(res.page);
      });
  }

  private loadSummary(): void {
    this.transfers
      .summary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((c) => this.counts.set(c));
  }
}
